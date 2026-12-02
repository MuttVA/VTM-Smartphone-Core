/**
 * Hustle: where jobs live and how they change.
 *
 * Every job is in one world setting (`jobs`), which only a GM can write. Players read it directly and
 * ask the lead GM over the module socket to accept, pass or tick a step. Each change is an op run in a
 * queue on the lead GM's client, which also does the side effects: the SPC's text, phone
 * notifications, map pins, the bank payout, the boon in Contacts and the Chronicle Wire events.
 */

import {
  normalizeJobs, normalizeJob, canAccept, payoutFor, pinItem, expiringAtDawn, payLine, money, JOB_TYPES, typeOf,
  offerTargets, samePlace
} from './rules.js'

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

export function appName () {
  try { return String(game.settings.get(MODULE_ID, 'appName') ?? '').trim() || 'Hustle' } catch { return 'Hustle' }
}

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
  return game.actors.filter(a => a.hasPlayerOwner && a.type !== 'group').sort((a, b) => a.name.localeCompare(b.name))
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
  for (const a of game.actors) {
    if (a.type === 'group' || out.includes(a)) continue
    if (a.testUserPermission?.(user, 'OWNER')) out.push(a)
  }
  return out
}

/** Who can hand out a job: any Actor with no player owner (SPCs, burners excluded). */
export function possibleGivers () {
  return game.actors.filter(a => !a.hasPlayerOwner && a.type !== 'group').sort((a, b) => a.name.localeCompare(b.name))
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
    try { await phone.pushNotification({ icon: 'fa-solid fa-briefcase', appId: MODULE_ID, ...data }, u) } catch (err) { console.warn(`${MODULE_ID} | notification failed`, err) }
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

async function giveBoon (job, actorId) {
  if (!job.pay.boon || !job.giverActorId) return false
  if (!game.modules.get(CONTACTS_ID)?.active) return false
  let given = false
  for (const user of ownersOf(actorId)) {
    const contacts = structuredClone(user.getFlag(CONTACTS_ID, 'contacts') ?? [])
    let c = contacts.find(x => x.actorId === job.giverActorId)
    if (!c) {
      c = { id: foundry.utils.randomID(), name: job.giverName, actorId: job.giverActorId, img: '' }
      contacts.push(c)
    }
    c.boonsOwing = [...(c.boonsOwing ?? []), { id: foundry.utils.randomID(), level: job.pay.boon, text: `For the job: ${job.title}` }]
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

// ------------------------------------------------------------- ops

const GM_ONLY = new Set(['save', 'offer', 'resolve', 'remove', 'expireDawn'])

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
      Object.assign(next, { status: keep.status, crew: keep.crew, declined: keep.declined, sentTo: keep.sentTo, pins: keep.pins, paid: keep.paid, offeredAt: keep.offeredAt, acceptedAt: keep.acceptedAt, resolvedAt: keep.resolvedAt })
      moved = keep.status === 'active' && !samePlace(keep.place, next.place)
      jobs[i] = next
    } else {
      next.status = 'draft'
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
   * GM: send the job out. The SPC texts the pitch to each character it's offered to (one buzz:
   * the text); with no text possible, the phone gets a Hustle notification instead. Each character
   * hears about a job once; nudge: true reminds everyone who hasn't answered.
   */
  async offer ({ jobId, nudge = false }) {
    const job = getJob(jobId)
    if (!job) return { status: 'error' }
    if (!job.offeredTo.length) return { status: 'error', reason: 'noone' }
    if (!['draft', 'offered', 'active'].includes(job.status)) return { status: 'error' }
    const fresh = job.status === 'draft'
    const targets = offerTargets(job, { nudge })
    const next = await patchJob(jobId, j => ({
      ...j,
      status: j.status === 'draft' ? 'offered' : j.status,
      offeredAt: j.offeredAt || Date.now(),
      sentTo: [...new Set([...j.sentTo, ...targets])]
    }))
    const textOffers = game.settings.get(MODULE_ID, 'textOffers')
    const messages = api('vtm-chronicle-phone-messages')
    for (const actorId of targets) {
      let texted = false
      if (textOffers && next.giverActorId && messages?.send && next.pitch && !nudge) {
        try { texted = !!(await messages.send(next.giverActorId, actorId, next.pitch)) } catch (err) { console.warn(`${MODULE_ID} | text failed`, err) }
      }
      if (!texted) {
        await notify(ownersOf(actorId), {
          title: nudge ? `${next.giverName} is waiting` : `${next.giverName} has work`,
          body: `${next.title} · ${payLine(next)}`,
          params: { jobId, actorId }
        })
      }
    }
    if (fresh) {
      wire('job.offered', {
        title: `${next.giverName} offers a job: ${next.title}`,
        detail: `To ${next.offeredTo.map(actorName).join(', ')}. ${payLine(next)}.`,
        icon: 'fa-solid fa-briefcase', severity: 'info', location: wireLocation(next), data: { jobId }
      })
    }
    return { status: 'ok', job: next, sent: targets.length }
  },

  /** Player: take the job (or join the crew of one already running). */
  async accept ({ jobId, actorId }) {
    const job = getJob(jobId)
    const verdict = canAccept(job, actorId)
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

  /** GM: it's over. done pays out, failed can bring Heat, cancelled just ends it. */
  async resolve ({ jobId, outcome, note = '' }) {
    const job = getJob(jobId)
    if (!job || !['done', 'failed', 'cancelled'].includes(outcome)) return { status: 'error' }
    if (!['offered', 'active', 'draft'].includes(job.status)) return { status: 'error' }
    const pins = await clearPins(job)
    let paid = null
    const problems = []
    if (outcome === 'done') {
      const each = payoutFor(job)
      for (const actorId of job.crew) {
        if (!(await payCash(job, actorId, each.cash))) problems.push(`${actorName(actorId)}: money not paid (is the Bank app on?)`)
        if (job.pay.boon && !(await giveBoon(job, actorId))) problems.push(`${actorName(actorId)}: boon not written to Contacts`)
      }
      paid = { cash: each.cash, boon: job.pay.boon }
    }
    const next = await patchJob(jobId, j => ({ ...j, status: outcome, pins, paid, outcome: String(note ?? ''), resolvedAt: Date.now() }))
    const loc = wireLocation(next)
    const crewNames = next.crew.map(actorName).join(', ')
    if (outcome === 'done') {
      wire('job.done', {
        title: `Job done: ${next.title}`, detail: `${crewNames || 'Nobody'} for ${next.giverName}. ${payLine(next)}.`,
        icon: 'fa-solid fa-sack-dollar', severity: 'good', actorId: next.crew[0] ?? null, location: loc,
        data: { jobId, actorIds: next.crew, cash: paid.cash, boon: paid.boon }
      })
      for (const actorId of next.crew) {
        const bits = [paid.cash ? `${money(paid.cash)} paid in` : '', paid.boon ? `${next.giverName} owes you a ${paid.boon} boon` : ''].filter(Boolean).join('. ')
        await notify(ownersOf(actorId), { title: `Job complete: ${next.title}`, body: bits || `${next.giverName} won't forget it.`, params: { jobId } })
      }
    } else if (outcome === 'failed') {
      // The Heat module listens for this and raises each crew member's Heat by data.heat.
      wire('job.failed', {
        title: `Job blown: ${next.title}`, detail: `${crewNames || 'Nobody'} for ${next.giverName}.${note ? ` ${note}` : ''}`,
        icon: 'fa-solid fa-burst', severity: next.heat ? 'danger' : 'warn', actorId: next.crew[0] ?? null, location: loc,
        data: { jobId, actorIds: next.crew, heat: next.heat }
      })
      for (const actorId of next.crew) {
        await notify(ownersOf(actorId), { title: `${next.giverName}`, body: note || 'You blew it. Don\'t call me for a while.', params: { jobId } })
      }
    } else {
      wire('job.cancelled', { title: `Job called off: ${next.title}`, detail: next.giverName, icon: 'fa-solid fa-xmark', data: { jobId, actorIds: next.crew } })
      for (const actorId of next.crew) {
        await notify(ownersOf(actorId), { title: `${next.giverName}`, body: note || 'Forget the job. It\'s off.', params: { jobId } })
      }
    }
    return { status: 'ok', job: next, problems }
  },

  /** GM: delete a job (drafts and finished ones). */
  async remove ({ jobId }) {
    const job = getJob(jobId)
    if (!job) return { status: 'error' }
    if (job.status === 'active') return { status: 'error', reason: 'active' }
    await clearPins(job)
    await saveJobs(getJobs().filter(j => j.id !== jobId))
    return { status: 'ok' }
  },

  /** Lead GM at dawn: offers nobody took go cold. */
  async expireDawn () {
    const ids = expiringAtDawn(getJobs())
    if (!ids.length) return { status: 'ok', expired: [] }
    await saveJobs(getJobs().map(j => (ids.includes(j.id) ? { ...j, status: 'expired', resolvedAt: Date.now() } : j)))
    return { status: 'ok', expired: ids }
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
