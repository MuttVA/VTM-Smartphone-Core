// Nocturne Maps 2.0 browser smoke test: Playwright + Foundry stand-ins (not Foundry).
//   node tests/browser/nocturne2-smoke.mjs [outDir]
// Every network service is answered locally: the vector style (a small stand-in with streets and
// 3D blocks), Geoapify, Photon, Nominatim, Overpass and the OSRM routers.
// FA_DIR=<path to @fortawesome/fontawesome-free> draws the icons in screenshots.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { STUBS } from './foundry-stubs.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'nocturne2-smoke'))
fs.mkdirSync(OUT, { recursive: true })
const FA_DIR = process.env.FA_DIR

let fails = 0
const ok = (cond, what) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) fails++ }

const lang = JSON.parse(fs.readFileSync(path.join(ROOT, 'vtm-chronicle-phone-map/lang/en.json'), 'utf8'))
const CAESARS = { lat: 36.1162, lng: -115.1745 }
const FREMONT = { lat: 36.1707, lng: -115.1446 }
const BELLAGIO = { lat: 36.1126, lng: -115.1767 }
const now = Date.now()
const here = (p, label, at = now - 600e3) => ({ 'vtm-chronicle-phone': { here: { ...p, label, at } } })
const users = [
  { id: 'gm', name: 'Storyteller', isGM: true, active: true },
  { id: 'u1', name: 'Eki', isGM: false, characterId: 'a1', flags: here(CAESARS, 'Caesars Palace') },
  { id: 'u2', name: 'Sam', isGM: false, characterId: 'a2', flags: here(FREMONT, 'Fremont Street Experience') },
  { id: 'u3', name: 'Bri', isGM: false, characterId: 'a3' }
]
const actors = [
  { id: 'a1', name: 'Mara Vex', type: 'vampire', hasPlayerOwner: true, img: '', system: { disciplines: { celerity: { value: 3 } } } },
  { id: 'a2', name: 'Dez', type: 'vampire', hasPlayerOwner: true, img: '', system: { disciplines: {} } },
  { id: 'a3', name: 'Lou', type: 'vampire', hasPlayerOwner: true, img: '', system: { disciplines: {} } },
  { id: 'c1', name: 'The Night Shift', type: 'group', members: ['a1'] },
  { id: 's1', name: 'Vincent Moreau', type: 'vampire', hasPlayerOwner: false, img: '', system: { disciplines: {} } }
]
const item = (id, o) => ({ id, type: 'marker', label: id, description: '', createdAt: 1, updatedAt: 1, ...o })
const store = (owner, items, extra = {}) => ({
  name: owner === 'gm' ? 'Chronicle Map' : `Map pins: ${owner}`,
  ownership: { default: 2 },
  flags: { 'vtm-chronicle-phone-map': { isMapStore: true, owner, items: Object.fromEntries(items.map(i => [i.id, i])), ...extra } }
})
const journals = [
  store('gm', [
    item('Elysium: the Neon Boneyard', { lat: 36.1767, lng: -115.1355, kind: 'elysium', color: '#c9a24a', vis: 'public', creatorUserId: 'gm', address: '770 Las Vegas Blvd N' }),
    item('The Velvet Vein', { lat: 36.1214, lng: -115.1694, kind: 'nightlife', color: '#e0428e', vis: 'public', creatorUserId: 'gm', description: 'Members-only bar under the Linq' })
  ], { version: 5, defaultView: { lat: 36.14, lng: -115.16, zoom: 13 } }),
  store('u1', [item('My haven', { lat: 36.1350, lng: -115.1600, kind: 'haven', vis: 'private', creatorUserId: 'u1', creatorActorId: 'a1' })]),
  store('u2', []),
  store('u3', [])
]
const world = (me) => ({ me, lang, users, actors, journals })

function hav (a, b) {
  const R = 6371008.8; const r = d => d * Math.PI / 180
  const s = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

// A small stand-in for OpenFreeMap's Liberty style: background, a street grid, blocks with 3D height.
function standInStyle () {
  const lines = []
  for (let i = -8; i <= 8; i++) {
    lines.push({ type: 'Feature', properties: { k: i % 4 === 0 ? 'major' : 'minor' }, geometry: { type: 'LineString', coordinates: [[-115.25, 36.14 + i * 0.008], [-115.08, 36.14 + i * 0.008]] } })
    lines.push({ type: 'Feature', properties: { k: i % 4 === 0 ? 'major' : 'minor' }, geometry: { type: 'LineString', coordinates: [[-115.165 + i * 0.01, 36.06], [-115.165 + i * 0.01, 36.22]] } })
  }
  lines.push({ type: 'Feature', properties: { k: 'motorway' }, geometry: { type: 'LineString', coordinates: [[-115.19, 36.05], [-115.183, 36.12], [-115.16, 36.19], [-115.15, 36.23]] } })
  const blocks = []
  for (let x = -6; x < 6; x++) {
    for (let y = -6; y < 6; y++) {
      const lng = -115.165 + x * 0.01 + 0.0015
      const lat = 36.14 + y * 0.008 + 0.0012
      blocks.push({ type: 'Feature', properties: { h: ((x * 7 + y * 13) % 5 + 1) * 18 }, geometry: { type: 'Polygon', coordinates: [[[lng, lat], [lng + 0.006, lat], [lng + 0.006, lat + 0.005], [lng, lat + 0.005], [lng, lat]]] } })
    }
  }
  return {
    version: 8,
    sources: {
      roads: { type: 'geojson', data: { type: 'FeatureCollection', features: lines } },
      blocks: { type: 'geojson', data: { type: 'FeatureCollection', features: blocks } }
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f4f1ea' } },
      { id: 'landuse_residential', type: 'fill', source: 'blocks', paint: { 'fill-color': '#ebe7df' } },
      { id: 'water', type: 'background', paint: { 'background-opacity': 0 } },
      { id: 'road_minor_casing', type: 'line', source: 'roads', filter: ['==', ['get', 'k'], 'minor'], paint: { 'line-color': '#d6d2c8', 'line-width': 5 } },
      { id: 'road_minor', type: 'line', source: 'roads', filter: ['==', ['get', 'k'], 'minor'], paint: { 'line-color': '#ffffff', 'line-width': 3.5 } },
      { id: 'road_trunk_primary', type: 'line', source: 'roads', filter: ['==', ['get', 'k'], 'major'], paint: { 'line-color': '#fde6a6', 'line-width': 6 } },
      { id: 'road_motorway', type: 'line', source: 'roads', filter: ['==', ['get', 'k'], 'motorway'], paint: { 'line-color': '#f9c46b', 'line-width': 8 } },
      { id: 'building-3d', type: 'fill-extrusion', source: 'blocks', minzoom: 13, paint: { 'fill-extrusion-color': '#e0dcd4', 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 0.85 } }
    ]
  }
}

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] })

/** At a narrow phone width, every sideways row that overflows must scroll with a mouse wheel. */
async function sidewaysAudit (page, where) {
  await page.setViewportSize({ width: 300, height: 760 })
  await page.waitForTimeout(400)
  const rows = await page.evaluate(() => [...document.querySelectorAll('.n2-chips, .n2-people, .n2-actions, .n2-modes')]
    .map((r, i) => { r.dataset.audit = i; const b = r.getBoundingClientRect(); return { i, cls: r.className.split(' ')[0], over: r.scrollWidth > r.clientWidth + 1, vis: b.width > 0 && b.height > 0 && getComputedStyle(r).opacity !== '0', x: b.x + b.width / 2, y: b.y + b.height / 2 } }))
  for (const r of rows.filter(r => r.vis && r.over)) {
    await page.mouse.move(r.x, r.y)
    await page.mouse.wheel(0, 200)
    await page.waitForTimeout(450)
    const left = await page.evaluate((i) => { const e = document.querySelector(`[data-audit="${i}"]`); const v = e.scrollLeft; e.scrollTo({ left: 0, behavior: 'instant' }); return v }, r.i)
    ok(left > 20, `${where}: the ${r.cls} row is too wide at phone width and the wheel scrolls it`)
  }
  const clipped = await page.evaluate(() => {
    const root = document.querySelector('.n2').getBoundingClientRect()
    const rowSel = '.n2-chips, .n2-people, .n2-actions, .n2-modes'
    return [...document.querySelectorAll('.n2 *')].filter(e => {
      if (e.closest(rowSel) || e.closest('.maplibregl-marker, .maplibregl-canvas-container, .maplibregl-ctrl')) return false
      const b = e.getBoundingClientRect()
      return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden' && (b.right > root.right + 1 || b.left < root.left - 1) && b.top < root.bottom && b.bottom > root.top
    }).map(e => e.className.toString().split(' ')[0] || e.tagName).slice(0, 12)
  })
  const cut = await page.evaluate(() => [...document.querySelectorAll('.n2 *')].filter(e => {
    const cs = getComputedStyle(e)
    return cs.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && !e.closest('[title]')
  }).map(e => e.className.toString().split(' ')[0] + ': ' + e.textContent.trim().slice(0, 40)))
  if (cut.length) console.log(`     ${where}: cut short with no tooltip: ${cut.join(' | ')}`)
  if (clipped.length) console.log(`     ${where}: past the screen edge: ${[...new Set(clipped)].join(', ')}`)
  console.log(`     ${where}: rows ${rows.filter(r => r.vis).map(r => r.cls + (r.over ? ' (overflows)' : '')).join(', ') || 'none'}`)
  await page.setViewportSize({ width: 400, height: 760 })
  await page.waitForTimeout(300)
}

async function open (scenario, { key = 'test-key', look = 'light', prefs = {} } = {}) {
  const page = await browser.newPage({ viewport: { width: 400, height: 760 }, deviceScaleFactor: 2 })
  const errors = []
  const calls = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()) })
  await page.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const json = (body) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
    if (url.hostname === 'tiles.openfreemap.org') { calls.push(['style', url.pathname]); return json(standInStyle()) }
    if (url.hostname === 'server.arcgisonline.com') return route.fulfill({ status: 404, body: '' })
    if (url.hostname === 'api.geoapify.com') {
      calls.push(['geoapify', url.pathname, url.search])
      const p = url.pathname
      const text = (url.searchParams.get('text') ?? '').toLowerCase()
      if (p.includes('/geocode/autocomplete') || p.includes('/geocode/search')) {
        if (text.startsWith('1600 commerce')) {
          return json({ results: [{ lat: 36.155, lon: -115.152, street: 'South Commerce Street', city: 'Las Vegas', state_code: 'NV', postcode: '89102', result_type: 'street', rank: { confidence: 0.6, match_type: 'match_by_street' }, place_id: 's1', address_line1: 'South Commerce Street' }] })
        }
        if (text.startsWith('3570')) {
          return json({ results: [{ lat: 36.1162, lon: -115.1745, housenumber: '3570', street: 'South Las Vegas Boulevard', city: 'Paradise', state_code: 'NV', postcode: '89109', result_type: 'building', rank: { confidence: 1, match_type: 'full_match' }, place_id: 'b1', address_line1: '3570 South Las Vegas Boulevard' }] })
        }
        return json({ results: [] })
      }
      if (p.includes('/geocode/reverse')) {
        return json({ results: [{ lat: Number(url.searchParams.get('lat')), lon: Number(url.searchParams.get('lon')), housenumber: '3655', street: 'South Las Vegas Boulevard', city: 'Las Vegas', state_code: 'NV', postcode: '89109', result_type: 'building', rank: { confidence: 1, match_type: 'full_match' }, place_id: 'r1' }] })
      }
      if (p.includes('/v2/places')) {
        const cats = url.searchParams.get('categories') ?? ''
        if (cats.includes('fuel')) {
          return json({ features: [
            { properties: { name: 'Terrible Herbst', lat: 36.118, lon: -115.170, categories: ['service.vehicle.fuel'], housenumber: '3550', street: 'Koval Lane', city: 'Las Vegas', state_code: 'NV', place_id: 'f1' } },
            { properties: { brand: '7-Eleven', lat: 36.125, lon: -115.165, categories: ['service.vehicle.fuel', 'commercial.convenience'], place_id: 'f2' } }
          ] })
        }
        return json({ features: [] })
      }
      if (p.includes('/v2/place-details')) {
        return json({ features: [{ properties: { opening_hours: '24/7', contact: { phone: '+1 702-555-0100' }, website: 'https://terribleherbst.com' } }] })
      }
      if (p.includes('/v1/routing')) {
        const [a, b] = url.searchParams.get('waypoints').split('|').map(s => s.split(',').map(Number))
        const from = { lat: a[0], lng: a[1] }; const to = { lat: b[0], lng: b[1] }
        const walk = url.searchParams.get('mode') === 'walk'
        const dist = hav(from, to) * 1.3
        return json({ features: [{ properties: { distance: dist, time: dist / (walk ? 1.4 : 11), legs: [{ steps: [{ instruction: { text: 'Head east on Flamingo Road' }, distance: dist * 0.4, time: 1 }, { instruction: { text: 'Turn left onto South Las Vegas Boulevard' }, distance: dist * 0.6, time: 1 }, { instruction: { text: 'You have arrived at your destination, on the right' }, distance: 0, time: 0 }] }] }, geometry: { type: 'MultiLineString', coordinates: [[[from.lng, from.lat], [to.lng, from.lat], [to.lng, to.lat]]] } }] })
      }
      return route.fulfill({ status: 404, body: '' })
    }
    if (url.hostname === 'photon.komoot.io') {
      calls.push(['photon', url.search])
      const q = url.searchParams.get('q').toLowerCase()
      const feats = q.startsWith('bell')
        ? [{ geometry: { coordinates: [BELLAGIO.lng, BELLAGIO.lat] }, properties: { osm_type: 'N', osm_id: 123, osm_key: 'tourism', osm_value: 'hotel', name: 'Bellagio', housenumber: '3600', street: 'South Las Vegas Boulevard', city: 'Las Vegas', state: 'Nevada', postcode: '89109', type: 'house' } },
            { geometry: { coordinates: [-115.1760, 36.1130] }, properties: { osm_type: 'N', osm_id: 124, osm_key: 'amenity', osm_value: 'restaurant', name: 'Bellagio Buffet', city: 'Las Vegas', state: 'Nevada', type: 'house' } }]
        : q.startsWith('1600 commerce')
          ? [{ geometry: { coordinates: [-115.1525, 36.1555] }, properties: { osm_key: 'highway', osm_value: 'secondary', name: 'South Commerce Street', city: 'Las Vegas', state: 'Nevada', type: 'street' } }]
          : []
      return json({ features: feats })
    }
    if (url.hostname === 'nominatim.openstreetmap.org') return json(url.pathname.includes('reverse') ? { lat: url.searchParams.get('lat'), lon: url.searchParams.get('lon'), display_name: 'Somewhere', address: { road: 'Koval Lane', city: 'Las Vegas' } } : [])
    if (url.hostname.startsWith('overpass')) {
      const ql = new URLSearchParams(req.postData() ?? '').get('data') ?? ''
      calls.push(['overpass', ql])
      if (ql.includes('bus_stop')) return json({ elements: [{ type: 'node', id: 7, lat: Number(ql.match(/around:\d+,([-\d.]+)/)[1]) + 0.001, lon: Number(ql.match(/around:\d+,[-\d.]+,([-\d.]+)/)[1]), tags: { highway: 'bus_stop', name: 'Las Vegas Blvd & Flamingo' } }] })
      if (ql.includes('node(123)')) return json({ elements: [{ type: 'node', id: 123, tags: { tourism: 'hotel', name: 'Bellagio', opening_hours: '24/7', phone: '+1 702-693-7111', website: 'https://bellagio.mgmresorts.com' } }] })
      return json({ elements: [] })
    }
    if (url.hostname === 'routing.openstreetmap.de' || url.hostname === 'router.project-osrm.org') return route.fulfill({ status: 503, body: '' })
    if (url.hostname === 'fa.test' && FA_DIR) {
      const p = path.join(FA_DIR, url.pathname)
      if (!fs.existsSync(p)) return route.fulfill({ status: 404, body: '' })
      return route.fulfill({ contentType: p.endsWith('.css') ? 'text/css' : 'font/woff2', body: fs.readFileSync(p) })
    }
    if (url.hostname === 'foundry.test') {
      const p = path.join(ROOT, decodeURIComponent(url.pathname).replace(/^\/modules\//, '/'))
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head></head><body></body></html>' })
      if (!fs.existsSync(p)) return route.fulfill({ status: 404, body: '' })
      const type = p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.png') ? 'image/png' : 'text/plain'
      return route.fulfill({ contentType: type, body: fs.readFileSync(p) })
    }
    return route.fulfill({ status: 404, body: '' })
  })
  await page.goto('http://foundry.test/')
  for (const css of ['vtm-chronicle-core/styles/chronicle-ui.css', 'vtm-chronicle-phone/styles/phone.css', 'vtm-chronicle-phone-map/lib/maplibre/maplibre-gl.css', 'vtm-chronicle-phone-map/styles/map.css', 'vtm-chronicle-phone-map/styles/nocturne2.css']) {
    await page.addStyleTag({ url: `/${css}` }).catch(() => {})
  }
  if (FA_DIR) await page.addStyleTag({ url: 'http://fa.test/css/all.min.css' }).catch(() => {})
  await page.addStyleTag({ content: 'body{margin:0;background:#0b0b0d;font-family:system-ui} #frame{position:absolute;left:40px;top:30px;width:310px;height:660px;border-radius:42px;overflow:hidden;background:#000;box-shadow:0 0 0 9px #1b1b1d,0 0 0 11px #3a3a3e} #content{position:absolute;inset:0;display:flex;flex-direction:column}' })
  await page.evaluate(`window.SCENARIO = ${JSON.stringify(scenario)}`)
  await page.addScriptTag({ content: STUBS })
  await page.addScriptTag({ content: `foundry.applications.api.DialogV2.wait = async (o) => { LOG.push(['wait', o.window.title]); return window.DIALOG_ANSWER ?? null }` })
  await page.addScriptTag({ url: '/vtm-chronicle-phone-map/lib/leaflet/leaflet.js' })
  await page.addScriptTag({ url: '/vtm-chronicle-phone-map/lib/maplibre/maplibre-gl.js' })
  await page.addScriptTag({ type: 'module', url: '/vtm-chronicle-phone-map/scripts/map.js' })
  await page.waitForFunction(() => window.Hooks && window.maplibregl)
  await page.waitForTimeout(150)
  await page.evaluate(async ({ key, look, prefs }) => {
    Hooks.callAll('init')
    // 1.4.0: no setting needed, 2.0 is the default
    await game.settings.set('vtm-chronicle-phone-map', 'geoapifyKey', key)
    await game.settings.set('vtm-chronicle-phone-map', 'prefs2', { look, ...prefs })
    const phone = {
      registerApp: (app) => { window.APP = app },
      portraitOf: () => '',
      getLocation: (u) => { const h = u.getFlag('vtm-chronicle-phone', 'here'); return h && Number.isFinite(h.lat) ? h : null },
      isOffGrid: () => false,
      isSharingLocation: (u) => !!u.getFlag('vtm-chronicle-phone', 'shareLocation'),
      activeSOS: () => null
    }
    Hooks.callAll('vtm-chronicle-phone.ready', phone)
    await new Promise(r => setTimeout(r, 200))
    const frame = document.createElement('div')
    frame.id = 'frame'
    const content = document.createElement('div')
    content.id = 'content'
    frame.append(content)
    document.body.append(frame)
    const me = game.user
    await window.APP.render(content, { user: me, actor: me.character, isNpcPhone: false, params: {}, openApp: () => {} })
    window.APP_HOST = (await import('/vtm-chronicle-phone-map/scripts/v2/app.js')).host()
  }, { key, look, prefs })
  await page.waitForFunction(() => document.querySelector('.maplibregl-canvas'), null, { timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(1200)
  return { page, errors, calls }
}

const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), clip: { x: 20, y: 10, width: 350, height: 700 } })
const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? '', sel)
const sheetState = (page) => page.evaluate(() => document.querySelector('.n2-sheet').dataset.state)
const flagOf = (page, userId) => page.evaluate((id) => game.users.get(id).flags['vtm-chronicle-phone']?.here ?? null, userId)
const typeSearch = async (page, q, wait = 700) => { await page.click('.n2-q'); await page.fill('.n2-q', q); await page.waitForTimeout(wait) }

// ---- 1. a player: the map, search, a place card, the sheet sizes, directions, Go asks the GM
{
  const { page, errors, calls } = await open(world('u1'))
  await shot(page, '01-map')
  ok(await page.evaluate(() => !!document.querySelector('.n2 .maplibregl-canvas')), 'MapLibre map drawn')
  ok(calls.some(c => c[0] === 'style' && c[1].includes('liberty')), 'OpenFreeMap Liberty style loaded')
  ok(await page.evaluate(() => document.querySelectorAll('.n2-me-dot').length === 1), 'my blue dot')
  ok(await page.evaluate(() => [...document.querySelectorAll('.n2-person-name')].map(e => e.textContent).join() === 'Dez'), "Dez's face on the map")
  ok(await page.evaluate(() => document.querySelectorAll('.n2-chip').length >= 10), 'category chips')
  {
    const box = await page.$('.n2-chips')
    const bb = await box.boundingBox()
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2)
    await page.mouse.wheel(0, 240)
    await page.waitForTimeout(500)
    ok(await page.evaluate(() => document.querySelector('.n2-chips').scrollLeft > 50), 'mouse wheel scrolls the chip row sideways')
    await page.mouse.move(bb.x + bb.width - 20, bb.y + bb.height / 2)
    await page.mouse.down()
    await page.mouse.move(bb.x + bb.width - 400, bb.y + bb.height / 2, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(200)
    ok(await page.evaluate(() => document.querySelector('.n2-chips').scrollLeft > 200 && !document.querySelector('.n2-chip.is-on')), 'drag scrolls the chip row and does not pick a chip')
    await page.evaluate(() => document.querySelector('.n2-chips').scrollTo({ left: 0, behavior: 'instant' }))
    await page.waitForTimeout(100)
  }
  ok(await page.evaluate(() => document.querySelectorAll('.n2-saved').length === 3), 'saved places and chronicle pins on the map (2 GM + my haven)')
  ok(!(await page.evaluate(() => !!document.querySelector('.nm-nav, .nm-sheet, .vtm-map-canvas'))), 'none of the 1.0 screen is left')

  await page.click('.n2-q')
  await page.waitForTimeout(200)
  ok((await text(page, '.n2-panel')).includes('People') && (await text(page, '.n2-panel')).includes('Your places'), 'empty search shows people and your places (no tab bar)')
  await shot(page, '02-search-idle')
  await sidewaysAudit(page, 'search')
  await typeSearch(page, 'bell')
  await shot(page, '03-search')
  const rows = await page.evaluate(() => [...document.querySelectorAll('.n2-panel .n2-row')].map(r => r.textContent))
  ok(rows[0]?.includes('Bellagio') && /mi|ft/.test(rows[0]), `names come from the free search, with distance (${rows[0]})`)
  ok(calls.some(c => c[0] === 'geoapify' && c[1].includes('autocomplete') && c[2].includes('filter=rect') && c[2].includes('bias=proximity')), 'Geoapify asked too, bounded to the city and biased to me')
  await page.click('.n2-panel .n2-row')
  await page.waitForTimeout(700)
  await shot(page, '04-place-peek')
  ok(await sheetState(page) === 'peek', 'the place card opens small (peek)')
  await sidewaysAudit(page, 'place card')
  const peekH = await page.evaluate(() => getComputedStyle(document.querySelector('.n2')).getPropertyValue('--n2-sheet'))
  ok(parseInt(peekH) < 200, `peek is a strip, not half the screen (${peekH})`)
  ok((await text(page, '.n2-sheet')).includes('Bellagio') && (await text(page, '.n2-sheet')).includes('Hotel'), 'card: name and category')
  ok(/\d+ min/.test(await text(page, '.n2-btn.is-primary')), `travel time on the Directions button (${await text(page, '.n2-btn.is-primary')})`)
  ok(await page.evaluate(() => document.querySelectorAll('.n2-pin').length === 1), 'red pin')
  ok(await page.evaluate(() => [...document.querySelectorAll('.maplibregl-marker')].every(m => getComputedStyle(m).position === 'absolute')), 'markers stay where MapLibre puts them (absolute)')
  ok((await text(page, '.n2-sheet')).includes('Open 24 hours') && (await text(page, '.n2-sheet')).includes('bellagio.mgmresorts.com'), 'details: hours, website')

  await page.click('.n2-grab')
  await page.waitForTimeout(400)
  ok(await sheetState(page) === 'half', 'tap the handle: half')
  await shot(page, '05-place-half')
  // drag up to full, then down to dismiss
  const box = await page.locator('.n2-grab').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + 4)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y - 200, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(400)
  ok(await sheetState(page) === 'full', 'drag up: full')

  // Approximate results are marked, never passed off as exact
  await page.click('.n2-close')
  await page.waitForTimeout(300)
  await typeSearch(page, '1600 commerce')
  const approxRow = await page.evaluate(() => document.querySelector('.n2-panel .n2-row')?.textContent ?? '')
  ok(approxRow.includes('Approx.'), `street-only result marked Approx. (${approxRow})`)
  await page.click('.n2-panel .n2-row')
  await page.waitForTimeout(500)
  ok(await page.evaluate(() => !!document.querySelector('.n2-pin.is-approx')) && (await text(page, '.n2-sheet')).includes('Approximate location'), 'yellow pin and an "Approximate location" note')
  await shot(page, '06-approx')

  // Exact address with Enter
  await page.click('.n2-close')
  await typeSearch(page, '3570 las vegas blvd', 100)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  ok((await text(page, '.n2-sheet h3')).includes('3570 South Las Vegas Boulevard') && !(await page.evaluate(() => !!document.querySelector('.n2-pin.is-approx'))), 'Enter picks the exact address')
  ok(calls.some(c => c[0] === 'geoapify' && c[1].includes('/geocode/search')), 'Enter runs the full geocoder')

  // A chip
  await page.click('.n2-close')
  await page.waitForTimeout(200)
  await page.click('.n2-chip[data-chip="gas"]')
  await page.waitForTimeout(1200)
  await shot(page, '07-chip-gas')
  ok(await page.evaluate(() => document.querySelectorAll('.n2-poi').length === 2), 'gas stations on the map')
  ok((await text(page, '.n2-sheet')).includes('Terrible Herbst') && (await text(page, '.n2-sheet')).includes('2 nearby'), 'and listed in the sheet')
  ok(calls.some(c => c[0] === 'geoapify' && c[1] === '/v2/places' && c[2].includes('service.vehicle.fuel')), 'Geoapify Places asked for fuel')
  await page.click('.n2-sheet .n2-row')
  await page.waitForTimeout(800)
  ok((await text(page, '.n2-sheet')).includes('702-555-0100'), 'a chip place opens with details (phone)')

  // Directions
  await page.click('.n2-btn.is-primary')
  await page.waitForTimeout(1500)
  await shot(page, '08-directions')
  await sidewaysAudit(page, 'directions')
  const modes = await page.evaluate(() => [...document.querySelectorAll('.n2-mode')].map(b => b.title + ':' + b.textContent))
  ok(modes.length === 4 && modes.filter(m => /\d+ min|\d+ hr|–/.test(m)).length === 4, `Car, Bus, Walk, Celerity (${modes.join(' | ')})`)
  ok(await page.evaluate(() => !!window.maplibregl && document.querySelector('.n2-route-start') !== null), 'route start marker')
  ok((await text(page, '.n2-sheet')).includes('Turn left onto South Las Vegas Boulevard'), 'steps from Geoapify')
  ok((await text(page, '.n2-sheet')).includes('Arrive'), 'arrival time')
  await page.click('.n2-mode.is-celerity')
  await page.waitForTimeout(300)
  await shot(page, '09-celerity')
  ok((await text(page, '.n2-sheet')).includes('Celerity ●●●'), 'Celerity 3 dots')
  await page.click('.n2-dir .n2-btn.is-primary')
  await page.waitForTimeout(300)
  const trip = await page.evaluate(() => game.users.get('u1').flags['vtm-chronicle-phone-map']?.trip ?? null)
  ok(trip && trip.mode === 'celerity' && trip.answer === null, 'player Go asks the Storyteller (trip request saved)')
  ok((await flagOf(page, 'u1')).label === 'Caesars Palace', 'and does not move them yet')

  // Save
  await page.evaluate(() => document.querySelector('.n2-dir .n2-icon').click())
  await page.waitForTimeout(200)
  await typeSearch(page, '3570 las vegas blvd', 100)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  await page.evaluate(() => [...document.querySelectorAll('.n2-sheet .n2-btn')].find(b => b.textContent.includes('Save')).click())
  await page.waitForTimeout(300)
  const mine = await page.evaluate(() => Object.values(game.journal.find(j => j.flags['vtm-chronicle-phone-map'].owner === 'u1').flags['vtm-chronicle-phone-map'].items))
  ok(mine.some(i => i.label === '3570 South Las Vegas Boulevard' && i.vis === 'private'), 'Save: into my own store, only me')
  ok((await text(page, '.n2-sheet')).includes('Saved'), 'button says Saved')

  // Tap an empty spot: dropped pin with the building address
  await page.click('.n2-close')
  await page.waitForTimeout(300)
  await page.mouse.click(200, 420)
  await page.waitForTimeout(900)
  ok((await text(page, '.n2-sheet h3')).includes('3655 South Las Vegas Boulevard'), `tap the map: the building's address (${await text(page, '.n2-sheet h3')})`)
  ok(errors.length === 0, `no page errors ${errors.slice(0, 3).join(' | ')}`)
  await page.close()
}

// ---- 2. the GM: crown panel, Go moves people, trip approval
{
  const { page, errors } = await open(world('gm'), { look: 'night' })
  ok(await page.evaluate(() => document.querySelector('.n2').classList.contains('n2-dark')), 'Night look')
  await shot(page, '10-gm-night')
  await page.click('.n2-me.is-gm')
  await page.waitForTimeout(400)
  ok((await text(page, '.n2-sheet')).includes('Geoapify is on'), 'GM panel shows the key status')
  await shot(page, '11-gm-panel')
  await sidewaysAudit(page, 'GM panel')
  // a player's trip request arrives; the GM starts the trip: a timer on the clock, nobody jumps
  const before = await flagOf(page, 'u2')
  await page.evaluate(() => { window.DIALOG_ANSWER = 'go' })
  await page.evaluate(async () => {
    const u = game.users.get('u2')
    await u.setFlag('vtm-chronicle-phone-map', 'trip', { id: 't1', status: 'asked', to: { lat: 36.1126, lng: -115.1767, label: 'Bellagio' }, from: { lat: 36.1707, lng: -115.1446 }, mode: 'car', duration: 600, distance: 5000, path: [[36.1707, -115.1446], [36.1126, -115.1767]], answer: null })
  })
  await page.waitForTimeout(500)
  const road = await page.evaluate(() => game.users.get('u2').flags['vtm-chronicle-phone-map'].trip)
  ok(road.status === 'road' && road.arriveAt - road.departAt === 600e3, 'GM starts the trip: on the road, arrives in 10 min')
  ok((await flagOf(page, 'u2'))?.label === before?.label, 'Dez has not jumped to Bellagio')
  await page.waitForTimeout(300)
  ok(await page.evaluate(() => !!document.querySelector('.n2-person.is-moving')), 'Dez\'s blip glows while on the road')
  ok(!(await page.evaluate(() => LOG.some(l => l[0] === 'advance'))), 'and the clock did not move')
  await page.click('.n2-me.is-gm')
  await page.waitForTimeout(400)
  const panel = await text(page, '.n2-sheet')
  ok(panel.includes('On the road') && panel.includes('Skip to next arrival'), 'GM panel lists the trip and Skip to next arrival')
  await shot(page, '12-gm-on-the-road')
  // Place on map: someone with no spot yet is listed and can be dropped where the GM taps
  ok(panel.includes('Not on the map yet'), 'GM panel lists someone who is not on the map yet')
  await page.evaluate(() => [...document.querySelectorAll('.n2-trip-line')].find(l => l.textContent.includes('Not on the map yet')).querySelector('.n2-chipbtn').click())
  await page.waitForTimeout(400)
  {
    const mb = await (await page.$('.n2 .maplibregl-canvas')).boundingBox()
    await page.mouse.click(mb.x + mb.width / 2, mb.y + mb.height / 3)
  }
  await page.waitForTimeout(800)
  const put = await flagOf(page, 'u3')
  ok(Number.isFinite(put?.lat) && put?.via === 'gm', `Place on map: Lou is where the GM tapped (${put?.lat?.toFixed?.(4)}, ${put?.label})`)
  await page.click('.n2-me.is-gm')
  await page.waitForTimeout(400)
  await page.evaluate(() => { window.CLOCK = new Date(2024, 5, 14, 23, 10).getTime() })
  const half = await page.evaluate(() => { const p = window.APP_HOST?.peopleList?.().find(x => x.userId === 'u2'); return p ? p.lat : null })
  ok(half === null || (half < 36.1707 && half > 36.1126), `half way, Dez's dot is between the two (${half})`)
  await page.evaluate(async () => { await window.APP_HOST.skipToNextArrival() })
  await page.waitForTimeout(400)
  const landed = await flagOf(page, 'u2')
  ok(landed?.label === 'Bellagio' && landed?.via === 'car', 'Skip to next arrival: the clock moves and Dez lands at Bellagio')
  ok(await page.evaluate(() => LOG.some(l => l[0] === 'advance' && l[1] === 300)), 'the clock moved only the 5 min left')
  // Arrive now: there at once, ahead of the clock
  await page.evaluate(() => { window.DIALOG_ANSWER = 'now' })
  await page.evaluate(async () => {
    const u = game.users.get('u3')
    await u.setFlag('vtm-chronicle-phone-map', 'trip', { id: 't2', status: 'asked', to: { lat: 36.1699, lng: -115.1398, label: 'The Mob Museum' }, mode: 'walk', duration: 1500, distance: 2000, answer: null })
  })
  await page.waitForTimeout(500)
  ok((await flagOf(page, 'u3'))?.label === 'The Mob Museum', 'Arrive now: Lou is there at once')
  const ahead = await page.evaluate(() => window.APP_HOST.peopleList().find(x => x.userId === 'u3')?.ahead)
  ok(ahead === 25, `and is 25 min ahead of the clock (${ahead})`)
  ok(errors.length === 0, `no page errors ${errors.slice(0, 3).join(' | ')}`)
  await page.close()
}

// ---- 2c. the GM: SPCs, riding together, stacks, ETA tags, arrival lines, quick places, hide
{
  const { page, errors } = await open(world('gm'), { look: 'night' })
  await page.evaluate(async () => { await window.APP_HOST.addSpc('s1', 36.1420, -115.1570, 'Sahara Avenue') })
  await page.waitForTimeout(500)
  ok(await page.evaluate(() => !!document.querySelector('.n2-person.is-spc.is-hidden')), 'an SPC is on the map, hidden from players (dimmed for you)')
  await page.click('.n2-me.is-gm')
  await page.waitForTimeout(400)
  let panel = await text(page, '.n2-sheet')
  ok(panel.includes('Vincent Moreau (SPC)') && panel.includes('hidden from players') && panel.includes('Add an SPC') && panel.includes('Riding together') && panel.includes('Quick places'), 'panel: the SPC, Add an SPC, Riding together, Quick places')
  await shot(page, '14-gm-spc-panel')
  await page.evaluate(async () => { await window.APP_HOST.setHidden('a:s1', false) })
  await page.waitForTimeout(300)
  ok(await page.evaluate(() => !!document.querySelector('.n2-person.is-spc') && !document.querySelector('.n2-person.is-spc.is-hidden')), 'Show: the SPC is visible')
  // Ride together: Dez and Lou gather at Dez's spot and show as one stack
  await page.evaluate(async () => { await window.APP_HOST.rideTogether(['u2', 'u3'], "Dez's car") })
  await page.waitForTimeout(600)
  const together = await page.evaluate(() => [game.users.get('u2').flags['vtm-chronicle-phone'].here, game.users.get('u3').flags['vtm-chronicle-phone']?.here])
  ok(together[1] && together[0].lat === together[1].lat && together[0].lng === together[1].lng, 'Ride together: Lou joins Dez at their spot')
  ok(await page.evaluate(() => document.querySelector('.n2-stack.is-group')?.textContent.includes("Dez's car")), 'one stacked blip named "Dez\'s car"')
  await shot(page, '15-stack')
  // A hand move of one moves both
  await page.evaluate(async () => { await window.APP_HOST.setLocationFor('u3', 36.1126, -115.1767, 'Bellagio', { via: 'gm' }) })
  await page.waitForTimeout(300)
  ok(await page.evaluate(() => game.users.get('u2').flags['vtm-chronicle-phone'].here.label === 'Bellagio'), 'moving Lou moves Dez too')
  // One trip for the group, an ETA tag on the stack
  await page.evaluate(async () => { await window.APP_HOST.startTripFor('u2', { to: { lat: 36.1699, lng: -115.1398, label: 'The Mob Museum' }, from: { lat: 36.1126, lng: -115.1767 }, mode: 'car', duration: 900, distance: 7000, path: [[36.1126, -115.1767], [36.1699, -115.1398]] }) })
  await page.waitForTimeout(600)
  const trips = await page.evaluate(() => ['u2', 'u3'].map(id => game.users.get(id).flags['vtm-chronicle-phone-map'].trip))
  ok(trips[0].status === 'road' && trips[1].status === 'road' && trips[0].id === trips[1].id, 'Go for one: the whole group is on the road, one trip')
  ok(await page.evaluate(() => !!document.querySelector('.n2-stack.is-moving .n2-person-eta')), 'the moving stack carries an arrival-time tag')
  await shot(page, '16-group-on-the-road')
  panel = await (async () => { await page.click('.n2-me.is-gm'); await page.waitForTimeout(400); return text(page, '.n2-sheet') })()
  ok(panel.includes('Dez and Lou to The Mob Museum'), 'On the road lists the group once')
  await page.evaluate(async () => { await window.APP_HOST.arriveNow('u3') })
  await page.waitForTimeout(400)
  ok(await page.evaluate(() => ['u2', 'u3'].every(id => game.users.get(id).flags['vtm-chronicle-phone'].here.label === 'The Mob Museum')), 'Arrive now lands the group')
  const wire = await page.evaluate(() => WIRE.filter(w => w.type === 'map.arrived'))
  ok(wire.length === 1 && wire[0].title.startsWith('Dez and Lou arrived at The Mob Museum'), `an arrival line on the Wire (${wire[0]?.title})`)
  // Quick places: star one, then Place uses it
  await page.evaluate(async () => { await window.APP_HOST.toggleQuick({ name: 'The Neon Boneyard', lat: 36.1767, lng: -115.1355, address: '770 Las Vegas Blvd N' }) })
  await page.click('.n2-me.is-gm')
  await page.waitForTimeout(400)
  await page.evaluate(() => [...document.querySelectorAll('.n2-trip-line')].find(l => l.textContent.includes('Vincent')).querySelector('.n2-chipbtn').click())
  await page.waitForTimeout(400)
  ok((await text(page, '.n2-sheet')).includes('Where is Vincent Moreau?') && (await text(page, '.n2-sheet')).includes('The Neon Boneyard'), 'Place offers your quick places')
  await page.evaluate(() => [...document.querySelectorAll('.n2-sheet .n2-row')].find(r => r.textContent.includes('Neon Boneyard')).click())
  await page.waitForTimeout(500)
  ok(await page.evaluate(() => game.settings.get('vtm-chronicle-phone-map', 'spcs').s1.label === 'The Neon Boneyard'), 'one tap: the SPC is at the quick place')
  // Hide a player
  await page.evaluate(async () => { await window.APP_HOST.setHidden('u1', true) })
  ok(await page.evaluate(() => game.users.get('u1').flags['vtm-chronicle-phone-map'].hidden === true), 'Hide sets the player hidden')
  ok(errors.length === 0, `no page errors ${errors.slice(0, 3).join(' | ')}`)
  await page.close()
}

// ---- 2d. a player: hidden people and SPCs stay hidden; Send a place
{
  const { page, errors } = await open(world('u1'))
  await page.evaluate(async () => {
    await game.settings.set('vtm-chronicle-phone-map', 'spcs', { s1: { lat: 36.1707, lng: -115.1446, label: 'Fremont', at: 1, hidden: true } })
    await game.users.get('u2').setFlag('vtm-chronicle-phone-map', 'hidden', true)
  })
  await page.waitForTimeout(400)
  ok(await page.evaluate(() => !document.querySelector('.n2-person.is-spc') && ![...document.querySelectorAll('.n2-person-name')].some(n => n.textContent.includes('Dez'))), 'players do not see a hidden SPC or a hidden player')
  await page.evaluate(async () => { await game.settings.set('vtm-chronicle-phone-map', 'spcs', { s1: { lat: 36.1707, lng: -115.1446, label: 'Fremont', at: 1, hidden: false } }) })
  await page.waitForTimeout(400)
  ok(await page.evaluate(() => !!document.querySelector('.n2-person.is-spc')), 'once shown, players see the SPC')
  await page.evaluate(() => {
    const get = game.modules.get
    game.modules.get = (id) => id === 'vtm-chronicle-phone-messages' ? { active: true, api: { sendPlace: async (...a) => { LOG.push(['sendPlace', ...a]); return { id: 'm' } } } } : get(id)
  })
  await typeSearch(page, 'bell')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  await page.evaluate(() => [...document.querySelectorAll('.n2-sheet .n2-btn')].find(b => b.textContent.includes('Send')).click())
  await page.waitForTimeout(300)
  ok((await text(page, '.n2-sheet')).includes('Dez') && (await text(page, '.n2-sheet')).includes('Lou'), 'Send lists the other characters')
  await page.evaluate(() => [...document.querySelectorAll('.n2-sheet .n2-row')].find(r => r.textContent.includes('Lou')).click())
  await page.waitForTimeout(300)
  const sent = await page.evaluate(() => LOG.find(l => l[0] === 'sendPlace'))
  ok(sent && sent[1] === 'a1' && sent[2] === 'a3' && sent[3].label.includes('Bellagio') && Number.isFinite(sent[3].lat), `Send texts the place from Mara to Lou (${sent?.[3]?.label})`)
  ok(errors.length === 0, `no page errors ${errors.slice(0, 3).join(' | ')}`)
  await page.close()
}

// ---- 2b. a player's own map: blip, a pin with an icon, a stop on the way
{
  const { page, errors } = await open(world('u1'), { look: 'night' })
  await page.click('.n2-me')
  await page.waitForTimeout(300)
  await sidewaysAudit(page, 'Your map')
  ok((await text(page, '.n2-sheet')).includes('Your map') && (await text(page, '.n2-sheet')).includes('Your blip'), 'the avatar opens Your map')
  await page.evaluate(() => [...document.querySelectorAll('.n2-seg-btn')].find(b => b.textContent.includes('Portrait')).click())
  await page.waitForTimeout(200)
  await page.evaluate(() => document.querySelectorAll('.n2-swatch')[4].click())
  await page.waitForTimeout(300)
  const tok = await page.evaluate(() => game.users.get('u1').flags['vtm-chronicle-phone-map']?.token)
  ok(tok?.style === 'portrait' && tok?.color === '#3ddc97', `blip: portrait with a green ring (${JSON.stringify(tok)})`)
  ok(await page.evaluate(() => !!document.querySelector('.n2-person.is-mine') && !document.querySelector('.n2-me-dot')), 'you now show as your portrait, not the blue dot')
  await shot(page, '13-your-map')
  // Drop a pin with its own icon and colour
  await page.evaluate(() => { window.DIALOG_ANSWER = { label: 'Blood bank', address: '', kind: 'pin', vis: 'private', glyph: 'fa-solid fa-droplet', color: '#c0122f', description: '' } })
  await page.evaluate(() => [...document.querySelectorAll('.n2-sheet .n2-row')].find(b => b.textContent.includes('Drop a pin')).click())
  await page.waitForTimeout(300)
  await page.mouse.click(150, 300)
  await page.waitForTimeout(900)
  const pins = await page.evaluate(() => Object.values(game.journal.find(j => j.flags['vtm-chronicle-phone-map'].owner === 'u1').flags['vtm-chronicle-phone-map'].items))
  const bank = pins.find(i => i.label === 'Blood bank')
  ok(bank && bank.glyph === 'fa-solid fa-droplet' && bank.colorPicked && bank.color === '#c0122f' && bank.vis === 'private', 'Drop a pin: named, with the icon and colour picked')
  ok(await page.evaluate(() => !!document.querySelector('.n2-saved .fa-droplet')), 'and it shows on the map with that icon')
  // A stop on the way
  await typeSearch(page, 'bell')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  await page.click('.n2-sheet .n2-btn.is-primary')
  await page.waitForTimeout(1200)
  await page.click('.n2-add-stop')
  await page.waitForTimeout(300)
  await page.evaluate(() => [...document.querySelectorAll('.n2-sheet .n2-row')].find(b => b.textContent.includes('Choose on the map')).click())
  await page.waitForTimeout(300)
  await page.mouse.click(180, 260)
  await page.waitForTimeout(1500)
  ok(await page.evaluate(() => !!document.querySelector('.n2-stop-mark') && document.querySelectorAll('.n2-ep').length === 3), 'Add stop: three points, a numbered stop on the map')
  await shot(page, '14-stop')
  ok(errors.length === 0, `no page errors ${errors.slice(0, 3).join(' | ')}`)
  await page.close()
}

// ---- 3. no key: the free services, a hint for the GM
{
  const { page, errors, calls } = await open(world('gm'), { key: '' })
  await typeSearch(page, 'bell')
  ok(!calls.some(c => c[0] === 'geoapify'), 'no key: Geoapify is never called')
  ok((await text(page, '.n2-panel')).includes('Bellagio'), 'free search still finds names')
  ok((await text(page, '.n2-panel')).includes('No Geoapify key set'), 'GM sees how to add the key')
  ok(errors.length === 0, `no page errors ${errors.slice(0, 3).join(' | ')}`)
  await page.close()
}

// ---- 4. 2.0 off: the 1.0 screen still opens
{
  const { page } = await open(world('u1'))
  await page.evaluate(async () => {
    await game.settings.set('vtm-chronicle-phone-map', 'classicMap', true)
    const content = document.querySelector('#content')
    content.innerHTML = ''
    await window.APP.render(content, { user: game.user, actor: game.user.character, isNpcPhone: false, params: {}, openApp: () => {} })
  })
  await page.waitForTimeout(500)
  ok(await page.evaluate(() => !!document.querySelector('.vtm-map-screen.nm') && !document.querySelector('.n2')), '2.0 switched off: the 1.0 screen')
  await page.close()
}

await browser.close()
console.log(fails ? `\n${fails} failed` : '\nall passed')
process.exit(fails ? 1 : 0)
