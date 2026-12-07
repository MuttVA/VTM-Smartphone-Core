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
  if (!pool?.length) return false
  // 0.3.0: pick among the paths that exist, so one broken line in a list of three doesn't silently skip a third of the rolls.
  const good = pool.filter(validateEffectPath)
  if (good.length < pool.length) {
    console.warn(`${MODULE_ID} | Rule "${rule.name}" references effects Sequencer doesn't recognize: ${pool.filter(p => !good.includes(p)).map(p => `"${p}"`).join(', ')} — check them in the rule editor (Open Sequencer Database) and make sure the pack that provides them is active.`)
  }
  const file = pickRandom(good)
  if (!file) return false

  const sequence = new Sequence().effect().file(file).atLocation(sourceToken)
  if (targetToken && targetToken.id !== sourceToken.id) {
    sequence.stretchTo(targetToken)
    if (missed) sequence.missed(true)
  }
  if (rule.scale && rule.scale !== 1) sequence.scale(rule.scale)

  await sequence.play()
  return true
}

/**
 * The rule editor's Test button: plays `rule` from the GM's selected token
 * toward their first target (or on the selected token alone). Returns a
 * short problem string, or null when it played.
 */
export async function previewRule (rule, { missed = false } = {}) {
  if (typeof Sequence === 'undefined') return 'Sequencer isn\'t active.'
  const source = canvas?.tokens?.controlled?.[0] ?? null
  if (!source) return 'Select a token on the canvas first (and target another to see it travel).'
  const target = [...game.user.targets][0] ?? null
  const pool = (missed && rule.missEffects?.length) ? rule.missEffects : rule.effects
  if (!pool?.length) return missed ? 'This rule has no miss effects.' : 'This rule has no effects yet.'
  const played = await playRuleEffect(rule, source, target, { missed })
  return played ? null : 'None of this rule\'s effect paths exist in your Sequencer database.'
}
