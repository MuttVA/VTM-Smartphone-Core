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

import { TYPES, TENURES, UPGRADES, USES, usd, shortUsd, cashPerNight, regularsPerNight, normalizeListing, CLOSED_NIGHTS, perText, empire, effectiveHaven, unproject, CITY_BOUNDS, HAVEN_TRAIT_NAMES, isHavenPlace, photosOf, rating } from './rules.js'
import { getState, request, esc, realtorName, sheetBackgrounds, moneyFacts, askAiListings, savePicture, askAiReviews, fillPhotos } from './store.js'
import { pictureHtml, bindPicture } from './picture.js'
import { havenEditHtml, readHavenForm, bindHavenForm } from './haven.js'
import { heroHtml, LOGO, comesChips, sparkline, mapTagText } from './player-view.js'
import { cityMapSvg, clickToUnit } from './citymap.js'
import { realMapHtml, mountRealMaps, findAddress } from './realmap.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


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
  const pcs = chronicleActors().filter(a => a.hasPlayerOwner && a.type !== 'group')
  // Coteries only: factions and organizations (The Camarilla, Touchstones...) don't hold property here.
  const groups = chronicleActors().filter(a => a.type === 'group' && (a.system?.groupType ?? 'coterie') === 'coterie')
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
  const facts = [
    p.haven ? `Haven ${'●'.repeat(effectiveHaven(p))}${p.damaged ? '<s>●</s>' : ''}` : '',
    regularsPerNight(p) ? `${p.vessels}/${regularsPerNight(p)} ${p.type === 'blood' ? 'bags' : 'regulars'}` : '',
    cashPerNight(p) || p.take ? `${usd(cashPerNight(p))} a night` : ''
  ].filter(Boolean)
  return `<article class="hx-pc">
    <div class="hx-pc-top">
      ${heroHtml(p, 'hx-hero-thumb hx-pc-thumb')}
      <div class="hx-pc-text">
        <strong class="hx-pc-name">${esc(p.name)}</strong>
        <span class="hx-pc-sub"><i class="${T.icon}" style="color:${T.color}"></i> ${esc(T.label)} · ${esc(TENURES[p.tenure].label)}${p.loan ? ` · owes ${shortUsd(p.loan)}` : ''}</span>
        ${p.area ? `<span class="hx-pc-sub"><i class="fa-solid fa-location-dot"></i> ${esc(p.area)}${Number.isFinite(p.lat) ? '' : ' · <em>not on the map</em>'}</span>` : Number.isFinite(p.lat) ? '' : '<span class="hx-pc-sub"><em>Not on the map yet</em></span>'}
      </div>
      ${p.closed ? `<span class="hx-status hx-status-closed">Closed ${p.closed}n</span>` : p.damaged ? '<span class="hx-status hx-status-closed">Tossed</span>' : ''}
    </div>
    ${facts.length || p.take ? `<div class="hx-pc-facts">${facts.map(f => `<span>${f}</span>`).join('')}${safeCapOf(p) ? `<span class="hx-pc-safe"><i class="fa-solid fa-vault"></i> ${usd(p.take)}</span>` : ''}</div>` : ''}
    ${!compact && p.upgrades.length ? `<div class="hx-mini-ups">${p.upgrades.map(u => `<span><i class="${UPGRADES[u].icon}"></i> ${esc(UPGRADES[u].label)}</span>`).join('')}</div>` : ''}
    <div class="hx-pc-actions">
      ${compact ? '' : `<button class="hx-pc-act" data-st="edit" data-id="${esc(p.id)}"><i class="fa-solid fa-pen"></i><span>Edit</span></button>`}
      <button class="hx-pc-act hx-pc-act-blood" data-st="hit" data-id="${esc(p.id)}"><i class="fa-solid fa-burst"></i><span>Hit</span></button>
      ${!compact && jobs ? `<button class="hx-pc-act" data-st="job" data-id="${esc(p.id)}"><i class="fa-solid fa-briefcase"></i><span>Job</span></button>` : ''}
      ${compact ? '' : `<button class="hx-pc-act hx-pc-act-ghost" data-st="remove" data-id="${esc(p.id)}"><i class="fa-solid fa-trash"></i><span>Take</span></button>`}
    </div>
  </article>`
}

const safeCapOf = (p) => ['front', 'club', 'blood'].includes(p.type) || p.uses.includes('rentout')

/* ----- the place editor: a sheet inside the phone */

const CITY_NAMES = (cur) => [...new Set([...Object.keys(CITY_BOUNDS), cur].filter(Boolean))]

function dotsField (key, label, value, max = 5) {
  return `<div class="hx-ed-field"><span class="hx-ed-lbl">${label}</span>
    <div class="hx-dots" data-dots="${key}">${Array.from({ length: max + 1 }, (_, n) => `<button type="button" class="hx-dot-btn${n === 0 ? ' is-zero' : ''}${n && n <= value ? ' on' : ''}${n === value ? ' is-cur' : ''}" data-n="${n}" aria-label="${n}">${n === 0 ? '<i class="fa-solid fa-ban"></i>' : ''}</button>`).join('')}</div>
    <input type="hidden" data-ed="${key}" value="${value}"></div>`
}

function stepField (key, label, value, { step = 1, min = 0, max = 99, money = false } = {}) {
  return `<div class="hx-ed-field"><span class="hx-ed-lbl">${label}</span>
    <div class="hx-step"><button type="button" data-step="-${step}" aria-label="Less"><i class="fa-solid fa-minus"></i></button>
    <span class="hx-step-in">${money ? '<i>$</i>' : ''}<input type="number" inputmode="numeric" data-ed="${key}" min="${min}" max="${max}" step="${step}" value="${value}"></span>
    <button type="button" data-step="${step}" aria-label="More"><i class="fa-solid fa-plus"></i></button></div></div>`
}

function mapPickHtml (p, attr) {
  const has = Number.isFinite(p.lat) && Number.isFinite(p.lng)
  const city = p.city || 'Las Vegas'
  const picked = has ? { lat: p.lat, lng: p.lng } : null
  return `<div class="hx-mapwrap hx-mapwrap-pick" data-pick-for="${attr}">${realMapHtml({ pick: true, picked }, cityMapSvg({ city, picked, cls: 'is-pick' }))}</div>
    <div class="hx-addr" data-addr-for="${attr}">
      <div class="hx-addr-row"><i class="fa-solid fa-magnifying-glass"></i><input type="text" data-${attr}="address" value="${esc(p.address ?? '')}" placeholder="Type an address, e.g. 3570 S Las Vegas Blvd" autocomplete="off">
        <button type="button" class="hx-btn hx-btn-sm" data-addr-go>Find</button></div>
      <div class="hx-addr-hits" data-addr-hits></div>
    </div>
    <div class="hx-pick-row"><span class="hx-pick-note">${has ? '<i class="fa-solid fa-location-dot"></i> Pinned. Tap anywhere to move it.' : '<i class="fa-regular fa-hand-pointer"></i> Tap the map where it is.'}</span>
      <button type="button" class="hx-btn hx-btn-sm hx-btn-ghost" data-st="clearSpot" data-for="${attr}" ${has ? '' : 'hidden'}>Off the map</button></div>
    <input type="hidden" data-${attr}="lat" value="${has ? p.lat : ''}"><input type="hidden" data-${attr}="lng" value="${has ? p.lng : ''}">`
}

function section (icon, title, body, hint = '') {
  return `<section class="hx-ed-sec"><h3 class="hx-ed-h"><i class="${icon}"></i> ${title}</h3>${body}${hint ? `<p class="hx-hint">${hint}</p>` : ''}</section>`
}

function propEditor (p) {
  if (!p) return '<div class="hx-empty"><strong>That place is gone.</strong></div>'
  const owner = game.actors.get(p.ownerId)
  const scout = !!game.modules.get('vtm-chronicle-scout')?.active
  const upOpts = Object.entries(UPGRADES).filter(([, u]) => u.types.includes(p.type))
  const useOpts = p.type === 'haven' ? ['live', 'rentout'] : ['run', 'rentout', 'live']
  const earns = safeCapOf(p) || p.cash > 0 || p.take > 0
  return `<form class="hx-ed" data-prop="${esc(p.id)}" onsubmit="return false">
    <div class="hx-ed-title"><button type="button" class="hx-icon-btn" data-st="cancelProp" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button>
      <div><span class="hx-muted">Editing · ${esc(owner?.name ?? 'Unknown owner')}</span><strong>${esc(p.name)}</strong></div></div>
    ${pictureHtml(p, { gm: true, scout })}
    <input type="hidden" data-ed="img" value="${esc(p.img)}">
    ${section('fa-solid fa-signature', 'Name and place', `
      <label class="hx-field"><span>Name</span><textarea data-ed="name" rows="2" class="hx-ed-name">${esc(p.name)}</textarea></label>
      <div class="hx-form-grid">
        <label class="hx-field"><span>Neighborhood</span><input type="text" data-ed="area" value="${esc(p.area)}" placeholder="Paradise, Fremont…"></label>
        <label class="hx-field"><span>City</span><select data-ed="city">${CITY_NAMES(p.city).map(c => `<option${c === p.city ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      </div>`)}
    ${section('fa-solid fa-map-location-dot', 'Where it is', mapPickHtml(p, 'ed'), 'The pin moves on everyone\'s map when you save.')}
    ${section('fa-solid fa-file-signature', 'How it\'s held', `
      <div class="hx-seg-row" data-seg="tenure">${Object.entries(TENURES).map(([k, t]) => `<button type="button" class="hx-seg-btn${p.tenure === k ? ' on' : ''}" data-v="${k}"><i class="${t.icon}"></i> ${esc(t.label)}</button>`).join('')}</div>
      <input type="hidden" data-ed="tenure" value="${esc(p.tenure)}">
      <div class="hx-ed-loan"${p.tenure === 'mortgage' ? '' : ' hidden'}>${stepField('loan', 'Mortgage still owed', p.loan, { step: 1000, max: 100000000, money: true })}</div>
      <span class="hx-ed-lbl">What it's for</span>
      <div class="hx-uses">${useOpts.map(u => `<label class="hx-use${p.uses.includes(u) ? ' on' : ''}"><input type="checkbox" data-ed-use="${u}" ${p.uses.includes(u) ? 'checked' : ''}><i class="${USES[u].icon}"></i> ${esc(USES[u].label)}</label>`).join('')}</div>`,
      'Changing these doesn\'t add or stop bills. Bills follow the deal it was bought on.')}
    ${section('fa-solid fa-moon', 'Tonight', `
      <div class="hx-ed-grid">
        ${earns ? stepField('take', 'In the safe', p.take, { step: 50, max: 10000000, money: true }) : ''}
        ${stepField('vessels', p.type === 'blood' ? 'Bags left' : 'Regulars left', p.vessels, { max: 10 })}
        ${stepField('closed', 'Closed for (nights)', p.closed, { max: 30 })}
      </div>
      <label class="hx-switch"><input type="checkbox" data-ed="damaged" ${p.damaged ? 'checked' : ''}><span class="hx-switch-ui"></span> Tossed in a raid (Haven one dot down until fixed)</label>`)}
    ${section('fa-solid fa-gem', 'What it gives', `
      ${earns ? stepField('cash', p.type === 'haven' ? 'Rent coming in a night' : 'Takings a night', p.cash, { step: 10, max: 1000000, money: true }) : ''}
      <div class="hx-ed-grid hx-ed-grid-2">${dotsField('haven', 'Haven', p.haven)}${dotsField('herd', 'Herd (regulars)', p.herd)}</div>`)}
    ${upOpts.length ? section('fa-solid fa-screwdriver-wrench', 'Upgrades', `<div class="hx-ed-ups">${upOpts.map(([id, u]) => `<label class="hx-ed-up${p.upgrades.includes(id) ? ' on' : ''}"><input type="checkbox" data-ed-up="${id}" ${p.upgrades.includes(id) ? 'checked' : ''}><i class="${u.icon}"></i><span>${esc(u.label)}</span></label>`).join('')}</div>`) : ''}
    ${isHavenPlace(p) ? section('fa-solid fa-house-chimney-window', 'The haven', havenEditHtml(p, { gm: true }), p.ownerId && game.actors.get(p.ownerId)?.type === 'group' ? 'This is the coterie\'s Haven in the Coteries app too.' : '') : ''}
    ${section('fa-solid fa-feather', 'A note for the owner', `<textarea data-ed="note" rows="3" placeholder="They see this on the place's page.">${esc(p.note)}</textarea>`)}
    <div class="hx-ed-foot">
      <button type="button" class="hx-btn" data-st="cancelProp">Cancel</button>
      <button type="button" class="hx-btn hx-btn-gold" data-st="saveProp" data-id="${esc(p.id)}"><i class="fa-solid fa-floppy-disk"></i> Save</button>
    </div>
  </form>`
}

function readPropForm (root) {
  const form = root.querySelector('.hx-ed')
  const v = (k) => form.querySelector(`[data-ed="${k}"]`)
  const patch = {}
  for (const k of ['name', 'area', 'address', 'city', 'note', 'tenure', 'img']) patch[k] = (v(k)?.value ?? '').trim()
  patch.name = patch.name.replace(/\s+/g, ' ')
  for (const k of ['take', 'vessels', 'closed', 'cash', 'herd', 'haven', 'loan']) if (v(k)) patch[k] = Math.max(0, Number(v(k).value) || 0)
  for (const k of ['lat', 'lng']) patch[k] = v(k)?.value === '' ? null : Number(v(k)?.value)
  patch.damaged = !!v('damaged')?.checked
  patch.upgrades = [...form.querySelectorAll('[data-ed-up]')].filter(x => x.checked).map(x => x.dataset.edUp)
  Object.assign(patch, readHavenForm(form) ?? {})
  const uses = [...form.querySelectorAll('[data-ed-use]')].filter(x => x.checked).map(x => x.dataset.edUse)
  if (uses.length) patch.uses = uses
  return patch
}

function placesHtml (state, ui) {
  if (ui.editingProp) return propEditor(state.props.find(p => p.id === ui.editingProp))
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
  const noPics = state.listings.filter(l => photosOf(l).length < 2).length
  const noReviews = state.listings.filter(l => !l.reviews.length).length
  return `<div class="hx-st-row"><button class="hx-btn hx-btn-gold hx-btn-sm" data-st="new"><i class="fa-solid fa-plus"></i> New listing</button>
      <button class="hx-btn hx-btn-sm" data-st="fillPhotos" ${ui.photoBusy ? 'disabled' : ''} title="Photos from Unsplash through Scene Scout's helper (it must be running on this computer). Places with fewer than 4 pictures get topped up.">${ui.photoBusy ? '<i class="fa-solid fa-spinner fa-spin"></i> Finding…' : `<i class="fa-solid fa-images"></i> Fill photos${noPics ? ` (${noPics})` : ''}`}</button>
      ${forge?.active ? `<button class="hx-btn hx-btn-sm" data-st="reviewsAll" ${ui.reviewBusy ? 'disabled' : ''} title="The AI writes a host and a few in-world reviews for every listing that has none.">${ui.reviewBusy ? `<i class="fa-solid fa-spinner fa-spin"></i> ${esc(ui.reviewBusy)}` : `<i class="fa-solid fa-star"></i> Write reviews${noReviews ? ` (${noReviews})` : ''}`}</button>` : ''}
      ${cities.length > 1 ? `<select data-st-field="cityFilter"><option value="all">Every city</option>${cities.map(c => `<option${c === city ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>` : ''}</div>
    ${ai}${drafts}
    ${shown.map(l => {
      const owner = taken.get(l.id)
      return `<article class="hx-st-card hx-st-listing hx-st-air${l.hidden ? ' is-hidden' : ''}">
        <div class="hx-st-air-photo">${heroHtml(l)}<span class="hx-st-air-count"><i class="fa-regular fa-images"></i> ${photosOf(l).length}</span>${l.hidden ? '<span class="hx-badge hx-badge-sold">Hidden</span>' : ''}</div>
        <div class="hx-st-listing-top"><div><strong>${esc(l.name)}</strong>${l.reviews.length ? `<span class="hx-air-rate"><i class="fa-solid fa-star"></i> ${rating(l.reviews).toFixed(2)} · ${l.reviews.length}${l.host ? ` · ${esc(l.host.name)}` : ''}</span>` : ''}<span class="hx-muted">${esc(TYPES[l.type].label)} · ${esc(l.area || '—')} · ${esc(mapTagText(l))}${l.price && l.rent ? ` or ${shortUsd(l.rent)}/${l.rentEvery === 'week' ? 'wk' : 'mo'}` : ''}</span>
        <span class="hx-muted">${[l.haven ? `Haven ${l.haven}` : '', l.herd ? `Herd ${l.herd}` : '', l.cash ? `${usd(l.cash)}/night` : '', l.comes.length ? `${l.comes.length} merit${l.comes.length === 1 ? '' : 's'}/flaw${l.comes.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}</span></div></div>
        ${owner ? `<p class="hx-hint"><i class="fa-solid fa-key"></i> Held by ${esc(game.actors.get(owner.ownerId)?.name ?? '?')}</p>` : `<div class="hx-st-row"><select data-st-field="grantTo">${ownerOptions()}</select><label class="hx-check" title="Add its Haven, Herd and what it comes with to the new owner's sheet"><input type="checkbox" data-st-field="grantSheet"> Sheet</label><button class="hx-btn hx-btn-sm" data-st="grant" data-id="${esc(l.id)}">Give</button></div>`}
        <div class="hx-st-row hx-st-btns">
          <button class="hx-btn hx-btn-sm" data-st="editListing" data-id="${esc(l.id)}"><i class="fa-solid fa-pen"></i> Edit</button>
          <button class="hx-btn hx-btn-sm" data-st="dupListing" data-id="${esc(l.id)}" title="Duplicate"><i class="fa-solid fa-clone"></i></button>
          ${forge?.active ? `<button class="hx-btn hx-btn-sm" data-st="reviews" data-id="${esc(l.id)}" title="${l.reviews.length ? 'Write a new host and reviews' : 'Write a host and reviews'}" ${ui.reviewBusy ? 'disabled' : ''}><i class="fa-solid fa-star"></i></button>` : ''}
          <button class="hx-btn hx-btn-sm hx-btn-ghost" data-st="hide" data-id="${esc(l.id)}">${l.hidden ? 'Show' : 'Hide'}</button>
          <button class="hx-btn hx-btn-sm hx-btn-ghost" data-st="deleteListing" data-id="${esc(l.id)}"><i class="fa-solid fa-trash"></i></button>
        </div>
      </article>`
    }).join('')}`
}

const KNOWN = HAVEN_TRAIT_NAMES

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
  const city = l.city || 'Las Vegas'
  return `<form class="hx-form" data-listing="${esc(l.id ?? '')}" data-draft="${ui.editingDraftIndex ?? ''}">
    <label class="hx-field"><span>Name</span><textarea data-lf="name" rows="2" class="hx-ed-name">${esc(l.name)}</textarea></label>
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
    ${pictureHtml(l, { gm: true, scout: !!game.modules.get('vtm-chronicle-scout')?.active })}
    <input type="hidden" data-lf="img" value="${esc(l.img)}">
    <div class="hx-label">Where it is</div>
    ${mapPickHtml({ ...l, city }, 'lf')}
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
  const body = tab === 'inbox' ? inboxHtml(state) : tab === 'listings' ? listingsHtml(state, ui) : tab === 'empire' ? empireHtml(state) : placesHtml(state, ui)
  const scroller = el.querySelector('.hx-body')
  const keep = scroller ? scroller.scrollTop : 0
  el.innerHTML = `<div class="hx hx-st">
    <header class="hx-head">${LOGO}<div class="hx-head-text"><strong class="hx-title">Airbnb</strong><span class="hx-sub">Storyteller · night run ${ago(state.lastRunAt)}</span></div>
      <button class="hx-btn hx-btn-sm hx-btn-gold hx-night-btn" data-st="night" title="Run the night: takings, regulars and raids for every place. Night Desk's Dusk does this by itself."><i class="fa-solid fa-moon"></i><span>Night</span></button></header>
    ${tabsHtml(tab, state)}
    <div class="hx-body">${body}</div>
  </div>`
  if (keep && !ui.editingFresh) el.querySelector('.hx-body').scrollTop = keep
  if (ui.editingFresh) el.querySelector('.hx-body').scrollTop = 0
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

/** Which Hustle job to send: trouble on the way, or someone who owes the place. */
async function askJob (p) {
  const D = DialogV2()
  if (!D) return 'protect'
  try {
    return await D.wait({
      window: { title: `Hustle job: ${p?.name ?? ''}` },
      content: '<p>The owners get it in Hustle.</p><p><b>Trouble on the way</b>: if they fail, the place is hit.<br><b>Someone owes the place</b>: if they do it, the money comes in.</p>',
      buttons: [
        { action: 'protect', label: 'Trouble on the way', icon: 'fa-solid fa-shield-halved', default: true },
        { action: 'collect', label: 'Someone owes the place', icon: 'fa-solid fa-hand-holding-dollar' }
      ],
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

function wire (el, ui, ctx) {
  const root = el.querySelector('.hx')
  // Typing in the AI box and the city filter shouldn't redraw.
  root.querySelector('[data-st-field="aiPrompt"]')?.addEventListener('input', (ev) => { ui.aiPrompt = ev.target.value })
  root.querySelector('[data-st-field="aiCount"]')?.addEventListener('change', (ev) => { ui.aiCount = Number(ev.target.value) })
  root.querySelector('[data-st-field="aiCity"]')?.addEventListener('change', (ev) => { ui.aiCity = ev.target.value })
  root.querySelector('[data-st-field="cityFilter"]')?.addEventListener('change', (ev) => { ui.cityFilter = ev.target.value; ctx.rerender() })
  root.querySelector('details.hx-ai')?.addEventListener('toggle', (ev) => { ui.aiOpen = ev.target.open })
  // Tap the map to place a listing or a place.
  root.querySelectorAll('[data-pick-for]').forEach(bindPick)
  function bindPick (wrap) {
    const attr = wrap.dataset.pickFor
    const svg = wrap.querySelector('.hx-map.is-pick')
    if (!svg || svg.dataset.bound) return
    svg.dataset.bound = '1'
    svg.addEventListener('click', (ev) => {
      const u = clickToUnit(svg, ev)
      const cityName = root.querySelector(`[data-${attr}="city"]`)?.value || 'Las Vegas'
      const ll = unproject(u.x, u.y, CITY_BOUNDS[cityName] ?? CITY_BOUNDS['Las Vegas'])
      setSpot(attr, ll, cityName)
    })
  }
  // The real map (Nocturne Maps) places the pin itself; this only fills the fields.
  mountRealMaps(root, { pick: (ll, mapEl) => { const w = mapEl.closest('[data-pick-for]'); if (w) setSpot(w.dataset.pickFor, ll, null, true) } })
  // Type an address: Nocturne Maps' search (Geoapify with its key, the free one without) finds it on the map.
  root.querySelectorAll('[data-addr-for]').forEach(box => {
    if (box.dataset.bound) return
    box.dataset.bound = '1'
    const attr = box.dataset.addrFor
    const input = box.querySelector('input')
    const hits = box.querySelector('[data-addr-hits]')
    const find = async () => {
      const q = input.value.trim()
      if (!q) return
      const cityName = root.querySelector(`[data-${attr}="city"]`)?.value || 'Las Vegas'
      hits.innerHTML = '<span class="hx-hint"><i class="fa-solid fa-spinner fa-spin"></i> Looking…</span>'
      let found = []
      try { found = await findAddress(/\d|,/.test(q) && !new RegExp(cityName, 'i').test(q) ? `${q}, ${cityName}` : q, cityName) } catch (err) { console.warn(err) }
      if (!found.length) { hits.innerHTML = '<span class="hx-hint">Nothing found. Try the street number and name, or tap the map.</span>'; return }
      hits.innerHTML = found.slice(0, 4).map((f, i) => `<button type="button" class="hx-addr-hit" data-i="${i}"><i class="fa-solid fa-location-dot"></i><span><strong>${esc(f.name)}</strong>${f.address ? `<span>${esc(f.address)}</span>` : ''}</span></button>`).join('')
      hits.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => {
        const f = found[Number(b.dataset.i)]
        const ll = { lat: Math.round(f.lat * 1e5) / 1e5, lng: Math.round(f.lng * 1e5) / 1e5 }
        input.value = [f.name, f.address].filter(Boolean).join(', ')
        const real = root.querySelector(`[data-pick-for="${attr}"] [data-realmap]`)
        real?._hxSetPick?.(ll)
        setSpot(attr, ll, cityName, !!real)
        hits.innerHTML = ''
      }))
    }
    box.querySelector('[data-addr-go]').addEventListener('click', (ev) => { ev.preventDefault(); find() })
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); find() } })
  })
  function setSpot (attr, ll, cityName, fromReal = false) {
    const wrap = root.querySelector(`[data-pick-for="${attr}"]`)
    if (!wrap) return
    root.querySelector(`[data-${attr}="lat"]`).value = ll ? ll.lat : ''
    root.querySelector(`[data-${attr}="lng"]`).value = ll ? ll.lng : ''
    const real = wrap.querySelector('[data-realmap]')
    if (real) { if (!ll) real._hxClearPick?.() } else if (!fromReal) wrap.innerHTML = cityMapSvg({ city: cityName || 'Las Vegas', picked: ll, cls: 'is-pick' })
    const note = wrap.parentElement.querySelector('.hx-pick-note')
    if (note) note.innerHTML = ll ? '<i class="fa-solid fa-location-dot"></i> Pinned. Tap anywhere to move it.' : '<i class="fa-regular fa-hand-pointer"></i> Tap the map where it is.'
    const clear = wrap.parentElement.querySelector(`[data-st="clearSpot"][data-for="${attr}"]`)
    if (clear) clear.hidden = !ll
    bindPick(wrap)
  }
  // Pictures: the place editor and the listing form.
  for (const [attr, nameKey] of [['ed', 'name'], ['lf', 'name']]) {
    const form = root.querySelector(attr === 'ed' ? '.hx-ed' : '.hx-form')
    const block = form?.querySelector('[data-pic]')
    if (!block) continue
    const field = form.querySelector(`[data-${attr}="img"]`)
    bindPicture(block, {
      gm: true,
      toast: (t) => toast(t, 'fa-solid fa-image'),
      current: () => field?.value ?? '',
      scoutQuery: () => `${form.querySelector(`[data-${attr}="area"]`)?.value || form.querySelector(`[data-${attr}="${nameKey}"]`)?.value || ''} ${form.querySelector(`[data-${attr}="city"]`)?.value || 'Las Vegas'} at night`.trim(),
      scoutDir: () => { try { return game.settings.get('vtm-chronicle-scout', 'outDir') || `worlds/${game.world.id}/assets/scenes` } catch { return '' } },
      apply: async ({ path, dataUrl }) => {
        const out = dataUrl ? await savePicture(dataUrl, form.querySelector(`[data-${attr}="${nameKey}"]`)?.value || 'place') : path
        if (dataUrl && !out) throw new Error('Foundry wouldn\'t save the file (check you may upload files).')
        if (field) field.value = out ?? ''
        if (block.querySelector('[data-pic-act="clear"]') == null && out) block.querySelector('.hx-pic-btns')?.insertAdjacentHTML('beforeend', '<button type="button" class="hx-btn hx-btn-sm hx-btn-ghost" data-pic-act="clear" aria-label="No picture"><i class="fa-solid fa-trash"></i></button>')
        if (!out) block.querySelector('[data-pic-act="clear"]')?.remove()
        return out ?? ''
      }
    })
  }
  // The place editor's own controls change in place, without redrawing.
  bindHavenForm(root)
  const ed = root.querySelector('.hx-ed')
  if (ed) {
    ed.addEventListener('click', (ev) => {
      const dot = ev.target.closest('.hx-dot-btn')
      if (dot) {
        const box = dot.closest('[data-dots]')
        const n = Number(dot.dataset.n)
        box.parentElement.querySelector(`[data-ed="${box.dataset.dots}"]`).value = n
        box.querySelectorAll('.hx-dot-btn').forEach(x => { const k = Number(x.dataset.n); x.classList.toggle('on', k > 0 && k <= n); x.classList.toggle('is-cur', k === n) })
        return
      }
      const step = ev.target.closest('[data-step]')
      if (step) {
        const input = step.parentElement.querySelector('input')
        const next = Math.min(Number(input.max) || Infinity, Math.max(Number(input.min) || 0, (Number(input.value) || 0) + Number(step.dataset.step)))
        input.value = next
        return
      }
      const seg = ev.target.closest('[data-seg] .hx-seg-btn')
      if (seg) {
        const row = seg.closest('[data-seg]')
        row.querySelectorAll('.hx-seg-btn').forEach(x => x.classList.toggle('on', x === seg))
        ed.querySelector(`[data-ed="${row.dataset.seg}"]`).value = seg.dataset.v
        const loan = ed.querySelector('.hx-ed-loan')
        if (loan) loan.hidden = seg.dataset.v !== 'mortgage'
      }
    })
    ed.addEventListener('change', (ev) => {
      const box = ev.target.closest('[data-ed-up], [data-ed-use]')
      if (box) box.closest('label')?.classList.toggle('on', box.checked)
      if (ev.target.matches('[data-ed="city"]')) {
        const lat = ed.querySelector('[data-ed="lat"]').value
        setSpot('ed', lat === '' ? null : { lat: Number(lat), lng: Number(ed.querySelector('[data-ed="lng"]').value) }, ev.target.value)
      }
    })
  }
  root.querySelector('.hx-form [data-lf="city"]')?.addEventListener('change', (ev) => {
    const lat = root.querySelector('[data-lf="lat"]').value
    setSpot('lf', lat === '' ? null : { lat: Number(lat), lng: Number(root.querySelector('[data-lf="lng"]').value) }, ev.target.value)
  })
  root.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-st]')
    if (!b || b.disabled) return
    const id = b.dataset.id
    const state = getState()
    const act = b.dataset.st
    if (act === 'aiToggle') return
    if (act === 'tab') { ui.tab = b.dataset.tab; ui.editing = null; ui.editingDraft = null; ui.editingProp = null; return ctx.rerender() }
    if (act === 'new') { ui.editing = 'new'; ui.editingDraft = null; ui.editingFresh = true; return ctx.rerender() }
    if (act === 'editListing') { ui.editing = id; ui.editingDraft = null; ui.editingFresh = true; return ctx.rerender() }
    if (act === 'cancelEdit') { ui.editing = null; ui.editingDraft = null; ui.editingDraftIndex = null; return ctx.rerender() }
    if (act === 'comeAdd') { ev.preventDefault(); root.querySelector('.hx-comes-edit')?.insertAdjacentHTML('beforeend', comesRow()); return }
    if (act === 'comeDrop') { ev.preventDefault(); b.closest('[data-come]')?.remove(); return }
    if (act === 'clearSpot') { ev.preventDefault(); const attr = b.dataset.for; return setSpot(attr, null, root.querySelector(`[data-${attr}="city"]`)?.value) }
    if (act === 'edit') { ui.editingProp = id; ui.editingFresh = true; return ctx.rerender() }
    if (act === 'cancelProp') { ui.editingProp = null; ui.editingFresh = true; return ctx.rerender() }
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
        const kind = await askJob(state.props.find(x => x.id === id))
        if (!kind) return
        res = await request('stJob', { propId: id, kind, pay: kind === 'collect' ? 0 : 1000 })
        if (res.status === 'ok') toast('Job sent to the owners\' Hustle.', 'fa-solid fa-briefcase')
        else if (res.status === 'noJobs') { toast('Hustle isn\'t active.', 'fa-solid fa-circle-exclamation'); res = null }
      } else if (act === 'import') {
        res = await request('stImport', {})
        if (res.status === 'ok') toast(res.count ? `Brought in ${res.count} haven${res.count === 1 ? '' : 's'}: ${res.names.join('; ')}. Edit each to put it on the map.` : 'Every haven on the sheets is already here.', 'fa-solid fa-file-import')
      } else if (act === 'saveProp') {
        const patch = readPropForm(root)
        if (!patch.name) { toast('It needs a name.', 'fa-solid fa-circle-exclamation'); return }
        res = await request('stEditProp', { propId: id, patch })
        if (res.status === 'ok') { ui.editingProp = null; ui.editingFresh = true; toast('Saved.', 'fa-solid fa-floppy-disk') }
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
      } else if (act === 'fillPhotos') {
        ui.photoBusy = true
        ctx.rerender()
        try {
          const r = await fillPhotos({ per: 4 })
          toast(r.reason === 'needs-helper' ? 'Start Scene Scout\'s helper on this computer first (it fetches the photos).'
            : r.reason === 'no-unsplash-key' ? 'Scene Scout\'s helper has no Unsplash key.'
              : r.reason === 'enough' ? 'Every listing already has photos.'
                : r.places ? `${r.given} photo${r.given === 1 ? '' : 's'} for ${r.places} place${r.places === 1 ? '' : 's'}.${r.limited ? ' Unsplash says to wait an hour for the rest.' : ''}`
                  : r.limited ? 'Unsplash says to wait an hour.' : 'No photos came back. Try again later.', 'fa-solid fa-images')
        } catch (err) {
          toast(`Couldn't get photos: ${err?.message ?? err}`, 'fa-solid fa-circle-exclamation')
        } finally { ui.photoBusy = false }
        res = { status: 'ok' }
      } else if (act === 'reviews' || act === 'reviewsAll') {
        const list = act === 'reviews' ? state.listings.filter(l => l.id === id) : state.listings.filter(l => !l.reviews.length)
        let done = 0
        try {
          for (const l of list) {
            ui.reviewBusy = list.length > 1 ? `${done + 1} of ${list.length}…` : 'Writing…'
            ctx.rerender()
            const out = await askAiReviews(l)
            if (out.reviews.length || out.host) { await request('stReviews', { listingId: l.id, host: out.host, reviews: out.reviews }); done++ }
          }
          toast(done ? `Host and reviews written for ${done} listing${done === 1 ? '' : 's'}.` : 'The AI didn\'t give back anything usable. Try again.', 'fa-solid fa-star')
        } catch (err) {
          toast(`The AI couldn't do it: ${err?.message ?? err}`, 'fa-solid fa-circle-exclamation')
        } finally { ui.reviewBusy = null }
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
