// Maps 1.0.0: travel maths and place parsing (no Foundry, no network).
//   node tests/nocturne-rules-test.mjs
import {
  haversine, estimateRoute, busPlan, celerityPlan, formatDuration, formatDistance, stepText, stepRows,
  celerityDots, isNight, pointAlong, BUS
} from '../vtm-chronicle-phone-map/scripts/travel-rules.js'
import {
  categoryOf, addressFromTags, fromPhoton, fromNominatim, fromOverpass, overpassForChip, CHIPS,
  hoursText, websiteOf, dedupePlaces, byDistance
} from '../vtm-chronicle-phone-map/scripts/place-rules.js'

let n = 0
let fails = 0
const ok = (c, what) => { n++; console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`); if (!c) fails++ }

const FREMONT = { lat: 36.1707, lng: -115.1446 }
const BELLAGIO = { lat: 36.1126, lng: -115.1767 }

const d = haversine(FREMONT, BELLAGIO)
ok(d > 6900 && d < 7200, `Fremont to Bellagio is about 7 km as the crow flies (${Math.round(d)})`)

const walk = estimateRoute(FREMONT, BELLAGIO, 'walk')
const car = estimateRoute(FREMONT, BELLAGIO, 'car')
ok(walk.estimated && walk.duration > 100 * 60 && walk.duration < 120 * 60, `estimated walk about 1 hr 50 (${formatDuration(walk.duration)})`)
ok(car.duration < walk.duration / 6, 'estimated car far faster')

const bus = busPlan(car, FREMONT, BELLAGIO, { night: true })
ok(bus && bus.duration > car.duration * 1.8 && bus.parts.wait === BUS.waitNight, 'bus: slower than the car, night wait')
ok(busPlan(estimateRoute(FREMONT, { lat: 36.1712, lng: -115.1440 }, 'car'), FREMONT, { lat: 36.1712, lng: -115.1440 }) === null, 'too short for a bus')
const near = { name: 'Main St & Fremont', lat: FREMONT.lat + 0.002, lng: FREMONT.lng }
const far = { name: 'Far stop', lat: BELLAGIO.lat + 0.05, lng: BELLAGIO.lng }
const withStops = busPlan(car, FREMONT, BELLAGIO, { stops: { from: near, to: far } })
ok(withStops.boardStop?.name === 'Main St & Fremont' && withStops.leaveStop === null, 'a real stop nearby is used; one too far away is not')

ok(celerityPlan(walk, 0) === null, 'no Celerity, no plan')
const c3 = celerityPlan(walk, 3)
ok(Math.abs(c3.duration - walk.duration / 4) < 1e-6 && c3.factor === 4, 'Celerity 3 = walking time / 4')
ok(celerityPlan(walk, 5).duration < c3.duration, 'more dots, faster')
ok(celerityDots({ system: { disciplines: { celerity: { value: 2 } } } }) === 2 && celerityDots({ system: { disciplines: {} } }) === 0, 'Celerity dots read from the wod5e actor')

ok(formatDuration(20) === '< 1 min' && formatDuration(7 * 60) === '7 min' && formatDuration(72 * 60) === '1 hr 12 min' && formatDuration(120 * 60) === '2 hr', 'durations')
ok(formatDistance(100) === '330 ft' && formatDistance(1609.344 * 3.4) === '3.4 mi' && formatDistance(1609.344 * 14) === '14 mi', 'US distances')

ok(stepText({ name: 'Fremont Street', maneuver: { type: 'turn', modifier: 'left' } }) === 'Turn left onto Fremont Street', 'turn step')
ok(stepText({ name: 'Las Vegas Boulevard', maneuver: { type: 'depart', bearing_after: 180 } }) === 'Head south on Las Vegas Boulevard', 'depart step')
ok(stepText({ maneuver: { type: 'arrive', modifier: 'right' } }) === 'Your destination is on the right', 'arrive step')
const rows = stepRows([
  { distance: 100, name: 'A St', maneuver: { type: 'depart', bearing_after: 0 } },
  { distance: 50, name: 'A Street', maneuver: { type: 'new name', modifier: 'straight' } },
  { distance: 300, name: 'B St', maneuver: { type: 'turn', modifier: 'right' } },
  { distance: 0, maneuver: { type: 'arrive' } }
])
ok(rows.length === 3 && rows[0].distance === 150, 'tiny "continue" hops merge into the step before')

ok(isNight(new Date(2024, 5, 1, 23)) && !isNight(new Date(2024, 5, 1, 13)), 'night hours')
const mid = pointAlong([[0, 0], [0, 1], [1, 1]], 0.5)
ok(Math.abs(mid[0]) < 1e-3 && Math.abs(mid[1] - 1) < 1e-2, 'halfway along a bent line')

// places
ok(categoryOf('amenity', 'casino').label === 'Casino' && categoryOf({ amenity: 'fuel' }).label === 'Gas station', 'categories')
ok(categoryOf({ shop: 'tattoo' }).label === 'Tattoo', 'unknown shop kinds read as themselves')
ok(addressFromTags({ 'addr:housenumber': '3600', 'addr:street': 'S Las Vegas Blvd', 'addr:city': 'Las Vegas', 'addr:state': 'Nevada', 'addr:postcode': '89109' }) === '3600 S Las Vegas Blvd, Las Vegas, NV 89109', 'address from tags')
const ph = fromPhoton({ geometry: { coordinates: [-115.1767, 36.1126] }, properties: { osm_type: 'N', osm_id: 5, osm_key: 'tourism', osm_value: 'hotel', name: 'Bellagio', housenumber: '3600', street: 'S Las Vegas Blvd', city: 'Las Vegas', state: 'Nevada', postcode: '89109' } })
ok(ph.name === 'Bellagio' && ph.category === 'Hotel' && ph.address === '3600 S Las Vegas Blvd, Las Vegas, NV 89109' && ph.osm.type === 'node', 'Photon result')
const street = fromPhoton({ geometry: { coordinates: [-115.14, 36.17] }, properties: { osm_type: 'W', osm_id: 6, osm_key: 'highway', osm_value: 'residential', name: 'Fremont Street', city: 'Las Vegas' } })
ok(street.category === 'Street', 'a street reads as a street')
const nom = fromNominatim({ lat: '36.1', lon: '-115.1', category: 'building', type: 'yes', name: '', display_name: 'x', address: { house_number: '3570', road: 'S Las Vegas Blvd', city: 'Las Vegas', state: 'Nevada', postcode: '89109' } })
ok(nom.name === '3570 S Las Vegas Blvd' && nom.category === 'Address' && nom.address === 'Las Vegas, NV 89109', 'reverse lookup of an address')
ok(fromOverpass({ type: 'node', id: 1, lat: 1, lon: 2, tags: { amenity: 'fuel' } }) === null, 'nameless places skipped by default')
ok(fromOverpass({ type: 'node', id: 1, lat: 1, lon: 2, tags: { amenity: 'fuel' } }, { allowNameless: true, fallbackLabel: 'Gas' }).name === 'Gas', 'nameless allowed for gas and the like')
ok(fromOverpass({ type: 'way', id: 2, center: { lat: 1, lon: 2 }, tags: { amenity: 'restaurant', name: 'Lotus of Siam', cuisine: 'thai' } }).category === 'Restaurant · Thai', 'ways use their center; cuisine shows')
const ql = overpassForChip(CHIPS.find(c => c.id === 'casinos'), [36.1, -115.2, 36.2, -115.1])
ok(ql.includes('nwr["amenity"="casino"](36.10000,-115.20000,36.20000,-115.10000);') && ql.includes('adult_gaming_centre'), 'chip query')
ok(hoursText('24/7') === 'Open 24 hours' && hoursText('Mo-Fr 09:00-17:00') === 'Mon-Fri 09:00-17:00', 'hours')
ok(websiteOf({ website: 'www.example.com' }).host === 'example.com' && websiteOf({ website: 'javascript:alert(1)' }) === null, 'website made safe')
const dd = dedupePlaces([{ id: 'a', name: 'X', lat: 0, lng: 0 }, { id: 'a', name: 'X', lat: 0, lng: 0 }, { id: 'b', name: 'X', lat: 0.0001, lng: 0 }, { id: 'c', name: 'Y', lat: 0, lng: 0 }], haversine)
ok(dd.length === 2, 'duplicates collapse')
ok(byDistance([{ lat: 1, lng: 0 }, { lat: 0.1, lng: 0 }], { lat: 0, lng: 0 }, haversine)[0].lat === 0.1, 'nearest first')

console.log(fails ? `\n${fails} of ${n} FAILED` : `\n${n} passed`)
process.exit(fails ? 1 : 0)
