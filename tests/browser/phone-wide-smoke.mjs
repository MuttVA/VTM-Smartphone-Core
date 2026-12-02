// Phone 0.32 sideways (wide-screen) mode: browser smoke test with Foundry stand-ins (phone-shell.html).
// Not a Foundry test. Run from the repo root:
//   node tests/browser/phone-wide-smoke.mjs          (SHOTS=<dir> saves screenshots)
// Needs Playwright with Chromium and the handlebars npm package where Node can resolve it
// (or HANDLEBARS=/path/to/handlebars.min.js; FA_DIR=<fontawesome-free dir> for icons).
//
// What it checks: upright stays the default and the same size; the rotate button, the Control
// Center tile and the hotkey all turn it; Large and Huge sizes; turning back and forth keeps a
// typed draft, focus, scroll, the same DOM and a running timer; apps without a wide layout sit in
// a portrait-width column with no transform and correct hit-testing; re-rendering apps get
// saveState/restoreState; secondary frames turn on their own; a flip phone never turns; window
// resizing refits; the choice survives closing and reopening the phone.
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
const APPS = ['vtm-chronicle-phone-notes', 'vtm-chronicle-phone-calendar', 'vtm-chronicle-phone-weather'].join(',')

const browser = await chromium.launch()
const errors = []
let passed = 0
const ok = (cond, msg) => { assert.ok(cond, msg); passed++ }
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); passed++ }

async function boot (as = '') {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?apps=${APPS}&as=${as}`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  // Two test apps: one without a wide layout (fallback), one that re-renders on rotate and keeps its own state.
  await page.evaluate(() => {
    window.CALLS = { orient: [], hook: [], event: 0, restore: [] }
    Hooks.on('vtm-chronicle-phone.orientation', (view, wide) => CALLS.hook.push(wide))
    const listHTML = Array.from({ length: 60 }, (_, i) => `<li style="height:28px">Row ${i}</li>`).join('')
    PHONE.registerApp({
      id: 'test-draft',
      label: 'Draft',
      onOrientationChange: (el, info) => CALLS.orient.push(info.wide),
      render: (el) => {
        el.innerHTML = `<div class="t-draft"><textarea name="draft" class="t-text"></textarea><button type="button" class="t-btn">Send</button><ul class="t-list" style="height:200px;overflow:auto;margin:0">${listHTML}</ul><span class="t-tick">0</span></div>`
        el.addEventListener('vtm-phone-orientation', () => CALLS.event++)
        let n = 0
        const t = setInterval(() => { if (!el.isConnected) return clearInterval(t); const s = el.querySelector('.t-tick'); if (s) s.textContent = String(++n) }, 50)
      }
    })
    PHONE.registerApp({
      id: 'test-rerender',
      label: 'Rerender',
      wide: true,
      rerenderOnRotate: true,
      saveState: (el) => ({ tab: el.querySelector('.t-tab')?.dataset.tab }),
      restoreState: (el, s) => { CALLS.restore.push(s); el.querySelector('.t-tab').dataset.tab = s.tab },
      render: (el, ctx) => { el.innerHTML = `<div class="t-tab" data-tab="one" data-wide="${ctx.wide}"><input name="q" class="t-q"></div>` }
    })
  })
  return page
}
const frame = (page, sel = '#vtm-phone-frame:not(.vtm-phone-frame-secondary)') => page.evaluate((s) => {
  const f = document.querySelector(s)
  const r = f.getBoundingClientRect()
  return { w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), orient: f.dataset.orient ?? null, size: f.dataset.wideSize ?? null, appWide: f.dataset.appWide ?? null, mode: f.dataset.mode }
}, sel)
const settle = (page, ms = 450) => page.waitForTimeout(ms)
const shot = async (page, name) => { if (SHOTS) await page.locator('#vtm-phone-frame:not(.hidden)').last().screenshot({ path: `${SHOTS}/${name}.png` }) }

try {
  // ------------------------------------------------------------ player
  const p = await boot()
  await p.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow() })
  await settle(p)
  let f = await frame(p)
  eq([f.w, f.h, f.orient], [300, 640, null], 'upright by default, same 300x640 size')
  eq(await p.evaluate(() => game.settings.get('vtm-chronicle-phone', 'orientation')), 'portrait', 'orientation setting defaults to portrait')
  ok(await p.locator('.vtm-phone-statusbar--home [data-action="phone-rotate"]').isVisible(), 'rotate button on the home screen')

  // The rotate button turns it sideways (Large by default).
  await p.click('.vtm-phone-statusbar--home [data-action="phone-rotate"]')
  await settle(p)
  f = await frame(p)
  eq([f.w, f.h, f.orient, f.size], [880, 440, 'wide', 'large'], 'rotate button: Large 880x440 sideways')
  ok(f.left >= 8 && f.right <= 1392 && f.bottom <= 892, 'sideways phone sits inside the window')
  eq(await p.evaluate(() => game.settings.get('vtm-chronicle-phone', 'orientation')), 'wide', 'remembered per computer')
  await shot(p, 'wide-home')
  // Drag the sideways phone by its top bar; the place is remembered.
  {
    const bar = await p.locator('#vtm-phone-frame .vtm-phone-statusbar--home').boundingBox()
    await p.mouse.move(bar.x + bar.width * 0.3, bar.y + 8)
    await p.mouse.down()
    await p.mouse.move(bar.x + bar.width * 0.3 - 120, bar.y + 8 - 150, { steps: 6 })
    await p.mouse.up()
    const moved = await frame(p)
    ok(Math.abs(moved.left - (f.left - 120)) <= 2 && Math.abs(moved.top - (f.top - 150)) <= 2, 'sideways phone drags by its top bar')
    const pos = await p.evaluate(() => game.settings.get('vtm-chronicle-phone', 'widePosition'))
    ok(pos && pos.cx > 0 && pos.cy > 0, 'dragged position remembered')
    await p.evaluate(() => game.settings.set('vtm-chronicle-phone', 'widePosition', null))
    await p.evaluate(() => PHONE._positionWideFrame())
  }

  // An app without a wide layout: portrait-width column, no transforms, pointer lands where it looks.
  await p.evaluate(() => PHONE.mainView.openApp('test-draft'))
  await settle(p)
  f = await frame(p)
  eq(f.appWide, '0', 'app without wide layout is marked for the fallback column')
  const col = await p.evaluate(() => {
    const s = document.querySelector('#vtm-phone-frame .vtm-phone-screen')
    const r = s.getBoundingClientRect()
    let el = s; const transforms = []
    while (el && el !== document.documentElement) { const t = getComputedStyle(el).transform; if (t && t !== 'none' && t !== 'matrix(1, 0, 0, 1, 0, 0)') transforms.push(el.className || el.id); el = el.parentElement }
    const b = document.querySelector('.t-btn').getBoundingClientRect()
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
    return { w: Math.round(r.width), transforms, hit: hit?.classList.contains('t-btn'), zoom: getComputedStyle(s).zoom }
  })
  ok(col.w >= 380 && col.w <= 410, `fallback column is portrait width (${col.w}px)`)
  eq(col.transforms, [], 'no scaling transform between the app and the page (the wake animation leaves an identity matrix, as upright)')
  ok(col.hit, 'clicks land on the button under the pointer')
  ok(col.zoom === '1' || col.zoom === 'normal' || !col.zoom, 'fallback column is not zoomed')
  await shot(p, 'wide-fallback')

  // Type a draft, scroll the list, focus the box, then turn it five times.
  await p.fill('.t-text', 'Meet me at the Bellagio, midnight.')
  await p.evaluate(() => { document.querySelector('.t-list').scrollTop = 333; const t = document.querySelector('.t-text'); t.focus(); t.setSelectionRange(5, 7) })
  const nodeBefore = await p.evaluate(() => { window.__node = document.querySelector('.t-draft'); return true })
  for (let i = 0; i < 5; i++) { await p.evaluate(() => PHONE.mainView.toggleOrientation()); await p.waitForTimeout(120) }
  await settle(p)
  const kept = await p.evaluate(() => ({
    same: document.querySelector('.t-draft') === window.__node,
    text: document.querySelector('.t-text').value,
    scroll: document.querySelector('.t-list').scrollTop,
    focus: document.activeElement?.classList.contains('t-text'),
    sel: [document.activeElement?.selectionStart, document.activeElement?.selectionEnd],
    orient: document.getElementById('vtm-phone-frame').dataset.orient ?? null,
    tick: Number(document.querySelector('.t-tick').textContent)
  }))
  ok(nodeBefore && kept.same, 'turning does not re-render the app (same DOM)')
  eq(kept.text, 'Meet me at the Bellagio, midnight.', 'unsent draft survives')
  eq(kept.scroll, 333, 'scroll position survives')
  ok(kept.focus, 'focus survives')
  eq(kept.sel, [5, 7], 'caret selection survives')
  eq(kept.orient, null, 'five turns from sideways ends upright')
  await p.waitForTimeout(200)
  ok(Number(await p.textContent('.t-tick')) > kept.tick, 'a running timer keeps ticking across turns')
  const calls = await p.evaluate(() => CALLS)
  eq(calls.orient, [false, true, false, true, false], 'onOrientationChange gets every turn')
  eq(calls.hook.slice(-5), [false, true, false, true, false], 'orientation hook fires on every turn')
  eq(calls.event, 5, 'vtm-phone-orientation DOM event on the screen')
  f = await frame(p)
  eq([f.w, f.h], [300, 640], 'back upright at exactly the old size')

  // Re-rendering app: fields + own state come back.
  await p.evaluate(() => PHONE.mainView.openApp('test-rerender'))
  await p.fill('.t-q', 'fremont')
  await p.evaluate(() => { document.querySelector('.t-tab').dataset.tab = 'two' })
  await p.evaluate(() => PHONE.mainView.setOrientation(true))
  await settle(p)
  const rr = await p.evaluate(() => ({ q: document.querySelector('.t-q').value, tab: document.querySelector('.t-tab').dataset.tab, wide: document.querySelector('.t-tab').dataset.wide, appWide: document.getElementById('vtm-phone-frame').dataset.appWide }))
  eq(rr, { q: 'fremont', tab: 'two', wide: 'true', appWide: '1' }, 'rerenderOnRotate: typed text and saveState/restoreState survive, context.wide is true')

  // App switcher: an app's own state comes back on resume.
  await p.evaluate(async () => { await PHONE.mainView.openApp('vtm-phone-clock'); await PHONE.mainView.resumeApp('test-rerender') })
  await settle(p)
  eq(await p.evaluate(() => document.querySelector('.t-tab')?.dataset.tab), 'two', 'switcher resume restores saveState')

  // Built-in app with its own wide layout: Clock with a running timer.
  await p.evaluate(() => PHONE.mainView.openApp('vtm-phone-clock'))
  await settle(p)
  eq((await frame(p)).appWide, '1', 'Clock has its own wide layout')
  await p.click('.vtm-clock-tab[data-tab="timer"]')
  await p.click('[data-act="start-timer"][data-min="5"]')
  const t1 = await p.textContent('[data-live="timer"]')
  await p.evaluate(() => PHONE.mainView.setOrientation(false))
  await p.waitForTimeout(1300)
  await p.evaluate(() => PHONE.mainView.setOrientation(true))
  await p.waitForTimeout(1300)
  const t2 = await p.textContent('[data-live="timer"]')
  ok(t1 !== t2 && /^0[34]:\d\d$/.test(t2.trim()), `timer runs on across turns (${t1} -> ${t2})`)
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.vtm-clock-tabs')).gridTemplateColumns.split(' ').length === 1), 'Clock tabs become a side rail')
  await shot(p, 'wide-clock')

  // Control Center: Rotate tile + Size tile -> Huge.
  await p.evaluate(() => PHONE.mainView.system.toggleSheet('cc'))
  await settle(p, 300)
  ok(await p.locator('[data-cc="wideSize"]').isVisible(), 'Size tile shows while sideways')
  await p.click('[data-cc="wideSize"]')
  await settle(p)
  f = await frame(p)
  eq(f.size, 'huge', 'Size tile switches to Huge')
  ok(f.w > 1200 && f.h > 600 && f.right <= 1400 && f.bottom <= 900, `Huge fills most of the window (${f.w}x${f.h})`)
  const icon = await p.evaluate(() => getComputedStyle(document.getElementById('vtm-phone-frame')).getPropertyValue('--vtm-icon').trim())
  ok(icon !== '', 'Huge sets responsive icon size')
  await p.click('[data-cc="wideSize"]')
  await settle(p)
  eq((await frame(p)).size, 'large', 'and back to Large')
  await p.click('[data-cc="rotate"]')
  await settle(p)
  eq((await frame(p)).orient, null, 'Rotate tile turns it upright')
  await p.evaluate(() => PHONE.mainView.system.toggleSheet('cc'))
  await settle(p, 300)
  await p.click('[data-cc="rotate"]')
  await settle(p)
  eq((await frame(p)).orient, 'wide', 'Rotate tile turns it sideways')

  // Hotkey (registered keybinding).
  eq(await p.evaluate(() => JSON.stringify(game.keybindings.get('vtm-chronicle-phone', 'rotate'))), JSON.stringify([{ key: 'KeyR', modifiers: ['Alt'] }]), 'hotkey registered (Alt+R, configurable)')
  await p.evaluate(() => game.keybindings._defs['vtm-chronicle-phone.rotate'].onDown())
  await settle(p)
  eq((await frame(p)).orient, null, 'hotkey turns it')
  await p.evaluate(() => game.keybindings._defs['vtm-chronicle-phone.rotate'].onDown())
  await settle(p)

  // Window resize refits the sideways phone.
  await p.setViewportSize({ width: 900, height: 560 })
  await settle(p)
  f = await frame(p)
  ok(f.w <= 868 && f.h <= 488 && f.left >= 8 && f.bottom <= 552 && f.orient === 'wide', `refits a small window (${f.w}x${f.h})`)
  ok(f.w / f.h > 1.55 && f.w / f.h < 2.2, 'stays phone-shaped')
  await p.setViewportSize({ width: 1400, height: 900 })
  await settle(p)
  eq([(await frame(p)).w, (await frame(p)).h], [880, 440], 'back to Large when the window grows')

  // Close and reopen: still sideways.
  await p.evaluate(async () => { PHONE.close(); await new Promise(r => setTimeout(r, 200)); await PHONE.open(); await PHONE.mainView.unlockAndShow() })
  await settle(p)
  f = await frame(p)
  eq([f.orient, f.w, f.h], ['wide', 880, 440], 'reopening keeps it sideways at the right size')
  await p.evaluate(() => PHONE.mainView.lockNow())
  await settle(p)
  eq((await frame(p)).mode, 'lock', 'lock screen sideways')
  await shot(p, 'wide-lock')

  // Apps opened from the home screen get the right flag each time.
  await p.evaluate(async () => { await PHONE.mainView.unlockAndShow(); await PHONE.mainView.openApp('vtm-chronicle-phone-notes') })
  await settle(p)
  eq((await frame(p)).appWide, '1', 'Notes (own wide layout since 0.8) is flagged wide')
  await p.evaluate(() => PHONE.mainView.goHome())
  await settle(p)
  eq((await frame(p)).appWide, null, 'home has no app flag')
  await p.evaluate(() => PHONE.mainView.setOrientation(false))
  await settle(p)
  f = await frame(p)
  eq([f.orient, f.w, f.h, f.appWide], [null, 300, 640, null], 'upright again: nothing wide left behind')
  eq(await p.evaluate(() => document.getElementById('vtm-phone-frame').style.getPropertyValue('--vtm-wide-h')), '', 'no wide sizing variables left upright')
  await p.close()

  // ------------------------------------------------------------ GM: panel + secondary frames
  const g = await boot('gm')
  await g.evaluate(async () => { await PHONE.open() })
  await settle(g)
  eq((await frame(g)).mode, 'panel', 'GM panel')
  await g.click('#vtm-phone-frame [data-action="phone-rotate"]')
  await settle(g)
  f = await frame(g)
  eq([f.orient, f.w], ['wide', 880], 'GM panel turns sideways')
  ok(await g.evaluate(() => getComputedStyle(document.querySelector('.vtm-gm-panel')).columnCount === '2'), 'GM panel in two columns')
  await shot(g, 'wide-gm')
  // A secondary frame (View Player Phone) turns on its own.
  await g.evaluate(async () => { const v = PHONE._openSecondaryFrame('test', { viewingUserId: 'U1', label: 'Gumi' }); await v.goHome(); window.__sec = v })
  await settle(g)
  const sec = '#vtm-phone-frame.vtm-phone-frame-secondary'
  eq([(await frame(g, sec)).w, (await frame(g, sec)).orient], [300, null], 'secondary frame starts upright')
  await g.evaluate(() => window.__sec.setOrientation(true))
  await settle(g)
  const sf = await frame(g, sec)
  eq([sf.w, sf.h, sf.orient], [880, 440, 'wide'], 'secondary frame turns on its own')
  eq((await frame(g)).orient, 'wide', 'main view unaffected')
  await g.evaluate(() => window.__sec.setOrientation(false))
  await settle(g)
  eq([(await frame(g, sec)).w, (await frame(g, sec)).h], [300, 640], 'secondary frame back upright')
  // A flip phone never turns.
  const flip = await g.evaluate(async () => {
    const v = window.__sec
    v.frameEl.classList.add('vtm-flip')
    await v.setOrientation(true)
    await v.goHome()
    const btn = v.frameEl.querySelector('[data-action="phone-rotate"]')
    return { can: v.canRotate, wide: !!v.wide, orient: v.frameEl.dataset.orient ?? null, btnHidden: !btn || btn.classList.contains('hidden') }
  })
  eq(flip, { can: false, wide: false, orient: null, btnHidden: true }, 'flip phones stay upright, no rotate button')
  await g.close()

  if (errors.length) throw new Error('page errors:\n' + errors.join('\n'))
  console.log(`phone-wide-smoke: ${passed} checks passed`)
} finally {
  await browser.close()
  server.close()
}
