/**
 * Nocturne Maps 1.6: place photos, like the big maps apps.
 *
 * Every place card shows a strip of photos under its buttons: a wide first photo, then squares,
 * "+N" for the rest, and an Add tile. Tap a photo for the full-screen viewer (swipe, arrows,
 * credit); "See all" opens a Google Images style grid.
 *
 * Where photos come from:
 *   - automatically: Wikimedia Commons pictures of that place (its name, searched near its spot),
 *     its OSM/Wikidata picture when it has one, and pictures taken right there when nothing is named.
 *     Free, keyless, straight from the browser.
 *   - people: Unsplash search (through Scene Scout's helper, on the PC that runs it), a Wikimedia
 *     search, a picture from the phone / a file / a drop / a paste, or a picture link.
 *     Added photos are kept in the adder's own map store (flag `photos`) and everyone sees them.
 */

import {
  userPhotosFor, mergePhotos, photoKeyOf, setMatches, cleanSet, cleanPhoto, isUnnamed,
  commonsPhoto, commonsSearch, unsplashSized, MAX_PHOTOS_PER_SET
} from './photo-rules.js'

let H = null
let A = null
export function setup (host, app) { H = host; A = app }

const esc = s => H.esc(s)
const COMMONS = 'https://commons.wikimedia.org/w/api.php'
const II = { prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiextmetadatafilter: 'Artist|LicenseShortName', iiurlwidth: '500' }
const LOG = 'vtm-chronicle-phone-map | photos'

// ------------------------------------------------------------------ automatic photos

const cache = new Map()
function once (key, fn) {
  if (!cache.has(key)) {
    const entry = { value: null, promise: null }
    entry.promise = fn().then(v => { entry.value = v; return v }).catch(err => { console.warn(LOG, err?.message ?? err); entry.value = []; return [] })
    cache.set(key, entry)
    if (cache.size > 300) cache.delete(cache.keys().next().value)
  }
  return cache.get(key)
}

async function commons (params) {
  const url = new URL(COMMONS)
  for (const [k, v] of Object.entries({ action: 'query', format: 'json', formatversion: '2', origin: '*', ...params })) url.searchParams.set(k, v)
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) })
  if (!res.ok) throw new Error(`Commons ${res.status}`)
  const data = await res.json()
  return (data?.query?.pages ?? []).slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
}

async function commonsByName (place) {
  const q = commonsSearch(place, place.precision === 'area' ? 3000 : 600)
  if (!q) return []
  const pages = await commons({ generator: 'search', gsrnamespace: '6', gsrlimit: '16', gsrsearch: q, ...II })
  return pages.map(p => commonsPhoto(p)).filter(Boolean)
}

async function commonsNearby (place, radius) {
  const pages = await commons({ generator: 'geosearch', ggscoord: `${place.lat}|${place.lng}`, ggsradius: String(radius), ggsnamespace: '6', ggslimit: '10', ...II })
  return pages.map(p => commonsPhoto(p, { nearby: true })).filter(Boolean)
}

async function commonsFiles (titles) {
  if (!titles.length) return []
  const pages = await commons({ titles: titles.slice(0, 10).join('|'), ...II })
  return pages.map(p => commonsPhoto(p)).filter(Boolean)
}

async function wikidataImage (qid) {
  if (!/^Q\d+$/.test(qid)) return []
  const url = `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${qid}&property=P18&format=json&origin=*`
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
  const data = await res.json()
  const files = (data?.claims?.P18 ?? []).map(c => c?.mainsnak?.datavalue?.value).filter(Boolean).map(f => `File:${f}`)
  return commonsFiles(files)
}

/** Picture tags a place's OSM data can carry. */
function tagFiles (tags) {
  const out = []
  const wc = String(tags?.wikimedia_commons ?? '')
  if (/^File:/i.test(wc)) out.push(wc)
  const img = String(tags?.image ?? '')
  const m = img.match(/commons\.wikimedia\.org\/wiki\/(File:[^?#]+)/i)
  if (m) out.push(decodeURIComponent(m[1]).replace(/_/g, ' '))
  else if (/^File:/i.test(img)) out.push(img)
  return out
}

const autoKey = place => `${photoKeyOf(place).name.toLowerCase()}@${Number(place.lat).toFixed(4)},${Number(place.lng).toFixed(4)}`

/**
 * The automatic photos for a place: { value (null while loading), promise }.
 * The place's own pictures first, then Commons by name, then pictures taken right there.
 */
function autoFor (place) {
  const tags = place.details ?? place.tags ?? {}
  const parts = []
  const files = tagFiles(tags)
  if (files.length) parts.push(once(`f|${files.join('|')}`, () => commonsFiles(files)))
  const qid = String(tags.wikidata ?? '').trim()
  if (qid) parts.push(once(`w|${qid}`, () => wikidataImage(qid)))
  const named = !isUnnamed(place)
  parts.push(once(`a|${autoKey(place)}`, async () => {
    const byName = named ? await commonsByName(place) : []
    if (byName.length >= 4) return byName
    const near = await commonsNearby(place, named ? 90 : 45).catch(() => [])
    return [...byName, ...near]
  }))
  const join = () => {
    const seen = new Set()
    return parts.flatMap(p => p.value ?? []).filter(p => !seen.has(p.id) && seen.add(p.id))
  }
  const done = parts.every(p => p.value)
  return { value: done ? join() : null, partial: join(), promise: Promise.all(parts.map(p => p.promise)).then(join) }
}

// ------------------------------------------------------------------ people's photos

function me () { return game.user.isGM ? 'gm' : game.user.id }

function userFor (place) {
  return userPhotosFor(H.photoSets(), place, { me: me() })
}

/** Everything a place shows right now: { list, loading }. */
function photosNow (place) {
  const user = userFor(place)
  const auto = autoFor(place)
  return { list: mergePhotos(user.photos, auto.value ?? auto.partial, user.hidden), loading: !auto.value, promise: auto.promise }
}

function mySetFor (place) {
  const mine = H.photoSets().filter(s => s.storeKey === me()).map(s => ({ ...cleanSet(s), storeKey: s.storeKey })).filter(s => s.id)
  const hit = mine.find(s => setMatches(s, place))
  if (hit) return hit
  return { id: foundry.utils.randomID(), ...photoKeyOf(place), list: [], hide: [], storeKey: me() }
}

async function addPhotos (inst, place, photos) {
  const set = mySetFor(place)
  const now = Date.now()
  const by = game.user.name
  const fresh = photos.map((p, i) => cleanPhoto({ ...p, id: foundry.utils.randomID(), by, at: now + i })).filter(Boolean)
  if (!fresh.length) return
  const have = new Set(set.list.map(p => p.src))
  set.list = [...fresh.filter(p => !have.has(p.src)), ...set.list].slice(0, MAX_PHOTOS_PER_SET)
  if (!set.itemId && place.itemId) set.itemId = place.itemId
  await H.writePhotoSet(set)
  A.toast(inst, fresh.length === 1 ? 'Photo added' : `${fresh.length} photos added`)
}

function canRemove (photo) {
  return photo.storeKey && (game.user.isGM || photo.storeKey === me())
}

async function removePhoto (inst, photo) {
  const raw = H.photoSets().find(s => s.storeKey === photo.storeKey && s.id === photo.setId)
  if (!raw) return
  const set = { ...cleanSet(raw), storeKey: raw.storeKey }
  set.list = set.list.filter(p => p.id !== photo.id)
  if (!set.list.length && !set.hide.length) await H.deletePhotoSet(set)
  else await H.writePhotoSet(set)
  A.toast(inst, 'Photo removed')
}

async function hideAuto (inst, place, photo) {
  const set = mySetFor(place)
  set.hide = [...new Set([...set.hide, photo.id])]
  await H.writePhotoSet(set)
  A.toast(inst, game.user.isGM ? 'Hidden for everyone' : 'Hidden for you')
}

// ------------------------------------------------------------------ Unsplash, through Scene Scout's helper

const HELPERS = ['http://127.0.0.1:30777', 'http://127.0.0.1:30787', 'http://127.0.0.1:30797', 'http://127.0.0.1:30807']
let helper = { at: 0, base: null, pending: null }

/** Scene Scout's helper on this PC (it holds the Unsplash key), or null. Asked at most once a minute. */
export async function findHelper () {
  if (helper.base) return helper.base
  if (helper.pending) return helper.pending
  if (Date.now() - helper.at < 60000) return null
  let custom = ''
  try { custom = String(game.settings.get('vtm-chronicle-scout', 'helperUrl') ?? '').trim().replace(/\/+$/, '') } catch { /* Scout not installed */ }
  helper.pending = (async () => {
    for (const base of [...new Set([custom, ...HELPERS].filter(Boolean))]) {
      try {
        const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) })
        if ((await res.json())?.ok) return base
      } catch { /* not there */ }
    }
    return null
  })()
  const base = await helper.pending
  helper = { at: Date.now(), base, pending: null }
  return base
}

async function unsplash (q, seen = []) {
  const base = await findHelper()
  if (!base) return { list: [], reason: 'no-helper' }
  const res = await fetch(`${base}/crowdpics`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ wants: { [q]: 30 }, seen }), signal: AbortSignal.timeout(60000) })
  const body = await res.json().catch(() => ({}))
  if (body?.ok === false) return { list: [], reason: body.reason || 'failed' }
  if (body?.limited) return { list: [], reason: 'limited' }
  const pics = Object.values(body?.pics ?? {})[0] ?? []
  return {
    list: pics.map(p => ({
      id: `u:${p.id}`,
      src: unsplashSized(p.url, 1600, 1067),
      thumb: unsplashSized(p.url, 480, 360),
      credit: p.credit ? `${p.credit} · Unsplash` : 'Unsplash',
      page: p.page || '',
      source: 'unsplash',
      w: 1600,
      h: 1067
    }))
  }
}

async function commonsFree (q) {
  const pages = await commons({ generator: 'search', gsrnamespace: '6', gsrlimit: '30', gsrsearch: `${q} filetype:bitmap`, ...II })
  return { list: pages.map(p => commonsPhoto(p)).filter(Boolean) }
}

// ------------------------------------------------------------------ the strip on the card

const STRIP_MAX = 8

function tileImg (p, cls = '') {
  return `<img class="${cls}" src="${esc(p.thumb || p.src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
}

/** The photo strip for a place's card. Keeps itself up to date while it's on screen. */
export function strip (inst, place) {
  const box = A.el('div', 'n2-photos')
  box.dataset.place = autoKey(place)
  const draw = () => {
    if (!box.isConnected && box.dataset.drawn) return
    box.dataset.drawn = '1'
    const { list, loading } = photosNow(place)
    box.innerHTML = ''
    if (!list.length && loading) {
      const row = A.el('div', 'n2-ph-row')
      for (let i = 0; i < 3; i++) row.append(A.el('div', `n2-ph is-wait${i === 0 ? ' is-lead' : ''}`))
      box.append(row)
      return
    }
    if (!list.length) {
      box.append(A.button('n2-ph-addline', '<i class="fa-solid fa-camera"></i><span>Add photos</span>', () => openAdd(inst, place), 'Add photos of this place'))
      return
    }
    const row = A.el('div', 'n2-ph-row')
    list.slice(0, STRIP_MAX).forEach((p, i) => {
      const more = i === STRIP_MAX - 1 && list.length > STRIP_MAX
      const badge = i === 0 && list.length > 1 ? `<span class="n2-ph-badge"><i class="fa-solid fa-images"></i> ${list.length}${loading ? '+' : ''}</span>` : ''
      const t = A.button(`n2-ph${i === 0 ? ' is-lead' : ''}${more ? ' is-more' : ''}`, `${tileImg(p)}${badge}${more ? `<span class="n2-ph-more">+${list.length - STRIP_MAX + 1}</span>` : ''}`,
        (ev) => more || ev?.target?.closest?.('.n2-ph-badge') ? openGallery(inst, place) : openViewer(inst, place, i), more ? 'See all photos' : (p.credit || 'Photo'))
      t.querySelector('img')?.addEventListener('error', () => t.remove())
      row.append(t)
    })
    row.append(A.button('n2-ph is-add', '<i class="fa-solid fa-camera"></i><span>Add</span>', () => openAdd(inst, place), 'Add photos'))
    scrollable(row)
    box.append(row)
  }
  draw()
  autoFor(place).promise.then(() => { if (box.isConnected) draw() })
  inst.photoRefresh = () => { if (box.isConnected) draw() }
  H.phone()?.acceptImageDrops?.(box, (path) => addPhotos(inst, place, [{ src: path, source: 'upload' }]), { hint: 'Add to this place' })
  return box
}

/** Called when any map store changes: added or removed photos show at once. */
export function refresh (inst) {
  inst.photoRefresh?.()
  inst.galleryRefresh?.()
}

function scrollable (row) {
  row.addEventListener('wheel', (e) => {
    if (row.scrollWidth <= row.clientWidth + 1) return
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    if (!d) return
    e.preventDefault()
    e.stopPropagation()
    row.scrollBy({ left: d })
  }, { passive: false })
  row.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || row.scrollWidth <= row.clientWidth + 1) return
    e.stopPropagation()
    const drag = { x: e.clientX, left: row.scrollLeft, moved: false }
    const move = (ev) => {
      const dx = ev.clientX - drag.x
      if (!drag.moved && Math.abs(dx) < 5) return
      drag.moved = true
      row.scrollLeft = drag.left - dx
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (!drag.moved) return
      const eat = (ev) => { ev.stopPropagation(); ev.preventDefault() }
      row.addEventListener('click', eat, { capture: true, once: true })
      setTimeout(() => row.removeEventListener('click', eat, { capture: true }), 50)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  })
}

// ------------------------------------------------------------------ overlays (gallery, viewer, add)

function overlay (inst, cls) {
  inst.root.querySelector(`.${cls}`)?.remove()
  const o = A.el('div', `n2-over ${cls}`)
  // The card and map under it shouldn't react to anything done in here.
  for (const t of ['pointerdown', 'wheel', 'click']) o.addEventListener(t, ev => ev.stopPropagation())
  inst.root.append(o)
  return o
}

function headBar (title, onBack, extra = null) {
  const bar = A.el('div', 'n2-over-head')
  bar.append(A.button('n2-icon', '<i class="fa-solid fa-arrow-left"></i>', onBack, 'Back'))
  bar.append(A.el('div', 'n2-over-title', esc(title)))
  if (extra) bar.append(extra)
  return bar
}

/** All photos of a place, laid out in justified rows like Google Images. */
export function openGallery (inst, place) {
  const o = overlay(inst, 'n2-gallery')
  const close = () => { inst.galleryRefresh = null; o.remove() }
  const draw = () => {
    const { list, loading } = photosNow(place)
    o.innerHTML = ''
    o.append(headBar(place.name || 'Photos', close, A.button('n2-icon', '<i class="fa-solid fa-camera"></i>', () => openAdd(inst, place), 'Add photos')))
    const body = A.el('div', 'n2-over-body')
    const sub = A.el('div', 'n2-gallery-sub', `${list.length} photo${list.length === 1 ? '' : 's'}${loading ? ' · finding more…' : ''}`)
    body.append(sub)
    const grid = A.el('div', 'n2-jgrid')
    list.forEach((p, i) => {
      const ratio = p.w && p.h ? Math.min(2.4, Math.max(0.5, p.w / p.h)) : 1.33
      const t = A.button('n2-jtile', `${tileImg(p)}${p.storeKey ? '<span class="n2-jtag" title="Added by a player or the Storyteller"><i class="fa-solid fa-user"></i></span>' : ''}`, () => openViewer(inst, place, i), p.credit || 'Photo')
      t.style.setProperty('--r', ratio)
      const img = t.querySelector('img')
      img.addEventListener('load', () => { if (!p.w && img.naturalWidth) t.style.setProperty('--r', Math.min(2.4, Math.max(0.5, img.naturalWidth / img.naturalHeight))) })
      img.addEventListener('error', () => t.remove())
      grid.append(t)
    })
    body.append(grid)
    if (!list.length && !loading) body.append(A.el('div', 'n2-empty', 'No photos yet. Add the first one.'))
    o.append(body)
    H.phone()?.acceptImageDrops?.(body, (path) => addPhotos(inst, place, [{ src: path, source: 'upload' }]), { hint: 'Add to this place' })
  }
  draw()
  inst.galleryRefresh = () => { if (o.isConnected) draw() }
  autoFor(place).promise.then(() => inst.galleryRefresh?.())
}

/** One photo, full screen: swipe or arrows for the next, credit at the bottom. */
export function openViewer (inst, place, index = 0) {
  const o = overlay(inst, 'n2-viewer')
  o.tabIndex = -1
  let list = photosNow(place).list
  let i = Math.max(0, Math.min(index, list.length - 1))
  const close = () => { o.remove(); document.removeEventListener('keydown', key, true) }
  const show = () => {
    list = photosNow(place).list
    if (!list.length) { close(); return }
    i = Math.max(0, Math.min(i, list.length - 1))
    const p = list[i]
    o.innerHTML = ''
    const top = A.el('div', 'n2-view-top')
    top.append(A.button('n2-icon', '<i class="fa-solid fa-xmark"></i>', close, 'Close'))
    top.append(A.el('div', 'n2-view-count', `${i + 1} / ${list.length}`))
    const tools = A.el('div', 'n2-view-tools')
    if (p.storeKey && canRemove(p)) {
      tools.append(A.button('n2-icon', '<i class="fa-solid fa-trash"></i>', async () => { await removePhoto(inst, p); show() }, 'Remove this photo'))
    } else if (!p.storeKey) {
      tools.append(A.button('n2-icon', '<i class="fa-solid fa-eye-slash"></i>', async () => { await hideAuto(inst, place, p); show() }, game.user.isGM ? 'Not this place: hide it for everyone' : 'Not this place: hide it for you'))
    }
    top.append(tools)
    o.append(top)
    const stage = A.el('div', 'n2-view-stage')
    stage.innerHTML = `<img src="${esc(p.src)}" alt="" referrerpolicy="no-referrer">`
    const img = stage.querySelector('img')
    img.addEventListener('error', () => { if (p.thumb && img.src !== p.thumb) img.src = p.thumb })
    o.append(stage)
    if (list.length > 1) {
      o.append(A.button('n2-view-nav is-prev', '<i class="fa-solid fa-chevron-left"></i>', () => go(-1), 'Previous'))
      o.append(A.button('n2-view-nav is-next', '<i class="fa-solid fa-chevron-right"></i>', () => go(1), 'Next'))
    }
    const cap = A.el('div', 'n2-view-cap')
    const who = p.storeKey ? `Added by ${esc(p.by || 'someone')}${p.credit ? ` · ${esc(p.credit)}` : ''}` : esc(p.credit || '')
    cap.innerHTML = `<span>${who}${p.nearby ? ' <em>· taken nearby</em>' : ''}</span>${p.page ? `<a href="${esc(p.page)}" target="_blank" rel="noopener">Source</a>` : ''}`
    o.append(cap)
  }
  const go = (d) => { i = (i + d + list.length) % list.length; show() }
  const key = (ev) => {
    if (!o.isConnected) { document.removeEventListener('keydown', key, true); return }
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close() } else if (ev.key === 'ArrowRight') { ev.preventDefault(); ev.stopPropagation(); go(1) } else if (ev.key === 'ArrowLeft') { ev.preventDefault(); ev.stopPropagation(); go(-1) }
  }
  document.addEventListener('keydown', key, true)
  let x0 = null
  o.addEventListener('pointerdown', (ev) => { if (!ev.target.closest('button, a')) x0 = ev.clientX })
  o.addEventListener('pointerup', (ev) => {
    if (x0 === null) return
    const dx = ev.clientX - x0
    x0 = null
    if (Math.abs(dx) > 40 && list.length > 1) go(dx < 0 ? 1 : -1)
  })
  show()
  o.focus({ preventScroll: true })
}

/** Add photos: Unsplash or Wikimedia search, a picture from the phone or this PC, a drop, a paste, a link. */
export function openAdd (inst, place) {
  const o = overlay(inst, 'n2-addph')
  const close = () => o.remove()
  o.append(headBar(`Add photos · ${place.name || 'this place'}`, close))
  const body = A.el('div', 'n2-over-body')
  o.append(body)

  // From the phone / this PC / a drop / a paste
  const drop = A.el('div', 'n2-drop', '<i class="fa-solid fa-images"></i><strong>Drop pictures here</strong><span>or paste one (Ctrl+V)</span>')
  const pick = A.button('n2-btn is-primary', '<i class="fa-solid fa-upload"></i><span>Choose a picture</span>', async () => {
    const path = await H.phone()?.pickImage?.({ title: 'Add a photo' })
    if (path) await addPhotos(inst, place, [{ src: path, source: 'upload' }])
  })
  drop.append(pick)
  // Several files at once, straight from this computer.
  const files = A.el('input')
  files.type = 'file'
  files.accept = 'image/*'
  files.multiple = true
  files.hidden = true
  files.addEventListener('change', async () => {
    const up = H.phone()?.uploadImageFile
    if (!up) return
    const paths = []
    for (const f of [...files.files].slice(0, 12)) { const p = await up.call(H.phone(), f); if (p) paths.push(p) }
    files.value = ''
    if (paths.length) await addPhotos(inst, place, paths.map(src => ({ src, source: 'upload' })))
  })
  drop.append(files)
  drop.append(A.button('n2-link', 'Several files from this computer', () => files.click()))
  H.phone()?.acceptImageDrops?.(drop, (path) => addPhotos(inst, place, [{ src: path, source: 'upload' }]), { hint: 'Add to this place' })
  body.append(drop)

  // A picture link
  const link = A.el('form', 'n2-linkrow', '<input type="url" placeholder="Paste a picture link (https://…)" aria-label="Picture link"><button type="submit" class="n2-btn">Add</button>')
  link.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const v = link.querySelector('input').value.trim()
    if (!/^https?:\/\/\S+$/i.test(v)) { A.toast(inst, 'That isn\'t a picture link'); return }
    await addPhotos(inst, place, [{ src: v, source: 'link' }])
    link.querySelector('input').value = ''
  })
  body.append(link)

  // Search
  body.append(A.el('div', 'n2-section', 'Search for photos'))
  const form = A.el('form', 'n2-searchrow', `<input type="search" value="${esc(place.name && !isUnnamed(place) ? `${place.name}` : 'Las Vegas street at night')}" aria-label="Search for photos"><button type="submit" class="n2-icon" title="Search"><i class="fa-solid fa-magnifying-glass"></i></button>`)
  const seg = A.el('div', 'n2-seg')
  let source = 'unsplash'
  const segBtn = (id, label) => A.button(`n2-seg-btn${source === id ? ' is-on' : ''}`, `<span>${label}</span>`, () => { source = id; [...seg.children].forEach(b => b.classList.toggle('is-on', b.dataset.id === id)); run() })
  for (const [id, label] of [['unsplash', 'Unsplash'], ['commons', 'Wikimedia']]) { const b = segBtn(id, label); b.dataset.id = id; seg.append(b) }
  body.append(form)
  body.append(seg)
  const status = A.el('div', 'n2-ph-status')
  const results = A.el('div', 'n2-pick-grid')
  const foot = A.el('div', 'n2-pick-foot')
  const addBtn = A.button('n2-btn is-primary', '<i class="fa-solid fa-plus"></i><span>Add</span>', async () => {
    const chosen = [...picked.values()]
    if (!chosen.length) return
    addBtn.disabled = true
    await addPhotos(inst, place, chosen)
    picked.clear()
    addBtn.disabled = false
    paint()
  })
  foot.append(addBtn)
  body.append(status)
  body.append(results)
  o.append(foot)
  const picked = new Map()
  let shown = []
  const paint = () => {
    results.innerHTML = ''
    for (const p of shown) {
      const t = A.button(`n2-pick${picked.has(p.id) ? ' is-on' : ''}`, `${tileImg(p)}<span class="n2-pick-check"><i class="fa-solid fa-check"></i></span>`, () => {
        if (picked.has(p.id)) picked.delete(p.id); else picked.set(p.id, p)
        paint()
      }, p.credit || 'Photo')
      t.querySelector('img').addEventListener('error', () => t.remove())
      results.append(t)
    }
    foot.hidden = !picked.size
    addBtn.querySelector('span').textContent = picked.size === 1 ? 'Add 1 photo' : `Add ${picked.size} photos`
  }
  let seq = 0
  const run = async () => {
    const q = form.querySelector('input').value.trim()
    if (!q) return
    const mine = ++seq
    status.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Searching…'
    shown = []
    paint()
    let r
    try { r = source === 'unsplash' ? await unsplash(q) : await commonsFree(q) } catch (err) { r = { list: [], reason: err?.message ?? 'failed' } }
    if (mine !== seq) return
    shown = r.list
    status.textContent = r.list.length ? (source === 'unsplash' ? 'Photos from Unsplash. Tap to pick, then Add.' : 'Photos from Wikimedia Commons. Tap to pick, then Add.')
      : r.reason === 'no-helper' ? 'Unsplash search runs through Scene Scout\'s helper on the Storyteller\'s PC, and it isn\'t running here. Try Wikimedia, or start Scene Scout\'s helper.'
        : r.reason === 'no-unsplash-key' ? 'Scene Scout has no Unsplash key yet. Try Wikimedia.'
          : r.reason === 'limited' ? 'Unsplash says that\'s enough searches for this hour. Try Wikimedia.'
            : 'Nothing found. Try other words.'
    paint()
  }
  form.addEventListener('submit', (ev) => { ev.preventDefault(); run() })
  // Unsplash only works where Scene Scout's helper runs; elsewhere start on Wikimedia.
  findHelper().then(base => {
    if (!base) { source = 'commons'; [...seg.children].forEach(b => b.classList.toggle('is-on', b.dataset.id === 'commons')) }
    run()
  })
  paint()
}
