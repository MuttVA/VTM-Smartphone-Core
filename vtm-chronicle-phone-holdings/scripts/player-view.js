/**
 * Holdings: what a player sees. A glossy property app: browse what's for sale, to rent or free for
 * the taking (as a list or on a map of the city), make an offer (pay in full, take a mortgage on a
 * Finance roll, or sign a lease), then run what you own: collect the takings, bank them through a
 * front, feed on the regulars, add upgrades, pay it off, fix it up, sell.
 */

import {
  TYPES, TENURES, USES, upgradesFor, UPGRADES, yields, usd, shortUsd, cashPerNight, regularsPerNight, safeCap,
  resaleValue, has, tenuresFor, perText, monthlyOf, empire, guestList, coolerStock, havenSecurity, RESONANCES,
  cleanRoom, repairCost, effectiveHaven, defaultUses, isHavenPlace
} from './rules.js'
import { havenViewHtml, havenEditHtml, readHavenForm, bindHavenForm } from './haven.js'
import { getState, propsOf, coteriesOf, mayManage, request, realtorName, esc, MODULE_ID, dealFor, moneyFacts, financeRoll } from './store.js'
import { cityMapSvg } from './citymap.js'
import { pictureHtml, bindPicture } from './picture.js'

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

function yieldChips (p) {
  return yields(p).map(y => `<span class="hx-chip hx-chip-${y.key}"><i class="${y.icon}"></i> ${esc(y.text)}</span>`).join('')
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

function tabbar (screen, ready) {
  const tab = (id, icon, label, badge = 0) => `<button class="hx-tab${screen === id ? ' on' : ''}" data-hx="tab" data-tab="${id}"><i class="${icon}"></i><span>${label}</span>${badge ? `<b class="hx-dot">${badge}</b>` : ''}</button>`
  return `<nav class="hx-tabs">${tab('mine', 'fa-solid fa-key', 'My places', ready)}${tab('browse', 'fa-solid fa-magnifying-glass-location', 'For sale')}</nav>`
}

/** How many of this character's places have something waiting (takings). */
export function readyCount (actor, state = getState()) {
  return propsOf(actor, state).filter(p => p.take > 0).length
}

const nightOf = (state) => state.lastNight ?? state.history.length
const costLabel = (kind) => ({ rent: 'Rent', mortgage: 'Mortgage', tax: 'Property tax', upkeep: 'Running costs' })[kind] ?? 'Bill'

/* ------------------------------------------------------------------ For sale */

const FILTERS = [['all', 'All'], ['haven', 'Havens'], ['front', 'Fronts'], ['club', 'Clubs'], ['blood', 'Blood'], ['rent', 'To rent']]

function browseHtml (actor, state, ui) {
  const mine = new Set(propsOf(actor, state).map(p => p.listingId))
  const takenBy = new Map(state.props.map(p => [p.listingId, p]))
  const asked = new Set(state.requests.filter(r => r.actorId === actor.id).map(r => r.listingId))
  const cities = [...new Set(state.listings.filter(l => !l.hidden).map(l => l.city))]
  const city = cities.includes(ui.city) ? ui.city : (cities.includes('Las Vegas') ? 'Las Vegas' : cities[0] ?? 'Las Vegas')
  const f = ui.filter ?? 'all'
  const list = state.listings.filter(l => !l.hidden && l.city === city && (f === 'all' || (f === 'rent' ? l.rent > 0 : l.type === f)))
  const view = ui.view === 'map' ? 'map' : 'list'
  const top = `<div class="hx-browse-top">
      <div class="hx-filters">${FILTERS.map(([id, label]) => `<button class="hx-filter${f === id ? ' on' : ''}" data-hx="filter" data-f="${id}">${label}</button>`).join('')}</div>
      <div class="hx-browse-row">
        ${cities.length > 1 ? `<select class="hx-city" data-hx-field="city">${cities.map(c => `<option${c === city ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>` : `<span class="hx-city-name"><i class="fa-solid fa-location-dot"></i> ${esc(city)}</span>`}
        <div class="hx-toggle"><button class="${view === 'list' ? 'on' : ''}" data-hx="view" data-v="list"><i class="fa-solid fa-list"></i> List</button><button class="${view === 'map' ? 'on' : ''}" data-hx="view" data-v="map"><i class="fa-solid fa-map"></i> Map</button></div>
      </div>
    </div>`
  if (!list.length) return `${top}<div class="hx-empty"><i class="fa-solid fa-city"></i><strong>Nothing listed</strong><span>Check back. Something always comes up in this town.</span></div>`
  if (view === 'map') {
    const pins = list.map(l => ({ id: l.id, lat: l.lat, lng: l.lng, text: mine.has(l.id) ? 'Yours' : takenBy.has(l.id) ? 'Sold' : mapTagText(l), color: TYPES[l.type].color, dim: takenBy.has(l.id) && !mine.has(l.id), label: l.name }))
    const off = list.filter(l => !Number.isFinite(l.lat)).length
    return `${top}<div class="hx-mapwrap">${cityMapSvg({ city, pins })}<div class="hx-map-legend">${Object.values(TYPES).map(t => `<span><i style="background:${t.color}"></i>${t.label}</span>`).join('')}</div></div>
      ${off ? `<p class="hx-hint">${off} listing${off === 1 ? ' has' : 's have'} no spot on the map yet. See them in the list.</p>` : ''}`
  }
  const card = (l, i) => {
    const owned = mine.has(l.id)
    const taken = !owned && takenBy.has(l.id)
    const flag = owned ? '<span class="hx-flag hx-flag-own">Yours</span>' : taken ? '<span class="hx-flag hx-flag-sold">Sold</span>' : asked.has(l.id) ? '<span class="hx-flag hx-flag-sent">Offer sent</span>' : ''
    const ways = tenuresFor(l).map(t => TENURES[t].verb).join(' · ')
    return `<button class="hx-card${taken ? ' is-taken' : ''}" data-hx="listing" data-id="${esc(l.id)}" style="--i:${i}">
      ${heroHtml(l)}
      ${taken || owned ? '' : priceTag(l)}${flag}
      <div class="hx-card-body">
        <strong class="hx-card-name">${esc(l.name)}</strong>
        <span class="hx-card-area"><i class="fa-solid fa-location-dot"></i> ${esc(l.area || l.city)}${ways && !taken && !owned ? ` <span class="hx-ways">· ${esc(ways)}</span>` : ''}</span>
        <div class="hx-chips">${yieldChips(l)}</div>
      </div>
    </button>`
  }
  return `${top}<div class="hx-list">${list.map(card).join('')}</div>`
}

function mapButton (p) {
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !game.modules.get(MAP_ID)?.active) return ''
  return `<button class="hx-btn hx-btn-ghost" data-hx="map" data-lat="${p.lat}" data-lng="${p.lng}" data-label="${esc(p.name)}"><i class="fa-solid fa-map-location-dot"></i> Show on map</button>`
}

/** The deal box on a listing: how to hold it, what it's for, what it costs now and every month, and the button. */
function dealHtml (actor, l, ui, coteries) {
  const ways = tenuresFor(l)
  if (!ways.length) return '<div class="hx-note"><i class="fa-solid fa-lock"></i> Not on the market right now.</div>'
  const tenure = ways.includes(ui.tenure) ? ui.tenure : (ways.includes('own') ? 'own' : ways[0])
  const useOpts = l.type === 'haven' ? ['live', 'rentout'] : ['run', 'rentout']
  const picked = (ui.uses ?? defaultUses(l.type)).filter(u => useOpts.includes(u))
  const useList = picked.length ? picked : defaultUses(l.type)
  const deal = dealFor(actor, l, tenure, useList)
  const m = deal.money
  const seg = ways.length > 1 ? `<div class="hx-segs hx-segs-deal">${ways.map(t => `<button class="hx-seg${t === tenure ? ' on' : ''}" data-hx="tenure" data-t="${t}"><i class="${TENURES[t].icon}"></i> ${esc(TENURES[t].verb)}</button>`).join('')}</div>` : ''
  const uses = tenure === 'squat' ? '' : `<div class="hx-uses">${useOpts.map(u => `<label class="hx-use${useList.includes(u) ? ' on' : ''}"><input type="checkbox" data-hx-use="${u}" ${useList.includes(u) ? 'checked' : ''}><i class="${USES[u].icon}"></i> ${esc(USES[u].label)}</label>`).join('')}</div>`
  const rows = []
  if (deal.upfront) rows.push(['Up front', usd(deal.upfront), tenure === 'rent' ? 'First payment and a deposit' : tenure === 'mortgage' ? `20% down · ${usd(deal.loan)} borrowed` : 'Paid in full'])
  for (const c of deal.costs) rows.push([costLabel(c.kind), perText(c.amount, c.every), ''])
  if (!deal.costs.length && !deal.upfront) rows.push(['Cost', 'Nothing', 'Nobody sells it. You just take it.'])
  const box = `<div class="hx-terms">${rows.map(([k, v, note]) => `<div class="hx-term"><span>${esc(k)}${note ? `<small>${esc(note)}</small>` : ''}</span><strong>${esc(v)}</strong></div>`).join('')}
    ${deal.costs.length ? `<div class="hx-term hx-term-total"><span>Every month<small>Drawn from checking (Lifestyle)</small></span><strong>${usd(deal.monthly)}</strong></div>` : ''}</div>`
  const funds = m && tenure !== 'squat' ? `<div class="hx-balance${deal.check.ok ? '' : ' is-short'}"><span><i class="fa-solid fa-building-columns"></i> Checking + savings</span><strong>${usd(m.funds)}</strong></div>` : ''
  const forWho = coteries.length
    ? `<label class="hx-field"><span>Put it in the name of</span><select data-hx-field="owner"><option value="${esc(actor.id)}">${esc(actor.name)}</option>${coteries.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (coterie)</option>`).join('')}</select></label>`
    : ''
  let button
  if (!deal.check.ok) {
    button = `<div class="hx-note hx-note-warn"><i class="fa-solid fa-circle-exclamation"></i> ${esc(STATUS_TEXT[deal.check.reason] ?? 'You can\'t do this one.')}${deal.check.reason === 'short' && ways.includes('mortgage') ? ' Try a mortgage.' : ''}</div>`
  } else if (deal.check.needsRoll) {
    button = `<button class="hx-btn hx-btn-gold hx-btn-big" data-hx="ask" data-id="${esc(l.id)}" data-tenure="mortgage"><i class="fa-solid fa-dice-d10"></i> Apply for the mortgage</button>
      <p class="hx-hint">The lender wants a Finance roll: Finance + Resources, ${deal.check.pool} ${deal.check.pool === 1 ? 'die' : 'dice'} against Difficulty ${deal.check.difficulty}. Fail and they won't talk to you again until tomorrow night.</p>`
  } else {
    const label = tenure === 'squat' ? '<i class="fa-solid fa-flag"></i> Stake a claim' : tenure === 'rent' ? `<i class="fa-solid fa-file-signature"></i> Sign the lease · ${usd(deal.upfront)}` : tenure === 'mortgage' ? `<i class="fa-solid fa-file-signature"></i> Make the offer · ${usd(deal.upfront)} down` : `<i class="fa-solid fa-money-bill-wave"></i> Pay in full · ${usd(deal.upfront)}`
    button = `<button class="hx-btn hx-btn-gold hx-btn-big" data-hx="ask" data-id="${esc(l.id)}" data-tenure="${tenure}">${label}</button>`
  }
  return `${seg}${uses}${box}${funds}${forWho}
    ${deal.check.ok ? `<label class="hx-field"><span>A note with it (optional)</span><input type="text" data-hx-field="note" maxlength="200" placeholder="${tenure === 'squat' ? 'How you take it…' : 'Cash, fast close…'}"></label>` : ''}
    ${button}`
}

function listingHtml (actor, state, id, ui) {
  const l = state.listings.find(x => x.id === id)
  if (!l) return '<div class="hx-empty"><strong>That listing is gone.</strong></div>'
  const owned = state.props.find(p => p.listingId === l.id)
  const asked = state.requests.find(r => r.listingId === l.id && r.actorId === actor.id)
  const ups = upgradesFor(l.type)
  let action
  if (owned) {
    const mine = propsOf(actor, state).some(p => p.id === owned.id)
    action = mine
      ? `<button class="hx-btn hx-btn-gold" data-hx="prop" data-id="${esc(owned.id)}"><i class="fa-solid fa-key"></i> Open in My places</button>`
      : '<div class="hx-note"><i class="fa-solid fa-lock"></i> Off the market. Someone already holds it.</div>'
  } else if (asked) {
    action = `<div class="hx-note hx-note-sent"><i class="fa-solid fa-paper-plane"></i> ${asked.tenure === 'squat' || asked.kind === 'claim' ? 'Claim staked.' : asked.tenure === 'rent' ? 'Lease application sent.' : 'Offer sent.'} Waiting to hear back.</div>
      <button class="hx-btn hx-btn-ghost" data-hx="withdraw" data-id="${esc(asked.id)}">Take it back</button>`
  } else {
    action = dealHtml(actor, l, ui, coteriesOf(actor))
  }
  return `<div class="hx-detail">
    ${heroHtml(l, 'hx-hero-big')}
    <div class="hx-detail-body">
      <div class="hx-detail-top"><div><h2 class="hx-detail-name">${esc(l.name)}</h2><span class="hx-card-area"><i class="fa-solid fa-location-dot"></i> ${esc(l.area || l.city)}</span></div>${owned ? '' : priceTag(l)}</div>
      <div class="hx-chips">${yieldChips(l)}</div>
      ${l.blurb ? `<p class="hx-blurb">${esc(l.blurb)}</p>` : ''}
      ${l.comes.length ? `<div class="hx-label">Comes with</div>${comesChips(l)}` : ''}
      ${ups.length ? `<div class="hx-label">Can be upgraded with</div><div class="hx-mini-ups">${ups.map(u => `<span><i class="${u.icon}"></i> ${esc(u.label)}</span>`).join('')}</div>` : ''}
      <div class="hx-actions">${action}${mapButton(l)}</div>
    </div>
  </div>`
}

/* ------------------------------------------------------------------ My places */

/** A small bar chart of takings over the last nights for these owners. */
export function sparkline (history, ownerIds = null) {
  const nights = history.slice(0, 14).reverse().map(h => ownerIds ? ownerIds.reduce((n, id) => n + (Number(h.byOwner?.[id]) || 0), 0) : (Number(h.earned) || 0))
  if (nights.length < 2 || !nights.some(Boolean)) return ''
  const max = Math.max(...nights)
  return `<div class="hx-spark" title="Takings, last ${nights.length} nights">${nights.map(v => `<span style="height:${Math.max(4, Math.round((v / max) * 100))}%" title="${usd(v)}"></span>`).join('')}</div>`
}

function empireCard (actor, props, state) {
  const e = empire(props)
  const ids = [actor.id, ...coteriesOf(actor).map(c => c.id)]
  return `<section class="hx-empire">
    <div class="hx-empire-top"><span class="hx-empire-kicker">My empire</span><span class="hx-muted">${e.count} place${e.count === 1 ? '' : 's'}</span></div>
    <div class="hx-empire-value">${e.value ? shortUsd(e.value) : '—'}<small>${e.value ? 'equity' : 'nothing owned yet'}</small></div>
    ${sparkline(state.history, ids)}
    <div class="hx-empire-grid">
      <div><span>In safes</span><strong>${usd(e.safes)}</strong></div>
      <div><span>A night</span><strong>${usd(e.nightly)}</strong></div>
      <div><span>Bills a month</span><strong class="${e.monthlyOut > e.monthlyIn ? 'neg' : ''}">${usd(e.monthlyOut)}</strong></div>
      <div><span>Regulars</span><strong>${e.regulars}</strong></div>
    </div>
  </section>`
}

/** The panel that's different for each kind of place. */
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
  if (p.type === 'haven' || p.haven > 0) {
    const s = havenSecurity(p)
    return `<div class="hx-panel hx-secure${p.damaged ? ' is-damaged' : ''}"><div class="hx-panel-head"><i class="fa-solid fa-shield-halved"></i> ${esc(s.word)}</div>
      <div class="hx-secure-items">${s.items.map(i => `<span class="${i.on ? 'on' : ''}"><i class="fa-solid ${i.on ? 'fa-check' : 'fa-xmark'}"></i> ${esc(i.label)}</span>`).join('')}</div></div>`
  }
  return ''
}

const RECENT_TEXT = { sold: 'Sold', leaseEnded: 'Lease ended', evicted: 'Evicted', foreclosed: 'Foreclosed', lost: 'Gone' }

function mineHtml (actor, state) {
  const props = propsOf(actor, state)
  const out = state.requests.filter(r => r.actorId === actor.id)
  const ids = new Set([actor.id, ...coteriesOf(actor).map(c => c.id)])
  const recent = state.recent.filter(r => ids.has(r.ownerId) && Date.now() - r.at < 36 * 3600 * 1000)
  if (!props.length && !out.length && !recent.length) {
    return `<div class="hx-empty"><i class="fa-solid fa-key"></i><strong>You don't own anything yet</strong><span>Every vampire needs somewhere to sleep, and somewhere that pays. Look at what's for sale.</span><button class="hx-btn hx-btn-gold" data-hx="tab" data-tab="browse">Browse places</button></div>`
  }
  const kindred = isKindred(actor)
  const card = (p, i) => {
    const owner = game.actors.get(p.ownerId)
    const shared = owner && owner.id !== actor.id
    const cap = safeCap(p)
    const pct = cap ? Math.min(100, Math.round((p.take / cap) * 100)) : 0
    const status = p.closed ? `<span class="hx-status hx-status-closed">Closed ${p.closed}n</span>` : p.damaged ? '<span class="hx-status hx-status-closed">Tossed</span>' : '<span class="hx-status">Open</span>'
    return `<article class="hx-own" style="--i:${i}">
      <button class="hx-own-head" data-hx="prop" data-id="${esc(p.id)}">
        ${heroHtml(p, 'hx-hero-thumb')}
        <span class="hx-own-text"><strong>${esc(p.name)}</strong><span>${esc(TENURES[p.tenure].label)} · ${esc(p.uses.map(u => USES[u].short).join(', '))}${shared ? ` · ${esc(owner.name)}` : ''}</span></span>
        ${status}
      </button>
      ${cap ? `<div class="hx-safe">
        <div class="hx-safe-row"><span class="hx-safe-label">In the safe</span><strong class="hx-safe-amt">${usd(p.take)}</strong></div>
        <div class="hx-meter" title="${pct}% full"><span style="width:${pct}%"></span></div>
        <div class="hx-safe-row hx-safe-foot"><span>${usd(cashPerNight(p))} a night${pct >= 100 ? ' · <b class="hx-full">safe is full</b>' : ''}</span>
        <button class="hx-btn hx-btn-gold hx-btn-sm" data-hx="collect" data-id="${esc(p.id)}" ${p.take > 0 ? '' : 'disabled'}><i class="fa-solid fa-sack-dollar"></i> Collect</button></div>
      </div>` : ''}
      ${typePanel(p, actor, state)}
      ${regularsPerNight(p) && kindred ? `<div class="hx-herd"><span><i class="fa-solid fa-droplet"></i> ${p.vessels} of ${regularsPerNight(p)} ${p.type === 'blood' ? 'bags' : (regularsPerNight(p) === 1 ? 'regular' : 'regulars')} tonight</span>
        <button class="hx-btn hx-btn-blood hx-btn-sm" data-hx="feed" data-id="${esc(p.id)}" ${p.vessels > 0 ? '' : 'disabled'}><i class="fa-solid fa-droplet"></i> Feed</button></div>` : ''}
    </article>`
  }
  const stamp = (r) => `<article class="hx-own hx-gone"><div class="hx-own-head">${heroHtml(r, 'hx-hero-thumb')}<span class="hx-own-text"><strong>${esc(r.name)}</strong><span>${r.amount ? usd(r.amount) : ''}</span></span></div><span class="hx-stamp hx-stamp-${esc(r.how)}">${esc(RECENT_TEXT[r.how] ?? 'Gone')}</span></article>`
  const KIND = { buy: 'Offer on', claim: 'Claim on', sell: 'Letting go of', upgrade: '', repair: '', payoff: '' }
  return `${props.length ? empireCard(actor, props, state) : ''}
    ${props.map(card).join('')}
    ${recent.map(stamp).join('')}
    ${out.length ? `<div class="hx-label">Waiting to hear back</div>${out.map(r => `<div class="hx-req"><i class="fa-solid fa-paper-plane"></i><span>${esc(KIND[r.kind] ? `${KIND[r.kind]} ${r.name}` : r.name)}${r.tenure && r.kind === 'buy' ? ` <em class="hx-muted">(${esc(TENURES[r.tenure]?.verb ?? '')})</em>` : ''}</span><button class="hx-link" data-hx="withdraw" data-id="${esc(r.id)}">Take back</button></div>`).join('')}` : ''}`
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
  return `<div class="hx-detail">
    ${ui.picOpen ? `<div class="hx-pic-sheet">${pictureHtml(p)}<button type="button" class="hx-btn hx-btn-sm" data-hx="picDone">Done</button></div>` : heroHtml(p, 'hx-hero-big')}
    <div class="hx-detail-body">
      <div class="hx-detail-top"><div><h2 class="hx-detail-name">${esc(p.name)}</h2><span class="hx-card-area"><i class="fa-solid fa-location-dot"></i> ${esc(p.area || p.city)}</span></div>${p.closed ? `<span class="hx-status hx-status-closed">Closed ${p.closed} night${p.closed === 1 ? '' : 's'}</span>` : ''}
        ${ui.picOpen ? '' : `<button class="hx-icon-btn hx-pic-open" data-hx="picOpen" title="${p.img ? 'Change the picture' : 'Add a picture'}" aria-label="Picture"><i class="fa-solid fa-camera"></i></button>`}</div>
      <div class="hx-tenure"><i class="${TENURES[p.tenure].icon}"></i> ${esc(TENURES[p.tenure].label)}${p.how === 'imported' ? ' · from your sheet' : ''}</div>
      <div class="hx-summary hx-summary-tight">
        ${cap ? stat('In the safe', usd(p.take)) : ''}
        ${cap ? stat('A night', usd(cashPerNight(p))) : ''}
        ${p.haven ? stat('Haven', `${'●'.repeat(effectiveHaven(p))}${p.damaged ? '<s>●</s>' : ''}`) : ''}
        ${regularsPerNight(p) ? stat(p.type === 'blood' ? 'Bags' : 'Regulars', `${p.vessels}/${regularsPerNight(p)}`) : ''}
      </div>
      <div class="hx-actions hx-actions-row">
        ${cap ? `<button class="hx-btn hx-btn-gold" data-hx="collect" data-id="${esc(p.id)}" ${p.take > 0 ? '' : 'disabled'}><i class="fa-solid fa-sack-dollar"></i> Collect</button>` : ''}
        ${regularsPerNight(p) && isKindred(actor) ? `<button class="hx-btn hx-btn-blood" data-hx="feed" data-id="${esc(p.id)}" ${p.vessels > 0 ? '' : 'disabled'}><i class="fa-solid fa-droplet"></i> Feed</button>` : ''}
      </div>
      ${typePanel(p, actor, state, { full: true })}
      ${p.damaged ? `<div class="hx-note hx-note-warn"><i class="fa-solid fa-house-crack"></i> Tossed in a raid. Haven is down a dot until it's fixed.
        ${asked.some(r => r.kind === 'repair') ? '<b>Repairs asked for.</b>' : `<button class="hx-btn hx-btn-sm" data-hx="repair" data-id="${esc(p.id)}">Fix it up · ${shortUsd(repairCost(p))}</button>`}</div>` : ''}
      ${bankIt}
      ${isHavenPlace(p) ? (ui.havenEdit ? `<section class="hx-haven"><div class="hx-haven-head"><span><i class="fa-solid fa-house-chimney-window"></i> The haven</span></div>${havenEditHtml(p)}
        <div class="hx-st-row hx-st-btns"><button class="hx-btn" data-hx="havenCancel">Cancel</button><button class="hx-btn hx-btn-gold" data-hx="havenSave" data-id="${esc(p.id)}"><i class="fa-solid fa-floppy-disk"></i> Save</button></div></section>` : havenViewHtml(p, { canEdit: true })) : ''}
      ${p.blurb ? `<p class="hx-blurb">${esc(p.blurb)}</p>` : ''}
      ${p.note ? `<p class="hx-blurb hx-st-note"><i class="fa-solid fa-feather"></i> ${esc(p.note)}</p>` : ''}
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
    el.innerHTML = `<div class="hx">${header('Holdings')}<div class="hx-empty"><i class="fa-solid fa-user-slash"></i><strong>No character</strong><span>Holdings needs a character on this phone.</span></div></div>`
    return
  }
  const state = getState()
  const screen = ui.screen ?? 'mine'
  let body
  let head
  if (screen === 'listing') { body = listingHtml(actor, state, ui.id, ui); head = header('', { back: true }) } else if (screen === 'prop') { body = propHtml(actor, state, ui.id, ui); head = header('', { back: true }) } else if (screen === 'mine') { body = mineHtml(actor, state); head = header('My places', { sub: actor.name }) } else { body = browseHtml(actor, state, ui); head = header('Holdings', { sub: `Listings by ${realtorName()}` }) }
  const keys = screen === 'mine' ? newKeys(propsOf(actor, state)) : null
  const scroller = el.querySelector('.hx-body')
  const keepScroll = scroller && el.dataset.hxScreen === `${screen}:${ui.id ?? ''}` ? scroller.scrollTop : 0
  el.innerHTML = `<div class="hx hx-screen-${screen}">${head}<div class="hx-body">${body}</div>${screen === 'browse' || screen === 'mine' ? tabbar(screen, readyCount(actor, state)) : ''}${keys ? keysOverlay(keys) : ''}</div>`
  el.dataset.hxScreen = `${screen}:${ui.id ?? ''}`
  if (keepScroll) el.querySelector('.hx-body').scrollTop = keepScroll
  wire(el, actor, ui, ctx)
}

function wire (el, actor, ui, ctx) {
  const root = el.querySelector('.hx')
  const go = (patch) => { Object.assign(ui, patch); ctx.rerender() }
  root.querySelector('[data-hx-field="city"]')?.addEventListener('change', (ev) => go({ city: ev.target.value }))
  bindHavenForm(root)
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
    if (pin) go({ screen: 'listing', id: pin.dataset.pin, back: 'browse', tenure: null, uses: null })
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
      case 'filter': return go({ filter: b.dataset.f })
      case 'view': return go({ view: b.dataset.v })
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
