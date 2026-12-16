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
import { normalizeOrg, normalizeBoon, orgFromLore, membersOf, boonsOf, namesOf, claims, recordMarkdown, ledgerMarkdown, registerFor, orgKey, stepStanding, advanceClock, REGISTER_DEFAULTS } from './register.js'
import { normalizeThread, threadsFor, pressuresFor, threadsMarkdown, personNoteHtml, THREAD_DEFAULTS } from './threads.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const MARKER = 'isRegister'
const NAME = 'VtM Chronicle Register (GM only)'
const MARKDOWN = globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2
const LEDGER = 'Boons ledger'

export const findRegister = () => game.journal?.find(j => j.getFlag(MODULE_ID, MARKER))

export async function ensureRegister () {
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
export const peopleOf = (org, cast = castOfWorld()) => membersOf(org, withMembers(cast, org))

/** 0.40.0: someone added by hand is listed even when their sheet is too thin for the cast. */
function withMembers (cast, org) {
  const missing = (org?.members ?? []).filter(id => !cast.some(e => e.id === id)).map(id => game.actors?.get(id)).filter(Boolean)
  return missing.length ? [...cast, ...missing.map(a => ({ id: a.id, name: a.name, what: a.type === 'spc' ? 'SPC' : '', place: '', groups: [] }))] : cast
}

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

// ------------------------------------------------------------------ threads

const THREADS = 'Story threads'
export const getThreads = () => (findRegister()?.getFlag(MODULE_ID, 'threads') ?? []).map(normalizeThread)

/** Save the threads, and their page. */
export async function saveThreads (threads) {
  const j = await ensureRegister()
  const now = Date.now()
  const list = threads.map(normalizeThread).map(t => ({ ...t, id: t.id || foundry.utils.randomID(), at: t.at || now }))
  await j.unsetFlag(MODULE_ID, 'threads')
  await j.setFlag(MODULE_ID, 'threads', list)
  const page = j.pages.find(p => p.getFlag(MODULE_ID, 'threadsPage'))
  const text = { format: MARKDOWN, markdown: threadsMarkdown(list), content: '' }
  if (page) await page.update({ text })
  else await j.createEmbeddedDocuments('JournalEntryPage', [{ name: THREADS, type: 'text', sort: 1, text, flags: { [MODULE_ID]: { threadsPage: true } } }])
  return list
}

/** Keep one more thread (a hook kept for later is dormant). */
export async function addThread (raw) {
  const t = normalizeThread({ ...raw, at: Date.now(), updated: Date.now() })
  await saveThreads([...getThreads(), t])
  return t
}

/** What the threads give one request (see threadsFor), and the pressures when asked for (the Co-GM, the Session tab). */
export function threadsContext (request, settings = THREAD_DEFAULTS, { skip, pressures = false } = {}) {
  const s = { ...THREAD_DEFAULTS, ...settings }
  if (s.use === false || !findRegister()) return { text: '', keys: [], open: 0, dormant: 0, pressures: '' }
  try {
    const got = threadsFor(getThreads(), request, { open: s.open, dormant: s.dormant, lineMax: s.lineMax, skip: skip ?? new Set() })
    const press = pressures ? pressuresFor({ orgs: getOrgs(), boons: getBoons() }, s.pressures) : ''
    return { ...got, pressures: press }
  } catch (err) {
    console.warn(`${MODULE_ID} | threads`, err)
    return { text: '', keys: [], open: 0, dormant: 0, pressures: '' }
  }
}

/**
 * Apply the recap proposals the Storyteller ticked (rows from recapProposals). Returns { done: [labels], failed: [labels] }.
 * A thread is added or updated; an organization's standing steps and its clock advances; a boon is added or its status changes;
 * a person gets a line at the end of their GM notes.
 */
export async function applyProposals (rows, { title = 'Session' } = {}) {
  const done = []
  const failed = []
  const threadRows = rows.filter(r => r.kind === 'thread')
  if (threadRows.length) {
    const list = getThreads()
    const now = Date.now()
    for (const r of threadRows) {
      const i = r.data.id ? list.findIndex(t => t.id === r.data.id) : -1
      const t = normalizeThread({ ...r.data, source: r.data.source || title, updated: now })
      if (i >= 0) list[i] = { ...list[i], ...t, id: list[i].id, at: list[i].at }
      else list.push({ ...t, at: now })
      done.push(r.label)
    }
    await saveThreads(list)
  }
  for (const r of rows.filter(r => r.kind === 'org')) {
    const o = getOrg(r.data.id) ?? getOrgs().find(x => claims(x, r.data.name))
    if (!o) { failed.push(r.label); continue }
    let next = o
    if (r.data.standing) next = stepStanding(next, r.data.standing)
    if (r.data.clock) next = advanceClock(next)
    await saveOrg({ ...next, id: o.id })
    done.push(r.label)
  }
  const boonRows = rows.filter(r => r.kind === 'boon')
  if (boonRows.length) {
    const list = getBoons()
    for (const r of boonRows) {
      const i = r.data.id ? list.findIndex(b => b.id === r.data.id) : -1
      if (i >= 0) list[i] = { ...list[i], status: r.data.status }
      else list.push({ ...r.data, id: '', at: Date.now() })
      done.push(r.label)
    }
    await saveBoons(list)
  }
  for (const r of rows.filter(r => r.kind === 'person')) {
    const a = chronicleActors().find(x => x.name === r.data.name)
    if (!a) { failed.push(r.label); continue }
    await a.update({ 'system.privatenotes': `${a.system?.privatenotes ?? ''}${personNoteHtml(title, r.data.note)}` })
    done.push(r.label)
  }
  return { done, failed }
}

// ------------------------------------------------------- 0.40.0: the writer

/** Save a Flesh out or Regenerate, keeping the record before it for one Undo. */
export async function saveRewrite (before, after, { undo = true } = {}) {
  const saved = await saveOrg(after)
  const page = findRegister()?.pages.get(saved.id)
  if (page) {
    if (undo) await page.setFlag(MODULE_ID, 'orgPrevious', { record: { ...normalizeOrg(before), id: '' }, after: JSON.stringify({ ...saved, id: '' }), at: Date.now() })
    else await page.unsetFlag(MODULE_ID, 'orgPrevious')
  }
  return saved
}

/** The Undo there is for an organization, only while nothing has changed since: { at } or null. */
export function undoFor (id) {
  const page = findRegister()?.pages.get(id)
  const prev = page?.getFlag(MODULE_ID, 'orgPrevious')
  if (!prev?.record) return null
  const now = JSON.stringify({ ...normalizeOrg({ ...page.getFlag(MODULE_ID, 'org'), id: page.id }), id: '' })
  return now === prev.after ? { at: prev.at } : null
}

/** Put the record back as it was before the last regenerate or flesh out (once). */
export async function undoRewrite (id) {
  const page = findRegister()?.pages.get(id)
  const prev = page?.getFlag(MODULE_ID, 'orgPrevious')
  if (!prev?.record || !undoFor(id)) return null
  const back = await saveOrg({ ...prev.record, id })
  await page.unsetFlag(MODULE_ID, 'orgPrevious')
  return back
}

/** Add people to an organization by actor id (a drop, the picker, a new member). Returns { added, already }. */
export async function addMembers (orgId, actorIds, { ranks = {} } = {}) {
  const o = getOrg(orgId)
  if (!o) return { added: [], already: [] }
  const cast = castOfWorld({ all: true })
  const have = new Set(peopleOf(o, cast).map(p => p.id))
  const added = actorIds.filter(id => !have.has(id))
  const already = actorIds.filter(id => have.has(id))
  const r = { ...o.ranks }
  for (const [id, rank] of Object.entries(ranks)) if (rank) r[id] = rank
  await saveOrg({ ...o, members: [...new Set([...o.members, ...actorIds])], excluded: o.excluded.filter(x => !actorIds.includes(x)), ranks: r })
  return { added, already }
}

/** Something that could be adopted is the same group as an organization kept: its name becomes one the organization goes by. */
export async function adoptAsAlias (orgId, name) {
  const o = getOrg(orgId)
  if (!o) return null
  return saveOrg({ ...o, aliases: [...o.aliases, name] })
}

/** "No, a different group": never offered as that organization again. Kept on the Register journal. */
export const getNotSame = () => findRegister()?.getFlag(MODULE_ID, 'notSame') ?? {}
export async function markNotSame (key, orgName) {
  const j = await ensureRegister()
  const all = { ...getNotSame() }
  all[key] = [...new Set([...(all[key] ?? []), orgName])]
  await j.setFlag(MODULE_ID, 'notSame', all)
}

/** World gaps the Storyteller dismissed (meant to be that way). */
export const getDismissedGaps = () => findRegister()?.getFlag(MODULE_ID, 'dismissedGaps') ?? []
export async function setGapDismissed (key, dismissed = true) {
  const j = await ensureRegister()
  const now = getDismissedGaps().filter(k => k !== key)
  await j.setFlag(MODULE_ID, 'dismissedGaps', dismissed ? [...now, key] : now)
}
