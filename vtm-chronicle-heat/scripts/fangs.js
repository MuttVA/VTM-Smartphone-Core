/**
 * VtM Chronicle Suite — Heat: the fang meter, drawn the same way on the HUD and in the phone app.
 *
 * Each fang is a picture: images/fang-lit.png (ivory, blood-tipped) or images/fang-unlit.png (dim
 * bone). Both are rendered by tools/heat-fangs/render-fangs.py.
 */

import { HEAT_MAX, clampHeat } from './rules.js'

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const IMG = (lit) => `modules/vtm-chronicle-heat/images/fang-${lit ? 'lit' : 'unlit'}.png`

/** `size` is a class suffix (hud / app / mini). */
export function fangsHTML (level, { size = 'app', label = '' } = {}) {
  const lit = clampHeat(level)
  let out = `<span class="vh-fangs vh-fangs-${size} vh-level-${lit}" role="img" aria-label="${esc(label || `Heat ${lit} of ${HEAT_MAX}`)}">`
  for (let i = 0; i < HEAT_MAX; i++) {
    out += `<span class="vh-fang${i < lit ? ' is-lit' : ''}" style="--i:${i}"><img src="${IMG(i < lit)}" alt="" draggable="false"></span>`
  }
  return `${out}</span>`
}
