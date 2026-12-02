// Browser smoke test for Phone: Contacts 0.14.0 with Foundry stand-ins (contacts.html). Not a Foundry test.
// Run from the repo root: node tests/browser/contacts-smoke.mjs   (SHOTS=<dir> saves screenshots)
// Needs Playwright with Chromium, and the handlebars npm package somewhere Node can resolve it
// (or HANDLEBARS=/path/to/handlebars.min.js).
import { createRequire } from 'node:module'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const HB = process.env.HANDLEBARS || require.resolve('handlebars/dist/handlebars.min.js', { paths: [ROOT, process.cwd(), ...(process.env.NODE_PATH ?? '').split(':').filter(Boolean)] })
let FA = ''
try { FA = path.dirname(require.resolve('@fortawesome/fontawesome-free/package.json', { paths: [ROOT, process.cwd(), ...(process.env.NODE_PATH ?? '').split(':').filter(Boolean)] })) } catch {} // icons are optional
const SHOTS = process.env.SHOTS || ''
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.hbs': 'text/plain', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf' }

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (rel === '/__handlebars.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return fs.createReadStream(HB).pipe(res) }
  const base = rel.startsWith('/__fa/') && FA ? FA : ROOT
  if (base === FA) rel = rel.slice(5)
  rel = rel.replace(/^.*?\/modules\//, '/')
  const p = path.join(base, rel)
  if (!p.startsWith(base) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] ?? 'application/octet-stream' })
  fs.createReadStream(p).pipe(res)
}).listen(0)
const PORT = server.address().port

const browser = await chromium.launch()
const errors = []
const shot = async (p, name) => { if (SHOTS) await p.locator('#vtm-phone-frame').screenshot({ path: `${SHOTS}/${name}.png` }) }
try {
  const p = await browser.newPage({ viewport: { width: 400, height: 760 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  p.on('pageerror', e => errors.push(e.message))
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await p.goto(`http://127.0.0.1:${PORT}/tests/browser/contacts.html`)
  await p.waitForFunction(() => window.READY === true)
  await p.waitForTimeout(300)

  // --- Contacts tab
  assert.deepEqual(await p.locator('.vcx-letter').allTextContents(), ['C', 'D', 'J', 'L', 'S'], 'A-Z sections')
  assert.equal(await p.locator('.vcx-fav').count(), 2, 'favourites from Contacts and from Calls both show')
  assert.match(await p.locator('.vcx-me').textContent(), /Viv/, 'my card shows my nickname')
  assert.match(await p.locator('.vcx-row[data-contact-id="c3"] .vcx-row-sub').textContent(), /Informant · Desert Rose Anarchs/, 'title and group under the name')
  assert.equal((await p.locator('.vcx-row[data-contact-id="c3"] .vcx-unread').textContent()).trim(), '2', 'unread texts badge')
  assert.equal((await p.locator('.vcx-seg-dot').textContent()).trim(), '2', 'unread total on the Recent tab')
  await shot(p, '1-contacts')

  // search filters without losing focus
  await p.fill('.vcx-search-input', 'fremont')
  assert.equal(await p.locator('.vcx-section .vcx-row:not(.hidden)').count(), 1, 'search hits notes')
  assert.ok(await p.evaluate(() => document.activeElement?.classList.contains('vcx-search-input')))
  await p.fill('.vcx-search-input', 'zzz')
  assert.ok(await p.locator('.vcx-no-match:not(.hidden)').count(), 'no match message')
  await p.fill('.vcx-search-input', '')

  // --- Recent tab
  await p.click('[data-action="tab"][data-tab="recent"]')
  const names = await p.locator('.vcx-recent .vcx-row-name').allTextContents()
  assert.deepEqual(names, ['Lucky Lou', 'Crane', 'Unknown', 'Mari', 'Dom'], 'one row per person, newest first; a stranger who called stays Unknown; someone I texted shows their own nickname')
  assert.ok(await p.locator('.vcx-recent.is-missed').count() === 1, 'missed call marked')
  assert.ok(await p.locator('.vcx-recent:has-text("Mari") [data-action="prefill-add"]').count() === 1, 'a non-contact I can see can be saved')
  assert.ok(await p.locator('.vcx-recent:has-text("Unknown") [data-action="prefill-add"]').count() === 0, 'an unknown caller cannot be saved')
  await shot(p, '2-recent')

  await p.click('.vcx-recent:has-text("Mari") [data-action="prefill-add"]')
  assert.equal(await p.inputValue('.vcx-add-form [name="name"]'), 'Mari')
  assert.equal(await p.inputValue('.vcx-add-form [name="actorId"]'), 'a2')
  await shot(p, '3-add')
  await p.click('.vcx-add-form [type="submit"]')
  await p.waitForTimeout(100)
  assert.ok(await p.evaluate(() => game.user.flags['vtm-chronicle-phone-contacts'].contacts.some(c => c.actorId === 'a2' && c.name === 'Mari')), 'saved')

  // --- Groups tab
  await p.click('[data-action="tab"][data-tab="groups"]')
  assert.deepEqual(await p.locator('.vcx-group-name').allTextContents(), ['The Neon Saints', 'Desert Rose Anarchs'], 'my coterie first; the hidden council is left out')
  assert.equal(await p.locator('.vcx-group[data-group-id="g1"] .vcx-row').count(), 3, 'my coterie lists the other three members')
  await shot(p, '4-groups')

  // --- contact card
  await p.click('[data-action="tab"][data-tab="contacts"]')
  await p.click('.vcx-row[data-contact-id="c1"]')
  await p.waitForSelector('.vcx-card-screen')
  assert.match(await p.locator('.vcx-hero-titles').textContent(), /Sire · Mentor/)
  assert.match(await p.locator('.vcx-hero-last').textContent(), /Outgoing call yesterday/i)
  assert.ok(await p.locator('.vcx-star.is-on').count(), 'favourite star on')
  await shot(p, '5-card')
  await p.click('[data-action="toggle-favorite"]')
  await p.waitForTimeout(100)
  assert.ok(await p.evaluate(() => !game.user.flags['vtm-chronicle-phone-contacts'].favorites.includes('a1')), 'unstarred')
  await p.click('[data-action="toggle-edit"]')
  await p.click('[data-action="ask-delete"]')
  await shot(p, '6-edit-delete')
  await p.click('[data-action="cancel-delete"]')
  await p.fill('.vcx-edit-name', 'Dominic')
  await p.click('[data-action="save-contact"]')
  await p.waitForTimeout(100)
  assert.equal(await p.locator('.vcx-hero-name').textContent(), 'Dominic')
  await p.click('[data-action="switch-relationship-tab"][data-tab="bond"]')
  await shot(p, '7-bond')
  await p.click('[data-action="message"]')
  assert.deepEqual(await p.evaluate(() => window.OPENED), { id: 'vtm-chronicle-phone-messages', params: { actorId: 'a1' } })

  assert.deepEqual(errors, [], 'no page errors')
  console.log('contacts smoke: all checks passed')
} finally {
  await browser.close()
  server.close()
}
