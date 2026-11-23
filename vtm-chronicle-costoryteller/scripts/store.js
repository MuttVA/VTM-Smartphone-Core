/**
 * VtM Chronicle Suite — Co-Storyteller: saved conversations and the reference library
 *
 * Two GM-only journals. "VtM Co-Storyteller Conversations (GM only)": one page
 * per conversation, its messages and cards in the page's flags and a readable
 * transcript as the page text. "VtM Co-Storyteller Library (GM only)": one
 * page per file it has read, the full text as the page and what it remembered
 * in the flags. Both carry this module's flag, so the Forge's Lore library
 * leaves them out (no passage is ever sent twice).
 */

export const MODULE_ID = 'vtm-chronicle-costoryteller'
const MARKDOWN = () => globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2
const CONVOS = 'VtM Co-Storyteller Conversations (GM only)'
const LIBRARY = 'VtM Co-Storyteller Library (GM only)'

const findBy = flag => game.journal?.find(j => j.getFlag(MODULE_ID, flag))

async function ensure (flag, name) {
  const j = findBy(flag)
  if (j) return j
  return JournalEntry.create({ name, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { [MODULE_ID]: { [flag]: true } } })
}

// ----------------------------------------------------------- conversations

export function newConversation ({ depth = 'normal', coterieId = '' } = {}) {
  return { id: '', title: '', depth, coterieId, messages: [], sentKeys: [], lastTable: '', created: Date.now(), updated: Date.now(), pinned: false }
}

/** Every saved conversation, without its messages: [{ id, title, updated, pinned, count }], pinned then newest first. */
export function listConversations () {
  const j = findBy('isConversations')
  if (!j) return []
  return j.pages.contents.map(p => {
    const c = p.getFlag(MODULE_ID, 'convo') ?? {}
    return { id: p.id, title: p.name, updated: c.updated ?? 0, pinned: !!c.pinned, count: (c.messages ?? []).filter(m => m.role === 'user').length }
  }).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated)
}

export function loadConversation (id) {
  const p = findBy('isConversations')?.pages.get(id)
  if (!p) return null
  const c = p.getFlag(MODULE_ID, 'convo') ?? {}
  return { ...newConversation(), ...foundry.utils.deepClone(c), id: p.id, title: p.name }
}

const shorten = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

/** A transcript the Storyteller can read in the journal sidebar. */
function transcript (c, name) {
  return c.messages.map(m => {
    if (m.role === 'user') return `**You:** ${m.display ?? ''}`
    const cards = (m.cards ?? []).map(k => `- *${k.type} card (${k.status})*`).join('\n')
    return `**${name}:**\n\n${m.content ?? ''}${cards ? `\n\n${cards}` : ''}`
  }).join('\n\n---\n\n')
}

/** Save a conversation (a new page the first time). Returns its id. */
export async function saveConversation (c, { name = 'Co-Storyteller' } = {}) {
  const j = await ensure('isConversations', CONVOS)
  const title = c.title || shorten(c.messages.find(m => m.role === 'user')?.display, 60) || 'Conversation'
  const data = { ...c, id: '', title: '', updated: Date.now() }
  const text = { format: MARKDOWN(), markdown: transcript(c, name), content: '' }
  let page = c.id ? j.pages.get(c.id) : null
  if (page) await page.update({ name: title, text, [`flags.${MODULE_ID}.-=convo`]: null })
  else [page] = await j.createEmbeddedDocuments('JournalEntryPage', [{ name: title, type: 'text', text }])
  await page.setFlag(MODULE_ID, 'convo', data)
  return page.id
}

export async function renameConversation (id, title) {
  await findBy('isConversations')?.pages.get(id)?.update({ name: String(title).trim().slice(0, 120) || 'Conversation' })
}

export async function pinConversation (id, pinned) {
  const p = findBy('isConversations')?.pages.get(id)
  if (p) await p.setFlag(MODULE_ID, 'convo', { ...(p.getFlag(MODULE_ID, 'convo') ?? {}), pinned })
}

export async function deleteConversation (id) {
  await findBy('isConversations')?.pages.get(id)?.delete()
}

// --------------------------------------------------------------- library

/** Every library item: [{ id, name, kind, digest, keywords, img, chars, on, at, text? }]. */
export function listLibrary ({ withText = false } = {}) {
  const j = findBy('isLibrary')
  if (!j) return []
  return j.pages.contents.map(p => {
    const r = p.getFlag(MODULE_ID, 'ref') ?? {}
    const item = { id: p.id, uuid: p.uuid, name: p.name, kind: r.kind ?? 'text', digest: r.digest ?? '', keywords: r.keywords ?? [], img: r.img ?? '', chars: r.chars ?? 0, on: r.on !== false, at: r.at ?? 0, remembered: !!r.digest }
    if (withText) item.text = String(p.text?.markdown ?? '')
    return item
  }).sort((a, b) => b.at - a.at)
}

export async function addLibraryItem ({ name, kind, text = '', img = '', digest = '', keywords = [] }) {
  const j = await ensure('isLibrary', LIBRARY)
  const [page] = await j.createEmbeddedDocuments('JournalEntryPage', [{
    name: shorten(name, 120) || 'Reference',
    type: 'text',
    text: { format: MARKDOWN(), markdown: String(text), content: '' },
    flags: { [MODULE_ID]: { ref: { kind, img, digest, keywords, chars: String(text).length, on: true, at: Date.now() } } }
  }])
  return page.id
}

export async function updateLibraryItem (id, patch = {}) {
  const p = findBy('isLibrary')?.pages.get(id)
  if (!p) return
  const r = { ...(p.getFlag(MODULE_ID, 'ref') ?? {}) }
  for (const k of ['digest', 'keywords', 'on', 'img', 'kind']) if (k in patch) r[k] = patch[k]
  if ('text' in patch) {
    r.chars = String(patch.text).length
    await p.update({ text: { format: MARKDOWN(), markdown: String(patch.text), content: '' } })
  }
  if ('name' in patch) await p.update({ name: shorten(patch.name, 120) })
  await p.setFlag(MODULE_ID, 'ref', r)
}

export async function deleteLibraryItem (id) {
  await findBy('isLibrary')?.pages.get(id)?.delete()
}
