/**
 * Dead Drop: where a job can be. Vegas spots, the places players hold (Holdings), Maps' own search and
 * reverse lookup (Nocturne Maps 2.0), with OpenStreetMap as the fallback.
 */

import { VEGAS_SPOTS } from './rules.js'

const MAP_ID = 'vtm-chronicle-phone-map'
const HOLDINGS_ID = 'vtm-chronicle-phone-holdings'
export const VEGAS_CENTER = { lat: 36.1447, lng: -115.1530 }
const BOX = [-115.48, 35.90, -114.80, 36.45]

let geo2 = null
/** Maps 2.0's geocoder (shared module instance, so it already has the Geoapify key). */
async function mapsGeo () {
  if (geo2 !== null) return geo2 || null
  if (!game.modules.get(MAP_ID)?.active) { geo2 = false; return null }
  try { geo2 = await import(`/modules/${MAP_ID}/scripts/v2/geo2.js`) } catch { geo2 = false }
  return geo2 || null
}

let styles = null
export async function mapStyle () {
  if (styles === null) {
    try { styles = await import(`/modules/${MAP_ID}/scripts/v2/map-styles.js`) } catch { styles = false }
  }
  if (styles) { try { return await styles.styleFor('night') } catch { /* fall through */ } }
  return {
    version: 8,
    sources: { esri: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, attribution: '&copy; Esri' } },
    layers: [{ id: 'esri', type: 'raster', source: 'esri' }]
  }
}

const tidy = (parts) => parts.map(s => String(s ?? '').trim()).filter(p => p && !/^(United States|Nevada|Clark County|\d{5}|NV)$/i.test(p))

async function nominatim (query) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&bounded=1&viewbox=${BOX[0]},${BOX[3]},${BOX[2]},${BOX[1]}&q=${encodeURIComponent(query)}`
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`search ${res.status}`)
  const list = await res.json()
  return (Array.isArray(list) ? list : []).map(r => {
    const parts = tidy(String(r.display_name ?? '').split(','))
    return { label: parts.slice(0, 2).join(', ').slice(0, 100), area: parts[2] ?? '', lat: Number(r.lat), lng: Number(r.lon) }
  }).filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lng))
}

/** Search Las Vegas for a place: [{ label, area, lat, lng }]. */
export async function searchPlaces (query) {
  const q = String(query ?? '').trim()
  if (!q) return []
  const g = await mapsGeo()
  if (g?.hasKey?.()) {
    try {
      const hits = await g.geocode(q, { box: BOX, full: true, limit: 6 })
      if (hits.length) return hits.map(p => ({ label: String(p.name ?? p.label ?? '').slice(0, 100), area: String(p.address ?? '').split(',').slice(-2, -1)[0]?.trim() ?? '', lat: p.lat, lng: p.lng }))
    } catch { /* fall through */ }
  }
  return nominatim(q)
}

/** What's at a tapped spot, as a short label. */
export async function whatsHere (lat, lng) {
  const g = await mapsGeo()
  try {
    const p = g?.reverse ? await g.reverse(lat, lng) : null
    if (p) return { label: String(p.name || p.address || 'Pinned spot').slice(0, 100), area: String(p.address ?? '').split(',').map(s => s.trim()).filter(Boolean).slice(-2, -1)[0] ?? '' }
  } catch { /* fall through */ }
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=18&lat=${lat}&lon=${lng}`, { headers: { Accept: 'application/json' } })
    const r = await res.json()
    const a = r?.address ?? {}
    const street = [a.house_number, a.road].filter(Boolean).join(' ')
    return { label: (r?.name || street || 'Pinned spot').slice(0, 100), area: a.neighbourhood || a.suburb || a.city || '' }
  } catch { return { label: 'Pinned spot', area: '' } }
}

/** The places players hold, from Holdings: [{ propId, label, area, lat, lng, type, ownerId, ownerName }]. */
export function heldPlaces () {
  const h = game.modules.get(HOLDINGS_ID)
  if (!h?.active || typeof h.api?.state !== 'function') return []
  let props = []
  try { props = h.api.state()?.props ?? [] } catch { return [] }
  return props.filter(p => p && p.id).map(p => ({
    propId: p.id, label: p.name ?? 'A place', area: p.area ?? '', lat: Number.isFinite(p.lat) ? p.lat : null, lng: Number.isFinite(p.lng) ? p.lng : null,
    type: p.type ?? 'haven', ownerId: p.ownerId ?? null, ownerName: game.actors.get(p.ownerId)?.name ?? ''
  })).sort((a, b) => a.ownerName.localeCompare(b.ownerName) || a.label.localeCompare(b.label))
}

/** The player characters behind a held place (its owner, or a coterie's members). */
export function ownersOfPlace (ownerId) {
  const a = game.actors.get(ownerId)
  if (!a) return []
  if (a.type !== 'group') return [a.id]
  return (a.system?.members ?? []).map(u => { try { return fromUuidSync(u)?.id } catch { return null } }).filter(Boolean)
}

/** A place from a name (the Co-Storyteller's "place"): a Vegas spot, a held place, a search hit, or just the name. */
export async function placeFromText (text) {
  const t = String(text ?? '').trim()
  if (!t) return { place: null, holding: null }
  const lc = t.toLowerCase()
  const held = heldPlaces().find(p => p.label.toLowerCase() === lc)
  if (held) return { place: { label: held.label, area: held.area, lat: held.lat, lng: held.lng }, holding: { propId: held.propId, label: held.label, kind: 'protect', ownerId: held.ownerId } }
  const spot = VEGAS_SPOTS.find(s => s.label.toLowerCase() === lc) ?? VEGAS_SPOTS.find(s => lc.includes(s.label.toLowerCase()) || s.label.toLowerCase().includes(lc))
  if (spot) return { place: { label: spot.label, area: spot.area, lat: spot.lat, lng: spot.lng }, holding: null }
  try {
    const hit = (await searchPlaces(t))[0]
    if (hit) return { place: { ...hit, label: t.length <= 60 ? t : hit.label }, holding: null }
  } catch { /* offline */ }
  return { place: { label: t.slice(0, 120), area: '', lat: null, lng: null }, holding: null }
}
