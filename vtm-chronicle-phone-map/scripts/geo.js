/**
 * Maps 1.0.0: the free OpenStreetMap services, called straight from each player's browser.
 *
 *   Photon (komoot)          search as you type, real places and addresses, kept near the city
 *   Nominatim                fallback search, and "what's here?" for a tapped spot (1 request/second)
 *   Overpass                 category chips (Restaurants, Gas...), a place's hours/phone/website, bus stops
 *   OSRM (FOSSGIS servers)   real street routes for driving and walking, with turn-by-turn steps
 *
 * No API keys. Every call has a timeout, a small in-memory cache, and a fallback, so a slow or
 * blocked service never freezes the app: routes fall back to estimates, search to Nominatim.
 */

import { fromPhoton, fromNominatim, fromOverpass, overpassForChip, overpassBusStops } from './place-rules.js'
import { estimateRoute, haversine } from './travel-rules.js'

const LOG = 'vtm-chronicle-phone-map |'
const cache = new Map()
const CACHE_MAX = 400

function remember (key, value) {
  cache.set(key, value)
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value)
  return value
}

async function getJSON (url, { timeout = 8000, method = 'GET', body = null, headers = {} } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await fetch(url, { method, body, headers, signal: ctrl.signal })
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

// ------------------------------------------------------------------ search

let lastNominatim = 0
async function nominatimSlot () {
  const wait = Math.max(0, 1050 - (Date.now() - lastNominatim))
  if (wait) await new Promise(resolve => setTimeout(resolve, wait))
  lastNominatim = Date.now()
}

/**
 * Real places for a typed query. box = [west, south, east, north] keeps it in the city;
 * near = {lat, lng} ranks closer places first.
 */
export async function searchPlaces (query, { box = null, near = null, limit = 8 } = {}) {
  const q = String(query ?? '').trim()
  if (!q) return []
  const key = `s|${q.toLowerCase()}|${box?.map(n => n.toFixed(2)).join(',')}|${near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : ''}`
  if (cache.has(key)) return cache.get(key)
  try {
    const params = new URLSearchParams({ q, limit: String(limit), lang: 'en' })
    if (box) params.set('bbox', box.join(','))
    if (near) { params.set('lat', near.lat.toFixed(5)); params.set('lon', near.lng.toFixed(5)) }
    const data = await getJSON(`https://photon.komoot.io/api/?${params}`, { timeout: 6000 })
    const places = (data?.features ?? []).map(fromPhoton).filter(Boolean)
    return remember(key, places)
  } catch (err) {
    console.warn(LOG, 'Photon search failed, trying Nominatim', err?.message ?? err)
  }
  try {
    await nominatimSlot()
    const params = new URLSearchParams({ format: 'jsonv2', addressdetails: '1', extratags: '1', limit: String(limit), q })
    if (box) { params.set('viewbox', box.join(',')); params.set('bounded', '1') }
    const data = await getJSON(`https://nominatim.openstreetmap.org/search?${params}`, { timeout: 8000 })
    return remember(key, (data ?? []).map(fromNominatim).filter(Boolean))
  } catch (err) {
    console.warn(LOG, 'Nominatim search failed', err?.message ?? err)
    return []
  }
}

/** What's at a tapped spot: the nearest address (and the building's name, if it has one). */
export async function reverseGeocode (lat, lng) {
  const key = `r|${lat.toFixed(4)},${lng.toFixed(4)}`
  if (cache.has(key)) return cache.get(key)
  try {
    await nominatimSlot()
    const params = new URLSearchParams({ format: 'jsonv2', addressdetails: '1', extratags: '1', zoom: '18', lat: lat.toFixed(6), lon: lng.toFixed(6) })
    const data = await getJSON(`https://nominatim.openstreetmap.org/reverse?${params}`, { timeout: 7000 })
    const place = fromNominatim(data)
    return remember(key, place)
  } catch (err) {
    console.warn(LOG, 'Reverse lookup failed', err?.message ?? err)
    return null
  }
}

// ---------------------------------------------------------------- overpass

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']

async function overpass (ql, timeout = 15000) {
  const key = `o|${ql}`
  if (cache.has(key)) return cache.get(key)
  let lastErr = null
  for (const url of OVERPASS) {
    try {
      const data = await getJSON(url, { method: 'POST', body: new URLSearchParams({ data: ql }), timeout })
      return remember(key, data?.elements ?? [])
    } catch (err) { lastErr = err }
  }
  throw lastErr ?? new Error('Overpass unavailable')
}

/** The named places of one chip inside box [south, west, north, east]. */
export async function chipPlaces (chip, box) {
  const els = await overpass(overpassForChip(chip, box, chip.id === 'bus' ? 120 : 80))
  return els.map(el => fromOverpass(el, { allowNameless: ['bus', 'parking', 'atms', 'gas'].includes(chip.id), fallbackLabel: chip.label.replace(/s$/, '') })).filter(Boolean)
}

/** A place's own OSM tags (hours, phone, website, cuisine) by id. */
export async function placeTags (osm) {
  if (!osm?.type || !osm?.id) return {}
  try {
    const els = await overpass(`[out:json][timeout:10];${osm.type}(${Number(osm.id)});out tags 1;`, 10000)
    return els[0]?.tags ?? {}
  } catch (err) {
    console.warn(LOG, 'Place details failed', err?.message ?? err)
    return {}
  }
}

/** The nearest real bus stop to a point, or null. */
export async function nearestBusStop (pt) {
  try {
    const els = await overpass(overpassBusStops(pt), 9000)
    let best = null
    for (const el of els) {
      if (!Number.isFinite(el.lat)) continue
      const d = haversine(pt, { lat: el.lat, lng: el.lon })
      if (!best || d < best.d) best = { d, name: el.tags?.name || el.tags?.ref || 'Bus stop', lat: el.lat, lng: el.lon }
    }
    return best ? { name: best.name, lat: best.lat, lng: best.lng } : null
  } catch (err) {
    console.warn(LOG, 'Bus stop lookup failed', err?.message ?? err)
    return null
  }
}

// ----------------------------------------------------------------- routing

const ROUTERS = {
  car: ['https://routing.openstreetmap.de/routed-car/route/v1/driving', 'https://router.project-osrm.org/route/v1/driving'],
  walk: ['https://routing.openstreetmap.de/routed-foot/route/v1/driving']
}

/**
 * A real street route. mode 'car' or 'walk'. Returns
 * { distance (m), duration (s), geometry [[lat, lng]...], steps [...], estimated: false }
 * or, when no router answers, a straight-line estimate with estimated: true.
 */
export async function route (from, to, mode = 'car') {
  const key = `rt|${mode}|${from.lat.toFixed(5)},${from.lng.toFixed(5)}|${to.lat.toFixed(5)},${to.lng.toFixed(5)}`
  if (cache.has(key)) return cache.get(key)
  const coords = `${from.lng.toFixed(6)},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(6)}`
  for (const base of ROUTERS[mode] ?? ROUTERS.car) {
    try {
      const data = await getJSON(`${base}/${coords}?overview=full&geometries=geojson&steps=true`, { timeout: 9000 })
      const r = data?.routes?.[0]
      if (data?.code !== 'Ok' || !r) throw new Error(data?.code ?? 'no route')
      const steps = (r.legs ?? []).flatMap(l => l.steps ?? []).map(s => ({
        distance: s.distance,
        duration: s.duration,
        name: s.name,
        ref: s.ref,
        maneuver: { type: s.maneuver?.type, modifier: s.maneuver?.modifier, bearing_after: s.maneuver?.bearing_after, exit: s.maneuver?.exit }
      }))
      return remember(key, {
        distance: r.distance,
        duration: r.duration,
        geometry: (r.geometry?.coordinates ?? []).map(([lng, lat]) => [lat, lng]),
        steps,
        estimated: false
      })
    } catch (err) {
      console.warn(LOG, `Routing (${mode}) failed at ${base}`, err?.message ?? err)
    }
  }
  // Not cached: try the real router again next time.
  return estimateRoute(from, to, mode)
}

/** For tests: forget everything cached. */
export function clearGeoCache () { cache.clear() }
