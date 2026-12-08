// Nightfeed 0.14: City accounts → From X. X links (through a fake Scene Scout helper, and X's embed answer
// without it) and screenshots (a fake Forge reads them) wait in a queue; post as is, rewrite, schedule, skip.
// Browser smoke test with Foundry stand-ins (phone-shell.html). Not a Foundry test; X itself is faked.
// Run from the repo root:  node tests/browser/x-queue-smoke.mjs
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
const W = '#nf-city-manager'
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
  page.on('pageerror', e => errors.push(e.message))
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  // X's embed answer (JSONP) for the no-helper case
  await page.route(/publish\.twitter\.com\/oembed/, r => {
    const u = new URL(r.request().url())
    const html = '<blockquote class="twitter-tweet"><p lang="en" dir="ltr">sunrise over the strip hits different after a night shift <a href="https://t.co/abc">pic.twitter.com/abc</a></p>&mdash; Dee (@deeworksnights) <a href="https://twitter.com/deeworksnights/status/222">December 7, 2026</a></blockquote>'
    r.fulfill({ contentType: 'text/javascript', body: `${u.searchParams.get('callback')}(${JSON.stringify({ html, author_name: 'Dee', author_url: 'https://twitter.com/deeworksnights' })})` })
  })
  let helperUp = true
  const xposts = []
  const profileCalls = []
  await page.route(/127\.0\.0\.1:30[0-9]{3}\/(health|xpost|xprofile|cache)/, async r => {
    if (!helperUp || !/:30777\//.test(r.request().url())) return r.abort()
    if (r.request().url().endsWith('/xprofile')) {
      const body = JSON.parse(r.request().postData())
      profileCalls.push(body)
      if (body.handle !== 'Vegas_Eats') return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: false, reason: 'X would not show the profile (403).' }) })
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, user: { name: 'Vegas Eats', handle: 'Vegas_Eats', bio: 'every 24hr bite in vegas', followers: 52000, following: 310, verified: true, avatarData: PNG, bannerData: PNG }, posts: [
        { id: '1865000000000000001', text: 'the taco post itself', created: '2026-12-07T09:00:00Z', likes: 12400, reposts: 40, photos: [] },
        { id: '1864000000000000001', text: 'best pho off the strip, fight me', created: '2026-12-05T20:00:00Z', likes: 800, reposts: 12, photos: [{ src: 'https://pbs.twimg.com/m2.jpg', data: PNG }] },
        { id: '1863000000000000001', text: 'buffet ranking thread coming', created: '2026-12-01T18:00:00Z', likes: 300, reposts: 2, photos: [] }
      ] }) })
    }
    if (/\/cache\/x-\d+\.mp4$/.test(r.request().url())) return r.fulfill({ contentType: 'video/mp4', body: Buffer.from('fake mp4 bytes') })
    if (r.request().url().endsWith('/health')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) })
    const body = JSON.parse(r.request().postData())
    xposts.push(body)
    if (/status\/1865000000000000777/.test(body.url)) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ name: 'Strip Cam', handle: 'stripcam', avatar: '', avatarData: '', verified: false, text: 'fountain show at 2am, nobody around', created: '', likes: 900, photos: [], photoCount: 0, video: true, clip: { cache: '/cache/x-1865000000000000777.mp4', secs: 75, aspect: 1.7778, gif: false }, quoted: null, url: body.url, via: 'helper' }) })
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ name: 'Vegas Eats', handle: 'Vegas_Eats', avatar: 'https://pbs.twimg.com/a.jpg', avatarData: PNG, verified: true, text: 'the 3am taco line on Fremont is longer than the club line. priorities', created: '2026-12-07T09:00:00Z', likes: 12400, replies: 30, photos: [{ src: 'https://pbs.twimg.com/m.jpg', data: PNG }], photoCount: 1, video: false, quoted: null, url: body.url, via: 'helper' }) })
  })
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?as=gm&apps=vtm-chronicle-phone-feed`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  await page.evaluate(async () => {
    window.ASKS = []
    window.UPLOADS = []
    PHONE.uploadImageFile = async file => { UPLOADS.push(file.name); return '/tests/browser/pics/street.png' }
    window.VIDEOS = []
    foundry.applications.apps.FilePicker.implementation = { createDirectory: async () => {}, upload: async (src, dir, file) => { VIDEOS.push(`${dir}/${file.name}`); return { path: `${dir}/${file.name}` } } }
    game.modules.set('vtm-chronicle-forge', {
      id: 'vtm-chronicle-forge',
      active: true,
      api: {
        isConfigured: () => true,
        ask: async (prompt, opts = {}) => {
          ASKS.push({ prompt, opts })
          if (opts.images?.length) return { name: 'Jess', handle: 'jessinvegas', verified: false, text: 'who let the pigeons into the casino', likes: '1200', photo: { x: 0, y: 30, w: 100, h: 50 }, avatar: { x: 0.02, y: 0.02, w: 0.1, h: 0.06 } }
          const handle = prompt.match(/@([a-z0-9]{3,20}) \(/)?.[1]
          return { handle, text: `rewritten by @${handle}`, location: 'Fremont East' }
        }
      }
    })
    await JournalEntry.create({ name: 'Nightfeed', flags: { 'vtm-chronicle-phone-feed': { isFeedStore: true, posts: {}, stories: {}, threads: {} } } })
  })
  const api = 'game.modules.get("vtm-chronicle-phone-feed").api'
  const queue = () => page.evaluate(() => Object.values(game.settings.get('vtm-chronicle-phone-feed', 'xQueue').items))
  const posts = () => page.evaluate(() => Object.values(game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'].posts))

  await page.evaluate(`${api}.openCity('accounts')`)
  await settle(page, 500)
  await page.click(`${W} [data-act="tab"][data-tab="x"]`)
  await settle(page, 600)
  ok(await page.locator(`${W} [data-field="x-links"]`).isVisible(), 'From X tab: link box')
  ok(await page.locator(`${W} [data-x-drop]`).isVisible(), 'and a drop zone for screenshots')
  ok(await page.locator(`${W} .nf-x-helper .fa-circle-check`).count() === 1, 'it sees Scene Scout\'s helper')

  // ---- links through the helper
  await page.fill(`${W} [data-field="x-links"]`, 'look https://x.com/Vegas_Eats/status/1865000000000000001 and twice https://twitter.com/Vegas_Eats/status/1865000000000000001?s=20')
  await page.click(`${W} [data-act="x-add"]`)
  await settle(page, 800)
  let q = await queue()
  ok(q.length === 1 && xposts.length === 1, 'one link read once (the same post pasted twice)')
  ok(/^[a-z0-9]+$/.test(xposts[0].token), 'the helper gets the embed token')
  ok(q[0].name === 'Vegas Eats' && q[0].photos.length === 1 && q[0].avatar && q[0].likes === 12400, 'name, photo, avatar and likes come along')
  ok(await page.evaluate(() => UPLOADS.length) === 2, 'photo and avatar are kept as copies in Foundry')
  ok(await page.locator(`${W} .nf-x-item`).count() === 1, 'the queue shows it')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/x-queue.png` })

  // post as is
  await page.fill(`${W} .nf-x-item .nf-x-draft`, 'the 3am taco line on Fremont is longer than the club line. edited')
  await page.click(`${W} .nf-x-item [data-act="x-post"]`)
  await settle(page, 700)
  let p = (await posts()).find(x => x.persona?.handle === 'vegaseats')
  ok(p && p.text.endsWith('edited') && p.images?.length === 1 && p.image, 'posted as is under the real author, with its photo and the edited words')
  ok((await queue()).length === 0, 'and it leaves the queue')
  let f = await page.evaluate(() => game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'])
  const prof = f.profiles.p_vegaseats
  ok(profileCalls.length === 1 && profileCalls[0].handle === 'Vegas_Eats', 'posting as the real author fetches their X profile')
  ok(prof.crowdFollowers === 52000 && prof.crowdFollowing === 310 && prof.bio === 'every 24hr bite in vegas' && prof.xHandle === 'Vegas_Eats' && prof.banner, 'real follower and following counts, bio and banner on their profile')
  const hist = Object.values(f.posts).filter(x => x.xHistory)
  ok(hist.length === 2 && hist.every(h => h.history && h.persona.handle === 'vegaseats') && hist.some(h => h.images.length === 1), 'their latest posts fill their page (the one just posted is not doubled)')
  ok(/real X profile came along/.test(await page.locator(`${W} .nf-cm-status`).textContent()), 'the window says so')
  await page.fill(`${W} [data-field="x-links"]`, 'https://x.com/Vegas_Eats/status/1865000000000000001')
  await page.click(`${W} [data-act="x-add"]`)
  await settle(page, 600)
  q = await queue()
  ok(q.length === 1 && q[0].note === 'posted-before' && /before/.test(await page.locator(`${W} .nf-x-note`).textContent()), 'a post brought in before can come again, with a note')
  await page.click(`${W} .nf-x-item [data-act="x-skip"]`)
  await settle(page, 400)
  await page.fill(`${W} [data-field="x-links"]`, 'https://x.com/stripcam/status/1865000000000000777 https://x.com/stripcam/status/1865000000000000777')
  await page.click(`${W} [data-act="x-add"]`)
  await settle(page, 800)
  ok((await queue()).length === 1 && /already/.test(await page.locator(`${W} .nf-cm-status`).textContent()) === false, 'the same link twice in one paste comes in once')
  await page.click(`${W} .nf-x-item [data-act="x-skip"]`)
  await settle(page, 400)

  // ---- a video post: the helper keeps the mp4, Nightfeed copies it into the world and posts it as a video
  await page.fill(`${W} [data-field="x-links"]`, 'https://x.com/stripcam/status/1865000000000000777')
  await page.click(`${W} [data-act="x-add"]`)
  await settle(page, 800)
  q = await queue()
  ok(q.length === 1 && /nightfeed-x\/x-1865000000000000777\.mp4$/.test(q[0].video?.path) && q[0].video.secs === 75 && !q[0].note, 'a video comes in as the video itself, copied into the world')
  ok(await page.locator(`${W} .nf-x-photo video`).count() === 1 && /1:15/.test(await page.locator(`${W} .nf-x-vid`).textContent()), 'the queue shows it with its length')
  await page.click(`${W} .nf-x-item [data-act="x-post"]`)
  await settle(page, 700)
  p = (await posts()).find(x => x.persona?.handle === 'stripcam')
  ok(p?.reel?.video?.endsWith('.mp4') && p.reel.aspect === 1.7778 && p.reel.secs === 75 && !p.images?.length, 'posted as a video in its own shape')
  ok(/didn't come along: X would not show the profile/.test(await page.locator(`${W} .nf-cm-status`).textContent()), 'when X won\'t show a profile, the window says why')
  // refresh every real author again
  await page.click(`${W} [data-act="x-profiles"]`)
  await settle(page, 900)
  ok(profileCalls.length === 4 && profileCalls.slice(2).map(c => c.handle).sort().join() === 'Vegas_Eats,stripcam', 'Refresh fetches every as-is author again')
  f = await page.evaluate(() => game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'])
  ok(Object.values(f.posts).filter(x => x.xHistory).length === 2, 'and replaces their old copies instead of adding more')

  // ---- without the helper: X's embed answer, words only
  helperUp = false
  await page.evaluate(() => { /* forget the found helper */ })
  await page.fill(`${W} [data-field="x-links"]`, 'https://x.com/deeworksnights/status/222333444555')
  await page.click(`${W} [data-act="x-add"]`)
  await settle(page, 1200)
  q = await queue()
  ok(q.length === 1 && q[0].handle === 'deeworksnights' && q[0].text.startsWith('sunrise over the strip') && !/pic\.twitter/.test(q[0].text), 'without the helper: words and author from X\'s embed')
  ok(q[0].note === 'photos-need-helper' && await page.locator(`${W} .nf-x-note`).count() === 1, 'and a note that the photo needs the helper')

  // rewrite into a chosen city account, then schedule
  const id = q[0].id
  await page.selectOption(`${W} [data-x="${id}"] [data-field="x-account"]`, 'nvn')
  await settle(page, 400)
  await page.click(`${W} [data-x="${id}"] [data-act="x-rewrite"]`)
  await settle(page, 800)
  q = await queue()
  ok(q[0].draft === 'rewritten by @neonvalleynews' && q[0].account === 'nvn' && q[0].location === 'Fremont East', 'the AI rewrites it in that account\'s voice')
  const ask = await page.evaluate(() => ASKS.at(-1).prompt)
  ok(/sunrise over the strip/.test(ask) && /@neonvalleynews/.test(ask) && !/@buffetbrandon/.test(ask), 'the prompt carries the original and only that account')
  ok(await page.locator(`${W} [data-x="${id}"] .nf-x-original`).count() === 1, 'the original stays visible above the rewrite')
  await page.selectOption(`${W} [data-field="x-hours"]`, '6')
  await page.click(`${W} [data-x="${id}"] [data-act="x-later"]`)
  await settle(page, 700)
  p = (await posts()).find(x => x.text === 'rewritten by @neonvalleynews')
  ok(p && p.scheduled && p.created > Date.now() && p.created < Date.now() + 6.1 * 3600e3 && p.city === 'nvn', 'scheduled within 6 hours as the city account')

  // ---- a screenshot: the AI reads it and the photo is cut out
  await page.evaluate(() => { window.__shotPath = 'tests/browser/pics/street.png' })
  await page.evaluate(() => document.querySelector('#nf-city-manager [data-x-drop]'))
  await page.evaluate(async () => {
    const blob = await (await fetch('tests/browser/pics/street.png')).blob()
    const dt = new DataTransfer()
    dt.items.add(new File([blob], 'shot.png', { type: 'image/png' }))
    document.querySelector('#nf-city-manager [data-x-drop]').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
  })
  await settle(page, 1500)
  q = await queue()
  const shot = q.find(i => i.kind === 'shot')
  ok(shot && shot.name === 'Jess' && shot.handle === 'jessinvegas' && shot.likes === 1200 && shot.text === 'who let the pigeons into the casino', 'a dropped screenshot is read by the AI')
  ok(shot.photos.length === 1 && shot.avatar, 'its photo and profile picture are cut out of it')
  ok(await page.evaluate(() => ASKS.some(a => a.opts.images?.[0]?.startsWith('data:image/'))), 'the AI saw the screenshot')
  await page.click(`${W} [data-x="${shot.id}"] [data-act="x-wholeshot"]`)
  await settle(page, 400)
  ok((await queue()).find(i => i.id === shot.id).photos[0] === shot.shot, 'or the whole screenshot can be the picture')
  await page.click(`${W} [data-x="${shot.id}"] [data-act="x-unphoto"]`)
  await settle(page, 400)
  ok((await queue()).find(i => i.id === shot.id).photos.length === 0, 'a picture can be left out')
  await page.click(`${W} [data-x="${shot.id}"] [data-act="x-skip"]`)
  await settle(page, 400)
  ok((await queue()).length === 0 && /Nothing waiting/.test(await page.locator(`${W} .nf-x-list`).textContent()), 'skip removes it')

  // ---- the post shows in the feed with its real picture
  await page.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow(); await PHONE.mainView.openApp('vtm-chronicle-phone-feed') })
  await settle(page, 800)
  if (await page.locator('#vtm-phone-frame [data-action="tab-home"]').count()) { await page.click('#vtm-phone-frame [data-action="tab-home"]'); await settle(page, 600) }
  ok(await page.locator('#vtm-phone-frame .nf-slide img').count() >= 1, 'the as-is post shows its photo in the feed')
  ok(!/best pho off the strip/.test(await page.locator('#vtm-phone-frame').textContent()), 'their older posts stay off the home feed')
  await page.evaluate(() => PHONE.mainView.openApp('vtm-chronicle-phone-feed', { profile: 'p_vegaseats' }))
  await settle(page, 700)
  const head = await page.locator('#vtm-phone-frame').textContent()
  ok(/52K/.test(head) && /310/.test(head) && /best pho off the strip/.test(head), 'their profile shows 52K followers, 310 following and their posts')
  if (SHOTS) await page.locator('#vtm-phone-frame').screenshot({ path: `${SHOTS}/x-profile.png` })
  await page.click('#vtm-phone-frame [data-action="tab-home"]')
  await settle(page, 600)
  ok(/aspect-ratio: 1\.7778/.test(await page.locator('#vtm-phone-frame .nf-reel--fit').first().getAttribute('style') ?? ''), 'the video plays in its own wide shape')

  // ---- the phone's picture viewer opens centred (Phone 0.35.2)
  await page.evaluate(() => PHONE.openImageViewer('/tests/browser/pics/street.png'))
  await page.waitForFunction(() => document.querySelector('.vtm-image-viewer-image')?.complete)
  const box = await page.locator('.vtm-image-viewer-image').boundingBox()
  const vp = page.viewportSize()
  ok(Math.abs(box.x + box.width / 2 - vp.width / 2) < 4 && Math.abs(box.y + box.height / 2 - vp.height / 2) < 4, `a tapped picture opens centred (${Math.round(box.x + box.width / 2)},${Math.round(box.y + box.height / 2)})`)
  await page.keyboard.press('Escape')

  const real = errors.filter(e => !/AbortError/.test(e))
  assert.deepEqual(real, [], 'no page errors')
  console.log(`x queue smoke: ${passed} checks passed`)
} catch (err) {
  console.error('page errors:', errors)
  throw err
} finally {
  await browser.close()
  server.close()
}
