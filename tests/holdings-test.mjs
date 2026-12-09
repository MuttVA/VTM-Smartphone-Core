// Phone: Holdings 0.1.0-0.2.0: the property rules, plus the ops run against a mocked Foundry as the lead GM.
//   node tests/holdings-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const R = await import('../vtm-chronicle-phone-holdings/scripts/rules.js')

// --- catalog
ok(R.LISTINGS.length >= 12 && R.LISTINGS.every(l => R.TYPES[l.type]), 'starting catalog has every type valid')
ok(new Set(R.LISTINGS.map(l => l.id)).size === R.LISTINGS.length, 'listing ids are unique')
ok(R.LISTINGS.every(l => l.lat > 35.9 && l.lat < 36.4 && l.lng > -115.5 && l.lng < -114.9), 'every listing sits in the Las Vegas valley')
ok(R.LISTINGS.some(l => l.claim && l.price === 0), 'some places are free to claim')
ok(R.normalizeState(null).listings.length === R.LISTINGS.length, 'no state = starting catalog')
ok(R.normalizeState({ listings: [] }).listings.length === 0, 'an emptied catalog stays empty')

// --- normalize
const l = R.normalizeListing({ id: 'x', type: 'nope', haven: 9, herd: -2, cash: '12.6', price: -5, lat: '', img: 'javascript:alert(1)' })
ok(l.type === 'haven' && l.haven === 5 && l.herd === 0 && l.cash === 13 && l.price === 0 && l.lat === null && l.img === '', 'normalizeListing clamps and cleans')
ok(R.normalizeListing({ img: 'worlds/x/pic.webp' }).img === 'worlds/x/pic.webp', 'a Foundry path picture is kept')
const p0 = R.normalizeProp({ id: 'p', type: 'front', cash: 200, upgrades: ['staff', 'vip', 'staff', 'bogus'] })
ok(p0.upgrades.length === 1 && p0.upgrades[0] === 'staff', 'upgrades filtered to the type and de-duplicated')

// --- nightly income
const front = R.normalizeProp({ id: 'f', type: 'front', cash: 200 })
ok(R.cashPerNight(front) === 200 && R.safeCap(front) === 1000, 'a front: $200 a night, safe holds 5 nights')
let n = R.accrue(front)
ok(n.earned === 200 && n.prop.take === 200 && front.take === 0, 'accrue earns one night and does not mutate')
let p = front
for (let i = 0; i < 7; i++) p = R.accrue(p).prop
ok(p.take === 1000, 'takings stop at the safe cap')
ok(R.accrue(p).wasted === 200, 'a full safe wastes the night')
const staffed = { ...front, upgrades: ['staff', 'safe'] }
ok(R.cashPerNight(staffed) === 280 && R.safeCap(staffed) === 2800, 'better staff +40%, bigger safe 10 nights')
const club = R.normalizeProp({ id: 'c', type: 'club', cash: 600, herd: 2, upgrades: ['vip'] })
ok(R.regularsPerNight(club) === 3 && R.accrue({ ...club, vessels: 0 }).prop.vessels === 3, 'regulars refill each night, VIP room +1')

// --- hits
const full = { ...front, take: 1000 }
let h = R.hit(full)
ok(h.lost === 1000 && h.prop.take === 0 && h.prop.closed === R.CLOSED_NIGHTS, 'a hit empties the safe and closes the place')
ok(R.hit({ ...full, upgrades: ['security'] }).lost === 500, 'security halves the loss')
ok(R.hit({ ...full, upgrades: ['watchmen', 'security'] }).lost === 0, 'a ghoul on the door keeps the safe')
ok(R.hit(R.normalizeProp({ id: 'h', type: 'haven' })).prop.closed === 0, 'a haven does not close')
ok(R.cashPerNight(h.prop) === 0, 'a closed place earns nothing')
let closed = h.prop
closed = R.accrue(closed)
ok(closed.prop.closed === 1 && !closed.reopened, 'counts down')
closed = R.accrue(closed.prop)
ok(closed.prop.closed === 0 && closed.reopened && closed.earned === 0, 'reopens after the last closed night (earning from the next)')
ok(R.accrue(closed.prop).earned === 200, 'earning again')

// --- feeding
let f = R.feedFrom({ ...club, vessels: 2 }, 3)
ok(f.ok && f.hungerAfter === 2 && f.prop.vessels === 1, 'feeding slakes one and uses a regular')
ok(R.feedFrom({ ...club, vessels: 2 }, 1).reason === 'sated', 'cannot go below Hunger 1 without killing')
ok(R.feedFrom({ ...club, vessels: 0 }, 4).reason === 'none', 'nobody left tonight')

// --- money words and resale
ok(R.shortUsd(1650000) === '$1.65M' && R.shortUsd(2000000) === '$2M' && R.shortUsd(10000000) === '$10M' && R.shortUsd(385000) === '$385K' && R.shortUsd(1400) === '$1,400', 'short price tags')
ok(R.resaleValue({ paid: 100000, upgrades: ['security'] }) === Math.round(115000 * R.RESALE), 'resale = 60% of price + upgrades')
ok(R.yields(R.LISTINGS.find(x => x.id === 'velvet-rope')).map(y => y.key).join() === 'herd,cash', 'club yields regulars and cash')
ok(R.canManage({ id: 'g', memberUuids: ['Actor.a1'] }, { actorIds: ['a1'], uuids: ['Actor.a1'] }), 'coterie members manage coterie places')
ok(!R.canManage({ id: 'a2', memberUuids: [] }, { actorIds: ['a1'], uuids: ['Actor.a1'] }), 'strangers do not')

// --- the ops, mocked Foundry, this client is the lead GM
const settings = new Map([['state', null], ['realtorName', 'Silver State Realty'], ['herdSlakes', true]])
const wire = []
const notes = []
const bankCalls = []
const chats = []
const journals = []
function makeActor (id, name, { type = 'vampire', hunger = 3, owner = 'p1', members = [] } = {}) {
  const items = new Map()
  const a = {
    id, name, type, uuid: `Actor.${id}`, hasPlayerOwner: !!owner,
    system: type === 'group' ? { members } : { hunger: { value: hunger } },
    items: { get: (iid) => items.get(iid), contents: [] },
    testUserPermission: (u) => !!owner && u.id === owner,
    async update (u) { if ('system.hunger.value' in u) a.system.hunger.value = u['system.hunger.value'] },
    async createEmbeddedDocuments (_t, docs) { return docs.map((d) => { const iid = `${id}-i${++a._n}`; items.set(iid, d); return { id: iid } }) },
    async deleteEmbeddedDocuments (_t, ids) { ids.forEach(i => items.delete(i)) },
    _items: items,
    _n: 0
  }
  return a
}
const nadia = makeActor('a1', 'Nadia Reyes', { hunger: 3 })
const theo = makeActor('a2', 'Theo', { owner: 'p2' })
const coterie = makeActor('g1', 'The Fremont Five', { type: 'group', owner: null, members: ['Actor.a1'] })
const actors = [nadia, theo, coterie]
function makeJournal (owner) {
  const flags = { 'vtm-chronicle-phone-map': { isMapStore: true, owner, items: {} } }
  return {
    getFlag: (m, k) => flags[m]?.[k],
    async update (u) {
      for (const [k, v] of Object.entries(u)) {
        const m = k.match(/^flags\.vtm-chronicle-phone-map\.items\.(-=)?(.+)$/)
        if (!m) continue
        if (m[1]) delete flags['vtm-chronicle-phone-map'].items[m[2]]
        else flags['vtm-chronicle-phone-map'].items[m[2]] = v
      }
    },
    _items: () => flags['vtm-chronicle-phone-map'].items
  }
}
journals.push(makeJournal('gm'), makeJournal('p1'))
globalThis.foundry = { utils: { randomID: () => Math.random().toString(36).slice(2, 12) } }
globalThis.fromUuidSync = (u) => actors.find(a => a.uuid === u)
globalThis.ChatMessage = { create: async (m) => chats.push(m), getSpeaker: ({ actor }) => ({ alias: actor.name }) }
globalThis.ui = { notifications: { info () {}, warn () {} } }
const users = [{ id: 'gm', isGM: true }, { id: 'p1', isGM: false }, { id: 'p2', isGM: false }]
globalThis.game = {
  user: users[0],
  users: Object.assign(users, { activeGM: users[0] }),
  actors: Object.assign(actors.slice(), { get: (id) => actors.find(a => a.id === id), contents: actors }),
  journal: journals,
  settings: { get: (m, k) => settings.get(k), set: async (m, k, v) => { settings.set(k, structuredClone(v)) } },
  modules: {
    get: (id) => {
      if (id === 'vtm-chronicle-core') return { api: { wire: { emit: (type, d) => wire.push({ type, ...d }) } } }
      if (id === 'vtm-chronicle-phone-bank') return { active: true, api: { charge: async (x) => { bankCalls.push({ op: 'charge', ...x }); return { status: 'ok' } }, deposit: async (x) => { bankCalls.push({ op: 'deposit', ...x }); return { status: 'ok' } } } }
      if (id === 'vtm-chronicle-phone-map') return { active: true }
      if (id === 'vtm-chronicle-coteries') return { active: true, api: { getActorCoteries: (a) => actors.filter(c => c.type === 'group' && c.system.members.includes(a.uuid)) } }
      return null
    }
  }
}
const S = await import('../vtm-chronicle-phone-holdings/scripts/store.js')
S.setPhone({ pushNotification: async (nn, user) => notes.push({ ...nn, user: user.id }) })
const p1 = users[1]
const p2 = users[2]
const O = S._OPS_FOR_TESTS

// offer -> approve (bank charge, sheet backgrounds, private map pin in the owner's store)
let r = await O.ask({ kind: 'buy', actorId: 'a1', listingId: 'paradise-condo', note: 'cash' }, p1)
ok(r.status === 'sent' && S.getState().requests.length === 1, 'offer lands in the inbox')
ok(wire.some(w => w.type === 'holdings.offer') && chats.length === 1, 'offer goes on the wire and whispers the GM')
ok((await O.ask({ kind: 'buy', actorId: 'a1', listingId: 'paradise-condo' }, p1)).status === 'already', 'no double offers')
r = await O.stApprove({ requestId: S.getState().requests[0].id, charge: 600000, sheet: true })
let st = S.getState()
const condo = st.props.find(x => x.listingId === 'paradise-condo')
ok(r.status === 'ok' && condo && condo.ownerId === 'a1' && condo.how === 'bought' && condo.paid === 600000, 'approved: the place is theirs at the charged price')
ok(bankCalls.some(b => b.op === 'charge' && b.amount === 600000 && b.actorId === 'a1'), 'charged through the Bank')
ok([...nadia._items.values()].some(i => i.name === 'Haven (Paradise Road, 31st floor)' && i.system.points === 2), 'Haven 2 on the sheet')
ok(condo.pin && condo.pin.store === 'p1' && journals[1]._items()[condo.pin.id]?.vis === 'private' && journals[1]._items()[condo.pin.id]?.kind === 'haven', 'haven pin is private, in the owner\'s own map store')
ok(st.requests.length === 0 && notes.some(x => x.user === 'p1' && x.title === 'Keys' && /yours/.test(x.body)), 'owner told')
ok((await O.ask({ kind: 'buy', actorId: 'a2', listingId: 'paradise-condo' }, p2)).status === 'taken', 'a held place cannot be offered on')

// a coterie claim: a coterie pin in the GM store
r = await O.ask({ kind: 'claim', actorId: 'a1', ownerId: 'g1', listingId: 'storm-drains' }, p1)
ok(r.status === 'sent', 'claim for the coterie')
ok((await O.ask({ kind: 'claim', actorId: 'a2', ownerId: 'g1', listingId: 'tract-home' }, p2)).status === 'error', 'cannot claim for a coterie you are not in')
await O.stApprove({ requestId: S.getState().requests[0].id, charge: 0 })
st = S.getState()
const drains = st.props.find(x => x.listingId === 'storm-drains')
ok(drains.ownerId === 'g1' && drains.how === 'claimed' && journals[0]._items()[drains.pin.id]?.vis === 'coterie' && journals[0]._items()[drains.pin.id]?.coterieId === 'g1', 'coterie haven pin shared with the coterie')
ok(S.propsOf(nadia).length === 2 && S.propsOf(theo).length === 0, 'propsOf: own + coterie')
ok(S.havensOf('a1').length === 2 && S.havensOf('a1').every(x => Number.isFinite(x.lat)), 'havensOf for the Heat module')

// a front, granted: the night, collecting, a hit
await O.stGrant({ listingId: 'gold-pawn', ownerId: 'a1' })
await O.stGrant({ listingId: 'velvet-rope', ownerId: 'a1' })
st = S.getState()
const pawn = st.props.find(x => x.listingId === 'gold-pawn')
ok(journals[0]._items()[pawn.pin.id]?.vis === 'public' && journals[0]._items()[pawn.pin.id]?.kind === 'business', 'front pin is a public business pin')
r = await O.stRunNight({ night: 5 })
ok(r.status === 'ok' && r.earned === 210 + 620, 'night: pawn $210 + club $620')
ok((await O.stRunNight({ night: 5 })).status === 'already', 'the same night never pays twice')
ok(wire.some(w => w.type === 'holdings.night' && /830/.test(w.title)), 'overnight total on the wire (Dawn recap)')
ok(notes.some(x => x.user === 'p1' && x.title === 'Takings ready' && /\$830/.test(x.body)), 'one overnight notification per owner')
r = await O.collect({ propId: pawn.id, actorId: 'a1' }, p1)
ok(r.status === 'ok' && r.amount === 210 && bankCalls.some(b => b.op === 'deposit' && b.amount === 210 && b.from === 'Fremont Gold & Pawn'), 'collect deposits the safe into the bank')
ok(S.getState().props.find(x => x.id === pawn.id).take === 0, 'safe emptied')
ok((await O.collect({ propId: pawn.id, actorId: 'a2' }, p2)).status === 'error', 'a stranger cannot collect')
ok((await O.collect({ propId: pawn.id, actorId: 'a1' }, p1)).status === 'empty', 'nothing to collect twice')

// feeding at the club
const rope = S.getState().props.find(x => x.listingId === 'velvet-rope')
r = await O.feed({ propId: rope.id, actorId: 'a1' }, p1)
ok(r.status === 'ok' && nadia.system.hunger.value === 2 && r.left === 1, 'feed: Hunger 3 to 2, one regular left')
await O.feed({ propId: rope.id, actorId: 'a1' }, p1)
ok(nadia.system.hunger.value === 1, 'Hunger 1')
ok((await O.feed({ propId: rope.id, actorId: 'a1' }, p1)).status === 'none', 'out of regulars')

// upgrade and hit
r = await O.ask({ kind: 'upgrade', actorId: 'a1', propId: rope.id, upgradeId: 'watchmen' }, p1)
ok(r.status === 'sent', 'upgrade asked')
ok((await O.ask({ kind: 'upgrade', actorId: 'a1', propId: rope.id, upgradeId: 'shutters' }, p1)).status === 'error', 'a haven-only upgrade is refused at a club')
await O.stApprove({ requestId: S.getState().requests[0].id })
ok(S.getState().props.find(x => x.id === rope.id).upgrades.includes('watchmen') && bankCalls.some(b => b.op === 'charge' && b.amount === 25000), 'upgrade charged at its price and installed')
r = await O.stHit({ propId: rope.id, why: 'Metro vice squad.' })
ok(r.lost === 0 && S.getState().props.find(x => x.id === rope.id).take === 620 && S.getState().props.find(x => x.id === rope.id).closed === 2, 'the ghoul kept the safe; club closed 2 nights')
ok(wire.some(w => w.type === 'holdings.hit' && w.severity === 'danger'), 'hit on the wire')

// sell and remove clean up the sheet and the pin
r = await O.ask({ kind: 'sell', actorId: 'a1', propId: condo.id }, p1)
const sellReq = S.getState().requests.find(x => x.kind === 'sell')
ok(sellReq.price === 360000, 'sale offered at 60%')
await O.stApprove({ requestId: sellReq.id })
ok(!S.getState().props.some(x => x.id === condo.id) && !journals[1]._items()[condo.pin.id] && ![...nadia._items.values()].some(i => /Paradise/.test(i.name)), 'sold: pin and Haven background gone')
ok(bankCalls.some(b => b.op === 'deposit' && b.amount === 360000), 'sale paid into the bank')
await O.stRemove({ propId: pawn.id, why: 'Burned down.' })
ok(!S.getState().props.some(x => x.id === pawn.id) && !journals[0]._items()[pawn.pin.id], 'taken away: pin gone')

// listings editor
r = await O.stSaveListing({ listing: { name: 'Chapel of the Bells', type: 'front', cash: 99, price: 1000 } })
ok(r.status === 'ok' && S.getState().listings[0].name === 'Chapel of the Bells', 'new listing first')
await O.stDeleteListing({ listingId: r.id })
ok(!S.getState().listings.some(x => x.id === r.id), 'deleted')


// 0.1.1 review fixes
const camarilla = makeActor('g2', 'The Camarilla', { type: 'group', owner: null, members: ['Actor.a1'] })
camarilla.system.groupType = 'organization'
actors.push(camarilla)
ok(S.coteriesOf(nadia).map(c => c.id).join() === 'g1', 'factions and organizations are not coteries')
ok((await O.ask({ kind: 'claim', actorId: 'a1', ownerId: 'g2', listingId: 'tract-home' }, p1)).status === 'error', 'cannot claim in the Camarilla\'s name')
const ghoul = makeActor('a9', 'Renfield')
delete ghoul.system.hunger
actors.push(ghoul)
await O.stGrant({ listingId: 'desert-bloom', ownerId: 'a9' })
await O.stRunNight({ force: true })
const bloom = S.getState().props.find(x => x.listingId === 'desert-bloom')
ok((await O.feed({ propId: bloom.id, actorId: 'a9' }, p1)).status === 'notKindred', 'a ghoul cannot feed on the regulars')
nadia.items.contents = [{ type: 'feature', name: 'Haven 2 (The Ogden)', system: { points: 2 } }, { type: 'feature', name: 'Herd background(PT)', system: { points: 1 } }]
const bg = S.sheetBackgrounds(nadia)
ok(bg.haven === 2 && bg.herd === 1, 'reads Haven and Herd already on the sheet, whatever they are called')

await import('./holdings-02-test.mjs').then(m => m.run({ ok, S, O, R, nadia, theo, actors, users, settings, wire, notes, chats, journals, makeActor }))

// 0.3.0 redesign: per-place takings in the night history, stock-style charts, haven tiles
{
  await O.stRunNight({ force: true })
  const h0 = S.getState().history[0]
  const earners = S.getState().props.filter(x => h0.byProp?.[x.id])
  ok(earners.length > 0 && earners.reduce((n, x) => n + h0.byProp[x.id], 0) === h0.earned, 'night history keeps what each place earned, adding up to the night')
  const PV = await import('../vtm-chronicle-phone-holdings/scripts/player-view.js')
  const hist = [{ byProp: { x: 30 }, byOwner: { a: 30 }, earned: 30 }, { byProp: { x: 10 }, byOwner: { a: 10, b: 5 }, earned: 15 }]
  ok(PV.nightSeries(hist, { propId: 'x' }).join() === '10,30' && PV.nightSeries(hist, { ownerIds: ['a', 'b'] }).join() === '15,30', 'night series oldest first, per place or per owner')
  ok(PV.runningTotal([10, 30, 5]).join() === '10,40,45', 'running total')
  ok(PV.lineChart([5]) === '' && PV.lineChart([0, 0]) === '', 'no chart without two nights of takings')
  ok(/hx-line-stroke/.test(PV.lineChart([4, 4, 4])) && /is-down/.test(PV.lineChart([1, 2], { down: true })), 'flat and falling lines draw')
  const HV = await import('../vtm-chronicle-phone-holdings/scripts/haven.js')
  const hp = R.normalizeProp({ id: 'hv', type: 'haven', haven: 2, upgrades: ['shutters'], sleepers: ['a1'], traits: [{ kind: 'flaw', name: 'Creepy', dots: 1, note: 'whispers' }], havenText: 'Room 12', ownerNotes: 'secret' })
  const html = HV.havenViewHtml(hp, { canEdit: true })
  ok((html.match(/class="hx-tile[ "]/g) || []).length === 6 && /hx-tile on[^"]*"[^>]*>.*?Sun sealed/s.test(html) && /is-flaw/.test(html), 'haven tiles: level, four locks (lit when on), a flaw')
  ok(/Nadia Reyes sleeps here/.test(html) && /data-hx="havenEdit"/.test(html) && /secret/.test(html), 'who sleeps there, edit button, private notes')
  ok(!/secret/.test(HV.havenViewHtml(hp, { showNotes: false })), 'notes hidden when asked')
}

// 0.4.0: photos, hosts and reviews, the Inbox, tappable haven tiles
{
  const l = R.normalizeListing({ id: 'z', name: 'Test', imgs: ['a.jpg', 'javascript:x', 'b.webp'], host: { name: ' Marisol ', blurb: 'hi' }, reviews: [{ who: 'D', kind: 'kindred', stars: 9, text: 'good' }, { text: '' }, { kind: 'vampire', text: 'ok' }] })
  ok(l.imgs.join() === 'a.jpg,b.webp' && l.host.name === 'Marisol' && l.reviews.length === 2 && l.reviews[0].stars === 5 && l.reviews[1].kind === 'mortal', 'photos, host and reviews are cleaned')
  ok(R.normalizeHost({ name: '' }) === null && R.rating([{ stars: 5 }, { stars: 4 }]) === 4.5 && R.rating([]) === 0, 'empty host, rating average')
  ok(R.photosOf({ img: 'a', imgs: ['a', 'b'] }).join() === 'a,b', 'photos of a place, main first, no repeats')
  ok(R.photoQuery({ name: 'Lucky Spin Laundromat' }) === 'laundromat night' && R.photoQuery({ name: 'Somewhere', type: 'club' }) === 'nightclub neon', 'photo search words from the name, else the type')
  ok(S.widePhoto('https://images.unsplash.com/photo-1?ixid=x&w=320&h=320&fit=crop&crop=faces,entropy&q=75&fm=jpg').includes('w=900&h=640&fit=crop&crop=entropy&q=75'), 'Unsplash pictures re-cut wide')
  const first = S.getState().listings[0]
  let r2 = await O.stPhotos({ items: [{ kind: 'listing', id: first.id, img: 'p1.jpg', imgs: ['p2.jpg'], imgCredit: 'Photos: X / Unsplash' }] })
  ok(r2.count === 1 && S.getState().listings[0].img === 'p1.jpg' && S.getState().listings[0].imgs[0] === 'p2.jpg', 'photos saved on a listing')
  r2 = await O.stReviews({ listingId: first.id, host: { name: 'Vic' }, reviews: [{ who: 'A', stars: 4, text: 'fine' }] })
  ok(r2.status === 'ok' && S.getState().listings[0].host.name === 'Vic' && S.getState().listings[0].reviews.length === 1, 'host and reviews saved')
  const held = S.getState().props.find(p => p.listingId === first.id)
  if (held) ok(held.host?.name === 'Vic', 'places bought from it get the reviews too')
  settings.set('inbox', { items: [] })
  await S._notifyForTests('a1', 'Keys', 'It is yours.', { propId: 'x' })
  await S._notifyForTests('g1', 'Takings ready', '$5 came in.')
  await S._notifyForTests('a2', 'Keys', 'Theo stuff.')
  ok(S.inboxFor(nadia).map(m => m.title).join() === 'Takings ready,Keys', 'the Inbox keeps a character\'s and their coterie\'s messages, newest first')
  const HV2 = await import('../vtm-chronicle-phone-holdings/scripts/haven.js')
  const hp2 = R.normalizeProp({ id: 'hv2', type: 'haven', haven: 1 })
  const tiles = HV2.havenViewHtml(hp2, { canEdit: true, upgradable: ['security', 'watchmen'], asked: ['watchmen'] })
  ok(/data-hx="upgrade" data-id="hv2" data-up="security"/.test(tiles) && !/data-up="watchmen"/.test(tiles) && /Asked for/.test(tiles) && !/data-up="postern"/.test(tiles), 'dark lock tiles ask for the upgrade; asked-for ones say so')
}

// 0.4.0: Fill photos through Scene Scout's helper (mocked)
{
  const realFetch = globalThis.fetch
  let asked = null
  globalThis.fetch = async (url, opts) => {
    if (String(url).endsWith('/health')) return { ok: true, json: async () => ({ ok: true }) }
    asked = JSON.parse(opts.body)
    const pics = {}
    for (const [q, n] of Object.entries(asked.wants)) pics[q] = Array.from({ length: n }, (_, i) => ({ id: `${q}-${i}`, url: `https://images.unsplash.com/photo-${i}?ixid=1&w=320&h=320&fit=crop&crop=faces,entropy&q=75&fm=jpg`, credit: 'Ann Lee' }))
    return { ok: true, json: async () => ({ ok: true, pics }) }
  }
  const r3 = await S.fillPhotos({ per: 3 })
  globalThis.fetch = realFetch
  const ls = S.getState().listings
  ok(r3.places > 0 && ls.every(l => R.photosOf(l).length >= 3) && /Ann Lee/.test(ls[1].imgCredit) && ls[1].img.includes('w=900'), 'Fill photos tops every listing up with wide Unsplash pictures and credits')
  ok(asked && Object.keys(asked.wants).includes('laundromat night'), 'one search per kind of place')
}

// 0.4.2: an address on a place
{
  const pr = S.getState().props[0]
  await O.stEditProp({ propId: pr.id, patch: { address: '3570 S Las Vegas Blvd', lat: 36.1162, lng: -115.1747 } })
  const after = S.getState().props.find(x => x.id === pr.id)
  ok(after.address === '3570 S Las Vegas Blvd' && after.lat === 36.1162, 'the Storyteller can give a place a typed address and its spot')
  ok(R.normalizeListing({ address: 'x'.repeat(300) }).address.length === 160, 'addresses are kept short')
}

{
  // 0.4.5: the sheet-import note goes once the place has a spot, an address or an area
  const a = R.normalizeProp({ id: 'imp', name: 'H', type: 'haven', note: R.IMPORT_NOTE })
  ok(a.note === R.IMPORT_NOTE, 'an imported haven without a spot keeps its note')
  ok(R.normalizeProp({ ...a, lat: 36.1, lng: -115.1 }).note === '', 'a map spot clears the import note')
  ok(R.normalizeProp({ ...a, address: '1 Main St' }).note === '', 'an address clears the import note')
  ok(R.normalizeProp({ ...a, note: 'Keep me', lat: 36.1, lng: -115.1 }).note === 'Keep me', 'a Storyteller note stays')
}

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
