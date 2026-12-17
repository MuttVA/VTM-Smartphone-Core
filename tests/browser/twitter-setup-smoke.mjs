// Twitter 0.18: every detail of an SPC's setup note is carried out (counts, named tweets, named people in the
// replies, reply/like/retweet numbers), without the AI and with a stand-in AI. Browser smoke test with Foundry
// stand-ins (phone-shell.html). Not a Foundry test.  Run from the repo root:  node tests/browser/twitter-setup-smoke.mjs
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

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 780 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?as=gm&apps=vtm-chronicle-phone-calendar,vtm-chronicle-phone-feed`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  await page.evaluate(async () => {
    Object.defineProperty(game.users, 'activeGM', { get: () => game.user, configurable: true }) // the stand-ins have no active GM
    await JournalEntry.create({ name: 'Nightfeed', flags: { 'vtm-chronicle-phone-feed': { isFeedStore: true, posts: {}, stories: {}, threads: {} } } })
  })
  const api = 'game.modules.get("vtm-chronicle-phone-feed").api'
  const flags = () => page.evaluate(() => game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore).flags['vtm-chronicle-phone-feed'])
  const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await settle(page, 250) } return false }
  const historyOf = f => Object.values(f.posts).filter(p => p.history && p.authorActorId === 'a3')

  // ---- without the AI: the note's numbers, quoted tweets and @handles still land
  const note = 'Lou runs a loud gambling account, about 20K followers, follows 900. Verified. Pinned tweet: "the house always wins. except tonight." A stalker, @desertrose92, replies to every tweet. His ex @marcolv leaves passive-aggressive replies sometimes. 30-50 replies per tweet, 200-400 likes, 10 to 20 retweets. 14 past tweets.'
  await page.evaluate(n => game.modules.get('vtm-chronicle-phone-feed').api.writeSocial('a3', { mode: 'yes', notes: n, history: 'few' }), note)
  ok(await waitFor(async () => historyOf(await flags()).length >= 14), 'history written')
  let f = await flags()
  let prof = f.profiles.a3
  let hist = historyOf(f)
  ok(hist.length === 14, `the note's 14 tweets, not the 6 picked (${hist.length})`)
  ok(prof.crowdFollowers === 20000, `20K followers (${prof.crowdFollowers})`)
  ok(prof.crowdFollowing === 900 && prof.verified === true, 'follows 900, verified')
  const pinned = hist.find(p => p.id === prof.pinnedPost)
  ok(pinned?.text === 'the house always wins. except tonight.', 'the quoted tweet, word for word, pinned')
  const countReplies = p => Object.values(p.replies).length + (p.crowd.moreReplies ?? 0)
  ok(hist.every(p => countReplies(p) >= 30 && countReplies(p) <= 50), `30-50 people reply to each tweet (${hist.map(countReplies).join(',')})`)
  ok(hist.every(p => p.crowd.likes >= 200 && p.crowd.likes <= 400) && hist.every(p => p.crowd.reposts >= 10 && p.crowd.reposts <= 20), 'likes and retweets in the note\'s range')
  ok(hist.every(p => Object.values(p.replies).some(r => r.persona?.handle === 'desertrose92')), 'the stalker is under every tweet')
  const exOn = hist.filter(p => Object.values(p.replies).some(r => r.persona?.handle === 'marcolv')).length
  ok(exOn >= 2 && exOn <= 7, `the ex shows up sometimes (${exOn} of 14)`)
  ok(hist.every(p => Object.values(p.replies).filter(r => !r.cast).every(r => r.crowdId)), 'everyone else comes from the city crowd')

  // the reply count the phone shows includes the ones past what is stored
  const shown = await page.evaluate(id => game.modules.get('vtm-chronicle-phone-feed').api.getPosts().find(p => p.id === id), hist[0].id)
  ok(!!shown, 'post readable')

  // ---- a new tweet: the named people and reply count follow it too
  await page.evaluate(() => {
    const store = game.journal.find(j => j.flags['vtm-chronicle-phone-feed']?.isFeedStore)
    return store.update({ 'flags.vtm-chronicle-phone-feed.posts.live1': { id: 'live1', authorUserId: game.user.id, authorActorId: 'a3', authorName: 'Lucky Lou', persona: null, text: 'hit a royal flush at 3am', image: null, images: [], photos: [], kind: 'post', created: Date.now(), likes: {}, replies: {}, deleted: false } })
  })
  ok(await waitFor(async () => !!(await flags()).posts.live1.crowd, 20000), 'the new tweet gets its wave')
  f = await flags()
  const wave = f.posts.live1.crowd
  ok(wave.fans.some(x => x.cast === 'desertrose92'), 'the stalker is coming for the new tweet')
  ok(wave.fans.length + (wave.replyExtra ?? 0) >= 30 && wave.fans.length + (wave.replyExtra ?? 0) <= 50, `30-50 replies planned (${wave.fans.length}+${wave.replyExtra ?? 0})`)
  ok(wave.target.likes >= 200 && wave.target.likes <= 400, `likes in range (${wave.target.likes})`)

  // ---- with the AI: its reading wins, actors named in the note reply from their own accounts
  await page.evaluate(() => {
    window.ASKS = []
    const plan = {
      followers: 1200000, following: 312, verified: true, private: false, historyCount: null, handle: 'luckylou', bio: 'the luckiest man on fremont',
      replies: { min: 3, max: 5 }, likes: null, retweets: null,
      people: [
        { name: 'Dominic Reyes', handle: 'domreyes', role: 'fan', how: 'hypes every tweet', share: 1, lines: ['legend'] },
        { name: 'Kayla', handle: 'lovebug_lv', role: 'fan', how: 'heart emojis', share: 0.5, lines: ['💕💕'] }
      ],
      tweets: [{ text: '', about: 'losing $40K at baccarat', likes: 9000, retweets: 800, replies: 120, views: 400000, comments: [{ handle: 'lovebug_lv', text: 'nooo babe' }] }],
      rest: ''
    }
    game.modules.set('vtm-chronicle-forge', { id: 'vtm-chronicle-forge', active: true, api: { isConfigured: () => true, ask: async (prompt) => {
      ASKS.push(prompt)
      if (/Turn it into exact settings/.test(prompt)) return plan
      if (/hasAccount/.test(prompt)) return { hasAccount: true, handle: 'wronghandle', bio: 'wrong', followers: 50, private: true, style: 'loud' }
      const n = Number(prompt.match(/Write their (\d+) most recent/)?.[1] ?? 6)
      return { posts: Array.from({ length: n }, (_, i) => ({ ref: i === 2 ? 'T1' : '', text: i === 2 ? 'down 40K at baccarat. still smiling' : `tweet ${i}`, daysAgo: i + 1, comments: [{ handle: 'domreyes', text: `ai hype ${i}` }, { handle: 'randomguy', text: 'lol' }] })) }
    } } })
  })
  await page.evaluate(() => game.modules.get('vtm-chronicle-phone-feed').api.writeSocial('a3', { mode: 'yes', notes: 'Sunday-style big account (the AI reads it)', history: 'few' }))
  ok(await waitFor(async () => { const x = await flags(); return x.profiles.a3.handle === 'luckylou' && historyOf(x).length === 6 && historyOf(x).every(p => Object.values(p.replies).some(r => r.authorActorId === 'a1')) }), 'AI path written')
  f = await flags()
  prof = f.profiles.a3
  hist = historyOf(f)
  const asks = await page.evaluate(() => ASKS)
  ok(asks.some(a => a.includes('T1: about: losing $40K at baccarat')) && asks.some(a => a.includes('@domreyes')), 'history prompt carries the named tweet and people')
  ok(prof.crowdFollowers === 1200000 - (prof.followers?.a1 ? 1 : 0) && prof.crowdFollowing === 312 && prof.private === false && prof.bio === 'the luckiest man on fremont', 'the note wins over the AI\'s account guess')
  ok(prof.followers?.a1 === true, 'Dominic (an actor) follows them for real')
  ok(hist.every(p => Object.values(p.replies).some(r => r.authorActorId === 'a1')), 'Dominic replies from his own account on every tweet')
  const bacc = hist.find(p => /baccarat/.test(p.text))
  ok(bacc && bacc.crowd.likes === 9000 && bacc.crowd.reposts === 800 && countReplies(bacc) === 120, `the baccarat tweet has its own numbers (${bacc?.crowd.likes}/${bacc?.crowd.reposts}/${bacc && countReplies(bacc)})`)
  ok(Object.values(bacc.replies).some(r => r.persona?.handle === 'lovebug_lv' && r.text === 'nooo babe'), 'Kayla\'s exact reply on that tweet')
  ok(hist.filter(p => p !== bacc).every(p => countReplies(p) >= 3 && countReplies(p) <= 5), 'others: 3-5 replies')
  ok(!hist.some(p => Object.values(p.replies).some(r => r.persona?.handle === 'randomguy')), 'made-up handles from the AI become crowd people')

  // ---- 0.19: a tweet with exact replies from named characters, and its numbers
  const pid = await page.evaluate(() => game.modules.get('vtm-chronicle-phone-feed').api.post({
    by: '@luckylou', text: 'SHE JUST HIT $186K AT THE PALOMA', minutesAgo: 24, video: 'royal flush jackpot on a video poker screen', videoSeconds: 23,
    likes: 284, retweets: 91, replyCount: 37,
    replies: '@SundayFunday: I CAME HERE FOR CHICKEN WINGS LMAOOOO\nMarisol Vega: THAT\'S MY GIRL 🍾🍾🍾\nDominic: @darrenbuiltdifferent ain\'t this Sunday??'
  }))
  await settle(page, 300)
  f = await flags()
  const jp = f.posts[pid]
  const rs = Object.values(jp.replies).sort((a, b) => a.created - b.created)
  ok(jp.authorActorId === 'a3' && Math.abs(Date.now() - 24 * 60000 - jp.created) < 5000 && jp.reel?.secs === 23, 'posted by the character found by @handle, 24 minutes ago, with a 0:23 video')
  ok(rs.length === 3 && rs[0].persona?.handle === 'sundayfunday' && rs[0].text === 'I CAME HERE FOR CHICKEN WINGS LMAOOOO', 'reply 1 word for word, from the handle typed')
  ok(rs[1].authorActorId === 'a2' && rs[1].text === "THAT'S MY GIRL 🍾🍾🍾", 'reply 2 from Marisol by full name')
  ok(rs[2].authorActorId === 'a1' && rs[2].text.startsWith('@darrenbuiltdifferent'), 'reply 3 from Dominic by first name')
  ok(jp.crowd.done && jp.crowd.likes === 284 && jp.crowd.reposts === 91 && 3 + jp.crowd.moreReplies === 37, 'exact numbers, and the crowd stays out')
  await settle(page, 11000)
  f = await flags()
  ok(Object.values(f.posts[pid].replies).length === 3, 'no crowd replies added after a tick')
  // the window on a tweet
  await page.evaluate(id => game.modules.get('vtm-chronicle-phone-feed').api.addReplies(id, [{ by: 'Lucky Lou', text: 'luck is a skill' }], { likes: 300 }), pid)
  f = await flags()
  ok(Object.values(f.posts[pid].replies).length === 4 && f.posts[pid].crowd.likes === 300 && 4 + f.posts[pid].crowd.moreReplies === 37, 'more replies later keep the total')

  assert.deepEqual(errors, [], 'no page errors')
  console.log(`twitter setup smoke: ${passed} checks passed`)
} catch (err) {
  console.error(err)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
