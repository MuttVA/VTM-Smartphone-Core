// Nightfeed 0.13 scheduled posts on a PLAYER client with no GM: a due post appears on its own and buzzes the
// phone; a backfilled one does not. Browser smoke test with Foundry stand-ins (phone-shell.html). Not a Foundry test.
// Run from the repo root:  node tests/browser/city-feed-player-smoke.mjs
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
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?apps=vtm-chronicle-phone-feed`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  await page.evaluate(async () => {
    const mk = (id, created, scheduled, text) => ({ id, authorUserId: 'G1', authorActorId: null, persona: { name: 'LV Scanner Watch', handle: 'lvscannerwatch', avatar: '' }, text, image: null, images: [], location: '', kind: 'post', created, city: 'scanner', likes: {}, replies: {}, deleted: false, ...(scheduled ? { scheduled: true } : {}) })
    const posts = { a: mk('a', Date.now() - 3600000, false, 'old backfilled post'), b: mk('b', Date.now() + 3000, true, 'SCANNER: due soon'), c: mk('c', Date.now() + 3600000, true, 'later post') }
    await JournalEntry.create({ name: 'Nightfeed', flags: { 'vtm-chronicle-phone-feed': { isFeedStore: true, posts, stories: {}, threads: {} } } })
    Hooks.callAll('updateJournalEntry', game.journal[0], {})
  })
  const api = 'game.modules.get("vtm-chronicle-phone-feed").api'
  const texts = () => page.evaluate(`${api}.getPosts().map(p => p.text)`)
  ok(!(await texts()).includes('SCANNER: due soon'), 'player: not yet')
  const n0 = await page.evaluate(() => PHONE.getNotifications().length)
  await page.waitForTimeout(17500)
  const t = await texts()
  ok(t.includes('SCANNER: due soon') && !t.includes('later post'), 'player: the due post appears with no GM, the later one does not')
  const notes = await page.evaluate(() => PHONE.getNotifications().map(n => n.body))
  console.log('notifications', n0, notes)
  ok(notes.some(b => /due soon/.test(b)), 'player phone buzzed for it')
  ok(!notes.some(b => /old backfilled/.test(b)), 'not for the backfilled one')
  console.log(`player check: ${passed} passed`, errors)
} catch (err) {
  console.error(err)
  console.error('page errors:', errors)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
