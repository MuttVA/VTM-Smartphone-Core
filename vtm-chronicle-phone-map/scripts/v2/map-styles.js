/**
 * Nocturne Maps 2.0: the map's looks, built on OpenFreeMap's free vector "Liberty" style
 * (OpenStreetMap data, no key, 3D buildings).
 *
 *   light      Liberty, lightly tuned
 *   night      Liberty recolored to a navy night palette (labels stay readable)
 *   satellite  Esri World Imagery under Liberty's roads and labels
 *
 * If OpenFreeMap can't be reached, a raster fallback (Esri streets) keeps the map usable.
 */

const LIBERTY = 'https://tiles.openfreemap.org/styles/liberty'
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/'

let base = null
let baseUrl = LIBERTY

/** Tests point this at a local style. */
export function setBaseStyleUrl (url) { baseUrl = url; base = null }

async function loadBase () {
  if (base) return structuredClone(base)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await fetch(baseUrl, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`${res.status}`)
    base = await res.json()
    return structuredClone(base)
  } finally {
    clearTimeout(timer)
  }
}

function rasterStyle (tiles, attribution) {
  return {
    version: 8,
    sources: { r: { type: 'raster', tiles, tileSize: 256, maxzoom: 19, attribution } },
    layers: [{ id: 'r', type: 'raster', source: 'r' }]
  }
}

/** Night palette. Order matters: the first matching rule wins. */
const NIGHT = {
  background: '#1b2230',
  water: '#0d1524',
  park: '#1c2a26',
  landuse: '#1f2734',
  sand: '#232a35',
  building: '#283143',
  building3d: '#2c364a',
  motorway: '#6b5a44',
  trunk: '#4d5566',
  road: '#384254',
  minor: '#303a4b',
  casing: '#161c27',
  path: '#3a4252',
  rail: '#4a5060',
  boundary: '#56607a',
  text: '#c3cad8',
  textMajor: '#e6e9f0',
  halo: '#121823',
  poiText: '#b5a27a'
}

function nightColorFor (layer) {
  const id = layer.id
  if (layer.type === 'background') return NIGHT.background
  if (/water/.test(id)) return NIGHT.water
  if (/park|wood|grass|wetland|pitch|cemetery|golf/.test(id)) return NIGHT.park
  if (/sand|ice/.test(id)) return NIGHT.sand
  if (/building-3d/.test(id)) return NIGHT.building3d
  if (/building/.test(id)) return NIGHT.building
  if (/aeroway/.test(id)) return NIGHT.minor
  if (/landuse|landcover|natural|residential|hospital|school/.test(id)) return NIGHT.landuse
  if (/casing/.test(id)) return NIGHT.casing
  if (/rail/.test(id)) return NIGHT.rail
  if (/motorway/.test(id)) return NIGHT.motorway
  if (/trunk|primary/.test(id)) return NIGHT.trunk
  if (/secondary|tertiary|street|link/.test(id)) return NIGHT.road
  if (/path|pedestrian/.test(id)) return NIGHT.path
  if (/minor|service|track/.test(id)) return NIGHT.minor
  if (/boundary/.test(id)) return NIGHT.boundary
  return null
}

function toNight (style) {
  for (const layer of style.layers) {
    const paint = (layer.paint ??= {})
    const color = nightColorFor(layer)
    if (layer.type === 'background' && color) paint['background-color'] = color
    else if (layer.type === 'fill' && color) { paint['fill-color'] = color; delete paint['fill-pattern']; if (/building/.test(layer.id)) paint['fill-outline-color'] = '#1d2433' }
    else if (layer.type === 'fill-extrusion' && color) { paint['fill-extrusion-color'] = color; paint['fill-extrusion-opacity'] = 0.9 }
    else if (layer.type === 'line' && color) paint['line-color'] = color
    else if (layer.type === 'raster' || layer.type === 'hillshade') layer.layout = { ...(layer.layout ?? {}), visibility: 'none' }
    else if (layer.type === 'symbol') {
      const major = /label_(city|town|state|country)|highway-name-major/.test(layer.id)
      const poi = /^poi/.test(layer.id)
      paint['text-color'] = poi ? NIGHT.poiText : major ? NIGHT.textMajor : NIGHT.text
      paint['text-halo-color'] = NIGHT.halo
      paint['text-halo-width'] = 1.2
      if (poi) paint['icon-opacity'] = 0.75
    }
    if (layer.id === 'road_area_pattern') layer.layout = { ...(layer.layout ?? {}), visibility: 'none' }
  }
  return style
}

function toSatellite (style) {
  style.sources.esri = {
    type: 'raster',
    tiles: [`${ESRI}World_Imagery/MapServer/tile/{z}/{y}/{x}`],
    tileSize: 256,
    maxzoom: 19,
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics'
  }
  const keep = []
  for (const layer of style.layers) {
    if (layer.type === 'background') { keep.push(layer); continue }
    if (layer.type === 'symbol') {
      const paint = (layer.paint ??= {})
      paint['text-color'] = /^poi/.test(layer.id) ? '#ffe9b8' : '#ffffff'
      paint['text-halo-color'] = 'rgba(0,0,0,0.85)'
      paint['text-halo-width'] = 1.4
      keep.push(layer)
      continue
    }
    if (layer.type === 'line' && /road|bridge|tunnel/.test(layer.id) && !/casing|rail|path|pedestrian|area|arrow/.test(layer.id)) {
      layer.paint = { ...(layer.paint ?? {}), 'line-opacity': 0.45 }
      keep.push(layer)
    }
  }
  keep.splice(1, 0, { id: 'esri-imagery', type: 'raster', source: 'esri' })
  style.layers = keep
  return style
}

/** The full MapLibre style for a look ('light' | 'night' | 'satellite'). */
export async function styleFor (look) {
  let style
  try {
    style = await loadBase()
  } catch (err) {
    console.warn('vtm-chronicle-phone-map | Vector map unavailable, using raster tiles', err?.message ?? err)
    if (look === 'satellite') return rasterStyle([`${ESRI}World_Imagery/MapServer/tile/{z}/{y}/{x}`], 'Imagery &copy; Esri')
    if (look === 'night') return rasterStyle([`${ESRI}Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`], '&copy; Esri')
    return rasterStyle([`${ESRI}World_Street_Map/MapServer/tile/{z}/{y}/{x}`], '&copy; Esri, &copy; OpenStreetMap contributors')
  }
  if (look === 'night') return toNight(style)
  if (look === 'satellite') return toSatellite(style)
  return style
}

/** Which looks are dark (white UI text over them). */
export const DARK_LOOKS = ['night', 'satellite']
export const LOOKS = ['light', 'night', 'satellite']

/** Old 1.0 look names to 2.0 ones. */
export function lookFrom (old) {
  if (LOOKS.includes(old)) return old
  if (old === 'satellite') return 'satellite'
  if (old === 'night' || old === 'noir') return 'night'
  return 'light'
}
