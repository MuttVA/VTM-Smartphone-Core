/**
 * VtM Chronicle Suite — Phone: Bank ("Mojave Mutual" by default)
 *
 * A banking app for the phone whose money follows the Resources background. Players see an ordinary
 * bank; the Storyteller sees dots, strain and an inbox of payments waiting on them.
 *
 *   money.js        pure rules (the money table, cost ratings, the Resources roll)
 *   store.js        accounts on Actor flags, every change as an op, the GM relay over the socket
 *   roll.js         the Resources roll, made on the paying player's client and posted to chat
 *   player-view.js  the player's banking app
 *   st-view.js      the Storyteller's side
 */

import { DEFAULT_TABLE } from './money.js'
import { MODULE_ID, listenSocket, request, noticeOwner, setPhone, bankName, styleOf, getAccount, hasAccount, resourcesDots, payOf } from './store.js'
import { money } from './money.js'
import { words, TIER_NAMES } from './words.js'
import { renderPlayer } from './player-view.js'
import { renderStoryteller } from './st-view.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


/** Every place the app is drawn right now, so a change to an account redraws it everywhere. */
const mounts = new Set()

function redrawAll (actorId = null) {
  for (const m of [...mounts]) {
    if (!m.el.isConnected || m.el.dataset.mmbMount !== m.token) { mounts.delete(m); continue }
    if (actorId && m.actorId && m.actorId !== actorId && !m.storyteller) continue
    if (m.state.busy) continue
    m.draw()
  }
}

function injectStylesheet () {
  // Foundry only reads a module's `styles` at server start, so make sure ours is on the page anyway.
  const href = `modules/${MODULE_ID}/styles/bank.css`
  if (document.querySelector(`link[href$="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'bankName', {
    name: `${MODULE_ID}.settings.bankName.name`,
    hint: `${MODULE_ID}.settings.bankName.hint`,
    scope: 'world', config: true, type: String, default: 'Mojave Mutual',
    onChange: () => redrawAll()
  })
  game.settings.register(MODULE_ID, 'rollTrigger', {
    name: `${MODULE_ID}.settings.rollTrigger.name`,
    hint: `${MODULE_ID}.settings.rollTrigger.hint`,
    scope: 'world', config: true, type: String, default: 'auto',
    choices: { auto: `${MODULE_ID}.settings.rollTrigger.auto`, gm: `${MODULE_ID}.settings.rollTrigger.gm` },
    onChange: () => redrawAll()
  })
  game.settings.register(MODULE_ID, 'defaultStyle', {
    name: `${MODULE_ID}.settings.defaultStyle.name`,
    hint: `${MODULE_ID}.settings.defaultStyle.hint`,
    scope: 'world', config: true, type: String, default: 'bank',
    choices: { bank: `${MODULE_ID}.settings.defaultStyle.bank`, ledger: `${MODULE_ID}.settings.defaultStyle.ledger` },
    onChange: () => { redrawAll(); game.modules.get('vtm-chronicle-phone')?.api?.refreshHomeScreens?.() }
  })
  game.settings.register(MODULE_ID, 'largeThreshold', {
    name: `${MODULE_ID}.settings.largeThreshold.name`,
    hint: `${MODULE_ID}.settings.largeThreshold.hint`,
    scope: 'world', config: true, type: Number, default: 10000
  })
  game.settings.register(MODULE_ID, 'moneyTable', {
    scope: 'world', config: false, type: Object, default: foundry.utils.deepClone(DEFAULT_TABLE),
    onChange: () => redrawAll()
  })
})

/**
 * For other modules (Night Desk): a character's money at a glance, and a way to open their account.
 *   api.summary(actor)     -> { hasAccount, style, tier, dots, balance, balanceText, savings, savingsText, strain, frozen, waiting, prompted }
 *     (balance is checking; savings is the second account, 0.2.0)
 *   api.openAccount(actor) -> opens the GM's phone on that character's account
 */
function summary (actor) {
  if (!actor) return null
  const acct = getAccount(actor)
  const style = styleOf(actor)
  const dots = resourcesDots(actor)
  return {
    hasAccount: hasAccount(actor),
    style,
    tier: TIER_NAMES[style]?.[dots] ?? '',
    dots,
    balance: acct.balance,
    balanceText: money(acct.balance),
    savings: acct.savings,
    savingsText: money(acct.savings),
    strain: acct.strain ?? 0,
    frozen: !!acct.frozen,
    // waiting on the Storyteller: payments to let through, and a failed roll to confirm
    waiting: (acct.pending ?? []).filter(p => p.status === 'review').length + (acct.lowerAsk ? 1 : 0),
    // waiting on the player: a roll they've been asked to make
    prompted: (acct.pending ?? []).filter(p => p.status === 'prompted').length
  }
}

async function openAccount (actor) {
  const phone = game.modules.get('vtm-chronicle-phone')?.api
  if (!phone || !actor) return
  if (!phone.isOpen) await phone.open?.()
  await phone.mainView?.openApp(MODULE_ID, { actorId: actor.id })
}

Hooks.once('ready', () => {
  game.modules.get(MODULE_ID).api = {
    summary,
    openAccount,
    /** GM: pay money into a character's account (Suite links: brand deals). */
    deposit: ({ actorId, amount, from = '', meta = '', account = 'checking' }) => (game.user.isGM ? request('stPost', { actorId, kind: 'deposit', name: from, amount, meta, account }) : Promise.resolve({ status: 'error' })),
    /** 0.1.6 (GM): a charge from a merchant on a character's account (Night Desk's timed drops). */
    charge: ({ actorId, amount, from = '', meta = '', account = 'checking' }) => (game.user.isGM ? request('stPost', { actorId, kind: 'charge', name: from, amount, meta, account }) : Promise.resolve({ status: 'error' })),
    /**
     * 0.4.0: pay a recurring bill (the Lifestyle app). Anyone may ask for a character they own; a
     * player's request goes to the lead GM. { actorId, payee, amount, meta, from: checking|savings|cash }
     * -> { status: 'paid' | 'covered' | 'declined' | 'offline' | 'error', reason? }
     */
    payBill: (spec) => request('bill', spec ?? {}),
    /**
     * 0.4.1 (GM): monthly income for these characters (default: every player-owned one, like
     * "Payday for all"). { actorIds?, month: 'YYYY-MM', skipPaid, meta } -> { status, count }.
     * Lifestyle 0.2 calls it on the 1st of each chronicle month with skipPaid.
     */
    payday: ({ actorIds = null, month = null, skipPaid = false, meta = null } = {}) => (game.user.isGM
      ? request('payday', { actorIds: actorIds ?? chronicleActors().filter(x => x.hasPlayerOwner).map(x => x.id), month, skipPaid, meta })
      : Promise.resolve({ status: 'error' })),
    /** 0.4.2: a character's monthly pay (the Storyteller's own amount, else the money table's). */
    payOf: (actor) => (actor ? payOf(actor) : 0),
    /** 0.4.2 (GM): set a character's monthly pay; null = back to the money table. */
    setPay: ({ actorId, pay = null }) => (game.user.isGM ? request('stPay', { actorId, pay }) : Promise.resolve({ status: 'error' })),
    /** GM: a bank message on the character's owners' phones. */
    notice: (actorId, body, title) => noticeOwner(actorId, body, title)
  }
  injectStylesheet()
  listenSocket()
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})

function styleFor (user, pinnedActor) {
  const actor = pinnedActor ?? (user?.isGM ? null : user?.character)
  return actor ? styleOf(actor) : 'bank'
}

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  setPhone(phone)
  phone.registerApp({
    id: MODULE_ID,
    // The icon follows the character: the bank's in-world name, or a notebook called "Ledger".
    // The GM's own phone (the Storyteller desk) always shows the bank.
    label: (user, pinnedActor) => words(styleFor(user, pinnedActor)).title ?? bankName(),
    icon: (user, pinnedActor) => words(styleFor(user, pinnedActor)).icon,
    order: 35,
    color: (user, pinnedActor) => words(styleFor(user, pinnedActor)).color,
    adminAccess: true,
    wide: true,
    badge: (user, pinnedActor) => {
      const actor = pinnedActor ?? user?.character
      const acct = actor?.getFlag?.(MODULE_ID, 'account')
      return (acct?.pending ?? []).filter(p => p.status === 'prompted').length
    },
    render: (contentEl, context) => {
      injectStylesheet()
      // The GM's own main phone is the Storyteller desk. An NPC phone, or a GM looking at a
      // player's phone, shows that character's own bank.
      const storyteller = game.user.isGM && !context.isNpcPhone && context.user?.id === game.user.id
      const actor = storyteller ? null : context.actor
      const token = foundry.utils.randomID()
      contentEl.dataset.mmbMount = token
      const params = context.params ?? {}
      const state = storyteller ? { screen: params.actorId ? 'account' : 'list', actorId: params.actorId ?? null } : { screen: 'home' }
      const mount = { el: contentEl, token, actorId: actor?.id ?? null, storyteller, state, draw: null }
      const ctx = { phone, user: context.user, isNpcPhone: context.isNpcPhone, rerender: () => mount.draw() }
      mount.draw = () => {
        if (!contentEl.isConnected || contentEl.dataset.mmbMount !== token) { mounts.delete(mount); return }
        try {
          if (storyteller) renderStoryteller(contentEl, state, ctx)
          else renderPlayer(contentEl, actor, state, ctx)
        } catch (err) {
          console.error(`${MODULE_ID} | render failed`, err)
        }
      }
      mounts.add(mount)
      mount.draw()
    }
  })
  game.modules.get('vtm-chronicle-core')?.api?.registerModule?.(MODULE_ID, { title: `Phone: Bank (${bankName()})` })
})

// Any change to an account, or to the Resources background behind it, redraws the open app.
Hooks.on('updateActor', (actor, changes) => {
  if (foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`)) {
    redrawAll(actor.id)
    const phone = game.modules.get('vtm-chronicle-phone')?.api
    // A prompted roll changes the badge. (A style change swaps the icon the next time the home screen draws.)
    phone?.refreshHomeScreens?.()
  }
})
const itemChanged = (item) => { if (item.parent?.documentName === 'Actor' && item.type === 'feature') redrawAll(item.parent.id) }
Hooks.on('updateItem', itemChanged)
Hooks.on('createItem', itemChanged)
Hooks.on('deleteItem', itemChanged)
