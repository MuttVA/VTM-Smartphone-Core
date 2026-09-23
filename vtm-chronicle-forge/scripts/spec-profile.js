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

import { traitLines, CHAR_TYPES } from './spec-sheet.js'
import { squash, clip } from './vocab.js'

export const DETAIL = { full: 'Full book profile', supporting: 'Supporting profile' }

/**
 * Words each detail level aims for in the prose sections (used only to warn
 * about a thin result). Real Chicago by Night SPC profiles run ~1,690 words
 * for a minor Anarch up to ~2,590 for the Prince himself (its biggest SPC) —
 * "full" is now set ABOVE that on purpose, by request: 3,000 words is the
 * center of the range, not a ceiling, so Forge's book profiles consistently
 * run longer than even the book's own most major character gets. "supporting"
 * has no book equivalent (the book gives everyone full treatment); it stays a
 * lighter, Forge-only tier.
 */
export const WORD_TARGET = { full: [2700, 3300], supporting: [900, 1500] }

/** Counts each detail level expects: [min, max] per repeating section. */
export const SECTION_COUNTS = {
  // schemes' upper end raised to 8: Chicago by Night's Prince (its most major SPC) actually has
  // 8 schemes; a hard cap of 5 was silently discarding three of a Prince-tier character's schemes.
  full: { schemes: [3, 8], relationships: [3, 6], whispers: [3, 5] },
  supporting: { schemes: [2, 3], relationships: [2, 4], whispers: [2, 3] }
}

const VERDICTS = ['TRUE', 'FALSE', 'PARTLY TRUE', 'UNDECIDED']

const str = (v, max = 6000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max))
// Free-running prose (mortalDays, a scheme's text, a whisper's rumor...) is clipped on a word
// boundary rather than hard-sliced, so an AI reply that overruns its cap loses a clause at the end,
// not a mid-word/mid-sentence fragment — and the "…" it leaves behind is a visible sign it happened,
// where a raw slice would silently look like the AI just stopped there on its own.
const prose = (v, max) => clip(typeof v === 'string' ? v.trim() : v == null ? '' : String(v), max)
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
    mortalDays: prose(raw.mortalDays, 3000),
    nightsTitle: str(raw.nightsTitle ?? raw.nightsSubtitle ?? raw.kindredTitle, 120),
    nights: prose(raw.nights ?? raw.kindredNights, 3000),
    // Per-entry caps below are sized so that maxing every field AND every entry at once — the
    // AI ignoring the word-count guidance entirely — still lands in the low tens of thousands of
    // characters, not the ~77,000 the old caps allowed (mortalDays/nights 6000 each, mask/mien 3000
    // each, schemes/relationships 2500 each x8/x6, domain/tools 2000 each x3/x5, whispers 1200 x5 —
    // a real generation hit that ceiling almost exactly, meaning nearly every field was being
    // silently cut off mid-sentence to fit). This is still a generous backstop, not the real target;
    // the "aim for ~N words" line in the prompt is what should actually keep a well-behaved model in
    // range — these caps only stop a model that ignores it from running unbounded.
    schemes: named(raw.schemes, 8, [['title', 'name', 160], ['text', 'description', 1200]]),
    domain: named(raw.domain, 3, [['name', 'title', 160], ['rating', null, 160], ['text', 'description', 900]]),
    tools: named(raw.tools, 5, [['name', 'title', 160], ['rating', null, 160], ['text', 'description', 900]]),
    relationships: list(raw.relationships).slice(0, 6).map(r => ({ name: str(r?.name, 120), stance: cap(str(r?.stance ?? r?.emotion, 60)), text: prose(r?.text ?? r?.description, 1200) })).filter(r => r.name),
    whispers: list(raw.whispers).slice(0, 5).map(w => ({
      title: str(w?.title ?? w?.name, 160),
      text: prose(w?.text ?? w?.rumor, 600),
      verdict: verdict(w?.verdict),
      explanation: prose(w?.explanation, 700),
      evidence: str(w?.evidence, 500),
      consequence: str(w?.consequence, 500)
    })).filter(w => w.title),
    mask: prose(raw.mask, 1500),
    mien: prose(raw.mien, 1500),
    presentation: prose(raw.presentation, 1000),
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

const PROSE_FIELDS = ['mortalDays', 'nights', 'mask', 'mien', 'presentation']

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
export function checkProfile (profile, sheet, detail = 'full') {
  const w = []
  const n = SECTION_COUNTS[detail] ?? SECTION_COUNTS.full
  const check = (label, count, [lo, hi]) => { if (count < lo) w.push(`Only ${count} ${label}; a ${detail} profile should have ${lo}-${hi}.`) }
  check('scheme(s)', profile.schemes.length, n.schemes)
  check('Kindred relationship(s)', profile.relationships.length, n.relationships)
  check('whisper(s)', profile.whispers.length, n.whispers)

  if (!profile.quote) w.push('No quote was written.')
  const epitaphWords = profile.epitaph.split(/\s+/).filter(Boolean).length
  if (!epitaphWords) w.push('No epitaph was written.')
  else if (epitaphWords < 2 || epitaphWords > 8) w.push(`The epitaph is ${epitaphWords} words; your rules ask for 2-8.`)
  if (!profile.canonConnections.length) w.push('No canon connections were listed — your rules require at least one anchor to existing canon.')
  if (!profile.newLore.length) w.push('No new lore was listed — your rules require it to be labelled as a proposal.')
  if (profile.whispers.some(x => !x.explanation)) w.push('A whisper has no truth-ledger explanation.')

  const words = wordCount(profile)
  const floor = Math.round(WORD_TARGET[detail][0] * 0.65)
  const ceiling = Math.round(WORD_TARGET[detail][1] * 1.5)
  if (words < floor) w.push(`The prose is about ${words} words, well under the ~${WORD_TARGET[detail][0].toLocaleString()}-${WORD_TARGET[detail][1].toLocaleString()} your rules target for a ${detail} profile.`)
  // The target above is a request to the AI, not an enforced cap — nothing here trims an over-long
  // reply, so a model that ignores length guidance can still write as much as it wants. This just
  // makes that visible instead of silent.
  else if (words > ceiling) w.push(`The prose is about ${words} words, well over the ~${WORD_TARGET[detail][0].toLocaleString()}-${WORD_TARGET[detail][1].toLocaleString()} your rules target for a ${detail} profile — the AI overshot the length guidance rather than respecting it.`)

  // "If an Advantage appears here, it must also appear in the mechanics."
  const owned = [...sheet.advantages, ...sheet.flaws].map(a => squash(a.name)).concat(sheet.distinctions.map(squash))
  for (const entry of [...profile.domain.map(d => ({ ...d, where: 'Domain and Haven' })), ...profile.tools.map(t => ({ ...t, where: 'Thralls and Tools' }))]) {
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
const li = (label, text) => ({ type: 'li', label, text })
const heading = (title, subtitle) => h3(subtitle ? `${title}: ${subtitle}` : title)

/**
 * The profile as ordered blocks, in the Storyteller's template order. With
 * `stOnly: false` the STORYTELLER UTILITY block is left out entirely (the
 * player-facing / manuscript copy). Empty sections are never printed.
 */
export function profileBlocks (sheet, profile, vocab, { stOnly = true } = {}) {
  const b = []
  const isKindred = sheet.charType === 'vampire' || sheet.charType === 'thinblood'
  b.push(h2(`${sheet.name}${sheet.alias ? ` “${sheet.alias}”` : ''}`))
  b.push(...kv('Epitaph', profile.epitaph))
  b.push(...kv('Quote', profile.quote ? `“${profile.quote}”` : ''))
  if (sheet.charType === 'vampire') b.push(...kv('Clan', sheet.clan))
  else if (sheet.charType === 'thinblood') b.push(...kv('Clan', 'Thin-Blood'))
  else b.push(...kv('Status', sheet.charType === 'ghoul' ? `Ghoul${sheet.sire ? ` (domitor: ${sheet.sire})` : ''}` : 'Mortal'))
  b.push(...kv('Sect / Allegiance', sheet.sect))
  b.push(...kv('Coterie / Institution / Role', sheet.coterie))

  if (profile.mortalDays) b.push(heading('MORTAL DAYS', profile.mortalTitle), ...p(profile.mortalDays))
  if (profile.nights) b.push(heading(isKindred ? 'KINDRED NIGHTS' : 'NIGHTS IN THE WORLD OF DARKNESS', profile.nightsTitle), ...p(profile.nights))
  if (profile.schemes.length) b.push(h3('PLOTS AND SCHEMES'), ...profile.schemes.map(s => li(s.title, s.text)))
  if (profile.domain.length) b.push(h3('DOMAIN AND HAVEN'), ...profile.domain.map(d => li(`${d.name}${d.rating ? ` (${d.rating})` : ''}`, d.text)))
  if (profile.tools.length) b.push(h3('THRALLS AND TOOLS'), ...profile.tools.map(t => li(`${t.name}${t.rating ? ` (${t.rating})` : ''}`, t.text)))
  if (profile.relationships.length) b.push(h3('KINDRED RELATIONSHIPS'), ...profile.relationships.map(r => li(`${r.name}${r.stance ? ` (${r.stance})` : ''}`, r.text)))
  if (profile.whispers.length) b.push(h3('WHISPERS'), ...profile.whispers.map(w => li(w.title, w.text)))
  if (profile.mask || profile.mien || profile.presentation) {
    b.push(h3('MASK AND MIEN'))
    for (const [label, text] of [['Mask', profile.mask], ['Mien', profile.mien], ['Presentation', profile.presentation]]) if (text) b.push(li(label, text))
  }
  b.push(h3('TRAITS'), ...traitLines(sheet, vocab).map(l => ({ type: 'kv', label: l.label, text: l.text })))

  if (stOnly) {
    const k = profile.knowledge
    const knowledge = [['Public / mortal cover', k.public], ['Common Kindred rumor', k.rumor], ['Faction knowledge', k.faction], ['PC-known information', k.pcKnown], ['SPC belief or misunderstanding', k.spcBelief], ['ST-only truth', k.stOnly]].filter(([, t]) => t)
    const st = [
      ...(profile.whispers.length ? [{ type: 'kv', label: 'Whisper Truth Ledger', text: '' }, ...profile.whispers.map(w => li(`${w.title} — ${w.verdict}`, [w.explanation, w.evidence && `Evidence: ${w.evidence}`, w.consequence && `Consequence: ${w.consequence}`].filter(Boolean).join(' ')))] : []),
      ...kv('Canon Connections', profile.canonConnections.join('; ')),
      ...kv('New Lore Introduced', profile.newLore.join('; ')),
      ...(knowledge.length ? [{ type: 'kv', label: 'Knowledge Boundaries', text: '' }, ...knowledge.map(([l, t]) => li(l, t))] : []),
      ...kv('First Appearance', profile.firstAppearance),
      ...kv('Escalation if Ignored', profile.escalation),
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
  bullets('Relationships', profile.relationships.slice(0, 6), r => `${r.name}${r.stance ? ` (${r.stance})` : ''}: ${clip(r.text, 110)}`)
  bullets('Active schemes', profile.schemes.slice(0, 8), s => `${s.title}: ${clip(s.text, 110)}`)
  bullets('Whispers', profile.whispers.slice(0, 5), w => `${w.title} [${w.verdict}]: ${clip(w.explanation || w.text, 110)}`)
  return clip(lines.join('\n'), maxChars)
}

// ---------------------------------------------------------- serializers

/** Markdown in the Storyteller's template shape: consecutive labelled lines stay together, other blocks are blank-line separated. */
export function blocksToMarkdown (blocks) {
  const line = x => (x.type === 'h2' ? `## ${x.text}` : x.type === 'h3' ? `### ${x.text}` : x.type === 'kv' ? `**${x.label}:**${x.text ? ` ${x.text}` : ''}` : x.type === 'li' ? `- **${x.label}:** ${x.text}` : x.text)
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
    else if (x.type === 'li') out += `<li><strong>${esc(x.label)}:</strong> ${esc(x.text)}</li>`
    else out += `<p>${esc(x.text)}</p>`
  }
  return inList ? `${out}</ul>` : out
}
