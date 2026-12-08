// Nightfeed 0.12 sideways layout on the Phone 0.32 wide mode: browser smoke test with Foundry stand-ins
// (phone-shell.html). Not a Foundry test. Run from the repo root:
//   node tests/browser/feed-wide-smoke.mjs          (SHOTS=<dir> saves screenshots)
// Same needs as phone-wide-smoke.mjs (Playwright + handlebars).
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

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (rel === '/__handlebars.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return fs.createReadStream(HB).pipe(res) }
  let base = ROOT
  if (rel.startsWith('/__fa/')) { if (!FA) { res.writeHead(404); return res.end() } base = FA; rel = rel.slice(5) }
  rel = rel.replace(/^\/modules\//, '/')
  const p = path.join(base, rel)
  if (!p.startsWith(base) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] ?? 'application/octet-stream' })
  fs.createReadStream(p).pipe(res)
}).listen(0)
const PORT = server.address().port

const browser = await chromium.launch()
const errors = []
let passed = 0
const ok = (cond, msg) => { assert.ok(cond, msg); passed++ }
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); passed++ }
const settle = (page, ms = 500) => page.waitForTimeout(ms)
const shot = async (page, name) => { if (SHOTS) await page.locator('#vtm-phone-frame:not(.hidden)').last().screenshot({ path: `${SHOTS}/${name}.png` }) }



const post = (id, actor, text, img, mins) => ({ id, authorUserId: 'U1', authorActorId: actor, authorName: null, persona: null, text, image: img, images: img ? [img] : [], poll: null, location: '', sponsored: false, kind: 'post', repostOf: null, created: Date.now() - mins * 60000, chronicleLabel: '', viewsFactor: 8, likes: {}, replies: {}, pinned: false, scrubbed: false, breach: false, deleted: false })
async function boot () {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  page.on('pageerror', e => errors.push(e.message))
  if (process.env.DEBUG) page.on('console', async m => { if (m.type() === 'error') { for (const a of m.args()) console.log('ARG', await a.evaluate(v => v?.stack ?? String(v)).catch(() => '')) } })
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text() + ' ' + (m.args?.().length ?? '')) })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?apps=vtm-chronicle-phone-feed`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  const posts = {}
  for (const p of [post('p1', 'a1', 'Neon never sleeps on Fremont tonight.', '/tests/browser/pics/a.svg', 5), post('p2', 'a2', 'Who left the Bellagio fountains running red?', '/tests/browser/pics/b.svg', 20), post('p3', 'a3', 'Lucky streak at the Golden Nugget. Again.', null, 40), post('p4', 'a1', 'Arts District gallery opening, invite only.', '/tests/browser/pics/c.svg', 80)]) posts[p.id] = p
  const stories = { s1: { id: 's1', authorUserId: 'U1', authorActorId: 'a2', authorName: null, persona: null, image: '/tests/browser/pics/d.svg', caption: 'up all night', closeFriends: false, created: Date.now() - 60000, views: {}, likes: {}, deleted: false, crowdViews: 12 } }
  await page.evaluate(async ({ posts, stories }) => {
    // Stories live in the photo look (0.16: the Twitter look has no stories row)
    await game.settings.set('vtm-chronicle-phone-feed', 'look', 'photo')
    await JournalEntry.create({ name: 'Nightfeed', flags: { 'vtm-chronicle-phone-feed': { isFeedStore: true, posts, stories, threads: {} } } })
  }, { posts, stories })
  return page
}
const F = '#vtm-phone-frame'
const rotate = async (p) => { await p.click(`${F} .nf [data-action="shell-rotate"]`); await settle(p, 700) }
const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) } }, sel)

try {
  const p = await boot()
  await p.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow(); await PHONE.mainView.openApp('vtm-chronicle-phone-feed') })
  await settle(p, 800)
  // Show everyone's posts (the For You / everything tab, whichever is first that isn't Following).
  const tabs = await p.$$eval(`${F} [data-action="feed-tab"]`, bs => bs.map(b => b.dataset.tab))
  const all = tabs.find(t => !/follow/i.test(t)) ?? tabs[0]
  if (all) { await p.click(`${F} [data-action="feed-tab"][data-tab="${all}"]`); await settle(p, 400) }
  ok(await p.locator(`${F} .nf-post`).count() >= 3, `upright feed shows posts (${await p.locator(`${F} .nf-post`).count()})`)
  // Scroll down a bit and type a reply draft... the composer: just scroll.
  await p.evaluate((f) => { document.querySelector(`${f} .vtm-phone-screen`).scrollTop = 200 }, F)
  await p.evaluate((f) => { window.__nf = document.querySelector(`${f} .vtm-feed`) }, F)
  await rotate(p)
  eq(await p.evaluate((f) => document.querySelector(f).dataset.appWide, F), '1', 'Nightfeed has its own wide layout')
  ok(await p.evaluate((f) => document.querySelector(`${f} .vtm-feed`) === window.__nf, F), 'turning does not re-render the feed')
  {
    const s = await box(p, `${F} .vtm-phone-screen`), rail = await box(p, `${F} .nf-tabbar`), main = await box(p, `${F} .nf-main`), top = await box(p, `${F} .nf-top`)
    ok(rail.w < 110 && rail.l - s.l < 4, `tab bar is a rail on the left (${rail.w}px)`)
    const btns = await p.$$eval(`${F} .nf-tabbar > button`, bs => bs.map(b => Math.round(b.getBoundingClientRect().top)))
    ok(new Set(btns).size === btns.length, 'rail buttons stack vertically')
    ok(main.w <= 760 && main.w >= 440, `posts column stays a readable width (${main.w}px)`)
    ok(Math.abs((main.l - rail.r) - (s.r - main.r)) < 6 || main.l > rail.r, 'posts column sits beside the rail')
    ok(top.l >= rail.r - 1, 'top bar beside the rail')
    const img = await box(p, `${F} .nf-slide img`)
    ok(!img || img.h <= s.h * 0.8, 'pictures keep to the short screen')
  }
  await shot(p, 'feed-wide-home')
  // Scrolling still works and the rail stays put.
  const railTop0 = (await box(p, `${F} .nf-tabbar`)).t
  await p.evaluate((f) => { document.querySelector(`${f} .vtm-phone-screen`).scrollTop += 400 }, F)
  await settle(p, 200)
  const dbg = await p.evaluate((f) => { const sc = document.querySelector(`${f} .vtm-phone-screen`); const nf = document.querySelector(`${f} .nf`); return { st: sc.scrollTop, sh: sc.scrollHeight, ch: sc.clientHeight, nfh: nf.offsetHeight, pos: getComputedStyle(document.querySelector(`${f} .nf-tabbar`)).position, ov: getComputedStyle(nf).overflow } }, F)
  ok(Math.abs((await box(p, `${F} .nf-tabbar`)).t - railTop0) <= 1, `rail sticks while the feed scrolls (${railTop0} -> ${(await box(p, `${F} .nf-tabbar`)).t}, ${JSON.stringify(dbg)})`)
  // Explore grid uses the room.
  await p.click(`${F} [data-action="tab-explore"]`)
  await settle(p, 500)
  {
    const cols = await p.evaluate((f) => { const g = document.querySelector(`${f} .nf-grid`); return g ? getComputedStyle(g).gridTemplateColumns.split(' ').length : 0 }, F)
    ok(cols === 0 || cols >= 4, `explore grid has more columns sideways (${cols})`)
  }
  await shot(p, 'feed-wide-explore')
  // A story keeps its tall shape in the middle.
  await p.click(`${F} [data-action="tab-home"]`)
  await settle(p, 400)
  await p.evaluate((f) => { document.querySelector(`${f} .vtm-phone-screen`).scrollTop = 0 }, F)
  await p.click(`${F} [data-action="story-open"]`)
  await settle(p, 500)
  {
    const s = await box(p, `${F} .vtm-phone-screen`), st = await box(p, `${F} .nf-story`)
    ok(st && st.w < st.h && st.h >= s.h - 4, `story is tall and centred (${st?.w}x${st?.h})`)
    ok(Math.abs((st.l - s.l) - (s.r - st.r)) < 8, 'story centred')
  }
  await shot(p, 'feed-wide-story')
  await p.click(`${F} [data-action="story-close"]`)
  await settle(p, 400)
  // Turn back upright: the original layout.
  await rotate(p)
  {
    const tb = await box(p, `${F} .nf-tabbar`), s = await box(p, `${F} .vtm-phone-screen`)
    ok(tb.w >= s.w - 2 && tb.h < 70, 'upright: tab bar along the bottom again')
  }
  const real = errors.filter(e => !/AbortError/.test(e))
  eq(real, [], 'no page errors')
  console.log(`feed-wide-smoke: ${passed} checks passed`)
} catch (err) {
  console.error(err)
  console.error('page errors:', errors)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
