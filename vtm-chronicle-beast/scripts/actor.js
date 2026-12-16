// The Beast: reading and writing the few wod5e Actor fields this module touches. Field paths are the ones already used across this suite (minds-theater-wod5e/adapter.js,
// vtm-chronicle-forge/build-spc.js): system.hunger.{value,max}, system.humanity.{value,stains}, system.willpower.{max,superficial,aggravated}, system.frenzyActive.
// The one thing this module adds to an Actor is its own flag for the active Compulsion.

import { clampHunger } from './rules.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


export const MODULE_ID = 'vtm-chronicle-beast'

/** Kindred only: player vampires and vampire SPCs. Ghouls have no Hunger track, so they're left out. */
export function isKindred (actor) {
  if (!actor || actor.flags?.['vtm-chronicle-core']?.keptOut) return false // Core 0.9.0: kept out of the Chronicle
  if (actor.type === 'vampire') return true
  return actor.type === 'spc' && actor.system?.spcType === 'vampire'
}

export function readBeast (actor) {
  const s = actor?.system ?? {}
  return {
    hunger: clampHunger(s.hunger?.value ?? 0),
    humanity: Number(s.humanity?.value ?? 7) || 0,
    stains: Number(s.humanity?.stains ?? 0) || 0,
    willpower: { max: s.willpower?.max ?? 0, superficial: s.willpower?.superficial ?? 0, aggravated: s.willpower?.aggravated ?? 0 },
    health: { max: s.health?.max ?? 0, superficial: s.health?.superficial ?? 0, aggravated: s.health?.aggravated ?? 0 },
    bloodPotency: s.blood?.potency ?? 0,
    frenzy: !!s.frenzyActive,
    compulsion: actor?.getFlag?.(MODULE_ID, 'compulsion') ?? null
  }
}

/** The first active, non-GM player who owns this Actor — the person who should get its prompts. Null when nobody like that is online (the GM handles it then). */
export function primaryOwner (actor) {
  if (!actor) return null
  const owners = game.users.filter(u => u.active && !u.isGM && actor.testUserPermission(u, 'OWNER'))
  const assigned = owners.find(u => u.character?.id === actor.id)
  return assigned ?? owners[0] ?? null
}

/** Exactly one client acts on world-level events (chat watching, logging): the active GM Foundry itself picks. */
export const isLeadGM = () => !!game.user.isGM && (game.users.activeGM?.isSelf ?? true)

/** Who should see a Beast card about this Actor: every GM plus its owners. */
export function audienceIds (actor) {
  return game.users.filter(u => u.isGM || (actor && actor.testUserPermission(u, 'OWNER'))).map(u => u.id)
}

export const setHunger = (actor, v) => actor.update({ 'system.hunger.value': clampHunger(v) })
export const setFrenzy = (actor, on) => actor.update({ 'system.frenzyActive': !!on })
export const setCompulsion = (actor, c) => actor.setFlag(MODULE_ID, 'compulsion', c)
export const clearCompulsion = (actor) => actor.unsetFlag(MODULE_ID, 'compulsion')

/**
 * The Kindred a player is "being" right now: a controlled token's Actor they own first, then their assigned character, then (for a player with no
 * assigned character) the one Kindred they own, if there is exactly one. Without that last step a player whose User has no character set hears and
 * sees nothing unless they happen to have their token selected.
 */
export function followedActor (user = game.user) {
  const controlled = canvas?.tokens?.controlled?.map(t => t.actor).find(a => isKindred(a) && a.isOwner)
  if (controlled) return controlled
  const ch = user.character
  if (isKindred(ch)) return ch
  if (user.isGM || ch) return null
  const owned = chronicleActors().filter(a => isKindred(a) && a.testUserPermission(user, 'OWNER'))
  return owned.length === 1 ? owned[0] : null
}

/** Every player-owned Kindred in the world: the default roster for the GM's pickers. */
export function playerKindred () {
  return chronicleActors().filter(a => isKindred(a) && a.hasPlayerOwner)
}

export function clanName (actor) {
  return actor?.items?.find(i => i.type === 'clan')?.name ?? null
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
