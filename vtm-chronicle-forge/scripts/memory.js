/**
 * VtM Chronicle Suite — Forge: Chronicle Memory
 *
 * A long, editable, GM-only summary of the chronicle that is sent with every
 * generation request, so what the AI writes matches the game. Ported from the
 * DnD "Slate Memory" module: a GM-only JournalEntry whose pages are the
 * sections (each with an `enabled` flag), joined into one text by getContext().
 *
 * Optionally also feeds in every coterie's Domain & Politics from the Coteries
 * module — the VtM analogue of the DnD modules' "Wayfinder atlas" option.
 */

import { MODULE_ID } from './ai.js'
import { pdfText } from './attachments.js'

const MARKER = 'isMemory'
const MARKDOWN = globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2

export const DEFAULT_MAX_CHARS = 80000

/** Starter sections are hint-only: nothing about the chronicle is invented for the GM. */
export const DEFAULT_SECTIONS = [
  { title: 'Chronicle overview', hint: 'The city, the era and the mood: what this chronicle is like, the big picture, what the players already know.' },
  { title: 'Sects, clans and factions', hint: 'Who runs the city: the Camarilla court, Anarchs, Independents, hunters, other clans and where they stand; what each wants and how they behave.' },
  { title: 'Key people and coteries', hint: 'Each named NPC and coterie: what they want, how they behave, who they oppose, what they know.' },
  { title: 'Places and domains', hint: 'Districts, havens, hunting grounds, hangouts and other places that matter, and who holds them.' },
  { title: 'Rules for the AI', hint: 'House rules and things the AI must always or never do: tone, content limits, how tough SPCs should be, never invent new clans or core Disciplines.' }
]

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

// ---------------------------------------------------------------- the journal

export function findJournal () {
  return game.journal.find(j => j.getFlag(MODULE_ID, MARKER))
}

/** The GM's journal, made on first use. Nobody else can see it. */
export async function ensureJournal () {
  const existing = findJournal()
  if (existing) return existing
  if (!game.user.isGM) return null
  return JournalEntry.create({
    name: 'VtM Chronicle Memory (GM only)',
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    flags: { [MODULE_ID]: { [MARKER]: true, coteries: true, maxChars: DEFAULT_MAX_CHARS } },
    pages: DEFAULT_SECTIONS.map((s, i) => ({
      name: s.title,
      type: 'text',
      sort: (i + 1) * 100000,
      text: { format: MARKDOWN, markdown: '', content: '' },
      flags: { [MODULE_ID]: { enabled: true } }
    }))
  })
}

/** Plain text of a page, whether it is stored as markdown or as HTML (if edited in the journal sheet). */
export function pageText (page) {
  const text = page.text ?? {}
  if (text.format === MARKDOWN || (!text.content && text.markdown)) return String(text.markdown ?? '')
  const html = String(text.content ?? '').replace(/<\/(p|h\d|li|div)>|<br\s*\/?>/gi, '\n')
  const el = document.createElement('div')
  el.innerHTML = html
  return (el.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

export function getSections () {
  const journal = findJournal()
  if (!journal) return []
  return journal.pages.contents
    .slice()
    .sort((a, b) => a.sort - b.sort)
    .map(p => ({
      id: p.id,
      title: p.name,
      text: pageText(p),
      enabled: p.getFlag(MODULE_ID, 'enabled') !== false,
      hint: DEFAULT_SECTIONS.find(s => s.title === p.name)?.hint ?? ''
    }))
}

export function getSettings () {
  const j = findJournal()
  return { coteries: j?.getFlag(MODULE_ID, 'coteries') !== false, maxChars: Number(j?.getFlag(MODULE_ID, 'maxChars')) || DEFAULT_MAX_CHARS }
}

export async function setSettings (patch) {
  const j = await ensureJournal()
  for (const [k, v] of Object.entries(patch)) await j.setFlag(MODULE_ID, k, v)
}

export async function updateSection (id, { title, text, enabled }) {
  const page = findJournal()?.pages.get(id)
  if (!page) return
  const update = {}
  if (title !== undefined && title !== page.name) update.name = title
  if (text !== undefined) update.text = { format: MARKDOWN, markdown: text, content: '' }
  if (enabled !== undefined) update[`flags.${MODULE_ID}.enabled`] = enabled
  if (Object.keys(update).length) await page.update(update)
}

export async function addSection (title = 'New section') {
  const j = await ensureJournal()
  const last = Math.max(0, ...j.pages.contents.map(p => p.sort))
  const [page] = await j.createEmbeddedDocuments('JournalEntryPage', [{ name: title, type: 'text', sort: last + 100000, text: { format: MARKDOWN, markdown: '', content: '' }, flags: { [MODULE_ID]: { enabled: true } } }])
  return page
}

export async function removeSection (id) {
  await findJournal()?.pages.get(id)?.delete()
}

/**
 * Turn uploaded recap files into new Memory sections — a PDF's text is extracted client-side
 * (Foundry's own pdf.js, see attachments.js), anything else is read as plain text. Each file
 * becomes its own section (full text, not condensed), titled after the filename, so it flows into
 * every later generation via getContext() exactly like a hand-written section, and the Storyteller
 * can trim/retitle/switch it off the same way. A file with no extractable text (a scanned PDF) is
 * reported as failed rather than creating an empty section.
 */
export async function addSectionsFromFiles (files) {
  const added = []
  const failed = []
  for (const file of files) {
    try {
      const text = (file.name.toLowerCase().endsWith('.pdf') ? await pdfText(file) : await file.text()).trim()
      if (!text) { failed.push({ name: file.name, reason: 'no readable text — it may be a scanned or image-only PDF' }); continue }
      const page = await addSection(file.name.replace(/\.[^./]+$/, ''))
      await updateSection(page.id, { text })
      added.push(page)
    } catch (err) {
      failed.push({ name: file.name, reason: err.message })
    }
  }
  return { added, failed }
}

/** Swap a section with its neighbour (dir -1 up, +1 down). */
export async function moveSection (id, dir) {
  const pages = findJournal()?.pages.contents.slice().sort((a, b) => a.sort - b.sort) ?? []
  const i = pages.findIndex(p => p.id === id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= pages.length) return
  const a = pages[i]
  const b = pages[j]
  await findJournal().updateEmbeddedDocuments('JournalEntryPage', [{ _id: a.id, sort: b.sort }, { _id: b.id, sort: a.sort }])
}

// ------------------------------------------------- coteries feed (pure format)

/**
 * Coteries as compact text for the AI. Pure: takes plain data
 * ({ name, members: [names], domain }) so it can be tested without Foundry.
 * A coterie with nothing filled in beyond its name is skipped.
 */
export function formatCoteriesContext (coteries) {
  const blocks = []
  for (const { name, members, domain: d = {} } of coteries) {
    const lines = []
    const fact = (label, value) => {
      const v = String(value ?? '').trim()
      if (v) lines.push(`${label}: ${v}`)
    }
    const list = (items, render) => (items ?? []).map(render).join('; ')
    fact('Members', (members ?? []).join(', '))
    fact('Sect', d.sect)
    fact('Territory', [d.territoryName, d.territoryDescription].filter(Boolean).join(' — '))
    fact('Rack (feeding grounds)', d.rack)
    fact('Haven', d.havenDescription)
    fact('Haven merits and flaws', list(d.havenTraits, t => `${t.name} (${t.type}${t.dots ? ` ${t.dots}` : ''})${t.description ? `: ${t.description}` : ''}`))
    fact('Masquerade Heat', d.heat || '')
    fact('Heat notes', d.heatNotes)
    fact('Threats', list(d.threats, t => `${t.name} [${t.status}]${t.description ? `: ${t.description}` : ''}`))
    fact('Shared resources', list(d.resources, r => `${r.name}${r.description ? `: ${r.description}` : ''}`))
    fact('Rumors outsiders have heard', d.knownRumors)
    if (lines.length) blocks.push(`### ${name}\n${lines.join('\n')}`)
  }
  return blocks.join('\n\n')
}

/** Every coterie the Coteries module knows, as plain data (empty when that module isn't active). */
function gatherCoteries () {
  const api = game.coteries
  if (!api?.getAllCoteries || !api?.getDomain) return []
  return api.getAllCoteries().map(c => ({
    name: c.name,
    members: (c.system.members ?? []).map(uuid => fromUuidSync(uuid)?.name).filter(Boolean),
    domain: api.getDomain(c.id)
  }))
}

export const coteriesAvailable = () => !!(game.coteries?.getAllCoteries && game.coteries?.getDomain)
export const coteriesCount = () => gatherCoteries().filter(c => formatCoteriesContext([c])).length

/** The coteries a generator's "Where" picker can offer: [{ id, name }]. */
export function coteriesList () {
  if (!coteriesAvailable()) return []
  return game.coteries.getAllCoteries().map(c => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name))
}

/** One chosen coterie, formatted for the AI ('' if none is chosen or it has no details). */
export function coterieBlock (id) {
  if (!id || !coteriesAvailable()) return ''
  const c = game.coteries.getCoterie(id)
  if (!c) return ''
  const block = formatCoteriesContext([{ name: c.name, members: (c.system.members ?? []).map(uuid => fromUuidSync(uuid)?.name).filter(Boolean), domain: game.coteries.getDomain(id) }])
  return block || `### ${c.name}`
}

// ------------------------------------------------------------------- context

const clip = (text, n) => (text.length > n ? `${text.slice(0, n)}…` : text)

/** Everything the generators should know, as one text ("" for players or when empty). */
export function getContext () {
  if (!game.user.isGM) return ''
  const { coteries, maxChars } = getSettings()
  const sections = getSections().filter(s => s.enabled && s.text.trim())
  let text = sections.map(s => `## ${s.title}\n${s.text.trim()}`).join('\n\n')
  if (coteries) {
    const block = formatCoteriesContext(gatherCoteries())
    if (block) text += `${text ? '\n\n' : ''}## Coteries and domains (from the Coteries module)\n${block}`
  }
  return clip(text, maxChars)
}

/** How big the memory is, for the editor (about four characters to a token). */
export function measure (text) {
  return { chars: text.length, tokens: Math.round(text.length / 4) }
}

// -------------------------------------------------------------------- editor

/** The Memory editor: fills `host` with the section list. Edits are saved as you leave a box. */
export async function mountMemoryEditor (host, { onChange } = {}) {
  await ensureJournal()
  let note = ''
  let openId = null
  let total = null
  let busy = false

  const draw = () => {
    const sections = getSections()
    const settings = getSettings()
    if (total === null) total = measure(getContext())
    host.innerHTML = `<div class="vtm-forge-mem">
      <p class="vtm-forge-hint">This memory is sent with every request, so what the AI writes matches your chronicle. Only you can see it. Write as much as you like: the city, factions, key people, house rules for the AI.</p>
      <div class="vtm-forge-mem-size"><strong>Sent with each request:</strong> about ${total.tokens.toLocaleString()} tokens (${total.chars.toLocaleString()} characters). <span class="vtm-forge-quiet">Most current models handle 20,000+ tokens comfortably.</span></div>
      <div class="vtm-forge-mem-list">${sections.map((s, i) => `<details class="vtm-forge-mem-section ${s.enabled ? '' : 'off'}" data-id="${s.id}" ${openId === s.id ? 'open' : ''}>
        <summary><span>${esc(s.title)}</span><small>${measure(s.text).chars.toLocaleString()} chars${s.enabled ? '' : ' · off'}${s.text.trim() ? '' : ' · empty'}</small></summary>
        <div class="vtm-forge-row"><input type="text" data-f="title" value="${esc(s.title)}" placeholder="Section title"><label class="vtm-forge-check"><input type="checkbox" data-f="enabled" ${s.enabled ? 'checked' : ''}> Send</label>
          <button type="button" data-act="up" ${i === 0 ? 'disabled' : ''} title="Move up"><i class="fa-solid fa-arrow-up"></i></button><button type="button" data-act="down" ${i === sections.length - 1 ? 'disabled' : ''} title="Move down"><i class="fa-solid fa-arrow-down"></i></button><button type="button" data-act="delete" title="Delete this section"><i class="fa-solid fa-trash"></i></button></div>
        <textarea data-f="text" rows="10" placeholder="${esc(s.hint)}">${esc(s.text)}</textarea>
      </details>`).join('')}</div>
      <div class="vtm-forge-row"><button type="button" data-act="add" ${busy ? 'disabled' : ''}><i class="fa-solid fa-plus"></i> Add a section</button><button type="button" data-act="open-journal" title="Edit the same text in Foundry's journal"><i class="fa-solid fa-book-open"></i> Open the journal</button>
        <label class="vtm-forge-filepick ${busy ? 'disabled' : ''}" title="Each file becomes its own new section (full text, not summarized), so it's sent with every request and you can trim, retitle or switch it off like any other section"><i class="fa-solid fa-file-pdf"></i> Add a Recap (PDF or text)<input type="file" data-act="upload-recap" accept=".pdf,.txt,.md,.markdown" multiple ${busy ? 'disabled' : ''}></label></div>
      <div class="vtm-forge-row">
        ${coteriesAvailable()
          ? `<label class="vtm-forge-check" title="Adds every coterie's Domain & Politics (sect, territory, haven, threats, resources) to the memory, as it stands now"><input type="checkbox" data-s="coteries" ${settings.coteries ? 'checked' : ''}> Include my Coteries' domains and politics</label>`
          : '<span class="vtm-forge-quiet">Enable the Coteries module to also send each coterie\'s domain and politics.</span>'}
        <label class="vtm-forge-check">Limit <input type="number" data-s="maxChars" min="4000" step="4000" value="${settings.maxChars}"> characters</label></div>
      ${busy ? '<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> Reading…</p>' : ''}
      ${note ? `<p class="vtm-forge-hint">${esc(note)}</p>` : ''}
    </div>`
    bind()
  }

  const refreshSize = () => {
    total = measure(getContext())
    onChange?.()
  }

  const bind = () => {
    host.querySelectorAll('.vtm-forge-mem-section').forEach(sec => {
      const id = sec.dataset.id
      sec.addEventListener('toggle', () => {
        if (sec.open) openId = id
        else if (openId === id) openId = null
      })
      sec.querySelectorAll('[data-f]').forEach(input => {
        input.addEventListener('change', async () => {
          const f = input.dataset.f
          await updateSection(id, { [f]: f === 'enabled' ? input.checked : input.value })
          note = 'Saved.'
          refreshSize()
          draw()
        })
      })
      sec.querySelector('[data-act="up"]').addEventListener('click', async () => { await moveSection(id, -1); draw() })
      sec.querySelector('[data-act="down"]').addEventListener('click', async () => { await moveSection(id, 1); draw() })
      sec.querySelector('[data-act="delete"]').addEventListener('click', async () => {
        if (!confirm(game.i18n.localize(`${MODULE_ID}.ConfirmDeleteSection`))) return
        await removeSection(id)
        refreshSize()
        draw()
      })
    })
    host.querySelector('[data-act="add"]').addEventListener('click', async () => {
      const page = await addSection()
      openId = page.id
      draw()
    })
    host.querySelector('[data-act="open-journal"]').addEventListener('click', () => findJournal()?.sheet.render(true))
    host.querySelector('[data-act="upload-recap"]').addEventListener('change', async e => {
      const files = [...e.target.files]
      e.target.value = ''
      if (!files.length) return
      busy = true
      note = ''
      draw()
      const { added, failed } = await addSectionsFromFiles(files)
      busy = false
      if (added.length) openId = added.at(-1).id
      refreshSize()
      note = [
        added.length ? `Added ${added.map(p => `"${p.name}"`).join(', ')} as new section${added.length === 1 ? '' : 's'} — full text, not summarized. Trim, retitle or switch any of them off below.` : '',
        failed.length ? `Couldn't read: ${failed.map(f => `"${f.name}" (${f.reason})`).join(', ')}.` : ''
      ].filter(Boolean).join(' ')
      draw()
    })
    host.querySelectorAll('[data-s]').forEach(input =>
      input.addEventListener('change', async () => {
        const key = input.dataset.s
        await setSettings({ [key]: key === 'coteries' ? input.checked : Math.max(4000, Math.floor(Number(input.value)) || DEFAULT_MAX_CHARS) })
        note = 'Saved.'
        refreshSize()
        draw()
      })
    )
  }

  draw()
}
