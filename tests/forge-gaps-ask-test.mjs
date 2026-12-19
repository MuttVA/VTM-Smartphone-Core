// Forge 0.67.0: pause and ask about missing names and facts before writing.
//   node tests/forge-gaps-ask-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const G = await import('../vtm-chronicle-forge/scripts/gaps-ask.js')

const m = G.gapQuestionMessages('A Caitiff fire artist, Embraced 2016.', { city: 'Las Vegas' })
ok(m.length === 2 && /sire's name/.test(m[0].content) && /Las Vegas/.test(m[0].content) && /\{"questions": \[\]\}/.test(m[0].content), 'the check asks for missing names and facts, JSON only')
ok(/Embraced 2016/.test(m[1].content), 'the request is sent')

const qs = G.parseGapQuestions({ questions: [{ id: 'sire', label: "Sire's name", hint: 'a Toreador' }, { label: 'Birthplace' }, { id: 'sire', label: 'dup' }, 'Haven owner', { label: '' }] })
ok(qs.length === 3 && qs[0].id === 'sire' && qs[1].id === 'birthplace' && qs[2].label === 'Haven owner', `parsed, duplicates and blanks dropped (${JSON.stringify(qs.map(q => q.id))})`)
ok(G.parseGapQuestions({ questions: Array.from({ length: 20 }, (_, i) => ({ label: `Q${i}` })) }).length === G.MAX_QUESTIONS, 'capped')
ok(G.parseGapQuestions(null).length === 0 && G.parseGapQuestions({ questions: [] }).length === 0, 'nothing missing')

const block = G.gapAnswersBlock(qs, { sire: { value: 'Left unnamed on purpose? No: Celeste Arnaud' }, birthplace: { choice: 'open' } })
ok(/STORYTELLER'S ANSWERS[^\n]*\n- Sire's name: Left unnamed on purpose\? No: Celeste Arnaud/.test(block), 'a filled box is canon')
ok(/LEAVE THESE OPEN[^:]*: Birthplace\./.test(block), 'an empty box can be left open')
ok(/YOU MAY INVENT these[^:]*: Haven owner\./.test(block), 'an empty box defaults to make it up')
ok(G.gapAnswersBlock([], {}) === '', 'no questions, no block')
ok(G.gapKey('a') === G.gapKey('a') && G.gapKey('a') !== G.gapKey('b'), 'one check per request')

globalThis.foundry = undefined
const html = G.gapsPanel({ gapsPending: true, gapQuestions: qs, gapAnswers: { birthplace: { choice: 'open' } } })
ok(/Paused/.test(html) && /data-gap="sire"/.test(html) && /data-act="gaps-go"/.test(html) && /value="open" selected/.test(html), 'the paused card')
ok(G.gapsPanel({ gapsPending: false, gapQuestions: qs }) === '', 'hidden when not paused')
ok(!/<script/.test(G.gapsPanel({ gapsPending: true, gapQuestions: [{ id: 'x', label: '<script>', hint: '' }], gapAnswers: {} })), 'labels are escaped')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
