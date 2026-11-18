/**
 * Nightfeed — what the city throws back at famous people.
 *
 * Pure helpers with no Foundry document access: invented brands and the
 * deals they offer, exposure events (the city noticing something it
 * shouldn't), the simulated crowd on a live stream, and how much a breach
 * on a big account costs. feed.js owns storage and decides when these fire.
 * All names here are original; no real brands, outlets or people.
 */

const rand = (min, max) => min + Math.random() * (max - min)
const randInt = (min, max) => Math.floor(rand(min, max + 1))
const pick = list => list[Math.floor(Math.random() * list.length)]

// ------------------------------------------------------------------ brand deals

const BRAND_A = ['Velour', 'Ashen', 'Nocturne', 'Lumen', 'Crimson Tide', 'Saltglass', 'Hollow Moon', 'Black Orchid', 'Neon Saint', 'Vesper', 'Low Tide', 'Ember & Oak', 'Gilded Fang', 'Ninth Hour', 'Silverline']
const BRAND_B = {
  drink: ['Cold Brew', 'Hard Seltzer', 'Espresso Bar', 'Mezcal', 'Energy'],
  fashion: ['Apparel', 'Eyewear', 'Atelier', 'Leather Co.', 'Streetwear'],
  beauty: ['Skincare', 'Cosmetics', 'Fragrance', 'Nail Studio'],
  nightlife: ['Rooftop', 'Lounge', 'Supper Club', 'Records'],
  tech: ['Audio', 'Ride Share', 'Phone Cases', 'Delivery']
}
const PRODUCT = {
  drink: ['their midnight blend', 'a new flavor drop', 'their launch-night pop-up'],
  fashion: ['the fall drop', 'a limited jacket', 'a pair of night-vision sunglasses (they swear)'],
  beauty: ['a "no-sun" glow serum', 'a pale-matte foundation line', 'a blood-red lipstick collection'],
  nightlife: ['opening weekend', 'their VIP list', 'a secret 3 AM set'],
  tech: ['noise-cancelling earbuds', 'a late-night ride promo code', 'a 24/7 delivery app']
}
const CATCHES = [
  'They want a photo at their launch party, Friday at 1 AM. Their photographer is very insistent on daylight-balanced flash.',
  'The contract asks for a short video, face visible, in front of a mirror.',
  'Their founder wants to meet you in person first. Dinner. At a restaurant with no back entrance.',
  'You have to post it before midnight tonight and tag their location.',
  'They want exclusivity: no other partnerships for a month, and a monthly check-in call.',
  'They are sending a gift box to your home address. They need the address.',
  'The shoot is a desert sunrise session out past the city limits. Call time is 5 AM, golden hour is the whole point.',
  'They want you to try the product on camera and describe the taste.',
  'Their marketing lead is a bit too curious: "everyone says you never seem to age, what is your secret?"',
  'The payment comes from an account in a name you recognize from somewhere you would rather forget.'
]

/** A brand offer for an account of this fame tier (2 Rising and up). */
export function planDeal (tier) {
  const kind = pick(Object.keys(BRAND_B))
  const brandName = `${pick(BRAND_A)} ${pick(BRAND_B[kind])}`
  const base = [0, 0, 400, 3000, 25000][Math.min(4, tier)] || 400
  const payout = Math.round(base * rand(0.7, 1.8) / 50) * 50
  return {
    id: Math.random().toString(36).slice(2, 12),
    brand: brandName,
    handle: brandName.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20),
    product: pick(PRODUCT[kind]),
    payout,
    catch: pick(CATCHES),
    status: 'open'
  }
}

export function dealPitch (deal, name) {
  return pick([
    `hi ${name}! huge fans of your page 🖤 we'd love to partner with you on ${deal.product}.`,
    `Hey ${name}, our team has been following your posts. Interested in a paid collab for ${deal.product}?`,
    `${name}!! we think your vibe is perfect for ${deal.product}. paid, obviously. interested?`
  ])
}

export const money = n => `$${Math.round(n).toLocaleString('en-US')}`

// ------------------------------------------------------------------ exposure events

/** Things the city notices. {who} is the target's @handle. */
export const EXPOSURE = {
  latenight: {
    hint: 'they are only ever seen out late at night, never in daylight',
    icon: 'fa-solid fa-camera',
    lines: [
      'ok why is {who} out at 4 AM AGAIN. every single night. do you sleep?? 📸',
      'spotted {who} outside the bodega at 4:12 AM looking like a magazine cover. nobody looks like that at 4 AM.',
      'third time this week i have seen {who} downtown after 3. never once in daylight. just saying 👀'
    ]
  },
  location: {
    hint: 'someone has worked out where they live or where they always go',
    icon: 'fa-solid fa-location-dot',
    lines: [
      'pretty sure {who} lives in that building on the corner, saw them go in twice. not dropping the address but 👀',
      'tracked down where {who} took their last pic. same parking garage every time. weird spot for a photo shoot',
      'if you want to meet {who}, the alley behind the club around 2 AM. you are welcome'
    ]
  },
  aging: {
    hint: 'someone found an old photo or memory where they look exactly the same, decades ago',
    icon: 'fa-solid fa-hourglass',
    lines: [
      'found an old photo from my aunt\'s wedding and {who} is IN IT. same face. that was decades ago?? what is the skincare',
      'my grandma swears {who} used to come into her diner in the 70s. looked at old pics. she is not wrong. explain',
      'side by side: {who} now vs a newspaper clipping from way back. same person. i am not ok'
    ]
  },
  scene: {
    hint: 'they were seen near a crime scene, an attack or a death',
    icon: 'fa-solid fa-triangle-exclamation',
    lines: [
      'was {who} at the place where the cops found that guy last night? i swear that was them leaving',
      'blurry but that is {who} in the background of the news footage. right before the lights went out',
      'nobody is talking about how {who} was the last person seen with him. just asking questions'
    ]
  },
  mirror: {
    hint: 'their reflection or photos come out wrong: missing, blurred or distorted',
    icon: 'fa-solid fa-mask',
    lines: [
      'why does {who} never show up properly in mirror selfies? something is off with the reflection every time',
      'zoom in on the window behind {who} in that last pic. where is their reflection. WHERE',
      'the photographer at the party said every shot of {who} came out blurry. every one. on a $4,000 camera'
    ]
  }
}

export function exposureText (type, handle) {
  const set = EXPOSURE[type] ?? EXPOSURE.latenight
  return pick(set.lines).replaceAll('{who}', `@${handle}`)
}

/** How many Masquerade heat steps marking a breach costs, by the author's fame tier. */
export function breachHeat (tier) {
  return tier >= 4 ? 3 : tier >= 3 ? 2 : 1
}

// ------------------------------------------------------------------ live streams

const LIVE_LINES = [
  'hiii from the east side 👋', 'omg you are live', 'where are you rn??', 'the lighting 😍',
  'say hi to me pls', 'first time catching you live!!', 'what are we drinking tonight', 'turn the music up',
  'is that downtown?', 'ok the vibes', 'everyone go follow', 'notification gang 🔔', 'i should be asleep',
  'who else is up this late', 'drop the playlist', 'you look different in person i bet', 'hi chat',
  'can you read my comment', 'love from the pool 💦', 'the city at night >>>', 'wait go back', 'lol',
  '🔥🔥', '🖤🖤🖤', '😭', '👀'
]
const LIVE_WEIRD = [
  'why is there no reflection in the window behind you', 'is someone standing behind you??',
  'your eyes just did something weird', 'the audio cut out for a sec and i heard growling',
  'how are you so pale under that light', 'did you just move REALLY fast'
]

/** One stranger's comment on a live stream. The higher the heat, the stranger chat gets. */
export function liveLine (heatLevel = 0) {
  return Math.random() < 0.04 + heatLevel * 0.025 ? pick(LIVE_WEIRD) : pick(LIVE_LINES)
}

/** Peak audience for a live stream, from the streamer's followers. */
export function liveAudience (followers, growth = 1) {
  return Math.max(3, Math.round((4 + followers * rand(0.006, 0.02)) * growth))
}

export { rand, randInt, pick }
