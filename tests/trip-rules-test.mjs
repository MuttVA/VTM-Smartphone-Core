// Nocturne Maps 2.0 trip timers: node tests/trip-rules-test.mjs
import { simplifyPath, startedTrip, arrivedEarly, isOnRoad, progress, positionOn, isDue, minutesAhead, onTheRoad, untilText, splitPath, joinLegs } from '../vtm-chronicle-phone-map/scripts/v2/trip-rules.js'

let pass = 0; let fail = 0
const ok = (c, what) => { if (c) pass++; else { fail++; console.log('FAIL', what) } }

const path = Array.from({ length: 500 }, (_, i) => [36.10 + i / 10000, -115.17])
const s = simplifyPath(path, 80)
ok(s.length === 80 && s[0][0] === 36.1 && Math.abs(s.at(-1)[0] - path.at(-1)[0]) < 1e-6, 'a long route is cut to 80 points, ends kept')

const T0 = Date.UTC(2024, 5, 14, 23, 0)
const trip = startedTrip({ id: 't', to: { lat: 36.15, lng: -115.17, label: 'The meeting' }, from: { lat: 36.10, lng: -115.17 }, mode: 'car', duration: 1800, path: [[36.10, -115.17], [36.15, -115.17]] }, T0)
ok(isOnRoad(trip) && trip.arriveAt === T0 + 1800e3, 'a started trip arrives 30 min later on the chronicle clock')
ok(progress(trip, T0 + 900e3) === 0.5, 'half way at 15 min')
const mid = positionOn(trip, T0 + 900e3)
ok(Math.abs(mid.lat - 36.125) < 0.001, `the dot is half way along the route (${mid.lat})`)
ok(!isDue(trip, T0 + 1799e3) && isDue(trip, T0 + 1800e3), 'due exactly when the clock reaches arrival')

const early = arrivedEarly(trip, T0 + 600e3)
ok(early.status === 'done' && early.early && early.arriveAt === trip.arriveAt, 'Arrive now keeps the original arrival time')
ok(minutesAhead(early, T0 + 600e3) === 20, 'they are 20 minutes ahead of the clock')
ok(minutesAhead(early, T0 + 1800e3) === 0, 'no longer ahead once the clock catches up')
const asked = arrivedEarly({ status: 'asked', duration: 600 }, T0)
ok(asked.arriveAt === T0 + 600e3 && minutesAhead(asked, T0) === 10, 'Arrive now on a request: ahead by the whole trip')

const other = startedTrip({ id: 'u', to: { lat: 36.2, lng: -115.1 }, duration: 600 }, T0)
const list = onTheRoad([{ userId: 'a', trip }, { userId: 'b', trip: other }, { userId: 'c', trip: early }])
ok(list.length === 2 && list[0].userId === 'b', 'two travellers at once, soonest arrival first')

ok(untilText(25 * 60000) === 'in 25 min' && untilText(65 * 60000) === 'in 1 hr 5 min' && untilText(0) === 'now', 'until texts')

const [done, left] = splitPath([[36.10, -115.17], [36.20, -115.17]], 0.25)
ok(Math.abs(done.at(-1)[0] - 36.125) < 1e-9 && left[0] === done.at(-1) && left.at(-1)[0] === 36.20, 'route splits at a quarter: travelled part and part to go share the cut')
const j = joinLegs([{ distance: 1000, duration: 120, geometry: [[1, 1], [2, 2]], steps: [{ text: 'a' }] }, { distance: 500, duration: 60, geometry: [[2, 2], [3, 3]], steps: [{ text: 'b' }], estimated: true }])
ok(j.distance === 1500 && j.duration === 180 && j.geometry.length === 3 && j.steps.length === 2 && j.estimated && j.legs === 2, 'two legs join into one route (a stop on the way)')
ok(joinLegs([{ distance: 1 }, null]) === null, 'a leg with no route means no route')

console.log(`${pass} passed${fail ? `, ${fail} failed` : ''}`)
process.exit(fail ? 1 : 0)
