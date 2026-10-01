/**
 * VtM Chronicle Suite — Forge: session scripts
 *
 * Pure logic, no Foundry calls. A "Session Script" is a co-Storyteller's prep
 * document: an opening to read aloud, a sequence of Beats (what's really
 * going on, what to read aloud, who's present and what they want, branches
 * anticipating what the players might do and what happens for each, and a
 * fallback if the beat gets skipped entirely), and a few broader
 * Contingencies for bigger derailments. Nothing here is safe to read to
 * players as-is — even the "read aloud" text is meant to be performed live by
 * the Storyteller, not shown to them — so the whole document is GM-only.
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

/** One beat: a scene the Storyteller has prepped, with branches anticipating what the players do. */
function normalizeBeat (raw) {
  if (!raw || typeof raw !== 'object') return null
  const title = str(raw.title ?? raw.name, 160)
  if (!title) return null
  return {
    title,
    location: normalizeLocation(raw.location),
    mood: str(raw.mood ?? raw.ambiance, 60),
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
    live: !!raw.live // set only by appendContinuation, marking a beat added mid-session rather than prepped
  }
}

const normalizeContingency = raw => (typeof raw === 'string'
  ? { trigger: '', response: str(raw, 800) }
  : { trigger: str(raw?.trigger ?? raw?.if, 200), response: str(raw?.response ?? raw?.then, 1200) })

const normalizeNpcNote = raw => (typeof raw === 'string'
  ? { name: str(raw, 100), voice: '' }
  : { name: str(raw?.name, 100), voice: str(raw?.voice ?? raw?.note, 300) })

/** Clean up whatever the AI returned for a full session script. */
export function normalizeSession (raw) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return a session script.")
  return {
    title: str(raw.title, 160) || 'Untitled Session',
    premise: str(raw.premise ?? raw.summary, 1200),
    opening: str(raw.opening ?? raw.coldOpen, 2000),
    beats: list(raw.beats).slice(0, 12).map(normalizeBeat).filter(Boolean),
    contingencies: list(raw.contingencies).slice(0, 6).map(normalizeContingency).filter(c => c.response),
    npcNotes: list(raw.npcNotes ?? raw.npcs).slice(0, 12).map(normalizeNpcNote).filter(n => n.name)
  }
}

/** The AI's reply to "what happens next?": one or more new Beats to append, plus an optional short note. */
export function normalizeContinuation (raw) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return a continuation.")
  const beats = list(raw.beats).slice(0, 4).map(normalizeBeat).filter(Boolean)
  if (!beats.length) {
    // tolerate a reply shaped like a single beat, not {beats:[...]}
    const single = normalizeBeat(raw)
    if (single) beats.push(single)
  }
  for (const b of beats) b.live = true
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
    newLore: strings(raw.newLore, 400).slice(0, 12)
  }
}

// -------------------------------------------------------------- live log

/** One freeform note the Storyteller typed during play — pure local data, never sent for AI regeneration by itself. */
export const normalizeLiveEntry = text => ({ at: Date.now(), text: str(text, 2000) })

// ---------------------------------------------------------------- checks

/** Calibration warnings, pure; the script is never changed. */
export function checkSession (session) {
  const w = []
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
  return w
}

// -------------------------------------------------------- prompt digests

/** A compact plain-text digest of the script, for the live "what happens next?" and recap prompts — not the HTML journal render. */
export function summarizeSession (session) {
  const lines = [`${session.title}${session.premise ? ` — ${session.premise}` : ''}`]
  if (session.opening) lines.push(`Opening: ${session.opening}`)
  session.beats.forEach((b, i) => {
    lines.push(`Beat ${i + 1}${b.live ? ' (added live)' : ''}: ${b.title}${b.location ? ` — ${b.location.name}` : ''}. ${b.setup}`)
    if (b.branches.length) lines.push(`  Branches: ${b.branches.map(br => `${br.label} -> ${br.outcome}${br.roll ? ` [Roll: ${br.roll}]` : ''}`).join(' | ')}`)
    if (b.ifIgnored) lines.push(`  If skipped: ${b.ifIgnored}`)
  })
  if (session.contingencies.length) lines.push(`Contingencies: ${session.contingencies.map(c => `${c.trigger ? `${c.trigger}: ` : ''}${c.response}`).join(' | ')}`)
  return lines.join('\n')
}

/** The live log as plain text, for prompts (not the HTML journal render). */
export const summarizeLiveLog = entries => entries.map(e => `- ${e.text}`).join('\n')

// ------------------------------------------------------------ rendering

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).map(t => t.trim()).filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('')

/** One beat as HTML — read-aloud text set off in a blockquote so it's unmistakable at the table. */
function beatHtml (b, i) {
  const parts = [`<h3>${i + 1}. ${esc(b.title)}${b.live ? ' <em>(added live)</em>' : ''}</h3>`]
  if (b.location || b.mood) parts.push(`<p class="vtm-forge-quiet">${b.location ? `<strong>${esc(b.location.name)}</strong>${b.location.description ? ` — ${esc(b.location.description)}` : ''}` : ''}${b.location && b.mood ? ' · ' : ''}${b.mood ? `Mood: ${esc(b.mood)}` : ''}</p>`)
  if (b.setup) parts.push(`<p><strong>Setup:</strong></p>${paragraphs(b.setup)}`)
  if (b.readAloud) parts.push(`<blockquote>${paragraphs(b.readAloud)}</blockquote>`)
  if (b.participants.length) parts.push(`<p><strong>Present:</strong></p><ul>${b.participants.map(p => `<li><strong>${esc(p.name)}</strong>${p.agenda ? `: ${esc(p.agenda)}` : ''}</li>`).join('')}</ul>`)
  if (b.branches.length) parts.push(`<p><strong>Branches:</strong></p><ul>${b.branches.map(br => `<li><strong>${esc(br.label)}:</strong> ${esc(br.outcome)}${br.roll ? ` <em>(Roll: ${esc(br.roll)})</em>` : ''}</li>`).join('')}</ul>`)
  if (b.ifIgnored) parts.push(`<p><strong>If skipped:</strong> ${esc(b.ifIgnored)}</p>`)
  if (b.secrets) parts.push(`<p><strong>Secrets:</strong></p>${paragraphs(b.secrets)}`)
  return parts.join('')
}

/** The whole script as HTML, for the journal's Script page. */
export function sessionToHtml (session) {
  const parts = [`<h2>${esc(session.title)}</h2>`]
  if (session.premise) parts.push(`<p><em>${esc(session.premise)}</em></p>`)
  if (session.opening) parts.push('<h3>Opening (read aloud)</h3>', `<blockquote>${paragraphs(session.opening)}</blockquote>`)
  parts.push(...session.beats.map(beatHtml))
  if (session.contingencies.length) {
    parts.push('<h3>Contingencies</h3><ul>')
    parts.push(...session.contingencies.map(c => `<li>${c.trigger ? `<strong>${esc(c.trigger)}:</strong> ` : ''}${esc(c.response)}</li>`))
    parts.push('</ul>')
  }
  if (session.npcNotes.length) parts.push('<h3>NPC Voice Notes</h3><ul>', ...session.npcNotes.map(n => `<li><strong>${esc(n.name)}</strong>${n.voice ? `: ${esc(n.voice)}` : ''}</li>`), '</ul>')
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
