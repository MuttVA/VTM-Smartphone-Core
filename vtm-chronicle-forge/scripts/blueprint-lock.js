/**
 * VtM Chronicle Suite — Forge: locked mechanics from a character blueprint (0.44.0)
 *
 * Pure logic, no Foundry calls, so it is checked in Node.
 *
 * A blueprint in "exact" mode carries mechanics in the same JSON shape the AI
 * returns (the Profile tab's character sheet, or the Create tab's SPC). Every
 * value it supplies is LOCKED: the AI still writes whatever is missing, but
 * its reply is merged so each locked value wins (mergeLocked), BEFORE the
 * Forge's own normalizer runs. Afterwards lockConflicts() compares the
 * finished, normalized sheet against every locked value and reports anything
 * that still differs (a skill this world doesn't have, a Clan on a mortal, a
 * Health that doesn't match Stamina + 3...). Nothing is silently changed: a
 * conflict is shown in the preview and must be acknowledged before Create.
 *
 * Lists (Disciplines, Advantages, Flaws, gear...) are locked entry by entry:
 * a locked entry replaces the AI's entry with the same key and is added if the
 * AI left it out. A list named in `closed` holds ONLY the locked entries.
 */

import { splitLumpedGear } from './spec-item.js'

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const list = v => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v])
const lower = s => String(s ?? '').trim().toLowerCase()
const nameKey = e => lower(typeof e === 'string' ? e : e?.name ?? e?.label)

/** { physical: { strength: 2 } } or [{ attribute, value }] or { strength: 2 } -> [[key, value]]. */
function entries (raw, keyField) {
  if (Array.isArray(raw)) return raw.map(x => [x?.[keyField] ?? x?.name, x])
  const out = []
  for (const [k, v] of Object.entries(raw ?? {})) {
    const group = ['physical', 'social', 'mental'].includes(k.toLowerCase()) && isObj(v) && !('value' in v)
    if (group) out.push(...entries(v, keyField))
    else out.push([k, v])
  }
  return out
}

const resolver = (vocab, fn) => k => { try { return vocab?.[fn]?.(k) || '' } catch { return '' } }

/** How each part of a sheet / an SPC is merged. Anything not listed is a single value. */
export const SHEET_SCHEMA = {
  attributes: { kind: 'map', resolve: 'resolveAttribute', field: 'attribute' },
  skills: { kind: 'map', resolve: 'resolveSkill', field: 'skill' },
  disciplines: { kind: 'list', resolve: 'resolveDiscipline', field: 'discipline', dots: true },
  edges: { kind: 'list', resolve: 'resolveEdge', field: 'edge', dots: true },
  gifts: { kind: 'list', resolve: 'resolveGift', field: 'gift', dots: true },
  advantages: { kind: 'list', alias: 'merits', points: true },
  flaws: { kind: 'list', points: true },
  convictions: { kind: 'list', key: e => lower(typeof e === 'string' ? e : e?.conviction ?? e?.text) },
  equipment: { kind: 'list', alias: 'gear' },
  distinctions: { kind: 'list', key: e => lower(e) },
  dicePools: { kind: 'list' },
  hunter: { kind: 'object' },
  werewolf: { kind: 'object' },
  // derived by the Forge (Health = Stamina + 3, Willpower = Composure + Resolve): checked, never merged
  health: { kind: 'derived', from: s => (s.attributes?.stamina ?? 1) + 3, how: 'Stamina + 3' },
  willpower: { kind: 'derived', from: s => (s.attributes?.composure ?? 1) + (s.attributes?.resolve ?? 1), how: 'Composure + Resolve' }
}

export const SPC_SCHEMA = {
  standardPools: { kind: 'object' },
  generalDifficulty: { kind: 'object' },
  exceptionalPools: { kind: 'list', resolve: 'resolveSkill', field: 'skill', value: true },
  disciplines: { kind: 'list', resolve: 'resolveDiscipline', field: 'discipline', dots: true },
  edges: { kind: 'list', resolve: 'resolveEdge', field: 'edge', dots: true },
  gifts: { kind: 'list', resolve: 'resolveGift', field: 'gift', dots: true },
  traits: { kind: 'list' },
  features: { kind: 'list', points: true },
  gear: { kind: 'list' },
  vampire: { kind: 'object' },
  hunter: { kind: 'object' },
  werewolf: { kind: 'object' },
  bio: { kind: 'object' }
}

/** Keys the form controls (type, tier) and bookkeeping, never locked from the mechanics block. */
const FORM_KEYS = new Set(['charType', 'type', 'spcType', 'powerTier', 'tier', 'warnings', 'actorType', 'ageClass'])

const listKey = (spec, vocab) => {
  if (spec.key) return spec.key
  if (spec.resolve) {
    const r = resolver(vocab, spec.resolve)
    return e => (typeof e === 'string' ? r(e) : r(e?.[spec.field] ?? e?.name)) || `?${lower(typeof e === 'string' ? e : e?.[spec.field] ?? e?.name)}`
  }
  return nameKey
}

function mergeObject (ai, locked) {
  const out = { ...(isObj(ai) ? ai : {}) }
  for (const [k, v] of Object.entries(locked ?? {})) out[k] = isObj(v) && isObj(out[k]) ? mergeObject(out[k], v) : v
  return out
}

const blank = v => v == null || v === '' || (Array.isArray(v) && !v.length)

/**
 * 0.51.0: one locked list entry laid over the AI's entry with the same key. Every value the
 * blueprint gives still wins, but what it leaves out or blank (a Discipline's powers, a
 * Background's source and description, a gear item's details) is taken from the AI instead of
 * being dropped. Before this a locked "Presence 5" with no powers stayed powerless even when the
 * AI picked five. A locked powers list keeps exactly its own powers, each with the AI's details.
 */
export function mergeEntry (ai, locked) {
  if (!isObj(locked)) return isObj(ai) && typeof locked === 'string' && nameKey(ai) === nameKey(locked) ? ai : locked
  if (!isObj(ai)) return locked
  const out = { ...ai }
  for (const [k, v] of Object.entries(locked)) {
    if (blank(v) && !blank(ai[k])) continue
    if ((k === 'powers' || k === 'perks') && Array.isArray(v)) {
      const byName = new Map(list(ai[k]).filter(isObj).map(p => [nameKey(p), p]))
      out[k] = v.map(p => mergeEntry(byName.get(nameKey(p)), p))
      continue
    }
    out[k] = v
  }
  const dots = Number(locked.dots ?? locked.value ?? locked.rating)
  for (const k of ['powers', 'perks']) {
    if (blank(locked[k]) && Array.isArray(out[k]) && Number.isFinite(dots)) out[k] = out[k].filter(p => !isObj(p) || !(Number(p.level) > dots))
  }
  return out
}

/**
 * The AI's raw reply with every locked value written over it. `closed`: list/map keys that hold only
 * the locked entries. Returns a new object; neither input is changed.
 */
export function mergeLocked (aiRaw, lockedRaw, schema, vocab, { closed = [] } = {}) {
  const out = { ...(isObj(aiRaw) ? aiRaw : {}) }
  const shut = new Set(closed)
  for (const [k0, v] of Object.entries(lockedRaw ?? {})) {
    if (FORM_KEYS.has(k0) || v === undefined) continue
    const k = Object.keys(schema).find(s => s === k0 || schema[s].alias === k0) ?? k0
    const spec = schema[k]
    if (!spec) { out[k] = v; continue }
    if (spec.kind === 'derived') continue
    if (spec.kind === 'object') { out[k] = mergeObject(out[k], v); continue }
    const aiVal = out[k] ?? (spec.alias ? out[spec.alias] : undefined)
    if (spec.alias) delete out[spec.alias]
    if (spec.kind === 'map') {
      const r = resolver(vocab, spec.resolve)
      const map = {}
      if (!shut.has(k)) for (const [key, val] of entries(aiVal, spec.field)) map[r(key) || key] = val
      for (const [key, val] of entries(v, spec.field)) map[r(key) || key] = val
      out[k] = map
      continue
    }
    // list
    const keyOf = listKey(spec, vocab)
    const lockedList = k === 'equipment' || k === 'gear' ? splitLumpedGear(list(v)) : list(v)
    const lockedKeys = new Set(lockedList.map(keyOf))
    const kept = shut.has(k) ? [] : list(aiVal).filter(e => !lockedKeys.has(keyOf(e)))
    const aiByKey = new Map(list(aiVal).map(e => [keyOf(e), e]))
    out[k] = [...kept, ...lockedList.map(e => mergeEntry(aiByKey.get(keyOf(e)), e))]
  }
  for (const k of shut) {
    if (lockedRaw?.[k] !== undefined || (schema[k]?.alias && lockedRaw?.[schema[k].alias] !== undefined)) continue
    // closed but nothing supplied: it holds nothing
    if (schema[k]?.kind === 'list') out[k] = []
    if (schema[k]?.kind === 'map') out[k] = {}
  }
  return out
}

const sameScalar = (key, want, got) => {
  if (typeof got === 'number' || typeof got === 'boolean') return String(Number(want)) === String(Number(got)) || String(want) === String(got)
  if (key === 'generation') return String(want).replace(/\D/g, '') === String(got).replace(/\D/g, '')
  return lower(want) === lower(got)
}
const show = v => (v === '' || v == null ? '(nothing)' : isObj(v) || Array.isArray(v) ? JSON.stringify(v).slice(0, 80) : String(v))
const LABELS = { bloodPotency: 'Blood Potency', predatorType: 'Predator Type', apparentAge: 'Apparent age', actualAge: 'Actual age', generalDifficulty: 'General difficulty', standardPools: 'Standard pools' }
const label = path => path.split('.').map(p => LABELS[p] ?? (p[0]?.toUpperCase() + p.slice(1))).join(' › ')

function objectConflicts (path, want, got, out) {
  for (const [k, v] of Object.entries(want ?? {})) {
    const p = `${path}.${k}`
    const g = isObj(got) ? got[k] : undefined
    if (isObj(v)) objectConflicts(p, v, g, out)
    else if (Array.isArray(v)) { if (JSON.stringify(v.map(lower)) !== JSON.stringify(list(g).map(lower))) out.push(`${label(p)} is locked as ${show(v)}, but the sheet has ${show(g)}.`) } else if (!sameScalar(k, v, g)) out.push(g === '' || g == null ? `${label(p)} is locked as "${show(v)}", but this character type doesn't use it, so it would be left off.` : `${label(p)} is locked as ${show(v)}, but the sheet has ${show(g)}.`)
  }
}

/**
 * Every locked value the finished (normalized) sheet or SPC doesn't carry exactly, as plain sentences.
 * An empty list means every lock held.
 */
export function lockConflicts (final, lockedRaw, schema, vocab, { closed = [] } = {}) {
  const out = []
  if (!final || !lockedRaw) return out
  for (const [k0, v] of Object.entries(lockedRaw)) {
    if (FORM_KEYS.has(k0) || v === undefined) continue
    const k = Object.keys(schema).find(s => s === k0 || schema[s].alias === k0) ?? k0
    const spec = schema[k]
    const got = final[k]
    if (!spec) {
      if (isObj(v)) objectConflicts(k, v, got, out)
      else if (!sameScalar(k, v, got)) out.push(got === '' || got == null ? `${label(k)} is locked as "${show(v)}", but this character type doesn't use it, so it would be left off.` : `${label(k)} is locked as ${show(v)}, but the sheet has ${show(got)}.`)
      continue
    }
    if (spec.kind === 'derived') {
      const derived = spec.from(final)
      if (Number(v) !== derived) out.push(`${label(k)} is given as ${show(v)}, but the Forge derives it as ${spec.how} = ${derived}. Change the Attributes to match, or accept ${derived}.`)
      continue
    }
    if (spec.kind === 'object') { objectConflicts(k, v, got, out); continue }
    if (spec.kind === 'map') {
      const r = resolver(vocab, spec.resolve)
      for (const [key, val] of entries(v, spec.field)) {
        const id = r(key)
        if (!id) { out.push(`"${key}" is locked in ${label(k)}, but it isn't one this world has, so it would be dropped.`); continue }
        const want = isObj(val) ? val.value : val
        const have = got?.[id]
        const haveN = isObj(have) ? have.value : have
        if (Number(want) !== Number(haveN ?? 0)) out.push(`${label(k)} › ${key} is locked at ${want}, but the sheet has ${haveN ?? 0}.`)
        const specs = isObj(val) ? list(val.specialties ?? val.specialty) : []
        for (const sp of specs) if (!list(have?.specialties).some(x => lower(x) === lower(sp))) out.push(`${key}'s locked specialty "${sp}" is missing.`)
      }
      continue
    }
    // list
    const keyOf = listKey(spec, vocab)
    const finals = list(got)
    for (const e of (k === 'equipment' || k === 'gear' ? splitLumpedGear(list(v)) : list(v))) {
      const key = keyOf(e)
      const name = typeof e === 'string' ? e : e?.[spec.field] ?? e?.name ?? e?.conviction ?? e?.label ?? key
      if (key.startsWith('?')) { out.push(`"${name}" is locked in ${label(k)}, but it isn't one this world has, so it would be dropped.`); continue }
      const f = finals.find(x => keyOf(x) === key)
      if (!f) { out.push(`"${name}" is locked in ${label(k)}, but it isn't on the sheet.`); continue }
      if (spec.dots && isObj(e) && (e.dots ?? e.value ?? e.rating) != null && Number(e.dots ?? e.value ?? e.rating) !== Number(f.dots)) out.push(`${name} is locked at ${e.dots ?? e.value ?? e.rating} dots, but the sheet has ${f.dots}.`)
      if (spec.value && isObj(e) && e.value != null && Number(e.value) !== Number(f.value)) out.push(`${name} is locked at ${e.value}, but the sheet has ${f.value}.`)
      if (spec.points && isObj(e) && e.points != null && Number(e.points) !== Number(f.points)) out.push(`${name} is locked at ${e.points} points, but the sheet has ${f.points}.`)
      if (spec.dots && isObj(e)) {
        const have = list(f.powers ?? f.perks).map(p => lower(p?.name ?? p))
        for (const p of list(e.powers ?? e.perks)) if (!have.includes(lower(p?.name ?? p))) out.push(`${name}'s locked power "${p?.name ?? p}" isn't on the sheet.`)
      }
    }
    if (closed.includes(k)) {
      const lockedKeys = new Set(list(v).map(keyOf))
      for (const f of finals) if (!lockedKeys.has(keyOf(f))) out.push(`${label(k)} is closed to the locked entries, but the sheet also has "${f?.[spec.field] ?? f?.name ?? keyOf(f)}".`)
    }
  }
  return [...new Set(out)]
}

/**
 * Whether a locked Profile sheet is complete enough to skip the AI's sheet step: every Attribute of
 * this world given, and at least one Skill. (The blueprint can also say `complete: false` to force it.)
 */
export function sheetIsComplete (lockedRaw, vocab) {
  if (!isObj(lockedRaw)) return false
  const r = resolver(vocab, 'resolveAttribute')
  const got = new Set(entries(lockedRaw.attributes, 'attribute').map(([k]) => r(k)).filter(Boolean))
  const all = (vocab?.attributes ?? []).map(a => a.id)
  return all.length > 0 && all.every(id => got.has(id)) && entries(lockedRaw.skills, 'skill').length > 0
}

const lumped = name => String(name ?? '').replace(/\.$/, '').split(/\s*(?:,|;|\band\b|&)\s*/i).filter(x => x.trim()).length >= 3

/**
 * 0.51.0: what a "complete" locked sheet still leaves for the AI to write: Disciplines (Edges,
 * Gifts) with dots but no powers, Merits/Backgrounds/Flaws with no source or description, gear
 * written as one long list. A complete sheet with gaps still goes through the AI's
 * sheet step (every locked value enforced afterwards), instead of being used bare. Pure.
 */
export function sheetGaps (lockedRaw) {
  if (!isObj(lockedRaw)) return []
  const out = []
  for (const k of ['disciplines', 'edges', 'gifts']) {
    const bare = list(lockedRaw[k]).filter(d => isObj(d) && Number(d.dots ?? d.value ?? d.rating ?? 0) > 0 && blank(d.powers ?? d.perks))
    if (bare.length) out.push(`${bare.length} ${k === 'edges' ? 'Edge' : k === 'gifts' ? 'Gift' : 'Discipline'}${bare.length === 1 ? '' : 's'} with dots but no powers`)
  }
  const feats = [...list(lockedRaw.advantages ?? lockedRaw.merits), ...list(lockedRaw.flaws)]
  const thin = feats.filter(f => typeof f === 'string' || (isObj(f) && blank(f.description ?? f.text) && blank(f.source ?? f.consequence)))
  if (thin.length) out.push(`${thin.length} Merit${thin.length === 1 ? '' : 's'}, Background${thin.length === 1 ? '' : 's'} or Flaw${thin.length === 1 ? '' : 's'} with no detail`)
  const gear = list(lockedRaw.equipment ?? lockedRaw.gear)
  if (gear.some(g => lumped(typeof g === 'string' ? g : g?.name))) out.push('gear written as one long list')
  if (!blank(gear) && gear.every(g => typeof g === 'string' || blank(g?.description ?? g?.text))) out.push('gear with no descriptions')
  return out
}

/** How many values a locked block fixes (for the import preview). */
export function lockCount (lockedRaw) {
  let n = 0
  for (const [k, v] of Object.entries(lockedRaw ?? {})) {
    if (FORM_KEYS.has(k) || v === undefined) continue
    if (Array.isArray(v)) n += v.length
    else if (isObj(v)) n += Object.keys(v).length
    else n++
  }
  return n
}

/** The locked block as text for the AI's request, so it writes around the fixed values. */
export function lockedText (lockedRaw, { closed = [], what = 'sheet' } = {}) {
  const shown = Object.fromEntries(Object.entries(lockedRaw ?? {}).filter(([k]) => !FORM_KEYS.has(k)))
  if (!Object.keys(shown).length) return ''
  return [
    `LOCKED MECHANICS (from the Storyteller's blueprint; these values are fixed and will be enforced on the ${what} whatever you write, so reproduce them exactly and build everything else to fit them)`,
    JSON.stringify(shown, null, 1),
    closed.length ? `These lists hold ONLY the locked entries; add nothing else to them: ${closed.join(', ')}.` : 'Fill in everything not locked yourself, consistent with the locked values.',
    'Where a locked Discipline, Edge or Gift lists no powers, choose its powers yourself (one per dot, none above its dots). Where a locked Merit, Background or Flaw has no source, consequence or description, write them. Write each piece of gear as its own entry with a description.'
  ].join('\n')
}
