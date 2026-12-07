// Calls 0.9 phone numbers (pure helpers). Run: node tests/calls-numbers-test.mjs
import assert from 'node:assert/strict'
import { formatNumber, normalizeNumber, newNumber, findByNumber, assignMissing, tappedAmong, shortDuration, digitsOf } from '../vtm-chronicle-phone-calls/scripts/numbers.js'

let n = 0
const t = (name, fn) => { fn(); n++; console.log('ok  ', name) }

t('formats ten digits', () => assert.equal(formatNumber('7025550142'), '(702) 555-0142'))
t('formats with a leading 1', () => assert.equal(formatNumber('1-702-555-0142'), '(702) 555-0142'))
t('formats seven digits', () => assert.equal(formatNumber('5550142'), '555-0142'))
t('leaves odd input alone', () => assert.equal(formatNumber('911'), '911'))
t('normalizes a local number to 702', () => assert.equal(normalizeNumber('555-0142'), '7025550142'))
t('normalizes 1+ten', () => assert.equal(normalizeNumber('+1 (725) 555-9000'), '7255559000'))
t('rejects short numbers', () => assert.equal(normalizeNumber('5550'), null))
t('new numbers are Vegas 555 numbers', () => {
  for (let i = 0; i < 50; i++) assert.match(newNumber(), /^(702|725)555\d{4}$/)
})
t('new numbers skip taken ones', () => {
  let k = 0
  const seq = [0, 0, 0, 0, 0.9, 0.5] // first two picks collide
  const rnd = () => seq[k++ % seq.length]
  const first = newNumber([], rnd); k = 0
  const second = newNumber([first], rnd)
  assert.notEqual(first, second)
})
const book = { a: '7025550142', b: '7255550142', c: '7025559999' }
t('finds an exact number', () => assert.equal(findByNumber(book, '(725) 555-0142'), 'b'))
t('seven digits prefer 702', () => assert.equal(findByNumber(book, '555-0142'), 'a'))
t('seven digits fall back to any area code', () => assert.equal(findByNumber({ b: '7255550142' }, '5550142'), 'b'))
t('unknown number is null', () => assert.equal(findByNumber(book, '702-555-1234'), null))
t('too short is null', () => assert.equal(findByNumber(book, '5550'), null))
t('assigns only the missing', () => {
  const added = assignMissing({ a: '7025550142' }, ['a', 'x', 'y', 'x'])
  assert.deepEqual(Object.keys(added).sort(), ['x', 'y'])
  assert.notEqual(added.x, added.y)
  assert.ok(!Object.values(added).includes('7025550142'))
})
t('tapped lines among the callers', () => assert.deepEqual(tappedAmong({ a: { tapped: true }, b: { tapped: false } }, ['a', 'b', null, 'a']), ['a']))
t('short duration', () => assert.equal(shortDuration(125000), '2:05'))
t('digitsOf', () => assert.equal(digitsOf('(702) 555-0142'), '7025550142'))
console.log(`all passed (${n})`)
