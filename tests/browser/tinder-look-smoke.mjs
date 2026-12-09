// Bleedr 0.4 Tinder look: browser smoke test with Foundry stand-ins (phone-shell.html). Not a Foundry
// test. Run from the repo root:  node tests/browser/tinder-look-smoke.mjs   (SHOTS=<dir> saves screenshots,
// PICS=<dir> serves pictures p00.jpg … as /__pics/ for nicer screenshots; plain colours otherwise).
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
  if (rel.startsWith('/__pics/') && process.env.PICS) { base = process.env.PICS; rel = rel.slice(7) }
  if (rel.startsWith('/__fa/')) { if (!FA) { res.writeHead(404); return res.end() } base = FA; rel = rel.slice(5) }
  rel = rel.replace(/^\/modules\//, '/')
  const p = path.join(base, rel)
  if (!p.startsWith(base) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] ?? 'application/octet-stream' })
  fs.createReadStream(p).pipe(res)
}).listen(0)
const PORT = server.address().port



const APP = 'vtm-chronicle-phone-dating'
const browser = await chromium.launch()
const errors = []
let passed = 0
const ok = (cond, msg) => { assert.ok(cond, msg); passed++ }
const settle = (page, ms = 500) => page.waitForTimeout(ms)
const F = '#vtm-phone-frame'
const shot = async (page, name) => { if (SHOTS) await page.locator(F).screenshot({ path: `${SHOTS}/${name}.png` }) }
const pic = (n) => (process.env.PICS ? `/__pics/p${n}.jpg` : `/tests/browser/pics/${'abcde'[Number(n[0]) % 5]}.svg`)
const flags = () => page.evaluate(() => game.actors.get('me').flags['vtm-chronicle-phone-dating'] ?? {})

const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())

try {
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?apps=${APP}`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  await page.evaluate((P) => {
    game.actors.get('me').system.hunger = { value: 2 }
    SETTINGS['vtm-chronicle-phone-dating.roster'] = [
      { id: 'p1', name: 'Marisol', age: 29, job: 'Bartender at the Golden Tiki', area: 'Chinatown', bio: 'I close the bar at 4 and I\'m not tired. Show me a part of this city I haven\'t seen.', photo: P[0], photos: [P[1], P[2]], intent: 'Just tonight', prompts: [{ q: 'My most irrational fear', a: 'Sunlight. Kidding. Mostly.' }], distance: 2, resonance: 'sanguine', intensity: 'intense' },
      { id: 'p2', name: 'Dex', age: 34, job: 'Pit boss', area: 'Fremont', bio: 'Off at 3am. Buy me a drink and lose.', photo: P[3], intent: 'No names, no strings', distance: 4, resonance: 'choleric', intensity: 'acute' },
      { id: 'p3', name: 'Celeste', age: 26, job: 'Cocktail waitress', area: 'The Strip', bio: 'Heels off by midnight.', photo: P[4], intent: 'Just tonight', distance: 1, resonance: 'melancholic', intensity: 'fleeting' },
      { id: 'p4', name: 'Rafa', age: 31, job: 'Valet, Wynn', area: 'Paradise', bio: 'I park cars I can\'t afford.', photo: P[5], intent: 'Drinks, then your place', distance: 6 },
      { id: 'p5', name: 'Noor', age: 27, job: 'Tattoo artist', area: 'Arts District', bio: 'Ink and insomnia.', photo: P[6], intent: 'Something unforgettable', distance: 3, resonance: 'animal', intensity: 'intense' }
    ]
  }, ['00', '01', '02', '10', '20', '30', '40'].map(pic))
  await page.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow() })
  await page.evaluate(async (id) => { await PHONE.mainView.openApp(id, null, { animate: false }) }, APP)
  await settle(page, 800)
  const w = await page.evaluate((f) => Math.round(document.querySelector(`${f} .nc`).getBoundingClientRect().width), F)
  ok(w > 200 && w < 420, `phone width ${w}px`)
  ok(await page.locator(`${F} .nc.nc--t`).count() === 1, 'Tinder look is the default')
  ok(await page.locator(`${F} .tt-brand .tt-flame`).count() === 1, 'flame logo in the top bar')
  ok(await page.locator(`${F} .tt-brand b`).textContent() === 'tinder', 'called tinder')
  await page.click(`${F} [data-nc="discovery"]`)
  await settle(page, 300)
  ok(await page.locator(`${F} .tt-disc`).count() === 1, 'Discovery Settings sheet')
  await shot(page, '00-discovery')
  await page.click(`${F} .tt-disc .tt-save`)
  await settle(page, 300)
  ok(await page.locator(`${F} .tt-tabs .tt-tab`).count() === 5, 'five icon tabs')
  ok(await page.locator(`${F} .tt-actions .tt-act`).count() === 5, 'five round buttons')
  ok(await page.locator(`${F} .tt-rewind[disabled]`).count() === 1, 'Rewind waits for a swipe')
  ok(await page.locator(`${F} .tt-gamestrip`).count() === 0, 'game strip hidden by default')
  const icon = await page.evaluate(() => PHONE.resolveAppDisplay ? PHONE.resolveAppDisplay(PHONE.apps.get('vtm-chronicle-phone-dating'), game.user, null).icon : '')
  ok(!icon || /fire-flame/.test(icon), `flame app icon (${icon})`)
  const top = () => page.evaluate((f) => [...document.querySelectorAll(`${f} .nc-card`)].at(-1)?.dataset.id, F)
  const first = await top()
  await shot(page, '01-home')

  // Tap the right side of the card for the next picture (only Marisol has three).
  const card = page.locator(`${F} .nc-card`).last()
  const bb = await card.boundingBox()
  const n = Number(await card.getAttribute('data-pn'))
  await page.mouse.click(bb.x + bb.width * 0.8, bb.y + bb.height * 0.3)
  await settle(page, 400)
  if (n > 1) ok(await page.locator(`${F} .nc-card`).last().getAttribute('data-pi') === '1', 'tap right shows the next picture')
  else ok(true, 'single-picture card nudges')
  await shot(page, '02-next-photo')

  // Drag right: the LIKE stamp shows, then the card goes.
  {
    const b = await page.locator(`${F} .nc-card`).last().boundingBox()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + 70, b.y + b.height / 2 + 6, { steps: 6 })
    ok(await page.locator(`${F} .nc-card`).last().getAttribute('data-lean') === 'like', 'dragging right leans to LIKE')
    await shot(page, '03-like-stamp')
    await page.mouse.move(b.x + b.width / 2 - 130, b.y + b.height / 2 + 6, { steps: 6 })
    ok(await page.locator(`${F} .nc-card`).last().getAttribute('data-lean') === 'pass', 'dragging left leans to NOPE')
    await shot(page, '04-nope-stamp')
    await page.mouse.up()
    await settle(page, 800)
  }
  const second = await top()
  ok(second && second !== first, 'the card went')
  ok((await flags()).swipes?.[first]?.v === 'pass', 'swiped as a pass')
  // Rewind brings it back on top.
  // Rewind needs Plus: give this character Plus for the moment.
  await page.evaluate(() => game.actors.get('me').update({ 'flags.vtm-chronicle-phone-dating.sub': { tier: 'plus', since: Date.now() } }))
  await settle(page, 300)
  await page.click(`${F} .tt-rewind`)
  await settle(page, 600)
  ok(await top() === first, 'Rewind puts the last card back on top')
  ok(!(await flags()).swipes?.[first], 'and forgets the swipe')
  await page.evaluate(() => game.actors.get('me').update({ 'flags.vtm-chronicle-phone-dating.-=sub': null }))
  await settle(page, 300)

  // Like with the button: a match (the shell GM answers automatically).
  await page.click(`${F} .tt-like`)
  await settle(page, 800)
  ok((await flags()).matches?.[first]?.status === 'pending', 'Like sends a like')
  await page.evaluate(async (id) => { await game.modules.get('vtm-chronicle-phone-dating').api.decide(game.actors.get('me'), id, true) }, first)
  await settle(page, 800)
  ok(await page.locator(`${F} .tt-match`).count() === 1, 'It\'s a Match! screen')
  await shot(page, '05-its-a-match')
  await page.fill(`${F} .tt-matchsay input`, 'you up?')
  await page.press(`${F} .tt-matchsay input`, 'Enter')
  await settle(page, 700)
  ok(await page.locator(`${F} .tt-thread .tt-msg.me`).count() === 1, 'Say something nice! sends and opens the chat')
  await page.evaluate(async (id) => { const api = game.modules.get('vtm-chronicle-phone-dating').api; await api.reply(game.actors.get('me'), id, 'depends who\'s asking 😏') }, first)
  await settle(page, 600)
  await shot(page, '06-chat')
  await page.click(`${F} [data-nc="safety"]`)
  await settle(page, 300)
  ok(await page.locator(`${F} .tt-sheet [data-nc="unmatch"]`).count() === 1, 'Safety Toolkit holds Unmatch')
  await page.click(`${F} .tt-sheet [data-nc="close"]`)
  await settle(page, 300)
  // A date: Make your move shows on the banner.
  await page.evaluate(async (id) => { const a = game.actors.get('me'); await a.update({ [`flags.vtm-chronicle-phone-dating.matches.${id}.status`]: 'dateSet', [`flags.vtm-chronicle-phone-dating.matches.${id}.date`]: { place: 'Rooftop bar off the Strip', when: 'After midnight' } }) }, first)
  await settle(page, 600)
  ok(await page.locator(`${F} .tt-move`).count() === 1, 'Make your move on a set date')
  await shot(page, '07-chat-date')

  // Messages tab
  await page.click(`${F} [data-nc="back"]`)
  await settle(page, 500)
  ok(await page.locator(`${F} .tt-search input`).count() === 1, 'Messages: search box')
  ok(await page.locator(`${F} .tt-turn`).count() === 1, 'Your Turn tag')
  await shot(page, '08-messages')

  // Full profile from the card
  await page.click(`${F} [data-tab="discover"]`)
  await settle(page, 500)
  await page.evaluate((f) => [...document.querySelectorAll(`${f} .nc-card .tt-more`)].at(-1).click(), F)
  await settle(page, 500)
  ok(await page.locator(`${F} .tt-profile .tt-sec`).count() >= 2, 'profile sections')
  ok(await page.locator(`${F} .tt-actions-float .tt-act`).count() === 3, 'Nope / Super Like / Like float on the profile')
  await shot(page, '09-profile')
  await page.locator(`${F} .nc-profile`).evaluate(el => { el.scrollTop = 400 })
  await settle(page, 200)
  await shot(page, '10-profile-scrolled')
  await page.click(`${F} .tt-down`)
  await settle(page, 400)

  // Explore, Top Picks, Profile
  await page.click(`${F} [data-tab="explore"]`)
  await settle(page, 500)
  ok(await page.locator(`${F} .tt-tile`).count() >= 2, 'Explore tiles')
  await shot(page, '11-explore')
  await page.click(`${F} .tt-tile >> nth=0`)
  await settle(page, 500)
  ok(await page.locator(`${F} .tt-filter`).count() === 1, 'a tile filters the stack')
  await page.click(`${F} [data-tab="likes"]`)
  await settle(page, 500)
  ok(await page.locator(`${F} .tt-blur`).count() >= 1, 'Likes: blurred faces behind Gold')
  await shot(page, '12a-likes')
  await page.click(`${F} [data-nc="seg"][data-seg="picks"]`)
  await settle(page, 500)
  ok(await page.locator(`${F} .tt-pick:not(.tt-blur)`).count() >= 1, 'Top Picks grid')
  await shot(page, '12-top-picks')
  await page.click(`${F} [data-tab="me"]`)
  await settle(page, 500)
  ok(await page.locator(`${F} .tt-ring`).count() === 1, 'profile ring')
  await shot(page, '13-me')

  // Boost and the droplet
  await page.click(`${F} [data-tab="discover"]`)
  await settle(page, 400)
  await page.click(`${F} .tt-boost`)
  await settle(page, 400)
  ok(await page.locator(`${F} .tt-boostsheet`).count() === 1, 'free users buy a Boost')
  await shot(page, '14b-boost-sheet')
  await page.evaluate(() => game.modules.set('vtm-chronicle-phone-bank', { id: 'vtm-chronicle-phone-bank', active: true, api: { payBill: async () => ({ status: 'paid' }) } }))
  await page.click(`${F} [data-nc="buyboost"]`)
  await settle(page, 500)
  ok((await flags()).boostUntil > Date.now(), 'Boost runs for 30 minutes')
  ok(await page.locator(`${F} .tt-boost.on`).count() === 1, 'Boost glows')
  await page.evaluate(() => { game.actors.get('me').system.hunger = { value: 4 } })
  await page.click(`${F} .tt-game`)
  await settle(page, 500)
  ok(await page.locator(`${F} .tt-gamestrip`).count() === 1, 'the droplet shows Hunger')
  await shot(page, '14-hunger4-game')
  await page.click(`${F} .tt-game`)
  await settle(page, 400)

  // 0.6: Plus / Gold / Platinum, paid through the bank (a stand-in bank here).
  await page.evaluate(() => { window.__pay = 'declined'; game.modules.set('vtm-chronicle-phone-bank', { id: 'vtm-chronicle-phone-bank', active: true, api: { payBill: async (spec) => { window.__paid = (window.__paid ?? []).concat(spec); return { status: window.__pay } } } }) })
  await page.click(`${F} .tt-act.nc-act-pass`)
  await settle(page, 800)
  await page.click(`${F} .tt-rewind`)
  await settle(page, 500)
  ok(await page.locator(`${F} .tt-plans-plus`).count() === 1, 'Rewind without Plus opens the Plus paywall')
  await shot(page, '15-paywall-plus')
  await page.click(`${F} [data-nc="plantier"][data-tier="platinum"]`)
  await settle(page, 300)
  await shot(page, '16-paywall-platinum')
  await page.click(`${F} [data-nc="buy"]`)
  await settle(page, 600)
  ok(!(await flags()).sub, 'a declined card buys nothing')
  await page.evaluate(() => { window.__pay = 'paid' })
  await page.click(`${F} [data-nc="buy"]`)
  await settle(page, 700)
  ok((await flags()).sub?.tier === 'platinum', 'paid: Platinum is on')
  ok(await page.evaluate(() => window.__paid.at(-1).amount === 49.99 && window.__paid.at(-1).payee === 'Tinder'), 'charged $49.99 to Tinder')
  ok(await page.locator(`${F} .tt-upsell-on`).count() === 1, 'profile shows the plan as active')
  await shot(page, '17-me-platinum')
  await page.click(`${F} [data-tab="likes"]`)
  await settle(page, 500)
  ok(await page.locator(`${F} .tt-pick:not(.tt-blur)`).count() >= 1, 'Gold+ sees who liked them')
  await shot(page, '18-likes-revealed')
  const liker = await page.locator(`${F} .tt-pick`).first().getAttribute('data-id')
  await page.click(`${F} .tt-pick >> nth=0`)
  await settle(page, 400)
  await page.click(`${F} .tt-actions-float .tt-like`)
  await settle(page, 600)
  ok((await flags()).matches?.[liker]?.likedYou === true, 'liking them back is marked as a match')
  // Fresh faces for the Super Like.
  await page.evaluate((P) => { SETTINGS['vtm-chronicle-phone-dating.roster'] = SETTINGS['vtm-chronicle-phone-dating.roster'].concat([{ id: 'p6', name: 'Jade', age: 28, job: 'Dealer, Bellagio', photo: P, distance: 2 }, { id: 'p7', name: 'Theo', age: 30, job: 'Bouncer', photo: P, distance: 5 }]) }, pic('50'))
  await page.click(`${F} [data-tab="discover"]`)
  await settle(page, 400)
  if (await page.locator(`${F} .tt-filter`).count()) { await page.click(`${F} .tt-filter button`); await settle(page, 400) }
  await shot(page, '18b-home-platinum')
  await page.click(`${F} .tt-super`)
  await settle(page, 300)
  ok(await page.locator(`${F} .tt-notesheet`).count() === 1, 'Platinum Super Like asks for a note')
  await page.fill(`${F} .tt-notesheet textarea`, 'saw you at the Golden Tiki')
  await shot(page, '19-superlike-note')
  const sid = await top()
  await page.click(`${F} .tt-notesheet [type="submit"]`)
  await settle(page, 900)
  ok(Object.values((await flags()).matches?.[sid]?.msgs ?? {}).some(m => m.text === 'saw you at the Golden Tiki'), 'the note goes with the Super Like')
  await page.click(`${F} .tt-rewind`)
  await settle(page, 500)
  ok(await top() === sid, 'Platinum can Rewind')

  // Classic look still there
  await page.evaluate(() => game.settings.set('vtm-chronicle-phone-dating', 'look', 'classic'))
  await settle(page, 500)
  ok(await page.locator(`${F} .nc`).count() === 1 && await page.locator(`${F} .nc--t`).count() === 0, 'Classic look still works')
  await page.evaluate(() => game.settings.set('vtm-chronicle-phone-dating', 'look', 'tinder'))
  await settle(page, 400)

  // The Storyteller's editor can add extra pictures.
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?as=gm&apps=${APP}`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  await page.evaluate((P) => { SETTINGS['vtm-chronicle-phone-dating.roster'] = [{ id: 'p1', name: 'Marisol', age: 29, photo: P, photos: [P, P] }] }, pic('00'))
  await page.evaluate(async (id) => { await PHONE.open(); await PHONE.mainView.unlockAndShow(); await PHONE.mainView.openApp(id, null, { animate: false }) }, APP)
  await settle(page, 700)
  await page.click(`${F} [data-st="tab"][data-tab="roster"]`).catch(() => {})
  await settle(page, 400)
  await page.click(`${F} [data-st="edit"][data-id="p1"]`)
  await settle(page, 400)
  ok(await page.locator(`${F} .nc-st-thumb[style]`).count() === 2, 'editor shows the extra pictures')
  await page.click(`${F} [data-st="rmphoto"] >> nth=0`)
  await settle(page, 300)
  ok(await page.locator(`${F} .nc-st-thumb[style]`).count() === 1, 'and removes one')

  const real = errors.filter(e => !/AbortError/.test(e))
  assert.deepEqual(real, [], 'no page errors')
  console.log(`tinder-look-smoke: ${passed} checks passed`)
} catch (err) {
  console.error(err)
  console.error('page errors:', errors)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
