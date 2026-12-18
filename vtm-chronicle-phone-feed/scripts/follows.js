/**
 * Who an account follows (0.20.0). Pure, no Foundry.
 *
 * Nobody on real Twitter follows zero people. Every account gets a believable
 * following, worked out from a seed (its key), so it is the same on every
 * client and never needs saving:
 *  - a handful of the city's accounts that fit it (most people follow the
 *    local news and the scanner page; brands follow almost nobody), which
 *    count as real follows everywhere (the Follow button, the Following tab);
 *  - a number of everyday people from the city crowd, shown in the list as
 *    tappable faces, with the rest folded into "Plus N people".
 * The GM's setup note (crowdFollowing) still sets the number when it gives one.
 */

import { rng, hashString } from './crowd.js'

/** How likely an everyday person is to follow a city account of each voice. */
const PERSON_ODDS = {
  news: 0.55, scanner: 0.45, local: 0.2, foodie: 0.32, gymbro: 0.14, hustle: 0.1, tourist: 0.06,
  conspiracy: 0.08, racer: 0.16, chapel: 0.08, dj: 0.14, dealer: 0.18, influencer: 0.3, comedian: 0.34,
  bettor: 0.12, realtor: 0.05, wellness: 0.12, brand: 0.12, preacher: 0.04, afterdark: 0.12, gossip: 0.3, custom: 0.15
}

/** What city accounts of a voice follow among the others. */
const CITY_ODDS = {
  news: { news: 0.8, scanner: 0.85, local: 0.45, brand: 0.05, _: 0.06 },
  scanner: { news: 0.85, scanner: 0.7, local: 0.35, _: 0.03 },
  brand: { influencer: 0.4, brand: 0.05, news: 0.15, _: 0.03 },
  influencer: { influencer: 0.5, brand: 0.35, foodie: 0.3, wellness: 0.3, _: 0.1 },
  foodie: { foodie: 0.7, brand: 0.3, news: 0.3, influencer: 0.2, _: 0.08 },
  local: { news: 0.8, scanner: 0.6, local: 0.5, _: 0.06 },
  gossip: { afterdark: 0.5, influencer: 0.5, gossip: 0.5, news: 0.3, _: 0.12 },
  afterdark: { afterdark: 0.4, gossip: 0.5, dj: 0.3, influencer: 0.2, _: 0.06 }
}

const MAX_CITY = { person: 12, city: 9 }

/**
 * The city accounts an account follows, as `p_<handle>` keys.
 * @param {string} key - the following account's key
 * @param {Array} roster - city accounts ({handle, voice, active})
 * @param {string|null} voice - the following account's own voice, when it is a city account
 */
export function seededCityFollows (key, roster = [], voice = null) {
  if (!key) return []
  const r = rng(hashString(`follows:${key}`))
  const odds = voice ? (CITY_ODDS[voice] ?? { ...PERSON_ODDS, _: 0.08 }) : PERSON_ODDS
  const out = []
  for (const acc of roster) {
    if (!acc?.handle || acc.active === false) continue
    const k = `p_${acc.handle}`
    if (k === key) continue
    const p = (odds[acc.voice] ?? odds._ ?? PERSON_ODDS[acc.voice] ?? 0.1)
    if (r() < p) out.push(k)
  }
  const max = voice ? MAX_CITY.city : MAX_CITY.person
  // Keep it to a believable handful, the same handful every time.
  return out.length > max ? out.filter((_, i) => i < max) : out
}

/**
 * How many everyday people (beyond named accounts) an account follows.
 * @param {string} key
 * @param {{followers?: number, voice?: string|null, brand?: boolean}} info
 */
export function defaultCrowdFollowing (key, { followers = 0, voice = null, brand = false } = {}) {
  const r = rng(hashString(`following-count:${key}`))
  r()
  if (brand || voice === 'brand') return Math.round(6 + r() * 120)
  if (voice === 'news' || voice === 'scanner') return Math.round(90 + r() * 700)
  if (followers >= 100000) return Math.round(160 + r() * 1300)
  if (voice) return Math.round(120 + r() * 900)
  // An everyday person: mostly a few hundred, sometimes many more.
  return Math.round(Math.exp(4.3 + r() * 2.3))
}

/**
 * Which crowd members to show in a Following list (the same faces every time).
 * Bots and businesses are rarely followed back, so they are left out.
 * @returns {Array} crowd members
 */
export function crowdFollowSample (key, crowd = [], count = 0, max = 30) {
  const want = Math.max(0, Math.min(max, Math.round(count)))
  if (!want || !crowd.length) return []
  const pool = crowd.filter(m => m.persona !== 'bot' && m.persona !== 'business')
  if (!pool.length) return []
  const r = rng(hashString(`follow-sample:${key}`))
  const picked = new Set()
  const out = []
  for (let tries = 0; out.length < Math.min(want, pool.length) && tries < want * 6; tries++) {
    const m = pool[Math.floor(r() * pool.length)]
    if (picked.has(m.id)) continue
    picked.add(m.id)
    out.push(m)
  }
  return out
}
