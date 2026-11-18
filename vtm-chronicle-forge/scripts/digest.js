/**
 * VtM Chronicle Suite — Forge: the story so far (pure logic)
 *
 * The Chronicle History keeps every session recap as its own page. A long
 * history can't be sent whole, so the AI writes a digest of it in stages
 * (ported from the DnD Slate Memory 1.4.1/1.5.0, which learned this the hard
 * way): short notes on each recap; the story told in stretches of a few
 * sessions, each from its own notes; and "Where things stand now" from all of
 * them. Every request is sent "Where things stand now" whole, then the most
 * recent stretches that fit. No Foundry calls here, so it is checked in Node.
 */

export const STAND_HEADING = 'Where things stand now'

/** A short, stable fingerprint of a text (to know when a recap's notes are out of date). */
export function fingerprint (text) {
  let h = 2166136261
  const s = String(text ?? '')
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return `${s.length}:${(h >>> 0).toString(36)}`
}

/**
 * Group recaps (in order, each with `notes`) into stretches of a few sessions, so no one
 * request carries more than `maxChars` of notes. [{ recaps, label }], label like "Session 3 to Session 5".
 */
export function stretches (recaps, { maxChars = 9000, maxSessions = 4 } = {}) {
  const groups = []
  let cur = []
  let size = 0
  for (const r of recaps) {
    const n = String(r.notes ?? '').length + r.title.length
    if (cur.length && (size + n > maxChars || cur.length >= maxSessions)) { groups.push(cur); cur = []; size = 0 }
    cur.push(r)
    size += n
  }
  if (cur.length) groups.push(cur)
  return groups.map(g => ({ recaps: g, label: g.length === 1 ? g[0].title : `${g[0].title} to ${g.at(-1).title}` }))
}

/** Words for each stretch, so the whole digest lands near `total` words (never under 120 a stretch). */
export const stretchWords = (count, total = 1600) => Math.max(120, Math.round((total * 0.65) / Math.max(1, count)))

const SYSTEM = 'You keep the chronicle of a Vampire: The Masquerade 5th Edition game for its Storyteller. You write only what the material says happened: never invent events, motives or outcomes, never resolve a thread the material leaves open. Use the names exactly as written. Plain prose or plain lists, no markdown headers, no preamble.'

/** The request for one recap's notes. */
export function notesMessages (recap) {
  return [
    { role: 'system', content: SYSTEM },
    {
      role: 'user',
      content: `Write compact working notes on this session recap, at most 250 words, as short lines:
- what happened, in order (the turning points only);
- decisions the characters made and what they cost;
- people: who appeared, and what changed for them or between them and the coterie;
- places, items, boons and debts gained or lost;
- threads left open.

SESSION: ${recap.title}
${String(recap.text).slice(0, 24000)}`
    }
  ]
}

/** The request for one stretch of the story, written from its notes. */
export function stretchMessages (stretch, words, before = '') {
  return [
    { role: 'system', content: SYSTEM },
    {
      role: 'user',
      content: `${before ? `THE STORY JUST BEFORE THIS STRETCH (for continuity only; don't retell it)\n${before.slice(-1500)}\n\n` : ''}Tell the story of ${stretch.label}, in about ${words} words of plain prose, past tense, in order, from these notes. Keep every name, debt, boon and open thread the notes give.

${stretch.recaps.map(r => `NOTES: ${r.title}\n${r.notes}`).join('\n\n')}`
    }
  ]
}

/** The request for "Where things stand now", from the stretches and the latest notes. */
export function standMessages (stretchTexts, latestNotes) {
  return [
    { role: 'system', content: SYSTEM },
    {
      role: 'user',
      content: `From the chronicle below, write "${STAND_HEADING}": at most 450 words, as short labelled lists:
- The coterie: who they are now, where they stand, what they hold;
- People who matter: each named person still in play, one line on where they stand with the coterie;
- Debts and boons: who owes whom;
- Open threads: every thread still unresolved, one line each;
- Dangers: what is closing in.
Only what the chronicle says; the latest sessions win where they differ.

THE STORY SO FAR
${stretchTexts.join('\n\n')}

THE LATEST SESSIONS, IN NOTES
${latestNotes}`
    }
  ]
}

/** The digest as stored: "## Where things stand now" first, then each stretch under its heading. */
export function assembleDigest (stand, parts) {
  return [`## ${STAND_HEADING}\n${stand.trim()}`, ...parts.map(p => `## ${p.label}\n${p.text.trim()}`)].join('\n\n')
}

/** Split a stored digest into its headed parts: [{ heading, text }]. Text before any heading is one part with no heading. */
export function digestParts (digest) {
  const parts = []
  for (const chunk of String(digest ?? '').split(/^## /m)) {
    if (!chunk.trim()) continue
    const nl = chunk.indexOf('\n')
    const first = nl < 0 ? chunk : chunk.slice(0, nl)
    const looksHeaded = parts.length || String(digest).trimStart().startsWith('## ')
    parts.push(looksHeaded ? { heading: first.trim(), text: (nl < 0 ? '' : chunk.slice(nl + 1)).trim() } : { heading: '', text: chunk.trim() })
  }
  return parts
}

/**
 * The digest fitted to a budget: "Where things stand now" always, then the most recent stretches
 * that fit (in order), with a line naming the ones left out. A digest written by hand, with no
 * headings, is cut to the budget from the start (its own order is the GM's).
 */
export function fitDigest (digest, maxChars = 8000) {
  const parts = digestParts(digest)
  if (!parts.length) return ''
  if (parts.length === 1 && !parts[0].heading) return parts[0].text.length > maxChars ? `${parts[0].text.slice(0, maxChars)}…` : parts[0].text
  const block = p => (p.heading ? `## ${p.heading}\n${p.text}` : p.text)
  const stand = parts.filter(p => p.heading.toLowerCase() === STAND_HEADING.toLowerCase())
  const rest = parts.filter(p => !stand.includes(p))
  let used = stand.reduce((n, p) => n + block(p).length + 2, 0)
  const kept = []
  const left = []
  for (let i = rest.length - 1; i >= 0; i--) {
    const t = block(rest[i])
    if (used + t.length + 2 <= maxChars) { kept.unshift(rest[i]); used += t.length + 2 } else left.unshift(rest[i].heading || 'an earlier part')
  }
  const out = [...stand, ...kept].map(block)
  if (left.length) out.splice(stand.length, 0, `(Earlier in the chronicle, not sent for room: ${left.join('; ')}. The passages of past sessions below may cover them.)`)
  return out.join('\n\n')
}
