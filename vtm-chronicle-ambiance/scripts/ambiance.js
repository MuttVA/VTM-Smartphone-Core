/**
 * VtM Chronicle Suite — Ambiance
 *
 * A GM-only mood engine. See mood-data.js for the storage/playback model
 * (a real Foundry Playlist the module owns) and mood-app.js for the window.
 */

import { MODULE_ID, getPresets, triggerMood, skipTrack, silence } from './mood-data.js'
import { AmbianceApp } from './mood-app.js'

const CORE_ID = 'vtm-chronicle-core'
const REQUIRED_SYSTEM = 'wod5e'
const TOGGLE_SIZE = 44
const DRAG_THRESHOLD = 6

let app = null
let togglePosition = null

function openAmbiance () {
  if (!app) app = new AmbianceApp()
  app.render(true)
}

// ------------------------------------------------------------ toggle button
// Same draggable, position-persisting fixed button as Coteries/Forge,
// stacked below Forge's own default position so none of the three overlap.

function defaultTogglePosition () {
  return { x: 16, y: 120 }
}

function clampTogglePosition (x, y) {
  const maxX = window.innerWidth - TOGGLE_SIZE - 8
  const maxY = window.innerHeight - TOGGLE_SIZE - 8
  return { x: Math.min(Math.max(x, 8), Math.max(8, maxX)), y: Math.min(Math.max(y, 8), Math.max(8, maxY)) }
}

function setTogglePosition (button, x, y) {
  togglePosition = clampTogglePosition(x, y)
  button.style.left = `${togglePosition.x}px`
  button.style.top = `${togglePosition.y}px`
}

function restoreTogglePosition (button) {
  const saved = game.settings.get(MODULE_ID, 'togglePosition')
  const { x, y } = saved ?? defaultTogglePosition()
  setTogglePosition(button, x, y)
}

function makeToggleDraggable (button) {
  let startX, startY, originX, originY, moved, pointerId

  button.addEventListener('pointerdown', (event) => {
    event.preventDefault()
    pointerId = event.pointerId
    button.setPointerCapture(pointerId)
    startX = event.clientX
    startY = event.clientY
    originX = togglePosition?.x ?? 16
    originY = togglePosition?.y ?? 120
    moved = false

    const onMove = (moveEvent) => {
      const dx = moveEvent.clientX - startX
      const dy = moveEvent.clientY - startY
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        moved = true
        button.classList.add('dragging')
      }
      if (moved) setTogglePosition(button, originX + dx, originY + dy)
    }

    const onUp = async () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      button.releasePointerCapture(pointerId)
      button.classList.remove('dragging')
      if (moved) await game.settings.set(MODULE_ID, 'togglePosition', togglePosition)
      else openAmbiance()
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  })
}

function injectToggleButton () {
  if (document.getElementById('vtm-ambiance-toggle')) return
  const button = document.createElement('button')
  button.type = 'button'
  button.id = 'vtm-ambiance-toggle'
  button.title = game.i18n.localize(`${MODULE_ID}.ToggleTitle`)
  button.innerHTML = '<i class="fa-solid fa-music"></i>'
  document.body.appendChild(button)

  makeToggleDraggable(button)
  restoreTogglePosition(button)
  window.addEventListener('resize', () => {
    if (togglePosition) setTogglePosition(button, togglePosition.x, togglePosition.y)
  })
}

// ---------------------------------------------------------------- lifecycle

Hooks.once('init', () => {
  console.log(`${MODULE_ID} | Initializing`)

  game.settings.register(MODULE_ID, 'presets', { scope: 'world', config: false, type: Array, default: [] })
  game.settings.register(MODULE_ID, 'currentMood', { scope: 'world', config: false, type: String, default: '' })

  // Hidden — managed by dragging the toggle button, not a settings menu.
  game.settings.register(MODULE_ID, 'togglePosition', { scope: 'client', config: false, type: Object, default: null })
})

Hooks.once(`${CORE_ID}.ready`, () => {
  // Ambiance is a GM tool: nothing is added for players, same as Forge.
  if (!game.user.isGM) return

  if (game.system.id !== REQUIRED_SYSTEM) {
    ui.notifications.error(game.i18n.format(`${MODULE_ID}.errors.WrongSystem`, { actual: game.system.id }))
    return
  }

  injectToggleButton()

  game.modules.get(MODULE_ID).api = {
    open: openAmbiance,
    getPresets,
    triggerMood,
    skipTrack,
    silence
  }

  game.modules.get(CORE_ID)?.api?.registerModule(MODULE_ID, { title: 'Ambiance' })
  console.log(`${MODULE_ID} | Ready`)
})

Hooks.once('ready', () => {
  if (game.user.isGM && !game.modules.get(CORE_ID)?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CoreMissing`))
  }
})
