/**
 * VtM Chronicle Suite — Co-Storyteller: running the night in Foundry
 *
 * The night in progress is named by the world setting `night` ({ journalId })
 * and kept on that Forge session journal under this module's flag, so a
 * reload or a second GM screen picks it up. While a night runs, the lead GM's
 * client watches: rolls (messy criticals and bestial failures, read here
 * when the Beast isn't on to report them), chat lines and rolls for the
 * spotlight, sheet changes (Hunger 4 and 5, Stains), and the Chronicle Wire
 * (frenzy, Compulsions, breaches, Heat, an SOS). The buttons the Storyteller
 * presses (post to chat, Hunger, Heat, a Night Desk clock) act at once,
 * because pressing them is the Storyteller's own decision; anything the AI
 * suggests still comes as a card.
 */

import { FORGE_ID, appendLiveEntry, addRecap } from './forge-bridge.js'
import { tablePcs } from './prep-world.js'
import { newNight, normalizeNight, readRoll, faces, rollAlert, wireAlert, sheetAlerts, addAlert, touch } from './live.js'
import { MODULE_ID } from './store.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const CORE_ID = 'vtm-chronicle-core'
const BEAST_ID = 'vtm-chronicle-beast'
const DESK_ID = 'vtm-chronicle-nightdesk'
const FEED_ID = 'vtm-chronicle-phone-feed'
const listeners = new Set()
const sheets = new Map()
let current = null
let saveTimer = null

const setting = (k, fallback) => { try { return game.settings.get(MODULE_ID, k) } catch { return fallback } }
const isLeadGM = () => { const lead = game.users?.activeGM; return lead ? lead.id === game.user.id : !!game.user?.isGM }
const sheetOf = a => ({ hunger: Number(a.system?.hunger?.value) || 0, stains: Number(a.system?.humanity?.stains) || 0, humanity: Number(a.system?.humanity?.value) || 0 })
const isPc = a => !!a && !a?.flags?.['vtm-chronicle-core']?.keptOut && a.hasPlayerOwner && a.type !== 'spc' && a.type !== 'group'

/** Tell the open window something changed. */
export const onNight = fn => { listeners.add(fn); return () => listeners.delete(fn) }
const changed = () => { for (const fn of listeners) { try { fn() } catch (err) { console.error(`${MODULE_ID} |`, err) } } }

// ------------------------------------------------------------------ the night

/** The session journals the Forge knows, newest first, marking the ones with a run sheet. */
export function sessionJournals () {
  return (game.journal?.contents ?? [])
    .filter(j => j.getFlag(FORGE_ID, 'generated') && j.getFlag(FORGE_ID, 'kind') === 'session')
    .map(j => ({ id: j.id, name: j.name, at: j.getFlag(FORGE_ID, 'at') ?? 0, runSheet: !!j.getFlag(MODULE_ID, 'runSheet'), wrapped: !!j.getFlag(FORGE_ID, 'recap') || !!j.getFlag(MODULE_ID, 'night')?.dawn?.saved }))
    .sort((a, b) => b.at - a.at)
}

/** The night running now (or null), with its journal, session and run sheet. */
export function getNight () {
  const id = setting('night', {})?.journalId
  const j = id ? game.journal?.get(id) : null
  if (!j) { current = null; return null }
  if (!current || current.journalId !== j.id) current = normalizeNight(j.getFlag(MODULE_ID, 'night') ?? { journalId: j.id, title: j.name })
  return current
}

export function nightJournal () {
  const n = getNight()
  return n ? game.journal.get(n.journalId) : null
}

export const nightSession = () => nightJournal()?.getFlag(FORGE_ID, 'session') ?? null
export const nightSheet = () => nightJournal()?.getFlag(MODULE_ID, 'runSheet') ?? null

/** Save the night (soon, so a burst of rolls is one write). */
export function saveNight ({ now = false } = {}) {
  clearTimeout(saveTimer)
  const write = async () => {
    const j = nightJournal()
    if (!j || !current) return
    await j.unsetFlag(MODULE_ID, 'night')
    await j.setFlag(MODULE_ID, 'night', current)
  }
  if (now) return write()
  saveTimer = setTimeout(() => write().catch(err => console.error(`${MODULE_ID} |`, err)), 1200)
}

/** Dusk: start running a session journal tonight. A night already started on it carries on. */
export async function startNight (journalId) {
  const j = game.journal.get(journalId)
  if (!j) throw new Error('That session journal is gone.')
  const old = j.getFlag(MODULE_ID, 'night')
  current = old?.startedAt && !old.dawn?.saved ? normalizeNight(old) : newNight({ journalId: j.id, title: j.name, pcs: tablePcs() })
  primeSheets()
  // The record goes on the journal first: setting `night` makes every client (this one too) read it back
  await j.unsetFlag(MODULE_ID, 'night')
  await j.setFlag(MODULE_ID, 'night', current)
  await game.settings.set(MODULE_ID, 'night', { journalId: j.id })
  game.modules.get(CORE_ID)?.api?.wire?.emit?.('costoryteller.night', { title: `The night begins: ${j.name}`, source: MODULE_ID, data: { journalId: j.id } })
  changed()
  return current
}

/** Stop running the night (the record stays on the journal). */
export async function endNight () {
  await saveNight({ now: true })
  current = null
  await game.settings.set(MODULE_ID, 'night', {})
  changed()
}

export function markBeat (id) {
  const n = getNight()
  if (!n || n.beats.at(-1)?.id === id) return
  n.beats.push({ id, at: Date.now() })
  saveNight()
  changed()
}

/** A note on the night: kept here and in the Forge session's Live Log. */
export async function addNote (text) {
  const n = getNight()
  const t = String(text ?? '').trim()
  if (!n || !t) return
  n.notes.push({ at: Date.now(), text: t.slice(0, 2000) })
  const j = nightJournal()
  if (j) await appendLiveEntry(j, t)
  saveNight()
  changed()
}

export function useReserve (text) {
  const n = getNight()
  if (!n) return
  n.used = n.used.includes(text) ? n.used.filter(x => x !== text) : [...n.used, text]
  saveNight()
  changed()
}

export function dismissAlert (id) {
  const n = getNight()
  if (!n) return
  n.alerts = n.alerts.filter(a => a.id !== id)
  saveNight()
  changed()
}

/** A turn in the spotlight given by hand. */
export function giveSpotlight (actorId) {
  const n = getNight()
  if (!n) return
  touch(n, actorId)
  saveNight()
  changed()
}

export function setDawn (text, { saved = false } = {}) {
  const n = getNight()
  if (!n) return
  n.dawn = { at: Date.now(), text: String(text ?? ''), saved }
  saveNight()
  changed()
}

/** Save the Dawn recap: a "Dawn Recap" page in the session journal, and the session in the Chronicle History. */
export async function saveDawnRecap (recap) {
  const j = nightJournal()
  const n = getNight()
  if (!j || !n) return
  const html = `<div>${String(recap).split(/\n\s*\n/).map(p => `<p>${foundry.utils.escapeHTML(p.trim()).replace(/\n/g, '<br>')}</p>`).join('')}</div>`
  const page = j.pages.find(p => p.name === 'Dawn Recap')
  if (page) await page.update({ 'text.content': html })
  else await j.createEmbeddedDocuments('JournalEntryPage', [{ name: 'Dawn Recap', type: 'text', sort: 300000, text: { format: CONST.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1, content: html } }])
  await addRecap({ title: j.name, text: recap, source: 'session' })
  n.dawn = { ...(n.dawn ?? { at: Date.now(), text: '' }), saved: true }
  await saveNight({ now: true })
  game.modules.get(CORE_ID)?.api?.wire?.emit?.('costoryteller.dawn', { title: `Dawn: ${j.name} is in the Chronicle History`, severity: 'good', source: MODULE_ID, data: { journalId: j.id } })
  changed()
}

// ------------------------------------------------------------------ one-click pushes

/** Post read-aloud text (or an SPC's line) to chat, now. */
export async function postNow (text, { speaker = '' } = {}) {
  const body = String(text ?? '').split(/\n\s*\n/).map(p => `<p>${foundry.utils.escapeHTML(p.replace(/^\s*>\s?/gm, '').trim()).replace(/\n/g, '<br>')}</p>`).join('')
  await ChatMessage.create({ content: `<div class="vtm-cost-chat ${speaker ? 'is-spc' : 'is-narration'}">${body}</div>`, speaker: speaker ? { alias: speaker } : { alias: game.i18n.localize(`${MODULE_ID}.Live.Narrator`) } })
}

/** Hunger up or down on a character's sheet. */
export async function pushHunger (actorId, by) {
  const a = game.actors.get(actorId)
  if (!a) return
  const v = Math.max(0, Math.min(5, (Number(a.system?.hunger?.value) || 0) + by))
  await a.update({ 'system.hunger.value': v })
  return v
}

export const heatAvailable = () => !!game.modules.get(FEED_ID)?.active && !!game.modules.get(FEED_ID)?.api?.setHeat
export const heatNow = () => { try { return Number(game.modules.get(FEED_ID)?.api?.getHeat?.()?.level) || 0 } catch { return 0 } }

/** Masquerade Heat (Nightfeed) up or down by one. */
export async function pushHeat (by, note = '') {
  const api = game.modules.get(FEED_ID)?.api
  if (!api?.setHeat) return
  const level = Math.max(0, Math.min(5, heatNow() + by))
  await api.setHeat({ level, ...(note ? { note } : {}) })
  return level
}

export const deskAvailable = () => !!game.modules.get(DESK_ID)?.active
const desk = () => { try { return game.settings.get(DESK_ID, 'desk') ?? {} } catch { return {} } }

/** The Night Desk's clocks. */
export const deskClocks = () => (desk().clocks ?? [])

/**
 * Put a run sheet clock on the Night Desk, or tick one already there (matched by name). Returns the clock.
 * A Night Desk clock tied to a coterie's Heat raises it only through the Night Desk's own buttons.
 */
export async function pushClock ({ name, segments = 6, progress = 0 }, { tick = 0 } = {}) {
  if (!deskAvailable()) return null
  const d = desk()
  const clocks = (d.clocks ?? []).map(c => ({ ...c }))
  let c = clocks.find(x => String(x.name).toLowerCase() === String(name).toLowerCase())
  if (!c) {
    c = { id: foundry.utils.randomID(), name, size: Math.max(2, Math.min(12, Number(segments) || 6)), filled: Math.max(0, Number(progress) || 0), heat: '' }
    clocks.push(c)
  }
  c.filled = Math.max(0, Math.min(c.size, c.filled + tick))
  await game.settings.set(DESK_ID, 'desk', { ...d, clocks })
  game.modules.get(DESK_ID)?.api?.refresh?.()
  return c
}

export const openNightDesk = () => game.modules.get(DESK_ID)?.api?.open?.()

// ------------------------------------------------------------------ watching the table

function primeSheets () {
  sheets.clear()
  for (const a of chronicleActors()) if (isPc(a)) sheets.set(a.id, sheetOf(a))
}

function onChat (m) {
  const n = getNight()
  if (!n || !isLeadGM()) return
  const speaker = globalThis.ChatMessage?.getSpeakerActor?.(m.speaker)
  const author = m.author ?? m.user
  const actor = isPc(speaker) ? speaker : (author && !author.isGM ? author.character : null)
  if (!isPc(actor)) return
  touch(n, actor.id, Date.now(), m.rolls?.length ? 1 : 0.5)
  // The Beast reports messy criticals and bestial failures on the wire; read them here only when it is off
  const roll = m.rolls?.[0]
  if (!game.modules.get(BEAST_ID)?.active && roll?.options?.system === 'vampire' && !/rouse/i.test(String(roll.options?.title ?? ''))) {
    const r = readRoll({ regular: faces(roll.terms?.[0]), hunger: faces(roll.terms?.[2]), difficulty: Number(roll.options?.difficulty) || 0 })
    addAlert(n, rollAlert(actor.name, r, { title: String(roll.options?.title ?? '').trim(), actorId: actor.id }))
  }
  saveNight()
  changed()
}

function onActor (actor) {
  if (!isPc(actor)) return
  const was = sheets.get(actor.id)
  const now = sheetOf(actor)
  sheets.set(actor.id, now)
  const n = getNight()
  if (!n || !was || !isLeadGM()) return
  let any = false
  for (const a of sheetAlerts(actor.name, was, now, { actorId: actor.id })) any = addAlert(n, a) || any
  if (any) { saveNight(); changed() }
}

function onWire (ev) {
  const n = getNight()
  if (!n || !isLeadGM() || String(ev?.source) === MODULE_ID) return
  if (addAlert(n, wireAlert(ev))) { saveNight(); changed() }
}

/** Start watching (GM clients; only the lead GM records). */
export function installWatchers () {
  primeSheets()
  Hooks.on('createChatMessage', onChat)
  Hooks.on('updateActor', onActor)
  Hooks.on(`${CORE_ID}.wire`, onWire)
  // Another GM's client saved the night: drop the cached copy so the next read is fresh
  Hooks.on('updateJournalEntry', j => { if (current && j.id === current.journalId && !isLeadGM()) { current = null; changed() } })
  // A night started or ended (here or on another GM screen): getNight() reloads when the journal differs
  Hooks.on('updateSetting', s => { if (s.key === `${MODULE_ID}.night`) { if (!isLeadGM()) current = null; changed() } })
}
