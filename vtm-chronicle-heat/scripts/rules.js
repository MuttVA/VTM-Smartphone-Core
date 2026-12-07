/**
 * VtM Chronicle Suite — Heat: the pure rules. No Foundry calls here, so tests can import it.
 *
 * Heat is one character's wanted level for the night, 0 to 5 fangs. It is not the city's
 * Masquerade Heat (Nightfeed) or a coterie's domain Heat: it is how hard the night is looking for
 * this one Kindred right now. It rises when they are seen, and it drains while they lay low.
 *
 * State, kept by the lead GM in the world setting `state`:
 *   { actors: { [actorId]: { level, at, raisedAt, layLow: null | { since, lastDrop }, log: [...], cityAt } } }
 *   log entries: { at, delta, level, why, source }
 */

export const HEAT_MAX = 5
export const LOG_MAX = 12

/** Tier keys, by level. The words live in lang/en.json under Tier.<key>. */
export const TIERS = ['Clean', 'Talk', 'Noticed', 'Hounded', 'Hunted', 'Burned']

export const clampHeat = (n) => Math.max(0, Math.min(HEAT_MAX, Math.round(Number(n) || 0)))

export const tierKey = (level) => TIERS[clampHeat(level)]

/** What raises Heat on its own, by Chronicle Wire event type. `n` is the default rise; data.heat wins when given. */
export const SOURCES = {
  'links.seen': { setting: 'fromSeen', n: 2 },
  'links.spree': { setting: 'fromSpree', n: 1 },
  'feed.exposure': { setting: 'fromExposure', n: 1 },
  'feed.breach': { setting: 'fromExposure', n: 1 },
  'job.failed': { setting: 'fromJobs', n: 1 }
}

/** The characters a wire event is about: data.actorIds (a crew), else the event's actorId. */
export function actorsOf (event) {
  const crew = Array.isArray(event?.data?.actorIds) ? event.data.actorIds.filter(Boolean) : []
  if (crew.length) return [...new Set(crew)]
  return event?.actorId ? [event.actorId] : []
}

/** How much a wire event raises Heat by, or 0. */
export function riseFor (event) {
  const src = SOURCES[event?.type]
  if (!src) return 0
  if (event.data && event.data.heat !== undefined && event.data.heat !== null) return clampHeat(event.data.heat)
  return src.n
}

export function emptyEntry () {
  return { level: 0, at: 0, raisedAt: 0, layLow: null, log: [], cityAt: 0 }
}

export function entryOf (state, actorId) {
  const e = state?.actors?.[actorId]
  return e ? { ...emptyEntry(), ...e, level: clampHeat(e.level) } : emptyEntry()
}

/**
 * Change one character's Heat. Returns { state, entry, was, level } with a new state object
 * (the old one is not touched). Raising Heat while laying low ends laying low: they were spotted.
 */
export function applyChange (state, actorId, delta, { why = '', source = '', now = Date.now(), set = null } = {}) {
  const prev = entryOf(state, actorId)
  const was = prev.level
  const level = set === null ? clampHeat(was + delta) : clampHeat(set)
  const entry = { ...prev, level }
  if (level !== was) {
    entry.at = now
    if (level > was) {
      entry.raisedAt = now
      entry.layLow = null
    }
    entry.log = [{ at: now, delta: level - was, level, why: String(why ?? '').slice(0, 140), source: String(source ?? '') }, ...prev.log].slice(0, LOG_MAX)
  }
  if (level === 0) entry.layLow = null
  const actors = { ...(state?.actors ?? {}), [actorId]: entry }
  return { state: { ...(state ?? {}), actors }, entry, was, level }
}

export function startLayLow (state, actorId, now = Date.now()) {
  const prev = entryOf(state, actorId)
  if (prev.level <= 0) return state
  const entry = { ...prev, layLow: { since: now, lastDrop: now } }
  return { ...(state ?? {}), actors: { ...(state?.actors ?? {}), [actorId]: entry } }
}

export function stopLayLow (state, actorId) {
  const prev = entryOf(state, actorId)
  if (!prev.layLow) return state
  return { ...(state ?? {}), actors: { ...(state?.actors ?? {}), [actorId]: { ...prev, layLow: null } } }
}

/** When the next fang drains for someone laying low (ms epoch), or null. */
export function nextDropAt (entry, minutes) {
  if (!entry?.layLow || entry.level <= 0 || !(minutes > 0)) return null
  return (entry.layLow.lastDrop ?? entry.layLow.since) + minutes * 60000
}

/**
 * The lead GM's tick: everyone laying low long enough loses one fang (only one per tick, so a GM
 * coming back after an hour sees it drain a step at a time rather than all at once).
 * Returns { state, dropped: [{ actorId, was, level }] }.
 */
export function tickLayLow (state, minutes, now = Date.now(), why = '') {
  let next = state
  const dropped = []
  for (const [actorId, raw] of Object.entries(state?.actors ?? {})) {
    const entry = entryOf(state, actorId)
    const due = nextDropAt(entry, minutes)
    if (due === null || now < due) continue
    const r = applyChange(next, actorId, -1, { why, source: 'layLow', now })
    next = r.state
    if (r.level > 0) next.actors[actorId] = { ...r.entry, layLow: { ...raw.layLow, lastDrop: now } }
    dropped.push({ actorId, was: r.was, level: r.level })
  }
  return { state: next, dropped }
}

/** Dawn: everyone with Heat cools by `n`. Returns { state, cooled: [{ actorId, was, level }] }. */
export function coolAll (state, n, now = Date.now(), why = '') {
  let next = state
  const cooled = []
  if (!(n > 0)) return { state, cooled }
  for (const actorId of Object.keys(state?.actors ?? {})) {
    if (entryOf(state, actorId).level <= 0) continue
    const r = applyChange(next, actorId, -n, { why, source: 'dawn', now })
    next = r.state
    cooled.push({ actorId, was: r.was, level: r.level })
  }
  return { state: next, cooled }
}

/** The City link: someone reaching 4+ heats the city, at most once a night (12 hours) per character. */
export const CITY_GAP = 12 * 3600000
export function shouldHeatCity (entry, was, level, now = Date.now()) {
  return level >= 4 && was < 4 && !(now - (Number(entry?.cityAt) || 0) < CITY_GAP)
}

/** "12m" / "1h 5m" / "now", for the lay-low countdown. */
export function shortWait (ms) {
  const m = Math.ceil(Math.max(0, ms) / 60000)
  if (m <= 0) return 'now'
  if (m < 60) return `${m}m`
  return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`
}
