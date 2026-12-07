/**
 * Holdings: what a player sees. A glossy property app: browse what's for sale (or free for the
 * taking), make an offer, then run what you own: collect the takings from the safe, feed on the
 * regulars, add upgrades, sell.
 */

import { TYPES, upgradesFor, UPGRADES, yields, usd, shortUsd, cashPerNight, regularsPerNight, safeCap, resaleValue, has } from './rules.js'
import { getState, propsOf, coteriesOf, mayManage, request, realtorName, esc, MODULE_ID } from './store.js'

const MAP_ID = 'vtm-chronicle-phone-map'

const isKindred = (actor) => actor?.system?.hunger !== undefined

export const LOGO = `<svg class="hx-logo" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="hxg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6d58a"/><stop offset="1" stop-color="#b8862f"/></linearGradient></defs><path d="M16 3 4 12v17h9v-8h6v8h9V12z" fill="none" stroke="url(#hxg)" stroke-width="2.4" stroke-linejoin="round"/><circle cx="16" cy="14.5" r="2.6" fill="#e0234e"/></svg>`

function toast (text, icon = 'fa-solid fa-key') {
  const t = game.modules.get('vtm-chronicle-core')?.api?.ui?.toast
  if (t) t(text, { icon })
  else ui.notifications?.info(text)
}

const STATUS_TEXT = {
  offline: 'No signal. Try again when the Storyteller is around.',
  error: 'That didn\'t go through.',
  taken: 'Someone got there first.',
  already: 'You already asked about that.',
  empty: 'The safe is empty.',
  none: 'Nobody\'s waiting for you tonight.',
  sated: 'You aren\'t hungry enough to feed.',
  notKindred: 'Only the Kindred feed here.'
}

/** The picture at the top of a card: the place's own image, or drawn art for its type. */
export function heroHtml (p, cls = '') {
  const T = TYPES[p.type]
  const img = p.img ? ` style="background-image:url('${esc(p.img)}')"` : ''
  return `<div class="hx-hero hx-hero-${p.type}${p.img ? ' has-img' : ''} ${cls}"${img}>
    ${p.img ? '' : `<div class="hx-skyline"></div><i class="${T.icon} hx-hero-icon"></i>`}
    <span class="hx-type"><i class="${T.icon}"></i> ${T.label}</span>
  </div>`
}

function yieldChips (p) {
  return yields(p).map(y => `<span class="hx-chip hx-chip-${y.key}"><i class="${y.icon}"></i> ${esc(y.text)}</span>`).join('')
}

function priceTag (l) {
  if (l.claim && !l.price) return '<span class="hx-tag hx-tag-claim">Free to claim</span>'
  return `<span class="hx-tag">${shortUsd(l.price)}</span>`
}

function header (title, { back = false, sub = '' } = {}) {
  return `<header class="hx-head">
    ${back ? '<button class="hx-icon-btn" data-hx="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button>' : LOGO}
    <div class="hx-head-text"><strong class="hx-title">${esc(title)}</strong>${sub ? `<span class="hx-sub">${esc(sub)}</span>` : ''}</div>
  </header>`
}

function tabbar (screen, ready) {
  const tab = (id, icon, label, badge = 0) => `<button class="hx-tab${screen === id ? ' on' : ''}" data-hx="tab" data-tab="${id}"><i class="${icon}"></i><span>${label}</span>${badge ? `<b class="hx-dot">${badge}</b>` : ''}</button>`
  return `<nav class="hx-tabs">${tab('mine', 'fa-solid fa-key', 'My places', ready)}${tab('browse', 'fa-solid fa-magnifying-glass-location', 'For sale')}</nav>`
}

/** How many of this character's places have something waiting (takings or regulars). */
export function readyCount (actor, state = getState()) {
  return propsOf(actor, state).filter(p => p.take > 0).length
}

const FILTERS = [['all', 'All'], ['haven', 'Havens'], ['front', 'Fronts'], ['club', 'Clubs'], ['blood', 'Blood']]

function browseHtml (actor, state, ui) {
  const mine = new Set(propsOf(actor, state).map(p => p.listingId))
  const takenBy = new Map(state.props.map(p => [p.listingId, p]))
  const asked = new Set(state.requests.filter(r => r.actorId === actor.id).map(r => r.listingId))
  const f = ui.filter ?? 'all'
  const list = state.listings.filter(l => !l.hidden && (f === 'all' || l.type === f))
  const card = (l, i) => {
    const owned = mine.has(l.id)
    const taken = !owned && takenBy.has(l.id)
    const flag = owned ? '<span class="hx-flag hx-flag-own">Yours</span>' : taken ? '<span class="hx-flag">Off market</span>' : asked.has(l.id) ? '<span class="hx-flag hx-flag-sent">Offer sent</span>' : ''
    return `<button class="hx-card${taken ? ' is-taken' : ''}" data-hx="listing" data-id="${esc(l.id)}" style="--i:${i}">
      ${heroHtml(l)}
      ${taken || owned ? '' : priceTag(l)}${flag}
      <div class="hx-card-body">
        <strong class="hx-card-name">${esc(l.name)}</strong>
        <span class="hx-card-area"><i class="fa-solid fa-location-dot"></i> ${esc(l.area || 'Las Vegas')}</span>
        <div class="hx-chips">${yieldChips(l)}</div>
      </div>
    </button>`
  }
  return `<div class="hx-filters">${FILTERS.map(([id, label]) => `<button class="hx-filter${f === id ? ' on' : ''}" data-hx="filter" data-f="${id}">${label}</button>`).join('')}</div>
    ${list.length ? `<div class="hx-list">${list.map(card).join('')}</div>` : '<div class="hx-empty"><i class="fa-solid fa-city"></i><strong>Nothing listed</strong><span>Check back. Something always comes up in this town.</span></div>'}`
}

function mapButton (p) {
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !game.modules.get(MAP_ID)?.active) return ''
  return `<button class="hx-btn hx-btn-ghost" data-hx="map" data-lat="${p.lat}" data-lng="${p.lng}" data-label="${esc(p.name)}"><i class="fa-solid fa-map-location-dot"></i> Show on map</button>`
}

/** "Your balance: $6,000" from the Bank, with a nudge when the price is far above it. */
function balanceLine (actor, price) {
  const bank = game.modules.get('vtm-chronicle-phone-bank')
  if (!bank?.active || !price) return ''
  let sum = null
  try { sum = bank.api?.summary?.(actor) } catch { sum = null }
  if (!sum) return ''
  const short = price > sum.balance
  return `<div class="hx-balance${short ? ' is-short' : ''}"><span><i class="fa-solid fa-building-columns"></i> ${sum.style === 'ledger' ? 'Cash on hand' : 'Your balance'}</span><strong>${usd(sum.balance)}</strong>${short ? '<em>More than you have. The seller may want to see proof of funds.</em>' : ''}</div>`
}

function listingHtml (actor, state, id) {
  const l = state.listings.find(x => x.id === id)
  if (!l) return '<div class="hx-empty"><strong>That listing is gone.</strong></div>'
  const owned = state.props.find(p => p.listingId === l.id)
  const asked = state.requests.find(r => r.listingId === l.id && r.actorId === actor.id)
  const coteries = coteriesOf(actor)
  const ups = upgradesFor(l.type)
  let action
  if (owned) {
    const mine = propsOf(actor, state).some(p => p.id === owned.id)
    action = mine
      ? `<button class="hx-btn hx-btn-gold" data-hx="prop" data-id="${esc(owned.id)}"><i class="fa-solid fa-key"></i> Open in My places</button>`
      : '<div class="hx-note"><i class="fa-solid fa-lock"></i> Off the market. Someone already holds it.</div>'
  } else if (asked) {
    action = `<div class="hx-note hx-note-sent"><i class="fa-solid fa-paper-plane"></i> ${l.claim && !l.price ? 'Claim staked.' : 'Offer sent.'} Waiting to hear back.</div>
      <button class="hx-btn hx-btn-ghost" data-hx="withdraw" data-id="${esc(asked.id)}">Take it back</button>`
  } else {
    const forWho = coteries.length
      ? `<label class="hx-field"><span>Put it in the name of</span><select data-hx-field="owner"><option value="${esc(actor.id)}">${esc(actor.name)}</option>${coteries.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (coterie)</option>`).join('')}</select></label>`
      : ''
    const bal = balanceLine(actor, l.price)
    action = `${forWho}${bal}
      <label class="hx-field"><span>A note with it (optional)</span><input type="text" data-hx-field="note" maxlength="200" placeholder="${l.claim && !l.price ? 'How you take it…' : 'Cash, fast close…'}"></label>
      <button class="hx-btn hx-btn-gold hx-btn-big" data-hx="ask" data-kind="${l.claim && !l.price ? 'claim' : 'buy'}" data-id="${esc(l.id)}">
        ${l.claim && !l.price ? '<i class="fa-solid fa-flag"></i> Stake a claim' : `<i class="fa-solid fa-file-signature"></i> Make an offer · ${usd(l.price)}`}
      </button>`
  }
  return `<div class="hx-detail">
    ${heroHtml(l, 'hx-hero-big')}
    <div class="hx-detail-body">
      <div class="hx-detail-top"><div><h2 class="hx-detail-name">${esc(l.name)}</h2><span class="hx-card-area"><i class="fa-solid fa-location-dot"></i> ${esc(l.area || 'Las Vegas')}</span></div>${owned ? '' : priceTag(l)}</div>
      <div class="hx-chips">${yieldChips(l)}</div>
      ${l.blurb ? `<p class="hx-blurb">${esc(l.blurb)}</p>` : ''}
      ${ups.length ? `<div class="hx-label">Can be upgraded with</div><div class="hx-mini-ups">${ups.map(u => `<span><i class="${u.icon}"></i> ${esc(u.label)}</span>`).join('')}</div>` : ''}
      <div class="hx-actions">${action}${mapButton(l)}</div>
    </div>
  </div>`
}

function mineHtml (actor, state) {
  const props = propsOf(actor, state)
  const out = state.requests.filter(r => r.actorId === actor.id)
  const safe = props.reduce((n, p) => n + p.take, 0)
  const regulars = props.reduce((n, p) => n + p.vessels, 0)
  const nightly = props.reduce((n, p) => n + cashPerNight(p), 0)
  if (!props.length && !out.length) {
    return `<div class="hx-empty"><i class="fa-solid fa-key"></i><strong>You don't own anything yet</strong><span>Every vampire needs somewhere to sleep, and somewhere that pays. Look at what's for sale.</span><button class="hx-btn hx-btn-gold" data-hx="tab" data-tab="browse">Browse places</button></div>`
  }
  const kindred = isKindred(actor)
  const card = (p, i) => {
    const T = TYPES[p.type]
    const owner = game.actors.get(p.ownerId)
    const shared = owner && owner.id !== actor.id
    const cap = safeCap(p)
    const pct = cap ? Math.min(100, Math.round((p.take / cap) * 100)) : 0
    return `<article class="hx-own" style="--i:${i}">
      <button class="hx-own-head" data-hx="prop" data-id="${esc(p.id)}">
        ${heroHtml(p, 'hx-hero-thumb')}
        <span class="hx-own-text"><strong>${esc(p.name)}</strong><span>${esc(T.label)}${shared ? ` · ${esc(owner.name)}` : ''}</span></span>
        ${p.closed ? `<span class="hx-status hx-status-closed">Closed ${p.closed}n</span>` : '<span class="hx-status">Open</span>'}
      </button>
      ${p.cash ? `<div class="hx-safe">
        <div class="hx-safe-row"><span class="hx-safe-label">In the safe</span><strong class="hx-safe-amt">${usd(p.take)}</strong></div>
        <div class="hx-meter" title="${pct}% full"><span style="width:${pct}%"></span></div>
        <div class="hx-safe-row hx-safe-foot"><span>${usd(cashPerNight(p))} a night${pct >= 100 ? ' · <b class="hx-full">safe is full</b>' : ''}</span>
        <button class="hx-btn hx-btn-gold hx-btn-sm" data-hx="collect" data-id="${esc(p.id)}" ${p.take > 0 ? '' : 'disabled'}><i class="fa-solid fa-sack-dollar"></i> Collect</button></div>
      </div>` : ''}
      ${regularsPerNight(p) && kindred ? `<div class="hx-herd"><span><i class="fa-solid fa-droplet"></i> ${p.vessels} of ${regularsPerNight(p)} ${p.type === 'blood' ? 'bags' : (regularsPerNight(p) === 1 ? 'regular' : 'regulars')} tonight</span>
        <button class="hx-btn hx-btn-blood hx-btn-sm" data-hx="feed" data-id="${esc(p.id)}" ${p.vessels > 0 ? '' : 'disabled'}><i class="fa-solid fa-droplet"></i> Feed</button></div>` : ''}
    </article>`
  }
  return `<div class="hx-summary">
      <div><span>In safes</span><strong>${usd(safe)}</strong></div>
      <div><span>A night</span><strong>${usd(nightly)}</strong></div>
      <div><span>Regulars</span><strong>${regulars}</strong></div>
    </div>
    ${props.map(card).join('')}
    ${out.length ? `<div class="hx-label">Waiting to hear back</div>${out.map(r => `<div class="hx-req"><i class="fa-solid fa-paper-plane"></i><span>${esc(r.kind === 'buy' ? `Offer on ${r.name}` : r.kind === 'claim' ? `Claim on ${r.name}` : r.kind === 'sell' ? `Selling ${r.name}` : r.name)}</span><button class="hx-link" data-hx="withdraw" data-id="${esc(r.id)}">Take back</button></div>`).join('')}` : ''}`
}

function propHtml (actor, state, id) {
  const p = state.props.find(x => x.id === id)
  if (!p || !mayManage(p, game.user, actor)) return '<div class="hx-empty"><strong>That place isn\'t yours anymore.</strong></div>'
  const asked = state.requests.filter(r => r.propId === p.id)
  const ups = upgradesFor(p.type)
  const upRow = (u) => {
    const owned = has(p, u.id)
    const pending = asked.some(r => r.kind === 'upgrade' && r.upgradeId === u.id)
    return `<div class="hx-up${owned ? ' is-owned' : ''}">
      <i class="${u.icon} hx-up-icon"></i>
      <span class="hx-up-text"><strong>${esc(u.label)}</strong><span>${esc(u.blurb)}</span></span>
      ${owned ? '<span class="hx-up-state"><i class="fa-solid fa-check"></i></span>' : pending ? '<span class="hx-up-state">Asked</span>' : `<button class="hx-btn hx-btn-sm" data-hx="upgrade" data-id="${esc(p.id)}" data-up="${u.id}">${shortUsd(u.cost)}</button>`}
    </div>`
  }
  const selling = asked.some(r => r.kind === 'sell')
  const stat = (label, value) => `<div><span>${label}</span><strong>${value}</strong></div>`
  return `<div class="hx-detail">
    ${heroHtml(p, 'hx-hero-big')}
    <div class="hx-detail-body">
      <div class="hx-detail-top"><div><h2 class="hx-detail-name">${esc(p.name)}</h2><span class="hx-card-area"><i class="fa-solid fa-location-dot"></i> ${esc(p.area || 'Las Vegas')}</span></div>${p.closed ? `<span class="hx-status hx-status-closed">Closed ${p.closed} night${p.closed === 1 ? '' : 's'}</span>` : ''}</div>
      <div class="hx-summary hx-summary-tight">
        ${p.cash ? stat('In the safe', usd(p.take)) : ''}
        ${p.cash ? stat('A night', usd(cashPerNight(p))) : ''}
        ${p.haven ? stat('Haven', '●'.repeat(p.haven)) : ''}
        ${regularsPerNight(p) ? stat(p.type === 'blood' ? 'Bags' : 'Regulars', `${p.vessels}/${regularsPerNight(p)}`) : ''}
      </div>
      <div class="hx-actions hx-actions-row">
        ${p.cash ? `<button class="hx-btn hx-btn-gold" data-hx="collect" data-id="${esc(p.id)}" ${p.take > 0 ? '' : 'disabled'}><i class="fa-solid fa-sack-dollar"></i> Collect</button>` : ''}
        ${regularsPerNight(p) && isKindred(actor) ? `<button class="hx-btn hx-btn-blood" data-hx="feed" data-id="${esc(p.id)}" ${p.vessels > 0 ? '' : 'disabled'}><i class="fa-solid fa-droplet"></i> Feed</button>` : ''}
      </div>
      ${p.blurb ? `<p class="hx-blurb">${esc(p.blurb)}</p>` : ''}
      ${p.note ? `<p class="hx-blurb hx-st-note"><i class="fa-solid fa-feather"></i> ${esc(p.note)}</p>` : ''}
      ${ups.length ? `<div class="hx-label">Upgrades</div><div class="hx-ups">${ups.map(upRow).join('')}</div>` : ''}
      <div class="hx-actions">
        ${mapButton(p)}
        ${selling ? '<div class="hx-note">Up for sale. Waiting on a buyer.</div>' : `<button class="hx-btn hx-btn-ghost hx-btn-danger" data-hx="sell" data-id="${esc(p.id)}"><i class="fa-solid fa-sign-hanging"></i> ${resaleValue(p) ? `Sell · about ${shortUsd(resaleValue(p))}` : 'Give it up'}</button>`}
      </div>
    </div>
  </div>`
}

/** Draw the app. state = { screen: browse|mine|listing|prop, id, filter, back } */
export function renderPlayer (el, actor, ui, ctx) {
  if (!actor) {
    el.innerHTML = `<div class="hx">${header('Holdings')}<div class="hx-empty"><i class="fa-solid fa-user-slash"></i><strong>No character</strong><span>Holdings needs a character on this phone.</span></div></div>`
    return
  }
  const state = getState()
  const screen = ui.screen ?? 'mine'
  let body
  let head
  if (screen === 'listing') { body = listingHtml(actor, state, ui.id); head = header('', { back: true }) } else if (screen === 'prop') { body = propHtml(actor, state, ui.id); head = header('', { back: true }) } else if (screen === 'mine') { body = mineHtml(actor, state); head = header('My places', { sub: actor.name }) } else { body = browseHtml(actor, state, ui); head = header('Holdings', { sub: `Listings by ${realtorName()}` }) }
  const scroller = el.querySelector('.hx-body')
  const keepScroll = scroller && el.dataset.hxScreen === `${screen}:${ui.id ?? ''}` ? scroller.scrollTop : 0
  el.innerHTML = `<div class="hx hx-screen-${screen}">${head}<div class="hx-body">${body}</div>${screen === 'browse' || screen === 'mine' ? tabbar(screen, readyCount(actor, state)) : ''}</div>`
  el.dataset.hxScreen = `${screen}:${ui.id ?? ''}`
  if (keepScroll) el.querySelector('.hx-body').scrollTop = keepScroll
  wire(el, actor, ui, ctx)
}

function wire (el, actor, ui, ctx) {
  const root = el.querySelector('.hx')
  const go = (patch) => { Object.assign(ui, patch); ctx.rerender() }
  root.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-hx]')
    if (!b || b.disabled) return
    const id = b.dataset.id
    switch (b.dataset.hx) {
      case 'tab': return go({ screen: b.dataset.tab, id: null })
      case 'filter': return go({ filter: b.dataset.f })
      case 'listing': return go({ screen: 'listing', id, back: ui.screen })
      case 'prop': return go({ screen: 'prop', id, back: ui.screen === 'listing' ? 'mine' : ui.screen })
      case 'back': return go({ screen: ui.back && ui.back !== ui.screen ? ui.back : (ui.screen === 'listing' ? 'browse' : 'mine'), id: null, back: null })
      case 'map': return ctx.openApp?.(MAP_ID, { focus: { lat: Number(b.dataset.lat), lng: Number(b.dataset.lng), label: b.dataset.label } })
    }
    ui.busy = true
    b.disabled = true
    let res
    try {
      if (b.dataset.hx === 'ask') {
        const owner = root.querySelector('[data-hx-field="owner"]')?.value || actor.id
        const note = root.querySelector('[data-hx-field="note"]')?.value || ''
        res = await request('ask', { kind: b.dataset.kind, actorId: actor.id, ownerId: owner, listingId: id, note })
        if (res.status === 'sent') toast(b.dataset.kind === 'claim' ? 'Claim staked. The Storyteller will let you know.' : `Offer sent to ${realtorName()}.`, 'fa-solid fa-paper-plane')
      } else if (b.dataset.hx === 'withdraw') {
        res = await request('withdraw', { requestId: id, actorId: actor.id })
      } else if (b.dataset.hx === 'collect') {
        res = await request('collect', { propId: id, actorId: actor.id })
        if (res.status === 'ok') { toast(`${usd(res.amount)} collected${res.banked ? ' and deposited' : ''}.`, 'fa-solid fa-sack-dollar') }
      } else if (b.dataset.hx === 'feed') {
        res = await request('feed', { propId: id, actorId: actor.id })
        if (res.status === 'ok') { toast(`You feed. Hunger ${res.hungerAfter}.`, 'fa-solid fa-droplet') }
      } else if (b.dataset.hx === 'upgrade') {
        res = await request('ask', { kind: 'upgrade', actorId: actor.id, propId: id, upgradeId: b.dataset.up })
        if (res.status === 'sent') toast(`Asked for ${UPGRADES[b.dataset.up]?.label}.`)
      } else if (b.dataset.hx === 'sell') {
        res = await request('ask', { kind: 'sell', actorId: actor.id, propId: id })
        if (res.status === 'sent') toast('Listed for sale. The Storyteller will find a buyer.')
      }
    } finally {
      ui.busy = false
    }
    if (res && STATUS_TEXT[res.status]) toast(STATUS_TEXT[res.status], 'fa-solid fa-circle-exclamation')
    ctx.rerender()
  })
}


export { MODULE_ID }
