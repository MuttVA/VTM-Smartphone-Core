/**
 * VtM Chronicle Suite — Forge: which city the chronicle is set in
 *
 * One world setting (Connection tab), read by every prompt that names the
 * city. Defaults to Las Vegas (Las Vegas by Night); it was Miami before 0.33.0.
 */

import { MODULE_ID } from './ai.js'

export const DEFAULT_CITY = 'Las Vegas'

/** The chronicle's city ("Las Vegas" when unset, or outside Foundry). */
export function chronicleCity () {
  try {
    const v = globalThis.game?.settings?.get?.(MODULE_ID, 'city')
    return String(v ?? '').trim() || DEFAULT_CITY
  } catch {
    return DEFAULT_CITY
  }
}

/** "Las Vegas's" / "Paris'". */
export const possessive = city => (/s$/i.test(city) ? `${city}'` : `${city}'s`)
