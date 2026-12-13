/**
 * VtM Chronicle Suite — Co-Storyteller: the city build board (pure logic)
 *
 * The city as ten areas: the court and its Prince, sects and factions,
 * domains, havens, Elysia, hunting grounds, SPCs, threats, the timeline and
 * the rumors. Each entry is an idea, agreed, or ported (written into the
 * Forge: the Register, a sheet, a Forge Lore journal, the Memory, a thread).
 * This file holds the shapes, the gap checks, the text the model reads, and
 * what "port to the Forge" turns each entry into. No Foundry calls, so it is
 * checked in Node; board-world.js reads and writes Foundry.
 */

export const AREAS = [
  ['court', 'The court and the Prince', 'fa-crown'],
  ['sects', 'Sects and factions', 'fa-chess'],
  ['domains', 'Domains', 'fa-map'],
  ['havens', 'Havens', 'fa-house-chimney-crack'],
  ['elysia', 'Elysia', 'fa-landmark-dome'],
  ['hunting', 'Hunting grounds', 'fa-droplet'],
  ['spcs', 'SPCs', 'fa-user-secret'],
  ['threats', 'Threats', 'fa-skull'],
  ['timeline', 'Timeline', 'fa-timeline'],
  ['rumors', 'Rumors', 'fa-ear-listen']
]
export const AREA_IDS = AREAS.map(a => a[0])
export const areaName = id => AREAS.find(a => a[0] === id)?.[1] ?? id

/** The offices a Camarilla court is expected to fill (and the Anarch Baron, which some cities have instead). */
export const OFFICES = ['Prince', 'Seneschal', 'Sheriff', 'Keeper of Elysium', 'Harpy', 'Scourge', 'Primogen', 'Baron', 'Hound', 'Other']
const NEEDED_OFFICES = ['Prince', 'Seneschal', 'Sheriff', 'Keeper of Elysium', 'Harpy', 'Scourge']

export const STATUSES = [['idea', 'Idea'], ['agreed', 'Agreed'], ['ported', 'In the Forge']]
export const TRUTHS = ['', 'true', 'half', 'false']

const str = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).trim().slice(0, max))
const list = v => [...new Set((Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[;\n,]/) : []).map(x => str(x, 120)).filter(Boolean))]
export const norm = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/^(the|a|an) /, '').trim()
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** An entry in its one shape. */
export function normalizeEntry (raw = {}) {
  const area = AREA_IDS.includes(raw.area) ? raw.area : 'spcs'
  const office = OFFICES.find(o => o.toLowerCase() === str(raw.office, 40).toLowerCase()) ?? ''
  return {
    id: str(raw.id, 40),
    area,
    name: str(raw.name, 160) || 'Unnamed',
    summary: str(raw.summary, 600),
    detail: str(raw.detail, 6000),
    status: STATUSES.some(([s]) => s === raw.status) ? raw.status : 'idea',
    office: area === 'court' ? office : '',
    when: area === 'timeline' ? str(raw.when, 80) : '',
    truth: area === 'rumors' ? (TRUTHS.includes(str(raw.truth, 8).toLowerCase()) ? str(raw.truth, 8).toLowerCase() : '') : '',
    ties: list(raw.ties).slice(0, 16),
    port: raw.port && typeof raw.port === 'object' ? { kind: str(raw.port.kind, 40), ref: str(raw.port.ref, 120), result: str(raw.port.result, 300), at: Number(raw.port.at) || 0 } : null,
    source: str(raw.source, 120),
    updated: Number(raw.updated) || 0
  }
}

/** Same entry? By id, else by area and name. */
export const sameEntry = (a, b) => (a.id && b.id ? a.id === b.id : a.area === b.area && norm(a.name) === norm(b.name))

/**
 * Add or update one entry in a list (a new list comes back). An update keeps what the new data leaves blank, and never
 * moves an entry back from ported to agreed. Returns { list, entry, created }.
 */
export function upsertEntry (entries, raw, { now = Date.now(), newId = () => Math.random().toString(36).slice(2, 12) } = {}) {
  const incoming = normalizeEntry(raw)
  const i = entries.findIndex(e => (raw.id ? e.id === raw.id : sameEntry(e, incoming)))
  if (i < 0) {
    const entry = { ...incoming, id: incoming.id || newId(), updated: now }
    return { list: [...entries, entry], entry, created: true }
  }
  const old = entries[i]
  const keep = k => (incoming[k] === '' || (Array.isArray(incoming[k]) && !incoming[k].length) ? old[k] : incoming[k])
  const status = old.status === 'ported' && incoming.status !== 'idea' ? 'ported' : raw.status ? incoming.status : old.status
  const entry = { ...old, area: raw.area ? incoming.area : old.area, name: raw.name && raw.id ? incoming.name : old.name, summary: keep('summary'), detail: keep('detail'), office: keep('office'), when: keep('when'), truth: keep('truth'), ties: keep('ties'), status, port: incoming.port ?? old.port, source: old.source || incoming.source, updated: now }
  const list2 = entries.slice()
  list2[i] = normalizeEntry(entry)
  return { list: list2, entry: list2[i], created: false }
}

/** How many entries an area should have before it reads as built, for the gap check. */
export const TARGETS = { court: 6, sects: 3, domains: 4, havens: 1, elysia: 1, hunting: 3, spcs: 8, threats: 2, timeline: 4, rumors: 6 }

/**
 * What is missing or unfinished: [{ area, level: 'gap' | 'todo', text }]. `pcs` are the players' characters' names (each
 * should have a haven). `castNames` lets an SPC entry count as ported when the sheet exists.
 */
export function boardGaps (entries = [], { pcs = [], city = 'the city' } = {}) {
  const out = []
  const by = a => entries.filter(e => e.area === a)
  const court = by('court')
  const offices = new Set(court.map(e => e.office).filter(Boolean))
  if (!offices.has('Prince') && !offices.has('Baron')) out.push({ area: 'court', level: 'gap', text: `Who rules ${city}? No Prince (or Baron) on the board.` })
  for (const o of NEEDED_OFFICES.slice(1)) if (!offices.has(o)) out.push({ area: 'court', level: 'gap', text: `No ${o}.` })
  if (!court.some(e => e.office === 'Primogen')) out.push({ area: 'court', level: 'gap', text: 'No Primogen: who speaks for the clans?' })
  for (const [area] of AREAS) {
    if (area === 'court') continue
    const n = by(area).length
    if (n < TARGETS[area]) out.push({ area, level: 'gap', text: n ? `Only ${n} of the ${TARGETS[area]} or more this usually needs.` : 'Nothing here yet.' })
  }
  const havens = by('havens')
  for (const pc of pcs) {
    const k = norm(pc)
    const first = k.split(' ')[0]
    if (!havens.some(h => [h.name, h.summary, h.detail, ...h.ties].some(x => norm(x).includes(k) || (first.length > 2 && norm(x).split(' ').includes(first))))) out.push({ area: 'havens', level: 'gap', text: `${pc} has no haven on the board.` })
  }
  if (by('hunting').length && !by('hunting').some(e => /masquerade|risk|danger|police|heat|second inquisition|si\b/i.test(`${e.summary} ${e.detail}`))) out.push({ area: 'hunting', level: 'todo', text: 'No hunting ground says what it risks (the Masquerade, the police, a rival).' })
  if (by('rumors').length && !by('rumors').some(e => e.truth)) out.push({ area: 'rumors', level: 'todo', text: 'No rumor is marked true, half true or false.' })
  for (const e of by('spcs').filter(e => (e.summary + e.detail).length < 40)) out.push({ area: 'spcs', level: 'todo', text: `${e.name} is only a name: what do they want, and what is their secret?` })
  const ideas = entries.filter(e => e.status === 'idea').length
  const unported = entries.filter(e => e.status === 'agreed' && !e.port).length
  if (ideas) out.push({ area: '', level: 'todo', text: `${ideas} idea${ideas === 1 ? '' : 's'} not decided yet.` })
  if (unported) out.push({ area: '', level: 'todo', text: `${unported} agreed entr${unported === 1 ? 'y is' : 'ies are'} not in the Forge yet.` })
  return out
}

const line = e => `- ${e.office ? `${e.office}: ` : ''}${e.when ? `[${e.when}] ` : ''}${e.name}${e.truth ? ` (rumor is ${e.truth === 'half' ? 'half true' : e.truth})` : ''} [${e.status}${e.port ? ', in the Forge' : ''}; id ${e.id}]${e.summary ? `: ${e.summary}` : ''}${e.ties.length ? ` (ties: ${e.ties.join(', ')})` : ''}`

/** The board as text: one area in full (with details), or every area's lines. */
export function boardText (entries = [], { area = '', details = false, max = 14000 } = {}) {
  const areas = area ? AREAS.filter(a => a[0] === area) : AREAS
  const parts = []
  for (const [id, label] of areas) {
    const es = sortArea(entries.filter(e => e.area === id), id)
    if (!es.length && !area) continue
    parts.push(`## ${label}\n${es.length ? es.map(e => `${line(e)}${details && e.detail ? `\n  ${e.detail.replace(/\n/g, '\n  ')}` : ''}`).join('\n') : '(nothing yet)'}`)
  }
  const text = parts.join('\n\n') || 'The city board is empty.'
  return text.length > max ? `${text.slice(0, max - 30)}\n…(cut)` : text
}

/** The short index every conversation is told: each area's count and names, at most `max` characters. */
export function boardIndex (entries = [], max = 2400) {
  if (!entries.length) return ''
  const rows = AREAS.map(([id, label]) => {
    const es = sortArea(entries.filter(e => e.area === id), id)
    return es.length ? `- ${label} (${es.length}): ${es.map(e => `${e.office ? `${e.office} ` : ''}${e.name}${e.status === 'idea' ? ' (idea)' : ''}`).join('; ')}` : `- ${label}: nothing yet`
  })
  return cut(rows.join('\n'), max)
}

/** Court by office order, the timeline by its date, everything else by name. */
export function sortArea (es, area) {
  if (area === 'court') return es.slice().sort((a, b) => (OFFICES.indexOf(a.office || 'Other') - OFFICES.indexOf(b.office || 'Other')) || a.name.localeCompare(b.name))
  if (area === 'timeline') return es.slice().sort((a, b) => yearOf(a.when) - yearOf(b.when) || a.when.localeCompare(b.when))
  return es.slice().sort((a, b) => a.name.localeCompare(b.name))
}
const yearOf = w => { const m = /(-?\d{3,4})/.exec(String(w)); return m ? Number(m[1]) * (/bc|bce/i.test(w) ? -1 : 1) : 99999 }

// ------------------------------------------------------------------ reading the chronicle

const OFFICE_WORDS = [['Prince', /\bprince\b/i], ['Seneschal', /\bseneschal\b/i], ['Sheriff', /\bsheriff\b/i], ['Keeper of Elysium', /keeper of elysium/i], ['Harpy', /\bharp(y|ies)\b/i], ['Scourge', /\bscourge\b/i], ['Primogen', /\bprimogen\b/i], ['Baron', /\bbaron(ess)?\b/i], ['Hound', /\bhound\b/i]]

/** The court office named in a role line ('' if none). Reads only the role, so "hunted by the Sheriff" in a story doesn't count. */
export function officeOf (role = '') {
  const t = String(role)
  if (/\b(former|ex-|late|dead|wants to be|would-be|aspiring|rival of the|enemy of the|childe of the)\b/i.test(t)) return ''
  return OFFICE_WORDS.find(([, re]) => re.test(t))?.[0] ?? ''
}

/** Which area a Forge Lore location belongs to, from its subtype and words. */
export function locationArea ({ subtype = '', name = '', summary = '', text = '' } = {}) {
  const t = `${name} ${summary}`
  if (/elysium/i.test(t)) return 'elysia'
  if (subtype === 'haven' || /\bhaven\b/i.test(t)) return 'havens'
  if (/\b(rack|hunting ground|feeding ground|hunting|feeding)\b/i.test(`${t} ${text}`.slice(0, 1200)) && subtype !== 'district') return 'hunting'
  if (subtype === 'district' || /\b(domain|district|territory|turf)\b/i.test(t)) return 'domains'
  return 'domains'
}

/** Which area a Register organization belongs to. */
export const orgArea = org => (org.category === 'hunters' || (Number(org.standing) <= -2 && org.category !== 'sect') ? 'threats' : 'sects')

/**
 * What "port to the Forge" makes from an entry: a list of [cardType, data]. `has`: { actor(name), org(name),
 * lore(name) } tell whether the Forge already holds it, so the port updates instead of duplicating. `city`: for the
 * Memory section titles.
 */
export function portPlan (e, { has = {}, city = 'the city' } = {}) {
  const what = [e.office, e.summary].filter(Boolean).join(': ')
  const body = [e.summary, e.detail].filter(Boolean).join('\n\n')
  const memory = (title, text) => ['memory', { title, mode: 'append', text }]
  switch (e.area) {
    case 'court':
    case 'spcs': {
      const out = []
      if (has.actor?.(e.name)) out.push(['person', { name: e.name, note: [e.office && `${e.office} of ${city}.`, body].filter(Boolean).join(' ') }])
      else out.push(['npc', { request: `${`${e.name}${what ? `, ${what}` : ''}`.replace(/[.\s]+$/, '')}.${e.detail ? `\n${e.detail}` : ''}${e.ties.length ? `\nTies: ${e.ties.join(', ')}.` : ''}`, spcType: /ghoul/i.test(body) ? 'ghoul' : /\b(mortal|human|cop|detective|agent)\b/i.test(body) && !/\b(kindred|vampire|clan|embrace)/i.test(body) ? 'mortal' : 'vampire', tier: e.office === 'Prince' || e.office === 'Primogen' || e.office === 'Seneschal' ? 'elite' : e.office ? 'dangerous' : '', stance: '', place: '' }])
      if (e.area === 'court') out.push(memory(`The court of ${city}`, `- **${e.office || 'Court'}: ${e.name}**${e.summary ? `. ${e.summary}` : ''}`))
      return out
    }
    case 'sects':
    case 'threats':
      return [['org', { name: e.name, category: e.area === 'threats' ? (/inquisition|hunter|fbi|agency|cell|society|arcanum/i.test(`${e.name} ${body}`) ? 'hunters' : '') : (/camarilla|anarch|sabbat|court|movement|council/i.test(`${e.name} ${body}`) ? 'sect' : ''), kindLine: e.summary.slice(0, 200), wants: '', face: '', secrets: '', clockLabel: '', standing: 0, notes: e.detail }]]
    case 'domains':
    case 'havens':
    case 'elysia':
    case 'hunting': {
      const subtype = e.area === 'havens' ? 'haven' : e.area === 'domains' ? 'district' : e.area === 'elysia' ? 'landmark' : 'other'
      return [['place', { name: e.name, subtype, summary: e.summary, description: e.detail, feeding: e.area === 'hunting' ? e.detail : '', holder: e.ties.join(', '), memory: 'yes' }]]
    }
    case 'timeline':
      return [memory(`${city}: the timeline`, `- **${e.when || 'Undated'}**: ${e.name}${e.summary ? `. ${e.summary}` : ''}`)]
    case 'rumors':
      return [memory(`${city}: rumors on the street`, `- "${e.name}"${e.summary ? ` ${e.summary}` : ''}${e.truth ? ` (Storyteller: ${e.truth === 'half' ? 'half true' : e.truth}${e.detail ? `. ${e.detail}` : ''})` : ''}`)]
    default:
      return []
  }
}

// A one-line list item keyed by its bold name or quoted rumor ("- **Prince: Ada**…", "- "The rumor"…"), so porting a
// board entry again replaces its line in the Memory section instead of adding it twice.
export const lineKey = l => /^- (\*\*[^*]+\*\*|"[^"]+")/.exec(String(l).trim())?.[1] ?? ''
export function mergeLine (text, line) {
  const key = !line.includes('\n') && lineKey(line)
  const lines = String(text ?? '').split('\n')
  const i = key ? lines.findIndex(l => lineKey(l) === key) : -1
  if (i < 0) return `${String(text ?? '').trim()}\n\n${line}`.trim()
  lines[i] = line.trim()
  return lines.join('\n').trim()
}

/** The interview the Co-Storyteller runs for one area. */
export function interviewPrompt (area, city) {
  return `Help me build ${areaName(area).toLowerCase()} for ${city}. First read the city board (read_city_board) and the sheets of everyone already in it (read_characters), so you never ask what we already know. Then write it up the way you would run it: everything established, and every gap filled with your own concrete choices built from what exists (names, places, wants, what it costs the coterie), with your new choices marked as yours. Push back where something contradicts the sheets or makes the city less dangerous. Put what is established on the board with propose_board as "agreed" and your new choices as "idea". End with at most one question, only if the answer would change everything.`
}

export function pitchPrompt (area, city) {
  return `Pitch me three ideas for ${areaName(area).toLowerCase()} in ${city}, built out of what is already established (look at the city board and the chronicle first). Make each one specific, a little dangerous, and tied to at least one player character or existing SPC. Say which one you'd pick and why, and put all three on the board as ideas (propose_board, status "idea").`
}

export function auditPrompt (city) {
  return `Check the whole city build for ${city}. Read the city board (read_city_board with details), then cross-check it against the Chronicle Memory, the Register, the cast, the threads, the History and the journals. Report, most important first: contradictions (two sources that disagree, with both quoted briefly), gaps that will hurt at the table, and things that are established in the chronicle but missing from the board. For each fix you're sure of, propose the card (propose_board for the board, or the Forge card it needs). Then tell me the three things you'd build next.`
}
