/**
 * VtM Chronicle Suite — Co-Storyteller: start fresh (0.10)
 *
 * A soft reset. Nothing is deleted: the Co-Storyteller's own journals
 * (conversations, the city board, the prep drafts, and the library if asked)
 * are renamed "(archived …)", lose the flag that makes the module use them and
 * go into a "Co-Storyteller archive" folder; the night, the Dawn seeds and the
 * nights recorded on session journals are copied into an archive journal and
 * then cleared. The next time it needs a journal it makes a new, empty one.
 * "Restore the last archive" puts everything back (only parts that have not
 * started over since).
 *
 * Never touched: actors and their sheets, the Forge's Chronicle Memory,
 * Register, threads, boons, Cast, Lore and session journals themselves, and
 * every other module's data. Cards already applied stay applied.
 */

import { MODULE_ID } from './store.js'

const FORGE_ID = 'vtm-chronicle-forge'
const FOLDER = 'Co-Storyteller archive'
// part: [the journal flag that marks it, label]
export const PARTS = {
  talk: ['isConversations', 'Conversations'],
  city: ['isCity', 'City board'],
  prep: ['isPrep', 'Prep drafts'],
  night: [null, 'Tonight and Dawn (the night running, the Dawn seeds, nights recorded on sessions)'],
  library: ['isLibrary', 'Reference library (the files you gave it to read)']
}
export const DEFAULT_PARTS = ['talk', 'city', 'prep', 'night']

const findBy = flag => game.journal?.find(j => j.getFlag(MODULE_ID, flag))
const setting = (k, fallback) => { try { return game.settings.get(MODULE_ID, k) } catch { return fallback } }
const stamp = () => new Date().toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** What there is to clear, for the confirm text: { talk: 3, city: 12, ... } (0 = nothing there). */
export function whatIsThere () {
  const sessions = (game.journal?.contents ?? []).filter(j => j.getFlag(MODULE_ID, 'night') || j.getFlag(MODULE_ID, 'runSheet'))
  return {
    talk: findBy('isConversations')?.pages.size ?? 0,
    city: (findBy('isCity')?.getFlag(MODULE_ID, 'board') ?? []).length,
    prep: (findBy('isPrep')?.getFlag(MODULE_ID, 'drafts') ?? []).length,
    night: sessions.length + (setting('night', {})?.journalId ? 1 : 0) + (setting('seeds', {})?.text ? 1 : 0),
    library: findBy('isLibrary')?.pages.size ?? 0
  }
}

async function archiveFolder () {
  return game.folders.find(f => f.type === 'JournalEntry' && f.name === FOLDER) ??
    Folder.create({ name: FOLDER, type: 'JournalEntry', color: '#5c0a14' })
}

/** Archive the chosen parts. Returns the archive journal. */
export async function startFresh (parts = DEFAULT_PARTS) {
  if (!game.user.isGM) throw new Error('Only the Storyteller can do this.')
  const folder = await archiveFolder()
  const when = stamp()
  const record = { at: Date.now(), parts: [...parts], journals: {}, settings: {}, sessions: [] }
  // a folder that is gone by restore time is fine: the journal goes back to the top

  for (const part of parts) {
    const flag = PARTS[part]?.[0]
    if (!flag) continue
    const j = findBy(flag)
    if (!j) continue
    record.journals[flag] = { id: j.id, name: j.name, folder: j.folder?.id ?? null }
    await j.update({ name: `${j.name} (archived ${when})`, folder: folder.id, [`flags.${MODULE_ID}.archivedFlag`]: flag })
    await j.unsetFlag(MODULE_ID, flag)
  }

  if (parts.includes('night')) {
    record.settings = { night: setting('night', {}), seeds: setting('seeds', {}) }
    for (const j of game.journal.contents) {
      const night = j.getFlag(MODULE_ID, 'night')
      const runSheet = j.getFlag(MODULE_ID, 'runSheet')
      if (!night && !runSheet) continue
      record.sessions.push({ id: j.id, name: j.name, night: night ?? null, runSheet: runSheet ?? null })
      if (night) await j.unsetFlag(MODULE_ID, 'night')
      if (runSheet) await j.unsetFlag(MODULE_ID, 'runSheet')
    }
    await game.settings.set(MODULE_ID, 'night', {})
    await game.settings.set(MODULE_ID, 'seeds', {})
  }
  if (parts.includes('talk')) await game.settings.set(MODULE_ID, 'lastConversation', '')

  const lines = [
    `# Co-Storyteller archive, ${when}`,
    'Made by **Start fresh**. Restore it from the Co-Storyteller\'s Persona tab (**Restore the last archive**).',
    ...Object.values(record.journals).map(x => `- Journal kept in this folder: ${x.name}`),
    record.sessions.length ? `- Nights and run sheets taken off ${record.sessions.length} session journal(s): ${record.sessions.map(s => s.name).join(', ')}` : '',
    record.settings.seeds?.text ? `\n## The Dawn seeds\n${record.settings.seeds.text}` : ''
  ].filter(Boolean)
  return JournalEntry.create({
    name: `Co-Storyteller archive ${when} (GM only)`,
    folder: folder.id,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    flags: { [MODULE_ID]: { archive: record } },
    pages: [{ name: 'What was archived', type: 'text', text: { format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.MARKDOWN, markdown: lines.join('\n'), content: '' } }]
  })
}

/** The newest archive journal, or null. */
export const lastArchive = () => (game.journal?.contents ?? []).filter(j => j.getFlag(MODULE_ID, 'archive')).sort((a, b) => b.getFlag(MODULE_ID, 'archive').at - a.getFlag(MODULE_ID, 'archive').at)[0] ?? null

/** Put the last archive back. A part that has started over since stays as it is. Returns what came back. */
export async function restoreLast () {
  if (!game.user.isGM) throw new Error('Only the Storyteller can do this.')
  const a = lastArchive()
  const rec = a?.getFlag(MODULE_ID, 'archive')
  if (!rec) throw new Error('There is no archive to restore.')
  const back = []
  const skipped = []
  for (const [flag, info] of Object.entries(rec.journals ?? {})) {
    const j = game.journal.get(info.id)
    if (!j) { skipped.push(`${info.name} (deleted)`); continue }
    if (findBy(flag)) { skipped.push(`${info.name} (a new one was started)`); continue }
    await j.update({ name: info.name, folder: info.folder && game.folders.get(info.folder) ? info.folder : null, [`flags.${MODULE_ID}.${flag}`]: true })
    await j.unsetFlag(MODULE_ID, 'archivedFlag')
    back.push(info.name)
  }
  if (rec.parts?.includes('night')) {
    for (const s of rec.sessions ?? []) {
      const j = game.journal.get(s.id)
      if (!j || j.getFlag(MODULE_ID, 'night') || j.getFlag(MODULE_ID, 'runSheet')) continue
      const set = {}
      if (s.night) set[`flags.${MODULE_ID}.night`] = s.night
      if (s.runSheet) set[`flags.${MODULE_ID}.runSheet`] = s.runSheet
      await j.update(set)
    }
    if (!setting('night', {})?.journalId && rec.settings?.night?.journalId) await game.settings.set(MODULE_ID, 'night', rec.settings.night)
    if (!setting('seeds', {})?.text && rec.settings?.seeds?.text) await game.settings.set(MODULE_ID, 'seeds', rec.settings.seeds)
    back.push('the nights and Dawn seeds')
  }
  await a.update({ name: a.name.replace(/\(GM only\)$/, '(restored, GM only)'), [`flags.${MODULE_ID}.restored`]: rec })
  await a.unsetFlag(MODULE_ID, 'archive')
  return { back, skipped }
}
