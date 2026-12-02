// Maps 0.5.0 rules: node tests/map-rules-test.mjs
import assert from 'node:assert/strict'
import {
  KINDS, kindOf, visOf, canSee, canEdit, cityBox, inBox, shortPlaceName,
  matchPins, newestSightings, heatRadius, clampHeat, planMigration, safeColor
} from '../vtm-chronicle-phone-map/scripts/map-rules.js'

let passed = 0
const test = (name, fn) => { fn(); passed++; console.log(`ok  ${name}`) }

test('old pins read their kind from the icon', () => {
  assert.equal(kindOf({ icon: 'fa-solid fa-house' }), 'haven')
  assert.equal(kindOf({ icon: 'fa-solid fa-skull' }), 'kill')
  assert.equal(kindOf({ icon: 'nonsense' }), 'pin')
  assert.equal(kindOf({ kind: 'elysium', icon: 'fa-solid fa-house' }), 'elysium')
  assert.equal(kindOf({ kind: 'bogus' }), 'pin')
})

test('old pins are public', () => {
  assert.equal(visOf({}), 'public')
  assert.equal(visOf({ vis: 'weird' }), 'public')
  assert.equal(visOf({ vis: 'coterie' }), 'coterie')
})

const me = { userId: 'u1', isGM: false, actorId: 'a1', coterieIds: ['c1'] }
const other = { userId: 'u2', isGM: false, actorId: 'a2', coterieIds: ['c2'] }
const gm = { userId: 'g', isGM: true }

test('who sees what', () => {
  const pub = { vis: 'public', creatorUserId: 'u2' }
  const priv = { vis: 'private', creatorUserId: 'u1' }
  const cot = { vis: 'coterie', coterieId: 'c1', creatorUserId: 'u3' }
  const secret = { vis: 'gm', creatorUserId: 'g' }
  assert.ok(canSee(pub, me) && canSee(pub, other))
  assert.ok(canSee(priv, me))
  assert.ok(!canSee(priv, other))
  assert.ok(canSee(cot, me))
  assert.ok(!canSee(cot, other))
  assert.ok(!canSee({ vis: 'coterie', coterieId: null, creatorUserId: 'u3' }, me))
  assert.ok(canSee({ vis: 'coterie', coterieId: 'c9', creatorUserId: 'u1' }, me), 'maker always sees own')
  assert.ok(!canSee(secret, me))
  for (const it of [pub, priv, cot, secret]) assert.ok(canSee(it, gm))
})

test('only the maker or a GM may change a pin', () => {
  assert.ok(canEdit({ creatorUserId: 'u1' }, me))
  assert.ok(!canEdit({ creatorUserId: 'u1' }, other))
  assert.ok(canEdit({ creatorUserId: 'u1' }, gm))
  // pins from before 0.3 only carried a character
  assert.ok(canEdit({ creatorActorId: 'a1' }, me))
  assert.ok(!canEdit({ creatorActorId: 'a1' }, other))
  assert.ok(!canEdit({}, other))
})

test('search box covers the Las Vegas valley and not California', () => {
  const box = cityBox({ lat: 36.1699, lng: -115.1398 })
  assert.ok(inBox(box, 36.1707, -115.1446), 'Fremont Street')
  assert.ok(inBox(box, 36.0397, -114.9819), 'Henderson')
  assert.ok(inBox(box, 36.1989, -115.1175), 'North Las Vegas')
  assert.ok(inBox(box, 36.1590, -115.3300), 'Summerlin')
  assert.ok(!inBox(box, 37.5483, -121.9886), 'Fremont, CA')
  assert.ok(!inBox(box, 36.0544, -112.1401), 'Grand Canyon')
  assert.equal(cityBox(null).length, 4)
})

test('place names are shortened', () => {
  const r = shortPlaceName('Fremont Street Experience, Fremont Street, Downtown, Las Vegas, Clark County, Nevada, 89101, United States')
  assert.equal(r.title, 'Fremont Street Experience')
  assert.equal(r.detail, 'Fremont Street, Downtown')
})

test('pin search: label start, then contains, then notes', () => {
  const items = [
    { id: '1', type: 'marker', label: 'The Elysium at Caesars' },
    { id: '2', type: 'marker', label: 'Elysium (old)' },
    { id: '3', type: 'marker', label: 'Bar', description: 'near the elysium' },
    { id: '4', type: 'line', label: 'Elysium route' }
  ]
  assert.deepEqual(matchPins(items, 'elysium').map(i => i.id), ['2', '1', '3'])
  assert.deepEqual(matchPins(items, ''), [])
})

test('newest sighting per person', () => {
  const items = [
    { id: 'a', kind: 'seen', spcActorId: 'x', seenAt: 1 },
    { id: 'b', kind: 'seen', spcActorId: 'x', seenAt: 5 },
    { id: 'c', kind: 'seen', spcName: 'Lady Q', seenAt: 2 },
    { id: 'd', kind: 'seen', spcName: 'lady q ', seenAt: 3 },
    { id: 'e', kind: 'pin', seenAt: 9 }
  ]
  assert.deepEqual([...newestSightings(items)].sort(), ['b', 'd'])
})

test('heat and colors', () => {
  assert.equal(clampHeat(0), 1)
  assert.equal(clampHeat(9), 5)
  assert.ok(heatRadius(5) > heatRadius(1))
  assert.equal(safeColor('nope', 'elysium'), KINDS.elysium.color)
  assert.equal(safeColor('#123456', 'elysium'), '#123456')
})

test('migration sends player pins to their makers', () => {
  const items = {
    p1: { id: 'p1', creatorUserId: 'u1' },
    p2: { id: 'p2', creatorActorId: 'a2' },
    p3: { id: 'p3', creatorUserId: 'g' },
    p4: { id: 'p4' }
  }
  const moves = planMigration(items, ['u1', 'u2'], (a) => (a === 'a2' ? 'u2' : null))
  assert.deepEqual(moves, { u1: ['p1'], u2: ['p2'] })
})

console.log(`\n${passed} passed`)
