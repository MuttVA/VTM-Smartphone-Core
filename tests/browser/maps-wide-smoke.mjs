// Nocturne Maps 1.5 sideways layout on the Phone 0.32 wide mode: browser smoke test with Foundry
// stand-ins (phone-shell.html). Not a Foundry test. Run from the repo root:
//   node tests/browser/maps-wide-smoke.mjs          (SHOTS=<dir> saves screenshots)
// Same needs as phone-wide-smoke.mjs (Playwright + handlebars). Outside requests are blocked, so the
// map draws without tiles and routes are the offline estimate; that's enough for the layout.
//
// What it checks: Maps is marked as having a wide layout; turning keeps the same MapLibre map, the
// open place card, the route and the camera zoom; the card becomes a left side panel of about a
// third of the screen that folds away and comes back; the panel scrolls instead of dragging; the map
// pads around the panel; turning back gives the same bottom sheet in the same state; repeated turns
// during directions keep the route; classic Maps falls back to the phone-width column.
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
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::|AJAXError|Failed to fetch/.test(m.text())) errors.push(m.text()) })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?apps=vtm-chronicle-phone-map`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  return page
}

// Reads the map app's state: the instance is reached through the map container's MapLibre map.
const state = (page) => page.evaluate(() => {
  const root = document.querySelector('#vtm-phone-frame .n2')
  if (!root) return null
  const sheet = root.querySelector('.n2-sheet')
  const sr = sheet.getBoundingClientRect()
  const rr = root.getBoundingClientRect()
  const map = window.__n2map
  const f = document.querySelector('#vtm-phone-frame')
  return {
    orient: f.dataset.orient ?? null,
    appWide: f.dataset.appWide ?? null,
    sameMap: !!map && map === window.__n2first && window.__maps.length === 1,
    canvasW: Math.round(root.querySelector('.maplibregl-canvas')?.getBoundingClientRect().width ?? 0),
    rootW: Math.round(rr.width),
    rootH: Math.round(rr.height),
    wide: root.classList.contains('n2-wide'),
    sideOpen: root.classList.contains('side-open'),
    collapsed: root.classList.contains('side-collapsed'),
    sheetState: sheet.dataset.state,
    sheetBox: { left: Math.round(sr.left - rr.left), top: Math.round(sr.top - rr.top), w: Math.round(sr.width), h: Math.round(sr.height), bottom: Math.round(sr.bottom - rr.top) },
    tab: !root.querySelector('.n2-side-tab').hidden,
    title: root.querySelector('.n2-sheet-body h3')?.textContent ?? null,
    zoom: map ? +map.getZoom().toFixed(2) : null,
    route: !!map?.getLayer('n2-route-line'),
    isDir: root.classList.contains('is-dir')
  }
})

try {
  const p = await boot()
  // Record every MapLibre map made, so we can tell whether the one in Maps survives a turn.
  await p.evaluate(() => {
    const Base = window.maplibregl.Map
    window.__maps = []
    window.maplibregl.Map = class extends Base { constructor (...a) { super(...a); window.__maps.push(this); window.__n2map = this; if (!window.__n2first) window.__n2first = this } }
  })
  await p.evaluate(async () => {
    await PHONE.open(); await PHONE.mainView.unlockAndShow()
    await PHONE.mainView.openApp('vtm-chronicle-phone-map')
  })
  await p.waitForFunction(() => document.querySelector('#vtm-phone-frame .n2 .maplibregl-canvas'), null, { timeout: 15000 })
  await settle(p, 900)
  let s = await state(p)
  ok(s.sameMap, 'reached the Maps MapLibre instance')
  eq([s.orient, s.wide], [null, false], 'upright by default, no side panel')

  // Open a place card (peek) the way a shared location does, then turn.
  await p.evaluate(() => PHONE.mainView.openApp('vtm-chronicle-phone-map', { focus: { lat: 36.1214, lng: -115.1694, label: 'The Velvet Vein' } }))
  await settle(p, 1400)
  // Opening an app again builds a fresh screen; from here on the map must never be rebuilt.
  await p.evaluate(() => { window.__n2first = window.__n2map; window.__maps = [window.__n2map] })
  s = await state(p)
  eq([s.sheetState, s.title], ['peek', 'The Velvet Vein'], 'upright: the place card is a peek sheet')
  const zoomBefore = s.zoom
  await shot(p, 'maps-upright-card')

  await p.click('#vtm-phone-frame [data-action="phone-rotate"]')
  await settle(p, 900)
  s = await state(p)
  eq([s.orient, s.appWide], ['wide', '1'], 'Maps has its own wide layout')
  ok(s.sameMap, 'same MapLibre map after the turn (not rebuilt)')
  ok(Math.abs(s.canvasW - s.rootW) <= 2, `canvas resized to the wide screen (${s.canvasW} vs ${s.rootW})`)
  ok(s.wide && s.sideOpen, 'card is now a side panel')
  eq(s.title, 'The Velvet Vein', 'same place card kept')
  eq(s.sheetState, 'peek', 'sheet state kept for turning back')
  ok(s.sheetBox.left === 0 && s.sheetBox.top === 0 && s.sheetBox.h === s.rootH, `panel runs the full height on the left (${JSON.stringify(s.sheetBox)})`)
  ok(s.sheetBox.w / s.rootW >= 0.3 && s.sheetBox.w / s.rootW <= 0.36, `panel is about a third of the screen (${s.sheetBox.w}/${s.rootW})`)
  ok(Math.abs(s.zoom - zoomBefore) < 0.01, `camera zoom kept (${zoomBefore} -> ${s.zoom})`)
  ok(s.tab, 'fold tab shows on the panel edge')
  const pad = await p.evaluate(() => {
    const m = window.__n2map
    const pt = m.project([-115.1694, 36.1214])
    const root = document.querySelector('#vtm-phone-frame .n2').getBoundingClientRect()
    return { x: Math.round(pt.x), w: Math.round(root.width) }
  })
  ok(pad.x > s.sheetBox.w, `selected place sits on the map beside the panel (x=${pad.x}, panel ${s.sheetBox.w})`)
  // The panel doesn't drag like a sheet: a wheel scrolls it and leaves the state alone.
  await p.mouse.move(...await p.locator('#vtm-phone-frame .n2-sheet').boundingBox().then(b => [b.x + b.width / 2, b.y + b.height / 2]))
  await p.mouse.wheel(0, 300)
  await settle(p, 400)
  eq((await state(p)).sheetState, 'peek', 'wheel over the panel does not change the sheet state')
  // Search box and chips: search on top of the panel, chips along the map.
  const top = await p.evaluate(() => {
    const q = document.querySelector('#vtm-phone-frame .n2-search').getBoundingClientRect()
    const c = document.querySelector('#vtm-phone-frame .n2-chips').getBoundingClientRect()
    const r = document.querySelector('#vtm-phone-frame .n2').getBoundingClientRect()
    return { qr: Math.round(q.right - r.left), cl: Math.round(c.left - r.left), ct: Math.round(c.top - r.top), op: getComputedStyle(document.querySelector('#vtm-phone-frame .n2-chips')).opacity }
  })
  ok(top.qr <= s.sheetBox.w && top.cl > top.qr && top.ct < 30 && top.op === '1', `search over the panel, chips along the map (${JSON.stringify(top)})`)
  await shot(p, 'maps-wide-card')

  // Fold the panel away and back.
  await p.click('#vtm-phone-frame .n2-side-tab')
  await settle(p, 450)
  s = await state(p)
  ok(s.collapsed && !s.sideOpen && s.sheetBox.left < -s.sheetBox.w * 0.9, 'tab folds the panel away')
  ok(s.tab, 'tab stays to bring it back')
  await shot(p, 'maps-wide-folded')
  await p.click('#vtm-phone-frame .n2-side-tab')
  await settle(p, 450)
  s = await state(p)
  ok(!s.collapsed && s.sideOpen && s.sheetBox.left === 0, 'tab brings it back')

  // Turn back: the same bottom sheet in the same state.
  await p.click('#vtm-phone-frame [data-action="phone-rotate"]')
  await settle(p, 900)
  s = await state(p)
  ok(s.orient == null && !s.wide && s.sameMap, 'upright again, same map')
  eq([s.sheetState, s.title], ['peek', 'The Velvet Vein'], 'same peek card upright')
  ok(s.sheetBox.left === 0 && s.sheetBox.w === s.rootW && s.sheetBox.top > s.rootH * 0.5 && s.sheetBox.top < s.rootH - 60 && s.sheetBox.bottom >= s.rootH, `bottom sheet again, full width (${JSON.stringify(s.sheetBox)} in ${s.rootW}x${s.rootH})`)
  ok(!s.tab, 'no fold tab upright')

  // Directions, then turn repeatedly while the route is up. The player stands at Caesars.
  await p.evaluate(() => { PHONE.getLocation = () => ({ lat: 36.1162, lng: -115.1745, label: 'Caesars Palace' }) })
  await p.locator('#vtm-phone-frame .n2-sheet .n2-btn', { hasText: 'Directions' }).first().click()
  await p.waitForFunction(() => window.__n2map?.getLayer('n2-route-line'), null, { timeout: 10000 })
  await settle(p, 800)
  s = await state(p)
  ok(s.isDir && s.route, 'directions open with a route upright')
  for (let i = 0; i < 4; i++) {
    await p.click('#vtm-phone-frame [data-action="phone-rotate"]')
    await settle(p, 700)
    s = await state(p)
    ok(s.sameMap && s.isDir && s.route, `turn ${i + 1}: same map, directions and route kept`)
  }
  await p.click('#vtm-phone-frame [data-action="phone-rotate"]')
  await settle(p, 800)
  s = await state(p)
  ok(s.wide && s.sideOpen && s.isDir, 'directions card is the side panel sideways')
  const route = await p.evaluate(() => {
    const m = window.__n2map
    const src = m.getSource('n2-route')
    const r = document.querySelector('#vtm-phone-frame .n2').getBoundingClientRect()
    const panel = document.querySelector('#vtm-phone-frame .n2-sheet').getBoundingClientRect().width
    const ends = [[-115.1745, 36.1162], [-115.1694, 36.1214]].map(c => m.project(c))
    return { panel: Math.round(panel), xs: ends.map(e => Math.round(e.x)), w: Math.round(r.width), src: !!src }
  })
  ok(route.xs.every(x => x > route.panel && x < route.w), `route framed beside the panel (${JSON.stringify(route)})`)
  await shot(p, 'maps-wide-directions')

  // Huge size: the panel still takes about a third, the route stays.
  await p.evaluate(async () => { await PHONE.setWideSizeKey('huge') })
  await settle(p, 900)
  s = await state(p)
  ok(s.sameMap && s.route && s.sideOpen, 'Huge: same map, route and panel')
  ok(s.sheetBox.w / s.rootW >= 0.28 && s.sheetBox.w / s.rootW <= 0.36, `Huge: panel about a third (${s.sheetBox.w}/${s.rootW})`)
  await shot(p, 'maps-huge-directions')
  await p.evaluate(async () => { await PHONE.setWideSizeKey('large') })
  await settle(p, 600)

  // Classic Maps has no wide layout: the phone-width column.
  await p.evaluate(async () => {
    await game.settings.set('vtm-chronicle-phone-map', 'classicMap', true)
    await PHONE.mainView.openApp('vtm-chronicle-phone')
    await PHONE.mainView.goHome?.()
    await PHONE.mainView.openApp('vtm-chronicle-phone-map')
  })
  await settle(p, 800)
  eq(await p.evaluate(() => document.querySelector('#vtm-phone-frame').dataset.appWide), '0', 'classic Maps uses the phone-width column')

  await p.close()
  const real = errors.filter(e => !/maplibre|tile|style|Geoapify|AbortError|signal is aborted/i.test(e))
  eq(real, [], 'no page errors')
  console.log(`maps-wide-smoke: ${passed} checks passed`)
} catch (err) {
  console.error(err)
  console.error('page errors:', errors)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
