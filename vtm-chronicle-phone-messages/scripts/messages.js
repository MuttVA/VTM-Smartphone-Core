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

let phoneRef = null
let audioCtx = null

/** contentEl -> { context, otherActorId } for every currently-rendered list/thread screen, so live updates can refresh them. */
const openScreens = new Map()
/** contentEl -> id of the message currently being edited in that thread, if any. */
const editingState = new Map()
/** conversationId -> message count we've already processed, so we notify exactly once per genuinely new message regardless of how a given update's diff happens to be shaped. Count (not last-message-id) so a batch of several new messages between two hook firings all still get notified, and an edit/delete (which doesn't grow the array) never misfires one. */
const lastKnownMessageCount = new Map()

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
    await FilePickerImpl.browse('data', targetDir)
  } catch (err) {
    try {
      await FilePickerImpl.createDirectory('data', targetDir)
      console.log(`${MODULE_ID} | Created upload directory ${targetDir}`)
    } catch (mkErr) {
      console.warn(`${MODULE_ID} | Could not create the messages upload directory — players may not be able to send images`, mkErr)
    }
  }
}

/** How `user` should see actorId displayed — their own Contacts nickname/picture if they've set one, else the Actor's own name/portrait. */
function getContactDisplay (actorId, user) {
  const actor = game.actors.get(actorId)
  const override = game.modules.get('vtm-chronicle-phone-contacts')?.api?.getContactOverride?.(actorId, user)
  return {
    name: override?.name || actor?.name || game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
    img: override?.img || actor?.img || DEFAULT_IMG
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

async function sendMessage (myActorId, otherActorId, { text = '', imageUrl = null, kind = 'text' } = {}) {
  const journal = await ensureStoreJournal()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return null
  }

  const id = conversationId(myActorId, otherActorId)
  const existing = journal.getFlag(MODULE_ID, `conversations.${id}`) ??
    { id, participants: [myActorId, otherActorId].sort(), messages: [], readUpTo: {} }

  const message = {
    id: foundry.utils.randomID(),
    senderActorId: myActorId,
    senderUserId: game.user.id,
    text: text.trim(),
    imageUrl: imageUrl || null,
    kind,
    timestamp: Date.now(),
    editedAt: null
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
  return Object.values(getAllConversations())
    .filter(c => c.participants.includes(myActorId))
    .reduce((sum, conv) => sum + getUnreadCountForConv(conv, myActorId), 0)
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

function buildGmActorOptions (selectedId) {
  return game.actors.contents
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(a => ({ id: a.id, name: a.name, isSelected: a.id === selectedId }))
}

// -------------------------------------------------------------------- audio

function playNotificationChime () {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)()
    if (audioCtx.state === 'suspended') audioCtx.resume()
    const now = audioCtx.currentTime
    const notes = [1318.51, 1567.98] // a light two-tone "ding", E6 then G6
    notes.forEach((freq, i) => {
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const start = now + i * 0.09
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(0.18, start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28)
      osc.connect(gain)
      gain.connect(audioCtx.destination)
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
      // Most likely cause: the upload folder doesn't exist yet because the
      // GM's client hasn't loaded this version of the module to create it.
      // Try to create it ourselves and retry once before giving up — this
      // will itself fail silently for most players (they typically can't
      // create folders even with upload permission), which is fine, since
      // the first attempt already ran.
      console.warn(`${MODULE_ID} | First upload attempt returned no path, retrying after creating the folder`, response)
      try {
        await FilePickerImpl.createDirectory('data', targetDir)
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

// ------------------------------------------------------------------ render

function trackScreen (contentEl, context, otherActorId) {
  openScreens.set(contentEl, { context, otherActorId })
}

function refreshOpenViews () {
  for (const [contentEl, { context, otherActorId }] of [...openScreens.entries()]) {
    if (!contentEl.isConnected) {
      openScreens.delete(contentEl)
      editingState.delete(contentEl)
      continue
    }
    if (otherActorId) renderThread(contentEl, context, otherActorId)
    else renderList(contentEl, context)
  }
}

function scrollThreadToBottom (contentEl) {
  const list = contentEl.querySelector('.vtm-messages-thread-list')
  if (list) list.scrollTop = list.scrollHeight
}

async function renderMessagesApp (contentEl, context) {
  const otherActorId = context.params?.actorId ?? null
  if (otherActorId) await renderThread(contentEl, context, otherActorId)
  else await renderList(contentEl, context)
}

async function renderList (contentEl, context) {
  trackScreen(contentEl, context, null)

  const myActorId = resolveMyActorId(context)
  const isGM = context.user.isGM
  const showSpeakAsPicker = isGM && !context.actor
  const pinnedLabel = (isGM && context.actor) ? context.actor.name : null

  let conversations = []
  if (myActorId) {
    conversations = Object.values(getAllConversations())
      .filter(c => c.participants.includes(myActorId))
      .map(c => {
        const otherId = c.participants.find(id => id !== myActorId) ?? c.participants[0]
        const { name, img } = getContactDisplay(otherId, context.user)
        const lastMessage = c.messages[c.messages.length - 1] ?? null
        return {
          otherActorId: otherId,
          name,
          img,
          preview: lastMessage
            ? (lastMessage.kind === 'image' ? game.i18n.localize(`${MODULE_ID}.PhotoPreview`) : lastMessage.text)
            : '',
          timestamp: lastMessage?.timestamp ?? 0,
          unread: getUnreadCountForConv(c, myActorId)
        }
      })
      .sort((a, b) => b.timestamp - a.timestamp)
  }

  const availableActors = game.actors
    .filter(a => a.testUserPermission(context.user, 'LIMITED') && a.id !== myActorId)
    .sort((a, b) => a.name.localeCompare(b.name))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/messages-list.hbs`,
    {
      conversations,
      availableActors,
      showSpeakAsPicker,
      pinnedLabel,
      gmActorOptions: showSpeakAsPicker ? buildGmActorOptions(myActorId) : [],
      hasMyActor: !!myActorId
    }
  )
  contentEl.innerHTML = html
  wireListListeners(contentEl, context)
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
    await renderList(contentEl, context)
  })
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
  const otherDisplay = getContactDisplay(otherActorId, context.user)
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

  const myImg = game.actors.get(myActorId)?.img || DEFAULT_IMG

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
    return {
      ...m,
      isMine,
      tight: prevSameSender,
      showDivider: gapMs >= CLUSTER_GAP_MS,
      dividerLabel: gapMs >= CLUSTER_GAP_MS ? formatDividerTimestamp(m.timestamp) : null,
      showAvatar: !prevSameSender,
      formattedText: m.kind === 'image' ? null : formatMessageText(m.text),
      editedLabel: m.editedAt ? game.i18n.localize(`${MODULE_ID}.Edited`) : null,
      receiptLabel
    }
  })

  const showSpeakAsPicker = isGM && !context.actor
  const pinnedLabel = (isGM && context.actor) ? context.actor.name : null

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/messages-thread.hbs`,
    {
      otherName: otherDisplay.name,
      otherImg: otherDisplay.img,
      myImg,
      messages,
      isGM,
      showSpeakAsPicker,
      pinnedLabel,
      gmActorOptions: showSpeakAsPicker ? buildGmActorOptions(myActorId) : [],
      emoji: EMOJI,
      canCall: !!game.modules.get('vtm-chronicle-phone-calls')?.active
    }
  )
  contentEl.innerHTML = html
  wireThreadListeners(contentEl, context, otherActorId)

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

  if (wasNearBottom) scrollThreadToBottom(contentEl)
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

  contentEl.querySelector('[data-action="back-to-list"]')?.addEventListener('click', () => openApp(MODULE_ID, null))

  contentEl.querySelector('[data-action="open-sheet"]')?.addEventListener('click', () => {
    game.actors.get(otherActorId)?.sheet?.render(true)
  })

  contentEl.querySelector('[data-action="call-contact"]')?.addEventListener('click', () => {
    context.openApp('vtm-chronicle-phone-calls', { callActorId: otherActorId })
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
      contentEl.querySelectorAll('.vtm-messages-bubble-menu').forEach(m => { if (m !== menu) m.classList.add('hidden') })
      menu?.classList.toggle('hidden')
    })
  })

  contentEl.addEventListener('click', (event) => {
    if (event.target.closest('.vtm-messages-menu-btn') || event.target.closest('.vtm-messages-bubble-menu')) return
    contentEl.querySelectorAll('.vtm-messages-bubble-menu').forEach(m => m.classList.add('hidden'))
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

  // ---- attach an image ----
  contentEl.querySelector('[data-action="attach-image"]')?.addEventListener('click', () => {
    const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
    const picker = new FilePickerImpl({
      type: 'image',
      callback: async (path) => {
        const myActorId = resolveMyActorId(context)
        if (!myActorId) return
        await sendMessage(myActorId, otherActorId, { imageUrl: path, kind: 'image' })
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
}

// ----------------------------------------------------------- notifications

function notifyIncoming (message) {
  playNotificationChime()
  const { name } = getContactDisplay(message.senderActorId, game.user)
  phoneRef?.pushNotification({
    title: name,
    body: message.kind === 'image' ? game.i18n.localize(`${MODULE_ID}.PhotoPreview`) : message.text,
    icon: 'fa-solid fa-comment'
  }, game.user)
}

function isPlayerCharacterActor (actorId) {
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

      // The GM voices every NPC — surface it even if this client has no
      // character of its own, or the recipient isn't who the GM happens
      // to be "speaking as" right now. Excludes the GM's own character
      // (if they play one) since notifyIncoming() above already covers that.
      if (game.user.isGM) {
        const recipientId = conv.participants.find(id => id !== message.senderActorId)
        if (recipientId && recipientId !== myActorId && !isPlayerCharacterActor(recipientId)) {
          playNotificationChime()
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
}

// ------------------------------------------------------------------ hooks

Hooks.on('updateJournalEntry', (journal) => {
  if (!journal.getFlag(MODULE_ID, STORE_MARKER)) return
  refreshOpenViews()
  checkForNewMessages()
  phoneRef?.refreshHomeScreens()
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone

  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-comment',
    order: 20,
    color: '#34c759',
    badge: (user, pinnedActor) => {
      const actorId = pinnedActor?.id ?? user.character?.id
      return actorId ? getTotalUnread(actorId) : 0
    },
    render: renderMessagesApp
  })

  primeMessageTracking()

  if (game.user.isGM) {
    ensureStoreJournal()
    ensureUploadDirectory()
  }

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Messages' })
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
