// Forge 0.66.0: custom powers and Blood Sorcery paths become real powers under their Discipline.
//   node tests/forge-custom-powers-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const S = '../vtm-chronicle-forge/scripts/'
const A = await import(`${S}arrival.js`)
const ST = await import(`${S}style.js`)
const fs = await import('node:fs')
const snap = n => fs.readFileSync(new URL(`./snapshots/forge/${n}.txt`, import.meta.url), 'utf8')

ok(/Blood Sorcery dots equal the highest path rating/.test(ST.CUSTOM_POWERS) && /"amalgam"/.test(ST.CUSTOM_POWERS), 'the rule covers paths and amalgams')
ok(snap('sheet-system').includes('Custom powers: every custom') && snap('spc-system').includes('Custom powers: every custom'), 'sheet and SPC prompts carry it')
ok(/statNote: REQUIRED/.test(snap('profile-system')) && /also full powers on the sheet/.test(snap('profile-system')), 'stat note is the quick reference')
ok(A.customPowerCheck('A Caitiff fire artist with a personal technique called Pyrophilia') !== '', 'a technique triggers the check')
ok(A.customPowerCheck('Path of Flames 4, Path of Blood 2') !== '', 'a Blood Sorcery path triggers the check')
ok(A.customPowerCheck('A Ventrue banker who hates the Prince.') === '', 'an ordinary request costs no extra call')
ok(/send the complete "disciplines" list/.test(A.customPowerCheck('homebrew power')), 'the patch asks for the whole list')

// build-profile imports Foundry-free modules only at load, so the pure helpers can be tested
const BP = await import(`${S}build-profile.js`)
const MOD = 'vtm-chronicle-forge'
const items = [
  { name: 'Pyrophilia', type: 'power', system: { discipline: 'presence' }, flags: { [MOD]: { generated: true, kind: 'power' } } },
  { name: 'Ignis Manus', type: 'power', system: { discipline: 'sorcery' }, flags: {} },
  { name: 'Resources', type: 'feature', system: {}, flags: { [MOD]: { generated: true, kind: 'background' } } }
]
ok(BP.customPowers(items).map(i => i.name).join() === 'Pyrophilia', 'only Forge-written powers count as custom (library copies do not)')
const vocab = { disciplines: [{ id: 'presence', name: 'Presence' }, { id: 'sorcery', name: 'Blood Sorcery' }] }
ok(BP.customPowerFolder(items[0], vocab) === 'Presence' && BP.customPowerFolder({ system: { discipline: 'sorcery' } }, vocab) === 'Blood Sorcery' && BP.customPowerFolder({ system: {} }, vocab) === 'Other', 'filed under the Discipline name')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
