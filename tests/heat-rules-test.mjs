// Heat 0.1.0 pure rules.  node tests/heat-rules-test.mjs
import * as R from '../vtm-chronicle-heat/scripts/rules.js'
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

ok(R.clampHeat(9) === 5 && R.clampHeat(-2) === 0 && R.clampHeat('2.6') === 3, 'clamp')
ok(R.tierKey(0) === 'Clean' && R.tierKey(5) === 'Burned', 'tiers')

// sources
ok(R.riseFor({ type: 'links.seen' }) === 2, 'seen +2')
ok(R.riseFor({ type: 'links.spree' }) === 1, 'spree +1')
ok(R.riseFor({ type: 'job.failed', data: { heat: 2 } }) === 2, 'job uses data.heat')
ok(R.riseFor({ type: 'job.failed', data: { heat: 0 } }) === 0, 'job heat 0 means none')
ok(R.riseFor({ type: 'heat.up' }) === 0, 'own events ignored')
ok(R.actorsOf({ actorId: 'a', data: { actorIds: ['b', 'c', 'b'] } }).join() === 'b,c', 'crew wins, deduped')
ok(R.actorsOf({ actorId: 'a' }).join() === 'a', 'actorId fallback')
ok(R.actorsOf({}).length === 0, 'nobody')

// change
let s = { actors: {} }
let r = R.applyChange(s, 'a', 2, { why: 'seen', source: 'links.seen', now: 1000 })
ok(r.level === 2 && r.was === 0 && r.entry.raisedAt === 1000 && r.entry.log[0].delta === 2, 'raise')
ok(s.actors.a === undefined, 'old state untouched')
s = r.state
r = R.applyChange(s, 'a', 9, { now: 2000 })
ok(r.level === 5 && r.entry.log[0].delta === 3, 'capped at 5, log shows the real step')
s = r.state
r = R.applyChange(s, 'a', 1, { now: 2500 })
ok(r.state === r.state && r.level === 5 && r.entry.log.length === 2, 'no change at cap adds no log')
r = R.applyChange(s, 'a', 0, { set: 1, now: 3000 })
ok(r.level === 1 && r.entry.log[0].delta === -4, 'set')
s = r.state

// lay low
s = R.startLayLow(s, 'a', 10000)
ok(s.actors.a.layLow.since === 10000, 'lay low starts')
ok(R.startLayLow({ actors: {} }, 'z', 1) .actors.z === undefined, 'cannot lay low with no heat')
ok(R.nextDropAt(R.entryOf(s, 'a'), 20) === 10000 + 20 * 60000, 'next drop')
ok(R.nextDropAt(R.entryOf(s, 'a'), 0) === null, 'off when minutes 0')
let t = R.tickLayLow(s, 20, 10000 + 19 * 60000)
ok(t.dropped.length === 0, 'not yet')
s = R.applyChange(s, 'a', 2, { now: 20000 }).state
ok(s.actors.a.layLow === null && s.actors.a.level === 3, 'raising ends laying low')
s = R.startLayLow(s, 'a', 100000)
t = R.tickLayLow(s, 20, 100000 + 20 * 60000)
ok(t.dropped.length === 1 && t.state.actors.a.level === 2 && t.state.actors.a.layLow.lastDrop === 100000 + 20 * 60000, 'one fang drained, clock restarts')
ok(t.state.actors.a.layLow.since === 100000, 'since kept')
t = R.tickLayLow(t.state, 20, 100000 + 200 * 60000)
ok(t.state.actors.a.level === 1, 'only one fang per tick')
t = R.tickLayLow(t.state, 20, 100000 + 400 * 60000)
ok(t.state.actors.a.level === 0 && t.state.actors.a.layLow === null, 'clean ends laying low')
s = R.stopLayLow(R.startLayLow(R.applyChange({ actors: {} }, 'b', 2).state, 'b'), 'b')
ok(s.actors.b.layLow === null, 'stop')

// dawn
let d = R.coolAll({ actors: { a: { level: 3, log: [] }, b: { level: 0, log: [] }, c: { level: 1, log: [] } } }, 1, 5)
ok(d.cooled.length === 2 && d.state.actors.a.level === 2 && d.state.actors.c.level === 0, 'dawn cools those with heat')
ok(R.coolAll({ actors: { a: { level: 3 } } }, 0).cooled.length === 0, 'dawn off')

// city link
ok(R.shouldHeatCity({ cityAt: 0 }, 3, 4, 1e9), 'reaching 4 heats the city')
ok(!R.shouldHeatCity({ cityAt: 0 }, 4, 5, 1e9), 'already hunted')
ok(!R.shouldHeatCity({ cityAt: 1e9 - 3600000 }, 2, 4, 1e9), 'once a night')
ok(R.shouldHeatCity({ cityAt: 1e9 - 13 * 3600000 }, 2, 4, 1e9), 'next night again')

ok(R.shortWait(0) === 'now' && R.shortWait(61000) === '2m' && R.shortWait(3600000) === '1h' && R.shortWait(3900000) === '1h 5m', 'shortWait')

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
