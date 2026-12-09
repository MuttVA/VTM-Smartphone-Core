// Nocturne Maps 1.6 photos + pin colours smoke test: Playwright + Foundry stand-ins (not Foundry).
//   node tests/browser/nocturne2-photos-smoke.mjs [outDir]
// Wikimedia Commons, Wikidata, Scene Scout's helper (Unsplash) and the picture hosts are answered locally too.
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
const OUT = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'nocturne2-photos-smoke'))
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
    if (url.hostname === 'commons.wikimedia.org') {
      const sp = url.searchParams
      calls.push(['commons', sp.get('generator') ?? 'titles', sp.get('gsrsearch') ?? sp.get('ggscoord') ?? sp.get('titles')])
      const page = (n, title, w, h, extra = {}) => ({ pageid: n, index: n, title: `File:${title}.jpg`, imageinfo: [{ url: `https://upload.wikimedia.org/o/${n}.jpg`, thumburl: `https://upload.wikimedia.org/t/500px-${n}.jpg`, descriptionurl: `https://commons.wikimedia.org/wiki/File:${n}`, width: w, height: h, mime: 'image/jpeg', extmetadata: { Artist: { value: `<a href="x">Shooter ${n}</a>` }, LicenseShortName: { value: 'CC BY-SA 4.0' } }, ...extra }] })
      const g = sp.get('generator')
      const q = sp.get('gsrsearch') ?? ''
      if (g === 'search' && q.includes('nearcoord') && /bellagio/i.test(q)) return json({ query: { pages: [page(1, 'Bellagio fountains', 2000, 1200), page(2, 'Bellagio lobby ceiling', 1000, 1500), page(3, 'Bellagio at night', 1600, 900), page(4, 'Bellagio conservatory', 1200, 1200), page(5, 'Bellagio locator map', 800, 800), page(6, 'Bellagio pool', 1800, 1000)] } })
      if (g === 'search' && q.includes('filetype:bitmap')) return json({ query: { pages: [11, 12, 13, 14, 15, 16].map(n => page(n, `Search ${n}`, 1500, 1000)) } })
      if (g === 'search') return json({ query: { pages: [] } })
      if (g === 'geosearch') return json({ query: { pages: [page(21, 'Street corner', 1400, 1000), page(22, 'Parking lot', 1400, 1000)] } })
      if (sp.get('titles')) return json({ query: { pages: [page(31, 'Wikidata picture', 1600, 1000)] } })
      return json({ query: { pages: [] } })
    }
    if (url.hostname === 'www.wikidata.org') return json({ claims: { P18: [{ mainsnak: { datavalue: { value: 'Wikidata picture.jpg' } } }] } })
    if (url.hostname === 'upload.wikimedia.org' || url.hostname === 'images.unsplash.com') {
      const n = [...url.pathname].reduce((a, c) => a + c.charCodeAt(0), 0)
      const hue = (n * 47) % 360
      const w = /lobby|\/2\./.test(url.pathname) ? 400 : 640
      const h = /lobby|\/2\./.test(url.pathname) ? 600 : 420
      return route.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,45%)"/><stop offset="1" stop-color="hsl(${(hue + 80) % 360},70%,25%)"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${w * 0.7}" cy="${h * 0.3}" r="${h * 0.12}" fill="#ffd76a" opacity=".8"/><text x="16" y="${h - 20}" font-size="28" fill="#fff" font-family="sans-serif">${url.hostname.startsWith('images') ? 'unsplash' : 'commons'} ${n % 100}</text></svg>` })
    }
    if (url.hostname === '127.0.0.1' && url.port === '30777') {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Content-Type', 'access-control-allow-methods': 'GET, POST, OPTIONS' } })
      if (url.pathname === '/health') return json({ ok: true })
      if (url.pathname === '/crowdpics') {
        const body = JSON.parse(req.postData() ?? '{}')
        calls.push(['crowdpics', Object.keys(body.wants ?? {})])
        const q = Object.keys(body.wants ?? {})[0]
        return json({ ok: true, pics: { [q]: [1, 2, 3, 4, 5].map(n => ({ id: `un${n}`, url: `https://images.unsplash.com/photo-${n}?ixid=x&w=320&h=320&fit=crop&crop=faces,entropy&q=75&fm=jpg`, credit: `Photographer ${n}`, page: `https://unsplash.com/photos/un${n}` })) } })
      }
    }
    if (url.hostname === '127.0.0.1') return route.fulfill({ status: 404, body: '' })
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


const shot270 = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), clip: { x: 30, y: 20, width: 290, height: 580 } })
async function phoneSize (page, w = 270, h = 560) {
  await page.addStyleTag({ content: `#frame{width:${w}px !important;height:${h}px !important;border-radius:30px !important}` })
  await page.evaluate(() => window.dispatchEvent(new Event('resize')))
  await page.waitForTimeout(500)
}
const photoStore = (page, owner) => page.evaluate((o) => game.journal.find(j => j.getFlag('vtm-chronicle-phone-map', 'owner') === o)?.getFlag('vtm-chronicle-phone-map', 'photos') ?? {}, owner)

// ---- 1. a player: automatic photos on a place card, viewer, gallery
{
  const { page, errors, calls } = await open(world('u1'))
  await phoneSize(page)
  await page.click('.n2-q'); await page.fill('.n2-q', 'bell'); await page.waitForTimeout(700)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1500)
  ok(calls.some(c => c[0] === 'commons' && c[1] === 'search' && /nearcoord:600m,36\.112\d+,-115\.176\d+ Bellagio/.test(c[2])), 'Commons is asked for Bellagio near its spot')
  const tiles = await page.evaluate(() => [...document.querySelectorAll('.n2-sheet .n2-photos .n2-ph')].map(t => t.className))
  ok(tiles[0]?.includes('is-lead') && tiles.at(-1)?.includes('is-add'), `the card shows a photo strip: wide first photo, Add at the end (${tiles.length} tiles)`)
  ok(!(await page.evaluate(() => [...document.querySelectorAll('.n2-ph img')].some(i => i.src.includes('/5.jpg') || i.src.includes('500px-5')))), 'a locator map is left out')
  ok((await text(page, '.n2-ph-badge')).includes('5'), `the first photo says how many (${await text(page, '.n2-ph-badge')})`)
  const peekH = await page.evaluate(() => document.querySelector('.n2-sheet .n2-peek').getBoundingClientRect().bottom - document.querySelector('.n2').getBoundingClientRect().top)
  const vis = await page.evaluate(() => document.querySelector('.n2').clientHeight - parseFloat(getComputedStyle(document.querySelector('.n2')).getPropertyValue('--n2-sheet')))
  ok(peekH <= await page.evaluate(() => document.querySelector('.n2').clientHeight) + 1 && vis < peekH, `the photos are inside the peek (peek ends ${Math.round(peekH)}px, sheet top ${Math.round(vis)}px)`)
  await page.waitForTimeout(600)
  await shot270(page, '01-card-photos-270')
  // strip scrolls sideways with the wheel
  {
    const bb = await (await page.$('.n2-ph-row')).boundingBox()
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2)
    await page.mouse.wheel(0, 200)
    await page.waitForTimeout(300)
    ok(await page.evaluate(() => document.querySelector('.n2-ph-row').scrollLeft > 30), 'the photo strip scrolls sideways with a mouse wheel')
    await page.evaluate(() => document.querySelector('.n2-ph-row').scrollTo({ left: 0 }))
  }
  await page.click('.n2-ph.is-lead img')
  await page.waitForTimeout(400)
  ok(await page.evaluate(() => !!document.querySelector('.n2-viewer')), 'tapping a photo opens the viewer')
  ok((await text(page, '.n2-view-count')) === '1 / 5', `viewer counts (${await text(page, '.n2-view-count')})`)
  ok((await text(page, '.n2-view-cap')).includes('Shooter 1 · CC BY-SA 4.0 · Wikimedia Commons'), 'viewer credits the photographer and licence')
  await shot270(page, '02-viewer-270')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(150)
  ok((await text(page, '.n2-view-count')) === '2 / 5', 'arrow key: next photo')
  {
    const bb = await (await page.$('.n2-view-stage')).boundingBox()
    await page.mouse.move(bb.x + bb.width * 0.8, bb.y + bb.height / 2); await page.mouse.down()
    await page.mouse.move(bb.x + bb.width * 0.2, bb.y + bb.height / 2, { steps: 5 }); await page.mouse.up()
    await page.waitForTimeout(150)
    ok((await text(page, '.n2-view-count')) === '3 / 5', 'swipe: next photo')
  }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  ok(!(await page.evaluate(() => !!document.querySelector('.n2-viewer'))), 'Escape closes the viewer')
  await page.click('.n2-ph-badge')
  await page.waitForTimeout(600)
  ok(await page.evaluate(() => document.querySelectorAll('.n2-gallery .n2-jtile').length === 5), 'See all: the Google Images grid shows every photo')
  const rows = await page.evaluate(() => new Set([...document.querySelectorAll('.n2-jtile')].map(t => Math.round(t.getBoundingClientRect().top))).size)
  ok(rows >= 2, `photos sit in justified rows (${rows} rows)`)
  await shot270(page, '03-gallery-270')
  await page.click('.n2-gallery .n2-over-head .n2-icon')
  await page.waitForTimeout(200)

  // ---- add photos: Unsplash through Scout's helper
  await page.click('.n2-ph.is-add')
  await page.waitForTimeout(1200)
  ok(await page.evaluate(() => document.querySelector('.n2-addph .n2-seg-btn.is-on')?.textContent === 'Unsplash'), 'Add photos starts on Unsplash when Scout\'s helper is running')
  ok(calls.some(c => c[0] === 'crowdpics' && c[1][0] === 'Bellagio'), 'Unsplash search goes through the helper with the place name')
  ok(await page.evaluate(() => document.querySelectorAll('.n2-addph .n2-pick').length === 5), 'five Unsplash results')
  ok(await page.evaluate(() => [...document.querySelectorAll('.n2-pick img')].every(i => /w=480&h=360&fit=crop&crop=entropy/.test(i.src))), 'Unsplash pictures are re-cut wide, not square faces')
  await page.click('.n2-addph .n2-pick:nth-child(1)'); await page.click('.n2-addph .n2-pick:nth-child(3)')
  await page.waitForTimeout(150)
  ok((await text(page, '.n2-pick-foot')).includes('Add 2 photos'), 'picking two shows Add 2 photos')
  await shot270(page, '04-add-unsplash-270')
  await page.click('.n2-pick-foot .n2-btn')
  await page.waitForTimeout(500)
  let mine = Object.values(await photoStore(page, 'u1'))
  ok(mine.length === 1 && mine[0].list.length === 2 && mine[0].name === 'Bellagio' && mine[0].list.every(p => p.source === 'unsplash' && p.credit.includes('Unsplash') && p.by === 'Eki'), 'two Unsplash photos kept in my store under Bellagio, credited')
  // Wikimedia search
  await page.click('.n2-addph .n2-seg-btn:nth-child(2)')
  await page.waitForTimeout(500)
  ok(calls.some(c => c[0] === 'commons' && /filetype:bitmap/.test(c[2] ?? '')), 'Wikimedia search runs')
  ok(await page.evaluate(() => document.querySelectorAll('.n2-addph .n2-pick').length === 6), 'six Wikimedia results')
  // a link
  await page.fill('.n2-linkrow input', 'https://upload.wikimedia.org/o/99.jpg')
  await page.click('.n2-linkrow button')
  await page.waitForTimeout(400)
  mine = Object.values(await photoStore(page, 'u1'))
  ok(mine[0].list.length === 3 && mine[0].list[0].source === 'link', 'a picture link is added')
  // from the phone's picker
  await page.evaluate(() => { window.APP_HOST.phone().pickImage = async () => 'tests/browser/pics/street.png' })
  await page.click('.n2-drop .n2-btn')
  await page.waitForTimeout(400)
  mine = Object.values(await photoStore(page, 'u1'))
  ok(mine[0].list[0].src === 'tests/browser/pics/street.png' && mine[0].list[0].source === 'upload', 'Choose a picture: the phone\'s picker (files, drop, paste) adds it')
  await page.click('.n2-addph .n2-over-head .n2-icon')
  await page.waitForTimeout(300)
  const first = await page.evaluate(() => document.querySelector('.n2-ph.is-lead img')?.getAttribute('src'))
  ok(first === 'tests/browser/pics/street.png', `people's photos come first on the card (${first})`)
  ok((await text(page, '.n2-ph-badge')).includes('9'), `the count now includes them (${await text(page, '.n2-ph-badge')})`)
  // remove my own photo
  await page.click('.n2-ph.is-lead img')
  await page.waitForTimeout(300)
  ok((await text(page, '.n2-view-cap')).includes('Added by Eki'), 'viewer says who added it')
  await page.click('.n2-view-tools .n2-icon')
  await page.waitForTimeout(400)
  mine = Object.values(await photoStore(page, 'u1'))
  ok(mine[0].list.length === 3, 'the trash button removes my photo')
  // hide an automatic one
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  const autoIdx = await page.evaluate(() => [...document.querySelectorAll('.n2-ph img')].findIndex(i => i.src.includes('500px-3')))
  await (await page.$$('.n2-ph'))[autoIdx].click()
  await page.waitForTimeout(300)
  ok(await page.evaluate(() => document.querySelector('.n2-view-tools .n2-icon')?.title.includes('hide it for you')), 'an automatic photo offers Not this place')
  await page.click('.n2-view-tools .n2-icon')
  await page.waitForTimeout(400)
  mine = Object.values(await photoStore(page, 'u1'))
  ok(mine[0].hide.includes('c:3'), 'Not this place hides it (for me)')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  ok(!(await page.evaluate(() => [...document.querySelectorAll('.n2-ph img')].some(i => i.src.includes('500px-3')))), 'and it is gone from the strip')
  ok(!errors.length, `no page errors ${errors.join(' | ')}`)
  await page.close()
}

// ---- 2. someone else sees the photos; a saved pin gets photos too; pin colours
{
  const { page, errors, calls } = await open(world('u2'))
  // u1's photos from run 1 aren't in this fresh world: put one in u1's store
  await page.evaluate(async () => {
    const j = game.journal.find(x => x.getFlag('vtm-chronicle-phone-map', 'owner') === 'u1')
    await j.update({ 'flags.vtm-chronicle-phone-map.photos.s1': { id: 's1', name: 'Bellagio', lat: 36.1126, lng: -115.1767, itemId: null, list: [{ id: 'p1', src: 'https://upload.wikimedia.org/o/77.jpg', source: 'link', by: 'Eki', at: 5 }], hide: ['c:1'] } })
  })
  await phoneSize(page)
  await page.click('.n2-q'); await page.fill('.n2-q', 'bell'); await page.waitForTimeout(700)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1500)
  const srcs = await page.evaluate(() => [...document.querySelectorAll('.n2-ph img')].map(i => i.getAttribute('src')))
  ok(srcs[0] === 'https://upload.wikimedia.org/o/77.jpg', 'another player sees the photo Eki added, first')
  ok(srcs.some(s => s.includes('500px-1')), "a player's hide only hides it for them")
  ok(!errors.length, `no page errors ${errors.join(' | ')}`)
  await page.close()
}
{
  const { page, errors, calls } = await open(world('u1'))
  await phoneSize(page)
  // My haven: a saved pin, its own name finds nothing, so pictures taken right there
  await page.evaluate(() => { const app = window.APP_HOST; return import('/vtm-chronicle-phone-map/scripts/v2/app.js').then(A => { const inst = A.api.instances()[0]; A.api.showItem(inst, Object.values(app.getAllMapItems()).find(i => i.label === 'My haven'), { fly: true }) }) })
  await page.waitForTimeout(1500)
  ok(calls.some(c => c[0] === 'commons' && c[1] === 'geosearch'), 'a pin with a private name gets photos taken nearby')
  ok(await page.evaluate(() => document.querySelectorAll('.n2-sheet .n2-ph img').length === 2), 'two nearby photos on the haven card')
  await page.click('.n2-ph.is-lead img'); await page.waitForTimeout(300)
  ok((await text(page, '.n2-view-cap')).includes('taken nearby'), 'nearby photos say so')
  await page.keyboard.press('Escape')
  await shot270(page, '05-haven-card-270')

  // ---- pin colours: Layers > Pin colours
  await page.click('.n2-fab[data-a="layers"]')
  await page.waitForTimeout(200)
  ok(await page.evaluate(() => !!document.querySelector('.n2-layers-colors')), 'Layers has Pin colours')
  await page.click('.n2-layers-colors')
  await page.waitForTimeout(400)
  const rows = await page.evaluate(() => [...document.querySelectorAll('.n2-color-row .n2-color-name')].map(e => e.textContent))
  ok(rows.length === 14 && rows.includes('Haven') && rows.includes('Search result pin') && rows.includes('Places nearby (chips)'), `a colour row per kind (${rows.length})`)
  await shot270(page, '06-colors-270')
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.n2-color-row')].find(r => r.textContent.includes('Haven'))
    const input = row.querySelector('input[type=color]')
    input.value = '#22aa55'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.waitForTimeout(500)
  ok(await page.evaluate(() => game.settings.get('vtm-chronicle-phone-map', 'prefs2').colors?.haven === '#22aa55'), 'a player\'s colour is kept just for them')
  ok(await page.evaluate(() => [...document.querySelectorAll('.n2-saved')].some(m => m.title === 'My haven' && m.style.getPropertyValue('--c') === '#22aa55')), 'the haven pin is redrawn in the new colour')
  ok(await page.evaluate(() => !!document.querySelector('.n2-color-row .n2-color-reset:not(.is-blank)')), 'a reset button appears for it')
  // the search pin colour
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.n2-color-row')].find(r => r.textContent.includes('Search result pin'))
    const input = row.querySelector('input[type=color]'); input.value = '#3355ff'; input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.waitForTimeout(300)
  await page.click('.n2-q'); await page.fill('.n2-q', 'bell'); await page.waitForTimeout(700)
  await page.keyboard.press('Enter'); await page.waitForTimeout(600)
  ok(await page.evaluate(() => document.querySelector('.n2-pin')?.style.getPropertyValue('--pin') === '#3355ff'), 'the search pin takes its colour')
  await shot270(page, '07-blue-pin-270')
  // the pin editor: any colour
  await page.evaluate(() => { window.DIALOG_ANSWER = { label: 'My haven', address: '', kind: 'haven', glyph: '', color: 'custom', customColor: '#abcdef', vis: 'private', description: '' } })
  await page.evaluate(() => import('/vtm-chronicle-phone-map/scripts/v2/app.js').then(A => { const inst = A.api.instances()[0]; return window.APP_HOST.editItem(inst, Object.values(window.APP_HOST.getAllMapItems()).find(i => i.label === 'My haven')) }))
  await page.waitForTimeout(300)
  const haven = await page.evaluate(() => Object.values(window.APP_HOST.getAllMapItems()).find(i => i.label === 'My haven'))
  ok(haven.colorPicked && haven.color === '#abcdef', `the pin editor takes any colour (${haven.color})`)
  ok(!errors.length, `no page errors ${errors.join(' | ')}`)
  await page.close()
}
{
  const { page, errors } = await open(world('gm'))
  await page.evaluate(async () => { await window.APP_HOST.setPinColor('elysium', '#00ffcc') })
  await page.waitForTimeout(300)
  ok(await page.evaluate(() => game.settings.get('vtm-chronicle-phone-map', 'pinColors').elysium === '#00ffcc'), 'the Storyteller\'s colour is for everyone')
  ok(await page.evaluate(() => [...document.querySelectorAll('.n2-saved')].some(m => m.title.includes('Elysium') && m.style.getPropertyValue('--c') === '#00ffcc')), 'Elysium pins change colour')
  ok(!errors.length, `no page errors ${errors.join(' | ')}`)
  await page.close()
}

await browser.close()
console.log(fails ? `\n${fails} failed` : '\nall passed')
process.exit(fails ? 1 : 0)
