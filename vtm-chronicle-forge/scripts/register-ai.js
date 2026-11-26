/**
 * VtM Chronicle Suite — Forge: the Register's writer (pure logic)
 *
 * 0.40.0. Generate an organization, Flesh one out, or Regenerate one, the
 * way the Athenaeum's Organizations register does (1.53.0 to 1.59.0), for a
 * Kindred chronicle: the prompts, the check a draft goes through before it is
 * shown, the duplicate check, the old-against-new rows the Storyteller ticks,
 * the ties to consider (so a newer organization is weighed like an old one),
 * the ties that are not returned, a new member's request, and the likely
 * match for something that could be adopted. Nothing is written by anything
 * here; register-world.js and register-tab.js do that on a click.
 */

import { normalizeOrg, namesOf, claims, orgKey, CATEGORIES, RELATIONS, CLOCK_SIZES, STANDING } from './register.js'
import { norm } from './world-cast.js'
import { MEMORY_PRECEDENCE } from './prompts.js'
import { chronicleCity } from './chronicle.js'

export const ORG_DETAILS = [['sketch', 'Sketch'], ['standard', 'Standard'], ['detailed', 'Detailed']]
const DETAIL_LINE = {
  sketch: 'Keep it short: one or two sentences per field, two ties at most, one or two holdings.',
  standard: 'A working dossier: two to four sentences per field, two to five ties, two to four holdings.',
  detailed: 'A full dossier: a short paragraph per field, a secret with a consequence if it gets out, four to eight ties, three to six holdings.'
}

export const ROLES = [['leader', 'Leader'], ['lieutenant', 'Lieutenant'], ['enforcer', 'Enforcer'], ['agent', 'Agent or fixer'], ['ghoul', 'Ghoul or retainer'], ['member', 'Ordinary member'], ['custom', 'Custom…']]
const ROLE_TEXT = { leader: 'its leader', lieutenant: 'a lieutenant, second to its leader', enforcer: 'an enforcer who does its dirty work', agent: 'an agent or fixer who handles its business outside', ghoul: 'a ghoul or retainer bound to it', member: 'an ordinary member' }
const LEAD = /prince|primogen|baron|leader|head|boss|regent|archon|priest|founder|keeper|chief|captain|master|mistress|don\b|queen|king/i

const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).trim().slice(0, max))
const list = v => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[;\n]/) : []).map(x => str(x, 200)).filter(Boolean)

const SCHEMA = `{
  "name": "the organization's name",
  "aliases": ["other names it goes by"],
  "category": "${CATEGORIES.map(([c]) => c).join(' | ')}",
  "kindLine": "what they are, in a line",
  "wants": "what they want, and how they go after it",
  "face": "the face they show outsiders",
  "secrets": "what they hide (the Storyteller's eyes only)",
  "places": ["where they are: places, territory"],
  "clock": { "label": "their next move, as something that happens when it comes due", "size": ${CLOCK_SIZES.join(' | ')} },
  "ties": [ { "name": "EXACT name of another organization from TIES TO CONSIDER", "relation": "${RELATIONS.map(([r]) => r).join(' | ')}", "note": "why, in one or two sentences, at most 400 characters" } ],
  "holdings": ["what they hold: businesses, havens, herds, assets, favors"],
  "notes": "anything else the Storyteller should know"
}`

/** The system prompt for one of 'new', 'fleshout', 'regenerate'. */
export function orgSystemPrompt (mode = 'new', detail = 'standard') {
  const city = chronicleCity()
  const job = mode === 'fleshout'
    ? 'Today you flesh out one organization the Storyteller already keeps. Keep its name and everything it already says; write what is empty, and you may extend what is written. Never contradict it.'
    : mode === 'regenerate'
      ? 'Today you write a fresh version of one organization the Storyteller already keeps: a new take on the whole dossier, following their steer if they give one. Keep the people it has and its place in the chronicle.'
      : `Today you write one new organization for the chronicle: a sect court, a clan's local power, a coterie or gang, a cult, a hunter cell, or a mortal power in ${city}.`
  return `You are the Forge, a Storyteller's assistant for one specific Vampire: The Masquerade 5th Edition chronicle set in ${city}. ${job} You reply with ONE JSON object and nothing else: no prose, no markdown fences.

The object follows this schema (every value shown is only illustrative):
${SCHEMA}

Rules:
- ${MEMORY_PRECEDENCE}
- ${DETAIL_LINE[detail] ?? DETAIL_LINE.standard}
- Ties name ONLY organizations listed under TIES TO CONSIDER (or EXISTING ORGANIZATIONS), by their exact names. Never tie to a group the chronicle does not have. Go through every candidate and tie to each one this organization would plausibly deal with, the newer ones as much as the old; when another already ties to this one, tie back.
- ${mode === 'new' ? 'Never write an organization from EXISTING ORGANIZATIONS again, under its name or any other.' : 'Its name stays as given unless the request says it may be renamed.'}
- Their next move is concrete: something that happens in the city when the clock fills.
- What the players should not know goes in "secrets". Everything else could be shared at the table.
- Use V5 terms correctly (Kindred, the Masquerade, Camarilla, Anarchs, prestation and boons, Blood Potency). Never invent new clans or core Disciplines. Gothic-punk and specific to ${city}, never generic.`
}

/** One organization as a candidate line ("name: what they are. Wants: ... Where: ..."). */
const candidateLine = (o, cut = 260) => {
  const s = `${o.name}${o.kindLine ? `: ${o.kindLine}` : ''}${o.wants ? `. Wants: ${o.wants}` : ''}${o.places.length ? `. Where: ${o.places.join(', ')}` : ''}`
  return s.length > cut ? `${s.slice(0, cut - 1).replace(/\s+\S*$/, '')}…` : s
}

/** Other organizations that tie to `org` while it does not tie back: [{ org, tie }]. */
export function untiedBack (org, orgs) {
  const o = normalizeOrg(org)
  return orgs.map(normalizeOrg).filter(x => x.id !== o.id && !claims(x, o.name))
    .map(x => ({ org: x, tie: x.ties.find(t => claims(o, t.name)) }))
    .filter(({ org: x, tie }) => tie && !o.ties.some(t => claims(x, t.name)))
}

/**
 * Every other organization, ordered for a tie: first those that tie to this one and are not tied back, then the
 * untied ones (sharing a place first), then the ones already tied (to keep). [{ org, group, note }].
 */
export function tiesToConsider (org, orgs) {
  const o = normalizeOrg(org)
  const others = orgs.map(normalizeOrg).filter(x => x.id !== o.id && orgKey(x.name) !== orgKey(o.name))
  const back = untiedBack(o, others)
  const tied = x => o.ties.some(t => claims(x, t.name))
  const shares = x => x.places.some(p => o.places.some(q => orgKey(p) === orgKey(q)))
  const first = back.map(b => ({ org: b.org, group: 'back', note: b.tie.note }))
  const rest = others.filter(x => !back.some(b => b.org.id === x.id) && !tied(x)).sort((a, b) => shares(b) - shares(a) || a.name.localeCompare(b.name)).map(x => ({ org: x, group: 'untied' }))
  const kept = others.filter(tied).map(x => ({ org: x, group: 'tied' }))
  return [...first, ...rest, ...kept]
}

const tiesBlock = (org, orgs) => {
  const c = tiesToConsider(org, orgs)
  if (!c.length) return ''
  const rel = Object.fromEntries(RELATIONS)
  const line = ({ org: x, group, note }) => `- ${candidateLine(x)}${group === 'back' ? ` [ties to this one${note ? `: "${note.slice(0, 160)}"` : ''}; tie back]` : group === 'tied' ? ` [already tied: ${rel[org.ties.find(t => claims(x, t.name))?.relation] ?? 'tied'}; keep unless the request says otherwise]` : ''}`
  return `TIES TO CONSIDER (every other organization of the chronicle; tie only to these, by these exact names)\n${c.map(line).join('\n')}`
}

const membersBlock = members => (members.length ? `ITS PEOPLE (keep them; do not write them again)\n${members.slice(0, 20).map(m => `- ${m.name}${m.rank ? ` (${m.rank})` : ''}${m.what ? `: ${m.what}` : ''}`).join('\n')}` : '')

const recordBlock = o => {
  const L = [`Name: ${o.name}`]
  if (o.aliases.length) L.push(`Also called: ${o.aliases.join('; ')}`)
  L.push(`Category: ${o.category}`)
  for (const [k, label] of [['kindLine', 'What they are'], ['wants', 'What they want'], ['face', 'The face they show'], ['secrets', 'Secret'], ['notes', 'Notes']]) L.push(`${label}: ${o[k] || '(empty)'}`)
  L.push(`Places: ${o.places.join('; ') || '(empty)'}`)
  L.push(`Next move: ${o.clock.label || '(empty)'}`)
  L.push(`Holdings: ${o.holdings.join('; ') || '(empty)'}`)
  L.push(`Ties: ${o.ties.map(t => `${t.name} (${t.relation})${t.note ? `: ${t.note}` : ''}`).join('; ') || '(none)'}`)
  L.push(`Standing with the coterie: ${STANDING[o.standing + 3]}`)
  return `THE ORGANIZATION AS IT IS NOW\n${L.join('\n')}`
}

/** The user message for a new organization. `context`: the world (requestContext). */
export function buildOrgRequest ({ request = '', place = '', orgs = [], mentions = [], context = '' } = {}) {
  const existing = orgs.map(normalizeOrg)
  const parts = [`Write a new organization: ${str(request) || 'one the chronicle needs, that fits what is already here'}.`]
  if (place) parts.push(`It is based in or around: ${place}.`)
  if (existing.length) parts.push(`EXISTING ORGANIZATIONS (the Storyteller keeps these; do not write one of them again)\n${existing.map(o => `- ${namesOf(o).join(' / ')}`).join('\n')}`)
  const here = place ? existing.filter(o => o.places.some(p => orgKey(p) === orgKey(place))).slice(0, 10) : []
  if (here.length) parts.push(`ALREADY THERE (weigh them for ties)\n${here.map(o => `- ${candidateLine(o)}`).join('\n')}`)
  const pseudo = normalizeOrg({ name: str(request, 120) || 'new', places: place ? [place] : [] })
  const t = tiesBlock(pseudo, existing)
  if (t) parts.push(t)
  if (mentions.length) parts.push(`ALSO MENTIONED IN THE CHRONICLE, NOT YET KEPT (it may be one of these; then use that name)\n${mentions.slice(0, 20).map(m => `- ${m}`).join('\n')}`)
  if (context) parts.push(context)
  return parts.join('\n\n')
}

/** The user message for Flesh out or Regenerate. */
export function buildOrgRewrite (mode, org, { orgs = [], members = [], steer = '', rename = false, context = '' } = {}) {
  const o = normalizeOrg(org)
  const parts = [mode === 'fleshout'
    ? `Flesh out the organization below. Keep its name and what it says; fill what is empty and extend what is thin.${steer ? ` The Storyteller adds: ${str(steer)}` : ''}`
    : `Write a fresh version of the organization below.${steer ? ` The Storyteller's steer: ${str(steer)}.` : ''} ${rename ? 'You may give it a new name.' : `Keep its name, "${o.name}".`}`]
  parts.push(recordBlock(mode === 'regenerate' ? { ...o, secrets: o.secrets } : o))
  const m = membersBlock(members)
  if (m) parts.push(m)
  const t = tiesBlock(o, orgs)
  if (t) parts.push(t)
  if (context) parts.push(context)
  return parts.join('\n\n')
}

/**
 * A draft from the AI checked into the Register's own shape: { org, dropped, errors }. Ties only to organizations the
 * chronicle keeps (by their canonical name); a place given is among its places; standing Unknown, the clock empty, no members.
 */
export function normalizeDraft (raw, { orgs = [], place = '', self = null } = {}) {
  const r = raw && typeof raw === 'object' ? (raw.organization && typeof raw.organization === 'object' ? raw.organization : raw) : {}
  const known = orgs.map(normalizeOrg).filter(o => !self || o.id !== self.id)
  const dropped = []
  const ties = []
  for (const t of Array.isArray(r.ties) ? r.ties : []) {
    const hit = known.find(o => claims(o, t?.name))
    if (!hit) { if (str(t?.name)) dropped.push(str(t.name, 120)); continue }
    if (ties.some(x => x.name === hit.name)) continue
    ties.push({ name: hit.name, relation: t.relation, note: cutNote(t.note) })
  }
  const places = list(r.places)
  if (place && !places.some(p => orgKey(p) === orgKey(place))) places.unshift(place)
  const org = normalizeOrg({
    name: r.name, aliases: list(r.aliases), category: r.category, kindLine: r.kindLine, wants: r.wants, face: r.face, secrets: r.secrets,
    places, clock: { label: str(r.clock?.label ?? r.nextMove, 200), size: r.clock?.size, filled: 0 }, ties, holdings: list(r.holdings), notes: r.notes, standing: 0
  })
  const errors = []
  if (!str(r.name)) errors.push('The draft has no name.')
  if (!org.wants) errors.push('The draft says nothing about what they want.')
  return { org, dropped, errors }
}

/** A tie note kept whole up to 600 characters; longer is cut at a sentence or a word, never mid-word. */
export function cutNote (s, max = 600) {
  const t = str(s, 5000)
  if (t.length <= max) return t
  const head = t.slice(0, max)
  const sentence = head.match(/^[\s\S]*[.!?](?=\s|$)/)?.[0]
  if (sentence && sentence.length > max * 0.5) return sentence
  return `${head.replace(/\s+\S*$/, '')}…`
}

// --------------------------------------------------------------- duplicates

const NOISE = new Set(['the', 'of', 'and', 'a', 'an', 'in', 'on', 'las', 'vegas', 'city', 'kindred', 'clan', 'court', 'coterie', 'gang', 'crew', 'family', 'house', 'society', 'order', 'club', 'group', 'cell', 'cult', 'church', 'company', 'inc', 'llc', 'movement', 'council', 'circle', 'pack', 'brood', 'krewe'])
const words = (s, extra = []) => {
  const skip = new Set([...NOISE, ...extra.flatMap(x => norm(x).split(' '))])
  return [...new Set(orgKey(s).split(' ').filter(w => w.length > 2 && !skip.has(w)))]
}

/**
 * Whether a name is an organization already kept: { exact, like } (each an org or null). `exact`: one goes by that name.
 * `like`: its distinctive words (not "the", the city, or words like Court, Gang or Clan) match most of one's.
 */
export function duplicateOf (name, orgs, { self = null, places = [] } = {}) {
  const known = orgs.map(normalizeOrg).filter(o => !self || o.id !== self.id)
  const exact = known.find(o => claims(o, name)) ?? null
  if (exact) return { exact, like: null }
  const w = words(name, places)
  if (!w.length) return { exact: null, like: null }
  let best = null
  let score = 0
  for (const o of known) {
    for (const n of namesOf(o)) {
      const v = words(n, places)
      if (!v.length) continue
      const shared = w.filter(x => v.includes(x)).length
      const s = shared / Math.min(w.length, v.length)
      if (shared && s >= 0.67 && s > score) { best = o; score = s }
    }
  }
  return { exact: null, like: best }
}

/** For something that could be adopted: the organization it looks like, unless the Storyteller said it is not. */
export function likelyMatch (name, orgs, notSame = []) {
  const d = duplicateOf(name, orgs)
  const hit = d.exact ?? d.like
  return hit && !notSame.includes(hit.name) ? hit : null
}

// ---------------------------------------------------------- old against new

export const ROW_FIELDS = [
  ['kindLine', 'What they are'], ['category', 'Category'], ['wants', 'What they want'], ['face', 'The face they show'], ['secrets', 'Secret'],
  ['clock', 'Their next move'], ['places', 'Places'], ['holdings', 'Holdings'], ['ties', 'Ties'], ['notes', 'Notes'], ['aliases', 'Other names']
]
const ADD_ONLY = new Set(['places', 'holdings', 'ties', 'aliases'])
const show = (k, v) => k === 'clock' ? (v?.label ? `${v.label} (${v.size} segments)` : '') : k === 'ties' ? v.map(t => `${t.name} (${t.relation})${t.note ? `: ${t.note}` : ''}`).join('\n') : Array.isArray(v) ? v.join('; ') : String(v ?? '')
const isEmpty = (k, v) => !show(k, v).trim()

/**
 * The rows the Storyteller ticks: [{ key, label, old, next, ticked, add }]. Flesh out: lists only add, empty fields come ticked,
 * a written one only if ticked; places and other names are never offered by Regenerate (they stay). Regenerate: every change ticked.
 */
export function rewriteRows (mode, org, draft) {
  const o = normalizeOrg(org)
  const d = normalizeOrg(draft)
  const rows = []
  for (const [k, label] of ROW_FIELDS) {
    if (mode === 'regenerate' && (k === 'places' || k === 'aliases')) continue
    let next = d[k]
    const add = mode === 'fleshout' && ADD_ONLY.has(k)
    if (add) {
      next = k === 'ties'
        ? [...o.ties, ...d.ties.filter(t => !o.ties.some(x => orgKey(x.name) === orgKey(t.name)))]
        : [...o[k], ...d[k].filter(x => !o[k].some(y => orgKey(y) === orgKey(x)))]
    }
    if (k === 'category' && mode === 'fleshout' && o.category !== 'other') continue
    if (show(k, next) === show(k, o[k]) || isEmpty(k, next)) continue
    rows.push({ key: k, label, old: show(k, o[k]), next: show(k, next), value: next, ticked: mode === 'regenerate' || add || isEmpty(k, o[k]), add })
  }
  return rows
}

/** The record with the ticked rows applied. The id, members, ranks, taken-out list, standing and (unless renamed) names never change. */
export function applyRows (org, rows, { rename = false, name = '' } = {}) {
  const o = normalizeOrg(org)
  const next = { ...o }
  for (const r of rows.filter(r => r.ticked)) {
    if (r.key === 'clock') next.clock = { label: r.value.label, size: r.value.size, filled: r.value.label === o.clock.label ? o.clock.filled : 0 }
    else next[r.key] = r.value
  }
  if (rename && str(name) && orgKey(name) !== orgKey(o.name)) {
    next.aliases = [...(next.aliases ?? o.aliases), o.name]
    next.name = str(name, 120)
  }
  return normalizeOrg({ ...next, id: o.id, members: o.members, excluded: o.excluded, ranks: o.ranks, standing: o.standing, listed: o.listed, source: o.source })
}

/** A tie back from `org` to `other`, the same relation and note from this side. */
export function tieBack (org, other) {
  const o = normalizeOrg(org)
  const t = normalizeOrg(other).ties.find(x => claims(o, x.name))
  if (!t || o.ties.some(x => claims(normalizeOrg(other), x.name))) return o
  return normalizeOrg({ ...o, ties: [...o.ties, { name: other.name, relation: t.relation, note: t.note }] })
}

/** Whether a dossier has nothing in it to work from. */
export const blankOrg = org => { const o = normalizeOrg(org); return !o.kindLine && !o.wants && !o.face && !o.secrets && !o.clock.label }

// ------------------------------------------------------------- new members

/** Who leads it already (by rank). */
export const leaderOf = members => members.find(m => LEAD.test(m.rank ?? '')) ?? null

/**
 * The Create tab's request for a new member: { request, rank, warn }. `role`: one of ROLES (or 'custom' with `post`).
 * The request carries the organization's exact name, what it is and wants, where, the role and who is in it already.
 */
export function memberRequest (org, { role = 'member', post = '', name = '', extra = '', members = [] } = {}) {
  const o = normalizeOrg(org)
  const rank = role === 'custom' ? str(post, 80) : (ROLES.find(([r]) => r === role)?.[1] ?? 'Member').replace(/ or .*$/, '')
  const lead = leaderOf(members)
  const warn = role === 'leader' && lead ? `${lead.name} already leads ${o.name}${lead.rank ? ` (${lead.rank})` : ''}.` : ''
  const roleText = role === 'custom' ? (rank ? `their post is "${rank}"` : 'a member') : ROLE_TEXT[role] ?? 'a member'
  const L = [`${name ? `${str(name, 80)}, a` : 'A'} member of ${o.name}: ${roleText}.${extra ? ` ${str(extra, 1200)}` : ''}`]
  L.push(`They belong to "${o.name}"${o.kindLine ? ` (${o.kindLine})` : ''}; set their coterie or group to exactly that name, and their rank to their post.`)
  if (o.wants) L.push(`What ${o.name} wants: ${o.wants}`)
  if (o.places.length) L.push(`Where: ${o.places.join(', ')}.`)
  if (members.length) L.push(`Already in it (do not write one of them again): ${members.slice(0, 20).map(m => `${m.name}${m.rank ? ` (${m.rank})` : ''}`).join('; ')}.`)
  if (warn) L.push(`${lead.name} already leads it: write a rival claimant, a co-leader or the head of one part of it.`)
  return { request: L.join('\n'), rank: rank || 'Member', warn }
}

/**
 * 0.40.0: the request for an organization's long write-up (the old Lore tab's Organization journal), from the record kept
 * in the Register: every fact kept, members and fractures and resources filled in, and for a coterie its Domain & Politics.
 */
export function writeUpRequest (org, members = []) {
  const o = normalizeOrg(org)
  const parts = [`Write the full lore write-up of the organization "${o.name}" as the Storyteller keeps it below. Keep every fact, name and tie exactly; add the detail a sourcebook entry needs (its structure, named members, fractures, current moves, resources).${o.category === 'coterie' ? ' It is a coterie: fill in "domain".' : ''} Use the name "${o.name}".`]
  parts.push(recordBlock(o))
  const m = membersBlock(members)
  if (m) parts.push(m)
  return parts.join('\n\n')
}
