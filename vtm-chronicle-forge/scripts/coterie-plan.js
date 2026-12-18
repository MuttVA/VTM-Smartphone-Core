/**
 * VtM Chronicle Suite — Forge: a coterie file (0.63.0), pure logic
 *
 * A coterie file brings a whole group into the world as it is written: the
 * group itself (its thing, history, territory, haven, secrets, allies and
 * rivals) and its members (role, clan, concept, story, ties, portrait, phone).
 * No stats: a member who has no actor yet becomes a light character (name,
 * portrait, story; no dots), which Revise or a Quick SPC can fill in later.
 * The Storyteller's words are kept word for word everywhere they land.
 *
 * This file reads and checks the file, matches members to the world, and
 * shapes what each part of the suite stores. No Foundry calls, so it is
 * checked in Node; coterie-world.js does the writing.
 */

import { readPhoneBlock, matchByName } from './phone-plan.js'
import { normalizeDomain } from './spec-lore.js'
import { normalizeOrg, STANDING, RELATIONS } from './register.js'

export const COTERIE_FORMAT = 'vtm-forge-coterie'
export const COTERIE_SCHEMA = 1
/** The Coteries module's group types. */
export const GROUP_TYPES = { coterie: 'Coterie', cell: 'Cell', pack: 'Pack', organization: 'Organization' }
const GROUP_ALIAS = { gang: 'coterie', crew: 'coterie', krewe: 'coterie', family: 'coterie', 'hunter cell': 'cell', cult: 'organization', faction: 'organization', court: 'organization', agency: 'organization' }
/** What kind of being a member is (the SPC sheet's type). */
export const MEMBER_KINDS = { vampire: 'Vampire', ghoul: 'Ghoul', mortal: 'Mortal', hunter: 'Hunter', werewolf: 'Werewolf' }
const KIND_ALIAS = { kindred: 'vampire', 'thin-blood': 'vampire', thinblood: 'vampire', 'thin blood': 'vampire', human: 'mortal', kine: 'mortal', retainer: 'ghoul', garou: 'werewolf' }
export const SEEN_BY = { gm: 'Only you', members: 'Its members\' players', everyone: 'Every player' }
const MAX_MEMBERS = 30

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v, max = 8000) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '')
const list = v => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v])
const strings = (v, max = 400) => list(typeof v === 'string' ? v.split(/\n|;/) : v).map(x => str(x, max)).filter(Boolean)
const lower = s => String(s ?? '').toLowerCase().trim()
const firstSentence = s => String(s ?? '').split(/(?<=[.!?])\s/)[0].trim()

/** A named thing with a note: "Name", or { name, note|text|description }. */
const named = (v, max = 1200) => (typeof v === 'string' ? { name: str(v, 120), note: '' } : isObj(v) ? { name: str(v.name ?? v.who, 120), note: str(v.note ?? v.text ?? v.description, max) } : { name: '', note: '' })

const RELATION_IDS = RELATIONS.map(([id]) => id)
const RELATION_ALIAS = { enemy: 'war', enemies: 'war', hostile: 'war', allies: 'ally', friendly: 'friend', neutral: 'wary', truce: 'pact', rivals: 'rival' }
const relationOf = v => { const r = lower(v); return RELATION_IDS.includes(r) ? r : RELATION_ALIAS[r] ?? '' }

function standingOf (v, warnings) {
  if (v == null || v === '') return 0
  if (typeof v === 'number' || /^-?\d+$/.test(String(v))) return Math.max(-3, Math.min(3, Math.round(Number(v))))
  const i = STANDING.findIndex(s => lower(s) === lower(v))
  if (i >= 0) return i - 3
  warnings.push(`Standing "${str(v, 40)}" isn't one of ${STANDING.join(', ')}; left at Unknown.`)
  return 0
}

/** A member in its one shape, or null when it has no name. */
function readMember (raw, warnings, i) {
  if (typeof raw === 'string') raw = { name: raw }
  if (!isObj(raw)) { warnings.push(`Member ${i + 1} isn't readable; left out.`); return null }
  const name = str(raw.name, 120)
  if (!name) { warnings.push(`Member ${i + 1} has no name; left out.`); return null }
  const k = lower(raw.kind ?? raw.type ?? raw.creature ?? raw.splat)
  let kind = MEMBER_KINDS[k] ? k : KIND_ALIAS[k] ?? ''
  if (k && !kind) warnings.push(`${name}: kind "${str(raw.kind ?? raw.type, 40)}" isn't one of ${Object.keys(MEMBER_KINDS).join(', ')}; read as vampire.`)
  if (!kind) kind = 'vampire'
  const ties = list(raw.ties ?? raw.relationships).map(t => (typeof t === 'string' ? { name: str(t, 120), relation: '', note: '' } : isObj(t) ? { name: str(t.name ?? t.who, 120), relation: str(t.relation ?? t.role ?? t.type, 60), note: str(t.note ?? t.text, 800) } : null)).filter(t => t?.name)
  const { plan: phone } = readPhoneBlock(raw.phone, warnings)
  return {
    name,
    role: str(raw.role ?? raw.rank ?? raw.position, 120),
    kind,
    clan: str(raw.clan ?? raw.bloodline, 60),
    concept: str(raw.concept ?? raw.title, 200),
    sire: str(raw.sire, 120),
    generation: str(raw.generation, 10).replace(/[^\d]/g, ''),
    ambition: str(raw.ambition, 600),
    desire: str(raw.desire, 600),
    appearance: str(raw.appearance ?? raw.looks, 3000),
    bio: str(raw.bio ?? raw.biography ?? raw.story ?? raw.description ?? raw.history),
    secrets: str(raw.secrets ?? raw.secret ?? raw.gmNotes),
    portrait: str(raw.portrait ?? raw.img ?? raw.image, 600),
    existing: str(raw.existing ?? raw.actor ?? raw.actorId, 120),
    ties,
    phone
  }
}

function readHaven (raw, warnings) {
  if (raw == null || raw === '') return null
  if (typeof raw === 'string') raw = { name: raw }
  if (!isObj(raw)) return null
  const { plan } = readPhoneBlock({ airbnb: [{ type: 'haven', ...raw, livesHere: false }] }, warnings)
  const place = plan?.airbnb?.[0]
  if (!place) { warnings.push('The haven has no name; no Airbnb place is made for it.'); return null }
  const lives = raw.livesHere ?? raw.sleepers
  return { place, livesHere: lives === true ? true : lives === false ? false : lives == null ? place.type === 'haven' : strings(lives, 120) }
}

/**
 * Read a coterie file (already parsed JSON). Returns { plan, warnings, errors }; plan is null when errors stop it.
 * Unknown keys are ignored; values that can't be used are listed in warnings, never replaced with guesses.
 */
export function readCoterieFile (raw) {
  const warnings = []
  const errors = []
  if (!isObj(raw)) return { plan: null, warnings, errors: ['That isn\'t a coterie file (it should be one JSON object).'] }
  if (raw.format && raw.format !== COTERIE_FORMAT) errors.push(`This file's format is "${str(raw.format, 60)}", not "${COTERIE_FORMAT}".${raw.format === 'vtm-forge-character-blueprint' ? ' It is a character blueprint: import it on the Create or Profile tab.' : ''}`)
  if (Number(raw.schemaVersion) > COTERIE_SCHEMA) errors.push(`This file is schema version ${raw.schemaVersion}; this Forge reads version ${COTERIE_SCHEMA}. Update the Forge.`)
  const c = isObj(raw.coterie) ? raw.coterie : raw
  const name = str(c.name, 120)
  if (!name) errors.push('The coterie has no name.')
  if (errors.length) return { plan: null, warnings, errors }

  const t = lower(c.type ?? c.groupType)
  let type = GROUP_TYPES[t] ? t : GROUP_ALIAS[t] ?? ''
  if (t && !type) warnings.push(`Type "${str(c.type, 40)}" isn't one of ${Object.keys(GROUP_TYPES).join(', ')}; made a coterie.`)
  if (!type) type = 'coterie'

  const notes = list(c.notes ?? c.sections).map(n => (isObj(n) ? { title: str(n.title ?? n.name, 120), text: str(n.text ?? n.body) } : null)).filter(n => n?.title && n.text)
  const ties = [
    ...list(c.allies).map(x => ({ ...named(x), relation: 'ally' })),
    ...list(c.rivals).map(x => ({ ...named(x), relation: 'rival' })),
    ...list(c.enemies).map(x => ({ ...named(x), relation: 'war' })),
    ...list(c.ties).map(x => {
      const n = named(x)
      const rel = relationOf(x?.relation ?? x?.type)
      if (n.name && (x?.relation ?? x?.type) && !rel) warnings.push(`Tie to ${n.name}: "${str(x.relation ?? x.type, 40)}" isn't one of ${RELATION_IDS.join(', ')}; read as wary.`)
      return { ...n, relation: rel || 'wary' }
    })
  ].filter(x => x.name)

  const allMembers = list(c.members ?? raw.members)
  if (allMembers.length > MAX_MEMBERS) warnings.push(`Only the first ${MAX_MEMBERS} members are used (${allMembers.length} given).`)
  const members = allMembers.slice(0, MAX_MEMBERS).map((m, i) => readMember(m, warnings, i)).filter(Boolean)
  const dupes = members.filter((m, i) => members.findIndex(x => lower(x.name) === lower(m.name)) !== i)
  for (const d of dupes) warnings.push(`${d.name} is listed twice; only the first is used.`)
  const seen = new Set()
  const unique = members.filter(m => (seen.has(lower(m.name)) ? false : seen.add(lower(m.name))))

  const seenBy = lower(c.seenBy ?? c.visibility)
  if (seenBy && !SEEN_BY[seenBy]) warnings.push(`seenBy "${str(c.seenBy ?? c.visibility, 40)}" isn't one of ${Object.keys(SEEN_BY).join(', ')}; only you see it.`)

  const plan = {
    name,
    aliases: strings(c.aliases, 120),
    type,
    summary: str(c.summary ?? c.tagline, 600),
    thing: str(c.thing ?? c.concept ?? c.about),
    publicFace: str(c.publicFace ?? c.reputation),
    goals: str(c.goals ?? c.wants ?? c.purpose),
    structure: str(c.structure),
    territory: str(c.territory),
    history: str(c.history, 20000),
    customs: str(c.customs ?? c.rules ?? c.traditions),
    notes,
    secrets: str(c.secrets ?? c.secret),
    hooks: strings(c.hooks, 600),
    currentMoves: strings(c.currentMoves ?? c.nextMoves ?? c.nextMove, 300),
    standing: standingOf(c.standing, warnings),
    ties,
    resources: list(c.resources ?? c.holdings).map(r => named(r, 600)).filter(r => r.name),
    domain: normalizeDomain(c.domain),
    haven: readHaven(c.haven, warnings),
    seenBy: SEEN_BY[seenBy] ? seenBy : 'gm',
    members: unique
  }
  if (!plan.members.length) warnings.push('No members are listed; only the group is made.')
  return { plan, warnings, errors }
}

/** Parse text that should be a coterie file. Returns the readCoterieFile result, or { json: null } when it isn't JSON. */
export function parseCoterieText (text) {
  const t = String(text ?? '').trim()
  if (!t.startsWith('{')) return { json: null }
  try { return { json: JSON.parse(t), ...readCoterieFile(JSON.parse(t)) } } catch (err) { return { json: null, parseError: err.message } }
}

/**
 * Who each member is in this world. people: [{ id, name, pc, type }] (actors, not groups or kept-out ones).
 * Returns [{ member, actorId, actorName, how: 'existing' | 'new' | 'ambiguous', note }].
 */
export function matchMembers (plan, people) {
  return plan.members.map(m => {
    const want = m.existing || m.name
    const byId = people.find(p => p.id === want)
    if (byId) return { member: m, actorId: byId.id, actorName: byId.name, how: 'existing', note: '' }
    const exact = people.filter(p => lower(p.name) === lower(want))
    if (exact.length === 1) return { member: m, actorId: exact[0].id, actorName: exact[0].name, how: 'existing', note: '' }
    if (exact.length > 1) return { member: m, actorId: '', actorName: '', how: 'ambiguous', note: `${exact.length} actors are called "${want}"; a new light character is made. Put the actor's id under "existing" to use one of them.` }
    // a loose match (first name only) is only used when the file points at an existing actor on purpose
    const loose = m.existing ? matchByName(m.existing, people) : null
    if (loose) return { member: m, actorId: loose.id, actorName: loose.name, how: 'existing', note: '' }
    if (m.existing) return { member: m, actorId: '', actorName: '', how: 'new', note: `No actor "${m.existing}" was found; a new light character is made.` }
    return { member: m, actorId: '', actorName: '', how: 'new', note: '' }
  })
}

// ---------------------------------------------------------------- shapes

const memberLine = m => `${m.name}${m.role ? ` (${m.role})` : ''}`
const memberWhat = m => [m.clan || (m.kind !== 'vampire' ? MEMBER_KINDS[m.kind] : ''), m.concept].filter(Boolean).join(', ')

/** The lore spec (spec-lore.js shape) for the journal: every text word for word. */
export function loreSpecOf (plan) {
  const sec = (title, text) => (text ? [{ title, text }] : [])
  const entry = (title, items) => (items.length ? [{ title, items }] : [])
  const memberSecrets = plan.members.filter(m => m.secrets).map(m => ({ label: m.name, text: m.secrets }))
  return {
    kind: 'organization',
    subtype: plan.type === 'organization' ? 'other' : 'coterie',
    name: plan.name,
    summary: plan.summary,
    sections: [
      ...sec('Their thing', plan.thing), ...sec('Public face', plan.publicFace), ...sec('Purpose', plan.goals), ...sec('Structure', plan.structure),
      ...sec('Territory', plan.territory), ...sec('History', plan.history), ...sec('Customs', plan.customs),
      ...plan.notes.map(n => ({ title: n.title, text: n.text }))
    ],
    entries: [
      ...entry('Members', plan.members.map(m => ({ label: memberLine(m), text: [memberWhat(m), m.bio ? firstSentence(m.bio) : ''].filter(Boolean).join('. ') }))),
      ...entry('Allies', plan.ties.filter(t => t.relation === 'ally' || t.relation === 'friend' || t.relation === 'pact').map(t => ({ label: t.name, text: t.note }))),
      ...entry('Rivals', plan.ties.filter(t => t.relation === 'rival' || t.relation === 'war' || t.relation === 'wary').map(t => ({ label: t.name, text: t.note }))),
      ...entry('Resources', plan.resources.map(r => ({ label: r.name, text: r.note })))
    ],
    gm: {
      hooks: plan.hooks,
      secrets: plan.secrets,
      entries: [...entry('Current moves', plan.currentMoves.map(t => ({ label: t, text: '' }))), ...entry('Members\' secrets', memberSecrets)]
    },
    domain: plan.domain
  }
}

/** The Register record. memberIds: { [member name lower]: actorId } for those placed in the world. */
export function orgOf (plan, memberIds = {}) {
  const ids = plan.members.map(m => memberIds[lower(m.name)]).filter(Boolean)
  const ranks = {}
  for (const m of plan.members) if (memberIds[lower(m.name)] && m.role) ranks[memberIds[lower(m.name)]] = m.role
  return normalizeOrg({
    name: plan.name,
    aliases: plan.aliases,
    category: plan.type === 'cell' ? 'hunters' : plan.type === 'organization' ? 'other' : 'coterie',
    kindLine: [GROUP_TYPES[plan.type].toLowerCase(), plan.summary || firstSentence(plan.thing)].filter(Boolean).join(': ').slice(0, 200),
    wants: plan.goals,
    face: plan.publicFace,
    secrets: plan.secrets,
    places: [plan.domain?.territoryName, plan.haven?.place.name].filter(Boolean),
    standing: plan.standing,
    clock: { label: plan.currentMoves[0] ?? '', size: 6, filled: 0 },
    ties: plan.ties.map(t => ({ name: t.name, relation: t.relation, note: t.note })),
    members: ids,
    ranks,
    holdings: [...plan.resources.map(r => r.name), ...(plan.haven ? [plan.haven.place.name] : [])],
    source: 'an imported coterie file',
    notes: plan.history
  })
}

/**
 * The Chronicle Memory section: fuller than a generated lore card (the file is the Storyteller's own
 * canon), but capped so it stays cheap to send when a request bears on them.
 */
export function memoryTextOf (plan, { maxChars = 6000 } = {}) {
  const clip = (s, n) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, '')}…` : s)
  const lines = [`### ${plan.name} (${GROUP_TYPES[plan.type].toLowerCase()}), imported`]
  if (plan.aliases.length) lines.push(`Also called: ${plan.aliases.join(', ')}`)
  if (plan.summary) lines.push(plan.summary)
  const add = (label, text, n) => { if (text) lines.push(`${label}: ${clip(text, n)}`) }
  add('Their thing', plan.thing, 900)
  add('Public face', plan.publicFace, 500)
  add('What they want', plan.goals, 500)
  add('Structure', plan.structure, 400)
  add('Territory', plan.territory, 400)
  add('History', plan.history, 1500)
  add('Customs', plan.customs, 400)
  for (const n of plan.notes) add(n.title, n.text, 300)
  if (plan.members.length) lines.push(`Members: ${plan.members.map(m => `${memberLine(m)}${memberWhat(m) ? `, ${memberWhat(m)}` : ''}`).join('; ')}`)
  if (plan.ties.length) lines.push(`Ties: ${plan.ties.map(t => `${t.name} (${t.relation})${t.note ? `: ${clip(t.note, 100)}` : ''}`).join('; ')}`)
  if (plan.haven) lines.push(`Haven: ${plan.haven.place.name}${plan.haven.place.where ? `, ${plan.haven.place.where}` : ''}`)
  const d = plan.domain
  if (d) {
    const bits = [d.sect && `Sect ${d.sect}`, d.territoryName && `Territory ${d.territoryName}`, d.rack && `Rack: ${clip(d.rack, 120)}`, d.threats.length && `Threats: ${d.threats.map(t => t.name).join(', ')}`].filter(Boolean)
    if (bits.length) lines.push(`Domain: ${bits.join('; ')}`)
  }
  add('Secrets (Storyteller only)', plan.secrets, 600)
  if (plan.currentMoves.length) lines.push(`Current moves: ${plan.currentMoves.join(' | ')}`)
  return clip(lines.join('\n'), maxChars)
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const paras = text => String(text ?? '').split(/\n\s*\n|\n/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')

/**
 * A light character's actor data (no folder or image fallback; the world side adds those). No dots, no items:
 * the sheet's type, its header lines and its story, word for word.
 */
export function lightActorData (m, { coterieName = '', moduleId = 'vtm-chronicle-forge' } = {}) {
  const isVamp = m.kind === 'vampire' || m.kind === 'ghoul'
  const ties = m.ties.map(t => `<li><strong>${esc(t.name)}</strong>${t.relation ? ` (${esc(t.relation)})` : ''}${t.note ? `: ${esc(t.note)}` : ''}</li>`).join('')
  const roleLine = coterieName ? `<p><em>${esc(m.role ? `${m.role} of ${coterieName}` : `Member of ${coterieName}`)}${m.clan ? `, ${esc(m.clan)}` : ''}.</em></p>` : ''
  const biography = [roleLine, paras(m.bio), ties ? `<h3>Ties</h3><ul>${ties}</ul>` : ''].join('') || '<p></p>'
  const system = {
    spcType: m.kind,
    settings: { enableDisciplines: isVamp, enableEdges: m.kind === 'hunter', enableGifts: m.kind === 'werewolf' },
    headers: { concept: m.concept || m.role, ambition: m.ambition, desire: m.desire, ...(isVamp && m.sire ? { sire: m.sire } : {}), ...(m.kind === 'vampire' && m.generation ? { generation: m.generation } : {}) },
    biography,
    appearance: paras(m.appearance),
    privatenotes: paras(m.secrets)
  }
  return {
    name: m.name,
    type: 'spc',
    ...(m.portrait ? { img: m.portrait } : {}),
    system,
    prototypeToken: { name: m.name, actorLink: false, disposition: 0, displayName: 20, ...(m.portrait ? { texture: { src: m.portrait } } : {}) },
    flags: { [moduleId]: { light: { clan: m.clan, kind: m.kind, role: m.role, coterie: coterieName, at: Date.now() } } }
  }
}

/** One line per thing the import will do, for the preview. rows: matchMembers' result. */
export function previewLines (plan, rows, { coterieExists = false, orgExists = false } = {}) {
  const out = []
  out.push(coterieExists ? `Uses the ${GROUP_TYPES[plan.type].toLowerCase()} "${plan.name}" you already have (its Domain & Politics is filled in only where it is empty).` : `Makes the ${GROUP_TYPES[plan.type].toLowerCase()} "${plan.name}"${plan.domain ? ' with its Domain & Politics' : ''}.`)
  out.push(orgExists ? `Updates "${plan.name}" in the Register (fields the file gives replace what is there; Undo puts it back).` : `Adds "${plan.name}" to the Register${plan.ties.length ? ` with ${plan.ties.length} tie${plan.ties.length === 1 ? '' : 's'}` : ''}.`)
  out.push(`Writes the journal "${plan.name}" (Forge Lore folder), your text word for word${plan.secrets || plan.hooks.length || plan.members.some(m => m.secrets) ? ', secrets on a hidden GM page' : ''}.`)
  out.push('Adds a Chronicle Memory section, so the Forge and Vesper know about them.')
  const made = rows.filter(r => r.how !== 'existing').length
  const kept = rows.length - made
  if (rows.length) out.push(`Members: ${kept ? `${kept} already in the world` : ''}${kept && made ? ', ' : ''}${made ? `${made} new light character${made === 1 ? '' : 's'} (no stats)` : ''}, all placed in the group.`)
  if (plan.haven) out.push(`Airbnb: ${plan.haven.place.name} held by the group${plan.haven.livesHere === true ? ', and every member sleeps there' : Array.isArray(plan.haven.livesHere) && plan.haven.livesHere.length ? `, ${plan.haven.livesHere.join(', ')} sleep there` : ''}.`)
  const phones = plan.members.filter(m => m.phone).length
  if (phones) out.push(`Phone setup for ${phones} member${phones === 1 ? '' : 's'} (Calls, Contacts, Maps, Airbnb, Tinder as their phone block says).`)
  if (plan.seenBy !== 'gm') out.push(`${SEEN_BY[plan.seenBy]} can see the group in Coteries.`)
  return out
}

// ------------------------------------------------------------- the AI sort

/** The shape the AI fills when it sorts a pasted write-up, and the docs' example. */
export const COTERIE_EXAMPLE = {
  format: COTERIE_FORMAT,
  schemaVersion: 1,
  coterie: {
    name: 'The Neon Saints',
    aliases: ['the Saints'],
    type: 'coterie',
    summary: 'Anarch fixers who run the after-hours economy on Fremont.',
    thing: 'They sell anything that can\'t be bought in daylight: blood bags, clean IDs, quiet rooms.',
    publicFace: 'A bail-bonds office and a 24-hour pawn shop.',
    goals: 'Own every favor on Fremont before the Prince notices.',
    structure: 'Rosa decides; everyone else has one job.',
    territory: 'Fremont Street east of Las Vegas Boulevard.',
    history: 'They came together in 2016 after the Baron of Fremont was staked.',
    customs: 'Nobody feeds inside the pawn shop.',
    notes: [{ title: 'Calling card', text: 'A saint candle left burning where a job was done.' }],
    secrets: 'Rosa sold the Baron out.',
    hooks: ['A candle turns up at a crime scene they had nothing to do with.'],
    currentMoves: ['Buy the debts of the Golden Calf\'s pit bosses'],
    standing: 'Noticed',
    allies: [{ name: 'The Rack Rats', note: 'Share feeding grounds' }],
    rivals: [{ name: 'The Court of Sand', note: 'The Prince\'s people want Fremont back' }],
    resources: [{ name: 'Lucky Seven Pawn', note: 'Open all night' }],
    domain: { sect: 'Anarch', territoryName: 'East Fremont', rack: 'Tourists at the Fremont canopy after 2 AM', threats: [{ name: 'Metro vice squad', status: 'Monitoring' }] },
    haven: { name: 'The Saints\' loft', where: '520 Fremont St, Las Vegas', tenure: 'rent', rent: 2200, livesHere: true, havenText: 'Above the pawn shop. Steel shutters.' },
    seenBy: 'gm'
  },
  members: [
    { name: 'Rosa Valdez', role: 'Leader', kind: 'vampire', clan: 'Brujah', concept: 'Ex-union organizer', sire: 'Unknown', generation: 11, ambition: 'Rule Fremont', desire: 'Get the pawn shop\'s debts paid tonight', appearance: 'Fifties, silver braid, work boots.', bio: 'Organized casino workers in the 90s. Embraced on a picket line.', secrets: 'Sold out the Baron.', portrait: '', ties: [{ name: 'Eli Park', relation: 'protege', note: 'She trusts him more than she should.' }] },
    { name: 'Eli Park', role: 'Fixer', kind: 'ghoul', concept: 'Pawn shop clerk', bio: 'Knows a price for everything.', phone: { number: '(702) 555-0177', contacts: [{ who: 'Rosa Valdez', as: 'Boss' }] } }
  ]
}

export const SORT_SYSTEM = `You copy a Storyteller's write-up of a group (a coterie, a gang, a hunter cell, a cult) into a JSON file for a Foundry VTT module. You are a clerk, not a writer.

Rules:
- Copy the Storyteller's own words. Do not rewrite, shorten, improve, summarize or add flavour. Move each sentence, unchanged, to the field it belongs in.
- Leave out any field the write-up says nothing about. Never invent names, stats, places, dates or secrets.
- "summary" is the one exception: if the write-up has no one-line summary, leave it out.
- Text that fits no field goes in "notes" as { "title", "text" } with a short plain title.
- Every person who belongs to the group goes in "members", with what the write-up says about them. People outside the group go in "allies", "rivals" or "ties".
- "type" is coterie, cell, pack or organization. A member's "kind" is vampire, ghoul, mortal, hunter or werewolf.
- Anything the write-up marks as secret, hidden or for the Storyteller goes in "secrets" (the group's or that member's).
- Reply with the JSON only.

The file looks like this (every key optional except coterie.name):
${JSON.stringify(COTERIE_EXAMPLE, null, 1)}`

export const sortRequest = text => `Copy this write-up into the coterie file. Keep every word that is there.\n\n---\n${String(text ?? '').trim()}\n---`

/** A prompt the Storyteller can give ChatGPT (or any writing tool) to write a coterie file for them. */
export const CHATGPT_PROMPT = `Write a coterie file for my Vampire: The Masquerade chronicle (Las Vegas by Night, 2024) as JSON, for the Forge's "Import coterie" in Foundry VTT.

Rules:
- One JSON object with "format": "${COTERIE_FORMAT}", "schemaVersion": 1, a "coterie" object and a "members" list.
- Keep my wording where I give it. Fill in only what I ask you to invent.
- No game stats (no dots, Disciplines or merits). This file is the group, its story and its people.
- "type" is coterie, cell, pack or organization. A member's "kind" is vampire, ghoul, mortal, hunter or werewolf.
- Put anything the players must not know in "secrets" (the group's or a member's).
- A member who already exists in my world needs only "name" (spelled as in Foundry) and "role".
- Leave out any key you have nothing for. Reply with the JSON only.

The shape (every key optional except coterie.name):
${JSON.stringify(COTERIE_EXAMPLE, null, 1)}

My coterie:
`
