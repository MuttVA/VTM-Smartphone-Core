/**
 * Nightfeed 0.10: the city's characters on the feed (pure, no Foundry).
 *
 * - Reactions: SPCs who follow a player character (or whom the character
 *   follows) like their posts and now and then leave an in-character comment.
 * - Replies: an SPC answers when a player replies to one of their posts,
 *   old history posts included.
 * - Geotags: a post's location turned into a point on the Maps app, so an
 *   account's posting pattern can be followed.
 * - Hunters: a quiet account that follows a high-exposure character, likes
 *   their old posts, turns up where they post and finally makes contact.
 * - Reels: short "video" posts, drawn like the blurred history photos.
 */

import { seeded } from './history.js'

// ------------------------------------------------------------------ reactions

/** How long into a post's wave an SPC reacts, as a share of the wave (they're not the first). */
const REACT_FROM = 0.15
const REACT_TO = 0.85

/**
 * Which SPC accounts react to a new post, and how.
 * @param {string[]} candidates - SPC profile keys connected to the author
 * @param {object} opts
 * @param {number} [opts.max] - most reactors per post
 * @param {number} [opts.likeChance]
 * @param {number} [opts.commentChance]
 * @param {number} [opts.maxComments]
 * @returns {{key: string, at: number, like: boolean, comment: boolean, posted: false}[]}
 */
export function planReactions (candidates, { max = 4, likeChance = 0.55, commentChance = 0.25, maxComments = 2, rnd = Math.random } = {}) {
  const pool = [...new Set(candidates ?? [])].map(key => ({ key, k: rnd() })).sort((a, b) => a.k - b.k).slice(0, max)
  let comments = 0
  const out = []
  for (const { key } of pool) {
    const comment = comments < maxComments && rnd() < commentChance
    const like = comment || rnd() < likeChance
    if (!like) continue
    if (comment) comments++
    out.push({ key, at: Math.round((REACT_FROM + rnd() * (REACT_TO - REACT_FROM)) * 100) / 100, like, comment, posted: false })
  }
  return out.sort((a, b) => a.at - b.at)
}

/** Built-in comments an SPC leaves when the AI isn't set up: short, and fitting almost anyone. */
const REACT_LINES = [
  'look at you 👀', 'careful.', 'call me when you see this', 'saw this. we should talk', 'not bad', 'hm.',
  'where was this?', 'you look tired', 'bold of you to post that', 'well well', 'save me a spot next time',
  'interesting company you keep', 'this is a mood', 'delete this', 'you were busy last night', 'nice.'
]

export function reactLine (seed = '') {
  const rnd = seeded(`react|${seed}`)
  return REACT_LINES[Math.floor(rnd() * REACT_LINES.length)]
}

/** Minutes before an SPC answers a reply: a few, so it feels like they saw it, not like a bot. */
export function replyDelayMs (rnd = Math.random) {
  return Math.round((1 + rnd() * 3) * 60000)
}

/** True when a reply's text reaches out to this handle (an @mention). */
export const mentions = (text, handle) => !!handle && new RegExp(`(^|[^\\w])@${String(handle).replace(/[^\w]/g, '')}\\b`, 'i').test(String(text ?? ''))

/** The thread so far, for the AI: oldest first, "Name: text", at most `n` lines. */
export function threadLines (replies, nameOf, n = 8) {
  return (replies ?? []).filter(r => r && !r.deleted).sort((a, b) => a.created - b.created).slice(-n)
    .map(r => `${nameOf(r)}: ${String(r.text ?? '').slice(0, 200)}`).join('\n')
}

// ------------------------------------------------------------------ geotags

/** A place label as a store key: "Fremont St." and "fremont st" are the same place. */
export const placeSlug = label => String(label ?? '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 60)

/** The best match for a label among Maps pins ({label, lat, lng}), or null. */
export function matchPin (label, pins) {
  const want = placeSlug(label)
  if (!want) return null
  let best = null
  for (const pin of pins ?? []) {
    const slug = placeSlug(pin?.label)
    if (!slug || !Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) continue
    if (slug === want) return { lat: pin.lat, lng: pin.lng, label: pin.label, source: 'pin' }
    if (!best && slug.length > 3 && (want.includes(slug) || slug.includes(want))) best = { lat: pin.lat, lng: pin.lng, label: pin.label, source: 'pin' }
  }
  return best
}

/** Distance in metres between two points. */
export function metres (a, b) {
  const R = 6371000
  const toRad = d => d * Math.PI / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

/**
 * A geocoder hit is only trusted near the chronicle's city, so "the bar"
 * doesn't land in another country. `center` is the map's default view.
 */
export const nearCity = (point, center, km = 80) => !!point && !!center && metres(point, center) <= km * 1000

/**
 * The places an account posts from, most visited first, for the "usual
 * spots" a hunter turns up at. Each: {label, count, last}.
 */
export function usualPlaces (posts) {
  const by = new Map()
  for (const p of posts ?? []) {
    const label = String(p?.location ?? '').trim()
    if (!label) continue
    const slug = placeSlug(label)
    const e = by.get(slug) ?? { label, count: 0, last: 0 }
    e.count++
    e.last = Math.max(e.last, p.created ?? 0)
    by.set(slug, e)
  }
  return [...by.values()].sort((a, b) => (b.count - a.count) || (b.last - a.last))
}

// ------------------------------------------------------------------ hunters

/** The stages a hunter goes through, in order. */
export const HUNTER_STAGES = ['follow', 'likes', 'coincidence', 'contact', 'ready']
/** Time between two stages, so a hunter takes a session or two to close in. */
export const HUNTER_STEP_MS = { min: 20 * 60000, max: 40 * 60000 }

export const hunterDelay = (rnd = Math.random) => Math.round(HUNTER_STEP_MS.min + rnd() * (HUNTER_STEP_MS.max - HUNTER_STEP_MS.min))

/** Bland handles that look like someone's hobby account. */
const HUNTER_HANDLES = [
  ['Dale R.', 'desertdad_photo'], ['Night Walks LV', 'lv_nightwalks'], ['M. Ortega', 'mortega_runs'],
  ['Jen K.', 'jenk_eats702'], ['Tom Hollis', 'hollis_birds'], ['Grace Lin', 'gracelin.film'],
  ['Pastor Will', 'pastorwill_lv'], ['Sam Okoro', 'sam_onthestrip'], ['Rita V.', 'ritav_photos'],
  ['urbex.vegas', 'urbexvegas'], ['Karen M.', 'karenm_realty'], ['Owen P.', 'owenp_nightshift']
]

/** A hunter's cover: display name, handle and a harmless bio. */
export function hunterPersona (seed = '') {
  const rnd = seeded(`hunter|${seed}`)
  const [name, handle] = HUNTER_HANDLES[Math.floor(rnd() * HUNTER_HANDLES.length)]
  const bios = ['just a guy with a camera', 'nights. coffee. jesus.', 'documenting the city after dark', 'local. curious. harmless.', 'night shift nurse · amateur photographer', 'i like old buildings']
  return { name, handle: `${handle}${Math.floor(rnd() * 90 + 10)}`.slice(0, 20), bio: bios[Math.floor(rnd() * bios.length)] }
}

/** Built-in hunter posts: the "coincidence" (turning up where the target posts) and the contact. */
export function hunterText (stage, { place = '', handle = '', seed = '' } = {}) {
  const rnd = seeded(`hunter-text|${stage}|${seed}`)
  const at = place || 'downtown'
  const lines = stage === 'coincidence'
    ? [
        `funny how the same faces keep turning up around ${at} after 2am`,
        `${at} again tonight. you notice patterns when you work nights`,
        `third time this month i've seen the same car outside ${at}. probably nothing`,
        `took some long exposures by ${at}. some people don't show up right on camera. weird`
      ]
    : [
        `@${handle} we keep ending up in the same places. small city huh`,
        `@${handle} hey, i think i saw you at ${at} the other night? you looked exactly like your old photos`,
        `@${handle} love your posts. you never seem to sleep. what's your secret`,
        `@${handle} you dropped something at ${at}. dm me and i'll get it back to you`
      ]
  return lines[Math.floor(rnd() * lines.length)]
}

// ------------------------------------------------------------------ reels

/** A reel's length in seconds: from what it shows (a long drive, a quick clip), else 7–45s. */
export function reelSeconds (desc = '', seed = '') {
  const rnd = seeded(`reel|${desc}|${seed}`)
  const text = String(desc).toLowerCase()
  if (/timelapse|drive|set|show|concert|tour/.test(text)) return Math.round(25 + rnd() * 35)
  if (/quick|glimpse|clip|second/.test(text)) return Math.round(4 + rnd() * 6)
  return Math.round(7 + rnd() * 38)
}

/** "0:07", "1:12". */
export function clock (secs) {
  const s = Math.max(0, Math.round(Number(secs) || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** A reel's wave goes further than a post's: more likes, many more views. */
export const REEL_REACH = 1.8
export const REEL_VIEWS = 4
/** And it gets more eyes, so an exposure is likelier after one. */
export const REEL_EXPOSURE = 2
