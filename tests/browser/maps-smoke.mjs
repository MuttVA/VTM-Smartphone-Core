// Maps 0.5.0 browser smoke test (kept working under 1.0.0's Nocturne screen; see nocturne-smoke.mjs for the new screen): Playwright + Foundry stand-ins (not Foundry).
//   node tests/browser/maps-smoke.mjs [outDir]
// Map tiles and Nominatim are answered locally (set MAP_TILES=<dir of dark*.png/light*.png> for
// street-like stand-in tiles; otherwise flat tiles). Screenshots go to outDir.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)('playwright')
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'maps-smoke'))
fs.mkdirSync(OUT, { recursive: true })
const TILE_DIR = process.env.MAP_TILES
const FA_DIR = process.env.FA_DIR // node_modules/@fortawesome/fontawesome-free, for icons in screenshots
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
const users = collection(SC.users.map(u => ({ ...u, character: u.characterId ? null : null })))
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
const V = { lat: 36.1699, lng: -115.1398 }
const item = (id, o) => ({ id, type: 'marker', label: id, description: '', createdAt: 1, updatedAt: 1, ...o })
const now = Date.now()
const baseUsers = [
  { id: 'gm', name: 'Storyteller', isGM: true, active: true },
  { id: 'u1', name: 'Eki', isGM: false, characterId: 'a1' },
  { id: 'u2', name: 'Sam', isGM: false, characterId: 'a2' }
]
const baseActors = [
  { id: 'a1', name: 'Mara Vex', type: 'vampire', hasPlayerOwner: true, img: '' },
  { id: 'a2', name: 'Dez', type: 'vampire', hasPlayerOwner: true, img: '' },
  { id: 'n1', name: 'Lady Quell', type: 'vampire', hasPlayerOwner: false, img: '', visible: true },
  { id: 'c1', name: 'The Night Shift', type: 'group', members: ['a1'] },
  { id: 'c2', name: 'Silver Dollar', type: 'group', members: ['a2'] }
]
const store = (owner, items, extra = {}) => ({
  name: owner === 'gm' ? 'Chronicle Map' : `Map pins: ${owner}`,
  ownership: { default: 2 },
  flags: { 'vtm-chronicle-phone-map': { isMapStore: true, owner, items: Object.fromEntries(items.map(i => [i.id, i])), ...extra } }
})
const playerWorld = {
  me: 'u1',
  lang,
  users: baseUsers,
  actors: baseActors,
  journals: [
    store('gm', [
      item('Elysium: Caesars', { lat: 36.1162, lng: -115.1745, kind: 'elysium', color: '#c9a24a', vis: 'public', creatorUserId: 'gm' }),
      item('Prince secret', { lat: 36.1475, lng: -115.1566, kind: 'haven', vis: 'gm', creatorUserId: 'gm' }),
      item('Heat on Fremont', { lat: 36.1707, lng: -115.1446, kind: 'heat', heat: 4, color: '#ff5a1f', vis: 'public', creatorUserId: 'gm' })
    ], { version: 5, defaultView: { ...V, zoom: 13 } }),
    store('u1', [
      item('My haven', { lat: 36.1350, lng: -115.1600, kind: 'haven', color: '#7b4fb0', vis: 'private', creatorUserId: 'u1', creatorActorId: 'a1' }),
      item('Quell seen (old)', { lat: 36.1290, lng: -115.1700, kind: 'seen', spcName: 'Lady Quell', spcActorId: 'n1', seenAt: now - 7200e3, color: '#6f9bd1', vis: 'coterie', coterieId: 'c1', creatorUserId: 'u1' }),
      item('Back alley feed', { lat: 36.1560, lng: -115.1500, kind: 'feeding', resonance: 'Sanguine', color: '#c0122f', vis: 'private', creatorUserId: 'u1' })
    ]),
    store('u2', [
      item('Dez private', { lat: 36.1400, lng: -115.1300, kind: 'haven', vis: 'private', creatorUserId: 'u2' }),
      item('Dez public bar', { lat: 36.1200, lng: -115.1550, kind: 'nightlife', color: '#e0428e', vis: 'public', creatorUserId: 'u2', creatorActorId: 'a2' }),
      item('Silver Dollar only', { lat: 36.1450, lng: -115.1700, kind: 'watched', vis: 'coterie', coterieId: 'c2', creatorUserId: 'u2' }),
      item('Quell seen (new)', { lat: 36.1250, lng: -115.1480, kind: 'seen', spcName: 'Lady Quell', spcActorId: 'n1', seenAt: now - 600e3, color: '#6f9bd1', vis: 'public', creatorUserId: 'u2' })
    ])
  ]
}
const legacyWorld = {
  me: 'gm',
  lang,
  users: baseUsers,
  actors: baseActors,
  journals: [{
    name: 'Chronicle Map',
    ownership: { default: 3 },
    flags: {
      'vtm-chronicle-phone-map': {
        isMapStore: true,
        defaultView: { ...V, zoom: 12 },
        items: {
          old1: item('old1', { label: 'Eki old pin', lat: 36.13, lng: -115.16, icon: 'fa-solid fa-house', creatorUserId: 'u1', creatorActorId: 'a1' }),
          old2: item('old2', { label: 'Sam no user', lat: 36.14, lng: -115.15, icon: 'fa-solid fa-skull', creatorActorId: 'a2' }),
          old3: item('old3', { label: 'GM old', lat: 36.15, lng: -115.14, icon: 'fa-solid fa-eye', creatorUserId: 'gm' })
        }
      }
    }
  }]
}

const browser = await chromium.launch()

async function open (scenario, { darkFails = false, look = null } = {}) {
  const page = await browser.newPage({ viewport: { width: 420, height: 760 }, deviceScaleFactor: 2 })
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()) })
  const searches = []
  let n = 0
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'server.arcgisonline.com' || url.hostname.endsWith('tile.openstreetmap.org')) {
      const dark = url.hostname.includes('arcgis')
      if (dark && darkFails) return route.fulfill({ status: 404, body: '' })
      const file = TILE_DIR ? path.join(TILE_DIR, `${dark ? 'dark' : 'light'}${n++ % 8}.png`) : null
      return route.fulfill({ contentType: 'image/png', body: file ? fs.readFileSync(file) : FLAT })
    }
    if (url.hostname === 'nominatim.openstreetmap.org') {
      searches.push(url.search)
      const bounded = url.searchParams.get('bounded') === '1'
      const body = bounded
        ? [{ display_name: 'Fremont Street Experience, Fremont Street, Downtown, Las Vegas, Clark County, Nevada, 89101, United States', lat: '36.1707', lon: '-115.1446' }]
        : [{ display_name: 'Fremont, Alameda County, California, United States', lat: '37.5483', lon: '-121.9886' }]
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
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
  await page.addStyleTag({ content: `body{margin:0;background:#050304;font-family:system-ui} #frame{position:absolute;left:30px;top:20px;width:330px;height:700px;border-radius:38px;overflow:hidden;background:#000;box-shadow:0 0 0 8px #1b1b1d} #content{position:absolute;inset:0;padding:14px;display:flex;flex-direction:column;--vtm-phone-accent:#c0122f;--vtm-phone-accent-dark:#6d0a1b}` })
  await page.evaluate(`window.SCENARIO = ${JSON.stringify(scenario)}`)
  await page.addScriptTag({ content: STUBS })
  if (look) await page.evaluate((l) => { window.PRESET_LOOK = l }, look)
  await page.addScriptTag({ url: '/vtm-chronicle-phone-map/lib/leaflet/leaflet.js' })
  await page.addScriptTag({ type: 'module', url: '/vtm-chronicle-phone-map/scripts/map.js' })
  await page.waitForFunction(() => window.Hooks && window.L)
  await page.waitForTimeout(150)
  await page.evaluate(async () => {
    Hooks.callAll('init')
    if (window.PRESET_LOOK) await game.settings.set('vtm-chronicle-phone-map', 'look', window.PRESET_LOOK)
    const phone = { registerApp: (app) => { window.APP = app }, visibleLocations: () => [], portraitOf: () => '' }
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
  })
  await page.waitForTimeout(900)
  return { page, errors, searches }
}

const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) })
const labels = (page) => page.evaluate(() => [...document.querySelectorAll('.leaflet-tooltip')].map(t => t.textContent))
const markerCount = (page) => page.evaluate(() => document.querySelectorAll('.leaflet-marker-icon.vtm-map-pin').length)

// ---- 1. a player's map
{
  const { page, errors, searches } = await open(playerWorld, { look: 'noir' })
  await shot(page, '1-player-noir')
  ok(await page.evaluate(() => document.querySelector('.vtm-map-screen').classList.contains('look-noir')), 'noir look when picked')
  ok(await page.evaluate(() => [...document.querySelectorAll('.leaflet-tile')].some(t => t.src.includes('Dark_Gray_Base'))), 'dark Esri tiles requested')
  const ids = await page.evaluate(() => [...document.querySelectorAll('.vtm-map-pin')].map(el => el.className))
  ok(await markerCount(page) === 7, `player sees 7 pins (got ${await markerCount(page)})`)
  // hover each pin and read its tooltip text: simpler to read the instance list via tooltips bound
  const visible = await page.evaluate(() => {
    const out = []
    document.querySelectorAll('.leaflet-marker-icon.vtm-map-pin').forEach(el => out.push(el.className))
    return out
  })
  ok(visible.some(c => c.includes('kind-elysium')) && visible.some(c => c.includes('kind-heat')) && visible.some(c => c.includes('kind-feeding')), 'Kindred kinds drawn')
  ok(visible.filter(c => c.includes('kind-seen')).length === 2 && visible.filter(c => c.includes('is-stale')).length === 1, 'older sighting of the same SPC is faded')
  ok((await labels(page)).includes('Elysium: Caesars'), 'Elysium name always shows')
  ok(await page.evaluate(() => document.querySelectorAll('.vtm-map-heat-glow').length === 1), 'Heat glow drawn')

  // popup on another player's public pin: no edit/delete
  async function clickPin (label) {
    // leaflet tooltips are created on hover; find the marker by hovering each until tooltip matches
    const handles = await page.$$('.leaflet-marker-icon.vtm-map-pin')
    for (const h of handles) {
      // Events go straight to the marker: 1.0's search bar and chips can sit over a pin.
      await h.dispatchEvent('mouseover')
      await page.waitForTimeout(40)
      const tips = await labels(page)
      await h.dispatchEvent('mouseout')
      if (tips.includes(label)) { await h.dispatchEvent('click'); await page.waitForTimeout(150); return true }
    }
    return false
  }
  ok(await clickPin('Dez public bar'), 'found another player\'s public pin')
  ok(await page.evaluate(() => !!document.querySelector('.vtm-map-popup') && !document.querySelector('.vtm-map-popup-actions')), 'no Edit/Delete on someone else\'s pin')
  await page.evaluate(() => document.querySelector('.nm-sheet-close')?.click())
  ok(await clickPin('Back alley feed'), 'found own feeding ground')
  await shot(page, '2-own-feeding-popup')
  ok(await page.evaluate(() => !!document.querySelector('.vtm-map-popup-actions') && document.querySelector('.vtm-map-popup').textContent.includes('Sanguine') && document.querySelector('.vtm-map-popup').textContent.includes('Only me')), 'own pin: Edit/Delete, resonance, Only me')

  // delete own pin uses the suite dialog, writes only the player's store
  await page.evaluate(() => [...document.querySelectorAll('.vtm-map-popup-actions button')].find(b => b.textContent.includes('Delete')).click())
  await page.waitForTimeout(200)
  const log = await page.evaluate(() => LOG)
  ok(log.some(l => l[0] === 'confirm'), 'delete asks with a dialog, not confirm()')
  ok(log.some(l => l[0] === 'update' && l[1] === 'Map pins: u1'), 'delete went to the player\'s own store')
  ok(await markerCount(page) === 6, 'pin gone')

  // new Heat pin, defaults follow the kind (1.0: Contribute > Add a place)
  const addPlace = async () => {
    await page.click('.nm-nav [data-tab="contribute"]')
    await page.evaluate(() => [...document.querySelectorAll('.nm-list-row')].find(r => r.textContent.includes('Add a place')).click())
  }
  await addPlace()
  await page.mouse.click(200, 300)
  await page.waitForTimeout(100)
  await page.selectOption('.vtm-map-edit-kind', 'heat')
  ok(await page.evaluate(() => document.querySelector('.vtm-map-edit-vis').value === 'coterie:c1'), 'Heat pin starts shared with my coterie')
  ok(await page.evaluate(() => document.querySelector('.vtm-map-edit-heat-row').style.display !== 'none' && document.querySelector('.vtm-map-edit-seen-row').style.display === 'none'), 'Heat row shown, last-seen row hidden')
  await page.fill('.vtm-map-edit-label', 'Cops at the Peppermill')
  await page.fill('.vtm-map-edit-heat', '3')
  await shot(page, '3-new-heat-pin')
  await page.click('[data-action="edit-save"]')
  await page.waitForTimeout(200)
  const saved = await page.evaluate(() => Object.values(game.journal.find(j => j.flags['vtm-chronicle-phone-map'].owner === 'u1').flags['vtm-chronicle-phone-map'].items).find(i => i.label === 'Cops at the Peppermill'))
  ok(saved && saved.kind === 'heat' && saved.vis === 'coterie' && saved.coterieId === 'c1' && saved.creatorUserId === 'u1', 'Heat pin saved in own store with coterie visibility')

  // last seen
  await addPlace()
  await page.mouse.click(160, 420)
  await page.waitForTimeout(100)
  await page.selectOption('.vtm-map-edit-kind', 'seen')
  await page.fill('.vtm-map-edit-spc', 'Lady Quell')
  await page.click('[data-action="edit-save"]')
  await page.waitForTimeout(250)
  const seen = await page.evaluate(() => Object.values(game.journal.find(j => j.flags['vtm-chronicle-phone-map'].owner === 'u1').flags['vtm-chronicle-phone-map'].items).find(i => i.kind === 'seen' && i.seenAt > Date.now() - 60e3))
  ok(seen && seen.spcActorId === 'n1' && seen.label === 'Lady Quell seen here', 'last-seen pin links the SPC and names itself')
  ok(await page.evaluate(() => document.querySelectorAll('.vtm-map-pin.kind-seen.is-stale').length === 2), 'the new sighting fades both older ones')

  // search
  await page.fill('.nm-search-input', 'Fremont')
  await page.waitForTimeout(1600)
  await shot(page, '4-search-fremont')
  ok(searches.length >= 1 && searches[0].includes('bounded=1') && searches[0].includes('viewbox='), `Photon down: Nominatim fallback bounded to the city (${searches[0]})`)
  const res = await page.evaluate(() => [...document.querySelectorAll('.nm-suggest-row')].map(b => b.textContent))
  ok(res[0]?.includes('Heat on Fremont') && res.some(t => t.includes('Fremont Street Experience')), 'your pins first, then Vegas places')
  await page.evaluate(() => document.querySelector('[data-action="search-clear"]').click())

  // layers
  await page.click('[data-action="toggle-filters"]')
  await page.waitForTimeout(100)
  await shot(page, '5-layers')
  await page.uncheck('[data-filter="seen"]')
  ok(await page.evaluate(() => document.querySelectorAll('.vtm-map-pin.kind-seen').length === 0), 'Last seen layer can be hidden')
  await page.click('[data-look="street"]')
  await page.waitForTimeout(400)
  ok(await page.evaluate(() => document.querySelector('.vtm-map-screen').classList.contains('look-street') && [...document.querySelectorAll('.leaflet-tile')].some(t => t.src.includes('tile.openstreetmap.org'))), 'Street look still available')
  await page.click('[data-action="layers-close"]')
  await shot(page, '6-street-look')
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`)
  await page.close()
}

// ---- 2. the GM: migration of the 0.4 store, sees everything, wire
{
  const { page, errors } = await open(legacyWorld)
  const state = await page.evaluate(() => game.journal.map(j => ({ name: j.name, owner: j.flags['vtm-chronicle-phone-map'].owner, ownership: j.ownership, items: Object.keys(j.flags['vtm-chronicle-phone-map'].items ?? {}) })))
  const gm = state.find(s => s.owner === 'gm')
  const u1 = state.find(s => s.owner === 'u1')
  const u2 = state.find(s => s.owner === 'u2')
  ok(gm && gm.ownership.default === 2 && gm.items.join() === 'old3', `old shared store locked to read-only, keeps GM pins (${JSON.stringify(gm)})`)
  ok(u1?.items.join() === 'old1' && u1.ownership.u1 === 3 && u1.ownership.default === 2, 'Eki\'s old pin moved to Eki\'s own store')
  ok(u2?.items.join() === 'old2', 'a pin with only a character moved to that player')
  ok(await markerCount(page) === 3, 'GM sees all three')
  const wire0 = await page.evaluate(() => WIRE.length)
  ok(wire0 === 0, 'migration puts nothing on the wire')
  // a player adds an Elysium pin -> wire
  await page.evaluate(async () => {
    const j = game.journal.find(x => x.flags['vtm-chronicle-phone-map'].owner === 'u1')
    await j.update({ 'flags.vtm-chronicle-phone-map.items.e1': { id: 'e1', type: 'marker', kind: 'elysium', label: 'Elysium: the Neon Boneyard', lat: 36.177, lng: -115.135, vis: 'public', creatorUserId: 'u1', creatorActorId: 'a1', createdAt: 2, updatedAt: 2 } })
  })
  await page.waitForTimeout(150)
  const wire = await page.evaluate(() => WIRE)
  ok(wire.length === 1 && wire[0].type === 'map.elysium' && wire[0].location?.label === 'Elysium: the Neon Boneyard', 'new Kindred pin goes on the wire')
  ok(await page.evaluate(() => [...document.querySelectorAll('.leaflet-tooltip')].some(t => t.textContent.includes('Neon Boneyard'))), 'GM map updated live')
  await shot(page, '7-gm-after-migration')
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`)
  await page.close()
}

// ---- 3. dark tiles blocked -> inverted street tiles
{
  const { page, errors } = await open(playerWorld, { darkFails: true, look: 'noir' })
  await page.waitForTimeout(800)
  ok(await page.evaluate(() => document.querySelector('.vtm-map-screen').classList.contains('is-inverted') && [...document.querySelectorAll('.leaflet-tile')].some(t => t.src.includes('tile.openstreetmap.org'))), 'falls back to inverted street tiles')
  await shot(page, '8-fallback-inverted')
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`)
  await page.close()
}

await browser.close()
console.log(fails ? `\n${fails} FAILED` : '\nall passed')
process.exit(fails ? 1 : 0)
