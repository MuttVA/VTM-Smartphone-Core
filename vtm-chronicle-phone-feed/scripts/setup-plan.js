/**
 * Twitter (Nightfeed) 0.18: the Storyteller's setup note, turned into exact settings (pure, no Foundry).
 *
 * The free-text note on how a character's account is set up ("about 20K
 * followers, pins 'never sleeping in this city', a stalker called
 * @desertrose92 replies to everything, 30 to 50 people reply to each tweet")
 * used to go to the AI as a hint, and the numbers, people and tweets in it
 * were often lost. Now the note becomes a plan, and the plan is applied
 * directly: follower and following counts, private and verified, the exact
 * tweets, the named people in the replies (on old tweets and new ones), and
 * how many people like, retweet and reply.
 *
 * The plan comes from the AI (the "setupplan" job) when the Forge is set up,
 * with readNotes() below filling whatever it left out, so a plain number in
 * the note is never lost even if the AI skips it.
 */

export const ROLES = ['fan', 'stalker', 'troll', 'hater', 'friend', 'rival', 'ex', 'follower', 'bot', 'other']
export const MAX_PEOPLE = 16
export const MAX_TWEETS = 40
export const MAX_HISTORY = 60
/** Replies stored as real replies on one tweet; any more show only in the count. */
export const MAX_STORED_REPLIES = 40
/** Replies that land one by one on a new tweet; any more are added to the count when its wave ends. */
export const MAX_LIVE_REPLIES = 20

const str = (v, n = 300) => String(v ?? '').trim().slice(0, n)
const handleOf = v => String(v ?? '').toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_.]+/g, '').slice(0, 24)
const num = v => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : toNumber(String(v))
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null
}
const bool = v => v === true || v === false ? v : null
const clamp01 = v => Math.max(0, Math.min(1, Number(v)))

/** "20K", "1.2m", "3,400" -> a number. */
export function toNumber (text) {
  const m = String(text ?? '').trim().toLowerCase().match(/^~?\s*(\d+(?:[.,]\d+)*)\s*(k|m|thousand|million)?/)
  if (!m) return NaN
  let digits = m[1]
  // "3,400" is three thousand; "1,5" (a decimal comma) is one and a half
  digits = /^\d{1,3}(,\d{3})+$/.test(digits) ? digits.replace(/,/g, '') : digits.replace(',', '.')
  const mult = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6 }[m[2]] ?? 1
  return parseFloat(digits) * mult
}

/** {min, max} from a number, a range object or "30-50"; null when nothing usable. */
export function normalizeRange (raw) {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw === 'number' || typeof raw === 'string') {
    const parts = String(raw).split(/\s*(?:-|–|to)\s*/)
    const a = num(parts[0])
    const b = num(parts[1] ?? parts[0])
    if (a === null) return null
    return { min: Math.min(a, b ?? a), max: Math.max(a, b ?? a) }
  }
  if (typeof raw !== 'object') return null
  const a = num(raw.min ?? raw.from ?? raw.low)
  const b = num(raw.max ?? raw.to ?? raw.high)
  if (a === null && b === null) return null
  return { min: Math.min(a ?? b, b ?? a), max: Math.max(a ?? b, b ?? a) }
}

/** A number inside a range (or the exact number when min = max). */
export function inRange (range, rnd = Math.random) {
  if (!range) return null
  return Math.round(range.min + (range.max - range.min) * rnd())
}

/**
 * 0.20.1: a tweet's share of the account's usual numbers. One figure ("39K likes") is what a typical
 * tweet gets, not every tweet: Poorly saw every one of Icarus's old tweets on exactly 1,207 replies,
 * 6.2K retweets and 39K likes. Most land below the usual figure, a few well above. A range the note
 * gives ("30-50 replies") is kept as given.
 */
export function usualCount (range, rnd = Math.random) {
  if (!range) return null
  if (range.min !== range.max) return inRange(range, rnd)
  return Math.max(0, Math.round(range.min * swing(rnd)))
}

/** A skewed multiplier around 1 (about 0.2-3x): sum of three draws, so the middle is most likely. */
export function swing (rnd = Math.random) {
  const z = (rnd() + rnd() + rnd() - 1.5) / 0.5 // roughly -3..3, centred
  return Math.min(3, Math.max(0.2, Math.exp(z * 0.55)))
}

/** A person from the plan, cleaned. */
function normalizePerson (raw, i) {
  if (!raw || typeof raw !== 'object') return null
  const name = str(raw.name, 40)
  const handle = handleOf(raw.handle) || handleOf(name.replace(/\s+/g, ''))
  if (!handle) return null
  const role = ROLES.includes(String(raw.role ?? '').toLowerCase()) ? String(raw.role).toLowerCase() : 'other'
  const share = raw.share === null || raw.share === undefined || raw.share === '' ? 0.5 : clamp01(raw.share)
  return {
    id: `c${i}_${handle}`,
    name: name || handle,
    handle,
    role,
    how: str(raw.how, 240),
    share,
    lines: (Array.isArray(raw.lines) ? raw.lines : []).map(l => str(l, 200)).filter(Boolean).slice(0, 8)
  }
}

function normalizeTweet (raw, i) {
  if (!raw || typeof raw !== 'object') return null
  const text = str(raw.text, 500)
  const about = str(raw.about, 300)
  if (!text && !about) return null
  return {
    ref: `T${i + 1}`,
    text,
    about,
    photo: str(raw.photo, 120),
    video: str(raw.video, 120),
    location: str(raw.location, 60),
    daysAgo: num(raw.daysAgo),
    pinned: raw.pinned === true,
    likes: num(raw.likes),
    retweets: num(raw.retweets ?? raw.reposts),
    replies: num(raw.replies),
    views: num(raw.views),
    comments: (Array.isArray(raw.comments) ? raw.comments : [])
      .map(c => typeof c === 'string' ? { handle: '', text: str(c, 200) } : { handle: handleOf(c?.handle ?? c?.who), text: str(c?.text, 200) })
      .filter(c => c.handle || c.text)
      .slice(0, 20)
  }
}

/** 0.20.2: one kind of post and its usual numbers ("Jokes 15-90 likes"). */
export const MAX_KINDS = 12
function normalizeKind (raw) {
  if (!raw || typeof raw !== 'object') return null
  const label = str(raw.label ?? raw.kind ?? raw.about, 40)
  const likes = normalizeRange(raw.likes)
  if (!label || !likes) return null
  return { label, likes, retweets: normalizeRange(raw.retweets ?? raw.reposts), replies: normalizeRange(raw.replies) }
}

/** A plan from the AI or readNotes(), with every field present and valid. */
export function normalizePlan (raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const people = []
  for (const p of Array.isArray(r.people) ? r.people : []) {
    const person = normalizePerson(p, people.length)
    if (person && !people.some(x => x.handle === person.handle)) people.push(person)
    if (people.length >= MAX_PEOPLE) break
  }
  const tweets = (Array.isArray(r.tweets) ? r.tweets : []).map(normalizeTweet).filter(Boolean).slice(0, MAX_TWEETS)
  tweets.forEach((t, i) => { t.ref = `T${i + 1}` })
  // Only one pinned tweet
  let pinned = false
  for (const t of tweets) { if (t.pinned && pinned) t.pinned = false; pinned ||= t.pinned }
  const hc = num(r.historyCount)
  const kinds = []
  for (const k of Array.isArray(r.kinds) ? r.kinds : []) {
    const kind = normalizeKind(k)
    if (kind && !kinds.some(x => squash(x.label) === squash(kind.label))) kinds.push(kind)
    if (kinds.length >= MAX_KINDS) break
  }
  // 0.20.2: one named tweet's own numbers are never the account's usual numbers. Icarus's note gave
  // 38,742 likes for his one pinned 2023 tweet, and every tweet he had came out near 39K.
  const usual = (field, ownKey) => {
    const range = normalizeRange(r[field] ?? (field === 'retweets' ? r.reposts : undefined))
    if (range && range.min === range.max && tweets.some(t => t[ownKey] !== null && t[ownKey] === range.min)) return null
    return range
  }
  return {
    handle: handleOf(r.handle).replace(/[^a-z0-9]/g, '').slice(0, 20),
    bio: str(r.bio, 160),
    followers: num(r.followers),
    following: num(r.following),
    private: bool(r.private),
    verified: bool(r.verified),
    historyCount: hc === null ? null : Math.min(MAX_HISTORY, hc),
    replies: usual('replies', 'replies'),
    likes: usual('likes', 'likes'),
    retweets: usual('retweets', 'retweets'),
    kinds,
    people,
    tweets,
    rest: str(r.rest, 1500)
  }
}

/** True when the plan holds anything to apply. */
export const planHasDetail = plan => {
  const p = normalizePlan(plan)
  return !!(p.handle || p.bio || p.followers !== null || p.following !== null || p.private !== null || p.verified !== null ||
    p.historyCount !== null || p.replies || p.likes || p.retweets || p.kinds.length || p.people.length || p.tweets.length)
}

// ------------------------------------------------------------------ reading the note without the AI

const COUNT = '(?<![\\w@.])(~?\\s*\\d[\\d,.]*\\s*(?:(?:k|m|thousand|million)\\b)?)'
const SPAN = `${COUNT}(?:\\s*(?:-|–|to)\\s*${COUNT})?`

/** A range for "30-50 replies", "around 200 likes", "about 1.2K retweets"; null when the note doesn't say. */
function rangeFor (text, words) {
  const re = new RegExp(`(?:about|around|roughly|usually|typically|~)?\\s*${SPAN}\\s*(?:people\\s*)?(?:${words})`, 'gi')
  // 0.20.2: one exact figure right after a quoted or pinned tweet is that tweet's, not the usual number.
  // A range ("30-50") or a hedged figure ("usually 200") is always the usual number.
  const m = [...text.matchAll(re)].find(x => x[2] || /about|around|roughly|usually|typically|~/i.test(x[0]) || !ONE_TWEET.test(sentenceAt(text, x.index + x[0].search(/\d/))))
  if (!m) return null
  const a = toNumber(m[1])
  const b = m[2] ? toNumber(m[2]) : a
  if (!Number.isFinite(a)) return null
  // "around 200" is a little either side; an exact range stays as given
  if (!m[2] && /(about|around|roughly|~)\s*$/i.test(text.slice(0, m.index + m[0].indexOf(m[1])))) return { min: Math.round(a * 0.8), max: Math.round(a * 1.2) }
  return { min: Math.round(Math.min(a, b)), max: Math.round(Math.max(a, b)) }
}

const ONE_TWEET = /["“”]|\bpinned\b|\bpins\b|\b(this|that|one) (quote )?(tweet|post|clip|video)\b|\bwent viral\b|\bbreakout\b/i
/** The sentence around a position in the note, with the one before it (a tweet's numbers often follow it). */
function sentenceAt (text, at) {
  const stop = s => Math.max(s.lastIndexOf('. '), s.lastIndexOf('\n'), s.lastIndexOf('! '), s.lastIndexOf('? '))
  const before = text.slice(0, at)
  const own = stop(before)
  const start = own < 0 ? 0 : stop(before.slice(0, own)) + 1
  const rest = text.slice(at)
  const end = rest.search(/[.!?](\s|$)|\n/)
  return text.slice(start, end < 0 ? text.length : at + end)
}

/**
 * 0.20.2: usual likes by kind of post, as a note lists them: "Usual likes. Jokes 15–90, flyers 30–120,
 * bike alone 100–350, fire 2000–8000." Also "jokes get 15-90 likes; fire posts 2K-8K".
 */
export function readKinds (text) {
  const kinds = []
  const src = String(text ?? '')
  for (const block of src.matchAll(/(?:usual(?:ly)?|typical(?:ly)?|average)[^.\n]{0,40}?likes?\b[.:\s-]*([^\n]{0,600})/gi)) {
    for (const m of block[1].matchAll(new RegExp(`(?:^|[,;]\\s*|\\band\\s+)([a-z][a-z' /&-]{1,30}?)\\s*(?:posts?\\s*)?(?:get\\s*|:\\s*)?${SPAN}(?:\\s*likes?)?(?=\\s*(?:[,;.]|and\\b|$))`, 'gi'))) {
      const a = toNumber(m[2])
      const b = m[3] ? toNumber(m[3]) : a
      if (!Number.isFinite(a)) continue
      const kind = normalizeKind({ label: m[1].trim(), likes: { min: Math.min(a, b), max: Math.max(a, b) } })
      if (kind && !kinds.some(k => squash(k.label) === squash(kind.label))) kinds.push(kind)
    }
    if (kinds.length) break
  }
  // "jokes usually get 15-90 likes", "fire posts get 2K-8K likes"
  if (!kinds.length) {
    for (const m of src.matchAll(new RegExp(`\\b([a-z][a-z' /&-]{1,30}?)\\s+(?:posts?\\s+)?(?:usually\\s+|typically\\s+|tend to\\s+)?get\\s+(?:about\\s+|around\\s+)?${SPAN}\\s*likes?\\b`, 'gi'))) {
      const a = toNumber(m[2])
      const b = m[3] ? toNumber(m[3]) : a
      if (!Number.isFinite(a) || !m[3]) continue
      const label = m[1].trim().split(/\s+/).filter(w => !/^(and|his|her|their|the|while|but|usually)$/i.test(w)).slice(-2).join(' ')
      const kind = normalizeKind({ label, likes: { min: Math.min(a, b), max: Math.max(a, b) } })
      if (kind && !kinds.some(k => squash(k.label) === squash(kind.label))) kinds.push(kind)
    }
  }
  return kinds.slice(0, MAX_KINDS)
}

const ROLE_WORDS = [
  ['stalker', /stalk/i], ['troll', /troll/i], ['hater', /hate|hater|hostile|harass/i], ['fan', /\bfan|stan|obsess|simp|adore/i],
  ['ex', /\bex\b|ex-/i], ['rival', /rival|enemy|feud|beef/i], ['friend', /friend|bestie|bff/i], ['bot', /\bbot\b|spam/i], ['follower', /follow/i]
]
const SHARE_WORDS = [[/every( single)? (tweet|post)|everything|always|all (of )?(their|his|her) (tweets|posts)/i, 1], [/most (tweets|posts)|often|constantly|usually/i, 0.6], [/sometimes|now and then|occasionally/i, 0.3], [/once|one time/i, 0]]

/**
 * What a note says that can be read without the AI: counts, private, verified,
 * @handles with what they do, and quoted tweets.
 */
export function readNotes (notes) {
  const text = String(notes ?? '')
  const plan = { people: [], tweets: [] }
  const followers = text.match(new RegExp(`${COUNT}\\s*(?:followers|follows\\b|fans\\b)`, 'i'))
  if (followers) plan.followers = toNumber(followers[1])
  const following = text.match(new RegExp(`(?:follows|following)\\s*(?:about|around|only|just|~)?\\s*${COUNT}(?!\\s*(?:followers|fans))`, 'i')) ||
    text.match(new RegExp(`${COUNT}\\s*following`, 'i'))
  if (following) plan.following = toNumber(following[1])
  if (/\b(not|isn'?t|never)\s+(be\s+)?(private|locked|protected)\b|\bpublic\b/i.test(text)) plan.private = false
  else if (/\b(private|locked|protected|finsta)\b/i.test(text)) plan.private = true
  if (/\b(not|un|isn'?t|never)[\s-]?verified\b|\bno (blue )?check/i.test(text)) plan.verified = false
  else if (/\bverified\b|blue check/i.test(text)) plan.verified = true
  plan.replies = rangeFor(text, 'replies|comments|people repl\\w*|repl(?:y|ies) (?:to|on) each')
  plan.likes = rangeFor(text, 'likes|hearts')
  plan.retweets = rangeFor(text, 'retweets|reposts|rts\\b')
  plan.kinds = readKinds(text)
  // A "usual likes" list by kind is not one account-wide figure
  if (plan.kinds.length && plan.likes && plan.kinds.some(k => k.likes.min === plan.likes.min && k.likes.max === plan.likes.max)) plan.likes = null
  const hist = text.match(/(\d{1,3})\s*(?:past|old|older|previous|earlier)?\s*(?:tweets|posts)\b/i)
  if (hist) plan.historyCount = Number(hist[1])

  // @handles, each with the sentence around it
  const sentences = text.split(/(?<=[.!?;\n])\s+/)
  for (const s of sentences) {
    for (const m of s.matchAll(/@([a-z0-9_.]{2,24})/gi)) {
      const handle = m[1].toLowerCase()
      if (plan.people.some(p => p.handle === handle)) continue
      const role = ROLE_WORDS.find(([, re]) => re.test(s))?.[0] ?? 'other'
      const share = SHARE_WORDS.find(([re]) => re.test(s))?.[1]
      const quoted = [...s.matchAll(/["“]([^"”]{2,200})["”]/g)].map(q => q[1])
      plan.people.push({ handle, name: handle, role, how: s.trim().slice(0, 240), share: share ?? 0.5, lines: quoted })
    }
  }

  // Quoted text next to "tweet"/"post"/"pinned" is a tweet the note wants, word for word
  for (const m of text.matchAll(/(tweet(?:ed|s)?|post(?:ed|s)?|pinned|pins)[^"“]{0,40}["“]([^"”]{4,280})["”]/gi)) {
    if (plan.people.some(p => p.lines.includes(m[2]))) continue
    plan.tweets.push({ text: m[2], pinned: /pin/i.test(`${text.slice(Math.max(0, m.index - 20), m.index)}${m[0]}`) })
  }
  return normalizePlan(plan)
}

/** The AI's plan with readNotes() filling what it left out. */
export function mergePlans (ai, read) {
  const a = normalizePlan(ai)
  const b = normalizePlan(read)
  const out = { ...a }
  for (const k of ['handle', 'bio', 'rest']) if (!out[k]) out[k] = b[k]
  for (const k of ['followers', 'following', 'private', 'verified', 'historyCount', 'replies', 'likes', 'retweets']) if (out[k] === null) out[k] = b[k]
  if (!out.kinds.length) out.kinds = b.kinds
  const people = [...a.people]
  for (const p of b.people) if (!people.some(x => x.handle === p.handle)) people.push(p)
  out.people = people.slice(0, MAX_PEOPLE)
  // Quoted tweets the AI missed
  const seen = t => a.tweets.some(x => squash(x.text) === squash(t.text) || (x.about && squash(x.about).includes(squash(t.text))))
  out.tweets = [...a.tweets, ...b.tweets.filter(t => t.text && !seen(t))].slice(0, MAX_TWEETS)
  return normalizePlan(out)
}

/** Text for matching: lower case, letters and digits only. */
export const squash = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '')

// ------------------------------------------------------------------ prompt lines

/** How many past tweets to write: the note's own number, else the chosen size, and never fewer than the tweets it names. */
export function historyCountFor (plan, sizeCount) {
  const p = normalizePlan(plan)
  const base = p.historyCount ?? sizeCount
  return Math.min(MAX_HISTORY, Math.max(base, p.tweets.length))
}

/** The people line for a prompt: who they are and what they do. */
export function peopleLines (plan) {
  return normalizePlan(plan).people.map(p => `- @${p.handle} (${p.name}), ${p.role}${p.how ? `: ${p.how}` : ''}`).join('\n')
}

/** The plan's details as instructions for the history prompt (on top of the note itself). */
export function historyLines (plan) {
  const p = normalizePlan(plan)
  const out = []
  if (p.tweets.length) {
    out.push('These tweets MUST be in the list, each with its "ref". Where "text" is given, copy it word for word; where only "about" is given, write that tweet:')
    for (const t of p.tweets) {
      const bits = [t.text ? `text: "${t.text}"` : `about: ${t.about}`]
      if (t.photo) bits.push(`photo: ${t.photo}`)
      if (t.video) bits.push(`video: ${t.video}`)
      if (t.location) bits.push(`location: ${t.location}`)
      if (t.daysAgo !== null) bits.push(`${t.daysAgo} days ago`)
      if (t.pinned) bits.push('pinned')
      const asked = t.comments.filter(c => c.handle || c.text)
      if (asked.length) bits.push(`replies wanted: ${asked.map(c => `${c.handle ? `@${c.handle}` : 'someone'}${c.text ? ` says "${c.text}"` : ''}`).join('; ')}`)
      out.push(`- ${t.ref}: ${bits.join(' · ')}`)
    }
  }
  if (p.kinds.length) {
    out.push(`Their usual likes depend on the kind of post: ${p.kinds.map(k => `${k.label} ${k.likes.min}-${k.likes.max}`).join(', ')}. Write a believable mix, mostly the everyday kinds and only a few of the rare big ones, and give each tweet a "kind" naming one of: ${p.kinds.map(k => k.label).join(', ')}.`)
  }
  if (p.people.length) {
    out.push('People who show up in their replies (use exactly these handles in "comments", in each person\'s own voice and manner):')
    out.push(peopleLines(p))
  }
  return out.join('\n')
}

// ------------------------------------------------------------------ applying it to the old tweets

/**
 * Puts the tweets the note asked for into the AI's list: each by its ref, or
 * by matching text, or added when missing. Quoted tweets keep the note's words.
 * @returns {object[]} raw posts for planHistory, newest first, with `ref` and `pinned`
 */
export function placeTweets (raw, plan, count = Infinity) {
  const p = normalizePlan(plan)
  const list = (Array.isArray(raw) ? raw : []).filter(x => x && typeof x === 'object').map(x => ({ ...x }))
  const used = new Set()
  for (const t of p.tweets) {
    let i = list.findIndex((x, k) => !used.has(k) && String(x.ref ?? '').toUpperCase() === t.ref)
    if (i < 0 && t.text) i = list.findIndex((x, k) => !used.has(k) && squash(x.text) && (squash(x.text) === squash(t.text) || squash(x.text).includes(squash(t.text))))
    const base = i >= 0 ? list[i] : { text: t.text || t.about, comments: [] }
    const merged = {
      ...base,
      ref: t.ref,
      text: t.text || base.text || t.about,
      photo: t.video ? '' : (t.photo || base.photo || ''),
      video: t.video || (t.photo ? '' : base.video || ''),
      location: t.location || base.location || '',
      daysAgo: t.daysAgo ?? base.daysAgo,
      pinned: t.pinned
    }
    if (i >= 0) { list[i] = merged; used.add(i) } else {
      // Missing: put it where its age says, else near the top
      const at = t.daysAgo === null ? Math.min(list.length, used.size) : list.findIndex(x => (Number(x.daysAgo) || 0) > t.daysAgo)
      const pos = at < 0 ? list.length : at
      list.splice(pos, 0, merged)
      // indexes after pos moved by one
      const shifted = [...used].map(k => k >= pos ? k + 1 : k)
      used.clear(); shifted.forEach(k => used.add(k)); used.add(pos)
    }
  }
  // Still the number asked for: an added tweet takes the place of the oldest ordinary one
  for (let k = list.length - 1; list.length > count && k >= 0; k--) if (!list[k].ref || !p.tweets.some(t => t.ref === String(list[k].ref).toUpperCase())) list.splice(k, 1)
  return list
}

/**
 * Which tweets each named person replies to, so each shows up as often as the
 * note says ("every tweet" = all of them, "once" = one). Tweets the AI already
 * gave them count first.
 * @param {object[]} posts - planned posts, each with `comments` [{handle, text}]
 * @returns {Map<string, Set<number>>} handle -> post indexes
 */
export function castSpread (posts, plan, rnd = Math.random) {
  const p = normalizePlan(plan)
  const out = new Map()
  const n = posts.length
  for (const person of p.people) {
    const want = n ? Math.max(1, Math.round(person.share * n)) : 0
    const already = posts.map((x, i) => (x.comments ?? []).some(c => c.handle === person.handle) ? i : -1).filter(i => i >= 0)
    const picked = new Set(already)
    // Tweets the note itself gave them
    posts.forEach((x, i) => { if (x.ref && p.tweets.find(t => t.ref === x.ref)?.comments.some(c => c.handle === person.handle)) picked.add(i) })
    const rest = posts.map((_, i) => i).filter(i => !picked.has(i)).map(i => ({ i, k: rnd() })).sort((a, b) => a.k - b.k)
    while (picked.size < want && rest.length) picked.add(rest.shift().i)
    out.set(person.handle, picked)
  }
  return out
}

/**
 * The full reply list for one old tweet: the note's own replies first, the
 * named people next, then the AI's other replies, then `filler` strangers up to
 * the count the note asks for.
 * @param {object} post - planned post: comments [{handle, text}], ref
 * @param {object} plan
 * @param {Set<string>} castHere - handles of the people who reply to this tweet
 * @param {number|null} target - how many people reply in all (null: just the written ones)
 * @param {(i: number) => string} lineOf - a sample line for a person (handle) when none was written
 * @returns {{replies: {handle: string, text: string, cast: boolean}[], more: number}} replies to store and the extra count
 */
export function repliesFor (post, plan, castHere, target, lineOf) {
  const p = normalizePlan(plan)
  const tweet = post.ref ? p.tweets.find(t => t.ref === post.ref) : null
  const written = (post.comments ?? []).map(c => typeof c === 'string' ? { handle: '', text: c } : { handle: handleOf(c?.handle), text: str(c?.text, 200) }).filter(c => c.text)
  const isCast = h => p.people.some(x => x.handle === h)
  const out = []
  const used = new Set()
  const take = (handle, text) => {
    const key = `${handle}|${squash(text)}`
    if (!text || used.has(key)) return
    used.add(key)
    out.push({ handle, text, cast: isCast(handle) })
  }
  for (const c of tweet?.comments ?? []) {
    const own = written.find(w => w.handle === c.handle && c.handle)
    take(c.handle, c.text || own?.text || (c.handle ? lineOf(c.handle) : ''))
  }
  for (const h of castHere) {
    if (out.some(r => r.handle === h)) continue
    const own = written.find(w => w.handle === h)
    take(h, own?.text || lineOf(h))
  }
  for (const w of written) {
    if (w.handle && isCast(w.handle) && !castHere.has(w.handle)) continue // someone the note keeps to fewer tweets
    if (w.handle && out.some(r => r.handle === w.handle)) continue
    // The AI's own strangers have made-up handles: the city crowd answers those instead
    take(isCast(w.handle) ? w.handle : '', w.text)
  }
  const total = target === null || target === undefined ? out.length : Math.max(target, out.length)
  const stored = Math.min(MAX_STORED_REPLIES, total)
  const strangers = Math.max(0, stored - out.length)
  for (let i = 0; i < strangers; i++) out.push({ handle: '', text: '', cast: false })
  return { replies: out, more: Math.max(0, total - stored) }
}

/**
 * 0.20.1: the usual likes/retweets/replies for one tweet, moving together (a tweet that does well gets
 * more of all three), each with a little noise of its own. null where the note gives no figure.
 */
export function spreadNumbers ({ likes, retweets, replies }, rnd = Math.random) {
  const f = swing(rnd)
  const one = range => {
    if (!range) return null
    if (range.min !== range.max) return inRange(range, rnd)
    return Math.max(0, Math.round(range.min * f * (0.85 + rnd() * 0.3)))
  }
  return { likes: one(likes), retweets: one(retweets), replies: one(replies) }
}

// ------------------------------------------------------------------ 0.20.2: usual numbers by kind of post

/** Words a kind's label stands for, so "bike" finds "motorcycle" and "fire" finds "flame". */
const KIND_WORDS = {
  joke: /\b(lol|lmao|joke|funny|bit)\b/i,
  flyer: /\b(flyer|poster|show|gig|tonight|doors|lineup|venue|set|tickets?)\b/i,
  bike: /\b(bike|motorcycle|motorbike|harley|chopper|ride|riding|engine|throttle)\b/i,
  gear: /\b(gear|amp|pedal|strings?|cable|rig|helmet|gloves?|boots|jacket|tools?|parts?)\b/i,
  mask: /\b(mask|masked)\b/i,
  bass: /\b(bass|bassline|groove|riff|fretboard)\b/i,
  fire: /\b(fire|flames?|flaming|burn\w*|torch|lighter|poi|chain|spark\w*)\b/i,
  selfie: /\b(selfie|mirror|face)\b/i,
  food: /\b(food|eat\w*|dinner|taco|burger|coffee)\b/i,
  car: /\b(car|cars|ride|drive|driving)\b/i,
  music: /\b(music|song|track|album|playlist|band)\b/i
}
const KIND_STOP = /^(alone|only|just|the|a|an|and|of|his|her|their|posts?|tweets?|ones?|shots?|stuff|things?|pics?)$/i
const PICTURE = /^(photos?|pictures?|images?|videos?|clips?|reels?)$/i
const stem = w => w.toLowerCase().replace(/(es|s)$/, '').replace(/^masked$/, 'mask')

/** The kind of post an old or new tweet is, from the plan's kinds: its own "kind", else its words and picture. */
export function kindFor (post, plan) {
  const kinds = normalizePlan(plan).kinds
  if (!kinds.length) return null
  const own = squash(post?.topic ?? post?.kindOf ?? '')
  if (own) {
    const hit = kinds.find(k => squash(k.label) === own) ?? kinds.find(k => squash(k.label).includes(own) || own.includes(squash(k.label)))
    if (hit) return hit
  }
  const photo = [post?.photo, ...(post?.photos ?? []), post?.video, post?.reel?.desc].filter(Boolean).join(' ')
  const hay = `${post?.text ?? ''} ${photo}`
  let best = null
  let bestScore = 0
  for (const k of kinds) {
    const words = k.label.split(/[\s/&,-]+/).filter(w => w && !KIND_STOP.test(w))
    if (!words.length) continue
    let score = 0
    let all = true
    for (const w of words) {
      if (PICTURE.test(w)) { if (photo) score += 0.5; else all = false; continue }
      const re = KIND_WORDS[stem(w)] ?? new RegExp(`\\b${stem(w).replace(/[^a-z0-9]/g, '')}`, 'i')
      // What the picture shows says more about the post than a word in the text
      if (photo && re.test(photo)) score += 1.25
      else if (re.test(hay)) score += 1
      else all = false
    }
    if (all && score > bestScore) { best = k; bestScore = score }
  }
  if (best) return best
  // Nothing matched: a plain text tweet is the account's most ordinary kind
  return [...kinds].sort((a, b) => a.likes.min - b.likes.min)[0]
}

/** How many retweets and replies come with each like, from the tweets the note gives numbers for. */
function ratios (p) {
  const own = p.tweets.filter(t => t.likes > 0)
  const avg = (key, dflt) => {
    const list = own.filter(t => t[key] !== null).map(t => t[key] / t.likes)
    return list.length ? list.reduce((a, b) => a + b, 0) / list.length : dflt
  }
  return { retweets: avg('retweets', 0.06), replies: avg('replies', 0.03) }
}

/** A like count inside a kind's range: low numbers more often, and now and then a tweet that takes off. */
function kindLikes (range, rnd) {
  const lo = Math.max(1, range.min)
  let n = lo * (Math.max(lo, range.max) / lo) ** rnd()
  if (rnd() < 0.05) n = range.max * (1.3 + rnd() * 1.2)
  return Math.round(n)
}

/**
 * The usual likes/retweets/replies for one tweet. With kinds in the plan, by the tweet's kind (retweets and
 * replies follow the likes); otherwise the account-wide figures, spread. null where the note gives no figure.
 */
export function usualFor (post, plan, rnd = Math.random, { likes: fixed = null } = {}) {
  const p = normalizePlan(plan)
  const kind = kindFor(post, p)
  if (!kind) return spreadNumbers({ likes: p.likes, retweets: p.retweets, replies: p.replies }, rnd)
  const likes = fixed ?? kindLikes(kind.likes, rnd)
  const r = ratios(p)
  const noise = () => 0.6 + rnd() * 0.8
  return {
    likes,
    retweets: kind.retweets ? inRange(kind.retweets, rnd) : Math.round(likes * r.retweets * noise()),
    replies: kind.replies ? inRange(kind.replies, rnd) : p.replies ? usualCount(p.replies, rnd) : Math.round(likes * r.replies * noise()),
    kind: kind.label
  }
}

/** Likes, retweets and reply count for an old tweet: the tweet's own numbers, else the note's usual ones, else null. */
export function tweetNumbers (post, plan, rnd = Math.random) {
  const p = normalizePlan(plan)
  const tweet = post.ref ? p.tweets.find(t => t.ref === post.ref) : null
  return {
    ...usualFor(post, p, rnd),
    ...(tweet?.likes != null ? { likes: tweet.likes } : {}),
    ...(tweet?.retweets != null ? { retweets: tweet.retweets } : {}),
    ...(tweet?.replies != null ? { replies: tweet.replies } : {})
  }
}

// ------------------------------------------------------------------ new tweets

/**
 * The named people who reply to a new tweet by this account, each by their share.
 * @returns {object[]} people from the plan
 */
export function castForNewTweet (plan, rnd = Math.random) {
  return normalizePlan(plan).people.filter(p => p.share > 0 && rnd() < p.share)
}

/** A line for a named person: one of their sample lines, else a short one that fits their role. */
const ROLE_LINES = {
  fan: ['obsessed with you', 'you never miss', 'literally my favorite account', 'posting this at 3am is so you 😭'],
  stalker: ['saw you there.', 'you looked different tonight', 'nice place. been there before 🙂', 'you always post right after you leave'],
  troll: ['ratio', 'who asked lmao', 'nobody cares bro', 'this is the most mid thing i have read today'],
  hater: ['fake as always', 'everyone knows what you really are', 'unfollowing. again.', 'the audacity'],
  friend: ['call me after this', 'lmaooo i was there', 'the way i KNEW you would post this', 'saving this for later 😂'],
  rival: ['cute. try harder', 'copying me again?', 'interesting choice', 'we will see'],
  ex: ['wow. ok', 'you used to hate this place', 'glad you are doing well i guess', 'still awake at this hour huh'],
  follower: ['facts', 'real', 'this', 'love this'],
  bot: ['💯🔥 DM for promo', 'nice post! check my bio', 'follow back?', 'collab? link in bio'],
  other: ['interesting', 'lol', 'ok this is real', '👀']
}
export function castLine (person, k = 0) {
  const lines = person?.lines?.length ? person.lines : ROLE_LINES[person?.role] ?? ROLE_LINES.other
  return lines[Math.abs(Math.floor(k)) % lines.length]
}

/** A short line about a named person, for the fan comments prompt. */
export const describeCast = person => `@${person.handle} (${person.name}): their ${person.role}${person.how ? `. ${person.how}` : ''}${person.lines.length ? `. Sounds like: "${person.lines.slice(0, 2).join('" / "')}"` : ''}`

/**
 * 0.20.1: repair for old tweets written before usualCount: when three or more of one account's old
 * (history) tweets carry the very same likes, spread them out the way new ones are. A tweet the plan
 * gives its own numbers keeps them. Returns { [postId]: { likes, reposts, moreReplies } }. Pure.
 */
export function respreadPosts (posts, { keyOf = p => p.authorActorId ?? p.persona?.handle ?? '', planFor = () => null } = {}, rnd = Math.random) {
  const groups = new Map()
  for (const p of posts ?? []) {
    if (!p?.history || !p.crowd || p.deleted) continue
    const key = keyOf(p) ?? ''
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(p)
  }
  const out = {}
  for (const [key, list] of groups) {
    const counts = new Map()
    for (const p of list) counts.set(p.crowd.likes, (counts.get(p.crowd.likes) ?? 0) + 1)
    const plan = normalizePlan(planFor(key) ?? {})
    // 0.20.2: an account with usual numbers by kind is renumbered by renumberByKind() instead
    if (plan.kinds.length) continue
    for (const p of list) {
      if ((counts.get(p.crowd.likes) ?? 0) < 3 || !(p.crowd.likes > 0)) continue
      if (ownTweet(p, plan)) continue
      const f = swing(rnd)
      const n = (v) => Math.max(0, Math.round((v ?? 0) * f * (0.85 + rnd() * 0.3)))
      const stored = Object.keys(p.replies ?? {}).length
      const total = stored + (p.crowd.moreReplies ?? 0)
      out[p.id] = { likes: n(p.crowd.likes), reposts: n(p.crowd.reposts), moreReplies: Math.max(0, n(total) - stored) }
    }
  }
  return out
}

/**
 * 0.20.2: renumbers an account's old tweets by kind of post, once, when its plan lists usual numbers by
 * kind. A tweet the plan gives its own numbers keeps them. Returns { [postId]: { likes, reposts, moreReplies, topic } }. Pure.
 */
export function renumberByKind (posts, { keyOf = p => p.authorActorId ?? '', planFor = () => null } = {}, rnd = Math.random) {
  const out = {}
  for (const p of posts ?? []) {
    if (!p?.history || !p.crowd || p.deleted || p.crowd.byKind) continue
    const plan = normalizePlan(planFor(keyOf(p) ?? '') ?? {})
    if (!plan.kinds.length) continue
    if (ownTweet(p, plan)) continue
    const n = usualFor(p, plan, rnd)
    // Strangers' replies past the new count go; replies from named people and characters stay
    const replies = Object.values(p.replies ?? {}).filter(r => r && !r.deleted).sort((a, b) => (a.created ?? 0) - (b.created ?? 0))
    const keep = replies.filter(r => r.cast || r.authorActorId)
    const strangers = replies.filter(r => !(r.cast || r.authorActorId))
    const room = Math.max(0, Math.min(MAX_STORED_REPLIES, n.replies) - keep.length)
    const drop = strangers.slice(room).map(r => r.id)
    const stored = keep.length + Math.min(room, strangers.length)
    out[p.id] = { likes: n.likes, reposts: n.retweets, moreReplies: Math.max(0, n.replies - stored), topic: n.kind, drop }
  }
  return out
}

/** The named tweet in the plan this stored tweet is, when the plan gives it its own numbers. */
function ownTweet (post, plan) {
  const text = squash(post.text)
  const t = plan.tweets.find(t => (post.ref && t.ref === post.ref) || (text && t.text && (squash(t.text) === text || (squash(t.text).length > 12 && text.includes(squash(t.text))))))
  return t && (t.likes != null || t.retweets != null || t.replies != null) ? t : null
}
