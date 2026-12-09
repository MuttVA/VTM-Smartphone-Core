// Forge 0.45.0: Focus, the scenario rule and banned motifs (style.js), in Node.
//   node tests/forge-style-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const S = '../vtm-chronicle-forge/scripts/'
const [ST, P, PP, BP] = await Promise.all(['style', 'prompts', 'prompts-profile', 'blueprint'].map(m => import(`${S}${m}.js`)))

// motif detection
const t = 'The Captivity Audit: he is cataloging guard rotations in a mental ledger; documents, files and Recorded footage. Her Nightfeed account. A profile. Accounting. Inventories.'
const hits = ST.motifHits(t, ST.DEFAULT_MOTIFS)
for (const w of ['audit', 'ledger', 'accounting']) ok(hits.includes(w), `default list catches "${w}"`)
// 0.55.2: plain nouns are no longer on the default list
for (const w of ['cataloging', 'documents', 'files', 'recorded', 'inventories']) ok(!hits.includes(w), `default list leaves "${w}" alone`)
ok(!hits.includes('account') && !hits.includes('profile'), 'no false hits on "account" or "profile"')
ok(ST.motifHits('He cataloged a catalogue', 'catalogues').length === 2, 'a plural in the list folds its forms')
ok(ST.motifHits('a paper trail', 'paper trail').join() === 'paper trail', 'phrases work')
ok(ST.motifHits('anything', '').length === 0 && ST.motifLine([]) === '', 'empty list: no rule, no hits')
ok(ST.parseMotifs('Audits; ledgers,\naudits').join() === 'audits,ledgers', 'list parsing')

// profile fields
const profile = { epitaph: 'The Patient Predator', mortalDays: 'He grew up.', nights: 'He kept a ledger of slights.', schemes: [{ title: 'The Captivity Audit', text: 'Watching guards.' }, { title: 'Iris', text: 'A sire.' }], domain: [], tools: [], relationships: [{ text: 'cataloguing weaknesses' }], whispers: [{ title: 'Tape', text: 'footage', explanation: '', evidence: 'the files' }], sampleLines: [] }
const ph = ST.profileMotifHits(profile, ST.DEFAULT_MOTIFS)
ok(ph.map(h => h.label).join('|') === 'nights|schemes[0] ("The Captivity Audit")', 'the right fields are flagged')
ok(ST.profileMotifHits(profile, ['catalog', 'file']).map(h => h.label).join('|') === 'relationships[0]|whispers[0] ("Tape")', 'a custom list still catches its own words')
const instr = ST.motifRewriteInstruction(ph, ST.DEFAULT_MOTIFS)
ok(instr.includes('Rewrite ONLY these fields') && instr.includes('schemes[0]') && ST.motifRewriteInstruction([], []) === '', 'rewrite instruction')

// focus lines reach the requests
ok(ST.focusLine('life').startsWith('FOCUS: the character\'s whole life') && ST.focusLine('balanced') === '' && ST.focusLine('nonsense') === ST.focusLine('life'), 'focus lines')
const pr = PP.buildProfileRequest({ request: 'R', detail: 'major', sheetJson: '{}', context: 'C', focus: 'life', motifs: ['audit'] })
ok(pr.includes('FOCUS: the character\'s whole life') && pr.includes('KEEP OUT OF THE WRITING') && pr.indexOf('FOCUS') > pr.indexOf('REQUEST'), 'profile request carries focus and motifs after the request')
ok(!PP.buildProfileRequest({ request: 'R', detail: 'major', sheetJson: '{}', context: 'C', focus: 'balanced', motifs: [] }).includes('FOCUS'), 'balanced + no motifs: nothing added')
ok(P.buildSpcRequest({ request: 'R', context: 'C', focus: 'situation', motifs: ['ledger'] }).includes('FOCUS: the current situation'), 'SPC request carries focus')

// the scenario rule and the paperwork cues
const sys = PP.profileSystemPrompt('major')
ok(sys.includes(ST.SCENARIO_RULE) && P.spcSystemPrompt({ promptText: () => '' }).includes(ST.SCENARIO_RULE), 'scenario rule in both system prompts')
ok(!/ledger|records hold up|pharmacy login|funeral-home account|evidence trail/.test(sys), 'the profile prompt no longer seeds paperwork imagery')

// blueprints carry focus
const r = BP.readBlueprint({ generator: 'profile', settings: { focus: 'Their whole life' } }, { tab: 'profile', options: {} })
ok(r.data.settings.focus === 'life', 'blueprint focus by label')
const st = { brief: {}, focus: 'balanced' }
BP.applyBlueprint(st, r.data, { tab: 'profile' })
ok(st.focus === 'life' && BP.exportBlueprint(st, 'profile').settings.focus === 'life', 'blueprint focus applied and exported')
ok(BP.readBlueprint({ settings: { focus: 'everything' } }, { tab: 'profile', options: {} }).warnings.some(w => /Focus/.test(w)), 'bad focus warns')

// 0.55.0: the list reaches every request
ok(ST.DEFAULT_MOTIFS.includes('compact') && ST.ADDED_MOTIFS_055.every(w => ST.DEFAULT_MOTIFS.includes(w)), 'compact-type words are in the default list')
ok(ST.motifRule(['ledger', 'compact']).includes('ledger, compact') && ST.motifRule([]) === '', 'the every-request rule')
ok(ST.hasMotifRule([{ role: 'user', content: ST.motifLine(['ledger']) }]) && !ST.hasMotifRule([{ role: 'user', content: 'hi' }]), 'a request that already has it is not given it twice')
ok(ST.motifHits('They signed the Compact and the Accords.', ST.DEFAULT_MOTIFS).length === 2, 'Compact and Accords are caught')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
