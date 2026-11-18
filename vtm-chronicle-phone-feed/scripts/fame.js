/**
 * Nightfeed — fame and the simulated city audience.
 *
 * Pure helpers with no Foundry document access: fame tiers, number
 * formatting, and the maths for an "engagement wave" (the likes, reposts,
 * new followers and fan comments the city gives a post over a few minutes).
 * feed.js owns storage and runs the waves on the active GM's client.
 */

/** Follower thresholds. Roughly lines up with Fame 0–5 if the table wants to map it. */
export const TIERS = [
  { id: 'unknown', min: 0 },
  { id: 'local', min: 500 },
  { id: 'rising', min: 5000 },
  { id: 'influencer', min: 50000 },
  { id: 'celebrity', min: 500000 }
]

/** Accounts at or above this tier get the verified check unless the GM says otherwise. */
export const AUTO_VERIFIED_TIER = 3

export function tierIndex (followers) {
  let index = 0
  TIERS.forEach((tier, i) => { if (followers >= tier.min) index = i })
  return index
}

export function nextTier (followers) {
  return TIERS[tierIndex(followers) + 1] ?? null
}

/** 0–1 progress from the current tier's threshold to the next one. */
export function tierProgress (followers) {
  const index = tierIndex(followers)
  const next = TIERS[index + 1]
  if (!next) return 1
  const from = TIERS[index].min
  return Math.max(0, Math.min(1, (followers - from) / (next.min - from)))
}

export function compact (n) {
  n = Math.max(0, Math.round(Number(n) || 0))
  if (n < 1000) return String(n)
  if (n < 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`
  if (n < 1000000) return `${Math.round(n / 1000)}K`
  return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`
}

const rand = (min, max) => min + Math.random() * (max - min)
const randInt = (min, max) => Math.floor(rand(min, max + 1))
const pick = list => list[Math.floor(Math.random() * list.length)]

/** Wave length, in ms, for a fresh post and for a GM Boost. */
export const WAVE_MS = { min: 2 * 60 * 1000, max: 5 * 60 * 1000, boost: 3 * 60 * 1000, flop: 30 * 1000 }

/**
 * What the city will give a post over its wave.
 * @param {object} post - the stored post
 * @param {number} followers - the author's current follower count
 * @param {number} growth - the world's audience multiplier (setting)
 */
export function planWave (post, followers, growth = 1) {
  const audience = 25 + followers
  const plainRepost = !!post.repostOf && !post.text
  // Big accounts reach more people but a smaller share of them engage.
  let rate = rand(0.05, 0.15) / (1 + Math.log10(1 + followers / 1000))
  if (post.image) rate *= 1.5
  if (post.kind === 'news') rate *= 1.8
  if (plainRepost) rate *= 0.4
  const likes = Math.round(audience * rate * growth)
  const reposts = Math.round(likes * rand(0.02, 0.08))
  const gain = plainRepost ? rand(3, 12) : rand(15, 50)
  // Sublinear, so growth slows as an account gets big: climbing past
  // Influencer takes the story's help (a GM Boost), not just volume.
  const newFollowers = Math.round((gain + Math.pow(likes, 0.85) * rand(0.3, 0.6)) * growth)
  return { likes, reposts, followers: newFollowers }
}

/** A GM Boost: this post blew up. Stacks, so a second Boost goes properly viral. */
export function boostTarget (current, followers) {
  const floor = 300 + followers * 0.5
  const likes = Math.round(Math.max(current.likes * 4, current.likes + floor) * rand(0.9, 1.3))
  return {
    likes,
    reposts: Math.round(Math.max(current.reposts * 4, likes * rand(0.05, 0.1))),
    followers: Math.round(Math.max(current.followers * 4, current.followers + likes * rand(0.3, 0.5)))
  }
}

/** A GM Flop: the city scrolls past. Stops the wave almost where it is. */
export function flopTarget (current) {
  return {
    likes: Math.round(current.likes * 1.05),
    reposts: current.reposts,
    followers: current.followers
  }
}

/** How many throwaway-account comments a wave of this size brings. */
export function fanCount (likes) {
  if (likes < 15) return Math.random() < 0.3 ? 1 : 0
  if (likes < 150) return randInt(1, 2)
  if (likes < 2000) return randInt(2, 3)
  return randInt(3, 4)
}

// Original, generic lines. Kept short and phone-like.
const FAN_LINES = [
  'obsessed', 'okay but who took this', 'the vibes are unreal', 'where is this??',
  'need this energy', 'you never miss', 'this city at night >>>', 'iconic honestly',
  'how are you always out this late', 'not me saving this', 'teach me', 'stop it 😍',
  'ok main character', 'the lighting!!', 'who are you wearing', 'living for this',
  'saw you downtown last night!!', 'drop the location', 'why is nobody talking about this',
  'this is giving everything', 'never sleeping again', 'mood forever', 'say less',
  'bestie what', 'goosebumps fr', '🔥🔥🔥', '😭😭', '🖤', '🌙✨', '👀'
]
const NEWS_LINES = [
  'stay safe everyone', 'this is so scary', 'praying for everyone there', 'anyone have more info?',
  'my cousin lives right there', 'cops said nothing as usual', 'not again', 'sharing this',
  'something is off about this city lately', 'heard sirens all night', 'source?'
]
const HANDLE_A = ['night', 'moon', 'neon', 'velvet', 'salt', 'coral', 'mango', 'static', 'glass', 'ember', 'echo', 'lux', 'nova', 'palm', 'tide', 'violet', 'riot', 'honey', 'silk', 'ghost']
const HANDLE_B = ['owl', 'kid', 'girl', 'boy', 'wave', 'drift', 'babe', 'heart', 'rider', 'queen', 'cat', 'fox', 'lover', 'club', 'vibes', 'diary', 'baby', 'era']

export function fanHandle () {
  const n = Math.random() < 0.6 ? String(randInt(1, 999)) : ''
  const sep = Math.random() < 0.3 ? '_' : ''
  return `${pick(HANDLE_A)}${sep}${pick(HANDLE_B)}${n}`
}

/** Fan comments for a wave, each with the wave fraction (0–1) at which it lands. */
export function planFans (post, likes) {
  const lines = post.kind === 'news' ? NEWS_LINES : FAN_LINES
  const used = new Set()
  return Array.from({ length: fanCount(likes) }, () => {
    let text = pick(lines)
    for (let i = 0; i < 4 && used.has(text); i++) text = pick(lines)
    used.add(text)
    return { at: Number(rand(0.1, 0.95).toFixed(2)), handle: fanHandle(), text, posted: false }
  }).sort((a, b) => a.at - b.at)
}

/** Ease-out so most of the reaction arrives early, like a real feed. */
export const ease = f => 1 - Math.pow(1 - Math.max(0, Math.min(1, f)), 2)

/** Top hashtags across a set of posts. */
export function trendingTags (posts, limit = 5) {
  const counts = new Map()
  for (const post of posts) {
    const tags = new Set((String(post.text ?? '').match(/(?:^|\s)#([\w-]{2,30})/g) ?? []).map(t => t.trim().toLowerCase()))
    const weight = 1 + Math.log10(1 + (post.crowd?.likes ?? 0))
    for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + weight)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([tag]) => tag)
}
