/**
 * VtM Chronicle Suite — Phone: Contacts, the pure parts (0.14.0).
 *
 * No Foundry globals in here, so tests/contacts-test.mjs can run it in Node:
 * sorting and A-Z sections, search, the people-centric Recent list built from
 * the Calls and Messages stores, coterie groups, and relative times.
 */

export const TERMINAL_CALL_STATUSES = ['ended', 'declined', 'cancelled', 'missed']

/** Case- and accent-insensitive text for search and sorting. */
export function fold (text) {
  return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

export function byName (a, b) {
  return fold(a.name).localeCompare(fold(b.name))
}

/** The letter a contact files under: A-Z, else '#'. */
export function letterOf (name) {
  const first = fold(name).charAt(0).toUpperCase()
  return /[A-Z]/.test(first) ? first : '#'
}

/** [{ letter, items }] in A-Z order, '#' last. Items keep their incoming order inside a letter. */
export function sectionByLetter (items) {
  const map = new Map()
  for (const item of items) {
    const letter = letterOf(item.name)
    if (!map.has(letter)) map.set(letter, [])
    map.get(letter).push(item)
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a === '#') - (b === '#') || a.localeCompare(b))
    .map(([letter, list]) => ({ letter, items: list }))
}

/** Does a contact match the search box? Every word must hit the nickname, a title, a group name or the notes. */
export function matchesSearch (contact, query, { groups = [] } = {}) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = fold([contact.name, ...(contact.titles ?? []), ...groups, contact.notes ?? ''].filter(Boolean).join(' '))
  return words.every(w => hay.includes(w))
}

/** Phone 0.29 burner numbers are dialled as digits, so match on digits too. */
export function digitsOf (text) {
  return String(text ?? '').replace(/\D/g, '')
}

/**
 * Who this actor has been in touch with and how, newest first: one row per
 * person, not one per event (the Calls app already lists every call).
 *
 * @param {object} p
 * @param {string} p.myActorId
 * @param {object[]} p.calls - Calls store `calls` values.
 * @param {object[]} p.conversations - Messages store `conversations` values.
 * @param {number} [p.limit]
 * @returns {{ actorId, at, kind: 'call'|'text', outgoing, missed, status, preview, unread, initiated }[]}
 *   `initiated` is true when this actor ever called or texted them first-hand
 *   (an outgoing call or a sent text), which is what lets a non-contact show
 *   by name instead of as an unknown number.
 */
export function buildRecents ({ myActorId, calls = [], conversations = [], limit = 40 }) {
  if (!myActorId) return []
  const people = new Map()
  const touch = (actorId) => {
    if (!people.has(actorId)) people.set(actorId, { actorId, at: 0, kind: null, outgoing: false, missed: false, status: null, preview: '', unread: 0, initiated: false })
    return people.get(actorId)
  }

  for (const c of calls) {
    if (!c || !TERMINAL_CALL_STATUSES.includes(c.status)) continue
    const outgoing = c.callerActorId === myActorId
    if (!outgoing && c.calleeActorId !== myActorId) continue
    const other = outgoing ? c.calleeActorId : c.callerActorId
    if (!other || other === myActorId) continue
    const at = c.endedAt ?? c.startedAt ?? 0
    const row = touch(other)
    if (outgoing) row.initiated = true
    if (at >= row.at) {
      Object.assign(row, {
        at,
        kind: 'call',
        outgoing,
        missed: !outgoing && (c.status === 'missed' || c.status === 'cancelled'),
        status: c.status,
        preview: ''
      })
    }
  }

  for (const conv of conversations) {
    const parts = conv?.participants ?? []
    if (!parts.includes(myActorId)) continue
    const other = parts.find(p => p !== myActorId)
    if (!other) continue
    const messages = (conv.messages ?? []).filter(m => m && !m.deleted && m.kind !== 'system' && m.kind !== 'typing')
    if (!messages.length) continue
    const row = touch(other)
    if (messages.some(m => m.senderActorId === myActorId)) row.initiated = true
    const lastRead = conv.readUpTo?.[myActorId] ?? 0
    row.unread = messages.filter(m => m.timestamp > lastRead && m.senderActorId !== myActorId).length
    const last = messages[messages.length - 1]
    if ((last.timestamp ?? 0) >= row.at) {
      Object.assign(row, {
        at: last.timestamp ?? 0,
        kind: 'text',
        outgoing: last.senderActorId === myActorId,
        missed: false,
        status: null,
        preview: previewOf(last)
      })
    }
  }

  return [...people.values()].filter(r => r.kind).sort((a, b) => b.at - a.at).slice(0, limit)
}

/** One line for a text bubble: its words, or what kind of attachment it was. */
export function previewOf (message) {
  const text = String(message?.text ?? '').replace(/\s+/g, ' ').trim()
  if (text) return text.length > 48 ? `${text.slice(0, 47)}…` : text
  if (message?.videoUrl) return 'Video'
  if (message?.imageUrl) return 'Photo'
  if (message?.kind === 'voice' || message?.kind === 'audio') return 'Voice message'
  return 'Message'
}

/** "Missed call", "Outgoing call", "No answer"… for a Recent row whose latest touch was a call. */
export function callLabel (row) {
  if (row.missed) return 'Missed call'
  if (row.status === 'declined') return row.outgoing ? 'Declined' : 'You declined'
  if (row.outgoing && (row.status === 'missed' || row.status === 'cancelled')) return 'No answer'
  return row.outgoing ? 'Outgoing call' : 'Incoming call'
}

/** "now", "4m", "3h", "Yesterday", "Mon", "Nov 28". `now` is injectable for tests. */
export function relativeTime (timestamp, now = Date.now()) {
  if (!timestamp) return ''
  const diff = now - timestamp
  if (diff < 60 * 1000) return 'now'
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)}m`
  const date = new Date(timestamp)
  const today = new Date(now)
  if (date.toDateString() === today.toDateString()) return `${Math.floor(diff / 3600000)}h`
  const yesterday = new Date(now - 24 * 60 * 60 * 1000)
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
  if (diff < 6 * 24 * 60 * 60 * 1000) return date.toLocaleDateString('en-US', { weekday: 'short' })
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

const GROUP_TYPE_LABELS = {
  coterie: 'Coterie',
  cell: 'Cell',
  pack: 'Pack',
  chantry: 'Chantry',
  circle: 'Circle',
  household: 'Household',
  faction: 'Faction',
  organization: 'Organization'
}

export function groupTypeLabel (type) {
  if (!type) return 'Group'
  return GROUP_TYPE_LABELS[type] ?? (type.charAt(0).toUpperCase() + type.slice(1))
}

/**
 * The groups a viewer may see in Contacts, from plain data so it can be tested:
 * a group shows when the viewer can see the group itself, or their own
 * character is in it. Members are matched by actor id (from the uuid).
 *
 * @param {{ id, name, img, type, memberIds: string[], canSee: boolean }[]} groups
 * @param {string|null} myActorId
 */
export function visibleGroups (groups, myActorId) {
  return groups
    .filter(g => g.canSee || (myActorId && g.memberIds.includes(myActorId)))
    .map(g => ({ ...g, mine: !!myActorId && g.memberIds.includes(myActorId) }))
    .sort((a, b) => (b.mine - a.mine) || fold(a.name).localeCompare(fold(b.name)))
}

/** "Actor.abc123" or "Compendium...Actor.abc123" -> "abc123". */
export function actorIdFromUuid (uuid) {
  const m = /Actor\.([^.]+)$/.exec(String(uuid ?? ''))
  return m ? m[1] : null
}
