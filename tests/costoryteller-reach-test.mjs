// Co-Storyteller 1.2.0: Vesper's reach with a fake world (sheet edits, Tinder, Airbnb, Dead Drop, contacts, Undo, readers).
//   node tests/costoryteller-reach-test.mjs
const flags = {}
const mkActor = (id, name, pc, system) => ({ id, name, type: pc ? 'vampire' : 'spc', hasPlayerOwner: pc, system, items: [], img: '',
  async update (u) { for (const [k, v] of Object.entries(u)) { const p = k.split('.'); let o = this; while (p.length > 1) { const x = p.shift(); o = o[x] ??= {} } o[p[0]] = v } return this },
  async delete () { actors.splice(actors.indexOf(this), 1) } })
const actors = [mkActor('a1', 'Travis Cole', true, { hunger: { value: 2 }, humanity: { value: 7, stains: 0 }, attributes: { wits: { value: 2 } }, disciplines: { potence: { value: 1 } }, headers: {} }),
  mkActor('a2', 'Rosa Vance', false, { hunger: { value: 1 }, standarddicepools: { physical: { value: 4 } }, headers: {} })]
const user = { id: 'u1', isGM: false, name: 'Pat', character: actors[0], getFlag: (m, k) => flags[`${m}.${k}`], async setFlag (m, k, v) { flags[`${m}.${k}`] = v } }
const roster = []; const listings = []; const jobs = []
const mods = {
  'vtm-chronicle-phone-dating': { active: true, api: { roster: () => roster, matches: () => [], secret: () => ({}), async addProfile (p, s) { const i = roster.findIndex(x => x.id === p.id); if (i >= 0) { roster[i] = { ...p, sec: s }; return p.id } const id = 'p' + Math.random().toString(36).slice(2, 6); roster.push({ ...p, id, sec: s }); return id }, async removeProfile (id) { roster.splice(roster.findIndex(p => p.id === id), 1) } } },
  'vtm-chronicle-phone-holdings': { active: true, api: { state: () => ({ listings, props: [] }), async saveListing (l) { const i = listings.findIndex(x => x.id === l.id); if (i >= 0) { listings[i] = { ...l }; return { status: 'ok', id: l.id } } const id = 'l' + Math.random().toString(36).slice(2, 6); listings.push({ ...l, id }); return { status: 'ok', id } }, async deleteListing (id) { listings.splice(listings.findIndex(l => l.id === id), 1) } } },
  'vtm-chronicle-phone-jobs': { active: true, api: { jobs: () => jobs, async suggest (d) { const j = { id: 'j' + jobs.length, title: d.title, status: 'draft', offeredTo: [], pay: { cash: d.cash }, giverName: d.giver, type: d.type, risk: d.risk || 2, steps: d.steps.map(t => ({ text: t })) }; jobs.push(j); return j }, async remove (id) { jobs.splice(jobs.findIndex(j => j.id === id), 1); return true }, async offer (id) { jobs.find(j => j.id === id).status = 'offered'; return { status: 'ok' } } } }
}
globalThis.game = { user: { isGM: true }, actors: { contents: actors, get: id => actors.find(a => a.id === id) }, users: Object.assign([user], { get: id => (id === 'u1' ? user : null) }), modules: { get: id => mods[id] ?? null }, journal: Object.assign([], { contents: [] }), settings: { get: () => ({}) }, i18n: { localize: s => s } }
globalThis.foundry = { utils: { deepClone: x => structuredClone(x), randomID: () => Math.random().toString(36).slice(2) } }
globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0 } }
const C = await import('../vtm-chronicle-costoryteller/scripts/cards.js')
const A = await import('../vtm-chronicle-costoryteller/scripts/apply.js')
const RW = await import('../vtm-chronicle-costoryteller/scripts/reach-world.js')
const T = await import('../vtm-chronicle-costoryteller/scripts/tools.js')
let fail = 0
const ok = (c, w) => { if (!c) { fail++; console.log('FAIL', w) } }
// sheet on SPC: auto
let c = C.cardFromTool('propose_sheet_edit', { name: 'Rosa', changes: 'Hunger +2\nPhysical pool = 6\nWits = 3' })
ok(A.appliesAtOnce(c), 'SPC sheet applies at once')
let r = await A.applyNow(c); Object.assign(c, { undo: r.undo })
ok(actors[1].system.hunger.value === 3 && actors[1].system.standarddicepools.physical.value === 6, 'SPC sheet changed')
await A.undoCard(c); ok(actors[1].system.hunger.value === 1 && actors[1].system.standarddicepools.physical.value === 4, 'SPC sheet undone')
// PC sheet waits
c = C.cardFromTool('propose_sheet_edit', { name: 'Travis', changes: 'Hunger = 4' }); ok(!A.appliesAtOnce(c), 'PC sheet waits')
ok(/waits for the Storyteller/.test((await T.runTool('propose_sheet_edit', { name: 'Travis', changes: 'Hunger = 4' })).text), 'tool text says it waits')
void (await A.applyCard(c)); ok(actors[0].system.hunger.value === 4, 'PC sheet applied by click')
// profile
c = C.cardFromTool('propose_tinder_profile', { name: 'Dani', bio: 'hi', forActors: ['Travis'], secret: 'bait' })
ok(A.appliesAtOnce(c), 'hidden profile at once'); r = await A.applyNow(c); c.undo = r.undo
ok(roster[0]?.active === false && roster[0].forActors[0] === 'a1' && roster[0].sec.secret === 'bait', 'profile saved hidden for Travis')
await A.undoCard(c); ok(roster.length === 0, 'profile undone')
// listing
c = C.cardFromTool('propose_listing', { name: 'Rose Motel', type: 'haven', blurb: 'x', host: 'Rosa' }); r = await A.applyNow(c); c.undo = r.undo
ok(listings[0]?.hidden === true && listings[0].host.actorId === 'a2', 'listing hidden with host'); await A.undoCard(c); ok(!listings.length, 'listing undone')
// job draft + undo, job send
c = C.cardFromTool('propose_job', { giver: 'Rosa', title: 'Sweep', pitch: 'p', steps: ['a', 'b'] }); ok(A.appliesAtOnce(c), 'job draft auto'); r = await A.applyNow(c); c.undo = r.undo
await A.undoCard(c); ok(!jobs.length, 'job undone')
c = C.cardFromTool('propose_job', { giver: 'Rosa', title: 'Sweep', pitch: 'p', send: 'yes' }); ok(!A.appliesAtOnce(c), 'job send waits'); await A.applyCard(c); ok(jobs[0].status === 'offered', 'job offered')
// contact
c = C.cardFromTool('propose_contact', { owner: 'Travis', name: 'Rosa', notes: 'fixer' }); ok(!A.appliesAtOnce(c), 'contact waits'); await A.applyCard(c)
ok(flags['vtm-chronicle-phone-contacts.contacts']?.[0]?.actorId === 'a2', 'contact saved')
// readers
ok(/Sweep/.test(await RW.readApp({ app: 'deaddrop' })), 'read_app deaddrop')
ok(/Rosa Vance \(fixer\)/.test(await RW.readApp({ app: 'contacts' })), 'read_app contacts')

// 1.2.1: same name updates; settle; heat; send a draft by id
c = C.cardFromTool('propose_tinder_profile', { name: 'Mara', bio: 'first', live: 'yes' }); await A.applyCard(c)
c = C.cardFromTool('propose_tinder_profile', { name: 'Mara', bio: 'second' }); ok(!A.appliesAtOnce(c), 'editing a live profile waits')
await A.applyCard(c); ok(roster.length === 1 && roster[0].bio === 'second' && roster[0].active === true, 'same-name profile updated, still live')
c.undo = { kind: 'made' }; await A.undoCard(c); ok(roster[0].bio === 'first', 'profile edit undone')
c = C.cardFromTool('propose_listing', { name: 'Neon Loft', type: 'haven', blurb: 'a', hidden: 'no' }); await A.applyCard(c)
c = C.cardFromTool('propose_listing', { name: 'Neon Loft', type: 'haven', blurb: 'b' }); ok(!A.appliesAtOnce(c), 'editing a listed place waits')
await A.applyCard(c); ok(listings.length === 1 && listings[0].blurb === 'b' && listings[0].hidden === false, 'same-name listing updated, still listed')
jobs.push({ id: 'jx', title: 'Old Draft', status: 'draft', offeredTo: [], pay: {}, giverName: 'Rosa', type: 'custom', risk: 1, steps: [] })
c = C.cardFromTool('propose_job', { id: 'jx', title: 'Old Draft', send: 'yes' }); await A.applyCard(c); ok(jobs.find(j => j.id === 'jx').status === 'offered' && jobs.length === 2, 'existing draft sent by id, no twin')
mods['vtm-chronicle-phone-jobs'].api.resolve = async (id, outcome, note, o) => { const j = jobs.find(x => x.id === id); j.status = outcome; j.grade = o.grade; return { status: 'ok' } }
c = C.cardFromTool('propose_job_result', { job: 'Old Draft', outcome: 'done', grade: 'bonus' }); await A.applyCard(c); ok(jobs.find(j => j.id === 'jx').grade === 'bonus', 'job settled by name')
let heat = { level: 1, note: '' }; mods['vtm-chronicle-phone-feed'] = { active: true, api: { getHeat: () => heat, async setHeat (p) { heat = { ...heat, ...p } } } }
c = C.cardFromTool('propose_heat', { level: 3, note: 'Fremont shooting' }); ok((await A.applyCard(c)) === 'Heat 1 → 3' && heat.note === 'Fremont shooting', 'heat set')
console.log(fail ? `${fail} failed` : 'costoryteller-reach-test: all passed')
if (fail) process.exit(1)
