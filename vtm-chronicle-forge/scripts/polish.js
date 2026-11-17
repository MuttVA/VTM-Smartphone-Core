/**
 * VtM Chronicle Suite — Forge: creation polish (pure logic)
 *
 * Small things that make making things better, none of which touch Foundry:
 *  - revisions that ask the AI only for what changes, merged into what it wrote;
 *  - how much an SPC is written out (quick, standard, detailed);
 *  - "Deepen" for lore, a second pass that adds to a piece instead of rewriting it;
 *  - calibrating a new Discipline power against real powers of the same level;
 *  - warnings when a new name is the same as, or one slip away from, a name the world already has;
 *  - the people the chronicle mentions who have no actor yet.
 */

import { mergePatch, patchIsEmpty, patchedFields } from './patch.js'

// ------------------------------------------------------------ revisions

const PATCH_RULES = 'Reply with ONLY a JSON object holding the fields that change, with the same key names and nesting as before; leave out everything that stays the same. Objects merge key by key, so inside an object give only the keys that change. For any list give the COMPLETE new list. Use null to remove a key. Do not re-send unchanged text. If nothing needs to change, reply {}.'

/** The user turn for a revision that comes back as a patch. */
export const buildPatchRevision = (instruction, what = 'the result above') => `Revise ${what} as follows: ${String(instruction ?? '').trim()}\nKeep everything else unless the change requires it, and keep the numbers consistent. ${PATCH_RULES}`

/** The last JSON the AI wrote in a conversation (the base a patch merges into), or null. */
export function lastJson (history, extractJson) {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role !== 'assistant') continue
    try { return extractJson(history[i].content) } catch { return null }
  }
  return null
}

/** A patch reply merged into the base: { merged, fields }. Throws when the AI said nothing changes. */
export function applyPatch (base, patch) {
  if (patchIsEmpty(patch)) throw new Error('The AI said nothing needed to change. Try saying the change another way.')
  return { merged: mergePatch(base, patch), fields: patchedFields(patch) }
}

/**
 * The conversation after a patch: the system prompt and the first request (with its context), then
 * the merged JSON as if the AI had written it whole. The next revision starts from exactly what is
 * on screen, and the conversation does not grow with every change.
 */
export function compactHistory (history, merged) {
  const head = history.filter(m => m.role === 'system').slice(0, 1)
  const firstUser = history.find(m => m.role === 'user')
  return [...head, ...(firstUser ? [firstUser] : []), { role: 'assistant', content: JSON.stringify(merged) }]
}

/** "Changed: name, sheet." for the status line. */
export const changedLine = fields => (fields.length ? `Changed: ${fields.slice(0, 8).join(', ')}${fields.length > 8 ? ` and ${fields.length - 8} more` : ''}.` : '')

// ---------------------------------------------------------------- depth

export const DEPTHS = { quick: 'Quick sketch', standard: 'Standard', detailed: 'Detailed' }
const DEPTH_LINES = {
  quick: 'Depth: a quick sketch. Keep every text field to a sentence or two, give only the traits and powers the character really needs at the table, and at most one hook. The Storyteller needs them in play in a minute.',
  standard: '',
  detailed: 'Depth: detailed. Give a full backstory with a turning point, how they speak and carry themselves, what they want and fear, two or three ties to named people or groups of the chronicle, a secret, and three hooks. Fill every trait the character would really have.'
}
/** The line a depth adds to an SPC request ('' for standard). */
export const depthLine = depth => DEPTH_LINES[depth] ?? ''

// --------------------------------------------------------------- deepen

const DEEPEN = {
  location: 'Deepen this location. Add: its distinct areas or rooms (as more "features", each with what happens there), two or three more named "people" who are there and why, a "rumors" list of what is said about the place (some of it wrong), and more "security" weaknesses; sharpen "secrets" with one more the players could uncover. Keep everything already written.',
  organization: 'Deepen this organization. Add more named "members" with their role and what they want, its "fractures" (the quarrels inside it), its "currentMoves" (what it is doing this month), more "resources", and one more secret in "secrets". Keep everything already written.',
  relationships: 'Deepen this web. Add more "ties" between the people already in it (at least one of them "secret"), more "tensions", and one more hook. Do not add more than two new people. Keep everything already written.'
}
/** The user turn for a Deepen pass (a patch: lists come back whole, with the old entries kept). */
export const buildDeepen = kind => `${DEEPEN[kind] ?? DEEPEN.location}\nFor every list you add to, give the COMPLETE new list: the old entries unchanged, then the new ones. ${PATCH_RULES}`

// ---------------------------------------------------------- calibration

const tok = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * Real powers of the same Discipline and level from the rules library (passages from loadRules:
 * { title, name, text, key }), one passage per power, for calibrating a new one. A passage counts when
 * its path names the Discipline and "Level N" (the Chronicle Library's folders), or, failing that,
 * when its text says it is a level-N power of that Discipline.
 */
export function calibrationPicks (items, { discipline, level, max = 3, maxChars = 900, skip = new Set() } = {}) {
  const d = tok(discipline)
  const n = Number(level)
  if (!d || !n) return []
  const lvl = new RegExp(`\\blevel ${n}\\b`)
  const byPath = items.filter(i => tok(i.title).includes(d) && lvl.test(tok(i.title)))
  const pool = byPath.length ? byPath : items.filter(i => tok(i.title).includes(d) && lvl.test(tok(i.text).slice(0, 300)))
  const seen = new Set()
  const out = []
  for (const i of pool) {
    if (skip.has(i.key) || seen.has(i.name)) continue
    seen.add(i.name)
    out.push({ title: i.title, name: i.name, key: i.key, text: i.text.length > maxChars ? `${i.text.slice(0, maxChars - 1)}…` : i.text })
    if (out.length >= max) break
  }
  return out
}

/** The block a calibration adds to a power request ('' when there is nothing to compare with). */
export function calibrationBlock (picks, { discipline, level } = {}) {
  if (!picks.length) return ''
  return `POWERS OF THE SAME LEVEL (real ${discipline} level ${level} powers from the Storyteller's rules library, for calibration only: match their reach, cost, pool and duration so the new power is neither stronger nor weaker than these. Never copy their wording or reuse their names)\n${picks.map(p => `### ${p.name}\n${p.text}`).join('\n\n')}`
}

// ---------------------------------------------------------------- names

const KIND_LABEL = { actor: 'actor', organization: 'organization in the Register', lore: 'lore journal', coterie: 'coterie' }

/** A name as compared: lower case, no accents or punctuation, no leading "the", no copy number. */
export const nameKey = s => tok(String(s ?? '').replace(/\s+\d+$/, '')).replace(/^the /, '')

function distance (a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  }
  return dp[a.length][b.length]
}

/**
 * Warnings when `name` is already taken, or nearly, by something in the world. `registry`:
 * [{ name, kind: actor|organization|lore|coterie, id }]. `self`: ids to ignore (the thing being edited).
 * Close means one letter off, or two for a name of ten letters or more.
 */
export function nameClashes (name, registry, { self = [], max = 4 } = {}) {
  const n = nameKey(name)
  if (!n) return []
  const mine = new Set(self)
  const out = []
  const seen = new Set()
  for (const r of registry) {
    if (!r?.name || mine.has(r.id)) continue
    const e = nameKey(r.name)
    const why = `${r.kind}:${e}`
    if (!e || seen.has(why)) continue
    seen.add(why)
    const label = KIND_LABEL[r.kind] ?? r.kind
    if (e === n) out.push(`"${name}" is already the name of the ${label} "${r.name}".`)
    else if (n.length >= 4 && distance(e, n) <= (n.length >= 10 ? 2 : 1)) out.push(`"${name}" is very close to the ${label} "${r.name}".`)
    if (out.length >= max) break
  }
  return out
}

// -------------------------------------------------------- people to make

const NOT_A_NAME = new Set(['a', 'an', 'the', 'some', 'two', 'three', 'four', 'several', 'various', 'assorted', 'unnamed', 'many', 'few', 'local', 'other', 'others', 'any', 'every', 'his', 'her', 'their', 'its'])

/** "Rosa Delacroix (owner)" -> { name, role }. */
export function splitLabel (label) {
  const m = String(label ?? '').trim().match(/^(.*?)(?:\s*\(([^()]*)\))?$/)
  return { name: (m?.[1] ?? '').trim(), role: (m?.[2] ?? '').trim() }
}

/** True for something that reads like a person's name, not a role or a crowd ("the bouncers", "Two ghouls"). */
export function looksLikeName (name) {
  const s = String(name ?? '').trim()
  if (!s || s.length > 60 || /^\d/.test(s)) return false
  const words = s.split(/\s+/)
  if (words.length > 5 || NOT_A_NAME.has(words[0].toLowerCase())) return false
  return /^\p{Lu}/u.test(s)
}

/**
 * The people mentioned in the chronicle who have no actor yet, most mentioned first. `mentions`:
 * [{ name, role, note, from }]. `have`: the names of the actors in the world. `dismissed`: name keys
 * the Storyteller set aside. A one-word name ("Rosa") counts as had when an actor's first or last
 * name is that word. Returns [{ key, name, role, note, from: [sources] }].
 */
export function peopleToCreate (mentions, { have = [], dismissed = [], max = 40 } = {}) {
  const had = new Set(have.map(nameKey))
  const parts = new Set(have.flatMap(h => { const w = nameKey(h).split(' '); return w.length > 1 ? [w[0], w.at(-1)] : [] }))
  const gone = new Set(dismissed)
  const byKey = new Map()
  for (const m of mentions) {
    const name = String(m?.name ?? '').trim()
    if (!looksLikeName(name)) continue
    const key = nameKey(name)
    if (!key || had.has(key) || gone.has(key) || (!key.includes(' ') && parts.has(key))) continue
    const p = byKey.get(key) ?? { key, name, role: '', note: '', from: [] }
    if (!p.role && m.role) p.role = String(m.role).slice(0, 120)
    if (!p.note && m.note) p.note = String(m.note).replace(/\s+/g, ' ').trim().slice(0, 400)
    if (m.from && !p.from.includes(m.from)) p.from.push(m.from)
    byKey.set(key, p)
  }
  return [...byKey.values()].sort((a, b) => b.from.length - a.from.length || a.name.localeCompare(b.name)).slice(0, max)
}

/** The Create tab request for one of them. */
export const personRequest = p => `${p.name}${p.role ? `, ${p.role}` : ''}.${p.note ? ` ${p.note}` : ''}${p.from.length ? `\nAlready mentioned in: ${p.from.join('; ')}. Keep them consistent with that.` : ''}`

/**
 * The mentions in one Forge lore spec (the normalized model build-lore.js stores on the journal):
 * People and Members entries, and both ends of each tie.
 */
export function loreMentions (spec, from) {
  const out = []
  const entries = [...(spec?.entries ?? []), ...(spec?.gm?.entries ?? [])]
  for (const e of entries) {
    if (/^(people|members)$/i.test(e.title)) {
      for (const i of e.items ?? []) out.push({ ...splitLabel(i.label), note: i.text ?? '', from })
    } else if (/ties$/i.test(e.title)) {
      for (const i of e.items ?? []) {
        const m = String(i.label ?? '').match(/^(.*?)\s*→\s*(.*?)\s*\(/)
        if (m) out.push({ name: m[1], role: '', note: '', from }, { name: m[2], role: '', note: '', from })
      }
    }
  }
  return out
}
