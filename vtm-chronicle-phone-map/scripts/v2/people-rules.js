/**
 * Nocturne Maps 2.0: who can be on the map, and how they gather. Pure, so Node can test it.
 *
 * A person is keyed by a "who" key: a player's user id, or `a:<actorId>` for an SPC the Storyteller
 * placed. SPCs live in the world setting `vtm-chronicle-phone-map.spcs`:
 *   { [actorId]: { lat, lng, label, at, via, hidden, trip, token } }
 * Groups ("riding together") live in the world setting `vtm-chronicle-phone-map.groups`:
 *   [{ id, name, members: [key...] }]  (a key is in one group at most; a group has 2+ members)
 */

const R = 6371000
const rad = (d) => d * Math.PI / 180

export const SPC_PREFIX = 'a:'
export const spcKey = (actorId) => `${SPC_PREFIX}${actorId}`
export const isSpcKey = (key) => typeof key === 'string' && key.startsWith(SPC_PREFIX)
export const actorIdOf = (key) => isSpcKey(key) ? key.slice(SPC_PREFIX.length) : null

export function meters (a, b) {
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** An SPC record as stored, made safe. Null when it has no usable spot. */
export function spcOf (raw) {
  if (!raw || typeof raw !== 'object' || !Number.isFinite(raw.lat) || !Number.isFinite(raw.lng)) return null
  return {
    lat: raw.lat,
    lng: raw.lng,
    label: typeof raw.label === 'string' ? raw.label.slice(0, 80) : '',
    at: Number.isFinite(raw.at) ? raw.at : 0,
    via: typeof raw.via === 'string' ? raw.via : 'gm',
    hidden: raw.hidden !== false,
    trip: raw.trip && typeof raw.trip === 'object' ? raw.trip : null,
    token: raw.token && typeof raw.token === 'object' ? raw.token : null
  }
}

/** Groups as stored, cleaned: known members only, each in one group, no group of one. */
export function cleanGroups (raw, known = null) {
  const seen = new Set()
  const out = []
  for (const g of Array.isArray(raw) ? raw : []) {
    if (!g || typeof g.id !== 'string') continue
    const members = (Array.isArray(g.members) ? g.members : [])
      .filter(k => typeof k === 'string' && !seen.has(k) && (!known || known.has(k)))
    if (members.length < 2) continue
    for (const k of members) seen.add(k)
    out.push({ id: g.id, name: typeof g.name === 'string' ? g.name.slice(0, 40) : '', members })
  }
  return out
}

export function groupOf (groups, key) {
  return (groups ?? []).find(g => g.members.includes(key)) ?? null
}

/** Everyone who moves with `key`: its group's members, or just itself. */
export function partyOf (groups, key) {
  return groupOf(groups, key)?.members ?? [key]
}

/** A new group from these members; they leave any group they were in. */
export function withGroup (groups, id, members, name = '') {
  const set = [...new Set(members)]
  const rest = (groups ?? []).map(g => ({ ...g, members: g.members.filter(k => !set.includes(k)) }))
  return cleanGroups([...rest, { id, name, members: set }])
}

export function withoutGroup (groups, id) {
  return cleanGroups((groups ?? []).filter(g => g.id !== id))
}

/** One person out of their group (the group ends if one is left). */
export function withoutMember (groups, key) {
  return cleanGroups((groups ?? []).map(g => ({ ...g, members: g.members.filter(k => k !== key) })))
}

/** "Dez, Lou and Sam", "Dez and 3 others" */
export function namesText (names, max = 3) {
  const n = names.filter(Boolean)
  if (n.length <= 1) return n[0] ?? ''
  if (n.length <= max) return `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`
  return `${n[0]} and ${n.length - 1} others`
}

/**
 * People standing together become one stack. Travellers stack only with people on the same trip
 * (a group on the road shares one trip id), so a stack never tears apart mid-route.
 * people: [{ userId, lat, lng, onRoad, trip }]  ->  [{ key, members, lat, lng }]
 */
export function stacksOf (people, { within = 30 } = {}) {
  const stacks = []
  for (const p of people ?? []) {
    if (!Number.isFinite(p?.lat) || !Number.isFinite(p?.lng)) continue
    const tripId = p.onRoad ? (p.trip?.id ?? `solo-${p.userId}`) : null
    const s = stacks.find(s => s.tripId === tripId && (tripId ? true : meters(s, p) <= within))
    if (s) s.members.push(p)
    else stacks.push({ tripId, lat: p.lat, lng: p.lng, members: [p] })
  }
  return stacks.map(s => ({
    key: s.members.length > 1 ? `stack:${s.members.map(m => m.userId).sort().join('+')}` : s.members[0].userId,
    members: s.members,
    lat: s.lat,
    lng: s.lng,
    onRoad: !!s.tripId
  }))
}

/** Quick places (a Storyteller's starred spots), cleaned. */
export function quickOf (raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter(q => q && typeof q.id === 'string' && Number.isFinite(q.lat) && Number.isFinite(q.lng))
    .map(q => ({ id: q.id, name: String(q.name ?? '').slice(0, 60) || 'Somewhere', address: String(q.address ?? '').slice(0, 120), lat: q.lat, lng: q.lng }))
    .slice(0, 40)
}

/** Same spot as a starred one (within 25 m)? */
export function quickMatch (list, place) {
  return (list ?? []).find(q => meters(q, place) <= 25) ?? null
}
