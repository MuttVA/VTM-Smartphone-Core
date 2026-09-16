/**
 * VtM Chronicle Suite — Coteries: Health Doll
 *
 * Purely a visualization layer over the live health data actor-data.js
 * already read off the real Actor — it derives a damage "stage" and a
 * standard VtM5e-style box track (empty / superficial "/" / aggravated
 * "X"), but invents no new mechanical state of its own. The six
 * anatomical regions all share one stage color for now, since Health
 * itself is a single whole-body pool, not a per-limb one — they're
 * still individually marked up (data-region) so the future Injury
 * Engine (crippling injuries per body part) can target them without
 * reworking this markup.
 */

export function getHealthDollData (health) {
  const max = health.max ?? 0
  const aggravated = health.aggravated ?? 0
  const superficial = health.superficial ?? 0
  const value = health.value ?? 0
  const isImpaired = value <= 0
  const percent = max > 0 ? (value / max) * 100 : 100

  let stage = 'healthy'
  if (isImpaired) stage = 'impaired'
  else if (percent <= 25) stage = 'critical'
  else if (percent <= 50) stage = 'wounded'
  else if (percent <= 75) stage = 'bruised'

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
    tooltip: `Health ${value}/${max} — Superficial ${superficial}, Aggravated ${aggravated}${isImpaired ? ', IMPAIRED' : ''}`
  }
}
