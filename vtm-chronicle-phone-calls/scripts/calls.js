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

const MODULE_ID = 'vtm-chronicle-phone-calls'
const STORE_MARKER = 'isCallStore'
const DEFAULT_IMG = 'icons/svg/mystery-man.svg'
const RING_TIMEOUT_MS = 30 * 1000
const TERMINAL_STATUSES = ['ended', 'declined', 'cancelled', 'missed']

let phoneRef = null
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
/** contentEl -> the setTimeout handle ticking an active call's timer. */
const callTimers = new Map()
/** callId -> status we've already reacted to, so we notice exactly one transition per status change regardless of how the update hook's diff is shaped. */
const lastKnownStatus = new Map()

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
    flags: { [MODULE_ID]: { [STORE_MARKER]: true, calls: {} } }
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
  return game.actors.contents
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
    img: override?.img || actor?.img || DEFAULT_IMG
  }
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
  if (!override) return { name: game.i18n.localize(`${MODULE_ID}.UnknownCaller`), img: DEFAULT_IMG }
  const actor = game.actors.get(actorId)
  return {
    name: override.name || actor?.name || game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
    img: override.img || actor?.img || DEFAULT_IMG
  }
}

// -------------------------------------------------------------- lifecycle

/** Who a ringing call should reach: the player whose character it is, or — since NPCs have no user of their own — the GM. */
function isCallForMe (call) {
  if (game.user.isGM) return !isPlayerCharacterActor(call.calleeActorId)
  const myId = game.user.character?.id
  return !!myId && call.calleeActorId === myId
}

function isCallFromMe (call) {
  return call.callerUserId === game.user.id
}

function findLiveCallForActor (actorId) {
  return Object.values(getAllCalls())
    .find(c => (c.callerActorId === actorId || c.calleeActorId === actorId) && ['ringing', 'active'].includes(c.status)) ?? null
}

async function startCall (myActorId, otherActorId) {
  if (findLiveCallForActor(myActorId)) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.AlreadyInCall`))
    return null
  }
  const call = {
    id: foundry.utils.randomID(),
    callerActorId: myActorId,
    calleeActorId: otherActorId,
    callerUserId: game.user.id,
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

  // Track a params-stripped context, not the raw one — otherwise a later
  // live-update refresh (which re-invokes this with whatever context was
  // tracked) would see callActorId again after the call had already ended
  // and silently place a duplicate call.
  trackScreen(contentEl, callActorId ? { ...context, params: {} } : context)

  // Placing a call from Contacts' Call button (params.callActorId).
  if (callActorId && myActorId && !findLiveCallForActor(myActorId)) {
    const call = await startCall(myActorId, callActorId)
    if (call) {
      await renderCallScreen(contentEl, context, call)
      return
    }
  }

  const liveCall = myActorId ? findLiveCallForActor(myActorId) : null
  if (liveCall) {
    await renderCallScreen(contentEl, context, liveCall)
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
  const otherDisplay = isCallee ? getCallerDisplay(otherActorId, identity) : getContactDisplay(otherActorId, identity)

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/call-screen.hbs`,
    {
      isRinging: call.status === 'ringing',
      isActive: call.status === 'active',
      isCallee,
      otherName: otherDisplay.name,
      otherImg: otherDisplay.img
    }
  )
  contentEl.innerHTML = html
  wireCallScreenListeners(contentEl, context, call)

  if (call.status === 'active') {
    stopRinging()
    stopRingback()
    startCallTimer(contentEl, call.connectedAt)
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
    hasMyActor: !!myActorId
  }

  const favoriteIds = new Set(identity.getFlag(MODULE_ID, 'favorites') ?? [])

  if (tab === 'favorites') {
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
          const { name, img } = outgoing
            ? getContactDisplay(otherActorId, identity)
            : getCallerDisplay(otherActorId, identity)
          return {
            actorId: otherActorId,
            name,
            img,
            outgoing,
            isMissed: c.status === 'missed' && !outgoing,
            statusLabel: describeRecentStatus(c, outgoing),
            timeLabel: formatRecentTime(c.endedAt ?? c.startedAt)
          }
        })
      : []
  } else {
    const selectedActorId = dialSelection.get(contentEl) ?? null
    data.selectedActorId = selectedActorId
    data.selectedName = selectedActorId ? getContactDisplay(selectedActorId, identity).name : null
    data.availableActors = myActorId
      ? game.actors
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

  contentEl.querySelector('[data-action="place-call"]')?.addEventListener('click', async () => {
    const actorId = dialSelection.get(contentEl)
    if (!actorId) return
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    dialSelection.delete(contentEl)
    const call = await startCall(myActorId, actorId)
    if (call) await renderCallScreen(contentEl, context, call)
  })

  contentEl.querySelectorAll('[data-action="call-back"]').forEach(row => {
    row.addEventListener('click', async () => {
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      const call = await startCall(myActorId, row.dataset.actorId)
      if (call) await renderCallScreen(contentEl, context, call)
    })
  })

  const digitDisplay = contentEl.querySelector('.vtm-calls-keypad-display')
  contentEl.querySelectorAll('[data-digit]').forEach(button => {
    button.addEventListener('click', () => {
      if (digitDisplay) digitDisplay.textContent += button.dataset.digit
    })
  })
  contentEl.querySelector('[data-action="clear-digit"]')?.addEventListener('click', () => {
    if (digitDisplay) digitDisplay.textContent = digitDisplay.textContent.slice(0, -1)
  })
}

// ----------------------------------------------------------- notifications

function notifyIncomingCall (call) {
  const { name } = getCallerDisplay(call.callerActorId, game.user)
  phoneRef?.pushNotification({
    title: game.i18n.format(`${MODULE_ID}.IncomingCallFrom`, { name }),
    icon: 'fa-solid fa-phone'
  }, game.user)
}

function checkForCallUpdates () {
  const calls = getAllCalls()

  for (const call of Object.values(calls)) {
    const prev = lastKnownStatus.get(call.id)
    lastKnownStatus.set(call.id, call.status)
    if (prev === call.status) continue

    const forMe = isCallForMe(call)
    const fromMe = isCallFromMe(call)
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
        if (game.user.isGM) {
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
          phoneRef?.forceShowApp(MODULE_ID, { callId: call.id })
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
    }
  }

  refreshOpenScreens()
}

/** Primes the "have we reacted to this status" tracker on load, without triggering a ring, so a call already in the store when we connect isn't mistaken for a fresh incoming one. */
function primeCallTracking () {
  for (const call of Object.values(getAllCalls())) {
    lastKnownStatus.set(call.id, call.status)
  }
}

// ------------------------------------------------------------------ hooks

Hooks.on('updateJournalEntry', (journal) => {
  if (!journal.getFlag(MODULE_ID, STORE_MARKER)) return
  checkForCallUpdates()
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone

  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-phone',
    order: 15,
    color: '#34c759',
    badge: (user, pinnedActor) => {
      const actorId = pinnedActor?.id ?? user.character?.id
      if (!actorId) return 0
      return findLiveCallForActor(actorId) ? 1 : 0
    },
    render: renderCallsApp
  })

  primeCallTracking()

  if (game.user.isGM) ensureStoreJournal()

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
