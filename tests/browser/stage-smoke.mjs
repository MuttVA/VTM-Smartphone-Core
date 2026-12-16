// Stage 0.1.0: the background performance window. Browser smoke test with Foundry stand-ins (stage-shell.html): a GM tab
// and a player tab share world settings through localStorage. Needs ffmpeg (makes a 40 s test clip). Not a Foundry test.
// Run from the repo root:  node tests/browser/stage-smoke.mjs   (SHOTS=<dir> saves screenshots)
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const paths = [ROOT, process.cwd(), ...(process.env.NODE_PATH ?? '').split(':').filter(Boolean)]
let FA = process.env.FA_DIR || ''
if (!FA) { try { FA = path.dirname(require.resolve('@fortawesome/fontawesome-free/package.json', { paths })) } catch {} }
const SHOTS = process.env.SHOTS || ''

// fixtures: a numbered test clip with a tone, a backdrop and a "portrait"
const FX = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-fx-'))
const ff = (...a) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...a], { cwd: FX })
ff('-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=15:duration=40', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=40', '-c:v', 'libvpx', '-b:v', '300k', '-c:a', 'libopus', '-shortest', 'clip.webm')
ff('-f', 'lavfi', '-i', 'gradients=s=1600x900:c0=0x200818:c1=0x5a1030:x0=0:y0=0:x1=1600:y1=900:d=1', '-frames:v', '1', 'backdrop.png')
ff('-f', 'lavfi', '-i', 'color=c=0xd2ab45:s=300x600', '-frames:v', '1', 'portrait.png')

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.png': 'image/png', '.webm': 'video/webm' }
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let base = ROOT
  if (rel.startsWith('/__fa/')) { if (!FA) { res.writeHead(404); return res.end() } base = FA; rel = rel.slice(5) }
  if (rel.startsWith('/__fx/')) { base = FX; rel = rel.slice(5) }
  if (rel === '/shell') rel = '/tests/browser/stage-shell.html'
  const p = path.join(base, rel)
  if (!p.startsWith(base) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  const size = fs.statSync(p).size
  const range = req.headers.range?.match(/bytes=(\d+)-(\d*)/)
  const type = types[path.extname(p)] ?? 'application/octet-stream'
  if (range) {
    const start = Number(range[1]); const end = range[2] ? Number(range[2]) : size - 1
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 })
    return fs.createReadStream(p, { start, end }).pipe(res)
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' })
  fs.createReadStream(p).pipe(res)
}).listen(0)
const PORT = server.address().port

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
const errors = []
let passed = 0
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; console.log('ok  ', msg) }
const wait = (ms) => new Promise(r => setTimeout(r, ms))
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }) }

const open = async (gm) => {
  const page = await ctx.newPage()
  page.on('pageerror', e => errors.push(`${gm ? 'gm' : 'player'}: ${e.message}`))
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(`${gm ? 'gm' : 'player'} console: ${m.text()}`) })
  await page.goto(`http://localhost:${PORT}/shell?gm=${gm ? 1 : 0}`)
  await page.waitForFunction(() => window.__ready)
  return page
}

try {
  const gm = await open(true)
  await gm.evaluate(() => localStorage.clear())
  const player = await open(false)
  const api = (page, fn, arg) => page.evaluate(fn, arg)
  const videoTime = (page) => page.evaluate(() => document.querySelector('.vs-window video')?.currentTime ?? -1)
  const parentOf = (page) => page.evaluate(() => { const p = document.querySelector('.vs-window')?.parentElement; return p ? (p.id || p.className) : null })

  // 1. Not in the Theater: own layer over the map, under the interface
  await api(gm, () => game.modules.get('vtm-chronicle-stage').api.playVideo({ src: '/__fx/clip.webm', title: 'Main stage set', performerId: 'velvet', cuts: [{ start: 5, end: 8, label: 'Pole intro' }, { start: 20, end: 26, label: 'Floor work' }] }))
  await gm.waitForSelector('.vs-window video')
  await player.waitForSelector('.vs-window video')
  ok(await parentOf(gm) === 'vtm-stage-layer' && await parentOf(player) === 'vtm-stage-layer', 'without the Theater the window sits in its own layer')
  const z = await gm.evaluate(() => [getComputedStyle(document.getElementById('vtm-stage-layer')).zIndex, document.getElementById('vtm-stage-layer').compareDocumentPosition(document.getElementById('interface')) & Node.DOCUMENT_POSITION_FOLLOWING])
  ok(z[0] === '0' && z[1], 'the layer is at the map\'s level, before the interface')
  await wait(2400)
  const t1 = await videoTime(gm)
  ok(t1 >= 5 && t1 < 8, `first cut plays from 5s (at ${t1.toFixed(2)})`)
  ok(await gm.evaluate(() => document.querySelector('.vs-tag-who').textContent) === 'Velvet · Main stage set', 'name tag shows performer and routine')
  ok((await gm.evaluate(() => document.querySelector('.vs-tag-cut').textContent)).startsWith('Cut 1/2 · Pole intro'), 'tag shows the cut')
  ok(window_duck(await gm.evaluate(() => window.__duck)), 'Jukebox dip hook fired with 0.2')
  await shot(gm, '1-background-no-theater')

  // 2. The jump: show time 3 = start of cut 2 (20 s) on both screens
  await wait(3000)
  const [g2, p2] = [await videoTime(gm), await videoTime(player)]
  ok(g2 >= 20 && g2 < 23, `GM jumped to cut 2 (at ${g2.toFixed(2)})`)
  ok(p2 >= 20 && p2 < 23, `player jumped to cut 2 (at ${p2.toFixed(2)})`)
  ok(Math.abs(g2 - p2) < 0.9, `the two screens are in step (${Math.abs(g2 - p2).toFixed(2)} s apart)`)

  // 3. Mind's Theater opens: the window moves in front of the backdrop and behind the portraits
  for (const page of [gm, player]) await page.evaluate(() => { document.getElementById('minds-theater').classList.add('mt-active'); Hooks.callAll('mindsTheater.activeChanged', true) })
  await wait(1200)
  ok(await gm.evaluate(() => { const w = document.querySelector('.vs-window'); return w.parentElement.classList.contains('mt-cam-drift') && w.nextElementSibling?.classList.contains('mt-fg') && w.previousElementSibling?.classList.contains('mt-sky') }), 'inside the Theater, between the backdrop and the portraits')
  const g3 = await videoTime(gm)
  ok(g3 >= 20 && g3 < 26, `after moving it picks up where the show is (at ${g3.toFixed(2)})`)
  // drag the window under the portrait so they overlap
  const box = await gm.locator('.vs-window .vs-shield').boundingBox()
  await gm.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await gm.mouse.down()
  await gm.mouse.move(box.x + box.width / 2 - 420, box.y + box.height / 2 + 250, { steps: 8 })
  await gm.mouse.up()
  await wait(400)
  const rect = await gm.evaluate(() => game.settings.get('vtm-chronicle-stage', 'show').rect)
  ok(rect.x < 64 && rect.y > 8, `GM drag saved the new spot (${rect.x}, ${rect.y})`)
  await wait(300)
  ok(await player.evaluate(() => document.querySelector('.vs-window').style.left) === `${rect.x}%`, 'the player\'s window moved with it')
  await shot(gm, '2-in-theater-behind-portrait')
  const front = await gm.evaluate(() => { const p = document.getElementById('portrait').getBoundingClientRect(); const w = document.querySelector('.vs-window').getBoundingClientRect(); const x = Math.max(p.left, w.left) + 5; const y = Math.max(p.top, w.top) + 5; return document.elementFromPoint(x, y)?.closest('#portrait, .vs-window')?.id || document.elementFromPoint(x, y)?.className })
  ok(front === 'portrait', `the portrait is in front of the window where they overlap (${front})`)
  await shot(gm, '2-in-theater-behind-portrait')

  // 4. Bloom
  await api(gm, () => game.modules.get('vtm-chronicle-stage').api.bloom(true))
  await wait(900)
  const bl = await player.evaluate(() => { const r = document.querySelector('.vs-window').getBoundingClientRect(); return { cx: r.left + r.width / 2, w: r.width } })
  ok(Math.abs(bl.cx - 800) < 30 && bl.w > 1000, `bloomed to the centre on the player's screen (w ${Math.round(bl.w)})`)
  const front2 = await gm.evaluate(() => { const p = document.getElementById('portrait').getBoundingClientRect(); return document.elementFromPoint(p.left + 10, p.top + 10)?.closest('#portrait') ? 'portrait' : 'other' })
  ok(front2 === 'portrait', 'portraits stay in front while bloomed')
  await shot(gm, '3-bloomed')
  await api(gm, () => game.modules.get('vtm-chronicle-stage').api.bloom(false))

  // 5. Pause holds both screens
  await api(gm, () => game.modules.get('vtm-chronicle-stage').api.toggle())
  await wait(800)
  const [pa, pb] = [await videoTime(gm), await videoTime(player)]
  await wait(900)
  ok(Math.abs((await videoTime(player)) - pb) < 0.05 && Math.abs((await videoTime(gm)) - pa) < 0.05, 'pause stops both screens')
  ok(await gm.evaluate(() => window.__duck.at(-1)) === 1, 'Jukebox comes back up on pause')

  // 6. Player-only controls: mute, hide, no GM buttons
  ok(await player.evaluate(() => !document.querySelector('.vs-bar [data-act="toggle"]') && !!document.querySelector('.vs-bar [data-act="mute"]')), 'players get mute/hide, not the GM buttons')
  await player.evaluate(() => document.querySelector('.vs-bar [data-act="hide"]').click())
  ok(await player.evaluate(() => document.querySelector('.vs-window').classList.contains('vs-hidden') && !!document.getElementById('vtm-stage-chip')), 'hide (just me) shows the chip')
  await player.evaluate(() => document.getElementById('vtm-stage-chip').click())
  ok(await player.evaluate(() => !document.querySelector('.vs-window').classList.contains('vs-hidden')), 'chip brings it back')

  // 7. Off stage
  await api(gm, () => game.modules.get('vtm-chronicle-stage').api.stop())
  await wait(400)
  ok(await player.evaluate(() => !document.querySelector('.vs-window')), 'off stage removes it everywhere')

  // 8. The panel: a new routine, preview only on the GM's screen, Mark in / Mark out, save and play
  await gm.evaluate(() => game.modules.get('vtm-chronicle-stage').api.open())
  await gm.click('[data-act="new"]')
  await gm.fill('.st-edit [name="title"]', 'Velvet test routine')
  await gm.selectOption('.st-edit [name="performerId"]', 'velvet')
  await gm.fill('.st-edit [name="src"]', '/__fx/clip.webm')
  await gm.click('[data-act="preview-whole"]')
  await gm.waitForSelector('.vs-window.vs-preview video')
  await wait(500)
  ok(await player.evaluate(() => !document.querySelector('.vs-window')), 'the preview is not on the player\'s screen')
  await gm.evaluate(() => { const r = document.querySelector('.st-pos'); r.value = '12'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')) })
  await wait(700)
  await gm.click('[data-act="mark-in"]')
  await gm.evaluate(() => { const r = document.querySelector('.st-pos'); r.value = '17'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')) })
  await wait(700)
  await gm.click('[data-act="mark-out"]')
  const text = await gm.inputValue('.st-edit [name="cutsText"]')
  ok(/^0:12-0:17$/.test(text.trim()), `Mark in / Mark out wrote the cut (${JSON.stringify(text)})`)
  await gm.fill('.st-edit [name="cutsText"]', text.trim() + ' Spin\n0:30-0:33 Finale')
  await shot(gm, '4-panel-editor-preview')
  await gm.click('[data-act="save-play"]')
  await wait(500)
  const lib = await gm.evaluate(() => game.settings.get('vtm-chronicle-stage', 'library').items)
  ok(lib.length === 1 && lib[0].cuts.length === 2 && lib[0].cuts[0].label === 'Spin' && lib[0].performerId === 'velvet', 'routine saved with its cuts')
  await player.waitForSelector('.vs-window:not(.vs-preview) video')
  await wait(2300)
  const pt = await videoTime(player)
  ok(pt >= 12 && pt < 17, `saved routine plays its first cut for the player (at ${pt.toFixed(2)})`)
  ok(await gm.evaluate(() => document.querySelectorAll('.st-cutlist li').length) === 2, 'the panel lists the cuts on stage')
  await gm.click('.st-cutlist button[data-cut="1"]')
  await wait(1200)
  const pj = await videoTime(player)
  ok(pj >= 30 && pj < 33, `clicking a cut jumps everyone there (at ${pj.toFixed(2)})`)
  await shot(gm, '5-panel-now-on-stage')

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  console.log(`\n${passed} passed`)
} finally {
  await browser.close()
  server.close()
  fs.rmSync(FX, { recursive: true, force: true })
}

function window_duck (list) { return list.includes(0.2) }
