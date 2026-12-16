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
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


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
/**
 * Debounced: adding one member fires two Actor updates (the coterie's member
 * list, then the member's own system.group), and dragging people in one after
 * another fires a burst of them. Re-rendering the whole window (every member
 * card, Health Doll and Willpower Eye) on each one made it lag, so a burst
 * now collapses into a single re-render.
 */
const refreshOpenDirectory = foundry.utils.debounce(() => {
  if (directoryApp?.rendered) directoryApp.render()
}, 120)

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
 * Group actors (coteries, cells, packs, organizations: any wod5e "group") in
 * the Actors sidebar. wod5e's WoDActorDirectory (system/ui/wod-actor-directory.js)
 * turns each entry of its `groups` array into a folder-like row with the
 * members tucked inside, then moves that row to the very top of the list. Two
 * problems with that, both fixed from out here:
 *
 * 1. It fills `groups` once, in its constructor, so a group created later
 *    shows as a plain actor row until a reload.
 * 2. It only looks at root-level actors, and it always moves the row to the
 *    top. A group kept inside a Foundry folder turned into a plain actor row
 *    with the hooded icon, and its members spilled out beside it.
 *
 * So `groups` becomes a live getter over the root-level groups (wod5e keeps
 * drawing those exactly as before), and groups inside a folder get the same
 * folder-like treatment here, in place, so they stay inside their folder and
 * can be dragged between folders like any actor. Feature-detected: if a
 * future wod5e drops `.groups`, none of this runs.
 */
const rootGroups = () => chronicleActors().filter(a => a.type === 'group' && !a.folder)

function installLiveGroupList () {
  const directory = ui.actors
  if (!directory || !('groups' in directory)) return
  Object.defineProperty(directory, 'groups', { configurable: true, get: rootGroups, set: () => {} })
  directory.render()
}

Hooks.once('ready', installLiveGroupList)

function escapeHtml (text) {
  const div = document.createElement('div')
  div.textContent = text ?? ''
  return div.innerHTML
}

function drawNestedGroup (html, group) {
  const groupElement = html.querySelector(`.directory-item[data-entry-id='${group.id}']`)
  if (!groupElement || groupElement.classList.contains('group-item')) return

  groupElement.setAttribute('data-uuid', `Actor.${group.id}`)
  groupElement.classList.remove('entry')
  groupElement.classList.add('group-item', 'flexcol', 'document')
  if (group.system?.collapsed && game.user.isGM) groupElement.classList.add('collapsed')

  groupElement.querySelectorAll(':scope > .entry-name, :scope > .thumbnail').forEach(el => el.remove())
  groupElement.insertAdjacentHTML('beforeend', `
    <header class="group-header ${escapeHtml(group.system?.groupType)} flexrow">
      <h3 class="noborder"><i class="fas fa-folder-open fa-fw"></i> ${escapeHtml(group.name)}</h3>
      <a class="create-button open-sheet" data-uuid="Actor.${group.id}" title="${escapeHtml(game.i18n.localize('WOD5E.OpenSheet'))}"><i class="fas fa-user"></i></a>
    </header>
    <ol class="subdirectory"></ol>`)

  groupElement.querySelector(':scope > .group-header')?.addEventListener('click', async (event) => {
    event.preventDefault()
    groupElement.classList.toggle('collapsed')
    if (game.user.isGM) await group.update({ 'system.collapsed': !group.system.collapsed })
  })
  groupElement.querySelector(':scope > .group-header .open-sheet')?.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    group.sheet.render(true)
  })

  const list = groupElement.querySelector(':scope > .subdirectory')
  for (const uuid of group.system?.members ?? []) {
    const member = fromUuidSync(uuid)
    const memberElement = member && html.querySelector(`.directory-item[data-entry-id='${member.id}']`)
    if (memberElement && !memberElement.contains(groupElement)) list.appendChild(memberElement)
  }

  const ownershipViewer = groupElement.querySelector(':scope > .ownership-viewer')
  const header = groupElement.querySelector(':scope > .group-header')
  if (ownershipViewer && header) header.appendChild(ownershipViewer)
}

Hooks.on('renderActorDirectory', (app, element) => {
  if (!('groups' in app)) return
  const html = element instanceof HTMLElement ? element : element?.[0]
  if (!html) return
  for (const group of chronicleActors().filter(a => a.type === 'group' && a.folder)) drawNestedGroup(html, group)
  showLinkedMembers(html)
})

/**
 * Foundry draws one sidebar row per actor, so a character who belongs to
 * several groups could only ever sit under one of them. After wod5e (and
 * drawNestedGroup) have moved each real row under a group, every other group
 * that lists that character gets a linked copy of the row: same portrait and
 * name, marked with a link icon. The copy has no data-entry-id, so Foundry's
 * own handlers (context menu, search, folder drops) leave it alone; it gets
 * its own click (open the sheet) and drag (same drag data as the actor).
 */
function showLinkedMembers (html) {
  for (const group of chronicleActors().filter(a => a.type === 'group')) {
    const groupElement = html.querySelector(`.group-item[data-entry-id='${group.id}']`)
    const list = groupElement?.querySelector(':scope > .subdirectory')
    if (!list) continue
    for (const uuid of group.system?.members ?? []) {
      const member = fromUuidSync(uuid)
      if (!member) continue
      if (list.querySelector(`:scope > [data-entry-id='${member.id}'], :scope > [data-linked-entry-id='${member.id}']`)) continue
      const real = html.querySelector(`.directory-item[data-entry-id='${member.id}']`)
      if (!real) continue
      list.appendChild(linkedCopy(real, member))
    }
  }
}

function linkedCopy (real, actor) {
  const copy = real.cloneNode(true)
  copy.removeAttribute('data-entry-id')
  copy.removeAttribute('data-document-id')
  copy.dataset.linkedEntryId = actor.id
  copy.classList.add('vtm-coterie-linked')
  copy.querySelectorAll('[data-entry-id], [data-document-id]').forEach(el => { el.removeAttribute('data-entry-id'); el.removeAttribute('data-document-id') })
  const name = copy.querySelector('.entry-name')
  if (name) {
    name.insertAdjacentHTML('beforeend', '<i class="fas fa-link vtm-coterie-linked-icon"></i>')
    name.title = game.i18n.localize(`${MODULE_ID}.LinkedEntryTip`)
  }
  copy.setAttribute('draggable', 'true')
  copy.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    actor.sheet.render(true)
  })
  copy.addEventListener('contextmenu', (event) => event.stopPropagation())
  copy.addEventListener('dragstart', (event) => {
    event.stopPropagation()
    event.dataTransfer.setData('text/plain', JSON.stringify(actor.toDragData()))
  })
  return copy
}

Hooks.on('deleteActor', () => refreshOpenDirectory())
// Holdings (the phone's property app) changed: the coterie's Haven may be shown from there.
Hooks.on('vtmHoldingsChanged', () => refreshOpenDirectory())
