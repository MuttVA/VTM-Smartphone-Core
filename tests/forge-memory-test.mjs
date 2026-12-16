// Forge 0.25.0 memory checks, in Node with no Foundry.
//   node tests/forge-memory-test.mjs [path to a Chronicle Library data folder]
// With the data folder (e.g. the staged vtm-chronicle-library/data), the rules ranking is also
// checked against the real compendium text, read locally and never printed in full.
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { words, stem, passages, bm25, pick, stripHtml, composeMemory } from '../vtm-chronicle-forge/scripts/retrieval.js'
import { classifyJournal } from '../vtm-chronicle-forge/scripts/libraries.js'
import { readUsage, usageLine, withCacheMarks, wantsCacheMarks } from '../vtm-chronicle-forge/scripts/ai.js'
import { buildCoGmRequest } from '../vtm-chronicle-forge/scripts/prompts-cogm.js'
import { worldContext } from '../vtm-chronicle-forge/scripts/prompts.js'

let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

// words and stems
ok(!words('the and of a').length, 'stop words dropped')
ok(words("Rosa's haven").includes('rosa'), "possessive 's dropped")
ok(stem('havens') === 'haven' && stem('feeding') === 'feed' && stem('ruled') === 'rul', 'light stems')

// passages
const long = Array.from({ length: 30 }, (_, i) => `Paragraph ${i} about the Toreador harpy and her salon at the Larkspur.`).join('\n\n')
const ps = passages(long)
ok(ps.length > 1 && ps.every(p => p.text.length <= 1400), 'long text split into passages under the cap')
ok(ps.map(p => p.text).join('\n\n') === long, 'passages lose nothing')
const one = passages('A'.repeat(50) + '. ' + 'B'.repeat(3000) + '.')
ok(one.length >= 1, 'a single huge paragraph still yields passages')

// bm25 and pick
const docs = [
  { text: 'The Nosferatu warren under the Rack keeps a library of secrets.', title: 'Places and domains' },
  { text: 'The Prince of Chicago holds Elysium at the art museum.', title: 'Sects, clans and factions' },
  { text: 'Feeding in the Rack is risky since the police raids.', title: 'Places and domains' }
]
const sc = bm25('a Nosferatu information broker who works the Rack', docs)
ok(sc[0] > sc[1] && sc[2] > sc[1], 'bm25 ranks the matching passages above the unrelated one')
ok(bm25('', docs).every(x => x === 0), 'an empty request scores nothing')
const chosen = pick('Nosferatu Rack', docs.map((d, i) => ({ ...d, key: i, order: i })), { count: 5, maxChars: 6000 })
ok(chosen.length === 2 && chosen[0].order < chosen[1].order, 'pick keeps written order and leaves out non-matches')
ok(pick('Nosferatu Rack', docs.map((d, i) => ({ ...d, key: i, order: i })), { skip: new Set([0]) }).every(c => c.key !== 0), 'pick honours skip')
const tight = pick('Nosferatu Rack', docs.map((d, i) => ({ ...d, key: i, order: i })), { maxChars: 90 })
ok(tight.length === 1, 'pick stays inside the budget')

// stripHtml
ok(stripHtml('<p>One &amp; two</p><ul><li>three</li></ul>') === 'One & two\n- three', 'stripHtml keeps lines and entities')

// composeMemory
const sections = [
  { title: 'Chronicle overview', text: 'Chicago, 2026. The city is tense after the Second Inquisition raid.', always: true },
  { title: 'Key people', text: 'Mack is a Brujah mechanic.\n\nSylas is a Ventrue fixer who owes the Prince a minor boon.\n\nRosa is a Toreador harpy at the Larkspur.', always: false },
  { title: 'Places', text: 'The Larkspur is Elysium, a jazz club in Uptown.', always: false },
  { title: 'Session 12 recap', text: 'The coterie burned the warehouse on Goose Island.', always: false },
  { title: 'Rules for the AI', text: 'Never invent new clans.', always: true }
]
const lean = composeMemory(sections, { request: 'Rosa and the Larkspur', mode: 'lean', leanChars: 12000 })
ok(lean.text.includes('Chicago, 2026') && lean.text.includes('Never invent new clans'), 'lean sends the Always sections whole')
ok(lean.text.includes('Rosa is a Toreador') && lean.text.includes('jazz club'), 'lean sends the passages that bear on the request')
ok(!lean.text.includes('Goose Island'), 'lean leaves out what does not bear on it')
ok(/also covers.*Session 12 recap/.test(lean.text), 'lean names what it left out')
ok(lean.keys.length >= 2, 'lean reports the passage keys it sent')
const follow = composeMemory(sections, { request: 'Rosa', mode: 'lean', followUp: true, skip: new Set(lean.keys) })
ok(!follow.text.includes('Chicago, 2026') && !follow.text.includes('Rosa is a Toreador'), 'a follow-up sends neither the Always sections nor passages already sent')
const full = composeMemory(sections, { mode: 'full', maxChars: 230 })
ok(full.text.includes('Chicago, 2026') && full.text.includes('Never invent new clans'), 'full sends Always first even when the limit is tight')
ok(/not sent this time for room: .*Session 12 recap/.test(full.text) && !full.text.includes('Goose Island'), 'full leaves out whole sections and names them, never cuts mid-way')
ok(!full.text.includes('…'), 'full never cuts a section partway')
const noReq = composeMemory(sections, { request: '', mode: 'lean' })
ok(noReq.mode === 'full' && noReq.text.includes('Goose Island'), 'a request with no words falls back to everything (Hooks with a blank request)')

// classifyJournal
ok(!classifyJournal({ 'vtm-chronicle-forge': { isMemory: true } }, 9999).eligible, 'the memory journal is never in the lore library')
ok(classifyJournal({ 'vtm-chronicle-forge': { generated: true, kind: 'lore' } }, 200).defaultOn, 'a Forge Lore journal is in by default, however short')
ok(!classifyJournal({ 'vtm-chronicle-forge': { generated: true, kind: 'session', recap: null } }, 9999).eligible, 'a session not yet run is never sent')
ok(classifyJournal({ 'vtm-chronicle-forge': { generated: true, kind: 'session', recap: { summary: 'x' } } }, 9999).defaultOn, 'a wrapped-up session is in')
ok(!classifyJournal({ 'vtm-chronicle-phone-notes': { note: true } }, 9999).eligible, "other suite modules' records are out")
ok(classifyJournal({}, 2000).defaultOn && !classifyJournal({}, 900).defaultOn && classifyJournal({}, 900).eligible, 'own journals: in from 1,500 chars, shorter ones can be ticked')
ok(classifyJournal({ 'monks-enhanced-journal': { type: 'person' } }, 3000).defaultOn, "Monk's Enhanced Journal pages are lore")

// usage and cache marks
const u = readUsage({ prompt_tokens: 14200, completion_tokens: 3100, prompt_tokens_details: { cached_tokens: 9800 }, completion_tokens_details: { reasoning_tokens: 1200 }, cost: 0.0123 }, 'anthropic/claude-sonnet')
ok(u.sent === 14200 && u.cached === 9800 && u.thinking === 1200 && u.cost === 0.0123, 'readUsage reads OpenAI and OpenRouter fields')
ok(usageLine(u) === 'Sent 14,200 tokens (9,800 from cache), received 3,100 (1,200 of it thinking), $0.0123 · anthropic/claude-sonnet', 'usageLine wording (names the model, 0.59.0)')
ok(readUsage(null) === null && readUsage({}) === null, 'no usage reported')
ok(wantsCacheMarks('anthropic/claude-opus') && !wantsCacheMarks('gpt-4.1'), 'cache marks only for Claude models')
const big = 'x'.repeat(2000)
const msgs = [{ role: 'system', content: big }, { role: 'user', content: big }, { role: 'assistant', content: big }, { role: 'user', content: 'change it' }]
const marked = withCacheMarks(msgs)
const nMarks = marked.filter(m => Array.isArray(m.content)).length
ok(nMarks === 3 && typeof marked[3].content === 'string', 'three marks, never on the newest message')
ok(marked.every((m, i) => (Array.isArray(m.content) ? m.content[0].text : m.content) === msgs[i].content), 'cache marks change no text')
ok(withCacheMarks([{ role: 'system', content: 'short' }, { role: 'user', content: 'hi' }]).every(m => typeof m.content === 'string'), 'short texts are not marked')

// prompt assembly
ok(buildCoGmRequest('What now?', '').trim() === 'What now?', 'Co-GM follow-up with nothing new is the plain question')
ok(/^WHAT BEARS ON THIS QUESTION/.test(buildCoGmRequest('What now?', 'X', { followUp: true })), 'Co-GM follow-up is headed')
const wc = worldContext({ memory: 'M', lore: 'L', rules: 'R', notes: 'N' })
ok(wc.indexOf('CHRONICLE MEMORY') < wc.indexOf("STORYTELLER'S JOURNALS") && wc.indexOf('JOURNALS') < wc.indexOf('RULES REFERENCE'), 'worldContext order: memory, journals, rules')
ok(worldContext({ memory: 'M' }) === 'CHRONICLE MEMORY (the Storyteller\'s reference for this chronicle; keep everything consistent with it)\nM', 'memory-only context unchanged from 0.23.0')

// the real Chronicle Library (optional)
const dir = process.argv[2]
if (dir && existsSync(join(dir, 'vtm-disciplines.json'))) {
  const items = []
  for (const f of ['vtm-disciplines', 'vtm-clans', 'vtm-merits-flaws', 'lore']) {
    const docs = JSON.parse(readFileSync(join(dir, `${f}.json`), 'utf8')).documents
    for (const d of docs) {
      const bodies = d.pages ? d.pages.map(p => stripHtml(p.text?.content ?? '')) : [stripHtml(d.system?.description ?? '')]
      for (const b of bodies) for (const p of passages(b, { size: 1200, max: 1800 })) items.push({ text: p.text, title: `${f} › ${d.name}`, name: d.name, key: `${d._id}#${p.at}`, order: items.length })
    }
  }
  const t0 = performance.now()
  const q = (request, expect) => {
    const got = pick(request, items, { count: 3, maxChars: 3500, byName: true })
    ok(got.some(g => expect.test(g.title)), `rules: "${request}" finds ${expect} (got ${got.map(g => g.title).join(' | ')})`)
  }
  q('a level 2 Dominate power to make someone forget', /dominat|forget|mesmer|clouded|cloud/i)
  q('the Hecata clan bane and their Disciplines', /hecata/i)
  q('a Lasombra shadow power at level 3', /oblivion|shadow|lasombra/i)
  q('Protean claws', /protean|claw/i)
  console.log(`rules library: ${items.length} passages, 4 requests in ${Math.round(performance.now() - t0)} ms`)
}

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
