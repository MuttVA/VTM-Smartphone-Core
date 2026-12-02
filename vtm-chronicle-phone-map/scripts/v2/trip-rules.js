/**
 * Nocturne Maps 2.0: trip timers. A trip runs against the shared chronicle clock instead of jumping
 * it: the traveller is "on the road" until the clock reaches their arrival time. The Storyteller can
 * land someone early ("Arrive now": they're ahead of the clock until it catches up) or skip the clock
 * to the next arrival. Pure, so Node can test it. Times are chronicle-clock milliseconds.
 *
 * A trip (user flag `vtm-chronicle-phone-map.trip`):
 * { id, status: 'asked'|'road'|'done'|'no', to: {lat, lng, label}, from: {lat, lng, label}, mode,
 *   duration (s), distance (m), path: [[lat, lng]...], departAt, arriveAt, early }
 */

import { pointAlong } from '../travel-rules.js'

/** At most `max` points along a route, evenly picked, ends kept, so it fits in a user flag. */
export function simplifyPath (path, max = 80) {
  const pts = (path ?? []).filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
  if (pts.length <= max) return pts.map(([a, b]) => [round6(a), round6(b)])
  const out = []
  for (let i = 0; i < max; i++) {
    const p = pts[Math.round(i * (pts.length - 1) / (max - 1))]
    out.push([round6(p[0]), round6(p[1])])
  }
  return out
}

const round6 = (n) => Math.round(n * 1e6) / 1e6

/** A trip that has started now: it leaves at `now` and arrives `duration` seconds later. */
export function startedTrip (trip, now) {
  return { ...trip, status: 'road', departAt: now, arriveAt: now + Math.max(0, Math.round(trip.duration ?? 0)) * 1000, early: false }
}

/** A trip the Storyteller finished early: they're there, ahead of the clock until it reaches arriveAt. */
export function arrivedEarly (trip, now) {
  const arriveAt = trip.status === 'road' && Number.isFinite(trip.arriveAt) ? trip.arriveAt : now + Math.max(0, Math.round(trip.duration ?? 0)) * 1000
  return { ...trip, status: 'done', departAt: trip.departAt ?? now, arriveAt, early: arriveAt > now }
}

export function isOnRoad (trip) {
  return trip?.status === 'road' && Number.isFinite(trip.arriveAt)
}

/** 0 at the start, 1 on arrival. */
export function progress (trip, now) {
  if (!isOnRoad(trip)) return trip?.status === 'done' ? 1 : 0
  const span = trip.arriveAt - trip.departAt
  if (span <= 0) return 1
  return Math.max(0, Math.min(1, (now - trip.departAt) / span))
}

/** Where the traveller is on the route now, as {lat, lng}, or null. */
export function positionOn (trip, now) {
  if (!isOnRoad(trip)) return null
  const path = trip.path?.length > 1 ? trip.path : [[trip.from?.lat, trip.from?.lng], [trip.to?.lat, trip.to?.lng]]
  const p = pointAlong(path, progress(trip, now))
  return p && Number.isFinite(p[0]) ? { lat: p[0], lng: p[1] } : null
}

/** True once the clock has reached the arrival time. */
export function isDue (trip, now) {
  return isOnRoad(trip) && now >= trip.arriveAt
}

/** Minutes this person is ahead of the clock after "Arrive now" (0 when they aren't). */
export function minutesAhead (trip, now) {
  if (trip?.status !== 'done' || !trip.early || !Number.isFinite(trip.arriveAt)) return 0
  return Math.max(0, Math.ceil((trip.arriveAt - now) / 60000))
}

/** The trips on the road, soonest arrival first. entries: [{ userId, name, trip }] */
export function onTheRoad (entries) {
  return (entries ?? []).filter(e => isOnRoad(e.trip)).sort((a, b) => a.trip.arriveAt - b.trip.arriveAt)
}

/** "in 25 min", "in 1 hr 5 min", "now" */
export function untilText (ms) {
  const min = Math.ceil(ms / 60000)
  if (min <= 0) return 'now'
  if (min < 60) return `in ${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return `in ${h} hr${m ? ` ${m} min` : ''}`
}

/** A route cut at fraction t: [travelled part, part still to go], both [[lat, lng]...]. */
export function splitPath (path, t) {
  const pts = (path ?? []).filter(p => Array.isArray(p) && Number.isFinite(p[0]))
  if (pts.length < 2) return [[], pts]
  if (t <= 0) return [[pts[0]], pts]
  if (t >= 1) return [pts, [pts.at(-1)]]
  const seg = []
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], (pts[i][1] - pts[i - 1][1]) * Math.cos(pts[i][0] * Math.PI / 180))
    seg.push(d)
    total += d
  }
  let want = total * t
  for (let i = 0; i < seg.length; i++) {
    if (want <= seg[i] || i === seg.length - 1) {
      const f = seg[i] ? want / seg[i] : 0
      const a = pts[i]
      const b = pts[i + 1]
      const cut = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
      return [[...pts.slice(0, i + 1), cut], [cut, ...pts.slice(i + 1)]]
    }
    want -= seg[i]
  }
  return [pts, [pts.at(-1)]]
}

/**
 * One route from several legs (A to B, B to C...): times and distances add up, the line joins,
 * steps follow each other. A missing leg makes the whole route missing (null).
 */
export function joinLegs (legs) {
  if (!legs?.length || legs.some(l => !l)) return null
  if (legs.length === 1) return legs[0]
  const geometry = []
  for (const l of legs) {
    const g = l.geometry ?? []
    geometry.push(...(geometry.length ? g.slice(1) : g))
  }
  return {
    ...legs[0],
    distance: legs.reduce((s, l) => s + (l.distance ?? 0), 0),
    duration: legs.reduce((s, l) => s + (l.duration ?? 0), 0),
    geometry,
    steps: legs.flatMap(l => l.steps ?? []),
    estimated: legs.some(l => l.estimated),
    legs: legs.length
  }
}
