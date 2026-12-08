// Phase 6 sideways layouts (Dead Drop 0.2.1, Holdings shown as "Airbnb" 0.4.2) on the
// Phone 0.32 wide mode: browser smoke test with Foundry stand-ins (phone-shell.html). Not a Foundry
// test. Run from the repo root:  node tests/browser/jobs-holdings-wide-smoke.mjs   (SHOTS=<dir> saves screenshots)
// Same needs as phone-wide-smoke.mjs (Playwright + handlebars).
import { createRequire } from 'node:module'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const paths = [ROOT, process.cwd(), ...(process.env.NODE_PATH ?? '').split(':').filter(Boolean)]
const HB = process.env.HANDLEBARS || require.resolve('handlebars/dist/handlebars.min.js', { paths })
let FA = process.env.FA_DIR || ''
if (!FA) { try { FA = path.dirname(require.resolve('@fortawesome/fontawesome-free/package.json', { paths })) } catch {} }
const SHOTS = process.env.SHOTS || ''
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.hbs': 'text/plain', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' }

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (rel === '/__handlebars.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return fs.createReadStream(HB).pipe(res) }
  let base = ROOT
  if (rel.startsWith('/__fa/')) { if (!FA) { res.writeHead(404); return res.end() } base = FA; rel = rel.slice(5) }
  rel = rel.replace(/^\/modules\//, '/')
  const p = path.join(base, rel)
  if (!p.startsWith(base) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] ?? 'application/octet-stream' })
  fs.createReadStream(p).pipe(res)
}).listen(0)
const PORT = server.address().port


const APPS = ['vtm-chronicle-phone-jobs', 'vtm-chronicle-phone-holdings']
const browser = await chromium.launch()
const errors = []
let passed = 0
const ok = (cond, msg) => { assert.ok(cond, msg); passed++ }
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); passed++ }
const settle = (page, ms = 500) => page.waitForTimeout(ms)
const shot = async (page, name) => { if (SHOTS) await page.locator('#vtm-phone-frame').screenshot({ path: `${SHOTS}/${name}.png` }) }
const F = '#vtm-phone-frame'
// The hotkey keeps focus where it is, like a real player pressing it mid-typing.
const rotate = async (p) => { await p.evaluate(() => game.keybindings._defs['vtm-chronicle-phone.rotate'].onDown()); await settle(p, 700) }
const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) } }, sel)
const noSideScroll = (p) => p.evaluate((f) => { const s = document.querySelector(`${f} .vtm-phone-screen`); return s.scrollWidth <= s.clientWidth + 1 }, F)
const isWide = (p) => p.evaluate((f) => document.querySelector(f).dataset.orient === 'wide', F)

const AS = process.env.AS || ''
const SEED = () => {
  const now = Date.now()
  SETTINGS['vtm-chronicle-phone-jobs.jobs'] = [
    { id: 'j1', type: 'pickup', status: 'offered', title: 'A bag from the Golden Nugget', giverName: 'Sal Ricci', pitch: 'There is a gym bag in locker 214. Bring it to the Peppermill before 3. Do not open it.', place: { name: 'Golden Nugget', area: 'Fremont' }, risk: 2, pay: { cash: 2500, boon: 'Trivial' }, offeredTo: ['me'], offeredAt: now, deadline: 'Before 3 AM', steps: [{ text: 'Get the key from the cage' }, { text: 'Locker 214' }, { text: 'Peppermill booth 9' }] },
    { id: 'j2', type: 'custom', status: 'active', title: 'Lean on a pit boss', giverName: 'Celeste', pitch: 'He owes the Prince. Remind him.', risk: 3, pay: { cash: 5000 }, crew: ['me'], acceptedAt: now, steps: [{ text: 'Find him at the Flamingo', done: true }, { text: 'Make it clear' }] },
    { id: 'j3', type: 'pickup', status: 'offered', open: true, title: 'Courier run to Henderson', giverName: 'Nobody', pitch: 'Box in, box out.', risk: 1, pay: { cash: 800 }, offeredAt: now },
    { id: 'j4', type: 'custom', status: 'done', title: 'Photograph the councilman', giverName: 'Sal Ricci', risk: 2, pay: { cash: 1200 }, crew: ['me'], grade: 'clean', resolvedAt: now - 86400000, paid: { cash: 1200 } }
  ]
  SETTINGS['vtm-chronicle-phone-holdings.state'] = { props: [
    { id: 'p1', name: 'Bungalow off Fremont', type: 'haven', area: 'Huntridge', ownerId: 'me', how: 'rented', tenure: 'rent', rent: 1400, haven: 2, nights: 4, at: now - 4 * 86400000 },
    { id: 'p2', name: 'The Velvet Room', type: 'club', area: 'Arts District', ownerId: 'me', how: 'bought', tenure: 'own', take: 900, nights: 6, earned: 5400, at: now - 6 * 86400000 }
  ] }
}


const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())

try {
  const p = page
  await p.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?apps=${APPS.join(',')}${AS ? `&as=${AS}` : ''}`)
  await p.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  await p.evaluate(SEED)
  await p.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow() })
  const open = async (id) => { await p.evaluate(async (id) => { await PHONE.mainView.openApp(id, null, { animate: false }) }, id); await settle(p, 700) }
  if (process.env.PREVIEW) {
    for (const id of APPS) {
      const name = id.replace('vtm-chronicle-phone-', '')
      await open(id); await shot(p, `${name}-${AS || 'player'}-up`)
      await rotate(p); await shot(p, `${name}-${AS || 'player'}-wide`)
      await rotate(p)
    }
    console.log('preview saved', errors)
  } else {
  const turnCheck = async (name, root, sideBySide) => {
    ok(!(await isWide(p)), `${name}: starts upright`)
    const before = await box(p, `${F} ${root}`)
    await p.evaluate(({ f, root }) => { window.__root = document.querySelector(`${f} ${root}`) }, { f: F, root })
    await rotate(p)
    ok(await isWide(p), `${name}: turned sideways`)
    eq(await p.evaluate((f) => document.querySelector(f).dataset.appWide, F), '1', `${name}: has its own wide layout`)
    ok(await p.evaluate(({ f, root }) => document.querySelector(`${f} ${root}`) === window.__root, { f: F, root }), `${name}: turning does not re-render`)
    ok(await noSideScroll(p), `${name}: no sideways scroll when wide`)
    const [a, b] = await Promise.all(sideBySide.map(x => box(p, `${F} ${x}`)))
    ok(a && b && a.r <= b.l + 2 && a.w > 40 && b.w > 40, `${name}: ${sideBySide[0]} sits left of ${sideBySide[1]} (${a?.r} <= ${b?.l})`)
    await shot(p, `${name.replace(/\W+/g, '-')}-wide`)
    await rotate(p)
    ok(!(await isWide(p)), `${name}: back upright`)
    eq(await box(p, `${F} ${root}`), before, `${name}: upright layout unchanged after the round trip`)
  }
  const click = async (sel) => { await p.evaluate((s) => document.querySelector(s).click(), `${F} ${sel}`); await settle(p, 600) }

  if (AS === 'gm') {
    await open(APPS[0])
    await turnCheck('Dead Drop dispatch', '.hj', ['.hj-card:nth-of-type(1)', '.hj-card:nth-of-type(2)'])
    await click('.hj-card')
    await turnCheck('Dead Drop job (ST)', '.hj', ['.hj-col-a', '.hj-col-b'])
    await open(APPS[1])
    await turnCheck('Airbnb places (ST)', '.hx', ['.hx-pc:nth-of-type(1)', '.hx-pc:nth-of-type(2)'])
  } else {
    await open(APPS[0])
    await turnCheck('Dead Drop offers', '.hj', ['.hj-tabs', '.hj-body'])
    await rotate(p)
    { const t = await box(p, `${F} .hj-tabs`); ok(t.h > t.w, 'Dead Drop: tabs are a tall rail') }
    await rotate(p)
    await click('.hj-card')
    await turnCheck('Dead Drop job', '.hj', ['.hj-col-a', '.hj-col-b'])
    // upright, the two columns don't change the order or spacing (display: contents)
    ok(await p.evaluate((f) => getComputedStyle(document.querySelector(`${f} .hj-col-a`)).display === 'contents', F), 'Dead Drop job: columns are invisible upright')
    await open(APPS[1])
    await turnCheck('Airbnb my places', '.hx', ['.hx-tabs', '.hx-body'])
    await rotate(p)
    { const a = await box(p, `${F} .hx-rh`), b = await box(p, `${F} .hx-rows`); ok(a && b && a.r <= b.l + 2, 'Airbnb: empire chart beside the places') }
    await rotate(p)
    await click('.hx-tab[data-tab="browse"]')
    await turnCheck('Airbnb explore', '.hx', ['.hx-air-card:nth-of-type(1)', '.hx-air-card:nth-of-type(2)'])
    await click('.hx-air-card .hx-air-text')
    await turnCheck('Airbnb listing', '.hx', ['.hx-air-detail > :first-child', '.hx-air-detail > .hx-sheet'])
  }
  const real = errors.filter(e => !/AbortError/.test(e))
  eq(real, [], 'no page errors')
  console.log(`jobs-holdings-wide-smoke${AS ? ` (${AS})` : ''}: ${passed} checks passed`)
  }
} catch (err) {
  console.error(err)
  console.error('page errors:', errors)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
