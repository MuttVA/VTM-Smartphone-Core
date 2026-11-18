/**
 * VtM Chronicle Suite — Forge: the Lore library and the Rules library
 *
 * Two big bodies of text are far too long to send whole, so every request gets
 * only the passages that bear on it (ranked in retrieval.js):
 *
 * - The **Lore library**: your own journals (the city, its people, the
 *   backstories, Monk's Enhanced Journal pages) and the journals the Forge
 *   writes itself (Lore journals, book profiles, wrapped-up sessions). Ported
 *   from the DnD Slate Memory's lore library.
 * - The **Rules library**: the Chronicle Library compendiums (Disciplines,
 *   merits and flaws, clans, predator types, gear, the rules reference), so a
 *   new power is calibrated against real ones and the Co-GM can answer a rules
 *   question from your own reference. This text is read in the GM's browser
 *   from the compendiums you installed; it is never stored anywhere else.
 *
 * Settings live on the Chronicle Memory journal (see memory.js).
 */

import { MODULE_ID } from './ai.js'
import { passages, pick, stripHtml, terms } from './retrieval.js'

export const LORE_DEFAULTS = { passages: 5, maxChars: 6000, minChars: 1500 }
export const RULES_DEFAULTS = { enabled: true, passages: 3, maxChars: 3500 }
export const LIBRARY_MODULE = 'vtm-chronicle-library'
/** The Chronicle Library packs the Rules library reads (its NPCs are characters, not rules, so they stay out). */
export const RULES_PACKS = ['vtm-disciplines', 'vtm-merits-flaws', 'vtm-clans', 'vtm-blood', 'equipment', 'lore', 'wta-gifts', 'wta-tribes-auspices', 'wta-merits-flaws', 'wta-talismans-spirits', 'htr-edges', 'htr-creeds-drives', 'htr-merits-flaws']

// ------------------------------------------------------------- lore library

/**
 * Which kind of journal this is, for the library list (pure: takes the journal's
 * own flags object and its text length).
 * Returns { kind, eligible, defaultOn }: a Forge Lore journal, book profile or
 * wrapped-up session is in by default; a session not yet wrapped up (a plan
 * that hasn't happened) is out; other suite modules' records are out; any
 * other journal is in by default when it has at least `minChars` of text.
 */
export function classifyJournal (flags = {}, chars = 0, { minChars = LORE_DEFAULTS.minChars, memoryFlag = 'isMemory' } = {}) {
  const own = flags[MODULE_ID] ?? {}
  if (own[memoryFlag]) return { kind: 'memory', eligible: false, defaultOn: false }
  // The Chronicle History has its own search (history.js), so it is never sent twice
  if (own.isHistory) return { kind: 'history', eligible: false, defaultOn: false }
  // The Cast journal is a view of the sheets, which the cast index reads itself (cast-world.js)
  if (own.isCast) return { kind: 'cast', eligible: false, defaultOn: false }
  // The Register has its own search (register-world.js)
  if (own.isRegister) return { kind: 'register', eligible: false, defaultOn: false }
  if (own.generated && own.kind === 'session') return own.recap ? { kind: 'session', eligible: true, defaultOn: true } : { kind: 'session-plan', eligible: false, defaultOn: false }
  if (own.generated && own.kind === 'lore') return { kind: 'lore', eligible: true, defaultOn: true }
  if (own.generated && own.kind === 'profile') return { kind: 'profile', eligible: true, defaultOn: true }
  const otherSuite = Object.keys(flags).some(k => k !== MODULE_ID && k.startsWith('vtm-chronicle-'))
  if (otherSuite) return { kind: 'module', eligible: false, defaultOn: false }
  return { kind: 'journal', eligible: chars > 0, defaultOn: chars >= minChars }
}

const pageCache = new Map()

/** A journal page's passages, cached until the page changes. */
function pagePassages (page) {
  const stamp = page._stats?.modifiedTime ?? 0
  const hit = pageCache.get(page.uuid)
  if (hit && hit.stamp === stamp) return hit.items
  let text = ''
  if (page.type === 'text') text = page.text?.markdown && !page.text?.content ? page.text.markdown : stripHtml(page.text?.content ?? '')
  const items = passages(text).map(p => ({ text: p.text, at: p.at, toks: terms(p.text) }))
  pageCache.set(page.uuid, { stamp, items, chars: text.length })
  return items
}

function journalChars (journal) {
  let n = 0
  for (const page of journal.pages) {
    pagePassages(page)
    n += pageCache.get(page.uuid)?.chars ?? 0
  }
  return n
}

/** Every journal in the world, with whether it is in the library: [{ id, name, kind, chars, on, eligible }]. */
export function loreJournals (settings) {
  const off = new Set(settings.off ?? [])
  const on = new Set(settings.on ?? [])
  const out = []
  for (const j of game.journal.contents) {
    const chars = journalChars(j)
    const c = classifyJournal(j.flags ?? {}, chars, { minChars: settings.minChars ?? LORE_DEFAULTS.minChars })
    if (c.kind === 'memory' || c.kind === 'history') continue
    const isOn = c.eligible && !off.has(j.id) && (c.defaultOn || on.has(j.id))
    out.push({ id: j.id, name: j.name, kind: c.kind, chars, eligible: c.eligible, defaultOn: c.defaultOn, on: isOn })
  }
  return out.sort((a, b) => Number(b.on) - Number(a.on) || a.name.localeCompare(b.name))
}

/**
 * The library passages for a request: { text, picks: [{ journal, page }] }.
 * `skip` is a Set of passage keys already sent (the Co-GM uses it so a long
 * conversation isn't sent the same passage twice).
 */
export function getLore (request, settings, { skip } = {}) {
  const count = Number(settings.passages ?? LORE_DEFAULTS.passages)
  if (!String(request ?? '').trim() || count <= 0) return { text: '', picks: [] }
  const items = []
  let order = 0
  for (const j of loreJournals(settings)) {
    if (!j.on) continue
    const journal = game.journal.get(j.id)
    for (const page of journal.pages.contents.slice().sort((a, b) => a.sort - b.sort)) {
      const title = page.name && page.name !== journal.name ? `${journal.name} › ${page.name}` : journal.name
      const htoks = new Set(terms(title))
      for (const p of pagePassages(page)) items.push({ text: p.text, toks: p.toks, title, htoks, key: `${page.uuid}#${p.at}`, order: order++ })
    }
  }
  const chosen = pick(request, items, { count, maxChars: Number(settings.maxChars ?? LORE_DEFAULTS.maxChars), skip })
  return {
    text: chosen.map(c => `### ${c.title}\n${c.text}`).join('\n\n'),
    picks: chosen.map(c => ({ title: c.title, key: c.key, chars: c.text.length }))
  }
}

// ------------------------------------------------------------ rules library

let rulesIndex = null
let rulesLoading = null

export const rulesAvailable = () => !!game.modules.get(LIBRARY_MODULE)?.active

function folderPath (pack, folderId) {
  const names = []
  let f = folderId ? pack.folders?.get(folderId) : null
  while (f) {
    names.unshift(f.name)
    f = f.folder ? pack.folders.get(f.folder.id ?? f.folder) : null
  }
  return names
}

/** Read the Chronicle Library's packs once (in the GM's browser) into passages. */
export async function loadRules () {
  if (rulesIndex) return rulesIndex
  if (rulesLoading) return rulesLoading
  rulesLoading = (async () => {
    const items = []
    let order = 0
    for (const name of RULES_PACKS) {
      const pack = game.packs.get(`${LIBRARY_MODULE}.${name}`)
      if (!pack) continue
      let docs = []
      try { docs = await pack.getDocuments() } catch (err) { console.warn(`${MODULE_ID} | Couldn't read ${pack.collection}`, err); continue }
      const label = pack.metadata?.label ?? name
      for (const d of docs) {
        const path = [label, ...folderPath(pack, d.folder?.id ?? d._source?.folder)].join(' › ')
        const bodies = d.documentName === 'JournalEntry'
          ? d.pages.contents.map(p => ({ title: `${path} › ${d.name}${p.name && p.name !== 'Overview' ? ` › ${p.name}` : ''}`, text: stripHtml(p.text?.content ?? '') }))
          : [{ title: `${path} › ${d.name}`, text: stripHtml(d.system?.description ?? '') }]
        for (const b of bodies) {
          const htoks = new Set(terms(b.title))
          for (const p of passages(b.text, { size: 1200, max: 1800 })) items.push({ text: p.text, toks: terms(p.text), title: b.title, htoks, name: d.name, key: `${d.uuid}#${p.at}`, order: order++ })
        }
      }
    }
    rulesIndex = items
    rulesLoading = null
    return items
  })()
  return rulesLoading
}

/** The rules passages for a request: { text, picks }. Empty when the library is off or not installed. */
export async function getRules (request, settings, { skip } = {}) {
  if (settings.enabled === false || !rulesAvailable() || !String(request ?? '').trim()) return { text: '', picks: [] }
  const items = await loadRules()
  const chosen = pick(request, items, { count: Number(settings.passages ?? RULES_DEFAULTS.passages), maxChars: Number(settings.maxChars ?? RULES_DEFAULTS.maxChars), skip, byName: true })
  return {
    text: chosen.map(c => `### ${c.title}\n${c.text}`).join('\n\n'),
    picks: chosen.map(c => ({ title: c.title, key: c.key, chars: c.text.length }))
  }
}
