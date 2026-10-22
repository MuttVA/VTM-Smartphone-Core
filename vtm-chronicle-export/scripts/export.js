/**
 * VtM Chronicle Suite — Export
 *
 * A GM tool: tick any number of Actors in a checklist and download each one
 * as Foundry's own native Actor JSON — the exact same file the sidebar's
 * right-click "Export Data" produces for one Actor — instead of doing that
 * one right-click at a time. See export-data.js for the export loop itself
 * and export-app.js for the window.
 */

import { MODULE_ID, exportActors } from './export-data.js'
import { ExportApp } from './export-app.js'

const CORE_ID = 'vtm-chronicle-core'
const REQUIRED_SYSTEM = 'wod5e'
const TOGGLE_SIZE = 44
const DRAG_THRESHOLD = 6

let app = null
let togglePosition = null

function openExport () {
  if (!app) app = new ExportApp()
  app.render(true)
}

// ------------------------------------------------------------ toggle button
// Same draggable, position-persisting fixed button as Coteries/Forge/Ambiance,
// stacked below Ambiance's own default position so none of the four overlap.

function defaultTogglePosition () {
  return { x: 16, y: 172 }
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
    originY = togglePosition?.y ?? 172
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
      else openExport()
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  })
}

function injectToggleButton () {
  if (document.getElementById('vtm-export-toggle')) return
  const button = document.createElement('button')
  button.type = 'button'
  button.id = 'vtm-export-toggle'
  button.title = game.i18n.localize(`${MODULE_ID}.ToggleTitle`)
  button.innerHTML = '<i class="fa-solid fa-file-export"></i>'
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

  // Hidden — managed by dragging the toggle button, not a settings menu.
  game.settings.register(MODULE_ID, 'togglePosition', { scope: 'client', config: false, type: Object, default: null })
})

Hooks.once(`${CORE_ID}.ready`, () => {
  // Export is a GM tool: nothing is added for players, same as Forge/Ambiance.
  if (!game.user.isGM) return

  if (game.system.id !== REQUIRED_SYSTEM) {
    ui.notifications.error(game.i18n.format(`${MODULE_ID}.errors.WrongSystem`, { actual: game.system.id }))
    return
  }

  injectToggleButton()

  game.modules.get(MODULE_ID).api = {
    open: openExport,
    exportActors
  }

  game.modules.get(CORE_ID)?.api?.registerModule(MODULE_ID, { title: 'Export' })
  console.log(`${MODULE_ID} | Ready`)
})

Hooks.once('ready', () => {
  if (game.user.isGM && !game.modules.get(CORE_ID)?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CoreMissing`))
  }
})
