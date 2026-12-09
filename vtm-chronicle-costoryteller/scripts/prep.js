/**
 * VtM Chronicle Suite — Co-Storyteller: session prep (pure logic)
 *
 * A run sheet is a Forge session outline (the shape the Forge's Session tab
 * already runs live: dashboard, ground truth, beats with branches and rolls,
 * SPC dossiers, clocks, endings) plus what a paid table needs on top: each
 * player character's state and spotlight moment, timed pacing, a feeding
 * scene, Masquerade pressure points, complications held in reserve,
 * handouts and phone messages, and the documents the chronicle is missing.
 * This file builds the prompt, cleans what comes back, checks it (spotlight,
 * pacing, pools, fail-forward, hunger) and renders it. No Foundry calls, so
 * it is checked in Node; the Forge's own normalizeSession is passed in.
 */

const str = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).trim().slice(0, max))
const list = v => (Array.isArray(v) ? v : v ? [v] : [])
const strings = (v, max = 300) => list(v).map(x => str(x, max)).filter(Boolean)
const num = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d }
export const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const esc = escapeHtml
const lc = s => String(s ?? '').toLowerCase()
const words = s => lc(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

export const LENGTHS = [120, 180, 240, 300]
export const HANDOUT_KINDS = ['handout', 'phone', 'letter', 'news']
export const MISSING_KINDS = ['spc', 'place', 'org', 'thread']

// ------------------------------------------------------------------ the table tonight

/** One player character's state, from the plain values prep-world reads off the sheet. */
export function normalizePc (raw = {}) {
  return {
    id: str(raw.id, 40),
    name: str(raw.name, 120) || 'Unnamed',
    player: str(raw.player, 80),
    clan: str(raw.clan, 60),
    predator: str(raw.predator, 60),
    hunger: num(raw.hunger, 0, 5, 0),
    humanity: num(raw.humanity, 0, 10, 7),
    stains: num(raw.stains, 0, 10, 0),
    health: str(raw.health, 80),
    willpower: str(raw.willpower, 80),
    ambition: str(raw.ambition, 400),
    desire: str(raw.desire, 400),
    convictions: str(raw.convictions, 900),
    owes: strings(raw.owes, 200).slice(0, 6),
    owed: strings(raw.owed, 200).slice(0, 6),
    threads: strings(raw.threads, 200).slice(0, 6)
  }
}

/** A PC's state in one or two lines, for the prompt and the tab. */
export function pcLine (p) {
  const state = [`Hunger ${p.hunger}`, `Humanity ${p.humanity}${p.stains ? ` (${p.stains} Stain${p.stains === 1 ? '' : 's'})` : ''}`, p.health && `Health ${p.health}`, p.willpower && `Willpower ${p.willpower}`].filter(Boolean).join(', ')
  const who = [p.clan, p.predator && `${p.predator}`].filter(Boolean).join(', ')
  return [
    `- **${p.name}**${p.player ? ` (played by ${p.player})` : ''}${who ? `, ${who}` : ''}: ${state}.`,
    p.ambition && `  Ambition: ${p.ambition}`,
    p.desire && `  Desire: ${p.desire}`,
    p.convictions && `  Convictions and Touchstones: ${p.convictions}`,
    p.owes.length && `  Owes: ${p.owes.join('; ')}`,
    p.owed.length && `  Is owed: ${p.owed.join('; ')}`,
    p.threads.length && `  Threads tied to them: ${p.threads.join('; ')}`
  ].filter(Boolean).join('\n')
}

/**
 * What is ripe to come to a head: [{ id, kind, text, why, score }], best first. Clocks near full, open threads tied to a PC,
 * boons called in or owed by a PC, and a PC under pressure (Hunger 3+, Stains, an untouched Touchstone).
 */
export function ripeList ({ threads = [], orgs = [], boons = [], pcs = [], board = [] } = {}) {
  const out = []
  const names = pcs.map(p => p.name)
  const firstNames = names.map(n => words(n).split(' ')[0]).filter(f => f.length > 2)
  const touches = text => { const w = ` ${words(text)} `; return names.some(n => w.includes(` ${words(n)} `)) || firstNames.some(f => w.includes(` ${f} `)) }
  for (const o of orgs) {
    const c = o.clock
    if (!c?.label || !c.size) continue
    const share = c.filled / c.size
    if (share >= 0.5) out.push({ id: `clock:${o.id || o.name}`, kind: 'clock', text: `${o.name}: ${c.label} (${c.filled}/${c.size})`, why: share >= 0.83 ? 'one tick from full' : 'more than half full', score: 50 + Math.round(share * 40) })
  }
  for (const t of threads) {
    if (t.status !== 'open') continue
    const mine = touches(`${t.title} ${t.ties.join(' ')} ${t.detail}`)
    out.push({ id: `thread:${t.id || t.title}`, kind: 'thread', text: t.title + (t.detail ? `: ${t.detail.slice(0, 160)}` : ''), why: mine ? 'tied to a player character' : 'open', score: mine ? 60 : 25 })
  }
  for (const b of boons) {
    if (b.status !== 'owed' && b.status !== 'called') continue
    const mine = touches(`${b.debtor} ${b.creditor}`)
    if (!mine && b.status !== 'called') continue
    out.push({ id: `boon:${b.id || `${b.debtor}>${b.creditor}`}`, kind: 'boon', text: `${b.debtor} owes ${b.creditor} a ${b.level} boon${b.what ? ` (${b.what})` : ''}`, why: b.status === 'called' ? 'called in' : 'a player character is party to it', score: b.status === 'called' ? 70 : 45 + (b.level === 'Major' || b.level === 'Life' ? 10 : 0) })
  }
  for (const p of pcs) {
    if (p.hunger >= 3) out.push({ id: `pc:hunger:${p.id || p.name}`, kind: 'pc', text: `${p.name} is at Hunger ${p.hunger}`, why: 'they need to feed, or they Frenzy', score: 40 + p.hunger * 6 })
    if (p.stains) out.push({ id: `pc:stains:${p.id || p.name}`, kind: 'pc', text: `${p.name} carries ${p.stains} Stain${p.stains === 1 ? '' : 's'}`, why: 'Remorse is coming at the end of the session', score: 40 + p.stains * 5 })
  }
  // The city board: settled threats, and rumors that are at least half true and touch a player character
  for (const e of board) {
    if (!e || e.status === 'idea') continue
    const mine = touches(`${e.name} ${e.summary ?? ''} ${(e.ties ?? []).join(' ')}`)
    if (e.area === 'threats') out.push({ id: `city:${e.id || e.name}`, kind: 'city', text: e.name + (e.summary ? `: ${e.summary.slice(0, 140)}` : ''), why: mine ? 'a threat on the city board, tied to a player character' : 'a threat on the city board', score: mine ? 55 : 32 })
    else if (e.area === 'rumors' && (e.truth === 'true' || e.truth === 'half') && mine) out.push({ id: `city:${e.id || e.name}`, kind: 'city', text: e.name + (e.summary ? `: ${e.summary.slice(0, 140)}` : ''), why: `a ${e.truth === 'half' ? 'half-true' : 'true'} rumor about a player character`, score: 42 })
  }
  return out.sort((a, b) => b.score - a.score)
}

// ------------------------------------------------------------------ the prompt

export const RUN_SHEET_SCHEMA = `  "runSheet": {
    "minutes": "the session's length in minutes, as given",
    "pcs": [ { "name": "each player character at the table", "state": "where they stand tonight: Hunger, Humanity and Stains, the Conviction or Touchstone under pressure", "spotlight": "their moment tonight: the choice that is theirs alone", "beats": ["the beat ids where they get it"], "pressure": "the personal-horror lever on them tonight" } ],
    "pacing": [ { "beat": "a beat id, or opening / ending", "minutes": 20, "note": "where to cut or stretch if the night runs long or short" } ],
    "feeding": { "beat": "the beat id where someone feeds", "who": "which character(s)", "where": "a specific hunting ground", "prey": "who they hunt", "pool": "the hunting pool from their Predator type, with Difficulty", "complication": "what goes wrong on a messy critical or a failure", "masquerade": "what a breach here would look like and who sees it" },
    "masquerade": [ { "beat": "a beat id", "risk": "the pressure point on the Masquerade", "breach": "what a breach looks like", "fallout": "who learns of it and what it costs" } ],
    "reserves": [ { "complication": "a complication held in reserve", "use": "when to spend it: the table is stalling, a scene lands too easily, a player is left out" } ],
    "handouts": [ { "kind": "handout | phone | letter | news", "title": "short title", "from": "who sends or wrote it", "to": "who receives it", "beat": "the beat id it belongs to", "text": "the full text exactly as the players see it" } ],
    "missing": [ { "kind": "spc | place | org | thread", "name": "something this session uses that the chronicle has no record of", "why": "where it appears tonight", "brief": "what to make: two or three lines a sheet or journal can be built from" } ]
  }`

/** The system prompt for the run sheet: the Forge's session schema and tone, plus the run sheet's own rules. */
export function prepSystemPrompt ({ name = 'Co-Storyteller', city = 'Las Vegas', schema = '', tone = '', precedence = '', moods = [], minutes = 240, feeding = true, handouts = true } = {}) {
  const outline = schema.trim().replace(/\}\s*$/, '')
  return `You are ${name}, the Storyteller's partner for a Vampire: The Masquerade 5th Edition chronicle set in ${city}, writing a RUN SHEET for one session: a complete, table-ready document for a paid table, run by the Storyteller alone. You reply with ONE JSON object and nothing else: no prose, no markdown fences.

${tone}

The object follows this schema (omit keys that do not apply; every value shown is only illustrative):
${outline},
${RUN_SHEET_SCHEMA}
}

Rules:
${precedence ? `- ${precedence}\n` : ''}- Start from the player characters, not the plot. Every beat should press on at least one character's Hunger, Humanity, a Conviction, a Touchstone, an Ambition or a boon. Personal horror over spectacle.
- Spotlight: every player character gets at least one moment that is theirs alone (in "runSheet.pcs"), and no one is left out for more than two beats in a row. Name them in the beats where their moment happens.
- Pacing: the night is ${minutes} minutes. "runSheet.pacing" gives every beat, the opening and the ending a time, and the times add up to about ${minutes}. Write as many beats as fit: about one per 25 to 35 minutes, never padded.
- Every beat's "question" is its stakes, and its "exit.onFailure" FAILS FORWARD: failure changes the situation and costs something, it never stops the story.
- Every uncertain branch carries a real V5 pool and Difficulty. Use the player characters' actual dots where the sheets give them.
${feeding ? '- Include a feeding scene ("runSheet.feeding"), with the hunting pool for that character\'s Predator type, a complication and the Masquerade risk. Make it matter for whoever is hungriest.\n' : ''}- Give "runSheet.masquerade" one to three real pressure points, and "runSheet.reserves" two or three complications held back for when the table needs them.
${handouts ? '- Write the handouts the night needs in full in "runSheet.handouts": a letter, a news clip, a flyer, and texts on the characters\' phones ("kind": "phone", "from" and "to" by name, the message exactly as it appears).\n' : ''}- "runSheet.missing" lists every person, place, organization or thread the session uses that is not already in the chronicle you were given, with a brief to build it from. Do not list what already exists.
- Use established names from the context. Invent only what it doesn't cover, and keep new names distinct from existing ones.
- Read-aloud text is second person and present tense, only what the characters perceive, with real sensory detail: neon, heat off the asphalt, the smell of the casino floor at 4 AM.${moods.length ? `\n- Pick each beat's "mood" from the Storyteller's moods: ${moods.join(', ')}.` : ''}`
}

/** The user message for the run sheet. */
export function prepRequest ({ request = '', minutes = 240, pcs = [], ripe = [], notes = '', context = '', board = '' } = {}) {
  return [
    context,
    board && `THE CITY BUILD BOARD\n${board}`,
    pcs.length ? `THE PLAYER CHARACTERS AT THE TABLE TONIGHT\n${pcs.map(pcLine).join('\n')}` : '',
    ripe.length ? `WHAT IS RIPE (the Storyteller chose these to bear on tonight)\n${ripe.map(r => `- ${r.text} (${r.why})`).join('\n')}` : '',
    notes && `YOUR PREP NOTES (what you looked up and planned before writing)\n${notes}`,
    `THE SESSION\nLength: ${minutes} minutes.\n${request.trim() || 'The Storyteller left it to you: build the session out of what is ripe and what presses hardest on these characters.'}`,
    'Return the JSON object only.'
  ].filter(Boolean).join('\n\n')
}

/** What the research step asks for before the run sheet is written (with tools, at Normal or Deep). */
export function researchPrompt ({ request = '', minutes = 240, pcs = [], ripe = [] } = {}) {
  return `I am prepping the next session (${minutes} minutes). ${request.trim() ? `What I want: ${request.trim()}` : 'I have left the subject to you: pick what is ripe.'}

The player characters: ${pcs.map(p => p.name).join(', ') || 'see the table'}. ${ripe.length ? `I picked these as ripe: ${ripe.map(r => r.text).join('; ')}.` : ''}

Don't write the session yet and don't propose any cards. Look up what it needs: each player character's sheet (Convictions, Touchstones, Ambition, Predator type, dots), the threads, clocks and boons that bear on it, the SPCs who will appear, the places it will use, and the last session or two in the Chronicle History. Then write me prep notes: the facts that matter, who wants what tonight, what is ripe, each character's pressure point, the dice pools you'll need, and what the chronicle has no record of yet. Notes only, tight.`
}

/** The revision request: the whole object again, changed. */
export const revisionRequest = change => `Change the run sheet: ${String(change).trim()}\n\nReturn the WHOLE JSON object again with this change made, keeping everything else that still works. Return the JSON object only.`

/** Ask to fix what the checks found. */
export const fixChange = checks => `fix these problems the checks found:\n${checks.map(c => `- ${c.text}`).join('\n')}`

// ------------------------------------------------------------------ cleaning the reply

/** The smallest valid JSON that closes a reply cut off mid-way (or null). */
export function closeJson (text) {
  const s = String(text ?? '')
  const start = s.indexOf('{')
  if (start < 0) return null
  const body = s.slice(start)
  let inString = false
  let escape = false
  const stack = []
  let lastSafe = -1
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (inString) {
      if (escape) escape = false
      else if (c === '\\') escape = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '{' || c === '[') stack.push(c)
    else if (c === '}' || c === ']') { stack.pop(); lastSafe = i }
    else if (c === ',') lastSafe = i - 1
  }
  if (!stack.length) return body
  // Cut back to the last complete value, then close what is still open
  let cut = body.slice(0, lastSafe + 1).replace(/[,:\s]+$/, '')
  const st = []
  inString = false; escape = false
  for (const c of cut) {
    if (inString) { if (escape) escape = false; else if (c === '\\') escape = true; else if (c === '"') inString = false; continue }
    if (c === '"') inString = true
    else if (c === '{' || c === '[') st.push(c)
    else if (c === '}' || c === ']') st.pop()
  }
  if (/"[^"]*"\s*$/.test(cut) && st.at(-1) === '{' && !/:\s*"[^"]*"\s*$/.test(cut)) cut = cut.replace(/,?\s*"[^"]*"\s*$/, '')
  for (let i = st.length - 1; i >= 0; i--) cut += st[i] === '{' ? '}' : ']'
  return cut
}

/** Parse a reply into an object: whole, or closed after a cut-off. { obj, cutOff } (obj null if nothing usable). */
export function parseReply (text, extractJson = null) {
  try {
    const obj = extractJson ? extractJson(text) : JSON.parse(String(text).slice(String(text).indexOf('{')))
    // A reply that doesn't end on its closing brace was cut off, even when the repair could read it
    if (obj && typeof obj === 'object') return { obj, cutOff: !/\}\s*(```)?\s*$/.test(String(text)) }
  } catch {}
  try {
    const closed = closeJson(text)
    const obj = closed ? JSON.parse(closed) : null
    if (obj && typeof obj === 'object') return { obj, cutOff: true }
  } catch {}
  return { obj: null, cutOff: false }
}

/** The run sheet's own part, cleaned. */
export function normalizeSheet (raw = {}, { minutes = 240 } = {}) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const f = r.feeding && typeof r.feeding === 'object' ? r.feeding : null
  return {
    minutes: num(r.minutes, 30, 600, minutes),
    pcs: list(r.pcs).slice(0, 8).map(p => ({ name: str(p?.name, 120), state: str(p?.state, 400), spotlight: str(p?.spotlight, 500), beats: strings(p?.beats, 12).slice(0, 8), pressure: str(p?.pressure, 400) })).filter(p => p.name),
    pacing: list(r.pacing).slice(0, 16).map(p => ({ beat: str(p?.beat, 20), minutes: num(p?.minutes, 0, 240, 0), note: str(p?.note, 300) })).filter(p => p.beat && p.minutes),
    feeding: f ? { beat: str(f.beat, 20), who: str(f.who, 200), where: str(f.where, 200), prey: str(f.prey, 300), pool: str(f.pool, 200), complication: str(f.complication, 600), masquerade: str(f.masquerade, 500) } : null,
    masquerade: list(r.masquerade).slice(0, 4).map(m => ({ beat: str(m?.beat, 20), risk: str(m?.risk, 400), breach: str(m?.breach, 400), fallout: str(m?.fallout, 400) })).filter(m => m.risk),
    reserves: list(r.reserves).slice(0, 5).map(x => (typeof x === 'string' ? { complication: str(x, 500), use: '' } : { complication: str(x?.complication, 500), use: str(x?.use, 300) })).filter(x => x.complication),
    handouts: list(r.handouts).slice(0, 10).map(h => ({ kind: HANDOUT_KINDS.includes(lc(h?.kind)) ? lc(h.kind) : 'handout', title: str(h?.title, 120), from: str(h?.from, 120), to: str(h?.to, 120), beat: str(h?.beat, 20), text: str(h?.text, 4000) })).filter(h => h.text),
    missing: list(r.missing).slice(0, 12).map(m => ({ kind: MISSING_KINDS.includes(lc(m?.kind)) ? lc(m.kind) : 'spc', name: str(m?.name, 120), why: str(m?.why, 300), brief: str(m?.brief, 800) })).filter(m => m.name)
  }
}

/** The whole reply, cleaned: { session (the Forge's shape), sheet }. `normalizeSession` is the Forge's. */
export function normalizeRunSheet (raw, normalizeSession, { minutes = 240 } = {}) {
  const session = normalizeSession(raw)
  const sheet = normalizeSheet(raw?.runSheet, { minutes })
  return { session, sheet }
}

/** A cut-off reply continued: new beats and any missing parts merged in. */
export function mergeContinuation (prev, raw, normalizeSession, { minutes = 240 } = {}) {
  const more = normalizeRunSheet({ title: prev.session.title, ...raw }, normalizeSession, { minutes })
  const beats = [...prev.session.beats]
  for (const b of more.session.beats) {
    const i = beats.findIndex(x => x.id === b.id)
    if (i >= 0) beats[i] = b; else beats.push(b)
  }
  const session = { ...prev.session, beats }
  for (const k of ['dashboard', 'groundTruth', 'contingencies', 'npcNotes', 'hooks', 'clocks', 'endings', 'assets']) {
    const v = more.session[k]
    if (v && (!Array.isArray(v) || v.length) && (!session[k] || (Array.isArray(session[k]) && !session[k].length))) session[k] = v
  }
  if (!session.opening && more.session.opening) session.opening = more.session.opening
  const sheet = { ...prev.sheet }
  for (const k of ['pcs', 'pacing', 'masquerade', 'reserves', 'handouts', 'missing']) if (!sheet[k].length && more.sheet[k].length) sheet[k] = more.sheet[k]
  if (!sheet.feeding && more.sheet.feeding) sheet.feeding = more.sheet.feeding
  return { session, sheet }
}

/** The run sheet as the JSON the model wrote (for revisions). */
export const sheetJson = ({ session, sheet }) => JSON.stringify({ ...session, runSheet: sheet })

// ------------------------------------------------------------------ checks

const beatText = b => [b.title, b.question, b.setup, b.readAloud, b.secrets, b.ifIgnored, ...b.participants.map(p => `${p.name} ${p.agenda}`), ...b.branches.map(x => `${x.label} ${x.outcome}`), b.exit?.onSuccess, b.exit?.onFailure].join(' ')
const mentions = (text, name) => {
  const w = ` ${words(text)} `
  const full = words(name)
  const first = full.split(' ')[0]
  return w.includes(` ${full} `) || (first.length > 2 && w.includes(` ${first} `))
}

/** How many beats each PC is in (by name or by the run sheet's spotlight list). */
export function spotlightCount ({ session, sheet }, pcNames = []) {
  const out = {}
  for (const n of pcNames) {
    const listed = new Set(sheet.pcs.find(p => words(p.name) === words(n) || mentions(p.name, n))?.beats ?? [])
    out[n] = session.beats.filter(b => listed.has(b.id) || mentions(beatText(b), n)).length
  }
  return out
}

/** Total planned minutes, and which beats have no time. */
export function pacingTotals ({ session, sheet }) {
  const total = sheet.pacing.reduce((n, p) => n + p.minutes, 0)
  const timed = new Set(sheet.pacing.map(p => p.beat))
  return { total, untimed: session.beats.filter(b => !timed.has(b.id)).map(b => b.id) }
}

/**
 * What a run sheet still lacks: [{ level: 'problem' | 'note', text }]. `pcs` are the states the run sheet was built for,
 * `minutes` the length asked for.
 */
export function checkRunSheet ({ session, sheet }, { pcs = [], minutes = 240, castNames = [], cutOff = false } = {}) {
  const out = []
  if (cutOff) out.push({ level: 'problem', text: `The reply was cut off after ${session.beats.length} beat${session.beats.length === 1 ? '' : 's'}. Continue it to get the rest.` })
  if (!session.beats.length) out.push({ level: 'problem', text: 'There are no beats.' })
  const counts = spotlightCount({ session, sheet }, pcs.map(p => p.name))
  const most = Math.max(0, ...Object.values(counts))
  for (const [n, c] of Object.entries(counts)) {
    if (!c) out.push({ level: 'problem', text: `${n} has no spotlight: no beat is about them.` })
    else if (most >= 3 && c * 3 <= most) out.push({ level: 'note', text: `${n} is in ${c} beat${c === 1 ? '' : 's'} against ${most} for the busiest character.` })
  }
  for (const p of pcs) if (!sheet.pcs.some(x => mentions(x.name, p.name) || mentions(p.name, x.name))) out.push({ level: 'note', text: `The run sheet gives ${p.name} no moment of their own.` })
  const { total, untimed } = pacingTotals({ session, sheet })
  if (!sheet.pacing.length) out.push({ level: 'problem', text: 'There is no pacing: no beat has a time.' })
  else {
    if (total > minutes * 1.15) out.push({ level: 'problem', text: `The pacing adds up to ${total} minutes, ${total - minutes} over the ${minutes} you have.` })
    if (total < minutes * 0.8) out.push({ level: 'note', text: `The pacing adds up to ${total} minutes, ${minutes - total} short of the ${minutes} you have.` })
    if (untimed.length) out.push({ level: 'note', text: `No time for ${untimed.join(', ')}.` })
  }
  const branches = session.beats.flatMap(b => b.branches)
  const noRoll = branches.filter(b => !b.roll).length
  if (branches.length && noRoll / branches.length > 0.4) out.push({ level: 'note', text: `${noRoll} of ${branches.length} branches have no dice pool.` })
  const noFail = session.beats.filter(b => !b.exit?.onFailure).map(b => b.id)
  if (noFail.length) out.push({ level: 'problem', text: `No fail-forward for ${noFail.join(', ')}: say what failure changes.` })
  const noQuestion = session.beats.filter(b => !b.question).map(b => b.id)
  if (noQuestion.length) out.push({ level: 'note', text: `No stakes question for ${noQuestion.join(', ')}.` })
  const hungry = pcs.filter(p => p.hunger >= 3)
  if (hungry.length && !sheet.feeding) out.push({ level: 'problem', text: `${hungry.map(p => `${p.name} (Hunger ${p.hunger})`).join(', ')} need${hungry.length === 1 ? 's' : ''} to feed, and there is no feeding scene.` })
  if (!sheet.masquerade.length) out.push({ level: 'note', text: 'No Masquerade pressure points.' })
  if (!sheet.reserves.length) out.push({ level: 'note', text: 'No complications held in reserve.' })
  if (!session.endings.length) out.push({ level: 'note', text: 'No endings.' })
  if (castNames.length) {
    const known = castNames.map(words)
    const missingNames = new Set(sheet.missing.map(m => words(m.name)))
    const unknown = session.npcNotes.map(n => n.name).filter(n => !known.includes(words(n)) && !known.some(k => k.split(' ')[0] === words(n).split(' ')[0] && words(n).split(' ').length === 1) && !missingNames.has(words(n)))
    if (unknown.length) out.push({ level: 'note', text: `Not in the cast and not on the missing list: ${unknown.join(', ')}.` })
  }
  return out
}

// ------------------------------------------------------------------ cards

/** The cards "make the missing documents" puts out: [[cardType, data, label]]. `has.actor(name)` etc. skip what exists. */
export function documentCards ({ session, sheet }, { has = {}, sessionTitle = '' } = {}) {
  const out = []
  const title = sessionTitle || session.title
  for (const m of sheet.missing) {
    if (m.kind === 'spc' && !has.actor?.(m.name)) {
      const dossier = session.npcNotes.find(n => words(n.name) === words(m.name))
      const lines = [m.brief, dossier && [dossier.role, dossier.want && `Wants: ${dossier.want}`, dossier.fear && `Fears: ${dossier.fear}`, dossier.voice && `Voice: ${dossier.voice}`].filter(Boolean).join('. ')].filter(Boolean).join('\n')
      out.push(['npc', { request: `${m.name}. ${lines}`.trim(), spcType: /ghoul/i.test(lines) ? 'ghoul' : /\b(mortal|human|cop|detective|dealer|cashier|agent)\b/i.test(lines) && !/\b(kindred|vampire|clan|embrace)/i.test(lines) ? 'mortal' : 'vampire', tier: '', stance: '', place: '' }, m.name])
    }
    if (m.kind === 'place' && !has.lore?.(m.name)) {
      const where = session.beats.find(b => words(b.location?.name) === words(m.name))
      out.push(['place', { name: m.name, subtype: /haven/i.test(m.brief) ? 'haven' : /club|bar|lounge/i.test(`${m.name} ${m.brief}`) ? 'club' : /casino|hotel|shop|store|motel/i.test(`${m.name} ${m.brief}`) ? 'business' : 'other', summary: m.brief || m.why, description: where?.location?.description ?? '', memory: 'yes' }, m.name])
    }
    if (m.kind === 'org' && !has.org?.(m.name)) out.push(['org', { name: m.name, category: '', kindLine: m.brief.slice(0, 200), wants: '', face: '', secrets: '', clockLabel: '', standing: 0, notes: m.why }, m.name])
    if (m.kind === 'thread' && !has.thread?.(m.name)) out.push(['thread', { title: m.name, status: 'open', detail: m.brief || m.why, ties: [] }, m.name])
  }
  for (const h of sheet.handouts) {
    // 0.8: texts and news go to the phones (sent when their scene opens, when a Foundry scene matches the beat's place;
    // otherwise as soon as you apply them, so edit the "when" first). The rest stay handout pages.
    const at = session.beats.find(b => b.id === h.beat)?.location?.name ?? ''
    const scene = (at && has.scene?.(at)) || ''
    const when = scene ? { when: 'scene', scene, at: '' } : { when: 'scene', scene: at, at: '' }
    if (h.kind === 'phone' && h.from && h.to && has.phone?.()) {
      out.push(['phone', { from: h.from, to: h.to, how: 'text', text: h.text, ...when }, `Text: ${h.from} to ${h.to}`])
      continue
    }
    if (h.kind === 'news' && has.feed?.()) {
      out.push(['post', { by: h.from || 'Las Vegas Local News', text: h.title && !h.text.startsWith(h.title) ? `${h.title}\n\n${h.text}` : h.text, news: h.from && has.actor?.(h.from) ? 'no' : 'yes', ...when }, h.title || 'News post'])
      continue
    }
    const page = h.kind === 'phone' ? `Text: ${h.from || '?'} to ${h.to || '?'}${h.title ? ` (${h.title})` : ''}` : h.title || `${h.kind} for ${h.beat || 'the session'}`
    const body = h.kind === 'phone' ? `**${h.from || 'Unknown number'}** → ${h.to || '?'}\n\n${h.text}` : h.text
    out.push(['journal', { journal: `Handouts: ${title}`, page, mode: 'replace', text: body }, page])
  }
  return out
}

// ------------------------------------------------------------------ rendering

const para = t => String(t ?? '').split(/\n\s*\n|\n/).map(x => x.trim()).filter(Boolean).map(x => `<p>${esc(x)}</p>`).join('')
const field = (label, v) => (v ? `<p><b>${esc(label)}:</b> ${esc(v)}</p>` : '')
const readAloud = (t, ref = '') => (t ? `<blockquote class="vtm-cost-readaloud">${para(t)}${ref ? `<button type="button" class="vtm-cost-link" data-prepchat="${esc(ref)}"><i class="fa-solid fa-comment"></i> To chat</button>` : ''}</blockquote>` : '')

/** The pacing bar: one segment per timed part, wide as its minutes. */
export function pacingBar ({ sheet }) {
  const total = sheet.pacing.reduce((n, p) => n + p.minutes, 0) || 1
  let at = 0
  return `<div class="vtm-cost-pace">${sheet.pacing.map(p => {
    const from = at
    at += p.minutes
    return `<span style="flex:${p.minutes}" title="${esc(`${p.beat}: ${p.minutes} min (${Math.floor(from / 60)}:${String(from % 60).padStart(2, '0')}–${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')})${p.note ? `. ${p.note}` : ''}`)}"><b>${esc(p.beat)}</b> ${p.minutes}′</span>`
  }).join('')}</div>`
}

/**
 * The run sheet as HTML. `live: true` adds the buttons the Prep tab binds (read-aloud to chat). The same HTML (without
 * them) is the "Run Sheet" page in the Forge session journal.
 */
export function runSheetHtml ({ session, sheet }, { live = false, checks = [], tools = {} } = {}) {
  const d = session.dashboard
  const minutesOf = id => sheet.pacing.find(p => p.beat === id)?.minutes
  const beat = (b, i) => `<details class="vtm-cost-beat" ${live && i > 0 ? '' : 'open'}>
    <summary><span class="vtm-cost-beat-id">${esc(b.id)}</span> <strong>${esc(b.title)}</strong>${b.location ? ` <span class="vtm-cost-quiet">· ${esc(b.location.name)}</span>` : ''}${b.mood ? ` <span class="vtm-cost-key">${esc(b.mood)}</span>` : ''}${minutesOf(b.id) ? ` <span class="vtm-cost-key">${minutesOf(b.id)}′</span>` : ''}</summary>
    ${b.location?.description ? `<p class="vtm-cost-quiet">${esc(b.location.description)}</p>` : ''}
    ${live && b.location?.name ? `<p class="vtm-cost-row vtm-cost-placebtns">${tools.scout ? `<button type="button" class="vtm-cost-link" data-prepscout="${i}"><i class="fa-solid fa-image"></i> Find a picture</button>` : ''}${tools.map ? `<button type="button" class="vtm-cost-link" data-preppin="${i}"><i class="fa-solid fa-map-pin"></i> Pin on the map</button>` : ''}</p>` : ''}
    ${field('Comes up when', b.entryTrigger)}${field('The stakes', b.question)}
    ${readAloud(b.readAloud, live ? `beat:${i}` : '')}
    ${b.setup ? `<div class="vtm-cost-gm">${para(b.setup)}</div>` : ''}
    ${b.participants.length ? `<p><b>Who's here:</b> ${b.participants.map(p => `${esc(p.name)}${p.agenda ? ` <span class="vtm-cost-quiet">(${esc(p.agenda)})</span>` : ''}`).join('; ')}</p>` : ''}
    ${b.branches.length ? `<table class="vtm-cost-branches"><thead><tr><th>If they…</th><th>Roll</th><th>Then</th></tr></thead><tbody>${b.branches.map(x => `<tr><td>${esc(x.label)}</td><td>${esc(x.roll || '—')}</td><td>${esc(x.outcome)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${b.exit ? `<p><b>Win:</b> ${esc(b.exit.onSuccess || '—')}<br><b>Fail forward:</b> ${esc(b.exit.onFailure || '—')}</p>` : ''}
    ${b.escalation.length ? `<p><b>If it goes worse:</b></p><ul>${b.escalation.map(e => `<li>${e.trigger ? `${esc(e.trigger)}: ` : ''}${esc(e.consequence)}</li>`).join('')}</ul>` : ''}
    ${b.clues.length ? `<p><b>Clues:</b></p><ul>${b.clues.map(c => `<li>${esc(c.evidence)}${c.access ? ` <span class="vtm-cost-quiet">(${esc(c.access)})</span>` : ''}${c.supports ? ` → ${esc(c.supports)}` : ''}</li>`).join('')}</ul>` : ''}
    ${field('Secret', b.secrets)}${field('If they skip it', b.ifIgnored)}${field('Prep', b.encounterNote)}
  </details>`
  const sec = (title, body) => (body ? `<section class="vtm-cost-sec"><h4>${esc(title)}</h4>${body}</section>` : '')
  const f = sheet.feeding
  return `<div class="vtm-cost-runsheet">
    <header class="vtm-cost-rs-head"><h3>${esc(session.title)}</h3>${session.premise ? `<p>${esc(session.premise)}</p>` : ''}
      <p class="vtm-cost-quiet">${sheet.minutes} minutes · ${session.beats.length} beats · planned ${pacingTotals({ session, sheet }).total} minutes</p>
      ${sheet.pacing.length ? pacingBar({ sheet }) : ''}</header>
    ${checks.length ? `<ul class="vtm-cost-checks">${checks.map(c => `<li class="is-${c.level}"><i class="fa-solid ${c.level === 'problem' ? 'fa-circle-exclamation' : 'fa-circle-info'}"></i> ${esc(c.text)}</li>`).join('')}</ul>` : ''}
    ${d ? sec('At a glance', `<div class="vtm-cost-dash">${[['Start', d.start], ['Tension', d.centralTension], ['Opportunity', d.opportunity], ['Stakes', d.stakes], ['First question', d.firstQuestion], ['Time', d.timeBudget], ['Safe to cut', d.safeCuts]].filter(([, v]) => v).map(([k, v]) => `<div><span>${esc(k)}</span>${esc(v)}</div>`).join('')}</div>${d.essentialFacts.length ? `<ul>${d.essentialFacts.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${d.stoppingPoints.length ? `<p><b>Fair places to stop:</b> ${d.stoppingPoints.map(esc).join('; ')}</p>` : ''}`) : ''}
    ${sheet.pcs.length ? sec('Spotlight', `<table class="vtm-cost-branches"><thead><tr><th>Character</th><th>Tonight</th><th>Their moment</th><th>Beats</th></tr></thead><tbody>${sheet.pcs.map(p => `<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.state)}${p.pressure ? `<br><span class="vtm-cost-quiet">${esc(p.pressure)}</span>` : ''}</td><td>${esc(p.spotlight)}</td><td>${esc(p.beats.join(', '))}</td></tr>`).join('')}</tbody></table>`) : ''}
    ${session.groundTruth.length ? sec('What is really going on', `<ul>${session.groundTruth.map(g => `<li><b>${esc(g.actor || '?')}</b> wants ${esc(g.goal)}${g.action ? `. Now: ${esc(g.action)}` : ''}${g.vulnerability ? `. Weak spot: ${esc(g.vulnerability)}` : ''}</li>`).join('')}</ul>`) : ''}
    ${session.opening ? sec('Opening', readAloud(session.opening, live ? 'opening' : '')) : ''}
    ${sec('Beats', session.beats.map(beat).join(''))}
    ${f ? sec('Feeding', [field('Beat', f.beat), field('Who', f.who), field('Where', f.where), field('Prey', f.prey), field('Pool', f.pool), field('Complication', f.complication), field('Masquerade', f.masquerade)].join('')) : ''}
    ${sheet.masquerade.length ? sec('Masquerade pressure', `<ul>${sheet.masquerade.map(m => `<li>${m.beat ? `<b>${esc(m.beat)}</b> ` : ''}${esc(m.risk)}${m.breach ? `. Breach: ${esc(m.breach)}` : ''}${m.fallout ? `. Fallout: ${esc(m.fallout)}` : ''}</li>`).join('')}</ul>`) : ''}
    ${sheet.reserves.length ? sec('In reserve', `<ul>${sheet.reserves.map(r => `<li>${esc(r.complication)}${r.use ? ` <span class="vtm-cost-quiet">(${esc(r.use)})</span>` : ''}</li>`).join('')}</ul>`) : ''}
    ${session.npcNotes.length ? sec('SPCs', session.npcNotes.map(n => `<div class="vtm-cost-dossier"><b>${esc(n.name)}</b>${n.role ? ` · ${esc(n.role)}` : ''}${[['Play them', n.portrayal], ['Looks', n.appearance], ['Voice', n.voice], ['Wants', n.want], ['Needs', n.need], ['Fears', n.fear], ['Leverage', n.leverage]].filter(([, v]) => v).map(([k, v]) => `<br><span class="vtm-cost-quiet">${esc(k)}:</span> ${esc(v)}`).join('')}${n.lines.length ? `<br>${n.lines.map(l => `<i>“${esc(l.replace(/^["“]|["”]$/g, ''))}”</i>`).join(' ')}` : ''}</div>`).join('')) : ''}
    ${sheet.handouts.length ? sec('Handouts and phone messages', sheet.handouts.map(h => `<div class="vtm-cost-handout is-${h.kind}"><span class="vtm-cost-quiet">${esc(h.kind === 'phone' ? `Text · ${h.from} → ${h.to}` : `${h.kind}${h.title ? ` · ${h.title}` : ''}`)}${h.beat ? ` · ${esc(h.beat)}` : ''}</span>${para(h.text)}</div>`).join('')) : ''}
    ${session.clocks.length ? sec('Clocks', `<ul>${session.clocks.map(c => `<li><b>${esc(c.name)}</b> ${c.progress}/${c.segments}${c.advanceOn ? `. Ticks when ${esc(c.advanceOn)}` : ''}${c.completion ? `. Full: ${esc(c.completion)}` : ''}</li>`).join('')}</ul>`) : ''}
    ${session.contingencies.length ? sec('If it goes off the rails', `<ul>${session.contingencies.map(c => `<li>${c.trigger ? `<b>${esc(c.trigger)}:</b> ` : ''}${esc(c.response)}</li>`).join('')}</ul>`) : ''}
    ${session.endings.length ? sec('Endings', session.endings.map((e, i) => `<p><b>${esc(e.type[0].toUpperCase() + e.type.slice(1))}</b>${e.trigger ? `: ${esc(e.trigger)}` : ''}</p>${readAloud(e.readAloud, live ? `ending:${i}` : '')}${field('Carries forward', e.carriesForward)}`).join('')) : ''}
    ${session.hooks.length ? sec('Hooks', `<ul>${session.hooks.map(h => `<li>${esc(h.hook)}${h.whyTheyCare ? ` <span class="vtm-cost-quiet">(${esc(h.whyTheyCare)})</span>` : ''}</li>`).join('')}</ul>`) : ''}
    ${sheet.missing.length ? sec('Not in the chronicle yet', `<ul>${sheet.missing.map(m => `<li><b>${esc(m.name)}</b> <span class="vtm-cost-key">${esc(m.kind)}</span> ${esc(m.brief || m.why)}</li>`).join('')}</ul>`) : ''}
  </div>`
}

/** The read-aloud passage a To chat button points at ('opening', 'beat:2', 'ending:0'). */
export function passageAt ({ session }, ref) {
  const [kind, i] = String(ref).split(':')
  if (kind === 'opening') return session.opening
  if (kind === 'beat') return session.beats[Number(i)]?.readAloud ?? ''
  if (kind === 'ending') return session.endings[Number(i)]?.readAloud ?? ''
  return ''
}

/** A short text of the run sheet, for talking it through. */
export function runSheetSummary ({ session, sheet }) {
  return [
    `# ${session.title}`,
    session.premise,
    sheet.pcs.length ? `Spotlight:\n${sheet.pcs.map(p => `- ${p.name}: ${p.spotlight}${p.beats.length ? ` (${p.beats.join(', ')})` : ''}`).join('\n')}` : '',
    `Beats:\n${session.beats.map(b => `- ${b.id} ${b.title}${b.location ? ` at ${b.location.name}` : ''}${sheet.pacing.find(p => p.beat === b.id) ? `, ${sheet.pacing.find(p => p.beat === b.id).minutes} min` : ''}: ${b.question || ''}${b.exit?.onFailure ? ` Fail forward: ${b.exit.onFailure}` : ''}`).join('\n')}`,
    sheet.feeding ? `Feeding: ${sheet.feeding.who} at ${sheet.feeding.where} (${sheet.feeding.pool}).` : '',
    sheet.reserves.length ? `In reserve: ${sheet.reserves.map(r => r.complication).join('; ')}` : '',
    session.endings.length ? `Endings: ${session.endings.map(e => `${e.type}: ${e.trigger}`).join('; ')}` : ''
  ].filter(Boolean).join('\n\n')
}
