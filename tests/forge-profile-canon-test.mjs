// Forge 0.65.0: profiles follow the blueprint (open questions, must-include, manner, relationships,
// stat note) and clean-up passes can no longer wipe a list such as the whispers.
//   node tests/forge-profile-canon-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const S = '../vtm-chronicle-forge/scripts/'
const P = await import(`${S}patch.js`)
const A = await import(`${S}arrival.js`)
const B = await import(`${S}brief.js`)
const SP = await import(`${S}spec-profile.js`)
const PP = await import(`${S}prompts-profile.js`)

// --- whispers can't be wiped by a clean-up pass
const w = i => ({ title: `Rumor ${i}`, text: `text ${i}`, verdict: 'TRUE', explanation: `why ${i}` })
const base = { epitaph: 'x', whispers: [w(1), w(2), w(3), w(4)], schemes: [{ title: 'A', text: 'a' }, { title: 'B', text: 'b' }] }
let out = P.mergeProfilePatch(base, { whispers: [{ text: 'new 2' }] })
ok(out.whispers.length === 4 && out.whispers[0].text === 'new 2' && out.whispers[0].title === 'Rumor 1', 'an untitled lone entry patches by place and keeps its title (no wipe)')
out = P.mergeProfilePatch(base, { whispers: [{ title: 'Rumor 3', text: 'new 3' }] })
ok(out.whispers.length === 4 && out.whispers[2].text === 'new 3' && out.whispers[2].explanation === 'why 3' && out.whispers[0].text === 'text 1', 'a titled lone entry replaces only its match and keeps its truth notes')
out = P.mergeProfilePatch(base, { whispers: { 1: { text: 'idx' } } })
ok(out.whispers.length === 4 && out.whispers[1].text === 'idx' && out.whispers[1].title === 'Rumor 2', 'an index-keyed object patches that entry')
out = P.mergeProfilePatch(base, { whispers: [] })
ok(out.whispers.length === 4, 'an empty list changes nothing in an automatic pass')
out = P.mergeProfilePatch(base, { whispers: [w(1), w(2), w(3), w(4)].map(x => ({ text: `${x.text}!` })) })
ok(out.whispers.every((x, i) => x.title === `Rumor ${i + 1}` && x.text.endsWith('!')), 'a full untitled list keeps every title')
out = P.mergeProfilePatch(base, { whispers: [{ title: 'Rumor 9', text: 'brand new', verdict: 'FALSE', explanation: 'e' }] })
ok(out.whispers.length === 5 && out.whispers[4].title === 'Rumor 9', 'a genuinely new entry is added, nothing lost')
out = P.mergeProfilePatch(base, { whispers: [{ title: 'Rumor 1' }, { title: 'Rumor 3' }] }, { keepAll: false })
ok(out.whispers.length === 2 && out.whispers[1].text === 'text 3', "the Storyteller's own revision can shorten a list; entries still keep their text")
out = P.mergeProfilePatch(base, { epitaph: 'y', schemes: [{ title: 'B', text: 'b2' }] })
ok(out.epitaph === 'y' && out.schemes.length === 2 && out.schemes[1].text === 'b2', 'other fields still merge as before')
const rels = { relationships: [{ people: [{ name: 'Ambrose' }], text: 'a' }, { people: [{ name: 'Battie' }], text: 'b' }] }
out = P.mergeProfilePatch(rels, { relationships: [{ people: [{ name: 'Battie', stance: 'Trusted' }], text: 'b2' }] })
ok(out.relationships.length === 2 && out.relationships[1].text === 'b2' && out.relationships[0].text === 'a', 'relationships match by person')
ok(SP.normalizeProfile(P.mergeProfilePatch(base, { whispers: [{ text: 'only' }] })).whispers.length === 4, 'the Icarus case: still 4 whispers after normalizing')

// --- open questions
const fs = await import('node:fs')
const snap = n => fs.readFileSync(new URL(`./snapshots/forge/${n}.txt`, import.meta.url), 'utf8')
for (const [name, text] of [['profile', PP.profileSystemPrompt('major')], ['sheet', snap('sheet-system')], ['spc', snap('spc-system')]]) {
  ok(/OPEN QUESTIONS STAY OPEN/.test(text) && /stays unnamed, on the sheet too/.test(text), `${name} prompt keeps open questions open`)
}
const brief = { ...B.newBrief(), notes: 'He grew up in a traveling circus.', include: 'Lights cigarettes from a fingertip flame\n- Still handsome' }
const bt = B.briefText(brief, 'vampire')
ok(!/fill them to fit/.test(bt) && /OPEN QUESTIONS rule/.test(bt), 'notes no longer say "fill the gaps"')
ok(/MUST INCLUDE/.test(bt) && /- Lights cigarettes from a fingertip flame/.test(bt) && /- Still handsome/.test(bt), 'must-include lines reach the request')
ok(B.includeLines(brief).length === 2 && B.briefCount(brief, 'vampire').include === 2, 'must-include counted')

// --- include check instruction
ok(A.includeInstruction([]) === '' && /- Fingertip flame/.test(A.includeInstruction(['Fingertip flame'])) && /reply \{\}/.test(A.includeInstruction(['x'])), 'include instruction')

// --- manner, quote, relationships, stat note
const sys = PP.profileSystemPrompt('major')
ok(/"manner":/.test(sys) && /three bullets of MASK AND MIEN/.test(sys), 'manner in the schema and the brief')
ok(/ONE short line \(under 20 words\)/.test(sys), 'quote is one short line')
ok(/each bullet names ONE person/.test(sys) && /not repeated here/.test(sys), 'relationships one person each, no repeats from tools')
ok(/No two schemes are about the same kind of trouble/.test(sys), 'schemes vary')
ok(/statNote: REQUIRED/.test(sys), 'stat note required for custom powers')
ok(/He feeds on wanting/.test(sys), 'abstract summary lines named')
const prof = SP.normalizeProfile({ relationships: Array.from({ length: 12 }, (_, i) => ({ people: [{ name: `P${i}`, stance: 'Wary' }], text: 't' })), statNote: 'x '.repeat(1000), manner: 'Flirts with everyone.', mask: 'm', mien: 'n' })
ok(prof.relationships.length === 10, 'up to 10 relationships kept')
ok(prof.statNote.length > 1500, 'stat note holds ~2,500 characters')
ok(prof.manner === 'Flirts with everyone.', 'manner kept')
const V = await import(`${S}vocab.js`)
const SS = await import(`${S}spec-sheet.js`)
const vocab = V.buildVocab({ attributes: [], skills: [], disciplines: [] })
const blocks = SP.profileBlocks(SS.normalizeSheet({ name: 'J', charType: 'vampire' }, vocab, { charType: 'vampire' }), prof, vocab, { stOnly: false, stats: false })
ok(blocks.some(b => b.text === 'Flirts with everyone.'), 'manner printed under MASK AND MIEN')
ok(SP.SECTION_COUNTS.major.relationships.join() === '4,8' && SP.SECTION_COUNTS.prince.relationships.join() === '5,10', 'relationship counts raised')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
