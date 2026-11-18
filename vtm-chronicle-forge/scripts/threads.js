/**
 * VtM Chronicle Suite — Forge: story threads, pressures and recap proposals (pure logic)
 *
 * Threads are the chronicle's open questions, kept by the Storyteller: open
 * (in play now), dormant (kept for later: a hook not yet taken up) or
 * resolved. Every request is told the open threads and the dormant ones that
 * bear on it. The Co-GM and the Session tab also feel the pressures: the
 * organizations whose next move is one step from due or due, and the boons
 * that have been called in. A session recap proposes what the session
 * changed (threads, an organization's standing or clock, boons, a line on a
 * person) and nothing is changed until the Storyteller ticks it. Ported from
 * the DnD Athenaeum's campaign memory (1.39.0 to 1.48.0). No Foundry calls.
 */

import { pick } from './retrieval.js'
import { norm } from './world-cast.js'
import { normalizeOrg, normalizeBoon, standingName, clockDue, liveBoon, boonLine, claims, STANDING } from './register.js'

export const STATUSES = [['open', 'Open'], ['dormant', 'Dormant'], ['resolved', 'Resolved']]
export const THREAD_DEFAULTS = { open: 12, dormant: 6, lineMax: 360, pressures: 10 }

const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).trim().slice(0, max))
const strings = (v, max = 160) => [...new Set((Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[;\n]/) : []).map(x => str(x, max)).filter(Boolean))]
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** A thread in its one shape: { id, title, status, detail, ties, source, at, updated }. */
export function normalizeThread (raw = {}) {
  return {
    id: str(raw.id, 40),
    title: str(raw.title, 200) || 'Untitled thread',
    status: STATUSES.some(([s]) => s === raw.status) ? raw.status : 'open',
    detail: str(raw.detail, 1500),
    ties: strings(raw.ties, 120).slice(0, 12),
    source: str(raw.source, 200),
    at: Number(raw.at) || 0,
    updated: Number(raw.updated) || Number(raw.at) || 0
  }
}

const threadLine = t => `${t.title}${t.ties.length ? ` [${t.ties.join(', ')}]` : ''}${t.detail ? `: ${t.detail}` : ''}`

/**
 * The threads one request gets: { text, keys, open, dormant }. Every open thread (the most recently changed first, at most
 * `open`), and the dormant ones that bear on the request (at most `dormant`), each cut to `lineMax`. A follow-up gets only
 * what it was not sent before.
 */
export function threadsFor (threads, request = '', { open = THREAD_DEFAULTS.open, dormant = THREAD_DEFAULTS.dormant, lineMax = THREAD_DEFAULTS.lineMax, skip = new Set() } = {}) {
  const all = (threads ?? []).map(normalizeThread)
  const key = t => `thread:${t.id || t.title}`
  const live = all.filter(t => t.status === 'open' && !skip.has(key(t))).sort((a, b) => b.updated - a.updated).slice(0, open)
  const asleep = all.filter(t => t.status === 'dormant' && !skip.has(key(t)))
  const items = asleep.map((t, i) => ({ text: threadLine(t), key: key(t), order: i, t }))
  const bearing = String(request).trim() ? pick(request, items, { count: dormant, maxChars: dormant * lineMax }).map(x => x.t) : []
  const parts = []
  if (live.length) parts.push(`STORY THREADS IN PLAY (keep them moving and consistent; never resolve one for the players)\n${live.map(t => `- ${cut(threadLine(t), lineMax)}`).join('\n')}`)
  if (bearing.length) parts.push(`THREADS KEPT FOR LATER (not in play yet: plant a small sign of one where it fits; never bring one to a head)\n${bearing.map(t => `- ${cut(threadLine(t), lineMax)}`).join('\n')}`)
  return { text: parts.join('\n\n'), keys: [...live, ...bearing].map(key), open: live.length, dormant: bearing.length }
}

/**
 * The pressures on the scene, for the Co-GM and the Session tab: each organization whose next move is one segment from due or
 * due, and each boon called in. "" when nothing presses.
 */
export function pressuresFor ({ orgs = [], boons = [] } = {}, max = THREAD_DEFAULTS.pressures) {
  const lines = []
  for (const raw of orgs) {
    const o = normalizeOrg(raw)
    if (!o.clock.label || o.clock.filled < o.clock.size - 1) continue
    lines.push({ due: clockDue(o), text: `${o.name}: ${o.clock.label} (${clockDue(o) ? 'COMES DUE now' : `${o.clock.filled} of ${o.clock.size}, one step from due`}; standing with the coterie ${standingName(o.standing)})` })
  }
  for (const b of boons.map(normalizeBoon)) if (b.status === 'called') lines.push({ due: true, text: `A boon called in: ${boonLine(b)}. It must be answered, or ${b.debtor} loses face.` })
  if (!lines.length) return ''
  const sorted = lines.sort((a, b) => b.due - a.due).slice(0, max)
  return `PRESSURES (what is closing in: let these press on the scene where they fit; never resolve one for the players)\n${sorted.map(l => `- ${cut(l.text, 400)}`).join('\n')}`
}

/** The Threads page of the Register journal (markdown): open, dormant, then resolved. */
export function threadsMarkdown (threads = []) {
  const all = threads.map(normalizeThread)
  const block = (status, label) => {
    const here = all.filter(t => t.status === status)
    return here.length ? `## ${label}\n${here.map(t => `- **${t.title}**${t.ties.length ? ` (${t.ties.join(', ')})` : ''}${t.detail ? `: ${t.detail}` : ''}${t.source ? ` *(from ${t.source})*` : ''}`).join('\n')}` : ''
  }
  return ['*The chronicle\'s story threads. Edited in the Forge\'s Register tab.*', block('open', 'In play'), block('dormant', 'Kept for later'), block('resolved', 'Resolved')].filter(Boolean).join('\n\n') || ''
}

// --------------------------------------------------------------- the recap

/** What the recap request is told about where things stand, so it can say what this session moved. */
export function recapStandingBlock ({ threads = [], orgs = [], boons = [] } = {}) {
  const parts = []
  const t = threads.map(normalizeThread).filter(x => x.status !== 'resolved')
  parts.push(`EXISTING THREADS (keep each one's id when you update it)\n${t.length ? t.map(x => `- [${x.id}] ${x.title} (${x.status})${x.detail ? `: ${cut(x.detail, 300)}` : ''}`).join('\n') : '(none yet)'}`)
  if (orgs.length) parts.push(`ORGANIZATIONS (where each stands with the coterie now)\n${orgs.map(normalizeOrg).map(o => `- ${o.name}: ${standingName(o.standing)}${o.clock.label ? `; next move: ${o.clock.label} (${o.clock.filled} of ${o.clock.size})` : ''}`).join('\n')}`)
  const live = boons.map(normalizeBoon).filter(liveBoon)
  if (live.length) parts.push(`BOONS IN PLAY (keep each one's id when it changes)\n${live.map(b => `- [${b.id}] ${boonLine(b)}`).join('\n')}`)
  return parts.join('\n\n')
}

/** The part of the recap's schema that proposes changes (added to the Session tab's recap schema). */
export const PROPOSALS_SCHEMA = `  "threads": [ { "id": "an existing thread's id, or empty for a new one", "title": "", "status": "open | dormant | resolved", "detail": "where it stands now and what could happen next", "ties": ["names of the people and organizations it involves"] } ],
  "organizations": [ { "name": "the exact name from ORGANIZATIONS", "standing": 0, "clock": 0, "why": "what happened this session that moves it" } ],
  "boons": [ { "id": "a boon's id from BOONS IN PLAY when it changed, else empty", "debtor": "", "creditor": "", "level": "Trivial | Minor | Major | Blood | Life", "what": "for what", "status": "owed | called | paid | broken" } ],
  "people": [ { "name": "", "note": "one line on what changed for them this session" } ]`

export const PROPOSALS_RULES = `- "threads" lists only threads that are NEW or CHANGED this session (not the unchanged ones); resolve a thread only when the session resolved it.
- "organizations" lists only organizations from ORGANIZATIONS that this session clearly moved: "standing" is +1 when the coterie earned their trust or did them a real service, -1 when the coterie crossed, exposed or hurt them, else 0 (never more than one step); "clock" is 1 when their next move came closer (it advanced, or the coterie failed to stop it), else 0.
- "boons" lists boons this session made (a new one, with no id) or changed (owed, called in, paid, broken; with its id). Only boons the log supports.
- "people" lists people whose standing, situation or secrets changed, one line each, for their sheet.
- All four are suggestions: the Storyteller accepts each one or not.`

/**
 * The recap's proposals as rows to tick: [{ key, kind, label, change, why, data }]. Only for threads, organizations and
 * people the chronicle has (people by `castNames`, organizations by any of their names); boons may be new.
 */
export function recapProposals (raw = {}, { threads = [], orgs = [], boons = [], castNames = [] } = {}) {
  const rows = []
  const ths = threads.map(normalizeThread)
  for (const p of (Array.isArray(raw.threads) ? raw.threads : []).slice(0, 12)) {
    const t = normalizeThread(p)
    const was = ths.find(x => (t.id && x.id === t.id) || norm(x.title) === norm(t.title))
    if (was && was.status === t.status && was.detail === t.detail) continue
    rows.push({ key: `thread:${was?.id || t.title}`, kind: 'thread', label: was ? `Thread: ${was.title}` : `New thread: ${t.title}`, change: was ? `${was.status} → ${t.status}` : t.status, why: t.detail, data: { ...t, id: was?.id ?? '', title: was ? was.title : t.title, ties: t.ties.length ? t.ties : was?.ties ?? [] } })
  }
  for (const p of (Array.isArray(raw.organizations) ? raw.organizations : []).slice(0, 12)) {
    const o = orgs.map(normalizeOrg).find(x => claims(x, p?.name))
    if (!o) continue
    const step = Math.sign(Number(p.standing) || 0)
    const tick = Number(p.clock) > 0 && o.clock.label && !clockDue(o) ? 1 : 0
    if (!step && !tick) continue
    const to = Math.max(-3, Math.min(3, o.standing + step))
    const change = [step && to !== o.standing ? `${STANDING[o.standing + 3]} → ${STANDING[to + 3]}` : '', tick ? `next move ${o.clock.filled} → ${o.clock.filled + 1} of ${o.clock.size}` : ''].filter(Boolean).join('; ')
    if (!change) continue
    rows.push({ key: `org:${o.id || o.name}`, kind: 'org', label: o.name, change, why: str(p.why, 400), data: { id: o.id, name: o.name, standing: step, clock: tick } })
  }
  const known = boons.map(normalizeBoon)
  for (const p of (Array.isArray(raw.boons) ? raw.boons : []).slice(0, 12)) {
    const b = normalizeBoon(p)
    const was = b.id ? known.find(x => x.id === b.id) : null
    if (was) {
      if (was.status === b.status) continue
      rows.push({ key: `boon:${was.id}`, kind: 'boon', label: `Boon: ${was.debtor} to ${was.creditor} (${was.level})`, change: `${was.status} → ${b.status}`, why: b.what || was.what, data: { ...was, status: b.status } })
    } else {
      if (!b.debtor || !b.creditor) continue
      rows.push({ key: `boon:new:${norm(b.debtor)}:${norm(b.creditor)}:${b.level}`, kind: 'boon', label: `New boon: ${b.debtor} owes ${b.creditor}`, change: `${b.level}, ${b.status}`, why: b.what, data: { ...b, id: '' } })
    }
  }
  for (const p of (Array.isArray(raw.people) ? raw.people : []).slice(0, 16)) {
    const name = castNames.find(n => norm(n) === norm(p?.name))
    const note = str(p?.note, 400)
    if (!name || !note) continue
    rows.push({ key: `person:${norm(name)}`, kind: 'person', label: name, change: 'a line on their sheet (GM notes)', why: note, data: { name, note } })
  }
  return rows
}


/** The line added to a person's GM notes. */
export const personNoteHtml = (title, note, date = new Date()) => `<p><strong>${escHtml(title || 'Session')} (${date.toISOString().slice(0, 10)}):</strong> ${escHtml(note)}</p>`
const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
