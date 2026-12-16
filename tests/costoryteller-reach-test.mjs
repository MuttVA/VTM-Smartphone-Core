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
const R = await import('../vtm-chronicle-costoryteller/scripts/reach.js')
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

// 1.3.0: everything else
{
  const calls = []
  const rec = name => async (...a) => { calls.push([name, ...a]); return { status: 'ok' } }
  mods['vtm-chronicle-phone-bank'] = { active: true, api: { summary: () => ({}), deposit: rec('deposit'), charge: rec('charge') } }
  const events = []
  let clock = new Date(2024, 9, 31, 22, 0)
  mods['vtm-chronicle-phone-calendar'] = { active: true, api: { getCurrentDate: () => new Date(clock), dateKey: d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`, tonightKey: () => '2024-10-31', async addEvent (key, text, x) { const e = { id: 'e' + events.length, dateKey: key, text, ...x }; events.push(e); return e }, async removeEvent (id) { events.splice(events.findIndex(e => e.id === id), 1) }, getEvents: () => events, async advanceSeconds (n) { clock = new Date(clock.getTime() + n * 1000) }, async advanceToHour (h, m) { clock.setHours(h, m) }, async advanceToSun () {}, formatTime: d => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` } }
  let weather = {}
  mods['vtm-chronicle-phone-weather'] = { active: true, api: { async setWeatherState (p) { weather = { ...weather, ...p } }, async rollWeather () { return { condition: 'rain', temp: 60 } } } }
  mods['vtm-chronicle-phone-holdings'].api.grant = rec('grant')
  const bills = []
  mods['vtm-chronicle-phone-lifestyle'] = { active: true, api: { plan: () => ({ bills }), async addBill (a, b) { const i = bills.findIndex(x => x.name === b.name); if (i >= 0) bills[i] = b; else bills.push({ id: 'b' + bills.length, ...b }) }, async removeBill (a, id) { bills.splice(bills.findIndex(x => x.id === id), 1) } } }
  mods['vtm-chronicle-phone-feed'].api.sendMessage = async (f, t, x) => { calls.push(['dm', f, t, x]); return 'id1' }
  mods['vtm-chronicle-phone-feed'].api.cityAccount = n => (/late desk/i.test(n) ? { name: 'The Late Desk LV', handle: 'latedesklv' } : null)
  const pins = []
  mods['vtm-chronicle-phone-map'] = { active: true, api: { items: () => pins } }
  const activated = []
  game.scenes = { contents: [{ name: 'Fremont Street', activate: async () => activated.push('Fremont Street') }] }

  await A.applyCard(C.cardFromTool('propose_money', { who: 'Travis', how: 'charge', amount: 500, from: 'LVMPD fine' }))
  ok(calls.some(c => c[0] === 'charge' && c[1].amount === 500 && c[1].actorId === 'a1'), 'money: charge Travis')
  c = C.cardFromTool('propose_event', { text: 'Elysium', time: '23:00', private: 'yes' }); ok(A.appliesAtOnce(c), 'GM-only event at once')
  r = await A.applyNow(c); c.undo = r.undo; ok(events[0]?.dateKey === '2024-10-31' && events[0].private, 'event added tonight'); await A.undoCard(c); ok(!events.length, 'event undone')
  ok(!A.appliesAtOnce(C.cardFromTool('propose_event', { text: 'Party' })), 'public event waits')
  await A.applyCard(C.cardFromTool('propose_time', { to: '+90m' })); ok(clock.getHours() === 23 && clock.getMinutes() === 30, 'clock +90m')
  await A.applyCard(C.cardFromTool('propose_time', { to: '2am' })); ok(clock.getHours() === 2, 'clock to 2am')
  await A.applyCard(C.cardFromTool('propose_weather', { condition: 'dust storm', temp: 98 })); ok(weather.condition === 'dustStorm' && weather.temp === 98, 'weather set')
  listings.push({ id: 'lz', name: 'Rose Motel', hidden: true })
  await A.applyCard(C.cardFromTool('propose_grant', { listing: 'Rose Motel', to: 'Travis', tenure: 'rent' })); ok(calls.some(c => c[0] === 'grant' && c[1] === 'lz' && c[2] === 'a1' && c[3].tenure === 'rent'), 'grant listing')
  await A.applyCard(C.cardFromTool('propose_bill', { who: 'Travis', name: 'Protection', amount: 300, every: 'week' })); ok(bills[0]?.amount === 300 && bills[0].every === 'week', 'bill added')
  await A.applyCard(C.cardFromTool('propose_bill', { who: 'Travis', name: 'Protection', remove: 'yes' })); ok(!bills.length, 'bill dropped')
  await A.applyCard(C.cardFromTool('propose_dm', { from: 'The Late Desk', to: 'Travis', text: 'Comment?' })); ok(calls.some(c => c[0] === 'dm' && c[1] === 'p_latedesklv' && c[2] === 'a1'), 'DM from a city account')
  await A.applyCard(C.cardFromTool('propose_scene', { name: 'fremont' })); ok(activated[0] === 'Fremont Street', 'scene switched')
  // 1.8.1: change words in place
  {
    const html = '<p><strong>Wilton Hale:</strong> Quinn&#39;s Whip and Creative Director of Parlor Seven&nbsp;Entertainment; separate SPC</p>'
    const out = R.editPassage(html, "Wilton Hale: Quinn's Whip and Creative Director of Parlor Seven Entertainment;", 'Wilton Hale: Quinn\u2019s Whip & owner of the Halcyon;', { html: true })
    ok(out === '<p><strong></strong>Wilton Hale: Quinn\u2019s Whip &amp; owner of the Halcyon; separate SPC</p>', 'edit crosses tags and entities in HTML')
    ok(R.editPassage('a line\nRetainers 5 here', 'Retainers 5', 'Retainers 3') === 'a line\nRetainers 3 here', 'edit in plain text')
    ok(R.editPassage('x and x', 'x', 'y') === null && R.editPassage('abc', 'zzz', 'y') === null, 'no edit when missing or twice')
    ok(R.editPassage('It\u2019s \u201cfine\u201d \u2014 ok', 'It\'s "fine" - ok', 'done') === 'done', 'curly quotes and dashes match straight ones')
    const ec = C.cardFromTool('propose_edit', { name: 'Quinn Wycliffe', find: 'Retainers 5', replace: 'Retainers 3' })
    ok(ec.type === 'edit' && ec.data.where === 'journal' && R.autoOK('edit', ec.data, {}) && !R.autoOK('edit', ec.data, { journalShared: true }) && R.autoOK('edit', { where: 'memory' }, { journalShared: true }), 'edit card: GM-only applies at once, shared waits')
  }
  // 1.8.0: Vesper starts the session from what was planned
  const sc = C.cardFromTool('propose_session', { who: ['Travis'], focus: 'The domain race', plan: 'Open at the Lucky Seven.', hours: 3 })
  ok(sc.type === 'session' && !R.autoOK('session', sc.data) && sc.data.hours === 3 && sc.data.plan.includes('Lucky Seven') && C.cardProblem('session', sc.data) === '', 'a session card waits for the click and keeps the plan')
  ok(C.cardProblem('session', C.cardFromTool('propose_session', {}).data) !== '', 'a session card needs a focus or plan')
  const pics = []
  const sets = []
  mods['vtm-chronicle-scout'] = { active: true, api: { generate: a => { pics.push(a); return Promise.resolve({ id: 'g1', thumb: '/cache/g1.jpg' }) }, thumbOf: c => `http://h${c.thumb}`, setScene: async (id, name) => { sets.push([id, name]); return `"${name}" is Mind's Theater's backdrop now` } } }
  const P = await import('../vtm-chronicle-costoryteller/scripts/pictures.js')
  const pc = C.cardFromTool('propose_picture', { place: 'The Lucky Seven', description: 'A dead L on the sign over a cracked lot.' })
  ok(pc.type === 'picture' && !R.autoOK('picture', pc.data), 'a picture card waits for the click')
  await A.applyCard(pc); ok(pics[0]?.title === 'The Lucky Seven' && /dead L on the sign/.test(pics[0].prompt) && /at night/.test(pics[0].prompt), 'picture sent to Scene Scout')
  await new Promise(r => setTimeout(r, 0))
  const st = P.pictureOf(`card:${pc.id}`)
  ok(st?.status === 'ready' && st.thumb === 'http://h/cache/g1.jpg', 'the finished picture comes back to the card')
  ok(/data-picset=/.test(P.pictureHtml(`card:${pc.id}`, { L: k => k, esc: x => String(x) })), 'the card shows Set as scene')
  await P.setPictureAsScene(`card:${pc.id}`)
  ok(sets[0]?.[0] === 'g1' && sets[0][1] === 'The Lucky Seven' && P.pictureOf(`card:${pc.id}`).status === 'set', 'Set as scene goes through Scout')
  // sheet items
  const items = []
  const actor = actors[1]
  actor.items = Object.assign(items, { get: id => items.find(i => i.id === id) })
  actor.createEmbeddedDocuments = async (t, list) => list.map(d => { const it = { ...d, id: d._id ?? 'i' + Math.random().toString(36).slice(2, 6), toObject () { return { ...this } }, async delete () { items.splice(items.indexOf(this), 1) } }; items.push(it); return it })
  actor.deleteEmbeddedDocuments = async (t, ids) => { for (const id of ids) items.splice(items.findIndex(i => i.id === id), 1) }
  await actor.createEmbeddedDocuments('Item', [{ name: 'Prey Exclusion', type: 'feature' }])
  game.items = { contents: [{ name: 'Bond Famulus', toObject: () => ({ name: 'Bond Famulus', type: 'power' }) }] }
  game.packs = []
  c = C.cardFromTool('propose_sheet_edit', { name: 'Rosa', changes: 'Add: Bond Famulus\nRemove: Prey Exclusion\nAdd: Nonexistent Thing' })
  r = await A.applyNow(c); c.undo = r.undo
  ok(items.map(i => i.name).join() === 'Bond Famulus' && /not found: Nonexistent Thing/.test(r.result), 'sheet: items added and removed')
  await A.undoCard(c); ok(items.map(i => i.name).join() === 'Prey Exclusion', 'sheet items undone')
  // delete an actor, then Undo
  const created = []
  globalThis.Actor = { create: async (d) => { created.push(d); return d } }
  actors[1].toObject = () => ({ name: 'Rosa Vance', _id: 'a2' })
  c = C.cardFromTool('propose_remove', { kind: 'actor', name: 'Rosa Vance' }); ok(!A.appliesAtOnce(c), 'delete waits')
  r = await A.applyNow(c); c.undo = r.undo; ok(!actors.some(a => a.id === 'a2'), 'actor deleted')
  await A.undoCard(c); ok(created[0]?._id === 'a2', 'delete undone (recreated with its id)')
  ok(!(await T.runTool('propose_remove', { kind: 'actor', name: 'Travis' })).text.includes('applies on its own'), 'delete tool says it waits')
  // contact removal
  await A.applyCard(C.cardFromTool('propose_contact', { owner: 'Travis', name: 'Travis', remove: 'yes' })).catch(() => {})
  mods['vtm-chronicle-phone-map'].api.addPin = async p => { const x = { ...p, id: 'pin1' }; pins.push(x); return x }
  mods['vtm-chronicle-phone-map'].api.removePin = async id => { pins.splice(pins.findIndex(p => p.id === id), 1); return true }
  c = C.cardFromTool('propose_pin', { label: 'Kill site', where: 'x', vis: 'gm' }); ok(A.appliesAtOnce(c), 'GM-only pin at once')
  ok(!A.appliesAtOnce(C.cardFromTool('propose_pin', { label: 'Club', where: 'x', vis: 'public' })), 'public pin waits')
}
console.log(fail ? `${fail} failed` : 'costoryteller-reach-test: all passed')
if (fail) process.exit(1)
