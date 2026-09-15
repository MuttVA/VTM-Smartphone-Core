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
 * Read state (unread badges) is tracked per-user, since "have I read this"
 * is a viewer concern, not shared data.
 */

const MODULE_ID = 'vtm-chronicle-phone-messages'
const STORE_MARKER = 'isMessageStore'
const DEFAULT_IMG = 'icons/svg/mystery-man.svg'
const EMOJI = ['❤️', '😂', '😮', '😢', '😡', '👍', '🙏', '🩸', '🦇', '🌙', '🔥', '💀']

let phoneRef = null
let audioCtx = null

/** contentEl -> { context, otherActorId } for every currently-rendered list/thread screen, so live updates can refresh them. */
const openScreens = new Map()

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

function conversationId (actorIdA, actorIdB) {
  return [actorIdA, actorIdB].sort().join('::')
}

function getAllConversations () {
  return findStoreJournal()?.getFlag(MODULE_ID, 'conversations') ?? {}
}

function getConversation (myActorId, otherActorId) {
  const id = conversationId(myActorId, otherActorId)
  const conversations = getAllConversations()
  return conversations[id] ?? { id, participants: [myActorId, otherActorId].sort(), messages: [] }
}

async function sendMessage (myActorId, otherActorId, { text = '', imageUrl = null, kind = 'text' } = {}) {
  const journal = await ensureStoreJournal()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return null
  }

  const id = conversationId(myActorId, otherActorId)
  const existing = journal.getFlag(MODULE_ID, `conversations.${id}`) ??
    { id, participants: [myActorId, otherActorId].sort(), messages: [] }

  const message = {
    id: foundry.utils.randomID(),
    senderActorId: myActorId,
    senderUserId: game.user.id,
    text: text.trim(),
    imageUrl: imageUrl || null,
    kind,
    timestamp: Date.now()
  }

  const updated = { ...existing, messages: [...existing.messages, message] }
  await journal.update({ [`flags.${MODULE_ID}.conversations.${id}`]: updated })
  return message
}

// -------------------------------------------------------------- read state

function getUnreadCount (user, myActorId, otherActorId) {
  const conv = getConversation(myActorId, otherActorId)
  const lastRead = user.getFlag(MODULE_ID, `readState.${conv.id}`) ?? 0
  return conv.messages.filter(m => m.timestamp > lastRead && m.senderUserId !== user.id).length
}

function getTotalUnread (user, myActorId) {
  if (!myActorId) return 0
  const conversations = Object.values(getAllConversations()).filter(c => c.participants.includes(myActorId))
  return conversations.reduce((sum, conv) => {
    const lastRead = user.getFlag(MODULE_ID, `readState.${conv.id}`) ?? 0
    return sum + conv.messages.filter(m => m.timestamp > lastRead && m.senderUserId !== user.id).length
  }, 0)
}

async function markConversationRead (user, convId) {
  await user.setFlag(MODULE_ID, `readState.${convId}`, Date.now())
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
 * A player's own phone (or a GM's "View Player Phone" frame, where
 * context.user is the player being viewed) always speaks as that user's
 * assigned character. Only the GM's own phone lets them pick any Actor,
 * so they can voice NPCs in conversations with players.
 */
function resolveMyActorId (context) {
  if (context.user.isGM) return getGmSpeakingAsActorId()
  return context.actor?.id ?? null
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
  try {
    await FilePickerImpl.browse('data', targetDir)
  } catch (err) {
    try {
      await FilePickerImpl.createDirectory('data', targetDir)
    } catch (mkErr) {
      // Directory may already exist, or the user lacks upload permission —
      // the upload call below will surface a clear error either way.
    }
  }

  const filename = `${foundry.utils.randomID()}-${file.name || 'image.png'}`
  const renamed = new File([file], filename, { type: file.type })
  try {
    const response = await FilePickerImpl.upload('data', targetDir, renamed)
    if (!response?.path) throw new Error('No path returned')
    return response.path
  } catch (err) {
    console.error(`${MODULE_ID} | Image upload failed`, err)
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.UploadFailed`))
    return null
  }
}

// ------------------------------------------------------------------ render

function trackScreen (contentEl, context, otherActorId) {
  openScreens.set(contentEl, { context, otherActorId })
}

function refreshOpenViews () {
  for (const [contentEl, { context, otherActorId }] of [...openScreens.entries()]) {
    if (!contentEl.isConnected) {
      openScreens.delete(contentEl)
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

  const { user } = context
  const myActorId = resolveMyActorId(context)
  const isGM = context.user.isGM

  let conversations = []
  if (myActorId) {
    conversations = Object.values(getAllConversations())
      .filter(c => c.participants.includes(myActorId))
      .map(c => {
        const otherId = c.participants.find(id => id !== myActorId) ?? c.participants[0]
        const otherActor = game.actors.get(otherId)
        const lastMessage = c.messages[c.messages.length - 1] ?? null
        return {
          otherActorId: otherId,
          name: otherActor?.name ?? game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
          img: otherActor?.img || DEFAULT_IMG,
          preview: lastMessage
            ? (lastMessage.kind === 'image' ? game.i18n.localize(`${MODULE_ID}.PhotoPreview`) : lastMessage.text)
            : '',
          timestamp: lastMessage?.timestamp ?? 0,
          unread: getUnreadCount(user, myActorId, otherId)
        }
      })
      .sort((a, b) => b.timestamp - a.timestamp)
  }

  const availableActors = game.actors
    .filter(a => a.testUserPermission(user, 'LIMITED') && a.id !== myActorId)
    .sort((a, b) => a.name.localeCompare(b.name))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/messages-list.hbs`,
    {
      conversations,
      availableActors,
      isGM,
      gmActorOptions: isGM ? buildGmActorOptions(myActorId) : [],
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
  trackScreen(contentEl, context, otherActorId)

  const { user } = context
  const myActorId = resolveMyActorId(context)
  const otherActor = game.actors.get(otherActorId)
  const isGM = context.user.isGM

  if (!myActorId) {
    const html = await foundry.applications.handlebars.renderTemplate(
      `modules/${MODULE_ID}/templates/messages-thread.hbs`,
      {
        noActor: true,
        isGM,
        otherName: otherActor?.name ?? game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
        gmActorOptions: isGM ? buildGmActorOptions(null) : []
      }
    )
    contentEl.innerHTML = html
    wireThreadListeners(contentEl, context, otherActorId)
    return
  }

  const conv = getConversation(myActorId, otherActorId)
  await markConversationRead(user, conv.id)
  phoneRef?.refreshHomeScreens()

  const messages = conv.messages.map(m => ({
    ...m,
    isMine: m.senderActorId === myActorId,
    timeLabel: new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(/\s?[AP]M$/i, '')
  }))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/messages-thread.hbs`,
    {
      otherName: otherActor?.name ?? game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
      otherImg: otherActor?.img || DEFAULT_IMG,
      messages,
      isGM,
      gmActorOptions: isGM ? buildGmActorOptions(myActorId) : [],
      emoji: EMOJI
    }
  )
  contentEl.innerHTML = html
  wireThreadListeners(contentEl, context, otherActorId)
  scrollThreadToBottom(contentEl)
}

function wireThreadListeners (contentEl, context, otherActorId) {
  const { openApp } = context

  contentEl.querySelector('[data-action="back-to-list"]')?.addEventListener('click', () => openApp(MODULE_ID, null))

  contentEl.querySelector('[data-action="open-sheet"]')?.addEventListener('click', () => {
    game.actors.get(otherActorId)?.sheet?.render(true)
  })

  contentEl.querySelector('[data-action="gm-speaking-as"]')?.addEventListener('change', async (event) => {
    await setGmSpeakingAsActorId(event.currentTarget.value)
    await renderThread(contentEl, context, otherActorId)
  })

  const form = contentEl.querySelector('.vtm-messages-compose-form')
  const textInput = contentEl.querySelector('.vtm-messages-compose-input')

  form?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    const text = textInput.value.trim()
    if (!text) return
    textInput.value = ''
    await sendMessage(myActorId, otherActorId, { text, kind: 'text' })
    await renderThread(contentEl, context, otherActorId)
  })

  const emojiButton = contentEl.querySelector('[data-action="toggle-emoji"]')
  const emojiPanel = contentEl.querySelector('.vtm-messages-emoji-panel')
  emojiButton?.addEventListener('click', () => emojiPanel?.classList.toggle('hidden'))
  emojiPanel?.querySelectorAll('[data-emoji]').forEach(button => {
    button.addEventListener('click', () => {
      textInput.value += button.dataset.emoji
      textInput.focus()
      emojiPanel.classList.add('hidden')
    })
  })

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

function notifyIncoming (conv, message, myActorId) {
  playNotificationChime()
  const senderActor = game.actors.get(message.senderActorId)
  phoneRef?.pushNotification({
    title: senderActor?.name ?? game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
    body: message.kind === 'image' ? game.i18n.localize(`${MODULE_ID}.PhotoPreview`) : message.text,
    icon: 'fa-solid fa-comment'
  }, game.user)
}

// ------------------------------------------------------------------ hooks

Hooks.on('updateJournalEntry', (journal, changes, options, triggeringUserId) => {
  if (!journal.getFlag(MODULE_ID, STORE_MARKER)) return

  refreshOpenViews()

  if (triggeringUserId === game.user.id) return

  const convChanges = foundry.utils.getProperty(changes, `flags.${MODULE_ID}.conversations`) ?? {}
  const myActorId = game.user.character?.id
  if (!myActorId) return

  for (const conv of Object.values(convChanges)) {
    if (!conv?.messages?.length || !conv.participants?.includes(myActorId)) continue
    const lastMessage = conv.messages[conv.messages.length - 1]
    if (lastMessage.senderUserId === game.user.id) continue
    notifyIncoming(conv, lastMessage, myActorId)
  }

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
    badge: (user) => {
      const actorId = user.character?.id
      return actorId ? getTotalUnread(user, actorId) : 0
    },
    render: renderMessagesApp
  })

  if (game.user.isGM) ensureStoreJournal()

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
