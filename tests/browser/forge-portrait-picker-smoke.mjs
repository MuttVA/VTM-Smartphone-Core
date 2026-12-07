// Forge 0.48.2: Browse SPC portraits opens Core 0.8's portrait picker docked to the Forge window.
// Browser smoke test with stand-ins, not Foundry. Run: node tests/browser/forge-portrait-picker-smoke.mjs
import { createRequire } from 'node:module'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (rel === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><link rel=stylesheet href="/vtm-chronicle-core/styles/chronicle-ui.css"><body><div class="application" id="fw" style="position:fixed;left:10px;top:10px;width:500px;height:600px"><div id="tab"></div></div></body>') }
  const p = path.join(ROOT, rel); if (!fs.existsSync(p)) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'Content-Type': rel.endsWith('.js') ? 'text/javascript' : rel.endsWith('.css') ? 'text/css' : 'application/octet-stream' }); fs.createReadStream(p).pipe(res)
}).listen(0)
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1400, height: 800 } })
const errs = []; page.on('pageerror', e => errs.push(e.message))
await page.goto(`http://127.0.0.1:${server.address().port}/`)
const r = await page.evaluate(async () => {
  window.foundry = { utils: { escapeHTML: s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`) }, applications: { apps: { FilePicker: { implementation: { browse: async () => ({ files: ['tokenizer/npc-images/SPCs/a.png', 'tokenizer/npc-images/SPCs/b.png'], dirs: [] }) } } } } }
  window.ui = { notifications: { info () {}, warn () {} } }
  const { Portraits } = await import('/vtm-chronicle-core/scripts/portraits.js')
  window.game = { user: { isGM: true }, actors: [], scenes: [], settings: { get: () => null }, modules: new Map([['vtm-chronicle-core', { active: true, api: { portraits: Portraits } }]]) }
  const P = await import('/vtm-chronicle-forge/scripts/portrait.js')
  const state = { attachments: [] }
  const tab = document.querySelector('#tab')
  const redraw = () => { tab.innerHTML = P.portraitPanel(state); wire() }
  const handlers = []
  const on = (sel, fn, ev = 'click') => handlers.push([sel, fn, ev])
  P.bindPortrait(state, on, redraw)
  const wire = () => { for (const [sel, fn, ev] of handlers) tab.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(e, n))) }
  redraw()
  const hasCheck = !!tab.querySelector('[data-portrait-toai]')
  tab.querySelector('[data-act="portrait-browse"]').click()
  await new Promise(r => setTimeout(r, 500))
  const opened = !!document.querySelector('.vtmc-pk .vtmc-pk-tile'); if (!opened) return { dbg: document.body.innerHTML.slice(0, 1500) }
  const side = document.querySelector('.vtmc-pk')?.dataset.side
  document.querySelector('.vtmc-pk .vtmc-pk-tile').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await new Promise(r => setTimeout(r, 300))
  return { hasCheck, opened, side, picked: state.portraitPath, closed: !document.querySelector('.vtmc-pk'), inline: !!tab.querySelector('.vtm-forge-gallery') }
})
const ok = r.hasCheck && r.opened && r.side === 'right' && /SPCs\/[ab]\.png$/.test(r.picked ?? '') && r.closed && !r.inline && !errs.length
console.log(ok ? 'forge portrait picker smoke: ok' : `forge portrait picker smoke: FAILED ${JSON.stringify(r)} ${errs}`)
if (!ok) process.exitCode = 1
await b.close(); server.close()
