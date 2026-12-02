// Forge 0.38.0: real names from Fantasy Name Generators through the Name Bridge, in Node (a stand-in for Foundry and for the bridge).
//   node tests/forge-names-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const S = '../vtm-chronicle-forge/scripts/'
const N = await import(`${S}names.js`)
const PP = await import(`${S}prompts-profile.js`)
const P = await import(`${S}prompts.js`)

// --- the mix
const mix = N.parseMix(N.DEFAULT_MIX)
ok(mix.length === 3 && mix[0].page === 'english-names.php' && mix[0].weight === 60 && mix[2].page === 'african-american-names.php', 'the default Las Vegas mix')
ok(N.parseMix('https://www.fantasynamegenerators.com/italian-names.php 10\nnonsense\nhispanic-names.php').map(p => `${p.page}:${p.weight}`).join() === 'italian-names.php:10,hispanic-names.php:1', 'a full address, a bad line, a page with no share')
ok(N.parseMix('english-names.php 5\nenglish-names.php 9').length === 1, 'a page listed twice counts once')

// --- the plan
let i = 0
const seq = [0.1, 0.7, 0.95, 0.5]
const plan = N.planNames(mix, { cast: 4, rand: () => seq[i++ % seq.length] })
ok(plan.filter(p => p.role === 'main').length === 6, 'one man and one woman from each page for the character')
ok(plan.filter(p => p.role === 'cast').map(p => p.page).join() === 'english-names.php,hispanic-names.php,african-american-names.php,english-names.php', 'everyone else by share')
ok(plan.filter(p => p.role === 'cast').map(p => p.button).join() === 'female,male,female,male', 'women and men in turn')
ok(N.planNames(mix, { main: false, cast: 2 }).every(p => p.role === 'cast'), 'no options for a character who is already named')
ok(N.requestNamesCharacter('Create Lucien Varga, Sire. Use exactly the name "Lucien Varga".') && N.requestNamesCharacter('Rosa Delacroix, harpy.\nAlready mentioned in: The Larkspur. Keep them consistent with that.') && N.requestNamesCharacter('A bouncer named Tony Reyes'), 'a cast member, a Register person and "named X" keep their names')
ok(!N.requestNamesCharacter('A Ventrue ancilla who runs a casino host desk.'), 'an ordinary request gets options')
// 0.48.0: more ways a request names the character, the page-choosing call's "given", and keeping it
ok(N.requestNamesCharacter('Name: Dolly Varden\nA Malkavian lounge singer') && N.requestNamesCharacter('A fixer who goes by Sal') && N.requestNamesCharacter('Her name is Lenore Cask, a Tremere'), 'Name:, goes by, her name is')
ok(N.parseChoice('{"given":"Marco Bellini","main":{"page":"italian"}}').given === 'Marco Bellini' && N.parseChoice('{"main":{"page":"italian"}}').given === '', 'parseChoice reads "given"')
ok(N.pagesPrompt({ request: 'x' })[0].content.includes('"given"'), 'the page-choosing prompt asks for a given name')
ok(N.keepsGivenName('Marco Bellini', 'Marco Bellini') && N.keepsGivenName('Dolly Varden', 'Dolly') && !N.keepsGivenName('Giulia Rossi', 'Marco Bellini') && N.keepsGivenName('Anyone', ''), 'keepsGivenName')
ok(N.namesBlock([{ name: 'A B', role: 'main' }]).includes('keep that name exactly'), 'the options say a given name wins')

// --- the stock
let store = N.normalizeStore({})
const taken = n => n === 'rosa delacroix'
;({ store } = N.addToStock(store, 'english-names.php|female', ['Henry Hayes', 'Rosa Delacroix', 'Henry Hayes', 'Cher', 'Reagan Nolan'], taken))
ok(store.stock['english-names.php|female'].join() === 'Henry Hayes,Cher,Reagan Nolan', 'skips a name someone has and a duplicate (a first name alone is kept: some pages give only those)')
const t = N.takeOne(store, 'english-names.php|female')
ok(t.name === 'Henry Hayes' && t.store.stock['english-names.php|female'].join() === 'Cher,Reagan Nolan', 'takes the oldest')
N.putBack(t.store, { name: 'Henry Hayes', page: 'english-names.php', button: 'female' })
N.putBack(t.store, { name: 'Henry Hayes', page: 'english-names.php', button: 'female' })
ok(t.store.stock['english-names.php|female'].join() === 'Henry Hayes,Cher,Reagan Nolan', 'put back once, at the front')
ok(N.normName('Alonzo Muñoz') === 'alonzo munoz', 'accents fold')

// --- which were used
const offered = [{ name: 'Alonzo Muñoz', role: 'main' }, { name: 'Luz Beldad', role: 'main' }, { name: 'Max Franco', role: 'cast' }, { name: 'Max Frank', role: 'cast' }]
const used = N.namesUsedIn(JSON.stringify({ name: 'Alonzo Munoz', profile: 'Her retainer, Max Franco, drives.' }), offered)
ok(used.map(u => u.name).join() === 'Alonzo Muñoz,Max Franco', `whole names only (${used.map(u => u.name)})`)
ok(N.usedOffered('Alonzo Muñoz', offered) && !N.usedOffered('Max Franco', offered), 'the character took one of their own options')

// --- the prompts
const block = N.namesBlock(offered)
ok(/REAL NAMES FOR THIS CHARACTER/.test(block) && /Luz Beldad/.test(block) && /REAL NAMES FOR EVERYONE ELSE/.test(block) && /Max Frank\b/.test(block), 'both lists in the block')
const sheet = PP.buildSheetRequest({ request: 'A Ventrue ancilla.', charType: 'vampire', ageClass: 'ancilla', context: 'CONTEXT', realNames: block })
ok(sheet.includes(block) && sheet.trim().endsWith('Return the JSON object only.'), 'the sheet request carries it before the last line')
ok(!PP.buildSheetRequest({ request: 'x', charType: 'vampire', context: 'C' }).includes('REAL NAMES'), 'nothing when off')
ok(PP.buildProfileRequest({ request: 'x', detail: 'major', sheetJson: '{}', context: 'C', realNames: 'NAMESLINE' }).includes('NAMESLINE'), 'the profile request carries the cast list')
ok(P.buildSpcRequest({ request: 'A bouncer.', context: 'C', realNames: 'NAMESLINE' }).includes('NAMESLINE') && !P.buildSpcRequest({ request: 'A bouncer.', context: 'C' }).includes('REAL NAMES'), 'the SPC request carries it only when on')

// --- the whole way, with stand-ins for Foundry and the bridge
const settings = new Map([['realNamesOn', true], ['realNamesToken', 'tok'], ['realNamesPort', 30778], ['realNamesMix', N.DEFAULT_MIX], ['realNamesStore', {}]])
globalThis.game = {
  actors: [{ name: 'Rosa Delacroix' }],
  settings: { get: (m, k) => settings.get(k), set: async (m, k, v) => { settings.set(k, JSON.parse(JSON.stringify(v))) } }
}
const calls = []
let down = false
let serial = 0
globalThis.fetch = async (url, init) => {
  if (down) throw new TypeError('Failed to fetch')
  const b = JSON.parse(init.body ?? '{}')
  calls.push(b)
  ok(init.headers.Authorization === 'Bearer tok' && url.startsWith('http://127.0.0.1:30778/'), 'the token and the port')
  const word = k => { let s = ''; do { s += 'abcdefghijklmnopqrstuvwxyz'[k % 26]; k = Math.floor(k / 26) } while (k); return s }
  const names = Array.from({ length: 10 * (b.presses ?? 1) }, () => `${b.button === 'female' ? 'Ann' : 'Bob'}${word(serial++)} ${b.page.split('-')[0]}son`)
  return { ok: true, status: 200, json: async () => ({ names, buttonLabel: b.button }) }
}
const got = await N.takeRealNames({ request: 'A casino host.', cast: 4 })
ok(/fallback mix/.test(got.note) && got.pool.length === 10, `ten names (${got.pool.length}, ${got.note})`)
ok(calls.length === 6 && calls.every(c => c.presses === 2), `each page and button visited once (${calls.length})`)
ok(new Set(got.pool.map(p => p.name)).size === 10, 'no name twice in one pool')
const mainName = got.pool.find(p => p.role === 'main').name
const castName = got.pool.find(p => p.role === 'cast').name
const u = await N.settleRealNames(got.pool, JSON.stringify({ name: mainName, cast: [{ name: castName }] }), mainName)
ok(u.length === 2, 'two used')
const st = settings.get('realNamesStore')
ok(st.used[N.normName(mainName)] && st.used[N.normName(castName)], 'recorded as given out')
ok(Object.values(st.stock).flat().length === 120 - 2, `the rest back in stock (${Object.values(st.stock).flat().length})`)
const again = await N.takeRealNames({ request: 'Another one.', cast: 4 })
ok(calls.length === 6 && !again.pool.some(p => p.name === mainName || p.name === castName), 'from stock, never a used name again')
await N.settleRealNames(again.pool, '{}')
down = true
const before = JSON.stringify(settings.get('realNamesStore'))
settings.set('realNamesStore', { stock: {}, used: settings.get('realNamesStore').used })
const offline = await N.takeRealNames({ request: 'x' })
ok(offline.pool.length === 0 && /Name Bridge is not running/.test(offline.note) && /named this character itself/.test(offline.note), 'bridge down: no names, a note, nothing thrown')
settings.set('realNamesStore', JSON.parse(before))
settings.set('realNamesOn', false)
ok((await N.takeRealNames({ request: 'x' })).pool.length === 0 && calls.length === 6, 'off: the bridge is never asked')

// --- 0.38.1: pages chosen per character from the whole Real Names section
ok(N.REAL_PAGES.length === 230 && N.REAL_PAGES.some(p => p.page === 'korean-names.php' && p.label === 'Korean') && N.REAL_PAGES.some(p => p.page === 'english-names.php' && p.label === 'English (American)'), 'the whole section')
const pm = N.pagesPrompt({ request: 'A Korean-American blackjack dealer at the Rio.', charType: 'vampire', city: 'Las Vegas', cast: 6 })
ok(/korean = Korean/.test(pm[1].content) && /ethnicity/.test(pm[0].content) && /Las Vegas/.test(pm[0].content) && /about 6/.test(pm[0].content), 'the page-picking prompt')
const ch = N.parseChoice('Sure: {"main":{"page":"korean","gender":"female","also":"english-names.php"},"people":[{"page":"korean","count":3},{"page":"klingon","count":2},{"page":"Hispanic","count":1}],"why":"heritage"}', { cast: 6 })
ok(ch && ch.main.join() === 'korean-names.php,english-names.php' && ch.gender === 'female', `main page, a second heritage, a full address (${ch?.main})`)
ok(ch.people.map(p => `${p.page}:${p.count}`).join() === 'korean-names.php:5,hispanic-names.php:1', `an unknown page dropped, a label accepted, the rest from the character's page (${ch.people.map(p => `${p.page}:${p.count}`)})`)
ok(N.parseChoice('{"main":{"page":"klingon"}}') === null && N.parseChoice('no json') === null, 'nothing usable: null (the fallback mix is used)')
const pl = N.planFromChoice(ch)
ok(pl.filter(p => p.role === 'main' && p.page === 'korean-names.php').length === 3 && pl.filter(p => p.role === 'main' && p.page === 'english-names.php').length === 1 && pl.every(p => p.role !== 'main' || p.button === 'female'), 'three of her gender from her page, one from the second heritage')
ok(N.planFromChoice({ main: ['italian-names.php'], gender: 'either', people: [] }).map(p => p.button).join() === 'female,female,male,male', 'gender not said: two of each')
ok(N.planFromChoice(ch, { main: false }).every(p => p.role === 'cast'), 'already named: only their people')

settings.set('realNamesOn', true)
settings.set('realNamesStore', { stock: {}, used: {} })
down = false
calls.length = 0
const asked = []
const picked = await N.takeRealNames({ request: 'A Korean-American blackjack dealer.', cast: 2, choose: async (m) => { asked.push(m); return '{"main":{"page":"korean","gender":"male"},"people":[{"page":"korean","count":1},{"page":"filipino","count":1}]}' } })
ok(asked.length === 1 && picked.pool.filter(p => p.role === 'main').every(p => p.page === 'korean-names.php' && p.button === 'male'), 'the character from the page the AI picked')
ok(picked.pool.some(p => p.role === 'cast' && p.page === 'filipino-names.php') && /Korean/.test(picked.note) && /Filipino/.test(picked.note), `their people too, and the note says where from (${picked.note})`)
await N.settleRealNames(picked.pool, '{}')
const fb = await N.takeRealNames({ request: 'A bouncer.', cast: 2, choose: async () => { throw new Error('AI down') } })
ok(fb.pool.some(p => p.page === 'english-names.php') && /fallback mix/.test(fb.note), 'the AI call fails: the fallback mix')
await N.settleRealNames(fb.pool, '{}')
// a page with one list for everyone: the gendered press fails, the plain one is used
const realFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  const b = JSON.parse(init.body ?? '{}')
  if (b.page === 'viking-names.php' && b.button !== 'any') return { ok: false, status: 502, json: async () => ({ error: 'No female names button on this page' }) }
  return realFetch(url, init)
}
const vk = await N.takeRealNames({ request: 'A Norse ancient.', cast: 0, choose: async () => '{"main":{"page":"viking","gender":"female"},"people":[]}' })
ok(vk.pool.length === 3 && vk.pool.every(p => p.page === 'viking-names.php' && p.button === 'any'), `a one-list page still gives names (${vk.pool.length}, ${vk.note})`)
globalThis.fetch = realFetch

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
