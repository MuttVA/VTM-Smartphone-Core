/**
 * VtM Chronicle Suite — Forge: building lore
 *
 * Three independent things a generated lore piece can become:
 *  - a GM-only journal (public content on one page, GM secrets on a second
 *    page whose ownership is NONE, so sharing the journal later never leaks them);
 *  - a section of the Chronicle Memory, so future generations know about it;
 *  - for a coterie, a real Coterie with its Domain & Politics filled in.
 */

import { MODULE_ID } from './ai.js'
import { ensureFolder } from './build-item.js'
import { addSection, updateSection } from './memory.js'
import { loreToHtml, loreGmHtml, loreToMarkdown, LORE_KINDS } from './spec-lore.js'

const htmlFormat = () => globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1

/** The journal's pages as plain data (pure apart from CONST lookups), so their shape can be tested. */
export function loreJournalData (spec, { folder, prompt, model, place } = {}) {
  const NONE = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0
  const pages = [{ name: spec.name, type: 'text', sort: 100000, text: { format: htmlFormat(), content: loreToHtml(spec) || '<p></p>' } }]
  const gm = loreGmHtml(spec)
  if (gm) pages.push({ name: 'GM Secrets', type: 'text', sort: 200000, ownership: { default: NONE }, text: { format: htmlFormat(), content: gm } })
  return {
    name: spec.name,
    ...(folder ? { folder } : {}),
    ownership: { default: NONE },
    pages,
    flags: { [MODULE_ID]: { generated: true, kind: 'lore', loreKind: spec.kind, prompt: prompt ?? '', model: model ?? '', at: Date.now(), place: place ?? '' } }
  }
}

export async function createLoreJournal (spec, options = {}) {
  const folder = await ensureFolder('JournalEntry', 'Forge Lore', '#7a5a14')
  return JournalEntry.create(loreJournalData(spec, { ...options, folder }))
}

/** Add the lore to the Chronicle Memory as its own section (the memory is GM-only, so secrets are included). */
export async function saveLoreToMemory (spec) {
  const page = await addSection(`${LORE_KINDS[spec.kind]}: ${spec.name}`)
  await updateSection(page.id, { text: loreToMarkdown(spec) })
  return page
}

/** A coterie's Domain & Politics with the ids the Coteries module gives each list entry. */
export function domainForCoteries (d) {
  const id = () => foundry.utils.randomID()
  return {
    ...d,
    havenTraits: d.havenTraits.map(t => ({ id: id(), ...t })),
    threats: d.threats.map(t => ({ id: id(), ...t })),
    resources: d.resources.map(r => ({ id: id(), ...r }))
  }
}

/** Create a real Coterie from the lore (needs the Coteries module) and fill in its Domain & Politics. */
export async function createCoterieFromLore (spec) {
  const api = game.coteries
  if (!api?.createCoterie || !api?.updateDomain) throw new Error('Turn on the Coteries module (and reload) to create a coterie.')
  const coterie = await api.createCoterie(spec.name)
  if (spec.domain) await api.updateDomain(coterie.id, domainForCoteries(spec.domain))
  return coterie
}
