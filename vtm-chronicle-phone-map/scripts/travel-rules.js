/**
 * Maps 1.0.0: travel maths with no Foundry, Leaflet or network in it (so tests can run it in Node).
 *
 *   MODES            car, bus, walk and Celerity, with their labels and icons
 *   haversine        straight-line metres between two points
 *   estimateRoute    a stand-in route when the routing service can't be reached
 *   busPlan          a bus trip estimated from the real street route (walk to stop, wait, ride, walk)
 *   celerityPlan     the walking route at Kindred speed: walking time / (1 + Celerity dots)
 *   formatDuration   "7 min", "1 hr 12 min"; formatDistance "0.4 mi", "500 ft"
 *   stepText         "Turn left onto Fremont St" from a routing step
 */

export const MODES = {
  car: { label: 'Car', icon: 'fa-solid fa-car', verb: 'Drive' },
  bus: { label: 'Bus', icon: 'fa-solid fa-bus', verb: 'Bus' },
  walk: { label: 'Walk', icon: 'fa-solid fa-person-walking', verb: 'Walk' },
  celerity: { label: 'Celerity', icon: 'fa-solid fa-bolt', verb: 'Run' }
}
export const MODE_ORDER = ['car', 'bus', 'walk', 'celerity']

/** Metres per second. Car is only used when the router can't be reached (the router has its own). */
export const SPEED = {
  walk: 1.35, // about 3 mph
  car: 11.5, // about 26 mph average across city streets at night
  bus: 5.6 // about 12.5 mph, stops included
}
/** How much longer a street route is than a straight line, on average, in a gridded city. */
export const DETOUR = 1.3

/** Bus assumptions. Night service runs less often, so the wait is longer. */
export const BUS = {
  waitDay: 8 * 60,
  waitNight: 12 * 60,
  // a bus is slower than a car on the same streets: stops, boarding, lights
  rideFactor: 1.85,
  rideExtra: 60,
  // when no stop could be found: the walk to and from a stop
  walkGuess: 5 * 60,
  // further than this from a stop, walking there isn't "taking the bus"
  maxStopWalk: 1200,
  // under this, the bus isn't worth it
  minTrip: 900
}

export function haversine (a, b) {
  const R = 6371008.8
  const toRad = d => d * Math.PI / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

/** A route made up from a straight line, when the routing service is down. `estimated` marks it. */
export function estimateRoute (from, to, mode = 'walk') {
  const distance = haversine(from, to) * DETOUR
  const speed = mode === 'car' ? SPEED.car : SPEED.walk
  return {
    distance,
    duration: distance / speed + (mode === 'car' && distance > 300 ? 90 : 0),
    geometry: [[from.lat, from.lng], [to.lat, to.lng]],
    steps: [],
    estimated: true
  }
}

/**
 * A bus trip on the real street route. `car` is the driving route (or an estimate); `stops`
 * (optional) are the nearest real stops to each end, `{ from: {name, lat, lng}, to: {...} }`.
 * Returns null when the trip is too short for a bus to make sense.
 */
export function busPlan (car, from, to, { stops = null, night = true } = {}) {
  if (!car || car.distance < BUS.minTrip) return null
  const walkLeg = (a, b) => (a && b ? (haversine(a, b) * DETOUR) / SPEED.walk : BUS.walkGuess)
  const boardStop = stops?.from && haversine(from, stops.from) <= BUS.maxStopWalk ? stops.from : null
  const leaveStop = stops?.to && haversine(to, stops.to) <= BUS.maxStopWalk ? stops.to : null
  const walkTo = boardStop ? walkLeg(from, boardStop) : BUS.walkGuess
  const walkFrom = leaveStop ? walkLeg(leaveStop, to) : BUS.walkGuess
  const wait = night ? BUS.waitNight : BUS.waitDay
  const ride = car.duration * BUS.rideFactor + BUS.rideExtra
  return {
    distance: car.distance,
    duration: walkTo + wait + ride + walkFrom,
    parts: { walkTo, wait, ride, walkFrom },
    boardStop,
    leaveStop,
    geometry: car.geometry,
    estimated: true
  }
}

/** Kindred speed: walking time / (1 + dots). No Celerity, no plan. */
export function celerityPlan (walk, dots) {
  const n = Math.max(0, Math.min(10, Math.round(Number(dots) || 0)))
  if (!walk || n < 1) return null
  return {
    distance: walk.distance,
    duration: walk.duration / (1 + n),
    dots: n,
    factor: 1 + n,
    geometry: walk.geometry,
    steps: walk.steps,
    estimated: !!walk.estimated
  }
}

export function formatDuration (seconds) {
  const s = Math.max(0, Number(seconds) || 0)
  if (s < 60) return s < 30 ? '< 1 min' : '1 min'
  const mins = Math.round(s / 60)
  if (mins < 60) return `${mins} min`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h >= 24) {
    const d = Math.floor(h / 24)
    const hh = h % 24
    return hh ? `${d} d ${hh} hr` : `${d} d`
  }
  return m ? `${h} hr ${m} min` : `${h} hr`
}

/** US units, like the real app in Las Vegas. */
export function formatDistance (metres) {
  const m = Math.max(0, Number(metres) || 0)
  const feet = m * 3.28084
  if (feet < 1000) return `${Math.max(10, Math.round(feet / 10) * 10)} ft`
  const miles = m / 1609.344
  return `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`
}

const TURN = {
  left: 'left', right: 'right', 'slight left': 'slight left', 'slight right': 'slight right',
  'sharp left': 'sharp left', 'sharp right': 'sharp right', uturn: 'U-turn', straight: 'straight'
}

/** One routing step (OSRM's shape) as a sentence. */
export function stepText (step) {
  const m = step?.maneuver ?? {}
  const type = m.type ?? ''
  const mod = m.modifier ?? ''
  const name = step?.name || step?.ref || ''
  const onto = name ? ` onto ${name}` : ''
  const on = name ? ` on ${name}` : ''
  switch (type) {
    case 'depart': return `Head ${headingWord(m.bearing_after)}${on}`
    case 'arrive': return mod === 'left' ? 'Your destination is on the left' : mod === 'right' ? 'Your destination is on the right' : 'Arrive at your destination'
    case 'roundabout':
    case 'rotary': return `At the roundabout, take exit ${m.exit ?? 1}${onto}`
    case 'merge': return `Merge${onto}`
    case 'on ramp': return `Take the ramp${onto}`
    case 'off ramp': return `Take the exit${onto}`
    case 'fork': return `Keep ${mod.includes('left') ? 'left' : 'right'} at the fork${onto}`
    case 'end of road': return `At the end of the road, turn ${TURN[mod] ?? mod}${onto}`
    case 'continue':
    case 'new name': return mod === 'straight' || !mod ? `Continue${onto}` : `Continue ${TURN[mod] ?? mod}${onto}`
    default:
      if (mod === 'uturn') return `Make a U-turn${onto}`
      if (mod === 'straight') return `Continue straight${onto}`
      return `Turn ${TURN[mod] ?? mod}${onto}`.replace(/\s+/g, ' ').trim()
  }
}

export function stepIcon (step) {
  const m = step?.maneuver ?? {}
  if (m.type === 'arrive') return 'fa-solid fa-flag-checkered'
  if (m.type === 'depart') return 'fa-solid fa-location-arrow'
  if (m.type === 'roundabout' || m.type === 'rotary') return 'fa-solid fa-rotate-right'
  const mod = m.modifier ?? ''
  if (mod === 'uturn') return 'fa-solid fa-arrow-rotate-left'
  if (mod.includes('left')) return 'fa-solid fa-arrow-turn-up fa-flip-horizontal'
  if (mod.includes('right')) return 'fa-solid fa-arrow-turn-up'
  return 'fa-solid fa-arrow-up'
}

function headingWord (bearing) {
  if (!Number.isFinite(bearing)) return 'out'
  const dirs = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']
  return dirs[Math.round(((bearing % 360) + 360) % 360 / 45) % 8]
}

/**
 * Turns routing steps into short rows, merging tiny "continue" hops so the list reads like the real
 * app's. Each row: { text, icon, distance }.
 */
export function stepRows (steps = []) {
  const rows = []
  for (const s of steps) {
    const type = s?.maneuver?.type
    const text = stepText(s)
    const last = rows.at(-1)
    if (last && (type === 'new name' || (type === 'continue' && (s.maneuver?.modifier ?? 'straight') === 'straight')) && last.type !== 'arrive') {
      last.distance += s.distance ?? 0
      continue
    }
    rows.push({ text, icon: stepIcon(s), distance: s.distance ?? 0, type })
  }
  return rows
}

/** Celerity dots from a wod5e actor's data (system.disciplines.celerity.value), or 0. */
export function celerityDots (actorData) {
  const d = actorData?.system?.disciplines?.celerity
  const v = Number(d?.value)
  return Number.isFinite(v) && v > 0 ? Math.min(10, Math.round(v)) : 0
}

/** Is it night at this Date's hour (8 PM to 6 AM)? Night buses run less often. */
export function isNight (date) {
  const h = date instanceof Date ? date.getHours() : 22
  return h >= 20 || h < 6
}

/** Positions along a polyline at fraction t (0..1), for animating a trip. */
export function pointAlong (latlngs, t) {
  if (!latlngs?.length) return null
  if (latlngs.length === 1 || t <= 0) return latlngs[0]
  if (t >= 1) return latlngs.at(-1)
  const seg = []
  let total = 0
  for (let i = 1; i < latlngs.length; i++) {
    const d = haversine({ lat: latlngs[i - 1][0], lng: latlngs[i - 1][1] }, { lat: latlngs[i][0], lng: latlngs[i][1] })
    seg.push(d)
    total += d
  }
  let want = total * t
  for (let i = 0; i < seg.length; i++) {
    if (want <= seg[i] || i === seg.length - 1) {
      const f = seg[i] ? want / seg[i] : 0
      const a = latlngs[i]
      const b = latlngs[i + 1]
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
    }
    want -= seg[i]
  }
  return latlngs.at(-1)
}
