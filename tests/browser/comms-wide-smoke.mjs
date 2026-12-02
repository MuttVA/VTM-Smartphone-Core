// Phone 0.32 sideways: Messages 0.14 and Contacts 0.15 (list + chat/card side by side) and Calls 0.8
// (tabs down the side, wide keypad and call screen). Browser smoke test with Foundry stand-ins
// (phone-shell.html). Not a Foundry test. Run from the repo root:
//   node tests/browser/comms-wide-smoke.mjs          (SHOTS=<dir> saves screenshots)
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

const browser = await chromium.launch()
const errors = []
let passed = 0
const ok = (cond, msg) => { assert.ok(cond, msg); passed++ }
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); passed++ }
const settle = (page, ms = 500) => page.waitForTimeout(ms)
const shot = async (page, name) => { if (SHOTS) await page.locator('#vtm-phone-frame:not(.hidden)').last().screenshot({ path: `${SHOTS}/${name}.png` }) }


async function boot () {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?apps=vtm-chronicle-phone-contacts,vtm-chronicle-phone-messages,vtm-chronicle-phone-calls`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  // The shared stores the Storyteller's side normally creates, and three saved contacts on the player.
  await page.evaluate(async () => {
    await JournalEntry.create({ name: 'Chronicle Messages', flags: { 'vtm-chronicle-phone-messages': { isMessageStore: true, conversations: {} } } })
    await JournalEntry.create({ name: 'Chronicle Calls', flags: { 'vtm-chronicle-phone-calls': { isCallStore: true, calls: {}, groupCalls: {} } } })
    game.user.flags['vtm-chronicle-phone-contacts'] = { contacts: [
      { id: 'c1', name: 'Dom', actorId: 'a1', notes: '' },
      { id: 'c2', name: 'Mari', actorId: 'a2', notes: '' },
      { id: 'c3', name: 'Lou', actorId: 'a3', notes: '' }
    ] }
  })
  return page
}
const F = '#vtm-phone-frame'
const rotate = async (p) => { await p.click(`${F} [data-action="phone-rotate"]`); await settle(p, 700) }
const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) } }, sel)

try {
  const p = await boot()
  await p.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow() })
  await settle(p)

  // ------------------------------------------------------------ Messages
  await p.evaluate(() => PHONE.mainView.openApp('vtm-chronicle-phone-messages', { actorId: 'a1' }))
  await settle(p)
  ok(await p.locator(`${F} .vtm-messages-compose-input`).isVisible(), 'upright: a chat with Dominic')
  await p.fill(`${F} .vtm-messages-compose-input`, 'first one')
  await p.press(`${F} .vtm-messages-compose-input`, 'Control+Enter')
  await settle(p, 600)
  ok(await p.locator(`${F} .vtm-messages-bubble`, { hasText: 'first one' }).count() >= 1, 'sent a text upright')
  await p.fill(`${F} .vtm-messages-compose-input`, 'half-typed reply')
  await p.focus(`${F} .vtm-messages-compose-input`)
  await shot(p, 'msg-upright')
  // The hotkey turns it while you type (a click on the button would take the focus itself).
  await p.evaluate(() => game.keybindings._defs['vtm-chronicle-phone.rotate'].onDown())
  await settle(p, 700)
  eq(await p.evaluate((f) => document.querySelector(f).dataset.appWide, F), '1', 'Messages has its own wide layout')
  ok(await p.locator(`${F} .vtm-msg-split .vtm-msg-pane--list .vtm-messages-row`).count() >= 1, 'sideways: list on the left')
  ok(await p.locator(`${F} .vtm-msg-pane--main .vtm-messages-compose-input`).isVisible(), 'sideways: the same chat on the right')
  eq(await p.inputValue(`${F} .vtm-msg-pane--main .vtm-messages-compose-input`), 'half-typed reply', 'draft survives the turn')
  ok(await p.evaluate(() => document.activeElement?.classList.contains('vtm-messages-compose-input')), 'typing focus survives the turn')
  ok(await p.locator(`${F} .vtm-msg-pane--list .vtm-messages-row.is-selected[data-actor-id="a1"]`).count() === 1, 'open chat is marked in the list')
  ok(!(await p.locator(`${F} .vtm-msg-pane--main [data-action="back-to-list"]`).isVisible()), 'no Back button in the chat pane')
  {
    const l = await box(p, `${F} .vtm-msg-pane--list`), m = await box(p, `${F} .vtm-msg-pane--main`), s = await box(p, `${F} .vtm-phone-screen`)
    ok(l.w / s.w > 0.28 && l.w / s.w < 0.45 && m.l >= l.r - 1, `list ~a third, chat beside it (${l.w}/${s.w})`)
    const form = await box(p, `${F} .vtm-msg-pane--main .vtm-messages-compose-form`)
    ok(form && form.b <= s.b + 1, 'compose bar inside the screen')
  }
  await shot(p, 'msg-wide')
  // Sending sideways refreshes both panes.
  await p.press(`${F} .vtm-msg-pane--main .vtm-messages-compose-input`, 'Control+Enter')
  await settle(p, 600)
  ok(await p.locator(`${F} .vtm-msg-pane--main .vtm-messages-bubble`, { hasText: 'half-typed reply' }).count() >= 1, 'sent sideways')
  ok(await p.locator(`${F} .vtm-msg-pane--list .vtm-messages-row`, { hasText: 'half-typed reply' }).count() >= 1, 'list preview follows')
  // Start a chat with Marisol from the list's picker.
  await p.selectOption(`${F} .vtm-msg-pane--list .vtm-messages-new-form select`, 'a2')
  await p.click(`${F} .vtm-msg-pane--list .vtm-messages-new-form button[type="submit"]`)
  await settle(p, 500)
  ok(await p.locator(`${F} .vtm-msg-pane--main .vtm-messages-thread-name`, { hasText: 'Mari' }).count() === 1, 'picking someone opens their chat on the right')
  ok(await p.locator(`${F} .vtm-msg-pane--list`).count() === 1, 'list stays')
  // Turn back: upright chat, no panes.
  await p.fill(`${F} .vtm-messages-compose-input`, 'to Mari')
  await rotate(p)
  ok(await p.locator(`${F} .vtm-msg-split`).count() === 0, 'upright: single screen again')
  eq(await p.inputValue(`${F} .vtm-messages-compose-input`), 'to Mari', 'draft survives turning back')
  ok(await p.locator(`${F} .vtm-messages-thread-name`, { hasText: 'Mari' }).count() === 1, 'same chat upright')
  // Several quick turns.
  for (let i = 0; i < 4; i++) await rotate(p)
  eq(await p.inputValue(`${F} .vtm-messages-compose-input`), 'to Mari', 'draft survives four more turns')

  // ------------------------------------------------------------ Contacts (upright now)
  await p.evaluate(() => PHONE.mainView.openApp('vtm-chronicle-phone-contacts'))
  await settle(p)
  await p.fill(`${F} .vcx-search-input`, 'o')
  await settle(p, 200)
  await rotate(p)
  ok(await p.locator(`${F} .vcx-split .vcx-pane--list .vcx-list-screen`).count() === 1, 'Contacts sideways: list pane')
  ok(await p.locator(`${F} .vcx-pane--main .vcx-pick`).count() === 1, 'nothing picked: a hint on the right')
  eq(await p.inputValue(`${F} .vcx-search-input`), 'o', 'search survives the turn')
  await p.fill(`${F} .vcx-search-input`, '')
  await p.locator(`${F} .vcx-pane--list [data-action="open-contact"][data-contact-id="c2"]`).first().click()
  await settle(p, 500)
  ok(await p.locator(`${F} .vcx-pane--main .vcx-card-screen`).count() === 1, 'picking a contact opens the card on the right')
  ok(await p.locator(`${F} .vcx-pane--list [data-action="open-contact"].is-selected[data-contact-id="c2"]`).count() >= 1, 'picked contact marked')
  await p.click(`${F} .vcx-pane--main [data-action="switch-relationship-tab"][data-tab="notes"]`)
  await settle(p, 300)
  await p.fill(`${F} .vcx-pane--main .vtm-relationship-notes-input`, 'owes me a favour')
  await shot(p, 'contacts-wide')
  await rotate(p)
  ok(await p.locator(`${F} .vcx-card-screen`).count() === 1 && await p.locator(`${F} .vcx-split`).count() === 0, 'upright: the same card')
  eq(await p.inputValue(`${F} .vtm-relationship-notes-input`), 'owes me a favour', 'half-typed note survives the turn')
  await rotate(p)
  eq(await p.inputValue(`${F} .vcx-pane--main .vtm-relationship-notes-input`), 'owes me a favour', 'and back sideways')

  // ------------------------------------------------------------ Calls (sideways now)
  await p.evaluate(() => PHONE.mainView.openApp('vtm-chronicle-phone-calls', { tab: 'keypad' }))
  await settle(p)
  if (!(await p.locator(`${F} .vtm-calls-keypad-grid`).count())) { await p.click(`${F} [data-action="switch-tab"][data-tab="keypad"]`); await settle(p, 400) }
  {
    const tb = await box(p, `${F} .vtm-calls-tabbar`), s = await box(p, `${F} .vtm-phone-screen`)
    ok(tb.w < 100 && tb.h > s.h * 0.6, `tabs run down the left (${tb.w}x${tb.h})`)
    const dial = await box(p, `${F} .vtm-calls-dial-row`), grid = await box(p, `${F} .vtm-calls-keypad-grid`)
    ok(dial.b <= s.b + 1 && grid.t >= s.t, `whole keypad fits the short screen (grid ${grid.t}-${dial.b}, screen ${s.t}-${s.b})`)
    const entry = await box(p, `${F} .vtm-calls-dial-entry`)
    ok(entry.r <= grid.l, 'contact choice beside the keys')
  }
  await shot(p, 'calls-keypad-wide')
  // A ringing call: same DOM across turns.
  await p.click(`${F} .vtm-calls-dial-entry`)
  await p.click(`${F} [data-action="pick-contact"][data-actor-id="a1"]`)
  await settle(p, 300)
  await p.click(`${F} [data-action="place-call"]`)
  await settle(p, 700)
  if (await p.locator(`${F} .vtm-calls-screen`).count()) {
    await p.evaluate((f) => { window.__callEl = document.querySelector(`${f} .vtm-calls-screen`) }, F)
    const av = await box(p, `${F} .vtm-calls-avatar-wrap`), act = await box(p, `${F} .vtm-calls-actions-grid`)
    ok(act.l > av.r, 'call screen: who on the left, buttons on the right')
    const s = await box(p, `${F} .vtm-phone-screen`), end = await box(p, `${F} .vtm-calls-screen .vtm-calls-circle-btn`)
    ok(end.b <= s.b + 1, 'hang-up button on screen')
    await shot(p, 'calls-ringing-wide')
    await rotate(p)
    ok(await p.evaluate((f) => document.querySelector(`${f} .vtm-calls-screen`) === window.__callEl, F), 'turning keeps the same call screen (no re-render)')
    await rotate(p)
    ok(await p.evaluate((f) => document.querySelector(`${f} .vtm-calls-screen`) === window.__callEl, F), 'and back')
    await p.click(`${F} .vtm-calls-screen [data-action="decline-call"]`).catch(() => {})
  } else console.log('(no call screen in the stand-in; skipped the call checks)')

  // Huge: panes still side by side.
  await p.evaluate(async () => { await PHONE.setWideSizeKey('huge'); await PHONE.mainView.openApp('vtm-chronicle-phone-messages', { actorId: 'a1' }) })
  await settle(p, 600)
  ok(await p.locator(`${F} .vtm-msg-split`).count() === 1, 'Huge: Messages split')
  await shot(p, 'msg-huge')

  const real = errors.filter(e => !/AbortError/.test(e))
  eq(real, [], 'no page errors')
  eq(await p.evaluate(() => ERRORS), [], 'no stand-in errors')
  console.log(`comms-wide-smoke: ${passed} checks passed`)
} catch (err) {
  console.error(err)
  console.error('page errors:', errors)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
