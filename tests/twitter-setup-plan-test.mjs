// Twitter 0.18: the setup note turned into exact settings (setup-plan.js), in Node.
//   node tests/twitter-setup-plan-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const S = await import('../vtm-chronicle-phone-feed/scripts/setup-plan.js')
const H = await import('../vtm-chronicle-phone-feed/scripts/history.js')
const P = await import('../vtm-chronicle-phone-feed/scripts/prompts.js')

// numbers
ok(S.toNumber('20K') === 20000 && S.toNumber('1.2m') === 1200000 && S.toNumber('3,400') === 3400 && S.toNumber('1,5k') === 1500, 'toNumber')
ok(JSON.stringify(S.normalizeRange('30-50')) === '{"min":30,"max":50}', 'range from text')
ok(JSON.stringify(S.normalizeRange({ min: 50, max: 30 })) === '{"min":30,"max":50}', 'range swapped')
ok(S.normalizeRange(null) === null && S.normalizeRange({}) === null, 'empty range')
ok(S.inRange({ min: 7, max: 7 }) === 7, 'exact range')

// reading a note without the AI
const note = 'Promoter account, about 20K followers, follows 900. Pinned tweet: "guest list closes at midnight. no exceptions". A stalker, @desertrose92, replies to every tweet. Her ex @marcolv leaves passive-aggressive replies sometimes. 30-50 replies per tweet, around 200 likes, 10 to 20 retweets. Verified. 30 past tweets.'
const r = S.readNotes(note)
ok(r.followers === 20000, 'followers read')
ok(r.following === 900, 'following read')
ok(r.verified === true && r.private === null, 'verified read')
ok(r.replies?.min === 30 && r.replies?.max === 50, 'replies read')
ok(r.likes?.min === 160 && r.likes?.max === 240, 'around 200 likes is a band')
ok(r.retweets?.min === 10 && r.retweets?.max === 20, 'retweets read')
ok(r.historyCount === 30, 'history count read')
const stalker = r.people.find(p => p.handle === 'desertrose92')
ok(stalker?.role === 'stalker' && stalker.share === 1, 'stalker on every tweet')
const ex = r.people.find(p => p.handle === 'marcolv')
ok(ex?.role === 'ex' && ex.share === 0.3, 'ex sometimes')
ok(r.tweets.length === 1 && r.tweets[0].text === 'guest list closes at midnight. no exceptions' && r.tweets[0].pinned, 'pinned quoted tweet')
ok(S.readNotes('a private finsta, 300 followers').private === true, 'private')
ok(S.readNotes('public account, not verified').private === false && S.readNotes('not verified').verified === false, 'public, not verified')
ok(S.historyCountFor(r, 12) === 30, 'note count wins over size')
ok(S.historyCountFor({ tweets: [{ text: 'a' }, { text: 'b' }] }, 0) === 2, 'named tweets are always written')

// merging with the AI
const ai = { followers: 21000, people: [{ name: 'Rose', handle: '@DesertRose92', role: 'stalker', share: 1, lines: ['saw you'] }], tweets: [{ text: '', about: 'a night at the Neon Room' }] }
const m = S.mergePlans(ai, r)
ok(m.followers === 21000 && m.following === 900, 'AI wins, note fills')
ok(m.people.length === 2 && m.people[0].name === 'Rose', 'people merged by handle')
ok(m.tweets.length === 2 && m.tweets.some(t => t.text.startsWith('guest list')), 'quoted tweet the AI missed is kept')

// placing tweets
const raw = [{ text: 'night one', daysAgo: 1, comments: [] }, { ref: 'T1', text: 'something else', daysAgo: 3 }, { text: 'older', daysAgo: 9 }]
const placed = S.placeTweets(raw, m)
ok(placed.find(p => p.ref === 'T1').text === 'a night at the Neon Room' || placed.find(p => p.ref === 'T1').text === 'something else', 'about-tweet keeps the AI text by ref')
const q = placed.find(p => p.ref === 'T2')
ok(q && q.text === 'guest list closes at midnight. no exceptions' && q.pinned, 'missing quoted tweet inserted word for word, pinned')
ok(placed.length === 4, 'one added')

// spreading the people and the replies
const planned = H.planHistory(placed, { followers: 20000, seed: 'x' })
ok(planned.every(p => 'ref' in p && 'pinned' in p), 'planHistory keeps ref and pinned')
const spread = S.castSpread(planned, m, () => 0.5)
ok(spread.get('desertrose92').size === planned.length, 'stalker under every tweet')
ok(spread.get('marcolv').size === 1, 'ex once of four (0.3)')
const lines = []
const res = S.repliesFor(planned[0], m, new Set(['desertrose92']), 45, h => { lines.push(h); return `line for ${h}` })
ok(res.replies.length === S.MAX_STORED_REPLIES && res.more === 5, '45 replies: 40 stored, 5 counted')
ok(res.replies[0].handle === 'desertrose92' && res.replies[0].text, 'named person first')
const res2 = S.repliesFor({ comments: [{ handle: 'random1', text: 'hi' }] }, m, new Set(), null, () => 'x')
ok(res2.replies.length === 1 && res2.replies[0].handle === '' && res2.more === 0, 'no target: only written replies; unknown handles go to the crowd')
const tw = m.tweets.find(t => t.text.startsWith('guest'))
tw.comments = [{ handle: 'marcolv', text: 'cute' }]
const res3 = S.repliesFor({ ref: tw.ref, comments: [] }, m, new Set(), 2, () => 'x')
ok(res3.replies[0].handle === 'marcolv' && res3.replies[0].text === 'cute' && res3.replies.length === 2, 'a reply the note asks for on a tweet, word for word')
const n = S.tweetNumbers({ ref: '' }, { likes: { min: 5, max: 5 }, replies: { min: 3, max: 3 } })
ok(n.likes >= 1 && n.likes <= 17 && n.replies >= 0 && n.replies <= 11 && n.retweets === null, 'usual numbers (0.20.1: around the usual figure, not exactly it)')

// new tweets
ok(S.castForNewTweet(m, () => 0.5).map(p => p.handle).join() === 'desertrose92', 'share decides who replies to a new tweet')
ok(S.castLine({ role: 'troll', lines: [] }, 0) && S.castLine({ lines: ['a', 'b'] }, 3) === 'b', 'lines')
ok(/stalker/.test(S.describeCast(m.people[0])), 'describe')

// prompts
ok(P.JOBS.some(j => j.id === 'setupplan') && P.FORMATS.setupplan.includes('"people"'), 'setupplan job')
ok(P.buildPrompt('setupplan', { name: 'Ines', notes: note }).includes('desertrose92'), 'note in prompt')
ok(!/Nightfeed/.test(Object.values(P.DEFAULTS ?? {}).join(' ')), 'prompts say Twitter')
ok(H.setupLine({ notes: 'x' }, 'T1: y').includes('every detail') && H.setupLine({ notes: 'x' }, 'T1: y').includes('T1: y'), 'setup line carries the plan')
ok(S.historyLines(m).includes('T2') && S.historyLines(m).includes('@desertrose92'), 'history lines')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
