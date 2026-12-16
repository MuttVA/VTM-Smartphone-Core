// Forge 0.50.0: instruction presets per area (preset-areas.js, preset-starters.js), and a check
// that EVERY AI call in the suite names a real area.
//   node tests/forge-preset-areas-test.mjs
import fs from 'node:fs'
import path from 'node:path'

let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const P = await import('../vtm-chronicle-forge/scripts/presets.js')
const A = await import('../vtm-chronicle-forge/scripts/preset-areas.js')
const S = await import('../vtm-chronicle-forge/scripts/preset-starters.js')

const def = P.normalizePreset({ id: 'def', name: 'Default', main: 'DEFAULT VOICE' })
const tw = P.normalizePreset({ id: 'tw', name: 'Tweets', main: 'TWEET VOICE', banned: 'ratio' })
const dm = P.normalizePreset({ id: 'dm', name: 'DMs', main: 'DM VOICE' })
const list = [def, tw, dm]
const house = A.normalizeHouse({ after: 'HOUSE RULE', banned: 'tapestry\nratio' })
const R = (area, map = {}, opts = {}) => A.resolvePreset(area, { list, map, defaultId: 'def', house, ...opts })

// picking
ok(R('forge.spc').main === 'DEFAULT VOICE', 'an area left alone uses the default')
ok(R('twitter.dm', { twitter: 'tw' }).main === 'TWEET VOICE', 'a sub-area follows its area')
ok(R('twitter.dm', { twitter: 'tw', 'twitter.dm': 'dm' }).main === 'DM VOICE', 'a sub-area set apart uses its own')
ok(R('twitter.city', { twitter: 'tw', 'twitter.dm': 'dm' }).main === 'TWEET VOICE', 'other sub-areas keep following the area')
ok(R('twitter.dm', { twitter: 'tw', 'twitter.dm': 'default' }).main === 'DEFAULT VOICE', 'a sub-area can point back at the default')
ok(R('twitter.dm', { twitter: 'none' }) === null, 'an area set to None: no preset and no house rules, for its parts too')
ok(R('twitter.dm', { twitter: 'none', 'twitter.dm': 'dm' }).main === 'DM VOICE', 'a part can still have its own under a None area')
ok(R('background.screenshot') === null && R('background') === null, 'background jobs: nothing by default')
const bg = R('background.search', { background: 'tw' })
ok(bg.main === 'TWEET VOICE' && !bg.after.includes('HOUSE RULE'), 'a background job given a preset: no house rules on it')
ok(R('', {}).main === 'DEFAULT VOICE' && R('not.an.area').main === 'DEFAULT VOICE', 'no area or an unknown one (an old module): the default, as before')
ok(R('forge.spc', { 'forge.spc': 'gone' }).name === 'House rules', 'a choice naming a deleted preset: house rules only')

// house rules
const h = R('twitter.city', { twitter: 'tw' })
ok(h.after.includes('HOUSE RULE') && h.banned.join('|') === 'ratio|tapestry' && h.name === 'Tweets + house rules', 'house rules join the preset (banned merged, no duplicates)')
ok(R('forge.lore', {}, { defaultId: '' }).name === 'House rules' && R('forge.lore', {}, { defaultId: '', house: null }) === null, 'house rules alone when there is no default; nothing when neither')
ok(A.houseIsEmpty(A.readHouse('junk')) && A.readHouse(JSON.stringify(house)).banned.length === 2, 'house rules stored safely')

// the full wrap still has the 0.49.0 strength
const wrapped = P.applyPreset([{ role: 'system', content: 'TASK' }, { role: 'user', content: 'REQ' }], h)
ok(wrapped[0].content.indexOf('TWEET VOICE') < wrapped[0].content.indexOf('TASK') && wrapped[0].content.includes('HOUSE RULE') && wrapped[1].content.includes('Never use: "ratio", "tapestry"'), 'wrapped: style first, house rules after the task, banned repeated at the end')

// labels, map, bundle
ok(A.areaLabel('twitter.dm') === 'Twitter · DMs' && A.areaLabel('forge.spc') === 'SPCs' && A.areaLabel('x') === '', 'usage-line labels')
ok(JSON.stringify(A.readAreaMap('{"twitter":"tw","bogus":"x","forge.spc":5}')) === '{"twitter":"tw"}' && Object.keys(A.readAreaMap('nope')).length === 0, 'area table read safely')
const bundle = A.exportBundle({ list, defaultId: 'def', map: { twitter: 'tw', bleedr: 'missing', 'forge.spc': 'none' }, house })
const back = A.importBundle(JSON.parse(JSON.stringify(bundle)))
ok(back.list.length === 3 && back.defaultId === 'def' && back.map.twitter === 'tw' && !('bleedr' in back.map) && back.map['forge.spc'] === 'none' && back.house.banned.length === 2, 'Export all / Import all round trip (dangling choices dropped)')
let threw = false
try { A.importBundle({ format: 'vtm-forge-preset' }) } catch { threw = true }
ok(threw, 'a single preset is not taken as a bundle')

// every area id is unique and every sub knows its parent
const ids = A.AREA_GROUPS.flatMap(g => g.areas.flatMap(a => [a.id, ...Object.keys(a.subs ?? {})]))
ok(new Set(ids).size === ids.length && ids.every(A.isArea), 'area ids unique')
ok(Object.values(A.AREAS).every(a => !a.parent || A.AREAS[a.parent]), 'sub-areas point at real areas')

// starters
{
  const mine = P.normalizePreset({ id: 'mine', name: 'My own', main: 'MINE' })
  const r = S.addStarters({ list: [mine], defaultId: 'mine', map: { twitter: 'mine' }, house: { after: '', banned: [] } }, P.normalizePreset)
  ok(r.added.length === S.STARTERS.length && r.list.length === S.STARTERS.length + 1, 'starters added')
  ok(r.defaultId === 'mine' && r.map.twitter === 'mine', 'your default and your own choices are kept')
  const byName = n => r.list.find(p => p.name === n)?.id
  ok(r.map.bleedr === byName('Bleedr: night swipes') && r.map['forge.profile.prose'] === byName('Vegas by Night (sourcebook)') && r.map.deaddrop === byName('Dead Drop: the job'), 'blank areas point at their starter')
  ok(!Object.keys(r.map).some(k => k.startsWith('background')), 'background jobs untouched')
  ok(r.house.banned.length > 5 && /Adults only/.test(r.house.after), 'house rules filled when empty')
  const again = S.addStarters(r, P.normalizePreset)
  ok(again.added.length === 0 && again.list.length === r.list.length, 'adding twice adds nothing')
  const fresh = S.addStarters({ list: [], defaultId: '', map: {}, house: { after: 'keep me', banned: [] } }, P.normalizePreset)
  ok(fresh.defaultId === byNameIn(fresh, 'Vegas Noir (house voice)') && fresh.house.after === 'keep me', 'no default: the house voice becomes it; your house rules are kept')
  ok(Object.values(S.STARTER_AREAS).every(k => S.STARTERS.some(s => s.key === k)) && Object.keys(S.STARTER_AREAS).every(A.isArea), 'starter map names real areas and starters')
  ok(S.STARTERS.every(s => !P.presetIsEmpty(P.normalizePreset(s)) && s.main.length <= P.REPEAT_MAIN_MAX), 'starter main prompts are short enough to be repeated at the end')
}
function byNameIn (r, n) { return r.list.find(p => p.name === n)?.id }

// ---- every AI call in the suite names a real area
const root = new URL('..', import.meta.url).pathname
const files = []
for (const dir of fs.readdirSync(root)) {
  const scripts = path.join(root, dir, 'scripts')
  if (!dir.startsWith('vtm-chronicle') || !fs.existsSync(scripts)) continue
  const walk = d => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.js')) files.push(p) } }
  walk(scripts)
}
/** The text of a call's argument list, from its "(" to the matching ")". */
function argsAt (src, open) {
  let depth = 0; let q = null
  for (let i = open; i < src.length; i++) {
    const c = src[i]
    if (q) { if (c === '\\') { i++; continue } if (c === q) q = null; else if (q === '`' && c === '$' && src[i + 1] === '{') { /* template expr: count braces loosely */ } continue }
    if (c === '"' || c === "'" || c === '`') { q = c; continue }
    if (c === '(') depth++
    else if (c === ')') { depth--; if (!depth) return src.slice(open + 1, i) }
  }
  return ''
}
const CALL = /(?<![\w.])(chat|callModel)\s*\(|\.ask\s*\(/g
let calls = 0
const missing = []
const unknown = []
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8')
  const rel = path.relative(root, f)
  for (const m of src.matchAll(CALL)) {
    const before = src.slice(Math.max(0, m.index - 40), m.index)
    const lineStart = src.lastIndexOf('\n', m.index) + 1
    const line = src.slice(lineStart, src.indexOf('\n', m.index))
    if (/^\s*(\/\*|\*|\/\/)/.test(line)) continue // comments and doc examples
    if (/function\s+$|async\s+$/.test(before) && /^(chat|callModel)/.test(m[0])) continue // definitions
    if (/^\s*async ask \(/.test(line)) continue // the Forge api's own definition
    const args = argsAt(src, m.index + m[0].length - 1)
    calls++
    const lineNo = src.slice(0, m.index).split('\n').length
    const area = args.match(/\barea\s*:\s*(['"])([\w.]+)\1/)
    if (area) { if (!A.isArea(area[2])) unknown.push(`${rel}:${lineNo} ${area[2]}`) } else if (!/\barea\b/.test(args)) missing.push(`${rel}:${lineNo}`)
  }
}
ok(calls >= 50, `found the suite's AI calls (${calls})`)
ok(!missing.length, `every AI call names an area${missing.length ? `; missing: ${missing.join(', ')}` : ''}`)
ok(!unknown.length, `every named area exists${unknown.length ? `; unknown: ${unknown.join(', ')}` : ''}`)

// areas passed by variable: Twitter's prompt map, the profile steps, the Create tab
{
  const src = fs.readFileSync(path.join(root, 'vtm-chronicle-phone-feed/scripts/forge-link.js'), 'utf8')
  const map = Object.fromEntries([...src.match(/FEED_AREAS = \{([^}]+)\}/)[1].matchAll(/(\w+): '([\w.]+)'/g)].map(x => [x[1], x[2]]))
  const prompts = fs.readFileSync(path.join(root, 'vtm-chronicle-phone-feed/scripts/prompts.js'), 'utf8')
  const pids = [...prompts.matchAll(/^\s{4}id: '(\w+)'/gm)].map(x => x[1])
  ok(pids.length > 10 && pids.every(id => map[id] && A.isArea(map[id])), `every Twitter prompt has a real area (${pids.filter(id => !map[id] || !A.isArea(map[id])).join(', ') || 'all'})`)
  const prof = fs.readFileSync(path.join(root, 'vtm-chronicle-forge/scripts/profile-tab.js'), 'utf8')
  ok(prof.includes("'forge.profile.sheet')") && prof.includes("'forge.profile.prose')"), 'profile steps name sheet and prose')
  const create = fs.readFileSync(path.join(root, 'vtm-chronicle-forge/scripts/create-tab.js'), 'utf8')
  ok(/areaOf = cs => \(cs\.mode === 'spc' \? 'forge\.spc' : 'forge\.item'\)/.test(create), 'Create tab: SPC or item area')
}

// 0.59.0: a model per part of the suite
{
  const m = A.readModelMap(JSON.stringify({ 'group:Co-Storyteller': ' claude-sonnet-5-5 ', 'group:Background jobs': 'claude-haiku-5-5', 'twitter.dm': 'x-dm', twitter: 'x-tw', 'group:Nope': 'bad', 'not.an.area': 'bad', 'forge.spc': '' }))
  ok(m['group:Co-Storyteller'] === 'claude-sonnet-5-5' && !('group:Nope' in m) && !('not.an.area' in m) && !('forge.spc' in m), 'readModelMap keeps real areas and groups, trims, drops empties')
  ok(A.modelForArea('costoryteller.runner', m) === 'claude-sonnet-5-5', 'an area uses its group model')
  ok(A.modelForArea('background.search', m) === 'claude-haiku-5-5', 'a sub-area uses its group model')
  ok(A.modelForArea('twitter.dm', m) === 'x-dm' && A.modelForArea('twitter.city', m) === 'x-tw', 'a sub-area box wins, else its area box')
  ok(A.modelForArea('forge.spc', m) === '' && A.modelForArea('nope', m) === '' && A.modelForArea('', m) === '', 'no box = main model')
  ok(Object.keys(A.readModelMap('garbage')).length === 0, 'bad JSON = no boxes')
}

// 0.59.1: Claude's model picks
{
  const K = await import('../vtm-chronicle-forge/scripts/model-picks.js')
  const f = K.familyOf('claude-opus-5-5')
  ok(f && f.S === 'claude-sonnet-5-5' && f.H === 'claude-haiku-5-5', 'picks: plain Anthropic names')
  const g = K.familyOf('anthropic/claude-opus-5.5')
  ok(g && g.S === 'anthropic/claude-sonnet-5.5' && g.H === 'anthropic/claude-haiku-5.5', 'picks: router spelling kept')
  ok(K.familyOf('gpt-5') === null && K.familyOf('') === null, 'picks: not an Opus 5.5 name = nothing')
  ok(Object.keys(K.PICKS).every(k => Object.keys(A.readModelMap({ [k]: 'x' })).length === 1), 'picks: every key is a real box')
  const r = K.withPicks({ twitter: 'mine' }, 'claude-opus-5-5')
  ok(r.map.twitter === 'mine' && r.map['costoryteller.runner'] === 'claude-sonnet-5-5' && r.map.background === 'claude-haiku-5-5' && r.map['forge.profile'] === 'claude-opus-5-5', 'picks: fill empty boxes only')
  ok(A.modelForArea('background.search', r.map) === 'claude-haiku-5-5' && A.modelForArea('twitter.dm', r.map) === 'mine', 'picks resolve per area')
}

// 0.60.0: the House Voice rewrite
{
  const H = await import('../vtm-chronicle-forge/scripts/house-voice-update.js')
  const old = { id: 'lvbn_house_voice', name: '00 | House Voice', main: H.OLD_MAIN, postHistory: 'Gritty.' }
  const r = H.applyHouseVoiceUpdate([old, { id: 'x', name: 'x', main: 'm' }])
  ok(r.changed === 'updated' && r.list[0].main === H.NEW_MAIN && r.list[0].postHistory === 'Gritty.' && r.list.some(p => p.id === H.HOUSE_VOICE_BACKUP_ID && p.main === H.OLD_MAIN), 'House Voice: new wording, old kept as its own preset')
  ok(H.applyHouseVoiceUpdate(r.list).changed === '' && H.applyHouseVoiceUpdate([{ ...old, main: 'my own' }]).changed === 'edited' && H.applyHouseVoiceUpdate([]).changed === 'missing', 'House Voice: once, never over the Storyteller\'s own text')
  const t = H.applyPresetTweaks([{ id: 'lvbn_bleedr_chat', name: 'c', postHistory: 'Their next text only: direct, dirty, funny, adult.' }, { id: 'lvbn_forge_session', name: '10 | Sessions — Cinematic, Playable, Unscripted', main: 'Read-aloud text is filmic but speakable: x. Sharp, distinct SPC voices.', postHistory: 'Visceral, adult, explosive and darkly funny; usable' }, { id: 'lvbn_nightdesk_dawn', name: 'd', main: 'mine' }])
  ok(t.changed.length === 2 && /funny only when they are/.test(t.list[0].postHistory) && t.list[1].name === '10 | Sessions — Playable, Unscripted' && /plain and speakable/.test(t.list[1].main) && /real people/.test(t.list[1].main) && /only where the people/.test(t.list[1].postHistory) && t.list[2].main === 'mine', 'preset tweaks: exact phrases only')
}

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
