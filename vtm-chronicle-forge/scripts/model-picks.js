/**
 * VtM Chronicle Suite — Forge: Claude's recommended model for each box (0.59.1)
 *
 * Poorly asked Claude to fill the "Models for different things" boxes with its picks. Those boxes are
 * client settings in the Storyteller's own Foundry app, so the picks are applied there once, on ready,
 * by applyModelPicksOnce (presets-ui.js style). Pure except that function.
 *
 * The names are built from the main Model so they match the service's spelling: a main model of
 * "claude-opus-5-5" (or "anthropic/claude-opus-5.5") gives "claude-sonnet-5-5" and "claude-haiku-5-5"
 * in the same form. If the main model isn't an Opus 5.5 name, nothing is filled.
 *
 * Opus (the best writer) stays on SPCs, profiles, lore and session outlines, where the writing is kept.
 * Sonnet runs Vesper, Prep, the Session Runner and anything that talks in a character's voice to a
 * player. Haiku does the high-volume and plain jobs: Twitter, Airbnb listings, Scout's picture
 * paragraph and every background job.
 */

export const MODEL_PICKS_VERSION = 1

/** 'O' = Opus (the main model), 'S' = Sonnet, 'H' = Haiku, for each group and area box. */
export const PICKS = {
  'group:Forge': 'O',
  'forge.spc': 'O',
  'forge.item': 'S',
  'forge.profile': 'O',
  'forge.lore': 'O',
  'forge.register': 'S',
  'forge.encounter': 'S',
  'forge.charsum': 'S',
  'forge.session': 'O',
  'forge.cogm': 'S',
  'forge.history': 'S',
  'group:Co-Storyteller': 'S',
  'costoryteller.chat': 'S',
  'costoryteller.prep': 'S',
  'costoryteller.runner': 'S',
  'group:Phone': 'H',
  twitter: 'H',
  bleedr: 'S',
  airbnb: 'H',
  deaddrop: 'S',
  messages: 'S',
  'group:Night Desk and Scout': 'S',
  'nightdesk.dawn': 'S',
  'scout.scene': 'H',
  'group:Background jobs': 'H',
  background: 'H'
}

/** { O, S, H } model names in the main model's own spelling, or null when it isn't an Opus 5.5 name. */
export function familyOf (main) {
  const m = String(main ?? '').trim()
  const hit = m.match(/opus([-.])5([-.])5/i)
  if (!hit) return null
  const swap = name => m.replace(hit[0], `${name}${hit[1]}5${hit[2]}5`)
  return { O: m, S: swap('sonnet'), H: swap('haiku') }
}

/** The boxes with the picks filled in. Boxes the Storyteller already filled are kept. */
export function withPicks (map, main) {
  const fam = familyOf(main)
  if (!fam) return { map, filled: 0, fam: null }
  const out = { ...map }
  let filled = 0
  for (const [key, tier] of Object.entries(PICKS)) {
    if (out[key]) continue
    out[key] = fam[tier]
    filled++
  }
  return { map: out, filled, fam }
}

/** Fills the empty boxes in this browser once (GM only). Waits until a main model is set. */
export async function applyModelPicksOnce (moduleId) {
  try {
    const s = game.settings
    if (!game.user?.isGM || Number(s.get(moduleId, 'modelPicks') || 0) >= MODEL_PICKS_VERSION) return
    const main = String(s.get(moduleId, 'model') || '').trim()
    if (!main) return
    let map = {}
    try { map = JSON.parse(s.get(moduleId, 'areaModels') || '{}') || {} } catch { map = {} }
    const r = withPicks(map, main)
    if (r.fam && r.filled) {
      await s.set(moduleId, 'areaModels', JSON.stringify(r.map))
      ui.notifications.info(`Forge: Claude's model picks are in (Forge → Connection → Models for different things): ${r.fam.S} for Vesper, Prep and the Session Runner, ${r.fam.H} for Twitter and background jobs, ${r.fam.O} kept for SPCs, profiles, lore and session outlines.`, { permanent: true })
    }
    await s.set(moduleId, 'modelPicks', MODEL_PICKS_VERSION)
  } catch (err) { console.warn(`${moduleId} | model picks`, err) }
}
