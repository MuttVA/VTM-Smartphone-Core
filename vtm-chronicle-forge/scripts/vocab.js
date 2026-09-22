/**
 * VtM Chronicle Suite — Forge: vocabulary
 *
 * The closed lists the AI may choose from — attributes, skills, Disciplines —
 * read LIVE from wod5e's own registries (so this world's custom Disciplines,
 * whose ids are random strings, are included) and turned into:
 *   - prompt text, so the AI is told the real keys ("id = Name"), and
 *   - resolvers, so whatever the AI writes (an id OR a display name, any
 *     casing/spacing) is mapped back to a valid key or dropped.
 *
 * buildVocab() is pure (plain arrays in, resolvers out) so it can be tested
 * without Foundry; liveVocab() is the only part that touches WOD5E.
 */

/** Lowercase and strip everything but letters/digits: "Animal Ken" -> "animalken". */
export const squash = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** Cuts at the last word boundary within `n` chars where one is reasonably close, rather than mid-word. Shared by the condensed "lorebook" summaries (profiles, lore). */
export const clip = (s, n) => {
  s = String(s ?? '')
  if (s.length <= n) return s
  const cut = s.slice(0, n)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > n * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

/** Disciplines that hold Rituals/Ceremonies: valid for a power, but never a dice-pool path (wod5e excludes them there too). */
const NOT_POOL_DISCIPLINES = ['ceremonies', 'rituals']

/** Selectors a roll can match a bonus against (all seen in wod5e's roll code). */
export const CATEGORY_SELECTORS = ['physical', 'social', 'mental', 'all', 'rouse', 'willpower', 'feeding']
export const GROUP_SELECTORS = ['attributes', 'skills', 'disciplines']

/** Group registry entries by their Physical / Social / Mental type, keeping registry order. */
export function groupByType (entries) {
  const out = { physical: [], social: [], mental: [] }
  for (const e of entries) (out[e.type] ?? out.mental).push(e)
  return out
}

function makeResolver (entries) {
  const byKey = new Map()
  for (const { id, name } of entries) {
    byKey.set(squash(id), id)
    byKey.set(squash(name), id)
  }
  return value => {
    const key = squash(value)
    return key ? (byKey.get(key) ?? '') : ''
  }
}

/**
 * @param {{attributes: {id,name,type?}[], skills: {id,name,type?}[], disciplines: {id,name}[]}} lists (type: physical | social | mental)
 */
export function buildVocab ({ attributes = [], skills = [], disciplines = [] } = {}) {
  const poolDisciplines = disciplines.filter(d => !NOT_POOL_DISCIPLINES.includes(d.id))
  const attribute = makeResolver(attributes)
  const skill = makeResolver(skills)
  const discipline = makeResolver(disciplines)
  const poolDiscipline = makeResolver(poolDisciplines)

  const nameOf = new Map([
    ...attributes.map(a => [`attributes.${a.id}`, a.name]),
    ...skills.map(s => [`skills.${s.id}`, s.name]),
    ...poolDisciplines.map(d => [`disciplines.${d.id}`, d.name])
  ])

  /**
   * Turn what the AI wrote into a valid dice-pool path ("attributes.dexterity",
   * "skills.brawl", "disciplines.potence") or '' if it names nothing real.
   * Accepts "Dexterity", "dexterity", "attributes.dexterity", "skills.Animal Ken"...
   */
  const poolPath = raw => {
    const text = String(raw ?? '').trim()
    const dot = text.indexOf('.')
    if (dot > 0) {
      const head = squash(text.slice(0, dot))
      const tail = text.slice(dot + 1)
      const resolver = { attributes: attribute, skills: skill, disciplines: poolDiscipline }[head]
      const id = resolver?.(tail)
      return id ? `${head}.${id}` : ''
    }
    // Bare name: attributes first, then skills, then Disciplines
    const a = attribute(text)
    if (a) return `attributes.${a}`
    const s = skill(text)
    if (s) return `skills.${s}`
    const d = poolDiscipline(text)
    return d ? `disciplines.${d}` : ''
  }

  /** A selector a bonus may target: a category word, a group, or any valid pool path. */
  const selector = raw => {
    const text = String(raw ?? '').trim().toLowerCase()
    if (CATEGORY_SELECTORS.includes(text)) return text
    if (GROUP_SELECTORS.includes(text)) return text
    return poolPath(raw)
  }

  const label = path => nameOf.get(path) ?? path

  const listText = entries => entries.map(e => (squash(e.id) === squash(e.name) ? e.id : `${e.id} = ${e.name}`)).join(', ')

  return {
    attributes,
    skills,
    disciplines,
    resolveAttribute: attribute,
    resolveSkill: skill,
    resolveDiscipline: discipline,
    poolPath,
    selector,
    label,
    /** The vocabulary block for a system prompt. */
    promptText: () => [
      `ATTRIBUTES (use these exact keys): ${attributes.map(a => a.id).join(', ')}`,
      `SKILLS (use these exact keys): ${skills.map(s => s.id).join(', ')}`,
      `DISCIPLINES (use the key before "=" exactly; a plain word means key and name are the same): ${listText(disciplines)}`
    ].join('\n')
  }
}

/** Read this world's live registries. Only call inside Foundry, after `ready`. */
export function liveVocab () {
  const read = cls => Object.entries(cls.getList({})).map(([id, v]) => ({ id, name: v.displayName || v.label || id, type: v.type }))
  return buildVocab({
    attributes: read(WOD5E.Attributes),
    skills: read(WOD5E.Skills),
    disciplines: read(WOD5E.Disciplines)
  })
}
