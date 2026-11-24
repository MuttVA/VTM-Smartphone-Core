/**
 * The two ways a character can keep their money, as words. Same money, same roll underneath.
 *
 *  bank    Mojave Mutual: an ordinary banking app. Leaves a paper trail.
 *  ledger  A worn notebook kept by someone who won't touch anything traceable. Only liquid assets:
 *          cash, chips, gold, stones. No paper trail on the Chronicle Wire.
 */

export const STYLES = ['bank', 'ledger']

/** What the dots stand for, per style. Players see these, never the dots. */
export const TIER_NAMES = {
  bank: ['Basic Checking', 'Everyday Checking', 'Plus Checking', 'Premier Checking', 'Private Banking', 'Private Client'],
  ledger: ['Pocket change', 'A coffee can of bills', 'A shoebox of cash', 'A floor safe', 'Safe-deposit boxes under other names', 'Caches across the city']
}

export const RESERVE_LINES = {
  bank: [
    'No linked accounts',
    'Linked savings',
    'Savings and a brokerage account',
    'Savings, brokerage and a home equity line',
    'Managed portfolio with a personal advisor',
    'Trusts and holdings, private banker on call'
  ],
  ledger: [
    'Nothing put away',
    'A few hundred under the mattress',
    'Cash and a watch worth pawning',
    'Cash, gold coins and casino chips',
    'Bearer bonds, gold and loose stones',
    'Gold, stones, art and cash in three cities'
  ]
}

export const INCOME_SOURCES = {
  bank: ['Cash deposit', 'Payroll', 'Payroll direct deposit', 'Payroll direct deposit', 'Brokerage distribution', 'Trust distribution'],
  ledger: ['Odd jobs', 'Cash work', 'Cash in hand', 'Take from the business', 'Collections', 'Courier from the holdings']
}

const BANK = {
  title: null, // the bank's name setting
  icon: 'fa-solid fa-building-columns',
  color: '#0b5c63',
  greeting: true,
  balanceLabel: 'Available balance',
  reserveTitle: 'Savings & investments',
  home: 'Accounts',
  pay: 'Pay', payTitle: 'Pay', payTo: 'Pay to', payPlaceholder: 'Merchant or business',
  payFrom: (tier, last4) => `Pay a merchant from ${tier} ••${last4}.`,
  payingLine: "You're paying", fromLine: (tier, last4) => `From ${tier} ••${last4}`,
  continue: 'Continue',
  verifyNote: 'This is a large payment for your account. For your security, we need you to verify it.',
  verifyBtn: 'Verify and pay', verifying: 'Verifying…',
  payNow: (amt) => `Pay ${amt}`, sending: 'Sending…',
  processingTitle: 'Payment processing',
  processingBody: (amt, who) => `${amt} to ${who}. We'll notify you when it's complete.`,
  paidTitle: 'Payment sent', sentTitle: 'Money sent', declinedTitle: 'Payment declined',
  declinedFrozen: 'Your account is restricted. Please call us.',
  declinedBroke: "There isn't enough money in your account for this payment.",
  covered: 'We moved money from your savings to cover this payment.',
  done: 'Done', back: 'Back to accounts',
  send: 'Send', sendTitle: 'Send money', sendSub: 'Send to someone in your contacts in seconds.', sendTo: (n) => `Send to ${n}`,
  sendBtn: 'Send', memo: "What's it for? (optional)",
  activity: 'Activity', activityTitle: 'Activity', recent: 'Recent transactions', seeAll: 'See all activity', none: 'No transactions yet.',
  processing: 'Processing', pendingMeta: 'Pending',
  actionNeeded: (amt, who) => `<strong>Action needed:</strong> verify your payment of ${amt} to ${who}.`, actionBtn: 'Verify',
  frozen: '<strong>Your account is temporarily restricted.</strong> Card payments and transfers are on hold while we review recent activity. Call 1-800-555-0143.',
  insightTitle: 'Spending insight',
  insight: ['', "You're spending a little more than usual this month.", "You've spent noticeably more than usual this month.", 'Your spending is well above your usual. A banker can help you review your budget.'],
  noService: (name) => `<h3>No connection</h3><p>${name} can't connect right now. Check your signal and try again.</p>`,
  offline: '<h3>We can\'t reach our servers</h3><p>Online banking is temporarily unavailable. Please try again later.</p>',
  // what goes in the record
  txCard: 'Debit card', txCover: 'Transfer from Savings', txCoverMeta: 'Internal transfer', txTrim: 'Transfer to Savings',
  txSent: 'Sent', txReceived: 'Received', txDeclinedFrozen: 'Declined · account restricted', txDeclinedBroke: 'Declined · insufficient funds', txDeclined: 'Declined',
  txDeposit: 'Deposit', txPayday: 'Direct deposit',
  // notifications
  nTitle: null,
  nGot: (from, amt, note) => `${from} sent you ${amt}${note ? `: "${note}"` : '.'}`,
  nVerify: (amt, who) => `Please verify your payment of ${amt} to ${who}.`,
  nThrough: (amt, who) => `Your payment of ${amt} to ${who} went through.`,
  nDeclined: (amt, who) => `Your payment of ${amt} to ${who} was declined.`,
  nLower: (tier) => `Your account has changed to ${tier}. Your new terms are in your Documents.`,
  nDeposit: (amt) => `A deposit of ${amt} has posted to your account.`,
  nPayday: (amt) => `Your deposit of ${amt} has posted.`,
  nFrozen: 'Your account has been temporarily restricted. Please call us.',
  nUnfrozen: 'The restriction on your account has been lifted.'
}

const LEDGER = {
  title: 'Ledger',
  icon: 'fa-solid fa-book',
  color: '#6b4a2b',
  greeting: false,
  balanceLabel: 'Cash on hand',
  reserveTitle: 'The stash',
  home: 'Ledger',
  pay: 'Spend', payTitle: 'Spend', payTo: 'Paid to', payPlaceholder: 'Who, or what for',
  payFrom: () => 'Cash only. Nothing with your name on it.',
  payingLine: 'Paying out', fromLine: () => 'In cash',
  continue: 'Write it down',
  verifyNote: "This'll stretch you thin. Can you scrape it together?",
  verifyBtn: 'Count it out', verifying: 'Counting…',
  payNow: (amt) => `Pay ${amt} in cash`, sending: 'Writing…',
  processingTitle: 'Holding off',
  processingBody: (amt, who) => `${amt} for ${who}. Not yet. Waiting until it's safe to move that much.`,
  paidTitle: 'Paid', sentTitle: 'Handed over', declinedTitle: "Couldn't do it",
  declinedFrozen: "The stash is compromised. Nothing moves until that's sorted.",
  declinedBroke: "There isn't that much cash to be had.",
  covered: 'Had to dig into the stash for this.',
  done: 'Close the book', back: 'Back to the ledger',
  send: 'Hand over', sendTitle: 'Hand over cash', sendSub: 'Cash, in person. No record anywhere but here.', sendTo: (n) => `Cash for ${n}`,
  sendBtn: 'Hand it over', memo: 'What for (optional)',
  activity: 'Pages', activityTitle: 'Every page', recent: 'Last entries', seeAll: 'Turn back the pages', none: 'Nothing written yet.',
  processing: 'Holding off', pendingMeta: 'Not yet',
  actionNeeded: (amt, who) => `<strong>Time to decide:</strong> ${amt} for ${who}.`, actionBtn: 'Count it out',
  frozen: "<strong>Someone found the stash.</strong> Nothing moves until that's sorted.",
  insightTitle: 'In the margin',
  insight: ['', 'Running a little low.', 'Running low. Careful.', 'Scraping the bottom of the can.'],
  noService: () => '', // a notebook doesn't need a signal
  offline: "<h3>Can't settle this right now</h3><p>Come back to it later.</p>",
  txCard: 'Cash', txCover: 'Pulled from the stash', txCoverMeta: 'Stash', txTrim: 'Put away in the stash',
  txSent: 'Handed over', txReceived: 'Got', txDeclinedFrozen: "Couldn't · stash compromised", txDeclinedBroke: "Couldn't · not enough cash", txDeclined: "Didn't happen",
  txDeposit: 'Cash in', txPayday: 'Cash in',
  nTitle: 'Ledger',
  nGot: (from, amt, note) => `${from} handed you ${amt}${note ? `: "${note}"` : '.'}`,
  nVerify: (amt, who) => `${amt} for ${who}. Time to count it out.`,
  nThrough: (amt, who) => `Paid ${who} ${amt}.`,
  nDeclined: (amt, who) => `${amt} for ${who}: it didn't happen.`,
  nLower: (tier) => `The stash is thinner than it was. Down to ${tier.toLowerCase()}.`,
  nDeposit: (amt) => `${amt} came in.`,
  nPayday: (amt) => `${amt} came in.`,
  nFrozen: 'Someone found the stash.',
  nUnfrozen: 'The stash is safe again.'
}

export const WORDS = { bank: BANK, ledger: LEDGER }
export const words = (style) => WORDS[style === 'ledger' ? 'ledger' : 'bank']
