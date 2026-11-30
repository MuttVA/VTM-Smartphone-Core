// Night Desk 0.6: the Storyteller's inbox readers and timed drops (pure parts, no Foundry).
//   node tests/nightdesk-inbox-drops-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

globalThis.foundry = { utils: { randomID: () => Math.random().toString(36).slice(2, 12) } }

const { messagesWaiting, feedWaiting, bankWaiting } = await import('../vtm-chronicle-nightdesk/scripts/inbox.js')
const { normalizeDrop, isDue, describe } = await import('../vtm-chronicle-nightdesk/scripts/drops.js')

/* ---------------- Messages ---------------- */
const pcs = new Set(['pcA', 'pcB'])
const isPc = (id) => pcs.has(id)
const conv = (a, b, msgs, readUpTo = {}) => ({ id: [a, b].sort().join('::'), participants: [a, b].sort(), messages: msgs, readUpTo })
const m = (from, t, text = 'hi', extra = {}) => ({ id: `${from}${t}`, senderActorId: from, timestamp: t, text, kind: 'text', ...extra })

let rows = messagesWaiting({
  c1: conv('pcA', 'npc1', [m('pcA', 1), m('npc1', 2), m('pcA', 3, 'you there?'), m('pcA', 4, 'hello??')], { npc1: 2 }),
  c2: conv('pcA', 'pcB', [m('pcA', 5)]), // PC to PC: nobody's homework
  c3: conv('pcB', 'npc2', [m('pcB', 6), m('npc2', 7, 'later')]), // NPC answered last
  c4: conv('pcB', 'npc3', [m('pcB', 8)], { npc3: 8 }), // already read
  c5: conv('pcA', 'npc4', [m('pcA', 9, '', { kind: 'image' })]),
  c6: conv('pcA', 'npcHeld', [m('pcA', 10)])
}, isPc, (id) => id === 'npcHeld')
ok(rows.length === 2, `two Messages rows waiting (got ${rows.length})`)
const r1 = rows.find(r => r.npcId === 'npc1')
ok(r1 && r1.count === 2 && r1.pcId === 'pcA' && r1.text === 'hello??', 'npc1: two unread, latest text, from pcA')
ok(rows.find(r => r.npcId === 'npc4')?.text.includes('Photo'), 'a photo previews as a photo')
ok(!rows.some(r => r.npcId === 'npcHeld'), 'an NPC phone a player holds is theirs, not the inbox')
ok(messagesWaiting(undefined, isPc).length === 0, 'no store, no rows')

/* ---------------- Nightfeed ---------------- */
const thread = (members, msgs, read = {}) => ({ id: members.slice().sort().join('--'), members, messages: Object.fromEntries(msgs.map(x => [x.id, x])), read })
const fm = (from, created, text = 'dm') => ({ id: `${from}${created}`, from, created, text })
rows = feedWaiting([
  thread(['pcA', 'p_lvrj'], [fm('pcA', 1, 'tip for you')]),
  thread(['pcB', 'npc1'], [fm('pcB', 2), fm('npc1', 3)]), // answered
  thread(['pcA', 'pcB'], [fm('pcA', 4)]),
  thread(['pcB', 'p_brand'], [fm('pcB', 5)], { p_brand: 9 }), // read
  { ...thread(['pcA', 'p_gone'], [fm('pcA', 6)]), deleted: true }
], isPc)
ok(rows.length === 1 && rows[0].side === 'p_lvrj' && rows[0].text === 'tip for you', 'one Nightfeed DM waiting, to the persona')

/* ---------------- Bank ---------------- */
const actor = (id, pending) => ({ id, getFlag: (mod, key) => (mod === 'vtm-chronicle-phone-bank' && key === 'account' ? { balance: 10, pending } : null) })
rows = bankWaiting([actor('pcA', [{ id: 'p1', at: 5, merchant: 'Valet', amount: 40, status: 'review' }, { id: 'p2', status: 'prompted' }]), actor('pcB', []), { id: 'x', getFlag: () => null }])
ok(rows.length === 1 && rows[0].pendingId === 'p1' && rows[0].text.startsWith('Valet'), 'one bank payment waiting for review')

/* ---------------- drops ---------------- */
ok(normalizeDrop({ kind: 'text', from: 'npc1', to: 'pcA', text: 'meet me', trigger: { type: 'time', at: 1000 } })?.status === 'waiting', 'a text drop is valid')
ok(normalizeDrop({ kind: 'text', from: 'npc1', to: 'pcA', text: '', trigger: { type: 'time', at: 1000 } }) === null, 'a text drop needs text')
ok(normalizeDrop({ kind: 'call', from: 'npc1', to: 'pcA', trigger: { type: 'time', at: 0 } }) === null, 'a time drop needs a time')
ok(normalizeDrop({ kind: 'charge', to: 'pcA', amount: 0, trigger: { type: 'scene', sceneId: 's1' } }) === null, 'a charge needs an amount')
ok(normalizeDrop({ kind: 'charge', to: 'pcA', amount: '12.345', trigger: { type: 'scene', sceneId: 's1' } })?.amount === 12.35, 'amounts round to cents')
ok(normalizeDrop({ kind: 'post', text: 'BREAKING', trigger: { type: 'scene', sceneId: 's1' } })?.persona === 'Anonymous', 'a post with no author is Anonymous')
ok(normalizeDrop({ kind: 'nope', trigger: { type: 'time', at: 5 } }) === null, 'an unknown kind is refused')

const timed = normalizeDrop({ kind: 'call', from: 'npc1', to: 'pcA', trigger: { type: 'time', at: 5000 } })
ok(!isDue(timed, { now: 4999 }) && isDue(timed, { now: 5000 }) && isDue(timed, { now: 9000 }), 'a time drop is due once the chronicle clock reaches it')
ok(!isDue(timed, { now: null }), 'no Calendar, no time drops')
ok(!isDue({ ...timed, status: 'sent' }, { now: 9000 }), 'a sent drop never fires again')
const scened = normalizeDrop({ kind: 'deposit', to: 'pcA', amount: 5, trigger: { type: 'scene', sceneId: 's1' } })
ok(isDue(scened, { sceneId: 's1' }) && !isDue(scened, { sceneId: 's2' }), 'a scene drop is due when its scene is active')

globalThis.game = { actors: { get: (id) => ({ pcA: { name: 'Mara' }, npc1: { name: 'Sheriff' } })[id] } }
ok(describe(timed) === 'Sheriff calls Mara', `describe a call (${describe(timed)})`)
ok(describe(scened).includes('pays Mara'), 'describe a deposit')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
