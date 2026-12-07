// Calls 0.9: phone numbers, dialing by hand, numbers nobody has, caller ID, the Storyteller's Lines tab
// and wiretaps. Browser smoke test with Foundry stand-ins (phone-shell.html). Not a Foundry test.
// Run from the repo root:  node tests/browser/calls-numbers-smoke.mjs   (SHOTS=<dir> saves screenshots)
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
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.hbs': 'text/plain', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.png': 'image/png' }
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
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; console.log('ok  ', msg) }
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); passed++; console.log('ok  ', msg) }
const settle = (page, ms = 400) => page.waitForTimeout(ms)
const F = '#vtm-phone-frame'
const shot = async (page, name) => { if (SHOTS) await page.locator(`${F}:not(.hidden)`).last().screenshot({ path: `${SHOTS}/${name}.png` }) }
const CALLS = 'vtm-chronicle-phone-calls'

async function boot (as = 'player') {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort())
  await page.goto(`http://127.0.0.1:${PORT}/tests/browser/phone-shell.html?as=${as}&apps=vtm-chronicle-phone-contacts,vtm-chronicle-phone-messages,vtm-chronicle-phone-calls`)
  await page.waitForFunction(() => window.READY === true, null, { timeout: 15000 })
  await page.evaluate(async (CALLS) => {
    game.users.activeGM = game.users.find(u => u.isGM)
    game.settings.register('core', 'globalInterfaceVolume', { default: 0.5 })
    // Count noise bursts (the tap click) and tones.
    window.BURSTS = 0
    const proto = (window.AudioContext || window.webkitAudioContext).prototype
    const orig = proto.createBufferSource
    proto.createBufferSource = function () { window.BURSTS++; return orig.call(this) }
    // The Storyteller's client makes the store at ready; a player's waits for it.
    const seed = { isCallStore: true, calls: {}, groupCalls: {}, numbers: { me: '7025550100', a1: '7025550111', a2: '7255550122' } }
    const existing = game.journal.find(j => j.flags?.[CALLS]?.isCallStore)
    if (existing) existing.flags[CALLS] = seed
    else await JournalEntry.create({ name: 'Chronicle Calls', flags: { [CALLS]: seed } })
    game.users.find(u => !u.isGM).flags['vtm-chronicle-phone-contacts'] = { contacts: [{ id: 'c1', name: 'Dom', actorId: 'a1', notes: '' }] }
  }, CALLS)
  return page
}
const store = (p) => p.evaluate((CALLS) => game.journal.find(j => j.flags?.[CALLS]?.isCallStore).flags[CALLS], CALLS)
const dial = async (p, digits) => { for (const d of digits) await p.click(`${F} [data-digit="${d}"]`) }
const openCalls = async (p, params = null) => { await p.evaluate(({ CALLS, params }) => PHONE.mainView.openApp(CALLS, params), { CALLS, params }); await settle(p) }

try {
  // ------------------------------------------------------------------ player
  const p = await boot('player')
  await p.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow() })
  await openCalls(p)
  eq(await p.getAttribute(`${F} .vtm-calls-keypad-display`, 'data-mine'), 'My number (702) 555-0100', 'keypad shows my own number until I type')
  await shot(p, '0-keypad')
  ok(!(await p.locator(`${F} [data-tab="lines"]`).count()), 'players have no Lines tab')

  await dial(p, '5550111')
  eq((await p.textContent(`${F} .vtm-calls-dial-entry`)).trim(), 'Dom', 'seven digits find a saved contact by their 702 number')
  eq((await p.textContent(`${F} .vtm-calls-keypad-display`)).trim(), '555-0111', 'typed digits are formatted')
  await shot(p, '1-keypad-dialing')
  await p.click(`${F} [data-action="place-call"]`)
  await settle(p)
  eq((await p.textContent(`${F} .vtm-calls-name`)).trim(), 'Dom', 'call screen: contact name')
  eq((await p.textContent(`${F} .vtm-calls-number`)).trim(), '(702) 555-0111', 'call screen: their number under the name')
  await shot(p, '2-calling-contact')
  await p.click(`${F} [data-action="decline-call"]`)
  await settle(p)

  await openCalls(p)
  await dial(p, '7255550122')
  eq((await p.textContent(`${F} .vtm-calls-dial-entry`)).trim(), '(725) 555-0122', 'a number that is not a contact stays a number')
  await p.click(`${F} [data-action="place-call"]`)
  await settle(p)
  eq((await p.textContent(`${F} .vtm-calls-name`)).trim(), '(725) 555-0122', 'calling a stranger by number shows the number, not their name')
  ok(!(await p.locator(`${F} .vtm-calls-number`).count()), 'no doubled number line')
  let s = await store(p)
  let c = Object.values(s.calls).find(x => x.calleeActorId === 'a2')
  eq(c.calleeNumber, '7255550122', 'the call remembers the number dialed')
  await p.click(`${F} [data-action="decline-call"]`)
  await settle(p)

  await openCalls(p)
  await dial(p, '7025551234')
  ok(!(await p.locator(`${F} [data-action="place-call"].is-disabled`).count()), 'a full number nobody has can still be dialed')
  await p.click(`${F} [data-action="place-call"]`)
  await settle(p)
  s = await store(p)
  c = Object.values(s.calls).find(x => !x.calleeActorId)
  ok(c && c.status === 'ringing' && c.calleeNumber === '7025551234', 'a number nobody has rings (for the Storyteller)')
  eq((await p.textContent(`${F} .vtm-calls-name`)).trim(), '(702) 555-1234', 'caller sees the number ringing')
  await p.click(`${F} [data-action="decline-call"]`)
  await settle(p)

  await p.evaluate(() => game.settings.set('vtm-chronicle-phone-calls', 'unlistedNumbers', 'notInService'))
  await openCalls(p)
  await dial(p, '7025554321')
  await p.click(`${F} [data-action="place-call"]`)
  await settle(p)
  const log = await p.evaluate(() => LOG.map(x => x[1]))
  ok(log.some(m => /not in service/.test(m)), 'Not in service setting: the caller is told straight away')
  s = await store(p)
  ok(Object.values(s.calls).some(x => x.calleeNumber === '7025554321' && x.notInService), 'logged as not in service')
  await p.evaluate(() => game.settings.set('vtm-chronicle-phone-calls', 'unlistedNumbers', 'gm'))

  await openCalls(p)
  await p.click(`${F} [data-tab="recents"]`)
  await settle(p)
  const recents = await p.$$eval(`${F} .vtm-calls-row .vtm-phone-item-title`, els => els.map(e => e.textContent.trim()))
  ok(recents.includes('(702) 555-1234') && recents.includes('(725) 555-0122') && recents.includes('Dom'), 'Recents show numbers for strangers and names for contacts')
  const sub = await p.$$eval(`${F} .vtm-calls-row .vtm-phone-item-subtitle`, els => els.map(e => e.textContent.trim()))
  ok(sub.includes('Not in service'), 'Recents say Not in service')
  await shot(p, '3-recents')

  // Incoming from a stranger: caller ID shows their number; hidden caller ID shows No Caller ID.
  const ring = (from) => p.evaluate(async ({ CALLS, from }) => {
    const j = game.journal.find(x => x.flags?.[CALLS]?.isCallStore)
    const id = 'in' + Math.random().toString(36).slice(2, 8)
    await j.update({ [`flags.${CALLS}.calls.${id}`]: { id, callerActorId: from, calleeActorId: 'me', callerUserId: 'G1', status: 'ringing', startedAt: Date.now(), connectedAt: null, endedAt: null } })
    return id
  }, { CALLS, from })
  const end = (id, status = 'declined') => p.evaluate(async ({ CALLS, id, status }) => {
    const j = game.journal.find(x => x.flags?.[CALLS]?.isCallStore)
    await j.update({ [`flags.${CALLS}.calls.${id}.status`]: status, [`flags.${CALLS}.calls.${id}.endedAt`]: Date.now() })
  }, { CALLS, id, status })
  let id = await ring('a2')
  await openCalls(p)
  eq((await p.textContent(`${F} .vtm-calls-name`)).trim(), '(725) 555-0122', 'incoming stranger: caller ID shows their number')
  await shot(p, '4-incoming-stranger')
  await end(id)
  await p.evaluate(async (CALLS) => { const j = game.journal.find(x => x.flags?.[CALLS]?.isCallStore); await j.update({ [`flags.${CALLS}.lines.a2`]: { hideId: true } }) }, CALLS)
  id = await ring('a2')
  await openCalls(p)
  eq((await p.textContent(`${F} .vtm-calls-name`)).trim(), 'No Caller ID', 'hidden caller ID shows No Caller ID')
  ok(!(await p.locator(`${F} .vtm-calls-number`).count()), 'and no number under it')
  await end(id)

  // A tapped line clicks when the call connects.
  await p.evaluate(async (CALLS) => { const j = game.journal.find(x => x.flags?.[CALLS]?.isCallStore); await j.update({ [`flags.${CALLS}.lines.me`]: { tapped: true, by: 'FBI' } }) }, CALLS)
  id = await ring('a1')
  await openCalls(p)
  const before = await p.evaluate(() => BURSTS)
  await p.evaluate(async ({ CALLS, id }) => { const j = game.journal.find(x => x.flags?.[CALLS]?.isCallStore); await j.update({ [`flags.${CALLS}.calls.${id}.status`]: 'active', [`flags.${CALLS}.calls.${id}.connectedAt`]: Date.now() }) }, { CALLS, id })
  await settle(p)
  ok((await p.evaluate(() => BURSTS)) - before >= 3, 'tapped line: the player hears the faint click on connect')
  await end(id, 'ended')
  await p.evaluate(() => game.settings.set('vtm-chronicle-phone-calls', 'tapClue', 'none'))
  id = await ring('a1')
  const before2 = await p.evaluate(() => BURSTS)
  await p.evaluate(async ({ CALLS, id }) => { const j = game.journal.find(x => x.flags?.[CALLS]?.isCallStore); await j.update({ [`flags.${CALLS}.calls.${id}.status`]: 'active', [`flags.${CALLS}.calls.${id}.connectedAt`]: Date.now() }) }, { CALLS, id })
  await settle(p)
  eq((await p.evaluate(() => BURSTS)) - before2, 0, 'Silent setting: no click')
  await end(id, 'ended')
  ok(!(await store(p)).taplog, 'players never write the wiretap log')

  // --------------------------------------------------------------------- GM
  const g = await boot('gm')
  await g.evaluate(async () => { await PHONE.open(); await PHONE.mainView.unlockAndShow() })
  await g.evaluate(() => Hooks.callAll('createActor'))
  await settle(g, 900)
  s = await store(g)
  ok(/^(702|725)555\d{4}$/.test(s.numbers.a3) && s.numbers.me === '7025550100', 'the lead GM gives numbers to characters without one, keeping the rest')
  await openCalls(g)
  ok(await g.locator(`${F} [data-tab="lines"]`).count(), 'the Storyteller has a Lines tab')
  await g.click(`${F} [data-tab="lines"]`)
  await settle(g)
  eq(await g.locator(`${F} .vtm-calls-line`).count(), 4, 'every character with a number is listed')
  await g.click(`${F} .vtm-calls-line [data-action="line-tap"][data-actor-id="a1"]`)
  await settle(g)
  s = await store(g)
  ok(s.lines.a1.tapped && s.lines.a1.since, 'tap a line')
  await g.fill(`${F} [data-action="line-by"][data-actor-id="a1"]`, 'Second Inquisition')
  await g.press(`${F} [data-action="line-by"][data-actor-id="a1"]`, 'Enter')
  await settle(g)
  eq((await store(g)).lines.a1.by, 'Second Inquisition', 'who is listening is saved')
  await g.fill(`${F} [data-action="line-number"][data-actor-id="a3"]`, '702-555-0111')
  await g.press(`${F} [data-action="line-number"][data-actor-id="a3"]`, 'Enter')
  await settle(g)
  ok((await g.evaluate(() => LOG.map(x => x[1]))).some(m => /already has that number/.test(m)), 'a taken number is refused')
  await g.fill(`${F} [data-action="line-number"][data-actor-id="a3"]`, '555-7777')
  await g.press(`${F} [data-action="line-number"][data-actor-id="a3"]`, 'Enter')
  await settle(g)
  eq((await store(g)).numbers.a3, '7025557777', 'a new number is saved (seven digits become 702)')
  await g.fill(`${F} [data-action="lines-search"]`, 'dom')
  await settle(g, 200)
  eq(await g.locator(`${F} .vtm-calls-line:not(.hidden)`).count(), 1, 'search narrows the list')
  await g.fill(`${F} [data-action="lines-search"]`, '')
  await settle(g, 200)
  await shot(g, '5-lines-tab')

  // A call on the tapped line ends: it lands in the wiretap log.
  await g.evaluate(async (CALLS) => {
    const j = game.journal.find(x => x.flags?.[CALLS]?.isCallStore)
    const t0 = Date.now()
    await j.update({ [`flags.${CALLS}.calls.w1`]: { id: 'w1', callerActorId: 'me', calleeActorId: 'a1', callerUserId: 'U1', status: 'ringing', startedAt: t0, connectedAt: null, endedAt: null } })
    await j.update({ [`flags.${CALLS}.calls.w1.status`]: 'active', [`flags.${CALLS}.calls.w1.connectedAt`]: t0 - 125000 })
    await j.update({ [`flags.${CALLS}.calls.w1.status`]: 'ended', [`flags.${CALLS}.calls.w1.endedAt`]: t0 })
    await j.update({ [`flags.${CALLS}.voicemails.v1`]: { id: 'v1', fromActorId: 'a2', toActorId: 'a1', fromUserId: 'U1', text: 'Meet me at the Fremont lot.', at: t0, heard: false } })
  }, CALLS)
  await settle(g, 600)
  s = await store(g)
  const entries = Object.values(s.taplog ?? {})
  ok(entries.some(e => e.kind === 'call' && e.from === 'Vivienne Sol' && e.to === 'Dominic Reyes' && e.duration === 125000 && e.by === 'Second Inquisition'), 'a call on a tapped line is logged with who, how long and who listened')
  ok(entries.some(e => e.kind === 'voicemail' && /Fremont/.test(e.text)), 'a voicemail on a tapped line is logged with its words')
  ok((await g.evaluate(() => LOG.map(x => x[1]))).some(m => /Wiretap: Vivienne Sol is on the phone with Dominic Reyes/.test(m)), 'the Storyteller is told live when a tapped call connects')
  await g.click(`${F} [data-action="lines-view"][data-view="log"]`)
  await settle(g)
  eq(await g.locator(`${F} .vtm-calls-taplog-row`).count(), 2, 'the wiretap log lists them')
  ok((await g.textContent(`${F} .vtm-calls-taplog`)).includes('2:05'), 'with the call length')
  await shot(g, '6-wiretap-log')

  // A number nobody has rings the Storyteller.
  await g.evaluate(async (CALLS) => {
    const j = game.journal.find(x => x.flags?.[CALLS]?.isCallStore)
    await j.update({ [`flags.${CALLS}.calls.u1`]: { id: 'u1', callerActorId: 'me', calleeActorId: null, calleeNumber: '7025559876', callerUserId: 'U1', status: 'ringing', startedAt: Date.now(), connectedAt: null, endedAt: null } })
  }, CALLS)
  await settle(g, 600)
  ok(await g.locator(`${F} .vtm-calls-unlisted`).isVisible(), 'the Storyteller\'s phone opens on the unlisted number')
  eq((await g.textContent(`${F} .vtm-calls-unlisted .vtm-calls-name`)).trim(), '(702) 555-9876', 'showing the number dialed')
  ok((await g.textContent(`${F} .vtm-calls-unlisted-caller`)).includes('Vivienne Sol'), 'and who is calling')
  await shot(g, '7-unlisted-ringing')
  await g.selectOption(`${F} [name="answerAs"]`, 'a3')
  await g.click(`${F} [data-action="unlisted-answer"]`)
  await settle(g)
  s = await store(g)
  ok(s.calls.u1.status === 'active' && s.calls.u1.calleeActorId === 'a3', 'answered as the chosen character')
  eq(s.numbers.a3, '7025559876', 'and the number is theirs from now on')
  ok(await g.locator(`${F} .vtm-calls-timer`).isVisible(), 'the Storyteller is now on the call as them')
  await g.click(`${F} [data-action="end-call"]`)
  await settle(g)

  await g.evaluate(async (CALLS) => {
    const j = game.journal.find(x => x.flags?.[CALLS]?.isCallStore)
    await j.update({ [`flags.${CALLS}.calls.u2`]: { id: 'u2', callerActorId: 'me', calleeActorId: null, calleeNumber: '7025550000', callerUserId: 'U1', status: 'ringing', startedAt: Date.now(), connectedAt: null, endedAt: null } })
  }, CALLS)
  await settle(g, 600)
  await g.click(`${F} [data-action="unlisted-reject"]`)
  await settle(g)
  s = await store(g)
  ok(s.calls.u2.status === 'missed' && s.calls.u2.notInService, '"Not in service" ends it for the caller')

  // Sideways
  await openCalls(g, { tab: 'lines' })
  await g.click(`${F} [data-action="phone-rotate"]`).catch(() => {})
  await settle(g, 700)
  await g.click(`${F} [data-tab="lines"]`).catch(() => {})
  await settle(g)
  await shot(g, '8-lines-wide')

  const api = await g.evaluate(async () => { const a = game.modules.get('vtm-chronicle-phone-calls').api; return { n: a.numberOf('a1'), f: a.findByNumber('555-0111'), t: a.isTapped('a1') } })
  eq(api, { n: '(702) 555-0111', f: 'a1', t: true }, 'api: numberOf, findByNumber, isTapped')

  const pageErrors = [...errors, ...(await p.evaluate(() => ERRORS)), ...(await g.evaluate(() => ERRORS))]
  eq(pageErrors, [], 'no page errors')
  console.log(`all passed (${passed})`)
} finally {
  await browser.close()
  server.close()
}
