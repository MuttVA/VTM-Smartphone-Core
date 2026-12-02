/**
 * VtM Chronicle Suite — Phone: Notes, the pure rules (no Foundry calls), so they can be tested in Node.
 *
 *   plainText(html)            the words of a note, tags stripped, entities decoded
 *   titleOf(note) / snippetOf  first line as the title, the rest as the preview line
 *   sortNotes(notes)           pinned first, then newest-edited
 *   matches(note, query)       search over title + body (+ a handout's sender)
 *   groupNotes(notes, now)     Pinned / Today / Previous 7 Days / Previous 30 Days / Earlier
 *   shortWhen(ts, now)         "11:42 PM", "Yesterday", "Tuesday", "Nov 3"
 *   inFolder(note, folderId)   which notes a folder chip shows
 */

const BLOCK_TAGS = /<\/(p|div|h[1-6]|li|blockquote|pre|tr)>|<br\s*\/?>/gi
const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'" }

/** Text of a note, one line per block, with entities decoded. */
export function plainText (html = '') {
  return String(html ?? '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(BLOCK_TAGS, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(nbsp|amp|lt|gt|quot|#39|apos);/g, m => ENTITIES[m])
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

export function isBlank (html) {
  if (/<img\b/i.test(String(html ?? ''))) return false
  return !plainText(html)
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** A handout carries its own title; a note's title is its first line. */
export function titleOf (note, fallback = 'New Note') {
  if (note?.title) return clip(String(note.title), 80)
  const first = plainText(note?.text ?? note?.html).split('\n')[0]
  return first ? clip(first, 80) : fallback
}

export function snippetOf (note, fallback = 'No additional text') {
  const lines = plainText(note?.text ?? note?.html).split('\n')
  const rest = (note?.title ? lines : lines.slice(1)).join(' ')
  return rest ? clip(rest, 120) : fallback
}

const stamp = n => n?.updated ?? n?.sent ?? n?.created ?? 0

/** Pinned first, then the most recently edited. Does not change the input. */
export function sortNotes (notes = []) {
  return [...notes].sort((a, b) => (!!b.pinned - !!a.pinned) || (stamp(b) - stamp(a)))
}

/** Every word of the query must appear somewhere in the note (title, body, sender). */
export function matches (note, query = '') {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = `${note?.title ?? ''}\n${plainText(note?.text ?? note?.html)}\n${note?.from ?? ''}`.toLowerCase()
  return words.every(w => hay.includes(w))
}

/** Which notes a folder chip shows: 'all', 'pinned', 'none' (not in a folder) or a folder id. */
export function inFolder (note, folderId = 'all') {
  if (!folderId || folderId === 'all') return true
  if (folderId === 'pinned') return !!note.pinned
  if (folderId === 'none') return !note.folder
  return note.folder === folderId
}

const DAY = 24 * 60 * 60 * 1000
const startOfDay = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime() }

/** Sections like the phone's own Notes app. Pinned notes always come first, in their own section. */
export function groupNotes (notes = [], now = Date.now()) {
  const today = startOfDay(now)
  const order = ['pinned', 'today', 'week', 'month', 'earlier']
  const groups = new Map(order.map(key => [key, []]))
  for (const note of sortNotes(notes)) {
    const t = stamp(note)
    let key
    if (note.pinned) key = 'pinned'
    else if (t >= today) key = 'today'
    else if (t >= today - 7 * DAY) key = 'week'
    else if (t >= today - 30 * DAY) key = 'month'
    else key = 'earlier'
    groups.get(key).push(note)
  }
  return order.filter(key => groups.get(key).length).map(key => ({ key, notes: groups.get(key) }))
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A short "when" with no year in it (the chronicle runs in its own year). */
export function shortWhen (ts, now = Date.now()) {
  if (!ts) return ''
  const d = new Date(ts)
  const today = startOfDay(now)
  if (ts >= today) {
    const h = d.getHours()
    const m = String(d.getMinutes()).padStart(2, '0')
    return `${((h + 11) % 12) + 1}:${m} ${h < 12 ? 'AM' : 'PM'}`
  }
  if (ts >= today - DAY) return 'Yesterday'
  if (ts >= today - 6 * DAY) return WEEKDAYS[d.getDay()]
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`
}

/** How many words, for the editor's footer. */
export function wordCount (html) {
  const text = plainText(html)
  return text ? text.split(/\s+/).length : 0
}

/** Drop notes that were opened and left empty (except the one being edited). */
export function withoutBlank (notes = [], keepId = null) {
  return notes.filter(n => n.id === keepId || !isBlank(n.text))
}
