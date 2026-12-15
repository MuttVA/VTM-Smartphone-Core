// The one-off plain voice pass (tools/chronicle-updates/plain-voice-pass.js) against a fake Foundry.
//   node tests/forge-plain-voice-pass-test.mjs
import { mkdtempSync, cpSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

// the macro is served from modules/vtm-chronicle-forge/updates/, so test it from the same layout
const root = mkdtempSync(join(tmpdir(), 'pv-'))
cpSync(new URL('../vtm-chronicle-forge/scripts', import.meta.url).pathname, join(root, 'scripts'), { recursive: true })
mkdirSync(join(root, 'updates'))
cpSync(new URL('../tools/chronicle-updates/plain-voice-pass.js', import.meta.url).pathname, join(root, 'updates/plain-voice-pass.js'))

const purple = 'His mother played piano every evening — not for anyone, just for herself. He grew up in that sound the way other children grow up with cooking: unremarked, essential, shaping everything that followed. He had an almost unnatural quality of attention.'
const plain = 'His mother played piano every night before supper. He learned it, got good, and never cared enough to starve for it. What he was good at was watching people.'
const clone = x => JSON.parse(JSON.stringify(x))

// ---- fake Foundry
const settings = new Map()
const notes = []
const chats = []
class Coll extends Array { get (id) { return this.find(x => x.id === id) } getName (n) { return this.find(x => x.name === n) } get contents () { return [...this] } }
const flagged = o => Object.assign(o, {
  getFlag (s, k) { return this.flags?.[s]?.[k] },
  async setFlag (s, k, v) { this.flags[s] ??= {}; this.flags[s][k] = clone(v) },
  async unsetFlag (s, k) { if (this.flags[s]) delete this.flags[s][k] }
})
function page (journal, id, name, content) {
  return flagged({ id, name, parent: journal, text: { content }, flags: {}, toObject () { return { text: clone(this.text), flags: {} } }, async update (u) { if (u.text) this.text = clone(u.text); if (u.name) this.name = u.name } })
}
function journal (id, name, flags = {}) { const j = flagged({ id, name, flags: clone(flags), pages: new Coll() }); return j }
function actor (id, name, profile, sheet) {
  return {
    id, name, system: { privatenotes: '<p>old notes</p>', appearance: '<p>old look</p>' },
    flags: { 'vtm-chronicle-forge': { profile: clone(profile), sheet: clone(sheet), tier: 'notable' } },
    updates: [],
    async update (u) {
      this.updates.push(u)
      for (const [k, v] of Object.entries(u)) {
        if (k === 'flags.vtm-chronicle-forge.-=profile') delete this.flags['vtm-chronicle-forge'].profile
        else if (k === 'flags.vtm-chronicle-forge.profile') this.flags['vtm-chronicle-forge'].profile = clone(v)
        else if (k === 'flags.vtm-chronicle-forge.revisedAt') this.flags['vtm-chronicle-forge'].revisedAt = v
        else if (k === 'system.privatenotes') this.system.privatenotes = v
        else if (k === 'system.appearance') this.system.appearance = v
      }
    }
  }
}
const mem = journal('M', 'Chronicle Memory', { 'vtm-chronicle-forge': { isMemory: true } })
mem.pages.push(page(mem, 'S1', 'Character (summary): Sebastian St. Clair', 'old summary'))
const lore = journal('L', 'Sebastian St. Clair', { 'vtm-chronicle-forge': { kind: 'profile', actorId: 'A1' } })
lore.pages.push(page(lore, 'P1', 'Book Profile', 'old book'))
const journals = new Coll(mem, lore)
globalThis.game = {
  user: { isGM: true, id: 'U' },
  actors: new Coll(),
  journal: journals,
  settings: { get: (m, k) => { if (!settings.has(`${m}.${k}`)) throw new Error('unset'); return settings.get(`${m}.${k}`) } },
  i18n: { localize: s => s },
  packs: []
}
globalThis.ui = { notifications: { info: m => { notes.push(m) }, warn: m => { notes.push(`WARN ${m}`) }, error: m => { notes.push(`ERROR ${m}`) } } }
globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0 }, JOURNAL_ENTRY_PAGE_FORMATS: { MARKDOWN: 2 } }
globalThis.foundry = { utils: { deepClone: clone, escapeHTML: s => String(s), setProperty: () => {} } }
globalThis.JournalEntry = { async create (d) { const j = journal('B', d.name); journals.push(j); return j } }
const reg = { getList: () => ({}) }
globalThis.WOD5E = { Attributes: reg, Skills: reg, Disciplines: reg, Edges: reg, Gifts: reg }
globalThis.ChatMessage = { async create (m) { chats.push(m.content) } }

const { normalizeSheet } = await import(join(root, 'scripts/spec-sheet.js'))
const { liveVocab } = await import(join(root, 'scripts/vocab.js'))
const sheet = normalizeSheet({ charType: 'vampire', name: 'Sebastian St. Clair', clan: 'Toreador', generation: 9, bloodPotency: 3, humanity: 4, attributes: { charisma: 5 }, advantages: [{ name: 'Resources', points: 4, source: 'old money', description: 'cash' }] }, liveVocab(), { charType: 'vampire' })
const purpleProfile = { epitaph: 'Patron', quote: 'Stay.', mortalTitle: 'The Watcher', mortalDays: purple, nightsTitle: 'Nights', nights: plain, mien: 'Tall, grey suit.', schemes: [], domain: [], tools: [], relationships: [], whispers: [] }
const plainProfile = { ...purpleProfile, mortalDays: plain }
const seb = actor('A1', 'Sebastian St. Clair', purpleProfile, sheet)
const vin = actor('A2', 'Vincent Morello', plainProfile, { ...sheet, name: 'Vincent Morello' })
game.actors.push(seb, vin)
const m = await import(join(root, 'updates/plain-voice-pass.js'))

// the default is the 12 Session 03 SPCs, matched by id
ok(Object.keys(m.SESSION3_SPCS).length === 12 && m.SESSION3_SPCS['Sebastian St. Clair'] === 'L7uth3xKxnrgP9CY', 'default list is the 12 Session 03 SPCs')

// onlyFields
ok(JSON.stringify(m.onlyFields({ mortalDays: 'x', nights: 'y' }, ['mortalDays'])) === '{"mortalDays":"x"}', 'onlyFields drops fields that were not asked for')

// dry run changes nothing
const dry = await m.run({ names: 'all', dryRun: true, ask: async () => { throw new Error('no AI on a dry run') } })
ok(dry?.plans?.length === 1 && dry.plans[0].name === 'Sebastian St. Clair', 'dry run lists only the purple profile')
ok(seb.updates.length === 0 && !journals.getName('Plain voice backup'), 'dry run writes nothing')

// the real run: the fake AI rewrites mortalDays and also tries to change nights (must be ignored)
const asked = []
const ask = async (messages, opts) => { asked.push({ messages, opts }); return JSON.stringify({ mortalDays: plain, nights: 'SNUCK IN' }) }
const res = await m.run({ names: ['Sebastian St. Clair', 'Vincent Morello'], ask })
ok(asked.length === 1 && asked[0].opts.area === 'forge.profile.prose', `one request, in the profile prose area (got ${asked.length})`)
ok(asked[0].messages.at(-1).content.includes('read purple'), 'the request asks for a plain rewrite')
const f = seb.flags['vtm-chronicle-forge']
ok(f.profile.mortalDays === plain && f.profile.nights === plain, 'mortalDays rewritten, nights untouched')
ok(f.sheet.name === 'Sebastian St. Clair' && f.tier === 'notable', 'sheet and tier kept')
ok(seb.system.privatenotes.includes('watching people') && !seb.system.privatenotes.includes('unnatural'), 'GM notes rebuilt from the new text')
ok(lore.pages[0].text.content !== 'old book', 'Forge Lore journal page rewritten')
ok(mem.pages[0].text.markdown?.startsWith('### Sebastian St. Clair'), 'Memory summary rewritten')
ok(vin.updates.length === 0, 'a clean profile is left alone')
const bj = journals.getName('Plain voice backup')
ok(bj?.flags['vtm-chronicle-forge']?.plainBackup?.actors?.[0]?.profile?.mortalDays === purple, 'backup holds the old profile')
ok(res?.done?.length === 1 && chats.at(-1).includes('Plain voice pass done'), 'report whispered to the GM')

// a second run is refused until restored
const again = await m.run({ ask })
ok(again === undefined && notes.some(n => n.startsWith('WARN Already run')), 'a second run is refused')

// restore
await m.restore()
ok(seb.flags['vtm-chronicle-forge'].profile.mortalDays === purple && seb.system.privatenotes === '<p>old notes</p>' && seb.system.appearance === '<p>old look</p>', 'restore puts the actor back')
ok(lore.pages[0].text.content === 'old book' && mem.pages[0].text.content === 'old summary', 'restore puts the pages back')

console.log(`forge-plain-voice-pass: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
