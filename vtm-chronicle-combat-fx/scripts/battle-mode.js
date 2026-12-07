/**
 * VtM Chronicle Suite — Combat FX: working alongside Mind's Theater Battle Mode
 *
 * Battle Mode (module minds-theater-wod5e) animates its own strikes,
 * defenses and Discipline auras on the Mind's Theater stage, from the same
 * wod5e roll messages this module reads. Without this check one dock
 * strike played twice: Battle Mode's lunge on the stage and a Combat FX
 * effect on the canvas tokens behind it.
 *
 * Battle Mode 0.22.0+ answers `api.handlesRoll(message)` for exactly the
 * rolls it plays. The world setting `withBattleMode` decides what to do:
 *   defer  (default) skip the rolls Battle Mode plays; sheet rolls still play
 *   fights           skip every roll while a Battle Mode fight is running
 *   always           ignore Battle Mode and play everything
 * An older Battle Mode with no api counts as `fights`.
 */

const MODULE_ID = 'vtm-chronicle-combat-fx'
export const BATTLE_ID = 'minds-theater-wod5e'

export function battleModeActive () {
  return !!game.modules.get(BATTLE_ID)?.active
}

function fightRunning () {
  try { return !!game.settings.get(BATTLE_ID, 'active') } catch (err) { return false }
}

export function withBattleMode () {
  try { return game.settings.get(MODULE_ID, 'withBattleMode') || 'defer' } catch (err) { return 'defer' }
}

/** True when Combat FX should stay quiet for this message because Battle Mode is (or should be) showing it. */
export function battleModeHandles (message) {
  if (!battleModeActive()) return false
  const mode = withBattleMode()
  if (mode === 'always') return false
  if (mode === 'fights') return fightRunning()
  const api = game.modules.get(BATTLE_ID)?.api
  if (typeof api?.handlesRoll === 'function') return !!api.handlesRoll(message)
  return fightRunning()
}

/** A short line for the rules window header. */
export function battleModeStatus () {
  if (!battleModeActive()) return null
  const api = game.modules.get(BATTLE_ID)?.api
  return {
    linked: typeof api?.handlesRoll === 'function',
    fighting: fightRunning(),
    mode: withBattleMode()
  }
}
