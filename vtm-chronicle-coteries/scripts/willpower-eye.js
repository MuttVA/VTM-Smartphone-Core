/**
 * VtM Chronicle Suite — Coteries: Willpower Eye
 *
 * The mental-state counterpart to health-doll.js — same idea (a stage
 * derived from live system.willpower, plus a standard VtM5e box track),
 * but no torpor-equivalent: VtM5e doesn't give Willpower a second,
 * harsher full-aggravated state the way Health has torpor, so a fully
 * marked Willpower track — Superficial, Aggravated, or a mix — is just
 * Impaired.
 */

export function getWillpowerEyeData (willpower) {
  const max = willpower.max ?? 0
  const aggravated = willpower.aggravated ?? 0
  const superficial = willpower.superficial ?? 0
  const value = willpower.value ?? 0

  const isImpaired = max > 0 && (aggravated + superficial) >= max
  const percent = max > 0 ? (value / max) * 100 : 100

  let stage = 'calm'
  if (isImpaired) stage = 'impaired'
  else if (percent <= 25) stage = 'strained'
  else if (percent <= 50) stage = 'stressed'
  else if (percent <= 75) stage = 'uneasy'

  const boxes = []
  for (let i = 0; i < max; i++) {
    if (i < aggravated) boxes.push('aggravated')
    else if (i < aggravated + superficial) boxes.push('superficial')
    else boxes.push('empty')
  }

  return {
    stage,
    isImpaired,
    boxes,
    tooltip: `Willpower ${value}/${max} — Superficial ${superficial}, Aggravated ${aggravated}${isImpaired ? ', IMPAIRED' : ''}`
  }
}
