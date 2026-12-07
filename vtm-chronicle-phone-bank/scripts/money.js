/**
 * Mojave Mutual: the pure money rules. No Foundry calls in this file, so it can be tested in Node.
 *
 * Resources dots stand for net worth. Each dot sets a monthly income, a typical checking balance,
 * and (through "no roll below") the size of purchase that can go through without a roll.
 *
 * The house rule (Poorly's):
 *  - A roll is needed when the price is at or above the "no roll below" for the character's dots.
 *    The purchase's cost rating is the highest dot level whose "no roll below" the price reaches.
 *  - The roll is Finance + Resources against Difficulty = cost rating + strain. Plain d10s, no Hunger:
 *    6+ is a success, each pair of 10s adds two more.
 *  - Fail: the purchase goes through, Resources drop by one (the Storyteller confirms), strain resets.
 *  - Succeed: Resources hold, strain goes up by one.
 */

export const DEFAULT_TABLE = {
  // One row per Resources dot, 0-5, all editable by the Storyteller. Dollars are 2024 dollars.
  //  netWorth     what the dots stand for (Storyteller-only text)
  //  income       monthly payday deposit
  //  checking     the checking balance a new account starts with
  //  savings      the savings balance a new account starts with (0.2.0)
  //  noRollBelow  purchases under this go through with no roll at this many dots
  levels: [
    { netWorth: 'under $1,000', income: 0, checking: 150, savings: 0, noRollBelow: 100 },
    { netWorth: '$1,000 to $20,000', income: 2200, checking: 1500, savings: 3000, noRollBelow: 100 },
    { netWorth: '$20,000 to $100,000', income: 4500, checking: 6000, savings: 15000, noRollBelow: 1000 },
    { netWorth: '$100,000 to $400,000', income: 8000, checking: 15000, savings: 50000, noRollBelow: 5000 },
    { netWorth: '$400,000 to $2 million', income: 20000, checking: 60000, savings: 200000, noRollBelow: 25000 },
    { netWorth: '$2 million and up', income: 100000, checking: 300000, savings: 1000000, noRollBelow: 250000 }
  ]
}

/** The bank account name for each dot (the ledger's names are in words.js). */
export const TIERS = ['Basic Checking', 'Everyday Checking', 'Plus Checking', 'Premier Checking', 'Private Banking', 'Private Client']

export const clampDots = (n) => Math.max(0, Math.min(5, Math.round(Number(n) || 0)))

/** A table read back from settings, with every missing or broken value replaced by the default. Reads the 0.1.0 shape ({ bands }) too. */
export function normalizeTable (raw) {
  const t = raw && typeof raw === 'object' ? raw : {}
  const oldBands = Array.isArray(t.bands) && t.bands.length === 5 ? t.bands : null
  const num = (v, d) => (v !== '' && v != null && Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : d)
  const levels = DEFAULT_TABLE.levels.map((def, i) => {
    const row = Array.isArray(t.levels) ? (t.levels[i] ?? {}) : {}
    const fromBands = oldBands ? oldBands[Math.max(i, 1) - 1] : undefined
    return {
      netWorth: typeof row.netWorth === 'string' && row.netWorth.trim() ? row.netWorth.trim().slice(0, 60) : def.netWorth,
      income: num(row.income, def.income),
      checking: num(row.checking, def.checking),
      savings: num(row.savings, def.savings),
      noRollBelow: Math.max(1, num(row.noRollBelow ?? fromBands, def.noRollBelow))
    }
  })
  return { levels }
}

/**
 * Cost rating 0-5 for a price: the highest Resources level whose "no roll below" the price reaches.
 * So with the default table a $6,000 purchase is cost 3 (it reaches 3 dots' $5,000 but not 4 dots' $25,000).
 */
export function costRating (price, table = DEFAULT_TABLE) {
  const p = Math.abs(Number(price) || 0)
  let rating = 0
  for (let d = 1; d <= 5; d++) if (p >= table.levels[d].noRollBelow) rating = d
  return rating
}

/** The price at which a character with these dots starts needing a roll. */
export function freeBelow (dots, table = DEFAULT_TABLE) {
  return table.levels[clampDots(dots)].noRollBelow
}

/** Does this purchase call for a Resources roll? (At or above the character's own "no roll below".) */
export function needsRoll (price, dots, table = DEFAULT_TABLE) {
  return Math.abs(Number(price) || 0) >= freeBelow(dots, table)
}

export function rollSpec ({ price, dots, finance, strain }, table = DEFAULT_TABLE) {
  const rating = costRating(price, table)
  const pool = Math.max(1, (Number(finance) || 0) + clampDots(dots))
  const difficulty = rating + Math.max(0, Number(strain) || 0)
  return { rating, pool, difficulty }
}

/** V5 successes: 6+ counts, and each pair of 10s is worth two extra (a critical). */
export function countSuccesses (values) {
  const v = values.map(Number)
  const tens = v.filter(x => x === 10).length
  return v.filter(x => x >= 6).length + Math.floor(tens / 2) * 2
}

/** What a roll result does to the account. */
export function rollOutcome ({ successes, difficulty, strain, dots }) {
  const ok = successes >= difficulty
  return {
    ok,
    strain: ok ? (Number(strain) || 0) + 1 : 0,
    lowerDot: !ok && clampDots(dots) > 0
  }
}

/** How much to move from savings so a purchase can clear, or 0 when checking already covers it. Rounded up to the next $100, plus a small cushion. */
export function coverAmount (price, balance) {
  const short = Number(price) - Number(balance)
  if (short <= 0) return 0
  return Math.ceil((short + 250) / 100) * 100
}

/**
 * Where the money for a short checking balance comes from (0.2.0). Savings first, all of it if need be;
 * whatever savings can't cover is sold out of investments (the net worth the Resources dots stand for),
 * rounded up to the next $100. At 0 dots there are no investments, so `ok` is false and the payment is declined.
 */
export function coverPlan (price, checking, savings, dots) {
  const need = coverAmount(price, checking)
  if (need <= 0) return { ok: true, fromSavings: 0, fromInvest: 0 }
  const have = Math.max(0, Math.floor((Number(savings) || 0) * 100) / 100)
  if (have >= need) return { ok: true, fromSavings: need, fromInvest: 0 }
  const short = Number(price) - Number(checking) - have
  if (clampDots(dots) === 0) return { ok: false, fromSavings: 0, fromInvest: 0 }
  return { ok: true, fromSavings: have, fromInvest: Math.ceil((short + 250) / 100) * 100 }
}

/** The "Spending insight" line a player sees for their strain, or '' for none. */
export function insightText (strain) {
  const s = Number(strain) || 0
  if (s <= 0) return ''
  if (s === 1) return "You're spending a little more than usual this month."
  if (s === 2) return "You've spent noticeably more than usual this month."
  return 'Your spending is well above your usual. A banker can help you review your budget.'
}

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const USD0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

export const money = (n) => USD.format(Number(n) || 0)
export const money0 = (n) => USD0.format(Number(n) || 0)
export const signedMoney = (n) => (Number(n) > 0 ? '+' : Number(n) < 0 ? '−' : '') + USD.format(Math.abs(Number(n) || 0))

/** Parse a typed amount like "$1,200.50" or "1200". Returns a positive number of cents-rounded dollars, or NaN. */
export function parseAmount (text) {
  const n = Number(String(text ?? '').replace(/[$,\s]/g, ''))
  if (!Number.isFinite(n) || n <= 0) return NaN
  return Math.round(n * 100) / 100
}
