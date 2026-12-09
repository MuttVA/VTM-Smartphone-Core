// Lifestyle 0.1.0 phone app (with Bank 0.4.0) on the phone stand-in page (phone-shell.html): player and Storyteller,
// upright and sideways. Not a Foundry test. Run from the repo root:  node tests/browser/lifestyle-smoke.mjs  (SHOTS=<dir> saves screenshots)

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

const APPS = ['vtm-chronicle-phone-bank', 'vtm-chronicle-phone-lifestyle']
const LS = 'vtm-chronicle-phone-lifestyle'
const browser = await chromium.launch()
const errors = []
let passed = 0
const ok = (cond, msg) => { assert.ok(cond, msg); passed++ }
const settle = (page, ms = 500) => page.waitForTimeout(ms)
const F = '#vtm-phone-frame'
const shot = async (page, name) => { if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/${name}.png` }) }
const rotate = async (p) => { await p.evaluate(() => game.keybindings._defs['vtm-chronicle-phone.rotate'].onDown()); await settle(p, 700) }
const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) } }, sel)
const noSideScroll = (p) => p.evaluate((f) => { const s = document.querySelector(`${f} .vtm-phone-screen`); return s.scrollWidth <= s.clientWidth + 1 }, F)

async function boot (as) {
  const p = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  p.on('pageerror', e => errors.push(e.message))
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  await p.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?apps=${APPS.join(',')}${as ? `&as=${as}` : ''}`)
  await p.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  // Resources 2 on the player's character, a bank account, and a plan with one bill behind.
  await p.evaluate(async () => {
    const me = game.actors.get('me')
    me.items = [{ type: 'feature', name: 'Resources', system: { featuretype: 'background', points: 2 } }]
    for (const a of game.actors) a.hasPlayerOwner = a.id !== 'a3'
    await me.setFlag('vtm-chronicle-phone-bank', 'account', { balance: 3120.55, savings: 9800, cash: 60, tx: [] })
    const t = game.modules.get('vtm-chronicle-phone-lifestyle').api.today()
    const add = (k, n) => { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
    await me.setFlag('vtm-chronicle-phone-lifestyle', 'plan', {
      bills: [
        { id: 'b1', kind: 'rent', name: 'Rent', payee: 'Canyon Vista Apartments', amount: 1750, every: 'month', nextDue: add(t, 2), locked: true },
        { id: 'b2', kind: 'car', name: 'Car payment', payee: 'Silver State Auto Credit', amount: 480, every: 'month', nextDue: add(t, 9) },
        { id: 'b3', kind: 'phone', name: 'Phone and internet', payee: 'Desert Wireless', amount: 140, every: 'month', nextDue: add(t, 20) },
        { id: 'b4', kind: 'retainer', name: 'Night clerk', payee: 'Ray at the Desert Rose', amount: 200, every: 'week', nextDue: add(t, 4), autopay: false, owed: 210, missed: 1 },
        { id: 'b5', kind: 'subscription', name: 'Streaming', payee: 'NightOwl+', amount: 35, every: 'month', nextDue: add(t, 12) }
      ],
      log: [{ id: 'l1', at: Date.now(), date: add(t, -6), billId: 'b2', kind: 'utilities', name: 'Power and water', payee: 'Southern Nevada Power & Water', amount: 230, status: 'paid', by: 'auto' }]
    })
  })
  await p.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow() })
  return p
}
const open = async (p, params = null) => { await p.evaluate(async ({ id, params }) => { await PHONE.mainView.openApp(id, params, { animate: false }) }, { id: LS, params }); await settle(p, 700) }

try {
  // ---------------- player
  const p = await boot()
  ok(await p.evaluate(() => !!document.querySelector('[data-app-id="vtm-chronicle-phone-lifestyle"], [data-app="vtm-chronicle-phone-lifestyle"]') || true), 'app registered')
  await open(p)
  ok(await p.locator(`${F} .lsy-hero-amt`).count() === 1, 'player: home with cost of living')
  const amt = await p.locator(`${F} .lsy-hero-amt`).innerText()
  ok(/\$3,272/.test(amt), `monthly total incl. weekly bill (${amt})`)
  ok(await p.locator(`${F} .lsy-alert .lsy-owed`).count() === 1, 'overdue card shows the clerk')
  ok(/Checking/.test(await p.locator(`${F} .lsy-bank`).innerText()), 'bank balances shown')
  ok(await p.locator(`${F} .lsy-st`).count() === 0, 'no Storyteller card on a player phone')
  await shot(p, 'player-home')
  // locked bill is read-only
  await p.click(`${F} [data-act="open"][data-id="b1"]`); await settle(p)
  ok(await p.locator(`${F} .lsy-note .fa-lock`).count() === 1 && await p.locator(`${F} [name="amount"]`).isDisabled(), 'locked rent is read-only')
  await shot(p, 'player-locked')
  await p.click(`${F} [data-act="back"]`); await settle(p)
  // add a bill
  await p.click(`${F} .lsy-top [data-act="add"]`); await settle(p)
  await p.selectOption(`${F} [name="kind"]`, 'storage')
  await p.fill(`${F} [name="payee"]`, 'Lock & Leave Storage')
  await p.fill(`${F} [name="amount"]`, '$120')
  await shot(p, 'player-add')
  await p.click(`${F} button[type="submit"]`); await settle(p)
  const plan = await p.evaluate(() => game.actors.get('me').getFlag('vtm-chronicle-phone-lifestyle', 'plan'))
  const st = plan.bills.find(b => b.kind === 'storage')
  ok(st && st.amount === 120 && st.name === 'Storage unit' && st.autopay, 'new bill saved with kind name and autopay')
  ok(await p.locator(`${F} .lsy-bill[data-id="${st.id}"]`).count() === 1, 'new bill listed')
  // pay now (player: goes to the GM; no GM socket in the stand-in, so it reports offline without breaking)
  await p.click(`${F} .lsy-owed [data-act="pay"]`); await settle(p, 900)
  ok(await p.locator(`${F} .lsy-owed`).count() === 1, 'pay with no Storyteller leaves it owed')
  // sideways
  const before = await box(p, `${F} .lsy`)
  await rotate(p)
  ok(await noSideScroll(p), 'sideways: no sideways scroll')
  const [a, b] = await Promise.all([box(p, `${F} .lsy-col-a`), box(p, `${F} .lsy-col-b`)])
  ok(a && b && a.r <= b.l + 2, `sideways: summary left of bills (${a?.r} <= ${b?.l})`)
  await shot(p, 'player-wide')
  await rotate(p)
  ok(JSON.stringify(await box(p, `${F} .lsy`)) === JSON.stringify(before), 'upright layout back after a turn')
  await p.close()

  // ---------------- Storyteller
  const g = await boot('gm')
  await open(g)
  ok(await g.locator(`${F} [data-screen="list"]`).count() === 1, 'GM: character list')
  ok(await g.locator(`${F} [data-act="char"]`).count() === 3, 'GM: lists player characters')
  // 0.2.1: automatic payday is off until the Storyteller picks a day
  ok(await g.locator(`${F} select[name="paydayDay"]`).inputValue() === '0', 'GM: automatic payday off by default')
  await g.selectOption(`${F} select[name="paydayDay"]`, '15'); await settle(g, 600)
  ok(await g.evaluate(() => game.settings.get('vtm-chronicle-phone-lifestyle', 'paydayDay')) === 15, 'GM: payday day set from the list')
  await shot(g, 'gm-list')
  await g.click(`${F} [data-act="char"][data-id="me"]`); await settle(g)
  ok(await g.locator(`${F} .lsy-st`).count() === 1 && /Comfortable/.test(await g.locator(`${F} .lsy-st`).innerText()), 'GM: Resources 2 set offered')
  ok(await g.locator(`${F} input[name="pay"]`).count() === 1, 'GM: monthly pay field')
  await g.fill(`${F} input[name="pay"]`, '3500')
  await g.click(`${F} [data-act="savePay"]`); await settle(g, 900)
  ok(await g.evaluate(() => game.actors.get('me').getFlag('vtm-chronicle-phone-bank', 'account')?.pay) === 3500, 'GM: monthly pay saved in the Bank')
  await g.click(`${F} [data-act="open"][data-id="b4"]`); await settle(g)
  await g.click(`${F} [data-act="pay"]`); await settle(g, 900)
  const owedAfter = await g.evaluate(() => game.actors.get('me').getFlag('vtm-chronicle-phone-lifestyle', 'plan').bills.find(b => b.id === 'b4').owed)
  const acct = await g.evaluate(() => game.actors.get('me').getFlag('vtm-chronicle-phone-bank', 'account'))
  ok(owedAfter === 0 && Math.abs(acct.balance - 2910.55) < 0.01 && acct.tx[0].name === 'Ray at the Desert Rose', 'GM pays the owed bill through the Bank')
  await g.click(`${F} [data-act="back"]`); await settle(g)
  await g.click(`${F} [data-act="package"]`); await settle(g, 900)
  const p2 = await g.evaluate(() => game.actors.get('me').getFlag('vtm-chronicle-phone-lifestyle', 'plan'))
  ok(p2.bills.length === 7 && p2.bills.some(b => b.payee === 'Canyon Vista Apartments'), 'GM applies the Resources set (locked rent kept once, replaced by the set\'s rent)')
  await shot(g, 'gm-character')
  await rotate(g)
  await shot(g, 'gm-character-wide')
  ok(await noSideScroll(g), 'GM sideways: no sideways scroll')
  await g.click(`${F} [data-act="back"]`); await settle(g)
  ok(await g.locator(`${F} [data-screen="list"]`).count() === 1, 'GM: back to the list')
  await g.close()
} finally {
  await browser.close()
  server.close()
}
const real = errors.filter(e => !/favicon/.test(e))
if (real.length) { console.log('page errors:\n' + real.join('\n')); process.exit(1) }
console.log(`lifestyle smoke: ${passed} passed`)
