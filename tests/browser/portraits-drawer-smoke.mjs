// Core 0.7.0 SPC portraits drawer, through the phone's shared picture sheet (Phone 0.34.0).
// Browser smoke test with Foundry stand-ins, not Foundry. Run: node tests/browser/portraits-drawer-smoke.mjs
// Browser smoke test with Foundry stand-ins (phone-shell.html, as the GM, with a fake Forge). Not a Foundry test.
// Run from the repo root:  node tests/browser/city-feed-smoke.mjs   (SHOTS=<dir> saves screenshots)
// Needs Playwright and handlebars (NODE_PATH may point at a node_modules that has them).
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

// A small ApplicationV2 stand-in: renders the PARTS template with Handlebars into a fixed window.
const APP_STUB = `ApplicationV2: class {
  constructor (o = {}) { this.options = o }
  get element () { return this._el }
  async render () {
    if (!this._el) {
      const d = this.constructor.DEFAULT_OPTIONS
      this._el = document.createElement('div'); this._el.id = d.id; this._el.className = 'application ' + (d.classes ?? []).join(' ')
      this._el.style.cssText = 'position:fixed;left:470px;top:10px;width:' + d.position.width + 'px;height:' + d.position.height + 'px;z-index:200;display:flex;flex-direction:column;border-radius:12px;overflow:hidden;box-shadow:0 10px 40px #000'
      const wc = document.createElement('section'); wc.className = 'window-content'; wc.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column'
      this._el.appendChild(wc); document.body.appendChild(this._el)
    }
    const ctx = await this._prepareContext({})
    const tpl = this.constructor.PARTS.body.template.replace(/^modules\\//, '')
    const text = await (await fetch('/' + tpl)).text()
    this._el.querySelector('.window-content').innerHTML = Handlebars.compile(text)(ctx)
    this.rendered = true
    this._onRender?.(ctx, {})
    return this
  }
  bringToFront () {}
  close () { this._el?.remove(); this._el = null; this.rendered = false }
}, HandlebarsApplicationMixin: (c) => c,`

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (rel === '/__handlebars.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return fs.createReadStream(HB).pipe(res) }
  let base = ROOT
  if (rel.startsWith('/__fa/')) { if (!FA) { res.writeHead(404); return res.end() } base = FA; rel = rel.slice(5) }
  rel = rel.replace(/^\/modules\//, '/')
  const p = path.join(base, rel)
  if (!p.startsWith(base) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  if (rel === '/tests/browser/phone-shell.html') {
    const html = fs.readFileSync(p, 'utf8').replace('ApplicationV2: class {}, HandlebarsApplicationMixin: (c) => c,', APP_STUB)
    res.writeHead(200, { 'Content-Type': 'text/html' })
    return res.end(html)
  }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] ?? 'application/octet-stream' })
  fs.createReadStream(p).pipe(res)
}).listen(0)
const PORT = server.address().port

const browser = await chromium.launch()
const errors = []
let passed = 0
const ok = (cond, msg) => { assert.ok(cond, msg); passed++ }
const settle = (page, ms = 400) => page.waitForTimeout(ms)
const F = '#vtm-phone-frame'
const W = '#nf-city-manager'
const D = '.nf-cm-drawer'
const FACES = process.env.FACES || ''
const STREET = fs.readFileSync(path.join(ROOT, 'tests/browser/pics/street.png'))

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 780 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  const facePng = n => FACES ? fs.readFileSync(path.join(FACES, `face${n % 9}.png`)) : STREET
  await page.route(/\/tokenizer\/npc-images\//, r => r.fulfill({ status: 200, contentType: 'image/png', body: facePng(Number(r.request().url().match(/(\d+)\.png/)?.[1] ?? 0)) }))
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?as=gm&apps=vtm-chronicle-phone-calendar,vtm-chronicle-phone-feed`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  // A fake Forge: answers the two new jobs from what the prompt asks for, and records the calls.
  await page.evaluate(async () => {
    window.ASKS = []
    game.modules.set('vtm-chronicle-forge', {
      id: 'vtm-chronicle-forge',
      active: true,
      api: {
        isConfigured: () => true,
        ask: async (prompt, opts = {}) => {
          ASKS.push({ prompt, opts })
          const handles = [...prompt.matchAll(/@([a-z0-9]{3,20}) \(/g)].map(m => m[1])
          if (opts.images?.length) return { name: 'Rosa Diaz', handle: 'rosaonfremont', voice: 'dealer', bio: 'blackjack on Fremont. ask me nothing.', personality: 'Dry, tired, funny.', looks: 'red curls, leather jacket', followers: 2300, posts: [{ text: 'another double shift, another man who thinks 16 is a good hand', photo: 'tired feet in black flats', location: 'Fremont East' }, { text: 'tip your dealers', photo: '', location: '' }] }
          const n = Number(prompt.match(/Write (\d+) posts/)?.[1] ?? 3)
          return { posts: Array.from({ length: n }, (_, i) => ({ handle: handles[i % handles.length], text: `AI post ${i + 1} from @${handles[i % handles.length]}`, photo: i % 2 ? 'a neon sign in the rain' : '', location: i % 3 ? '' : 'Henderson' })) }
        }
      }
    })
    await JournalEntry.create({ name: 'Nightfeed', flags: { 'vtm-chronicle-phone-feed': { isFeedStore: true, posts: {}, stories: {}, threads: {} } } })
  })
  const bootErrors = await page.evaluate(() => window.ERRORS ?? [])
  assert.deepEqual(bootErrors, [], "modules load")
  const api = 'game.modules.get("vtm-chronicle-phone-feed").api'
  const flags = () => page.evaluate(() => game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'])

  await page.evaluate(async () => {
    const { Portraits } = await import('/vtm-chronicle-core/scripts/portraits.js')
    game.modules.get('vtm-chronicle-core').api.portraits = Portraits
    window.BROWSED = []
    const base = 'tokenizer/npc-images/SPCs'
    foundry.applications.apps.FilePicker.browse = async (src, dir) => {
      BROWSED.push(dir)
      if (dir === base) return { files: Array.from({ length: 7 }, (_, i) => `${base}/spc-${i}.png`), dirs: [`${base}/Bikers`] }
      if (dir === `${base}/Bikers`) return { files: [`${base}/Bikers/rider-3.png`], dirs: [] }
      throw new Error('no such folder')
    }
    foundry.applications.apps.FilePicker.createDirectory = async () => ({})
    foundry.applications.apps.FilePicker.upload = async (src, dir, file) => ({ path: `${dir}/${file.name}` })
    window.FilePicker = foundry.applications.apps.FilePicker
    await PHONE.open(); await PHONE.mainView.unlockAndShow()
  })
  await settle(page, 600)
  const P = '.vtmc-pd'

  // ---- inside the phone: the sheet gets an SPC portraits button, the drawer docks to the phone
  await page.evaluate(() => { window.PICKED = 'pending'; PHONE.pickImage({ title: 'Contact photo' }).then(p => { PICKED = p }) })
  await settle(page, 400)
  ok(await page.locator('.vtm-picker [data-act="spc"]').isVisible(), 'the picture sheet has SPC portraits for the GM')
  await page.click('.vtm-picker [data-act="spc"]')
  await settle(page, 500)
  ok(await page.locator(P).isVisible(), 'the drawer opens')
  ok(await page.evaluate(() => BROWSED[0]) === 'tokenizer/npc-images/SPCs', 'on the SPCs folder')
  ok(await page.locator(`${P} .vtmc-pd-tile`).count() === 7, 'with its faces')
  const dock = await page.evaluate(P => {
    const f = document.querySelector('#vtm-phone-frame')
    const a = (f.closest('.application, .app') ?? f).getBoundingClientRect(); const b = document.querySelector(P).getBoundingClientRect()
    const z = Number(getComputedStyle(document.querySelector(P)).zIndex)
    return { gapR: Math.abs(b.left - a.right), gapL: Math.abs(b.right - a.left), z }
  }, P)
  ok(Math.min(dock.gapR, dock.gapL) <= 3, `docked to the phone (${JSON.stringify(dock)})`)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/portraits-phone.png` })
  await page.click(`${P} [data-dir$="Bikers"]`)
  await settle(page, 300)
  ok(await page.locator(`${P} .vtmc-pd-tile`).count() === 1, 'subfolders open')
  await page.click(`${P} .vtmc-pd-tile`)
  await settle(page, 400)
  ok(await page.evaluate(() => PICKED) === 'tokenizer/npc-images/SPCs/Bikers/rider-3.png', 'a face is the picked picture')
  ok(!(await page.locator(P).count()) && !(await page.locator('.vtm-picker').count()), 'drawer and sheet close')

  // ---- the sheet closed another way takes the drawer with it
  await page.evaluate(() => { window.PICKED = 'pending'; PHONE.pickImage({ title: 'Banner' }).then(p => { PICKED = p }) })
  await settle(page, 300)
  await page.click('.vtm-picker [data-act="spc"]')
  await settle(page, 300)
  ok(await page.evaluate(() => BROWSED.at(-1)) === 'tokenizer/npc-images/SPCs/Bikers', 'remembers the last folder')
  await page.click('.vtm-picker [data-act="cancel"]')
  await settle(page, 300)
  ok(!(await page.locator(P).count()) && (await page.evaluate(() => PICKED)) === null, 'cancelling the sheet closes the drawer')

  // ---- floating sheet (no phone view): docks to the sheet's card, above the overlay
  await page.evaluate(() => { window.PICKED = 'pending'; PHONE.pickImage({ view: {}, title: 'Profile picture', crop: { aspectRatio: 1, shape: 'circle' } }).then(p => { PICKED = p }) })
  await settle(page, 300)
  await page.click('.vtm-picker [data-act="spc"]')
  await settle(page, 400)
  const fl = await page.evaluate(P => {
    const a = document.querySelector('.vtm-picker-card').getBoundingClientRect(); const d = document.querySelector(P); const b = d.getBoundingClientRect()
    return { gapR: Math.abs(b.left - a.right), gapL: Math.abs(b.right - a.left), above: Number(getComputedStyle(d).zIndex) > Number(getComputedStyle(document.querySelector('.vtm-picker')).zIndex || 0) }
  }, P)
  ok(Math.min(fl.gapR, fl.gapL) <= 3 && fl.above, `floating: docked to the sheet, above it (${JSON.stringify(fl)})`)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/portraits-floating.png` })
  await page.click(`${P} .vtmc-pd-crumb`)
  await settle(page, 300)
  await page.click(`${P} [data-pick$="spc-4.png"]`)
  await settle(page, 500)
  ok(await page.locator('.vtm-cropper-overlay').isVisible(), 'a crop still follows')
  await page.click('.vtm-cropper-overlay [data-action="cropper-save"]')
  await settle(page, 600)
  ok(String(await page.evaluate(() => PICKED)).length > 5, 'and the cropped picture comes back')

  // ---- multi pick straight from the API (what Mind's Theater uses)
  const multi = page.evaluate(() => game.modules.get('vtm-chronicle-core').api.portraits.pick({ anchor: document.querySelector('#vtm-phone-frame'), multi: true, title: 'Add looks' }))
  await settle(page, 400)
  await page.click(`${P} [data-pick$="spc-1.png"]`)
  await page.click(`${P} [data-pick$="spc-3.png"]`)
  await settle(page, 150)
  ok((await page.locator(`${P} .vtmc-pd-n`).count()) === 2, 'multi: numbered picks')
  await page.click(`${P} [data-act="use"]`)
  const got = await multi
  ok(Array.isArray(got) && got.length === 2 && got[1].endsWith('spc-3.png'), 'multi: returns the picks in order')

  // ---- players don't get it
  await page.evaluate(() => { game.user = game.users.find(u => !u.isGM) ?? game.user; game.user.can = () => false })
  await page.evaluate(() => { PHONE.pickImage({ title: 'x' }) })
  await settle(page, 300)
  ok(!(await page.locator('.vtm-picker [data-act="spc"]').count()), 'players see the usual sheet')
  await page.click('.vtm-picker [data-act="cancel"]')

  const real = errors.filter(e => !/AbortError/.test(e))
  assert.deepEqual(real, [], 'no page errors')
  console.log(`portraits drawer smoke: ${passed} checks passed`)
} catch (err) {
  console.error('page errors:', errors)
  throw err
} finally {
  await browser.close()
  server.close()
}
