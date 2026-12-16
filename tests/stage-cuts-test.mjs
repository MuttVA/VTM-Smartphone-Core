// Stage 0.1.0: the pure rules (cuts, the shared clock, sources, window rect).
//   node tests/stage-cuts-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const near = (a, b) => Math.abs(a - b) < 1e-6

const C = await import('../vtm-chronicle-stage/scripts/cuts.js')

// times
ok(C.parseTime('1:12') === 72 && C.parseTime('01:02:03') === 3723 && C.parseTime('75') === 75, 'parseTime colon forms')
ok(C.parseTime('1m12s') === 72 && C.parseTime('72s') === 72 && C.parseTime('1h') === 3600, 'parseTime h/m/s forms')
ok(C.parseTime('1:12.5') === 72.5 && C.parseTime('abc') === null && C.parseTime('') === null, 'parseTime fractions and junk')
ok(C.formatTime(72) === '1:12' && C.formatTime(3723) === '1:02:03' && C.formatTime(5.9) === '0:05', 'formatTime')

// cuts box
const p = C.parseCuts('1:12-2:40 Pole intro\n3:05 - 3:50\n\n4:30- Finale')
ok(p.cuts.length === 3 && p.bad.length === 0, 'three cuts read')
ok(p.cuts[0].start === 72 && p.cuts[0].end === 160 && p.cuts[0].label === 'Pole intro', 'cut with label')
ok(p.cuts[1].start === 185 && p.cuts[1].end === 230 && p.cuts[1].label === '', 'cut with spaces round the dash')
ok(p.cuts[2].start === 270 && p.cuts[2].end === null && p.cuts[2].label === 'Finale', 'open-ended cut')
ok(C.parseCuts('1:00-2:00, 3:00-4:00').cuts.length === 2, 'commas separate cuts')
ok(C.parseCuts('1:00 to 2:00 Spin').cuts[0].end === 120, '"to" works as a dash')
const bad = C.parseCuts('2:00-1:00\nhello\n1:00-2:')
ok(bad.cuts.length === 0 && bad.bad.length === 3, 'backwards, words and bad ends are flagged')
ok(C.parseCuts('').cuts.length === 0, 'empty box = no cuts')
ok(C.cutsToText(p.cuts) === '1:12-2:40 Pole intro\n3:05-3:50\n4:30- Finale', 'cuts back to text')

// timeline
const cuts = p.cuts
ok(near(C.totalLength(cuts.slice(0, 2)), 88 + 45), 'total of closed cuts')
ok(C.totalLength(cuts) === Infinity && near(C.totalLength(cuts, 300), 88 + 45 + 30), 'open end uses the duration')
let l = C.locate(0, cuts, { duration: 300 })
ok(l.index === 0 && l.real === 72 && !l.ended, 'show starts at the first cut')
l = C.locate(87.5, cuts, { duration: 300 })
ok(l.index === 0 && near(l.real, 159.5), 'inside cut 1')
l = C.locate(88, cuts, { duration: 300 })
ok(l.index === 1 && l.real === 185, 'jumps to cut 2 exactly at its length')
l = C.locate(88 + 45 + 10, cuts, { duration: 300 })
ok(l.index === 2 && l.real === 280, 'inside the open cut')
l = C.locate(1000, cuts, { duration: 300 })
ok(l.ended && l.index === 2 && l.real === 300, 'past the end = ended on the last frame')
l = C.locate(88 + 45 + 30 + 5, cuts, { duration: 300, loop: true })
ok(!l.ended && l.index === 0 && l.real === 77, 'loop wraps to the first cut')
l = C.locate(50, [], { duration: 120 })
ok(l.real === 50 && !l.ended, 'no cuts = whole video')
ok(C.locate(130, [], { duration: 120 }).ended, 'whole video ends')
ok(C.locate(5, [{ start: 10, end: null }]).real === 15, 'open end with no duration yet keeps playing')
ok(C.cutStart(0, cuts, 300) === 0 && C.cutStart(1, cuts, 300) === 88 && C.cutStart(2, cuts, 300) === 133, 'cutStart')
ok(near(C.segments([{ start: 10, end: 500 }], 300)[0].len, 290), 'cut end is clipped to the video length')

// clock
ok(C.showTimeNow({ playing: false, at: 1000, pos: 12 }, 99999) === 12, 'paused clock stays')
ok(C.showTimeNow({ playing: true, at: 1000, pos: 12 }, 4000) === 15, 'playing clock runs')
ok(C.showTimeNow({ playing: true, at: 5000, pos: 0 }, 4000) === 0, 'lead-in holds at the start')

// sources
ok(C.readSource('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=72s').id === 'dQw4w9WgXcQ', 'watch link')
ok(C.readSource('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=72s').start === 72, 'watch link start time')
ok(C.readSource('https://youtu.be/dQw4w9WgXcQ?t=1m5s').start === 65, 'short link with m/s')
ok(C.readSource('https://youtube.com/shorts/dQw4w9WgXcQ').kind === 'youtube', 'shorts')
ok(C.readSource('https://music.youtube.com/watch?v=dQw4w9WgXcQ').kind === 'youtube', 'music.youtube')
ok(C.readSource('dQw4w9WgXcQ').kind === 'youtube', 'bare id')
ok(C.readSource('assets/Stage/velvet.mp4').kind === 'file', 'Foundry file path')
ok(C.readSource('https://example.com/a.webm').kind === 'file', 'video URL')
ok(C.readSource('https://www.youtube.com/watch?v=short') === null && C.readSource('') === null, 'bad links')

// rect
const r = C.clampRect({ x: 90, y: 95, w: 30 })
ok(r.x === 70 && r.w === 30 && r.y === 70, 'kept on the stage')
ok(C.clampRect({ x: -5, y: -5, w: 2 }).w === 12 && C.clampRect({ x: -5, y: -5, w: 2 }).x === 0, 'minimum size and no negatives')
ok(C.clampRect(null).w === 30, 'defaults')

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
