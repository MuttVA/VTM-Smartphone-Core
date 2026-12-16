/**
 * VtM Chronicle Suite — Forge: the cast of the live world
 *
 * Reads the cast from Foundry (world-cast.js holds the logic): every actor with
 * a story, the players' characters, the coteries they belong to (the Coteries
 * module), and where the Forge's lore journals put them. Keeps the GM-only
 * "VtM Chronicle Cast (GM only)" journal in step with the sheets: one page per
 * place or coterie, rebuilt a few seconds after an actor or lore journal
 * changes. That journal is a view for the GM and is never sent to the AI
 * (requests get the same people from the sheets themselves).
 */

import { MODULE_ID } from './ai.js'
import { castEntry, castFor, castPages, inferPlaces, withInferredPlaces, CAST_DEFAULTS } from './world-cast.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const MARKER = 'isCast'
const NAME = 'VtM Chronicle Cast (GM only)'

export const findCastJournal = () => game.journal?.find(j => j.getFlag(MODULE_ID, MARKER))

/** Coterie names by actor id, from the Coteries module (when it is there). */
function groupsByActor () {
  const out = {}
  try {
    for (const c of game.coteries?.getAllCoteries?.() ?? []) {
      for (const uuid of c.system?.members ?? []) {
        const id = String(uuid).split('.').pop()
        ;(out[id] ??= []).push(c.name)
      }
    }
  } catch (err) { console.warn(`${MODULE_ID} | coteries for the cast`, err) }
  return out
}

/** The Forge's lore journals, for where people are: [{ name, spec }]. */
const loreJournals = () => (game.journal?.contents ?? [])
  .filter(j => j.getFlag(MODULE_ID, 'generated') && j.getFlag(MODULE_ID, 'kind') === 'lore' && j.getFlag(MODULE_ID, 'spec'))
  .map(j => ({ name: j.name, spec: j.getFlag(MODULE_ID, 'spec') }))

/** Every person of the world (see castEntry), sorted by name. */
export function castOfWorld ({ all = false } = {}) {
  if (!game.actors) return []
  const pcIds = new Set(chronicleActors().filter(a => a.hasPlayerOwner && a.type !== 'spc' && a.type !== 'group').map(a => a.id))
  const groupsOf = groupsByActor()
  // 0.53.0: a Quick SPC converted into a full character is kept only as a backup, never as a person
  const entries = chronicleActors().filter(a => !a.flags?.[MODULE_ID]?.convertedTo)
    .map(a => castEntry({ id: a.id, name: a.name, type: a.type, system: a.system, flags: all ? { ...a.flags, [MODULE_ID]: { ...a.flags?.[MODULE_ID], castHidden: false } } : a.flags, items: a.items.contents.map(i => ({ type: i.type, name: i.name })), prototypeToken: a.prototypeToken }, { pcIds, groupsOf, moduleId: MODULE_ID }))
    .filter(Boolean)
  return withInferredPlaces(entries, inferPlaces(loreJournals())).sort((a, b) => a.name.localeCompare(b.name))
}

/** The names of the people on the scene the GM is looking at. */
export function presentNames () {
  const tokens = globalThis.canvas?.scene?.tokens?.contents ?? []
  return [...new Set(tokens.map(t => t.actor?.name ?? t.name).filter(Boolean))]
}

/** What the cast gives one request: { text, picked, keys } ('' when switched off). */
export function castContext (request, settings = CAST_DEFAULTS, { present = [], skip, followUp = false } = {}) {
  const s = { ...CAST_DEFAULTS, ...settings }
  if (!s.use) return { text: '', picked: [], keys: [] }
  try {
    return castFor(castOfWorld(), { request, present, max: s.max, budget: s.budget, roster: s.roster, skip: skip ?? new Set(), followUp })
  } catch (err) {
    console.warn(`${MODULE_ID} | the cast`, err)
    return { text: '', picked: [], keys: [] }
  }
}

/** Change how the cast sees one actor: { castPlace, stance, castHidden } (an empty value clears it). */
export async function setCastFlags (actorId, patch) {
  const a = game.actors.get(actorId)
  if (!a) return
  for (const [k, v] of Object.entries(patch)) {
    if (v === '' || v === false || v == null) await a.unsetFlag(MODULE_ID, k)
    else await a.setFlag(MODULE_ID, k, v)
  }
}

/** Bring the Cast journal in line with the sheets (only what changed is written). */
export async function syncCastJournal () {
  const pages = castPages(castOfWorld())
  let j = findCastJournal()
  const data = (p, i) => ({ name: p.name, type: 'text', sort: (i + 1) * 100, text: { content: p.html, format: 1 } })
  if (!j) {
    j = await JournalEntry.create({ name: NAME, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { [MODULE_ID]: { [MARKER]: true } }, pages: pages.map(data) })
    return j
  }
  const have = new Map(j.pages.contents.map(p => [p.name, p]))
  const updates = []
  const creates = []
  pages.forEach((p, i) => {
    const cur = have.get(p.name)
    if (!cur) creates.push(data(p, i))
    else if (cur.text?.content !== p.html || cur.sort !== (i + 1) * 100) updates.push({ _id: cur.id, sort: (i + 1) * 100, 'text.content': p.html })
    have.delete(p.name)
  })
  if (creates.length) await j.createEmbeddedDocuments('JournalEntryPage', creates)
  if (updates.length) await j.updateEmbeddedDocuments('JournalEntryPage', updates)
  if (have.size) await j.deleteEmbeddedDocuments('JournalEntryPage', [...have.values()].map(p => p.id))
  return j
}

let timer = 0
const activeGm = () => game.user.isGM && (!game.users.activeGM || game.users.activeGM.id === game.user.id)

/** Rebuild the Cast journal a few seconds from now (once, however many changes come in). Active GM only. */
export function scheduleCastJournal (ms = 4000) {
  if (!activeGm()) return
  clearTimeout(timer)
  timer = setTimeout(() => syncCastJournal().catch(err => console.warn(`${MODULE_ID} | the Cast journal couldn't be rebuilt`, err)), ms)
}

/** What in an actor's update matters to the cast: its name, its sheet's story, the Forge's flags, its token's disposition. Never health or Hunger. */
const castChange = c => !!(c?.name || c?.system?.biography !== undefined || c?.system?.privatenotes !== undefined || c?.system?.headers || c?.flags?.[MODULE_ID] || c?.prototypeToken?.disposition !== undefined)

export function registerCastJournal () {
  Hooks.on('createActor', () => scheduleCastJournal())
  Hooks.on('deleteActor', () => scheduleCastJournal())
  Hooks.on('updateActor', (a, changes) => { if (castChange(changes)) scheduleCastJournal() })
  const loreChanged = j => { if (j?.getFlag?.(MODULE_ID, 'kind') === 'lore') scheduleCastJournal() }
  Hooks.on('createJournalEntry', loreChanged)
  Hooks.on('updateJournalEntry', loreChanged)
  Hooks.on('deleteJournalEntry', loreChanged)
  scheduleCastJournal(6000)
}
