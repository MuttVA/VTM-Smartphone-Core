/**
 * VtM Chronicle Suite — Forge: click-to-edit stat block
 *
 * Pure logic, no Foundry calls. The Profile tab shows the stat block with each
 * value clickable, so the Storyteller can change one Attribute, Skill,
 * Discipline, Generation or Blood Potency without asking the AI to revise the
 * whole character. An edit becomes a small patch in the same raw shape the AI
 * writes, merged with mergePatch and run back through normalizeSheet, so
 * Health and Willpower are still derived and every check still applies.
 */

import { groupByType } from './vocab.js'

const HAS_DISCIPLINES = ['vampire', 'thinblood', 'ghoul']
const nameOf = (list, id) => list.find(x => x.id === id)?.name ?? id

/** Plain fields: [path, label, kind, min, max]. kind 'int' is a whole number, 'text' free text. */
const SCALARS = {
  sire: ['Sire', 'text'],
  embraced: ['Embraced', 'text'],
  born: ['Born', 'text'],
  ambition: ['Ambition', 'text'],
  desire: ['Desire', 'text'],
  clan: ['Clan', 'text'],
  predatorType: ['Predator Type', 'text'],
  humanity: ['Humanity', 'int', 0, 10],
  generation: ['Generation', 'int', 3, 16],
  bloodPotency: ['Blood Potency', 'int', 0, 10],
  'hunter.creed': ['Creed', 'text'],
  'hunter.desperation': ['Desperation', 'int', 0, 5],
  'hunter.danger': ['Danger', 'int', 0, 5],
  'werewolf.auspice': ['Auspice', 'text'],
  'werewolf.tribe': ['Tribe', 'text'],
  'werewolf.rage': ['Rage', 'int', 1, 5]
}

/** What a field shows now, as the text an edit box starts with. */
export function statValue (sheet, path) {
  const [group, id] = path.split('.')
  if (group === 'attributes') return String(sheet.attributes[id] ?? 1)
  if (group === 'skills') {
    const s = sheet.skills[id]
    return s ? `${s.value}${s.specialties.length ? ` (${s.specialties.join(', ')})` : ''}` : '0'
  }
  if (group === 'disciplines') return String(sheet.disciplines.find(d => d.discipline === id)?.dots ?? 0)
  if (group === 'edges') return String(sheet.edges.find(e => e.edge === id)?.dots ?? 0)
  if (group === 'gifts') return String(sheet.gifts.find(g => g.gift === id)?.dots ?? 0)
  if (group === 'hunter' || group === 'werewolf') return String(sheet[group]?.[id] ?? '')
  if (path === 'generation') return String(sheet.generation ?? '').replace(/[^\d]/g, '')
  return String(sheet[path] ?? '')
}

/** The label a field is shown under, for notes ("Strength", "Brawl", "Blood Potency"). */
export function statLabel (path, vocab) {
  const [group, id] = path.split('.')
  if (group === 'attributes') return nameOf(vocab.attributes, id)
  if (group === 'skills') return nameOf(vocab.skills, id)
  if (group === 'disciplines') return nameOf(vocab.disciplines, id)
  if (group === 'edges') return nameOf(vocab.edges, id)
  if (group === 'gifts') return nameOf(vocab.gifts, id)
  return SCALARS[path]?.[0] ?? path
}

function wholeNumber (input, min, max, label) {
  const m = String(input ?? '').match(/-?\d+/)
  const n = m ? Number(m[0]) : NaN
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`)
  return n
}

/** "3 (Grappling, Boxing)", "Grappling, Boxing 3" or "3" -> { value, specialties }. */
export function parseSkill (input) {
  const text = String(input ?? '').trim()
  const m = text.match(/\d+/)
  if (!m) throw new Error('Give the Skill a number of dots from 0 to 5, optionally with specialties in brackets, e.g. 3 (Grappling).')
  const value = Number(m[0])
  if (value < 0 || value > 5) throw new Error('A Skill has 0 to 5 dots.')
  const paren = text.match(/\(([^)]*)\)/)
  const rest = paren ? paren[1] : text.replace(m[0], '')
  const specialties = rest.split(/[,;/]/).map(s => s.trim()).filter(Boolean).slice(0, 3)
  return { value, specialties }
}

/** A list section (disciplines, edges, gifts) with one entry's dots changed, in the raw shape the AI writes. */
function listPatch (entries, key, inner, id, dots) {
  const out = entries.map(e => ({ [key]: e[key], dots: e[key] === id ? dots : e.dots, [inner]: e[inner] }))
  if (!out.some(e => e[key] === id) && dots > 0) out.push({ [key]: id, dots, [inner]: [] })
  return out.filter(e => e.dots > 0)
}

/**
 * Turn one edit into a patch for the raw sheet. Returns { patch, label, from, to, note }; throws
 * with a plain message when the value can't be used. The patch merges with mergePatch.
 */
export function statPatch (sheet, path, input, vocab) {
  const [group, id] = path.split('.')
  const label = statLabel(path, vocab)
  const from = statValue(sheet, path)
  let patch
  let to
  if (group === 'attributes') {
    if (!vocab.attributes.some(a => a.id === id)) throw new Error(`"${id}" is not an Attribute in this world.`)
    const n = wholeNumber(input, 1, 5, label)
    patch = { attributes: { [id]: n } }
    to = String(n)
  } else if (group === 'skills') {
    if (!vocab.skills.some(s => s.id === id)) throw new Error(`"${id}" is not a Skill in this world.`)
    const s = parseSkill(input)
    patch = { skills: { [id]: s.value ? { value: s.value, specialties: s.specialties } : null } }
    to = s.value ? `${s.value}${s.specialties.length ? ` (${s.specialties.join(', ')})` : ''}` : 'removed'
  } else if (group === 'disciplines' || group === 'edges' || group === 'gifts') {
    const known = { disciplines: vocab.disciplines, edges: vocab.edges, gifts: vocab.gifts }[group]
    if (!known.some(x => x.id === id)) throw new Error(`"${id}" is not one of this world's ${group}.`)
    const n = wholeNumber(input, 0, 5, label)
    const [key, inner] = { disciplines: ['discipline', 'powers'], edges: ['edge', 'perks'], gifts: ['gift', 'powers'] }[group]
    patch = { [group]: listPatch(sheet[group], key, inner, id, n) }
    to = n ? String(n) : 'removed'
  } else if (SCALARS[path]) {
    const [, kind, min, max] = SCALARS[path]
    const value = kind === 'int' ? wholeNumber(input, min, max, label) : String(input ?? '').trim().slice(0, 300)
    patch = group === 'hunter' || group === 'werewolf' ? { [group]: { [id]: value } } : { [path]: value }
    to = String(value)
  } else {
    throw new Error(`${path} can't be edited here; use Revise.`)
  }
  let note = ''
  if (group === 'disciplines') {
    const d = sheet.disciplines.find(x => x.discipline === id)
    const over = (d?.powers ?? []).filter(p => p.level > Number(to === 'removed' ? 0 : to))
    if (to === 'removed' && d?.powers.length) note = `Its ${d.powers.length} power${d.powers.length === 1 ? ' was' : 's were'} removed with it.`
    else if (over.length) note = `${over.map(p => p.name).join(', ')} ${over.length === 1 ? 'is' : 'are'} now above the Discipline's dots; revise to swap ${over.length === 1 ? 'it' : 'them'}.`
  }
  return { patch, label, from, to, note }
}

/**
 * The stat block as rows of clickable values, in the book's order (see bookStatLines in
 * spec-sheet.js, which prints the same thing as plain text). Each row is
 * { label, items: [{ name, value, path }], add?: { group, options: [[id, name]] } }.
 */
export function statRows (sheet, vocab) {
  const rows = []
  const one = (label, path, value = statValue(sheet, path)) => rows.push({ label, items: [{ name: '', value: value || '—', path }] })
  const supernatural = HAS_DISCIPLINES.includes(sheet.charType)
  const isVampire = sheet.charType === 'vampire' || sheet.charType === 'thinblood'

  if (sheet.charType === 'vampire') one('Clan', 'clan')
  if (supernatural) one(sheet.charType === 'ghoul' ? 'Domitor' : 'Sire', 'sire')
  if (isVampire) rows.push({ label: 'Embraced', items: [{ name: '', value: sheet.embraced || '—', path: 'embraced' }, { name: 'Born', value: sheet.born || '—', path: 'born' }] })
  else one('Born', 'born')
  one('Ambition', 'ambition')
  if (sheet.convictions.length) rows.push({ label: 'Convictions', items: [{ name: '', value: sheet.convictions.map(c => c.conviction).join('; '), path: '' }] })
  if (sheet.convictions.some(c => c.touchstone)) rows.push({ label: 'Touchstones', items: [{ name: '', value: sheet.convictions.filter(c => c.touchstone).map(c => c.touchstone).join('; '), path: '' }] })
  if (supernatural) one('Humanity', 'humanity')
  if (isVampire) {
    rows.push({ label: 'Generation', items: [{ name: '', value: sheet.generation || '—', path: 'generation' }] })
    if (sheet.charType === 'vampire') one('Blood Potency', 'bloodPotency')
  }
  if (sheet.hunter) for (const k of ['creed', 'desperation', 'danger']) one(SCALARS[`hunter.${k}`][0], `hunter.${k}`)
  if (sheet.werewolf) for (const k of ['auspice', 'tribe', 'rage']) one(SCALARS[`werewolf.${k}`][0], `werewolf.${k}`)

  const attrs = groupByType(vocab.attributes)
  rows.push({ label: 'Attributes', groups: ['physical', 'social', 'mental'].map(g => attrs[g].map(a => ({ name: a.name, value: String(sheet.attributes[a.id] ?? 1), path: `attributes.${a.id}` }))) })
  rows.push({ label: 'Secondary Attributes', items: [{ name: 'Health', value: String(sheet.health), path: '' }, { name: 'Willpower', value: String(sheet.willpower), path: '' }] })
  const skills = groupByType(vocab.skills)
  rows.push({
    label: 'Skills',
    groups: ['physical', 'social', 'mental'].map(g => skills[g].filter(s => sheet.skills[s.id]).map(s => ({ name: s.name, value: statValue(sheet, `skills.${s.id}`), path: `skills.${s.id}` }))),
    add: { group: 'skills', options: vocab.skills.filter(s => !sheet.skills[s.id]).map(s => [s.id, s.name]) }
  })
  const dotted = (label, group, key, known) => rows.push({
    label,
    items: sheet[group].map(e => ({ name: nameOf(known, e[key]), value: String(e.dots), path: `${group}.${e[key]}` })),
    add: { group, options: known.filter(k => !sheet[group].some(e => e[key] === k.id)).map(k => [k.id, k.name]) }
  })
  if (supernatural) dotted('Disciplines', 'disciplines', 'discipline', vocab.disciplines)
  if (sheet.charType === 'hunter') dotted('Edges', 'edges', 'edge', vocab.edges)
  if (sheet.charType === 'werewolf') dotted('Gifts', 'gifts', 'gift', vocab.gifts)
  return rows
}
