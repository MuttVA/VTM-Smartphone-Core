// Phone 0.33 moving the phone (move.js): top strip, rim, Alt-drag, remembered spots, double-click
// reset, the button docking the phone again, secondary frames. Browser smoke test with Foundry
// stand-ins (phone-shell.html). Not a Foundry test. Run from the repo root:
//   node tests/browser/phone-move-smoke.mjs     (Playwright + handlebars, as phone-wide-smoke.mjs)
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


const browser = await chromium.launch()
const errors = []
let passed = 0
const ok = (cond, msg) => { assert.ok(cond, msg); passed++ }
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); passed++ }
const settle = (page, ms = 400) => page.waitForTimeout(ms)
const F = '#vtm-phone-frame:not(.vtm-phone-frame-secondary)'
const rect = (p, sel = F) => p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } }, sel)
const drag = async (p, x, y, dx, dy, { alt = false } = {}) => {
  await p.mouse.move(x, y)
  if (alt) await p.keyboard.down('Alt')
  await p.mouse.down()
  for (let i = 1; i <= 6; i++) await p.mouse.move(x + dx * i / 6, y + dy * i / 6)
  await p.mouse.up()
  if (alt) await p.keyboard.up('Alt')
  await settle(p, 200)
}
const setting = (p, k) => p.evaluate((k) => SETTINGS[`vtm-chronicle-phone.${k}`] ?? null, k)

async function boot (as = '') {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?apps=vtm-chronicle-phone-notes&as=${as}`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  return page
}

try {
  const p = await boot()
  await p.evaluate(async () => { await PHONE.open() })
  await settle(p)

  // Lock screen: the top strip moves the phone and does not unlock it.
  let r = await rect(p)
  await drag(p, r.l + r.w / 2, r.t + 10, 200, 40)
  let r2 = await rect(p)
  eq([r2.l - r.l, r2.t - r.t], [200, 40], 'lock screen: dragging the top strip moves the phone')
  eq(await p.evaluate(() => PHONE.mainView.mode), 'lock', 'lock screen: still locked after the drag')
  ok((await setting(p, 'uprightPosition'))?.cx > 0, 'upright spot remembered')

  // Home: hovering the strip shows the grab cursor and the grip line.
  await p.evaluate(async () => { await PHONE.mainView.unlockAndShow() })
  await settle(p)
  r = await rect(p)
  await p.mouse.move(r.l + r.w / 2, r.t + 12)
  await p.mouse.move(r.l + r.w / 2 + 2, r.t + 12)
  ok(await p.evaluate((f) => document.querySelector(f).classList.contains('vtm-can-grab'), F), 'hover on the top strip: phone can be grabbed')
  eq(await p.evaluate((f) => getComputedStyle(document.querySelector(`${f} > .vtm-phone-grip`)).opacity, F), '1', 'hover on the top strip: grip line shows')
  await p.mouse.move(r.l + r.w / 2, r.t + r.h / 2)
  await p.mouse.move(r.l + r.w / 2 + 2, r.t + r.h / 2)
  ok(!(await p.evaluate((f) => document.querySelector(f).classList.contains('vtm-can-grab'), F)), 'hover in the middle: no grab')

  // The rim moves it.
  await drag(p, r.l + 2, r.t + 300, -150, -60)
  r2 = await rect(p)
  eq([r2.l - r.l, r2.t - r.t], [-150, -60], 'rim drag moves the phone')

  // Close and reopen: same place.
  await p.evaluate(() => PHONE.close())
  await p.evaluate(async () => { await PHONE.open() })
  await settle(p)
  eq(await rect(p), r2, 'reopened where it was dropped')

  // In an app: the strip moves it, the back button still works, a drag never clicks.
  await p.evaluate(async () => { await PHONE.mainView.unlockAndShow(); await PHONE.mainView.openApp('vtm-chronicle-phone-notes', null, { animate: false }) })
  await settle(p, 600)
  r = await rect(p)
  await drag(p, r.l + r.w / 2, r.t + 8, 100, 0)
  r2 = await rect(p)
  eq(r2.l - r.l, 100, 'in an app: the top strip moves the phone')
  eq(await p.evaluate(() => PHONE.mainView.mode), 'app', 'in an app: still in the app')
  // Alt + drag from the compose button: moves the phone and does not make a note.
  const before = await p.evaluate(() => game.user.getFlag('vtm-chronicle-phone-notes', 'notes')?.length ?? 0)
  const pen = await p.evaluate((f) => { const b = document.querySelector(`${f} [data-act="new"]`).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } }, F)
  r = await rect(p)
  await drag(p, pen.x, pen.y, -80, -30, { alt: true })
  r2 = await rect(p)
  eq([r2.l - r.l, r2.t - r.t], [-80, -30], 'Alt + drag from anywhere moves the phone')
  eq(await p.evaluate(() => game.user.getFlag('vtm-chronicle-phone-notes', 'notes')?.length ?? 0), before, 'the Alt-drag did not press the button under it')
  eq(await p.evaluate((f) => document.querySelector(f).dataset.view ?? document.querySelector(`${f} .vn`)?.dataset.view, F), 'list', 'still on the notes list')
  // A plain click on the same button still works.
  await p.click(`${F} [data-act="new"]`)
  await settle(p)
  ok(await p.locator(`${F} .vn-view-edit`).count() === 1, 'a plain click on a button still works')

  // Sideways keeps its own spot.
  const upSpot = await setting(p, 'uprightPosition')
  await p.evaluate(() => PHONE.mainView.setOrientation(true, { animate: false }))
  await settle(p)
  r = await rect(p)
  await drag(p, r.l + r.w / 2, r.t + 10, -120, -100)
  r2 = await rect(p)
  eq([r2.l - r.l, r2.t - r.t], [-120, -100], 'sideways: the top strip moves the phone')
  ok((await setting(p, 'widePosition'))?.cx > 0, 'sideways spot remembered')
  eq(await setting(p, 'uprightPosition'), upSpot, 'sideways move leaves the upright spot alone')
  await p.evaluate(() => PHONE.mainView.setOrientation(false, { animate: false }))
  await settle(p)
  const up = await rect(p)
  ok(Math.abs(up.l + up.w / 2 - upSpot.cx * 1400) < 2, 'upright again: back at the upright spot')

  // Double-click the strip: back beside the phone button.
  await p.mouse.dblclick(up.l + up.w / 2, up.t + 8)
  await settle(p)
  eq(await setting(p, 'uprightPosition'), null, 'double-click forgets the upright spot')
  const tb = await rect(p, '#vtm-phone-toggle')
  const home = await rect(p)
  ok(home.t + home.h <= tb.t && Math.abs((home.l + home.w / 2) - (tb.l + tb.w / 2)) < 140, 'double-click puts the phone back above its button')

  // Move it away, then drag the button: the phone docks to the button again.
  await drag(p, home.l + home.w / 2, home.t + 8, 500, 0)
  ok((await setting(p, 'uprightPosition')) !== null, 'moved away again')
  await drag(p, tb.l + tb.w / 2, tb.t + tb.h / 2, 60, 0)
  eq(await setting(p, 'uprightPosition'), null, 'dragging the phone button docks the phone to it again')
  await p.close()

  // GM: a View Player Phone frame moves by its rim and strip too.
  const g = await boot('gm')
  await g.evaluate(async () => { const v = PHONE._openSecondaryFrame('test', { viewingUserId: 'U1', label: 'Gumi' }); await v.goHome() })
  await settle(g)
  const S = '#vtm-phone-frame.vtm-phone-frame-secondary'
  r = await rect(g, S)
  await drag(g, r.l + r.w / 2, r.t + 10, 220, 30)
  r2 = await rect(g, S)
  eq([r2.l - r.l, r2.t - r.t], [220, 30], 'secondary frame moves by its top strip')
  await drag(g, r2.l + r2.w - 2, r2.t + 300, -40, 0)
  const r3 = await rect(g, S)
  eq(r3.l - r2.l, -40, 'secondary frame moves by its rim')
  await g.close()

  eq(errors, [], 'no page errors')
  console.log(`phone-move-smoke: ${passed} checks passed`)
} catch (err) {
  console.error(err)
  console.error('page errors:', errors)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
