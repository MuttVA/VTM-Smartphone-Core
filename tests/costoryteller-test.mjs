// Co-Storyteller 0.1.0: the pure parts (persona, cards, protocol, markdown), in Node.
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

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
