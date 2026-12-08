/**
 * VtM Chronicle Suite — Phone: Lifestyle
 *
 * A bills app tied to the Bank. Each character has a list of recurring bills (rent, a car
 * payment, insurance, a phone plan, staff...). On the chronicle date each one is due, it is drawn
 * from their Bank account; a bill that can't be paid is owed, with a late fee, and enough missed
 * payments in a row tell the Storyteller.
 *
 *   rules.js   pure rules: kinds, dates, due payments, Resources starting sets
 *   store.js   plans on Actor flags, paying through the Bank, the autopay run (lead GM)
 *   view.js    the phone screens
 */

import { MODULE_ID, runAll, getPlan, planFacts, todayKey, upsertBill, removeBill, savePlan } from './store.js'
import { renderPlan, renderList } from './view.js'
import { ordinal } from './rules.js'

const mounts = new Set()

function redrawAll (actorId = null) {
  for (const m of [...mounts]) {
    if (!m.el.isConnected || m.el.dataset.lsyMount !== m.token) { mounts.delete(m); continue }
    if (actorId && m.actorId && m.actorId !== actorId && !m.storyteller) continue
    if (m.state.busy) continue
    m.draw()
  }
}

function injectStylesheet () {
  const href = `modules/${MODULE_ID}/styles/lifestyle.css`
  if (document.querySelector(`link[href$="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'autoDraw', {
    name: 'Draw bills automatically',
    hint: 'On each bill\'s due date (the Calendar\'s chronicle date), take it from the character\'s Bank account. Off: bills only move when someone presses Pay or "Draw due bills now".',
    scope: 'world', config: true, type: Boolean, default: true,
    onChange: () => scheduleRun()
  })
  // 0.2.1: no automatic payday unless the Storyteller picks a day (0.2.0 had it on, on the 1st).
  game.settings.register(MODULE_ID, 'paydayDay', {
    name: 'Automatic payday',
    hint: 'Off: payday is only the Bank\'s Payday buttons. Pick a day and every player character gets their monthly pay from the Bank on that day of each in-game month (the Calendar\'s date), before that day\'s bills. Set each character\'s amount on their Bank account page (Monthly pay). A Payday pressed by hand that month counts.',
    scope: 'world', config: true, type: Number, default: 0,
    choices: Object.fromEntries([[0, 'Off'], ...Array.from({ length: 28 }, (_, i) => [i + 1, `On the ${ordinal(i + 1)} of each month`])]),
    onChange: async () => {
      // A new day starts fresh (no payout the moment it's set); only the lead GM writes it.
      const lead = game.user?.isGM && (!game.users.activeGM || game.users.activeGM.id === game.user.id)
      if (lead) { try { await game.settings.set(MODULE_ID, 'paydayMonth', '') } catch {} }
      scheduleRun(); redrawAll()
    }
  })
  game.settings.register(MODULE_ID, 'paydayMonth', { scope: 'world', config: false, type: String, default: '' })
  game.settings.register(MODULE_ID, 'lateFeePct', {
    name: 'Late fee (percent)',
    hint: 'Added to a payment that doesn\'t go through. Nevada caps rent late fees at 5%.',
    scope: 'world', config: true, type: Number, default: 5
  })
  game.settings.register(MODULE_ID, 'strikes', {
    name: 'Missed payments before a final notice',
    hint: 'After this many missed payments on one bill, the player gets a final notice and the Storyteller is told (eviction, repossession, shut-off: what happens is up to you).',
    scope: 'world', config: true, type: Number, default: 2
  })
})

/* ------------------------------------------------------------------ autopay timing */

let timer = null
let lastKey = null
/** Run soon (several triggers in a row make one run). */
function scheduleRun (delay = 1500) {
  clearTimeout(timer)
  timer = setTimeout(() => { runAll().catch(err => console.error(`${MODULE_ID} | autopay failed`, err)) }, delay)
}

Hooks.once('ready', () => {
  injectStylesheet()
  game.modules.get(MODULE_ID).api = {
    /** A character's plan: { bills, log }. */
    plan: (actorOrId) => getPlan(typeof actorOrId === 'string' ? game.actors.get(actorOrId) : actorOrId),
    /** { count, monthly, owed, behind } for one character. */
    facts: (actorOrId) => planFacts(typeof actorOrId === 'string' ? game.actors.get(actorOrId) : actorOrId),
    /** GM: draw every bill that's due now. */
    runNow: () => runAll({ force: true }),
    today: todayKey,
    /**
     * 0.1.1: add (or replace, by id) one bill on a character's plan; returns the saved bill. Other
     * modules tag theirs with `source` (Holdings uses 'holdings:<placeId>') and lock them.
     */
    addBill: (actorOrId, bill) => { const a = typeof actorOrId === 'string' ? game.actors.get(actorOrId) : actorOrId; return a ? upsertBill(a, bill ?? {}) : null },
    /** 0.1.1: take one bill off a plan. */
    removeBill: (actorOrId, billId) => { const a = typeof actorOrId === 'string' ? game.actors.get(actorOrId) : actorOrId; return a ? removeBill(a, billId) : null },
    /** 0.1.1: take off every bill a module added with this source. Returns how many went. */
    async removeBySource (actorOrId, source) {
      const a = typeof actorOrId === 'string' ? game.actors.get(actorOrId) : actorOrId
      if (!a || !source) return 0
      const plan = getPlan(a)
      const gone = plan.bills.filter(b => b.source === source)
      if (!gone.length) return 0
      plan.bills = plan.bills.filter(b => b.source !== source)
      await savePlan(a, plan)
      return gone.length
    }
  }
  if (!game.user.isGM) return
  lastKey = todayKey()
  scheduleRun(5000)
  // The clock may run on its own; a cheap check once a minute catches a new day, and any bill a
  // player added with a date already past.
  setInterval(() => {
    const k = todayKey()
    if (k !== lastKey) { lastKey = k; scheduleRun(500) } else scheduleRun(0)
  }, 60000)
})

// The Calendar's chronicle date moved (the GM advanced time): bills may be due.
Hooks.on('updateSetting', (s) => {
  if (s?.key === 'vtm-chronicle-phone-calendar.chronicleTime' && game.user?.isGM) {
    const k = todayKey()
    if (k !== lastKey) { lastKey = k; scheduleRun() }
  }
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phone.registerApp({
    id: MODULE_ID,
    label: 'Lifestyle',
    icon: 'fa-solid fa-house-chimney-user',
    order: 37,
    color: '#b8862f',
    adminAccess: true,
    wide: true,
    badge: (user, pinnedActor) => {
      const actor = pinnedActor ?? user?.character
      const bills = actor?.getFlag?.(MODULE_ID, 'plan')?.bills ?? []
      return bills.filter(b => Number(b.owed) > 0).length
    },
    render: (contentEl, context) => {
      injectStylesheet()
      const storyteller = game.user.isGM && !context.isNpcPhone && context.user?.id === game.user.id
      const token = foundry.utils.randomID()
      contentEl.dataset.lsyMount = token
      const params = context.params ?? {}
      const state = storyteller
        ? { screen: params.actorId ? 'home' : 'list', actorId: params.actorId ?? null }
        : { screen: 'home', actorId: context.actor?.id ?? null }
      const mount = { el: contentEl, token, storyteller, state, draw: null, get actorId () { return state.actorId } }
      const ctx = {
        phone,
        gm: storyteller,
        rerender: () => mount.draw(),
        back: () => { Object.assign(state, { screen: 'list', actorId: null, billId: null, busy: false }); mount.draw() }
      }
      mount.draw = () => {
        if (!contentEl.isConnected || contentEl.dataset.lsyMount !== token) { mounts.delete(mount); return }
        try {
          if (storyteller && (state.screen === 'list' || !state.actorId)) return renderList(contentEl, state, ctx)
          const actor = game.actors.get(state.actorId) ?? context.actor
          if (!actor) { contentEl.innerHTML = '<div class="lsy"><div class="lsy-body"><p class="lsy-dim lsy-pad">No character on this phone.</p></div></div>'; return }
          renderPlan(contentEl, actor, state, ctx)
        } catch (err) {
          console.error(`${MODULE_ID} | render failed`, err)
        }
      }
      mounts.add(mount)
      mount.draw()
    }
  })
  game.modules.get('vtm-chronicle-core')?.api?.registerModule?.(MODULE_ID, { title: 'Phone: Lifestyle' })
})

Hooks.on('updateActor', (actor, changes) => {
  if (foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`)) {
    redrawAll(actor.id)
    game.modules.get('vtm-chronicle-phone')?.api?.refreshHomeScreens?.()
  }
  // The Bank's balances show on the home screen.
  if (foundry.utils.hasProperty(changes, 'flags.vtm-chronicle-phone-bank')) redrawAll(actor.id)
})
