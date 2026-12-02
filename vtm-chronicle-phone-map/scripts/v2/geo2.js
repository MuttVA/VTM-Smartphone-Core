/**
 * Nocturne Maps 2.0: Geoapify (one key, set by the GM) for addresses, nearby places, place details
 * and routes, with the free keyless services (geo.js) as the fallback for every call.
 *
 * Every call: a timeout, an optional AbortSignal (typing a new letter cancels the old search),
 * a small in-memory cache, and no retry storms. A bad key or a spent daily quota switches this
 * client to the free services for the rest of the session and says so once.
 */

import { fromGeoapify, fromGeoapifyFeature, withPhotonPrecision, CHIPS } from './search-rules.js'
import { fromPhoton, CHIPS as OSM_CHIPS } from '../place-rules.js'
import * as Free from '../geo.js'
import { estimateRoute, haversine } from '../travel-rules.js'

const LOG = 'vtm-chronicle-phone-map |'
const API = 'https://api.geoapify.com'
const cache = new Map()
const CACHE_MAX = 500

let keyGetter = () => ''
let onProblem = () => {}
let disabled = null // why Geoapify is off for this session, or null
export const usage = { calls: 0, since: Date.now() }

/** getKey: () => string; problem: (message) => void, called once when Geoapify stops working. */
export function configure ({ getKey, problem } = {}) {
  if (getKey) keyGetter = getKey
  if (problem) onProblem = problem
}

export function hasKey () {
  return !disabled && !!String(keyGetter() ?? '').trim()
}

/** For the GM panel: is Geoapify on, and if not, why. */
export function status () {
  if (disabled) return { on: false, why: disabled }
  if (!String(keyGetter() ?? '').trim()) return { on: false, why: 'No Geoapify key set' }
  return { on: true, calls: usage.calls }
}

/** After the GM pastes a new key. */
export function reset () { disabled = null; cache.clear() }

function remember (key, value) {
  cache.set(key, value)
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value)
  return value
}

function stop (why) {
  if (disabled) return
  disabled = why
  console.warn(LOG, `Geoapify off for this session: ${why}`)
  try { onProblem(why) } catch { /* ignore */ }
}

async function gx (path, params, { signal = null, timeout = 7000 } = {}) {
  const key = String(keyGetter() ?? '').trim()
  if (!key || disabled) throw new Error('geoapify-off')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  const onAbort = () => ctrl.abort()
  signal?.addEventListener?.('abort', onAbort)
  try {
    const qs = new URLSearchParams({ ...params, apiKey: key })
    usage.calls++
    const res = await fetch(`${API}${path}?${qs}`, { signal: ctrl.signal })
    if (res.status === 401 || res.status === 403) { stop('The Geoapify key was refused'); throw new Error(`${res.status}`) }
    if (res.status === 429) { stop("Geoapify's daily limit is used up"); throw new Error('429') }
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener?.('abort', onAbort)
  }
}

const aborted = (err) => err?.name === 'AbortError' || err?.message === 'aborted'
const box4 = (box) => box ? `rect:${box.map(n => Number(n).toFixed(4)).join(',')}` : null
const bias = (near) => near ? `proximity:${near.lng.toFixed(5)},${near.lat.toFixed(5)}` : null

// ------------------------------------------------------------------ search

/**
 * Addresses and places as you type, from Geoapify. box = [west, south, east, north].
 * full = true runs the full geocoder (better for a whole address, used on Enter).
 */
export async function geocode (q, { box = null, near = null, signal = null, full = false, limit = 6 } = {}) {
  const text = String(q ?? '').trim()
  if (!text || !hasKey()) return []
  const key = `g|${full}|${text.toLowerCase()}|${box?.join(',')}|${near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : ''}`
  if (cache.has(key)) return cache.get(key)
  const params = { text, format: 'json', limit: String(limit), lang: 'en' }
  if (box) params.filter = box4(box)
  if (near) params.bias = bias(near)
  try {
    const data = await gx(full ? '/v1/geocode/search' : '/v1/geocode/autocomplete', params, { signal, timeout: 6000 })
    return remember(key, (data?.results ?? []).map(fromGeoapify).filter(Boolean))
  } catch (err) {
    if (!aborted(err) && err.message !== 'geoapify-off') console.warn(LOG, 'Geoapify search failed', err?.message ?? err)
    return []
  }
}

/** Names and landmarks from Photon (free), with a precision on each. */
export async function photon (q, { box = null, near = null, signal = null, limit = 6 } = {}) {
  const text = String(q ?? '').trim()
  if (!text) return []
  const key = `p|${text.toLowerCase()}|${box?.join(',')}`
  if (cache.has(key)) return cache.get(key)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 6000)
  const onAbort = () => ctrl.abort()
  signal?.addEventListener?.('abort', onAbort)
  try {
    const params = new URLSearchParams({ q: text, limit: String(limit), lang: 'en' })
    if (box) params.set('bbox', box.join(','))
    if (near) { params.set('lat', near.lat.toFixed(5)); params.set('lon', near.lng.toFixed(5)) }
    const res = await fetch(`https://photon.komoot.io/api/?${params}`, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`${res.status}`)
    const data = await res.json()
    return remember(key, (data?.features ?? []).map(f => withPhotonPrecision(fromPhoton(f), f)).filter(Boolean))
  } catch (err) {
    if (!aborted(err)) console.warn(LOG, 'Photon search failed', err?.message ?? err)
    return []
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener?.('abort', onAbort)
  }
}

/** What's at a spot: the building's address (Geoapify), else Nominatim. */
export async function reverse (lat, lng) {
  const key = `r|${lat.toFixed(5)},${lng.toFixed(5)}`
  if (cache.has(key)) return cache.get(key)
  if (hasKey()) {
    try {
      const data = await gx('/v1/geocode/reverse', { lat: lat.toFixed(6), lon: lng.toFixed(6), format: 'json', lang: 'en', limit: '1' }, { timeout: 6000 })
      const place = fromGeoapify(data?.results?.[0])
      if (place) return remember(key, place)
    } catch (err) {
      if (err.message !== 'geoapify-off') console.warn(LOG, 'Geoapify reverse failed', err?.message ?? err)
    }
  }
  const p = await Free.reverseGeocode(lat, lng)
  return p ? remember(key, { ...p, precision: p.address ? 'approx' : 'area', source: 'nominatim' }) : null
}

// ------------------------------------------------------------------ places

/** Real places of one chip around a point, nearest first. radius in metres. */
export async function nearby (chip, center, { radius = 1500, limit = 60, signal = null } = {}) {
  if (!hasKey()) {
    // Keyless: Overpass, in a box about the same size.
    const d = radius / 111000
    const box = [center.lat - d, center.lng - d * 1.25, center.lat + d, center.lng + d * 1.25]
    const legacy = OSM_CHIPS.find(c => c.id === chip.id)
    if (!legacy) return []
    try { return (await Free.chipPlaces(legacy, box)).map(p => ({ ...p, precision: 'exact' })) } catch { return [] }
  }
  const key = `n|${chip.id}|${center.lat.toFixed(3)},${center.lng.toFixed(3)}|${radius}`
  if (cache.has(key)) return cache.get(key)
  try {
    const data = await gx('/v2/places', {
      categories: chip.cats,
      filter: `circle:${center.lng.toFixed(5)},${center.lat.toFixed(5)},${Math.round(radius)}`,
      bias: bias(center),
      limit: String(limit),
      lang: 'en'
    }, { signal, timeout: 9000 })
    return remember(key, (data?.features ?? []).map(fromGeoapifyFeature).filter(Boolean))
  } catch (err) {
    if (!aborted(err) && err.message !== 'geoapify-off') console.warn(LOG, 'Geoapify places failed', err?.message ?? err)
    return []
  }
}

/** Opening hours, phone and website for a place. Returns OSM-style tags ({} when unknown). */
export async function details (place) {
  if (!place) return {}
  const key = `d|${place.placeId ?? place.id}`
  if (cache.has(key)) return cache.get(key)
  if (place.placeId && hasKey()) {
    try {
      const data = await gx('/v2/place-details', { id: place.placeId, features: 'details', lang: 'en' }, { timeout: 8000 })
      const p = data?.features?.[0]?.properties ?? {}
      const raw = p.datasource?.raw ?? {}
      return remember(key, {
        ...raw,
        opening_hours: p.opening_hours ?? raw.opening_hours,
        phone: p.contact?.phone ?? raw.phone ?? raw['contact:phone'],
        website: p.website ?? raw.website ?? raw['contact:website'],
        cuisine: (p.catering?.cuisine ?? raw.cuisine) || undefined
      })
    } catch (err) {
      if (err.message !== 'geoapify-off') console.warn(LOG, 'Geoapify details failed', err?.message ?? err)
    }
  }
  if (place.tags && Object.keys(place.tags).length) return remember(key, place.tags)
  if (place.osm) return remember(key, await Free.placeTags(place.osm))
  return {}
}

// ----------------------------------------------------------------- routing

/**
 * A real street route, mode 'car' or 'walk':
 * { distance (m), duration (s), geometry [[lat, lng]...], steps [{ text, distance, duration }], estimated }
 */
export async function route (from, to, mode = 'car') {
  const key = `rt|${mode}|${from.lat.toFixed(5)},${from.lng.toFixed(5)}|${to.lat.toFixed(5)},${to.lng.toFixed(5)}`
  if (cache.has(key)) return cache.get(key)
  if (hasKey()) {
    try {
      const data = await gx('/v1/routing', {
        waypoints: `${from.lat.toFixed(6)},${from.lng.toFixed(6)}|${to.lat.toFixed(6)},${to.lng.toFixed(6)}`,
        mode: mode === 'walk' ? 'walk' : 'drive',
        lang: 'en',
        format: 'geojson'
      }, { timeout: 9000 })
      const f = data?.features?.[0]
      if (!f) throw new Error('no route')
      const lines = f.geometry?.type === 'MultiLineString' ? f.geometry.coordinates.flat() : (f.geometry?.coordinates ?? [])
      const steps = (f.properties?.legs ?? []).flatMap(l => l.steps ?? []).map(s => ({
        text: s.instruction?.text ?? '',
        distance: s.distance,
        duration: s.time
      }))
      return remember(key, {
        distance: f.properties.distance,
        duration: f.properties.time,
        geometry: lines.map(([lng, lat]) => [lat, lng]),
        steps,
        estimated: false,
        source: 'geoapify'
      })
    } catch (err) {
      if (err.message !== 'geoapify-off') console.warn(LOG, `Geoapify routing (${mode}) failed`, err?.message ?? err)
    }
  }
  try {
    const r = await Free.route(from, to, mode)
    if (r && !r.estimated) return remember(key, r)
    return r
  } catch {
    return estimateRoute(from, to, mode)
  }
}

/** The nearest real bus stop to a point, or null. */
export async function nearestBusStop (pt) {
  if (hasKey()) {
    const bus = CHIPS.find(c => c.id === 'bus')
    const stops = bus ? await nearby(bus, pt, { radius: 600, limit: 10 }) : []
    let best = null
    for (const s of stops) {
      const d = haversine(pt, s)
      if (!best || d < best.d) best = { d, name: s.named ? s.name : 'Bus stop', lat: s.lat, lng: s.lng }
    }
    if (best) return { name: best.name, lat: best.lat, lng: best.lng }
  }
  return Free.nearestBusStop(pt)
}

export function clearCache () { cache.clear() }
