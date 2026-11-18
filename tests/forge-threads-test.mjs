// Forge 0.29.0: story threads, pressures and recaps that propose, in Node.
//   node tests/forge-threads-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const MOD = 'vtm-chronicle-forge'

const T = await import('../vtm-chronicle-forge/scripts/threads.js')
const R = await import('../vtm-chronicle-forge/scripts/register.js')

// --- threads
const threads = [
  { id: 't1', title: 'Who torched the Goose Island warehouse?', status: 'open', detail: 'The Sheriff suspects the coterie.', ties: ['The Sheriff'], updated: 3 },
  { id: 't2', title: 'The missing ghoul', status: 'open', detail: 'Rosa\'s ghoul vanished near the Rack.', updated: 5 },
  { id: 't3', title: 'A Tremere chantry wants a blood sample', status: 'dormant', detail: 'Kept from the Hooks tab.', updated: 1 },
  { id: 't4', title: 'Pigeons in the belfry', status: 'dormant', detail: 'A Malkavian prophecy about pigeons.', updated: 1 },
  { id: 't5', title: 'The Baron\'s debt', status: 'resolved', detail: 'Paid.', updated: 9 }
].map(T.normalizeThread)
ok(T.normalizeThread({ status: 'weird' }).status === 'open' && T.normalizeThread({}).title === 'Untitled thread', 'threads cleaned')
const got = T.threadsFor(threads, 'the Tremere want something from the coterie')
ok(/STORY THREADS IN PLAY[^\n]*\n- The missing ghoul[^\n]*\n- Who torched/.test(got.text), 'open threads, the most recently changed first')
ok(/THREADS KEPT FOR LATER[^\n]*\n- A Tremere chantry/.test(got.text) && !/Pigeons/.test(got.text), 'only the dormant ones that bear on it')
ok(!/Baron's debt/.test(got.text), 'resolved threads are not sent')
ok(got.open === 2 && got.dormant === 1 && got.keys.join() === 'thread:t2,thread:t1,thread:t3', 'counts and keys')
ok(T.threadsFor(threads, '', {}).dormant === 0, 'an empty request gets no dormant thread')
ok(T.threadsFor(threads, 'Tremere', { skip: new Set(['thread:t1', 'thread:t2', 'thread:t3']) }).text === '', 'a follow-up gets only what is new')
ok(T.threadsFor(threads, 'x', { open: 1, lineMax: 30 }).text.split('\n')[1].length <= 32, 'cut to the line\'s room and the count')

// --- pressures
const orgs = [
  { name: 'The Rack Rats', standing: -1, clock: { label: 'Blackmail the Seneschal', size: 6, filled: 5 } },
  { name: "The Prince's Court", standing: 1, clock: { label: 'Purge the Anarchs', size: 4, filled: 4 } },
  { name: 'Quiet Ones', clock: { label: 'Nothing yet', size: 6, filled: 2 } }
]
const boons = [{ id: 'b1', debtor: 'Rosa Delacroix', creditor: 'Ned Calloway', level: 'Major', status: 'called', what: 'her ghoul' }, { id: 'b2', debtor: 'Mack', creditor: 'Rosa', level: 'Minor' }]
const press = T.pressuresFor({ orgs, boons })
ok(/^PRESSURES/.test(press) && press.indexOf("The Prince's Court: Purge the Anarchs (COMES DUE now") < press.indexOf('The Rack Rats: Blackmail the Seneschal (5 of 6, one step from due'), 'due first, then one from due')
ok(/A boon called in: Rosa Delacroix owes Ned Calloway a Major boon/.test(press) && !/Mack/.test(press) && !/Quiet Ones/.test(press), 'called boons press; owed ones and far clocks do not')
ok(T.pressuresFor({ orgs: [], boons: [] }) === '', 'nothing presses, nothing sent')

// --- the recap's standing block and its proposals
const stand = T.recapStandingBlock({ threads, orgs, boons })
ok(/\[t1\] Who torched/.test(stand) && !/\[t5\]/.test(stand) && /The Rack Rats: Cold; next move: Blackmail the Seneschal \(5 of 6\)/.test(stand) && /\[b1\] Rosa Delacroix owes/.test(stand), 'the standing block')
const raw = {
  threads: [{ id: 't1', status: 'resolved', detail: 'The Brujah did it.' }, { title: 'The Seneschal\'s ledger', status: 'open', detail: 'Ned has it.', ties: ['Ned Calloway'] }, { id: 't2', title: 'The missing ghoul', status: 'open', detail: 'Rosa\'s ghoul vanished near the Rack.' }],
  organizations: [{ name: 'rack rats', standing: 3, clock: 1, why: 'The coterie exposed Ned.' }, { name: "The Prince's Court", standing: 0, clock: 1 }, { name: 'Nobody Inc', standing: 1 }],
  boons: [{ id: 'b1', status: 'paid' }, { debtor: 'The Rack Rats', creditor: 'Mack Ferris', level: 'minor', what: 'silence' }, { debtor: '', creditor: 'x' }],
  people: [{ name: 'ned calloway', note: 'Now hunted by his own gang.' }, { name: 'A Stranger', note: 'x' }]
}
const rows = T.recapProposals(raw, { threads, orgs, boons, castNames: ['Ned Calloway', 'Rosa Delacroix'] })
const by = k => rows.filter(r => r.kind === k)
ok(by('thread').length === 2 && by('thread')[0].change === 'open → resolved' && by('thread')[0].data.title.startsWith('Who torched') && by('thread')[1].label === "New thread: The Seneschal's ledger", 'threads: a changed one and a new one; an unchanged one is left out')
ok(by('org').length === 1 && by('org')[0].change === 'Cold → Unknown; next move 5 → 6 of 6' && by('org')[0].data.standing === 1, `organizations: one step at most, the clock, a due clock not advanced, unknown ones skipped (${by('org').map(r => r.change)})`)
ok(by('boon').length === 2 && by('boon')[0].change === 'called → paid' && by('boon')[1].change === 'Minor, owed', 'boons: a status change and a new one; a half-empty one is skipped')
ok(by('person').length === 1 && by('person')[0].label === 'Ned Calloway', 'people: only the cast\'s')
ok(new Set(rows.map(r => r.key)).size === rows.length, 'every row has its own key')
ok(T.personNoteHtml('Session 3', 'Hunted <now>', new Date('2026-11-16T00:00:00Z')) === '<p><strong>Session 3 (2026-11-16):</strong> Hunted &lt;now&gt;</p>', 'the line for a sheet')
ok(/## In play\n- \*\*Who torched/.test(T.threadsMarkdown(threads)) && /## Resolved/.test(T.threadsMarkdown(threads)), 'the threads page')

// --- the recap prompt and spec
const PS = await import('../vtm-chronicle-forge/scripts/prompts-session.js')
ok(/"organizations": \[ \{ "name": "the exact name from ORGANIZATIONS"/.test(PS.recapSystemPrompt()) && /never more than one step/.test(PS.recapSystemPrompt()), 'the recap prompt asks for proposals')
ok(/WHERE THINGS STAND BEFORE THIS SESSION[\s\S]*\[t1\]/.test(PS.buildRecapRequest({ scriptSummary: '', liveLog: 'x', context: '', standing: stand })), 'the recap request carries where things stand')
const SS = await import('../vtm-chronicle-forge/scripts/spec-session.js')
const rec = SS.normalizeRecap({ title: 'S', recap: 'r', ...raw, people: [...raw.people, 'junk'] })
ok(rec.proposed.threads.length === 3 && rec.proposed.people.length === 2 && rec.proposed.organizations.length === 3, 'the recap keeps its proposals (objects only)')

// --- the live world: threads saved, proposals applied
const flagsOf = obj => ({
  getFlag: (scope, key) => obj.flags?.[scope]?.[key],
  async setFlag (scope, key, v) { obj.flags[scope] ??= {}; obj.flags[scope][key] = structuredClone(v) },
  async unsetFlag (scope, key) { delete obj.flags?.[scope]?.[key] }
})
const coll = arr => Object.assign(arr, { contents: arr, get: id => arr.find(x => x.id === id) })
let uid = 0
const mkPage = (j, d) => {
  const p = { id: `p${++uid}`, name: d.name, sort: d.sort ?? 0, text: d.text ?? {}, flags: structuredClone(d.flags ?? {}) }
  Object.assign(p, flagsOf(p), {
    async update (u) { for (const [k, v] of Object.entries(u)) { if (k === 'name') p.name = v; else if (k === 'text') p.text = v; else { const [, scope, key] = k.split('.'); p.flags[scope] ??= {}; p.flags[scope][key] = structuredClone(v) } } },
    async delete () { j.pages.splice(j.pages.indexOf(p), 1) }
  })
  return p
}
const journals = coll([])
globalThis.CONST = { JOURNAL_ENTRY_PAGE_FORMATS: { MARKDOWN: 2 }, DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0 } }
globalThis.foundry = { utils: { randomID: () => `r${++uid}` } }
globalThis.JournalEntry = {
  async create (d) {
    const j = { id: `j${++uid}`, name: d.name, flags: structuredClone(d.flags ?? {}), pages: coll([]) }
    Object.assign(j, flagsOf(j), { async createEmbeddedDocuments (t, list) { const made = list.map(x => mkPage(j, x)); j.pages.push(...made); return made } })
    for (const p of d.pages ?? []) j.pages.push(mkPage(j, p))
    journals.push(j)
    return j
  }
}
const ned = { id: 'ned', name: 'Ned Calloway', type: 'spc', system: { spcType: 'vampire', biography: '<p>An information broker of the Rack with a long enough story to count.</p>', privatenotes: '<p>Old note.</p>' }, flags: {}, items: coll([]), prototypeToken: {}, hasPlayerOwner: false }
Object.assign(ned, flagsOf(ned), { async update (u) { ned.system.privatenotes = u['system.privatenotes'] } })
globalThis.game = { user: { isGM: true }, journal: journals, actors: coll([ned]) }

const RW = await import('../vtm-chronicle-forge/scripts/register-world.js')
ok(RW.threadsContext('anything').text === '' && RW.getThreads().length === 0, 'no Register yet, nothing sent and nothing written')
await RW.addThread({ title: 'Who torched the Goose Island warehouse?', status: 'open', detail: 'Suspects.' })
await RW.addThread({ title: 'A Tremere chantry wants a blood sample', status: 'dormant' })
const saved = RW.getThreads()
ok(saved.length === 2 && saved.every(t => t.id && t.at), 'threads saved with ids')
ok(/In play\n- \*\*Who torched/.test(RW.findRegister().pages.find(p => p.getFlag(MOD, 'threadsPage')).text.markdown), 'and their page')
const rats = await RW.saveOrg({ name: 'The Rack Rats', standing: -1, clock: { label: 'Blackmail the Seneschal', size: 6, filled: 5 } })
await RW.saveBoons([{ debtor: 'Rosa Delacroix', creditor: 'Ned Calloway', level: 'Major', status: 'called' }])
const ctx = RW.threadsContext('the Tremere', undefined, { pressures: true })
ok(ctx.open === 1 && ctx.dormant === 1 && /COMES DUE|one step from due/.test(ctx.pressures) && /A boon called in/.test(ctx.pressures), 'threads and pressures from the world')
ok(RW.threadsContext('x').pressures === '', 'pressures only when asked for (the Co-GM, the Session tab)')
const liveRows = T.recapProposals({
  threads: [{ id: saved[0].id, status: 'resolved', detail: 'The Brujah did it.' }, { title: 'The Seneschal\'s ledger', status: 'open', detail: 'Ned has it.' }],
  organizations: [{ name: 'The Rack Rats', standing: 1, clock: 1, why: 'x' }],
  boons: [{ id: RW.getBoons()[0].id, status: 'paid' }, { debtor: 'The Rack Rats', creditor: 'Mack Ferris', level: 'Minor', what: 'silence' }],
  people: [{ name: 'Ned Calloway', note: 'Hunted by his own gang.' }]
}, { threads: RW.getThreads(), orgs: RW.getOrgs(), boons: RW.getBoons(), castNames: ['Ned Calloway'] })
const { done, failed } = await RW.applyProposals(liveRows, { title: 'Session 4' })
ok(done.length === 6 && !failed.length, `every ticked row applied (${done.length}, failed ${failed})`)
ok(RW.getThreads().find(t => t.id === saved[0].id).status === 'resolved' && RW.getThreads().some(t => t.title === "The Seneschal's ledger" && t.source === 'Session 4'), 'threads resolved and added')
const r2 = RW.getOrg(rats.id)
ok(r2.standing === 0 && r2.clock.filled === 6, 'standing stepped and the clock advanced')
ok(RW.getBoons()[0].status === 'paid' && RW.getBoons().length === 2, 'a boon paid and a new one added')
ok(/Old note\.<\/p><p><strong>Session 4 \(\d{4}-\d\d-\d\d\):<\/strong> Hunted by his own gang\.<\/p>$/.test(ned.system.privatenotes), 'a line at the end of his GM notes, keeping what was there')
const none = await RW.applyProposals([{ kind: 'org', label: 'Gone', data: { id: 'zz', name: 'Gone' } }, { kind: 'person', label: 'Nobody', data: { name: 'Nobody', note: 'x' } }])
ok(none.failed.join() === 'Gone,Nobody' && !none.done.length, 'what cannot be applied is reported')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
