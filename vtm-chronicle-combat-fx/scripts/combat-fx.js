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
 */

import { MODULE_ID, defaultRules, matchRule } from './rules.js'
import { readCombatRoll } from './roll-detect.js'
import { playRuleEffect } from './play-effect.js'
import { RulesConfig } from './rules-config.js'

const CORE_ID = 'vtm-chronicle-core'
const REQUIRED_SYSTEM = 'wod5e'

async function onChatMessage (message) {
  const read = readCombatRoll(message)
  if (!read) return

  const rule = matchRule(read.item)
  if (!rule) return

  await playRuleEffect(rule, read.sourceToken, read.targetToken, { missed: !read.success })
}

Hooks.once('init', () => {
  console.log(`${MODULE_ID} | Initializing`)

  game.settings.register(MODULE_ID, 'rules', { scope: 'world', config: false, type: Array, default: null })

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

  if (!game.modules.get('sequencer')?.active) {
    if (game.user.isGM) ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.SequencerMissing`))
    return
  }

  // Every client listens — see the file header on why this can't be GM-only.
  Hooks.on('createChatMessage', (message) => {
    onChatMessage(message).catch(err => console.error(`${MODULE_ID} | Failed to play a combat effect`, err))
  })

  game.modules.get(MODULE_ID).api = { openRulesConfig: () => new RulesConfig().render(true) }
  game.modules.get(CORE_ID)?.api?.registerModule(MODULE_ID, { title: 'Combat FX' })
  console.log(`${MODULE_ID} | Ready`)
})

Hooks.once('ready', () => {
  if (game.user.isGM && !game.modules.get(CORE_ID)?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CoreMissing`))
  }
})
