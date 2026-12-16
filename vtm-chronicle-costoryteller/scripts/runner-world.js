/**
 * VtM Chronicle Suite — Co-Storyteller: the Session Runner in Foundry (0.13.0)
 *
 * Reads the table off the sheets (the player characters present and every
 * SPC met tonight: Hunger, Health, Willpower, Humanity, Stains), the
 * chronicle clock, the weather and Heat; asks the model for the outline and
 * for each piece written during play; keeps the runs in one GM-only
 * journal; and turns the suite's automatic texts and posts off while the
 * Quiet table switch is on. Nothing here messages the players: the only
 * thing that reaches them is a read-aloud the Storyteller posts to chat.
 */

import { chronicleCity, requestContext, presentNames, extractJson, MEMORY_PRECEDENCE, TONE_NOTE, castOfWorld, takeRealNames, settleRealNames, realNamesOn, addRecap, FORGE_ID, normalizeSession, forgeApi } from './forge-bridge.js'
import { readRoll, faces } from './live.js'
import { callModel } from './model.js'
import { findActor, sheetText } from './tools.js'
import { MODULE_ID } from './store.js'
import { normalizeSheet, runSheetSummary } from './prep.js'
import { namesForNewPeople } from './agent.js'
import { DEFAULT_NAME, DEFAULT_PERSONA } from './persona.js'
import {
  normalizeState, tableBlock, storySoFar, runnerSystem, outlineRequest, placeRequest, dialogueRequest, turnRequest, encounterRequest, eventRequest,
  missionRequest, askRequest, recapRequest, normalizeOutline, normalizeTurn, NORMALIZE, newRun, normalizeRun, addEntry, meet, readJson, findIn,
  gistOf, quietPlan, KEEP_RUNS, parsePool, rollResult, beastNote, beastRequest, normalizeBeast, normalizePerson, personKey, rememberFrom, memoryBlock,
  normalizePocketName, pocketRequest, uid,
  depthNote, normalizeDepth, progressLine, thinkingFor
} from './runner.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

// Core 0.9.0: rolls by a character kept out of the Chronicle are left alone.
const keptOutMsg = m => !!globalThis.ChatMessage?.getSpeakerActor?.(m?.speaker)?.flags?.['vtm-chronicle-core']?.keptOut



const NAME = 'VtM Session Runner (GM only)'
const AREA = 'costoryteller.runner'
const CALENDAR_ID = 'vtm-chronicle-phone-calendar'
const WEATHER_ID = 'vtm-chronicle-phone-weather'
const FEED_ID = 'vtm-chronicle-phone-feed'
const HEAT_ID = 'vtm-chronicle-heat'
const listeners = new Set()
let saveTimer = null
let current = null

const setting = (k, fallback) => { try { return game.settings.get(MODULE_ID, k) } catch { return fallback } }
const findStore = () => game.journal?.find(j => j.getFlag(MODULE_ID, 'isRunner'))
const isLeadGM = () => { const lead = game.users?.activeGM; return lead ? lead.id === game.user.id : !!game.user?.isGM }

export const onRunner = fn => { listeners.add(fn); return () => listeners.delete(fn) }
const changed = () => { for (const fn of listeners) { try { fn() } catch (err) { console.error(`${MODULE_ID} |`, err) } } }

// ------------------------------------------------------------------ the table

const isVampire = a => a.type === 'vampire' || String(a.system?.spcType ?? '').toLowerCase() === 'vampire'
const strip = s => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

/** One actor's live state. */
export function actorState (a, pc = false) {
  const s = a.system ?? {}
  const h = s.headers ?? {}
  return normalizeState({
    id: a.id,
    name: a.name,
    pc,
    player: pc ? game.users?.find(u => !u.isGM && u.character?.id === a.id)?.name ?? '' : '',
    clan: a.items?.find(i => i.type === 'clan')?.name ?? '',
    kind: a.type === 'spc' ? String(s.spcType ?? '') : a.type,
    predator: pc ? a.items?.find(i => /predator/i.test(i.type))?.name ?? '' : '',
    hunger: Number(s.hunger?.value) || 0,
    humanity: s.humanity ? Number(s.humanity.value) || 0 : 7,
    stains: Number(s.humanity?.stains) || 0,
    potency: Number(s.blood?.potency) || 0,
    health: s.health,
    willpower: s.willpower,
    ambition: pc ? strip(h.ambition) : '',
    desire: pc ? strip(h.desire) : '',
    img: a.img,
    vampire: isVampire(a) || (a.type === 'spc' && s.hunger?.value != null && !s.spcType)
  })
}

/** Every player character in the world (picked or not). */
export const allPcs = () => chronicleActors().filter(a => a.hasPlayerOwner && !['group', 'spc'].includes(a.type)).map(a => actorState(a, true))

/** The table for a run: the PCs present and the SPCs met. */
export function statesFor (run) {
  const pcs = (run?.pcIds?.length ? run.pcIds.map(id => game.actors?.get(id)).filter(Boolean) : chronicleActors().filter(a => a.hasPlayerOwner && !['group', 'spc'].includes(a.type)))
  const met = (run?.met ?? []).map(m => (m.actorId && game.actors?.get(m.actorId)) || findActor(m.name)).filter(a => a && !a.hasPlayerOwner)
  const seen = new Set()
  return [...pcs.map(a => actorState(a, true)), ...met.map(a => actorState(a, false))].filter(s => (seen.has(s.id) ? false : seen.add(s.id)))
}

/** The in-game date and time from the Calendar, or null. */
export function gameNow () {
  try {
    const api = game.modules.get(CALENDAR_ID)?.active ? game.modules.get(CALENDAR_ID).api : null
    const d = api?.getCurrentDate?.()
    return d instanceof Date ? d : d ? new Date(d) : null
  } catch { return null }
}

function clock () {
  try {
    const api = game.modules.get(CALENDAR_ID)?.active ? game.modules.get(CALENDAR_ID).api : null
    const d = api?.getCurrentDate?.()
    if (!d) return { text: '', year: '' }
    return { text: `${api.formatDateFull?.(d) ?? d.toDateString()}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, year: String(d.getFullYear()) }
  } catch { return { text: '', year: '' } }
}

function weather () {
  try {
    const w = game.modules.get(WEATHER_ID)?.active ? game.modules.get(WEATHER_ID).api?.getWeatherDisplay?.() : null
    if (!w) return ''
    return [w.condition, w.temp != null && `${w.temp}°`, w.moon && `${w.moon} moon`, w.untilDawn && `${w.untilDawn} until dawn`, w.advisory].filter(Boolean).join(', ')
  } catch { return '' }
}

function heat () {
  try {
    const feed = game.modules.get(FEED_ID)?.active ? game.settings.get(FEED_ID, 'heat') : null
    const parts = []
    if (feed) parts.push(`${Number(feed.level) || 0} of 5${feed.note ? ` ("${feed.note}")` : ''}`)
    if (game.modules.get(HEAT_ID)?.active) {
      const api = game.modules.get(HEAT_ID).api
      const rows = chronicleActors().filter(a => a.hasPlayerOwner && a.type !== 'group').map(a => { try { const n = Number(api?.get?.(a.id)?.level) || 0; return n ? `${a.name} wanted ${n}/5` : '' } catch { return '' } }).filter(Boolean)
      if (rows.length) parts.push(rows.join(', '))
    }
    return parts.join('; ')
  } catch { return '' }
}

/** 1.5.1: the suite's night hours (Phone settings sunsetTime / sunriseTime; house rule 19:00 and 06:00). */
function nightHours () {
  const get = (k, d) => { try { return game.settings.get('vtm-chronicle-phone', k) || d } catch { return d } }
  const fmt = hm => { const [h, m] = String(hm).split(':').map(Number); if (!Number.isFinite(h)) return hm; return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
  return `Kindred wake at ${fmt(get('sunsetTime', '19:00'))}; dawn (sunrise) is at ${fmt(get('sunriseTime', '06:00'))}. Use these times, never a guess.`
}

/** The facts that go with every request. */
export function tableNow (run) {
  const c = clock()
  const scene = run?.outline?.scenes?.find(s => s.id === run.scene)
  return { states: statesFor(run), time: c.text, hours: nightHours(), year: c.year, weather: weather(), heat: heat(), where: run?.where ?? '', scene: scene ? `${scene.title}${scene.place ? ` at ${scene.place}` : ''}: ${scene.goal}` : '', focus: run?.focus ?? '' }
}

/** Places the Storyteller might type: the outline's, then the Forge's Lore places and the scenes. */
export function placeChoices (run) {
  const out = [...(run?.outline?.places ?? []).map(p => p.name)]
  for (const j of game.journal?.contents ?? []) if (j.getFlag(FORGE_ID, 'kind') === 'lore') out.push(j.name)
  for (const s of game.scenes?.contents ?? []) out.push(s.name)
  return [...new Set(out.filter(Boolean))].slice(0, 200)
}

/** People the Storyteller might type: the outline's SPCs, then the cast. */
export function peopleChoices (run) {
  let cast = []
  try { cast = castOfWorld().map(c => c.name) } catch { cast = chronicleActors().filter(a => !a.hasPlayerOwner).map(a => a.name) }
  return [...new Set([...(run?.outline?.spcs ?? []).map(p => p.name), ...cast].filter(Boolean))].slice(0, 300)
}

/** Prepped sessions (Prep's run sheets sent to the Forge), newest first. */
export function preppedSessions () {
  return (game.journal?.contents ?? [])
    .filter(j => j.getFlag(FORGE_ID, 'kind') === 'session' && j.getFlag(MODULE_ID, 'runSheet'))
    .map(j => ({ id: j.id, name: j.name, at: j.getFlag(FORGE_ID, 'at') ?? 0 }))
    .sort((a, b) => b.at - a.at)
}

function preppedText (id) {
  const j = id ? game.journal?.get(id) : null
  if (!j) return ''
  try {
    const session = normalizeSession(j.getFlag(FORGE_ID, 'session') ?? {})
    const sheet = normalizeSheet(j.getFlag(MODULE_ID, 'runSheet') ?? {})
    return runSheetSummary({ session, sheet })
  } catch (err) {
    console.warn(`${MODULE_ID} | prepped session`, err)
    return ''
  }
}

// ------------------------------------------------------------------ storing runs

export const listRuns = () => (findStore()?.getFlag(MODULE_ID, 'runs') ?? []).map(normalizeRun).sort((a, b) => b.startedAt - a.startedAt)

/** The run going now, or null. */
export function getRun () {
  const id = setting('runner', {})?.id
  if (!id) { current = null; return null }
  if (!current || current.id !== id) current = listRuns().find(r => r.id === id) ?? null
  return current
}

async function writeRuns (runs) {
  let j = findStore()
  if (!j) j = await JournalEntry.create({ name: NAME, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { [MODULE_ID]: { isRunner: true, runs: [] } } })
  await j.unsetFlag(MODULE_ID, 'runs')
  await j.setFlag(MODULE_ID, 'runs', runs)
}

/** Save the run (soon, so a burst of clicks is one write). */
export function saveRun ({ now = false } = {}) {
  clearTimeout(saveTimer)
  const write = async () => {
    if (!current) return
    const others = listRuns().filter(r => r.id !== current.id)
    await writeRuns([current, ...others].sort((a, b) => b.startedAt - a.startedAt).slice(0, KEEP_RUNS))
  }
  if (now) return write()
  saveTimer = setTimeout(() => write().catch(err => console.error(`${MODULE_ID} |`, err)), 800)
}

export function touchRun () { saveRun(); changed() }

// 1.7.3: when an ended run is opened again, its end time, so closing it puts the run back as ended
const reopened = new Map()

/** Pick up an earlier run again. */
export async function resumeRun (id) {
  const r = listRuns().find(x => x.id === id)
  if (!r) return null
  if (r.endedAt) reopened.set(r.id, r.endedAt)
  r.endedAt = 0
  current = r
  await game.settings.set(MODULE_ID, 'runner', { id: r.id })
  await saveRun({ now: true })
  primeHunger(r)
  changed()
  return r
}

/** 1.7.3: put the run away without ending it (no journal, no recap); it stays in the Earlier list. */
export async function closeRun () {
  clearTimeout(saveTimer)
  if (current) {
    if (reopened.has(current.id)) current.endedAt = reopened.get(current.id)
    reopened.delete(current.id)
    await saveRun({ now: true })
  }
  current = null
  await game.settings.set(MODULE_ID, 'runner', {})
  changed()
}

export async function deleteRun (id) {
  await writeRuns(listRuns().filter(r => r.id !== id))
  if (current?.id === id) { current = null; await game.settings.set(MODULE_ID, 'runner', {}) }
  changed()
}

// ------------------------------------------------------------------ the model

function system (year) {
  const name = setting('personaName', '') || DEFAULT_NAME
  const city = chronicleCity()
  const persona = String(setting('persona', '') || DEFAULT_PERSONA).replace(/\{name\}/g, name).replace(/\{city\}/g, city)
  return runnerSystem({ city, year, tone: TONE_NOTE, precedence: MEMORY_PRECEDENCE, name, persona })
}

/** 1.5.0: the depth dial (client setting runnerDepth). */
export const runnerDepth = () => normalizeDepth(setting('runnerDepth', 'normal'))
export async function setRunnerDepth (d) { await game.settings.set(MODULE_ID, 'runnerDepth', normalizeDepth(d)); changed() }
// Quick reads a lighter slice of the chronicle: the Always pages come first in the context, so the cut keeps them
const QUICK_CONTEXT = 24000

async function context (about, present, { full = false } = {}) {
  try {
    const got = await requestContext({ about, present: present ?? presentNames?.() ?? [], pressures: true })
    if (!full && runnerDepth() === 'quick' && got.text.length > QUICK_CONTEXT) return `${got.text.slice(0, QUICK_CONTEXT)}\n[…the rest of the chronicle left out for a quick answer]`
    return got.text
  } catch (err) {
    console.warn(`${MODULE_ID} | runner context`, err)
    return ''
  }
}

async function names (about, cast = 6) {
  if (!realNamesOn?.()) return { pool: [], text: '' }
  try {
    const got = await takeRealNames({ request: about, cast, city: chronicleCity() })
    return { pool: got.pool ?? [], text: namesForNewPeople(got.pool) }
  } catch (err) {
    console.warn(`${MODULE_ID} | real names`, err)
    return { pool: [], text: '' }
  }
}

async function settle (pool, obj) {
  if (!pool?.length) return
  try { await settleRealNames(pool, JSON.stringify(obj ?? {}), 'Session Runner') } catch (err) { console.warn(`${MODULE_ID} | real names`, err) }
}

/** One JSON request. Retries once without JSON mode if the reply can't be read. */
async function askJson (year, user, { signal, onStatus, label = 'Writing', dial = true, thinking: think } = {}) {
  // 1.5.0: the depth dial shapes every request except the outline (always full)
  const note = dial ? depthNote(runnerDepth()) : ''
  const messages = [{ role: 'system', content: system(year) }, { role: 'user', content: note ? `${user}\n\n${note}` : user }]
  const thinking = think !== undefined ? think : dial ? thinkingFor(runnerDepth()) : null
  const go = json => callModel(messages, { json, temperature: 0.9, timeout: 300000, signal, area: AREA, thinking, beat: true, onText: (t, m) => onStatus?.(progressLine(label, t, m)) })
  // 1.4.0: an empty answer from the service gets one more try (the dry run's outline came back empty once)
  let r
  try { r = await go(true) } catch (err) {
    if (!/empty answer/i.test(err?.message ?? '') || signal?.aborted) throw err
    onStatus?.(`${label} again (the AI sent back nothing)…`)
    r = await go(false)
  }
  let obj = readJson(r.content, extractJson)
  if (!obj) {
    onStatus?.(`${label} again (the reply could not be read)…`)
    r = await go(false)
    obj = readJson(r.content, extractJson)
  }
  if (!obj) throw new Error(r.finish === 'length' ? 'The reply was cut off. Raise "Longest reply" in the Forge\'s Connection tab, then try again.' : 'The reply did not come back in a shape the Runner can read. Try again.')
  return obj
}

/** Start a session: a new run, then its outline. */
export async function startRun ({ focus = '', plan = '', pcIds = [], minutes = 240, prepId = '' } = {}, { signal, onStatus = () => {} } = {}) {
  const run = newRun({ focus, plan, pcIds, minutes, prepId })
  current = run
  primeHunger(run)
  await game.settings.set(MODULE_ID, 'runner', { id: run.id })
  await saveRun({ now: true })
  changed()
  await writeOutline(run, { signal, onStatus })
  return run
}

/** (Re)write the outline of a run. */
export async function writeOutline (run, { signal, onStatus = () => {} } = {}) {
  onStatus('Reading the chronicle and the sheets…')
  const t = tableNow(run)
  const pcNames = t.states.filter(s => s.pc).map(s => s.name)
  const ctx = await context([run.focus, String(run.plan ?? '').slice(0, 1500), ...pcNames, 'tonight session threads'].filter(Boolean).join('\n'), undefined, { full: true })
  const n = await names(`tonight's session in ${chronicleCity()}: new SPCs, encounters`, 10)
  const user = outlineRequest({ table: tableBlock(t), context: ctx, focus: run.focus, plan: run.plan, prepped: preppedText(run.prepId), minutes: run.minutes, names: n.text })
  onStatus('Writing tonight\'s outline…')
  const obj = await askJson(t.year, user, { signal, onStatus, label: 'Writing tonight\'s outline', dial: false })
  await settle(n.pool, obj)
  run.outline = normalizeOutline(obj)
  if (!run.log.some(e => e.kind === 'intro')) addEntry(run, 'intro', `Intro: ${run.outline.title}`, run.outline.intro)
  else { const e = run.log.find(x => x.kind === 'intro'); e.data = run.outline.intro; e.title = `Intro: ${run.outline.title}`; e.gist = gistOf('intro', e.data) }
  run.scene = run.outline.scenes[0]?.id ?? ''
  await saveRun({ now: true })
  changed()
  warmUp(run)
  if (!run.pocket?.length) fillPocket(run).catch(err => console.warn(`${MODULE_ID} | name pocket`, err))
  return run
}

/** The description of a place (nothing on the log yet). */
async function placeData (run, place, { doing = '', signal, onStatus = () => {} } = {}) {
  const known = findIn(run.outline?.places, place)
  const t = tableNow(run)
  t.where = known?.name ?? place
  const lore = (game.journal?.contents ?? []).find(j => j.getFlag(FORGE_ID, 'kind') === 'lore' && j.name.toLowerCase() === String(place).toLowerCase())
  const loreText = lore ? lore.pages.contents.map(p => strip(p.text?.content)).join('\n').slice(0, 4000) : ''
  const ctx = await context(`${place}\n${doing}`)
  const n = await names(`people at ${place}`, 4)
  const user = placeRequest({ table: tableBlock(t), story: storySoFar(run.log), context: [ctx, n.text].filter(Boolean).join('\n\n'), place, known, doing, sheet: loreText })
  const obj = await askJson(t.year, user, { signal, onStatus, label: `Describing ${place}` })
  await settle(n.pool, obj)
  const d = NORMALIZE.place(obj)
  d.name ||= known?.name ?? place
  return d
}

/**
 * 1.7.0: the voice test (updates/runner-voice-test.js): the same place request as "They go to", built
 * from a run but written nowhere, with the system text and the preset area swappable. GM only.
 */
export async function placeVoiceSample (run, place, { mapSystem = s => s, area = AREA, signal } = {}) {
  const known = findIn(run.outline?.places, place)
  const t = tableNow(run)
  t.where = known?.name ?? place
  const ctx = await context(place)
  const user = placeRequest({ table: tableBlock(t), story: storySoFar(run.log), context: ctx, place, known, doing: '', sheet: '' })
  const note = depthNote(runnerDepth())
  const messages = [{ role: 'system', content: mapSystem(system(t.year)) }, { role: 'user', content: note ? `${user}\n\n${note}` : user }]
  const r = await callModel(messages, { json: true, temperature: 0.9, timeout: 300000, signal, area })
  return { data: NORMALIZE.place(readJson(r.content, extractJson) ?? {}), system: messages[0].content }
}

/** Describe a place the players arrive at. Sets where they are. Uses the warm copy when there is one. */
export async function describePlace (run, place, { doing = '', signal, onStatus = () => {} } = {}) {
  const known = findIn(run.outline?.places, place)
  run.where = known?.name ?? place
  const d = (!doing && await takeWarm(run, 'place', known?.name ?? place, onStatus)) || await placeData(run, place, { doing, signal, onStatus })
  const e = addEntry(run, 'place', d.name, d)
  touchRun()
  return e
}

/** Who an SPC name means: the sheet if there is one (not a player character). */
function spcActor (run, spc) {
  const known = findIn(run.outline?.spcs, spc)
  const a = findActor(known?.name ?? spc)
  const actor = a && !a.hasPlayerOwner ? a : null
  return { known, actor, name: actor ? actor.name : (known?.name ?? spc) }
}

/** Branching dialogue for an SPC (nothing on the log yet). */
async function dialogueData (run, spc, { situation = '', signal, onStatus = () => {} } = {}) {
  const { known, actor: a, name } = spcActor(run, spc)
  const t = tableNow(run)
  let sheet = ''
  if (a) {
    try {
      const entry = castOfWorld({ all: true }).find(e => e.id === a.id)
      sheet = [sheetText(a), entry?.bio && `STORY\n${String(entry.bio).slice(0, 4000)}`].filter(Boolean).join('\n\n')
    } catch { sheet = sheetText(a) }
  }
  const ctx = await context(`${name}\n${situation}`)
  const memory = memoryBlock(personOf(name, a?.id ?? ''))
  const user = dialogueRequest({ table: tableBlock(t), story: storySoFar(run.log), context: ctx, spc: name, sheet, known, situation, where: run.where, memory })
  const obj = await askJson(t.year, user, { signal, onStatus, label: `Writing ${name}'s dialogue` })
  const d = NORMALIZE.dialogue(obj)
  d.spc ||= name
  d.actorId = a?.id ?? ''
  return d
}

/** Branching dialogue for an SPC. Adds them to who was met tonight. Uses the warm copy when there is one. */
export async function writeDialogue (run, spc, { situation = '', signal, onStatus = () => {} } = {}) {
  const { name, actor } = spcActor(run, spc)
  meet(run, name, actor?.id ?? '')
  const d = (await takeWarm(run, 'spc', name, onStatus)) || await dialogueData(run, spc, { situation, signal, onStatus })
  const e = addEntry(run, 'dialogue', `Talking to ${d.spc}`, d)
  await rememberPerson(run, d)
  touchRun()
  return e
}

/** The next turn of a live conversation. */
export async function continueDialogue (run, entryId, said, { result = '', signal, onStatus = () => {} } = {}) {
  const e = run.log.find(x => x.id === entryId)
  if (!e) return null
  const t = tableNow(run)
  const obj = await askJson(t.year, turnRequest({ table: tableBlock(t), dialogue: e.data, said, result }), { signal, onStatus, label: `${e.data.spc} answers` })
  const turn = normalizeTurn({ ...obj, said, result, at: Date.now() })
  e.data.turns = [...(e.data.turns ?? []), turn]
  if (turn.attitude) e.data.attitude = turn.attitude
  e.gist = gistOf('dialogue', e.data)
  await rememberPerson(run, e.data, turn)
  touchRun()
  return turn
}

/** A random encounter: from a table row, or fresh. */
export async function writeEncounter (run, seed = null, { signal, onStatus = () => {} } = {}) {
  const t = tableNow(run)
  const ctx = await context(`${seed?.title ?? 'random encounter'}\n${run.where}`)
  const n = await names(`a random encounter in ${chronicleCity()}`, 4)
  const obj = await askJson(t.year, encounterRequest({ table: tableBlock(t), story: storySoFar(run.log), context: [ctx, n.text].filter(Boolean).join('\n\n'), seed, where: run.where }), { signal, onStatus, label: 'Writing the encounter' })
  await settle(n.pool, obj)
  const d = NORMALIZE.encounter(obj)
  if (seed) d.roll = seed.roll
  const e = addEntry(run, 'encounter', d.title || seed?.title || 'Encounter', d)
  touchRun()
  return e
}

export async function writeEvent (run, seed = null, { about = '', signal, onStatus = () => {} } = {}) {
  const t = tableNow(run)
  const ctx = await context(`${seed?.title ?? about ?? ''}\nthreads factions city`)
  const n = await names(`an event in ${chronicleCity()}`, 3)
  const obj = await askJson(t.year, eventRequest({ table: tableBlock(t), story: storySoFar(run.log), context: [ctx, n.text].filter(Boolean).join('\n\n'), seed, about }), { signal, onStatus, label: 'Writing the event' })
  await settle(n.pool, obj)
  const d = NORMALIZE.event(obj)
  if (seed) run.done[`event:${seed.id}`] = true
  const e = addEntry(run, 'event', d.title || seed?.title || 'Event', d)
  touchRun()
  return e
}

export async function writeMission (run, seed = null, { about = '', signal, onStatus = () => {} } = {}) {
  const t = tableNow(run)
  const ctx = await context(`${seed ? `${seed.title} ${seed.giver}` : about}\nmission job favor`)
  const n = await names('a mission giver and the people in it', 4)
  const obj = await askJson(t.year, missionRequest({ table: tableBlock(t), story: storySoFar(run.log), context: [ctx, n.text].filter(Boolean).join('\n\n'), seed, about }), { signal, onStatus, label: 'Writing the mission' })
  await settle(n.pool, obj)
  const d = NORMALIZE.mission(obj)
  if (seed) d.outlineId = seed.id
  const e = addEntry(run, 'mission', d.title || seed?.title || 'Mission', d)
  touchRun()
  return e
}

/** A free question, streamed as Markdown. */
export async function askRunner (run, question, { signal, onText = () => {} } = {}) {
  const t = tableNow(run)
  const ctx = await context(question)
  const messages = [{ role: 'system', content: system(t.year).replace(/- Reply with ONE JSON object only[^\n]*\n/, '- Reply in Markdown.\n') }, { role: 'user', content: askRequest({ table: tableBlock(t), story: storySoFar(run.log), context: ctx, question, where: run.where }) }]
  const r = await callModel(messages, { temperature: 0.85, timeout: 240000, signal, area: AREA, thinking: thinkingFor(runnerDepth()), onText })
  const e = addEntry(run, 'ask', question.slice(0, 120), { question, answer: r.content })
  touchRun()
  return e
}

/** Write the recap and put it in the Chronicle History. */
export async function writeRecap (run, { signal, onStatus = () => {} } = {}) {
  onStatus('Writing the recap…')
  const messages = [{ role: 'system', content: system(tableNow(run).year).replace(/- Reply with ONE JSON object only[^\n]*\n/, '- Reply in Markdown.\n') }, { role: 'user', content: recapRequest({ title: run.outline?.title ?? 'Tonight', log: run.log.filter(e => e.kind !== 'ask') }) }]
  const r = await callModel(messages, { temperature: 0.6, timeout: 240000, signal, area: AREA, beat: true, onText: (t, m) => onStatus(progressLine('Writing the recap', t, m)) })
  run.recap = r.content.trim()
  await addRecap({ title: run.outline?.title ?? 'Session', text: run.recap, source: 'session' })
  touchRun()
  return run.recap
}

// ------------------------------------------------------------------ at the table

/** Post read-aloud text to chat (the Storyteller's own click). */
export async function postToChat (text, { speaker = '' } = {}) {
  const body = String(text ?? '').split(/\n\s*\n/).map(p => `<p>${foundry.utils.escapeHTML(p.replace(/^\s*>\s?/gm, '').trim()).replace(/\n/g, '<br>')}</p>`).join('')
  if (!body) return
  await ChatMessage.create({ content: `<div class="vtm-cost-chat ${speaker ? 'is-spc' : 'is-narration'}">${body}</div>`, speaker: { alias: speaker || game.i18n.localize(`${MODULE_ID}.Live.Narrator`) } })
}

/** Hunger up or down on a sheet. */
export async function bumpHunger (actorId, by) {
  const a = game.actors?.get(actorId)
  if (!a) return
  await a.update({ 'system.hunger.value': Math.max(0, Math.min(5, (Number(a.system?.hunger?.value) || 0) + by)) })
}

/** A roll or a note on the log, by hand. */
export function logNote (run, text, kind = 'note') {
  const t = String(text ?? '').trim()
  if (!t) return
  addEntry(run, kind, t.slice(0, 120), { text: t })
  touchRun()
}

/** End the session: everything goes into a journal (outline, log, recap). */
export async function endRun (run) {
  run.endedAt = Date.now()
  coolDown(run)
  await returnPocket(run)
  const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
  const p = t => String(t ?? '').split(/\n\s*\n/).map(x => `<p>${esc(x.trim()).replace(/\n/g, '<br>')}</p>`).join('')
  const o = run.outline
  const outlineHtml = o ? [
    `<h2>${esc(o.title)}</h2>${p(o.premise)}`,
    `<h3>Intro</h3><blockquote>${p(o.intro.readAloud)}</blockquote>${p(o.intro.gmNotes)}`,
    o.scenes.length ? `<h3>Scenes</h3>${o.scenes.map(s => `<h4>${esc(s.title)}${s.place ? ` — ${esc(s.place)}` : ''}</h4>${p(s.whatHappens)}<p><b>Stakes:</b> ${esc(s.stakes)}<br><b>If they fail:</b> ${esc(s.ifTheyFail)}</p>`).join('')}` : '',
    o.spcs.length ? `<h3>SPCs</h3><ul>${o.spcs.map(s => `<li><b>${esc(s.name)}</b>: ${esc(s.role)}. Wants ${esc(s.wants)}. Secret: ${esc(s.secret)}</li>`).join('')}</ul>` : '',
    o.missions.length ? `<h3>Missions</h3><ul>${o.missions.map(m => `<li><b>${esc(m.title)}</b> (${esc(m.giver)}): ${esc(m.objective)}. Reward: ${esc(m.reward)}</li>`).join('')}</ul>` : '',
    o.events.length ? `<h3>Events</h3><ul>${o.events.map(e => `<li><b>${esc(e.title)}</b> (${esc(e.trigger)}): ${esc(e.whatHappens)}</li>`).join('')}</ul>` : '',
    o.encounters.length ? `<h3>Encounters (d10)</h3><ol>${o.encounters.map(e => `<li><b>${esc(e.title)}</b>: ${esc(e.whatHappens)}</li>`).join('')}</ol>` : ''
  ].join('') : '<p>No outline.</p>'
  const logHtml = `<ul>${run.log.map(e => `<li><b>${new Date(e.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} ${esc(e.kind)}</b>: ${esc(e.title)}${e.gist ? ` — ${esc(e.gist)}` : ''}${e.note ? ` <i>(${esc(e.note)})</i>` : ''}</li>`).join('')}</ul>`
  const pages = [
    { name: 'Outline', type: 'text', sort: 100, text: { format: 1, content: outlineHtml } },
    { name: 'What happened', type: 'text', sort: 200, text: { format: 1, content: logHtml } },
    ...(run.recap ? [{ name: 'Recap', type: 'text', sort: 300, text: { format: 1, content: p(run.recap) } }] : [])
  ]
  let j = run.journalId ? game.journal?.get(run.journalId) : null
  if (j) {
    await j.deleteEmbeddedDocuments('JournalEntryPage', j.pages.contents.map(x => x.id))
    await j.createEmbeddedDocuments('JournalEntryPage', pages)
  } else {
    j = await JournalEntry.create({ name: `Session: ${o?.title ?? new Date(run.startedAt).toLocaleDateString()}`, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, pages, flags: { [MODULE_ID]: { runnerLog: run.id } } })
    run.journalId = j.id
  }
  await saveRun({ now: true })
  current = null
  await game.settings.set(MODULE_ID, 'runner', {})
  changed()
  return j
}

// ------------------------------------------------------------------ quiet table

const has = (m, k) => !!game.modules.get(m)?.active && game.settings.settings.has(`${m}.${k}`)
const read = (m, k) => { try { return game.settings.get(m, k) } catch { return undefined } }

/** Turn the suite's automatic texts and posts off; the old values are kept so the switch can put them back. */
export async function goQuiet () {
  const plan = quietPlan(read, has)
  const saved = { ...(setting('quietSaved', {}) ?? {}) }
  for (const p of plan) {
    if (!(`${p.module}.${p.key}` in saved)) saved[`${p.module}.${p.key}`] = p.from
    await game.settings.set(p.module, p.key, p.to)
  }
  await game.settings.set(MODULE_ID, 'quietSaved', saved)
  await game.settings.set(MODULE_ID, 'quietTable', true)
  return plan
}

/** Put back what Quiet table turned off. */
export async function goLoud () {
  const saved = setting('quietSaved', {}) ?? {}
  let n = 0
  for (const [k, v] of Object.entries(saved)) {
    const [m, ...rest] = k.split('.')
    const key = rest.join('.')
    if (!has(m, key)) continue
    await game.settings.set(m, key, v)
    n++
  }
  await game.settings.set(MODULE_ID, 'quietSaved', {})
  await game.settings.set(MODULE_ID, 'quietTable', false)
  return n
}

/** On load: the first time this version runs, Quiet table goes on (the Storyteller asked for it). */
export async function quietOnFirstLoad () {
  if (!game.user?.isGM || !isLeadGM()) return
  if (setting('quietFirstDone', false)) return
  await game.settings.set(MODULE_ID, 'quietFirstDone', true)
  if (!setting('quietTable', true)) return
  const plan = await goQuiet()
  if (plan.length) ui.notifications.info(game.i18n.format(`${MODULE_ID}.Runner.QuietDone`, { n: plan.length }), { permanent: true })
}

/** While Quiet table is on, put a setting back to quiet if something else turns it on. Not used: the Storyteller can switch any of them on by hand. */
export const quietRows = () => quietPlan(read, has).length

// ------------------------------------------------------------------ watching

/** Redraw the open Runner when a sheet at the table changes. */
export function installRunnerWatchers () {
  const r0 = getRun()
  if (r0) primeHunger(r0)
  Hooks.on('updateActor', a => {
    const r = getRun()
    if (!r || a?.flags?.['vtm-chronicle-core']?.keptOut) return
    const atTable = r.pcIds.length ? r.pcIds.includes(a.id) : a.hasPlayerOwner
    if (atTable) watchHunger(r, a)
    if (atTable || r.met.some(m => m.actorId === a.id || m.name === a.name)) changed()
  })
  Hooks.on('createChatMessage', m => { if (keptOutMsg(m)) return; try { onRollMessage(m) } catch (err) { console.error(`${MODULE_ID} |`, err) } })
  Hooks.on('updateSetting', s => { if (s.key === `${MODULE_ID}.runner`) { if (current && current.id !== setting('runner', {})?.id) current = null; changed() } })
}


// ------------------------------------------------------------------ 1.1.0: warm start

const warm = new Map() // `${runId}|${kind}|${name}` -> { promise, data, label }
let warmAbort = null
const wkey = (run, kind, name) => `${run.id}|${kind}|${String(name).toLowerCase().trim()}`
const warmOn = () => setting('warmStart', true) !== false

/** After the outline: quietly pre-write the first place and the first SPC, so the first two clicks come back at once. */
export function warmUp (run) {
  coolDown(run)
  if (!warmOn() || !run?.outline) return
  const o = run.outline
  const first = o.scenes[0]
  const place = findIn(o.places, first?.place ?? '')?.name || first?.place || o.places[0]?.name
  const spc0 = (place && o.spcs.find(p => p.where && p.where.toLowerCase() === place.toLowerCase())?.name) || o.spcs[0]?.name
  const spc = spc0 ? spcActor(run, spc0).name : ''
  warmAbort = new AbortController()
  const signal = warmAbort.signal
  const go = (kind, name, fn) => {
    if (!name) return
    const k = wkey(run, kind, name)
    const slot = { label: name, kind, data: null, failed: false }
    slot.promise = fn().then(d => { slot.data = d; changed(); return d }).catch(err => { slot.failed = true; if (err?.name !== 'AbortError') console.warn(`${MODULE_ID} | warm start`, err); changed(); return null })
    warm.set(k, slot)
  }
  go('place', place, () => placeData(run, place, { signal }))
  go('spc', spc, () => dialogueData(run, spc, { situation: place ? `at ${place}` : '', signal }))
  changed()
}

/** Stop warming and forget what was warmed for this run. */
export function coolDown (run) {
  warmAbort?.abort()
  warmAbort = null
  for (const k of [...warm.keys()]) if (!run || k.startsWith(`${run.id}|`)) warm.delete(k)
}

/** What is warm for the header: [{ kind, label, ready }]. */
export const warmState = run => [...warm.entries()].filter(([k, v]) => run && k.startsWith(`${run.id}|`) && !v.failed).map(([, v]) => ({ kind: v.kind, label: v.label, ready: !!v.data }))

/** Use a warm copy once (waiting for it if it is still being written). */
async function takeWarm (run, kind, name, onStatus = () => {}) {
  const k = wkey(run, kind, name)
  const slot = warm.get(k)
  if (!slot) return null
  warm.delete(k)
  if (!slot.data) onStatus(`Almost ready: ${name}…`)
  const d = slot.data ?? await slot.promise
  changed()
  return d ? foundry.utils.deepClone(d) : null
}

// ------------------------------------------------------------------ 1.1.0: people remembered across sessions

const safeKey = k => k.replace(/[^a-zA-Z0-9]/g, '_')
const peopleAll = () => findStore()?.getFlag(MODULE_ID, 'people') ?? {}

/** 1.2.0: everyone the Runner remembers, most recent first (for Vesper's read_session). */
export const listPeople = () => Object.values(peopleAll()).filter(p => p?.name).map(normalizePerson).sort((a, b) => b.at - a.at)

/** What the Runner remembers about someone, or null. */
export function personOf (name = '', actorId = '') {
  const all = peopleAll()
  const p = (actorId && all[safeKey(personKey('', actorId))]) || all[safeKey(personKey(name))] || Object.values(all).find(x => x?.name && name && x.name.toLowerCase() === String(name).toLowerCase())
  return p ? normalizePerson(p) : null
}

async function savePerson (p) {
  let j = findStore()
  if (!j) { await saveRun({ now: true }); j = findStore() }
  if (!j) return
  await j.setFlag(MODULE_ID, `people.${safeKey(personKey(p.name, p.actorId))}`, p)
}

async function rememberPerson (run, d, turn = null) {
  try {
    const was = personOf(d.spc, d.actorId) ?? { name: d.spc }
    await savePerson(rememberFrom(was, d, { session: run.outline?.title ?? '', turn }))
  } catch (err) { console.warn(`${MODULE_ID} | remember person`, err) }
}

/** The Storyteller's own edit of what someone remembers. */
export async function setRemembers (name, actorId, text) {
  const p = personOf(name, actorId) ?? normalizePerson({ name, actorId })
  p.remembers = String(text ?? '').slice(0, 2000)
  await savePerson(p)
  changed()
}

/** Make a sheet for someone met tonight who has none (the Forge's Quick SPC, named as they are). */
export async function makeSheet (run, name, { who = '' } = {}) {
  const api = forgeApi()
  if (!api?.quickSpc) throw new Error('The Forge\'s Quick SPC is not available.')
  const p = personOf(name) ?? {}
  const request = `named ${name}: ${[who, p.wants && `wants ${p.wants}`, p.voice && `voice: ${p.voice}`, p.hides && `hides ${p.hides}`, run.where && `met at ${run.where}`].filter(Boolean).join('; ') || `someone the coterie met tonight in ${chronicleCity()}`}`
  const got = await api.quickSpc({ request, place: run.where ?? '' })
  const actor = got?.actor
  if (!actor) throw new Error('The Forge did not make the sheet.')
  const m = run.met.find(x => x.name.toLowerCase() === name.toLowerCase())
  if (m) m.actorId = actor.id
  else meet(run, actor.name, actor.id)
  for (const e of run.log) if (e.kind === 'dialogue' && e.data?.spc?.toLowerCase() === name.toLowerCase()) e.data.actorId = actor.id
  if (p.name) await savePerson({ ...p, actorId: actor.id })
  touchRun()
  return actor
}

// ------------------------------------------------------------------ 1.1.0: asking for a roll

const pending = new Map() // id -> { actorId, label, paths, difficulty, from, approach, at }
const rolledFns = new Set()
export const onRolled = fn => { rolledFns.add(fn); return () => rolledFns.delete(fn) }
const ownersOf = a => (game.users?.filter?.(u => !u.isGM && (a.testUserPermission?.(u, 'OWNER') || u.character?.id === a.id)) ?? [])

/**
 * Ask for a roll of a pool the Runner wrote. how 'ask' whispers the player a card with a Roll button; 'here' opens the roll on this screen.
 * The result comes back on the log, and to the dialogue it came from (onRolled).
 */
export async function requestRoll (run, { actorId, pool, from = '', approach = '', how = 'ask' } = {}) {
  const a = game.actors?.get(actorId)
  if (!a) return
  const p = parsePool(pool) ?? { label: String(pool).split(/[:;(]/)[0].trim(), paths: [], difficulty: 0 }
  const id = uid()
  pending.set(id, { actorId, label: p.label, paths: p.paths, difficulty: p.difficulty, from, approach, at: Date.now(), runId: run.id })
  const req = { id, actorId, label: p.label, paths: p.paths, difficulty: p.difficulty }
  if (how === 'here') return rollFor(a, req)
  const owners = ownersOf(a)
  const gms = game.users?.filter?.(u => u.isGM) ?? []
  const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
  await ChatMessage.create({
    content: `<div class="vtm-cost-chat is-rollask"><p><b>${esc(a.name)}</b>, roll <b>${esc(p.label)}</b>${p.difficulty ? ` (Difficulty ${p.difficulty})` : ''}${approach ? `: ${esc(approach)}` : ''}.</p><button type="button" data-cost-roll="${id}"><i class="fa-solid fa-dice-d10"></i> Roll ${esc(p.label)}</button></div>`,
    whisper: [...new Set([...owners, ...gms].map(u => u.id))],
    speaker: { alias: game.i18n.localize(`${MODULE_ID}.Live.Narrator`) },
    flags: { [MODULE_ID]: { rollAsk: req } }
  })
  return id
}

/** wod5e's own roll for these traits (its dialog, so Willpower and modifiers still work). */
function rollFor (actor, req) {
  const api = globalThis.WOD5E?.api
  if (!api?.RollFromDataset) { ui.notifications.warn('wod5e\'s roll API is not available: roll from the sheet.'); return actor.sheet?.render(true) }
  if (!req.paths?.length) return api.RollFromDataset({ dataset: { selectDialog: true }, actor })
  const selectors = [...new Set(req.paths.flatMap(p => [p, ...p.split('.')]))]
  return api.RollFromDataset({ dataset: { selectDialog: false, label: req.label, valuePaths: req.paths.map(p => `${p}.value`).join(' '), selectors: selectors.join(' '), difficulty: req.difficulty || 0 }, actor })
}

/** Every client: the Roll button on a roll card. */
export function installRollCards () {
  const bind = (message, el) => {
    const req = message?.getFlag?.(MODULE_ID, 'rollAsk') ?? message?.flags?.[MODULE_ID]?.rollAsk
    if (!req) return
    const root = el instanceof HTMLElement ? el : el?.[0]
    root?.querySelectorAll?.('[data-cost-roll]').forEach(b => b.addEventListener('click', ev => {
      ev.preventDefault()
      const a = game.actors?.get(req.actorId)
      if (!a?.isOwner) return ui.notifications.warn(`Only ${a?.name ?? 'that character'}'s player can roll this.`)
      rollFor(a, req)
    }))
  }
  Hooks.on('renderChatMessageHTML', bind)
}

function onRollMessage (m) {
  if (!game.user?.isGM || !isLeadGM()) return
  const run = getRun()
  if (!run) return
  const roll = m.rolls?.[0]
  if (!roll) return
  const actor = globalThis.ChatMessage?.getSpeakerActor?.(m.speaker) ?? (m.author ?? m.user)?.character
  if (!actor) return
  const atTable = run.pcIds.length ? run.pcIds.includes(actor.id) : actor.hasPlayerOwner
  if (!atTable) return
  const title = String(roll.options?.title ?? m.flavor ?? '').trim()
  if (/rouse|remorse|frenzy/i.test(title)) return
  const hunger = roll.options?.system === 'vampire' ? faces(roll.terms?.[2]) : []
  // the open request for this character: the one whose label is in the title, else the oldest from the last 20 minutes
  const mine = [...pending.entries()].filter(([, p]) => p.actorId === actor.id && Date.now() - p.at < 20 * 60000)
  const hit = mine.find(([, p]) => title.toLowerCase().includes(p.label.toLowerCase())) ?? mine[0]
  const difficulty = Number(roll.options?.difficulty) || (hit ? hit[1].difficulty : 0)
  const r = readRoll({ regular: faces(roll.terms?.[0]), hunger, difficulty })
  const result = rollResult(r)
  if (hit) {
    const [id, p] = hit
    pending.delete(id)
    const text = `${actor.name} rolled ${p.label}${difficulty ? ` vs ${difficulty}` : ''}: ${r.successes} success${r.successes === 1 ? '' : 'es'}, ${result}${p.approach ? ` (${p.approach})` : ''}`
    addEntry(run, 'roll', text.slice(0, 120), { text, actorId: actor.id, result, successes: r.successes, from: p.from })
    for (const fn of rolledFns) { try { fn({ from: p.from, approach: p.approach, result, text }) } catch (err) { console.error(`${MODULE_ID} |`, err) } }
    touchRun()
  }
  // Beast watch: a messy critical or a bestial failure by anyone at the table
  if (r.messy || r.bestial) addBeast(run, actor, r.messy ? 'messy' : 'bestial', title)
}

// ------------------------------------------------------------------ 1.1.0: Beast watch

const lastHunger = new Map()

function watchHunger (run, a) {
  const now = Number(a.system?.hunger?.value) || 0
  const was = lastHunger.has(a.id) ? lastHunger.get(a.id) : now
  lastHunger.set(a.id, now)
  if (!game.user?.isGM || !isLeadGM()) return
  if (now >= 4 && was < 4 && actorState(a, true).vampire) addBeast(run, a, 'hunger')
}

/** Prime Hunger so the first change after load is read against the sheet, not zero. */
export function primeHunger (run) {
  for (const s of statesFor(run)) if (s.pc) lastHunger.set(s.id, s.hunger)
}

function addBeast (run, actor, trigger, title = '') {
  if (setting('beastWatch', true) === false) return
  const recent = run.log.slice(-30).find(e => e.kind === 'beast' && e.data?.actorId === actor.id && e.data?.trigger === trigger && Date.now() - e.at < 10 * 60000)
  if (recent) return
  const note = beastNote(actorState(actor, true), trigger)
  if (title) note.on = String(title).slice(0, 120)
  const label = trigger === 'hunger' ? `Hunger ${note.hunger}` : trigger === 'messy' ? 'messy critical' : 'bestial failure'
  addEntry(run, 'beast', `Beast watch: ${actor.name}, ${label}`, note)
  touchRun()
}

/** Ask the model to fit a Beast watch line to the scene. */
export async function fitBeast (run, entryId, { signal, onStatus = () => {} } = {}) {
  const e = run.log.find(x => x.id === entryId)
  if (!e) return null
  const t = tableNow(run)
  const obj = await askJson(t.year, beastRequest({ table: tableBlock(t), story: storySoFar(run.log), note: e.data, where: run.where }), { signal, onStatus, label: `${e.data.name}'s Beast` })
  e.data.fit = normalizeBeast(obj)
  touchRun()
  return e
}

// ------------------------------------------------------------------ 1.1.0: the name pocket

const POCKET = 5
let filling = false

/** Keep five names ready: from the Forge's Real Names when it is on, else from the model. */
export async function fillPocket (run) {
  if (filling || !run) return
  const need = POCKET - (run.pocket?.length ?? 0)
  if (need <= 0) return
  filling = true
  changed()
  try {
    let got = []
    if (realNamesOn?.()) {
      const r = await takeRealNames({ request: `people the coterie might meet tonight in ${chronicleCity()}`, cast: need, city: chronicleCity() })
      got = (r.pool ?? []).map(p => normalizePocketName(p))
    }
    if (!got.length) {
      const obj = await askJson(tableNow(run).year, pocketRequest({ city: chronicleCity(), count: need, avoid: [...(run.pocket ?? []).map(p => p.name), ...run.met.map(m => m.name)] }), { label: 'Names', dial: false, thinking: 'none' })
      got = (Array.isArray(obj?.names) ? obj.names : []).map(n => normalizePocketName(typeof n === 'string' ? { name: n } : n))
    }
    const seen = new Set([...(run.pocket ?? []).map(n => n.name.toLowerCase()), ...run.met.map(m => m.name.toLowerCase())])
    const fresh = got.filter(n => n.name && !seen.has(n.name.toLowerCase()) && seen.add(n.name.toLowerCase()))
    if (fresh.length < got.length) { const back = got.filter(n => n.page && !fresh.includes(n)); if (back.length) { try { await settleRealNames(back, '', 'Session Runner') } catch { /* stock only */ } } }
    run.pocket = [...(run.pocket ?? []), ...fresh].slice(0, POCKET)
    touchRun()
  } finally {
    filling = false
    changed()
  }
}
export const pocketFilling = () => filling

/** A pocket name is used (talked to or made into a sheet): it is recorded as used and a new one comes in. */
export async function usePocket (run, name) {
  const p = (run.pocket ?? []).find(x => x.name === name)
  if (!p) return
  run.pocket = run.pocket.filter(x => x !== p)
  if (p.page) { try { await settleRealNames([p], p.name, 'Session Runner') } catch (err) { console.warn(`${MODULE_ID} | real names`, err) } }
  touchRun()
  fillPocket(run).catch(err => console.warn(`${MODULE_ID} | name pocket`, err))
}

/** Swap a pocket name for a fresh one (it goes back into stock). */
export async function skipPocket (run, name) {
  const p = (run.pocket ?? []).find(x => x.name === name)
  if (!p) return
  run.pocket = run.pocket.filter(x => x !== p)
  if (p.page) { try { await settleRealNames([p], '', 'Session Runner') } catch { /* nothing to put back */ } }
  touchRun()
  fillPocket(run).catch(err => console.warn(`${MODULE_ID} | name pocket`, err))
}

async function returnPocket (run) {
  const back = (run.pocket ?? []).filter(p => p.page)
  run.pocket = []
  if (back.length) { try { await settleRealNames(back, '', 'Session Runner') } catch { /* stock only */ } }
}
