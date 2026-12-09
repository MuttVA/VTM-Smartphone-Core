// Forge 0.50.0: the Instruction presets card with presets per area. Browser smoke test with
// stand-ins, not Foundry. Run: node tests/browser/forge-presets-card-smoke.mjs [shot.png]
import { createRequire } from 'node:module'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (rel === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><link rel=stylesheet href="/vtm-chronicle-core/styles/chronicle-ui.css"><link rel=stylesheet href="/vtm-chronicle-forge/styles/forge.css"><link rel=stylesheet href="/vtm-chronicle-forge/styles/forge-memory.css"><body style="background:#111;color:#ddd"><div id="vtm-forge-app" class="vtmc-window" style="width:760px;padding:12px"><div id="tab"></div></div></body>') }
  const p = path.join(ROOT, rel); if (!fs.existsSync(p)) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'Content-Type': rel.endsWith('.js') ? 'text/javascript' : rel.endsWith('.css') ? 'text/css' : 'application/octet-stream' }); fs.createReadStream(p).pipe(res)
}).listen(0)
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 800, height: 1400 } })
const errs = []; page.on('pageerror', e => errs.push(e.message))
await page.goto(`http://127.0.0.1:${server.address().port}/`)
const r = await page.evaluate(async () => {
  const store = new Map([['vtm-chronicle-forge.presets', JSON.stringify([{ id: 'mine', name: 'My own preset', main: 'MY VOICE' }])], ['vtm-chronicle-forge.activePreset', 'mine']])
  window.foundry = { utils: { escapeHTML: s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`) }, applications: { api: { DialogV2: { confirm: async () => true } } } }
  window.game = { user: { isGM: true }, settings: { register () {}, get: (m, k) => { const v = store.get(`${m}.${k}`); if (v === undefined) throw new Error('unset'); return v }, set: async (m, k, v) => { store.set(`${m}.${k}`, v) } } }
  window.Hooks = { callAll () {} }
  const UI = await import('/vtm-chronicle-forge/scripts/presets-ui.js')
  const AI = await import('/vtm-chronicle-forge/scripts/ai.js')
  const tab = document.querySelector('#tab')
  const app = { st: {}, root: tab }
  const val = name => tab.querySelector(`[name="${name}"]`)?.value
  app.draw = async () => {
    tab.innerHTML = UI.presetsCard(app.st)
    const on = (sel, fn, ev = 'click') => tab.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(e, n)))
    UI.bindPresets(app, { on, val, saveConnection: async () => {} })
  }
  await app.draw()
  const wait = ms => new Promise(res => setTimeout(res, ms))
  const out = {}
  out.rowsBefore = tab.querySelectorAll('.vtm-forge-area-row').length
  out.defaultUses = tab.querySelector('[data-area="forge.spc"]').closest('.vtm-forge-area-row').querySelector('.vtm-forge-area-uses').textContent
  out.bgUses = tab.querySelector('[data-area="background"]').closest('.vtm-forge-area-row').querySelector('.vtm-forge-area-uses').textContent
  tab.querySelector('[data-act="preset-starters"]').click(); await wait(200)
  const map = JSON.parse(store.get('vtm-chronicle-forge.presetAreas'))
  const list = JSON.parse(store.get('vtm-chronicle-forge.presets'))
  out.presets = list.length
  out.keptDefault = store.get('vtm-chronicle-forge.activePreset') === 'mine'
  out.twitterIsStarter = list.find(p => p.id === map.twitter)?.name
  out.starterBtnGone = !tab.querySelector('[data-act="preset-starters"]')
  // what each area gets now
  out.twDm = AI.activePreset('twitter.dm')?.name
  out.spc = AI.activePreset('forge.spc')?.name
  out.cogm = AI.activePreset('forge.cogm')?.name
  out.bg = AI.activePreset('background.screenshot')
  // fold Twitter open and give DMs the default
  tab.querySelector('[data-area-fold="twitter"]').click(); await wait(100)
  out.subsShown = !!tab.querySelector('[data-area="twitter.dm"]')
  const dm = tab.querySelector('[data-area="twitter.dm"]'); dm.value = 'default'; dm.dispatchEvent(new Event('change')); await wait(200)
  out.twDmAfter = AI.activePreset('twitter.dm')?.name
  out.twCityAfter = AI.activePreset('twitter.city')?.name
  out.splitNote = tab.querySelector('[data-area="twitter"]').closest('.vtm-forge-area-row').textContent.includes('1 part set apart')
  // set SPCs to None
  const spc = tab.querySelector('[data-area="forge.spc"]'); spc.value = 'none'; spc.dispatchEvent(new Event('change')); await wait(200)
  out.spcNone = AI.activePreset('forge.spc')
  // peek at Bleedr (stand-in), then after a "real" request
  tab.querySelector('[data-area-peek="bleedr"]').click(); await wait(100)
  out.peekStandIn = tab.querySelector('.vtm-forge-area-peek')?.textContent.includes('stand-in')
  AI.rememberSent('bleedr.chat', [{ role: 'system', content: 'REAL BLEEDR SYSTEM' }, { role: 'user', content: 'REAL ASK' }])
  await app.draw()
  out.peekReal = tab.querySelector('.vtm-forge-area-peek')?.textContent.includes('REAL BLEEDR SYSTEM')
  // edit the house rules and save; usage line
  tab.querySelector('[name="houseAfter"]').value = 'HOUSE X'
  tab.querySelector('[data-act="house-save"]').click(); await wait(200)
  out.houseSaved = JSON.parse(store.get('vtm-chronicle-forge.houseRules')).after === 'HOUSE X'
  out.usage = AI.usageLine({ sent: 10, received: 5, preset: 'Twitter: Vegas after dark + house rules', area: 'Twitter · DMs' })
  out.usageNone = AI.usageLine({ sent: 10, received: 5, area: 'Background jobs · Reading a tweet screenshot' })
  // editing another preset keeps the first one's typed edits
  tab.querySelector('[name="presetMain"]').value = 'MY VOICE EDITED'
  const sel = tab.querySelector('[name="presetEdit"]'); sel.value = list.find(p => p.name.startsWith('Bleedr')).id; sel.dispatchEvent(new Event('change')); await wait(200)
  out.keptEdit = JSON.parse(store.get('vtm-chronicle-forge.presets')).find(p => p.id === 'mine').main === 'MY VOICE EDITED'
  out.editingBleedr = tab.querySelector('[name="presetName"]').value
  // unfold everything for the screenshot
  for (const id of ['forge.profile', 'deaddrop', 'background']) { tab.querySelector(`[data-area-fold="${id}"]`).click(); await wait(80) }
  return out
})
if (process.argv[2]) await page.locator('#vtm-forge-app').screenshot({ path: process.argv[2] })
const ok = r.rowsBefore >= 18 && /My own preset/.test(r.defaultUses) && r.bgUses === 'nothing' && r.presets === 8 && r.keptDefault && r.twitterIsStarter === 'Twitter: Vegas after dark' && r.starterBtnGone &&
  r.twDm === 'Twitter: Vegas after dark + house rules' && r.spc === 'Vegas by Night (sourcebook) + house rules' && r.cogm === 'My own preset + house rules' && r.bg === null &&
  r.subsShown && r.twDmAfter === 'My own preset + house rules' && r.twCityAfter === 'Twitter: Vegas after dark + house rules' && r.splitNote && r.spcNone === null &&
  r.peekStandIn && r.peekReal && r.houseSaved && /· Twitter · DMs · preset "Twitter: Vegas after dark \+ house rules"$/.test(r.usage) && /· no preset$/.test(r.usageNone) && r.keptEdit && r.editingBleedr === 'Bleedr: night swipes' && !errs.length
console.log(ok ? 'forge presets card smoke: ok' : `forge presets card smoke: FAILED ${JSON.stringify(r, null, 1)} ${errs}`)
if (!ok) process.exitCode = 1
await b.close(); server.close()
