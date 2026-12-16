/**
 * VtM Chronicle Suite — Combat FX
 *
 * Listens for wod5e rolls and plays a matching Sequencer/JB2A effect from
 * attacker to target. See roll-detect.js for why this has to read every
 * chat message rather than hook anything attack-specific (wod5e has
 * nothing attack-specific to hook), and rules.js for the GM-editable
 * match table that decides which effect plays for what.
 *
 * The listener itself runs on EVERY client, not just the GM's — each
 * client only acts on messages IT authored, because `game.user.targets`
 * (wod5e records no target of its own) only means anything on the client
 * that actually did the targeting.
 *
 * 0.3.0: stays quiet for rolls Mind's Theater Battle Mode already plays on
 * its stage (battle-mode.js), and plays a power once instead of twice when
 * wod5e follows its roll with a Rouse check (roll-detect.js firstOfPair).
 */

import { MODULE_ID, defaultRules, matchRule } from './rules.js'
import { readCombatRoll, firstOfPair } from './roll-detect.js'
import { playRuleEffect } from './play-effect.js'
import { battleModeHandles } from './battle-mode.js'
import { RulesConfig } from './rules-config.js'

// Core 0.9.0: rolls by a character kept out of the Chronicle are left alone.
const keptOutMsg = m => !!globalThis.ChatMessage?.getSpeakerActor?.(m?.speaker)?.flags?.['vtm-chronicle-core']?.keptOut


const CORE_ID = 'vtm-chronicle-core'
const REQUIRED_SYSTEM = 'wod5e'

let rulesWindow = null
function openRulesConfig () {
  const open = foundry.applications.instances?.get?.('vtm-combat-fx-rules')
  rulesWindow = open ?? (rulesWindow?.rendered ? rulesWindow : new RulesConfig())
  rulesWindow.render(true)
  return rulesWindow
}

async function onChatMessage (message) {
  if (!game.settings.get(MODULE_ID, 'enabled')) return
  const read = readCombatRoll(message)
  if (!read) return
  // 0.3.1: in play wod5e's Rouse check message usually lands just BEFORE the power's own roll, so give the main roll a moment to arrive first.
  if (read.subRoll) await new Promise(resolve => setTimeout(resolve, 1500))
  if (!firstOfPair(read)) return
  if (battleModeHandles(message)) return
  if (!read.sourceToken) return

  const rule = matchRule(read.item)
  if (!rule) return

  // A Rouse check isn't the power succeeding or failing: when it is the only roll, the power simply happens.
  const missed = read.subRoll ? false : !read.success
  await playRuleEffect(rule, read.sourceToken, read.targetToken, { missed })
}

// The window may have come from Configure Settings rather than openRulesConfig(), so look it up by its id.
const openWindow = () => foundry.applications.instances?.get?.('vtm-combat-fx-rules') ?? rulesWindow
const rerenderRules = () => {
  const win = openWindow()
  if (win?.rendered && !win.holdRender) win.render()
}

Hooks.once('init', () => {
  console.log(`${MODULE_ID} | Initializing`)

  game.settings.register(MODULE_ID, 'rules', { scope: 'world', config: false, type: Array, default: null, onChange: rerenderRules })

  game.settings.register(MODULE_ID, 'enabled', {
    name: `${MODULE_ID}.Settings.Enabled.Name`,
    hint: `${MODULE_ID}.Settings.Enabled.Hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    onChange: rerenderRules
  })

  game.settings.register(MODULE_ID, 'withBattleMode', {
    name: `${MODULE_ID}.Settings.WithBattleMode.Name`,
    hint: `${MODULE_ID}.Settings.WithBattleMode.Hint`,
    scope: 'world',
    config: true,
    type: String,
    default: 'defer',
    choices: {
      defer: `${MODULE_ID}.Settings.WithBattleMode.Defer`,
      fights: `${MODULE_ID}.Settings.WithBattleMode.Fights`,
      always: `${MODULE_ID}.Settings.WithBattleMode.Always`
    },
    onChange: rerenderRules
  })

  game.settings.registerMenu(MODULE_ID, 'rulesMenu', {
    name: `${MODULE_ID}.RulesMenu.Name`,
    label: `${MODULE_ID}.RulesMenu.Label`,
    hint: `${MODULE_ID}.RulesMenu.Hint`,
    icon: 'fa-solid fa-explosion',
    type: RulesConfig,
    restricted: true
  })
})

Hooks.once(`${CORE_ID}.ready`, () => {
  if (game.system.id !== REQUIRED_SYSTEM) {
    if (game.user.isGM) ui.notifications.error(game.i18n.format(`${MODULE_ID}.errors.WrongSystem`, { actual: game.system.id }))
    return
  }

  if (game.settings.get(MODULE_ID, 'rules') === null) {
    if (game.user.isGM) game.settings.set(MODULE_ID, 'rules', defaultRules())
  }

  game.modules.get(MODULE_ID).api = { openRulesConfig }
  game.modules.get(CORE_ID)?.api?.registerModule(MODULE_ID, { title: 'Combat FX' })

  if (!game.modules.get('sequencer')?.active) {
    if (game.user.isGM) ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.SequencerMissing`))
    return
  }

  // Every client listens — see the file header on why this can't be GM-only.
  Hooks.on('createChatMessage', (message) => {
    if (keptOutMsg(message)) return
    onChatMessage(message).catch(err => console.error(`${MODULE_ID} | Failed to play a combat effect`, err))
  })

  // Battle Mode starting or ending a fight changes the status line in an open rules window.
  Hooks.on('updateSetting', (setting) => {
    if (setting.key === 'minds-theater-wod5e.active') rerenderRules()
  })

  console.log(`${MODULE_ID} | Ready`)
})

Hooks.once('ready', () => {
  if (game.user.isGM && !game.modules.get(CORE_ID)?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CoreMissing`))
  }
})
