// Nightfeed 0.11 After Dark helpers and Bleedr 0.2 spice. Run: node tests/after-dark-test.mjs
import assert from 'node:assert/strict'
import { CAST, thirstTrap, gossipPost, blindItem, afterDarkPost, nextAfterDark, THIRSTY_LINES } from '../vtm-chronicle-phone-feed/scripts/after-dark.js'
import { generateProfile, normalizeProfile, DATE_LINES, SPICES, normSpice, INTENTS } from '../vtm-chronicle-phone-dating/scripts/data.js'

let passed = 0
let failed = 0
const test = (name, fn) => { try { fn(); passed++ } catch (err) { failed++; console.error(`FAIL ${name}\n  ${err.message}`) } }

test('cast handles are unique and short', () => {
  const handles = CAST.map(c => c.handle)
  assert.equal(new Set(handles).size, handles.length)
  for (const h of handles) assert.match(h, /^[a-z0-9]{3,20}$/)
})
test('thirst traps come from a non-gossip account, with a blurred photo and the After Dark tag', () => {
  for (let i = 0; i < 50; i++) {
    const t = thirstTrap()
    assert.ok(CAST.find(c => c.handle === t.persona.handle && c.kind !== 'gossip'))
    assert.ok(t.photos.length >= 1 && t.photos.length <= 2)
    assert.equal(t.spicy, true)
    assert.ok(!t.text.includes('{place}'))
  }
})
test('gossip comes from a gossip account and fills the place', () => {
  for (let i = 0; i < 50; i++) {
    const g = gossipPost(5)
    assert.ok(CAST.find(c => c.handle === g.persona.handle && c.kind !== 'thirst'))
    assert.ok(!g.text.includes('{place}'))
    assert.equal(g.spicy, false)
  }
})
test('blind items use the hint and never a placeholder', () => {
  const b = blindItem('the new face in the leather jacket')
  assert.ok(b.text.includes('the new face in the leather jacket'))
  assert.ok(!/\{hint\}|\{place\}/.test(blindItem('').text))
})
test('After Dark pace: off never schedules, lively sooner than slow', () => {
  assert.equal(nextAfterDark('off', 0), null)
  const mid = () => 0.5
  assert.ok(nextAfterDark('lively', 0, mid) < nextAfterDark('slow', 0, mid))
  assert.ok(afterDarkPost(0, () => 0.1).spicy)
  assert.ok(THIRSTY_LINES.length > 10)
})
test('spice: unknown falls back to steamy; steamy profiles always have an intent from the steamy list', () => {
  assert.deepEqual(SPICES, ['sweet', 'flirty', 'steamy'])
  assert.equal(normSpice('nope'), 'steamy')
  for (let i = 0; i < 30; i++) {
    const p = generateProfile({ spice: 'steamy' })
    assert.ok(INTENTS.steamy.includes(p.intent))
    assert.ok(p.opener && p.bio)
  }
  assert.ok(INTENTS.sweet.includes(generateProfile({ spice: 'sweet' }).intent))
})
test('intent survives normalizeProfile and date lines exist for every spice', () => {
  assert.equal(normalizeProfile({ name: 'A', intent: 'Just tonight' }).intent, 'Just tonight')
  assert.equal(normalizeProfile({ name: 'A' }).intent, '')
  for (const s of SPICES) { assert.ok(DATE_LINES.yes[s].length); assert.ok(DATE_LINES.no[s].length) }
})

console.log(`${passed} passed, ${failed} failed`)
if (failed) process.exit(1)
