/**
 * VtM Chronicle Suite — Coteries
 *
 * A live, chronicle-facing coterie dossier — not a party sheet. See
 * coterie-data.js for the storage model (a real wod5e "group" Actor per
 * coterie) and coterie-app.js for the window itself.
 */

import {
  MODULE_ID,
  isCoterieActor,
  getAllCoterieActors,
  createCoterie,
  addMember,
  removeMember,
  setVisibility
} from './coterie-data.js'
import { CoterieDirectoryApp } from './coterie-app.js'
import { getDomain, updateDomain } from './domain-data.js'

const CORE_ID = 'vtm-chronicle-core'
const REQUIRED_SYSTEM = 'wod5e'
const TOGGLE_SIZE = 44
const DRAG_THRESHOLD = 6

let directoryApp = null
let togglePosition = null

function openDirectory () {
  if (!directoryApp) directoryApp = new CoterieDirectoryApp()
  directoryApp.render(true)
}

function defaultTogglePosition () {
  return { x: 16, y: 16 }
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

/** Mirrors the phone suite's own toggle-drag pattern: pointer capture, a small drag threshold to tell a click from a drag, and the resulting position persisted per-client so it survives a reload. */
function makeToggleDraggable (button) {
  let startX, startY, originX, originY, moved, pointerId

  button.addEventListener('pointerdown', (event) => {
    event.preventDefault()
    pointerId = event.pointerId
    button.setPointerCapture(pointerId)
    startX = event.clientX
    startY = event.clientY
    originX = togglePosition?.x ?? 16
    originY = togglePosition?.y ?? 16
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
      if (moved) {
        await game.settings.set(MODULE_ID, 'togglePosition', togglePosition)
      } else {
        openDirectory()
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  })
}

/** A small persistent, draggable toggle, matching the phone suite's own proven "fixed button appended to body" pattern rather than the scene-controls/sidebar-injection APIs (whose exact V13+ shape isn't something this project has verified elsewhere) — defaults top-left, clear of the phone toggle's own default bottom-left position. */
function injectToggleButton () {
  if (document.getElementById('vtm-coteries-toggle')) return
  const button = document.createElement('button')
  button.type = 'button'
  button.id = 'vtm-coteries-toggle'
  button.title = game.i18n.localize(`${MODULE_ID}.WindowTitle`)
  button.innerHTML = '<i class="fa-solid fa-people-group"></i>'
  document.body.appendChild(button)

  makeToggleDraggable(button)
  restoreTogglePosition(button)
  window.addEventListener('resize', () => {
    if (togglePosition) setTogglePosition(button, togglePosition.x, togglePosition.y)
  })
}

/** The Chronicle Suite's one shared "hide every module's floating button" toggle (vtm-chronicle-core), checked here instead of this module keeping its own show/hide setting. */
function applyButtonVisibility () {
  const button = document.getElementById('vtm-coteries-toggle')
  if (button) button.style.display = game.modules.get(CORE_ID)?.api?.hideButtons() ? 'none' : ''
}

/** Re-renders the directory window only if it's actually open, so an unrelated actor update elsewhere in the world doesn't do any work. */
function refreshOpenDirectory () {
  if (directoryApp?.rendered) directoryApp.render()
}

const CoteriesAPI = {
  getCoterie (id) {
    const actor = game.actors.get(id)
    return actor && isCoterieActor(actor) ? actor : null
  },

  /** An actor can belong to more than one coterie — this returns the first match; use getActorCoteries for all of them. */
  getActorCoterie (actor) {
    if (!actor) return null
    return getAllCoterieActors().find(c => (c.system.members ?? []).includes(actor.uuid)) ?? null
  },

  getActorCoteries (actor) {
    if (!actor) return []
    return getAllCoterieActors().filter(c => (c.system.members ?? []).includes(actor.uuid))
  },

  /** Every coterie Actor in the world (GM tools, e.g. the Forge generator's memory feed). */
  getAllCoteries () {
    return getAllCoterieActors()
  },

  /** A coterie's full Domain & Politics data (sect, territory, haven, heat, threats, resources...), or null. */
  getDomain (id) {
    const coterie = this.getCoterie(id)
    return coterie ? getDomain(coterie) : null
  },

  createCoterie,
  addMember,
  removeMember,
  setVisibility,

  /** Merge fields into a coterie's Domain & Politics data (sect, territory, haven, threats, resources...). */
  updateDomain,

  openCoterie (id) {
    if (!directoryApp) directoryApp = new CoterieDirectoryApp()
    directoryApp.selectedId = id
    directoryApp.render(true)
  },

  open: openDirectory
}

Hooks.once('init', () => {
  console.log(`${MODULE_ID} | Initializing`)

  game.settings.register(MODULE_ID, 'allowMemberRename', {
    name: `${MODULE_ID}.settings.AllowMemberRename.Name`,
    hint: `${MODULE_ID}.settings.AllowMemberRename.Hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  })

  // Hidden — managed by dragging the toggle button, not a settings menu.
  game.settings.register(MODULE_ID, 'togglePosition', {
    scope: 'client',
    config: false,
    type: Object,
    default: null
  })

  loadTemplates({
    'vtm-coteries-member-card': `modules/${MODULE_ID}/templates/member-card.hbs`,
    'vtm-coteries-domain-editor': `modules/${MODULE_ID}/templates/domain-editor.hbs`,
    'vtm-coteries-domain-view': `modules/${MODULE_ID}/templates/domain-view.hbs`
  })
})

Hooks.once(`${CORE_ID}.ready`, () => {
  if (game.system.id !== REQUIRED_SYSTEM) {
    ui.notifications.error(game.i18n.format(`${MODULE_ID}.errors.WrongSystem`, { actual: game.system.id }))
    return
  }

  injectToggleButton()
  applyButtonVisibility()
  const hideHook = game.modules.get(CORE_ID)?.api?.HIDE_BUTTONS_HOOK
  if (hideHook) Hooks.on(hideHook, applyButtonVisibility)

  game.modules.get(MODULE_ID).api = CoteriesAPI
  game.coteries = CoteriesAPI

  game.modules.get(CORE_ID)?.api?.registerModule(MODULE_ID, { title: 'Coteries' })
  console.log(`${MODULE_ID} | Ready — API available at game.coteries`)
})

Hooks.once('ready', () => {
  if (!game.modules.get(CORE_ID)?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CoreMissing`))
  }
})

Hooks.on('updateActor', (actor) => {
  if (isCoterieActor(actor) || getAllCoterieActors().some(c => (c.system.members ?? []).includes(actor.uuid))) {
    refreshOpenDirectory()
  }
})

/**
 * Works around a wod5e bug (system/ui/wod-actor-directory.js): WoDActorDirectory
 * only computes its `groups` list — which of the actors in the sidebar get the
 * folder-icon/expand treatment — once, in its constructor. Any "group" actor
 * created afterward (any group type, not just ours) never enters that list, so
 * it renders as a plain actor row until the page is reloaded and the directory
 * is rebuilt from scratch. Not something patchable from this module's own data
 * — `.groups` lives on wod5e's sidebar class — so this keeps that one array in
 * sync from the outside instead: a plain public property, feature-detected so
 * a future wod5e refactor that removes or renames it just makes this a no-op
 * rather than a crash. Applies to every group actor (wod5e's own filter is
 * `actor.type === 'group'`, with no notion of "ours"), and to every client,
 * since any connected user's own sidebar has the same stale snapshot.
 */
function syncActorDirectoryGroups () {
  const directory = ui.actors
  return Array.isArray(directory?.groups) ? directory : null
}

Hooks.on('createActor', (actor) => {
  if (actor.type !== 'group') return
  const directory = syncActorDirectoryGroups()
  if (directory && !directory.groups.some(g => g.id === actor.id)) {
    directory.groups.push(actor)
    directory.render()
  }
})

/**
 * wod5e only draws a group actor as a folder (with its members tucked inside)
 * when the group sits at the top level of the Actors sidebar: its
 * WoDActorDirectory reads game.actors.tree.entries, which holds root-level
 * actors only. A group that ends up inside a Foundry folder turns into a plain
 * actor row with the hooded default icon, and its members spill out beside it.
 * So group actors (any group, not just ours) are kept at the root: a folder is
 * stripped on create and on move, and the active GM moves any stray group back
 * to the top on load.
 */
Hooks.on('preCreateActor', (actor) => {
  if (actor.type === 'group' && actor.folder) actor.updateSource({ folder: null })
})

Hooks.on('preUpdateActor', (actor, changes) => {
  if (actor.type !== 'group' || !changes.folder) return
  changes.folder = null
  ui.notifications.info(game.i18n.format(`${MODULE_ID}.warnings.GroupStaysAtTop`, { name: actor.name }))
})

Hooks.once('ready', async () => {
  if (!game.users.activeGM?.isSelf) return
  const stray = game.actors.filter(a => a.type === 'group' && a.folder)
  if (!stray.length) return
  await Actor.updateDocuments(stray.map(a => ({ _id: a.id, folder: null })))
  console.log(`${MODULE_ID} | Moved ${stray.length} group actor(s) back to the top of the Actors sidebar: ${stray.map(a => a.name).join(', ')}`)
  ui.actors?.render()
})

Hooks.on('deleteActor', (actor) => {
  const directory = syncActorDirectoryGroups()
  if (directory) {
    const index = directory.groups.findIndex(g => g.id === actor.id)
    if (index >= 0) directory.groups.splice(index, 1)
  }
  refreshOpenDirectory()
})
