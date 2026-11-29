// Phone: Nightcap 0.1.0: the pure rules, plus the store run against a mocked Foundry as the lead GM.
//   node tests/dating-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const D = await import('../vtm-chronicle-phone-dating/scripts/data.js')

// --- vibes and badges
const c1 = { id: 'abc', name: 'Jess', resonance: 'melancholic', intensity: 'acute' }
const v1 = D.vibesFor(c1)
ok(v1.filter(t => D.VIBES.melancholic.includes(t)).length === 3, 'acute shows three matching vibe tags')
ok(D.vibesFor({ ...c1, intensity: 'fleeting' }).filter(t => D.VIBES.melancholic.includes(t)).length === 1, 'fleeting shows one')
ok(D.vibesFor({ ...c1, intensity: 'intense' }).filter(t => D.VIBES.melancholic.includes(t)).length === 2, 'intense shows two')
ok(JSON.stringify(D.vibesFor(c1)) === JSON.stringify(v1), 'vibes are stable per profile')
ok(D.badgeFor(c1) === 'Rare Find' && D.badgeFor({ ...c1, intensity: 'intense' }) === 'Top Pick' && D.badgeFor({ ...c1, intensity: 'fleeting' }) === null, 'badges by intensity')
ok(D.badgeFor({ resonance: 'none', intensity: 'acute' }) === null, 'no badge for empty blood')
ok(D.normResonance('SANGUINE') === 'sanguine' && D.normResonance('x') === 'none', 'resonance normalizes')

// --- the deck
const R = [
  { id: 'a', name: 'A', distance: 9 }, { id: 'b', name: 'B', distance: 2 }, { id: 'c', name: 'C', distance: 5, forActors: ['other'] },
  { id: 'd', name: 'D', distance: 1, active: false }, { id: 'e', name: 'E', distance: 3, gone: true }, { id: 'f', name: 'F', distance: 4, forActors: ['me'] }
]
let deck = D.buildDeck(R, { actorId: 'me', swipes: {}, hunger: 4 })
ok(deck.map(x => x.id).join() === 'b,f,a', 'Hunger 4: nearest first, hidden/dead/other-targeted left out')
deck = D.buildDeck(R, { actorId: 'me', swipes: { b: { v: 'pass' } }, hunger: 1 })
ok(deck.length === 2 && !deck.some(x => x.id === 'b'), 'swiped profiles leave the deck')
ok(D.matchChance(60, 'shot') === 80 && D.matchChance(95, 'shot') === 100 && D.matchChance(undefined) === 60, 'match chance')
ok(D.beastOverrides(5, 0.1) && !D.beastOverrides(5, 0.5) && !D.beastOverrides(4, 0.1), 'Beast overrides one pass in three at Hunger 5 only')

// --- dice
let r = D.countPool([6, 7, 2], [1], 2)
ok(r.successes === 2 && r.ok && !r.bestial, '6+ counts')
r = D.countPool([10, 3], [10], 3)
ok(r.successes === 4 && r.critical && r.messy, 'a pair of 10s with a Hunger 10 is a messy critical')
r = D.countPool([10, 10], [2], 3)
ok(r.critical && !r.messy, 'a pair of normal 10s is a clean critical')
r = D.countPool([3, 4], [1], 1)
ok(!r.ok && r.bestial, 'failure with a Hunger 1 is bestial')
ok(D.hungerDiceIn(3, 5) === 3 && D.hungerDiceIn(6, 2) === 2, 'Hunger dice capped at the pool')

// --- generator and normalizing
let seed = 1
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
for (let i = 0; i < 50; i++) {
  const g = D.generateProfile({ rnd })
  if (!(g.name && g.age >= 21 && g.age <= 45 && D.RESONANCES.includes(g.resonance) && D.INTENSITIES.includes(g.intensity) && g.prompts.length === 2 && g.prompts[0].q !== g.prompts[1].q)) { ok(false, `generated profile ${JSON.stringify(g)}`); break }
}
ok(true, 'generator')
ok(D.generateProfile({ rnd, resonance: 'choleric', intensity: 'acute' }).resonance === 'choleric', 'generator honors a fixed resonance')
const n = D.normalizeProfile({ name: 'x'.repeat(90), age: 12, prompts: [{ q: 'a', a: '' }, { q: 'b', a: 'c' }], resonance: 'weird' })
ok(n.name.length === 40 && n.age === 18 && n.prompts.length === 1 && n.resonance === 'none' && n.active, 'normalizeProfile clamps')
const s = D.normalizeSecret({ interest: 300, replyMode: 'nope' })
ok(s.interest === 100 && s.replyMode === 'auto' && s.difficulty === 3, 'normalizeSecret clamps')

// ------------------------------------------------------------ mocked Foundry
const settings = new Map()
const setPath = (obj, path, val) => {
  const parts = path.split('.')
  let o = obj
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i]
    if (k.startsWith('-=')) return
    o[k] ??= {}
    o = o[k]
  }
  const last = parts.at(-1)
  if (last.startsWith('-=')) delete o[last.slice(2)]
  else if (val && typeof val === 'object' && !Array.isArray(val) && o[last] && typeof o[last] === 'object') Object.assign(o[last], structuredClone(val))
  else o[last] = structuredClone(val)
}
class Doc {
  constructor (data) { Object.assign(this, structuredClone(data)); this.flags ??= {} }
  getFlag (scope, key) { return this.flags?.[scope]?.[key] }
  async update (upd) { for (const [k, v] of Object.entries(upd)) setPath(this, k, v); return this }
  async setFlag (scope, key, v) { return this.update({ [`flags.${scope}.${key}`]: v }) }
  testUserPermission (u) { return this.ownerIds?.includes(u.id) }
}
const actors = [new Doc({ id: 'pc1', name: 'Mara', type: 'vampire', hasPlayerOwner: true, ownerIds: ['u1'], system: { hunger: { value: 4 }, attributes: { charisma: { value: 3 } }, skills: { subterfuge: { value: 2 } } } })]
const journals = []
const chats = []
const notes = []
const wires = []
let idn = 0
globalThis.foundry = { utils: { randomID: () => `id${++idn}`, deepClone: (x) => structuredClone(x), hasProperty: () => true } }
globalThis.JournalEntry = { create: async (d) => { const j = new Doc({ ...d, id: `j${++idn}` }); journals.push(j); return j } }
globalThis.ChatMessage = { create: async (d) => chats.push(d) }
globalThis.ui = { notifications: { info: () => {}, warn: () => {}, error: () => {} } }
globalThis.game = {
  user: { id: 'gm', isGM: true },
  users: Object.assign([{ id: 'gm', isGM: true }, { id: 'u1', isGM: false }], { activeGM: { id: 'gm' } }),
  actors: { get: (id) => actors.find(a => a.id === id), contents: actors },
  journal: { find: (fn) => journals.find(fn) },
  settings: {
    get: (m, k) => { if (!settings.has(`${m}.${k}`)) throw new Error('unset'); return structuredClone(settings.get(`${m}.${k}`)) },
    set: async (m, k, v) => settings.set(`${m}.${k}`, structuredClone(v))
  },
  modules: {
    get: (id) => ({
      'vtm-chronicle-phone': { active: true, api: { pushNotification: async (n, u) => notes.push({ ...n, to: u.id }) } },
      'vtm-chronicle-core': { active: true, api: { wire: { emit: (t, d) => wires.push({ t, ...d }), isLeadGM: () => true } } }
    })[id]
  }
}
settings.set('vtm-chronicle-phone-dating.instant', true)
settings.set('vtm-chronicle-phone-dating.roster', [])

const S = await import('../vtm-chronicle-phone-dating/scripts/store.js')
const wait = (ms) => new Promise(r => setTimeout(r, ms))
const mara = actors[0]

await S.ensureNotesJournal()
ok(journals.length === 1 && journals[0].ownership.default === 0, 'Storyteller notes journal is hidden from players')
const autoId = await S.saveProfile({ name: 'Jess', age: 27, resonance: 'sanguine', intensity: 'intense', opener: 'hey you' }, { interest: 100, replyMode: 'auto', difficulty: 3, secret: 'her ex is a cop' })
const gmId = await S.saveProfile({ name: 'Theo', age: 33, resonance: 'melancholic', intensity: 'acute' }, { replyMode: 'gm', difficulty: 4 })
ok(S.roster().length === 2 && S.secretOf(autoId).secret === 'her ex is a cop', 'profiles saved, secret kept apart')
ok(!JSON.stringify(settings.get('vtm-chronicle-phone-dating.roster')).includes('cop'), 'the public roster never holds the secret')

// auto like: always likes back at interest 100
await S.swipe(mara, autoId, 'like')
await S.answer(mara)
await wait(120)
let m = S.matchOf(mara, autoId)
ok(m.status === 'matched' && m.msgs.length === 1 && m.msgs[0].text === 'hey you' && m.unread === 1, 'auto profile matches and sends its opener')
ok(notes.some(x => x.to === 'u1' && /match/i.test(x.body)), 'player notified of the match')
ok(wires.some(w => w.t === 'dating.match'), 'match on the wire')

// gm like: lands in the inbox
await S.swipe(mara, gmId, 'shot')
await S.answer(mara)
ok(S.matchOf(mara, gmId).status === 'pending' && S.matchOf(mara, gmId).asked, 'GM profile waits for the Storyteller')
ok(notes.some(x => x.to === 'gm' && /Theo/.test(x.title)), 'Storyteller notified')
await S.answer(mara)
ok(notes.filter(x => x.to === 'gm' && /liked Theo/.test(x.title)).length === 1, 'answering twice does not re-alert')
await S.decide(mara, gmId, true)
ok(S.matchOf(mara, gmId).status === 'matched', 'GM can match')

// messages keep both sides
await S.sendMessage(mara, autoId, 'drinks?')
ok(S.matchOf(mara, autoId).waiting > 0, 'player message waits on a reply')
await S.answer(mara)
ok(notes.some(x => x.to === 'gm' && /drinks\?/.test(x.body)), 'GM told about the message')
await S.reply(mara, autoId, 'sure, where')
m = S.matchOf(mara, autoId)
ok(m.msgs.map(x => x.from).join() === 'them,me,them' && !m.waiting, 'reply lands in order and clears waiting')

// a date: auto accepts at high interest
await S.askDate(mara, autoId, { place: 'A dive bar on Fremont East', when: 'Tonight' })
await S.answer(mara)
await wait(120)
m = S.matchOf(mara, autoId)
ok(m.status === 'dateSet' && m.msgs.at(-1).from === 'them', 'auto profile accepts the date and says so')
ok(wires.some(w => w.t === 'dating.date'), 'date on the wire')

// feeding
await S.feed(mara, autoId, { slake: 2 })
ok(mara.system.hunger.value === 2, 'feeding lowers Hunger')
ok(mara.getFlag('vtm-chronicle-phone-dating', 'lastFed').resonance === 'sanguine', 'Resonance recorded')
ok(chats.some(c => /Sanguine/.test(c.content) && /Blood Sorcery and Presence/.test(c.content) && c.whisper.includes('u1')), 'player told how it tasted, with the Discipline bonus')
await S.feed(mara, autoId, { slake: 5 })
ok(mara.system.hunger.value === 1, 'non-lethal feeding never goes below Hunger 1')
await S.feed(mara, gmId, { slake: 5, drained: true })
ok(mara.system.hunger.value === 0 && S.profileById(gmId).gone && S.matchOf(mara, gmId).status === 'drained', 'draining reaches 0 and removes the profile')
ok(wires.some(w => w.t === 'dating.drained' && w.severity === 'danger'), 'a death on the wire')

// remove and reset
await S.removeProfile(gmId)
ok(!S.profileById(gmId) && !journals[0].flags['vtm-chronicle-phone-dating'].secrets[gmId], 'removing a profile removes its secret')
await S.resetCharacter(mara)
ok(!S.matchesOf(mara).length && !Object.keys(S.swipesOf(mara)).length, 'reset clears a character')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
