/**
 * VtM Chronicle Suite — Co-Storyteller: the city board in Foundry
 *
 * The board lives in the GM-only journal "VtM Co-Storyteller City (GM only)":
 * the entries in its flags, and a readable "City bible" page kept in step
 * (one section per area), so the GM can read the city from the sidebar.
 * "Read what the chronicle has" fills the board from the Forge's Register,
 * cast, Forge Lore journals and threads, linking each entry to where it came
 * from, and never adds the same thing twice.
 */

import { getOrgs, getThreads, castOfWorld, chronicleCity } from './forge-bridge.js'
import { normalizeEntry, upsertEntry, boardText, officeOf, locationArea, orgArea, norm, AREAS, sortArea } from './board.js'
import { MODULE_ID } from './store.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const NAME = 'VtM Co-Storyteller City (GM only)'
const MARKDOWN = () => globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2
const findCity = () => game.journal?.find(j => j.getFlag(MODULE_ID, 'isCity'))

export const getBoard = () => (findCity()?.getFlag(MODULE_ID, 'board') ?? []).map(normalizeEntry)

function bible (entries) {
  const city = chronicleCity()
  return [`# ${city} by Night: the city bible`, '*Kept by the Co-Storyteller\'s City tab. Edit it there; this page is rewritten from the board.*', ...AREAS.map(([id, label]) => {
    const es = sortArea(entries.filter(e => e.area === id), id)
    if (!es.length) return `## ${label}\n*Nothing yet.*`
    return `## ${label}\n${es.map(e => `### ${e.office ? `${e.office}: ` : ''}${e.when ? `${e.when}: ` : ''}${e.name}${e.status === 'idea' ? ' *(idea)*' : ''}\n${[e.summary, e.detail, e.truth && `*Truth: ${e.truth === 'half' ? 'half true' : e.truth}.*`, e.ties.length && `*Ties: ${e.ties.join(', ')}.*`].filter(Boolean).join('\n\n')}`).join('\n\n')}`
  })].join('\n\n')
}

/** Save the whole board, and its readable page. */
export async function saveBoard (entries) {
  let j = findCity()
  if (!j) j = await JournalEntry.create({ name: NAME, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { [MODULE_ID]: { isCity: true, board: [] } } })
  const list = entries.map(normalizeEntry)
  await j.unsetFlag(MODULE_ID, 'board')
  await j.setFlag(MODULE_ID, 'board', list)
  const text = { format: MARKDOWN(), markdown: bible(list), content: '' }
  const page = j.pages.find(p => p.getFlag(MODULE_ID, 'bible'))
  if (page) await page.update({ text })
  else await j.createEmbeddedDocuments('JournalEntryPage', [{ name: 'City bible', type: 'text', text, flags: { [MODULE_ID]: { bible: true } } }])
  return list
}

/** Add or update one entry. Returns { entry, created }. */
export async function putEntry (raw) {
  const got = upsertEntry(getBoard(), raw, { newId: () => foundry.utils.randomID() })
  await saveBoard(got.list)
  return { entry: got.entry, created: got.created }
}

export async function deleteEntry (id) {
  await saveBoard(getBoard().filter(e => e.id !== id))
}

/** Mark an entry as written into the Forge. */
export async function markPorted (id, port) {
  const list = getBoard()
  const e = list.find(x => x.id === id)
  if (!e) return
  e.status = 'ported'
  e.port = { ...port, at: Date.now() }
  await saveBoard(list)
}

/** The players' characters' names. */
export const pcNames = () => chronicleActors().filter(a => a.hasPlayerOwner && a.type !== 'group').map(a => a.name)

/** The board as text for the model. */
export const cityText = (opts = {}) => boardText(getBoard(), opts)

const plainOf = html => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Fill the board from what the chronicle already holds. Every entry it finds comes in as agreed and linked to its
 * source (so porting it again only updates). Returns { added, linked }.
 */
export async function readChronicle () {
  let list = getBoard()
  let added = 0
  let linked = 0
  const put = raw => {
    // Something already on the board keeps the Storyteller's own words: only its blanks are filled and the link is set
    const people = a => a === 'court' || a === 'spcs'
    const found = list.find(e => norm(e.name) === norm(raw.name) && (e.area === raw.area || (people(e.area) && people(raw.area))))
    const merged = found
      ? { id: found.id, status: 'ported', port: found.port ?? raw.port, ...Object.fromEntries(['summary', 'detail', 'office'].filter(k => !found[k] && raw[k]).map(k => [k, raw[k]])), ties: found.ties.length ? found.ties : raw.ties, ...(raw.area === 'court' && found.area !== 'court' ? { area: 'court', office: raw.office } : {}) }
      : { status: 'ported', ...raw }
    const got = upsertEntry(list, merged, { newId: () => foundry.utils.randomID() })
    list = got.list
    if (got.created) added++
    else linked++
  }
  // The Register: sects and factions, and threats (hunters, the hostile)
  for (const o of getOrgs()) put({ area: orgArea(o), name: o.name, summary: o.kindLine || o.face.slice(0, 300), detail: [o.wants && `Wants: ${o.wants}`, o.secrets && `Secret: ${o.secrets}`].filter(Boolean).join('\n'), ties: o.ties.map(t => t.name), port: { kind: 'org', ref: o.id, result: 'in the Register' }, source: 'the Register' })
  // The cast: the court by office, and the other SPCs
  for (const c of castOfWorld()) {
    if (c.pc) continue
    const office = officeOf(c.what)
    put({ area: office ? 'court' : 'spcs', office, name: c.name, summary: [c.what, c.place && `found at ${c.place}`].filter(Boolean).join(', '), detail: c.card?.wants ? `Wants: ${c.card.wants}` : '', ties: c.groups ?? [], port: { kind: 'actor', ref: c.id, result: 'a sheet in the Actors' }, source: 'the cast' })
  }
  // Forge Lore locations: domains, havens, Elysia, hunting grounds; Forge Lore organizations not in the Register
  const orgNames = new Set(getOrgs().map(o => norm(o.name)))
  for (const j of game.journal?.contents ?? []) {
    const spec = j.getFlag('vtm-chronicle-forge', 'spec')
    if (!j.getFlag('vtm-chronicle-forge', 'generated') || j.getFlag('vtm-chronicle-forge', 'kind') !== 'lore' || !spec) continue
    const text = plainOf(j.pages.contents.map(p => p.text?.content ?? '').join(' '))
    if (spec.kind === 'location') put({ area: locationArea({ subtype: spec.subtype, name: spec.name, summary: spec.summary, text }), name: spec.name || j.name, summary: spec.summary ?? '', port: { kind: 'lore', ref: j.uuid, result: 'a Forge Lore journal' }, source: 'Forge Lore' })
    else if (spec.kind === 'organization' && !orgNames.has(norm(spec.name || j.name))) put({ area: /hunter|inquisition|agency/i.test(`${spec.subtype} ${spec.name} ${spec.summary}`) ? 'threats' : 'sects', name: spec.name || j.name, summary: spec.summary ?? '', port: { kind: 'lore', ref: j.uuid, result: 'a Forge Lore journal' }, source: 'Forge Lore' })
  }
  // Open threads about hunters or the Masquerade are threats
  for (const t of getThreads().filter(t => t.status === 'open' && /inquisition|hunter|masquerade|breach|lupine|werewolf|police|fbi|exposure/i.test(`${t.title} ${t.detail}`))) {
    put({ area: 'threats', name: t.title, summary: t.detail.slice(0, 400), ties: t.ties, port: { kind: 'thread', ref: t.id, result: 'a story thread' }, source: 'the threads' })
  }
  await saveBoard(list)
  return { added, linked }
}
