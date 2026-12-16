/**
 * Hustle: where jobs live and how they change.
 *
 * Every job is in one world setting (`jobs`), which only a GM can write. Players read it directly and
 * ask the lead GM over the module socket to accept, pass or tick a step. Each change is an op run in a
 * queue on the lead GM's client, which also does the side effects: the SPC's text, phone
 * notifications, map pins, the bank payout, the boon in Contacts and the Chronicle Wire events.
 */

import {
  normalizeJobs, normalizeJob, canAccept, pinItem, pinnedAddress, hasSpot, expiringAtDawn, payLine, money, JOB_TYPES, typeOf,
  offerTargets, samePlace, GRADES, settlePay, trustWith, giverKey, normalizeCold, coldEntry, pruneCold, COLD_NIGHTS,
  chainNext, normalizeTemplates, normalizeTemplate
} from './rules.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


export const MODULE_ID = 'vtm-chronicle-phone-jobs'
const SOCKET = `module.${MODULE_ID}`
const MAP_ID = 'vtm-chronicle-phone-map'
const CONTACTS_ID = 'vtm-chronicle-phone-contacts'

let phoneRef = null
export function setPhone (phone) { phoneRef = phone }
export function getPhone () { return phoneRef ?? game.modules.get('vtm-chronicle-phone')?.api ?? null }

const api = (id) => {
  const mod = game.modules.get(id)
  return mod?.active ? mod.api ?? null : null
}

export const DEFAULT_NAME = 'Dead Drop'
/** The app's name. 0.2 renamed it Dead Drop; a world still on the old default follows the new one. */
export function appName () {
  try {
    const n = String(game.settings.get(MODULE_ID, 'appName') ?? '').trim()
    return !n || n === 'Hustle' ? DEFAULT_NAME : n
  } catch { return DEFAULT_NAME }
}

/** The glyph behind the designed icon (hidden by jobs.css where the icon art shows). */
export const APP_GLYPH = 'fa-solid fa-inbox hj-app-glyph'

export function getTemplates () {
  try { return normalizeTemplates(game.settings.get(MODULE_ID, 'templates')) } catch { return [] }
}
export function getCold () {
  try { return normalizeCold(game.settings.get(MODULE_ID, 'cold')) } catch { return [] }
}
/** Tonight's number on the Night Desk (0 when there is no Night Desk). */
export function deskNight () {
  try { return Number(game.settings.get('vtm-chronicle-nightdesk', 'desk')?.night) || 0 } catch { return 0 }
}
export const nowCtx = () => ({ night: deskNight(), now: Date.now() })

/** A character's standing with a job's giver: { tier, cold }. */
export function standing (job, actorId, jobs = getJobs(), cold = getCold()) {
  const key = giverKey(job)
  return { tier: trustWith(jobs, actorId, key), cold: coldEntry(cold, key, actorId, nowCtx()) }
}
const setting = (k, dflt) => { try { return game.settings.get(MODULE_ID, k) ?? dflt } catch { return dflt } }

export function getJobs () {
  try { return normalizeJobs(game.settings.get(MODULE_ID, 'jobs')) } catch { return [] }
}

export function getJob (id) {
  return getJobs().find(j => j.id === id) ?? null
}

async function saveJobs (jobs) {
  await game.settings.set(MODULE_ID, 'jobs', jobs.map(normalizeJob))
}

async function patchJob (id, fn) {
  const jobs = getJobs()
  const i = jobs.findIndex(j => j.id === id)
  if (i < 0) return null
  const next = normalizeJob(fn(structuredClone(jobs[i])) ?? jobs[i])
  jobs[i] = next
  await saveJobs(jobs)
  return next
}

// ------------------------------------------------------------- people

export function ownersOf (actorId) {
  const actor = game.actors.get(actorId)
  if (!actor) return []
  return game.users.filter(u => !u.isGM && actor.testUserPermission?.(u, 'OWNER'))
}

export function actorName (actorId) {
  return game.actors.get(actorId)?.name ?? 'Someone'
}

/** Player characters a job can be offered to: Actors with a player owner (not coterie/group actors). */
export function playerCharacters () {
  return chronicleActors().filter(a => a.hasPlayerOwner && a.type !== 'group').sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * The characters whose jobs a phone shows: the user's assigned character first, then any other
 * player character they own (a player with two characters sees both characters' offers).
 */
export function charactersOf (user, pinnedActor = null) {
  if (pinnedActor) return [pinnedActor]
  if (!user || user.isGM) return []
  const out = []
  if (user.character) out.push(user.character)
  for (const a of chronicleActors()) {
    if (a.type === 'group' || out.includes(a)) continue
    if (a.testUserPermission?.(user, 'OWNER')) out.push(a)
  }
  return out
}

/** Who can hand out a job: any Actor with no player owner (SPCs, burners excluded). */
export function possibleGivers () {
  return chronicleActors().filter(a => !a.hasPlayerOwner && a.type !== 'group').sort((a, b) => a.name.localeCompare(b.name))
}

export function faceOf (actorId, fallback = null) {
  const actor = game.actors.get(actorId)
  if (!actor) return fallback
  return getPhone()?.portraitOf?.(actor) || actor.img || fallback
}

async function notify (users, data) {
  const phone = getPhone()
  if (!phone?.pushNotification) return
  for (const u of users) {
    try { await phone.pushNotification({ icon: APP_GLYPH, appId: MODULE_ID, ...data }, u) } catch (err) { console.warn(`${MODULE_ID} | notification failed`, err) }
  }
}

const gmUsers = () => game.users.filter(u => u.isGM)

function wire (type, data) {
  try { game.modules.get('vtm-chronicle-core')?.api?.wire?.emit?.(type, { source: MODULE_ID, ...data }) } catch (err) { console.warn(`${MODULE_ID} | wire failed`, err) }
}

function wireLocation (job) {
  const p = job.place
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? { lat: p.lat, lng: p.lng, label: p.label } : null
}

// ------------------------------------------------------------- map pins

function mapStoreFor (userId) {
  return game.journal?.find?.(j => j.getFlag(MAP_ID, 'isMapStore') && j.getFlag(MAP_ID, 'owner') === userId) ?? null
}

/** A private pin in each crew member's own map store (Maps 0.5+). Returns { userId: itemId }. */
async function placePins (job) {
  if (!game.modules.get(MAP_ID)?.active) return job.pins
  const pins = { ...job.pins }
  for (const actorId of job.crew) {
    for (const user of ownersOf(actorId)) {
      if (pins[user.id]) continue
      const store = mapStoreFor(user.id)
      const item = pinItem(job, { id: foundry.utils.randomID(), userId: user.id, now: Date.now() })
      if (!store || !item) continue
      item.icon = game.modules.get(MAP_ID)?.api?.KINDS?.[item.kind]?.icon ?? 'fa-solid fa-location-dot'
      try {
        await store.update({ [`flags.${MAP_ID}.items.${item.id}`]: item })
        pins[user.id] = item.id
      } catch (err) { console.warn(`${MODULE_ID} | could not pin the job for ${user.name}`, err) }
    }
  }
  return pins
}

async function clearPins (job) {
  for (const [userId, itemId] of Object.entries(job.pins ?? {})) {
    const store = mapStoreFor(userId)
    if (!store || !itemId) continue
    try { await store.update({ [`flags.${MAP_ID}.items.-=${itemId}`]: null }) } catch { /* the player may have deleted it */ }
  }
  return {}
}

// ------------------------------------------------------------- payout

async function giveBoon (job, actorId, level = job.pay.boon) {
  if (!level || !job.giverActorId) return false
  if (!game.modules.get(CONTACTS_ID)?.active) return false
  let given = false
  for (const user of ownersOf(actorId)) {
    const contacts = structuredClone(user.getFlag(CONTACTS_ID, 'contacts') ?? [])
    let c = contacts.find(x => x.actorId === job.giverActorId)
    if (!c) {
      c = { id: foundry.utils.randomID(), name: job.giverName, actorId: job.giverActorId, img: '' }
      contacts.push(c)
    }
    c.boonsOwing = [...(c.boonsOwing ?? []), { id: foundry.utils.randomID(), level, text: `For the job: ${job.title}` }]
    await user.setFlag(CONTACTS_ID, 'contacts', contacts)
    given = true
  }
  return given
}

async function payCash (job, actorId, amount) {
  if (!amount) return true
  const bank = api('vtm-chronicle-phone-bank')
  if (!bank?.deposit) return false
  const res = await bank.deposit({ actorId, amount, from: job.giverName, meta: `Job: ${job.title}` })
  return res?.status === 'ok'
}

// ------------------------------------------------------------- the encrypted chat (0.3)

const firstName = (actorId) => actorName(actorId).split(' ')[0]

/** Every job's chat: world setting `chats` { jobId: [{ id, by (actorId, or null for the giver), text, at, sys }] }. */
export function getChats () {
  try { return game.settings.get(MODULE_ID, 'chats') ?? {} } catch { return {} }
}
export function chatOf (jobId) {
  const list = getChats()[jobId]
  return Array.isArray(list) ? list : []
}
/** Who is in a job's chat: everyone it was offered to or who took it, less who passed. */
export function chatMembers (job) {
  return [...new Set([...job.offeredTo, ...job.crew])].filter(id => job.crew.includes(id) || !job.declined.includes(id))
}
export const chatOpen = (job) => ['offered', 'active'].includes(job?.status)

/** Lead GM: add a line and buzz everyone in the chat but the sender. */
async function chatSay (job, by, text, { sys = false, buzz = true, loc = false } = {}) {
  const t = String(text ?? '').trim().slice(0, 1000)
  if (!t) return null
  const all = getChats()
  const line = { id: foundry.utils.randomID(), by: by ?? null, text: t, at: Date.now(), sys: !!sys }
  if (loc) line.loc = true
  all[job.id] = [...(Array.isArray(all[job.id]) ? all[job.id] : []), line].slice(-300)
  await game.settings.set(MODULE_ID, 'chats', all)
  if (buzz) {
    const who = by ? firstName(by) : job.giverName
    const ownerOf = new Set(by ? ownersOf(by).map(u => u.id) : [])
    for (const id of chatMembers(job).filter(x => x !== by)) {
      const users = ownersOf(id).filter(u => !ownerOf.has(u.id))
      if (users.length) await notify(users, { icon: 'fa-solid fa-lock', title: `${who} · ${job.title}`, body: sys ? t : 'Encrypted message', params: { jobId: job.id, actorId: id, chat: true } })
    }
    if (by) await notify(gmUsers(), { icon: 'fa-solid fa-lock', title: `${who} · ${job.title}`, body: t, params: { jobId: job.id, chat: true } })
  }
  return line
}

// ------------------------------------------------------------- where the job is (0.3.2)

let geoMod = null
const VEGAS_BOX = [-115.36, 35.98, -114.96, 36.32]
const VEGAS_MID = { lat: 36.15, lng: -115.16 }

/** Real spots for an address in Las Vegas, through Nocturne Maps' geocoder (Geoapify with a key, else Photon). */
export async function findAddress (q) {
  const query = String(q ?? '').trim()
  if (!query || !game.modules.get(MAP_ID)?.active) return []
  try {
    geoMod ??= await import(new URL(`../../${MAP_ID}/scripts/v2/geo2.js`, import.meta.url).href)
    let out = geoMod.hasKey?.() ? await geoMod.geocode(query, { box: VEGAS_BOX, near: VEGAS_MID, full: true, limit: 3 }) : []
    if (!out?.length) out = await geoMod.photon(query, { box: VEGAS_BOX, near: VEGAS_MID, limit: 3 })
    return (out ?? []).filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lng))
  } catch (err) {
    console.warn(`${MODULE_ID} | address lookup failed`, err?.message ?? err)
    return []
  }
}

/**
 * Lead GM: a job with an address but no spot on the map (a "📍 1001 F Street" pitch, or a place typed
 * without picking it on the map) gets looked up, so the chat's location opens the map and the crew's pin lands.
 */
async function locate (job) {
  if (hasSpot(job.place)) return job
  const q = job.place?.label && job.place.label !== 'Somewhere in town' ? job.place.label : pinnedAddress(job.pitch)
  if (!q) return job
  const hit = (await findAddress(q))[0]
  if (!hit) return job
  return patchJob(job.id, j => ({ ...j, place: { label: j.place?.label && j.place.label !== 'Somewhere in town' ? j.place.label : q, area: j.place?.area || '', lat: hit.lat, lng: hit.lng } }))
}

/** The mission is over: its chat is gone, for everyone, at once. */
async function burnChat (...jobIds) {
  const all = getChats()
  let changed = false
  for (const id of jobIds) if (id in all) { delete all[id]; changed = true }
  if (changed) await game.settings.set(MODULE_ID, 'chats', all)
}

// ------------------------------------------------------------- the finish card + sting

/** Lead GM: show each crew member's player the big card, and play the Soundboard sting to them. */
function finishFor (job, kind, lines) {
  const byUser = new Map()
  for (const l of lines) for (const u of ownersOf(l.actorId)) if (!byUser.has(u.id)) byUser.set(u.id, l)
  if (setting('finishCard', true)) {
    for (const [userId, l] of byUser) {
      const card = { kind, title: job.title, giverName: job.giverName, giverImg: job.giverImg || faceOf(job.giverActorId), cash: l.cash ?? 0, boon: l.boon ?? '', heat: l.heat ?? 0, bonus: l.bonus ?? 0, note: job.outcome || '', who: actorName(l.actorId), jobId: job.id }
      if (userId === game.user.id) Hooks.callAll(`${MODULE_ID}.finish`, card)
      else game.socket.emit(SOCKET, { type: 'finish', userId, card })
    }
  }
  const pad = setting('finishSound', true) ? ({ failed: 'st-sirens', messy: 'st-riser' }[kind] ?? 'st-jackpot') : null
  const sb = api('vtm-chronicle-soundboard')
  if (pad && sb?.play && byUser.size && sb.pads?.().some(p => p.id === pad)) {
    try { sb.play(pad, { users: [...byUser.keys()] }) } catch { /* sound is a nicety */ }
  }
}

// ------------------------------------------------------------- ops

const GM_ONLY = new Set(['burn', 'save', 'offer', 'resolve', 'remove', 'expireDawn', 'saveTemplate', 'removeTemplate', 'warm'])

const OPS = {
  /** GM: create or edit a job. Only drafts and offers can be edited freely. */
  async save ({ job }) {
    const jobs = getJobs()
    let next = normalizeJob({ ...job, id: job.id || foundry.utils.randomID(), createdAt: job.createdAt || Date.now() })
    const i = jobs.findIndex(j => j.id === next.id)
    let moved = false
    if (i >= 0) {
      const keep = jobs[i]
      // Who is on it and what has happened is not the form's business.
      Object.assign(next, { status: keep.status, crew: keep.crew, declined: keep.declined, sentTo: keep.sentTo, pins: keep.pins, paid: keep.paid, groupId: keep.groupId, offerGroup: keep.offerGroup, offeredAt: keep.offeredAt, acceptedAt: keep.acceptedAt, resolvedAt: keep.resolvedAt })
      moved = keep.status === 'active' && !samePlace(keep.place, next.place)
      jobs[i] = next
    } else {
      // A follow-up waits for the job it comes after.
      next.status = next.chainFrom && getJob(next.chainFrom) && !['done', 'failed', 'cancelled', 'expired'].includes(getJob(next.chainFrom).status) ? 'waiting' : 'draft'
      jobs.unshift(next)
    }
    await saveJobs(jobs)
    if (moved) {
      // A running job that moves takes its pins with it.
      await clearPins(next)
      next = await patchJob(next.id, j => ({ ...j, pins: {} }))
      const pins = await placePins(next)
      next = await patchJob(next.id, j => ({ ...j, pins }))
    }
    return { status: 'ok', job: next }
  },

  /**
   * GM: send the job out. 0.3: the SPC's pitch goes into the job's encrypted chat in Dead Drop and
   * each character it's offered to gets one buzz that opens it. Each character hears about a job
   * once; nudge: true reminds everyone who hasn't answered.
   */
  async offer ({ jobId, nudge = false }) {
    const job = getJob(jobId)
    if (!job) return { status: 'error' }
    if (!job.offeredTo.length && !job.open) return { status: 'error', reason: 'noone' }
    if (!['draft', 'offered', 'active'].includes(job.status)) return { status: 'error' }
    const fresh = job.status === 'draft'
    const targets = offerTargets(job, { nudge })
    // The open board: everyone trusted enough (and not cold with this SPC) hears about it once, quietly.
    let boardTargets = []
    if (job.open && !nudge) {
      const jobs = getJobs()
      const cold = getCold()
      boardTargets = playerCharacters().map(a => a.id).filter(id => !job.sentTo.includes(id) && !targets.includes(id) && !job.crew.includes(id) && !job.declined.includes(id))
        .filter(id => { const s = standing(job, id, jobs, cold); return !s.cold && s.tier.id >= job.minTrust })
    }
    if (!nudge) await locate(job)
    let next = await patchJob(jobId, j => ({
      ...j,
      status: j.status === 'draft' ? 'offered' : j.status,
      offeredAt: j.offeredAt || Date.now(),
      sentTo: [...new Set([...j.sentTo, ...targets, ...boardTargets])]
    }))
    for (const actorId of boardTargets) {
      await notify(ownersOf(actorId), { title: `${next.giverName} posted a job`, body: `${next.title} · ${payLine(next)}`, params: { jobId, actorId } })
    }
    // 0.3: the pitch arrives in the job's encrypted chat in Dead Drop (not in Messages). Each new
    // person buzzes once; someone added later sees the pitch again, addressed to them.
    if (targets.length && !nudge && next.pitch) {
      const said = chatOf(jobId).some(l => !l.by && !l.sys)
      await chatSay(next, null, said ? `${targets.map(firstName).join(', ')}: ${next.pitch}` : next.pitch, { buzz: false, loc: !said })
    }
    for (const actorId of targets) {
      await notify(ownersOf(actorId), {
        icon: 'fa-solid fa-lock',
        title: nudge ? `${next.giverName} is waiting` : `${next.giverName} has work`,
        body: nudge ? next.title : 'Encrypted message. Open Dead Drop.',
        params: { jobId, actorId, chat: !nudge && !!next.pitch }
      })
    }
    if (fresh) {
      wire('job.offered', {
        title: `${next.giverName} offers a job: ${next.title}`,
        detail: `${next.offeredTo.length ? `To ${next.offeredTo.map(actorName).join(', ')}` : 'On the open board'}${next.offeredTo.length && next.open ? ' and the open board' : ''}. ${payLine(next)}.`,
        icon: 'fa-solid fa-briefcase', severity: 'info', location: wireLocation(next), data: { jobId }
      })
    }
    return { status: 'ok', job: next, sent: targets.length }
  },

  /** Player: take the job (or join the crew of one already running). */
  async accept ({ jobId, actorId }) {
    const job = getJob(jobId)
    const st = job ? standing(job, actorId) : null
    const verdict = canAccept(job, actorId, { tier: st?.tier.id ?? 0, cold: !!st?.cold })
    if (verdict !== 'accept' && verdict !== 'join') return { status: 'error', reason: verdict }
    let next = await patchJob(jobId, j => ({
      ...j,
      status: 'active',
      crew: [...j.crew, actorId],
      declined: j.declined.filter(x => x !== actorId),
      acceptedAt: j.acceptedAt || Date.now()
    }))
    const pins = await placePins(next)
    next = await patchJob(jobId, j => ({ ...j, pins }))
    await chatSay(next, null, next.crew.length > 1 ? `${firstName(actorId)} is in too.` : `${firstName(actorId)}'s in.`, { sys: true })
    const who = actorName(actorId)
    wire('job.accepted', {
      title: `${who} ${verdict === 'join' ? 'joins' : 'takes'} ${next.giverName}'s job: ${next.title}`,
      detail: next.place?.label ?? '', icon: 'fa-solid fa-handshake', severity: 'good',
      actorId, location: wireLocation(next), data: { jobId, actorIds: next.crew }
    })
    await notify(gmUsers(), { title: `${who} took a job`, body: next.title, params: { jobId } })
    // The rest of the crew hears about a new partner.
    for (const other of next.crew.filter(x => x !== actorId)) {
      await notify(ownersOf(other), { title: `${who} is in`, body: next.title, params: { jobId } })
    }
    return { status: 'ok', job: next }
  },

  /** Player: pass on an offer. */
  async decline ({ jobId, actorId }) {
    const job = getJob(jobId)
    if (!job || !job.offeredTo.includes(actorId) || job.crew.includes(actorId)) return { status: 'error' }
    const next = await patchJob(jobId, j => ({ ...j, declined: [...j.declined, actorId] }))
    wire('job.declined', { title: `${actorName(actorId)} passes on ${next.giverName}'s job`, detail: next.title, icon: 'fa-solid fa-ban', actorId, data: { jobId } })
    return { status: 'ok', job: next }
  },

  /** Crew (or GM): tick a step off. */
  async step ({ jobId, stepId, done, actorId }) {
    const job = getJob(jobId)
    if (!job || job.status !== 'active') return { status: 'error' }
    if (actorId && !job.crew.includes(actorId)) return { status: 'error' }
    const next = await patchJob(jobId, j => ({ ...j, steps: j.steps.map(s => (s.id === stepId ? { ...s, done: !!done } : s)) }))
    return { status: 'ok', job: next }
  },

  /**
   * GM: it's over. outcome done | failed | cancelled.
   *   grade (done): clean | messy (half pay, a little Heat) | bonus
   *   present: who actually showed up (only they are paid, gain trust or take the Heat); default the whole crew
   *   cash: the job's total as settled (default pay × the grade); heat: Heat each (blown: the job's; messy: 1)
   */
  async resolve ({ jobId, outcome, note = '', grade = 'clean', present = null, cash = null, heat = null }) {
    const job = getJob(jobId)
    if (!job || !['done', 'failed', 'cancelled'].includes(outcome)) return { status: 'error' }
    if (!['offered', 'active', 'draft', 'waiting'].includes(job.status)) return { status: 'error' }
    const who = (Array.isArray(present) ? present : job.crew).filter(id => job.crew.includes(id))
    const g = outcome === 'done' ? (GRADES[grade] ? grade : 'clean') : ''
    const pins = await clearPins(job)
    const jobsBefore = getJobs()
    let paid = null
    const problems = []
    let lines = []
    if (outcome === 'done') {
      lines = settlePay(job, { grade: g, present: who, cash, bonusOf: id => trustWith(jobsBefore, id, giverKey(job)).bonus })
      for (const l of lines) {
        if (!(await payCash(job, l.actorId, l.cash))) problems.push(`${actorName(l.actorId)}: money not paid (is the Bank app on?)`)
        if (l.boon && !(await giveBoon(job, l.actorId, l.boon))) problems.push(`${actorName(l.actorId)}: boon not written to Contacts`)
      }
      paid = { cash: lines[0]?.cash ?? 0, boon: lines[0]?.boon ?? '', each: Object.fromEntries(lines.map(l => [l.actorId, l.cash])) }
    }
    const heatEach = outcome === 'failed' ? Math.max(0, Math.round(heat ?? job.heat)) : g === 'messy' ? Math.max(0, Math.round(heat ?? GRADES.messy.heat)) : 0
    const next = await patchJob(jobId, j => ({ ...j, status: outcome, pins, paid, grade: g, present: who, outcome: String(note ?? ''), resolvedAt: Date.now() }))
    const loc = wireLocation(next)
    const crewNames = who.map(actorName).join(', ')
    const heatApi = api('vtm-chronicle-heat')
    if (outcome === 'done') {
      const gl = GRADES[g]
      wire('job.done', {
        title: `Job done${g !== 'clean' ? ` (${gl.label.toLowerCase()})` : ''}: ${next.title}`, detail: `${crewNames || 'Nobody'} for ${next.giverName}. ${lines.length ? money(lines[0].cash) + (lines.length > 1 ? ' each' : '') : payLine(next)}.`,
        icon: 'fa-solid fa-sack-dollar', severity: g === 'messy' ? 'warn' : 'good', actorId: who[0] ?? null, location: loc,
        data: { jobId, actorIds: who, cash: paid.cash, boon: paid.boon, grade: g }
      })
      // Messy: the Heat module only listens for blown jobs, so this one is raised by hand.
      if (heatEach && heatApi?.raise) {
        for (const id of who) { try { await heatApi.raise(id, heatEach, `Messy job: ${next.title}`, { source: 'jobs' }) } catch { problems.push(`${actorName(id)}: Heat not raised`) } }
      }
      for (const l of lines) {
        const bits = [l.cash ? `${money(l.cash)} paid in` : '', l.boon ? `${next.giverName} owes you a ${l.boon} boon` : ''].filter(Boolean).join('. ')
        await notify(ownersOf(l.actorId), { title: `Job ${g === 'messy' ? 'done, messy' : 'complete'}: ${next.title}`, body: bits || `${next.giverName} won't forget it.`, params: { jobId } })
      }
      finishFor(next, g, lines.map(l => ({ ...l, heat: heatEach })))
    } else if (outcome === 'failed') {
      // The Heat module listens for this and raises each crew member's Heat by data.heat.
      wire('job.failed', {
        title: `Job blown: ${next.title}`, detail: `${crewNames || 'Nobody'} for ${next.giverName}.${note ? ` ${note}` : ''}`,
        icon: 'fa-solid fa-burst', severity: heatEach ? 'danger' : 'warn', actorId: who[0] ?? null, location: loc,
        data: { jobId, actorIds: who, heat: heatEach }
      })
      // The SPC goes cold on whoever blew it for a few nights.
      const { night, now } = nowCtx()
      const key = giverKey(next)
      const cold = pruneCold(getCold(), { night, now }).filter(c => !(c.giver === key && who.includes(c.actorId)))
      for (const id of who) cold.push({ giver: key, actorId: id, until: night ? night + COLD_NIGHTS : 0, untilAt: now + COLD_NIGHTS * 86400000, why: next.title })
      await game.settings.set(MODULE_ID, 'cold', cold)
      // A blown protection job: the place gets hit.
      if (next.holding?.kind === 'protect') {
        const holdings = api('vtm-chronicle-phone-holdings')
        try { await holdings?.hit?.({ propId: next.holding.propId, why: `Nobody stopped them: ${next.title}.` }) } catch { problems.push('Holdings: the place was not hit') }
      }
      for (const id of who) {
        await notify(ownersOf(id), { title: `${next.giverName}`, body: note || 'You blew it. Don\'t call me for a while.', params: { jobId } })
      }
      finishFor(next, 'failed', who.map(actorId => ({ actorId, heat: heatEach })))
    } else {
      wire('job.cancelled', { title: `Job called off: ${next.title}`, detail: next.giverName, icon: 'fa-solid fa-xmark', data: { jobId, actorIds: next.crew } })
      for (const actorId of next.crew) {
        await notify(ownersOf(actorId), { title: `${next.giverName}`, body: note || 'Forget the job. It\'s off.', params: { jobId } })
      }
    }
    // The mission is over: its chat deletes itself.
    await burnChat(jobId)
    // Follow-ups: unlock the ones this outcome opens, drop the rest.
    const { unlock, drop } = chainNext(getJobs(), jobId, outcome)
    for (const id of drop) await patchJob(id, j => ({ ...j, status: 'cancelled', outcome: 'Never happened.', resolvedAt: Date.now() }))
    let unlocked = 0
    for (const id of unlock) {
      const child = await patchJob(id, j => ({ ...j, status: 'draft', offeredTo: j.offeredTo.length || j.open ? j.offeredTo : (who.length ? who : next.crew) }))
      if (child && (child.offeredTo.length || child.open)) {
        const r = await OPS.offer({ jobId: id })
        if (r?.status === 'ok') unlocked++
      }
    }
    return { status: 'ok', job: getJob(jobId) ?? next, problems, unlocked }
  },

  /** GM: save a template ({ template }); a new one gets an id. */
  async saveTemplate ({ template }) {
    const list = getTemplates()
    const t = normalizeTemplate({ ...template, id: template?.id || foundry.utils.randomID() })
    const i = list.findIndex(x => x.id === t.id)
    if (i >= 0) list[i] = t
    else list.unshift(t)
    await game.settings.set(MODULE_ID, 'templates', list.slice(0, 200))
    return { status: 'ok', template: t }
  },

  async removeTemplate ({ id }) {
    await game.settings.set(MODULE_ID, 'templates', getTemplates().filter(t => t.id !== id))
    return { status: 'ok' }
  },

  /** GM: an SPC forgives early. */
  async warm ({ giver, actorId }) {
    await game.settings.set(MODULE_ID, 'cold', getCold().filter(c => !(c.giver === giver && (!actorId || c.actorId === actorId))))
    return { status: 'ok' }
  },

  /** GM: delete a job (drafts and finished ones). */
  async remove ({ jobId }) {
    const job = getJob(jobId)
    if (!job) return { status: 'error' }
    if (job.status === 'active') return { status: 'error', reason: 'active' }
    await clearPins(job)
    await burnChat(jobId)
    // Follow-ups waiting on it become plain drafts.
    await saveJobs(getJobs().filter(j => j.id !== jobId).map(j => (j.chainFrom === jobId ? { ...j, chainFrom: null, status: j.status === 'waiting' ? 'draft' : j.status } : j)))
    return { status: 'ok' }
  },

  /** Lead GM at dawn: offers nobody took go cold. */
  async expireDawn () {
    const ids = expiringAtDawn(getJobs())
    if (!ids.length) return { status: 'ok', expired: [] }
    await saveJobs(getJobs().map(j => (ids.includes(j.id) ? { ...j, status: 'expired', resolvedAt: Date.now() } : j)))
    await burnChat(...ids)
    return { status: 'ok', expired: ids }
  },

  /** Someone in the chat says something. actorId: the character speaking (a GM leaves it out to speak as the giver). */
  async say ({ jobId, actorId = null, text = '' }) {
    const job = getJob(jobId)
    if (!job || !chatOpen(job)) return { status: 'error', reason: 'closed' }
    if (actorId && !chatMembers(job).includes(actorId)) return { status: 'error' }
    const line = await chatSay(job, actorId, text)
    return line ? { status: 'ok', line } : { status: 'error' }
  },

  /**
   * Lead GM, on start: wipe the chats of jobs that are no longer running, and bring running jobs sent
   * before 0.3.2 up to date: the pitch goes into the chat (quietly) and an address gets its map spot and pins.
   */
  async burn () {
    const open = getJobs().filter(chatOpen)
    const ids = new Set(open.map(j => j.id))
    await burnChat(...Object.keys(getChats()).filter(id => !ids.has(id)))
    for (const old of open) {
      let job = await locate(old)
      if (job.pitch && !chatOf(job.id).some(l => !l.by && !l.sys)) {
        const all = getChats()
        const line = { id: foundry.utils.randomID(), by: null, text: job.pitch.slice(0, 1000), at: job.offeredAt || Date.now(), sys: false, loc: true }
        all[job.id] = [line, ...(Array.isArray(all[job.id]) ? all[job.id] : [])]
        await game.settings.set(MODULE_ID, 'chats', all)
      }
      if (job.crew.length && hasSpot(job.place)) {
        const pins = await placePins(job)
        if (Object.keys(pins).length !== Object.keys(job.pins ?? {}).length) job = await patchJob(job.id, j => ({ ...j, pins }))
      }
    }
    return { status: 'ok' }
  }
}

let queue = Promise.resolve()
function runQueued (fn) {
  const next = queue.then(fn)
  queue = next.catch(() => {})
  return next
}

export const isLeadGM = () => !!game.user?.isGM && (game.users.activeGM ? game.users.activeGM.id === game.user.id : true)

/** Players may only act for characters they own. */
function allowed (user, op, payload) {
  if (user?.isGM) return true
  if (GM_ONLY.has(op)) return false
  const actor = game.actors.get(payload.actorId)
  return !!actor?.testUserPermission?.(user, 'OWNER')
}

const waiting = new Map()

/**
 * Do an op. The lead GM runs it here; everyone else (players, and a second GM) asks the lead GM,
 * so every change goes through one queue and the wire events land where Heat and the Night Desk
 * hear them. { status: 'offline' } with no GM on.
 */
export async function request (op, payload = {}) {
  if (!OPS[op]) return { status: 'error' }
  if (isLeadGM()) return runQueued(() => OPS[op](payload))
  if (!game.users.activeGM) return { status: 'offline' }
  const reqId = foundry.utils.randomID()
  return new Promise(resolve => {
    const timer = setTimeout(() => { waiting.delete(reqId); resolve({ status: 'offline' }) }, 10000)
    waiting.set(reqId, (result) => { clearTimeout(timer); resolve(result) })
    game.socket.emit(SOCKET, { type: 'op', op, payload, reqId, userId: game.user.id })
  })
}

export function listenSocket () {
  game.socket.on(SOCKET, async (msg) => {
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'finish') {
      if (msg.userId === game.user.id) Hooks.callAll(`${MODULE_ID}.finish`, msg.card)
      return
    }
    if (msg.type === 'done') {
      if (msg.userId !== game.user.id) return
      const cb = waiting.get(msg.reqId)
      if (cb) { waiting.delete(msg.reqId); cb(msg.result) }
      return
    }
    if (msg.type === 'op' && isLeadGM()) {
      const user = game.users.get(msg.userId)
      let result
      try {
        result = allowed(user, msg.op, msg.payload ?? {}) && OPS[msg.op]
          ? await runQueued(() => OPS[msg.op](msg.payload ?? {}))
          : { status: 'error' }
      } catch (err) {
        console.error(`${MODULE_ID} | ${msg.op} failed`, err)
        result = { status: 'error' }
      }
      game.socket.emit(SOCKET, { type: 'done', reqId: msg.reqId, userId: msg.userId, result })
    }
  })
}

/** Lead GM: listen for dawn on the Chronicle Wire. */
export function watchDawn () {
  const wireApi = game.modules.get('vtm-chronicle-core')?.api?.wire
  wireApi?.on?.('night.dawn', () => {
    if (!isLeadGM()) return
    request('expireDawn').catch(() => {})
  })
}

export { OPS as _OPS, JOB_TYPES, typeOf }
