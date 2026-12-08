/**
 * VtM Chronicle Suite — Co-Storyteller: change cards (pure logic)
 *
 * Every change the Co-Storyteller wants to make arrives as a card: its type,
 * the fields the Storyteller can edit, and whether it has been applied or
 * dismissed. The propose_ tools (tools.js) and the JSON fallback both come
 * through cardFromTool. apply.js does the writing, only when Apply is pressed.
 * No Foundry calls here, so it is checked in Node.
 */

import { AREA_IDS, OFFICES, TRUTHS, areaName } from './board.js'

const str = (v, max = 20000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).trim().slice(0, max))
const list = v => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[;\n,]/) : []).map(x => str(x, 160)).filter(Boolean)
const oneOf = (v, options, fallback) => (options.includes(String(v ?? '').toLowerCase()) ? String(v).toLowerCase() : fallback)

// The Forge's own SPC types and threat tiers (spec-spc.js)
export const SPC_TYPES = ['', 'mortal', 'ghoul', 'vampire', 'hunter', 'werewolf']
export const TIERS = ['', 'minor', 'competent', 'dangerous', 'elite']
export const STANCES = ['', 'ally', 'friendly', 'neutral', 'wary', 'rival', 'enemy']
export const BOON_LEVELS = ['Trivial', 'Minor', 'Major', 'Blood', 'Life']
export const ORG_CATEGORIES = ['', 'sect', 'clan', 'coterie', 'cult', 'hunters', 'mortal', 'other']
export const PLACE_KINDS = ['haven', 'club', 'district', 'landmark', 'business', 'other']
// Dead Drop's job kinds (vtm-chronicle-phone-jobs rules.js JOB_TYPES)
export const JOB_KINDS = ['pickup', 'collect', 'tail', 'retrieve', 'honey', 'message', 'wet', 'cleanup', 'escort', 'protect', 'custom']
export const JOB_BOONS = ['', 'Trivial', 'Minor', 'Major']

/**
 * The card types. fields: [key, label, kind, options?]. kind: 'text' | 'area' | 'select' | 'list' (comma separated) | 'number'.
 * `title` is the card's headline from its data.
 */
export const CARD_TYPES = {
  memory: {
    label: 'Chronicle Memory',
    icon: 'fa-brain',
    tool: 'propose_memory',
    fields: [['title', 'Section', 'text'], ['mode', 'How', 'select', ['append', 'replace', 'new']], ['text', 'Text', 'area']],
    title: d => d.title || 'Memory section'
  },
  thread: {
    label: 'Story thread',
    icon: 'fa-route',
    tool: 'propose_thread',
    fields: [['title', 'Thread', 'text'], ['status', 'Status', 'select', ['open', 'dormant', 'resolved']], ['detail', 'Where it stands', 'area'], ['ties', 'Ties (comma separated)', 'list']],
    title: d => d.title || 'Thread'
  },
  org: {
    label: 'Register',
    icon: 'fa-landmark',
    tool: 'propose_org',
    fields: [['name', 'Organization', 'text'], ['category', 'Kind', 'select', ORG_CATEGORIES], ['kindLine', 'One line', 'text'], ['wants', 'What they want', 'area'], ['face', 'The face they show', 'area'], ['secrets', 'Secret (GM only)', 'area'], ['clockLabel', 'Their next move (clock)', 'text'], ['standing', 'Standing step (-1, 0, +1)', 'number'], ['notes', 'Notes to add', 'area']],
    title: d => d.name || 'Organization'
  },
  boon: {
    label: 'Boon',
    icon: 'fa-handshake',
    tool: 'propose_boon',
    fields: [['debtor', 'Who owes', 'text'], ['creditor', 'Owed to', 'text'], ['level', 'Weight', 'select', BOON_LEVELS], ['what', 'For what', 'text'], ['status', 'Status', 'select', ['owed', 'called', 'paid', 'broken']], ['note', 'Note', 'text']],
    title: d => `${d.debtor || '?'} owes ${d.creditor || '?'}`
  },
  person: {
    label: 'GM note on a character',
    icon: 'fa-user-pen',
    tool: 'propose_person_note',
    fields: [['name', 'Character', 'text'], ['note', 'Note', 'area']],
    title: d => d.name || 'Character'
  },
  npc: {
    label: 'New SPC',
    icon: 'fa-user-secret',
    tool: 'propose_npc',
    fields: [['request', 'Who they are (the Forge builds the sheet from this)', 'area'], ['spcType', 'Type', 'select', SPC_TYPES], ['tier', 'Tier', 'select', TIERS], ['stance', 'Stance to the coterie', 'select', STANCES], ['place', 'Where they are found', 'text']],
    title: d => (d.request || 'SPC').split(/[.,:;\n]/)[0].slice(0, 80)
  },
  journal: {
    label: 'Journal page',
    icon: 'fa-book',
    tool: 'propose_journal',
    fields: [['journal', 'Journal', 'text'], ['page', 'Page', 'text'], ['mode', 'How', 'select', ['replace', 'append']], ['text', 'Text (markdown)', 'area']],
    title: d => `${d.journal || 'Journal'}${d.page ? ` › ${d.page}` : ''}`
  },
  board: {
    label: 'City board',
    icon: 'fa-city',
    tool: 'propose_board',
    fields: [['area', 'Area', 'select', AREA_IDS], ['name', 'Name', 'text'], ['status', 'Status', 'select', ['idea', 'agreed']], ['office', 'Court office', 'select', ['', ...OFFICES]], ['when', 'When (timeline)', 'text'], ['truth', 'Is the rumor true?', 'select', TRUTHS], ['summary', 'In a line or two', 'area'], ['detail', 'Detail', 'area'], ['ties', 'Ties (comma separated)', 'list']],
    title: d => `${areaName(d.area)}: ${d.office ? `${d.office} ` : ''}${d.name || '?'}`
  },
  place: {
    label: 'Forge Lore place',
    icon: 'fa-location-dot',
    tool: 'propose_place',
    fields: [['name', 'Place', 'text'], ['subtype', 'Kind', 'select', PLACE_KINDS], ['memory', 'Also in the Memory', 'select', ['yes', 'no']], ['summary', 'In a line or two', 'area'], ['description', 'Description', 'area'], ['atmosphere', 'Atmosphere', 'area'], ['holder', 'Who holds it', 'text'], ['feeding', 'Feeding and the Masquerade', 'area'], ['secrets', 'Secrets (GM only)', 'area']],
    title: d => d.name || 'Place'
  },
  job: {
    label: 'Dead Drop job',
    icon: 'fa-envelope',
    tool: 'propose_job',
    fields: [['giver', 'From (the SPC who offers it)', 'text'], ['type', 'Kind of job', 'select', JOB_KINDS], ['title', 'Job name', 'text'], ['pitch', 'The text they send', 'area'], ['place', 'Where', 'text'], ['cash', 'Pay in dollars', 'number'], ['boon', 'Plus a boon', 'select', JOB_BOONS], ['offerTo', 'Offer to (comma separated; blank = the open board)', 'list'], ['brief', 'What the crew learns once in', 'area'], ['secret', 'What is really going on (GM only)', 'area']],
    title: d => `${d.giver ? `${d.giver}: ` : ''}${d.title || 'a job'}`
  },
  chat: {
    label: 'To the players\' chat',
    icon: 'fa-comment-dots',
    tool: 'propose_chat',
    fields: [['text', 'Text', 'area'], ['speaker', 'Speaker (blank = the narrator)', 'text'], ['to', 'Who sees it', 'select', ['everyone', 'gm', 'player']], ['player', 'Player or character (when "player")', 'text']],
    title: d => (d.speaker ? `${d.speaker} says` : 'Read aloud')
  }
}

export const TOOL_TO_TYPE = Object.fromEntries(Object.entries(CARD_TYPES).map(([type, t]) => [t.tool, type]))

/** A card's data in its one shape for its type. */
export function normalizeData (type, raw = {}) {
  const r = raw ?? {}
  switch (type) {
    case 'memory': return { title: str(r.title ?? r.section, 160), mode: oneOf(r.mode, ['append', 'replace', 'new'], 'append'), text: str(r.text) }
    case 'thread': return { id: str(r.id, 40), title: str(r.title, 200), status: oneOf(r.status, ['open', 'dormant', 'resolved'], 'open'), detail: str(r.detail, 1500), ties: list(r.ties).slice(0, 12) }
    case 'org': {
      const step = Math.sign(Math.round(Number(r.standing) || 0))
      return { id: str(r.id, 40), name: str(r.name, 120), category: oneOf(r.category, ORG_CATEGORIES, ''), kindLine: str(r.kindLine ?? r.kind_line, 200), wants: str(r.wants, 2000), face: str(r.face, 1200), secrets: str(r.secrets ?? r.secret, 2000), clockLabel: str(r.clockLabel ?? r.clock_label ?? r.clock, 200), standing: step, notes: str(r.notes, 4000) }
    }
    case 'boon': return { id: str(r.id, 40), debtor: str(r.debtor, 120), creditor: str(r.creditor, 120), level: BOON_LEVELS.find(l => l.toLowerCase() === str(r.level, 20).toLowerCase()) ?? 'Minor', what: str(r.what, 600), status: oneOf(r.status, ['owed', 'called', 'paid', 'broken'], 'owed'), note: str(r.note, 600) }
    case 'person': return { name: str(r.name, 120), note: str(r.note, 4000) }
    case 'npc': return { request: str(r.request ?? r.description, 4000), spcType: oneOf(r.spcType ?? r.type, SPC_TYPES, ''), tier: oneOf(r.tier, TIERS, ''), stance: oneOf(r.stance, STANCES, ''), place: str(r.place, 200) }
    case 'journal': return { journal: str(r.journal, 160), page: str(r.page, 160), mode: oneOf(r.mode, ['replace', 'append'], 'replace'), text: str(r.text) }
    case 'board': return { id: str(r.id, 40), area: oneOf(r.area, AREA_IDS, 'spcs'), name: str(r.name, 160), status: oneOf(r.status, ['idea', 'agreed'], 'idea'), office: OFFICES.find(o => o.toLowerCase() === str(r.office, 40).toLowerCase()) ?? '', when: str(r.when, 80), truth: oneOf(r.truth, TRUTHS, ''), summary: str(r.summary, 600), detail: str(r.detail, 6000), ties: list(r.ties).slice(0, 16) }
    case 'place': return { name: str(r.name, 120), subtype: oneOf(r.subtype ?? r.kind, PLACE_KINDS, 'other'), memory: oneOf(r.memory, ['yes', 'no'], 'yes'), summary: str(r.summary, 600), description: str(r.description, 4000), atmosphere: str(r.atmosphere, 2000), holder: str(r.holder, 400), feeding: str(r.feeding, 2000), secrets: str(r.secrets, 3000) }
    case 'job': return { giver: str(r.giver ?? r.from, 120), type: oneOf(r.type ?? r.kind, JOB_KINDS, 'custom'), title: str(r.title, 80), pitch: str(r.pitch ?? r.text, 600), place: str(r.place ?? r.where, 160), cash: Math.max(0, Math.round(Number(String(r.cash ?? r.pay ?? 0).replace(/[$,]/g, '')) || 0)), boon: JOB_BOONS.find(b => b.toLowerCase() === str(r.boon, 20).toLowerCase()) ?? '', offerTo: list(r.offerTo ?? r.offer_to ?? r.to).slice(0, 8), brief: str(r.brief, 1200), secret: str(r.secret, 1200) }
    case 'chat': return { text: str(r.text, 6000), speaker: str(r.speaker, 120), to: oneOf(r.to, ['everyone', 'gm', 'player'], 'everyone'), player: str(r.player, 120) }
    default: return {}
  }
}

/** What's missing before a card can be applied ('' when it is ready). */
export function cardProblem (type, d) {
  switch (type) {
    case 'memory': return !d.title ? 'Name the section.' : !d.text ? 'Write the text.' : ''
    case 'thread': return d.title ? '' : 'Name the thread.'
    case 'org': return d.name ? '' : 'Name the organization.'
    case 'boon': return d.debtor && d.creditor ? '' : 'Say who owes whom.'
    case 'person': return !d.name ? 'Name the character.' : !d.note ? 'Write the note.' : ''
    case 'npc': return d.request ? '' : 'Describe the SPC.'
    case 'journal': return !d.journal ? 'Name the journal.' : !d.text ? 'Write the text.' : ''
    case 'board': return d.name ? '' : 'Name it.'
    case 'place': return d.name ? '' : 'Name the place.'
    case 'job': return !d.giver ? 'Say which SPC offers it.' : !d.title && !d.pitch ? 'Write the job.' : ''
    case 'chat': return !d.text ? 'Write the text.' : d.to === 'player' && !d.player ? 'Name the player or character.' : ''
    default: return 'Unknown card.'
  }
}

let seq = 0
const newId = () => `c${Date.now().toString(36)}${(seq++).toString(36)}`

/** A new card from a propose_ tool call, or null when the tool isn't one. */
export function cardFromTool (tool, args = {}) {
  const type = TOOL_TO_TYPE[tool]
  if (!type) return null
  return { id: newId(), type, data: normalizeData(type, args), why: str(args?.why, 400), status: 'pending', result: '' }
}

/** A blank card of a type (the Storyteller's own "+ card"). */
export function blankCard (type, data = {}, { why = '', link = null } = {}) {
  if (!CARD_TYPES[type]) return null
  return { id: newId(), type, data: normalizeData(type, data), why, status: 'pending', result: '', ...(link ? { link } : {}) }
}

/** A card's data from the form's values (strings), back in shape. */
export function cardFromForm (card, values = {}) {
  const t = CARD_TYPES[card.type]
  const next = { ...card.data }
  for (const [key, , kind] of t.fields) {
    if (!(key in values)) continue
    next[key] = kind === 'list' ? list(values[key]) : values[key]
  }
  return { ...card, data: normalizeData(card.type, next) }
}

/**
 * The line the next turn tells the model, so it knows what the Storyteller did with its cards:
 * "APPLIED: Story thread "The ledger" (updated). DISMISSED: Boon "Ned owes Rosa"."
 */
export function cardOutcomes (cards = []) {
  const done = cards.filter(c => c.status === 'applied' && !c.told)
  const gone = cards.filter(c => c.status === 'dismissed' && !c.told)
  if (!done.length && !gone.length) return ''
  const name = c => `${CARD_TYPES[c.type]?.label ?? c.type} "${CARD_TYPES[c.type]?.title(c.data) ?? ''}"`
  const parts = []
  if (done.length) parts.push(`APPLIED by the Storyteller: ${done.map(c => `${name(c)}${c.result ? ` (${c.result})` : ''}`).join('; ')}.`)
  if (gone.length) parts.push(`DISMISSED by the Storyteller (don't propose these again unless asked): ${gone.map(name).join('; ')}.`)
  return parts.join(' ')
}
