// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

/**
 * VtM Chronicle Suite — Phone: Messages
 *
 * A live iMessage-style texting app. Conversations are keyed by a sorted
 * pair of Actor IDs (not User IDs) so PC-to-PC and PC-to-NPC messaging both
 * work uniformly, matching how Contacts links to Actors rather than Users.
 * All conversations live as flag data on a single shared JournalEntry
 * (created once by a GM, ownership opened to everyone) — the same pattern
 * Calendar uses for its shared events, chosen because Journal permissions,
 * unlike world Settings, can be opened so players can write directly
 * without a GM relay. Each write targets one conversation's flag path
 * directly (`flags.<module>.conversations.<id>`) rather than replacing the
 * whole conversations object, so two players messaging different people at
 * the same time don't clobber each other.
 *
 * Read state ("Delivered"/"Read") lives on the conversation itself
 * (`readUpTo: { [actorId]: timestamp }`) rather than per-user flags, since
 * the sender needs to see whether the *other* participant — who may be a
 * different Foundry user, or an NPC with no user at all — has read up to
 * their last message. That only works if it's shared data everyone can see.
 *
 * A GM's own phone can speak as any Actor (to voice NPCs); a GM "NPC Phone"
 * (see vtm-chronicle-phone's openNpcPhone) pins that permanently by setting
 * context.actor, which this module always prefers over the "speaking as"
 * picker — see resolveMyActorId().
 */

const MODULE_ID = 'vtm-chronicle-phone-messages'
const STORE_MARKER = 'isMessageStore'
const DEFAULT_IMG = 'icons/svg/mystery-man.svg'
const CLUSTER_GAP_MS = 5 * 60 * 1000 // messages within this gap of each other group together, no divider
const EMOJI = [
  '❤️', '🧡', '💛', '💚', '💙', '🖤', '🤍', '💔',
  '😂', '😍', '😘', '😊', '😉', '😭', '😱', '😡',
  '🤔', '😴', '😈', '👻', '💀', '🩸', '🦇', '🌙',
  '⭐', '🔥', '⚡', '🌹', '🕯️', '🐺', '🍷', '🥂',
  '⚔️', '🗡️', '🙏', '🙌', '🤝', '👍', '👎', '👀',
  '💯', '✅', '❌', '💋'
]
const URL_PATTERN = /(https?:\/\/[^\s<]+[^\s<.,:;!?'")\]])/gi
const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '👍', '🙏', '🔥', '💀']
// Matches the phone frame's own proportions, so a cropped group background fills the screen the same way it'll actually be seen.
const BACKGROUND_ASPECT = 300 / 640
const VIDEO_EXTENSIONS = new Set(CONST.VIDEO_FILE_EXTENSIONS ? Object.keys(CONST.VIDEO_FILE_EXTENSIONS) : ['mp4', 'webm', 'ogg', 'ogv', 'm4v', 'mov'])

/** Both the image and video attachment buttons share one FilePicker browse (type "imagevideo") — this is how the result is told apart afterward. */
function isVideoPath (path) {
  const ext = path.split('.').pop()?.toLowerCase().split('?')[0]
  return VIDEO_EXTENSIONS.has(ext)
}

/** What a conversation-list row, notification, or group preview shows for message.text when it isn't actually text. */
function previewTextForMessage (message) {
  if (message.kind === 'image') return game.i18n.localize(`${MODULE_ID}.PhotoPreview`)
  if (message.kind === 'video') return game.i18n.localize(`${MODULE_ID}.VideoPreview`)
  return message.text
}

let phoneRef = null
let audioCtx = null
let masterGainNode = null

/**
 * The chime routes through this master gain node instead of straight to
 * ctx.destination, so it respects Foundry's own "Interface Volume" slider
 * (Configure Settings > Audio/Video) — re-read every time in case the
 * player changes it mid-game.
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

/** contentEl -> { context, otherActorId } for every currently-rendered list/thread screen, so live updates can refresh them. */
const openScreens = new Map()
/** contentEl -> id of the message currently being edited in that thread, if any. */
const editingState = new Map()
/** conversationId -> message count we've already processed, so we notify exactly once per genuinely new message regardless of how a given update's diff happens to be shaped. Count (not last-message-id) so a batch of several new messages between two hook firings all still get notified, and an edit/delete (which doesn't grow the array) never misfires one. */
const lastKnownMessageCount = new Map()
/** Same idea as lastKnownMessageCount, for group chats. */
const lastKnownGroupMessageCount = new Map()

// -------------------------------------------------------------- typing

const TYPING_SOCKET_EVENT = `module.${MODULE_ID}`
// How long after the last keystroke we tell everyone else "stopped typing" — deliberately short so it feels live.
const TYPING_STOP_DELAY_MS = 4000
// Safety net only: auto-clears a remote "typing" indicator if a stop event never arrives (a closed tab, a crash) — should rarely actually fire, since the stop timer above almost always beats it there.
const TYPING_EXPIRE_MS = 8000
/** threadKey -> Map<actorId, expiry timeout>, who's currently shown as typing in each thread — ephemeral, socket-driven, never touches the journal (a keystroke-per-write would be both noisy and slow). */
const typingByThread = new Map()
/** threadKey -> { isTyping, stopTimeout } for OUR OWN outgoing typing broadcast, so a burst of keystrokes emits "started typing" once, not on every character. */
const localTypingState = new Map()

// ------------------------------------------------------------ Forge drafts

/**
 * 0.13: the Forge writes the NPC's next text, in their voice, from the
 * thread so far and the Chronicle Memory. It only fills the compose box:
 * the GM reads it, edits it and sends it. GM's own browser only.
 */
const FORGE_ID = 'vtm-chronicle-forge'

function forgeApi () {
  const mod = game.modules.get(FORGE_ID)
  return mod?.active && typeof mod.api?.ask === 'function' ? mod.api : null
}

function forgeReady () {
  if (!game.user.isGM) return false
  try { return !!forgeApi() && forgeApi().isConfigured?.() !== false } catch { return false }
}

function chronicleCity () {
  try { return String(game.settings.get(FORGE_ID, 'city') ?? '').trim() || 'Las Vegas' } catch { return 'Las Vegas' }
}

/** The prompt for the NPC's next text. Pure, so it can be tested. */
export function draftPrompt ({ npc, other, lines, city }) {
  const chat = lines.length ? lines.map(l => `${l.who}: ${l.text}`).join('\n') : '(nothing yet)'
  return `You are ${npc.name}, texting ${other.name} on your phone in ${city}.${npc.notes ? `
Who you are (Storyteller's notes): ${npc.notes}` : ''}
The thread so far (oldest first):
${chat}

Write ${npc.name}'s next text: in their own voice, the way they would actually type it, one to three short lines. Stay in the fiction; never mention dice, rules or the Storyteller.
Return {"text": "..."}`
}

async function draftNpcText (myActorId, otherActorId) {
  const api = forgeApi()
  const npcActor = game.actors.get(myActorId)
  if (!api || !npcActor) return ''
  const conv = getConversation(myActorId, otherActorId)
  const name = id => game.actors.get(id)?.name ?? '?'
  const lines = conv.messages.filter(m => m.kind !== 'system').slice(-16).map(m => ({
    who: name(m.senderActorId),
    text: m.kind === 'image' ? '[sent a photo]' : m.kind === 'video' ? '[sent a video]' : m.text
  }))
  const notes = String(npcActor.system?.notes ?? npcActor.system?.privatenotes ?? npcActor.system?.biography ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 800)
  const prompt = draftPrompt({ npc: { name: npcActor.name, notes }, other: { name: name(otherActorId) }, lines, city: chronicleCity() })
  const reply = await api.ask(prompt, {
    system: `You voice characters in a Vampire: The Masquerade 5th edition chronicle set in ${chronicleCity()}. You write text messages exactly as that person would send them. Answer in JSON only.`,
    json: true,
    temperature: 0.9,
    withMemory: true,
    timeout: 60000,
    area: 'messages'
  })
  return String(reply?.text ?? '').trim()
}

function wireForgeDraft (contentEl, myActorId, otherActorId) {
  const btn = contentEl.querySelector('[data-action="forge-draft"]')
  if (!btn) return
  btn.addEventListener('click', async (event) => {
    event.preventDefault()
    const input = contentEl.querySelector('.vtm-messages-compose-input')
    if (!input || btn.disabled) return
    btn.disabled = true
    btn.classList.add('is-busy')
    try {
      const text = await draftNpcText(myActorId, otherActorId)
      if (text) {
        input.value = text
        autoResizeTextarea(input)
        input.focus()
      } else {
        ui.notifications.warn('The Forge did not write anything. Try again, or write it yourself.')
      }
    } catch (err) {
      console.error(`${MODULE_ID} | Forge draft failed`, err)
      ui.notifications.error(`The Forge could not draft a reply: ${err?.message ?? err}`)
    }
    btn.disabled = false
    btn.classList.remove('is-busy')
  })
}

// ------------------------------------------------------------------ store

function findStoreJournal () {
  return game.journal.find(j => j.getFlag(MODULE_ID, STORE_MARKER))
}

async function ensureStoreJournal () {
  const existing = findStoreJournal()
  if (existing) return existing
  if (!game.user.isGM) return null

  const journal = await JournalEntry.create({
    name: 'Chronicle Messages',
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
    flags: { [MODULE_ID]: { [STORE_MARKER]: true, conversations: {} } }
  })
  console.log(`${MODULE_ID} | Created the shared messages journal`)
  return journal
}

/** GM-only: makes sure the folder players will upload images into already exists, since players generally can't create folders themselves even with upload permission. */
async function ensureUploadDirectory () {
  if (!game.user.isGM) return
  const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
  const targetDir = `messages/${game.world.id}`
  try {
    // "messages" itself needs creating too on a fresh world — createDirectory
    // only ever creates the exact folder named, never missing parents.
    await phoneRef.ensureDirectoryChain(FilePickerImpl, targetDir)
  } catch (err) {
    console.warn(`${MODULE_ID} | Could not create the messages upload directory — players may not be able to send images`, err)
  }
}

/** How `user` should see actorId displayed — their own Contacts nickname/picture if they've set one, else the Actor's own name/portrait. */
function getContactDisplay (actorId, user) {
  const actor = game.actors.get(actorId)
  const contactsApi = game.modules.get('vtm-chronicle-phone-contacts')?.api
  const override = contactsApi?.getContactOverride?.(actorId, user)
  // Priority: the viewer's own nickname for them, then what they've
  // declared for themselves on their own phone, then their raw Actor name.
  const selfNickname = contactsApi?.getSelfNickname?.(actorId)
  return {
    name: override?.name || selfNickname || actor?.name || game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
    img: override?.img || phoneRef?.portraitOf?.(actor) || actor?.img || DEFAULT_IMG
  }
}

function conversationId (actorIdA, actorIdB) {
  return [actorIdA, actorIdB].sort().join('::')
}

function getAllConversations () {
  return findStoreJournal()?.getFlag(MODULE_ID, 'conversations') ?? {}
}

function getConversation (myActorId, otherActorId) {
  const id = conversationId(myActorId, otherActorId)
  const conversations = getAllConversations()
  return conversations[id] ?? { id, participants: [myActorId, otherActorId].sort(), messages: [], readUpTo: {} }
}

// ------------------------------------------------------------ no signal

/**
 * Phone 0.27+: with no bars (or Airplane mode) a text doesn't go out — it
 * waits in this player's own outbox (a User flag, so it survives a reload)
 * and sends itself the moment the phone gets signal back. Only the sender
 * ever sees a waiting message. GMs never queue.
 */
function shouldQueue () {
  if (game.user.isGM || typeof phoneRef?.hasService !== 'function') return false
  return !phoneRef.hasService(game.user)
}

function getOutbox () {
  return game.user.getFlag(MODULE_ID, 'outbox') ?? []
}

async function queueOutgoing (entry) {
  const outbox = [...getOutbox(), { id: foundry.utils.randomID(), at: Date.now(), ...entry }]
  await game.user.setFlag(MODULE_ID, 'outbox', outbox)
  refreshOpenViews()
  return null
}

let flushingOutbox = false
async function flushOutbox () {
  if (flushingOutbox || shouldQueue()) return
  const outbox = getOutbox()
  if (!outbox.length) return
  flushingOutbox = true
  try {
    await game.user.setFlag(MODULE_ID, 'outbox', [])
    for (const entry of outbox) {
      if (entry.groupId) await sendGroupMessage(entry.groupId, entry.myActorId, entry.payload, { force: true })
      else await sendMessage(entry.myActorId, entry.otherActorId, entry.payload, { force: true })
    }
  } finally {
    flushingOutbox = false
  }
  refreshOpenViews()
}

/** Messages still waiting for signal in one thread, shaped like ordinary rows for the thread template. */
function pendingRowsFor ({ otherActorId = null, groupId = null, myActorId }) {
  const label = game.i18n.has?.(`${MODULE_ID}.WaitingForSignal`)
    ? game.i18n.localize(`${MODULE_ID}.WaitingForSignal`)
    : 'Not delivered. Waiting for signal…'
  const rows = getOutbox()
    .filter(e => e.myActorId === myActorId && (groupId ? e.groupId === groupId : (!e.groupId && e.otherActorId === otherActorId)))
    .map(e => {
      const m = e.payload ?? {}
      return {
        id: `pending-${e.id}`,
        senderActorId: myActorId,
        text: m.text ?? '',
        imageUrl: m.imageUrl ?? null,
        videoUrl: m.videoUrl ?? null,
        kind: m.kind ?? 'text',
        timestamp: e.at,
        isMine: true,
        pending: true,
        tight: true,
        showAvatar: false,
        isMedia: !!(m.imageUrl || m.videoUrl),
        formattedText: (m.kind === 'image' || m.kind === 'video') ? null : formatMessageText(m.text ?? ''),
        reactionPills: [],
        hasReactions: false,
        receiptLabel: null
      }
    })
  if (rows.length) rows[rows.length - 1].receiptLabel = label
  return rows
}

function appendPendingRows (messages, opts) {
  const pending = pendingRowsFor(opts)
  if (!pending.length) return messages
  for (const m of messages) if (m.isMine) m.receiptLabel = null
  return [...messages, ...pending]
}

/** 0.14: a place sent from Maps, made safe: { lat, lng, label, address } or null. */
function placeOf (p) {
  if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null
  return { lat: p.lat, lng: p.lng, label: String(p.label ?? '').slice(0, 80) || 'A place', address: String(p.address ?? '').slice(0, 120) }
}

async function sendMessage (myActorId, otherActorId, { text = '', imageUrl = null, videoUrl = null, kind = 'text', place = null } = {}, { force = false } = {}) {
  if (!force && shouldQueue()) return queueOutgoing({ myActorId, otherActorId, payload: { text, imageUrl, videoUrl, kind, place } })
  const journal = await ensureStoreJournal()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return null
  }

  phoneRef?.noteContact?.(myActorId, otherActorId)
  const id = conversationId(myActorId, otherActorId)
  const existing = journal.getFlag(MODULE_ID, `conversations.${id}`) ??
    { id, participants: [myActorId, otherActorId].sort(), messages: [], readUpTo: {} }

  const message = {
    id: foundry.utils.randomID(),
    senderActorId: myActorId,
    senderUserId: game.user.id,
    text: text.trim(),
    imageUrl: imageUrl || null,
    videoUrl: videoUrl || null,
    kind,
    place: placeOf(place),
    timestamp: Date.now(),
    editedAt: null,
    reactions: {}
  }

  const updated = {
    ...existing,
    messages: [...existing.messages, message],
    readUpTo: { ...(existing.readUpTo ?? {}), [myActorId]: message.timestamp }
  }
  await journal.update({ [`flags.${MODULE_ID}.conversations.${id}`]: updated })
  return message
}

async function editMessage (myActorId, otherActorId, messageId, newText) {
  const journal = await ensureStoreJournal()
  if (!journal) return
  const id = conversationId(myActorId, otherActorId)
  const existing = journal.getFlag(MODULE_ID, `conversations.${id}`)
  if (!existing) return
  const message = existing.messages.find(m => m.id === messageId)
  if (!message || message.senderActorId !== myActorId) return
  const text = newText.trim()
  if (!text) return
  const messages = existing.messages.map(m => m.id === messageId ? { ...m, text, editedAt: Date.now() } : m)
  await journal.update({ [`flags.${MODULE_ID}.conversations.${id}`]: { ...existing, messages } })
}

async function deleteMessage (myActorId, otherActorId, messageId) {
  const journal = await ensureStoreJournal()
  if (!journal) return
  const id = conversationId(myActorId, otherActorId)
  const existing = journal.getFlag(MODULE_ID, `conversations.${id}`)
  if (!existing) return
  const message = existing.messages.find(m => m.id === messageId)
  if (!message || message.senderActorId !== myActorId) return
  const messages = existing.messages.filter(m => m.id !== messageId)
  await journal.update({ [`flags.${MODULE_ID}.conversations.${id}`]: { ...existing, messages } })
}

/** Toggles myActorId's reaction with `emoji` on a message — adds it if not already there, removes it if it is. Anyone in the conversation can react to any message, not just their own. */
async function toggleReaction (myActorId, otherActorId, messageId, emoji) {
  const journal = await ensureStoreJournal()
  if (!journal) return
  const id = conversationId(myActorId, otherActorId)
  const existing = journal.getFlag(MODULE_ID, `conversations.${id}`)
  if (!existing) return
  const messages = existing.messages.map(m => {
    if (m.id !== messageId) return m
    const reactors = m.reactions?.[emoji] ?? []
    const reactions = { ...(m.reactions ?? {}) }
    if (reactors.includes(myActorId)) {
      const remaining = reactors.filter(a => a !== myActorId)
      if (remaining.length) reactions[emoji] = remaining
      else delete reactions[emoji]
    } else {
      reactions[emoji] = [...reactors, myActorId]
    }
    return { ...m, reactions }
  })
  await journal.update({ [`flags.${MODULE_ID}.conversations.${id}`]: { ...existing, messages } })
}

// ------------------------------------------------------------------ groups
//
// Group chats live on the same shared journal, under their own `groups`
// flag key, as a parallel structure to `conversations` rather than
// stretching the 1:1 shape to N participants — most of 1:1's code assumes
// exactly two people. A group is its own record: name/icon/background,
// memberActorIds, adminActorIds, a creatorActorId who can always manage
// membership, and a messages array using the *same* message shape 1:1
// conversations use (so bubbles/reactions/edit/delete all just work),
// plus a `kind: 'system'` message type for join/leave/rename/etc. activity
// — stored as structured data (who did what to whom), not baked-in text,
// so every viewer's own Contacts nicknames apply when it's rendered.

function getAllGroups () {
  return findStoreJournal()?.getFlag(MODULE_ID, 'groups') ?? {}
}

function getGroup (groupId) {
  return getAllGroups()[groupId] ?? null
}

async function writeGroup (group) {
  const journal = await ensureStoreJournal()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return null
  }
  await journal.update({ [`flags.${MODULE_ID}.groups.${group.id}`]: group })
  return group
}

function isGroupMember (group, actorId) {
  return !!group && group.memberActorIds.includes(actorId)
}

function canManageGroup (group, myActorId) {
  return !!group && (group.creatorActorId === myActorId || group.adminActorIds.includes(myActorId))
}

function systemMessage (systemType, actorId, { targetActorId = null, value = null } = {}) {
  return {
    id: foundry.utils.randomID(),
    kind: 'system',
    systemType,
    actorId,
    targetActorId,
    value,
    senderActorId: actorId,
    senderUserId: game.user.id,
    timestamp: Date.now()
  }
}

/** Renders a system message's activity text using `user`'s own Contacts nicknames for whoever's involved. */
function formatSystemMessage (msg, user) {
  const who = getContactDisplay(msg.actorId, user).name
  const target = msg.targetActorId ? getContactDisplay(msg.targetActorId, user).name : null
  switch (msg.systemType) {
    case 'created': return `${who} created the group.`
    case 'added': return `${who} added ${target}.`
    case 'removed': return `${who} removed ${target}.`
    case 'left': return `${who} left the group.`
    case 'renamed': return `${who} renamed the group to "${msg.value}".`
    case 'icon-changed': return `${who} changed the group icon.`
    case 'background-changed': return `${who} changed the group background.`
    case 'promoted': return `${who} made ${target} an admin.`
    case 'demoted': return `${who} removed ${target} as an admin.`
    default: return ''
  }
}

async function createGroup (myActorId, name, memberActorIds) {
  const id = foundry.utils.randomID()
  const memberSet = [...new Set([myActorId, ...memberActorIds])]
  const group = {
    id,
    name: (name || '').trim() || 'New Group',
    icon: null,
    background: null,
    memberActorIds: memberSet,
    adminActorIds: [],
    creatorActorId: myActorId,
    messages: [systemMessage('created', myActorId)],
    readUpTo: { [myActorId]: Date.now() },
    createdAt: Date.now()
  }
  const written = await writeGroup(group)
  return written
}

async function sendGroupMessage (groupId, myActorId, { text = '', imageUrl = null, videoUrl = null, kind = 'text' } = {}, { force = false } = {}) {
  if (!force && shouldQueue()) return queueOutgoing({ myActorId, groupId, payload: { text, imageUrl, videoUrl, kind } })
  const group = getGroup(groupId)
  if (!group || !isGroupMember(group, myActorId)) return null
  phoneRef?.noteContact?.(myActorId, group.memberActorIds)
  const message = {
    id: foundry.utils.randomID(),
    senderActorId: myActorId,
    senderUserId: game.user.id,
    text: text.trim(),
    imageUrl: imageUrl || null,
    videoUrl: videoUrl || null,
    kind,
    timestamp: Date.now(),
    editedAt: null,
    reactions: {}
  }
  await writeGroup({
    ...group,
    messages: [...group.messages, message],
    readUpTo: { ...(group.readUpTo ?? {}), [myActorId]: message.timestamp }
  })
  return message
}

async function editGroupMessage (groupId, myActorId, messageId, newText) {
  const group = getGroup(groupId)
  if (!group) return
  const message = group.messages.find(m => m.id === messageId)
  if (!message || message.senderActorId !== myActorId) return
  const text = newText.trim()
  if (!text) return
  const messages = group.messages.map(m => m.id === messageId ? { ...m, text, editedAt: Date.now() } : m)
  await writeGroup({ ...group, messages })
}

async function deleteGroupMessage (groupId, myActorId, messageId) {
  const group = getGroup(groupId)
  if (!group) return
  const message = group.messages.find(m => m.id === messageId)
  if (!message || message.senderActorId !== myActorId) return
  await writeGroup({ ...group, messages: group.messages.filter(m => m.id !== messageId) })
}

async function toggleGroupReaction (groupId, myActorId, messageId, emoji) {
  const group = getGroup(groupId)
  if (!group) return
  const messages = group.messages.map(m => {
    if (m.id !== messageId) return m
    const reactors = m.reactions?.[emoji] ?? []
    const reactions = { ...(m.reactions ?? {}) }
    if (reactors.includes(myActorId)) {
      const remaining = reactors.filter(a => a !== myActorId)
      if (remaining.length) reactions[emoji] = remaining
      else delete reactions[emoji]
    } else {
      reactions[emoji] = [...reactors, myActorId]
    }
    return { ...m, reactions }
  })
  await writeGroup({ ...group, messages })
}

async function addGroupMember (groupId, myActorId, newActorId) {
  const group = getGroup(groupId)
  if (!group || isGroupMember(group, newActorId)) return
  await writeGroup({
    ...group,
    memberActorIds: [...group.memberActorIds, newActorId],
    messages: [...group.messages, systemMessage('added', myActorId, { targetActorId: newActorId })]
  })
}

async function removeGroupMember (groupId, myActorId, targetActorId) {
  const group = getGroup(groupId)
  if (!group || !canManageGroup(group, myActorId)) return
  await writeGroup({
    ...group,
    memberActorIds: group.memberActorIds.filter(id => id !== targetActorId),
    adminActorIds: group.adminActorIds.filter(id => id !== targetActorId),
    messages: [...group.messages, systemMessage('removed', myActorId, { targetActorId })]
  })
}

async function leaveGroup (groupId, myActorId) {
  const group = getGroup(groupId)
  if (!group || !isGroupMember(group, myActorId)) return
  await writeGroup({
    ...group,
    memberActorIds: group.memberActorIds.filter(id => id !== myActorId),
    adminActorIds: group.adminActorIds.filter(id => id !== myActorId),
    messages: [...group.messages, systemMessage('left', myActorId)]
  })
}

async function setGroupAdmin (groupId, myActorId, targetActorId, isAdmin) {
  const group = getGroup(groupId)
  if (!group || group.creatorActorId !== myActorId) return
  const adminActorIds = isAdmin
    ? [...new Set([...group.adminActorIds, targetActorId])]
    : group.adminActorIds.filter(id => id !== targetActorId)
  await writeGroup({
    ...group,
    adminActorIds,
    messages: [...group.messages, systemMessage(isAdmin ? 'promoted' : 'demoted', myActorId, { targetActorId })]
  })
}

async function renameGroup (groupId, myActorId, name) {
  const group = getGroup(groupId)
  const trimmed = (name || '').trim()
  if (!group || !trimmed || trimmed === group.name) return
  await writeGroup({
    ...group,
    name: trimmed,
    messages: [...group.messages, systemMessage('renamed', myActorId, { value: trimmed })]
  })
}

async function setGroupIcon (groupId, myActorId, icon) {
  const group = getGroup(groupId)
  if (!group) return
  await writeGroup({
    ...group,
    icon,
    messages: [...group.messages, systemMessage('icon-changed', myActorId)]
  })
}

async function setGroupBackground (groupId, myActorId, background) {
  const group = getGroup(groupId)
  if (!group) return
  await writeGroup({
    ...group,
    background,
    messages: [...group.messages, systemMessage('background-changed', myActorId)]
  })
}

function getGroupUnreadCount (group, myActorId) {
  const lastRead = group.readUpTo?.[myActorId] ?? 0
  return group.messages.filter(m => m.timestamp > lastRead && m.senderActorId !== myActorId).length
}

async function markGroupRead (groupId, myActorId) {
  const group = getGroup(groupId)
  if (!group?.messages?.length) return
  const lastTimestamp = group.messages[group.messages.length - 1].timestamp
  if ((group.readUpTo?.[myActorId] ?? 0) >= lastTimestamp) return
  await writeGroup({ ...group, readUpTo: { ...(group.readUpTo ?? {}), [myActorId]: lastTimestamp } })
}

// -------------------------------------------------------------- read state

function getUnreadCountForConv (conv, myActorId) {
  const lastRead = conv.readUpTo?.[myActorId] ?? 0
  return conv.messages.filter(m => m.timestamp > lastRead && m.senderActorId !== myActorId).length
}

function getUnreadCount (myActorId, otherActorId) {
  return getUnreadCountForConv(getConversation(myActorId, otherActorId), myActorId)
}

function getTotalUnread (myActorId) {
  if (!myActorId) return 0
  const direct = Object.values(getAllConversations())
    .filter(c => c.participants.includes(myActorId))
    .reduce((sum, conv) => sum + getUnreadCountForConv(conv, myActorId), 0)
  const groups = Object.values(getAllGroups())
    .filter(g => isGroupMember(g, myActorId))
    .reduce((sum, g) => sum + getGroupUnreadCount(g, myActorId), 0)
  return direct + groups
}

/** Shared, not per-user, so the other participant can see it too (for "Read" receipts). Skips the write entirely if nothing would change, to avoid a document update — and the live-refresh it triggers for everyone — every time a thread is merely opened. */
async function markConversationRead (myActorId, otherActorId) {
  const journal = await ensureStoreJournal()
  if (!journal) return
  const id = conversationId(myActorId, otherActorId)
  const existing = journal.getFlag(MODULE_ID, `conversations.${id}`)
  if (!existing?.messages?.length) return
  const lastTimestamp = existing.messages[existing.messages.length - 1].timestamp
  if ((existing.readUpTo?.[myActorId] ?? 0) >= lastTimestamp) return
  const readUpTo = { ...(existing.readUpTo ?? {}), [myActorId]: lastTimestamp }
  await journal.update({ [`flags.${MODULE_ID}.conversations.${id}`]: { ...existing, readUpTo } })
}

// --------------------------------------------------------- GM "speak as"

function getGmSpeakingAsActorId () {
  return game.user.getFlag(MODULE_ID, 'gmSpeakingAs') ?? null
}

async function setGmSpeakingAsActorId (actorId) {
  await game.user.setFlag(MODULE_ID, 'gmSpeakingAs', actorId || null)
}

/**
 * The Actor identity the current viewer sends/reads messages as.
 * context.actor is already resolved by the phone shell to "the right"
 * identity for this view: a player's (or a GM's "View Player Phone" frame,
 * where context.user is the player) own assigned character, or — for a
 * GM's "NPC Phone" — the NPC it's pinned to. Only the GM's own default
 * phone has no such actor, which is when the "speaking as" picker applies.
 */
function resolveMyActorId (context) {
  if (context.actor) return context.actor.id
  if (context.user.isGM) return getGmSpeakingAsActorId()
  return null
}

/**
 * Whose Contacts nicknames a screen should read when showing names/photos
 * to the current viewer — normally the viewing player's own User account,
 * but inside a GM's NPC Phone, context.user is still the GM's own account
 * (NPCs have no User of their own), so every NPC phone would otherwise
 * show the GM's personal Contacts nicknames instead of that NPC's own.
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

// -------------------------------------------------------------------- audio

/**
 * Plays whoever's phone this is (identity)'s own custom text-tone upload
 * if they've set one in Customize, else the built-in synthesized chime.
 * identity is a User for a real player's own phone, or an NPC's own Actor
 * for a GM's NPC Phone — pass whoever's actually receiving the text, not
 * always the logged-in Foundry user, so each phone can sound different.
 */
function playNotificationChime (identity = null) {
  const customUrl = identity ? phoneRef?.getCustomization(identity)?.textTone : null
  if (customUrl) {
    const audio = new Audio(customUrl)
    audio.volume = phoneRef?.getInterfaceVolume?.() ?? 1
    audio.play().catch(err => console.warn(`${MODULE_ID} | Could not play custom text tone`, err))
    return
  }
  try {
    const ctx = ensureAudioCtx()
    const now = ctx.currentTime
    const notes = [1318.51, 1567.98] // a light two-tone "ding", E6 then G6
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const start = now + i * 0.09
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(0.18, start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28)
      osc.connect(gain)
      gain.connect(masterDestination())
      osc.start(start)
      osc.stop(start + 0.3)
    })
  } catch (err) {
    console.warn(`${MODULE_ID} | Could not play notification chime`, err)
  }
}

// -------------------------------------------------------------------- image

async function uploadImage (file) {
  const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
  const targetDir = `messages/${game.world.id}`
  const safeName = (file.name || 'image.png').replace(/[^a-zA-Z0-9_.-]/g, '_')
  const filename = `${foundry.utils.randomID()}-${safeName}`
  const renamed = new File([file], filename, { type: file.type })

  try {
    let response = await FilePickerImpl.upload('data', targetDir, renamed, {}, { notify: false })
    if (!response?.path) {
      // Most likely cause: the upload folder (or its parent — Foundry's
      // createDirectory never creates missing parents on its own) doesn't
      // exist yet because no GM client has created it since this version
      // of the module shipped. Try to create the whole chain ourselves
      // and retry once before giving up — this will itself fail silently
      // for most players (they typically can't create folders even with
      // upload permission), which is fine, since the first attempt
      // already ran.
      console.warn(`${MODULE_ID} | First upload attempt returned no path, retrying after creating the folder`, response)
      try {
        await phoneRef?.ensureDirectoryChain(FilePickerImpl, targetDir)
      } catch (mkErr) { /* expected for most players — ignore */ }
      response = await FilePickerImpl.upload('data', targetDir, renamed, {}, { notify: false })
    }
    if (!response?.path) {
      console.error(`${MODULE_ID} | Image upload failed — server response:`, response)
      throw new Error(response?.message || response?.error || 'No path returned')
    }
    return response.path
  } catch (err) {
    console.error(`${MODULE_ID} | Image upload failed`, err)
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.UploadFailed`))
    return null
  }
}

// -------------------------------------------------------------------- text

function escapeHtml (text) {
  const div = document.createElement('div')
  div.textContent = text
  return div.innerHTML
}

/** Escapes HTML, then turns bare URLs into real, clickable, new-tab links — Foundry's desktop app hands external link clicks off to the system browser. */
function formatMessageText (text) {
  const escaped = escapeHtml(text)
  return escaped.replace(URL_PATTERN, (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`)
}

function formatBubbleTime (timestamp) {
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(/\s?[AP]M$/i, '')
}

function formatDividerTimestamp (timestamp) {
  const date = new Date(timestamp)
  const now = new Date()
  const time = formatBubbleTime(timestamp)
  if (date.toDateString() === now.toDateString()) return `Today ${time}`
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`
  return `${date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} ${time}`
}

function autoResizeTextarea (textarea) {
  if (!textarea) return
  textarea.style.height = 'auto'
  textarea.style.height = `${Math.min(textarea.scrollHeight, 100)}px`
}

function conversationThreadKey (actorIdA, actorIdB) {
  return `conv:${conversationId(actorIdA, actorIdB)}`
}

function groupThreadKey (groupId) {
  return `group:${groupId}`
}

function emitTyping (threadKey, actorId, typing) {
  console.debug(`${MODULE_ID} | typing: emitting`, { threadKey, actorId, typing })
  game.socket.emit(TYPING_SOCKET_EVENT, { kind: 'typing', threadKey, actorId, typing })
}

/** Wires a compose textarea to broadcast "typing"/"stopped typing" to everyone else in this thread — throttled to one event per burst of keystrokes, not one per character. */
function wireTypingEmitter (textInput, threadKey, myActorId) {
  if (!textInput || !myActorId) return
  textInput.addEventListener('input', () => {
    const state = localTypingState.get(threadKey) ?? { isTyping: false, stopTimeout: null }
    clearTimeout(state.stopTimeout)
    if (textInput.value.trim()) {
      if (!state.isTyping) emitTyping(threadKey, myActorId, true)
      state.isTyping = true
      state.stopTimeout = setTimeout(() => {
        emitTyping(threadKey, myActorId, false)
        localTypingState.set(threadKey, { isTyping: false, stopTimeout: null })
      }, TYPING_STOP_DELAY_MS)
    } else if (state.isTyping) {
      emitTyping(threadKey, myActorId, false)
      state.isTyping = false
      state.stopTimeout = null
    }
    localTypingState.set(threadKey, state)
  })

  // Clicking away from the compose box (not sending) shouldn't leave the
  // other side thinking you're still typing for the next few seconds.
  textInput.addEventListener('blur', () => stopTypingNow(threadKey, myActorId))
}

/** Immediately announces "stopped typing" — called right after actually sending, so the indicator on the other end clears the moment the message lands instead of lingering for TYPING_STOP_DELAY_MS. */
function stopTypingNow (threadKey, myActorId) {
  const state = localTypingState.get(threadKey)
  if (!state) return
  clearTimeout(state.stopTimeout)
  if (state.isTyping && myActorId) emitTyping(threadKey, myActorId, false)
  localTypingState.set(threadKey, { isTyping: false, stopTimeout: null })
}

function renderTypingIndicatorEl (contentEl, actorIds, identity) {
  const el = contentEl.querySelector('.vtm-messages-typing-indicator')
  if (!el) return
  if (actorIds.length === 0) {
    el.classList.add('hidden')
    el.textContent = ''
    return
  }
  const names = actorIds.map(id => getContactDisplay(id, identity).name)
  let text
  if (names.length === 1) text = `${names[0]} is typing…`
  else if (names.length === 2) text = `${names[0]} and ${names[1]} are typing…`
  else text = 'Several people are typing…'
  el.textContent = text
  el.classList.remove('hidden')
}

/** Re-renders just the typing-indicator element (never the whole thread) in every currently open screen showing this thread — a full re-render would blow away scroll position and whatever the viewer's mid-typing themselves. */
function refreshTypingIndicator (threadKey) {
  phoneRef?.refreshStageStatus?.()
  const typingActorIds = [...(typingByThread.get(threadKey)?.keys() ?? [])]
  for (const [contentEl, screen] of openScreens.entries()) {
    if (!contentEl.isConnected) continue
    const myActorId = resolveMyActorId(screen.context)
    if (!myActorId) continue
    const key = screen.groupId
      ? (screen.groupInfo ? null : groupThreadKey(screen.groupId))
      : (screen.otherActorId ? conversationThreadKey(myActorId, screen.otherActorId) : null)
    console.debug(`${MODULE_ID} | typing: checking open screen`, { screenKey: key, wantedThreadKey: threadKey, match: key === threadKey })
    if (key !== threadKey) continue
    const identity = resolveViewerIdentity(screen.context)
    const others = typingActorIds.filter(id => id !== myActorId)
    renderTypingIndicatorEl(contentEl, others, identity)
  }
}

function handleTypingEvent ({ threadKey, actorId, typing } = {}) {
  console.debug(`${MODULE_ID} | typing: received`, { threadKey, actorId, typing, matchingOpenScreens: openScreens.size })
  if (!threadKey || !actorId) return
  let entry = typingByThread.get(threadKey)
  if (!entry) {
    entry = new Map()
    typingByThread.set(threadKey, entry)
  }
  if (entry.has(actorId)) clearTimeout(entry.get(actorId))
  if (typing) {
    entry.set(actorId, setTimeout(() => {
      entry.delete(actorId)
      refreshTypingIndicator(threadKey)
    }, TYPING_EXPIRE_MS))
  } else {
    entry.delete(actorId)
  }
  refreshTypingIndicator(threadKey)
}

// ------------------------------------------------------------------ render

function trackScreen (contentEl, context, otherActorId) {
  openScreens.set(contentEl, { context, otherActorId })
}

function trackGroupScreen (contentEl, context, groupId, { info = false } = {}) {
  openScreens.set(contentEl, { context, groupId, groupInfo: info })
}

function refreshOpenViews () {
  for (const [contentEl, screen] of [...openScreens.entries()]) {
    if (!contentEl.isConnected) {
      openScreens.delete(contentEl)
      editingState.delete(contentEl)
      continue
    }
    const { context, otherActorId, groupId, groupInfo } = screen
    if (groupId && groupInfo) renderGroupInfo(contentEl, context, groupId)
    else if (groupId) renderGroupThread(contentEl, context, groupId)
    else if (otherActorId) renderThread(contentEl, context, otherActorId)
    else renderList(contentEl, context)
  }
}

function scrollThreadToBottom (contentEl) {
  const list = contentEl.querySelector('.vtm-messages-thread-list')
  if (list) list.scrollTop = list.scrollHeight
}

/**
 * An image or video message's element has no intrinsic size until it
 * actually finishes loading, so scrolling to the bottom right after
 * render (before a just-sent photo/clip has loaded) lands short of the
 * real bottom — the list grows taller a moment later and what was "the
 * bottom" now reads like partway up the thread. Re-scrolls once any
 * still-loading image/video in the list finishes, but only if we were
 * actually trying to stay pinned to the bottom in the first place.
 */
function keepScrolledToBottomAsImagesLoad (contentEl, wasNearBottom) {
  if (!wasNearBottom) return
  const list = contentEl.querySelector('.vtm-messages-thread-list')
  if (!list) return
  list.querySelectorAll('img').forEach(img => {
    if (img.complete) return
    img.addEventListener('load', () => scrollThreadToBottom(contentEl), { once: true })
  })
  list.querySelectorAll('video').forEach(video => {
    if (video.readyState >= 1) return // HAVE_METADATA or further — dimensions already known
    video.addEventListener('loadedmetadata', () => scrollThreadToBottom(contentEl), { once: true })
  })
}

// ------------------------------------------------------------------ sideways (Phone 0.32+)

/** Per phone view: how far the conversation list was scrolled, so picking a chat doesn't jump it back. */
const splitListScroll = new WeakMap()

/**
 * Sideways the app is two panes: the conversation list on the left and the open chat (or group,
 * or group info) on the right. Each pane is rendered by the same functions as upright, into its
 * own element, and refreshes on its own.
 */
async function renderSplit (contentEl, context) {
  const params = context.params ?? {}
  contentEl.innerHTML = `<div class="vtm-msg-split">
    <div class="vtm-msg-pane vtm-msg-pane--list"></div>
    <div class="vtm-msg-pane vtm-msg-pane--main"></div>
  </div>`
  contentEl.classList.add('vtm-msg-split-host')
  const listEl = contentEl.querySelector('.vtm-msg-pane--list')
  const mainEl = contentEl.querySelector('.vtm-msg-pane--main')
  const selected = { actorId: params.actorId ?? null, groupId: params.groupId ?? params.groupInfoId ?? null }
  const listContext = { ...context, params: {}, split: { selected, params } }
  await renderList(listEl, listContext)
  const view = context.view
  const top = view ? splitListScroll.get(view) : null
  if (top) listEl.scrollTop = top
  listEl.addEventListener('scroll', () => { if (view) splitListScroll.set(view, listEl.scrollTop) }, { passive: true })

  const mainContext = { ...context, split: { selected, params } }
  if (params.groupInfoId) await renderGroupInfo(mainEl, mainContext, params.groupInfoId)
  else if (params.groupId) await renderGroupThread(mainEl, mainContext, params.groupId)
  else if (params.actorId) await renderThread(mainEl, mainContext, params.actorId)
  else {
    mainEl.classList.add('is-empty')
    mainEl.innerHTML = `<div class="vtm-msg-pick"><i class="fa-regular fa-comments"></i><span>${escapeHtml(game.i18n.localize(`${MODULE_ID}.PickChat`))}</span></div>`
  }
}

/** Marks the open chat in the list (sideways). */
function markSelectedRow (contentEl, context) {
  const sel = context.split?.selected
  if (!sel) return
  contentEl.querySelectorAll('.vtm-messages-row').forEach(row => {
    const on = (sel.actorId && row.dataset.actorId === sel.actorId) || (sel.groupId && row.dataset.groupId === sel.groupId)
    row.classList.toggle('is-selected', !!on)
  })
}

/** The open chat's draft survives a turn (the screen is rebuilt sideways, and fields move). */
function saveMessagesState (screen) {
  const input = screen.querySelector('.vtm-messages-compose-input')
  if (!input) return null
  const focused = screen.ownerDocument.activeElement === input
  return { draft: input.value, focused, sel: [input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length] }
}

function restoreMessagesState (screen, state) {
  const input = screen.querySelector('.vtm-messages-compose-input')
  if (!input || !state) return
  if (state.draft && input.value !== state.draft) {
    input.value = state.draft
    autoResizeTextarea(input)
  }
  if (state.focused) {
    try { input.focus({ preventScroll: true }) } catch { input.focus() }
    try { input.setSelectionRange(...state.sel) } catch { /* ignore */ }
  }
  scrollThreadToBottom(screen)
}

async function renderMessagesApp (contentEl, context) {
  if (context.isWide?.()) return renderSplit(contentEl, context)
  const groupInfoId = context.params?.groupInfoId ?? null
  const groupId = context.params?.groupId ?? null
  const otherActorId = context.params?.actorId ?? null
  if (groupInfoId) await renderGroupInfo(contentEl, context, groupInfoId)
  else if (groupId) await renderGroupThread(contentEl, context, groupId)
  else if (otherActorId) await renderThread(contentEl, context, otherActorId)
  else await renderList(contentEl, context)
}

async function renderList (contentEl, context) {
  trackScreen(contentEl, context, null)

  const myActorId = resolveMyActorId(context)
  const identity = resolveViewerIdentity(context)
  const isGM = context.user.isGM
  const showSpeakAsPicker = isGM && !context.actor
  const pinnedLabel = (isGM && context.actor) ? context.actor.name : null

  let conversations = []
  if (myActorId) {
    conversations = Object.values(getAllConversations())
      .filter(c => c.participants.includes(myActorId))
      .map(c => {
        const otherId = c.participants.find(id => id !== myActorId) ?? c.participants[0]
        const { name, img } = getContactDisplay(otherId, identity)
        const lastMessage = c.messages[c.messages.length - 1] ?? null
        return {
          otherActorId: otherId,
          name,
          img,
          preview: lastMessage ? previewTextForMessage(lastMessage) : '',
          timestamp: lastMessage?.timestamp ?? 0,
          unread: getUnreadCountForConv(c, myActorId)
        }
      })
      .sort((a, b) => b.timestamp - a.timestamp)
  }

  let groups = []
  if (myActorId) {
    groups = Object.values(getAllGroups())
      .filter(g => isGroupMember(g, myActorId))
      .map(g => {
        const lastMessage = g.messages[g.messages.length - 1] ?? null
        return {
          groupId: g.id,
          name: g.name,
          icon: g.icon,
          memberCount: g.memberActorIds.length,
          preview: lastMessage ? formatGroupPreview(lastMessage, identity) : '',
          timestamp: lastMessage?.timestamp ?? g.createdAt,
          unread: getGroupUnreadCount(g, myActorId)
        }
      })
      .sort((a, b) => b.timestamp - a.timestamp)
  }

  const availableActors = (phoneRef?.allPhoneActors?.() ?? chronicleActors())
    .filter(a => a.testUserPermission(context.user, 'LIMITED') && a.id !== myActorId)
    .sort((a, b) => a.name.localeCompare(b.name))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/messages-list.hbs`,
    {
      conversations,
      groups,
      availableActors,
      showSpeakAsPicker,
      pinnedLabel,
      gmActorOptions: showSpeakAsPicker ? buildGmActorOptions(myActorId) : [],
      hasMyActor: !!myActorId
    }
  )
  contentEl.innerHTML = html
  wireListListeners(contentEl, context)
  markSelectedRow(contentEl, context)
}

function formatGroupPreview (message, user) {
  if (message.kind === 'system') return formatSystemMessage(message, user)
  return previewTextForMessage(message)
}

function wireListListeners (contentEl, context) {
  const { openApp } = context

  contentEl.querySelectorAll('[data-action="open-thread"]').forEach(row => {
    row.addEventListener('click', () => openApp(MODULE_ID, { actorId: row.dataset.actorId }))
  })

  const newForm = contentEl.querySelector('.vtm-messages-new-form')
  newForm?.addEventListener('submit', (event) => {
    event.preventDefault()
    const data = new FormData(newForm)
    const actorId = (data.get('actorId') ?? '').toString()
    if (!actorId) return
    openApp(MODULE_ID, { actorId })
  })

  contentEl.querySelector('[data-action="gm-speaking-as"]')?.addEventListener('change', async (event) => {
    await setGmSpeakingAsActorId(event.currentTarget.value)
    if (context.split) return openApp(MODULE_ID, context.split.params)
    await renderList(contentEl, context)
  })

  // ---- group chats ----
  contentEl.querySelectorAll('[data-action="open-group"]').forEach(row => {
    row.addEventListener('click', () => openApp(MODULE_ID, { groupId: row.dataset.groupId }))
  })

  contentEl.querySelector('[data-action="toggle-new-group"]')?.addEventListener('click', () => {
    contentEl.querySelector('.vtm-messages-new-group-panel')?.classList.toggle('hidden')
  })

  const newGroupForm = contentEl.querySelector('.vtm-messages-new-group-form')
  newGroupForm?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    const name = (newGroupForm.querySelector('[name="groupName"]')?.value ?? '').toString().trim()
    const memberActorIds = [...newGroupForm.querySelectorAll('input[name="member"]:checked')].map(cb => cb.value)
    if (!memberActorIds.length) {
      ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NeedGroupMember`))
      return
    }
    const group = await createGroup(myActorId, name, memberActorIds)
    if (group) openApp(MODULE_ID, { groupId: group.id })
  })
}

/**
 * Phone 0.27+: the phone's shared picture sheet (recent Photos, Camera,
 * Browse, drop or paste), cropped if asked. Falls back to Foundry's own
 * FilePicker and cropper on older phones.
 */
async function chooseImage ({ title = '', crop = null } = {}, apply) {
  if (typeof phoneRef?.pickImage === 'function') {
    const path = await phoneRef.pickImage({ title, crop })
    if (path) await apply(path)
    return
  }
  const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
  new FilePickerImpl({
    type: 'image',
    callback: async (path) => {
      const finalPath = crop ? await phoneRef?.openImageCropper(path, crop) : path
      if (finalPath) await apply(finalPath)
    }
  }).render(true)
}

/** Phone 0.27+: lets a picture be dragged (or pasted) onto el. No-op on older phones. */
function acceptDrop (el, onImage, hint, { primary = false } = {}) {
  if (!el || typeof phoneRef?.acceptImageDrops !== 'function') return
  phoneRef.acceptImageDrops(el, onImage, { hint })
  if (primary) el.dataset.vtmImagePrimary = '1'
}

/** Drag a picture into a thread (or paste it anywhere on the phone) to send it. */
function wireThreadImageDrops (contentEl, send) {
  const hint = game.i18n.has?.(`${MODULE_ID}.DropToSend`) ? game.i18n.localize(`${MODULE_ID}.DropToSend`) : 'Drop to send'
  acceptDrop(contentEl.querySelector('.vtm-messages-thread-list'), send, hint, { primary: true })
  acceptDrop(contentEl.querySelector('.vtm-messages-compose-form'), send, hint)
}

function mediaPayload (path) {
  return isVideoPath(path) ? { videoUrl: path, kind: 'video' } : { imageUrl: path, kind: 'image' }
}

async function renderThread (contentEl, context, otherActorId) {
  const prevTracked = openScreens.get(contentEl)
  const isSameConversation = prevTracked?.otherActorId === otherActorId
  const prevInput = isSameConversation ? contentEl.querySelector('.vtm-messages-compose-input') : null
  const draftText = prevInput?.value ?? ''
  const hadFocus = isSameConversation && contentEl.ownerDocument.activeElement === prevInput
  const selectionStart = prevInput?.selectionStart ?? draftText.length
  const prevList = isSameConversation ? contentEl.querySelector('.vtm-messages-thread-list') : null
  const wasNearBottom = !prevList || (prevList.scrollHeight - prevList.scrollTop - prevList.clientHeight < 60)
  const editingMessageId = isSameConversation ? (editingState.get(contentEl) ?? null) : null
  if (!isSameConversation) editingState.delete(contentEl)

  trackScreen(contentEl, context, otherActorId)

  const myActorId = resolveMyActorId(context)
  const identity = resolveViewerIdentity(context)
  const otherDisplay = getContactDisplay(otherActorId, identity)
  const isGM = context.user.isGM

  if (!myActorId) {
    const html = await foundry.applications.handlebars.renderTemplate(
      `modules/${MODULE_ID}/templates/messages-thread.hbs`,
      {
        noActor: true,
        isGM,
        otherName: otherDisplay.name,
        gmActorOptions: isGM ? buildGmActorOptions(null) : []
      }
    )
    contentEl.innerHTML = html
    wireThreadListeners(contentEl, context, otherActorId)
    return
  }

  const conv = getConversation(myActorId, otherActorId)
  await markConversationRead(myActorId, otherActorId)
  phoneRef?.refreshHomeScreens()

  const myImg = phoneRef?.portraitOf?.(myActorId) || game.actors.get(myActorId)?.img || DEFAULT_IMG

  const messages = conv.messages.map((m, idx) => {
    const prev = conv.messages[idx - 1]
    const isMine = m.senderActorId === myActorId
    const gapMs = prev ? m.timestamp - prev.timestamp : Infinity
    const prevSameSender = !!prev && prev.senderActorId === m.senderActorId && gapMs < CLUSTER_GAP_MS
    const isLast = idx === conv.messages.length - 1
    let receiptLabel = null
    if (isLast && isMine) {
      const otherReadUpTo = conv.readUpTo?.[otherActorId] ?? 0
      receiptLabel = otherReadUpTo >= m.timestamp
        ? game.i18n.localize(`${MODULE_ID}.Read`)
        : game.i18n.localize(`${MODULE_ID}.Delivered`)
    }
    const reactionPills = Object.entries(m.reactions ?? {})
      .filter(([, actorIds]) => actorIds.length > 0)
      .map(([emoji, actorIds]) => ({ emoji, count: actorIds.length, isMine: actorIds.includes(myActorId) }))

    return {
      ...m,
      isMine,
      tight: prevSameSender,
      showDivider: gapMs >= CLUSTER_GAP_MS,
      dividerLabel: gapMs >= CLUSTER_GAP_MS ? formatDividerTimestamp(m.timestamp) : null,
      showAvatar: !prevSameSender,
      isMedia: !!(m.imageUrl || m.videoUrl),
      formattedText: (m.kind === 'image' || m.kind === 'video') ? null : formatMessageText(m.text),
      editedLabel: m.editedAt ? game.i18n.localize(`${MODULE_ID}.Edited`) : null,
      receiptLabel,
      reactionPills,
      hasReactions: reactionPills.length > 0
    }
  })

  const allMessages = appendPendingRows(messages, { otherActorId, myActorId })
  const showSpeakAsPicker = isGM && !context.actor
  const pinnedLabel = (isGM && context.actor) ? context.actor.name : null

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/messages-thread.hbs`,
    {
      otherName: otherDisplay.name,
      otherImg: otherDisplay.img,
      myImg,
      messages: allMessages,
      isGM,
      showSpeakAsPicker,
      pinnedLabel,
      gmActorOptions: showSpeakAsPicker ? buildGmActorOptions(myActorId) : [],
      emoji: EMOJI,
      quickReactions: QUICK_REACTIONS,
      canCall: !!game.modules.get('vtm-chronicle-phone-calls')?.active,
      // 0.13: the GM answering as an NPC can have the Forge draft the reply
      canDraft: isGM && forgeReady() && !isPlayerCharacterActor(myActorId)
    }
  )
  contentEl.innerHTML = html
  wireThreadListeners(contentEl, context, otherActorId)
  wireForgeDraft(contentEl, myActorId, otherActorId)

  const textInput = contentEl.querySelector('.vtm-messages-compose-input')
  if (textInput) {
    if (draftText) {
      textInput.value = draftText
      autoResizeTextarea(textInput)
      if (hadFocus) {
        textInput.focus()
        textInput.setSelectionRange(selectionStart, selectionStart)
      }
    } else {
      autoResizeTextarea(textInput)
    }
  }

  if (editingMessageId && conv.messages.some(m => m.id === editingMessageId)) {
    editingState.set(contentEl, editingMessageId)
    contentEl.querySelector('.vtm-messages-edit-banner')?.classList.remove('hidden')
  } else {
    editingState.delete(contentEl)
  }

  const typingActorIds = [...(typingByThread.get(conversationThreadKey(myActorId, otherActorId))?.keys() ?? [])].filter(id => id !== myActorId)
  renderTypingIndicatorEl(contentEl, typingActorIds, identity)

  if (wasNearBottom) scrollThreadToBottom(contentEl)
  keepScrolledToBottomAsImagesLoad(contentEl, wasNearBottom)
}

function startEditing (contentEl, messageId, currentText) {
  editingState.set(contentEl, messageId)
  const textInput = contentEl.querySelector('.vtm-messages-compose-input')
  const banner = contentEl.querySelector('.vtm-messages-edit-banner')
  if (textInput) {
    textInput.value = currentText
    autoResizeTextarea(textInput)
    textInput.focus()
    textInput.setSelectionRange(textInput.value.length, textInput.value.length)
  }
  banner?.classList.remove('hidden')
}

function cancelEditing (contentEl) {
  editingState.delete(contentEl)
  const textInput = contentEl.querySelector('.vtm-messages-compose-input')
  const banner = contentEl.querySelector('.vtm-messages-edit-banner')
  if (textInput) {
    textInput.value = ''
    autoResizeTextarea(textInput)
  }
  banner?.classList.add('hidden')
}

function wireThreadListeners (contentEl, context, otherActorId) {
  const { openApp } = context
  const myActorId = resolveMyActorId(context)
  const threadKey = myActorId ? conversationThreadKey(myActorId, otherActorId) : null

  contentEl.querySelector('[data-action="back-to-list"]')?.addEventListener('click', () => openApp(MODULE_ID, null))

  contentEl.querySelector('[data-action="open-sheet"]')?.addEventListener('click', () => {
    game.actors.get(otherActorId)?.sheet?.render(true)
  })

  contentEl.querySelector('[data-action="call-contact"]')?.addEventListener('click', () => {
    context.openApp('vtm-chronicle-phone-calls', { callActorId: otherActorId })
  })

  // ---- tap a sent photo to see it full-size ----
  contentEl.querySelectorAll('[data-action="view-image"]').forEach(img => {
    img.addEventListener('click', (event) => {
      event.stopPropagation()
      phoneRef?.openImageViewer(img.src)
    })
  })

  // ---- 0.14: tap a place sent from Maps to open it there ----
  contentEl.querySelectorAll('[data-action="open-place"]').forEach(b => {
    b.addEventListener('click', (event) => {
      event.stopPropagation()
      const lat = Number(b.dataset.lat)
      const lng = Number(b.dataset.lng)
      if (Number.isFinite(lat) && Number.isFinite(lng)) phoneRef?.openMapAt?.({ lat, lng, label: b.dataset.label || '' })
    })
  })

  contentEl.querySelector('[data-action="gm-speaking-as"]')?.addEventListener('change', async (event) => {
    await setGmSpeakingAsActorId(event.currentTarget.value)
    await renderThread(contentEl, context, otherActorId)
  })

  // ---- per-message "..." menu (copy / edit / delete) — click to open, not hover, so it doesn't vanish while you're moving toward it ----
  contentEl.querySelectorAll('[data-action="toggle-bubble-menu"]').forEach(button => {
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      const menu = button.closest('.vtm-messages-row-wrap')?.querySelector('.vtm-messages-bubble-menu')
      contentEl.querySelectorAll('.vtm-messages-bubble-menu, .vtm-messages-reaction-picker').forEach(m => { if (m !== menu) m.classList.add('hidden') })
      menu?.classList.toggle('hidden')
    })
  })

  contentEl.addEventListener('click', (event) => {
    if (event.target.closest('.vtm-messages-menu-btn') || event.target.closest('.vtm-messages-bubble-menu') || event.target.closest('.vtm-messages-reaction-picker')) return
    contentEl.querySelectorAll('.vtm-messages-bubble-menu, .vtm-messages-reaction-picker').forEach(m => m.classList.add('hidden'))
  })

  // ---- reactions ----
  contentEl.querySelectorAll('[data-action="toggle-reaction-picker"]').forEach(button => {
    button.addEventListener('click', () => {
      const row = button.closest('.vtm-messages-row-wrap')
      row?.querySelector('.vtm-messages-bubble-menu')?.classList.add('hidden')
      const picker = row?.querySelector('.vtm-messages-reaction-picker')
      contentEl.querySelectorAll('.vtm-messages-reaction-picker').forEach(p => { if (p !== picker) p.classList.add('hidden') })
      picker?.classList.toggle('hidden')
    })
  })

  contentEl.querySelectorAll('[data-action="pick-reaction"]').forEach(button => {
    button.addEventListener('click', async () => {
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      button.closest('.vtm-messages-reaction-picker')?.classList.add('hidden')
      await toggleReaction(myActorId, otherActorId, button.dataset.messageId, button.dataset.emoji)
      await renderThread(contentEl, context, otherActorId)
    })
  })

  contentEl.querySelectorAll('[data-action="toggle-reaction"]').forEach(button => {
    button.addEventListener('click', async () => {
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      await toggleReaction(myActorId, otherActorId, button.dataset.messageId, button.dataset.emoji)
      await renderThread(contentEl, context, otherActorId)
    })
  })

  // ---- copy any message's text ----
  contentEl.querySelectorAll('[data-action="copy-message"]').forEach(button => {
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.messageText ?? '')
        ui.notifications.info(game.i18n.localize(`${MODULE_ID}.info.Copied`))
      } catch (err) {
        console.warn(`${MODULE_ID} | Clipboard copy failed`, err)
      }
      button.closest('.vtm-messages-bubble-menu')?.classList.add('hidden')
    })
  })

  // ---- edit / delete my own messages ----
  contentEl.querySelectorAll('[data-action="edit-message"]').forEach(button => {
    button.addEventListener('click', () => {
      startEditing(contentEl, button.dataset.messageId, button.dataset.messageText ?? '')
    })
  })

  contentEl.querySelector('[data-action="cancel-edit"]')?.addEventListener('click', () => cancelEditing(contentEl))

  contentEl.querySelectorAll('[data-action="delete-message"]').forEach(button => {
    button.addEventListener('click', async () => {
      if (!confirm(game.i18n.localize(`${MODULE_ID}.ConfirmDelete`))) return
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      const messageId = button.dataset.messageId
      if (editingState.get(contentEl) === messageId) cancelEditing(contentEl)
      await deleteMessage(myActorId, otherActorId, messageId)
      await renderThread(contentEl, context, otherActorId)
    })
  })

  // ---- compose / send / edit-submit ----
  const form = contentEl.querySelector('.vtm-messages-compose-form')
  const textInput = contentEl.querySelector('.vtm-messages-compose-input')

  textInput?.addEventListener('input', () => autoResizeTextarea(textInput))
  wireTypingEmitter(textInput, threadKey, myActorId)

  // Return/Enter inserts a newline by default (a <textarea> in a <form>
  // doesn't submit on Enter) — matching how the real iPhone keyboard
  // behaves. Ctrl/Cmd+Enter is a quick-send shortcut for a physical keyboard.
  textInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      form?.requestSubmit()
    }
  })

  form?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    const text = textInput.value.trim()
    if (!text) return
    stopTypingNow(threadKey, myActorId)
    const editingId = editingState.get(contentEl)
    textInput.value = ''
    autoResizeTextarea(textInput)
    if (editingId) {
      cancelEditing(contentEl)
      await editMessage(myActorId, otherActorId, editingId, text)
    } else {
      await sendMessage(myActorId, otherActorId, { text, kind: 'text' })
    }
    await renderThread(contentEl, context, otherActorId)
  })

  // ---- emoji picker ----
  const emojiButton = contentEl.querySelector('[data-action="toggle-emoji"]')
  const emojiPanel = contentEl.querySelector('.vtm-messages-emoji-panel')
  emojiButton?.addEventListener('click', () => emojiPanel?.classList.toggle('hidden'))
  emojiPanel?.querySelectorAll('[data-emoji]').forEach(button => {
    button.addEventListener('click', () => {
      textInput.value += button.dataset.emoji
      autoResizeTextarea(textInput)
      textInput.focus()
      emojiPanel.classList.add('hidden')
    })
  })

  // ---- attach an image or video ----
  contentEl.querySelector('[data-action="attach-image"]')?.addEventListener('click', () => {
    const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
    const picker = new FilePickerImpl({
      type: 'imagevideo',
      callback: async (path) => {
        const myActorId = resolveMyActorId(context)
        if (!myActorId) return
        const payload = isVideoPath(path) ? { videoUrl: path, kind: 'video' } : { imageUrl: path, kind: 'image' }
        await sendMessage(myActorId, otherActorId, payload)
        await renderThread(contentEl, context, otherActorId)
      }
    })
    picker.render(true)
  })

  // ---- paste an image directly into the compose box ----
  textInput?.addEventListener('paste', async (event) => {
    const items = event.clipboardData?.items ?? []
    for (const item of items) {
      if (!item.type.startsWith('image/')) continue
      event.preventDefault()
      const file = item.getAsFile()
      if (!file) continue
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      const path = await uploadImage(file)
      if (path) {
        await sendMessage(myActorId, otherActorId, { imageUrl: path, kind: 'image' })
        await renderThread(contentEl, context, otherActorId)
      }
      break
    }
  })

  wireThreadImageDrops(contentEl, async (path) => {
    const myActorId = resolveMyActorId(context)
    if (!myActorId || !path) return
    await sendMessage(myActorId, otherActorId, mediaPayload(path))
    await renderThread(contentEl, context, otherActorId)
  })
}

// ------------------------------------------------------------ group thread

async function renderGroupThread (contentEl, context, groupId) {
  const prevTracked = openScreens.get(contentEl)
  const isSameGroup = prevTracked?.groupId === groupId && !prevTracked?.groupInfo
  const prevInput = isSameGroup ? contentEl.querySelector('.vtm-messages-compose-input') : null
  const draftText = prevInput?.value ?? ''
  const hadFocus = isSameGroup && contentEl.ownerDocument.activeElement === prevInput
  const selectionStart = prevInput?.selectionStart ?? draftText.length
  const prevList = isSameGroup ? contentEl.querySelector('.vtm-messages-thread-list') : null
  const wasNearBottom = !prevList || (prevList.scrollHeight - prevList.scrollTop - prevList.clientHeight < 60)
  const editingMessageId = isSameGroup ? (editingState.get(contentEl) ?? null) : null
  if (!isSameGroup) editingState.delete(contentEl)

  trackGroupScreen(contentEl, context, groupId)

  const myActorId = resolveMyActorId(context)
  const identity = resolveViewerIdentity(context)
  const group = getGroup(groupId)

  if (!group || !myActorId || !isGroupMember(group, myActorId)) {
    await renderList(contentEl, context)
    return
  }

  await markGroupRead(groupId, myActorId)
  phoneRef?.refreshHomeScreens()

  const myImg = phoneRef?.portraitOf?.(myActorId) || game.actors.get(myActorId)?.img || DEFAULT_IMG

  const messages = group.messages.map((m, idx) => {
    const prev = group.messages[idx - 1]
    const isMine = m.senderActorId === myActorId
    const isSystem = m.kind === 'system'
    const gapMs = prev ? m.timestamp - prev.timestamp : Infinity
    const prevSameSender = !!prev && prev.senderActorId === m.senderActorId && gapMs < CLUSTER_GAP_MS && prev.kind !== 'system'
    const senderDisplay = getContactDisplay(m.senderActorId, identity)

    const reactionPills = Object.entries(m.reactions ?? {})
      .filter(([, actorIds]) => actorIds.length > 0)
      .map(([emoji, actorIds]) => ({ emoji, count: actorIds.length, isMine: actorIds.includes(myActorId) }))

    return {
      ...m,
      isMine,
      isSystem,
      systemText: isSystem ? formatSystemMessage(m, identity) : null,
      tight: prevSameSender,
      showDivider: !isSystem && gapMs >= CLUSTER_GAP_MS,
      dividerLabel: gapMs >= CLUSTER_GAP_MS ? formatDividerTimestamp(m.timestamp) : null,
      showAvatar: !isSystem && !isMine && !prevSameSender,
      senderName: senderDisplay.name,
      senderImg: senderDisplay.img,
      isMedia: !!(m.imageUrl || m.videoUrl),
      formattedText: (!isSystem && m.kind !== 'image' && m.kind !== 'video') ? formatMessageText(m.text) : null,
      editedLabel: m.editedAt ? game.i18n.localize(`${MODULE_ID}.Edited`) : null,
      reactionPills,
      hasReactions: reactionPills.length > 0
    }
  })

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/group-thread.hbs`,
    {
      groupId,
      name: group.name,
      icon: group.icon,
      background: group.background,
      memberCount: group.memberActorIds.length,
      myImg,
      messages: appendPendingRows(messages, { groupId, myActorId }),
      emoji: EMOJI,
      quickReactions: QUICK_REACTIONS,
      canCall: !!game.modules.get('vtm-chronicle-phone-calls')?.active
    }
  )
  contentEl.innerHTML = html
  wireGroupThreadListeners(contentEl, context, groupId)

  const textInput = contentEl.querySelector('.vtm-messages-compose-input')
  if (textInput) {
    if (draftText) {
      textInput.value = draftText
      autoResizeTextarea(textInput)
      if (hadFocus) {
        textInput.focus()
        textInput.setSelectionRange(selectionStart, selectionStart)
      }
    } else {
      autoResizeTextarea(textInput)
    }
  }

  if (editingMessageId && group.messages.some(m => m.id === editingMessageId)) {
    editingState.set(contentEl, editingMessageId)
    contentEl.querySelector('.vtm-messages-edit-banner')?.classList.remove('hidden')
  } else {
    editingState.delete(contentEl)
  }

  const typingActorIds = [...(typingByThread.get(groupThreadKey(groupId))?.keys() ?? [])].filter(id => id !== myActorId)
  renderTypingIndicatorEl(contentEl, typingActorIds, identity)

  if (wasNearBottom) scrollThreadToBottom(contentEl)
  keepScrolledToBottomAsImagesLoad(contentEl, wasNearBottom)
}

function wireGroupThreadListeners (contentEl, context, groupId) {
  const { openApp } = context
  const myActorId = resolveMyActorId(context)
  const threadKey = groupThreadKey(groupId)

  contentEl.querySelector('[data-action="back-to-list"]')?.addEventListener('click', () => openApp(MODULE_ID, null))
  contentEl.querySelector('[data-action="open-group-info"]')?.addEventListener('click', () => openApp(MODULE_ID, { groupInfoId: groupId }))
  contentEl.querySelector('[data-action="call-group"]')?.addEventListener('click', () => {
    openApp('vtm-chronicle-phone-calls', { groupCallGroupId: groupId })
  })

  // ---- tap a sent photo to see it full-size ----
  contentEl.querySelectorAll('[data-action="view-image"]').forEach(img => {
    img.addEventListener('click', (event) => {
      event.stopPropagation()
      phoneRef?.openImageViewer(img.src)
    })
  })

  // ---- 0.14: tap a place sent from Maps to open it there ----
  contentEl.querySelectorAll('[data-action="open-place"]').forEach(b => {
    b.addEventListener('click', (event) => {
      event.stopPropagation()
      const lat = Number(b.dataset.lat)
      const lng = Number(b.dataset.lng)
      if (Number.isFinite(lat) && Number.isFinite(lng)) phoneRef?.openMapAt?.({ lat, lng, label: b.dataset.label || '' })
    })
  })

  contentEl.querySelectorAll('[data-action="toggle-bubble-menu"]').forEach(button => {
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      const menu = button.closest('.vtm-messages-row-wrap')?.querySelector('.vtm-messages-bubble-menu')
      contentEl.querySelectorAll('.vtm-messages-bubble-menu, .vtm-messages-reaction-picker').forEach(m => { if (m !== menu) m.classList.add('hidden') })
      menu?.classList.toggle('hidden')
    })
  })

  contentEl.addEventListener('click', (event) => {
    if (event.target.closest('.vtm-messages-menu-btn') || event.target.closest('.vtm-messages-bubble-menu') || event.target.closest('.vtm-messages-reaction-picker')) return
    contentEl.querySelectorAll('.vtm-messages-bubble-menu, .vtm-messages-reaction-picker').forEach(m => m.classList.add('hidden'))
  })

  contentEl.querySelectorAll('[data-action="copy-message"]').forEach(button => {
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.messageText ?? '')
        ui.notifications.info(game.i18n.localize(`${MODULE_ID}.info.Copied`))
      } catch (err) {
        console.warn(`${MODULE_ID} | Clipboard copy failed`, err)
      }
      button.closest('.vtm-messages-bubble-menu')?.classList.add('hidden')
    })
  })

  contentEl.querySelectorAll('[data-action="toggle-reaction-picker"]').forEach(button => {
    button.addEventListener('click', () => {
      const row = button.closest('.vtm-messages-row-wrap')
      row?.querySelector('.vtm-messages-bubble-menu')?.classList.add('hidden')
      const picker = row?.querySelector('.vtm-messages-reaction-picker')
      contentEl.querySelectorAll('.vtm-messages-reaction-picker').forEach(p => { if (p !== picker) p.classList.add('hidden') })
      picker?.classList.toggle('hidden')
    })
  })

  contentEl.querySelectorAll('[data-action="pick-reaction"]').forEach(button => {
    button.addEventListener('click', async () => {
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      button.closest('.vtm-messages-reaction-picker')?.classList.add('hidden')
      await toggleGroupReaction(groupId, myActorId, button.dataset.messageId, button.dataset.emoji)
      await renderGroupThread(contentEl, context, groupId)
    })
  })

  contentEl.querySelectorAll('[data-action="toggle-reaction"]').forEach(button => {
    button.addEventListener('click', async () => {
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      await toggleGroupReaction(groupId, myActorId, button.dataset.messageId, button.dataset.emoji)
      await renderGroupThread(contentEl, context, groupId)
    })
  })

  contentEl.querySelectorAll('[data-action="edit-message"]').forEach(button => {
    button.addEventListener('click', () => {
      startEditing(contentEl, button.dataset.messageId, button.dataset.messageText ?? '')
    })
  })

  contentEl.querySelector('[data-action="cancel-edit"]')?.addEventListener('click', () => cancelEditing(contentEl))

  contentEl.querySelectorAll('[data-action="delete-message"]').forEach(button => {
    button.addEventListener('click', async () => {
      if (!confirm(game.i18n.localize(`${MODULE_ID}.ConfirmDelete`))) return
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      const messageId = button.dataset.messageId
      if (editingState.get(contentEl) === messageId) cancelEditing(contentEl)
      await deleteGroupMessage(groupId, myActorId, messageId)
      await renderGroupThread(contentEl, context, groupId)
    })
  })

  const form = contentEl.querySelector('.vtm-messages-compose-form')
  const textInput = contentEl.querySelector('.vtm-messages-compose-input')

  textInput?.addEventListener('input', () => autoResizeTextarea(textInput))
  wireTypingEmitter(textInput, threadKey, myActorId)
  textInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      form?.requestSubmit()
    }
  })

  form?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    const text = textInput.value.trim()
    if (!text) return
    stopTypingNow(threadKey, myActorId)
    const editingId = editingState.get(contentEl)
    textInput.value = ''
    autoResizeTextarea(textInput)
    if (editingId) {
      cancelEditing(contentEl)
      await editGroupMessage(groupId, myActorId, editingId, text)
    } else {
      await sendGroupMessage(groupId, myActorId, { text, kind: 'text' })
    }
    await renderGroupThread(contentEl, context, groupId)
  })

  const emojiButton = contentEl.querySelector('[data-action="toggle-emoji"]')
  const emojiPanel = contentEl.querySelector('.vtm-messages-emoji-panel')
  emojiButton?.addEventListener('click', () => emojiPanel?.classList.toggle('hidden'))
  emojiPanel?.querySelectorAll('[data-emoji]').forEach(button => {
    button.addEventListener('click', () => {
      textInput.value += button.dataset.emoji
      autoResizeTextarea(textInput)
      textInput.focus()
      emojiPanel.classList.add('hidden')
    })
  })

  contentEl.querySelector('[data-action="attach-image"]')?.addEventListener('click', () => {
    const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
    const picker = new FilePickerImpl({
      type: 'imagevideo',
      callback: async (path) => {
        const myActorId = resolveMyActorId(context)
        if (!myActorId) return
        const payload = isVideoPath(path) ? { videoUrl: path, kind: 'video' } : { imageUrl: path, kind: 'image' }
        await sendGroupMessage(groupId, myActorId, payload)
        await renderGroupThread(contentEl, context, groupId)
      }
    })
    picker.render(true)
  })

  textInput?.addEventListener('paste', async (event) => {
    const items = event.clipboardData?.items ?? []
    for (const item of items) {
      if (!item.type.startsWith('image/')) continue
      event.preventDefault()
      const file = item.getAsFile()
      if (!file) continue
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      const path = await uploadImage(file)
      if (path) {
        await sendGroupMessage(groupId, myActorId, { imageUrl: path, kind: 'image' })
        await renderGroupThread(contentEl, context, groupId)
      }
      break
    }
  })

  wireThreadImageDrops(contentEl, async (path) => {
    const myActorId = resolveMyActorId(context)
    if (!myActorId || !path) return
    await sendGroupMessage(groupId, myActorId, mediaPayload(path))
    await renderGroupThread(contentEl, context, groupId)
  })
}

// -------------------------------------------------------------- group info

async function renderGroupInfo (contentEl, context, groupId) {
  trackGroupScreen(contentEl, context, groupId, { info: true })

  const myActorId = resolveMyActorId(context)
  const identity = resolveViewerIdentity(context)
  const group = getGroup(groupId)
  if (!group || !myActorId || !isGroupMember(group, myActorId)) {
    await renderList(contentEl, context)
    return
  }

  const canManage = canManageGroup(group, myActorId)
  const isCreator = group.creatorActorId === myActorId

  const members = group.memberActorIds.map(actorId => {
    const display = getContactDisplay(actorId, identity)
    return {
      actorId,
      name: display.name,
      img: display.img,
      isCreator: actorId === group.creatorActorId,
      isAdmin: group.adminActorIds.includes(actorId),
      canRemove: canManage && actorId !== myActorId && actorId !== group.creatorActorId,
      canPromote: isCreator && actorId !== myActorId && !group.adminActorIds.includes(actorId),
      canDemote: isCreator && group.adminActorIds.includes(actorId)
    }
  })

  const availableToAdd = (phoneRef?.allPhoneActors?.() ?? chronicleActors())
    .filter(a => a.testUserPermission(context.user, 'LIMITED') && !group.memberActorIds.includes(a.id))
    .sort((a, b) => a.name.localeCompare(b.name))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/group-info.hbs`,
    {
      groupId,
      name: group.name,
      icon: group.icon,
      background: group.background,
      members,
      availableToAdd,
      canLeave: true
    }
  )
  contentEl.innerHTML = html
  wireGroupInfoListeners(contentEl, context, groupId)
}

function wireGroupInfoListeners (contentEl, context, groupId) {
  const { openApp } = context

  contentEl.querySelector('[data-action="back-to-group"]')?.addEventListener('click', () => openApp(MODULE_ID, { groupId }))

  const nameForm = contentEl.querySelector('.vtm-group-info-name-form')
  nameForm?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    const name = (new FormData(nameForm).get('name') ?? '').toString()
    await renameGroup(groupId, myActorId, name)
    await renderGroupInfo(contentEl, context, groupId)
  })

  const iconCrop = { aspectRatio: 1, shape: 'circle', outputWidth: 400 }
  const applyIcon = async (path) => {
    const myActorId = resolveMyActorId(context)
    if (!path || !myActorId) return
    await setGroupIcon(groupId, myActorId, path)
    await renderGroupInfo(contentEl, context, groupId)
  }
  const iconButton = contentEl.querySelector('[data-action="choose-group-icon"]')
  iconButton?.addEventListener('click', () => chooseImage({ title: 'Group photo', crop: iconCrop }, applyIcon))
  acceptDrop(iconButton, async (path) => applyIcon(await phoneRef?.openImageCropper(path, iconCrop)), 'Drop for the group photo')

  contentEl.querySelector('[data-action="clear-group-icon"]')?.addEventListener('click', async () => {
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    await setGroupIcon(groupId, myActorId, null)
    await renderGroupInfo(contentEl, context, groupId)
  })

  const backgroundCrop = { aspectRatio: BACKGROUND_ASPECT, shape: 'rect', outputWidth: 480 }
  const applyBackground = async (path) => {
    const myActorId = resolveMyActorId(context)
    if (!path || !myActorId) return
    await setGroupBackground(groupId, myActorId, path)
    await renderGroupInfo(contentEl, context, groupId)
  }
  const backgroundButton = contentEl.querySelector('[data-action="choose-group-background"]')
  backgroundButton?.addEventListener('click', () => chooseImage({ title: 'Chat background', crop: backgroundCrop }, applyBackground))
  acceptDrop(backgroundButton, async (path) => applyBackground(await phoneRef?.openImageCropper(path, backgroundCrop)), 'Drop for the background')

  contentEl.querySelector('[data-action="clear-group-background"]')?.addEventListener('click', async () => {
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    await setGroupBackground(groupId, myActorId, null)
    await renderGroupInfo(contentEl, context, groupId)
  })

  contentEl.querySelectorAll('[data-action="remove-member"]').forEach(button => {
    button.addEventListener('click', async () => {
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      if (!confirm(game.i18n.localize(`${MODULE_ID}.ConfirmRemoveMember`))) return
      await removeGroupMember(groupId, myActorId, button.dataset.actorId)
      await renderGroupInfo(contentEl, context, groupId)
    })
  })

  contentEl.querySelectorAll('[data-action="promote-member"]').forEach(button => {
    button.addEventListener('click', async () => {
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      await setGroupAdmin(groupId, myActorId, button.dataset.actorId, true)
      await renderGroupInfo(contentEl, context, groupId)
    })
  })

  contentEl.querySelectorAll('[data-action="demote-member"]').forEach(button => {
    button.addEventListener('click', async () => {
      const myActorId = resolveMyActorId(context)
      if (!myActorId) return
      await setGroupAdmin(groupId, myActorId, button.dataset.actorId, false)
      await renderGroupInfo(contentEl, context, groupId)
    })
  })

  const addForm = contentEl.querySelector('.vtm-group-info-add-form')
  addForm?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    const actorId = (new FormData(addForm).get('actorId') ?? '').toString()
    if (!actorId) return
    await addGroupMember(groupId, myActorId, actorId)
    await renderGroupInfo(contentEl, context, groupId)
  })

  contentEl.querySelector('[data-action="leave-group"]')?.addEventListener('click', async () => {
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    if (!confirm(game.i18n.localize(`${MODULE_ID}.ConfirmLeaveGroup`))) return
    await leaveGroup(groupId, myActorId)
    openApp(MODULE_ID, null)
  })
}

// ----------------------------------------------------------- notifications

function notifyIncoming (message, heldActor = null) {
  playNotificationChime(heldActor ?? game.user)
  const { name } = getContactDisplay(message.senderActorId, heldActor ?? game.user)
  phoneRef?.pushNotification({
    title: heldActor ? `${name} · ${heldActor.name}` : name,
    body: previewTextForMessage(message),
    icon: 'fa-solid fa-comment',
    // Phone 0.25+: tapping the notification opens this conversation (older Phones ignore these).
    // Phone 0.27+: heldPhone opens it on the burner/NPC phone this player is holding.
    appId: MODULE_ID,
    params: heldActor ? { actorId: message.senderActorId, heldPhone: heldActor.id } : { actorId: message.senderActorId }
  }, game.user)
}

/** Phone 0.27+: NPC/burner phones the GM has handed this player. */
function myHeldActors () {
  if (game.user.isGM) return []
  return phoneRef?.myHeldPhones?.() ?? []
}

/** Phone 0.27+: an NPC phone a player is holding pings that player, not the GM. */
function isHeldByPlayer (actorId) {
  return !!phoneRef?.isHeldByPlayer?.(actorId)
}

/** With no signal, incoming texts wait (unnotified) until the phone gets bars back. */
function canReceive () {
  if (game.user.isGM || typeof phoneRef?.hasService !== 'function') return true
  return phoneRef.hasService(game.user)
}

/**
 * Whether actorId should be treated as a real player's PC (routes
 * notifications straight to them) rather than an NPC (routes to the GM).
 * The GM's own curated NPC roster is the authoritative signal — it wins
 * even if some user account happens to have this Actor set as their
 * default "character" (a stray/leftover assignment shouldn't silently
 * stop an NPC's phone from alerting the GM).
 */
function isPlayerCharacterActor (actorId) {
  if (phoneRef?.getNpcRoster?.().includes(actorId)) return false
  return game.users.some(u => !u.isGM && u.character?.id === actorId)
}

/**
 * Figures out which conversations got genuinely new messages since we last
 * checked, by comparing each conversation's message count against what we
 * saw last time — rather than trying to read the new message out of the
 * update hook's own diff payload. That diff is only reliable for the very
 * first write to a brand new flag path; once "conversations" already
 * exists, Foundry's diffing doesn't reliably include the full updated
 * message data, so notifications worked once and then silently stopped.
 * Re-reading the document directly here sidesteps that entirely.
 */
function checkForNewMessages () {
  const myActorId = game.user.character?.id
  const conversations = getAllConversations()
  // No bars: leave the counters where they are, so these all arrive (and
  // notify) the moment signal comes back.
  if (!canReceive()) return
  const held = myHeldActors()

  for (const conv of Object.values(conversations)) {
    const prevCount = lastKnownMessageCount.get(conv.id)
    const newCount = conv.messages.length
    lastKnownMessageCount.set(conv.id, newCount)

    if (prevCount === undefined) continue // first time we've seen this conversation this session — don't fire a backlog notification for old history
    if (newCount <= prevCount) continue // no new messages (an edit, a delete, or just a read-state touch)

    for (const message of conv.messages.slice(prevCount)) {
      if (message.senderUserId === game.user.id) continue // our own message

      if (myActorId && conv.participants.includes(myActorId) && message.senderActorId !== myActorId) {
        notifyIncoming(message)
      }
      for (const actor of held) {
        if (conv.participants.includes(actor.id) && message.senderActorId !== actor.id) notifyIncoming(message, actor)
      }

      // The GM voices every NPC — surface it even if this client has no
      // character of its own, or the recipient isn't who the GM happens
      // to be "speaking as" right now. Excludes the GM's own character
      // (if they play one) since notifyIncoming() above already covers
      // that. Gated to the single elected "active GM" client (Foundry's
      // own concept for exactly this situation) so that if more than one
      // account has GM/Assistant-GM permissions online at once, only one
      // of them chimes/opens the NPC's phone — not every GM-level client.
      if (game.user.isGM && game.user.id === game.users.activeGM?.id) {
        const recipientId = conv.participants.find(id => id !== message.senderActorId)
        if (recipientId && recipientId !== myActorId && !isPlayerCharacterActor(recipientId) && !isHeldByPlayer(recipientId)) {
          playNotificationChime(game.actors.get(recipientId))
          phoneRef?.notifyNpcActivity(recipientId, { appId: MODULE_ID, params: { actorId: message.senderActorId } })
        }
      }
    }
  }
}

/** Primes the "have we seen this many messages" tracker on load, without notifying, so the very next real update is compared against a known baseline. */
function primeMessageTracking () {
  for (const conv of Object.values(getAllConversations())) {
    lastKnownMessageCount.set(conv.id, conv.messages.length)
  }
  for (const group of Object.values(getAllGroups())) {
    lastKnownGroupMessageCount.set(group.id, group.messages.length)
  }
}

function notifyGroupIncoming (group, message, heldActor = null) {
  playNotificationChime(heldActor ?? game.user)
  const body = message.kind === 'system'
    ? formatSystemMessage(message, game.user)
    : (message.kind === 'image' || message.kind === 'video')
      ? previewTextForMessage(message)
      : `${getContactDisplay(message.senderActorId, game.user).name}: ${message.text}`
  phoneRef?.pushNotification({
    title: group.name,
    body,
    icon: 'fa-solid fa-users',
    appId: MODULE_ID,
    params: heldActor ? { groupId: group.id, heldPhone: heldActor.id } : { groupId: group.id }
  }, game.user)
}

/**
 * Same idea as checkForNewMessages(), but for group chats — every member
 * (not just one recipient) should hear about a new message, and system
 * messages (added/removed/renamed/etc.) go through the exact same "did
 * this grow?" detection since they live in the same messages array.
 */
function checkForNewGroupMessages () {
  const myActorId = game.user.character?.id
  const groups = getAllGroups()
  if (!canReceive()) return
  const held = myHeldActors()

  for (const group of Object.values(groups)) {
    const prevCount = lastKnownGroupMessageCount.get(group.id)
    const newCount = group.messages.length
    lastKnownGroupMessageCount.set(group.id, newCount)

    if (prevCount === undefined) continue
    if (newCount <= prevCount) continue

    for (const message of group.messages.slice(prevCount)) {
      if (message.senderUserId === game.user.id) continue // our own action

      if (myActorId && group.memberActorIds.includes(myActorId) && message.senderActorId !== myActorId) {
        notifyGroupIncoming(group, message)
      }
      for (const actor of held) {
        if (group.memberActorIds.includes(actor.id) && message.senderActorId !== actor.id) notifyGroupIncoming(group, message, actor)
      }

      // Gated to the active GM only — see the identical note in
      // checkForNewMessages() above.
      if (game.user.isGM && game.user.id === game.users.activeGM?.id) {
        for (const memberId of group.memberActorIds) {
          if (memberId === message.senderActorId || memberId === myActorId) continue
          if (isPlayerCharacterActor(memberId) || isHeldByPlayer(memberId)) continue
          playNotificationChime(game.actors.get(memberId))
          phoneRef?.notifyNpcActivity(memberId, { appId: MODULE_ID, params: { groupId: group.id } })
        }
      }
    }
  }
}

// ------------------------------------------------------------------ hooks

Hooks.on('updateJournalEntry', (journal) => {
  if (!journal.getFlag(MODULE_ID, STORE_MARKER)) return
  refreshOpenViews()
  checkForNewMessages()
  checkForNewGroupMessages()
  phoneRef?.refreshHomeScreens()
})

// Phone 0.27+: signal came back. Send what was waiting, and let anything
// that arrived meanwhile notify now.
Hooks.on('vtm-chronicle-phone.serviceRestored', () => {
  flushOutbox()
  checkForNewMessages()
  checkForNewGroupMessages()
})

Hooks.on('updateUser', (user, changes) => {
  if (user.id !== game.user.id) return
  if (foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.outbox`)) refreshOpenViews()
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone

  // Foundry reads a module's `styles` only at server start: put the sideways sheet on the page ourselves too.
  if (!document.querySelector('link[href*="modules/${MODULE_ID}/styles/messages-wide.css"]')) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = `modules/${MODULE_ID}/styles/messages-wide.css`
    document.head.appendChild(link)
  }

  phone.registerApp({
    id: MODULE_ID,
    // Plain Messages everywhere (0.12.3: the old chronicle-specific TORPOR branding is gone).
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-comment',
    color: '#34c759',
    order: 20,
    badge: (user, pinnedActor) => {
      const actorId = pinnedActor?.id ?? user.character?.id
      return actorId ? getTotalUnread(actorId) : 0
    },
    render: renderMessagesApp,
    // Sideways (Phone 0.32+): list and chat side by side. The screen is rebuilt on a turn,
    // keeping the chat you're in and its half-typed draft.
    wide: true,
    rerenderOnRotate: true,
    saveState: saveMessagesState,
    restoreState: restoreMessagesState
  })

  primeMessageTracking()

  // Phone 0.28+: "typing…" over them on the Mind's Theater stage.
  phone.registerActorStatus?.(MODULE_ID, (actorId) => {
    for (const typers of typingByThread.values()) if (typers.has(actorId)) return { kind: 'typing' }
    return null
  })
  // Anything left waiting from an earlier session goes out once there's signal.
  setTimeout(() => flushOutbox(), 2000)

  // Typing indicators are pure ephemeral presence, not journal data — a
  // Foundry socket event is the right tool (no per-keystroke journal
  // writes, no lingering "typing" state if nobody ever clears it).
  game.socket.on(TYPING_SOCKET_EVENT, handleTypingEvent)

  if (game.user.isGM) {
    ensureStoreJournal()
    ensureUploadDirectory()
  }

  // Read-only lookup for vtm-chronicle-phone-calls, so it can start a
  // group call for a group it otherwise knows nothing about (groups are
  // this module's own data, not shared world state).
  game.modules.get(MODULE_ID).api = {
    getGroup,
    /** 0.14: text a place from one character to another (Maps' Send). Queues with no signal, like any text. */
    sendPlace: (fromActorId, toActorId, place) => {
      const p = placeOf(place)
      if (!p || !fromActorId || !toActorId) return Promise.resolve(null)
      return sendMessage(fromActorId, toActorId, { text: `📍 ${p.label}${p.address ? `, ${p.address}` : ''}`, kind: 'place', place: p })
    },
    /**
     * 0.13 (GM): send a text from one Actor to another, as if typed on the sender's phone (Night Desk's timed drops use this).
     * Resolves to the message, or null.
     */
    send: (fromActorId, toActorId, text) => (game.user.isGM && fromActorId && toActorId && String(text ?? '').trim()
      ? sendMessage(fromActorId, toActorId, { text: String(text) }, { force: true })
      : Promise.resolve(null)),
    /** 0.14.2 (GM): a group chat made by one Actor (an SPC can start a crew chat). Resolves to the group, or null. */
    createGroup: (creatorActorId, name, memberActorIds = []) => (game.user.isGM && creatorActorId
      ? createGroup(creatorActorId, name, (memberActorIds ?? []).filter(Boolean))
      : Promise.resolve(null)),
    /** 0.14.2 (GM): add someone to a group. */
    addToGroup: (groupId, byActorId, actorId) => (game.user.isGM && groupId && actorId ? addGroupMember(groupId, byActorId, actorId) : Promise.resolve(null)),
    /** 0.14.2 (GM): post in a group as one of its members, as if typed on their phone. */
    sendGroup: (groupId, fromActorId, text) => (game.user.isGM && groupId && fromActorId && String(text ?? '').trim()
      ? sendGroupMessage(groupId, fromActorId, { text: String(text) }, { force: true })
      : Promise.resolve(null))
  }

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Messages' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

/** 0.14: the look of a place sent from Maps (kept here so the phone's stylesheet needn't change). */
function ensurePlaceStyle () {
  if (document.getElementById('vtm-messages-place-style')) return
  const st = document.createElement('style')
  st.id = 'vtm-messages-place-style'
  st.textContent = `.vtm-messages-place{display:flex;align-items:center;gap:9px;margin:0;padding:2px 2px;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;width:auto;height:auto;line-height:1.25;box-shadow:none}
.vtm-messages-place>i{flex:none;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.18);font-size:14px}
.vtm-messages-row-wrap:not(.is-mine) .vtm-messages-place>i{background:rgba(240,106,134,.18);color:#f06a86}
.vtm-messages-place-text{display:flex;flex-direction:column;min-width:0}
.vtm-messages-place-text small{opacity:.8;font-size:11px}
.vtm-messages-place-text em{font-style:normal;font-size:11px;font-weight:600;opacity:.9;margin-top:2px}`
  document.head.append(st)
}

Hooks.once('ready', () => {
  ensurePlaceStyle()
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
  if (!game.modules.get('vtm-chronicle-phone-contacts')?.active) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.ContactsMissing`))
  }
})
