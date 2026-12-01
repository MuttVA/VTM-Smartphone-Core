/**
 * VtM Chronicle Suite — Combat FX: the rule table
 *
 * wod5e gives a chat message nothing structured to key an effect off (see
 * roll-detect.js for exactly what's actually available) — so a "rule" is a
 * GM-authored mapping from what got rolled to which Sequencer/JB2A effect
 * to play. Rules are checked in order; the first match wins. Stored as one
 * world setting (a plain array), not a document — there's no reason this
 * needs Foundry's document machinery, and a GM editing a weapon's rule
 * mid-session doesn't need to sync like a shared live state would.
 */

export const MODULE_ID = 'vtm-chronicle-combat-fx'

export const MATCH_TYPES = [
  { id: 'weaponType', label: 'Weapon type' },
  { id: 'itemType', label: 'Item type' },
  { id: 'itemName', label: 'Exact item name' }
]

/** The values Match Value can take for each match type (suggested in the editor; an exact item name is free text). */
export const MATCH_VALUES = {
  weaponType: ['melee', 'ranged', 'supernatural'],
  itemType: ['weapon', 'power', 'gift', 'edgepool'],
  itemName: []
}

export function emptyRule () {
  return {
    id: foundry.utils.randomID(),
    name: 'New Rule',
    matchType: 'weaponType',
    matchValue: 'melee',
    effects: [],
    missEffects: [],
    scale: 1,
    enabled: true
  }
}

/**
 * Best-effort starting points, not guaranteed-correct JB2A database paths —
 * the rule editor live-checks every path against Sequencer.Database and
 * flags anything that doesn't actually resolve in your installed packs, so
 * a wrong guess here shows up as a clear warning instead of a silent no-op.
 * Use the "Open Sequencer Database" button in the editor to browse real
 * paths from what you actually have installed and replace these outright.
 */
export function defaultRules () {
  return [
    {
      id: foundry.utils.randomID(),
      name: 'Ranged Weapons',
      matchType: 'weaponType',
      matchValue: 'ranged',
      effects: ['jb2a.muzzle_flash.004.orange', 'jb2a.bullet.01.orange'],
      missEffects: ['jb2a.bullet.01.orange'],
      scale: 1
    },
    {
      id: foundry.utils.randomID(),
      name: 'Melee Weapons',
      matchType: 'weaponType',
      matchValue: 'melee',
      effects: ['jb2a.sword.melee.01.white', 'jb2a.sword.melee.02.white'],
      missEffects: [],
      scale: 1
    },
    {
      id: foundry.utils.randomID(),
      name: 'Supernatural Weapons',
      matchType: 'weaponType',
      matchValue: 'supernatural',
      effects: ['jb2a.impact.009.blue'],
      missEffects: [],
      scale: 1
    },
    {
      id: foundry.utils.randomID(),
      name: 'Disciplines',
      matchType: 'itemType',
      matchValue: 'power',
      effects: ['jb2a.magic_signs.rune.conjuration.intro.blue'],
      missEffects: [],
      scale: 1
    },
    {
      id: foundry.utils.randomID(),
      name: 'Gifts',
      matchType: 'itemType',
      matchValue: 'gift',
      effects: ['jb2a.markers.conjure.loop.green'],
      missEffects: [],
      scale: 1
    },
    {
      id: foundry.utils.randomID(),
      name: 'Hunter Edges',
      matchType: 'itemType',
      matchValue: 'edgepool',
      effects: ['jb2a.static_electricity.03.blue'],
      missEffects: [],
      scale: 1
    }
  ]
}

export function getRules () {
  const stored = game.settings.get(MODULE_ID, 'rules')
  return Array.isArray(stored) ? stored : []
}

export async function saveRules (rules) {
  if (!game.user.isGM) return
  await game.settings.set(MODULE_ID, 'rules', rules)
}

/** First switched-on rule (in order) whose criteria match this item. */
export function matchRule (item) {
  if (!item) return null
  const weaponType = item.type === 'weapon' ? (item.system?.weaponType ?? 'melee') : null
  for (const rule of getRules()) {
    if (rule.enabled === false) continue
    if (rule.matchType === 'weaponType' && weaponType === rule.matchValue) return rule
    if (rule.matchType === 'itemType' && item.type === rule.matchValue) return rule
    if (rule.matchType === 'itemName' && item.name === rule.matchValue) return rule
  }
  return null
}
