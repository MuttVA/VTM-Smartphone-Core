// Soundboard smoke test in a mocked Foundry: node tests/browser/soundboard-smoke.cjs <screenshot dir>. The repo is served from disk through a Playwright route.
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')
const ROOT = path.resolve(__dirname, '../..')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ogg': 'audio/ogg' }
;(async () => {
  const out = process.argv[2] || '.'
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
  const p = await b.newPage({ viewport: { width: 880, height: 700 } })
  await p.route('http://sb.test/**', (route) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(route.request().url()).pathname))
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'missing' })
    route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' })
  })
  const errs = []
  p.on('pageerror', e => errs.push(String(e)))
  p.on('console', m => { if (['error', 'warning'].includes(m.type())) errs.push(m.text()) })
  await p.goto('http://sb.test/tests/browser/soundboard.html')
  await p.waitForFunction(() => window.__ready, null, { timeout: 15000 })
  await p.screenshot({ path: `${out}/sb-1-streets.png` })
  await p.click('.sb-tab[data-tab="violence"]')
  await p.click('.sb-pad[data-pad="st-gun"]')
  await p.click('.sb-tab[data-tab="streets"]')
  await p.click('.sb-pad[data-pad="st-casino"]')
  await p.waitForTimeout(1500)
  console.log('after play', JSON.stringify(await p.evaluate(() => ({ sent: window.__sent, loops: game.settings.get('vtm-chronicle-soundboard', 'loops'), lit: [...document.querySelectorAll('.is-playing,.is-looping')].map(e => e.dataset.pad) }))))
  await p.screenshot({ path: `${out}/sb-2-playing.png` })
  await p.click('.sb-chip[data-user="p1"]')
  await p.click('.sb-pad[data-pad="st-horn"]')
  console.log('horn users', JSON.stringify((await p.evaluate(() => window.__sent.at(-1))).users))
  await p.click('.sb-pad[data-pad="st-sirens"]', { button: 'right' })
  await p.waitForTimeout(300)
  await p.screenshot({ path: `${out}/sb-3-editor.png` })
  await p.click('.sb-tab[data-tab="cues"]')
  await p.waitForTimeout(300)
  await p.screenshot({ path: `${out}/sb-4-cues.png` })
  await p.click('.sb-tab[data-tab="kindred"]')
  await p.click('[data-act="editing"]')
  await p.waitForTimeout(200)
  await p.screenshot({ path: `${out}/sb-5-arrange.png` })
  await p.click('[data-act="stop-all"]')
  console.log('after stop', JSON.stringify(await p.evaluate(() => ({ loops: game.settings.get('vtm-chronicle-soundboard', 'loops'), last: window.__sent.at(-1) }))))
  // Every starter file must decode.
  console.log('decode', JSON.stringify(await p.evaluate(async () => {
    const ctx = new AudioContext(); const bad = []
    const pads = game.modules.get('vtm-chronicle-soundboard').api.pads()
    for (const pad of pads) for (const f of pad.files) { try { await ctx.decodeAudioData(await (await fetch('/' + f.replace(/^modules\//, ''))).arrayBuffer()) } catch (e) { bad.push(f) } }
    return { files: pads.reduce((n, p) => n + p.files.length, 0), bad }
  })))
  console.log('errors', JSON.stringify(errs))
  await b.close()
})()
