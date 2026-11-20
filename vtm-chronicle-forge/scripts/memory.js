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
import { composeMemory } from './retrieval.js'
import { LORE_DEFAULTS, RULES_DEFAULTS, getLore, getRules, loreJournals, rulesAvailable } from './libraries.js'
import { historyContext, ensureHistory, findHistory, historySettings, setHistorySettings, getRecaps, getDigest, setDigest, addRecap, addRecapsFromFiles, updateRecap, removeRecap, moveRecap, writeDigest } from './history.js'
import { isConfigured } from './ai.js'
import { castContext, castOfWorld, setCastFlags, findCastJournal, syncCastJournal } from './cast-world.js'
import { CAST_DEFAULTS, STANCES } from './world-cast.js'
import { registerContext, threadsContext } from './register-world.js'
import { THREAD_DEFAULTS } from './threads.js'
import { REGISTER_DEFAULTS } from './register.js'
import { healthCheck } from './health-world.js'
import { healthSummary } from './health.js'
import { parseImport, importKind, cleanTitle, titleKey, sectionsToMarkdown } from './memory-import.js'

const MARKER = 'isMemory'
const MARKDOWN = globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2

export const DEFAULT_MAX_CHARS = 80000
/** In lean mode, how much of the non-Always sections a request may carry. */
export const DEFAULT_LEAN_CHARS = 12000
/** Sections sent whole with every request unless the GM unticks Always. */
export const DEFAULT_ALWAYS = ['Chronicle overview', 'Rules for the AI']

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
      always: p.getFlag(MODULE_ID, 'always') ?? DEFAULT_ALWAYS.includes(p.name),
      hint: DEFAULT_SECTIONS.find(s => s.title === p.name)?.hint ?? ''
    }))
}

export function getSettings () {
  const j = findJournal()
  const f = key => j?.getFlag(MODULE_ID, key)
  return {
    coteries: f('coteries') !== false,
    maxChars: Number(f('maxChars')) || DEFAULT_MAX_CHARS,
    // 'lean': Always sections whole plus what bears on the request; 'full': every section, as before 0.25.0
    mode: f('mode') === 'full' ? 'full' : 'lean',
    leanChars: Number(f('leanChars')) || DEFAULT_LEAN_CHARS,
    lore: { ...LORE_DEFAULTS, off: [], on: [], ...(f('lore') ?? {}) },
    rules: { ...RULES_DEFAULTS, ...(f('rules') ?? {}) },
    cast: { ...CAST_DEFAULTS, ...(f('cast') ?? {}) },
    register: { ...REGISTER_DEFAULTS, ...(f('register') ?? {}) },
    threads: { use: true, ...THREAD_DEFAULTS, ...(f('threads') ?? {}) }
  }
}

export async function setSettings (patch) {
  const j = await ensureJournal()
  // An object setting (lore, rules) is replaced whole, so a journal taken off a list stays off
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) await j.unsetFlag(MODULE_ID, k)
    await j.setFlag(MODULE_ID, k, v)
  }
}

export async function updateSection (id, { title, text, enabled, always }) {
  const page = findJournal()?.pages.get(id)
  if (!page) return
  const update = {}
  if (title !== undefined && title !== page.name) update.name = title
  if (text !== undefined) update.text = { format: MARKDOWN, markdown: text, content: '' }
  if (enabled !== undefined) update[`flags.${MODULE_ID}.enabled`] = enabled
  if (always !== undefined) update[`flags.${MODULE_ID}.always`] = always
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

/**
 * Write imported sections (from memory-import.js) into the Memory.
 * sameTitle decides what happens when a title is already there: 'append' adds the text to the end
 * of that section, 'replace' swaps its text, 'new' adds a second section beside it. Text that is
 * already in the section word for word is skipped, so importing the same file twice changes nothing.
 * Several imported sections with one title are joined into one section.
 */
export async function importSections (items, { sameTitle = 'append' } = {}) {
  const byKey = new Map(getSections().map(s => [titleKey(s.title), s]))
  const touched = new Set()
  const result = { added: [], replaced: [], appended: [], unchanged: [] }
  for (const item of items) {
    const title = cleanTitle(item.title) || 'Imported notes'
    const text = String(item.text ?? '').trim()
    const flags = {}
    if (typeof item.always === 'boolean') flags.always = item.always
    if (typeof item.enabled === 'boolean') flags.enabled = item.enabled
    const match = sameTitle === 'new' && !touched.has(byKey.get(titleKey(title))?.id) ? null : byKey.get(titleKey(title))
    if (!match) {
      const page = await addSection(title)
      await updateSection(page.id, { text, ...flags })
      byKey.set(titleKey(title), { id: page.id, title, text })
      touched.add(page.id)
      result.added.push(title)
      continue
    }
    const replace = sameTitle === 'replace' && !touched.has(match.id)
    if (!replace && text && match.text.includes(text)) { result.unchanged.push(match.title); continue }
    const merged = replace ? text : [match.text.trim(), text].filter(Boolean).join('\n\n')
    await updateSection(match.id, { text: merged, ...flags })
    match.text = merged
    if (!touched.has(match.id)) result[replace ? 'replaced' : 'appended'].push(match.title)
    touched.add(match.id)
  }
  return result
}

/** The whole Memory as one Markdown file ("# Title" per section), which Import reads back. */
export function exportMemoryMarkdown () {
  const save = foundry.utils.saveDataToFile ?? globalThis.saveDataToFile
  const world = String(game.world?.id ?? 'chronicle').replace(/[^\w-]+/g, '-')
  save(sectionsToMarkdown(getSections()), 'text/markdown', `${world}-memory-${new Date().toISOString().slice(0, 10)}.md`)
}

/** Move a Memory section (an old recap, usually) into the Chronicle History as the latest session. */
export async function moveSectionToHistory (id) {
  const s = getSections().find(x => x.id === id)
  if (!s) return null
  const page = await addRecap({ title: s.title, text: s.text, source: 'memory' })
  await removeSection(id)
  return page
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

/** The sections a request can draw on: the enabled ones, and the Coteries feed as one more (after the Always ones). */
function contextSections () {
  const { coteries } = getSettings()
  const sections = getSections().filter(s => s.enabled && s.text.trim())
  if (coteries) {
    const block = formatCoteriesContext(gatherCoteries())
    if (block) {
      const at = sections.filter(s => s.always).length
      sections.splice(at, 0, { id: 'coteries', title: 'Coteries and domains (from the Coteries module)', text: block, always: false })
    }
  }
  return sections
}

/**
 * The Chronicle Memory as one text ("" for players or when empty).
 * With no arguments: everything, whole sections only, up to the Limit (what didn't fit is named,
 * never cut mid-way). With { request }: in lean mode (the Memory tab's default), the Always sections
 * whole plus the paragraphs of the others that bear on the request.
 */
export function getContext ({ request = '', mode } = {}) {
  if (!game.user.isGM) return ''
  const settings = getSettings()
  return composeMemory(contextSections(), { request, mode: mode ?? (request ? settings.mode : 'full'), leanChars: settings.leanChars, maxChars: settings.maxChars }).text
}

/**
 * Everything a request should be sent from the GM's own material: the memory (lean or full),
 * the Lore library's passages from your journals, and the Rules library's from the Chronicle Library.
 * `request` is what the request is about (the GM's words, the place, the type of thing made).
 * `skip` (a Set of passage keys) leaves out passages already sent in this conversation; the keys
 * of what was sent this time come back in `keys`.
 */
export async function gatherContext ({ request = '', skip, followUp = false, present = [], pressures = false } = {}) {
  if (!game.user.isGM) return { memory: '', story: '', past: '', cast: '', register: '', threads: '', pressures: '', lore: '', rules: '', keys: [], stats: null }
  const settings = getSettings()
  const mem = composeMemory(contextSections(), { request, mode: settings.mode, leanChars: settings.leanChars, maxChars: settings.maxChars, skip: skip ?? new Set(), followUp })
  const history = historyContext(request, { skip, followUp })
  const cast = castContext(request, settings.cast, { present, skip, followUp })
  const threads = threadsContext(request, settings.threads, { skip, pressures })
  const register = registerContext(request, settings.register, { castPicked: cast.picked.map(p => p.name), skip, followUp })
  const lore = getLore(request, settings.lore, { skip })
  let rules = { text: '', picks: [] }
  try { rules = await getRules(request, settings.rules, { skip }) } catch (err) { console.warn(`${MODULE_ID} | Rules library`, err) }
  return {
    memory: mem.text,
    story: history.story,
    past: history.passages,
    cast: cast.text,
    register: register.text,
    threads: threads.text,
    pressures: threads.pressures,
    lore: lore.text,
    rules: rules.text,
    keys: [...mem.keys, ...history.keys, ...cast.keys, ...register.keys, ...threads.keys, ...[...lore.picks, ...rules.picks].map(p => p.key)],
    stats: { mode: mem.mode, sections: mem.sent, of: mem.of, memoryChars: mem.text.length, storyChars: history.story.length, past: history.picks, cast: cast.picked, orgs: register.picked, boons: register.boons, threads: threads.open + threads.dormant, pressures: !!threads.pressures, lore: lore.picks, rules: rules.picks }
  }
}

/** How big the memory is, for the editor (about four characters to a token). */
export function measure (text) {
  return { chars: text.length, tokens: Math.round(text.length / 4) }
}

// -------------------------------------------------------------------- editor

const KIND_LABEL = { lore: 'Forge Lore', profile: 'Forge profile', session: 'Wrapped session', 'session-plan': 'Session not yet run', module: 'Suite module record', journal: 'Journal' }

/** The Memory editor: fills `host` with the section list and the libraries. Edits are saved as you leave a box. */
export async function mountMemoryEditor (host, { onChange } = {}) {
  await ensureJournal()
  let note = ''
  let openId = null
  let busy = false
  let trial = { request: '', result: null, busy: false }
  let libOpen = { health: false, history: false, cast: false, lore: false, rules: false, trial: false, story: false }
  let digestBusy = ''
  // The Import panel: null when closed; items is the preview once read
  let imp = null
  await ensureHistory()

  const sizes = () => {
    const sections = contextSections()
    const always = sections.filter(s => s.always)
    const chars = list => list.reduce((n, s) => n + s.text.length + s.title.length + 4, 0)
    const size = n => ({ chars: n, tokens: Math.round(n / 4) })
    return { always: size(chars(always)), all: size(chars(sections)), alwaysCount: always.length, count: sections.length }
  }

  const historyPanel = () => {
    const hs = historySettings()
    const recaps = getRecaps()
    const digest = getDigest()
    const live = recaps.filter(r => r.enabled && r.text.trim())
    const stale = live.filter(r => !r.notesFresh || r.at > hs.digestAt).length
    const state = !live.length ? 'no recaps yet'
      : !digest.trim() ? 'story so far not written yet'
        : stale ? `story so far is missing ${stale} session${stale === 1 ? '' : 's'}`
          : 'story so far up to date'
    return `<details class="vtm-forge-mem-section vtm-forge-lib" data-lib="history" ${libOpen.history ? 'open' : ''}>
        <summary><span><i class="fa-solid fa-book"></i> Chronicle History: session recaps</span><small>${recaps.length} recap${recaps.length === 1 ? '' : 's'} · ${state}</small></summary>
        <p class="vtm-forge-hint">Your session recaps, one page each, in the order they happened, kept apart from the memory in the journal <em>VtM Chronicle History (GM only)</em>. Every request gets <strong>the story so far</strong> (its "Where things stand now" and the latest part of the story that fits) and the passages of past sessions that bear on it. The Session tab's wrap-up saves here too.</p>
        <div class="vtm-forge-row">
          <label class="vtm-forge-check"><input type="checkbox" data-h="use" ${hs.use ? 'checked' : ''}> Send the history</label>
          <label class="vtm-forge-check" title="How much of the story so far one request may carry">Story up to <input type="number" data-h="digestChars" min="1000" step="1000" value="${hs.digestChars}"> chars</label>
          <label class="vtm-forge-check">Past-session passages <input type="number" data-h="passages" min="0" max="12" step="1" value="${hs.passages}"></label>
          <label class="vtm-forge-check">up to <input type="number" data-h="maxChars" min="1000" step="1000" value="${hs.maxChars}"> chars</label></div>
        <ul class="vtm-forge-lib-list">${recaps.map((r, i) => `<li class="${r.enabled ? 'on' : ''}" data-recap="${r.id}"><label class="vtm-forge-check"><input type="checkbox" data-rf="enabled" ${r.enabled ? 'checked' : ''}> ${esc(r.title)}</label><small>${r.text.length.toLocaleString()} chars${r.enabled && !(r.notesFresh && r.at <= hs.digestAt) && digest.trim() ? ' · not in the story yet' : ''}</small>
          <span class="vtm-forge-lib-actions"><button type="button" data-ract="up" ${i === 0 ? 'disabled' : ''} title="Earlier"><i class="fa-solid fa-arrow-up"></i></button><button type="button" data-ract="down" ${i === recaps.length - 1 ? 'disabled' : ''} title="Later"><i class="fa-solid fa-arrow-down"></i></button><button type="button" data-ract="delete" title="Delete this recap"><i class="fa-solid fa-trash"></i></button></span></li>`).join('') || '<li class="vtm-forge-quiet">No recaps yet. Add your recap files, wrap up a session in the Session tab, or move old recap sections here with their <i class="fa-solid fa-book"></i> button.</li>'}</ul>
        <div class="vtm-forge-row">
          <label class="vtm-forge-filepick ${busy || digestBusy ? 'disabled' : ''}" title="Each file becomes one session, in filename order (Session 01, Session 02...). A recap with the same name as one already here replaces it."><i class="fa-solid fa-file-pdf"></i> Add recap files (PDF or text)<input type="file" data-act="upload-recap" accept=".pdf,.txt,.md,.markdown" multiple ${busy || digestBusy ? 'disabled' : ''}></label>
          <button type="button" class="vtm-forge-primary" data-act="write-digest" ${!live.length || digestBusy || !isConfigured() ? 'disabled' : ''} title="${isConfigured() ? 'The AI reads each new recap, then writes the story in stretches of a few sessions and Where things stand now. Recaps already read are not read again.' : 'Set up the AI connection first'}"><i class="fa-solid fa-feather"></i> ${digest.trim() ? 'Update the story so far' : 'Write the story so far'}</button>
          <button type="button" data-act="open-history" title="Open the Chronicle History journal"><i class="fa-solid fa-book-open"></i></button></div>
        ${digestBusy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(digestBusy)}</p>` : ''}
        <details class="vtm-forge-mem-section" data-lib="story" ${libOpen.story ? 'open' : ''}><summary><span>The story so far</span><small>${digest.length.toLocaleString()} chars${hs.digestAt ? ` · written ${new Date(hs.digestAt).toLocaleDateString()}` : ''}</small></summary>
          <textarea data-act="digest-text" rows="14" placeholder="Written by the AI from your recaps, or by you. Keep a '## Where things stand now' part first: it is always sent.">${esc(digest)}</textarea></details>
      </details>`
  }

  // 0.32.0: one look at what has gone stale or loose
  const HEALTH_ICON = { problem: 'fa-circle-xmark', stale: 'fa-clock-rotate-left', tip: 'fa-lightbulb', ok: 'fa-circle-check' }
  const WHERE = { connection: 'Connection', memory: 'Memory', register: 'Register', session: 'Session' }
  const healthPanel = () => {
    let findings = []
    try { findings = healthCheck() } catch (err) { console.warn(`${MODULE_ID} | health check`, err) }
    const bad = findings.some(x => x.level === 'problem')
    return `<details class="vtm-forge-mem-section vtm-forge-lib vtm-forge-health" data-lib="health" ${libOpen.health ? 'open' : ''}>
        <summary><span><i class="fa-solid fa-stethoscope"></i> Health check</span><small class="${bad ? 'bad' : ''}">${esc(healthSummary(findings))}</small></summary>
        <p class="vtm-forge-hint">What has gone stale or loose in what the Forge keeps: the connection and libraries, the memory, the cast, the Register, boons, the History and your sessions. Checking changes nothing.</p>
        <ul class="vtm-forge-health-list">${findings.map(x => `<li class="${x.level}"><i class="fa-solid ${HEALTH_ICON[x.level]}"></i> <strong>${esc(x.area)}</strong> ${esc(x.text)}${x.where && WHERE[x.where] ? ` <small>(${WHERE[x.where]} tab)</small>` : ''}</li>`).join('') || '<li class="ok">Nothing to check yet.</li>'}</ul>
        <div class="vtm-forge-row"><button type="button" data-act="health-recheck"><i class="fa-solid fa-rotate"></i> Check again</button></div>
      </details>`
  }

  const castPanel = () => {
    const cs = getSettings().cast
    let people = []
    try { people = castOfWorld({ all: true }).filter(e => !e.pc) } catch (err) { console.warn(`${MODULE_ID} | cast`, err) }
    const hidden = id => !!game.actors.get(id)?.getFlag(MODULE_ID, 'castHidden')
    const sent = people.filter(e => !hidden(e.id)).length
    const from = { gm: 'set here', sheet: 'from the sheet or coterie', journal: 'from a lore journal' }
    return `<details class="vtm-forge-mem-section vtm-forge-lib" data-lib="cast" ${libOpen.cast ? 'open' : ''}>
        <summary><span><i class="fa-solid fa-users"></i> Cast: the people of the chronicle</span><small>${cs.use ? `${sent} of ${people.length} people` : 'off'}</small></summary>
        <p class="vtm-forge-hint">Everyone with a story among your actors, one line each (what they are, where, how they stand with the coterie). A request gets the people it names, those of the place or coterie it names, and for the Co-GM those on the scene you're looking at, with the parts of their own sheets (GM notes too) that bear on it. Everyone else goes as names only, so the AI ties new characters to them instead of inventing near-copies. The journal <em>VtM Chronicle Cast (GM only)</em> lists them by place for you, rebuilt as the sheets change.</p>
        <div class="vtm-forge-row">
          <label class="vtm-forge-check"><input type="checkbox" data-c="use" ${cs.use ? 'checked' : ''}> Send the cast</label>
          <label class="vtm-forge-check">People per request <input type="number" data-c="max" min="1" max="40" step="1" value="${cs.max}"></label>
          <label class="vtm-forge-check" title="How much of their sheets one request may carry">Their sheets up to <input type="number" data-c="budget" min="0" step="1000" value="${cs.budget}"> chars</label>
          <label class="vtm-forge-check" title="The names-only list of everyone else; 0 leaves it out">Names list up to <input type="number" data-c="roster" min="0" step="500" value="${cs.roster}"> chars</label></div>
        <ul class="vtm-forge-lib-list vtm-forge-cast-list">${people.map(e => `<li class="${hidden(e.id) ? '' : 'on'}" data-cast="${e.id}">
          <label class="vtm-forge-check" title="Send this person when a request bears on them"><input type="checkbox" data-cf="send" ${hidden(e.id) ? '' : 'checked'}> ${esc(e.name)}</label><small>${esc(e.what)}</small>
          <span class="vtm-forge-cast-edit"><input type="text" data-cf="castPlace" value="${esc(game.actors.get(e.id)?.getFlag(MODULE_ID, 'castPlace') ?? '')}" placeholder="${esc(e.place ? `${e.place} (${from[e.placeFrom] ?? 'found'})` : 'Where (place or coterie)')}">
          <select data-cf="stance" title="How they stand with the coterie">${['', ...STANCES].map(o => `<option value="${o}" ${(game.actors.get(e.id)?.getFlag(MODULE_ID, 'stance') ?? '') === o ? 'selected' : ''}>${o ? o[0].toUpperCase() + o.slice(1) : e.stance && !game.actors.get(e.id)?.getFlag(MODULE_ID, 'stance') ? `Stance (token: ${e.stance})` : 'Stance'}</option>`).join('')}</select></span></li>`).join('') || '<li class="vtm-forge-quiet">No one yet. Characters made in the Create and Book Profile tabs join the cast, and so does any actor with a biography or GM notes.</li>'}</ul>
        <div class="vtm-forge-row">
          <button type="button" data-act="cast-rebuild" title="Rebuild the Cast journal from the sheets now"><i class="fa-solid fa-rotate"></i> Rebuild the Cast journal</button>
          <button type="button" data-act="open-cast" ${findCastJournal() ? '' : 'disabled'} title="Open the Cast journal"><i class="fa-solid fa-book-open"></i></button></div>
      </details>`
  }

  const SAME_TITLE = { append: 'Add to the end of it', replace: 'Replace its text', new: 'Keep both (add a new section)' }
  const importPanel = () => {
    if (!imp) return ''
    const head = `<summary><span><i class="fa-solid fa-file-import"></i> Import into the memory</span><small>${imp.items ? `${imp.items.filter(x => x.on).length} of ${imp.items.length} section${imp.items.length === 1 ? '' : 's'} ticked` : 'paste text or add files'}</small></summary>`
    if (!imp.items) {
      return `<details class="vtm-forge-mem-section vtm-forge-lib vtm-forge-import" data-imp-panel open>${head}
        <p class="vtm-forge-hint">Paste your notes or add files: Markdown, text, JSON, HTML or PDF. Each heading (<code># Places and domains</code>) becomes a section; a heading that matches a section you have adds to it. You see every section before anything is saved.</p>
        <textarea data-imp="text" rows="8" placeholder="# Places and domains&#10;Who holds the Strip, Fremont and the Arts District...&#10;&#10;# Key people and coteries&#10;...">${esc(imp.text)}</textarea>
        <div class="vtm-forge-row">
          <label class="vtm-forge-filepick ${busy ? 'disabled' : ''}" title="Pick one or several files; each is read on its own"><i class="fa-solid fa-file-lines"></i> ${imp.files.length ? 'Change files' : 'Add files'}<input type="file" data-imp="files" accept=".md,.markdown,.txt,.json,.html,.htm,.pdf" multiple ${busy ? 'disabled' : ''}></label>
          ${imp.files.length ? `<span class="vtm-forge-import-files">${imp.files.map(f => esc(f.name)).join(', ')} <button type="button" data-imp-act="clear-files" title="Remove these files"><i class="fa-solid fa-xmark"></i></button></span>` : ''}
          <label class="vtm-forge-check" title="Off: each file (or the pasted text) becomes one section, headings and all"><input type="checkbox" data-imp="split" ${imp.split ? 'checked' : ''}> Split at headings</label>
        </div>
        <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-imp-act="preview" ${busy || (!imp.text.trim() && !imp.files.length) ? 'disabled' : ''}><i class="fa-solid fa-eye"></i> Preview</button><button type="button" data-imp-act="cancel">Cancel</button></div>
      </details>`
    }
    const byKey = new Map(getSections().map(s => [titleKey(s.title), s]))
    const plan = it => {
      const m = byKey.get(titleKey(it.title))
      if (!m || imp.sameTitle === 'new') return 'new section'
      if (imp.sameTitle === 'replace') return `replaces "${m.title}"`
      return it.text && m.text.includes(it.text) ? `already in "${m.title}", skipped` : `adds to the end of "${m.title}"`
    }
    const on = imp.items.filter(x => x.on).length
    return `<details class="vtm-forge-mem-section vtm-forge-lib vtm-forge-import" data-imp-panel open>${head}
      <div class="vtm-forge-row"><label class="vtm-forge-check">When a title is already in the memory <select data-imp="same">${Object.entries(SAME_TITLE).map(([k, v]) => `<option value="${k}" ${imp.sameTitle === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <ul class="vtm-forge-lib-list vtm-forge-import-list">${imp.items.map((it, i) => `<li class="${it.on ? 'on' : ''}" title="${esc(it.text.slice(0, 400))}${it.text.length > 400 ? '…' : ''}">
        <input type="checkbox" data-imp-on="${i}" ${it.on ? 'checked' : ''}>
        <input type="text" data-imp-title="${i}" value="${esc(it.title)}">
        <small>${it.text.length.toLocaleString()} chars · ${esc(plan(it))}</small></li>`).join('')}</ul>
      ${imp.failed?.length ? `<p class="vtm-forge-hint">Couldn't read: ${imp.failed.map(f => `"${esc(f.name)}" (${esc(f.reason)})`).join(', ')}.</p>` : ''}
      <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-imp-act="apply" ${busy || !on ? 'disabled' : ''}><i class="fa-solid fa-file-import"></i> Import ${on} section${on === 1 ? '' : 's'}</button><button type="button" data-imp-act="back"><i class="fa-solid fa-arrow-left"></i> Back</button><button type="button" data-imp-act="cancel">Cancel</button></div>
    </details>`
  }

  const draw = () => {
    const sections = getSections()
    const settings = getSettings()
    const z = sizes()
    const lean = settings.mode === 'lean'
    const journals = loreJournals(settings.lore)
    const inLib = journals.filter(j => j.on)
    host.innerHTML = `<div class="vtm-forge-mem">
      <p class="vtm-forge-hint">Your chronicle's memory, only ever read in your browser. ${lean
        ? 'Each request gets the sections ticked <strong>Always</strong> whole, plus only the paragraphs of the other sections that bear on it, so you can write as much as you like without every request growing.'
        : 'Each request gets every section that is switched on, whole, up to the limit.'}</p>
      <div class="vtm-forge-mem-size"><strong>Memory:</strong> ${z.count} section${z.count === 1 ? '' : 's'}, about ${z.all.tokens.toLocaleString()} tokens in all.
        ${lean ? `<strong>Always sent:</strong> ${z.alwaysCount} section${z.alwaysCount === 1 ? '' : 's'}, about ${z.always.tokens.toLocaleString()} tokens; a request adds at most about ${Math.round(settings.leanChars / 4).toLocaleString()} more from the rest.` : `<span class="vtm-forge-quiet">Sections that don't fit the limit are left out whole and named, never cut off partway.</span>`}</div>
      <div class="vtm-forge-row">
        <label class="vtm-forge-check" title="What bears on each request: Always sections whole plus the matching paragraphs of the rest. Everything: every section whole (how the Forge worked before 0.25.0).">Send <select data-s="mode"><option value="lean" ${lean ? 'selected' : ''}>What bears on each request</option><option value="full" ${lean ? '' : 'selected'}>Everything</option></select></label>
        ${lean
          ? `<label class="vtm-forge-check" title="How much of the non-Always sections one request may carry">Up to <input type="number" data-s="leanChars" min="2000" step="2000" value="${settings.leanChars}"> characters from the rest</label>`
          : `<label class="vtm-forge-check">Limit <input type="number" data-s="maxChars" min="4000" step="4000" value="${settings.maxChars}"> characters</label>`}
      </div>
      <div class="vtm-forge-mem-list">${sections.map((s, i) => `<details class="vtm-forge-mem-section ${s.enabled ? '' : 'off'}" data-id="${s.id}" ${openId === s.id ? 'open' : ''}>
        <summary><span>${esc(s.title)}</span><small>${measure(s.text).chars.toLocaleString()} chars${s.enabled ? (lean && s.always ? ' · always' : '') : ' · off'}${s.text.trim() ? '' : ' · empty'}</small></summary>
        <div class="vtm-forge-row"><input type="text" data-f="title" value="${esc(s.title)}" placeholder="Section title"><label class="vtm-forge-check"><input type="checkbox" data-f="enabled" ${s.enabled ? 'checked' : ''}> Send</label>
          <label class="vtm-forge-check" title="Send this section whole with every request (in 'What bears on each request' mode). Good for the overview, tone and your rules for the AI."><input type="checkbox" data-f="always" ${s.always ? 'checked' : ''} ${lean ? '' : 'disabled'}> Always</label>
          <button type="button" data-act="up" ${i === 0 ? 'disabled' : ''} title="Move up"><i class="fa-solid fa-arrow-up"></i></button><button type="button" data-act="down" ${i === sections.length - 1 ? 'disabled' : ''} title="Move down"><i class="fa-solid fa-arrow-down"></i></button>${DEFAULT_SECTIONS.some(d => d.title === s.title) ? '' : '<button type="button" data-act="to-history" title="Move this section to the Chronicle History as a session recap (for recaps added before 0.26.0)"><i class="fa-solid fa-book"></i></button>'}<button type="button" data-act="delete" title="Delete this section"><i class="fa-solid fa-trash"></i></button></div>
        <textarea data-f="text" rows="10" placeholder="${esc(s.hint)}">${esc(s.text)}</textarea>
      </details>`).join('')}</div>
      <div class="vtm-forge-row"><button type="button" data-act="add" ${busy ? 'disabled' : ''}><i class="fa-solid fa-plus"></i> Add a section</button><button type="button" data-act="import" ${busy || imp ? 'disabled' : ''} title="Bring in notes from pasted text or Markdown, text, JSON, HTML or PDF files, split at their headings"><i class="fa-solid fa-file-import"></i> Import</button><button type="button" data-act="export" title="Save every section as one Markdown file (Import reads it back)"><i class="fa-solid fa-file-export"></i> Export</button><button type="button" data-act="open-journal" title="Edit the same text in Foundry's journal"><i class="fa-solid fa-book-open"></i> Open the journal</button></div>
      ${importPanel()}
      <div class="vtm-forge-row">
        ${coteriesAvailable()
          ? `<label class="vtm-forge-check" title="Adds every coterie's Domain & Politics (sect, territory, haven, threats, resources), as it stands now"><input type="checkbox" data-s="coteries" ${settings.coteries ? 'checked' : ''}> Include my Coteries' domains and politics</label>`
          : '<span class="vtm-forge-quiet">Enable the Coteries module to also send each coterie\'s domain and politics.</span>'}</div>

      ${healthPanel()}

      ${historyPanel()}

      ${castPanel()}

      <details class="vtm-forge-mem-section vtm-forge-lib" data-lib="lore" ${libOpen.lore ? 'open' : ''}>
        <summary><span><i class="fa-solid fa-books"></i> Lore library: your journals</span><small>${inLib.length} journal${inLib.length === 1 ? '' : 's'} in · ${settings.lore.passages > 0 ? `${settings.lore.passages} passages, ${Number(settings.lore.maxChars).toLocaleString()} chars a request` : 'off'}</small></summary>
        <p class="vtm-forge-hint">Your journals are too long to send whole, so each request gets the passages of them that bear on it. In by default: every journal of ${Number(settings.lore.minChars).toLocaleString()} characters or more, and the Lore journals, book profiles and wrapped-up sessions the Forge writes. Sessions not yet run and the other suite modules' own records are never sent.</p>
        <div class="vtm-forge-row">
          <label class="vtm-forge-check">Passages per request <input type="number" data-l="passages" min="0" max="20" step="1" value="${settings.lore.passages}"></label>
          <label class="vtm-forge-check">Up to <input type="number" data-l="maxChars" min="1000" step="1000" value="${settings.lore.maxChars}"> characters</label>
          <span class="vtm-forge-quiet">0 passages switches it off.</span></div>
        <ul class="vtm-forge-lib-list">${journals.map(j => `<li class="${j.on ? 'on' : ''}"><label class="vtm-forge-check" ${j.eligible ? '' : 'title="Never sent: a session that has not happened yet, or another suite module\'s own record"'}><input type="checkbox" data-j="${j.id}" ${j.on ? 'checked' : ''} ${j.eligible ? '' : 'disabled'}> ${esc(j.name)}</label><small>${KIND_LABEL[j.kind] ?? 'Journal'} · ${j.chars.toLocaleString()} chars</small></li>`).join('') || '<li class="vtm-forge-quiet">No journals in this world yet.</li>'}</ul>
      </details>

      <details class="vtm-forge-mem-section vtm-forge-lib" data-lib="rules" ${libOpen.rules ? 'open' : ''}>
        <summary><span><i class="fa-solid fa-scale-balanced"></i> Rules library: Chronicle Library</span><small>${rulesAvailable() ? (settings.rules.enabled ? `${settings.rules.passages} entries, ${Number(settings.rules.maxChars).toLocaleString()} chars a request` : 'off') : 'not installed'}</small></summary>
        <p class="vtm-forge-hint">Real entries from your Chronicle Library compendiums (Disciplines, merits and flaws, clans, predator types, gear, the rules reference) that bear on a request, so a new power is calibrated against real ones at its level and the Co-GM answers rules questions from your own reference. The AI is told never to copy their wording. Read in your browser only.</p>
        ${rulesAvailable()
          ? `<div class="vtm-forge-row"><label class="vtm-forge-check"><input type="checkbox" data-r="enabled" ${settings.rules.enabled ? 'checked' : ''}> Send rules entries</label>
            <label class="vtm-forge-check">Entries per request <input type="number" data-r="passages" min="1" max="10" step="1" value="${settings.rules.passages}"></label>
            <label class="vtm-forge-check">Up to <input type="number" data-r="maxChars" min="1000" step="500" value="${settings.rules.maxChars}"> characters</label></div>`
          : '<p class="vtm-forge-quiet">Turn on the Chronicle Library module to use it.</p>'}
      </details>

      <details class="vtm-forge-mem-section vtm-forge-lib" data-lib="trial" ${libOpen.trial ? 'open' : ''}>
        <summary><span><i class="fa-solid fa-flask"></i> Try a request</span><small>see exactly what would be sent</small></summary>
        <div class="vtm-forge-row"><input type="text" data-t="request" value="${esc(trial.request)}" placeholder="e.g. a Nosferatu information broker who works the Rack"><button type="button" data-act="try" ${trial.busy ? 'disabled' : ''}><i class="fa-solid fa-magnifying-glass"></i> Try</button></div>
        ${trial.busy ? '<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> Reading the libraries…</p>' : ''}
        ${trial.result ? `<p class="vtm-forge-hint">${esc(trial.result.summary)}</p><pre class="vtm-forge-trial">${esc(trial.result.text)}</pre>` : ''}
      </details>
      ${busy ? '<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> Reading…</p>' : ''}
      ${note ? `<p class="vtm-forge-hint">${esc(note)}</p>` : ''}
    </div>`
    bind()
  }

  const changed = () => onChange?.()

  /** Read the pasted text and the picked files into the preview list. */
  const readImport = async () => {
    const items = []
    const failed = []
    try {
      if (imp.text.trim()) items.push(...parseImport(imp.text, { split: imp.split }))
    } catch (err) { failed.push({ name: 'pasted text', reason: err.message }) }
    for (const file of imp.files) {
      try {
        const kind = importKind(file.name)
        const text = kind === 'pdf' ? await pdfText(file) : await file.text()
        const got = parseImport(text, { kind: kind === 'pdf' ? 'text' : kind, name: file.name, split: imp.split })
        if (!got.length) failed.push({ name: file.name, reason: kind === 'pdf' ? 'no readable text, it may be a scanned PDF' : 'it is empty' })
        items.push(...got)
      } catch (err) { failed.push({ name: file.name, reason: err.message }) }
    }
    return { items: items.map(it => ({ ...it, on: !!it.text.trim() })), failed }
  }

  const bindImport = () => {
    const panel = host.querySelector('[data-imp-panel]')
    if (!panel || !imp) return
    panel.addEventListener('toggle', () => { if (!panel.open) { imp = null; draw() } })
    panel.querySelector('[data-imp="text"]')?.addEventListener('input', e => {
      imp.text = e.target.value
      const btn = panel.querySelector('[data-imp-act="preview"]')
      if (btn) btn.disabled = busy || (!imp.text.trim() && !imp.files.length)
    })
    panel.querySelector('[data-imp="files"]')?.addEventListener('change', e => { imp.files = [...e.target.files]; draw() })
    panel.querySelector('[data-imp="split"]')?.addEventListener('change', e => { imp.split = e.target.checked })
    panel.querySelector('[data-imp="same"]')?.addEventListener('change', e => { imp.sameTitle = e.target.value; draw() })
    panel.querySelectorAll('[data-imp-on]').forEach(input => input.addEventListener('change', () => { imp.items[Number(input.dataset.impOn)].on = input.checked; draw() }))
    panel.querySelectorAll('[data-imp-title]').forEach(input => input.addEventListener('change', () => { imp.items[Number(input.dataset.impTitle)].title = cleanTitle(input.value) || 'Imported notes'; draw() }))
    panel.querySelector('[data-imp-act="clear-files"]')?.addEventListener('click', () => { imp.files = []; draw() })
    panel.querySelectorAll('[data-imp-act="cancel"]').forEach(b => b.addEventListener('click', () => { imp = null; draw() }))
    panel.querySelector('[data-imp-act="back"]')?.addEventListener('click', () => { imp.items = null; imp.failed = []; draw() })
    panel.querySelector('[data-imp-act="preview"]')?.addEventListener('click', async () => {
      busy = true
      draw()
      const { items, failed } = await readImport()
      busy = false
      if (!imp) return
      if (!items.length) {
        note = failed.length ? `Couldn't read: ${failed.map(f => `"${f.name}" (${f.reason})`).join(', ')}.` : 'Nothing to import.'
      } else {
        imp.items = items
        imp.failed = failed
        note = ''
      }
      draw()
    })
    panel.querySelector('[data-imp-act="apply"]')?.addEventListener('click', async () => {
      const picked = imp.items.filter(x => x.on)
      busy = true
      draw()
      try {
        const r = await importSections(picked, { sameTitle: imp.sameTitle })
        const list = names => names.map(n => `"${n}"`).join(', ')
        note = ['Imported.',
          r.added.length ? `New: ${list(r.added)}.` : '',
          r.appended.length ? `Added to: ${list(r.appended)}.` : '',
          r.replaced.length ? `Replaced: ${list(r.replaced)}.` : '',
          r.unchanged.length ? `Already there, left alone: ${list(r.unchanged)}.` : ''].filter(Boolean).join(' ')
        imp = null
      } catch (err) {
        note = `Couldn't finish the import: ${err.message} Sections written before the error are kept.`
      }
      busy = false
      changed()
      draw()
    })
  }

  const bind = () => {
    host.querySelectorAll('.vtm-forge-mem-section[data-id]').forEach(sec => {
      const id = sec.dataset.id
      sec.addEventListener('toggle', () => {
        if (sec.open) openId = id
        else if (openId === id) openId = null
      })
      sec.querySelectorAll('[data-f]').forEach(input => {
        input.addEventListener('change', async () => {
          const f = input.dataset.f
          await updateSection(id, { [f]: f === 'enabled' || f === 'always' ? input.checked : input.value })
          note = 'Saved.'
          changed()
          draw()
        })
      })
      sec.querySelector('[data-act="up"]').addEventListener('click', async () => { await moveSection(id, -1); draw() })
      sec.querySelector('[data-act="down"]').addEventListener('click', async () => { await moveSection(id, 1); draw() })
      sec.querySelector('[data-act="to-history"]')?.addEventListener('click', async () => {
        const title = getSections().find(x => x.id === id)?.title ?? ''
        await moveSectionToHistory(id)
        libOpen.history = true
        note = `Moved "${title}" to the Chronicle History as its latest session. Use the arrows there to put it in order, then update the story so far.`
        changed()
        draw()
      })
      sec.querySelector('[data-act="delete"]').addEventListener('click', async () => {
        if (!confirm(game.i18n.localize(`${MODULE_ID}.ConfirmDeleteSection`))) return
        await removeSection(id)
        changed()
        draw()
      })
    })
    host.querySelector('[data-act="health-recheck"]')?.addEventListener('click', () => { note = ''; draw() })
    host.querySelectorAll('[data-lib]').forEach(d => d.addEventListener('toggle', e => { if (e.target === d) libOpen[d.dataset.lib] = d.open }))
    host.querySelectorAll('[data-h]').forEach(input => input.addEventListener('change', async () => {
      const k = input.dataset.h
      await setHistorySettings({ [k]: k === 'use' ? input.checked : Math.max(0, Math.floor(Number(input.value)) || 0) })
      note = 'Saved.'
      changed()
      draw()
    }))
    host.querySelectorAll('[data-recap]').forEach(li => {
      const id = li.dataset.recap
      li.querySelector('[data-rf="enabled"]').addEventListener('change', async e => { await updateRecap(id, { enabled: e.target.checked }); changed(); draw() })
      li.querySelector('[data-ract="up"]').addEventListener('click', async () => { await moveRecap(id, -1); draw() })
      li.querySelector('[data-ract="down"]').addEventListener('click', async () => { await moveRecap(id, 1); draw() })
      li.querySelector('[data-ract="delete"]').addEventListener('click', async () => {
        if (!confirm(game.i18n.localize(`${MODULE_ID}.ConfirmDeleteSection`))) return
        await removeRecap(id)
        changed()
        draw()
      })
    })
    host.querySelector('[data-act="open-history"]')?.addEventListener('click', () => findHistory()?.sheet.render(true))
    host.querySelector('[data-act="digest-text"]')?.addEventListener('change', async e => {
      await setDigest(e.target.value)
      note = 'Saved the story so far.'
      changed()
      draw()
    })
    host.querySelector('[data-act="write-digest"]')?.addEventListener('click', async () => {
      digestBusy = 'Starting…'
      note = ''
      libOpen.history = true
      draw()
      try {
        await writeDigest({ onStep: t => { digestBusy = t; const line = host.querySelector('[data-lib="history"] .vtm-forge-status'); if (line) line.lastChild.textContent = ` ${t}`; else draw() } })
        libOpen.story = true
        note = 'The story so far is written. Read it over below and correct anything; your edits are kept until the next update.'
      } catch (err) {
        console.error(`${MODULE_ID} |`, err)
        note = `Couldn't finish the story so far: ${err.message} The recaps already read are kept, so trying again picks up where it stopped.`
      }
      digestBusy = ''
      changed()
      draw()
    })
    host.querySelector('[data-act="add"]').addEventListener('click', async () => {
      const page = await addSection()
      openId = page.id
      draw()
    })
    host.querySelector('[data-act="open-journal"]').addEventListener('click', () => findJournal()?.sheet.render(true))
    host.querySelector('[data-act="import"]')?.addEventListener('click', () => {
      imp = { text: '', files: [], split: true, sameTitle: 'append', items: null, failed: [] }
      note = ''
      draw()
      host.querySelector('[data-imp="text"]')?.focus()
    })
    host.querySelector('[data-act="export"]')?.addEventListener('click', () => {
      try { exportMemoryMarkdown(); note = 'Exported the memory as one Markdown file.' } catch (err) { note = `Couldn't export: ${err.message}` }
      draw()
    })
    bindImport()
    host.querySelector('[data-act="upload-recap"]').addEventListener('change', async e => {
      const files = [...e.target.files]
      e.target.value = ''
      if (!files.length) return
      busy = true
      note = ''
      draw()
      const { added, failed } = await addRecapsFromFiles(files)
      busy = false
      libOpen.history = true
      changed()
      note = [
        added.length ? `Added ${added.map(p => `"${p.name}"`).join(', ')} to the Chronicle History. Press "${getDigest().trim() ? 'Update' : 'Write'} the story so far" to fold ${added.length === 1 ? 'it' : 'them'} in.` : '',
        failed.length ? `Couldn't read: ${failed.map(f => `"${f.name}" (${f.reason})`).join(', ')}.` : ''
      ].filter(Boolean).join(' ')
      draw()
    })
    host.querySelectorAll('[data-s]').forEach(input =>
      input.addEventListener('change', async () => {
        const key = input.dataset.s
        const value = key === 'coteries' ? input.checked
          : key === 'mode' ? input.value
            : key === 'leanChars' ? Math.max(2000, Math.floor(Number(input.value)) || DEFAULT_LEAN_CHARS)
              : Math.max(4000, Math.floor(Number(input.value)) || DEFAULT_MAX_CHARS)
        await setSettings({ [key]: value })
        note = 'Saved.'
        changed()
        draw()
      })
    )
    const saveLib = async (key, patch) => {
      const cur = getSettings()[key]
      const { off, on, ...rest } = cur
      await setSettings({ [key]: { ...(key === 'lore' ? { off, on } : {}), ...rest, ...patch } })
      note = 'Saved.'
      changed()
      draw()
    }
    host.querySelectorAll('[data-l]').forEach(input => input.addEventListener('change', () => saveLib('lore', { [input.dataset.l]: Math.max(0, Math.floor(Number(input.value)) || 0) })))
    host.querySelectorAll('[data-r]').forEach(input => input.addEventListener('change', () => saveLib('rules', { [input.dataset.r]: input.type === 'checkbox' ? input.checked : Math.max(1, Math.floor(Number(input.value)) || 1) })))
    host.querySelectorAll('[data-c]').forEach(input => input.addEventListener('change', () => saveLib('cast', { [input.dataset.c]: input.type === 'checkbox' ? input.checked : Math.max(input.dataset.c === 'max' ? 1 : 0, Math.floor(Number(input.value)) || 0) })))
    host.querySelectorAll('[data-cast]').forEach(li => {
      const id = li.dataset.cast
      li.querySelectorAll('[data-cf]').forEach(input => input.addEventListener('change', async () => {
        const k = input.dataset.cf
        await setCastFlags(id, k === 'send' ? { castHidden: !input.checked } : { [k]: input.value.trim() })
        note = 'Saved.'
        changed()
        draw()
      }))
    })
    host.querySelector('[data-act="open-cast"]')?.addEventListener('click', () => findCastJournal()?.sheet.render(true))
    host.querySelector('[data-act="cast-rebuild"]')?.addEventListener('click', async () => {
      try {
        const j = await syncCastJournal()
        note = `The Cast journal is rebuilt: ${j?.pages.size ?? 0} page${j?.pages.size === 1 ? '' : 's'}.`
      } catch (err) {
        console.error(`${MODULE_ID} |`, err)
        note = `Couldn't rebuild the Cast journal: ${err.message}`
      }
      draw()
    })
    host.querySelectorAll('[data-j]').forEach(input => input.addEventListener('change', () => {
      const s = getSettings().lore
      const j = loreJournals(s).find(x => x.id === input.dataset.j)
      const off = new Set(s.off)
      const on = new Set(s.on)
      off.delete(j.id)
      on.delete(j.id)
      if (input.checked && !j.defaultOn) on.add(j.id)
      if (!input.checked && j.defaultOn) off.add(j.id)
      return saveLib('lore', { off: [...off], on: [...on] })
    }))
    const t = host.querySelector('[data-t="request"]')
    t?.addEventListener('change', () => { trial.request = t.value })
    host.querySelector('[data-act="try"]')?.addEventListener('click', async () => {
      trial.request = t.value
      if (!trial.request.trim()) return
      trial.busy = true
      trial.result = null
      draw()
      try {
        const got = await gatherContext({ request: trial.request })
        const st = got.stats
        const parts = [got.memory && `CHRONICLE MEMORY\n${got.memory}`, got.story && `THE STORY SO FAR\n${got.story}`, got.past && `FROM PAST SESSIONS\n${got.past}`, got.cast, got.register, got.threads, got.pressures, got.lore && `FROM YOUR JOURNALS\n${got.lore}`, got.rules && `RULES REFERENCE\n${got.rules}`].filter(Boolean)
        const text = parts.join('\n\n') || '(nothing)'
        trial.result = {
          text,
          summary: `About ${measure(text).tokens.toLocaleString()} tokens: the memory (${st.mode === 'lean' ? `lean, ${st.sections} of ${st.of} sections` : 'everything'}, ${st.memoryChars.toLocaleString()} chars)${st.storyChars ? ', the story so far' : ''}${st.past?.length ? `, ${st.past.length} past-session passage${st.past.length === 1 ? '' : 's'}` : ''}${st.cast?.length ? `, ${st.cast.length} of the cast (${st.cast.map(p => p.name).join('; ')})` : ''}${st.orgs?.length ? `, ${st.orgs.length} organization${st.orgs.length === 1 ? '' : 's'} (${st.orgs.join('; ')})` : ''}${st.boons ? `, ${st.boons} boon${st.boons === 1 ? '' : 's'}` : ''}, ${st.lore.length} journal passage${st.lore.length === 1 ? '' : 's'}${st.lore.length ? ` (${[...new Set(st.lore.map(p => p.title))].join('; ')})` : ''} and ${st.rules.length} rules entr${st.rules.length === 1 ? 'y' : 'ies'}${st.rules.length ? ` (${[...new Set(st.rules.map(p => p.title.split(' › ').at(-1)))].join('; ')})` : ''}. The Connection tab's notes and the chosen coterie are added to a real request.`
        }
      } catch (err) {
        trial.result = { text: '', summary: `Couldn't read the libraries: ${err.message}` }
      }
      trial.busy = false
      draw()
    })
  }

  draw()
}
