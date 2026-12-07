/**
 * Holdings: the Storyteller's side, on the GM's own phone.
 *
 *   Inbox     offers, leases, mortgages, claims, upgrades, repairs, payoffs and sales to answer
 *   Places    every owned place: hit it, send a Hustle job there, change it, take it away; bring in
 *             the havens already on player sheets
 *   Listings  the catalog: add (by hand or from an AI prompt), edit with a map click and a picture,
 *             duplicate, hide, delete, or hand a place to someone outright
 *   Empire    who holds what, takings night by night, a one-tap hit
 *   Run the night (top bar): takings, regulars and raids for every place, once a night. Night Desk's
 *   Dusk does it by itself.
 */

import { TYPES, TENURES, UPGRADES, USES, usd, shortUsd, cashPerNight, regularsPerNight, normalizeListing, CLOSED_NIGHTS, perText, empire, effectiveHaven, unproject, CITY_BOUNDS } from './rules.js'
import { getState, request, esc, realtorName, sheetBackgrounds, moneyFacts, askAiListings } from './store.js'
import { heroHtml, LOGO, comesChips, sparkline, mapTagText } from './player-view.js'
import { cityMapSvg, clickToUnit } from './citymap.js'

const DialogV2 = () => foundry.applications?.api?.DialogV2

function toast (text, icon = 'fa-solid fa-key') {
  const t = game.modules.get('vtm-chronicle-core')?.api?.ui?.toast
  if (t) t(text, { icon })
  else ui.notifications?.info(text)
}

const ago = (at) => {
  if (!at) return 'never'
  const h = (Date.now() - at) / 3600000
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min ago`
  if (h < 48) return `${Math.round(h)} h ago`
  return `${Math.round(h / 24)} days ago`
}

/** Characters and coteries a place can belong to. */
function owners () {
  const pcs = game.actors.filter(a => a.hasPlayerOwner && a.type !== 'group')
  // Coteries only: factions and organizations (The Camarilla, Touchstones...) don't hold property here.
  const groups = game.actors.filter(a => a.type === 'group' && (a.system?.groupType ?? 'coterie') === 'coterie')
  return { pcs, groups }
}

function ownerOptions (selected = '') {
  const { pcs, groups } = owners()
  const opt = (a) => `<option value="${esc(a.id)}"${a.id === selected ? ' selected' : ''}>${esc(a.name)}</option>`
  return `${pcs.length ? `<optgroup label="Player characters">${pcs.map(opt).join('')}</optgroup>` : ''}${groups.length ? `<optgroup label="Coteries">${groups.map(opt).join('')}</optgroup>` : ''}`
}

function tabsHtml (tab, state) {
  const t = (id, label, n = 0) => `<button class="hx-seg${tab === id ? ' on' : ''}" data-st="tab" data-tab="${id}">${label}${n ? ` <b>${n}</b>` : ''}</button>`
  return `<div class="hx-segs">${t('inbox', 'Inbox', state.requests.length)}${t('places', 'Places', state.props.length)}${t('listings', 'Listings')}${t('empire', 'Empire')}</div>`
}

const costLabel = (kind) => ({ rent: 'Rent', mortgage: 'Mortgage', tax: 'Property tax', upkeep: 'Running costs' })[kind] ?? 'Bill'

/** What the Storyteller wants to know before saying yes: the buyer's money, the deal, and what's already on the sheet. */
function requestFacts (r, state) {
  const buyer = game.actors.get(r.actorId)
  const owner = game.actors.get(r.ownerId ?? r.actorId)
  const lines = []
  const m = buyer && r.kind !== 'sell' ? moneyFacts(buyer) : null
  if (m) {
    const short = (r.price || 0) > m.funds
    lines.push(`<span class="${short ? 'warn' : ''}">${esc(buyer.name)}: <b>${usd(m.checking)}</b> checking, <b>${usd(m.savings)}</b> savings, Resources <b>${m.dots}</b>, Finance <b>${m.finance}</b>${short ? '. Not enough: the Bank will decline it.' : ''}</span>`)
  }
  if (r.kind === 'buy' && r.tenure) {
    lines.push(`<span><b>${esc(TENURES[r.tenure]?.label ?? r.tenure)}</b>${r.loan ? ` · loan ${usd(r.loan)}` : ''}${r.uses?.length ? ` · ${esc(r.uses.map(u => USES[u]?.short ?? u).join(', '))}` : ''}</span>`)
    for (const c of r.costs ?? []) lines.push(`<span>${esc(costLabel(c.kind))}: <b>${esc(perText(c.amount, c.every))}</b></span>`)
  }
  if (r.roll) lines.push(`<span class="good"><i class="fa-solid fa-dice-d10"></i> Finance roll: <b>${r.roll.successes}</b> vs ${r.roll.difficulty} (${r.roll.pool} dice). Approved.</span>`)
  let sheetDefault = true
  if ((r.kind === 'buy' || r.kind === 'claim') && owner) {
    const l = state.listings.find(x => x.id === r.listingId)
    const has = sheetBackgrounds(owner)
    const dup = []
    if (l?.haven && has.haven) dup.push(`Haven ${has.haven}`)
    if (l?.herd && has.herd) dup.push(`Herd ${has.herd}`)
    if (dup.length) {
      sheetDefault = false
      lines.push(`<span class="warn">${esc(owner.name)} already has ${dup.join(' and ')} on the sheet. Ticking the box adds a second one.</span>`)
    }
    if (l?.comes?.length) lines.push(`<span>Comes with: ${l.comes.map(c => `${esc(c.name)} ${'●'.repeat(c.dots)}${c.kind === 'flaw' ? ' (flaw)' : ''}`).join(', ')}</span>`)
  }
  return { html: lines.length ? `<div class="hx-facts">${lines.join('')}</div>` : '', sheetDefault }
}

function inboxHtml (state) {
  if (!state.requests.length) return '<div class="hx-empty"><i class="fa-solid fa-inbox"></i><strong>Nothing waiting</strong><span>Offers, leases, claims, upgrades and sales from players land here.</span></div>'
  const KIND = { buy: ['Offer', 'fa-solid fa-file-signature'], claim: ['Claim', 'fa-solid fa-flag'], upgrade: ['Upgrade', 'fa-solid fa-screwdriver-wrench'], sell: ['Sale', 'fa-solid fa-sign-hanging'], repair: ['Repairs', 'fa-solid fa-house-crack'], payoff: ['Payoff', 'fa-solid fa-building-columns'] }
  return state.requests.map(r => {
    const [label0, icon] = KIND[r.kind] ?? ['Request', 'fa-solid fa-key']
    const label = r.kind === 'buy' && r.tenure === 'rent' ? 'Lease' : r.kind === 'buy' && r.tenure === 'mortgage' ? 'Mortgage' : label0
    const payIn = r.kind === 'sell'
    const facts = requestFacts(r, state)
    const acquiring = r.kind === 'buy' || r.kind === 'claim'
    return `<article class="hx-st-card" data-req="${esc(r.id)}">
      <div class="hx-st-card-head"><i class="${icon}"></i><strong>${label}</strong><span class="hx-muted">${ago(r.at)}</span></div>
      <p>${esc(r.title || r.name)}</p>
      ${r.note ? `<p class="hx-quote">"${esc(r.note)}"</p>` : ''}
      ${facts.html}
      <div class="hx-st-row">
        <label class="hx-field hx-field-inline"><span>${payIn ? 'Pay them' : r.tenure === 'mortgage' ? 'Take now (down payment)' : r.tenure === 'rent' ? 'Take now (first + deposit)' : 'Take now'}</span><input type="number" min="0" step="100" data-st-field="charge" value="${Math.round(r.price || 0)}"></label>
      </div>
      ${acquiring ? `<div class="hx-st-row"><label class="hx-check"><input type="checkbox" data-st-field="sheet" ${facts.sheetDefault ? 'checked' : ''}> Sheet: Haven, Herd and what it comes with</label>
        ${(r.costs ?? []).length ? '<label class="hx-check"><input type="checkbox" data-st-field="bills" checked> Bills on Lifestyle</label>' : ''}</div>` : ''}
      ${r.kind === 'upgrade' && UPGRADES[r.upgradeId]?.merit ? `<div class="hx-st-row"><label class="hx-check"><input type="checkbox" data-st-field="sheet" checked> Add ${esc(UPGRADES[r.upgradeId].merit)} to the sheet</label></div>` : ''}
      <div class="hx-st-row hx-st-btns">
        <button class="hx-btn hx-btn-gold hx-btn-sm" data-st="approve" data-id="${esc(r.id)}"><i class="fa-solid fa-check"></i> Yes</button>
        <button class="hx-btn hx-btn-sm" data-st="decline" data-id="${esc(r.id)}"><i class="fa-solid fa-xmark"></i> No</button>
      </div>
      <p class="hx-hint">${payIn ? 'Paid into their checking through the Bank.' : 'Taken from checking, with savings covering the rest. 0 = free.'}</p>
    </article>`
  }).join('')
}

function placeCard (p, { compact = false } = {}) {
  const T = TYPES[p.type]
  const jobs = game.modules.get('vtm-chronicle-phone-jobs')?.active
  return `<article class="hx-st-card hx-st-place">
    <div class="hx-st-card-head"><i class="${T.icon}" style="color:${T.color}"></i><strong>${esc(p.name)}</strong>${p.closed ? `<span class="hx-status hx-status-closed">Closed ${p.closed}n</span>` : ''}${p.damaged ? '<span class="hx-status hx-status-closed">Tossed</span>' : ''}</div>
    <div class="hx-st-stats">
      ${cashPerNight(p) || p.take ? `<span>Safe <b>${usd(p.take)}</b></span><span>${usd(cashPerNight(p))}/night</span>` : ''}
      ${regularsPerNight(p) ? `<span>Regulars <b>${p.vessels}/${regularsPerNight(p)}</b></span>` : ''}
      ${p.haven ? `<span>Haven <b>${effectiveHaven(p)}</b></span>` : ''}
      <span class="hx-muted">${esc(TENURES[p.tenure].label)}${p.paid ? ` · ${shortUsd(p.paid)}` : ''}${p.loan ? ` · owes ${shortUsd(p.loan)}` : ''}</span>
    </div>
    ${!compact && p.upgrades.length ? `<div class="hx-mini-ups">${p.upgrades.map(u => `<span><i class="${UPGRADES[u].icon}"></i> ${esc(UPGRADES[u].label)}</span>`).join('')}</div>` : ''}
    <div class="hx-st-row hx-st-btns">
      <button class="hx-btn hx-btn-sm hx-btn-blood" data-st="hit" data-id="${esc(p.id)}"><i class="fa-solid fa-burst"></i> Hit it</button>
      ${compact ? '' : `<button class="hx-btn hx-btn-sm" data-st="edit" data-id="${esc(p.id)}"><i class="fa-solid fa-pen"></i> Edit</button>
      <button class="hx-btn hx-btn-sm hx-btn-ghost" data-st="remove" data-id="${esc(p.id)}"><i class="fa-solid fa-trash"></i></button>`}
    </div>
    ${!compact && jobs ? `<div class="hx-st-row"><select data-st-field="jobKind"><option value="protect">Hustle job: trouble on the way (fail = hit)</option><option value="collect">Hustle job: someone owes the place (done = cash)</option></select><button class="hx-btn hx-btn-sm" data-st="job" data-id="${esc(p.id)}"><i class="fa-solid fa-briefcase"></i> Send</button></div>` : ''}
  </article>`
}

function placesHtml (state) {
  const top = '<div class="hx-st-row"><button class="hx-btn hx-btn-sm" data-st="import"><i class="fa-solid fa-file-import"></i> Bring in havens from sheets</button></div>'
  if (!state.props.length) return `${top}<div class="hx-empty"><i class="fa-solid fa-city"></i><strong>Nobody owns anything yet</strong><span>Answer an offer, hand a place over from Listings, or bring in the havens already on sheets.</span></div>`
  const byOwner = new Map()
  for (const p of state.props) {
    if (!byOwner.has(p.ownerId)) byOwner.set(p.ownerId, [])
    byOwner.get(p.ownerId).push(p)
  }
  return `${top}${[...byOwner].map(([ownerId, props]) => `<div class="hx-label">${esc(game.actors.get(ownerId)?.name ?? 'Unknown owner')}</div>${props.map(p => placeCard(p)).join('')}`).join('')}`
}

function empireHtml (state) {
  if (!state.props.length) return '<div class="hx-empty"><i class="fa-solid fa-chart-column"></i><strong>No empires yet</strong><span>Once players hold places, their takings show up here night by night.</span></div>'
  const all = empire(state.props)
  const byOwner = new Map()
  for (const p of state.props) {
    if (!byOwner.has(p.ownerId)) byOwner.set(p.ownerId, [])
    byOwner.get(p.ownerId).push(p)
  }
  const rows = [...byOwner].map(([ownerId, props]) => ({ ownerId, props, e: empire(props) })).sort((a, b) => b.e.value - a.e.value)
  return `<section class="hx-empire">
      <div class="hx-empire-top"><span class="hx-empire-kicker">The city</span><span class="hx-muted">${all.count} places held</span></div>
      <div class="hx-empire-value">${shortUsd(all.value)}<small>held in property</small></div>
      ${sparkline(state.history) || '<p class="hx-hint">Takings show here after a couple of nights.</p>'}
      <div class="hx-empire-grid"><div><span>A night</span><strong>${usd(all.nightly)}</strong></div><div><span>In safes</span><strong>${usd(all.safes)}</strong></div><div><span>Bills a month</span><strong>${usd(all.monthlyOut)}</strong></div><div><span>Regulars</span><strong>${all.regulars}</strong></div></div>
    </section>
    ${rows.map(({ ownerId, props, e }) => `<div class="hx-label">${esc(game.actors.get(ownerId)?.name ?? 'Unknown')} · ${shortUsd(e.value)} · ${usd(e.nightly)}/night</div>
      ${sparkline(state.history, [ownerId])}
      ${props.map(p => placeCard(p, { compact: true })).join('')}`).join('')}`
}

function listingsHtml (state, ui) {
  if (ui.editing) return listingForm(ui.editing === 'new' ? normalizeListing({ type: 'front', city: ui.city || 'Las Vegas' }) : (ui.editingDraft ?? state.listings.find(l => l.id === ui.editing)), ui)
  const taken = new Map(state.props.map(p => [p.listingId, p]))
  const cities = [...new Set(state.listings.map(l => l.city))]
  const city = ui.cityFilter && cities.includes(ui.cityFilter) ? ui.cityFilter : 'all'
  const forge = game.modules.get('vtm-chronicle-forge')
  const ai = forge?.active ? `<details class="hx-ai"${ui.aiOpen ? ' open' : ''}><summary data-st="aiToggle"><i class="fa-solid fa-wand-magic-sparkles"></i> Ask the AI for listings</summary>
      <textarea data-st-field="aiPrompt" rows="3" placeholder="Three run-down havens off Fremont for a Nosferatu, cheap rent, one with a Haunted flaw…">${esc(ui.aiPrompt ?? '')}</textarea>
      <div class="hx-st-row"><select data-st-field="aiCount">${[1, 2, 3, 4, 5, 6].map(n => `<option value="${n}"${Number(ui.aiCount ?? 3) === n ? ' selected' : ''}>${n} listing${n === 1 ? '' : 's'}</option>`).join('')}</select>
      <select data-st-field="aiCity">${Object.keys(CITY_BOUNDS).concat(cities.filter(c => !CITY_BOUNDS[c])).map(c => `<option${(ui.aiCity ?? 'Las Vegas') === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <button class="hx-btn hx-btn-sm hx-btn-gold" data-st="aiGo" ${ui.aiBusy ? 'disabled' : ''}>${ui.aiBusy ? '<i class="fa-solid fa-spinner fa-spin"></i> Writing…' : '<i class="fa-solid fa-wand-magic-sparkles"></i> Write them'}</button></div>
      <p class="hx-hint">Uses the Forge's AI connection and the Chronicle Memory. Nothing is listed until you save it.</p>
    </details>` : ''
  const drafts = (ui.drafts ?? []).length ? `<div class="hx-label">AI drafts (not listed yet)</div>${ui.drafts.map((l, i) => `<article class="hx-st-card hx-st-listing is-draft">
      <div class="hx-st-listing-top">${heroHtml(l, 'hx-hero-thumb')}<div><strong>${esc(l.name)}</strong><span class="hx-muted">${esc(TYPES[l.type].label)} · ${esc(l.area || '—')} · ${esc(mapTagText(l))}</span>
      <span class="hx-muted">${[l.haven ? `Haven ${l.haven}` : '', l.herd ? `Herd ${l.herd}` : '', l.cash ? `${usd(l.cash)}/night` : '', Number.isFinite(l.lat) ? 'on the map' : 'no spot'].filter(Boolean).join(' · ')}</span></div></div>
      ${l.blurb ? `<p class="hx-hint">${esc(l.blurb)}</p>` : ''}${comesChips(l)}
      <div class="hx-st-row hx-st-btns"><button class="hx-btn hx-btn-sm hx-btn-gold" data-st="draftSave" data-i="${i}"><i class="fa-solid fa-check"></i> List it</button><button class="hx-btn hx-btn-sm" data-st="draftEdit" data-i="${i}"><i class="fa-solid fa-pen"></i> Edit</button><button class="hx-btn hx-btn-sm hx-btn-ghost" data-st="draftDrop" data-i="${i}"><i class="fa-solid fa-xmark"></i></button></div>
    </article>`).join('')}<button class="hx-btn hx-btn-sm" data-st="draftSaveAll"><i class="fa-solid fa-check-double"></i> List them all</button>` : ''
  const shown = state.listings.filter(l => city === 'all' || l.city === city)
  return `<div class="hx-st-row"><button class="hx-btn hx-btn-gold hx-btn-sm" data-st="new"><i class="fa-solid fa-plus"></i> New listing</button>
      ${cities.length > 1 ? `<select data-st-field="cityFilter"><option value="all">Every city</option>${cities.map(c => `<option${c === city ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>` : ''}</div>
    ${ai}${drafts}
    ${shown.map(l => {
      const owner = taken.get(l.id)
      return `<article class="hx-st-card hx-st-listing${l.hidden ? ' is-hidden' : ''}">
        <div class="hx-st-listing-top">${heroHtml(l, 'hx-hero-thumb')}<div><strong>${esc(l.name)}</strong><span class="hx-muted">${esc(TYPES[l.type].label)} · ${esc(l.area || '—')} · ${esc(mapTagText(l))}${l.price && l.rent ? ` or ${shortUsd(l.rent)}/${l.rentEvery === 'week' ? 'wk' : 'mo'}` : ''}</span>
        <span class="hx-muted">${[l.haven ? `Haven ${l.haven}` : '', l.herd ? `Herd ${l.herd}` : '', l.cash ? `${usd(l.cash)}/night` : '', l.comes.length ? `${l.comes.length} merit${l.comes.length === 1 ? '' : 's'}/flaw${l.comes.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}</span></div></div>
        ${owner ? `<p class="hx-hint"><i class="fa-solid fa-key"></i> Held by ${esc(game.actors.get(owner.ownerId)?.name ?? '?')}</p>` : `<div class="hx-st-row"><select data-st-field="grantTo">${ownerOptions()}</select><label class="hx-check" title="Add its Haven, Herd and what it comes with to the new owner's sheet"><input type="checkbox" data-st-field="grantSheet"> Sheet</label><button class="hx-btn hx-btn-sm" data-st="grant" data-id="${esc(l.id)}">Give</button></div>`}
        <div class="hx-st-row hx-st-btns">
          <button class="hx-btn hx-btn-sm" data-st="editListing" data-id="${esc(l.id)}"><i class="fa-solid fa-pen"></i> Edit</button>
          <button class="hx-btn hx-btn-sm" data-st="dupListing" data-id="${esc(l.id)}" title="Duplicate"><i class="fa-solid fa-clone"></i></button>
          <button class="hx-btn hx-btn-sm hx-btn-ghost" data-st="hide" data-id="${esc(l.id)}">${l.hidden ? 'Show' : 'Hide'}</button>
          <button class="hx-btn hx-btn-sm hx-btn-ghost" data-st="deleteListing" data-id="${esc(l.id)}"><i class="fa-solid fa-trash"></i></button>
        </div>
      </article>`
    }).join('')}`
}

const KNOWN = ['Business Establishment', 'Cell', 'Creepy', 'Compromised', 'Furcus', 'Guardian', 'Haunted', 'Hidden Armory', 'Holy Ground', 'House of Leaves', 'Laboratory', 'Library', 'Location', 'Luxury', 'Machine Shop', 'Mobile Shelter', 'Nightspot', 'Obvious Predator', 'Postern', 'Red-flagged', 'Resilient', 'Secret Lair', 'Security System', 'Shared', 'Shrine', 'Spawning Pool', 'Steady Income', 'Stomping Grounds', 'Surgery', 'Terrific Acoustics', 'Total Eyesore', 'Unusual', 'Warding', 'Watchmen', 'Watering Hole']

function comesRow (c = { name: '', kind: 'merit', dots: 1, note: '' }) {
  return `<div class="hx-come-row" data-come>
    <select data-cf="kind">${['merit', 'flaw', 'background'].map(k => `<option value="${k}"${c.kind === k ? ' selected' : ''}>${k[0].toUpperCase()}${k.slice(1)}</option>`).join('')}</select>
    <input type="text" data-cf="name" list="hx-known" value="${esc(c.name)}" placeholder="Luxury">
    <input type="number" data-cf="dots" min="1" max="5" value="${c.dots}">
    <input type="text" data-cf="note" value="${esc(c.note)}" placeholder="Why (optional)">
    <button type="button" class="hx-icon-btn hx-icon-sm" data-st="comeDrop" aria-label="Remove"><i class="fa-solid fa-xmark"></i></button>
  </div>`
}

function listingForm (l, ui) {
  if (!l) return '<div class="hx-empty">Listing not found.</div>'
  const f = (key, label, type = 'text', extra = '') => `<label class="hx-field"><span>${label}</span><input type="${type}" data-lf="${key}" value="${esc(l[key] ?? '')}" ${extra}></label>`
  const picked = Number.isFinite(l.lat) ? { lat: l.lat, lng: l.lng } : null
  const city = l.city || 'Las Vegas'
  return `<form class="hx-form" data-listing="${esc(l.id ?? '')}" data-draft="${ui.editingDraftIndex ?? ''}">
    ${f('name', 'Name')}
    <div class="hx-form-grid">
      <label class="hx-field"><span>Type</span><select data-lf="type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}"${l.type === k ? ' selected' : ''}>${t.label}</option>`).join('')}</select></label>
      ${f('city', 'City')}
    </div>
    ${f('area', 'Neighborhood')}
    <label class="hx-field"><span>Description (players see it)</span><textarea data-lf="blurb" rows="3">${esc(l.blurb)}</textarea></label>
    <div class="hx-label">Money</div>
    <div class="hx-form-grid">
      ${f('price', 'Price to buy ($, 0 = not for sale)', 'number', 'min="0" step="1000"')}
      <label class="hx-check hx-check-cell"><input type="checkbox" data-lf="claim" ${l.claim ? 'checked' : ''}> Can be claimed for free</label>
      ${f('rent', 'Rent ($, 0 = not for rent)', 'number', 'min="0" step="10"')}
      <label class="hx-field"><span>Rent is paid</span><select data-lf="rentEvery"><option value="month"${l.rentEvery !== 'week' ? ' selected' : ''}>Monthly</option><option value="week"${l.rentEvery === 'week' ? ' selected' : ''}>Weekly</option></select></label>
      ${f('cash', 'Takings a night ($)', 'number', 'min="0" step="10"')}
      <label class="hx-field"><span>Running costs a month ($)</span><input type="number" data-lf="upkeep" min="0" step="10" value="${l.upkeep ?? ''}" placeholder="Half a month's takings"></label>
      ${f('haven', 'Haven dots', 'number', 'min="0" max="5"')}
      ${f('herd', 'Herd (regulars a night)', 'number', 'min="0" max="5"')}
    </div>
    <div class="hx-label">Comes with (merits and flaws for the sheet)</div>
    <datalist id="hx-known">${KNOWN.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="hx-comes-edit">${l.comes.map(comesRow).join('')}</div>
    <button type="button" class="hx-btn hx-btn-sm" data-st="comeAdd"><i class="fa-solid fa-plus"></i> Add a merit or flaw</button>
    <p class="hx-hint">Copied from your compendiums by name (the chronicle library first) when the place changes hands, with these dots. A name nobody has becomes a short custom item.</p>
    <div class="hx-label">Picture</div>
    <div class="hx-st-row">${f('img', 'File path or URL')}</div>
    <div class="hx-st-row"><button type="button" class="hx-btn hx-btn-sm" data-st="pickImg"><i class="fa-solid fa-image"></i> Choose a file</button>
      ${game.modules.get('vtm-chronicle-scout')?.active ? '<button type="button" class="hx-btn hx-btn-sm" data-st="scoutImg"><i class="fa-solid fa-binoculars"></i> Find one with Scene Scout</button>' : ''}</div>
    <div class="hx-label">Where it is (tap the map)</div>
    <div class="hx-mapwrap hx-mapwrap-pick">${cityMapSvg({ city, picked, cls: 'is-pick' })}</div>
    <div class="hx-form-grid">
      ${f('lat', 'Latitude', 'number', 'step="0.0001"')}
      ${f('lng', 'Longitude', 'number', 'step="0.0001"')}
    </div>
    <p class="hx-hint">Or paste coordinates: right-click a spot in Google Maps to copy them.</p>
    <div class="hx-st-row hx-st-btns">
      <button type="button" class="hx-btn hx-btn-gold" data-st="saveListing"><i class="fa-solid fa-floppy-disk"></i> ${ui.editingDraft ? 'List it' : 'Save'}</button>
      <button type="button" class="hx-btn" data-st="cancelEdit">Cancel</button>
    </div>
  </form>`
}

export function renderStoryteller (el, ui, ctx) {
  const state = getState()
  const tab = ui.tab ?? (state.requests.length ? 'inbox' : 'places')
  ui.tab = tab
  const body = tab === 'inbox' ? inboxHtml(state) : tab === 'listings' ? listingsHtml(state, ui) : tab === 'empire' ? empireHtml(state) : placesHtml(state)
  const scroller = el.querySelector('.hx-body')
  const keep = scroller ? scroller.scrollTop : 0
  el.innerHTML = `<div class="hx hx-st">
    <header class="hx-head">${LOGO}<div class="hx-head-text"><strong class="hx-title">Holdings</strong><span class="hx-sub">Storyteller · last night run ${ago(state.lastRunAt)}</span></div>
      <button class="hx-btn hx-btn-sm hx-btn-gold" data-st="night" title="Takings, regulars and raids for every place. Night Desk's Dusk does this by itself."><i class="fa-solid fa-moon"></i> Run night</button></header>
    ${tabsHtml(tab, state)}
    <div class="hx-body">${body}</div>
  </div>`
  if (keep && !ui.editingFresh) el.querySelector('.hx-body').scrollTop = keep
  ui.editingFresh = false
  wire(el, ui, ctx)
}

async function promptText (title, label, value = '') {
  const D = DialogV2()
  if (!D) return value
  try {
    return await D.prompt({ window: { title }, content: `<label style="display:flex;flex-direction:column;gap:4px">${esc(label)}<input type="text" name="v" value="${esc(value)}" autofocus></label>`, ok: { callback: (e, button) => button.form.elements.v.value }, rejectClose: false })
  } catch { return null }
}

async function confirm (title, text) {
  const D = DialogV2()
  if (!D) return true
  return D.confirm({ window: { title }, content: `<p>${esc(text)}</p>`, rejectClose: false })
}

async function editProp (p) {
  const D = DialogV2()
  if (!D) return null
  const f = (k, label, type = 'number') => `<label style="display:flex;flex-direction:column;gap:2px;margin-bottom:6px">${label}<input type="${type}" name="${k}" value="${esc(p[k] ?? '')}"></label>`
  try {
    return await D.prompt({
      window: { title: `Edit ${p.name}` },
      content: `${f('name', 'Name', 'text')}${f('take', 'In the safe ($)')}${f('vessels', 'Regulars left tonight')}${f('closed', 'Closed for (nights)')}${f('cash', 'Takings a night ($)')}${f('herd', 'Herd')}${f('haven', 'Haven dots')}${f('loan', 'Mortgage still owed ($)')}${f('lat', 'Latitude')}${f('lng', 'Longitude')}${f('note', 'Storyteller note (owner sees it)', 'text')}
        <label style="display:flex;flex-direction:column;gap:2px;margin-bottom:6px">How it's held<select name="tenure">${Object.entries(TENURES).map(([k, t]) => `<option value="${k}"${p.tenure === k ? ' selected' : ''}>${t.label}</option>`).join('')}</select></label>
        <label style="display:block;margin-bottom:6px"><input type="checkbox" name="damaged" ${p.damaged ? 'checked' : ''}> Damaged in a raid (Haven one down)</label>
        <fieldset style="margin-top:6px"><legend>Upgrades</legend>${Object.entries(UPGRADES).filter(([, u]) => u.types.includes(p.type)).map(([id, u]) => `<label style="display:block"><input type="checkbox" name="up-${id}" ${p.upgrades.includes(id) ? 'checked' : ''}> ${esc(u.label)}</label>`).join('')}</fieldset>`,
      ok: {
        callback: (e, button) => {
          const el = button.form.elements
          const patch = {}
          for (const k of ['name', 'note', 'tenure']) patch[k] = el[k].value
          for (const k of ['take', 'vessels', 'closed', 'cash', 'herd', 'haven', 'loan']) patch[k] = Number(el[k].value)
          for (const k of ['lat', 'lng']) patch[k] = el[k].value === '' ? null : Number(el[k].value)
          patch.damaged = !!el.damaged.checked
          patch.upgrades = Object.keys(UPGRADES).filter(id => el[`up-${id}`]?.checked)
          return patch
        }
      },
      rejectClose: false
    })
  } catch { return null }
}

function readListingForm (root) {
  const form = root.querySelector('.hx-form')
  const out = { id: form.dataset.listing || null }
  for (const input of form.querySelectorAll('[data-lf]')) {
    out[input.dataset.lf] = input.type === 'checkbox' ? input.checked : input.value
  }
  out.comes = [...form.querySelectorAll('[data-come]')].map(row => ({
    kind: row.querySelector('[data-cf="kind"]').value,
    name: row.querySelector('[data-cf="name"]').value,
    dots: Number(row.querySelector('[data-cf="dots"]').value) || 1,
    note: row.querySelector('[data-cf="note"]').value
  })).filter(c => c.name.trim())
  return out
}

function pickFile (current, onPick) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker
  if (!FP) return
  try { new FP({ type: 'image', current: current || '', callback: onPick }).render(true) } catch (err) { console.warn('Holdings | file picker failed', err) }
}

function wire (el, ui, ctx) {
  const root = el.querySelector('.hx')
  // Typing in the AI box and the city filter shouldn't redraw.
  root.querySelector('[data-st-field="aiPrompt"]')?.addEventListener('input', (ev) => { ui.aiPrompt = ev.target.value })
  root.querySelector('[data-st-field="aiCount"]')?.addEventListener('change', (ev) => { ui.aiCount = Number(ev.target.value) })
  root.querySelector('[data-st-field="aiCity"]')?.addEventListener('change', (ev) => { ui.aiCity = ev.target.value })
  root.querySelector('[data-st-field="cityFilter"]')?.addEventListener('change', (ev) => { ui.cityFilter = ev.target.value; ctx.rerender() })
  root.querySelector('details.hx-ai')?.addEventListener('toggle', (ev) => { ui.aiOpen = ev.target.open })
  // Tap the map to place a listing.
  rebindPick()
  function rebindPick () {
    const svg = root.querySelector('.hx-map.is-pick')
    if (!svg || svg.dataset.bound) return
    svg.dataset.bound = '1'
    svg.addEventListener('click', (ev) => {
      const u = clickToUnit(svg, ev)
      const cityName = root.querySelector('[data-lf="city"]')?.value || 'Las Vegas'
      const ll = unproject(u.x, u.y, CITY_BOUNDS[cityName] ?? CITY_BOUNDS['Las Vegas'])
      root.querySelector('[data-lf="lat"]').value = ll.lat
      root.querySelector('[data-lf="lng"]').value = ll.lng
      svg.parentElement.innerHTML = cityMapSvg({ city: cityName, picked: ll, cls: 'is-pick' })
      rebindPick()
    })
  }
  root.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-st]')
    if (!b || b.disabled) return
    const id = b.dataset.id
    const state = getState()
    const act = b.dataset.st
    if (act === 'aiToggle') return
    if (act === 'tab') { ui.tab = b.dataset.tab; ui.editing = null; ui.editingDraft = null; return ctx.rerender() }
    if (act === 'new') { ui.editing = 'new'; ui.editingDraft = null; ui.editingFresh = true; return ctx.rerender() }
    if (act === 'editListing') { ui.editing = id; ui.editingDraft = null; ui.editingFresh = true; return ctx.rerender() }
    if (act === 'cancelEdit') { ui.editing = null; ui.editingDraft = null; ui.editingDraftIndex = null; return ctx.rerender() }
    if (act === 'comeAdd') { ev.preventDefault(); root.querySelector('.hx-comes-edit')?.insertAdjacentHTML('beforeend', comesRow()); return }
    if (act === 'comeDrop') { ev.preventDefault(); b.closest('[data-come]')?.remove(); return }
    if (act === 'pickImg') { ev.preventDefault(); const input = root.querySelector('[data-lf="img"]'); return pickFile(input?.value, (path) => { if (input) input.value = path }) }
    if (act === 'scoutImg') {
      ev.preventDefault()
      const name = root.querySelector('[data-lf="name"]')?.value ?? ''
      const area = root.querySelector('[data-lf="area"]')?.value ?? ''
      const city = root.querySelector('[data-lf="city"]')?.value ?? 'Las Vegas'
      game.modules.get('vtm-chronicle-scout')?.api?.search?.(`${area || name} ${city} at night`.trim())
      return toast('Scene Scout is searching. Save a picture there, then use "Choose a file" to pick it.', 'fa-solid fa-binoculars')
    }
    if (act === 'draftDrop') { ui.drafts.splice(Number(b.dataset.i), 1); return ctx.rerender() }
    if (act === 'draftEdit') {
      const i = Number(b.dataset.i)
      ui.editing = ui.drafts[i].id
      ui.editingDraft = ui.drafts[i]
      ui.editingDraftIndex = i
      ui.editingFresh = true
      return ctx.rerender()
    }
    ui.busy = true
    b.disabled = true
    let res = null
    try {
      if (act === 'night') {
        if (Date.now() - state.lastRunAt < 6 * 3600 * 1000 && !await confirm('Run the night again?', `A night already ran ${ago(state.lastRunAt)}. Running another pays every place a second night's takings and rolls for raids again.`)) return
        res = await request('stRunNight', { force: true })
        if (res.status === 'ok') toast(`Night run: ${usd(res.earned)} into the safes${res.raids ? `, ${res.raids} raid${res.raids === 1 ? '' : 's'}` : ''}.`, 'fa-solid fa-moon')
      } else if (act === 'approve' || act === 'decline') {
        const card = b.closest('[data-req]')
        if (act === 'approve') {
          res = await request('stApprove', {
            requestId: id,
            charge: Number(card.querySelector('[data-st-field="charge"]')?.value || 0),
            sheet: card.querySelector('[data-st-field="sheet"]')?.checked ?? false,
            bills: card.querySelector('[data-st-field="bills"]')?.checked ?? true
          })
          if (res.status === 'declined') { toast(res.reason === 'frozen' ? 'Their account is frozen.' : 'Their bank declined it: not enough between checking and savings. Lower the amount or say no.', 'fa-solid fa-circle-exclamation'); res = null }
        } else {
          const reason = await promptText('Turn it down', 'A reason for them (optional)')
          if (reason === null) return
          res = await request('stDecline', { requestId: id, reason })
        }
      } else if (act === 'hit') {
        const p = state.props.find(x => x.id === id)
        const why = await promptText(`Hit ${p?.name ?? ''}`, p?.type === 'haven' ? 'What happened? (A haven is tossed: Haven down a dot until fixed, unless a ghoul is on the door.)' : `What happened? (The safe is emptied unless defended, and the place closes for ${CLOSED_NIGHTS} nights.)`, p?.type === 'haven' ? 'Someone kicked the door in while you slept.' : 'Cops kicked the back door in.')
        if (why === null) return
        res = await request('stHit', { propId: id, why })
        if (res.status === 'ok') toast(res.lost ? `${usd(res.lost)} taken.` : 'Done.', 'fa-solid fa-burst')
      } else if (act === 'job') {
        const kind = b.closest('.hx-st-row')?.querySelector('[data-st-field="jobKind"]')?.value || 'protect'
        res = await request('stJob', { propId: id, kind, pay: kind === 'collect' ? 0 : 1000 })
        if (res.status === 'ok') toast('Job sent to the owners\' Hustle.', 'fa-solid fa-briefcase')
        else if (res.status === 'noJobs') { toast('Hustle isn\'t active.', 'fa-solid fa-circle-exclamation'); res = null }
      } else if (act === 'import') {
        res = await request('stImport', {})
        if (res.status === 'ok') toast(res.count ? `Brought in ${res.count} haven${res.count === 1 ? '' : 's'}: ${res.names.join('; ')}. Edit each to put it on the map.` : 'Every haven on the sheets is already here.', 'fa-solid fa-file-import')
      } else if (act === 'edit') {
        const p = state.props.find(x => x.id === id)
        const patch = p ? await editProp(p) : null
        if (!patch) return
        res = await request('stEditProp', { propId: id, patch })
      } else if (act === 'remove') {
        const p = state.props.find(x => x.id === id)
        if (!await confirm('Take it away', `${p?.name}: the owner loses it, with its map pin, its bills and what it put on the sheet.`)) return
        const why = await promptText('Take it away', 'What happened? (They see this)', '')
        if (why === null) return
        res = await request('stRemove', { propId: id, why })
      } else if (act === 'grant') {
        const row = b.closest('.hx-st-row')
        const ownerId = row?.querySelector('[data-st-field="grantTo"]')?.value
        if (!ownerId) return
        res = await request('stGrant', { listingId: id, ownerId, sheet: !!row?.querySelector('[data-st-field="grantSheet"]')?.checked })
        if (res.status === 'ok') toast(`Given to ${game.actors.get(ownerId)?.name}.`)
      } else if (act === 'hide') {
        const l = state.listings.find(x => x.id === id)
        if (l) res = await request('stSaveListing', { listing: { ...l, hidden: !l.hidden } })
      } else if (act === 'dupListing') {
        const l = state.listings.find(x => x.id === id)
        if (l) {
          res = await request('stSaveListing', { listing: { ...l, id: null, name: `${l.name} (copy)`, hidden: true } })
          if (res.status === 'ok') { ui.editing = res.id; ui.editingFresh = true; toast('Copied (hidden from players until you show it).', 'fa-solid fa-clone') }
        }
      } else if (act === 'deleteListing') {
        const l = state.listings.find(x => x.id === id)
        if (!await confirm('Delete listing', `Delete ${l?.name}? Anyone who already holds it keeps it.`)) return
        res = await request('stDeleteListing', { listingId: id })
      } else if (act === 'saveListing') {
        const data = readListingForm(root)
        const draftIndex = root.querySelector('.hx-form')?.dataset.draft
        if (ui.editingDraft) data.id = null
        res = await request('stSaveListing', { listing: data })
        if (res.status === 'ok') {
          if (ui.editingDraft && draftIndex !== '') ui.drafts.splice(Number(draftIndex), 1)
          ui.editing = null; ui.editingDraft = null; ui.editingDraftIndex = null
        }
      } else if (act === 'draftSave') {
        const i = Number(b.dataset.i)
        res = await request('stSaveListing', { listing: { ...ui.drafts[i], id: null } })
        if (res.status === 'ok') ui.drafts.splice(i, 1)
      } else if (act === 'draftSaveAll') {
        for (const d of [...(ui.drafts ?? [])]) await request('stSaveListing', { listing: { ...d, id: null } })
        toast(`Listed ${ui.drafts.length}.`)
        ui.drafts = []
        res = { status: 'ok' }
      } else if (act === 'aiGo') {
        ui.aiPrompt = root.querySelector('[data-st-field="aiPrompt"]')?.value ?? ''
        ui.aiBusy = true
        ui.aiOpen = true
        ctx.rerender()
        try {
          const made = await askAiListings({ prompt: ui.aiPrompt, count: ui.aiCount ?? 3, city: ui.aiCity ?? 'Las Vegas' })
          ui.drafts = [...made, ...(ui.drafts ?? [])].slice(0, 12)
          toast(made.length ? `${made.length} draft${made.length === 1 ? '' : 's'} ready below.` : 'The AI didn\'t give back anything usable. Try again.', 'fa-solid fa-wand-magic-sparkles')
        } catch (err) {
          toast(`The AI couldn't do it: ${err?.message ?? err}`, 'fa-solid fa-circle-exclamation')
        } finally { ui.aiBusy = false }
        res = { status: 'ok' }
      }
    } finally {
      ui.busy = false
      b.disabled = false
    }
    if (res && res.status !== 'ok') toast(res.status === 'taken' ? 'Someone already holds that place.' : res.status === 'already' ? 'Already done tonight.' : 'That didn\'t work.', 'fa-solid fa-circle-exclamation')
    ctx.rerender()
  })
}

export { realtorName }
