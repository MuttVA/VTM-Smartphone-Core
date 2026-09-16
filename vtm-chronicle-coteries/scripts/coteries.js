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
  addMember,
  removeMember,
  setVisibility
} from './coterie-data.js'
import { CoterieDirectoryApp } from './coterie-app.js'

const CORE_ID = 'vtm-chronicle-core'
const REQUIRED_SYSTEM = 'wod5e'

let directoryApp = null

function openDirectory () {
  if (!directoryApp) directoryApp = new CoterieDirectoryApp()
  directoryApp.render(true)
}

/** A small persistent toggle, matching the phone suite's own proven "fixed button appended to body" pattern rather than the scene-controls/sidebar-injection APIs (whose exact V13+ shape isn't something this project has verified elsewhere) — top-left, clear of the phone toggle's own default bottom-left position. */
function injectToggleButton () {
  if (document.getElementById('vtm-coteries-toggle')) return
  const button = document.createElement('button')
  button.type = 'button'
  button.id = 'vtm-coteries-toggle'
  button.title = game.i18n.localize(`${MODULE_ID}.WindowTitle`)
  button.innerHTML = '<i class="fa-solid fa-people-group"></i>'
  button.addEventListener('click', () => openDirectory())
  document.body.appendChild(button)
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

  addMember,
  removeMember,
  setVisibility,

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

  loadTemplates({
    'vtm-coteries-member-card': `modules/${MODULE_ID}/templates/member-card.hbs`
  })
})

Hooks.once(`${CORE_ID}.ready`, () => {
  if (game.system.id !== REQUIRED_SYSTEM) {
    ui.notifications.error(game.i18n.format(`${MODULE_ID}.errors.WrongSystem`, { actual: game.system.id }))
    return
  }

  injectToggleButton()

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

Hooks.on('deleteActor', () => refreshOpenDirectory())
