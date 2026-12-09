/**
 * Dead Drop: the quick job, three short steps on a ~270 px phone.
 *   1 Who and what   the SPC (short list, search, folded copies), their saved usuals, the kind of job
 *   2 Where          tap the map, search, a place a player holds (Holdings), or a Vegas spot
 *   3 Pay and send   pay, boon, crew, who gets it (with trust and who's cold), the open board, follow-ups
 * The Forge writes the title, text and steps on Send when the job still has the stock wording.
 * "More" opens the full form with everything filled in.
 */

import {
  JOB_TYPES, VEGAS_SPOTS, BOON_LEVELS, TRUST_TIERS, HOLDING_KINDS, CHAIN_WHEN, draftFromType, fillPlace, defaultHeat,
  normalizeJob, money, parseCash, giverKey, trustWith, coldEntry, draftFromTemplate, templateFromJob
} from './rules.js'
import { getJobs, getJob, getTemplates, getCold, request, appName, actorName, playerCharacters, faceOf, nowCtx } from './store.js'
import { esc, mugshot } from './player-view.js'
import { pickerHtml, bindPicker } from './picker.js'
import { heldPlaces, ownersOfPlace, searchPlaces, whatsHere, mapStyle, VEGAS_CENTER } from './places.js'
import { forgeReady, draftJob } from './forge-link.js'

const PAY_STEPS = [0, 500, 2000, 5000, 15000, 40000]
const RISK_WORDS = ['', 'easy', 'some risk', 'dangerous', 'deadly', 'suicide']

/** A fresh quick-job state. opts: { draft, step, chainFrom } */
export function quickState ({ draft = null, step = 1, chainFrom = null } = {}) {
  const d = draft ?? draftFromType('pickup', { now: Date.now() })
  if (chainFrom) {
    const parent = getJob(chainFrom)
    if (parent) Object.assign(d, { chainFrom, chainWhen: 'done', giverActorId: parent.giverActorId, giverName: parent.giverName, giverImg: parent.giverImg, offeredTo: [] })
  }
  return { step, draft: d, giverQ: '', giverAll: false, results: [], placeQ: '', ai: forgeReady(), keep: false, busy: false, picked: !!(draft || chainFrom) }
}

const stock = (d) => {
  const t = JOB_TYPES[d.type] ?? JOB_TYPES.custom
  return d.title === t.title && (!d.pitch || d.pitch === fillPlace(t.pitch, d.place))
}

/** Swap the job type, keeping anything the Storyteller wrote themselves. */
function setType (d, type) {
  const old = JOB_TYPES[d.type] ?? JOB_TYPES.custom
  const fresh = draftFromType(type, { place: d.place })
  if (!d.title || d.title === old.title) d.title = fresh.title
  if (!d.pitch || d.pitch === fillPlace(old.pitch, d.place)) d.pitch = fresh.pitch
  if (!d.steps.length || d.steps.map(s => s.text).join('\n') === old.steps.map(s => fillPlace(s, d.place)).join('\n')) d.steps = fresh.steps
  if (d.risk === old.risk) { d.risk = fresh.risk; d.heat = defaultHeat(fresh.risk) }
  if (!d.pay.cash || d.pay.cash === draftFromType(d.type).pay.cash) d.pay = { ...d.pay, cash: fresh.pay.cash, boon: d.pay.boon || fresh.pay.boon }
  d.type = fresh.type
}

/** Move to a new place, rewriting stock text that named the old one. */
function setPlace (d, place, holding = null) {
  const before = d.place
  d.place = place
  d.holding = holding
  const swap = (text) => {
    let t = String(text ?? '')
    if (before?.label && place?.label) t = t.replaceAll(before.label, place.label)
    if (!before && place) t = fillPlace(t.replaceAll('the usual spot', '{place}'), place)
    return t
  }
  d.pitch = swap(d.pitch)
  d.steps = d.steps.map(s => ({ ...s, text: swap(s.text) }))
  if (holding && d.offeredTo.length === 0) d.offeredTo = ownersOfPlace(holding.ownerId).filter(id => playerCharacters().some(a => a.id === id))
}

function dots (step) {
  return `<span class="hj-dots">${[1, 2, 3].map(n => `<i class="${n === step ? 'on' : n < step ? 'done' : ''}"></i>`).join('')}</span>`
}

// ------------------------------------------------------------------ step 1

function stepWho (q) {
  const d = q.draft
  const tpls = d.giverActorId ? getTemplates().filter(t => t.giverActorId === d.giverActorId) : []
  const who = q.picked
    ? `<div class="hj-picked">
        ${mugshot({ giverName: d.giverName, giverActorId: d.giverActorId, giverImg: d.giverImg })}
        <span class="hj-picked-main">${d.giverActorId ? `<b>${esc(d.giverName)}</b>` : `<input class="hj-giver-name" placeholder="Who is texting?" value="${esc(d.giverName === 'Unknown number' ? '' : d.giverName)}" maxlength="60">`}<small>${d.giverActorId ? 'texts the job' : 'a number nobody saved'}</small></span>
        ${d.chainFrom ? '' : '<button type="button" class="hj-link" data-q="regiver">Change</button>'}
      </div>`
    : pickerHtml(q)
  const usual = tpls.length
    ? `<div class="hj-label">${esc(d.giverName.split(' ')[0])}'s usual</div><div class="hj-tpls">${tpls.map(t => `<span class="hj-tpl"><button type="button" data-tpl="${esc(t.id)}"><i class="${JOB_TYPES[t.type]?.icon ?? 'fa-solid fa-briefcase'}"></i> ${esc(t.name)}<small>${esc(t.place?.label ?? 'no place')} · ${esc(money(t.pay.cash))}</small></button><button type="button" class="hj-tpl-x" data-tpl-del="${esc(t.id)}" aria-label="Forget this usual" title="Forget this usual"><i class="fa-solid fa-xmark"></i></button></span>`).join('')}</div>`
    : ''
  const types = `<div class="hj-label">What</div><div class="hj-types is-quick">${Object.entries(JOB_TYPES).map(([id, t]) => `<button type="button" class="hj-type${d.type === id ? ' on' : ''}" data-type="${id}"><i class="${t.icon}"></i><span>${esc(t.label)}</span></button>`).join('')}</div>`
  return `<div class="hj-label">From</div>${who}${q.picked ? usual + types : ''}`
}

// ------------------------------------------------------------------ step 2

function stepWhere (q) {
  const d = q.draft
  const held = heldPlaces()
  const heldRows = held.length
    ? `<div class="hj-label">Places they hold</div><div class="hj-held">${held.map(p => `<button type="button" class="hj-held-row${d.holding?.propId === p.propId ? ' on' : ''}" data-prop="${esc(p.propId)}"><i class="fa-solid ${p.type === 'haven' ? 'fa-house-chimney' : p.type === 'club' ? 'fa-martini-glass-citrus' : p.type === 'blood' ? 'fa-droplet' : 'fa-store'}"></i><span><b>${esc(p.label)}</b><small>${esc(p.ownerName || 'Someone')}</small></span></button>`).join('')}</div>`
    : ''
  const holdKinds = d.holding
    ? `<div class="hj-chips">${Object.entries(HOLDING_KINDS).map(([k, h]) => `<button type="button" class="hj-chip-btn${d.holding.kind === k ? ' on' : ''}" data-hkind="${k}" title="${esc(h.hint)}">${esc(h.label)}</button>`).join('')}</div><p class="hj-hint">${esc(HOLDING_KINDS[d.holding.kind].hint)}.</p>`
    : ''
  return `<div class="hj-map-wrap"><div class="hj-map" data-qmap></div><div class="hj-map-hint">Tap the map to drop the spot</div></div>
    <div class="hj-where-now">${d.place ? `<i class="fa-solid fa-location-dot"></i><input class="hj-place-label" value="${esc(d.place.label)}" maxlength="120"><button type="button" class="hj-icon-btn is-s" data-q="noplace" aria-label="No place" title="No place"><i class="fa-solid fa-xmark"></i></button>` : '<span class="hj-muted">No place yet</span>'}</div>
    ${holdKinds}
    <div class="hj-two is-search"><input class="hj-place-q" placeholder="Search Las Vegas" value="${esc(q.placeQ)}"><button type="button" class="hj-btn is-ghost" data-q="search" aria-label="Search"><i class="fa-solid fa-magnifying-glass"></i></button></div>
    ${q.results.length ? `<ul class="hj-search-results">${q.results.map((r, i) => `<li><button type="button" data-result="${i}">${esc(r.label)}${r.area ? ` <small class="hj-muted">${esc(r.area)}</small>` : ''}</button></li>`).join('')}</ul>` : ''}
    ${heldRows}
    <div class="hj-label">Around town</div>
    <div class="hj-chips is-wrap">${VEGAS_SPOTS.map(s => `<button type="button" class="hj-chip-btn${d.place?.label === s.label ? ' on' : ''}" data-spot="${s.id}">${esc(s.label)}</button>`).join('')}</div>`
}

// ------------------------------------------------------------------ step 3

function stepPay (q) {
  const d = q.draft
  const jobs = getJobs()
  const cold = getCold()
  const key = giverKey(d)
  const ctx = nowCtx()
  const pcs = playerCharacters()
  const custom = !PAY_STEPS.includes(d.pay.cash)
  const pcRows = pcs.map(a => {
    const tier = trustWith(jobs, a.id, key)
    const c = coldEntry(cold, key, a.id, ctx)
    const on = d.offeredTo.includes(a.id)
    return `<button type="button" class="hj-pc-chip${on ? ' on' : ''}${c ? ' is-cold' : ''}" data-pc="${esc(a.id)}">
      ${mugshot({ giverName: a.name, giverActorId: a.id }, 'is-s')}
      <span><b>${esc(a.name.split(' ')[0])}</b><small>${c ? `<i class="fa-solid fa-snowflake"></i> cold${c.until ? ` till night ${c.until}` : ''}` : esc(tier.label)}</small></span>
      ${c ? `<i class="fa-solid fa-fire hj-warm" data-warm="${esc(a.id)}" title="${esc(d.giverName)} forgives early"></i>` : ''}
    </button>`
  }).join('')
  const parent = d.chainFrom ? getJob(d.chainFrom) : null
  const chain = parent
    ? `<div class="hj-label">Follow-up of</div><div class="hj-chainbox"><i class="fa-solid fa-link"></i> ${esc(parent.title)}<div class="hj-chips">${CHAIN_WHEN.map(w => `<button type="button" class="hj-chip-btn${d.chainWhen === w ? ' on' : ''}" data-when="${w}">${{ done: 'If it\'s done', failed: 'If it\'s blown', any: 'Either way' }[w]}</button>`).join('')}</div><p class="hj-hint">It goes out on its own when that job settles${d.offeredTo.length ? '' : ', to whoever showed up'}.</p></div>`
    : ''
  return `<div class="hj-qsum">${mugshot({ giverName: d.giverName, giverActorId: d.giverActorId, giverImg: d.giverImg }, 'is-s')}<span><b>${esc(d.title)}</b><small><i class="${JOB_TYPES[d.type]?.icon}"></i> ${esc(d.place?.label ?? 'no place')}</small></span></div>
    <div class="hj-label">Pays</div>
    <div class="hj-chips is-wrap">${PAY_STEPS.map(n => `<button type="button" class="hj-chip-btn${d.pay.cash === n ? ' on' : ''}" data-cash="${n}">${n ? money(n).replace(',000', 'k') : 'Nothing'}</button>`).join('')}<input class="hj-cash${custom ? ' on' : ''}" value="${custom ? esc(money(d.pay.cash)) : ''}" placeholder="$ other" inputmode="numeric"></div>
    <div class="hj-chips is-wrap">${BOON_LEVELS.map(b => `<button type="button" class="hj-chip-btn${d.pay.boon === b ? ' on' : ''}" data-boon="${b}">${b ? `${b} boon` : 'No boon'}</button>`).join('')}</div>
    <div class="hj-row2">
      <div class="hj-field">Crew<div class="hj-stepper"><button type="button" data-crew="-1" aria-label="Fewer">−</button><b>${d.crewMax === 1 ? 'Solo' : `Up to ${d.crewMax}`}</b><button type="button" data-crew="1" aria-label="More">+</button></div></div>
      <div class="hj-field">Risk <small class="hj-muted">${RISK_WORDS[d.risk]}</small><div class="hj-risk-pick">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-risk="${n}" class="${n <= d.risk ? 'on' : ''}" aria-label="Risk ${n}"><i class="fa-solid fa-droplet"></i></button>`).join('')}</div></div>
    </div>
    ${d.crewMax > 1 && d.pay.cash ? `<div class="hj-chips">${['each', 'split'].map(s => `<button type="button" class="hj-chip-btn${d.pay.split === s ? ' on' : ''}" data-split="${s}">${s === 'each' ? 'Each gets it' : 'Split it'}</button>`).join('')}</div>` : ''}
    <div class="hj-label">Send it to</div>
    <div class="hj-pc-grid">${pcRows || '<p class="hj-muted">No player characters yet.</p>'}</div>
    <button type="button" class="hj-toggle-row${d.open ? ' on' : ''}" data-q="board"><i class="fa-solid ${d.open ? 'fa-toggle-on' : 'fa-toggle-off'}"></i><span><b>Open board</b><small>Anyone can find it and take it</small></span></button>
    ${d.open ? `<div class="hj-chips is-wrap">${TRUST_TIERS.map(t => `<button type="button" class="hj-chip-btn${d.minTrust === t.id ? ' on' : ''}" data-mintrust="${t.id}">${t.id ? `${esc(t.label)}+` : 'Anyone'}</button>`).join('')}</div>` : ''}
    ${chain}
    ${q.ai ? `<button type="button" class="hj-toggle-row${q.aiOn !== false && stock(d) ? ' on' : ''}" data-q="ai"${stock(d) ? '' : ' disabled'}><i class="fa-solid fa-wand-magic-sparkles"></i><span><b>Let the Forge write it</b><small>${stock(d) ? 'Title, text, details and steps, in their voice' : 'You have your own words in; they stay'}</small></span></button>` : ''}
    ${d.giverActorId ? `<label class="hj-check"><input type="checkbox" data-q="keep"${q.keep ? ' checked' : ''}> Save as ${esc(d.giverName.split(' ')[0])}'s usual</label>` : ''}`
}

// ------------------------------------------------------------------ the screen

export function quickScreen (state) {
  const q = state.q
  const step = q.step
  const titles = { 1: 'Who and what', 2: 'Where', 3: 'Pay and send' }
  const body = step === 1 ? stepWho(q) : step === 2 ? stepWhere(q) : stepPay(q)
  const canNext = step !== 1 || q.picked
  const foot = step < 3
    ? `<div class="hj-qfoot"><button type="button" class="hj-btn is-ghost" data-q="more">More</button><button type="button" class="hj-btn is-go" data-q="next"${canNext ? '' : ' disabled'}>Next <i class="fa-solid fa-chevron-right"></i></button></div>`
    : `<div class="hj-qfoot is-send"><button type="button" class="hj-btn is-go" data-q="send"${q.busy ? ' disabled' : ''}><i class="fa-solid fa-paper-plane"></i> ${q.busy ? (q.writing ? 'Writing…' : 'Sending…') : q.draft.chainFrom ? 'Save follow-up' : 'Send'}</button><div class="hj-actions is-row"><button type="button" class="hj-btn is-ghost" data-q="draft"${q.busy ? ' disabled' : ''}>Save draft</button><button type="button" class="hj-btn is-ghost" data-q="more">More</button></div></div>`
  return `<header class="hj-head"><button class="hj-icon-btn" data-q="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button><span class="hj-title is-small">${titles[step]}</span>${dots(step)}</header>
    <div class="hj-body hj-quick is-step${step}">${body}</div>${foot}`
}

/** Builds the map in step 2 (MapLibre from Maps). */
async function mountMap (root, q, ctx) {
  const el = root.querySelector('[data-qmap]')
  const ml = window.maplibregl
  if (!el || !ml) { root.querySelector('.hj-map-wrap')?.remove(); return }
  const d = q.draft
  const center = d.place && Number.isFinite(d.place.lat) ? { lat: d.place.lat, lng: d.place.lng } : VEGAS_CENTER
  let map
  try {
    map = new ml.Map({ container: el, style: await mapStyle(), center: [center.lng, center.lat], zoom: d.place ? 14 : 11, attributionControl: false, dragRotate: false, pitchWithRotate: false })
  } catch (err) {
    console.warn('Dead Drop | map failed', err)
    root.querySelector('.hj-map-wrap')?.remove()
    return
  }
  const pin = document.createElement('div')
  pin.className = 'hj-map-pin'
  pin.innerHTML = '<i class="fa-solid fa-location-dot"></i>'
  const marker = new ml.Marker({ element: pin, anchor: 'bottom' })
  if (d.place && Number.isFinite(d.place.lat)) marker.setLngLat([d.place.lng, d.place.lat]).addTo(map)
  map.on('click', async (e) => {
    const { lat, lng } = e.lngLat
    marker.setLngLat([lng, lat]).addTo(map)
    const label = root.querySelector('.hj-place-label')
    if (label) label.value = 'Looking…'
    const here = await whatsHere(lat, lng)
    setPlace(d, { label: here.label, area: here.area, lat, lng })
    ctx.keepMap = { center: [lng, lat], zoom: map.getZoom() }
    ctx.rerender()
  })
  if (ctx.keepMap) map.jumpTo({ center: ctx.keepMap.center, zoom: ctx.keepMap.zoom })
}

/** Wires the quick job. go(patch) moves the Dispatch to another screen. */
export function bindQuick (root, state, ctx, go) {
  const q = state.q
  const d = q.draft
  const on = (sel, fn, type = 'click') => root.querySelectorAll(sel).forEach(n => n.addEventListener(type, fn))
  const redraw = () => ctx.rerender()
  const readNameAndLabel = () => {
    const nameEl = root.querySelector('.hj-giver-name')
    if (nameEl) d.giverName = nameEl.value.trim() || 'Unknown number'
    const labelEl = root.querySelector('.hj-place-label')
    if (labelEl && d.place && labelEl.value.trim() && labelEl.value !== 'Looking…') {
      const old = d.place.label
      const nu = labelEl.value.trim()
      if (nu !== old) { d.pitch = d.pitch.replaceAll(old, nu); d.steps = d.steps.map(s => ({ ...s, text: s.text.replaceAll(old, nu) })); d.place = { ...d.place, label: nu } }
    }
    const cashEl = root.querySelector('.hj-cash')
    if (cashEl && cashEl.value.trim()) { const n = parseCash(cashEl.value); if (Number.isFinite(n)) d.pay = { ...d.pay, cash: n } }
  }

  on('[data-q="back"]', () => {
    readNameAndLabel()
    if (q.step > 1) { q.step--; return redraw() }
    go({ screen: d.chainFrom ? 'job' : 'list', jobId: d.chainFrom ?? state.jobId, q: null })
  })
  on('[data-q="next"]', () => { readNameAndLabel(); q.step = Math.min(3, q.step + 1); ctx.keepMap = null; redraw() })
  on('[data-q="more"]', () => { readNameAndLabel(); go({ screen: 'edit', draft: structuredClone(d), results: [], aiNote: '', q: null }) })

  // step 1
  bindPicker(root, q, {
    rerender: redraw,
    onPick: ({ actorId, name }) => {
      d.giverActorId = actorId
      d.giverName = actorId ? name : 'Unknown number'
      d.giverImg = actorId ? faceOf(actorId) : null
      q.picked = true
      redraw()
    }
  })
  on('[data-q="regiver"]', () => { q.picked = false; q.giverQ = ''; redraw() })
  on('[data-type]', (e) => { readNameAndLabel(); setType(d, e.currentTarget.dataset.type); redraw() })
  on('[data-tpl]', (e) => {
    const t = getTemplates().find(x => x.id === e.currentTarget.dataset.tpl)
    if (!t) return
    const next = draftFromTemplate(t, { now: Date.now() })
    next.chainFrom = d.chainFrom
    next.chainWhen = d.chainWhen
    q.draft = next
    q.step = 3
    redraw()
  })
  on('[data-tpl-del]', async (e) => {
    e.stopPropagation()
    await request('removeTemplate', { id: e.currentTarget.dataset.tplDel })
    redraw()
  })

  // step 2
  if (q.step === 2) mountMap(root, q, ctx)
  on('[data-spot]', (e) => {
    readNameAndLabel()
    const s = VEGAS_SPOTS.find(x => x.id === e.currentTarget.dataset.spot)
    if (s) { setPlace(d, { label: s.label, area: s.area, lat: s.lat, lng: s.lng }); ctx.keepMap = null }
    redraw()
  })
  on('[data-prop]', (e) => {
    readNameAndLabel()
    const p = heldPlaces().find(x => x.propId === e.currentTarget.dataset.prop)
    if (!p) return
    if (d.holding?.propId === p.propId) { d.holding = null; return redraw() }
    setPlace(d, { label: p.label, area: p.area, lat: p.lat, lng: p.lng }, { propId: p.propId, label: p.label, kind: d.type === 'protect' ? 'protect' : 'deliver', ownerId: p.ownerId })
    ctx.keepMap = null
    redraw()
  })
  on('[data-hkind]', (e) => { if (d.holding) { d.holding = { ...d.holding, kind: e.currentTarget.dataset.hkind }; if (d.holding.kind === 'protect' && d.type !== 'protect') setType(d, 'protect') } redraw() })
  on('[data-q="noplace"]', () => { d.place = null; d.holding = null; redraw() })
  const doSearch = async () => {
    readNameAndLabel()
    q.placeQ = root.querySelector('.hj-place-q')?.value ?? ''
    if (!q.placeQ.trim()) return
    try { q.results = await searchPlaces(q.placeQ) } catch { q.results = []; ui.notifications.warn('The map search is not answering.') }
    if (!q.results.length) ui.notifications.info('Nothing found in Las Vegas for that.')
    redraw()
  }
  on('[data-q="search"]', doSearch)
  root.querySelector('.hj-place-q')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doSearch() } })
  on('[data-result]', (e) => {
    const r = q.results[Number(e.currentTarget.dataset.result)]
    if (r) { setPlace(d, r); q.results = []; ctx.keepMap = null }
    redraw()
  })

  // step 3
  on('[data-cash]', (e) => { d.pay = { ...d.pay, cash: Number(e.currentTarget.dataset.cash) }; redraw() })
  on('.hj-cash', (e) => { const n = parseCash(e.target.value); if (Number.isFinite(n)) { d.pay = { ...d.pay, cash: n }; redraw() } }, 'change')
  on('[data-boon]', (e) => { d.pay = { ...d.pay, boon: e.currentTarget.dataset.boon }; redraw() })
  on('[data-split]', (e) => { d.pay = { ...d.pay, split: e.currentTarget.dataset.split }; redraw() })
  on('[data-crew]', (e) => { readNameAndLabel(); d.crewMax = Math.max(1, Math.min(6, d.crewMax + Number(e.currentTarget.dataset.crew))); redraw() })
  on('[data-risk]', (e) => { readNameAndLabel(); d.risk = Number(e.currentTarget.dataset.risk); d.heat = defaultHeat(d.risk); redraw() })
  on('[data-pc]', (e) => {
    if (e.target.closest('[data-warm]')) return
    readNameAndLabel()
    const id = e.currentTarget.dataset.pc
    d.offeredTo = d.offeredTo.includes(id) ? d.offeredTo.filter(x => x !== id) : [...d.offeredTo, id]
    redraw()
  })
  on('[data-warm]', async (e) => {
    e.stopPropagation()
    await request('warm', { giver: giverKey(d), actorId: e.currentTarget.dataset.warm })
    ui.notifications.info(`${d.giverName} forgives ${actorName(e.currentTarget.dataset.warm).split(' ')[0]}.`)
    redraw()
  })
  on('[data-q="board"]', () => { readNameAndLabel(); d.open = !d.open; redraw() })
  on('[data-mintrust]', (e) => { d.minTrust = Number(e.currentTarget.dataset.mintrust); redraw() })
  on('[data-when]', (e) => { d.chainWhen = e.currentTarget.dataset.when; redraw() })
  on('[data-q="ai"]', () => { q.aiOn = q.aiOn === false; redraw() })
  on('[data-q="keep"]', (e) => { q.keep = e.currentTarget.checked }, 'change')

  const finish = async (send) => {
    readNameAndLabel()
    d.suggested = false
    if (send && !d.chainFrom && !d.offeredTo.length && !d.open) return ui.notifications.warn('Pick someone to send it to, or put it on the open board.')
    q.busy = true
    try {
      if (q.ai && q.aiOn !== false && stock(d)) {
        q.writing = true
        redraw()
        try {
          const jobs = getJobs()
          const tiers = d.offeredTo.map(id => trustWith(jobs, id, giverKey(d)).label)
          Object.assign(d, await draftJob(d, '', { trust: tiers.length ? [...new Set(tiers)].join(' / ') : '' }))
        } catch (err) { ui.notifications.warn(`The Forge couldn't write it (${err.message}). Sending the stock text.`) }
        q.writing = false
      }
      redraw()
      const saved = await request('save', { job: normalizeJob(d) })
      if (saved?.status !== 'ok') { ui.notifications.warn(`${appName()}: that didn't save.`); return }
      if (q.keep && d.giverActorId) await request('saveTemplate', { template: templateFromJob(saved.job, { id: '' }) })
      if (send && saved.job.status === 'draft') {
        const sent = await request('offer', { jobId: saved.job.id })
        if (sent?.status === 'ok') ui.notifications.info(sent.sent ? `Sent to ${sent.sent} character${sent.sent === 1 ? '' : 's'}${saved.job.open ? ' and the open board' : ''}.` : saved.job.open ? 'On the open board.' : 'Sent.')
      } else if (saved.job.status === 'waiting') ui.notifications.info('Saved. It goes out when the first job settles.')
      go({ screen: 'job', jobId: saved.job.id, q: null })
    } finally { q.busy = false; q.writing = false }
  }
  on('[data-q="send"]', () => finish(true))
  on('[data-q="draft"]', () => finish(false))
}
