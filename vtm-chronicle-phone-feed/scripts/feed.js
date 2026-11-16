/**
 * VtM Chronicle Suite — Phone: Nightfeed
 *
 * An in-character city social network. Every character with a phone has a
 * profile, can post, like, reply, repost/quote and follow; the GM posts as
 * any outlet or persona (a news site, a gossip account, an anonymous
 * tipster), drops Breaking news, and moderates: pin, scrub (the post
 * becomes "no longer available" for everyone but the GM) and mark as a
 * Masquerade breach.
 *
 * Fame: a table of four players can't be each other's audience, so the
 * city is. Every new post gets an "engagement wave" of likes, reposts, new
 * followers and fan comments that trickles in over a few minutes (see
 * fame.js). The GM can Boost a post (it blew up) or Flop it (the city
 * scrolled past). Follower counts climb through fame tiers, with a verified
 * check from Influencer up.
 *
 * A GM-controlled Masquerade Heat meter (0–5) sits on top of the feed and
 * tells the players how loudly the city is talking about things it
 * shouldn't. Marking a post as a breach nudges the heat up by one.
 *
 * Storage follows the suite's convention for shared, player-writable data:
 * one JournalEntry (created by a GM, default ownership OWNER) holding every
 * post and profile as flags, written by nested path so two players posting
 * at once never clobber each other. The heat meter is GM-only data, so it
 * lives in a world setting instead. Engagement waves are run only by the
 * active GM's client, so there is exactly one writer for crowd numbers.
 */

import {
  TIERS, AUTO_VERIFIED_TIER, tierIndex, nextTier, tierProgress, compact,
  WAVE_MS, planWave, boostTarget, flopTarget, planFans, ease, trendingTags
} from './fame.js'
import { forgeApi, forgeReady, writeCityReaction, writeFanComments, syncMemory, writeNpcSocial } from './forge-link.js'

const MODULE_ID = 'vtm-chronicle-phone-feed'
const STORE_MARKER = 'isFeedStore'
const CALENDAR_ID = 'vtm-chronicle-phone-calendar'
const CORE_ID = 'vtm-chronicle-core'
const MAX_LEN = 500
const BIO_LEN = 160
const HEAT_MAX = 5
const DEFAULT_IMG = 'icons/svg/mystery-man.svg'
const TICK_MS = 10 * 1000
/** Posts older than this when first seen by the GM's ticker never get a wave (e.g. posts from before fame existed). */
const WAVE_WINDOW_MS = 30 * 60 * 1000
const TEMPLATE_DIR = `modules/${MODULE_ID}/templates`

let phoneRef = null
let tickTimer = null

/** City-reaction drafts waiting to be dripped onto the feed one at a time (GM client only, lost on reload). */
const dripQueue = []
let dripTimer = null
const DRIP_MS = 2 * 60 * 1000
/** Posts with an AI fan-comment request in flight. */
const aiFanInFlight = new Set()
let aiFanWarned = false
/** Actors waiting for an AI-written Nightfeed account (GM client only). */
const socialQueue = []
let socialBusy = false
/** Forge spec name -> when we last queued it, so a batch of copies ("Thug ×5") gets one account, not five. */
const recentSpecs = new Map()

/** contentEl -> per-screen UI state (drafts, view, expanded threads), so a live re-render never loses what someone is typing. */
const openScreens = new Map()

/** What this client has already seen, so the journal-update hook can tell a new post or reply apart from an edit or a like. */
const knownPostIds = new Set()
const knownReplyCounts = new Map()
let lastHeatLevel = null
let lastTier = null
/** Until when an open feed shows the heat meter "flaring" after the heat rises. */
let heatFlareUntil = 0

const L = (key, data) => data
  ? game.i18n.format(`${MODULE_ID}.${key}`, data)
  : game.i18n.localize(`${MODULE_ID}.${key}`)

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const coreUi = () => game.modules.get(CORE_ID)?.api?.ui

// ------------------------------------------------------------------ store

function findStore () {
  return game.journal.find(j => j.getFlag(MODULE_ID, STORE_MARKER))
}

async function ensureStore () {
  const existing = findStore()
  if (existing) return existing
  if (!isActiveGM()) return null
  const journal = await JournalEntry.create({
    name: 'Nightfeed',
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
    flags: { [MODULE_ID]: { [STORE_MARKER]: true, posts: {}, profiles: {} } }
  })
  console.log(`${MODULE_ID} | Created the shared Nightfeed journal`)
  return journal
}

const isActiveGM = () => game.user.isGM && game.user.id === game.users.activeGM?.id

function getAllPosts () {
  return Object.values(findStore()?.getFlag(MODULE_ID, 'posts') ?? {})
}

function getPost (id) {
  return findStore()?.getFlag(MODULE_ID, 'posts')?.[id] ?? null
}

function getProfiles () {
  return findStore()?.getFlag(MODULE_ID, 'profiles') ?? {}
}

async function writeStore (changes, { quiet = false } = {}) {
  const store = findStore()
  if (!store) {
    if (!quiet) ui.notifications.warn(L('errors.NoStore'))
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
    coreUi()?.sound?.('alert')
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

/**
 * The profile a post or reply belongs to: an Actor id, or `p_<handle>` for
 * a GM persona. Fan comments from the simulated crowd have no profile.
 */
function profileKeyOf (entry) {
  if (!entry || entry.crowd === true) return null
  if (entry.authorActorId) return entry.authorActorId
  if (entry.persona) return `p_${slugHandle(entry.persona.handle || entry.persona.name)}`
  return null
}

/** The profile this screen acts as, for follows and "my profile". */
function myProfileKey (identity) {
  if (!identity) return null
  if (identity.actorId) return identity.actorId
  const persona = getSavedPersona()
  return persona.name ? `p_${slugHandle(persona.handle || persona.name)}` : null
}

function authorOf (entry) {
  if (entry.persona) {
    const name = entry.persona.name || 'Anonymous'
    const key = profileKeyOf(entry)
    return {
      key,
      name,
      handle: entry.persona.handle || slugHandle(name),
      avatar: entry.persona.avatar || null,
      initials: initialsOf(name),
      verified: !!key && isVerified(key),
      isFan: entry.crowd === true
    }
  }
  const actor = game.actors.get(entry.authorActorId)
  const name = actor?.name ?? entry.authorName ?? 'Unknown'
  const img = actor?.img
  return {
    key: entry.authorActorId,
    name,
    handle: getProfiles()[entry.authorActorId]?.handle || slugHandle(name),
    avatar: img && img !== DEFAULT_IMG ? img : null,
    initials: initialsOf(name),
    verified: isVerified(entry.authorActorId)
  }
}

function isMine (entry, identity) {
  if (!identity || entry.crowd === true) return false
  if (identity.actorId) return entry.authorActorId === identity.actorId
  return !!entry.persona && entry.authorUserId === game.user.id
}

// ------------------------------------------------------------------ profiles & fame

function realFollowerKeys (profile) {
  return Object.entries(profile?.followers ?? {}).filter(([, on]) => on).map(([key]) => key)
}

function followerCount (key) {
  const profile = getProfiles()[key]
  return Math.max(0, Math.round(profile?.crowdFollowers ?? 0)) + realFollowerKeys(profile).length
}

function isVerified (key) {
  if (!key) return false
  const flag = getProfiles()[key]?.verified
  if (flag === true || flag === false) return flag
  return tierIndex(followerCount(key)) >= AUTO_VERIFIED_TIER
}

function isFollowing (followerKey, targetKey) {
  return !!getProfiles()[targetKey]?.followers?.[followerKey]
}

function followingKeys (key) {
  if (!key) return []
  return Object.entries(getProfiles()).filter(([, p]) => p?.followers?.[key]).map(([k]) => k)
}

/** Everything a profile page shows, merged from the stored profile and the author's latest post. */
function buildProfile (key) {
  const stored = getProfiles()[key] ?? {}
  const posts = getAllPosts().filter(p => !p.deleted && profileKeyOf(p) === key)
  const latest = posts.slice().sort((a, b) => b.created - a.created)[0]
  let author
  if (key.startsWith('p_')) {
    author = latest ? authorOf(latest) : { name: stored.name || key.slice(2), handle: key.slice(2), initials: initialsOf(stored.name || key.slice(2)), avatar: null }
  } else {
    author = authorOf({ authorActorId: key, authorName: latest?.authorName })
  }
  const followers = followerCount(key)
  const tier = tierIndex(followers)
  const next = nextTier(followers)
  return {
    key,
    ...author,
    verified: isVerified(key),
    bio: stored.bio ?? '',
    banner: stored.banner ?? '',
    followers,
    followersLabel: compact(followers),
    following: followingKeys(key).length,
    postCount: posts.filter(p => !p.scrubbed).length,
    tier,
    tierLabel: L(`Fame.Tier${tier}`),
    nextLabel: next ? L('Fame.Next', { tier: L(`Fame.Tier${tier + 1}`), count: compact(next.min) }) : L('Fame.Top'),
    progress: Math.round(tierProgress(followers) * 100),
    verifiedSetting: stored.verified === true ? 'yes' : stored.verified === false ? 'no' : 'auto'
  }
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
  return esc(text).replace(/(^|\s)([#@][\w-]{1,30})/g, '$1<span class="vtm-feed-tag" data-action="tag" data-tag="$2">$2</span>')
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
      view: 'feed',
      tab: 'all',
      tag: null,
      profileKey: null,
      editingProfile: false,
      quoteOf: null,
      expanded: new Set(),
      draft: '',
      replyDrafts: {},
      breaking: false,
      image: null,
      city: { open: false, event: '', count: 4, busy: false, error: '', drafts: [] }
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
  const bio = root.querySelector('[data-field="bio"]')
  if (bio) screen.bioDraft = bio.value
  const handleField = root.querySelector('[data-field="handle"]')
  if (handleField) screen.handleDraft = handleField.value
  const followers = root.querySelector('[data-field="followers"]')
  if (followers) screen.followersDraft = followers.value
  const cityEvent = root.querySelector('[data-field="city-event"]')
  if (cityEvent) screen.city.event = cityEvent.value
  const cityCount = root.querySelector('[data-field="city-count"]')
  if (cityCount) screen.city.count = Number(cityCount.value) || 4
  for (const [field, prop] of [['city-text', 'text'], ['city-name', 'name'], ['city-handle', 'handle']]) {
    root.querySelectorAll(`[data-field="${field}"]`).forEach(el => {
      const draft = screen.city.drafts[Number(el.dataset.id)]
      if (draft) draft[prop] = el.value
    })
  }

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

/** A compact view of a reposted/quoted post. */
function buildEmbed (post, isGM) {
  if (!post || post.deleted || (post.scrubbed && !isGM)) return { missing: true }
  return {
    id: post.id,
    author: authorOf(post),
    html: richText(post.text),
    image: post.image,
    timeLabel: timeLabel(post)
  }
}

function buildPostView (post, identity, screen, isGM) {
  const hidden = post.scrubbed && !isGM
  // A scrubbed post takes its whole thread down with it for players.
  const replies = hidden
    ? []
    : Object.values(post.replies ?? {})
      .filter(r => !r.deleted)
      .sort((a, b) => a.created - b.created)
  const crowd = post.crowd ?? {}
  const realLikes = Object.values(post.likes ?? {}).filter(Boolean).length
  const realReposts = getAllPosts().filter(p => p.repostOf === post.id && !p.deleted).length
  const plainRepost = !!post.repostOf && !post.text && !post.image
  const embedPost = post.repostOf ? getPost(post.repostOf) : null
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
    plainRepost,
    embed: post.repostOf && !hidden ? buildEmbed(embedPost, isGM) : null,
    likeCount: compact(realLikes + (crowd.likes ?? 0)),
    hasLikes: realLikes + (crowd.likes ?? 0) > 0,
    liked: !!(identity && post.likes?.[identity.key]),
    repostCount: compact(realReposts + (crowd.reposts ?? 0)),
    hasReposts: realReposts + (crowd.reposts ?? 0) > 0,
    quoting: screen.quoteOf === post.id,
    isLive: !!post.crowd && !post.crowd.done,
    // Only brand-new posts slide in; the feed re-renders often while the city reacts.
    isFresh: Date.now() - (post.created ?? 0) < 4000,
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
    canRepost: !!identity && !hidden && !plainRepost,
    canDelete: isMine(post, identity) && !isGM,
    isGM
  }
}

function sortPosts (posts) {
  return posts.sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || (b.created - a.created))
}

function heatContext (screen) {
  const heat = getHeat()
  return {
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
  }
}

async function renderFeed (contentEl, context) {
  const screen = screenFor(contentEl, context)
  const focus = captureDrafts(contentEl, screen)
  const scrollTop = contentEl.scrollTop

  const isGM = game.user.isGM
  const identity = resolveIdentity(context)
  const myKey = myProfileKey(identity)
  const all = getAllPosts().filter(p => !p.deleted)

  let html
  if (screen.view === 'profile' && screen.profileKey) {
    const profile = buildProfile(screen.profileKey)
    const isMe = !!myKey && myKey === screen.profileKey
    const posts = sortPosts(all.filter(p => profileKeyOf(p) === screen.profileKey))
      .filter(p => isGM || !p.scrubbed)
    html = await foundry.applications.handlebars.renderTemplate(`${TEMPLATE_DIR}/profile.hbs`, {
      isGM,
      heat: heatContext(screen),
      profile,
      isMe,
      canFollow: !!myKey && !isMe,
      following: !!myKey && isFollowing(myKey, screen.profileKey),
      canEdit: isGM || (isMe && !!identity?.actorId),
      editing: screen.editingProfile,
      bioDraft: screen.bioDraft ?? profile.bio,
      handleDraft: screen.handleDraft ?? profile.handle,
      canEditHandle: !screen.profileKey.startsWith('p_'),
      canAi: isGM && !screen.profileKey.startsWith('p_') && forgeReady(),
      aiBusy: socialQueue.includes(screen.profileKey),
      followersDraft: screen.followersDraft ?? profile.followers,
      bioMax: BIO_LEN,
      photos: posts.filter(p => p.image && !p.scrubbed).slice(0, 12).map(p => ({ id: p.id, image: p.image })),
      posts: posts.map(p => buildPostView(p, identity, screen, isGM))
    })
  } else {
    const saved = getSavedPersona()
    const persona = screen.personaDraft ?? saved
    const followed = new Set(followingKeys(myKey))
    if (myKey) followed.add(myKey)

    let posts = all
    if (screen.tab === 'following') posts = posts.filter(p => followed.has(profileKeyOf(p)))
    if (screen.tab === 'photos') posts = posts.filter(p => p.image && (isGM || !p.scrubbed))
    if (screen.tag) {
      const tag = screen.tag.toLowerCase()
      posts = posts.filter(p => String(p.text ?? '').toLowerCase().split(/\s+/).includes(tag))
    }
    sortPosts(posts)

    const recent = all.filter(p => !p.scrubbed).sort((a, b) => b.created - a.created).slice(0, 60)
    html = await foundry.applications.handlebars.renderTemplate(`${TEMPLATE_DIR}/feed-app.hbs`, {
      isGM,
      heat: heatContext(screen),
      tabs: ['all', 'following', 'photos'].map(id => ({ id, label: L(`Tabs.${id}`), active: screen.tab === id })),
      tag: screen.tag,
      trending: trendingTags(recent),
      myKey,
      photoGrid: screen.tab === 'photos',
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
        quote: screen.quoteOf ? buildEmbed(getPost(screen.quoteOf), isGM) : null,
        me: identity?.actorId ? authorOf({ authorActorId: identity.actorId }) : null
      },
      city: isGM && identity?.persona ? cityContext(screen) : null,
      posts: posts.map(p => buildPostView(p, identity, screen, isGM)),
      emptyText: L(screen.tab === 'following' ? 'Post.EmptyFollowing' : 'Post.Empty'),
      noIdentityText: L('Composer.NoIdentity')
    })
  }

  contentEl.innerHTML = html
  contentEl.scrollTop = scrollTop
  wireFeed(contentEl, context, screen, identity)
  restoreFocus(contentEl, focus)
  markSeen(context)
}

function cityContext (screen) {
  const c = screen.city
  return {
    open: c.open,
    installed: !!forgeApi(),
    ready: forgeReady(),
    event: c.event,
    counts: [2, 3, 4, 5, 6, 8].map(n => ({ n, selected: n === c.count })),
    busy: c.busy,
    error: c.error,
    drafts: c.drafts.map((d, i) => ({ ...d, i })),
    queued: dripQueue.length
  }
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

function newPostRecord (identity) {
  return {
    id: foundry.utils.randomID(),
    authorUserId: game.user.id,
    authorActorId: identity.actorId ?? null,
    authorName: identity.actorId ? game.actors.get(identity.actorId)?.name ?? null : null,
    persona: null,
    text: '',
    image: null,
    kind: 'post',
    repostOf: null,
    created: Date.now(),
    chronicleLabel: chronicleStamp(),
    likes: {},
    replies: {},
    pinned: false,
    scrubbed: false,
    breach: false,
    deleted: false
  }
}

async function submitPost (contentEl, context, screen, identity) {
  if (!identity) return
  const root = contentEl.querySelector('.vtm-feed')
  const text = root.querySelector('[data-field="draft"]')?.value.trim() ?? ''
  if (!text && !screen.image && !screen.quoteOf) return
  if (text.length > MAX_LEN) return ui.notifications.warn(L('Composer.TooLong', { max: MAX_LEN }))

  const post = { ...newPostRecord(identity), text, image: screen.image, repostOf: screen.quoteOf ?? null }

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
  screen.quoteOf = null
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

async function saveProfile (contentEl, screen) {
  const key = screen.profileKey
  const root = contentEl.querySelector('.vtm-feed')
  if (!key || !root) return
  const changes = {}
  const bio = root.querySelector('[data-field="bio"]')
  if (bio) changes[`profiles.${key}.bio`] = bio.value.trim().slice(0, BIO_LEN)
  const handle = root.querySelector('[data-field="handle"]')
  if (handle && !key.startsWith('p_')) changes[`profiles.${key}.handle`] = handle.value.trim() ? slugHandle(handle.value) : ''
  if (game.user.isGM) {
    const followers = root.querySelector('[data-field="followers"]')
    if (followers && followers.value !== '') {
      const wanted = Math.max(0, Math.round(Number(followers.value) || 0))
      const real = realFollowerKeys(getProfiles()[key]).length
      changes[`profiles.${key}.crowdFollowers`] = Math.max(0, wanted - real)
    }
    const verified = root.querySelector('[data-field="verified"]')?.value
    // true/false force it; null clears the override back to "auto" (by tier).
    if (verified) changes[`profiles.${key}.verified`] = verified === 'yes' ? true : verified === 'no' ? false : null
  }
  screen.editingProfile = false
  screen.bioDraft = null
  screen.handleDraft = null
  screen.followersDraft = null
  await writeStore(changes)
}

function pickImage (onPick) {
  const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
  new FilePickerImpl({ type: 'image', callback: onPick }).render(true)
}

function openProfile (contentEl, context, screen, key) {
  if (!key) return
  captureDrafts(contentEl, screen)
  screen.view = 'profile'
  screen.profileKey = key
  screen.editingProfile = false
  screen.bioDraft = null
  screen.followersDraft = null
  contentEl.scrollTop = 0
  return renderFeed(contentEl, context)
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

  root.querySelectorAll('[data-field="city-breaking"]').forEach(el => el.addEventListener('change', (event) => {
    const draft = screen.city.drafts[Number(el.dataset.id)]
    if (draft) draft.breaking = event.currentTarget.checked
  }))

  root.querySelector('[data-field="heat-note"]')?.addEventListener('change', (event) => {
    screen.heatNoteDraft = null
    setHeat({ note: event.currentTarget.value.trim().slice(0, 140) })
  })

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]')
    if (!button || !root.contains(button)) return
    const { action, id } = button.dataset
    const post = id ? getPost(id) : null
    const myKey = myProfileKey(identity)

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
        if (!post.likes?.[identity.key]) coreUi()?.sound?.('tap')
        return patchPost(id, { [`likes.${identity.key}`]: !post.likes?.[identity.key] })
      case 'repost':
        if (!post || !identity) return
        captureDrafts(contentEl, screen)
        screen.quoteOf = screen.quoteOf === id ? null : id
        screen.view = 'feed'
        await renderFeed(contentEl, context)
        if (screen.quoteOf) {
          contentEl.scrollTop = 0
          contentEl.querySelector('[data-field="draft"]')?.focus()
        }
        return
      case 'cancel-quote':
        captureDrafts(contentEl, screen)
        screen.quoteOf = null
        return renderFeed(contentEl, context)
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
      case 'tab':
        captureDrafts(contentEl, screen)
        screen.tab = button.dataset.tab
        screen.view = 'feed'
        contentEl.scrollTop = 0
        return renderFeed(contentEl, context)
      case 'tag': {
        const tag = button.dataset.tag
        captureDrafts(contentEl, screen)
        if (tag?.startsWith('@')) {
          const handle = tag.slice(1).toLowerCase()
          const target = getAllPosts().find(p => !p.deleted && authorOf(p).handle === handle && profileKeyOf(p))
          if (target) return openProfile(contentEl, context, screen, profileKeyOf(target))
          return
        }
        screen.tag = screen.tag === tag?.toLowerCase() ? null : tag?.toLowerCase()
        screen.view = 'feed'
        contentEl.scrollTop = 0
        return renderFeed(contentEl, context)
      }
      case 'clear-tag':
        captureDrafts(contentEl, screen)
        screen.tag = null
        return renderFeed(contentEl, context)
      case 'profile':
        return openProfile(contentEl, context, screen, button.dataset.key)
      case 'my-profile':
        return openProfile(contentEl, context, screen, myKey)
      case 'back':
        captureDrafts(contentEl, screen)
        screen.view = 'feed'
        screen.editingProfile = false
        contentEl.scrollTop = 0
        return renderFeed(contentEl, context)
      case 'follow': {
        const target = screen.profileKey
        if (!myKey || !target || myKey === target) return
        return writeStore({ [`profiles.${target}.followers.${myKey}`]: !isFollowing(myKey, target) })
      }
      case 'edit-profile':
        captureDrafts(contentEl, screen)
        screen.editingProfile = !screen.editingProfile
        screen.bioDraft = null
        screen.followersDraft = null
        return renderFeed(contentEl, context)
      case 'save-profile':
        return saveProfile(contentEl, screen)
      case 'banner':
        if (!screen.profileKey) return
        return pickImage((path) => {
          captureDrafts(contentEl, screen)
          writeStore({ [`profiles.${screen.profileKey}.banner`]: path })
        })
      case 'ai-profile':
        if (!game.user.isGM || !screen.profileKey || screen.profileKey.startsWith('p_')) return
        queueSocial(screen.profileKey, { force: true })
        return renderFeed(contentEl, context)
      case 'remove-banner':
        if (!screen.profileKey) return
        return writeStore({ [`profiles.${screen.profileKey}.banner`]: '' })
    }

    if (!game.user.isGM) return
    if (action.startsWith('city-')) return cityAction(action, button, contentEl, context, screen)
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
      case 'boost':
        return post && boostPost(id)
      case 'flop':
        return post && flopPost(id)
      case 'breach': {
        if (!post) return
        const marking = !post.breach
        await patchPost(id, { breach: marking })
        if (marking && getHeat().level < HEAT_MAX) await setHeat({ level: getHeat().level + 1 })
      }
    }
  })
}

// ------------------------------------------------------------------ the city (Forge AI)

/** GM personas that have posted, so the AI can reuse existing outlets. */
function knownAccounts () {
  const seen = new Map()
  for (const post of getAllPosts().sort((a, b) => b.created - a.created)) {
    if (post.deleted || !post.persona || post.crowd === true) continue
    const handle = post.persona.handle || slugHandle(post.persona.name)
    if (!seen.has(handle)) seen.set(handle, { name: post.persona.name, handle })
  }
  return [...seen.values()].slice(0, 15)
}

const postDraft = draft => apiPost({
  persona: { name: draft.name, handle: draft.handle || slugHandle(draft.name) },
  text: draft.text,
  breaking: draft.breaking
})

function startDrip () {
  if (dripTimer) return
  dripTimer = setInterval(async () => {
    const next = dripQueue.shift()
    if (next) await postDraft(next).catch(err => console.error(`${MODULE_ID} | drip post failed`, err))
    if (!dripQueue.length) {
      clearInterval(dripTimer)
      dripTimer = null
    }
    refreshOpenViews()
  }, DRIP_MS)
}

async function cityAction (action, button, contentEl, context, screen) {
  const city = screen.city
  captureDrafts(contentEl, screen)
  const rerender = () => renderFeed(contentEl, context)
  switch (action) {
    case 'city-toggle':
      city.open = !city.open
      city.error = ''
      return rerender()
    case 'city-write': {
      if (!city.event.trim() || city.busy) return
      if (!forgeReady()) {
        city.error = L('City.NotReady')
        return rerender()
      }
      city.busy = true
      city.error = ''
      await rerender()
      try {
        const heat = getHeat()
        const drafts = await writeCityReaction(city.event, {
          count: city.count,
          accounts: knownAccounts(),
          heat: { ...heat, tier: L(`Heat.Tier${heat.level}`) }
        })
        city.drafts = drafts.map(d => ({ ...d, handle: slugHandle(d.handle || d.name) }))
        if (!drafts.length) city.error = L('City.Empty')
      } catch (err) {
        console.error(`${MODULE_ID} | city reaction failed`, err)
        city.error = err.message
      }
      city.busy = false
      return rerender()
    }
    case 'city-remove':
      city.drafts.splice(Number(button.dataset.id), 1)
      return rerender()
    case 'city-clear':
      city.drafts = []
      return rerender()
    case 'city-post-all': {
      const drafts = city.drafts.filter(d => d.text?.trim())
      city.drafts = []
      for (const draft of drafts) await postDraft(draft)
      return rerender()
    }
    case 'city-drip': {
      const drafts = city.drafts.filter(d => d.text?.trim())
      if (!drafts.length) return
      city.drafts = []
      await postDraft(drafts.shift())
      dripQueue.push(...drafts)
      if (dripQueue.length) startDrip()
      ui.notifications.info(L('City.Dripping', { count: dripQueue.length }))
      return rerender()
    }
    case 'city-stop-drip':
      dripQueue.length = 0
      if (dripTimer) clearInterval(dripTimer)
      dripTimer = null
      return rerender()
    case 'city-memory': {
      if (city.busy) return
      city.busy = true
      city.error = ''
      await rerender()
      try {
        const title = await syncMemory(memoryDigest(), { useAi: forgeReady() })
        ui.notifications.info(L('City.MemorySaved', { title }))
      } catch (err) {
        console.error(`${MODULE_ID} | memory sync failed`, err)
        city.error = err.message
      }
      city.busy = false
      return rerender()
    }
  }
}

/** A plain-text digest of what matters on the feed, for the Chronicle Memory. */
function memoryDigest () {
  const lines = []
  const heat = getHeat()
  lines.push(`Masquerade heat: ${heat.level}/5 (${L(`Heat.Tier${heat.level}`)})${heat.note ? `: ${heat.note}` : ''}`)

  const keys = new Set([...Object.keys(getProfiles()), ...getAllPosts().map(profileKeyOf).filter(Boolean)])
  const accounts = [...keys].map(k => buildProfile(k)).filter(p => p.followers > 0 || p.postCount > 0)
    .sort((a, b) => b.followers - a.followers).slice(0, 12)
  if (accounts.length) {
    lines.push('', 'Accounts:')
    for (const a of accounts) lines.push(`- ${a.name} (@${a.handle}): ${a.followersLabel} followers, ${a.tierLabel}${a.verified ? ', verified' : ''}${a.bio ? `. Bio: ${a.bio}` : ''}`)
  }

  const engagement = p => Object.values(p.likes ?? {}).filter(Boolean).length + (p.crowd?.likes ?? 0)
  const posts = getAllPosts().filter(p => !p.deleted && !p.scrubbed && p.text)
  const notable = posts
    .map(p => ({ p, score: engagement(p) + (p.pinned ? 1e6 : 0) + (p.breach ? 5e5 : 0) + (p.kind === 'news' ? 1e4 : 0) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 25)
    .map(({ p }) => p)
    .sort((a, b) => a.created - b.created)
  if (notable.length) {
    lines.push('', 'Notable posts (oldest first):')
    for (const p of notable) {
      const tags = [p.kind === 'news' && 'breaking', p.pinned && 'pinned', p.breach && 'Masquerade breach (GM only)'].filter(Boolean)
      lines.push(`- ${tags.length ? `[${tags.join(', ')}] ` : ''}${authorOf(p).name}${p.chronicleLabel ? `, ${p.chronicleLabel}` : ''}: "${String(p.text).slice(0, 240)}" (${compact(engagement(p))} likes)`)
    }
  }
  return lines.join('\n')
}

/** Rewrites a wave's not-yet-posted fan comments with lines written for that post. Fire and forget. */
async function aiFanPass (postId) {
  if (!game.settings.get(MODULE_ID, 'aiFans') || !forgeReady()) return
  if (aiFanInFlight.has(postId) || aiFanInFlight.size >= 2) return
  const post = getPost(postId)
  const pending = (post?.crowd?.fans ?? []).filter(f => !f.posted)
  if (!pending.length) return
  aiFanInFlight.add(postId)
  try {
    const key = profileKeyOf(post)
    const lines = await writeFanComments({
      authorName: authorOf(post).name,
      text: post.text,
      hasImage: !!post.image,
      isNews: post.kind === 'news',
      followers: compact(key ? followerCount(key) : 0)
    }, pending.length)
    if (!lines.length) return
    // Re-read: the wave may have moved on while the AI was writing.
    const fresh = getPost(postId)?.crowd?.fans
    if (!fresh) return
    let i = 0
    const updated = fresh.map(f => (!f.posted && i < lines.length) ? { ...f, text: lines[i++] } : f)
    await writeStore({ [`posts.${postId}.crowd.fans`]: updated }, { quiet: true })
  } catch (err) {
    if (!aiFanWarned) console.warn(`${MODULE_ID} | AI fan comments failed; using built-in lines`, err)
    aiFanWarned = true
  } finally {
    aiFanInFlight.delete(postId)
  }
}

/** What we can tell the AI about an Actor: Forge's own spec when it made them, otherwise the basics. */
function npcBrief (actor) {
  const flags = actor.flags?.['vtm-chronicle-forge'] ?? {}
  const spec = flags.spec ?? {}
  const sheet = flags.sheet ?? {}
  const strip = html => String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  return {
    name: actor.name,
    title: spec.title ?? sheet.title ?? '',
    type: spec.spcType ?? sheet.charType ?? actor.type ?? '',
    clan: spec.vampire?.clan ?? sheet.clan ?? '',
    summary: spec.summary ?? sheet.summary ?? '',
    concept: spec.bio?.concept ?? sheet.concept ?? '',
    personality: spec.bio?.personality ?? '',
    appearance: spec.bio?.appearance ?? '',
    ambition: spec.bio?.ambition ?? '',
    // Deliberately not secrets or history: the result is a public profile.
    notes: spec.summary ? '' : strip(actor.system?.description ?? actor.system?.biography).slice(0, 600)
  }
}

function queueSocial (actorId, { force = false } = {}) {
  if (!isActiveGM() || !forgeReady()) return
  if (socialQueue.includes(actorId)) return
  if (!force && getProfiles()[actorId]?.social) return
  socialQueue.push(actorId)
  runSocialQueue()
}

async function runSocialQueue () {
  if (socialBusy) return
  socialBusy = true
  try {
    while (socialQueue.length) {
      const actorId = socialQueue[0]
      const actor = game.actors.get(actorId)
      if (actor) {
        try {
          const social = await writeNpcSocial(npcBrief(actor))
          const real = realFollowerKeys(getProfiles()[actorId]).length
          await writeStore(social.hasAccount
            ? {
                [`profiles.${actorId}.social`]: 'forge',
                [`profiles.${actorId}.bio`]: social.bio,
                [`profiles.${actorId}.handle`]: social.handle,
                [`profiles.${actorId}.crowdFollowers`]: Math.max(0, social.followers - real)
              }
            : { [`profiles.${actorId}.social`]: 'none' }, { quiet: true })
          ui.notifications.info(social.hasAccount
            ? L('Npc.Created', { name: actor.name, handle: social.handle || slugHandle(actor.name), count: compact(social.followers) })
            : L('Npc.NoAccount', { name: actor.name }))
        } catch (err) {
          console.error(`${MODULE_ID} | NPC account for ${actor.name} failed`, err)
          ui.notifications.warn(L('Npc.Failed', { name: actor.name }))
        }
      }
      socialQueue.shift()
      refreshOpenViews()
    }
  } finally {
    socialBusy = false
  }
}

/** Forge just made an SPC or character: give them a Nightfeed account (once per batch of copies). */
function onActorCreated (actor) {
  if (!isActiveGM() || !game.settings.get(MODULE_ID, 'npcSocials')) return
  const flags = actor.flags?.['vtm-chronicle-forge']
  if (!flags?.generated || !['spc', 'profile'].includes(flags.kind)) return
  const batchKey = `${flags.kind}:${flags.spec?.name ?? flags.sheet?.name ?? actor.name}`
  const last = recentSpecs.get(batchKey) ?? 0
  recentSpecs.set(batchKey, Date.now())
  if (Date.now() - last < 60 * 1000) return
  queueSocial(actor.id)
}

// ------------------------------------------------------------------ the city (engagement waves)

const growth = () => Number(game.settings.get(MODULE_ID, 'growth')) || 1
const fansOn = () => !!game.settings.get(MODULE_ID, 'fanComments')

function crowdNow (crowd) {
  return { likes: crowd?.likes ?? 0, reposts: crowd?.reposts ?? 0, followers: crowd?.followers ?? 0 }
}

/** Starts (or restarts, for a Boost) a post's wave from wherever its numbers are now. */
function waveRecord (post, target, duration, extraFans = true) {
  const current = crowdNow(post.crowd)
  const fans = extraFans && fansOn() && !post.repostOf
    ? planFans(post, Math.max(0, target.likes - current.likes))
    : []
  return {
    ...current,
    base: current,
    target,
    start: Date.now(),
    duration,
    fans,
    done: false
  }
}

async function boostPost (id) {
  const post = getPost(id)
  if (!post) return
  const key = profileKeyOf(post)
  const current = crowdNow(post.crowd)
  const target = boostTarget(current, key ? followerCount(key) : 0)
  await writeStore({ [`posts.${id}.crowd`]: waveRecord(post, target, WAVE_MS.boost) })
  aiFanPass(id)
  ui.notifications.info(L('Gm.Boosted', { likes: compact(target.likes) }))
}

async function flopPost (id) {
  const post = getPost(id)
  if (!post) return
  await writeStore({ [`posts.${id}.crowd`]: waveRecord(post, flopTarget(crowdNow(post.crowd)), WAVE_MS.flop, false) })
}

/**
 * Runs on the active GM's client only. Starts a wave for every new post,
 * and moves every running wave forward, all in one store update.
 */
async function crowdTick () {
  if (!isActiveGM() || !findStore()) return
  const now = Date.now()
  const changes = {}
  const followerDelta = new Map()
  const newWaves = []

  for (const post of getAllPosts()) {
    if (post.deleted) continue
    const key = profileKeyOf(post)

    if (!post.crowd) {
      if (now - (post.created ?? 0) > WAVE_WINDOW_MS || post.scrubbed) continue
      const target = planWave(post, key ? followerCount(key) : 0, growth())
      const duration = WAVE_MS.min + Math.random() * (WAVE_MS.max - WAVE_MS.min)
      changes[`posts.${post.id}.crowd`] = waveRecord({ ...post, crowd: null }, target, duration)
      if (changes[`posts.${post.id}.crowd`].fans.length) newWaves.push(post.id)
      // A quote or repost sends some of the reposter's audience to the original.
      if (post.repostOf) {
        const original = getPost(post.repostOf)
        if (original?.crowd && !original.deleted) {
          const bump = Math.round(target.likes * 0.3)
          if (original.crowd.done) {
            changes[`posts.${original.id}.crowd.likes`] = (original.crowd.likes ?? 0) + bump
          } else {
            changes[`posts.${original.id}.crowd.target.likes`] = (original.crowd.target?.likes ?? 0) + bump
          }
        }
      }
      continue
    }

    const crowd = post.crowd
    if (crowd.done) continue
    if (post.scrubbed) {
      changes[`posts.${post.id}.crowd.done`] = true
      continue
    }
    const fraction = Math.min(1, (now - crowd.start) / Math.max(1, crowd.duration))
    const f = ease(fraction)
    const base = crowd.base ?? { likes: 0, reposts: 0, followers: 0 }
    const target = crowd.target ?? base
    const next = {
      likes: Math.round(base.likes + (target.likes - base.likes) * f),
      reposts: Math.round(base.reposts + (target.reposts - base.reposts) * f),
      followers: Math.round(base.followers + (target.followers - base.followers) * f)
    }
    if (next.likes !== crowd.likes) changes[`posts.${post.id}.crowd.likes`] = next.likes
    if (next.reposts !== crowd.reposts) changes[`posts.${post.id}.crowd.reposts`] = next.reposts
    if (next.followers !== crowd.followers) {
      changes[`posts.${post.id}.crowd.followers`] = next.followers
      if (key) followerDelta.set(key, (followerDelta.get(key) ?? 0) + (next.followers - (crowd.followers ?? 0)))
    }

    const fans = crowd.fans ?? []
    let fansLanded = false
    for (const fan of fans) {
      if (fan.posted || fan.at > fraction) continue
      fansLanded = true
      const replyId = foundry.utils.randomID()
      changes[`posts.${post.id}.replies.${replyId}`] = {
        id: replyId,
        authorUserId: null,
        authorActorId: null,
        authorName: null,
        persona: { name: fan.handle, handle: fan.handle, avatar: '' },
        crowd: true,
        text: fan.text,
        created: now,
        chronicleLabel: chronicleStamp(),
        deleted: false
      }
    }
    if (fansLanded) changes[`posts.${post.id}.crowd.fans`] = fans.map(fan => fan.at <= fraction ? { ...fan, posted: true } : fan)

    if (fraction >= 1) changes[`posts.${post.id}.crowd.done`] = true
  }

  const profiles = getProfiles()
  for (const [key, delta] of followerDelta) {
    if (!delta) continue
    changes[`profiles.${key}.crowdFollowers`] = Math.max(0, (profiles[key]?.crowdFollowers ?? 0) + delta)
  }

  if (Object.keys(changes).length) await writeStore(changes, { quiet: true })
  for (const id of newWaves) aiFanPass(id)
}

function startTicker () {
  if (tickTimer) clearInterval(tickTimer)
  tickTimer = setInterval(() => {
    crowdTick().catch(err => console.error(`${MODULE_ID} | crowd tick failed`, err))
  }, TICK_MS)
}

// ------------------------------------------------------------------ api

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
    ...newPostRecord({ actorId: actor?.id ?? null }),
    persona: actor ? null : { name, handle: slugHandle(persona?.handle || name), avatar: persona?.avatar ?? '' },
    text,
    image,
    kind: breaking && !actor ? 'news' : 'post',
    breach: !!breach
  }
  knownPostIds.add(post.id)
  if (!await writeStore({ [`posts.${post.id}`]: post })) return null
  if (breach && getHeat().level < HEAT_MAX) await setHeat({ level: getHeat().level + 1 })
  return post.id
}

/** GM: set a profile's total follower count (Actor id, or `p_<handle>` for a persona). */
async function setFollowers (key, total) {
  if (!game.user.isGM) throw new Error(`${MODULE_ID} | api.setFollowers() is GM-only`)
  const real = realFollowerKeys(getProfiles()[key]).length
  return writeStore({ [`profiles.${key}.crowdFollowers`]: Math.max(0, Math.round(total) - real) })
}

// ------------------------------------------------------------------ notifications

function primeTracking () {
  for (const post of getAllPosts()) {
    knownPostIds.add(post.id)
    knownReplyCounts.set(post.id, Object.keys(post.replies ?? {}).length)
  }
  lastHeatLevel = getHeat().level
  const myActorId = game.user.character?.id
  lastTier = myActorId ? tierIndex(followerCount(myActorId)) : null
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
    // Only real people's replies notify; fan comments would flood the lock screen.
    for (const reply of replies.sort((a, b) => a.created - b.created).slice(prev)) {
      if (reply.authorUserId === game.user.id || reply.deleted || reply.crowd === true) continue
      phoneRef?.pushNotification({
        title: L('Notify.Reply', { name: authorOf(reply).name }),
        body: String(reply.text ?? '').slice(0, 90),
        icon: 'fa-solid fa-reply'
      }, game.user)
    }
  }

  // Fame milestones for this player's own character.
  if (myActorId && !game.user.isGM) {
    const followers = followerCount(myActorId)
    const tier = tierIndex(followers)
    if (lastTier !== null && tier > lastTier) {
      phoneRef?.pushNotification({
        title: L('Fame.NotifyTitle', { tier: L(`Fame.Tier${tier}`) }),
        body: L('Fame.NotifyBody', { count: compact(followers) }),
        icon: tier >= AUTO_VERIFIED_TIER ? 'fa-solid fa-circle-check' : 'fa-solid fa-star'
      }, game.user)
      coreUi()?.sound?.('success')
    }
    lastTier = tier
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

  game.settings.register(MODULE_ID, 'growth', {
    name: `${MODULE_ID}.Settings.Growth.Name`,
    hint: `${MODULE_ID}.Settings.Growth.Hint`,
    scope: 'world',
    config: true,
    type: String,
    choices: {
      0.5: `${MODULE_ID}.Settings.Growth.Slow`,
      1: `${MODULE_ID}.Settings.Growth.Normal`,
      2: `${MODULE_ID}.Settings.Growth.Fast`,
      4: `${MODULE_ID}.Settings.Growth.Wild`
    },
    default: '1'
  })

  game.settings.register(MODULE_ID, 'npcSocials', {
    name: `${MODULE_ID}.Settings.NpcSocials.Name`,
    hint: `${MODULE_ID}.Settings.NpcSocials.Hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  })

  game.settings.register(MODULE_ID, 'aiFans', {
    name: `${MODULE_ID}.Settings.AiFans.Name`,
    hint: `${MODULE_ID}.Settings.AiFans.Hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  })

  game.settings.register(MODULE_ID, 'fanComments', {
    name: `${MODULE_ID}.Settings.FanComments.Name`,
    hint: `${MODULE_ID}.Settings.FanComments.Hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  })

  const load = foundry.applications?.handlebars?.loadTemplates ?? globalThis.loadTemplates
  load({ 'vtm-feed-post': `${TEMPLATE_DIR}/post.hbs`, 'vtm-feed-heat': `${TEMPLATE_DIR}/heat.hbs` })
})

Hooks.on('updateJournalEntry', (journal) => {
  if (!journal.getFlag(MODULE_ID, STORE_MARKER)) return
  checkForNewActivity()
  refreshOpenViews()
  phoneRef?.refreshHomeScreens()
})

Hooks.on('createActor', (actor) => onActorCreated(actor))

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
  // Every GM client runs the ticker; crowdTick() itself only acts on the
  // active GM, so a GM handover just works.
  if (game.user.isGM) startTicker()

  game.modules.get(MODULE_ID).api = {
    getHeat,
    setHeat,
    getPosts: () => getAllPosts().filter(p => !p.deleted),
    post: apiPost,
    getProfile: key => buildProfile(key),
    setFollowers,
    boost: boostPost,
    /** GM: have the AI write (or rewrite) a Nightfeed account for this Actor. */
    writeSocial: actorId => queueSocial(actorId, { force: true }),
    flop: flopPost,
    TIERS
  }

  game.modules.get(CORE_ID)?.api?.registerModule(MODULE_ID, { title: 'Phone: Nightfeed' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(L('errors.PhoneMissing'))
  }
})
