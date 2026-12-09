/**
 * Mojave Mutual: where accounts live and how they change.
 *
 * Each character's account is one flag on its Actor (`flags.vtm-chronicle-phone-bank.account`), so NPC
 * phones work with no setup. Every change goes through applyOp(): a GM runs it on their own client,
 * and a player's client sends it over the module socket to the lead GM, who runs it and answers.
 * One client doing the writing keeps transfers between two Actors atomic, lets the GM push
 * notifications to other players, and is where the Chronicle Wire events come from.
 */

import {
  normalizeTable, costRating, needsRoll, rollOutcome, coverPlan, coverAmount, clampDots, money
} from './money.js'
import { words, TIER_NAMES, INCOME_SOURCES } from './words.js'

export const MODULE_ID = 'vtm-chronicle-phone-bank'
export const SOCKET = `module.${MODULE_ID}`
const MAX_TX = 200

/* ------------------------------------------------------------------ settings */

export const setting = (key) => { try { return game.settings.get(MODULE_ID, key) } catch { return undefined } }
export const bankName = () => setting('bankName') || 'Mojave Mutual'
export const rollTrigger = () => (setting('rollTrigger') === 'gm' ? 'gm' : 'auto')
export const table = () => normalizeTable(setting('moneyTable'))
export const defaultStyle = () => (setting('defaultStyle') === 'ledger' ? 'ledger' : 'bank')

/** 'bank' or 'ledger' for this character: their own choice, else the world default. */
export function styleOf (actor) {
  const own = actor?.getFlag?.(MODULE_ID, 'account')?.style
  return own === 'ledger' || own === 'bank' ? own : defaultStyle()
}

/* ------------------------------------------------------------- sheet reading */

/** Every Resources background on the sheet; the highest rating wins. */
export function resourcesItems (actor) {
  return (actor?.items?.contents ?? actor?.items ?? []).filter(i =>
    i.type === 'feature' && i.system?.featuretype === 'background' && /resources/i.test(i.name ?? ''))
}

export function resourcesDots (actor) {
  const items = resourcesItems(actor)
  return items.length ? clampDots(Math.max(...items.map(i => Number(i.system?.points) || 0))) : 0
}

export function financeDots (actor) {
  return Math.max(0, Number(actor?.system?.skills?.finance?.value) || 0)
}

/* ------------------------------------------------------------------ accounts */

function last4 (id) {
  let h = 7
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) % 10000
  return String(h).padStart(4, '0')
}

/**
 * The account as stored, or a fresh one seeded from the Resources dots (not saved until something changes).
 * `balance` is checking; `savings` (0.2.0) is the second account. An account from before 0.2.0 gets the
 * table's starting savings for its dots the first time it is read, and keeps it from its next save on.
 */
export function getAccount (actor) {
  const stored = actor?.getFlag?.(MODULE_ID, 'account')
  if (stored && typeof stored === 'object' && Number.isFinite(Number(stored.balance))) {
    return {
      balance: Number(stored.balance),
      savings: stored.savings != null && Number.isFinite(Number(stored.savings)) ? Number(stored.savings) : table().levels[resourcesDots(actor)].savings,
      savingsLast4: stored.savingsLast4 || last4(`${actor.id}:savings`),
      cash: Number.isFinite(Number(stored.cash)) ? Number(stored.cash) : 0,
      strain: Number(stored.strain) || 0,
      frozen: !!stored.frozen,
      last4: stored.last4 || last4(actor.id),
      tx: Array.isArray(stored.tx) ? stored.tx : [],
      pending: Array.isArray(stored.pending) ? stored.pending : [],
      lowerAsk: stored.lowerAsk ?? null,
      lastPayday: stored.lastPayday ?? null,
      paydayMonth: typeof stored.paydayMonth === 'string' ? stored.paydayMonth : null,
      pay: stored.pay != null && Number.isFinite(Number(stored.pay)) ? Math.max(0, Number(stored.pay)) : null,
      style: stored.style === 'ledger' || stored.style === 'bank' ? stored.style : null,
      seeded: true
    }
  }
  const dots = resourcesDots(actor)
  return {
    balance: table().levels[dots].checking,
    savings: table().levels[dots].savings,
    savingsLast4: last4(`${actor?.id ?? ''}:savings`),
    cash: 0,
    strain: 0,
    frozen: false,
    last4: last4(actor?.id ?? ''),
    tx: [],
    pending: [],
    lowerAsk: null,
    lastPayday: null,
    paydayMonth: null,
    pay: null,
    style: null,
    seeded: false
  }
}

/** 0.4.2: this character's monthly pay: the Storyteller's own amount if set, else the money table's for their dots. */
export function payOf (actor, acct = getAccount(actor)) {
  if (acct?.pay != null && Number.isFinite(Number(acct.pay))) return Math.max(0, Number(acct.pay))
  return table().levels[resourcesDots(actor)].income
}

export const hasAccount = (actor) => !!actor?.getFlag?.(MODULE_ID, 'account')

async function saveAccount (actor, acct) {
  const { seeded, ...rest } = acct
  rest.tx = rest.tx.slice(0, MAX_TX)
  await actor.setFlag(MODULE_ID, 'account', rest)
}

const newTx = (name, amount, kind, meta = '') => ({ id: foundry.utils.randomID(), at: Date.now(), name: String(name).slice(0, 80), amount, kind, meta: String(meta).slice(0, 80) })
/** A savings-side entry (0.2.0). Entries without `acct` are checking. */
const savingsTx = (name, amount, kind, meta = '') => ({ ...newTx(name, amount, kind, meta), acct: 'savings' })
/** A wallet entry (0.3.0): physical cash a bank character carries. */
const cashTx = (name, amount, kind, meta = '') => ({ ...newTx(name, amount, kind, meta), acct: 'cash' })
const cents = (n) => Math.round(Number(n) * 100) / 100

/**
 * Top up checking so `amount` can leave it: savings first, then investments (0.2.0). Writes the
 * transfer lines on both sides. Returns false (nothing changed) when the money isn't there at all.
 */
function coverFromSavings (actor, acct, amount, W) {
  const plan = coverPlan(amount, acct.balance, acct.savings, resourcesDots(actor))
  if (!plan.ok) return false
  if (plan.fromSavings > 0) {
    acct.savings = cents(acct.savings - plan.fromSavings)
    acct.tx.unshift(savingsTx(W.txToChecking, -plan.fromSavings, 'out', W.txMoveMeta))
    acct.tx.unshift(newTx(W.txCover, plan.fromSavings, 'in', W.txCoverMeta))
    acct.balance = cents(acct.balance + plan.fromSavings)
  }
  if (plan.fromInvest > 0) {
    acct.tx.unshift(newTx(W.txInvest, plan.fromInvest, 'in', W.txInvestMeta))
    acct.balance = cents(acct.balance + plan.fromInvest)
  }
  return plan.fromSavings + plan.fromInvest > 0 ? 'covered' : true
}

/* ------------------------------------------------------------- side effects */

/**
 * Tell the Storyteller something needs them (a failed roll to confirm, a payment to let through).
 * Ops run on a GM's client, so this lands there: a toast, a notification on the GM's own phone that
 * opens the account, and a whisper in chat so it is still there after a reload.
 */
async function alertStoryteller (actor, title, body) {
  if (!game.user?.isGM) return
  try { ui.notifications?.warn(`${title}: ${body}`) } catch { /* no UI in tests */ }
  const p = phoneRef ?? phone()
  try { await p?.pushNotification?.({ title, body, icon: 'fa-solid fa-building-columns', appId: MODULE_ID, params: { actorId: actor.id } }, game.user) } catch (err) { console.warn(`${MODULE_ID} | GM notification failed`, err) }
  try {
    const gms = game.users.filter(u => u.isGM).map(u => u.id)
    if (typeof ChatMessage === 'undefined') return
    await ChatMessage.create({
      content: `<div class="mmb-chat"><div class="mmb-chat-head">${title}</div><div>${body}</div><div class="mmb-chat-pool">Open the Bank on your phone (or the money line on Night Desk) to act on it.</div></div>`,
      whisper: gms,
      speaker: { alias: bankName() }
    })
  } catch (err) { console.warn(`${MODULE_ID} | GM chat whisper failed`, err) }
}

const phone = () => game.modules.get('vtm-chronicle-phone')?.api ?? globalThis.vtmChroniclePhone ?? null
let phoneRef = null
export function setPhone (p) { phoneRef = p }

function owners (actor) {
  return game.users.filter(u => !u.isGM && actor.testUserPermission?.(u, 'OWNER'))
}

/** Push a bank notification to every player who owns this Actor (and the GM's own phone for NPCs). */
async function notify (actor, title, body) {
  if (styleOf(actor) === 'ledger') title = 'Ledger'
  const p = phoneRef ?? phone()
  if (!p?.pushNotification) return
  const targets = owners(actor)
  for (const user of targets) {
    try { await p.pushNotification({ title, body, icon: words(styleOf(actor)).icon, appId: MODULE_ID, params: { actorId: actor.id } }, user) } catch (err) { console.warn(`${MODULE_ID} | notification failed`, err) }
  }
}

function wire (type, data) {
  try { game.modules.get('vtm-chronicle-core')?.api?.wire?.emit(type, { source: MODULE_ID, icon: 'fa-solid fa-building-columns', ...data }) } catch { /* the wire is optional */ }
}

function wireLarge (actor, amount, what) {
  if (styleOf(actor) === 'ledger') return // cash leaves no paper trail
  const threshold = Number(setting('largeThreshold')) || 10000
  if (Math.abs(amount) >= threshold) {
    wire('bank.large', { title: `${actor.name}: ${what}, ${money(Math.abs(amount))}`, detail: 'A traceable money move above the paper-trail threshold.', actorId: actor.id, severity: 'warn', data: { amount } })
  }
}

/* ------------------------------------------------------------------ the ops */

/** Post a purchase (no roll left to make). Returns 'paid' | 'declined'. */
async function postPurchase (actor, acct, { merchant, amount, note = '' }) {
  const W = words(styleOf(actor))
  if (acct.frozen) {
    acct.tx.unshift(newTx(merchant, 0, 'declined', W.txDeclinedFrozen))
    return 'declined'
  }
  const cover = coverFromSavings(actor, acct, amount, W)
  if (!cover) {
    acct.tx.unshift(newTx(merchant, 0, 'declined', W.txDeclinedBroke))
    return 'declined'
  }
  acct.balance = Math.round((acct.balance - amount) * 100) / 100
  acct.tx.unshift(newTx(merchant, -amount, 'out', note || W.txCard))
  const ledger = styleOf(actor) === 'ledger'
  wire('bank.purchase', { title: `${actor.name} paid ${merchant}, ${money(amount)}${ledger ? ' (cash)' : ''}`, detail: ledger ? 'Cash from their ledger: no paper trail.' : '', actorId: actor.id, data: { amount, merchant, cash: ledger } })
  wireLarge(actor, amount, `paid ${merchant}`)
  return cover === 'covered' ? 'covered' : 'paid'
}

function applyRoll (actor, acct, roll, merchant, amount) {
  const dots = resourcesDots(actor)
  const out = rollOutcome({ successes: roll.successes, difficulty: roll.difficulty, strain: acct.strain, dots })
  acct.strain = out.strain
  if (out.lowerDot) {
    acct.lowerAsk = { at: Date.now(), from: dots, to: dots - 1, merchant, amount, successes: roll.successes, difficulty: roll.difficulty }
    wire('bank.resourcesRoll', { title: `${actor.name} failed a Resources roll: ${merchant}, ${money(amount)}`, detail: `${roll.successes} successes against Difficulty ${roll.difficulty}. Waiting for the Storyteller to lower Resources.`, actorId: actor.id, severity: 'warn' })
    alertStoryteller(actor, `${actor.name} failed a Resources roll`, `${merchant}, ${money(amount)}: ${roll.successes} successes against Difficulty ${roll.difficulty}. Confirm to lower Resources from ${dots} to ${dots - 1}.`)
  } else if (out.ok) {
    wire('bank.resourcesRoll', { title: `${actor.name} made a Resources roll: ${merchant}, ${money(amount)}`, detail: `${roll.successes} successes against Difficulty ${roll.difficulty}. Strain is now +${out.strain}.`, actorId: actor.id, severity: 'good' })
  }
  return out
}

const OPS = {
  /** A player pays a merchant. Carries `roll` when the phone already rolled. */
  async purchase ({ actorId, merchant, amount, roll = null, pendingId = null }) {
    const actor = game.actors.get(actorId)
    if (!actor) return { status: 'error' }
    amount = Math.round(Number(amount) * 100) / 100
    merchant = String(merchant || 'Card purchase').trim().slice(0, 80)
    if (!(amount > 0)) return { status: 'error' }
    const acct = getAccount(actor)
    const dots = resourcesDots(actor)
    if (pendingId) acct.pending = acct.pending.filter(p => p.id !== pendingId)

    const rolls = needsRoll(amount, dots, table())
    if (rolls && !roll && !acct.frozen) {
      // Storyteller-prompts mode (or a phone that skipped the roll): wait for the Storyteller.
      const id = pendingId || foundry.utils.randomID()
      acct.pending.unshift({ id, at: Date.now(), merchant, amount, rating: costRating(amount, table()), status: 'review' })
      await saveAccount(actor, acct)
      wire('bank.pending', { title: `${actor.name} wants to pay ${merchant}, ${money(amount)}`, detail: 'Waiting for the Storyteller in the Bank app.', actorId: actor.id })
      await alertStoryteller(actor, `${actor.name} wants to pay ${merchant}`, `${money(amount)}. It needs your call: prompt a Resources roll, let it through, or decline.`)
      return { status: 'pending', pendingId: id }
    }
    let outcome = null
    if (roll && !acct.frozen) outcome = applyRoll(actor, acct, roll, merchant, amount)
    const status = await postPurchase(actor, acct, { merchant, amount })
    await saveAccount(actor, acct)
    return { status, outcome }
  },

  /** Money between two characters. */
  async transfer ({ fromId, toId, amount, memo = '' }) {
    const from = game.actors.get(fromId); const to = game.actors.get(toId)
    if (!from || !to || from.id === to.id) return { status: 'error' }
    amount = Math.round(Number(amount) * 100) / 100
    if (!(amount > 0)) return { status: 'error' }
    const a = getAccount(from); const b = getAccount(to)
    const WA = words(styleOf(from)); const WB = words(styleOf(to))
    if (a.frozen) {
      a.tx.unshift(newTx(to.name, 0, 'declined', WA.txDeclinedFrozen))
      await saveAccount(from, a)
      return { status: 'declined' }
    }
    const cover = coverFromSavings(from, a, amount, WA)
    if (!cover) {
      a.tx.unshift(newTx(to.name, 0, 'declined', WA.txDeclinedBroke))
      await saveAccount(from, a)
      return { status: 'declined' }
    }
    const note = String(memo || '').trim().slice(0, 60)
    a.balance = Math.round((a.balance - amount) * 100) / 100
    a.tx.unshift(newTx(to.name, -amount, 'out', note ? `${WA.txSent} · "${note}"` : WA.txSent))
    b.balance = Math.round((b.balance + amount) * 100) / 100
    b.tx.unshift(newTx(from.name, amount, 'in', note ? `${WB.txReceived} · "${note}"` : WB.txReceived))
    await saveAccount(from, a)
    await saveAccount(to, b)
    await notify(to, bankName(), WB.nGot(from.name, money(amount), note))
    wire('bank.transfer', { title: `${from.name} sent ${to.name} ${money(amount)}`, detail: note, actorId: from.id, data: { amount, toId: to.id } })
    wireLarge(from, amount, `sent money to ${to.name}`)
    return { status: cover === 'covered' ? 'covered' : 'paid' }
  },

  /**
   * 0.3.0: physical cash. `action`:
   *   got       cash came in (a job, a pickpocket, a bribe): the wallet goes up
   *   spent     cash went out: the wallet goes down, no card, no roll
   *   deposit   wallet -> checking or savings (`account`)
   *   withdraw  checking -> wallet (an ATM)
   * A ledger character's "Cash on hand" already is their cash, so got/spent change that, and
   * putting cash away is the Stash button (move).
   */
  async cash ({ actorId, action, amount, note = '', account = 'checking' }) {
    const actor = game.actors.get(actorId)
    if (!actor) return { status: 'error' }
    amount = cents(amount)
    if (!(amount > 0) || !['got', 'spent', 'deposit', 'withdraw'].includes(action)) return { status: 'error' }
    const acct = getAccount(actor)
    const style = styleOf(actor)
    const W = words(style)
    const ledger = style === 'ledger'
    note = String(note || '').trim().slice(0, 60)
    const short = () => ({ status: 'declined', reason: 'short' })
    if (action === 'got') {
      if (ledger) { acct.balance = cents(acct.balance + amount); acct.tx.unshift(newTx(note || W.cashGotName, amount, 'in', W.cashGotMeta)) } else { acct.cash = cents(acct.cash + amount); acct.tx.unshift(cashTx(note || W.cashGotName, amount, 'in', W.cashGotMeta)) }
      wire('bank.cash', { title: `${actor.name} came into ${money(amount)} in cash${note ? `: ${note}` : ''}`, detail: 'Recorded on their phone.', actorId: actor.id, data: { amount, note, cash: true } })
    } else if (action === 'spent') {
      if (amount > (ledger ? acct.balance : acct.cash) + 0.001) return short()
      if (ledger) { acct.balance = cents(acct.balance - amount); acct.tx.unshift(newTx(note || W.cashSpentName, -amount, 'out', W.txCard)) } else { acct.cash = cents(acct.cash - amount); acct.tx.unshift(cashTx(note || W.cashSpentName, -amount, 'out', W.cashSpentMeta)) }
      wire('bank.purchase', { title: `${actor.name} paid ${note || 'someone'}, ${money(amount)} (cash)`, detail: 'Cash: no paper trail.', actorId: actor.id, data: { amount, merchant: note, cash: true } })
    } else {
      if (ledger) return { status: 'error' }
      if (acct.frozen) return { status: 'declined', reason: 'frozen' }
      const toSavings = account === 'savings'
      if (action === 'deposit') {
        if (amount > acct.cash + 0.001) return short()
        acct.cash = cents(acct.cash - amount)
        acct.tx.unshift(cashTx(toSavings ? W.cashToSavings : W.cashToChecking, -amount, 'out', W.cashMeta))
        if (toSavings) { acct.savings = cents(acct.savings + amount); acct.tx.unshift(savingsTx(W.cashDeposit, amount, 'in', W.cashDepositMeta)) } else { acct.balance = cents(acct.balance + amount); acct.tx.unshift(newTx(W.cashDeposit, amount, 'in', W.cashDepositMeta)) }
        wire('bank.deposit', { title: `${actor.name} deposited ${money(amount)} in cash`, actorId: actor.id, data: { amount, cash: true } })
        wireLarge(actor, amount, 'deposited cash')
      } else {
        if (amount > acct.balance + 0.001) return short()
        acct.balance = cents(acct.balance - amount)
        acct.tx.unshift(newTx(W.cashAtm, -amount, 'out', W.cashAtmMeta))
        acct.cash = cents(acct.cash + amount)
        acct.tx.unshift(cashTx(W.cashAtm, amount, 'in', W.cashMeta))
        wireLarge(actor, amount, 'withdrew cash')
      }
    }
    await saveAccount(actor, acct)
    return { status: 'ok' }
  },

  /** 0.2.0: a player moves money between their own checking and savings. */
  async move ({ actorId, to, amount }) {
    const actor = game.actors.get(actorId)
    if (!actor) return { status: 'error' }
    amount = cents(amount)
    if (!(amount > 0) || (to !== 'savings' && to !== 'checking')) return { status: 'error' }
    const acct = getAccount(actor)
    const W = words(styleOf(actor))
    if (acct.frozen) return { status: 'declined', reason: 'frozen' }
    const source = to === 'savings' ? acct.balance : acct.savings
    if (amount > source + 0.001) return { status: 'declined', reason: 'short' }
    if (to === 'savings') {
      acct.balance = cents(acct.balance - amount); acct.savings = cents(acct.savings + amount)
      acct.tx.unshift(newTx(W.txToSavings, -amount, 'out', W.txMoveMeta))
      acct.tx.unshift(savingsTx(W.txFromChecking, amount, 'in', W.txMoveMeta))
    } else {
      acct.savings = cents(acct.savings - amount); acct.balance = cents(acct.balance + amount)
      acct.tx.unshift(savingsTx(W.txToChecking, -amount, 'out', W.txMoveMeta))
      acct.tx.unshift(newTx(W.txCover, amount, 'in', W.txMoveMeta))
    }
    await saveAccount(actor, acct)
    return { status: 'ok' }
  },

  /**
   * 0.4.0: a recurring bill (the Lifestyle app's autopay, or its "Pay now"). No Resources roll and
   * no wire event: bills are the character's ordinary cost of living. `from`:
   *   checking  checking, topped up from savings when short (never investments: autopay can't sell them)
   *   savings   savings only
   *   cash      the wallet only (a ledger character's bills always come out of Cash on hand)
   * Returns { status: 'paid' | 'covered' | 'declined', reason?: 'frozen' | 'short' }.
   */
  async bill ({ actorId, payee, amount, meta = '', from = 'checking' }) {
    const actor = game.actors.get(actorId)
    if (!actor) return { status: 'error' }
    amount = cents(amount)
    if (!(amount > 0)) return { status: 'error' }
    const acct = getAccount(actor)
    const ledger = styleOf(actor) === 'ledger'
    const W = words(styleOf(actor))
    payee = String(payee || 'Bill').trim().slice(0, 80)
    meta = String(meta || 'Autopay').trim().slice(0, 80)
    if (ledger && from === 'cash') from = 'checking'
    const lineFor = from === 'cash' ? cashTx : from === 'savings' ? savingsTx : newTx
    const decline = async (reason) => {
      acct.tx.unshift(lineFor(payee, 0, 'declined', reason === 'frozen' ? W.txDeclinedFrozen : W.txDeclinedBroke))
      await saveAccount(actor, acct)
      return { status: 'declined', reason }
    }
    if (acct.frozen) return decline('frozen')
    if (from === 'cash') {
      if (amount > acct.cash + 0.001) return decline('short')
      acct.cash = cents(acct.cash - amount)
      acct.tx.unshift(cashTx(payee, -amount, 'out', meta))
      await saveAccount(actor, acct)
      return { status: 'paid' }
    }
    if (from === 'savings') {
      if (amount > acct.savings + 0.001) return decline('short')
      acct.savings = cents(acct.savings - amount)
      acct.tx.unshift(savingsTx(payee, -amount, 'out', meta))
      await saveAccount(actor, acct)
      return { status: 'paid' }
    }
    let covered = false
    if (amount > acct.balance + 0.001) {
      if (amount > acct.balance + acct.savings + 0.001) return decline('short')
      const move = Math.min(cents(acct.savings), Math.max(coverAmount(amount, acct.balance), cents(amount - acct.balance)))
      acct.savings = cents(acct.savings - move)
      acct.tx.unshift(savingsTx(W.txToChecking, -move, 'out', W.txMoveMeta))
      acct.tx.unshift(newTx(W.txCover, move, 'in', W.txCoverMeta))
      acct.balance = cents(acct.balance + move)
      covered = true
    }
    acct.balance = cents(acct.balance - amount)
    acct.tx.unshift(newTx(payee, -amount, 'out', meta))
    await saveAccount(actor, acct)
    return { status: covered ? 'covered' : 'paid' }
  },

  /* ----- Storyteller-only from here (GM clients only) ----- */

  async stPrompt ({ actorId, pendingId }) {
    const actor = game.actors.get(actorId); if (!actor) return { status: 'error' }
    const acct = getAccount(actor)
    const p = acct.pending.find(x => x.id === pendingId); if (!p) return { status: 'error' }
    p.status = 'prompted'
    await saveAccount(actor, acct)
    await notify(actor, bankName(), words(styleOf(actor)).nVerify(money(p.amount), p.merchant))
    return { status: 'ok' }
  },

  async stAllow ({ actorId, pendingId }) {
    const actor = game.actors.get(actorId); if (!actor) return { status: 'error' }
    const acct = getAccount(actor)
    const p = acct.pending.find(x => x.id === pendingId); if (!p) return { status: 'error' }
    acct.pending = acct.pending.filter(x => x.id !== pendingId)
    const status = await postPurchase(actor, acct, { merchant: p.merchant, amount: p.amount })
    await saveAccount(actor, acct)
    await notify(actor, bankName(), words(styleOf(actor)).nThrough(money(p.amount), p.merchant))
    return { status }
  },

  async stDecline ({ actorId, pendingId }) {
    const actor = game.actors.get(actorId); if (!actor) return { status: 'error' }
    const acct = getAccount(actor)
    const p = acct.pending.find(x => x.id === pendingId); if (!p) return { status: 'error' }
    acct.pending = acct.pending.filter(x => x.id !== pendingId)
    acct.tx.unshift(newTx(p.merchant, 0, 'declined', words(styleOf(actor)).txDeclined))
    await saveAccount(actor, acct)
    await notify(actor, bankName(), words(styleOf(actor)).nDeclined(money(p.amount), p.merchant))
    return { status: 'ok' }
  },

  /** Confirm (or wave off) the dot lost on a failed roll. */
  async stLower ({ actorId, confirm }) {
    const actor = game.actors.get(actorId); if (!actor) return { status: 'error' }
    const acct = getAccount(actor)
    if (!acct.lowerAsk) return { status: 'error' }
    if (confirm) {
      const items = resourcesItems(actor)
      const top = items.sort((x, y) => (Number(y.system?.points) || 0) - (Number(x.system?.points) || 0))[0]
      const dots = resourcesDots(actor)
      if (top && dots > 0) await top.update({ 'system.points': dots - 1 })
      const newDots = Math.max(dots - 1, 0)
      const level = table().levels[newDots]
      const WL = words(styleOf(actor))
      // A checking balance far above what the new level supports is swept into savings...
      if (acct.balance > level.checking * 3) {
        const trim = cents(acct.balance - level.checking * 2)
        acct.balance = cents(acct.balance - trim)
        acct.savings = cents(acct.savings + trim)
        acct.tx.unshift(newTx(WL.txTrim, -trim, 'out', WL.txCoverMeta))
        acct.tx.unshift(savingsTx(WL.txFromChecking, trim, 'in', WL.txMoveMeta))
      }
      // ...and savings far above it is tied up in investments, out of reach (0.2.0).
      if (acct.savings > Math.max(level.savings, 1000) * 3) {
        const trim = cents(acct.savings - Math.max(level.savings, 1000) * 2)
        acct.savings = cents(acct.savings - trim)
        acct.tx.unshift(savingsTx(WL.txInvestOut, -trim, 'out', WL.txInvestMeta))
      }
      await notify(actor, bankName(), words(styleOf(actor)).nLower(TIER_NAMES[styleOf(actor)][newDots]))
      wire('bank.resourcesLost', { title: `${actor.name} lost a dot of Resources (now ${newDots})`, actorId: actor.id, severity: 'warn' })
    }
    acct.lowerAsk = null
    await saveAccount(actor, acct)
    return { status: 'ok' }
  },

  async stPost ({ actorId, kind, name, amount, meta = '', account = 'checking' }) {
    const actor = game.actors.get(actorId); if (!actor) return { status: 'error' }
    amount = Math.round(Number(amount) * 100) / 100
    if (!(amount > 0)) return { status: 'error' }
    const acct = getAccount(actor)
    const signed = kind === 'deposit' ? amount : -amount
    const toSavings = account === 'savings'
    const toCash = account === 'cash' && styleOf(actor) !== 'ledger'
    if (toSavings) acct.savings = cents(acct.savings + signed)
    else if (toCash) acct.cash = cents(acct.cash + signed)
    else acct.balance = cents(acct.balance + signed)
    const W = words(styleOf(actor))
    acct.tx.unshift((toSavings ? savingsTx : toCash ? cashTx : newTx)(name || (kind === 'deposit' ? W.txDeposit : W.txCard), signed, kind === 'deposit' ? 'in' : 'out', meta || (kind === 'deposit' ? W.txDeposit : W.txCard)))
    await saveAccount(actor, acct)
    if (kind === 'deposit') await notify(actor, bankName(), W.nDeposit(money(amount)))
    const cash = styleOf(actor) === 'ledger'
    wire(kind === 'deposit' ? 'bank.deposit' : 'bank.purchase', { title: `${actor.name}: ${kind === 'deposit' ? 'deposit from' : 'charge from'} ${name}, ${money(amount)}`, detail: meta || 'Posted by the Storyteller.', actorId: actor.id, data: { amount, merchant: name, cash, posted: true } })
    return { status: 'ok' }
  },

  /** 0.4.2: the Storyteller sets this character's monthly pay (null or '' = back to the money table). */
  async stPay ({ actorId, pay }) {
    const actor = game.actors.get(actorId); if (!actor) return { status: 'error' }
    const acct = getAccount(actor)
    const n = pay === null || pay === '' || pay === undefined ? null : Number(pay)
    acct.pay = n === null || !Number.isFinite(n) ? null : Math.max(0, cents(n) || 0)
    await saveAccount(actor, acct)
    return { status: 'ok', pay: acct.pay }
  },

  async stSetBalance ({ actorId, balance, savings, cash }) {
    const actor = game.actors.get(actorId); if (!actor) return { status: 'error' }
    const acct = getAccount(actor)
    if (balance != null && Number.isFinite(Number(balance))) acct.balance = cents(balance) || 0
    if (savings != null && Number.isFinite(Number(savings))) acct.savings = cents(savings) || 0
    if (cash != null && Number.isFinite(Number(cash))) acct.cash = Math.max(0, cents(cash) || 0)
    await saveAccount(actor, acct)
    return { status: 'ok' }
  },

  async stReseed ({ actorId }) {
    const actor = game.actors.get(actorId); if (!actor) return { status: 'error' }
    const acct = getAccount(actor)
    const level = table().levels[resourcesDots(actor)]
    acct.balance = level.checking
    acct.savings = level.savings
    await saveAccount(actor, acct)
    return { status: 'ok' }
  },

  async stResetStrain ({ actorId }) {
    const actor = game.actors.get(actorId); if (!actor) return { status: 'error' }
    const acct = getAccount(actor)
    acct.strain = 0
    await saveAccount(actor, acct)
    return { status: 'ok' }
  },

  async stFreeze ({ actorId, frozen }) {
    const actor = game.actors.get(actorId); if (!actor) return { status: 'error' }
    const acct = getAccount(actor)
    acct.frozen = !!frozen
    await saveAccount(actor, acct)
    await notify(actor, bankName(), frozen ? words(styleOf(actor)).nFrozen : words(styleOf(actor)).nUnfrozen)
    wire('bank.frozen', { title: `${actor.name}'s account ${frozen ? 'restricted' : 'unrestricted'}`, actorId: actor.id, severity: frozen ? 'warn' : 'info' })
    return { status: 'ok' }
  },

  /** Bank or ledger, for one character. */
  async stStyle ({ actorId, style }) {
    const actor = game.actors.get(actorId); if (!actor) return { status: 'error' }
    const acct = getAccount(actor)
    acct.style = style === 'ledger' || style === 'bank' ? style : null
    await saveAccount(actor, acct)
    return { status: 'ok' }
  },

  /** Monthly income for the given accounts (or every account the GM can see in the bank). */
  // 0.4.1: `month` ('YYYY-MM', the chronicle month) is recorded on each account paid; with
  // `skipPaid` (Lifestyle's automatic payday on the 1st) an account already paid that month is skipped.
  async payday ({ actorIds, month = null, skipPaid = false, meta = null }) {
    let n = 0
    for (const id of actorIds ?? []) {
      const actor = game.actors.get(id); if (!actor) continue
      const dots = resourcesDots(actor)
      const acct = getAccount(actor)
      const income = payOf(actor, acct)
      if (!(income > 0)) continue
      if (skipPaid && month && acct.paydayMonth === month) continue
      if (month) acct.paydayMonth = month
      acct.balance = Math.round((acct.balance + income) * 100) / 100
      const style = styleOf(actor)
      acct.tx.unshift(newTx(INCOME_SOURCES[style][dots], income, 'in', words(style).txPayday))
      acct.lastPayday = Date.now()
      await saveAccount(actor, acct)
      await notify(actor, bankName(), words(style).nPayday(money(income)))
      n++
    }
    if (n) wire('bank.deposit', { title: `Payday: ${n} account${n === 1 ? '' : 's'} paid${meta ? ` (${meta})` : ''}`, severity: 'good' })
    return { status: 'ok', count: n }
  }
}

const GM_ONLY = new Set(['stStyle', 'stPrompt', 'stAllow', 'stDecline', 'stLower', 'stPost', 'stSetBalance', 'stReseed', 'stResetStrain', 'stFreeze', 'stPay', 'payday'])

/** GM: a bank message on the phones of whoever owns this character (Suite links: "unusual activity"). */
export async function noticeOwner (actorId, body, title = null) {
  if (!game.user?.isGM) return false
  const actor = game.actors.get(actorId)
  if (!actor || styleOf(actor) === 'ledger') return false
  await notify(actor, title || bankName(), String(body ?? ''))
  return true
}

/* ------------------------------------------------------------ the relay */

let queue = Promise.resolve()
function runQueued (fn) {
  const next = queue.then(fn, fn)
  queue = next.catch(() => {})
  return next
}

const isLeadGM = () => !!game.user?.isGM && (game.users.activeGM ? game.users.activeGM.id === game.user.id : true)

/** May this user ask for an op on this actor? Players only for Actors they own. */
function allowed (user, op, payload) {
  if (user?.isGM) return true
  if (GM_ONLY.has(op)) return false
  const id = op === 'transfer' ? payload.fromId : payload.actorId
  const actor = game.actors.get(id)
  return !!actor?.testUserPermission?.(user, 'OWNER')
}

const waiting = new Map()

/**
 * Do an op. A GM runs it here; a player asks the lead GM. Resolves with the op's result,
 * or { status: 'offline' } when no GM is connected (the bank "can't be reached").
 */
export async function request (op, payload) {
  if (!OPS[op]) return { status: 'error' }
  if (game.user.isGM) return runQueued(() => OPS[op](payload))
  if (!game.users.activeGM) return { status: 'offline' }
  const reqId = foundry.utils.randomID()
  return new Promise(resolve => {
    const timer = setTimeout(() => { waiting.delete(reqId); resolve({ status: 'offline' }) }, 10000)
    waiting.set(reqId, (result) => { clearTimeout(timer); resolve(result) })
    game.socket.emit(SOCKET, { type: 'op', op, payload, reqId, userId: game.user.id })
  })
}

export function listenSocket () {
  game.socket.on(SOCKET, async (msg) => {
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'done') {
      if (msg.userId !== game.user.id) return
      const cb = waiting.get(msg.reqId)
      if (cb) { waiting.delete(msg.reqId); cb(msg.result) }
      return
    }
    if (msg.type === 'op' && isLeadGM()) {
      const user = game.users.get(msg.userId)
      let result
      try {
        result = allowed(user, msg.op, msg.payload ?? {}) && OPS[msg.op]
          ? await runQueued(() => OPS[msg.op](msg.payload ?? {}))
          : { status: 'error' }
      } catch (err) {
        console.error(`${MODULE_ID} | ${msg.op} failed`, err)
        result = { status: 'error' }
      }
      game.socket.emit(SOCKET, { type: 'done', reqId: msg.reqId, userId: msg.userId, result })
    }
  })
}
