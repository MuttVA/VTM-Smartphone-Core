// Browser smoke test for Phone: Notes 0.7.0 with Foundry and phone stand-ins (notes-stubs.js). Not a Foundry test.
// Run from the repo root: node tests/browser/notes-smoke.mjs   (SHOTS=dir for screenshots, FA=dir of @fortawesome/fontawesome-free for icons)
import { createRequire } from 'node:module'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)('playwright')

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const SHOTS = process.env.SHOTS || ''
const FA = process.env.FA || ''
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf' }
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let base = ROOT
  if (rel.startsWith('/fa/') && FA) { base = FA; rel = rel.slice(3) }
  // the app injects modules/<id>/styles/... relative to the page
  else if (rel.includes('/modules/')) rel = '/' + rel.split('/modules/')[1]
  const p = path.join(base, rel)
  if (!p.startsWith(base) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] ?? 'application/octet-stream' })
  fs.createReadStream(p).pipe(res)
}).listen(0)
const PORT = server.address().port

const browser = await chromium.launch()
const errors = []
const p = await browser.newPage({ viewport: { width: 340, height: 640 }, deviceScaleFactor: SHOTS ? 2 : 1 })
p.on('pageerror', e => errors.push(e.message))
p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
await p.goto(`http://127.0.0.1:${PORT}/tests/browser/notes.html`)
await p.waitForFunction(() => window.READY === true)
const shot = async (name) => { if (SHOTS) { await p.waitForTimeout(500); await p.locator('.frame').screenshot({ path: `${SHOTS}/${name}.png` }) } }
const flag = (doc, key, kind = 'USERS') => p.evaluate(([d, k, c]) => window[c].get(d).getFlag('vtm-chronicle-phone-notes', k), [doc, key, kind])
const open = (user, o) => p.evaluate(([u, o]) => window.openNotes(u, o), [user, o ?? {}])

try {
  /* ---- a player writes notes */
  await open('u1')
  assert.ok(await p.locator('.vn-empty').isVisible(), 'empty state')
  await p.click('[data-act="new"]')
  await p.waitForSelector('.vn-editable')
  await p.keyboard.type('Leads on the Baron')
  await p.keyboard.press('Enter')
  await p.keyboard.type('Talked to the valet at Caesars. He saw the car.')
  await p.keyboard.press('Enter')
  await p.click('[data-cmd="checklist"]')
  await p.keyboard.type('Ask Lou about the plates')
  await p.keyboard.press('Enter')
  await p.keyboard.type('Check the Strip cameras')
  await p.waitForTimeout(900)
  let notes = await flag('u1', 'notes')
  assert.equal(notes.length, 1)
  assert.match(notes[0].text, /vn-check/, 'checklist saved')
  assert.match(notes[0].text, /^<div>Leads on the Baron<\/div>/, 'first line is its own block (the title)')
  // tick the first checklist item
  const li = p.locator('.vn-editable ul.vn-check > li').first()
  const box = await li.boundingBox()
  await p.mouse.click(box.x + 8, box.y + 10)
  await p.waitForTimeout(900)
  notes = await flag('u1', 'notes')
  assert.match(notes[0].text, /data-done/, 'ticked item saved')
  await shot('1-editor')
  await p.click('[data-act="back"]')
  assert.equal(await p.locator('.vn-row-title').first().textContent(), 'Leads on the Baron')

  // a second note, a folder, a pin
  await p.click('[data-act="folder-new"]')
  await p.fill('.vn-sheet input[name="name"]', 'Clues')
  await p.click('.vn-sheet button[type="submit"]')
  assert.equal((await p.locator('.vn-chip.on').textContent()).trim().startsWith('Clues'), true, 'new folder is selected')
  await p.click('[data-act="new"]')
  await p.keyboard.type('Matchbook from the Golden Nugget')
  await p.click('[data-act="back"]')
  notes = await flag('u1', 'notes')
  assert.equal(notes.length, 2)
  assert.ok(notes[1].folder, 'note written inside a folder goes in it')
  assert.equal(await p.locator('.vn-row').count(), 1, 'folder shows only its notes')
  await p.click('[data-act="folder"][data-id="all"]')
  assert.equal(await p.locator('.vn-row').count(), 2)
  await p.locator('.vn-row').nth(1).hover()
  await p.locator('.vn-row').nth(1).locator('[data-act="pin"]').click()
  assert.equal(await p.locator('.vn-sec').first().textContent(), 'Pinned')
  await shot('2-list')

  // search
  await p.fill('[data-search]', 'valet')
  await p.waitForTimeout(250)
  assert.equal(await p.locator('.vn-row').count(), 1)
  assert.ok(await p.evaluate(() => document.activeElement?.matches('[data-search]')), 'search box keeps focus')
  await p.fill('[data-search]', 'prince')
  await p.waitForTimeout(250)
  assert.ok(await p.locator('.vn-empty').isVisible())
  await p.click('[data-act="clear-search"]')
  assert.equal(await p.locator('.vn-row').count(), 2)

  // delete + undo
  await p.locator('.vn-row').first().hover()
  await p.locator('.vn-row').first().locator('[data-act="delete"]').click()
  assert.equal(await p.locator('.vn-row').count(), 1)
  await shot('3-undo')
  await p.click('[data-act="undo"]')
  assert.equal(await p.locator('.vn-row').count(), 2, 'undo brings it back')

  // move to folder from the editor
  await p.locator('.vn-row', { hasText: 'Leads on the Baron' }).click()
  await p.click('[data-act="move"]')
  await p.locator('[data-act="move-to"]').last().click()
  notes = await flag('u1', 'notes')
  assert.ok(notes.every(n => n.folder), 'both notes in Clues now')
  await p.click('[data-act="back"]')

  /* ---- the Storyteller sends a handout */
  await open('gm')
  assert.ok(await p.locator('[data-act="folder"][data-id="sent"]').count(), 'GM has a Sent folder')
  assert.equal(await p.locator('[data-act="folder"][data-id="handouts"]').count(), 0, 'GM has no Handouts inbox')
  await p.click('[data-act="new"]')
  await p.keyboard.type('A note under the door')
  await p.keyboard.press('Enter')
  await p.keyboard.type('Stop asking about the Baron. Fremont, midnight. Come alone.')
  await p.click('[data-act="send"]')
  await p.click('[data-act="send-toggle"][data-id="u1"]')
  await p.click('[data-act="send-toggle"][data-id="u2"]')
  await p.fill('[data-send="from"]', 'Unknown number')
  await p.click('[data-act="send-img"]')
  await shot('4-send-sheet')
  await p.click('[data-act="send-go"]')
  const log = await p.evaluate(() => LOG.filter(l => l[0] === 'push'))
  assert.deepEqual(log.map(l => l[1]), ['u1', 'u2'])
  const h1 = (await flag('u1', 'handouts'))[0]
  assert.equal(h1.title, 'A note under the door')
  assert.doesNotMatch(h1.html, /A note under the door/, 'title is not repeated in the letter')
  assert.equal(h1.img, 'pics/c.svg')
  assert.equal(h1.from, 'Unknown number')
  assert.equal(await flag('u3', 'handouts'), undefined, 'Bri got nothing')
  await p.click('[data-act="back"]')
  await p.click('[data-act="folder"][data-id="sent"]')
  assert.equal(await p.locator('.vn-receipt.read').count(), 0)

  /* ---- the player reads it */
  const badge = await p.evaluate(() => PHONE.apps.get('vtm-chronicle-phone-notes').badge(USERS.get('u1'), null))
  assert.equal(badge, 1, 'unread badge')
  await open('u1', { params: { handout: h1.id } })
  await p.waitForSelector('.vn-letter')
  assert.ok((await flag('u1', 'handouts'))[0].readAt, 'opening marks it read')
  await shot('5-handout')
  await p.click('[data-act="keep"]')
  notes = await flag('u1', 'notes')
  assert.equal(notes.length, 3)
  assert.ok(notes[2].fromHandout)
  await p.click('[data-act="back"]')

  // the GM sees the receipt, then unsends
  await open('gm')
  await p.click('[data-act="folder"][data-id="sent"]')
  assert.equal(await p.locator('.vn-receipt.read').count(), 1)
  await shot('6-sent')
  await p.locator('.vn-row-sent [data-act="unsend"]').click()
  assert.equal((await flag('u2', 'handouts')).length, 0, 'unsent from Gumi')

  /* ---- a journal entry sent from the sidebar */
  const opts = []
  await p.evaluate(() => { const o = []; Hooks.call('getJournalEntryContextOptions', null, o); window.OPTS = o })
  assert.equal(await p.evaluate(() => OPTS.length), 1)
  await p.evaluate(async () => {
    const li = document.createElement('li'); li.dataset.entryId = 'J1'
    OPTS[0].callback(li)
    await new Promise(r => setTimeout(r, 200))
  })
  const h3 = (await flag('u3', 'handouts'))[0]
  assert.equal(h3.title, 'Torn matchbook')
  assert.equal(h3.img, 'pics/b.svg')
  assert.match(h3.html, /Ask for Lou\./, '@UUID link keeps its label')
  await open('u3')
  await p.click('[data-act="folder"][data-id="handouts"]')
  await shot('7-handouts-list')

  /* ---- an NPC phone keeps its own notes and signs as the NPC */
  await open('gm', { npc: true })
  await p.click('[data-act="new"]')
  await p.keyboard.type('Owe the Nosferatu one')
  await p.click('[data-act="send"]')
  assert.equal(await p.inputValue('[data-send="from"]'), 'Lou Fontaine')
  await p.click('[data-act="sheet-close"]')
  await p.click('[data-act="back"]')
  assert.equal((await flag('npc1', 'notes', 'ACTORS')).length, 1)

  assert.deepEqual(errors, [])
  console.log('notes-smoke: all passed')
} finally {
  await browser.close()
  server.close()
}
