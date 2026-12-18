/**
 * VtM Chronicle Suite — Phone: Calls
 *
 * A live Phone app. Like Messages, calls are keyed by Actor (not User) so
 * PCs can call each other's characters and NPCs uniformly, and all call
 * state lives as flag data on a single shared, player-writable JournalEntry
 * — same pattern as Messages/Calendar, for the same reason (Journal
 * permissions can be opened up; world Settings can't).
 *
 * A call record's lifecycle: ringing -> active -> ended, or ringing ->
 * declined/cancelled/missed. The *same* record backs the live call screen
 * (ringing/active) and, once terminal, a Recents entry — there's no
 * separate history log to keep in sync.
 *
 * Live sync reuses the lesson from Messages: don't try to read what
 * changed out of the update hook's own diff payload (unreliable once a
 * flag path already has data) — just compare each call's current status
 * against what we last saw and react to the difference.
 */

import { formatNumber, normalizeNumber, findByNumber, assignMissing, tappedAmong, shortDuration, digitsOf } from './numbers.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const MODULE_ID = 'vtm-chronicle-phone-calls'
const STORE_MARKER = 'isCallStore'
const DEFAULT_IMG = 'icons/svg/mystery-man.svg'
const RING_TIMEOUT_MS = 30 * 1000
const TERMINAL_STATUSES = ['ended', 'declined', 'cancelled', 'missed']

let phoneRef = null

/** A lang string with a fallback (new strings only exist after a client reload). */
function localizeOr (key, fallback, data = null) {
  const full = `${MODULE_ID}.${key}`
  if (!game.i18n.has?.(full)) return data ? fallback.replace(/\{(\w+)\}/g, (_, k) => data[k] ?? '') : fallback
  return data ? game.i18n.format(full, data) : game.i18n.localize(full)
}

function offerVoicemail (fromActorId, toActorId) {
  voicemailOffers.set(fromActorId, { toActorId, at: Date.now() })
}
let audioCtx = null
let masterGainNode = null
let activeRingAudio = null
let ringLoopHandle = null
let ringingForCallId = null
let ringbackLoopHandle = null
let ringbackForCallId = null

/** contentEl -> context, for every open Phone app screen (tabs or call screen), so live call updates can re-render them. */
const openScreens = new Map()
/** contentEl -> which tab (keypad/favorites/recents) it's currently showing. */
const tabState = new Map()
/** contentEl -> the actorId currently chosen in the keypad's contact picker, before placing the call. */
const dialSelection = new Map()
/** contentEl -> digits typed on the keypad (0.9: they dial). */
const dialDigits = new Map()
/** contentEl -> the setTimeout handle ticking an active call's timer. */
const callTimers = new Map()
/** callId -> status we've already reacted to, so we notice exactly one transition per status change regardless of how the update hook's diff is shaped. */
const lastKnownStatus = new Map()
/** groupCallId -> {actorId: status} we've already reacted to — same "diff against last known" approach as lastKnownStatus, just one status per participant instead of one for the whole call. */
const lastKnownGroupCallStatuses = new Map()
/** groupCallId -> whether it had already ended last time we checked, so we react to "just ended" exactly once. */
const lastKnownGroupCallEnded = new Map()
/** Voicemail ids this client has already seen, so only new ones notify. */
const knownVoicemailIds = new Set()
/** actorId -> { toActorId, at }: "no answer, leave a voicemail?" offered to whoever just called. */
const voicemailOffers = new Map()
/** contentEl -> { toActorId } while the voicemail compose sheet is open. */
const voicemailCompose = new Map()
/** contentEl -> voicemail id currently expanded. */
const voicemailOpen = new Map()

// ------------------------------------------------------------------ store

function findStoreJournal () {
  return game.journal.find(j => j.getFlag(MODULE_ID, STORE_MARKER))
}

async function ensureStoreJournal () {
  const existing = findStoreJournal()
  if (existing) return existing
  if (!game.user.isGM) return null

  const journal = await JournalEntry.create({
    name: 'Chronicle Calls',
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
    flags: { [MODULE_ID]: { [STORE_MARKER]: true, calls: {}, groupCalls: {} } }
  })
  console.log(`${MODULE_ID} | Created the shared calls journal`)
  return journal
}

function getAllCalls () {
  return findStoreJournal()?.getFlag(MODULE_ID, 'calls') ?? {}
}

async function writeCall (call) {
  const journal = await ensureStoreJournal()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return null
  }
  await journal.update({ [`flags.${MODULE_ID}.calls.${call.id}`]: call })
  return call
}

function getAllGroupCalls () {
  return findStoreJournal()?.getFlag(MODULE_ID, 'groupCalls') ?? {}
}

async function writeGroupCall (call) {
  const journal = await ensureStoreJournal()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return null
  }
  await journal.update({ [`flags.${MODULE_ID}.groupCalls.${call.id}`]: call })
  return call
}

// -------------------------------------------------------------- voicemail

function getAllVoicemails () {
  return findStoreJournal()?.getFlag(MODULE_ID, 'voicemails') ?? {}
}

async function writeVoicemail (vm) {
  const journal = await ensureStoreJournal()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return null
  }
  await journal.update({ [`flags.${MODULE_ID}.voicemails.${vm.id}`]: vm })
  return vm
}

async function deleteVoicemail (id) {
  const journal = await ensureStoreJournal()
  if (!journal) return
  await journal.update({ [`flags.${MODULE_ID}.voicemails.-=${id}`]: null })
}

// ------------------------------------------------- numbers & lines (0.9)

/** { actorId: ten digits } for every character with a number. Burners keep their own (Phone 0.29). */
function getNumbers () {
  return findStoreJournal()?.getFlag(MODULE_ID, 'numbers') ?? {}
}

/** { actorId: { tapped, by, since, hideId } }: what the Storyteller has done to each line. */
function getLines () {
  return findStoreJournal()?.getFlag(MODULE_ID, 'lines') ?? {}
}

function getTapLog () {
  return findStoreJournal()?.getFlag(MODULE_ID, 'taplog') ?? {}
}

/** A character's phone number as ten digits ('' when none yet). */
function numberOf (actorId) {
  if (!actorId) return ''
  if (phoneRef?.isBurner?.(actorId)) return digitsOf(game.actors.get(actorId)?.number ?? '')
  return getNumbers()[actorId] ?? ''
}

/** Lead GM: give every character that has no number one. Runs on load and when Actors are made. */
let numbering = null
async function ensureNumbers () {
  if (!game.user.isGM || game.user.id !== game.users.activeGM?.id) return
  if (numbering) return numbering
  numbering = (async () => {
    const journal = await ensureStoreJournal()
    if (!journal) return
    const numbers = getNumbers()
    const taken = { ...numbers }
    for (const b of phoneRef?.burners?.({ includeDead: true }) ?? []) if (b?.number) taken[b.id] = digitsOf(b.number)
    const added = assignMissing(taken, chronicleActors().map(a => a.id))
    if (Object.keys(added).length) await journal.update({ [`flags.${MODULE_ID}.numbers`]: { ...numbers, ...added } })
  })()
  try { await numbering } finally { numbering = null }
}

/** Who answers a typed number: a burner (Phone 0.29) or a character. Null when nobody has it. */
function findActorIdByNumber (typed) {
  const burner = phoneRef?.findBurnerByNumber?.(typed)
  if (burner) return burner.id
  return findByNumber(getNumbers(), typed)
}

/** GM: give a character a number. Returns an error string, or null when it worked. */
async function setNumber (actorId, typed) {
  const journal = await ensureStoreJournal()
  if (!journal || !actorId) return 'no store'
  const value = normalizeNumber(typed)
  if (!value) return localizeOr('lines.BadNumber', 'A number needs 7 or 10 digits.')
  const owner = findActorIdByNumber(value)
  if (owner && owner !== actorId && digitsOf(numberOf(owner)) === value) {
    return localizeOr('lines.NumberTaken', '{name} already has that number.', { name: game.actors.get(owner)?.name ?? '?' })
  }
  await journal.update({ [`flags.${MODULE_ID}.numbers.${actorId}`]: value })
  return null
}

async function updateLine (actorId, patch) {
  const journal = await ensureStoreJournal()
  if (!journal || !actorId) return
  const line = { ...(getLines()[actorId] ?? {}), ...patch }
  if (patch.tapped === true && !line.since) line.since = Date.now()
  if (patch.tapped === false) line.since = null
  await journal.update({ [`flags.${MODULE_ID}.lines.${actorId}`]: line })
}

function hidesCallerId (actorId) {
  return !!getLines()[actorId]?.hideId
}

/** Lead GM: one line in the wiretap log. Also goes on the Chronicle Wire for the Storyteller's tools. */
async function logTap (entry) {
  if (!game.user.isGM || game.user.id !== game.users.activeGM?.id) return
  const journal = await ensureStoreJournal()
  if (!journal) return
  const id = foundry.utils.randomID()
  const log = getTapLog()
  const update = { [`flags.${MODULE_ID}.taplog.${id}`]: { id, at: Date.now(), ...entry } }
  // Keep the newest 200.
  const old = Object.values(log).sort((a, b) => b.at - a.at).slice(199)
  for (const o of old) update[`flags.${MODULE_ID}.taplog.-=${o.id}`] = null
  await journal.update(update)
  try {
    game.modules.get('vtm-chronicle-core')?.api?.wire?.emit?.('call.tapped', {
      source: MODULE_ID, icon: 'fa-solid fa-ear-listen', gmOnly: true, ...entry
    })
  } catch { /* the wire is optional */ }
}

const nameForLog = (actorId, number) => actorId ? (game.actors.get(actorId)?.name ?? '?') : formatNumber(number)

/** Setting with a fallback (settings are registered at init; tests may run without them). */
function setting (key, fallback) {
  try { return game.settings.get(MODULE_ID, key) ?? fallback } catch { return fallback }
}

async function leaveVoicemail (fromActorId, toActorId, { text = '', audio = null } = {}) {
  const trimmed = (text ?? '').trim()
  if (!trimmed && !audio) return null
  return writeVoicemail({
    id: foundry.utils.randomID(),
    fromActorId,
    toActorId,
    fromUserId: game.user.id,
    text: trimmed,
    audio: audio || null,
    at: Date.now(),
    heard: false
  })
}

function voicemailsFor (actorId) {
  return Object.values(getAllVoicemails())
    .filter(v => v.toActorId === actorId)
    .sort((a, b) => b.at - a.at)
}

function unheardVoicemails (actorId) {
  return voicemailsFor(actorId).filter(v => !v.heard).length
}

// ------------------------------------------------------- signal & burners

/** Phone 0.27+: the player(s) who would actually pick up for actorId — whoever holds it as a burner, else its player. */
function usersAnsweringFor (actorId) {
  const holder = phoneRef?.heldBy?.(actorId)
  if (holder && game.users.get(holder)) return [game.users.get(holder)]
  if (phoneRef?.getNpcRoster?.().includes(actorId)) return []
  return game.users.filter(u => !u.isGM && u.character?.id === actorId)
}

/** Phone 0.27+: a player is holding this NPC/burner phone, so it rings for them, not the GM. */
function isHeldByPlayer (actorId) {
  return !!phoneRef?.isHeldByPlayer?.(actorId)
}

function myHeldActorIds () {
  if (game.user.isGM) return []
  return (phoneRef?.myHeldPhones?.() ?? []).map(a => a.id)
}

/** Phone 0.27+: does this player's phone have bars? GMs (voicing NPCs) always do. */
function iHaveService () {
  if (game.user.isGM || typeof phoneRef?.hasService !== 'function') return true
  return phoneRef.hasService(game.user)
}

/** Phone 0.27+: false when everyone who'd answer for actorId is out of signal. */
function calleeHasService (actorId) {
  if (typeof phoneRef?.hasService !== 'function') return true
  const users = usersAnsweringFor(actorId)
  if (!users.length) return true
  return users.some(u => phoneRef.hasService(u))
}

// --------------------------------------------------------------- identity

/**
 * Whether actorId should be treated as a real player's PC (rings straight
 * to them) rather than an NPC (rings the GM instead). The GM's own curated
 * NPC roster is the authoritative signal — it wins even if some user
 * account happens to have this Actor set as their default "character" (a
 * stray/leftover assignment shouldn't silently stop an NPC's phone from
 * ringing the GM).
 */
function isPlayerCharacterActor (actorId) {
  if (phoneRef?.getNpcRoster?.().includes(actorId)) return false
  return game.users.some(u => !u.isGM && u.character?.id === actorId)
}

function getGmSpeakingAsActorId () {
  return game.user.getFlag(MODULE_ID, 'gmSpeakingAs') ?? null
}

async function setGmSpeakingAsActorId (actorId) {
  await game.user.setFlag(MODULE_ID, 'gmSpeakingAs', actorId || null)
}

/** Mirrors Messages' identity resolution: context.actor (a player's own character, or a GM NPC Phone's pinned NPC) wins; otherwise the GM's own phone falls back to its "speaking as" picker. */
function resolveMyActorId (context) {
  if (context.actor) return context.actor.id
  if (context.user.isGM) return getGmSpeakingAsActorId()
  return null
}

/**
 * Whose Contacts nicknames and favorites a screen should read for the
 * current viewer — normally the viewing player's own User account, but
 * inside a GM's NPC Phone, context.user is still the GM's own account
 * (NPCs have no User of their own), so every NPC phone would otherwise
 * share the GM's own personal Contacts nicknames and Favorites list.
 * Actor documents support getFlag/setFlag exactly like User does.
 */
function resolveViewerIdentity (context) {
  return context.isNpcPhone ? context.actor : context.user
}

function buildGmActorOptions (selectedId) {
  return chronicleActors()
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(a => ({ id: a.id, name: a.name, isSelected: a.id === selectedId }))
}

/** How `user` should see actorId displayed — their own Contacts nickname/picture if set, else the Actor's own name/portrait. Same helper as Messages, kept local since these are independent modules. Used wherever the viewer is the one choosing who to call (the dial picker, Favorites, outgoing Recents) — they should see who's actually on the list. */
function getContactDisplay (actorId, user) {
  const actor = game.actors.get(actorId)
  const contactsApi = game.modules.get('vtm-chronicle-phone-contacts')?.api
  const override = contactsApi?.getContactOverride?.(actorId, user)
  const selfNickname = contactsApi?.getSelfNickname?.(actorId)
  return {
    name: override?.name || selfNickname || actor?.name || game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
    img: override?.img || phoneRef?.portraitOf?.(actor) || actor?.img || DEFAULT_IMG
  }
}

/** 0.9: who you called, as you'd see them: a number typed by hand stays a number until it's a saved contact. */
function dialedDisplay (call, identity) {
  const id = call.calleeActorId
  if (!id) return { name: formatNumber(call.calleeNumber), img: DEFAULT_IMG }
  if (call.calleeNumber && !phoneRef?.isBurner?.(id) &&
      !game.modules.get('vtm-chronicle-phone-contacts')?.api?.getContactOverride?.(id, identity)) {
    return { name: formatNumber(call.calleeNumber), img: DEFAULT_IMG }
  }
  return getContactDisplay(id, identity)
}

/**
 * How `user` should see the *caller's* identity on an incoming/received
 * call specifically. Unlike the dial picker (where you're choosing from
 * people you already have permission to see), an incoming call can come
 * from anyone — so if `user` hasn't added this Actor as a Contact at all,
 * this deliberately shows "Unknown Caller" instead of leaking their real
 * name/portrait, the way an unsaved number does on a real phone.
 */
function getCallerDisplay (actorId, user) {
  const override = game.modules.get('vtm-chronicle-phone-contacts')?.api?.getContactOverride?.(actorId, user)
  if (!override) {
    // 0.9: an unsaved caller shows their number, like a real phone, unless the Storyteller hid their caller ID.
    if (hidesCallerId(actorId)) return { name: localizeOr('NoCallerId', 'No Caller ID'), img: DEFAULT_IMG }
    const number = numberOf(actorId)
    return { name: number ? formatNumber(number) : game.i18n.localize(`${MODULE_ID}.UnknownCaller`), img: DEFAULT_IMG }
  }
  const actor = game.actors.get(actorId)
  return {
    name: override.name || actor?.name || game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
    img: override.img || phoneRef?.portraitOf?.(actor) || actor?.img || DEFAULT_IMG
  }
}

// -------------------------------------------------------------- lifecycle

/** Who a ringing call should reach: the player whose character it is, or — since NPCs have no user of their own — the GM. */
function isCallForMe (call) {
  // 0.9: a number nobody has rings the Storyteller.
  if (!call.calleeActorId) return game.user.isGM
  if (game.user.isGM) return !isPlayerCharacterActor(call.calleeActorId) && !isHeldByPlayer(call.calleeActorId)
  const myId = game.user.character?.id
  if (myId && call.calleeActorId === myId) return true
  return myHeldActorIds().includes(call.calleeActorId)
}

function isCallFromMe (call) {
  return call.callerUserId === game.user.id
}

function findLiveCallForActor (actorId) {
  return Object.values(getAllCalls())
    .find(c => (c.callerActorId === actorId || c.calleeActorId === actorId) && ['ringing', 'active'].includes(c.status)) ?? null
}

async function startCall (myActorId, otherActorId, { number = '' } = {}) {
  if (findLiveCallForActor(myActorId)) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.AlreadyInCall`))
    return null
  }
  if (!iHaveService()) {
    ui.notifications.warn(localizeOr('warnings.NoService', 'No service. The call could not go through.'))
    return null
  }
  // 0.9: dialing a number nobody has. It rings the Storyteller, who can answer as anyone, or it isn't in service.
  if (!otherActorId) {
    const dialed = digitsOf(number)
    if (dialed.length < 7) return null
    const notInService = setting('unlistedNumbers', 'gm') === 'notInService' || !game.users.some(u => u.isGM && u.active)
    const now = Date.now()
    const call = {
      id: foundry.utils.randomID(),
      callerActorId: myActorId,
      calleeActorId: null,
      calleeNumber: dialed,
      callerUserId: game.user.id,
      status: notInService ? 'missed' : 'ringing',
      notInService,
      startedAt: now,
      connectedAt: null,
      endedAt: notInService ? now : null
    }
    lastKnownStatus.set(call.id, call.status)
    const written = await writeCall(call)
    if (!written) return null
    if (notInService) {
      playNotInService()
      ui.notifications.info(localizeOr('NotInService', 'The number you have dialed is not in service.'))
      refreshOpenScreens()
      return null
    }
    scheduleRingTimeout(call.id)
    return call
  }
  // The other phone is out of signal: it goes straight to voicemail.
  if (!calleeHasService(otherActorId)) {
    const now = Date.now()
    const missed = { id: foundry.utils.randomID(), callerActorId: myActorId, calleeActorId: otherActorId, callerUserId: game.user.id, status: 'missed', startedAt: now, connectedAt: null, endedAt: now, unreachable: true }
    lastKnownStatus.set(missed.id, 'missed')
    await writeCall(missed)
    offerVoicemail(myActorId, otherActorId)
    refreshOpenScreens()
    return null
  }
  phoneRef?.noteContact?.(myActorId, otherActorId)
  const call = {
    id: foundry.utils.randomID(),
    callerActorId: myActorId,
    calleeActorId: otherActorId,
    callerUserId: game.user.id,
    // 0.9: dialed by hand: until it's a saved contact, the caller sees only this number.
    calleeNumber: digitsOf(number) || null,
    status: 'ringing',
    startedAt: Date.now(),
    connectedAt: null,
    endedAt: null
  }
  const written = await writeCall(call)
  if (!written) return null
  lastKnownStatus.set(call.id, 'ringing')
  scheduleRingTimeout(call.id)
  return call
}

function scheduleRingTimeout (callId) {
  setTimeout(async () => {
    const call = getAllCalls()[callId]
    if (call?.status === 'ringing') await writeCall({ ...call, status: 'missed', endedAt: Date.now() })
  }, RING_TIMEOUT_MS)
}

async function answerCall (callId) {
  const call = getAllCalls()[callId]
  if (!call || call.status !== 'ringing') return
  await writeCall({ ...call, status: 'active', connectedAt: Date.now() })
}

/** 0.9 (GM): pick up a number nobody has, as `actorId`. With `keep`, the number becomes theirs from now on. */
async function answerUnlisted (callId, actorId, { keep = false } = {}) {
  const call = getAllCalls()[callId]
  if (!call || call.status !== 'ringing' || call.calleeActorId || !actorId) return
  if (keep) await setNumber(actorId, call.calleeNumber)
  await setGmSpeakingAsActorId(actorId)
  await writeCall({ ...call, calleeActorId: actorId, status: 'active', connectedAt: Date.now() })
}

/** 0.9 (GM): the caller hears "not in service". */
async function rejectUnlisted (callId) {
  const call = getAllCalls()[callId]
  if (!call || call.status !== 'ringing') return
  await writeCall({ ...call, status: 'missed', notInService: true, endedAt: Date.now() })
}

/** Ends a call regardless of which side calls it or what state it's in — ringing calls become "declined" (callee hung up) or "cancelled" (caller hung up before it was answered); an active call becomes "ended". */
async function hangUp (callId) {
  const call = getAllCalls()[callId]
  if (!call) return
  let status
  if (call.status === 'active') status = 'ended'
  else if (isCallFromMe(call)) status = 'cancelled'
  else status = 'declined'
  await writeCall({ ...call, status, endedAt: Date.now() })
}

// -------------------------------------------------------- group lifecycle

/**
 * A group call, unlike a 1:1 one, has no single shared "status" — each
 * participant rings, joins, declines, or leaves independently while the
 * call as a whole keeps going for whoever's still on it. The call is only
 * "over" once every participant has reached a terminal status of their
 * own (declined/missed/left) — see isGroupCallOver().
 */
function getGroupInfo (groupId) {
  return game.modules.get('vtm-chronicle-phone-messages')?.api?.getGroup?.(groupId) ?? null
}

function findLiveGroupCall (groupId) {
  return Object.values(getAllGroupCalls()).find(c => c.groupId === groupId && !c.endedAt) ?? null
}

function findLiveGroupCallForActor (actorId) {
  return Object.values(getAllGroupCalls())
    .find(c => !c.endedAt && ['ringing', 'active'].includes(c.participants[actorId]?.status)) ?? null
}

function isGroupCallOver (call) {
  return Object.values(call.participants).every(p => ['declined', 'missed', 'left'].includes(p.status))
}

/** Every state-changing write to a group call's participants funnels through here, so "did this just become fully over" only has to be checked in one place. */
async function updateGroupCallParticipant (callId, actorId, patch) {
  const call = getAllGroupCalls()[callId]
  if (!call) return null
  // No existing entry (e.g. someone added to the group after the call
  // started) still gets to join — treated as if they'd been ringing.
  const participant = call.participants[actorId] ?? { status: 'ringing', joinedAt: null, leftAt: null }
  const updated = { ...call, participants: { ...call.participants, [actorId]: { ...participant, ...patch } } }
  if (!updated.endedAt && isGroupCallOver(updated)) updated.endedAt = Date.now()
  return writeGroupCall(updated)
}

function scheduleGroupRingTimeouts (call) {
  for (const actorId of Object.keys(call.participants)) {
    if (call.participants[actorId].status !== 'ringing') continue
    setTimeout(async () => {
      const current = getAllGroupCalls()[call.id]
      if (current?.participants[actorId]?.status !== 'ringing') return
      await updateGroupCallParticipant(call.id, actorId, { status: 'missed' })
    }, RING_TIMEOUT_MS)
  }
}

/** Starts a brand-new group call, ringing every current member of the group except the caller (who's auto-joined). */
async function startGroupCall (groupId, myActorId) {
  const group = getGroupInfo(groupId)
  if (!group) return null
  const participants = {}
  for (const actorId of group.memberActorIds) {
    participants[actorId] = actorId === myActorId
      ? { status: 'active', joinedAt: Date.now(), leftAt: null }
      : { status: 'ringing', joinedAt: null, leftAt: null }
  }
  const call = {
    id: foundry.utils.randomID(),
    groupId,
    callerActorId: myActorId,
    callerUserId: game.user.id,
    startedAt: Date.now(),
    endedAt: null,
    participants
  }
  const written = await writeGroupCall(call)
  if (!written) return null
  const statuses = {}
  for (const [actorId, p] of Object.entries(participants)) statuses[actorId] = p.status
  lastKnownGroupCallStatuses.set(call.id, statuses)
  lastKnownGroupCallEnded.set(call.id, false)
  scheduleGroupRingTimeouts(call)
  return call
}

/**
 * The entry point for the group's "Start Group Call" button: joins the
 * group's already-live call if there is one (answering it if you were
 * ringing, or hopping straight in if you're a late arrival), otherwise
 * starts a fresh one.
 */
async function joinOrCreateGroupCall (groupId, myActorId) {
  const existing = findLiveGroupCall(groupId)
  if (!existing) return startGroupCall(groupId, myActorId)
  if (existing.participants[myActorId]?.status === 'active') return existing
  await updateGroupCallParticipant(existing.id, myActorId, { status: 'active', joinedAt: Date.now() })
  return getAllGroupCalls()[existing.id] ?? existing
}

async function answerGroupCall (callId, actorId) {
  const call = getAllGroupCalls()[callId]
  if (!call || call.participants[actorId]?.status !== 'ringing') return
  await updateGroupCallParticipant(callId, actorId, { status: 'active', joinedAt: Date.now() })
}

async function declineGroupCall (callId, actorId) {
  await updateGroupCallParticipant(callId, actorId, { status: 'declined' })
}

async function leaveGroupCall (callId, actorId) {
  await updateGroupCallParticipant(callId, actorId, { status: 'left', leftAt: Date.now() })
}

// -------------------------------------------------------------------- audio

/**
 * Every synthesized tone routes through this single master gain node
 * instead of straight to ctx.destination, so all of them respect
 * Foundry's own "Interface Volume" slider (Configure Settings > Audio/
 * Video) — re-read on every call in case the player changes it mid-game.
 */
function ensureAudioCtx () {
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)()
  if (audioCtx.state === 'suspended') audioCtx.resume()
  if (!masterGainNode) {
    masterGainNode = audioCtx.createGain()
    masterGainNode.connect(audioCtx.destination)
  }
  masterGainNode.gain.value = phoneRef?.getInterfaceVolume?.() ?? 1
  return audioCtx
}

function masterDestination () {
  return masterGainNode
}

function playRingTone () {
  try {
    const ctx = ensureAudioCtx()
    const now = ctx.currentTime
    // A classic two-burst ring: two short tones back to back, then silence until the next cycle.
    for (const offset of [0, 0.5]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = 950
      const start = now + offset
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(0.16, start + 0.02)
      gain.gain.setValueAtTime(0.16, start + 0.38)
      gain.gain.linearRampToValueAtTime(0, start + 0.42)
      osc.connect(gain)
      gain.connect(masterDestination())
      osc.start(start)
      osc.stop(start + 0.45)
    }
  } catch (err) {
    console.warn(`${MODULE_ID} | Could not play ring tone`, err)
  }
}

function playVibrateBuzz () {
  try {
    const ctx = ensureAudioCtx()
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'square'
    osc.frequency.value = 55
    gain.gain.setValueAtTime(0.05, now)
    gain.gain.setValueAtTime(0.05, now + 0.9)
    gain.gain.linearRampToValueAtTime(0, now + 1.0)
    osc.connect(gain)
    gain.connect(masterDestination())
    osc.start(now)
    osc.stop(now + 1.0)
  } catch (err) {
    console.warn(`${MODULE_ID} | Could not play vibrate buzz`, err)
  }
}

function ringCycle () {
  playRingTone()
  playVibrateBuzz()
  ringLoopHandle = setTimeout(ringCycle, 2200)
}

/** Who this client should ring "as" — an NPC's own Actor on a GM's client (NPCs have no User of their own), or the real player's own account otherwise. Determines whose Customize ringtone upload (if any) plays. */
function resolveRingIdentity (call) {
  if (game.user.isGM) return game.actors.get(call.calleeActorId) ?? null
  return game.user
}

/**
 * Rings as `identity` — their own uploaded ringtone (Customize), looped for
 * as long as the call keeps ringing, or the built-in synthesized ring/
 * vibrate cycle if they haven't set one.
 */
function startRinging (callId, identity = null) {
  if (ringingForCallId === callId) return
  stopRinging()
  ringingForCallId = callId
  const customUrl = identity ? phoneRef?.getCustomization(identity)?.ringtone : null
  if (customUrl) {
    activeRingAudio = new Audio(customUrl)
    activeRingAudio.loop = true
    activeRingAudio.volume = phoneRef?.getInterfaceVolume?.() ?? 1
    activeRingAudio.play().catch(err => console.warn(`${MODULE_ID} | Could not play custom ringtone`, err))
  } else {
    ringCycle()
  }
}

function stopRinging () {
  if (ringLoopHandle) {
    clearTimeout(ringLoopHandle)
    ringLoopHandle = null
  }
  if (activeRingAudio) {
    activeRingAudio.pause()
    activeRingAudio.currentTime = 0
    activeRingAudio = null
  }
  ringingForCallId = null
}

/** The tone the caller hears while waiting — distinct cadence from the callee's ring (one long tone instead of a double-burst), matching a real ringback. */
function playRingbackTone () {
  try {
    const ctx = ensureAudioCtx()
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 425
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(0.12, now + 0.05)
    gain.gain.setValueAtTime(0.12, now + 1.75)
    gain.gain.linearRampToValueAtTime(0, now + 2.0)
    osc.connect(gain)
    gain.connect(masterDestination())
    osc.start(now)
    osc.stop(now + 2.0)
  } catch (err) {
    console.warn(`${MODULE_ID} | Could not play ringback tone`, err)
  }
}

function ringbackCycle () {
  playRingbackTone()
  ringbackLoopHandle = setTimeout(ringbackCycle, 4000)
}

function startRingback (callId) {
  if (ringbackForCallId === callId) return
  stopRingback()
  ringbackForCallId = callId
  ringbackCycle()
}

function stopRingback () {
  if (ringbackLoopHandle) {
    clearTimeout(ringbackLoopHandle)
    ringbackLoopHandle = null
  }
  ringbackForCallId = null
}

/** A short descending two-tone "call ended" beep, played once whenever a call I'm part of ends, on either side. */
function playHangupTone () {
  try {
    const ctx = ensureAudioCtx()
    const now = ctx.currentTime
    const notes = [480, 320]
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const start = now + i * 0.16
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(0.15, start + 0.02)
      gain.gain.setValueAtTime(0.15, start + 0.14)
      gain.gain.linearRampToValueAtTime(0, start + 0.18)
      osc.connect(gain)
      gain.connect(masterDestination())
      osc.start(start)
      osc.stop(start + 0.2)
    })
  } catch (err) {
    console.warn(`${MODULE_ID} | Could not play hang-up tone`, err)
  }
}

/** 0.9: the three rising "special information" tones before "the number you have dialed is not in service". */
function playNotInService () {
  try {
    const ctx = ensureAudioCtx()
    const now = ctx.currentTime
    const tones = [[913.8, 0.274], [1370.6, 0.274], [1776.7, 0.38]]
    let t = now
    for (const [freq, len] of tones) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0, t)
      gain.gain.linearRampToValueAtTime(0.12, t + 0.01)
      gain.gain.setValueAtTime(0.12, t + len - 0.02)
      gain.gain.linearRampToValueAtTime(0, t + len)
      osc.connect(gain)
      gain.connect(masterDestination())
      osc.start(t)
      osc.stop(t + len + 0.02)
      t += len
    }
  } catch (err) {
    console.warn(`${MODULE_ID} | Could not play the not-in-service tones`, err)
  }
}

/** 0.9: a tapped line. A faint double click, the kind you'd only half notice, with a breath of hiss after it. */
function playTapClick () {
  try {
    const ctx = ensureAudioCtx()
    const now = ctx.currentTime
    const burst = (start, length, level, freq) => {
      const frames = Math.max(1, Math.floor(ctx.sampleRate * length))
      const buffer = ctx.createBuffer(1, frames, ctx.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / frames, 3)
      const src = ctx.createBufferSource()
      src.buffer = buffer
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = freq
      filter.Q.value = 1.2
      const gain = ctx.createGain()
      gain.gain.value = level
      src.connect(filter)
      filter.connect(gain)
      gain.connect(masterDestination())
      src.start(start)
    }
    burst(now, 0.012, 0.22, 2200)
    burst(now + 0.09, 0.01, 0.14, 1800)
    burst(now + 0.12, 0.35, 0.012, 3000)
  } catch (err) {
    console.warn(`${MODULE_ID} | Could not play the line click`, err)
  }
}

/** callId -> timer for the next stray click while a tapped call is up. */
const tapClickTimers = new Map()

function startTapClicks (callId) {
  if (tapClickTimers.has(callId) || setting('tapClue', 'click') === 'none') return
  playTapClick()
  const next = () => {
    tapClickTimers.set(callId, setTimeout(() => {
      const call = getAllCalls()[callId]
      if (call?.status !== 'active') return stopTapClicks(callId)
      playTapClick()
      next()
    }, 25000 + Math.random() * 50000))
  }
  next()
}

function stopTapClicks (callId) {
  const handle = tapClickTimers.get(callId)
  if (handle) clearTimeout(handle)
  tapClickTimers.delete(callId)
}

// -------------------------------------------------------------------- text

function formatDuration (ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function formatRecentTime (timestamp) {
  const date = new Date(timestamp)
  const now = new Date()
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(/\s?[AP]M$/i, '')
  if (date.toDateString() === now.toDateString()) return time
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function describeRecentStatus (call, outgoing) {
  if (call.status === 'missed') return outgoing ? game.i18n.localize(`${MODULE_ID}.NoAnswer`) : game.i18n.localize(`${MODULE_ID}.Missed`)
  if (call.status === 'declined') return game.i18n.localize(`${MODULE_ID}.Declined`)
  if (call.status === 'cancelled') return outgoing ? game.i18n.localize(`${MODULE_ID}.Cancelled`) : game.i18n.localize(`${MODULE_ID}.Missed`)
  return formatDuration((call.endedAt ?? Date.now()) - (call.connectedAt ?? call.startedAt))
}

// ------------------------------------------------------------------ render

function trackScreen (contentEl, context) {
  openScreens.set(contentEl, context)
}

function cleanupScreen (contentEl) {
  openScreens.delete(contentEl)
  tabState.delete(contentEl)
  dialSelection.delete(contentEl)
  stopCallTimer(contentEl)
}

function refreshOpenScreens () {
  for (const [contentEl, context] of [...openScreens.entries()]) {
    if (!contentEl.isConnected) {
      cleanupScreen(contentEl)
      continue
    }
    renderCallsApp(contentEl, context)
  }
}

function stopCallTimer (contentEl) {
  const handle = callTimers.get(contentEl)
  if (handle) {
    clearTimeout(handle)
    callTimers.delete(contentEl)
  }
}

function startCallTimer (contentEl, connectedAt) {
  stopCallTimer(contentEl)
  const tick = () => {
    if (!contentEl.isConnected) {
      callTimers.delete(contentEl)
      return
    }
    const el = contentEl.querySelector('.vtm-calls-timer')
    if (el) el.textContent = formatDuration(Date.now() - connectedAt)
    callTimers.set(contentEl, setTimeout(tick, 500))
  }
  tick()
}

async function renderCallsApp (contentEl, context) {
  const myActorId = resolveMyActorId(context)
  const callActorId = context.params?.callActorId
  const groupCallGroupId = context.params?.groupCallGroupId
  const groupCallId = context.params?.groupCallId

  // Track a params-stripped context, not the raw one — otherwise a later
  // live-update refresh (which re-invokes this with whatever context was
  // tracked) would see the param again after the call had already ended
  // and silently place a duplicate call.
  const hasOneShotParams = !!(callActorId || groupCallGroupId || groupCallId || context.params?.tab)
  trackScreen(contentEl, hasOneShotParams ? { ...context, params: {} } : context)
  // Opening straight to a tab (a voicemail notification).
  if (context.params?.tab) tabState.set(contentEl, context.params.tab)

  // Placing a call from Contacts' Call button (params.callActorId).
  if (callActorId && myActorId && !findLiveCallForActor(myActorId)) {
    const call = await startCall(myActorId, callActorId)
    if (call) {
      await renderCallScreen(contentEl, context, call)
      return
    }
  }

  // Starting or joining a group call from a group's "Start Group Call" button.
  if (groupCallGroupId && myActorId) {
    const call = await joinOrCreateGroupCall(groupCallGroupId, myActorId)
    if (call) {
      await renderGroupCallScreen(contentEl, context, call)
      return
    }
  }

  // Resuming a specific group call — e.g. an NPC's phone brought forward
  // by notifyNpcActivity(), which only knows the call id, not the group.
  if (groupCallId) {
    const call = getAllGroupCalls()[groupCallId]
    if (call) {
      await renderGroupCallScreen(contentEl, context, call)
      return
    }
  }

  // 0.9: the Storyteller's own phone shows a number nobody has ringing, until someone picks it up.
  if (context.user.isGM && !context.actor) {
    const unlisted = Object.values(getAllCalls()).find(c => !c.calleeActorId && c.status === 'ringing')
    if (unlisted) {
      await renderUnlistedScreen(contentEl, context, unlisted)
      return
    }
  }

  const liveCall = myActorId ? findLiveCallForActor(myActorId) : null
  if (liveCall) {
    await renderCallScreen(contentEl, context, liveCall)
    return
  }

  const liveGroupCall = myActorId ? findLiveGroupCallForActor(myActorId) : null
  if (liveGroupCall) {
    await renderGroupCallScreen(contentEl, context, liveGroupCall)
    return
  }

  stopCallTimer(contentEl)
  await renderPhoneTabs(contentEl, context)
}

async function renderCallScreen (contentEl, context, call) {
  const myActorId = resolveMyActorId(context)
  const identity = resolveViewerIdentity(context)
  const isCallee = call.calleeActorId === myActorId
  const otherActorId = isCallee ? call.callerActorId : call.calleeActorId
  const otherDisplay = isCallee ? getCallerDisplay(otherActorId, identity) : dialedDisplay(call, identity)
  // 0.9: the number under the name, when it isn't already the name.
  const shownNumber = !otherActorId
    ? ''
    : isCallee && hidesCallerId(otherActorId) ? '' : formatNumber(numberOf(otherActorId))
  const otherNumber = shownNumber && shownNumber !== otherDisplay.name ? shownNumber : ''
  // Phone 0.28+: a known caller on the Mind's Theater stage shows the face
  // they're wearing right now (hurt, disguised...), unless you gave them
  // your own contact photo. Unknown callers stay unknown.
  const override = game.modules.get('vtm-chronicle-phone-contacts')?.api?.getContactOverride?.(otherActorId, identity)
  const knowsThem = otherActorId && (isCallee ? !!override : otherDisplay.img !== DEFAULT_IMG)
  if (knowsThem && !override?.img) {
    const live = phoneRef?.currentPortraitOf?.(otherActorId)
    if (live) otherDisplay.img = live
  }

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/call-screen.hbs`,
    {
      isRinging: call.status === 'ringing',
      isActive: call.status === 'active',
      isCallee,
      otherName: otherDisplay.name,
      otherImg: otherDisplay.img,
      otherNumber
    }
  )
  contentEl.innerHTML = html
  wireCallScreenListeners(contentEl, context, call)

  if (call.status === 'active') {
    stopRinging()
    stopRingback()
    startCallTimer(contentEl, call.connectedAt)
    // Phone 0.27+: the call timer lives in the island while you're elsewhere.
    phoneRef?.setActivity?.('call', {
      icon: 'fa-solid fa-phone',
      label: otherDisplay.name,
      startedAt: call.connectedAt,
      color: '#32d74b',
      appId: MODULE_ID
    })
  } else if (call.status === 'ringing' && isCallee) {
    stopCallTimer(contentEl)
    stopRingback()
    startRinging(call.id, identity)
  } else if (call.status === 'ringing' && !isCallee) {
    stopCallTimer(contentEl)
    stopRinging()
    startRingback(call.id)
  } else {
    stopCallTimer(contentEl)
    stopRinging()
    stopRingback()
  }
}

function wireCallScreenListeners (contentEl, context, call) {
  contentEl.querySelector('[data-action="answer-call"]')?.addEventListener('click', async () => {
    await answerCall(call.id)
    await renderCallsApp(contentEl, context)
  })

  contentEl.querySelector('[data-action="decline-call"]')?.addEventListener('click', async () => {
    stopRinging()
    await hangUp(call.id)
    context.goHome()
  })

  contentEl.querySelector('[data-action="end-call"]')?.addEventListener('click', async () => {
    stopRinging()
    await hangUp(call.id)
    context.goHome()
  })

  contentEl.querySelector('[data-action="go-to-contacts"]')?.addEventListener('click', () => {
    context.openApp('vtm-chronicle-phone-contacts', null)
  })

  // Decorative — no real audio to actually mute or route to a speaker.
  contentEl.querySelectorAll('[data-action="toggle-decorative"]').forEach(button => {
    button.addEventListener('click', () => button.classList.toggle('is-active'))
  })
}

/** 0.9 (GM): a number nobody has is ringing. Answer as anyone, keep the number for them, or say it isn't in service. */
async function renderUnlistedScreen (contentEl, context, call) {
  const speaking = getGmSpeakingAsActorId()
  const caller = game.actors.get(call.callerActorId)
  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/unlisted-screen.hbs`,
    {
      number: formatNumber(call.calleeNumber),
      callerName: caller?.name ?? '?',
      callerImg: phoneRef?.portraitOf?.(caller) || caller?.img || DEFAULT_IMG,
      callerNumber: formatNumber(numberOf(call.callerActorId)),
      options: buildGmActorOptions(speaking).filter(o => o.id !== call.callerActorId)
    }
  )
  contentEl.innerHTML = html
  stopCallTimer(contentEl)
  if (game.user.id === game.users.activeGM?.id) startRinging(call.id, null)

  contentEl.querySelector('[data-action="unlisted-answer"]')?.addEventListener('click', async () => {
    const actorId = contentEl.querySelector('[name="answerAs"]')?.value
    if (!actorId) {
      ui.notifications.warn(localizeOr('lines.PickSomeone', 'Pick who answers first.'))
      return
    }
    const keep = !!contentEl.querySelector('[name="keepNumber"]')?.checked
    stopRinging()
    await answerUnlisted(call.id, actorId, { keep })
    await renderCallsApp(contentEl, context)
  })
  contentEl.querySelector('[data-action="unlisted-reject"]')?.addEventListener('click', async () => {
    stopRinging()
    await rejectUnlisted(call.id)
    await renderCallsApp(contentEl, context)
  })
  contentEl.querySelector('[data-action="unlisted-ignore"]')?.addEventListener('click', async () => {
    stopRinging()
    await writeCall({ ...call, status: 'missed', endedAt: Date.now() })
    await renderCallsApp(contentEl, context)
  })
}

function describeGroupCallStatus (status) {
  switch (status) {
    case 'ringing': return 'Ringing…'
    case 'active': return 'In Call'
    case 'declined': return 'Declined'
    case 'missed': return 'No Answer'
    case 'left': return 'Left'
    default: return ''
  }
}

async function renderGroupCallScreen (contentEl, context, call) {
  const myActorId = resolveMyActorId(context)
  const identity = resolveViewerIdentity(context)
  const group = getGroupInfo(call.groupId)
  const myStatus = call.participants[myActorId]?.status ?? null

  const participants = Object.entries(call.participants)
    .map(([actorId, p]) => {
      const display = getContactDisplay(actorId, identity)
      return {
        actorId,
        name: display.name,
        img: display.img,
        isMe: actorId === myActorId,
        status: p.status,
        statusLabel: describeGroupCallStatus(p.status)
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/group-call-screen.hbs`,
    {
      groupName: group?.name || 'Group Call',
      groupIcon: group?.icon || '',
      isRinging: myStatus === 'ringing',
      isActive: myStatus === 'active',
      endedStatusLabel: describeGroupCallStatus(myStatus) || 'Call Ended',
      activeCount: participants.filter(p => p.status === 'active').length,
      totalCount: participants.length,
      participants
    }
  )
  contentEl.innerHTML = html
  wireGroupCallScreenListeners(contentEl, context, call)

  if (myStatus === 'active') {
    stopRinging()
    startCallTimer(contentEl, call.startedAt)
  } else if (myStatus === 'ringing') {
    stopCallTimer(contentEl)
    startRinging(call.id, identity)
  } else {
    stopCallTimer(contentEl)
    stopRinging()
  }
}

function wireGroupCallScreenListeners (contentEl, context, call) {
  const myActorId = resolveMyActorId(context)

  contentEl.querySelector('[data-action="answer-group-call"]')?.addEventListener('click', async () => {
    await answerGroupCall(call.id, myActorId)
    await renderCallsApp(contentEl, context)
  })

  contentEl.querySelector('[data-action="decline-group-call"]')?.addEventListener('click', async () => {
    stopRinging()
    await declineGroupCall(call.id, myActorId)
    context.goHome()
  })

  contentEl.querySelector('[data-action="leave-group-call"]')?.addEventListener('click', async () => {
    stopRinging()
    await leaveGroupCall(call.id, myActorId)
    context.goHome()
  })

  // Decorative — no real audio to actually mute or route to a speaker.
  contentEl.querySelectorAll('[data-action="toggle-decorative"]').forEach(button => {
    button.addEventListener('click', () => button.classList.toggle('is-active'))
  })
}

async function renderPhoneTabs (contentEl, context) {
  const tab = tabState.get(contentEl) ?? 'keypad'
  const myActorId = resolveMyActorId(context)
  const identity = resolveViewerIdentity(context)
  const isGM = context.user.isGM
  const showSpeakAsPicker = isGM && !context.actor
  const pinnedLabel = (isGM && context.actor) ? context.actor.name : null

  const data = {
    isKeypad: tab === 'keypad',
    isFavorites: tab === 'favorites',
    isRecents: tab === 'recents',
    showSpeakAsPicker,
    pinnedLabel,
    gmActorOptions: showSpeakAsPicker ? buildGmActorOptions(myActorId) : [],
    hasMyActor: !!myActorId,
    isVoicemail: tab === 'voicemail',
    unheardCount: myActorId ? unheardVoicemails(myActorId) : 0,
    // 0.9: the Storyteller's Lines tab (numbers, wiretaps, hidden caller ID), on their own phone only.
    showLinesTab: isGM && !context.actor,
    isLines: tab === 'lines' && isGM && !context.actor,
    myNumber: myActorId ? formatNumber(numberOf(myActorId)) : ''
  }

  // "No answer. Leave a voicemail?" for two minutes after an unanswered call.
  const offer = myActorId ? voicemailOffers.get(myActorId) : null
  if (offer && Date.now() - offer.at < 2 * 60 * 1000) {
    data.voicemailOffer = { name: getContactDisplay(offer.toActorId, identity).name }
  } else if (offer) {
    voicemailOffers.delete(myActorId)
  }

  const favoriteIds = new Set(identity.getFlag(MODULE_ID, 'favorites') ?? [])

  if (data.isLines) {
    Object.assign(data, buildLinesData(contentEl))
  } else if (tab === 'favorites') {
    data.favorites = [...favoriteIds]
      .map(actorId => {
        if (!game.actors.get(actorId)) return null
        const { name, img } = getContactDisplay(actorId, identity)
        return { actorId, name, img }
      })
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name))
  } else if (tab === 'recents') {
    data.recents = myActorId
      ? Object.values(getAllCalls())
        .filter(c => TERMINAL_STATUSES.includes(c.status) && (c.callerActorId === myActorId || c.calleeActorId === myActorId))
        .sort((a, b) => (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt))
        .slice(0, 30)
        .map(c => {
          const outgoing = c.callerActorId === myActorId
          const otherActorId = outgoing ? c.calleeActorId : c.callerActorId
          const { name, img } = outgoing ? dialedDisplay(c, identity) : getCallerDisplay(otherActorId, identity)
          // A hidden caller ID can't be called back.
          const blocked = !outgoing && otherActorId && hidesCallerId(otherActorId) &&
            !game.modules.get('vtm-chronicle-phone-contacts')?.api?.getContactOverride?.(otherActorId, identity)
          return {
            actorId: blocked ? '' : (otherActorId ?? ''),
            blocked,
            number: otherActorId || blocked ? '' : (c.calleeNumber ?? ''),
            name,
            img,
            outgoing,
            isMissed: c.status === 'missed' && !outgoing,
            statusLabel: c.notInService ? localizeOr('NotInServiceShort', 'Not in service') : describeRecentStatus(c, outgoing),
            timeLabel: formatRecentTime(c.endedAt ?? c.startedAt)
          }
        })
      : []
  } else if (tab === 'voicemail') {
    const compose = voicemailCompose.get(contentEl)
    if (compose && myActorId) {
      data.vmCompose = {
        options: (phoneRef?.allPhoneActors?.() ?? chronicleActors())
          .filter(a => a.testUserPermission(context.user, 'LIMITED') && a.id !== myActorId)
          .map(a => ({ id: a.id, name: getContactDisplay(a.id, identity).name, isSelected: a.id === compose.toActorId }))
          .sort((a, b) => a.name.localeCompare(b.name))
      }
    } else {
      const openId = voicemailOpen.get(contentEl)
      data.voicemails = myActorId
        ? voicemailsFor(myActorId).slice(0, 40).map(v => {
          const { name, img } = getCallerDisplay(v.fromActorId, identity)
          return {
            ...v,
            name,
            img,
            preview: v.text ? (v.text.length > 60 ? `${v.text.slice(0, 60)}…` : v.text) : localizeOr('AudioVoicemail', 'Audio message'),
            timeLabel: formatRecentTime(v.at),
            isOpen: v.id === openId
          }
        })
        : []
    }
  } else {
    const selectedActorId = dialSelection.get(contentEl) ?? null
    data.selectedActorId = selectedActorId
    data.selectedName = selectedActorId ? getContactDisplay(selectedActorId, identity).name : null
    data.availableActors = myActorId
      ? (phoneRef?.allPhoneActors?.() ?? chronicleActors())
        .filter(a => a.testUserPermission(context.user, 'LIMITED') && a.id !== myActorId)
        .map(a => ({ ...getContactDisplay(a.id, identity), id: a.id, isFavorite: favoriteIds.has(a.id) }))
        .sort((a, b) => a.name.localeCompare(b.name))
      : []
  }

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/phone-tabs.hbs`,
    data
  )
  contentEl.innerHTML = html
  wirePhoneTabsListeners(contentEl, context)
}

/** contentEl -> { query, showLog } for the Lines tab. */
const linesState = new Map()

/** 0.9 (GM): every character with a phone, their number, and what's been done to their line. */
function buildLinesData (contentEl) {
  const state = linesState.get(contentEl) ?? { query: '', showLog: false }
  const numbers = getNumbers()
  const lines = getLines()
  const roster = new Set(phoneRef?.getNpcRoster?.() ?? [])
  const pcIds = new Set(game.users.filter(u => !u.isGM && u.character).map(u => u.character.id))
  const rank = (id) => pcIds.has(id) ? 0 : roster.has(id) ? 1 : lines[id]?.tapped ? 1 : 2
  const actors = (phoneRef?.allPhoneActors?.() ?? chronicleActors())
    .filter(a => a && (numbers[a.id] || phoneRef?.isBurner?.(a.id)))
  const rows = actors.map(a => {
    const line = lines[a.id] ?? {}
    return {
      id: a.id,
      name: phoneRef?.isBurner?.(a.id) ? (a.label ? `${a.label} (burner)` : a.name) : a.name,
      img: phoneRef?.portraitOf?.(a) || a.img || DEFAULT_IMG,
      number: formatNumber(numberOf(a.id)),
      isBurner: !!phoneRef?.isBurner?.(a.id),
      tag: pcIds.has(a.id) ? 'PC' : roster.has(a.id) ? 'NPC phone' : '',
      tapped: !!line.tapped,
      by: line.by ?? '',
      hideId: !!line.hideId,
      rank: rank(a.id),
      search: `${a.name} ${digitsOf(numberOf(a.id))} ${line.by ?? ''}`.toLowerCase()
    }
  }).sort((x, y) => (y.tapped - x.tapped) || (x.rank - y.rank) || x.name.localeCompare(y.name))
  const log = Object.values(getTapLog()).sort((x, y) => y.at - x.at).slice(0, 60).map(e => ({
    ...e,
    timeLabel: formatRecentTime(e.at),
    isCall: e.kind === 'call',
    durationLabel: e.duration ? shortDuration(e.duration) : '',
    statusLabel: e.kind === 'voicemail' ? localizeOr('lines.Voicemail', 'voicemail')
      : e.status === 'ended' ? localizeOr('lines.Talked', 'talked') : localizeOr('lines.NoAnswer', 'no answer')
  }))
  return {
    lines: rows,
    linesQuery: state.query,
    showLog: state.showLog,
    tapLog: log,
    tappedCount: rows.filter(r => r.tapped).length,
    logCount: log.length,
    unlistedRing: setting('unlistedNumbers', 'gm') !== 'notInService'
  }
}

function wireLinesListeners (contentEl, context) {
  const root = contentEl.querySelector('.vtm-calls-lines')
  if (!root) return
  const state = linesState.get(contentEl) ?? { query: '', showLog: false }
  linesState.set(contentEl, state)
  const rerender = () => renderPhoneTabs(contentEl, context)

  const search = root.querySelector('[data-action="lines-search"]')
  const filter = () => {
    const q = (search?.value ?? '').trim().toLowerCase()
    state.query = search?.value ?? ''
    const qd = digitsOf(q)
    root.querySelectorAll('.vtm-calls-line').forEach(row => {
      const hay = row.dataset.search ?? ''
      row.classList.toggle('hidden', !!q && !hay.includes(q) && !(qd.length >= 3 && hay.includes(qd)))
    })
  }
  search?.addEventListener('input', filter)
  filter()

  root.querySelectorAll('[data-action="lines-view"]').forEach(b => b.addEventListener('click', () => {
    state.showLog = b.dataset.view === 'log'
    rerender()
  }))
  root.querySelectorAll('[data-action="line-number"]').forEach(input => {
    input.addEventListener('change', async () => {
      const err = await setNumber(input.dataset.actorId, input.value)
      if (err) {
        ui.notifications.warn(err)
        input.value = formatNumber(numberOf(input.dataset.actorId))
        return
      }
      rerender()
    })
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur() })
  })
  root.querySelectorAll('[data-action="line-tap"]').forEach(b => b.addEventListener('click', async () => {
    const on = !getLines()[b.dataset.actorId]?.tapped
    await updateLine(b.dataset.actorId, { tapped: on })
    rerender()
  }))
  root.querySelectorAll('[data-action="line-by"]').forEach(input => {
    input.addEventListener('change', () => updateLine(input.dataset.actorId, { by: input.value.trim() }))
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur() })
  })
  root.querySelectorAll('[data-action="line-hide"]').forEach(b => b.addEventListener('click', async () => {
    await updateLine(b.dataset.actorId, { hideId: !getLines()[b.dataset.actorId]?.hideId })
    rerender()
  }))
  root.querySelector('[data-action="lines-unlisted"]')?.addEventListener('change', async (e) => {
    await game.settings.set(MODULE_ID, 'unlistedNumbers', e.currentTarget.value)
  })
  root.querySelector('[data-action="tap-log-clear"]')?.addEventListener('click', async () => {
    const journal = findStoreJournal()
    if (!journal) return
    await journal.update({ [`flags.${MODULE_ID}.-=taplog`]: null })
    rerender()
  })
}

function wirePhoneTabsListeners (contentEl, context) {
  contentEl.querySelectorAll('[data-action="switch-tab"]').forEach(button => {
    button.addEventListener('click', async () => {
      tabState.set(contentEl, button.dataset.tab)
      await renderPhoneTabs(contentEl, context)
    })
  })

  contentEl.querySelector('[data-action="go-to-contacts"]')?.addEventListener('click', () => {
    context.openApp('vtm-chronicle-phone-contacts', null)
  })

  contentEl.querySelector('[data-action="gm-speaking-as"]')?.addEventListener('change', async (event) => {
    await setGmSpeakingAsActorId(event.currentTarget.value)
    await renderPhoneTabs(contentEl, context)
  })

  contentEl.querySelector('[data-action="toggle-contact-picker"]')?.addEventListener('click', () => {
    contentEl.querySelector('.vtm-calls-contact-picker')?.classList.toggle('hidden')
  })

  contentEl.querySelectorAll('[data-action="pick-contact"]').forEach(button => {
    button.addEventListener('click', () => {
      dialSelection.set(contentEl, button.dataset.actorId)
      dialDigits.delete(contentEl)
      renderPhoneTabs(contentEl, context)
    })
  })

  contentEl.querySelectorAll('[data-action="toggle-favorite"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      event.stopPropagation()
      const actorId = button.dataset.actorId
      const identity = resolveViewerIdentity(context)
      const favorites = identity.getFlag(MODULE_ID, 'favorites') ?? []
      const updated = favorites.includes(actorId) ? favorites.filter(id => id !== actorId) : [...favorites, actorId]
      await identity.setFlag(MODULE_ID, 'favorites', updated)
      await renderPhoneTabs(contentEl, context)
    })
  })

  const digitDisplay = contentEl.querySelector('.vtm-calls-keypad-display')

  contentEl.querySelector('[data-action="place-call"]')?.addEventListener('click', async () => {
    const actorId = dialSelection.get(contentEl)
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    const typed = digitsOf(digitDisplay?.textContent ?? '')
    if (!actorId) {
      // 0.9: a number nobody has. It rings the Storyteller (or isn't in service).
      if (typed.length < 7) return
      dialDigits.delete(contentEl)
      const call = await startCall(myActorId, null, { number: normalizeNumber(typed) ?? typed })
      if (call) await renderCallScreen(contentEl, context, call)
      else await renderPhoneTabs(contentEl, context)
      return
    }
    dialSelection.delete(contentEl)
    dialDigits.delete(contentEl)
    // Dialing a number by hand means you have it now.
    if (phoneRef?.isBurner?.(actorId)) await phoneRef.learnBurnerNumber?.(actorId, myActorId)
    const call = await startCall(myActorId, actorId, { number: typed.length >= 7 ? (normalizeNumber(typed) ?? typed) : '' })
    if (call) await renderCallScreen(contentEl, context, call)
  })

  contentEl.querySelectorAll('[data-action="call-back"]').forEach(row => {
    row.addEventListener('click', async () => {
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      if (!row.dataset.actorId && !row.dataset.number) return
      const call = row.dataset.actorId
        ? await startCall(myActorId, row.dataset.actorId)
        : await startCall(myActorId, null, { number: row.dataset.number })
      if (call) await renderCallScreen(contentEl, context, call)
    })
  })

  wireLinesListeners(contentEl, context)

  wireVoicemailListeners(contentEl, context)

  // 0.9: typing anyone's number dials them (Phone 0.29 did this for burners only). A saved contact shows
  // their name; anyone else shows just the number, the way it would on a real phone.
  const entry = contentEl.querySelector('.vtm-calls-dial-entry')
  const callBtn = contentEl.querySelector('[data-action="place-call"]')
  const esc = (v) => foundry.utils.escapeHTML?.(String(v)) ?? String(v)
  const showDigits = () => {
    const typed = dialDigits.get(contentEl) ?? ''
    if (digitDisplay) digitDisplay.textContent = formatNumber(typed) || typed
    return typed
  }
  const matchDialedNumber = () => {
    const typed = showDigits()
    const myActorId = resolveMyActorId(context)
    const d = digitsOf(typed)
    if (!d.length) return
    const hit = d.length >= 7 ? findActorIdByNumber(d) : null
    const identity = resolveViewerIdentity(context)
    if (hit && hit !== myActorId) {
      dialSelection.set(contentEl, hit)
      const known = !!game.modules.get('vtm-chronicle-phone-contacts')?.api?.getContactOverride?.(hit, identity) || phoneRef?.isBurner?.(hit)
      const label = known ? getContactDisplay(hit, identity).name : formatNumber(d)
      if (entry) entry.innerHTML = `<span class="vtm-calls-dial-name">${esc(label)}</span><i class="fa-solid fa-chevron-down"></i>`
      // Under the digits too, since a short phone scrolls the picker away while you type.
      if (digitDisplay && known) digitDisplay.dataset.match = label
      else if (digitDisplay) delete digitDisplay.dataset.match
    } else {
      if (digitDisplay) delete digitDisplay.dataset.match
      dialSelection.delete(contentEl)
      if (entry) entry.innerHTML = `<span class="vtm-calls-dial-placeholder">${esc(d.length >= 7 ? formatNumber(d) : localizeOr('ChooseContact', 'Choose a contact to call…'))}</span><i class="fa-solid fa-chevron-down"></i>`
    }
    callBtn?.classList.toggle('is-disabled', !dialSelection.get(contentEl) && d.length < 7)
  }
  contentEl.querySelectorAll('[data-digit]').forEach(button => {
    button.addEventListener('click', () => {
      const typed = (dialDigits.get(contentEl) ?? '') + button.dataset.digit
      if (digitsOf(typed).length > 11) return
      dialDigits.set(contentEl, typed)
      matchDialedNumber()
    })
  })
  contentEl.querySelector('[data-action="clear-digit"]')?.addEventListener('click', () => {
    dialDigits.set(contentEl, (dialDigits.get(contentEl) ?? '').slice(0, -1))
    if (!digitsOf(dialDigits.get(contentEl)).length) {
      dialDigits.delete(contentEl)
      showDigits()
      dialSelection.delete(contentEl)
      renderPhoneTabs(contentEl, context)
      return
    }
    matchDialedNumber()
  })
  // Typing on the computer's keyboard works too (digits, Backspace, Enter).
  if (digitDisplay) {
    const keypad = contentEl.querySelector('.vtm-calls-keypad-wrap')
    keypad?.setAttribute('tabindex', '-1')
    keypad?.addEventListener('keydown', (e) => {
      if (/^[0-9*#]$/.test(e.key)) { contentEl.querySelector(`[data-digit="${e.key}"]`)?.click(); e.preventDefault() }
      else if (e.key === 'Backspace') { contentEl.querySelector('[data-action="clear-digit"]')?.click(); e.preventDefault() }
      else if (e.key === 'Enter') { callBtn?.click(); e.preventDefault() }
    })
  }
  if (dialDigits.get(contentEl)) matchDialedNumber()
}

function wireVoicemailListeners (contentEl, context) {
  const myActorId = resolveMyActorId(context)
  const rerender = () => renderPhoneTabs(contentEl, context)

  contentEl.querySelector('[data-action="vm-offer-accept"]')?.addEventListener('click', () => {
    const offer = voicemailOffers.get(myActorId)
    voicemailOffers.delete(myActorId)
    voicemailCompose.set(contentEl, { toActorId: offer?.toActorId ?? null })
    tabState.set(contentEl, 'voicemail')
    rerender()
  })
  contentEl.querySelector('[data-action="vm-offer-dismiss"]')?.addEventListener('click', () => {
    voicemailOffers.delete(myActorId)
    rerender()
  })
  contentEl.querySelector('[data-action="vm-new"]')?.addEventListener('click', () => {
    voicemailCompose.set(contentEl, { toActorId: null })
    rerender()
  })
  contentEl.querySelector('[data-action="vm-cancel"]')?.addEventListener('click', () => {
    voicemailCompose.delete(contentEl)
    rerender()
  })

  const form = contentEl.querySelector('.vtm-calls-vm-compose')
  let audioPath = null
  form?.querySelector('[data-action="vm-attach-audio"]')?.addEventListener('click', () => {
    const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
    new FilePickerImpl({
      type: 'audio',
      callback: (path) => {
        audioPath = path
        const label = form.querySelector('.vtm-calls-vm-audio-name')
        if (label) label.textContent = path.split('/').pop()
      }
    }).render(true)
  })
  form?.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (!myActorId) return
    const toActorId = form.querySelector('[name="to"]')?.value
    const text = form.querySelector('[name="text"]')?.value ?? ''
    if (!toActorId || (!text.trim() && !audioPath)) return
    if (!iHaveService()) {
      ui.notifications.warn(localizeOr('warnings.NoServiceVoicemail', 'No service. Try again when you have signal.'))
      return
    }
    await leaveVoicemail(myActorId, toActorId, { text, audio: audioPath })
    voicemailCompose.delete(contentEl)
    ui.notifications.info(localizeOr('VoicemailSent', 'Voicemail left.'))
    rerender()
  })

  contentEl.querySelectorAll('[data-action="vm-toggle"]').forEach(row => {
    row.addEventListener('click', async () => {
      const id = row.dataset.vmId
      const isOpen = voicemailOpen.get(contentEl) === id
      if (isOpen) voicemailOpen.delete(contentEl)
      else voicemailOpen.set(contentEl, id)
      const vm = getAllVoicemails()[id]
      if (!isOpen && vm && !vm.heard) await writeVoicemail({ ...vm, heard: true })
      else rerender()
    })
  })
  contentEl.querySelectorAll('[data-action="vm-delete"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      event.stopPropagation()
      voicemailOpen.delete(contentEl)
      await deleteVoicemail(button.dataset.vmId)
    })
  })
}

// ----------------------------------------------------------- notifications

function notifyIncomingCall (call) {
  const held = myHeldActorIds().includes(call.calleeActorId) ? game.actors.get(call.calleeActorId) : null
  const { name } = getCallerDisplay(call.callerActorId, held ?? game.user)
  phoneRef?.pushNotification({
    title: game.i18n.format(`${MODULE_ID}.IncomingCallFrom`, { name }),
    icon: 'fa-solid fa-phone',
    // Phone 0.25+: tapping it later opens Calls (the call screen itself is already forced open).
    appId: MODULE_ID
  }, game.user)
}

/** 0.9: a call on a tapped line changed. Players on it hear the click; the lead GM logs it. */
function noticeTappedCall (call, prev, involvesMe) {
  const tapped = tappedAmong(getLines(), [call.callerActorId, call.calleeActorId])
  if (!tapped.length) {
    stopTapClicks(call.id)
    return
  }
  if (call.status === 'active' && involvesMe && !game.user.isGM) startTapClicks(call.id)
  if (call.status !== 'active') stopTapClicks(call.id)
  const lead = game.user.isGM && game.user.id === game.users.activeGM?.id
  if (!lead) return
  const lines = getLines()
  const by = [...new Set(tapped.map(id => lines[id]?.by).filter(Boolean))].join(', ')
  const from = nameForLog(call.callerActorId)
  const to = nameForLog(call.calleeActorId, call.calleeNumber)
  if (call.status === 'active' && prev === 'ringing') {
    ui.notifications.info(localizeOr('lines.LiveTap', 'Wiretap: {from} is on the phone with {to}.', { from, to }))
  }
  if (TERMINAL_STATUSES.includes(call.status)) {
    logTap({
      kind: 'call',
      status: call.status,
      fromActorId: call.callerActorId,
      toActorId: call.calleeActorId,
      number: call.calleeNumber ?? null,
      from,
      to,
      duration: call.connectedAt ? (call.endedAt ?? Date.now()) - call.connectedAt : 0,
      lines: tapped,
      by
    })
  }
}

function checkForCallUpdates () {
  const calls = getAllCalls()

  for (const call of Object.values(calls)) {
    const prev = lastKnownStatus.get(call.id)
    lastKnownStatus.set(call.id, call.status)
    if (prev === call.status) continue

    const forMe = isCallForMe(call)
    const fromMe = isCallFromMe(call)
    // 0.9: tapped lines. Only fresh changes count (prev known), so a reload doesn't log old calls again.
    if (prev !== undefined) noticeTappedCall(call, prev, forMe || fromMe)
    if (!forMe && !fromMe) continue

    if (prev === undefined) {
      // First time we've seen this call this session — only react if it's
      // a fresh incoming ring, not a call already mid-flight from before
      // we connected (e.g. a page reload).
      if (call.status === 'ringing' && forMe) {
        // For an NPC-bound call, only the single elected "active GM"
        // client (Foundry's own concept for exactly this) rings/opens
        // that NPC's phone — if a second GM/Assistant-GM account is ever
        // online too, it should stay silent rather than double up.
        const shouldReactAsGm = !game.user.isGM || game.user.id === game.users.activeGM?.id
        if (shouldReactAsGm) startRinging(call.id, resolveRingIdentity(call))
        if (game.user.isGM && !call.calleeActorId) {
          // 0.9: someone dialed a number nobody has. The Storyteller's own phone rings.
          if (shouldReactAsGm) {
            const caller = game.actors.get(call.callerActorId)?.name ?? '?'
            phoneRef?.pushNotification?.({
              title: localizeOr('UnlistedCall', 'Unlisted number: {number}', { number: formatNumber(call.calleeNumber) }),
              body: localizeOr('UnlistedCallFrom', '{name} is calling it', { name: caller }),
              icon: 'fa-solid fa-phone',
              appId: MODULE_ID
            }, game.user)
            phoneRef?.forceShowApp?.(MODULE_ID, { callId: call.id })
          }
        } else if (game.user.isGM) {
          // The GM voices NPCs — open/minimize that NPC's own phone with
          // an alert bubble instead of pushing a notification to the GM's
          // own account (which would show on the GM's own phone, not the
          // NPC's) and force-showing the GM's own main phone, which might
          // be "speaking as" someone else entirely.
          if (shouldReactAsGm) {
            phoneRef?.notifyNpcActivity(call.calleeActorId, { appId: MODULE_ID, params: { callId: call.id } })
          }
        } else {
          notifyIncomingCall(call)
          phoneRef?.buzz?.('call')
          if (myHeldActorIds().includes(call.calleeActorId) && phoneRef?.openHeldPhone) {
            // Ringing on the burner/NPC phone this player is holding.
            phoneRef.openHeldPhone(call.calleeActorId, { appId: MODULE_ID, params: { callId: call.id } })
          } else {
            phoneRef?.forceShowApp(MODULE_ID, { callId: call.id })
          }
        }
      }
      continue
    }

    if (call.status === 'active') {
      if (ringingForCallId === call.id) stopRinging()
      if (ringbackForCallId === call.id) stopRingback()
    }
    if (TERMINAL_STATUSES.includes(call.status)) {
      if (ringingForCallId === call.id) stopRinging()
      if (ringbackForCallId === call.id) stopRingback()
      playHangupTone()
      if (prev === 'active') phoneRef?.clearActivity?.('call')
      if (fromMe && call.notInService) {
        playNotInService()
        ui.notifications.info(localizeOr('NotInService', 'The number you have dialed is not in service.'))
      } else if (fromMe && call.calleeActorId && (call.status === 'missed' || call.status === 'declined')) {
        // Nobody picked up: offer the caller a voicemail.
        offerVoicemail(call.callerActorId, call.calleeActorId)
      }
    }
  }
  // Screens are refreshed once, after checkForGroupCallUpdates() also runs — see the updateJournalEntry hook.
}

/** Primes the "have we reacted to this status" tracker on load, without triggering a ring, so a call already in the store when we connect isn't mistaken for a fresh incoming one. */
function primeCallTracking () {
  for (const call of Object.values(getAllCalls())) {
    lastKnownStatus.set(call.id, call.status)
  }
}

function notifyIncomingGroupCall (call) {
  const group = getGroupInfo(call.groupId)
  phoneRef?.pushNotification({
    title: game.i18n.format(`${MODULE_ID}.IncomingGroupCallFrom`, { name: group?.name ?? 'a group' }),
    icon: 'fa-solid fa-phone',
    // Phone 0.25+: tapping it later opens Calls (the call screen itself is already forced open).
    appId: MODULE_ID
  }, game.user)
}

/** Whether actorId's ringing/joining in a group call is mine to react to — my own character, or (as GM) any NPC. Mirrors isCallForMe()'s branching exactly, just per-participant instead of per-call. */
function amInvolvedInGroupCallActor (actorId) {
  if (game.user.isGM) return !isPlayerCharacterActor(actorId)
  return game.user.character?.id === actorId
}

/** Whether this client should still be ringing for call.id — true as long as any actor I'm responsible for is still 'ringing' in it. */
function stillRingingForGroupCall (call) {
  return Object.entries(call.participants).some(([actorId, p]) => p.status === 'ringing' && amInvolvedInGroupCallActor(actorId))
}

function handleGroupCallParticipantChange (call, actorId, prevStatus, newStatus) {
  if (newStatus === 'ringing' && prevStatus !== 'ringing') {
    if (game.user.isGM) {
      // Gated to the active GM only — see the identical note in Messages' checkForNewMessages().
      if (game.user.id !== game.users.activeGM?.id) return
      startRinging(call.id, game.actors.get(actorId))
      phoneRef?.notifyNpcActivity(actorId, { appId: MODULE_ID, params: { groupCallId: call.id } })
    } else {
      startRinging(call.id, game.user)
      notifyIncomingGroupCall(call)
      phoneRef?.forceShowApp(MODULE_ID, { groupCallId: call.id })
    }
  }

  if (prevStatus === 'ringing' && newStatus !== 'ringing') {
    if (ringingForCallId === call.id && !stillRingingForGroupCall(call)) stopRinging()
  }
}

function checkForGroupCallUpdates () {
  const calls = getAllGroupCalls()

  for (const call of Object.values(calls)) {
    const prevStatuses = lastKnownGroupCallStatuses.get(call.id) ?? {}
    const newStatuses = {}
    for (const [actorId, p] of Object.entries(call.participants)) newStatuses[actorId] = p.status
    lastKnownGroupCallStatuses.set(call.id, newStatuses)

    for (const [actorId, status] of Object.entries(newStatuses)) {
      if (prevStatuses[actorId] === status) continue
      if (!amInvolvedInGroupCallActor(actorId)) continue
      handleGroupCallParticipantChange(call, actorId, prevStatuses[actorId], status)
    }

    const prevEnded = lastKnownGroupCallEnded.get(call.id) ?? false
    const nowEnded = !!call.endedAt
    lastKnownGroupCallEnded.set(call.id, nowEnded)
    if (!prevEnded && nowEnded) {
      const wasInvolved = Object.keys(call.participants).some(amInvolvedInGroupCallActor)
      if (wasInvolved) {
        if (ringingForCallId === call.id) stopRinging()
        playHangupTone()
      }
    }
  }

  refreshOpenScreens()
}

/** Primes the "have we reacted to this" tracker on load, without triggering a ring, so a group call already in the store when we connect isn't mistaken for a fresh incoming one. */
function primeGroupCallTracking () {
  for (const call of Object.values(getAllGroupCalls())) {
    const statuses = {}
    for (const [actorId, p] of Object.entries(call.participants)) statuses[actorId] = p.status
    lastKnownGroupCallStatuses.set(call.id, statuses)
    lastKnownGroupCallEnded.set(call.id, !!call.endedAt)
  }
}

/** New voicemail lands: the recipient's player (or holder) gets a notification; NPC voicemail pings the GM. */
function checkForVoicemails () {
  const myActorId = game.user.character?.id
  const held = myHeldActorIds()
  for (const vm of Object.values(getAllVoicemails())) {
    if (knownVoicemailIds.has(vm.id)) continue
    knownVoicemailIds.add(vm.id)
    const tappedVm = tappedAmong(getLines(), [vm.fromActorId, vm.toActorId])
    if (tappedVm.length) {
      logTap({
        kind: 'voicemail',
        fromActorId: vm.fromActorId,
        toActorId: vm.toActorId,
        from: nameForLog(vm.fromActorId),
        to: nameForLog(vm.toActorId),
        text: vm.text || (vm.audio ? localizeOr('AudioVoicemail', 'Audio message') : ''),
        lines: tappedVm,
        by: [...new Set(tappedVm.map(id => getLines()[id]?.by).filter(Boolean))].join(', ')
      })
    }
    if (vm.fromUserId === game.user.id) continue
    const forMe = vm.toActorId === myActorId || held.includes(vm.toActorId)
    if (forMe && !game.user.isGM) {
      const viewer = held.includes(vm.toActorId) ? game.actors.get(vm.toActorId) : game.user
      const { name } = getCallerDisplay(vm.fromActorId, viewer)
      const params = held.includes(vm.toActorId) ? { tab: 'voicemail', heldPhone: vm.toActorId } : { tab: 'voicemail' }
      phoneRef?.pushNotification({
        title: localizeOr('NewVoicemail', 'New voicemail'),
        body: localizeOr('VoicemailFrom', 'From {name}', { name }),
        icon: 'fa-solid fa-voicemail',
        appId: MODULE_ID,
        params
      }, game.user)
    }
    if (game.user.isGM && game.user.id === game.users.activeGM?.id &&
        !isPlayerCharacterActor(vm.toActorId) && !isHeldByPlayer(vm.toActorId) && vm.toActorId !== myActorId) {
      phoneRef?.notifyNpcActivity(vm.toActorId, { appId: MODULE_ID, params: { tab: 'voicemail' } })
    }
  }
}

function primeVoicemailTracking () {
  for (const id of Object.keys(getAllVoicemails())) knownVoicemailIds.add(id)
}

// ------------------------------------------------------------------ hooks

Hooks.on('updateJournalEntry', (journal) => {
  if (!journal.getFlag(MODULE_ID, STORE_MARKER)) return
  checkForCallUpdates()
  checkForGroupCallUpdates()
  checkForVoicemails()
  phoneRef?.refreshHomeScreens?.()
  phoneRef?.refreshStageStatus?.()
})

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'unlistedNumbers', {
    name: 'Numbers nobody has',
    hint: 'When a player dials a number that belongs to nobody: ring the Storyteller (who can answer as anyone, and keep the number for them), or say "not in service" straight away.',
    scope: 'world',
    config: true,
    type: String,
    choices: { gm: 'Ring the Storyteller', notInService: 'Not in service' },
    default: 'gm',
    onChange: () => refreshOpenScreens()
  })
  game.settings.register(MODULE_ID, 'tapClue', {
    name: 'Tapped lines click',
    hint: 'A player on a tapped line hears a faint click when the call connects, and now and then while it lasts. Turn it off to keep wiretaps silent.',
    scope: 'world',
    config: true,
    type: String,
    choices: { click: 'Faint click', none: 'Silent' },
    default: 'click'
  })
})

// 0.9: a new character gets a number.
Hooks.on('createActor', () => { setTimeout(() => ensureNumbers(), 500) })

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone

  if (!document.querySelector(`link[href*="modules/${MODULE_ID}/styles/calls-lines.css"]`)) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = `modules/${MODULE_ID}/styles/calls-lines.css`
    document.head.appendChild(link)
  }

  // Foundry reads a module's `styles` only at server start: put the sideways sheet on the page ourselves too.
  if (!document.querySelector('link[href*="modules/${MODULE_ID}/styles/calls-wide.css"]')) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = `modules/${MODULE_ID}/styles/calls-wide.css`
    document.head.appendChild(link)
  }

  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-phone',
    order: 15,
    color: '#34c759',
    badge: (user, pinnedActor) => {
      const actorId = pinnedActor?.id ?? user.character?.id
      if (!actorId) return 0
      if (findLiveCallForActor(actorId) || findLiveGroupCallForActor(actorId)) return 1
      return unheardVoicemails(actorId)
    },
    render: renderCallsApp,
    // Sideways (Phone 0.32+): styles/calls-wide.css lays the tabs, keypad and call screen out wide.
    // Nothing re-renders on a turn, so a call in progress and its timer are untouched.
    wide: true
  })

  primeCallTracking()
  primeGroupCallTracking()
  primeVoicemailTracking()

  // Phone 0.28+: what each character's phone is doing, for the badge over
  // them on the Mind's Theater stage.
  phone.registerActorStatus?.(MODULE_ID, (actorId) => {
    const call = findLiveCallForActor(actorId)
    if (call?.status === 'ringing' && call.calleeActorId === actorId) return { kind: 'ringing' }
    if (call?.status === 'active') return { kind: 'call', since: call.connectedAt }
    const group = findLiveGroupCallForActor(actorId)
    const me = group?.participants?.[actorId]
    if (me?.status === 'ringing') return { kind: 'ringing' }
    if (me?.status === 'active' || me?.status === 'joined') return { kind: 'call', since: me.joinedAt ?? group.startedAt }
    return null
  })

  if (game.user.isGM) ensureStoreJournal().then(() => ensureNumbers())

  game.modules.get(MODULE_ID).api = {
    /**
     * 0.7 (GM): ring a character's phone from another Actor (an NPC), as if dialled from the caller's phone. If nobody picks up and
     * `voicemail` is given, it is left as a voicemail. Night Desk's timed drops use this. Resolves to the call, or null.
     */
    ring: async (fromActorId, toActorId, { voicemail = '' } = {}) => {
      if (!game.user.isGM || !fromActorId || !toActorId) return null
      const call = await startCall(fromActorId, toActorId)
      const vm = String(voicemail ?? '').trim()
      if (vm) {
        if (!call) await leaveVoicemail(fromActorId, toActorId, { text: vm })
        else {
          setTimeout(async () => {
            const now = getAllCalls()[call.id]
            if (now?.status === 'missed') await leaveVoicemail(fromActorId, toActorId, { text: vm })
          }, RING_TIMEOUT_MS + 2000)
        }
      }
      return call
    },
    /** 0.7 (GM): a voicemail without ringing first. */
    voicemail: (fromActorId, toActorId, text) => (game.user.isGM ? leaveVoicemail(fromActorId, toActorId, { text }) : Promise.resolve(null)),
    /** 0.9: a character's number, formatted ("(702) 555-0142"), or '' when they have none yet. */
    numberOf: (actorId) => formatNumber(numberOf(actorId)),
    /** 0.9: who has this number (an Actor or burner id), or null. */
    findByNumber: (typed) => findActorIdByNumber(typed),
    /** 0.9 (GM): give a character a number. Resolves to null, or an error message. */
    setNumber: (actorId, number) => (game.user.isGM ? setNumber(actorId, number) : Promise.resolve('GM only')),
    /** 0.9 (GM): tap a line (`by` is who's listening, for your eyes only), or take the tap off. */
    tap: (actorId, by = '') => (game.user.isGM ? updateLine(actorId, { tapped: true, by: String(by ?? '') }) : Promise.resolve()),
    untap: (actorId) => (game.user.isGM ? updateLine(actorId, { tapped: false }) : Promise.resolve()),
    /** 0.10 (GM): hide or show a character's caller ID (the Lines tab's "No caller ID"). */
    setHideId: (actorId, hide = true) => (game.user.isGM ? updateLine(actorId, { hideId: !!hide }) : Promise.resolve()),
    /** 0.10: whether a character's calls show "No caller ID". */
    hidesId: (actorId) => !!getLines()[actorId]?.hideId,
    /** 0.10 (GM): take a character's number away (Calls hands them a fresh one on the next load). The Forge's Undo uses it. */
    clearNumber: async (actorId) => {
      if (!game.user.isGM || !actorId) return
      const journal = await ensureStoreJournal()
      if (journal && getNumbers()[actorId]) await journal.update({ [`flags.${MODULE_ID}.numbers.-=${actorId}`]: null })
    },
    isTapped: (actorId) => !!getLines()[actorId]?.tapped,
    /** 0.9 (GM): the wiretap log, newest first. */
    tapLog: () => Object.values(getTapLog()).sort((a, b) => b.at - a.at)
  }

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Calls' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
  if (!game.modules.get('vtm-chronicle-phone-contacts')?.active) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.ContactsMissing`))
  }
})
