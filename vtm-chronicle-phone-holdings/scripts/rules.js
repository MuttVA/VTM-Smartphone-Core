/**
 * Holdings: the pure rules. No Foundry calls in this file, so tests can run it in Node.
 *
 *   TYPES        what a place is: a haven you sleep in, a front that earns, a club with regulars,
 *                a blood source (a plasma center, a clinic) with bagged blood
 *   UPGRADES     what an owner can add (security, a back way out, better staff, a VIP room...)
 *   LISTINGS     the starting catalog: Las Vegas places to buy or claim (the Storyteller edits it)
 *   accrue       one night of income: takings pile up in the safe, regulars come back
 *   hit          a raid or a shakedown: the safe is emptied (unless defended), the place closes
 *   feedFrom     one regular fed on: one Hunger slaked, never below 1 (no kill)
 *
 * V5 ties: `haven` is the Haven background's dots, `herd` is the Herd background's dots (also the
 * number of regulars who come back each night), and the cash is what a front earns a night. The
 * Storyteller can put Haven and Herd on the sheet when a place changes hands.
 */

export const TYPES = {
  haven: { label: 'Haven', icon: 'fa-solid fa-house-chimney', color: '#8b5cf6', mapKind: 'haven', vis: 'private' },
  front: { label: 'Front', icon: 'fa-solid fa-store', color: '#d4a537', mapKind: 'business', vis: 'public' },
  club: { label: 'Club', icon: 'fa-solid fa-martini-glass-citrus', color: '#ec4899', mapKind: 'nightlife', vis: 'public' },
  blood: { label: 'Blood source', icon: 'fa-solid fa-droplet', color: '#dc2626', mapKind: 'feeding', vis: 'private' }
}
export const typeOf = (t) => (TYPES[t] ? t : 'haven')

/**
 * Upgrades. `types` lists where each can go. Effects live in the functions below, not here.
 */
export const UPGRADES = {
  shutters: { label: 'Blackout shutters', blurb: 'Sealed windows and a door that locks from inside. Safe day-sleep.', cost: 4000, types: ['haven'], icon: 'fa-solid fa-window-maximize' },
  postern: { label: 'A back way out', blurb: 'A second exit nobody watches: a crawlspace, a service tunnel, a neighbor\'s garage. (Postern)', cost: 9000, types: ['haven', 'club'], icon: 'fa-solid fa-person-running' },
  security: { label: 'Security system', blurb: 'Cameras, alarms, a monitoring contract. A hit only takes half the safe.', cost: 15000, types: ['haven', 'front', 'club', 'blood'], icon: 'fa-solid fa-video' },
  watchmen: { label: 'Ghoul on the door', blurb: 'Someone loyal who stays awake. A hit takes nothing from the safe. (Watchmen)', cost: 25000, types: ['haven', 'front', 'club', 'blood'], icon: 'fa-solid fa-user-shield' },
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

/**
 * The starting catalog. Places are invented; neighborhoods and coordinates are real Las Vegas.
 * price 0 with claim: true = nobody sells it, you take it.
 */
export const LISTINGS = [
  { id: 'desert-rose', name: 'Room 9, Desert Rose Motel', type: 'haven', area: 'East Fremont', price: 1400, haven: 1, herd: 0, cash: 0, lat: 36.1668, lng: -115.1318, blurb: 'Weekly rate, cash only, no questions. The manager has seen worse than you and still turns the sign on at dusk.' },
  { id: 'storm-drains', name: 'The storm drains under Flamingo', type: 'haven', area: 'Under the Strip', price: 0, claim: true, haven: 1, herd: 1, cash: 0, lat: 36.1153, lng: -115.1762, blurb: 'Miles of concrete tunnel under the casinos. People live down here already. Nobody counts them.' },
  { id: 'arts-loft', name: 'Loft above a gallery, 18b', type: 'haven', area: 'Arts District', price: 385000, haven: 2, herd: 0, cash: 0, lat: 36.1588, lng: -115.1527, blurb: 'Brick walls, steel shutters, a freight elevator with a key. The gallery downstairs closes at nine.' },
  { id: 'paradise-condo', name: 'Paradise Road, 31st floor', type: 'haven', area: 'Paradise', price: 640000, haven: 2, herd: 0, cash: 0, lat: 36.1336, lng: -115.1529, blurb: 'Floor-to-ceiling glass facing the Strip, motorized blackout blinds, a doorman who never looks up.' },
  { id: 'scotch-80s', name: 'Mid-century ranch, Scotch 80s', type: 'haven', area: 'Scotch 80s', price: 1650000, haven: 3, herd: 0, cash: 0, lat: 36.1606, lng: -115.1683, blurb: 'Old money, old trees, a basement the original owner built for the bomb. Walls thick enough for anything.' },
  { id: 'tract-home', name: 'Foreclosed tract home', type: 'haven', area: 'North Las Vegas', price: 0, claim: true, haven: 1, herd: 0, cash: 0, lat: 36.2203, lng: -115.1102, blurb: 'Bank-owned since 2009, lawn gone to gravel. The power still works if you know who to pay.' },
  { id: 'lucky-spin', name: 'Lucky Spin Laundromat', type: 'front', area: 'East Charleston', price: 185000, haven: 0, herd: 0, cash: 140, lat: 36.1591, lng: -115.1003, blurb: 'Open 24 hours. Quarters in, clean money out. The back office has no windows.' },
  { id: 'gold-pawn', name: 'Fremont Gold & Pawn', type: 'front', area: 'Downtown', price: 260000, haven: 0, herd: 0, cash: 210, lat: 36.1712, lng: -115.1431, blurb: 'Watches, rings, guitars, guns. Desperate people sell things here at three in the morning.' },
  { id: 'silver-chapel', name: 'Silver Bells Wedding Chapel', type: 'front', area: 'Las Vegas Blvd', price: 480000, haven: 0, herd: 1, cash: 260, lat: 36.1583, lng: -115.1531, blurb: 'Drive-through vows till 2 AM. Every couple is drunk, happy and gone by morning. Nobody remembers the officiant.' },
  { id: 'sunset-cabs', name: 'Sunset Cab & Limo', type: 'front', area: 'Industrial Road', price: 360000, haven: 0, herd: 0, cash: 300, lat: 36.1452, lng: -115.1702, blurb: 'Forty cars, drivers who see everything and say nothing. A cab can take anyone anywhere.' },
  { id: 'velvet-rope', name: 'The Velvet Rope', type: 'club', area: 'Off Koval', price: 2200000, haven: 0, herd: 2, cash: 620, lat: 36.1171, lng: -115.1631, blurb: 'Bass you feel in your teeth, a line around the block, bottle service in the dark. Half the regulars would let you bite them for the VIP list.' },
  { id: 'desert-bloom', name: 'Desert Bloom Gentlemen\'s Club', type: 'club', area: 'Industrial Road', price: 1600000, haven: 0, herd: 2, cash: 520, lat: 36.1322, lng: -115.1692, blurb: 'Red light, slow songs, private rooms by the half hour. People come here to be touched and to forget it.' },
  { id: 'mojave-plasma', name: 'Mojave Plasma Center', type: 'blood', area: 'Maryland Parkway', price: 620000, haven: 0, herd: 3, cash: 120, lat: 36.1102, lng: -115.1362, blurb: 'Fifty dollars a visit, students and gig workers in recliners. What goes in the cooler doesn\'t all go to the lab.' }
]

const clampInt = (n, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(n) || 0)))
const money = (n) => Math.max(0, Math.round(Number(n) || 0))
const SAFE_IMG = /^(https?:\/\/|[\w./%-]+\.(png|jpe?g|webp|gif|avif|svg))/i

/** A listing as stored, with every missing or broken value fixed. */
export function normalizeListing (raw = {}) {
  const type = typeOf(raw.type)
  return {
    id: String(raw.id || '').slice(0, 40) || null,
    name: String(raw.name ?? '').trim().slice(0, 80) || TYPES[type].label,
    type,
    area: String(raw.area ?? '').trim().slice(0, 60),
    blurb: String(raw.blurb ?? '').trim().slice(0, 400),
    price: money(raw.price),
    claim: !!raw.claim,
    haven: clampInt(raw.haven, 0, 5),
    herd: clampInt(raw.herd, 0, 5),
    cash: money(raw.cash),
    lat: Number.isFinite(Number(raw.lat)) && raw.lat !== '' && raw.lat != null ? Number(raw.lat) : null,
    lng: Number.isFinite(Number(raw.lng)) && raw.lng !== '' && raw.lng != null ? Number(raw.lng) : null,
    img: SAFE_IMG.test(String(raw.img ?? '')) ? String(raw.img) : '',
    hidden: !!raw.hidden
  }
}

/** An owned place as stored. */
export function normalizeProp (raw = {}) {
  const base = normalizeListing(raw)
  const ups = Array.isArray(raw.upgrades) ? raw.upgrades.filter(u => UPGRADES[u]?.types.includes(base.type)) : []
  return {
    ...base,
    listingId: raw.listingId ?? null,
    ownerId: raw.ownerId ?? null,
    how: ['bought', 'claimed', 'granted'].includes(raw.how) ? raw.how : 'granted',
    paid: money(raw.paid),
    at: Number(raw.at) || 0,
    upgrades: [...new Set(ups)],
    take: money(raw.take),
    vessels: clampInt(raw.vessels, 0, 10),
    closed: clampInt(raw.closed, 0, 30),
    nights: clampInt(raw.nights, 0, 100000),
    earned: money(raw.earned),
    sheetItemIds: Array.isArray(raw.sheetItemIds) ? raw.sheetItemIds.filter(Boolean) : [],
    pin: raw.pin && raw.pin.id ? { id: String(raw.pin.id), store: String(raw.pin.store ?? 'gm') } : null,
    note: String(raw.note ?? '').slice(0, 400)
  }
}

/** The whole world state, with the starting catalog when the Storyteller hasn't made their own. */
export function normalizeState (raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  const listings = (Array.isArray(s.listings) ? s.listings : LISTINGS).map(normalizeListing).filter(l => l.id)
  const props = (Array.isArray(s.props) ? s.props : []).map(normalizeProp).filter(p => p.id)
  const requests = (Array.isArray(s.requests) ? s.requests : []).filter(r => r && r.id && r.kind).slice(0, 100)
  return {
    listings,
    props,
    requests,
    lastNight: Number.isFinite(Number(s.lastNight)) ? Number(s.lastNight) : null,
    lastRunAt: Number(s.lastRunAt) || 0,
    log: (Array.isArray(s.log) ? s.log : []).slice(0, 60)
  }
}

export const has = (prop, up) => (prop?.upgrades ?? []).includes(up)

/** What a place earns a night right now (nothing while closed). */
export function cashPerNight (prop) {
  if (!prop || prop.closed > 0) return 0
  return Math.round((prop.cash || 0) * (has(prop, 'staff') ? 1.4 : 1))
}

/** How many regulars come back each night (the Herd). Closed places still have regulars. */
export function regularsPerNight (prop) {
  if (!prop) return 0
  return (prop.herd || 0) + (has(prop, 'vip') ? 1 : 0) + (has(prop, 'cooler') ? 1 : 0)
}

/** The most the safe holds before takings stop piling up. */
export function safeCap (prop) {
  return Math.round((prop?.cash || 0) * (has(prop, 'staff') ? 1.4 : 1) * (has(prop, 'safe') ? 10 : 5))
}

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
  if (p.closed > 0) {
    p.closed -= 1
    reopened = p.closed === 0
  }
  return { prop: p, earned, wasted: earnedRaw - earned, reopened }
}

/** A hit (raid, robbery, shakedown). Returns { prop, lost, kept }. */
export function hit (prop, { closeFor = CLOSED_NIGHTS } = {}) {
  const p = { ...prop, upgrades: [...(prop.upgrades ?? [])] }
  const share = has(p, 'watchmen') ? 0 : has(p, 'security') ? 0.5 : 1
  const lost = Math.round(p.take * share)
  p.take -= lost
  if (p.type !== 'haven') p.closed = Math.max(p.closed, clampInt(closeFor, 0, 30))
  return { prop: p, lost, kept: p.take }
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

/** What selling gets back. */
export function resaleValue (prop) {
  const ups = (prop?.upgrades ?? []).reduce((n, u) => n + (UPGRADES[u]?.cost ?? 0), 0)
  return Math.round(((prop?.paid || 0) + ups) * RESALE)
}

/** A short "what it gives you" list for a listing or a place, for cards. */
export function yields (p) {
  const out = []
  if (p.haven) out.push({ key: 'haven', icon: 'fa-solid fa-house-chimney', text: `Haven ${'●'.repeat(p.haven)}` })
  const regulars = p.upgrades ? regularsPerNight(p) : (p.herd || 0)
  if (regulars) out.push({ key: 'herd', icon: 'fa-solid fa-droplet', text: `${regulars} ${p.type === 'blood' ? (regulars === 1 ? 'bag' : 'bags') : (regulars === 1 ? 'regular' : 'regulars')} a night` })
  const cash = p.upgrades ? Math.round((p.cash || 0) * (has(p, 'staff') ? 1.4 : 1)) : (p.cash || 0)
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

/** Summary for the night: how many places earned, the total, any reopened. */
export function nightSummary (results) {
  const earned = results.reduce((n, r) => n + r.earned, 0)
  const wasted = results.reduce((n, r) => n + r.wasted, 0)
  const reopened = results.filter(r => r.reopened).map(r => r.prop.name)
  const earners = results.filter(r => r.earned > 0).length
  return { earned, wasted, reopened, earners }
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
