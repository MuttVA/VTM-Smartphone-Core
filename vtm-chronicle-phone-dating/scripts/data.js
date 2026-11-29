/**
 * Nightcap: the pure rules. No Foundry in here, so the tests can import it directly.
 *
 *   Resonance  -> what a vessel's blood carries. On the player's phone it only ever shows as the
 *                 "vibe" tags on a profile (the in-world app has no idea what it's really sorting).
 *   Intensity  -> how strongly it reads. Intense shows as "Top Pick", acute as "Rare Find".
 *   Hunger     -> changes the deck: nearest first from Hunger 4, the Beast can swipe at Hunger 5.
 *   The hunt   -> a plain d10 pool with Hunger dice, counted the V5 way.
 */

export const RESONANCES = ['sanguine', 'choleric', 'melancholic', 'phlegmatic', 'animal', 'none']
export const INTENSITIES = ['none', 'fleeting', 'intense', 'acute']

/** Short labels and the Disciplines each Resonance feeds (our own summary, for the Storyteller). */
export const RESONANCE_INFO = {
  sanguine: { label: 'Sanguine', emotion: 'joy, lust, enthusiasm', disciplines: ['Blood Sorcery', 'Presence'], color: '#e0234e' },
  choleric: { label: 'Choleric', emotion: 'anger, drive, aggression', disciplines: ['Celerity', 'Potence'], color: '#f0782d' },
  melancholic: { label: 'Melancholic', emotion: 'sadness, grief, longing', disciplines: ['Fortitude', 'Obfuscate'], color: '#5b7fd6' },
  phlegmatic: { label: 'Phlegmatic', emotion: 'calm, apathy, control', disciplines: ['Auspex', 'Dominate'], color: '#3fa58c' },
  animal: { label: 'Animal', emotion: 'raw instinct', disciplines: ['Animalism', 'Protean'], color: '#a7834a' },
  none: { label: 'Empty', emotion: 'nothing much', disciplines: [], color: '#8a8597' }
}

export const INTENSITY_INFO = {
  none: { label: 'Balanced', note: 'No Resonance worth the name.' },
  fleeting: { label: 'Fleeting', note: 'Flavor only, no bonus.' },
  intense: { label: 'Intense', note: '+1 die to the matching Disciplines until the next feeding.' },
  acute: { label: 'Acute', note: '+1 die to the matching Disciplines, and a Dyscrasia is possible.' }
}

/** What the in-world app shows for each Resonance: ordinary dating-profile personality tags. */
export const VIBES = {
  sanguine: ['Life of the party', 'Spontaneous', 'Flirty', 'Yes to everything', 'Dance floor regular', 'Hopeless romantic'],
  choleric: ['Driven', 'Competitive', 'Says what they mean', 'Gym at 5am', 'Big energy', 'Will argue for fun'],
  melancholic: ['Old soul', 'Deep talks', 'Poetry & vinyl', 'Overthinker', 'Rainy-day person', 'Still healing'],
  phlegmatic: ['Chill', 'Homebody', 'Low drama', 'Patient', 'Go with the flow', 'Early to bed'],
  animal: ['Outdoorsy', 'Dog person', 'Desert hikes', 'Off-grid weekends', 'Night owl', 'Trust my gut'],
  none: ['Just looking', 'New in town', 'Ask me', 'Keeping it simple']
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0))
export const normResonance = (r) => (RESONANCES.includes(String(r).toLowerCase()) ? String(r).toLowerCase() : 'none')
export const normIntensity = (i) => (INTENSITIES.includes(String(i).toLowerCase()) ? String(i).toLowerCase() : 'fleeting')

/** A stable small hash, so the same profile always gets the same vibe tags and distance. */
export function hash (s) {
  let h = 2166136261
  for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0 }
  return h >>> 0
}

/**
 * The vibe tags a profile shows. Intensity sets how many of them point the same way: a fleeting
 * vessel shows one, an acute one shows three. The rest are neutral filler from the "none" list.
 */
export function vibesFor (cand) {
  const res = normResonance(cand?.resonance)
  const n = { none: 1, fleeting: 1, intense: 2, acute: 3 }[normIntensity(cand?.intensity)] ?? 1
  const pool = VIBES[res]
  const start = hash(cand?.id ?? cand?.name) % pool.length
  const tags = []
  for (let i = 0; i < Math.min(n, pool.length); i++) tags.push(pool[(start + i * 2) % pool.length])
  if (tags.length < 3 && res !== 'none') tags.push(VIBES.none[hash(cand?.name) % VIBES.none.length])
  return [...new Set(tags)]
}

/** The badge on a card, if any. */
export function badgeFor (cand) {
  const i = normIntensity(cand?.intensity)
  if (normResonance(cand?.resonance) === 'none') return null
  return i === 'acute' ? 'Rare Find' : i === 'intense' ? 'Top Pick' : null
}

/** Miles away: the GM's number, else a stable 1-14 mi from the id. */
export function distanceOf (cand) {
  const d = Number(cand?.distance)
  if (Number.isFinite(d) && d > 0) return Math.round(d * 10) / 10
  return 1 + (hash(cand?.id ?? cand?.name) % 14)
}

/**
 * The deck a character swipes through, in order.
 *   - only active profiles this character may see, not already swiped
 *   - Hunger 4+: nearest first (the Beast wants it close and now)
 *   - otherwise a stable shuffle per character so two players don't see the same order
 */
export function buildDeck (roster, { actorId, swipes = {}, hunger = 0 } = {}) {
  const list = (roster ?? []).filter(c =>
    c && c.active !== false && !c.gone && !swipes[c.id] &&
    (!Array.isArray(c.forActors) || !c.forActors.length || c.forActors.includes(actorId)))
  if (hunger >= 4) return list.sort((a, b) => distanceOf(a) - distanceOf(b))
  return list.sort((a, b) => hash(`${actorId}:${a.id}`) - hash(`${actorId}:${b.id}`))
}

/** How likely an auto-mode profile likes back (0-100). A "Last Call" (super like) adds 20. */
export function matchChance (interest, kind = 'like') {
  const base = clamp(interest ?? 60, 0, 100)
  return clamp(base + (kind === 'shot' ? 20 : 0), 0, 100)
}

/** At Hunger 5 the Beast can override a pass (one in three, from a 0-1 random). */
export const beastOverrides = (hunger, rnd) => hunger >= 5 && rnd < 1 / 3

/* -------------------------------------------------------------------- dice */

/**
 * Count a V5 pool. `normal` and `hunger` are the face values of each kind of die.
 * 6+ is a success; every pair of 10s adds two more (a critical). A critical that uses a Hunger 10
 * is messy; a failed roll with a 1 on a Hunger die is a bestial failure.
 */
export function countPool (normal = [], hunger = [], difficulty = 0) {
  const all = [...normal, ...hunger]
  const tens = all.filter(v => v === 10).length
  const pairs = Math.floor(tens / 2)
  const successes = all.filter(v => v >= 6).length + pairs * 2
  const ok = successes >= difficulty
  const critical = pairs > 0 && ok
  const messy = critical && hunger.includes(10)
  const bestial = !ok && hunger.includes(1)
  return { successes, ok, critical, messy, bestial, margin: successes - difficulty }
}

/** How many of the pool's dice are Hunger dice. */
export const hungerDiceIn = (pool, hunger) => clamp(Math.min(pool, hunger), 0, pool)

/* ---------------------------------------------------------- the generator */

const FIRST = ['Ava', 'Marisol', 'Jade', 'Tessa', 'Brielle', 'Noor', 'Kayla', 'Dani', 'Lupe', 'Sienna', 'Renata', 'Hana', 'Imani', 'Courtney', 'Yesenia', 'Paige',
  'Marcus', 'Devon', 'Luis', 'Tyler', 'Andre', 'Kai', 'Nico', 'Elijah', 'Rafael', 'Jordan', 'Sam', 'Theo', 'Malik', 'Brandon', 'Ezra', 'Wes', 'Rory', 'Alexis', 'Quinn', 'River']
const JOBS = ['Blackjack dealer', 'Cocktail server on the Strip', 'ER nurse', 'UNLV grad student', 'Rideshare driver', 'Bartender, Fremont East', 'Wedding chapel officiant',
  'Real estate agent', 'Pit boss', 'Personal trainer', 'Tattoo artist', 'Showroom dancer', 'Valet', 'Line cook', 'Hotel night auditor', 'Paralegal', 'DJ', 'Poker pro (allegedly)',
  'Security at a dispensary', 'Airline gate agent', 'Barber', 'Sports-book writer', 'Vet tech', 'Bottle service host', 'Mortgage broker', 'Mechanic', 'Magician\'s assistant', 'Dental hygienist']
const AREAS = ['Fremont East', 'the Arts District', 'Summerlin', 'Henderson', 'Green Valley', 'Spring Valley', 'Chinatown', 'North Las Vegas', 'Paradise', 'Enterprise',
  'Downtown', 'just off the Strip', 'Boulder City', 'Centennial Hills', 'the Medical District']
const OPENER = {
  sanguine: ['ok you look like trouble. the fun kind?', 'first round\'s on whoever replies first', 'tell me your best 3am story'],
  choleric: ['I don\'t do small talk. what are you actually after?', 'bet you can\'t keep up with me', 'skip the games. drinks tonight?'],
  melancholic: ['hey. sorry, I\'m bad at openers. what\'s keeping you up?', 'do you ever feel like the city never really sees you?', 'what song are you stuck on lately'],
  phlegmatic: ['hey :) no rush, just saying hi', 'what does a quiet night look like for you', 'I\'m around if you are'],
  animal: ['you look like you\'d run off to the desert at 2am', 'cats or dogs. choose wisely', 'I know a spot out past Red Rock with no lights at all'],
  none: ['hey', 'hi there', 'so what brings you here']
}
const BIO = {
  sanguine: ['Here for a good time AND a long time. Mostly a good time.', 'Will make you dance. Karaoke is not optional.', 'Looking for my partner in crime for every bad idea on the Strip.'],
  choleric: ['Work hard, lift harder. Don\'t waste my time.', 'Fresh off a breakup and honestly furious about it. Distract me.', 'If you can\'t handle me at closing time you don\'t get me at brunch.'],
  melancholic: ['Moved here for someone. They left. I stayed. Still figuring out why.', 'Night shifts, black coffee, sad playlists. Ask me about my tattoo.', 'I miss things that never happened. Is that weird?'],
  phlegmatic: ['Low key. I like takeout, documentaries and people who don\'t yell.', 'I\'ll be the calm one. Someone has to.', 'Nothing really bothers me. Test that if you want.'],
  animal: ['Happiest with sand in my boots and no signal.', 'My dog approves of you or this is over.', 'Hiking Red Rock at night is a personality. It\'s mine.'],
  none: ['New here. Say hi.', 'Not great at bios.', 'Looking for something real, I guess.']
}
const PROMPTS = [
  ['My most irrational fear', ['Mirrors in old motels', 'Losing my phone at a club', 'Sunrise after a long night out', 'Silence']],
  ['A perfect night in Vegas', ['Off-Strip dive, then tacos at 4am', 'Rooftop, city lights, someone who listens', 'A show I can heckle', 'Driving out until the neon is gone']],
  ['I\'ll know it\'s a match if', ['You text back before I fall asleep', 'You\'re not afraid of the dark', 'You can name one Elvis song', 'You show up']],
  ['The way to my heart', ['Late-night pho', 'Remembering what I said', 'A really good playlist', 'Honesty, even when it hurts']]
]

/** A random profile with no AI. `rnd` is a 0-1 function so tests can fix it. */
export function generateProfile ({ rnd = Math.random, resonance = null, intensity = null } = {}) {
  const pick = (arr) => arr[Math.floor(rnd() * arr.length) % arr.length]
  const res = resonance ? normResonance(resonance) : pick(['sanguine', 'sanguine', 'choleric', 'choleric', 'melancholic', 'melancholic', 'phlegmatic', 'phlegmatic', 'animal', 'none'])
  const r = rnd()
  const inten = intensity ? normIntensity(intensity) : (res === 'none' ? 'none' : r < 0.6 ? 'fleeting' : r < 0.92 ? 'intense' : 'acute')
  const p1 = pick(PROMPTS)
  let p2 = pick(PROMPTS)
  if (p2 === p1) p2 = PROMPTS[(PROMPTS.indexOf(p1) + 1) % PROMPTS.length]
  return {
    name: pick(FIRST),
    age: 21 + Math.floor(rnd() * 24),
    job: pick(JOBS),
    area: pick(AREAS),
    bio: pick(BIO[res]),
    prompts: [{ q: p1[0], a: pick(p1[1]) }, { q: p2[0], a: pick(p2[1]) }],
    opener: pick(OPENER[res]),
    resonance: res,
    intensity: inten,
    distance: 1 + Math.floor(rnd() * 14),
    interest: 40 + Math.floor(rnd() * 50),
    difficulty: 2 + Math.floor(rnd() * 3),
    secret: ''
  }
}

/** Clean up a profile from the editor or from Forge before saving. */
export function normalizeProfile (p = {}) {
  const str = (v, n) => String(v ?? '').trim().slice(0, n)
  return {
    id: str(p.id, 40),
    name: str(p.name, 40) || 'Someone',
    age: clamp(p.age || 25, 18, 99),
    job: str(p.job, 60),
    area: str(p.area, 50),
    bio: str(p.bio, 400),
    photo: str(p.photo, 500),
    prompts: (Array.isArray(p.prompts) ? p.prompts : []).map(x => ({ q: str(x?.q, 60), a: str(x?.a, 160) })).filter(x => x.q && x.a).slice(0, 3),
    opener: str(p.opener, 200),
    resonance: normResonance(p.resonance),
    intensity: normIntensity(p.intensity),
    distance: clamp(p.distance || 0, 0, 99),
    forActors: Array.isArray(p.forActors) ? p.forActors.map(String).slice(0, 20) : [],
    active: p.active !== false,
    gone: !!p.gone,
    createdAt: Number(p.createdAt) || Date.now()
  }
}

/** The Storyteller-only half of a profile. */
export function normalizeSecret (s = {}) {
  return {
    interest: clamp(s.interest ?? 60, 0, 100),
    replyMode: ['auto', 'gm'].includes(s.replyMode) ? s.replyMode : 'auto',
    difficulty: clamp(s.difficulty ?? 3, 1, 9),
    secret: String(s.secret ?? '').trim().slice(0, 600),
    notes: String(s.notes ?? '').trim().slice(0, 600)
  }
}

/** Initials for the drawn avatar when a profile has no photo. */
export const initials = (name) => String(name ?? '?').trim().split(/\s+/).map(w => w.charAt(0)).join('').slice(0, 2).toUpperCase() || '?'

/** Two gradient stops for the drawn avatar, stable per profile. */
export function avatarColors (cand) {
  const hues = [[340, 20], [280, 330], [200, 260], [20, 45], [160, 200], [300, 350]]
  const [a, b] = hues[hash(cand?.id ?? cand?.name) % hues.length]
  return [`hsl(${a} 70% 45%)`, `hsl(${b} 75% 30%)`]
}

/** A match's status words for the Storyteller. */
export const STATUS_WORDS = {
  pending: 'Liked, waiting on you',
  matched: 'Matched',
  declined: 'They passed',
  date: 'Date asked',
  dateSet: 'Date set',
  fed: 'Fed',
  drained: 'Drained',
  ghosted: 'Ghosted',
  unmatched: 'Unmatched'
}
