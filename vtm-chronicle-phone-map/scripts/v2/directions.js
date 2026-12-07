/**
 * Nocturne Maps 2.0: directions. Car, Bus, Walk and Celerity times side by side, the route on the
 * map, steps, and Go.
 *
 * Go starts a trip timer on the shared clock (trip-rules.js): the traveller is on the road until the
 * clock reaches their arrival time. A player's Go asks the Storyteller first (bridge.js).
 */

import * as G from './geo2.js'
import { simplifyPath, isOnRoad, joinLegs } from './trip-rules.js'
import { namesText } from './people-rules.js'
import { MODES, MODE_ORDER, BUS, haversine, busPlan, celerityPlan, celerityDots, formatDuration, formatDistance, stepRows, isNight } from '../travel-rules.js'

let H = null
let A = null
export function setHost (host) { H = host }
export function setApp (app) { A = app }

const esc = s => H.esc(s)
const SRC = 'n2-route'

function chronicleNow () {
  try {
    const cal = game.modules.get('vtm-chronicle-phone-calendar')
    const d = cal?.active ? cal.api?.getCurrentDate?.() : null
    return d instanceof Date ? d : new Date()
  } catch { return new Date() }
}

function arriveText (seconds) {
  const cal = game.modules.get('vtm-chronicle-phone-calendar')
  const at = new Date(chronicleNow().getTime() + seconds * 1000)
  try { if (cal?.active && cal.api?.formatTime) return cal.api.formatTime(at) } catch { /* fall through */ }
  return at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

const label = (p) => p?.name === 'Dropped pin' ? ((p.address || '').split(',')[0] || 'Dropped pin') : (p?.name || p?.label || 'Somewhere')

/** Who would travel: { id, name, actor } for a player or an SPC the trip starts from. */
function travellerOf (dir) {
  const id = dir?.from?.userId
  const w = id ? H.who?.(id) : null
  return w ? { id: w.key, name: w.name, actor: w.actor } : null
}
/** Celerity: a group goes at its slowest member's pace. */
function dotsFor (dir) {
  const t = travellerOf(dir)
  if (!t) return 0
  const party = H.partyOf?.(t.id) ?? [t.id]
  const dots = party.map(k => H.who?.(k)?.actor).map(a => a ? celerityDots(a) : 0)
  return dots.length ? Math.min(...dots) : 0
}
function canMove (userId) { return game.user.isGM || userId === game.user.id }

function youEndpoint () {
  const me = A.myLocation()
  return me ? { ...me, name: 'Your location', userId: game.user.id, isYou: true } : null
}

// ------------------------------------------------------------------ open and close

export function open (inst, { from = null, to = null } = {}) {
  const start = from ?? youEndpoint() ?? (game.user.isGM ? firstPerson() : null)
  inst.dir = { from: start, to, stops: [], mode: inst.lastMode ?? 'car', res: {}, token: 0, fitted: false, stepsOpen: false, picking: null }
  A.clearPlace(inst)
  inst.root.classList.add('is-dir')
  render(inst)
  compute(inst)
}

function firstPerson () {
  const p = H.peopleList()[0]
  return p ? { lat: p.lat, lng: p.lng, name: p.name, userId: p.userId, img: p.img } : null
}

export function close (inst) {
  inst.dir = null
  inst.root.classList.remove('is-dir', 'is-picking')
  clearRoute(inst)
}

// ------------------------------------------------------------------ routes

async function compute (inst) {
  const dir = inst.dir
  if (!dir) return
  const token = ++dir.token
  dir.res = {}
  dir.fitted = false
  clearRoute(inst)
  render(inst)
  if (!dir.from || !dir.to) return
  const { from, to } = dir
  const live = () => inst.dir === dir && dir.token === token
  const update = () => { if (live()) { render(inst); draw(inst) } }
  if (haversine(from, to) < 1000 && !inst.lastMode) dir.mode = 'walk'
  // Stops on the way: one route per leg, joined (A to B, B to C...).
  const pts = [from, ...dir.stops.filter(Boolean), to]
  const via = (mode) => Promise.all(pts.slice(1).map((p, i) => G.route(pts[i], p, mode))).then(joinLegs)
  const carP = via('car').then(r => { if (live()) { dir.res.car = r; update() } return r })
  const walkP = via('walk').then(r => { if (live()) { dir.res.walk = r; dir.res.celerity = celerityPlan(r, dotsFor(dir)); update() } return r })
  const car = await carP
  await walkP
  if (!live()) return
  if (!car || car.distance < BUS.minTrip) { dir.res.bus = null; update(); return }
  // The estimate shows at once; real stop names are added if they arrive within a few seconds.
  const night = isNight(chronicleNow())
  dir.res.bus = busPlan(car, from, to, { night })
  update()
  const cap = (p) => Promise.race([p, new Promise(resolve => setTimeout(() => resolve(null), 6000))]).catch(() => null)
  const [a, b] = await Promise.all([cap(G.nearestBusStop(from)), cap(G.nearestBusStop(to))])
  if (!live() || (!a && !b)) return
  dir.res.bus = busPlan(car, from, to, { stops: { from: a, to: b }, night })
  update()
}

// ------------------------------------------------------------------ the route on the map

function clearRoute (inst) {
  const map = inst.map
  for (const id of ['n2-route-walk', 'n2-route-line', 'n2-route-casing']) { try { if (map.getLayer(id)) map.removeLayer(id) } catch { /* ignore */ } }
  for (const id of [SRC, `${SRC}-walk`]) { try { if (map.getSource(id)) map.removeSource(id) } catch { /* ignore */ } }
  for (const m of inst.routeMarkers ?? []) m.remove()
  inst.routeMarkers = []
}

/** After a look change the style is new: put the route back. */
export function redraw (inst) { if (inst.dir) draw(inst) }

function line (coords) { return { type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} } }

function draw (inst) {
  const dir = inst.dir
  const map = inst.map
  if (!dir?.from || !dir?.to || !map.isStyleLoaded?.()) { if (dir) setTimeout(() => inst.dir === dir && draw(inst), 250); return }
  clearRoute(inst)
  const r = dir.res[dir.mode]
  const geom = r?.geometry?.length > 1 ? r.geometry : null
  const color = dir.mode === 'celerity' ? '#c0122f' : '#1a73e8'
  if (geom) {
    map.addSource(SRC, { type: 'geojson', data: line(geom.map(([lat, lng]) => [lng, lat])) })
    const dashed = dir.mode === 'walk' || dir.mode === 'celerity'
    if (!dashed) map.addLayer({ id: 'n2-route-casing', type: 'line', source: SRC, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0b4bb3', 'line-width': 9 } })
    map.addLayer({
      id: 'n2-route-line',
      type: 'line',
      source: SRC,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: dashed ? { 'line-color': color, 'line-width': 5, 'line-dasharray': dir.mode === 'walk' ? [0.1, 2] : [2, 1.4] } : { 'line-color': color, 'line-width': 6 }
    })
    if (dir.mode === 'bus' && r) {
      const legs = []
      if (r.boardStop) legs.push([[dir.from.lng, dir.from.lat], [r.boardStop.lng, r.boardStop.lat]])
      if (r.leaveStop) legs.push([[r.leaveStop.lng, r.leaveStop.lat], [dir.to.lng, dir.to.lat]])
      if (legs.length) {
        map.addSource(`${SRC}-walk`, { type: 'geojson', data: { type: 'FeatureCollection', features: legs.map(line) } })
        map.addLayer({ id: 'n2-route-walk', type: 'line', source: `${SRC}-walk`, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#1a73e8', 'line-width': 5, 'line-dasharray': [0.1, 2] } })
      }
      for (const stop of [r.boardStop, r.leaveStop]) {
        if (!stop) continue
        const e = A.el('div', 'n2-poi is-bus', '<i class="fa-solid fa-bus"></i>')
        e.title = stop.name
        inst.routeMarkers.push(new window.maplibregl.Marker({ element: e }).setLngLat([stop.lng, stop.lat]).addTo(map))
      }
    }
  }
  const startEl = A.el('div', 'n2-route-start')
  inst.routeMarkers.push(new window.maplibregl.Marker({ element: startEl }).setLngLat([dir.from.lng, dir.from.lat]).addTo(map))
  dir.stops.forEach((st, i) => {
    if (!st) return
    const e = A.el('div', 'n2-stop-mark', String(i + 1))
    e.title = label(st)
    inst.routeMarkers.push(new window.maplibregl.Marker({ element: e }).setLngLat([st.lng, st.lat]).addTo(map))
  })
  const endEl = A.el('div', 'n2-pin', '<span class="n2-pin-head"><i class="fa-solid fa-circle"></i></span>')
  inst.routeMarkers.push(new window.maplibregl.Marker({ element: endEl, anchor: 'bottom' }).setLngLat([dir.to.lng, dir.to.lat]).addTo(map))
  if (!dir.fitted && (geom || r === undefined)) {
    dir.fitted = !!geom
    const pts = (geom ?? [[dir.from.lat, dir.from.lng], [dir.to.lat, dir.to.lng]]).map(([lat, lng]) => ({ lat, lng }))
    A.fitTo(inst, pts)
  }
}

// ------------------------------------------------------------------ the sheet

const getEp = (dir, which) => typeof which === 'number' ? dir.stops[which] : dir[which]
function setEp (dir, which, p) { if (typeof which === 'number') dir.stops[which] = p; else dir[which] = p }

function endpointRow (inst, which) {
  const dir = inst.dir
  const p = getEp(dir, which)
  const isStop = typeof which === 'number'
  const dot = which === 'from' ? '<span class="n2-ep-dot is-from"></span>' : isStop ? `<span class="n2-ep-dot is-stop">${which + 1}</span>` : '<span class="n2-ep-dot is-to"><i class="fa-solid fa-location-dot"></i></span>'
  const text = p ? esc(label(p)) : `<span class="n2-dim">${which === 'from' ? 'Choose a starting point' : isStop ? 'Choose a stop' : 'Choose a destination'}</span>`
  const b = A.button(`n2-ep${dir.picking === which ? ' is-picking' : ''}`, `${dot}<span class="n2-ep-text">${text}</span>`, () => chooseEndpoint(inst, which), which === 'from' ? 'Start' : isStop ? `Stop ${which + 1}` : 'Destination')
  if (!isStop) return b
  const line = A.el('div', 'n2-ep-line')
  line.append(b, A.button('n2-icon n2-ep-x', '<i class="fa-solid fa-xmark"></i>', () => { dir.stops.splice(which, 1); compute(inst) }, 'Remove stop'))
  return line
}

function addStop (inst) {
  const dir = inst.dir
  if (dir.stops.length >= 3) return
  dir.stops.push(null)
  chooseEndpoint(inst, dir.stops.length - 1)
}

function chooseEndpoint (inst, which) {
  const dir = inst.dir
  const wrap = A.el('div', 'n2-list')
  const head = A.el('div', 'n2-head')
  const isStop = typeof which === 'number'
  head.append(A.el('div', 'n2-head-text', `<h3>${which === 'from' ? 'Start from' : isStop ? `Stop ${which + 1} on the way` : 'Go to'}</h3>`))
  head.append(A.button('n2-icon n2-close', '<i class="fa-solid fa-arrow-left"></i>', () => { if (isStop && !dir.stops[which]) dir.stops.splice(which, 1); render(inst) }, 'Back'))
  wrap.append(head)
  const set = (p) => { setEp(dir, which, p); dir.picking = null; inst.root.classList.remove('is-picking'); compute(inst) }
  const you = youEndpoint()
  if (you) wrap.append(A.row('fa-solid fa-location-crosshairs', 'Your location', you.label || '', () => set(you)))
  for (const p of H.peopleList()) {
    if (p.mine) continue
    wrap.append(A.row('fa-solid fa-user', p.name, p.label || '', () => set({ lat: p.lat, lng: p.lng, name: p.name, userId: which === 'from' && game.user.isGM ? p.userId : null, img: p.img }), { img: p.img }))
  }
  for (const item of A.savedItems(inst).slice(0, 12)) wrap.append(A.row(H.itemIcon(item), item.label || H.itemLabel(item), item.address || '', () => set(A.itemAsPlace(item)), { color: H.itemColor(item) }))
  wrap.append(A.row('fa-solid fa-hand-pointer', 'Choose on the map', 'Tap anywhere on the map', () => {
    dir.picking = which
    inst.root.classList.add('is-picking')
    A.setSheetState(inst, 'peek')
    render(inst)
    A.toast(inst, `Tap the map to set the ${which === 'from' ? 'start' : isStop ? 'stop' : 'destination'}`)
  }))
  A.setSheetBody(inst, wrap)
  A.setSheetState(inst, 'half')
}

/** A map tap while choosing an endpoint. Returns true when it was used. */
export function onMapClick (inst, e) {
  const dir = inst.dir
  if (dir?.picking == null) return false
  const which = dir.picking
  const p = { lat: e.lngLat.lat, lng: e.lngLat.lng, name: 'Dropped pin', address: '' }
  setEp(dir, which, p)
  dir.picking = null
  inst.root.classList.remove('is-picking')
  compute(inst)
  G.reverse(p.lat, p.lng).then(r => {
    if (!r || getEp(dir, which) !== p) return
    p.name = r.precision === 'exact' ? r.name : r.name ? `Near ${r.name}` : 'Dropped pin'
    p.address = r.address
    render(inst)
  })
  return true
}

function modeAvailable (dir, mode) { return mode !== 'celerity' || dotsFor(dir) > 0 }

function modesRow (inst) {
  const dir = inst.dir
  const row = A.el('div', 'n2-modes')
  if (!modeAvailable(dir, dir.mode)) dir.mode = 'car'
  for (const mode of MODE_ORDER) {
    if (!modeAvailable(dir, mode)) continue
    const r = dir.res[mode]
    const time = !dir.from || !dir.to ? '' : r === undefined ? '<i class="fa-solid fa-circle-notch fa-spin"></i>' : r === null ? '–' : esc(formatDuration(r.duration))
    row.append(A.button(`n2-mode${dir.mode === mode ? ' is-on' : ''} is-${mode}`, `<i class="${MODES[mode].icon}"></i><span>${time}</span>`, () => {
      dir.mode = mode
      inst.lastMode = mode
      dir.fitted = false
      render(inst)
      draw(inst)
    }, MODES[mode].label))
  }
  return row
}

export function render (inst) {
  const dir = inst.dir
  if (!dir) return
  const wrap = A.el('div', 'n2-card n2-dir')
  const peek = A.el('div', 'n2-peek')
  const top = A.el('div', 'n2-dir-top')
  top.append(A.button('n2-icon', '<i class="fa-solid fa-arrow-left"></i>', () => { close(inst); A.closeSheet(inst) }, 'Close directions'))
  const eps = A.el('div', 'n2-eps')
  eps.append(endpointRow(inst, 'from'))
  dir.stops.forEach((_, i) => eps.append(endpointRow(inst, i)))
  eps.append(endpointRow(inst, 'to'))
  top.append(eps)
  top.append(A.button('n2-icon', '<i class="fa-solid fa-arrow-right-arrow-left fa-rotate-90"></i>', () => { const { from, to } = dir; dir.from = to?.userId || to?.isYou ? to : (to ? { ...to, userId: null } : null); dir.to = from; dir.stops.reverse(); compute(inst) }, 'Swap'))
  peek.append(top)
  if (dir.from && dir.to && dir.stops.length < 3) peek.append(A.button('n2-add-stop', '<i class="fa-solid fa-plus"></i><span>Add stop</span>', () => addStop(inst), 'Add a stop on the way'))
  peek.append(modesRow(inst))
  wrap.append(peek)

  const r = dir.res[dir.mode]
  const body = A.el('div', 'n2-dir-body')
  if (!dir.from || !dir.to) {
    body.append(A.el('div', 'n2-empty', dir.from ? 'Choose where to go.' : 'Choose who is travelling, or a starting point.'))
  } else if (r === undefined) {
    body.append(A.el('div', 'n2-pending', '<i class="fa-solid fa-circle-notch fa-spin"></i> Finding the best route…'))
  } else if (r === null) {
    body.append(A.el('div', 'n2-empty', dir.mode === 'bus' ? 'Too close for the bus. Walking is quicker.' : dir.mode === 'celerity' ? 'This character has no Celerity.' : 'No route found.'))
  } else {
    const sum = A.el('div', 'n2-dir-sum', `<div class="n2-dir-time"><b>${esc(formatDuration(r.duration))}</b> <span>(${esc(formatDistance(r.distance))})</span></div>`)
    const notes = []
    if (dir.mode === 'car') notes.push(r.estimated ? 'Estimated: the route service is unreachable' : 'Fastest route, usual traffic')
    if (dir.mode === 'walk') notes.push(r.estimated ? 'Estimated walking time' : 'Walking route')
    if (dir.mode === 'bus') notes.push('Estimate: RTC night service, from the street route')
    if (dir.mode === 'celerity') notes.push(`Celerity ${'●'.repeat(r.dots)}${'○'.repeat(Math.max(0, 5 - r.dots))} · ${r.factor}× walking pace`)
    notes.push(`Arrive ${arriveText(r.duration)}`)
    sum.append(A.el('div', 'n2-sub', esc(notes.join(' · '))))
    body.append(sum)
    if (dir.mode === 'bus' && r.parts) {
      const legs = A.el('div', 'n2-legs')
      const leg = (icon, text) => A.el('div', 'n2-leg', `<i class="${icon}"></i><span>${esc(text)}</span>`)
      legs.append(leg('fa-solid fa-person-walking', `Walk ${formatDuration(r.parts.walkTo)}${r.boardStop ? ` to ${r.boardStop.name}` : ' to the nearest stop'}`))
      legs.append(leg('fa-regular fa-clock', `Wait about ${formatDuration(r.parts.wait)}`))
      legs.append(leg('fa-solid fa-bus', `Ride ${formatDuration(r.parts.ride)}${r.leaveStop ? `, get off at ${r.leaveStop.name}` : ''}`))
      legs.append(leg('fa-solid fa-person-walking', `Walk ${formatDuration(r.parts.walkFrom)} to ${label(dir.to)}`))
      body.append(legs)
    }
    const actions = A.el('div', 'n2-actions')
    const traveller = travellerOf(dir)
    const go = A.button('n2-btn is-primary', `<i class="fa-solid fa-location-arrow"></i><span>${game.user.isGM ? 'Go' : 'Go (ask the Storyteller)'}</span>`, () => startTrip(inst))
    if (!traveller || !canMove(traveller.id)) {
      go.disabled = true
      go.title = game.user.isGM ? 'Start from a character to move them' : 'Start from your own location to travel'
    } else if (isOnRoad(H.tripOf?.(traveller.id))) {
      go.disabled = true
      go.innerHTML = '<i class="fa-solid fa-route"></i><span>Already on the road</span>'
    }
    actions.append(go)
    body.append(actions)
    const steps = stepList(r)
    if (steps.length) {
      body.append(A.el('div', 'n2-section', 'Steps'))
      const ol = A.el('ol', 'n2-steps')
      for (const s of steps) {
        const li = A.el('li', '', `<i class="${esc(s.icon)}"></i><div><span>${esc(s.text)}</span>${s.distance > 5 && s.type !== 'arrive' ? `<small>${esc(formatDistance(s.distance))}</small>` : ''}</div>`)
        ol.append(li)
      }
      body.append(ol)
    }
  }
  wrap.append(body)
  const wasDir = inst.sheet.kind === 'directions'
  if (wasDir) A.setSheetBody(inst, wrap)
  else A.openSheet(inst, 'directions', wrap, 'half')
}

/** Rows for the step list, from Geoapify's ready-made sentences or OSRM's maneuvers. */
function stepList (r) {
  if (!r?.steps?.length) return []
  if (r.steps[0].text !== undefined) {
    return r.steps.filter(s => s.text).map(s => ({ text: s.text, distance: s.distance ?? 0, icon: stepIconFromText(s.text), type: /arrive|destination/i.test(s.text) ? 'arrive' : '' }))
  }
  return stepRows(r.steps)
}

function stepIconFromText (t) {
  if (/destination|arrive/i.test(t)) return 'fa-solid fa-flag-checkered'
  if (/u-turn/i.test(t)) return 'fa-solid fa-arrow-rotate-left'
  if (/roundabout/i.test(t)) return 'fa-solid fa-rotate-right'
  if (/\bleft\b/i.test(t)) return 'fa-solid fa-arrow-turn-up fa-flip-horizontal'
  if (/\bright\b/i.test(t)) return 'fa-solid fa-arrow-turn-up'
  if (/^(head|walk|drive)/i.test(t)) return 'fa-solid fa-location-arrow'
  return 'fa-solid fa-arrow-up'
}

// ------------------------------------------------------------------ go

async function startTrip (inst) {
  const dir = inst.dir
  const r = dir?.res?.[dir.mode]
  const traveller = travellerOf(dir)
  if (!dir || !r || !traveller || !canMove(traveller.id)) return
  const geom = r.geometry?.length > 1 ? r.geometry : [[dir.from.lat, dir.from.lng], [dir.to.lat, dir.to.lng]]
  const trip = {
    to: { lat: dir.to.lat, lng: dir.to.lng, label: label(dir.to) },
    from: { lat: dir.from.lat, lng: dir.from.lng, label: label(dir.from) },
    mode: dir.mode,
    duration: Math.round(r.duration),
    distance: Math.round(r.distance),
    path: simplifyPath(geom, 120),
    via: dir.stops.filter(Boolean).map(label)
  }
  const party = H.partyOf?.(traveller.id) ?? [traveller.id]
  const name = party.length > 1 ? namesText(party.map(k => H.who?.(k)?.name)) : traveller.name
  if (!game.user.isGM) {
    const sent = await H.requestTrip?.(trip)
    A.toast(inst, sent ? 'Asked the Storyteller. You\'ll set off when they say yes.' : 'No Storyteller is online to approve the trip.')
    return
  }
  // The Storyteller's Go starts the timer; the shared clock does not jump.
  const t = await H.startTripFor(traveller.id, trip)
  close(inst)
  A.closeSheet(inst)
  A.toast(inst, `${name} ${party.length > 1 ? 'are' : 'is'} on the road. Arrives ${H.clockText(t.arriveAt)}.`)
}
