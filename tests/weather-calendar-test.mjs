// Weather 0.4.0 (Las Vegas desert model) and Calendar 0.4.0 (Tonight agenda, reminders): the pure rules.
// Run: TZ=America/Los_Angeles node tests/weather-calendar-test.mjs
import assert from 'node:assert/strict'
import {
  CONDITIONS, conditionFor, sunTimes, nightWindow, typicalTemp, moonPhase, rollWeather, inSeason,
  hourlyUntilDawn, advisoryFor, isDST
} from '../vtm-chronicle-phone-weather/scripts/climate.js'
import {
  tonightAgenda, comingUp, dueReminders, reminderFor, nextReminder, tonightDateKeyFor, visibleTo,
  fallbackNight, eventStart, relativeLabel, dueDawnWarning, DAWN_CHOICES
} from '../vtm-chronicle-phone-calendar/scripts/agenda.js'

let passed = 0
const test = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`) }
const hm = (d) => d.getHours() * 60 + d.getMinutes()
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`)

if (new Date(2024, 0, 1).getTimezoneOffset() !== 480) console.warn('note: run with TZ=America/Los_Angeles for the clock-time checks')

// ---------------------------------------------------------------- weather
test('no Miami weather left; old keys read as desert weather', () => {
  const keys = CONDITIONS.map(c => c.key)
  assert.ok(!keys.includes('hurricane') && !keys.includes('tropicalStorm'))
  for (const k of ['clear', 'partlyCloudy', 'cloudy', 'rain', 'thunderstorm', 'windy', 'dustStorm']) assert.ok(keys.includes(k), `kept ${k}`)
  assert.equal(conditionFor('hurricane').key, 'thunderstorm')
  assert.equal(conditionFor('tropicalStorm').key, 'rain')
  assert.equal(conditionFor('nonsense').key, 'clear')
})

test('Las Vegas sunrise/sunset within a few minutes of real values (DST aware)', () => {
  const dec = sunTimes(new Date(2024, 11, 21, 12))
  near(hm(dec.sunrise), 6 * 60 + 49, 6, 'Dec 21 sunrise')
  near(hm(dec.sunset), 16 * 60 + 31, 6, 'Dec 21 sunset')
  const jun = sunTimes(new Date(2024, 5, 21, 12))
  near(hm(jun.sunrise), 5 * 60 + 23, 6, 'Jun 21 sunrise (PDT)')
  near(hm(jun.sunset), 20 * 60 + 1, 6, 'Jun 21 sunset (PDT)')
  assert.ok(isDST(new Date(2024, 6, 4)) && !isDST(new Date(2024, 0, 4)))
})

test('night window: after midnight belongs to the night that started yesterday', () => {
  const n = nightWindow(new Date(2024, 11, 7, 2, 0))
  assert.equal(n.dark, true)
  assert.equal(n.dusk.getDate(), 6)
  assert.equal(n.dawn.getDate(), 7)
  const day = nightWindow(new Date(2024, 11, 7, 13, 0))
  assert.equal(day.dark, false)
  assert.equal(day.dusk.getDate(), 7)
  assert.equal(day.dawn.getDate(), 8)
})

test('temperature curve: hottest mid-afternoon, coolest near sunrise, summer nights stay hot', () => {
  const jul = (h) => typicalTemp(new Date(2024, 6, 15, h))
  assert.ok(jul(15) > jul(21) && jul(21) > jul(5))
  near(jul(15), 104, 2, 'July peak')
  assert.ok(jul(0) >= 88, 'July midnight is still hot')
  near(typicalTemp(new Date(2024, 11, 15, 6, 50)), 39, 2, 'December dawn')
})

test('moon phases on known dates', () => {
  assert.equal(moonPhase(new Date(Date.UTC(2024, 5, 22, 1))).name, 'Full Moon')
  assert.equal(moonPhase(new Date(Date.UTC(2024, 11, 1, 6))).name, 'New Moon')
  assert.ok(moonPhase(new Date(Date.UTC(2024, 5, 22, 1))).lit > 0.98)
})

test('rolling the weather fits the month', () => {
  let seed = 1
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const july = new Set(); const jan = new Set()
  for (let i = 0; i < 400; i++) {
    july.add(rollWeather(new Date(2024, 6, 10, 23), rnd).condition)
    jan.add(rollWeather(new Date(2024, 0, 10, 23), rnd).condition)
  }
  assert.ok(!july.has('snow'), 'no snow in July')
  assert.ok(!jan.has('heat') && !jan.has('flashFlood'), 'no heat wave or flash flood in January')
  assert.ok(july.has('thunderstorm'), 'monsoon storms in July')
  assert.ok(inSeason('thunderstorm', 8) && !inSeason('thunderstorm', 1))
  const snow = rollWeather(new Date(2024, 0, 10, 23), () => 0.9999)
  assert.ok(snow.temp <= 33 || snow.condition !== 'snow')
})

test('hour-by-hour runs to sunrise and slots the sunrise in', () => {
  const hours = hourlyUntilDawn(new Date(2024, 11, 6, 23, 10), 0, 12)
  assert.equal(hours[0].kind, 'now')
  assert.ok(hours.some(h => h.kind === 'sunrise'))
  for (let i = 1; i < hours.length; i++) assert.ok(hours[i].at >= hours[i - 1].at)
})

test('advisories for dangerous weather', () => {
  assert.match(advisoryFor('dustStorm', 70), /Dust Storm/)
  assert.match(advisoryFor('clear', 110), /Heat/)
  assert.equal(advisoryFor('clear', 70), null)
})

// --------------------------------------------------------------- calendar
const night = fallbackNight(new Date(2024, 11, 6, 23, 10))
const now = new Date(2024, 11, 6, 23, 10)
const ev = (o) => ({ id: o.id, dateKey: o.dateKey, text: o.id, authorId: 'u1', ...o })
const events = [
  ev({ id: 'allnight', dateKey: '2024-12-6' }),
  ev({ id: 'past', dateKey: '2024-12-6', time: '21:00' }),
  ev({ id: 'soon', dateKey: '2024-12-6', time: '23:30' }),
  ev({ id: 'late', dateKey: '2024-12-7', time: '01:15', remindAll: 15 }),
  ev({ id: 'next', dateKey: '2024-12-8', time: '22:00' }),
  ev({ id: 'secret', dateKey: '2024-12-6', time: '23:45', private: true, authorId: 'u2' })
]

test('Tonight: all-night first, then by time, across midnight', () => {
  const ids = tonightAgenda(events, now, night).map(i => i.event.id)
  assert.deepEqual(ids, ['allnight', 'past', 'soon', 'secret', 'late'])
  const states = Object.fromEntries(tonightAgenda(events, now, night).map(i => [i.event.id, i.state]))
  assert.equal(states.past, 'past')
  assert.equal(states.soon, 'soon')
  assert.equal(states.late, 'later')
})

test('Coming up skips tonight', () => {
  const groups = comingUp(events, now, night, 14)
  assert.deepEqual(groups.map(g => g.key), ['2024-12-8'])
})

test('private events are their author\'s only', () => {
  assert.ok(visibleTo(events[5], 'u2'))
  assert.ok(!visibleTo(events[5], 'u1'))
  assert.ok(visibleTo(events[0], 'u1'))
})

test('a time typed for tonight lands on the right date', () => {
  assert.equal(tonightDateKeyFor('01:30', night), '2024-12-7')
  assert.equal(tonightDateKeyFor('22:00', night), '2024-12-6')
  assert.equal(tonightDateKeyFor('', night), '2024-12-6')
})

test('reminders: own choice, everyone, muted, bell cycle', () => {
  assert.equal(reminderFor(events[3], {}), 15)
  assert.equal(reminderFor(events[3], { late: -1 }), null)
  assert.equal(reminderFor(events[2], { soon: 60 }), 60)
  assert.equal(reminderFor(events[2], {}), null)
  assert.deepEqual([null, 15, 60, 0].map(nextReminder), [15, 60, 0, null])
})

test('reminders fire once as the clock passes them, not after a long jump', () => {
  const duskOf = (d) => fallbackNight(d).dusk
  const mine = { soon: 15 }
  const base = { events, mine, duskOf }
  // 23:10 -> 23:16 passes 23:15 (soon - 15m)
  let due = dueReminders({ ...base, lastMs: now.getTime(), nowMs: new Date(2024, 11, 6, 23, 16).getTime() })
  assert.deepEqual(due.map(d => d.event.id), ['soon'])
  // already fired
  due = dueReminders({ ...base, lastMs: now.getTime(), nowMs: new Date(2024, 11, 6, 23, 16).getTime(), fired: new Set(due.map(d => d.key)) })
  assert.equal(due.length, 0)
  // 01:00 passes the everyone-reminder for 01:15 - 15m
  due = dueReminders({ ...base, lastMs: new Date(2024, 11, 7, 0, 50).getTime(), nowMs: new Date(2024, 11, 7, 1, 0).getTime() })
  assert.deepEqual(due.map(d => d.event.id), ['late'])
  // a jump past the start: 23:10 -> 00:30 only fires what hasn't been under way for over 30 min
  due = dueReminders({ ...base, lastMs: now.getTime(), nowMs: new Date(2024, 11, 7, 0, 30).getTime() })
  assert.equal(due.length, 0)
  // a week's jump fires nothing stale
  due = dueReminders({ ...base, lastMs: now.getTime(), nowMs: new Date(2024, 11, 14, 23, 0).getTime() })
  assert.equal(due.length, 0)
  // the clock going backwards fires nothing
  assert.equal(dueReminders({ ...base, lastMs: now.getTime(), nowMs: now.getTime() - 1 }).length, 0)
  // untimed event reminds at dusk
  due = dueReminders({ events, mine: { allnight: 15 }, duskOf, lastMs: new Date(2024, 11, 6, 18, 55).getTime(), nowMs: new Date(2024, 11, 6, 19, 1).getTime() })
  assert.deepEqual(due.map(d => [d.event.id, d.untimed]), [['allnight', true]])
})

test('old events without a time still work', () => {
  assert.equal(eventStart({ dateKey: '2024-12-6' }), null)
  assert.equal(relativeLabel(40 * 60000), 'in 40m')
  assert.equal(relativeLabel(-125 * 60000), '2h 05m ago')
})

console.log(`\n${passed} passed`)

// --------------------------------------------------------- 0.6.0 night hours + dawn warnings
test('night hours: 7 PM wake-up to 6 AM dawn by default, and custom hours', () => {
  const n = fallbackNight(new Date(2024, 11, 6, 23, 10))
  assert.equal(n.dusk.getHours(), 19); assert.equal(n.dawn.getHours(), 6); assert.equal(n.dawn.getDate(), 7); assert.equal(n.dark, true)
  const day = fallbackNight(new Date(2024, 11, 6, 18, 30))
  assert.equal(day.dark, false); assert.equal(day.dusk.getHours(), 19)
  const early = fallbackNight(new Date(2024, 11, 7, 5, 59))
  assert.equal(early.dark, true); assert.equal(early.dawn.getDate(), 7); assert.equal(early.dusk.getDate(), 6)
  assert.equal(fallbackNight(new Date(2024, 11, 7, 6, 0)).dark, false)
  const c = fallbackNight(new Date(2024, 11, 6, 20, 0), { wake: [20, 30], dawn: [5, 45] })
  assert.equal(c.dark, false); assert.equal(c.dusk.getMinutes(), 30); assert.equal(c.dawn.getHours(), 5); assert.equal(c.dawn.getMinutes(), 45)
})

test('dawn warnings fire once, only the closest after a jump, never after sunrise', () => {
  const nightOf = (d) => fallbackNight(d)
  const leads = DAWN_CHOICES['60,30,10']
  const t = (h, m, d = 7) => new Date(2024, 11, d, h, m).getTime()
  let w = dueDawnWarning({ lastMs: t(4, 58), nowMs: t(5, 0), nightOf, leads })
  assert.equal(w.lead, 60); assert.equal(w.dawn.getHours(), 6)
  assert.equal(dueDawnWarning({ lastMs: t(4, 58), nowMs: t(5, 0), nightOf, leads, fired: new Set(w.keys) }), null)
  w = dueDawnWarning({ lastMs: t(2, 0), nowMs: t(5, 52), nightOf, leads })
  assert.equal(w.lead, 10); assert.equal(w.keys.length, 3)
  assert.equal(dueDawnWarning({ lastMs: t(2, 0), nowMs: t(6, 5), nightOf, leads }), null)
  // from the evening before, across midnight
  w = dueDawnWarning({ lastMs: t(23, 0, 6), nowMs: t(5, 31), nightOf, leads })
  assert.equal(w.lead, 30)
  // from daytime: the coming dawn is tomorrow's
  assert.equal(dueDawnWarning({ lastMs: t(12, 0), nowMs: t(13, 0), nightOf, leads }), null)
  assert.equal(dueDawnWarning({ lastMs: t(4, 58), nowMs: t(5, 0), nightOf, leads: DAWN_CHOICES.off }), null)
  assert.equal(dueDawnWarning({ lastMs: t(5, 0), nowMs: t(4, 0), nightOf, leads }), null)
})
