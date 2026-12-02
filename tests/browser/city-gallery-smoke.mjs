// Nightfeed 0.13.1: the SPC portraits drawer beside the City accounts window.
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

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 780 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  const facePng = n => FACES ? fs.readFileSync(path.join(FACES, `face${n % 9}.png`)) : Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAEgQHAvd1KbQAAAABJRU5ErkJggg==', 'base64')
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

  // A folder of SPC portraits, with a subfolder; one face already belongs to an actor.
  await page.evaluate(() => {
    window.BROWSED = []
    const base = 'tokenizer/npc-images/SPCs'
    foundry.applications.apps.FilePicker.browse = async (src, dir) => {
      BROWSED.push(dir)
      if (dir === base) return { files: [...Array.from({ length: 7 }, (_, i) => `${base}/spc-${i}.png`), `${base}/notes.txt`], dirs: [`${base}/Casino staff`] }
      if (dir === `${base}/Casino staff`) return { files: [`${base}/Casino staff/dealer-7.png`, `${base}/Casino staff/pitboss-8.png`], dirs: [] }
      throw new Error('no such folder')
    }
    foundry.applications.apps.FilePicker.createDirectory = async () => ({})
    foundry.applications.apps.FilePicker.upload = async (src, dir, file) => ({ path: `${dir}/${file.name}` })
    window.FilePicker = foundry.applications.apps.FilePicker
    const a = game.actors.get?.('a2') ?? [...game.actors][1]
    a.img = `${base}/spc-2.png`
    window.ACTOR_NAME = a.name
  })
  await page.evaluate(`${api}.openCity('accounts')`)
  await settle(page, 600)
  const before = Object.keys((await flags()).cast ?? {}).length

  await page.evaluate(W => { document.querySelector(W).style.left = '120px' }, W)
  await page.click(`${W} [data-act="browse"]`)
  await settle(page, 500)
  ok(await page.locator(D).isVisible(), 'SPC portraits opens beside the window')
  ok(await page.evaluate(() => BROWSED[0]) === 'tokenizer/npc-images/SPCs', 'on the SPCs folder')
  ok(await page.locator(`${D} .nf-cm-gal-tile`).count() === 7, 'only the pictures are listed')
  const box = await page.evaluate(([W, D]) => { const a = document.querySelector(W).getBoundingClientRect(); const b = document.querySelector(D).getBoundingClientRect(); return { right: a.right, left: b.left, top: b.top, aTop: a.top, bottom: b.bottom, aBottom: a.bottom } }, [W, D])
  ok(Math.abs(box.left - box.right) <= 3 && box.top >= box.aTop && box.bottom <= box.aBottom + 1, `attached to the window's right edge (${JSON.stringify(box)})`)
  ok(await page.locator(`${W} [data-act="browse"]`).evaluate(b => b.classList.contains('is-active')), 'button shows it is open')
  ok(await page.locator(`${D} .nf-cm-gal-tile.is-used`).count() === 1, 'the face an actor wears is marked')

  // Follows the window when it moves; flips left with no room on the right.
  await page.evaluate(W => { document.querySelector(W).style.left = '20px' }, W)
  await settle(page, 200)
  let b2 = await page.evaluate(([W, D]) => [document.querySelector(W).getBoundingClientRect().right, document.querySelector(D).getBoundingClientRect().left], [W, D])
  ok(Math.abs(b2[0] - b2[1]) <= 3, 'follows the window')
  await page.evaluate(W => { document.querySelector(W).style.left = '500px' }, W)
  await settle(page, 200)
  b2 = await page.evaluate(([W, D]) => [document.querySelector(W).getBoundingClientRect().left, document.querySelector(D).getBoundingClientRect().right, document.querySelector(D).classList.contains('is-left')], [W, D])
  ok(b2[2] && Math.abs(b2[0] - b2[1]) <= 3, 'docks on the left when the right is full')
  await page.evaluate(W => { document.querySelector(W).style.left = '120px' }, W)
  await settle(page, 200)

  // Subfolder and back; filter.
  await page.click(`${D} [data-gal-dir$="Casino staff"]`)
  await settle(page, 300)
  ok(await page.locator(`${D} .nf-cm-gal-tile`).count() === 2, 'opens a subfolder')
  await page.click(`${D} .nf-cm-gal-crumb`)
  await settle(page, 300)
  ok(await page.locator(`${D} .nf-cm-gal-tile`).count() === 7, 'and back up')
  await page.fill(`${D} [data-gal-filter]`, 'spc-3')
  await settle(page, 150)
  ok(await page.locator(`${D} .nf-cm-gal-tile:visible`).count() === 1, 'filters by name')
  await page.fill(`${D} [data-gal-filter]`, '')

  // Pick two (one the actor wears) and make them.
  await page.click(`${D} [data-gal-pick$="spc-2.png"]`)
  await page.click(`${D} [data-gal-pick$="spc-5.png"]`)
  await settle(page, 150)
  ok((await page.locator(`${D} [data-gal="make"]`).innerText()).includes('2'), 'Make 2 accounts')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/city-gallery.png` })
  await page.click(`${D} [data-gal="make"]`)
  await page.waitForFunction(n => Object.keys(game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'].cast ?? {}).length >= n + 2, before, { timeout: 8000 })
  await settle(page, 600)
  const cast = Object.values((await flags()).cast)
  const fromActor = cast.find(a => a.source?.endsWith('spc-2.png'))
  const other = cast.find(a => a.source?.endsWith('spc-5.png'))
  const actorName = await page.evaluate(() => ACTOR_NAME)
  ok(fromActor && fromActor.name === actorName, `the actor's face brings the actor's name (${fromActor?.name})`)
  ok(other && other.avatar.endsWith('spc-5.png'), 'the other gets the picture as its profile photo')
  const asks = await page.evaluate(() => ASKS.filter(a => a.opts.images?.length).length)
  ok(asks >= 2, 'each picture went to the AI')
  ok(await page.locator(`${D} .nf-cm-gal-tile.is-used`).count() === 2, 'both now show as in use')
  ok(await page.locator(`${D} .nf-cm-gal-tile.is-picked`).count() === 0, 'picks cleared')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/city-gallery-made.png` })

  // Drag a face onto an account's picture.
  await page.evaluate(([D, W]) => {
    const tile = document.querySelector(`${D} [data-gal-pick$="spc-6.png"]`)
    const dt = new DataTransfer()
    tile.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }))
    document.querySelector(`${W} .nf-cm-acc[data-id="scanner"] [data-act="avatar"]`).dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  }, [D, W])
  await settle(page, 700)
  ok(await page.locator('.vtm-cropper-overlay').isVisible(), 'the cropper opens over the windows')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/city-gallery-crop.png` })
  await page.click('.vtm-cropper-overlay [data-action="cropper-save"]')
  await settle(page, 700)
  const scan = (await flags()).cast?.scanner
  ok(scan?.avatar, `dragging a face onto an account's picture sets it (${String(scan?.avatar).slice(0, 40)})`)

  // Close hides it; closing the window removes it.
  await page.click(`${D} [data-gal="close"]`)
  await settle(page, 300)
  ok(!(await page.locator(D).isVisible()), 'closes')
  await page.click(`${W} [data-act="browse"]`)
  await settle(page, 300)
  ok(await page.locator(D).isVisible(), 'reopens')
  await page.evaluate(() => foundry.applications.instances?.get?.('nf-city-manager')?.close?.() ?? null)
  await page.evaluate(`${api}.openCity('accounts')`).catch(() => {})

  const real = errors.filter(e => !/AbortError/.test(e))
  assert.deepEqual(real, [], 'no page errors')
  console.log(`city gallery smoke: ${passed} checks passed`)
} catch (err) {
  console.error('page errors:', errors)
  throw err
} finally {
  await browser.close()
  server.close()
}
