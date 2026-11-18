// Forge 0.26.0: the Chronicle History and the story so far, in Node.
//   node tests/forge-history-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const MOD = 'vtm-chronicle-forge'

const D = await import('../vtm-chronicle-forge/scripts/digest.js')

// pure: stretches, fitting
const recaps = Array.from({ length: 10 }, (_, i) => ({ title: `Session ${String(i + 1).padStart(2, '0')}`, notes: 'n'.repeat(2500) }))
const st = D.stretches(recaps)
ok(st.every(g => g.recaps.reduce((n, r) => n + r.notes.length + r.title.length, 0) <= 9000 && g.recaps.length <= 4), 'no stretch carries more than 9,000 chars of notes or 4 sessions')
ok(st.flatMap(g => g.recaps).length === 10 && st[0].label === 'Session 01 to Session 03', 'every session in order, labelled')
ok(D.stretchWords(4) === 260 && D.stretchWords(40) === 120, 'words per stretch')
const digest = D.assembleDigest('The coterie holds the Rack.', [{ label: 'Session 01 to Session 03', text: 'a'.repeat(3000) }, { label: 'Session 04 to Session 06', text: 'b'.repeat(3000) }, { label: 'Session 07', text: 'c'.repeat(3000) }])
ok(D.digestParts(digest).length === 4 && D.digestParts(digest)[0].heading === D.STAND_HEADING, 'digest parts')
const fit = D.fitDigest(digest, 7000)
ok(fit.startsWith(`## ${D.STAND_HEADING}`) && fit.includes('ccc') && fit.includes('bbb') && !fit.includes('aaa'), 'fit keeps Where things stand and the latest stretches')
ok(/not sent for room: Session 01 to Session 03/.test(fit), 'fit names what it left out')
ok(D.fitDigest('Just my own notes, no headings.', 100) === 'Just my own notes, no headings.', 'a hand-written digest is kept as written')
ok(D.fitDigest('', 100) === '', 'no digest, nothing sent')
ok(D.fingerprint('abc') === D.fingerprint('abc') && D.fingerprint('abc') !== D.fingerprint('abd'), 'fingerprint')
ok(D.notesMessages({ title: 'S1', text: 'x' })[1].content.includes('SESSION: S1'), 'notes prompt names the session')

// Foundry stand-ins
const flagsOf = o => ({
  getFlag: (s, k) => o.flags?.[s]?.[k],
  async setFlag (s, k, v) { o.flags[s] ??= {}; o.flags[s][k] = v },
  async unsetFlag (s, k) { delete o.flags?.[s]?.[k] },
  async update (u) {
    for (const [k, v] of Object.entries(u)) {
      if (k === 'name') o.name = v
      else if (k === 'text') o.text = v
      else if (k.startsWith('flags.')) { const [, sc, key] = k.split('.'); o.flags[sc] ??= {}; o.flags[sc][key] = v }
    }
    o._stats.modifiedTime++
  },
  async delete () { o.parent.pages.splice(o.parent.pages.indexOf(o), 1) }
})
let uid = 0
const mkPage = (j, data) => { const p = { id: `p${++uid}`, uuid: `P${uid}`, sort: 0, flags: {}, _stats: { modifiedTime: 1 }, type: 'text', ...data, parent: j }; p.flags ??= {}; return Object.assign(p, flagsOf(p)) }
const coll = a => Object.assign(a, { contents: a, get: id => a.find(x => x.id === id) })
const journals = coll([])
globalThis.JournalEntry = {
  async create (data) {
    const j = { id: `j${++uid}`, name: data.name, flags: data.flags, pages: coll([]), sheet: { render () {} } }
    Object.assign(j, flagsOf(j))
    j.createEmbeddedDocuments = async (_t, list) => list.map(d => { const p = mkPage(j, d); j.pages.push(p); return p })
    j.updateEmbeddedDocuments = async (_t, list) => { for (const u of list) Object.assign(j.pages.get(u._id), { sort: u.sort }) }
    for (const d of data.pages ?? []) j.pages.push(mkPage(j, d))
    journals.push(j)
    return j
  }
}
const settings = { baseUrl: 'http://ai.local/v1', apiKey: '', model: 'test-model', notes: '', maxTokens: 0, reasoningEffort: '', reasoningMaxTokens: 0 }
globalThis.game = { user: { isGM: true }, journal: journals, modules: new Map(), packs: coll([]), settings: { get: (_m, k) => settings[k] } }
globalThis.foundry = { utils: { escapeHTML: s => s } }
globalThis.CONST = { JOURNAL_ENTRY_PAGE_FORMATS: { MARKDOWN: 2 }, DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0 } }
globalThis.Hooks = { callAll () {} }
const calls = []
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(init.body)
  const prompt = body.messages.at(-1).content
  calls.push(prompt)
  const reply = prompt.startsWith('Write compact working notes') ? `NOTES for ${/SESSION: (.*)/.exec(prompt)[1]}`
    : prompt.includes('Where things stand now') ? 'Rosa owes Sylas a minor boon. Open: the warehouse fire.'
      : `STORY of ${/Tell the story of (.*?), in about/.exec(prompt)[1]}`
  return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ choices: [{ message: { content: reply }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 } }), text: async () => '' }
}

const H = await import('../vtm-chronicle-forge/scripts/history.js')
const { gatherContext, moveSectionToHistory, ensureJournal } = await import('../vtm-chronicle-forge/scripts/memory.js')

await H.ensureHistory()
await H.addRecap({ title: 'Session 01', text: 'The coterie met Rosa at the Larkspur. Sylas offered a deal.' })
await H.addRecap({ title: 'Session 02', text: 'The warehouse on Goose Island burned. The Sheriff blames the coterie.' })
await H.addRecap({ title: 'Session 02', text: 'The warehouse on Goose Island burned. The Sheriff blames the coterie. Rosa vanished.' })
ok(H.getRecaps().length === 2 && H.getRecaps()[1].text.includes('Rosa vanished'), 'a recap with the same title replaces, not doubles')

await H.writeDigest()
const firstCalls = calls.length
ok(firstCalls === 4, `first digest: 2 notes, 1 stretch, 1 stand (got ${firstCalls} requests)`)
const dg = H.getDigest()
ok(dg.startsWith('## Where things stand now\nRosa owes Sylas') && dg.includes('## Session 01 to Session 02\nSTORY of Session 01 to Session 02'), 'digest assembled and saved')
ok(H.getRecaps().every(r => r.notesFresh), 'notes kept on each recap')

await H.addRecap({ title: 'Session 03', text: 'The Prince summoned the coterie to Elysium.' })
await H.writeDigest()
ok(calls.length - firstCalls === 3 && calls.slice(firstCalls).filter(c => c.startsWith('Write compact working notes')).length === 1, 'an update reads only the new recap again')

const g = await gatherContext({ request: 'the Sheriff and the warehouse fire' })
ok(g.story.includes('Where things stand now'), 'every request gets the story so far')
ok(g.past.includes('Goose Island') && g.stats.past.length >= 1, 'and the past-session passages that bear on it')
const f = await gatherContext({ request: 'the Sheriff and the warehouse fire', skip: new Set(g.keys), followUp: true })
ok(!f.story && !f.past.includes('Goose Island'), 'a Co-GM follow-up repeats neither')

await H.setHistorySettings({ use: false })
ok((await gatherContext({ request: 'Sheriff' })).story === '', 'Send the history off: nothing sent')
await H.setHistorySettings({ use: true })

// an old recap section moves over
const mem = await ensureJournal()
const [sec] = await mem.createEmbeddedDocuments('JournalEntryPage', [{ name: 'Session 04 notes', text: { format: 2, markdown: 'They fed at the Rack.' }, flags: { [MOD]: { enabled: true } } }])
await moveSectionToHistory(sec.id)
ok(!mem.pages.get(sec.id) && H.getRecaps().at(-1).title === 'Session 04 notes', 'Move to History: out of the memory, latest session in the history')

// the session wrap-up saves the whole recap
const { saveRecapToMemory } = await import('../vtm-chronicle-forge/scripts/build-session.js')
await saveRecapToMemory({ title: 'Session 05', recap: 'They bargained.', keyEvents: ['A boon was paid'], openThreads: ['Who lit the fire?'], canonConnections: [], newLore: [] })
const s5 = H.getRecaps().find(r => r.title === 'Session 05')
ok(s5 && s5.text.includes('Open threads:\n- Who lit the fire?'), 'wrap-up saves the whole recap to the history')

// the lore library leaves the history out
const { loreJournals } = await import('../vtm-chronicle-forge/scripts/libraries.js')
ok(!loreJournals({}).some(j => j.name.includes('History')), 'the history is not in the lore library')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
