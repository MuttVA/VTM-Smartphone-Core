/**
 * Bleedr: the pure rules. No Foundry in here, so the tests can import it directly.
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

/** How likely an auto-mode profile likes back (0-100). A super like adds 20, a running Boost 10. */
export function matchChance (interest, kind = 'like', boosted = false) {
  const base = clamp(interest ?? 60, 0, 100)
  return clamp(base + (kind === 'shot' ? 20 : 0) + (boosted ? 10 : 0), 0, 100)
}

/** Every picture of a profile, main one first. */
export const photosOf = (p) => [p?.photo, ...(Array.isArray(p?.photos) ? p.photos : [])].filter(Boolean)

/** Bleedr 0.4: a Boost lasts 30 real minutes. */
export const BOOST_MS = 30 * 60000
export const boostLeft = (until, now = Date.now()) => Math.max(0, (Number(until) || 0) - now)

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

/* ------------------------------------------------- Bleedr 0.2: the spice */

/** How steamy the app reads: sweet (as 0.1), flirty (a little heat), steamy (suggestive, never explicit). */
export const SPICES = ['sweet', 'flirty', 'steamy']
export const normSpice = (s) => (SPICES.includes(s) ? s : 'steamy')

/** What a profile says it's here for, shown as a chip. */
export const INTENTS = {
  sweet: ['Something real', 'Seeing where it goes', 'New friends', 'Not sure yet'],
  flirty: ['Drinks, then we\'ll see', 'Something tonight', 'Something casual', 'Seeing where it goes'],
  steamy: ['Just tonight', 'No names, no strings', 'Something unforgettable', 'Room key ready', 'Drinks, then your place']
}
const HOT_OPENER = {
  sanguine: ['you look like the best bad decision on the Strip', 'I\'m two drinks in and you\'re still the hottest thing on my phone', 'skip dinner. dessert first?'],
  choleric: ['I like a challenge. are you one?', 'tell me what you want. be specific.', 'I don\'t chase. but for you I might walk fast'],
  melancholic: ['can\'t sleep. you look like you can\'t either', 'I\'m better in person. and in the dark', 'come keep me company. the city\'s too loud tonight'],
  phlegmatic: ['no pressure. but my couch is very comfortable', 'slow is my favorite speed 😌', 'I\'m all yours tonight if you want'],
  animal: ['I bite. affectionately', 'let\'s drive till the lights run out and see what happens', 'you look like you\'d keep up with me'],
  none: ['hey you', 'so. what are we doing tonight?', 'hi. you\'re cute']
}
const HOT_BIO = {
  sanguine: ['I flirt for sport and win most nights. Buy me a drink and find out why.', 'Sequins, champagne, terrible decisions. Swipe right if you can keep up.', 'Looking for someone who makes 3 AM feel like the start of the night.'],
  choleric: ['I know what I want. Right now it might be you.', 'Gym body, short temper, very soft lips. Choose your adventure.', 'Not here to be polite. Here to be unforgettable.'],
  melancholic: ['Lonely in a city full of lights. Come make it feel smaller.', 'Velvet voice, sad eyes, warm sheets. Ask nicely.', 'I write poems about strangers. Want to be the next one?'],
  phlegmatic: ['Slow kisses, low lights, no rush.', 'Calm on the outside. Find out about the inside.', 'Good wine, better company, best when nobody\'s in a hurry.'],
  animal: ['Wild at heart, wilder after midnight.', 'Leave the lights off. I\'ll find you.', 'Desert drives, open windows, your hand on my knee.'],
  none: ['New in town and very curious.', 'Ask me what I\'m wearing. Actually, don\'t. Come see.', 'Here for a good time. Convince me it\'s a long one.']
}
const HOT_PROMPTS = [
  ['My most irrational fear', ['Being boring in bed', 'Running out of champagne', 'Sunrise before I\'m done with you']],
  ['A perfect night in Vegas', ['Room service, city view, nowhere to be', 'A slow dance in an empty lounge at 4 AM', 'Your hands, my zipper, the elevator to the 40th floor']],
  ['I\'ll know it\'s a match if', ['You make me forget my phone', 'You lean in first', 'You bite your lip when I talk']],
  ['The way to my heart', ['Whisper something filthy in a fancy restaurant', 'Kiss me like you mean it', 'Don\'t ask permission, ask how']],
  ['Don\'t message me if', ['You go home before 2 AM', 'You\'re afraid of a little danger', 'You can\'t handle eye contact']]
]

/** A date answer in the app's spice. */
export const DATE_LINES = {
  yes: {
    sweet: ['yes!! see you there', 'ok it\'s a date', 'deal. don\'t be late'],
    flirty: ['ok it\'s a date 😏', 'I\'ll be there. what are you wearing so I know it\'s you', 'deal. dress to impress'],
    steamy: ['wear something I\'ll want to take off you 😏', 'it\'s a date. I\'ll be the one you can\'t stop looking at', 'yes. and I\'m not planning on going home early', 'see you there. bring an appetite']
  },
  no: {
    sweet: ['can\'t tonight, rain check?', 'hmm maybe another night', 'not sure I\'m ready to meet yet tbh'],
    flirty: ['can\'t tonight, rain check? 😘', 'tempting. ask me again tomorrow', 'not tonight, but keep trying'],
    steamy: ['not tonight... but don\'t stop asking 😈', 'I\'m busy. make it worth my while next time', 'tease me a little longer first']
  }
}

/** A random profile with no AI. `rnd` is a 0-1 function so tests can fix it. */
export function generateProfile ({ rnd = Math.random, resonance = null, intensity = null, spice = 'sweet' } = {}) {
  const pick = (arr) => arr[Math.floor(rnd() * arr.length) % arr.length]
  const res = resonance ? normResonance(resonance) : pick(['sanguine', 'sanguine', 'choleric', 'choleric', 'melancholic', 'melancholic', 'phlegmatic', 'phlegmatic', 'animal', 'none'])
  const r = rnd()
  const inten = intensity ? normIntensity(intensity) : (res === 'none' ? 'none' : r < 0.6 ? 'fleeting' : r < 0.92 ? 'intense' : 'acute')
  const sp = normSpice(spice)
  // Steamy: every profile runs hot. Flirty: about half of them do.
  const hot = sp === 'steamy' || (sp === 'flirty' && rnd() < 0.5)
  const prompts = hot ? HOT_PROMPTS : PROMPTS
  const p1 = pick(prompts)
  let p2 = pick(prompts)
  if (p2 === p1) p2 = prompts[(prompts.indexOf(p1) + 1) % prompts.length]
  return {
    name: pick(FIRST),
    age: 21 + Math.floor(rnd() * 24),
    job: pick(JOBS),
    area: pick(AREAS),
    bio: pick((hot ? HOT_BIO : BIO)[res]),
    prompts: [{ q: p1[0], a: pick(p1[1]) }, { q: p2[0], a: pick(p2[1]) }],
    opener: pick((hot ? HOT_OPENER : OPENER)[res]),
    intent: pick(INTENTS[hot ? sp : 'sweet']),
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
    // Bleedr 0.4: more pictures, tapped through on the card like Tinder.
    photos: (Array.isArray(p.photos) ? p.photos : []).map(x => str(x, 500)).filter(Boolean).slice(0, 5),
    prompts: (Array.isArray(p.prompts) ? p.prompts : []).map(x => ({ q: str(x?.q, 60), a: str(x?.a, 160) })).filter(x => x.q && x.a).slice(0, 3),
    opener: str(p.opener, 200),
    intent: str(p.intent, 40),
    resonance: normResonance(p.resonance),
    intensity: normIntensity(p.intensity),
    distance: clamp(p.distance || 0, 0, 99),
    forActors: Array.isArray(p.forActors) ? p.forActors.map(String).slice(0, 20) : [],
    // 0.6.3: the character behind the profile (an SPC made in the Forge), shown to the Storyteller only
    actorId: p.actorId ? String(p.actorId).slice(0, 40) : '',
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
