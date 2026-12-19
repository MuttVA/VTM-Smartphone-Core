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

/**
 * 0.65.0 OPEN QUESTIONS: the Icarus profile named his sire (a Real Names pick), invented a birthplace,
 * parents' jobs, an Embrace month, a founding year, a leaseholder and a booking deal, all of which the
 * blueprint had left open on purpose. The notes used to say "where they leave gaps, fill them to fit".
 */
export const OPEN_GAPS = 'OPEN QUESTIONS STAY OPEN: when the request gives the character\'s history (a brief, blueprint, canon or background notes), those are the facts. Do not add what it leaves out: no new named people (a sire, parents, lovers, employers, promoters), birthplaces or hometowns, months or exact dates beyond what it gives, owners, leaseholders, contracts, debts, deals, bookings or past events. Say less instead: "his sire", "a circus family", "in 2016". A sire or domitor the request leaves unnamed stays unnamed, on the sheet too. Ordinary texture is fine (habits, food, the route they drive, how a room looks). If an invented fact would really help the Storyteller, propose it in newLore where there is one, never state it as fact in the entry. Only a short request with no history (a one-line concept) leaves such details to you.'

/**
 * 0.66.0: custom powers are real sheet powers. Icarus's Pyrophilia and his Blood Sorcery paths only
 * reached the stat note; now each becomes a power item under its Discipline (and a world Item in
 * Forge Custom Powers).
 */
export const CUSTOM_POWERS = 'Custom powers: every custom, homebrew or signature power, technique or ritual the request, notes or must-include list names (for example a personal fire technique), and every Blood Sorcery path it names, goes on the sheet as a power, under the Discipline it belongs to. Blood Sorcery paths are Blood Sorcery ("sorcery") powers: use the CHRONICLE LIBRARY powers of that path (e.g. Path of Flames, Path of Blood) at their levels, and Blood Sorcery dots equal the highest path rating. A custom technique goes under the Discipline it is mainly built on (Presence for crowd effects, Auspex for senses, and so on), with any second Discipline it needs in "amalgam". Give each custom one its exact name as written, a "level" no higher than that Discipline\'s dots, "cost", and a full "system": the dice pool, Difficulty, cost, what it does, how long, and its limits, as the request states them (invent only what the request leaves out, and keep it small). These count on top of the one-power-per-dot powers. Never leave a named custom power only in prose.'

export const SCENARIO_RULE = 'Never invent facts about events, operations, trials or plots that the chronicle memory or the request already names: who planned, ran, staffed, funded or guarded them, where they happen, how the character came to be in them, or who reports to whom. Use only what you are given about them. Where the entry needs more, keep it vague, or propose it plainly in newLore. Established characters do only what the memory says they do; never hand them new actions, subordinates or schemes to make a plot work.'

/**
 * 0.57.0 PLAIN VOICE: the built-in prompts asked for "publishable" sourcebook prose with "evocative"
 * subtitles, and Claude-class models answer that with literary fiction (Poorly, 2026-12-15: "flowery,
 * poetic, purple"). This rule goes into the SPC, profile sheet and profile prose system prompts, and
 * purpleHits() below catches the tics that still get through, so the after-write check rewrites them.
 */
export const PLAIN_VOICE = 'PLAIN VOICE (a house rule for every line of prose you write): write it the way a Storyteller writes a dossier on a person, not the way a novelist writes about them. State the facts straight, in ordinary sentences: who they are, what they did and when, what they want, what they have, who they owe and who owes them, what they are doing now and what happens next. Name the actual thing: the person, the place, the amount, the crime, the threat. Put a detail in only when a Storyteller could use it at the table (a name, a place, a price, a habit, a weakness, a lever), never for colour. Do not tell events as little scenes or anecdotes, and do not build a paragraph or a list item toward a turn or a closing line; the last sentence is just the next fact. The GTA feel lives in the facts (crime, money, sex, sleaze, violence), never in the phrasing. Do NOT write: sentence fragments or strings of short punchy sentences; one-liners, twists or punchlines to end a paragraph, scheme, hook or entry; mirrored epigrams ("The madness is the clan\'s. The coldness is hers."); colon labels inside prose ("Her method:"); "not X, just Y" reversals and their two-sentence form ("The money is not the obstacle. The crowd is."); similes and metaphors of any kind ("he feeds the way a greedy man eats", "a liability with a camera and a mouth"); objects, places, groups or institutions acting like people ("the asphalt hasn\'t noticed", "a garage that kept no opinion about women", "the Camarilla would rather not read her name"); clever summary phrases where the plain fact belongs ("a mark in a city full of them", "worth more than money"); strings of abstract words; "an almost unnatural quality of...". Not this: "Her subscription content and the cash she took make her a liability with a camera and a mouth, and the Camarilla would rather not read her name in a story about a man who came to her door." This: "She has explicit videos online and is holding cash that belongs to her old boss. If she is hurt or goes missing, the story could reach the press and lead back to Kindred, so the Sheriff wants it kept quiet." Not this: "She learned to weld in a garage that kept no opinion about women as long as the work came out square." This: "She learned to weld at a bicycle repair shop. Two flying schools turned her down because she was a woman."'

/** The tics PLAIN_VOICE bans, as patterns; each match counts once. Labels show in the Rules used readout. */
const AUX = '(?<!\\b(?:did|does|do|was|were|is|are|am|had|has|have|could|would|will|can|should|must|might|may)\\s)'
const PURPLE = [
  ['"not X, just Y"', new RegExp(`${AUX}\\bnot (?:for |to |about |because |out of |with |in |as )?[^.;:!?\\n—–]{1,40}?[,;—–]\\s*(?:just|but|only|simply)\\b`, 'gi')],
  ['"the way others..." simile', /\b(?:in )?the way (?:that )?(?:other|most|some|people|children|men|women|someone|anyone|only)\b/gi],
  ['"in a way that"', /\bin (?:the|a) way (?:that|which)\b/gi],
  ['"almost unnatural..."', /\b(?:almost|nearly) (?:unnatural|unbearable|religious|holy|sacred|reverent|tender|devotional|mystical|inhuman)\b/gi],
  ['"a quality of"', /\b(?:a|an|the) (?:[a-z]+ ){0,2}quality of\b/gi],
  ['"something like grief"', /\bsomething (?:like|akin to|close to|approaching) (?:grief|love|reverence|devotion|tenderness|awe|worship|longing|faith|peace|joy|mercy|hunger)\b/gi],
  ['abstract triad', /[:—–]\s*[a-z]+,\s+[a-z]+,\s+(?:and\s+)?[a-z]+ing\b/g],
  ['"everything that followed"', /\beverything (?:that )?(?:followed|came after)\b/gi],
  ['"something he could not name"', /\b(?:something|a feeling|a thing) (?:he|she|they|no one) (?:could|can)(?:not|n't) (?:name|explain)\b/gi],
  // 0.57.3: the punchy, clipped tics an over-corrected "plain" prompt produces
  ['colon label', /(?:^|[.!?]\s+)(?:Her|His|Their|The) (?:method|problem|catch|play|plan|price|rule|tell|trick|move|angle|hook|twist|risk|cost|bet|move)(?: is| was)?:/g],
  ['"until X becomes Y"', /\buntil (?:the )?[a-z]+ becomes [a-z]+\b/gi],
  ['"...and enjoying it"', /,?\s+and (?:she |he |they )?(?:is |are |was )?(?:enjoying|loving|loves|likes|savoring|savouring) (?:it|every minute(?: of it)?)\./gi],
  ['mirrored epigram', /\b(?:is|was|are) (?:hers|his|theirs|the [a-z]+'s)\./gi],
  // 0.57.5: "The money is not the obstacle. The crowd is." (Ọdẹwálé, 2026-12-16)
  ['"not A. B is." reversal', /\b(?:(?:is|was|are|were) not|isn't|wasn't|aren't|weren't) (?:the |a |an |his |her |their |its )?[a-z][\w' -]{0,30}\.\s+(?:The|Her|His|Their|Its|It|That|What)\b[^.!?]{0,40}?\b(?:is|was|are|were)\b/g],
  // 0.58.0: things that act like people and novelist similes (the Runner dry runs: "the asphalt hasn't
  // noticed", the 7 "thinking about quitting", carpet shampoo "losing a fight"; "feeds the way a greedy man eats")
  ['things acting like people', /\b(?:asphalt|sign|neon|city|valley|desert|heat|air|night|street|building|carpet|shampoo|smell|room|house|wind|light|moon|town|Strip|walls?|door|motel|casino|7|L)\b[^.!?\n]{0,25}?\b(?:hasn't noticed|has not noticed|doesn't care|does not care|thinking about (?:quitting|dying|leaving)|losing a fight|loses? the fight|holds? (?:its|her|his) breath|breathes|sighs|whispers|hums with|eating [a-z ]{0,15}alive|swallows?|swallowed|forgot(?:ten)? how)\b/g],
  ['"the way a man eats" simile', /\bthe way (?:a|an) (?:[a-z]+ ){1,2}(?:eats|drinks|prays|reads|loves|hunts|counts|smiles|waits|watches|kisses|breathes|sleeps)\b/gi],
  // 0.61.0: riddle-style hooks and storybook profiles (Poorly, 2026-12-16: Odessa Price, a dancer's hooks)
  ['groups or institutions acting like people', /\b(?:the )?(?:Camarilla|Anarchs|Court|Prince's court|Primogen|Chantry|city|town|Strip|garage|shop|neighborhood|neighbourhood|department|family|church|street|desert|club|casino)\b[^.!?\n]{0,12}?\b(?:would rather (?:not|have)|kept no opinion|keeps no opinion|has no opinion|had no opinion|never forgave|never forgets|forgives|remembers who|knows better)\b/g],
  ['metaphor for a person', /\b(?:a|an) (?:liability|problem|risk|loose end|time bomb|walking [a-z]+|ghost|mark|threat) with (?:a|an) [a-z]+ and (?:a|an) [a-z]+\b/gi],
  ['clever summary closer', /\b(?:in a (?:city|town|room|world) full of (?:them|those|people like (?:her|him|them))|which is worth more than (?:money|cash|gold|any of it)|worth more than money)\b/gi],
  ['purple word', /\b(?:luminous|ineffabl[ey]|liminal|ethereal|gossamer|achingly|exquisite(?:ly)?|transcendent|reverent(?:ly)?|incandescent|ephemeral|languid(?:ly)?|sublime|numinous|elegiac|wistful(?:ly)?|resplendent)\b/gi]
]

/** Is the purple check on? A world setting (style-ui.js); pure code defaults to on. */
let plainCheck = true
export const setPlainCheck = on => { plainCheck = on !== false }
export const plainCheckOn = () => plainCheck

/**
 * 0.57.0: the purple tics in a piece of text, as [{ label, text }] (every match). Pure.
 */
export function purpleMatches (text) {
  if (!text) return []
  const out = []
  for (const [label, re] of PURPLE) for (const m of String(text).matchAll(re)) out.push({ label, text: m[0].replace(/^[.!?]\s*/, '').trim() })
  // 0.57.3: three or more short sentences (6 words or fewer) in a row read clipped
  for (const para of String(text).split(/\n+/)) {
    const sentences = para.match(/[^.!?]+[.!?]+["”’)]*/g) ?? []
    let run = []
    const flush = () => { if (run.length >= 3) out.push({ label: 'string of short sentences', text: run.join(' ') }); run = [] }
    for (const raw of sentences) {
      const t = raw.trim()
      if (t.split(/\s+/).filter(Boolean).length <= 6) run.push(t)
      else flush()
    }
    flush()
  }
  return out
}

/**
 * The hits a field reports for the rewrite: '' list unless it has at least `min` tics (one stray
 * reversal in a long biography is fine; two or more is a voice). Each hit reads 'purple: "..."'.
 */
export function purpleHits (text, min = null) {
  if (!plainCheck) return []
  const m = purpleMatches(text)
  // 0.57.5: a short passage (a scheme, a whisper, under 150 words) is flagged on one tic; a long one on two
  const need = min ?? (String(text ?? '').split(/\s+/).filter(Boolean).length < 150 ? 1 : 2)
  if (m.length < need) return []
  return [...new Set(m.map(x => `purple: "${x.text.length > 50 ? `${x.text.slice(0, 47)}...` : x.text}"`))]
}

const isPurple = h => h.startsWith('purple: ')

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
  // 0.57.0: prose fields are also checked for purple writing (titles, quotes and sample lines are not)
  const check = (field, label, text, prose = true) => {
    const hits = [...motifHits(text, motifs), ...(prose ? purpleHits(text) : [])]
    if (hits.length) out.push({ field, label, hits })
  }
  for (const k of ['epitaph', 'quote', 'mortalTitle', 'nightsTitle']) check(k, k, profile[k], false)
  for (const k of ['mortalDays', 'nights', 'mask', 'mien', 'manner', 'presentation', 'firstAppearance', 'escalation', 'portrayal', 'breakingPoint']) check(k, k, profile[k])
  ;(profile.sampleLines ?? []).forEach((l, i) => check('sampleLines', `sampleLines[${i}]`, l, false))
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
  const banned = hits.some(h => h.hits.some(x => !isPurple(x)))
  const purple = hits.some(h => h.hits.some(isPurple))
  const why = [
    banned ? `Some passages still lean on motifs the Storyteller has banned (${parseMotifs(motifs).join(', ')}): change the idea, not just the word (no swapping "ledger" for "record" or "tally").` : '',
    // 0.57.0: the purple-writing check
    purple ? `Some passages read purple: literary-fiction cadence instead of the house's plain voice. Say each thing plainly, as a fact about what the person did, took, paid, wanted or said; drop the reversals ("not X, just Y"), the similes and metaphors, the things and groups that act like people, the little scenes and closing beats, the strings of abstract words and the wise-sounding closing lines. ${PLAIN_VOICE}` : ''
  ].filter(Boolean).join(' ')
  return `${why}\nRewrite ONLY these fields; keep every fact, name, rating and roughly the same length. Fields:\n${hits.map(h => `- ${h.label}: uses ${h.hits.join(', ')}`).join('\n')}\nFor a list field, give the complete new list as usual.`
}

/**
 * 0.56.0: which SPC fields still use a banned word or phrase: [{ label, hits }]. Shared by the Create
 * tab, Quick SPC (Night Desk, Co-Storyteller) and Revise, so every SPC path is checked the same way.
 */
export function spcMotifHits (spec, motifs, { except = null } = {}) {
  if (!spec) return []
  // 0.56.0 `except`: the version before a fine-tune; a field it already had word for word is not this edit's
  const old = except ? new Map(spcFields(except)) : null
  // 0.57.0: the written parts (summary, bio) are also checked for purple writing
  return spcFields(spec).filter(([label, text]) => !old || old.get(label) !== text).map(([label, text]) => ({ label, hits: [...motifHits(text, motifs), ...(label === 'summary' || label.startsWith('bio.') ? purpleHits(text) : [])] })).filter(h => h.hits.length)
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
