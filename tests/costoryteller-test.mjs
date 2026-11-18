// Co-Storyteller 0.2.0: the pure parts (persona, cards, protocol, markdown, the city board), in Node.
//   node tests/costoryteller-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const P = await import('../vtm-chronicle-costoryteller/scripts/persona.js')
const C = await import('../vtm-chronicle-costoryteller/scripts/cards.js')
const R = await import('../vtm-chronicle-costoryteller/scripts/protocol.js')
const M = await import('../vtm-chronicle-costoryteller/scripts/markdown.js')

// --- persona and the system prompt
const sys = P.systemPrompt({ city: 'Las Vegas', depth: 'deep', precedence: 'MEMORY WINS' })
ok(/Co-Storyteller/.test(sys) && /Las Vegas/.test(sys), 'default persona, name and city filled in')
ok(!/\{name\}|\{city\}/.test(sys), 'no placeholders left')
ok(/You never change anything yourself/.test(sys), 'operating rules always present')
ok(/DEPTH: DEEP/.test(sys) && /MEMORY WINS/.test(sys), 'depth guide and memory precedence')
ok(!/HOW TO REPLY/.test(sys), 'no JSON protocol in native mode')
const own = P.systemPrompt({ persona: 'You are {name}, a grumpy Nosferatu from {city}.', name: 'Ned', city: 'Reno', mode: 'json', toolsText: '- a_tool(): x' })
ok(own.startsWith('You are Ned, a grumpy Nosferatu from Reno.'), 'custom persona filled in')
ok(/You never change anything yourself/.test(own), 'a custom persona cannot drop the card rule')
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

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
