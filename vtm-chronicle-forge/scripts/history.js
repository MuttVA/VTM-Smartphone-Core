/**
 * VtM Chronicle Suite — Forge: the Chronicle History
 *
 * The session recaps, kept apart from the Chronicle Memory in their own GM-only
 * journal, "VtM Chronicle History (GM only)": one page per session, plus the
 * digest ("the story so far") the AI writes from them. Every request gets
 * "Where things stand now" and the most recent part of the story that fits,
 * and the passages of past sessions that bear on it. Ported from the DnD Slate
 * Memory's Campaign History.
 */

import { MODULE_ID, chat } from './ai.js'
import { pdfText } from './attachments.js'
import { pageText } from './memory.js'
import { pick, passages } from './retrieval.js'
import { fingerprint, stretches, stretchWords, notesMessages, stretchMessages, standMessages, assembleDigest, fitDigest } from './digest.js'

const MARKER = 'isHistory'
const MARKDOWN = globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2
export const HISTORY_DEFAULTS = { use: true, passages: 4, maxChars: 6000, digestChars: 8000 }

export function findHistory () {
  return game.journal.find(j => j.getFlag(MODULE_ID, MARKER))
}

export async function ensureHistory () {
  const existing = findHistory()
  if (existing) return existing
  if (!game.user.isGM) return null
  return JournalEntry.create({
    name: 'VtM Chronicle History (GM only)',
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    flags: { [MODULE_ID]: { [MARKER]: true, ...HISTORY_DEFAULTS } },
    pages: [{ name: 'The story so far', type: 'text', sort: 0, text: { format: MARKDOWN, markdown: '', content: '' }, flags: { [MODULE_ID]: { digest: true } } }]
  })
}

export function historySettings () {
  const j = findHistory()
  const f = k => j?.getFlag(MODULE_ID, k)
  return {
    use: f('use') !== false,
    passages: Number(f('passages') ?? HISTORY_DEFAULTS.passages),
    maxChars: Number(f('maxChars')) || HISTORY_DEFAULTS.maxChars,
    digestChars: Number(f('digestChars')) || HISTORY_DEFAULTS.digestChars,
    digestAt: f('digestAt') ?? 0
  }
}

export async function setHistorySettings (patch) {
  const j = await ensureHistory()
  for (const [k, v] of Object.entries(patch)) await j.setFlag(MODULE_ID, k, v)
}

const digestPage = () => findHistory()?.pages.find(p => p.getFlag(MODULE_ID, 'digest'))

/** The recaps in order: [{ id, title, text, enabled, notes, notesFresh, at }]. */
export function getRecaps () {
  const j = findHistory()
  if (!j) return []
  return j.pages.contents
    .filter(p => !p.getFlag(MODULE_ID, 'digest'))
    .sort((a, b) => a.sort - b.sort)
    .map(p => {
      const text = pageText(p)
      const notes = p.getFlag(MODULE_ID, 'notes') ?? ''
      return { id: p.id, uuid: p.uuid, title: p.name, text, enabled: p.getFlag(MODULE_ID, 'enabled') !== false, notes, notesFresh: !!notes && p.getFlag(MODULE_ID, 'notesFor') === fingerprint(text), at: p.getFlag(MODULE_ID, 'at') ?? 0, source: p.getFlag(MODULE_ID, 'source') ?? '' }
    })
}

export const getDigest = () => (digestPage() ? pageText(digestPage()) : '')

export async function setDigest (text) {
  const j = await ensureHistory()
  const page = digestPage() ?? (await j.createEmbeddedDocuments('JournalEntryPage', [{ name: 'The story so far', type: 'text', sort: 0, flags: { [MODULE_ID]: { digest: true } } }]))[0]
  await page.update({ text: { format: MARKDOWN, markdown: text, content: '' } })
  await j.setFlag(MODULE_ID, 'digestAt', Date.now())
}

/**
 * Add a recap as a new page, at the end (the latest session). A recap with the same title as one
 * already there replaces its text instead of doubling it (a re-wrapped session).
 */
export async function addRecap ({ title, text, source = '' }) {
  const j = await ensureHistory()
  const name = String(title || 'Session').trim().slice(0, 160)
  const same = j.pages.find(p => p.name === name && !p.getFlag(MODULE_ID, 'digest'))
  if (same) {
    await same.update({ text: { format: MARKDOWN, markdown: text, content: '' } })
    return same
  }
  const last = Math.max(0, ...j.pages.contents.map(p => p.sort))
  const [page] = await j.createEmbeddedDocuments('JournalEntryPage', [{ name, type: 'text', sort: last + 100000, text: { format: MARKDOWN, markdown: text, content: '' }, flags: { [MODULE_ID]: { enabled: true, at: Date.now(), source } } }])
  return page
}

export async function addRecapsFromFiles (files) {
  const added = []
  const failed = []
  for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
    try {
      const text = (file.name.toLowerCase().endsWith('.pdf') ? await pdfText(file) : await file.text()).trim()
      if (!text) { failed.push({ name: file.name, reason: 'no readable text — it may be a scanned or image-only PDF' }); continue }
      added.push(await addRecap({ title: file.name.replace(/\.[^./]+$/, ''), text, source: 'file' }))
    } catch (err) {
      failed.push({ name: file.name, reason: err.message })
    }
  }
  return { added, failed }
}

export async function updateRecap (id, { title, enabled }) {
  const page = findHistory()?.pages.get(id)
  if (!page) return
  const update = {}
  if (title !== undefined && title !== page.name) update.name = title
  if (enabled !== undefined) update[`flags.${MODULE_ID}.enabled`] = enabled
  if (Object.keys(update).length) await page.update(update)
}

export const removeRecap = id => findHistory()?.pages.get(id)?.delete()

export async function moveRecap (id, dir) {
  const pages = findHistory()?.pages.contents.filter(p => !p.getFlag(MODULE_ID, 'digest')).sort((a, b) => a.sort - b.sort) ?? []
  const i = pages.findIndex(p => p.id === id)
  const k = i + dir
  if (i < 0 || k < 0 || k >= pages.length) return
  await findHistory().updateEmbeddedDocuments('JournalEntryPage', [{ _id: pages[i].id, sort: pages[k].sort }, { _id: pages[k].id, sort: pages[i].sort }])
}

// ------------------------------------------------------------------- digest

/**
 * Write (or rewrite) the story so far with the AI, in stages: notes on each recap that changed
 * since its notes were written (the others are reused), then each stretch of a few sessions, then
 * "Where things stand now". `onStep(text)` reports progress. The digest is saved at the end; a
 * failure partway keeps the notes already written, so trying again resumes.
 */
export async function writeDigest ({ onStep } = {}) {
  const recaps = getRecaps().filter(r => r.enabled && r.text.trim())
  if (!recaps.length) throw new Error('Add a recap to the Chronicle History first.')
  const j = findHistory()
  let n = 0
  for (const r of recaps) {
    n++
    if (r.notesFresh) continue
    onStep?.(`Reading ${r.title} (${n} of ${recaps.length})…`)
    r.notes = (await chat(notesMessages(r), { json: false, temperature: 0.3, area: 'forge.history' })).trim()
    await j.pages.get(r.id).update({ [`flags.${MODULE_ID}.notes`]: r.notes, [`flags.${MODULE_ID}.notesFor`]: fingerprint(r.text) })
  }
  const groups = stretches(recaps)
  const words = stretchWords(groups.length)
  const parts = []
  for (const [i, g] of groups.entries()) {
    onStep?.(`Writing ${g.label} (${i + 1} of ${groups.length})…`)
    parts.push({ label: g.label, text: (await chat(stretchMessages(g, words, parts.at(-1)?.text ?? ''), { json: false, temperature: 0.4, area: 'forge.history' })).trim() })
  }
  onStep?.('Writing "Where things stand now"…')
  const latest = recaps.slice(-3).map(r => `${r.title}\n${r.notes}`).join('\n\n')
  const stand = (await chat(standMessages(parts.map(p => `${p.label}: ${p.text}`), latest), { json: false, temperature: 0.3, area: 'forge.history' })).trim()
  const digest = assembleDigest(stand, parts)
  await setDigest(digest)
  return digest
}

// ------------------------------------------------------------------ context

/**
 * What the history gives one request: { story, passages, keys, picks }.
 * story: the digest fitted to its budget (sent with every request, not with a follow-up).
 * passages: the parts of past recaps that bear on the request.
 */
export function historyContext (request, { skip, followUp = false } = {}) {
  const s = historySettings()
  if (!s.use || !findHistory()) return { story: '', passages: '', keys: [], picks: [] }
  const story = followUp ? '' : fitDigest(getDigest(), s.digestChars)
  if (!String(request ?? '').trim() || s.passages <= 0) return { story, passages: '', keys: [], picks: [] }
  const items = []
  getRecaps().filter(r => r.enabled).forEach((r, ri) => {
    for (const p of passages(r.text)) items.push({ text: p.text, title: r.title, key: `${r.uuid}#${p.at}`, order: ri * 10000 + p.at })
  })
  const chosen = pick(request, items, { count: s.passages, maxChars: s.maxChars, skip })
  return {
    story,
    passages: chosen.map(c => `### ${c.title}\n${c.text}`).join('\n\n'),
    keys: chosen.map(c => c.key),
    picks: chosen.map(c => ({ title: c.title, key: c.key, chars: c.text.length }))
  }
}
