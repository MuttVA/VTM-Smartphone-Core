/**
 * Dead Drop 0.4: the small real map at the top of a job and under the pitch in the chat. Uses Nocturne
 * Maps' MapLibre and its night look over real Las Vegas streets. Without Maps (or MapLibre) the drawn
 * street pattern stays, so the layout never jumps.
 *
 *   miniMapHtml({ spot: {lat, lng}, me: {lat, lng} | null, cls }) puts a placeholder in the page.
 *   mountMiniMaps(root) turns every placeholder under root into a still map after the page is drawn.
 */

const MAP_ID = 'vtm-chronicle-phone-map'
const configs = new Map()
const live = new Set()
let seq = 0
let stylesMod = null

const hasSpot = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng)
export const miniMapOn = () => !!globalThis.window?.maplibregl && !!game.modules.get(MAP_ID)?.active

/** Straight-line distance in meters. */
export function meters (a, b) {
  const R = 6371008.8
  const rad = d => d * Math.PI / 180
  const s = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

/** "1.8 mi" and "9 min drive" from a straight line (streets add about a third; city driving ~25 mph). */
export function tripLine (from, to) {
  if (!hasSpot(from) || !hasSpot(to)) return null
  const m = meters(from, to) * 1.3
  const mi = m / 1609.34
  const mins = Math.max(1, Math.round(m / 11.2 / 60 + (m > 300 ? 1.5 : 0)))
  return { dist: mi < 0.1 ? `${Math.round(m * 3.281 / 10) * 10} ft` : `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`, time: `${mins} min drive` }
}

const DRAWN = `<svg class="dd-streets" viewBox="0 0 280 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="280" height="200" fill="#1a1d22"/><g stroke="#262a31" stroke-width="10"><path d="M0 40H280M0 120H280M40 0V200M130 0V200M220 0V200"/></g><g stroke="#2e333c" stroke-width="16"><path d="M-10 190L290 40"/></g><g stroke="#20242a" stroke-width="5"><path d="M0 80H280M0 160H280M85 0V200M175 0V200M262 0V200"/></g></svg>`

export function miniMapHtml ({ spot, me = null, cls = '' }) {
  if (!hasSpot(spot)) return ''
  const id = `ddm${++seq}`
  configs.set(id, { spot, me: hasSpot(me) ? me : null })
  if (configs.size > 40) configs.delete(configs.keys().next().value)
  return `<div class="dd-map ${cls}" data-ddmap="${id}">${DRAWN}<span class="dd-map-pin"><i class="fa-solid fa-location-dot"></i></span></div>`
}

export async function mountMiniMaps (root) {
  for (const m of [...live]) if (!m.getContainer().isConnected) { try { m.remove() } catch { /* gone */ } live.delete(m) }
  const ml = globalThis.window?.maplibregl
  if (!ml || !game.modules.get(MAP_ID)?.active) return
  for (const el of root.querySelectorAll('[data-ddmap]')) {
    const cfg = configs.get(el.dataset.ddmap)
    if (!cfg || el.dataset.mounted) continue
    el.dataset.mounted = '1'
    let style
    try {
      stylesMod ??= await import(new URL(`../../${MAP_ID}/scripts/v2/map-styles.js`, import.meta.url).href)
      style = await stylesMod.styleFor('night')
    } catch (err) { console.warn('vtm-chronicle-phone-jobs | map unavailable', err); continue }
    if (!el.isConnected) continue
    const box = document.createElement('div')
    box.className = 'dd-map-live'
    el.appendChild(box)
    const { spot, me } = cfg
    const map = new ml.Map({ container: box, style, center: [spot.lng, spot.lat], zoom: 14.3, interactive: false, attributionControl: false, fadeDuration: 0 })
    live.add(map)
    const pin = document.createElement('div')
    pin.className = 'dd-map-mark'
    pin.innerHTML = '<i class="fa-solid fa-location-dot"></i>'
    new ml.Marker({ element: pin, anchor: 'bottom' }).setLngLat([spot.lng, spot.lat]).addTo(map)
    if (me && meters(me, spot) < 25000) {
      const dot = document.createElement('div')
      dot.className = 'dd-map-me'
      new ml.Marker({ element: dot }).setLngLat([me.lng, me.lat]).addTo(map)
      const b = new ml.LngLatBounds([spot.lng, spot.lat], [spot.lng, spot.lat]).extend([me.lng, me.lat])
      map.fitBounds(b, { padding: { top: 46, bottom: 34, left: 40, right: 40 }, maxZoom: 15, duration: 0 })
      map.on('load', () => {
        try {
          map.addSource('dd-line', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[me.lng, me.lat], [spot.lng, spot.lat]] } } })
          map.addLayer({ id: 'dd-line', type: 'line', source: 'dd-line', paint: { 'line-color': '#7ea6ff', 'line-width': 3, 'line-dasharray': [1.5, 1.5] } })
        } catch { /* the line is a nicety */ }
      })
    }
    map.on('load', () => el.classList.add('is-live'))
  }
}
