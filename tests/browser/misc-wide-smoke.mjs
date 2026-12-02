// Phase 5 sideways layouts (Weather 0.5, Calendar 0.5, Notes 0.8, Bank 0.1.7, Bleedr 0.3) on the
// Phone 0.32 wide mode: browser smoke test with Foundry stand-ins (phone-shell.html). Not a Foundry
// test. Run from the repo root:  node tests/browser/misc-wide-smoke.mjs   (SHOTS=<dir> saves screenshots)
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


const APPS = ['weather', 'calendar', 'notes', 'bank', 'dating'].map(a => `vtm-chronicle-phone-${a}`)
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

const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())

try {
  const p = page
  await p.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?apps=${APPS.join(',')}`)
  await p.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  await p.evaluate(() => {
    SETTINGS['vtm-chronicle-phone-dating.roster'] = [
      { id: 'p1', name: 'Marisol', age: 29, job: 'Bartender', area: 'Arts District', bio: 'Night owl.', prompts: [{ q: 'My ideal night', a: 'Neon and rain.' }], distance: 2 },
      { id: 'p2', name: 'Dex', age: 34, job: 'Pit boss', area: 'Fremont', bio: 'Off at 3am.', distance: 4 }
    ]
  })
  await p.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow() })
  const open = async (id) => { await p.evaluate(async (id) => { await PHONE.mainView.openApp(id, null, { animate: false }) }, id); await settle(p, 700) }
  // Each app: same node across the turn (no re-render), its own wide layout, no sideways scroll,
  // and the upright layout comes back exactly.
  const turnCheck = async (id, root, sideBySide) => {
    const name = id.replace('vtm-chronicle-phone-', '')
    await open(id)
    ok(!(await isWide(p)), `${name}: starts upright`)
    const before = await box(p, `${F} ${root}`)
    await p.evaluate(({ f, root }) => { window.__root = document.querySelector(`${f} ${root}`) }, { f: F, root })
    await rotate(p)
    ok(await isWide(p), `${name}: turned sideways`)
    eq(await p.evaluate((f) => document.querySelector(f).dataset.appWide, F), '1', `${name}: has its own wide layout`)
    ok(await p.evaluate(({ f, root }) => document.querySelector(`${f} ${root}`) === window.__root, { f: F, root }), `${name}: turning does not re-render`)
    ok(await noSideScroll(p), `${name}: no sideways scroll when wide`)
    if (sideBySide) {
      const [a, b] = await Promise.all(sideBySide.map(s => box(p, `${F} ${s}`)))
      ok(a && b && a.r <= b.l + 2, `${name}: ${sideBySide[0]} sits left of ${sideBySide[1]} (${a?.r} <= ${b?.l})`)
    }
    await shot(p, `${name}-wide`)
    await rotate(p)
    ok(!(await isWide(p)), `${name}: back upright`)
    eq(await box(p, `${F} ${root}`), before, `${name}: upright layout unchanged after the round trip`)
  }
  await turnCheck(APPS[0], '.vwx', ['.vwx > .vwx-hero', '.vwx-tiles'])
  await turnCheck(APPS[1], '.vcal', ['.vcal > .vcal-hero', '.vcal > :not(.vcal-hero)'])
  await turnCheck(APPS[2], '.vn', ['.vn-head', '.vn-search'])
  await turnCheck(APPS[3], '.mmb', ['.mmb-col-a', '.mmb-col-b'])
  await turnCheck(APPS[4], '.nc', ['.nc-tabs', '.nc-body'])

  // Bleedr: the tab bar is a rail, the card sits beside its buttons, the deck survives a turn.
  await open(APPS[4])
  await rotate(p)
  {
    const tabs = await box(p, `${F} .nc-tabs`), body = await box(p, `${F} .nc-body`)
    ok(tabs.h > tabs.w && tabs.h >= body.h, 'Bleedr: tabs are a tall rail')
    const deck = await box(p, `${F} .nc-deck`), acts = await box(p, `${F} .nc-actions`)
    ok(deck.r <= acts.l && acts.h > acts.w, 'Bleedr: swipe buttons stand beside the card')
    ok(deck.b <= body.b + 1, 'Bleedr: the card fits the screen height')
  }
  await p.click(`${F} .nc-act-pass`)
  await settle(p, 700)
  await p.evaluate((f) => { const b = [...document.querySelectorAll(`${f} .nc-card .nc-more`)].at(-1); b.click() }, F)
  await settle(p, 500)
  {
    const ph = await box(p, `${F} .nc-profile-photo`), info = await box(p, `${F} .nc-profile-body`)
    ok(ph.r <= info.l + 1 && ph.h > 200, 'Bleedr: profile photo beside the words')
    await shot(p, 'dating-profile-wide')
  }
  await rotate(p)

  // Notes: a note being written keeps its text, caret and focus across both turns.
  await open(APPS[2])
  await p.click(`${F} [data-act="new"]`)
  await settle(p, 500)
  await p.click(`${F} .vn-editable`)
  await p.keyboard.type('Stakeout at the Flamingo')
  await rotate(p)
  {
    // The editor centres its text with padding, so measure the text column, not the box.
    const text = await p.evaluate((f) => { const e = document.querySelector(`${f} .vn-editable`); const cs = getComputedStyle(e); return e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) }, F)
    ok(text <= 722 && text > 500, `Notes: the editor text is a centred page when wide (${text}px)`)
    ok(await p.evaluate((f) => document.activeElement === document.querySelector(`${f} .vn-editable`), F), 'Notes: still typing after the turn')
  }
  await p.keyboard.type(', 2am')
  await rotate(p)
  eq(await p.evaluate((f) => document.querySelector(`${f} .vn-editable`).innerText.trim(), F), 'Stakeout at the Flamingo, 2am', 'Notes: draft kept across both turns')

  const real = errors.filter(e => !/AbortError/.test(e))
  eq(real, [], 'no page errors')
  console.log(`misc-wide-smoke: ${passed} checks passed`)
} catch (err) {
  console.error(err)
  console.error('page errors:', errors)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
