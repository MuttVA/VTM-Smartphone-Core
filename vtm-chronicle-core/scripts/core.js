/**
 * VtM Chronicle Suite — Core
 *
 * This module has no user-facing features by itself. It is the "spine" the
 * rest of the suite attaches to: a shared API at
 * game.modules.get('vtm-chronicle-core').api, a registry so sibling modules
 * can announce themselves, and shared world settings.
 *
 * Sibling modules should wait for the `vtm-chronicle-core.ready` hook before
 * touching the API, since module load order across a world isn't guaranteed.
 */

import { ChronicleUI, registerUiSettings } from './ui.js'
import { ChronicleWire, registerWireSettings, primeWire } from './wire.js'
import { installBridges } from './bridges.js'
import { SuiteLinks, registerLinkSettings, installLinks } from './links.js'
import { installScrollKeeper, forget as forgetScroll } from './scroll-keep.js'
import { Portraits } from './portraits.js'
import { KeptOut, registerKeptOutSettings, installKeptOut, seedKeptOut } from './kept-out.js'

const SUITE_ID = 'vtm-chronicle-core'
const REQUIRED_SYSTEM = 'wod5e'

const ChronicleSuite = {
  id: SUITE_ID,
  modules: new Map(),

  /** Shared look-and-feel runtime: sounds, toasts, theme settings. See scripts/ui.js and DESIGN.md. */
  ui: ChronicleUI,

  /** The Chronicle Wire: one feed of tonight's city events every module posts to and listens to. See scripts/wire.js. */
  wire: ChronicleWire,
  links: SuiteLinks,

  /** 0.6.0: suite windows keep their scroll place when they redraw (scripts/scroll-keep.js). forget(el) after scrolling a box to the top on purpose. */
  scroll: { forget: forgetScroll },

  /** 0.7.0: the SPC portraits drawer (tokenizer/npc-images/SPCs), docked to a window: `await portraits.pick({ anchor, title, multi })`. See scripts/portraits.js. */
  portraits: Portraits,

  /** 0.9.0: actors kept out of the Chronicle (another chronicle's characters). keptOut.is(actorOrId), keptOut.set(actor, bool). See scripts/kept-out.js. */
  keptOut: KeptOut,
  isKeptOut: KeptOut.is,

  /**
   * Sibling suite modules call this during their own `init` so the suite
   * knows what's installed (used later for a suite-wide settings/status UI).
   */
  registerModule (id, info = {}) {
    this.modules.set(id, { id, ...info })
    console.log(`${SUITE_ID} | Registered suite module: ${id}`)
  },

  isSystemActive () {
    return game.system.id === REQUIRED_SYSTEM
  },

  getChronicleName () {
    return game.settings.get(SUITE_ID, 'chronicleName')
  },

  getHunger (actor) {
    return actor?.system?.hunger?.value ?? null
  },

  async setHunger (actor, value) {
    if (!actor) return
    const max = actor.system?.hunger?.max ?? 5
    return actor.update({ 'system.hunger.value': Math.clamp(value, 0, max) })
  },

  /**
   * A Rouse Check (VtM 5e core rule): roll a single d10. 6-10 costs nothing;
   * 1-5 costs 1 Hunger (capped at the actor's max). Not the same as a
   * dice-pool roll, so it doesn't go through the system's normal Roll API.
   */
  async rouseCheck (actor, { flavor = 'Rouse the Blood' } = {}) {
    if (!actor) {
      ui.notifications.warn(game.i18n.localize(`${SUITE_ID}.warnings.NoActor`))
      return null
    }

    const roll = await new Roll('1d10').evaluate()
    const die = roll.terms[0].results[0].result
    const success = die >= 6

    if (!success) {
      const hunger = actor.system.hunger
      if (hunger && hunger.value < hunger.max) {
        await actor.update({ 'system.hunger.value': hunger.value + 1 })
      }
    }

    await roll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor }),
      flavor: `${flavor} — ${success
        ? game.i18n.localize(`${SUITE_ID}.rouse.Success`)
        : game.i18n.localize(`${SUITE_ID}.rouse.Failure`)}`
    })

    return { success, die }
  }
}

Hooks.once('init', () => {
  installScrollKeeper() // before anything draws
  console.log(`${SUITE_ID} | Initializing`)

  game.settings.register(SUITE_ID, 'chronicleName', {
    name: `${SUITE_ID}.settings.ChronicleName.Name`,
    hint: `${SUITE_ID}.settings.ChronicleName.Hint`,
    scope: 'world',
    config: true,
    type: String,
    default: ''
  })

  // One shared toggle every suite module's floating launcher button checks, instead of each module needing its own show/hide setting. Each module keeps working as normal —
  // this only hides the little icon that opens it. It's client-scoped, so Foundry's own `updateSetting` hook (world-settings documents only) never fires for it — the
  // setting's own onChange fires a plain Hook instead, which every sibling module listens for on this same client.
  game.settings.register(SUITE_ID, 'hideSuiteButtons', {
    name: `${SUITE_ID}.settings.HideSuiteButtons.Name`,
    hint: `${SUITE_ID}.settings.HideSuiteButtons.Hint`,
    scope: 'client',
    config: true,
    type: Boolean,
    default: false,
    onChange: (v) => Hooks.callAll(ChronicleSuite.HIDE_BUTTONS_HOOK, v)
  })

  registerUiSettings()
  registerWireSettings()
  registerKeptOutSettings()
  installKeptOut()

  // 0.4.0: an exposure post or breach about a character raises their coterie's Heat by one
  game.settings.register(SUITE_ID, 'exposureHeat', {
    name: `${SUITE_ID}.settings.ExposureHeat.Name`,
    hint: `${SUITE_ID}.settings.ExposureHeat.Hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  })

  // 0.5.0: the suite links (spending sprees, watched money, brand deal pay, seen in public, the Jukebox)
  registerLinkSettings()

  game.modules.get(SUITE_ID).api = ChronicleSuite
})

/** True when the player has asked to hide every Chronicle Suite module's floating button. Sibling modules call this, and listen for `Hooks.on(ChronicleSuite.HIDE_BUTTONS_HOOK, ...)`
 * to react live, instead of each maintaining its own show/hide setting. */
ChronicleSuite.hideButtons = () => game.settings.get(SUITE_ID, 'hideSuiteButtons')
ChronicleSuite.HIDE_BUTTONS_HOOK = `${SUITE_ID}.hideSuiteButtonsChanged`

Hooks.once('ready', () => {
  if (!ChronicleSuite.isSystemActive()) {
    ui.notifications.error(game.i18n.format(`${SUITE_ID}.errors.WrongSystem`, {
      required: REQUIRED_SYSTEM,
      actual: game.system.id
    }))
    return
  }

  primeWire()
  installBridges()
  seedKeptOut().catch(err => console.error(`${SUITE_ID} | keep out failed`, err))
  try { installLinks() } catch (err) { console.error(`${SUITE_ID} | the suite links failed to start`, err) }

  console.log(`${SUITE_ID} | Ready — API available at game.modules.get('${SUITE_ID}').api`)
  Hooks.callAll(`${SUITE_ID}.ready`, ChronicleSuite)
})
