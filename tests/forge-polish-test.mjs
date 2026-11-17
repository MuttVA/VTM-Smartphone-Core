// Forge 0.31.0: creation polish, in Node.
//   node tests/forge-polish-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const P = await import('../vtm-chronicle-forge/scripts/polish.js')
const extractJson = t => JSON.parse(t)

// --- revisions as patches
const ask = P.buildPatchRevision('make her a Toreador', 'the SPC above')
ok(/^Revise the SPC above as follows: make her a Toreador/.test(ask) && /ONLY a JSON object holding the fields that change/.test(ask) && /COMPLETE new list/.test(ask) && /reply \{\}/.test(ask), 'the patch ask')
const base = { name: 'Rosa', clan: 'Ventrue', attributes: { strength: 2, wits: 3 }, hooks: ['a', 'b'], bio: 'Long text.' }
const history = [{ role: 'system', content: 'S' }, { role: 'user', content: 'U (with context)' }, { role: 'assistant', content: JSON.stringify(base) }, { role: 'user', content: 'older revision' }, { role: 'assistant', content: 'not json' }]
ok(P.lastJson(history, extractJson) === null, 'the last assistant turn is the base; unreadable gives null')
ok(P.lastJson(history.slice(0, 3), extractJson).name === 'Rosa', 'the base read back')
const { merged, fields } = P.applyPatch(base, { clan: 'Toreador', attributes: { wits: 4 }, hooks: ['c'] })
ok(merged.clan === 'Toreador' && merged.attributes.strength === 2 && merged.attributes.wits === 4 && merged.hooks.join() === 'c' && merged.bio === 'Long text.', 'merged: objects by key, lists whole, the rest kept')
ok(fields.join() === 'clan,attributes,hooks' && P.changedLine(fields) === 'Changed: clan, attributes, hooks.', 'what changed')
ok(P.applyPatch(base, { bio: null }).merged.bio === undefined, 'null removes')
let threw = false
try { P.applyPatch(base, {}) } catch (e) { threw = /nothing needed to change/.test(e.message) }
ok(threw, 'an empty patch is an error, not a silent no-op')
const compact = P.compactHistory(history, merged)
ok(compact.length === 3 && compact[0].content === 'S' && compact[1].content === 'U (with context)' && JSON.parse(compact[2].content).clan === 'Toreador', 'the conversation does not grow')
ok(P.changedLine([]) === '' && /and 2 more/.test(P.changedLine(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'])), 'long change lines')

// --- depth and deepen
ok(P.depthLine('standard') === '' && P.depthLine('') === '' && /quick sketch/.test(P.depthLine('quick')) && /detailed/.test(P.depthLine('detailed')), 'depth lines')
const PR = await import('../vtm-chronicle-forge/scripts/prompts.js')
ok(/Depth: a quick sketch/.test(PR.buildSpcRequest({ request: 'x', depth: 'quick', context: 'C' })) && !/Depth:/.test(PR.buildSpcRequest({ request: 'x', context: 'C' })), 'the SPC request carries the depth')
ok(/rumors/.test(P.buildDeepen('location')) && /fractures/.test(P.buildDeepen('organization')) && /ties/.test(P.buildDeepen('relationships')) && /old entries unchanged/.test(P.buildDeepen('location')), 'deepen per kind, keeping old entries')
const SL = await import('../vtm-chronicle-forge/scripts/spec-lore.js')
const loc = SL.normalizeLore({ name: 'The Larkspur', description: 'A salon.', people: [{ name: 'Rosa', role: 'owner' }], rumors: ['It was a speakeasy.'] }, 'location')
ok(loc.entries.some(e => e.title === 'Rumors' && e.items[0].label === 'It was a speakeasy.'), 'a location keeps its rumors')

// --- calibration
const items = [
  { title: 'Disciplines › Auspex › Level 2 › Premonition', name: 'Premonition', text: 'Flashes of the future.', key: 'a' },
  { title: 'Disciplines › Auspex › Level 2 › Premonition', name: 'Premonition', text: 'Second passage.', key: 'a2' },
  { title: 'Disciplines › Auspex › Level 2 › Reveal the Rot', name: 'Reveal the Rot', text: 'x'.repeat(2000), key: 'b' },
  { title: 'Disciplines › Auspex › Level 3 › Scry the Soul', name: 'Scry the Soul', text: 'Auras.', key: 'c' },
  { title: 'Disciplines › Dominate › Level 2 › Mesmerize', name: 'Mesmerize', text: 'Commands.', key: 'd' }
]
const picks = P.calibrationPicks(items, { discipline: 'Auspex', level: 2 })
ok(picks.map(p => p.name).join() === 'Premonition,Reveal the Rot' && picks[1].text.length === 900, `same Discipline and level, one per power, clipped (${picks.map(p => p.name)})`)
ok(P.calibrationPicks(items, { discipline: 'Auspex', level: 2, skip: new Set(['a']) })[0].text === 'Second passage.', 'skip')
const flat = [{ title: 'Disciplines › Auspex › Premonition', name: 'Premonition', text: 'Level 2 power. Flashes.', key: 'z' }]
ok(P.calibrationPicks(flat, { discipline: 'auspex', level: 2 }).length === 1 && !P.calibrationPicks(flat, { discipline: 'auspex', level: 3 }).length, 'no level folders: the text says the level')
ok(P.calibrationPicks(items, { discipline: '', level: 2 }).length === 0 && P.calibrationBlock([]) === '', 'nothing to compare')
const block = P.calibrationBlock(picks, { discipline: 'Auspex', level: 2 })
ok(/^POWERS OF THE SAME LEVEL \(real Auspex level 2/.test(block) && /### Premonition/.test(block) && /Never copy their wording/.test(block), 'the calibration block')
const req = PR.buildItemRequest({ request: 'see through walls', kind: 'power', discipline: 'Auspex', level: 2, count: 1, context: 'CTX', calibration: block })
ok(req.indexOf('CTX') < req.indexOf('POWERS OF THE SAME LEVEL') && req.indexOf('POWERS OF THE SAME LEVEL') < req.indexOf('REQUEST'), 'the power request carries it before the request')

// --- names
ok(P.nameKey('The Night Shift') === 'night shift' && P.nameKey('Thug 3') === 'thug' && P.nameKey('Rosé Delacroix!') === 'rose delacroix', 'name keys')
const registry = [{ name: 'Rosa Delacroix', kind: 'actor', id: 'a1' }, { name: 'The Night Shift', kind: 'organization', id: 'o1' }, { name: 'The Larkspur', kind: 'lore', id: 'j1' }, { name: 'Bo', kind: 'actor', id: 'a2' }]
ok(/already the name of the actor "Rosa Delacroix"/.test(P.nameClashes('Rosa Delacroix', registry)[0]), 'identical')
ok(/very close to the actor/.test(P.nameClashes('Rosa Delacroux', registry)[0]) && /very close/.test(P.nameClashes('Rosa Dellacrox', registry)[0]), 'one or two letters off on a long name')
ok(/organization in the Register "The Night Shift"/.test(P.nameClashes('Night Shift', registry)[0]), 'a leading "the" does not hide a clash')
ok(!P.nameClashes('Rosa Delacroix', registry, { self: ['a1'] }).length, 'the thing being edited is not a clash')
ok(!P.nameClashes('Bob', registry).length && !P.nameClashes('Marcus Vell', registry).length, 'short names need to match exactly; different names are fine')
ok(/lore journal/.test(P.nameClashes('Larkspur', registry)[0]), 'lore journals count')

// --- people to create
ok(JSON.stringify(P.splitLabel('Rosa Delacroix (owner)')) === '{"name":"Rosa Delacroix","role":"owner"}' && P.splitLabel('Ines').role === '', 'labels')
ok(P.looksLikeName('Ines Garza') && !P.looksLikeName('the bouncers') && !P.looksLikeName('Two ghouls') && !P.looksLikeName('The Sheriff') && !P.looksLikeName('regulars') && !P.looksLikeName('3 thugs'), 'names, not crowds or roles')
const spec = {
  entries: [{ title: 'People', items: [{ label: 'Ines Garza (bartender)', text: 'Sees everything.' }, { label: 'Rosa Delacroix (owner)', text: '' }, { label: 'the regulars', text: '' }] }, { title: 'Ties', items: [{ label: 'Ines Garza → Marco Vell (debt)', text: '' }] }],
  gm: { entries: [{ title: 'Secret ties', items: [{ label: 'Marco Vell → The Anarchs (secret)', text: '' }] }, { title: 'Members', items: [{ label: 'Dmitri (enforcer)', text: 'Big.' }] }] }
}
const mentions = [...P.loreMentions(spec, 'The Larkspur'), { name: 'Marco Vell', role: 'fence', note: 'Owes Ines.', from: 'Session 3' }, { name: 'Rosa', from: 'Session 3' }, { name: 'Dmitri', from: 'Old notes' }]
const q = P.peopleToCreate(mentions, { have: ['Rosa Delacroix', 'Dmitri Volkov'], dismissed: [] })
ok(q.map(p => p.name).join() === 'Marco Vell,Ines Garza', `the queue (${q.map(p => p.name)})`)
ok(q[0].from.join() === 'The Larkspur,Session 3' && q[0].role === 'fence' && q[0].note === 'Owes Ines.', 'sources merged, most mentioned first')
ok(q[1].role === 'bartender' && q[1].note === 'Sees everything.', 'role and note from the lore')
ok(P.peopleToCreate(mentions, { have: ['Rosa Delacroix'], dismissed: ['marco vell'] }).every(p => p.name !== 'Marco Vell'), 'set aside stays aside')
const r = P.personRequest(q[0])
ok(r.startsWith('Marco Vell, fence. Owes Ines.') && /Already mentioned in: The Larkspur; Session 3/.test(r), r)


// --- the world (stand-in Foundry)
const MOD = 'vtm-chronicle-forge'
const coll = arr => Object.assign(arr, { contents: arr, get: id => arr.find(x => x.id === id) })
const flagged = (id, name, flags) => ({ id, name, flags: { [MOD]: flags }, getFlag: (m, k) => flags[k], setFlag: async (m, k, v) => { flags[k] = v }, pages: coll([]) })
const reg = flagged('r', 'VtM Chronicle Register (GM only)', { isRegister: true, boons: [] })
globalThis.game = {
  user: { isGM: true },
  modules: new Map(),
  settings: { get: () => undefined },
  actors: coll([{ id: 'a1', name: 'Rosa Delacroix', type: 'spc' }, { id: 'g', name: 'Party', type: 'group' }]),
  journal: coll([
    flagged('j1', 'The Larkspur', { generated: true, kind: 'lore', spec }),
    flagged('s1', 'Session 3', { generated: true, kind: 'session', session: { npcNotes: [{ name: 'Lucia Moreno', role: 'ghoul', want: 'out' }] }, recap: { proposed: { people: [{ name: 'Ines Garza', note: 'Saw the body.' }] } } }),
    reg
  ])
}
const W = await import('../vtm-chronicle-forge/scripts/polish-world.js')
const names = W.nameRegistry()
ok(names.some(n => n.kind === 'actor' && n.name === 'Rosa Delacroix') && !names.some(n => n.name === 'Party') && names.some(n => n.kind === 'lore' && n.name === 'The Larkspur'), 'the registry: actors (not groups) and lore journals')
const queue = W.peopleQueue()
ok(queue[0].name === 'Ines Garza' && queue[0].from.includes('Session 3 (recap)') && queue.some(p => p.name === 'Lucia Moreno' && p.note === 'Wants: out'), `the queue from lore, prep and recaps (${queue.map(p => p.name)})`)
await W.dismissPerson('Ines Garza')
ok(!W.peopleQueue().some(p => p.name === 'Ines Garza') && W.getDismissedPeople().join() === 'ines garza', 'set aside, on the Register journal')
await W.restorePeople()
ok(W.peopleQueue().some(p => p.name === 'Ines Garza'), 'brought back')
ok((await W.calibrationContext({ discipline: 'Auspex', level: 2 })).text === '', 'no Chronicle Library, no calibration')

// --- nothing else broke: the modules load
for (const m of ['create-tab', 'lore-tab', 'register-tab', 'polish-world', 'register-world']) {
  let err = null
  try { await import(`../vtm-chronicle-forge/scripts/${m}.js`) } catch (e) { err = e }
  ok(!err || !(err instanceof SyntaxError), `${m} parses (${err?.message})`)
}

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
