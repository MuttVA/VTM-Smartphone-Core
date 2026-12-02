/**
 * Maps 1.0.0: turning OpenStreetMap answers (Photon, Nominatim, Overpass) into places the app shows.
 * No Foundry, Leaflet or network in here, so tests can run it in Node.
 *
 * A place: { id, name, lat, lng, category, icon, address, tags, osm: { type, id } | null, source }
 */

/** Category chips under the search bar, in order. `q` is the Overpass filter (one or more, OR'd). */
export const CHIPS = [
  { id: 'restaurants', label: 'Restaurants', icon: 'fa-solid fa-utensils', q: ['["amenity"~"^(restaurant|fast_food|food_court)$"]'] },
  { id: 'coffee', label: 'Coffee', icon: 'fa-solid fa-mug-hot', q: ['["amenity"="cafe"]'] },
  { id: 'bars', label: 'Bars', icon: 'fa-solid fa-martini-glass', q: ['["amenity"~"^(bar|pub|nightclub|biergarten)$"]'] },
  { id: 'casinos', label: 'Casinos', icon: 'fa-solid fa-dice', q: ['["amenity"="casino"]', '["leisure"="adult_gaming_centre"]'] },
  { id: 'hotels', label: 'Hotels', icon: 'fa-solid fa-bed', q: ['["tourism"~"^(hotel|motel|hostel|guest_house)$"]'] },
  { id: 'gas', label: 'Gas', icon: 'fa-solid fa-gas-pump', q: ['["amenity"="fuel"]'] },
  { id: 'groceries', label: 'Groceries', icon: 'fa-solid fa-basket-shopping', q: ['["shop"~"^(supermarket|convenience|grocery)$"]'] },
  { id: 'pharmacies', label: 'Pharmacies', icon: 'fa-solid fa-prescription-bottle-medical', q: ['["amenity"="pharmacy"]', '["shop"="chemist"]'] },
  { id: 'hospitals', label: 'Hospitals', icon: 'fa-solid fa-hospital', q: ['["amenity"="hospital"]', '["amenity"="clinic"]'] },
  { id: 'bus', label: 'Bus stops', icon: 'fa-solid fa-bus', q: ['["highway"="bus_stop"]'] },
  { id: 'parking', label: 'Parking', icon: 'fa-solid fa-square-parking', q: ['["amenity"="parking"]["access"!="private"]'] },
  { id: 'atms', label: 'ATMs', icon: 'fa-solid fa-money-bill-wave', q: ['["amenity"="atm"]', '["amenity"="bank"]'] },
  { id: 'police', label: 'Police', icon: 'fa-solid fa-shield-halved', q: ['["amenity"="police"]'] },
  { id: 'churches', label: 'Churches', icon: 'fa-solid fa-church', q: ['["amenity"="place_of_worship"]'] }
]

/** OSM key=value to a readable category and an icon. First match wins; key alone is a fallback. */
const CATS = [
  ['amenity', 'restaurant', 'Restaurant', 'fa-solid fa-utensils'],
  ['amenity', 'fast_food', 'Fast food', 'fa-solid fa-burger'],
  ['amenity', 'food_court', 'Food court', 'fa-solid fa-utensils'],
  ['amenity', 'cafe', 'Coffee shop', 'fa-solid fa-mug-hot'],
  ['amenity', 'bar', 'Bar', 'fa-solid fa-martini-glass'],
  ['amenity', 'pub', 'Pub', 'fa-solid fa-beer-mug-empty'],
  ['amenity', 'nightclub', 'Night club', 'fa-solid fa-music'],
  ['amenity', 'biergarten', 'Beer garden', 'fa-solid fa-beer-mug-empty'],
  ['amenity', 'casino', 'Casino', 'fa-solid fa-dice'],
  ['leisure', 'adult_gaming_centre', 'Gaming parlor', 'fa-solid fa-dice'],
  ['amenity', 'fuel', 'Gas station', 'fa-solid fa-gas-pump'],
  ['amenity', 'pharmacy', 'Pharmacy', 'fa-solid fa-prescription-bottle-medical'],
  ['amenity', 'hospital', 'Hospital', 'fa-solid fa-hospital'],
  ['amenity', 'clinic', 'Clinic', 'fa-solid fa-house-medical'],
  ['amenity', 'police', 'Police station', 'fa-solid fa-shield-halved'],
  ['amenity', 'fire_station', 'Fire station', 'fa-solid fa-fire-extinguisher'],
  ['amenity', 'parking', 'Parking', 'fa-solid fa-square-parking'],
  ['amenity', 'atm', 'ATM', 'fa-solid fa-money-bill-wave'],
  ['amenity', 'bank', 'Bank', 'fa-solid fa-building-columns'],
  ['amenity', 'place_of_worship', 'Place of worship', 'fa-solid fa-church'],
  ['amenity', 'school', 'School', 'fa-solid fa-school'],
  ['amenity', 'university', 'University', 'fa-solid fa-graduation-cap'],
  ['amenity', 'library', 'Library', 'fa-solid fa-book'],
  ['amenity', 'theatre', 'Theater', 'fa-solid fa-masks-theater'],
  ['amenity', 'cinema', 'Movie theater', 'fa-solid fa-film'],
  ['amenity', 'bus_station', 'Bus station', 'fa-solid fa-bus'],
  ['highway', 'bus_stop', 'Bus stop', 'fa-solid fa-bus'],
  ['public_transport', 'platform', 'Transit stop', 'fa-solid fa-bus'],
  ['railway', 'station', 'Station', 'fa-solid fa-train'],
  ['railway', 'monorail', 'Monorail', 'fa-solid fa-train'],
  ['aeroway', 'aerodrome', 'Airport', 'fa-solid fa-plane'],
  ['aeroway', 'terminal', 'Airport terminal', 'fa-solid fa-plane-departure'],
  ['tourism', 'hotel', 'Hotel', 'fa-solid fa-bed'],
  ['tourism', 'motel', 'Motel', 'fa-solid fa-bed'],
  ['tourism', 'hostel', 'Hostel', 'fa-solid fa-bed'],
  ['tourism', 'guest_house', 'Guest house', 'fa-solid fa-bed'],
  ['tourism', 'attraction', 'Tourist attraction', 'fa-solid fa-camera'],
  ['tourism', 'museum', 'Museum', 'fa-solid fa-building-columns'],
  ['tourism', 'viewpoint', 'Viewpoint', 'fa-solid fa-binoculars'],
  ['shop', 'supermarket', 'Grocery store', 'fa-solid fa-basket-shopping'],
  ['shop', 'convenience', 'Convenience store', 'fa-solid fa-store'],
  ['shop', 'chemist', 'Drugstore', 'fa-solid fa-prescription-bottle-medical'],
  ['shop', 'mall', 'Shopping mall', 'fa-solid fa-bag-shopping'],
  ['shop', 'pawnbroker', 'Pawn shop', 'fa-solid fa-ring'],
  ['shop', 'alcohol', 'Liquor store', 'fa-solid fa-wine-bottle'],
  ['shop', 'car_repair', 'Auto repair', 'fa-solid fa-wrench'],
  ['shop', 'clothes', 'Clothing store', 'fa-solid fa-shirt'],
  ['leisure', 'park', 'Park', 'fa-solid fa-tree'],
  ['leisure', 'stadium', 'Stadium', 'fa-solid fa-futbol'],
  ['leisure', 'golf_course', 'Golf course', 'fa-solid fa-golf-ball-tee'],
  ['place', 'house', 'Address', 'fa-solid fa-house'],
  ['building', 'house', 'House', 'fa-solid fa-house'],
  ['building', 'residential', 'Residential building', 'fa-solid fa-building'],
  ['building', 'apartments', 'Apartments', 'fa-solid fa-building'],
  ['highway', '*', 'Street', 'fa-solid fa-road'],
  ['place', 'city', 'City', 'fa-solid fa-city'],
  ['place', 'town', 'Town', 'fa-solid fa-city'],
  ['place', 'suburb', 'Neighborhood', 'fa-solid fa-map'],
  ['place', 'neighbourhood', 'Neighborhood', 'fa-solid fa-map'],
  ['boundary', '*', 'Area', 'fa-solid fa-map'],
  ['landuse', '*', 'Area', 'fa-solid fa-map'],
  ['shop', '*', 'Store', 'fa-solid fa-store'],
  ['tourism', '*', 'Tourism', 'fa-solid fa-camera'],
  ['amenity', '*', 'Place', 'fa-solid fa-location-dot'],
  ['leisure', '*', 'Leisure', 'fa-solid fa-person-swimming'],
  ['office', '*', 'Office', 'fa-solid fa-briefcase'],
  ['building', '*', 'Building', 'fa-solid fa-building']
]

const pretty = s => String(s ?? '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())

/** { label, icon } for an OSM key/value pair, or for a whole tag object. */
export function categoryOf (keyOrTags, value) {
  if (keyOrTags && typeof keyOrTags === 'object') {
    const tags = keyOrTags
    for (const [k, v, label, icon] of CATS) {
      if (v !== '*' && tags[k] === v) return { label, icon }
    }
    for (const [k, v, label, icon] of CATS) {
      if (v === '*' && tags[k]) return { label: k === 'shop' || k === 'amenity' || k === 'tourism' || k === 'leisure' ? pretty(tags[k]) : label, icon }
    }
    return { label: 'Place', icon: 'fa-solid fa-location-dot' }
  }
  const k = keyOrTags
  const hit = CATS.find(([ck, cv]) => ck === k && cv === value) ?? CATS.find(([ck, cv]) => ck === k && cv === '*')
  if (!hit) return { label: pretty(value) || 'Place', icon: 'fa-solid fa-location-dot' }
  return { label: hit[1] === '*' && ['shop', 'amenity', 'tourism', 'leisure'].includes(k) ? pretty(value) : hit[2], icon: hit[3] }
}

/** "3570 S Las Vegas Blvd, Las Vegas, NV 89109" from OSM addr:* tags. */
export function addressFromTags (tags = {}) {
  const line1 = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ')
  const state = tags['addr:state'] ? stateShort(tags['addr:state']) : ''
  const tail = [state, tags['addr:postcode']].filter(Boolean).join(' ')
  return [line1, tags['addr:city'], tail].filter(Boolean).join(', ')
}

function stateShort (s) {
  return /^nevada$/i.test(s) ? 'NV' : /^california$/i.test(s) ? 'CA' : /^arizona$/i.test(s) ? 'AZ' : /^utah$/i.test(s) ? 'UT' : s
}

/** One Photon feature as a place. */
export function fromPhoton (f) {
  const p = f?.properties ?? {}
  const [lng, lat] = f?.geometry?.coordinates ?? []
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const cat = categoryOf(p.osm_key, p.osm_value)
  const street = [p.housenumber, p.street].filter(Boolean).join(' ')
  const name = p.name || street || p.city || 'Dropped pin'
  const tail = [p.city || p.district || p.locality, [stateShort(p.state ?? ''), p.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const address = [street && street !== name ? street : '', tail].filter(Boolean).join(', ')
  const osmType = { N: 'node', W: 'way', R: 'relation' }[p.osm_type] ?? null
  return {
    id: osmType ? `osm-${osmType}-${p.osm_id}` : `photon-${lat.toFixed(5)},${lng.toFixed(5)}`,
    name,
    lat,
    lng,
    category: cat.label,
    icon: cat.icon,
    address,
    tags: {},
    osm: osmType ? { type: osmType, id: p.osm_id } : null,
    source: 'osm'
  }
}

/** One Nominatim search/reverse result (format=jsonv2 with addressdetails=1) as a place. */
export function fromNominatim (r) {
  if (!r) return null
  const lat = Number(r.lat)
  const lng = Number(r.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const a = r.address ?? {}
  const cat = categoryOf(r.category ?? r.class, r.type)
  const street = [a.house_number, a.road].filter(Boolean).join(' ')
  const city = a.city || a.town || a.village || a.hamlet || a.suburb || ''
  const tail = [city, [stateShort(a.state ?? ''), a.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const fallbackName = String(r.display_name ?? '').split(',')[0]
  const name = r.name || street || fallbackName || 'Dropped pin'
  const address = [street && street !== name ? street : '', tail].filter(Boolean).join(', ') || String(r.display_name ?? '').split(',').slice(1, 4).join(',').trim()
  return {
    id: r.osm_type ? `osm-${r.osm_type}-${r.osm_id}` : `nom-${lat.toFixed(5)},${lng.toFixed(5)}`,
    name,
    lat,
    lng,
    category: street && name === street ? 'Address' : cat.label,
    icon: street && name === street ? 'fa-solid fa-house' : cat.icon,
    address,
    tags: r.extratags ?? {},
    osm: r.osm_type ? { type: r.osm_type, id: r.osm_id } : null,
    source: 'osm'
  }
}

/** One Overpass element (with `out center tags`) as a place; nameless ones only when allowed. */
export function fromOverpass (el, { allowNameless = false, fallbackLabel = '' } = {}) {
  const tags = el?.tags ?? {}
  const lat = el?.lat ?? el?.center?.lat
  const lng = el?.lon ?? el?.center?.lon
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const name = tags.name || tags.brand || tags.operator || ''
  if (!name && !allowNameless) return null
  const cat = categoryOf(tags)
  return {
    id: `osm-${el.type}-${el.id}`,
    name: name || fallbackLabel || cat.label,
    lat,
    lng,
    category: tags.cuisine ? `${cat.label} · ${pretty(String(tags.cuisine).split(';')[0])}` : cat.label,
    icon: cat.icon,
    address: addressFromTags(tags),
    tags,
    osm: { type: el.type, id: el.id },
    source: 'osm'
  }
}

/** Overpass QL for one chip inside a bounding box [south, west, north, east]. */
export function overpassForChip (chip, box, limit = 60) {
  const b = box.map(n => Number(n).toFixed(5)).join(',')
  const parts = chip.q.map(f => `nwr${f}(${b});`).join('')
  return `[out:json][timeout:15];(${parts});out center tags ${limit};`
}

/** Overpass QL for the bus stops within `radius` metres of a point. */
export function overpassBusStops (pt, radius = 900) {
  return `[out:json][timeout:10];(node["highway"="bus_stop"](around:${radius},${pt.lat.toFixed(5)},${pt.lng.toFixed(5)});node["public_transport"="platform"]["bus"="yes"](around:${radius},${pt.lat.toFixed(5)},${pt.lng.toFixed(5)}););out tags 40;`
}

/** Opening hours in words: "Open 24 hours", else the OSM text tidied. */
export function hoursText (oh) {
  if (!oh) return ''
  const s = String(oh).trim()
  if (s === '24/7') return 'Open 24 hours'
  return s.replace(/;\s*/g, ' · ').replace(/Mo/g, 'Mon').replace(/Tu/g, 'Tue').replace(/We/g, 'Wed').replace(/Th/g, 'Thu').replace(/Fr/g, 'Fri').replace(/Sa/g, 'Sat').replace(/Su/g, 'Sun').replace(/PH/g, 'holidays')
}

/** A website's host for the sheet ("bellagio.mgmresorts.com"), and the safe URL to open. */
export function websiteOf (tags = {}) {
  const raw = tags.website || tags['contact:website'] || tags.url || ''
  if (!raw) return null
  let url = String(raw).trim()
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`
  try {
    const u = new URL(url)
    if (!/^https?:$/.test(u.protocol)) return null
    return { url: u.href, host: u.host.replace(/^www\./, '') }
  } catch { return null }
}

export function phoneOf (tags = {}) {
  return tags.phone || tags['contact:phone'] || ''
}

/** Places sorted by distance to a point, nearest first, with `distance` (metres) set. */
export function byDistance (places, from, dist) {
  if (!from) return places
  return places.map(p => ({ ...p, distance: dist(from, p) })).sort((a, b) => a.distance - b.distance)
}

/** Duplicate places (same OSM id, or same name within ~40 m) collapse to one. */
export function dedupePlaces (places, dist) {
  const out = []
  for (const p of places) {
    if (!p) continue
    if (out.some(q => q.id === p.id || (q.name === p.name && dist(q, p) < 40))) continue
    out.push(p)
  }
  return out
}
