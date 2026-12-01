/**
 * VtM Chronicle Suite — Phone: Holdings
 *
 * Own the city one building at a time. Players buy or claim havens, fronts, clubs and blood
 * sources on their phone; fronts fill a safe with cash every night, clubs and blood sources bring
 * back regulars to feed on, havens put Haven dots on the sheet. The Storyteller answers offers,
 * hits places, and runs the night (Night Desk's Dusk runs it by itself).
 *
 *   rules.js        pure rules and the starting Las Vegas catalog
 *   store.js        the world state, ops through the lead GM, Bank / Maps / sheet / wire links
 *   player-view.js  the player's app
 *   st-view.js      the Storyteller's side
 */

import { MODULE_ID, listenSocket, request, setPhone, getState, havensOf, propsOf, isLeadGM } from './store.js'
import { renderPlayer, readyCount } from './player-view.js'
import { renderStoryteller } from './st-view.js'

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
    }
  })
  game.settings.register(MODULE_ID, 'realtorName', {
    name: 'Realtor name',
    hint: 'The in-world agency whose name is on the listings and the offer letters.',
    scope: 'world', config: true, type: String, default: 'Silver State Realty',
    onChange: () => redrawAll()
  })
  game.settings.register(MODULE_ID, 'autoNight', {
    name: 'Run the night at Dusk',
    hint: 'When Night Desk starts a new night, every place earns its takings and its regulars come back. Off: use Run night on the Storyteller\'s Holdings app.',
    scope: 'world', config: true, type: Boolean, default: true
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
  game.modules.get('vtm-chronicle-core')?.api?.wire?.on?.('night.dusk', (e) => maybeRunNight(Number(e?.data?.night) || deskNight()))
  game.modules.get(MODULE_ID).api = {
    /** Where a character can lie low: [{ id, name, lat, lng, haven, upgrades, ownerId }] (their own and their coteries'). */
    havensOf,
    /** Every place a character holds (own + coterie). */
    propsOf: (actorOrId) => propsOf(typeof actorOrId === 'string' ? game.actors.get(actorOrId) : actorOrId),
    /** The whole state (listings, places, requests). */
    state: getState,
    /** GM: a raid, robbery or shakedown on a place. { propId, why, closeFor } */
    hit: (spec) => request('stHit', spec),
    /** GM: hand a listing to a character or coterie. */
    grant: (listingId, ownerId, { sheet = true } = {}) => request('stGrant', { listingId, ownerId, sheet }),
    /** GM: run a night by hand. */
    runNight: () => request('stRunNight', { force: true })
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
    label: 'Holdings',
    icon: 'fa-solid fa-key',
    order: 37,
    color: '#b8862f',
    adminAccess: true,
    badge: (user, pinnedActor) => {
      if (user?.isGM && !pinnedActor) return getState().requests.length
      const actor = pinnedActor ?? user?.character
      return actor ? readyCount(actor) : 0
    },
    render: (contentEl, context) => {
      injectStylesheet()
      const storyteller = game.user.isGM && !context.isNpcPhone && context.user?.id === game.user.id
      // A player with no assigned character still gets their only one (like Beast does).
      let actor = storyteller ? null : context.actor
      if (!actor && !storyteller && !context.user?.isGM) {
        const mine = game.actors.filter(a => a.type !== 'group' && a.testUserPermission?.(context.user, 'OWNER'))
        if (mine.length === 1) actor = mine[0]
      }
      const token = foundry.utils.randomID()
      contentEl.dataset.hxMount = token
      const params = context.params ?? {}
      const state = storyteller
        ? { tab: params.screen === 'inbox' ? 'inbox' : null }
        : params.propId ? { screen: 'prop', id: params.propId, back: 'mine' } : { screen: 'browse' }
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
  game.modules.get('vtm-chronicle-core')?.api?.registerModule?.(MODULE_ID, { title: 'Phone: Holdings' })
})

// Hunger and coterie membership change what a player can do.
Hooks.on('updateActor', () => redrawAll())
