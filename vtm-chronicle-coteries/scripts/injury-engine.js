/**
 * VtM Chronicle Suite — Coteries: Injury Engine
 *
 * A Crippling Injury is a real embedded Item (type "condition" — the
 * same item type wod5e's own shipped "Health Impairment" condition
 * uses) on the member's own Actor, so its penalty applies wherever
 * wod5e rolls already check for situational modifiers, including that
 * character's own sheet — not only inside Coteries. The bonus shape
 * below is copied exactly from wod5e's shipped Health_Impairment
 * condition item (systems/wod5e/packs/unpacked/_conditions/
 * Health_Impairment_*.json) rather than guessed, and verified against
 * system/scripts/rolls/situational-modifiers.js's real matching logic:
 *
 *   - `paths` are selector strings (e.g. "physical") matched against
 *     the roll's own dataset.selectors — at least one must overlap
 *     (or paths includes "all") for the bonus to even be considered.
 *   - `activeWhen.check: "always"` auto-applies the bonus to every
 *     matching roll, exactly like Health Impairment's own -2.
 *   - Any other check value (here "isPath" against a selector string
 *     a real roll can never produce) combined with
 *     `displayWhenInactive: true` instead makes the bonus show up as
 *     an unchecked, manually-togglable situational modifier in
 *     wod5e's own roll dialog — a working, native "ask the player"
 *     mechanic, confirmed against display/ui/parts/situational-
 *     modifiers.hbs's real checkbox markup.
 *   - "Ask the GM" has no native equivalent anywhere in wod5e (no
 *     adjudication hook exists), so it isn't offered here — faking it
 *     would mean the option does nothing.
 *
 * Healing an injury clears its bonus (so the penalty stops applying)
 * but keeps the Item itself, flagged as healed, so it remains visible
 * as history — "Mark Healed" archives, it doesn't delete.
 */

export const MODULE_ID = 'vtm-chronicle-coteries'

export const REGIONS = [
  { id: 'head', label: 'Head' },
  { id: 'torso', label: 'Torso' },
  { id: 'leftArm', label: 'Left Arm' },
  { id: 'rightArm', label: 'Right Arm' },
  { id: 'leftLeg', label: 'Left Leg' },
  { id: 'rightLeg', label: 'Right Leg' }
]

export const INJURY_TYPE_PRESETS = [
  { id: 'broken', label: 'Broken', defaultPenalty: 2 },
  { id: 'crushed', label: 'Crushed', defaultPenalty: 2 },
  { id: 'dislocated', label: 'Dislocated', defaultPenalty: 1 },
  { id: 'mangled', label: 'Mangled', defaultPenalty: 3 },
  { id: 'severed', label: 'Severed', defaultPenalty: 3 },
  { id: 'burned', label: 'Burn Trauma', defaultPenalty: 2 },
  { id: 'blinded', label: 'Blinded', defaultPenalty: 2 },
  { id: 'deafened', label: 'Deafened', defaultPenalty: 1 },
  { id: 'custom', label: 'Custom…', defaultPenalty: 2 }
]

export const APPLIES_TO_PRESETS = [
  { id: 'physical', label: 'Physical' },
  { id: 'social', label: 'Social' },
  { id: 'mental', label: 'Mental' }
]

function isInjuryItem (item) {
  return item.type === 'condition' && item.getFlag(MODULE_ID, 'isInjury') === true
}

export function getInjuries (actor) {
  return (actor.items ?? []).filter(isInjuryItem)
}

export function getActiveInjuries (actor) {
  return getInjuries(actor).filter(i => !i.getFlag(MODULE_ID, 'healedAt'))
}

export function getHealedInjuries (actor) {
  return getInjuries(actor).filter(i => !!i.getFlag(MODULE_ID, 'healedAt'))
}

export function getInjuredRegionsMap (activeInjuries) {
  const map = {}
  for (const region of REGIONS) map[region.id] = false
  for (const injury of activeInjuries) {
    const region = injury.getFlag(MODULE_ID, 'region')
    if (region in map) map[region] = true
  }
  return map
}

export function summarizeInjury (item) {
  const region = item.getFlag(MODULE_ID, 'region')
  const regionLabel = REGIONS.find(r => r.id === region)?.label ?? region
  const bonus = item.system?.bonuses?.[0]
  const penalty = bonus ? Math.abs(parseInt(bonus.value) || 0) : 0
  const appliesTo = bonus?.paths?.join(', ') ?? ''
  const alwaysApply = bonus?.activeWhen?.check === 'always'
  const healedAt = item.getFlag(MODULE_ID, 'healedAt')
  const isScar = item.getFlag(MODULE_ID, 'isScar') === true
  const scarDescription = item.getFlag(MODULE_ID, 'scarDescription') ?? ''

  return {
    id: item.id,
    name: item.name,
    description: item.system?.description ?? '',
    region,
    regionLabel,
    penalty,
    appliesTo,
    alwaysApply,
    healedAt,
    healedLabel: healedAt ? new Date(healedAt).toLocaleDateString() : '',
    isScar,
    scarDescription
  }
}

export async function applyInjury (actor, { region, name, penalty, appliesTo, alwaysApply, description }) {
  const value = String(-Math.abs(parseInt(penalty) || 0))
  const bonus = {
    source: name,
    value,
    paths: appliesTo,
    displayWhenInactive: !alwaysApply,
    activeWhen: alwaysApply
      ? { check: 'always', path: '', value: '' }
      : { check: 'isPath', path: '__vtm-coteries-manual__', value: '' }
  }

  const [created] = await actor.createEmbeddedDocuments('Item', [{
    name,
    type: 'condition',
    system: { description: description ?? '', bonuses: [bonus] },
    flags: {
      [MODULE_ID]: {
        isInjury: true,
        region,
        appliedAt: Date.now()
      }
    }
  }])
  return created
}

export async function healInjury (actor, itemId) {
  const item = actor.items.get(itemId)
  if (!item) return
  await item.update({
    'system.bonuses': [],
    [`flags.${MODULE_ID}.healedAt`]: Date.now()
  })
}

export async function removeInjury (actor, itemId) {
  await actor.deleteEmbeddedDocuments('Item', [itemId])
}

export async function setScar (actor, itemId, description) {
  const item = actor.items.get(itemId)
  if (!item) return
  await item.update({
    [`flags.${MODULE_ID}.isScar`]: true,
    [`flags.${MODULE_ID}.scarDescription`]: description ?? ''
  })
}
