/**
 * Holdings: the Storyteller's side, on the GM's own phone.
 *
 *   Inbox     offers, claims, upgrades and sales to answer (charge through the Bank, or free)
 *   Places    every owned place: hit it, close it, take it away, change the safe by hand
 *   Listings  the catalog: add, edit, hide, delete, or hand a place to someone outright
 *   Run the night (top bar): takings and regulars for every place, once a night. Night Desk's
 *   Dusk does it by itself.
 */

import { TYPES, UPGRADES, usd, shortUsd, cashPerNight, regularsPerNight, normalizeListing, CLOSED_NIGHTS } from './rules.js'
import { getState, request, esc, realtorName, sheetBackgrounds } from './store.js'
import { heroHtml, LOGO } from './player-view.js'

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
  return { pcs, groups, rest: [] }
}

function ownerOptions (selected = '') {
  const { pcs, groups, rest } = owners()
  const opt = (a) => `<option value="${esc(a.id)}"${a.id === selected ? ' selected' : ''}>${esc(a.name)}</option>`
  return `${pcs.length ? `<optgroup label="Player characters">${pcs.map(opt).join('')}</optgroup>` : ''}${groups.length ? `<optgroup label="Coteries">${groups.map(opt).join('')}</optgroup>` : ''}${rest.length ? `<optgroup label="Others">${rest.map(opt).join('')}</optgroup>` : ''}`
}

function tabsHtml (tab, state) {
  const t = (id, label, n = 0) => `<button class="hx-seg${tab === id ? ' on' : ''}" data-st="tab" data-tab="${id}">${label}${n ? ` <b>${n}</b>` : ''}</button>`
  return `<div class="hx-segs">${t('inbox', 'Inbox', state.requests.length)}${t('places', 'Places', state.props.length)}${t('listings', 'Listings')}</div>`
}

/** What the Storyteller wants to know before saying yes: the buyer's money, and Haven/Herd already on the sheet. */
function requestFacts (r, state) {
  const buyer = game.actors.get(r.actorId)
  const owner = game.actors.get(r.ownerId ?? r.actorId)
  const lines = []
  const bank = game.modules.get('vtm-chronicle-phone-bank')
  if (bank?.active && buyer && r.kind !== 'sell') {
    let sum = null
    try { sum = bank.api?.summary?.(buyer) } catch { sum = null }
    if (sum) {
      const short = (r.price || 0) > sum.balance
      lines.push(`<span class="${short ? 'warn' : ''}">${esc(buyer.name)}: <b>${usd(sum.balance)}</b> ${sum.style === 'ledger' ? 'cash' : 'in the bank'}, Resources <b>${sum.dots}</b>${short ? '. The charge would put them in the red.' : ''}</span>`)
    }
  }
  let sheetDefault = true
  if ((r.kind === 'buy' || r.kind === 'claim') && owner) {
    const l = state.listings.find(x => x.id === r.listingId)
    const has = sheetBackgrounds(owner)
    const dup = []
    if (l?.haven && has.haven) dup.push(`Haven ${has.haven}`)
    if (l?.herd && has.herd) dup.push(`Herd ${has.herd}`)
    if (dup.length) {
      sheetDefault = false
      lines.push(`<span class="warn">${esc(owner.name)} already has ${dup.join(' and ')} on the sheet. Ticking the box adds a second background.</span>`)
    }
  }
  return { html: lines.length ? `<div class="hx-facts">${lines.join('')}</div>` : '', sheetDefault }
}

function inboxHtml (state) {
  if (!state.requests.length) return '<div class="hx-empty"><i class="fa-solid fa-inbox"></i><strong>Nothing waiting</strong><span>Offers, claims, upgrades and sales from players land here.</span></div>'
  const KIND = { buy: ['Offer', 'fa-solid fa-file-signature'], claim: ['Claim', 'fa-solid fa-flag'], upgrade: ['Upgrade', 'fa-solid fa-screwdriver-wrench'], sell: ['Sale', 'fa-solid fa-sign-hanging'] }
  return state.requests.map(r => {
    const [label, icon] = KIND[r.kind] ?? ['Request', 'fa-solid fa-key']
    const payIn = r.kind === 'sell'
    const facts = requestFacts(r, state)
    return `<article class="hx-st-card" data-req="${esc(r.id)}">
      <div class="hx-st-card-head"><i class="${icon}"></i><strong>${label}</strong><span class="hx-muted">${ago(r.at)}</span></div>
      <p>${esc(r.title || r.name)}</p>
      ${r.note ? `<p class="hx-quote">"${esc(r.note)}"</p>` : ''}
      ${facts.html}
      <div class="hx-st-row">
        <label class="hx-field hx-field-inline"><span>${payIn ? 'Pay them' : 'Charge'}</span><input type="number" min="0" step="100" data-st-field="charge" value="${Math.round(r.price || 0)}"></label>
        ${r.kind === 'buy' || r.kind === 'claim' ? `<label class="hx-check"><input type="checkbox" data-st-field="sheet" ${facts.sheetDefault ? 'checked' : ''}> Add Haven / Herd to the sheet</label>` : ''}
      </div>
      <div class="hx-st-row hx-st-btns">
        <button class="hx-btn hx-btn-gold hx-btn-sm" data-st="approve" data-id="${esc(r.id)}"><i class="fa-solid fa-check"></i> Yes</button>
        <button class="hx-btn hx-btn-sm" data-st="decline" data-id="${esc(r.id)}"><i class="fa-solid fa-xmark"></i> No</button>
      </div>
      <p class="hx-hint">${payIn ? 'Paid into their account through the Bank.' : 'Charged to their account through the Bank (0 = free). A big buy may call for a Resources roll first; make it in chat if so.'}</p>
    </article>`
  }).join('')
}

function placesHtml (state) {
  if (!state.props.length) return '<div class="hx-empty"><i class="fa-solid fa-city"></i><strong>Nobody owns anything yet</strong><span>Answer an offer, or hand a place over from Listings.</span></div>'
  const byOwner = new Map()
  for (const p of state.props) {
    if (!byOwner.has(p.ownerId)) byOwner.set(p.ownerId, [])
    byOwner.get(p.ownerId).push(p)
  }
  return [...byOwner].map(([ownerId, props]) => `<div class="hx-label">${esc(game.actors.get(ownerId)?.name ?? 'Unknown owner')}</div>
    ${props.map(p => `<article class="hx-st-card hx-st-place">
      <div class="hx-st-card-head"><i class="${TYPES[p.type].icon}" style="color:${TYPES[p.type].color}"></i><strong>${esc(p.name)}</strong>${p.closed ? `<span class="hx-status hx-status-closed">Closed ${p.closed}n</span>` : ''}</div>
      <div class="hx-st-stats">
        ${p.cash ? `<span>Safe <b>${usd(p.take)}</b></span><span>${usd(cashPerNight(p))}/night</span>` : ''}
        ${regularsPerNight(p) ? `<span>Regulars <b>${p.vessels}/${regularsPerNight(p)}</b></span>` : ''}
        ${p.haven ? `<span>Haven <b>${p.haven}</b></span>` : ''}
        <span class="hx-muted">${p.how}${p.paid ? ` · ${shortUsd(p.paid)}` : ''}</span>
      </div>
      ${p.upgrades.length ? `<div class="hx-mini-ups">${p.upgrades.map(u => `<span><i class="${UPGRADES[u].icon}"></i> ${esc(UPGRADES[u].label)}</span>`).join('')}</div>` : ''}
      <div class="hx-st-row hx-st-btns">
        <button class="hx-btn hx-btn-sm hx-btn-blood" data-st="hit" data-id="${esc(p.id)}"><i class="fa-solid fa-burst"></i> Hit it</button>
        <button class="hx-btn hx-btn-sm" data-st="edit" data-id="${esc(p.id)}"><i class="fa-solid fa-pen"></i> Edit</button>
        <button class="hx-btn hx-btn-sm hx-btn-ghost" data-st="remove" data-id="${esc(p.id)}"><i class="fa-solid fa-trash"></i> Remove</button>
      </div>
    </article>`).join('')}`).join('')
}

function listingsHtml (state, ui) {
  if (ui.editing) return listingForm(ui.editing === 'new' ? normalizeListing({ type: 'front' }) : state.listings.find(l => l.id === ui.editing))
  const taken = new Map(state.props.map(p => [p.listingId, p]))
  return `<button class="hx-btn hx-btn-gold" data-st="new"><i class="fa-solid fa-plus"></i> New listing</button>
    ${state.listings.map(l => {
      const owner = taken.get(l.id)
      return `<article class="hx-st-card hx-st-listing${l.hidden ? ' is-hidden' : ''}">
        <div class="hx-st-listing-top">${heroHtml(l, 'hx-hero-thumb')}<div><strong>${esc(l.name)}</strong><span class="hx-muted">${esc(TYPES[l.type].label)} · ${esc(l.area || '—')} · ${l.claim && !l.price ? 'claim' : shortUsd(l.price)}</span>
        <span class="hx-muted">${[l.haven ? `Haven ${l.haven}` : '', l.herd ? `Herd ${l.herd}` : '', l.cash ? `${usd(l.cash)}/night` : ''].filter(Boolean).join(' · ')}</span></div></div>
        ${owner ? `<p class="hx-hint"><i class="fa-solid fa-key"></i> Held by ${esc(game.actors.get(owner.ownerId)?.name ?? '?')}</p>` : `<div class="hx-st-row"><select data-st-field="grantTo">${ownerOptions()}</select><label class="hx-check" title="Add its Haven / Herd to the new owner's sheet"><input type="checkbox" data-st-field="grantSheet"> Sheet</label><button class="hx-btn hx-btn-sm" data-st="grant" data-id="${esc(l.id)}">Give</button></div>`}
        <div class="hx-st-row hx-st-btns">
          <button class="hx-btn hx-btn-sm" data-st="editListing" data-id="${esc(l.id)}"><i class="fa-solid fa-pen"></i> Edit</button>
          <button class="hx-btn hx-btn-sm hx-btn-ghost" data-st="hide" data-id="${esc(l.id)}">${l.hidden ? 'Show to players' : 'Hide'}</button>
          <button class="hx-btn hx-btn-sm hx-btn-ghost" data-st="deleteListing" data-id="${esc(l.id)}"><i class="fa-solid fa-trash"></i></button>
        </div>
      </article>`
    }).join('')}`
}

function listingForm (l) {
  if (!l) return '<div class="hx-empty">Listing not found.</div>'
  const f = (key, label, type = 'text', extra = '') => `<label class="hx-field"><span>${label}</span><input type="${type}" data-lf="${key}" value="${esc(l[key] ?? '')}" ${extra}></label>`
  return `<form class="hx-form" data-listing="${esc(l.id ?? '')}">
    ${f('name', 'Name')}
    <label class="hx-field"><span>Type</span><select data-lf="type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}"${l.type === k ? ' selected' : ''}>${t.label}</option>`).join('')}</select></label>
    ${f('area', 'Neighborhood')}
    <label class="hx-field"><span>Description (players see it)</span><textarea data-lf="blurb" rows="3">${esc(l.blurb)}</textarea></label>
    <div class="hx-form-grid">
      ${f('price', 'Price ($)', 'number', 'min="0" step="1000"')}
      <label class="hx-check hx-check-cell"><input type="checkbox" data-lf="claim" ${l.claim ? 'checked' : ''}> Can be claimed</label>
      ${f('haven', 'Haven dots', 'number', 'min="0" max="5"')}
      ${f('herd', 'Herd (regulars a night)', 'number', 'min="0" max="5"')}
      ${f('cash', 'Takings a night ($)', 'number', 'min="0" step="10"')}
      ${f('img', 'Picture (file path or URL)')}
      ${f('lat', 'Latitude', 'number', 'step="0.0001"')}
      ${f('lng', 'Longitude', 'number', 'step="0.0001"')}
    </div>
    <p class="hx-hint">Price 0 with "Can be claimed" makes a squat nobody sells. Map pins use the latitude and longitude (right-click a spot in Google Maps to copy them).</p>
    <div class="hx-st-row hx-st-btns">
      <button type="button" class="hx-btn hx-btn-gold" data-st="saveListing"><i class="fa-solid fa-floppy-disk"></i> Save</button>
      <button type="button" class="hx-btn" data-st="cancelEdit">Cancel</button>
    </div>
  </form>`
}

export function renderStoryteller (el, ui, ctx) {
  const state = getState()
  const tab = ui.tab ?? (state.requests.length ? 'inbox' : 'places')
  ui.tab = tab
  const body = tab === 'inbox' ? inboxHtml(state) : tab === 'listings' ? listingsHtml(state, ui) : placesHtml(state)
  const scroller = el.querySelector('.hx-body')
  const keep = scroller ? scroller.scrollTop : 0
  el.innerHTML = `<div class="hx hx-st">
    <header class="hx-head">${LOGO}<div class="hx-head-text"><strong class="hx-title">Holdings</strong><span class="hx-sub">Storyteller · last night run ${ago(state.lastRunAt)}</span></div>
      <button class="hx-btn hx-btn-sm hx-btn-gold" data-st="night" title="Takings and regulars for every place. Night Desk's Dusk does this by itself."><i class="fa-solid fa-moon"></i> Run night</button></header>
    ${tabsHtml(tab, state)}
    <div class="hx-body">${body}</div>
  </div>`
  if (keep && !ui.editing) el.querySelector('.hx-body').scrollTop = keep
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
      content: `${f('name', 'Name', 'text')}${f('take', 'In the safe ($)')}${f('vessels', 'Regulars left tonight')}${f('closed', 'Closed for (nights)')}${f('cash', 'Takings a night ($)')}${f('herd', 'Herd')}${f('haven', 'Haven dots')}${f('note', 'Storyteller note (owner sees it)', 'text')}
        <fieldset style="margin-top:6px"><legend>Upgrades</legend>${Object.entries(UPGRADES).filter(([, u]) => u.types.includes(p.type)).map(([id, u]) => `<label style="display:block"><input type="checkbox" name="up-${id}" ${p.upgrades.includes(id) ? 'checked' : ''}> ${esc(u.label)}</label>`).join('')}</fieldset>`,
      ok: {
        callback: (e, button) => {
          const el = button.form.elements
          const patch = {}
          for (const k of ['name', 'note']) patch[k] = el[k].value
          for (const k of ['take', 'vessels', 'closed', 'cash', 'herd', 'haven']) patch[k] = Number(el[k].value)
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
  return out
}

function wire (el, ui, ctx) {
  const root = el.querySelector('.hx')
  root.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-st]')
    if (!b || b.disabled) return
    const id = b.dataset.id
    const state = getState()
    const act = b.dataset.st
    if (act === 'tab') { ui.tab = b.dataset.tab; ui.editing = null; return ctx.rerender() }
    if (act === 'new') { ui.editing = 'new'; return ctx.rerender() }
    if (act === 'editListing') { ui.editing = id; return ctx.rerender() }
    if (act === 'cancelEdit') { ui.editing = null; return ctx.rerender() }
    ui.busy = true
    b.disabled = true
    let res = null
    try {
      if (act === 'night') {
        if (Date.now() - state.lastRunAt < 6 * 3600 * 1000 && !await confirm('Run the night again?', `A night already ran ${ago(state.lastRunAt)}. Running another pays every place a second night's takings.`)) return
        res = await request('stRunNight', { force: true })
        if (res.status === 'ok') toast(`Night run: ${usd(res.earned)} into the safes.`, 'fa-solid fa-moon')
      } else if (act === 'approve' || act === 'decline') {
        const card = b.closest('[data-req]')
        if (act === 'approve') {
          res = await request('stApprove', { requestId: id, charge: Number(card.querySelector('[data-st-field="charge"]')?.value || 0), sheet: card.querySelector('[data-st-field="sheet"]')?.checked ?? false })
        } else {
          const reason = await promptText('Turn it down', 'A reason for them (optional)')
          if (reason === null) return
          res = await request('stDecline', { requestId: id, reason })
        }
      } else if (act === 'hit') {
        const p = state.props.find(x => x.id === id)
        const why = await promptText(`Hit ${p?.name ?? ''}`, `What happened? (The safe is emptied unless defended, and a business closes for ${CLOSED_NIGHTS} nights.)`, 'Cops kicked the back door in.')
        if (why === null) return
        res = await request('stHit', { propId: id, why })
        if (res.status === 'ok') toast(res.lost ? `${usd(res.lost)} taken.` : 'The safe held.', 'fa-solid fa-burst')
      } else if (act === 'edit') {
        const p = state.props.find(x => x.id === id)
        const patch = p ? await editProp(p) : null
        if (!patch) return
        res = await request('stEditProp', { propId: id, patch })
      } else if (act === 'remove') {
        const p = state.props.find(x => x.id === id)
        if (!await confirm('Take it away', `${p?.name}: the owner loses it, with its map pin and the Haven/Herd it put on the sheet.`)) return
        const why = await promptText('Take it away', 'What happened? (They see this)', '')
        if (why === null) return
        res = await request('stRemove', { propId: id, why })
      } else if (act === 'grant') {
        const ownerId = b.closest('.hx-st-row')?.querySelector('[data-st-field="grantTo"]')?.value
        if (!ownerId) return
        const sheet = !!b.closest('.hx-st-row')?.querySelector('[data-st-field="grantSheet"]')?.checked
        res = await request('stGrant', { listingId: id, ownerId, sheet })
        if (res.status === 'ok') toast(`Given to ${game.actors.get(ownerId)?.name}.`)
      } else if (act === 'hide') {
        const l = state.listings.find(x => x.id === id)
        if (l) res = await request('stSaveListing', { listing: { ...l, hidden: !l.hidden } })
      } else if (act === 'deleteListing') {
        const l = state.listings.find(x => x.id === id)
        if (!await confirm('Delete listing', `Delete ${l?.name}? Anyone who already holds it keeps it.`)) return
        res = await request('stDeleteListing', { listingId: id })
      } else if (act === 'saveListing') {
        res = await request('stSaveListing', { listing: readListingForm(root) })
        if (res.status === 'ok') ui.editing = null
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
