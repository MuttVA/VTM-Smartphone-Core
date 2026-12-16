/**
 * VtM Chronicle Suite — Co-Storyteller: session prep in Foundry
 *
 * Reads each player character's state off their sheet and what is ripe in the
 * Register, runs the model (a research step with the lookup tools at Normal
 * and Deep, then one JSON reply in the Forge's session shape plus the run
 * sheet), keeps the drafts in a GM-only journal, and sends a finished run
 * sheet to the Forge's Session tab as an ordinary session journal with a
 * "Run Sheet" page in front.
 */

import { findScene, phoneAvailable, feedAvailable } from './suite.js'
import { getThreads, getOrgs, getBoons, boonsOf, boonLine, liveBoon, normalizeThread, castOfWorld, stripHtml, getConnection, extractJson, chronicleCity, requestContext, coterieBlock, presentNames, MEMORY_PRECEDENCE, normalizeSession, sessionToHtml, createSessionJournal, SESSION_SCHEMA, TONE_NOTE, forgeApi, FORGE_ID } from './forge-bridge.js'
import { callModel } from './model.js'
import { progressLine } from './runner.js'
import { runTurn } from './agent.js'
import { newConversation, MODULE_ID } from './store.js'
import { normalizePc, ripeList, prepSystemPrompt, prepRequest, researchPrompt, revisionRequest, parseReply, normalizeRunSheet, mergeContinuation, sheetJson, runSheetHtml } from './prep.js'
import { boardIndex } from './board.js'
import { getBoard } from './board-world.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const NAME = 'VtM Co-Storyteller Prep (GM only)'
const KEEP = 10
const setting = (k, fallback) => { try { return game.settings.get(MODULE_ID, k) } catch { return fallback } }
const findPrep = () => game.journal?.find(j => j.getFlag(MODULE_ID, 'isPrep'))
const val = v => Number(v?.value ?? v) || 0
const track = t => (t && Number(t.max) ? `${Math.max(0, Number(t.max) - (Number(t.superficial) || 0) - (Number(t.aggravated) || 0))}/${t.max}${Number(t.aggravated) ? ` (${t.aggravated} aggravated)` : ''}` : '')

// ------------------------------------------------------------------ the table

/** The player characters, with their state off the sheet. */
export function tablePcs () {
  const boons = getBoons()
  const threads = getThreads().map(normalizeThread).filter(t => t.status === 'open')
  return chronicleActors().filter(a => a.hasPlayerOwner && a.type !== 'group' && a.type !== 'spc').map(a => {
    const s = a.system ?? {}
    const h = s.headers ?? {}
    const { owes, owed } = boonsOf(boons.filter(liveBoon), [a.name])
    const first = a.name.split(/\s+/)[0].toLowerCase()
    return normalizePc({
      id: a.id,
      name: a.name,
      player: game.users?.find(u => !u.isGM && u.character?.id === a.id)?.name ?? '',
      clan: a.items.find(i => i.type === 'clan')?.name ?? '',
      predator: a.items.find(i => /predator/i.test(i.type))?.name ?? '',
      hunger: val(s.hunger),
      humanity: s.humanity ? val(s.humanity) : 7,
      stains: Number(s.humanity?.stains) || 0,
      health: track(s.health),
      willpower: track(s.willpower),
      ambition: stripHtml(String(h.ambition ?? '')),
      desire: stripHtml(String(h.desire ?? '')),
      convictions: stripHtml(String(h.touchstones ?? '')),
      owes: owes.map(boonLine),
      owed: owed.map(boonLine),
      threads: threads.filter(t => [t.title, ...t.ties].some(x => String(x).toLowerCase().includes(a.name.toLowerCase()) || (first.length > 2 && String(x).toLowerCase().split(/\W+/).includes(first)))).map(t => t.title)
    })
  })
}

/** What is ripe for these characters. */
export const ripeNow = pcs => ripeList({ threads: getThreads().map(normalizeThread), orgs: getOrgs(), boons: getBoons(), pcs, board: getBoard() })

/** Whether the chronicle already has a person, place, organization or thread by this name. */
export function chronicleHas () {
  const lc = s => String(s ?? '').toLowerCase().trim()
  const actors = new Set(chronicleActors().map(a => lc(a.name)))
  const lore = new Set((game.journal?.contents ?? []).filter(j => j.getFlag(FORGE_ID, 'kind') === 'lore').map(j => lc(j.name)))
  const orgs = getOrgs().flatMap(o => [o.name, ...o.aliases]).map(lc)
  const threads = getThreads().map(t => lc(t.title))
  return { actor: n => actors.has(lc(n)), lore: n => lore.has(lc(n)), org: n => orgs.includes(lc(n)), thread: n => threads.includes(lc(n)), scene: n => findScene(n)?.name ?? '', phone: phoneAvailable, feed: feedAvailable }
}

export const castNames = () => { try { return castOfWorld().map(c => c.name) } catch { return chronicleActors().map(a => a.name) } }

// ------------------------------------------------------------------ drafts

export const listDrafts = () => (findPrep()?.getFlag(MODULE_ID, 'drafts') ?? []).slice().sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
export const loadDraft = id => foundry.utils.deepClone(listDrafts().find(d => d.id === id) ?? null)

export async function saveDraft (draft) {
  let j = findPrep()
  if (!j) j = await JournalEntry.create({ name: NAME, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { [MODULE_ID]: { isPrep: true, drafts: [] } } })
  draft.id ||= foundry.utils.randomID()
  draft.updated = Date.now()
  const keep = { ...draft, cards: (draft.cards ?? []).filter(c => c.status === 'pending') }
  const all = [keep, ...listDrafts().filter(d => d.id !== draft.id)].slice(0, KEEP)
  await j.unsetFlag(MODULE_ID, 'drafts')
  await j.setFlag(MODULE_ID, 'drafts', all)
  return draft
}

export async function deleteDraft (id) {
  const j = findPrep()
  if (!j) return
  const all = listDrafts().filter(d => d.id !== id)
  await j.unsetFlag(MODULE_ID, 'drafts')
  await j.setFlag(MODULE_ID, 'drafts', all)
}

// ------------------------------------------------------------------ the model

function system (draft) {
  return prepSystemPrompt({
    name: setting('personaName', '') || game.i18n.localize(`${MODULE_ID}.DefaultName`),
    city: chronicleCity(),
    schema: SESSION_SCHEMA,
    tone: TONE_NOTE,
    precedence: MEMORY_PRECEDENCE,
    minutes: draft.minutes,
    feeding: draft.feeding !== false,
    handouts: draft.handouts !== false
  })
}

/** One JSON call; returns { content, finish }. */
async function ask (messages, { signal, onStatus }) {
  const r = await callModel(messages, { json: true, temperature: 0.85, timeout: 300000, signal, area: 'costoryteller.prep', beat: true, onText: (t, m) => onStatus?.(progressLine('Writing the run sheet', t, m)) })
  return r
}

/**
 * Build a run sheet. draft: { request, minutes, depth, coterieId, pcs: [state], ripe: [item], feeding, handouts }.
 * Fills draft.session, draft.sheet, draft.messages (for revisions), draft.cutOff and draft.notes.
 */
export async function buildRunSheet (draft, { signal, onStatus = () => {} } = {}) {
  let notes = ''
  if (draft.depth !== 'quick') {
    onStatus('Looking things up…')
    const convo = newConversation({ depth: draft.depth, coterieId: draft.coterieId })
    const turn = await runTurn(convo, { table: true, message: researchPrompt(draft), depth: draft.depth, signal, onEvent: ev => { if (ev.type === 'status') onStatus(ev.text) } })
    notes = turn.content
  }
  onStatus('Gathering the chronicle…')
  const names = draft.pcs.map(p => p.name)
  const got = await requestContext({ about: [draft.request, ...names, ...draft.ripe.map(r => r.text)].join('\n'), place: coterieBlock(draft.coterieId), present: presentNames?.() ?? names, pressures: true })
  const messages = [
    { role: 'system', content: system(draft) },
    { role: 'user', content: prepRequest({ ...draft, notes, context: got.text, board: boardIndex(getBoard()) }) }
  ]
  onStatus('Writing the run sheet…')
  const r = await ask(messages, { signal, onStatus })
  const { obj, cutOff } = parseReply(r.content, extractJson)
  if (!obj) throw new Error(r.finish === 'length' ? 'The reply was cut off before any of it could be read. Raise "Longest reply" in the Forge\'s Connection tab.' : 'The reply was not a run sheet. Try again.')
  Object.assign(draft, normalizeRunSheet(obj, normalizeSession, { minutes: draft.minutes }))
  draft.cutOff = cutOff || r.finish === 'length'
  draft.notes = notes
  draft.messages = [...messages, { role: 'assistant', content: r.content }]
  draft.model = getConnection('costoryteller.prep').model
  return draft
}

/** Revise the run sheet in words (or fix what the checks found). */
export async function reviseRunSheet (draft, change, { signal, onStatus = () => {} } = {}) {
  const base = draft.messages?.length ? draft.messages.slice(0, 2) : [{ role: 'system', content: system(draft) }, { role: 'user', content: prepRequest(draft) }]
  const messages = [...base, { role: 'assistant', content: sheetJson(draft) }, { role: 'user', content: revisionRequest(change) }]
  onStatus('Rewriting the run sheet…')
  const r = await ask(messages, { signal, onStatus })
  const { obj, cutOff } = parseReply(r.content, extractJson)
  if (!obj) throw new Error('The revision did not come back as a run sheet. Try again.')
  Object.assign(draft, normalizeRunSheet(obj, normalizeSession, { minutes: draft.minutes }))
  draft.cutOff = cutOff || r.finish === 'length'
  draft.messages = [...base, { role: 'assistant', content: r.content }]
  draft.revisions = [...(draft.revisions ?? []), String(change).slice(0, 300)]
  return draft
}

/** Continue a run sheet that was cut off. */
export async function continueRunSheet (draft, { signal, onStatus = () => {} } = {}) {
  const last = draft.session.beats.at(-1)?.id ?? ''
  const messages = [...(draft.messages ?? []).slice(0, 2), { role: 'assistant', content: sheetJson(draft) }, {
    role: 'user',
    content: `Your reply was cut off before it finished. Continue it.\n${last ? `If beat "${last}" is unfinished, give ONE complete version of it (same id) first in "beats", then the beats after it.` : ''}\nReply with a JSON object holding ONLY what is still missing: new or corrected "beats", and any of "dashboard", "groundTruth", "npcNotes", "hooks", "clocks", "endings", "contingencies", "assets" and "runSheet" parts not written yet. Return the JSON object only.`
  }]
  onStatus('Continuing the run sheet…')
  const r = await ask(messages, { signal, onStatus })
  const { obj, cutOff } = parseReply(r.content, extractJson)
  if (!obj) throw new Error('The continuation did not come back as JSON. Try again.')
  Object.assign(draft, mergeContinuation(draft, obj, normalizeSession, { minutes: draft.minutes }))
  draft.cutOff = cutOff || r.finish === 'length'
  return draft
}

// ------------------------------------------------------------------ to the Forge

/**
 * Send the run sheet to the Forge's Session tab: a new session journal the first time, the same one updated after
 * (the live log and recap stay). A "Run Sheet" page goes in front of the Forge's Script page. Returns the journal.
 */
export async function sendToSession (draft) {
  const html = runSheetHtml(draft)
  let j = draft.journalId ? game.journal.get(draft.journalId) : null
  if (j) {
    await j.setFlag(FORGE_ID, 'session', draft.session)
    const script = j.pages.find(p => p.name === 'Script')
    if (script) await script.update({ 'text.content': sessionToHtml(draft.session) })
    if (j.name !== draft.session.title) await j.update({ name: draft.session.title })
  } else {
    j = await createSessionJournal(draft.session, { prompt: draft.request, model: draft.model ?? getConnection('costoryteller.prep').model, place: '' })
  }
  const page = j.pages.find(p => p.name === 'Run Sheet')
  if (page) await page.update({ 'text.content': html })
  else await j.createEmbeddedDocuments('JournalEntryPage', [{ name: 'Run Sheet', type: 'text', sort: 50000, text: { format: CONST.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1, content: html } }])
  await j.setFlag(MODULE_ID, 'runSheet', draft.sheet)
  draft.journalId = j.id
  game.modules.get('vtm-chronicle-core')?.api?.wire?.emit?.('costoryteller.prepped', { title: draft.session.title, journalId: j.id })
  return j
}

/** Open the Forge's Session tab on that journal (or just the Forge, on an older one). */
export function openInForge (journalId) {
  const api = forgeApi()
  if (api?.openSession) return api.openSession(journalId)
  api?.open?.()
  ui.notifications.info(game.i18n.localize(`${MODULE_ID}.Prep.FindInResume`))
}
