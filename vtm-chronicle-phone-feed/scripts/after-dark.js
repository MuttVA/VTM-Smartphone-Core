/**
 * Nightfeed 0.11 — After Dark: the city's sultry side.
 *
 * Pure helpers, no Foundry document access. A cast of invented Las Vegas
 * night-life accounts (gossip pages, dancers, promoters, bartenders, models)
 * who post thirst traps and gossip on their own while the GM plays, blind
 * items that hint at a player character without naming them, and the
 * thirstier crowd comments on a character's photos. feed.js decides when
 * these fire and writes them. Suggestive, never explicit. Every name here is
 * original: no real people, venues or brands.
 */

const pick = (list, rnd = Math.random) => list[Math.floor(rnd() * list.length) % list.length]

// ------------------------------------------------------------------ the cast

/** Who posts After Dark. kind: thirst (photos of themselves), gossip (talk about other people), both. */
export const CAST = [
  { name: 'Velvet Rope Diaries', handle: 'velvetropediaries', kind: 'gossip', voice: 'gossip' },
  { name: 'Strip Whispers', handle: 'stripwhispers', kind: 'gossip', voice: 'gossip' },
  { name: 'Fremont After Dark', handle: 'fremontafterdark', kind: 'gossip', voice: 'gossip' },
  { name: 'Who Was At The Table', handle: 'whowasatthetable', kind: 'gossip', voice: 'gossip' },
  { name: 'Mariela Cruz', handle: 'marielaafterhours', kind: 'thirst', voice: 'dancer' },
  { name: 'Dante Okafor', handle: 'danteokafor', kind: 'thirst', voice: 'promoter' },
  { name: 'Lux St. James', handle: 'luxstjames', kind: 'thirst', voice: 'model' },
  { name: 'Roxy Vane', handle: 'roxyvane', kind: 'thirst', voice: 'dancer' },
  { name: 'Theo Marchetti', handle: 'theopours', kind: 'both', voice: 'bartender' },
  { name: 'Sasha Bloom', handle: 'sashabloomxo', kind: 'thirst', voice: 'model' },
  { name: 'Kai Reyes', handle: 'kaireyesfit', kind: 'thirst', voice: 'trainer' },
  { name: 'Nadia Volkova', handle: 'nadiavolkova', kind: 'both', voice: 'host' },
  { name: 'Jules Montclair', handle: 'julesmontclair', kind: 'thirst', voice: 'singer' },
  { name: 'Bottle Service Bri', handle: 'bottleservicebri', kind: 'both', voice: 'host' }
]

/** Original, made-up places on and off the Strip. */
const PLACES = [
  'The Gilded Lily Lounge', 'Room 2201', 'Saint Nocturne Rooftop', 'The Velvet Elevator', 'Ruby Room, Fremont East',
  'The Copper Palm Pool', 'Low Noon Speakeasy', 'Penthouse 47', 'Neon Graveyard Bar',
  'Black Orchid Supper Club', 'Desert Rose Cabana', 'The Ninth Hour', 'Club Afterglow', 'Halo Rooftop, 44th floor'
]

// ------------------------------------------------------------------ thirst traps

/** Captions by voice. {place} is filled in. */
const THIRST_CAPTIONS = {
  dancer: [
    'they said the show ends at midnight. they lied 🖤',
    'stage lights off, heels still on. who\'s still up?',
    'rehearsal ran late. the dress did not complain.',
    'red lights, slow songs, bad decisions 🌹',
    'if you saw me at {place} tonight, no you didn\'t 🤫'
  ],
  promoter: [
    'table\'s open. so am I. {place}, after 1.',
    'tell the door my name and they\'ll know what you want 😏',
    'suit off, collar open, night just starting.',
    'some nights you work the room. some nights the room works you.'
  ],
  model: [
    'golden hour is for amateurs. this is the 3 AM hour ✨',
    'mirror said "one more". who am I to argue',
    'room service, city view, nowhere to be 🥂',
    'not the outfit I left in. long story 🖤',
    'soft light, hard to sleep.'
  ],
  bartender: [
    'last call is a suggestion. ask me nicely.',
    'shaking something strong for whoever\'s still here at 4.',
    'tattoos, tired eyes, a very good pour. {place} till close.'
  ],
  trainer: [
    'post-midnight pump. the gym is empty and so is my schedule 💪',
    'sweat now, sin later.',
    'someone asked why I train at 2 AM. you don\'t want to know what I do at 4.'
  ],
  host: [
    'the dress code tonight was "unforgettable". I listened 🖤',
    'VIP is a state of mind. also a room at {place}.',
    'champagne on the house, secrets on me 🥂'
  ],
  singer: [
    'sang a love song to a room full of strangers. one of them sang back 🎤',
    'velvet voice, velvet dress, no plans to go home.',
    'last set at {place}. come find me after the encore.'
  ]
}

/** What the (always blurred) photo shows. The blur is the point. */
const THIRST_PHOTOS = [
  'mirror selfie in a red silk slip, Strip lights through the window',
  'back to the camera on a hotel balcony, neon skyline, robe sliding off one shoulder',
  'black lace and a champagne flute, low red lamp light',
  'lying across hotel sheets, city lights on bare shoulders',
  'wet hair, rooftop pool at night, neon pink reflections',
  'leather jacket and nothing much under it, parking garage neon',
  'stage lights, sequins, a slow spin',
  'open collar, gold chain, whiskey glass, red velvet booth',
  'gym mirror at 2 AM, sweat and chrome',
  'bathtub full of roses, candles, one leg over the edge',
  'neon sign glow on skin, smudged lipstick, crooked smile',
  'silhouette against a casino window, the fountains below'
]

/** A thirst-trap post: { persona, text, photos, location, spicy }. */
export function thirstTrap (rnd = Math.random) {
  const who = pick(CAST.filter(c => c.kind !== 'gossip'), rnd)
  const place = pick(PLACES, rnd)
  const text = pick(THIRST_CAPTIONS[who.voice] ?? THIRST_CAPTIONS.model, rnd).replaceAll('{place}', place)
  const photos = [pick(THIRST_PHOTOS, rnd)]
  if (rnd() < 0.35) {
    let second = pick(THIRST_PHOTOS, rnd)
    if (second === photos[0]) second = THIRST_PHOTOS[(THIRST_PHOTOS.indexOf(second) + 1) % THIRST_PHOTOS.length]
    photos.push(second)
  }
  return {
    persona: { name: who.name, handle: who.handle },
    text,
    photos,
    location: rnd() < 0.6 ? place : '',
    spicy: true
  }
}

// ------------------------------------------------------------------ gossip

/** Night-life gossip about invented strangers. */
const GOSSIP = [
  'BLIND ITEM: which married casino exec left {place} at 3 AM with someone who was NOT his wife, and paid the valet $500 to forget? 👀',
  'spotted: a certain showroom headliner and a certain card dealer sharing one cab and zero personal space. {place}, 2:40 AM.',
  'who sent three bottles to the same table at {place} and then left before anyone could say thank you? mystery admirer szn 🍾',
  'the bartender at {place} is single again and the tip jar has never been fuller. coincidence? no.',
  'heard a famous DJ got locked out of his own suite last night. heard who locked him out. not telling. yet.',
  'BLIND ITEM: the influencer couple who "broke up for the content" were seen very much NOT broken up in a hot tub at {place}.',
  'someone proposed at {place} tonight. she said yes. her ex, two tables over, said something else. security said goodnight.',
  'reminder that what happens in Vegas ends up on this page. send tips 💋',
  'which pool-party regular has been leaving with a different date every night this week? stamina queen 👑',
  'a certain real estate guy is telling everyone he\'s "basically a millionaire". his card got declined at {place}. twice.',
  'heard the after-party after the after-party was at {place}. heard the cops came. heard nobody remembers why.',
  'the new cocktail waitress at {place} has half the high rollers asking for her section and the other half asking for her number.'
]

/** Gossip with a darker edge: the city noticing night people without knowing what it sees. */
const STRANGE_GOSSIP = [
  'who is the pale stranger in the corner booth at {place} every night who never orders and always leaves with someone? asking for everyone 👀',
  'BLIND ITEM: a gorgeous regular at {place} says she "doesn\'t do mornings". we checked. nobody has seen her in daylight. ever.',
  'three people this week left {place} with the same tall, beautiful someone and all three say they "don\'t remember the rest". great date or??',
  'the hottest person at {place} last night had the coldest hands I\'ve ever touched. still thinking about it. not in a bad way.',
  'someone at {place} said "you look like you haven\'t eaten" and the way they smiled when they said it?? I\'m scared and intrigued'
]

/** A gossip post from one of the gossip pages. `heat` (0-5) lets stranger items in more often. */
export function gossipPost (heat = 0, rnd = Math.random) {
  const who = pick(CAST.filter(c => c.kind !== 'thirst'), rnd)
  const place = pick(PLACES, rnd)
  const strange = rnd() < 0.15 + heat * 0.07
  const text = pick(strange ? STRANGE_GOSSIP : GOSSIP, rnd).replaceAll('{place}', place)
  return { persona: { name: who.name, handle: who.handle }, text, photos: [], location: '', spicy: false }
}

// ------------------------------------------------------------------ blind items about a character

/**
 * A blind item about a player character: never names them, just enough
 * that the table knows. `hints` are short descriptions ("the new face in the
 * leather jacket"); the GM's own wording wins when given.
 */
const BLIND_ABOUT = [
  'BLIND ITEM: {hint} was spotted leaving {place} at 4 AM with someone they met an hour before. both looked happy. one looked pale. 👀',
  'BLIND ITEM: {hint} has been seen at {place} three nights running. never eats, never sits, never alone at closing. who is buying?',
  'BLIND ITEM: a certain {hint} turned down a very famous someone at {place} last night. in front of everyone. iconic or tragic?',
  'BLIND ITEM: {hint} and a mystery date disappeared into the elevator at {place} and the elevator stopped between floors for 40 minutes. maintenance says "no fault found" 😏',
  'BLIND ITEM: everyone wants to know who {hint} is. nobody knows where they live, where they work, or why they only come out after dark.',
  'BLIND ITEM: {hint} tipped $300 on a $12 drink at {place} and whispered something to the bartender. she\'s been smiling all week.'
]

const DEFAULT_HINTS = ['the new face in the leather jacket', 'a certain night owl with a famous stare', 'the gorgeous stranger nobody can place', 'a regular who never shows up in photos']

export function blindItem (hint = '', rnd = Math.random) {
  const who = pick(CAST.filter(c => c.kind === 'gossip'), rnd)
  const place = pick(PLACES, rnd)
  const h = String(hint ?? '').trim() || pick(DEFAULT_HINTS, rnd)
  const text = pick(BLIND_ABOUT, rnd).replaceAll('{hint}', h).replaceAll('{place}', place)
  return { persona: { name: who.name, handle: who.handle }, text, photos: [], location: '', spicy: false, blind: true }
}

// ------------------------------------------------------------------ thirsty crowd

/** Fan comments on a character's photo when After Dark comments are on. */
export const THIRSTY_LINES = [
  'excuse me?? 🥵', 'I need to sit down', 'ma\'am/sir this is a public app', 'the audacity of this post',
  'who gave you permission', 'unfollowing for my own health. jk. never', 'single?? asking for me',
  'I would let you ruin my life', 'this should be illegal in Nevada', 'drop the location. now.',
  'my heart rate just doubled', 'bite me 😩', 'you can\'t just POST this', 'praying for whoever you text back',
  'stop being this fine at 3 AM', 'the way I gasped', 'dangerous. I love it', 'saved. obviously.',
  'that look should come with a warning', '🥵🥵🥵', '😮‍💨', '🫦', '💋'
]

/** How often the After Dark cast posts on its own, in minutes between posts. */
export const AFTER_DARK_PACE = { off: 0, slow: 25, lively: 10 }

/** Next post time from now, with some wobble so it never feels scheduled. */
export function nextAfterDark (pace, now = Date.now(), rnd = Math.random) {
  const mins = AFTER_DARK_PACE[pace] ?? 0
  if (!mins) return null
  return now + Math.round(mins * (0.6 + rnd() * 0.8) * 60 * 1000)
}

/** Which kind of post comes next: mostly thirst traps, a fair share of gossip. */
export function afterDarkPost (heat = 0, rnd = Math.random) {
  return rnd() < 0.55 ? thirstTrap(rnd) : gossipPost(heat, rnd)
}
