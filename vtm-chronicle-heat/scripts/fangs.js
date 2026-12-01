/**
 * VtM Chronicle Suite — Heat: the fang meter, drawn the same way on the HUD and in the phone app.
 */

import { HEAT_MAX, clampHeat } from './rules.js'

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// One fang: a broad root that curves to a needle point, with a highlight down one side.
const FANG = `<svg viewBox="0 0 24 40" aria-hidden="true" focusable="false">
  <path class="vh-fang-body" d="M2 1.5 C8 0.5 16 0.5 22 1.5 C21.5 12 17.5 27 12.6 38.4 C12.4 38.9 11.6 38.9 11.4 38.4 C6.5 27 2.5 12 2 1.5 Z"/>
  <path class="vh-fang-shine" d="M6.2 4 C7 13 9 22 11.2 30 C9.6 22 8.4 13 8.2 4 Z"/>
</svg>`

/** `size` is a class suffix (hud / app / mini). */
export function fangsHTML (level, { size = 'app', label = '' } = {}) {
  const lit = clampHeat(level)
  let out = `<span class="vh-fangs vh-fangs-${size} vh-level-${lit}" role="img" aria-label="${esc(label || `Heat ${lit} of ${HEAT_MAX}`)}">`
  for (let i = 0; i < HEAT_MAX; i++) out += `<span class="vh-fang${i < lit ? ' is-lit' : ''}" style="--i:${i}">${FANG}</span>`
  return `${out}</span>`
}
