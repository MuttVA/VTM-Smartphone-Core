/**
 * VtM Chronicle Suite — Phone: Calls 0.9 — phone numbers (pure helpers, no Foundry).
 *
 * Every character gets a Las Vegas number (702 or 725, the valley's two area
 * codes) on the 555 exchange, which the phone companies keep for fiction.
 * Numbers live in the Calls store journal under `numbers` as ten bare digits.
 */

export const AREA_CODES = ['702', '725']

export const digitsOf = (value) => String(value ?? '').replace(/\D/g, '')

/** "7025550142" → "(702) 555-0142"; seven digits → "555-0142"; anything else as typed. */
export function formatNumber (value) {
  const d = digitsOf(value)
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
  if (d.length === 11 && d[0] === '1') return formatNumber(d.slice(1))
  if (d.length === 7) return `${d.slice(0, 3)}-${d.slice(3)}`
  return String(value ?? '')
}

/** Ten digits a number can be stored as: drops a leading 1, adds 702 to a seven-digit number. Null if it can't be one. */
export function normalizeNumber (value) {
  let d = digitsOf(value)
  if (d.length === 11 && d[0] === '1') d = d.slice(1)
  if (d.length === 7) d = `702${d}`
  return d.length === 10 ? d : null
}

/** A fresh 702/725-555-xxxx number that isn't in `taken` (an iterable of digit strings). */
export function newNumber (taken = [], random = Math.random) {
  const used = new Set([...taken].map(digitsOf))
  for (let i = 0; i < 2000; i++) {
    const area = AREA_CODES[Math.floor(random() * AREA_CODES.length)]
    const line = String(Math.floor(random() * 10000)).padStart(4, '0')
    const number = `${area}555${line}`
    if (!used.has(number)) return number
  }
  return `702555${String(Date.now()).slice(-4)}`
}

/**
 * Who has the number someone typed. `numbers` is { id: digits }. A full ten
 * digits must match exactly; seven digits match the last seven of a 702 number
 * first (a local call), then of any number. Returns the id or null.
 */
export function findByNumber (numbers, typed) {
  let d = digitsOf(typed)
  if (d.length === 11 && d[0] === '1') d = d.slice(1)
  if (d.length < 7) return null
  const entries = Object.entries(numbers ?? {}).filter(([, n]) => n)
  if (d.length >= 10) return entries.find(([, n]) => digitsOf(n) === d)?.[0] ?? null
  const local = entries.find(([, n]) => digitsOf(n) === `702${d}`)
  if (local) return local[0]
  return entries.find(([, n]) => digitsOf(n).endsWith(d))?.[0] ?? null
}

/** Ids from `ids` that have no number yet, given each one with a fresh number. Returns { id: digits } for just the new ones. */
export function assignMissing (numbers, ids, random = Math.random) {
  const taken = Object.values(numbers ?? {})
  const added = {}
  for (const id of ids) {
    if (!id || numbers?.[id] || added[id]) continue
    const n = newNumber([...taken, ...Object.values(added)], random)
    added[id] = n
  }
  return added
}

/** Is `line` (a `lines` entry) tapped right now? */
export const isTapped = (line) => !!line?.tapped

/** The tapped lines among `actorIds`, from `lines` ({ actorId: { tapped, by } }). */
export function tappedAmong (lines, actorIds) {
  return [...new Set(actorIds.filter(Boolean))].filter(id => isTapped(lines?.[id]))
}

/** "2:05" for a duration in ms. */
export function shortDuration (ms) {
  const s = Math.max(0, Math.round((ms ?? 0) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
