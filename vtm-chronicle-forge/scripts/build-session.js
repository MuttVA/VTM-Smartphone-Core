/**
 * VtM Chronicle Suite — Forge: building session scripts
 *
 * A session lives as one GM-only JournalEntry with two pages (Script, Live
 * Log — a third, Recap, appears once the session is wrapped up). The
 * structured data (the script, the live log, the recap) rides along as
 * flags, exactly like Lore and Profile actors do — the pages are just a
 * readable render of it, kept in sync on every change, so opening the
 * journal directly in Foundry (outside the Forge UI) always shows the
 * current state.
 */

import { MODULE_ID } from './ai.js'
import { ensureFolder } from './build-item.js'
import { addRecap } from './history.js'
import { sessionToHtml, liveLogToHtml, recapToHtml, recapToText, normalizeLiveEntry } from './spec-session.js'

const htmlFormat = () => globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1
const NONE = () => globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0

/** The journal's pages as plain data (pure apart from CONST lookups), so their shape can be tested. */
export function sessionJournalData (session, { folder, prompt, model, place } = {}) {
  return {
    name: session.title,
    ...(folder ? { folder } : {}),
    ownership: { default: NONE() }, // entirely GM-only: even the read-aloud text is only ever performed live, never shown to players as a page
    pages: [
      { name: 'Script', type: 'text', sort: 100000, text: { format: htmlFormat(), content: sessionToHtml(session) || '<p></p>' } },
      { name: 'Live Log', type: 'text', sort: 200000, text: { format: htmlFormat(), content: liveLogToHtml([]) } }
    ],
    flags: { [MODULE_ID]: { generated: true, kind: 'session', prompt: prompt ?? '', model: model ?? '', at: Date.now(), place: place ?? '', session, liveLog: [], recap: null } }
  }
}

export async function createSessionJournal (session, options = {}) {
  const folder = await ensureFolder('JournalEntry', 'Forge Sessions', '#7a5a14')
  return JournalEntry.create(sessionJournalData(session, { ...options, folder }))
}

/** Update a named page's content, if the journal has one by that name. */
async function updatePage (journal, name, html) {
  const page = journal.pages.find(p => p.name === name)
  if (page) await page.update({ 'text.content': html })
}

/** Log a freeform note during play — pure local write, no AI call, instant. */
export async function appendLiveEntry (journal, text) {
  const liveLog = [...(journal.getFlag(MODULE_ID, 'liveLog') ?? []), normalizeLiveEntry(text)]
  await journal.setFlag(MODULE_ID, 'liveLog', liveLog)
  await updatePage(journal, 'Live Log', liveLogToHtml(liveLog))
  return liveLog
}

/** Append a live "what happens next?" continuation's new beats onto the session's own beat list. */
export async function appendContinuation (journal, continuation) {
  const session = journal.getFlag(MODULE_ID, 'session')
  const updated = { ...session, beats: [...session.beats, ...continuation.beats] }
  await journal.setFlag(MODULE_ID, 'session', updated)
  await updatePage(journal, 'Script', sessionToHtml(updated))
  return updated
}

/** Save the post-session recap: a new page (or updates the existing one on a re-wrap). */
export async function saveRecap (journal, recap) {
  await journal.setFlag(MODULE_ID, 'recap', recap)
  const existing = journal.pages.find(p => p.name === 'Recap')
  if (existing) await existing.update({ 'text.content': recapToHtml(recap) })
  else await journal.createEmbeddedDocuments('JournalEntryPage', [{ name: 'Recap', type: 'text', sort: 300000, text: { format: htmlFormat(), content: recapToHtml(recap) } }])
  return recap
}

/**
 * Add the recap to the Chronicle History as the latest session, in full (since 0.26.0; before, a
 * compact card went into the Chronicle Memory). Its passages then reach every request that they
 * bear on, and the next "Update the story so far" folds it into the digest. A re-wrapped session
 * replaces its own page. (The name is kept so older callers still work.)
 */
export async function saveRecapToMemory (recap) {
  return addRecap({ title: recap.title, text: recapToText(recap), source: 'session' })
}
export const saveRecapToHistory = saveRecapToMemory

/** Marks the journal's recap as saved to Memory, so Roster's button can reflect it without re-checking Memory's own sections. */
export async function markRecapSavedToMemory (journal) {
  await journal.setFlag(MODULE_ID, 'recapSavedToMemory', true)
}
