// Twitter 0.20.0: every account follows a believable set (follows.js), in Node.
//   node tests/twitter-follows-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const F = await import('../vtm-chronicle-phone-feed/scripts/follows.js')
const V = await import('../vtm-chronicle-phone-feed/scripts/city-voices.js')
const C = await import('../vtm-chronicle-phone-feed/scripts/crowd.js')

const roster = V.mergeRoster({}, { afterDarkCast: [] })
const keys = Array.from({ length: 200 }, (_, i) => `actor${i}`)
const lists = keys.map(k => F.seededCityFollows(k, roster))
ok(lists.every(l => l.length <= 12), 'a person follows at most 12 city accounts')
ok(lists.filter(l => l.length > 0).length > 190, 'almost everyone follows some city accounts')
const avg = lists.reduce((a, l) => a + l.length, 0) / lists.length
ok(avg > 3 && avg < 10, `a handful on average (${avg.toFixed(1)})`)
ok(JSON.stringify(F.seededCityFollows('actor7', roster)) === JSON.stringify(lists[7]), 'same list every time')
const news = lists.filter(l => l.includes('p_neonvalleynews')).length / lists.length
const realtor = lists.filter(l => l.includes('p_rhondasellsvegas')).length / lists.length
ok(news > realtor, 'more people follow the news than the realtor')
ok(lists.every(l => l.every(k => k.startsWith('p_'))), 'city follows are p_ keys')
ok(!F.seededCityFollows('p_neonvalleynews', roster, 'news').includes('p_neonvalleynews'), 'an account never follows itself')
ok(F.seededCityFollows('x', roster.map(a => ({ ...a, active: false }))).length === 0, 'inactive accounts are not followed')
ok(F.seededCityFollows('', roster).length === 0, 'no key, no follows')

const counts = keys.map(k => F.defaultCrowdFollowing(k))
ok(counts.every(n => n >= 70 && n <= 1000), 'everyday people follow tens to hundreds')
ok(new Set(counts).size > 100, 'counts vary between accounts')
ok(F.defaultCrowdFollowing('a') === F.defaultCrowdFollowing('a'), 'count is stable')
ok(F.defaultCrowdFollowing('b', { brand: true }) <= 126, 'brands follow few')
ok(F.defaultCrowdFollowing('c', { followers: 500000 }) >= 160, 'big accounts follow a fair few')
ok(counts.every(n => n > 0), 'nobody follows zero')

const crowd = C.buildCrowd({ seed: 3, count: 400 })
const sample = F.crowdFollowSample('actor1', crowd, 250)
ok(sample.length === 30, 'list shows 30 faces at most')
ok(new Set(sample.map(m => m.id)).size === sample.length, 'no face twice')
ok(sample.every(m => m.persona !== 'bot' && m.persona !== 'business'), 'no bots or businesses')
ok(F.crowdFollowSample('actor1', crowd, 5).length === 5, 'small counts show exactly that many')
ok(F.crowdFollowSample('actor1', crowd, 0).length === 0, 'zero shows none')
ok(F.crowdFollowSample('actor1', crowd, 250).map(m => m.id).join() === sample.map(m => m.id).join(), 'same faces every time')

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
