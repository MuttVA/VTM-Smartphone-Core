/**
 * Nocturne Maps 1.6: place photos and pin colours, the rules (no Foundry, no DOM, so Node can test them).
 *
 * Photos people add live in their own map store, flag `photos`:
 *   { [setId]: { id, name, lat, lng, itemId, list: [photo], hide: [photoId] } }
 * A set belongs to a place by its saved pin (itemId) or by being at the same spot with the same name.
 * A photo: { id, src, thumb, credit, page, source: 'unsplash'|'commons'|'upload'|'link', by, at, w, h }
 */

import { haversine } from '../travel-rules.js'

export const MAX_PHOTOS_PER_SET = 30
export const SOURCES = ['unsplash', 'commons', 'upload', 'link']

/** Lower case, no accents, no "the", no punctuation. */
export function normName (s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|las vegas|lv)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A place with no real name of its own (a dropped pin, a bare address). */
export function isUnnamed (place) {
  const n = String(place?.name ?? place?.label ?? '').trim()
  return !n || n === 'Dropped pin' || /^near /i.test(n) || place?.category === 'Address' || place?.category === 'Street' || place?.category === 'Dropped pin'
}

export function sameName (a, b) {
  const x = normName(a)
  const y = normName(b)
  if (!x || !y) return false
  if (x === y) return true
  const [s, l] = x.length < y.length ? [x, y] : [y, x]
  return s.length >= 4 && (l.startsWith(`${s} `) || l.endsWith(` ${s}`) || l.includes(` ${s} `))
}

/** The key a place's photos are filed under. Items carry their id, so renaming a pin keeps its photos. */
export function photoKeyOf (place) {
  return {
    name: isUnnamed(place) ? '' : String(place?.name ?? place?.label ?? '').trim().slice(0, 80),
    lat: Number(place?.lat),
    lng: Number(place?.lng),
    itemId: place?.itemId ?? (place?.type === 'marker' ? place.id : null) ?? null
  }
}

/** Does this stored set belong to this place? */
export function setMatches (set, place) {
  if (!set || !place) return false
  const key = photoKeyOf(place)
  if (key.itemId && set.itemId === key.itemId) return true
  if (!Number.isFinite(set.lat) || !Number.isFinite(key.lat)) return false
  const d = haversine(set, key)
  if (d > 80) return false
  if (!key.name || !set.name) return !key.name && !set.name && d < 15
  return sameName(set.name, key.name)
}

// http(s), an embedded picture, or a Foundry data path (no other scheme: "data:text/html", "javascript:"...).
const SAFE_SRC = /^(https?:\/\/|data:image\/(png|jpe?g|webp|gif|avif);base64,|(?![a-z][a-z0-9+.-]*:)[a-z0-9_.~%/-][^"'<>\s]*$)/i

/** A stored photo made safe, or null. */
export function cleanPhoto (raw) {
  if (!raw || typeof raw !== 'object') return null
  const src = String(raw.src ?? '').trim()
  if (!src || /^\s*javascript:/i.test(src) || /["'<>]/.test(src) || !SAFE_SRC.test(src)) return null
  if (!src.startsWith('data:') && src.length > 2000) return null
  const thumb = String(raw.thumb ?? '').trim()
  const page = String(raw.page ?? '').trim()
  return {
    id: String(raw.id ?? '').slice(0, 40) || null,
    src,
    thumb: thumb && SAFE_SRC.test(thumb) && !/["'<>]/.test(thumb) && thumb.length < 2000 ? thumb : '',
    credit: String(raw.credit ?? '').replace(/[<>]/g, '').slice(0, 100),
    page: /^https:\/\//.test(page) && !/["'<>]/.test(page) ? page.slice(0, 500) : '',
    source: SOURCES.includes(raw.source) ? raw.source : 'link',
    by: String(raw.by ?? '').slice(0, 40),
    at: Number(raw.at) || 0,
    w: Number(raw.w) || 0,
    h: Number(raw.h) || 0
  }
}

/** A stored set made safe. */
export function cleanSet (raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null
  const list = (Array.isArray(raw.list) ? raw.list : []).map(cleanPhoto).filter(p => p?.id).slice(0, MAX_PHOTOS_PER_SET)
  return {
    id: String(raw.id).slice(0, 40),
    name: String(raw.name ?? '').slice(0, 80),
    lat: Number(raw.lat),
    lng: Number(raw.lng),
    itemId: raw.itemId ? String(raw.itemId) : null,
    list,
    hide: (Array.isArray(raw.hide) ? raw.hide : []).map(String).slice(0, 200)
  }
}

/**
 * The photos people added for a place, newest first, the Storyteller's first of all.
 * sets: [{ ...set, storeKey }]. Returns { photos: [{ ...photo, storeKey, setId }], hidden: Set of auto photo ids }.
 * Hides: the Storyteller's hide an auto photo for everyone; a player's only for them.
 */
export function userPhotosFor (sets, place, { me = null } = {}) {
  const photos = []
  const hidden = new Set()
  for (const raw of sets ?? []) {
    const set = cleanSet(raw)
    if (!set || !setMatches(set, place)) continue
    const key = raw.storeKey ?? 'gm'
    if (key === 'gm' || key === me) for (const id of set.hide) hidden.add(id)
    for (const p of set.list) photos.push({ ...p, storeKey: key, setId: set.id })
  }
  photos.sort((a, b) => (a.storeKey === 'gm' ? 0 : 1) - (b.storeKey === 'gm' ? 0 : 1) || b.at - a.at)
  const seen = new Set()
  return { photos: photos.filter(p => !seen.has(p.src) && seen.add(p.src)), hidden }
}

/** Everything to show: people's photos first, then the automatic ones not hidden. */
export function mergePhotos (user, auto, hidden = new Set()) {
  const seen = new Set(user.map(p => p.src))
  return [...user, ...(auto ?? []).filter(p => !hidden.has(p.id) && !seen.has(p.src) && seen.add(p.src))]
}

// ------------------------------------------------------------------ Wikimedia Commons

const PICTURE = /\.(jpe?g|png|webp|gif|tiff?)$/i
const NOT_PHOTO = /\b(map|plan|logo|diagram|locator|seal|flag|coat of arms|chart|svg|signature)\b/i

/** Is this Commons file worth showing as a place photo? */
export function commonsOk (title, mime = '') {
  const t = String(title ?? '').replace(/^File:/, '')
  if (!PICTURE.test(t)) return false
  if (mime && !/^image\/(jpeg|png|webp|gif|tiff)$/.test(mime)) return false
  return !NOT_PHOTO.test(t)
}

const stripTags = s => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim()

/** A Commons imageinfo page as a photo. */
export function commonsPhoto (page, { nearby = false } = {}) {
  const info = page?.imageinfo?.[0]
  if (!info?.url || !commonsOk(page.title, info.mime)) return null
  const meta = info.extmetadata ?? {}
  const artist = stripTags(meta.Artist?.value).slice(0, 60)
  const license = stripTags(meta.LicenseShortName?.value).slice(0, 30)
  const w = Number(info.width) || 0
  const h = Number(info.height) || 0
  // The viewer wants about 1280 px wide; a small original is used as it is (a TIFF always goes through a thumbnail).
  const tiff = /\.tiff?$/i.test(page.title)
  const big = info.thumburl && (w > 1280 || tiff) ? info.thumburl.replace(/\/(\d+)px-/, '/1280px-') : info.url
  const photo = cleanPhoto({
    id: `c:${page.pageid ?? page.title}`,
    src: big,
    thumb: info.thumburl || info.url,
    credit: [artist, license, 'Wikimedia Commons'].filter(Boolean).join(' · '),
    page: info.descriptionurl || '',
    source: 'commons',
    w,
    h
  })
  return photo ? { ...photo, nearby, title: page.title } : null
}

/** Search words for Commons: the place's name near its spot. */
export function commonsSearch (place, radiusM = 600) {
  // CirrusSearch reads quotes and minus signs as operators: plain words only.
  const name = String(place?.name ?? place?.label ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 80)
  if (!name) return ''
  return `nearcoord:${Math.round(radiusM)}m,${Number(place.lat).toFixed(5)},${Number(place.lng).toFixed(5)} ${name}`
}

// ------------------------------------------------------------------ Unsplash (through Scene Scout's helper)

/** The helper cuts Unsplash pictures square around faces; a place wants them wide. */
export function unsplashSized (url, w, h) {
  const s = String(url ?? '')
  if (!/images\.unsplash\.com/.test(s)) return s
  const base = s.replace(/([?&])(w|h|fit|crop|q|fm)=[^&]*/g, '$1').replace(/[?&]+$/, '').replace(/\?&+/, '?').replace(/&&+/g, '&')
  return `${base}${base.includes('?') ? '&' : '?'}w=${w}&h=${h}&fit=crop&crop=entropy&q=80&fm=jpg`
}

// ------------------------------------------------------------------ pin colours

/** What can be coloured, in the order the colour sheet lists them (kinds come from KINDS). */
export const COLOR_SLOTS = [
  ['pick', 'Search result pin', 'fa-solid fa-location-pin', '#ea4335'],
  ['places', 'Places nearby (chips)', 'fa-solid fa-utensils', '#b3123b']
]

const HEX = /^#[0-9a-f]{6}$/i

/** A colour map made safe: { slot: '#rrggbb' }. */
export function cleanColors (raw, slots) {
  const out = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw)) if (slots.has(k) && HEX.test(String(v))) out[k] = String(v).toLowerCase()
  return out
}

/** A player's own colour beats the Storyteller's, which beats the built-in one. */
export function colorFor (slot, mine, everyone, fallback) {
  return mine?.[slot] ?? everyone?.[slot] ?? fallback
}

/** A darker shade of a colour, for outlines and the glyph inside a pin. */
export function shade (hex, by = 0.35) {
  if (!HEX.test(String(hex))) return hex
  const n = parseInt(hex.slice(1), 16)
  const f = c => Math.max(0, Math.round(c * (1 - by))).toString(16).padStart(2, '0')
  return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`
}

/** Black or white text on this colour. */
export function inkOn (hex) {
  if (!HEX.test(String(hex))) return '#fff'
  const n = parseInt(hex.slice(1), 16)
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.68 ? '#202124' : '#fff'
}
