/**
 * VtM Chronicle Suite — Forge: book profiles
 *
 * Pure logic, no Foundry calls. The prose half of a book-ready character
 * profile, written in the Storyteller's own section order: masthead, Mortal
 * Days, Kindred Nights, Plots and Schemes, Domain and Haven, Thralls and
 * Tools, Kindred Relationships, Whispers, Mask and Mien, Traits, then a
 * separate STORYTELLER UTILITY block (truth ledger, canon connections, new
 * lore, knowledge boundaries...) that never appears in player-facing copy.
 *
 * Rendering goes through a tiny block model (headings, paragraphs, bold-label
 * lines, list items) so ONE structure serves Markdown (for the manuscript),
 * HTML (for the journal), and public-only vs full copy.
 */

import { traitLines, bookStatLines, CHAR_TYPES } from './spec-sheet.js'
import { squash, clip } from './vocab.js'
import { chronicleCity } from './chronicle.js'
import { arrivalGap } from './arrival.js'

/**
 * Importance tiers, calibrated against the character entries of a published V5 city sourcebook:
 * its Prince runs about 2,650 words, most of its cast 1,400-2,300, the shortest about 1,150-1,350.
 * The Storyteller asked for the book's shape with each tier raised by about 200 words, so the
 * prose targets below sit about 200 above the matching book entries (the stat block adds roughly
 * another 200 on the page). `words` is the whole prose target; `budget` is each section's own
 * approximate length (a model holds a per-field number far better than a running total);
 * `counts` is [min, max] items per repeating section.
 */
export const PROFILE_TIERS = {
  prince: {
    label: 'Prince or Archon (longest)',
    who: "the city's ruler or a figure of that weight: a Prince, a Baron of the whole city, an Archon or a Justicar",
    words: [3000, 3500],
    budget: { mortalDays: '500-600', nights: '550-650', scheme: '60-100', domain: '80-120', tool: '60-100', relationship: '50-80', whisper: '35-55', mask: '60-100', mien: '110-160', manner: '160-230', note: '30-60', utility: '50-90' },
    counts: { schemes: [5, 7], domain: [2, 3], tools: [2, 3], relationships: [5, 10], whispers: [4, 5] }
  },
  major: {
    label: 'Major (Primogen, Sheriff, faction head)',
    who: 'a pillar of the city: a Primogen, Seneschal, Sheriff, Keeper, Baron, Anarch leader or the head of a faction',
    words: [2400, 2950],
    budget: { mortalDays: '380-480', nights: '450-550', scheme: '60-90', domain: '70-110', tool: '60-90', relationship: '50-80', whisper: '35-55', mask: '50-90', mien: '100-150', manner: '140-200', note: '30-50', utility: '40-80' },
    counts: { schemes: [4, 5], domain: [2, 3], tools: [2, 3], relationships: [4, 8], whispers: [3, 5] }
  },
  notable: {
    label: 'Notable (named power player)',
    who: 'a named player the coterie will deal with: a Harpy, Whip, Scourge, broker, rival or rising neonate',
    words: [1800, 2150],
    budget: { mortalDays: '300-380', nights: '340-420', scheme: '55-80', domain: '70-100', tool: '55-80', relationship: '55-85', whisper: '30-50', mask: '50-80', mien: '70-110', manner: '100-150', note: '25-45', utility: '40-70' },
    counts: { schemes: [3, 4], domain: [1, 2], tools: [1, 2], relationships: [3, 4], whispers: [3, 4] }
  },
  minor: {
    label: 'Minor (shortest full entry)',
    who: 'a secondary member of the cast who still gets a full entry: a lieutenant, a childe, a fixer, an outsider',
    words: [1450, 1700],
    budget: { mortalDays: '230-290', nights: '270-330', scheme: '50-75', domain: '60-90', tool: '50-75', relationship: '50-80', whisper: '30-45', mask: '40-70', mien: '60-90', manner: '80-120', note: '25-40', utility: '30-60' },
    counts: { schemes: [2, 3], domain: [1, 1], tools: [1, 2], relationships: [2, 3], whispers: [2, 3] }
  }
}

/** A tier key from anything saved earlier: the old two detail levels map onto the new tiers. */
export function profileTier (key) {
  if (PROFILE_TIERS[key]) return key
  if (key === 'full') return 'major'
  if (key === 'supporting') return 'minor'
  return 'major'
}

/** The tier menu, [key, label] pairs. */
export const DETAIL = Object.fromEntries(Object.entries(PROFILE_TIERS).map(([k, t]) => [k, t.label]))

/** Words each tier aims for in the prose sections (warnings and Tighten to length). */
export const WORD_TARGET = Object.fromEntries(Object.entries(PROFILE_TIERS).map(([k, t]) => [k, t.words]))

/** Counts each tier expects: [min, max] per repeating section. */
export const SECTION_COUNTS = Object.fromEntries(Object.entries(PROFILE_TIERS).map(([k, t]) => [k, t.counts]))

const VERDICTS = ['TRUE', 'FALSE', 'PARTLY TRUE', 'UNDECIDED']

const str = (v, max = 6000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max))
// Free-running prose (mortalDays, a scheme's text, a whisper's rumor...) is clipped on a word
// boundary rather than hard-sliced, so an AI reply that overruns its cap loses a clause at the end,
// not a mid-word/mid-sentence fragment — and the "…" it leaves behind is a visible sign it happened,
// where a raw slice would silently look like the AI just stopped there on its own.
// 0.55.3: an overrun now ends at the last whole sentence that fits (no "…" mid-thought); the word-boundary
// clip with "…" is only the fallback when no sentence ends in the last 40%
export function sentenceClip (s, n) {
  s = String(s ?? '')
  if (s.length <= n) return s
  const cut = s.slice(0, n)
  let end = -1
  const re = /[.!?]["”’')\]]*(?=\s|$)/g
  let m
  while ((m = re.exec(cut))) end = m.index + m[0].length
  return end > n * 0.6 ? cut.slice(0, end).trimEnd() : clip(s, n)
}
const prose = (v, max) => sentenceClip(typeof v === 'string' ? v.trim() : v == null ? '' : String(v), max)
const list = v => (Array.isArray(v) ? v : v ? [v] : [])
const strings = (v, max = 400) => list(v).map(x => str(x, max)).filter(Boolean)
const cap = s => (s ? `${s[0].toUpperCase()}${s.slice(1)}` : s)

const verdict = v => {
  const t = str(v, 30).toUpperCase()
  if (VERDICTS.includes(t)) return t
  if (/PART|HALF|MIX/.test(t)) return 'PARTLY TRUE'
  if (/FALSE|UNTRUE|LIE/.test(t)) return 'FALSE'
  if (/TRUE|REAL/.test(t)) return 'TRUE'
  return 'UNDECIDED'
}

/**
 * One Kindred Relationships bullet. A bullet may group two or three people who share one dynamic
 * (siblings, a pair of rivals), each with their own stance, the way a sourcebook prints
 * "Name (Stance) Name (Stance) text". `name`/`stance` stay filled in (all the names, the first
 * stance) for the code that reads a relationship as a single person.
 */
function normalizeRelationship (r) {
  const people = list(r?.people).map(p => (typeof p === 'string' ? { name: str(p, 120), stance: '' } : { name: str(p?.name, 120), stance: cap(str(p?.stance ?? p?.emotion, 60)) })).filter(p => p.name).slice(0, 4)
  if (!people.length && r?.name) people.push({ name: str(r.name, 120), stance: cap(str(r?.stance ?? r?.emotion, 60)) })
  return { people, name: people.map(p => p.name).join(', '), stance: people[0]?.stance ?? '', text: prose(r?.text ?? r?.description, 2000) }
}

/** The bold label of a relationship bullet: "Medgar (Brotherhood) Langston (Loyal)". */
export const relationshipLabel = r => (r.people?.length ? r.people : [{ name: r.name, stance: r.stance }]).map(p => `${p.name}${p.stance ? ` (${p.stance})` : ''}`).join(' ')

/** Clean up whatever the AI returned for the prose half of a profile. */
export function normalizeProfile (raw) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return a profile.")
  // `text` is the free-running prose of a scheme/domain/tool entry: clipped on a word boundary
  // (prose), never hard-sliced. name/rating are short labels: a raw slice is fine if one ever runs on.
  const named = (l, max, fields) => list(l).slice(0, max).map(x => Object.fromEntries(fields.map(([k, alt, len]) => [k, (k === 'text' ? prose : str)(x?.[k] ?? (alt && x?.[alt]), len)]))).filter(x => x[fields[0][0]])
  const k = raw.knowledge ?? raw.knowledgeBoundaries ?? {}
  return {
    epitaph: str(raw.epitaph, 120),
    quote: str(raw.quote, 500).replace(/^["“”']+|["“”']+$/g, ''),
    mortalTitle: str(raw.mortalTitle ?? raw.mortalSubtitle, 120),
    mortalDays: prose(raw.mortalDays, 8000),
    nightsTitle: str(raw.nightsTitle ?? raw.nightsSubtitle ?? raw.kindredTitle, 120),
    nights: prose(raw.nights ?? raw.kindredNights, 8000),
    // Per-entry caps below are sized so that maxing every field AND every entry at once — the
    // AI ignoring the word-count guidance entirely — still lands in the low tens of thousands of
    // characters, not the ~77,000 the old caps allowed (mortalDays/nights 6000 each, mask/mien 3000
    // each, schemes/relationships 2500 each x8/x6, domain/tools 2000 each x3/x5, whispers 1200 x5 —
    // a real generation hit that ceiling almost exactly, meaning nearly every field was being
    // silently cut off mid-sentence to fit). This is still a generous backstop, not the real target;
    // the "aim for ~N words" line in the prompt is what should actually keep a well-behaved model in
    // range — these caps only stop a model that ignores it from running unbounded.
    // 0.55.3: raised again (a Major profile's 150-word Domain entries were being cut at 900 characters
    // before Tighten to length ever saw them); the length check and Tighten handle overruns now.
    schemes: named(raw.schemes, 8, [['title', 'name', 160], ['text', 'description', 2000]]),
    domain: named(raw.domain, 3, [['name', 'title', 160], ['rating', null, 160], ['text', 'description', 2000]]),
    tools: named(raw.tools, 5, [['name', 'title', 160], ['rating', null, 160], ['text', 'description', 2000]]),
    relationships: list(raw.relationships).slice(0, 10).map(normalizeRelationship).filter(r => r.name),
    whispers: list(raw.whispers).slice(0, 5).map(w => ({
      title: str(w?.title ?? w?.name, 160),
      text: prose(w?.text ?? w?.rumor, 1000),
      verdict: verdict(w?.verdict),
      explanation: prose(w?.explanation, 1200),
      evidence: str(w?.evidence, 500),
      consequence: str(w?.consequence, 500)
    })).filter(w => w.title),
    mask: prose(raw.mask, 2400),
    mien: prose(raw.mien, 2400),
    // 0.65.0: how they behave with people, the third bullet of MASK AND MIEN
    manner: prose(raw.manner ?? raw.personality, 3000),
    // 0.65.0: 600 -> 2500 so custom powers and techniques fit
    statNote: prose(raw.statNote ?? raw.note, 2500),
    presentation: prose(raw.presentation, 1800),
    canonConnections: strings(raw.canonConnections, 400).slice(0, 12),
    newLore: strings(raw.newLore, 400).slice(0, 12),
    knowledge: {
      public: prose(k.public, 700), rumor: prose(k.rumor, 700), faction: prose(k.faction, 700),
      pcKnown: prose(k.pcKnown, 700), spcBelief: prose(k.spcBelief, 700), stOnly: prose(k.stOnly, 700)
    },
    firstAppearance: prose(raw.firstAppearance, 1200),
    escalation: prose(raw.escalation, 1000),
    portrayal: prose(raw.portrayal, 1200),
    cast: list(raw.cast).slice(0, 10).map(c => {
      const type = str(c?.type ?? c?.charType, 20).toLowerCase().replace(/[^a-z]/g, '')
      return {
        name: str(c?.name, 100),
        role: str(c?.role, 100),
        type: CHAR_TYPES[type] ? type : 'mortal',
        importance: /major|key|full|central/i.test(str(c?.importance, 20)) ? 'major' : 'minor',
        brief: prose(c?.brief ?? c?.text ?? c?.description, 500)
      }
    }).filter(c => c.name),
    sampleLines: strings(raw.sampleLines, 300).slice(0, 5),
    breakingPoint: prose(raw.breakingPoint, 900),
    portraitPrompt: str(raw.portraitPrompt, 1500),
    tokenPrompt: str(raw.tokenPrompt, 1000)
  }
}

// ---------------------------------------------------------------- checks

// 0.65.0: the stat note no longer counts (custom powers must not be tightened away); manner does
const PROSE_FIELDS = ['mortalDays', 'nights', 'mask', 'mien', 'manner']

export function wordCount (profile) {
  const parts = [...PROSE_FIELDS.map(f => profile[f]), ...profile.schemes.map(s => s.text), ...profile.domain.map(d => d.text), ...profile.tools.map(t => t.text), ...profile.relationships.map(r => r.text), ...profile.whispers.map(w => w.text)]
  return parts.join(' ').split(/\s+/).filter(Boolean).length
}

/** "Retainer 2, Haven 2 (shared)" -> ['Retainer', 'Haven'] — the Advantage names rated in a parenthetical. */
function ratedNames (rating) {
  return [...String(rating ?? '').matchAll(/([A-Za-z][A-Za-z' ]*?)\s*[•●]*\s*(\d)/g)].map(m => m[1].trim()).filter(Boolean)
}

/**
 * Profile-level checks from the Storyteller's rules, as warnings only:
 * counts per section, thin length, missing ledger, and the rule that an
 * Advantage rated in the prose must exist in the mechanics.
 */
export function checkProfile (profile, sheet, tier = 'major') {
  const w = []
  const detail = profileTier(tier)
  const name = PROFILE_TIERS[detail].label.split(' (')[0]
  const n = SECTION_COUNTS[detail]
  const check = (label, count, [lo, hi]) => { if (count < lo) w.push(`Only ${count} ${label}; a ${name} profile should have ${lo}-${hi}.`) }
  check('scheme(s)', profile.schemes.length, n.schemes)
  check('Kindred relationship(s)', profile.relationships.length, n.relationships)
  check('whisper(s)', profile.whispers.length, n.whispers)
  check('Domain and Haven entr(ies)', profile.domain.length, n.domain)
  check('Thralls and Tools entr(ies)', profile.tools.length, n.tools)

  if (!profile.quote) w.push('No quote was written.')
  const epitaphWords = profile.epitaph.split(/\s+/).filter(Boolean).length
  if (!epitaphWords) w.push('No epitaph was written.')
  else if (epitaphWords < 2 || epitaphWords > 8) w.push(`The epitaph is ${epitaphWords} words; your rules ask for 2-8.`)
  if (!profile.canonConnections.length) w.push('No canon connections were listed — your rules require at least one anchor to existing canon.')
  if (!profile.newLore.length) w.push('No new lore was listed — your rules require it to be labelled as a proposal.')
  if (profile.whispers.some(x => !x.explanation)) w.push('A whisper has no truth-ledger explanation.')
  // 0.64.0
  if (arrivalGap(profile)) w.push(`Born outside ${chronicleCity()}, but the profile never says when or why they came to ${chronicleCity()}.`)

  const words = wordCount(profile)
  const floor = Math.round(WORD_TARGET[detail][0] * 0.65)
  const ceiling = Math.round(WORD_TARGET[detail][1] * 1.25)
  if (words < floor) w.push(`The prose is about ${words} words, well under the ~${WORD_TARGET[detail][0].toLocaleString()}-${WORD_TARGET[detail][1].toLocaleString()} your rules target for a ${name} profile.`)
  // The target above is a request to the AI, not an enforced cap — nothing here trims an over-long
  // reply, so a model that ignores length guidance can still write as much as it wants. This just
  // makes that visible instead of silent.
  else if (words > ceiling) w.push(`The prose is about ${words} words, well over the ~${WORD_TARGET[detail][0].toLocaleString()}-${WORD_TARGET[detail][1].toLocaleString()} your rules target for a ${name} profile — the AI overshot the length guidance rather than respecting it.`)

  // "If an Advantage appears here, it must also appear in the mechanics."
  const owned = [...sheet.advantages, ...sheet.flaws].map(a => squash(a.name)).concat(sheet.distinctions.map(squash))
  for (const entry of [...profile.domain.map(d => ({ ...d, where: 'Domain and Haven' })), ...profile.tools.map(t => ({ ...t, where: 'Thralls and Tools' })), ...profile.relationships.flatMap(r => (r.people ?? []).map(p => ({ name: p.name, rating: p.stance, where: 'Kindred Relationships' })))]) {
    for (const name of ratedNames(entry.rating)) {
      const key = squash(name)
      const stem = key.replace(/s$/, '')
      if (!owned.some(o => o.includes(stem) || stem.includes(o.replace(/s$/, '')))) w.push(`"${name}" is rated under ${entry.where} (${entry.name}) but the sheet has no matching Advantage.`)
    }
  }
  return w
}

// ------------------------------------------------------------ block model

const p = text => String(text ?? '').split(/\n\s*\n|\n/).map(t => t.trim()).filter(Boolean).map(t => ({ type: 'p', text: t }))
const h2 = text => ({ type: 'h2', text })
const h3 = text => ({ type: 'h3', text })
const kv = (label, text) => (text ? [{ type: 'kv', label, text }] : [])
// `sep: false` prints the bold label straight into the text with no colon, the way a sourcebook
// prints "Place (Haven 3, Herd 2) The house..." and "Name (Stance) Their history...".
const li = (label, text, sep = true) => ({ type: 'li', label, text, sep })
const heading = (title, subtitle) => h3(subtitle ? `${title}: ${subtitle}` : title)

/** Book-copy labels (not the Storyteller extras) the book stat block already prints. */
const IN_BOOK_STATS = ['Sire', 'Domitor', 'Embraced', 'Ambition', 'Convictions and Touchstones', 'Humanity', 'Generation', 'Blood Potency', 'Creed', 'Desperation / Danger', 'Auspice', 'Tribe', 'Rage', 'Renown', 'Attributes', 'Secondary Attributes', 'Skills']

/**
 * The profile as ordered blocks, in a city sourcebook's entry order: name, Epitaph, Quote, Clan;
 * Mortal Days; Kindred Nights; Plots and Schemes; Domain and Haven; Thralls and Tools; Kindred
 * Relationships; Mask and Mien; Whispers; then the lean stat block (and its optional Note).
 * With `stOnly: false` the STORYTELLER UTILITY block is left out entirely (the manuscript copy).
 * With `stats: false` the stat block is left out (the Profile tab draws its own clickable one).
 * Empty sections are never printed.
 */
export function profileBlocks (sheet, profile, vocab, { stOnly = true, stats = true } = {}) {
  const b = []
  const isKindred = sheet.charType === 'vampire' || sheet.charType === 'thinblood'
  b.push(h2(`${sheet.name}${sheet.alias ? ` “${sheet.alias}”` : ''}`))
  b.push(...kv('Epitaph', profile.epitaph))
  b.push(...kv('Quote', profile.quote ? `“${profile.quote}”` : ''))
  if (sheet.charType === 'vampire') b.push(...kv('Clan', sheet.clan))
  else if (sheet.charType === 'thinblood') b.push(...kv('Clan', 'Thin-Blood'))
  else b.push(...kv('Status', CHAR_TYPES[sheet.charType] ?? 'Mortal'))
  if (profile.mortalDays) b.push(heading('MORTAL DAYS', profile.mortalTitle), ...p(profile.mortalDays))
  if (profile.nights) b.push(heading(isKindred ? 'KINDRED NIGHTS' : 'NIGHTS IN THE WORLD OF DARKNESS', profile.nightsTitle), ...p(profile.nights))
  if (profile.schemes.length) b.push(h3('PLOTS AND SCHEMES'), ...profile.schemes.map(s => li(s.title, s.text)))
  if (profile.domain.length) b.push(h3('DOMAIN AND HAVEN'), ...profile.domain.map(d => li(`${d.name}${d.rating ? ` (${d.rating})` : ''}`, d.text, false)))
  if (profile.tools.length) b.push(h3('THRALLS AND TOOLS'), ...profile.tools.map(t => li(`${t.name}${t.rating ? ` (${t.rating})` : ''}`, t.text, false)))
  if (profile.relationships.length) b.push(h3(isKindred ? 'KINDRED RELATIONSHIPS' : 'RELATIONSHIPS'), ...profile.relationships.map(r => li(relationshipLabel(r), r.text, false)))
  if (profile.mask || profile.mien || profile.manner) {
    b.push(h3('MASK AND MIEN'))
    for (const text of [profile.mask, profile.mien, profile.manner]) if (text) b.push({ type: 'li', label: '', text, sep: false })
  }
  if (profile.whispers.length) b.push(h3('WHISPERS'), ...profile.whispers.map(w => li(w.title, w.text)))
  if (stats) {
    b.push(h3('TRAITS'), ...bookStatLines(sheet, vocab).map(l => ({ type: 'kv', label: l.label, text: l.text })))
    b.push(...kv('Note', profile.statNote))
  }
  if (stOnly) {
    const k = profile.knowledge
    const knowledge = [['Public / mortal cover', k.public], ['Common Kindred rumor', k.rumor], ['Faction knowledge', k.faction], ['PC-known information', k.pcKnown], ['SPC belief or misunderstanding', k.spcBelief], ['ST-only truth', k.stOnly]].filter(([, t]) => t)
    const extras = traitLines(sheet, vocab).filter(l => !IN_BOOK_STATS.includes(l.label))
    const st = [
      ...kv('Sect / Allegiance', sheet.sect),
      ...kv('Coterie / Institution / Role', sheet.coterie),
      ...(extras.length ? [{ type: 'kv', label: 'Full Mechanics (not printed in the book block)', text: '' }, ...extras.map(l => li(l.label, l.text))] : []),
      ...(profile.whispers.length ? [{ type: 'kv', label: 'Whisper Truth Ledger', text: '' }, ...profile.whispers.map(w => li(`${w.title} — ${w.verdict}`, [w.explanation, w.evidence && `Evidence: ${w.evidence}`, w.consequence && `Consequence: ${w.consequence}`].filter(Boolean).join(' ')))] : []),
      ...kv('Canon Connections', profile.canonConnections.join('; ')),
      ...kv('New Lore Introduced', profile.newLore.join('; ')),
      ...(knowledge.length ? [{ type: 'kv', label: 'Knowledge Boundaries', text: '' }, ...knowledge.map(([l, t]) => li(l, t))] : []),
      ...kv('First Appearance', profile.firstAppearance),
      ...kv('Escalation if Ignored', profile.escalation),
      ...kv('Under Pressure', profile.presentation),
      ...kv('Portrayal Notes', [profile.portrayal, profile.sampleLines.length && `Sample lines: ${profile.sampleLines.map(s => `“${s}”`).join(' / ')}`].filter(Boolean).join(' ')),
      ...kv('Breaking Point', profile.breakingPoint),
      ...kv('Portrait Prompt', profile.portraitPrompt),
      ...kv('Token Prompt', profile.tokenPrompt)
    ]
    if (st.length) b.push(h3('STORYTELLER UTILITY'), ...st)
  }
  return b
}

// ------------------------------------------------------------ lorebook card

/**
 * A compact "lorebook" reference card for the Chronicle Memory: still a small
 * fraction of the full profile's size, but each relationship, scheme and
 * whisper keeps ONE clipped clause of its actual substance — not just its
 * name or title — because a bare label ("Rosa Vega (Protective)") tells a
 * later generation that something exists without saying what it is, which
 * defeats the point of saving it at all. Point future generations at the
 * actor/journal for the full text.
 */
export function condenseProfile (sheet, profile, { maxChars = 5200 } = {}) {
  const isKindred = sheet.charType === 'vampire' || sheet.charType === 'thinblood'
  const kindLine = isKindred ? (sheet.clan || 'Vampire') : sheet.charType === 'ghoul' ? 'Ghoul' : 'Mortal'
  const lines = [`### ${sheet.name}${sheet.alias ? ` "${sheet.alias}"` : ''} — ${kindLine}${sheet.sect ? `, ${sheet.sect}` : ''}`]
  const gist = [profile.epitaph, sheet.concept].filter(Boolean).join(' — ')
  if (gist) lines.push(clip(gist, 160))
  if (sheet.coterie) lines.push(`Coterie/role: ${sheet.coterie}`)
  // Cheap and often the most important facts to keep straight (who's new, what's now canon, the
  // actual ST-only truth) go before the bulkier relationship/scheme/whisper prose, so if `maxChars`
  // ever does have to cut something for an unusually dense profile, it's the prose that gives first.
  if (profile.canonConnections.length) lines.push(`Canon ties: ${profile.canonConnections.join(', ')}`)
  if (profile.newLore.length) lines.push(`New lore: ${profile.newLore.join(', ')}`)
  if (profile.knowledge.stOnly) lines.push(`ST-only truth: ${clip(profile.knowledge.stOnly, 200)}`)
  const bullets = (label, entries, line) => {
    if (!entries.length) return
    lines.push(`${label}:`)
    for (const e of entries) lines.push(`- ${line(e)}`)
  }
  bullets('Relationships', profile.relationships.slice(0, 6), r => `${relationshipLabel(r)}: ${clip(r.text, 110)}`)
  bullets('Active schemes', profile.schemes.slice(0, 8), s => `${s.title}: ${clip(s.text, 110)}`)
  bullets('Whispers', profile.whispers.slice(0, 5), w => `${w.title} [${w.verdict}]: ${clip(w.explanation || w.text, 110)}`)
  return clip(lines.join('\n'), maxChars)
}

// ---------------------------------------------------------- serializers

const liText = (x, bold) => (x.label ? `${bold(x.sep === false ? x.label : `${x.label}:`)} ${x.text}` : x.text)

/** Markdown in the Storyteller's template shape: consecutive labelled lines stay together, other blocks are blank-line separated. */
export function blocksToMarkdown (blocks) {
  const line = x => (x.type === 'h2' ? `## ${x.text}` : x.type === 'h3' ? `### ${x.text}` : x.type === 'kv' ? `**${x.label}:**${x.text ? ` ${x.text}` : ''}` : x.type === 'li' ? `- ${liText(x, l => `**${l}**`)}` : x.text)
  return blocks.map((x, i) => {
    const joined = i > 0 && x.type === blocks[i - 1].type && (x.type === 'kv' || x.type === 'li')
    return `${i === 0 ? '' : joined ? '\n' : '\n\n'}${line(x)}`
  }).join('')
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export function blocksToHtml (blocks) {
  let out = ''
  let inList = false
  for (const x of blocks) {
    if (x.type !== 'li' && inList) { out += '</ul>'; inList = false }
    if (x.type === 'li' && !inList) { out += '<ul>'; inList = true }
    if (x.type === 'h2') out += `<h2>${esc(x.text)}</h2>`
    else if (x.type === 'h3') out += `<h3>${esc(x.text)}</h3>`
    else if (x.type === 'kv') out += `<p><strong>${esc(x.label)}:</strong>${x.text ? ` ${esc(x.text)}` : ''}</p>`
    else if (x.type === 'li') out += `<li>${x.label ? `<strong>${esc(x.sep === false ? x.label : `${x.label}:`)}</strong> ` : ''}${esc(x.text)}</li>`
    else out += `<p>${esc(x.text)}</p>`
  }
  return inList ? `${out}</ul>` : out
}
