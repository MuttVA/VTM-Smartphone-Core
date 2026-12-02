/**
 * Nocturne Maps 2.0: turning Geoapify answers into places, and merging every search source into
 * one ranked list. No Foundry, MapLibre or network in here, so tests can run it in Node.
 *
 * A place: { id, name, address, lat, lng, category, icon, precision, source, placeId?, osm?, tags? }
 *   precision  'exact'  the building or the business itself
 *              'approx' only the street (or a nearby point) is known
 *              'area'   a neighborhood, postcode or city
 */

import { categoryOf } from '../place-rules.js'

/** Category chips under the search bar: Geoapify Places categories, in order. */
export const CHIPS = [
  { id: 'restaurants', label: 'Restaurants', icon: 'fa-solid fa-utensils', cats: 'catering.restaurant,catering.fast_food,catering.food_court' },
  { id: 'coffee', label: 'Coffee', icon: 'fa-solid fa-mug-hot', cats: 'catering.cafe' },
  { id: 'bars', label: 'Bars', icon: 'fa-solid fa-martini-glass', cats: 'catering.bar,catering.pub,entertainment.nightclub,adult.nightclub' },
  { id: 'gas', label: 'Gas', icon: 'fa-solid fa-gas-pump', cats: 'service.vehicle.fuel' },
  { id: 'hotels', label: 'Hotels', icon: 'fa-solid fa-bed', cats: 'accommodation.hotel,accommodation.motel' },
  { id: 'casinos', label: 'Casinos', icon: 'fa-solid fa-dice', cats: 'adult.casino' },
  { id: 'groceries', label: 'Groceries', icon: 'fa-solid fa-basket-shopping', cats: 'commercial.supermarket,commercial.convenience' },
  { id: 'pharmacies', label: 'Pharmacies', icon: 'fa-solid fa-prescription-bottle-medical', cats: 'healthcare.pharmacy,commercial.health_and_beauty.pharmacy' },
  { id: 'hospitals', label: 'Hospitals', icon: 'fa-solid fa-hospital', cats: 'healthcare.hospital,healthcare.clinic_or_praxis' },
  { id: 'parking', label: 'Parking', icon: 'fa-solid fa-square-parking', cats: 'parking' },
  { id: 'atms', label: 'ATMs', icon: 'fa-solid fa-money-bill-wave', cats: 'service.financial.atm,service.financial.bank' },
  { id: 'bus', label: 'Bus stops', icon: 'fa-solid fa-bus', cats: 'public_transport.bus' },
  { id: 'police', label: 'Police', icon: 'fa-solid fa-shield-halved', cats: 'service.police' }
]

/** Geoapify category prefix to a label and icon; the longest matching prefix wins. */
const GEO_CATS = [
  ['catering.restaurant', 'Restaurant', 'fa-solid fa-utensils'],
  ['catering.fast_food', 'Fast food', 'fa-solid fa-burger'],
  ['catering.food_court', 'Food court', 'fa-solid fa-utensils'],
  ['catering.cafe', 'Coffee shop', 'fa-solid fa-mug-hot'],
  ['catering.bar', 'Bar', 'fa-solid fa-martini-glass'],
  ['catering.pub', 'Pub', 'fa-solid fa-beer-mug-empty'],
  ['catering.ice_cream', 'Ice cream', 'fa-solid fa-ice-cream'],
  ['catering', 'Food and drink', 'fa-solid fa-utensils'],
  ['adult.casino', 'Casino', 'fa-solid fa-dice'],
  ['adult.nightclub', 'Night club', 'fa-solid fa-music'],
  ['entertainment.nightclub', 'Night club', 'fa-solid fa-music'],
  ['entertainment.museum', 'Museum', 'fa-solid fa-building-columns'],
  ['entertainment.cinema', 'Movie theater', 'fa-solid fa-film'],
  ['entertainment.culture.theatre', 'Theater', 'fa-solid fa-masks-theater'],
  ['entertainment', 'Entertainment', 'fa-solid fa-star'],
  ['accommodation.hotel', 'Hotel', 'fa-solid fa-bed'],
  ['accommodation.motel', 'Motel', 'fa-solid fa-bed'],
  ['accommodation', 'Lodging', 'fa-solid fa-bed'],
  ['service.vehicle.fuel', 'Gas station', 'fa-solid fa-gas-pump'],
  ['service.financial.atm', 'ATM', 'fa-solid fa-money-bill-wave'],
  ['service.financial.bank', 'Bank', 'fa-solid fa-building-columns'],
  ['service.police', 'Police station', 'fa-solid fa-shield-halved'],
  ['service', 'Service', 'fa-solid fa-wrench'],
  ['healthcare.pharmacy', 'Pharmacy', 'fa-solid fa-prescription-bottle-medical'],
  ['commercial.health_and_beauty.pharmacy', 'Pharmacy', 'fa-solid fa-prescription-bottle-medical'],
  ['healthcare.hospital', 'Hospital', 'fa-solid fa-hospital'],
  ['healthcare', 'Clinic', 'fa-solid fa-house-medical'],
  ['commercial.supermarket', 'Grocery store', 'fa-solid fa-basket-shopping'],
  ['commercial.convenience', 'Convenience store', 'fa-solid fa-store'],
  ['commercial.shopping_mall', 'Shopping mall', 'fa-solid fa-bag-shopping'],
  ['commercial', 'Store', 'fa-solid fa-store'],
  ['parking', 'Parking', 'fa-solid fa-square-parking'],
  ['public_transport.bus', 'Bus stop', 'fa-solid fa-bus'],
  ['public_transport', 'Transit', 'fa-solid fa-train'],
  ['airport', 'Airport', 'fa-solid fa-plane'],
  ['tourism.attraction', 'Tourist attraction', 'fa-solid fa-camera'],
  ['tourism.sights', 'Sight', 'fa-solid fa-camera'],
  ['tourism', 'Tourism', 'fa-solid fa-camera'],
  ['education.university', 'University', 'fa-solid fa-graduation-cap'],
  ['education', 'School', 'fa-solid fa-school'],
  ['leisure.park', 'Park', 'fa-solid fa-tree'],
  ['leisure', 'Leisure', 'fa-solid fa-person-swimming'],
  ['sport.stadium', 'Stadium', 'fa-solid fa-futbol'],
  ['religion', 'Place of worship', 'fa-solid fa-church'],
  ['building', 'Building', 'fa-solid fa-building']
]

const BY_LENGTH = [...GEO_CATS].sort((a, b) => b[0].length - a[0].length)

/** { label, icon } for a list of Geoapify categories ("catering.restaurant.pizza", ...). */
export function geoCategory (categories = []) {
  const list = Array.isArray(categories) ? categories : [categories]
  // The first category Geoapify lists is the main one; within it, the most specific label wins.
  for (const c of list) {
    const hit = BY_LENGTH.find(([p]) => c === p || String(c).startsWith(p + '.'))
    if (hit && hit[0] !== 'building') return { label: hit[1], icon: hit[2] }
  }
  const any = list.map(c => BY_LENGTH.find(([p]) => c === p || String(c).startsWith(p + '.'))).find(Boolean)
  return any ? { label: any[1], icon: any[2] } : null
}

/**
 * How sure a geocoder result is of the spot. Never treats a street as exact.
 * A geocoder result: { result_type, rank: { confidence, match_type } }.
 */
export function precisionOf (r) {
  const type = r?.result_type
  const match = r?.rank?.match_type
  const conf = Number(r?.rank?.confidence ?? 0)
  if ((type === 'building' || type === 'amenity') && match !== 'match_by_street' && conf >= 0.8) return 'exact'
  if (type === 'building' || type === 'amenity' || type === 'street') return 'approx'
  return 'area'
}

const US_STATE = { Nevada: 'NV', California: 'CA', Arizona: 'AZ', Utah: 'UT' }
function tidyLine2 (r) {
  const state = r.state_code ? String(r.state_code).toUpperCase() : (US_STATE[r.state] ?? r.state ?? '')
  return [r.city || r.suburb || r.district || '', [state, r.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
}

/** One Geoapify geocoder result (format=json) as a place. */
export function fromGeoapify (r) {
  const lat = Number(r?.lat)
  const lng = Number(r?.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const precision = precisionOf(r)
  const street = [r.housenumber, r.street].filter(Boolean).join(' ')
  const isNamed = !!r.name && r.name !== street && r.result_type === 'amenity'
  const cat = isNamed ? (geoCategory(r.category ? [r.category] : r.categories) ?? { label: 'Place', icon: 'fa-solid fa-location-dot' }) : null
  const name = isNamed ? r.name : (street || r.name || r.address_line1 || 'Dropped pin')
  const line2 = tidyLine2(r)
  const address = isNamed ? [street, line2].filter(Boolean).join(', ') : line2
  const label = precision === 'area'
    ? { label: r.result_type === 'postcode' ? 'ZIP code' : 'Area', icon: 'fa-solid fa-map' }
    : cat ?? { label: precision === 'exact' ? 'Address' : 'Street', icon: precision === 'exact' ? 'fa-solid fa-house' : 'fa-solid fa-road' }
  return {
    id: r.place_id ? `geo-${r.place_id}` : `geo-${lat.toFixed(5)},${lng.toFixed(5)}`,
    name,
    address,
    lat,
    lng,
    category: label.label,
    icon: label.icon,
    precision,
    street,
    placeId: r.place_id ?? null,
    source: 'geoapify'
  }
}

/** One Geoapify Places feature (GeoJSON) as a place. */
export function fromGeoapifyFeature (f) {
  const p = f?.properties ?? {}
  const lat = Number(p.lat ?? f?.geometry?.coordinates?.[1])
  const lng = Number(p.lon ?? f?.geometry?.coordinates?.[0])
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const cat = geoCategory(p.categories) ?? { label: 'Place', icon: 'fa-solid fa-location-dot' }
  const street = [p.housenumber, p.street].filter(Boolean).join(' ')
  const name = p.name || p.brand || p.operator || cat.label
  const extras = p.datasource?.raw ?? {}
  return {
    id: p.place_id ? `geo-${p.place_id}` : `geo-${lat.toFixed(5)},${lng.toFixed(5)}`,
    name,
    named: !!(p.name || p.brand),
    address: [street, tidyLine2(p)].filter(Boolean).join(', '),
    lat,
    lng,
    category: extras.cuisine ? `${cat.label} · ${String(extras.cuisine).split(';')[0].replace(/_/g, ' ')}` : cat.label,
    icon: cat.icon,
    precision: 'exact',
    placeId: p.place_id ?? null,
    tags: extras,
    distance: Number.isFinite(p.distance) ? p.distance : undefined,
    source: 'geoapify'
  }
}

/** A Photon place (from place-rules fromPhoton) gets a precision too. */
export function withPhotonPrecision (place, feature) {
  if (!place) return null
  const p = feature?.properties ?? {}
  const t = p.type
  const precision = (t === 'house' || (p.osm_key && p.osm_key !== 'highway' && p.osm_key !== 'place' && p.osm_key !== 'boundary')) ? 'exact'
    : t === 'street' || p.osm_key === 'highway' ? 'approx' : 'area'
  return { ...place, precision, source: 'photon' }
}

/** "3570 las vegas blvd" looks like an address; "bellagio" doesn't. */
export function looksLikeAddress (q) {
  return /^\s*\d+[a-z]?\s+\S/i.test(String(q ?? ''))
}

const norm = s => String(s ?? '').toLowerCase()
  .replace(/\bsouth\b/g, 's').replace(/\bnorth\b/g, 'n').replace(/\beast\b/g, 'e').replace(/\bwest\b/g, 'w')
  .replace(/\bboulevard\b/g, 'blvd').replace(/\bstreet\b/g, 'st').replace(/\bavenue\b/g, 'ave').replace(/\bdrive\b/g, 'dr').replace(/\broad\b/g, 'rd').replace(/\bparkway\b/g, 'pkwy')
  .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** 0..1: how well the typed words match a name (and its address). */
export function textScore (q, name, address = '') {
  const words = norm(q).split(' ').filter(Boolean)
  if (!words.length) return 0
  const hay = norm(name)
  const full = `${hay} ${norm(address)}`
  if (hay === norm(q)) return 1
  if (hay.startsWith(norm(q))) return 0.92
  let hits = 0
  for (const w of words) {
    if (new RegExp(`(^| )${w}`).test(hay)) hits += 1
    else if (new RegExp(`(^| )${w}`).test(full)) hits += 0.7
  }
  return 0.85 * hits / words.length
}

/** Same place from two sources: same name nearby, or the same street address. */
function sameSpot (a, b, dist) {
  const d = dist(a, b)
  if (norm(a.name) === norm(b.name) && d < 150) return true
  const sa = norm(a.street || (a.precision === 'exact' && a.category === 'Address' ? a.name : ''))
  const sb = norm(b.street || (b.precision === 'exact' && b.category === 'Address' ? b.name : ''))
  return !!sa && sa === sb && d < 250
}

/**
 * One ranked list from every source.
 *   q        what was typed
 *   sources  { local: [places of your own: saved, chronicle, people], geo: [], photon: [] }
 *   near     { lat, lng } to rank closer places first (or null)
 *   dist     (a, b) => metres
 */
const MINOR = /\b(bus stop|parking|gift|platform|entrance|atm)\b/i

export function mergeResults (q, { local = [], geo = [], photon = [] } = {}, { near = null, dist, limit = 8 } = {}) {
  const addressy = looksLikeAddress(q)
  const scored = []
  const add = (place, boost) => {
    if (!place) return
    let s = textScore(q, place.name, place.address)
    if (place.source === 'geoapify' && /^\d/.test(String(place.name))) s = Math.max(s, textScore(q, `${place.name} ${place.address}`))
    if (s <= 0.2 && place.source !== 'geoapify') return
    s += boost
    // Of two equally good matches, the shorter name is usually the landmark ("Bellagio" before "Bellagio Buffet").
    s += 0.06 * (1 - Math.min(1, Math.max(0, String(place.name).length - String(q).length) / 30))
    if (place.precision === 'exact') s += 0.15
    if (place.precision === 'area') s -= 0.3
    // A stop, car park or gift shop named after a landmark should not beat the landmark itself.
    if (MINOR.test(String(place.category ?? '')) && !MINOR.test(String(q))) s -= 0.2
    if (near && dist) s -= Math.min(0.5, dist(near, place) / 40000)
    scored.push({ ...place, score: s })
  }
  for (const p of local) add(p, 0.6)
  for (const p of geo) add(p, addressy ? 0.4 : 0.05)
  for (const p of photon) add(p, addressy ? -0.1 : 0.2)
  scored.sort((a, b) => b.score - a.score)
  const out = []
  for (const p of scored) {
    const twin = out.find(o => sameSpot(o, p, dist))
    if (twin) {
      // Keep the better-placed one, but borrow a missing name or address from the twin.
      if (twin.precision !== 'exact' && p.precision === 'exact') Object.assign(twin, { lat: p.lat, lng: p.lng, precision: 'exact' })
      if (!twin.address && p.address) twin.address = p.address
      continue
    }
    out.push(p)
    if (out.length >= limit) break
  }
  return out
}

/** The text under a place's name on a suggestion row or card. */
export function placeSubtitle (place) {
  // Free (Overpass) results carry the category inside their address too: show each part once.
  const parts = [place.category, ...String(place.address ?? '').split(' · ')].map(x => String(x ?? '').trim()).filter(Boolean)
  return [...new Set(parts)].join(' · ')
}

/** Falls back to the OSM categories when a feature from the vector map is tapped. */
export function categoryOfMapFeature (props = {}) {
  const cls = props.class
  const sub = props.subclass
  const tries = [['amenity', sub], ['shop', sub], ['tourism', sub], ['leisure', sub], ['amenity', cls], ['shop', cls], ['tourism', cls]]
  for (const [k, v] of tries) {
    if (!v) continue
    const c = categoryOf(k, v)
    if (c && c.label !== 'Place' && c.label.toLowerCase() !== String(v).replace(/_/g, ' ')) return c
  }
  return categoryOf('amenity', sub || cls)
}

/** The OSM values each chip covers, for the POIs already drawn on the map (OpenMapTiles poi layer). */
export const TILE_KINDS = {
  restaurants: ['restaurant', 'fast_food', 'food_court'],
  coffee: ['cafe'],
  bars: ['bar', 'pub', 'nightclub', 'biergarten'],
  gas: ['fuel'],
  hotels: ['hotel', 'motel', 'hostel', 'guest_house'],
  casinos: ['casino', 'adult_gaming_centre'],
  groceries: ['supermarket', 'convenience', 'grocery'],
  pharmacies: ['pharmacy', 'chemist'],
  hospitals: ['hospital', 'clinic'],
  parking: ['parking'],
  atms: ['atm', 'bank'],
  bus: ['bus_stop'],
  police: ['police']
}

/**
 * The places of one chip among map-tile POI features (no network, instant), one per name and spot.
 * features: [{ properties: {name, class, subclass}, geometry: {coordinates: [lng, lat]} }]
 */
export function placesFromTiles (chip, features) {
  const kinds = TILE_KINDS[chip?.id]
  if (!kinds) return []
  const seen = new Set()
  const out = []
  for (const f of features ?? []) {
    const p = f?.properties ?? {}
    if (!kinds.includes(p.subclass) && !kinds.includes(p.class)) continue
    const [lng, lat] = f?.geometry?.coordinates ?? []
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
    const name = p['name:en'] || p.name || p.name_en || ''
    const twin = `${name.toLowerCase()}|${lat.toFixed(4)},${lng.toFixed(4)}`
    if (seen.has(twin)) continue
    seen.add(twin)
    const cat = categoryOf('amenity', p.subclass) ?? { label: chip.label, icon: chip.icon }
    const label = cat.label === 'Place' ? chip.label.replace(/s$/, '') : cat.label
    out.push({
      id: `tile-${lat.toFixed(5)},${lng.toFixed(5)}`,
      name: name || label,
      named: !!name,
      address: '',
      lat,
      lng,
      category: label,
      icon: cat.icon && cat.label !== 'Place' ? cat.icon : chip.icon,
      precision: 'exact',
      source: 'tiles'
    })
  }
  return out
}
