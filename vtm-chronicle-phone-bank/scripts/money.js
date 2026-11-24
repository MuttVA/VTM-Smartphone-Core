/**
 * Mojave Mutual: the pure money rules. No Foundry calls in this file, so it can be tested in Node.
 *
 * Resources dots stand for net worth. Each dot sets a monthly income, a typical checking balance,
 * and (through the cost bands) the size of purchase that can go through without a roll.
 *
 * The house rule (Poorly's):
 *  - A purchase gets a cost rating from the bands. A roll is needed when the rating is at or above
 *    the character's Resources (and the rating is at least 1: under the first band never rolls).
 *  - The roll is Finance + Resources against Difficulty = cost rating + strain. Plain d10s, no Hunger:
 *    6+ is a success, each pair of 10s adds two more.
 *  - Fail: the purchase goes through, Resources drop by one (the Storyteller confirms), strain resets.
 *  - Succeed: Resources hold, strain goes up by one.
 */

export const DEFAULT_TABLE = {
  // One row per Resources dot, 0-5. Dollars are 2024 dollars.
  levels: [
    { income: 0, checking: 150 },
    { income: 2200, checking: 1500 },
    { income: 4500, checking: 6000 },
    { income: 8000, checking: 15000 },
    { income: 20000, checking: 60000 },
    { income: 100000, checking: 300000 }
  ],
  // The lowest price of cost rating 1, 2, 3, 4 and 5. Under the first is cost 0.
  bands: [100, 1000, 5000, 25000, 250000]
}

/** The in-app account name for each dot. Players see these, never the dots. */
export const TIERS = ['Basic Checking', 'Everyday Checking', 'Plus Checking', 'Premier Checking', 'Private Banking', 'Private Client']

/** What the dots stand for, as the "Savings & investments" line on the home screen. */
export const WEALTH_LINES = [
  'No linked accounts',
  'Linked savings',
  'Savings and a brokerage account',
  'Savings, brokerage and a home equity line',
  'Managed portfolio with a personal advisor',
  'Trusts and holdings, private banker on call'
]

/** Where a payday deposit says it came from. */
export const INCOME_SOURCES = ['Cash deposit', 'Payroll', 'Payroll direct deposit', 'Payroll direct deposit', 'Brokerage distribution', 'Trust distribution']

export const clampDots = (n) => Math.max(0, Math.min(5, Math.round(Number(n) || 0)))

/** A table read back from settings, with every missing or broken value replaced by the default. */
export function normalizeTable (raw) {
  const t = raw && typeof raw === 'object' ? raw : {}
  const levels = DEFAULT_TABLE.levels.map((def, i) => {
    const row = Array.isArray(t.levels) ? t.levels[i] : null
    const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : d)
    return { income: num(row?.income, def.income), checking: num(row?.checking, def.checking) }
  })
  let bands = Array.isArray(t.bands) && t.bands.length === 5 ? t.bands.map(Number) : DEFAULT_TABLE.bands.slice()
  if (bands.some((b, i) => !Number.isFinite(b) || b <= 0 || (i > 0 && b <= bands[i - 1]))) bands = DEFAULT_TABLE.bands.slice()
  return { levels, bands }
}

/** Cost rating 0-5 for a price. */
export function costRating (price, table = DEFAULT_TABLE) {
  const p = Math.abs(Number(price) || 0)
  let rating = 0
  for (const b of table.bands) if (p >= b) rating++
  return rating
}

/** The price at which a character with these dots starts needing a roll ("no roll below"). */
export function freeBelow (dots, table = DEFAULT_TABLE) {
  const d = clampDots(dots)
  return table.bands[Math.max(d, 1) - 1]
}

/** Does this purchase call for a Resources roll? */
export function needsRoll (price, dots, table = DEFAULT_TABLE) {
  const rating = costRating(price, table)
  return rating > 0 && rating >= clampDots(dots)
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
