// Session Runner (Co-Storyteller 0.13.0, 1.1.0): pure logic
import assert from 'node:assert/strict'
import * as R from '../vtm-chronicle-costoryteller/scripts/runner.js'

// tracks and state
const t = R.trackOf({ max: 7, superficial: 2, aggravated: 1 })
assert.equal(t.left, 4)
assert.match(t.text, /4\/7 \(2 superficial, 1 aggravated\)/)
assert.equal(R.trackOf({ max: 5, superficial: 5 }).impaired, true)

const pc = R.normalizeState({ id: 'a', name: 'Marco Vale', pc: true, player: 'Travis', clan: 'Toreador', hunger: 4, humanity: 6, stains: 2, health: { max: 7, superficial: 0, aggravated: 2 }, willpower: { max: 5, superficial: 5 }, ambition: 'Own the Strip' })
const spc = R.normalizeState({ id: 'b', name: 'Lena Cruz', pc: false, kind: 'ghoul', hunger: 0, vampire: false, health: { max: 6 } })
const line = R.stateLine(pc)
assert.match(line, /Hunger 4 \(very hungry/)
assert.match(line, /Health 5\/7 \(2 aggravated\)/)
assert.match(line, /no Willpower left/)
assert.match(line, /Humanity 6 with 2 Stains/)
assert.doesNotMatch(R.stateLine(spc), /Hunger/)

const table = R.tableBlock({ states: [pc, spc], where: 'The Golden Gate', time: 'Tuesday, 11:40 PM', weather: 'Clear, 61°', heat: '2 of 5', focus: 'the boon' })
for (const want of ['THE TABLE RIGHT NOW', 'Chronicle time (from the Calendar; use this date, day and hour): Tuesday', 'Where the coterie is: The Golden Gate', 'Player characters present', 'SPCs met tonight', 'Lena Cruz', 'Hunger 4+', 'badly hurt', 'almost no Willpower', 'Stains tonight', 'focus for tonight: the boon']) assert.ok(table.includes(want), want)

// prompts say what they must
const sys = R.runnerSystem({ city: 'Las Vegas', year: '2024' })
assert.match(sys, /Las Vegas, 2024/)
assert.match(sys, /Do not write phone texts/)
assert.match(R.outlineRequest({ table, focus: 'x' }), /exactly 10 encounters/)
assert.match(R.outlineRequest({ table }), /WHERE EACH CHARACTER STARTS/)
assert.match(R.outlineRequest({ table, focus: 'x' }), /Only move a character somewhere else if the Storyteller's focus/)
assert.match(R.placeRequest({ table, place: 'Fremont Street' }), /arrived at: Fremont Street/)
assert.match(R.dialogueRequest({ table, spc: 'Lena Cruz', sheet: 'Lena Cruz: SPC' }), /LENA CRUZ'S SHEET/)

// outline normalizing
const o = R.normalizeOutline({
  title: 'Blood Money', premise: 'p',
  intro: { readAloud: 'The neon hums.', hook: 'A call', firstChoices: ['Go', { text: 'Stay' }] },
  scenes: [{ title: 'Arrival', place: 'Golden Gate', rolls: ['Wits + Awareness 3'], leadsTo: ['s2', 's3'] }, { title: '' }],
  places: [{ name: 'Golden Gate', oneLine: 'oldest casino' }],
  spcs: [{ name: 'Lena Cruz', role: 'ghoul fixer' }],
  missions: [{ title: 'Collect', giver: 'Lena', objective: 'get the cash' }],
  events: [{ title: 'Sirens', trigger: 'midnight' }],
  encounters: Array.from({ length: 12 }, (_, i) => ({ roll: i + 1, title: `E${i + 1}` }))
})
assert.equal(o.scenes.length, 1)
assert.equal(o.scenes[0].id, 's1')
assert.equal(o.scenes[0].leadsTo, 's2, s3')
assert.deepEqual(o.intro.firstChoices, ['Go', 'Stay'])
assert.equal(o.encounters.length, 10)
assert.equal(o.places[0].id, 'golden-gate-0')

// run, log, met, encounters
const run = R.newRun({ pcIds: ['a'] })
run.outline = o
const e = R.addEntry(run, 'place', 'Golden Gate', R.normalizePlace({ readAloud: 'Smoke and slots.', short: 'Back again.' }))
assert.equal(e.gist, 'Back again.')
R.meet(run, 'Lena Cruz', 'b'); R.meet(run, 'lena cruz')
assert.equal(run.met.length, 1)
const seq = [0.05, 0.5]
let i = 0
const r1 = R.rollEncounter(run, () => seq[i++ % seq.length])
assert.equal(r1.d10, 1)
assert.equal(r1.row.title, 'E1')
for (let k = 0; k < 30; k++) R.rollEncounter(run)
assert.equal(run.rolled.length, 10, 'every row gets used before any repeats')
assert.equal(R.findIn(o.spcs, 'lena').name, 'Lena Cruz')
assert.equal(R.findIn(o.places, 'golden gate casino')?.name, 'Golden Gate')

// dialogue
const d = R.normalizeDialogue({ spc: 'Lena', opening: 'You\'re late.', branches: [{ approach: 'Charm her', roll: 'Cha + Persuasion 3', success: { says: 'Fine.' }, followUps: [{ approach: 'Push', followUps: [{ approach: 'too deep' }] }] }, { approach: '' }] })
assert.equal(d.branches.length, 1)
assert.equal(d.branches[0].followUps.length, 1)
assert.equal(d.branches[0].followUps[0].followUps.length, 0)
d.turns = [R.normalizeTurn({ said: 'Where is the money?', result: 'success', says: 'Under the floor.' })]
assert.match(R.turnRequest({ dialogue: d, said: 'Show me', result: 'messy critical' }), /PLAYER: Where is the money\? \[success\][\s\S]*The roll: messy critical/)
assert.match(R.gistOf('dialogue', d), /Under the floor/)
assert.match(R.readAloudOf({ kind: 'dialogue', data: { appearance: 'She waits.', opening: 'Late.' } }), /She waits\.\n\n"Late\."/)

// replies
assert.deepEqual(R.readJson('```json\n{"a":1}\n```'), { a: 1 })
assert.deepEqual(R.readJson('Sure! {"a":2} hope that helps'), { a: 2 })
assert.equal(R.readJson('nope'), null)

// stored runs survive a round trip
const back = R.normalizeRun(JSON.parse(JSON.stringify(run)))
assert.equal(back.outline.title, 'Blood Money')
assert.equal(back.log[0].kind, 'place')

// quiet table
const vals = { 'vtm-chronicle-phone-jobs.textOffers': true, 'vtm-chronicle-phone-jobs.crewChat': false, 'vtm-chronicle-phone-feed.cityPulse': 'normal', 'vtm-chronicle-phone-dating.aiReplies': 'draft' }
const plan = R.quietPlan((m, k) => vals[`${m}.${k}`], (m, k) => `${m}.${k}` in vals)
assert.deepEqual(plan.map(p => p.key), ['textOffers', 'cityPulse'])
assert.equal(plan[1].to, 'off')
const plan2 = R.quietPlan(() => 'auto', (m, k) => k === 'aiReplies')
assert.equal(plan2[0].to, 'draft')

// 1.1.0: pools, rolls, the Beast, the clock, people, the pocket
assert.deepEqual(R.parsePool('Wits + Awareness 3'), { label: 'Wits + Awareness', paths: ['attributes.wits', 'skills.awareness'], difficulty: 3 })
assert.deepEqual(R.parsePool('Cha + Dominate (Difficulty 2)').paths, ['attributes.charisma', 'disciplines.dominate'])
assert.equal(R.parsePool('Dex + Firearms vs 4').difficulty, 4)
assert.equal(R.parsePool('Int + Blood Sorcery 3').paths[1], 'disciplines.sorcery')
assert.equal(R.parsePool('Intelligence + Animal Ken 2').paths[1], 'skills.animalken')
assert.equal(R.parsePool('Resolve + Composure').difficulty, 0)
assert.equal(R.parsePool('Willpower'), null)
assert.equal(R.parsePool('a long walk'), null)
assert.equal(R.rollResult({ passed: true, critical: true, messy: true }), 'messy critical')
assert.equal(R.rollResult({ passed: false, bestial: true }), 'bestial failure')
assert.equal(R.rollResult({ passed: true }), 'success')
const bn = R.beastNote({ id: 'a', name: 'Marco', clan: 'Toreador', hunger: 4 }, 'messy')
assert.equal(bn.compulsion, 'Obsession')
assert.equal(R.beastNote({ name: 'X', hunger: 4 }, 'hunger').compulsion, 'Hunger')
assert.equal(R.beastNote({ name: 'X', clan: 'Caitiff' }, 'bestial').compulsion, 'Harm')
assert.match(R.beastRequest({ note: bn, where: 'the Gate' }), /Obsession[\s\S]*howItShows/)
assert.ok(R.KINDS.includes('beast'))
const ck = R.nightClock({ now: new Date(2024, 9, 15, 23, 40), elapsedMin: 90, minutes: 240, scenes: [{ id: 's1' }, { id: 's2' }, { id: 's3' }], done: {}, current: 's1' })
assert.equal(ck.toDawn, 380)
assert.equal(ck.dawnText, '6h 20m')
assert.equal(ck.pace, 'behind')
assert.equal(R.nightClock({ now: new Date(2024, 9, 16, 5, 30), elapsedMin: 10 }).toDawn, 30)
assert.equal(R.nightClock({ elapsedMin: 60, minutes: 240, scenes: [{ id: 'a' }, { id: 'b' }], done: { 'scene:a': true, 'scene:b': true } }).pace, 'ahead')
assert.equal(R.nightClock({}).toDawn, null)
const person = R.rememberFrom({ name: 'Lena Cruz' }, { spc: 'Lena Cruz', voice: 'clipped', wants: 'out', opening: 'You\'re late.' }, { session: 'Blood Money', turn: { says: 'Fine.', attitude: 'scared', remember: 'Marco promised to get her brother out' } })
assert.equal(person.lastSaid, 'Fine.')
assert.equal(person.attitude, 'scared')
assert.match(person.remembers, /\(Blood Money\) Marco promised/)
assert.deepEqual(person.sessions, ['Blood Money'])
const again = R.rememberFrom(person, { spc: 'Lena Cruz' }, { session: 'Blood Money', turn: { says: 'Hm.', remember: 'Marco promised to get her brother out' } })
assert.equal(again.remembers.split('\n').length, 1, 'the same memory is not added twice')
assert.match(R.memoryBlock(person), /WHAT LENA CRUZ REMEMBERS[\s\S]*promised/)
assert.equal(R.memoryBlock(null), '')
assert.equal(R.personKey('Lena  Cruz!'), 'n:lena cruz')
assert.match(R.dialogueRequest({ spc: 'Lena', memory: 'WHAT LENA REMEMBERS' }), /WHAT LENA REMEMBERS/)
assert.match(R.turnRequest({ dialogue: { spc: 'Lena' }, said: 'hi' }), /"remember"/)
assert.equal(R.normalizeTurn({ remember: 'a debt' }).remember, 'a debt')
assert.deepEqual(R.normalizeRun({ pocket: [{ name: 'Rosa Vega', page: 'hispanic-names.php' }, { name: '' }] }).pocket.map(p => p.name), ['Rosa Vega'])
assert.deepEqual(R.newRun({}).pocket, [])
assert.match(R.pocketRequest({ count: 5, avoid: ['Lena Cruz'] }), /5 ready names[\s\S]*Lena Cruz/)

// 1.4.0 dry-run fixes: one cast per night, settled facts, no mid-word cuts
const night = [
  { kind: 'place', title: 'Honey Dip', data: { name: 'Honey Dip Cabaret', whoIsHere: [{ name: 'Saniyah Simpson', what: 'House mom' }] } },
  { kind: 'dialogue', title: 'Talking to Pretty Ricky', data: { spc: 'Pretty Ricky', turns: [{ reveals: '$11,400 in a Nike shoebox' }] } },
  { kind: 'event', title: 'Lights out', data: { title: 'Lights out', whoReacts: [{ name: 'Jay Miller (Honey Dip bouncer, new SPC)', how: 'swings first' }, { name: 'saniyah simpson', how: 'dupe' }] } }
]
const story = R.storySoFar(night)
assert.match(story, /PEOPLE ALREADY IN TONIGHT'S STORY[\s\S]*Saniyah Simpson: House mom \(Honey Dip Cabaret\)/)
assert.match(story, /- Jay Miller: swings first/)
assert.equal(R.castTonight(night).filter(l => /saniyah/i.test(l)).length, 1, 'a name is listed once')
assert.match(story, /FACTS ALREADY SAID[\s\S]*Pretty Ricky: \$11,400/)
assert.match(R.storySoFar([]), /just started/)
const longHook = 'word '.repeat(400)
const placed = R.normalizePlace({ name: 'X', whoIsHere: [{ name: 'A', hook: longHook }] })
assert.ok(placed.whoIsHere[0].hook.length > 300 && placed.whoIsHere[0].hook.length <= 1200, 'prose fields get more room')
assert.ok(/word…$/.test(placed.whoIsHere[0].hook), 'a cut ends on a word with an ellipsis')
assert.match(R.turnRequest({ dialogue: { spc: 'Ricky', branches: [{ success: { reveals: '$41,000 in pink straps' } }] }, said: 'hi' }), /ALREADY BEEN WRITTEN[\s\S]*\$41,000/)

// 1.5.0 depth dial
assert.equal(R.depthNote('normal'), '')
assert.match(R.depthNote('quick'), /QUICK[\s\S]*at most 90 words[\s\S]*"followUps": \[\]/)
assert.match(R.depthNote('deep'), /DEEP/)
assert.equal(R.normalizeDepth('nope'), 'normal')

assert.match(R.tableBlock({ time: 'Sunday, September 15, 2024, 8:30 PM', hours: 'dawn (sunrise) is at 6:00 AM' }), /from the Calendar[\s\S]*Night hours: dawn \(sunrise\) is at 6:00 AM/)

console.log('costoryteller-runner-test: all passed')
{
  const p = R.picturePrompt({ name: 'Gold & Glory Pawn', kind: 'pawn shop', senses: { sight: 'Burglar glass, a garnet rosary behind the counter.', sound: 'a radio' }, readAloud: 'Para one.\n\nPara two.' }, { time: 'Sunday, September 15, 2024, 8:30 PM', weather: 'Clear, 91°, waning moon, 9h until dawn' })
  assert.match(p, /Gold & Glory Pawn \(pawn shop\), Las Vegas, at night, 8:30 PM\./)
  assert.match(p, /Burglar glass/)
  assert.doesNotMatch(p, /a radio|until dawn/)
  console.log('picturePrompt ok')
}
{
  assert.equal(R.progressLine('Writing X', '', { thinking: 0, secs: 75 }), 'Writing X… (the AI is thinking before it writes, 1m 15s)')
  assert.match(R.progressLine('Writing X', 'abc', { secs: 9 }), /3 characters, 9s/)
  console.log('progressLine ok')
}
{
  assert.equal(R.thinkingFor('quick'), 'none'); assert.equal(R.thinkingFor('normal'), 'low'); assert.equal(R.thinkingFor('deep'), null); assert.equal(R.thinkingFor('x'), 'low')
  console.log('thinkingFor ok')
}
{
  // 1.8.0: a plan agreed in Talk goes into the outline request and survives saving
  const u = R.outlineRequest({ focus: 'the domain race', plan: 'Open at the Lucky Seven. Quinn calls at midnight.' })
  assert.match(u, /WHAT THE STORYTELLER PLANNED FOR TONIGHT/); assert.match(u, /Quinn calls at midnight/)
  assert.doesNotMatch(R.outlineRequest({ focus: 'x' }), /PLANNED FOR TONIGHT/)
  assert.equal(R.normalizeRun(R.newRun({ plan: 'Open at the Lucky Seven.' })).plan, 'Open at the Lucky Seven.')
  console.log('plan ok')
}
