// VtM Chronicle Suite — Night Desk. The Storyteller's dashboard for running a night: every player's Kindred at a glance (Hunger, Humanity and Stains, Health, Willpower,
// Frenzy, Compulsions) with one-click Beast actions, the chronicle's date, weather and coterie Heat, progress clocks, notes, a search across the Chronicle Library compendiums,
// and the night's log of Beast events. GM only. See desk-data.js for what it reads and desk-app.js for the window.

import { MODULE_ID, BEAST_ID, rosterUuids, clearIndexCache } from './desk-data.js'
import { NightDeskApp } from './desk-app.js'
import { CARD_TEMPLATE, popOutCard, detachCard, refreshCards, poppedUuids } from './card-window.js'
import { installDrops } from './drops.js'

const CORE_ID = 'vtm-chronicle-core'
const SIZE = 44
const DRAG = 6

let app = null

function open () {
  if (!game.user.isGM) return ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.GMOnly`))
  if (!app) app = new NightDeskApp()
  app.render(true)
  game.modules.get(CORE_ID)?.api?.ui?.sound?.('open')
}

const refresh = (parts) => { if (app?.rendered) app.render(parts ? { parts } : undefined) }

/* ---------------- the floating launcher (GM only), same drag pattern as the rest of the suite ---------------- */

function clamp (x, y) {
  return {
    x: Math.min(Math.max(x, 8), Math.max(8, window.innerWidth - SIZE - 8)),
    y: Math.min(Math.max(y, 8), Math.max(8, window.innerHeight - SIZE - 8))
  }
}

function injectButton () {
  if (document.getElementById('vtm-nightdesk-toggle')) return
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.id = 'vtm-nightdesk-toggle'
  btn.className = 'vtmc-fab'
  btn.title = game.i18n.localize(`${MODULE_ID}.WindowTitle`)
  btn.innerHTML = '<i class="fa-solid fa-moon"></i>'
  document.body.appendChild(btn)

  const saved = game.settings.get(MODULE_ID, 'togglePosition')
  let pos = clamp(Number(saved?.x ?? 16), Number(saved?.y ?? 72))
  const place = () => { btn.style.left = `${pos.x}px`; btn.style.top = `${pos.y}px` }
  place()
  window.addEventListener('resize', () => { pos = clamp(pos.x, pos.y); place() })

  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    const id = e.pointerId
    btn.setPointerCapture(id)
    const sx = e.clientX
    const sy = e.clientY
    const ox = pos.x
    const oy = pos.y
    let moved = false
    const move = (m) => {
      const dx = m.clientX - sx
      const dy = m.clientY - sy
      if (Math.hypot(dx, dy) > DRAG) { moved = true; btn.classList.add('dragging') }
      if (moved) { pos = clamp(ox + dx, oy + dy); place() }
    }
    const up = async () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      btn.releasePointerCapture(id)
      btn.classList.remove('dragging')
      if (moved) await game.settings.set(MODULE_ID, 'togglePosition', pos)
      else open()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  })
}

function applyButtonVisibility () {
  const btn = document.getElementById('vtm-nightdesk-toggle')
  if (btn) btn.style.display = game.modules.get(CORE_ID)?.api?.hideButtons?.() ? 'none' : ''
}

/* ---------------- setup ---------------- */

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'desk', { scope: 'world', config: false, type: Object, default: {}, onChange: () => refresh() })
  game.settings.register(MODULE_ID, 'togglePosition', { scope: 'client', config: false, type: Object, default: null })
  game.settings.register(MODULE_ID, 'view', { scope: 'client', config: false, type: Object, default: {} })
  game.settings.register(MODULE_ID, 'windowPosition', { scope: 'client', config: false, type: Object, default: null })
  // 0.6: timed drops (see drops.js); redraws the Drops tab when one is added, fired or removed
  game.settings.register(MODULE_ID, 'drops', { scope: 'world', config: false, type: Array, default: [], onChange: () => { if (app?.rendered && app.tab === 'drops') refresh(['side']) } })

  game.keybindings.register(MODULE_ID, 'open', {
    name: `${MODULE_ID}.keybinding.Name`,
    hint: `${MODULE_ID}.keybinding.Hint`,
    editable: [{ key: 'KeyN', modifiers: ['Shift'] }],
    restricted: true,
    onDown: () => { open(); return true }
  })

  // the card is a partial: the roster draws it per character, a popped-out card window draws one
  const load = foundry.applications.handlebars?.loadTemplates ?? globalThis.loadTemplates
  load([CARD_TEMPLATE])

  game.modules.get(MODULE_ID).api = { open, refresh, popOutCard, detachCard, openRecap: () => { open(); return app?.recapDialog() } }
})

Hooks.once('ready', () => {
  if (game.system.id !== 'wod5e' || !game.user.isGM) return
  injectButton()
  applyButtonVisibility()
  const hide = game.modules.get(CORE_ID)?.api?.HIDE_BUTTONS_HOOK
  if (hide) Hooks.on(hide, applyButtonVisibility)
  if (!game.modules.get(BEAST_ID)?.active) console.info(`${MODULE_ID} | The Beast isn't active: the roster shows tracks but no Beast actions or night log.`)

  // The roster redraws only when one of its own characters changes; the Beast's log and Tenets redraw the side panel; the chronicle clock ticks the top bar once a minute.
  Hooks.on('updateActor', (actor) => { if (rosterUuids().has(actor.uuid)) refresh(['roster']) })
  for (const h of ['createItem', 'deleteItem']) Hooks.on(h, (item) => { if (item.parent && rosterUuids().has(item.parent.uuid)) refresh(['roster']) })
  // popped-out cards (a small window, or a browser window on another screen) follow their own character
  const popRefresh = (actor) => { if (actor && poppedUuids().has(actor.uuid)) refreshCards(new Set([actor.uuid])) }
  Hooks.on('updateActor', popRefresh)
  for (const h of ['createItem', 'deleteItem']) Hooks.on(h, (item) => popRefresh(item.parent))
  Hooks.on('updateUser', () => { if (poppedUuids().size) refreshCards() })
  // 0.5.0: only the tab showing the Beast's log redraws; otherwise its badge counts up (a redraw mid-typing would lose the GM's notes)
  Hooks.on(`${BEAST_ID}.changed`, () => app?.onFeed('log'))
  Hooks.on('updateSetting', (s) => { if (/^vtm-chronicle-(phone-calendar|phone-weather|coteries)\./.test(s.key) || s.key === 'vtm-chronicle-phone-feed.heat') refresh(['night']) })
  // 0.3.0: the city. Core's Chronicle Wire redraws the City tab; a phone's SOS or location share redraws the cards.
  Hooks.on('vtm-chronicle-core.wire', () => app?.onFeed('city'))
  // Suite links: an action button run on another GM's screen shows as done here too
  Hooks.on('updateSetting', (s) => { if (s.key === 'vtm-chronicle-core.linksState') app?.onFeed('city') })
  Hooks.on('updateUser', (user, changes) => {
    const f = changes?.flags?.['vtm-chronicle-phone']
    if (f && Object.keys(f).some(k => /sos|shareLocation|here/.test(k)) && user.character && rosterUuids().has(user.character.uuid)) refresh(['roster'])
  })
  // Who's here: the scene's tokens and the Forge's Register journal (only redrawn while that tab is showing)
  const castRefresh = () => { if (app?.rendered && app.tab === 'cast') refresh(['side']) }
  for (const h of ['canvasReady', 'createToken', 'deleteToken', 'updateJournalEntry', 'updateJournalEntryPage', 'createJournalEntryPage', 'deleteJournalEntryPage']) Hooks.on(h, castRefresh)
  Hooks.on('updateActor', (actor) => { if (actor.flags?.['vtm-chronicle-forge']) castRefresh() })
  Hooks.on('updateActor', (actor) => { if (actor.type === 'group') refresh(['night']) })
  Hooks.on('createCompendium', clearIndexCache)

  // 0.6: the Storyteller's inbox follows the phone apps' stores (Messages and Nightfeed journals, Bleedr and Bank flags on Actors)
  const inboxFeed = () => app?.onFeed('inbox')
  Hooks.on('updateJournalEntry', (j) => { if (j.flags?.['vtm-chronicle-phone-messages'] || j.flags?.['vtm-chronicle-phone-feed']) inboxFeed() })
  Hooks.on('updateActor', (a, change) => { const f = change?.flags ?? {}; if (f['vtm-chronicle-phone-dating'] || f['vtm-chronicle-phone-bank']) inboxFeed() })
  // 0.6: Tonight follows the Co-Storyteller's running night
  // (its api appears in Core's ready hook, which may run after this one, so try now and again once things settle)
  let tonightHooked = false
  const hookTonight = () => {
    const t = game.modules.get('vtm-chronicle-costoryteller')?.api?.tonight
    if (tonightHooked || !t?.onChange) return
    tonightHooked = true
    t.onChange(() => app?.onFeed('tonight'))
  }
  hookTonight()
  Hooks.once(`${CORE_ID}.ready`, () => setTimeout(hookTonight, 0))
  setTimeout(hookTonight, 3000)
  // 0.6.1: Mind's Theater's set list shows at the top of Tonight
  Hooks.on('mindsTheater.setList', () => app?.onFeed('tonight'))
  // 0.6: timed drops fire from the lead GM's client
  installDrops()
  setInterval(() => refresh(['night']), 60000)

  game.modules.get(CORE_ID)?.api?.registerModule(MODULE_ID, { title: 'Night Desk' })
  console.log(`${MODULE_ID} | Ready — Shift+N or game.modules.get('${MODULE_ID}').api.open()`)
})
