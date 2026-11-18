/**
 * VtM Chronicle Suite — Forge: session scripts
 *
 * Pure logic, no Foundry calls. A "Session Outline" is a co-Storyteller's
 * prep document, adapted from a much larger manual GM-prep framework down to
 * what one AI call can reliably produce in full: a live-session dashboard
 * (the one-glance "how do I run this" summary), a ground-truth layer (what's
 * really happening, independent of the PCs), full SPC dossiers, a sequence
 * of Beats — each a scene with a location/mood, branches anticipating what
 * the players do, clues, an escalation ladder and an exit — a hook register,
 * pressure clocks, and several ending variants. Nothing here is safe to read
 * to players as-is — even the read-aloud text is meant to be performed live
 * by the Storyteller, not shown to them — so the whole document is GM-only.
 *
 * Deliberately NOT included, because they'd either bloat a single AI call
 * past the point models stay coherent or duplicate something Forge already
 * does elsewhere: a literal branching scene GRAPH (beats stay a sequence;
 * "entryTrigger" says when a beat is entered, which is enough to run non-
 * linearly without the AI maintaining a graph), per-PC character-state
 * tracking (Chronicle Memory and the previous session's recap already carry
 * continuity), separate dialogue-branch/action-branch numbering (one
 * "branches" list covers both — the prompt asks for a mix), full encounter-
 * module checklists (one short "encounterNote" per beat instead), and an
 * end-of-session record (that's what Wrap Up/Recap already is).
 *
 * A session is also LIVE: during play, the Storyteller logs short notes as
 * things actually happen (pure local writes, no AI), and can ask "what
 * happens next?" at any point — one fast call that reads the plan, the live
 * log and the Chronicle Memory, and returns new Beats to append. Afterward,
 * "wrap up" turns the live log into a recap, and a condensed version of that
 * can be saved to Chronicle Memory so what actually happened becomes canon.
 */

import { clip } from './vocab.js'

const str = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max))
const list = v => (Array.isArray(v) ? v : v ? [v] : [])
const strings = (v, max = 400) => list(v).map(x => str(x, max)).filter(Boolean)

// ------------------------------------------------------------------ beats

const normalizeLocation = raw => {
  if (!raw) return null
  if (typeof raw === 'string') return str(raw, 120) ? { name: str(raw, 120), description: '' } : null
  const name = str(raw.name, 120)
  return name ? { name, description: str(raw.description ?? raw.sensory, 500) } : null
}

const normalizeClue = raw => (typeof raw === 'string'
  ? { evidence: str(raw, 400), access: '', supports: '', reliability: '' }
  : { evidence: str(raw?.evidence ?? raw?.clue, 400), access: str(raw?.access, 200), supports: str(raw?.supports ?? raw?.conclusion, 300), reliability: str(raw?.reliability ?? raw?.source, 150) })

const normalizeEscalationStep = raw => (typeof raw === 'string'
  ? { trigger: '', consequence: str(raw, 400) }
  : { trigger: str(raw?.trigger, 200), consequence: str(raw?.consequence ?? raw?.response, 400) })

const normalizeExit = raw => {
  if (!raw || typeof raw !== 'object') return null
  const onSuccess = str(raw.onSuccess ?? raw.success, 500)
  const onFailure = str(raw.onFailure ?? raw.failure, 500)
  return (onSuccess || onFailure) ? { onSuccess, onFailure } : null
}

/** One beat: a scene the Storyteller has prepped, with branches anticipating what the players do. */
function normalizeBeat (raw) {
  if (!raw || typeof raw !== 'object') return null
  const title = str(raw.title ?? raw.name, 160)
  if (!title) return null
  return {
    id: /^[A-Za-z0-9._-]{1,12}$/.test(raw.id) ? raw.id : '', // filled in with S01/S02... by normalizeSession if blank
    title,
    location: normalizeLocation(raw.location),
    mood: str(raw.mood ?? raw.ambiance, 60),
    entryTrigger: str(raw.entryTrigger ?? raw.entry ?? raw.trigger, 300),
    question: str(raw.question ?? raw.stakesQuestion, 300),
    setup: str(raw.setup ?? raw.staging, 3000),
    readAloud: str(raw.readAloud ?? raw.boxText, 2000),
    participants: list(raw.participants ?? raw.npcs).slice(0, 6).map(p => (typeof p === 'string'
      ? { name: str(p, 100), agenda: '' }
      : { name: str(p?.name, 100), agenda: str(p?.agenda ?? p?.want, 300) })).filter(p => p.name),
    branches: list(raw.branches).slice(0, 5).map(b => ({
      label: str(b?.label ?? b?.if, 200),
      outcome: str(b?.outcome ?? b?.then ?? b?.text, 1500),
      roll: str(b?.roll ?? b?.dicePool ?? b?.pool, 200)
    })).filter(b => b.label && b.outcome),
    ifIgnored: str(raw.ifIgnored ?? raw.ignored, 800),
    secrets: str(raw.secrets, 1500),
    clues: list(raw.clues).slice(0, 5).map(normalizeClue).filter(c => c.evidence),
    escalation: list(raw.escalation).slice(0, 4).map(normalizeEscalationStep).filter(e => e.consequence),
    exit: normalizeExit(raw.exit),
    encounterNote: str(raw.encounterNote ?? raw.module, 500),
    live: !!raw.live // set only by appendContinuation, marking a beat added mid-session rather than prepped
  }
}

const normalizeContingency = raw => (typeof raw === 'string'
  ? { trigger: '', response: str(raw, 800) }
  : { trigger: str(raw?.trigger ?? raw?.if, 200), response: str(raw?.response ?? raw?.then, 1200) })

/** A full SPC dossier — enough to run the character at the table without flipping back to their full sheet. Every field is optional: a bit-part NPC may only need a name and a voice note. */
const normalizeNpcNote = raw => {
  if (typeof raw === 'string') return { name: str(raw, 100), role: '', portrayal: '', appearance: '', voice: '', want: '', need: '', fear: '', leverage: '', lines: [] }
  return {
    name: str(raw?.name, 100),
    role: str(raw?.role, 150),
    portrayal: str(raw?.portrayal ?? raw?.tablePortrayal, 200),
    appearance: str(raw?.appearance, 400),
    voice: str(raw?.voice ?? raw?.note, 300),
    want: str(raw?.want ?? raw?.immediateWant, 250),
    need: str(raw?.need ?? raw?.deeperNeed, 250),
    fear: str(raw?.fear, 250),
    leverage: str(raw?.leverage ?? raw?.offers, 400),
    lines: strings(raw?.lines ?? raw?.readyLines, 200).slice(0, 3)
  }
}

const normalizeGroundTruth = raw => (typeof raw === 'string'
  ? { actor: '', goal: str(raw, 400), action: '', resources: '', vulnerability: '' }
  : { actor: str(raw?.actor ?? raw?.faction, 150), goal: str(raw?.goal, 400), action: str(raw?.action ?? raw?.currentAction, 400), resources: str(raw?.resources, 300), vulnerability: str(raw?.vulnerability ?? raw?.weakness, 300) })

const normalizeHook = raw => (typeof raw === 'string'
  ? { hook: str(raw, 400), whyTheyCare: '', firstStep: '', status: 'immediate' }
  : { hook: str(raw?.hook ?? raw?.text, 400), whyTheyCare: str(raw?.whyTheyCare ?? raw?.reason, 300), firstStep: str(raw?.firstStep ?? raw?.nextStep, 300), status: ['immediate', 'next-session', 'long-term'].includes(raw?.status) ? raw.status : 'immediate' })

const normalizeClock = raw => (typeof raw === 'string'
  ? null
  : {
      name: str(raw?.name, 150),
      segments: Math.max(2, Math.min(12, Math.floor(Number(raw?.segments)) || 6)),
      progress: Math.max(0, Math.floor(Number(raw?.progress)) || 0),
      advanceOn: str(raw?.advanceOn ?? raw?.trigger, 300),
      completion: str(raw?.completion ?? raw?.effect, 400)
    })

const ENDING_TYPES = ['success', 'setback', 'quiet']
const normalizeEnding = raw => {
  if (!raw || typeof raw !== 'object') return null
  const readAloud = str(raw.readAloud, 1500)
  if (!readAloud) return null
  return {
    type: ENDING_TYPES.includes(raw.type) ? raw.type : 'success',
    trigger: str(raw.trigger, 300),
    readAloud,
    resolves: str(raw.resolves, 400),
    carriesForward: str(raw.carriesForward ?? raw.nextSession, 400)
  }
}

const normalizeAsset = raw => (typeof raw === 'string'
  ? { name: str(raw, 150), purpose: '', sceneRef: '' }
  : { name: str(raw?.name, 150), purpose: str(raw?.purpose, 250), sceneRef: str(raw?.sceneRef ?? raw?.scene, 60) })

const normalizeDashboard = raw => {
  if (!raw || typeof raw !== 'object') return null
  return {
    start: str(raw.start, 400),
    centralTension: str(raw.centralTension ?? raw.tension, 300),
    opportunity: str(raw.opportunity, 300),
    stakes: str(raw.stakes, 300),
    firstQuestion: str(raw.firstQuestion, 250),
    essentialFacts: strings(raw.essentialFacts ?? raw.facts, 250).slice(0, 6),
    timeBudget: str(raw.timeBudget, 250),
    safeCuts: str(raw.safeCuts, 300),
    stoppingPoints: strings(raw.stoppingPoints ?? raw.fairStops, 200).slice(0, 3)
  }
}

/** Clean up whatever the AI returned for a full session outline. */
export function normalizeSession (raw) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return a session script.")
  const beats = list(raw.beats).slice(0, 12).map(normalizeBeat).filter(Boolean)
  const usedIds = new Set(beats.map(b => b.id).filter(Boolean))
  let auto = 0
  for (const b of beats) {
    if (b.id) continue
    let id
    do { auto += 1; id = `S${String(auto).padStart(2, '0')}` } while (usedIds.has(id))
    b.id = id
    usedIds.add(id)
  }
  return {
    title: str(raw.title, 160) || 'Untitled Session',
    premise: str(raw.premise ?? raw.summary, 1200),
    opening: str(raw.opening ?? raw.coldOpen, 2000),
    dashboard: normalizeDashboard(raw.dashboard),
    groundTruth: list(raw.groundTruth ?? raw.whatsReallyHappening).slice(0, 6).map(normalizeGroundTruth).filter(g => g.goal),
    beats,
    contingencies: list(raw.contingencies).slice(0, 6).map(normalizeContingency).filter(c => c.response),
    npcNotes: list(raw.npcNotes ?? raw.npcs).slice(0, 12).map(normalizeNpcNote).filter(n => n.name),
    hooks: list(raw.hooks).slice(0, 8).map(normalizeHook).filter(h => h.hook),
    clocks: list(raw.clocks).slice(0, 5).map(normalizeClock).filter(Boolean),
    endings: list(raw.endings).slice(0, 4).map(normalizeEnding).filter(Boolean),
    assets: list(raw.assets).slice(0, 8).map(normalizeAsset).filter(a => a.name)
  }
}

const dedupe = (arr, keyOf) => {
  const seen = new Set()
  return arr.filter(x => {
    const k = keyOf(x)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/**
 * Replace-by-id-or-append: folds freshly-generated beats onto an existing list, replacing a beat
 * that shares an id (a corrected, finished version of one that was cut off) rather than duplicating
 * it. Shared by mergeSessionContinuation and the live "continue this beat" action.
 */
export function mergeBeats (original, addition) {
  const beats = [...original]
  for (const nb of addition) {
    const i = beats.findIndex(b => b.id && b.id === nb.id)
    if (i >= 0) beats[i] = nb
    else beats.push(nb)
  }
  return beats
}

/**
 * Fold a "continue where you left off" reply into a session that was cut off partway through.
 * `continuation` is itself a normalizeSession()-shaped object, but represents only the NEW
 * content the AI was asked for: a corrected replacement for the last beat if it was left
 * unfinished (matched by id), any further beats, and whatever top-level sections `original` was
 * still missing. Concatenating lists and re-applying normalizeSession's own caps keeps this safe
 * even if both halves are near the limit; de-duping guards against the model repeating something
 * already given despite being asked not to.
 */
export function mergeSessionContinuation (original, continuation) {
  return {
    title: original.title,
    premise: original.premise,
    opening: original.opening,
    dashboard: original.dashboard ?? continuation.dashboard,
    groundTruth: dedupe([...original.groundTruth, ...continuation.groundTruth], g => g.goal).slice(0, 6),
    beats: mergeBeats(original.beats, continuation.beats).slice(0, 12),
    contingencies: dedupe([...original.contingencies, ...continuation.contingencies], c => c.response).slice(0, 6),
    npcNotes: dedupe([...original.npcNotes, ...continuation.npcNotes], n => n.name).slice(0, 12),
    hooks: dedupe([...original.hooks, ...continuation.hooks], h => h.hook).slice(0, 8),
    clocks: dedupe([...original.clocks, ...continuation.clocks], c => c.name).slice(0, 5),
    endings: dedupe([...original.endings, ...continuation.endings], e => e.readAloud).slice(0, 4),
    assets: dedupe([...original.assets, ...continuation.assets], a => a.name).slice(0, 8)
  }
}

/**
 * The AI's reply to "what happens next?": one or more new Beats to append, plus an optional short
 * note. `existingIds` (the session's current beat ids) seeds auto-numbering so a live beat never
 * collides with one already on the plan — same scheme normalizeSession uses for the initial outline.
 */
export function normalizeContinuation (raw, existingIds = []) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return a continuation.")
  const beats = list(raw.beats).slice(0, 4).map(normalizeBeat).filter(Boolean)
  if (!beats.length) {
    // tolerate a reply shaped like a single beat, not {beats:[...]}
    const single = normalizeBeat(raw)
    if (single) beats.push(single)
  }
  const usedIds = new Set([...existingIds.filter(Boolean), ...beats.map(b => b.id).filter(Boolean)])
  let auto = 0
  for (const b of beats) {
    b.live = true
    if (b.id) continue
    let id
    do { auto += 1; id = `S${String(auto).padStart(2, '0')}` } while (usedIds.has(id))
    b.id = id
    usedIds.add(id)
  }
  return { beats, note: str(raw.note ?? raw.explanation, 500) }
}

/** Clean up whatever the AI returned for the post-session recap. */
export function normalizeRecap (raw) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return a recap.")
  return {
    title: str(raw.title, 160) || 'Session Recap',
    recap: str(raw.recap ?? raw.summary, 8000),
    keyEvents: strings(raw.keyEvents, 300).slice(0, 10),
    openThreads: strings(raw.openThreads ?? raw.threads, 300).slice(0, 8),
    canonConnections: strings(raw.canonConnections, 400).slice(0, 12),
    newLore: strings(raw.newLore, 400).slice(0, 12),
    // 0.29.0: what the session changed, proposed (threads, organizations, boons, people); nothing is applied until ticked
    proposed: Object.fromEntries(['threads', 'organizations', 'boons', 'people'].map(k => [k, list(raw[k]).filter(x => x && typeof x === 'object').slice(0, 16)]))
  }
}

// -------------------------------------------------------------- live log

/** One freeform note the Storyteller typed during play — pure local data, never sent for AI regeneration by itself. */
export const normalizeLiveEntry = text => ({ at: Date.now(), text: str(text, 2000) })

// ---------------------------------------------------------------- checks

/**
 * Beats with nothing but a title/location — never deliberate, since a real beat always has at
 * least a setup. The far more likely explanation is that the AI's reply was cut off mid-stream (a
 * dropped connection or a reply-length limit the service didn't report) right as it reached this
 * beat, and the JSON-repair safety net closed up whatever arrived into valid-but-incomplete JSON
 * instead of failing loudly. Exported so the Session tab can offer a "Continue" action precisely
 * when this fires, not just warn about it.
 */
export const incompleteBeats = session => session.beats.filter(b => !b.setup && !b.readAloud && !b.branches.length && !b.ifIgnored)

/** Calibration warnings, pure; the script is never changed. Doubles as the "final quality check" the outline format calls for — expressed as code, not as something the AI has to self-report. */
export function checkSession (session) {
  const w = []
  const emptyBeats = incompleteBeats(session)
  if (emptyBeats.length) {
    const rest = emptyBeats.length - 1
    w.push(`"${emptyBeats[0].title}"${rest ? ` and ${rest} other beat${rest > 1 ? 's' : ''}` : ''} ha${emptyBeats.length > 1 ? 've' : 's'} almost no content (just a title/location) — this usually means the AI's reply was cut off partway through, not that it forgot. Try again, or raise "Longest reply" in the Connection tab.`)
  }
  if (!session.opening) w.push('No opening (cold-open read-aloud) was written.')
  if (!session.beats.length) w.push('No beats were written — there is nothing to run.')
  for (const b of session.beats) {
    if (!b.branches.length) w.push(`"${b.title}" has no branches — nothing anticipates what the players might do.`)
    else if (b.branches.length < 3) w.push(`"${b.title}" only has ${b.branches.length} branch${b.branches.length === 1 ? '' : 'es'} — thin coverage of what the players might actually do.`)
    if (!b.ifIgnored) w.push(`"${b.title}" has no fallback for if the party skips or avoids it.`)
  }
  if (session.beats.length) {
    const withSecrets = session.beats.filter(b => b.secrets).length
    if (withSecrets < session.beats.length / 2) w.push(`Only ${withSecrets} of ${session.beats.length} beats carry a secret — this may be reading as surface-level.`)
    const withLocation = session.beats.filter(b => b.location).length
    if (withLocation < session.beats.length / 2) w.push(`Only ${withLocation} of ${session.beats.length} beats have a concrete location — this may be reading as placeless.`)
  }
  if (!session.contingencies.length) w.push('No broader contingencies were written for a bigger derailment.')
  if (!session.dashboard) w.push('No live-session dashboard — nothing to glance at before the table sits down.')
  if (!session.groundTruth.length) w.push('No ground truth written — what\'s really happening behind the scenes is undefined.')
  if (!session.hooks.length) w.push('No hooks were registered — nothing seeds what comes after this session.')
  if (session.endings.length < 2) w.push(`Only ${session.endings.length} ending variant${session.endings.length === 1 ? '' : 's'} — aim for at least 2-3 (a success, a setback, a quiet beat).`)
  return w
}

// -------------------------------------------------------- prompt digests

/** A compact plain-text digest of the script, for the live "what happens next?" and recap prompts — not the HTML journal render. */
export function summarizeSession (session) {
  const lines = [`${session.title}${session.premise ? ` — ${session.premise}` : ''}`]
  if (session.opening) lines.push(`Opening: ${session.opening}`)
  if (session.dashboard?.centralTension) lines.push(`Central tension: ${session.dashboard.centralTension}`)
  session.beats.forEach((b, i) => {
    lines.push(`Beat ${i + 1} (${b.id})${b.live ? ' (added live)' : ''}: ${b.title}${b.location ? ` — ${b.location.name}` : ''}. ${b.setup}`)
    if (b.branches.length) lines.push(`  Branches: ${b.branches.map(br => `${br.label} -> ${br.outcome}${br.roll ? ` [Roll: ${br.roll}]` : ''}`).join(' | ')}`)
    if (b.ifIgnored) lines.push(`  If skipped: ${b.ifIgnored}`)
  })
  if (session.contingencies.length) lines.push(`Contingencies: ${session.contingencies.map(c => `${c.trigger ? `${c.trigger}: ` : ''}${c.response}`).join(' | ')}`)
  if (session.hooks.length) lines.push(`Hooks: ${session.hooks.map(h => h.hook).join(' | ')}`)
  if (session.clocks.length) lines.push(`Clocks: ${session.clocks.map(c => `${c.name} (${c.progress}/${c.segments})`).join(' | ')}`)
  return lines.join('\n')
}

/** The live log as plain text, for prompts (not the HTML journal render). */
export const summarizeLiveLog = entries => entries.map(e => `- ${e.text}`).join('\n')

// ------------------------------------------------------------ rendering

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).map(t => t.trim()).filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('')

/** One beat as HTML — read-aloud text set off in a blockquote so it's unmistakable at the table. */
function beatHtml (b, i) {
  const parts = [`<h3>${i + 1}. [${esc(b.id)}] ${esc(b.title)}${b.live ? ' <em>(added live)</em>' : ''}</h3>`]
  if (b.location || b.mood) parts.push(`<p class="vtm-forge-quiet">${b.location ? `<strong>${esc(b.location.name)}</strong>${b.location.description ? ` — ${esc(b.location.description)}` : ''}` : ''}${b.location && b.mood ? ' · ' : ''}${b.mood ? `Mood: ${esc(b.mood)}` : ''}</p>`)
  if (b.entryTrigger) parts.push(`<p><strong>Enter when:</strong> ${esc(b.entryTrigger)}</p>`)
  if (b.question) parts.push(`<p><strong>This scene asks:</strong> ${esc(b.question)}</p>`)
  if (b.setup) parts.push(`<p><strong>Setup:</strong></p>${paragraphs(b.setup)}`)
  if (b.readAloud) parts.push(`<blockquote>${paragraphs(b.readAloud)}</blockquote>`)
  if (b.participants.length) parts.push(`<p><strong>Present:</strong></p><ul>${b.participants.map(p => `<li><strong>${esc(p.name)}</strong>${p.agenda ? `: ${esc(p.agenda)}` : ''}</li>`).join('')}</ul>`)
  if (b.branches.length) parts.push(`<p><strong>Branches:</strong></p><ul>${b.branches.map(br => `<li><strong>${esc(br.label)}:</strong> ${esc(br.outcome)}${br.roll ? ` <em>(Roll: ${esc(br.roll)})</em>` : ''}</li>`).join('')}</ul>`)
  if (b.ifIgnored) parts.push(`<p><strong>If skipped:</strong> ${esc(b.ifIgnored)}</p>`)
  if (b.clues.length) parts.push(`<p><strong>Clues:</strong></p><ul>${b.clues.map(c => `<li>${esc(c.evidence)}${c.access ? ` <em>(${esc(c.access)})</em>` : ''}${c.supports ? ` — supports: ${esc(c.supports)}` : ''}</li>`).join('')}</ul>`)
  if (b.escalation.length) parts.push(`<p><strong>Escalation if ignored/mishandled:</strong></p><ul>${b.escalation.map(e => `<li>${e.trigger ? `<strong>${esc(e.trigger)}:</strong> ` : ''}${esc(e.consequence)}</li>`).join('')}</ul>`)
  if (b.exit) parts.push(`<p><strong>Exit:</strong> ${b.exit.onSuccess ? `Success — ${esc(b.exit.onSuccess)}` : ''}${b.exit.onSuccess && b.exit.onFailure ? ' · ' : ''}${b.exit.onFailure ? `Failure — ${esc(b.exit.onFailure)}` : ''}</p>`)
  if (b.encounterNote) parts.push(`<p><strong>Module note:</strong> ${esc(b.encounterNote)}</p>`)
  if (b.secrets) parts.push(`<p><strong>Secrets:</strong></p>${paragraphs(b.secrets)}`)
  return parts.join('')
}

function npcNoteHtml (n) {
  const parts = [`<p><strong>${esc(n.name)}</strong>${n.role ? ` — ${esc(n.role)}` : ''}</p>`]
  const line = (label, value) => { if (value) parts.push(`<p class="vtm-forge-quiet">${label}: ${esc(value)}</p>`) }
  line('Portrayal', n.portrayal)
  line('Appearance', n.appearance)
  line('Voice', n.voice)
  line('Wants', n.want)
  line('Needs', n.need)
  line('Fears', n.fear)
  line('Leverage', n.leverage)
  if (n.lines.length) parts.push(`<p class="vtm-forge-quiet">Lines: ${n.lines.map(l => `“${esc(l)}”`).join(' / ')}</p>`)
  return parts.join('')
}

function dashboardHtml (d) {
  if (!d) return ''
  const parts = ['<h3>Live-Session Dashboard</h3>']
  const row = (label, value) => { if (value) parts.push(`<p><strong>${label}:</strong> ${esc(value)}</p>`) }
  row('Start', d.start)
  row('Central tension', d.centralTension)
  row('Opportunity', d.opportunity)
  row('Stakes', d.stakes)
  row('First question', d.firstQuestion)
  if (d.essentialFacts.length) parts.push(`<p><strong>Essential facts:</strong></p><ul>${d.essentialFacts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>`)
  row('Time budget', d.timeBudget)
  row('Safe cuts', d.safeCuts)
  if (d.stoppingPoints.length) parts.push(`<p><strong>Fair stopping points:</strong> ${d.stoppingPoints.map(esc).join(' · ')}</p>`)
  return parts.join('')
}

/** The whole script as HTML, for the journal's Script page. */
export function sessionToHtml (session) {
  const parts = [`<h2>${esc(session.title)}</h2>`]
  if (session.premise) parts.push(`<p><em>${esc(session.premise)}</em></p>`)
  parts.push(dashboardHtml(session.dashboard))
  if (session.groundTruth.length) {
    parts.push('<h3>What\'s Actually Happening (ST only)</h3>')
    parts.push(...session.groundTruth.map(g => `<p>${g.actor ? `<strong>${esc(g.actor)}:</strong> ` : ''}${esc(g.goal)}${g.action ? ` — currently: ${esc(g.action)}` : ''}${g.vulnerability ? ` <em>(vulnerable: ${esc(g.vulnerability)})</em>` : ''}</p>`))
  }
  if (session.opening) parts.push('<h3>Opening (read aloud)</h3>', `<blockquote>${paragraphs(session.opening)}</blockquote>`)
  parts.push(...session.beats.map(beatHtml))
  if (session.contingencies.length) {
    parts.push('<h3>Contingencies</h3><ul>')
    parts.push(...session.contingencies.map(c => `<li>${c.trigger ? `<strong>${esc(c.trigger)}:</strong> ` : ''}${esc(c.response)}</li>`))
    parts.push('</ul>')
  }
  if (session.hooks.length) parts.push('<h3>Hooks</h3><ul>', ...session.hooks.map(h => `<li>${esc(h.hook)}${h.firstStep ? ` — first step: ${esc(h.firstStep)}` : ''} <em>(${esc(h.status)})</em></li>`), '</ul>')
  if (session.clocks.length) parts.push('<h3>Pressure Clocks</h3><ul>', ...session.clocks.map(c => `<li><strong>${esc(c.name)}</strong> (${c.progress}/${c.segments})${c.advanceOn ? ` — advances on: ${esc(c.advanceOn)}` : ''}${c.completion ? ` — on completion: ${esc(c.completion)}` : ''}</li>`), '</ul>')
  if (session.npcNotes.length) parts.push('<h3>SPC Reference</h3>', ...session.npcNotes.map(npcNoteHtml))
  if (session.endings.length) parts.push('<h3>Possible Endings</h3>', ...session.endings.map(e => `<p><strong>${e.type[0].toUpperCase()}${e.type.slice(1)}${e.trigger ? ` (${esc(e.trigger)})` : ''}:</strong> ${esc(e.readAloud)}${e.carriesForward ? ` <em>Carries forward: ${esc(e.carriesForward)}</em>` : ''}</p>`))
  if (session.assets.length) parts.push('<h3>Assets</h3><ul>', ...session.assets.map(a => `<li>${esc(a.name)}${a.purpose ? ` — ${esc(a.purpose)}` : ''}</li>`), '</ul>')
  return parts.join('')
}

/** The live log as HTML, newest last, with a wall-clock time for each entry. */
export function liveLogToHtml (entries) {
  if (!entries.length) return '<p><em>Nothing logged yet.</em></p>'
  return `<ul>${entries.map(e => `<li><strong>${new Date(e.at).toLocaleTimeString()}:</strong> ${esc(e.text)}</li>`).join('')}</ul>`
}

/** The recap as HTML, for the journal once the session is wrapped up. */
export function recapToHtml (recap) {
  const parts = [`<h2>${esc(recap.title)}</h2>`, paragraphs(recap.recap)]
  if (recap.keyEvents.length) parts.push('<h3>Key Events</h3><ul>', ...recap.keyEvents.map(e => `<li>${esc(e)}</li>`), '</ul>')
  if (recap.openThreads.length) parts.push('<h3>Open Threads</h3><ul>', ...recap.openThreads.map(e => `<li>${esc(e)}</li>`), '</ul>')
  return parts.join('')
}

/** The whole recap as plain text, for the Chronicle History. */
export function recapToText (recap) {
  const parts = [recap.recap]
  const list = (label, items) => { if (items?.length) parts.push(`${label}:\n${items.map(i => `- ${i}`).join('\n')}`) }
  list('Key events', recap.keyEvents)
  list('Open threads', recap.openThreads)
  list('Canon connections', recap.canonConnections)
  list('New lore', recap.newLore)
  return parts.filter(Boolean).join('\n\n')
}

// ------------------------------------------------------------ lorebook card

/** A compact "lorebook" card of the recap for the Chronicle Memory — key events and open threads, not the full prose. */
export function condenseRecap (recap, { maxChars = 1800 } = {}) {
  const lines = [`### ${recap.title}`]
  if (recap.keyEvents.length) lines.push(`Key events: ${recap.keyEvents.join('; ')}`)
  if (recap.openThreads.length) lines.push(`Open threads: ${recap.openThreads.join('; ')}`)
  if (recap.canonConnections.length) lines.push(`Canon ties: ${recap.canonConnections.join(', ')}`)
  if (recap.newLore.length) lines.push(`New lore: ${recap.newLore.join(', ')}`)
  return clip(lines.join('\n'), maxChars)
}
