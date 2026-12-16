// Phone: Dead Drop 0.2.0 (mission jobs; Hustle before 0.2): the rules, plus the ops run against a mocked Foundry as the lead GM.
//   node tests/jobs-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const R = await import('../vtm-chronicle-phone-jobs/scripts/rules.js')

// --- rules
const d = R.draftFromType('wet', { place: R.VEGAS_SPOTS[0], id: 'j1', now: 5 })
ok(d.type === 'wet' && d.risk === 4 && d.heat === 2 && d.pay.boon === 'Minor', 'wet work drafts risky with a boon and +2 Heat')
ok(d.pitch.includes('Fremont Street') && d.steps[0].text.includes('Fremont Street'), '{place} filled in pitch and steps')
ok(R.draftFromType('nope').type === 'custom', 'unknown type falls back to custom')
const broken = R.normalizeJob({ id: 'x', status: 'weird', risk: 99, pay: { cash: -5, boon: 'Huge' }, crew: ['a', 'a', 3], steps: ['one', '', { text: 'two', done: 1 }] })
ok(broken.status === 'draft' && broken.risk === 5 && broken.pay.cash === 0 && broken.pay.boon === '', 'broken job normalizes safely')
ok(broken.crew.length === 1 && broken.steps.length === 2 && broken.steps[1].done === true, 'crew deduped, empty steps dropped')
ok(R.normalizeJobs([{}, { id: 'y' }]).length === 1, 'jobs with no id are dropped')

const offered = R.normalizeJob({ id: 'o', status: 'offered', offeredTo: ['a', 'b'], crewMax: 2 })
ok(R.canAccept(offered, 'a') === 'accept' && R.canAccept(offered, 'c') === 'notOffered', 'accept only when offered to you')
const running = R.normalizeJob({ ...offered, status: 'active', crew: ['a'] })
ok(R.canAccept(running, 'b') === 'join' && R.canAccept(running, 'a') === 'already', 'second crew member can join')
ok(R.canAccept({ ...running, crew: ['a', 'b'] }, 'b') === 'already' && R.canAccept(R.normalizeJob({ ...running, crewMax: 1 }), 'b') === 'full', 'full crew blocks joining')
ok(R.canAccept(R.normalizeJob({ ...offered, status: 'done' }), 'a') === 'closed', 'closed jobs cannot be taken')

const list = R.normalizeJobs([
  { id: '1', status: 'offered', offeredTo: ['a'], offeredAt: 10 },
  { id: '2', status: 'offered', offeredTo: ['a'], declined: ['a'] },
  { id: '3', status: 'active', offeredTo: ['a'], crew: ['a'] },
  { id: '4', status: 'done', crew: ['a'], giverName: 'Vex', giverActorId: 'v', pay: { cash: 3000, boon: 'Trivial' }, paid: { cash: 3000, boon: 'Trivial' } },
  { id: '5', status: 'done', crew: ['a', 'b'], giverName: 'Vex', giverActorId: 'v', pay: { cash: 1000, split: 'split' } },
  { id: '6', status: 'failed', crew: ['a'] }
])
const mine = R.jobsFor(list, 'a')
ok(mine.offers.map(j => j.id).join() === '1' && mine.active.length === 1 && mine.history.length === 3, 'jobsFor splits offers/active/history and hides passed offers')
const st = R.statsFor(list, 'a')
ok(st.done === 2 && st.failed === 1 && st.cash === 3500 && st.boons === 1, 'stats: done, blown, cash (split counted), boons')
ok(st.givers[0].name === 'Vex' && st.givers[0].count === 2 && st.rep.label === 'Runner', 'who trusts you, rep tier')
ok(R.repTier(0).label === 'Unknown' && R.repTier(10).label === 'Made' && R.repTier(20).next === null, 'rep tiers')
ok(R.payoutFor(R.normalizeJob({ pay: { cash: 1001, split: 'split' }, crew: ['a', 'b'] })).cash === 500, 'split rounds down')
ok(R.payoutFor(R.normalizeJob({ pay: { cash: 1000 }, crew: ['a', 'b'] })).cash === 1000, 'each gets the full amount')
ok(R.expiringAtDawn(R.normalizeJobs([{ id: 'a', status: 'offered' }, { id: 'b', status: 'offered', expireAtDawn: false }, { id: 'c', status: 'active' }])).join() === 'a', 'only unanswered offers go cold')
ok(R.parseCash('$12,500') === 12500 && R.parseCash('2.5k') === 2500 && R.parseCash('1m') === 1e6 && Number.isNaN(R.parseCash('lots')) && R.parseCash('') === 0, 'parseCash')
ok(R.payLine(R.normalizeJob({ pay: { cash: 2000, boon: 'Minor' } })) === '$2,000 + a Minor boon', 'payLine')
const pin = R.pinItem(d, { id: 'p', userId: 'u1', now: 1 })
ok(pin.vis === 'private' && pin.creatorUserId === 'u1' && pin.kind === 'kill' && pin.jobId === 'j1' && pin.lat === R.VEGAS_SPOTS[0].lat, 'pin is private to the player, right kind')
ok(R.pinItem(R.normalizeJob({ id: 'n' }), { id: 'p', userId: 'u', now: 1 }) === null, 'no place, no pin')

ok(R.pinnedAddress("\u{1F4CD} 1001 F Street. That's Sunday's last known address, baby.") === '1001 F Street', 'pinnedAddress: the address after the pin')
ok(R.pinnedAddress('\u{1F4CD}\uFE0F 2121 S Las Vegas Blvd\nCome alone.') === '2121 S Las Vegas Blvd' && R.pinnedAddress('No pin here.') === '', 'pinnedAddress: up to the line end; none without a pin')

// --- ops against a mocked Foundry (this client is the lead GM)
const settings = new Map([['jobs', []], ['textOffers', true], ['appName', 'Hustle']])
const wire = []
const notes = []
const texts = []
const deposits = []
const flagStore = (obj) => ({
  _flags: obj,
  getFlag (m, k) { return this._flags[m]?.[k] },
  async setFlag (m, k, v) { this._flags[m] = this._flags[m] || {}; this._flags[m][k] = structuredClone(v) }
})
const users = [
  { id: 'gm', name: 'GM', isGM: true, ...flagStore({}) },
  { id: 'u1', name: 'Sushi', isGM: false, ...flagStore({}) },
  { id: 'u2', name: 'Gumi', isGM: false, ...flagStore({}) }
]
const actor = (id, name, owner) => ({ id, name, img: `${id}.png`, type: 'vampire', hasPlayerOwner: !!owner, testUserPermission: (u) => owner === u.id })
const actors = [actor('a1', 'Mara', 'u1'), actor('a2', 'Dex', 'u2'), actor('spc', 'Vex Calloway', null)]
const journals = [
  { owner: 'u1', items: {} }, { owner: 'u2', items: {} }
].map(s => ({
  getFlag: (m, k) => (k === 'isMapStore' ? true : k === 'owner' ? s.owner : undefined),
  items: s.items,
  async update (patch) {
    for (const [k, v] of Object.entries(patch)) {
      const id = k.split('.').pop()
      if (id.startsWith('-=')) delete s.items[id.slice(2)]
      else s.items[id] = v
    }
  },
  s
}))
let rid = 0
const modules = {
  'vtm-chronicle-phone': { active: true, api: { pushNotification: async (n, u) => notes.push({ ...n, user: u.id }), portraitOf: () => null } },
  'vtm-chronicle-phone-map': { active: true, api: { KINDS: { kill: { icon: 'fa-skull' }, transit: { icon: 'fa-car' } } } },
  'vtm-chronicle-phone-messages': { active: true, api: { send: async (f, t, text) => { texts.push({ f, t, text }); return { id: 'm' } } } },
  'vtm-chronicle-phone-bank': { active: true, api: { deposit: async (x) => { deposits.push(x); return { status: 'ok' } } } },
  'vtm-chronicle-phone-contacts': { active: true },
  'vtm-chronicle-core': { active: true, api: { wire: { emit: (type, data) => wire.push({ type, ...data }) } } }
}
globalThis.foundry = { utils: { randomID: () => `id${++rid}` } }
globalThis.game = {
  user: users[0],
  users: Object.assign(users, { activeGM: users[0], get: (id) => users.find(u => u.id === id) }),
  actors: Object.assign(actors, { get: (id) => actors.find(a => a.id === id) }),
  journal: journals,
  modules: { get: (id) => modules[id] },
  settings: { get: (m, k) => structuredClone(settings.get(k)), set: async (m, k, v) => settings.set(k, structuredClone(v)) },
  socket: { emit () {}, on () {} }
}

const S = await import('../vtm-chronicle-phone-jobs/scripts/store.js')
let res = await S.request('save', { job: { type: 'wet', title: 'Quiet the singer', giverActorId: 'spc', giverName: 'Vex', pitch: 'Need a favor.', place: R.VEGAS_SPOTS[0], pay: { cash: 4000, split: 'split', boon: 'Minor' }, crewMax: 2, heat: 2, offeredTo: ['a1', 'a2'], steps: ['Find her', 'Finish it'] } })
ok(res.status === 'ok' && res.job.status === 'draft' && S.getJobs().length === 1, 'save makes a draft')
const id = res.job.id
ok((await S.request('offer', { jobId: 'zz' })).status === 'error', 'offer of a missing job fails')
res = await S.request('offer', { jobId: id })
ok(res.job.status === 'offered' && res.job.offeredAt > 0, 'offer sends it out')
const chat = () => (settings.get('chats') ?? {})[id] ?? []
ok(texts.length === 0 && chat().length === 1 && chat()[0].by === null && chat()[0].loc && chat()[0].text === 'Need a favor.', '0.3: the pitch lands in the job\'s encrypted chat in Dead Drop, not in Messages')
const offerNotes = notes.filter(n => n.user === 'u1' || n.user === 'u2')
ok(offerNotes.length === 2 && offerNotes.every(n => n.params?.chat === true && n.params.jobId === id && /Encrypted/.test(n.body) && !/favor/.test(n.body)), 'each player gets one buzz that opens the chat, without the text in it')
ok(S.getJob(id).sentTo.length === 2, 'sentTo records who heard')
res = await S.request('offer', { jobId: id })
ok(res.sent === 0 && chat().length === 1, 'sending again does not repeat the pitch')
ok(wire.some(w => w.type === 'job.offered'), 'job.offered on the wire')

// a player asks (simulate the allowed() check by calling as GM with actorId)
res = await S.request('accept', { jobId: id, actorId: 'a1' })
ok(res.status === 'ok' && res.job.status === 'active' && res.job.crew.join() === 'a1', 'accept starts the job')
ok(journals[0].s.items[res.job.pins.u1]?.vis === 'private' && journals[0].s.items[res.job.pins.u1].icon === 'fa-skull', 'a private pin lands in the player\'s own map store')
ok(!res.job.pins.u2 && Object.keys(journals[1].s.items).length === 0, 'nobody else gets the pin')
ok(notes.some(n => n.user === 'gm' && /Mara took a job/.test(n.title)), 'the GM hears about it')
ok((await S.request('accept', { jobId: id, actorId: 'a1' })).status === 'error', 'cannot accept twice')
res = await S.request('accept', { jobId: id, actorId: 'a2' })
ok(res.job.crew.length === 2 && res.job.pins.u2 && notes.some(n => n.user === 'u1' && /Dex is in/.test(n.title)), 'second member joins, gets a pin, the crew hears')
ok((await S.request('step', { jobId: id, stepId: res.job.steps[0].id, done: true, actorId: 'a2' })).job.steps[0].done, 'crew ticks a step')
ok((await S.request('step', { jobId: id, stepId: res.job.steps[0].id, done: true, actorId: 'spc' })).status === 'error', 'outsider cannot tick')

res = await S.request('resolve', { jobId: id, outcome: 'done', note: 'Nice work.' })
ok(res.status === 'ok' && res.job.status === 'done' && res.problems.length === 0, 'done settles cleanly')
ok(deposits.length === 2 && deposits.every(x => x.amount === 2000 && x.from === 'Vex'), 'split pay: $2,000 each from Vex')
const c1 = users[1].getFlag('vtm-chronicle-phone-contacts', 'contacts')
ok(c1?.[0]?.actorId === 'spc' && c1[0].boonsOwing[0].level === 'Minor', 'the boon lands in the player\'s Contacts (contact made if missing)')
ok(Object.keys(journals[0].s.items).length === 0 && Object.keys(journals[1].s.items).length === 0 && Object.keys(res.job.pins).length === 0, 'pins removed')
ok(wire.some(w => w.type === 'job.done' && w.data.cash === 2000), 'job.done on the wire')
ok((await S.request('resolve', { jobId: id, outcome: 'failed' })).status === 'error', 'a settled job cannot be settled again')

// failure: Heat on the wire for the Heat module
res = await S.request('save', { job: { type: 'pickup', giverName: 'A stranger', offeredTo: ['a1'], heat: 1, place: R.VEGAS_SPOTS[3] } })
const id2 = res.job.id
await S.request('offer', { jobId: id2 })
ok(texts.length === 0 && !(settings.get('chats') ?? {})[id2] && notes.at(-1).params?.chat === false, 'no pitch: nothing in the chat, the buzz opens the job page')
ok(!(settings.get('chats') ?? {})[id], 'the paid job\'s chat deleted itself')
ok(notes.some(n => n.user === 'u1' && n.title === 'A stranger has work' && n.params.jobId === id2 && n.params.actorId === 'a1' && n.appId === S.MODULE_ID), 'no text: a Hustle notification that opens the job instead')
await S.request('accept', { jobId: id2, actorId: 'a1' })
res = await S.request('resolve', { jobId: id2, outcome: 'failed', note: 'Cops everywhere.' })
const f = wire.find(w => w.type === 'job.failed')
ok(f && f.data.heat === 1 && f.data.actorIds.join() === 'a1' && f.actorId === 'a1' && f.location?.lat === R.VEGAS_SPOTS[3].lat, 'job.failed carries heat, crew and place')
ok(notes.some(n => n.user === 'u1' && n.body === 'Cops everywhere.'), 'the crew gets the last word')

// decline + dawn
res = await S.request('save', { job: { type: 'tail', offeredTo: ['a1', 'a2'] } })
const id3 = res.job.id
await S.request('offer', { jobId: id3 })
await S.request('decline', { jobId: id3, actorId: 'a1' })
ok(R.jobsFor(S.getJobs(), 'a1').offers.length === 0 && R.jobsFor(S.getJobs(), 'a2').offers.length === 1, 'pass hides it for that character only')
const before = notes.length
res = await S.request('offer', { jobId: id3, nudge: true })
ok(res.sent === 1 && notes.length === before + 1 && notes.at(-1).user === 'u2' && /waiting/.test(notes.at(-1).title), 'nudge reaches only who has not answered (not who passed)')
res = await S.request('expireDawn')
ok(res.expired.join() === id3 && S.getJob(id3).status === 'expired', 'unanswered offer goes cold at dawn')
ok((await S.request('remove', { jobId: id3 })).status === 'ok' && !S.getJob(id3), 'delete a closed job')

// editing keeps who's on it
res = await S.request('save', { job: { ...S.getJob(id), title: 'Renamed', status: 'draft', crew: [] } })
ok(res.job.title === 'Renamed' && res.job.status === 'done' && res.job.crew.length === 2, 'edit cannot rewrite status or crew')

// moving a running job moves its pins
res = await S.request('save', { job: { type: 'pickup', giverName: 'X', offeredTo: ['a1'], place: R.VEGAS_SPOTS[0] } })
const id4 = res.job.id
await S.request('offer', { jobId: id4 })
await S.request('accept', { jobId: id4, actorId: 'a1' })
const pin1 = S.getJob(id4).pins.u1
res = await S.request('save', { job: { ...S.getJob(id4), place: R.VEGAS_SPOTS[5] } })
const pin2 = res.job.pins.u1
ok(pin2 && pin2 !== pin1 && !journals[0].s.items[pin1] && journals[0].s.items[pin2].lat === R.VEGAS_SPOTS[5].lat, 'edit that moves a running job re-pins it')
res = await S.request('save', { job: { ...S.getJob(id4), title: 'Same place' } })
ok(res.job.pins.u1 === pin2, 'an edit that keeps the place keeps the pin')
ok((await S.request('save', { job: { type: 'pickup', status: 'done', id: '' } })).job.status === 'draft', 'a new job always starts as a draft')

// a player with two characters
const bri = { id: 'u3', name: 'Bri', isGM: false, character: null, ...flagStore({}) }
const nitro = actor('n1', 'Nitro', 'u3'); const velvet = actor('v1', 'Velvet', 'u3')
actors.push(nitro, velvet, { ...actor('g1', 'Coterie', 'u3'), type: 'group' }); users.push(bri); bri.character = nitro
const chars = S.charactersOf(bri)
ok(chars.map(a => a.id).join() === 'n1,v1', 'charactersOf: assigned character first, other owned PCs, no group actors')
ok(S.charactersOf(bri, velvet).map(a => a.id).join() === 'v1' && S.charactersOf(users[0]).length === 0, 'pinned NPC phone = that actor; GM = none')

// a second GM's ops go to the lead GM (socket), not run locally
const gm2 = { id: 'gm2', name: 'Yami', isGM: true, ...flagStore({}) }
let emitted = null
game.user = gm2
game.socket.emit = (ch, msg) => { emitted = msg }
const pending = S.request('resolve', { jobId: id4, outcome: 'cancelled' })
ok(emitted?.op === 'resolve' && emitted.userId === 'gm2', 'a non-lead GM sends ops to the lead GM')
game.user = users[0]
void pending
game.socket.emit = () => {}

// ================================================================ 0.2
// --- rules
const base = R.normalizeJob({ id: 'g', status: 'active', giverActorId: 'spc', giverName: 'Vex', crew: ['a', 'b'], pay: { cash: 4000, split: 'split', boon: 'Minor' } })
let lines = R.settlePay(base, { grade: 'messy' })
ok(lines.length === 2 && lines[0].cash === 1000 && lines[0].boon === 'Trivial', 'messy: half pay, boon a level down, split')
lines = R.settlePay(base, { grade: 'bonus', present: ['a'] })
ok(lines.length === 1 && lines[0].actorId === 'a' && lines[0].cash === 6000, 'bonus 150%, split among who showed up only')
lines = R.settlePay(R.normalizeJob({ ...base, pay: { cash: 1000 } }), { grade: 'clean', bonusOf: id => (id === 'a' ? 0.25 : 0) })
ok(lines[0].cash === 1250 && lines[1].cash === 1000 && lines[0].bonus === 0.25, 'trust bonus on top, per person')
ok(R.settlePay(base, { grade: 'clean', cash: 3000 })[0].cash === 1500, 'edited total wins')
const hist = R.normalizeJobs([
  { id: 't1', status: 'done', grade: 'clean', giverActorId: 'spc', crew: ['a'] },
  { id: 't2', status: 'done', grade: 'bonus', giverActorId: 'spc', crew: ['a', 'b'], present: ['a'] },
  { id: 't3', status: 'failed', giverActorId: 'spc', crew: ['b'] },
  { id: 't4', status: 'done', grade: 'messy', giverActorId: 'spc', crew: ['a'] }
])
ok(R.trustWith(hist, 'a', 'spc').label === 'Trusted' && R.trustWith(hist, 'a', 'spc').bonus === 0.1, 'trust: clean +1, bonus +2, messy 0 -> Trusted (+10%)')
ok(R.trustWith(hist, 'b', 'spc').label === 'Stranger' && R.trustWith(hist, 'b', 'spc').score === -2, 'absent from t2 does not count; blown -2')
ok(R.trustList(hist, 'a')[0].tier.id === 2, 'trustList per giver')
ok(R.statsFor(hist, 'b').done === 0 && R.statsFor(hist, 'a').done === 3, 'stats count only who showed up')
const folded = R.foldGivers([{ id: 's1', name: 'Painted-Face Soldier 1' }, { id: 's2', name: 'Painted-Face Soldier 2' }, { id: 'v', name: 'Vex' }, { id: 'z', name: 'Agent 47' }], { v: 3 })
ok(folded[0].name === 'Vex' && folded.some(g => g.many && g.name === 'Painted-Face Soldier' && g.ids.length === 2), 'From list: most used first, numbered copies folded')
ok(folded.find(g => g.ids.includes('z')).name === 'Agent 47' && !folded.find(g => g.ids.includes('z')).many, 'a lone numbered name stays as it is')
const chain = R.normalizeJobs([{ id: 'c1', status: 'waiting', chainFrom: 'p', chainWhen: 'done' }, { id: 'c2', status: 'waiting', chainFrom: 'p', chainWhen: 'failed' }, { id: 'c3', status: 'waiting', chainFrom: 'p', chainWhen: 'any' }])
let cn = R.chainNext(chain, 'p', 'done')
ok(cn.unlock.join() === 'c1,c3' && cn.drop.join() === 'c2', 'chains: done unlocks done/any, drops failed')
ok(R.chainNext(chain, 'p', 'cancelled').unlock.length === 0, 'called off: every follow-up drops')
const boardJob = R.normalizeJob({ id: 'bj', status: 'offered', open: true, minTrust: 2, giverActorId: 'spc' })
ok(R.canAccept(boardJob, 'x', { tier: 1 }) === 'locked' && R.canAccept(boardJob, 'x', { tier: 2 }) === 'accept' && R.canAccept(boardJob, 'x', { tier: 3, cold: true }) === 'cold', 'board: trust gate and cold')
ok(R.canAccept(R.normalizeJob({ ...boardJob, open: false }), 'x', { tier: 3 }) === 'notOffered', 'not on the board: offer only')
const bf = R.boardFor([boardJob], 'x', { tierOf: () => 1, coldOf: () => false })
ok(bf.length === 1 && bf[0].locked, 'board shows locked jobs')
ok(R.boardFor([boardJob], 'x', { tierOf: () => 3, coldOf: () => true }).length === 0, 'cold giver hidden from the board')
ok(R.coldEntry([{ giver: 'spc', actorId: 'a', until: 5, untilAt: 0 }], 'spc', 'a', { night: 4 }) && !R.coldEntry([{ giver: 'spc', actorId: 'a', until: 5 }], 'spc', 'a', { night: 5 }), 'cold until the night')
const tpl = R.templateFromJob(base, { id: 'tp' })
ok(tpl.giverActorId === 'spc' && /Vex's usual/.test(tpl.name) && R.draftFromTemplate(tpl).status === 'draft' && R.draftFromTemplate(tpl).crew.length === 0, 'templates')

// --- ops
const groups = []
const heatRaised = []
const hits = []
const plays = []
const finishes = []
modules['vtm-chronicle-phone-messages'].api.createGroup = async (by, name, members) => { const g = { id: `grp${groups.length}`, by, name, members: [...members], msgs: [] }; groups.push(g); return g }
modules['vtm-chronicle-phone-messages'].api.getGroup = (id) => groups.find(g => g.id === id) ?? null
modules['vtm-chronicle-phone-messages'].api.addToGroup = async (id, by, who) => { groups.find(g => g.id === id).members.push(who) }
modules['vtm-chronicle-phone-messages'].api.sendGroup = async (id, from, text) => { const m = { from, text }; groups.find(g => g.id === id)?.msgs.push(m); return m }
modules['vtm-chronicle-heat'] = { active: true, api: { raise: async (id, n, why) => heatRaised.push({ id, n, why }) } }
modules['vtm-chronicle-phone-holdings'] = { active: true, api: { hit: async (spec) => hits.push(spec), state: () => ({ props: [] }) } }
modules['vtm-chronicle-soundboard'] = { active: true, api: { play: (id, o) => plays.push({ id, ...o }), pads: () => [{ id: 'st-jackpot' }, { id: 'st-sirens' }, { id: 'st-riser' }] } }
game.socket.emit = (ch, msg) => { if (msg.type === 'finish') finishes.push(msg) }
settings.set('desk', null)
res = await S.request('save', { job: { type: 'protect', giverActorId: 'spc', giverName: 'Vex', brief: 'They come at two. Bring friends.', offeredTo: ['a1', 'a2'], crewMax: 2, pay: { cash: 2000 }, heat: 1, holding: { propId: 'prop1', label: 'The Velvet Room', kind: 'protect' }, place: R.VEGAS_SPOTS[1] } })
const pj = res.job.id
ok(res.job.holding?.propId === 'prop1', 'a job keeps the place it is tied to')
res = await S.request('save', { job: { type: 'retrieve', giverActorId: 'spc', giverName: 'Vex', chainFrom: pj, chainWhen: 'any', pay: { cash: 5000 } } })
const kid = res.job.id
ok(res.job.status === 'waiting', 'a follow-up waits for its job')
await S.request('offer', { jobId: pj })
await S.request('accept', { jobId: pj, actorId: 'a1' })
const pchat = () => (settings.get('chats') ?? {})[pj] ?? []
ok(groups.length === 0 && pchat().at(-1)?.sys && pchat().at(-1).text === "Mara's in.", '0.3: taking a job is announced in the job\'s encrypted chat; no Messages group')
await S.request('accept', { jobId: pj, actorId: 'a2' })
ok(/Dex is in too/.test(pchat().at(-1).text), 'the second crew member is announced in the same chat')
// talking in the chat
res = await S.request('say', { jobId: pj, actorId: 'a2', text: 'On my way.' })
ok(res.status === 'ok' && pchat().at(-1).by === 'a2' && pchat().at(-1).text === 'On my way.', 'a crew member says something')
const sayNotes = notes.slice(-3)
ok(sayNotes.some(n => n.user === 'u1' && n.params?.chat && n.body === 'Encrypted message') && sayNotes.some(n => n.user === 'gm' && n.body === 'On my way.') && !sayNotes.some(n => n.user === 'u2'), 'the others are buzzed (players without the text), the speaker is not')
res = await S.request('say', { jobId: pj, text: 'Good. Quiet now.' })
ok(res.status === 'ok' && pchat().at(-1).by === null, 'the Storyteller speaks as the giver')
globalThis.localStorage = { getItem: () => null, setItem () {} }
const CH = await import('../vtm-chronicle-phone-jobs/scripts/chat.js')
ok(CH.unreadIn(pj, null) === 1 && CH.unreadIn(pj, ['a1']) === 4, 'unread: the Storyteller sees player lines as new, a player sees everyone else\'s')
ok((await S.request('say', { jobId: pj, actorId: 'spc', text: 'hi' })).status === 'error', 'someone not in the chat cannot post in it')
ok((await S.request('say', { jobId: pj, actorId: 'a1', text: '   ' })).status === 'error', 'an empty message is refused')
const depBefore = deposits.length
res = await S.request('resolve', { jobId: pj, outcome: 'failed', present: ['a1'], note: 'They burned it down.' })
ok(res.status === 'ok' && S.getJob(pj).present.join() === 'a1', 'blown, only Mara showed up')
const f2 = wire.filter(w => w.type === 'job.failed').at(-1)
ok(f2.data.actorIds.join() === 'a1' && f2.data.heat === 1, 'only who showed up takes the Heat')
ok(hits.length === 1 && hits[0].propId === 'prop1', 'a blown protection job hits the place')
ok(S.getCold().filter(c => c.giver === 'spc').map(c => c.actorId).join() === 'a1', 'the SPC goes cold on who blew it (only them)')
ok(finishes.length === 1 && finishes[0].userId === 'u1' && finishes[0].card.kind === 'failed', 'the finish card goes to the crew who showed up')
ok(plays.at(-1)?.id === 'st-sirens' && plays.at(-1).users.join() === 'u1', 'Sirens sting to the crew only')
ok(pchat().length === 0 && (await S.request('say', { jobId: pj, actorId: 'a1', text: 'hello?' })).reason === 'closed', 'the moment it is blown, its chat deletes itself and takes no more messages')
ok(deposits.length === depBefore, 'blown pays nothing')
const kidJob = S.getJob(kid)
ok(kidJob.status === 'offered' && kidJob.offeredTo.join() === 'a1' && res.unlocked === 1, 'the follow-up goes out on its own, to who showed up')
const cold = S.standing(kidJob, 'a1')
ok(cold.cold, 'Mara is cold with Vex now')
ok((await S.request('accept', { jobId: kid, actorId: 'a1' })).status === 'ok', 'a job offered straight to you can still be taken while cold')
await S.request('warm', { giver: 'spc', actorId: 'a1' })
ok(!S.getCold().some(c => c.giver === 'spc'), 'the GM can warm an SPC up early')
res = await S.request('resolve', { jobId: kid, outcome: 'done', grade: 'messy' })
ok(deposits.at(-1).amount === 2500 && heatRaised.at(-1)?.id === 'a1' && heatRaised.at(-1).n === 1, 'messy: half pay and +1 Heat by hand')
ok(wire.filter(w => w.type === 'job.done').at(-1).data.grade === 'messy' && finishes.at(-1).card.kind === 'messy' && plays.at(-1).id === 'st-riser', 'messy on the wire, card and sting')
ok(S.getJob(kid).paid.each.a1 === 2500, 'paid per person is kept')

// the open board
const noteCount = notes.length
res = await S.request('save', { job: { type: 'pickup', giverActorId: 'spc', giverName: 'Vex', open: true, minTrust: 0, pay: { cash: 500 } } })
const bid = res.job.id
res = await S.request('offer', { jobId: bid })
ok(res.status === 'ok' && res.job.status === 'offered', 'a board job goes out with nobody named')
ok(notes.slice(noteCount).some(n => /posted a job/.test(n.title)), 'players hear about it once, quietly')
ok((await S.request('accept', { jobId: bid, actorId: 'a2' })).status === 'ok', 'anyone can take it off the board')
res = await S.request('save', { job: { type: 'pickup', giverActorId: 'spc', giverName: 'Vex', open: true, minTrust: 3 } })
await S.request('offer', { jobId: res.job.id })
ok((await S.request('accept', { jobId: res.job.id, actorId: 'a2' })).reason === 'locked', 'inner-circle board jobs are locked to strangers')

// 0.3: an offer to several characters shares one encrypted chat; nothing goes to Messages
const textsBefore = texts.length
res = await S.request('save', { job: { type: 'pickup', giverActorId: 'spc', giverName: 'Vex', pitch: 'Two of you. Tonight.', brief: 'The package is hot. Do not open it.', offeredTo: ['a1', 'a2'], crewMax: 2 } })
const gj = res.job.id
await S.request('offer', { jobId: gj })
const gchat = () => (settings.get('chats') ?? {})[gj] ?? []
ok(gchat().length === 1 && gchat()[0].text === 'Two of you. Tonight.' && texts.length === textsBefore && groups.length === 0, 'offer to two: one shared chat with the pitch, no texts, no group')
ok(S.chatMembers(S.getJob(gj)).join() === 'a1,a2', 'both are in the chat before anyone answers')
await S.request('decline', { jobId: gj, actorId: 'a2' })
ok(S.chatMembers(S.getJob(gj)).join() === 'a1' && (await S.request('say', { jobId: gj, actorId: 'a2', text: 'x' })).status === 'error', 'who passes leaves the chat')
await S.request('accept', { jobId: gj, actorId: 'a1' })
ok(gchat().at(-1).text === "Mara's in.", 'the taker is announced')
await S.request('resolve', { jobId: gj, outcome: 'cancelled' })
ok(!(settings.get('chats') ?? {})[gj], 'called off: the chat is gone')
// expired at dawn and removed drafts burn too; burn sweeps leftovers
settings.set('chats', { ...(settings.get('chats') ?? {}), ghost: [{ id: 'x', by: null, text: 'old', at: 1 }] })
await S.request('burn')
ok(!(settings.get('chats') ?? {}).ghost, 'burn wipes chats of jobs that are not running')
res = await S.request('save', { job: { type: 'pickup', giverActorId: 'spc', giverName: 'Vex', pitch: 'Sent before 0.3.', offeredTo: ['a1'], place: R.VEGAS_SPOTS[2] } })
const oj = res.job.id
await S.request('offer', { jobId: oj })
const wiped = settings.get('chats'); delete wiped[oj]; settings.set('chats', wiped)
await S.request('burn')
ok(((settings.get('chats') ?? {})[oj] ?? [])[0]?.text === 'Sent before 0.3.' && settings.get('chats')[oj][0].loc, 'a running job sent before the chat gets its pitch put in the chat on start')
await S.request('resolve', { jobId: oj, outcome: 'cancelled' })
game.user = users[1]
ok((await S.request('burn')).status !== 'ok', 'a player cannot run burn')
game.user = users[0]
res = await S.request('save', { job: { type: 'pickup', giverActorId: 'spc', giverName: 'Vex', pitch: 'Cold by morning.', offeredTo: ['a2'] } })
const ej = res.job.id
await S.request('offer', { jobId: ej })
ok(((settings.get('chats') ?? {})[ej] ?? []).length === 1, 'a lone offer gets its own chat')
await S.request('expireDawn', {})
ok(S.getJob(ej).status === 'expired' && !(settings.get('chats') ?? {})[ej], 'gone cold at dawn: its chat deletes itself')

// templates
res = await S.request('saveTemplate', { template: R.templateFromJob(S.getJob(bid), { id: '' }) })
ok(res.status === 'ok' && S.getTemplates().length === 1 && S.getTemplates()[0].giverActorId === 'spc', 'save an SPC\'s usual')
await S.request('removeTemplate', { id: res.template.id })
ok(S.getTemplates().length === 0, 'forget it')
ok(S.appName() === 'Dead Drop', 'a world on the old default name shows the new one')
settings.set('appName', 'Side Gigs')
ok(S.appName() === 'Side Gigs', 'a custom name stays')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
