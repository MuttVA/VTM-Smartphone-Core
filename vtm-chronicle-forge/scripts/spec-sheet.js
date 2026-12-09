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

import { normalizeItem, splitLumpedGear, titledName } from './spec-item.js'
import { normalizeDisciplines, normalizeEdges, normalizeGifts, ordinal } from './spec-spc.js'
import { groupByType } from './vocab.js'

export const CHAR_TYPES = { vampire: 'Vampire', thinblood: 'Thin-Blood', ghoul: 'Ghoul', mortal: 'Mortal', hunter: 'Hunter', werewolf: 'Werewolf' }

/**
 * The wod5e actor type each character type is built as (a Thin-Blood is a vampire actor with Blood
 * Potency 0). Unlike Create's SPC (always Foundry type "spc", splat told apart by its own spcType
 * field), a full Profile becomes the REAL dedicated actor type — Hunter and Werewolf included — so
 * Creed/Drive and Auspice/Tribe (excluded from "spc" by wod5e) are genuine embeddable Items here,
 * not flavor text the way they have to be on an SPC.
 */
export const ACTOR_TYPE = { vampire: 'vampire', thinblood: 'vampire', ghoul: 'ghoul', mortal: 'mortal', hunter: 'hunter', werewolf: 'werewolf' }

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

/** Which "power group" field (and its dots budget against POWER_TIERS) a charType uses — all three share the same {dots, powers/perks} shape. */
const POWER_GROUPS = { vampire: 'disciplines', thinblood: 'disciplines', ghoul: 'disciplines', hunter: 'edges', werewolf: 'gifts' }
const powerGroup = sheet => sheet[POWER_GROUPS[sheet.charType]] ?? []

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
  const isHunter = type === 'hunter'
  const isWerewolf = type === 'werewolf'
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
    hunter: null,
    edges: [],
    werewolf: null,
    gifts: [],
    advantages: normalizeFeatures(raw.advantages ?? raw.merits, vocab, 'merit', 'Source'),
    flaws: normalizeFeatures(raw.flaws, vocab, 'flaw', 'Consequence'),
    distinctions: strings(raw.distinctions, 300).slice(0, 6),
    equipment: splitLumpedGear(list(raw.equipment ?? raw.gear)).slice(0, 12).map(x => normalizeItem(typeof x === 'string' ? { name: x } : x, vocab)).filter(x => ['weapon', 'armor', 'gear'].includes(x.kind)),
    dicePools: [],
    warnings
  }

  if (isHunter) {
    const h = raw.hunter ?? {}
    // Creed/Drive ARE real embeddable Items here (unlike on Create's SPC) — see build-profile.js —
    // but still normalized here as plain flavor text; resolveSheetItems looks up a compendium match.
    sheet.hunter = { creed: str(h.creed, 60), drive: str(h.drive, 400), desperation: int(h.desperation, 0, 5, 1), danger: int(h.danger, 0, 5, 1), despair: !!h.despair }
    sheet.edges = normalizeEdges(raw.edges, vocab, warnings)
  } else if (isWerewolf) {
    const w = raw.werewolf ?? {}
    const r = w.renown ?? {}
    sheet.werewolf = { auspice: str(w.auspice, 60), tribe: str(w.tribe, 60), rage: int(w.rage, 1, 5, 3), renown: { glory: int(r.glory, 0, 5, 1), honor: int(r.honor, 0, 5, 1), wisdom: int(r.wisdom, 0, 5, 1) } }
    sheet.gifts = normalizeGifts(raw.gifts, vocab, warnings)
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

  // Disciplines/Edges/Gifts: gated on charType (not "does the sheet have any"), so a character who
  // should have powers but the AI left with zero still gets flagged as under target, not silently
  // skipped. All three share the same {dots, powers/perks} shape (see powerGroup/POWER_GROUPS), so
  // one check covers all three splats.
  const POWER_NOUN = { vampire: 'Discipline', thinblood: 'Discipline', ghoul: 'Discipline', hunter: 'Edge', werewolf: 'Gift' }
  if (POWER_NOUN[sheet.charType]) {
    const group = powerGroup(sheet)
    const noun = POWER_NOUN[sheet.charType]
    const dots = group.reduce((sum, d) => sum + d.dots, 0)
    if (dots < pt.disciplines.total[0]) w.push(`${dots} ${noun} dots is under the ~${pt.disciplines.total[0]}-${pt.disciplines.total[1]} "${tierName}" targets.`)
    // "deadly"'s high end is a floor, not a ceiling (an elder with 20 dots is still deadly) — every
    // other tier has a real ceiling worth flagging if blown past.
    else if (sheet.powerTier !== 'deadly' && dots > pt.disciplines.total[1]) w.push(`${dots} ${noun} dots is over the ~${pt.disciplines.total[0]}-${pt.disciplines.total[1]} "${tierName}" targets.`)
    for (const d of group) {
      const label = d.discipline ?? d.edge ?? d.gift
      if (d.dots > pt.disciplines.max) w.push(`${label} has ${d.dots} dots — over the ${pt.disciplines.max}-dot max "${tierName}" allows for any one ${noun}.`)
      if (d.dots > 0 && !(d.powers ?? d.perks ?? []).length) w.push(`${label} has ${d.dots} dot${d.dots === 1 ? '' : 's'} but no ${sheet.charType === 'hunter' ? 'Perks' : 'powers'} listed.`)
      for (const p of d.powers ?? d.perks ?? []) if (p.level > d.dots) w.push(`"${p.name}" is a level ${p.level} power but the character has only ${d.dots} dot${d.dots === 1 ? '' : 's'} in that ${noun}.`)
    }
  }
  if (sheet.charType === 'thinblood' && sheet.bloodPotency !== 0) w.push('A Thin-Blood should have Blood Potency 0.')

  if (HAS_DISCIPLINES.includes(sheet.charType) || sheet.charType === 'mortal' || sheet.charType === 'hunter' || sheet.charType === 'werewolf') {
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
  if (sheet.hunter) {
    add('Creed', sheet.hunter.creed)
    add('Drive', sheet.hunter.drive)
    add('Desperation / Danger', `${sheet.hunter.desperation} / ${sheet.hunter.danger}${sheet.hunter.despair ? ' (Despair)' : ''}`)
  }
  if (sheet.werewolf) {
    add('Auspice', sheet.werewolf.auspice)
    add('Tribe', sheet.werewolf.tribe)
    add('Rage', sheet.werewolf.rage)
    add('Renown', `Glory ${sheet.werewolf.renown.glory}, Honor ${sheet.werewolf.renown.honor}, Wisdom ${sheet.werewolf.renown.wisdom}`)
  }

  const attrs = groupByType(vocab.attributes)
  add('Attributes', ['physical', 'social', 'mental'].map(g => `${g[0].toUpperCase()}${g.slice(1)}: ${attrs[g].map(a => `${a.name} ${sheet.attributes[a.id] ?? 1}`).join(', ')}`).join('; '))
  add('Secondary Attributes', `Health ${sheet.health}; Willpower ${sheet.willpower}`)

  const skills = groupByType(vocab.skills)
  const skillText = g => skills[g].filter(s => sheet.skills[s.id]).map(s => `${s.name} ${sheet.skills[s.id].value}${sheet.skills[s.id].specialties.length ? ` (${sheet.skills[s.id].specialties.join(', ')})` : ''}`).join(', ')
  add('Skills', ['physical', 'social', 'mental'].map(g => [g, skillText(g)]).filter(([, t]) => t).map(([g, t]) => `${g[0].toUpperCase()}${g.slice(1)}: ${t}`).join('; '))

  add('Disciplines and Powers', sheet.disciplines.map(d => `${nameOf(vocab.disciplines, d.discipline)} ${d.dots}${d.powers.length ? ` (${d.powers.map(p => p.name).join(', ')})` : ''}`).join('; '))
  add('Edges and Perks', sheet.edges.map(e => `${nameOf(vocab.edges, e.edge)} ${e.dots}${e.perks.length ? ` (${e.perks.map(p => p.name).join(', ')})` : ''}`).join('; '))
  add('Gifts', sheet.gifts.map(g => `${nameOf(vocab.gifts, g.gift)} ${g.dots}${g.powers.length ? ` (${g.powers.map(p => p.name).join(', ')})` : ''}`).join('; '))
  add('Advantages', [...sheet.advantages.map(a => `${titledName(a)} ${a.points}${a.note ? ` (${a.note})` : ''}`), ...sheet.distinctions].join('; '))
  add('Flaws', sheet.flaws.map(f => `${f.name} ${f.points}${f.note ? ` (${f.note})` : ''}`).join('; '))
  add('Equipment', sheet.equipment.map(e => `${e.name}${e.kind === 'weapon' ? ` (weapon ${e.weaponValue})` : e.kind === 'armor' ? ` (armor ${e.armorValue})` : ''}`).join('; '))
  add('Common Dice Pools', sheet.dicePools.map(p => `${p.label}: ${p.paths.map(vocab.label).join(' + ')} (${poolDice(p.paths, sheet)} dice)`).join('; '))
  return lines
}

/**
 * The stat block as a city sourcebook prints it, for the manuscript copy: lean and in a fixed
 * order (Sire, Embraced with the birth year, Ambition, Convictions, Touchstones, Humanity,
 * Generation, Blood Potency, Attributes, Secondary Attributes, Skills, Disciplines as dots).
 * Specialties sit between the Skill's name and its dots ("Intimidation (Insults) 4"); the three
 * Attribute and Skill groups are separated by semicolons, without group labels. Everything the
 * book does not print (Predator Type, Desire, power names, Merits and Flaws, gear, dice pools)
 * stays in traitLines() for the Storyteller block and on the actor.
 * Each line carries `path`, the field it shows, so the Profile tab can make it click-to-edit.
 */
export function bookStatLines (sheet, vocab) {
  const lines = []
  const add = (label, text, path = '') => { if (text !== '' && text != null) lines.push({ label, text: String(text), path }) }
  const supernatural = HAS_DISCIPLINES.includes(sheet.charType)
  const isVampire = sheet.charType === 'vampire' || sheet.charType === 'thinblood'

  if (supernatural) add(sheet.charType === 'ghoul' ? 'Domitor' : 'Sire', sheet.sire, 'sire')
  if (isVampire && (sheet.embraced || sheet.born)) add('Embraced', [sheet.embraced, sheet.born && `(Born ${sheet.born})`].filter(Boolean).join(' '), 'embraced')
  else if (!isVampire && sheet.born) add('Born', sheet.born, 'born')
  add('Ambition', sheet.ambition, 'ambition')
  add('Convictions', sheet.convictions.map(c => c.conviction).join('; '))
  add('Touchstones', sheet.convictions.filter(c => c.touchstone).map(c => c.touchstone).join('; '))
  if (supernatural) add('Humanity', sheet.humanity, 'humanity')
  if (isVampire) {
    add('Generation', sheet.generation, 'generation')
    if (sheet.charType === 'vampire') add('Blood Potency', sheet.bloodPotency, 'bloodPotency')
  }
  if (sheet.hunter) {
    add('Creed', sheet.hunter.creed, 'hunter.creed')
    add('Desperation', sheet.hunter.desperation, 'hunter.desperation')
    add('Danger', sheet.hunter.danger, 'hunter.danger')
  }
  if (sheet.werewolf) {
    add('Auspice', sheet.werewolf.auspice, 'werewolf.auspice')
    add('Tribe', sheet.werewolf.tribe, 'werewolf.tribe')
    add('Rage', sheet.werewolf.rage, 'werewolf.rage')
    add('Renown', `Glory ${sheet.werewolf.renown.glory}, Honor ${sheet.werewolf.renown.honor}, Wisdom ${sheet.werewolf.renown.wisdom}`)
  }

  const attrs = groupByType(vocab.attributes)
  add('Attributes', ['physical', 'social', 'mental'].map(g => attrs[g].map(a => `${a.name} ${sheet.attributes[a.id] ?? 1}`).join(', ')).filter(Boolean).join('; '))
  add('Secondary Attributes', `Health ${sheet.health}, Willpower ${sheet.willpower}`)
  const skills = groupByType(vocab.skills)
  const skill = s => { const v = sheet.skills[s.id]; return `${s.name}${v.specialties.length ? ` (${v.specialties.join(', ')})` : ''} ${v.value}` }
  add('Skills', ['physical', 'social', 'mental'].map(g => skills[g].filter(s => sheet.skills[s.id]).map(skill).join(', ')).filter(Boolean).join('; '))
  add('Disciplines', [...sheet.disciplines].sort((a, b) => nameOf(vocab.disciplines, a.discipline).localeCompare(nameOf(vocab.disciplines, b.discipline))).map(d => `${nameOf(vocab.disciplines, d.discipline)} ${d.dots}`).join(', '))
  add('Edges', sheet.edges.map(e => `${nameOf(vocab.edges, e.edge)} ${e.dots}`).join(', '))
  add('Gifts', sheet.gifts.map(g => `${nameOf(vocab.gifts, g.gift)} ${g.dots}`).join(', '))
  return lines
}

/** One-line summary for previews. */
export function summarizeSheet (sheet) {
  const bits = [CHAR_TYPES[sheet.charType]]
  if (sheet.clan) bits.push(sheet.clan)
  if (sheet.generation) bits.push(`${sheet.generation} generation`)
  if (sheet.charType === 'vampire') bits.push(`Blood Potency ${sheet.bloodPotency}`)
  if (sheet.hunter?.creed) bits.push(sheet.hunter.creed)
  if (sheet.werewolf?.tribe) bits.push(sheet.werewolf.tribe)
  bits.push(`Health ${sheet.health}`, `Willpower ${sheet.willpower}`)
  return bits.join(' · ')
}
