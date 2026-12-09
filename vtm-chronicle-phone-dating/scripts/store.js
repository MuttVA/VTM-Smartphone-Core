/**
 * Bleedr: where everything lives and how it changes.
 *
 *   The roster (world setting `roster`)   the profiles anyone may see; only a GM writes it.
 *   The Storyteller notes (one journal    each profile's hidden half: interest, who answers (auto or
 *     nobody but GMs can see)             the GM), hunt Difficulty, secret, notes.
 *   Each character (Actor flags)          `swipes.<id>`, `matches.<id>` (status, messages, date,
 *                                         hunt roll), `me` (their own dating profile), `lastFed`.
 *
 * Players write their own character's flags straight away (they own it), always by a dotted path
 * so they never overwrite what the GM wrote. Messages are an object keyed by id for the same reason.
 * The lead GM's client watches those changes (updateActor) and answers: auto profiles like back,
 * accept dates and reply; anything set to "GM" lands in the Storyteller's inbox instead.
 */

import {
  normalizeProfile, normalizeSecret, matchChance, RESONANCE_INFO, INTENSITY_INFO, normResonance, normIntensity, clamp, normSpice, DATE_LINES, BOOST_MS, boostLeft
} from './data.js'
import { has } from './subs.js'

export const MODULE_ID = 'vtm-chronicle-phone-dating'
const NOTES_FLAG = 'notesStore'
const MAX_MSGS = 120

export const setting = (key) => { try { return game.settings.get(MODULE_ID, key) } catch { return undefined } }
/** Bleedr 0.2: how steamy the app reads (sweet | flirty | steamy). */
export const spice = () => normSpice(setting('spice'))
export const appName = () => String(setting('appName') || 'Tinder').trim() || 'Tinder'

const phone = () => game.modules.get('vtm-chronicle-phone')?.api ?? null
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** True on exactly one client: the lead GM. */
export function isLeadGM () {
  const core = game.modules.get('vtm-chronicle-core')?.api?.wire
  if (core?.isLeadGM) return core.isLeadGM()
  const lead = game.users?.activeGM
  return lead ? lead.id === game.user.id : !!game.user?.isGM
}

/* ------------------------------------------------------------------ roster */

export function roster () {
  const raw = setting('roster')
  return (Array.isArray(raw) ? raw : []).map(normalizeProfile).filter(p => p.id)
}
export const profileById = (id) => roster().find(p => p.id === id) ?? null

async function saveRoster (list) {
  if (!game.user.isGM) return
  await game.settings.set(MODULE_ID, 'roster', list.map(normalizeProfile))
}

/** GM: add or replace a profile, and its hidden half. Returns the id. */
export async function saveProfile (profile, secret = null) {
  const list = roster()
  const p = normalizeProfile({ ...profile, id: profile.id || foundry.utils.randomID() })
  const i = list.findIndex(x => x.id === p.id)
  if (i >= 0) list[i] = { ...list[i], ...p }
  else list.unshift(p)
  await saveRoster(list)
  if (secret) await saveSecret(p.id, secret)
  return p.id
}

export async function removeProfile (id) {
  await saveRoster(roster().filter(p => p.id !== id))
  const j = notesJournal()
  if (j) await j.update({ [`flags.${MODULE_ID}.secrets.-=${id}`]: null })
}

export async function setProfileField (id, patch) {
  const list = roster()
  const i = list.findIndex(x => x.id === id)
  if (i < 0) return
  list[i] = { ...list[i], ...patch }
  await saveRoster(list)
}

/* ------------------------------------------------- the Storyteller's notes */

export function notesJournal () {
  return game.journal?.find?.(j => j.getFlag?.(MODULE_ID, NOTES_FLAG)) ?? null
}

/** Lead GM, once: the hidden journal that holds every profile's secret half. */
export async function ensureNotesJournal () {
  if (!game.user.isGM || notesJournal()) return notesJournal()
  if (!isLeadGM()) return null
  return JournalEntry.create({
    name: `${appName()}: Storyteller notes (do not delete)`,
    ownership: { default: 0 },
    flags: { [MODULE_ID]: { [NOTES_FLAG]: true, secrets: {} } }
  })
}

export function secretOf (id) {
  const all = notesJournal()?.getFlag?.(MODULE_ID, 'secrets') ?? {}
  return normalizeSecret(all[id] ?? {})
}

export async function saveSecret (id, secret) {
  const j = notesJournal() ?? await ensureNotesJournal()
  if (!j) return
  await j.update({ [`flags.${MODULE_ID}.secrets.${id}`]: normalizeSecret(secret) })
}

/* ------------------------------------------------------ a character's side */

export const hungerOf = (actor) => clamp(actor?.system?.hunger?.value ?? 0, 0, 5)
export const isVampire = (actor) => actor?.type === 'vampire' || actor?.system?.hunger !== undefined

export function swipesOf (actor) { return actor?.getFlag?.(MODULE_ID, 'swipes') ?? {} }

/** Every match this character has, newest activity first, each with its messages as a sorted list. */
export function matchesOf (actor) {
  const raw = actor?.getFlag?.(MODULE_ID, 'matches') ?? {}
  return Object.entries(raw)
    .filter(([, m]) => m && typeof m === 'object')
    .map(([id, m]) => {
      const msgs = Object.entries(m.msgs ?? {}).filter(([, x]) => x?.text).map(([mid, x]) => ({ id: mid, ...x })).sort((a, b) => a.at - b.at)
      return { id, ...m, msgs, last: msgs.at(-1)?.at ?? m.at ?? 0 }
    })
    .sort((a, b) => b.last - a.last)
}
export const matchOf = (actor, id) => matchesOf(actor).find(m => m.id === id) ?? null

export function myProfile (actor) {
  const me = actor?.getFlag?.(MODULE_ID, 'me') ?? {}
  return {
    name: String(me.name ?? actor?.name ?? '').slice(0, 40),
    age: me.age ?? '',
    bio: String(me.bio ?? ''),
    photo: String(me.photo ?? ''),
    lookingFor: String(me.lookingFor ?? 'Something tonight')
  }
}

const newMsg = (from, text) => ({ from, text: String(text).trim().slice(0, 600), at: Date.now() })

/** A player swipes. Likes are saved as pending; the lead GM's client answers them. */
export async function swipe (actor, candId, kind, { note = '', likedYou = false } = {}) {
  const upd = { [`flags.${MODULE_ID}.swipes.${candId}`]: { v: kind, at: Date.now() } }
  if (kind === 'like' || kind === 'shot') {
    const m = { status: 'pending', kind, at: Date.now(), unread: 0 }
    // 0.6: they liked you first (the Likes tab), so it's a match; Platinum can send a note with a Super Like.
    if (likedYou) m.likedYou = true
    if (note && String(note).trim()) m.msgs = { [foundry.utils.randomID()]: newMsg('me', note) }
    upd[`flags.${MODULE_ID}.matches.${candId}`] = m
  }
  await actor.update(upd)
}

/** Bleedr 0.4 Rewind: take back the last swipe, unless they already matched or answered. */
export async function unswipe (actor, candId) {
  const m = matchOf(actor, candId)
  if (m && !['pending', 'declined'].includes(m.status)) return false
  const upd = { [`flags.${MODULE_ID}.swipes.-=${candId}`]: null }
  if (m) upd[`flags.${MODULE_ID}.matches.-=${candId}`] = null
  await actor.update(upd)
  return true
}

/** Bleedr 0.4 Boost: 30 minutes in which automatic profiles are a little keener. */
export const boostUntil = (actor) => Number(actor?.getFlag?.(MODULE_ID, 'boostUntil')) || 0
export async function boost (actor) {
  const until = Date.now() + BOOST_MS
  await actor.update({ [`flags.${MODULE_ID}.boostUntil`]: until })
  return until
}

export async function sendMessage (actor, candId, text, from = 'me') {
  if (!String(text ?? '').trim()) return
  const id = foundry.utils.randomID()
  const upd = { [`flags.${MODULE_ID}.matches.${candId}.msgs.${id}`]: newMsg(from, text) }
  if (from === 'me') upd[`flags.${MODULE_ID}.matches.${candId}.waiting`] = Date.now()
  else {
    upd[`flags.${MODULE_ID}.matches.${candId}.waiting`] = 0
    upd[`flags.${MODULE_ID}.matches.${candId}.unread`] = (matchOf(actor, candId)?.unread ?? 0) + 1
  }
  await actor.update(upd)
  await trimMessages(actor, candId)
}

async function trimMessages (actor, candId) {
  const m = matchOf(actor, candId)
  if (!m || m.msgs.length <= MAX_MSGS) return
  const drop = m.msgs.slice(0, m.msgs.length - MAX_MSGS)
  await actor.update(Object.fromEntries(drop.map(x => [`flags.${MODULE_ID}.matches.${candId}.msgs.-=${x.id}`, null])))
}

export async function setMatch (actor, candId, patch) {
  const upd = {}
  for (const [k, v] of Object.entries(patch)) upd[`flags.${MODULE_ID}.matches.${candId}.${k}`] = v
  await actor.update(upd)
}

export async function markRead (actor, candId) {
  if (!actor?.isOwner) return
  if ((matchOf(actor, candId)?.unread ?? 0) > 0) await setMatch(actor, candId, { unread: 0 })
}

export async function askDate (actor, candId, { place, when }) {
  await setMatch(actor, candId, { status: 'date', date: { place: String(place).slice(0, 80), when: String(when).slice(0, 60), at: Date.now() } })
}

export async function unmatch (actor, candId) {
  await setMatch(actor, candId, { status: 'unmatched' })
}

export async function saveMe (actor, me) {
  await actor.update({ [`flags.${MODULE_ID}.me`]: me })
}

/** GM: start over for one character (every swipe and match). */
export async function resetCharacter (actor) {
  await actor.update({ [`flags.${MODULE_ID}.-=swipes`]: null, [`flags.${MODULE_ID}.-=matches`]: null })
}

/* ------------------------------------------------------------- side effects */

function owners (actor) {
  return game.users.filter(u => !u.isGM && actor.testUserPermission?.(u, 'OWNER'))
}

/** A notification on the phones of everyone who plays this character. */
export async function notifyOwners (actor, title, body, params = {}) {
  const p = phone()
  if (!p?.pushNotification) return
  for (const user of owners(actor)) {
    try { await p.pushNotification({ title, body, icon: setting('look') === 'classic' ? 'fa-solid fa-martini-glass' : 'fa-solid fa-fire-flame-curved', appId: MODULE_ID, params: { actorId: actor.id, ...params } }, user) } catch (err) { console.warn(`${MODULE_ID} | notification failed`, err) }
  }
}

/** Tell the Storyteller something needs them: a notification on the GM's own phone, and a toast. */
export async function alertStoryteller (actor, title, body, params = {}) {
  if (!game.user?.isGM) return
  try { ui.notifications?.info(`${appName()}: ${title}. ${body}`) } catch { /* no UI in tests */ }
  try { await phone()?.pushNotification?.({ title: `${appName()}: ${title}`, body, icon: setting('look') === 'classic' ? 'fa-solid fa-martini-glass' : 'fa-solid fa-fire-flame-curved', appId: MODULE_ID, params: { actorId: actor.id, ...params } }, game.user) } catch (err) { console.warn(`${MODULE_ID} | GM notification failed`, err) }
}

export function wire (type, data) {
  try { game.modules.get('vtm-chronicle-core')?.api?.wire?.emit(type, { source: MODULE_ID, icon: 'fa-solid fa-martini-glass', ...data }) } catch { /* the wire is optional */ }
}

/* --------------------------------------------- the lead GM answers changes */

const handled = new Set()
const later = (ms, fn) => setTimeout(() => { Promise.resolve(fn()).catch(err => console.error(`${MODULE_ID} |`, err)) }, ms)
const pause = () => (setting('instant') ? 50 : 1500 + Math.random() * 4500)

/** Called on the lead GM for every change to a character's Bleedr flags (and once at ready). */
export async function answer (actor, { aiReply = null } = {}) {
  if (!isLeadGM() || !actor) return
  for (const m of matchesOf(actor)) {
    const prof = profileById(m.id)
    if (!prof) continue
    const sec = secretOf(m.id)
    // A new like.
    if (m.status === 'pending' && !m.asked) {
      const key = `${actor.id}:${m.id}:like:${m.at}`
      if (handled.has(key)) continue
      handled.add(key)
      if (sec.replyMode === 'gm') {
        await setMatch(actor, m.id, { asked: Date.now() })
        await alertStoryteller(actor, `${actor.name} liked ${prof.name}`, m.likedYou ? `${prof.name} liked them first (the Likes tab). Match or pass?` : m.kind === 'shot' ? `Sent a ${setting('look') === 'classic' ? 'Last Call' : 'Super Like'}. Match or pass?` : 'Match or pass?', { candId: m.id })
      } else {
        const priority = boostLeft(boostUntil(actor), m.at || Date.now()) > 0 || has(actor, 3)
        const yes = !!m.likedYou || Math.random() * 100 < matchChance(sec.interest, m.kind, priority)
        // A like taken back with Rewind meanwhile gets no answer.
        later(pause(), () => { const now = matchOf(actor, m.id); if (now?.status === 'pending' && now.at === m.at) return decide(actor, m.id, yes) })
      }
      continue
    }
    // A date request.
    if (m.status === 'date' && m.date && !m.date.asked) {
      const key = `${actor.id}:${m.id}:date:${m.date.at}`
      if (handled.has(key)) continue
      handled.add(key)
      wire('dating.date', { title: `${actor.name} asked ${prof.name} out: ${m.date.place}${m.date.when ? `, ${m.date.when}` : ''}`, detail: `Through ${appName()}. A hunt, most likely.`, actorId: actor.id })
      await setMatch(actor, m.id, { 'date.asked': Date.now() })
      if (sec.replyMode === 'gm') {
        await alertStoryteller(actor, `${actor.name} asked ${prof.name} out`, `${m.date.place}${m.date.when ? `, ${m.date.when}` : ''}. Accept or turn it down.`, { candId: m.id })
      } else {
        const yes = sec.interest >= 100 || Math.random() * 100 < clamp(sec.interest + 15, 5, 98)
        later(pause(), () => answerDate(actor, m.id, yes))
      }
      continue
    }
    // A message waiting on a reply.
    if (m.waiting && ['matched', 'dateSet', 'date', 'fed'].includes(m.status)) {
      const key = `${actor.id}:${m.id}:msg:${m.waiting}`
      if (handled.has(key)) continue
      handled.add(key)
      const lastText = m.msgs.at(-1)?.text ?? ''
      if (sec.replyMode === 'auto' && aiReply && setting('aiReplies') === 'auto') {
        later(pause() + 2000, async () => {
          const fresh = game.actors.get(actor.id)
          if (!matchOf(fresh, m.id)?.waiting) return // the GM got there first
          const text = await aiReply(fresh, m.id).catch(() => '')
          if (text) await reply(fresh, m.id, text)
          else await alertStoryteller(fresh, `${prof.name} has a message`, `${actor.name}: "${lastText.slice(0, 80)}"`, { candId: m.id })
        })
      } else {
        await alertStoryteller(actor, `${actor.name} → ${prof.name}`, `"${lastText.slice(0, 90)}"`, { candId: m.id })
      }
    }
  }
}

/** GM (or the auto answer): the profile likes back, or quietly doesn't. */
export async function decide (actor, candId, yes) {
  const prof = profileById(candId)
  if (!prof) return
  if (!yes) { await setMatch(actor, candId, { status: 'declined', asked: Date.now() }); return }
  await setMatch(actor, candId, { status: 'matched', matchedAt: Date.now(), asked: Date.now(), unread: prof.opener ? 1 : 0 })
  if (prof.opener) {
    const id = foundry.utils.randomID()
    await actor.update({ [`flags.${MODULE_ID}.matches.${candId}.msgs.${id}`]: { from: 'them', text: prof.opener, at: Date.now() + 1 } })
  }
  await notifyOwners(actor, appName(), setting('look') === 'classic' ? `It's a match! You and ${prof.name} like each other.` : 'You have a new match! 🔥', { candId, screen: 'match' })
  wire('dating.match', { title: `${actor.name} matched with ${prof.name}`, detail: `On ${appName()}.`, actorId: actor.id })
}

export async function answerDate (actor, candId, yes, text = '') {
  const prof = profileById(candId)
  const m = matchOf(actor, candId)
  if (!prof || !m) return
  if (yes) {
    await setMatch(actor, candId, { status: 'dateSet' })
    await reply(actor, candId, text || pickLine(DATE_LINES.yes[spice()]))
  } else {
    await setMatch(actor, candId, { status: 'matched', date: null })
    await reply(actor, candId, text || pickLine(DATE_LINES.no[spice()]))
  }
}

const pickLine = (arr) => arr[Math.floor(Math.random() * arr.length)]

/** GM: a message from the profile to the character. */
export async function reply (actor, candId, text) {
  const prof = profileById(candId)
  if (!prof || !String(text ?? '').trim()) return
  await sendMessage(actor, candId, text, 'them')
  await notifyOwners(actor, prof.name, String(text).slice(0, 120), { candId })
}

/** GM: the profile goes cold on the character. */
export async function ghost (actor, candId) {
  await setMatch(actor, candId, { status: 'ghosted', waiting: 0 })
}

/**
 * GM: the feeding happened. Lowers Hunger, records the Resonance, tells the player how it tasted.
 *   slake   how much Hunger it took off (0-5)
 *   drained true if the vessel died: the profile disappears for everyone
 */
export async function feed (actor, candId, { slake = 1, drained = false, revealTo = true } = {}) {
  const prof = profileById(candId)
  if (!prof) return
  const before = hungerOf(actor)
  const after = clamp(before - slake, drained ? 0 : 1, 5)
  const res = normResonance(prof.resonance)
  const inten = normIntensity(prof.intensity)
  const R = RESONANCE_INFO[res]
  const I = INTENSITY_INFO[inten]
  const upd = {
    [`flags.${MODULE_ID}.matches.${candId}.status`]: drained ? 'drained' : 'fed',
    [`flags.${MODULE_ID}.matches.${candId}.fedAt`]: Date.now(),
    [`flags.${MODULE_ID}.matches.${candId}.waiting`]: 0,
    [`flags.${MODULE_ID}.lastFed`]: { candId, name: prof.name, resonance: res, intensity: inten, at: Date.now(), drained }
  }
  if (isVampire(actor) && after !== before) upd['system.hunger.value'] = after
  await actor.update(upd)
  if (drained) await setProfileField(candId, { gone: true, active: false })

  const taste = res === 'none' ? 'thin and empty, no Resonance to speak of' : `${R.label}${inten !== 'fleeting' ? ` (${I.label})` : ''}: ${R.emotion}`
  const bonus = (inten === 'intense' || inten === 'acute') && R.disciplines.length ? ` ${I.note.replace('the matching Disciplines', R.disciplines.join(' and '))}` : ''
  try {
    const whisper = [...game.users.filter(u => u.isGM).map(u => u.id), ...(revealTo ? owners(actor).map(u => u.id) : [])]
    await ChatMessage.create({
      speaker: { alias: appName() },
      whisper,
      content: `<div class="nc-chat"><div class="nc-chat-head"><i class="fa-solid fa-droplet"></i> ${esc(actor.name)} fed on ${esc(prof.name)}</div>
        <div>Hunger ${before} → ${after}${drained ? '. <strong>The vessel did not survive.</strong>' : '.'}</div>
        <div class="nc-chat-res" style="--res:${R.color}">The blood tasted ${esc(taste)}.${esc(bonus)}</div></div>`
    })
  } catch (err) { console.warn(`${MODULE_ID} | feeding card failed`, err) }
  wire(drained ? 'dating.drained' : 'dating.fed', {
    title: drained ? `${actor.name} drained ${prof.name}` : `${actor.name} fed on ${prof.name}`,
    detail: `${appName()} date. Hunger ${before} → ${after}. ${R.label}${inten !== 'fleeting' ? `, ${I.label}` : ''}.${drained ? ' A missing person with a dating-app trail.' : ''}`,
    actorId: actor.id,
    severity: drained ? 'danger' : 'info'
  })
}
