// Nightfeed 0.16: the Twitter look (world setting look = twitter | photo). Timeline, post layout, profile, explore.
// Browser smoke test with Foundry stand-ins (phone-shell.html). Not a Foundry test.
// Run from the repo root:  node tests/browser/x-look-smoke.mjs   (SHOTS=dir for screenshots)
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
const LOOK = process.env.LOOK || ''

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?as=gm&apps=vtm-chronicle-phone-calendar,vtm-chronicle-phone-feed`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  await page.evaluate(async (look) => {
    if (look) await game.settings.set('vtm-chronicle-phone-feed', 'look', look)
    const now = Date.now()
    await JournalEntry.create({ name: 'Nightfeed', flags: { 'vtm-chronicle-phone-feed': { isFeedStore: true, posts: {
      x1: { id: 'x1', authorActorId: 'a2', text: 'Anyone else hear the sirens on Fremont? Third night in a row. #vegas', created: now - 5 * 60000, likes: {}, replies: {}, crowd: { likes: 812, reposts: 40, done: true } },
      x2: { id: 'x2', authorUserId: 'G1', persona: { name: 'Club Velvet', handle: 'clubvelvet', avatar: '' }, text: 'Doors at 11. Dress code is black. 🖤', images: ['/tests/browser/pics/street.png'], image: '/tests/browser/pics/street.png', created: now - 40 * 60000, likes: {}, replies: {}, crowd: { likes: 2300, reposts: 120, done: true } },
      x4: { id: 'x4', authorUserId: 'G1', persona: { name: 'Roxy Vane', handle: 'roxyvane', avatar: '' }, text: 'Three looks from last night. Pick one.', images: ['/tests/browser/pics/street.png', '/tests/browser/pics/street.png', '/tests/browser/pics/street.png'], image: '/tests/browser/pics/street.png', created: now - 90 * 60000, likes: {}, replies: { r1: { id: 'r1', authorUserId: 'G1', persona: { name: 'Kenji', handle: 'kenji702' }, text: 'the second one, no question', created: now - 80 * 60000 }, r2: { id: 'r2', crowd: true, persona: { name: 'marisolvega', handle: 'marisolvega', avatar: '' }, text: 'the first one babe', created: now - 70 * 60000 } }, crowd: { likes: 512, reposts: 12, done: true } },
      x3: { id: 'x3', authorUserId: 'G1', persona: { name: 'Neon Valley News', handle: 'neonvalleynews', avatar: '' }, kind: 'news', text: 'BREAKING: Power out across parts of Paradise after a transformer fire near Tropicana.', created: now - 2 * 3600000, likes: {}, replies: {}, crowd: { likes: 15400, reposts: 2200, done: true } }
    }, stories: {}, threads: {} } } })
    await game.modules.get('vtm-chronicle-phone-feed').api.fillFeed({ count: 6, hours: 3, source: 'builtin' })
    await PHONE.open(); await PHONE.mainView.unlockAndShow()
    await PHONE.mainView.openApp('vtm-chronicle-phone-feed')
  }, LOOK)
  await settle(page, 900)
  if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/look-home${LOOK ? '-' + LOOK : ''}.png` })
  const isX = await page.locator(`${F} .vtm-feed.nf`).evaluate(el => el.classList.contains('nf--x'))
  ok(LOOK === 'photo' ? !isX : isX, `look class (${LOOK || 'default'}: ${isX})`)
  if (LOOK !== 'photo') {
    ok(await page.locator(`${F} .nf-brand--x .fa-twitter`).count() === 1, 'the bird in the top bar')
    ok(!(await page.locator(`${F} .nf-rail`).isVisible()), 'no stories row')
    ok(await page.locator(`${F} .nf-tabbar .fa-bell`).count() === 1, 'a bell for notifications')
    const bg = await page.locator(`${F} .vtm-feed.nf`).evaluate(el => getComputedStyle(el).backgroundColor)
    ok(bg === 'rgb(0, 0, 0)', `black background (${bg})`)
    const label = await page.evaluate(() => game.i18n.localize('vtm-chronicle-phone-feed.AppLabelX'))
    ok(label === 'Twitter', 'called Twitter on the phone')
    // 0.16.1: Twitter's words, bottom bar and timeline row
    ok(await page.evaluate(() => game.i18n.localize('vtm-chronicle-phone-feed.Composer.Post')) === 'Tweet', 'the post button says Tweet')
    ok(await page.evaluate(() => game.i18n.localize('vtm-chronicle-phone-feed.Composer.Reply')) === 'Reply', 'untouched words stay')
    ok(await page.locator(`${F} .nf-tabbar .fa-envelope`).count() === 1, 'Messages in the bottom bar')
    ok(await page.locator(`${F} .nf-tabbar .nf-fab`).isVisible(), 'floating compose button')
    ok(await page.locator(`${F} .nf-top .nf-avatar--me`).count() === 1, 'your picture top-left')
    const timeShown = await page.locator(`${F} .nf-post .nf-who time`).first().evaluate(el => { const r = el.getBoundingClientRect(); const box = el.closest('.nf-who').getBoundingClientRect(); return r.width > 4 && r.right <= box.right + 1 })
    ok(timeShown, 'the time shows on every tweet row')
    // 0.16.2: the game tools hide behind a small button in the Twitter look
    ok(await page.locator(`${F} .nf-status-strip`).count() === 0, 'Heat strip tucked away')
    await page.click(`${F} .nf-top [data-action="game-toggle"]`)
    await settle(page, 400)
    ok(await page.locator(`${F} .nf-status-strip`).count() === 1, 'the button shows the Heat strip')
    await page.click(`${F} .nf-top [data-action="game-toggle"]`)
    await settle(page, 400)
  } else {
    ok(await page.locator(`${F} .nf-wordmark`).count() === 1, 'photo look keeps the Nightfeed wordmark')
  }
  // 0.16.1: in a popped-out phone the top bar stays put while scrolling (it used to scroll away and leave the tabs floating)
  if (LOOK !== 'photo') {
    await page.evaluate(async () => { await PHONE.popOut(); const v = PHONE._secondaryFrames.get('popout').view; await v.unlockAndShow?.(); await v.openApp('vtm-chronicle-phone-feed') })
    await settle(page, 900)
    const S = '.vtm-phone-frame-secondary'
    await page.locator(`${S} .vtm-phone-screen`).evaluate(el => { el.scrollTop = 600 })
    await settle(page, 300)
    const gap = await page.evaluate((S) => { const t = document.querySelector(`${S} .nf-top`).getBoundingClientRect(); const g = document.querySelector(`${S} .nf-segment--sticky`).getBoundingClientRect(); const sc = document.querySelector(`${S} .vtm-phone-screen`).getBoundingClientRect(); return { top: Math.round(t.top - sc.top), gap: Math.round(g.top - t.bottom) } }, S)
    ok(gap.top === 0 && gap.gap === 0, `pop-out: top bar pinned and tabs right under it (${JSON.stringify(gap)})`)
    if (SHOTS) await page.locator(S).screenshot({ path: `${SHOTS}/look-popout-scrolled.png` })
    await page.evaluate(() => PHONE._secondaryFrames.get('popout').frameEl.remove())
  }
  if (LOOK !== 'photo') {
    // 0.16.3: pictures in a grid, the retweet menu, the tweet page, Cancel/ring compose, tabs
    ok(await page.locator(`${F} .nf-post[data-id="x4"] .nf-grid4--3`).count() === 1, '3 pictures sit in a grid')
    await page.click(`${F} .nf-post[data-id="x1"] [data-action="rt-menu"]`)
    await settle(page, 300)
    ok(await page.locator(`${F} .nf-rt-menu`).isVisible(), 'retweet menu opens')
    if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/look-rtmenu.png` })
    await page.click(`${F} .nf-rt-menu [data-action="retweet"]`)
    await settle(page, 500)
    const rts = await page.evaluate(() => Object.values(game.journal.find(j => j.flags?.['vtm-chronicle-phone-feed']?.isFeedStore)?.flags['vtm-chronicle-phone-feed'].posts ?? {}).filter(p => p.repostOf === 'x1' && !p.deleted && !p.text).length)
    ok(rts === 1, `Retweet makes a plain retweet (${rts})`)
    ok(await page.locator(`${F} .nf-post[data-id="x1"] .nf-action--repost.is-retweeted`).count() === 1, 'the button turns green')
    await page.click(`${F} .nf-post[data-id="x4"] [data-action="toggle-replies"]`)
    await settle(page, 500)
    ok(await page.locator(`${F} .vtm-feed[data-view="tweet"] .nf-post--focus`).count() === 1, 'reply opens the tweet page')
    ok(await page.locator(`${F} .nf-post--focus .nf-focus-time`).count() === 1, 'the tweet page shows its full time and views')
    ok(await page.locator(`${F} .nf-post--focus .nf-reply`).count() === 2, 'its replies are listed under it')
    // 0.20.3: a reply under a character's handle is that character: their picture, and it opens their profile
    ok(await page.locator(`${F} .nf-post--focus .nf-reply [data-action="profile"][data-key="a2"] img`).count() === 1, 'a reply as @marisolvega shows Marisol\'s own account and picture')
    if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/look-tweet.png` })
    await page.click(`${F} [data-action="back"]`)
    await settle(page, 400)
    await page.click(`${F} .nf-fab`)
    await settle(page, 400)
    ok(await page.locator(`${F} .nf-x-cancel`).count() === 1 && await page.locator(`${F} .nf-x-scope`).count() === 1, 'compose: Cancel and Everyone can reply')
    await page.fill(`${F} [data-field="draft"]`, 'x'.repeat(265))
    await settle(page, 200)
    const ring = await page.locator(`${F} .nf-counter`).evaluate(el => ({ low: el.classList.contains('is-low'), text: el.textContent }))
    ok(ring.low && ring.text === '15', `the ring counts down from 280 (${JSON.stringify(ring)})`)
    if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/look-compose.png` })
    await page.click(`${F} .nf-x-cancel`)
    await settle(page, 400)
    await page.click(`${F} [data-action="tab-activity"]`)
    await settle(page, 400)
    // The GM here has no account of their own, so render the Activity tabs check through a player-like identity only when present.
    const hasKey = await page.evaluate(() => !!document.querySelector('#vtm-phone-frame .nf-activity'))
    ok(!hasKey || await page.locator(`${F} .nf-x-tabs [data-tab="mentions"]`).count() === 1, 'notifications have All / Mentions')
    if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/look-activity.png` })
    await page.click(`${F} [data-action="tab-home"]`)
    await settle(page, 400)
  }
  // a post with replies open
  if (LOOK === 'photo') await page.click(`${F} [data-action="toggle-replies"]`)
  await settle(page, 500)
  if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/look-replies${LOOK ? '-' + LOOK : ''}.png` })
  await page.evaluate(() => PHONE.mainView.openApp('vtm-chronicle-phone-feed', { profile: 'p_clubvelvet' }))
  await settle(page, 800)
  if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/look-profile${LOOK ? '-' + LOOK : ''}.png` })
  if (LOOK !== 'photo') {
    ok(await page.locator(`${F} .nf-fame`).count() === 0, 'fame bar tucked away on profiles')
    await page.click(`${F} .nf-profile-actions [data-action="game-toggle"]`)
    await settle(page, 400)
    ok(await page.locator(`${F} .nf-fame`).count() === 1, 'the profile button shows the fame bar')
    if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/look-profile-game.png` })
  }
  await page.click(`${F} [data-action="tab-explore"]`).catch(() => {})
  await settle(page, 600)
  if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/look-explore${LOOK ? '-' + LOOK : ''}.png` })
  if (LOOK !== 'photo') {
    ok(await page.locator(`${F} .nf-x-tabs [data-tab="news"]`).count() === 1, 'Explore has For you / Trending / News tabs')
    await page.click(`${F} .nf-x-tabs [data-tab="news"]`)
    await settle(page, 400)
    ok(await page.locator(`${F} .nf-post[data-id="x3"]`).count() === 1, 'the News tab shows the news')
  }
  // 0.20.0: nobody follows zero people
  if (LOOK !== 'photo') {
    await page.evaluate(() => PHONE.mainView.openApp('vtm-chronicle-phone-feed', { profile: 'p_clubvelvet' }))
    await settle(page, 600)
    const followingText = await page.locator(`${F} [data-action="people"][data-kind="following"] strong`).innerText()
    ok(followingText !== '0' && followingText.length > 0, `the profile follows people (${followingText})`)
    await page.click(`${F} [data-action="people"][data-kind="following"]`)
    await settle(page, 600)
    const cityRows = await page.locator(`${F} .nf-account [data-action="profile"][data-key^="p_"]`).count()
    const crowdRows = await page.locator(`${F} .nf-account--crowd`).count()
    ok(cityRows > 0, `Following lists city accounts (${cityRows})`)
    ok(crowdRows > 0, `Following lists people from the crowd (${crowdRows})`)
    if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/look-following.png` })
    await page.locator(`${F} .nf-account--crowd [data-action="crowd"]`).first().click()
    await settle(page, 500)
    ok(await page.locator(`${F} .nf-person`).count() === 1, 'a followed crowd face opens their page')
  }
  assert.deepEqual(errors, [], 'no page errors')
  console.log(`x look smoke: ${passed} checks passed`)
} catch (err) {
  console.error(err)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
