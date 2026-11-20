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

// --- the stock
let store = N.normalizeStore({})
const taken = n => n === 'rosa delacroix'
;({ store } = N.addToStock(store, 'english-names.php|female', ['Henry Hayes', 'Rosa Delacroix', 'Henry Hayes', 'Cher', 'Reagan Nolan'], taken))
ok(store.stock['english-names.php|female'].join() === 'Henry Hayes,Reagan Nolan', 'skips a name someone has, a duplicate and a single name')
const t = N.takeOne(store, 'english-names.php|female')
ok(t.name === 'Henry Hayes' && t.store.stock['english-names.php|female'].join() === 'Reagan Nolan', 'takes the oldest')
N.putBack(t.store, { name: 'Henry Hayes', page: 'english-names.php', button: 'female' })
N.putBack(t.store, { name: 'Henry Hayes', page: 'english-names.php', button: 'female' })
ok(t.store.stock['english-names.php|female'].join() === 'Henry Hayes,Reagan Nolan', 'put back once, at the front')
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
ok(got.note === '' && got.pool.length === 10, `ten names (${got.pool.length}, ${got.note})`)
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

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
