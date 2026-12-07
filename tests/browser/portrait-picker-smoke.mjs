// Core 0.8.0 SPC portrait picker: the phone's picture sheet, Nightfeed's City accounts, and windows like
// Mind's Theater / the Forge (Core's api directly). Browser smoke test with Foundry stand-ins, not Foundry.
// Run: node tests/browser/portrait-picker-smoke.mjs   (SPCS=<a folder of portraits> to use real pictures)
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

// The SPC portraits folder: SPCS=<dir>, or a made-up one (street.png copies, two subfolders).
let SPCS = process.env.SPCS || ''
if (!SPCS) {
  SPCS = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'spcs-'))
  const png = fs.readFileSync(path.join(ROOT, 'tests/browser/pics/street.png'))
  for (let i = 0; i < 14; i++) fs.writeFileSync(path.join(SPCS, `${(i * 7919).toString(16).padStart(4, '0')}a1b2c3d4e5f6a7b8c9d0e1f2.png`), png)
  for (const d of ['The Court', 'Hunters']) { fs.mkdirSync(path.join(SPCS, d)); for (const n of ['Dolly', 'Gideon']) fs.writeFileSync(path.join(SPCS, d, `${n}.png`), png) }
}
const SPC_URL = '/tokenizer/npc-images/SPCs'
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (rel === '/__browse') {
    const dir = decodeURIComponent(new URL(req.url, 'http://x').searchParams.get('dir'))
    const abs = path.join(SPCS, dir.slice(SPC_URL.length))
    if (!dir.startsWith(SPC_URL.slice(1)) || !fs.existsSync(abs)) { res.writeHead(404); return res.end() }
    const ents = fs.readdirSync(abs, { withFileTypes: true })
    const enc = n => `${dir}/${n}`.split('/').map(encodeURIComponent).join('/')
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ files: ents.filter(e => e.isFile()).map(e => enc(e.name)), dirs: ents.filter(e => e.isDirectory()).map(e => `${dir}/${e.name}`) }))
  }
  if (rel.includes(SPC_URL + '/')) rel = rel.slice(rel.indexOf(SPC_URL))
  if (rel.startsWith(SPC_URL + '/')) {
    const abs = path.join(SPCS, rel.slice(SPC_URL.length))
    if (!fs.existsSync(abs)) { res.writeHead(404); return res.end() }
    const st = fs.statSync(abs)
    res.writeHead(200, { 'Content-Type': types[path.extname(abs).toLowerCase()] ?? 'image/jpeg', 'Content-Length': st.size, 'Last-Modified': st.mtime.toUTCString() })
    if (req.method === 'HEAD') return res.end()
    return fs.createReadStream(abs).pipe(res)
  }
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
    foundry.applications.apps.FilePicker.browse = async (src, dir) => {
      BROWSED.push(dir)
      const r = await fetch('/__browse?dir=' + encodeURIComponent(dir))
      if (!r.ok) throw new Error('no such folder')
      return r.json()
    }
    foundry.applications.apps.FilePicker.createDirectory = async () => ({})
    foundry.applications.apps.FilePicker.upload = async (src, dir, file) => ({ path: `${dir}/${file.name}` })
    window.FilePicker = foundry.applications.apps.FilePicker
    await PHONE.open(); await PHONE.mainView.unlockAndShow()
  })
  await settle(page, 600)
  const K = '.vtmc-pk'
  const files = (await page.evaluate(async () => {
    const all = []
    const walk = async d => { const r = await FilePicker.browse('data', d); all.push(...r.files); for (const s of r.dirs) await walk(s) }
    await walk('tokenizer/npc-images/SPCs'); return all
  })).filter(f => /\.(png|jpe?g|webp|gif|avif)$/i.test(f))
  // One face is an actor's portrait.
  const worn = files[2]
  await page.evaluate(src => { const a = game.actors.get('a2'); a.img = src }, worn)

  // ---- 1. the phone's picture sheet
  await page.evaluate(() => { window.PICKED = 'pending'; PHONE.pickImage({ title: 'Contact photo' }).then(p => { PICKED = p }) })
  await settle(page, 400)
  ok(await page.locator('.vtm-picker [data-act="spc"]').isVisible(), 'the picture sheet has SPC portraits for the GM')
  await page.click('.vtm-picker [data-act="spc"]')
  await page.waitForSelector(`${K} .vtmc-pk-tile`, { timeout: 8000 })
  await settle(page, 800)
  ok(await page.locator(`${K} .vtmc-pk-tile`).count() === files.length, `every face in every folder (${files.length})`)
  const box = await page.evaluate(K => { const r = document.querySelector(K).getBoundingClientRect(); const t = document.querySelector(`${K} .vtmc-pk-tile`).getBoundingClientRect(); return { w: r.width, h: r.height, tw: t.width, th: t.height } }, K)
  ok(box.w >= 540 && box.h >= 600, `a big picker, not a strip (${Math.round(box.w)}x${Math.round(box.h)})`)
  ok(box.tw >= 140 && box.th > box.tw, `big portrait-shaped thumbnails (${Math.round(box.tw)}x${Math.round(box.th)})`)
  const chips = await page.locator(`${K} .vtmc-pk-chip`).allInnerTexts()
  ok(chips.length >= 3 && chips[0].startsWith('All folders'), `folder chips with counts (${chips.map(c => c.replace(/\s+/g, ' ')).join(' | ')})`)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/picker-phone.png` })

  // size slider
  await page.locator(`${K} [data-k="size"]`).evaluate(e => { e.value = '240'; e.dispatchEvent(new Event('input', { bubbles: true })) })
  await settle(page, 200)
  const bigger = await page.locator(`${K} .vtmc-pk-tile`).first().evaluate(e => e.getBoundingClientRect().width)
  ok(bigger >= 220, `the size slider makes thumbnails bigger (${Math.round(bigger)})`)
  await page.locator(`${K} [data-k="size"]`).evaluate(e => { e.value = '150'; e.dispatchEvent(new Event('input', { bubbles: true })) })

  // hover previews, click selects
  await page.locator(`${K} .vtmc-pk-tile`).nth(3).hover()
  await settle(page, 300)
  ok(await page.locator(`${K} .vtmc-pk-pv-img img`).isVisible(), 'hovering shows a large preview')
  await page.locator(`${K} .vtmc-pk-tile`).nth(3).click()
  await settle(page, 400)
  const pv = await page.locator(`${K} .vtmc-pk-pv-img img`).evaluate(e => e.getBoundingClientRect().height)
  ok(pv > 200, `the preview is large (${Math.round(pv)}px tall)`)
  ok(/×/.test(await page.locator(`${K} .vtmc-pk-pv-facts`).innerText()), 'with size and shape')
  ok(await page.evaluate(() => PICKED) === 'pending', 'a click only selects')

  // filters
  await page.selectOption(`${K} [data-k="show"]`, 'used')
  await settle(page, 200)
  ok(await page.locator(`${K} .vtmc-pk-tile`).count() === 1, 'In use only: the actor\'s face')
  ok(/Marisol/.test(await page.locator(`${K} .vtmc-pk-tile`).first().getAttribute('title')), 'which says who wears it')
  await page.selectOption(`${K} [data-k="show"]`, 'unused')
  await settle(page, 200)
  ok(await page.locator(`${K} .vtmc-pk-tile`).count() === files.length - 1, 'Unused only')
  await page.selectOption(`${K} [data-k="show"]`, 'all')
  await page.fill(`${K} [data-k="q"]`, 'marisol')
  await settle(page, 300)
  ok(await page.locator(`${K} .vtmc-pk-tile`).count() === 1, 'search finds a face by who wears it')
  await page.fill(`${K} [data-k="q"]`, '')
  await settle(page, 300)
  const sub = (await page.locator(`${K} .vtmc-pk-chip`).nth(2).getAttribute('data-folder'))
  await page.locator(`${K} .vtmc-pk-chip`).nth(2).click()
  await settle(page, 200)
  const inSub = files.filter(f => decodeURIComponent(f).includes(`/SPCs/${sub}/`)).length
  ok(await page.locator(`${K} .vtmc-pk-tile`).count() === inSub, `a folder chip shows that folder (${sub}: ${inSub})`)
  await page.locator(`${K} .vtmc-pk-chip`).first().click()

  // sorting: dates arrive from the files; newest first
  await page.selectOption(`${K} [data-k="sort"]`, 'new')
  await settle(page, 1500)
  const order = await page.locator(`${K} .vtmc-pk-tile`).evaluateAll(ts => ts.map(t => t.dataset.path))
  const times = await page.evaluate(async list => Promise.all(list.map(async p => Date.parse((await fetch(p, { method: 'HEAD' })).headers.get('last-modified')))), order)
  ok(times.every((t, i) => i === 0 || times[i - 1] >= t), 'Newest added sorts by the file dates')
  await page.selectOption(`${K} [data-k="sort"]`, 'unused')
  await settle(page, 300)
  ok((await page.locator(`${K} .vtmc-pk-tile`).last().getAttribute('data-path')) === worn, 'Unused first puts the worn face last')

  // whole-picture thumbnails
  await page.click(`${K} [data-fit="whole"]`)
  ok(await page.locator(K).evaluate(e => e.classList.contains('is-whole')), 'whole-picture thumbnails')
  await page.click(`${K} [data-fit="crop"]`)

  // keyboard: arrows move, Enter takes it
  await page.locator(`${K} .vtmc-pk-tile`).first().click()
  await page.keyboard.press('ArrowRight')
  const second = await page.locator(`${K} .vtmc-pk-tile`).nth(1).getAttribute('data-path')
  await page.keyboard.press('Enter')
  await settle(page, 400)
  ok(await page.evaluate(() => PICKED) === second, 'arrow keys and Enter pick')
  ok(!(await page.locator(K).count()) && !(await page.locator('.vtm-picker').count()), 'picker and sheet close')

  // ---- 2. floating sheet + crop, double-click
  await page.evaluate(() => { window.PICKED = 'pending'; PHONE.pickImage({ view: {}, title: 'Profile picture', crop: { aspectRatio: 1, shape: 'circle' } }).then(p => { PICKED = p }) })
  await settle(page, 300)
  await page.click('.vtm-picker [data-act="spc"]')
  await page.waitForSelector(`${K} .vtmc-pk-tile`)
  await settle(page, 300)
  ok(await page.locator(K).evaluate(e => Number(getComputedStyle(e).zIndex) > Number(getComputedStyle(document.querySelector('.vtm-picker')).zIndex || 0)), 'above the floating sheet')
  await page.locator(`${K} .vtmc-pk-tile`).nth(4).dblclick()
  await settle(page, 500)
  ok(await page.locator('.vtm-cropper-overlay').isVisible(), 'double-click takes it; the crop follows')
  await page.click('.vtm-cropper-overlay [data-action="cropper-save"]')
  await settle(page, 500)

  // ---- 3. Escape closes only the picker
  await page.evaluate(() => { window.PICKED = 'pending'; PHONE.pickImage({ title: 'Banner' }).then(p => { PICKED = p }) })
  await settle(page, 300)
  await page.click('.vtm-picker [data-act="spc"]')
  await page.waitForSelector(`${K} .vtmc-pk-tile`)
  await page.keyboard.press('Escape')
  await settle(page, 300)
  ok(!(await page.locator(K).count()) && (await page.locator('.vtm-picker').count()) === 1, 'Escape closes the picker, the sheet stays')
  await page.click('.vtm-picker [data-act="cancel"]')

  // ---- 4. a wide window with no room beside it (Mind's Theater / the Forge): opens in the middle; multi
  await page.evaluate(() => { const w = document.createElement('div'); w.id = 'fake-win'; w.className = 'application'; w.style.cssText = 'position:fixed;left:200px;top:40px;width:820px;height:640px;z-index:120;background:#222'; document.body.appendChild(w) })
  const multi = page.evaluate(() => game.modules.get('vtm-chronicle-core').api.portraits.pick({ anchor: document.querySelector('#fake-win'), multi: true, title: 'Add looks' }))
  await page.waitForSelector(`${K} .vtmc-pk-tile`)
  await settle(page, 300)
  ok(await page.locator(K).getAttribute('data-side') === 'over', 'no room beside the window: it opens in the middle')
  await page.locator(`${K} .vtmc-pk-tile`).nth(0).click()
  await page.locator(`${K} .vtmc-pk-tile`).nth(5).click()
  await settle(page, 200)
  ok(await page.locator(`${K} .vtmc-pk-n`).count() === 2, 'multi: numbered picks')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/picker-multi.png` })
  await page.click(`${K} .vtmc-pk-foot [data-act="use"]`)
  const got = await multi
  ok(Array.isArray(got) && got.length === 2, 'multi: returns the picks')
  await page.evaluate(() => document.querySelector('#fake-win').remove())

  // ---- 5. a narrow window with room: docks beside it
  await page.evaluate(() => { const w = document.createElement('div'); w.id = 'fake-win'; w.className = 'application'; w.style.cssText = 'position:fixed;left:20px;top:40px;width:420px;height:640px;z-index:120;background:#222'; document.body.appendChild(w) })
  page.evaluate(() => game.modules.get('vtm-chronicle-core').api.portraits.pick({ anchor: document.querySelector('#fake-win'), title: 'Portrait' }))
  await page.waitForSelector(`${K} .vtmc-pk-tile`)
  await settle(page, 300)
  const d = await page.evaluate(K => [document.querySelector('#fake-win').getBoundingClientRect().right, document.querySelector(K).getBoundingClientRect().left, document.querySelector(K).dataset.side], K)
  ok(d[2] === 'right' && Math.abs(d[1] - d[0] - 6) <= 2, `docks beside the window (${d.join(', ')})`)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/picker-docked.png` })
  await page.evaluate(() => document.querySelector('#fake-win').remove())
  await settle(page, 200)
  ok(!(await page.locator(K).count()), 'closes when its window closes')

  // ---- 6. Nightfeed City accounts: the same picker, picks become accounts; city accounts' faces count as in use
  const W = '#nf-city-manager'
  await page.evaluate(`${api}.openCity('accounts')`)
  await settle(page, 600)
  await page.evaluate(W => { document.querySelector(W).style.left = '20px' }, W)
  const before = Object.keys((await flags()).cast ?? {}).length
  await page.click(`${W} [data-act="browse"]`)
  await page.waitForSelector(`${K} .vtmc-pk-tile`)
  await settle(page, 300)
  ok(await page.locator(`${W} [data-act="browse"]`).evaluate(b => b.classList.contains('is-active')), 'City accounts: the button shows it is open')
  await page.locator(`${K} .vtmc-pk-tile[data-path="${worn}"]`).click()
  await page.locator(`${K} .vtmc-pk-tile:not(.is-used)`).nth(3).click()
  const second2 = await page.locator(`${K} .vtmc-pk-tile.is-picked`).nth(1).getAttribute('data-path')
  ok(/Make accounts/.test(await page.locator(`${K} .vtmc-pk-foot [data-act="use"]`).innerText()), 'with a Make accounts button')
  await page.click(`${K} .vtmc-pk-foot [data-act="use"]`)
  await page.waitForFunction(n => Object.keys(game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'].cast ?? {}).length >= n + 2, before, { timeout: 8000 })
  await settle(page, 600)
  const cast = Object.values((await flags()).cast)
  ok(cast.find(a => a.source === worn)?.name === 'Marisol Vega', 'the actor\'s face brings the actor\'s name')
  ok(cast.find(a => a.source === second2)?.avatar === second2, 'the other gets the picture as its profile photo')
  await page.click(`${W} [data-act="browse"]`)
  await page.waitForSelector(`${K} .vtmc-pk-tile`)
  await settle(page, 300)
  ok(/@/.test(await page.locator(`${K} .vtmc-pk-tile[data-path="${second2}"]`).getAttribute('title') ?? ''), 'a city account\'s face shows as in use')
  // drag a face onto an account's picture
  await page.evaluate(([K, W]) => {
    const tile = document.querySelectorAll(`${K} .vtmc-pk-tile`)[6]
    const dt = new DataTransfer()
    tile.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }))
    document.querySelector(`${W} .nf-cm-acc[data-id="scanner"] [data-act="avatar"]`).dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  }, [K, W])
  await settle(page, 600)
  ok(await page.locator('.vtm-cropper-overlay').isVisible(), 'dragging a face onto an account\'s picture opens the crop')
  await page.click('.vtm-cropper-overlay [data-action="cropper-save"]')
  await settle(page, 500)
  ok(!!(await flags()).cast?.scanner?.avatar, 'and sets it')
  await page.locator(`${W} [data-act="browse"]`).dispatchEvent('click')
  await settle(page, 300)
  ok(!(await page.locator(K).count()), 'the button closes it again')

  await page.evaluate(W => document.querySelector(W)?.remove(), W)

  // ---- 7. players don't get it
  await page.evaluate(() => { game.user = game.users.find(u => !u.isGM) ?? game.user; game.user.can = () => false })
  await page.evaluate(() => { PHONE.pickImage({ title: 'x' }) })
  await settle(page, 300)
  ok(!(await page.locator('.vtm-picker [data-act="spc"]').count()), 'players see the usual sheet')
  await page.click('.vtm-picker [data-act="cancel"]')

  const real = errors.filter(e => !/AbortError/.test(e))
  assert.deepEqual(real, [], 'no page errors')
  console.log(`portrait picker smoke: ${passed} checks passed`)
} catch (err) {
  console.error('page errors:', errors)
  throw err
} finally {
  await browser.close()
  server.close()
}
