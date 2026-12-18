/**
 * VtM Chronicle Suite — Phone: Holdings
 *
 * Own the city one building at a time. Players rent, mortgage, buy or claim havens, fronts, clubs
 * and blood sources on their phone; fronts fill a safe with cash every night, clubs and blood
 * sources bring back regulars to feed on, havens put Haven dots on the sheet, and every place brings
 * its merits and flaws. Rent, mortgages, tax and running costs are Lifestyle bills. The Storyteller
 * answers offers, writes listings (by hand or with the Forge's AI), hits places, and runs the night
 * (Night Desk's Dusk runs it by itself, with raids for owners who are running hot).
 *
 *   rules.js        pure rules and the starting Las Vegas catalog
 *   citymap.js      the drawn city map (For sale map, placing a listing)
 *   store.js        the world state, ops through the lead GM, Bank / Lifestyle / Maps / sheet / Heat / Hustle / wire links
 *   player-view.js  the player's app
 *   st-view.js      the Storyteller's side
 */

import { MODULE_ID, listenSocket, request, setPhone, getState, havensOf, havenFor, sleeperChoices, propsOf, isLeadGM, onOverdue, onJob, esc } from './store.js'
import { renderPlayer, readyCount, widgetFacts, sparkline, unreadCount } from './player-view.js'
import { usd, shortUsd } from './rules.js'
import { renderStoryteller } from './st-view.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const mounts = new Set()

function redrawAll () {
  for (const m of [...mounts]) {
    if (!m.el.isConnected || m.el.dataset.hxMount !== m.token) { mounts.delete(m); continue }
    if (m.state.busy) continue
    m.draw()
  }
}

function injectStylesheet () {
  const href = `modules/${MODULE_ID}/styles/holdings.css`
  if (document.querySelector(`link[href$="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'state', {
    scope: 'world', config: false, type: Object, default: {},
    onChange: () => {
      redrawAll()
      game.modules.get('vtm-chronicle-phone')?.api?.refreshHomeScreens?.()
      Hooks.callAll('vtmHoldingsChanged')
    }
  })
  game.settings.register(MODULE_ID, 'inbox', {
    scope: 'world', config: false, type: Object, default: { items: [] },
    onChange: () => { redrawAll(); game.modules.get('vtm-chronicle-phone')?.api?.refreshHomeScreens?.() }
  })
  game.settings.register(MODULE_ID, 'realtorName', {
    name: 'Realtor name',
    hint: 'The in-world agency whose name is on the listings and the offer letters.',
    scope: 'world', config: true, type: String, default: 'Silver State Realty',
    onChange: () => redrawAll()
  })
  game.settings.register(MODULE_ID, 'autoNight', {
    name: 'Run the night at Dusk',
    hint: 'When Night Desk starts a new night, every place earns its takings and its regulars come back. Off: use Run night on the Storyteller\'s Airbnb app.',
    scope: 'world', config: true, type: Boolean, default: true
  })
  game.settings.register(MODULE_ID, 'raids', {
    name: 'Raids at Dusk',
    hint: 'When the night runs, a place whose owner has Heat may be raided (Heat 1: 1%, up to Heat 5: 20% a night; security and a ghoul on the door lower it). A raided business loses its safe and closes; a haven is tossed and loses a Haven dot until fixed. Needs the Heat module.',
    scope: 'world', config: true, type: Boolean, default: true
  })
  game.settings.register(MODULE_ID, 'raidScale', {
    name: 'Raid odds',
    hint: 'Multiplies the raid chance. 1 is normal, 0.5 half as often, 2 twice as often.',
    scope: 'world', config: true, type: Number, default: 1, range: { min: 0, max: 3, step: 0.25 }
  })
  game.settings.register(MODULE_ID, 'autoApprove', {
    name: 'Close deals without the Storyteller',
    hint: 'A rent, a mortgage the player rolled for, a cash purchase or a claim goes through as soon as it is made (charged, keys handed over, sheet and bills added). Off: every deal waits in your Holdings inbox.',
    scope: 'world', config: true, type: Boolean, default: false
  })
  game.settings.register(MODULE_ID, 'sounds', {
    name: 'Cash register sound',
    hint: 'A short ka-ching when you collect the takings.',
    scope: 'client', config: true, type: Boolean, default: true
  })
  game.settings.register(MODULE_ID, 'herdSlakes', {
    name: 'Feeding on regulars slakes Hunger',
    hint: 'Feed lowers the character\'s Hunger by one (never below 1). Off: Feed only posts to chat and you change Hunger yourself.',
    scope: 'world', config: true, type: Boolean, default: true
  })
})

/** Night Desk's night counter, when it is installed. */
function deskNight () {
  try { return Number(game.settings.get('vtm-chronicle-nightdesk', 'desk')?.night) || null } catch { return null }
}

let lastSeenNight = null
function maybeRunNight (night) {
  if (!isLeadGM() || game.settings.get(MODULE_ID, 'autoNight') === false) return
  if (!night || night === lastSeenNight) return
  lastSeenNight = night
  request('stRunNight', { night }).catch(err => console.warn(`${MODULE_ID} | night run failed`, err))
}

Hooks.once('ready', () => {
  injectStylesheet()
  listenSocket()
  lastSeenNight = deskNight()
  // A fresh install starts counting from tonight, so the first Dusk pays one night, not every night so far.
  if (isLeadGM() && getState().lastNight == null && lastSeenNight) {
    request('stRunNight', { night: lastSeenNight, force: true }).catch(() => {})
  }
  // Dusk on Night Desk: from the wire (any GM pressing it on this client) and from the desk setting changing (any GM anywhere).
  const w = game.modules.get('vtm-chronicle-core')?.api?.wire
  w?.on?.('night.dusk', (e) => maybeRunNight(Number(e?.data?.night) || deskNight()))
  // Lifestyle: two missed rent or mortgage payments evict. Hustle: a job at a place, done or blown.
  w?.on?.('lifestyle.overdue', (e) => onOverdue(e).catch(err => console.warn(`${MODULE_ID} | eviction failed`, err)))
  w?.on?.('job.done', (e) => onJob(e, 'done').catch(() => {}))
  w?.on?.('job.failed', (e) => onJob(e, 'failed').catch(() => {}))
  game.modules.get(MODULE_ID).api = {
    /** Where a character can lie low: [{ id, name, lat, lng, haven, upgrades, ownerId }] (their own and their coteries'). */
    havensOf,
    /** Every place a character holds (own + coterie). */
    propsOf: (actorOrId) => propsOf(typeof actorOrId === 'string' ? game.actors.get(actorOrId) : actorOrId),
    /** The whole state (listings, places, requests). */
    state: getState,
    /** GM: a raid, robbery or shakedown on a place. { propId, why, closeFor } */
    hit: (spec) => request('stHit', spec),
    /** GM: hand a listing to a character or coterie. tenure own | rent | mortgage | squat; bills: put its bills on Lifestyle. */
    grant: (listingId, ownerId, { sheet = true, tenure = 'own', bills = false, quiet = false } = {}) => request('stGrant', { listingId, ownerId, sheet, tenure, bills, quiet }),
    /** The coterie's haven (a place it holds that someone lives in), or null. Coteries shows it as the coterie's Haven. */
    havenFor: (coterieId) => havenFor(coterieId),
    /** Change a place's haven side: { sleepers: [actorId], traits: [{kind, name, dots, note}], havenText, ownerNotes }. */
    setHaven: (propId, patch, actorId = null) => request('setHaven', { propId, actorId, patch }),
    /** Who could sleep at a place (actors). */
    sleeperChoices: (propId) => { const p = getState().props.find(x => x.id === propId); return p ? sleeperChoices(p) : [] },
    /** GM: bring in the havens already on player sheets. */
    importHavens: () => request('stImport', {}),
    /** GM: run a night by hand. */
    runNight: () => request('stRunNight', { force: true }),
    /** 0.4.6, GM: add or replace a listing ({ name, type: haven|front|club|blood, area, address, blurb, price, rent, rentEvery, haven, herd, host, hidden }). Returns { status, id }. */
    saveListing: (listing) => request('stSaveListing', { listing }),
    /** 0.4.6, GM: delete a listing. */
    deleteListing: (listingId) => request('stDeleteListing', { listingId }),
    /** 0.4.8, GM: take a place away. quiet: no notice to the owner (the Forge's Undo). */
    remove: (propId, { why = '', quiet = false } = {}) => request('stRemove', { propId, why, quiet })
  }
  if (!game.modules.get('vtm-chronicle-phone')?.active) ui.notifications.error('Holdings needs the VtM Chronicle Phone module.')
})

Hooks.on('updateSetting', (s) => {
  if (s?.key === 'vtm-chronicle-nightdesk.desk') {
    const n = deskNight()
    if (n && lastSeenNight != null && n > lastSeenNight) maybeRunNight(n)
    else if (n) lastSeenNight = Math.max(lastSeenNight ?? 0, n)
  }
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  setPhone(phone)
  phone.registerApp({
    id: MODULE_ID,
    label: 'Airbnb',
    icon: 'fa-brands fa-airbnb',
    order: 37,
    color: '#ff385c',
    adminAccess: true,
    // Phone 0.32+: its own sideways layout (styles, all scoped to data-orient="wide").
    wide: true,
    badge: (user, pinnedActor) => {
      if (user?.isGM && !pinnedActor) return getState().requests.length
      const actor = pinnedActor ?? user?.character
      return actor ? readyCount(actor) + unreadCount(actor) : 0
    },
    render: (contentEl, context) => {
      injectStylesheet()
      const storyteller = game.user.isGM && !context.isNpcPhone && context.user?.id === game.user.id
      // A player with no assigned character still gets their only one (like Beast does).
      let actor = storyteller ? null : context.actor
      if (!actor && !storyteller && !context.user?.isGM) {
        const mine = chronicleActors().filter(a => a.type !== 'group' && a.testUserPermission?.(context.user, 'OWNER'))
        if (mine.length === 1) actor = mine[0]
      }
      const token = foundry.utils.randomID()
      contentEl.dataset.hxMount = token
      const params = context.params ?? {}
      const state = storyteller
        ? { tab: params.screen === 'inbox' ? 'inbox' : null }
        : params.propId ? { screen: 'prop', id: params.propId, back: 'mine' } : { screen: 'mine' }
      const mount = { el: contentEl, token, state, draw: null }
      const ctx = { phone, user: context.user, isNpcPhone: context.isNpcPhone, openApp: context.openApp, rerender: () => mount.draw() }
      mount.draw = () => {
        if (!contentEl.isConnected || contentEl.dataset.hxMount !== token) { mounts.delete(mount); return }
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
  // 0.2.0: a "My empire" home screen widget, and "Takings ready" under the lock screen clock (Phone 0.35).
  phone.registerWidget?.('holdings', {
    label: 'My empire',
    icon: 'fa-brands fa-airbnb',
    opens: MODULE_ID,
    html: ({ actor, wide }) => {
      if (!actor) return '<div class="hxw"><div class="hxw-kicker">My empire</div><div class="hxw-quiet">No character</div></div>'
      const { e, ready, state } = widgetFacts(actor)
      if (!e.count) return '<div class="hxw"><div class="hxw-kicker"><i class="fa-brands fa-airbnb"></i> Airbnb</div><div class="hxw-quiet">Nothing yet. Every vampire needs somewhere to sleep.</div></div>'
      return `<div class="hxw"><div class="hxw-kicker"><i class="fa-solid fa-key"></i> My empire</div>
        <div class="hxw-value">${esc(usd(e.safes))}</div><div class="hxw-sub">${ready ? `in ${ready} safe${ready === 1 ? '' : 's'}` : 'in the safes'}</div>
        ${wide ? `<div class="hxw-row"><span>${esc(shortUsd(e.value))} held</span><span>${esc(usd(e.nightly))}/night</span><span>${e.count} place${e.count === 1 ? '' : 's'}</span></div>${sparkline(state.history, [actor.id])}` : `<div class="hxw-sub">${esc(usd(e.nightly))} a night</div>`}</div>`
    },
    lockLabel: 'Takings ready',
    lock: ({ actor }) => {
      if (!actor) return null
      const { e, ready } = widgetFacts(actor)
      if (!e.count) return null
      return { icon: 'fa-solid fa-sack-dollar', value: shortUsd(e.safes), label: ready ? 'Takings ready' : 'In the safes' }
    }
  })
  game.modules.get('vtm-chronicle-core')?.api?.registerModule?.(MODULE_ID, { title: 'Phone: Holdings' })
})

// Hunger and coterie membership change what a player can do.
Hooks.on('updateActor', () => redrawAll())
