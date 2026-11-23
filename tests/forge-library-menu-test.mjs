// Forge: the Chronicle Library menu and its ranking, in Node.
//   node tests/forge-library-menu-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const S = '../vtm-chronicle-forge/scripts/'
const [LM, PK, V] = await Promise.all(['library-menu', 'packs', 'vocab'].map(m => import(`${S}${m}.js`)))

const entries = [
  { pack: 'vtm-disciplines', type: 'power', name: 'Compel', discipline: 'dominate', level: 1 },
  { pack: 'vtm-disciplines', type: 'power', name: 'Mesmerize', discipline: 'dominate', level: 2 },
  { pack: 'vtm-disciplines', type: 'power', name: 'Cloud Memory', discipline: 'dominate', level: 1 },
  { pack: 'vtm-disciplines', type: 'power', name: 'Compel', discipline: 'dominate', level: 1 },
  { pack: 'vtm-disciplines', type: 'power', name: 'Heightened Senses', discipline: 'auspex', level: 1 },
  { pack: 'vtm-clans', type: 'clan', name: 'Ventrue' },
  { pack: 'vtm-clans', type: 'clan', name: 'Lasombra' },
  { pack: 'vtm-blood', type: 'predatorType', name: 'Siren' },
  { pack: 'vtm-merits-flaws', type: 'feature', featuretype: 'background', name: 'Haven' },
  { pack: 'vtm-merits-flaws', type: 'feature', featuretype: 'merit', name: 'Beautiful' },
  { pack: 'wta-gifts', type: 'gift', giftType: 'ragabash', name: 'Blissful Ignorance' }
]
const t = LM.libraryMenuText(entries)
ok(/^CHRONICLE LIBRARY/.test(t) && /come FIRST/.test(t), 'a headed menu')
ok(t.includes('auspex: 1 Heightened Senses\ndominate: 1 Cloud Memory, Compel | 2 Mesmerize'), 'powers grouped by Discipline and level, sorted, deduped')
ok(t.includes('Clans and bloodlines: Lasombra, Ventrue') && t.includes('Predator types: Siren') && t.includes('Backgrounds: Haven'), 'clans, predator types, backgrounds')
ok(!t.includes('Beautiful'), 'merits are matched, not listed (too many)')
ok(t.includes('ragabash: Blissful Ignorance'), 'gifts by category')
ok(LM.libraryMenuText([]) === '', 'nothing installed, no menu')

ok(PK.rank('vtm-chronicle-library.vtm-disciplines') === 0 && PK.rank('vampire-the-masquerade-5e-compendium.disciplines') === 1 && PK.rank('world') === 0, 'the Chronicle Library ranks ahead of the stock compendium')

const vocab = V.buildVocab({ attributes: [{ id: 'strength', name: 'Strength', type: 'physical' }] })
ok(!vocab.promptText().includes('CHRONICLE LIBRARY'), 'no menu until attached')
vocab.library = t
ok(vocab.promptText().endsWith(t), 'the menu rides along in every mechanics prompt')

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
