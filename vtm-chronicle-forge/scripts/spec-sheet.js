/**
 * VtM Chronicle Suite — Forge: full character sheets
 *
 * Pure logic, no Foundry calls. The mechanics half of a book-ready profile: a
 * FULL character (Attributes, Skills with specialties, Disciplines and named
 * powers, Advantages/Flaws with in-world sources, Convictions with
 * Touchstones, Predator Type...) as opposed to the SPC's standard/exceptional
 * pools. Built as a real vampire / ghoul / mortal actor, since only that sheet
 * holds these traits.
 *
 * Two things are computed here in code rather than trusted to the AI, because
 * wod5e stores Health and Willpower maximums as plain numbers (it never derives
 * them from Stamina/Composure) and the Storyteller's rules require the V5
 * derivations: Health = Stamina + 3, Willpower = Composure + Resolve.
 *
 * checkSheet() applies the calibration rules the Storyteller wrote (most traits
 * 1-3, Discipline dots by age class, unique names...) as WARNINGS, never as
 * silent edits: the Storyteller stays the final word.
 */

import { normalizeItem } from './spec-item.js'
import { normalizeDisciplines, ordinal } from './spec-spc.js'
import { groupByType } from './vocab.js'

export const CHAR_TYPES = { vampire: 'Vampire', thinblood: 'Thin-Blood', ghoul: 'Ghoul', mortal: 'Mortal' }

/** The wod5e actor type each character type is built as (a Thin-Blood is a vampire actor with Blood Potency 0). */
export const ACTOR_TYPE = { vampire: 'vampire', thinblood: 'vampire', ghoul: 'ghoul', mortal: 'mortal' }

export const AGE_CLASSES = ['fledgling', 'neonate', 'ancilla', 'elder']

/**
 * How weak or deadly a character should be — independent of age class (a
 * fledgling can be built unusually dangerous; a doddering elder can be built
 * weak). Applies to every character type, not just vampires: a mortal or
 * ghoul's Attributes and Skills follow it exactly the same way; Disciplines
 * only apply where the character has any. Named "power TIER" (not "power
 * level") to avoid colliding with a Discipline POWER's own level (1-5),
 * which is an unrelated existing concept a few lines below.
 *
 * These are Forge-original approximations tuned with the Storyteller, the
 * same way TIER_GUIDE in spec-spc.js is for quick SPCs — not a quote from
 * the book's own (looser, PC-focused) priority system. `attributes` is a
 * {dots: count} map that must total 9 (all 9 Attributes always get a
 * rating); `skills.count` is a [lo, hi] target for how many Skills the
 * character has rated at all, `skills.fives` the number of 5-dot Skills to
 * aim for; `disciplines.total` is a [lo, hi] target for total Discipline
 * dots (deadly's high end is a soft floor, not a ceiling — an elder with
 * more than 18 is still "deadly"), `disciplines.max` the highest any single
 * Discipline should reach.
 */
export const POWER_TIERS = {
  weak: {
    label: 'Weak (bystander, easy mark)',
    attributes: { 3: 3, 2: 4, 1: 2 },
    skills: { count: [6, 8], fives: 0 },
    disciplines: { total: [2, 4], max: 3 }
  },
  average: {
    label: 'Average (professional, fledgling)',
    attributes: { 4: 1, 3: 3, 2: 3, 1: 2 },
    skills: { count: [10, 14], fives: 0 },
    disciplines: { total: [5, 8], max: 4 }
  },
  strong: {
    label: 'Strong (veteran, ancilla)',
    attributes: { 5: 1, 4: 1, 3: 3, 2: 2, 1: 2 },
    skills: { count: [14, 18], fives: 2 },
    disciplines: { total: [9, 13], max: 5 }
  },
  deadly: {
    label: 'Deadly (elder, master)',
    attributes: { 5: 1, 4: 3, 3: 3, 2: 2 },
    skills: { count: [16, 20], fives: 3 },
    disciplines: { total: [14, 18], max: 5 }
  }
}

const HAS_DISCIPLINES = ['vampire', 'thinblood', 'ghoul']

const str = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max))
const list = v => (Array.isArray(v) ? v : v ? [v] : [])
const strings = (v, max = 200) => list(v).map(x => str(x, max)).filter(Boolean)
const int = (v, min, max, fallback) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && v !== '' && v !== null ? Math.min(max, Math.max(min, n)) : fallback
}

/** { physical: { strength: 2 }, social: {...} } or a flat { strength: 2 } -> flat entries [key, value]. */
function flatten (obj) {
  const out = []
  for (const [k, v] of Object.entries(obj ?? {})) {
    const isGroup = ['physical', 'social', 'mental'].includes(k.toLowerCase()) && v && typeof v === 'object' && !Array.isArray(v) && !('value' in v)
    if (isGroup) out.push(...flatten(v))
    else out.push([k, v])
  }
  return out
}

/** Attributes as { strength: 2, ... } — every registry attribute present, 1-5, unknown keys dropped. */
function normalizeAttributes (raw, vocab, warnings) {
  const entries = Array.isArray(raw) ? raw.map(a => [a?.attribute ?? a?.name, a?.value]) : flatten(raw)
  const out = Object.fromEntries(vocab.attributes.map(a => [a.id, 1]))
  for (const [k, v] of entries) {
    const id = vocab.resolveAttribute(k)
    if (!id) {
      if (k) warnings.push(`Dropped "${str(k, 40)}" — not an attribute in this world.`)
      continue
    }
    out[id] = int(typeof v === 'object' && v ? v.value : v, 1, 5, 1)
  }
  return out
}

/** Skills as { brawl: { value: 2, specialties: ['Grappling'] } } — rated skills only, registry keys only. */
function normalizeSkills (raw, vocab, warnings) {
  const entries = Array.isArray(raw) ? raw.map(s => [s?.skill ?? s?.name, s]) : flatten(raw)
  const out = {}
  for (const [k, v] of entries) {
    const id = vocab.resolveSkill(k)
    if (!id) {
      if (k) warnings.push(`Dropped "${str(k, 40)}" — not a skill in this world.`)
      continue
    }
    const value = int(typeof v === 'object' && v ? v.value : v, 0, 5, 0)
    const specialties = strings(typeof v === 'object' && v ? v.specialties ?? v.specialty : [], 60).slice(0, 3)
    if (!value && !specialties.length) continue
    const prev = out[id]
    out[id] = { value: Math.max(prev?.value ?? 0, value), specialties: [...new Set([...(prev?.specialties ?? []), ...specialties])].slice(0, 3) }
  }
  return out
}

function normalizeFeatures (rawList, vocab, defaultKind, noteLabel) {
  return list(rawList).slice(0, 12).map(f => {
    const allowed = defaultKind === 'flaw' ? ['flaw'] : ['merit', 'background']
    const kind = allowed.includes(str(f?.kind).toLowerCase()) ? str(f.kind).toLowerCase() : defaultKind
    const note = str(f?.source ?? f?.consequence, 300)
    const description = [str(f?.text ?? f?.description), note && `${noteLabel}: ${note}`].filter(Boolean).join('\n\n')
    return { ...normalizeItem({ ...f, description }, vocab, { forceKind: kind }), note }
  })
}

/**
 * Clean up the AI's character sheet. `charType` (what the Storyteller asked
 * for) wins over what the AI says. Health and Willpower are derived here.
 */
export function normalizeSheet (raw, vocab, { charType, powerTier } = {}) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return a character sheet.")
  const warnings = []
  const asked = str(raw.charType ?? raw.type).toLowerCase()
  const type = CHAR_TYPES[charType] ? charType : (CHAR_TYPES[asked] ? asked : 'vampire')
  const isVampire = type === 'vampire' || type === 'thinblood'
  const supernatural = HAS_DISCIPLINES.includes(type)
  // What the Storyteller picked (via options) wins over whatever the AI echoed back, exactly like
  // charType above — and it always resolves to a real tier (default 'average'), since every
  // character gets rated Attributes and Skills, not just ones the Storyteller thought to specify.
  const askedTier = str(raw.powerTier).toLowerCase()
  const tier = POWER_TIERS[powerTier] ? powerTier : (POWER_TIERS[askedTier] ? askedTier : 'average')

  const attributes = normalizeAttributes(raw.attributes, vocab, warnings)
  const skills = normalizeSkills(raw.skills, vocab, warnings)

  const sheet = {
    charType: type,
    actorType: ACTOR_TYPE[type],
    name: str(raw.name, 80) || 'Unnamed Character',
    alias: str(raw.alias, 60),
    pronouns: str(raw.pronouns, 40),
    concept: str(raw.concept, 200),
    apparentAge: str(raw.apparentAge, 40),
    actualAge: str(raw.actualAge, 40),
    born: str(raw.born, 60),
    embraced: str(raw.embraced, 60),
    sect: str(raw.sect, 100),
    coterie: str(raw.coterie, 160),
    sire: supernatural ? str(raw.sire ?? raw.domitor, 100) : '',
    clan: isVampire && type === 'vampire' ? str(raw.clan, 60) : '',
    generation: isVampire ? ordinal(type === 'thinblood' ? int(raw.generation, 14, 16, 14) : (raw.generation ?? '')) : '',
    bloodPotency: type === 'vampire' ? int(raw.bloodPotency, 0, 10, 1) : 0,
    humanity: supernatural ? int(raw.humanity, 0, 10, 7) : 0,
    hunger: isVampire ? int(raw.hunger, 0, 5, 1) : 0,
    predatorType: isVampire ? str(raw.predatorType, 60) : '',
    predatorNote: isVampire ? str(raw.predatorNote, 600) : '',
    ageClass: isVampire && AGE_CLASSES.includes(str(raw.ageClass).toLowerCase()) ? str(raw.ageClass).toLowerCase() : '',
    powerTier: tier,
    ambition: str(raw.ambition, 300),
    desire: str(raw.desire, 300),
    convictions: list(raw.convictions).slice(0, 5).map(c => ({ conviction: str(c?.conviction ?? c?.text, 300), touchstone: str(c?.touchstone, 300) })).filter(c => c.conviction),
    attributes,
    skills,
    // Derived, never trusted: wod5e stores these maximums as plain numbers
    health: attributes.stamina + 3,
    willpower: attributes.composure + attributes.resolve,
    disciplines: supernatural ? normalizeDisciplines(raw.disciplines, vocab, warnings) : [],
    advantages: normalizeFeatures(raw.advantages ?? raw.merits, vocab, 'merit', 'Source'),
    flaws: normalizeFeatures(raw.flaws, vocab, 'flaw', 'Consequence'),
    distinctions: strings(raw.distinctions, 300).slice(0, 6),
    equipment: list(raw.equipment ?? raw.gear).slice(0, 12).map(x => normalizeItem(typeof x === 'string' ? { name: x } : x, vocab)).filter(x => ['weapon', 'armor', 'gear'].includes(x.kind)),
    dicePools: [],
    warnings
  }

  for (const p of list(raw.dicePools).slice(0, 8)) {
    const parts = Array.isArray(p?.pool) ? p.pool : String(p?.pool ?? '').split(/\+|,|\band\b/i)
    const paths = [...new Set(parts.map(x => vocab.poolPath(x)).filter(Boolean))].slice(0, 4)
    if (paths.length) sheet.dicePools.push({ label: str(p?.label ?? p?.name, 80) || 'Pool', paths })
  }
  return sheet
}

// ------------------------------------------------------------------ derived

/** Total dice for a pool given as paths ("attributes.charisma", "skills.persuasion", "disciplines.auspex"). */
export function poolDice (paths, sheet) {
  return paths.reduce((sum, path) => {
    const [group, id] = path.split('.')
    if (group === 'attributes') return sum + (sheet.attributes[id] ?? 0)
    if (group === 'skills') return sum + (sheet.skills[id]?.value ?? 0)
    if (group === 'disciplines') return sum + (sheet.disciplines.find(d => d.discipline === id)?.dots ?? 0)
    return sum
  }, 0)
}

export const disciplineDots = sheet => sheet.disciplines.reduce((sum, d) => sum + d.dots, 0)

// ------------------------------------------------------------------- checks

const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim()

/** Levenshtein distance, capped: only ever asked "is it 0 or 1?". */
function editDistance (a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  }
  return dp[a.length][b.length]
}

/** Warnings about a name colliding with existing actors: identical, one letter off, or a recycled surname. */
export function nameWarnings (name, existingNames) {
  const n = norm(name)
  if (!n) return []
  const surname = n.includes(' ') ? n.split(' ').at(-1) : ''
  const out = []
  const sharing = []
  for (const existing of new Set(existingNames)) {
    const e = norm(String(existing).replace(/\s+\d+$/, '')) // "Thug 3" is a numbered copy of "Thug"
    if (!e) continue
    if (e === n) out.push(`"${name}" is already the name of an actor in this world.`)
    else if (editDistance(e, n) <= 1) out.push(`"${name}" is only one letter away from the existing "${existing}".`)
    else if (surname.length >= 3 && e.includes(' ') && e.split(' ').at(-1) === surname) sharing.push(existing)
  }
  if (sharing.length) out.push(`Shares the surname "${surname[0].toUpperCase()}${surname.slice(1)}" with ${sharing.slice(0, 3).map(s => `"${s}"`).join(', ')}${sharing.length > 3 ? ` and ${sharing.length - 3} more` : ''} — your rules avoid recycled surnames.`)
  return out
}

/** Calibration warnings from the Storyteller's rules. Pure; the sheet is never changed. */
export function checkSheet (sheet, { existingNames = [] } = {}) {
  const w = []
  const pt = POWER_TIERS[sheet.powerTier] ?? POWER_TIERS.average
  const tierName = pt.label.split(' (')[0]

  // Attributes: the total and the count of 5s, against what the chosen power tier calls for. A
  // loose tolerance on the total (the AI won't hit the exact per-rating counts), but a real miss —
  // especially too many 5s — is worth flagging, the same job the old flat "half your traits are
  // 4-5"/"more than two 5s" rule did, just scaled per tier instead of one fixed expectation for
  // every character regardless of how weak or deadly they're meant to be.
  const attrValues = Object.values(sheet.attributes)
  const attrTotal = attrValues.reduce((s, v) => s + v, 0)
  const attrExpected = Object.entries(pt.attributes).reduce((s, [dots, count]) => s + Number(dots) * count, 0)
  if (Math.abs(attrTotal - attrExpected) > 3) w.push(`Attributes total ${attrTotal} dots; "${tierName}" targets about ${attrExpected}.`)
  const attrFives = attrValues.filter(v => v >= 5).length
  const attrExpectedFives = pt.attributes[5] ?? 0
  if (attrFives > attrExpectedFives) w.push(`${attrFives} Attribute${attrFives === 1 ? '' : 's'} at 5 dots — "${tierName}" calls for ${attrExpectedFives}.`)

  // Skills: looser still, since the Storyteller's rules leave WHICH skills entirely to the AI, and
  // how many is a much more natural thing to vary than the Attribute spread. Only flag a count well
  // under the tier's floor (the same "under 65% of target" idea the profile word-count check uses —
  // here, under half), never over: more rated skills than the target is never really a problem.
  const skillValues = Object.values(sheet.skills).map(s => s.value)
  if (skillValues.length && skillValues.length < pt.skills.count[0] * 0.5) {
    w.push(`Only ${skillValues.length} skills are rated; "${tierName}" targets about ${pt.skills.count[0]}-${pt.skills.count[1]}.`)
  }
  const skillFives = skillValues.filter(v => v >= 5).length
  if (skillFives > pt.skills.fives + 1) w.push(`${skillFives} skills at 5 dots is more than "${tierName}" calls for.`)

  // Disciplines: gated on charType (not "does the sheet have any"), so a supernatural character
  // the AI left with zero Disciplines still gets flagged as under target, not silently skipped.
  if (HAS_DISCIPLINES.includes(sheet.charType)) {
    const dots = disciplineDots(sheet)
    if (dots < pt.disciplines.total[0]) w.push(`${dots} Discipline dots is under the ~${pt.disciplines.total[0]}-${pt.disciplines.total[1]} "${tierName}" targets.`)
    // "deadly"'s high end is a floor, not a ceiling (an elder with 20 dots is still deadly) — every
    // other tier has a real ceiling worth flagging if blown past.
    else if (sheet.powerTier !== 'deadly' && dots > pt.disciplines.total[1]) w.push(`${dots} Discipline dots is over the ~${pt.disciplines.total[0]}-${pt.disciplines.total[1]} "${tierName}" targets.`)
  }
  for (const d of sheet.disciplines) {
    if (d.dots > pt.disciplines.max) w.push(`${d.discipline} has ${d.dots} dots — over the ${pt.disciplines.max}-dot max "${tierName}" allows for any one Discipline.`)
    for (const p of d.powers) if (p.level > d.dots) w.push(`"${p.name}" is a level ${p.level} power but the character has only ${d.dots} dot${d.dots === 1 ? '' : 's'} in that Discipline.`)
  }
  if (sheet.charType === 'thinblood' && sheet.bloodPotency !== 0) w.push('A Thin-Blood should have Blood Potency 0.')

  if (HAS_DISCIPLINES.includes(sheet.charType) || sheet.charType === 'mortal') {
    if (!sheet.convictions.length) w.push('No Conviction / Touchstone pairs were written.')
    for (const c of sheet.convictions) if (!c.touchstone) w.push(`The Conviction "${c.conviction.slice(0, 50)}" has no Touchstone.`)
  }
  w.push(...nameWarnings(sheet.name, existingNames))
  return w
}

// -------------------------------------------------------------- trait block

const nameOf = (list, id) => list.find(x => x.id === id)?.name ?? id

/**
 * The TRAITS block in the order the book template uses, computed from the
 * sheet so the prose can never disagree with the mechanics.
 * Returns [{ label, text }]; inapplicable fields are omitted.
 */
export function traitLines (sheet, vocab) {
  const lines = []
  const add = (label, text) => { if (text !== '' && text != null) lines.push({ label, text: String(text) }) }
  const supernatural = HAS_DISCIPLINES.includes(sheet.charType)
  const isVampire = sheet.charType === 'vampire' || sheet.charType === 'thinblood'

  if (supernatural) add(sheet.charType === 'ghoul' ? 'Domitor' : 'Sire', sheet.sire)
  const dates = [sheet.embraced && `Embraced ${sheet.embraced}`, sheet.born && `(Born ${sheet.born})`].filter(Boolean).join(' ')
  add('Embraced', isVampire ? dates : '')
  add('Ambition', sheet.ambition)
  add('Desire', sheet.desire)
  add('Convictions and Touchstones', sheet.convictions.map(c => `${c.conviction}${c.touchstone ? ` — Touchstone: ${c.touchstone}` : ''}`).join('; '))
  if (supernatural) add('Humanity', sheet.humanity)
  if (isVampire) {
    add('Generation', sheet.generation)
    add('Blood Potency', sheet.bloodPotency)
    add('Predator Type', sheet.predatorType)
  }

  const attrs = groupByType(vocab.attributes)
  add('Attributes', ['physical', 'social', 'mental'].map(g => `${g[0].toUpperCase()}${g.slice(1)}: ${attrs[g].map(a => `${a.name} ${sheet.attributes[a.id] ?? 1}`).join(', ')}`).join('; '))
  add('Secondary Attributes', `Health ${sheet.health}; Willpower ${sheet.willpower}`)

  const skills = groupByType(vocab.skills)
  const skillText = g => skills[g].filter(s => sheet.skills[s.id]).map(s => `${s.name} ${sheet.skills[s.id].value}${sheet.skills[s.id].specialties.length ? ` (${sheet.skills[s.id].specialties.join(', ')})` : ''}`).join(', ')
  add('Skills', ['physical', 'social', 'mental'].map(g => [g, skillText(g)]).filter(([, t]) => t).map(([g, t]) => `${g[0].toUpperCase()}${g.slice(1)}: ${t}`).join('; '))

  add('Disciplines and Powers', sheet.disciplines.map(d => `${nameOf(vocab.disciplines, d.discipline)} ${d.dots}${d.powers.length ? ` (${d.powers.map(p => p.name).join(', ')})` : ''}`).join('; '))
  add('Advantages', [...sheet.advantages.map(a => `${a.name} ${a.points}${a.note ? ` (${a.note})` : ''}`), ...sheet.distinctions].join('; '))
  add('Flaws', sheet.flaws.map(f => `${f.name} ${f.points}${f.note ? ` (${f.note})` : ''}`).join('; '))
  add('Equipment', sheet.equipment.map(e => `${e.name}${e.kind === 'weapon' ? ` (weapon ${e.weaponValue})` : e.kind === 'armor' ? ` (armor ${e.armorValue})` : ''}`).join('; '))
  add('Common Dice Pools', sheet.dicePools.map(p => `${p.label}: ${p.paths.map(vocab.label).join(' + ')} (${poolDice(p.paths, sheet)} dice)`).join('; '))
  return lines
}

/** One-line summary for previews. */
export function summarizeSheet (sheet) {
  const bits = [CHAR_TYPES[sheet.charType]]
  if (sheet.clan) bits.push(sheet.clan)
  if (sheet.generation) bits.push(`${sheet.generation} generation`)
  if (sheet.charType === 'vampire') bits.push(`Blood Potency ${sheet.bloodPotency}`)
  bits.push(`Health ${sheet.health}`, `Willpower ${sheet.willpower}`)
  return bits.join(' · ')
}
