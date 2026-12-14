/**
 * VtM Chronicle Suite — Forge: what the writing is about, and what it keeps out (0.45.0)
 *
 * Pure logic, no Foundry calls, so it is checked in Node.
 *
 * FOCUS: whether a character's prose is about their whole life, or about the
 * situation they are in right now (a trial, a captivity, tonight's mission).
 * Left alone, a model writes every section about whatever the request talks
 * about most, so a request full of "The Buy-In" becomes a profile about The
 * Buy-In. "Their whole life" (the default) keeps the present situation to
 * the end of Kindred Nights and one scheme.
 *
 * MOTIFS: words and images the Storyteller doesn't want the writing built on
 * (by default: audits, ledgers, paperwork, files, records...). They are sent
 * as a hard rule, and the Profile tab also checks the finished text and has
 * the AI rewrite only the passages that still use them (motifHits).
 *
 * SCENARIO_RULE: never invent facts about events and operations the chronicle
 * already has (who ran them, where, how the character got there).
 */

export const FOCUS = {
  life: 'Their whole life',
  balanced: 'Balanced',
  situation: 'The current situation'
}
export const DEFAULT_FOCUS = 'life'

const FOCUS_LINES = {
  life: 'FOCUS: the character\'s whole life. This entry must stay useful long after tonight. Write about who they are across their life: family and upbringing, work, the Embrace or turning point, their sire or maker, how they feed, what they want, the people in their life, what others say about them. Any situation they are caught up in right now (a current event, trial, captivity, mission or scenario named in the request) is only their present circumstance: it may close Kindred Nights in a paragraph and drive at most ONE scheme. Do not make the other schemes, the relationships, the whispers, Domain or Mask and Mien about it, and do not introduce established characters through their part in it.',
  balanced: '',
  situation: 'FOCUS: the current situation. The request names what the character is caught up in right now; centre Kindred Nights\' ending, the schemes and the relationships on it, while Mortal Days and the rest still cover their life.'
}

/** The focus line for a request ('' for balanced, which is the Forge's older behaviour). */
export const focusLine = focus => FOCUS_LINES[FOCUS[focus] ? focus : DEFAULT_FOCUS]

export const SCENARIO_RULE = 'Never invent facts about events, operations, trials or plots that the chronicle memory or the request already names: who planned, ran, staffed, funded or guarded them, where they happen, how the character came to be in them, or who reports to whom. Use only what you are given about them. Where the entry needs more, keep it vague, or propose it plainly in newLore. Established characters do only what the memory says they do; never hand them new actions, subordinates or schemes to make a plot work.'

// 0.55.2: only the words that turn into "the Ledger" / "the Compact" naming; plain nouns (records, files,
// archive...) are fine in a sentence and an information broker can hardly avoid them
export const DEFAULT_MOTIFS = ['audit', 'ledger', 'paperwork', 'dossier', 'spreadsheet', 'accounting', 'bookkeeping', 'invoice', 'clipboard', 'compact', 'accord', 'concord', 'charter', 'tally']

/** 0.55.2: plain nouns taken off the default list, and off a saved list once. */
export const DROPPED_MOTIFS_0552 = ['document', 'file', 'record', 'receipt', 'catalog', 'inventory', 'protocol', 'registry', 'archive']

/** 0.55.0: the words added to the default list, added once to a list the Storyteller already saved. */
export const ADDED_MOTIFS_055 = ['compact', 'accord', 'concord', 'charter', 'tally']

/** 0.55.0: the short form sent with EVERY Forge request (the long motifLine still goes with SPCs and profiles). */
export function motifRule (motifs) {
  const list = parseMotifs(motifs)
  if (!list.length) return ''
  return `KEEP OUT OF THE WRITING (a hard style rule from the Storyteller, for every name, title, line and description you write): never build a name, title, group, plot, image or turn of phrase on ${list.join(', ')}, their plurals, or anything like them (bureaucracy, records-keeping, formal agreements named like documents: no "the Ledger", no "the Compact", no "the Accord"). Not even figuratively. Reach instead for appetite, the body, ritual, performance, faith, family, music, territory, the city and its nights.`
}

/** Does any message already carry a KEEP OUT rule? Pure. */
export const hasMotifRule = messages => messages.some(m => String(typeof m.content === 'string' ? m.content : (m.content ?? []).map(p => p?.text ?? '').join(' ')).includes('KEEP OUT OF THE WRITING'))

/**
 * "audits, ledgers; paperwork" -> ['audits', 'ledgers', 'paperwork'] (trimmed, lower case, unique).
 * 0.56.0: up to 200 (it was 40, which silently dropped the end of the house banned phrases once they
 * were joined to the world list, so those were never checked).
 */
export function parseMotifs (text) {
  const list = Array.isArray(text) ? text : String(text ?? '').split(/[,;\n]/)
  return [...new Set(list.map(x => String(x).trim().toLowerCase()).filter(Boolean))].slice(0, 200)
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A word as a pattern for itself and its forms: plurals are folded ("audits" catches audit, auditing,
 * auditor; "inventory" catches inventories; "catalogue" catches catalog, cataloging). Only the plural
 * is stripped, never -ing/-ed, so "accounting" doesn't catch a Nightfeed "account".
 */
function pattern (word) {
  let w = word.toLowerCase().replace(/[^a-z' -]/g, '').trim()
  if (!w) return ''
  if (w.includes(' ')) return escapeRe(w).replace(/ /g, '\\s+')
  if (w.endsWith('ies')) w = `${w.slice(0, -3)}y`
  else if (w.length > 4 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1)
  if (w.endsWith('ue') && w.length > 5) w = w.slice(0, -2)
  if (w.endsWith('y') && w.length > 4) return `${escapeRe(w.slice(0, -1))}(?:y|ie)`
  return escapeRe(w)
}

const motifRe = motifs => {
  const parts = motifs.map(pattern).filter(Boolean)
  return parts.length ? new RegExp(`\\b(?:${parts.join('|')})[a-z]*`, 'gi') : null
}

/** The banned words a piece of text uses, as found (lower case, unique). */
export function motifHits (text, motifs) {
  const re = motifRe(parseMotifs(motifs))
  if (!re || !text) return []
  return [...new Set((String(text).match(re) ?? []).map(x => x.toLowerCase()))]
}

/** The rule sent with a request ('' with an empty list). */
export function motifLine (motifs) {
  const list = parseMotifs(motifs)
  if (!list.length) return ''
  return `KEEP OUT OF THE WRITING (a hard style rule from the Storyteller): do not build any title, plot, scheme, image, metaphor or turn of phrase on ${list.join(', ')}, or on anything like them (bureaucracy, records-keeping, investigation by paperwork). Not even figuratively: no "auditing" a room, no "cataloguing" weaknesses, no mental "ledger". Reach instead for appetite, the body, ritual, performance, faith, family, music, territory, the city and its nights.`
}

/**
 * Which fields of a finished profile still use a banned motif: [{ field, label, hits }].
 * `profile` is the normalized profile (spec-profile.js).
 */
export function profileMotifHits (profile, motifs) {
  if (!profile) return []
  const out = []
  const check = (field, label, text) => {
    const hits = motifHits(text, motifs)
    if (hits.length) out.push({ field, label, hits })
  }
  for (const k of ['epitaph', 'quote', 'mortalTitle', 'mortalDays', 'nightsTitle', 'nights', 'mask', 'mien', 'presentation', 'firstAppearance', 'escalation', 'portrayal', 'breakingPoint']) check(k, k, profile[k])
  ;(profile.sampleLines ?? []).forEach((l, i) => check('sampleLines', `sampleLines[${i}]`, l))
  ;(profile.schemes ?? []).forEach((s, i) => check('schemes', `schemes[${i}] ("${s.title}")`, `${s.title} ${s.text}`))
  ;(profile.domain ?? []).forEach((d, i) => check('domain', `domain[${i}] ("${d.name}")`, `${d.name} ${d.text}`))
  ;(profile.tools ?? []).forEach((t, i) => check('tools', `tools[${i}] ("${t.name}")`, `${t.name} ${t.text}`))
  ;(profile.relationships ?? []).forEach((r, i) => check('relationships', `relationships[${i}]`, r.text))
  ;(profile.whispers ?? []).forEach((w, i) => check('whispers', `whispers[${i}] ("${w.title}")`, `${w.title} ${w.text} ${w.explanation ?? ''} ${w.evidence ?? ''}`))
  return out
}

/** The revision instruction that rewrites only the fields still using a banned motif ('' when none do). */
export function motifRewriteInstruction (hits, motifs) {
  if (!hits.length) return ''
  return `Some passages still lean on motifs the Storyteller has banned (${parseMotifs(motifs).join(', ')}). Rewrite ONLY these fields so none of them uses those words or the imagery behind them; keep every fact, name, rating and roughly the same length, and change the idea, not just the word (no swapping "ledger" for "record" or "tally"). Fields:\n${hits.map(h => `- ${h.label}: uses ${h.hits.join(', ')}`).join('\n')}\nFor a list field, give the complete new list as usual.`
}

/**
 * 0.56.0: which SPC fields still use a banned word or phrase: [{ label, hits }]. Shared by the Create
 * tab, Quick SPC (Night Desk, Co-Storyteller) and Revise, so every SPC path is checked the same way.
 */
export function spcMotifHits (spec, motifs, { except = null } = {}) {
  if (!spec) return []
  // 0.56.0 `except`: the version before a fine-tune; a field it already had word for word is not this edit's
  const old = except ? new Map(spcFields(except)) : null
  return spcFields(spec).filter(([label, text]) => !old || old.get(label) !== text).map(([label, text]) => ({ label, hits: motifHits(text, motifs) })).filter(h => h.hits.length)
}

function spcFields (spec) {
  const fields = [
    ['title', spec.title],
    ['summary', spec.summary],
    ...Object.entries(spec.bio ?? {}).map(([k, v]) => [`bio.${k}`, Array.isArray(v) ? v.join(' ') : v]),
    ...(spec.traits ?? []).map((t, i) => [`traits[${i}] ("${t.name}")`, `${t.name} ${t.text ?? ''}`])
  ]
  return fields.map(([label, text]) => [label, typeof text === 'string' ? text : ''])
}

/** 0.56.0: profileMotifHits, leaving out fields that are word for word what `before` had (a fine-tune's untouched text). */
export function changedProfileMotifHits (profile, before, motifs) {
  const hits = profileMotifHits(profile, motifs)
  if (!before) return hits
  return hits.filter(h => JSON.stringify(profile[h.field] ?? null) !== JSON.stringify(before[h.field] ?? null))
}

/** 0.56.0: the check result for the "Rules used" readout: what was found at first, and what is still there. */
export function styleCheck (before = [], after = []) {
  const words = list => [...new Set(list.flatMap(h => h.hits))]
  return { ran: true, found: words(before), left: words(after) }
}
