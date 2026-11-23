// Forge 0.32.0: every prompt the Forge sends, compared with a saved copy, so a change to a prompt is
// always a change someone meant. A difference fails and shows where; when the change is meant, run
//   node tests/forge-prompt-snapshot-test.mjs --update
// to save the new prompts, and commit them with the change. The snapshots hold only the Forge's own
// prompt text and the made-up chronicle below, never rulebook text.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'snapshots', 'forge')
const UPDATE = process.argv.includes('--update')
const S = '../vtm-chronicle-forge/scripts/'
const [P, PL, PC, PE, PP, PS, PX, POL, T] = await Promise.all(['prompts', 'prompts-lore', 'prompts-cogm', 'prompts-encounter', 'prompts-profile', 'prompts-session', 'prompts-charsum', 'polish', 'table'].map(m => import(`${S}${m}.js`)))

// A small made-up chronicle, the same every run.
const VOCAB_TEXT = 'DISCIPLINES (key: name)\nauspex: Auspex\ndominate: Dominate\nATTRIBUTES\nstrength, dexterity, stamina, charisma, manipulation, composure, intelligence, wits, resolve\nSKILLS\nbrawl, firearms, insight, persuasion, streetwise'
const vocab = { promptText: () => VOCAB_TEXT, disciplines: [{ id: 'auspex', name: 'Auspex' }], edges: [], gifts: [], label: k => k }
const context = P.worldContext({
  memory: '## Overview\nMiami by night. The Prince is Isadora Vance.',
  story: '## Where things stand now\nThe docks are contested.',
  cast: 'THE CAST\n- Rosa Delacroix: Toreador, owns the Larkspur.',
  register: 'THE REGISTER\n- The Night Shift: an Anarch coterie.',
  threads: 'OPEN THREADS\n- Who killed Detective Ruiz?',
  lore: '### The Larkspur\nA salon above a florist.',
  rules: '### A made-up rules entry\nRoll Wits + Insight.',
  notes: 'Keep it grim.',
  place: 'The Night Shift (Anarch coterie), Little Havana.'
})
const table = T.tableText({ date: 'Monday, November 16, 2026', hour: '23:40 (deep night)', weather: 'Rain, 61°', scene: 'The Larkspur', party: [{ name: 'Mack Ferris', owner: 'Sam', clan: 'Brujah', hunger: 4, health: { max: 7, superficial: 2 } }], chat: [{ who: 'Sam', text: 'I punch him.' }] })
const calibration = POL.calibrationBlock([{ name: 'A Made-up Power', text: 'Made-up text for the test.' }], { discipline: 'Auspex', level: 2 })

const prompts = {
  'spc-system': P.spcSystemPrompt(vocab),
  'spc-request': P.buildSpcRequest({ request: 'A jaded bouncer.', spcType: 'vampire', tier: 'minor', depth: 'detailed', context }),
  'spc-request-quick': P.buildSpcRequest({ request: 'A jaded bouncer.', depth: 'quick', context: 'CONTEXT' }),
  'item-system': P.itemSystemPrompt(vocab),
  'item-request-power': P.buildItemRequest({ request: 'See through one wall.', kind: 'power', discipline: 'Auspex', level: 2, count: 2, context, calibration }),
  revision: P.buildRevision('make her older', 'the item(s) above'),
  'patch-revision': POL.buildPatchRevision('make her a Toreador', 'the SPC above'),
  'deepen-location': POL.buildDeepen('location'),
  'deepen-organization': POL.buildDeepen('organization'),
  'deepen-relationships': POL.buildDeepen('relationships'),
  'lore-system-location': PL.loreSystemPrompt('location'),
  'lore-system-organization': PL.loreSystemPrompt('organization'),
  'lore-system-relationships': PL.loreSystemPrompt('relationships'),
  'lore-request': PL.buildLoreRequest({ request: 'A dive bar on Calle Ocho.', subtype: 'business', context }),
  'cogm-system': PC.cogmSystemPrompt(),
  'cogm-request': PC.buildCoGmRequest('What does Rosa do?', `${context}\n\n${table}`),
  'cogm-follow-up': PC.buildCoGmRequest('And then?', T.tableChanges(table, table.replace('Hunger 4', 'Hunger 5')), { followUp: true }),
  'encounter-system': PE.encounterSystemPrompt(),
  'encounter-request': PE.buildEncounterRequest({ request: 'A fight at the docks.', context }),
  'encounter-more': PE.buildMoreEncountersRequest(),
  'sheet-system': PP.sheetSystemPrompt(vocab, 'average'),
  'sheet-request': PP.buildSheetRequest({ request: 'A Ventrue ancilla.', charType: 'vampire', ageClass: 'ancilla', existingNames: ['Rosa Delacroix'], context }),
  'profile-system': PP.profileSystemPrompt('major'),
  'profile-system-prince': PP.profileSystemPrompt('prince'),
  'profile-system-minor': PP.profileSystemPrompt('minor'),
  'profile-request': PP.buildProfileRequest({ request: 'A Ventrue ancilla.', detail: 'major', sheetJson: '{"name":"Ada"}', context }),
  'sheet-patch': PP.buildSheetPatch('raise her Wits'),
  'profile-patch': PP.buildProfilePatch('add a rival', '{"name":"Ada"}'),
  'session-system': PS.sessionSystemPrompt(['Elysium tension', 'Chase']),
  'session-request': PS.buildSessionRequest({ request: 'The docks war comes to a head.', context }),
  'session-continue-cut-off': PS.buildContinueCutOffRequest('beat-3'),
  'continuation-system': PS.continuationSystemPrompt(),
  'continuation-request': PS.buildContinuationRequest({ scriptSummary: 'The plan.', liveLog: '- 23:10 They went left.', ask: 'What now?', context: `${context}\n\n${table}` }),
  'continue-live': PS.buildContinueLiveRequest(),
  'recap-system': PS.recapSystemPrompt(),
  'recap-request': PS.buildRecapRequest({ scriptSummary: 'The plan.', liveLog: '- 23:10 They went left.', context, standing: 'THE STANDING\n- The Night Shift: Noticed.' }),
  'charsum-system': PX.charSummarySystemPrompt(),
  'charsum-request': PX.buildCharSummaryRequest({ text: 'Mack Ferris, Brujah, a former boxer.', context })
}

let pass = 0
let fail = 0
mkdirSync(DIR, { recursive: true })
for (const [name, text] of Object.entries(prompts)) {
  const file = join(DIR, `${name}.txt`)
  const now = String(text)
  if (UPDATE || !existsSync(file)) {
    writeFileSync(file, now)
    if (!UPDATE) console.log(`new snapshot: ${name}`)
    pass++
    continue
  }
  const saved = readFileSync(file, 'utf8')
  if (saved === now) { pass++; continue }
  fail++
  const a = saved.split('\n')
  const b = now.split('\n')
  const at = a.findIndex((l, i) => l !== b[i])
  console.log(`FAIL: ${name} changed at line ${at + 1}\n  saved: ${a[at] ?? '(end)'}\n  now:   ${b[at] ?? '(end)'}`)
}
const stale = readdirSync(DIR).filter(f => f.endsWith('.txt') && !(f.slice(0, -4) in prompts))
for (const f of stale) { fail++; console.log(`FAIL: ${f} has no prompt any more (delete it, or run with --update after deleting)`) }
console.log(`${pass} passed, ${fail} failed${UPDATE ? ' (snapshots updated)' : ''}`)
process.exit(fail ? 1 : 0)
