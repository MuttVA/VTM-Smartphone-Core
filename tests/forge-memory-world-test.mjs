// Forge 0.25.0: getContext / gatherContext / the Lore library against stand-in Foundry documents.
//   node tests/forge-memory-world-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const MOD = 'vtm-chronicle-forge'

const flagsOf = obj => ({
  getFlag: (scope, key) => obj.flags?.[scope]?.[key],
  async setFlag (scope, key, v) { obj.flags[scope] ??= {}; obj.flags[scope][key] = v },
  async unsetFlag (scope, key) { delete obj.flags?.[scope]?.[key] }
})
let uid = 0
const page = (name, markdown, flags = {}, sort = 0) => {
  const p = { id: `p${++uid}`, uuid: `JournalEntry.x.JournalEntryPage.p${uid}`, name, type: 'text', sort, text: { format: 2, markdown, content: '' }, flags, _stats: { modifiedTime: 1 } }
  return Object.assign(p, flagsOf(p))
}
const coll = arr => Object.assign(arr, { contents: arr, get: id => arr.find(x => x.id === id), [Symbol.iterator]: Array.prototype[Symbol.iterator] })
const journal = (id, name, pages, flags = {}) => {
  const j = { id, name, pages: coll(pages), flags }
  return Object.assign(j, flagsOf(j))
}

const memory = journal('mem', 'VtM Chronicle Memory (GM only)', [
  page('Chronicle overview', 'Chicago, 2026, after the raid.', {}, 1),
  page('Key people', 'Mack is a Brujah mechanic.\n\nRosa is a Toreador harpy at the Larkspur.', {}, 2),
  page('Session 12 recap', 'The coterie burned the warehouse on Goose Island.', {}, 3),
  page('Rules for the AI', 'Never invent new clans.', {}, 4),
  page('Old notes', 'Switched off text.', { [MOD]: { enabled: false } }, 5)
], { [MOD]: { isMemory: true, coteries: true, maxChars: 80000 } })
const longText = Array.from({ length: 30 }, (_, i) => `The Larkspur's back room ${i}: Rosa keeps a ledger of boons owed by the Primogen.`).join('\n\n')
const city = journal('city', 'Chicago by Night (my notes)', [page('Uptown', longText, {}, 1)])
const short = journal('short', 'Scratch', [page('x', 'Rosa note, short.', {}, 1)])
const phone = journal('phone', 'Phone note', [page('n', longText, {}, 1)], { 'vtm-chronicle-phone-notes': { note: true } })
const plan = journal('plan', 'Session 13 (not yet run)', [page('Beats', longText, {}, 1)], { [MOD]: { generated: true, kind: 'session', recap: null } })

globalThis.game = { user: { isGM: true }, journal: coll([memory, city, short, phone, plan]), modules: new Map(), packs: coll([]), coteries: undefined }
globalThis.foundry = { utils: { escapeHTML: s => s } }
globalThis.CONST = { JOURNAL_ENTRY_PAGE_FORMATS: { MARKDOWN: 2 } }
globalThis.Hooks = { callAll () {} }

const { getContext, gatherContext, getSettings, getSections } = await import('../vtm-chronicle-forge/scripts/memory.js')
const { loreJournals } = await import('../vtm-chronicle-forge/scripts/libraries.js')

ok(getSections().find(s => s.title === 'Chronicle overview').always && !getSections().find(s => s.title === 'Key people').always, 'default Always: overview and Rules for the AI only')
ok(getSettings().mode === 'lean', 'an existing world defaults to lean')

const full = getContext()
ok(full.includes('Goose Island') && full.includes('Mack') && !full.includes('Switched off'), 'getContext() with no request is everything switched on (as 0.23.0, for Nightfeed and macros)')

const g = await gatherContext({ request: 'Rosa at the Larkspur' })
ok(g.memory.includes('Chicago, 2026') && g.memory.includes('Never invent'), 'lean memory has the Always sections')
ok(g.memory.includes('Rosa is a Toreador') && !g.memory.includes('Goose Island'), 'lean memory has only what bears on the request')
ok(g.lore.includes('Chicago by Night (my notes) › Uptown') && g.lore.includes('ledger of boons'), 'lore library passage from a long journal')
ok(!g.lore.includes('Phone note') && !g.lore.includes('Session 13'), "lore library leaves out module records and sessions not yet run")
ok(g.stats.lore.length >= 1 && g.stats.lore.length <= 5, 'lore stays within its passage count')
ok(g.lore.length <= 6000 + 400, 'lore stays within its character budget')
ok(g.rules === '', 'no Chronicle Library installed: no rules entries, no error')

const lj = loreJournals(getSettings().lore)
ok(lj.find(j => j.id === 'short') && !lj.find(j => j.id === 'short').on && lj.find(j => j.id === 'short').eligible, 'a short journal is listed, off, and can be ticked')
ok(!lj.find(j => j.id === 'mem'), 'the memory journal is not listed')

const second = await gatherContext({ request: 'Rosa at the Larkspur', skip: new Set(g.keys), followUp: true })
ok(!second.memory.includes('Chicago, 2026') && !second.lore.includes(g.lore.slice(0, 80)), 'a Co-GM follow-up repeats neither the Always sections nor passages already sent')

await memory.setFlag(MOD, 'mode', 'full')
const fullMode = await gatherContext({ request: 'Rosa' })
ok(fullMode.memory.includes('Goose Island'), 'Everything mode sends every section')

game.user.isGM = false
ok(getContext() === '' && (await gatherContext({ request: 'Rosa' })).memory === '', 'players get nothing')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
