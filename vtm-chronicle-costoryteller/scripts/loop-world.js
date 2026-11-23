/**
 * VtM Chronicle Suite — Co-Storyteller: the chronicle loop in Foundry
 *
 * Gathers where each stage stands (the city board, the prep drafts, the
 * session journals and their nights, the night running now, the Dawn seeds
 * and any Dawn cards still waiting) for loop.js to read, and keeps the Dawn
 * seeds in the world setting `seeds` so they outlive the window.
 */

import { FORGE_ID, chronicleCity } from './forge-bridge.js'
import { boardGaps } from './board.js'
import { getBoard, pcNames } from './board-world.js'
import { listDrafts, chronicleHas, castNames } from './prep-world.js'
import { checkRunSheet, documentCards } from './prep.js'
import { getNight, nightSession, nightSheet } from './live-world.js'
import { paceNow } from './live.js'
import { loadConversation, MODULE_ID } from './store.js'

const setting = (k, fallback) => { try { return game.settings.get(MODULE_ID, k) } catch { return fallback } }

// ------------------------------------------------------------------ the Dawn seeds

/** The seeds the last Dawn left for the next prep: { journalId, title, text, at, usedBy } or null. */
export const getSeeds = () => { const s = setting('seeds', {}); return s?.text ? s : null }

export async function saveSeeds ({ journalId = '', title = '', text = '' } = {}) {
  if (!String(text).trim()) return
  await game.settings.set(MODULE_ID, 'seeds', { journalId, title, text: String(text).trim(), at: Date.now(), usedBy: '' })
}

/** A prep draft was built from the seeds: the Overview stops offering them. */
export async function useSeeds (draftId) {
  const s = getSeeds()
  if (s && !s.usedBy) await game.settings.set(MODULE_ID, 'seeds', { ...s, usedBy: draftId || 'used' })
}

// ------------------------------------------------------------------ the snapshot

function boardStats () {
  const board = getBoard()
  const gaps = boardGaps(board, { pcs: pcNames(), city: chronicleCity() })
  return { total: board.length, settled: board.filter(e => e.status !== 'idea').length, gaps: gaps.filter(g => g.level === 'gap').length, todos: gaps.filter(g => g.level === 'todo').length, list: gaps }
}

function draftStats () {
  let has = {}
  let cast = []
  try { has = chronicleHas(); cast = castNames() } catch (err) { console.warn(`${MODULE_ID} |`, err) }
  return listDrafts().map(d => {
    let problems = 0
    let missing = 0
    try {
      problems = checkRunSheet(d, { pcs: d.pcs ?? [], minutes: d.minutes, castNames: cast, cutOff: d.cutOff }).filter(c => c.level === 'problem').length
      missing = documentCards(d, { has }).length
    } catch { /* an old or broken draft still lists */ }
    return { id: d.id, title: d.session?.title || 'Untitled session', updated: d.updated ?? 0, journalId: d.journalId ?? '', problems, missing }
  })
}

/** The Forge's session journals with what their night record says, newest first. */
export function sessionStats () {
  return (game.journal?.contents ?? [])
    .filter(j => j.getFlag(FORGE_ID, 'generated') && j.getFlag(FORGE_ID, 'kind') === 'session')
    .map(j => {
      const n = j.getFlag(MODULE_ID, 'night')
      return {
        id: j.id,
        name: j.name,
        at: j.getFlag(FORGE_ID, 'at') ?? 0,
        runSheet: !!j.getFlag(MODULE_ID, 'runSheet'),
        wrapped: !!n?.dawn?.saved || (!n?.startedAt && !!j.getFlag(FORGE_ID, 'recap')),
        night: n?.startedAt ? { startedAt: n.startedAt, dawnText: !!n.dawn?.text, dawnSaved: !!n.dawn?.saved, convoId: n.convoId ?? '' } : null
      }
    })
    .sort((a, b) => (b.night?.startedAt ?? b.at) - (a.night?.startedAt ?? a.at))
}

function runningStats () {
  const n = getNight()
  if (!n) return null
  const sheet = nightSheet() ?? {}
  const beats = nightSession()?.beats ?? []
  const pace = paceNow(n, sheet, beats)
  return { journalId: n.journalId, title: n.title, elapsed: pace.elapsed, beat: pace.beat ? `${pace.beat.id} ${pace.beat.title}` : '', alerts: n.alerts.length }
}

/** Pending cards in the conversation of the most recent night that reached Dawn. */
function dawnCardStats (sessions) {
  const s = sessions.find(x => x.night?.dawnText && x.night.convoId)
  if (!s) return null
  const c = loadConversation(s.night.convoId)
  const n = (c?.messages ?? []).flatMap(m => m.cards ?? []).filter(x => x.status === 'pending').length
  return n ? { convoId: s.night.convoId, title: s.name, n } : null
}

/** Everything chronicleLoop() reads. */
export function loopSnapshot () {
  const sessions = sessionStats()
  return { board: boardStats(), drafts: draftStats(), sessions, running: runningStats(), seeds: getSeeds(), dawnCards: dawnCardStats(sessions) }
}
