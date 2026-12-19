/**
 * VtM Chronicle Suite — Forge: partial revisions
 *
 * Pure logic, no Foundry calls. When the Storyteller asks for a change, the AI
 * is asked for ONLY the fields that change, and they are merged into the
 * profile/sheet it already wrote — so a small edit costs a small reply instead
 * of rewriting thousands of words, and everything else stays exactly as it was.
 *
 * Merge rules: plain objects (attributes, skills, knowledge) merge key by key;
 * lists and text replace what was there (so the AI returns a COMPLETE new list
 * for any list it changes); `null` removes a key (e.g. drop a skill).
 */

const isPlain = v => v && typeof v === 'object' && !Array.isArray(v)

/** An AI that wrote attributes/skills as a list gets them treated as a keyed object, so a keyed patch can merge into them. */
function objectify (arr, keyField) {
  const out = {}
  for (const x of arr) {
    const key = x?.[keyField] ?? x?.name
    if (key) out[key] = isPlain(x) && 'value' in x ? (Object.keys(x).length > 2 || x.specialties ? { value: x.value, specialties: x.specialties } : x.value) : x
  }
  return out
}

/** `base` with `patch` merged in; neither is changed. */
export function mergePatch (base, patch) {
  if (!isPlain(patch)) return base
  const out = { ...(isPlain(base) ? base : {}) }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      delete out[key]
      continue
    }
    let current = out[key]
    if (Array.isArray(current) && isPlain(value) && (key === 'attributes' || key === 'skills')) current = objectify(current, key === 'attributes' ? 'attribute' : 'skill')
    out[key] = isPlain(value) && isPlain(current) ? mergePatch(current, value) : value
  }
  return out
}

/** True when the AI said nothing needs to change (`{}`, or only empty values). */
export function patchIsEmpty (patch) {
  return !isPlain(patch) || !Object.values(patch).some(v => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length) && !(isPlain(v) && !Object.keys(v).length))
}

/** Names of the top-level fields a patch touches, for telling the Storyteller what changed. */
export const patchedFields = patch => (isPlain(patch) ? Object.keys(patch) : [])

// 0.65.0: the profile's list fields, and how an entry is recognised in each
const PROFILE_LISTS = ['schemes', 'domain', 'tools', 'relationships', 'whispers']
const entryKey = x => {
  if (!isPlain(x)) return ''
  const k = x.title ?? x.name ?? (Array.isArray(x.people) ? x.people.map(p => p?.name).filter(Boolean).join('+') : '')
  return String(k ?? '').trim().toLowerCase()
}

/**
 * 0.65.0: a profile patch that keeps lists whole. The Icarus profile lost all its whispers when a
 * clean-up pass (tighten, banned words, people check) sent back only the one whisper it rewrote,
 * or that whisper without its title: mergePatch swapped in the short list and normalizeProfile
 * dropped the untitled entry. Here every patched entry is matched to the one it rewrites (by
 * title/name, else by its place in the list) and fills in what it left out; an index-keyed object
 * ({"2": {...}}) patches that entry. With `keepAll` (the automatic passes) entries the patch did
 * not name are kept and an empty list changes nothing; without it (a Storyteller's own revision,
 * which may remove entries) the patch's list is the new list, but its entries still fill their gaps.
 */
export function mergeProfilePatch (base, patch, { keepAll = true } = {}) {
  if (!isPlain(patch)) return base
  const lists = {}
  const rest = {}
  for (const [k, v] of Object.entries(patch)) (PROFILE_LISTS.includes(k) && v !== null ? lists : rest)[k] = v
  const out = mergePatch(base, rest)
  for (const [k, value] of Object.entries(lists)) {
    const current = Array.isArray(out[k]) ? out[k] : []
    if (isPlain(value)) {
      const byIndex = Object.entries(value).filter(([i]) => /^\d+$/.test(i))
      if (!byIndex.length) { out[k] = current.length ? current : [value]; continue }
      const next = [...current]
      for (const [i, entry] of byIndex) next[Number(i)] = isPlain(next[Number(i)]) && isPlain(entry) ? { ...next[Number(i)], ...entry } : entry
      out[k] = next.filter(Boolean)
      continue
    }
    if (!Array.isArray(value)) { out[k] = value; continue }
    if (!value.length) { out[k] = keepAll ? current : value; continue }
    const sameLength = value.length === current.length
    const used = new Set()
    const matchOf = (entry, i) => {
      const key = entryKey(entry)
      let at = key ? current.findIndex((c, j) => !used.has(j) && entryKey(c) === key) : -1
      if (at < 0 && (sameLength || !key) && i < current.length && !used.has(i)) at = i
      if (at >= 0) used.add(at)
      return at
    }
    const placed = value.map((entry, i) => ({ entry, at: matchOf(entry, i) }))
    const filled = ({ entry, at }) => (at >= 0 && isPlain(current[at]) && isPlain(entry) ? { ...current[at], ...entry } : entry)
    if (!keepAll) { out[k] = placed.map(filled); continue }
    const next = [...current]
    for (const p of placed) if (p.at >= 0) next[p.at] = filled(p)
    out[k] = [...next, ...placed.filter(p => p.at < 0).map(p => p.entry)]
  }
  return out
}
