/**
 * Holdings: the pure rules. No Foundry calls in this file, so tests can run it in Node.
 *
 *   TYPES        what a place is: a haven you sleep in, a front that earns, a club with regulars,
 *                a blood source (a plasma center, a clinic) with bagged blood
 *   TENURES      how you hold it: renting, paying it off (a mortgage), owned outright, or squatting
 *   USES         what you do with it: live in it, run it, rent it out (more than one at once)
 *   UPGRADES     what an owner can add (security, a back way out, better staff, a VIP room...)
 *   LISTINGS     the starting catalog: Las Vegas places to buy, rent or claim (the Storyteller edits it)
 *   terms        what a deal costs: up front, then the monthly bills (rent, mortgage, tax, running costs)
 *   financeCheck pay in full if you can; a mortgage takes a Finance + Resources roll (the Bank's house rule)
 *   accrue       one night of income: takings pile up in the safe, regulars come back
 *   hit / raid   a raid or a shakedown: the safe is emptied (unless defended), the place closes;
 *                a raided haven is damaged and loses a Haven dot until it is fixed
 *   feedFrom     one regular fed on: one Hunger slaked, never below 1 (no kill)
 *
 * V5 ties: `haven` is the Haven background's dots, `herd` is the Herd background's dots (also the
 * number of regulars who come back each night), `comes` is the merits and flaws a place brings with
 * it, and the cash is what a front earns a night. The Storyteller puts them on the sheet when a place
 * changes hands.
 */

export const TYPES = {
  haven: { label: 'Haven', icon: 'fa-solid fa-house-chimney', color: '#8b5cf6', mapKind: 'haven', vis: 'private' },
  front: { label: 'Front', icon: 'fa-solid fa-store', color: '#d4a537', mapKind: 'business', vis: 'public' },
  club: { label: 'Club', icon: 'fa-solid fa-martini-glass-citrus', color: '#ec4899', mapKind: 'nightlife', vis: 'public' },
  blood: { label: 'Blood source', icon: 'fa-solid fa-droplet', color: '#dc2626', mapKind: 'feeding', vis: 'private' }
}
export const typeOf = (t) => (TYPES[t] ? t : 'haven')

/** How a place is held. */
export const TENURES = {
  rent: { label: 'Renting', verb: 'Rent it', icon: 'fa-solid fa-file-contract' },
  mortgage: { label: 'Paying it off', verb: 'Mortgage', icon: 'fa-solid fa-building-columns' },
  own: { label: 'Owned outright', verb: 'Buy outright', icon: 'fa-solid fa-key' },
  squat: { label: 'Squatting', verb: 'Claim it', icon: 'fa-solid fa-flag' }
}
export const tenureOf = (t) => (TENURES[t] ? t : 'own')

/** What a place is for. A place can be more than one. */
export const USES = {
  live: { label: 'Live in it', short: 'Live in', icon: 'fa-solid fa-bed' },
  run: { label: 'Run it', short: 'Run', icon: 'fa-solid fa-cash-register' },
  rentout: { label: 'Rent it out', short: 'Rent out', icon: 'fa-solid fa-handshake' }
}
export const defaultUses = (type) => (typeOf(type) === 'haven' ? ['live'] : ['run'])

/**
 * Upgrades. `types` lists where each can go. `merit` is the sheet merit it stands for (added with it
 * when the Storyteller ticks the sheet box). Effects live in the functions below, not here.
 */
export const UPGRADES = {
  shutters: { label: 'Blackout shutters', blurb: 'Sealed windows and a door that locks from inside. Safe day-sleep.', cost: 4000, types: ['haven'], icon: 'fa-solid fa-window-maximize' },
  postern: { label: 'A back way out', blurb: 'A second exit nobody watches: a crawlspace, a service tunnel, a neighbor\'s garage.', cost: 9000, types: ['haven', 'club'], icon: 'fa-solid fa-person-running', merit: 'Postern' },
  security: { label: 'Security system', blurb: 'Cameras, alarms, a monitoring contract. A hit only takes half the safe.', cost: 15000, types: ['haven', 'front', 'club', 'blood'], icon: 'fa-solid fa-video', merit: 'Security System' },
  watchmen: { label: 'Ghoul on the door', blurb: 'Someone loyal who stays awake. A hit takes nothing from the safe.', cost: 25000, types: ['haven', 'front', 'club', 'blood'], icon: 'fa-solid fa-user-shield', merit: 'Watchmen' },
  safe: { label: 'Bigger safe', blurb: 'Takings can pile up for ten nights instead of five.', cost: 6000, types: ['front', 'club', 'blood'], icon: 'fa-solid fa-vault' },
  staff: { label: 'Better staff', blurb: 'A manager who knows what they\'re doing. Forty percent more a night.', cost: 30000, types: ['front', 'club'], icon: 'fa-solid fa-user-tie' },
  vip: { label: 'VIP room', blurb: 'Velvet ropes, a private booth, a door that closes. One more regular every night.', cost: 60000, types: ['club'], icon: 'fa-solid fa-champagne-glasses' },
  cooler: { label: 'Walk-in cooler', blurb: 'More bags kept cold. One more feeding every night.', cost: 20000, types: ['blood'], icon: 'fa-solid fa-snowflake' }
}

export const upgradesFor = (type) => Object.entries(UPGRADES).filter(([, u]) => u.types.includes(typeOf(type))).map(([id, u]) => ({ id, ...u }))

/** How many nights a hit keeps a place closed. */
export const CLOSED_NIGHTS = 2
/** What selling gets back, as a share of what was paid. */
export const RESALE = 0.6
/** Mortgage terms: 20% down, 30 years at 7%. Property tax: 0.75% of the price a year. */
export const DOWN_PAYMENT = 0.2
export const MORTGAGE_RATE = 0.07
export const MORTGAGE_YEARS = 30
export const TAX_RATE = 0.0075
/** Renting: the first payment plus a deposit of the same. */
export const RENT_UPFRONT = 2
/** Running costs for a business: half of a month's takings. */
export const UPKEEP_SHARE = 0.5
/** Clean deposits a night through a front or club: three nights of its takings. More gets reported. */
export const CLEAN_NIGHTS = 3

/** Where the default catalog's city sits, for the drawn map and for checking AI listings. */
export const CITY_BOUNDS = {
  'Las Vegas': { south: 35.98, north: 36.32, west: -115.36, east: -114.96 }
}

/**
 * The starting catalog. Places are invented; neighborhoods and coordinates are real Las Vegas.
 * price 0 with claim: true = nobody sells it, you take it. rent: what renting it costs (each
 * rentEvery). comes: merits, flaws and backgrounds it brings to the sheet.
 */
export const LISTINGS = [
  { id: 'desert-rose', name: 'Room 9, Desert Rose Motel', type: 'haven', area: 'East Fremont', price: 0, rent: 320, rentEvery: 'week', haven: 1, herd: 0, cash: 0, lat: 36.1668, lng: -115.1318, comes: [{ name: 'Shared', kind: 'flaw', dots: 1, note: 'Thin walls, a night manager, neighbors who knock.' }], blurb: 'Weekly rate, cash only, no questions. The manager has seen worse than you and still turns the sign on at dusk.' },
  { id: 'storm-drains', name: 'The storm drains under Flamingo', type: 'haven', area: 'Under the Strip', price: 0, claim: true, haven: 1, herd: 1, cash: 0, lat: 36.1153, lng: -115.1762, comes: [{ name: 'Postern', kind: 'merit', dots: 1, note: 'Miles of tunnel and a dozen ways out.' }, { name: 'Creepy', kind: 'flaw', dots: 1, note: 'Nobody comes down here twice by choice.' }], blurb: 'Miles of concrete tunnel under the casinos. People live down here already. Nobody counts them.' },
  { id: 'arts-loft', name: 'Loft above a gallery, 18b', type: 'haven', area: 'Arts District', price: 385000, rent: 2400, haven: 2, herd: 0, cash: 0, lat: 36.1588, lng: -115.1527, comes: [{ name: 'Location', kind: 'merit', dots: 1, note: 'The Arts District: walkable, artsy, open late.' }], blurb: 'Brick walls, steel shutters, a freight elevator with a key. The gallery downstairs closes at nine.' },
  { id: 'paradise-condo', name: 'Paradise Road, 31st floor', type: 'haven', area: 'Paradise', price: 640000, rent: 3900, haven: 2, herd: 0, cash: 0, lat: 36.1336, lng: -115.1529, comes: [{ name: 'Luxury', kind: 'merit', dots: 1, note: 'Glass, marble, a view of the whole Strip.' }, { name: 'Security System', kind: 'merit', dots: 1, note: 'A doorman, cameras, a keycard elevator.' }], blurb: 'Floor-to-ceiling glass facing the Strip, motorized blackout blinds, a doorman who never looks up.' },
  { id: 'scotch-80s', name: 'Mid-century ranch, Scotch 80s', type: 'haven', area: 'Scotch 80s', price: 1650000, rent: 8500, haven: 3, herd: 0, cash: 0, lat: 36.1606, lng: -115.1683, comes: [{ name: 'Luxury', kind: 'merit', dots: 1, note: 'Old money: terrazzo, walnut, a pool nobody swims in.' }, { name: 'Cell', kind: 'merit', dots: 1, note: 'The bomb shelter locks from outside, too.' }], blurb: 'Old money, old trees, a basement the original owner built for the bomb. Walls thick enough for anything.' },
  { id: 'tract-home', name: 'Foreclosed tract home', type: 'haven', area: 'North Las Vegas', price: 0, claim: true, haven: 1, herd: 0, cash: 0, lat: 36.2203, lng: -115.1102, comes: [{ name: 'Creepy', kind: 'flaw', dots: 1, note: 'Boarded windows, a dead lawn, a house the street avoids.' }], blurb: 'Bank-owned since 2009, lawn gone to gravel. The power still works if you know who to pay.' },
  { id: 'lucky-spin', name: 'Lucky Spin Laundromat', type: 'front', area: 'East Charleston', price: 185000, rent: 1800, haven: 0, herd: 0, cash: 140, lat: 36.1591, lng: -115.1003, comes: [{ name: 'Business Establishment', kind: 'merit', dots: 2, note: 'A real business with real books (mostly).' }], blurb: 'Open 24 hours. Quarters in, clean money out. The back office has no windows.' },
  { id: 'gold-pawn', name: 'Fremont Gold & Pawn', type: 'front', area: 'Downtown', price: 260000, rent: 2600, haven: 0, herd: 0, cash: 210, lat: 36.1712, lng: -115.1431, comes: [{ name: 'Business Establishment', kind: 'merit', dots: 2, note: 'A licensed pawnbroker.' }, { name: 'Red-flagged', kind: 'flaw', dots: 1, note: 'Metro checks pawn tickets against stolen goods every week.' }], blurb: 'Watches, rings, guitars, guns. Desperate people sell things here at three in the morning.' },
  { id: 'silver-chapel', name: 'Silver Bells Wedding Chapel', type: 'front', area: 'Las Vegas Blvd', price: 480000, rent: 4200, haven: 0, herd: 1, cash: 260, lat: 36.1583, lng: -115.1531, comes: [{ name: 'Business Establishment', kind: 'merit', dots: 2, note: 'A chapel with a county license.' }], blurb: 'Drive-through vows till 2 AM. Every couple is drunk, happy and gone by morning. Nobody remembers the officiant.' },
  { id: 'sunset-cabs', name: 'Sunset Cab & Limo', type: 'front', area: 'Industrial Road', price: 360000, rent: 3400, haven: 0, herd: 0, cash: 300, lat: 36.1452, lng: -115.1702, comes: [{ name: 'Business Establishment', kind: 'merit', dots: 2, note: 'Forty medallions and a dispatch office.' }], blurb: 'Forty cars, drivers who see everything and say nothing. A cab can take anyone anywhere.' },
  { id: 'velvet-rope', name: 'The Velvet Rope', type: 'club', area: 'Off Koval', price: 2200000, rent: 16000, haven: 0, herd: 2, cash: 620, lat: 36.1171, lng: -115.1631, comes: [{ name: 'Nightspot', kind: 'merit', dots: 1, note: 'The place to be seen this year.' }, { name: 'Watering Hole', kind: 'merit', dots: 1, note: 'A crowd that wants to be bitten and won\'t remember.' }], blurb: 'Bass you feel in your teeth, a line around the block, bottle service in the dark. Half the regulars would let you bite them for the VIP list.' },
  { id: 'desert-bloom', name: 'Desert Bloom Gentlemen\'s Club', type: 'club', area: 'Industrial Road', price: 1600000, rent: 12000, haven: 0, herd: 2, cash: 520, lat: 36.1322, lng: -115.1692, comes: [{ name: 'Nightspot', kind: 'merit', dots: 1, note: 'Private rooms by the half hour.' }, { name: 'Total Eyesore', kind: 'flaw', dots: 1, note: 'Pink neon you can see from the freeway.' }], blurb: 'Red light, slow songs, private rooms by the half hour. People come here to be touched and to forget it.' },
  { id: 'mojave-plasma', name: 'Mojave Plasma Center', type: 'blood', area: 'Maryland Parkway', price: 620000, rent: 5200, haven: 0, herd: 3, cash: 120, lat: 36.1102, lng: -115.1362, comes: [{ name: 'Laboratory', kind: 'merit', dots: 1, note: 'Centrifuges, a cold room, a tech who does what she\'s told.' }, { name: 'Resilient', kind: 'merit', dots: 1, note: 'Paid donors come back twice a week.' }], blurb: 'Fifty dollars a visit, students and gig workers in recliners. What goes in the cooler doesn\'t all go to the lab.' }
]
const DEFAULTS = new Map(LISTINGS.map(l => [l.id, l]))

const clampInt = (n, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(n) || 0)))
const money = (n) => Math.max(0, Math.round(Number(n) || 0))
const SAFE_IMG = /^(https?:\/\/|[\w./%-]+\.(png|jpe?g|webp|gif|avif|svg))/i
const coord = (v) => (v !== '' && v != null && Number.isFinite(Number(v)) ? Number(v) : null)

/** The merits, flaws and backgrounds a place comes with: [{ name, kind, dots, note }]. */
export function normalizeComes (list) {
  return (Array.isArray(list) ? list : [])
    .filter(c => c && String(c.name ?? '').trim())
    .map(c => ({
      name: String(c.name).trim().slice(0, 60),
      kind: ['merit', 'flaw', 'background'].includes(c.kind) ? c.kind : 'merit',
      dots: clampInt(c.dots ?? 1, 1, 5),
      note: String(c.note ?? '').trim().slice(0, 160)
    }))
    .slice(0, 6)
}

/** A haven's own merits and flaws (what the owners keep track of; not the sheet). */
export function normalizeTraits (list) {
  return (Array.isArray(list) ? list : [])
    .filter(t => t && String(t.name ?? '').trim())
    .map((t, i) => ({
      id: String(t.id ?? '').replace(/[^\w-]/g, '').slice(0, 24) || `t${i}${Math.random().toString(36).slice(2, 7)}`,
      name: String(t.name).trim().slice(0, 60),
      kind: t.kind === 'flaw' ? 'flaw' : 'merit',
      dots: clampInt(t.dots ?? 1, 0, 5),
      note: String(t.note ?? t.description ?? '').trim().slice(0, 300)
    }))
    .slice(0, 20)
}

/** Merit and flaw names a haven (or a place) often has, for the name boxes. */
export const HAVEN_TRAIT_NAMES = ['Business Establishment', 'Cell', 'Creepy', 'Compromised', 'Furcus', 'Guardian', 'Haunted', 'Hidden Armory', 'Holy Ground', 'House of Leaves', 'Laboratory', 'Library', 'Location', 'Luxury', 'Machine Shop', 'Mobile Shelter', 'Nightspot', 'Obvious Predator', 'Postern', 'Red-flagged', 'Resilient', 'Secret Lair', 'Security System', 'Shared', 'Shrine', 'Spawning Pool', 'Steady Income', 'Stomping Grounds', 'Surgery', 'Terrific Acoustics', 'Total Eyesore', 'Unusual', 'Warding', 'Watchmen', 'Watering Hole']

/** Somewhere you can sleep: a haven, or any place someone lives in. */
export const isHavenPlace = (p) => !!p && (p.type === 'haven' || (p.uses ?? []).includes('live'))

/** A listing as stored, with every missing or broken value fixed. */
export function normalizeListing (raw = {}) {
  const type = typeOf(raw.type)
  return {
    id: String(raw.id || '').slice(0, 40) || null,
    name: String(raw.name ?? '').trim().slice(0, 80) || TYPES[type].label,
    type,
    city: String(raw.city ?? '').trim().slice(0, 40) || 'Las Vegas',
    area: String(raw.area ?? '').trim().slice(0, 60),
    address: String(raw.address ?? '').trim().slice(0, 160),
    blurb: String(raw.blurb ?? '').trim().slice(0, 500),
    price: money(raw.price),
    claim: !!raw.claim,
    rent: money(raw.rent),
    rentEvery: raw.rentEvery === 'week' ? 'week' : 'month',
    upkeep: raw.upkeep === '' || raw.upkeep == null ? null : money(raw.upkeep),
    haven: clampInt(raw.haven, 0, 5),
    herd: clampInt(raw.herd, 0, 5),
    cash: money(raw.cash),
    comes: normalizeComes(raw.comes),
    lat: coord(raw.lat),
    lng: coord(raw.lng),
    img: SAFE_IMG.test(String(raw.img ?? '')) ? String(raw.img) : '',
    imgs: (Array.isArray(raw.imgs) ? raw.imgs : []).map(String).filter(u => SAFE_IMG.test(u)).slice(0, 8),
    imgCredit: String(raw.imgCredit ?? '').slice(0, 80),
    host: normalizeHost(raw.host),
    reviews: normalizeReviews(raw.reviews),
    hidden: !!raw.hidden
  }
}

/** 0.4.0: who's selling or letting it (Airbnb's host card): { name, blurb, since, actorId } or null. */
export function normalizeHost (h) {
  if (!h || typeof h !== 'object' || !String(h.name ?? '').trim()) return null
  return {
    name: String(h.name).trim().slice(0, 60),
    blurb: String(h.blurb ?? '').trim().slice(0, 240),
    since: String(h.since ?? '').trim().slice(0, 30),
    actorId: h.actorId ? String(h.actorId) : null
  }
}

/** 0.4.0: in-world reviews: [{ who, kind: kindred|mortal|ghoul, stars 1-5, when, text }]. */
export function normalizeReviews (list) {
  return (Array.isArray(list) ? list : [])
    .filter(r => r && String(r.text ?? '').trim())
    .map(r => ({
      who: String(r.who ?? 'Someone').trim().slice(0, 40) || 'Someone',
      kind: ['kindred', 'mortal', 'ghoul'].includes(r.kind) ? r.kind : 'mortal',
      stars: clampInt(r.stars ?? 5, 1, 5),
      when: String(r.when ?? '').trim().slice(0, 30),
      text: String(r.text).trim().slice(0, 400)
    }))
    .slice(0, 8)
}

/** The average of a place's reviews to one decimal, or 0 with none. */
export function rating (reviews = []) {
  if (!reviews.length) return 0
  return Math.round((reviews.reduce((n, r) => n + r.stars, 0) / reviews.length) * 100) / 100
}

/** Every picture of a place, the main one first. */
export const photosOf = (p) => [...new Set([p?.img, ...(p?.imgs ?? [])].filter(Boolean))]

/**
 * 0.4.0: words to search a stock-photo site for a place: what it is, from its name and blurb, at night.
 * Plain words on purpose (photo sites match plain words best).
 */
export function photoQuery (p) {
  const t = `${p?.name ?? ''} ${p?.blurb ?? ''}`.toLowerCase()
  const KEYS = [
    [/motel/, 'motel neon night'], [/storm drain|tunnel|drains/, 'concrete tunnel underground'], [/loft|gallery/, 'industrial loft interior'],
    [/condo|floor|tower|penthouse/, 'luxury apartment city view night'], [/ranch|mid-century|mansion/, 'mid century modern house'],
    [/foreclos|tract|boarded/, 'abandoned suburban house'], [/laundromat/, 'laundromat night'], [/pawn/, 'pawn shop'],
    [/chapel|wedding/, 'las vegas wedding chapel'], [/cab|taxi|limo/, 'taxi night city'], [/gentlemen|strip club/, 'neon lounge red light'],
    [/club|lounge|bar/, 'nightclub crowd lights'], [/plasma|clinic|blood bank|lab/, 'medical clinic interior'], [/casino/, 'casino floor'],
    [/warehouse/, 'warehouse night'], [/church|crypt|chapel/, 'old church night'], [/hotel|suite/, 'hotel suite night'], [/diner/, 'diner night']
  ]
  for (const [re, q] of KEYS) if (re.test(t)) return q
  return { haven: 'apartment interior night', front: 'storefront night', club: 'nightclub neon', blood: 'clinic interior' }[p?.type] ?? 'las vegas night'
}

/** A bill a place puts on the owner's Lifestyle plan: { kind, name, amount, every }. */
function normalizeCost (c) {
  return { kind: String(c?.kind ?? 'other').slice(0, 20), name: String(c?.name ?? '').slice(0, 60), amount: money(c?.amount), every: ['week', 'month', 'year'].includes(c?.every) ? c.every : 'month' }
}

/** An owned place as stored. */
/** The note a sheet import leaves; it goes away once the place has a spot, an address or an area. */
export const IMPORT_NOTE = 'Brought in from the character sheet. Edit it to set where it is.'

export function normalizeProp (raw = {}) {
  const base = normalizeListing(raw)
  const ups = Array.isArray(raw.upgrades) ? raw.upgrades.filter(u => UPGRADES[u]?.types.includes(base.type)) : []
  const uses = Array.isArray(raw.uses) ? raw.uses.filter(u => USES[u]) : []
  return {
    ...base,
    listingId: raw.listingId ?? null,
    ownerId: raw.ownerId ?? null,
    how: ['bought', 'rented', 'claimed', 'granted', 'imported'].includes(raw.how) ? raw.how : 'granted',
    tenure: tenureOf(raw.tenure ?? (raw.how === 'claimed' ? 'squat' : 'own')),
    uses: uses.length ? [...new Set(uses)] : defaultUses(base.type),
    paid: money(raw.paid),
    loan: money(raw.loan),
    costs: (Array.isArray(raw.costs) ? raw.costs : []).map(normalizeCost).filter(c => c.amount > 0).slice(0, 6),
    bills: (Array.isArray(raw.bills) ? raw.bills : []).filter(b => b && b.id).map(b => ({ id: String(b.id), kind: String(b.kind ?? 'other') })).slice(0, 6),
    billActorId: raw.billActorId ? String(raw.billActorId) : null,
    at: Number(raw.at) || 0,
    upgrades: [...new Set(ups)],
    take: money(raw.take),
    vessels: clampInt(raw.vessels, 0, 10),
    closed: clampInt(raw.closed, 0, 30),
    damaged: !!raw.damaged,
    laundered: money(raw.laundered),
    nights: clampInt(raw.nights, 0, 100000),
    earned: money(raw.earned),
    sheetItemIds: Array.isArray(raw.sheetItemIds) ? raw.sheetItemIds.filter(Boolean) : [],
    sheetLinkId: raw.sheetLinkId ? String(raw.sheetLinkId) : null,
    pin: raw.pin && raw.pin.id ? { id: String(raw.pin.id), store: String(raw.pin.store ?? 'gm') } : null,
    note: importNoteDone(raw, base) ? '' : String(raw.note ?? '').slice(0, 400),
    sleepers: [...new Set((Array.isArray(raw.sleepers) ? raw.sleepers : []).map(String).filter(Boolean))].slice(0, 12),
    traits: normalizeTraits(raw.traits),
    havenText: String(raw.havenText ?? '').slice(0, 2000),
    ownerNotes: String(raw.ownerNotes ?? '').slice(0, 1500)
  }
}

function importNoteDone (raw, base) {
  if (String(raw.note ?? '').trim() !== IMPORT_NOTE) return false
  return (Number.isFinite(base.lat) && Number.isFinite(base.lng)) || !!base.address || !!base.area
}

/** 0.2.0: a stored starting listing from 0.1 gets the new fields (rent, what it comes with) once. */
export function upgradeListing (raw) {
  if (!raw || typeof raw !== 'object' || raw.comes !== undefined) return raw
  const def = DEFAULTS.get(raw.id)
  if (!def) return raw
  return { ...raw, price: def.price, rent: def.rent ?? 0, rentEvery: def.rentEvery ?? 'month', comes: def.comes ?? [], claim: !!def.claim }
}

/** The whole world state, with the starting catalog when the Storyteller hasn't made their own. */
export function normalizeState (raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  const listings = (Array.isArray(s.listings) ? s.listings.map(upgradeListing) : LISTINGS).map(normalizeListing).filter(l => l.id)
  const props = (Array.isArray(s.props) ? s.props : []).map(normalizeProp).filter(p => p.id)
  const requests = (Array.isArray(s.requests) ? s.requests : []).filter(r => r && r.id && r.kind).slice(0, 100)
  return {
    listings,
    props,
    requests,
    lastNight: Number.isFinite(Number(s.lastNight)) && s.lastNight !== null ? Number(s.lastNight) : null,
    lastRunAt: Number(s.lastRunAt) || 0,
    log: (Array.isArray(s.log) ? s.log : []).slice(0, 60),
    history: (Array.isArray(s.history) ? s.history : []).filter(h => h && Number.isFinite(Number(h.earned))).slice(0, 30),
    denials: (Array.isArray(s.denials) ? s.denials : []).filter(d => d && d.actorId && d.listingId).slice(0, 60),
    recent: (Array.isArray(s.recent) ? s.recent : []).filter(r => r && r.name).slice(0, 12),
    jobs: s.jobs && typeof s.jobs === 'object' ? { ...s.jobs } : {},
    drafts: (Array.isArray(s.drafts) ? s.drafts : []).map(normalizeListing).slice(0, 12)
  }
}

export const has = (prop, up) => (prop?.upgrades ?? []).includes(up)
export const uses = (prop, u) => (prop?.uses ?? defaultUses(prop?.type)).includes(u)

/** A month's worth of a bill. */
export function monthlyOf ({ amount, every }) {
  const a = Number(amount) || 0
  return every === 'week' ? Math.round(a * 52 / 12) : every === 'year' ? Math.round(a / 12) : Math.round(a)
}

/** What renting it out brings in a night (a month's rent over 30 nights). */
export function rentIncome (prop) {
  if (!uses(prop, 'rentout') || !prop?.rent) return 0
  return Math.round(monthlyOf({ amount: prop.rent, every: prop.rentEvery }) / 30)
}

/** What a place takes in a night when it's open (takings, plus rent from tenants). */
export function grossPerNight (prop) {
  if (!prop) return 0
  const run = uses(prop, 'run') ? (prop.cash || 0) * (has(prop, 'staff') ? 1.4 : 1) : 0
  return Math.round(run) + rentIncome(prop)
}

/** What a place earns a night right now (nothing while closed). */
export function cashPerNight (prop) {
  if (!prop || prop.closed > 0) return 0
  return grossPerNight(prop)
}

/** How many regulars come back each night (the Herd). Closed places still have regulars. */
export function regularsPerNight (prop) {
  if (!prop) return 0
  return (prop.herd || 0) + (has(prop, 'vip') ? 1 : 0) + (has(prop, 'cooler') ? 1 : 0)
}

/** The most the safe holds before takings stop piling up. */
export function safeCap (prop) {
  return Math.round(grossPerNight(prop) * (has(prop, 'safe') ? 10 : 5))
}

/** The Haven dots a place gives right now (a damaged haven is one down until it's fixed). */
export const effectiveHaven = (prop) => Math.max(0, (prop?.haven || 0) - (prop?.damaged ? 1 : 0))

/** What fixing a raided place costs. */
export const repairCost = (prop) => Math.max(2000, Math.round(((prop?.price || prop?.paid || 0) * 0.02) / 100) * 100)

/** One night passes. Returns { prop, earned, wasted, reopened } and never changes the input. */
export function accrue (prop) {
  const p = { ...prop, upgrades: [...(prop.upgrades ?? [])] }
  let reopened = false
  const earnedRaw = cashPerNight(p)
  const cap = safeCap(p)
  const room = Math.max(0, cap - p.take)
  const earned = Math.min(earnedRaw, room)
  p.take += earned
  p.earned = (p.earned || 0) + earned
  p.vessels = regularsPerNight(p)
  p.nights = (p.nights || 0) + 1
  p.laundered = 0
  if (p.closed > 0) {
    p.closed -= 1
    reopened = p.closed === 0
  }
  return { prop: p, earned, wasted: earnedRaw - earned, reopened }
}

/** A hit (raid, robbery, shakedown). Returns { prop, lost, kept }. A haven is damaged instead of closed. */
export function hit (prop, { closeFor = CLOSED_NIGHTS } = {}) {
  const p = { ...prop, upgrades: [...(prop.upgrades ?? [])] }
  const share = has(p, 'watchmen') ? 0 : has(p, 'security') ? 0.5 : 1
  const lost = Math.round(p.take * share)
  p.take -= lost
  if (p.type !== 'haven') p.closed = Math.max(p.closed, clampInt(closeFor, 0, 30))
  return { prop: p, lost, kept: p.take }
}

/** The odds a place is raided tonight, by its owner's Heat (0-5). */
export const RAID_ODDS = [0, 0.01, 0.03, 0.06, 0.12, 0.2]
export function raidChance (prop, heat, scale = 1) {
  if (!prop || prop.closed > 0) return 0
  let c = RAID_ODDS[clampInt(heat, 0, 5)]
  if (prop.type !== 'haven') c *= 1.25
  if (has(prop, 'security')) c *= 0.75
  if (has(prop, 'watchmen')) c *= 0.5
  return Math.min(0.5, Math.max(0, c * (Number(scale) || 0)))
}

/**
 * A raid at Dusk. A business is hit (safe, closed). A haven is tossed: unless a ghoul stops them it is
 * damaged (one Haven dot down until fixed) and anything in its safe goes too.
 * Returns { prop, lost, damaged, held }.
 */
export function raid (prop) {
  if (prop.type !== 'haven') {
    const r = hit(prop)
    return { prop: r.prop, lost: r.lost, damaged: false, held: r.lost === 0 && prop.take > 0 }
  }
  if (has(prop, 'watchmen')) return { prop: { ...prop }, lost: 0, damaged: false, held: true }
  const r = hit(prop)
  return { prop: { ...r.prop, damaged: true }, lost: r.lost, damaged: !prop.damaged, held: false }
}

/**
 * One regular fed on. Feeding without killing slakes one Hunger and can't take Hunger below 1.
 * Returns { ok, reason?, prop, hungerAfter }.
 */
export function feedFrom (prop, hunger) {
  const h = clampInt(hunger, 0, 5)
  if (!prop || prop.vessels < 1) return { ok: false, reason: 'none', prop, hungerAfter: h }
  if (h <= 1) return { ok: false, reason: 'sated', prop, hungerAfter: h }
  return { ok: true, prop: { ...prop, vessels: prop.vessels - 1 }, hungerAfter: h - 1 }
}

/** What selling gets back: a share of what went in, less what's still owed on a mortgage. A lease sells for nothing. */
export function resaleValue (prop) {
  if (!prop || prop.tenure === 'rent' || prop.tenure === 'squat') return 0
  const ups = (prop.upgrades ?? []).reduce((n, u) => n + (UPGRADES[u]?.cost ?? 0), 0)
  const base = prop.tenure === 'mortgage' ? (prop.price || prop.paid || 0) : (prop.paid || prop.price || 0)
  return Math.max(0, Math.round((base + ups) * RESALE) - (prop.tenure === 'mortgage' ? (prop.loan || 0) : 0))
}

/** What a place is worth on paper (for the empire total). */
export function valueOf (prop) {
  if (!prop || prop.tenure === 'rent') return 0
  const ups = (prop.upgrades ?? []).reduce((n, u) => n + (UPGRADES[u]?.cost ?? 0), 0)
  return Math.max(0, (prop.price || prop.paid || 0) + ups - (prop.tenure === 'mortgage' ? (prop.loan || 0) : 0))
}

/* -------------------------------------------------------------- deals and bills */

/** The monthly payment on a loan (30 years at 7%). */
export function mortgagePayment (principal, rate = MORTGAGE_RATE, years = MORTGAGE_YEARS) {
  const p = money(principal)
  if (!p) return 0
  const r = rate / 12
  const n = years * 12
  return Math.round(p * r / (1 - Math.pow(1 + r, -n)))
}

/** Running costs a month for a business you run (unless the Storyteller set their own). */
export function upkeepOf (l) {
  if (!l || typeOf(l.type) === 'haven') return 0
  if (l.upkeep != null) return money(l.upkeep)
  return Math.round(((l.cash || 0) * 30 * UPKEEP_SHARE) / 10) * 10
}

/** The ways a listing can be had. */
export function tenuresFor (l) {
  const out = []
  if (l?.rent > 0) out.push('rent')
  if (l?.price > 0) out.push('mortgage', 'own')
  if (l?.claim) out.push('squat')
  return out
}

/**
 * What a deal costs: { tenure, upfront, loan, costs: [{ kind, name, amount, every }], monthly }.
 * costs are the bills it puts on Lifestyle (rent, mortgage, property tax, running costs).
 */
export function terms (l, tenure, { useList = null } = {}) {
  const t = tenureOf(tenure)
  const price = money(l?.price)
  const name = l?.name ?? 'the place'
  const costs = []
  let upfront = 0
  let loan = 0
  if (t === 'rent') {
    const rent = money(l?.rent)
    upfront = rent * RENT_UPFRONT
    costs.push({ kind: 'rent', name: `Rent: ${name}`, amount: rent, every: l?.rentEvery === 'week' ? 'week' : 'month' })
  } else if (t === 'mortgage') {
    upfront = Math.round(price * DOWN_PAYMENT)
    loan = price - upfront
    costs.push({ kind: 'mortgage', name: `Mortgage: ${name}`, amount: mortgagePayment(loan), every: 'month' })
  } else if (t === 'own') {
    upfront = price
  }
  if ((t === 'mortgage' || t === 'own') && price) costs.push({ kind: 'tax', name: `Property tax: ${name}`, amount: Math.round(price * TAX_RATE / 12), every: 'month' })
  const usesNow = useList ?? defaultUses(l?.type)
  const upkeep = usesNow.includes('run') ? upkeepOf(l) : 0
  if (upkeep) costs.push({ kind: 'upkeep', name: `Running costs: ${name}`, amount: upkeep, every: 'month' })
  const clean = costs.filter(c => c.amount > 0)
  return { tenure: t, upfront, loan, costs: clean, monthly: clean.reduce((n, c) => n + monthlyOf(c), 0) }
}

/** The Bank's money table ("no roll below" for 0-5 Resources dots), when the Bank isn't there to ask. */
export const NO_ROLL_BELOW = [100, 100, 1000, 5000, 25000, 250000]

/** Cost rating 0-5 for a price (the Bank's house rule). */
export function costRating (price, noRollBelow = NO_ROLL_BELOW) {
  const p = Math.abs(Number(price) || 0)
  let rating = 0
  for (let d = 1; d <= 5; d++) if (p >= noRollBelow[d]) rating = d
  return rating
}

/** V5 successes: 6+ counts, and each pair of 10s is worth two extra. */
export function countSuccesses (values) {
  const v = values.map(Number)
  const tens = v.filter(x => x === 10).length
  return v.filter(x => x >= 6).length + Math.floor(tens / 2) * 2
}

/**
 * Can this character take this deal, and does it need a roll?
 *   own:      only if checking + savings cover the price. No roll.
 *   rent:     only if they cover the first payment and the deposit. No roll.
 *   mortgage: they need the down payment, and a Finance + Resources roll against the loan's cost
 *             rating + strain, unless the loan is under their own "no roll below".
 *   squat:    free.
 * funds = checking + savings (null = no Bank: anything goes, no roll).
 * Returns { ok, reason?, needsRoll, pool, difficulty, rating }.
 */
export function financeCheck ({ tenure, upfront = 0, loan = 0, funds = null, dots = 0, finance = 0, strain = 0, noRollBelow = NO_ROLL_BELOW }) {
  const t = tenureOf(tenure)
  const d = clampInt(dots, 0, 5)
  const pool = Math.max(1, clampInt(finance, 0, 10) + d)
  const rating = costRating(loan, noRollBelow)
  const difficulty = rating + Math.max(0, Number(strain) || 0)
  const base = { needsRoll: false, pool, difficulty, rating }
  if (t === 'squat') return { ok: true, ...base }
  if (funds != null && upfront > funds + 0.001) return { ok: false, reason: t === 'own' ? 'short' : t === 'rent' ? 'shortRent' : 'shortDown', ...base }
  if (t === 'mortgage' && funds != null && loan >= noRollBelow[d]) return { ok: true, ...base, needsRoll: true }
  return { ok: true, ...base }
}

/* -------------------------------------------------------------- laundering */

/** How much cash can go through this place into the bank tonight without anyone noticing. */
export function cleanRoom (prop) {
  if (!prop || !['front', 'club'].includes(prop.type) || !uses(prop, 'run')) return 0
  const nightly = Math.round((prop.cash || 0) * (has(prop, 'staff') ? 1.4 : 1))
  return Math.max(0, nightly * CLEAN_NIGHTS - (prop.laundered || 0))
}

/* -------------------------------------------------------------- what the cards show */

/** A short "what it gives you" list for a listing or a place, for cards. */
export function yields (p) {
  const out = []
  const haven = p.upgrades ? effectiveHaven(p) : p.haven
  if (haven) out.push({ key: 'haven', icon: 'fa-solid fa-house-chimney', text: `Haven ${'●'.repeat(haven)}${p.damaged ? ' (damaged)' : ''}` })
  const regulars = p.upgrades ? regularsPerNight(p) : (p.herd || 0)
  if (regulars) out.push({ key: 'herd', icon: 'fa-solid fa-droplet', text: `${regulars} ${p.type === 'blood' ? (regulars === 1 ? 'bag' : 'bags') : (regulars === 1 ? 'regular' : 'regulars')} a night` })
  const cash = p.upgrades ? grossPerNight(p) : (p.cash || 0)
  if (cash) out.push({ key: 'cash', icon: 'fa-solid fa-sack-dollar', text: `${usd(cash)} a night` })
  return out
}

export const usd = (n) => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`

/** "$1.65M", "$385K", "$1,400" for price tags. */
export function shortUsd (n) {
  const v = Math.round(Number(n) || 0)
  if (v >= 1e6) return `$${parseFloat((v / 1e6).toFixed(2))}M`
  if (v >= 1e4) return `$${Math.round(v / 1000)}K`
  return usd(v)
}

/** "$320 a week", "$2,400 a month". */
export const perText = (amount, every) => `${usd(amount)} a ${every === 'week' ? 'week' : every === 'year' ? 'year' : 'month'}`

/** Summary for the night: how many places earned, the total, any reopened. */
export function nightSummary (results) {
  const earned = results.reduce((n, r) => n + r.earned, 0)
  const wasted = results.reduce((n, r) => n + r.wasted, 0)
  const reopened = results.filter(r => r.reopened).map(r => r.prop.name)
  const earners = results.filter(r => r.earned > 0).length
  return { earned, wasted, reopened, earners }
}

/** The whole empire at a glance: { count, value, nightly, monthlyIn, monthlyOut, safes, regulars }. */
export function empire (props) {
  const list = Array.isArray(props) ? props : []
  const nightly = list.reduce((n, p) => n + cashPerNight(p), 0)
  return {
    count: list.length,
    value: list.reduce((n, p) => n + valueOf(p), 0),
    nightly,
    monthlyIn: nightly * 30,
    monthlyOut: list.reduce((n, p) => n + p.costs.reduce((m, c) => m + monthlyOf(c), 0), 0),
    safes: list.reduce((n, p) => n + p.take, 0),
    regulars: list.reduce((n, p) => n + p.vessels, 0)
  }
}

/* -------------------------------------------------------------- type cards */

// A small seeded random, so a night's guest list stays the same every time the card is drawn.
function seeded (seed) {
  let h = 2166136261
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return () => {
    h += 0x6D2B79F5
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FIRST = ['Dani', 'Marco', 'Keisha', 'Tyler', 'Ana', 'Jules', 'Brett', 'Mai', 'Rosa', 'Devon', 'Lexi', 'Omar', 'Cass', 'Nico', 'Tess', 'Jaylen', 'Priya', 'Hank', 'Vee', 'Luis']
const LOOKS = ['bachelorette, third shot deep', 'bartender off shift', 'conventioneer with a lanyard', 'dealer from the Cosmo', 'nurse after a double', 'influencer filming everything', 'regular who tips in chips', 'tourist who lost the group', 'bouncer\'s cousin', 'poker player on a heater', 'student who should be studying', 'drummer from the opening band']
export const RESONANCES = {
  Choleric: { color: '#ef4444', vibe: 'angry, hungry, picking fights' },
  Melancholic: { color: '#60a5fa', vibe: 'sad, nostalgic, far away' },
  Phlegmatic: { color: '#a3e635', vibe: 'calm, slow, hard to rattle' },
  Sanguine: { color: '#f472b6', vibe: 'happy, horny, all in' }
}

/** Tonight's guest list at a club: [{ name, look, resonance }], one per regular left. */
export function guestList (prop, night = 0) {
  const rnd = seeded(`${prop?.id}:${night}`)
  const keys = Object.keys(RESONANCES)
  return Array.from({ length: clampInt(prop?.vessels, 0, 10) }, () => ({
    name: FIRST[Math.floor(rnd() * FIRST.length)],
    look: LOOKS[Math.floor(rnd() * LOOKS.length)],
    resonance: keys[Math.floor(rnd() * keys.length)]
  }))
}

/** What's in the cooler at a blood source: [{ type, label }], one bag per feeding left. */
export function coolerStock (prop, night = 0) {
  const rnd = seeded(`${prop?.id}:cooler:${night}`)
  const types = [['O+', 0.38], ['A+', 0.34], ['B+', 0.09], ['O-', 0.07], ['A-', 0.06], ['AB+', 0.03], ['B-', 0.02], ['AB-', 0.01]]
  return Array.from({ length: clampInt(prop?.vessels, 0, 10) }, () => {
    let x = rnd()
    for (const [t, w] of types) { if ((x -= w) <= 0) return { type: t } }
    return { type: 'O+' }
  })
}

/** A haven's protections and a word for how safe the day is. */
export function havenSecurity (prop) {
  const items = [
    { id: 'shutters', label: 'Sun sealed', on: has(prop, 'shutters') || prop?.type === 'haven' && /drain|bunker|basement|shelter/i.test(`${prop?.name} ${prop?.blurb}`) },
    { id: 'security', label: 'Cameras and alarm', on: has(prop, 'security') },
    { id: 'postern', label: 'A back way out', on: has(prop, 'postern') || (prop?.comes ?? []).some(c => /postern/i.test(c.name)) },
    { id: 'watchmen', label: 'Someone awake', on: has(prop, 'watchmen') }
  ]
  const score = items.filter(i => i.on).length - (prop?.damaged ? 1 : 0)
  const word = prop?.damaged ? 'Tossed. Fix it before you trust it.' : score >= 4 ? 'A fortress.' : score === 3 ? 'Safe as it gets.' : score === 2 ? 'Safe enough.' : score === 1 ? 'Thin. Lock the door.' : 'Exposed.'
  return { items, score: Math.max(0, score), word }
}

/* -------------------------------------------------------------- the drawn map */

/** x, y in 0-1 across a city's bounds (y down), or null outside them. */
export function project (lat, lng, bounds = CITY_BOUNDS['Las Vegas']) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !bounds) return null
  const x = (lng - bounds.west) / (bounds.east - bounds.west)
  const y = (bounds.north - lat) / (bounds.north - bounds.south)
  if (x < 0 || x > 1 || y < 0 || y > 1) return null
  return { x, y }
}

/** The reverse: a click at x, y (0-1) to a latitude and longitude, rounded to 4 places. */
export function unproject (x, y, bounds = CITY_BOUNDS['Las Vegas']) {
  const lng = bounds.west + Math.min(1, Math.max(0, x)) * (bounds.east - bounds.west)
  const lat = bounds.north - Math.min(1, Math.max(0, y)) * (bounds.north - bounds.south)
  return { lat: Math.round(lat * 1e4) / 1e4, lng: Math.round(lng * 1e4) / 1e4 }
}

/* -------------------------------------------------------------- AI listings */

/** A listing from the AI's JSON, checked: numbers in range, a known type, a spot inside the city. */
export function fromAi (raw, { city = 'Las Vegas', makeId = () => `ai-${Math.random().toString(36).slice(2, 10)}` } = {}) {
  if (!raw || typeof raw !== 'object' || !String(raw.name ?? '').trim()) return null
  const l = normalizeListing({ ...raw, id: makeId(), city, hidden: false, img: '' })
  const b = CITY_BOUNDS[city]
  if (b && !project(l.lat, l.lng, b)) { l.lat = null; l.lng = null }
  l.price = Math.min(l.price, 50000000)
  l.rent = Math.min(l.rent, 200000)
  l.cash = Math.min(l.cash, 5000)
  if (!l.price && !l.rent) l.claim = true
  return l
}

/**
 * Who can act on a place: the owner Actor's owners, and members of a coterie that owns it.
 * Pure: takes the facts, not documents.  owner = { id, memberUuids: [] }, me = { actorIds, uuids, isGM }
 */
export function canManage (ownerFacts, me) {
  if (me?.isGM) return true
  if (!ownerFacts) return false
  if ((me?.actorIds ?? []).includes(ownerFacts.id)) return true
  return (ownerFacts.memberUuids ?? []).some(u => (me?.uuids ?? []).includes(u))
}
