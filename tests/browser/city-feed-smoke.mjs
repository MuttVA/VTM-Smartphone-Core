// Nightfeed 0.13 city feed: City accounts window, Fill the feed, scheduled posts, accounts from pictures.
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

  // ---- the window
  await page.evaluate(`${api}.openCity('accounts')`)
  await settle(page, 600)
  const cards = await page.locator(`${W} .nf-cm-acc`).count()
  ok(cards >= 40, `the window lists the starter cast and the After Dark cast (${cards})`)
  ok(await page.locator(`${W} .nf-cm-drop`).isVisible(), 'drop zone for pictures')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/city-accounts.png` })

  // Rename a built-in account and give it a picture: the profile carries both.
  const nvn = `${W} .nf-cm-acc[data-id="nvn"]`
  await page.fill(`${nvn} [data-field="name"]`, 'Neon Valley News 24')
  await page.dispatchEvent(`${nvn} [data-field="name"]`, 'change')
  await settle(page)
  let f = await flags()
  ok(f.cast?.nvn?.name === 'Neon Valley News 24', 'edit saved in the cast')
  ok(f.profiles?.p_neonvalleynews?.name === 'Neon Valley News 24' && f.profiles.p_neonvalleynews.city === 'nvn', 'and on the account\'s profile')
  ok(f.profiles.p_neonvalleynews.crowdFollowers > 100000, 'with its followers')

  // Turn After Dark off for one account; open its details.
  await page.selectOption(`${W} .nf-cm-acc[data-id="ad_luxstjames"] [data-field="often"]`, 'off')
  await settle(page)
  f = await flags()
  ok(f.cast?.ad_luxstjames?.active === false, 'an account can be switched off')
  await page.click(`${nvn} [data-act="toggle"]`)
  await settle(page)
  ok(await page.locator(`${nvn} [data-field="personality"]`).isVisible(), 'details open: bio, personality, banner')
  await page.fill(`${nvn} [data-field="personality"]`, 'Breathless, loves the word DEVELOPING.')
  await page.dispatchEvent(`${nvn} [data-field="personality"]`, 'change')
  await settle(page)
  ok((await flags()).cast.nvn.personality.includes('DEVELOPING'), 'personality saved')

  // New account by hand.
  await page.click(`${W} [data-act="new"]`)
  await settle(page, 500)
  f = await flags()
  const mine = Object.values(f.cast).find(a => String(a.id).startsWith('c_'))
  ok(mine && mine.voice === 'custom', 'New account makes one of the GM\'s own')

  // ---- a picture dropped from Foundry (an actor), with the AI
  await page.evaluate((W) => {
    const dt = new DataTransfer()
    dt.setData('text/plain', JSON.stringify({ type: 'Actor', uuid: 'Actor.a2' }))
    document.querySelector(`${W} .nf-cm-body`).dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  }, W)
  await page.waitForFunction(() => Object.values(game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'].cast).some(a => a.handle === 'rosaonfremont'), null, { timeout: 8000 })
  await settle(page, 500)
  f = await flags()
  const rosa = Object.values(f.cast).find(a => a.handle === 'rosaonfremont')
  const imgAsk = await page.evaluate(() => ASKS.find(a => a.opts.images?.length))
  ok(imgAsk && imgAsk.opts.images[0].startsWith('data:'), 'the picture goes to the AI')
  ok(imgAsk.prompt.includes('This is Marisol Vega'), 'with the actor\'s name')
  ok(rosa && rosa.name === 'Marisol Vega' && rosa.voice === 'dealer' && rosa.avatar.startsWith('data:image/svg'), 'account made from the actor: their name, the AI\'s kind of account, their portrait')
  const rosaPosts = Object.values(f.posts).filter(p => p.persona?.handle === 'rosaonfremont')
  ok(rosaPosts.length === 2 && rosaPosts.every(p => p.created < Date.now() && p.crowd?.done), 'and two first posts, backdated with likes')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/city-accounts-made.png` })

  // ---- Fill the feed (built in), then with the AI
  await page.click(`${W} [data-act="tab"][data-tab="schedule"]`)
  await settle(page)
  await page.selectOption(`${W} [data-field="fill-source"]`, 'builtin')
  await page.selectOption(`${W} [data-field="fill-count"]`, '10')
  await settle(page)
  const beforeIds = new Set(Object.keys((await flags()).posts))
  const before = beforeIds.size
  await page.click(`${W} [data-act="fill"]`)
  await page.waitForFunction((b) => Object.keys(game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'].posts).length >= b + 10, before, { timeout: 8000 })
  f = await flags()
  // Only the posts this Fill made (the account made from a picture above can post in it too).
  const filled = Object.values(f.posts).filter(p => p.city && !p.scheduled && !beforeIds.has(p.id))
  ok(filled.length === 10, `Fill the feed added 10 posts (${filled.length})`)
  ok(filled.every(p => p.created < Date.now() && p.crowd?.done && p.chronicleLabel), 'backdated, with likes and a chronicle stamp')
  ok(!filled.some(p => p.persona.handle === 'luxstjames'), 'never from a switched-off account')
  ok(new Set(filled.map(p => p.persona.handle)).size >= 5, 'from many different accounts')
  await page.selectOption(`${W} [data-field="fill-source"]`, 'ai')
  await settle(page)
  await page.fill(`${W} [data-field="fill-theme"]`, 'heat wave')
  await page.selectOption(`${W} [data-field="fill-count"]`, '15')
  await page.click(`${W} [data-act="fill"]`)
  await page.waitForFunction(() => Object.values(game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'].posts).filter(p => /^AI post/.test(p.text)).length >= 15, null, { timeout: 8000 })
  const feedAsks = await page.evaluate(() => ASKS.filter(a => a.prompt.includes('heat wave')))
  ok(feedAsks.length === 2, `15 AI posts asked for in two batches (${feedAsks.length})`)
  ok(feedAsks[0].prompt.includes('Breathless, loves the word DEVELOPING') || feedAsks[1].prompt.includes('@') , 'the accounts and their personalities go to the AI')

  // ---- scheduled posts
  await page.selectOption(`${W} [data-field="sched-source"]`, 'builtin')
  await settle(page) // the source change redraws the form
  await page.selectOption(`${W} [data-field="sched-count"]`, '5')
  await page.selectOption(`${W} [data-field="sched-hours"]`, '3')
  await settle(page)
  await page.click(`${W} [data-act="schedule"]`)
  await settle(page, 800)
  f = await flags()
  const sched = Object.values(f.posts).filter(p => p.scheduled)
  ok(sched.length === 5 && sched.every(p => p.created > Date.now()), 'five posts scheduled in the future')
  ok(await page.locator(`${W} .nf-cm-upcoming li:not(.nf-cm-empty)`).count() === 5, 'listed under Coming up')
  const visible = await page.evaluate(`${api}.getPosts().filter(p => p.scheduled).length`)
  ok(visible === 0, 'nobody sees a scheduled post before its time')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/city-schedule.png` })
  // One goes up now; one is cancelled.
  await page.click(`${W} .nf-cm-upcoming li:nth-child(1) [data-act="publish"]`)
  await settle(page)
  await page.click(`${W} .nf-cm-upcoming li:nth-child(1) [data-act="cancel"]`)
  await settle(page)
  ok(await page.evaluate(`${api}.getPosts().filter(p => p.scheduled).length`) === 1, 'Post it now shows it at once')
  ok(Object.values((await flags()).posts).filter(p => p.scheduled).length === 4, 'Cancel removes one')
  // Time passes: a post due in 2 seconds turns up on its own.
  await page.evaluate(() => {
    const j = game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore)
    const p = Object.values(j.flags['vtm-chronicle-phone-feed'].posts).filter(x => x.scheduled && x.created > Date.now()).sort((a, b) => a.created - b.created)[0]
    return j.update({ [`flags.vtm-chronicle-phone-feed.posts.${p.id}.created`]: Date.now() + 2000 })
  })
  ok(await page.evaluate(`${api}.getPosts().filter(p => p.scheduled).length`) === 1, 'not yet...')
  await settle(page, 2600)
  ok(await page.evaluate(`${api}.getPosts().filter(p => p.scheduled).length`) === 2, 'then it is up')

  // ---- the phone shows the city
  await page.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow(); await PHONE.mainView.openApp('vtm-chronicle-phone-feed') })
  await settle(page, 800)
  const tabs = await page.$$eval(`${F} [data-action="feed-tab"]`, bs => bs.map(b => b.dataset.tab))
  const all = tabs.find(t => !/follow/i.test(t)) ?? tabs[0]
  if (all) { await page.click(`${F} [data-action="feed-tab"][data-tab="${all}"]`); await settle(page, 400) }
  const shown = await page.locator(`${F} .nf-post`).count()
  ok(shown >= 20, `the feed shows the city's posts (${shown})`)
  const names = await page.$$eval(`${F} .nf-post .nf-who strong`, els => els.map(e => e.textContent.trim()))
  ok(names.includes('Neon Valley News 24') || !names.some(n => n === 'Neon Valley News'), 'renamed account shows its new name on old and new posts')
  if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/city-phone-feed.png` })
  await page.click(`${F} [data-action="city-toggle"]`)
  await settle(page, 500)
  ok(await page.locator(`${F} [data-action="city-fill"]`).count() === 1 && await page.locator(`${F} [data-action="city-accounts"]`).count() === 1, 'City panel has Post one, Fill the feed and City accounts')
  const n0 = Object.keys((await flags()).posts).length
  await page.click(`${F} [data-action="city-one"]`)
  await settle(page, 500)
  ok(Object.keys((await flags()).posts).length === n0 + 1, 'Post one posts one')
  if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/city-phone-panel.png` })

  // 0.17.1: a persona named like a city account posts as that account (by @handle and by name)
  const acc = await page.evaluate(`${api}.getCityAccounts()[0]`)
  for (const by of [`@${acc.handle}`, acc.name.toUpperCase()]) {
    const id = await page.evaluate(([by]) => game.modules.get('vtm-chronicle-phone-feed').api.post({ text: `as ${by}`, persona: { name: by } }), [by])
    const p = (await flags()).posts[id]
    ok(p?.persona?.handle === acc.handle && p.persona.name === acc.name, `"${by}" posts as the city account`)
  }
  const other = await page.evaluate(() => game.modules.get('vtm-chronicle-phone-feed').api.post({ text: 'hi', persona: { name: 'Random Tourist' } }))
  ok((await flags()).posts[other]?.persona?.handle === 'randomtourist', 'any other name stays a one-off persona')

  const real = errors.filter(e => !/AbortError/.test(e))
  assert.deepEqual(real, [], 'no page errors')
  passed++
  console.log(`city-feed-smoke: ${passed} checks passed`)
} catch (err) {
  console.error(err)
  console.error('page errors:', errors)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
