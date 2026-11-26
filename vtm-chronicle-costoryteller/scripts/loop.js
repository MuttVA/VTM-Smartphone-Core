/**
 * VtM Chronicle Suite — Co-Storyteller: the chronicle loop (pure)
 *
 * The four tabs are one cycle: build the city, prep the session, run it
 * tonight, and at Dawn bring the chronicle up to date and seed the next prep.
 * This file reads a snapshot of where each part stands (gathered in Foundry
 * by loop-world.js) and says, for the Overview tab, how far along each stage
 * is, what the one next step is, and what else is waiting. No Foundry here,
 * so it is tested in Node.
 */

/** How many settled entries a city board needs before Prep is the better next step. */
export const CITY_READY = 12

/** The latest run of a session journal: 'running' | 'dawn-unsaved' | 'no-dawn' | 'wrapped' | 'unplayed'. */
export function nightStatus (s = {}, runningId = '') {
  if (runningId && s.id === runningId) return 'running'
  if (s.wrapped) return 'wrapped'
  if (s.night?.startedAt) return s.night.dawnText ? 'dawn-unsaved' : 'no-dawn'
  return 'unplayed'
}

/** A prep draft's status: 'built' (not sent) | 'sent' | 'running' | 'played'. */
export function draftStatus (d = {}, sessions = [], runningId = '') {
  if (!d.journalId) return 'built'
  const s = sessions.find(x => x.id === d.journalId)
  if (!s) return 'built' // the journal was deleted: it has to be sent again
  const n = nightStatus(s, runningId)
  return n === 'running' ? 'running' : n === 'unplayed' ? 'sent' : 'played'
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * Where the chronicle stands. Input:
 *   board: { total, settled, gaps, todos }
 *   drafts: [{ id, title, updated, journalId, problems, missing }], newest first
 *   sessions: [{ id, name, at, runSheet, wrapped, night: { startedAt, dawnText, dawnSaved, convoId } | null }], newest first
 *   running: { journalId, title, elapsed, beat, alerts } | null
 *   seeds: { journalId, title, text, at, usedBy } | null
 *   dawnCards: { convoId, title, n } | null (pending cards in the last night's conversation)
 * Returns { stages: [{ id, state, line }], next: step, also: [step] }, where a step is { act, label, hint, data }.
 */
export function chronicleLoop ({ board = {}, drafts = [], sessions = [], running = null, seeds = null, dawnCards = null } = {}) {
  const runningId = running?.journalId ?? ''
  const steps = []
  const add = (rank, act, label, hint, data = {}) => steps.push({ rank, act, label, hint, data })

  // ---- tonight
  if (running) add(100, 'tab', `Back to the table: ${running.title}`, `${running.elapsed} min in${running.beat ? `, in ${running.beat}` : ''}${running.alerts ? `, ${plural(running.alerts, 'call')} to watch` : ''}.`, { tab: 'live' })

  // ---- dawn: the last night that ran but was not wrapped
  const unwrapped = sessions.find(s => ['dawn-unsaved', 'no-dawn'].includes(nightStatus(s, runningId)))
  if (unwrapped) {
    const st = nightStatus(unwrapped, runningId)
    add(90, 'resume', st === 'dawn-unsaved' ? `Save the Dawn recap for ${unwrapped.name}` : `Write Dawn for ${unwrapped.name}`,
      st === 'dawn-unsaved' ? 'The recap was written but not saved to the session journal and the Chronicle History.' : 'The night was ended before Dawn: no recap, no updates to the chronicle, no seeds for next time.',
      { journalId: unwrapped.id })
  }
  if (dawnCards?.n) add(85, 'convo', `Apply what changed at Dawn (${plural(dawnCards.n, 'card')})`, `Cards from ${dawnCards.title} are still waiting: threads, boons, GM notes and city entries.`, { id: dawnCards.convoId })

  // ---- prep
  const status = d => draftStatus(d, sessions, runningId)
  const ready = drafts.find(d => status(d) === 'sent')
  if (ready && !running) add(80, 'run', `Run ${ready.title} tonight`, 'The run sheet is in the Forge. Start the night when the table sits down.', { journalId: ready.journalId })
  const newestPlayed = sessions.find(s => nightStatus(s, runningId) === 'wrapped')
  // A draft not touched since before the last played session was made is stale: only offer a newer one
  const unsent = drafts.find(d => status(d) === 'built' && (!newestPlayed || (d.updated ?? 0) > (newestPlayed.at ?? 0)))
  if (unsent) {
    add(ready ? 40 : 70, 'draft', `Finish prep: ${unsent.title}`, [unsent.problems ? `${plural(unsent.problems, 'problem')} the checks found` : 'The checks are clear', unsent.missing ? `${plural(unsent.missing, 'document')} to make` : '', 'then send it to the Session tab'].filter(Boolean).join(', ') + '.', { id: unsent.id })
  }
  const freshSeeds = seeds?.text && !seeds.usedBy ? seeds : null
  if (freshSeeds && !ready && !unsent) add(65, 'seeds', 'Prep the next session from the Dawn seeds', `What ${freshSeeds.title} left ripe is ready to build on.`, {})

  // ---- city
  const settled = board.settled ?? 0
  if (!board.total) add(62, 'tab', 'Start the city board', 'Read the chronicle into it, or let it interview you: the court, domains, havens, threats and rumors.', { tab: 'city' })
  else if (settled < CITY_READY && board.gaps) add(61, 'tab', `Fill the city: ${plural(board.gaps, 'gap')}`, `${settled} of ${board.total} entries settled.`, { tab: 'city' })
  else if (board.gaps || board.todos) add(20, 'tab', `Tidy the city: ${plural((board.gaps ?? 0) + (board.todos ?? 0), 'open item')}`, `${settled} of ${board.total} entries settled.`, { tab: 'city' })

  if (!ready && !unsent && !freshSeeds && !running) add(60, 'prep-new', 'Prep the next session', 'Build a run sheet from the characters and what is ripe.', {})

  steps.sort((a, b) => b.rank - a.rank)
  const strip = ({ rank, ...s }) => s
  const next = steps[0] ? strip(steps[0]) : { act: 'prep-new', label: 'Prep the next session', hint: '', data: {} }

  // ---- the stage strip
  const last = drafts[0]
  const lastStatus = last ? status(last) : ''
  const stages = [
    { id: 'city', state: !board.total ? 'todo' : board.gaps ? 'now' : 'done', line: board.total ? `${settled}/${board.total} settled${board.gaps ? ` · ${plural(board.gaps, 'gap')}` : ''}` : 'empty' },
    { id: 'prep', state: unsent ? 'now' : ready ? 'done' : last ? 'idle' : 'todo', line: unsent ? `${unsent.title} · not sent` : ready ? `${ready.title} · ready` : last ? `${last.title} · ${lastStatus}` : 'nothing prepared' },
    { id: 'live', state: running ? 'now' : ready ? 'todo' : 'idle', line: running ? `${running.title} · ${running.elapsed} min` : ready ? `${ready.title} is next` : 'no night running' },
    { id: 'dawn', state: unwrapped || dawnCards?.n ? 'now' : newestPlayed ? 'done' : 'idle', line: unwrapped ? `${unwrapped.name} · not wrapped` : dawnCards?.n ? plural(dawnCards.n, 'card') + ' waiting' : newestPlayed ? `${newestPlayed.name} · wrapped` : 'no session played yet' }
  ]
  return { stages, next, also: steps.slice(1).map(strip) }
}

/** The played and planned sessions for the Overview's history list: [{ id, name, at, status }], newest first. */
export function sessionHistory (sessions = [], runningId = '', max = 8) {
  return sessions.slice(0, max).map(s => ({ id: s.id, name: s.name, at: s.at, runSheet: !!s.runSheet, status: nightStatus(s, runningId) }))
}
