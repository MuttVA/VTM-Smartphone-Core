/**
 * VtM Chronicle Suite — Forge: the Session tab
 *
 * A co-Storyteller's session script, in three stages:
 *  1. Prep — describe the session, generate a full branching script (an
 *     opening to read aloud, Beats with branches anticipating what the
 *     players do, contingencies for bigger derailments), preview/revise it
 *     in plain words, then "Start this session" turns it into a GM-only
 *     journal and moves into live mode.
 *  2. Live — during play: log short notes as things actually happen (pure
 *     local writes, instant), and ask "What happens next?" at any point for
 *     a fast, single AI call that reads the plan and everything logged so
 *     far and hands back the next beat.
 *  3. Wrap up — turn the live log into a recap, and optionally save a
 *     compact summary of it to the Chronicle Memory.
 *
 * The journal itself is the source of truth for an active session (its
 * flags hold the script/live log/recap); this tab only points at one by id
 * and re-reads it on every draw, so there is nothing here to fall out of sync.
 */

import { MODULE_ID, chat, extractJson, getConnection, isConfigured } from './ai.js'
import { coteriesList, coterieBlock } from './memory.js'
import { buildRevision } from './prompts.js'
import { requestContext } from './context.js'
import { sessionSystemPrompt, buildSessionRequest, buildContinueCutOffRequest, continuationSystemPrompt, buildContinuationRequest, buildContinueLiveRequest, recapSystemPrompt, buildRecapRequest } from './prompts-session.js'
import { normalizeSession, checkSession, incompleteBeats, mergeSessionContinuation, mergeBeats, normalizeContinuation, normalizeRecap, sessionToHtml, liveLogToHtml, recapToHtml, summarizeSession, summarizeLiveLog, condenseRecap } from './spec-session.js'
import { createSessionJournal, appendLiveEntry, appendContinuation, saveRecap, saveRecapToMemory, markRecapSavedToMemory } from './build-session.js'
import { withAttachments } from './attachments.js'
import { attachRow, bindAttach } from './attach-ui.js'
import { getThreads, getOrgs, getBoons, applyProposals } from './register-world.js'
import { castOfWorld } from './cast-world.js'
import { recapStandingBlock, recapProposals } from './threads.js'
import { tableSnapshot } from './table-world.js'
import { tableText } from './table.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

const PLACEHOLDER = 'e.g. The coterie confronts Sylas about the Blood Bond, in Blood Bound during a private event Calla is hosting — I want it to be able to go either into a fight or a negotiation depending on how they play it.'

/** The GM's own configured Ambiance moods, if that module is installed and active — so the session prompt can ask for a mood that's actually usable with one click, instead of a generic guess. Never throws: Ambiance being absent, inactive, or mid-reload are all just "no options". */
export function ambianceMoodOptions () {
  try {
    return game.modules.get('vtm-chronicle-ambiance')?.api?.getPresets()?.map(p => p.name).filter(Boolean) ?? []
  } catch {
    return []
  }
}

export function newSessionState () {
  return {
    request: '', coterieId: '', attachments: [],
    busy: '', error: '', history: [], prepared: null, prompt: '', place: '', streamingPreview: null,
    journalId: '', liveText: '', liveAsk: '', liveBusy: '', liveError: '', liveResult: null, liveTruncated: false, liveHistory: [], liveStreamingPreview: null,
    recapBusy: '', recapError: '', recapPreview: null
  }
}

const resetPrep = ss => {
  ss.prepared = null
  ss.history = []
  ss.error = ''
  ss.streamingPreview = null
}

/**
 * Fill in the Prep form (e.g. from a Hooks tab item) and generate as soon as
 * the tab is shown. Also leaves any currently-active live session (same reset
 * "switch-session" does) — non-destructively, Resume still finds it — so the
 * new request is what actually shows once the tab is drawn.
 */
export function startSession (ss, { request, coterieId }) {
  resetPrep(ss)
  ss.journalId = ''
  ss.liveResult = null
  ss.liveTruncated = false
  ss.liveHistory = []
  ss.liveText = ''
  ss.liveAsk = ''
  ss.liveStreamingPreview = null
  ss.recapPreview = null
  Object.assign(ss, { request, coterieId: coterieId ?? '', attachments: [], autostart: true })
}

const isSessionJournal = j => !!j.getFlag(MODULE_ID, 'generated') && j.getFlag(MODULE_ID, 'kind') === 'session'

/** The most recently WRAPPED session (has a saved recap), by creation order — the same ranking drawResumeList already uses. Null if none has been wrapped up yet. */
function mostRecentWrappedJournal () {
  const wrapped = game.journal.filter(j => isSessionJournal(j) && j.getFlag(MODULE_ID, 'recap'))
    .sort((a, b) => (b.getFlag(MODULE_ID, 'at') ?? 0) - (a.getFlag(MODULE_ID, 'at') ?? 0))
  return wrapped[0] ?? null
}

/**
 * Best-effort: turns a still-streaming, syntactically-incomplete JSON reply
 * into the smallest valid JSON parseable from what's arrived so far, by
 * tracking open strings/objects/arrays and closing whatever's still open.
 * Most ticks land mid-token (a dangling key with no value yet, a half-written
 * number) and this still won't produce parseable JSON — that's fine, the
 * caller just skips that tick and tries again on the next chunk.
 */
export function closePartialJson (text) {
  const start = text.indexOf('{')
  if (start < 0) return null
  const body = text.slice(start)
  let inString = false
  let escape = false
  const stack = []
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
    else if (c === '}' || c === ']') stack.pop()
  }
  let closer = body
  if (inString) closer += '"'
  for (let i = stack.length - 1; i >= 0; i--) closer += stack[i] === '{' ? '}' : ']'
  return closer
}

const PREVIEW_THROTTLE_MS = 400

/**
 * A throttled onText handler for ask(): best-effort parses the streaming
 * reply and stores the live result under ss[key], redrawing at most every
 * PREVIEW_THROTTLE_MS so a fast stream doesn't hammer the DOM with full
 * redraws. The time gate is checked before any parsing work, not just before
 * the redraw, so most ticks (which land well inside the throttle window) cost
 * nothing beyond the check itself.
 */
function streamPreview (app, ss, key, normalizeFn) {
  let lastDraw = 0
  return text => {
    const now = Date.now()
    if (now - lastDraw < PREVIEW_THROTTLE_MS) return
    const closed = closePartialJson(text)
    if (!closed) return
    let parsed
    try { parsed = normalizeFn(JSON.parse(closed)) } catch { return }
    ss[key] = parsed
    lastDraw = now
    app.draw()
  }
}

// ------------------------------------------------------------------- drawing

function drawResumeList (ss) {
  const sessions = game.journal.filter(isSessionJournal).sort((a, b) => (b.getFlag(MODULE_ID, 'at') ?? 0) - (a.getFlag(MODULE_ID, 'at') ?? 0))
  if (!sessions.length) return ''
  return `<section class="vtm-forge-card"><h4><i class="fa-solid fa-clock-rotate-left"></i> Resume a session</h4>
    <ul class="vtm-forge-items">${sessions.map(j => {
      const recap = j.getFlag(MODULE_ID, 'recap')
      return `<li>${esc(j.name)}${recap ? ' <span class="vtm-forge-quiet">(wrapped up)</span>' : ''} <button type="button" data-act="resume-session" data-id="${j.id}"><i class="fa-solid fa-play"></i> Resume</button></li>`
    }).join('')}</ul>
  </section>`
}

function drawPrepForm (ss) {
  const busy = ss.busy ? 'disabled' : ''
  const where = coteriesList()
  const lastSession = mostRecentWrappedJournal()
  return `<section class="vtm-forge-card">
    <p class="vtm-forge-hint">A co-Storyteller's script for one session: an opening to read aloud, beats with branches anticipating what the players do, and fallbacks so the plot never stalls. Entirely GM-only — even the read-aloud text is for you to perform, not to show.</p>
    ${lastSession ? `<p class="vtm-forge-hint"><i class="fa-solid fa-link"></i> Continuing from "${esc(lastSession.name)}" — its recap is included automatically, so this stays consistent with what actually happened.</p>` : ''}
    <label class="vtm-forge-label">Describe the session</label>
    <textarea name="request" rows="4" placeholder="${esc(PLACEHOLDER)}" ${busy}>${esc(ss.request)}</textarea>
    ${where.length ? `<div class="vtm-forge-row"><label class="vtm-forge-inline">Where <select name="coterieId" ${busy}><option value="">Anywhere</option>${where.map(c => `<option value="${esc(c.id)}" ${c.id === ss.coterieId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label></div>` : ''}
    ${attachRow(ss, !!ss.busy)}
    <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="generate" ${ss.busy || !isConfigured() ? 'disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i> ${ss.prepared ? 'Start over' : 'Generate'}</button></div>
    ${ss.busy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(ss.busy)}</p>` : ''}
    ${ss.error ? `<p class="vtm-forge-error">${esc(ss.error)}</p>` : ''}
  </section>`
}

function beatPreview (b, i) {
  return `<div class="vtm-forge-feature">
    <strong>${i + 1}. [${esc(b.id)}] ${esc(b.title)}</strong>
    ${b.location || b.mood ? `<p class="vtm-forge-quiet">${b.location ? `<i class="fa-solid fa-location-dot"></i> <strong>${esc(b.location.name)}</strong>${b.location.description ? ` — ${esc(b.location.description)}` : ''}` : ''}${b.location && b.mood ? ' · ' : ''}${b.mood ? `<i class="fa-solid fa-music"></i> ${esc(b.mood)}` : ''}</p>` : ''}
    ${b.entryTrigger ? `<p class="vtm-forge-quiet"><strong>Enter when:</strong> ${esc(b.entryTrigger)}</p>` : ''}
    ${b.question ? `<p class="vtm-forge-quiet"><strong>Asks:</strong> ${esc(b.question)}</p>` : ''}
    ${b.setup ? `<div class="vtm-forge-desc">${esc(b.setup)}</div>` : ''}
    ${b.readAloud ? `<blockquote>${esc(b.readAloud)}</blockquote>` : ''}
    ${b.participants.length ? `<p class="vtm-forge-extras">${b.participants.map(p => `<span><strong>${esc(p.name)}</strong>${p.agenda ? `: ${esc(p.agenda)}` : ''}</span>`).join(' · ')}</p>` : ''}
    ${b.branches.length ? `<ul class="vtm-forge-items">${b.branches.map(br => `<li><strong>${esc(br.label)}:</strong> ${esc(br.outcome)}${br.roll ? ` <span class="vtm-forge-quiet">(Roll: ${esc(br.roll)})</span>` : ''}</li>`).join('')}</ul>` : ''}
    ${b.ifIgnored ? `<p class="vtm-forge-quiet"><strong>If skipped:</strong> ${esc(b.ifIgnored)}</p>` : ''}
    ${b.clues.length ? `<p class="vtm-forge-quiet"><strong>Clues:</strong> ${b.clues.map(c => esc(c.evidence)).join(' · ')}</p>` : ''}
    ${b.escalation.length ? `<p class="vtm-forge-quiet"><strong>Escalation:</strong> ${b.escalation.map(e => `${e.trigger ? `${esc(e.trigger)} → ` : ''}${esc(e.consequence)}`).join(' · ')}</p>` : ''}
    ${b.exit ? `<p class="vtm-forge-quiet"><strong>Exit:</strong> ${b.exit.onSuccess ? `Success — ${esc(b.exit.onSuccess)}` : ''}${b.exit.onSuccess && b.exit.onFailure ? ' · ' : ''}${b.exit.onFailure ? `Failure — ${esc(b.exit.onFailure)}` : ''}</p>` : ''}
    ${b.encounterNote ? `<p class="vtm-forge-quiet"><strong>Module:</strong> ${esc(b.encounterNote)}</p>` : ''}
    ${b.secrets ? `<p class="vtm-forge-quiet"><strong>Secrets:</strong> ${esc(b.secrets)}</p>` : ''}
  </div>`
}

function dashboardPreview (d) {
  if (!d) return ''
  const row = (label, value) => (value ? `<p><strong>${label}:</strong> ${esc(value)}</p>` : '')
  return `<div class="vtm-forge-cardlet"><h4><i class="fa-solid fa-gauge"></i> Live-Session Dashboard</h4>
    ${row('Start', d.start)}${row('Central tension', d.centralTension)}${row('Opportunity', d.opportunity)}${row('Stakes', d.stakes)}${row('First question', d.firstQuestion)}
    ${d.essentialFacts.length ? `<p><strong>Essential facts:</strong></p><ul class="vtm-forge-items">${d.essentialFacts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    ${row('Time budget', d.timeBudget)}${row('Safe cuts', d.safeCuts)}
    ${d.stoppingPoints.length ? `<p class="vtm-forge-quiet"><strong>Fair stopping points:</strong> ${d.stoppingPoints.map(esc).join(' · ')}</p>` : ''}
  </div>`
}

function npcDossierPreview (n) {
  const line = (label, value) => (value ? `<span><strong>${label}:</strong> ${esc(value)}</span>` : '')
  return `<div class="vtm-forge-feature">
    <strong>${esc(n.name)}${n.role ? ` — ${esc(n.role)}` : ''}</strong>
    ${n.portrayal ? `<div class="vtm-forge-desc">${esc(n.portrayal)}</div>` : ''}
    <p class="vtm-forge-extras">${[line('Appearance', n.appearance), line('Voice', n.voice), line('Wants', n.want), line('Needs', n.need), line('Fears', n.fear)].filter(Boolean).join(' · ')}</p>
    ${n.leverage ? `<p class="vtm-forge-quiet"><strong>Leverage:</strong> ${esc(n.leverage)}</p>` : ''}
    ${n.lines.length ? `<p class="vtm-forge-quiet"><strong>Lines:</strong> ${n.lines.map(l => `“${esc(l)}”`).join(' / ')}</p>` : ''}
  </div>`
}

function drawScriptPreview (ss) {
  const s = ss.prepared
  const busy = ss.busy ? 'disabled' : ''
  const warnings = checkSession(s)
  return `<section class="vtm-forge-card vtm-forge-preview">
    <div class="vtm-forge-head"><div class="vtm-forge-headtext"><h3>${esc(s.title)}</h3>${s.premise ? `<small>${esc(s.premise)}</small>` : ''}</div></div>
    ${warnings.length ? `<ul class="vtm-forge-warnlist">${warnings.map(w => `<li><i class="fa-solid fa-triangle-exclamation"></i> ${esc(w)}</li>`).join('')}</ul>` : ''}
    ${incompleteBeats(s).length ? `<div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="continue-generation" ${busy}><i class="fa-solid fa-forward"></i> Continue from where it left off</button></div>` : ''}
    ${dashboardPreview(s.dashboard)}
    ${s.groundTruth.length ? `<h4>What's Actually Happening (ST only)</h4><ul class="vtm-forge-items">${s.groundTruth.map(g => `<li>${g.actor ? `<strong>${esc(g.actor)}:</strong> ` : ''}${esc(g.goal)}${g.action ? ` — currently: ${esc(g.action)}` : ''}${g.vulnerability ? ` <span class="vtm-forge-quiet">(vulnerable: ${esc(g.vulnerability)})</span>` : ''}</li>`).join('')}</ul>` : ''}
    ${s.opening ? `<h4>Opening (read aloud)</h4><blockquote>${esc(s.opening)}</blockquote>` : ''}
    ${s.beats.map(beatPreview).join('')}
    ${s.contingencies.length ? `<h4>Contingencies</h4><ul class="vtm-forge-items">${s.contingencies.map(c => `<li>${c.trigger ? `<strong>${esc(c.trigger)}:</strong> ` : ''}${esc(c.response)}</li>`).join('')}</ul>` : ''}
    ${s.hooks.length ? `<h4>Hooks</h4><ul class="vtm-forge-items">${s.hooks.map(h => `<li>${esc(h.hook)}${h.firstStep ? ` — first step: ${esc(h.firstStep)}` : ''} <span class="vtm-forge-quiet">(${esc(h.status)})</span></li>`).join('')}</ul>` : ''}
    ${s.clocks.length ? `<h4>Pressure Clocks</h4><ul class="vtm-forge-items">${s.clocks.map(c => `<li><strong>${esc(c.name)}</strong> (${c.progress}/${c.segments})${c.advanceOn ? ` — advances on: ${esc(c.advanceOn)}` : ''}</li>`).join('')}</ul>` : ''}
    ${s.npcNotes.length ? `<h4>SPC Reference</h4>${s.npcNotes.map(npcDossierPreview).join('')}` : ''}
    ${s.endings.length ? `<h4>Possible Endings</h4><ul class="vtm-forge-items">${s.endings.map(e => `<li><strong>${e.type[0].toUpperCase()}${e.type.slice(1)}${e.trigger ? ` (${esc(e.trigger)})` : ''}:</strong> ${esc(e.readAloud)}</li>`).join('')}</ul>` : ''}
    ${s.assets.length ? `<h4>Assets</h4><ul class="vtm-forge-items">${s.assets.map(a => `<li>${esc(a.name)}${a.purpose ? ` — ${esc(a.purpose)}` : ''}</li>`).join('')}</ul>` : ''}
    <div class="vtm-forge-refine"><label class="vtm-forge-label"><i class="fa-solid fa-wand-magic-sparkles"></i> Not quite right?</label>
      <p class="vtm-forge-hint">Describe the change in plain words — everything else stays the same.</p>
      <div class="vtm-forge-row"><input type="text" name="revise" placeholder="e.g. add a beat where they have to deal with the Sheriff first, make the fight branch bloodier" ${busy}><button type="button" data-act="revise" ${busy}><i class="fa-solid fa-pen-to-square"></i> Revise</button></div></div>
    <div class="vtm-forge-row vtm-forge-actions">
      <button type="button" class="vtm-forge-primary" data-act="start-session" ${busy}><i class="fa-solid fa-play"></i> Start this session</button>
      <button type="button" data-act="regenerate" ${busy}><i class="fa-solid fa-dice"></i> Try a different one</button>
      <button type="button" data-act="discard">Discard</button>
    </div>
  </section>`
}

/** A read-only rendering of the script while it's still streaming in — the same beat cards as the finished preview, minus the revise/start-session actions since nothing is final yet. */
function drawStreamingScript (s) {
  return `<section class="vtm-forge-card vtm-forge-preview vtm-forge-streaming">
    <div class="vtm-forge-head"><div class="vtm-forge-headtext"><h3>${esc(s.title)} <i class="fa-solid fa-spinner fa-spin vtm-forge-quiet"></i></h3>${s.premise ? `<small>${esc(s.premise)}</small>` : ''}</div></div>
    ${dashboardPreview(s.dashboard)}
    ${s.opening ? `<h4>Opening (read aloud)</h4><blockquote>${esc(s.opening)}</blockquote>` : ''}
    ${s.beats.map(beatPreview).join('')}
  </section>`
}

/** The live "what happens next?" continuation, read-only, while it's still streaming in. */
function drawStreamingContinuation (c) {
  return `<div class="vtm-forge-cardlet vtm-forge-streaming"><h4><i class="fa-solid fa-bolt"></i> Next <i class="fa-solid fa-spinner fa-spin vtm-forge-quiet"></i></h4>
    ${c.note ? `<p class="vtm-forge-quiet">${esc(c.note)}</p>` : ''}
    ${c.beats.map((b, i) => beatPreview(b, i)).join('')}
  </div>`
}

/** The recap, read-only, while it's still streaming in. */
function drawStreamingRecap (r) {
  return `<div class="vtm-forge-cardlet vtm-forge-book vtm-forge-streaming">${recapToHtml(r)}</div>`
}

/** The rows of what the recap proposes, still to be decided (those applied are left out). */
export function pendingProposals (journal, recap) {
  if (!recap?.proposed) return []
  const applied = new Set(journal.getFlag(MODULE_ID, 'proposalsApplied') ?? [])
  let castNames = []
  try { castNames = castOfWorld().map(e => e.name) } catch { castNames = [] }
  return recapProposals(recap.proposed, { threads: getThreads(), orgs: getOrgs(), boons: getBoons(), castNames }).filter(r => !applied.has(r.key))
}

const KIND_LABEL = { thread: 'fa-route', org: 'fa-landmark', boon: 'fa-scale-unbalanced', person: 'fa-user' }

function drawProposals (ss, journal, recap, busy) {
  const rows = pendingProposals(journal, recap)
  if (!rows.length) return ''
  ss.ticked ??= new Set()
  return `<div class="vtm-forge-proposals"><h4><i class="fa-solid fa-list-check"></i> What this session changed, proposed</h4>
    <p class="vtm-forge-quiet">Nothing is changed until you tick it and press Apply. Threads and boons go to the Register; a person's line goes at the end of their sheet's GM notes.</p>
    <ul>${rows.map(r => `<li><label class="vtm-forge-check"><input type="checkbox" data-proposal="${esc(r.key)}" ${ss.ticked.has(r.key) ? 'checked' : ''}> <i class="fa-solid ${KIND_LABEL[r.kind]}"></i> <strong>${esc(r.label)}</strong> <span class="vtm-forge-change">${esc(r.change)}</span></label>${r.why ? `<small>${esc(r.why)}</small>` : ''}</li>`).join('')}</ul>
    <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="apply-proposals" ${busy}><i class="fa-solid fa-check"></i> Apply the ticked changes</button><button type="button" data-act="dismiss-proposals" ${busy}>Dismiss the rest</button></div>
  </div>`
}

function drawLiveBoard (app, journal) {
  const ss = app.st.session
  const session = journal.getFlag(MODULE_ID, 'session')
  const liveLog = journal.getFlag(MODULE_ID, 'liveLog') ?? []
  const recap = journal.getFlag(MODULE_ID, 'recap')
  const busy = ss.liveBusy ? 'disabled' : ''

  const liveResult = ss.liveResult ? `<div class="vtm-forge-cardlet"><h4><i class="fa-solid fa-bolt"></i> Next</h4>
    ${ss.liveResult.note ? `<p class="vtm-forge-quiet">${esc(ss.liveResult.note)}</p>` : ''}
    ${ss.liveTruncated ? '<p class="vtm-forge-error"><i class="fa-solid fa-triangle-exclamation"></i> This looks like it was cut off partway through (a dropped connection or a length limit) — use Continue below to finish it rather than losing what\'s already good.</p>' : ''}
    ${ss.liveResult.beats.map((b, i) => beatPreview(b, session.beats.length + i)).join('')}
    <div class="vtm-forge-row">
      ${ss.liveTruncated ? `<button type="button" class="vtm-forge-primary" data-act="continue-live-beat" ${busy}><i class="fa-solid fa-forward"></i> Continue</button>` : ''}
      <button type="button" ${ss.liveTruncated ? '' : 'class="vtm-forge-primary"'} data-act="use-continuation" ${busy}><i class="fa-solid fa-check"></i> Use this</button>
      <button type="button" data-act="live-continue" ${busy}><i class="fa-solid fa-dice"></i> Try again</button><button type="button" data-act="discard-continuation">Discard</button>
    </div>
  </div>` : (ss.liveBusy && ss.liveStreamingPreview ? drawStreamingContinuation(ss.liveStreamingPreview) : '')

  const recapBlock = recap ? `<div class="vtm-forge-cardlet vtm-forge-book">${recapToHtml(recap)}
    <div class="vtm-forge-row"><button type="button" data-act="save-memory" ${busy || journal.getFlag(MODULE_ID, 'recapSavedToMemory') ? 'disabled' : ''} title="Add the whole recap to the Chronicle History as the latest session (then update the story so far in the Memory tab)"><i class="fa-solid fa-book"></i> ${journal.getFlag(MODULE_ID, 'recapSavedToMemory') ? 'Saved to the Chronicle History' : 'Save to the Chronicle History'}</button></div>
    ${drawProposals(ss, journal, recap, busy)}
  </div>` : (ss.recapBusy && ss.recapPreview ? drawStreamingRecap(ss.recapPreview) : '')

  return `<section class="vtm-forge-card">
    <div class="vtm-forge-row"><strong>${esc(journal.name)}</strong><span class="vtm-forge-quiet">${session.beats.length} beat${session.beats.length === 1 ? '' : 's'} planned</span>
      <button type="button" data-act="open-journal"><i class="fa-solid fa-file-lines"></i> Open journal</button>
      <button type="button" data-act="switch-session">Switch session</button></div>
    <details class="vtm-forge-bio"><summary>The script so far</summary><div class="vtm-forge-book">${sessionToHtml(session)}</div></details>
  </section>
  <section class="vtm-forge-card">
    <h4><i class="fa-solid fa-list-check"></i> Live log</h4>
    <div class="vtm-forge-book">${liveLogToHtml(liveLog)}</div>
    <div class="vtm-forge-row"><input type="text" name="liveText" value="${esc(ss.liveText)}" placeholder="What just happened? e.g. they talked their way past the guard" ${busy}><button type="button" data-act="log-it" ${busy}><i class="fa-solid fa-pen"></i> Log it</button></div>
  </section>
  <section class="vtm-forge-card">
    <label class="vtm-forge-label">Ask for guidance (optional — leave blank for "what's the natural next beat?")</label>
    <div class="vtm-forge-row"><input type="text" name="liveAsk" value="${esc(ss.liveAsk)}" placeholder="e.g. how does Sylas react if they accuse him in front of everyone?" ${busy}><button type="button" class="vtm-forge-primary" data-act="live-continue" ${busy}><i class="fa-solid fa-bolt"></i> What happens next?</button></div>
    ${ss.liveBusy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(ss.liveBusy)}</p>` : ''}
    ${ss.liveError ? `<p class="vtm-forge-error">${esc(ss.liveError)}</p>` : ''}
    ${liveResult}
  </section>
  <section class="vtm-forge-card">
    <h4><i class="fa-solid fa-flag-checkered"></i> Wrap up</h4>
    <div class="vtm-forge-row">
      <button type="button" data-act="wrap-up" ${busy || ss.recapBusy ? 'disabled' : ''}><i class="fa-solid fa-scroll"></i> ${recap ? 'Regenerate recap' : 'Wrap up session'}</button>
      <button type="button" data-act="discard-session" ${busy || ss.recapBusy ? 'disabled' : ''} title="Permanently deletes this session's script, live log and any recap"><i class="fa-solid fa-trash"></i> Discard session</button>
    </div>
    ${ss.recapBusy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(ss.recapBusy)}</p>` : ''}
    ${ss.recapError ? `<p class="vtm-forge-error">${esc(ss.recapError)}</p>` : ''}
    ${recapBlock}
  </section>`
}

export function drawSession (app) {
  const ss = app.st.session
  const configured = isConfigured()
  const journal = ss.journalId ? game.journal.get(ss.journalId) : null
  if (journal) return drawLiveBoard(app, journal)
  return `
    ${configured ? '' : '<p class="vtm-forge-warn"><i class="fa-solid fa-triangle-exclamation"></i> Set up the AI connection first. <button type="button" data-tab="connection">Open Connection</button></p>'}
    ${ss.prepared ? '' : drawResumeList(ss)}
    ${drawPrepForm(ss)}
    ${ss.busy && ss.streamingPreview ? drawStreamingScript(ss.streamingPreview) : (ss.prepared ? drawScriptPreview(ss) : '')}`
}

// ------------------------------------------------------------------ behaviour

async function run (app, busyKey, errorKey, label, work) {
  const ss = app.st.session
  ss[busyKey] = label
  ss[errorKey] = ''
  await app.draw()
  try {
    await work()
  } catch (err) {
    console.error(`${MODULE_ID} |`, err)
    ss[errorKey] = err.message
  }
  ss[busyKey] = ''
  await app.draw()
}

/**
 * A streamed reply with a live character count, and one automatic retry if
 * the connection drops. `onText`, when given, also gets the full accumulated
 * text on every chunk — used to drive the live structured preview.
 */
async function ask (app, ss, busyKey, messages, timeout, onText) {
  const base = ss[busyKey]
  const progress = text => {
    const n = text.length
    const line = app.root?.querySelector('.vtm-forge-status')
    if (line) line.lastChild.textContent = ` ${base}${n ? ` (${n.toLocaleString()} characters so far)` : ''}`
    onText?.(text)
  }
  for (let attempt = 0; ; attempt++) {
    try {
      return await chat(messages, { stream: true, timeout, onProgress: progress, area: 'forge.session' })
    } catch (err) {
      if (attempt > 0 || !/Couldn't reach|dropped partway/.test(err.message)) throw err
      ss[busyKey] = `${base} The connection dropped, so trying once more…`
      await app.draw()
    }
  }
}

const placeName = ss => coteriesList().find(c => c.id === ss.coterieId)?.name ?? ''
/** The most recent wrapped session's recap, condensed — folded in automatically so a new session (or a live "what happens next?"/wrap-up) stays consistent with what actually happened last time. */
const previousSessionBlock = () => {
  const j = mostRecentWrappedJournal()
  return j ? condenseRecap(j.getFlag(MODULE_ID, 'recap')) : ''
}
/** The world for a Session request; `about` is what this call is about (the request, or the live log and the question). */
const context = async (ss, about = ss.request) => (await requestContext({ about, place: coterieBlock(ss.coterieId), previousSession: previousSessionBlock(), pressures: true })).text

export function bindSession (app, root, on, val) {
  const ss = app.st.session
  const redraw = () => app.draw()
  const journal = () => (ss.journalId ? game.journal.get(ss.journalId) : null)

  bindAttach(ss, on, redraw)

  const keep = () => {
    for (const f of ['request', 'coterieId']) {
      const v = val(f)
      if (v !== undefined) ss[f] = v
    }
  }

  const generate = () => {
    keep()
    if (!ss.request.trim()) {
      ss.error = 'Describe the session first.'
      return redraw()
    }
    ss.streamingPreview = null
    return run(app, 'busy', 'error', 'Writing the session script…', async () => {
      const ctx = await context(ss)
      const messages = [{ role: 'system', content: sessionSystemPrompt(ambianceMoodOptions()) }, { role: 'user', content: withAttachments(buildSessionRequest({ request: ss.request, context: ctx }), ss.attachments) }]
      const reply = await ask(app, ss, 'busy', messages, 180000, streamPreview(app, ss, 'streamingPreview', normalizeSession))
      resetPrep(ss)
      ss.prepared = normalizeSession(extractJson(reply))
      ss.history = [...messages, { role: 'assistant', content: reply }]
      ss.prompt = ss.request
      ss.place = placeName(ss)
    })
  }
  on('[data-act="generate"]', generate)
  on('[data-act="regenerate"]', generate)

  on('[data-act="continue-generation"]', () => {
    const lastBeatId = incompleteBeats(ss.prepared)[0]?.id ?? ''
    return run(app, 'busy', 'error', 'Continuing the session script…', async () => {
      const messages = [...ss.history, { role: 'user', content: buildContinueCutOffRequest(lastBeatId) }]
      const reply = await ask(app, ss, 'busy', messages, 180000)
      const addition = normalizeSession(extractJson(reply))
      ss.prepared = mergeSessionContinuation(ss.prepared, addition)
      ss.history = [...messages, { role: 'assistant', content: reply }]
    })
  })

  on('[data-act="revise"]', () => {
    keep()
    const instruction = val('revise')?.trim()
    if (!instruction) {
      ss.error = 'Say what to change first.'
      return redraw()
    }
    ss.streamingPreview = null
    return run(app, 'busy', 'error', 'Revising…', async () => {
      const messages = [...ss.history, { role: 'user', content: buildRevision(instruction, 'the session script above') }]
      const reply = await ask(app, ss, 'busy', messages, 180000, streamPreview(app, ss, 'streamingPreview', normalizeSession))
      ss.prepared = normalizeSession(extractJson(reply))
      ss.history = [...messages, { role: 'assistant', content: reply }]
      ss.streamingPreview = null
    })
  })

  on('[data-act="discard"]', () => {
    resetPrep(ss)
    redraw()
  })

  on('[data-act="start-session"]', () => run(app, 'busy', 'error', 'Creating the session journal…', async () => {
    const j = await createSessionJournal(ss.prepared, { prompt: ss.prompt, model: getConnection().model, place: ss.place })
    ss.journalId = j.id
    resetPrep(ss)
    ss.request = ''
    ss.attachments = []
  }))

  on('[data-act="resume-session"]', (e, n) => {
    ss.journalId = n.dataset.id
    ss.liveResult = null
    ss.liveTruncated = false
    ss.liveHistory = []
    ss.liveStreamingPreview = null
    ss.recapPreview = null
    redraw()
  })
  on('[data-act="switch-session"]', () => {
    ss.journalId = ''
    ss.liveResult = null
    ss.liveTruncated = false
    ss.liveHistory = []
    ss.liveText = ''
    ss.liveAsk = ''
    ss.liveStreamingPreview = null
    ss.recapPreview = null
    redraw()
  })
  on('[data-act="discard-session"]', () => {
    const j = journal()
    if (!j) return
    if (!confirm(game.i18n.format(`${MODULE_ID}.ConfirmDeleteSession`, { name: j.name }))) return
    return run(app, 'liveBusy', 'liveError', 'Discarding…', async () => {
      await j.delete()
      ss.journalId = ''
      ss.liveResult = null
      ss.liveTruncated = false
      ss.liveHistory = []
      ss.liveText = ''
      ss.liveAsk = ''
      ss.liveStreamingPreview = null
      ss.recapPreview = null
    })
  })
  on('[data-act="open-journal"]', () => journal()?.sheet.render(true))

  on('[data-act="log-it"]', () => {
    const text = val('liveText')?.trim()
    if (!text) return
    ss.liveText = text // stays visible while logging, and survives if it fails
    return run(app, 'liveBusy', 'liveError', 'Logging…', async () => {
      await appendLiveEntry(journal(), text)
      ss.liveText = ''
    })
  })

  on('[data-act="live-continue"]', () => {
    const ask_ = val('liveAsk')?.trim() ?? ''
    ss.liveAsk = ask_
    ss.liveStreamingPreview = null
    ss.liveTruncated = false
    return run(app, 'liveBusy', 'liveError', 'Thinking it through…', async () => {
      const j = journal()
      const session = j.getFlag(MODULE_ID, 'session')
      const liveLog = j.getFlag(MODULE_ID, 'liveLog') ?? []
      const existingIds = session.beats.map(b => b.id)
      // 0.30.0: what is happening at the table now (the live log already goes in its own block)
      const table = tableText(tableSnapshot({ coterieId: ss.coterieId }), { session: false })
      const liveCtx = [await context(ss, [ask_, summarizeLiveLog(liveLog.slice(-8)), ss.request].filter(Boolean).join('\n')), table].filter(Boolean).join('\n\n')
      const messages = ss.liveHistory.length
        ? [...ss.liveHistory, { role: 'user', content: buildContinuationRequest({ scriptSummary: summarizeSession(session), liveLog: summarizeLiveLog(liveLog), ask: ask_, context: liveCtx }) }]
        : [{ role: 'system', content: continuationSystemPrompt() }, { role: 'user', content: buildContinuationRequest({ scriptSummary: summarizeSession(session), liveLog: summarizeLiveLog(liveLog), ask: ask_, context: liveCtx }) }]
      const reply = await ask(app, ss, 'liveBusy', messages, 120000, streamPreview(app, ss, 'liveStreamingPreview', raw => normalizeContinuation(raw, existingIds)))
      ss.liveResult = normalizeContinuation(extractJson(reply, { onRepaired: () => { ss.liveTruncated = true } }), existingIds)
      ss.liveHistory = [...messages, { role: 'assistant', content: reply }]
      ss.liveStreamingPreview = null
    })
  })
  on('[data-act="continue-live-beat"]', () => {
    return run(app, 'liveBusy', 'liveError', 'Finishing that beat…', async () => {
      const j = journal()
      const session = j.getFlag(MODULE_ID, 'session')
      const existingIds = [...session.beats.map(b => b.id), ...ss.liveResult.beats.map(b => b.id)]
      const messages = [...ss.liveHistory, { role: 'user', content: buildContinueLiveRequest() }]
      ss.liveTruncated = false
      const reply = await ask(app, ss, 'liveBusy', messages, 120000)
      const addition = normalizeContinuation(extractJson(reply, { onRepaired: () => { ss.liveTruncated = true } }), existingIds)
      ss.liveResult = { ...ss.liveResult, beats: mergeBeats(ss.liveResult.beats, addition.beats).slice(0, 4), note: ss.liveResult.note || addition.note }
      ss.liveHistory = [...messages, { role: 'assistant', content: reply }]
    })
  })
  on('[data-act="use-continuation"]', () => run(app, 'liveBusy', 'liveError', 'Adding to the script…', async () => {
    await appendContinuation(journal(), ss.liveResult)
    ss.liveResult = null
    ss.liveTruncated = false
    ss.liveHistory = []
  }))
  on('[data-act="discard-continuation"]', () => {
    ss.liveResult = null
    ss.liveTruncated = false
    redraw()
  })

  on('[data-act="wrap-up"]', () => {
    ss.recapPreview = null
    return run(app, 'recapBusy', 'recapError', 'Writing the recap…', async () => {
      const j = journal()
      const session = j.getFlag(MODULE_ID, 'session')
      const liveLog = j.getFlag(MODULE_ID, 'liveLog') ?? []
      const messages = [{ role: 'system', content: recapSystemPrompt() }, { role: 'user', content: buildRecapRequest({ scriptSummary: summarizeSession(session), liveLog: summarizeLiveLog(liveLog), context: await context(ss, summarizeLiveLog(liveLog)), standing: recapStandingBlock({ threads: getThreads(), orgs: getOrgs(), boons: getBoons() }) }) }]
      const reply = await ask(app, ss, 'recapBusy', messages, 180000, streamPreview(app, ss, 'recapPreview', normalizeRecap))
      await saveRecap(j, normalizeRecap(extractJson(reply)))
      await j.unsetFlag(MODULE_ID, 'proposalsApplied')
      ss.ticked = new Set()
      ss.recapPreview = null
    })
  })
  on('[data-proposal]', (e, n) => {
    ss.ticked ??= new Set()
    if (n.checked) ss.ticked.add(n.dataset.proposal)
    else ss.ticked.delete(n.dataset.proposal)
  }, 'change')
  const settle = async (keys, note) => {
    const j = journal()
    await j.setFlag(MODULE_ID, 'proposalsApplied', [...(j.getFlag(MODULE_ID, 'proposalsApplied') ?? []), ...keys])
    ss.ticked = new Set()
    if (note) ui.notifications.info(note)
  }
  on('[data-act="apply-proposals"]', () => run(app, 'recapBusy', 'recapError', 'Applying the changes…', async () => {
    const j = journal()
    const recap = j.getFlag(MODULE_ID, 'recap')
    const rows = pendingProposals(j, recap).filter(r => ss.ticked?.has(r.key))
    if (!rows.length) throw new Error('Tick the changes to make first.')
    const { done, failed } = await applyProposals(rows, { title: recap.title })
    await settle(rows.filter(r => !failed.includes(r.label)).map(r => r.key), `Applied: ${done.join('; ')}${failed.length ? `. Couldn't apply: ${failed.join('; ')}` : ''}.`)
  }))
  on('[data-act="dismiss-proposals"]', () => run(app, 'recapBusy', 'recapError', 'Dismissing…', async () => {
    const j = journal()
    await settle(pendingProposals(j, j.getFlag(MODULE_ID, 'recap')).filter(r => !ss.ticked?.has(r.key)).map(r => r.key), 'The unticked proposals are dismissed.')
  }))
  on('[data-act="save-memory"]', () => run(app, 'recapBusy', 'recapError', 'Saving to the Chronicle History…', async () => {
    const j = journal()
    await saveRecapToMemory(j.getFlag(MODULE_ID, 'recap'))
    await markRecapSavedToMemory(j)
  }))

  // Sent here from the Hooks tab's "Expand into full outline": start writing right away
  if (ss.autostart) {
    ss.autostart = false
    setTimeout(generate, 0)
  }
}
