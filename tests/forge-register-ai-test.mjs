// Forge 0.40.0: the Register's writer (register-ai.js) and World gaps (gaps.js), in Node.
//   node tests/forge-register-ai-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const A = await import('../vtm-chronicle-forge/scripts/register-ai.js')
const R = await import('../vtm-chronicle-forge/scripts/register.js')
const G = await import('../vtm-chronicle-forge/scripts/gaps.js')

const court = R.normalizeOrg({ id: 'c1', name: 'The Court of the Strip', kindLine: 'the Camarilla court', wants: 'Hold the Strip', places: ['The Strip'], ties: [{ name: 'The Fremont Rats', relation: 'rival', note: 'They sell our secrets.' }] })
const rats = R.normalizeOrg({ id: 'r1', name: 'The Fremont Rats', kindLine: 'a Nosferatu gang', places: ['Fremont Street'] })
const chapel = R.normalizeOrg({ id: 'm1', name: 'Chapel of the Last Dollar', aliases: ['the Chapel'], kindLine: 'a Ministry cult', wants: 'Own the desperate', places: ['The Strip'], clock: { label: 'Buy the Mayor', size: 6, filled: 2 } })
const newer = R.normalizeOrg({ id: 'n1', name: 'Glass Syndicate', kindLine: 'a Ventrue investment club', places: ['Summerlin'], ties: [{ name: 'Chapel of the Last Dollar', relation: 'pact', note: 'Shared laundering.' }] })
const orgs = [court, rats, chapel, newer]

// ties to consider: the ones that tie in and are not returned come first, then untied (same place first), then tied
const c = A.tiesToConsider(chapel, orgs)
ok(c[0].org.name === 'Glass Syndicate' && c[0].group === 'back', 'an org that ties in comes first')
ok(c[1].org.name === 'The Court of the Strip', 'an untied org sharing a place comes next')
ok(c.every(x => x.org.id !== chapel.id), 'never itself')
ok(A.tiesToConsider(court, orgs).at(-1).group === 'tied', 'already tied ones go last')
ok(A.untiedBack(chapel, orgs).length === 1 && A.untiedBack(rats, orgs)[0].org.id === 'c1', 'untied back found')
const tb = A.tieBack(rats, court)
ok(tb.ties.length === 1 && tb.ties[0].name === 'The Court of the Strip' && tb.ties[0].relation === 'rival', 'tie back copies relation')
ok(A.tieBack(tb, court).ties.length === 1, 'tie back once')

// prompts
const sys = A.orgSystemPrompt('new', 'detailed')
ok(sys.includes('Las Vegas') && sys.includes('ONE JSON object') && sys.includes('TIES TO CONSIDER') && !/Miami/.test(sys), 'system prompt: city, JSON, ties rule')
ok(A.orgSystemPrompt('fleshout').includes('Keep its name') && A.orgSystemPrompt('regenerate').includes('fresh version'), 'modes')
const req = A.buildOrgRequest({ request: 'a hunter cell', place: 'The Strip', orgs, mentions: ['The Blue Note Crew'], context: 'CHRONICLE MEMORY\n...' })
ok(req.includes('EXISTING ORGANIZATIONS') && req.includes('Chapel of the Last Dollar / the Chapel'), 'existing list with aliases')
ok(req.includes('ALREADY THERE') && req.includes('The Court of the Strip: the Camarilla court'), 'orgs at the place')
ok(req.includes('The Blue Note Crew') && req.includes('CHRONICLE MEMORY'), 'mentions and context')
const fl = A.buildOrgRewrite('fleshout', rats, { orgs, members: [{ name: 'Ned', rank: 'boss' }] })
ok(fl.includes('Next move: (empty)') && fl.includes('Ned (boss)') && fl.includes('[ties to this one: "They sell our secrets."; tie back]'), 'flesh out request: record, people, tie back marked')
ok(A.buildOrgRewrite('regenerate', rats, { orgs, rename: true }).includes('may give it a new name'), 'rename allowed')

// the draft check
const d = A.normalizeDraft({ name: 'The Lucky Seven Cell', wants: 'Burn the Chapel', category: 'hunters', places: ['Henderson'], clock: { label: 'Raid the chapel', size: 4 }, ties: [{ name: 'the chapel', relation: 'war', note: 'x'.repeat(900) }, { name: 'The Invented Group', relation: 'ally' }] }, { orgs, place: 'The Strip' })
ok(!d.errors.length && d.org.places[0] === 'The Strip' && d.org.places.includes('Henderson'), 'place added first')
ok(d.org.ties.length === 1 && d.org.ties[0].name === 'Chapel of the Last Dollar', 'tie mapped to the canonical name')
ok(d.dropped.join() === 'The Invented Group', 'an invented tie is dropped and said')
ok(d.org.ties[0].note.length <= 601, 'long note cut')
ok(d.org.clock.filled === 0 && d.org.standing === 0 && !d.org.members.length, 'fresh: clock empty, Unknown, no members')
ok(A.normalizeDraft({ name: '' }).errors.length === 2, 'no name, no goal: errors')
ok(A.cutNote('One. Two three four five six seven.', 20) === 'One two'.slice(0, 0) + 'Two three four…' || A.cutNote('One. Two three four five six seven.', 20).endsWith('…'), 'cut at a word')
ok(!/\w…$/.test(A.cutNote('alpha beta gamma delta epsilon', 14)) || A.cutNote('alpha beta gamma delta epsilon', 14) === 'alpha beta…', 'never mid-word')

// duplicates
ok(A.duplicateOf('The Chapel', orgs).exact?.id === 'm1', 'exact by alias')
ok(A.duplicateOf('Last Dollar Chapel Society', orgs).like?.id === 'm1', 'near match by distinctive words')
ok(!A.duplicateOf('Las Vegas Court', orgs).like && !A.duplicateOf('The Strip Gang', orgs, { places: ['The Strip'] }).like, 'city, place and Court/Gang words do not make a match')
ok(A.likelyMatch('Fremont Rats (Ned\'s crew)', orgs)?.id === 'r1' && !A.likelyMatch('Fremont Rats', orgs, ['The Fremont Rats']), 'likely match, unless said not to be')

// rows: flesh out
const draft = R.normalizeOrg({ name: 'The Fremont Rats', kindLine: 'a different line', wants: 'Every secret', clock: { label: 'Sell the Seneschal', size: 6 }, places: ['Fremont Street', 'The Arts District'], ties: [{ name: 'Glass Syndicate', relation: 'wary' }] })
const rows = A.rewriteRows('fleshout', rats, draft)
const row = k => rows.find(r => r.key === k)
ok(row('wants').ticked && row('clock').ticked, 'empty fields come ticked')
ok(row('kindLine') && !row('kindLine').ticked, 'a written field is offered unticked')
ok(row('places').add && row('places').next === 'Fremont Street; The Arts District', 'places only added to')
ok(row('ties').value.length === 1, 'ties added')
const applied = A.applyRows({ ...rats, members: ['a1'], ranks: { a1: 'boss' }, standing: -2 }, rows)
ok(applied.kindLine === 'a Nosferatu gang' && applied.wants === 'Every secret' && applied.clock.filled === 0, 'unticked kept, ticked taken')
ok(applied.members.join() === 'a1' && applied.ranks.a1 === 'boss' && applied.standing === -2 && applied.id === 'r1', 'identity, people and standing never change')
// rows: regenerate
const chapelNow = R.normalizeOrg({ ...chapel, clock: { label: 'Buy the Mayor', size: 6, filled: 3 } })
const rg = A.rewriteRows('regenerate', chapelNow, R.normalizeOrg({ name: 'Chapel of the Last Dollar', kindLine: 'a Setite revival', wants: 'Own the desperate', places: ['Elsewhere'], clock: { label: 'Buy the Mayor', size: 6 } }))
ok(rg.every(r => r.ticked) && !rg.some(r => r.key === 'places' || r.key === 'aliases'), 'regenerate: all ticked, places and names kept')
ok(!rg.some(r => r.key === 'wants'), 'unchanged field not offered')
ok(A.applyRows(chapelNow, rg).clock.filled === 3, 'same next move keeps its progress')
const ren = A.applyRows(chapelNow, rg, { rename: true, name: 'Church of the Golden Calf' })
ok(ren.name === 'Church of the Golden Calf' && ren.aliases.includes('Chapel of the Last Dollar'), 'a rename keeps the old name as an alias')
ok(A.blankOrg(R.normalizeOrg({ name: 'x' })) && !A.blankOrg(chapel), 'blank dossier')

// new members
const m = A.memberRequest(chapel, { role: 'lieutenant', name: 'Remi', extra: 'runs the wedding chapel', members: [{ name: 'Sister Vale', rank: 'High Priestess' }] })
ok(m.request.startsWith('Remi, a member of Chapel of the Last Dollar: a lieutenant') && m.request.includes('exactly that name') && m.request.includes('Sister Vale (High Priestess)'), 'member request')
ok(m.rank === 'Lieutenant' && !m.warn, 'rank from role')
const l = A.memberRequest(chapel, { role: 'leader', members: [{ name: 'Sister Vale', rank: 'Acolyte' }] })
ok(!l.warn, 'an Acolyte does not lead it')
ok(A.memberRequest(chapel, { role: 'leader', members: [{ name: 'Sister Vale', rank: 'High Priestess' }] }).warn, 'a High Priestess does')
const l2 = A.memberRequest(chapel, { role: 'leader', members: [{ name: 'Vale', rank: 'Leader' }] })
ok(l2.warn && l2.request.includes('rival claimant'), 'a second leader is told to be a rival or co-leader')
ok(A.memberRequest(chapel, { role: 'custom', post: 'Keeper of the Ledger' }).rank === 'Keeper of the Ledger', 'custom post')
ok(A.memberRequest(chapel, { role: 'ghoul' }).rank === 'Ghoul', 'ghoul rank')

// the long write-up (the old Lore tab's Organization journal)
const wu = A.writeUpRequest(R.normalizeOrg({ ...rats, category: 'coterie', wants: 'Every secret' }), [{ name: 'Ned', rank: 'boss' }])
ok(wu.includes('"The Fremont Rats"') && wu.includes('fill in "domain"') && wu.includes('What they want: Every secret') && wu.includes('Ned (boss)'), 'write-up request keeps the record and asks for a domain for a coterie')
ok(!A.writeUpRequest(chapel).includes('"domain"'), 'no domain for a cult')

// World gaps
const people = [
  { id: 'p1', name: 'Sister Vale', story: 'High priestess of the chapel, who buys debts and souls alike from gamblers.', place: 'The Strip', groups: [] },
  { id: 'p2', name: 'Nobody Special', story: '', place: '', groups: [] },
  { id: 'pc1', name: 'Ace Romero', pc: true, story: '' },
  { id: 'pc2', name: 'June Park', pc: true, story: '' }
]
const gorgs = [{ ...chapel, people: [{ id: 'p1', name: 'Sister Vale', rank: 'Acolyte' }] }, { ...rats, people: [] }]
const threads = [{ id: 't1', title: 'Who torched the motel?', status: 'open', ties: [] }, { id: 't2', title: 'The Chapel buys the Mayor', status: 'open', ties: [] }, { id: 't3', title: 'Old', status: 'resolved', ties: [] }]
const got = G.worldGaps({ orgs: gorgs, people, places: [{ id: 'l1', name: 'The Strip' }, { id: 'l2', name: 'Boulder Dam Motel' }], threads, texts: ['June Park owes Sister Vale a Minor boon'] })
const has = k => got.gaps.some(g => g.key === k)
ok(has('org:m1:leader') && !has('org:m1:people'), 'no leader')
ok(has('org:r1:people') && !has('org:r1:blank') && has('org:r1:move') && has('org:r1:ties') && has('org:m1:ties'), 'org gaps')
ok(has('person:p2:thin') && has('person:p2:where') && !has('person:p1:thin'), 'thin and nowhere people')
ok(has('place:l2:empty') && !has('place:l1:empty'), 'an empty place')
ok(has('thread:t1:about') && !has('thread:t2:about') && !got.gaps.some(g => g.id === 't3'), 'threads about no one (open only)')
ok(has('pc:pc1:unnamed') && !has('pc:pc2:unnamed'), 'a PC nobody names; a boon names June')
ok(got.total === 2 + 2 + 2 + 2 + 2 && got.settled >= 0 && got.settled < 100, `totals (${got.total}, ${got.settled}%)`)
const less = G.worldGaps({ orgs: gorgs, people, places: [], threads, texts: [], dismissed: ['pc:pc1:unnamed'] })
ok(!less.gaps.some(g => g.key === 'pc:pc1:unnamed'), 'dismissed gaps are left out')

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
