/**
 * VtM Chronicle Suite — Phone: Nightfeed
 *
 * An in-character city social and news feed. Every character with a phone
 * can post, like and reply; the GM posts as any outlet or persona (a news
 * site, a gossip account, an anonymous tipster), drops Breaking news, and
 * moderates: pin, scrub (the post becomes "no longer available" for
 * everyone but the GM) and mark as a Masquerade breach.
 *
 * A GM-controlled Masquerade Heat meter (0–5) sits on top of the feed and
 * tells the players how loudly the city is talking about things it
 * shouldn't. Marking a post as a breach nudges the heat up by one.
 *
 * Storage follows the suite's convention for shared, player-writable data:
 * one JournalEntry (created by a GM, default ownership OWNER) holding every
 * post as a flag, written by nested path so two players posting at once
 * never clobber each other. The heat meter is GM-only data, so it lives in
 * a world setting instead.
 */

const MODULE_ID = 'vtm-chronicle-phone-feed'
const STORE_MARKER = 'isFeedStore'
const CALENDAR_ID = 'vtm-chronicle-phone-calendar'
const MAX_LEN = 500
const HEAT_MAX = 5
const DEFAULT_IMG = 'icons/svg/mystery-man.svg'

let phoneRef = null

/** contentEl -> per-screen UI state (drafts, expanded threads), so a live re-render never loses what someone is typing. */
const openScreens = new Map()

/** What this client has already seen, so the journal-update hook can tell a new post or reply apart from an edit or a like. */
const knownPostIds = new Set()
const knownReplyCounts = new Map()
let lastHeatLevel = null
/** Until when an open feed shows the heat meter "flaring" after the heat rises. */
let heatFlareUntil = 0

const L = (key, data) => data
  ? game.i18n.format(`${MODULE_ID}.${key}`, data)
  : game.i18n.localize(`${MODULE_ID}.${key}`)

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

// ------------------------------------------------------------------ store

function findStore () {
  return game.journal.find(j => j.getFlag(MODULE_ID, STORE_MARKER))
}

async function ensureStore () {
  const existing = findStore()
  if (existing) return existing
  if (!game.user.isGM || game.user.id !== game.users.activeGM?.id) return null
  const journal = await JournalEntry.create({
    name: 'Nightfeed',
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
    flags: { [MODULE_ID]: { [STORE_MARKER]: true, posts: {} } }
  })
  console.log(`${MODULE_ID} | Created the shared Nightfeed journal`)
  return journal
}

function getAllPosts () {
  return Object.values(findStore()?.getFlag(MODULE_ID, 'posts') ?? {})
}

function getPost (id) {
  return findStore()?.getFlag(MODULE_ID, 'posts')?.[id] ?? null
}

async function writeStore (changes) {
  const store = findStore()
  if (!store) {
    ui.notifications.warn(L('errors.NoStore'))
    return false
  }
  const update = {}
  for (const [path, value] of Object.entries(changes)) update[`flags.${MODULE_ID}.${path}`] = value
  await store.update(update)
  return true
}

const patchPost = (id, patch) => writeStore(Object.fromEntries(
  Object.entries(patch).map(([k, v]) => [`posts.${id}.${k}`, v])
))

// ------------------------------------------------------------------ heat

function getHeat () {
  const raw = game.settings.get(MODULE_ID, 'heat') ?? {}
  const level = Math.max(0, Math.min(HEAT_MAX, Math.round(Number(raw.level) || 0)))
  return { level, note: String(raw.note ?? '') }
}

async function setHeat (patch) {
  if (!game.user.isGM) return
  await game.settings.set(MODULE_ID, 'heat', { ...getHeat(), ...patch })
}

function onHeatChange () {
  const { level } = getHeat()
  if (lastHeatLevel !== null && level > lastHeatLevel && !game.user.isGM) {
    phoneRef?.pushNotification({
      title: L('Heat.Notify', { tier: L(`Heat.Tier${level}`) }),
      body: getHeat().note,
      icon: 'fa-solid fa-fire'
    }, game.user)
    // Core's shared UI sounds (Core 0.3.0+); silently skipped on older Core.
    game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('alert')
  }
  if (lastHeatLevel !== null && level > lastHeatLevel) heatFlareUntil = Date.now() + 1600
  lastHeatLevel = level
  refreshOpenViews()
}

// ------------------------------------------------------------------ identity

/**
 * Who a post from this screen is "by". A character phone (a player's own,
 * a GM's View Player Phone, or a GM's NPC Phone) posts as that Actor. The
 * GM's own main phone has no character, so it posts as a free-text persona
 * instead, which is how outlets and anonymous accounts are voiced.
 */
function resolveIdentity (context) {
  if (context.actor && (context.isNpcPhone || !context.user.isGM)) {
    return { key: context.actor.id, actorId: context.actor.id }
  }
  if (context.user.isGM && game.user.isGM) {
    return { key: `persona:${game.user.id}`, persona: true }
  }
  return null
}

function getSavedPersona () {
  return game.user.getFlag(MODULE_ID, 'persona') ?? { name: '', handle: '', avatar: '' }
}

function slugHandle (name) {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || 'anon'
}

function initialsOf (name) {
  return String(name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?'
}

function authorOf (entry) {
  if (entry.persona) {
    const name = entry.persona.name || 'Anonymous'
    return {
      name,
      handle: entry.persona.handle || slugHandle(name),
      avatar: entry.persona.avatar || null,
      initials: initialsOf(name)
    }
  }
  const actor = game.actors.get(entry.authorActorId)
  const name = actor?.name ?? entry.authorName ?? 'Unknown'
  const img = actor?.img
  return {
    name,
    handle: slugHandle(name),
    avatar: img && img !== DEFAULT_IMG ? img : null,
    initials: initialsOf(name)
  }
}

function isMine (entry, identity) {
  if (!identity) return false
  if (identity.actorId) return entry.authorActorId === identity.actorId
  return !!entry.persona && entry.authorUserId === game.user.id
}

// ------------------------------------------------------------------ time

function chronicleStamp () {
  const cal = game.modules.get(CALENDAR_ID)
  const api = cal?.active ? cal.api : null
  if (!api?.getCurrentDate) return null
  try {
    const d = api.getCurrentDate()
    return `${api.formatDateShort(d)} · ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  } catch (err) {
    return null
  }
}

function relativeTime (ms) {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (s < 45) return 'now'
  if (s < 3600) return `${Math.round(s / 60)}m`
  if (s < 86400) return `${Math.round(s / 3600)}h`
  return `${Math.round(s / 86400)}d`
}

const timeLabel = entry => entry.chronicleLabel || relativeTime(entry.created)

/** Escapes, then lights up #tags and @handles. The only HTML in the result is the spans this adds. */
function richText (text) {
  return esc(text).replace(/(^|\s)([#@][\w-]{1,30})/g, '$1<span class="vtm-feed-tag">$2</span>')
}

// ------------------------------------------------------------------ badge

function unseenCount (user, pinnedActor) {
  if (pinnedActor) return 0
  const lastSeen = user.getFlag(MODULE_ID, 'lastSeen') ?? 0
  const myActorId = user.character?.id
  return getAllPosts().filter(p =>
    !p.deleted && !p.scrubbed &&
    p.created > lastSeen &&
    p.authorUserId !== user.id &&
    (!myActorId || p.authorActorId !== myActorId)
  ).length
}

async function markSeen (context) {
  if (context.isNpcPhone || context.user.id !== game.user.id) return
  const newest = Math.max(0, ...getAllPosts().map(p => p.created ?? 0))
  const lastSeen = game.user.getFlag(MODULE_ID, 'lastSeen') ?? 0
  if (newest > lastSeen) {
    await game.user.setFlag(MODULE_ID, 'lastSeen', newest)
    phoneRef?.refreshHomeScreens()
  }
}

// ------------------------------------------------------------------ render

function screenFor (contentEl, context) {
  let screen = openScreens.get(contentEl)
  if (!screen) {
    screen = {
      context,
      expanded: new Set(),
      draft: '',
      replyDrafts: {},
      breaking: false,
      image: null
    }
    openScreens.set(contentEl, screen)
  }
  return screen
}

/** Reads whatever is typed on the current DOM into screen state before it gets replaced. */
function captureDrafts (contentEl, screen) {
  const root = contentEl.querySelector('.vtm-feed')
  if (!root) return null
  const main = root.querySelector('[data-field="draft"]')
  if (main) screen.draft = main.value
  root.querySelectorAll('[data-field="reply"]').forEach(el => { screen.replyDrafts[el.dataset.id] = el.value })
  const name = root.querySelector('[data-field="persona-name"]')
  const handle = root.querySelector('[data-field="persona-handle"]')
  if (name || handle) screen.personaDraft = { name: name?.value ?? '', handle: handle?.value ?? '' }
  const heatNote = root.querySelector('[data-field="heat-note"]')
  if (heatNote) screen.heatNoteDraft = heatNote.value

  const active = document.activeElement
  if (active && root.contains(active) && active.dataset.field) {
    return {
      field: active.dataset.field,
      id: active.dataset.id ?? null,
      start: active.selectionStart,
      end: active.selectionEnd
    }
  }
  return null
}

function restoreFocus (contentEl, focus) {
  if (!focus) return
  const sel = focus.id
    ? `[data-field="${focus.field}"][data-id="${focus.id}"]`
    : `[data-field="${focus.field}"]`
  const el = contentEl.querySelector(sel)
  if (!el) return
  el.focus()
  try { el.setSelectionRange(focus.start, focus.end) } catch (err) { /* not a text field */ }
}

function buildPostView (post, identity, screen, isGM) {
  const hidden = post.scrubbed && !isGM
  // A scrubbed post takes its whole thread down with it for players.
  const replies = hidden
    ? []
    : Object.values(post.replies ?? {})
      .filter(r => !r.deleted)
      .sort((a, b) => a.created - b.created)
  const likes = Object.values(post.likes ?? {}).filter(Boolean).length
  return {
    id: post.id,
    author: authorOf(post),
    html: hidden ? '' : richText(post.text),
    image: hidden ? null : post.image,
    timeLabel: timeLabel(post),
    isBreaking: post.kind === 'news',
    isBreach: !!post.breach && isGM,
    // Players never see the GM's "breach" label, only that the city has
    // latched onto the post.
    isTrending: !!post.breach && !isGM && !hidden,
    isPinned: !!post.pinned,
    isScrubbed: !!post.scrubbed,
    hidden,
    likeCount: likes,
    liked: !!(identity && post.likes?.[identity.key]),
    replyCount: replies.length,
    expanded: screen.expanded.has(post.id),
    replies: replies.map(r => ({
      id: r.id,
      author: authorOf(r),
      html: richText(r.text),
      timeLabel: timeLabel(r),
      canDelete: isGM || isMine(r, identity)
    })),
    replyDraft: screen.replyDrafts[post.id] ?? '',
    canInteract: !!identity && !hidden,
    canDelete: isMine(post, identity) && !isGM,
    isGM
  }
}

async function renderFeed (contentEl, context) {
  const screen = screenFor(contentEl, context)
  const focus = captureDrafts(contentEl, screen)
  const scrollTop = contentEl.scrollTop

  const isGM = game.user.isGM
  const identity = resolveIdentity(context)
  const heat = getHeat()
  const saved = getSavedPersona()
  const persona = screen.personaDraft ?? saved

  const posts = getAllPosts()
    .filter(p => !p.deleted)
    .sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || (b.created - a.created))
    .map(p => buildPostView(p, identity, screen, isGM))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/feed-app.hbs`,
    {
      isGM,
      heat: {
        level: heat.level,
        tier: L(`Heat.Tier${heat.level}`),
        note: heat.note,
        segments: Array.from({ length: HEAT_MAX }, (_, i) => ({ on: i < heat.level })),
        hot: heat.level >= 4,
        breach: heat.level >= HEAT_MAX,
        flare: Date.now() < heatFlareUntil,
        noteDraft: screen.heatNoteDraft ?? heat.note,
        canRaise: heat.level < HEAT_MAX,
        canLower: heat.level > 0
      },
      composer: {
        canPost: !!identity,
        isPersona: !!identity?.persona,
        persona,
        personaAvatar: screen.personaAvatar ?? saved.avatar ?? '',
        personaInitials: initialsOf(persona.name || 'Anonymous'),
        breaking: screen.breaking,
        image: screen.image,
        draft: screen.draft,
        max: MAX_LEN,
        me: identity?.actorId ? authorOf({ authorActorId: identity.actorId }) : null
      },
      posts,
      noIdentityText: L('Composer.NoIdentity')
    }
  )
  contentEl.innerHTML = html
  contentEl.scrollTop = scrollTop
  wireFeed(contentEl, context, screen, identity)
  restoreFocus(contentEl, focus)
  markSeen(context)
}

function refreshOpenViews () {
  for (const [contentEl, screen] of [...openScreens.entries()]) {
    if (!contentEl.isConnected || !contentEl.querySelector('.vtm-feed')) {
      openScreens.delete(contentEl)
      continue
    }
    renderFeed(contentEl, screen.context)
  }
}

// ------------------------------------------------------------------ actions

async function submitPost (contentEl, context, screen, identity) {
  if (!identity) return
  const root = contentEl.querySelector('.vtm-feed')
  const text = root.querySelector('[data-field="draft"]')?.value.trim() ?? ''
  if (!text && !screen.image) return
  if (text.length > MAX_LEN) return ui.notifications.warn(L('Composer.TooLong', { max: MAX_LEN }))

  const post = {
    id: foundry.utils.randomID(),
    authorUserId: game.user.id,
    authorActorId: identity.actorId ?? null,
    authorName: identity.actorId ? game.actors.get(identity.actorId)?.name ?? null : null,
    persona: null,
    text,
    image: screen.image,
    kind: 'post',
    created: Date.now(),
    chronicleLabel: chronicleStamp(),
    likes: {},
    replies: {},
    pinned: false,
    scrubbed: false,
    breach: false,
    deleted: false
  }

  if (identity.persona) {
    const name = root.querySelector('[data-field="persona-name"]')?.value.trim() || 'Anonymous'
    const handle = slugHandle(root.querySelector('[data-field="persona-handle"]')?.value.trim() || name)
    const avatar = screen.personaAvatar ?? getSavedPersona().avatar ?? ''
    post.persona = { name, handle, avatar }
    post.kind = screen.breaking ? 'news' : 'post'
    await game.user.setFlag(MODULE_ID, 'persona', post.persona)
    screen.personaDraft = null
  }

  knownPostIds.add(post.id)
  screen.draft = ''
  screen.image = null
  screen.breaking = false
  const field = root.querySelector('[data-field="draft"]')
  if (field) field.value = ''
  if (await writeStore({ [`posts.${post.id}`]: post })) contentEl.scrollTop = 0
  await renderFeed(contentEl, context)
}

async function submitReply (contentEl, context, screen, identity, postId) {
  if (!identity) return
  const field = contentEl.querySelector(`[data-field="reply"][data-id="${postId}"]`)
  const text = field?.value.trim() ?? ''
  if (!text) return
  if (text.length > MAX_LEN) return ui.notifications.warn(L('Composer.TooLong', { max: MAX_LEN }))
  const reply = {
    id: foundry.utils.randomID(),
    authorUserId: game.user.id,
    authorActorId: identity.actorId ?? null,
    authorName: identity.actorId ? game.actors.get(identity.actorId)?.name ?? null : null,
    persona: identity.persona ? getSavedPersona() : null,
    text,
    created: Date.now(),
    chronicleLabel: chronicleStamp(),
    deleted: false
  }
  if (reply.persona && !reply.persona.name) reply.persona = { name: 'Anonymous', handle: 'anon', avatar: '' }
  knownReplyCounts.set(postId, (knownReplyCounts.get(postId) ?? 0) + 1)
  screen.replyDrafts[postId] = ''
  field.value = ''
  await writeStore({ [`posts.${postId}.replies.${reply.id}`]: reply })
}

function pickImage (onPick) {
  const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
  new FilePickerImpl({ type: 'image', callback: onPick }).render(true)
}

function wireFeed (contentEl, context, screen, identity) {
  const root = contentEl.querySelector('.vtm-feed')
  if (!root) return

  const counter = root.querySelector('[data-role="counter"]')
  const draftField = root.querySelector('[data-field="draft"]')
  const updateCounter = () => {
    if (!counter || !draftField) return
    const left = MAX_LEN - draftField.value.length
    counter.textContent = left
    counter.classList.toggle('is-low', left < 40)
  }
  draftField?.addEventListener('input', updateCounter)
  updateCounter()

  draftField?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      submitPost(contentEl, context, screen, identity)
    }
  })

  root.querySelectorAll('[data-field="reply"]').forEach(el => el.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submitReply(contentEl, context, screen, identity, el.dataset.id)
    }
  }))

  root.querySelector('[data-field="breaking"]')?.addEventListener('change', (event) => {
    screen.breaking = event.currentTarget.checked
    root.querySelector('.vtm-feed-composer')?.classList.toggle('is-breaking', screen.breaking)
  })

  root.querySelector('[data-field="heat-note"]')?.addEventListener('change', (event) => {
    screen.heatNoteDraft = null
    setHeat({ note: event.currentTarget.value.trim().slice(0, 140) })
  })

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]')
    if (!button || !root.contains(button)) return
    const { action, id } = button.dataset
    const post = id ? getPost(id) : null

    switch (action) {
      case 'post':
        return submitPost(contentEl, context, screen, identity)
      case 'reply':
        return submitReply(contentEl, context, screen, identity, id)
      case 'attach-image':
        return pickImage((path) => {
          captureDrafts(contentEl, screen)
          screen.image = path
          renderFeed(contentEl, context)
        })
      case 'remove-image':
        captureDrafts(contentEl, screen)
        screen.image = null
        return renderFeed(contentEl, context)
      case 'persona-avatar':
        return pickImage((path) => {
          captureDrafts(contentEl, screen)
          screen.personaAvatar = path
          game.user.setFlag(MODULE_ID, 'persona', { ...getSavedPersona(), avatar: path })
            .then(() => renderFeed(contentEl, context))
        })
      case 'like':
        if (!post || !identity) return
        return patchPost(id, { [`likes.${identity.key}`]: !post.likes?.[identity.key] })
      case 'toggle-replies':
        captureDrafts(contentEl, screen)
        if (screen.expanded.has(id)) screen.expanded.delete(id)
        else screen.expanded.add(id)
        await renderFeed(contentEl, context)
        if (screen.expanded.has(id)) contentEl.querySelector(`[data-field="reply"][data-id="${id}"]`)?.focus()
        return
      case 'delete':
        if (!post || !isMine(post, identity)) return
        return patchPost(id, { deleted: true })
      case 'delete-reply': {
        const postId = button.dataset.post
        const reply = getPost(postId)?.replies?.[id]
        if (!reply || !(game.user.isGM || isMine(reply, identity))) return
        return writeStore({ [`posts.${postId}.replies.${id}.deleted`]: true })
      }
      case 'image':
        return phoneRef?.openImageViewer?.(button.dataset.src)
    }

    if (!game.user.isGM) return
    switch (action) {
      case 'heat-up':
        return setHeat({ level: Math.min(HEAT_MAX, getHeat().level + 1) })
      case 'heat-down':
        return setHeat({ level: Math.max(0, getHeat().level - 1) })
      case 'pin':
        return post && patchPost(id, { pinned: !post.pinned })
      case 'scrub':
        return post && patchPost(id, { scrubbed: !post.scrubbed })
      case 'gm-delete':
        return post && patchPost(id, { deleted: true })
      case 'breach': {
        if (!post) return
        const marking = !post.breach
        await patchPost(id, { breach: marking })
        if (marking && getHeat().level < HEAT_MAX) await setHeat({ level: getHeat().level + 1 })
      }
    }
  })
}

/**
 * For GM macros and other suite modules: posts to the feed as a persona
 * (an outlet or account) or as an Actor, without opening the phone.
 *   game.modules.get('vtm-chronicle-phone-feed').api.post({
 *     persona: { name: 'Biscayne Wire', handle: 'biscaynewire' },
 *     text: 'Power out across Little Havana. #blackout',
 *     breaking: true
 *   })
 */
async function apiPost ({ text = '', image = null, persona = null, actorId = null, breaking = false, breach = false } = {}) {
  if (!game.user.isGM) throw new Error(`${MODULE_ID} | api.post() is GM-only`)
  text = String(text ?? '').trim().slice(0, MAX_LEN)
  if (!text && !image) return null
  const actor = actorId ? game.actors.get(actorId) : null
  if (actorId && !actor) throw new Error(`${MODULE_ID} | No Actor with id ${actorId}`)
  const name = persona?.name?.trim() || 'Anonymous'
  const post = {
    id: foundry.utils.randomID(),
    authorUserId: game.user.id,
    authorActorId: actor?.id ?? null,
    authorName: actor?.name ?? null,
    persona: actor ? null : { name, handle: slugHandle(persona?.handle || name), avatar: persona?.avatar ?? '' },
    text,
    image,
    kind: breaking && !actor ? 'news' : 'post',
    created: Date.now(),
    chronicleLabel: chronicleStamp(),
    likes: {},
    replies: {},
    pinned: false,
    scrubbed: false,
    breach: !!breach,
    deleted: false
  }
  knownPostIds.add(post.id)
  if (!await writeStore({ [`posts.${post.id}`]: post })) return null
  if (breach && getHeat().level < HEAT_MAX) await setHeat({ level: getHeat().level + 1 })
  return post.id
}

// ------------------------------------------------------------------ notifications

function primeTracking () {
  for (const post of getAllPosts()) {
    knownPostIds.add(post.id)
    knownReplyCounts.set(post.id, Object.keys(post.replies ?? {}).length)
  }
  lastHeatLevel = getHeat().level
}

/** Diffs the store against what this client last saw and puts genuinely new posts/replies on this player's lock screen. */
function checkForNewActivity () {
  const myActorId = game.user.character?.id ?? null
  for (const post of getAllPosts()) {
    const isNew = !knownPostIds.has(post.id)
    knownPostIds.add(post.id)
    if (isNew && !post.deleted && post.authorUserId !== game.user.id && !game.user.isGM) {
      const name = authorOf(post).name
      phoneRef?.pushNotification({
        title: post.kind === 'news' ? L('Notify.Breaking', { name }) : L('Notify.NewPost', { name }),
        body: String(post.text ?? '').slice(0, 90),
        icon: post.kind === 'news' ? 'fa-solid fa-bolt' : 'fa-solid fa-hashtag'
      }, game.user)
    }

    const replies = Object.values(post.replies ?? {})
    const prev = knownReplyCounts.get(post.id) ?? (isNew ? 0 : replies.length)
    knownReplyCounts.set(post.id, replies.length)
    if (replies.length <= prev || !myActorId || post.authorActorId !== myActorId) continue
    for (const reply of replies.sort((a, b) => a.created - b.created).slice(prev)) {
      if (reply.authorUserId === game.user.id || reply.deleted) continue
      phoneRef?.pushNotification({
        title: L('Notify.Reply', { name: authorOf(reply).name }),
        body: String(reply.text ?? '').slice(0, 90),
        icon: 'fa-solid fa-reply'
      }, game.user)
    }
  }
}

// ------------------------------------------------------------------ hooks

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'heat', {
    scope: 'world',
    config: false,
    type: Object,
    default: { level: 0, note: '' },
    onChange: onHeatChange
  })
})

Hooks.on('updateJournalEntry', (journal) => {
  if (!journal.getFlag(MODULE_ID, STORE_MARKER)) return
  checkForNewActivity()
  refreshOpenViews()
  phoneRef?.refreshHomeScreens()
})

Hooks.on('createJournalEntry', (journal) => {
  if (!journal.getFlag(MODULE_ID, STORE_MARKER)) return
  refreshOpenViews()
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone

  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-hashtag',
    order: 25,
    color: 'linear-gradient(160deg, #ff2d6f, #5b1fa8)',
    // Listed in the GM Panel too: the GM's own phone is where outlets and
    // personas post from and where the heat meter is driven.
    adminAccess: true,
    badge: unseenCount,
    render: renderFeed
  })

  primeTracking()
  if (game.user.isGM) ensureStore()

  game.modules.get(MODULE_ID).api = {
    getHeat,
    setHeat,
    getPosts: () => getAllPosts().filter(p => !p.deleted),
    post: apiPost
  }

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Nightfeed' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(L('errors.PhoneMissing'))
  }
})
