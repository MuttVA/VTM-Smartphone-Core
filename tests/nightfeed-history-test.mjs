// Nightfeed: account setup and post history (history.js) and the new prompts, in Node.
//   node tests/nightfeed-history-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const H = await import('../vtm-chronicle-phone-feed/scripts/history.js')
const P = await import('../vtm-chronicle-phone-feed/scripts/prompts.js')

// setup
const d = H.normalizeSetup(null)
ok(d.mode === 'auto' && d.notes === '' && d.history === 'some', 'default setup')
ok(H.normalizeSetup({ mode: 'bogus', history: 'tons' }).mode === 'auto', 'bad mode falls back')
ok(H.normalizeSetup({ history: 'tons' }).history === 'some', 'bad history falls back')
ok(H.normalizeSetup({ notes: 'x'.repeat(5000) }).notes.length === H.NOTES_MAX, 'notes are capped')
ok(!H.setupIsExplicit({}), 'defaults are not explicit')
ok(H.setupIsExplicit({ mode: 'none' }) && H.setupIsExplicit({ notes: 'finsta' }), 'a mode or a note is explicit')
ok(H.setupLine({}) === '', 'no setup line by default')
ok(/finsta/.test(H.setupLine({ notes: 'a finsta' })) && /definitely have an account/.test(H.setupLine({ mode: 'yes' })), 'setup line carries the note and the mode')

// placeholders
const a = H.photoLook('neon sign over a wet parking lot', 'p1:0')
const b = H.photoLook('neon sign over a wet parking lot', 'p1:0')
ok(JSON.stringify(a) === JSON.stringify(b), 'placeholder look is repeatable')
ok(a.a === '#ff2d6f', 'neon gives pink')
ok(H.photoLook('chips on a casino table').a === '#d2ab45', 'casino gives gold')
ok(/--nf-ph-a:#/.test(H.photoStyle('pool at night')), 'style has custom properties')
ok(!/[<>"]/.test(H.photoStyle('<script>"x"')), 'style never carries markup from the description')

// planning
const now = Date.UTC(2026, 10, 26, 6)
const plan = H.planHistory([
  { text: 'newest', photo: '', daysAgo: 2, comments: ['nice', '', 'wow', 'four'] },
  { text: 'older', photo: 'desert highway at dusk', daysAgo: 1 },
  { text: '', photo: '' },
  { text: 'oldest', daysAgo: 30 }
], { followers: 3000, now, seed: 'a2' })
ok(plan.length === 3, 'empty posts are dropped')
ok(plan.every(p => p.created < now - 86400000 + 1), 'every post is at least a day old')
ok(plan[0].created > plan[1].created && plan[1].created > plan[2].created, 'dates go back down the list even when daysAgo does not')
ok(plan[0].comments.length === 3, 'comments: empties dropped, at most 3')
ok(plan[1].photo === 'desert highway at dusk', 'photo kept')
ok(plan.every(p => p.likes >= 0 && p.reposts >= 0), 'engagement numbers')
ok(H.planHistory('nope').length === 0, 'non-array is empty')

// fallback
const f = H.fallbackHistory(12, 'a2')
ok(f.length === 12 && f.some(p => p.photo) && f.some(p => !p.photo), 'fallback mixes photos and text')
ok(JSON.stringify(f) === JSON.stringify(H.fallbackHistory(12, 'a2')), 'fallback repeatable')
ok(H.fallbackHistory(99).length <= 24, 'fallback has at most its list')
ok(Object.values(H.HISTORY_SIZES).join() === '0,6,12,24', 'sizes')

// ages
ok(H.shortAge(now - 3 * 86400000, now) === '3d', '3d')
ok(H.shortAge(now - 40 * 86400000, now) === '5w', '5w')
ok(H.shortAge(now - 400 * 86400000, now) === '1y', '1y')
ok(H.shortAge(now - 30000, now) === 'now', 'now')

// prompts
ok(P.JOBS.some(j => j.id === 'history'), 'history job listed')
ok(P.DEFAULTS.npc.includes('{setup}') && P.DEFAULTS.history.includes('{setup}'), 'both prompts have {setup}')
ok(P.unknownVars('history', P.DEFAULTS.history).length === 0, 'history prompt uses only known placeholders')
ok(P.unknownVars('npc', P.DEFAULTS.npc).length === 0, 'npc prompt uses only known placeholders')
const built = P.buildPrompt('history', { ...P.SAMPLES.history, setup: '' })
ok(!/\{\w+\}/.test(built.replace(P.FORMATS.history, '')), 'history prompt fills every placeholder')
ok(/"posts"/.test(built) && /daysAgo/.test(built), 'history format appended')
ok(/"style"/.test(P.FORMATS.npc) && /"private"/.test(P.FORMATS.npc), 'npc format asks for style and private')
ok(P.usesMemory('history'), 'history uses the Chronicle Memory by default')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
