// Phone: Contacts 0.14.0: the pure rules (A-Z, search, Recent, groups, times).
//   node tests/contacts-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const R = await import('../vtm-chronicle-phone-contacts/scripts/rules.js')

// --- sections and search
const list = [{ name: 'Zed' }, { name: 'ángel' }, { name: 'Bri' }, { name: '9 Lives' }, { name: 'bob' }].sort(R.byName)
ok(list.map(c => c.name).join() === '9 Lives,ángel,bob,Bri,Zed', 'sort ignores case and accents')
const secs = R.sectionByLetter(list)
ok(secs.map(s => s.letter).join() === 'A,B,Z,#', 'A-Z sections with # last')
ok(secs[1].items.length === 2, 'two under B')
const c = { name: 'Lucky Lou', titles: ['Informant', null], notes: 'runs the Fremont card room' }
ok(R.matchesSearch(c, 'lou fremont'), 'search hits name and notes')
ok(R.matchesSearch(c, 'INFORM'), 'search hits titles, any case')
ok(R.matchesSearch(c, 'neon', { groups: ['Neon Saints'] }), 'search hits group names')
ok(!R.matchesSearch(c, 'lou sire'), 'every word must match')
ok(R.matchesSearch(c, '  '), 'empty search matches all')

// --- recents
const me = 'ME'
const calls = [
  { callerActorId: 'A', calleeActorId: me, status: 'missed', startedAt: 100, endedAt: 130 },
  { callerActorId: me, calleeActorId: 'B', status: 'ended', startedAt: 200, endedAt: 260 },
  { callerActorId: me, calleeActorId: 'C', status: 'ringing', startedAt: 900 },
  { callerActorId: 'X', calleeActorId: 'Y', status: 'ended', startedAt: 999, endedAt: 1000 },
  { callerActorId: me, calleeActorId: 'D', status: 'missed', startedAt: 50, endedAt: 60 }
]
const conversations = [
  { participants: ['A', me], readUpTo: { [me]: 300 }, messages: [
    { senderActorId: 'A', text: 'old', timestamp: 300 },
    { senderActorId: 'A', text: 'you up?', timestamp: 400 },
    { senderActorId: 'A', text: '', imageUrl: 'x.png', timestamp: 500 }
  ] },
  { participants: [me, 'B'], messages: [{ senderActorId: me, text: 'hi', timestamp: 150 }] },
  { participants: ['P', 'Q'], messages: [{ senderActorId: 'P', text: 'not mine', timestamp: 2000 }] },
  { participants: [me, 'E'], messages: [] }
]
const rec = R.buildRecents({ myActorId: me, calls, conversations })
ok(rec.map(r => r.actorId).join() === 'A,B,D', 'one row per person, newest first, others and live calls ignored')
const a = rec[0]
ok(a.kind === 'text' && a.preview === 'Photo' && a.unread === 2 && !a.initiated, 'A: last touch is a photo text, 2 unread, never contacted first')
const b = rec[1]
ok(b.kind === 'call' && b.outgoing && b.initiated && R.callLabel(b) === 'Outgoing call', 'B: the later call wins over the earlier text')
ok(R.callLabel(rec[2]) === 'No answer', 'D: outgoing unanswered')
ok(R.callLabel({ missed: true }) === 'Missed call', 'missed label')
ok(R.buildRecents({ myActorId: null, calls, conversations }).length === 0, 'no actor, no recents')
ok(R.previewOf({ text: 'x'.repeat(80) }).length === 48, 'long previews are cut')

// --- times
const now = new Date(2026, 11, 1, 22, 0).getTime()
ok(R.relativeTime(now - 20e3, now) === 'now', 'now')
ok(R.relativeTime(now - 5 * 60e3, now) === '5m', 'minutes')
ok(R.relativeTime(now - 3 * 3600e3, now) === '3h', 'hours today')
ok(R.relativeTime(now - 24 * 3600e3, now) === 'Yesterday', 'yesterday')
ok(/^[A-Z][a-z]{2} \d+$/.test(R.relativeTime(now - 30 * 24 * 3600e3, now)), 'older shows a date')

// --- groups
ok(R.actorIdFromUuid('Actor.abc') === 'abc' && R.actorIdFromUuid('Compendium.x.y.Actor.q1') === 'q1' && R.actorIdFromUuid('Item.z') === null, 'uuid to actor id')
const groups = [
  { id: 'g1', name: 'Zeta Coterie', memberIds: ['ME', 'A'], canSee: false },
  { id: 'g2', name: 'Alpha Cell', memberIds: ['A'], canSee: true },
  { id: 'g3', name: 'Hidden Primogen', memberIds: ['A'], canSee: false }
]
const vis = R.visibleGroups(groups, me)
ok(vis.map(g => g.id).join() === 'g1,g2', 'your own group first, hidden groups left out')
ok(vis[0].mine && !vis[1].mine, 'mine flag')
ok(R.groupTypeLabel('coterie') === 'Coterie' && R.groupTypeLabel('krewe') === 'Krewe' && R.groupTypeLabel(null) === 'Group', 'type labels')

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
