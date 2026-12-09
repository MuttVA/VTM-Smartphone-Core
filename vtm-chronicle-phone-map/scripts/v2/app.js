/**
 * Nocturne Maps 2.0: the phone screen.
 *
 * One flow, like the real thing: search (or tap the map) -> the place's card peeks up from the
 * bottom with its travel time -> drag it up for details -> Directions -> Save.
 *
 * The map fills the screen. Over it: the search bar with one row of category chips, two small
 * buttons (Layers, My location), and a bottom sheet with three sizes (peek, half, full).
 * No tab bar: saved places and people show in the search panel. GM tools live behind the crown.
 *
 * Rendering: MapLibre GL (lib/maplibre), vector tiles from OpenFreeMap (map-styles.js).
 * Data: Geoapify when the GM has set a key, the free services otherwise (geo2.js).
 * Stores, permissions and people come from map.js through the host object (setHost).
 */

import * as G from './geo2.js'
import { CHIPS, mergeResults, categoryOfMapFeature, placesFromTiles } from './search-rules.js'
import { styleFor, DARK_LOOKS } from './map-styles.js'
import { haversine, formatDuration, formatDistance, isNight } from '../travel-rules.js'
import { hoursText, websiteOf, phoneOf } from '../place-rules.js'
import * as Dir from './directions.js'
import { isOnRoad, progress, splitPath } from './trip-rules.js'
import { stacksOf, namesText, meters } from './people-rules.js'
import * as Photos from './photos.js'
import { shade, inkOn } from './photo-rules.js'

let H = null
export function setHost (host) { H = host; Dir.setHost(host); Photos.setup(host, api) }
/** The host map.js made (for tests and the preview page). */
export function host () { return H }

const instances = new Map()
const RECENT_MAX = 8
const esc = s => H.esc(s)
const ml = () => window.maplibregl

// ------------------------------------------------------------------ dom helpers

function el (tag, cls = '', html = '') {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html) e.innerHTML = html
  if (SIDEWAYS.has(cls)) scrollableByMouse(e)
  return e
}
function button (cls, html, onClick, title = '') {
  const b = el('button', cls, html)
  b.type = 'button'
  if (title) { b.title = title; b.setAttribute('aria-label', title) }
  if (onClick) b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); onClick(ev) })
  return b
}
export const ui = { el, button }

const LOGO = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="n2-logo-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e5294f"/><stop offset="1" stop-color="#6a1b9a"/></linearGradient></defs><path fill="url(#n2-logo-g)" d="M12 1.6c-4.3 0-7.8 3.4-7.8 7.7 0 5.6 6.7 12.2 7.2 12.7.3.3.9.3 1.2 0 .5-.5 7.2-7.1 7.2-12.7 0-4.3-3.5-7.7-7.8-7.7z"/><path fill="#fff" d="M13.6 5.3a4.3 4.3 0 1 0 2.5 7.2 3.4 3.4 0 1 1-2.5-7.2z"/></svg>'

function reducedMotion () {
  return document.body.classList.contains('vtmc-reduce-motion') || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
}

// ------------------------------------------------------------------ settings

function setting (key, fallback) {
  try { return game.settings.get(H.MODULE_ID, key) ?? fallback } catch { return fallback }
}
function prefs () { return { look: 'auto', buildings3d: true, people: true, saved: true, kindred: true, ...setting('prefs2', {}) } }
async function setPref (key, value) {
  const p = { ...prefs(), [key]: value }
  try { await game.settings.set(H.MODULE_ID, 'prefs2', p) } catch { /* not registered in tests */ }
  return p
}

function chronicleNow () {
  try { return game.modules.get('vtm-chronicle-phone-calendar')?.api?.getCurrentDate?.() ?? null } catch { return null }
}

/** 'auto' follows the chronicle's clock (the Calendar app): night look at night. */
export function effectiveLook (look = prefs().look) {
  if (look === 'auto') {
    const now = chronicleNow()
    return now && !isNight(now) ? 'light' : 'night'
  }
  return ['light', 'night', 'satellite'].includes(look) ? look : 'light'
}

// ------------------------------------------------------------------ people and places of your own

function myLocation () {
  if (game.user.isGM) return null
  const loc = H.phone()?.getLocation?.(game.user)
  return loc ? { lat: loc.lat, lng: loc.lng, label: loc.label || 'Your location', userId: game.user.id } : null
}

/** Where distances and drive times are measured from: you, or the map's center for the GM. */
function origin (inst) {
  const me = myLocation()
  if (me) return me
  const c = inst.map.getCenter()
  return { lat: c.lat, lng: c.lng, label: 'Map center' }
}

function savedItems (inst) {
  const viewer = H.viewerOf(inst.context)
  return Object.values(H.getAllMapItems()).filter(i => i.type === 'marker' && H.canSee(i, viewer))
}

function itemAsPlace (item) {
  return {
    id: `item-${item.id}`,
    itemId: item.id,
    name: item.label || H.itemLabel(item),
    address: item.address || '',
    lat: item.lat,
    lng: item.lng,
    category: H.itemLabel(item),
    icon: H.itemIcon(item),
    precision: 'exact',
    source: 'saved'
  }
}

function personAsPlace (p) {
  return { id: `person-${p.userId}`, userId: p.userId, name: p.name, address: p.label || '', lat: p.lat, lng: p.lng, category: p.mine ? 'You' : 'Person', icon: 'fa-solid fa-user', precision: 'exact', source: 'person', img: p.img }
}

function recentList () { return (setting('recent', { list: [] })?.list ?? []).filter(p => Number.isFinite(p?.lat)) }
async function addRecent (place) {
  if (!place || place.source === 'person') return
  const slim = { id: place.id, name: place.name, address: place.address, lat: place.lat, lng: place.lng, category: place.category, icon: place.icon, precision: place.precision, placeId: place.placeId ?? null, source: place.source, osm: place.osm ?? null }
  const list = [slim, ...recentList().filter(p => p.id !== slim.id)].slice(0, RECENT_MAX)
  try { await game.settings.set(H.MODULE_ID, 'recent', { list }) } catch { /* tests */ }
}

// ------------------------------------------------------------------ render

/** The phone opens Maps (or re-renders it). */
export async function render (contentEl, context) {
  const existing = instances.get(contentEl)
  if (existing && contentEl.contains(existing.root)) {
    existing.context = context
    refreshItems(existing)
    refreshPeople(existing)
    if (context.params?.focus) focusOn(existing, context.params.focus)
    return existing
  }
  if (existing) destroy(existing)
  if (!ml()) {
    contentEl.innerHTML = `<p class="vtm-phone-empty">${esc(game.i18n.localize(`${H.MODULE_ID}.errors.MapLibreMissing`))}</p>`
    return null
  }
  const inst = build(contentEl, context)
  instances.set(contentEl, inst)
  await startMap(inst)
  return inst
}

function build (contentEl, context) {
  contentEl.innerHTML = ''
  const root = el('div', 'n2')
  root.innerHTML = `
    <div class="n2-map"></div>
    <div class="n2-top">
      <div class="n2-search">
        <span class="n2-lead"><span class="n2-logo" title="Nocturne Maps">${LOGO}</span></span>
        <input type="text" class="n2-q" placeholder="Search here" autocomplete="off" spellcheck="false" aria-label="Search places and addresses">
        <span class="n2-trail"></span>
      </div>
      <div class="n2-chips" role="toolbar" aria-label="Places nearby"></div>
    </div>
    <div class="n2-panel" hidden></div>
    <div class="n2-fabs">
      <button type="button" class="n2-fab" data-a="layers" title="Layers" aria-label="Layers"><i class="fa-solid fa-layer-group"></i></button>
      <button type="button" class="n2-fab" data-a="locate" title="Your location" aria-label="Your location"><i class="fa-solid fa-location-crosshairs"></i></button>
    </div>
    <div class="n2-layers" hidden></div>
    <div class="n2-sheet" data-state="hidden" aria-hidden="true">
      <div class="n2-grab" title="Drag up for more"><span></span></div>
      <div class="n2-sheet-body"></div>
    </div>
    <div class="n2-toast" role="status" aria-live="polite"></div>`
  contentEl.append(root)
  const inst = {
    contentEl,
    root,
    context,
    map: null,
    q: root.querySelector('.n2-q'),
    panel: root.querySelector('.n2-panel'),
    sheet: { el: root.querySelector('.n2-sheet'), body: root.querySelector('.n2-sheet-body'), state: 'hidden', kind: null, y: 0 },
    place: null,
    pin: null,
    chip: null,
    chipPlaces: [],
    chipMarkers: [],
    itemMarkers: new Map(),
    peopleMarkers: new Map(),
    search: { seq: 0, ctrl: null, timer: null },
    look: null,
    dir: null
  }
  wireSearch(inst)
  buildChips(inst)
  wireFabs(inst)
  wireSheet(inst)
  renderTrail(inst)
  return inst
}

async function startMap (inst) {
  const view = H.getDefaultView()
  const p = prefs()
  inst.look = effectiveLook(p.look)
  inst.root.classList.toggle('n2-dark', DARK_LOOKS.includes(inst.look))
  const style = await styleFor(inst.look)
  const map = new (ml().Map)({
    container: inst.root.querySelector('.n2-map'),
    style,
    center: [view.lng, view.lat],
    zoom: Math.max(11, view.zoom ?? 12),
    maxPitch: 70,
    attributionControl: { compact: true },
    fadeDuration: 150
  })
  inst.map = map
  map.touchZoomRotate.enableRotation()
  map.on('click', (e) => onMapClick(inst, e))
  map.on('style.load', () => { apply3d(inst); Dir.redraw(inst); drawTrips(inst) })
  map.on('load', () => {
    // Attribution starts folded into its (i) button, like the real app.
    inst.root.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
    apply3d(inst)
    refreshItems(inst)
    refreshPeople(inst)
    if (inst.context.params?.focus) focusOn(inst, inst.context.params.focus)
    else {
      const me = myLocation()
      const everyone = game.user?.isGM ? H.peopleList().map(personAsPlace).filter(p => Number.isFinite(p?.lat)) : []
      // The Storyteller opens on the whole coterie; a player on their own dot.
      if (everyone.length > 1) { map.resize(); fitTo(inst, everyone, { animate: false, sheet: 'hidden', tall: true }) }
      else if (me) map.jumpTo({ center: [me.lng, me.lat], zoom: 15 })
    }
  })
  // The phone frame settles after we're built: keep the canvas the right size.
  const ro = new ResizeObserver(() => { try { map.resize() } catch { /* removed */ } layoutSheet(inst) })
  ro.observe(inst.root)
  inst.ro = ro
  requestAnimationFrame(() => map.resize())
}

function destroy (inst) {
  stopTripLoop(inst)
  try { inst.ro?.disconnect() } catch { /* ignore */ }
  try { inst.map?.remove() } catch { /* ignore */ }
  instances.delete(inst.contentEl)
}

function live () {
  const out = []
  for (const [contentEl, inst] of [...instances]) {
    if (!contentEl.isConnected || !contentEl.contains(inst.root)) { destroy(inst); continue }
    out.push(inst)
  }
  return out
}

export function onItemsChanged () { for (const inst of live()) { refreshItems(inst); if (inst.sheet.kind === 'item') reopenItem(inst); else Photos.refresh(inst) } }
export function onPeopleChanged () { for (const inst of live()) refreshPeople(inst) }
export function onLookChanged () { for (const inst of live()) { applyLook(inst); recolor(inst) } }

/** 1.6.0: pin colours changed: redraw the pins that use them. */
function recolor (inst) {
  if (!inst.map) return
  refreshItems(inst)
  for (const m of inst.chipMarkers) paintPoi(m.getElement())
  if (inst.pin) paintPin(inst.pin.getElement())
}

// ------------------------------------------------------------------ look and 3D

async function applyLook (inst) {
  const look = effectiveLook(prefs().look)
  if (look === inst.look) { apply3d(inst); return }
  inst.look = look
  inst.root.classList.toggle('n2-dark', DARK_LOOKS.includes(look))
  inst.map.setStyle(await styleFor(look))
}

function apply3d (inst) {
  const map = inst.map
  const on = prefs().buildings3d
  try {
    if (map.getLayer('building-3d')) map.setLayoutProperty('building-3d', 'visibility', on ? 'visible' : 'none')
  } catch { /* style still loading */ }
}

// ------------------------------------------------------------------ toast

let toastTimer = null
export function toast (inst, text) {
  const t = inst.root.querySelector('.n2-toast')
  t.textContent = text
  t.classList.add('is-on')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => t.classList.remove('is-on'), 2800)
}

// ------------------------------------------------------------------ search

function renderTrail (inst) {
  const trail = inst.root.querySelector('.n2-trail')
  trail.innerHTML = ''
  if (inst.q.value) {
    trail.append(button('n2-icon', '<i class="fa-solid fa-xmark"></i>', () => clearAll(inst), 'Clear'))
    return
  }
  if (game.user.isGM) {
    trail.append(button('n2-me is-gm', '<i class="fa-solid fa-crown"></i>', () => H.openGmPanel?.(inst), 'Storyteller tools'))
    return
  }
  const actor = game.user.character
  const img = actor ? (H.phone()?.portraitOf?.(actor) || actor.img) : ''
  const tok = H.tokenFor?.(game.user.id)
  const face = tok?.img || img
  const b = button('n2-me', face ? `<img src="${esc(face)}" alt="">` : `<span>${esc((actor?.name || game.user.name || '?').charAt(0))}</span>`, () => H.openMyMap?.(inst), 'Your map')
  if (tok?.set) b.style.setProperty('--ring', tok.color)
  trail.append(b)
}

function setLead (inst, mode) {
  const lead = inst.root.querySelector('.n2-lead')
  lead.innerHTML = ''
  if (mode === 'back') lead.append(button('n2-icon', '<i class="fa-solid fa-arrow-left"></i>', () => closePanel(inst, { blur: true }), 'Back'))
  else lead.innerHTML = `<span class="n2-logo" title="Nocturne Maps">${LOGO}</span>`
}

function wireSearch (inst) {
  const q = inst.q
  q.addEventListener('focus', () => openPanel(inst))
  q.addEventListener('input', () => {
    renderTrail(inst)
    openPanel(inst)
    clearTimeout(inst.search.timer)
    inst.search.timer = setTimeout(() => runSearch(inst, q.value), 220)
  })
  q.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); clearTimeout(inst.search.timer); runSearch(inst, q.value, { full: true, pickFirst: true }) }
    if (ev.key === 'Escape') { ev.preventDefault(); closePanel(inst, { blur: true }) }
    if (ev.key === 'ArrowDown') { ev.preventDefault(); inst.panel.querySelector('.n2-row')?.focus() }
  })
  inst.panel.addEventListener('keydown', (ev) => {
    const rows = [...inst.panel.querySelectorAll('.n2-row')]
    const i = rows.indexOf(document.activeElement)
    if (ev.key === 'ArrowDown' && i >= 0) { ev.preventDefault(); rows[Math.min(rows.length - 1, i + 1)].focus() }
    if (ev.key === 'ArrowUp' && i >= 0) { ev.preventDefault(); (i === 0 ? q : rows[i - 1]).focus() }
    if (ev.key === 'Escape') { ev.preventDefault(); closePanel(inst, { blur: true }) }
  })
}

function openPanel (inst) {
  if (inst.panel.hidden) {
    inst.panel.hidden = false
    inst.root.classList.add('is-searching')
    setLead(inst, 'back')
  }
  if (!inst.q.value.trim()) renderIdlePanel(inst)
}

function closePanel (inst, { blur = false } = {}) {
  inst.panel.hidden = true
  inst.root.classList.remove('is-searching')
  setLead(inst, 'logo')
  inst.search.ctrl?.abort()
  if (blur) inst.q.blur()
}

function clearAll (inst) {
  inst.q.value = ''
  renderTrail(inst)
  closePanel(inst, { blur: true })
  clearChip(inst)
  clearPlace(inst)
  closeSheet(inst)
}

function row (icon, title, sub, onClick, { img = null, tag = '', color = null, right = '' } = {}) {
  const r = el('button', 'n2-row')
  r.type = 'button'
  const lead = img ? `<span class="n2-row-ic is-face"><img src="${esc(img)}" alt=""></span>` : `<span class="n2-row-ic"${color ? ` style="--c:${esc(color)}"` : ''}><i class="${esc(icon)}"></i></span>`
  r.innerHTML = `${lead}<span class="n2-row-text"><span class="n2-row-title">${esc(title)}${tag}</span>${sub ? `<span class="n2-row-sub">${esc(sub)}</span>` : ''}</span>${right ? `<span class="n2-row-right">${esc(right)}</span>` : ''}`
  r.addEventListener('click', (ev) => { ev.preventDefault(); onClick() })
  // A mouse can read a name or address the row had to cut short.
  r.addEventListener('pointerenter', () => {
    const cut = [...r.querySelectorAll('.n2-row-title, .n2-row-sub')].some(e => e.scrollWidth > e.clientWidth + 1)
    if (cut) r.title = [title, sub].filter(Boolean).join('\n')
    else r.removeAttribute('title')
  })
  return r
}

function section (title) { return el('div', 'n2-section', esc(title)) }

const approxTag = '<span class="n2-tag">Approx.</span>'

function distLabel (inst, p) {
  const o = myLocation()
  return o ? formatDistance(haversine(o, p)) : ''
}

/** The search panel before you type: your places, people, recent searches. */
function renderIdlePanel (inst) {
  const panel = inst.panel
  panel.innerHTML = ''
  const saved = savedItems(inst).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)).slice(0, 6)
  const people = H.peopleList()
  const recent = recentList()
  if (people.length) {
    panel.append(section('People'))
    const strip = el('div', 'n2-people')
    for (const p of people) {
      const face = p.img ? `<img src="${esc(p.img)}" alt="">` : `<span>${esc(p.name.charAt(0))}</span>`
      strip.append(button(`n2-face${p.sos ? ' is-sos' : ''}`, `<span class="n2-face-img">${face}</span><span class="n2-face-name">${esc(p.mine ? 'You' : p.name.split(' ')[0])}</span>`, () => { closePanel(inst, { blur: true }); showPerson(inst, p.userId, { fly: true }) }, p.name))
    }
    panel.append(strip)
  }
  if (saved.length) {
    panel.append(section('Your places'))
    for (const item of saved) {
      panel.append(row(H.itemIcon(item), item.label || H.itemLabel(item), item.address || H.itemLabel(item), () => { closePanel(inst, { blur: true }); showItem(inst, item, { fly: true }) }, { color: H.itemColor(item), right: distLabel(inst, item) }))
    }
  }
  if (recent.length) {
    panel.append(section('Recent'))
    for (const p of recent) panel.append(row('fa-solid fa-clock-rotate-left', p.name, p.address || p.category, () => pick(inst, p), { right: distLabel(inst, p) }))
  }
  if (!people.length && !saved.length && !recent.length) {
    panel.append(el('div', 'n2-empty', 'Search for an address, a business, or a landmark.'))
  }
  if (!G.hasKey() && game.user.isGM) panel.append(keyHint())
}

function keyHint () {
  const why = G.status().why
  return el('div', 'n2-hint', `<i class="fa-solid fa-key"></i><span>${esc(why)}. Searches use the free services, which miss some house numbers. Add a key in Game Settings &gt; Phone: Maps.</span>`)
}

/** Your own places and people that match. */
function localMatches (inst, q) {
  const items = H.matchPins(savedItems(inst), q, 5).map(itemAsPlace)
  const needle = q.trim().toLowerCase()
  const people = H.peopleList().filter(p => p.name.toLowerCase().includes(needle)).map(personAsPlace)
  return [...people, ...items]
}

async function runSearch (inst, raw, { full = false, pickFirst = false } = {}) {
  const q = String(raw ?? '').trim()
  inst.search.ctrl?.abort()
  if (!q) { renderIdlePanel(inst); return }
  const seq = ++inst.search.seq
  const ctrl = new AbortController()
  inst.search.ctrl = ctrl
  const box = H.cityBox()
  const bbox = [box[0], box[3], box[2], box[1]] // west, south, east, north
  const near = origin(inst)
  const local = localMatches(inst, q)
  renderResults(inst, q, mergeResults(q, { local }, { near, dist: haversine }), { pending: true })
  const [geo, photon] = await Promise.all([
    G.geocode(q, { box: bbox, near, signal: ctrl.signal, full }),
    G.photon(q, { box: bbox, near, signal: ctrl.signal })
  ])
  if (seq !== inst.search.seq) return // an older search answered late: ignore it
  const results = mergeResults(q, { local, geo, photon }, { near, dist: haversine })
  if (pickFirst && results[0]) return pick(inst, results[0])
  renderResults(inst, q, results)
}

function renderResults (inst, q, results, { pending = false } = {}) {
  const panel = inst.panel
  panel.innerHTML = ''
  for (const p of results) {
    const tag = p.precision === 'approx' ? approxTag : ''
    if (p.source === 'person') panel.append(row(p.icon, p.name, p.address || 'Person', () => { closePanel(inst, { blur: true }); showPerson(inst, p.userId, { fly: true }) }, { img: p.img }))
    else panel.append(row(p.source === 'saved' ? p.icon : p.icon || 'fa-solid fa-location-dot', p.name, [p.category, p.address].filter(Boolean).join(' · '), () => pick(inst, p), { tag, right: distLabel(inst, p), color: p.source === 'saved' ? '#b3123b' : null }))
  }
  if (pending) panel.append(el('div', 'n2-pending', '<i class="fa-solid fa-circle-notch fa-spin"></i> Searching…'))
  else if (!results.length) panel.append(el('div', 'n2-empty', `No places found for "${esc(q)}". Try adding the street or a ZIP code.`))
  if (!pending && !G.hasKey() && game.user.isGM) panel.append(keyHint())
}

/** A search result (or recent) was chosen. */
function pick (inst, place) {
  closePanel(inst, { blur: true })
  if (place.source === 'saved' && place.itemId) {
    const item = H.getAllMapItems()[place.itemId]
    if (item) return showItem(inst, item, { fly: true })
  }
  inst.q.value = place.name
  renderTrail(inst)
  addRecent(place)
  showPlace(inst, place, { fly: true })
}

// ------------------------------------------------------------------ chips

function buildChips (inst) {
  const box = inst.root.querySelector('.n2-chips')
  for (const chip of CHIPS) {
    const b = button('n2-chip', `<i class="${chip.icon}"></i><span>${esc(chip.label)}</span>`, () => toggleChip(inst, chip))
    b.dataset.chip = chip.id
    box.append(b)
  }
  scrollableByMouse(box)
}

/** Rows that scroll sideways: a mouse can move them too (see scrollableByMouse). */
const SIDEWAYS = new Set(['n2-chips', 'n2-people', 'n2-actions', 'n2-modes'])

/**
 * A sideways row a mouse can move: the wheel scrolls it and it can be dragged (a drag isn't a click).
 * Only while it overflows; otherwise wheel and drag go to the map or card as before.
 */
function scrollableByMouse (box) {
  const over = () => box.scrollWidth > box.clientWidth + 1
  const edges = () => {
    box.classList.toggle('has-left', box.scrollLeft > 2)
    box.classList.toggle('has-right', box.scrollLeft + box.clientWidth < box.scrollWidth - 2)
  }
  box.addEventListener('wheel', (e) => {
    if (!over()) return
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    if (!d) return
    e.preventDefault()
    e.stopPropagation()
    box.scrollBy({ left: d, behavior: 'auto' })
  }, { passive: false })
  box.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !over()) return
    e.stopPropagation() // the card under it shouldn't start its own drag
    const drag = { x: e.clientX, left: box.scrollLeft, moved: false }
    const move = (ev) => {
      const dx = ev.clientX - drag.x
      if (!drag.moved && Math.abs(dx) < 5) return
      drag.moved = true
      box.classList.add('is-dragging')
      box.scrollLeft = drag.left - dx
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (!drag.moved) return
      // swallow only the click that ends this drag, if the browser sends one
      const eat = (ev) => { ev.stopPropagation(); ev.preventDefault() }
      box.addEventListener('click', eat, { capture: true, once: true })
      setTimeout(() => { box.removeEventListener('click', eat, { capture: true }); box.classList.remove('is-dragging') }, 50)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  })
  box.addEventListener('scroll', edges, { passive: true })
  new ResizeObserver(edges).observe(box)
  requestAnimationFrame(edges)
}

function clearChip (inst) {
  inst.chip = null
  inst.chipPlaces = []
  for (const m of inst.chipMarkers) m.remove()
  inst.chipMarkers = []
  inst.root.querySelectorAll('.n2-chip').forEach(b => b.classList.remove('is-on'))
}

async function toggleChip (inst, chip) {
  if (inst.chip?.id === chip.id) { clearChip(inst); closeSheet(inst); return }
  clearChip(inst)
  clearPlace(inst)
  inst.chip = chip
  const seq = inst.chipSeq = (inst.chipSeq ?? 0) + 1
  const stale = () => inst.chip?.id !== chip.id || inst.chipSeq !== seq
  inst.root.querySelector(`.n2-chip[data-chip="${chip.id}"]`)?.classList.add('is-on')
  const c = inst.map.getCenter()
  const center = { lat: c.lat, lng: c.lng }
  const zoom = inst.map.getZoom()
  const radius = zoom >= 15 ? 1200 : zoom >= 13.5 ? 2500 : 5000
  openSheet(inst, 'chip', chipSheet(inst, chip, null), 'half')
  let places
  let quickShown = false
  if (G.hasKey()) {
    places = await G.nearby(chip, center, { radius })
    if (!places.length && radius < 5000) places = await G.nearby(chip, center, { radius: 5000 })
  } else {
    // No key: show the places already on the map at once, then add what the free service finds.
    let quick = []
    const fromTiles = () => {
      if (stale() || quickShown) return
      quick = tilePlaces(inst, chip)
      if (quick.length) { showChipPlaces(inst, chip, quick, { fit: false }); quickShown = true }
    }
    fromTiles()
    // Opened while the map was still drawing: try again each time it settles.
    inst.map.on('idle', fromTiles)
    const more = await G.nearby(chip, center, { radius }).finally(() => inst.map.off('idle', fromTiles))
    if (stale()) return
    const ids = new Set(more.map(p => `${p.name.toLowerCase()}|${p.lat.toFixed(3)},${p.lng.toFixed(3)}`))
    places = [...more, ...quick.filter(p => !ids.has(`${p.name.toLowerCase()}|${p.lat.toFixed(3)},${p.lng.toFixed(3)}`))]
    if (!more.length && quick.length) return
  }
  if (stale()) return
  // Late free results add pins without moving the map under someone already looking.
  showChipPlaces(inst, chip, places, { fit: !quickShown })
}

/** The chip's places among the POIs already drawn on the map. */
function tilePlaces (inst, chip) {
  try {
    const layer = (inst.map.getStyle()?.layers ?? []).find(l => l['source-layer'] === 'poi')
    if (!layer) return []
    return placesFromTiles(chip, inst.map.querySourceFeatures(layer.source, { sourceLayer: 'poi' }))
  } catch { return [] }
}

function showChipPlaces (inst, chip, places, { fit = true } = {}) {
  for (const m of inst.chipMarkers) m.remove()
  inst.chipMarkers = []
  const c = inst.map.getCenter()
  const me = myLocation()
  const from = me ?? { lat: c.lat, lng: c.lng }
  places = places.map(p => ({ ...p, distance: haversine(from, p) })).sort((a, b) => (b.named ? 1 : 0) - (a.named ? 1 : 0) || a.distance - b.distance)
  inst.chipPlaces = places
  for (const p of places) {
    const m = new (ml().Marker)({ element: chipMarkerEl(chip, p, () => showPlace(inst, p, { fly: false, fromChip: true })), anchor: 'center' })
      .setLngLat([p.lng, p.lat]).addTo(inst.map)
    inst.chipMarkers.push(m)
  }
  if (fit && places.length) fitTo(inst, places.slice(0, 25))
  if (inst.sheet.kind === 'chip') setSheetBody(inst, chipSheet(inst, chip, places))
}

/** The search pin in its chosen colour (a darker rim and glyph, like the real one). */
function paintPin (d) {
  const c = H.pinColor('pick', null)
  if (c) { d.style.setProperty('--pin', c); d.style.setProperty('--pin-rim', shade(c, 0.3)); d.style.setProperty('--pin-ink', shade(c, 0.55)) } else { d.style.removeProperty('--pin'); d.style.removeProperty('--pin-rim'); d.style.removeProperty('--pin-ink') }
  return d
}
function paintPoi (d) {
  const c = H.pinColor('places', null)
  if (c) { d.style.setProperty('--c', c); d.style.setProperty('--ink', inkOn(c)) } else { d.style.removeProperty('--c'); d.style.removeProperty('--ink') }
  return d
}

function chipMarkerEl (chip, place, onClick) {
  const d = paintPoi(el('button', `n2-poi${place.named === false ? ' is-plain' : ''}`, `<i class="${esc(place.icon || chip.icon)}"></i>`))
  d.type = 'button'
  d.title = place.name
  d.addEventListener('click', (ev) => { ev.stopPropagation(); onClick() })
  return d
}

function chipSheet (inst, chip, places) {
  const wrap = el('div', 'n2-list')
  const head = el('div', 'n2-head')
  head.append(el('div', 'n2-head-text', `<h3>${esc(chip.label)}</h3><div class="n2-sub">${places ? `${places.length} nearby` : 'Looking nearby…'}</div>`))
  head.append(button('n2-icon n2-close', '<i class="fa-solid fa-xmark"></i>', () => { clearChip(inst); closeSheet(inst) }, 'Close'))
  wrap.append(head)
  if (!places) {
    wrap.append(el('div', 'n2-pending', '<i class="fa-solid fa-circle-notch fa-spin"></i> Finding places…'))
    if (!G.hasKey()) wrap.append(el('div', 'n2-note', 'Free map data can take up to half a minute. The Storyteller can add a Geoapify key for instant results.'))
    return wrap
  }
  if (!places.length) { wrap.append(el('div', 'n2-empty', `No ${chip.label.toLowerCase()} found around here. Move the map and try again.`)); return wrap }
  for (const p of places.slice(0, 40)) {
    wrap.append(row(p.icon || chip.icon, p.name, [p.category, p.address].filter(Boolean).join(' · '), () => showPlace(inst, p, { fly: true, fromChip: true }), { right: formatDistance(p.distance) }))
  }
  return wrap
}

function fitTo (inst, pts, { animate = true, sheet = 'half', tall = false } = {}) {
  if (!pts.length) return
  const lngs = pts.map(p => p.lng)
  const lats = pts.map(p => p.lat)
  const pad = sheetPadding(inst, sheet)
  // People markers stand on their point, so the top one needs its own height of room.
  if (tall) pad.top += 50
  inst.map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: pad, maxZoom: 16, duration: !animate || reducedMotion() ? 0 : 700 })
}

// ------------------------------------------------------------------ fabs and layers

function wireFabs (inst) {
  inst.root.querySelector('[data-a="locate"]').addEventListener('click', () => locate(inst))
  inst.root.querySelector('[data-a="layers"]').addEventListener('click', () => toggleLayers(inst))
}

function locate (inst) {
  const me = myLocation()
  if (me) { flyTo(inst, me, 16); return }
  const view = H.getDefaultView()
  flyTo(inst, view, view.zoom ?? 12)
  if (!game.user.isGM) toast(inst, "You haven't set where you are yet. Tap the map, then \"I'm here\".")
}

function toggleLayers (inst) {
  const box = inst.root.querySelector('.n2-layers')
  if (!box.hidden) { box.hidden = true; return }
  renderLayers(inst)
  box.hidden = false
}

function renderLayers (inst) {
  const box = inst.root.querySelector('.n2-layers')
  const p = prefs()
  box.innerHTML = ''
  const head = el('div', 'n2-layers-head', '<strong>Map type</strong>')
  head.append(button('n2-icon', '<i class="fa-solid fa-xmark"></i>', () => { box.hidden = true }, 'Close'))
  box.append(head)
  const looks = el('div', 'n2-looks')
  for (const [id, label] of [['auto', 'Auto'], ['light', 'Default'], ['night', 'Night'], ['satellite', 'Satellite']]) {
    const b = button(`n2-look${p.look === id ? ' is-on' : ''}`, `<span class="n2-swatch is-${id}"></span><span>${label}</span>`, async () => {
      await setPref('look', id)
      renderLayers(inst)
      applyLook(inst)
    }, id === 'auto' ? 'Follows the in-game clock: night look after dark' : label)
    looks.append(b)
  }
  box.append(looks)
  box.append(el('div', 'n2-layers-title', 'Map details'))
  const toggles = [['buildings3d', '3D buildings'], ['people', 'People'], ['saved', 'Saved places'], ['kindred', 'Chronicle pins']]
  for (const [key, label] of toggles) {
    const l = el('label', 'n2-switch', `<span>${esc(label)}</span><input type="checkbox"${p[key] ? ' checked' : ''}><i></i>`)
    l.querySelector('input').addEventListener('change', async (ev) => {
      await setPref(key, ev.target.checked)
      if (key === 'buildings3d') { apply3d(inst); inst.map.easeTo({ pitch: ev.target.checked ? 50 : 0, duration: 500 }) }
      if (key === 'people') refreshPeople(inst)
      if (key === 'saved' || key === 'kindred') refreshItems(inst)
    })
    box.append(l)
  }
  box.append(button('n2-layers-colors', '<i class="fa-solid fa-palette"></i><span>Pin colours</span><i class="fa-solid fa-chevron-right"></i>', () => { box.hidden = true; openColors(inst) }, 'Choose the colours of the map\'s pins'))
}

// ------------------------------------------------------------------ pin colours (1.6.0)

function openColors (inst) {
  inst.sheet.kind = 'colors'
  renderColors(inst, { open: true })
}

function renderColors (inst, { open = false } = {}) {
  const gm = game.user.isGM
  const { mine, everyone } = H.pinColors()
  const own = gm ? everyone : mine
  const wrap = el('div', 'n2-list n2-colors')
  const head = el('div', 'n2-head')
  head.append(el('div', 'n2-head-text', `<h3>Pin colours</h3><div class="n2-sub">${gm ? 'For everyone. Players can still pick their own.' : 'Just on your map'}</div>`))
  head.append(button('n2-icon n2-close', '<i class="fa-solid fa-xmark"></i>', () => closeSheet(inst), 'Close'))
  wrap.append(head)
  for (const [slot, label, icon, builtIn] of H.colorSlots()) {
    const now = H.pinColor(slot, builtIn)
    const kindred = !['pick', 'places', 'pin', 'business', 'nightlife', 'transit', 'watched', 'danger', 'kill'].includes(slot)
    const r = el('label', 'n2-color-row')
    r.innerHTML = `<span class="n2-color-chip${kindred ? ' is-kindred' : ''}${slot === 'pick' ? ' is-pick' : ''}" style="--c:${esc(now)};--ink:${esc(inkOn(now))}"><i class="${esc(icon)}"></i></span><span class="n2-color-name">${esc(label)}${!gm && everyone[slot] && !mine[slot] ? '<small>Storyteller\'s colour</small>' : ''}</span><input type="color" value="${esc(now)}" aria-label="${esc(label)} colour">`
    const input = r.querySelector('input')
    // The chip follows the colour as it's dragged; it's saved when the picker closes.
    input.addEventListener('input', () => r.querySelector('.n2-color-chip').style.setProperty('--c', input.value))
    input.addEventListener('change', async () => { await H.setPinColor(slot, input.value); renderColors(inst) })
    if (own[slot]) {
      r.append(button('n2-icon n2-color-reset', '<i class="fa-solid fa-rotate-left"></i>', async () => { await H.setPinColor(slot, null); renderColors(inst) }, 'Back to the usual colour'))
    } else r.append(el('span', 'n2-color-reset is-blank'))
    wrap.append(r)
  }
  if (Object.keys(own).length) {
    const foot = el('div', 'n2-actions n2-colors-foot')
    foot.append(button('n2-btn', '<i class="fa-solid fa-rotate-left"></i><span>Reset all</span>', async () => { await H.resetPinColors(); renderColors(inst) }))
    wrap.append(foot)
  }
  wrap.append(el('div', 'n2-note', 'A single pin can have its own colour too: open it and tap Edit.'))
  const keep = !open && inst.sheet.kind === 'colors'
  if (keep) { const top = inst.sheet.body.scrollTop; setSheetBody(inst, wrap); inst.sheet.body.scrollTop = top } else openSheet(inst, 'colors', wrap, 'full')
}

function flyTo (inst, pt, zoom = 16) {
  const offset = [0, -Math.round(visibleHeight(inst) / 2)]
  const opts = { center: [pt.lng, pt.lat], zoom: Math.max(zoom, inst.map.getZoom() > zoom ? zoom : 0), offset }
  if (reducedMotion()) inst.map.jumpTo(opts)
  else inst.map.flyTo({ ...opts, duration: 900, essential: true })
}

function focusOn (inst, focus) {
  if (!Number.isFinite(focus?.lat)) return
  showPlace(inst, { id: `focus-${focus.lat},${focus.lng}`, name: focus.label || 'Dropped pin', address: '', lat: focus.lat, lng: focus.lng, precision: 'exact', source: 'focus', icon: 'fa-solid fa-location-dot' }, { fly: true })
}

// ------------------------------------------------------------------ the bottom sheet

const PEEK_MIN = 92

function sheetHeight (inst) { return inst.root.clientHeight - 62 }

/** How much of the sheet shows in a state, in px. */
function stateHeight (inst, state) {
  const H2 = sheetHeight(inst)
  if (state === 'hidden') return 0
  if (state === 'full') return H2
  if (state === 'half') return Math.round(Math.min(H2, inst.root.clientHeight * 0.52))
  const peekEl = inst.sheet.body.querySelector('.n2-peek')
  const want = peekEl ? peekEl.offsetTop + peekEl.offsetHeight + 22 : PEEK_MIN
  return Math.max(PEEK_MIN, Math.min(want, Math.round(inst.root.clientHeight * 0.42)))
}

function visibleHeight (inst) {
  return inst.sheet.state === 'hidden' ? 0 : stateHeight(inst, inst.sheet.state)
}

function sheetPadding (inst, state = inst.sheet.state) {
  // Room for the search bar and chips on top, the buttons at the bottom, and a marker's name tag.
  return { top: 140, bottom: Math.min(stateHeight(inst, state), inst.root.clientHeight * 0.55) + (state === 'hidden' ? 70 : 30), left: 50, right: 56 }
}

function layoutSheet (inst, { animate = true } = {}) {
  const s = inst.sheet
  const h = sheetHeight(inst)
  s.el.style.height = `${h}px`
  const show = stateHeight(inst, s.state)
  s.el.classList.toggle('is-anim', animate && !reducedMotion())
  s.el.style.transform = `translateY(${h - show}px)`
  s.el.dataset.state = s.state
  s.el.setAttribute('aria-hidden', s.state === 'hidden' ? 'true' : 'false')
  inst.root.style.setProperty('--n2-sheet', `${show}px`)
  inst.root.classList.toggle('sheet-tall', s.state === 'full' || s.state === 'half')
  s.body.classList.toggle('is-scroll', s.state === 'full')
}

export function openSheet (inst, kind, content, state = 'peek') {
  inst.sheet.kind = kind
  setSheetBody(inst, content)
  inst.sheet.state = state
  inst.root.querySelector('.n2-layers').hidden = true
  layoutSheet(inst)
}

export function setSheetBody (inst, content) {
  inst.sheet.body.innerHTML = ''
  inst.sheet.body.append(content)
  inst.sheet.body.scrollTop = 0
  if (inst.sheet.state !== 'hidden') layoutSheet(inst)
}

export function setSheetState (inst, state) {
  inst.sheet.state = state
  layoutSheet(inst)
}

export function closeSheet (inst) {
  inst.sheet.state = 'hidden'
  inst.sheet.kind = null
  layoutSheet(inst)
}

function wireSheet (inst) {
  const s = inst.sheet
  let drag = null
  const start = (ev) => {
    if (ev.button !== undefined && ev.button !== 0) return
    if (ev.target.closest('button, a, input, select, textarea') && !ev.target.closest('.n2-grab')) return
    if (s.state === 'full' && s.body.scrollTop > 0 && !ev.target.closest('.n2-grab')) return
    const h = sheetHeight(inst)
    drag = { y0: ev.clientY, show0: stateHeight(inst, s.state), h, t0: performance.now(), moved: false, id: ev.pointerId }
  }
  const move = (ev) => {
    if (!drag || ev.pointerId !== drag.id) return
    const dy = ev.clientY - drag.y0
    if (!drag.moved && Math.abs(dy) < 6) return
    if (!drag.moved) drag.moved = true
    const show = Math.max(0, Math.min(drag.h, drag.show0 - dy))
    s.el.classList.remove('is-anim')
    s.el.style.transform = `translateY(${drag.h - show}px)`
    inst.root.style.setProperty('--n2-sheet', `${show}px`)
    drag.show = show
    ev.preventDefault()
  }
  const end = (ev) => {
    if (!drag || ev.pointerId !== drag.id) return
    const d = drag
    drag = null
    if (!d.moved) {
      if (ev.target.closest('.n2-grab')) setSheetState(inst, s.state === 'peek' ? 'half' : s.state === 'half' ? 'full' : 'peek')
      return
    }
    const v = (d.show - d.show0) / Math.max(1, performance.now() - d.t0) // px per ms, + is up
    const stops = ['peek', 'half', 'full'].map(st => [st, stateHeight(inst, st)])
    let target
    if (v > 0.5) target = stops.find(([, h]) => h > d.show + 10)?.[0] ?? 'full'
    else if (v < -0.5) target = [...stops].reverse().find(([, h]) => h < d.show - 10)?.[0] ?? 'peek'
    else target = stops.reduce((best, cur) => Math.abs(cur[1] - d.show) < Math.abs(best[1] - d.show) ? cur : best)[0]
    if (d.show < stateHeight(inst, 'peek') * 0.55 && v <= 0) { dismissSheet(inst); return }
    setSheetState(inst, target)
  }
  // Move and up are watched on the window: a quick flick leaves the sheet before it catches up.
  s.el.addEventListener('pointerdown', (ev) => {
    start(ev)
    if (!drag) return
    const off = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
    const up = (e) => { off(); end(e) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  })
  // A mouse wheel over the card works like a swipe: down the list opens it up, up at the top folds it back.
  let wheelAt = 0
  s.el.addEventListener('wheel', (ev) => {
    if (s.state === 'hidden') return
    const now = performance.now()
    if (s.state !== 'full' && ev.deltaY > 0) {
      ev.preventDefault()
      if (now - wheelAt > 350) { wheelAt = now; setSheetState(inst, s.state === 'peek' ? 'half' : 'full') }
    } else if (s.state === 'full' && ev.deltaY < 0 && s.body.scrollTop <= 0) {
      ev.preventDefault()
      if (now - wheelAt > 350) { wheelAt = now; setSheetState(inst, 'half') }
    } else if (s.state !== 'full') ev.preventDefault()
  }, { passive: false })
}

/** Swiped away: a place's pin goes too; a chip list closes the chip. */
function dismissSheet (inst) {
  if (inst.sheet.kind === 'chip') clearChip(inst)
  if (inst.sheet.kind === 'place') clearPlace(inst)
  if (inst.sheet.kind === 'directions') Dir.close(inst)
  closeSheet(inst)
}

// ------------------------------------------------------------------ places

function clearPlace (inst) {
  inst.place = null
  inst.pin?.remove()
  inst.pin = null
}

function dropPinEl (place) {
  const d = el('div', `n2-pin${place.precision === 'approx' ? ' is-approx' : ''}`, `<span class="n2-pin-head"><i class="${esc(place.icon && place.category !== 'Address' && place.category !== 'Street' ? place.icon : 'fa-solid fa-circle')}"></i></span>${place.precision === 'approx' ? '<span class="n2-pin-halo"></span>' : ''}`)
  return paintPin(d)
}

/** Selects a place: red pin, fly there, the card peeks up. */
export function showPlace (inst, place, { fly = true, fromChip = false } = {}) {
  closePanel(inst)
  inst.place = { ...place, fromChip }
  inst.pin?.remove()
  inst.pin = new (ml().Marker)({ element: dropPinEl(place), anchor: 'bottom' }).setLngLat([place.lng, place.lat]).addTo(inst.map)
  renderPlaceSheet(inst, inst.place)
  if (fly) flyTo(inst, place, place.precision === 'area' ? 13 : place.precision === 'approx' ? 16 : 17)
  // Details (hours, phone, website) and a missing address arrive a moment later.
  const p = inst.place
  if (!p.address || p.name === 'Dropped pin') {
    G.reverse(p.lat, p.lng).then(r => {
      if (inst.place !== p || !r) return
      if (!p.address) p.address = p.name === 'Dropped pin' ? r.address : [r.street || (r.precision === 'exact' ? r.name : ''), r.address].filter(Boolean).join(', ')
      if (p.name === 'Dropped pin' && r.name && r.name !== 'Dropped pin') { p.name = r.precision === 'exact' ? r.name : `Near ${r.name}`; p.precision = r.precision === 'exact' ? 'approx' : p.precision }
      renderPlaceSheet(inst, p, { keepState: true })
    })
  }
  if (p.placeId || p.osm || p.tags) {
    G.details(p).then(tags => {
      if (inst.place !== p) return
      p.details = tags
      renderPlaceSheet(inst, p, { keepState: true })
    })
  }
}

function infoRow (icon, html, { href = null, cls = '' } = {}) {
  const r = el(href ? 'a' : 'div', `n2-info ${cls}`, `<i class="${esc(icon)}"></i><span>${html}</span>`)
  if (href) { r.href = href; r.target = '_blank'; r.rel = 'noopener' }
  return r
}

function isSaved (inst, place) {
  return savedItems(inst).find(i => i.lat != null && haversine(i, place) < 20 && (i.label === place.name || !place.name || place.name === 'Dropped pin')) ?? null
}

function renderPlaceSheet (inst, place, { keepState = false } = {}) {
  const wrap = el('div', 'n2-card')
  const peek = el('div', 'n2-peek')
  const head = el('div', 'n2-head')
  const sub = [place.category, distLabel(inst, place)].filter(Boolean).join(' · ')
  head.append(el('div', 'n2-head-text', `<h3>${esc(place.name)}</h3><div class="n2-sub">${esc(sub || place.address || '')}</div>`))
  const backToList = place.fromChip && inst.chip
  head.append(button('n2-icon n2-close', `<i class="fa-solid ${backToList ? 'fa-list' : 'fa-xmark'}"></i>`, () => {
    clearPlace(inst)
    if (backToList) openSheet(inst, 'chip', chipSheet(inst, inst.chip, inst.chipPlaces), 'half')
    else { inst.q.value = ''; renderTrail(inst); closeSheet(inst) }
  }, backToList ? 'Back to the list' : 'Close'))
  peek.append(head)
  if (place.precision === 'approx') peek.append(el('div', 'n2-approx', '<i class="fa-solid fa-circle-info"></i> Approximate location. Only the street is known.'))

  const actions = el('div', 'n2-actions')
  const go = button('n2-btn is-primary', '<i class="fa-solid fa-diamond-turn-right"></i><span>Directions</span>', () => Dir.open(inst, { to: place }))
  actions.append(go)
  const me = myLocation()
  if (me && haversine(me, place) > 60) driveTime(inst, go, me, place)
  if (!game.user.isGM && game.user.character) {
    actions.append(button('n2-btn', '<i class="fa-solid fa-street-view"></i><span>I\'m here</span>', async () => {
      await H.setLocationFor(game.user.id, place.lat, place.lng, place.name === 'Dropped pin' ? (place.address || '').split(',')[0] : place.name, { via: 'here' })
      toast(inst, `You're at ${place.name}`)
    }))
  }
  const saved = isSaved(inst, place)
  actions.append(button(`n2-btn${saved ? ' is-on' : ''}`, `<i class="fa-${saved ? 'solid' : 'regular'} fa-bookmark"></i><span>${saved ? 'Saved' : 'Save'}</span>`, () => toggleSave(inst, place)))
  if (H.canSendPlaces?.()) actions.append(button('n2-btn', '<i class="fa-solid fa-paper-plane"></i><span>Send</span>', () => sendPlaceSheet(inst, place)))
  peek.append(actions)
  peek.append(Photos.strip(inst, place))
  wrap.append(peek)

  const rows = el('div', 'n2-infos')
  const d = place.details ?? place.tags ?? {}
  if (place.address) rows.append(infoRow('fa-solid fa-location-dot', esc(place.address)))
  const hours = hoursText(d.opening_hours)
  if (hours) rows.append(infoRow('fa-regular fa-clock', esc(hours)))
  const tel = phoneOf(d)
  if (tel) rows.append(infoRow('fa-solid fa-phone', esc(tel)))
  const web = websiteOf(d)
  if (web) rows.append(infoRow('fa-solid fa-globe', esc(web.host), { href: web.url }))
  if (d.cuisine && !String(place.category).includes('·')) rows.append(infoRow('fa-solid fa-utensils', esc(String(d.cuisine).replace(/_/g, ' ').replace(/;/g, ', '))))
  if ((place.placeId || place.osm) && !place.details) rows.append(infoRow('fa-solid fa-circle-notch fa-spin', 'Loading details…', { cls: 'is-dim' }))
  rows.append(infoRow('fa-solid fa-crosshairs', `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`, { cls: 'is-dim' }))
  wrap.append(rows)
  if (game.user.isGM && H.gmPlaceTools) wrap.append(H.gmPlaceTools(inst, place))

  if (keepState && inst.sheet.kind === 'place') setSheetBody(inst, wrap)
  else openSheet(inst, 'place', wrap, 'peek')
}

/** "12 min" by car on the Directions button. */
async function driveTime (inst, buttonEl, from, to) {
  const r = await G.route(from, to, 'car')
  if (!r || !buttonEl.isConnected) return
  const walk = r.distance < 900
  const secs = walk ? (await G.route(from, to, 'walk')).duration : r.duration
  if (!buttonEl.isConnected) return
  buttonEl.innerHTML = `<i class="fa-solid ${walk ? 'fa-person-walking' : 'fa-car'}"></i><span>${esc(formatDuration(secs))}</span>`
  buttonEl.title = 'Directions'
}

async function toggleSave (inst, place) {
  const existing = isSaved(inst, place)
  const viewer = H.viewerOf(inst.context)
  if (existing) {
    if (!H.canEdit(existing, viewer)) { toast(inst, 'Saved by someone else. Only they can remove it.'); return }
    await H.deleteMapItem(existing)
    toast(inst, 'Removed from your places')
  } else {
    const now = Date.now()
    await H.writeMapItem({
      id: foundry.utils.randomID(),
      type: 'marker',
      kind: 'pin',
      icon: 'fa-solid fa-location-dot',
      color: '#b3123b',
      label: place.name === 'Dropped pin' ? ((place.address || '').split(',')[0] || 'Saved place') : place.name,
      address: place.address || null,
      description: '',
      vis: game.user.isGM ? 'public' : 'private',
      coterieId: null,
      creatorUserId: game.user.id,
      creatorActorId: inst.context.actor?.id ?? null,
      lat: place.lat,
      lng: place.lng,
      points: null,
      createdAt: now,
      updatedAt: now
    })
    toast(inst, game.user.isGM ? 'Saved for everyone' : 'Saved to your places')
  }
  if (inst.place === place || inst.place?.id === place.id) renderPlaceSheet(inst, inst.place, { keepState: true })
}

// ------------------------------------------------------------------ tapping the map

const POI_LAYERS = /^poi|airport|label_other/

function onMapClick (inst, e) {
  if (Dir.onMapClick(inst, e)) return
  if (H.onGmMapClick?.(inst, e)) return
  inst.root.querySelector('.n2-layers').hidden = true
  if (!inst.panel.hidden) { closePanel(inst, { blur: true }); return }
  const layers = (inst.map.getStyle()?.layers ?? []).filter(l => l.type === 'symbol' && POI_LAYERS.test(l.id)).map(l => l.id)
  const hits = layers.length ? inst.map.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers }) : []
  const poi = hits.find(f => f.properties?.name)
  if (poi) {
    const [lng, lat] = poi.geometry?.type === 'Point' ? poi.geometry.coordinates : [e.lngLat.lng, e.lngLat.lat]
    const cat = categoryOfMapFeature(poi.properties)
    showPlace(inst, { id: `map-${poi.id ?? `${lat},${lng}`}`, name: poi.properties.name, address: '', lat, lng, category: cat.label, icon: cat.icon, precision: 'exact', source: 'map' }, { fly: false })
    return
  }
  // An empty spot: with a sheet open, the first tap just closes it (like the real app).
  if (inst.sheet.state !== 'hidden' && inst.sheet.kind !== 'directions') { dismissSheet(inst); return }
  showPlace(inst, { id: `pin-${e.lngLat.lat.toFixed(5)},${e.lngLat.lng.toFixed(5)}`, name: 'Dropped pin', address: '', lat: e.lngLat.lat, lng: e.lngLat.lng, category: 'Dropped pin', icon: 'fa-solid fa-circle', precision: 'exact', source: 'drop' }, { fly: false })
}

// ------------------------------------------------------------------ saved places and chronicle pins

function itemMarkerEl (item, onClick) {
  const kindred = H.isKindredItem(item)
  const d = el('button', `n2-saved${kindred ? ' is-kindred' : ''}`, `<i class="${esc(H.itemIcon(item))}"></i>`)
  d.type = 'button'
  const c = H.itemColor(item)
  d.style.setProperty('--c', c)
  d.style.setProperty('--ink', inkOn(c))
  d.title = item.label || H.itemLabel(item)
  d.addEventListener('click', (ev) => { ev.stopPropagation(); onClick() })
  return d
}

export function refreshItems (inst) {
  if (!inst.map) return
  const p = prefs()
  const want = new Map()
  for (const item of savedItems(inst)) {
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng)) continue
    const kindred = H.isKindredItem(item)
    if (kindred ? !p.kindred : !p.saved) continue
    want.set(item.id, item)
  }
  for (const [id, m] of [...inst.itemMarkers]) {
    const item = want.get(id)
    if (!item || m._sig !== sigOf(item)) { m.remove(); inst.itemMarkers.delete(id) }
  }
  for (const [id, item] of want) {
    if (inst.itemMarkers.has(id)) continue
    const m = new (ml().Marker)({ element: itemMarkerEl(item, () => showItem(inst, H.getAllMapItems()[id] ?? item)), anchor: 'center' }).setLngLat([item.lng, item.lat]).addTo(inst.map)
    m._sig = sigOf(item)
    inst.itemMarkers.set(id, m)
  }
}
const sigOf = (item) => `${item.lat},${item.lng},${H.itemColor(item)},${item.kind},${H.itemIcon(item)},${item.label}`

export function showItem (inst, item, { fly = false } = {}) {
  closePanel(inst)
  clearPlace(inst)
  inst.itemId = item.id
  if (fly) flyTo(inst, item, 17)
  const viewer = H.viewerOf(inst.context)
  const wrap = el('div', 'n2-card')
  const peek = el('div', 'n2-peek')
  const head = el('div', 'n2-head')
  const sub = [H.itemLabel(item), distLabel(inst, item)].filter(Boolean).join(' · ')
  head.append(el('div', 'n2-head-text', `<h3>${esc(item.label || H.itemLabel(item))}</h3><div class="n2-sub">${esc(sub)}</div>`))
  head.append(button('n2-icon n2-close', '<i class="fa-solid fa-xmark"></i>', () => closeSheet(inst), 'Close'))
  peek.append(head)
  const actions = el('div', 'n2-actions')
  const go = button('n2-btn is-primary', '<i class="fa-solid fa-diamond-turn-right"></i><span>Directions</span>', () => Dir.open(inst, { to: itemAsPlace(item) }))
  actions.append(go)
  const me = myLocation()
  if (me && haversine(me, item) > 60) driveTime(inst, go, me, item)
  if (!game.user.isGM && game.user.character) {
    actions.append(button('n2-btn', '<i class="fa-solid fa-street-view"></i><span>I\'m here</span>', async () => {
      await H.setLocationFor(game.user.id, item.lat, item.lng, item.label || '', { via: 'here' })
      toast(inst, `You're at ${item.label || 'this place'}`)
    }))
  }
  if (H.canEdit(item, viewer)) {
    actions.append(button('n2-btn', '<i class="fa-solid fa-pen"></i><span>Edit</span>', () => H.editItem(inst, item)))
  }
  peek.append(actions)
  peek.append(Photos.strip(inst, itemAsPlace(item)))
  wrap.append(peek)
  const rows = el('div', 'n2-infos')
  if (item.address) rows.append(infoRow('fa-solid fa-location-dot', esc(item.address)))
  if (item.description) rows.append(infoRow('fa-regular fa-note-sticky', esc(item.description)))
  rows.append(infoRow(H.visIcon(item), esc(H.visText(item))))
  const by = H.creatorName(item, inst.context)
  if (by) rows.append(infoRow('fa-solid fa-user-pen', `Added by ${esc(by)}`, { cls: 'is-dim' }))
  wrap.append(rows)
  openSheet(inst, 'item', wrap, 'peek')
}

function reopenItem (inst) {
  const item = H.getAllMapItems()[inst.itemId]
  if (!item || !H.canSee(item, H.viewerOf(inst.context))) { closeSheet(inst); return }
  const state = inst.sheet.state
  showItem(inst, item)
  setSheetState(inst, state)
}

// ------------------------------------------------------------------ people

function personEl (person, onClick) {
  const tok = person.token ?? { style: 'portrait', color: '', set: false }
  // You: the blue dot, unless you picked a blip of your own.
  if (person.mine && !person.sos && (!tok.set || tok.style === 'dot')) {
    const d = el('button', `n2-me-dot${person.onRoad ? ' is-moving' : ''}`, '<span class="n2-halo"></span><span class="n2-dot"></span>')
    d.type = 'button'
    d.title = 'You'
    if (tok.set) d.style.setProperty('--ring', tok.color)
    d.addEventListener('click', (ev) => { ev.stopPropagation(); onClick() })
    return d
  }
  const dot = tok.set && tok.style === 'dot'
  const face = dot ? '' : person.img ? `<img src="${esc(person.img)}" alt="">` : `<span>${esc((person.name || '?').charAt(0).toUpperCase())}</span>`
  const cls = `n2-person${dot ? ' is-dot' : ''}${person.sos ? ' is-sos' : ''}${person.offGrid ? ' is-off' : ''}${person.hidden ? ' is-hidden' : ''}${person.spc ? ' is-spc' : ''}${person.onRoad ? ' is-moving' : ''}${person.mine ? ' is-mine' : ''}`
  const d = el('button', cls, `${person.sos ? '<span class="n2-sos-ring"></span>' : ''}<span class="n2-person-face">${face}</span><span class="n2-person-name">${person.sos ? 'SOS · ' : ''}${person.hidden ? '<i class="fa-solid fa-eye-slash"></i> ' : ''}${esc(person.mine ? 'You' : person.name.split(' ')[0])}</span>${etaTag(person)}${homeTag(person)}`)
  d.type = 'button'
  d.title = person.name
  if (tok.set) d.style.setProperty('--ring', tok.color)
  d.addEventListener('click', (ev) => { ev.stopPropagation(); onClick() })
  return d
}

/** 1.5.1: a little house on the blip when someone is at one of their Holdings havens. */
function homeOf (person) {
  if (person.onRoad || !Number.isFinite(person.lat)) return null
  const api = game.modules.get('vtm-chronicle-phone-holdings')?.api
  if (typeof api?.havensOf !== 'function') return null
  const actorId = person.actorId ?? game.users.get(person.userId)?.character?.id
  if (!actorId) return null
  try { return api.havensOf(actorId).find(h => Number.isFinite(h.lat) && meters(h, person) <= 120) ?? null } catch { return null }
}
function homeTag (person) {
  const h = homeOf(person)
  return h ? `<span class="n2-person-home" title="${esc(`At ${h.name}`)}"><i class="fa-solid fa-house-chimney"></i></span>` : ''
}

/** "11:45" riding under a traveller's blip. */
function etaTag (person) {
  return person.onRoad && Number.isFinite(person.trip?.arriveAt) ? `<span class="n2-person-eta"><i class="fa-solid fa-flag-checkered"></i> ${esc(H.clockText(person.trip.arriveAt))}</span>` : ''
}

/** People together: one pile of faces, with the group's name or "Dez +2". */
function stackEl (stack, onClick) {
  const m = stack.members
  const g = m[0].group && m.every(p => p.group?.id === m[0].group.id) ? m[0].group : null
  const faces = m.slice(0, 3).map((p, i) => `<span class="n2-stack-face" style="--i:${i}${p.token?.set ? `;--ring:${p.token.color}` : ''}">${p.img ? `<img src="${esc(p.img)}" alt="">` : `<span>${esc((p.name || '?').charAt(0))}</span>`}</span>`).join('')
  const more = m.length > 3 ? `<span class="n2-stack-more">+${m.length - 3}</span>` : ''
  const first = m.find(p => p.mine) ? 'You' : m[0].name.split(' ')[0]
  const label = g?.name && m.length === g.members.length ? g.name : `${first} +${m.length - 1}`
  const cls = `n2-stack${m.some(p => p.onRoad) ? ' is-moving' : ''}${g ? ' is-group' : ''}${m.some(p => p.sos) ? ' is-sos' : ''}${m.every(p => p.hidden) ? ' is-hidden' : ''}`
  const d = el('button', cls, `<span class="n2-stack-faces" style="--n:${Math.min(3, m.length)}">${faces}${more}</span><span class="n2-person-name">${g ? '<i class="fa-solid fa-car-side"></i> ' : ''}${esc(label)}</span>${etaTag(m[0])}`)
  d.type = 'button'
  d.title = namesText(m.map(p => p.name), 6)
  d.addEventListener('click', (ev) => { ev.stopPropagation(); onClick() })
  return d
}

function glide (marker, to, ms = 1100) {
  const from = marker.getLngLat()
  if (reducedMotion()) { marker.setLngLat(to); return }
  const t0 = performance.now()
  marker._gliding = true
  const step = (now) => {
    const t = Math.min(1, (now - t0) / ms)
    const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
    marker.setLngLat([from.lng + (to[0] - from.lng) * e, from.lat + (to[1] - from.lat) * e])
    if (t < 1) requestAnimationFrame(step)
    else marker._gliding = false
  }
  requestAnimationFrame(step)
}

export function refreshPeople (inst) {
  if (!inst.map) return
  const show = prefs().people
  const people = show ? H.peopleList() : []
  const stacks = stacksOf(people)
  const seen = new Set()
  inst.markerOf = new Map()
  inst.stacks = new Map()
  for (const stack of stacks) {
    seen.add(stack.key)
    inst.stacks.set(stack.key, stack)
    const solo = stack.members.length === 1 ? stack.members[0] : null
    const sig = solo
      ? `${solo.name}|${solo.img}|${solo.mine}|${!!solo.sos}|${!!solo.offGrid}|${!!solo.hidden}|${solo.token?.set ? `${solo.token.style}${solo.token.color}` : ''}|${!!solo.onRoad}|${solo.trip?.arriveAt ?? ''}|${homeOf(solo)?.id ?? ''}`
      : `${stack.members.map(p => `${p.userId}${p.img}${p.token?.color ?? ''}${p.hidden ? 'h' : ''}`).join(',')}|${stack.members[0].group?.name ?? ''}|${!!stack.onRoad}|${stack.members[0].trip?.arriveAt ?? ''}`
    let m = inst.peopleMarkers.get(stack.key)
    if (m && m._sig !== sig) { m.remove(); inst.peopleMarkers.delete(stack.key); m = null }
    if (!m) {
      const canDrag = game.user.isGM || (solo && solo.userId === game.user.id)
      const centered = solo && solo.mine && !solo.sos && (!solo.token?.set || solo.token.style === 'dot')
      const elx = solo ? personEl(solo, () => showPerson(inst, solo.userId)) : stackEl(stack, () => showStack(inst, stack.key))
      m = new (ml().Marker)({ element: elx, anchor: centered ? 'center' : 'bottom', draggable: !!canDrag })
        .setLngLat([stack.lng, stack.lat]).addTo(inst.map)
      m._sig = sig
      m.getElement().style.zIndex = stack.members.some(p => p.sos) ? 30 : stack.members.some(p => p.mine) ? 25 : 20
      if (canDrag) {
        m.on('dragstart', () => { m._dragging = true })
        m.on('dragend', async () => {
          m._dragging = false
          const ll = m.getLngLat()
          const now = inst.stacks.get(stack.key) ?? stack
          // A pile moves together; a group moves as one anyway.
          const keys = [...new Set(now.members.map(p => p.group?.id ? p.group.members[0] : p.userId))]
          let label = ''
          for (const k of keys) {
            await H.setLocationFor(k, ll.lat, ll.lng, label, { via: game.user.isGM && k !== game.user.id ? 'gm' : 'moved' })
            if (!label) label = H.peopleList().find(p => p.userId === k)?.label ?? ''
          }
        })
      }
      inst.peopleMarkers.set(stack.key, m)
    } else if (!m._dragging && !m._gliding && !stack.onRoad) {
      const cur = m.getLngLat()
      if (Math.abs(cur.lat - stack.lat) > 1e-7 || Math.abs(cur.lng - stack.lng) > 1e-7) glide(m, [stack.lng, stack.lat])
    }
    for (const p of stack.members) inst.markerOf.set(p.userId, m)
  }
  for (const [id, m] of [...inst.peopleMarkers]) {
    if (seen.has(id)) continue
    m.remove()
    inst.peopleMarkers.delete(id)
  }
  if (inst.sheet.kind === 'person' && inst.personId) renderPersonSheet(inst, inst.personId, { keepState: true })
  if (inst.sheet.kind === 'stack' && inst.stackKey) {
    const st = inst.stacks.get(inst.stackKey)
    if (st) renderStackSheet(inst, st, { keepState: true })
    else closeSheet(inst)
  }
  renderTrail(inst)
  renderTripPill(inst)
  drawTrips(inst)
}

// ------------------------------------------------------------------ people on the road

const TRIP_SRC = 'n2-trips'
const TRIP_LAYERS = ['n2-trips-done', 'n2-trips-glow', 'n2-trips-line']

/** Glowing lines for everyone on the road; the part already travelled fades. Starts the frame loop. */
function drawTrips (inst) {
  const map = inst.map
  if (!map?.isStyleLoaded?.()) return
  const moving = prefs().people ? H.peopleList().filter(p => p.onRoad) : []
  if (!moving.length) {
    for (const id of TRIP_LAYERS) { try { if (map.getLayer(id)) map.removeLayer(id) } catch { /* ignore */ } }
    try { if (map.getSource(TRIP_SRC)) map.removeSource(TRIP_SRC) } catch { /* ignore */ }
    stopTripLoop(inst)
    return
  }
  if (!map.getSource(TRIP_SRC)) {
    map.addSource(TRIP_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({ id: 'n2-trips-done', type: 'line', source: TRIP_SRC, filter: ['==', ['get', 'part'], 'done'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.35, 'line-dasharray': [1, 1.6] } })
    map.addLayer({ id: 'n2-trips-glow', type: 'line', source: TRIP_SRC, filter: ['==', ['get', 'part'], 'left'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 14, 'line-blur': 9, 'line-opacity': 0.55 } })
    map.addLayer({ id: 'n2-trips-line', type: 'line', source: TRIP_SRC, filter: ['==', ['get', 'part'], 'left'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 4.5, 'line-opacity': 0.95 } })
  }
  updateTrips(inst)
  startTripLoop(inst)
}

/** One frame: travellers' blips and lines where the clock says they are. */
function updateTrips (inst) {
  const map = inst.map
  const src = map?.getSource?.(TRIP_SRC)
  if (!src) return
  const now = H.chronicleNow()
  const features = []
  const drawn = new Set()
  for (const t of H.travellers()) {
    const trip = t.trip
    const key = t.userId
    const m = inst.markerOf?.get(key)
    if (!m || drawn.has(trip.id)) continue
    drawn.add(trip.id)
    const path = trip.path?.length > 1 ? trip.path : [[trip.from?.lat, trip.from?.lng], [trip.to?.lat, trip.to?.lng]]
    const [done, left] = splitPath(path, progress(trip, now))
    const here = left[0]
    if (here && !m._dragging) m.setLngLat([here[1], here[0]])
    const tok = H.tokenFor(key)
    const color = tok.set ? tok.color : (key === game.user.id ? '#4d8dff' : '#f06a86')
    const ll = (pts) => pts.map(([a, b]) => [b, a])
    if (done.length > 1) features.push({ type: 'Feature', properties: { part: 'done', color }, geometry: { type: 'LineString', coordinates: ll(done) } })
    if (left.length > 1) features.push({ type: 'Feature', properties: { part: 'left', color }, geometry: { type: 'LineString', coordinates: ll(left) } })
  }
  src.setData({ type: 'FeatureCollection', features })
}

/** Smooth movement: about 30 updates a second while anyone is on the road and the map is open. */
function startTripLoop (inst) {
  if (inst.tripLoop) return
  let last = 0
  const step = (t) => {
    if (!inst.root.isConnected || !inst.tripLoop) { inst.tripLoop = null; return }
    if (t - last > 33) { last = t; updateTrips(inst) }
    inst.tripLoop = requestAnimationFrame(step)
  }
  inst.tripLoop = requestAnimationFrame(step)
}

function stopTripLoop (inst) {
  if (inst.tripLoop) cancelAnimationFrame(inst.tripLoop)
  inst.tripLoop = null
}

/** A player's own trip: "On the road to X, arrives 11:45", or how far ahead of the clock they are. */
function renderTripPill (inst) {
  let pill = inst.root.querySelector('.n2-trip-pill')
  const me = game.user.isGM ? null : H.peopleList().find(p => p.userId === game.user.id)
  let text = ''
  if (me?.onRoad) text = `<i class="fa-solid fa-route"></i><span>On the road to ${esc(me.trip.to?.label || 'your stop')} · arrives ${esc(H.clockText(me.trip.arriveAt))}</span>`
  else if (me?.ahead) text = `<i class="fa-solid fa-forward-fast"></i><span>You're ${me.ahead} min ahead of the others</span>`
  if (!text) { pill?.remove(); return }
  if (!pill) {
    pill = el('button', 'n2-trip-pill')
    pill.type = 'button'
    pill.addEventListener('click', () => showPerson(inst, game.user.id, { fly: true }))
    inst.root.append(pill)
  }
  if (pill.innerHTML !== text) pill.innerHTML = text
}

function timeAgo (at) { return H.timeAgo(at) }

/** A pile of people: who's here, and (GM) move them all or group them. */
function showStack (inst, key) {
  const stack = inst.stacks?.get(key)
  if (!stack) return
  clearPlace(inst)
  inst.stackKey = key
  inst.personId = null
  renderStackSheet(inst, stack)
}

function renderStackSheet (inst, stack, { keepState = false } = {}) {
  const m = stack.members
  const g = m[0].group && m.every(p => p.group?.id === m[0].group.id) && m.length === m[0].group.members.length ? m[0].group : null
  const wrap = el('div', 'n2-list')
  const head = el('div', 'n2-head')
  head.append(el('div', 'n2-head-text', `<h3>${esc(g?.name || `${m.length} people here`)}</h3><div class="n2-sub">${esc(m[0].onRoad ? m[0].label : (m.find(p => p.label)?.label || 'Together'))}${g ? ' · riding together' : ''}</div>`))
  head.append(button('n2-icon n2-close', '<i class="fa-solid fa-xmark"></i>', () => closeSheet(inst), 'Close'))
  wrap.append(head)
  if (game.user.isGM) {
    const acts = el('div', 'n2-actions')
    acts.append(button('n2-btn is-primary', '<i class="fa-solid fa-location-crosshairs"></i><span>Move all</span>', () => {
      inst.gmPick = 'moveAll'
      inst.gmPickKeys = [...new Set(m.map(p => p.group?.id ? p.group.members[0] : p.userId))]
      inst.root.classList.add('is-picking')
      closeSheet(inst)
      toast(inst, 'Tap the map where they all go')
    }))
    if (!g) acts.append(button('n2-btn', '<i class="fa-solid fa-car-side"></i><span>Ride together</span>', () => H.rideDialog?.(inst, m.map(p => p.userId))))
    else acts.append(button('n2-btn', '<i class="fa-solid fa-people-arrows"></i><span>Split up</span>', async () => { await H.splitGroup(g.id); toast(inst, 'They go their own ways'); refreshPeople(inst) }))
    wrap.append(acts)
  }
  if (m[0].onRoad && m[0].trip) wrap.append(el('div', 'n2-hint', `<i class="fa-solid fa-flag-checkered"></i><span>Arrives ${esc(H.clockText(m[0].trip.arriveAt))} at ${esc(m[0].trip.to?.label || 'their stop')}</span>`))
  wrap.append(el('div', 'n2-section', 'Here'))
  for (const p of m) {
    wrap.append(row('fa-solid fa-user', p.mine ? `${p.name} (you)` : p.name, [p.spc ? 'SPC' : '', p.hidden ? 'hidden from players' : '', p.group && !g ? `with ${p.group.name}` : ''].filter(Boolean).join(' · '), () => { inst.stackKey = null; showPerson(inst, p.userId) }, { img: p.img }))
  }
  if (keepState) setSheetBody(inst, wrap)
  else openSheet(inst, 'stack', wrap, 'half')
}

/** Text a place to another character (Messages). */
function sendPlaceSheet (inst, place) {
  const wrap = el('div', 'n2-list')
  const head = el('div', 'n2-head')
  head.append(el('div', 'n2-head-text', `<h3>Send ${esc(place.name || 'this place')}</h3><div class="n2-sub">It arrives as a message they can open in Maps</div>`))
  head.append(button('n2-icon n2-close', '<i class="fa-solid fa-xmark"></i>', () => renderPlaceSheet(inst, place), 'Back'))
  wrap.append(head)
  const targets = H.sendTargets?.() ?? []
  if (!targets.length) wrap.append(el('div', 'n2-empty is-left', 'Nobody else has a phone to send it to.'))
  for (const t of targets) {
    wrap.append(row('fa-solid fa-user', t.name, 'Send as a message', async () => {
      const sent = await H.sendPlace(t.actorId, place)
      toast(inst, sent ? `Sent to ${t.name}` : 'Not sent. Your phone may have no signal.')
      renderPlaceSheet(inst, place)
    }, { img: t.img }))
  }
  openSheet(inst, 'send', wrap, 'half')
}

export function showPerson (inst, userId, { fly = false } = {}) {
  const person = H.peopleList().find(p => p.userId === userId)
  if (!person) { toast(inst, "Can't see where they are."); return }
  clearPlace(inst)
  inst.personId = userId
  inst.stackKey = null
  if (fly) flyTo(inst, person, 16)
  renderPersonSheet(inst, userId)
}

function renderPersonSheet (inst, userId, { keepState = false } = {}) {
  const person = H.peopleList().find(p => p.userId === userId)
  if (!person) { if (inst.sheet.kind === 'person') closeSheet(inst); return }
  const wrap = el('div', 'n2-card')
  const peek = el('div', 'n2-peek')
  const head = el('div', 'n2-head is-person')
  const face = person.img ? `<img src="${esc(person.img)}" alt="">` : `<span>${esc(person.name.charAt(0))}</span>`
  const when = person.at ? timeAgo(person.at) : ''
  head.append(el('span', 'n2-head-face', face))
  head.append(el('div', 'n2-head-text', `<h3>${esc(person.mine ? `${person.name} (you)` : person.name)}</h3><div class="n2-sub">${esc([person.label, when].filter(Boolean).join(' · ') || 'Location shared')}</div>`))
  head.append(button('n2-icon n2-close', '<i class="fa-solid fa-xmark"></i>', () => closeSheet(inst), 'Close'))
  peek.append(head)
  if (person.sos) peek.append(el('div', 'n2-approx is-sos', '<i class="fa-solid fa-triangle-exclamation"></i> Sent an SOS from here.'))
  const actions = el('div', 'n2-actions')
  if (!person.mine) {
    const go = button('n2-btn is-primary', '<i class="fa-solid fa-diamond-turn-right"></i><span>Directions</span>', () => Dir.open(inst, { to: personAsPlace(person) }))
    actions.append(go)
    const me = myLocation()
    if (me) driveTime(inst, go, me, person)
  }
  if (game.user.isGM) {
    actions.append(button('n2-btn', '<i class="fa-solid fa-location-crosshairs"></i><span>Move</span>', () => H.pickPlaceFor(inst, person.userId, person.name)))
    actions.append(button('n2-btn', `<i class="fa-solid fa-eye${person.hidden ? '-slash' : ''}"></i><span>${person.hidden ? 'Show' : 'Hide'}</span>`, async () => { await H.setHidden(person.userId, !person.hidden); toast(inst, person.hidden ? 'Players can see them again' : 'Hidden from the players') }))
    if (person.group) actions.append(button('n2-btn', '<i class="fa-solid fa-person-walking-arrow-right"></i><span>Leave group</span>', async () => { await H.leaveGroup(person.userId); toast(inst, `${person.name} goes their own way`) }))
    else actions.append(button('n2-btn', '<i class="fa-solid fa-car-side"></i><span>Ride with…</span>', () => H.rideDialog?.(inst, [person.userId])))
  } else if (person.mine) actions.append(button('n2-btn', '<i class="fa-solid fa-arrows-up-down-left-right"></i><span>Move</span>', () => toast(inst, 'Drag the dot to move it, or tap a place and choose "I\'m here".')))
  peek.append(actions)
  wrap.append(peek)
  const rows = el('div', 'n2-infos')
  if (person.label) rows.append(infoRow('fa-solid fa-location-dot', esc(person.label)))
  if (person.onRoad && person.trip) rows.append(infoRow('fa-solid fa-flag-checkered', `Arrives ${esc(H.clockText(person.trip.arriveAt))}`))
  if (person.group) rows.append(infoRow('fa-solid fa-car-side', `Riding together: ${esc(namesText(person.group.members.filter(k => k !== person.userId).map(k => H.who?.(k)?.name)))}`))
  if (person.offGrid) rows.append(infoRow('fa-solid fa-eye-slash', 'Off the grid: only the Storyteller sees this.', { cls: 'is-dim' }))
  if (person.hidden && game.user.isGM) rows.append(infoRow('fa-solid fa-eye-slash', 'Hidden: only you see them.', { cls: 'is-dim' }))
  rows.append(infoRow('fa-solid fa-crosshairs', `${person.lat.toFixed(5)}, ${person.lng.toFixed(5)}`, { cls: 'is-dim' }))
  wrap.append(rows)
  if (keepState) setSheetBody(inst, wrap)
  else openSheet(inst, 'person', wrap, 'peek')
}

// ------------------------------------------------------------------ for directions.js and the GM panel

export const api = {
  myLocation,
  origin,
  savedItems,
  itemAsPlace,
  personAsPlace,
  openSheet,
  setSheetBody,
  setSheetState,
  closeSheet,
  showPlace,
  clearPlace,
  toast,
  flyTo,
  fitTo,
  row,
  infoRow,
  el,
  button,
  renderPlaceSheet,
  sheetPadding,
  showItem,
  showPerson,
  toggleLayers,
  refreshPeople,
  instances: live
}
Dir.setApp(api)
