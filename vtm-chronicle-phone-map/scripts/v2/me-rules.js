/**
 * Nocturne Maps 2.0: a player's own map. Their blip (how their dot looks to everyone) and the icons
 * and colours their pins can have. Pure, so Node can test it.
 *
 * Blip (user flag `vtm-chronicle-phone-map.token`): { style: 'portrait'|'dot', color: '#rrggbb', img: '' }
 */

export const TOKEN_STYLES = {
  portrait: { label: 'Portrait', icon: 'fa-solid fa-circle-user' },
  dot: { label: 'Dot', icon: 'fa-solid fa-circle-dot' }
}

/** Ring colours for blips and pins: the suite's night palette. */
export const COLORS = ['#f06a86', '#c0122f', '#ff8a3d', '#f6c453', '#3ddc97', '#2ec4d6', '#4d8dff', '#8b6cff', '#e0428e', '#e8eaed']

/** Icons a pin can carry (Font Awesome, free set). */
export const PIN_GLYPHS = [
  ['fa-solid fa-location-dot', 'Pin'],
  ['fa-solid fa-star', 'Favourite'],
  ['fa-solid fa-heart', 'Love it'],
  ['fa-solid fa-house-chimney', 'Home'],
  ['fa-solid fa-briefcase', 'Work'],
  ['fa-solid fa-martini-glass', 'Bar'],
  ['fa-solid fa-utensils', 'Food'],
  ['fa-solid fa-mug-hot', 'Coffee'],
  ['fa-solid fa-dice', 'Casino'],
  ['fa-solid fa-music', 'Music'],
  ['fa-solid fa-car', 'Car'],
  ['fa-solid fa-droplet', 'Blood'],
  ['fa-solid fa-moon', 'Night'],
  ['fa-solid fa-key', 'Key'],
  ['fa-solid fa-eye', 'Watch'],
  ['fa-solid fa-skull', 'Danger'],
  ['fa-solid fa-flag', 'Flag'],
  ['fa-solid fa-gem', 'Treasure']
]

const GLYPHS = new Set(PIN_GLYPHS.map(([g]) => g))
const HEX = /^#[0-9a-f]{6}$/i

export function isGlyph (g) { return GLYPHS.has(g) }
export function isColor (c) { return HEX.test(String(c ?? '')) }

/** A blip as stored, made safe: unknown styles fall back, colours must be #rrggbb, pictures must be a plain path. */
export function tokenOf (raw, { defaultColor = '#f06a86' } = {}) {
  const t = raw && typeof raw === 'object' ? raw : {}
  const img = typeof t.img === 'string' && t.img.length < 500 && !/^\s*javascript:/i.test(t.img) && !/["'<>]/.test(t.img) ? t.img.trim() : ''
  return {
    style: TOKEN_STYLES[t.style] ? t.style : 'portrait',
    color: isColor(t.color) ? t.color : defaultColor,
    img
  }
}
