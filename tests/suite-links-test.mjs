// Core 0.5.0 Suite links, against a mocked Foundry (this client is the lead GM), plus Night Desk's Dawn money line.
//   node tests/suite-links-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const tick = () => new Promise(r => setTimeout(r, 0))
const settle = async () => { for (let i = 0; i < 8; i++) await tick() }

// ---------- the mock
const settings = new Map()
const hooks = new Map()
const flagsOf = (o) => ({ getFlag: (m, k) => o[m]?.[k] })
const users = []
const actors = new Map()
const journals = []

globalThis.foundry = { utils: { randomID: () => Math.random().toString(36).slice(2, 12) } }
globalThis.Hooks = {
  on: (n, fn) => { if (!hooks.has(n)) hooks.set(n, []); hooks.get(n).push(fn) },
  once: (n, fn) => globalThis.Hooks.on(n, fn),
  callAll: (n, ...a) => { for (const fn of hooks.get(n) ?? []) fn(...a) }
}
const fire = (n, ...a) => globalThis.Hooks.callAll(n, ...a)

// Nightfeed
let heat = { level: 1, note: 'quiet' }
const feedPosts = []
const feedThreads = []
const exposed = []
const feedApi = {
  setHeat: async (p) => { heat = { ...heat, ...p } },
  post: async (p) => { const id = `post${feedPosts.length + 1}`; feedPosts.push({ id, ...p }); return id },
  getPosts: () => feedPosts,
  getThreads: () => feedThreads,
  expose: async (key, type) => { if (key !== 'withAccount') return null; exposed.push({ key, type }); return 'exp1' }
}
// Bank
const deposits = []
const notices = []
const bankApi = {
  deposit: async (d) => { deposits.push(d); return { status: 'ok' } },
  notice: async (id, body) => { notices.push({ id, body }); return true }
}
// Coteries
const coterieHeat = { cot1: 1 }
globalThis.game = {
  user: { id: 'gm1', isGM: true },
  users: Object.assign(users, { activeGM: { id: 'gm1' } }),
  actors: { get: id => actors.get(id) },
  journal: { find: fn => journals.find(fn) },
  i18n: {
    localize: k => k.split('.').pop(),
    format: (k, d) => `${k.split('.').pop()} ${JSON.stringify(d)}`
  },
  settings: {
    get: (m, k) => { const key = `${m}.${k}`; if (!settings.has(key)) throw new Error(`unregistered ${key}`); return structuredClone(settings.get(key)) },
    set: async (m, k, v) => { settings.set(`${m}.${k}`, structuredClone(v)); return v },
    register: (m, k, cfg) => { if (!settings.has(`${m}.${k}`)) settings.set(`${m}.${k}`, structuredClone(cfg.default)) }
  },
  modules: {
    get: id => ({
      'vtm-chronicle-phone-feed': { active: true, api: feedApi },
      'vtm-chronicle-phone-bank': { active: true, api: bankApi },
      'vtm-chronicle-ambiance': { active: true, api: {} },
      'vtm-chronicle-phone': { active: true, api: {} },
      'vtm-chronicle-core': { active: true, api: { ui: { toast: () => {} } } }
    })[id] ?? null
  },
  coteries: {
    getActorCoterie: a => (a.id === 'mara' ? { id: 'cot1', name: 'The Night Shift' } : null),
    getDomain: id => ({ heat: coterieHeat[id] ?? 0 }),
    updateDomain: async (id, d) => { coterieHeat[id] = d.heat }
  }
}
settings.set('vtm-chronicle-phone-feed.heat', heat)
Object.defineProperty(settings, 'feedHeatProxy', { value: true })
// keep the Nightfeed heat setting in step with setHeat
const realSetHeat = feedApi.setHeat
feedApi.setHeat = async (p) => { await realSetHeat(p); settings.set('vtm-chronicle-phone-feed.heat', heat) }

actors.set('mara', { id: 'mara', name: 'Mara' })
actors.set('withAccount', { id: 'withAccount', name: 'Dex' })
users.push({ id: 'p1', isGM: false, character: actors.get('mara'), getFlag: (m, k) => (m === 'vtm-chronicle-phone' && k === 'here' ? { at: Date.now() - 10 * 60 * 1000, label: 'Fremont Street', lat: 36.17, lng: -115.14 } : null) })
users.push({ id: 'p2', isGM: false, character: actors.get('withAccount'), getFlag: () => null })

const wire = await import('../vtm-chronicle-core/scripts/wire.js')
const links = await import('../vtm-chronicle-core/scripts/links.js')
wire.registerWireSettings()
links.registerLinkSettings()
links.installLinks()
const heard = []
wire.on('*', e => heard.push(e))
const last = type => heard.filter(e => e.type === type).at(-1)

ok(links.LINKS.length === 6 && links.LINKS.every(id => links.linkOn(id)), 'all six links default on')

// ---------- 1. spending spree
wire.emit('bank.purchase', { actorId: 'mara', data: { amount: 9000, merchant: 'Bellagio Boutique' } })
wire.emit('bank.purchase', { actorId: 'mara', data: { amount: 40000, merchant: 'Cash Cage', cash: true } })
await settle()
ok(heat.level === 1 && !last('links.spree'), 'under the limit (cash never counts): no spree')
wire.emit('bank.purchase', { actorId: 'mara', data: { amount: 17000, merchant: 'Wynn Watches' } })
await settle()
ok(heat.level === 2, 'crossing $25k raises Masquerade Heat by one')
ok(feedPosts.length === 1 && /\$26,000/.test(feedPosts[0].text) && /Wynn Watches/.test(feedPosts[0].text) && feedPosts[0].persona?.handle, 'a gossip post names the total and the biggest merchant')
ok(last('links.spree')?.actorId === 'mara', 'links.spree on the wire')
wire.emit('bank.purchase', { actorId: 'mara', data: { amount: 30000, merchant: 'Again' } })
await settle()
ok(heat.level === 2 && feedPosts.length === 1, 'a spree fires once a night')
wire.emit('night.dawn', {})
await settle()
ok(Object.keys(links.getState().spree).length === 0, 'Dawn resets the tallies')

// ---------- 2. a hot city watches money
wire.emit('bank.large', { actorId: 'mara', data: { amount: 20000 } })
await settle()
ok(coterieHeat.cot1 === 1 && !notices.length, 'Heat 2: a large move is not watched')
heat.level = 4; settings.set('vtm-chronicle-phone-feed.heat', heat)
wire.emit('bank.large', { actorId: 'mara', data: { amount: 20000 } })
await settle()
ok(coterieHeat.cot1 === 2, 'Heat 4: coterie Heat +1')
ok(notices.length === 1 && notices[0].id === 'mara', 'the bank sends an unusual-activity notice')
wire.emit('bank.large', { actorId: 'mara', data: { amount: 50000 } })
await settle()
ok(coterieHeat.cot1 === 2 && notices.length === 1, 'watched once a night per character')

// ---------- 3. brand deals pay
const store = { getFlag: (m, k) => (m === 'vtm-chronicle-phone-feed' && k === 'isFeedStore') }
feedThreads.push({ id: 'old', members: ['mara', 'p_brand'], messages: { m1: { from: 'p_brand', offer: { status: 'posted', payout: 900, brand: 'Old Co', postId: 'x' } } } })
// links primed at install with no threads; prime again as a fresh lead GM would
await settle()
feedThreads.length = 0
feedThreads.push({ id: 't1', members: ['mara', 'p_glow'], messages: { m1: { from: 'p_glow', offer: { status: 'accepted', payout: 1250, brand: 'Glow Serum', product: 'night cream' } } } })
fire('updateJournalEntry', store)
await new Promise(r => setTimeout(r, 700)); await settle()
ok(deposits.length === 0, 'an accepted but unposted deal pays nothing')
feedPosts.push({ id: 'sp1', authorActorId: 'mara', text: 'ad' })
feedThreads[0].messages.m1.offer = { ...feedThreads[0].messages.m1.offer, status: 'posted', postId: 'sp1' }
fire('updateJournalEntry', store)
await new Promise(r => setTimeout(r, 700)); await settle()
ok(deposits.length === 1 && deposits[0].actorId === 'mara' && deposits[0].amount === 1250 && deposits[0].from === 'Glow Serum', 'a posted deal deposits its payout')
ok(last('links.dealPaid')?.data?.amount === 1250, 'links.dealPaid on the wire')
fire('updateJournalEntry', store)
await new Promise(r => setTimeout(r, 700)); await settle()
ok(deposits.length === 1, 'a deal pays once')

// ---------- 4. seen in public
wire.emit('beast.frenzy', { actorId: 'withAccount', title: 'Dex: Frenzy' })
await settle()
ok(!last('links.seen'), 'no recent check-in: nothing')
wire.emit('beast.messy', { actorId: 'mara', title: 'Mara: Messy Critical' })
await settle()
const seen = last('links.seen')
ok(seen && seen.location?.label === 'Fremont Street' && seen.data.actions[0].id === 'expose', 'a Messy Critical after a check-in offers the exposure button')
ok(await links.run(seen.id, 'expose') === true, 'running the action works')
ok(feedPosts.at(-1).location === 'Fremont Street' && /Fremont Street/.test(feedPosts.at(-1).text), 'no Nightfeed account: a stranger posts at the place')
ok(links.isDone(seen.id, 'expose') && await links.run(seen.id, 'expose') === false, 'the action runs once')
// a character with an account gets a real exposure
users[1].getFlag = (m, k) => (k === 'here' ? { at: Date.now(), label: 'The Strat' } : null)
wire.emit('beast.bestial', { actorId: 'withAccount' })
await settle()
await links.run(last('links.seen').id, 'expose')
ok(exposed.length === 1 && exposed[0].type === 'scene', 'with an account: Nightfeed exposure (scene)')

// ---------- 5. the Jukebox on the wire
const jflags = { jukeboxStore: true, nowPlaying: { venueId: '', playlistId: '', trackIndex: -1, isPlaying: false }, playlists: [{ id: 'pl1', name: 'Lounge', tracks: [{ title: 'Fly Me Away', author: 'The Crooners' }, { title: 'Blue Hour', author: '' }] }] }
const jj = { getFlag: (m, k) => (m === 'vtm-chronicle-ambiance' ? jflags[k] : undefined) }
settings.set('vtm-chronicle-ambiance.venues', [{ id: 'v1', name: 'The Lounge', icon: 'fa-solid fa-martini-glass-citrus' }])
fire('updateJournalEntry', jj) // first sight primes
jflags.nowPlaying = { venueId: 'v1', playlistId: 'pl1', trackIndex: 0, isPlaying: true }
fire('updateJournalEntry', jj)
ok(last('music.venue')?.data?.venue === 'The Lounge' && /Fly Me Away/.test(last('music.venue').detail), 'a venue change goes on the wire with its first song')
ok(!last('music.track'), 'the venue event covers its first song')
jflags.nowPlaying = { ...jflags.nowPlaying, positionMs: 5000 }
fire('updateJournalEntry', jj)
ok(!last('music.track'), 'a resync is not a new song')
jflags.nowPlaying = { ...jflags.nowPlaying, trackIndex: 1 }
fire('updateJournalEntry', jj)
ok(last('music.track')?.data?.title === 'Blue Hour', 'the next song goes on the wire')

// ---------- switched off
await game.settings.set('vtm-chronicle-core', 'link.spree', false)
wire.emit('bank.purchase', { actorId: 'withAccount', data: { amount: 99999, merchant: 'Big' } })
await settle()
ok(!heard.some(e => e.type === 'links.spree' && e.actorId === 'withAccount'), 'a switched-off link does nothing')

// ---------- 6. Night Desk's Dawn money line (pure)
globalThis.document = undefined
const { moneyFacts } = await import('../vtm-chronicle-nightdesk/scripts/desk-data.js').catch(() => ({}))
if (moneyFacts) {
  const line = moneyFacts([
    { type: 'bank.purchase', data: { amount: 1200 } },
    { type: 'bank.purchase', data: { amount: 300, cash: true } },
    { type: 'bank.deposit', data: { amount: 1250 } },
    { type: 'bank.resourcesRoll', severity: 'good' },
    { type: 'bank.resourcesRoll', severity: 'warn' },
    { type: 'feed.heat', data: { level: 2, was: 1 } },
    { type: 'feed.heat', data: { level: 3, was: 2 } }
  ])
  ok(line === 'Money tonight: $1,200 spent on cards; $300 in cash; $1,250 paid in; Resources rolls 1 made, 1 failed; Masquerade Heat 1 to 3.', `money line: ${line}`)
  ok(moneyFacts([{ type: 'feed.heat', data: { level: 2, was: 1 } }]) === '', 'no money moved: no line')
} else {
  fail++; console.log('FAIL: could not import desk-data.js')
}

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
