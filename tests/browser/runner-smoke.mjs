// Browser smoke test for the Session Runner (Co-Storyteller 0.13.0) with Foundry stand-ins (runner.html)
// and a scripted AI service. Not a Foundry test. Run from the repo root: node tests/browser/runner-smoke.mjs
// (SHOTS=<dir> saves screenshots). Needs Playwright with Chromium.
import { createRequire } from 'node:module'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
let FA = ''
try { FA = path.dirname(require.resolve('@fortawesome/fontawesome-free/package.json', { paths: [ROOT, process.cwd(), ...(process.env.NODE_PATH ?? '').split(':').filter(Boolean)] })) } catch {}
const SHOTS = process.env.SHOTS || ''
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2' }

// forge-bridge.js is replaced: every export a harmless stand-in, with an AI connection pointing at this server
const bridgeNames = [...fs.readFileSync(path.join(ROOT, 'vtm-chronicle-costoryteller/scripts/forge-bridge.js'), 'utf8').matchAll(/export \{([^}]*)\}/g)].flatMap(m => m[1].split(',').map(x => x.trim().split(/\s+as\s+/).pop())).filter(Boolean)
const special = {
  FORGE_ID: "'vtm-chronicle-forge'",
  getConnection: "() => ({ baseUrl: location.origin + '/ai', apiKey: '', model: 'test-model', maxTokens: 0 })",
  isConfigured: '() => true',
  chronicleCity: "() => 'Las Vegas'",
  requestContext: "async () => ({ text: 'CHRONICLE MEMORY\\nLena Cruz is Marco\\'s ex-ghoul.', keys: [] })",
  presentNames: '() => []',
  castOfWorld: "() => [{ id: 'n1', name: 'Lena Cruz', bio: 'A fixer.' }]",
  extractJson: 'null',
  activePreset: '() => null',
  applyPreset: 'm => m',
  presetSampling: '() => ({})',
  presetReasoning: '() => ({})',
  presetIsEmpty: '() => true',
  usageLog: '[]',
  readUsage: '() => null',
  wantsCacheMarks: '() => false',
  withMotifRule: 'null',
  realNamesOn: '() => false',
  stripHtml: "s => String(s ?? '').replace(/<[^>]*>/g, '')",
  normalizeSession: 'x => x',
  TONE_NOTE: "''",
  MEMORY_PRECEDENCE: "''",
  withAttachments: 't => t',
  coteriesList: '() => []',
  addRecap: 'async r => { window.recaps = [...(window.recaps ?? []), r] }'
}
const bridge = bridgeNames.map(n => `export const ${n} = ${special[n] ?? '() => undefined'}`).join('\n') + "\nexport const forgeApi = () => ({ quickSpc: async ({ request }) => { window.quick = request; return { actor: window.makeSpc(request) } } })\n"

const OUTLINE = {
  title: 'Blood Money on Fremont',
  premise: 'Lena Cruz owes the Prince and is selling Marco out to pay.',
  intro: { readAloud: 'The neon of Fremont Street buzzes like a wasp nest.\n\nYour phone shows one missed call: Lena.', gmNotes: 'Lena is already compromised.', hook: 'Lena calls in a favour.', firstChoices: ['Call Lena back', 'Go to the Golden Gate'] },
  scenes: [{ id: 's1', title: 'The call', place: 'Golden Gate', goal: 'find Lena', stakes: 'Marco\'s boon', whatHappens: 'Lena waits at the bar.', rolls: ['Wits + Awareness 3: spot the tail'], ifTheyFail: 'The tail follows them.', leadsTo: 's2' }, { id: 's2', title: 'The cut', place: 'Desert road', goal: 'get the money' }],
  places: [{ name: 'Golden Gate', kind: 'casino', oneLine: 'the oldest casino downtown', mood: 'smoky, cramped', feeding: 'drunk gamblers' }, { name: 'Desert road', oneLine: 'US-95 north' }],
  spcs: [{ name: 'Lena Cruz', role: 'ghoul fixer', attitude: 'nervous', wants: 'out', voice: 'clipped, calls everyone "boss"', secret: 'sold Marco out', where: 'Golden Gate' }],
  missions: [{ title: 'Collect the cut', giver: 'Lena Cruz', objective: 'collect $40k', complications: ['cops'], reward: 'a minor boon' }],
  events: [{ title: 'Sirens', trigger: 'midnight', whatHappens: 'LVMPD raid', readAloud: 'Red and blue wash the street.' }],
  encounters: Array.from({ length: 10 }, (_, i) => ({ roll: i + 1, title: `Encounter ${i + 1}`, where: 'downtown', whatHappens: 'trouble', pool: 'Dex + Athletics 3' }))
}
const REPLIES = [
  [/session outline as JSON/, OUTLINE],
  [/have just arrived at/, { name: 'Golden Gate', kind: 'casino', readAloud: 'Cigarette smoke hangs under the low ceiling.\n\nA slot machine pays out somewhere.', short: 'The Gate again, smoke and bells.', senses: { sight: 'yellow light', sound: 'slots', smell: 'smoke', blood: 'a cut on a dealer\'s thumb, loud to Marco at Hunger 4' }, whoIsHere: [{ name: 'Lena Cruz', what: 'nursing a drink', hook: 'she called' }], details: [{ what: 'a man watching the door', notice: 'Wits + Awareness 3' }], feeding: { prey: 'drunk tourists', pool: 'Cha + Persuasion 3', risk: 'cameras' }, masquerade: 'cameras everywhere', trouble: 'security', exits: ['Fremont Street'], hooks: ['Lena'] }],
  [/branching dialogue/, { spc: 'Lena Cruz', attitude: 'nervous', appearance: 'Lena sits with her back to the wall.', opening: 'You\'re late, boss.', voice: 'clipped', wants: 'out', hides: 'the sellout', leverage: 'her brother', branches: [{ approach: 'Ask about the money', type: 'ask', roll: '', success: { says: 'It\'s handled.', reveals: 'it isn\'t' }, failure: {}, followUps: [{ approach: 'Push her', roll: 'Manipulation + Intimidation 3', success: { says: 'Okay, okay.', reveals: 'the Prince' }, failure: { says: 'Back off.', consequence: 'she bolts' } }] }, { approach: 'Dominate her', type: 'discipline', roll: 'Cha + Dominate 2', success: { says: 'The Prince has it.', reveals: 'everything' }, failure: { says: 'What are you—', consequence: 'Masquerade risk' } }], ifAttacked: 'she runs, Dex + Athletics 5', exitLine: 'I gotta go.' }],
  [/A player says or does/, { action: 'She looks at the door.', says: 'Fine. It\'s the Prince\'s money now.', reveals: 'the Prince took it', attitude: 'scared', roll: '', remember: 'Marco promised to keep her brother out of it', branches: [{ approach: 'Promise protection', roll: 'Cha + Persuasion 3', success: { says: 'You\'d do that?' }, failure: { says: 'Nobody can.' } }] }],
  [/encounter table came up|random encounter/, { title: 'The tail', readAloud: 'A man in a Raiders cap has been behind you for three blocks.', setup: 'He works for the Prince.', who: [{ name: 'Dwayne Hollis', what: 'ghoul', wants: 'report', pools: 'Dex + Firearms 5, Health 6' }], howItPlays: ['He follows', 'He calls in'], rolls: [{ what: 'shake him', pool: 'Dex + Streetwise 3', win: 'lost', fail: 'he calls' }], escalation: 'two more arrive', outs: ['talk', 'run'], tieIn: 'the Prince', aftermath: 'a witness' }],
  [/Something should happen|fires now/, { title: 'Sirens', readAloud: 'Red and blue wash the street.', whatChanged: 'LVMPD is on Fremont', whoReacts: [{ name: 'Lena Cruz', how: 'panics' }], gmMoves: ['raise Heat'], ifIgnored: 'arrests' }],
  [/Flesh out this mission|Give me a mission/, { title: 'Collect the cut', giver: 'Lena Cruz', pitch: 'Forty grand, boss. Tonight.', objective: 'collect $40k', where: 'Desert road', steps: ['meet', 'count'], complications: ['cops', 'Marco\'s Hunger'], twist: 'it\'s a setup', reward: 'a boon', failure: 'Heat', deadline: 'dawn' }],
  [/Write the recap/, '## Recap\nMarco met Lena at the Golden Gate.\n\n### Open threads\n- The Prince has the money.'],
  [/ready names for people/, { names: [{ name: 'Rosa Vega', vibe: 'cocktail waitress' }, { name: 'Dwight Ames', vibe: 'pit boss' }, { name: 'Kenji Mori', vibe: 'valet' }, { name: 'Tasha Boone', vibe: 'cop' }, { name: 'Lyle Price', vibe: 'loan shark' }] }],
  [/Beast watch for/, { howItShows: 'Dahlia cannot look away from the dealer\'s throat.', temptation: 'the dealer\'s cut thumb', readAloud: 'The thumb bleeds a little. Only you can smell it.', resist: 'Composure + Resolve 3', giveIn: 'she feeds in the bathroom' }],
  [/Pitch me a twist for Lena/, { reply: 'Oh, babe. **Lena is pregnant**, and the father is a Ventrue ghoul.', cards: [] }],
  [/mid-session/, 'Call for **Wits + Awareness** at Difficulty 3.\n\n> The dealer\'s eyes flick to the door.']
]
const asked = []

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/ai/chat/completions') {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      const j = JSON.parse(body)
      const last = j.messages.at(-1).content
      const user = typeof last === 'string' ? last : JSON.stringify(last)
      asked.push({ user, system: j.messages[0].content, area: j.json })
      const hit = REPLIES.find(([re]) => re.test(user))
      const text = hit ? (typeof hit[1] === 'string' ? hit[1] : JSON.stringify(hit[1])) : '{}'
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for (let i = 0; i < text.length; i += 400) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + 400) } }] })}\n\n`)
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
      res.end()
    })
    return
  }
  let rel = decodeURIComponent(url.pathname)
  if (rel.endsWith('/vtm-chronicle-costoryteller/scripts/forge-bridge.js')) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(bridge) }
  const base = rel.startsWith('/__fa/') && FA ? FA : ROOT
  if (base === FA) rel = rel.slice(5)
  const p = path.join(base, rel)
  if (!p.startsWith(base) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] ?? 'application/octet-stream' })
  fs.createReadStream(p).pipe(res)
}).listen(0)
const PORT = server.address().port

const browser = await chromium.launch()
const errors = []
const shot = async (p, name) => { if (SHOTS) await p.locator('#win').screenshot({ path: `${SHOTS}/${name}.png` }) }
const idle = p => p.waitForFunction(() => !document.querySelector('.vtm-run-status .fa-spinner'), null, { timeout: 15000 })
try {
  const p = await browser.newPage({ viewport: { width: 1260, height: 880 }, deviceScaleFactor: SHOTS ? 2 : 1 })
  p.on('pageerror', e => errors.push(e.stack || e.message))
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()) })
  await p.goto(`http://127.0.0.1:${PORT}/tests/browser/runner.html`)
  await p.waitForFunction(() => window.READY === true)

  // start screen
  assert.equal(await p.locator('.vtm-run-pc').count(), 2, 'both player characters offered')
  assert.ok(await p.locator('.vtm-run-pc:has-text("Marco") .vtm-run-stat.is-warm').count(), 'Marco\'s Hunger 4 shows warm')
  assert.ok(await p.locator('[data-act="quiet"]').isChecked(), 'Quiet table on by default')
  await shot(p, '1-start')
  await p.fill('[name="focus"]', 'Lena calls in a favour')
  await p.click('[data-act="start"]')
  await idle(p)
  assert.match(await p.locator('.vtm-run-head h2').textContent(), /Blood Money on Fremont/)
  assert.equal(await p.locator('.vtm-run-entry.is-intro .vtm-run-ra').count(), 1, 'intro read-aloud on the feed')
  const sys = asked[0].system
  assert.match(sys, /Do not write phone texts/)
  assert.match(asked[0].user, /Marco Vale \(played by Travis\), Toreador[\s\S]*Hunger 4 \(very hungry[\s\S]*Health 4\/7 \(2 superficial, 1 aggravated\)/, 'sheet state reaches the model')
  assert.match(asked[0].user, /Tonight's focus: Lena calls in a favour/)
  assert.match(asked[0].user, /Masquerade Heat: 2 of 5/)
  assert.equal(await p.locator('.vtm-run-d10 li').count(), 10)
  // 1.1.0: warm start writes the first place and SPC ahead; the night clock; the name pocket
  await p.waitForSelector('.vtm-run-warm.is-ready', { timeout: 15000 })
  assert.match(await p.locator('.vtm-run-warm').textContent(), /Golden Gate, Lena Cruz/)
  assert.match(await p.locator('[data-nightclock]').textContent(), /6h 20m to dawn[\s\S]*Scene 1 of 2/)
  await p.waitForSelector('.vtm-run-pocketname', { timeout: 15000 })
  assert.equal(await p.locator('.vtm-run-pocketname').count(), 5, 'five names in the pocket')
  const before = asked.length
  await shot(p, '2-outline')

  // post the intro
  await p.click('.vtm-run-entry.is-intro .vtm-run-ra .vtm-run-post')
  assert.match(await p.evaluate(() => window.chat.at(-1).content), /neon of Fremont/)

  // a place from the outline
  await p.click('.vtm-run-outline [data-goplace="Golden Gate"]')
  await idle(p)
  assert.equal(asked.length, before, 'the warm place opens with no new request')
  assert.match(await p.locator('.vtm-run-chip.is-where').textContent(), /Golden Gate/)
  assert.ok(await p.locator('.vtm-run-entry.is-place.is-open .vtm-run-senses').count(), 'senses shown')
  assert.ok(asked.some(a => /from tonight's outline: casino; the oldest casino downtown/.test(a.user)), 'the place request (warm or not) carries the outline')
  await shot(p, '3-place')

  // talk to the SPC from the place
  await p.click('.vtm-run-entry.is-place [data-talk="Lena Cruz"]')
  await idle(p)
  assert.equal(asked.length, before, 'the warm SPC opens with no new request')
  assert.ok(asked.some(a => /LENA CRUZ'S SHEET/.test(a.user)), 'her sheet goes with the request')
  assert.ok(await p.locator('.vtm-run-who.is-spc:has-text("Lena Cruz")').count(), 'Lena joins the table strip')
  assert.equal(await p.locator('.vtm-run-entry.is-dialogue .vtm-run-branches:not(.is-sub) > .vtm-run-branch').count(), 2)
  await p.click('.vtm-run-entry.is-dialogue .vtm-run-branch summary >> text=Ask about the money')
  await p.click('.vtm-run-entry.is-dialogue [data-usebranch]:visible >> nth=0')
  assert.equal(await p.inputValue('.vtm-run-entry.is-dialogue [data-said]'), 'Ask about the money')
  await p.selectOption('.vtm-run-entry.is-dialogue [data-saidresult]', 'messy critical')
  await p.click('.vtm-run-entry.is-dialogue [data-answer]')
  await idle(p)
  assert.match(asked.at(-1).user, /A player says or does: Ask about the money\nThe roll: messy critical/)
  assert.ok(await p.locator('.vtm-run-turn:has-text("Prince\'s money")').count(), 'her answer shows')
  // pocket card: she remembers the promise, across sessions
  await p.click('.vtm-run-person[data-person="Lena Cruz"] summary')
  assert.match(await p.inputValue('[data-remembers="Lena Cruz"]'), /promised to keep her brother out of it/)
  // a clickable pool: roll it here, the critical lands in her Answer box
  await p.click('.vtm-run-entry.is-dialogue .vtm-run-branch summary >> text=Dominate her')
  await p.click('.vtm-run-entry.is-dialogue button.vtm-run-pool.is-roll:visible >> nth=0')
  await p.waitForSelector('.vtm-run-pick [data-rollhere="pc1"]')
  await p.click('.vtm-run-pick [data-rollhere="pc1"]')
  await p.waitForFunction(() => window.rolled)
  assert.equal(await p.evaluate(() => window.rolled.dataset.valuePaths), 'attributes.charisma.value disciplines.dominate.value')
  assert.equal(await p.evaluate(() => window.rolled.dataset.difficulty), 2)
  await p.waitForSelector('.vtm-run-entry.is-roll')
  assert.equal(await p.inputValue('.vtm-run-entry.is-dialogue [data-said]'), 'Dominate her')
  assert.equal(await p.inputValue('.vtm-run-entry.is-dialogue [data-saidresult]'), 'critical')
  // ask the player instead: a whispered roll card
  await p.click('.vtm-run-entry.is-dialogue button.vtm-run-pool.is-roll:visible >> nth=0')
  await p.click('.vtm-run-pick [data-rollask="pc1"]')
  const card = await p.evaluate(() => window.chat.at(-1))
  assert.match(card.content, /Marco Vale<\/b>, roll <b>Charisma \+ Dominate/)
  assert.deepEqual(card.whisper.sort(), ['gm', 'u1'])
  await shot(p, '4-dialogue')

  // hunger click updates the sheet and the strip
  await p.click('.vtm-run-strip [data-hunger="pc1:1"]')
  await p.waitForFunction(() => document.querySelectorAll('.vtm-run-strip .vtm-run-who.is-pc')[0].querySelectorAll('.vtm-run-drop.is-on').length === 5)
  assert.ok(await p.locator('.vtm-run-strip .vtm-run-who:has-text("Marco") .vtm-run-stat.is-hot').count(), 'Hunger 5 shows hot')
  assert.equal(await p.locator('.vtm-run-entry.is-beast').count(), 0, 'Marco was already at Hunger 4: no new Beast line')
  // Beast watch: Dahlia climbs to Hunger 4
  for (let i = 0; i < 3; i++) { await p.click('.vtm-run-strip [data-hunger="pc2:1"]'); await p.waitForTimeout(60) }
  await p.waitForSelector('.vtm-run-entry.is-beast')
  assert.match(await p.locator('.vtm-run-entry.is-beast').textContent(), /Hunger[\s\S]*Only you see this/)
  await p.click('[data-fitbeast]')
  await idle(p)
  assert.ok(await p.locator('.vtm-run-entry.is-beast:has-text("dealer")').count(), 'the Beast line fits the scene')
  await shot(p, '4b-beast')
  // the name pocket: make a sheet for Rosa Vega
  await p.fill('[data-pocketwho="Rosa Vega"]', 'cocktail waitress at the Golden Gate')
  await p.click('[data-pocketsheet="Rosa Vega"]')
  await idle(p)
  assert.match(await p.evaluate(() => window.quick), /^named Rosa Vega: cocktail waitress at the Golden Gate/)
  await p.waitForFunction(() => !document.querySelector('[data-pocketwho="Rosa Vega"]'))
  assert.equal(await p.locator('.vtm-run-person[data-person="Rosa Vega"] [data-sheet]').count(), 1, 'Rosa is met, with her new sheet')

  // encounter roll, event, mission, ask
  await p.click('[data-act="roll-encounter"]')
  await idle(p)
  assert.match(asked.at(-1).user, /encounter table came up/)
  assert.ok(await p.locator('.vtm-run-entry.is-encounter.is-open').count())
  assert.equal(await p.locator('.vtm-run-d10 li.is-done').count(), 1)
  await p.click('.vtm-run-outline [data-event]')
  await idle(p)
  assert.ok(await p.locator('.vtm-run-entry.is-event').count())
  await p.click('.vtm-run-outline [data-mission]')
  await idle(p)
  assert.ok(await p.locator('.vtm-run-entry.is-mission:has-text("Forty grand")').count())
  await p.fill('[name="ask"]', 'What does the dealer notice?')
  await p.click('[data-act="ask"]')
  await idle(p)
  assert.ok(await p.locator('.vtm-run-entry.is-ask:has-text("Wits + Awareness")').count())
  await p.fill('[name="note"]', 'Marco rolled 3 successes, messy')
  await p.press('[name="note"]', 'Enter')
  await p.waitForTimeout(100)
  assert.ok(await p.locator('.vtm-run-entry.is-roll').count(), 'a roll note logs as a roll')
  assert.ok(asked.every(a => !/text message|Nightfeed post/i.test(a.user)), 'no request asks for texts')
  await p.evaluate(() => { document.querySelector('.vtm-run-feed').scrollTop = 0 })
  await shot(p, '5-feed')

  // quiet toggle puts things back, and on again
  await p.click('[data-act="quiet-toggle"]')
  await p.waitForTimeout(100)
  assert.equal(await p.evaluate(() => window.settings.get('vtm-chronicle-costoryteller.quietTable')), false)
  await p.click('[data-act="quiet-toggle"]')
  await p.waitForTimeout(100)
  assert.equal(await p.evaluate(() => window.settings.get('vtm-chronicle-phone-jobs.textOffers')), false, 'Dead Drop offer texts off')
  assert.equal(await p.evaluate(() => window.settings.get('vtm-chronicle-phone-feed.cityPulse')), 'off', 'city posts off')

  // recap, then end
  await p.click('[data-act="recap"]')
  await idle(p)
  assert.equal(await p.evaluate(() => window.recaps.length), 1)
  await p.click('[data-act="end"]')
  await p.waitForSelector('.vtm-run-start')
  assert.ok(await p.locator('.vtm-run-saved').count(), 'saved to a journal')
  assert.ok(await p.locator('.vtm-run-runs li').count() === 1, 'listed under earlier sessions')
  await shot(p, '6-ended')

  // 1.0.0: the Talk tab, with her name, and the settings window
  assert.equal(await p.locator('.vtm-co-tab').count(), 2, 'two tabs only')
  assert.match(await p.locator('[data-cotab="talk"]').textContent(), /Talk with Vesper/)
  await p.click('[data-cotab="talk"]')
  assert.ok(await p.locator('.vtm-cost-root.vtm-co-talk .vtm-cost-starter').count(), 'starters on an empty conversation')
  await p.fill('[name="draft"]', 'Pitch me a twist for Lena')
  await p.click('[data-act="send"]')
  await p.waitForSelector('.vtm-cost-msg.is-reply:has-text("pregnant")', { timeout: 15000 })
  const talkSys = asked.at(-1).system
  assert.match(talkSys, /You are Vesper, the Storyteller's wife/, 'the baked-in persona is sent')
  assert.match(talkSys, /born and raised in Las Vegas/, 'her city is filled in')
  assert.match(talkSys, /Never propose texts, calls, posts/)
  await shot(p, '7-talk')
  await p.click('[data-cotab="run"]')
  assert.ok(await p.locator('.vtm-cost-root.vtm-run .vtm-run-start').count(), 'back on Run session')
  await p.click('[data-co="settings"]')
  await p.waitForSelector('#vtm-costoryteller-persona [name="persona"]')
  assert.match(await p.inputValue('#vtm-costoryteller-persona [name="persona"]'), /You are \{name\}, the Storyteller's wife/, 'the default persona shows in full')
  await p.fill('#vtm-costoryteller-persona [name="personaName"]', 'Lilith')
  await p.click('#vtm-costoryteller-persona [data-act="save"]')
  await p.waitForTimeout(100)
  assert.equal(await p.evaluate(() => window.settings.get('vtm-chronicle-costoryteller.persona')), '', 'the unedited default is stored blank')
  assert.equal(await p.evaluate(() => window.settings.get('vtm-chronicle-costoryteller.personaName')), 'Lilith')
  await shot(p, '8-settings')
  assert.deepEqual(errors, [])
  console.log(`runner-smoke: passed (${asked.length} AI requests)`)
} finally {
  await browser.close()
  server.close()
}
