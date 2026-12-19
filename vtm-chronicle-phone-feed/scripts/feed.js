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
import { forgeApi, forgeReady, writeCityFeed, writeAccountFromImage, writeCityReaction, writeFanComments, syncMemory, writeNpcSocial, writeHistory, writeSetupPlan, writeLiveChat, writeDmReplies, writeDeal, writeExposure, writeReaction, writeHunterPost, writeXRewrite, readPostScreenshot } from './forge-link.js'
import { planReactions, reactLine, replyDelayMs, mentions, threadLines, placeSlug, matchPin, nearCity, usualPlaces, HUNTER_STAGES, hunterDelay, hunterPersona, hunterText, reelSeconds, clock, REEL_REACH, REEL_VIEWS, REEL_EXPOSURE } from './social.js'
import { HISTORY_SIZES, normalizeSetup, setupIsExplicit, photoStyle, planHistory, fallbackHistory, shortAge, plural } from './history.js'
import { openSetupWindow, addSheetButton } from './setup-ui.js'
import { normalizePlan, readNotes, mergePlans, historyCountFor, historyLines, peopleLines, placeTweets, castSpread, repliesFor, tweetNumbers, castForNewTweet, castLine, describeCast, inRange, usualCount, usualFor, respreadPosts, renumberByKind, readKinds, MAX_LIVE_REPLIES } from './setup-plan.js'
import { PromptEditor, openPromptEditor } from './prompt-editor.js'
import { BADGES, earnedBadges, weekStats, DAY_MS } from './insights.js'
import { planDeal, dealPitch, money, EXPOSURE, exposureText, breachHeat, liveLine, liveAudience, pick } from './city-life.js'
import { fanHandle, fanCount } from './fame.js'
import { TOPICS, buildCrowd, pickCommenters, lineFor, describe as describeMember, initialsOf as crowdInitials, hashString, PERSONAS, personaMix, picQuery } from './crowd.js'
import { CAST, thirstTrap, gossipPost, blindItem, THIRSTY_LINES } from './after-dark.js'
import { VOICES, VOICE_IDS, mergeRoster, normalizeAccount, pickAccount, voicePost, planTimes, settledNumbers, slug as citySlug } from './city-voices.js'
import { CityManager } from './city-manager.js'
import { seededCityFollows, defaultCrowdFollowing, crowdFollowSample } from './follows.js'
import { registerXQueueSetting, makeXQueue, findHelper as findScoutHelper } from './x-queue.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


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
const MAX_IMAGES = 4
const POLL_MS = 24 * 60 * 60 * 1000
const STORY_MS = 24 * 60 * 60 * 1000
const STORY_SHOW_MS = 6000
const DM_LEN = 1000
/** A live stream nobody ended is closed after this long. */
const LIVE_MAX_MS = 4 * 60 * 60 * 1000
/** At least this long between two brand offers to the same account. */
const DEAL_GAP_MS = 45 * 60 * 1000

let phoneRef = null
let tickTimer = null

/** City-reaction drafts waiting to be dripped onto the feed one at a time (GM client only, lost on reload). */
const dripQueue = []
let dripTimer = null
/** Nightfeed 0.11: when the After Dark cast posts next (active GM only). */
let pulseAt = null
let lastDueScan = Date.now()
let lastCityPing = 0
/** The last few built-in lines each city account posted, so it doesn't repeat itself. */
const recentLines = new Map()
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
/** postId -> until when its double-tap heart is showing. */
const bursts = new Map()
/** contentEl -> the timer that advances an open story. */
const storyTimers = new Map()
let pendingImageOpen = null
/** threadId -> message count, liveId seen, so new DMs and lives can notify. */
const knownMsgCounts = new Map()
const knownLiveIds = new Set()
let lastWatchLevel = null

const L = (key, data) => data
  ? game.i18n.format(`${MODULE_ID}.${key}`, data)
  : game.i18n.localize(`${MODULE_ID}.${key}`)

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

/** AI writes brand deals and exposure posts (GM client with the Forge set up). */
const aiCityOn = () => !!game.settings.get(MODULE_ID, 'aiCity') && forgeReady()
const SOCKET = `module.${MODULE_ID}`
/** threadId -> { from, until }: who is typing in which chat (from other clients). */
const typingIn = new Map()
let lastTypingPing = 0

/** An account's latest posts, as bullet lines for an AI prompt. */
function recentPostsText (key, n = 4) {
  const posts = getAllPosts().filter(p => !p.deleted && !p.scrubbed && p.text && profileKeyOf(p) === key).sort((a, b) => b.created - a.created).slice(0, n)
  return posts.length ? posts.map(p => `- "${String(p.text).slice(0, 200)}"`).join('\n') : '(no posts yet)'
}

const heatLine = () => `${getHeat().level} (${L(`Heat.Tier${getHeat().level}`)})${getHeat().note ? `, "${getHeat().note}"` : ''}`

// ------------------------------------------------------------------ draft memory (this browser only)

const draftKey = () => `${MODULE_ID}.drafts.${game.user.id}`

function loadDrafts () {
  try {
    return JSON.parse(localStorage.getItem(draftKey()) ?? '{}') ?? {}
  } catch (err) {
    return {}
  }
}

function saveDrafts (screen) {
  try {
    const stored = loadDrafts()
    const c = screen.compose
    stored.compose = (c.text || c.images.length || c.location) && !c.quoteOf
      ? { text: c.text, images: c.images, location: c.location, showLocation: c.showLocation }
      : null
    stored.dm = stored.dm ?? {}
    if (screen.threadId) {
      if (screen.dmDraft) stored.dm[screen.threadId] = screen.dmDraft
      else delete stored.dm[screen.threadId]
    }
    localStorage.setItem(draftKey(), JSON.stringify(stored))
  } catch (err) { /* private window or storage off: drafts just aren't remembered */ }
}

const savedDmDraft = threadId => loadDrafts().dm?.[threadId] ?? ''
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

function getAllPostsRaw () {
  return Object.values(findStore()?.getFlag(MODULE_ID, 'posts') ?? {})
}

/** Nightfeed 0.13: a scheduled post stays out of sight (for the GM too) until its time comes. */
function getAllPosts () {
  const now = Date.now()
  return getAllPostsRaw().filter(p => !(p.scheduled && (p.created ?? 0) > now))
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

// ------------------------------------------------------------------ the city crowd (0.15)

const CROWD_DEFAULT = { seed: 0, count: 400, removed: {}, edits: {} }
function hashTag (text) {
  let h = 2166136261
  for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}

/** 0.16: the Twitter look (the default) or the original photo-app look. */
function xLook () {
  try { return game.settings.get(MODULE_ID, 'look') !== 'photo' } catch { return true }
}

/** 0.16.1: in the Twitter look, player-facing words become Twitter's (Tweet, Retweet, "Show 3 Tweets").
 *  The overrides live in lang XWords and are merged over the module's strings once; the look needs a reload. */
function applyTwitterWords () {
  if (!xLook()) return
  const t = game.i18n?.translations?.[MODULE_ID]
  if (!t?.XWords || t._xApplied) return
  const merge = (dst, src) => {
    for (const [k, v] of Object.entries(src)) {
      if (v && typeof v === 'object') { if (dst[k] && typeof dst[k] === 'object') merge(dst[k], v) } else if (k in dst) dst[k] = v
    }
  }
  merge(t, t.XWords)
  t._xApplied = true
}
const appLabel = () => L(xLook() ? 'AppLabelX' : 'AppLabel')

function crowdState () {
  try { return { ...CROWD_DEFAULT, ...(game.settings.get(MODULE_ID, 'cityCrowd') ?? {}) } } catch { return { ...CROWD_DEFAULT } }
}
let crowdIndex = { list: null, byId: new Map() }
/** Everyone in the city crowd. The same on every client (built from a seed). */
function getCrowd () {
  const s = crowdState()
  const list = buildCrowd({ ...s, seed: s.seed || 1 })
  if (crowdIndex.list !== list) crowdIndex = { list, byId: new Map(list.map(m => [m.id, m])) }
  return list
}
const crowdMember = id => id ? (getCrowd(), crowdIndex.byId.get(id)) ?? null : null
const hueOf = s => hashString(s) % 360

async function saveCrowd (patch) {
  const next = { ...crowdState(), ...patch }
  await game.settings.set(MODULE_ID, 'cityCrowd', next)
  return next
}

/** When each crowd member last commented anywhere (last four days), so nobody shows up everywhere at once. */
function recentCommenters () {
  const since = Date.now() - 4 * DAY_MS
  const recent = new Map()
  const note = (id, at) => { if (id && at > (recent.get(id) ?? 0)) recent.set(id, at) }
  for (const p of getAllPosts()) {
    if ((p.created ?? 0) < since - DAY_MS) continue
    for (const r of Object.values(p.replies ?? {})) if (r.crowdId && r.created > since) note(r.crowdId, r.created)
    for (const f of p.crowd?.fans ?? []) if (f.crowdId && !f.posted) note(f.crowdId, Date.now())
  }
  for (const l of getLives()) for (const c of Object.values(l.chat ?? {})) if (c.crowdId && c.created > since) note(c.crowdId, c.created)
  return recent
}

/** Crowd members who would comment on this post, people already on it left out. */
function crowdFor (post, count, { mood = '', text = null } = {}) {
  const already = new Set([
    ...Object.values(post?.replies ?? {}).map(r => r.crowdId).filter(Boolean),
    ...(post?.crowd?.fans ?? []).map(f => f.crowdId).filter(Boolean)
  ])
  return pickCommenters(getCrowd(), {
    count,
    text: text ?? `${post?.text ?? ''} ${post?.location ?? ''} ${post?.reel?.desc ?? ''}`,
    news: post?.kind === 'news',
    mood,
    recent: recentCommenters(),
    already
  })
}

/** A stored reply from a crowd member. */
function crowdReply (member, text, created, extra = {}) {
  const id = foundry.utils.randomID()
  return {
    id,
    authorUserId: null,
    authorActorId: null,
    authorName: null,
    persona: { name: member?.name ?? 'someone', handle: member?.handle ?? fanHandle(), avatar: member?.img ?? '' },
    crowd: true,
    ...(member ? { crowdId: member.id } : {}),
    text,
    created,
    chronicleLabel: created >= Date.now() - 60000 ? chronicleStamp() : chronicleStampAt(created),
    deleted: false,
    ...extra
  }
}

/**
 * Fan comments for a wave: who, what and when (0-1 through the wave).
 * 0.18: on an account set up with a note, the people it names reply as often as it says, and the
 * number of replies follows the note (any past MAX_LIVE_REPLIES are added to the count at the end).
 */
function planCrowdFans (post, likes, { thirsty = false, plan = null, crowdOn = true } = {}) {
  const cast = plan && !post.history ? castForNewTweet(plan) : []
  // 0.20.2: with usual numbers by kind of post, the replies follow this tweet's likes
  const wanted = plan?.kinds?.length ? usualFor(post, plan, Math.random, { likes: Math.max(0, likes) }).replies : plan?.replies ? usualCount(plan.replies) : null
  let count = wanted !== null ? Math.max(0, Math.min(MAX_LIVE_REPLIES, wanted) - cast.length) : (crowdOn ? fanCount(likes) : 0)
  const extra = wanted !== null ? Math.max(0, wanted - cast.length - count) : 0
  const members = count ? crowdFor(post, count, { mood: thirsty ? 'thirsty' : '' }) : []
  const used = new Set()
  const at = () => Number((0.1 + Math.random() * 0.85).toFixed(2))
  const fans = members.map(m => {
    let text = lineFor(m, { text: post.text ?? '', news: post.kind === 'news', used })
    if (thirsty && m.persona === 'thirsty' && Math.random() < 0.6) text = pick(THIRSTY_LINES)
    return { at: at(), crowdId: m.id, handle: m.handle, text, posted: false }
  })
  for (const p of cast) fans.push({ at: at(), cast: p.handle, name: p.name, handle: p.handle, text: castLine(p, Math.floor(Math.random() * 8)), posted: false })
  fans.sort((a, b) => a.at - b.at)
  if (extra) fans.extra = extra
  return fans
}

/** What a crowd comment, chat line or post shows for its author. */
function crowdAuthor (entry) {
  const m = crowdMember(entry.crowdId)
  const handle = m?.handle ?? entry.persona?.handle ?? entry.handle ?? 'someone'
  const name = m?.name ?? entry.persona?.name ?? handle
  return {
    key: null,
    crowdId: m ? m.id : null,
    name,
    handle,
    avatar: m?.img || entry.persona?.avatar || null,
    initials: crowdInitials(m ? name : handle),
    hue: m?.hue ?? hueOf(handle),
    verified: false,
    isFan: true
  }
}

/**
 * 0.20.3: every real account by its handle: characters (their Twitter handle, the handle their setup note
 * gave, or their name) and the city's accounts. Poorly: a reply written as "@icarusburns" should be
 * Icarus's own account, picture and profile, not a stranger with initials. Rebuilt at most once a second.
 */
let handleIndex = { at: 0, map: new Map() }
function accountKeyForHandle (handle) {
  const h = slugHandle(handle)
  if (!handle || h === 'anon') return null
  if (Date.now() - handleIndex.at > 1000) {
    const map = new Map()
    const profiles = getProfiles()
    for (const [key, prof] of Object.entries(profiles)) {
      if (key.startsWith('p_')) { if (prof?.city || prof?.name) map.set(slugHandle(prof.handle || key.slice(2)), key); continue }
      const actor = game.actors?.get(key)
      if (!actor || prof?.social === 'none') continue
      for (const name of [prof?.setupPlan?.handle, slugHandle(actor.name)]) if (name && !map.has(slugHandle(name))) map.set(slugHandle(name), key)
    }
    // Characters without a profile yet, by name
    for (const actor of game.actors ?? []) {
      const h2 = slugHandle(actor.name)
      if (!map.has(h2) && profiles[actor.id]?.social !== 'none' && !actor.flags?.['vtm-chronicle-core']?.keptOut) map.set(h2, actor.id)
    }
    // A character's own Twitter handle wins over anyone else's name
    for (const [key, prof] of Object.entries(profiles)) if (!key.startsWith('p_') && prof?.handle && game.actors?.get(key)) map.set(slugHandle(prof.handle), key)
    try { for (const acc of getRoster()) if (acc?.handle && !map.has(slugHandle(acc.handle))) map.set(slugHandle(acc.handle), `p_${acc.handle}`) } catch (err) { /* roster not ready */ }
    handleIndex = { at: Date.now(), map }
  }
  return handleIndex.map.get(h) ?? null
}

function authorOf (entry) {
  // 0.20.3: a reply or post under a handle that belongs to a real account shows (and opens) that account
  if (!entry.authorActorId) {
    const handle = entry.persona?.handle ?? (entry.crowdId ? null : entry.handle)
    const key = handle ? accountKeyForHandle(handle) : null
    // (a GM persona's own post keeps its own page; only a stranger's reply is moved onto a city account)
    if (key && key !== profileKeyOf(entry) && (!key.startsWith('p_') || entry.crowd === true)) {
      return key.startsWith('p_') ? { ...accountOf(key), isFan: false, crowdId: null } : authorOf({ authorActorId: key })
    }
  }
  if (entry.crowd === true && (entry.crowdId || entry.persona || entry.handle)) return crowdAuthor(entry)
  if (entry.persona) {
    const key = profileKeyOf(entry)
    // 0.13: a city account's name and picture live on its profile, so editing them updates every post.
    const stored = key && entry.crowd !== true ? getProfiles()[key] : null
    const name = (stored?.city && stored.name) || entry.persona.name || 'Anonymous'
    return {
      key,
      name,
      handle: entry.persona.handle || slugHandle(name),
      avatar: stored?.pfp || (stored?.city && stored.avatar) || entry.persona.avatar || null,
      initials: initialsOf(name),
      verified: !!key && isVerified(key),
      isFan: entry.crowd === true
    }
  }
  const actor = game.actors.get(entry.authorActorId)
  const name = actor?.name ?? entry.authorName ?? 'Unknown'
  // Phone 0.28+: their default Mind's Theater portrait, if they have one.
  // 0.13.3: a Nightfeed profile picture set on the profile wins over the sheet portrait
  const own = getProfiles()[entry.authorActorId]
  const img = own?.pfp || (actor && phoneRef?.portraitOf?.(actor)) || actor?.img
  return {
    key: entry.authorActorId,
    name,
    handle: own?.handle || slugHandle(name),
    avatar: img && img !== DEFAULT_IMG ? img : null,
    initials: initialsOf(name),
    verified: isVerified(entry.authorActorId)
  }
}

/** 0.13.3: who may change a profile's picture and banner: the GM, or a player on their own character's account. */
function canEditProfile (key, identity) {
  return !!game.user.isGM || (!!identity?.actorId && identity.actorId === key)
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
  // 0.20.0: a city account that hasn't posted yet still has its roster audience.
  const crowd = profile?.crowdFollowers ?? (key?.startsWith('p_') ? cityOfKey(key)?.followers : 0) ?? 0
  return Math.max(0, Math.round(crowd)) + realFollowerKeys(profile).length
}

function isVerified (key) {
  if (!key) return false
  const flag = getProfiles()[key]?.verified
  if (flag === true || flag === false) return flag
  return tierIndex(followerCount(key)) >= AUTO_VERIFIED_TIER
}

// 0.20.0: every account follows a believable handful of city accounts (seeded, never
// saved) plus everyday people from the crowd. Unfollowing a seeded one is remembered.
let seedFollowCache = { at: 0, roster: null, byKey: new Map() }
function seedRoster () {
  const now = Date.now()
  if (!seedFollowCache.roster || now - seedFollowCache.at > 1500) {
    let roster = []
    try { roster = getRoster() } catch { roster = [] }
    seedFollowCache = { at: now, roster, byKey: new Map() }
  }
  return seedFollowCache.roster
}

const hasOwnFollowing = stored => stored?.crowdFollowing !== undefined && stored?.crowdFollowing !== null && stored?.crowdFollowing !== '' && Number.isFinite(Number(stored.crowdFollowing))

/** A people-list card for a city account that hasn't posted yet (name and picture from the roster). */
function cityPeopleCard (key) {
  const acc = cityOfKey(key)
  if (!acc || getProfiles()[key]?.name) return null
  return { key, name: acc.name, handle: acc.handle, avatar: acc.avatar || null, initials: initialsOf(acc.name), verified: !!acc.verified || isVerified(key), followersLabel: compact(followerCount(key)) }
}

/** The city account behind a `p_<handle>` key, or null. */
function cityOfKey (key) {
  if (!key?.startsWith('p_')) return null
  const h = key.slice(2)
  return seedRoster().find(a => a.handle === h) ?? null
}

/** The city accounts this account follows without anyone pressing Follow. */
function seededFollowKeys (key) {
  if (!key || key.startsWith('crowd:')) return []
  const roster = seedRoster()
  if (seedFollowCache.byKey.has(key)) return seedFollowCache.byKey.get(key)
  const stored = getProfiles()[key]
  let keys = []
  // Accounts kept off social media, hunters, deal brands and accounts set to follow nobody don't follow the city.
  const none = hasOwnFollowing(stored) && Number(stored.crowdFollowing) === 0
  if (stored?.social !== 'none' && !stored?.hunter && !stored?.brand && !none) {
    const own = cityOfKey(key)
    keys = seededCityFollows(key, roster, own ? own.voice : null)
  }
  seedFollowCache.byKey.set(key, keys)
  return keys
}

function isFollowing (followerKey, targetKey) {
  if (!followerKey || !targetKey) return false
  const profiles = getProfiles()
  if (profiles[targetKey]?.followers?.[followerKey]) return true
  if (profiles[followerKey]?.unfollowed?.[targetKey]) return false
  return seededFollowKeys(followerKey).includes(targetKey)
}

function followingKeys (key) {
  if (!key) return []
  const profiles = getProfiles()
  const real = Object.entries(profiles).filter(([, p]) => p?.followers?.[key]).map(([k]) => k)
  const gone = profiles[key]?.unfollowed ?? {}
  const seeded = seededFollowKeys(key).filter(k => !gone[k] && !real.includes(k))
  return [...real, ...seeded]
}

/** How many everyday people (not named accounts) this account follows. */
function crowdFollowingOf (key) {
  const stored = getProfiles()[key] ?? {}
  // A number from the setup note or an X import keeps the total it gave (seeded city follows count toward it).
  if (hasOwnFollowing(stored)) {
    const gone = stored.unfollowed ?? {}
    const seeded = seededFollowKeys(key).filter(k => !gone[k]).length
    return Math.max(0, Math.round(Number(stored.crowdFollowing)) - seeded)
  }
  const city = cityOfKey(key)
  return defaultCrowdFollowing(key, { followers: followerCount(key), voice: city?.voice ?? null, brand: !!stored.brand })
}

function followingCount (key) {
  return followingKeys(key).length + crowdFollowingOf(key)
}

/** Everything a profile page shows, merged from the stored profile and the author's latest post. */
function buildProfile (key) {
  const stored = getProfiles()[key] ?? {}
  const posts = getAllPosts().filter(p => !p.deleted && profileKeyOf(p) === key)
  const latest = posts.slice().sort((a, b) => b.created - a.created)[0]
  let author
  if (key.startsWith('p_')) {
    const acc = stored.name ? null : cityOfKey(key)
    author = latest ? authorOf(latest) : acc ? { name: acc.name, handle: acc.handle, initials: initialsOf(acc.name), avatar: stored.pfp || acc.avatar || null } : { name: stored.name || key.slice(2), handle: key.slice(2), initials: initialsOf(stored.name || key.slice(2)), avatar: stored.pfp || stored.avatar || null }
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
    bio: stored.bio ?? (key.startsWith('p_') ? cityOfKey(key)?.bio ?? '' : ''),
    banner: stored.banner ?? (key.startsWith('p_') ? cityOfKey(key)?.banner ?? '' : ''),
    followers,
    followersLabel: compact(followers),
    following: followingCount(key),
    // 0.14.2: an account brought in from X shows its real following count; 0.20.0: nobody follows zero people
    followingLabel: compact(followingCount(key)),
    postCount: posts.filter(p => !p.scrubbed).length,
    tier,
    tierLabel: L(`Fame.Tier${tier}`),
    nextLabel: next ? L('Fame.Next', { tier: L(`Fame.Tier${tier + 1}`), count: compact(next.min) }) : L('Fame.Top'),
    progress: Math.round(tierProgress(followers) * 100),
    verifiedSetting: stored.verified === true ? 'yes' : stored.verified === false ? 'no' : 'auto',
    isPrivate: !!stored.private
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

/** 0.13: the chronicle's date and time for another real moment (a backfilled or late post). */
function chronicleStampAt (ms) {
  const cal = game.modules.get(CALENDAR_ID)
  const api = cal?.active ? cal.api : null
  if (!api?.getCurrentDate || !api.formatDateShort) return null
  try {
    const d = new Date(api.getCurrentDate().getTime() - (Date.now() - ms))
    return `${api.formatDateShort(d)} · ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  } catch (err) {
    return null
  }
}

/** "now", "5m", "3h", "4d", then weeks and years for an account's older history. */
const relativeTime = ms => shortAge(ms)

/** The in-game date ("Sat Sep 14"), cached for a second so a whole render asks the calendar once. */
let todayCache = { at: 0, value: null }
function chronicleToday () {
  if (Date.now() - todayCache.at < 1000) return todayCache.value
  let value = null
  const cal = game.modules.get(CALENDAR_ID)
  const api = cal?.active ? cal.api : null
  try { if (api?.getCurrentDate && api.formatDateShort) value = api.formatDateShort(api.getCurrentDate()) } catch (err) { value = null }
  todayCache = { at: Date.now(), value }
  return value
}

/**
 * 0.11.1: chronicle stamps are stored as "Sat Sep 14 · 9:36 AM", which wrapped
 * into a tall column beside comment names. Show just "9:36 AM" on the in-game
 * day it was written and just "Sep 14" after that; the full stamp goes in the
 * hover title (timeFull).
 */
function compactStamp (label, today = chronicleToday()) {
  const [date, time] = String(label).split(' · ')
  if (time && today && date === today) return time
  const parts = date.split(' ')
  return parts.length === 3 ? `${parts[1]} ${parts[2]}` : date
}

const timeLabel = entry => entry.chronicleLabel ? compactStamp(entry.chronicleLabel) : relativeTime(entry.created)

let nowCache = { at: 0, value: null }
/** The chronicle's current date and time (a Date), or null without the calendar. */
function chronicleNow () {
  if (Date.now() - nowCache.at < 1000) return nowCache.value
  let value = null
  const cal = game.modules.get(CALENDAR_ID)
  const api = cal?.active ? cal.api : null
  try { if (api?.getCurrentDate) value = new Date(api.getCurrentDate().getTime()) } catch (err) { value = null }
  nowCache = { at: Date.now(), value }
  return value
}

/** 0.16.3 Twitter look: "now", "12m", "3h" inside a day (in chronicle time), then "Sep 14". */
function xTimeLabel (entry) {
  const label = entry.chronicleLabel
  if (!label) return relativeTime(entry.created)
  const [date, time] = String(label).split(' · ')
  const parts = String(date).split(' ')
  const now = chronicleNow()
  if (now && time && parts.length === 3) {
    const t = new Date(`${parts[1]} ${parts[2]}, ${now.getFullYear()} ${String(time).replace(/[\u202f\u00a0]/g, ' ')}`)
    if (!isNaN(t)) {
      if (t - now > 30 * 86400000) t.setFullYear(t.getFullYear() - 1)
      const diff = now - t
      if (diff >= -60000 && diff < 86400000) {
        const m = Math.max(0, Math.floor(diff / 60000))
        return m < 1 ? L('Time.Now') : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h`
      }
    }
  }
  return parts.length === 3 ? `${parts[1]} ${parts[2]}` : date
}

/** 0.16.3: how many characters a post may have (Twitter's 280 in the Twitter look). */
const maxLen = () => xLook() ? 280 : MAX_LEN

/** 0.16.3: this identity's plain retweet of a post, if any. */
function myRetweetOf (postId, identity) {
  if (!identity) return null
  return getAllPosts().find(p => p.repostOf === postId && !p.deleted && !p.text && !imagesOf(p).length && !p.reel && isMine(p, identity)) ?? null
}

/** 0.16.3: "Joined March 2016": stored on the profile, or a steady made-up year from the handle. */
function joinedLabel (key, stored = {}) {
  if (stored.joined) return String(stored.joined)
  const h = hashTag(key)
  const month = new Date(2000, h % 12, 1).toLocaleString('en-US', { month: 'long' })
  return `${month} ${2009 + ((h >>> 4) % 15)}`
}
const timeFull = entry => entry.chronicleLabel || ''

/** Escapes, then lights up #tags and @handles. The only HTML in the result is the spans this adds. */
function richText (text) {
  return esc(text).replace(/(^|\s)([#@][\w-]{1,30})/g, '$1<span class="nf-tag" data-action="tag" data-tag="$2">$2</span>')
}

// ------------------------------------------------------------------ badge

function unseenCount (user, pinnedActor) {
  if (pinnedActor) return 0
  const lastSeen = user.getFlag(MODULE_ID, 'lastSeen') ?? 0
  const myActorId = user.character?.id
  const activity = myActorId ? unreadActivity(user, myActorId) : 0
  const dms = myActorId ? unreadDms(myActorId, false) : 0
  return activity + dms + getAllPosts().filter(p =>
    !p.deleted && !p.scrubbed && !p.history &&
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

// ------------------------------------------------------------------ accounts, saves, stories, activity

/** Small "who is this" card for any profile key (Actor id or p_<handle>). Cached per render. */
function accountOf (key, cache = null) {
  if (!key) return null
  if (cache?.has(key)) return cache.get(key)
  let author
  if (key.startsWith('p_')) {
    const latest = getAllPosts().filter(p => !p.deleted && profileKeyOf(p) === key).sort((a, b) => b.created - a.created)[0]
      ?? getAllStories().filter(s => profileKeyOf(s) === key).sort((a, b) => b.created - a.created)[0]
    const stored = getProfiles()[key] ?? {}
    author = latest ? authorOf(latest) : { key, name: stored.name || key.slice(2), handle: key.slice(2), initials: initialsOf(stored.name || key.slice(2)), avatar: stored.pfp || stored.avatar || null, verified: isVerified(key) }
  } else {
    author = authorOf({ authorActorId: key })
  }
  const card = { ...author, key, followersLabel: compact(followerCount(key)) }
  cache?.set(key, card)
  return card
}

/** Every account that exists: stored profiles plus anyone who has posted. */
function allAccountKeys () {
  const keys = new Set(Object.keys(getProfiles()))
  for (const p of getAllPosts()) if (!p.deleted) { const k = profileKeyOf(p); if (k) keys.add(k) }
  for (const s of getAllStories()) { const k = profileKeyOf(s); if (k) keys.add(k) }
  // Accounts the GM decided stay off social media aren't listed anywhere.
  return [...keys].filter(k => getProfiles()[k]?.social !== 'none')
}

/** Saved posts are private: on the player's own user, or on the NPC for an NPC Phone. */
const savedHolder = context => context.isNpcPhone ? context.actor : context.user
const getSaved = context => savedHolder(context)?.getFlag(MODULE_ID, 'saved') ?? {}

function getAllStories () {
  return Object.values(findStore()?.getFlag(MODULE_ID, 'stories') ?? {}).filter(s => s && !s.deleted)
}

const storyLive = (s, now = Date.now()) => now - (s.created ?? 0) < STORY_MS

/** The city's views on a story ramp up over its first ten minutes; no writes needed. */
function storyViews (story) {
  const real = Object.keys(story.views ?? {}).length
  const ramp = ease(Math.min(1, (Date.now() - story.created) / (10 * 60 * 1000)))
  return real + Math.round((story.crowdViews ?? 0) * ramp)
}

/** Accounts with live stories, the viewer's own first, then unseen, then most recent. */
function storyRail (myKey) {
  const byAuthor = new Map()
  for (const s of getAllStories().filter(s => storyLive(s) && storyVisible(s, myKey)).sort((a, b) => a.created - b.created)) {
    const key = profileKeyOf(s)
    if (!key) continue
    if (!byAuthor.has(key)) byAuthor.set(key, [])
    byAuthor.get(key).push(s)
  }
  const cache = new Map()
  return [...byAuthor.entries()].map(([key, stories]) => ({
    key,
    stories,
    account: accountOf(key, cache),
    seen: !!myKey && stories.every(s => s.views?.[myKey] || profileKeyOf(s) === myKey),
    latest: stories[stories.length - 1].created,
    closeFriends: stories.some(s => s.closeFriends),
    isMe: key === myKey
  })).sort((a, b) => (Number(b.isMe) - Number(a.isMe)) || (Number(a.seen) - Number(b.seen)) || (b.latest - a.latest))
}

const MILESTONES = [100, 1000, 10000, 100000, 1000000]

/** Everything that happened to an account, newest first. Derived from the store; nothing extra is saved. */
function buildActivity (myKey) {
  if (!myKey) return []
  const items = []
  const tsOf = (v, fallback) => typeof v === 'number' ? v : fallback
  // An account's written history happened before the chronicle's tonight: nothing in it is news.
  const posts = getAllPosts().filter(p => !p.deleted && !p.history)
  const handle = accountOf(myKey)?.handle?.toLowerCase()
  const mentionRe = handle ? new RegExp(`(^|\\s)@${handle.replace(/[^a-z0-9_-]/g, '')}(\\b|$)`, 'i') : null

  for (const post of posts) {
    const mine = profileKeyOf(post) === myKey
    if (mine) {
      const likers = Object.entries(post.likes ?? {}).filter(([k, v]) => v && k !== myKey)
        .map(([k, v]) => ({ key: k, ts: tsOf(v, post.created) })).sort((a, b) => b.ts - a.ts)
      // Persona likes are keyed persona:<userId>, which isn't an account; only real accounts are named.
      const named = likers.filter(l => !l.key.startsWith('persona:'))
      if (likers.length) items.push({ type: 'like', ts: likers[0].ts, actors: named.map(l => l.key), count: likers.length, postId: post.id })

      const crowdLikes = post.crowd?.likes ?? 0
      const hit = MILESTONES.filter(m => crowdLikes >= m).pop()
      if (hit) items.push({ type: 'milestone', ts: (post.crowd.start ?? post.created) + 1, count: hit, postId: post.id })

      const replies = Object.values(post.replies ?? {}).filter(r => !r.deleted)
      for (const r of replies.filter(r => r.crowd !== true && profileKeyOf(r) !== myKey)) {
        items.push({ type: 'reply', ts: r.created, actors: [profileKeyOf(r)].filter(Boolean), text: r.text, postId: post.id, fanName: profileKeyOf(r) ? null : authorOf(r).name })
      }
      const fans = replies.filter(r => r.crowd === true)
      if (fans.length) items.push({ type: 'fans', ts: Math.max(...fans.map(f => f.created)), count: fans.length, postId: post.id })

      for (const rp of posts.filter(p => p.repostOf === post.id && profileKeyOf(p) !== myKey)) {
        items.push({ type: rp.text ? 'quote' : 'repost', ts: rp.created, actors: [profileKeyOf(rp)].filter(Boolean), text: rp.text, postId: rp.text ? rp.id : post.id })
      }
    } else if (mentionRe && profileKeyOf(post) && mentionRe.test(post.text ?? '')) {
      items.push({ type: 'mention', ts: post.created, actors: [profileKeyOf(post)], text: post.text, postId: post.id })
    }
    if (!mine && mentionRe) {
      for (const r of Object.values(post.replies ?? {})) {
        if (r.deleted || r.crowd === true || profileKeyOf(r) === myKey || !mentionRe.test(r.text ?? '')) continue
        items.push({ type: 'mention', ts: r.created, actors: [profileKeyOf(r)].filter(Boolean), text: r.text, postId: post.id })
      }
    }
  }

  const followers = Object.entries(getProfiles()[myKey]?.followers ?? {}).filter(([, v]) => v)
  for (const [k, v] of followers) items.push({ type: 'follow', ts: tsOf(v, 0), actors: [k] })
  const requests = Object.entries(getProfiles()[myKey]?.requests ?? {}).filter(([, v]) => v)
  for (const [k, v] of requests) items.push({ type: 'request', ts: tsOf(v, 0), actors: [k] })

  return items.sort((a, b) => b.ts - a.ts).slice(0, 80)
}

const activitySeenKey = myKey => `activitySeen.${myKey}`

function unreadActivity (user, myKey) {
  if (!myKey) return 0
  const seen = user.getFlag(MODULE_ID, 'activitySeen')?.[myKey] ?? 0
  return buildActivity(myKey).filter(i => i.ts > seen).length
}

// ------------------------------------------------------------------ privacy & close friends

const isPrivate = key => !!key && !!getProfiles()[key]?.private
const hasRequested = (myKey, key) => !!myKey && !!getProfiles()[key]?.requests?.[myKey]
const isCloseFriend = (ownerKey, key) => !!key && !!getProfiles()[ownerKey]?.closeFriends?.[key]

/** Private accounts show their posts and stories only to approved followers (and the GM). */
function canSeeAccount (key, myKey, isGM = game.user.isGM) {
  return !key || isGM || !isPrivate(key) || key === myKey || (!!myKey && isFollowing(myKey, key))
}

function storyVisible (story, myKey, isGM = game.user.isGM) {
  const key = profileKeyOf(story)
  if (!canSeeAccount(key, myKey, isGM)) return false
  return !story.closeFriends || isGM || key === myKey || isCloseFriend(key, myKey)
}

// ------------------------------------------------------------------ direct messages

function getThreads () {
  return Object.values(findStore()?.getFlag(MODULE_ID, 'threads') ?? {}).filter(t => t?.members?.length === 2 && !t.deleted)
}

const getThread = id => findStore()?.getFlag(MODULE_ID, 'threads')?.[id] ?? null
const threadIdFor = (a, b) => [a, b].sort().join('--')
const otherMember = (thread, me) => thread.members.find(k => k !== me) ?? thread.members[0]

/**
 * Which side of a thread this viewer speaks for. Players speak as their
 * character; the GM speaks for whichever side is a persona (an outlet, a
 * brand, a stranger), so persona DMs land in the GM's own inbox.
 */
function meIn (thread, myKey, isGM = game.user.isGM) {
  if (!thread) return null
  if (myKey && thread.members.includes(myKey)) return myKey
  if (isGM) return thread.members.find(k => k.startsWith('p_')) ?? null
  return null
}

const threadMessages = thread => Object.values(thread?.messages ?? {}).filter(m => m && !m.deleted).sort((a, b) => a.created - b.created)

function threadUnread (thread, me) {
  const read = thread.read?.[me] ?? 0
  return threadMessages(thread).filter(m => m.from !== me && m.created > read).length
}

/** A message request: someone you don't follow wrote first, and you haven't answered or accepted. */
function isRequest (thread, me) {
  if (thread.accepted?.[me]) return false
  const other = otherMember(thread, me)
  if (isFollowing(me, other)) return false
  return !threadMessages(thread).some(m => m.from === me)
}

/** Threads this viewer can see, newest first. */
function myThreads (myKey, isGM = game.user.isGM) {
  return getThreads().map(t => ({ thread: t, me: meIn(t, myKey, isGM) }))
    .filter(x => x.me && threadMessages(x.thread).length && (x.thread.hiddenFor?.[x.me] ?? 0) < (x.thread.last ?? 0))
    .sort((a, b) => (b.thread.last ?? 0) - (a.thread.last ?? 0))
}

function unreadDms (myKey, isGM = game.user.isGM) {
  return myThreads(myKey, isGM).filter(x => threadUnread(x.thread, x.me) > 0).length
}

/** Writes one message, creating the thread on the first one. Personas also get a name card so the other side can show them. */
async function sendDm ({ from, to, text = '', image = null, offer = null, persona = null, quiet = false }) {
  if (!from || !to || from === to) return null
  text = String(text ?? '').trim().slice(0, DM_LEN)
  if (!text && !image && !offer) return null
  const id = threadIdFor(from, to)
  const msg = { id: foundry.utils.randomID(), from, authorUserId: game.user.id, text, image, offer, created: Date.now(), deleted: false }
  const changes = {}
  if (!getThread(id)) changes[`threads.${id}`] = { id, members: [from, to].sort(), created: msg.created, last: msg.created, messages: { [msg.id]: msg }, read: { [from]: msg.created }, accepted: { [from]: true } }
  else {
    changes[`threads.${id}.messages.${msg.id}`] = msg
    changes[`threads.${id}.last`] = msg.created
    changes[`threads.${id}.read.${from}`] = msg.created
    changes[`threads.${id}.accepted.${from}`] = true
  }
  if (persona && from.startsWith('p_')) {
    changes[`profiles.${from}.name`] = persona.name
    if (persona.avatar) changes[`profiles.${from}.avatar`] = persona.avatar
  }
  knownMsgCounts.set(id, (knownMsgCounts.get(id) ?? 0) + 1)
  await writeStore(changes, { quiet })
  return id
}

// ------------------------------------------------------------------ brand deals

/** Sends a brand's offer to an account as a DM (GM client). */
async function sendDeal (key, { quiet = true } = {}) {
  const tier = tierIndex(followerCount(key))
  const deal = planDeal(Math.max(2, tier))
  const account = accountOf(key)
  const name = account?.name?.split(/\s+/)[0] ?? 'there'
  let pitch = dealPitch(deal, name)
  if (aiCityOn()) {
    try {
      const written = await writeDeal({
        name: account?.name ?? 'someone',
        handle: account?.handle ?? '',
        bio: getProfiles()[key]?.bio || '(no bio)',
        tier: L(`Fame.Tier${tier}`),
        followers: compact(followerCount(key)),
        recent: recentPostsText(key),
        payout: money(deal.payout)
      })
      if (written) {
        Object.assign(deal, { brand: written.brand, handle: written.brand.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || deal.handle, product: written.product, catch: written.catch || deal.catch, ai: true })
        pitch = written.pitch
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | AI brand deal failed; using a built-in one`, err)
    }
  }
  const brandKey = `p_${deal.handle}`
  await writeStore({ [`profiles.${brandKey}.name`]: deal.brand, [`profiles.${brandKey}.brand`]: true, [`profiles.${brandKey}.crowdFollowers`]: Math.round(2000 + Math.random() * 40000) }, { quiet })
  await sendDm({ from: brandKey, to: key, text: pitch, offer: deal, quiet })
  await writeStore({ [`profiles.${key}.lastDeal`]: Date.now(), [`profiles.${key}.dealOpen`]: true }, { quiet })
  return deal
}

/** The deal this account accepted and hasn't posted yet, if any. */
const activeDeal = key => key ? getProfiles()[key]?.activeDeal ?? null : null

async function answerDeal (threadId, msgId, me, accept) {
  const msg = getThread(threadId)?.messages?.[msgId]
  if (!msg?.offer || msg.offer.status !== 'open' || msg.from === me) return
  const changes = { [`threads.${threadId}.messages.${msgId}.offer.status`]: accept ? 'accepted' : 'declined', [`threads.${threadId}.accepted.${me}`]: true }
  if (accept) changes[`profiles.${me}.activeDeal`] = { threadId, msgId, brand: msg.offer.brand, handle: msg.offer.handle, payout: msg.offer.payout, product: msg.offer.product }
  else changes[`profiles.${me}.dealOpen`] = false
  await writeStore(changes)
  await sendDm({
    from: msg.from,
    to: me,
    text: accept
      ? `amazing!! 🖤 post about ${msg.offer.product} with the paid partnership label and tag @${msg.offer.handle}. payment goes out once it's up.`
      : 'totally understand. door is always open ✨',
    quiet: true
  })
}

/** After a sponsored post: the brand pays (in story terms) and the deal closes. */
async function completeDeal (key, postId) {
  const deal = activeDeal(key)
  if (!deal) return
  await writeStore({
    [`threads.${deal.threadId}.messages.${deal.msgId}.offer.status`]: 'posted',
    [`threads.${deal.threadId}.messages.${deal.msgId}.offer.postId`]: postId,
    [`profiles.${key}.activeDeal`]: null,
    [`profiles.${key}.dealOpen`]: false,
    [`profiles.${key}.dealsDone`]: (getProfiles()[key]?.dealsDone ?? 0) + 1
  }, { quiet: true })
  await sendDm({ from: `p_${deal.handle}`, to: key, text: `saw the post, it's perfect. ${money(deal.payout)} is on its way 💸`, quiet: true })
}

// ------------------------------------------------------------------ live streams

function getLives () {
  return Object.values(findStore()?.getFlag(MODULE_ID, 'lives') ?? {}).filter(l => l && !l.deleted)
}

const getLive = id => findStore()?.getFlag(MODULE_ID, 'lives')?.[id] ?? null
const liveOn = (live, now = Date.now()) => !!live && !live.ended && now - (live.started ?? 0) < LIVE_MAX_MS
const liveHearts = live => Object.values(live?.hearts ?? {}).reduce((a, b) => a + (Number(b) || 0), 0) + (live?.crowd?.hearts ?? 0)
const liveViewers = live => Math.max(0, Math.round(live?.crowd?.viewers ?? 0)) + Object.values(live?.watching ?? {}).filter(t => Date.now() - t < 60 * 1000).length

/** Live streams anyone can see right now, keyed by account. */
function liveByAccount (myKey) {
  const map = new Map()
  for (const live of getLives().filter(l => liveOn(l)).sort((a, b) => a.started - b.started)) {
    const key = profileKeyOf(live)
    if (key && canSeeAccount(key, myKey)) map.set(key, live)
  }
  return map
}

// ------------------------------------------------------------------ watchlist & exposure (GM only)

function getWatch () {
  const raw = game.settings.get(MODULE_ID, 'watch') ?? {}
  return { level: Math.max(0, Math.min(HEAT_MAX, Math.round(Number(raw.level) || 0))), note: String(raw.note ?? '') }
}

async function setWatch (patch) {
  if (!game.user.isGM) return
  await game.settings.set(MODULE_ID, 'watch', { ...getWatch(), ...patch })
}

function watchContext (screen) {
  const w = getWatch()
  return {
    level: w.level,
    tier: L(`Watch.Tier${w.level}`),
    segments: Array.from({ length: HEAT_MAX }, (_, i) => ({ on: i < w.level })),
    noteDraft: screen.watchNoteDraft ?? w.note,
    canRaise: w.level < HEAT_MAX,
    canLower: w.level > 0
  }
}

/** A breach costs more heat the more famous the account is, and gets famous accounts watched. */
async function applyBreach (post) {
  const key = profileKeyOf(post)
  const tier = key ? tierIndex(followerCount(key)) : 0
  const bump = breachHeat(tier)
  if (getHeat().level < HEAT_MAX) await setHeat({ level: Math.min(HEAT_MAX, getHeat().level + bump) })
  if (tier >= 2 && getWatch().level < HEAT_MAX) await setWatch({ level: getWatch().level + 1 })
  return bump
}

/** Incidents tied to an account: its breach posts, and exposure posts about it. */
function incidentsFor (key) {
  return getAllPosts().filter(p => !p.deleted && ((p.breach && profileKeyOf(p) === key) || p.exposure?.target === key)).length
}

/** GM: a stranger notices something about this account and posts it. */
async function exposeAccount (key, type) {
  const account = accountOf(key)
  if (!account) return null
  const stranger = crowdFor({ text: type }, 1)[0]
  const handle = stranger?.handle ?? fanHandle()
  const own = getAllPosts().filter(p => !p.deleted && profileKeyOf(p) === key && imagesOf(p).length).sort((a, b) => b.created - a.created)[0]
  const images = ['aging', 'mirror', 'latenight'].includes(type) && own ? [imagesOf(own)[0]] : []
  let persona = { name: stranger?.name ?? handle, handle, avatar: stranger?.img ?? '' }
  let text = exposureText(type, account.handle)
  if (aiCityOn()) {
    try {
      const written = await writeExposure({
        handle: account.handle,
        name: account.name,
        type: L(`Exposure.${type}`),
        typeHint: EXPOSURE[type]?.hint ?? '',
        recent: recentPostsText(key),
        heat: heatLine()
      })
      if (written) {
        persona = { name: written.name, handle: written.handle }
        text = written.text.includes(`@${account.handle}`) ? written.text : `${written.text} @${account.handle}`
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | AI exposure post failed; using a built-in one`, err)
    }
  }
  const id = await apiPost({ persona, text, images })
  if (id) await writeStore({ [`posts.${id}.exposure`]: { type, target: key } }, { quiet: true })
  return id
}

// ------------------------------------------------------------------ render

const DEFAULT_COMPOSE = () => ({ text: '', images: [], poll: null, location: '', sponsored: false, breaking: false, quoteOf: null, showLocation: false, reel: null })

function screenFor (contentEl, context) {
  let screen = openScreens.get(contentEl)
  if (!screen) {
    screen = {
      context,
      view: 'home', // home | explore | activity | profile | compose | people | story | story-compose | inbox | thread | live-setup | live
      back: [],
      feedTab: 'all',
      tag: null,
      query: '',
      profileKey: null,
      profileTab: 'posts',
      peopleKind: 'followers',
      editingProfile: false,
      expanded: new Set(),
      tweetId: null, // 0.16.3: the Twitter look's tweet page
      rtFor: null,
      exploreTab: 'foryou',
      activityTab: 'all',
      replyDrafts: {},
      menuFor: null,
      cutoff: 0,
      compose: DEFAULT_COMPOSE(),
      story: null, // { keys: [...], a: authorIndex, i: storyIndex, startedAt }
      storyDraft: null, // { image, caption, closeFriends }
      sheet: false,
      inboxTab: 'chats',
      threadId: null,
      threadMembers: null,
      dmDraft: '',
      dmImage: null,
      liveDraft: null, // { title, cover }
      liveId: null,
      liveAnon: false,
      liveCommentDraft: '',
      lastHearts: null,
      city: { open: false, event: '', count: 4, busy: false, error: '', drafts: [] }
    }
    // A post someone was writing before they closed the phone.
    const kept = loadDrafts().compose
    if (kept) Object.assign(screen.compose, { text: String(kept.text ?? ''), images: Array.isArray(kept.images) ? kept.images : [], location: String(kept.location ?? ''), showLocation: !!kept.showLocation })
    openScreens.set(contentEl, screen)
  }
  screen.context = context
  return screen
}

/** Reads whatever is typed on the current DOM into screen state before it gets replaced. */
function captureDrafts (contentEl, screen) {
  const root = contentEl.querySelector('.vtm-feed')
  if (!root) return null
  const val = f => root.querySelector(`[data-field="${f}"]`)
  const c = screen.compose
  if (val('draft')) c.text = val('draft').value
  if (val('location')) c.location = val('location').value
  if (val('reel-desc') && c.reel) c.reel.desc = val('reel-desc').value
  root.querySelectorAll('[data-field="poll-option"]').forEach(el => { if (c.poll) c.poll.options[Number(el.dataset.id)] = el.value })
  root.querySelectorAll('[data-field="reply"]').forEach(el => { screen.replyDrafts[el.dataset.id] = el.value })
  if (val('persona-name') || val('persona-handle')) screen.personaDraft = { name: val('persona-name')?.value ?? '', handle: val('persona-handle')?.value ?? '' }
  if (val('heat-note')) screen.heatNoteDraft = val('heat-note').value
  if (val('bio')) screen.bioDraft = val('bio').value
  if (val('handle')) screen.handleDraft = val('handle').value
  if (val('link')) screen.linkDraft = val('link').value
  if (val('followers')) screen.followersDraft = val('followers').value
  if (val('explore-q')) screen.query = val('explore-q').value
  if (val('story-caption') && screen.storyDraft) screen.storyDraft.caption = val('story-caption').value
  if (val('dm-draft')) screen.dmDraft = val('dm-draft').value
  if (val('live-comment')) screen.liveCommentDraft = val('live-comment').value
  if (val('live-title') && screen.liveDraft) screen.liveDraft.title = val('live-title').value
  if (val('watch-note')) screen.watchNoteDraft = val('watch-note').value
  if (val('private')) screen.privateDraft = val('private').checked
  if (val('city-event')) screen.city.event = val('city-event').value
  if (val('city-count')) screen.city.count = Number(val('city-count').value) || 4
  for (const [field, prop] of [['city-text', 'text'], ['city-name', 'name'], ['city-handle', 'handle']]) {
    root.querySelectorAll(`[data-field="${field}"]`).forEach(el => {
      const draft = screen.city.drafts[Number(el.dataset.id)]
      if (draft) draft[prop] = el.value
    })
  }

  const active = document.activeElement
  if (active && root.contains(active) && active.dataset.field) {
    return { field: active.dataset.field, id: active.dataset.id ?? null, start: active.selectionStart, end: active.selectionEnd }
  }
  return null
}

function restoreFocus (contentEl, focus) {
  if (!focus) return
  const sel = focus.id ? `[data-field="${focus.field}"][data-id="${focus.id}"]` : `[data-field="${focus.field}"]`
  const el = contentEl.querySelector(sel)
  if (!el) return
  el.focus()
  try { el.setSelectionRange(focus.start, focus.end) } catch (err) { /* not a text field */ }
}

const imagesOf = post => (post.images?.length ? post.images : (post.image ? [post.image] : [])).filter(Boolean)
/** Photos in an account's written history: only a description, drawn as a blurred placeholder. */
const ghostsOf = post => (Array.isArray(post.photos) ? post.photos : []).filter(Boolean)
const ghostView = (post, i = 0) => {
  const desc = ghostsOf(post)[i]
  return desc ? { desc, style: photoStyle(desc, `${post.id}:${i}`) } : null
}
const hasAnyMedia = post => imagesOf(post).length + ghostsOf(post).length > 0 || !!post.reel
const mapsOn = () => !!game.modules.get('vtm-chronicle-phone-map')?.active
/** A reel, ready to draw: its video when there is one, else a blurred frame with a play button. */
function reelView (post) {
  const r = post.reel ?? {}
  return {
    desc: r.desc ?? '',
    video: r.video || null,
    secs: clock(r.secs || reelSeconds(r.desc, post.id)),
    style: photoStyle(r.desc || 'night video', `${post.id}:reel`),
    plays: compact(viewsOf(post)),
    // 0.14.1: a video brought in from X keeps its own shape (wide or tall) instead of the reel's crop
    shape: r.video && Number(r.aspect) > 0 ? `aspect-ratio: ${Math.min(2.4, Math.max(0.5, Number(r.aspect))).toFixed(4)}` : '',
    gif: !!r.loop
  }
}

/** A compact view of a reposted/quoted post. */
function buildEmbed (post, isGM) {
  if (!post || post.deleted || (post.scrubbed && !isGM)) return { missing: true }
  return { id: post.id, author: authorOf(post), html: richText(post.text), image: imagesOf(post)[0] ?? null, ghost: imagesOf(post).length ? null : ghostView(post), timeLabel: timeLabel(post), timeFull: timeFull(post) }
}

function pollView (post, myKey, isGM) {
  const poll = post.poll
  if (!poll?.options?.length) return null
  const crowd = post.crowd ?? {}
  const share = crowd.target?.likes ? Math.min(1, (crowd.likes ?? 0) / crowd.target.likes) : 0
  const counts = Object.fromEntries(poll.options.map(o => [o.id, 0]))
  for (const v of Object.values(poll.votes ?? {})) if (v in counts) counts[v]++
  for (const [id, n] of Object.entries(crowd.pollTarget ?? {})) if (id in counts) counts[id] += Math.round(n * share)
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const myVote = myKey ? poll.votes?.[myKey] : null
  const closed = Date.now() > (poll.closes ?? Infinity)
  const top = Math.max(...Object.values(counts))
  const showResults = !!myVote || closed || isGM || profileKeyOf(post) === myKey || !myKey
  return {
    options: poll.options.map(o => ({
      id: o.id,
      text: o.text,
      pct: total ? Math.round(counts[o.id] / total * 100) : 0,
      mine: myVote === o.id,
      lead: total > 0 && counts[o.id] === top
    })),
    total: compact(total),
    showResults,
    canVote: !!myKey && !myVote && !closed,
    closed,
    left: closed ? '' : relativeLeft(poll.closes)
  }
}

function relativeLeft (ms) {
  if (!ms || !isFinite(ms)) return ''
  const s = Math.max(0, Math.floor((ms - Date.now()) / 1000))
  if (s < 3600) return L('Poll.MinutesLeft', { n: Math.max(1, Math.round(s / 60)) })
  return L('Poll.HoursLeft', { n: Math.round(s / 3600) })
}

function buildPostView (post, { identity, myKey, screen, isGM, saved, profilePinned = null }) {
  const hidden = post.scrubbed && !isGM
  const x = xLook()
  const stamp = x ? xTimeLabel : timeLabel
  // A scrubbed post takes its whole thread down with it for players.
  const replies = hidden ? [] : Object.values(post.replies ?? {}).filter(r => !r.deleted).sort((a, b) => a.created - b.created)
  const crowd = post.crowd ?? {}
  const realLikes = Object.values(post.likes ?? {}).filter(Boolean).length
  const likes = realLikes + (crowd.likes ?? 0)
  const realReposts = getAllPosts().filter(p => p.repostOf === post.id && !p.deleted).length
  const reposts = realReposts + (crowd.reposts ?? 0)
  const images = hidden ? [] : imagesOf(post)
  const ghosts = hidden ? [] : ghostsOf(post).map((desc, i) => ghostView(post, i))
  const reel = !hidden && post.reel ? reelView(post) : null
  const slides = reel ? 0 : images.length + ghosts.length
  const plainRepost = !!post.repostOf && !post.text && !slides && !reel
  const views = Math.round((crowd.likes ?? 0) * (post.viewsFactor ?? 9)) + realLikes * 4 + (replies.length + Math.max(0, Number(crowd.moreReplies) || 0)) * 3
  const mine = isMine(post, identity)
  const burst = (bursts.get(post.id) ?? 0) > Date.now()
  return {
    id: post.id,
    author: authorOf(post),
    html: hidden ? '' : richText(post.text),
    images: reel ? [] : images.map((src, i) => ({ src, i })),
    ghosts: reel ? [] : ghosts,
    reel,
    hasMedia: slides > 0 || !!reel,
    multi: slides > 1,
    dots: Array.from({ length: slides }, (_, i) => ({ on: i === 0 })),
    poll: hidden ? null : pollView(post, myKey, isGM),
    location: hidden ? '' : post.location ?? '',
    hasGeo: !hidden && Number.isFinite(post.geo?.lat) && mapsOn(),
    sponsored: !!post.sponsored && !hidden,
    isSpicy: !!post.spicy && !hidden,
    blindAbout: isGM && post.blindAbout ? game.actors.get(post.blindAbout)?.name ?? '' : '',
    timeLabel: stamp(post),
    timeFull: timeFull(post),
    isBreaking: post.kind === 'news',
    isBreach: !!post.breach && isGM,
    // Players never see the GM's "breach" label, only that the city has latched onto the post.
    isTrending: !!post.breach && !isGM && !hidden,
    isPinned: !!post.pinned,
    profilePinned: profilePinned === post.id,
    isScrubbed: !!post.scrubbed,
    hidden,
    plainRepost,
    embed: post.repostOf && !hidden ? buildEmbed(getPost(post.repostOf), isGM) : null,
    likeCount: compact(likes),
    hasLikes: likes > 0,
    liked: !!(identity && post.likes?.[identity.key]),
    burst,
    repostCount: compact(reposts),
    hasReposts: reposts > 0,
    retweeted: x && !!myRetweetOf(post.id, identity),
    rtOpen: x && screen.rtFor === post.id,
    isFocus: x && screen.view === 'tweet' && screen.tweetId === post.id,
    xGrid: x && slides > 1,
    gridCount: Math.min(4, slides),
    views: compact(views),
    hasViews: views > 0,
    saved: !!saved?.[post.id],
    isLive: !!post.crowd && !post.crowd.done,
    isFresh: Date.now() - (post.created ?? 0) < 4000,
    // 0.18: plus the replies a setup note asked for beyond the ones stored
    replyCount: replies.length + (hidden ? 0 : Math.max(0, Number(crowd.moreReplies) || 0)),
    expanded: screen.expanded.has(post.id),
    replies: replies.map(r => ({
      id: r.id,
      author: authorOf(r),
      html: richText(r.text),
      timeLabel: stamp(r),
      timeFull: timeFull(r),
      canDelete: isGM || isMine(r, identity),
      isNpc: !!r.npc && isGM
    })),
    replyDraft: screen.replyDrafts[post.id] ?? '',
    canInteract: !!identity && !hidden,
    canRepost: !!identity && !hidden && !plainRepost,
    menuOpen: screen.menuFor === post.id,
    canPinProfile: mine && !!myKey,
    canDelete: mine && !isGM,
    isGM
  }
}

/** An open post menu low on the screen would sit under the tab bar: scroll just enough to show all of it. */
function keepMenuInView (contentEl) {
  const menu = contentEl.querySelector('.nf-menu')
  if (!menu) return
  const bar = contentEl.querySelector('.nf-tabbar')
  const limit = (bar?.getBoundingClientRect().top ?? contentEl.getBoundingClientRect().bottom) - 8
  const over = menu.getBoundingClientRect().bottom - limit
  if (over <= 0) return
  const before = contentEl.scrollTop
  contentEl.scrollTop += over
  // 0.11.1: near the end of a short page (a profile with one post) there is
  // nothing left to scroll, so the menu stayed under the tab bar. Add just
  // enough room below the posts for it, then scroll again.
  const short = over - (contentEl.scrollTop - before)
  if (short > 1) {
    const main = contentEl.querySelector('.nf-main')
    if (main) {
      main.style.paddingBottom = `${(parseFloat(getComputedStyle(main).paddingBottom) || 0) + short + 4}px`
      contentEl.scrollTop += short + 4
    }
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

const tagsIn = text => (String(text ?? '').match(/(?:^|\s)#([\w-]{2,30})/g) ?? []).map(t => t.trim().toLowerCase())

function tagCounts (posts) {
  const counts = new Map()
  for (const p of posts) for (const t of new Set(tagsIn(p.text))) counts.set(t, (counts.get(t) ?? 0) + 1)
  return counts
}

function engagementOf (post) {
  return Object.values(post.likes ?? {}).filter(Boolean).length + (post.crowd?.likes ?? 0)
}

const replyCountOf = post => Object.values(post.replies ?? {}).filter(r => r && !r.deleted).length + Math.max(0, Number(post.crowd?.moreReplies) || 0)

/** Same sum the post footer shows as views. */
function viewsOf (post) {
  const realLikes = Object.values(post.likes ?? {}).filter(Boolean).length
  return Math.round((post.crowd?.likes ?? 0) * (post.viewsFactor ?? 9)) + realLikes * 4 + replyCountOf(post) * 3
}

/** Earned and GM-given badges for an account, ready to show. */
function badgesOf (key, all) {
  const stored = getProfiles()[key] ?? {}
  const earned = earnedBadges({
    key,
    posts: all,
    keyOf: profileKeyOf,
    likesOf: engagementOf,
    repliesOf: replyCountOf,
    tagsIn,
    lives: getLives(),
    stories: getAllStories(),
    dealsDone: stored.dealsDone ?? 0
  }).map(id => ({ id, icon: BADGES[id].icon, label: L(`Badge.${id}.Label`), hint: L(`Badge.${id}.Hint`) }))
  const given = Object.entries(stored.badges ?? {}).filter(([, b]) => b?.label).map(([id, b]) => ({ id, icon: 'fa-solid fa-award', label: b.label, hint: L('Badge.Given'), custom: true }))
  return [...given, ...earned]
}

/** The weekly stats card for an account. */
function weekCard (key, all) {
  const stored = getProfiles()[key] ?? {}
  const w = weekStats({
    key,
    posts: all.filter(p => (!p.repostOf || p.text) && !p.history),
    keyOf: profileKeyOf,
    likesOf: engagementOf,
    viewsOf,
    repliesOf: replyCountOf,
    followTimes: Object.values(stored.followers ?? {}).filter(t => typeof t === 'number')
  })
  const trend = n => n === null ? { label: L('Week.New'), up: true } : n === 0 ? null : { label: `${n > 0 ? '+' : ''}${n}%`, up: n > 0 }
  const day = new Intl.DateTimeFormat(game.i18n.lang || 'en', { weekday: 'narrow' })
  return {
    empty: w.empty,
    tiles: [
      { icon: 'fa-regular fa-eye', label: L('Week.Reach'), value: compact(w.views) },
      { icon: 'fa-regular fa-heart', label: L('Week.Likes'), value: compact(w.likes), trend: trend(w.likesChange) },
      { icon: 'fa-solid fa-user-plus', label: L('Week.Followers'), value: `+${compact(w.followers)}`, trend: trend(w.followersChange) },
      { icon: 'fa-regular fa-comment', label: L('Week.Comments'), value: compact(w.comments) }
    ],
    posts: w.posts,
    days: w.days.map((d, i) => ({ pct: Math.max(4, d.pct), label: day.format(new Date(d.from + DAY_MS / 2)), today: i === 6, value: compact(d.value) })),
    top: w.top ? { ...w.top, likes: compact(w.top.likes) } : null
  }
}

async function renderFeed (contentEl, context) {
  const screen = screenFor(contentEl, context)
  // Opened from a lock-screen notification: jump straight to that chat or live stream, once.
  const params = context.params ?? {}
  const deepLink = params.thread ? `t:${params.thread}` : params.live ? `l:${params.live}` : params.profile ? `p:${params.profile}:${params.post ?? ''}` : null
  if (deepLink && screen.deepLink !== deepLink) {
    screen.deepLink = deepLink
    screen.back = ['home']
    if (params.thread && getThread(params.thread)) Object.assign(screen, { view: 'thread', threadId: params.thread, threadMembers: getThread(params.thread).members })
    if (params.live && getLive(params.live)) Object.assign(screen, { view: 'live', liveId: params.live, lastHearts: null })
    // From the Maps app: a post's pin opens its author's profile with that post's thread open.
    if (params.profile) {
      Object.assign(screen, { view: 'profile', profileKey: params.profile, profileTab: 'posts', editingProfile: false })
      if (params.post) screen.expanded.add(params.post)
    }
  }
  const focus = captureDrafts(contentEl, screen)
  const prevView = contentEl.querySelector('.vtm-feed')?.dataset.view
  const scrollTop = contentEl.scrollTop

  const isGM = game.user.isGM
  const identity = resolveIdentity(context)
  const myKey = myProfileKey(identity)
  const saved = getSaved(context)
  const all = getAllPosts().filter(p => !p.deleted)
  const visible = all.filter(p => (isGM || !p.scrubbed) && canSeeAccount(profileKeyOf(p), myKey, isGM))
  const cache = new Map()
  const me = myKey ? accountOf(myKey, cache) : null
  const pv = (p, extra = {}) => buildPostView(p, { identity, myKey, screen, isGM, saved, ...extra })
  if (screen.story && screen.view !== 'story') screen.story = null

  const data = {
    isGM,
    view: screen.view,
    xLook: xLook(),
    // 0.16.2: in the Twitter look the game tools (Heat strip, fame bar, badges, the week) hide behind a small button.
    showGame: !xLook() || screen.gameOpen === true,
    gameOpen: screen.gameOpen === true,
    xCompose: xLook() && screen.view === 'compose',
    is: { [screen.view.replace(/-(\w)/g, (m, c) => c.toUpperCase())]: true },
    me,
    myKey,
    canPost: !!identity,
    unread: myKey ? unreadActivity(game.user, myKey) : 0,
    heat: heatContext(screen),
    city: isGM && identity?.persona ? cityContext(screen) : null,
    canGoBack: screen.back.length > 0,
    dmUnread: (myKey || isGM) ? unreadDms(myKey, isGM) : 0,
    canDm: !!myKey || isGM,
    sheet: screen.sheet,
    shellMenu: !!screen.shellMenu,
    statusOpen: isGM && !!screen.statusOpen,
    watch: isGM ? watchContext(screen) : null
  }
  screen.sheet = false
  screen.shellMenu = false

  switch (screen.view) {
    case 'home': {
      if (!screen.cutoff || scrollTop < 40 || prevView !== 'home') screen.cutoff = Date.now()
      const followed = new Set(followingKeys(myKey))
      if (myKey) followed.add(myKey)
      // Written history stays on profiles (and in search); the home feed is what's happening now.
      let posts = visible.filter(p => !p.history)
      if (screen.feedTab === 'following') posts = posts.filter(p => followed.has(profileKeyOf(p)))
      const isNew = p => p.created > screen.cutoff && !isMine(p, identity)
      data.newCount = posts.filter(isNew).length
      posts = sortPosts(posts.filter(p => !isNew(p)))
      data.feedTabs = ['all', 'following'].map(id => ({ id, label: L(`Tabs.${id}`), active: screen.feedTab === id }))
      const lives = liveByAccount(myKey)
      const rail = storyRail(myKey).map(r => ({ key: r.key, account: r.account, seen: r.seen, isMe: r.isMe, closeFriends: r.closeFriends }))
      data.hasMyStory = rail.some(r => r.isMe)
      // Accounts that are live go first, with a LIVE badge; tapping opens the stream instead of their stories.
      const liveRail = [...lives.entries()].map(([key, live]) => ({ key, account: accountOf(key, cache), liveId: live.id, isMe: key === myKey }))
      data.rail = [...liveRail, ...rail.filter(r => !lives.has(r.key))]
      data.myLive = lives.get(myKey)?.id ?? null
      data.posts = posts.map(p => pv(p))
      data.emptyText = L(screen.feedTab === 'following' ? 'Post.EmptyFollowing' : 'Post.Empty')
      data.emptyFollowing = screen.feedTab === 'following'
      break
    }
    case 'tweet': {
      // 0.16.3: one tweet on its own page, its replies listed under it.
      const p = getPost(screen.tweetId)
      if (p && !p.deleted && (isGM || !p.scrubbed)) {
        const v = pv(p)
        data.tweet = { ...v, expanded: true, isFocus: true }
      }
      break
    }
    case 'explore': {
      const q = screen.query.trim().toLowerCase().replace(/^@/, '')
      if (xLook()) {
        data.exploreTabs = ['foryou', 'trending', 'news', 'sports', 'fun'].map(id => ({ id, label: L(`Explore.Tab.${id}`), active: (screen.exploreTab || 'foryou') === id }))
      }
      data.query = screen.query
      data.tag = screen.tag
      if (screen.tag) {
        data.posts = sortPosts(visible.filter(p => tagsIn(p.text).includes(screen.tag))).map(p => pv(p))
        data.tagCount = compact(data.posts.length)
      } else if (q) {
        data.searching = true
        data.accounts = allAccountKeys().map(k => accountOf(k, cache))
          .filter(a => a.name.toLowerCase().includes(q) || a.handle.toLowerCase().includes(q))
          .sort((a, b) => followerCount(b.key) - followerCount(a.key)).slice(0, 8)
          .map(a => ({ ...a, following: !!myKey && isFollowing(myKey, a.key), canFollow: !!myKey && a.key !== myKey }))
        data.tags = [...tagCounts(visible.filter(p => !p.scrubbed)).entries()].filter(([t]) => t.includes(q))
          .sort((a, b) => b[1] - a[1]).slice(0, 6).map(([tag, n]) => ({ tag, count: compact(n) }))
        data.posts = sortPosts(visible.filter(p => String(p.text ?? '').toLowerCase().includes(q) || String(p.location ?? '').toLowerCase().includes(q))).slice(0, 20).map(p => pv(p))
        data.nothing = !data.accounts.length && !data.tags.length && !data.posts.length
      } else {
        const recent = visible.filter(p => !p.scrubbed && !p.history).sort((a, b) => b.created - a.created).slice(0, 80)
        const counts = tagCounts(recent)
        // 0.16.1: the Twitter look shows a city-sized volume ("2.4K posts"), like a real trend. It grows
        // with the tag's posts and how much the crowd engaged with them, so it stays steady between renders.
        const volumeOf = (tag) => {
          const tagged = recent.filter(p => tagsIn(p.text).includes(tag))
          const eng = tagged.reduce((sum, p) => sum + engagementOf(p), 0)
          return compact(Math.round(tagged.length * 37 + eng / 6 + (hashTag(tag) % 90)))
        }
        const xTab = xLook() ? (screen.exploreTab || 'foryou') : 'foryou'
        data.exploreTab = xTab
        data.xTrending = xTab === 'trending'
        data.trending = trendingTags(recent, xTab === 'trending' ? 20 : 8).map((tag, i) => ({ tag, rank: i + 1, count: compact(counts.get(tag) ?? 0), volume: volumeOf(tag) }))
        if (['news', 'sports', 'fun'].includes(xTab)) {
          const match = { news: p => p.kind === 'news' || TOPICS.news.test(p.text ?? '') || TOPICS.crime.test(p.text ?? ''), sports: p => TOPICS.sports.test(p.text ?? '') || TOPICS.casino.test(p.text ?? ''), fun: p => TOPICS.music.test(p.text ?? '') || TOPICS.night.test(p.text ?? '') }[xTab]
          data.topicPosts = visible.filter(p => !p.scrubbed && !p.repostOf && match(p)).sort((a, b) => b.created - a.created).slice(0, 30).map(p => pv(p))
        }
        const followed = new Set(followingKeys(myKey))
        data.suggested = allAccountKeys().filter(k => k !== myKey && !followed.has(k))
          .sort((a, b) => followerCount(b) - followerCount(a)).slice(0, 6)
          .map(k => ({ ...accountOf(k, cache), canFollow: !!myKey }))
        data.reels = visible.filter(p => !p.scrubbed && !p.history && p.reel)
          .sort((a, b) => b.created - a.created).slice(0, 12)
          .map(p => ({ id: p.id, ...reelView(p), account: accountOf(profileKeyOf(p), cache) }))
        data.grid = visible.filter(p => !p.scrubbed && !p.history && imagesOf(p).length)
          .sort((a, b) => engagementOf(b) - engagementOf(a)).slice(0, 18)
          .map(p => ({ id: p.id, src: imagesOf(p)[0], multi: imagesOf(p).length > 1 }))
      }
      break
    }
    case 'activity': {
      const seen = game.user.getFlag(MODULE_ID, 'activitySeen')?.[myKey] ?? 0
      data.items = buildActivity(myKey).map(item => {
        const actors = (item.actors ?? []).map(k => accountOf(k, cache)).filter(Boolean)
        const post = item.postId ? getPost(item.postId) : null
        const first = actors[0]?.name ?? item.fanName ?? L('Activity.Someone')
        const others = Math.max(0, (item.count ?? actors.length) - 1)
        const line = {
          like: others ? L('Activity.LikeMany', { name: first, n: compact(others) }) : L('Activity.Like', { name: first }),
          milestone: L('Activity.Milestone', { n: compact(item.count) }),
          reply: L('Activity.Reply', { name: first }),
          fans: L(Number(item.count) === 1 ? 'Activity.FansOne' : 'Activity.Fans', { n: item.count }),
          quote: L('Activity.Quote', { name: first }),
          repost: L('Activity.Repost', { name: first }),
          mention: L('Activity.Mention', { name: first }),
          follow: L('Activity.Follow', { name: first }),
          request: L('Activity.Request', { name: first })
        }[item.type]
        return {
          ...item,
          icon: { like: 'fa-solid fa-heart', milestone: 'fa-solid fa-fire', reply: 'fa-solid fa-comment', fans: 'fa-solid fa-comments', quote: 'fa-solid fa-quote-left', repost: 'fa-solid fa-retweet', mention: 'fa-solid fa-at', follow: 'fa-solid fa-user-plus', request: 'fa-solid fa-lock' }[item.type],
          actor: actors[0] ?? null,
          faces: actors.slice(0, 6),
          line,
          quote: item.text ? String(item.text).slice(0, 120) : '',
          thumb: post ? imagesOf(post)[0] ?? null : null,
          time: item.ts ? relativeTime(item.ts) : '',
          unread: item.ts > seen,
          canFollowBack: item.type === 'follow' && actors[0] && !isFollowing(myKey, actors[0].key) && !hasRequested(myKey, actors[0].key),
          canApprove: item.type === 'request' && !!actors[0]
        }
      })
      if (myKey && data.items.some(i => i.unread)) {
        const newest = Math.max(...data.items.map(i => i.ts))
        game.user.setFlag(MODULE_ID, 'activitySeen', { ...(game.user.getFlag(MODULE_ID, 'activitySeen') ?? {}), [myKey]: newest })
          .then(() => phoneRef?.refreshHomeScreens())
      }
      if (xLook()) {
        // 0.16.3: Twitter's All / Mentions tabs, and a row of faces on likes and follows.
        const tabNow = screen.activityTab || 'all'
        data.activityTabs = ['all', 'mentions'].map(id => ({ id, label: L(`Activity.Tab.${id}`), active: tabNow === id }))
        if (tabNow === 'mentions') data.items = data.items.filter(i => ['mention', 'reply', 'quote'].includes(i.type))
      }
      break
    }
    case 'profile': {
      const key = screen.profileKey
      const profile = buildProfile(key)
      const stored = getProfiles()[key] ?? {}
      const isMe = !!myKey && myKey === key
      const own = sortPosts(visible.filter(p => profileKeyOf(p) === key))
      const pinned = stored.pinnedPost ? own.find(p => p.id === stored.pinnedPost) : null
      let list = []
      if (screen.profileTab === 'posts') list = pinned ? [pinned, ...own.filter(p => p !== pinned)] : own
      if (screen.profileTab === 'media') list = []
      if (screen.profileTab === 'reels') list = own.filter(p => p.reel)
      if (screen.profileTab === 'replies') list = visible.filter(p => Object.values(p.replies ?? {}).some(r => !r.deleted && profileKeyOf(r) === key)).sort((a, b) => b.created - a.created)
      if (screen.profileTab === 'saved' && isMe) list = Object.entries(saved).filter(([, v]) => v).sort((a, b) => b[1] - a[1]).map(([id]) => getPost(id)).filter(p => p && !p.deleted && (isGM || !p.scrubbed))
      const myFollowing = new Set(followingKeys(myKey))
      const mutuals = realFollowerKeys(stored).filter(k => myFollowing.has(k) && k !== myKey).map(k => accountOf(k, cache))
      const locked = !canSeeAccount(key, myKey, isGM)
      if (locked) list = []
      const live = liveByAccount(myKey).get(key)
      Object.assign(data, {
        locked,
        liveId: live?.id ?? null,
        requested: hasRequested(myKey, key),
        canMessage: (!!myKey || isGM) && !isMe,
        closeFriend: !!myKey && !isMe && isCloseFriend(myKey, key),
        canCloseFriend: !!myKey && !isMe,
        privateDraft: screen.privateDraft ?? !!stored.private,
        badges: locked ? [] : badgesOf(key, all),
        week: (isMe || isGM) && !locked ? weekCard(key, all) : null,
        // Folded to one tidy row until opened (and kept that way while the app is open).
        weekOpen: screen.weekOpen === true,
        gmToolsOpen: !!screen.gmToolsOpen,
        gmTools: isGM && !key.startsWith('p_') ? {
          exposures: Object.entries(EXPOSURE).map(([type, e]) => ({ type, icon: e.icon, label: L(`Exposure.${type}`) })),
          incidents: incidentsFor(key),
          deal: activeDeal(key) ? L('Deal.Active', { brand: activeDeal(key).brand }) : (stored.dealOpen ? L('Deal.Pending') : ''),
          canDeal: tierIndex(followerCount(key)) >= 2,
          canHunt: !hunterOn(key)
        } : null,
        profile: { ...profile, link: stored.link ?? '', hasStory: storyRail(myKey).some(r => r.key === key), joined: joinedLabel(key, stored) },
        isMe,
        canFollow: !!myKey && !isMe,
        following: !!myKey && isFollowing(myKey, key),
        followsYou: !!myKey && !isMe && isFollowing(key, myKey),
        mutuals: mutuals.length ? (mutuals.length > 2 ? L('Profile.MutualsMany', { a: mutuals[0].name, b: mutuals[1].name, n: mutuals.length - 2 }) : L('Profile.Mutuals', { names: mutuals.map(m => m.name).join(' & ') })) : '',
        canEdit: isGM || (isMe && !!identity?.actorId),
        hasPfp: !!stored.pfp,
        editing: screen.editingProfile,
        bioDraft: screen.bioDraft ?? profile.bio,
        handleDraft: screen.handleDraft ?? profile.handle,
        linkDraft: screen.linkDraft ?? stored.link ?? '',
        canEditHandle: !key.startsWith('p_'),
        canAi: isGM && !key.startsWith('p_') && !!game.actors.get(key),
        aiBusy: socialQueue.includes(key),
        followersDraft: screen.followersDraft ?? profile.followers,
        bioMax: BIO_LEN,
        tabs: ['posts', 'media', ...(own.some(p => p.reel) ? ['reels'] : []), 'replies', ...(isMe ? ['saved'] : [])].map(id => ({ id, label: L(`Profile.Tab.${id}`), active: screen.profileTab === id })),
        media: screen.profileTab === 'media' && !locked ? own.filter(p => !p.scrubbed && hasAnyMedia(p)).map(p => p.reel ? { id: p.id, reel: reelView(p) } : { id: p.id, src: imagesOf(p)[0] ?? null, ghost: imagesOf(p).length ? null : ghostView(p), multi: imagesOf(p).length + ghostsOf(p).length > 1 }) : null,
        canTrail: !locked && mapsOn() && typeof context.openApp === 'function' && geotags({ viewer: myKey, key }).length > 0,
        hunter: isGM ? hunterView(key) : null,
        highlights: locked ? [] : highlightsOf(key).map(h => ({ id: h.id, title: h.title, cover: h.cover || Object.values(h.items)[0]?.image })),
        posts: list.map(p => pv(p, { profilePinned: stored.pinnedPost })),
        emptyText: L(`Profile.Empty.${screen.profileTab}`)
      })
      break
    }
    case 'people': {
      const key = screen.profileKey
      const keys = screen.peopleKind === 'followers' ? realFollowerKeys(getProfiles()[key]) : followingKeys(key)
      data.peopleTitle = L(`Profile.${screen.peopleKind === 'followers' ? 'Followers' : 'FollowingCount'}`)
      data.owner = accountOf(key, cache)
      const crowdFans = Math.max(0, followerCount(key) - realFollowerKeys(getProfiles()[key]).length)
      data.crowdNote = screen.peopleKind === 'followers' && crowdFans > 0
        ? L('Profile.CrowdNote', { n: compact(crowdFans) })
        : ''
      data.people = keys.map(k => ({ ...(cityPeopleCard(k) ?? accountOf(k, cache)), following: !!myKey && isFollowing(myKey, k), canFollow: !!myKey && k !== myKey }))
      // 0.20.0: the everyday people they follow, as faces from the city crowd, the rest as a count.
      if (screen.peopleKind === 'following') {
        const extra = crowdFollowingOf(key)
        const shown = crowdFollowSample(key, getCrowd(), extra)
        data.crowdPeople = shown.map(m => ({ id: m.id, name: m.name, handle: m.handle, avatar: m.img || '', initials: crowdInitials(m.name), hue: m.hue, followersLabel: compact(m.followers) }))
        data.crowdNote = extra > shown.length ? L('Profile.CrowdNote', { n: compact(extra - shown.length) }) : ''
      }
      break
    }
    case 'person': {
      // 0.15: someone from the city crowd, tapped from a comment
      const m = crowdMember(screen.crowdId)
      if (!m) { screen.view = screen.back.pop() ?? 'home'; return renderFeed(contentEl, context) }
      const comments = []
      for (const p of visible) {
        for (const r of Object.values(p.replies ?? {})) {
          if (r.deleted || r.crowdId !== m.id) continue
          comments.push({ postId: p.id, on: authorOf(p).handle, html: richText(r.text), created: r.created, timeLabel: timeLabel(r) })
        }
      }
      comments.sort((a, b) => b.created - a.created)
      const day = 24 * 3600 * 1000
      data.person = {
        id: m.id,
        name: m.name,
        handle: m.handle,
        avatar: m.img || '',
        credit: m.img ? m.imgCredit || '' : '',
        initials: crowdInitials(m.name),
        hue: m.hue,
        bio: m.bio,
        area: m.area,
        joinedLabel: L('Crowd.Joined', { year: m.joined }),
        kind: PERSONAS[m.persona]?.label ?? m.persona,
        regular: !!m.regular,
        followersLabel: compact(m.followers),
        followingLabel: compact(m.following),
        // Their own posts are older than the chronicle's feed: a few days to a few weeks back.
        posts: m.posts.map((text, i) => ({ text, age: relativeTime(Date.now() - ((m.n % 5) + 2 + i * (3 + (m.n % 7))) * day) })),
        comments: comments.slice(0, 30)
      }
      break
    }
    case 'compose': {
      const c = screen.compose
      const savedPersona = getSavedPersona()
      const persona = screen.personaDraft ?? savedPersona
      data.compose = {
        ...c,
        isPersona: !!identity?.persona,
        persona,
        personaAvatar: screen.personaAvatar ?? savedPersona.avatar ?? '',
        personaInitials: initialsOf(persona.name || 'Anonymous'),
        images: c.images.map((src, i) => ({ src, i })),
        canAddImage: c.images.length < MAX_IMAGES,
        poll: c.poll ? { options: c.poll.options.map((text, i) => ({ text, i, n: i + 1 })), canAdd: c.poll.options.length < 4, canRemove: c.poll.options.length > 2 } : null,
        quote: c.quoteOf ? buildEmbed(getPost(c.quoteOf), isGM) : null,
        deal: activeDeal(myKey),
        max: maxLen(),
        reel: c.reel ? { ...c.reel, style: photoStyle(c.reel.desc || 'night video', 'draft'), canVideo: game.user.can?.('FILES_BROWSE') !== false } : null,
        places: placeSuggestions(myKey),
        canAddImage: !c.reel && c.images.length < MAX_IMAGES,
        canPost: !!(c.text.trim() || c.images.length || c.quoteOf || c.reel?.desc?.trim() || c.reel?.video)
      }
      break
    }
    case 'inbox': {
      const threads = myThreads(myKey, isGM)
      const requests = threads.filter(x => isRequest(x.thread, x.me))
      const chats = threads.filter(x => !isRequest(x.thread, x.me))
      const show = screen.inboxTab === 'requests' ? requests : chats
      data.inboxTabs = [
        { id: 'chats', label: L('Dm.Chats'), active: screen.inboxTab !== 'requests' },
        { id: 'requests', label: requests.length ? L('Dm.RequestsN', { n: requests.length }) : L('Dm.Requests'), active: screen.inboxTab === 'requests' }
      ]
      data.threads = show.map(({ thread, me: as }) => {
        const msgs = threadMessages(thread)
        const lastMsg = msgs[msgs.length - 1]
        const other = accountOf(otherMember(thread, as), cache)
        return {
          id: thread.id,
          other,
          as: isGM && as !== myKey ? accountOf(as, cache) : null,
          preview: lastMsg?.offer ? L('Dm.OfferPreview', { brand: lastMsg.offer.brand }) : lastMsg?.image && !lastMsg.text ? L('Dm.Photo') : (lastMsg?.from === as ? `${L('Dm.You')}: ` : '') + String(lastMsg?.text ?? '').slice(0, 80),
          time: lastMsg ? relativeTime(lastMsg.created) : '',
          unread: threadUnread(thread, as) > 0,
          live: liveByAccount(myKey).has(other?.key)
        }
      })
      data.inboxEmpty = L(screen.inboxTab === 'requests' ? 'Dm.NoRequests' : 'Dm.Empty')
      break
    }
    case 'thread': {
      const thread = getThread(screen.threadId)
      const members = thread?.members ?? screen.threadMembers ?? []
      const as = thread ? meIn(thread, myKey, isGM) : members[0]
      if (!as) { screen.view = 'inbox'; return renderFeed(contentEl, context) }
      const otherKey = members.find(k => k !== as)
      const msgs = threadMessages(thread)
      const otherRead = thread?.read?.[otherKey] ?? 0
      const lastMine = [...msgs].reverse().find(m => m.from === as)
      data.thread = {
        id: screen.threadId,
        other: accountOf(otherKey, cache),
        as: isGM && as !== myKey ? accountOf(as, cache) : null,
        request: thread ? isRequest(thread, as) : false,
        draft: screen.dmDraft ?? '',
        image: screen.dmImage ?? null,
        typing: (typingIn.get(screen.threadId)?.until ?? 0) > Date.now() && typingIn.get(screen.threadId)?.from !== as,
        suggest: isGM && forgeReady() ? (screen.dmSuggest?.threadId === screen.threadId ? screen.dmSuggest : { options: [] }) : null,
        messages: msgs.map((m, i) => {
          const prev = msgs[i - 1]
          const offer = m.offer ? {
            ...m.offer,
            payoutLabel: money(m.offer.payout),
            open: m.offer.status === 'open',
            canAnswer: m.offer.status === 'open' && m.from !== as,
            statusLabel: L(`Deal.Status.${m.offer.status}`)
          } : null
          return {
            id: m.id,
            mine: m.from === as,
            html: m.text ? richText(m.text) : '',
            image: m.image ?? null,
            offer,
            time: relativeTime(m.created),
            gap: !prev || m.created - prev.created > 15 * 60 * 1000,
            seen: m === lastMine && otherRead >= m.created
          }
        })
      }
      if (thread && threadUnread(thread, as) > 0) writeStore({ [`threads.${thread.id}.read.${as}`]: Date.now() }, { quiet: true })
      break
    }
    case 'live-setup':
      data.liveDraft = screen.liveDraft ?? { title: '', cover: '' }
      data.liveCover = data.liveDraft.cover || me?.avatar || ''
      break
    case 'live': {
      const live = getLive(screen.liveId)
      if (!live) { screen.view = 'home'; return renderFeed(contentEl, context) }
      const key = profileKeyOf(live)
      const isOwn = !!myKey && key === myKey
      const hearts = liveHearts(live)
      const newHearts = screen.lastHearts == null ? 0 : Math.max(0, hearts - screen.lastHearts)
      screen.lastHearts = hearts
      const chat = Object.values(live.chat ?? {}).filter(c => c && !c.deleted).sort((a, b) => a.created - b.created).slice(-40)
      data.live = {
        id: live.id,
        on: liveOn(live),
        account: accountOf(key, cache),
        title: live.title,
        cover: live.cover || accountOf(key, cache)?.avatar || '',
        viewers: compact(liveViewers(live)),
        peak: compact(live.crowd?.peak ?? 0),
        hearts: compact(hearts),
        floating: Array.from({ length: Math.min(8, newHearts) }, (_, i) => ({ x: Math.round(Math.random() * 40), d: i * 140 + Math.round(Math.random() * 100), hue: Math.round(Math.random() * 60) - 30 })),
        isOwn,
        canChat: (!!myKey || isGM) && liveOn(live),
        anon: !!screen.liveAnon,
        draft: screen.liveCommentDraft ?? '',
        duration: relativeTime(live.started),
        chat: chat.map(c => {
          const author = c.crowd ? crowdAuthor(c) : authorOf(c)
          return { id: c.id, author, html: richText(c.text), isHost: !c.crowd && profileKeyOf(c) === key }
        })
      }
      // Being in the room counts as watching (for the viewer count) and is refreshed every render.
      if (myKey && !isOwn && liveOn(live) && Date.now() - (live.watching?.[myKey] ?? 0) > 30 * 1000) writeStore({ [`lives.${live.id}.watching.${myKey}`]: Date.now() }, { quiet: true })
      break
    }
    case 'story-compose':
      data.storyDraft = screen.storyDraft
      break
    case 'story': {
      const s = screen.story
      const rail = storySource(s, myKey)
      const entry = rail.find(r => r.key === s?.keys?.[s.a])
      const story = entry?.stories?.[s.i]
      if (!story) {
        screen.view = 'home'
        screen.story = null
        return renderFeed(contentEl, context)
      }
      const isOwn = profileKeyOf(story) === myKey
      const elapsed = Math.min(STORY_SHOW_MS, Date.now() - s.startedAt)
      data.story = {
        id: story.id,
        image: story.image,
        caption: story.caption ? richText(story.caption) : '',
        account: entry.account,
        time: relativeTime(story.created),
        bars: entry.stories.map((st, i) => ({ done: i < s.i, active: i === s.i })),
        delay: -elapsed,
        isOwn,
        canDelete: !s.hl && (isOwn || isGM),
        views: compact(storyViews(story)),
        viewers: isOwn ? Object.keys(story.views ?? {}).map(k => accountOf(k, cache)).filter(Boolean).slice(0, 8) : [],
        liked: !!(myKey && story.likes?.[myKey]),
        canLike: !s.hl && !!myKey && !isOwn,
        closeFriends: !!story.closeFriends,
        highlight: s.hl ? { title: entry.title, canRemove: entry.key === myKey || isGM } : null,
        canHighlight: !s.hl && isOwn
      }
      if (!s.hl && myKey && !isOwn && !story.views?.[myKey]) writeStore({ [`stories.${story.id}.views.${myKey}`]: Date.now() }, { quiet: true })
      break
    }
  }

  const html = await foundry.applications.handlebars.renderTemplate(`${TEMPLATE_DIR}/app.hbs`, data)
  contentEl.innerHTML = html
  contentEl.scrollTop = prevView === screen.view ? scrollTop : 0
  wireFeed(contentEl, context, screen, identity)
  keepMenuInView(contentEl)
  restoreFocus(contentEl, focus)
  scheduleStory(contentEl, context, screen)
  saveDrafts(screen)
  markSeen(context)
}

/** Advances an open story after it has shown for its full time. Survives live re-renders without restarting. */
function scheduleStory (contentEl, context, screen) {
  clearTimeout(storyTimers.get(contentEl))
  if (screen.view !== 'story' || !screen.story || screen.story.paused) return
  const left = Math.max(50, STORY_SHOW_MS - (Date.now() - screen.story.startedAt))
  storyTimers.set(contentEl, setTimeout(() => {
    if (screen.view === 'story') stepStory(contentEl, context, screen, 1)
  }, left))
}

/** What the story viewer steps through: everyone's stories, or one highlight on a profile. */
function storySource (s, myKey) {
  if (!s?.hl) return storyRail(myKey)
  const h = getProfiles()[s.hl.key]?.highlights?.[s.hl.hid]
  if (!h) return []
  const stories = Object.values(h.items ?? {}).filter(Boolean).sort((a, b) => a.created - b.created).map(it => ({ ...it, authorActorId: s.hl.key.startsWith('p_') ? null : s.hl.key, persona: s.hl.key.startsWith('p_') ? { name: accountOf(s.hl.key)?.name ?? '', handle: s.hl.key.slice(2) } : null, views: {}, likes: {} }))
  return [{ key: s.hl.key, account: accountOf(s.hl.key), stories, title: h.title }]
}

function stepStory (contentEl, context, screen, dir) {
  const s = screen.story
  if (!s) return
  const rail = storySource(s, myProfileKey(resolveIdentity(context)))
  const entry = rail.find(r => r.key === s.keys[s.a])
  let a = s.a
  let i = s.i + dir
  if (!entry || i >= entry.stories.length) { a++; i = 0 }
  if (i < 0) {
    a--
    const prev = rail.find(r => r.key === s.keys[a])
    i = prev ? prev.stories.length - 1 : 0
  }
  if (a < 0) { a = 0; i = 0 }
  if (a >= s.keys.length || !rail.some(r => r.key === s.keys[a])) {
    screen.view = screen.back.pop() ?? 'home'
    screen.story = null
  } else {
    screen.story = { ...s, a, i, startedAt: Date.now(), paused: false }
  }
  return renderFeed(contentEl, context)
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
    queued: dripQueue.length,
    // Nightfeed 0.11: After Dark buttons work without the Forge.
    blindHint: c.blindHint ?? '',
    blindTargets: chronicleActors().filter(a => a.hasPlayerOwner).map(a => ({ id: a.id, name: a.name, selected: a.id === c.blindTarget }))
  }
}

function refreshOpenViews () {
  for (const [contentEl, screen] of [...openScreens.entries()]) {
    if (!contentEl.isConnected || !contentEl.querySelector('.vtm-feed')) {
      openScreens.delete(contentEl)
      clearTimeout(storyTimers.get(contentEl))
      continue
    }
    // Don't yank the composer or a story out from under someone mid-gesture: those views only change on their own actions.
    if (screen.view === 'compose' || screen.view === 'story-compose' || screen.view === 'live-setup') continue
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
    images: [],
    poll: null,
    location: '',
    sponsored: false,
    kind: 'post',
    repostOf: null,
    created: Date.now(),
    chronicleLabel: chronicleStamp(),
    viewsFactor: Math.round((6 + Math.random() * 8) * 10) / 10,
    likes: {},
    replies: {},
    pinned: false,
    scrubbed: false,
    breach: false,
    deleted: false
  }
}

function personaFromScreen (contentEl, screen) {
  const root = contentEl.querySelector('.vtm-feed')
  const name = root?.querySelector('[data-field="persona-name"]')?.value.trim() || screen.personaDraft?.name?.trim() || getSavedPersona().name || 'Anonymous'
  const handle = slugHandle(root?.querySelector('[data-field="persona-handle"]')?.value.trim() || screen.personaDraft?.handle || name)
  const avatar = screen.personaAvatar ?? getSavedPersona().avatar ?? ''
  return { name, handle, avatar }
}

async function submitPost (contentEl, context, screen, identity) {
  if (!identity) return
  captureDrafts(contentEl, screen)
  const c = screen.compose
  const text = c.text.trim()
  const reel = c.reel && (c.reel.desc?.trim() || c.reel.video) ? { desc: String(c.reel.desc ?? '').trim().slice(0, 120), video: c.reel.video || null, secs: reelSeconds(c.reel.desc ?? '', Date.now()) } : null
  if (c.reel && !reel) return ui.notifications.warn(L('Reel.NeedDesc'))
  if (!text && !c.images.length && !c.quoteOf && !reel) return
  if (text.length > maxLen()) return ui.notifications.warn(L('Composer.TooLong', { max: maxLen() }))
  const options = (c.poll?.options ?? []).map(o => String(o ?? '').trim()).filter(Boolean)
  if (c.poll && options.length < 2) return ui.notifications.warn(L('Poll.NeedTwo'))

  const post = {
    ...newPostRecord(identity),
    text,
    images: reel ? [] : c.images.slice(0, MAX_IMAGES),
    image: reel ? null : c.images[0] ?? null,
    reel,
    repostOf: c.quoteOf ?? null,
    location: c.location.trim().slice(0, 60),
    sponsored: !!c.sponsored,
    poll: c.poll ? { options: options.slice(0, 4).map(t => ({ id: foundry.utils.randomID(6), text: t.slice(0, 40) })), votes: {}, closes: Date.now() + POLL_MS } : null
  }
  if (reel) post.viewsFactor = Math.round(post.viewsFactor * REEL_VIEWS * 10) / 10
  if (identity.persona) {
    post.persona = personaFromScreen(contentEl, screen)
    post.kind = c.breaking ? 'news' : 'post'
    await game.user.setFlag(MODULE_ID, 'persona', post.persona)
    screen.personaDraft = null
  }

  knownPostIds.add(post.id)
  screen.compose = DEFAULT_COMPOSE()
  screen.view = 'home'
  screen.back = []
  screen.feedTab = 'all'
  coreUi()?.sound?.('message')
  await writeStore({ [`posts.${post.id}`]: post })
  const key = profileKeyOf(post)
  if (post.sponsored && activeDeal(key)) await completeDeal(key, post.id)
  await renderFeed(contentEl, context)
}

async function submitReply (contentEl, context, screen, identity, postId) {
  if (!identity) return
  const field = contentEl.querySelector(`[data-field="reply"][data-id="${postId}"]`)
  const text = field?.value.trim() ?? ''
  if (!text) return
  if (text.length > maxLen()) return ui.notifications.warn(L('Composer.TooLong', { max: maxLen() }))
  const reply = {
    id: foundry.utils.randomID(),
    authorUserId: game.user.id,
    authorActorId: identity.actorId ?? null,
    authorName: identity.actorId ? game.actors.get(identity.actorId)?.name ?? null : null,
    persona: identity.persona ? personaFromScreen(contentEl, screen) : null,
    text,
    created: Date.now(),
    chronicleLabel: chronicleStamp(),
    deleted: false
  }
  knownReplyCounts.set(postId, (knownReplyCounts.get(postId) ?? 0) + 1)
  screen.replyDrafts[postId] = ''
  field.value = ''
  await writeStore({ [`posts.${postId}.replies.${reply.id}`]: reply })
}

async function submitStory (contentEl, context, screen, identity) {
  if (!identity || !screen.storyDraft?.image) return
  captureDrafts(contentEl, screen)
  const story = {
    id: foundry.utils.randomID(),
    authorUserId: game.user.id,
    authorActorId: identity.actorId ?? null,
    authorName: identity.actorId ? game.actors.get(identity.actorId)?.name ?? null : null,
    persona: identity.persona ? personaFromScreen(contentEl, screen) : null,
    image: screen.storyDraft.image,
    caption: String(screen.storyDraft.caption ?? '').trim().slice(0, 140),
    closeFriends: !!screen.storyDraft.closeFriends,
    created: Date.now(),
    views: {},
    likes: {},
    deleted: false
  }
  const key = profileKeyOf(story)
  story.crowdViews = Math.round((25 + (key ? followerCount(key) : 0)) * (0.08 + Math.random() * 0.12) * growth())
  screen.storyDraft = null
  screen.view = 'home'
  coreUi()?.sound?.('success')
  await writeStore({ [`stories.${story.id}`]: story })
  await renderFeed(contentEl, context)
}

async function saveProfile (contentEl, screen) {
  const key = screen.profileKey
  const root = contentEl.querySelector('.vtm-feed')
  if (!key || !root) return
  const changes = {}
  const field = f => root.querySelector(`[data-field="${f}"]`)
  if (field('bio')) changes[`profiles.${key}.bio`] = field('bio').value.trim().slice(0, BIO_LEN)
  if (field('link')) changes[`profiles.${key}.link`] = field('link').value.trim().slice(0, 60)
  if (field('private')) changes[`profiles.${key}.private`] = !!field('private').checked
  if (field('handle') && !key.startsWith('p_')) changes[`profiles.${key}.handle`] = field('handle').value.trim() ? slugHandle(field('handle').value) : ''
  if (game.user.isGM) {
    const followers = field('followers')
    if (followers && followers.value !== '') {
      const wanted = Math.max(0, Math.round(Number(followers.value) || 0))
      const real = realFollowerKeys(getProfiles()[key]).length
      changes[`profiles.${key}.crowdFollowers`] = Math.max(0, wanted - real)
    }
    const verified = field('verified')?.value
    // true/false force it; null clears the override back to "auto" (by tier).
    if (verified) changes[`profiles.${key}.verified`] = verified === 'yes' ? true : verified === 'no' ? false : null
  }
  screen.editingProfile = false
  screen.bioDraft = screen.handleDraft = screen.linkDraft = screen.followersDraft = screen.privateDraft = null
  await writeStore(changes)
}

const AVATAR_CROP = { aspectRatio: 1, shape: 'circle', outputWidth: 400 }
const BANNER_CROP = { aspectRatio: 3, shape: 'rect', outputWidth: 900 }

/**
 * Phone 0.27+: the phone's own picture sheet (recent Photos, Camera, Browse,
 * or drop/paste), cropped if asked. Older phones get Foundry's FilePicker.
 */
function pickImage (onPick, { title = '', crop = null } = {}) {
  if (typeof phoneRef?.pickImage === 'function') {
    return phoneRef.pickImage({ title, crop }).then(path => { if (path) onPick(path) })
  }
  const FilePickerImpl = foundry.applications?.apps?.FilePicker?.implementation ?? foundry.applications?.apps?.FilePicker ?? globalThis.FilePicker
  new FilePickerImpl({ type: 'image', callback: onPick }).render(true)
}

function attachToCompose (contentEl, context, screen, path) {
  if (!path) return
  if (screen.compose.images.length >= MAX_IMAGES) {
    ui.notifications.warn(`Up to ${MAX_IMAGES} pictures per post.`)
    return
  }
  captureDrafts(contentEl, screen)
  screen.compose.images.push(path)
  renderFeed(contentEl, context)
}

/**
 * Phone 0.27+: drag a picture onto the composer (or paste it anywhere on
 * the phone while composing) to attach it; onto the banner or persona
 * avatar to set those. No-op on older phones.
 */
function wireImageDrops (contentEl, context, screen, identity, root) {
  if (typeof phoneRef?.acceptImageDrops !== 'function') return
  const accept = (el, fn, hint, primary = false) => {
    if (!el) return
    phoneRef.acceptImageDrops(el, fn, { hint })
    if (primary) el.dataset.vtmImagePrimary = '1'
  }
  const compose = root.querySelector('.nf-compose')
  accept(compose, (path) => attachToCompose(contentEl, context, screen, path), 'Drop to attach', true)
  accept(root.querySelector('[data-action="persona-avatar"]'), async (path) => {
    const cropped = await phoneRef.openImageCropper?.(path, AVATAR_CROP) ?? path
    if (!cropped) return
    captureDrafts(contentEl, screen)
    screen.personaAvatar = cropped
    await game.user.setFlag(MODULE_ID, 'persona', { ...getSavedPersona(), avatar: cropped })
    renderFeed(contentEl, context)
  }, 'Drop for the avatar')
  if (screen.profileKey && canEditProfile(screen.profileKey, identity)) {
    accept(root.querySelector('[data-action="profile-avatar"]'), async (path) => {
      const cropped = await phoneRef.openImageCropper?.(path, AVATAR_CROP) ?? path
      if (!cropped) return
      captureDrafts(contentEl, screen)
      writeStore({ [`profiles.${screen.profileKey}.pfp`]: cropped })
    }, 'Drop for the profile picture')
    accept(root.querySelector('.nf-banner'), async (path) => {
      const cropped = await phoneRef.openImageCropper?.(path, BANNER_CROP) ?? path
      if (!cropped) return
      captureDrafts(contentEl, screen)
      writeStore({ [`profiles.${screen.profileKey}.banner`]: cropped })
    }, 'Drop for the banner')
  }
  const storyCompose = root.querySelector('.nf-story--compose')
  if (storyCompose && screen.storyDraft) {
    accept(storyCompose, (path) => {
      captureDrafts(contentEl, screen)
      screen.storyDraft = { ...screen.storyDraft, image: path }
      renderFeed(contentEl, context)
    }, 'Drop to swap the picture', true)
  }
}

/** Phone 0.27+: a picture dropped or pasted on Nightfeed (outside the composer) starts a new post with it. */
function onFeedImage (path, { contentEl } = {}) {
  const screen = contentEl ? openScreens.get(contentEl) : null
  const context = screen?.context
  if (!screen || !context || !resolveIdentity(context)) return false
  captureDrafts(contentEl, screen)
  if (screen.view === 'compose') return attachToCompose(contentEl, context, screen, path)
  screen.compose = { ...DEFAULT_COMPOSE(), images: [path] }
  go(contentEl, context, screen, 'compose')
  return true
}

/** Moves to another view, remembering where we came from for the in-app back arrow. */
function go (contentEl, context, screen, view, patch = {}) {
  captureDrafts(contentEl, screen)
  if (screen.view !== view || patch.profileKey !== undefined) screen.back.push(screen.view)
  if (screen.back.length > 20) screen.back.shift()
  screen.view = view
  screen.menuFor = null
  screen.rtFor = null
  Object.assign(screen, patch)
  contentEl.scrollTop = 0
  return renderFeed(contentEl, context)
}

/** Bottom-tab navigation resets the back stack, like a real app's tab bar. */
function tab (contentEl, context, screen, view, patch = {}) {
  captureDrafts(contentEl, screen)
  if (screen.view === view && view === 'home') screen.cutoff = Date.now()
  screen.back = []
  screen.view = view
  screen.menuFor = null
  screen.editingProfile = false
  Object.assign(screen, patch)
  contentEl.scrollTop = 0
  coreUi()?.sound?.('tap')
  return renderFeed(contentEl, context)
}

function openProfile (contentEl, context, screen, key) {
  if (!key) return
  return go(contentEl, context, screen, 'profile', { profileKey: key, profileTab: 'posts', editingProfile: false, bioDraft: null, handleDraft: null, linkDraft: null, followersDraft: null })
}

function openStories (contentEl, context, screen, key) {
  const rail = storyRail(myProfileKey(resolveIdentity(context)))
  const keys = rail.map(r => r.key)
  const a = Math.max(0, keys.indexOf(key))
  if (!keys.length) return
  const entry = rail[a]
  // Start at the first story this viewer hasn't seen yet.
  const myKey = myProfileKey(resolveIdentity(context))
  const i = Math.max(0, entry.stories.findIndex(s => !s.views?.[myKey]))
  return go(contentEl, context, screen, 'story', { story: { keys, a, i: entry.isMe ? 0 : i, startedAt: Date.now() } })
}

/** The heart burst plays right away; the like is written a beat later so the re-render doesn't cut it short. */
function doubleTapLike (contentEl, postId, identity) {
  const post = getPost(postId)
  if (!post || !identity || post.scrubbed) return
  const card = contentEl.querySelector(`.nf-post[data-id="${postId}"]`)
  if (card) {
    const heart = document.createElement('i')
    heart.className = 'fa-solid fa-heart nf-burst'
    card.querySelector('.nf-media, .nf-body')?.append(heart)
  }
  bursts.set(postId, Date.now() + 700)
  coreUi()?.sound?.('tap')
  if (post.likes?.[identity.key]) return
  setTimeout(() => patchPost(postId, { [`likes.${identity.key}`]: Date.now() }), 650)
}

const myKeyOf = context => myProfileKey(resolveIdentity(context))

/** Scroll up past the top of the home feed to refresh it (mouse wheel or trackpad). */
function wirePullToRefresh (contentEl) {
  if (contentEl.dataset.nfPtr) return
  contentEl.dataset.nfPtr = '1'
  let pull = 0
  let settle = null
  const PULL = 220
  contentEl.addEventListener('wheel', (event) => {
    const screen = openScreens.get(contentEl)
    const indicator = contentEl.querySelector('.nf-ptr')
    if (!screen || screen.view !== 'home' || !indicator || contentEl.scrollTop > 0 || event.deltaY >= 0 || indicator.classList.contains('is-refreshing')) {
      pull = 0
      return
    }
    pull += -event.deltaY
    indicator.style.setProperty('--pull', Math.min(1, pull / PULL).toFixed(2))
    indicator.classList.add('is-pulling')
    clearTimeout(settle)
    if (pull >= PULL) {
      pull = 0
      indicator.classList.add('is-refreshing')
      coreUi()?.sound?.('tap')
      // A shimmer where the new posts will land, until the feed redraws.
      contentEl.querySelector('.nf-list')?.insertAdjacentHTML('afterbegin', '<div class="nf-skeleton" aria-hidden="true"><span class="nf-sk-av"></span><span class="nf-sk-lines"><i></i><i></i><i></i></span></div>'.repeat(2))
      setTimeout(() => {
        screen.cutoff = Date.now()
        if (contentEl.isConnected) renderFeed(contentEl, screen.context)
      }, 650)
      return
    }
    settle = setTimeout(() => {
      pull = 0
      indicator.classList.remove('is-pulling')
      indicator.style.removeProperty('--pull')
    }, 300)
  }, { passive: true })
}

/** Messages between clients that don't belong in the store: typing dots. */
function onSocket (data) {
  if (!data?.threadId) return
  if (data.type === 'typing') typingIn.set(data.threadId, { from: data.from, until: Date.now() + 4500 })
  else if (data.type === 'typing-stop') typingIn.delete(data.threadId)
  else return
  for (const [contentEl, screen] of openScreens) {
    if (!contentEl.isConnected || screen.view !== 'thread' || screen.threadId !== data.threadId) continue
    const dots = contentEl.querySelector('.nf-typing')
    if (!dots) continue
    const thread = getThread(screen.threadId)
    const me = thread ? meIn(thread, myKeyOf(screen.context)) : screen.threadMembers?.[0]
    const show = data.type === 'typing' && data.from !== me
    dots.hidden = !show
    if (show) {
      contentEl.scrollTop = contentEl.scrollHeight
      clearTimeout(dots._hide)
      dots._hide = setTimeout(() => { if ((typingIn.get(data.threadId)?.until ?? 0) <= Date.now()) dots.hidden = true }, 4600)
    }
  }
}

function wireFeed (contentEl, context, screen, identity) {
  const root = contentEl.querySelector('.vtm-feed')
  if (!root) return
  const myKey = myProfileKey(identity)
  wireImageDrops(contentEl, context, screen, identity, root)
  root.querySelector('[data-fold="gm-tools"]')?.addEventListener('toggle', e => { screen.gmToolsOpen = e.currentTarget.open })

  const counter = root.querySelector('[data-role="counter"]')
  const draftField = root.querySelector('[data-field="draft"]')
  const updateCounter = () => {
    if (!counter || !draftField) return
    const max = maxLen()
    const left = max - draftField.value.length
    counter.textContent = left
    counter.classList.toggle('is-low', left < (xLook() ? 20 : 40))
    // 0.16.3: Twitter's ring fills as you type; the number only shows near the end.
    counter.style.setProperty('--pct', String(Math.min(100, Math.round(draftField.value.length / max * 100))))
    counter.classList.toggle('is-over', left < 0)
    root.querySelector('[data-action="post"]')?.toggleAttribute('disabled', !(draftField.value.trim() || screen.compose.images.length || screen.compose.quoteOf || screen.compose.reel?.desc?.trim() || screen.compose.reel?.video))
  }
  draftField?.addEventListener('input', updateCounter)
  updateCounter()
  // The composer glows softly while someone is typing.
  let typingTimer = null
  draftField?.addEventListener('input', () => {
    const box = root.querySelector('.nf-compose')
    box?.classList.add('is-typing')
    clearTimeout(typingTimer)
    typingTimer = setTimeout(() => box?.classList.remove('is-typing'), 900)
  })
  root.querySelector('[data-field="reel-desc"]')?.addEventListener('input', (event) => {
    if (screen.compose.reel) screen.compose.reel.desc = event.currentTarget.value
    root.querySelector('[data-action="post"]')?.toggleAttribute('disabled', !(draftField?.value.trim() || event.currentTarget.value.trim() || screen.compose.reel?.video))
  })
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

  // Search as you type, without losing the caret on re-render.
  let searchTimer = null
  root.querySelector('[data-field="explore-q"]')?.addEventListener('input', (event) => {
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => {
      screen.query = event.target.value
      screen.tag = null
      renderFeed(contentEl, context)
    }, 220)
  })

  root.querySelector('[data-field="breaking"]')?.addEventListener('change', (event) => { screen.compose.breaking = event.currentTarget.checked })
  root.querySelector('[data-field="sponsored"]')?.addEventListener('change', (event) => { screen.compose.sponsored = event.currentTarget.checked })
  root.querySelectorAll('[data-field="city-breaking"]').forEach(el => el.addEventListener('change', (event) => {
    const draft = screen.city.drafts[Number(el.dataset.id)]
    if (draft) draft.breaking = event.currentTarget.checked
  }))
  root.querySelector('[data-field="watch-note"]')?.addEventListener('change', (event) => {
    screen.watchNoteDraft = null
    setWatch({ note: event.currentTarget.value.trim().slice(0, 140) })
  })
  root.querySelector('[data-field="story-close"]')?.addEventListener('change', (event) => {
    if (screen.storyDraft) screen.storyDraft.closeFriends = event.currentTarget.checked
  })
  root.querySelector('[data-field="live-anon"]')?.addEventListener('change', (event) => { screen.liveAnon = event.currentTarget.checked })
  for (const [field, action] of [['dm-draft', 'dm-send'], ['live-comment', 'live-send']]) {
    root.querySelector(`[data-field="${field}"]`)?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        root.querySelector(`[data-action="${action}"]`)?.click()
      }
    })
  }
  // Tell the other side of a chat that someone is typing (at most every 2.5s).
  root.querySelector('[data-field="dm-draft"]')?.addEventListener('input', () => {
    if (Date.now() - lastTypingPing < 2500) return
    lastTypingPing = Date.now()
    const thread = getThread(screen.threadId)
    const as = thread ? meIn(thread, myKeyOf(context)) : screen.threadMembers?.[0]
    if (as && screen.threadId) game.socket?.emit(SOCKET, { type: 'typing', threadId: screen.threadId, from: as })
  })
  // Drafts survive closing the phone.
  let draftTimer = null
  root.addEventListener('input', () => {
    clearTimeout(draftTimer)
    draftTimer = setTimeout(() => {
      if (!contentEl.isConnected) return
      captureDrafts(contentEl, screen)
      saveDrafts(screen)
    }, 600)
  })
  wirePullToRefresh(contentEl)

  // Chats open scrolled to the newest message.
  const liveChat = root.querySelector('.nf-live-chat')
  if (liveChat) liveChat.scrollTop = liveChat.scrollHeight
  if (screen.view === 'thread') contentEl.scrollTop = contentEl.scrollHeight
  root.querySelector('[data-field="heat-note"]')?.addEventListener('change', (event) => {
    screen.heatNoteDraft = null
    setHeat({ note: event.currentTarget.value.trim().slice(0, 140) })
  })

  // Carousel dots follow the swipe.
  root.querySelectorAll('.nf-carousel').forEach(track => track.addEventListener('scroll', () => {
    const index = Math.round(track.scrollLeft / Math.max(1, track.clientWidth))
    track.parentElement.querySelectorAll('.nf-dot').forEach((dot, i) => dot.classList.toggle('is-on', i === index))
  }, { passive: true }))

  // Double-tap a post's text or photo to like it.
  root.querySelectorAll('[data-dbl]').forEach(el => el.addEventListener('dblclick', (event) => {
    event.preventDefault()
    clearTimeout(pendingImageOpen)
    doubleTapLike(contentEl, el.dataset.dbl, identity)
  }))

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]')
    if (!button || !root.contains(button)) {
      if ((screen.menuFor || screen.rtFor || root.querySelector('.nf-shell-menu')) && !event.target.closest('.nf-menu, .nf-rt-menu')) {
        screen.menuFor = null
        screen.rtFor = null
        renderFeed(contentEl, context)
        return
      }
      // 0.16.3 Twitter look: tapping a tweet opens it (a beat later, so a double-tap can still like it).
      const body = xLook() ? event.target.closest('.nf-post:not(.nf-post--focus) > .nf-body, .nf-post:not(.nf-post--focus) > .nf-post-head') : null
      const tweet = body?.closest('.nf-post')?.dataset.id
      if (tweet && !event.target.closest('button, a, input')) {
        clearTimeout(pendingImageOpen)
        pendingImageOpen = setTimeout(() => go(contentEl, context, screen, 'tweet', { tweetId: tweet }), 260)
      }
      return
    }
    const { action, id } = button.dataset
    const post = id ? getPost(id) : null

    switch (action) {
      // ---- the phone's own controls, now in Nightfeed's top bar
      case 'shell-back':
      case 'shell-close':
      case 'shell-min':
      case 'shell-popout':
      case 'shell-rotate': {
        const target = { 'shell-back': 'phone-back', 'shell-close': 'phone-close', 'shell-min': 'phone-minimize', 'shell-popout': 'phone-popout', 'shell-rotate': 'phone-rotate' }[action]
        const real = contentEl.closest('#vtm-phone-frame, .vtm-phone-frame')?.querySelector(`[data-action="${target}"]`)
        if (real) return real.click()
        if (action === 'shell-back') return context.goHome?.()
        return
      }
      case 'shell-more':
        screen.shellMenu = !contentEl.querySelector('.nf-shell-menu')
        return renderFeed(contentEl, context)
      case 'rt-menu':
        captureDrafts(contentEl, screen)
        screen.rtFor = screen.rtFor === id ? null : id
        screen.menuFor = null
        return renderFeed(contentEl, context)
      case 'retweet': {
        // 0.16.3: a plain retweet straight from the menu (tap again to undo it).
        screen.rtFor = null
        if (!identity || !post) return renderFeed(contentEl, context)
        const mineRt = myRetweetOf(id, identity)
        if (mineRt) return patchPost(mineRt.id, { deleted: true })
        const rt = { ...newPostRecord(identity), text: '', images: [], image: null, reel: null, repostOf: id, location: '', sponsored: false, poll: null }
        if (identity.persona) { rt.persona = personaFromScreen(contentEl, screen); rt.kind = 'post' }
        knownPostIds.add(rt.id)
        coreUi()?.sound?.('success')
        return writeStore({ [`posts.${rt.id}`]: rt })
      }
      case 'explore-tab':
        screen.exploreTab = button.dataset.tab
        return renderFeed(contentEl, context)
      case 'activity-tab':
        screen.activityTab = button.dataset.tab
        return renderFeed(contentEl, context)
      case 'game-toggle':
        screen.gameOpen = screen.gameOpen !== true
        return renderFeed(contentEl, context)
      case 'week-toggle':
        screen.weekOpen = screen.weekOpen !== true
        return renderFeed(contentEl, context)

      // ---- navigation
      case 'tab-home': return tab(contentEl, context, screen, 'home')
      case 'tab-explore': return tab(contentEl, context, screen, 'explore', { tag: null })
      case 'tab-activity': return tab(contentEl, context, screen, 'activity')
      case 'tab-profile': return myKey && tab(contentEl, context, screen, 'profile', { profileKey: myKey, profileTab: 'posts' })
      case 'compose':
        if (!identity) return
        if (button.dataset.quote) screen.compose = { ...DEFAULT_COMPOSE(), quoteOf: button.dataset.quote }
        if (button.dataset.reel && !screen.compose.reel) screen.compose = { ...screen.compose, images: [], reel: { desc: '', video: null } }
        if (activeDeal(myKey) && !screen.compose.text && !screen.compose.images.length) screen.compose.sponsored = true
        return go(contentEl, context, screen, 'compose')
      case 'back': {
        captureDrafts(contentEl, screen)
        screen.view = screen.back.pop() ?? 'home'
        screen.editingProfile = false
        screen.menuFor = null
        if (screen.view === 'story') screen.view = 'home'
        contentEl.scrollTop = 0
        return renderFeed(contentEl, context)
      }
      case 'feed-tab':
        captureDrafts(contentEl, screen)
        screen.feedTab = button.dataset.tab
        screen.cutoff = Date.now()
        contentEl.scrollTop = 0
        return renderFeed(contentEl, context)
      case 'show-new':
        screen.cutoff = Date.now()
        contentEl.scrollTop = 0
        return renderFeed(contentEl, context)
      case 'profile':
        return openProfile(contentEl, context, screen, button.dataset.key)
      case 'crowd':
        if (!crowdMember(button.dataset.id)) return
        coreUi()?.sound?.('tap')
        return go(contentEl, context, screen, 'person', { crowdId: button.dataset.id })
      case 'crowd-regular': {
        if (!game.user.isGM) return
        const m = crowdMember(button.dataset.id)
        if (!m) return
        const st = crowdState()
        await saveCrowd({ edits: { ...st.edits, [m.id]: { ...(st.edits?.[m.id] ?? {}), regular: !m.regular } } })
        return renderFeed(contentEl, context)
      }
      case 'crowd-remove': {
        if (!game.user.isGM) return
        const st = crowdState()
        await saveCrowd({ removed: { ...st.removed, [button.dataset.id]: true } })
        screen.view = screen.back.pop() ?? 'home'
        return renderFeed(contentEl, context)
      }
      case 'profile-tab':
        captureDrafts(contentEl, screen)
        screen.profileTab = button.dataset.tab
        return renderFeed(contentEl, context)
      case 'people':
        return go(contentEl, context, screen, 'people', { peopleKind: button.dataset.kind })
      case 'tag': {
        const tag = String(button.dataset.tag ?? '').toLowerCase()
        if (tag.startsWith('@')) {
          const handle = tag.slice(1)
          const key = allAccountKeys().find(k => accountOf(k)?.handle?.toLowerCase() === handle)
          return key ? openProfile(contentEl, context, screen, key) : null
        }
        return go(contentEl, context, screen, 'explore', { tag: tag.startsWith('#') ? tag : `#${tag}`, query: '' })
      }
      case 'clear-search':
        screen.query = ''
        screen.tag = null
        return renderFeed(contentEl, context)

      // ---- posting
      case 'post': return submitPost(contentEl, context, screen, identity)
      case 'reply': return submitReply(contentEl, context, screen, identity, id)
      case 'cancel-compose':
        screen.compose = DEFAULT_COMPOSE()
        screen.view = screen.back.pop() ?? 'home'
        return renderFeed(contentEl, context)
      case 'attach-image':
        if (screen.compose.images.length >= MAX_IMAGES) return
        return pickImage((path) => {
          captureDrafts(contentEl, screen)
          screen.compose.images.push(path)
          renderFeed(contentEl, context)
        }, { title: 'Add to post' })
      case 'remove-image':
        captureDrafts(contentEl, screen)
        screen.compose.images.splice(Number(button.dataset.index), 1)
        return renderFeed(contentEl, context)
      case 'add-poll':
        captureDrafts(contentEl, screen)
        screen.compose.poll = screen.compose.poll ? null : { options: ['', ''] }
        return renderFeed(contentEl, context)
      case 'poll-add-option':
        captureDrafts(contentEl, screen)
        if (screen.compose.poll?.options.length < 4) screen.compose.poll.options.push('')
        return renderFeed(contentEl, context)
      case 'poll-remove-option':
        captureDrafts(contentEl, screen)
        if (screen.compose.poll?.options.length > 2) screen.compose.poll.options.splice(Number(button.dataset.index), 1)
        return renderFeed(contentEl, context)
      case 'add-location':
        captureDrafts(contentEl, screen)
        screen.compose.showLocation = !screen.compose.showLocation
        if (!screen.compose.showLocation) screen.compose.location = ''
        await renderFeed(contentEl, context)
        contentEl.querySelector('[data-field="location"]')?.focus()
        return
      case 'cancel-quote':
        captureDrafts(contentEl, screen)
        screen.compose.quoteOf = null
        return renderFeed(contentEl, context)
      case 'persona-avatar':
        return pickImage((path) => {
          captureDrafts(contentEl, screen)
          screen.personaAvatar = path
          game.user.setFlag(MODULE_ID, 'persona', { ...getSavedPersona(), avatar: path }).then(() => renderFeed(contentEl, context))
        }, { title: 'Avatar', crop: AVATAR_CROP })

      // ---- stories
      case 'story-open':
        return openStories(contentEl, context, screen, button.dataset.key)
      case 'story-new':
        if (!identity) return
        return pickImage((path) => {
          captureDrafts(contentEl, screen)
          screen.storyDraft = { image: path, caption: '' }
          go(contentEl, context, screen, 'story-compose')
        }, { title: 'New story' })
      case 'story-share': return submitStory(contentEl, context, screen, identity)
      case 'story-cancel':
        screen.storyDraft = null
        screen.view = screen.back.pop() ?? 'home'
        return renderFeed(contentEl, context)
      case 'story-next': return stepStory(contentEl, context, screen, 1)
      case 'story-prev': return stepStory(contentEl, context, screen, -1)
      case 'story-close':
        screen.story = null
        screen.view = screen.back.pop() ?? 'home'
        if (screen.view === 'story') screen.view = 'home'
        return renderFeed(contentEl, context)
      case 'story-like': {
        const story = findStore()?.getFlag(MODULE_ID, 'stories')?.[id]
        if (!story || !myKey) return
        coreUi()?.sound?.('tap')
        return writeStore({ [`stories.${id}.likes.${myKey}`]: story.likes?.[myKey] ? false : Date.now() })
      }
      case 'story-delete': {
        const story = findStore()?.getFlag(MODULE_ID, 'stories')?.[id]
        if (!story || !(game.user.isGM || profileKeyOf(story) === myKey)) return
        await writeStore({ [`stories.${id}.deleted`]: true })
        return stepStory(contentEl, context, screen, 1)
      }

      // ---- post interactions
      case 'like':
        if (!post || !identity) return
        if (!post.likes?.[identity.key]) coreUi()?.sound?.('tap')
        return patchPost(id, { [`likes.${identity.key}`]: post.likes?.[identity.key] ? false : Date.now() })
      case 'save': {
        const holder = savedHolder(context)
        if (!holder || !post) return
        const current = getSaved(context)
        await holder.setFlag(MODULE_ID, 'saved', { ...current, [id]: current[id] ? null : Date.now() })
        if (!current[id]) coreUi()?.toast?.(L('Post.SavedToast'), { title: appLabel(), tone: 'accent' })
        return renderFeed(contentEl, context)
      }
      case 'vote': {
        if (!post?.poll || !myKey || post.poll.votes?.[myKey]) return
        coreUi()?.sound?.('tap')
        return writeStore({ [`posts.${id}.poll.votes.${myKey}`]: button.dataset.option })
      }
      case 'toggle-replies':
        if (xLook() && screen.view !== 'tweet') return go(contentEl, context, screen, 'tweet', { tweetId: id })
        if (xLook()) return contentEl.querySelector(`[data-field="reply"][data-id="${id}"]`)?.focus()
        captureDrafts(contentEl, screen)
        if (screen.expanded.has(id)) screen.expanded.delete(id)
        else screen.expanded.add(id)
        await renderFeed(contentEl, context)
        if (screen.expanded.has(id)) contentEl.querySelector(`[data-field="reply"][data-id="${id}"]`)?.focus()
        return
      case 'menu':
        captureDrafts(contentEl, screen)
        screen.menuFor = screen.menuFor === id ? null : id
        return renderFeed(contentEl, context)
      case 'delete':
        if (!post || !isMine(post, identity)) return
        screen.menuFor = null
        return patchPost(id, { deleted: true })
      case 'pin-profile': {
        if (!post || !myKey || !isMine(post, identity)) return
        screen.menuFor = null
        const current = getProfiles()[myKey]?.pinnedPost
        return writeStore({ [`profiles.${myKey}.pinnedPost`]: current === id ? null : id })
      }
      case 'delete-reply': {
        const postId = button.dataset.post
        const reply = getPost(postId)?.replies?.[id]
        if (!reply || !(game.user.isGM || isMine(reply, identity))) return
        return writeStore({ [`posts.${postId}.replies.${id}.deleted`]: true })
      }
      case 'image': {
        // Wait a beat so a double-tap can claim the gesture as a like instead.
        clearTimeout(pendingImageOpen)
        const src = button.dataset.src
        pendingImageOpen = setTimeout(() => phoneRef?.openImageViewer?.(src), 260)
        return
      }
      case 'open-post': {
        captureDrafts(contentEl, screen)
        const target = getPost(id)
        if (!target) return
        if (xLook()) return go(contentEl, context, screen, 'tweet', { tweetId: id })
        screen.expanded.add(id)
        return openProfile(contentEl, context, screen, profileKeyOf(target))
      }

      // ---- profiles
      case 'follow': {
        const target = button.dataset.key || screen.profileKey
        if (!myKey || !target || myKey === target) return
        const now = isFollowing(myKey, target)
        // Private accounts get a request instead; tapping again withdraws it.
        if (!now && isPrivate(target) && !game.user.isGM) {
          return writeStore({ [`profiles.${target}.requests.${myKey}`]: hasRequested(myKey, target) ? false : Date.now() })
        }
        if (!now) coreUi()?.sound?.('success')
        // 0.20.0: an unfollowed city account stays unfollowed (it was followed from the seed).
        return writeStore({ [`profiles.${target}.followers.${myKey}`]: now ? false : Date.now(), [`profiles.${target}.requests.${myKey}`]: false, [`profiles.${myKey}.unfollowed.${target}`]: now })
      }
      case 'edit-profile':
        captureDrafts(contentEl, screen)
        screen.editingProfile = !screen.editingProfile
        screen.bioDraft = screen.handleDraft = screen.linkDraft = screen.followersDraft = null
        return renderFeed(contentEl, context)
      case 'save-profile':
        return saveProfile(contentEl, screen)
      case 'banner':
        if (!screen.profileKey || !canEditProfile(screen.profileKey, identity)) return
        return pickImage((path) => {
          captureDrafts(contentEl, screen)
          writeStore({ [`profiles.${screen.profileKey}.banner`]: path })
        }, { title: L('Profile.Banner'), crop: BANNER_CROP })
      // 0.13.3: the profile picture, for the GM on any account and a player on their own
      case 'profile-avatar':
        if (!screen.profileKey || !canEditProfile(screen.profileKey, identity)) return
        return pickImage((path) => {
          captureDrafts(contentEl, screen)
          writeStore({ [`profiles.${screen.profileKey}.pfp`]: path })
        }, { title: L('Profile.Picture'), crop: AVATAR_CROP })
      case 'remove-avatar':
        if (!screen.profileKey || !canEditProfile(screen.profileKey, identity)) return
        return writeStore({ [`profiles.${screen.profileKey}.pfp`]: '' })
      case 'remove-banner':
        if (!screen.profileKey || !canEditProfile(screen.profileKey, identity)) return
        return writeStore({ [`profiles.${screen.profileKey}.banner`]: '' })
      case 'ai-profile':
        if (!game.user.isGM || !screen.profileKey || screen.profileKey.startsWith('p_')) return
        openSetup(game.actors.get(screen.profileKey))
        return

      // ---- reels
      case 'add-reel':
        captureDrafts(contentEl, screen)
        screen.compose.reel = screen.compose.reel ? null : { desc: '', video: null }
        if (screen.compose.reel) screen.compose.images = []
        await renderFeed(contentEl, context)
        contentEl.querySelector('[data-field="reel-desc"]')?.focus()
        return
      case 'reel-video': {
        captureDrafts(contentEl, screen)
        const FP = foundry.applications?.apps?.FilePicker?.implementation ?? foundry.applications?.apps?.FilePicker ?? globalThis.FilePicker
        if (!FP) return
        return new FP({ type: 'video', callback: (path) => {
          if (!screen.compose.reel) return
          screen.compose.reel.video = path
          renderFeed(contentEl, context)
        } }).render(true)
      }
      case 'reel-remove-video':
        captureDrafts(contentEl, screen)
        if (screen.compose.reel) screen.compose.reel.video = null
        return renderFeed(contentEl, context)
      case 'reel-play': {
        const video = button.querySelector('video')
        if (!video) return
        if (video.paused) {
          root.querySelectorAll('.nf-reel video').forEach(v => { if (v !== video) v.pause() })
          video.muted = false
          video.play().catch(() => { video.muted = true; video.play().catch(() => {}) })
        } else video.pause()
        button.classList.toggle('is-playing', !video.paused)
        return
      }

      // ---- places (the Maps app)
      case 'trail':
        if (!screen.profileKey || typeof context.openApp !== 'function') return
        return context.openApp('vtm-chronicle-phone-map', { feedTrail: screen.profileKey })
      case 'geo': {
        if (!post?.geo || typeof context.openApp !== 'function') return
        return context.openApp('vtm-chronicle-phone-map', { focus: { lat: post.geo.lat, lng: post.geo.lng, label: post.location } })
      }

      // ---- hunters (GM)
      case 'gm-hunter': {
        if (!game.user.isGM || !screen.profileKey) return
        await spawnHunter(screen.profileKey)
        return renderFeed(contentEl, context)
      }
      case 'hunter-next': {
        const h = getHunters()[id]
        if (!game.user.isGM || !h) return
        if (aiCityOn()) ui.notifications.info(L('Ai.Writing'))
        await advanceHunter(h)
        return renderFeed(contentEl, context)
      }
      case 'hunter-off':
        if (!game.user.isGM) return
        await callOffHunter(id)
        ui.notifications.info(L('Hunter.CalledOff'))
        return renderFeed(contentEl, context)

      // ---- story highlights
      case 'story-highlight': {
        const story = getAllStories().find(st => st.id === id)
        if (!story || !myKey) return
        if (screen.story) screen.story.paused = true
        clearTimeout(storyTimers.get(contentEl))
        await addToHighlight(myKey, story)
        if (screen.story) screen.story = { ...screen.story, paused: false, startedAt: Date.now() }
        return renderFeed(contentEl, context)
      }
      case 'highlight-open': {
        const key = button.dataset.key
        if (!getProfiles()[key]?.highlights?.[button.dataset.hid]) return
        return go(contentEl, context, screen, 'story', { story: { keys: [key], a: 0, i: 0, startedAt: Date.now(), hl: { key, hid: button.dataset.hid } } })
      }
      case 'hl-remove': {
        const hl = screen.story?.hl
        if (!hl || !(game.user.isGM || hl.key === myKey)) return
        await writeStore({ [`profiles.${hl.key}.highlights.${hl.hid}.items.-=${id}`]: null })
        return stepStory(contentEl, context, screen, 0)
      }

      // ---- create sheet
      case 'create':
        if (!identity) return
        captureDrafts(contentEl, screen)
        screen.sheet = true
        coreUi()?.sound?.('open')
        return renderFeed(contentEl, context)
      case 'sheet-close': return renderFeed(contentEl, context)
      case 'status-toggle':
        if (!game.user.isGM) return
        captureDrafts(contentEl, screen)
        screen.statusOpen = !screen.statusOpen
        return renderFeed(contentEl, context)
      case 'sheet-live':
        screen.liveDraft = { title: '', cover: '' }
        return go(contentEl, context, screen, 'live-setup')

      // ---- direct messages
      case 'inbox':
        return go(contentEl, context, screen, 'inbox', { inboxTab: 'chats' })
      case 'inbox-tab':
        screen.inboxTab = button.dataset.tab
        return renderFeed(contentEl, context)
      case 'dm-open': {
        const target = button.dataset.key || screen.profileKey
        if (!myKey) return ui.notifications.warn(L('Dm.NeedPersona'))
        if (!target || target === myKey) return
        return go(contentEl, context, screen, 'thread', { threadId: threadIdFor(myKey, target), threadMembers: [myKey, target], dmDraft: savedDmDraft(threadIdFor(myKey, target)), dmImage: null })
      }
      case 'thread-open': {
        const thread = getThread(id)
        if (!thread) return
        return go(contentEl, context, screen, 'thread', { threadId: id, threadMembers: thread.members, dmDraft: savedDmDraft(id), dmImage: null })
      }
      case 'dm-send': {
        captureDrafts(contentEl, screen)
        const thread = getThread(screen.threadId)
        const as = thread ? meIn(thread, myKey) : screen.threadMembers?.[0]
        const to = (thread?.members ?? screen.threadMembers ?? []).find(k => k !== as)
        if (!as || !to || (!screen.dmDraft.trim() && !screen.dmImage)) return
        const text = screen.dmDraft
        const image = screen.dmImage
        screen.dmDraft = ''
        screen.dmImage = null
        const field = contentEl.querySelector('[data-field="dm-draft"]')
        if (field) field.value = ''
        coreUi()?.sound?.('message')
        lastTypingPing = 0
        game.socket?.emit(SOCKET, { type: 'typing-stop', threadId: threadIdFor(as, to), from: as })
        await sendDm({ from: as, to, text, image, persona: as.startsWith('p_') ? (as === myKey ? getSavedPersona() : null) : null })
        await renderFeed(contentEl, context)
        contentEl.querySelector('[data-field="dm-draft"]')?.focus()
        return
      }
      case 'dm-image':
        return pickImage((path) => {
          captureDrafts(contentEl, screen)
          screen.dmImage = path
          renderFeed(contentEl, context)
        }, { title: 'Send a picture' })
      case 'dm-remove-image':
        captureDrafts(contentEl, screen)
        screen.dmImage = null
        return renderFeed(contentEl, context)
      case 'dm-accept': {
        const thread = getThread(screen.threadId)
        const as = meIn(thread, myKey)
        if (!thread || !as) return
        return writeStore({ [`threads.${thread.id}.accepted.${as}`]: true })
      }
      case 'dm-decline': {
        const thread = getThread(screen.threadId)
        const as = meIn(thread, myKey)
        if (!thread || !as) return
        screen.view = 'inbox'
        screen.back = screen.back.filter(v => v !== 'thread')
        return writeStore({ [`threads.${thread.id}.hiddenFor.${as}`]: Date.now() })
      }
      case 'deal-accept':
      case 'deal-decline': {
        const thread = getThread(button.dataset.thread)
        const as = meIn(thread, myKey)
        if (!as) return
        coreUi()?.sound?.(action === 'deal-accept' ? 'success' : 'tap')
        return answerDeal(thread.id, button.dataset.msg, as, action === 'deal-accept')
      }

      // ---- live
      case 'live-cover':
        return pickImage((path) => {
          captureDrafts(contentEl, screen)
          screen.liveDraft = { ...(screen.liveDraft ?? {}), cover: path }
          renderFeed(contentEl, context)
        }, { title: 'Live cover' })
      case 'live-start': {
        captureDrafts(contentEl, screen)
        if (!identity) return
        const draft = screen.liveDraft ?? {}
        const live = {
          id: foundry.utils.randomID(),
          authorUserId: game.user.id,
          authorActorId: identity.actorId ?? null,
          authorName: identity.actorId ? game.actors.get(identity.actorId)?.name ?? null : null,
          persona: identity.persona ? personaFromScreen(contentEl, screen) : null,
          title: String(draft.title ?? '').trim().slice(0, 80),
          cover: draft.cover || '',
          started: Date.now(),
          ended: null,
          chat: {},
          hearts: {},
          watching: {},
          crowd: { viewers: 0, peak: 0, hearts: 0 },
          deleted: false
        }
        knownLiveIds.add(live.id)
        screen.liveDraft = null
        screen.lastHearts = null
        coreUi()?.sound?.('success')
        await writeStore({ [`lives.${live.id}`]: live })
        screen.back = []
        return go(contentEl, context, screen, 'live', { liveId: live.id })
      }
      case 'live-open':
        screen.lastHearts = null
        screen.liveCommentDraft = ''
        return go(contentEl, context, screen, 'live', { liveId: id })
      case 'live-close':
        screen.view = screen.back.pop() ?? 'home'
        if (screen.view === 'live' || screen.view === 'live-setup') screen.view = 'home'
        return renderFeed(contentEl, context)
      case 'live-end': {
        const live = getLive(screen.liveId)
        if (!live || !(game.user.isGM || profileKeyOf(live) === myKey)) return
        coreUi()?.sound?.('close')
        return writeStore({ [`lives.${live.id}.ended`]: Date.now() })
      }
      case 'live-heart': {
        const live = getLive(screen.liveId)
        const who = myKey ?? `gm_${game.user.id}`
        if (!liveOn(live)) return
        // Show it right away; the store write catches up.
        const box = contentEl.querySelector('.nf-live-hearts')
        if (box) {
          const heart = document.createElement('i')
          heart.className = 'fa-solid fa-heart nf-float'
          heart.style.setProperty('--x', `${Math.round(Math.random() * 40)}px`)
          box.append(heart)
          setTimeout(() => heart.remove(), 1800)
        }
        screen.lastHearts = (screen.lastHearts ?? 0) + 1
        return writeStore({ [`lives.${live.id}.hearts.${who}`]: (Number(live.hearts?.[who]) || 0) + 1 }, { quiet: true })
      }
      case 'live-send': {
        captureDrafts(contentEl, screen)
        const live = getLive(screen.liveId)
        const text = screen.liveCommentDraft.trim().slice(0, 200)
        if (!liveOn(live) || !text) return
        const cid = foundry.utils.randomID()
        const anon = game.user.isGM && screen.liveAnon
        const stranger = anon ? crowdFor({ text: live.title ?? '' }, 1)[0] : null
        const handle = anon ? stranger?.handle ?? fanHandle() : null
        const comment = anon
          ? { id: cid, crowd: true, handle, ...(stranger ? { crowdId: stranger.id } : {}), text, created: Date.now() }
          : { id: cid, authorUserId: game.user.id, authorActorId: identity?.actorId ?? null, authorName: identity?.actorId ? game.actors.get(identity.actorId)?.name ?? null : null, persona: identity?.persona ? personaFromScreen(contentEl, screen) : null, text, created: Date.now() }
        screen.liveCommentDraft = ''
        const field = contentEl.querySelector('[data-field="live-comment"]')
        if (field) field.value = ''
        await writeStore({ [`lives.${live.id}.chat.${cid}`]: comment })
        contentEl.querySelector('[data-field="live-comment"]')?.focus()
        return
      }

      // ---- privacy & close friends
      case 'close-friend': {
        const target = button.dataset.key || screen.profileKey
        if (!myKey || !target || target === myKey) return
        coreUi()?.sound?.('tap')
        return writeStore({ [`profiles.${myKey}.closeFriends.${target}`]: isCloseFriend(myKey, target) ? false : Date.now() })
      }
      case 'approve-request':
      case 'decline-request': {
        const who = button.dataset.key
        if (!myKey || !who) return
        const changes = { [`profiles.${myKey}.requests.${who}`]: false }
        if (action === 'approve-request') changes[`profiles.${myKey}.followers.${who}`] = Date.now()
        return writeStore(changes)
      }
    }

    if (!game.user.isGM) return
    if (action.startsWith('city-')) return cityAction(action, button, contentEl, context, screen)
    screen.menuFor = null
    switch (action) {
      case 'heat-up':
        return setHeat({ level: Math.min(HEAT_MAX, getHeat().level + 1) })
      case 'heat-down':
        return setHeat({ level: Math.max(0, getHeat().level - 1) })
      case 'watch-up':
        return setWatch({ level: Math.min(HEAT_MAX, getWatch().level + 1) })
      case 'watch-down':
        return setWatch({ level: Math.max(0, getWatch().level - 1) })
      case 'gm-expose': {
        const key = screen.profileKey
        if (!key) return
        if (aiCityOn()) ui.notifications.info(L('Ai.Writing'))
        await exposeAccount(key, button.dataset.type)
        coreUi()?.toast?.(L('Exposure.Posted'), { title: appLabel(), tone: 'warn' })
        return
      }
      case 'open-prompts':
        return openPromptEditor(button.dataset.job || null)
      case 'badge-give': {
        const key = screen.profileKey
        const field = contentEl.querySelector('[data-field="badge-label"]')
        const label = field?.value.trim().slice(0, 30)
        if (!key || !label) return
        field.value = ''
        coreUi()?.sound?.('success')
        return writeStore({ [`profiles.${key}.badges.${foundry.utils.randomID()}`]: { label, given: Date.now() } })
      }
      case 'badge-remove': {
        const key = screen.profileKey
        if (!key || !button.dataset.badge) return
        return writeStore({ [`profiles.${key}.badges.${button.dataset.badge}`]: null })
      }
      case 'dm-suggest': {
        captureDrafts(contentEl, screen)
        const thread = getThread(screen.threadId)
        const members = thread?.members ?? screen.threadMembers ?? []
        const as = thread ? meIn(thread, myKey) : members[0]
        const otherKey = members.find(k => k !== as)
        if (!as || !otherKey) return
        const a = accountOf(as)
        const o = accountOf(otherKey)
        const history = threadMessages(thread).slice(-14).map(m => {
          const who = m.from === as ? a?.name : o?.name
          const extra = `${m.offer ? `[brand offer from ${m.offer.brand}: ${m.offer.product}, ${money(m.offer.payout)}] ` : ''}${m.image ? '[photo] ' : ''}`
          return `${who}: ${extra}${m.text ?? ''}`.trim()
        }).join('\n') || '(no messages yet: write an opening message)'
        const threadId = screen.threadId
        screen.dmSuggest = { threadId, busy: true, options: [] }
        await renderFeed(contentEl, context)
        try {
          const options = await writeDmReplies({
            persona: a?.name ?? 'someone',
            personaBio: getProfiles()[as]?.bio || '(no bio)',
            other: `${o?.name ?? 'someone'} (@${o?.handle ?? ''})`,
            otherBio: getProfiles()[otherKey]?.bio || '(no bio)',
            history,
            heat: heatLine()
          })
          screen.dmSuggest = { threadId, busy: false, options, error: options.length ? '' : L('Dm.SuggestFailed') }
        } catch (err) {
          screen.dmSuggest = { threadId, busy: false, options: [], error: err?.message ?? L('Dm.SuggestFailed') }
        }
        if (openScreens.get(contentEl)?.view === 'thread') await renderFeed(contentEl, context)
        return
      }
      case 'dm-use': {
        const text = screen.dmSuggest?.options?.[Number(button.dataset.i)]
        if (!text) return
        const field = contentEl.querySelector('[data-field="dm-draft"]')
        if (field) field.value = text
        screen.dmDraft = text
        screen.dmSuggest = null
        await renderFeed(contentEl, context)
        const fresh = contentEl.querySelector('[data-field="dm-draft"]')
        fresh?.focus()
        fresh?.setSelectionRange?.(text.length, text.length)
        return
      }
      case 'gm-deal': {
        const key = screen.profileKey
        if (!key) return
        if (aiCityOn()) ui.notifications.info(L('Ai.Writing'))
        const deal = await sendDeal(key, { quiet: false })
        ui.notifications.info(L('Deal.Sent', { brand: deal.brand, payout: money(deal.payout) }))
        return
      }
      case 'pin':
        return post && patchPost(id, { pinned: !post.pinned })
      case 'scrub':
        return post && patchPost(id, { scrubbed: !post.scrubbed })
      case 'sponsor':
        return post && patchPost(id, { sponsored: !post.sponsored })
      case 'gm-delete':
        return post && patchPost(id, { deleted: true })
      case 'boost':
        return post && boostPost(id)
      case 'gm-replies':
        screen.menuFor = null
        return post && openReplyWriter(id)
      case 'flop':
        return post && flopPost(id)
      case 'breach': {
        if (!post) return
        const marking = !post.breach
        await patchPost(id, { breach: marking })
        if (marking) await applyBreach(post)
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
    case 'city-one': {
      const acc = pickAccount(getRoster(), { afterDark: afterDarkShare() })
      if (acc) await postCity(acc, cityDraft(acc))
      return rerender()
    }
    case 'city-fill': {
      if (city.busy) return
      city.busy = true
      city.error = ''
      await rerender()
      try {
        const n = await fillFeed({ count: 10, hours: 6, source: forgeReady() ? 'ai' : 'builtin' })
        ui.notifications.info(L('CityApp.Filled', { count: n }))
      } catch (err) {
        console.error(`${MODULE_ID} | fill the feed failed`, err)
        city.error = err.message
      } finally {
        city.busy = false
      }
      return rerender()
    }
    case 'city-accounts':
      openCityManager('accounts')
      return
    case 'city-thirst':
      await postAfterDark(thirstTrap())
      return rerender()
    case 'city-gossip':
      await postAfterDark(gossipPost(getHeat().level))
      return rerender()
    case 'city-blind': {
      const root = contentEl.querySelector('.vtm-feed')
      city.blindTarget = root?.querySelector('[data-field="city-blind-target"]')?.value || ''
      city.blindHint = root?.querySelector('[data-field="city-blind-hint"]')?.value.trim() ?? ''
      const draft = blindItem(city.blindHint)
      const id = await postAfterDark(draft)
      // The GM can see who it was about; players only see the hint.
      if (id && city.blindTarget) await writeStore({ [`posts.${id}.blindAbout`]: city.blindTarget }, { quiet: true })
      city.blindHint = ''
      return rerender()
    }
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
  const posts = getAllPosts().filter(p => !p.deleted && !p.scrubbed && !p.history && p.text)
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
      followers: compact(key ? followerCount(key) : 0),
      // 0.15: who is commenting, so each line is in that person's voice
      commenters: pending.map(f => {
        if (f.cast) {
          const person = planOf(key)?.people.find(p => p.handle === f.cast)
          return person ? describeCast(person) : `@${f.handle}`
        }
        const m = crowdMember(f.crowdId)
        return m ? describeMember(m) : `@${f.handle}`
      })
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
  // A sheet made by hand: what wod5e's own fields say (type, concept, ambition, apparent age, look, bio).
  const sys = actor.system ?? {}
  const clanItem = actor.items?.find?.(i => i.type === 'clan')?.name ?? ''
  return {
    name: actor.name,
    title: spec.title ?? sheet.title ?? '',
    type: spec.spcType ?? sheet.charType ?? sys.spcType ?? actor.type ?? '',
    clan: spec.vampire?.clan ?? sheet.clan ?? clanItem,
    summary: spec.summary ?? sheet.summary ?? '',
    concept: spec.bio?.concept ?? sheet.concept ?? sys.headers?.concept ?? '',
    personality: spec.bio?.personality ?? '',
    appearance: spec.bio?.appearance ?? strip(sys.appearance).slice(0, 300),
    ambition: spec.bio?.ambition ?? sys.headers?.ambition ?? '',
    age: sys.bio?.age?.apparent ?? '',
    // Deliberately not secrets or history: the result is a public profile.
    notes: spec.summary ? '' : strip(sys.description || sys.biography).slice(0, 600)
  }
}

/** Accounts waiting in the queue: the setup to use and whether only the history is rewritten. */
const pendingSetups = new Map()

/** The Nightfeed setup the Forge or the Storyteller left on an Actor (a flag), if any. */
const setupOf = actor => actor?.flags?.[MODULE_ID]?.setup ?? null

/**
 * Give an Actor a Nightfeed account (AI-written when the Forge is set up,
 * otherwise a plain one) and, unless the setup says none, a post history.
 * @returns {boolean} whether it was queued
 */
function queueSocial (actorId, { force = false, setup = null, historyOnly = false } = {}) {
  if (!game.user.isGM || !findStore()) return false
  if (socialQueue.includes(actorId)) return false
  if (!force && getProfiles()[actorId]?.social) return false
  pendingSetups.set(actorId, { setup: setup ? normalizeSetup(setup) : null, historyOnly })
  socialQueue.push(actorId)
  refreshOpenViews()
  runSocialQueue()
  return true
}

async function runSocialQueue () {
  if (socialBusy) return
  socialBusy = true
  try {
    while (socialQueue.length) {
      const actorId = socialQueue[0]
      const actor = game.actors.get(actorId)
      const job = pendingSetups.get(actorId) ?? {}
      pendingSetups.delete(actorId)
      if (actor) {
        try {
          const setup = normalizeSetup(job.setup ?? setupOf(actor))
          if (job.historyOnly) await rewriteHistory(actor, setup)
          else await buildAccount(actor, setup)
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

/** Without the AI: a plain account; the plan (read from the note) sets whatever the note says. */
function builtInSocial (actor, setup) {
  const stored = getProfiles()[actor.id] ?? {}
  const followers = stored.social && stored.social !== 'none' ? followerCount(actor.id) : Math.round(150 + Math.random() * 2400)
  // An account that already exists keeps its handle and bio; only the AI or the note rewrites those.
  return {
    hasAccount: true,
    handle: stored.handle || slugHandle(actor.name),
    bio: stored.bio ?? '',
    followers,
    private: !setup.notes && !!stored.private,
    style: ''
  }
}

/**
 * 0.18: the setup note as exact settings (setup-plan.js): the AI's reading with
 * readNotes() filling what it missed, or readNotes() alone without the AI.
 */
async function planSetup (actor, setup, ai) {
  const notes = setup.notes
  if (!notes) return normalizePlan({})
  const read = readNotes(notes)
  if (!ai) return read
  try {
    const raw = await writeSetupPlan(actor.name, notes)
    return raw ? mergePlans(raw, read) : read
  } catch (err) {
    console.warn(`${MODULE_ID} | reading the setup note with the AI failed; using what it says plainly`, err)
    return read
  }
}

/** The setup plan stored on an account (from the last time it was set up). */
const planOf = key => {
  const raw = key ? getProfiles()[key]?.setupPlan : null
  return raw ? normalizePlan(raw) : null
}

/** An actor in the world for a named person in a setup note (same name or same handle), if there is one. */
function castActor (person, ownerId) {
  if (!person) return null
  const name = person.name.toLowerCase()
  const profiles = getProfiles()
  const byHandle = accountKeyForHandle(person.handle)
  if (byHandle && !byHandle.startsWith('p_')) return game.actors.get(byHandle) ?? null
  return game.actors.find(a => a.id !== ownerId && (a.name.toLowerCase() === name || (profiles[a.id]?.handle && profiles[a.id].handle === person.handle))) ?? null
}

/** A reply from a person the setup note names: their actor's account when they have one, otherwise their own handle. */
function castReply (person, text, created, ownerId) {
  const actor = castActor(person, ownerId)
  const label = created >= Date.now() - 60000 ? chronicleStamp() : chronicleStampAt(created)
  if (actor) return { ...spcReply(actor.id, text, created), chronicleLabel: label, cast: person.handle }
  return {
    id: foundry.utils.randomID(),
    authorUserId: null,
    authorActorId: null,
    authorName: null,
    persona: { name: person.name, handle: person.handle, avatar: '' },
    crowd: true,
    cast: person.handle,
    text: String(text ?? '').trim().slice(0, MAX_LEN),
    created,
    chronicleLabel: label,
    deleted: false
  }
}

/** Account-level changes from the plan: counts, private, verified, handle, bio, and named actors as real followers. */
function planAccountChanges (actorId, plan, social) {
  const ch = {}
  if (plan.following !== null) ch[`profiles.${actorId}.crowdFollowing`] = plan.following
  if (plan.verified !== null) ch[`profiles.${actorId}.verified`] = plan.verified
  for (const person of plan.people) {
    if (!['fan', 'stalker', 'friend', 'follower', 'ex'].includes(person.role)) continue
    const actor = castActor(person, actorId)
    if (actor) ch[`profiles.${actorId}.followers.${actor.id}`] = true
  }
  ch[`profiles.${actorId}.setupPlan`] = plan
  return ch
}

/** The account the AI (or the built-in one) suggested, with the note's own details put over it. */
function applyPlanToSocial (social, plan) {
  return {
    ...social,
    hasAccount: true,
    handle: plan.handle || social.handle,
    bio: plan.bio || social.bio,
    followers: plan.followers ?? social.followers,
    private: plan.private ?? social.private
  }
}

async function buildAccount (actor, setup) {
  const actorId = actor.id
  if (setup.mode === 'none') {
    await writeStore({ [`profiles.${actorId}.social`]: 'none' }, { quiet: true })
    await clearHistory(actorId)
    ui.notifications.info(L('Npc.NoAccount', { name: actor.name }))
    return
  }
  const brief = npcBrief(actor)
  const ai = forgeReady()
  const plan = await planSetup(actor, setup, ai)
  let social = ai ? await writeNpcSocial(brief, setup) : builtInSocial(actor, setup)
  // A note that sets up an account (any detail at all) means they have one
  if (setup.notes && setup.mode !== 'none') social = applyPlanToSocial(social, plan)
  if (!social.hasAccount) {
    await writeStore({ [`profiles.${actorId}.social`]: 'none' }, { quiet: true })
    await clearHistory(actorId)
    ui.notifications.info(L('Npc.NoAccount', { name: actor.name }))
    return
  }
  const handle = social.handle || slugHandle(actor.name)
  const planChanges = planAccountChanges(actorId, plan, social)
  const real = new Set([...realFollowerKeys(getProfiles()[actorId]), ...Object.keys(planChanges).filter(k => k.startsWith(`profiles.${actorId}.followers.`)).map(k => k.split('.').pop())]).size
  await writeStore({
    ...planChanges,
    [`profiles.${actorId}.social`]: ai ? 'forge' : 'builtin',
    [`profiles.${actorId}.bio`]: social.bio,
    [`profiles.${actorId}.handle`]: handle,
    [`profiles.${actorId}.crowdFollowers`]: Math.max(0, social.followers - real),
    [`profiles.${actorId}.private`]: !!social.private,
    [`profiles.${actorId}.style`]: social.style
  }, { quiet: true })
  const posts = await writeAccountHistory(actor, setup, { handle, bio: social.bio, followers: social.followers, style: social.style, brief, ai, plan })
  ui.notifications.info(posts
    ? L('Npc.CreatedHistory', { name: actor.name, handle, count: compact(social.followers), posts })
    : L('Npc.Created', { name: actor.name, handle, count: compact(social.followers) }))
}

/** Only the history again, for an account that already exists. */
async function rewriteHistory (actor, setup) {
  const stored = getProfiles()[actor.id] ?? {}
  const handle = stored.handle || slugHandle(actor.name)
  const ai = forgeReady()
  // The note may have changed since the account was made: read it again
  const plan = await planSetup(actor, setup, ai)
  await writeStore(planAccountChanges(actor.id, plan, null), { quiet: true })
  const posts = await writeAccountHistory(actor, { ...setup, history: setup.history === 'none' ? 'some' : setup.history }, {
    handle, bio: stored.bio ?? '', followers: followerCount(actor.id), style: stored.style ?? '', brief: npcBrief(actor), ai, plan
  })
  ui.notifications.info(L('Npc.HistoryDone', { name: actor.name, posts }))
}

/** Writes (or replaces) an account's history. Returns how many posts it has now. */
async function writeAccountHistory (actor, setup, { handle, bio, followers, style, brief, ai, plan = normalizePlan({}) }) {
  // 0.18: the note's own number of tweets wins over the size picked, and every tweet it names is written
  const count = historyCountFor(plan, HISTORY_SIZES[setup.history] ?? 0)
  if (!count) {
    await clearHistory(actor.id)
    return 0
  }
  let raw = []
  if (ai) {
    const account = { name: actor.name, handle, bio, followers: compact(followers), style, character: brief }
    // At most 20 a request, so a long history comes back whole
    for (let round = 0; raw.length < count && round < 5; round++) {
      const want = Math.min(20, count - raw.length)
      const extra = round === 0
        ? historyLines(plan)
        : [
            plan.people.length ? `People who show up in their replies (use exactly these handles):\n${peopleLines(plan)}` : '',
            `These older tweets are already written; don't repeat them. Write ${want} more from further back, "daysAgo" above ${Math.max(...raw.map(r => Number(r.daysAgo) || 0), 1)}:`,
            raw.slice(-12).map(r => `- ${String(r.text ?? '').slice(0, 100)}`).join('\n')
          ].filter(Boolean).join('\n')
      try {
        const got = await writeHistory(account, want, setup, extra)
        if (!got.length) break
        raw.push(...got)
      } catch (err) {
        console.warn(`${MODULE_ID} | AI post history for ${actor.name} failed${raw.length ? ' partway' : '; using built-in posts'}`, err)
        break
      }
    }
  }
  if (!raw.length) raw = fallbackHistory(count, actor.id)
  return storeHistory(actor, placeTweets(raw, plan, count), followers, plan)
}

/** The chronicle's date for a moment in the past (with the calendar module), for an old post's label. */
function chronicleDateAt (ms) {
  const cal = game.modules.get(CALENDAR_ID)
  const api = cal?.active ? cal.api : null
  if (!api?.getCurrentDate || !api.formatDateShort) return null
  try {
    const now = api.getCurrentDate()
    const then = new Date(now.getTime() - (Date.now() - ms))
    return api.formatDateShort(then)
  } catch (err) {
    return null
  }
}

async function clearHistory (actorId) {
  const old = getAllPosts().filter(p => p.history && p.authorActorId === actorId)
  if (old.length) await writeStore(Object.fromEntries(old.map(p => [`posts.-=${p.id}`, null])), { quiet: true })
}

async function storeHistory (actor, raw, followers, plan = normalizePlan({})) {
  await clearHistory(actor.id)
  const planned = planHistory(raw, { followers, seed: actor.id, dayMs: DAY_MS })
  if (!planned.length) return 0
  const changes = {}
  // 0.18: the people the note names, spread over the tweets as often as it says
  const spread = castSpread(planned, plan)
  const people = new Map(plan.people.map(p => [p.handle, p]))
  const lineCount = new Map()
  const lineOf = handle => {
    const k = lineCount.get(handle) ?? 0
    lineCount.set(handle, k + 1)
    return castLine(people.get(handle) ?? { role: 'other', lines: [] }, k)
  }
  let pinnedId = null
  for (const [index, h] of planned.entries()) {
    const id = foundry.utils.randomID()
    const replies = {}
    const nums = tweetNumbers(h, plan)
    if (nums.likes !== null) h.likes = nums.likes
    if (nums.retweets !== null) h.reposts = nums.retweets
    const castHere = new Set([...spread].filter(([, set]) => set.has(index)).map(([handle]) => handle))
    const { replies: list, more } = repliesFor(h, plan, castHere, nums.replies, lineOf)
    // Strangers (no handle) come from the city crowd, in their own voices
    const strangers = list.filter(r => !r.handle)
    const who = crowdFor({ text: h.text }, strangers.length)
    const used = new Set()
    let s = 0
    // Replies arrive over the hours after the tweet, most of them early
    const span = Math.min(18, 2 + list.length * 0.4) * 3600000
    list.forEach((r, i) => {
      const created = Math.round(h.created + 5 * 60000 + span * ((i + 1) / (list.length + 1)) ** 1.6)
      let reply
      if (r.handle) {
        // A person the note names (or a handle it gives for one reply) keeps that handle
        reply = castReply(people.get(r.handle) ?? { name: r.handle, handle: r.handle, role: 'other', lines: [] }, r.text, created, actor.id)
      } else {
        const m = who[s++] ?? null
        const text = r.text || (m ? lineFor(m, { text: h.text, used }) : pick(FAN_FILLER))
        reply = crowdReply(m, text, created)
      }
      reply.chronicleLabel = chronicleDateAt(created)
      replies[reply.id] = reply
    })
    if (h.pinned && !pinnedId) pinnedId = id
    const tweet = h.ref ? plan.tweets.find(t => t.ref === h.ref) : null
    changes[`posts.${id}`] = {
      id,
      authorUserId: game.user.id,
      authorActorId: actor.id,
      authorName: actor.name,
      persona: null,
      text: h.text,
      image: null,
      images: [],
      photos: h.photo ? [h.photo] : [],
      reel: h.video ? { desc: h.video, video: null, secs: reelSeconds(h.video, id) } : null,
      poll: null,
      location: h.location,
      sponsored: false,
      kind: 'post',
      repostOf: null,
      created: h.created,
      chronicleLabel: chronicleDateAt(h.created),
      // A view count the note gave for this tweet is matched through the factor
      viewsFactor: tweet?.views && h.likes > 0
        ? Math.max(0.1, Math.round(((tweet.views - list.length * 3 - more * 3) / h.likes) * 100) / 100)
        : Math.round((6 + Math.random() * 8) * (h.video ? REEL_VIEWS : 1) * 10) / 10,
      likes: {},
      replies,
      pinned: false,
      scrubbed: false,
      breach: false,
      deleted: false,
      // Written history: shown on the profile and in search, never in the home feed or as news.
      history: true,
      ...(h.ref ? { ref: h.ref } : {}),
      ...(nums.kind ? { topic: nums.kind } : {}),
      crowd: { likes: h.likes, reposts: h.reposts, followers: 0, done: true, ...(nums.kind ? { byKind: true } : {}), ...(more ? { moreReplies: more } : {}) }
    }
  }
  // The tweet the note pins stays at the top of their profile
  if (pinnedId) changes[`profiles.${actor.id}.pinnedPost`] = pinnedId
  await writeStore(changes, { quiet: true })
  return planned.length
}

/** A few plain replies for when a stranger can't be found in the crowd. */
const FAN_FILLER = ['real', 'lol', 'facts', 'this', '👀', 'ok but why is this so true', 'saving this']

/** Forge just made an SPC or character: give them a Nightfeed account (once per batch of copies). */
function onActorCreated (actor) {
  if (!isActiveGM()) return
  const flags = actor.flags?.['vtm-chronicle-forge']
  if (!flags?.generated || !['spc', 'profile'].includes(flags.kind)) return
  const setup = setupOf(actor)
  // The Storyteller's own choice on the Forge wins over the world setting.
  if (!game.settings.get(MODULE_ID, 'npcSocials') && !setupIsExplicit(setup)) return
  if (flags.copyOf) return
  const batchKey = `${flags.kind}:${flags.spec?.name ?? flags.sheet?.name ?? actor.name}`
  const last = recentSpecs.get(batchKey) ?? 0
  recentSpecs.set(batchKey, Date.now())
  if (Date.now() - last < 60 * 1000) return
  queueSocial(actor.id, { setup })
}

/** What the setup window shows about an account that already exists. */
function accountStatus (actorId) {
  const stored = getProfiles()[actorId]
  if (!stored) return null
  if (stored.social === 'none') return { social: 'none' }
  if (!stored.social && !stored.handle) return null
  return {
    social: stored.social,
    handle: stored.handle || slugHandle(game.actors.get(actorId)?.name),
    followers: compact(followerCount(actorId)),
    posts: getAllPosts().filter(p => !p.deleted && p.authorActorId === actorId).length
  }
}

/** GM: the "Nightfeed account" window for this Actor. */
function openSetup (actor, { fresh = false } = {}) {
  if (!game.user.isGM || !actor) return null
  return openSetupWindow({
    actor,
    setup: setupOf(actor),
    status: accountStatus(actor.id),
    fresh,
    aiReady: forgeReady(),
    onSubmit: async ({ setup, dontAsk, historyOnly, skipped }) => {
      if (dontAsk) await game.settings.set(MODULE_ID, 'askOnNewSpc', false)
      if (skipped || !setup) return null
      await actor.setFlag(MODULE_ID, 'setup', setup)
      if (!findStore()) await ensureStore()
      return queueSocial(actor.id, { force: true, setup, historyOnly })
    }
  })
}

/** The GM made an SPC by hand (not through the Forge): ask how their Nightfeed looks. */
function offerSetup (actor, options, userId) {
  if (userId !== game.user.id || !game.user.isGM || actor.type !== 'spc') return
  if (actor.flags?.['vtm-chronicle-forge']?.generated || setupOf(actor)) return
  if (!game.settings.get(MODULE_ID, 'askOnNewSpc')) return
  // After the new sheet has opened, so the window lands on top of it.
  setTimeout(() => openSetup(actor, { fresh: true }), 700)
}

// ------------------------------------------------------------------ the city (engagement waves)

const growth = () => Number(game.settings.get(MODULE_ID, 'growth')) || 1
const fansOn = () => !!game.settings.get(MODULE_ID, 'fanComments')
const thirstyOn = () => !!game.settings.get(MODULE_ID, 'thirstyFans')
const afterDarkShare = () => String(game.settings.get(MODULE_ID, 'afterDarkShare') ?? 'little')
const PULSE_MINUTES = { off: 0, slow: 30, normal: 15, lively: 7 }
const pulsePace = () => String(game.settings.get(MODULE_ID, 'cityPulse') ?? 'normal')

/** Next pulse post time, with some wobble so it never feels scheduled. */
function nextPulse (now = Date.now()) {
  const mins = PULSE_MINUTES[pulsePace()] ?? 0
  return mins ? now + Math.round(mins * (0.6 + Math.random() * 0.8) * 60 * 1000) : null
}

/** Nightfeed 0.13: the city posts on its own now and then (active GM only, never with no store). */
async function cityPulseTick () {
  if (!isActiveGM() || !findStore()) return
  const now = Date.now()
  if (!pulseAt) { pulseAt = nextPulse(now); return }
  if (now < pulseAt) return
  pulseAt = nextPulse(now)
  const acc = pickAccount(getRoster(), { afterDark: afterDarkShare() })
  if (acc) await postCity(acc, cityDraft(acc))
}

/** A built-in post for one roster account, in its voice. */
function cityDraft (acc) {
  const heat = getHeat().level
  if (acc.voice === 'afterdark') return { ...thirstTrap(), persona: { name: acc.name, handle: acc.handle } }
  if (acc.voice === 'gossip') return { ...gossipPost(heat), persona: { name: acc.name, handle: acc.handle } }
  const recent = recentLines.get(acc.id) ?? []
  const draft = voicePost(acc, { heat, recent })
  recentLines.set(acc.id, [draft.template, ...recent].slice(0, 6))
  return draft
}

/** The City panel's After Dark buttons still post from the After Dark cast. */
async function postAfterDark (draft) {
  const acc = getRoster().find(a => a.handle === draft.persona.handle) ?? normalizeAccount({ id: `ad_${draft.persona.handle}`, name: draft.persona.name, handle: draft.persona.handle, voice: draft.spicy ? 'afterdark' : 'gossip', followers: draft.spicy ? 30000 : 90000 })
  return postCity(acc, draft)
}

// ------------------------------------------------------------------ the city's accounts (0.13)

function getCastEdits () {
  return findStore()?.getFlag(MODULE_ID, 'cast') ?? {}
}

/** The starter cast and the After Dark cast with the GM's edits, plus the GM's own accounts. */
function getRoster () {
  return mergeRoster(getCastEdits(), { afterDarkCast: CAST })
}

/** Writes an account's name, picture, banner and bio onto its profile, so every post shows them. */
function cityProfileChanges (acc, { followers = false } = {}) {
  const key = `p_${acc.handle}`
  const prof = getProfiles()[key] ?? {}
  const ch = {
    [`profiles.${key}.city`]: acc.id,
    [`profiles.${key}.name`]: acc.name,
    [`profiles.${key}.avatar`]: acc.avatar || '',
    [`profiles.${key}.bio`]: acc.bio || prof.bio || ''
  }
  if (acc.banner) ch[`profiles.${key}.banner`] = acc.banner
  if (acc.verified) ch[`profiles.${key}.verified`] = true
  if (acc.followers && (followers || !prof.crowdFollowers)) {
    const real = realFollowerKeys(prof).length
    ch[`profiles.${key}.crowdFollowers`] = Math.max(0, acc.followers - real)
  }
  return ch
}

/** GM: save edits to one account (a built-in one keeps its id; a new one gets one). */
async function saveAccount (id, patch = {}) {
  if (!game.user.isGM) return null
  if (!findStore()) await ensureStore()
  const current = getRoster().find(a => a.id === id)
  const merged = normalizeAccount({ ...(current ?? {}), ...patch }, id)
  // Two accounts can't share a handle: the newer edit gets a number on the end.
  const clash = getRoster().find(a => a.id !== merged.id && a.handle === merged.handle)
  if (clash) merged.handle = `${merged.handle.slice(0, 17)}${Math.floor(Math.random() * 900 + 100)}`
  const stored = { ...merged }
  if (current?.builtin) stored.builtin = true
  await writeStore({ [`cast.${merged.id}`]: stored, ...cityProfileChanges(merged, { followers: 'followers' in patch }) }, { quiet: true })
  return merged
}

async function createAccount (raw = {}) {
  const id = `c_${foundry.utils.randomID(10)}`
  return saveAccount(id, { name: 'New account', handle: `newaccount${Math.floor(Math.random() * 900 + 100)}`, voice: 'custom', followers: 800, ...raw })
}

/** Built-in accounts are hidden (and can come back); the GM's own are deleted. */
async function removeAccount (id) {
  const acc = getRoster().find(a => a.id === id)
  if (!acc) return
  if (acc.builtin) await writeStore({ [`cast.${id}`]: { ...(getCastEdits()[id] ?? {}), removed: true } }, { quiet: true })
  else await writeStore({ [`cast.-=${id}`]: null }, { quiet: true })
}

async function restoreBuiltins () {
  const changes = {}
  for (const [id, edit] of Object.entries(getCastEdits())) if (edit?.removed && edit.builtin !== false) changes[`cast.${id}.removed`] = false
  if (Object.keys(changes).length) await writeStore(changes, { quiet: true })
}

/**
 * One city post record. `settled` gives it the likes (and a couple of comments) it would have
 * gathered by now; `scheduled` keeps it hidden until `created`.
 */
function cityPostRecord (acc, draft, { created = Date.now(), scheduled = false, settled = false } = {}) {
  const base = newPostRecord({ actorId: null })
  const photos = (draft.photos ?? []).map(d => String(d ?? '').trim().slice(0, 200)).filter(Boolean).slice(0, MAX_IMAGES)
  // 0.14: real pictures (posts brought in from X); `photos` are described ones that draw blurred.
  const images = (draft.images ?? []).map(src => String(src ?? '').trim()).filter(Boolean).slice(0, MAX_IMAGES)
  const post = {
    ...base,
    persona: { name: acc.name, handle: acc.handle, avatar: acc.avatar || '' },
    text: String(draft.text ?? '').trim().slice(0, MAX_LEN),
    location: String(draft.location ?? '').slice(0, 60),
    sponsored: !!draft.sponsored,
    kind: draft.breaking ? 'news' : 'post',
    created,
    chronicleLabel: scheduled ? null : created >= Date.now() - 60000 ? chronicleStamp() : chronicleStampAt(created),
    city: acc.id,
    ...(photos.length ? { photos } : {}),
    ...(images.length ? { images, image: images[0] } : {}),
    // 0.14.1: a real video (from X) plays as a reel, in its own shape
    ...(draft.reel?.video ? { reel: { desc: String(draft.reel.desc ?? '').slice(0, 120), video: draft.reel.video, secs: Number(draft.reel.secs) || reelSeconds(draft.reel.desc ?? '', created), ...(draft.reel.aspect ? { aspect: Number(draft.reel.aspect) } : {}), ...(draft.reel.loop ? { loop: true } : {}) } } : {}),
    ...(draft.spicy ? { spicy: true } : {}),
    ...(scheduled ? { scheduled: true } : {})
  }
  if (settled) {
    const n = settledNumbers(acc.followers)
    post.crowd = { likes: n.likes, reposts: n.reposts, followers: 0, done: true }
    for (const fan of planCrowdFans(post, n.likes).slice(0, 3)) {
      const at = created + (5 + Math.random() * 90) * 60000
      if (at > Date.now()) continue
      const reply = crowdReply(crowdMember(fan.crowdId), fan.text, at)
      post.replies[reply.id] = reply
    }
  }
  return post
}

/** Writes a batch of city posts (and their accounts' profiles) in one store update. */
async function writeCityPosts (items) {
  if (!items.length) return []
  if (!findStore()) await ensureStore()
  const changes = {}
  const ids = []
  const synced = new Set()
  for (const { acc, draft, opts } of items) {
    if (!draft?.text?.trim() && !(draft?.photos ?? []).length && !(draft?.images ?? []).length && !draft?.reel?.video) continue
    if (!synced.has(acc.id)) { Object.assign(changes, cityProfileChanges(acc)); synced.add(acc.id) }
    const post = cityPostRecord(acc, draft, opts)
    if (!post.scheduled) knownPostIds.add(post.id)
    changes[`posts.${post.id}`] = post
    ids.push(post.id)
  }
  await writeStore(changes, { quiet: true })
  return ids
}

/** Posts one draft now; returns the new post's id. */
async function postCity (acc, draft) {
  return (await writeCityPosts([{ acc, draft, opts: {} }]))[0] ?? null
}

/** Accounts the AI may write for in one batch: a weighted sample, so every batch has a different crowd. */
function aiSample (roster, size = 14) {
  const pool = roster.slice()
  const out = []
  while (out.length < size && pool.length) {
    const acc = pickAccount(pool, { afterDark: afterDarkShare() })
    if (!acc) break
    out.push(acc)
    pool.splice(pool.indexOf(acc), 1)
  }
  return out
}

/**
 * Drafts for `count` posts from the roster, built in or from the AI (in batches of 12).
 * Returns [{acc, draft}] in no particular order.
 */
async function cityDrafts (count, { source = 'builtin', theme = '', when = '' } = {}) {
  const roster = getRoster().filter(a => a.active)
  const out = []
  if (source === 'ai' && forgeReady()) {
    let left = count
    while (left > 0) {
      const n = Math.min(12, left)
      const sample = aiSample(roster)
      const posts = await writeCityFeed({
        count: n,
        accounts: sample.map(a => ({ ...a, voiceLabel: VOICES[a.voice]?.label ?? a.voice })),
        heat: getHeat(),
        theme,
        when
      })
      for (const p of posts) {
        const acc = sample.find(a => a.handle === p.handle)
        if (acc) out.push({ acc, draft: { text: p.text, photos: p.photo ? [p.photo] : [], location: p.location, spicy: acc.voice === 'afterdark', sponsored: !!VOICES[acc.voice]?.brand && Math.random() < 0.5, breaking: !!VOICES[acc.voice]?.news && Math.random() < 0.2 } })
      }
      left -= n
      if (!posts.length) break
    }
    return out
  }
  for (let i = 0; i < count; i++) {
    const acc = pickAccount(roster, { afterDark: afterDarkShare() })
    if (acc) out.push({ acc, draft: cityDraft(acc) })
  }
  return out
}

/** GM: fill the timeline with posts that look like they went up over the last `hours`. */
async function fillFeed ({ count = 10, hours = 6, source = 'builtin', theme = '' } = {}) {
  const drafts = await cityDrafts(count, { source, theme, when: `over the past ${hours} hours (they are already up)` })
  const now = Date.now()
  const times = planTimes(drafts.length, now - hours * 3600 * 1000, now - 2 * 60 * 1000, { nightBias: false })
  return (await writeCityPosts(drafts.map((d, i) => ({ ...d, opts: { created: times[i], settled: true } })))).length
}

/** GM: posts that go up one by one at random times over the next `hours`, GM online or not. */
async function scheduleFeed ({ count = 20, hours = 24, source = 'builtin', theme = '' } = {}) {
  const span = hours >= 48 ? `over the next ${Math.round(hours / 24)} days` : `over the next ${hours} hours`
  const drafts = await cityDrafts(count, { source, theme, when: span })
  const now = Date.now()
  const times = planTimes(drafts.length, now + 3 * 60 * 1000, now + hours * 3600 * 1000)
  return (await writeCityPosts(drafts.map((d, i) => ({ ...d, opts: { created: times[i], scheduled: true } })))).length
}

function upcomingPosts () {
  const now = Date.now()
  return getAllPostsRaw().filter(p => p.scheduled && !p.deleted && (p.created ?? 0) > now).sort((a, b) => a.created - b.created)
}

async function cancelScheduled (id) {
  const post = getPost(id)
  if (post?.scheduled && post.created > Date.now()) await writeStore({ [`posts.-=${id}`]: null }, { quiet: true })
}

async function clearScheduled () {
  const ids = upcomingPosts().map(p => p.id)
  if (ids.length) await writeStore(Object.fromEntries(ids.map(id => [`posts.-=${id}`, null])), { quiet: true })
  return ids.length
}

async function publishNow (id) {
  const post = getPost(id)
  if (!post?.scheduled) return
  knownPostIds.delete(id)
  await writeStore({ [`posts.${id}.created`]: Date.now(), [`posts.${id}.published`]: true, [`posts.${id}.chronicleLabel`]: chronicleStamp() }, { quiet: true })
}

/** A picture any model can see: the image at `src`, shrunk to a JPEG data URL. */
async function imageDataUrl (src, max = 768) {
  if (String(src).startsWith('data:') && src.length < 1500000) return src
  const res = await fetch(src)
  if (!res.ok) throw new Error(`Could not load ${src}`)
  const blob = await res.blob()
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.85)
}

/**
 * GM: one account per picture. With the AI, it looks at the picture and writes the account and its
 * first posts (backdated over the last few days); without it, the account gets the picture and a
 * name to edit. items: [{ path, name, notes }].
 */
async function accountsFromImages (items, { notes = '', posts = 3, onProgress = null } = {}) {
  const made = []
  const ai = forgeReady()
  const voices = VOICE_IDS.filter(v => v !== 'afterdark' || afterDarkShare() !== 'none').map(id => ({ id, label: VOICES[id].label }))
  for (const [i, item] of items.entries()) {
    onProgress?.(i, items.length, item)
    const itemNotes = [item.notes, notes].filter(s => String(s ?? '').trim()).join(' ')
    let acc
    if (ai) {
      try {
        const url = await imageDataUrl(item.path)
        const got = await writeAccountFromImage(url, { notes: [item.name ? `This is ${item.name}.` : '', itemNotes].filter(Boolean).join(' '), voices, count: posts })
        acc = await createAccount({
          name: item.name || got.name || 'New account',
          handle: got.handle || citySlug(item.name || got.name),
          voice: got.voice,
          bio: got.bio,
          personality: got.personality,
          followers: got.followers || 900,
          avatar: item.path,
          source: item.path
        })
        if (acc && got.posts.length) {
          const now = Date.now()
          const times = planTimes(got.posts.length, now - 5 * DAY_MS, now - 30 * 60 * 1000, { nightBias: false })
          await writeCityPosts(got.posts.map((p, k) => ({ acc, draft: { text: p.text, photos: p.photo ? [p.photo] : [], location: p.location, spicy: acc.voice === 'afterdark' }, opts: { created: times[k], settled: true } })))
        }
      } catch (err) {
        console.error(`${MODULE_ID} | account from picture failed`, err)
        ui.notifications.warn(L('CityApp.ImageAiFailed', { error: err.message }))
      }
    }
    if (!acc) acc = await createAccount({ name: item.name || 'New account', handle: citySlug(item.name) || undefined, avatar: item.path, source: item.path, bio: '', personality: itemNotes })
    if (acc) made.push(acc)
  }
  onProgress?.(items.length, items.length, null)
  return made
}

/** Everything the City accounts window needs from Nightfeed. */
const cityController = {
  roster: () => getRoster(),
  hiddenCount: () => Object.values(getCastEdits()).filter(e => e?.removed).length,
  aiReady: () => forgeReady(),
  save: (id, patch) => saveAccount(id, patch),
  create: raw => createAccount(raw),
  remove: id => removeAccount(id),
  restore: () => restoreBuiltins(),
  postNow: async (id) => {
    const acc = getRoster().find(a => a.id === id)
    if (acc) await postCity(acc, cityDraft(acc))
  },
  fill: opts => fillFeed(opts),
  schedule: opts => scheduleFeed(opts),
  upcoming: () => upcomingPosts().map(p => ({ id: p.id, at: p.created, name: authorOf(p).name, handle: authorOf(p).handle, avatar: authorOf(p).avatar, text: p.text, photo: (p.photos ?? [])[0] ?? '' })),
  cancel: id => cancelScheduled(id),
  clear: () => clearScheduled(),
  publish: id => publishNow(id),
  fromImages: (items, opts) => accountsFromImages(items, opts),
  pickImage: (opts) => phoneRef?.pickImage?.(opts) ?? null,
  upload: file => phoneRef?.uploadImageFile?.(file) ?? null,
  crop: (path, opts) => phoneRef?.openImageCropper?.(path, opts) ?? path,
  portraitOf: actor => (phoneRef?.portraitOf?.(actor) || actor?.img || ''),
  ensureStore: () => (findStore() ? null : ensureStore()),
  getSetting: key => game.settings.get(MODULE_ID, key),
  setSetting: (key, value) => game.settings.set(MODULE_ID, key, value),
  openProfile: handle => phoneRef ? null : null,
  xAuthors: () => xAuthors(),
  // 0.15: the city crowd (who comments)
  crowd: {
    list: () => getCrowd(),
    state: () => crowdState(),
    mix: () => personaMix(getCrowd()),
    personas: () => PERSONAS,
    comments: () => crowdCommentCounts(),
    edit: (id, patch) => { const st = crowdState(); return saveCrowd({ edits: { ...st.edits, [id]: { ...(st.edits?.[id] ?? {}), ...patch } } }) },
    remove: id => saveCrowd({ removed: { ...crowdState().removed, [id]: true } }),
    restore: () => saveCrowd({ removed: {} }),
    add: n => saveCrowd({ count: Math.min(2000, (crowdState().count ?? 400) + n) }),
    rebuild: () => saveCrowd({ seed: 1 + Math.floor(Math.random() * 2 ** 31), removed: {}, edits: {} }),
    fetchPictures: share => crowdPicturesFetch(share),
    folderPictures: (share, dir) => crowdPicturesFolder(share, dir),
    setFolder: dir => saveCrowd({ facesDir: String(dir ?? '').trim() }),
    clearPictures: () => { const st = crowdState(); return saveCrowd({ edits: Object.fromEntries(Object.entries(st.edits ?? {}).map(([id, e]) => [id, { ...e, img: '', imgId: '', imgCredit: '' }])) }) }
  },
  // 0.14: hand-picked posts from X (links and screenshots)
  get x () {
    xQueue ??= makeXQueue({
      upload: file => phoneRef?.uploadImageFile?.(file) ?? null,
      uploadVideo: file => uploadToWorld(file, 'nightfeed-x'),
      roster: () => getRoster(),
      aiReady: () => forgeReady(),
      readShot: url => readPostScreenshot(url),
      rewrite: ({ original, accounts, note }) => writeXRewrite({ original, note, accounts: accounts.map(a => ({ ...a, voiceLabel: VOICES[a.voice]?.label ?? a.voice })) }),
      imageDataUrl: (src, max) => imageDataUrl(src, max),
      sample: roster => aiSample(roster),
      pickAccount: roster => pickAccount(roster, { afterDark: afterDarkShare() }),
      post: async ({ acc, draft, opts }) => (await writeCityPosts([{ acc, draft, opts }]))[0] ?? null,
      slug: s => citySlug(s),
      planTimes: (n, from, to) => planTimes(n, from, to),
      profileSynced: handle => getProfiles()[`p_${handle}`]?.xSynced ?? 0,
      applyProfile: (acc, user, posts) => applyXProfile(acc, user, posts)
    })
    return xQueue
  }
}
let xQueue = null

/** How many comments each crowd member has left, across the feed and live chats. */
function crowdCommentCounts () {
  const n = new Map()
  for (const p of getAllPosts()) for (const r of Object.values(p.replies ?? {})) if (r.crowdId && !r.deleted) n.set(r.crowdId, (n.get(r.crowdId) ?? 0) + 1)
  for (const l of getLives()) for (const c of Object.values(l.chat ?? {})) if (c.crowdId) n.set(c.crowdId, (n.get(c.crowdId) ?? 0) + 1)
  return n
}

/** Crowd members without a picture who should get one so that `share` (0-1) of `pool` has one, shuffled. */
function crowdNeedingPictures (pool, share) {
  const want = Math.round(pool.length * Math.max(0, Math.min(1, share)))
  const have = pool.filter(m => m.img).length
  return pool.filter(m => !m.img).sort(() => Math.random() - 0.5).slice(0, Math.max(0, want - have))
}

/**
 * 0.15.1: pictures from Unsplash through Scene Scout's helper, fitting each person (a face for most; a dog, a car,
 * a plate of food or a sunset for some, like real accounts). The pictures stay on Unsplash (their API asks for
 * that) and each keeps its photographer's credit. Returns { given, limited, reason }.
 */
async function crowdPicturesFetch (share = 0.5) {
  const base = await findScoutHelper()
  if (!base) return { given: 0, reason: 'needs-helper' }
  const need = crowdNeedingPictures(getCrowd(), share)
  if (!need.length) return { given: 0, reason: 'enough' }
  const wants = {}
  for (const m of need) { const q = picQuery(m); wants[q] = (wants[q] ?? 0) + 1 }
  const seen = getCrowd().map(m => m.imgId).filter(Boolean)
  const res = await fetch(`${base}/crowdpics`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ wants, seen }), signal: AbortSignal.timeout(120000) })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.error || `helper ${res.status}`)
  if (body.ok === false) return { given: 0, reason: body.reason || 'failed' }
  const pics = body.pics ?? {}
  const edits = { ...crowdState().edits }
  let given = 0
  for (const m of need) {
    const p = pics[picQuery(m)]?.shift()
    if (!p?.url) continue
    edits[m.id] = { ...(edits[m.id] ?? {}), img: p.url, imgId: String(p.id ?? ''), imgCredit: p.credit ? `${p.credit} / Unsplash` : 'Unsplash' }
    given++
  }
  if (given) await saveCrowd({ edits })
  return { given, limited: !!body.limited, short: given < need.length }
}

/** 0.15.1: pictures from a folder the GM chose (and its subfolders, two deep). Small businesses keep their initials. */
async function crowdPicturesFolder (share = 0.5, dir = '') {
  dir = String(dir ?? '').trim().replace(/\/+$/, '')
  if (!dir) return { given: 0, reason: 'no-folder' }
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker?.implementation ?? globalThis.FilePicker
  const files = []
  const walk = async (d, depth) => {
    let res
    try { res = await FP.browse('data', d) } catch (err) { if (d === dir) throw new Error(L('Crowd.FolderUnreadable', { dir, error: err.message })); return }
    for (const f of res?.files ?? []) if (/\.(png|jpe?g|webp|gif|avif)$/i.test(f)) files.push(f)
    if (depth < 2) for (const sub of (res?.dirs ?? []).slice(0, 40)) await walk(sub, depth + 1)
  }
  await walk(dir, 0)
  const crowd = getCrowd()
  const taken = new Set(crowd.map(m => m.img).filter(Boolean))
  const free = files.filter(f => !taken.has(f)).sort(() => Math.random() - 0.5)
  if (!free.length) return { given: 0, reason: files.length ? 'all-used' : 'empty' }
  const need = crowdNeedingPictures(crowd.filter(m => m.persona !== 'business'), share)
  const edits = { ...crowdState().edits }
  let given = 0
  for (const m of need) {
    if (!free.length) break
    edits[m.id] = { ...(edits[m.id] ?? {}), img: free.shift(), imgId: '', imgCredit: '' }
    given++
  }
  if (given) await saveCrowd({ edits, facesDir: dir })
  return { given, short: given < need.length }
}

/**
 * 0.14.2: an X author's real profile on their Nightfeed profile: counts, bio, pictures, and their
 * latest posts as history (on their page and in search, never in the home feed). Replaces what an
 * earlier sync brought.
 */
async function applyXProfile (acc, user, posts) {
  if (!findStore()) await ensureStore()
  const key = `p_${acc.handle}`
  const prof = getProfiles()[key] ?? {}
  const changes = {
    [`profiles.${key}.city`]: prof.city || acc.id,
    [`profiles.${key}.xSynced`]: Date.now()
  }
  if (user.name) changes[`profiles.${key}.name`] = user.name
  if (user.handle) changes[`profiles.${key}.xHandle`] = user.handle
  if (user.bio) changes[`profiles.${key}.bio`] = user.bio
  if (user.avatar) changes[`profiles.${key}.avatar`] = user.avatar
  if (user.banner) changes[`profiles.${key}.banner`] = user.banner
  if (user.verified) changes[`profiles.${key}.verified`] = true
  if (user.followers !== null && user.followers !== undefined) changes[`profiles.${key}.crowdFollowers`] = Math.max(0, user.followers - realFollowerKeys(prof).length)
  if (user.following !== null && user.following !== undefined) changes[`profiles.${key}.crowdFollowing`] = Math.max(0, user.following)
  for (const old of getAllPostsRaw().filter(p => p.xHistory && profileKeyOf(p) === key)) changes[`posts.-=${old.id}`] = null
  const persona = { name: user.name || acc.name, handle: acc.handle, avatar: user.avatar || acc.avatar || '' }
  const now = Date.now()
  posts.forEach((p, i) => {
    const id = foundry.utils.randomID()
    const created = Math.min(now - 60000 * (i + 1), p.created ?? now - (i + 1) * 9 * 3600 * 1000)
    const images = (p.images ?? []).slice(0, MAX_IMAGES)
    changes[`posts.${id}`] = {
      ...newPostRecord({ actorId: null }),
      id,
      authorUserId: game.user.id,
      persona,
      text: p.text,
      images,
      image: images[0] ?? null,
      created,
      chronicleLabel: chronicleDateAt(created),
      city: acc.id,
      history: true,
      xHistory: true,
      crowd: { likes: p.likes, reposts: p.reposts, followers: 0, done: true }
    }
  })
  await writeStore(changes, { quiet: true })
}

/** Accounts brought in from X as their real authors (for "Refresh real profiles"). */
function xAuthors () {
  return Object.entries(getProfiles()).filter(([key, p]) => String(p?.city ?? '').startsWith('x_')).map(([key, p]) => ({ key, handle: key.slice(2), name: p.name, xHandle: p.xHandle || key.slice(2) }))
}

/** 0.14.1: a file (an X video) into worlds/<world>/<sub>, made if missing. Returns its path. */
async function uploadToWorld (file, sub) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker?.implementation ?? globalThis.FilePicker
  const dir = `worlds/${game.world.id}/${sub}`
  try { await FP.createDirectory('data', dir) } catch { /* it's there already */ }
  const result = await FP.upload('data', dir, file, {}, { notify: false })
  return result?.path ?? null
}

let cityApp = null
function openCityManager (tab = 'accounts') {
  if (!game.user.isGM) return null
  if (cityApp?.rendered) { cityApp.tab = tab; cityApp.render(); cityApp.bringToFront?.(); return cityApp }
  cityApp = new CityManager({ controller: cityController, tab })
  cityApp.render(true)
  return cityApp
}

function crowdNow (crowd) {
  return { likes: crowd?.likes ?? 0, reposts: crowd?.reposts ?? 0, followers: crowd?.followers ?? 0 }
}

/** Starts (or restarts, for a Boost) a post's wave from wherever its numbers are now. */
function waveRecord (post, target, duration, extraFans = true) {
  const current = crowdNow(post.crowd)
  // Nightfeed 0.11: a character's photo (or an After Dark post) draws a thirstier crowd.
  // 0.15: the commenters come from the city crowd, picked for what the post is about.
  const thirsty = thirstyOn() && post.kind !== 'news' && !!(post.spicy || (imagesOf(post).length && isPlayerKey(profileKeyOf(post))))
  // 0.18: an account set up with a note brings its named people and reply counts even with fan comments off
  const plan = post.history ? null : planOf(profileKeyOf(post))
  const planned = plan && (plan.people.length || plan.replies || plan.kinds.length)
  const fans = extraFans && (fansOn() || planned) && !post.repostOf
    ? planCrowdFans(post, Math.max(0, target.likes - current.likes), { thirsty, plan: planned ? plan : null, crowdOn: fansOn() })
    : []
  const replyExtra = fans.extra ?? 0
  // Some of the new audience votes in the poll, if there is one.
  let pollTarget = post.crowd?.pollTarget ?? null
  if (post.poll?.options?.length) {
    pollTarget = { ...(pollTarget ?? {}) }
    const votes = Math.round(Math.max(0, target.likes - current.likes) * (0.3 + Math.random() * 0.3))
    const weights = post.poll.options.map(() => Math.random() ** 1.5)
    const sum = weights.reduce((x, y) => x + y, 0) || 1
    post.poll.options.forEach((o, i) => { pollTarget[o.id] = (pollTarget[o.id] ?? 0) + Math.round(votes * weights[i] / sum) })
  }
  return {
    ...current,
    base: current,
    target,
    start: Date.now(),
    duration,
    fans: [...fans],
    ...(replyExtra ? { replyExtra } : {}),
    ...(pollTarget ? { pollTarget } : {}),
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
  /** Character accounts whose post just finished its wave: a moment brands and strangers might notice (true for a reel). */
  const finished = new Map()
  const newReacts = []

  for (const post of getAllPosts()) {
    if (post.deleted) continue
    const key = profileKeyOf(post)

    // 0.13: a scheduled post's time came. Stamp it with the chronicle's clock; if it went up while
    // no GM was here, give it the numbers it would have gathered by now instead of a live wave.
    if (post.scheduled && !post.published) {
      changes[`posts.${post.id}.published`] = true
      changes[`posts.${post.id}.chronicleLabel`] = now - post.created < 10 * 60 * 1000 ? chronicleStamp() : chronicleStampAt(post.created)
      if (!post.crowd && now - (post.created ?? 0) > WAVE_WINDOW_MS) {
        const n = settledNumbers(key ? followerCount(key) : 500)
        const plan = planOf(key)
        const u = plan ? usualFor(post, plan) : { likes: null, retweets: null }
        if (u.likes !== null) n.likes = u.likes
        if (u.retweets !== null) n.reposts = u.retweets
        changes[`posts.${post.id}.crowd`] = { likes: n.likes, reposts: n.reposts, followers: 0, done: true }
        continue
      }
    }

    if (!post.crowd) {
      if (now - (post.created ?? 0) > WAVE_WINDOW_MS || post.scrubbed) continue
      const target = planWave(post, key ? followerCount(key) : 0, growth())
      // 0.18: the likes and retweets the setup note says this account usually gets
      const plan = !post.repostOf && !post.history ? planOf(key) : null
      const u = plan ? usualFor(post, plan) : { likes: null, retweets: null }
      if (u.likes !== null) target.likes = u.likes
      if (u.retweets !== null) target.reposts = u.retweets
      else if (u.likes !== null) target.reposts = Math.round(target.likes * (0.02 + Math.random() * 0.06))
      // A reel travels further than a post.
      if (post.reel) for (const k of ['likes', 'reposts', 'followers']) target[k] = Math.round((target[k] ?? 0) * REEL_REACH)
      const duration = WAVE_MS.min + Math.random() * (WAVE_MS.max - WAVE_MS.min)
      const wave = waveRecord({ ...post, crowd: null }, target, duration)
      // SPCs in the character's circle like it, and now and then say something.
      if (reactionsOn() && isPlayerKey(key) && !post.history && !(post.repostOf && !post.text)) {
        const npcs = planReactions(spcCircle(key))
        if (npcs.length) {
          wave.npcs = npcs
          if (npcs.some(r => r.comment)) newReacts.push(post.id)
        }
      }
      changes[`posts.${post.id}.crowd`] = wave
      if (wave.fans.length) newWaves.push(post.id)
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
      const member = crowdMember(fan.crowdId)
      const person = fan.cast ? (planOf(key)?.people.find(p => p.handle === fan.cast) ?? { name: fan.name || fan.handle, handle: fan.handle, role: 'other', lines: [] }) : null
      const reply = person
        ? castReply(person, fan.text, now, key)
        : member
        ? crowdReply(member, fan.text, now)
        : { id: foundry.utils.randomID(), authorUserId: null, authorActorId: null, authorName: null, persona: { name: fan.handle, handle: fan.handle, avatar: '' }, crowd: true, text: fan.text, created: now, chronicleLabel: chronicleStamp(), deleted: false }
      changes[`posts.${post.id}.replies.${reply.id}`] = reply
    }
    if (fansLanded) changes[`posts.${post.id}.crowd.fans`] = fans.map(fan => fan.at <= fraction ? { ...fan, posted: true } : fan)
    landReactions(post, fraction >= 1 ? 1 : fraction, now, changes)

    if (fraction >= 1) {
      changes[`posts.${post.id}.crowd.done`] = true
      // Replies past what lands one by one (a setup note's big reply counts) join the count now
      if (crowd.replyExtra) {
        changes[`posts.${post.id}.crowd.moreReplies`] = (Number(crowd.moreReplies) || 0) + crowd.replyExtra
        changes[`posts.${post.id}.crowd.replyExtra`] = 0
      }
      if (key && !key.startsWith('p_') && !post.exposure) finished.set(key, finished.get(key) || !!post.reel)
    }
  }

  // Live streams: the audience drifts in and out, hearts float up, strangers chat.
  const heatLevel = getHeat().level
  const newLives = []
  for (const live of getLives()) {
    if (live.ended) continue
    if (now - (live.started ?? 0) > LIVE_MAX_MS) { changes[`lives.${live.id}.ended`] = now; continue }
    const key = profileKeyOf(live)
    const c = live.crowd ?? {}
    if (c.target == null) newLives.push(live.id)
    let target = c.target ?? liveAudience(key ? followerCount(key) : 0, growth())
    if (Math.random() < 0.15) target = Math.max(2, Math.round(target * (0.8 + Math.random() * 0.5)))
    const prev = c.viewers ?? 0
    const viewers = Math.max(0, Math.round(prev + (target - prev) * 0.35 + (Math.random() - 0.5) * Math.max(2, target * 0.08)))
    const lines = live.aiLines ?? []
    let lineIdx = c.lineIdx ?? 0
    const chatCount = viewers < 1 ? 0 : Math.min(3, Math.floor(Math.random() * (1.4 + Math.log10(1 + viewers))))
    for (let i = 0; i < chatCount; i++) {
      const cid = foundry.utils.randomID()
      const text = lineIdx < lines.length ? lines[lineIdx++] : liveLine(heatLevel)
      const m = crowdFor({ text: live.title ?? '' }, 1)[0]
      changes[`lives.${live.id}.chat.${cid}`] = { id: cid, crowd: true, handle: m?.handle ?? fanHandle(), ...(m ? { crowdId: m.id } : {}), text, created: now + i }
    }
    changes[`lives.${live.id}.crowd`] = {
      target,
      viewers,
      peak: Math.max(c.peak ?? 0, viewers),
      hearts: (c.hearts ?? 0) + Math.round(viewers * (0.05 + Math.random() * 0.25)),
      lineIdx
    }
    const gain = Math.round(viewers * 0.006 * Math.random() * growth())
    if (key && gain) followerDelta.set(key, (followerDelta.get(key) ?? 0) + gain)
  }

  const profiles = getProfiles()
  for (const [key, delta] of followerDelta) {
    if (!delta) continue
    changes[`profiles.${key}.crowdFollowers`] = Math.max(0, (profiles[key]?.crowdFollowers ?? 0) + delta)
  }

  if (repliesOn()) queueAnswers(now, changes)

  if (Object.keys(changes).length) await writeStore(changes, { quiet: true })
  for (const id of newWaves) aiFanPass(id)
  for (const id of newReacts) aiReactPass(id)
  for (const id of newLives) aiLivePass(id)
  for (const [key, reel] of finished) {
    await cityNotices(key, { reel }).catch(err => console.error(`${MODULE_ID} | city notice failed`, err))
    await maybeHunter(key).catch(err => console.error(`${MODULE_ID} | hunter check failed`, err))
  }
  if (repliesOn()) answerPass().catch(err => console.error(`${MODULE_ID} | SPC answers failed`, err))
  geoPass().catch(err => console.error(`${MODULE_ID} | geotags failed`, err))
  hunterPass().catch(err => console.error(`${MODULE_ID} | hunters failed`, err))
}

/** After a character's post settles: maybe a brand writes, maybe a stranger notices something. */
async function cityNotices (key, { reel = false } = {}) {
  const profile = getProfiles()[key] ?? {}
  const tier = tierIndex(followerCount(key))
  if (tier < 2) return
  const now = Date.now()
  if (game.settings.get(MODULE_ID, 'brandDeals') && !profile.dealOpen && !profile.activeDeal &&
      now - (profile.lastDeal ?? 0) > DEAL_GAP_MS && Math.random() < 0.35) {
    await sendDeal(key)
  }
  // A reel gets more eyes on it, so more chance someone notices something.
  if (game.settings.get(MODULE_ID, 'autoExposure') && Math.random() < 0.05 * tier * (reel ? REEL_EXPOSURE : 1)) {
    const type = pick(Object.keys(EXPOSURE))
    await exposeAccount(key, type)
    ui.notifications.info(L('Exposure.Auto', { name: accountOf(key)?.name ?? '?', type: L(`Exposure.${type}`) }))
  }
}

/** AI-written chat lines for a fresh live stream, used before the built-in ones. Fire and forget. */
async function aiLivePass (liveId) {
  if (!game.settings.get(MODULE_ID, 'aiFans') || !forgeReady()) return
  const live = getLive(liveId)
  if (!live) return
  try {
    const key = profileKeyOf(live)
    const lines = await writeLiveChat({
      author: accountOf(key)?.name ?? 'Someone',
      followers: compact(key ? followerCount(key) : 0),
      title: live.title || 'Just went live'
    }, 8)
    if (lines.length) await writeStore({ [`lives.${liveId}.aiLines`]: lines }, { quiet: true })
  } catch (err) {
    if (!aiFanWarned) console.warn(`${MODULE_ID} | AI live chat failed; using built-in lines`, err)
    aiFanWarned = true
  }
}

/** A scheduled post just became due: show it (and buzz the phone) without waiting for a store update. */
function dueScan () {
  const now = Date.now()
  const due = getAllPostsRaw().some(p => p.scheduled && p.created > lastDueScan && p.created <= now)
  lastDueScan = now
  if (!due) return
  checkForNewActivity()
  refreshOpenViews()
  phoneRef?.refreshHomeScreens?.()
}

function startTicker () {
  if (tickTimer) clearInterval(tickTimer)
  tickTimer = setInterval(() => {
    crowdTick().catch(err => console.error(`${MODULE_ID} | crowd tick failed`, err))
    cityPulseTick().catch(err => console.error(`${MODULE_ID} | city post failed`, err))
  }, TICK_MS)
}

// ------------------------------------------------------------------ the cast (0.10): SPCs, places, hunters

const reactionsOn = () => !!game.settings.get(MODULE_ID, 'npcReactions')
const repliesOn = () => !!game.settings.get(MODULE_ID, 'npcReplies')
const geotagsOn = () => !!game.settings.get(MODULE_ID, 'geotags')
const huntersOn = () => !!game.settings.get(MODULE_ID, 'hunters')

/** A player character's account (an Actor someone plays). */
function isPlayerKey (key) {
  if (!key || key.startsWith('p_')) return false
  return !!game.actors.get(key)?.hasPlayerOwner
}

/** A Storyteller character with a Nightfeed account (written by the Forge, by hand or built in). */
function isSpcAccount (key) {
  if (!key || key.startsWith('p_')) return false
  const actor = game.actors.get(key)
  if (!actor || actor.hasPlayerOwner) return false
  const social = getProfiles()[key]?.social
  return !!social && social !== 'none'
}

/** SPC accounts close to this character: they follow them, or the character follows them. */
function spcCircle (key) {
  const profiles = getProfiles()
  return Object.keys(profiles).filter(k => k !== key && isSpcAccount(k) && (isFollowing(k, key) || isFollowing(key, k)))
}

/** What the AI gets told about an SPC who is writing. */
function spcDetails (key) {
  const actor = game.actors.get(key)
  const stored = getProfiles()[key] ?? {}
  return {
    name: actor?.name ?? 'Someone',
    handle: stored.handle || slugHandle(actor?.name ?? ''),
    bio: stored.bio || '(none)',
    style: stored.style || '(decide from who they are)',
    character: actor ? npcBrief(actor) : {}
  }
}

const nameForThread = r => r.crowd ? `@${r.persona?.handle ?? 'someone'}` : authorOf(r).name

/** A reply written as an SPC (by the GM's client). */
function spcReply (key, text, now = Date.now()) {
  const actor = game.actors.get(key)
  return {
    id: foundry.utils.randomID(),
    authorUserId: game.user.id,
    authorActorId: key,
    authorName: actor?.name ?? null,
    persona: null,
    npc: true,
    text: String(text ?? '').trim().slice(0, MAX_LEN),
    created: now,
    chronicleLabel: chronicleStamp(),
    deleted: false
  }
}

/** Posts with an SPC comment request at the AI. */
const reactInFlight = new Set()

/** Fills in the AI-written comments for the SPCs reacting to a post. Fire and forget. */
async function aiReactPass (postId) {
  if (!forgeReady() || reactInFlight.has(postId)) return
  const post = getPost(postId)
  const pending = (post?.crowd?.npcs ?? []).filter(r => r.comment && !r.text && !r.posted)
  if (!pending.length) return
  reactInFlight.add(postId)
  try {
    const author = authorOf(post)
    const written = {}
    for (const r of pending) {
      try {
        const d = spcDetails(r.key)
        const text = await writeReaction({
          ...d,
          author: `${author.name} (@${author.handle})`,
          post: post.text || (post.reel ? `(a short video: ${post.reel.desc || 'no description'})` : '(a photo)'),
          thread: threadLines(Object.values(post.replies ?? {}), nameForThread),
          task: `Write the comment ${d.name} leaves on this post.`
        })
        if (text) written[r.key] = text
      } catch (err) {
        if (!aiFanWarned) console.warn(`${MODULE_ID} | AI SPC comment failed; using a built-in line`, err)
        aiFanWarned = true
      }
    }
    const fresh = getPost(postId)?.crowd?.npcs
    if (!fresh || !Object.keys(written).length) return
    await writeStore({ [`posts.${postId}.crowd.npcs`]: fresh.map(r => written[r.key] && !r.posted ? { ...r, text: written[r.key] } : r) }, { quiet: true })
  } finally {
    reactInFlight.delete(postId)
  }
}

/** The reactions due by this point of a wave: likes and comments, added to `changes`. */
function landReactions (post, fraction, now, changes) {
  const npcs = post.crowd?.npcs ?? []
  let landed = false
  for (const r of npcs) {
    if (r.posted || r.at > fraction || !isSpcAccount(r.key)) continue
    landed = true
    if (r.like && !post.likes?.[r.key]) changes[`posts.${post.id}.likes.${r.key}`] = now
    if (r.comment) {
      const reply = spcReply(r.key, r.text || reactLine(`${post.id}:${r.key}`), now)
      changes[`posts.${post.id}.replies.${reply.id}`] = reply
    }
  }
  if (landed) changes[`posts.${post.id}.crowd.npcs`] = npcs.map(r => r.at <= fraction ? { ...r, posted: true } : r)
}

/** A reply from a player (their character, or a persona they post as). */
function fromPlayer (reply) {
  if (!reply || reply.crowd || reply.npc || reply.deleted) return false
  if (reply.authorActorId) return isPlayerKey(reply.authorActorId)
  const user = game.users.get(reply.authorUserId)
  return !!user && !user.isGM
}

/** How long a reply waits for an SPC's answer before it's too old to answer. */
const ANSWER_WINDOW_MS = 3 * 60 * 60 * 1000
const ANSWERS_PER_THREAD = 12

/**
 * Which SPC should answer this reply: the post's author when it's an SPC,
 * or an SPC who already commented on the thread and is @mentioned.
 */
function answererFor (post, reply) {
  const owner = profileKeyOf(post)
  if (isSpcAccount(owner) && profileKeyOf(reply) !== owner) return owner
  const spcs = new Set(Object.values(post.replies ?? {}).filter(r => r?.npc && !r.deleted).map(r => r.authorActorId))
  for (const key of spcs) {
    const handle = getProfiles()[key]?.handle || slugHandle(game.actors.get(key)?.name ?? '')
    if (mentions(reply.text, handle)) return key
  }
  return null
}

/** Finds new player replies an SPC should answer, and books the answer a few minutes out. */
function queueAnswers (now, changes) {
  for (const post of getAllPosts()) {
    if (post.deleted || post.scrubbed) continue
    const answers = post.npcAnswers ?? {}
    if (Object.keys(answers).length >= ANSWERS_PER_THREAD) continue
    for (const reply of Object.values(post.replies ?? {})) {
      if (answers[reply.id] || now - (reply.created ?? 0) > ANSWER_WINDOW_MS || !fromPlayer(reply)) continue
      const owner = profileKeyOf(post)
      if (getProfiles()[owner]?.hunter && !getHunters()[getProfiles()[owner].hunter]?.called) {
        changes[`posts.${post.id}.npcAnswers.${reply.id}`] = { key: owner, state: 'gm' }
        ui.notifications.info(L('Hunter.Replied', { who: authorOf(reply).name, handle: getProfiles()[owner]?.name ?? owner.slice(2) }))
        continue
      }
      const key = answererFor(post, reply)
      if (!key) continue
      changes[`posts.${post.id}.npcAnswers.${reply.id}`] = { key, due: now + replyDelayMs(), state: 'due' }
    }
  }
}

const answerInFlight = new Set()
/** Without the AI, the GM is told once per reply, so they can answer by hand. */

/** Writes the SPC answers that are due. GM client, fire and forget. */
async function answerPass () {
  const now = Date.now()
  for (const post of getAllPosts()) {
    for (const [replyId, a] of Object.entries(post.npcAnswers ?? {})) {
      if (a?.state !== 'due' || a.due > now || answerInFlight.has(replyId)) continue
      const reply = post.replies?.[replyId]
      if (!reply || reply.deleted || post.deleted) {
        await writeStore({ [`posts.${post.id}.npcAnswers.${replyId}.state`]: 'skipped' }, { quiet: true })
        continue
      }
      answerInFlight.add(replyId)
      try {
        const d = spcDetails(a.key)
        const who = authorOf(reply)
        let text = ''
        if (forgeReady()) {
          try {
            const owner = authorOf(post)
            text = await writeReaction({
              ...d,
              author: `${owner.name} (@${owner.handle})`,
              post: post.text || (post.reel ? `(a short video: ${post.reel.desc || 'no description'})` : '(a photo)'),
              thread: threadLines(Object.values(post.replies ?? {}), nameForThread),
              task: `${who.name} (@${who.handle}) just replied${post.history ? ' to this old post' : ''}. Write ${d.name}'s answer to them. Start with @${who.handle}.`
            })
          } catch (err) {
            console.warn(`${MODULE_ID} | AI SPC answer failed`, err)
          }
        }
        if (!text) {
          await writeStore({ [`posts.${post.id}.npcAnswers.${replyId}.state`]: 'gm' }, { quiet: true })
          ui.notifications.info(L('Cast.AnswerByHand', { who: who.name, name: d.name }))
          continue
        }
        if (!mentions(text, who.handle)) text = `@${who.handle} ${text}`
        const answer = spcReply(a.key, text)
        await writeStore({
          [`posts.${post.id}.replies.${answer.id}`]: answer,
          [`posts.${post.id}.npcAnswers.${replyId}.state`]: 'done'
        })
      } finally {
        answerInFlight.delete(replyId)
      }
    }
  }
}

// ---- places: post locations on the Maps app

const MAP_ID = 'vtm-chronicle-phone-map'
let lastGeocode = 0
let geoBusy = false

/** The Maps app's pins, as {label, lat, lng}. */
function mapPins () {
  if (!game.modules.get(MAP_ID)?.active) return []
  const store = game.journal.find(j => j.getFlag(MAP_ID, 'isMapStore'))
  return Object.values(store?.getFlag(MAP_ID, 'items') ?? {}).filter(i => i?.type === 'marker' && i.label)
}

function mapCenter () {
  const store = game.journal.find(j => j.getFlag(MAP_ID, 'isMapStore'))
  const v = store?.getFlag(MAP_ID, 'defaultView')
  return Number.isFinite(v?.lat) && Number.isFinite(v?.lng) ? { lat: v.lat, lng: v.lng } : { lat: 36.1699, lng: -115.1398 }
}

/** OpenStreetMap's free search, at most once a second, kept to the chronicle's area. */
async function geocode (label) {
  const center = mapCenter()
  const wait = Math.max(0, 1100 - (Date.now() - lastGeocode))
  if (wait) await new Promise(resolve => setTimeout(resolve, wait))
  lastGeocode = Date.now()
  const box = [center.lng - 0.6, center.lat + 0.45, center.lng + 0.6, center.lat - 0.45].map(n => n.toFixed(4)).join(',')
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&viewbox=${box}&bounded=1&q=${encodeURIComponent(label)}`
  try {
    const res = await fetch(url)
    const hit = res.ok ? (await res.json())?.[0] : null
    const point = hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : null
    return point && nearCity(point, center) ? { ...point, label, source: 'osm' } : null
  } catch (err) {
    console.warn(`${MODULE_ID} | Looking up "${label}" on the map failed`, err)
    return undefined
  }
}

/** Where a place label is: a Maps pin first, then what we looked up before, then OpenStreetMap. */
async function resolvePlace (label) {
  const pin = matchPin(label, mapPins())
  if (pin) return pin
  const slug = placeSlug(label)
  const cached = findStore()?.getFlag(MODULE_ID, 'places')?.[slug]
  if (cached) return cached.none ? null : cached
  const found = await geocode(label)
  if (found === undefined) return undefined
  await writeStore({ [`places.${slug}`]: found ?? { none: true, at: Date.now() } }, { quiet: true })
  return found
}

/** Gives a few posts with a location their point on the map. Active GM, each tick. */
async function geoPass () {
  if (geoBusy || !geotagsOn() || !game.modules.get(MAP_ID)?.active) return
  geoBusy = true
  try {
    const todo = getAllPosts().filter(p => !p.deleted && p.location && !p.geo).sort((a, b) => b.created - a.created).slice(0, 4)
    for (const post of todo) {
      const place = await resolvePlace(post.location)
      if (place === undefined) break
      await writeStore({ [`posts.${post.id}.geo`]: place ? { lat: place.lat, lng: place.lng } : { none: true } }, { quiet: true })
    }
  } finally {
    geoBusy = false
  }
}

/**
 * Posts with a point on the map that this viewer may see. For the Maps app.
 * @param {object} [opts]
 * @param {string} [opts.viewer] - the viewing account (an Actor id); the GM sees everything
 * @param {string} [opts.key] - only this account's posts (their trail)
 */
function geotags ({ viewer = null, key = null } = {}) {
  const isGM = game.user.isGM
  const cache = new Map()
  return getAllPosts()
    .filter(p => !p.deleted && (isGM || !p.scrubbed) && Number.isFinite(p.geo?.lat) && Number.isFinite(p.geo?.lng))
    .filter(p => !key || profileKeyOf(p) === key)
    .filter(p => canSeeAccount(profileKeyOf(p), viewer, isGM))
    .sort((a, b) => a.created - b.created)
    .map(p => {
      const a = accountOf(profileKeyOf(p), cache) ?? authorOf(p)
      return {
        postId: p.id,
        key: profileKeyOf(p),
        name: a.name,
        handle: a.handle,
        avatar: a.avatar || '',
        initials: a.initials,
        label: p.location,
        lat: p.geo.lat,
        lng: p.geo.lng,
        created: p.created,
        time: shortAge(p.created),
        text: String(p.text ?? '').slice(0, 120),
        history: !!p.history,
        reel: !!p.reel
      }
    })
}

/** Place names for the composer's suggestions: the Maps pins, then places this account posts from. */
function placeSuggestions (key) {
  const own = usualPlaces(getAllPosts().filter(p => !p.deleted && profileKeyOf(p) === key)).map(p => p.label)
  return [...new Set([...mapPins().map(p => p.label), ...own])].slice(0, 40)
}

// ---- hunters

function getHunters () {
  return findStore()?.getFlag(MODULE_ID, 'hunters') ?? {}
}

const activeHunters = () => Object.values(getHunters()).filter(h => h && !h.called && !h.done)
/** The hunter on this character, still at work or ready to move (until the GM calls it off). */
const hunterOn = key => Object.values(getHunters()).find(h => h && !h.called && h.target === key) ?? null
const hunterKeyOf = h => `p_${slugHandle(h.persona.handle)}`

/** GM: a hunter starts watching this character. */
async function spawnHunter (target, { quiet = false } = {}) {
  if (!game.user.isGM || !target || target.startsWith('p_')) return null
  if (hunterOn(target)) return hunterOn(target)
  const id = foundry.utils.randomID()
  const persona = hunterPersona(`${target}:${id}`)
  persona.handle = slugHandle(persona.handle)
  const hunter = { id, target, persona, stage: 'follow', next: Date.now() + 60000, created: Date.now(), called: false, done: false, log: [] }
  await writeStore({
    [`hunters.${id}`]: hunter,
    [`profiles.${hunterKeyOf(hunter)}.name`]: persona.name,
    [`profiles.${hunterKeyOf(hunter)}.bio`]: persona.bio,
    [`profiles.${hunterKeyOf(hunter)}.crowdFollowers`]: Math.round(40 + Math.random() * 300),
    [`profiles.${hunterKeyOf(hunter)}.hunter`]: id
  }, { quiet: true })
  if (!quiet) ui.notifications.info(L('Hunter.Spawned', { handle: persona.handle, name: accountOf(target)?.name ?? '?' }))
  return hunter
}

async function callOffHunter (id) {
  const h = getHunters()[id]
  if (!h) return
  await writeStore({
    [`hunters.${id}.called`]: true,
    [`profiles.${h.target}.followers.-=${hunterKeyOf(h)}`]: null
  })
}

/** What the hunter writes for a stage: the AI when it can, else a built-in line. */
async function hunterWords (h, stage, place) {
  const target = accountOf(h.target)
  if (aiCityOn()) {
    try {
      const text = await writeHunterPost({
        persona: `${h.persona.name} (@${h.persona.handle})`,
        bio: h.persona.bio,
        target: `${target?.name ?? 'them'} (@${target?.handle ?? ''})`,
        place: place || 'around downtown',
        recent: recentPostsText(h.target),
        stage
      })
      if (text) return text
    } catch (err) {
      console.warn(`${MODULE_ID} | AI hunter post failed; using a built-in one`, err)
    }
  }
  return hunterText(stage, { place, handle: target?.handle ?? '', seed: h.id })
}

/** Moves one hunter a stage on. */
async function advanceHunter (h) {
  const hk = hunterKeyOf(h)
  const now = Date.now()
  const own = getAllPosts().filter(p => !p.deleted && !p.scrubbed && profileKeyOf(p) === h.target)
  const place = usualPlaces(own)[0]?.label ?? ''
  const changes = {}
  const at = HUNTER_STAGES.indexOf(h.stage)
  const next = HUNTER_STAGES[at + 1] ?? 'ready'
  switch (h.stage) {
    case 'follow':
      changes[`profiles.${h.target}.followers.${hk}`] = now
      break
    case 'likes': {
      // Deep likes: the oldest posts first, the way someone scrolling back through months does.
      const old = own.slice().sort((a, b) => a.created - b.created).slice(0, 3)
      for (const p of old) changes[`posts.${p.id}.likes.${hk}`] = now
      break
    }
    case 'coincidence': {
      const text = await hunterWords(h, 'coincidence', place)
      const postId = await apiPost({ persona: { name: h.persona.name, handle: h.persona.handle }, text, location: place })
      if (postId) changes[`posts.${postId}.hunter`] = h.id
      break
    }
    case 'contact': {
      const latest = own.sort((a, b) => b.created - a.created)[0]
      const text = await hunterWords(h, 'contact', place)
      if (latest) {
        const rid = foundry.utils.randomID()
        changes[`posts.${latest.id}.replies.${rid}`] = { id: rid, authorUserId: game.user.id, authorActorId: null, authorName: null, persona: { name: h.persona.name, handle: h.persona.handle, avatar: '' }, text, created: now, chronicleLabel: chronicleStamp(), deleted: false }
      } else {
        await apiPost({ persona: { name: h.persona.name, handle: h.persona.handle }, text })
      }
      break
    }
    case 'ready': {
      const name = accountOf(h.target)?.name ?? '?'
      changes[`hunters.${h.id}.done`] = true
      ui.notifications.warn(L('Hunter.Ready', { handle: h.persona.handle, name }), { permanent: true })
      try {
        game.modules.get(CORE_ID)?.api?.wire?.emit?.('feed.hunter', { title: L('Hunter.Wire', { handle: h.persona.handle, name }), severity: 'danger', source: MODULE_ID, actorId: h.target, icon: 'fa-solid fa-user-secret', data: { hunterId: h.id } })
      } catch (err) { /* the wire is optional */ }
      break
    }
  }
  if (h.stage !== 'ready') {
    changes[`hunters.${h.id}.stage`] = next
    changes[`hunters.${h.id}.next`] = now + hunterDelay()
  }
  changes[`hunters.${h.id}.log`] = [...(h.log ?? []), { stage: h.stage, at: now }].slice(-10)
  await writeStore(changes, { quiet: true })
}

let hunterBusy = false
async function hunterPass () {
  if (hunterBusy) return
  hunterBusy = true
  try {
    const now = Date.now()
    for (const h of activeHunters()) {
      if ((h.next ?? 0) > now) continue
      await advanceHunter(h).catch(err => console.error(`${MODULE_ID} | hunter step failed`, err))
    }
  } finally {
    hunterBusy = false
  }
}

/** After a character's post settles: a high-exposure character may pick up a hunter. */
async function maybeHunter (key) {
  if (!huntersOn() || !isPlayerKey(key) || hunterOn(key)) return
  if (getWatch().level < 3 || incidentsFor(key) < 1) return
  if (Math.random() < 0.25) await spawnHunter(key, { quiet: true }).then(h => h && ui.notifications.info(L('Hunter.Noticed', { handle: h.persona.handle, name: accountOf(key)?.name ?? '?' })))
}

/** For the GM's profile tools: the hunter on this account, or this account being a hunter. */
function hunterView (key) {
  const stored = getProfiles()[key] ?? {}
  const own = stored.hunter ? getHunters()[stored.hunter] : null
  const on = own ?? hunterOn(key)
  if (!on || on.called) return null
  return {
    id: on.id,
    isHunter: !!own,
    handle: on.persona.handle,
    target: accountOf(on.target)?.handle ?? '?',
    stage: L(`Hunter.Stage.${on.done ? 'done' : on.stage}`),
    next: on.done ? '' : relativeLeft(on.next),
    done: !!on.done,
    hunterKey: hunterKeyOf(on)
  }
}

// ---- story highlights

function highlightsOf (key) {
  return Object.values(getProfiles()[key]?.highlights ?? {}).filter(h => h && Object.keys(h.items ?? {}).length)
    .sort((a, b) => (a.created ?? 0) - (b.created ?? 0))
}

/** Asks for a highlight to add this story to: an existing one or a new title. */
async function addToHighlight (key, story) {
  const Dialog = foundry.applications?.api?.DialogV2
  if (!Dialog || !key || !story) return
  const existing = highlightsOf(key)
  const options = existing.map(h => `<option value="${h.id}">${esc(h.title)}</option>`).join('')
  const choice = await Dialog.wait({
    window: { title: L('Highlight.Title'), icon: 'fa-solid fa-circle-plus' },
    classes: ['vtmc-window', 'nf-hl-app'],
    position: { width: 340 },
    content: `<div class="nf-setup">
      ${existing.length ? `<label class="nf-setup-field"><span>${L('Highlight.AddTo')}</span><select name="hid"><option value="">${L('Highlight.New')}</option>${options}</select></label>` : ''}
      <label class="nf-setup-field"><span>${L('Highlight.Name')}</span><input type="text" name="title" maxlength="16" placeholder="${esc(L('Highlight.NamePlaceholder'))}"></label>
    </div>`,
    buttons: [
      { action: 'cancel', label: L('Setup.Cancel'), icon: 'fa-solid fa-xmark', callback: () => null },
      { action: 'ok', label: L('Highlight.Save'), icon: 'fa-solid fa-check', default: true, callback: (event, button) => ({ hid: button.form?.elements?.hid?.value ?? '', title: button.form?.elements?.title?.value ?? '' }) }
    ],
    rejectClose: false
  }).catch(() => null)
  if (!choice) return
  const hid = choice.hid || foundry.utils.randomID()
  const isNew = !choice.hid
  const item = { id: story.id, image: story.image, caption: story.caption ?? '', created: story.created }
  const changes = { [`profiles.${key}.highlights.${hid}.items.${story.id}`]: item }
  if (isNew) {
    changes[`profiles.${key}.highlights.${hid}.id`] = hid
    changes[`profiles.${key}.highlights.${hid}.title`] = String(choice.title || L('Highlight.Default')).trim().slice(0, 16)
    changes[`profiles.${key}.highlights.${hid}.created`] = Date.now()
    changes[`profiles.${key}.highlights.${hid}.cover`] = story.image
  }
  await writeStore(changes)
  coreUi()?.toast?.(L('Highlight.Saved'), { title: appLabel() })
}

// ------------------------------------------------------------------ api

/**
 * For GM macros and other suite modules: posts to the feed as a persona
 * (an outlet or account) or as an Actor, without opening the phone.
 *   game.modules.get('vtm-chronicle-phone-feed').api.post({
 *     persona: { name: 'Desert Wire', handle: 'desertwire' },
 *     text: 'Power out along Fremont Street. #blackout',
 *     breaking: true
 *   })
 */
/** 0.17.1: the city account a name points at ("The Late Desk LV", "@latedesklv", "latedesklv"), or null. */
function cityAccountFor (raw) {
  const n = String(raw ?? '').trim().toLowerCase().replace(/^@/, '')
  if (!n) return null
  const flat = n.replace(/[^a-z0-9]+/g, '')
  const all = getRoster()
  return all.find(a => a.name.toLowerCase() === n) ?? all.find(a => a.handle === flat) ?? all.find(a => a.name.toLowerCase().replace(/[^a-z0-9]+/g, '') === flat) ?? null
}

// ------------------------------------------------------------------ written replies (0.19)

/**
 * Who a name or @handle is: a character (by their Twitter handle, full name or a first name
 * only one character has), a city account, or else a plain account with that handle.
 * @returns {{actorId?: string, name: string, persona?: object}|null}
 */
function whoIs (raw) {
  const bare = String(raw ?? '').trim().replace(/^@+/, '').trim()
  if (!bare) return null
  const low = bare.toLowerCase()
  const flat = low.replace(/[^a-z0-9]+/g, '')
  const profiles = getProfiles()
  const actors = [...game.actors]
  const byFirst = actors.filter(a => a.name.toLowerCase().split(/\s+/)[0] === low)
  const actor = actors.find(a => profiles[a.id]?.handle && profiles[a.id].handle.toLowerCase() === flat) ??
    actors.find(a => a.name.toLowerCase() === low) ??
    actors.find(a => a.name.toLowerCase().replace(/[^a-z0-9]+/g, '') === flat) ??
    (byFirst.length === 1 ? byFirst[0] : null)
  if (actor) return { actorId: actor.id, name: actor.name }
  const city = cityAccountFor(bare)
  if (city) return { name: city.name, persona: { name: city.name, handle: city.handle, avatar: city.avatar || '' } }
  const own = profiles[`p_${flat}`]
  return { name: own?.name || bare, persona: { name: own?.name || bare, handle: flat || 'anon', avatar: own?.pfp || own?.avatar || '' } }
}

/** A reply written by the Storyteller, as whoever `who` is. */
function writtenReply (who, text, created) {
  return {
    id: foundry.utils.randomID(),
    authorUserId: game.user.id,
    authorActorId: who.actorId ?? null,
    authorName: who.actorId ? who.name : null,
    persona: who.actorId ? null : who.persona,
    // npc: written by the GM, so no SPC auto-answers it as if a player said it
    npc: true,
    text: String(text ?? '').trim().slice(0, MAX_LEN),
    created,
    chronicleLabel: created >= Date.now() - 60000 ? chronicleStamp() : chronicleStampAt(created),
    deleted: false
  }
}

/** "@SundayFunday: I CAME HERE FOR CHICKEN WINGS" lines (or {by, text} objects) -> [{by, text}]. */
function replyLines (input) {
  if (Array.isArray(input)) return input.map(r => typeof r === 'string' ? replyLines(r)[0] : r).filter(r => r?.by && String(r.text ?? '').trim())
  return String(input ?? '').split(/\r?\n/).map(l => l.match(/^\s*(@?[^:\n]{1,60}?)\s*:\s*(.+)$/)).filter(Boolean).map(m => ({ by: m[1].trim(), text: m[2].trim() }))
}

/**
 * GM: adds replies, in order, from the characters or accounts named, and can set the tweet's
 * numbers (likes, retweets, how many people replied in all). `settle` stops the crowd adding its own.
 * @returns {Promise<{added: number, who: string[]}>}
 */
async function addReplies (postId, replies, { likes = null, retweets = null, replyCount = null, settle = true } = {}) {
  if (!game.user.isGM) throw new Error(`${MODULE_ID} | adding replies is GM-only`)
  const post = getPost(postId)
  if (!post) throw new Error(`${MODULE_ID} | No post ${postId}`)
  const list = replyLines(replies)
  const changes = {}
  const now = Date.now()
  const from = Math.min(now - 60000, (post.created ?? now) + 60000)
  const step = list.length > 1 ? (now - from) / list.length : 0
  const who = []
  list.forEach((r, i) => {
    const w = whoIs(r.by)
    if (!w) return
    const reply = writtenReply(w, r.text, Math.round(from + step * (i + 1)))
    changes[`posts.${postId}.replies.${reply.id}`] = reply
    who.push(w.actorId ? w.name : `@${w.persona.handle}`)
  })
  const num = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.round(Number(v)))
  const L2 = num(likes)
  const R2 = num(retweets)
  const C2 = num(replyCount)
  const realLikes = Object.values(post.likes ?? {}).filter(Boolean).length
  const realRts = getAllPosts().filter(p => p.repostOf === post.id && !p.deleted).length
  const stored = Object.values(post.replies ?? {}).filter(r => r && !r.deleted).length + who.length
  if (settle || L2 !== null || R2 !== null || C2 !== null) {
    const c = post.crowd ?? {}
    changes[`posts.${postId}.crowd`] = {
      ...c,
      likes: L2 !== null ? Math.max(0, L2 - realLikes) : (c.likes ?? 0),
      reposts: R2 !== null ? Math.max(0, R2 - realRts) : (c.reposts ?? 0),
      followers: c.followers ?? 0,
      // a new written reply takes the place of one of the counted ones, so the total holds
      moreReplies: C2 !== null ? Math.max(0, C2 - stored) : Math.max(0, (c.moreReplies ?? 0) - who.length),
      fans: settle ? [] : (c.fans ?? []),
      npcs: settle ? [] : (c.npcs ?? []),
      replyExtra: 0,
      done: settle ? true : (c.done ?? false)
    }
  }
  await writeStore(changes)
  return { added: who.length, who }
}

/** GM: the "Write the replies" window on a tweet. */
async function openReplyWriter (postId) {
  const Dialog = foundry.applications?.api?.DialogV2
  const post = getPost(postId)
  if (!Dialog || !post || !game.user.isGM) return
  const realLikes = Object.values(post.likes ?? {}).filter(Boolean).length
  const choice = await Dialog.wait({
    window: { title: L('Replies.Title'), icon: 'fa-regular fa-comments' },
    classes: ['vtmc-window', 'nf-hl-app'],
    position: { width: 460 },
    content: `<div class="nf-setup">
      <p class="nf-setup-hint"><i class="fa-solid fa-circle-info"></i> ${L('Replies.Hint')}</p>
      <label class="nf-setup-field"><span>${L('Replies.Lines')}</span><textarea name="lines" rows="7" placeholder="${esc(L('Replies.Placeholder'))}"></textarea></label>
      <div class="nf-setup-row" style="display:flex;gap:8px">
        <label class="nf-setup-field"><span>${L('Replies.Likes')}</span><input type="number" min="0" name="likes" placeholder="${(post.crowd?.likes ?? 0) + realLikes}"></label>
        <label class="nf-setup-field"><span>${L('Replies.Retweets')}</span><input type="number" min="0" name="retweets" placeholder="${post.crowd?.reposts ?? 0}"></label>
        <label class="nf-setup-field"><span>${L('Replies.Count')}</span><input type="number" min="0" name="replyCount" placeholder="${replyCountOf(post)}"></label>
      </div>
      <label class="nf-setup-check"><input type="checkbox" name="settle" checked> ${L('Replies.Settle')}</label>
    </div>`,
    buttons: [
      { action: 'cancel', label: L('Setup.Cancel'), icon: 'fa-solid fa-xmark', callback: () => null },
      {
        action: 'ok',
        label: L('Replies.Go'),
        icon: 'fa-solid fa-check',
        default: true,
        callback: (event, button) => {
          const el = button.form?.elements ?? {}
          return { lines: el.lines?.value ?? '', likes: el.likes?.value, retweets: el.retweets?.value, replyCount: el.replyCount?.value, settle: !!el.settle?.checked }
        }
      }
    ],
    rejectClose: false
  }).catch(() => null)
  if (!choice) return
  const res = await addReplies(postId, choice.lines, choice)
  ui.notifications.info(res.added ? L('Replies.Done', { n: res.added, who: res.who.join(', ') }) : L('Replies.DoneNumbers'))
}

async function apiPost ({ text = '', image = null, images = null, persona = null, actorId = null, breaking = false, breach = false, location = '', sponsored = false, photos = null, spicy = false, by = null, minutesAgo = 0, video = '', videoSeconds = null, replies = null, likes = null, retweets = null, replyCount = null } = {}) {
  // 0.19: `by` names the author (a character's name or @handle, or a city account)
  if (by && !actorId && !persona) {
    const w = whoIs(by)
    if (w?.actorId) actorId = w.actorId
    else if (w) persona = w.persona
  }
  images = (images ?? (image ? [image] : [])).filter(Boolean).slice(0, MAX_IMAGES)
  image = images[0] ?? null
  if (!game.user.isGM) throw new Error(`${MODULE_ID} | api.post() is GM-only`)
  text = String(text ?? '').trim().slice(0, MAX_LEN)
  // Nightfeed 0.11: described photos (drawn blurred, like an account's history) for the After Dark cast.
  photos = (Array.isArray(photos) ? photos : []).map(d => String(d ?? '').trim().slice(0, 200)).filter(Boolean).slice(0, MAX_IMAGES)
  video = String(video ?? '').trim().slice(0, 120)
  if (!text && !image && !photos.length && !video) return null
  const actor = actorId ? game.actors.get(actorId) : null
  if (actorId && !actor) throw new Error(`${MODULE_ID} | No Actor with id ${actorId}`)
  // 0.17.1: a persona named like one of the city accounts (its name, or @handle) posts AS that account
  const city = actor || persona?.handle ? null : cityAccountFor(persona?.name)
  const name = city?.name || persona?.name?.trim() || 'Anonymous'
  const post = {
    ...newPostRecord({ actorId: actor?.id ?? null }),
    persona: actor ? null : city ? { name: city.name, handle: city.handle, avatar: city.avatar || persona?.avatar || '' } : { name, handle: slugHandle(persona?.handle || name), avatar: persona?.avatar ?? '' },
    text,
    image,
    images,
    location: String(location ?? '').slice(0, 60),
    sponsored: !!sponsored,
    kind: breaking && !actor ? 'news' : 'post',
    breach: !!breach,
    ...(photos.length ? { photos } : {}),
    ...(spicy ? { spicy: true } : {})
  }
  const ago = Math.max(0, Number(minutesAgo) || 0)
  if (ago) {
    post.created = Date.now() - ago * 60000
    post.chronicleLabel = chronicleStampAt(post.created)
  }
  if (video) post.reel = { desc: video, video: null, secs: Number(videoSeconds) > 0 ? Math.round(Number(videoSeconds)) : reelSeconds(video, post.id) }
  // Numbers given: the tweet is settled now, so the crowd doesn't start its own wave on it
  const fixed = [likes, retweets, replyCount].some(v => v !== null && v !== undefined && v !== '')
  if (fixed) post.crowd = { likes: 0, reposts: 0, followers: 0, done: true }
  knownPostIds.add(post.id)
  if (!await writeStore({ [`posts.${post.id}`]: post })) return null
  if (breach) await applyBreach(post)
  if (replies || fixed) await addReplies(post.id, replies ?? [], { likes, retweets, replyCount, settle: fixed })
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
  for (const thread of getThreads()) knownMsgCounts.set(thread.id, Object.keys(thread.messages ?? {}).length)
  for (const live of getLives()) knownLiveIds.add(live.id)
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
    if (isNew && !post.deleted && !post.history && post.authorUserId !== game.user.id && !game.user.isGM) {
      const name = authorOf(post).name
      const myHandle = myActorId ? accountOf(myActorId)?.handle : null
      const mentioned = !!myHandle && new RegExp(`(^|\\s)@${myHandle}(\\b|$)`, 'i').test(post.text ?? '')
      // 0.13: the city's own posts buzz the phone now and then, not every time; backfilled ones never do.
      let quiet = false
      if (post.city && !mentioned) {
        const now = Date.now()
        quiet = now - (post.created ?? 0) > 10 * 60 * 1000 || (post.kind !== 'news' && now - lastCityPing < 4 * 60 * 1000)
        if (!quiet) lastCityPing = now
      }
      if (!quiet) {
        phoneRef?.pushNotification({
          title: mentioned ? L('Notify.Mention', { name }) : post.kind === 'news' ? L('Notify.Breaking', { name }) : L('Notify.NewPost', { name }),
          body: String(post.text ?? '').slice(0, 90),
          icon: post.kind === 'news' ? 'fa-solid fa-bolt' : 'fa-solid fa-hashtag'
        }, game.user)
      }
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

  // Direct messages: a player's character, or (for the GM) any persona.
  for (const thread of getThreads()) {
    const msgs = threadMessages(thread)
    const prev = knownMsgCounts.get(thread.id) ?? 0
    knownMsgCounts.set(thread.id, Object.keys(thread.messages ?? {}).length)
    for (const msg of msgs.slice(prev)) {
      if (msg.authorUserId === game.user.id) continue
      const to = otherMember(thread, msg.from)
      const forMe = game.user.isGM ? to.startsWith('p_') : to === myActorId
      if (!forMe) continue
      const name = accountOf(msg.from)?.name ?? '?'
      phoneRef?.pushNotification({
        title: msg.offer ? L('Notify.Offer', { name }) : game.user.isGM ? L('Notify.DmGm', { name, to: accountOf(to)?.handle ?? '' }) : L('Notify.Dm', { name }),
        body: msg.offer ? `${msg.offer.product} · ${money(msg.offer.payout)}` : (msg.text ? String(msg.text).slice(0, 90) : L('Dm.Photo')),
        icon: msg.offer ? 'fa-solid fa-handshake' : 'fa-solid fa-paper-plane',
        appId: MODULE_ID,
        params: { thread: thread.id }
      }, game.user)
    }
  }

  // Someone you follow went live.
  for (const live of getLives()) {
    if (knownLiveIds.has(live.id)) continue
    knownLiveIds.add(live.id)
    const key = profileKeyOf(live)
    if (!liveOn(live) || live.authorUserId === game.user.id || !myActorId || !isFollowing(myActorId, key)) continue
    phoneRef?.pushNotification({
      title: L('Notify.Live', { name: accountOf(key)?.name ?? '?' }),
      body: live.title || '',
      icon: 'fa-solid fa-tower-broadcast',
      appId: MODULE_ID,
      params: { live: live.id }
    }, game.user)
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
  registerXQueueSetting()
  // 0.15: the city crowd (who comments). Built from a seed, so only the GM's changes are stored.
  game.settings.register(MODULE_ID, 'cityCrowd', { scope: 'world', config: false, type: Object, default: CROWD_DEFAULT })
  // 0.16: the app's look. Twitter (a text-first timeline, called Twitter on the phone) or Photo (the original Nightfeed look).
  game.settings.register(MODULE_ID, 'look', {
    name: `${MODULE_ID}.Settings.Look.Name`,
    hint: `${MODULE_ID}.Settings.Look.Hint`,
    scope: 'world',
    config: true,
    type: String,
    choices: { twitter: `${MODULE_ID}.Settings.Look.twitter`, photo: `${MODULE_ID}.Settings.Look.photo` },
    default: 'twitter',
    requiresReload: true
  })
  game.settings.register(MODULE_ID, 'heat', {
    scope: 'world',
    config: false,
    type: Object,
    default: { level: 0, note: '' },
    onChange: onHeatChange
  })

  game.settings.register(MODULE_ID, 'watch', {
    scope: 'world',
    config: false,
    type: Object,
    default: { level: 0, note: '' },
    onChange: () => { if (game.user.isGM) refreshOpenViews() }
  })

  game.settings.register(MODULE_ID, 'brandDeals', {
    name: `${MODULE_ID}.Settings.BrandDeals.Name`,
    hint: `${MODULE_ID}.Settings.BrandDeals.Hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  })

  game.settings.register(MODULE_ID, 'autoExposure', {
    name: `${MODULE_ID}.Settings.AutoExposure.Name`,
    hint: `${MODULE_ID}.Settings.AutoExposure.Hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: false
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

  for (const [key, def] of [['npcReactions', true], ['npcReplies', true], ['geotags', true], ['hunters', false]]) {
    game.settings.register(MODULE_ID, key, {
      name: `${MODULE_ID}.Settings.${key}.Name`,
      hint: `${MODULE_ID}.Settings.${key}.Hint`,
      scope: 'world',
      config: true,
      type: Boolean,
      default: def
    })
  }

  game.settings.register(MODULE_ID, 'askOnNewSpc', {
    name: `${MODULE_ID}.Settings.AskOnNewSpc.Name`,
    hint: `${MODULE_ID}.Settings.AskOnNewSpc.Hint`,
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

  game.settings.register(MODULE_ID, 'aiCity', {
    name: `${MODULE_ID}.Settings.AiCity.Name`,
    hint: `${MODULE_ID}.Settings.AiCity.Hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  })

  // The GM's own AI prompts ({job: text}); only jobs that differ from the default are stored.
  game.settings.register(MODULE_ID, 'aiPrompts', {
    scope: 'world',
    config: false,
    type: Object,
    default: {}
  })

  // Per job: send the Forge's Chronicle Memory with it or not ({job: bool}); only changes from the default are stored.
  game.settings.register(MODULE_ID, 'aiMemory', {
    scope: 'world',
    config: false,
    type: Object,
    default: {}
  })

  game.settings.registerMenu(MODULE_ID, 'promptsMenu', {
    name: `${MODULE_ID}.Prompts.Title`,
    label: `${MODULE_ID}.Prompts.Open`,
    hint: `${MODULE_ID}.Prompts.Hint`,
    icon: 'fa-solid fa-pen-nib',
    type: PromptEditor,
    restricted: true
  })

  // Nightfeed 0.11's After Dark pace, kept so old worlds load; 0.13's city pulse and After Dark share replace it.
  game.settings.register(MODULE_ID, 'afterDark', { scope: 'world', config: false, type: String, default: 'slow' })
  // Nightfeed 0.13: the city posts on its own, from the whole cast.
  game.settings.register(MODULE_ID, 'cityPulse', {
    name: `${MODULE_ID}.Settings.CityPulse.Name`,
    hint: `${MODULE_ID}.Settings.CityPulse.Hint`,
    scope: 'world',
    config: true,
    type: String,
    choices: {
      off: `${MODULE_ID}.Settings.CityPulse.off`,
      slow: `${MODULE_ID}.Settings.CityPulse.slow`,
      normal: `${MODULE_ID}.Settings.CityPulse.normal`,
      lively: `${MODULE_ID}.Settings.CityPulse.lively`
    },
    default: 'normal',
    onChange: () => { pulseAt = null }
  })
  game.settings.register(MODULE_ID, 'afterDarkShare', {
    name: `${MODULE_ID}.Settings.AfterDarkShare.Name`,
    hint: `${MODULE_ID}.Settings.AfterDarkShare.Hint`,
    scope: 'world',
    config: true,
    type: String,
    choices: {
      none: `${MODULE_ID}.Settings.AfterDarkShare.none`,
      little: `${MODULE_ID}.Settings.AfterDarkShare.little`,
      normal: `${MODULE_ID}.Settings.AfterDarkShare.normal`,
      lots: `${MODULE_ID}.Settings.AfterDarkShare.lots`
    },
    default: 'little'
  })
  game.settings.registerMenu(MODULE_ID, 'cityMenu', {
    name: `${MODULE_ID}.CityApp.Title`,
    label: `${MODULE_ID}.CityApp.Open`,
    hint: `${MODULE_ID}.CityApp.Hint`,
    icon: 'fa-solid fa-city',
    type: class extends CityManager {
      constructor (options = {}) { super({ ...options, controller: cityController }) }
    },
    restricted: true
  })
  game.settings.register(MODULE_ID, 'thirstyFans', {
    name: `${MODULE_ID}.Settings.ThirstyFans.Name`,
    hint: `${MODULE_ID}.Settings.ThirstyFans.Hint`,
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

  // "1 post" / "3 posts": {{nfCount n "Key"}} formats Key (or KeyOne when n is 1) with n;
  // {{nfWord n "Key"}} gives only the word.
  const one = (n, key) => (String(n) === '1' && game.i18n.has?.(`${MODULE_ID}.${key}One`)) ? `${key}One` : key
  Handlebars.registerHelper('nfCount', (n, key) => L(one(n, key), { n }))
  Handlebars.registerHelper('nfWord', (n, key) => L(one(n, key)))

  const load = foundry.applications?.handlebars?.loadTemplates ?? globalThis.loadTemplates
  load({
    'nf-post': `${TEMPLATE_DIR}/post.hbs`,
    'nf-heat': `${TEMPLATE_DIR}/heat.hbs`,
    'nf-city': `${TEMPLATE_DIR}/city.hbs`,
    'nf-account-row': `${TEMPLATE_DIR}/account-row.hbs`
  })
})

Hooks.on('updateJournalEntry', (journal) => {
  if (!journal.getFlag(MODULE_ID, STORE_MARKER)) return
  checkForNewActivity()
  refreshOpenViews()
  phoneRef?.refreshHomeScreens()
})

Hooks.on('createActor', (actor, options, userId) => {
  if (actor?.flags?.['vtm-chronicle-core']?.keptOut) return // Core 0.9.0: kept out of the Chronicle
  onActorCreated(actor)
  offerSetup(actor, options, userId)
})

// A moon button in every character sheet's title bar opens the Nightfeed account window (GM).
Hooks.on('renderActorSheetV2', (app, element) => addSheetButton(app, element, actor => openSetup(actor)))
Hooks.on('renderActorSheet', (app, element) => addSheetButton(app, element, actor => openSetup(actor)))

Hooks.on('createJournalEntry', (journal) => {
  if (!journal.getFlag(MODULE_ID, STORE_MARKER)) return
  refreshOpenViews()
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone

  phone.registerApp({
    id: MODULE_ID,
    // 0.16: called Twitter, with the bird, in the Twitter look
    label: xLook() ? `${MODULE_ID}.AppLabelX` : `${MODULE_ID}.AppLabel`,
    icon: xLook() ? 'fa-brands fa-twitter' : 'fa-solid fa-moon',
    order: 25,
    color: xLook() ? '#1d9bf0' : 'linear-gradient(145deg, #ff2d6f 0%, #b02cc8 55%, #5b1fa8 100%)',
    // Listed in the GM Panel too: the GM's own phone is where outlets and
    // personas post from and where the heat meter is driven.
    adminAccess: true,
    badge: unseenCount,
    render: renderFeed,
    // Phone 0.27+: drop or paste a picture on Nightfeed to post it.
    onImage: onFeedImage,
    imageHint: 'Drop to post',
    // Phone 0.32+: sideways layout in styles/feed.css (tab rail on the left, centred posts,
    // tall stories in the middle). Nothing re-renders on a turn.
    wide: true
  })

  primeTracking()
  if (game.user.isGM) ensureStore()
  // Every GM client runs the ticker; crowdTick() itself only acts on the
  // active GM, so a GM handover just works.
  if (game.user.isGM) startTicker()
  // 0.13: every client notices when a scheduled post's time comes, even with no GM online.
  setInterval(dueScan, 15 * 1000)

  game.modules.get(MODULE_ID).api = {
    getHeat,
    setHeat,
    getPosts: () => getAllPosts().filter(p => !p.deleted),
    /** 0.13, GM: the City accounts window (tab: 'accounts' or 'schedule'), and the city feed itself. */
    openCity: (tab = 'accounts') => openCityManager(tab),
    getCityAccounts: () => getRoster(),
    /** 0.17.1: the city account a name or @handle points at, or null. */
    cityAccount: name => cityAccountFor(name),
    fillFeed: (opts = {}) => fillFeed(opts),
    scheduleFeed: (opts = {}) => scheduleFeed(opts),
    getStories: () => getAllStories().filter(s => storyLive(s)),
    getActivity: key => buildActivity(key),
    post: apiPost,
    /**
     * 0.19 GM: replies in order from named characters or accounts, and the tweet's numbers.
     * replies: [{by: 'Sunday Love' | '@sundayfunday', text}] or "who: text" lines.
     */
    addReplies: (postId, replies, opts = {}) => addReplies(postId, replies, opts),
    openReplyWriter: postId => openReplyWriter(postId),
    getProfile: key => buildProfile(key),
    setFollowers,
    boost: boostPost,
    /**
     * GM: write (or rewrite) a Nightfeed account and post history for this Actor.
     * setup: { mode: 'auto'|'yes'|'none', notes: 'how the account looks', history: 'none'|'few'|'some'|'lots' }
     */
    writeSocial: async (actorId, setup = null) => {
      if (setup && game.user.isGM) await game.actors.get(actorId)?.setFlag(MODULE_ID, 'setup', normalizeSetup(setup))
      return queueSocial(actorId, { force: true, setup })
    },
    /** GM: only (re)write this account's post history. */
    writeHistory: (actorId, setup = null) => queueSocial(actorId, { force: true, setup, historyOnly: true }),
    /** GM: open the "Nightfeed account" window for this Actor. */
    openSetup: actorId => openSetup(game.actors.get(actorId)),
    flop: flopPost,
    /** Direct message between two accounts (Actor ids or p_<handle>). */
    sendMessage: (from, to, text, opts = {}) => sendDm({ from, to, text, ...opts }),
    getThreads: () => getThreads(),
    getLives: () => getLives().filter(l => liveOn(l)),
    /** GM: a brand offers this account a paid deal. */
    sendDeal: key => sendDeal(key, { quiet: false }),
    /** GM: a stranger notices something (latenight, location, aging, scene, mirror). */
    expose: (key, type = 'latenight') => exposeAccount(key, type),
    getWatch,
    setWatch,
    /**
     * Posts with a point on the map, for the Maps app: [{postId, key, name, handle, avatar, initials, label, lat, lng, created, time, text}].
     * viewer: the viewing account (players only see what they could see in the app); key: only this account's trail.
     */
    geotags: (opts = {}) => geotags(opts),
    /** GM: a hunter starts quietly watching this character (an Actor id). */
    spawnHunter: key => spawnHunter(key),
    getHunters: () => (game.user.isGM ? activeHunters() : []),
    callOffHunter,
    /** GM: open the AI prompt editor, optionally on one job (voice, city, fans, live, dm, deal, exposure, npc, history, react, hunter, memory). */
    openPrompts: job => openPromptEditor(job),
    /** 0.15: the city crowd, everyone who can comment: [{id, name, handle, persona, bio, area, img, regular, …}]. */
    crowd: () => getCrowd(),
    TIERS
  }
  game.socket?.on(SOCKET, onSocket)

  game.modules.get(CORE_ID)?.api?.registerModule(MODULE_ID, { title: 'Phone: Nightfeed' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('setup', applyTwitterWords)

Hooks.once('ready', () => {
  applyTwitterWords()
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(L('errors.PhoneMissing'))
  }
  // 0.15: each world gets its own city crowd
  if (isActiveGM() && !crowdState().seed) {
    saveCrowd({ seed: 1 + Math.floor(Math.random() * 2 ** 31) }).catch(err => console.warn(`${MODULE_ID} | city crowd`, err))
  }
  // 0.20.1: old tweets that all came out with the very same numbers are spread out once
  // 0.20.2: plans saved before kinds existed get the note's usual likes by kind of post (and lose a
  // usual figure that was really one tweet's), then those accounts' old tweets are renumbered by kind
  if (isActiveGM()) {
    try {
      const plans = {}
      const planChanges = {}
      for (const [key, prof] of Object.entries(getProfiles())) {
        if (!prof?.setupPlan) continue
        const raw = prof.setupPlan
        const plan = normalizePlan(raw)
        const notes = setupOf(game.actors.get(key))?.notes
        if (!plan.kinds.length && !raw.kindsRead && notes) {
          plan.kinds = readKinds(notes)
          planChanges[`profiles.${key}.setupPlan`] = { ...plan, kindsRead: true }
        } else if (['likes', 'retweets', 'replies'].some(k => !!raw[k] !== !!plan[k])) {
          planChanges[`profiles.${key}.setupPlan`] = { ...plan, ...(raw.kindsRead ? { kindsRead: true } : {}) }
        }
        plans[key] = plan
      }
      const byKind = renumberByKind(getAllPostsRaw(), { keyOf: profileKeyOf, planFor: key => plans[key] ?? null })
      for (const [id, n] of Object.entries(byKind)) {
        planChanges[`posts.${id}.crowd.likes`] = n.likes
        planChanges[`posts.${id}.crowd.reposts`] = n.reposts
        planChanges[`posts.${id}.crowd.moreReplies`] = n.moreReplies
        planChanges[`posts.${id}.crowd.byKind`] = true
        planChanges[`posts.${id}.topic`] = n.topic
        for (const rid of n.drop) planChanges[`posts.${id}.replies.-=${rid}`] = null
      }
      if (Object.keys(planChanges).length) writeStore(planChanges, { quiet: true }).then(() => console.log(`${MODULE_ID} | usual numbers by kind of post: ${Object.keys(byKind).length} old tweets renumbered`)).catch(err => console.warn(`${MODULE_ID} | numbers by kind`, err))
      const fix = respreadPosts(getAllPostsRaw(), { keyOf: profileKeyOf, planFor: key => plans[key] ?? getProfiles()[key]?.setupPlan ?? null })
      const changes = {}
      for (const [id, n] of Object.entries(fix)) {
        changes[`posts.${id}.crowd.likes`] = n.likes
        changes[`posts.${id}.crowd.reposts`] = n.reposts
        changes[`posts.${id}.crowd.moreReplies`] = n.moreReplies
      }
      if (Object.keys(changes).length) writeStore(changes, { quiet: true }).then(() => console.log(`${MODULE_ID} | spread out the numbers on ${Object.keys(fix).length} old tweets`)).catch(err => console.warn(`${MODULE_ID} | spreading tweet numbers`, err))
    } catch (err) { console.warn(`${MODULE_ID} | spreading tweet numbers`, err) }
  }
  // 0.13.2: the suite's portrait picker badges faces the city accounts already wear
  try {
    game.modules.get('vtm-chronicle-core')?.api?.portraits?.registerUsed?.(() => findStore() ? getRoster().flatMap(a => [[a.avatar, `@${a.handle}`], ...(a.source ? [[a.source, `@${a.handle}`]] : [])]) : [])
  } catch (err) { console.warn(`${MODULE_ID} | portrait picker`, err) }
})
