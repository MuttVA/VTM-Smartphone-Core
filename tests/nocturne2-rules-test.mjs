// Nocturne Maps 2.0 search rules: node tests/nocturne2-rules-test.mjs
import { precisionOf, fromGeoapify, fromGeoapifyFeature, mergeResults, looksLikeAddress, textScore, geoCategory, placesFromTiles, placeSubtitle, CHIPS } from '../vtm-chronicle-phone-map/scripts/v2/search-rules.js'
import { haversine } from '../vtm-chronicle-phone-map/scripts/travel-rules.js'

let pass = 0; let fail = 0
const ok = (c, what) => { if (c) pass++; else { fail++; console.log('FAIL', what) } }

ok(precisionOf({ result_type: 'building', rank: { confidence: 1, match_type: 'full_match' } }) === 'exact', 'building full match is exact')
ok(precisionOf({ result_type: 'building', rank: { confidence: 0.5, match_type: 'full_match' } }) === 'approx', 'unsure building is approx')
ok(precisionOf({ result_type: 'building', rank: { confidence: 1, match_type: 'match_by_street' } }) === 'approx', 'matched by street is never exact')
ok(precisionOf({ result_type: 'street', rank: { confidence: 1 } }) === 'approx', 'street is approx')
ok(precisionOf({ result_type: 'postcode' }) === 'area', 'postcode is an area')

const addr = fromGeoapify({ lat: 36.16, lon: -115.15, housenumber: '1600', street: 'South Commerce Street', city: 'Las Vegas', state_code: 'nv', postcode: '89102', result_type: 'building', rank: { confidence: 1, match_type: 'full_match' }, place_id: 'x' })
ok(addr.name === '1600 South Commerce Street' && addr.address === 'Las Vegas, NV 89102' && addr.category === 'Address', `address result (${addr.name} / ${addr.address})`)
const poi = fromGeoapify({ lat: 36.17, lon: -115.14, name: 'The Mob Museum', housenumber: '300', street: 'Stewart Avenue', city: 'Las Vegas', state_code: 'NV', result_type: 'amenity', category: 'entertainment.museum', rank: { confidence: 1, match_type: 'inner_part' } })
ok(poi.name === 'The Mob Museum' && poi.address.startsWith('300 Stewart Avenue') && poi.category === 'Museum', 'named place keeps its street in the address')
const st = fromGeoapify({ lat: 36.16, lon: -115.15, street: 'South Commerce Street', city: 'Las Vegas', result_type: 'street', rank: { confidence: 0.7 } })
ok(st.precision === 'approx' && st.category === 'Street', 'street result says Street')

const gas = fromGeoapifyFeature({ properties: { brand: '7-Eleven', lat: 36.1, lon: -115.1, categories: ['service.vehicle.fuel', 'commercial.convenience'] } })
ok(gas.name === '7-Eleven' && gas.category === 'Gas station', `places feature (${gas.category})`)
ok(geoCategory(['catering.restaurant.pizza']).label === 'Restaurant', 'longest prefix wins')

ok(looksLikeAddress('3570 las vegas blvd') && !looksLikeAddress('bellagio') && looksLikeAddress('12a fremont'), 'address-looking queries')
ok(textScore('3570 las vegas blvd', '3570 South Las Vegas Boulevard') > 0.6, 'blvd matches Boulevard, south is skipped')

const near = { lat: 36.1162, lng: -115.1745 }
const bell = { id: 'p1', name: 'Bellagio', address: '3600 S Las Vegas Blvd', lat: 36.1126, lng: -115.1767, precision: 'exact', source: 'photon', category: 'Hotel' }
const buffet = { id: 'p2', name: 'Bellagio Buffet', address: 'Las Vegas', lat: 36.1130, lng: -115.1760, precision: 'exact', source: 'photon', category: 'Restaurant' }
let r = mergeResults('bell', { photon: [buffet, bell] }, { near, dist: haversine })
ok(r[0].name === 'Bellagio', 'landmark before the restaurant inside it')

const geoExact = { id: 'g1', name: '2580 South Decatur Boulevard', street: '2580 South Decatur Boulevard', address: 'Spring Valley, NV 89102', lat: 36.144, lng: -115.207, precision: 'exact', source: 'geoapify', category: 'Address' }
const photonWrong = { id: 'p3', name: 'Arizona Charlies Decatur', address: '740 South Decatur Boulevard, Las Vegas', lat: 36.163, lng: -115.207, precision: 'exact', source: 'photon', category: 'Casino' }
r = mergeResults('2580 S Decatur Blvd', { geo: [geoExact], photon: [photonWrong] }, { near, dist: haversine })
ok(r[0].id === 'g1', 'an address query: the exact Geoapify address comes first')

const twinA = { id: 'a', name: 'Neon Museum', address: '770 Las Vegas Blvd N', lat: 36.1771, lng: -115.1353, precision: 'exact', source: 'geoapify' }
const twinB = { id: 'b', name: 'Neon Museum', address: '', lat: 36.1772, lng: -115.1356, precision: 'exact', source: 'photon' }
r = mergeResults('neon museum', { geo: [twinA], photon: [twinB] }, { near, dist: haversine })
ok(r.length === 1, 'the same place from two sources shows once')

const saved = { id: 'item-1', name: 'My haven', address: '', lat: 36.135, lng: -115.16, precision: 'exact', source: 'saved' }
r = mergeResults('my h', { local: [saved], photon: [{ ...bell, name: 'My Hotel' }] }, { near, dist: haversine })
ok(r[0].source === 'saved', 'your own places first')

const near2 = { lat: 36.12, lng: -115.17 }
const mk = (name, category) => ({ id: name + category, name, address: 'Stewart Avenue', category, lat: 36.17 + Math.random() / 1000, lng: -115.14, precision: 'exact', source: 'photon' })
r = mergeResults('Mob Museum', { photon: [mk('Mob Museum', 'Bus stop'), mk('The Mob Museum', 'Museum')] }, { near: near2, dist: haversine })
ok(r[0].category === 'Museum', `the landmark beats a bus stop named after it (${r.map(x => x.category)})`)

const coffee = CHIPS.find(c => c.id === 'coffee')
const tiles = [
  { properties: { name: 'Starbucks', class: 'cafe', subclass: 'cafe' }, geometry: { coordinates: [-115.17, 36.12] } },
  { properties: { name: 'Starbucks', class: 'cafe', subclass: 'cafe' }, geometry: { coordinates: [-115.17, 36.12] } },
  { properties: { name: 'Pho Kim', class: 'restaurant', subclass: 'restaurant' }, geometry: { coordinates: [-115.18, 36.13] } },
  { properties: { class: 'cafe', subclass: 'cafe' }, geometry: { coordinates: [-115.19, 36.14] } }
]
const tp = placesFromTiles(coffee, tiles)
ok(tp.length === 2 && tp[0].name === 'Starbucks' && tp[1].named === false, `map POIs: one per spot, only the chip's kind (${tp.map(p => p.name)})`)
ok(placeSubtitle({ category: 'Coffee shop', address: 'Coffee shop · 3570 South Las Vegas Boulevard' }) === 'Coffee shop · 3570 South Las Vegas Boulevard', 'subtitle shows the category once')

console.log(`${pass} passed${fail ? `, ${fail} failed` : ''}`)
process.exit(fail ? 1 : 0)
