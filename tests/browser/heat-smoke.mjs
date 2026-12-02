// Heat 0.1.0 browser smoke test: Playwright + Foundry stand-ins (not Foundry).
//   node tests/browser/heat-smoke.mjs [outDir]      (FA_DIR=<fontawesome-free dir> for icons)
// Loads the real module on a lead-GM page and a player page that share one fake world, fires wire
// events, checks the state, and screenshots the HUD and the phone app.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)('playwright')
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'heat-smoke'))
fs.mkdirSync(OUT, { recursive: true })
const FA_DIR = process.env.FA_DIR

let fails = 0
const ok = (cond, what) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) fails++ }

const lang = JSON.parse(fs.readFileSync(path.join(ROOT, 'vtm-chronicle-heat/lang/en.json'), 'utf8'))

const page = (role) => `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/vtm-chronicle-core/styles/chronicle-ui.css">
${FA_DIR ? '<link rel="stylesheet" href="/fa/css/all.min.css">' : ''}
<style>
  body { margin:0; width:100vw; height:100vh; background: radial-gradient(circle at 30% 40%, #2a2230, #0b0a0d); font-family: Inter, sans-serif; }
  #sidebar { position: fixed; right: 0; top: 0; bottom: 0; width: 300px; background: #1b1a1f; border-left: 1px solid #333; }
  #phone { position: fixed; left: 40px; top: 40px; width: 360px; height: 740px; border-radius: 44px; overflow: auto; border: 10px solid #111; background: #000; }
</style></head>
<body class="vtmc-ui"><div id="sidebar"></div><div id="phone"></div>
<script>
const ROLE = '${role}'
const LANG = ${JSON.stringify(lang)}
window.LOG = []
const hooks = {}
window.Hooks = {
  on: (n, f) => ((hooks[n] ??= []).push(f)),
  once: (n, f) => ((hooks[n] ??= []).push(f)),
  callAll: (n, ...a) => (hooks[n] ?? []).forEach(f => f(...a)),
  call: (n, ...a) => (hooks[n] ?? []).forEach(f => f(...a))
}
const coll = (arr) => { arr.get = (id) => arr.find(d => d.id === id); return arr }
const gm = { id: 'gm1', name: 'Mutt', isGM: true, active: true }
const player = { id: 'p1', name: 'Sushi', isGM: false, active: true }
const me = ROLE === 'gm' ? gm : player
const actors = coll([
  { id: 'a1', name: 'Mara Vance', type: 'vampire', img: 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22/>', hasPlayerOwner: true, owner: 'p1' },
  { id: 'a2', name: 'Dez Okafor', type: 'vampire', img: 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22/>', hasPlayerOwner: true, owner: 'p2' },
  { id: 'a3', name: 'Lucky Ray', type: 'ghoul', img: 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22/>', hasPlayerOwner: true, owner: 'p3' },
  { id: 'n1', name: 'Sheriff', type: 'spc', img: '', hasPlayerOwner: false },
  { id: 'c1', name: 'The Crew', type: 'group', img: '', hasPlayerOwner: true }
])
for (const a of actors) a.testUserPermission = (u) => u.isGM || a.owner === u.id
player.character = actors.get('a1')
const users = coll([gm, player])
users.activeGM = gm
const regs = new Map()
const values = new Map()
window.SOCKET_OUT = []
window.ui = { notifications: { info: m => LOG.push(['info', m]), warn: m => LOG.push(['warn', m]), error: m => LOG.push(['error', m]) } }
const fmt = (s, d) => s.replace(/\\{(\\w+)\\}/g, (_, k) => d[k] ?? '')
const look = (key) => key.split('.').reduce((o, k) => o?.[k], LANG) ?? key
window.foundry = { utils: { randomID: () => Math.random().toString(36).slice(2, 12) } }
const wireListeners = []
window.WIRE_OUT = []
const wire = {
  on: (t, fn) => wireListeners.push([t, fn]),
  emit: (type, data) => { const e = { type, ...data, id: Math.random() }; WIRE_OUT.push(e); for (const [t, fn] of wireListeners) if (t === '*' || t === type) fn(e); return e }
}
window.PUSHED = []
window.ACTIVITY = {}
let feedHeat = 1
const phone = {
  apps: new Map(),
  registerApp (a) { this.apps.set(a.id, a) },
  refreshHomeScreens () {},
  setActivity (id, d) { ACTIVITY[id] = d },
  clearActivity (id) { delete ACTIVITY[id] },
  pushNotification (n) { PUSHED.push(n) }
}
window.PHONE = phone
window.game = {
  user: me,
  users,
  actors,
  i18n: { localize: (k) => look(k), format: (k, d) => fmt(look(k), d) },
  settings: {
    register: (m, k, d) => regs.set(m + '.' + k, d),
    get: (m, k) => { const key = m + '.' + k; return values.has(key) ? structuredClone(values.get(key)) : structuredClone(regs.get(key)?.default) },
    set: async (m, k, v) => { const key = m + '.' + k; values.set(key, structuredClone(v)); window.onWorldSet?.(key, v); regs.get(key)?.onChange?.(v); return v }
  },
  socket: { on: (c, fn) => { window.SOCKET_IN = fn }, emit: (c, msg) => SOCKET_OUT.push(msg) },
  modules: new Map([
    ['vtm-chronicle-heat', { active: true }],
    ['vtm-chronicle-core', { active: true, api: { wire, ui: { sound: (n) => LOG.push(['sound', n]) }, registerModule: () => {} } }],
    ['vtm-chronicle-phone', { active: true, api: phone }],
    ['vtm-chronicle-phone-feed', { active: true, api: { getHeat: () => ({ level: feedHeat }), setHeat: async (p) => { feedHeat = p.level; LOG.push(['feedHeat', p.level]) } } }]
  ])
}
window.feedHeatNow = () => feedHeat
window.REGS = regs
window.VALUES = values
</script>
<script type="module">
await import('/vtm-chronicle-heat/scripts/heat.js')
Hooks.callAll('init')
Hooks.callAll('vtm-chronicle-phone.ready', window.PHONE)
Hooks.callAll('ready')
window.READY = true
</script></body></html>`

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0])
  if (url === '/gm.html' || url === '/player.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(url.slice(1, -5))) }
  let file = url.startsWith('/fa/') && FA_DIR ? path.join(FA_DIR, url.slice(4)) : path.join(ROOT, url.replace(/^\/modules\//, '/'))
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end() }
  const type = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.ttf': 'font/ttf' }[path.extname(file)] ?? 'application/octet-stream'
  res.writeHead(200, { 'content-type': type })
  fs.createReadStream(file).pipe(res)
})
await new Promise(r => server.listen(0, r))
const base = `http://127.0.0.1:${server.address().port}`

const browser = await chromium.launch()
const errors = []
const open = async (role) => {
  const p = await browser.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2 })
  p.on('pageerror', e => errors.push(`${role}: ${e.message}`))
  p.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(`${role}: ${m.text()}`) })
  await p.goto(`${base}/${role}.html`)
  await p.waitForFunction(() => window.READY)
  return p
}
const gmPage = await open('gm')
const plPage = await open('player')
// The player page mirrors every world setting the GM page writes, like Foundry would.
await gmPage.exposeFunction('mirror', async (key, v) => {
  await plPage.evaluate(([key, v]) => { const [m, ...k] = key.split('.'); return game.settings.set(m, k.join('.'), v) }, [key, v])
})
await gmPage.evaluate(() => { window.onWorldSet = (key, v) => window.mirror(key, v) })
const settle = (ms = 150) => new Promise(r => setTimeout(r, ms))
const stateOf = (p) => p.evaluate(() => game.settings.get('vtm-chronicle-heat', 'state'))

// Settings registered
const keys = await gmPage.evaluate(() => [...REGS.keys()])
ok(['state', 'layLowMinutes', 'dawnCools', 'fromSeen', 'cityLink', 'hud', 'gmHud'].every(k => keys.includes(`vtm-chronicle-heat.${k}`)), 'settings registered')
ok(await gmPage.evaluate(() => PHONE.apps.has('vtm-chronicle-heat')), 'phone app registered')

// Wire: seen in public +2 for a player character, nothing for an SPC or a coterie
await gmPage.evaluate(() => game.modules.get('vtm-chronicle-core').api.wire.emit('links.seen', { title: 'GM-only: Mara frenzied, check-in at the Fremont', actorId: 'a1', data: { place: 'the Fremont' } }))
await gmPage.evaluate(() => game.modules.get('vtm-chronicle-core').api.wire.emit('links.seen', { title: 'x', actorId: 'n1' }))
await settle()
let st = await stateOf(gmPage)
ok(st.actors.a1?.level === 2 && st.actors.a1.log[0].why === 'Seen losing it at the Fremont', 'seen raises Mara by 2, in player words')
ok(!st.actors.n1, 'SPCs get no Heat')
ok((await gmPage.evaluate(() => WIRE_OUT.filter(e => e.type === 'heat.up').length)) === 1, 'heat.up on the wire')

// Job failed: crew of two, heat from the job
await gmPage.evaluate(() => game.modules.get('vtm-chronicle-core').api.wire.emit('job.failed', { title: 'The Fremont pickup went loud', actorId: 'a1', data: { actorIds: ['a1', 'a2'], heat: 2 } }))
await settle()
st = await stateOf(gmPage)
ok(st.actors.a1.level === 4 && st.actors.a2.level === 2, 'job raises both crew by 2')
ok((await gmPage.evaluate(() => feedHeatNow())) === 2, 'Mara reaching Hunted heats the city by 1')

// Another GM's event reaches the lead GM over the socket
await gmPage.evaluate(() => window.SOCKET_IN({ op: 'wire', userId: 'gm1', event: { type: 'feed.exposure', actorId: 'a2', title: 'x', data: {} } }))
await settle()
st = await stateOf(gmPage)
ok(st.actors.a2.level === 3 && st.actors.a2.log[0].why === 'Someone posted about you', 'relayed GM wire event raises Heat')
await gmPage.evaluate(() => window.SOCKET_IN({ op: 'wire', userId: 'p1', event: { type: 'feed.exposure', actorId: 'a2', title: 'x', data: {} } }))
await settle()
ok((await stateOf(gmPage)).actors.a2.level === 3, 'players cannot relay wire events')

// Setting off stops a source
await gmPage.evaluate(() => game.settings.set('vtm-chronicle-heat', 'fromSpree', false))
await gmPage.evaluate(() => game.modules.get('vtm-chronicle-core').api.wire.emit('links.spree', { title: 'spree', actorId: 'a2' }))
await settle()
ok((await stateOf(gmPage)).actors.a2.level === 3, 'spree off: no Heat')

// Player page saw the rise: notification, island, HUD shown and flashing
await settle(200)
const pl = await plPage.evaluate(() => ({ pushed: PUSHED.map(p => p.title), act: ACTIVITY['vtm-chronicle-heat'], hud: document.querySelector('#vtm-heat-hud')?.className, lit: document.querySelectorAll('#vtm-heat-hud .vh-fang.is-lit').length }))
ok(pl.pushed.includes('Heat: Hunted'), 'player got a phone notification')
ok(!pl.act, 'Heat stays out of the island (call timers live there)')
ok(pl.hud?.includes('is-shown') && pl.hud.includes('is-rising') && pl.lit === 4, 'player HUD shows 4 fangs, flashing')
await plPage.waitForTimeout(3450)
await plPage.screenshot({ path: path.join(OUT, 'hud-player-rising.png'), clip: { x: 760, y: 0, width: 400, height: 150 } })

// Player app
await plPage.evaluate(() => PHONE.apps.get('vtm-chronicle-heat').render(document.querySelector('#phone'), { user: game.user, actor: game.user.character, isNpcPhone: false, params: {} }))
ok(await plPage.evaluate(() => document.querySelector('#phone .vh-tier')?.textContent === 'Hunted'), 'player app shows the tier')
ok(await plPage.evaluate(() => PHONE.apps.get('vtm-chronicle-heat').badge(game.user, null)) === 4, 'badge shows the fangs')
await plPage.screenshot({ path: path.join(OUT, 'app-player.png'), clip: { x: 30, y: 30, width: 380, height: 760 } })

// Player lays low: relayed to the GM, who checks ownership
await plPage.click('[data-action="lay-low"]')
let out = await plPage.evaluate(() => SOCKET_OUT.splice(0))
ok(out.length === 1 && out[0].op === 'layLow' && out[0].userId === 'p1', 'lay low goes over the socket')
await gmPage.evaluate((msg) => window.SOCKET_IN(msg), out[0])
await settle()
st = await stateOf(gmPage)
ok(!!st.actors.a1.layLow, 'GM started laying low')
await gmPage.evaluate(() => window.SOCKET_IN({ op: 'layLow', actorId: 'a2', on: true, userId: 'p1' }))
await settle()
ok(!(await stateOf(gmPage)).actors.a2.layLow, "a player can't lay someone else's character low")
await gmPage.evaluate(() => window.SOCKET_IN({ op: 'change', actorId: 'a1', delta: -3, userId: 'p1', set: null }))
await settle()
ok((await stateOf(gmPage)).actors.a1.level === 4, "a player can't lower Heat")
await settle(200)
ok(await plPage.evaluate(() => document.querySelector('#vtm-heat-hud').classList.contains('is-low')), 'HUD breathes while laying low')
ok(await plPage.evaluate(() => !!document.querySelector('#phone .vh-lowcard.is-on')), 'app shows laying low')
await plPage.screenshot({ path: path.join(OUT, 'app-player-laying-low.png'), clip: { x: 30, y: 30, width: 380, height: 760 } })

// Fake the clock: 21 minutes later the tick drains one fang
await gmPage.evaluate(() => {
  const s = game.settings.get('vtm-chronicle-heat', 'state')
  s.actors.a1.layLow.lastDrop -= 21 * 60000
  s.actors.a1.layLow.since -= 21 * 60000
  return game.settings.set('vtm-chronicle-heat', 'state', s)
})
// The tick runs every 30 s; wait for it.
await gmPage.waitForTimeout(31000)
st = await stateOf(gmPage)
ok(st.actors.a1.level === 3 && !!st.actors.a1.layLow, 'laying low drained one fang and keeps going')

// Raising again ends laying low
await gmPage.evaluate(() => game.modules.get('vtm-chronicle-heat').api.raise('a1', 1, 'Seen on a doorbell camera'))
await settle()
st = await stateOf(gmPage)
ok(st.actors.a1.level === 4 && st.actors.a1.layLow === null, 'new Heat ends laying low')

// Dawn cools everyone by 1
await gmPage.evaluate(() => game.modules.get('vtm-chronicle-core').api.wire.emit('night.dawn', { title: 'Night ends' }))
await settle()
st = await stateOf(gmPage)
ok(st.actors.a1.level === 3 && st.actors.a2.level === 2, 'dawn cools by 1')

// GM board: HUD + phone
await gmPage.evaluate(() => game.modules.get('vtm-chronicle-heat').api.raise('a3', 5, 'Shot up a casino cage'))
await settle(250)
ok(await gmPage.evaluate(() => document.querySelectorAll('#vtm-heat-hud .vh-board-row').length) === 3, 'GM HUD board lists the three with Heat')
await gmPage.screenshot({ path: path.join(OUT, 'hud-gm-board.png'), clip: { x: 860, y: 0, width: 300, height: 170 } })
ok(await gmPage.evaluate(() => [...document.querySelectorAll('#vtm-heat-hud img')].every(i => i.complete && i.naturalWidth > 0)), 'fang pictures load')
await gmPage.evaluate(() => PHONE.apps.get('vtm-chronicle-heat').render(document.querySelector('#phone'), { user: game.user, actor: null, isNpcPhone: false, params: {} }))
ok(await gmPage.evaluate(() => document.querySelectorAll('#phone .vh-row').length) === 3, 'GM app lists player characters only')
await gmPage.screenshot({ path: path.join(OUT, 'app-gm-board.png'), clip: { x: 30, y: 30, width: 380, height: 760 } })
await gmPage.click('#phone .vh-row[data-actor-id="a2"] button[data-action="up"]')
await settle()
ok((await stateOf(gmPage)).actors.a2.level === 3, 'GM + button raises')
await gmPage.click('#phone .vh-row[data-actor-id="a1"] .vh-row-text')
await gmPage.fill('#phone .vh-why', 'Paid off the night manager')
await gmPage.click('#phone [data-action="down"]')
await settle()
st = await stateOf(gmPage)
ok(st.actors.a1.level === 2 && st.actors.a1.log[0].why === 'Paid off the night manager', 'GM lower with a reason')
await gmPage.screenshot({ path: path.join(OUT, 'app-gm-detail.png'), clip: { x: 30, y: 30, width: 380, height: 760 } })

ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
await browser.close()
server.close()
console.log(`${fails ? 'FAILED' : 'passed'}; screenshots in ${OUT}`)
if (fails) process.exit(1)
