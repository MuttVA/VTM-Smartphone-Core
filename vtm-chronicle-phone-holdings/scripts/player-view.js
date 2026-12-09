/**
 * Holdings: what a player sees. A glossy property app: browse what's for sale, to rent or free for
 * the taking (as a list or on a map of the city), make an offer (pay in full, take a mortgage on a
 * Finance roll, or sign a lease), then run what you own: collect the takings, bank them through a
 * front, feed on the regulars, add upgrades, pay it off, fix it up, sell.
 */

import {
  TYPES, TENURES, USES, upgradesFor, UPGRADES, yields, usd, shortUsd, cashPerNight, regularsPerNight, safeCap,
  resaleValue, has, tenuresFor, perText, monthlyOf, empire, guestList, coolerStock, havenSecurity, RESONANCES,
  cleanRoom, repairCost, effectiveHaven, defaultUses, isHavenPlace, photosOf, rating
} from './rules.js'
import { havenViewHtml, havenEditHtml, readHavenForm, bindHavenForm } from './haven.js'
import { getState, propsOf, coteriesOf, mayManage, request, realtorName, esc, MODULE_ID, dealFor, moneyFacts, financeRoll, inboxFor } from './store.js'
import { cityMapSvg } from './citymap.js'
import { realMapHtml, mountRealMaps } from './realmap.js'
import { pictureHtml, bindPicture } from './picture.js'

const MAP_ID = 'vtm-chronicle-phone-map'

const isKindred = (actor) => actor?.system?.hunger !== undefined

export const LOGO = '<i class="fa-brands fa-airbnb hx-logo hx-logo-ab" aria-hidden="true"></i>'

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
  notKindred: 'Only the Kindred feed here.',
  short: 'You don\'t have that much between checking and savings.',
  shortRent: 'You can\'t cover the first payment and the deposit.',
  shortDown: 'You can\'t cover the down payment.',
  denied: 'The lender turned you down. Try again tomorrow night.',
  deniedTonight: 'The lender already said no tonight.',
  needRoll: 'The lender wants a Finance roll first.',
  shortCash: 'You don\'t have that much cash on you.',
  noBank: 'You need a bank account for that.'
}

/* ------------------------------------------------------------------ little moments */

let audioCtx = null
/** A short cash-register "ka-ching", made on the spot (no sound file). */
function kaching () {
  try { if (game.settings.get(MODULE_ID, 'sounds') === false) return } catch { /* not registered */ }
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)()
    const t0 = audioCtx.currentTime
    const tone = (f, at, len, vol) => {
      const o = audioCtx.createOscillator()
      const g = audioCtx.createGain()
      o.type = 'triangle'
      o.frequency.setValueAtTime(f, t0 + at)
      g.gain.setValueAtTime(0.0001, t0 + at)
      g.gain.exponentialRampToValueAtTime(vol, t0 + at + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len)
      o.connect(g).connect(audioCtx.destination)
      o.start(t0 + at)
      o.stop(t0 + at + len + 0.02)
    }
    tone(1318, 0, 0.12, 0.12)
    tone(1760, 0.07, 0.35, 0.1)
    tone(2637, 0.07, 0.25, 0.04)
  } catch { /* no audio */ }
}

/** Coins flying up from a button. */
function coinBurst (from) {
  if (!from || document.body.classList.contains('vtmc-reduce-motion')) return
  const root = from.closest('.hx')
  if (!root) return
  const r = from.getBoundingClientRect()
  const rr = root.getBoundingClientRect()
  for (let i = 0; i < 12; i++) {
    const c = document.createElement('i')
    c.className = 'fa-solid fa-coins hx-coin'
    c.style.left = `${r.left - rr.left + r.width / 2}px`
    c.style.top = `${r.top - rr.top}px`
    c.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 160)}px`)
    c.style.setProperty('--dy', `${-60 - Math.round(Math.random() * 110)}px`)
    c.style.animationDelay = `${i * 25}ms`
    root.appendChild(c)
    setTimeout(() => c.remove(), 1200)
  }
}

const SEEN_KEY = () => `${MODULE_ID}.seen.${game.user.id}`
function seenList () { try { const v = JSON.parse(localStorage.getItem(SEEN_KEY()) ?? 'null'); return Array.isArray(v) ? v : null } catch { return null } }
function saveSeen (ids) { try { localStorage.setItem(SEEN_KEY(), JSON.stringify(ids.slice(-200))) } catch { /* private mode */ } }

/** The first place this player hasn't been handed the keys to yet (none the first time the app opens). */
function newKeys (props) {
  const seen = seenList()
  if (!seen) { saveSeen(props.map(p => p.id)); return null }
  return props.find(p => !seen.includes(p.id)) ?? null
}

function keysOverlay (p) {
  return `<div class="hx-keys" data-hx="keysDone" data-id="${esc(p.id)}">
    <div class="hx-keys-card">
      <div class="hx-keys-ring"><i class="fa-solid fa-key"></i></div>
      <span class="hx-keys-kicker">${p.tenure === 'rent' ? 'Lease signed' : p.tenure === 'squat' ? 'Claimed' : 'Keys handed over'}</span>
      <strong>${esc(p.name)}</strong>
      <span class="hx-muted">${esc(p.area || p.city)} · ${esc(TENURES[p.tenure].label)}</span>
      <button class="hx-btn hx-btn-gold" data-hx="keysDone" data-id="${esc(p.id)}">Walk in</button>
    </div>
  </div>`
}

/* ------------------------------------------------------------------ parts */

/** The picture at the top of a card: the place's own image, or drawn art for its type. */
export function heroHtml (p, cls = '') {
  const T = TYPES[p.type] ?? TYPES.haven
  const img = p.img ? ` style="background-image:url('${esc(p.img)}')"` : ''
  return `<div class="hx-hero hx-hero-${p.type}${p.img ? ' has-img' : ''} ${cls}"${img}>
    ${p.img ? '' : `<div class="hx-skyline"></div><i class="${T.icon} hx-hero-icon"></i>`}
    <span class="hx-type"><i class="${T.icon}"></i> ${T.label}</span>
  </div>`
}

export function comesChips (p) {
  if (!p.comes?.length) return ''
  return `<div class="hx-comes">${p.comes.map(c => `<span class="hx-come hx-come-${c.kind}" title="${esc(c.note)}"><b>${c.kind === 'flaw' ? 'Flaw' : c.kind === 'background' ? 'Background' : 'Merit'}</b> ${esc(c.name)} ${'●'.repeat(c.dots)}</span>`).join('')}</div>`
}

/** The tag on a listing card: the price, the rent, or "free to claim". */
export function priceTag (l) {
  if (l.price) return `<span class="hx-tag">${shortUsd(l.price)}</span>`
  if (l.rent) return `<span class="hx-tag hx-tag-rent">${shortUsd(l.rent)}<small>/${l.rentEvery === 'week' ? 'wk' : 'mo'}</small></span>`
  if (l.claim) return '<span class="hx-tag hx-tag-claim">Free to claim</span>'
  return ''
}
export const mapTagText = (l) => (l.price ? shortUsd(l.price) : l.rent ? `${shortUsd(l.rent)}/${l.rentEvery === 'week' ? 'wk' : 'mo'}` : 'Claim')

function header (title, { back = false, sub = '' } = {}) {
  return `<header class="hx-head">
    ${back ? '<button class="hx-icon-btn" data-hx="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button>' : LOGO}
    <div class="hx-head-text"><strong class="hx-title">${esc(title)}</strong>${sub ? `<span class="hx-sub">${esc(sub)}</span>` : ''}</div>
  </header>`
}

/** Airbnb's bottom bar: Explore, Saved, My places, Inbox. */
function tabbar (screen, ready, unread = 0) {
  const tab = (id, icon, label, badge = 0, dot = false) => `<button class="hx-tab${screen === id ? ' on' : ''}" data-hx="tab" data-tab="${id}"><i class="${icon}"></i><span>${label}</span>${badge ? `<b class="hx-dot">${badge > 9 ? '9+' : badge}</b>` : dot ? '<b class="hx-dot hx-dot-small"></b>' : ''}</button>`
  return `<nav class="hx-tabs">${tab('browse', 'fa-solid fa-magnifying-glass', 'Explore')}${tab('saved', 'fa-regular fa-heart', 'Saved')}${tab('mine', 'fa-brands fa-airbnb', 'My places', ready)}${tab('inbox', 'fa-regular fa-message', 'Inbox', unread)}</nav>`
}

/* The Inbox: what this player has read, per character, on this computer. */
const INBOX_SEEN_KEY = (actor) => `${MODULE_ID}.inboxSeen.${game.user.id}.${actor?.id}`
function inboxSeenAt (actor) { try { return Number(localStorage.getItem(INBOX_SEEN_KEY(actor))) || 0 } catch { return 0 } }
function markInboxSeen (actor) { try { localStorage.setItem(INBOX_SEEN_KEY(actor), String(Date.now())) } catch { /* private mode */ } }
/** Messages this character hasn't opened the Inbox for yet. */
export function unreadCount (actor) {
  const seen = inboxSeenAt(actor)
  return inboxFor(actor).filter(m => m.at > seen).length
}

const ago = (at) => {
  const m = (Date.now() - at) / 60000
  if (m < 60) return `${Math.max(1, Math.round(m))}m`
  if (m < 48 * 60) return `${Math.round(m / 60)}h`
  return `${Math.round(m / 1440)}d`
}

/** How many of this character's places have something waiting (takings). */
export function readyCount (actor, state = getState()) {
  return propsOf(actor, state).filter(p => p.take > 0).length
}

const nightOf = (state) => state.lastNight ?? state.history.length
const costLabel = (kind) => ({ rent: 'Rent', mortgage: 'Mortgage', tax: 'Property tax', upkeep: 'Running costs' })[kind] ?? 'Bill'

/* ------------------------------------------------------------------ For sale */

const FILTERS = [
  ['all', 'All', 'fa-solid fa-city'],
  ['haven', 'Havens', 'fa-solid fa-house-chimney'],
  ['front', 'Fronts', 'fa-solid fa-store'],
  ['club', 'Clubs', 'fa-solid fa-martini-glass-citrus'],
  ['blood', 'Blood', 'fa-solid fa-droplet'],
  ['rent', 'To rent', 'fa-solid fa-file-contract']
]

/* Saved listings (the heart): per player, on this computer. */
const SAVED_KEY = () => `${MODULE_ID}.saved.${game.user.id}`
function savedList () { try { const v = JSON.parse(localStorage.getItem(SAVED_KEY()) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
function toggleSaved (id) {
  const list = savedList()
  const next = list.includes(id) ? list.filter(x => x !== id) : [...list, id]
  try { localStorage.setItem(SAVED_KEY(), JSON.stringify(next.slice(-200))) } catch { /* private mode */ }
  return next.includes(id)
}
const heart = (id, on) => `<button class="hx-heart${on ? ' on' : ''}" data-hx="save" data-id="${esc(id)}" aria-label="${on ? 'Saved' : 'Save'}"><i class="fa-${on ? 'solid' : 'regular'} fa-heart"></i></button>`

/** "$220K to buy", "$320 a week", "$220K or $1.6K/mo", "Free to claim". */
function priceLine (l) {
  const per = l.rentEvery === 'week' ? 'week' : 'month'
  if (l.price && l.rent) return `<b>${shortUsd(l.price)}</b> to buy <span class="hx-or">or ${shortUsd(l.rent)} a ${per}</span>`
  if (l.price) return `<b>${shortUsd(l.price)}</b> to buy`
  if (l.rent) return `<b>${shortUsd(l.rent)}</b> a ${per}`
  if (l.claim) return '<b>Free</b> to claim'
  return '<span class="hx-or">Not on the market</span>'
}
const yieldLine = (l) => yields(l).map(y => esc(y.text)).join(' · ')

function browseHtml (actor, state, ui) {
  const mine = new Set(propsOf(actor, state).map(p => p.listingId))
  const takenBy = new Map(state.props.map(p => [p.listingId, p]))
  const asked = new Set(state.requests.filter(r => r.actorId === actor.id).map(r => r.listingId))
  const saved = savedList()
  const cities = [...new Set(state.listings.filter(l => !l.hidden).map(l => l.city))]
  const city = cities.includes(ui.city) ? ui.city : (cities.includes('Las Vegas') ? 'Las Vegas' : cities[0] ?? 'Las Vegas')
  const f = ui.filter ?? 'all'
  const list = state.listings.filter(l => !l.hidden && l.city === city && (f === 'all' || (f === 'rent' ? l.rent > 0 : f === 'saved' ? saved.includes(l.id) : l.type === f)))
  const view = ui.view === 'map' ? 'map' : 'list'
  const top = `<div class="hx-air-top">
      <div class="hx-search">
        <i class="fa-solid fa-magnifying-glass"></i>
        <span class="hx-search-text"><strong>${cities.length > 1 ? `<select class="hx-city" data-hx-field="city">${cities.map(c => `<option${c === city ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>` : esc(city)}</strong><span>${list.length} place${list.length === 1 ? '' : 's'}${f === 'all' ? '' : ` · ${esc(FILTERS.find(x => x[0] === f)?.[1] ?? '')}`}</span></span>
        <button class="hx-search-btn" data-hx="view" data-v="${view === 'map' ? 'list' : 'map'}" aria-label="${view === 'map' ? 'List' : 'Map'}"><i class="fa-solid ${view === 'map' ? 'fa-list' : 'fa-map'}"></i></button>
      </div>
      <div class="hx-cats">${FILTERS.map(([id, label, icon]) => `<button class="hx-cat${f === id ? ' on' : ''}" data-hx="filter" data-f="${id}"><i class="${icon}"></i><span>${label}</span></button>`).join('')}</div>
    </div>`
  if (!list.length) return `${top}<div class="hx-empty"><i class="fa-solid ${f === 'saved' ? 'fa-heart' : 'fa-city'}"></i><strong>${f === 'saved' ? 'Nothing saved yet' : 'Nothing listed'}</strong><span>${f === 'saved' ? 'Tap the heart on a place to keep it here.' : 'Check back. Something always comes up in this town.'}</span></div>`
  if (view === 'map') {
    const pins = list.map(l => ({ id: l.id, lat: l.lat, lng: l.lng, text: mine.has(l.id) ? 'Yours' : takenBy.has(l.id) ? 'Sold' : mapTagText(l), color: TYPES[l.type].color, dim: takenBy.has(l.id) && !mine.has(l.id), on: l.id === ui.pin, label: l.name })).sort((a, b) => a.on - b.on)
    const off = list.filter(l => !Number.isFinite(l.lat)).length
    const sel = list.find(l => l.id === ui.pin)
    return `${top}<div class="hx-mapwrap hx-mapwrap-full">${realMapHtml({ pins, keep: ui }, cityMapSvg({ city, pins }))}
        <div class="hx-mapcard-slot">${mapCardHtml(sel)}</div>
      </div>
      ${off ? `<p class="hx-hint">${off} listing${off === 1 ? ' has' : 's have'} no spot on the map yet. See them in the list.</p>` : ''}`
  }
  return `${top}<div class="hx-air-list">${list.map((l, i) => listCard(actor, state, l, i, { mine, takenBy, asked, saved })).join('')}</div>`
}

/** Several pictures you swipe through, with a "1 / 4" counter; one picture is just the hero. */
export function galleryHtml (p, cls = 'hx-hero-big') {
  const pics = photosOf(p)
  if (pics.length < 2) return `${heroHtml(p, cls)}${p.img && p.imgCredit ? `<span class="hx-credit">${esc(p.imgCredit)}</span>` : ''}`
  return `<div class="hx-gallery" data-gallery>
    <div class="hx-gallery-track">${pics.map(u => `<div class="hx-hero has-img ${cls} hx-gallery-slide" style="background-image:url('${esc(u)}')"></div>`).join('')}</div>
    <span class="hx-gallery-count"><b>1</b> / ${pics.length}</span>
    ${p.imgCredit ? `<span class="hx-credit">${esc(p.imgCredit)}</span>` : ''}
  </div>`
}

const STAR = '<i class="fa-solid fa-star"></i>'
const KIND_WORD = { kindred: 'Night owl', ghoul: 'Regular', mortal: 'Guest' }

/** "★ 4.75 · 4 reviews", or "New" with none. */
function ratingLine (p) {
  const r = rating(p.reviews)
  return p.reviews?.length ? `<span class="hx-rating">${STAR} <b>${r.toFixed(2)}</b> · <u>${p.reviews.length} review${p.reviews.length === 1 ? '' : 's'}</u></span>` : `<span class="hx-rating">${STAR} <b>New</b></span>`
}

function hostHtml (p) {
  const h = p.host
  if (!h) return ''
  const a = h.actorId ? game.actors.get(h.actorId) : null
  const img = a?.img && !/mystery-man|icons\/svg/.test(a.img) ? a.img : ''
  return `<div class="hx-host">
    <span class="hx-host-face"${img ? ` style="background-image:url('${esc(img)}')"` : ''}>${img ? '' : esc(h.name.slice(0, 1))}<i class="fa-solid fa-circle-check"></i></span>
    <span class="hx-host-text"><strong>Hosted by ${esc(h.name)}</strong><span>${esc(h.since || 'Superhost')}</span></span>
  </div>${h.blurb ? `<p class="hx-host-blurb">“${esc(h.blurb)}”</p>` : ''}`
}

function reviewsHtml (p) {
  if (!p.reviews?.length) return ''
  return `<div class="hx-air-h2">${STAR} ${rating(p.reviews).toFixed(2)} · ${p.reviews.length} review${p.reviews.length === 1 ? '' : 's'}</div>
    <div class="hx-reviews">${p.reviews.map(r => `<div class="hx-review hx-review-${r.kind}">
      <span class="hx-review-stars">${'★'.repeat(r.stars)}<em>${'★'.repeat(5 - r.stars)}</em>${r.when ? ` · ${esc(r.when)}` : ''}</span>
      <p>${esc(r.text)}</p>
      <span class="hx-review-who"><span class="hx-review-face">${esc(r.who.slice(0, 1))}</span><span><strong>${esc(r.who)}</strong><span>${KIND_WORD[r.kind]}</span></span></span>
    </div>`).join('')}</div>`
}

function listCard (actor, state, l, i, ctx = null) {
  const mine = ctx?.mine ?? new Set(propsOf(actor, state).map(p => p.listingId))
  const takenBy = ctx?.takenBy ?? new Map(state.props.map(p => [p.listingId, p]))
  const asked = ctx?.asked ?? new Set(state.requests.filter(r => r.actorId === actor.id).map(r => r.listingId))
  const saved = ctx?.saved ?? savedList()
  const owned = mine.has(l.id)
  const taken = !owned && takenBy.has(l.id)
  const badge = owned ? '<span class="hx-badge hx-badge-own"><i class="fa-solid fa-key"></i> Yours</span>' : taken ? '<span class="hx-badge hx-badge-sold">Sold</span>' : asked.has(l.id) ? '<span class="hx-badge hx-badge-sent">Offer sent</span>' : l.claim && !l.price ? '<span class="hx-badge">Up for grabs</span>' : ''
  return `<article class="hx-air-card${taken ? ' is-taken' : ''}" style="--i:${i}">
    <button class="hx-air-photo" data-hx="listing" data-id="${esc(l.id)}">${heroHtml(l)}${badge}</button>
    ${heart(l.id, saved.includes(l.id))}
    <button class="hx-air-text" data-hx="listing" data-id="${esc(l.id)}">
      <span class="hx-air-row"><strong>${esc(l.name)}</strong>${l.reviews.length ? `<span class="hx-air-rate">${STAR} ${rating(l.reviews).toFixed(2)}</span>` : ''}</span>
      <span class="hx-air-sub">${esc(TYPES[l.type].label)} in ${esc(l.area || l.city)}</span>
      ${yieldLine(l) ? `<span class="hx-air-sub">${yieldLine(l)}</span>` : ''}
      <span class="hx-price">${taken ? '<span class="hx-or">Off the market</span>' : priceLine(l)}</span>
    </button>
  </article>`
}

/** The card under the map for the tapped price, or the tip. */
function mapCardHtml (sel) {
  return sel ? `<button class="hx-mapcard" data-hx="listing" data-id="${esc(sel.id)}">${heroHtml(sel, 'hx-hero-thumb hx-mapcard-img')}<span class="hx-mapcard-text"><strong>${esc(sel.name)}</strong><span>${esc(sel.area || sel.city)}</span><span class="hx-price">${priceLine(sel)}</span></span><i class="fa-solid fa-chevron-right"></i></button>` : '<div class="hx-map-tip"><i class="fa-regular fa-hand-pointer"></i> Tap a price to see the place</div>'
}

function mapButton (p) {
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !game.modules.get(MAP_ID)?.active) return ''
  return `<button class="hx-btn hx-btn-ghost" data-hx="map" data-lat="${p.lat}" data-lng="${p.lng}" data-label="${esc(p.name)}"><i class="fa-solid fa-map-location-dot"></i> Open in Maps</button>`
}

/** An Airbnb-style row: a round icon, a title and a line under it, something on the right. */
function infoRow (icon, title, sub = '', right = '', cls = '') {
  return `<div class="hx-info ${cls}"><span class="hx-info-ic"><i class="${icon}"></i></span><span class="hx-info-text"><strong>${title}</strong>${sub ? `<span>${sub}</span>` : ''}</span>${right ? `<span class="hx-info-right">${right}</span>` : ''}</div>`
}

const YIELD_SUB = {
  haven: 'Somewhere to sleep through the day. It goes on your sheet.',
  herd: 'People you can feed on without hunting. Herd on your sheet.',
  cash: 'Takings into the safe every night you run it.'
}

/** The deal on a listing: { body, bar }. The body picks how to hold it; the bar is the sticky button. */
function dealHtml (actor, l, ui, coteries) {
  const ways = tenuresFor(l)
  if (!ways.length) return { body: '<div class="hx-note"><i class="fa-solid fa-lock"></i> Not on the market right now.</div>', bar: '' }
  const useOpts = l.type === 'haven' ? ['live', 'rentout'] : ['run', 'rentout']
  const picked = (ui.uses ?? defaultUses(l.type)).filter(u => useOpts.includes(u))
  const useList = picked.length ? picked : defaultUses(l.type)
  // Start on the first way they can afford (buying outright first), else on buying outright.
  const order = ['own', 'mortgage', 'rent', 'squat'].filter(t => ways.includes(t))
  const tenure = ways.includes(ui.tenure) ? ui.tenure : (order.find(t => dealFor(actor, l, t, useList).check.ok) ?? order[0])
  const deal = dealFor(actor, l, tenure, useList)
  const m = deal.money
  const optLine = (t) => {
    const d = t === tenure ? deal : dealFor(actor, l, t, useList)
    if (t === 'squat') return 'Nobody sells it. You just take it.'
    if (t === 'rent') return `${usd(d.upfront)} to move in, then ${perText(l.rent, l.rentEvery)}`
    if (t === 'mortgage') return `${usd(d.upfront)} down, then about ${usd(d.monthly)} a month`
    return `${usd(d.upfront)} once${d.monthly ? `, then ${usd(d.monthly)} a month in bills` : ''}`
  }
  const opts = `<div class="hx-opts">${ways.map(t => `<button class="hx-opt${t === tenure ? ' on' : ''}" data-hx="tenure" data-t="${t}"><span class="hx-opt-radio"></span><span class="hx-opt-text"><strong>${esc(TENURES[t].verb)}</strong><span>${esc(optLine(t))}</span></span><i class="${TENURES[t].icon}"></i></button>`).join('')}</div>`
  const uses = tenure === 'squat' ? '' : `<div class="hx-air-h3">What you'll do with it</div><div class="hx-uses">${useOpts.map(u => `<label class="hx-use${useList.includes(u) ? ' on' : ''}"><input type="checkbox" data-hx-use="${u}" ${useList.includes(u) ? 'checked' : ''}><i class="${USES[u].icon}"></i> ${esc(USES[u].label)}</label>`).join('')}</div>`
  const rows = []
  if (deal.upfront) rows.push(['Up front', usd(deal.upfront), tenure === 'rent' ? 'First payment and a deposit' : tenure === 'mortgage' ? `20% down · ${usd(deal.loan)} borrowed` : 'Paid in full'])
  for (const c of deal.costs) rows.push([costLabel(c.kind), perText(c.amount, c.every), ''])
  const box = rows.length ? `<div class="hx-terms">${rows.map(([k, v, note]) => `<div class="hx-term"><span>${esc(k)}${note ? `<small>${esc(note)}</small>` : ''}</span><strong>${esc(v)}</strong></div>`).join('')}
    ${deal.costs.length ? `<div class="hx-term hx-term-total"><span>Every month<small>Drawn from checking (Lifestyle)</small></span><strong>${usd(deal.monthly)}</strong></div>` : ''}</div>` : ''
  const funds = m && tenure !== 'squat' ? `<div class="hx-balance${deal.check.ok ? '' : ' is-short'}"><span><i class="fa-solid fa-building-columns"></i> You have (checking + savings)</span><strong>${usd(m.funds)}</strong></div>` : ''
  const forWho = coteries.length
    ? `<label class="hx-field"><span>Put it in the name of</span><select data-hx-field="owner"><option value="${esc(actor.id)}">${esc(actor.name)}</option>${coteries.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (coterie)</option>`).join('')}</select></label>`
    : ''
  const roll = deal.check.ok && deal.check.needsRoll ? `<div class="hx-note"><i class="fa-solid fa-dice-d10"></i> The lender wants a Finance roll: Finance + Resources, ${deal.check.pool} ${deal.check.pool === 1 ? 'die' : 'dice'} against Difficulty ${deal.check.difficulty}. Fail and they won't talk to you again until tomorrow night.</div>` : ''
  const short = deal.check.ok ? '' : `<div class="hx-note hx-note-warn"><i class="fa-solid fa-circle-exclamation"></i> ${esc(STATUS_TEXT[deal.check.reason] ?? 'You can\'t do this one.')}${deal.check.reason === 'short' && ways.includes('mortgage') ? ' Try a mortgage.' : ''}</div>`
  const body = `<div class="hx-air-h2">How you'd hold it</div>${opts}${uses}${box}${funds}${forWho}${roll}${short}
    ${deal.check.ok ? `<label class="hx-field"><span>A note with it (optional)</span><input type="text" data-hx-field="note" maxlength="200" placeholder="${tenure === 'squat' ? 'How you take it…' : 'Cash, fast close…'}"></label>` : ''}`
  const label = !deal.check.ok ? 'Can\'t afford it' : deal.check.needsRoll ? 'Apply' : tenure === 'squat' ? 'Stake a claim' : tenure === 'rent' ? 'Sign the lease' : tenure === 'mortgage' ? 'Make an offer' : 'Buy it'
  const big = tenure === 'squat' ? 'Free' : usd(deal.upfront)
  const small = tenure === 'squat' ? 'to claim' : tenure === 'rent' ? 'to move in' : tenure === 'mortgage' ? 'down payment' : 'in full'
  const bar = `<div class="hx-bar"><span class="hx-bar-price"><strong>${big}</strong><span>${small}</span></span>
    <button class="hx-btn hx-btn-gold hx-bar-btn" data-hx="ask" data-id="${esc(l.id)}" data-tenure="${tenure}" ${deal.check.ok ? '' : 'disabled'}>${deal.check.needsRoll ? '<i class="fa-solid fa-dice-d10"></i> ' : ''}${label}</button></div>`
  return { body, bar }
}

function listingHtml (actor, state, id, ui) {
  const l = state.listings.find(x => x.id === id)
  if (!l) return '<div class="hx-empty"><strong>That listing is gone.</strong></div>'
  const owned = state.props.find(p => p.listingId === l.id)
  const asked = state.requests.find(r => r.listingId === l.id && r.actorId === actor.id)
  const ups = upgradesFor(l.type)
  let deal = { body: '', bar: '' }
  if (owned) {
    const mine = propsOf(actor, state).some(p => p.id === owned.id)
    deal.bar = mine
      ? `<div class="hx-bar"><span class="hx-bar-price"><strong>Yours</strong><span>${esc(TENURES[owned.tenure].label)}</span></span><button class="hx-btn hx-btn-gold hx-bar-btn" data-hx="prop" data-id="${esc(owned.id)}"><i class="fa-solid fa-key"></i> Open</button></div>`
      : '<div class="hx-bar"><span class="hx-bar-price"><strong>Sold</strong><span>Someone already holds it</span></span></div>'
  } else if (asked) {
    deal.bar = `<div class="hx-bar"><span class="hx-bar-price"><strong>${asked.tenure === 'squat' || asked.kind === 'claim' ? 'Claim staked' : asked.tenure === 'rent' ? 'Application sent' : 'Offer sent'}</strong><span>Waiting to hear back</span></span><button class="hx-btn hx-bar-btn" data-hx="withdraw" data-id="${esc(asked.id)}">Take it back</button></div>`
  } else {
    deal = dealHtml(actor, l, ui, coteriesOf(actor))
  }
  const ys = yields(l)
  const hasSpot = Number.isFinite(l.lat) && Number.isFinite(l.lng)
  return `<div class="hx-detail hx-air-detail">
    <div class="hx-air-hero">${galleryHtml(l)}${heart(l.id, savedList().includes(l.id))}</div>
    <div class="hx-sheet">
      <h2 class="hx-air-title">${esc(l.name)}</h2>
      <div class="hx-air-sub">${esc(TYPES[l.type].label)} in ${esc(l.area || l.city)} · ${esc(l.city)}</div>
      ${ratingLine(l)}
      <div class="hx-price hx-price-big">${priceLine(l)}</div>
      ${l.host ? `<div class="hx-hr"></div>${hostHtml(l)}` : ''}
      ${ys.length ? `<div class="hx-hr"></div>${ys.map(y => infoRow(y.icon, esc(y.text), YIELD_SUB[y.key] ?? '')).join('')}` : ''}
      ${l.blurb ? `<div class="hx-hr"></div><p class="hx-blurb">${esc(l.blurb)}</p>` : ''}
      ${l.comes.length ? `<div class="hx-hr"></div><div class="hx-air-h2">What comes with it</div>
        ${l.comes.map(c => infoRow(c.kind === 'flaw' ? 'fa-solid fa-triangle-exclamation' : 'fa-solid fa-star', `${esc(c.name)} <span class="hx-dots-txt">${'●'.repeat(c.dots)}</span>`, esc(c.note || (c.kind === 'flaw' ? 'A flaw' : c.kind === 'background' ? 'A background' : 'A merit')), c.kind === 'flaw' ? '<span class="hx-tagword hx-tagword-flaw">Flaw</span>' : '', c.kind === 'flaw' ? 'is-flaw' : '')).join('')}
        <p class="hx-hint">These go on your character sheet when it's yours.</p>` : ''}
      ${l.reviews.length ? `<div class="hx-hr"></div>${reviewsHtml(l)}` : ''}
      ${ups.length ? `<div class="hx-hr"></div><div class="hx-air-h2">Upgrades you can add</div>${ups.map(u => infoRow(u.icon, esc(u.label), esc(u.blurb), shortUsd(u.cost))).join('')}` : ''}
      ${hasSpot ? `<div class="hx-hr"></div><div class="hx-air-h2">Where it is</div><div class="hx-mapwrap hx-mapwrap-mini">${(() => { const pins = [{ id: l.id, lat: l.lat, lng: l.lng, text: mapTagText(l), color: TYPES[l.type].color, label: l.name }]; return realMapHtml({ pins, interactive: false }, cityMapSvg({ city: l.city, pins })) })()}</div>
        <div class="hx-air-sub">${esc(l.address || l.area || l.city)}</div>${mapButton(l)}` : ''}
      ${deal.body ? `<div class="hx-hr"></div>${deal.body}` : ''}
    </div>
    ${deal.bar}
  </div>`
}

/* ------------------------------------------------------------------ My places */

/** A small bar chart of takings over the last nights for these owners (widget and Storyteller). */
export function sparkline (history, ownerIds = null) {
  const nights = history.slice(0, 14).reverse().map(h => ownerIds ? ownerIds.reduce((n, id) => n + (Number(h.byOwner?.[id]) || 0), 0) : (Number(h.earned) || 0))
  if (nights.length < 2 || !nights.some(Boolean)) return ''
  const max = Math.max(...nights)
  return `<div class="hx-spark" title="Takings, last ${nights.length} nights">${nights.map(v => `<span style="height:${Math.max(4, Math.round((v / max) * 100))}%" title="${usd(v)}"></span>`).join('')}</div>`
}

/** Takings night by night (oldest first) for owners, or for one place. */
export function nightSeries (history, { ownerIds = null, propId = null, nights = 14 } = {}) {
  return history.slice(0, nights).reverse().map(h => propId ? (Number(h.byProp?.[propId]) || 0) : ownerIds ? ownerIds.reduce((n, id) => n + (Number(h.byOwner?.[id]) || 0), 0) : (Number(h.earned) || 0))
}

/** A running total of a night series: how much it has brought in so far (a rising, stock-like line). */
export const runningTotal = (series) => series.reduce((out, v) => { out.push((out[out.length - 1] ?? 0) + v); return out }, [])

/** A stock-app line chart: a smooth line with a soft fill under it. */
export function lineChart (values, { w = 320, h = 110, cls = '', down = false } = {}) {
  if (values.length < 2 || !values.some(Boolean)) return ''
  const max = Math.max(...values) || 1
  const min = Math.min(...values)
  const span = max - min || max || 1
  const pad = 6
  const flat = max === min
  const pts = values.map((v, i) => [Math.round((i / (values.length - 1)) * w), flat ? Math.round(h * 0.45) : Math.round(pad + (1 - (v - min) / span) * (h - pad * 2))])
  let d = `M${pts[0][0]} ${pts[0][1]}`
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]; const [x1, y1] = pts[i]; const cx = Math.round((x0 + x1) / 2)
    d += ` C${cx} ${y0} ${cx} ${y1} ${x1} ${y1}`
  }
  const id = `g${Math.random().toString(36).slice(2, 8)}`
  const last = pts[pts.length - 1]
  return `<svg class="hx-line ${down ? 'is-down' : ''} ${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="hx-line-a"/><stop offset="1" class="hx-line-b"/></linearGradient></defs>
    <path d="${d} L${w} ${h} L0 ${h} Z" fill="url(#${id})" class="hx-line-fill"/>
    <path d="${d}" class="hx-line-stroke" vector-effect="non-scaling-stroke"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="3.5" class="hx-line-dot"/>
  </svg>`
}

function empireCard (actor, props, state) {
  const e = empire(props)
  const ids = [actor.id, ...coteriesOf(actor).map(c => c.id)]
  const series = nightSeries(state.history, { ownerIds: ids })
  const total = series.reduce((n, v) => n + v, 0)
  const last = series[series.length - 1] ?? 0
  const prev = series[series.length - 2] ?? 0
  const down = series.length > 1 && last < prev
  const ready = props.filter(p => p.take > 0)
  const net = e.monthlyIn - e.monthlyOut
  return `<section class="hx-rh">
    <div class="hx-rh-kicker">Empire value</div>
    <div class="hx-rh-value">${e.value ? usd(e.value) : '$0'}</div>
    <div class="hx-rh-delta ${down ? 'down' : 'up'}">${series.length > 1 && total ? `<i class="fa-solid fa-caret-${down ? 'down' : 'up'}"></i>+${usd(total)} <span>in takings over ${series.length} nights</span>` : `<i class="fa-solid fa-caret-up"></i>${usd(e.nightly)} <span>a night</span>`}</div>
    ${lineChart(runningTotal(series), { down }) || '<div class="hx-rh-nochart">Your chart starts after a couple of nights.</div>'}
    ${series.length > 1 && total ? `<div class="hx-rh-range"><span class="on">${series.length} nights</span><span>Last night ${usd(last)}</span></div>` : ''}
  </section>
  <div class="hx-rh-power">
    <span class="hx-rh-power-text"><span>In the safes</span><strong>${usd(e.safes)}</strong></span>
    <button class="hx-btn hx-btn-gold hx-btn-sm" data-hx="collectAll" ${ready.length ? '' : 'disabled'}><i class="fa-solid fa-sack-dollar"></i> Collect${ready.length > 1 ? ' all' : ''}</button>
  </div>
  <div class="hx-rh-stats">
    <div><span>A night</span><strong>${usd(e.nightly)}</strong></div>
    <div><span>Bills / month</span><strong>${usd(e.monthlyOut)}</strong></div>
    <div><span>Net / month</span><strong class="${net < 0 ? 'neg' : 'pos'}">${net < 0 ? '−' : '+'}${usd(Math.abs(net))}</strong></div>
  </div>`
}

/** The panel that's different for each kind of place (a haven's is the Haven section). */
function typePanel (p, actor, state, { full = false } = {}) {
  const night = nightOf(state)
  if (p.type === 'club' && p.vessels > 0 && isKindred(actor)) {
    const guests = guestList(p, night)
    const shown = full ? guests : guests.slice(0, 3)
    return `<div class="hx-panel hx-guests"><div class="hx-panel-head"><i class="fa-solid fa-clipboard-list"></i> Tonight's guest list</div>
      ${shown.map(g => `<div class="hx-guest" style="--res:${RESONANCES[g.resonance].color}"><span class="hx-res" title="${esc(RESONANCES[g.resonance].vibe)}"></span><b>${esc(g.name)}</b><span>${esc(g.look)}</span><em>${esc(g.resonance)}</em></div>`).join('')}
      ${guests.length > shown.length ? `<div class="hx-muted">+${guests.length - shown.length} more</div>` : ''}</div>`
  }
  if (p.type === 'blood') {
    const bags = coolerStock(p, night)
    return `<div class="hx-panel hx-cooler"><div class="hx-panel-head"><i class="fa-solid fa-snowflake"></i> In the cooler</div>
      <div class="hx-bags">${bags.length ? bags.map(b => `<span class="hx-bag"><i></i>${esc(b.type)}</span>`).join('') : '<span class="hx-muted">Empty until tomorrow night.</span>'}</div></div>`
  }
  if (!isHavenPlace(p) && p.haven > 0) {
    const s = havenSecurity(p)
    return `<div class="hx-panel hx-secure${p.damaged ? ' is-damaged' : ''}"><div class="hx-panel-head"><i class="fa-solid fa-shield-halved"></i> ${esc(s.word)}</div>
      <div class="hx-secure-items">${s.items.map(i => `<span class="${i.on ? 'on' : ''}"><i class="fa-solid ${i.on ? 'fa-check' : 'fa-xmark'}"></i> ${esc(i.label)}</span>`).join('')}</div></div>`
  }
  return ''
}

const RECENT_TEXT = { sold: 'Sold', leaseEnded: 'Lease ended', evicted: 'Evicted', foreclosed: 'Foreclosed', lost: 'Gone' }

/** The pill on the right of a place row: what's ready, what it makes, or what it is. */
function rowPill (p) {
  if (p.closed) return `<span class="hx-pill hx-pill-closed">Closed ${p.closed}n</span>`
  if (p.damaged) return '<span class="hx-pill hx-pill-closed">Tossed</span>'
  if (p.take > 0) return `<span class="hx-pill hx-pill-gold">${shortUsd(p.take)}</span>`
  if (cashPerNight(p)) return `<span class="hx-pill">+${shortUsd(cashPerNight(p))}</span>`
  if (p.haven) return `<span class="hx-pill hx-pill-quiet">Haven ${'●'.repeat(effectiveHaven(p))}</span>`
  return `<span class="hx-pill hx-pill-quiet">${esc(TYPES[p.type].label)}</span>`
}

function mineHtml (actor, state) {
  const props = propsOf(actor, state)
  const out = state.requests.filter(r => r.actorId === actor.id)
  const ids = new Set([actor.id, ...coteriesOf(actor).map(c => c.id)])
  const recent = state.recent.filter(r => ids.has(r.ownerId) && Date.now() - r.at < 36 * 3600 * 1000)
  if (!props.length && !out.length && !recent.length) {
    return `<div class="hx-empty"><i class="fa-solid fa-key"></i><strong>You don't own anything yet</strong><span>Every vampire needs somewhere to sleep, and somewhere that pays. Look at what's for sale.</span><button class="hx-btn hx-btn-gold" data-hx="tab" data-tab="browse">Browse places</button></div>`
  }
  const row = (p, i) => {
    const owner = game.actors.get(p.ownerId)
    const shared = owner && owner.id !== actor.id
    const series = nightSeries(state.history, { propId: p.id })
    return `<button class="hx-row" data-hx="prop" data-id="${esc(p.id)}" style="--i:${i}">
      ${heroHtml(p, 'hx-hero-thumb hx-row-img')}
      <span class="hx-row-text"><strong>${esc(p.name)}</strong><span>${esc(TYPES[p.type].label)} · ${esc(TENURES[p.tenure].label)}${shared ? ` · ${esc(owner.name)}` : ''}</span>${p.take > 0 ? `<span class="hx-row-ready"><i class="fa-solid fa-sack-dollar"></i> Ready to collect</span>` : ''}</span>
      <span class="hx-row-right">${lineChart(series, { w: 60, h: 26, cls: 'hx-line-mini' })}${rowPill(p)}</span>
    </button>`
  }
  const stamp = (r) => `<div class="hx-row hx-gone">${heroHtml(r, 'hx-hero-thumb hx-row-img')}<span class="hx-row-text"><strong>${esc(r.name)}</strong><span>${r.amount ? usd(r.amount) : ''}</span></span><span class="hx-stamp hx-stamp-${esc(r.how)}">${esc(RECENT_TEXT[r.how] ?? 'Gone')}</span></div>`
  return `${props.length ? empireCard(actor, props, state) : ''}
    ${props.length ? `<div class="hx-rh-h">Your places</div><div class="hx-rows">${props.map(row).join('')}</div>` : ''}
    ${recent.length ? `<div class="hx-rows">${recent.map(stamp).join('')}</div>` : ''}
    ${out.length ? `<button class="hx-waiting" data-hx="tab" data-tab="inbox"><i class="fa-solid fa-paper-plane"></i> ${out.length} request${out.length === 1 ? '' : 's'} waiting to hear back <i class="fa-solid fa-chevron-right"></i></button>` : ''}`
}

/** Saved (Airbnb's Wishlists): the places this player hearted, as big cards. */
function savedHtml (actor, state) {
  const saved = savedList()
  const list = state.listings.filter(l => saved.includes(l.id) && !l.hidden)
  if (!list.length) return '<div class="hx-empty"><i class="fa-regular fa-heart"></i><strong>Nothing saved yet</strong><span>Tap the heart on a place in Explore and it waits for you here.</span><button class="hx-btn hx-btn-gold" data-hx="tab" data-tab="browse">Start exploring</button></div>'
  return `<div class="hx-air-list">${list.map((l, i) => listCard(actor, state, l, i)).join('')}</div>`
}

const REQ_KIND = { buy: 'Offer on', claim: 'Claim on', sell: 'Letting go of', upgrade: 'Upgrade:', repair: 'Repairs to', payoff: 'Paying off' }
const MSG_ICON = [[/^keys|yours/i, 'fa-solid fa-key'], [/takings/i, 'fa-solid fa-sack-dollar'], [/raided|hit|lien|closed/i, 'fa-solid fa-triangle-exclamation'], [/lease|sold|gone/i, 'fa-solid fa-sign-hanging']]

/** The Inbox: requests still out, then every message the app sent this character. */
function inboxHtml (actor, state) {
  const out = state.requests.filter(r => r.actorId === actor.id)
  const seen = inboxSeenAt(actor)
  const msgs = inboxFor(actor)
  if (!out.length && !msgs.length) return '<div class="hx-empty"><i class="fa-regular fa-message"></i><strong>No messages yet</strong><span>Offers, keys, takings and trouble at your places all land here.</span></div>'
  const reqRow = (r) => {
    const l = state.listings.find(x => x.id === r.listingId) ?? state.props.find(x => x.id === r.propId)
    return `<div class="hx-msg hx-msg-req">${l ? heroHtml(l, 'hx-hero-thumb hx-msg-img') : '<span class="hx-msg-ic"><i class="fa-solid fa-paper-plane"></i></span>'}
      <span class="hx-msg-text"><strong>${esc(`${REQ_KIND[r.kind] ?? ''} ${r.name}`.trim())}</strong><span>${r.tenure && r.kind === 'buy' ? `${esc(TENURES[r.tenure]?.verb ?? '')} · ` : ''}Waiting to hear back</span></span>
      <button class="hx-link" data-hx="withdraw" data-id="${esc(r.id)}">Take back</button></div>`
  }
  const msgRow = (m) => {
    const icon = MSG_ICON.find(([re]) => re.test(m.title))?.[1] ?? 'fa-brands fa-airbnb'
    const p = m.propId ? state.props.find(x => x.id === m.propId) : null
    return `<${p ? `button data-hx="prop" data-id="${esc(p.id)}"` : 'div'} class="hx-msg${m.at > seen ? ' is-new' : ''}">
      ${p ? heroHtml(p, 'hx-hero-thumb hx-msg-img') : `<span class="hx-msg-ic"><i class="${icon}"></i></span>`}
      <span class="hx-msg-text"><span class="hx-msg-top"><strong>${esc(m.title)}</strong><time>${ago(m.at)}</time></span><span>${esc(m.body)}</span></span>
    </${p ? 'button' : 'div'}>`
  }
  return `${out.length ? `<div class="hx-air-h3">Waiting to hear back</div><div class="hx-msgs">${out.map(reqRow).join('')}</div>` : ''}
    ${msgs.length ? `<div class="hx-air-h3">Messages</div><div class="hx-msgs">${msgs.slice(0, 60).map(msgRow).join('')}</div>` : ''}`
}

function propHtml (actor, state, id, ui = {}) {
  const p = state.props.find(x => x.id === id)
  if (!p || !mayManage(p, game.user, actor)) return '<div class="hx-empty"><strong>That place isn\'t yours anymore.</strong></div>'
  const asked = state.requests.filter(r => r.propId === p.id)
  const ups = upgradesFor(p.type)
  const upRow = (u) => {
    const owned = has(p, u.id)
    const pending = asked.some(r => r.kind === 'upgrade' && r.upgradeId === u.id)
    return `<div class="hx-up${owned ? ' is-owned' : ''}">
      <i class="${u.icon} hx-up-icon"></i>
      <span class="hx-up-text"><strong>${esc(u.label)}</strong><span>${esc(u.blurb)}${u.merit ? ` <em>Merit: ${esc(u.merit)}</em>` : ''}</span></span>
      ${owned ? '<span class="hx-up-state"><i class="fa-solid fa-check"></i></span>' : pending ? '<span class="hx-up-state">Asked</span>' : `<button class="hx-btn hx-btn-sm" data-hx="upgrade" data-id="${esc(p.id)}" data-up="${u.id}">${shortUsd(u.cost)}</button>`}
    </div>`
  }
  const selling = asked.some(r => r.kind === 'sell')
  const stat = (label, value) => `<div><span>${label}</span><strong>${value}</strong></div>`
  const cap = safeCap(p)
  const m = moneyFacts(actor)
  const room = cleanRoom(p)
  const bankIt = ['front', 'club'].includes(p.type) && p.uses.includes('run') && m && m.style !== 'ledger'
    ? `<div class="hx-panel hx-launder"><div class="hx-panel-head"><i class="fa-solid fa-money-bill-transfer"></i> Bank cash through the business</div>
      <p class="hx-hint">Cash on you: <b>${usd(m.cash)}</b>. Clean tonight: <b>${usd(room)}</b>. More than that in one night and the bank files a report (Heat).</p>
      <div class="hx-st-row"><input type="number" min="0" step="10" data-hx-field="launder" value="${Math.min(Math.floor(m.cash), room) || ''}" placeholder="Amount">
      <button class="hx-btn hx-btn-sm hx-btn-gold" data-hx="bankIt" data-id="${esc(p.id)}" ${m.cash > 0 ? '' : 'disabled'}><i class="fa-solid fa-building-columns"></i> Deposit</button></div></div>`
    : ''
  const useOpts = p.type === 'haven' ? ['live', 'rentout'] : ['run', 'rentout', 'live']
  const usesRow = `<div class="hx-uses">${useOpts.map(u => `<label class="hx-use${p.uses.includes(u) ? ' on' : ''}"><input type="checkbox" data-hx-setuse="${u}" data-id="${esc(p.id)}" ${p.uses.includes(u) ? 'checked' : ''}><i class="${USES[u].icon}"></i> ${esc(USES[u].label)}</label>`).join('')}</div>`
  const bills = p.costs.length || (p.tenure === 'mortgage' && p.loan)
    ? `<div class="hx-terms">${p.costs.map(c => `<div class="hx-term"><span>${esc(costLabel(c.kind))}</span><strong>${esc(perText(c.amount, c.every))}</strong></div>`).join('')}
      ${p.tenure === 'mortgage' && p.loan ? `<div class="hx-term"><span>Still owed</span><strong>${usd(p.loan)}</strong></div>` : ''}</div>`
    : ''
  const resale = resaleValue(p)
  const sellLabel = p.tenure === 'rent' ? 'Give up the lease' : p.tenure === 'squat' ? 'Walk away' : resale ? `Sell · about ${shortUsd(resale)}` : 'Give it up'
  return `<div class="hx-detail hx-air-detail hx-prop-detail">
    ${ui.picOpen ? `<div class="hx-pic-sheet">${pictureHtml(p)}<button type="button" class="hx-btn hx-btn-sm" data-hx="picDone">Done</button></div>` : galleryHtml(p)}
    <div class="hx-sheet">
      <div class="hx-detail-top"><div><h2 class="hx-air-title">${esc(p.name)}</h2><span class="hx-card-area"><i class="fa-solid fa-location-dot"></i> ${esc(p.address || p.area || p.city)}</span></div>${p.closed ? `<span class="hx-status hx-status-closed">Closed ${p.closed} night${p.closed === 1 ? '' : 's'}</span>` : ''}
        ${ui.picOpen ? '' : `<button class="hx-icon-btn hx-pic-open" data-hx="picOpen" title="${p.img ? 'Change the picture' : 'Add a picture'}" aria-label="Picture"><i class="fa-solid fa-camera"></i></button>`}</div>
      <div class="hx-air-sub"><i class="${TENURES[p.tenure].icon}"></i> ${esc(TENURES[p.tenure].label)} · ${esc(TYPES[p.type].label)}${p.how === 'imported' ? ' · from your sheet' : ''}</div>
      ${cap ? (() => {
        const series = nightSeries(state.history, { propId: p.id })
        const last = series[series.length - 1] ?? 0
        const full = p.take >= cap
        return `<section class="hx-rh hx-rh-prop">
          <div class="hx-rh-kicker">In the safe</div>
          <div class="hx-rh-value">${usd(p.take)}</div>
          <div class="hx-rh-delta ${full ? 'down' : 'up'}">${full ? '<i class="fa-solid fa-lock"></i>The safe is full. Collect it or the takings go to waste.' : `<i class="fa-solid fa-caret-up"></i>${usd(series.length > 1 && last ? last : cashPerNight(p))} <span>${series.length > 1 && last ? 'last night' : 'a night'} · holds ${shortUsd(cap)}</span>`}</div>
          ${lineChart(runningTotal(series), { h: 90, down: full })}
          ${series.some(Boolean) ? `<div class="hx-rh-range"><span class="on">${series.length} nights</span><span>+${usd(series.reduce((n, v) => n + v, 0))} in all</span></div>` : ''}
        </section>`
      })() : ''}
      <div class="hx-actions hx-actions-row">
        ${cap ? `<button class="hx-btn hx-btn-gold" data-hx="collect" data-id="${esc(p.id)}" ${p.take > 0 ? '' : 'disabled'}><i class="fa-solid fa-sack-dollar"></i> Collect</button>` : ''}
        ${regularsPerNight(p) && isKindred(actor) ? `<button class="hx-btn hx-btn-blood" data-hx="feed" data-id="${esc(p.id)}" ${p.vessels > 0 ? '' : 'disabled'}><i class="fa-solid fa-droplet"></i> Feed (${p.vessels})</button>` : ''}
      </div>
      <div class="hx-rh-stats">
        ${cap ? stat('A night', usd(cashPerNight(p))) : ''}
        ${p.haven ? stat('Haven', `${'●'.repeat(effectiveHaven(p))}${p.damaged ? '<s>●</s>' : ''}`) : ''}
        ${regularsPerNight(p) ? stat(p.type === 'blood' ? 'Bags' : 'Regulars', `${p.vessels}/${regularsPerNight(p)}`) : ''}
        ${p.costs.length ? stat('Bills / month', usd(p.costs.reduce((n, c) => n + monthlyOf(c), 0))) : ''}
      </div>
      ${typePanel(p, actor, state, { full: true })}
      ${p.damaged ? `<div class="hx-note hx-note-warn"><i class="fa-solid fa-house-crack"></i> Tossed in a raid. Haven is down a dot until it's fixed.
        ${asked.some(r => r.kind === 'repair') ? '<b>Repairs asked for.</b>' : `<button class="hx-btn hx-btn-sm" data-hx="repair" data-id="${esc(p.id)}">Fix it up · ${shortUsd(repairCost(p))}</button>`}</div>` : ''}
      ${bankIt}
      ${isHavenPlace(p) ? (ui.havenEdit ? `<section class="hx-haven"><div class="hx-haven-head"><span><i class="fa-solid fa-house-chimney-window"></i> The haven</span></div>${havenEditHtml(p)}
        <div class="hx-st-row hx-st-btns"><button class="hx-btn" data-hx="havenCancel">Cancel</button><button class="hx-btn hx-btn-gold" data-hx="havenSave" data-id="${esc(p.id)}"><i class="fa-solid fa-floppy-disk"></i> Save</button></div></section>` : havenViewHtml(p, { canEdit: true, upgradable: upgradesFor(p.type).map(u => u.id).filter(id => !has(p, id)), asked: asked.filter(r => r.kind === 'upgrade').map(r => r.upgradeId) })) : ''}
      ${p.blurb ? `<p class="hx-blurb">${esc(p.blurb)}</p>` : ''}
      ${p.note ? `<p class="hx-blurb hx-st-note"><i class="fa-solid fa-feather"></i> ${esc(p.note)}</p>` : ''}
      ${p.reviews.length ? `<div class="hx-hr"></div>${reviewsHtml(p)}` : ''}
      ${p.tenure !== 'squat' ? `<div class="hx-label">What it's for</div>${usesRow}` : ''}
      ${bills ? `<div class="hx-label">Bills</div>${bills}` : ''}
      ${p.comes.length ? `<div class="hx-label">Came with</div>${comesChips(p)}` : ''}
      ${ups.length ? `<div class="hx-label">Upgrades</div><div class="hx-ups">${ups.map(upRow).join('')}</div>` : ''}
      <div class="hx-actions">
        ${mapButton(p)}
        ${p.tenure === 'mortgage' && p.loan ? (asked.some(r => r.kind === 'payoff') ? '<div class="hx-note">Payoff asked for.</div>' : `<button class="hx-btn" data-hx="payoff" data-id="${esc(p.id)}"><i class="fa-solid fa-building-columns"></i> Pay it off · ${shortUsd(p.loan)}</button>`) : ''}
        ${selling ? '<div class="hx-note">Waiting on the Storyteller.</div>' : `<button class="hx-btn hx-btn-ghost hx-btn-danger" data-hx="sell" data-id="${esc(p.id)}"><i class="fa-solid fa-sign-hanging"></i> ${esc(sellLabel)}</button>`}
      </div>
    </div>
  </div>`
}

/* ------------------------------------------------------------------ draw */

/** Draw the app. ui = { screen: browse|mine|listing|prop, id, filter, view, city, tenure, uses, back } */
export function renderPlayer (el, actor, ui, ctx) {
  if (!actor) {
    el.innerHTML = `<div class="hx">${header('Airbnb')}<div class="hx-empty"><i class="fa-solid fa-user-slash"></i><strong>No character</strong><span>Airbnb needs a character on this phone.</span></div></div>`
    return
  }
  const state = getState()
  const screen = ui.screen ?? 'mine'
  let body
  let head
  if (screen === 'listing') { body = listingHtml(actor, state, ui.id, ui); head = header('', { back: true }) } else if (screen === 'prop') { body = propHtml(actor, state, ui.id, ui); head = header('', { back: true }) } else if (screen === 'mine') { body = mineHtml(actor, state); head = header('My places', { sub: actor.name }) } else if (screen === 'saved') { body = savedHtml(actor, state); head = header('Saved', { sub: 'Places you hearted' }) } else if (screen === 'inbox') { body = inboxHtml(actor, state); head = header('Inbox', { sub: actor.name }) } else { body = browseHtml(actor, state, ui); head = header('Airbnb', { sub: `Listings by ${realtorName()}` }) }
  const keys = screen === 'mine' ? newKeys(propsOf(actor, state)) : null
  const scroller = el.querySelector('.hx-body')
  const keepScroll = scroller && el.dataset.hxScreen === `${screen}:${ui.id ?? ''}` ? scroller.scrollTop : 0
  el.innerHTML = `<div class="hx hx-screen-${screen}">${head}<div class="hx-body">${body}</div>${['browse', 'saved', 'mine', 'inbox'].includes(screen) ? tabbar(screen, readyCount(actor, state), screen === 'inbox' ? 0 : unreadCount(actor)) : ''}${keys ? keysOverlay(keys) : ''}</div>`
  el.dataset.hxScreen = `${screen}:${ui.id ?? ''}`
  if (screen === 'inbox') markInboxSeen(actor)
  if (keepScroll) el.querySelector('.hx-body').scrollTop = keepScroll
  wire(el, actor, ui, ctx)
}

function wire (el, actor, ui, ctx) {
  const root = el.querySelector('.hx')
  const go = (patch) => { Object.assign(ui, patch); ctx.rerender() }
  root.querySelector('[data-hx-field="city"]')?.addEventListener('change', (ev) => go({ city: ev.target.value }))
  bindHavenForm(root)
  // swipe galleries: keep the "1 / 4" counter in step
  root.querySelectorAll('[data-gallery]').forEach(g => {
    const track = g.querySelector('.hx-gallery-track')
    const count = g.querySelector('.hx-gallery-count b')
    track?.addEventListener('scroll', () => { if (count) count.textContent = String(Math.round(track.scrollLeft / Math.max(1, track.clientWidth)) + 1) }, { passive: true })
  })
  const pic = root.querySelector('[data-pic]')
  if (pic && ui.screen === 'prop') {
    const p = getState().props.find(x => x.id === ui.id)
    bindPicture(pic, {
      toast: (t) => toast(t, 'fa-solid fa-image'),
      current: () => getState().props.find(x => x.id === ui.id)?.img ?? '',
      apply: async ({ path, dataUrl }) => {
        const res = await request('setPicture', { propId: ui.id, actorId: actor.id, img: dataUrl ? null : path, dataUrl: dataUrl ?? null, name: p?.name ?? 'place' })
        if (res.status === 'ok') return res.img
        toast(res.status === 'offline' ? 'The Storyteller needs to be online to save a picture.' : res.status === 'badImage' ? 'That link isn\'t a picture Foundry can show.' : res.status === 'uploadFailed' ? 'The picture couldn\'t be saved.' : 'That didn\'t work.', 'fa-solid fa-circle-exclamation')
        return null
      }
    })
  }
  root.querySelectorAll('[data-hx-use]').forEach(box => box.addEventListener('change', () => {
    ui.uses = [...root.querySelectorAll('[data-hx-use]:checked')].map(b => b.dataset.hxUse)
    ctx.rerender()
  }))
  root.querySelectorAll('[data-hx-setuse]').forEach(box => box.addEventListener('change', async () => {
    const list = [...root.querySelectorAll('[data-hx-setuse]:checked')].map(b => b.dataset.hxSetuse)
    if (!list.length) { box.checked = true; return }
    ui.busy = true
    const res = await request('setUses', { propId: box.dataset.id, actorId: actor.id, uses: list })
    ui.busy = false
    if (res?.status !== 'ok') toast(STATUS_TEXT[res?.status] ?? STATUS_TEXT.error, 'fa-solid fa-circle-exclamation')
    ctx.rerender()
  }))
  root.querySelector('.hx-map')?.addEventListener('click', (ev) => {
    const pin = ev.target.closest('[data-pin]')
    if (pin) go({ pin: ui.pin === pin.dataset.pin ? null : pin.dataset.pin })
  })
  // The real map (Nocturne Maps): tapping a price swaps the card in place, so the map doesn't redraw.
  const showPin = (id) => {
    ui.pin = id
    root.querySelectorAll('.hx-rpin').forEach(e => e.classList.toggle('is-on', e.dataset.rpin === id))
    const slot = root.querySelector('.hx-mapcard-slot')
    if (slot) slot.innerHTML = mapCardHtml(id ? getState().listings.find(l => l.id === id) : null)
  }
  mountRealMaps(root, {
    pin: (id) => showPin(ui.pin === id ? null : id),
    background: () => { if (ui.pin) showPin(null) }
  })
  root.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-hx]')
    if (!b || b.disabled) return
    const id = b.dataset.id
    switch (b.dataset.hx) {
      case 'havenEdit': return go({ havenEdit: true })
      case 'havenCancel': return go({ havenEdit: false })
      case 'picOpen': return go({ picOpen: true })
      case 'picDone': return go({ picOpen: false })
      case 'tab': return go({ screen: b.dataset.tab, id: null, picOpen: false, havenEdit: false })
      case 'filter': return go({ filter: b.dataset.f, pin: null })
      case 'view': return go({ view: b.dataset.v, pin: null })
      case 'save': {
        const on = toggleSaved(id)
        toast(on ? 'Saved. Find it under Saved.' : 'Taken off your saved list.', on ? 'fa-solid fa-heart' : 'fa-regular fa-heart')
        return ctx.rerender()
      }
      case 'tenure': return go({ tenure: b.dataset.t })
      case 'listing': return go({ screen: 'listing', id, back: ui.screen, tenure: null, uses: null })
      case 'prop': return go({ screen: 'prop', havenEdit: false, picOpen: false, id, back: ui.screen === 'listing' ? 'mine' : ui.screen })
      case 'back': ui.picOpen = false; ui.havenEdit = false; return go({ screen: ui.back && ui.back !== ui.screen ? ui.back : (ui.screen === 'listing' ? 'browse' : 'mine'), id: null, back: null })
      case 'map': return ctx.openApp?.(MAP_ID, { focus: { lat: Number(b.dataset.lat), lng: Number(b.dataset.lng), label: b.dataset.label } })
      case 'keysDone': {
        if (ev.target.closest('.hx-keys-card') && !ev.target.closest('button')) return
        saveSeen([...(seenList() ?? []), id])
        return ctx.rerender()
      }
    }
    ui.busy = true
    b.disabled = true
    let res
    try {
      const act = b.dataset.hx
      if (act === 'ask') {
        const owner = root.querySelector('[data-hx-field="owner"]')?.value || actor.id
        const note = root.querySelector('[data-hx-field="note"]')?.value || ''
        const l = getState().listings.find(x => x.id === id)
        const tenure = b.dataset.tenure
        const useList = ui.uses ?? null
        let roll = null
        if (l && tenure === 'mortgage') {
          const deal = dealFor(actor, l, tenure, useList)
          if (deal.check.needsRoll) roll = await financeRoll(actor, { pool: deal.check.pool, difficulty: deal.check.difficulty, rating: deal.check.rating, listing: l.name, loan: deal.loan })
        }
        res = await request('ask', { kind: tenure === 'squat' ? 'claim' : 'buy', tenure, uses: useList, actorId: actor.id, ownerId: owner, listingId: id, note, roll })
        if (res.status === 'sent') toast(tenure === 'squat' ? 'Claim staked. The Storyteller will let you know.' : tenure === 'rent' ? `Application sent to ${realtorName()}.` : roll ? 'Approved for the loan. Offer sent.' : `Offer sent to ${realtorName()}.`, 'fa-solid fa-paper-plane')
        if (res.status === 'closed') { toast('Done. It\'s yours.', 'fa-solid fa-key'); ui.screen = 'mine'; ui.id = null }
      } else if (act === 'havenSave') {
        res = await request('setHaven', { propId: id, actorId: actor.id, patch: readHavenForm(root) })
        if (res.status === 'ok') { ui.havenEdit = false; toast('Haven saved.', 'fa-solid fa-house-chimney-window') }
      } else if (act === 'withdraw') {
        res = await request('withdraw', { requestId: id, actorId: actor.id })
      } else if (act === 'collectAll') {
        let total = 0
        for (const p of propsOf(actor, getState()).filter(x => x.take > 0)) {
          res = await request('collect', { propId: p.id, actorId: actor.id })
          if (res.status !== 'ok') break
          total += res.amount
        }
        if (total) { kaching(); coinBurst(b); toast(`${usd(total)} collected.`, 'fa-solid fa-sack-dollar') }
        if (res?.status === 'ok') res = null
      } else if (act === 'collect') {
        res = await request('collect', { propId: id, actorId: actor.id })
        if (res.status === 'ok') { kaching(); coinBurst(b); toast(`${usd(res.amount)} collected${res.banked ? ' into your cash' : ''}.`, 'fa-solid fa-sack-dollar') }
      } else if (act === 'bankIt') {
        const amount = Number(root.querySelector('[data-hx-field="launder"]')?.value || 0)
        res = await request('bankIt', { propId: id, actorId: actor.id, amount })
        if (res.status === 'ok') { kaching(); toast(res.flagged ? `${usd(res.amount)} deposited. That was a lot for one night: the bank filed a report.` : `${usd(res.amount)} deposited as takings.`, res.flagged ? 'fa-solid fa-triangle-exclamation' : 'fa-solid fa-building-columns') }
      } else if (act === 'feed') {
        res = await request('feed', { propId: id, actorId: actor.id })
        if (res.status === 'ok') { toast(`You feed. Hunger ${res.hungerAfter}.`, 'fa-solid fa-droplet') }
      } else if (act === 'upgrade') {
        res = await request('ask', { kind: 'upgrade', actorId: actor.id, propId: id, upgradeId: b.dataset.up })
        if (res.status === 'sent') toast(`Asked for ${UPGRADES[b.dataset.up]?.label}.`)
      } else if (act === 'repair' || act === 'payoff') {
        res = await request('ask', { kind: act, actorId: actor.id, propId: id })
        if (res.status === 'sent') toast(act === 'repair' ? 'A contractor is lined up. The Storyteller will confirm.' : 'Payoff sent to the lender.')
      } else if (act === 'sell') {
        res = await request('ask', { kind: 'sell', actorId: actor.id, propId: id })
        if (res.status === 'sent') toast('Sent. The Storyteller will let you know.')
      }
    } finally {
      ui.busy = false
    }
    if (res && STATUS_TEXT[res.status]) toast(STATUS_TEXT[res.status], 'fa-solid fa-circle-exclamation')
    ctx.rerender()
  })
}

/** For the phone widget and lock screen. */
export function widgetFacts (actor) {
  const state = getState()
  const props = propsOf(actor, state)
  return { props, e: empire(props), ready: props.filter(p => p.take > 0).length, state }
}

export { MODULE_ID, monthlyOf }
