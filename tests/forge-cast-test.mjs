// Forge 0.27.0: the cast index and the Cast journal, in Node.
//   node tests/forge-cast-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const MOD = 'vtm-chronicle-forge'

const W = await import('../vtm-chronicle-forge/scripts/world-cast.js')

// --- pure: who is in the cast, and how they read
const rosa = {
  id: 'rosa', name: 'Rosa Delacroix', type: 'vampire',
  system: { headers: { concept: 'Harpy of the Larkspur', ambition: 'To sit on the Primogen council', desire: 'Humiliate Mack tonight', sire: 'Lucien Varga' }, biography: '<p><em>A Toreador harpy who trades in boons.</em></p><h3>Personality</h3><p>Charming, merciless, never forgets a slight.</p><h3>History</h3><p>Embraced in 1962 by Lucien Varga after a gallery opening.</p>', privatenotes: '<h3>Secrets (GM only)</h3><p>She owes the Nosferatu Ned a major boon for hiding her ghoul.</p><h3>Hooks</h3><ul><li>She hires the coterie to steal a ledger.</li></ul>' },
  flags: { [MOD]: { generated: true, kind: 'profile', place: 'The Larkspur', sheet: { clan: 'Toreador', sect: 'Camarilla', charType: 'vampire', concept: 'Harpy' }, profile: { relationships: [{ name: 'Mack', stance: 'contempt', text: 'She thinks him a dog.' }] } } },
  items: [], prototypeToken: { disposition: 0 }
}
const ned = { id: 'ned', name: 'Ned Calloway', type: 'spc', system: { spcType: 'vampire', biography: '<p>An information broker of the Rack, Nosferatu, patient as rot.</p>', privatenotes: '' }, flags: {}, items: [{ type: 'clan', name: 'Nosferatu' }], prototypeToken: { disposition: 1 } }
const thug = { id: 'thug', name: 'Thug', type: 'spc', system: { spcType: 'mortal', biography: '' }, flags: {}, items: [], prototypeToken: {} }
const copy = { ...ned, id: 'ned2', name: 'Ned Calloway 2', flags: { [MOD]: { copyOf: 'ned' } } }
const pc = { id: 'pc', name: 'Mack Ferris', type: 'vampire', system: { biography: '' }, flags: {}, items: [{ type: 'clan', name: 'Brujah' }], prototypeToken: {} }
const hidden = { ...ned, id: 'hid', name: 'Hidden Harry', flags: { [MOD]: { castHidden: true } } }
const opts = { pcIds: new Set(['pc']), groupsOf: { ned: ['The Rack Rats'] } }

const r = W.castEntry(rosa, opts)
ok(r && r.what === 'Harpy, Toreador, Camarilla', `what she is (${r?.what})`)
ok(r.place === 'The Larkspur' && r.placeFrom === 'sheet', 'her place from the sheet')
ok(r.stance === '', 'token neutral gives no stance')
ok(/Ambition: To sit on the Primogen council/.test(r.bio) && /For the Storyteller only/.test(r.bio) && /major boon/.test(r.bio), 'her story carries ambition, GM notes and secrets')
ok(/Sire: Lucien Varga/.test(r.bio) && /Mack \(contempt\)/.test(r.bio), 'her ties')
ok(r.card.wants.startsWith('To sit on the Primogen') && /major boon/.test(r.card.secret) && /steal a ledger/.test(r.card.hook) && /Charming/.test(r.card.who), 'her GM card')
const n = W.castEntry(ned, opts)
ok(n.what === 'Nosferatu' && n.stance === 'ally' && n.place === 'The Rack Rats' && n.groups[0] === 'The Rack Rats', 'Ned: clan from the item, ally from the token, place from the coterie')
ok(W.castEntry(thug, opts) === null, 'a nameless stat block is not in the cast')
ok(W.castEntry(copy, opts) === null, 'a numbered copy is not in the cast')
ok(W.castEntry(hidden, opts) === null, 'someone the GM left out is not in the cast')
const p = W.castEntry(pc, opts)
ok(p.pc && p.what === 'player character, Brujah' && p.bio === '' && p.card === null, 'a player character: one line, no story')
ok(W.castEntry({ id: 'g', name: 'Group', type: 'group', system: {} }, opts) === null, 'group actors are left out')

// --- names
ok(W.names('ask Rosa about the ledger', 'Rosa Delacroix'), 'a first name names her')
ok(W.names("Delacroix's ghoul", 'Rosa Delacroix'), 'a possessive last name names her')
ok(!W.names('a Nosferatu broker', 'Ned Calloway') && !W.names('the prince is angry', 'Prince Halvard'.replace('Halvard', 'Hal')), 'common words are not names')

// --- places from lore journals
const lore = [
  { name: 'The Larkspur', spec: { kind: 'location', entries: [{ title: 'People', items: [{ label: 'Dmitri Volkov (bartender)', text: '' }, { label: 'Ned Calloway (regular)', text: '' }] }] } },
  { name: 'The Rack Rats', spec: { kind: 'organization', entries: [{ title: 'Members', items: [{ label: 'Dmitri Volkov', text: '' }] }] } }
]
const inferred = W.inferPlaces(lore)
ok(inferred['dmitri volkov'] === 'The Larkspur', 'a location\'s People wins over an organization\'s Members')
const dmitri = W.castEntry({ id: 'dm', name: 'Dmitri Volkov', type: 'mortal', system: { biography: '<p>A bartender at the Larkspur who sees everything and says nothing, ever.</p>' }, flags: {}, items: [] }, opts)
const placed = W.withInferredPlaces([dmitri, n], inferred)
ok(placed[0].place === 'The Larkspur' && placed[0].placeFrom === 'journal' && placed[1].place === 'The Rack Rats', 'inferred only for those without a place')

// --- what a request gets
const cast = [r, n, p, ...placed.slice(0, 1), W.castEntry({ id: 'z', name: 'Zelda Marsh', type: 'mortal', system: { biography: '<p>A night-shift nurse at Cook County with a stake in her locker.</p>' }, flags: {}, items: [] }, opts)]
const got = W.castFor(cast, { request: 'A ghoul who works for Rosa at The Larkspur' })
ok(got.picked.map(x => x.name).join() === 'Rosa Delacroix,Dmitri Volkov', `named first, then the place (${got.picked.map(x => x.name)})`)
ok(got.picked[0].named && !got.picked[1].named, 'named vs nearby')
ok(/PEOPLE ALREADY IN THE CHRONICLE/.test(got.text) && /- Rosa Delacroix \(Harpy, Toreador, Camarilla\), The Larkspur/.test(got.text), 'the cast line')
ok(/WHAT IS KNOWN OF THEM[\s\S]*### Rosa Delacroix/.test(got.text), 'her sheet goes along')
ok(/EVERYONE ELSE ALREADY IN THE CHRONICLE[^\n]*\n.*Ned Calloway; Mack Ferris; Zelda Marsh/.test(got.text), 'everyone else, names only')
ok(got.keys.join() === 'cast:rosa,cast:dm', 'keys')
const coGm = W.castFor(cast, { request: 'what do they do now?', present: ['Zelda Marsh'] })
ok(coGm.picked.length === 1 && coGm.picked[0].name === 'Zelda Marsh', 'the Co-GM gets those on the scene')
const later = W.castFor(cast, { request: 'Rosa again, and Zelda', skip: new Set(['cast:rosa']), followUp: true })
ok(later.picked.map(x => x.name).join() === 'Zelda Marsh' && !/EVERYONE ELSE/.test(later.text), 'a follow-up sends only who is new, and no names list')
ok(W.castFor(cast, { request: 'a random street preacher', roster: 0 }).text === '', 'nothing bears on it, no names list: nothing sent')
const tight = W.castFor(cast, { request: 'Rosa', budget: 600 })
ok(tight.text.split('WHAT IS KNOWN OF THEM')[1].split('EVERYONE ELSE')[0].length < 800, 'their sheets stay within the budget')
const many = Array.from({ length: 30 }, (_, i) => ({ ...n, id: `x${i}`, name: `Person ${i} Larkspur` }))
ok(W.castFor(many, { request: 'Larkspur', max: 5 }).picked.length === 5, 'at most max people')
ok(W.castFor(many, { request: 'nobody', roster: 100 }).text.endsWith('…'), 'the names list is cut to its room')

// --- the Cast journal pages
const pages = W.castPages([r, n, p, dmitri])
ok(pages.map(x => x.name).join() === 'The Larkspur,The Rack Rats,No place yet', `pages by place, no place last (${pages.map(x => x.name)})`)
ok(/@UUID\[Actor\.rosa\]\{Rosa Delacroix\}/.test(pages[0].html) && /<strong>Secret:<\/strong>/.test(pages[0].html), 'linked, with her card')
ok(!pages.some(x => x.html.includes('Mack Ferris')), 'player characters are not in the Cast journal')
ok(/an ally of the coterie/.test(pages[1].html), 'stance shown')

// --- the live world (stand-in Foundry): castOfWorld, castContext, the journal is not a lore journal
const flagsOf = obj => ({
  getFlag: (scope, key) => obj.flags?.[scope]?.[key],
  async setFlag (scope, key, v) { obj.flags[scope] ??= {}; obj.flags[scope][key] = v },
  async unsetFlag (scope, key) { delete obj.flags?.[scope]?.[key] }
})
const coll = arr => Object.assign(arr, { contents: arr, get: id => arr.find(x => x.id === id) })
const actor = (src, owned = false) => Object.assign({ ...src, flags: structuredClone(src.flags ?? {}), items: coll([...(src.items ?? [])]), hasPlayerOwner: owned }, {})
const actors = [actor(rosa), actor(ned), actor(pc, true), actor(thug)]
actors.forEach(a => Object.assign(a, flagsOf(a)))
const loreJ = { name: 'The Rack Rats', flags: { [MOD]: { generated: true, kind: 'lore', spec: lore[1].spec } } }
Object.assign(loreJ, flagsOf(loreJ))
globalThis.game = { user: { isGM: true }, actors: coll(actors), journal: coll([loreJ]), coteries: { getAllCoteries: () => [{ name: 'The Rack Rats', system: { members: ['Actor.ned'] } }] } }
globalThis.canvas = { scene: { tokens: coll([{ name: 'Rosa', actor: actors[0] }, { name: 'Thug', actor: actors[3] }]) } }
const CW = await import('../vtm-chronicle-forge/scripts/cast-world.js')
const world = CW.castOfWorld()
ok(world.map(e => e.name).join() === 'Mack Ferris,Ned Calloway,Rosa Delacroix', `the world's cast (${world.map(e => e.name)})`)
ok(world.find(e => e.name === 'Mack Ferris').pc, 'a player-owned actor is a player character')
ok(world.find(e => e.name === 'Ned Calloway').groups[0] === 'The Rack Rats', 'coterie membership from the Coteries module')
ok(CW.presentNames().join() === 'Rosa Delacroix,Thug', 'the scene\'s people')
const ctx = CW.castContext('who hunts in the Rack?', undefined, { present: CW.presentNames() })
ok(ctx.picked.map(x => x.name).join() === 'Rosa Delacroix', 'the scene brings Rosa')
ok(CW.castContext('Rosa', { use: false }).text === '', 'switched off, nothing sent')
await CW.setCastFlags('ned', { castHidden: true })
ok(!CW.castOfWorld().some(e => e.name === 'Ned Calloway') && CW.castOfWorld({ all: true }).some(e => e.name === 'Ned Calloway'), 'leaving someone out (and the panel still lists them)')
await CW.setCastFlags('ned', { castHidden: false, castPlace: 'Goose Island', stance: 'rival' })
const ned2 = CW.castOfWorld().find(e => e.name === 'Ned Calloway')
ok(ned2.place === 'Goose Island' && ned2.placeFrom === 'gm' && ned2.stance === 'rival', 'the GM\'s Where and stance win')
const L = await import('../vtm-chronicle-forge/scripts/libraries.js')
ok(L.classifyJournal({ [MOD]: { isCast: true } }, 50000).eligible === false, 'the Cast journal is never a lore journal')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
