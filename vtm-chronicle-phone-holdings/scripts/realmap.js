/**
 * Airbnb (Holdings) 0.4.1: the real map. When Nocturne Maps is on, the map views use its MapLibre
 * and its night look over real Las Vegas streets, with price pins at the true coordinates, instead
 * of the drawn sketch (citymap.js stays as the fallback when Maps is off).
 *
 * realMapHtml(cfg, fallback) puts a placeholder in the page; mountRealMaps(root, handlers) turns
 * every placeholder under root into a map after the page is drawn.
 *   cfg = { pins: [{ id, lat, lng, text, color, dim, on }], interactive, pick, picked: {lat, lng}, keep }
 *   handlers = { pin (id, markerEl, map), pick ({ lat, lng }) }
 * `keep` is an object (the app's ui) whose mapCam remembers where the map was looked at, so a redraw
 * doesn't jump.
 */

import { esc } from './store.js'
import { CITY_BOUNDS } from './rules.js'

const MAP_ID = 'vtm-chronicle-phone-map'
const VEGAS = { lat: 36.1447, lng: -115.1729 }
const configs = new Map()
const live = new Set()
let seq = 0
let stylesMod = null

export const realMapOn = () => !!globalThis.window?.maplibregl && !!game.modules.get(MAP_ID)?.active

/** A placeholder for a real map, or `fallback` (the drawn map) when Nocturne Maps isn't there. */
export function realMapHtml (cfg, fallback = '') {
  if (!realMapOn()) return fallback
  const id = `hxm${++seq}`
  configs.set(id, cfg)
  if (configs.size > 40) configs.delete(configs.keys().next().value)
  return `<div class="hx-real${cfg.pick ? ' is-pick' : ''}${cfg.interactive === false ? ' is-still' : ''}" data-realmap="${id}"><div class="hx-real-wait"><i class="fa-solid fa-map-location-dot"></i></div></div>`
}

async function styleFor (look) {
  stylesMod ??= await import(new URL(`../../${MAP_ID}/scripts/v2/map-styles.js`, import.meta.url).href)
  return stylesMod.styleFor(look)
}

/** A price pin: a white pill with the price, like the real app. */
function pinEl (p, handlers, getMap) {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = `hx-rpin${p.dim ? ' is-dim' : ''}${p.on ? ' is-on' : ''}`
  b.dataset.rpin = p.id
  b.innerHTML = `<i style="background:${esc(p.color ?? '#ff385c')}"></i>${esc(p.text ?? '')}`
  b.setAttribute('aria-label', p.label ?? p.text ?? '')
  b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); handlers.pin?.(p.id, b, getMap()) })
  return b
}

function pickEl () {
  const e = document.createElement('div')
  e.className = 'hx-rpick'
  e.innerHTML = '<i class="fa-solid fa-location-dot"></i>'
  return e
}

let geoMod = null
/**
 * An address to places [{ name, address, lat, lng }], through Nocturne Maps' own search (its Geoapify key
 * when the Storyteller set one, the free search otherwise), kept to the city when it knows the city.
 */
export async function findAddress (q, city = 'Las Vegas') {
  if (!game.modules.get(MAP_ID)?.active) return []
  geoMod ??= await import(new URL(`../../${MAP_ID}/scripts/v2/geo2.js`, import.meta.url).href)
  const b = CITY_BOUNDS[city]
  const box = b ? [b.west, b.south, b.east, b.north] : null
  const near = b ? { lat: (b.south + b.north) / 2, lng: (b.west + b.east) / 2 } : null
  let out = geoMod.hasKey() ? await geoMod.geocode(q, { box, near, full: true, limit: 5 }) : []
  if (!out.length) out = await geoMod.photon(q, { box, near, limit: 5 })
  return out.filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lng))
}

/** Turn every map placeholder under root into a live map. Old maps that left the page are freed. */
export async function mountRealMaps (root, handlers = {}) {
  for (const m of [...live]) if (!m.getContainer().isConnected) { try { m.remove() } catch { /* gone */ } live.delete(m) }
  const ml = globalThis.window?.maplibregl
  if (!ml) return
  for (const el of root.querySelectorAll('[data-realmap]')) {
    const cfg = configs.get(el.dataset.realmap)
    if (!cfg || el.dataset.mounted) continue
    el.dataset.mounted = '1'
    let style
    try { style = await styleFor('night') } catch (err) { console.warn('vtm-chronicle-phone-holdings | real map unavailable', err); continue }
    if (!el.isConnected) continue
    el.querySelector('.hx-real-wait')?.remove()
    const pins = (cfg.pins ?? []).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng))
    const cam = cfg.keep?.mapCam
    const one = pins.length === 1 ? pins[0] : null
    const start = cam ?? (cfg.picked && Number.isFinite(cfg.picked.lat) ? { center: [cfg.picked.lng, cfg.picked.lat], zoom: 14 } : one ? { center: [one.lng, one.lat], zoom: 14.2 } : { center: [VEGAS.lng, VEGAS.lat], zoom: 10.6 })
    const map = new ml.Map({ container: el, style, center: start.center, zoom: start.zoom, interactive: cfg.interactive !== false, attributionControl: { compact: true }, fadeDuration: 100, dragRotate: false, pitchWithRotate: false })
    live.add(map)
    map.touchZoomRotate?.disableRotation?.()
    if (!cam && pins.length > 1) {
      // Frame where most places are (a far-off squat doesn't zoom the whole city out); pinch to see the rest.
      const mid = (k) => pins.map(p => p[k]).sort((a, b) => a - b)[Math.floor(pins.length / 2)]
      const c = { lat: mid('lat'), lng: mid('lng') }
      const near = pins.filter(p => Math.abs(p.lat - c.lat) < 0.05 && Math.abs(p.lng - c.lng) < 0.06)
      const b = new ml.LngLatBounds()
      for (const p of (near.length > 1 ? near : pins)) b.extend([p.lng, p.lat])
      map.fitBounds(b, { padding: { top: 40, bottom: 110, left: 40, right: 40 }, maxZoom: 14, duration: 0 })
    }
    const getMap = () => map
    for (const p of pins) new ml.Marker({ element: pinEl(p, handlers, getMap), anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map)
    if (cfg.pick) {
      let marker = cfg.picked && Number.isFinite(cfg.picked.lat) ? new ml.Marker({ element: pickEl(), anchor: 'bottom' }).setLngLat([cfg.picked.lng, cfg.picked.lat]).addTo(map) : null
      map.getCanvas().style.cursor = 'crosshair'
      map.on('click', (e) => {
        const ll = { lat: Math.round(e.lngLat.lat * 1e5) / 1e5, lng: Math.round(e.lngLat.lng * 1e5) / 1e5 }
        if (marker) marker.setLngLat([ll.lng, ll.lat])
        else marker = new ml.Marker({ element: pickEl(), anchor: 'bottom' }).setLngLat([ll.lng, ll.lat]).addTo(map)
        handlers.pick?.(ll, el)
      })
      el._hxClearPick = () => { marker?.remove(); marker = null }
      el._hxSetPick = (ll) => {
        if (marker) marker.setLngLat([ll.lng, ll.lat])
        else marker = new ml.Marker({ element: pickEl(), anchor: 'bottom' }).setLngLat([ll.lng, ll.lat]).addTo(map)
        map.flyTo({ center: [ll.lng, ll.lat], zoom: Math.max(map.getZoom(), 15), duration: 700 })
      }
    } else if (handlers.background) {
      map.on('click', () => handlers.background(map))
    }
    if (cfg.keep) map.on('moveend', () => { const c = map.getCenter(); cfg.keep.mapCam = { center: [c.lng, c.lat], zoom: map.getZoom() } })
    map.on('load', () => el.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))
  }
}
