/**
 * VtM Chronicle Suite — Forge: item specs
 *
 * Pure logic, no Foundry calls: repairs whatever the AI returned for a power,
 * merit/flaw/background, boon, weapon, armor or gear against the closed
 * vocabularies (unknown values dropped or clamped), so the builder only ever
 * sees a clean shape. Ported in spirit from the DnD Essence module's spec.js.
 */

export const ITEM_KINDS = {
  power: 'Discipline power',
  merit: 'Merit',
  flaw: 'Flaw',
  background: 'Background',
  boon: 'Boon',
  weapon: 'Weapon',
  armor: 'Armor',
  gear: 'Gear'
}

export const WEAPON_TYPES = ['melee', 'ranged', 'supernatural']

const ALIAS = {
  discipline: 'power', disciplinepower: 'power', ritual: 'power', ceremony: 'power', ability: 'power',
  advantage: 'merit', feature: 'merit',
  boons: 'boon', favor: 'boon', favour: 'boon',
  firearm: 'weapon', melee: 'weapon', gun: 'weapon',
  armour: 'armor', vest: 'armor',
  item: 'gear', equipment: 'gear', tool: 'gear'
}

const str = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max))
const list = v => (Array.isArray(v) ? v : v ? [v] : [])
const int = (v, min, max, fallback) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && v !== '' && v !== null ? Math.min(max, Math.max(min, n)) : fallback
}

/** "•• Spare Plates", "Flaw: Dark Secret" -> "Spare Plates", "Dark Secret". */
export const cleanName = s => str(s, 100).replace(/^[\s•·●○◦*\-–—]+/, '').replace(/^(merit|flaw|background|boon|power)\s*:\s*/i, '').trim()

/** A pool written as an array or as "Dexterity + Athletics" -> valid, de-duplicated paths (max 4). */
function normalizePool (raw, vocab) {
  const parts = Array.isArray(raw) ? raw : String(raw ?? '').split(/\+|,|\band\b/i)
  const paths = []
  for (const p of parts) {
    const path = vocab.poolPath(typeof p === 'object' && p ? p.path ?? p.name : p)
    if (path && !paths.includes(path)) paths.push(path)
  }
  return paths.slice(0, 4)
}

/**
 * Flat modifiers a thing grants. Each is { paths: [selectors], value: -5..5, always }.
 * Only selectors wod5e's rolls really produce are kept (see vocab.selector).
 */
function normalizeBonuses (raw, vocab) {
  const out = []
  for (const b of list(raw).slice(0, 4)) {
    const value = int(b?.value, -5, 5, 0)
    const paths = [...new Set(list(b?.paths ?? b?.path ?? b?.applies).map(p => vocab.selector(p)).filter(Boolean))]
    if (!value || !paths.length) continue
    out.push({ paths, value, always: b?.always !== false, note: str(b?.note, 120) })
  }
  return out
}

/**
 * One item, power, merit, flaw, background, boon, weapon, armor or gear.
 * `forceKind` fixes the kind outright; `allowed` (a list) keeps a request for,
 * say, a merit from coming back as a weapon: a kind outside it becomes `fallback` (default: its first entry).
 */
export function normalizeItem (raw, vocab, { forceKind, discipline, allowed, fallback } = {}) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return an item.")
  const warnings = []
  const k0 = str(raw.kind).toLowerCase().replace(/[^a-z]/g, '')
  let kind = forceKind ?? (ITEM_KINDS[k0] ? k0 : ALIAS[k0] ?? 'gear')
  if (!forceKind && allowed?.length && !allowed.includes(kind)) kind = fallback ?? allowed[0]

  const item = {
    kind,
    name: cleanName(raw.name) || 'Unnamed',
    flavor: str(raw.flavor ?? raw.lore, 1200),
    description: str(raw.description ?? raw.text, 4000),
    bonuses: normalizeBonuses(raw.bonuses, vocab),
    warnings
  }

  if (kind === 'power') {
    const resolved = discipline ?? vocab.resolveDiscipline(raw.discipline)
    if (!resolved) warnings.push(`"${str(raw.discipline, 60) || 'no Discipline given'}" isn't a Discipline in this world — choose one before creating.`)
    item.discipline = resolved
    item.level = int(raw.level, 1, 5, 1)
    item.cost = int(raw.cost ?? raw.rouse, 0, 3, 0)
    item.pool = normalizePool(raw.pool ?? raw.dicepool, vocab)
    item.poolVersus = str(raw.poolVersus ?? raw.versus, 120)
    item.system = str(raw.system ?? raw.rules ?? raw.effect, 2500)
    item.duration = str(raw.duration, 120)
    item.amalgam = str(raw.amalgam, 160)
    item.prerequisite = str(raw.prerequisite, 160)
  } else if (kind === 'merit' || kind === 'flaw' || kind === 'background') {
    item.points = int(raw.points ?? raw.dots ?? raw.cost, 0, 5, kind === 'background' ? 1 : 1)
  } else if (kind === 'boon') {
    item.boontype = str(raw.boontype ?? raw.level ?? raw.type, 40) || 'Minor'
    item.points = int(raw.points, 0, 5, 0)
  } else if (kind === 'weapon') {
    const t = str(raw.weaponType ?? raw.type ?? raw.subtype, 20).toLowerCase()
    item.weaponType = WEAPON_TYPES.includes(t) ? t : 'melee'
    item.weaponValue = int(raw.weaponValue ?? raw.damage ?? raw.value, 0, 10, 1)
    item.quantity = int(raw.quantity, 0, 999, 1)
    item.pool = normalizePool(raw.pool ?? raw.dicepool, vocab)
  } else if (kind === 'armor') {
    item.armorValue = int(raw.armorValue ?? raw.armor ?? raw.value, 0, 10, 1)
    item.quantity = int(raw.quantity, 0, 999, 1)
  } else {
    item.quantity = int(raw.quantity, 0, 999, 1)
    item.pool = normalizePool(raw.pool ?? raw.dicepool, vocab)
    const u = raw.uses
    item.uses = u && typeof u === 'object' && int(u.max, 0, 99, 0) > 0 ? { max: int(u.max, 1, 99, 1) } : null
  }
  return item
}

/** The AI's reply as a list of items (it may send one object, or {items: [...]}). */
export function normalizeItemResponse (raw, vocab, options) {
  if (Array.isArray(raw)) raw = { items: raw }
  const items = raw?.items ? list(raw.items) : raw?.name ? [raw] : []
  if (!items.length) throw new Error("The AI didn't return any items. Try again.")
  return items.slice(0, 6).map(i => normalizeItem(i, vocab, options))
}

const ROUSE_TEXT = ['no Rouse check', 'one Rouse check', 'two Rouse checks', 'three Rouse checks']

/** A one-line mechanical summary for the preview. */
export function summarizeItem (item, vocab) {
  const bits = []
  if (item.kind === 'power') {
    bits.push(`Level ${item.level}`)
    bits.push(vocab.disciplines.find(d => d.id === item.discipline)?.name ?? 'no Discipline')
    bits.push(ROUSE_TEXT[item.cost])
    if (item.pool.length) bits.push(item.pool.map(vocab.label).join(' + '))
  } else if (['merit', 'flaw', 'background'].includes(item.kind)) {
    bits.push(`${item.points} point${item.points === 1 ? '' : 's'}`)
  } else if (item.kind === 'boon') {
    bits.push(`${item.boontype} boon`)
  } else if (item.kind === 'weapon') {
    bits.push(`${item.weaponType}, weapon value ${item.weaponValue}`)
    if (item.pool.length) bits.push(item.pool.map(vocab.label).join(' + '))
  } else if (item.kind === 'armor') {
    bits.push(`armor value ${item.armorValue}`)
  } else if (item.pool?.length) {
    bits.push(item.pool.map(vocab.label).join(' + '))
  }
  for (const b of item.bonuses) bits.push(`${b.value > 0 ? '+' : ''}${b.value} to ${b.paths.map(vocab.label).join(', ')}${b.always ? '' : ' (optional)'}`)
  return bits.join(' · ')
}
