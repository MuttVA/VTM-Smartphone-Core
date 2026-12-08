/**
 * Holdings: a drawn night map of the city (no tiles, no key), for the For sale map and for placing a
 * listing with a click. Freeways, the Strip and the big avenues are drawn from real coordinates;
 * places sit on it as gold price tags.
 */

import { project, CITY_BOUNDS } from './rules.js'

export const MAP_W = 400
export const MAP_H = 420

const LV = {
  freeways: [
    // I-15
    [[36.0, -115.181], [36.08, -115.181], [36.12, -115.184], [36.145, -115.172], [36.163, -115.16], [36.173, -115.152], [36.2, -115.12], [36.25, -115.075], [36.3, -115.02]],
    // US-95 / I-11
    [[36.25, -115.33], [36.2, -115.28], [36.178, -115.2], [36.173, -115.152], [36.16, -115.1], [36.12, -115.055], [36.06, -114.985]],
    // the 215 beltway
    [[36.29, -115.32], [36.2, -115.335], [36.13, -115.33], [36.075, -115.3], [36.04, -115.22], [36.04, -115.15], [36.055, -115.09], [36.035, -115.03], [36.06, -114.985]]
  ],
  strip: [[36.083, -115.172], [36.12, -115.172], [36.145, -115.158], [36.162, -115.143], [36.172, -115.137]],
  fremont: [[36.1705, -115.145], [36.163, -115.12], [36.15, -115.09]],
  ew: [['Lake Mead', 36.196], ['Charleston', 36.159], ['Sahara', 36.144], ['Desert Inn', 36.129], ['Flamingo', 36.115], ['Tropicana', 36.1], ['Russell', 36.087], ['Sunset', 36.071], ['Warm Springs', 36.057]],
  ns: [['Rainbow', -115.243], ['Decatur', -115.208], ['Valley View', -115.19], ['Maryland', -115.136], ['Eastern', -115.119], ['Pecos', -115.1], ['Nellis', -115.062]],
  areas: [['DOWNTOWN', 36.178, -115.141], ['THE STRIP', 36.106, -115.188], ['PARADISE', 36.093, -115.135], ['SUMMERLIN', 36.165, -115.305], ['HENDERSON', 36.025, -115.06], ['NORTH LAS VEGAS', 36.24, -115.13], ['SPRING VALLEY', 36.11, -115.255], ['EAST SIDE', 36.14, -115.06]],
  airport: [[36.095, -115.165], [36.095, -115.135], [36.07, -115.135], [36.07, -115.165]]
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

function pt (lat, lng, b) {
  const x = (lng - b.west) / (b.east - b.west)
  const y = (b.north - lat) / (b.north - b.south)
  return [Math.round(x * MAP_W * 10) / 10, Math.round(y * MAP_H * 10) / 10]
}
const path = (coords, b) => coords.map(([lat, lng], i) => `${i ? 'L' : 'M'}${pt(lat, lng, b).join(' ')}`).join('')

/**
 * The map as an SVG string.
 *   pins:   [{ id, lat, lng, text, color, dim }]  (text: "$385K")
 *   picked: { lat, lng } for the "place it" crosshair
 */
export function cityMapSvg ({ city = 'Las Vegas', pins = [], picked = null, cls = '' } = {}) {
  const b = CITY_BOUNDS[city] ?? CITY_BOUNDS['Las Vegas']
  const known = city === 'Las Vegas' || !CITY_BOUNDS[city]
  const ew = known ? LV.ew.map(([name, lat]) => { const [, y] = pt(lat, b.west, b); return `<line x1="0" y1="${y}" x2="${MAP_W}" y2="${y}"/><text class="hx-map-street" x="4" y="${y - 2}">${esc(name)}</text>` }).join('') : ''
  const ns = known ? LV.ns.map(([name, lng]) => { const [x] = pt(b.north, lng, b); return `<line x1="${x}" y1="0" x2="${x}" y2="${MAP_H}"/><text class="hx-map-street" x="${x + 2}" y="10">${esc(name)}</text>` }).join('') : ''
  const grid = `<g class="hx-map-grid">${Array.from({ length: 21 }, (_, i) => `<line x1="${i * 20}" y1="0" x2="${i * 20}" y2="${MAP_H}"/><line x1="0" y1="${i * 21}" x2="${MAP_W}" y2="${i * 21}"/>`).join('')}</g>`
  const roads = known
    ? `<g class="hx-map-avenues">${ew}${ns}</g>
      <path class="hx-map-airport" d="${path(LV.airport, b)}Z"/>
      <g class="hx-map-freeways">${LV.freeways.map(f => `<path d="${path(f, b)}"/>`).join('')}</g>
      <path class="hx-map-fremont" d="${path(LV.fremont, b)}"/>
      <path class="hx-map-strip-glow" d="${path(LV.strip, b)}"/>
      <path class="hx-map-strip" d="${path(LV.strip, b)}"/>
      <g class="hx-map-areas">${LV.areas.map(([t, lat, lng]) => { const [x, y] = pt(lat, lng, b); return `<text x="${x}" y="${y}">${esc(t)}</text>` }).join('')}</g>`
    : ''
  const shown = pins.map(p => ({ ...p, at: project(p.lat, p.lng, b) })).filter(p => p.at).sort((a, z) => a.at.y - z.at.y)
  const tags = shown.map(p => {
    const x = Math.round(p.at.x * MAP_W)
    const y = Math.round(p.at.y * MAP_H)
    const text = String(p.text ?? '')
    const w = Math.max(30, text.length * 6.4 + 12)
    return `<g class="hx-map-pin${p.dim ? ' is-dim' : ''}${p.on ? ' is-on' : ''}" data-pin="${esc(p.id)}" transform="translate(${x} ${y})" tabindex="0" role="button" aria-label="${esc(p.label ?? text)}">
      <circle class="hx-map-pin-dot" r="3.4" style="fill:${esc(p.color ?? '#e2b65c')}"/>
      <path class="hx-map-pin-tail" d="M-4 -7 L0 -2 L4 -7Z"/>
      <rect x="${-w / 2}" y="-24" width="${w}" height="17" rx="8.5"/>
      <text y="-12" text-anchor="middle">${esc(text)}</text>
    </g>`
  }).join('')
  const pick = picked && project(picked.lat, picked.lng, b)
  const cross = pick ? `<g class="hx-map-picked" transform="translate(${Math.round(pick.x * MAP_W)} ${Math.round(pick.y * MAP_H)})"><circle r="9"/><circle r="2.5" class="core"/><line x1="-16" y1="0" x2="-11" y2="0"/><line x1="11" y1="0" x2="16" y2="0"/><line x1="0" y1="-16" x2="0" y2="-11"/><line x1="0" y1="11" x2="0" y2="16"/></g>` : ''
  return `<svg class="hx-map ${cls}" viewBox="0 0 ${MAP_W} ${MAP_H}" preserveAspectRatio="xMidYMid slice" data-city="${esc(city)}">
    <defs><radialGradient id="hx-map-glow" cx="0.46" cy="0.42" r="0.6"><stop offset="0" stop-color="#3a2410"/><stop offset="1" stop-color="#0b0a0f"/></radialGradient></defs>
    <rect width="${MAP_W}" height="${MAP_H}" fill="url(#hx-map-glow)"/>
    ${grid}${roads}${tags}${cross}
  </svg>`
}

/** A click on the map's SVG to 0-1 coordinates (the SVG is drawn "slice", so allow for cropping). */
export function clickToUnit (svg, ev) {
  const r = svg.getBoundingClientRect()
  const scale = Math.max(r.width / MAP_W, r.height / MAP_H)
  const dx = (r.width - MAP_W * scale) / 2
  const dy = (r.height - MAP_H * scale) / 2
  return { x: (ev.clientX - r.left - dx) / (MAP_W * scale), y: (ev.clientY - r.top - dy) / (MAP_H * scale) }
}
