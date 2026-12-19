// Twitter 0.20.2: one tweet's numbers are never the account's usual numbers; usual likes by kind of post.
//   node tests/twitter-kinds-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const P = await import('../vtm-chronicle-phone-feed/scripts/setup-plan.js')
let seed = 11
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

const note = `A handful of successful masked glimpses built the following.\n\nAnchor the older history with ONE pinned quote tweet from 2023, “whoever filmed this can you send me the original” over a spectator’s twelve-second flaming chain clip. 38,742 likes, 6,183 retweets, 1,207 replies. Gained about 3,000 followers.\n\nUsual likes. Jokes 15–90, flyers 30–120, bike alone 100–350, gear 45–150, masked photo 800–3000, masked bike 1500–6000, bass 1000–4500, fire 2000–8000. A few replies on ordinary posts.`

// The note reader
const read = P.readNotes(note)
ok(read.likes === null && read.retweets === null && read.replies === null, 'the pinned tweet\'s 38,742/6,183/1,207 are not usual numbers')
ok(read.kinds.length === 8, `eight kinds read (${read.kinds.length})`)
ok(read.kinds[0].label === 'Jokes' && read.kinds[0].likes.min === 15 && read.kinds[0].likes.max === 90, 'jokes 15-90')
ok(read.kinds.at(-1).label === 'fire' && read.kinds.at(-1).likes.max === 8000, 'fire 2000-8000')
ok(P.readNotes('usually around 200 likes, 30 to 50 replies').likes.min === 160, 'an account-wide figure still reads')
ok(P.readNotes('She usually gets 30 to 50 replies. Her pinned tweet "hi" got 9,000 likes.').likes === null, 'a pinned tweet\'s likes are skipped')
ok(P.readKinds('jokes usually get 15-90 likes').length === 1, 'kinds in a sentence')

// A saved plan (from the AI) that put the pinned tweet's numbers in as usual ones is cleaned on read
const saved = P.normalizePlan({ likes: { min: 38742, max: 38742 }, retweets: { min: 6183, max: 6183 }, replies: { min: 1207, max: 1207 }, tweets: [{ text: 'whoever filmed this can you send me the original', likes: 38742, retweets: 6183, replies: 1207 }, { text: 'fixed it', photo: 'masked motorcycle shot', likes: 5287, retweets: 684, replies: 316 }] })
ok(saved.likes === null && saved.retweets === null && saved.replies === null, 'saved plan loses usual numbers copied from one tweet')
ok(P.normalizePlan({ likes: { min: 500, max: 500 }, tweets: [{ text: 'x', likes: 40 }] }).likes.min === 500, 'a real usual figure is kept')

const plan = { ...saved, kinds: read.kinds }
// Kind matching
const kind = post => P.kindFor(post, plan)?.label
ok(kind({ text: 'anyone know a cheap dentist' }) === 'Jokes', 'a plain text tweet is the everyday kind')
ok(kind({ text: 'new strings', photos: ['bass neck close up'] }) === 'bass', 'bass')
ok(kind({ text: 'out late', photos: ['masked, on the motorcycle under neon'] }) === 'masked bike', 'masked bike beats bike alone')
ok(kind({ text: 'night ride', photos: ['the bike in the lot'] }) === 'bike alone', 'bike alone')
ok(kind({ text: 'practice', reel: { desc: 'flaming chain spinning' } }) === 'fire', 'fire from a reel')
ok(kind({ text: 'show friday', photos: ['flyer for the deadbeats'] }) === 'flyers', 'flyer')
ok(kind({ text: 'x', topic: 'gear' }) === 'gear', 'the AI\'s own "kind" wins')

// Numbers by kind
const jokes = Array.from({ length: 40 }, () => P.usualFor({ text: 'lol' }, plan, rnd))
ok(jokes.every(n => n.likes <= 90 * 2.5 + 1 && n.likes >= 15), `jokes stay small (${Math.min(...jokes.map(n => n.likes))}-${Math.max(...jokes.map(n => n.likes))})`)
ok(new Set(jokes.map(n => n.likes)).size > 20, 'jokes vary')
ok(jokes.every(n => n.replies < 40 && n.retweets < 60), 'joke retweets and replies follow the likes')
const fire = Array.from({ length: 40 }, () => P.usualFor({ text: 'x', photos: ['fire'] }, plan, rnd))
ok(fire.filter(n => n.likes >= 2000 && n.likes <= 8000).length >= 34, 'fire posts sit in 2000-8000 mostly')
ok(P.tweetNumbers({ ref: 'T2' }, plan, rnd).likes === 5287, 'a named tweet keeps its own numbers')

// Renumbering stored old tweets
const replies = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [`r${i}`, { id: `r${i}`, crowd: true, created: i }]))
const posts = [
  { id: 'a', authorActorId: 'ic', history: true, text: 'anyone know a cheap dentist', crowd: { likes: 39000, reposts: 6000, moreReplies: 1100 }, replies: { ...replies(40), c: { id: 'c', cast: 'hex.exe', created: 99 } } },
  { id: 'b', authorActorId: 'ic', history: true, text: 'whoever filmed this can you send me the original', crowd: { likes: 38742, reposts: 6183 }, replies: replies(40) },
  { id: 'c', authorActorId: 'ic', history: true, text: 'fixed it', crowd: { likes: 5287, reposts: 684 }, replies: {} },
  { id: 'd', authorActorId: 'ic', history: true, text: 'done', crowd: { likes: 50, reposts: 1, byKind: true }, replies: {} },
  { id: 'e', authorActorId: 'other', history: true, text: 'lol', crowd: { likes: 5, reposts: 1 }, replies: {} }
]
const fix = P.renumberByKind(posts, { planFor: k => (k === 'ic' ? plan : null) }, rnd)
ok(Object.keys(fix).join() === 'a', `only the ordinary tweet is renumbered (${Object.keys(fix)})`)
ok(fix.a.likes <= 225 && fix.a.topic === 'Jokes', `the dentist joke drops to joke numbers (${fix.a.likes})`)
ok(!fix.a.drop.includes('c') && fix.a.drop.length >= 30, `strangers' replies past the count go, named ones stay (${fix.a.drop.length} dropped)`)
ok(P.respreadPosts(posts.map(p => ({ ...p, crowd: { ...p.crowd, likes: 1 } })), { planFor: () => plan }, rnd) && Object.keys(P.respreadPosts(posts.map(p => ({ ...p, crowd: { ...p.crowd, likes: 1 } })), { planFor: () => plan }, rnd)).length === 0, 'respread leaves kind accounts alone')

// The history prompt asks for the mix
ok(/jokes 15-90/i.test(P.historyLines(plan)) && /"kind"/.test(P.historyLines(plan)), 'history prompt lists the kinds')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
