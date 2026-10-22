/**
 * VtM Chronicle Suite — Combat FX: handing a matched rule to Sequencer
 *
 * The actual effect-playing is entirely Sequencer's job — this just builds
 * the Sequence. `Sequencer.Database.entryExists` (confirmed in the
 * installed dist/sequencer.js) lets a bad/missing effect path fail loudly
 * in the console instead of just doing nothing with no explanation.
 */

const MODULE_ID = 'vtm-chronicle-combat-fx'

function pickRandom (list) {
  return list?.length ? list[Math.floor(Math.random() * list.length)] : null
}

/** Checks every effect path a rule references against Sequencer's actual installed database — used by the rule editor to show a live ✓/✗ next to each one, rather than letting a typo'd or renamed path silently never play. */
export function validateEffectPath (path) {
  if (!path) return false
  try {
    return Sequencer.Database.entryExists(path)
  } catch (err) {
    return false
  }
}

/**
 * Plays `rule`'s effect from `sourceToken` toward `targetToken` (or just
 * at the source if there's no target, or it's the attacker's own token).
 * `missed` uses Sequencer's own built-in miss offset instead of a
 * hand-rolled one, and prefers a rule's missEffects list if it has one.
 */
export async function playRuleEffect (rule, sourceToken, targetToken, { missed = false } = {}) {
  const pool = (missed && rule.missEffects?.length) ? rule.missEffects : rule.effects
  const file = pickRandom(pool)
  if (!file) return

  if (!validateEffectPath(file)) {
    console.warn(`${MODULE_ID} | Rule "${rule.name}" references an effect Sequencer doesn't recognize: "${file}" — check it in the rule editor (Open Sequencer Database) and make sure the pack that provides it is active.`)
    return
  }

  const sequence = new Sequence().effect().file(file).atLocation(sourceToken)
  if (targetToken && targetToken.id !== sourceToken.id) {
    sequence.stretchTo(targetToken)
    if (missed) sequence.missed(true)
  }
  if (rule.scale && rule.scale !== 1) sequence.scale(rule.scale)

  await sequence.play()
}
