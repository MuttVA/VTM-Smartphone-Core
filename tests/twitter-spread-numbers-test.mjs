// Twitter 0.20.1: an account's usual numbers vary per tweet, and old identical ones are spread once.
//   node tests/twitter-spread-numbers-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const P = await import('../vtm-chronicle-phone-feed/scripts/setup-plan.js')
let seed = 7
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

const plan = { likes: { min: 39000, max: 39000 }, retweets: { min: 6200, max: 6200 }, replies: { min: 1207, max: 1207 } }
const nums = Array.from({ length: 24 }, () => P.tweetNumbers({}, plan, rnd))
ok(new Set(nums.map(n => n.likes)).size > 20 && new Set(nums.map(n => n.replies)).size > 20, 'one usual figure no longer gives every tweet the same numbers')
const likes = nums.map(n => n.likes).sort((a, b) => a - b)
ok(likes[0] >= 39000 * 0.2 * 0.85 - 1 && likes.at(-1) <= 39000 * 3 * 1.15 + 1, `stays in a sane band (${likes[0]}-${likes.at(-1)})`)
const median = likes[12]
ok(median > 39000 * 0.6 && median < 39000 * 1.6, `centred on the usual figure (median ${median})`)
const big = nums.reduce((a, b) => (b.likes > a.likes ? b : a))
const small = nums.reduce((a, b) => (b.likes < a.likes ? b : a))
ok(big.retweets > small.retweets && big.replies > small.replies, 'numbers move together')
ok(P.tweetNumbers({ ref: 'T1' }, { ...plan, tweets: [{ text: 'x', likes: 5 }] }, rnd).likes === 5, "a tweet's own number stays exact")
const r = P.usualCount({ min: 30, max: 50 }, rnd)
ok(r >= 30 && r <= 50, 'a stated range is kept')
ok(P.usualCount(null) === null && P.spreadNumbers({}, rnd).likes === null, 'no figure, no number')

const posts = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, history: true, authorActorId: 'A', crowd: { likes: 39000, reposts: 6200, moreReplies: 1167, done: true }, replies: Object.fromEntries(Array.from({ length: 40 }, (_, j) => [`r${j}`, {}])) }))
posts.push({ id: 'live', authorActorId: 'A', crowd: { likes: 39000, reposts: 6200 } })
posts.push({ id: 'other', history: true, authorActorId: 'B', crowd: { likes: 100, reposts: 2 } })
const fix = P.respreadPosts(posts, { keyOf: p => p.authorActorId, planFor: () => null }, rnd)
ok(Object.keys(fix).length === 5 && !fix.live && !fix.other, 'only repeated old tweets are touched')
ok(new Set(Object.values(fix).map(n => n.likes)).size === 5 && Object.values(fix).every(n => n.moreReplies >= 0), 'they come out different')
ok(Object.keys(P.respreadPosts(posts.map(p => (fix[p.id] ? { ...p, crowd: { ...p.crowd, likes: fix[p.id].likes } } : p)), { keyOf: p => p.authorActorId }, rnd)).length === 0, 'runs once: nothing left to fix')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
