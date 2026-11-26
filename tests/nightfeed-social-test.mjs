// Nightfeed 0.10: SPC reactions, geotags, hunters and reels (social.js) and the new prompts, in Node.
//   node tests/nightfeed-social-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const S = await import('../vtm-chronicle-phone-feed/scripts/social.js')
const H = await import('../vtm-chronicle-phone-feed/scripts/history.js')
const P = await import('../vtm-chronicle-phone-feed/scripts/prompts.js')

// reactions
const rnd = H.seeded('t')
const plan = S.planReactions(['a', 'b', 'c', 'd', 'e', 'f'], { rnd, likeChance: 1, commentChance: 1, maxComments: 2 })
ok(plan.length === 4, 'at most four reactors')
ok(plan.filter(r => r.comment).length === 2, 'comments are capped')
ok(plan.every(r => r.like && r.at >= 0.15 && r.at <= 0.85 && r.posted === false), 'reactors like, mid-wave, unposted')
ok(plan.every((r, i) => i === 0 || plan[i - 1].at <= r.at), 'sorted by when they land')
ok(S.planReactions([], {}).length === 0, 'no circle, no reactions')
ok(S.planReactions(['a', 'a', 'a'], { likeChance: 1 }).length === 1, 'duplicates are one reactor')
ok(S.planReactions(['a', 'b'], { likeChance: 0, commentChance: 0 }).length === 0, 'nobody who does nothing is listed')
ok(S.reactLine('x') === S.reactLine('x') && S.reactLine('x').length > 0, 'built-in comment is repeatable')
const d = S.replyDelayMs(() => 0.5)
ok(d >= 60000 && d <= 240000, 'answers come after one to four minutes')
ok(S.mentions('hey @dexhale you there', 'dexhale') && !S.mentions('hey @dexhaleX', 'dexhale') && !S.mentions('email me@dexhale', 'dexhale'), '@mentions are whole handles')
ok(S.threadLines([{ text: 'b', created: 2 }, { text: 'a', created: 1 }, { text: 'gone', created: 3, deleted: true }], r => 'N') === 'N: a\nN: b', 'thread oldest first, deleted left out')

// geotags
ok(S.placeSlug('Fremont St.') === S.placeSlug('fremont st'), 'place slugs ignore case and dots')
const pins = [{ label: 'Neon Boneyard', lat: 36.17, lng: -115.13 }, { label: 'Bellagio', lat: 36.11, lng: -115.17 }]
ok(S.matchPin('neon boneyard', pins)?.lat === 36.17, 'exact pin match')
ok(S.matchPin('Bellagio Fountains', pins)?.label === 'Bellagio', 'partial pin match')
ok(S.matchPin('Area 51', pins) === null, 'no pin, no match')
ok(S.matchPin('bar', [{ label: 'bar', lat: NaN, lng: 1 }]) === null, 'a broken pin is skipped')
const vegas = { lat: 36.17, lng: -115.14 }
ok(S.nearCity({ lat: 36.11, lng: -115.17 }, vegas) && !S.nearCity({ lat: 40.7, lng: -74 }, vegas), 'only hits near the city count')
const places = S.usualPlaces([{ location: 'Fremont', created: 1 }, { location: 'fremont', created: 5 }, { location: 'Strat', created: 9 }, { location: '' }])
ok(places[0].label === 'Fremont' && places[0].count === 2 && places.length === 2, 'usual places, most visited first')

// hunters
ok(S.HUNTER_STAGES.join() === 'follow,likes,coincidence,contact,ready', 'hunter stages in order')
const hd = S.hunterDelay(() => 0)
ok(hd === S.HUNTER_STEP_MS.min, 'hunter waits at least the minimum')
const hp = S.hunterPersona('a1:x')
ok(hp.name && hp.handle.length <= 20 && hp.bio, 'hunter persona has a cover')
ok(JSON.stringify(S.hunterPersona('a1:x')) === JSON.stringify(hp), 'hunter persona is repeatable')
ok(S.hunterText('contact', { handle: 'mara', place: 'Fremont', seed: 's' }).startsWith('@mara'), 'contact starts with the handle')
ok(!S.hunterText('coincidence', { handle: 'mara', place: 'Fremont', seed: 's' }).includes('@'), 'a coincidence never @mentions')

// reels
ok(S.clock(7) === '0:07' && S.clock(72) === '1:12', 'reel length reads like a clock')
const secs = S.reelSeconds('a slow drive down the strip', 'p')
ok(secs >= 25 && secs <= 60, 'a drive is a longer reel')
ok(S.REEL_REACH > 1 && S.REEL_VIEWS > 1 && S.REEL_EXPOSURE > 1, 'reels go further and cost more')
const planned = H.planHistory([{ text: 'x', video: 'rooftop pool', photo: 'ignored', daysAgo: 2 }, { text: '', photo: '', video: '' }], { followers: 1000, seed: 's' })
ok(planned.length === 1 && planned[0].video === 'rooftop pool' && planned[0].photo === '', 'history can hold a reel instead of a photo')

// prompts
for (const id of ['react', 'hunter']) {
  ok(P.JOBS.some(j => j.id === id), `${id} job listed`)
  ok(P.DEFAULTS[id] && P.FORMATS[id] && P.SAMPLES[id], `${id} has a default, a format and a sample`)
  ok(P.unknownVars(id, P.DEFAULTS[id]).length === 0, `${id} default only uses known placeholders`)
  ok(!/\{\w+\}/.test(P.buildPrompt(id, P.SAMPLES[id]).replace(P.FORMATS[id], '')), `${id} sample fills every placeholder`)
}
ok(/"video"/.test(P.FORMATS.history), 'history format offers reels')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
