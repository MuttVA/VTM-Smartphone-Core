/**
 * VtM Chronicle Suite — Co-Storyteller 1.0
 *
 * Two things in one window: Run (the Session Runner: start the session, get the outline, then
 * places, SPC dialogue, encounters, events and missions on demand, all shaped by the sheets) and
 * Talk (one conversation with her: Vesper by default, a persona set in Configure Settings). Built
 * on the Forge's AI connection, Memory and records. GM only. Replaces the Forge's Co-GM tab.
 */

import { MODULE_ID } from './store.js'
import { openCoStoryteller, resetWindow } from './app.js'
import { installWatchers } from './live-world.js'
import { tonightApi } from './desk-link.js'
import { installRunnerWatchers, installRollCards, quietOnFirstLoad, goQuiet, goLoud } from './runner-world.js'
import { registerPersonaSettings } from './persona-settings.js'

const CORE_ID = 'vtm-chronicle-core'
const FORGE_ID = 'vtm-chronicle-forge'
const SIZE = 44
let pos = null

export { openCoStoryteller }
const openRunner = () => openCoStoryteller({ tab: 'run' })

// 0.10: after Start fresh / Restore, the window starts over (its conversation is in memory)
Hooks.on(`${MODULE_ID}.fresh`, async () => {
  await resetWindow()
  openCoStoryteller({ tab: 'talk' })
})

// ------------------------------------------------------------ toggle button

const clamp = (x, y) => ({ x: Math.min(Math.max(x, 8), Math.max(8, window.innerWidth - SIZE - 8)), y: Math.min(Math.max(y, 8), Math.max(8, window.innerHeight - SIZE - 8)) })
const place = (b, x, y) => { pos = clamp(x, y); b.style.left = `${pos.x}px`; b.style.top = `${pos.y}px` }

function injectToggle () {
  if (document.getElementById('vtm-cost-toggle')) return
  const b = document.createElement('button')
  b.type = 'button'
  b.id = 'vtm-cost-toggle'
  b.className = 'vtmc-fab'
  b.title = game.i18n.localize(`${MODULE_ID}.ToggleTitle`)
  b.innerHTML = '<i class="fa-solid fa-masks-theater"></i>'
  document.body.appendChild(b)
  const saved = game.settings.get(MODULE_ID, 'togglePosition') ?? { x: 16, y: 120 }
  place(b, saved.x, saved.y)
  let sx, sy, ox, oy, moved
  b.addEventListener('pointerdown', e => {
    e.preventDefault()
    b.setPointerCapture(e.pointerId)
    sx = e.clientX; sy = e.clientY; ox = pos.x; oy = pos.y; moved = false
    const move = m => { const dx = m.clientX - sx; const dy = m.clientY - sy; if (Math.hypot(dx, dy) > 6) moved = true; if (moved) place(b, ox + dx, oy + dy) }
    const up = async () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (moved) await game.settings.set(MODULE_ID, 'togglePosition', pos)
      else openCoStoryteller()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  })
  window.addEventListener('resize', () => pos && place(b, pos.x, pos.y))
}

function applyVisibility () {
  const b = document.getElementById('vtm-cost-toggle')
  if (b) b.style.display = game.modules.get(CORE_ID)?.api?.hideButtons?.() ? 'none' : ''
}

// ---------------------------------------------------------------- lifecycle

Hooks.once('init', () => {
  installRollCards() // 1.1.0: every client binds the Roll button on a roll card
  const world = (key, type, initial) => game.settings.register(MODULE_ID, key, { scope: 'world', config: false, type, default: initial })
  const client = (key, type, initial) => game.settings.register(MODULE_ID, key, { scope: 'client', config: false, type, default: initial })
  world('persona', String, '')
  world('personaName', String, '')
  world('depth', String, 'normal')
  world('night', Object, {})
  world('seeds', Object, {})
  // 0.13.0: the Session Runner (the run going now), and Quiet table (the suite's automatic texts and posts off)
  world('runner', Object, {})
  world('quietTable', Boolean, true)
  world('quietSaved', Object, {})
  world('warmStart', Boolean, true)
  world('beastWatch', Boolean, true)
  world('quietFirstDone', Boolean, false)
  registerPersonaSettings()
  client('toolMode', String, 'auto')
  client('learnedModes', Object, {})
  client('includeTable', Boolean, true)
  client('lastConversation', String, '')
  client('togglePosition', Object, null)
  client('runnerDepth', String, 'normal') // 1.5.0: the Runner's Quick / Normal / Deep dial

  game.keybindings?.register?.(MODULE_ID, 'runner', {
    name: `${MODULE_ID}.Runner.KeyOpen`,
    editable: [{ key: 'KeyR', modifiers: ['Alt', 'Shift'] }],
    restricted: true,
    onDown: () => { openRunner(); return true }
  })
  game.keybindings?.register?.(MODULE_ID, 'open', {
    name: `${MODULE_ID}.KeyOpen`,
    editable: [{ key: 'KeyK', modifiers: ['Control', 'Shift'] }],
    restricted: true,
    onDown: () => { openCoStoryteller(); return true }
  })
})

Hooks.once(`${CORE_ID}.ready`, () => {
  if (!game.user.isGM) return
  // The Forge's own api is set in this same hook, possibly after this one runs, so only check that it is on
  if (!game.modules.get(FORGE_ID)?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.NeedsForge`))
    return
  }
  injectToggle()
  applyVisibility()
  installWatchers()
  installRunnerWatchers()
  quietOnFirstLoad().catch(err => console.error(`${MODULE_ID} | quiet table`, err))
  const hide = game.modules.get(CORE_ID)?.api?.HIDE_BUTTONS_HOOK
  if (hide) Hooks.on(hide, applyVisibility)

  game.modules.get(MODULE_ID).api = {
    /** Open the window; `tab` is 'run' or 'talk'; `message` pre-fills Talk. */
    open: openCoStoryteller,
    /** 0.6: the night as the Night Desk's Tonight tab shows it, and its one-tap help. See desk-link.js. */
    tonight: tonightApi(openCoStoryteller),
    /** Open on the Run tab. */
    runner: openRunner,
    /** 0.13.0: Quiet table on (the suite's automatic texts and posts off) or off (put back). */
    quiet: on => (on === false ? goLoud() : goQuiet())
  }
  game.modules.get(CORE_ID)?.api?.registerModule?.(MODULE_ID, { title: 'Co-Storyteller' })
})

Hooks.once('ready', () => {
  if (game.user.isGM && !game.modules.get(CORE_ID)?.active) ui.notifications.error(game.i18n.localize(`${MODULE_ID}.CoreMissing`))
})
