// Nightfeed 0.15: the city crowd. Commenters come from a standing crowd of ~400 people (handles, names,
// faces, personas), spread out across posts, tappable into their own page, and managed in City accounts -> Crowd.
// Browser smoke test with Foundry stand-ins (phone-shell.html). Not a Foundry test.
// Run from the repo root:  node tests/browser/crowd-smoke.mjs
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 780 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?as=gm&apps=vtm-chronicle-phone-calendar,vtm-chronicle-phone-feed`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  await page.evaluate(async () => {
    await JournalEntry.create({ name: 'Nightfeed', flags: { 'vtm-chronicle-phone-feed': { isFeedStore: true, posts: {}, stories: {}, threads: {} } } })
  })
  const api = 'game.modules.get("vtm-chronicle-phone-feed").api'
  const flags = () => page.evaluate(() => game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'])

  // ---- the crowd itself
  const crowd = await page.evaluate(`${api}.crowd()`)
  ok(crowd.length === 400, `a crowd of 400 (${crowd.length})`)
  ok(new Set(crowd.map(m => m.handle.toLowerCase())).size === 400, 'every handle is different')
  ok(new Set(crowd.map(m => m.persona)).size >= 20, 'twenty-odd kinds of people')

  // ---- commenters on backfilled city posts come from the crowd, spread out
  await page.evaluate(`${api}.fillFeed({ count: 30, hours: 12, source: 'builtin' })`)
  await settle(page, 600)
  let f = await flags()
  const replies = Object.values(f.posts).flatMap(p => Object.values(p.replies ?? {}).map(r => ({ ...r, post: p.id })))
  const fromCrowd = replies.filter(r => r.crowd && r.crowdId)
  ok(fromCrowd.length >= 10 && fromCrowd.length === replies.filter(r => r.crowd).length, `backfilled comments all come from the crowd (${fromCrowd.length})`)
  const people = new Set(fromCrowd.map(r => r.crowdId))
  ok(people.size >= fromCrowd.length * 0.85, `and are spread out: ${people.size} people for ${fromCrowd.length} comments`)
  const byId = new Map(crowd.map(m => [m.id, m]))
  const r0 = fromCrowd[0]
  ok(byId.get(r0.crowdId)?.handle === r0.persona.handle && byId.get(r0.crowdId)?.name === r0.persona.name, 'a comment keeps who wrote it (name and handle)')
  for (const p of Object.values(f.posts)) {
    const ids = Object.values(p.replies ?? {}).map(r => r.crowdId).filter(Boolean)
    assert.equal(new Set(ids).size, ids.length, 'nobody comments twice on one post')
  }
  passed++

  // ---- a Boost brings new commenters, none already on that post
  const target = Object.values(f.posts).find(p => Object.values(p.replies ?? {}).some(r => r.crowdId))
  await page.evaluate(id => game.modules.get('vtm-chronicle-phone-feed').api.boost(id), target.id)
  await settle(page, 300)
  f = await flags()
  const fans = f.posts[target.id].crowd?.fans ?? []
  const there = new Set(Object.values(target.replies).map(r => r.crowdId))
  ok(fans.length > 0 && fans.every(x => x.crowdId && byId.has(x.crowdId) && !there.has(x.crowdId)), `Boost plans ${fans.length} new crowd commenters`)

  // ---- in the app: crowd avatars, names, and their own page
  await page.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow() })
  await page.evaluate(k => PHONE.mainView.openApp('vtm-chronicle-phone-feed', { profile: k }), `p_${target.persona.handle}`)
  await settle(page, 700)
  await page.click(`${F} [data-action="toggle-replies"][data-id="${target.id}"]`)
  await settle(page, 500)
  if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/crowd-comments.png` })
  const crowdBtn = page.locator(`${F} .nf-reply button.nf-avatar--crowd`).first()
  ok(await crowdBtn.isVisible(), 'a crowd commenter has a coloured avatar button')
  const who = await page.locator(`${F} .nf-reply .nf-crowd-name`).first().innerText()
  ok(/@\w/.test(who) && who.split('@')[0].trim().length > 0, `name and @handle on the comment ("${who}")`)
  const cid = await crowdBtn.getAttribute('data-id')
  await crowdBtn.click()
  await settle(page, 500)
  ok(await page.locator(`${F} .nf-person`).isVisible(), 'tapping them opens their page')
  const m = byId.get(cid)
  ok((await page.locator(`${F} .nf-person .nf-profile-name`).innerText()).includes(m.handle), 'with their name and handle')
  ok((await page.locator(`${F} .nf-person-post`).count()) >= 1, 'their own posts')
  ok((await page.locator(`${F} .nf-person-comment`).count()) >= 1, 'and their comments around the city')
  if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/crowd-person.png` })
  await page.click(`${F} [data-action="crowd-regular"]`)
  await settle(page, 400)
  ok(await page.evaluate(id => game.modules.get('vtm-chronicle-phone-feed').api.crowd().find(x => x.id === id).regular, cid) === !m.regular, 'GM: make them a regular from their page')
  await page.click(`${F} .nf-person-comment`)
  await settle(page, 500)
  ok(!(await page.locator(`${F} .nf-person`).count()), 'a comment opens the post it was on')

  // ---- City accounts -> Crowd
  await page.evaluate(`${api}.openCity('crowd')`)
  await settle(page, 600)
  ok((await page.locator(`${W} .nf-crowd-row`).count()) === 60, 'Crowd tab lists the first 60')
  ok((await page.locator(`${W} .nf-crowd-stats`).innerText()).includes('400 people'), 'with a count')
  await page.click(`${W} [data-act="crowd-add"]`)
  await settle(page, 400)
  ok((await page.evaluate(`${api}.crowd()`)).length === 450, 'Add 50 people')
  const first = await page.locator(`${W} .nf-crowd-row`).first().getAttribute('data-crowd')
  await page.fill(`${W} .nf-crowd-row[data-crowd="${first}"] [data-field="crowd-m-name"]`, 'Dolores the Great')
  await page.dispatchEvent(`${W} .nf-crowd-row[data-crowd="${first}"] [data-field="crowd-m-name"]`, 'change')
  await page.selectOption(`${W} .nf-crowd-row[data-crowd="${first}"] [data-field="crowd-m-persona"]`, 'goth')
  await settle(page, 400)
  let edited = (await page.evaluate(`${api}.crowd()`)).find(x => x.id === first)
  ok(edited.name === 'Dolores the Great' && edited.persona === 'goth', 'edit a name and what kind of person they are')
  await page.click(`${W} .nf-crowd-row[data-crowd="${first}"] [data-act="crowd-remove"]`)
  await settle(page, 400)
  ok(!(await page.evaluate(`${api}.crowd()`)).some(x => x.id === first), 'remove someone')
  await page.selectOption(`${W} [data-field="crowd-kind"]`, 'bot')
  await settle(page, 400)
  const kinds = await page.locator(`${W} .nf-crowd-row [data-field="crowd-m-persona"]`).evaluateAll(els => els.map(e => e.value))
  ok(kinds.length > 0 && kinds.every(k => k === 'bot'), 'filter by kind')
  // ---- profile pictures: from Unsplash through a fake Scout helper, then from a folder of the GM's own
  const asked = []
  await page.route(/127\.0\.0\.1:30[0-9]{3}\/(health|crowdpics)/, async r => {
    const url = r.request().url()
    if (!/:30777\//.test(url)) return r.abort()
    if (url.endsWith('/health')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, dataRoot: 'x' }) })
    const body = JSON.parse(r.request().postData())
    asked.push(body)
    const pics = {}
    let n = 0
    for (const [q, count] of Object.entries(body.wants)) pics[q] = Array.from({ length: count }, () => ({ id: `u${n}`, url: `/tests/browser/pics/${'abcde'[n % 5]}.svg?u=${n++}`, credit: 'Ana Lens' }))
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, pics, limited: false }) })
  })
  await page.selectOption(`${W} [data-field="crowd-kind"]`, '')
  await page.selectOption(`${W} [data-field="crowd-share"]`, '0.25')
  ok(!(await page.locator(`${W} [data-act="crowd-pics"]`).count()), 'the SPC portraits folder is no longer offered')
  await page.click(`${W} [data-act="crowd-fetch"]`)
  await settle(page, 800)
  let pictured = (await page.evaluate(`${api}.crowd()`)).filter(x => x.img)
  ok(pictured.length > 90 && pictured.length < 135 && new Set(pictured.map(x => x.img)).size === pictured.length, `Fetch from Unsplash: about a quarter get a picture, none twice (${pictured.length})`)
  const queries = Object.keys(asked[0]?.wants ?? {})
  ok(queries.length >= 8 && queries.length <= 20 && queries.some(q => /dog|car|food|sunset/.test(q)), `one search per kind of picture, not just faces (${queries.length}: ${queries.slice(0, 5).join(', ')}…)`)
  ok(pictured.every(x => x.imgCredit === 'Ana Lens / Unsplash' && x.imgId), 'each keeps its photographer credit')
  ok(!pictured.some(x => x.img.includes('npc-images/SPCs')), 'nothing from the SPC folder')
  if (SHOTS) await page.locator(W).screenshot({ path: `${SHOTS}/crowd-tab.png` })
  // From a folder
  await page.evaluate(() => {
    const FP = foundry.applications.apps.FilePicker
    FP.browse = async (src, dir) => dir === 'crowd-faces'
      ? { files: Array.from({ length: 40 }, (_, i) => `crowd-faces/p${i}.jpg`), dirs: ['crowd-faces/more'] }
      : dir === 'crowd-faces/more' ? { files: Array.from({ length: 20 }, (_, i) => `crowd-faces/more/q${i}.webp`), dirs: [] } : { files: [], dirs: [] }
  })
  await page.fill(`${W} [data-field="crowd-dir"]`, 'crowd-faces')
  await page.dispatchEvent(`${W} [data-field="crowd-dir"]`, 'change')
  await page.selectOption(`${W} [data-field="crowd-share"]`, '0.5')
  await page.click(`${W} [data-act="crowd-folder"]`)
  await settle(page, 800)
  const fromFolder = (await page.evaluate(`${api}.crowd()`)).filter(x => x.img?.startsWith('crowd-faces/'))
  ok(fromFolder.length === 60 && new Set(fromFolder.map(x => x.img)).size === 60, `Use this folder: its 60 pictures (subfolders too) go to people without one (${fromFolder.length})`)
  ok(!fromFolder.some(x => x.persona === 'business'), 'small businesses keep their initials')
  ok((await page.evaluate(() => game.settings.get('vtm-chronicle-phone-feed', 'cityCrowd').facesDir)) === 'crowd-faces', 'the folder is remembered')
  ok((await page.locator(`${W} .nf-cm-status`).innerText()).includes('ran out'), 'says when the folder ran out')
  if (SHOTS) await page.locator(W).screenshot({ path: `${SHOTS}/crowd-tab.png` })
  const before = (await page.evaluate(`${api}.crowd()`))[0].handle
  await page.evaluate(() => { foundry.applications.api.DialogV2.confirm = async () => true })
  await page.click(`${W} [data-act="crowd-rebuild"]`)
  await settle(page, 500)
  const after = await page.evaluate(`${api}.crowd()`)
  ok(after.length === 450 && after[0].handle !== before && !after.some(x => x.img), 'New crowd replaces everyone (keeps the size)')
  f = await flags()
  const old = Object.values(f.posts).flatMap(p => Object.values(p.replies ?? {})).find(r => r.crowdId)
  ok(old && !after.some(x => x.id === old.crowdId), 'old comments keep their old author, not someone from the new crowd')

  // ---- the AI writes in their voices
  await page.evaluate(() => {
    window.ASKS = []
    game.modules.set('vtm-chronicle-forge', { id: 'vtm-chronicle-forge', active: true, api: { isConfigured: () => true, ask: async (prompt) => { ASKS.push(prompt); const n = Number(prompt.match(/Write (\d+) short comments/)?.[1] ?? 2); return { comments: Array.from({ length: n }, (_, i) => `ai line ${i}`) } } } })
  })
  const promptText = await page.evaluate(async () => {
    const { buildPrompt } = await import('/vtm-chronicle-phone-feed/scripts/prompts.js')
    return buildPrompt('fans', { author: 'X', followers: '1', kind: '', text: 'tacos', photo: '', count: 2, commenters: '1. @a (A): foodie\n2. @b (B): tourist' })
  })
  ok(promptText.includes('1. @a (A): foodie') && promptText.includes('one from each of these people'), 'the fan prompt names who is commenting')

  assert.deepEqual(errors, [], 'no page errors')
  console.log(`crowd smoke: ${passed} checks passed`)
} catch (err) {
  console.error(err)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
