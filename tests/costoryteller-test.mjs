// Co-Storyteller 0.5.0: the pure parts (persona, cards, protocol, markdown, the city board, session prep, the live night), in Node.
//   node tests/costoryteller-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const P = await import('../vtm-chronicle-costoryteller/scripts/persona.js')
const C = await import('../vtm-chronicle-costoryteller/scripts/cards.js')
const R = await import('../vtm-chronicle-costoryteller/scripts/protocol.js')
const M = await import('../vtm-chronicle-costoryteller/scripts/markdown.js')
const T = await import('../vtm-chronicle-costoryteller/scripts/tools.js')

// --- persona and the system prompt
const sys = P.systemPrompt({ city: 'Las Vegas', depth: 'deep', precedence: 'MEMORY WINS' })
ok(/You are Vesper, the Storyteller's wife/.test(sys) && /born and raised in Las Vegas/.test(sys), 'default persona (Vesper), name and city filled in')
ok(!/\{name\}|\{city\}/.test(sys), 'no placeholders left')
ok(/You change the chronicle through cards/.test(sys) && /Never propose texts, calls, posts/.test(sys), 'operating rules always present, no texts unless asked')
ok(/DEPTH: DEEP/.test(sys) && /MEMORY WINS/.test(sys), 'depth guide and memory precedence')
ok(!/HOW TO REPLY/.test(sys), 'no JSON protocol in native mode')
const own = P.systemPrompt({ persona: 'You are {name}, a grumpy Nosferatu from {city}.', name: 'Ned', city: 'Reno', mode: 'json', toolsText: '- a_tool(): x' })
ok(own.startsWith('You are Ned, a grumpy Nosferatu from Reno.'), 'custom persona filled in')
ok(/You change the chronicle through cards/.test(own), 'a custom persona cannot drop the card rule')
ok(/HOW TO REPLY/.test(own) && /a_tool\(\)/.test(own), 'JSON protocol and tools text in json mode')
ok(P.depthOf('nope') === P.DEPTHS.normal && P.DEPTHS.quick.rounds < P.DEPTHS.deep.rounds, 'depths')
ok(!/Miami/i.test(sys + P.DEFAULT_PERSONA + JSON.stringify(P.STARTERS)), 'no Miami anywhere')

// --- cards
const t = C.cardFromTool('propose_thread', { title: ' The ledger ', status: 'DORMANT', ties: 'Ned, Rosa;Mack', why: 'Rosa wants it back' })
ok(t.type === 'thread' && t.data.title === 'The ledger' && t.data.status === 'dormant', 'thread card normalized')
ok(t.data.ties.length === 3 && t.why === 'Rosa wants it back' && t.status === 'pending', 'ties split, why kept, pending')
ok(C.cardFromTool('search_memory', {}) === null, 'a lookup is not a card')
const b = C.cardFromTool('propose_boon', { debtor: 'Ned', creditor: 'Rosa', level: 'major' })
ok(b.data.level === 'Major' && b.data.status === 'owed', 'boon level and default status')
const o = C.cardFromTool('propose_org', { name: 'The Rack Rats', standing: 3, category: 'gang' })
ok(o.data.standing === 1 && o.data.category === '', 'org standing steps by one, unknown category dropped')
const n = C.cardFromTool('propose_npc', { request: 'Vera, a bouncer at the Neon Saint. Ghoul.', spcType: 'ghoul', tier: 'dangerous', stance: 'wary' })
ok(n.data.spcType === 'ghoul' && n.data.tier === 'dangerous' && C.CARD_TYPES.npc.title(n.data) === 'Vera', 'npc card uses the Forge types and tiers')
ok(C.cardProblem('chat', C.normalizeData('chat', { text: 'hi', to: 'player' })) !== '', 'a whisper needs a player')
ok(C.cardProblem('memory', C.normalizeData('memory', { title: 'Elysium', text: 'x' })) === '', 'memory card ready')
const edited = C.cardFromForm(t, { title: 'The red ledger', ties: 'Ned' })
ok(edited.data.title === 'The red ledger' && edited.data.ties.length === 1 && edited.id === t.id, 'form edits reshape the card')
for (const [type, def] of Object.entries(C.CARD_TYPES)) ok(C.TOOL_TO_TYPE[def.tool] === type, `tool for ${type}`)
t.status = 'applied'; t.result = 'new thread "The ledger"'; b.status = 'dismissed'
const out = C.cardOutcomes([t, b, n])
ok(/APPLIED by the Storyteller: Story thread "The ledger" \(new thread/.test(out) && /DISMISSED.*Boon "Ned owes Rosa"/.test(out), `outcomes line (${out})`)
t.told = true; b.told = true
ok(C.cardOutcomes([t, b, n]) === '', 'told outcomes are not repeated')

// --- protocol: streamed tool calls
const calls = []
R.foldToolDeltas(calls, [{ index: 0, id: 'call_a', function: { name: 'read_', arguments: '{"na' } }])
R.foldToolDeltas(calls, [{ index: 0, function: { name: 'character', arguments: 'me":"Ned"}' } }, { index: 1, function: { name: 'table_now', arguments: '' } }])
const done = R.finishToolCalls(calls)
ok(done.length === 2 && done[0].name === 'read_character' && done[0].args.name === 'Ned' && done[0].id === 'call_a', 'deltas folded into calls')
ok(done[1].id.startsWith('call_1') && JSON.stringify(done[1].args) === '{}', 'missing id and empty args filled')
ok(R.finishToolCalls([{ function: { name: 'x', arguments: '{bad' } }])[0].args._unparsed === '{bad', 'broken args kept, not thrown')
ok(R.refusedTools(400, '{"error":"tools are not supported"}') && !R.refusedTools(401, 'tools') && !R.refusedTools(400, 'bad key'), 'refused-tools detection')

// --- protocol: the JSON fallback
const j1 = R.parseJsonTurn('Sure!\n```json\n{"lookups":[{"tool":"read_org","args":{"name":"Rack Rats"}}]}\n```')
ok(j1.lookups.length === 1 && j1.lookups[0].name === 'read_org' && !j1.reply, 'lookups parsed out of a fenced reply')
const j2 = R.parseJsonTurn('{"reply":"Run it at the Neon Saint.\\n> The bass hits you first.","cards":[{"tool":"propose_chat","args":{"text":"The bass hits you first."}}]} trailing')
ok(j2.reply.startsWith('Run it') && j2.cards[0].name === 'propose_chat', 'reply and cards parsed, trailing text ignored')
const j3 = R.parseJsonTurn('Just prose, no JSON at all.')
ok(j3.plain && j3.reply === 'Just prose, no JSON at all.', 'plain prose is taken as the answer')
ok(R.firstObject('x {"a":"}{"} y {"b":1}') === '{"a":"}{"}', 'braces inside strings')
const text = R.toolsAsText([{ type: 'function', function: { name: 'read_org', description: 'Read one.', parameters: { properties: { name: { type: 'string', description: 'its name' }, mode: { type: 'string', enum: ['a', 'b'] } }, required: ['name'] } } }])
ok(text === '- read_org(name: string (its name); mode?: "a" | "b"): Read one.', `tools as text (${text})`)
ok(R.resultText('x'.repeat(100), 60).length < 100 && /cut/.test(R.resultText('x'.repeat(100), 60)), 'long results cut')

// --- markdown
const md = M.renderMarkdown('### The plan\n**Ned** waits.\n- one\n- two\n\n> You smell rain\n> on hot asphalt.\n\n<script>alert(1)</script>', { readAloudButton: '<b data-i="{i}"></b>' })
ok(/<h4>The plan<\/h4>/.test(md.html) && /<strong>Ned<\/strong>/.test(md.html) && /<ul><li>one<\/li><li>two<\/li><\/ul>/.test(md.html), 'headings, bold, lists')
ok(md.passages.length === 1 && md.passages[0] === 'You smell rain\non hot asphalt.' && /data-i="0"/.test(md.html), 'read-aloud passage and its button')
ok(!/<script>/.test(md.html) && /&lt;script&gt;/.test(md.html), 'html is escaped')
ok(M.renderMarkdown('a *b* c 2*3*4').html.includes('<em>b</em>'), 'italic')

// --- the city build board (0.2.0)
const B = await import('../vtm-chronicle-costoryteller/scripts/board.js')
const e1 = B.normalizeEntry({ area: 'court', name: '  Ada Voss ', office: 'prince', truth: 'true', when: '1950', ties: 'Ned; the Strip, Ned' })
ok(e1.office === 'Prince' && e1.truth === '' && e1.when === '' && e1.status === 'idea', 'normalize: office matched, other areas\' fields dropped')
ok(e1.ties.length === 2 && e1.ties[0] === 'Ned', 'normalize: ties split and deduplicated')
ok(B.normalizeEntry({ area: 'nowhere' }).area === 'spcs' && B.normalizeEntry({}).name === 'Unnamed', 'normalize: fallbacks')
let ids = 0
const nid = () => `id${++ids}`
let r = B.upsertEntry([], { area: 'court', name: 'Ada Voss', office: 'Prince', summary: 'Ventrue, rules from the Stratosphere.' }, { now: 1, newId: nid })
ok(r.created && r.entry.id === 'id1' && r.list.length === 1, 'upsert: new entry')
r = B.upsertEntry(r.list, { area: 'court', name: 'the ada voss', detail: 'Embraced 1962.' }, { now: 2, newId: nid })
ok(!r.created && r.list.length === 1 && r.entry.summary.startsWith('Ventrue') && r.entry.detail === 'Embraced 1962.' && r.entry.name === 'Ada Voss', 'upsert: same name updates and keeps blanks')
r = B.upsertEntry(r.list, { id: 'id1', status: 'ported', port: { kind: 'npc', result: 'made' } }, { now: 3 })
r = B.upsertEntry(r.list, { id: 'id1', status: 'agreed', summary: 'Ventrue Prince.' }, { now: 4 })
ok(r.entry.status === 'ported' && r.entry.summary === 'Ventrue Prince.' && r.entry.port?.kind === 'npc', 'upsert: never falls back from ported to agreed')
const gaps = B.boardGaps(r.list, { pcs: ['Mara Quinn'], city: 'Las Vegas' })
ok(!gaps.some(g => /Who rules/.test(g.text)) && gaps.some(g => g.text === 'No Sheriff.'), 'gaps: Prince found, Sheriff missing')
ok(gaps.some(g => g.area === 'havens' && /Mara Quinn/.test(g.text)), 'gaps: a PC without a haven')
const withHaven = [...r.list, B.normalizeEntry({ id: 'h', area: 'havens', name: 'A room above the pawn shop', ties: ['Mara'] })]
ok(!B.boardGaps(withHaven, { pcs: ['Mara Quinn'] }).some(g => /Mara Quinn/.test(g.text)), 'gaps: a haven tied by first name counts')
ok(B.boardGaps([], { city: 'Las Vegas' }).some(g => /Who rules Las Vegas/.test(g.text)), 'gaps: empty board names the city')
ok(B.officeOf('Prince of Las Vegas') === 'Prince' && B.officeOf('former Sheriff') === '' && B.officeOf('Toreador Harpy') === 'Harpy' && B.officeOf('a fixer') === '', 'officeOf')
ok(B.locationArea({ subtype: 'club', name: 'The Velvet Elysium' }) === 'elysia' && B.locationArea({ subtype: 'haven', name: 'x' }) === 'havens' && B.locationArea({ subtype: 'district', name: 'Fremont' }) === 'domains', 'locationArea')
ok(B.orgArea({ category: 'hunters' }) === 'threats' && B.orgArea({ category: 'sect', standing: -3 }) === 'sects', 'orgArea')
const prince = r.entry
let plan = B.portPlan(prince, { has: { actor: () => false }, city: 'Las Vegas' })
ok(plan[0][0] === 'npc' && plan[0][1].tier === 'elite' && plan[1][0] === 'memory' && plan[1][1].title === 'The court of Las Vegas', 'port: court member becomes an SPC and a court line')
plan = B.portPlan(prince, { has: { actor: () => true }, city: 'Las Vegas' })
ok(plan[0][0] === 'person', 'port: an existing sheet gets a GM note instead of a copy')
ok(B.portPlan(B.normalizeEntry({ area: 'threats', name: 'Second Inquisition cell' }))[0][1].category === 'hunters', 'port: a threat becomes a hunters org')
const hp = B.portPlan(B.normalizeEntry({ area: 'hunting', name: 'Fremont Street', ties: ['Ned'] }))[0]
ok(hp[0] === 'place' && hp[1].subtype === 'other' && hp[1].holder === 'Ned', 'port: a hunting ground becomes a Forge Lore place')
ok(B.portPlan(B.normalizeEntry({ area: 'rumors', name: 'The Prince is gone', truth: 'half' }))[0][1].text.includes('half true'), 'port: a rumor keeps its truth for the Storyteller')
for (const [type, data] of [...B.portPlan(prince, { city: 'Las Vegas' }), hp]) ok(!C.cardProblem(type, C.blankCard(type, data).data), `port card ${type} is valid`)
const merged = B.mergeLine('Intro.\n\n- **Prince: Ada Voss**. Old.\n- **Sheriff: Kell**', '- **Prince: Ada Voss**. New.')
ok(merged.includes('New.') && !merged.includes('Old.') && merged.includes('Sheriff'), 'mergeLine replaces the same line')
ok(B.mergeLine('Intro.', '- **Harpy: Lu**').endsWith('- **Harpy: Lu**'), 'mergeLine adds a new line')
const txt = B.boardText(withHaven, {})
ok(/## The court/.test(txt) && /Prince: Ada Voss/.test(txt) && /id id1/.test(txt) && !/## Rumors/.test(txt), 'boardText lists areas with entries')
ok(/nothing yet/.test(B.boardText([], { area: 'rumors' })) && B.boardIndex([]) === '', 'boardText and boardIndex when empty')
ok(B.boardIndex(withHaven).includes('Prince Ada Voss') && B.boardIndex(withHaven, 30).length <= 30, 'boardIndex')
ok(B.sortArea([B.normalizeEntry({ area: 'timeline', name: 'b', when: '1999' }), B.normalizeEntry({ area: 'timeline', name: 'a', when: '1905' })], 'timeline')[0].when === '1905', 'timeline sorts by year')
ok(/Las Vegas/.test(B.interviewPrompt('court', 'Las Vegas')) && /propose_board/.test(B.pitchPrompt('rumors', 'Las Vegas') + B.interviewPrompt('court', 'Las Vegas')), 'prompts name the city and the board tool')
const bc = C.cardFromTool('propose_board', { area: 'rumors', name: 'x', truth: 'half' })
ok(bc && bc.type === 'board' && !C.cardProblem(bc.type, bc.data), 'propose_board makes a board card')
ok(!/Miami/i.test(JSON.stringify(B.AREAS) + B.auditPrompt('Las Vegas')), 'no Miami on the board')

// --- session prep (0.3.0)
const Pr = await import('../vtm-chronicle-costoryteller/scripts/prep.js')
const { normalizeSession } = await import('../vtm-chronicle-forge/scripts/spec-session.js')
const { SESSION_SCHEMA, TONE_NOTE } = await import('../vtm-chronicle-forge/scripts/prompts-session.js')
const mara = Pr.normalizePc({ id: 'm', name: 'Mara Quinn', clan: 'Toreador', hunger: 4, humanity: 6, stains: 2, ambition: 'Own the Strip', owes: ['Mara owes Ned a Minor boon'] })
const jules = Pr.normalizePc({ id: 'j', name: 'Jules Okafor', hunger: 1, humanity: 8 })
ok(mara.hunger === 4 && Pr.normalizePc({ hunger: 9 }).hunger === 5 && Pr.normalizePc({}).humanity === 7, 'normalizePc clamps')
ok(/Hunger 4/.test(Pr.pcLine(mara)) && /2 Stains/.test(Pr.pcLine(mara)) && /Owes: Mara owes Ned/.test(Pr.pcLine(mara)), 'pcLine')
const ripe = Pr.ripeList({
  threads: [{ id: 't1', title: 'Mara is being followed', status: 'open', ties: [], detail: '' }, { id: 't2', title: 'A dead tourist', status: 'open', ties: [], detail: '' }, { id: 't3', title: 'Old', status: 'resolved', ties: ['Mara'], detail: '' }],
  orgs: [{ id: 'o', name: 'Second Inquisition', clock: { label: 'Closing in', size: 6, filled: 5 } }, { id: 'o2', name: 'Anarchs', clock: { label: 'x', size: 6, filled: 1 } }],
  boons: [{ id: 'b', debtor: 'Mara Quinn', creditor: 'Ned', level: 'Minor', status: 'owed' }, { id: 'b2', debtor: 'X', creditor: 'Y', level: 'Major', status: 'called' }, { id: 'b3', debtor: 'X', creditor: 'Z', level: 'Minor', status: 'owed' }],
  pcs: [mara, jules]
})
ok(ripe[0].kind === 'clock' && /one tick/.test(ripe[0].why), 'ripe: a near-full clock comes first')
ok(ripe.some(r => r.id === 'thread:t1' && /player character/.test(r.why)) && !ripe.some(r => r.id === 'thread:t3') && !ripe.some(r => r.id === 'clock:o2'), 'ripe: tied threads in, resolved threads and low clocks out')
ok(ripe.some(r => r.id === 'boon:b2') && !ripe.some(r => r.id === 'boon:b3') && ripe.some(r => /Hunger 4/.test(r.text)) && ripe.some(r => /2 Stains/.test(r.text)), 'ripe: called boons, PC boons, hunger and stains')
const sys2 = Pr.prepSystemPrompt({ city: 'Las Vegas', schema: SESSION_SCHEMA, tone: TONE_NOTE, minutes: 180 })
ok(/"runSheet"/.test(sys2) && /"beats"/.test(sys2) && /180 minutes/.test(sys2) && /Las Vegas/.test(sys2) && /feeding scene/.test(sys2), 'prep system prompt: both schemas, length, city, feeding')
ok(!/feeding scene/.test(Pr.prepSystemPrompt({ schema: SESSION_SCHEMA, feeding: false })), 'prep system prompt without feeding')
let parsedSchema = true
try { JSON.parse(sys2.slice(sys2.indexOf('{'), sys2.indexOf('\n}\n') + 2).replace(/"[^"]*"\s*:\s*(\d+)/g, '"x": 1').replace(/\/\*[^*]*\*\//g, '')) } catch { parsedSchema = false }
ok(parsedSchema, 'the combined schema is valid JSON')
ok(/Mara Quinn/.test(Pr.prepRequest({ pcs: [mara], ripe: [ripe[0]], minutes: 180 })) && /left it to you/.test(Pr.prepRequest({})), 'prep request')
ok(/don't propose any cards/i.test(Pr.researchPrompt({ pcs: [mara] })), 'research prompt asks for notes only')
const full = { title: 'Ledger Night', premise: 'p', beats: [
  { id: 'S01', title: 'The Strip', question: 'Will Mara feed?', branches: [{ label: 'a', outcome: 'b', roll: 'Wits + Streetwise, Difficulty 3' }, { label: 'c', outcome: 'd' }], exit: { onSuccess: 'x', onFailure: 'y' }, participants: [{ name: 'Ned' }] },
  { id: 'S02', title: 'The Vault', question: 'q', branches: [{ label: 'a', outcome: 'b', roll: 'r' }], exit: { onSuccess: 'x' } }
], npcNotes: [{ name: 'Ned' }, { name: 'Vera Lux' }], endings: [{ type: 'quiet', readAloud: 'You go home.' }],
runSheet: { pcs: [{ name: 'Mara Quinn', spotlight: 'feeds', beats: ['S01'] }], pacing: [{ beat: 'opening', minutes: 10 }, { beat: 'S01', minutes: 60 }, { beat: 'S02', minutes: 30 }], masquerade: [{ beat: 'S01', risk: 'cameras' }], handouts: [{ kind: 'PHONE', from: 'Ned', to: 'Mara Quinn', text: 'Thursday.' }, { kind: 'letter', title: 'The note', text: 'We know.' }, { text: '' }], missing: [{ kind: 'spc', name: 'Vera Lux', brief: 'a casino host and ghoul' }, { kind: 'place', name: 'The Vault', brief: 'a club under the Strip' }, { kind: 'thread', name: 'Ned', brief: '' }, { kind: 'weird', name: 'Q' }] } }
const rs = Pr.normalizeRunSheet(full, normalizeSession, { minutes: 180 })
ok(rs.session.beats.length === 2 && rs.sheet.minutes === 180 && rs.sheet.handouts.length === 2 && rs.sheet.handouts[0].kind === 'phone' && rs.sheet.missing.at(-1).kind === 'spc', 'normalizeRunSheet')
const checks = Pr.checkRunSheet(rs, { pcs: [mara, jules], minutes: 180, castNames: ['Ned', 'Mara Quinn'] })
const has = re => checks.some(c => re.test(c.text))
ok(has(/Jules Okafor has no spotlight/) && !has(/Mara Quinn has no spotlight/), 'checks: spotlight by name')
ok(has(/No fail-forward for S02/) && has(/Mara Quinn \(Hunger 4\) needs to feed/) && has(/80 minutes short/) === false, 'checks: fail-forward and hunger')
ok(has(/100 minutes, 80 short/), 'checks: pacing short')
ok(has(/1 of 3 branches/) === false && has(/No complications held in reserve/), 'checks: reserves')
ok(!has(/Not in the cast.*Vera/), 'checks: a missing SPC on the list is not flagged again')
ok(Pr.checkRunSheet(rs, { pcs: [], minutes: 60 }).some(c => /40 over/.test(c.text)), 'checks: pacing over')
ok(Pr.checkRunSheet(rs, { cutOff: true }).some(c => c.level === 'problem' && /cut off after 2 beats/.test(c.text)), 'checks: cut off')
const counts = Pr.spotlightCount(rs, ['Mara Quinn', 'Jules Okafor'])
ok(counts['Mara Quinn'] === 1 && counts['Jules Okafor'] === 0, 'spotlight count')
const docs = Pr.documentCards(rs, { has: { actor: n => n === 'Ned', thread: () => false } })
const types = docs.map(d => d[0])
ok(types.includes('npc') && types.includes('place') && types.filter(t => t === 'journal').length === 2, `document cards (${types})`)
ok(docs.find(d => d[0] === 'npc')[1].spcType === 'ghoul' && docs.find(d => d[0] === 'place')[1].subtype === 'club', 'document cards guess SPC type and place kind')
ok(docs.find(d => d[0] === 'journal' && /Text: Ned to Mara Quinn/.test(d[1].page))[1].journal === 'Handouts: Ledger Night', 'a phone message becomes a handout page')
for (const [type, data] of docs) ok(!C.cardProblem(type, C.blankCard(type, data).data), `document card ${type} is valid`)
ok(!Pr.documentCards(rs, { has: { actor: () => true, lore: () => true, thread: () => true } }).some(d => d[0] === 'npc' || d[0] === 'place' || d[0] === 'thread'), 'nothing is made twice')
const html = Pr.runSheetHtml(rs, { live: true, checks })
ok(/Ledger Night/.test(html) && /data-prepchat="ending:0"/.test(html) && /Fail forward/.test(html) && /Wits \+ Streetwise/.test(html) && /vtm-cost-pace/.test(html), 'run sheet html')
ok(!/data-prepchat/.test(Pr.runSheetHtml(rs)), 'journal html has no buttons')
ok(!/<script/.test(Pr.runSheetHtml(Pr.normalizeRunSheet({ title: '<script>x</script>', beats: [] }, normalizeSession))), 'run sheet html escapes')
ok(Pr.passageAt(rs, 'ending:0') === 'You go home.' && Pr.passageAt(rs, 'beat:5') === '', 'passageAt')
// cut-off replies
const cut = JSON.stringify(full).slice(0, 420)
const p1 = Pr.parseReply(cut)
ok(p1.obj && p1.cutOff && p1.obj.title === 'Ledger Night', 'a cut-off reply is closed and read')
ok(Pr.parseReply(JSON.stringify(full)).cutOff === false && Pr.parseReply('nope').obj === null, 'parseReply whole and junk')
let closedAll = true
const sj = JSON.stringify(full)
for (let n = 20; n < sj.length; n += 7) { const c = Pr.closeJson(sj.slice(0, n)); try { if (c) JSON.parse(c) } catch { closedAll = false; console.log('closeJson failed at', n, c.slice(-60)); break } }
ok(closedAll, 'closeJson gives valid JSON at every cut point')
const half = Pr.normalizeRunSheet({ title: 'Ledger Night', beats: [full.beats[0]] }, normalizeSession)
const merged2 = Pr.mergeContinuation(half, { beats: [{ ...full.beats[0], title: 'The Strip (fixed)' }, full.beats[1]], runSheet: full.runSheet, endings: full.endings }, normalizeSession)
ok(merged2.session.beats.length === 2 && merged2.session.beats[0].title === 'The Strip (fixed)' && merged2.sheet.pacing.length === 3 && merged2.session.endings.length === 1, 'mergeContinuation')
ok(JSON.parse(Pr.sheetJson(rs)).runSheet.minutes === 180, 'sheetJson round trip')
ok(/Spotlight/.test(Pr.runSheetSummary(rs)) && /S02 The Vault/.test(Pr.runSheetSummary(rs)), 'runSheetSummary')
ok(/Jules/.test(Pr.fixChange([{ text: 'Jules has no spotlight' }])), 'fixChange')

// --- the live night
const Lv = await import('../vtm-chronicle-costoryteller/scripts/live.js')
const t0 = Date.UTC(2026, 10, 19, 2, 0)
const night = Lv.newNight({ journalId: 'j1', title: 'Ledger Night', startedAt: t0, pcs: [{ id: 'a' }, { id: 'b' }] })
ok(night.tally.a.n === 0 && night.alerts.length === 0, 'newNight')
const nn = Lv.normalizeNight({ ...night, beats: [{ id: 'S01', at: t0 }, { id: '', at: 1 }], notes: [{ at: 1, text: '' }, { at: 2, text: 'x' }], dawn: { at: 3, text: 'r', saved: 1 } })
ok(nn.beats.length === 1 && nn.notes.length === 1 && nn.dawn.saved === true, 'normalizeNight drops junk')
ok(Lv.normalizeNight(null).journalId === '' && Lv.normalizeNight(null).dawn === null, 'normalizeNight of nothing')
ok(Lv.faces({ results: [{ result: 10 }, { result: 3, discarded: true }, { result: 6, active: false }, { result: '7' }] }).join() === '10,7', 'faces drops rerolled dice')
const messy = Lv.readRoll({ regular: [10, 4], hunger: [10, 2], difficulty: 3 })
ok(messy.successes === 4 && messy.passed && messy.critical && messy.messy, 'messy critical')
const clean = Lv.readRoll({ regular: [10, 10], hunger: [3], difficulty: 2 })
ok(clean.critical && !clean.messy, 'clean critical')
const best = Lv.readRoll({ regular: [7], hunger: [1, 2], difficulty: 3 })
ok(!best.passed && best.bestial, 'bestial failure')
ok(!Lv.readRoll({ regular: [7, 8], hunger: [1], difficulty: 2 }).bestial, 'a win with a 1 on Hunger is not bestial')
ok(!Lv.readRoll({ regular: [2], hunger: [3] }).passed, 'zero successes fails at difficulty 0')
ok(Lv.rollAlert('Ada', messy, { title: 'Brawl', actorId: 'a', at: t0 }).kind === 'messy' && /Brawl/.test(Lv.rollAlert('Ada', messy, { title: 'Brawl' }).title), 'rollAlert messy')
ok(Lv.rollAlert('Ada', best).kind === 'bestial' && Lv.rollAlert('Ada', clean) === null, 'rollAlert bestial and none')
ok(Lv.wireAlert({ type: 'beast.frenzy', title: 'Frenzy' }).severity === 'danger', 'wire frenzy is danger')
ok(Lv.wireAlert({ type: 'feed.exposure', title: 'Seen', severity: 'danger' }).severity === 'danger' && Lv.wireAlert({ type: 'feed.exposure', title: 'Seen' }).kind === 'breach', 'wire exposure')
ok(Lv.wireAlert({ type: 'feed.heat', title: 'Heat down', severity: 'good' }) === null && Lv.wireAlert({ type: 'phone.text' }) === null, 'wire ignores good heat and other events')
const sa = Lv.sheetAlerts('Ada', { hunger: 3, stains: 0 }, { hunger: 4, stains: 1, humanity: 7 })
ok(sa.length === 2 && sa[0].kind === 'hunger' && sa[0].severity === 'warn' && /a Stain/.test(sa[1].title), 'sheetAlerts Hunger 4 and a Stain')
const sa5 = Lv.sheetAlerts('Ada', { hunger: 4, stains: 2 }, { hunger: 5, stains: 4, humanity: 7 })
ok(sa5[0].severity === 'danger' && /2 Stains/.test(sa5[1].title) && sa5[1].severity === 'danger', 'sheetAlerts Hunger 5 and degeneration')
ok(Lv.sheetAlerts('Ada', { hunger: 5 }, { hunger: 4 }).length === 0 && Lv.sheetAlerts('Ada', { hunger: 1 }, { hunger: 3 }).length === 0, 'sheetAlerts quiet below 4 and when falling')
const a1 = Lv.rollAlert('Ada', messy, { actorId: 'a', at: t0 })
ok(Lv.addAlert(night, a1) && !Lv.addAlert(night, { ...a1, id: 'x', at: t0 + 30000 }) && Lv.addAlert(night, { ...a1, id: 'y', at: t0 + 120000 }) && !Lv.addAlert(night, null), 'addAlert dedupes within a minute')
Lv.touch(night, 'a', t0 + 25 * 60000)
Lv.touch(night, null)
const sp = Lv.spotlight(night, [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bo' }], { now: t0 + 30 * 60000 })
ok(sp[0].id === 'b' && sp[0].short && sp[0].quietFor === 30 && !sp[1].short && sp[1].n === 1, 'spotlight: the quiet one first')
const sheet = { pacing: [{ beat: 'opening', minutes: 10 }, { beat: 'S01', minutes: 30 }, { beat: 'S02', minutes: 40 }] }
const beats = [{ id: 'S01', title: 'The Strip' }, { id: 'S02', title: 'The Vault' }]
const pn = Lv.newNight({ startedAt: t0 })
ok(Lv.paceNow(pn, sheet, beats, t0 + 5 * 60000).drift === -5 && Lv.paceNow(pn, {}, beats, t0 + 25 * 60000).drift === 0, 'paceNow in the opening, with and without pacing')
pn.beats.push({ id: 'S01', at: t0 + 10 * 60000 })
const lp1 = Lv.paceNow(pn, sheet, beats, t0 + 55 * 60000)
ok(lp1.beat.id === 'S01' && lp1.inBeat === 45 && lp1.planned === 30 && lp1.drift === 15 && lp1.total === 80 && lp1.plannedSoFar === 40, 'paceNow behind in a beat')
ok(/15 minutes behind/.test(Lv.paceLine(lp1, 180)) && /125 left/.test(Lv.paceLine(lp1, 180)), 'paceLine')
for (const k of [...Lv.HELP_KINDS, 'alert']) ok(Lv.helpPrompt(k, { beat: beats[0], what: 'they ran' }).includes('The Strip') && Lv.helpPrompt(k, { what: 'they ran' }).includes('they ran'), `helpPrompt ${k}`)
ok(/Vesna/.test(Lv.helpPrompt('spc', { spc: { name: 'Vesna', voice: 'clipped' } })) && /voice: clipped/.test(Lv.helpPrompt('spc', { spc: { name: 'Vesna', voice: 'clipped' } })), 'helpPrompt spc uses the dossier')
ok(/messy critical/.test(Lv.helpPrompt('alert', { alert: a1 })), 'helpPrompt alert')
const dp = Lv.dawnPrompt({ title: 'Ledger Night', notes: [{ at: t0, text: 'Ada lied to the Sheriff' }], alerts: [a1], beats: pn.beats, spot: sp, used: ['The cops arrive'] })
ok(/### Recap/.test(dp) && /### Next session/.test(dp) && /Ada lied/.test(dp) && /S01/.test(dp) && /short tonight/.test(dp) && /The cops arrive/.test(dp), 'dawnPrompt')
const reply = 'Intro\n### Recap\nThey went in.\nIt went badly.\n### Cards\nx\n### Next session\nThe Sheriff wants answers.'
ok(Lv.recapPart(reply) === 'They went in.\nIt went badly.' && Lv.nextSeed(reply) === 'The Sheriff wants answers.', 'recapPart and nextSeed')
ok(Lv.recapPart('just text') === 'just text' && Lv.nextSeed('just text') === '', 'recapPart and nextSeed without headings')
ok(Lv.isNamed('Ada Voss rolls', 'Ada Voss') && Lv.isNamed('ada swings', 'Ada Voss') && !Lv.isNamed('Adamant', 'Ada Voss') && !Lv.isNamed('Bo is here', 'Bo Lee'), 'isNamed')
const liveSrc = (await import('node:fs')).readFileSync(new URL('../vtm-chronicle-costoryteller/scripts/live.js', import.meta.url), 'utf8')
ok(!/Miami|Ambiance/i.test(liveSrc + dp), 'no Miami or Ambiance in the live night')

// --- 0.5.0: the chronicle loop
const Lp = await import('../vtm-chronicle-costoryteller/scripts/loop.js')
const empty = Lp.chronicleLoop({})
ok(empty.next.act === 'tab' && empty.next.data.tab === 'city', 'a fresh chronicle starts with the city board')
ok(empty.stages.map(s => s.id).join() === 'city,prep,live,dawn', 'four stages')
const cityOk = { total: 20, settled: 15, gaps: 1, todos: 2 }
ok(Lp.chronicleLoop({ board: cityOk }).next.act === 'prep-new', 'a settled city: prep the next session')
const built = { id: 'd1', title: 'Neon Debts', updated: 500, journalId: '', problems: 2, missing: 1 }
const l1 = Lp.chronicleLoop({ board: cityOk, drafts: [built] })
ok(l1.next.act === 'draft' && l1.next.data.id === 'd1' && /2 problems/.test(l1.next.hint), 'an unsent draft: finish prep')
const sent = { ...built, journalId: 'j1' }
const sessUnplayed = { id: 'j1', name: 'Neon Debts', at: 600, runSheet: true, wrapped: false, night: null }
const l2 = Lp.chronicleLoop({ board: cityOk, drafts: [sent], sessions: [sessUnplayed] })
ok(l2.next.act === 'run' && l2.next.data.journalId === 'j1', 'a sent draft: run it tonight')
ok(Lp.draftStatus(sent, [sessUnplayed]) === 'sent' && Lp.draftStatus(sent, []) === 'built', 'draft status follows its journal')
const running = { journalId: 'j1', title: 'Neon Debts', elapsed: 42, beat: 'B2 The Count Room', alerts: 3 }
const l3 = Lp.chronicleLoop({ board: cityOk, drafts: [sent], sessions: [{ ...sessUnplayed, night: { startedAt: 1, dawnText: false } }], running })
ok(l3.next.act === 'tab' && l3.next.data.tab === 'live' && /42 min/.test(l3.next.hint), 'a running night comes first')
ok(!l3.also.some(s => s.act === 'resume'), 'the running night is not also "unwrapped"')
ok(l3.stages.find(s => s.id === 'live').state === 'now', 'Tonight stage is now')
const ended = { ...sessUnplayed, night: { startedAt: 1, dawnText: true, dawnSaved: false, convoId: 'c1' } }
const l4 = Lp.chronicleLoop({ board: cityOk, drafts: [sent], sessions: [ended], dawnCards: { convoId: 'c1', title: 'Neon Debts', n: 4 } })
ok(l4.next.act === 'resume' && /Save the Dawn recap/.test(l4.next.label), 'Dawn written but not saved: save it first')
ok(l4.also[0].act === 'convo' && /4 cards/.test(l4.also[0].label), 'then the Dawn cards')
ok(!l4.also.some(s => s.act === 'run'), 'a played session is not offered to run again')
const noDawn = { ...sessUnplayed, night: { startedAt: 1, dawnText: false } }
ok(/Write Dawn/.test(Lp.chronicleLoop({ board: cityOk, sessions: [noDawn] }).next.label), 'ended without Dawn: write it')
const wrapped = { ...sessUnplayed, wrapped: true, night: { startedAt: 1, dawnText: true, dawnSaved: true } }
const seeds = { journalId: 'j1', title: 'Neon Debts', text: 'The Sheriff is closing in.', at: 700, usedBy: '' }
const l5 = Lp.chronicleLoop({ board: cityOk, drafts: [sent], sessions: [wrapped], seeds })
ok(l5.next.act === 'seeds', 'after a wrapped night: prep from the seeds')
ok(l5.stages.find(s => s.id === 'dawn').state === 'done', 'Dawn stage done')
ok(Lp.chronicleLoop({ board: cityOk, drafts: [sent], sessions: [wrapped], seeds: { ...seeds, usedBy: 'd2' } }).next.act === 'prep-new', 'used seeds are not offered again')
const stale = { id: 'd0', title: 'Old', updated: 100, journalId: '' }
ok(Lp.chronicleLoop({ board: cityOk, drafts: [sent, stale], sessions: [wrapped], seeds }).next.act === 'seeds', 'a draft older than the last played session is stale')
const fresh = { id: 'd3', title: 'Next', updated: 900, journalId: '' }
ok(Lp.chronicleLoop({ board: cityOk, drafts: [fresh, sent], sessions: [wrapped], seeds }).next.act === 'draft', 'a newer draft beats the seeds')
ok(Lp.chronicleLoop({ board: { total: 5, settled: 2, gaps: 9 } }).next.label.includes('9 gaps'), 'a thin city: fill the gaps')
const hist = Lp.sessionHistory([wrapped, ended, sessUnplayed], 'j1')
ok(hist[0].status === 'running' && hist[1].status === 'running', 'history marks the running journal')
ok(Lp.sessionHistory([ended])[0].status === 'dawn-unsaved' && Lp.sessionHistory([wrapped])[0].status === 'wrapped', 'history statuses')

// --- 0.5.0: the city board feeds what is ripe
const ripeB = Pr.ripeList({ pcs: [Pr.normalizePc({ name: 'Rosa Vance' })], board: [
  { id: 'e1', area: 'threats', status: 'agreed', name: 'The Second Inquisition cell', summary: 'Watching the Strip', ties: [] },
  { id: 'e2', area: 'threats', status: 'idea', name: 'Just an idea', ties: [] },
  { id: 'e3', area: 'rumors', status: 'agreed', truth: 'true', name: 'Rosa fed on a cop', summary: '', ties: ['Rosa Vance'] },
  { id: 'e4', area: 'rumors', status: 'agreed', truth: 'false', name: 'Rosa is a Tremere', summary: '', ties: ['Rosa Vance'] }
] })
ok(ripeB.some(r => r.id === 'city:e1' && r.kind === 'city'), 'settled threats are ripe')
ok(!ripeB.some(r => r.id === 'city:e2'), 'ideas are not')
ok(ripeB.some(r => r.id === 'city:e3') && !ripeB.some(r => r.id === 'city:e4'), 'true rumors about a PC are ripe, false ones are not')

// --- 0.8.0: the phones, the map and Scout
{
  const docs8 = Pr.documentCards(rs, { has: { actor: n => n === 'Ned', thread: () => false, phone: () => true, feed: () => true, scene: () => '' } })
  const ph = docs8.find(d => d[0] === 'phone')
  ok(ph && ph[1].from === 'Ned' && ph[1].to === 'Mara Quinn' && ph[1].when === 'scene', `a text becomes a Phone card that waits for its scene (${docs8.map(d => d[0])})`)
  ok(!docs8.some(d => d[0] === 'journal' && /Text: Ned/.test(d[1].page)), 'no handout page for a text when the phones are on')
  const rs2 = { ...rs, session: { ...rs.session, beats: rs.session.beats.map((b, i) => (i ? b : { ...b, location: { name: 'Fremont Street', description: 'Neon and noise. Tourists.' } })) }, sheet: { ...rs.sheet, handouts: rs.sheet.handouts.map(h => (h.kind === 'phone' ? { ...h, beat: 'S01' } : h)) } }
  const sc = Pr.documentCards(rs2, { has: { phone: () => true, scene: () => 'Fremont Street' } }).find(d => d[0] === 'phone')
  ok(sc[1].scene === 'Fremont Street', 'a matching Foundry scene is filled in')
  ok(Pr.documentCards(rs2, { has: { phone: () => true, scene: () => '' } }).find(d => d[0] === 'phone')[1].scene === 'Fremont Street', 'no matching scene: the place name is typed in for you to fix')
  ok(!C.cardProblem('phone', C.blankCard('phone', sc[1]).data), 'that Phone card is valid')
  const p1 = C.cardFromTool('propose_phone', { from: 'Ned', to: 'Mara', text: 'Call me.' })
  ok(p1.type === 'phone' && p1.data.when === 'now' && p1.data.how === 'text' && !C.cardProblem('phone', p1.data), 'propose_phone')
  ok(C.cardProblem('phone', { ...p1.data, when: 'time', at: '' }) === 'Give the chronicle time.', 'time needs a time')
  ok(C.cardFromTool('propose_phone', { from: 'a', to: 'b', text: 'x', scene: 'Elysium' }).data.when === 'scene', 'a scene given means when=scene')
  const po = C.cardFromTool('propose_post', { by: 'LV Review', text: 'Body found', breaking: true })
  ok(po.type === 'post' && po.data.news === 'yes' && !C.cardProblem('post', po.data), 'propose_post')
  const pi = C.cardFromTool('propose_pin', { where: 'Fremont Street Experience', kind: 'nightlife', vis: 'everyone' })
  ok(pi.type === 'pin' && pi.data.vis === 'gm' && pi.data.kind === 'nightlife' && !C.cardProblem('pin', pi.data), 'propose_pin: unknown visibility falls back to GM only')
  ok(C.normalizeData('npc', { request: 'x' }).portrait === 'pick', 'new SPCs pick a portrait by default')
  ok(['propose_phone', 'propose_post', 'propose_pin'].every(t => T.ALL_TOOLS.some(f => f.function.name === t)), 'the new tools are offered')
  const now = new Date(2024, 9, 31, 22, 0).getTime()
  ok(new Date(C.parseWhen('23:30', now)).getHours() === 23 && C.parseWhen('23:30', now) - now === 90 * 60000, 'parseWhen 23:30')
  ok(C.parseWhen('9pm', now) - now === 23 * 3600000, 'parseWhen 9pm is tomorrow')
  ok(C.parseWhen('+45m', now) - now === 45 * 60000 && C.parseWhen('+2h', now) - now === 7200000, 'parseWhen relative')
  ok(C.parseWhen('1am', now) - now === 3 * 3600000, 'parseWhen 1am')
  ok(C.parseWhen('soon', now) === null && C.parseWhen('23', now) === null, 'parseWhen rejects nonsense')
  const html8 = Pr.runSheetHtml(rs2, { live: true, tools: { scout: true, map: true } })
  ok(/data-prepscout="0"/.test(html8) && /data-preppin="0"/.test(html8), 'Prep beats get picture and pin buttons')
  ok(!/data-prepscout/.test(Pr.runSheetHtml(rs2, { live: true })), 'no buttons without Scout and Maps')
}

// --- 0.11.0: sheets of the characters named, the read_characters tool, the working rules
{
  const saved = globalThis.game
  globalThis.game = { actors: { contents: ['Vincent Morello', 'Pretty Ricky', 'Quinn Wycliffe', 'Ambrose Wycliffe', 'Lamar "Blud" Kingston', 'Lamar Kingston'].map((name, i) => ({ id: 'a' + i, name })) } }
  ok(T.namedActors('his casino is the Bellagio, check Vincent').map(a => a.name).join() === 'Vincent Morello', 'a unique first name finds the sheet')
  ok(T.namedActors('Pretty Ricky has a club').length === 1, 'a full name finds the sheet')
  ok(!T.namedActors('what about Wycliffe or Kingston?').length, 'a shared surname finds nobody')
  globalThis.game = saved
  ok(T.ALL_TOOLS.some(f => f.function.name === 'read_characters'), 'read_characters is offered')
  const rules = P.operatingRules({})
  ok(/Look before you ask/.test(rules) && /sheet wins|go with the sheet/.test(rules) && /Settled with the Storyteller/.test(rules) && /Option A/.test(rules), 'the working rules')
}

// --- 0.11.0: automatic depth
ok(P.autoDepth('who is the sheriff?') === 'quick' && P.autoDepth('Let\'s do the cards for all of the existing SPCs') === 'deep' && P.autoDepth('Help me build the court') === 'deep' && P.autoDepth('Write the Booty Ho as Ricky watches from the booth, moody and loud, two paragraphs') === 'normal', 'autoDepth')
ok(P.autoDepth('Tell me about tonight\'s session at the Bellagio') === 'normal' && P.depthOf('normal').rounds === 3, 'session talk is not Deep, and Normal looks up at most 3 times')
ok(P.STARTERS[0][1] === 'Build the city with me', 'Build the city is a starter in Talk')

// --- 0.12.0: names for new people come from the Forge's generator
{
  const A = await import('../vtm-chronicle-costoryteller/scripts/agent.js')
  ok(A.NEW_PEOPLE_WORDS.test('Improvise an SPC I need right now') && A.NEW_PEOPLE_WORDS.test('who runs the pawn shop on Fremont?') && A.NEW_PEOPLE_WORDS.test('Help me build the court'), 'talk about new people asks for names')
  ok(!A.NEW_PEOPLE_WORDS.test('what does Vincent think of the Bellagio?'), 'other talk does not')
  const b = A.namesForNewPeople([{ name: 'Marisol Vega', role: 'main' }, { name: 'Dale Hutch', role: 'cast' }])
  ok(/Marisol Vega; Dale Hutch/.test(b) && /named <their name>/.test(b) && /Never rename/.test(b), 'the names block')
  ok(A.namesForNewPeople([]) === '', 'no names, no block')
}

// ------------------------------------------------------------------ 1.2.0: Vesper's full reach
{
  const X = await import('../vtm-chronicle-costoryteller/scripts/reach.js')
  const { changes, bad } = X.parseSheetLines('Hunger = 3\nPotence +1\n- Health aggravated: 2\nBlood Sorcery = 2; Animal Ken -1\nAmbition = Own the Strip\nWits to 4\nFoo = 2\nwillpower superficial = 1\nPhysical pool = 7')
  const by = k => changes.find(c => c.key === k)
  ok(by('hunger')?.path === 'system.hunger.value' && by('hunger').value === 3 && by('hunger').op === 'set', 'sheet: Hunger = 3')
  ok(by('potence')?.op === 'add' && by('potence').value === 1, 'sheet: Potence +1')
  ok(by('healthaggravated')?.path === 'system.health.aggravated' && by('healthaggravated').value === 2, 'sheet: Health aggravated: 2')
  ok(by('bloodsorcery')?.path === 'system.disciplines.sorcery.value', 'sheet: Blood Sorcery -> sorcery')
  ok(by('animalken')?.op === 'add' && by('animalken').value === -1, 'sheet: Animal Ken -1')
  ok(by('ambition')?.text && by('ambition').value === 'Own the Strip', 'sheet: Ambition text')
  ok(by('wits')?.value === 4, 'sheet: Wits to 4')
  ok(by('willpowersuperficial')?.path === 'system.willpower.superficial', 'sheet: willpower superficial')
  ok(by('physicalpool')?.path === 'system.standarddicepools.physical.value', 'sheet: SPC physical pool')
  ok(bad.length === 1 && bad[0] === 'Foo = 2', 'sheet: unknown trait is reported')
  ok(X.changedValue(5, { op: 'add', value: 2, min: 0, max: 5 }) === 5, 'sheet: clamped to max')
  ok(X.changedValue(1, { op: 'add', value: -3, min: 0, max: 5 }) === 0, 'sheet: clamped to min')
  ok(X.changedValue(2, { op: 'set', value: 4, min: 0, max: 5 }) === 4, 'sheet: set')
  ok(X.changeLine([{ label: 'Hunger', from: 2, to: 3 }]) === 'Hunger 2 → 3', 'sheet: change line')

  ok(X.autoOK('memory', {}) && X.autoOK('org', {}) && X.autoOK('boon', {}) && X.autoOK('place', {}), 'auto: notes, Register, boons, places')
  ok(X.autoOK('npc', { social: '' }) && !X.autoOK('npc', { social: 'yes' }), 'auto: SPC without account; with account waits')
  ok(X.autoOK('job', { send: 'no' }) && !X.autoOK('job', { send: 'yes' }), 'auto: job draft; offered job waits')
  ok(X.autoOK('sheet', {}, { pcSheet: false }) && !X.autoOK('sheet', {}, { pcSheet: true }), 'auto: SPC sheet; PC sheet waits')
  ok(X.autoOK('profile', { live: 'no' }) && !X.autoOK('profile', { live: 'yes' }), 'auto: hidden profile; live waits')
  ok(X.autoOK('listing', { hidden: 'yes' }) && !X.autoOK('listing', { hidden: 'no' }), 'auto: hidden listing; listed waits')
  ok(X.autoOK('journal', {}, { journalShared: false }) && !X.autoOK('journal', {}, { journalShared: true }), 'auto: GM journal; shared waits')
  for (const t of ['account', 'contact', 'phone', 'post', 'pin', 'chat']) ok(!X.autoOK(t, {}), `auto: ${t} waits`)
  ok(/Twitter/.test(X.waitReason('account', {})) && X.waitReason('memory', {}) === '', 'wait reasons')

  const jt = X.jobsText([{ id: 'j1', status: 'draft', suggested: true, title: 'Clean Sweep', type: 'cleanup', giverName: 'Rosa', pay: { cash: 2000, split: 'each' }, place: { name: 'Fremont' }, risk: 3, offeredTo: ['a1'], crew: [], steps: [{ text: 'Get in', done: false }], secret: 'It is a setup' }, { id: 'j2', status: 'cancelled', title: 'Old', type: 'custom', giverName: 'X', pay: {}, risk: 1 }], { a1: 'Travis' })
  ok(/Clean Sweep/.test(jt) && /\$2,000 each/.test(jt) && /offered to Travis/.test(jt) && /Secret: It is a setup/.test(jt) && !/Old/.test(jt), 'jobs text')
  ok(/Old/.test(X.jobsText([{ id: 'j2', status: 'cancelled', title: 'Old', type: 'custom', giverName: 'X', pay: {}, risk: 1 }], {}, { status: 'all' })), 'jobs text: all')
  const pt = X.profilesText([{ id: 'p1', name: 'Dani', age: 27, job: 'Dealer', area: 'Downtown', active: false, resonance: 'sanguine', intensity: 'intense', bio: 'hi', forActors: [] }], { p1: { secret: 'Hunter bait', interest: 80 } })
  ok(/Dani, 27/.test(pt) && /hidden/.test(pt) && /Secret: Hunter bait/.test(pt), 'profiles text')
  ok(/Breaking/.test(X.postsText([{ authorName: 'LVRJ', text: 'Breaking: fire', created: 2, kind: 'news' }, { authorName: 'Ann', text: 'brunch', created: 1 }], { query: 'fire' })) , 'posts text search')
  ok(/hidden.*Rose Motel/.test(X.holdingsText({ listings: [{ id: 'l1', name: 'Rose Motel', type: 'haven', hidden: true, price: 90000 }], props: [] })), 'holdings text')
  ok(/Elysium/.test(X.pinsText([{ label: 'Elysium', kind: 'elysium', vis: 'public' }])), 'pins text')
  const st = X.sessionText({ outline: { title: 'Blood Moon' }, where: 'Fremont', log: [{ kind: 'place', title: 'Fremont', gist: 'neon' }], met: [{ name: 'Rosa' }] }, [{ name: 'Rosa', attitude: 'wary', remembers: 'owes Travis', sessions: ['Blood Moon'] }])
  ok(/Blood Moon/.test(st) && /\[place\] Fremont/.test(st) && /Rosa \(wary\)/.test(st), 'session text')
  ok(/No session/.test(X.sessionText(null, [])), 'session text: none running')

  const nj = C.normalizeData('job', { giver: 'Rosa', title: 'T', pitch: 'p', steps: ['a', 'b'], risk: 9, crewMax: 3, send: true })
  ok(nj.steps.length === 2 && nj.risk === 5 && nj.crewMax === 3 && nj.send === 'yes', 'job card: steps, risk clamp, crew, send')
  ok(C.normalizeData('job', { giver: 'R', title: 'T' }).send === 'no', 'job card: draft by default')
  const np = C.normalizeData('profile', { name: 'Dani', prompts: [{ q: 'Best night?', a: 'Fremont' }], resonance: 'Choleric', interest: 150 })
  ok(np.age === 25 && np.resonance === 'choleric' && np.interest === 100 && np.live === '' && np.prompts === 'Best night? Fremont', 'profile card defaults')
  ok(C.promptsOf('Best night? Fremont | Dealbreaker? Garlic')[1].a === 'Garlic', 'prompts back to Tinder')
  ok(C.normalizeData('listing', { name: 'Rose', price: '$90,000' }).price === 90000 && C.normalizeData('listing', { name: 'Rose' }).hidden === '', 'listing card')
  ok(C.normalizeData('settle', { job: 'Sweep', outcome: 'Done', grade: 'messy' }).grade === 'messy' && C.normalizeData('heat', { level: 9 }).level === 5, 'settle and heat cards')
  ok(!X.autoOK('profile', { live: '' }, { shown: true }) && X.autoOK('profile', { live: '' }, { shown: false }) && !X.autoOK('listing', { hidden: '' }, { shown: true }), 'auto: editing what players see waits')
  ok(!X.autoOK('settle', {}) && !X.autoOK('heat', {}), 'auto: settle and heat wait')
  ok(C.cardProblem('job', C.normalizeData('job', { id: 'j1' })) !== '' && C.cardProblem('job', C.normalizeData('job', { id: 'j1', send: 'yes' })) === '', 'job card: send an existing draft by id')
  ok(C.normalizeData('sheet', { name: 'Rosa', changes: ['Hunger = 3', 'Wits = 4'] }).changes === 'Hunger = 3\nWits = 4', 'sheet card: array of changes')
  ok(C.cardProblem('contact', C.normalizeData('contact', { name: 'Rosa' })) !== '', 'contact card needs an owner')
  ok(C.normalizeData('npc', {}).spcType === '', 'oneOf: missing value falls back (not "undefined")')
  for (const tool of ['propose_sheet_edit', 'propose_tinder_profile', 'propose_social_account', 'propose_listing', 'propose_contact']) {
    ok(C.TOOL_TO_TYPE[tool] && T.PROPOSE_TOOLS.some(t => t.function.name === tool), `${tool} is a tool and a card`)
  }
  ok(T.LOOKUP_TOOLS.some(t => t.function.name === 'read_app') && T.LOOKUP_TOOLS.some(t => t.function.name === 'read_session'), 'read_app and read_session lookups')
  ok(T.PROPOSE_TOOLS.find(t => t.function.name === 'propose_job').function.parameters.properties.steps, 'propose_job has steps')
  ok(/BEHIND THE SCENES IS YOURS/.test(P.operatingRules({})) && /WAITS FOR THEIR CLICK/.test(P.operatingRules({})), 'operating rules say what applies at once')
}

{
  const PB = await import('../vtm-chronicle-costoryteller/scripts/playbooks.js')
  const pick = (m, e = []) => PB.pickPlaybooks(m, e).join(',')
  ok(pick("Plan Salem's Trials: three traps and a riddle") === 'challenge', 'playbook: trials -> challenge')
  ok(pick('help me prep Session 4') === 'session', 'playbook: session prep')
  ok(pick('Build out the Halcyon hotel') === 'world', 'playbook: hotel -> world')
  ok(pick('redo it as steps', ['make the traps harder']) === 'challenge', 'playbook: follow-up uses earlier messages')
  ok(pick('thanks!') === '', 'playbook: none for small talk')
  ok(PB.pickPlaybooks('session plot with a trap, a club and a rival').length <= 2, 'playbook: at most two')
  ok(/PLAYBOOK: SESSION PREP/.test(PB.playbookText(['session'])) && PB.playbookText([]) === '', 'playbook text')
}

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
