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
