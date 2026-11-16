/**
 * VtM Chronicle Suite — Forge: the Register (pure logic)
 *
 * The chronicle's organizations (a Primogen council, an Anarch gang, a
 * Ministry cult, a Second Inquisition cell, a rival coterie) as records the
 * Storyteller keeps: what they want and the face they show, how they stand
 * with the coterie on a seven-step track, their next move on a clock, their
 * ties to one another, their people and holdings. And the boons ledger: who
 * owes whom, at what weight, and whether it has been called or paid.
 * Every request is told every organization's name, the records of the ones it
 * bears on, and the boons between the people and organizations it names.
 * Ported from the DnD Athenaeum's Organizations register (1.38.0 to 1.59.0),
 * with Kindred prestation in place of guild ranks. No Foundry calls here, so
 * it is checked in Node; register-world.js reads and writes Foundry.
 */

import { norm, names } from './world-cast.js'

export const STANDING = ['Hunted', 'Hostile', 'Cold', 'Unknown', 'Noticed', 'Trusted', 'Sworn']
export const standingName = n => STANDING[clamp(n, -3, 3) + 3]
export const CATEGORIES = [['sect', 'Sects and courts'], ['clan', 'Clans and bloodlines'], ['coterie', 'Coteries and gangs'], ['cult', 'Cults and faiths'], ['hunters', 'Hunters and agencies'], ['mortal', 'Mortal powers'], ['other', 'Other']]
export const RELATIONS = [['ally', 'Ally'], ['friend', 'Friend'], ['pact', 'Pact'], ['wary', 'Wary'], ['rival', 'Rival'], ['war', 'At war']]
export const CLOCK_SIZES = [4, 6, 8]
export const BOON_LEVELS = ['Trivial', 'Minor', 'Major', 'Blood', 'Life']
export const BOON_STATUS = [['owed', 'Owed'], ['called', 'Called in'], ['paid', 'Paid'], ['broken', 'Broken']]

const clamp = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 0 }
const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).trim().slice(0, max))
const strings = (v, max = 160) => [...new Set((Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[;\n]/) : []).map(x => str(x, max)).filter(Boolean))]
const ids = v => [...new Set((Array.isArray(v) ? v : []).map(x => str(x, 40)).filter(Boolean))]

/** The key two names of one organization share ("The Rack Rats" and "rack rats (Ned's crew)"). */
export const orgKey = s => norm(String(s ?? '').replace(/\([^)]*\)/g, '')).replace(/^the /, '').trim()

const guessCategory = (name, text = '') => {
  const t = `${name} ${text}`.toLowerCase()
  if (/camarilla|anarch|sabbat|court|primogen|prince|baron|movement|council|harpies/.test(t)) return 'sect'
  if (/coterie|gang|crew|pack|krewe|family|crime|syndicate|cartel|mob/.test(t)) return 'coterie'
  if (/clan|bloodline|ventrue|toreador|brujah|nosferatu|malkavian|tremere|gangrel|lasombra|hecata|ministry|banu haqim|ravnos|salubri|tzimisce|caitiff|thin-blood/.test(t)) return 'clan'
  if (/cult|church|faith|temple|order|congregation|setite/.test(t)) return 'cult'
  if (/inquisition|hunter|society of leopold|fbi|agency|task force|arcanum|cell|unit/.test(t)) return 'hunters'
  if (/police|city hall|council member|company|corporation|union|newspaper|bank|hospital|precinct/.test(t)) return 'mortal'
  return 'other'
}

/** A record in its one shape, whatever was stored. */
export function normalizeOrg (raw = {}) {
  const size = CLOCK_SIZES.includes(Number(raw.clock?.size)) ? Number(raw.clock.size) : 6
  const ranks = {}
  for (const [id, r] of Object.entries(raw.ranks ?? {})) if (id && str(r, 80)) ranks[id] = str(r, 80)
  const name = str(raw.name, 120) || 'Unnamed organization'
  return {
    id: str(raw.id, 40),
    name,
    aliases: strings(raw.aliases).filter(a => orgKey(a) && orgKey(a) !== orgKey(name)),
    category: CATEGORIES.some(([c]) => c === raw.category) ? raw.category : guessCategory(name, raw.kindLine),
    kindLine: str(raw.kindLine, 200),
    wants: str(raw.wants),
    face: str(raw.face, 1200),
    secrets: str(raw.secrets),
    places: strings(raw.places, 120),
    standing: clamp(raw.standing ?? 0, -3, 3),
    clock: { label: str(raw.clock?.label, 200), size, filled: clamp(raw.clock?.filled ?? 0, 0, size) },
    ties: (Array.isArray(raw.ties) ? raw.ties : []).map(t => ({ name: str(t?.name, 120), relation: RELATIONS.some(([r]) => r === t?.relation) ? t.relation : 'wary', note: str(t?.note, 600) })).filter(t => t.name).slice(0, 24),
    members: ids(raw.members),
    excluded: ids(raw.excluded),
    ranks,
    holdings: strings(raw.holdings, 160),
    // the names its source lists among its members (matched to the cast by name)
    listed: strings(raw.listed, 120),
    source: str(raw.source, 200),
    notes: str(raw.notes, 4000)
  }
}

export const namesOf = org => [org?.name, ...(org?.aliases ?? [])].filter(Boolean)
/** Whether an organization goes by this name. */
export const claims = (org, name) => !!orgKey(name) && namesOf(org).some(n => orgKey(n) === orgKey(name))
/** Whether a text names an organization (by any of its names, without "The"). */
export const textNames = (org, text) => namesOf(org).some(n => { const k = orgKey(n); return k.length >= 3 && ` ${norm(text)} `.includes(` ${k} `) })

export const stepStanding = (org, d) => normalizeOrg({ ...org, standing: (org.standing ?? 0) + Math.sign(d) })
export const advanceClock = org => normalizeOrg({ ...org, clock: { ...org.clock, filled: Math.min(org.clock.size, (org.clock.filled ?? 0) + 1) } })
export const resetClock = org => normalizeOrg({ ...org, clock: { ...org.clock, filled: 0 } })
export const clockDue = org => (org?.clock?.size ?? 0) > 0 && !!org.clock.label && org.clock.filled >= org.clock.size

/** A record from a Forge lore journal of an organization or coterie (`spec` as spec-lore.js normalizes it). */
export function orgFromLore (spec, { journalName = '', place = '' } = {}) {
  const sec = t => (spec.sections ?? []).find(s => s.title === t)?.text ?? ''
  const entry = t => (spec.entries ?? []).find(e => e.title === t)?.items ?? []
  const gmEntry = t => (spec.gm?.entries ?? []).find(e => e.title === t)?.items ?? []
  const first = s => String(s ?? '').split(/(?<=[.!?])\s/)[0]
  const moves = gmEntry('Current moves').map(i => i.label)
  return normalizeOrg({
    name: spec.name || journalName,
    kindLine: [spec.subtype, spec.summary ? first(spec.summary) : ''].filter(Boolean).join(': ').slice(0, 200),
    wants: sec('Purpose'),
    face: sec('Public face'),
    secrets: [spec.gm?.secrets, ...gmEntry('Internal fractures').map(i => `Fracture: ${i.label}`)].filter(Boolean).join('\n'),
    places: [place, spec.domain?.territoryName, sec('Territory') ? first(sec('Territory')).slice(0, 120) : ''].filter(Boolean),
    clock: { label: moves[0] ?? '', size: 6, filled: 0 },
    ties: [...entry('Allies').map(i => ({ name: i.label, relation: 'ally', note: i.text })), ...entry('Rivals').map(i => ({ name: i.label, relation: 'rival', note: i.text }))],
    holdings: entry('Resources').map(i => i.label),
    category: spec.subtype === 'coterie' || spec.subtype === 'gang' ? 'coterie' : spec.subtype === 'cult' ? 'cult' : spec.subtype === 'agency' ? 'hunters' : spec.subtype === 'court' ? 'sect' : undefined,
    source: journalName ? `the lore journal "${journalName}"` : '',
    // the names its Members list gives, matched to the cast by register-world.js
    listed: entry('Members').map(i => String(i.label).split(/[,(]/)[0].trim())
  })
}

/**
 * The organization's people, worked out: those added by hand, those the cast puts there (their place or coterie is one
 * of its names, or the lore journal it came from lists them), minus those taken out. `cast`: entries from world-cast.js.
 * `listed`: names its source lists. Returns [{ id, name, rank, what }] with the leader first.
 */
export function membersOf (org, cast = [], { listed = [] } = {}) {
  const o = normalizeOrg(org)
  const out = new Map()
  const add = e => { if (e && !o.excluded.includes(e.id) && !out.has(e.id)) out.set(e.id, { id: e.id, name: e.name, what: e.what ?? '', rank: o.ranks[e.id] ?? '' }) }
  for (const id of o.members) add(cast.find(e => e.id === id))
  for (const e of cast) if ([e.place, ...(e.groups ?? [])].some(p => p && claims(o, p))) add(e)
  for (const n of [...o.listed, ...listed]) add(cast.find(e => norm(e.name) === norm(n)))
  const LEAD = /prince|primogen|baron|leader|head|boss|regent|archon|priest|founder|keeper|chief|captain|master|mistress/i
  return [...out.values()].sort((a, b) => LEAD.test(b.rank) - LEAD.test(a.rank) || a.name.localeCompare(b.name))
}

// ------------------------------------------------------------------- boons

/** A boon in its one shape: { id, debtor, creditor, level, what, status, at, note }. */
export function normalizeBoon (raw = {}) {
  return {
    id: str(raw.id, 40),
    debtor: str(raw.debtor, 120),
    creditor: str(raw.creditor, 120),
    level: BOON_LEVELS.find(l => l.toLowerCase() === str(raw.level, 20).toLowerCase()) ?? 'Minor',
    what: str(raw.what, 600),
    status: BOON_STATUS.some(([s]) => s === raw.status) ? raw.status : 'owed',
    at: Number(raw.at) || 0,
    note: str(raw.note, 600)
  }
}

const statusName = s => BOON_STATUS.find(([id]) => id === s)?.[1] ?? s
export const boonLine = b => `${b.debtor} owes ${b.creditor} a ${b.level} boon${b.what ? ` (${b.what})` : ''}${b.status !== 'owed' ? `: ${statusName(b.status).toLowerCase()}` : ''}${b.note ? `. ${b.note}` : ''}`
/** Whether a boon is still in play (owed or called in). */
export const liveBoon = b => b.status === 'owed' || b.status === 'called'
/** Whether a party to a boon is one of these names (a person, or any name of an organization). */
const party = (who, list) => list.some(n => norm(n) === norm(who) || names(who, n) || names(n, who))

/** What a person or organization owes and is owed, as two lists: { owes, owed }. */
export function boonsOf (boons, nameList) {
  const list = (Array.isArray(nameList) ? nameList : [nameList]).filter(Boolean)
  const b = boons.map(normalizeBoon)
  return { owes: b.filter(x => party(x.debtor, list)), owed: b.filter(x => party(x.creditor, list)) }
}

// ------------------------------------------------------------------ prompts

const RELATION_NAME = Object.fromEntries(RELATIONS)

/** One organization as a line for a prompt (its secret is never in it). */
export function orgLine (org, members = []) {
  const o = normalizeOrg(org)
  const bits = [`${o.name}${o.aliases.length ? ` (also: ${o.aliases.join(', ')})` : ''}${o.kindLine ? `, ${o.kindLine}` : ''}`]
  if (o.wants) bits.push(`Wants: ${o.wants}`)
  if (o.face) bits.push(`Shows outsiders: ${o.face}`)
  if (o.places.length) bits.push(`Where: ${o.places.join(', ')}`)
  bits.push(`Standing with the coterie: ${standingName(o.standing)}`)
  if (o.clock.label) bits.push(`Next move: ${o.clock.label} (${o.clock.filled} of ${o.clock.size}${clockDue(o) ? ', comes due now' : ''})`)
  if (o.ties.length) bits.push(`Ties: ${o.ties.map(t => `${t.name} (${RELATION_NAME[t.relation]})`).join(', ')}`)
  if (members.length) bits.push(`People: ${members.slice(0, 8).map(m => `${m.name}${m.rank ? ` (${m.rank})` : ''}`).join(', ')}${members.length > 8 ? ` and ${members.length - 8} more` : ''}`)
  if (o.holdings.length) bits.push(`Holds: ${o.holdings.join(', ')}`)
  return bits.map(b => b.replace(/[.\s]+$/, '')).join('. ') + '.'
}

export const REGISTER_DEFAULTS = { use: true, max: 6, lineMax: 700, boons: 12 }

/**
 * The Register's part of one request: { text, picked, keys }. Every organization's name; then the ones the request names, those
 * a person it names belongs to (`castPicked`: names of the people the cast sent), or that sit at a place it names, at most `max`,
 * each cut to `lineMax`; then the live boons between anyone or anything it names (at most `boons`). Follow-ups skip what was sent.
 * `orgs`: [{ ...record, people: [{ name, rank }] }].
 */
export function registerFor (orgs, boons, { request = '', castPicked = [], max = REGISTER_DEFAULTS.max, lineMax = REGISTER_DEFAULTS.lineMax, boons: maxBoons = REGISTER_DEFAULTS.boons, skip = new Set(), followUp = false } = {}) {
  const list = (orgs ?? []).map(o => ({ ...normalizeOrg(o), people: o.people ?? [] }))
  const parts = []
  if (list.length && !followUp) parts.push(`ORGANIZATIONS OF THE CHRONICLE (use these exact names: a group you write that is one of them takes its name)\n${list.map(o => o.name).join('; ')}`)
  const named = list.filter(o => textNames(o, request))
  const through = list.filter(o => !named.includes(o) && o.people.some(p => castPicked.some(n => norm(n) === norm(p.name))))
  const here = list.filter(o => !named.includes(o) && !through.includes(o) && o.places.some(p => orgKey(p).length >= 4 && ` ${norm(request)} `.includes(` ${orgKey(p)} `)))
  const picked = [...named, ...through, ...here].slice(0, max).filter(o => !skip.has(`org:${o.id || o.name}`))
  const cut = s => (s.length > lineMax ? `${s.slice(0, lineMax - 1)}…` : s)
  if (picked.length) parts.push(`THE ORGANIZATIONS THIS REQUEST BEARS ON (keep their goals, their standing with the coterie and their next moves true; a move that "comes due now" is happening)\n${picked.map(o => `- ${cut(orgLine(o, o.people))}`).join('\n')}`)
  // boons: between anyone the request names, the people the cast sent, and the organizations picked
  const who = [...castPicked, ...picked.flatMap(namesOf)]
  const live = (boons ?? []).map(normalizeBoon).filter(liveBoon)
  const bears = live.filter(b => names(request, b.debtor) || names(request, b.creditor) || party(b.debtor, who) || party(b.creditor, who)).filter(b => !skip.has(`boon:${b.id}`)).slice(0, maxBoons)
  if (bears.length) parts.push(`BOONS AND DEBTS (prestation: who owes whom; keep them, a boon called in must be answered or the debtor loses face)\n${bears.map(b => `- ${boonLine(b)}`).join('\n')}`)
  return { text: parts.join('\n\n'), picked: picked.map(o => o.name), boons: bears.length, keys: [...picked.map(o => `org:${o.id || o.name}`), ...bears.map(b => `boon:${b.id}`)] }
}

// ------------------------------------------------------------- the journal

/** The readable page of a record (markdown), kept in step with it so it makes sense opened from the sidebar. */
export function recordMarkdown (org, { members = [], boons = { owes: [], owed: [] } } = {}) {
  const o = normalizeOrg(org)
  const L = []
  L.push(`*${CATEGORIES.find(([c]) => c === o.category)?.[1] ?? 'Other'}${o.kindLine ? `: ${o.kindLine}` : ''}*`)
  if (o.aliases.length) L.push(`**Also called:** ${o.aliases.join(', ')}`)
  L.push(`**Standing with the coterie:** ${standingName(o.standing)}`)
  if (o.wants) L.push(`## What they want\n${o.wants}`)
  if (o.face) L.push(`## The face they show\n${o.face}`)
  if (o.secrets) L.push(`## Secret (GM only)\n${o.secrets}`)
  if (o.clock.label) L.push(`## Their next move\n${o.clock.label}: ${'●'.repeat(o.clock.filled)}${'○'.repeat(o.clock.size - o.clock.filled)} (${o.clock.filled} of ${o.clock.size})${clockDue(o) ? ' **comes due**' : ''}`)
  if (o.places.length || o.holdings.length) L.push(`## Where and what they hold\n${[...o.places.map(p => `- ${p}`), ...o.holdings.map(h => `- Holds: ${h}`)].join('\n')}`)
  if (o.ties.length) L.push(`## Ties\n${o.ties.map(t => `- **${t.name}** (${RELATION_NAME[t.relation]})${t.note ? `: ${t.note}` : ''}`).join('\n')}`)
  if (members.length) L.push(`## People\n${members.map(m => `- @UUID[Actor.${m.id}]{${m.name}}${m.rank ? `, ${m.rank}` : ''}`).join('\n')}`)
  if (boons.owes.length || boons.owed.length) L.push(`## Boons\n${[...boons.owes, ...boons.owed].map(b => `- ${boonLine(b)}`).join('\n')}`)
  if (o.notes) L.push(`## Notes\n${o.notes}`)
  if (o.source) L.push(`*Adopted from ${o.source}. Edited in the Forge's Register tab.*`)
  return L.join('\n\n')
}

/** The boons ledger page (markdown): live boons first, then the settled ones. */
export function ledgerMarkdown (boons = []) {
  const b = boons.map(normalizeBoon)
  const row = x => `- ${boonLine(x)}`
  const live = b.filter(liveBoon)
  const done = b.filter(x => !liveBoon(x))
  return [`*Every boon the chronicle knows of. Edited in the Forge's Register tab.*`, `## In play\n${live.map(row).join('\n') || '- None yet.'}`, done.length ? `## Settled\n${done.map(row).join('\n')}` : ''].filter(Boolean).join('\n\n')
}
