/**
 * VtM Chronicle Suite — Forge: SPC specs
 *
 * Pure logic, no Foundry calls: repairs whatever the AI returned for a
 * Storyteller character against wod5e's real SPC shape (standard pools,
 * exceptional pools, general difficulty, and — for vampires and ghouls —
 * Disciplines with named powers), so the builder only sees a clean spec.
 * Ported in spirit from the DnD Bestiary module's spec.js.
 */

import { normalizeItem, cleanName, splitLumpedGear } from './spec-item.js'

export const SPC_TYPES = { mortal: 'Mortal', ghoul: 'Ghoul', vampire: 'Vampire', hunter: 'Hunter', werewolf: 'Werewolf' }

const RENOWN = ['glory', 'honor', 'wisdom']

/**
 * THREAT-TIER BENCHMARKS — the one place to tune how tough each tier is.
 * These are approximations of V5's Storyteller-character guidance, not
 * quoted from the book: adjust the ranges here (or add house rules to the
 * "Rules for the AI" memory section) to match your table. They feed both
 * the AI prompt and the defaults used when the AI omits a number.
 */
export const TIER_GUIDE = {
  minor: { label: 'Minor (bystander, thug)', standard: [2, 3], exceptional: [4, 5], health: [4, 5], willpower: [2, 4], normal: [2, 3], strongest: [3, 4] },
  competent: { label: 'Competent (professional, fledgling)', standard: [3, 4], exceptional: [5, 6], health: [5, 6], willpower: [3, 5], normal: [3, 4], strongest: [4, 5] },
  dangerous: { label: 'Dangerous (veteran, ancilla)', standard: [4, 5], exceptional: [6, 8], health: [6, 8], willpower: [5, 7], normal: [4, 5], strongest: [5, 6] },
  elite: { label: 'Elite (elder, master)', standard: [5, 7], exceptional: [8, 10], health: [8, 10], willpower: [6, 8], normal: [5, 6], strongest: [6, 8] }
}

const mid = ([lo, hi]) => Math.round((lo + hi) / 2)

const str = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max))
const list = v => (Array.isArray(v) ? v : v ? [v] : [])
const strings = v => list(v).map(x => str(x, 300)).filter(Boolean)
const int = (v, min, max, fallback) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && v !== '' && v !== null ? Math.min(max, Math.max(min, n)) : fallback
}

/** 10 -> "10th", 12 -> "12th", 13 -> "13th", 21 -> "21st". A non-numeric string is kept as written. */
export function ordinal (v) {
  const n = Number(String(v).replace(/[^\d]/g, ''))
  if (!Number.isFinite(n) || n <= 0) return str(v, 20)
  const s = ['th', 'st', 'nd', 'rd']
  const r = n % 100
  return `${n}${s[(r - 20) % 10] || s[r] || s[0]}`
}

/**
 * Disciplines the AI listed, as [{ discipline, dots, powers }] — registry keys only; the same
 * Discipline listed twice keeps its highest dots and merges powers. Shared with full profiles.
 */
export function normalizeDisciplines (rawList, vocab, warnings) {
  const byId = new Map()
  for (const d of list(rawList)) {
    const id = vocab.resolveDiscipline(d?.discipline ?? d?.name)
    if (!id) {
      if (d?.discipline || d?.name) warnings.push(`Dropped "${str(d.discipline ?? d.name, 40)}" — not a Discipline in this world.`)
      continue
    }
    const entry = byId.get(id) ?? { discipline: id, dots: 0, powers: [] }
    entry.dots = Math.max(entry.dots, int(d?.dots ?? d?.value ?? d?.rating, 0, 5, 1))
    for (const p of list(d?.powers)) {
      const power = normalizeItem(typeof p === 'string' ? { name: p } : p, vocab, { forceKind: 'power', discipline: id })
      if (!entry.powers.some(x => x.name.toLowerCase() === power.name.toLowerCase())) entry.powers.push(power)
    }
    byId.set(id, entry)
  }
  return [...byId.values()].sort((a, b) => b.dots - a.dots)
}

/**
 * Hunter's Edges and Werewolf's Gifts have the exact same category/dots/named-abilities shape as
 * Disciplines, but neither carries a rollable dice pool of their own in wod5e's data model the way a
 * Discipline power nominally does — their mechanics are plain rules text, same as how Forge already
 * writes a vampire power's Test/Resistance line into prose rather than a structured pool (see
 * build-item.js's powerDescription). So these stay lighter than normalizeItem's power shape:
 * no amalgam/prerequisite/tag/range/conditions/risk/duration, none of which apply to either splat.
 */
function normalizePerk (raw) {
  return {
    name: cleanName(raw?.name) || 'Unnamed Perk',
    description: str(raw?.description ?? raw?.text ?? raw?.system, 1500)
  }
}

function normalizeGiftPower (raw) {
  const renown = str(raw?.renown, 20).toLowerCase()
  return {
    name: cleanName(raw?.name) || 'Unnamed Gift',
    level: int(raw?.level, 1, 5, 1),
    cost: int(raw?.cost ?? raw?.rage, 0, 5, 0),
    willpowerCost: int(raw?.willpowerCost ?? raw?.willpower, 0, 5, 0),
    renown: RENOWN.includes(renown) ? renown : 'glory',
    description: str(raw?.description ?? raw?.text ?? raw?.system, 2000)
  }
}

/** Hunter's Edges the AI listed, as [{ edge, dots, perks }] — registry category keys only. */
export function normalizeEdges (rawList, vocab, warnings) {
  const byId = new Map()
  for (const e of list(rawList)) {
    const id = vocab.resolveEdge(e?.edge ?? e?.category ?? e?.name)
    if (!id) {
      if (e?.edge || e?.category || e?.name) warnings.push(`Dropped "${str(e.edge ?? e.category ?? e.name, 40)}" — not a Hunter Edge category in this world.`)
      continue
    }
    const entry = byId.get(id) ?? { edge: id, dots: 0, perks: [] }
    entry.dots = Math.max(entry.dots, int(e?.dots ?? e?.value ?? e?.rating, 0, 5, 1))
    for (const p of list(e?.perks)) {
      const perk = normalizePerk(typeof p === 'string' ? { name: p } : p)
      if (!entry.perks.some(x => x.name.toLowerCase() === perk.name.toLowerCase())) entry.perks.push(perk)
    }
    byId.set(id, entry)
  }
  return [...byId.values()].sort((a, b) => b.dots - a.dots)
}

/** Werewolf's Gifts the AI listed, as [{ gift, dots, powers }] — registry category keys only. */
export function normalizeGifts (rawList, vocab, warnings) {
  const byId = new Map()
  for (const g of list(rawList)) {
    const id = vocab.resolveGift(g?.gift ?? g?.category ?? g?.name)
    if (!id) {
      if (g?.gift || g?.category || g?.name) warnings.push(`Dropped "${str(g.gift ?? g.category ?? g.name, 40)}" — not a Werewolf Gift category in this world.`)
      continue
    }
    const entry = byId.get(id) ?? { gift: id, dots: 0, powers: [] }
    entry.dots = Math.max(entry.dots, int(g?.dots ?? g?.value ?? g?.rating, 0, 5, 1))
    for (const p of list(g?.powers)) {
      const power = normalizeGiftPower(typeof p === 'string' ? { name: p } : p)
      if (!entry.powers.some(x => x.name.toLowerCase() === power.name.toLowerCase())) entry.powers.push(power)
    }
    byId.set(id, entry)
  }
  return [...byId.values()].sort((a, b) => b.dots - a.dots)
}

/**
 * Clean up whatever the AI returned into the shape everything else relies on.
 * `spcType`, when given (the Storyteller's own dropdown choice, not "Any"), wins outright over
 * whatever the AI echoed back — exactly like normalizeSheet's `charType` already does for full
 * profiles. Without it (or "Any"), the AI's own choice is trusted as before.
 */
export function normalizeSpc (raw, vocab, { spcType: askedType } = {}) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return an SPC.")
  const warnings = []

  const asked = str(askedType).toLowerCase()
  const said = str(raw.spcType ?? raw.type).toLowerCase()
  const spcType = SPC_TYPES[asked] ? asked : (SPC_TYPES[said] ? said : 'mortal')
  const tier = TIER_GUIDE[str(raw.tier).toLowerCase()] ? str(raw.tier).toLowerCase() : 'competent'
  const g = TIER_GUIDE[tier]
  const isVampireType = spcType === 'vampire' || spcType === 'ghoul'
  const isHunter = spcType === 'hunter'
  const isWerewolf = spcType === 'werewolf'

  const sp = raw.standardPools ?? raw.standard ?? {}
  const standardPools = Object.fromEntries(['physical', 'social', 'mental'].map(k => [k, int(sp[k], 0, 12, mid(g.standard))]))

  // Exceptional pools: registry skills only; a skill listed twice keeps its highest value
  const exceptional = new Map()
  for (const e of list(raw.exceptionalPools ?? raw.exceptional)) {
    const skill = vocab.resolveSkill(e?.skill ?? e?.name)
    if (!skill) {
      if (e?.skill || e?.name) warnings.push(`Dropped an exceptional pool for "${str(e.skill ?? e.name, 40)}" — not a skill in this world.`)
      continue
    }
    exceptional.set(skill, Math.max(exceptional.get(skill) ?? 0, int(e?.value, 0, 14, mid(g.exceptional))))
  }

  const gd = raw.generalDifficulty ?? {}
  const spec = {
    name: str(raw.name, 80) || 'Unnamed SPC',
    title: str(raw.title, 120),
    summary: str(raw.summary, 400),
    spcType,
    tier,
    standardPools,
    exceptionalPools: [...exceptional].map(([skill, value]) => ({ skill, value })).sort((a, b) => b.value - a.value),
    generalDifficulty: { normal: int(gd.normal, 0, 10, mid(g.normal)), strongest: int(gd.strongest, 0, 12, mid(g.strongest)) },
    health: int(raw.health?.max ?? raw.health, 1, 15, mid(g.health)),
    willpower: int(raw.willpower?.max ?? raw.willpower, 1, 10, mid(g.willpower)),
    vampire: null,
    disciplines: [],
    hunter: null,
    edges: [],
    werewolf: null,
    gifts: [],
    traits: list(raw.traits).slice(0, 8).map(t => ({
      name: str(t?.name, 80) || 'Trait',
      dice: int(t?.dice, 0, 14, 0),
      text: str(t?.text ?? t?.description, 1500)
    })),
    features: [],
    gear: [],
    bio: {
      concept: str(raw.bio?.concept ?? raw.concept, 200),
      ambition: str(raw.bio?.ambition, 300),
      desire: str(raw.bio?.desire, 300),
      appearance: str(raw.bio?.appearance),
      personality: str(raw.bio?.personality),
      history: str(raw.bio?.history),
      secrets: str(raw.bio?.secrets),
      hooks: strings(raw.bio?.hooks).slice(0, 8)
    },
    warnings
  }

  if (isVampireType) {
    const v = raw.vampire ?? {}
    spec.vampire = {
      clan: str(v.clan, 60),
      generation: ordinal(v.generation ?? ''),
      bloodPotency: spcType === 'vampire' ? int(v.bloodPotency, 0, 10, 1) : 0,
      hunger: int(v.hunger, 0, 5, 1),
      humanity: int(v.humanity, 0, 10, 7),
      predatorType: str(v.predatorType, 60),
      sire: str(v.sire, 80)
    }
    spec.disciplines = normalizeDisciplines(raw.disciplines, vocab, warnings)
  } else if (isHunter) {
    const h = raw.hunter ?? {}
    // Creed is flavor only, never a mechanical item: wod5e excludes the `creed` Item type from the
    // `spc` actor type outright (it's a full-profile-only Item, limited one per actor there).
    spec.hunter = {
      creed: str(h.creed, 60),
      drive: str(h.drive, 400),
      desperation: int(h.desperation, 0, 5, 1),
      danger: int(h.danger, 0, 5, 1),
      despair: !!h.despair
    }
    spec.edges = normalizeEdges(raw.edges, vocab, warnings)
  } else if (isWerewolf) {
    const w = raw.werewolf ?? {}
    const r = w.renown ?? {}
    // Auspice/Tribe are flavor only here for the same reason Creed is: excluded from `spc`.
    spec.werewolf = {
      auspice: str(w.auspice, 60),
      tribe: str(w.tribe, 60),
      rage: int(w.rage, 1, 5, 3),
      renown: { glory: int(r.glory, 0, 5, 1), honor: int(r.honor, 0, 5, 1), wisdom: int(r.wisdom, 0, 5, 1) }
    }
    spec.gifts = normalizeGifts(raw.gifts, vocab, warnings)
  }

  spec.features = list(raw.features).slice(0, 12).map(f => normalizeItem(f, vocab, { forceKind: ['merit', 'flaw', 'background'].includes(str(f?.kind).toLowerCase()) ? str(f.kind).toLowerCase() : 'merit' }))
  spec.gear = splitLumpedGear(list(raw.gear ?? raw.equipment)).slice(0, 12).map(x => normalizeItem(typeof x === 'string' ? { name: x } : x, vocab))
    .filter(x => ['weapon', 'armor', 'gear'].includes(x.kind))
  return spec
}

/** A one-line summary of an SPC's mechanics for the preview and roster. */
export function summarizeSpc (spec) {
  const p = spec.standardPools
  const bits = [`${SPC_TYPES[spec.spcType]} · ${TIER_GUIDE[spec.tier].label.split(' (')[0]}`, `pools ${p.physical}/${p.social}/${p.mental}`, `Health ${spec.health}`, `Willpower ${spec.willpower}`]
  if (spec.vampire?.clan) bits.unshift(spec.vampire.clan)
  if (spec.hunter?.creed) bits.unshift(spec.hunter.creed)
  if (spec.werewolf?.tribe) bits.unshift(spec.werewolf.tribe)
  return bits.join(' · ')
}
