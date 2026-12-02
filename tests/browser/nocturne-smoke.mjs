// Maps 1.0.0 ("Nocturne Maps") browser smoke test: Playwright + Foundry stand-ins (not Foundry).
//   node tests/browser/nocturne-smoke.mjs [outDir]
// Every network service is answered locally: map tiles (set MAP_TILES=<dir of light*.png/dark*.png>
// for street-like stand-ins), Photon, Nominatim, Overpass and the OSRM routers. FA_DIR=<path to
// @fortawesome/fontawesome-free> draws the icons in screenshots.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)('playwright')
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'nocturne-smoke'))
fs.mkdirSync(OUT, { recursive: true })
const TILE_DIR = process.env.MAP_TILES
const FA_DIR = process.env.FA_DIR
const FLAT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPg4+MDAAAuABfBhPVJAAAAAElFTkSuQmCC', 'base64')

let fails = 0
const ok = (cond, what) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) fails++ }

const STUBS = String.raw`
window.LOG = []
const hooks = {}
window.Hooks = {
  on: (n, f) => ((hooks[n] ??= []).push(f)),
  once: (n, f) => ((hooks[n] ??= []).push(f)),
  callAll: (n, ...a) => (hooks[n] ?? []).forEach(f => f(...a)),
  call: (n, ...a) => (hooks[n] ?? []).forEach(f => f(...a))
}
const collection = (arr) => {
  arr.get = (id) => arr.find(d => d.id === id)
  return arr
}
const setPath = (obj, key, value) => {
  const parts = key.split('.')
  let o = obj
  for (const p of parts.slice(0, -1)) o = (o[p] ??= {})
  const last = parts.at(-1)
  if (last.startsWith('-=')) delete o[last.slice(2)]
  else o[last] = value
}
class Doc {
  constructor (data) { Object.assign(this, structuredClone(data)); this.id ??= Math.random().toString(36).slice(2, 10); this.flags ??= {} }
  getFlag (scope, key) { return key.split('.').reduce((o, k) => o?.[k], this.flags?.[scope]) }
  async update (patch) {
    for (const [k, v] of Object.entries(patch)) {
      if (k.startsWith('flags.')) setPath(this, k, structuredClone(v))
      else if (k === 'ownership') this.ownership = { ...this.ownership, ...v }
      else this[k] = v
    }
    LOG.push(['update', this.name, Object.keys(patch)])
    Hooks.callAll('updateJournalEntry', this, patch)
    return this
  }
}
window.Doc = Doc
const SC = window.SCENARIO
window.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 } }
const users = collection(SC.users.map(u => ({ ...u, flags: u.flags ?? {}, character: null })))
for (const u of users) {
  u.getFlag = (scope, key) => u.flags?.[scope]?.[key]
  u.setFlag = async (scope, key, value) => { ((u.flags[scope] ??= {}))[key] = structuredClone(value); LOG.push(['userFlag', u.id, key, value]); Hooks.callAll('updateUser', u, { flags: { [scope]: { [key]: value } } }); Hooks.callAll('vtm-chronicle-phone.locationsChanged'); return u }
  u.unsetFlag = async (scope, key) => { delete u.flags?.[scope]?.[key] }
}
const actors = collection(SC.actors.map(a => ({ ...a, testUserPermission: () => !!a.visible })))
for (const u of users) u.character = actors.get(u.characterId) ?? null
users.activeGM = users.find(u => u.isGM && u.active) ?? null
const journals = collection(SC.journals.map(j => new Doc(j)))
const folders = collection([])
const settings = new Map()
const regs = new Map()
window.JournalEntry = { create: async (data) => { const d = new Doc(data); journals.push(d); LOG.push(['create', d.name, d.ownership]); Hooks.callAll('createJournalEntry', d); return d } }
window.Folder = { create: async (data) => { const f = new Doc(data); folders.push(f); return f } }
window.ui = { notifications: { info: (m) => LOG.push(['info', m]), warn: (m) => LOG.push(['warn', m]), error: (m) => LOG.push(['error', m]) }, journal: { render: () => {} } }
window.canvas = null
window.foundry = {
  utils: {
    randomID: () => Math.random().toString(36).slice(2, 12),
    escapeHTML: (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    debounce: (f) => f
  },
  applications: {
    api: { DialogV2: { confirm: async (o) => { LOG.push(['confirm', o.window.title]); return true } } },
    handlebars: {
      renderTemplate: async (url, ctx) => {
        let t = await (await fetch('/' + url)).text()
        for (let i = 0; i < 5; i++) t = t.replace(/\{\{#if (\w+)\}\}([\s\S]*?)\{\{\/if\}\}/g, (_, k, body) => ctx[k] ? body : '')
        return t
      }
    }
  }
}
const lang = SC.lang
const tr = (k) => k.split('.').reduce((o, p) => o?.[p], lang) ?? k
const me = users.get(SC.me)
const coterieApi = {
  getAllCoteries: () => actors.filter(a => a.type === 'group'),
  getActorCoteries: (actor) => actors.filter(a => a.type === 'group' && (a.members ?? []).includes(actor.id))
}
window.WIRE = []
const mods = {
  'vtm-chronicle-phone-map': { active: true },
  'vtm-chronicle-phone': { active: true },
  'vtm-chronicle-coteries': { active: true, api: coterieApi },
  'vtm-chronicle-phone-calendar': { active: true, api: { getCurrentDate: () => new Date(2024, 5, 14, 23, 5), formatTime: (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), advanceSeconds: async (s) => LOG.push(['advance', s]) } },
  'vtm-chronicle-core': { active: true, api: { registerModule: () => {}, wire: { emit: (type, data) => WIRE.push({ type, ...data }) } } }
}
window.game = {
  user: me,
  users,
  actors,
  journal: journals,
  folders,
  modules: { get: (id) => mods[id] },
  i18n: { localize: tr, format: (k, d) => tr(k).replace(/\{(\w+)\}/g, (_, x) => d[x]) },
  settings: {
    register: (m, k, o) => regs.set(m + '.' + k, o),
    get: (m, k) => settings.has(m + '.' + k) ? settings.get(m + '.' + k) : structuredClone(regs.get(m + '.' + k)?.default),
    set: async (m, k, v) => { settings.set(m + '.' + k, v); regs.get(m + '.' + k)?.onChange?.(v); return v }
  }
}
`

const lang = JSON.parse(fs.readFileSync(path.join(ROOT, 'vtm-chronicle-phone-map/lang/en.json'), 'utf8'))
const CAESARS = { lat: 36.1162, lng: -115.1745 }
const FREMONT = { lat: 36.1707, lng: -115.1446 }
const BELLAGIO = { lat: 36.1126, lng: -115.1767 }
const now = Date.now()
const here = (p, label, at = now - 600e3) => ({ 'vtm-chronicle-phone': { here: { ...p, label, at } } })
const users = [
  { id: 'gm', name: 'Storyteller', isGM: true, active: true },
  { id: 'u1', name: 'Eki', isGM: false, characterId: 'a1', flags: here(FREMONT, 'Fremont Street Experience') },
  { id: 'u2', name: 'Sam', isGM: false, characterId: 'a2', flags: here(CAESARS, 'Caesars Palace') },
  { id: 'u3', name: 'Bri', isGM: false, characterId: 'a3' }
]
const actors = [
  { id: 'a1', name: 'Mara Vex', type: 'vampire', hasPlayerOwner: true, img: '', system: { disciplines: { celerity: { value: 3 } } } },
  { id: 'a2', name: 'Dez', type: 'vampire', hasPlayerOwner: true, img: '', system: { disciplines: {} } },
  { id: 'a3', name: 'Lou', type: 'vampire', hasPlayerOwner: true, img: '', system: { disciplines: {} } },
  { id: 'c1', name: 'The Night Shift', type: 'group', members: ['a1'] }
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

const browser = await chromium.launch()

async function open (scenario, { routesDown = false, look = null } = {}) {
  const page = await browser.newPage({ viewport: { width: 400, height: 760 }, deviceScaleFactor: 2 })
  const errors = []
  const calls = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()) })
  let n = 0
  await page.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const json = (body) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
    if (url.hostname.endsWith('basemaps.cartocdn.com') || url.hostname.endsWith('tile.openstreetmap.org') || url.hostname === 'server.arcgisonline.com') {
      const dark = url.pathname.includes('Dark_Gray_Base')
      if (url.pathname.includes('Reference')) return route.fulfill({ contentType: 'image/png', body: FLAT })
      const file = TILE_DIR ? path.join(TILE_DIR, `${dark ? 'dark' : 'light'}${n++ % 8}.png`) : null
      return route.fulfill({ contentType: 'image/png', body: file ? fs.readFileSync(file) : FLAT })
    }
    if (url.hostname === 'photon.komoot.io') {
      calls.push(['photon', url.search])
      const q = url.searchParams.get('q').toLowerCase()
      const feats = q.startsWith('bell')
        ? [{ geometry: { coordinates: [BELLAGIO.lng, BELLAGIO.lat] }, properties: { osm_type: 'N', osm_id: 123, osm_key: 'tourism', osm_value: 'hotel', name: 'Bellagio', housenumber: '3600', street: 'South Las Vegas Boulevard', city: 'Las Vegas', state: 'Nevada', postcode: '89109' } },
            { geometry: { coordinates: [-115.1760, 36.1130] }, properties: { osm_type: 'N', osm_id: 124, osm_key: 'amenity', osm_value: 'restaurant', name: 'Bellagio Buffet', city: 'Las Vegas', state: 'Nevada' } }]
        : []
      return json({ features: feats })
    }
    if (url.hostname === 'nominatim.openstreetmap.org') {
      calls.push(['nominatim', url.pathname])
      if (url.pathname.includes('reverse')) {
        return json({ lat: url.searchParams.get('lat'), lon: url.searchParams.get('lon'), osm_type: 'way', osm_id: 9, category: 'building', type: 'yes', name: '', display_name: '3570 South Las Vegas Boulevard, Las Vegas', address: { house_number: '3570', road: 'South Las Vegas Boulevard', city: 'Las Vegas', state: 'Nevada', postcode: '89109' } })
      }
      return json([])
    }
    if (url.hostname.startsWith('overpass')) {
      const ql = new URLSearchParams(req.postData() ?? '').get('data') ?? ''
      calls.push(['overpass', ql])
      if (ql.includes('"amenity"="fuel"')) {
        return json({ elements: [
          { type: 'node', id: 1, lat: 36.118, lon: -115.170, tags: { amenity: 'fuel', name: 'Terrible Herbst', brand: 'Terrible Herbst', 'addr:housenumber': '3550', 'addr:street': 'Koval Lane', opening_hours: '24/7' } },
          { type: 'node', id: 2, lat: 36.125, lon: -115.165, tags: { amenity: 'fuel', brand: '7-Eleven' } }
        ] })
      }
      if (ql.includes('bus_stop')) return json({ elements: [{ type: 'node', id: 7, lat: Number(ql.match(/around:\d+,([-\d.]+)/)[1]) + 0.001, lon: Number(ql.match(/around:\d+,[-\d.]+,([-\d.]+)/)[1]), tags: { highway: 'bus_stop', name: 'Las Vegas Blvd & Flamingo' } }] })
      if (ql.includes('node(123)')) return json({ elements: [{ type: 'node', id: 123, tags: { tourism: 'hotel', name: 'Bellagio', opening_hours: '24/7', phone: '+1 702-693-7111', website: 'https://bellagio.mgmresorts.com' } }] })
      return json({ elements: [] })
    }
    if (url.hostname === 'routing.openstreetmap.de' || url.hostname === 'router.project-osrm.org') {
      calls.push(['route', url.pathname])
      if (routesDown) return route.fulfill({ status: 503, body: '' })
      const foot = url.pathname.includes('foot')
      const [a, b] = url.pathname.split('/').pop().split(';').map(s => s.split(',').map(Number))
      const from = { lng: a[0], lat: a[1] }; const to = { lng: b[0], lat: b[1] }
      const dist = hav(from, to) * 1.3
      const mid = [from.lng, to.lat]
      return json({ code: 'Ok', routes: [{ distance: dist, duration: dist / (foot ? 1.4 : 11), geometry: { coordinates: [[from.lng, from.lat], mid, [to.lng, to.lat]] }, legs: [{ steps: [
        { distance: dist * 0.4, duration: 1, name: 'Flamingo Road', maneuver: { type: 'depart', bearing_after: 90 } },
        { distance: dist * 0.6, duration: 1, name: 'South Las Vegas Boulevard', maneuver: { type: 'turn', modifier: 'left' } },
        { distance: 0, duration: 0, name: '', maneuver: { type: 'arrive', modifier: 'right' } }
      ] }] }] })
    }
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
  for (const css of ['vtm-chronicle-core/styles/chronicle-ui.css', 'vtm-chronicle-phone/styles/phone.css', 'vtm-chronicle-phone/styles/share.css', 'vtm-chronicle-phone-map/lib/leaflet/leaflet.css', 'vtm-chronicle-phone-map/styles/map.css']) {
    await page.addStyleTag({ url: `/${css}` })
  }
  if (FA_DIR) await page.addStyleTag({ url: 'http://fa.test/css/all.min.css' }).catch(() => {})
  // Roughly the real phone screen: about 300 x 600 inside the frame.
  await page.addStyleTag({ content: `body{margin:0;background:#0b0b0d;font-family:system-ui} #frame{position:absolute;left:40px;top:30px;width:310px;height:660px;border-radius:42px;overflow:hidden;background:#000;box-shadow:0 0 0 9px #1b1b1d,0 0 0 11px #3a3a3e} #content{position:absolute;inset:0;padding:14px;display:flex;flex-direction:column;--vtm-phone-accent:#c0122f;--vtm-phone-accent-dark:#6d0a1b}` })
  await page.evaluate(`window.SCENARIO = ${JSON.stringify(scenario)}`)
  await page.addScriptTag({ content: STUBS })
  await page.addScriptTag({ url: '/vtm-chronicle-phone-map/lib/leaflet/leaflet.js' })
  await page.addScriptTag({ type: 'module', url: '/vtm-chronicle-phone-map/scripts/map.js' })
  await page.waitForFunction(() => window.Hooks && window.L)
  await page.waitForTimeout(150)
  await page.evaluate(async (look) => {
    Hooks.callAll('init')
    if (look) await game.settings.set('vtm-chronicle-phone-map', 'look', look)
    const phone = {
      registerApp: (app) => { window.APP = app },
      portraitOf: () => '',
      getLocation: (u) => { const h = u.getFlag('vtm-chronicle-phone', 'here'); return h && Number.isFinite(h.lat) ? h : null },
      isOffGrid: () => false,
      isSharingLocation: (u) => !!u.getFlag('vtm-chronicle-phone', 'shareLocation'),
      setSharingLocation: async (on) => game.user.setFlag('vtm-chronicle-phone', 'shareLocation', on),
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
  }, look)
  await page.waitForTimeout(900)
  return { page, errors, calls }
}

const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), clip: { x: 20, y: 10, width: 350, height: 700 } })
const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? '', sel)
const visible = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none' }, sel)
const flagOf = (page, userId) => page.evaluate((id) => game.users.get(id).flags['vtm-chronicle-phone']?.here ?? null, userId)

// ---- 1. a player: the explore screen, everyone's dot, search, a place, directions, Start
{
  const { page, errors, calls } = await open(world('u1'))
  await shot(page, '01-explore')
  ok(await page.evaluate(() => document.querySelector('.vtm-map-screen').classList.contains('nm-light') && document.querySelector('.vtm-map-screen').classList.contains('look-day')), 'light Default look by default')
  ok(await page.evaluate(() => [...document.querySelectorAll('.leaflet-tile')].some(t => t.src.includes('World_Street_Map'))), 'Esri street tiles requested')
  ok(await page.evaluate(() => document.querySelectorAll('.nm-me-marker').length === 1), 'my blue dot')
  ok(await page.evaluate(() => [...document.querySelectorAll('.nm-person .nm-person-name')].map(e => e.textContent).join() === 'Dez'), 'Dez shows though not sharing (everyone sees everyone); Lou has no place yet')
  ok(await page.evaluate(() => document.querySelectorAll('.nm-chip').length >= 10), 'category chips')

  await page.click('.nm-search-input')
  await page.waitForTimeout(150)
  ok(await visible(page, '.nm-suggest') && (await text(page, '.nm-suggest')).includes('Dez'), 'empty search box offers people')
  await page.fill('.nm-search-input', 'bell')
  await page.waitForTimeout(700)
  await shot(page, '02-search')
  const sug = await page.evaluate(() => [...document.querySelectorAll('.nm-suggest-row')].map(r => r.textContent))
  ok(sug[0]?.includes('Bellagio') && sug[0]?.includes('mi'), `real places with distance (${sug[0]})`)
  ok(calls.some(c => c[0] === 'photon' && c[1].includes('bbox=') && c[1].includes('lat=')), 'search bounded to the city and biased to me')
  await page.click('.nm-suggest-row')
  await page.waitForTimeout(500)
  await shot(page, '03-place')
  const sheet = await text(page, '.nm-sheet')
  ok(sheet.includes('Bellagio') && sheet.includes('Hotel') && sheet.includes('3600 South Las Vegas Boulevard'), 'place sheet: name, category, address')
  ok(sheet.includes('Open 24 hours') && sheet.includes('bellagio.mgmresorts.com') && sheet.includes('702'), 'details loaded: hours, website, phone')
  ok(/\d+ min/.test(await text(page, '.nm-act.is-primary')), `drive time on the Directions button (${await text(page, '.nm-act.is-primary')})`)
  ok(await page.evaluate(() => document.querySelectorAll('.nm-drop').length === 1), 'red pin on the place')

  await page.click('.nm-act.is-primary')
  await page.waitForTimeout(800)
  await shot(page, '04-directions-car')
  ok(await visible(page, '.nm-dirbox') && !(await visible(page, '.nm-top')), 'directions box replaces the search bar')
  const modes = await page.evaluate(() => [...document.querySelectorAll('.nm-mode')].map(b => b.title + ':' + b.textContent))
  ok(modes.length === 4 && modes.every(m => /\d+ (min|hr)/.test(m)), `Car, Bus, Walk, Celerity all timed (${modes.join(' | ')})`)
  const t = (m) => { const x = modes.find(y => y.startsWith(m)) ?? ''; return Number(x.match(/(\d+) hr/)?.[1] ?? 0) * 60 + Number(x.match(/(\d+) min/)?.[1] ?? 0) }
  ok(Math.abs(t('Celerity') - t('Walk') / 4) <= 1, `Celerity 3 = walk / 4 (${t('Walk')} -> ${t('Celerity')})`)
  ok(t('Bus') > t('Car'), 'bus slower than car')
  ok(await page.evaluate(() => document.querySelectorAll('path.nm-route').length >= 1), 'route drawn')
  ok((await text(page, '.nm-dir-sub')).includes('Arrive') && (await text(page, '.nm-dir-sub')).includes('PM'), `arrival time from the chronicle clock (${await text(page, '.nm-dir-sub')})`)
  await page.click('.nm-mode.mode-bus')
  await page.waitForTimeout(200)
  await shot(page, '05-directions-bus')
  ok((await text(page, '.nm-bus-legs')).includes('Las Vegas Blvd & Flamingo'), 'bus plan names the real stop')
  await page.click('.nm-mode.mode-celerity')
  await page.waitForTimeout(200)
  ok((await text(page, '.nm-dir-sub')).includes('Celerity ●●●○○'), 'Celerity tab shows the dots')
  await shot(page, '06-directions-celerity')
  await page.click('.nm-mode.mode-car')
  await page.evaluate(() => [...document.querySelectorAll('.nm-act')].find(b => b.textContent.includes('Steps')).click())
  await page.waitForTimeout(200)
  ok((await text(page, '.nm-steps')).includes('Turn left onto South Las Vegas Boulevard'), 'turn-by-turn steps')
  await shot(page, '07-steps')
  await page.click('.nm-start')
  await page.waitForTimeout(4600)
  const f = await flagOf(page, 'u1')
  ok(f && Math.abs(f.lat - BELLAGIO.lat) < 1e-6 && f.label === 'Bellagio' && f.via === 'car', 'Start moved me to the Bellagio')
  ok(!(await visible(page, '.nm-dirbox')) && (await text(page, '.nm-toast')).includes('arrived'), 'back to the map with a toast')
  await shot(page, '08-arrived')

  // chips
  await page.click('.nm-chip[data-chip="gas"]')
  await page.waitForTimeout(600)
  await shot(page, '09-chip-gas')
  ok((await text(page, '.nm-sheet')).includes('Terrible Herbst') && (await text(page, '.nm-sheet')).includes('7-Eleven'), 'Gas chip lists real stations')
  ok(await page.evaluate(() => document.querySelectorAll('.nm-poi').length === 2), 'and marks them')
  await page.click('.nm-chip[data-chip="gas"]')
  await page.waitForTimeout(100)
  ok(await page.evaluate(() => document.querySelectorAll('.nm-poi').length === 0), 'tapping the chip again clears it')

  // a table pin
  await page.evaluate(() => { const m = [...document.querySelectorAll('.leaflet-marker-icon.vtm-map-pin.kind-nightlife')][0]; m.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  await page.waitForTimeout(300)
  ok((await text(page, '.nm-sheet')).includes('The Velvet Vein') && (await text(page, '.nm-sheet')).includes('Members-only'), 'a table pin opens in the sheet')
  await shot(page, '10-pin')
  await page.click('.nm-sheet-close')

  // drop a pin and save it
  await page.mouse.click(190, 420)
  await page.waitForTimeout(1500)
  ok((await text(page, '.nm-sheet')).includes('3570 South Las Vegas Boulevard'), 'dropped pin looks up the address')
  await shot(page, '11-dropped')
  await page.evaluate(() => [...document.querySelectorAll('.nm-act')].find(b => b.textContent.includes('Save')).click())
  await page.waitForTimeout(150)
  ok(await page.evaluate(() => document.querySelector('.vtm-map-edit-address').value.includes('3570')), 'Save prefills the address')
  await page.fill('.vtm-map-edit-label', 'Blood bank drop')
  await page.click('[data-action="edit-save"]')
  await page.waitForTimeout(200)
  const saved = await page.evaluate(() => Object.values(game.journal.find(j => j.flags['vtm-chronicle-phone-map'].owner === 'u1').flags['vtm-chronicle-phone-map'].items).find(i => i.label === 'Blood bank drop'))
  ok(saved?.address?.includes('3570'), 'saved pin keeps its address')
  await page.fill('.nm-search-input', 'blood')
  await page.waitForTimeout(700)
  ok((await text(page, '.nm-suggest')).includes('Blood bank drop'), 'your own places come up in search')
  await page.click('[data-action="search-clear"]')

  // tabs
  await page.click('.nm-nav [data-tab="people"]')
  await page.waitForTimeout(150)
  ok((await text(page, '.nm-sheet')).includes('Mara Vex') && (await text(page, '.nm-sheet')).includes('Dez'), 'People tab')
  await shot(page, '12-people')
  await page.click('.nm-nav [data-tab="saved"]')
  await page.waitForTimeout(150)
  ok((await text(page, '.nm-sheet')).includes('My haven') && (await text(page, '.nm-sheet')).includes('Neon Boneyard'), 'Saved tab')
  await page.click('.nm-nav [data-tab="contribute"]')
  await page.waitForTimeout(150)
  ok((await text(page, '.nm-sheet')).includes('Add a place'), 'Contribute tab')
  await shot(page, '13-contribute')
  await page.click('.nm-nav [data-tab="explore"]')

  // layers -> night
  await page.click('[data-action="toggle-filters"]')
  await page.waitForTimeout(150)
  await shot(page, '14-layers')
  await page.click('[data-look="night"]')
  await page.waitForTimeout(400)
  ok(await page.evaluate(() => document.querySelector('.vtm-map-screen').classList.contains('nm-dark') && [...document.querySelectorAll('.leaflet-tile')].some(t => t.src.includes('Dark_Gray_Base'))), 'Night look goes dark')
  await page.click('[data-action="layers-close"]')
  await page.click('.nm-search-input')
  await page.fill('.nm-search-input', 'bell')
  await page.waitForTimeout(700)
  await page.click('.nm-suggest-row')
  await page.waitForTimeout(400)
  await shot(page, '15-night-place')
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`)
  await page.close()
}

// ---- 2. the GM: moves people, directions from a character, the clock
{
  const { page, errors } = await open(world('gm'))
  ok(await page.evaluate(() => document.querySelectorAll('.nm-me-marker').length === 0 && document.querySelectorAll('.nm-person').length === 2), 'GM sees every character, has no dot of their own')
  await page.mouse.click(200, 380)
  await page.waitForTimeout(1500)
  ok(await page.evaluate(() => document.querySelectorAll('.nm-move-face').length === 3 && !!document.querySelector('.nm-move-all')), 'Move here row with every character')
  await shot(page, '16-gm-move')
  await page.click('.nm-move-all')
  await page.waitForTimeout(400)
  const moved = await page.evaluate(() => ['u1', 'u2', 'u3'].map(id => game.users.get(id).flags['vtm-chronicle-phone']?.here?.label))
  ok(moved.every(l => l === '3570 South Las Vegas Boulevard'), `Everyone moved to the pin (${moved})`)
  ok(await page.evaluate(() => document.querySelectorAll('.nm-person').length === 3), 'Lou now has a dot too')
  await page.click('.nm-sheet-close')
  await page.click('[data-action="go"]')
  await page.waitForTimeout(400)
  ok(await page.evaluate(() => document.querySelector('.nm-dir-from').selectedOptions[0]?.textContent === 'Mara Vex'), 'GM directions start from a character')
  await page.selectOption('.nm-dir-to', { label: '★ Elysium: the Neon Boneyard' })
  await page.waitForTimeout(800)
  ok(await page.evaluate(() => !!document.querySelector('.nm-mode.mode-celerity')), "Celerity tab for Mara (Celerity 3)")
  ok(await page.evaluate(() => [...document.querySelectorAll('.nm-act')].some(b => b.textContent.startsWith('+'))), 'GM can move the clock on by the trip')
  await shot(page, '17-gm-directions')
  await page.selectOption('.nm-dir-from', { label: 'Dez' })
  await page.waitForTimeout(500)
  ok(await page.evaluate(() => !document.querySelector('.nm-mode.mode-celerity')), 'no Celerity tab for Dez')
  await page.click('.nm-start')
  await page.waitForTimeout(4600)
  const dez = await flagOf(page, 'u2')
  ok(dez?.label === 'Elysium: the Neon Boneyard', 'GM sent Dez to Elysium')
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`)
  await page.close()
}

// ---- 2b. a starting view left over from Miami opens on Las Vegas, and the GM's login fixes it
{
  const miami = structuredClone(world('gm'))
  miami.journals[0].flags['vtm-chronicle-phone-map'].defaultView = { lat: 25.7617, lng: -80.1918, zoom: 12 }
  const { page, errors } = await open(miami)
  const c = await page.evaluate(() => { const ll = document.querySelector('.vtm-map-canvas') && window.L ? null : null; return game.journal.find(j => j.flags['vtm-chronicle-phone-map'].owner === 'gm').flags['vtm-chronicle-phone-map'].defaultView })
  ok(Math.abs(c.lat - 36.1699) < 0.01, `stale Miami view reset to Las Vegas (${JSON.stringify(c)})`)
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`)
  await page.close()
}

// ---- 3. the routers are down: estimates, never a dead end
{
  const { page, errors } = await open(world('u1'), { routesDown: true })
  await page.mouse.click(190, 300)
  await page.waitForTimeout(1400)
  await page.click('.nm-act.is-primary')
  await page.waitForTimeout(800)
  const modes = await page.evaluate(() => [...document.querySelectorAll('.nm-mode')].map(b => b.textContent))
  ok(modes.length === 4 && modes.every(m => /min|hr|—/.test(m)), `estimates when routing is down (${modes.join(' | ')})`)
  ok((await text(page, '.nm-dir-sub')).includes('Estimated'), 'says it is an estimate')
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`)
  await page.close()
}

await browser.close()
console.log(fails ? `\n${fails} FAILED` : '\nall passed')
process.exit(fails ? 1 : 0)
