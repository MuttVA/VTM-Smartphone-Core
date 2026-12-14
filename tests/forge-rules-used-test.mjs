// Forge 0.56.0: layered presets, the full banned list checked, every SPC path checked, "Rules used".
//   node tests/forge-rules-used-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const P = await import('../vtm-chronicle-forge/scripts/presets.js')
const A = await import('../vtm-chronicle-forge/scripts/preset-areas.js')
const S = await import('../vtm-chronicle-forge/scripts/style.js')
const R = await import('../vtm-chronicle-forge/scripts/rules-ui.js')

// layering
const voice = P.normalizePreset({ id: 'voice', name: 'House Voice', main: 'VOICE', postHistory: 'VOICE POST' })
const prof = P.normalizePreset({ id: 'prof', name: 'Profiles', main: 'PROFILES', thinking: 'THINK P' })
const prose = P.normalizePreset({ id: 'prose', name: 'Profile Prose', main: 'PROSE', after: 'PROSE AFTER', banned: 'delve', sampling: { temperature: 0.7 } })
const spc = P.normalizePreset({ id: 'spc', name: 'SPCs', main: 'SPC MAIN' })
const list = [voice, prof, prose, spc]
const map = { 'forge.profile': 'prof', 'forge.profile.prose': 'prose', 'forge.spc': 'spc', 'background.names': 'spc' }
const house = A.normalizeHouse({ after: 'HOUSE', banned: 'palpable' })
const r = (area, layer = true, m = map) => A.resolvePreset(area, { list, map: m, defaultId: 'voice', house, layer })

const p1 = r('forge.profile.prose')
ok(p1.main === 'VOICE\n\nPROFILES\n\nPROSE', 'layered: default, then area, then sub-area, most general first')
ok(p1.layers.join('|') === 'House Voice|Profiles|Profile Prose|house rules', 'layers listed by name')
ok(p1.name === 'House Voice + Profiles + Profile Prose + house rules', 'name says every layer')
ok(p1.thinking === 'THINK P' && p1.after === 'PROSE AFTER\n\nHOUSE' && p1.banned.join('|') === 'delve|palpable', 'thinking, after and banned joined')
ok(p1.sampling.temperature === 0.7 && p1.reminderMain === 'PROSE', 'sampling from the most specific; reminder main is the most specific')
ok(r('forge.profile.prose', false).main === 'PROSE', 'layering off: only the most specific preset, as before')
ok(r('forge.spc').main === 'VOICE\n\nSPC MAIN', 'an area with its own preset gets the default underneath')
ok(r('forge.lore').main === 'VOICE' && r('forge.lore').layers.join('|') === 'House Voice|house rules', 'an area on the default is not doubled')
ok(r('background.names').main === 'SPC MAIN' && !r('background.names').after.includes('HOUSE'), 'background jobs: never layered, no house rules')
ok(r('forge.spc', true, { ...map, 'forge.spc': 'none' }) === null, 'an area set to None stays off')
ok(r('forge.profile.sheet').main === 'VOICE\n\nPROFILES', 'a sub-area following its area: default + area')

// the closing reminder repeats the most specific main when the stack is long
const long = A.resolvePreset('forge.spc', { list: [P.normalizePreset({ id: 'v', name: 'V', main: 'x'.repeat(1600) }), spc], map: { 'forge.spc': 'spc' }, defaultId: 'v', layer: true })
const rem = P.closingReminder(long)
ok(rem.includes('House style, again:\nSPC MAIN') && !rem.includes('xxxx'), 'long stack: the reminder repeats the specific main only')
ok(P.STYLE_PRECEDENCE.includes('Chronicle Memory'), 'house style outranks older style notes in the Chronicle Memory')

// the banned list is no longer cut at 40
const many = Array.from({ length: 60 }, (_, i) => `phrase number ${i}`)
ok(S.parseMotifs(many).length === 60, 'parseMotifs keeps more than 40 entries')
ok(S.motifHits('it was a testament to her', [...many, 'testament to']).includes('testament to'), 'a phrase past the 40th is still caught')

// SPC check, and only the changed fields on a fine-tune
const before = { title: 'Fixer', summary: 'A palpable menace.', bio: { history: 'Old money.' }, traits: [{ name: 'Mouth', text: 'Swears.' }] }
const after = { ...before, bio: { history: 'Her rage was palpable.' } }
const motifs = ['palpable', 'ledger']
ok(S.spcMotifHits(after, motifs).length === 2, 'every field with a banned phrase is found')
const changed = S.spcMotifHits(after, motifs, { except: before })
ok(changed.length === 1 && changed[0].label === 'bio.history', 'on a fine-tune only the changed field is flagged')
const ck = S.styleCheck(changed, [])
ok(ck.ran && ck.found.join() === 'palpable' && !ck.left.length, 'styleCheck: found and left')
const profA = { epitaph: 'Ledger keeper', mortalDays: 'x' }
const profB = { epitaph: 'Ledger keeper', mortalDays: 'A ledger of debts.' }
ok(S.changedProfileMotifHits(profB, profA, motifs).map(h => h.field).join() === 'mortalDays', 'profile: untouched fields left alone on a fine-tune')

// the readout
const t = 1000
const log = [
  { at: t, area: 'background.names', areaLabel: 'Background jobs · Real Names page picking', preset: '', layers: [], parts: {}, motifs: 14, messages: [] },
  { at: t + 1, area: 'forge.spc', areaLabel: 'SPCs', preset: 'House Voice + SPCs + house rules', layers: ['House Voice', 'SPCs', 'house rules'], parts: { main: true, thinking: true, after: true, post: true, banned: 28 }, motifs: 14, messages: [{ role: 'system', content: 'SYS' }] },
  { at: t + 2, area: 'forge.spc', areaLabel: 'SPCs', preset: 'House Voice + SPCs + house rules', layers: ['House Voice', 'SPCs', 'house rules'], parts: { main: true, thinking: true, after: true, post: true, banned: 28 }, motifs: 14, messages: [] }
]
const sum = R.rulesSummary({ since: t, check: S.styleCheck([{ hits: ['palpable'] }], []), log })
ok(sum.requests.length === 2 && sum.groups.length === 1 && sum.groups[0].count === 2, 'background jobs left out; requests grouped by area and preset')
ok(R.rulesLine(sum) === 'House Voice + SPCs + house rules · rewrote: palpable', `one-line summary (${R.rulesLine(sum)})`)
const html = R.rulesUsedHtml(sum)
ok(html.includes('Rules used') && html.includes('SYS') && html.includes('28 banned phrases') && html.includes('rewritten'), 'the fold-out shows the layers, the parts, the check and what was sent')
const none = R.rulesSummary({ since: t, log: log.map(e => ({ ...e, preset: '', layers: [] })) })
ok(none.noPreset && R.rulesLine(none).startsWith('no preset'), 'no preset reaching anything is said plainly')
ok(R.rulesFlag(sum).line === R.rulesLine(sum), 'the actor flag keeps the line')
ok(R.rulesUsedHtml(R.rulesSummary({ since: t + 10, log })) === '', 'nothing sent: nothing shown')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
