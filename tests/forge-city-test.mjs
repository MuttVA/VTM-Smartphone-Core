// Forge 0.33.0: the chronicle's city in every prompt that names one.
//   node tests/forge-city-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const S = '../vtm-chronicle-forge/scripts/'
const C = await import(`${S}chronicle.js`)
const [PE, PL, PP] = await Promise.all(['prompts-encounter', 'prompts-lore', 'prompts-profile'].map(m => import(`${S}${m}.js`)))
const all = () => [PE.encounterSystemPrompt(), PL.loreSystemPrompt('location'), PL.loreSystemPrompt('organization'), PP.profileSystemPrompt('full'), PP.profileSystemPrompt('supporting')].join('\n')

ok(C.chronicleCity() === 'Las Vegas', 'Las Vegas outside Foundry')
ok(!/Miami|humidity|palm trees/i.test(all()), 'no Miami left in the prompts')
ok(/specific Las Vegas chronicle/.test(PE.encounterSystemPrompt()) && /Las Vegas' actual geography/.test(PL.loreSystemPrompt('location')) && /Las Vegas' Kindred/.test(PP.profileSystemPrompt()) && /specific to Las Vegas/.test(PP.profileSystemPrompt()), 'Las Vegas by default')
let city = 'Chicago'
globalThis.game = { settings: { get: (m, k) => (m === 'vtm-chronicle-forge' && k === 'city' ? city : undefined) } }
ok(/specific Chicago chronicle/.test(PE.encounterSystemPrompt()) && !/Las Vegas/.test(all()), 'the setting wins')
city = 'Paris'
ok(/Paris' actual geography/.test(PL.loreSystemPrompt('location')) && C.possessive('Las Vegas') === "Las Vegas'" , 'possessive of a name ending in s')
city = '  '
ok(C.chronicleCity() === 'Las Vegas', 'blank falls back to Las Vegas')
console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
