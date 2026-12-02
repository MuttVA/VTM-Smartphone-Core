/**
 * Maps 0.5.0: the rules, with no Foundry or Leaflet in them (so tests can run them in Node).
 *
 *   KINDS        what a pin is (Elysium, feeding ground, haven, Heat hotspot, SPC last seen...)
 *   VISIBILITY   who sees it: everyone, my coterie, only me, or the Storyteller alone
 *   canSee       the read rule; canEdit the write rule (only the maker, or a GM)
 *   cityBox      the box searches stay inside (the GM's starting view, about the Las Vegas valley)
 */

export const DEFAULT_COLOR = '#8a2a3a'
export const SAFE_COLOR = /^#[0-9a-fA-F]{6}$/

/**
 * Pin kinds. `vis` is the visibility a new pin of that kind starts with (the maker can change it).
 * `kindred` kinds have their own layer switch and go on the Chronicle Wire.
 */
export const KINDS = {
  pin: { label: 'Pin', icon: 'fa-solid fa-location-dot', color: '#8a2a3a', vis: 'public' },
  elysium: { label: 'Elysium', icon: 'fa-solid fa-landmark', color: '#c9a24a', vis: 'public', kindred: true },
  feeding: { label: 'Feeding ground', icon: 'fa-solid fa-droplet', color: '#c0122f', vis: 'private', kindred: true },
  haven: { label: 'Haven', icon: 'fa-solid fa-house-chimney', color: '#7b4fb0', vis: 'private', kindred: true },
  heat: { label: 'Heat hotspot', icon: 'fa-solid fa-fire', color: '#ff5a1f', vis: 'coterie', kindred: true },
  seen: { label: 'Last seen', icon: 'fa-solid fa-user-secret', color: '#6f9bd1', vis: 'coterie', kindred: true },
  business: { label: 'Business', icon: 'fa-solid fa-building', color: '#8a8f99', vis: 'public' },
  nightlife: { label: 'Nightlife', icon: 'fa-solid fa-martini-glass', color: '#e0428e', vis: 'public' },
  transit: { label: 'Transit', icon: 'fa-solid fa-car', color: '#5a7d8f', vis: 'public' },
  watched: { label: 'Watched', icon: 'fa-solid fa-eye', color: '#d9a400', vis: 'coterie' },
  danger: { label: 'Danger', icon: 'fa-solid fa-triangle-exclamation', color: '#e0402a', vis: 'public' },
  kill: { label: 'Kill site', icon: 'fa-solid fa-skull', color: '#5c0a14', vis: 'private' }
}

export const KINDRED_KINDS = Object.keys(KINDS).filter(k => KINDS[k].kindred)

/** Pins from 0.4 and older only had an icon; this reads the kind back from it. */
const LEGACY_ICON_KIND = {
  'fa-solid fa-location-dot': 'pin',
  'fa-solid fa-house': 'haven',
  'fa-solid fa-building': 'business',
  'fa-solid fa-martini-glass': 'nightlife',
  'fa-solid fa-car': 'transit',
  'fa-solid fa-eye': 'watched',
  'fa-solid fa-triangle-exclamation': 'danger',
  'fa-solid fa-skull': 'kill'
}

export function kindOf (item) {
  if (item?.kind && KINDS[item.kind]) return item.kind
  return LEGACY_ICON_KIND[item?.icon] ?? 'pin'
}

export const VISIBILITY = {
  public: { label: 'Everyone', icon: 'fa-solid fa-earth-americas' },
  coterie: { label: 'My coterie', icon: 'fa-solid fa-people-group' },
  private: { label: 'Only me', icon: 'fa-solid fa-lock' },
  gm: { label: 'Storyteller only', icon: 'fa-solid fa-mask' }
}

/** Pins from 0.4 and older were all public. */
export function visOf (item) {
  return VISIBILITY[item?.vis] ? item.vis : 'public'
}

export const RESONANCES = ['', 'Choleric', 'Melancholic', 'Phlegmatic', 'Sanguine', 'Animal', 'Empty']

export function safeColor (color, kind = 'pin') {
  return SAFE_COLOR.test(color ?? '') ? color : (KINDS[kind]?.color ?? DEFAULT_COLOR)
}

export function clampHeat (n) {
  const v = Math.round(Number(n) || 0)
  return Math.min(5, Math.max(1, v || 1))
}

/**
 * Who sees a pin. viewer = { userId, isGM, coterieIds: [] }.
 * A GM sees everything. The maker always sees their own. "coterie" pins show to anyone whose
 * character is in the coterie the pin was shared with.
 */
export function canSee (item, viewer) {
  if (!item) return false
  if (viewer?.isGM) return true
  const vis = visOf(item)
  if (vis === 'public') return true
  if (vis === 'gm') return false
  if (item.creatorUserId && item.creatorUserId === viewer?.userId) return true
  if (vis === 'coterie') return !!item.coterieId && (viewer?.coterieIds ?? []).includes(item.coterieId)
  return false
}

/** Only the maker (by user, or by character for old pins with no user) or a GM may change or delete a pin. */
export function canEdit (item, viewer) {
  if (!item) return false
  if (viewer?.isGM) return true
  if (item.creatorUserId) return item.creatorUserId === viewer?.userId
  return !!viewer?.actorId && item.creatorActorId === viewer.actorId
}

/**
 * The box a place search stays inside: around the GM's starting view, at least the whole
 * Las Vegas valley (Henderson to North Las Vegas, Summerlin to Sunrise Manor).
 * Returns Nominatim's viewbox order: left, top, right, bottom.
 */
export function cityBox (view) {
  const lat = Number.isFinite(view?.lat) ? view.lat : 36.1699
  const lng = Number.isFinite(view?.lng) ? view.lng : -115.1398
  const dLat = 0.28
  const dLng = 0.34
  return [lng - dLng, lat + dLat, lng + dLng, lat - dLat].map(n => Math.round(n * 10000) / 10000)
}

export function inBox (box, lat, lng) {
  const [left, top, right, bottom] = box
  return lng >= left && lng <= right && lat <= top && lat >= bottom
}

/** Nominatim names are long ("Fremont Street, Downtown, Las Vegas, Clark County, Nevada, 89101, United States"). */
export function shortPlaceName (displayName) {
  const parts = String(displayName ?? '').split(',').map(s => s.trim()).filter(Boolean)
  const drop = /^(United States|Nevada|Clark County|\d{5}(-\d{4})?)$/i
  const kept = parts.filter(p => !drop.test(p))
  return { title: kept[0] ?? parts[0] ?? '', detail: kept.slice(1, 3).join(', ') }
}

/** Pins whose label or note matches a search, best first: label starts-with, then label contains, then note. */
export function matchPins (items, query, limit = 5) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return []
  const scored = []
  for (const item of items) {
    if (item.type !== 'marker') continue
    const label = String(item.label ?? '').toLowerCase()
    const note = `${item.description ?? ''} ${item.spcName ?? ''} ${item.address ?? ''}`.toLowerCase()
    const score = label.startsWith(q) ? 0 : label.includes(q) ? 1 : note.includes(q) ? 2 : -1
    if (score >= 0) scored.push({ item, score })
  }
  return scored.sort((a, b) => a.score - b.score || String(a.item.label).localeCompare(String(b.item.label))).slice(0, limit).map(s => s.item)
}

/** Who a "last seen" pin is about, as a key: their Actor when there is one, else the typed name. */
export function seenKey (item) {
  if (kindOf(item) !== 'seen') return null
  if (item.spcActorId) return `a:${item.spcActorId}`
  const name = String(item.spcName ?? item.label ?? '').trim().toLowerCase()
  return name ? `n:${name}` : null
}

/** For each person, the id of their newest "last seen" pin; older sightings draw faded. */
export function newestSightings (items) {
  const best = new Map()
  for (const item of items) {
    const key = seenKey(item)
    if (!key) continue
    const at = Number(item.seenAt ?? item.createdAt) || 0
    const cur = best.get(key)
    if (!cur || at > cur.at) best.set(key, { id: item.id, at })
  }
  return new Set([...best.values()].map(v => v.id))
}

/** Metres for a Heat hotspot's glow: 1 is a block, 5 is a neighbourhood. */
export function heatRadius (heat) {
  return [0, 120, 200, 300, 420, 560][clampHeat(heat)]
}

/**
 * Where a new or changed pin is saved. Every player has a store of their own (they own it, so
 * nobody else can change or delete it); the GM store holds Storyteller pins and pins from players
 * who have no store yet. Returns the owner key: a user id, or 'gm'.
 */
export function storeKeyFor (item, writer) {
  if (item?.storeKey) return item.storeKey
  if (writer?.isGM) return 'gm'
  return writer?.userId ?? 'gm'
}

/** The 0.4 store held every player's pins in one journal anyone could write. Says where each belongs now. */
export function planMigration (items, userIds, actorOwner = () => null) {
  const moves = {}
  for (const item of Object.values(items ?? {})) {
    let owner = item.creatorUserId && userIds.includes(item.creatorUserId) ? item.creatorUserId : null
    if (!owner && item.creatorActorId) owner = actorOwner(item.creatorActorId)
    if (owner && userIds.includes(owner)) (moves[owner] ??= []).push(item.id)
  }
  return moves
}
