/**
 * Nightfeed — creator badges and the weekly stats card.
 *
 * Pure helpers: feed.js passes in the posts and small accessor functions,
 * so these can be tested without Foundry.
 */

export const DAY_MS = 24 * 60 * 60 * 1000

/** Badges an account earns by what it does. Order is display order. */
export const BADGES = {
  viral: { icon: 'fa-solid fa-fire' },
  trendsetter: { icon: 'fa-solid fa-hashtag' },
  partner: { icon: 'fa-solid fa-handshake' },
  conversation: { icon: 'fa-solid fa-comments' },
  live: { icon: 'fa-solid fa-tower-broadcast' },
  storyteller: { icon: 'fa-solid fa-circle-play' },
  creator: { icon: 'fa-solid fa-pen-nib' }
}

export const BADGE_RULES = {
  creator: 10, // posts
  viral: 1000, // likes on one post
  conversation: 20, // comments on one post
  live: 3, // live streams
  storyteller: 10, // stories
  trendsetter: 3 // other accounts picking up a hashtag this account started
}

/**
 * @param {object} a
 * @param {string} a.key - the account
 * @param {object[]} a.posts - every post (not deleted)
 * @param {(entry: object) => string} a.keyOf - account key of a post, story or live
 * @param {(post: object) => number} a.likesOf
 * @param {(post: object) => number} a.repliesOf
 * @param {(text: string) => string[]} a.tagsIn
 * @param {object[]} a.lives
 * @param {object[]} a.stories
 * @param {number} a.dealsDone
 * @returns {string[]} badge ids, in display order
 */
export function earnedBadges ({ key, posts, keyOf, likesOf, repliesOf, tagsIn, lives = [], stories = [], dealsDone = 0 }) {
  const own = posts.filter(p => keyOf(p) === key && !p.repostOf)
  const got = new Set()
  if (own.length >= BADGE_RULES.creator) got.add('creator')
  if (own.some(p => likesOf(p) >= BADGE_RULES.viral)) got.add('viral')
  if (own.some(p => repliesOf(p) >= BADGE_RULES.conversation)) got.add('conversation')
  if (dealsDone > 0) got.add('partner')
  if (lives.filter(l => keyOf(l) === key).length >= BADGE_RULES.live) got.add('live')
  if (stories.filter(s => keyOf(s) === key).length >= BADGE_RULES.storyteller) got.add('storyteller')

  // A hashtag this account used first that others then picked up.
  const firsts = new Map()
  for (const p of [...posts].sort((a, b) => (a.created ?? 0) - (b.created ?? 0))) {
    for (const tag of new Set(tagsIn(p.text ?? ''))) {
      if (!firsts.has(tag)) firsts.set(tag, { by: keyOf(p), others: new Set() })
      else if (keyOf(p) !== firsts.get(tag).by) firsts.get(tag).others.add(keyOf(p))
    }
  }
  for (const f of firsts.values()) if (f.by === key && f.others.size >= BADGE_RULES.trendsetter) got.add('trendsetter')

  return Object.keys(BADGES).filter(id => got.has(id))
}

/**
 * The last seven days for one account, against the seven before.
 * @param {object} a
 * @param {object[]} a.posts - every post (not deleted)
 * @param {(post: object) => number} a.likesOf
 * @param {(post: object) => number} a.viewsOf
 * @param {(post: object) => number} a.repliesOf
 * @param {number[]} a.followTimes - when real accounts followed (ms)
 * @param {number} a.now
 */
export function weekStats ({ key, posts, keyOf, likesOf, viewsOf, repliesOf, followTimes = [], now = Date.now() }) {
  const start = now - 7 * DAY_MS
  const prevStart = start - 7 * DAY_MS
  const own = posts.filter(p => keyOf(p) === key)
  const week = own.filter(p => (p.created ?? 0) >= start)
  const prev = own.filter(p => (p.created ?? 0) >= prevStart && (p.created ?? 0) < start)
  const sum = (list, fn) => list.reduce((n, p) => n + (Number(fn(p)) || 0), 0)
  const gained = list => sum(list, p => p.crowd?.followers ?? 0)

  const likes = sum(week, likesOf)
  const prevLikes = sum(prev, likesOf)
  const followers = gained(week) + followTimes.filter(t => t >= start).length
  const prevFollowers = gained(prev) + followTimes.filter(t => t >= prevStart && t < start).length

  // Likes by the day each post went up, oldest day first.
  const days = Array.from({ length: 7 }, (_, i) => {
    const from = start + i * DAY_MS
    return { from, value: sum(week.filter(p => p.created >= from && p.created < from + DAY_MS), likesOf) }
  })
  const peak = Math.max(1, ...days.map(d => d.value))
  const top = [...week].sort((a, b) => likesOf(b) - likesOf(a))[0] ?? null

  return {
    posts: week.length,
    likes,
    views: sum(week, viewsOf),
    comments: sum(week, repliesOf),
    followers,
    likesChange: change(likes, prevLikes),
    followersChange: change(followers, prevFollowers),
    days: days.map(d => ({ ...d, pct: Math.round(d.value / peak * 100) })),
    top: top ? { id: top.id, text: String(top.text ?? '').slice(0, 90), likes: likesOf(top) } : null,
    empty: !week.length && !followers
  }
}

/** Percent change, or null when there is nothing to compare with. */
export function change (now, before) {
  if (!before) return now ? null : 0
  return Math.round((now - before) / before * 100)
}
