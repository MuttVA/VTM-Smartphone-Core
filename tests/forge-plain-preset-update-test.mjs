// Forge 0.57.4: the plain-voice preset update applied in place (no import needed).
//   node tests/forge-plain-preset-update-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const U = await import('../vtm-chronicle-forge/scripts/preset-plain-update.js')
const P = await import('../vtm-chronicle-forge/scripts/presets.js')
// the original "Sin City" presets, as the update itself records them
const list = [
  ...Object.entries(U.PLAIN_UPDATE.presets).map(([id, u]) => P.normalizePreset({ id, name: `Preset ${id}`, ...u.old })),
  P.normalizePreset({ id: 'lvbn_house_voice', name: 'House Voice', ...U.PLAIN_UPDATE.houseVoice.original }),
  P.normalizePreset({ id: 'lvbn_twitter', name: 'Twitter', main: 'posts' })
]
const house = { after: 'HOUSE', banned: ['delve'] }

const r = U.applyPlainUpdate({ list, house })
const by = id => r.list.find(p => p.id === id)
ok(r.changed.length === 7, `4 presets + banned list + runner preset + runner area changed (got ${r.changed.join(' | ')})`)
ok(by('lvbn_costoryteller_runner')?.after.includes('roll-calls of fragments') && r.map['costoryteller.runner'] === 'lvbn_costoryteller_runner', 'Session Runner gets its own preset')
ok(by('lvbn_forge_profile_prose').main.includes('HOW IT SOUNDS') && by('lvbn_forge_profile_prose').main.includes("Storyteller's dossier"), 'profile prose gets the new text')
ok(by('lvbn_forge_profile_prose').name === list.find(p => p.id === 'lvbn_forge_profile_prose').name, 'name kept')
ok(JSON.stringify(by('lvbn_house_voice')) === JSON.stringify(list.find(p => p.id === 'lvbn_house_voice')), 'House Voice untouched')
ok(JSON.stringify(by('lvbn_twitter')) === JSON.stringify(list.find(p => p.id === 'lvbn_twitter')), 'other presets untouched')
ok(r.house.banned.includes('everything that followed') && r.house.after === house.after, 'banned phrases added, house text kept')

// idempotent
const r2 = U.applyPlainUpdate({ list: r.list, house: r.house, map: r.map })
ok(r2.changed.length === 0, 'a second run changes nothing')

// an earlier plain-voice version is replaced, a hand-edited preset is not
const earlier = list.map(p => p.id === 'lvbn_forge_spc' ? { ...p, postHistory: 'something told in plain facts' } : p.id === 'lvbn_house_voice' ? { ...p, main: 'Write like a crime reporter who has seen too much' } : p.id === 'lvbn_forge_profile' ? { ...p, main: 'My own words now.' } : p)
const r3 = U.applyPlainUpdate({ list: earlier, house })
ok(r3.list.find(p => p.id === 'lvbn_forge_spc').after.includes("Storyteller writes a dossier"), 'earlier plain-voice version replaced')
ok(r3.list.find(p => p.id === 'lvbn_house_voice').main === list.find(p => p.id === 'lvbn_house_voice').main, 'House Voice restored from an earlier version')
ok(r3.list.find(p => p.id === 'lvbn_forge_profile').main === 'My own words now.', 'hand-edited preset left alone')

// a Runner area the Storyteller already set is kept
const r5 = U.applyPlainUpdate({ list, house, map: { 'costoryteller.runner': 'lvbn_twitter' } })
ok(r5.map['costoryteller.runner'] === 'lvbn_twitter', 'a chosen Runner preset is kept')

// someone without the Sin City bundle
const r4 = U.applyPlainUpdate({ list: [P.normalizePreset({ id: 'x', name: 'Mine', main: 'hi' })], house: { after: '', banned: [] } })
ok(r4.changed.length === 0 && r4.house.banned.length === 0, 'other preset lists are left alone')

console.log(`forge-plain-preset-update: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
