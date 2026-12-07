// Phone: Notes 0.7.0 rules. Run: node tests/notes-rules-test.mjs
import assert from 'node:assert/strict'
import * as R from '../vtm-chronicle-phone-notes/scripts/rules.js'

assert.equal(R.plainText('<div>Meet <b>Vic</b></div><div>at the&nbsp;Flamingo</div>'), 'Meet Vic\nat the Flamingo')
assert.equal(R.plainText(''), '')
assert.ok(R.isBlank('<div><br></div>'))
assert.ok(!R.isBlank('<p><img src="a.png"></p>'), 'a picture alone is not blank')

const n = { text: '<div>Leads on the Baron</div><div>Talked to the valet at Caesars</div><ul><li>ask Lou</li></ul>' }
assert.equal(R.titleOf(n), 'Leads on the Baron')
assert.equal(R.snippetOf(n), 'Talked to the valet at Caesars ask Lou')
assert.equal(R.titleOf({ text: '' }, 'New Note'), 'New Note')
assert.equal(R.titleOf({ title: 'Matchbook', html: '<p>Room 1408</p>' }), 'Matchbook')
assert.equal(R.snippetOf({ title: 'Matchbook', html: '<p>Room 1408</p>' }), 'Room 1408')

const now = new Date(2026, 10, 30, 22, 0).getTime()
const day = 864e5
const notes = [
  { id: 'a', text: 'a', updated: now - 1000 },
  { id: 'b', text: 'b', updated: now - 3 * day },
  { id: 'c', text: 'c', updated: now - 20 * day },
  { id: 'd', text: 'd', updated: now - 90 * day },
  { id: 'e', text: 'e', updated: now - 90 * day, pinned: true }
]
assert.deepEqual(R.sortNotes(notes).map(x => x.id), ['e', 'a', 'b', 'c', 'd'])
assert.deepEqual(R.groupNotes(notes, now).map(g => [g.key, g.notes.map(x => x.id).join('')]),
  [['pinned', 'e'], ['today', 'a'], ['week', 'b'], ['month', 'c'], ['earlier', 'd']])

assert.ok(R.matches(n, 'baron valet'))
assert.ok(!R.matches(n, 'baron prince'))
assert.ok(R.matches({ title: 'x', html: '', from: 'Lou Fontaine' }, 'fontaine'), 'search finds a handout by sender')
assert.ok(R.matches(n, '  '))

assert.ok(R.inFolder({ folder: 'f1' }, 'f1'))
assert.ok(!R.inFolder({ folder: 'f1' }, 'f2'))
assert.ok(R.inFolder({}, 'all'))
assert.ok(R.inFolder({ pinned: true }, 'pinned'))
assert.ok(R.inFolder({}, 'none'))

assert.equal(R.shortWhen(new Date(2026, 10, 30, 21, 5).getTime(), now), '9:05 PM')
assert.equal(R.shortWhen(new Date(2026, 10, 30, 0, 5).getTime(), now), '12:05 AM')
assert.equal(R.shortWhen(now - day, now), 'Yesterday')
assert.equal(R.shortWhen(new Date(2026, 10, 3).getTime(), now), 'Nov 3')
assert.ok(!/2026/.test(R.shortWhen(now - 200 * day, now)), 'no year, the chronicle keeps its own')

assert.equal(R.wordCount('<div>one two</div><div>three</div>'), 3)
assert.deepEqual(R.withoutBlank([{ id: 'x', text: '' }, { id: 'y', text: 'hi' }, { id: 'z', text: '' }], 'z').map(x => x.id), ['y', 'z'])

console.log('notes-rules-test: all passed')
