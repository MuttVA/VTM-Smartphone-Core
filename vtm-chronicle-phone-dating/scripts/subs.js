/**
 * Bleedr 0.6 (Tinder look): Tinder Plus, Gold and Platinum, paid for for real.
 *
 * Buying charges the character's bank account through Bank `payBill` (Mojave Mutual; the lead GM's
 * client does the money). With Lifestyle on, the plan becomes a monthly "Subscription" bill (source
 * 'tinder') that renews on its own; a missed payment ends the plan. Without Lifestyle it simply stays
 * until cancelled. Stored on the character: flag `sub` = { tier, since, billId }.
 *
 * What each one does in the game:
 *   Plus      Rewind (free users can't)
 *   Gold      + Likes You shows who liked you (liking one back is an instant match), a free Boost each month
 *   Platinum  + Priority Likes (automatic profiles a bit keener, like a running Boost) and a note with a Super Like
 */

import { MODULE_ID, appName } from './store.js'

export const TIERS = {
  plus: { id: 'plus', label: 'Plus', price: 24.99, rank: 1, color: '#ff4458' },
  gold: { id: 'gold', label: 'Gold', price: 39.99, rank: 2, color: '#e9b949' },
  platinum: { id: 'platinum', label: 'Platinum', price: 49.99, rank: 3, color: '#d9dde3' }
}
export const BOOST_PRICE = 7.99

/** The feature lists, as the real paywall words them. rank = the lowest tier that has it. */
export const FEATURES = [
  { rank: 3, text: 'Message before matching', sub: 'Add a note to every Super Like' },
  { rank: 3, text: 'Priority Likes', sub: 'Your Likes are seen sooner' },
  { rank: 2, text: 'See Who Likes You', sub: 'Match with them instantly' },
  { rank: 2, text: 'Free Boost every month', sub: 'Be a top profile for 30 minutes' },
  { rank: 1, text: 'Unlimited Rewinds', sub: 'Go back and swipe again' },
  { rank: 1, text: 'Unlimited Likes', sub: 'Swipe right as much as you want' },
  { rank: 1, text: 'Passport™', sub: 'Match and chat anywhere' }
]

const bank = () => game.modules.get('vtm-chronicle-phone-bank')
const life = () => game.modules.get('vtm-chronicle-phone-lifestyle')
const bankApi = () => (bank()?.active ? bank().api : null)
const lifeApi = () => (life()?.active ? life().api : null)
export const brand = (tier) => `${appName()} ${TIERS[tier]?.label ?? ''}`.trim()

/** The character's plan, or null. A Lifestyle bill that has stopped being paid ends it. */
export function subOf (actor) {
  const s = actor?.getFlag?.(MODULE_ID, 'sub')
  if (!s || !TIERS[s.tier]) return null
  const L = lifeApi()
  if (L?.plan && s.billId) {
    try {
      const bill = L.plan(actor)?.bills?.find(b => b.id === s.billId)
      if (!bill || bill.missed > 0 || bill.paused) return null
    } catch { /* keep it */ }
  }
  return s
}
export const tierRank = (actor) => TIERS[subOf(actor)?.tier]?.rank ?? 0
export const has = (actor, rank) => tierRank(actor) >= rank

/** The day key Lifestyle uses (in-game when the Calendar runs), else today's real date. */
const today = () => { try { return lifeApi()?.today?.() ?? new Date().toISOString().slice(0, 10) } catch { return new Date().toISOString().slice(0, 10) } }
export const monthKey = () => String(today()).slice(0, 7)

async function charge (actor, payee, amount, meta) {
  const B = bankApi()
  if (!B?.payBill) return { status: 'nobank' }
  try { return await B.payBill({ actorId: actor.id, payee, amount, meta, from: 'checking' }) } catch (err) { console.warn(`${MODULE_ID} | payment failed`, err); return { status: 'error' } }
}

/**
 * Buy (or switch to) a plan. Returns the bank's status: paid | covered | declined | offline | nobank | error.
 * Switching charges the new plan's full month, like the real store.
 */
export async function subscribe (actor, tierId) {
  const T = TIERS[tierId]
  if (!T || !actor) return { status: 'error' }
  const res = await charge(actor, appName(), T.price, `${brand(tierId)} · 1 month`)
  if (!['paid', 'covered'].includes(res?.status)) return res
  const old = actor.getFlag(MODULE_ID, 'sub')
  const L = lifeApi()
  let billId = null
  if (L?.addBill) {
    try {
      if (old?.billId) await L.removeBill?.(actor, old.billId)
      const day = Number(String(today()).slice(8, 10)) || 1
      const bill = await L.addBill(actor, { kind: 'subscription', name: brand(tierId), payee: appName(), amount: T.price, every: 'month', day, autopay: true, from: 'checking', locked: true, source: 'tinder', note: `${brand(tierId)}: cancel in the app` })
      billId = bill?.id ?? null
    } catch (err) { console.warn(`${MODULE_ID} | couldn't add the monthly bill`, err) }
  }
  await actor.update({ [`flags.${MODULE_ID}.sub`]: { tier: tierId, since: Date.now(), billId } })
  return res
}

export async function cancel (actor) {
  const s = actor?.getFlag?.(MODULE_ID, 'sub')
  if (s?.billId) { try { await lifeApi()?.removeBill?.(actor, s.billId) } catch { /* fine */ } }
  await actor.update({ [`flags.${MODULE_ID}.-=sub`]: null })
}

/** Gold and Platinum get one Boost a chronicle month on the house. */
export const freeBoostLeft = (actor) => has(actor, 2) && actor?.getFlag?.(MODULE_ID, 'freeBoost') !== monthKey()

/** Pay for a Boost (or use the free one). Returns paid | covered | free | declined | offline | nobank | error. */
export async function payForBoost (actor) {
  if (freeBoostLeft(actor)) {
    await actor.update({ [`flags.${MODULE_ID}.freeBoost`]: monthKey() })
    return { status: 'free' }
  }
  return charge(actor, appName(), BOOST_PRICE, 'Boost')
}

/** What to tell the player after a payment that didn't go through. */
export function failWords (res) {
  if (res?.status === 'declined') return res.reason === 'frozen' ? 'Your card was declined. The account is frozen.' : 'Your card was declined.'
  if (res?.status === 'offline') return 'Payment couldn\'t go through right now. Try again when your Storyteller is online.'
  if (res?.status === 'nobank') return 'Add a card first: the bank app isn\'t set up in this chronicle.'
  return 'Something went wrong with the payment.'
}
