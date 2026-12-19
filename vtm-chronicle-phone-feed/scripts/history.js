/**
 * Nightfeed: account setup and post history for characters (pure, no Foundry).
 *
 * A character the Storyteller creates can come with a "setup": whether they
 * are on Nightfeed at all, a free-text note on how their account looks
 * ("a private finsta, 300 followers, moody casino photos"), and how much
 * history they have. The history is a set of past posts written once, dated
 * before tonight, so their profile is never empty. Nightfeed has no picture
 * files for those posts, so a photo is kept as a short description and drawn
 * as a blurred placeholder in colours that suit it.
 */

/** How many past posts each history size writes. */
export const HISTORY_SIZES = { none: 0, few: 6, some: 12, lots: 24 }
export const SETUP_MODES = ['auto', 'yes', 'none']
export const NOTES_MAX = 4000

/** A setup from anywhere (a flag, a form, a macro), with every field present and valid. */
export function normalizeSetup (raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  return {
    mode: SETUP_MODES.includes(s.mode) ? s.mode : 'auto',
    notes: String(s.notes ?? '').trim().slice(0, NOTES_MAX),
    history: Object.hasOwn(HISTORY_SIZES, s.history) ? s.history : 'some'
  }
}

/** True when the setup says anything beyond the defaults (so it should win over the "accounts for Forge characters" setting). */
export const setupIsExplicit = raw => {
  const s = normalizeSetup(raw)
  return s.mode !== 'auto' || !!s.notes
}

/** The line added to the account and history prompts. Empty when the Storyteller said nothing. */
export function setupLine (raw, extra = '') {
  const s = normalizeSetup(raw)
  const parts = []
  if (s.mode === 'yes') parts.push('They definitely have an account.')
  if (s.notes) parts.push(s.notes)
  const head = parts.length ? `How the Storyteller wants this account set up (follow every detail exactly; it wins over anything above): ${parts.join(' ')}` : ''
  return [head, String(extra ?? '').trim()].filter(Boolean).join('\n')
}

// ------------------------------------------------------------------ randomness

/** A small seeded random generator, so a placeholder looks the same on every client. */
export function seeded (text) {
  let h = 2166136261
  for (const ch of String(text ?? '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) }
  return () => {
    h += 0x6D2B79F5
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ------------------------------------------------------------------ blurred photos

/** Words in a photo description and the colours they bring. First matches win. */
const HUES = [
  [/neon|pink|club|dance|rave|strip\b|marquee/, ['#ff2d6f', '#b02cc8']],
  [/casino|chips|gold|slot|jackpot|champagne|bar\b|whisk|bourbon/, ['#d2ab45', '#7a4a12']],
  [/desert|sunset|dusk|canyon|sand|fire|flame|orange/, ['#ff8a3d', '#8a2a1a']],
  [/pool|water|fountain|lake|rain|wet|blue|ocean/, ['#2a9df4', '#123a6b']],
  [/night|sky|moon|star|skyline|city|rooftop|street|highway|freeway|road/, ['#1b2a6b', '#5b1fa8']],
  [/blood|red|wine|rose|lipstick|velvet/, ['#a3122b', '#3a0710']],
  [/money|cash|green|garden|plant|palm|tree/, ['#2fa36b', '#0f3a2a']],
  [/purple|violet|lounge|lights?/, ['#7b3cf0', '#2a0f5b']],
  [/snow|white|marble|wedding|dress|smoke|fog/, ['#d8d6e0', '#5a5866']],
  [/car|chrome|garage|engine|motor|parking/, ['#8a93a3', '#1e2430']],
  [/food|dinner|plate|cake|coffee|breakfast|brunch/, ['#e0a060', '#5a3018']],
  [/dog|cat|pet|puppy/, ['#c8935a', '#3a2614']],
  [/art|paint|gallery|mural|tattoo|ink/, ['#ffb347', '#2fb0c8']]
]
const FALLBACK = [['#ff2d6f', '#3a1060'], ['#2a9df4', '#1b1340'], ['#d2ab45', '#3a1a10'], ['#7b3cf0', '#101a40'], ['#3ddc97', '#10302a']]

/**
 * The colours of a blurred placeholder: three soft spots and an angle, from
 * what the photo shows plus a seed (so two photos of the same thing differ).
 */
export function photoLook (desc, seed = '') {
  const text = String(desc ?? '').toLowerCase()
  const rnd = seeded(`${text}|${seed}`)
  const found = []
  for (const [re, cols] of HUES) if (re.test(text)) found.push(...cols)
  const base = found.length ? found : FALLBACK[Math.floor(rnd() * FALLBACK.length)]
  const pick = i => base[i % base.length]
  return {
    a: pick(0),
    b: pick(1),
    c: pick(found.length > 2 ? 2 : Math.floor(rnd() * 2)),
    angle: Math.round(rnd() * 360),
    x: Math.round(20 + rnd() * 60),
    y: Math.round(20 + rnd() * 60)
  }
}

/** Inline CSS custom properties for a placeholder (the stylesheet draws it). */
export function photoStyle (desc, seed = '') {
  const l = photoLook(desc, seed)
  return `--nf-ph-a:${l.a};--nf-ph-b:${l.b};--nf-ph-c:${l.c};--nf-ph-angle:${l.angle}deg;--nf-ph-x:${l.x}%;--nf-ph-y:${l.y}%`
}

// ------------------------------------------------------------------ the posts

/**
 * Likes and reposts a past post ended up with, from the account's followers.
 * Photos do better; a few posts do much better or worse than usual.
 */
export function pastEngagement (followers, hasPhoto, rnd = Math.random) {
  const f = Math.max(0, Number(followers) || 0)
  const reach = 0.015 + rnd() * 0.05
  const swing = rnd() < 0.12 ? 2 + rnd() * 3 : rnd() < 0.2 ? 0.3 : 1
  const likes = Math.round((f * reach * (hasPhoto ? 1.6 : 1) * swing) + rnd() * 6)
  return { likes, reposts: Math.round(likes * (0.01 + rnd() * 0.04)) }
}

/**
 * Turns the AI's (or the built-in) list into post records' main fields,
 * dated before `now` and oldest last. Nothing Foundry-specific: feed.js adds
 * the author and the ids.
 * @param {object[]} raw - [{text, photo, video, location, daysAgo, comments, ref, pinned}]; a comment is "text" or {handle, text}
 * @returns {{text: string, photo: string, video: string, location: string, created: number, comments: {handle: string, text: string}[], likes: number, reposts: number, ref: string, pinned: boolean}[]}
 */
export function planHistory (raw, { followers = 0, now = Date.now(), dayMs = 86400000, seed = '' } = {}) {
  const rnd = seeded(`${seed}|${raw?.length ?? 0}`)
  let lastDays = 0
  const out = []
  for (const p of Array.isArray(raw) ? raw : []) {
    const text = String(p?.text ?? '').trim().slice(0, 500)
    const video = String(p?.video ?? '').trim().slice(0, 120)
    const photo = video ? '' : String(p?.photo ?? '').trim().slice(0, 120)
    if (!text && !photo && !video) continue
    // Days keep growing down the list, whatever the AI sent.
    let days = Math.max(1, Number(p?.daysAgo) || 0)
    if (days <= lastDays) days = lastDays + 0.4 + rnd() * 2
    lastDays = days
    const hours = 1 + rnd() * 6 // posted at night, a few hours before dawn
    const { likes, reposts } = pastEngagement(followers * (video ? 1.6 : 1), !!(photo || video), rnd)
    out.push({
      text,
      photo,
      video,
      location: String(p?.location ?? '').trim().slice(0, 60),
      created: Math.round(now - days * dayMs - hours * 3600000),
      // 0.18: a comment can name who left it ({handle, text}), so the people in the setup note show up
      comments: (Array.isArray(p?.comments) ? p.comments : [])
        .map(c => c && typeof c === 'object'
          ? { handle: String(c.handle ?? '').toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_.]+/g, '').slice(0, 24), text: String(c.text ?? '').trim().slice(0, 200) }
          : { handle: '', text: String(c ?? '').trim().slice(0, 200) })
        .filter(c => c.text)
        .slice(0, 20),
      likes,
      reposts,
      ref: String(p?.ref ?? '').trim().toUpperCase().slice(0, 6),
      topic: String(p?.kind ?? '').trim().slice(0, 40),
      pinned: p?.pinned === true
    })
  }
  return out
}

/** Built-in posts for when no AI is set up: plain enough to fit most people, with photos about half the time. */
const LINES = [
  ['another night, another 4am', 'empty street under orange lights'],
  ['the city looks better after midnight', 'skyline from a rooftop at night'],
  ['coffee #3. not sleeping anytime soon', 'paper cup on a car dashboard'],
  ['who else is up', ''],
  ['quiet one tonight', 'rain on a window with neon behind it'],
  ['good people, good drinks, bad decisions', 'glasses on a bar under red light'],
  ['drove out past the lights just to breathe', 'desert highway at dusk'],
  ['not me getting recognized at the bar again', ''],
  ['new spot. don\'t tell anyone', 'dim lounge with velvet booths'],
  ['if you know, you know', 'neon sign reflected in a puddle'],
  ['some nights the strip feels like a dream', 'casino marquee lights'],
  ['lost track of time. again', ''],
  ['work hard, stay out late', 'city street from a car window at night'],
  ['missed the sunrise. on purpose', ''],
  ['this view never gets old', 'fountains lit up at night'],
  ['shoutout to everyone working the night shift', ''],
  ['tried something new tonight', 'plate of food under warm light'],
  ['the regulars know', 'chips stacked on a green felt table'],
  ['back where it all started', 'old motel sign at night'],
  ['long week. longer night', ''],
  ['found this place by accident and now it\'s mine', 'mural on a brick wall under a streetlight'],
  ['city\'s loud tonight', 'crowd outside a club'],
  ['3am thoughts are the honest ones', ''],
  ['dressed up for no one', 'outfit in a dark hallway']
]

/** `count` built-in posts, in a random but repeatable order for this seed. */
export function fallbackHistory (count, seed = '') {
  const rnd = seeded(`fallback|${seed}`)
  const lines = LINES.map(l => ({ l, k: rnd() })).sort((a, b) => a.k - b.k).map(x => x.l)
  let days = 0
  return lines.slice(0, Math.max(0, count)).map(([text, photo]) => {
    days += 1 + Math.round(rnd() * 6)
    return { text, photo, location: '', daysAgo: days, comments: [] }
  })
}

/** A short "3d", "5w", "1y" age, the way social apps show older posts. */
export function shortAge (ms, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - ms) / 1000))
  if (s < 45) return 'now'
  if (s < 3600) return `${Math.round(s / 60)}m`
  if (s < 86400) return `${Math.round(s / 3600)}h`
  const d = Math.floor(s / 86400)
  if (d < 7) return `${d}d`
  if (d < 365) return `${Math.floor(d / 7)}w`
  return `${Math.floor(d / 365)}y`
}

/** "1 post" / "3 posts": the count and the right word. */
export const plural = (n, one, many) => `${n} ${Number(n) === 1 ? one : many}`
