/**
 * VtM Chronicle Suite — Forge: the Register in Foundry
 *
 * The organizations and the boons ledger live in one GM-only journal, "VtM
 * Chronicle Register (GM only)": one page per organization (its record in the
 * page's flags, and a readable page kept in step with it) and a "Boons
 * ledger" page (the boons in the journal's flags). register.js holds the
 * logic. Nothing is written by opening the Register tab.
 */

import { MODULE_ID } from './ai.js'
import { castOfWorld } from './cast-world.js'
import { normalizeOrg, normalizeBoon, orgFromLore, membersOf, boonsOf, namesOf, claims, recordMarkdown, ledgerMarkdown, registerFor, orgKey, REGISTER_DEFAULTS } from './register.js'

const MARKER = 'isRegister'
const NAME = 'VtM Chronicle Register (GM only)'
const MARKDOWN = globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2
const LEDGER = 'Boons ledger'

export const findRegister = () => game.journal?.find(j => j.getFlag(MODULE_ID, MARKER))

async function ensureRegister () {
  const j = findRegister()
  if (j) return j
  return JournalEntry.create({
    name: NAME,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    flags: { [MODULE_ID]: { [MARKER]: true, boons: [] } },
    pages: [{ name: LEDGER, type: 'text', sort: 0, text: { format: MARKDOWN, markdown: ledgerMarkdown([]), content: '' }, flags: { [MODULE_ID]: { ledger: true } } }]
  })
}

const orgPages = () => (findRegister()?.pages.contents ?? []).filter(p => p.getFlag(MODULE_ID, 'org')).sort((a, b) => a.name.localeCompare(b.name))

/** Every organization: [record with id = its page id]. */
export const getOrgs = () => orgPages().map(p => normalizeOrg({ ...p.getFlag(MODULE_ID, 'org'), id: p.id }))
export const getOrg = id => getOrgs().find(o => o.id === id) ?? null
export const getBoons = () => (findRegister()?.getFlag(MODULE_ID, 'boons') ?? []).map(normalizeBoon)

/** An organization's people, from the live cast. */
export const peopleOf = (org, cast = castOfWorld()) => membersOf(org, cast)

/** Rewrite one organization's readable page from its record. */
async function writePage (page, org, cast) {
  const members = peopleOf(org, cast)
  await page.update({ name: org.name, text: { format: MARKDOWN, markdown: recordMarkdown(org, { members, boons: boonsOf(getBoons(), namesOf(org)) }), content: '' }, [`flags.${MODULE_ID}.org`]: { ...org, id: '' } })
}

/** Save a record (new when it has no id). Returns the record with its id. */
export async function saveOrg (raw) {
  const org = normalizeOrg(raw)
  const j = await ensureRegister()
  let page = org.id ? j.pages.get(org.id) : null
  if (!page) [page] = await j.createEmbeddedDocuments('JournalEntryPage', [{ name: org.name, type: 'text', sort: 1000, text: { format: MARKDOWN, markdown: '', content: '' }, flags: { [MODULE_ID]: { org: { ...org, id: '' } } } }])
  await writePage(page, org)
  return { ...org, id: page.id }
}

export async function deleteOrg (id) {
  await findRegister()?.pages.get(id)?.delete()
}

/** Save the boons, then the ledger page and every organization's page (their Boons). */
export async function saveBoons (boons) {
  const j = await ensureRegister()
  const list = boons.map(normalizeBoon).map(b => ({ ...b, id: b.id || foundry.utils.randomID(), at: b.at || Date.now() }))
  await j.unsetFlag(MODULE_ID, 'boons')
  await j.setFlag(MODULE_ID, 'boons', list)
  const ledger = j.pages.find(p => p.getFlag(MODULE_ID, 'ledger'))
  if (ledger) await ledger.update({ text: { format: MARKDOWN, markdown: ledgerMarkdown(list), content: '' } })
  else await j.createEmbeddedDocuments('JournalEntryPage', [{ name: LEDGER, type: 'text', sort: 0, text: { format: MARKDOWN, markdown: ledgerMarkdown(list), content: '' }, flags: { [MODULE_ID]: { ledger: true } } }])
  const cast = castOfWorld()
  for (const p of orgPages()) await writePage(p, normalizeOrg({ ...p.getFlag(MODULE_ID, 'org'), id: p.id }), cast)
  return list
}

/**
 * What could become an organization and isn't one yet: the Forge's lore journals of an organization or coterie, and the
 * Coteries module's coteries. [{ key, name, from, make: () => record }].
 */
export function adoptable () {
  const orgs = getOrgs()
  const taken = name => orgs.some(o => claims(o, name))
  const out = []
  for (const j of game.journal?.contents ?? []) {
    const spec = j.getFlag(MODULE_ID, 'spec')
    if (!j.getFlag(MODULE_ID, 'generated') || j.getFlag(MODULE_ID, 'kind') !== 'lore' || spec?.kind !== 'organization') continue
    const name = spec.name || j.name
    if (!taken(name)) out.push({ key: `j:${j.id}`, name, from: 'a Forge lore journal', make: () => orgFromLore(spec, { journalName: j.name, place: j.getFlag(MODULE_ID, 'place') ?? '' }) })
  }
  try {
    for (const c of game.coteries?.getAllCoteries?.() ?? []) {
      if (taken(c.name)) continue
      const d = game.coteries.getDomain?.(c.id) ?? {}
      out.push({
        key: `c:${c.id}`, name: c.name, from: 'the Coteries module',
        make: () => normalizeOrg({
          name: c.name, category: 'coterie', kindLine: [d.sect, 'coterie'].filter(Boolean).join(' '),
          places: [d.territoryName].filter(Boolean), face: d.knownRumors ?? '',
          holdings: (d.resources ?? []).map(r => r.name).filter(Boolean),
          members: (c.system?.members ?? []).map(u => String(u).split('.').pop()),
          source: 'the Coteries module'
        })
      })
    }
  } catch (err) { console.warn(`${MODULE_ID} | coteries for the Register`, err) }
  return out.filter((x, i, l) => l.findIndex(y => orgKey(y.name) === orgKey(x.name)) === i).sort((a, b) => a.name.localeCompare(b.name))
}

/** What the Register gives one request (see registerFor). `castPicked`: names of the people the cast sent. */
export function registerContext (request, settings = REGISTER_DEFAULTS, { castPicked = [], skip, followUp = false } = {}) {
  const s = { ...REGISTER_DEFAULTS, ...settings }
  if (!s.use || !findRegister()) return { text: '', picked: [], boons: 0, keys: [] }
  try {
    const cast = castOfWorld()
    const orgs = getOrgs().map(o => ({ ...o, people: peopleOf(o, cast) }))
    return registerFor(orgs, getBoons(), { request, castPicked, max: s.max, lineMax: s.lineMax, boons: s.boons, skip: skip ?? new Set(), followUp })
  } catch (err) {
    console.warn(`${MODULE_ID} | the Register`, err)
    return { text: '', picked: [], boons: 0, keys: [] }
  }
}
