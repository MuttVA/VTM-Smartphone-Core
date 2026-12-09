// Phone: Bank 0.1.0-0.3.0 ("Mojave Mutual"): the money rules, plus the account ops run against a mocked Foundry as the GM.
//   node tests/bank-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const M = await import('../vtm-chronicle-phone-bank/scripts/money.js')

// --- cost ratings and when a roll is needed (at or above Resources)
ok(M.costRating(99) === 0 && M.costRating(100) === 1 && M.costRating(999) === 1, 'cost 0/1 boundary at $100')
ok(M.costRating(1000) === 2 && M.costRating(4999) === 2 && M.costRating(5000) === 3, 'cost 2/3 at $1k/$5k')
ok(M.costRating(25000) === 4 && M.costRating(249999) === 4 && M.costRating(250000) === 5 && M.costRating(9e9) === 5, 'cost 4/5 at $25k/$250k')
ok(!M.needsRoll(50, 0), 'under $100 never rolls, even at 0 dots')
ok(M.needsRoll(120, 1), 'Resources 1 rolls on a $120 dinner (at or above)')
ok(!M.needsRoll(999, 2) && M.needsRoll(1000, 2), 'Resources 2 free below $1,000')
ok(!M.needsRoll(249999, 5) && M.needsRoll(250000, 5), 'Resources 5 only rolls at $250k+')
ok(M.freeBelow(0) === 100 && M.freeBelow(1) === 100 && M.freeBelow(2) === 1000 && M.freeBelow(5) === 250000, 'no-roll-below per dot')

// --- the roll
const spec = M.rollSpec({ price: 18500, dots: 2, finance: 2, strain: 1 })
ok(spec.rating === 3 && spec.pool === 4 && spec.difficulty === 4, 'pool Finance + Resources, Difficulty cost + strain')
ok(M.rollSpec({ price: 500, dots: 0, finance: 0, strain: 0 }).pool === 1, 'pool is never below one die')
ok(M.countSuccesses([1, 5, 6, 9]) === 2, '6+ counts')
ok(M.countSuccesses([10, 10, 3]) === 4, 'a pair of 10s is a critical (+2)')
ok(M.countSuccesses([10, 10, 10]) === 5, 'three 10s: one pair')
let o = M.rollOutcome({ successes: 4, difficulty: 4, strain: 1, dots: 2 })
ok(o.ok && o.strain === 2 && !o.lowerDot, 'success: strain +1, keep the dot')
o = M.rollOutcome({ successes: 1, difficulty: 4, strain: 3, dots: 2 })
ok(!o.ok && o.strain === 0 && o.lowerDot, 'failure: strain resets, a dot to lower')
ok(!M.rollOutcome({ successes: 0, difficulty: 1, strain: 0, dots: 0 }).lowerDot, 'nothing to lower at 0 dots')

// --- money helpers
ok(M.coverAmount(500, 800) === 0, 'no cover when checking has it')
ok(M.coverAmount(1000, 800) === 500, 'cover rounds up with a cushion')
ok(M.parseAmount('$1,200.50') === 1200.5 && Number.isNaN(M.parseAmount('abc')) && Number.isNaN(M.parseAmount('-5')), 'parseAmount')
ok(M.money(1234.5) === '$1,234.50' && M.signedMoney(-20) === '−$20.00' && M.signedMoney(5) === '+$5.00', 'formatting')
ok(M.insightText(0) === '' && /little more/.test(M.insightText(1)) && /well above/.test(M.insightText(5)), 'spending insight wording')
ok(M.TIERS.length === 6 && M.TIERS[5] === 'Private Client', 'six account names')

// --- normalizeTable and an edited table
const bad = M.normalizeTable({ levels: [{ income: -5, checking: 'x', noRollBelow: 0, netWorth: '' }] })
ok(bad.levels[0].income === 0 && bad.levels[0].checking === 150 && bad.levels[0].noRollBelow === 1 && bad.levels[0].netWorth === 'under $1,000', 'broken row falls back to defaults')
const old = M.normalizeTable({ levels: [], bands: [50, 500, 5000, 50000, 500000] })
ok(old.levels[1].noRollBelow === 50 && old.levels[2].noRollBelow === 500 && old.levels[5].noRollBelow === 500000, '0.1.0 bands read as no-roll-below')
const mine = M.normalizeTable({ levels: [{}, { netWorth: 'scraping by', income: 3000, noRollBelow: 300 }, { noRollBelow: 2000 }] })
ok(mine.levels[1].income === 3000 && mine.levels[1].netWorth === 'scraping by' && mine.levels[4].income === 20000, 'custom values kept, rest default')
ok(!M.needsRoll(299, 1, mine) && M.needsRoll(300, 1, mine) && !M.needsRoll(1999, 2, mine) && M.needsRoll(2000, 2, mine), 'edited no-roll-below drives the roll')
ok(M.costRating(2500, mine) === 2 && M.costRating(299, mine) === 0 && M.costRating(6000, mine) === 3, 'cost rating follows the edited table')

// --- the ops, against a mocked Foundry (this client is the GM)
const settings = new Map([['bankName', 'Mojave Mutual'], ['rollTrigger', 'auto'], ['largeThreshold', 10000], ['moneyTable', null]])
const wire = []
const notes = []
function makeActor (id, name, dots, finance, owned = true) {
  const flags = {}
  const items = [{ type: 'feature', name: 'Resources', system: { featuretype: 'background', points: dots }, async update (u) { this.system.points = u['system.points'] } }]
  return {
    id, name, hasPlayerOwner: owned, items, system: { skills: { finance: { value: finance } } },
    getFlag: (m, k) => flags[m]?.[k], setFlag: async (m, k, v) => { flags[m] = flags[m] || {}; flags[m][k] = structuredClone(v) },
    testUserPermission: (u) => owned && u.id === 'p1'
  }
}
const nadia = makeActor('a1', 'Nadia Reyes', 2, 2)
const marisol = makeActor('a2', 'Marisol V.', 4, 1)
const broke = makeActor('a3', 'Static', 0, 1)
const actors = [nadia, marisol, broke]
globalThis.foundry = { utils: { randomID: () => Math.random().toString(36).slice(2, 12), deepClone: (x) => structuredClone(x) } }
globalThis.game = {
  user: { id: 'gm', isGM: true },
  users: Object.assign([{ id: 'gm', isGM: true }, { id: 'p1', isGM: false }], { activeGM: { id: 'gm' } }),
  actors: { get: (id) => actors.find(a => a.id === id), contents: actors },
  settings: { get: (m, k) => settings.get(k) },
  modules: { get: (id) => id === 'vtm-chronicle-core' ? { api: { wire: { emit: (type, d) => wire.push({ type, ...d }) } } } : null }
}
const S = await import('../vtm-chronicle-phone-bank/scripts/store.js')
S.setPhone({ pushNotification: async (n, user) => notes.push({ ...n, user: user.id }) })

ok(S.resourcesDots(nadia) === 2 && S.financeDots(nadia) === 2, 'reads Resources and Finance off the sheet')
ok(S.getAccount(nadia).balance === 6000 && !S.hasAccount(nadia), 'fresh account seeded from the table, not saved')

let r = await S.request('purchase', { actorId: 'a1', merchant: 'Suite upgrade', amount: 380 })
ok(r.status === 'paid' && S.getAccount(nadia).balance === 5620, 'small purchase posts with no roll')
ok(wire.some(w => w.type === 'bank.purchase'), 'purchase on the wire')

r = await S.request('purchase', { actorId: 'a1', merchant: 'Valley Auto Sales', amount: 18500, roll: { pool: 4, difficulty: 3, values: [6, 7, 8, 2], successes: 3 } })
let acct = S.getAccount(nadia)
ok(r.status === 'covered' && acct.tx[1].name === 'Transfer from Savings' && acct.balance >= 0, 'big buy covered from savings first')
ok(acct.strain === 1 && !acct.lowerAsk, 'successful roll adds strain')
ok(wire.some(w => w.type === 'bank.large'), 'large money move on the wire')

r = await S.request('purchase', { actorId: 'a1', merchant: 'Skyline Residences', amount: 140000, roll: { pool: 4, difficulty: 5, values: [1, 2, 6, 3], successes: 1 } })
acct = S.getAccount(nadia)
ok(acct.strain === 0 && acct.lowerAsk?.from === 2 && acct.lowerAsk?.to === 1, 'failed roll resets strain and asks the Storyteller')
await S.request('stLower', { actorId: 'a1', confirm: true })
ok(S.resourcesDots(nadia) === 1 && !S.getAccount(nadia).lowerAsk, 'one click lowers Resources on the sheet')
ok(notes.some(n => /changed to Everyday Checking/.test(n.body)), 'player gets the bank letter')

// Storyteller-prompts mode
settings.set('rollTrigger', 'gm')
r = await S.request('purchase', { actorId: 'a2', merchant: 'Penthouse deposit', amount: 300000 })
ok(r.status === 'pending' && S.getAccount(marisol).pending.length === 1, 'needs-a-roll buy waits as pending')
const pid = r.pendingId
await S.request('stPrompt', { actorId: 'a2', pendingId: pid })
ok(S.getAccount(marisol).pending[0].status === 'prompted', 'Storyteller prompts the roll')
r = await S.request('purchase', { actorId: 'a2', merchant: 'Penthouse deposit', amount: 300000, pendingId: pid, roll: { pool: 5, difficulty: 5, values: [6, 6, 6, 6, 6], successes: 5 } })
ok(S.getAccount(marisol).pending.length === 0 && S.getAccount(marisol).strain === 1, 'verified payment clears pending')
r = await S.request('purchase', { actorId: 'a2', merchant: 'Bribe', amount: 30000 })
await S.request('stDecline', { actorId: 'a2', pendingId: r.pendingId })
ok(S.getAccount(marisol).tx[0].kind === 'declined', 'Storyteller can decline')

// transfers, broke, frozen, payday
const before = S.getAccount(marisol).balance
r = await S.request('transfer', { fromId: 'a2', toId: 'a3', amount: 200, memo: 'for the ride' })
ok(r.status === 'paid' && S.getAccount(broke).balance === 350 && S.getAccount(marisol).balance === before - 200, 'transfer moves money both ways')
ok(notes.some(n => /sent you \$200\.00/.test(n.body)), 'recipient notified')
r = await S.request('purchase', { actorId: 'a3', merchant: 'Diner', amount: 80 })
r = await S.request('transfer', { fromId: 'a3', toId: 'a1', amount: 5000 })
ok(r.status === 'declined', 'no savings at 0 dots: declined')
await S.request('stFreeze', { actorId: 'a1', frozen: true })
r = await S.request('purchase', { actorId: 'a1', merchant: 'Gas', amount: 40 })
ok(r.status === 'declined', 'restricted account declines')
await S.request('stFreeze', { actorId: 'a1', frozen: false })
const b1 = S.getAccount(nadia).balance
await S.request('payday', { actorIds: ['a1', 'a3'] })
ok(S.getAccount(nadia).balance === b1 + 2200, 'payday pays the income for the current dots')
ok(S.getAccount(broke).tx[0].name !== 'Cash deposit', 'no payday at 0 dots')
// 0.4.2: the Storyteller's own pay amount
await S.request('stPay', { actorId: 'a1', pay: 3500 })
ok(S.payOf(nadia) === 3500, 'own pay amount set')
let b2 = S.getAccount(nadia).balance
await S.request('payday', { actorIds: ['a1'] })
ok(S.getAccount(nadia).balance === b2 + 3500, 'payday pays the set amount')
await S.request('stPay', { actorId: 'a1', pay: 0 })
b2 = S.getAccount(nadia).balance
await S.request('payday', { actorIds: ['a1'] })
ok(S.getAccount(nadia).balance === b2, 'pay 0: nothing paid')
await S.request('stPay', { actorId: 'a1', pay: null })
ok(S.payOf(nadia) === 2200 && S.getAccount(nadia).pay === null, 'empty pay: back to the money table')
await S.request('stPost', { actorId: 'a1', kind: 'charge', name: 'Room 1412', amount: 1180, meta: 'Debit card · 4:02 AM' })
ok(S.getAccount(nadia).tx[0].name === 'Room 1412', 'Storyteller posts a charge')

// ledger style
const W = await import('../vtm-chronicle-phone-bank/scripts/words.js')
ok(S.styleOf(nadia) === 'bank', 'bank by default')
settings.set('defaultStyle', 'ledger')
ok(S.styleOf(nadia) === 'ledger', 'world default flips every character without their own style')
settings.set('defaultStyle', 'bank')
await S.request('stStyle', { actorId: 'a2', style: 'ledger' })
ok(S.styleOf(marisol) === 'ledger' && S.styleOf(nadia) === 'bank', 'per-character style')
settings.set('rollTrigger', 'auto')
const wireBefore = wire.length
await S.request('purchase', { actorId: 'a2', merchant: 'Card game', amount: 50000, roll: { successes: 9, difficulty: 4 } })
const ledgerWire = wire.slice(wireBefore)
ok(!ledgerWire.some(w => w.type === 'bank.large') && ledgerWire.some(w => w.type === 'bank.purchase' && w.data?.cash), 'ledger cash leaves no paper trail')
ok(S.getAccount(marisol).tx[0].meta === 'Cash', 'ledger entries say Cash')
await S.request('transfer', { fromId: 'a1', toId: 'a2', amount: 300, memo: 'chips' })
ok(S.getAccount(marisol).tx[0].meta.startsWith('Got') && S.getAccount(nadia).tx[0].meta.startsWith('Sent'), 'each side words it in their own style')
ok(notes.some(n => n.title === 'Ledger' && /handed you/.test(n.body)), 'ledger notifications')
ok(W.TIER_NAMES.ledger.length === 6 && W.RESERVE_LINES.ledger.length === 6 && W.INCOME_SOURCES.ledger.length === 6, 'ledger word lists complete')
for (const k of Object.keys(W.WORDS.bank)) ok(k in W.WORDS.ledger, `ledger has "${k}"`)

// --- 0.2.0: Checking and Savings
ok(M.coverPlan(500, 800, 1000, 2).fromSavings === 0, 'no cover needed: nothing from savings')
let cp = M.coverPlan(1000, 800, 5000, 2)
ok(cp.ok && cp.fromSavings === 500 && cp.fromInvest === 0, 'short checking drawn from savings first')
cp = M.coverPlan(10000, 800, 2000, 2)
ok(cp.ok && cp.fromSavings === 2000 && cp.fromInvest === 7500, 'savings emptied, the rest sold from investments')
ok(!M.coverPlan(10000, 800, 2000, 0).ok && M.coverPlan(1000, 800, 2000, 0).ok, 'at 0 dots only savings can cover')
ok(M.DEFAULT_TABLE.levels.every(l => Number.isFinite(l.savings)) && M.normalizeTable({ levels: [{}, { savings: 'x' }] }).levels[1].savings === 3000, 'table has starting savings')
const saver = makeActor('a4', 'Jo Saver', 1, 1)
actors.push(saver)
let sa = S.getAccount(saver)
ok(sa.balance === 1500 && sa.savings === 3000 && sa.savingsLast4 !== sa.last4, 'new account: checking and savings from the table')
r = await S.request('move', { actorId: 'a4', to: 'savings', amount: 500 })
sa = S.getAccount(saver)
ok(r.status === 'ok' && sa.balance === 1000 && sa.savings === 3500, 'move checking -> savings')
ok(sa.tx[0].acct === 'savings' && sa.tx[0].amount === 500 && !sa.tx[1].acct && sa.tx[1].amount === -500, 'move writes both sides')
r = await S.request('move', { actorId: 'a4', to: 'checking', amount: 9999 })
ok(r.status === 'declined' && r.reason === 'short' && S.getAccount(saver).savings === 3500, 'cannot move more than savings holds')
r = await S.request('move', { actorId: 'a4', to: 'checking', amount: 0 })
ok(r.status === 'error', 'zero move refused')
r = await S.request('purchase', { actorId: 'a4', merchant: 'Rent', amount: 1800, roll: { successes: 5, difficulty: 2 } })
sa = S.getAccount(saver)
ok(r.status === 'covered' && sa.savings < 3500 && sa.savings >= 0 && sa.balance >= 0, 'purchase past checking pulls from real savings')
ok(sa.tx.some(t => t.acct === 'savings' && t.name === 'Transfer to Checking'), 'savings shows the transfer out')
const sBefore = sa.savings
r = await S.request('purchase', { actorId: 'a4', merchant: 'Used car', amount: 9000, roll: { successes: 5, difficulty: 2 } })
sa = S.getAccount(saver)
ok(r.status === 'covered' && sa.savings === 0 && sa.tx.some(t => t.name === 'Transfer from Investments') && sBefore > 0, 'savings runs dry, investments cover the rest')
await S.request('stPost', { actorId: 'a4', kind: 'deposit', name: 'Inheritance', amount: 2500, account: 'savings' })
ok(S.getAccount(saver).savings === 2500 && S.getAccount(saver).tx[0].acct === 'savings', 'Storyteller deposit into savings')
await S.request('stSetBalance', { actorId: 'a4', balance: 100, savings: 42 })
ok(S.getAccount(saver).balance === 100 && S.getAccount(saver).savings === 42, 'Storyteller sets both balances')
await S.request('stReseed', { actorId: 'a4' })
ok(S.getAccount(saver).balance === 1500 && S.getAccount(saver).savings === 3000, 'reset to Resources resets both')
await S.request('stFreeze', { actorId: 'a4', frozen: true })
ok((await S.request('move', { actorId: 'a4', to: 'savings', amount: 10 })).status === 'declined', 'restricted account cannot move money')
await S.request('stFreeze', { actorId: 'a4', frozen: false })
// an account saved before 0.2.0 has no savings field: it gets the table's savings for its dots
const legacy = makeActor('a5', 'Old Timer', 3, 1)
actors.push(legacy)
await legacy.setFlag('vtm-chronicle-phone-bank', 'account', { balance: 777, strain: 0, tx: [{ id: 'x', at: 1, name: 'Transfer from Savings', amount: 100, kind: 'in', meta: '' }] })
ok(S.getAccount(legacy).savings === 50000 && S.getAccount(legacy).balance === 777, 'old account gets starting savings')
await S.request('move', { actorId: 'a5', to: 'checking', amount: 1000 })
ok(legacy.getFlag('vtm-chronicle-phone-bank', 'account').savings === 49000, 'and keeps it once saved')
// losing a dot sweeps excess savings into investments
await legacy.setFlag('vtm-chronicle-phone-bank', 'account', { ...legacy.getFlag('vtm-chronicle-phone-bank', 'account'), savings: 900000, lowerAsk: { from: 3, to: 2 } })
await S.request('stLower', { actorId: 'a5', confirm: true })
ok(S.getAccount(legacy).savings === 30000 && S.getAccount(legacy).tx[0].name === 'Transfer to Investments', 'lost dot ties up excess savings')
ok(W.SAVINGS_NAMES.bank.length === 6 && W.SAVINGS_NAMES.ledger.length === 6, 'savings names per dot')

// --- 0.3.0: physical cash
const walleted = makeActor('a6', 'Rico Cash', 2, 1)
actors.push(walleted)
ok(S.getAccount(walleted).cash === 0, 'wallet starts empty')
r = await S.request('cash', { actorId: 'a6', action: 'got', amount: 800, note: 'Card game winnings' })
let wa = S.getAccount(walleted)
ok(r.status === 'ok' && wa.cash === 800 && wa.tx[0].acct === 'cash' && wa.tx[0].name === 'Card game winnings', 'record cash in')
ok(wire.some(w => w.type === 'bank.cash' && w.data?.amount === 800), 'cash in on the wire')
r = await S.request('cash', { actorId: 'a6', action: 'spent', amount: 50, note: 'Cab' })
ok(r.status === 'ok' && S.getAccount(walleted).cash === 750, 'spend cash')
ok((await S.request('cash', { actorId: 'a6', action: 'spent', amount: 5000 })).reason === 'short', 'cannot spend cash you do not have')
const chk = S.getAccount(walleted).balance
r = await S.request('cash', { actorId: 'a6', action: 'deposit', amount: 500, account: 'checking' })
wa = S.getAccount(walleted)
ok(r.status === 'ok' && wa.cash === 250 && wa.balance === chk + 500 && wa.tx[0].name === 'Cash deposit' && !wa.tx[0].acct, 'deposit cash to checking')
const sav = wa.savings
await S.request('cash', { actorId: 'a6', action: 'deposit', amount: 250, account: 'savings' })
wa = S.getAccount(walleted)
ok(wa.cash === 0 && wa.savings === sav + 250 && wa.tx[0].acct === 'savings', 'deposit cash to savings')
await S.request('cash', { actorId: 'a6', action: 'withdraw', amount: 200 })
wa = S.getAccount(walleted)
ok(wa.cash === 200 && wa.balance === chk + 300 && wa.tx[0].acct === 'cash' && wa.tx[1].name === 'ATM withdrawal', 'ATM withdrawal into the wallet')
ok((await S.request('cash', { actorId: 'a6', action: 'withdraw', amount: 1e7 })).reason === 'short', 'ATM cannot overdraw')
const wl = wire.length
await S.request('cash', { actorId: 'a6', action: 'got', amount: 20000 })
await S.request('cash', { actorId: 'a6', action: 'deposit', amount: 20000 })
ok(wire.slice(wl).some(w => w.type === 'bank.large'), 'big cash deposit leaves a paper trail')
await S.request('stFreeze', { actorId: 'a6', frozen: true })
ok((await S.request('cash', { actorId: 'a6', action: 'deposit', amount: 10 })).status === 'declined' && (await S.request('cash', { actorId: 'a6', action: 'got', amount: 10 })).status === 'ok', 'restricted: no deposits, but cash still comes in')
await S.request('stFreeze', { actorId: 'a6', frozen: false })
await S.request('stPost', { actorId: 'a6', kind: 'deposit', name: 'Envelope', amount: 90, account: 'cash' })
ok(S.getAccount(walleted).cash === 300 && S.getAccount(walleted).tx[0].acct === 'cash', 'Storyteller hands over cash')
await S.request('stSetBalance', { actorId: 'a6', cash: 5 })
ok(S.getAccount(walleted).cash === 5, 'Storyteller sets the wallet')
// ledger: cash on hand is the cash
const lb = S.getAccount(marisol).balance
await S.request('cash', { actorId: 'a2', action: 'got', amount: 100, note: 'Shakedown' })
ok(S.getAccount(marisol).balance === lb + 100 && !S.getAccount(marisol).tx[0].acct, 'ledger: cash in goes to cash on hand')
ok((await S.request('cash', { actorId: 'a2', action: 'deposit', amount: 10 })).status === 'error', 'ledger has no bank deposits')

// --- 0.4.0 bills (Lifestyle autopay)
const biller = makeActor('a7', 'Renter', 1, 0)
actors.push(biller)
await S.request('stSetBalance', { actorId: 'a7', balance: 1000, savings: 500, cash: 50 })
const wb = wire.length
let br = await S.request('bill', { actorId: 'a7', payee: 'Sahara Palms', amount: 400, meta: 'Autopay · Rent' })
ok(br.status === 'paid' && S.getAccount(biller).balance === 600 && S.getAccount(biller).tx[0].name === 'Sahara Palms' && S.getAccount(biller).tx[0].amount === -400, 'bill from checking')
br = await S.request('bill', { actorId: 'a7', payee: 'Silver State Auto', amount: 900 })
ok(br.status === 'covered' && S.getAccount(biller).savings === 0 && S.getAccount(biller).balance === 200, 'short checking pulls savings (capped at what savings has)')
const billBefore = S.getAccount(biller)
br = await S.request('bill', { actorId: 'a7', payee: 'Desert Wireless', amount: 5000 })
ok(br.status === 'declined' && br.reason === 'short' && S.getAccount(biller).balance === billBefore.balance && S.getAccount(biller).tx[0].kind === 'declined', 'bills never sell investments: declined')
br = await S.request('bill', { actorId: 'a7', payee: 'Corner store', amount: 30, from: 'cash' })
ok(br.status === 'paid' && S.getAccount(biller).cash === 20 && S.getAccount(biller).tx[0].acct === 'cash', 'bill from the wallet')
ok((await S.request('bill', { actorId: 'a7', payee: 'X', amount: 30, from: 'cash' })).reason === 'short', 'wallet too light')
ok((await S.request('bill', { actorId: 'a7', payee: 'X', amount: 30, from: 'savings' })).reason === 'short', 'savings too light')
ok(wire.length === wb, 'bills post no wire events')
await S.request('stFreeze', { actorId: 'a7', frozen: true })
ok((await S.request('bill', { actorId: 'a7', payee: 'X', amount: 1 })).reason === 'frozen', 'restricted account declines bills')
await S.request('stFreeze', { actorId: 'a7', frozen: false })
const lb2 = S.getAccount(marisol).balance
ok((await S.request('bill', { actorId: 'a2', payee: 'Motel', amount: 100, from: 'cash' })).status === 'paid' && S.getAccount(marisol).balance === lb2 - 100, 'ledger: a cash bill comes out of cash on hand')

console.log(`bank: ${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
