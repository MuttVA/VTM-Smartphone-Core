// Session Runner (Co-Storyteller 0.13.0): pure logic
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
for (const want of ['THE TABLE RIGHT NOW', 'Chronicle time: Tuesday', 'Where the coterie is: The Golden Gate', 'Player characters present', 'SPCs met tonight', 'Lena Cruz', 'Hunger 4+', 'badly hurt', 'almost no Willpower', 'Stains tonight', 'focus for tonight: the boon']) assert.ok(table.includes(want), want)

// prompts say what they must
const sys = R.runnerSystem({ city: 'Las Vegas', year: '2024' })
assert.match(sys, /Las Vegas, 2024/)
assert.match(sys, /Do not write phone texts/)
assert.match(R.outlineRequest({ table, focus: 'x' }), /exactly 10 encounters/)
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

console.log('costoryteller-runner-test: all passed')
