/**
 * VtM Chronicle Suite — Forge: the Chronicle Library menu
 *
 * The Storyteller's own compendium module (vtm-chronicle-library: Disciplines
 * (Remastered), Merits/Flaws/Backgrounds, Clans & Bloodlines, Predator Types,
 * Gifts, Edges...) is the source of truth for names. Every generator that
 * designs mechanics gets a compact menu of those names in its system prompt,
 * so the AI picks a power, clan, bloodline or predator type that EXISTS there,
 * and packs.js then copies that real entry (the library ranks first).
 *
 * libraryMenuText() is pure; withLibrary() reads the installed packs' indexes
 * (names and a few fields only, never the rules text) once per session.
 */

export const LIBRARY_ID = 'vtm-chronicle-library'

const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const uniq = list => [...new Set(list.map(clean).filter(Boolean))].sort((a, b) => a.localeCompare(b))

/**
 * entries: [{ pack, type, name, discipline, level, featuretype, giftType }] where `pack` is the
 * pack's name inside the library (vtm-disciplines, vtm-clans...). Returns '' when there is nothing.
 */
export function libraryMenuText (entries) {
  if (!entries?.length) return ''
  const parts = []

  const powers = entries.filter(e => e.type === 'power' && e.discipline)
  if (powers.length) {
    const byDisc = new Map()
    for (const p of powers) {
      const d = clean(p.discipline).toLowerCase()
      if (!byDisc.has(d)) byDisc.set(d, new Map())
      const lv = Number(p.level) || 0
      const m = byDisc.get(d)
      if (!m.has(lv)) m.set(lv, [])
      m.get(lv).push(p.name)
    }
    const lines = [...byDisc.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, m]) => `${d}: ${[...m.entries()].sort((a, b) => a[0] - b[0]).map(([lv, names]) => `${lv || '?'} ${uniq(names).join(', ')}`).join(' | ')}`)
    parts.push(`Discipline powers, by Discipline key and level ("level names"):\n${lines.join('\n')}`)
  }
  const named = (label, filter) => {
    const names = uniq(entries.filter(filter).map(e => e.name))
    if (names.length) parts.push(`${label}: ${names.join(', ')}`)
  }
  named('Clans and bloodlines', e => e.type === 'clan')
  named('Predator types', e => e.type === 'predatorType')
  named('Backgrounds', e => e.type === 'feature' && e.featuretype === 'background' && /^vtm-/.test(e.pack))
  const gifts = entries.filter(e => e.type === 'gift')
  if (gifts.length) {
    const byType = new Map()
    for (const g of gifts) {
      const t = clean(g.giftType).toLowerCase() || 'other'
      if (!byType.has(t)) byType.set(t, [])
      byType.get(t).push(g.name)
    }
    parts.push(`Werewolf Gifts and Rites, by category: ${[...byType.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([t, n]) => `${t}: ${uniq(n).join(', ')}`).join(' | ')}`)
  }
  named('Hunter Perks', e => e.type === 'perk')
  named('Tribes', e => e.type === 'tribe')
  named('Creeds', e => e.type === 'creed')
  if (!parts.length) return ''
  return `CHRONICLE LIBRARY — the Storyteller's own compendiums, which come FIRST. When a power, clan, bloodline, predator type, Background, Gift or Perk is listed here, use it, spelled exactly as listed, in preference to any other source; a power must sit at or below the character's dots in its Discipline. Merits and Flaws are also in this library: use their published names, which are matched against it. Only invent something when nothing listed fits.\n${parts.join('\n')}`
}

let cached = null

async function readLibrary () {
  const out = []
  for (const pack of game.packs) {
    if (pack.documentName !== 'Item' || !pack.collection.startsWith(`${LIBRARY_ID}.`)) continue
    try {
      const index = await pack.getIndex({ fields: ['type', 'system.discipline', 'system.level', 'system.featuretype', 'system.giftType'] })
      const name = pack.collection.slice(LIBRARY_ID.length + 1)
      for (const e of index) out.push({ pack: name, type: e.type, name: e.name, discipline: e.system?.discipline ?? '', level: e.system?.level ?? 0, featuretype: e.system?.featuretype ?? '', giftType: e.system?.giftType ?? '' })
    } catch (err) {
      console.warn(`vtm-chronicle-forge | Chronicle Library index (${pack.collection})`, err)
    }
  }
  return libraryMenuText(out)
}

/** The vocab with the Chronicle Library menu attached (vocab.promptText() then includes it). */
export async function withLibrary (vocab) {
  try {
    cached ??= readLibrary()
    vocab.library = await cached
  } catch (err) {
    console.warn('vtm-chronicle-forge | Chronicle Library menu', err)
    cached = null
  }
  return vocab
}

/** Forget the menu (after the library was updated). */
export const resetLibraryMenu = () => { cached = null }
