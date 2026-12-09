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
  uniquePower: 'Unique Ability',
  merit: 'Merit',
  flaw: 'Flaw',
  background: 'Background',
  boon: 'Boon',
  weapon: 'Weapon',
  armor: 'Armor',
  gear: 'Gear'
}

/** Kinds whose mechanics are shaped like a power (level, cost, pool, the Discipline-book description fields). */
export const POWER_KINDS = ['power', 'uniquePower']

/** The Storyteller's four power Types, exactly as their rules define them (see prompts.js for the full explanation). */
export const POWER_TYPES = ['Ability', 'Reflexive', 'Upgrade', 'Ritual']
const TYPE_ALIAS = { abilities: 'Ability', reflex: 'Reflexive', passive: 'Upgrade', permanent: 'Upgrade', formula: 'Ritual', rite: 'Ritual' }

/** The Storyteller's three Tags — what medium a power works through. A power may carry more than one. */
export const POWER_TAGS = ['Physical', 'Mental', 'Spiritual']

export const WEAPON_TYPES = ['melee', 'ranged', 'supernatural']

const ALIAS = {
  discipline: 'power', disciplinepower: 'power', ritual: 'power', ceremony: 'power', ability: 'power',
  uniqueability: 'uniquePower', uniquepower: 'uniquePower', unique: 'uniquePower',
  advantage: 'merit', feature: 'merit',
  boons: 'boon', favor: 'boon', favour: 'boon',
  firearm: 'weapon', melee: 'weapon', gun: 'weapon',
  armour: 'armor', vest: 'armor',
  item: 'gear', equipment: 'gear', tool: 'gear'
}

/** Kinds a merit/background/boon's "grants" may hand over outright. */
const GRANTABLE = ['merit', 'background', 'boon']

const str = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max))
const list = v => (Array.isArray(v) ? v : v ? [v] : [])
const int = (v, min, max, fallback) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && v !== '' && v !== null ? Math.min(max, Math.max(min, n)) : fallback
}

/** Whatever the AI wrote for a power's Type -> one of the Storyteller's own four ('' if nothing matches; the description falls back to "Ability"). */
function normalizePowerType (v) {
  const text = str(v, 40).toLowerCase().trim()
  if (!text) return ''
  const exact = POWER_TYPES.find(t => t.toLowerCase() === text)
  if (exact) return exact
  for (const [key, type] of Object.entries(TYPE_ALIAS)) if (text.includes(key)) return type
  return POWER_TYPES.find(t => text.includes(t.toLowerCase())) ?? ''
}

/** Whatever the AI wrote for a power's Tag(s) -> only Physical/Mental/Spiritual are real; a comma/space list keeps every match, de-duplicated. */
function normalizeTags (v) {
  const words = list(v).flatMap(t => str(t, 80).split(/[,/&+]| and /i)).map(t => t.trim()).filter(Boolean)
  const found = words.map(w => POWER_TAGS.find(t => t.toLowerCase() === w.toLowerCase())).filter(Boolean)
  return [...new Set(found)].join(', ')
}

/** "•• Spare Plates", "Flaw: Dark Secret" -> "Spare Plates", "Dark Secret". */
/** 0.54.0: "Resources (Darling Enterprises)" -> { name: 'Resources', title: 'Darling Enterprises' }. Pure. */
export function splitTitle (name) {
  const m = String(name ?? '').match(/^(.+?)\s*\((.+)\)\s*$/)
  return m ? { name: m[1].trim(), title: m[2].trim() } : { name: String(name ?? ''), title: '' }
}
const cleanTitle = s => str(s, 80).replace(/^[("']+|[)"]+$/g, '').trim()

/** 0.54.0: the name a Background, Merit or Flaw goes by on the sheet: its title in brackets. Pure. */
export const titledName = item => (item?.title && !String(item.name).includes('(') ? `${item.name} (${item.title})` : item?.name ?? '')

export const cleanName = s => str(s, 100).replace(/^[\s•·●○◦*\-–—]+/, '').replace(/^(merit|flaw|background|boon|power|unique (?:power|ability))\s*:\s*/i, '').trim()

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
 * What a merit, background or boon hands the owner OUTRIGHT the moment it's
 * placed on a sheet: a Discipline dot, a specific named power, or a Unique
 * Power. Rare — most merits/flaws/boons grant nothing beyond their own
 * rating. Returns null when nothing does (the common case).
 */
function normalizeGrants (raw, vocab, warnings) {
  if (!raw || typeof raw !== 'object') return null
  const disciplines = []
  for (const d of list(raw.disciplines).slice(0, 3)) {
    const id = vocab.resolveDiscipline(d?.discipline ?? d?.name)
    if (!id) {
      if (d?.discipline || d?.name) warnings.push(`Grant of "${str(d.discipline ?? d.name, 40)}" dropped — not a Discipline in this world.`)
      continue
    }
    disciplines.push({ discipline: id, dots: int(d?.dots ?? d?.value, 1, 5, 1) })
  }
  const powers = list(raw.powers).slice(0, 5).map(p => ({ discipline: vocab.resolveDiscipline(p?.discipline) || '', name: cleanName(p?.name) })).filter(p => p.name)
  const uniquePowers = [...new Set(list(raw.uniquePowers).map(cleanName).filter(Boolean))].slice(0, 5)
  return (disciplines.length || powers.length || uniquePowers.length) ? { disciplines, powers, uniquePowers } : null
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

  if (kind === 'power' || kind === 'uniquePower') {
    // A Unique Ability is deliberately tied to no Discipline, even if the AI names one
    const resolved = kind === 'power' ? (discipline ?? vocab.resolveDiscipline(raw.discipline)) : ''
    if (kind === 'power' && !resolved) warnings.push(`"${str(raw.discipline, 60) || 'no Discipline given'}" isn't a Discipline in this world — choose one before creating.`)
    item.discipline = resolved
    item.level = int(raw.level, 1, 5, 1)
    item.cost = int(raw.cost ?? raw.rouse, 0, 3, 0)
    item.costNote = str(raw.costNote ?? raw.costText, 200)
    item.pool = normalizePool(raw.pool ?? raw.dicepool, vocab)
    item.poolVersus = str(raw.poolVersus ?? raw.versus ?? raw.resistanceRoll, 120)
    item.resistanceNote = str(raw.resistanceNote ?? raw.mortalDefense, 200)
    item.difficulty = int(raw.difficulty ?? raw.targetNumber, 1, 9, 0)
    item.system = str(raw.system ?? raw.rules ?? raw.effect, 2500)
    item.powerType = normalizePowerType(raw.powerType ?? raw.type)
    item.tag = normalizeTags(raw.tag ?? raw.tags)
    item.range = str(raw.range ?? raw.rangeAndTargets, 160)
    item.conditions = str(raw.conditions, 400)
    item.risk = str(raw.risk, 400)
    item.duration = str(raw.duration, 160)
    item.amalgam = kind === 'power' ? str(raw.amalgam, 200) : ''
    item.prerequisite = str(raw.prerequisite, 160)
  } else if (kind === 'merit' || kind === 'flaw' || kind === 'background') {
    // 0.54.0: the specific thing it is, shown in brackets on the sheet: "Resources (The Booty Ho' & Entertainment Empire)"
    const split = splitTitle(item.name)
    item.name = split.name
    item.title = cleanTitle(raw.title ?? raw.subject ?? raw.specific) || split.title
    item.points = int(raw.points ?? raw.dots ?? raw.cost, 0, 5, kind === 'background' ? 1 : 1)
    if (GRANTABLE.includes(kind)) {
      const grants = normalizeGrants(raw.grants, vocab, warnings)
      if (grants) item.grants = grants
    }
  } else if (kind === 'boon') {
    item.boontype = str(raw.boontype ?? raw.level ?? raw.type, 40) || 'Minor'
    item.points = int(raw.points, 0, 5, 0)
    const grants = normalizeGrants(raw.grants, vocab, warnings)
    if (grants) item.grants = grants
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
/**
 * 0.51.0: one gear entry that is really a list ("Designer couture, jewelry, luxury vehicles and
 * private correspondence.") becomes one entry per thing, so each lands on the sheet as its own
 * item instead of one long line. Only plain gear with no rules values is split; a weapon or armor
 * named "Knife, serrated" is left alone. Pure.
 */
export function splitLumpedGear (entries) {
  const out = []
  for (const e of Array.isArray(entries) ? entries : entries ? [entries] : []) {
    const obj = typeof e === 'string' ? { name: e } : e
    const name = String(obj?.name ?? '').trim()
    const kind = String(obj?.kind ?? '').trim().toLowerCase()
    const parts = name.replace(/\.$/, '').split(/\s*(?:,|;|\band\b|&)\s*/i).map(x => x.trim()).filter(Boolean)
    const lumped = (!kind || kind === 'gear') && parts.length >= 3 && obj?.weaponValue == null && obj?.armorValue == null
    if (!lumped) { out.push(e); continue }
    for (const part of parts) out.push({ kind: 'gear', name: part[0].toUpperCase() + part.slice(1), description: '' })
  }
  return out
}

export function normalizeItemResponse (raw, vocab, options) {
  if (Array.isArray(raw)) raw = { items: raw }
  const items = raw?.items ? list(raw.items) : raw?.name ? [raw] : []
  if (!items.length) throw new Error("The AI didn't return any items. Try again.")
  return items.slice(0, 6).map(i => normalizeItem(i, vocab, options))
}

const ROUSE_TEXT = ['no Rouse check', 'one Rouse check', 'two Rouse checks', 'three Rouse checks']

/** What a "grants" block hands over, in words — used in previews and summaries. */
export function grantsSummary (grants, vocab) {
  const bits = [
    ...grants.disciplines.map(d => `${vocab.disciplines.find(v => v.id === d.discipline)?.name ?? d.discipline} ${d.dots}`),
    ...grants.powers.map(p => p.name),
    ...grants.uniquePowers
  ]
  return bits.join(', ')
}

/** A one-line mechanical summary for the preview. */
export function summarizeItem (item, vocab) {
  const bits = []
  if (item.kind === 'power' || item.kind === 'uniquePower') {
    bits.push(`Level ${item.level}`)
    if (item.kind === 'power') bits.push(vocab.disciplines.find(d => d.id === item.discipline)?.name ?? 'no Discipline')
    else bits.push('Unique Ability — no Discipline')
    bits.push(item.costNote || ROUSE_TEXT[item.cost])
    if (item.pool.length) bits.push(item.pool.map(vocab.label).join(' + '))
  } else if (['merit', 'flaw', 'background'].includes(item.kind)) {
    bits.push(`${item.points} point${item.points === 1 ? '' : 's'}`)
    if (item.grants) bits.push(`grants: ${grantsSummary(item.grants, vocab)}`)
  } else if (item.kind === 'boon') {
    bits.push(`${item.boontype} boon`)
    if (item.grants) bits.push(`grants: ${grantsSummary(item.grants, vocab)}`)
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
