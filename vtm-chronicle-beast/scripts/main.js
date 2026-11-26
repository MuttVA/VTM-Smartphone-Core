// VtM Chronicle Suite — The Beast. Hunger, Frenzy, Stains and Compulsions, played out at the table instead of tracked by hand. See rules.js for the math, mechanics.js for the actions,
// watch.js for what happens on its own, and cards.js for the chat cards and the night log the Night Desk reads.

import { MODULE_ID, readBeast, isKindred, playerKindred, setHunger } from './actor.js'
import { bindCardButtons, getLog, clearLog, postCard } from './cards.js'
import {
  listenSocket, routePrompt, promptFrenzy, rollFrenzy, beginFrenzy, endFrenzy, openFrenzyCaller,
  applyStains, removeStains, openStainDialog, getTenets, promptRemorse, rollRemorse, callRemorse,
  rollCompulsion, resolveCompulsion, rouse, slake
} from './mechanics.js'
import { startWatching, refreshScreen } from './watch.js'
import { ownsHeartbeat, resetSounds } from './sounds.js'
import * as rules from './rules.js'

const CORE_ID = 'vtm-chronicle-core'

const DEFAULT_TENETS = [
  'Keep the Masquerade.',
  'Do not kill the innocent.',
  'Never feed on the unwilling.',
  'Honor your word, even to the Damned.'
].join('\n')

const API = {
  rules,
  readBeast,
  isKindred,
  playerKindred,
  // Hunger
  rouse,
  slake,
  setHunger,
  // Frenzy
  callFrenzy: (actor, opts) => routePrompt(actor, 'frenzy', opts),
  openFrenzyCaller,
  promptFrenzy,
  rollFrenzy,
  beginFrenzy,
  endFrenzy,
  // Humanity
  applyStains,
  removeStains,
  openStainDialog,
  getTenets,
  promptRemorse,
  rollRemorse,
  callRemorse,
  // Compulsions
  rollCompulsion,
  resolveCompulsion,
  // The night log and a free-text card (the Night Desk's "close the night" uses it)
  getLog,
  clearLog,
  postCard,
  // Sound: true while the Beast is drawing the Hunger 5 / Frenzy heartbeat itself, so Ambiance's music muffle skips its own
  ownsHeartbeat
}

function registerSettings () {
  const S = (key, data) => game.settings.register(MODULE_ID, key, {
    name: `${MODULE_ID}.settings.${key}.Name`,
    hint: `${MODULE_ID}.settings.${key}.Hint`,
    ...data
  })
  S('cardVisibility', {
    scope: 'world',
    config: true,
    type: String,
    choices: {
      owners: `${MODULE_ID}.settings.cardVisibility.Owners`,
      public: `${MODULE_ID}.settings.cardVisibility.Public`
    },
    default: 'owners'
  })
  S('autoCompulsion', { scope: 'world', config: true, type: Boolean, default: false })
  S('autoHungerFrenzy', { scope: 'world', config: true, type: Boolean, default: false })
  S('degenerationDamage', { scope: 'world', config: true, type: Boolean, default: true })
  S('announceHunger', { scope: 'world', config: true, type: Boolean, default: true })
  S('tenets', { scope: 'world', config: true, type: String, default: DEFAULT_TENETS, onChange: () => Hooks.callAll(`${MODULE_ID}.changed`) })
  S('vignette', { scope: 'client', config: true, type: Boolean, default: true, onChange: () => refreshScreen() })
  S('hungerSounds', { scope: 'client', config: true, type: Boolean, default: true, onChange: () => { resetSounds(); refreshScreen() } })
  game.settings.register(MODULE_ID, 'nightLog', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
    onChange: () => Hooks.callAll(`${MODULE_ID}.changed`)
  })
}

/** What each chat-card button does. Owner/GM gating is in cards.js. */
const BUTTONS = {
  'compulsion': (m, actor) => actor && rollCompulsion(actor, { cause: m.getFlag(MODULE_ID, 'event')?.title ?? '' }),
  'clear-compulsion': (m, actor) => actor && resolveCompulsion(actor),
  'end-frenzy': (m, actor) => actor && endFrenzy(actor),
  'hunger-frenzy': (m, actor) => actor && routePrompt(actor, 'frenzy', { trigger: 'hunger', reason: 'Hunger 5, and the blood is right there.' }),
  'remorse': (m, actor) => actor && rollRemorse(actor)
}

Hooks.once('init', () => {
  registerSettings()
  // Bound at init, not ready: the chat log renders its backlog before `ready`, and those cards need live buttons too.
  bindCardButtons(BUTTONS)
  game.modules.get(MODULE_ID).api = API
})

Hooks.once('ready', () => {
  if (game.system.id !== 'wod5e') return
  if (!game.modules.get(CORE_ID)?.active) ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.errors.CoreMissing`))
  listenSocket()
  startWatching()
  game.modules.get(CORE_ID)?.api?.registerModule(MODULE_ID, { title: 'The Beast' })
  Hooks.callAll(`${MODULE_ID}.ready`, API)
  console.log(`${MODULE_ID} | Ready — API at game.modules.get('${MODULE_ID}').api`)
})
