// Nightfeed 0.13.3: profile pictures and banners can be changed on the profile (GM: any account; player: own).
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
  const run = async (as) => {
    await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?${as === 'gm' ? 'as=gm&' : ''}apps=vtm-chronicle-phone-feed`)
    await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
    await page.evaluate(async () => {
      await JournalEntry.create({ name: 'Nightfeed', flags: { 'vtm-chronicle-phone-feed': { isFeedStore: true, posts: {
        x1: { id: 'x1', authorActorId: 'a2', text: 'hi', created: Date.now() - 60000 },
        x2: { id: 'x2', authorUserId: 'G1', persona: { name: 'Club Velvet', handle: 'clubvelvet', avatar: '' }, text: 'tonight', created: Date.now() - 50000 }
      }, stories: {}, threads: {} } } })
      PHONE.pickImage = async () => 'tokenizer/npc-images/SPCs/new-face.png'
      PHONE.openImageCropper = async p => p
      await PHONE.open(); await PHONE.mainView.unlockAndShow()
    })
    await settle(page, 400)
  }
  const store = () => page.evaluate(() => game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'].profiles ?? {})
  const openProfile = async key => { await page.evaluate(k => PHONE.mainView.openApp('vtm-chronicle-phone-feed', { profile: k }), key); await settle(page, 600) }

  // ---- GM: an SPC (actor) account
  await run('gm')
  await openProfile('a2')
  ok(await page.locator(`${F} [data-action="profile-avatar"]`).isVisible(), 'GM: camera on an SPC\'s profile picture, no Edit needed')
  ok(await page.locator(`${F} [data-action="banner"]`).isVisible(), 'GM: banner button shows without Edit')
  await page.click(`${F} [data-action="profile-avatar"]`)
  await settle(page, 500)
  ok((await store()).a2?.pfp === 'tokenizer/npc-images/SPCs/new-face.png', 'the picture is saved on the profile')
  ok((await page.locator(`${F} .nf-profile-head .nf-avatar img`).getAttribute('src')) === 'tokenizer/npc-images/SPCs/new-face.png', 'and shows on the profile')
  await page.evaluate(() => { PHONE.pickImage = async () => 'tokenizer/npc-images/SPCs/banner.png' })
  await page.click(`${F} [data-action="banner"]`)
  await settle(page, 500)
  ok((await store()).a2?.banner === 'tokenizer/npc-images/SPCs/banner.png', 'banner saved')
  if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/profile-gm.png` })
  await page.click(`${F} [data-action="remove-avatar"]`)
  await settle(page, 500)
  ok(!(await store()).a2?.pfp, 'reset goes back to the character portrait')
  // a made-up (persona) account
  await page.evaluate(() => { PHONE.pickImage = async () => 'tokenizer/npc-images/SPCs/velvet.png' })
  await openProfile('p_clubvelvet')
  await page.click(`${F} [data-action="profile-avatar"]`)
  await settle(page, 500)
  ok((await page.locator(`${F} .nf-profile-head .nf-avatar img`).getAttribute('src')) === 'tokenizer/npc-images/SPCs/velvet.png', 'GM: a persona account\'s picture changes too')

  // ---- player: own account yes, others no
  await run('player')
  await openProfile('me')
  ok(await page.locator(`${F} [data-action="profile-avatar"]`).isVisible(), 'player: camera on their own profile')
  await page.click(`${F} [data-action="profile-avatar"]`)
  await settle(page, 500)
  ok((await store()).me?.pfp === 'tokenizer/npc-images/SPCs/new-face.png', 'player: saved')
  await openProfile('a2')
  ok(!(await page.locator(`${F} [data-action="profile-avatar"]`).count()) && !(await page.locator(`${F} [data-action="banner"]`).count()), 'player: nothing to change on someone else\'s profile')

  const real = errors.filter(e => !/AbortError/.test(e))
  assert.deepEqual(real, [], 'no page errors')
  console.log(`profile pictures smoke: ${passed} checks passed`)
} catch (err) {
  console.error('page errors:', errors)
  throw err
} finally {
  await browser.close()
  server.close()
}
