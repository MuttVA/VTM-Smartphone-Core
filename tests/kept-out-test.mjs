// Core 0.9.0: characters kept out of the Chronicle.  node tests/kept-out-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const KO = { 'vtm-chronicle-core': { keptOut: true } }
const bri = { id: 'u2', isGM: false, character: null }
const updates = []
const mkActor = (id, name, type, flags = {}, owned = true) => ({
  id, name, type, flags, uuid: `Actor.${id}`, hasPlayerOwner: owned,
  testUserPermission: (u) => owned && u.id === 'u2',
  update: async (d) => { updates.push([id, d]) },
  setFlag: async (m, k, v) => { flags[m] = { ...flags[m], [k]: v } }
})
const velvet = mkActor('v1', 'Velvet', 'vampire')
const nico = mkActor('n1', 'Nicolette', 'vampire', { ...KO, 'vtm-chronicle-beast': {}, 'minds-theater': { portraits: [] }, wod5e: { x: 1 } })
const vin = mkActor('z1', 'Vincenzo', 'vampire', { 'vtm-chronicle-forge': { castHidden: true } }, false)
const actors = [velvet, nico, vin]

const store = {
  'vtm-chronicle-core.wire': [{ id: 'e1', actorId: 'n1' }, { id: 'e2', actorId: 'v1' }, { id: 'e3', actorId: 'z1' }],
  'vtm-chronicle-beast.nightLog': [{ at: 1, actorId: 'n1' }, { at: 2, actorId: 'v1' }],
  'minds-theater.actorShelf': ['Actor.n1', 'Actor.v1']
}
const journalUpdates = []
const calls = { flags: { 'vtm-chronicle-phone-calls': { isCallStore: true, numbers: { n1: '1', v1: '2', z1: '3' } } }, update: async (d) => journalUpdates.push(d) }
const prep = { flags: { 'vtm-chronicle-costoryteller': { isPrep: true, drafts: [{ id: 'd', pcs: [{ id: 'n1', name: 'Nicolette' }, { id: 'v1', name: 'Velvet' }], sheet: { pcs: [{ name: 'Nicolette' }, { name: 'Velvet' }] } }] } }, setFlag: async (m, k, v) => journalUpdates.push([k, v]) }

globalThis.game = {
  user: { id: 'gm', isGM: true },
  users: { activeGM: { id: 'gm' } },
  actors: Object.assign(actors, { get: (id) => actors.find(a => a.id === id) }),
  journal: [calls, prep],
  modules: { get: () => ({ active: true }) },
  settings: {
    get: (m, k) => store[`${m}.${k}`],
    set: async (m, k, v) => { store[`${m}.${k}`] = v }
  }
}
globalThis.Hooks = { on () {}, callAll () {} }

// the per-module helper, through a real module (Dead Drop) and the Beast's own test
const S = await import('../vtm-chronicle-phone-jobs/scripts/store.js')
ok(S.playerCharacters().map(a => a.id).join() === 'v1', 'job offers skip a kept-out PC')
ok(S.charactersOf(bri).map(a => a.id).join() === 'v1', 'a player\'s phone skips their kept-out character')
ok(S.possibleGivers().map(a => a.id).join() === 'z1', 'an SPC that is not kept out can still give jobs')
const B = await import('../vtm-chronicle-beast/scripts/actor.js')
ok(!B.isKindred(nico) && B.isKindred(velvet), 'the Beast ignores a kept-out vampire')
ok(B.playerKindred().map(a => a.id).join() === 'v1', 'Beast roster skips kept-out')

// Core: purge what the suite saved about them
const K = await import('../vtm-chronicle-core/scripts/kept-out.js')
ok(K.isKeptOut('n1') && K.isKeptOut(nico) && !K.isKeptOut('v1') && !K.isKeptOut(null), 'isKeptOut by id or actor')
await K.purgeSuiteData(['n1'])
ok(store['vtm-chronicle-core.wire'].map(e => e.id).join() === 'e2,e3', 'wire entries about them are gone')
ok(store['vtm-chronicle-beast.nightLog'].length === 1, 'Beast log entries gone')
ok(store['minds-theater.actorShelf'].join() === 'Actor.v1', 'Theater shelf entry gone')
const flagUpdate = updates.find(([id]) => id === 'n1')?.[1] ?? {}
ok('flags.-=vtm-chronicle-beast' in flagUpdate && 'flags.-=minds-theater' in flagUpdate && !('flags.-=wod5e' in flagUpdate) && !('flags.-=vtm-chronicle-core' in flagUpdate), 'suite flags dropped, system and keep-out flag kept')
ok(journalUpdates.some(d => d['flags.vtm-chronicle-phone-calls.numbers.-=n1'] === null && !('flags.vtm-chronicle-phone-calls.numbers.-=v1' in d)), 'their phone number is released')
const drafts = journalUpdates.find(d => Array.isArray(d) && d[0] === 'drafts')?.[1]
ok(drafts && drafts[0].pcs.map(p => p.id).join() === 'v1' && drafts[0].sheet.pcs.map(p => p.name).join() === 'Velvet', 'Co-ST draft rosters drop them')

// the one-time first keep-out
store['vtm-chronicle-core.keptOutSeeded'] = false
await K.seedKeptOut()
ok(store['vtm-chronicle-core.keptOutSeeded'] === true, 'seeded once')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
