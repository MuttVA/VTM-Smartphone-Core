// Phone 0.35.1: the dashed "Drop to …" outline over the phone never gets stuck after a drag.
// Browser smoke test with Foundry stand-ins (phone-shell.html). Not a Foundry test.
// Run from the repo root:  node tests/browser/drop-outline-smoke.mjs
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

try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 780 } })
  page.on('pageerror', e => errors.push(e.message))
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  const run = async (as) => {
    await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?${as === 'gm' ? 'as=gm&' : ''}apps=vtm-chronicle-phone-feed`)
    await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
    await page.evaluate(async () => {
      await JournalEntry.create({ name: 'Nightfeed', flags: { 'vtm-chronicle-phone-feed': { isFeedStore: true, posts: {
      }, stories: {}, threads: {} } } })
      await PHONE.open(); await PHONE.mainView.unlockAndShow()
    })
    await settle(page, 400)
  }
  const stuck = () => page.evaluate(() => document.querySelector('#vtm-phone-frame').classList.contains('is-image-dragging'))
  // Fires a drag event with a DataTransfer that looks like it might hold a picture.
  const fire = (sel, type, extra = {}) => page.evaluate(({ sel, type, extra }) => {
    const el = document.querySelector(sel)
    const dt = new DataTransfer(); dt.setData('text/plain', 'not a picture')
    el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, ...extra }))
  }, { sel, type, extra })

  await run('gm')
  await page.evaluate(() => PHONE.mainView.openApp('vtm-chronicle-phone-feed', { profile: 'a2' }))
  await settle(page, 600)
  const target = `${F} [data-vtm-image-drop]`
  ok(await page.locator(target).count() > 0, 'the profile has a drop spot')

  // 1. Drop on an app's own drop spot (it stops the event before the phone sees it)
  await fire(target, 'dragenter'); await fire(target, 'dragover')
  ok(await stuck(), 'outline shows while dragging')
  await fire(target, 'drop')
  await settle(page, 200)
  ok(!(await stuck()), 'outline goes away after dropping on an app\'s drop spot')
  ok(!(await page.locator(`${F} .is-image-target`).count()), 'and the spot\'s own highlight too')

  // 2. The drag leaves without a "leave" (dropped elsewhere, Esc, window switch)
  await fire(`${F} .vtm-phone-screen`, 'dragenter'); await fire(`${F} .vtm-phone-screen`, 'dragover')
  ok(await stuck(), 'outline shows again')
  await settle(page, 900)
  ok(!(await stuck()), 'outline clears itself once drag-over stops coming')

  // 3. A drag that ends anywhere on the page
  await fire(`${F} .vtm-phone-screen`, 'dragenter')
  await page.evaluate(() => document.body.dispatchEvent(new DragEvent('dragend', { bubbles: true })))
  ok(!(await stuck()), 'outline clears when the drag ends anywhere')

  // 4. An outline that is stuck anyway goes on the next mouse move over the phone
  await fire(`${F} .vtm-phone-screen`, 'dragenter')
  await page.hover(`${F} .vtm-phone-screen`)
  await page.mouse.move(300, 300); await page.mouse.move(310, 320)
  await settle(page, 100)
  ok(!(await stuck()), 'moving the mouse over the phone clears a stuck outline')

  const real = errors.filter(e => !/AbortError/.test(e))
  assert.deepEqual(real, [], 'no page errors')
  console.log(`drop outline smoke: ${passed} checks passed`)
} catch (err) {
  console.error('page errors:', errors)
  throw err
} finally {
  await browser.close()
  server.close()
}
