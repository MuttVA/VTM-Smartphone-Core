/**
 * Maps 1.0.0, "Nocturne Maps": the screen that works like the big real-world maps app.
 *
 * - A floating search bar (real places and addresses from OpenStreetMap, plus the table's own
 *   pins), category chips under it, and a bottom sheet for whatever is selected.
 * - Every character has a live dot. Your own is the blue "you are here" dot; everyone else is their
 *   portrait. You can drag your own; the GM can drag anyone's.
 * - Directions with Car, Bus, Walk and Celerity tabs, real street routes, turn-by-turn steps, and
 *   Start, which moves the traveller there.
 * - Bottom tabs: Explore, People, Saved (the table's pins), Contribute (add a place, draw).
 *
 * map.js owns the stores, pins and the Leaflet map; it hands this file a small host object `H`.
 */

import { searchPlaces, reverseGeocode, chipPlaces, placeTags, nearestBusStop, route } from './geo.js'
import { CHIPS, hoursText, websiteOf, phoneOf, byDistance, dedupePlaces } from './place-rules.js'
import {
  MODES, MODE_ORDER, BUS, haversine, busPlan, celerityPlan, formatDuration, formatDistance,
  stepRows, celerityDots, isNight, pointAlong
} from './travel-rules.js'

const PHONE_ID = 'vtm-chronicle-phone'
const CHIP_COLORS = {
  restaurants: '#f2711c', coffee: '#a0522d', bars: '#9334e6', casinos: '#d93025', hotels: '#e8478b',
  gas: '#1a73e8', groceries: '#188038', pharmacies: '#d93025', hospitals: '#d93025', bus: '#1a73e8',
  parking: '#1a73e8', atms: '#188038', police: '#5f6368', churches: '#5f6368'
}
const RECENT_MAX = 8

let H = null

/** map.js calls this once with its helpers. */
export function setHost (host) { H = host }

const esc = s => H.esc(s)
const el = (tag, cls = '', html = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html) e.innerHTML = html
  return e
}
const btn = (cls, html, onClick, title = '') => {
  const b = el('button', cls, html)
  b.type = 'button'
  if (title) b.title = title
  if (onClick) b.addEventListener('click', (e) => { e.stopPropagation(); onClick(e) })
  return b
}

// ------------------------------------------------------------------ setup

export function initUI (instance) {
  const root = instance.contentEl
  instance.ui = {
    placeGroup: L.layerGroup().addTo(instance.map),
    chipGroup: L.layerGroup().addTo(instance.map),
    routeGroup: L.layerGroup().addTo(instance.map),
    peopleMarkers: new Map(),
    sheet: null,
    place: null,
    chip: null,
    dir: null,
    tab: 'explore',
    pick: null,
    searchToken: 0
  }
  buildChips(instance)
  wireSearch(instance)
  wireNav(instance)
  wireFabs(instance)
  wireLayers(instance)
  root.querySelector('.nm-sheet-close')?.addEventListener('click', () => closeSheet(instance))
  root.querySelector('.nm-grabber')?.addEventListener('click', () => root.querySelector('.nm-sheet')?.classList.toggle('is-tall'))
  root.querySelector('[data-action="pick-cancel"]')?.addEventListener('click', () => cancelPick(instance))
  instance.map.on('contextmenu', (e) => { if (!instance.drawMode) dropPin(instance, e.latlng) })
  syncAvatar(instance)
  syncLookTiles(instance)
}

// ------------------------------------------------------------------ people

function phone () { return H.phone() }

function everyoneSeen () {
  try { return game.settings.get(H.MODULE_ID, 'everyoneSeen') !== false } catch { return true }
}

function characterOf (user) { return user?.character ?? null }

function portraitOf (user) {
  const actor = characterOf(user)
  return (actor && (phone()?.portraitOf?.(actor) || actor.img)) || ''
}

function nameOf (user) { return characterOf(user)?.name ?? user?.name ?? 'Someone' }

/** Everyone this viewer sees on the map right now. */
export function peopleList () {
  const p = phone()
  if (!p?.getLocation) return []
  const viewerGM = !!game.user.isGM
  const all = everyoneSeen()
  const out = []
  for (const user of game.users) {
    if (user.isGM) continue
    const mine = user.id === game.user.id
    const offGrid = !!p.isOffGrid?.(user)
    const sharing = !!p.isSharingLocation?.(user)
    if (!mine && offGrid && !viewerGM) continue
    if (!mine && !viewerGM && !all && !sharing) continue
    const loc = p.getLocation(user)
    if (!loc) continue
    out.push({
      userId: user.id,
      name: nameOf(user),
      img: portraitOf(user),
      mine,
      sharing,
      offGrid,
      ...loc
    })
  }
  return H.withSOS(out)
}

function myLocation () {
  if (game.user.isGM) return null
  const loc = phone()?.getLocation?.(game.user)
  return loc ? { lat: loc.lat, lng: loc.lng, label: loc.label || 'Your location', userId: game.user.id } : null
}

function canMove (userId) {
  return game.user.isGM || userId === game.user.id
}

function personIcon (person) {
  const face = person.img ? `<img src="${esc(person.img)}" alt="">` : `<span>${esc((person.name || '?').charAt(0).toUpperCase())}</span>`
  if (person.mine && !person.sos) {
    return L.divIcon({
      className: 'nm-me-marker',
      html: '<span class="nm-me-halo"></span><span class="nm-me-dot"></span>',
      iconSize: [22, 22],
      iconAnchor: [11, 11]
    })
  }
  return L.divIcon({
    className: `nm-person${person.sos ? ' is-sos' : ''}${person.offGrid ? ' is-off' : ''}`,
    html: `${person.sos ? '<span class="nm-sos-ring"></span>' : ''}<div class="nm-person-face">${face}</div><div class="nm-person-name">${person.sos ? 'SOS · ' : ''}${esc(person.name)}</div>`,
    iconSize: [36, 46],
    iconAnchor: [18, 40]
  })
}

/** Redraws the people layer, moving existing dots smoothly instead of rebuilding them. */
export function refreshPeople (instance) {
  if (!instance.ui) return
  const markers = instance.ui.peopleMarkers
  const show = instance.filters.people !== false
  const people = show ? fanOut(peopleList()) : []
  const seen = new Set()
  for (const person of people) {
    seen.add(person.userId)
    const sig = `${person.name}|${person.img}|${person.mine}|${!!person.sos}|${!!person.offGrid}`
    let marker = markers.get(person.userId)
    if (marker && marker._nmSig !== sig) {
      instance.peopleGroup.removeLayer(marker)
      markers.delete(person.userId)
      marker = null
    }
    if (!marker) {
      marker = L.marker([person.lat, person.lng], {
        icon: personIcon(person),
        draggable: canMove(person.userId),
        zIndexOffset: person.sos ? 2000 : person.mine ? 1200 : 1000,
        autoPan: true
      })
      marker._nmSig = sig
      marker._nmUser = person.userId
      marker.on('click', () => showPerson(instance, marker._nmUser))
      marker.on('dragstart', () => { marker._nmDragging = true })
      marker.on('dragend', async () => {
        marker._nmDragging = false
        const ll = marker.getLatLng()
        await setLocationFor(marker._nmUser, ll.lat, ll.lng, '', { via: 'moved' })
      })
      marker.addTo(instance.peopleGroup)
      markers.set(person.userId, marker)
    } else if (!marker._nmDragging && !marker._nmAnimating) {
      const cur = marker.getLatLng()
      if (Math.abs(cur.lat - person.lat) > 1e-7 || Math.abs(cur.lng - person.lng) > 1e-7) slideMarker(marker, [cur.lat, cur.lng], [person.lat, person.lng])
    }
    marker._nmPerson = person
  }
  for (const [userId, marker] of [...markers]) {
    if (seen.has(userId)) continue
    instance.peopleGroup.removeLayer(marker)
    markers.delete(userId)
  }
  syncAvatar(instance)
  if (instance.ui.sheet === 'people') renderPeopleTab(instance)
  if (instance.ui.sheet === 'person' && instance.ui.personId) renderPersonSheet(instance, instance.ui.personId)
}

/** People at the same spot (a whole coterie at Elysium) fan out a little so every face shows. */
function fanOut (people) {
  const at = new Map()
  return people.map(p => {
    const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`
    const n = at.get(key) ?? 0
    at.set(key, n + 1)
    if (!n) return p
    const angle = n * 2.4
    const r = 0.00016 * Math.sqrt(n)
    return { ...p, lat: p.lat + Math.sin(angle) * r, lng: p.lng + Math.cos(angle) * r * 1.25 }
  })
}

function reducedMotion () {
  return document.body.classList.contains('vtmc-reduce-motion') || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
}

/** Someone else moved: their dot glides there instead of jumping. */
function slideMarker (marker, from, to, ms = 1100) {
  if (reducedMotion()) return marker.setLatLng(to)
  const start = performance.now()
  marker._nmAnimating = true
  const step = (now) => {
    const t = Math.min(1, (now - start) / ms)
    const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
    marker.setLatLng([from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e])
    if (t < 1) requestAnimationFrame(step)
    else marker._nmAnimating = false
  }
  requestAnimationFrame(step)
}

/** Sets where a character is. A player can move only themselves; the GM anyone. */
export async function setLocationFor (userId, lat, lng, label = '', extra = {}) {
  const user = game.users.get(userId)
  if (!user || !canMove(userId)) return false
  let name = String(label || '').trim()
  if (!name) {
    const place = await Promise.race([reverseGeocode(lat, lng), new Promise(resolve => setTimeout(() => resolve(null), 3500))])
    name = place ? (place.address && place.name !== place.address ? `${place.name}` : place.name) : ''
    if (name === 'Dropped pin') name = place?.address ?? ''
  }
  const data = { lat, lng, label: name.slice(0, 80), at: Date.now(), ...extra }
  await user.setFlag(PHONE_ID, 'here', data)
  return true
}

function syncAvatar (instance) {
  const b = instance.contentEl.querySelector('.nm-avatar')
  if (!b) return
  if (game.user.isGM) {
    b.innerHTML = '<i class="fa-solid fa-mask"></i>'
    b.title = 'Storyteller'
    return
  }
  const img = portraitOf(game.user)
  b.innerHTML = img ? `<img src="${esc(img)}" alt="">` : `<span>${esc(nameOf(game.user).charAt(0).toUpperCase())}</span>`
  b.title = nameOf(game.user)
}

// ------------------------------------------------------------------ sheet

function sheetEl (instance) { return instance.contentEl.querySelector('.nm-sheet') }

function openSheet (instance, kind, content, { tall = false } = {}) {
  const sheet = sheetEl(instance)
  if (!sheet) return
  const body = sheet.querySelector('.nm-sheet-body')
  body.replaceChildren(content)
  body.scrollTop = 0
  sheet.classList.remove('hidden')
  sheet.classList.toggle('is-tall', tall)
  sheet.dataset.kind = kind
  instance.ui.sheet = kind
  instance.screenEl.classList.add('has-sheet')
  setNavActive(instance, ['people', 'saved', 'contribute'].includes(kind) ? kind : 'explore')
}

export function closeSheet (instance, { keepPlace = false } = {}) {
  const sheet = sheetEl(instance)
  sheet?.classList.add('hidden')
  instance.ui.sheet = null
  instance.ui.personId = null
  instance.screenEl.classList.remove('has-sheet')
  if (!keepPlace) {
    if (instance.ui.place?.source === 'osm' || instance.ui.place?.source === 'drop') clearSearchText(instance)
    instance.ui.placeGroup.clearLayers()
    instance.ui.place = null
    instance.ui.pinId = null
  }
  if (!instance.ui.dir) setNavActive(instance, 'explore')
}

function sheetHead (title, sub, { icon = null, img = null } = {}) {
  const head = el('div', 'nm-head')
  const pic = img ? `<div class="nm-head-pic"><img src="${esc(img)}" alt=""></div>` : icon ? `<div class="nm-head-icon"><i class="${esc(icon)}"></i></div>` : ''
  head.innerHTML = `${pic}<div class="nm-head-text"><h3></h3><div class="nm-head-sub"></div></div>`
  head.querySelector('h3').textContent = title
  head.querySelector('.nm-head-sub').textContent = sub
  return head
}

function actionBtn (icon, label, onClick, { primary = false, cls = '' } = {}) {
  return btn(`nm-act${primary ? ' is-primary' : ''} ${cls}`.trim(), `<i class="${icon}"></i><span>${esc(label)}</span>`, onClick)
}

function infoRow (icon, text, { href = null, cls = '' } = {}) {
  const row = el('div', `nm-row ${cls}`.trim())
  row.innerHTML = `<i class="${icon}"></i>`
  if (href) {
    const a = el('a')
    a.href = href
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    a.textContent = text
    row.append(a)
  } else {
    const s = el('span')
    s.textContent = text
    row.append(s)
  }
  return row
}

/** What to call a place in a label: its name, or for a dropped pin the street address alone. */
function placeLabel (place) {
  if (place.name !== 'Dropped pin') return place.name
  return String(place.address || '').split(',')[0].trim() || 'Dropped pin'
}

function distanceFromOrigin (pt) {
  const me = myLocation()
  return me ? formatDistance(haversine(me, pt)) : ''
}

// ------------------------------------------------------------------ places

function redPin (place) {
  return L.marker([place.lat, place.lng], {
    icon: L.divIcon({
      className: 'nm-drop',
      html: `<div class="nm-drop-pin"><i class="${esc(place.icon || 'fa-solid fa-circle')}"></i></div>`,
      iconSize: [28, 34],
      iconAnchor: [14, 32]
    }),
    zIndexOffset: 1500
  })
}

/** Selects a real place (or a dropped pin): red marker, fly there, bottom sheet. */
export function showPlace (instance, place, { fly = true } = {}) {
  instance.ui.place = place
  instance.ui.pinId = null
  instance.ui.placeGroup.clearLayers()
  redPin(place).addTo(instance.ui.placeGroup)
  if (fly) instance.map.setView([place.lat, place.lng], Math.max(instance.map.getZoom(), 16), { animate: !reducedMotion() })
  renderPlaceSheet(instance, place)
  if (place.osm && !place.tagsLoaded) {
    placeTags(place.osm).then(tags => {
      place.tags = { ...(place.tags ?? {}), ...tags }
      place.tagsLoaded = true
      if (instance.ui.place === place && instance.ui.sheet === 'place') renderPlaceSheet(instance, place)
    })
  }
}

function renderPlaceSheet (instance, place) {
  const wrap = el('div', 'nm-place')
  const dist = distanceFromOrigin(place)
  const sub = [place.category, dist].filter(Boolean).join(' · ')
  wrap.append(sheetHead(place.name, sub || place.address || ''))

  const actions = el('div', 'nm-actions')
  const dirBtn = actionBtn('fa-solid fa-diamond-turn-right', 'Directions', () => openDirections(instance, { to: endpointFromPlace(place) }), { primary: true })
  actions.append(dirBtn)
  if (!game.user.isGM && characterOf(game.user)) {
    actions.append(actionBtn('fa-solid fa-street-view', "I'm here", async () => {
      await setLocationFor(game.user.id, place.lat, place.lng, placeLabel(place), { via: 'here' })
      toast(instance, `You're at ${placeLabel(place)}`)
    }))
  }
  actions.append(actionBtn('fa-regular fa-bookmark', 'Save', () => H.openEditForNew(instance, {
    type: 'marker', lat: place.lat, lng: place.lng
  }, { label: place.name === 'Dropped pin' ? (place.address || '') : place.name, address: place.address || '' })))
  wrap.append(actions)
  driveTimeOnButton(instance, dirBtn, place)

  if (game.user.isGM) wrap.append(moveHereRow(instance, place))

  const rows = el('div', 'nm-rows')
  const tags = place.tags ?? {}
  if (place.address) rows.append(infoRow('fa-solid fa-location-dot', place.address))
  const hours = hoursText(tags.opening_hours)
  if (hours) rows.append(infoRow('fa-regular fa-clock', hours))
  const tel = phoneOf(tags)
  if (tel) rows.append(infoRow('fa-solid fa-phone', tel))
  const web = websiteOf(tags)
  if (web) rows.append(infoRow('fa-solid fa-globe', web.host, { href: web.url }))
  if (tags.cuisine && !String(place.category).includes('·')) rows.append(infoRow('fa-solid fa-utensils', String(tags.cuisine).replace(/_/g, ' ').replace(/;/g, ', ')))
  if (tags.operator && tags.operator !== place.name) rows.append(infoRow('fa-solid fa-building', tags.operator))
  if (place.osm && !place.tagsLoaded) rows.append(infoRow('fa-solid fa-circle-notch fa-spin', 'Loading details…', { cls: 'is-dim' }))
  rows.append(infoRow('fa-solid fa-crosshairs', `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`, { cls: 'is-dim' }))
  wrap.append(rows)
  openSheet(instance, 'place', wrap)
}

/** GM: a row of faces under a place; tap one to put that character there, or Everyone. */
function moveHereRow (instance, place) {
  const row = el('div', 'nm-move')
  row.append(el('span', 'nm-move-label', 'Move here'))
  const label = placeLabel(place)
  const players = game.users.filter(u => !u.isGM && characterOf(u))
  for (const user of players) {
    const img = portraitOf(user)
    row.append(btn('nm-move-face', img ? `<img src="${esc(img)}" alt="">` : `<span>${esc(nameOf(user).charAt(0))}</span>`, async () => {
      await setLocationFor(user.id, place.lat, place.lng, label, { via: 'gm' })
      toast(instance, `${nameOf(user)} is now at ${label || 'the pin'}`)
    }, `Move ${nameOf(user)} here`))
  }
  if (players.length > 1) {
    row.append(btn('nm-move-all', '<i class="fa-solid fa-people-group"></i> Everyone', async () => {
      for (const user of players) await setLocationFor(user.id, place.lat, place.lng, label, { via: 'gm' })
      toast(instance, `Everyone is now at ${label || 'the pin'}`)
    }, 'Move every character here'))
  }
  return row
}

/** Puts the drive time on the Directions button, like the real app ("7 min"). */
function driveTimeOnButton (instance, button, pt) {
  const from = defaultOrigin(instance)
  if (!from || haversine(from, pt) < 30) return
  route(from, pt, 'car').then(r => {
    if (!button.isConnected || !r) return
    button.querySelector('span').textContent = formatDuration(r.duration)
    button.querySelector('i').className = 'fa-solid fa-car'
    button.title = 'Directions'
  })
}

/** A tap on an empty spot (or a right-click): a dropped pin with the address looked up. */
export async function dropPin (instance, latlng) {
  const place = { id: `drop-${Date.now()}`, name: 'Dropped pin', lat: latlng.lat, lng: latlng.lng, category: 'Looking up the address…', icon: 'fa-solid fa-circle', address: '', tags: {}, osm: null, source: 'drop', tagsLoaded: true }
  showPlace(instance, place, { fly: false })
  const found = await reverseGeocode(latlng.lat, latlng.lng)
  if (instance.ui.place !== place) return
  place.category = found ? (found.name !== 'Dropped pin' && found.category !== 'Address' ? found.name : 'Dropped pin') : 'Dropped pin'
  place.address = found?.address || (found && found.name !== 'Dropped pin' ? found.name : '')
  if (found?.category === 'Address') place.address = [found.name, found.address].filter(Boolean).join(', ')
  if (instance.ui.sheet === 'place') renderPlaceSheet(instance, place)
}

/** map.js: a plain click on the map with nothing being drawn. */
export function onMapClick (instance, latlng) {
  if (instance.ui.pick) return finishPick(instance, latlng)
  if (instance.ui.dir) return
  if (instance.ui.sheet || instance.ui.chip) {
    closeSheet(instance)
    return
  }
  dropPin(instance, latlng)
}

// ------------------------------------------------------------------ table pins

/** A pin, route or area from the table's own stores, in the sheet. */
export function showItem (instance, item, { fly = false } = {}) {
  const pt = itemPoint(item)
  instance.ui.placeGroup.clearLayers()
  instance.ui.place = null
  instance.ui.pinId = item.id
  if (fly && pt) instance.map.setView([pt.lat, pt.lng], Math.max(instance.map.getZoom(), 16), { animate: !reducedMotion() })
  const wrap = el('div', 'nm-place is-pin')
  const kindLabel = H.itemLabel(item)
  const dist = pt ? distanceFromOrigin(pt) : ''
  wrap.append(sheetHead(item.label || kindLabel, [kindLabel, dist].filter(Boolean).join(' · '), { icon: H.itemIcon(item) }))
  if (pt) {
    const actions = el('div', 'nm-actions')
    const dirBtn = actionBtn('fa-solid fa-diamond-turn-right', 'Directions', () => openDirections(instance, { to: { lat: pt.lat, lng: pt.lng, label: item.label || kindLabel, pinId: item.id } }), { primary: true })
    actions.append(dirBtn)
    if (!game.user.isGM && characterOf(game.user)) {
      actions.append(actionBtn('fa-solid fa-street-view', "I'm here", async () => {
        await setLocationFor(game.user.id, pt.lat, pt.lng, item.label, { via: 'here' })
        toast(instance, `You're at ${item.label}`)
      }))
    }
    wrap.append(actions)
    driveTimeOnButton(instance, dirBtn, pt)
    if (game.user.isGM && item.type === 'marker') wrap.append(moveHereRow(instance, { ...pt, name: item.label, address: item.address ?? '' }))
  }
  if (item.address) {
    const rows = el('div', 'nm-rows')
    rows.append(infoRow('fa-solid fa-location-dot', item.address))
    wrap.append(rows)
  }
  const card = H.buildPinCard(instance, item)
  card.classList.add('nm-pin-card')
  wrap.append(card)
  openSheet(instance, 'pin', wrap)
}

function itemPoint (item) {
  if (item.type === 'marker' && Number.isFinite(item.lat)) return { lat: item.lat, lng: item.lng }
  const pts = item.points ?? []
  if (!pts.length) return null
  if (item.type === 'polygon') {
    const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length
    const lng = pts.reduce((s, p) => s + p.lng, 0) / pts.length
    return { lat, lng }
  }
  return pts.at(-1)
}

/** Pins changed: keep an open pin sheet current, or close it if the pin went away. */
export function onItemsChanged (instance) {
  if (instance.ui?.sheet === 'pin' && instance.ui.pinId) {
    const item = instance.allItems.get(instance.ui.pinId)
    if (!item || !H.canSee(item, instance.viewer)) closeSheet(instance)
    else showItem(instance, item)
  }
  if (instance.ui?.sheet === 'saved') renderSavedTab(instance)
}

// ------------------------------------------------------------------ people sheets

function showPerson (instance, userId) {
  instance.ui.personId = userId
  renderPersonSheet(instance, userId)
}

function renderPersonSheet (instance, userId) {
  const person = peopleList().find(p => p.userId === userId)
  const user = game.users.get(userId)
  if (!person || !user) { closeSheet(instance); return }
  const wrap = el('div', 'nm-place is-person')
  const when = H.timeAgo(person.at)
  const where = person.label || 'Somewhere in the city'
  const status = person.sos ? 'Sent an SOS' : person.offGrid ? 'Phone off · last known place' : person.mine ? 'You' : `Updated ${when || 'a while ago'}`
  wrap.append(sheetHead(person.name, `${where}`, { img: person.img || null, icon: person.img ? null : 'fa-solid fa-user' }))
  const meta = el('div', 'nm-person-meta')
  meta.textContent = [status, person.mine ? '' : distanceFromOrigin(person)].filter(Boolean).join(' · ')
  wrap.append(meta)
  const actions = el('div', 'nm-actions')
  if (!person.mine) actions.append(actionBtn('fa-solid fa-diamond-turn-right', 'Directions', () => openDirections(instance, { to: endpointFromPerson(person) }), { primary: true }))
  if (person.mine || game.user.isGM) {
    actions.append(actionBtn('fa-solid fa-route', person.mine ? 'Go somewhere' : 'Directions from', () => openDirections(instance, { from: endpointFromPerson(person) }), { primary: person.mine }))
    actions.append(actionBtn('fa-solid fa-arrows-up-down-left-right', 'Move', () => startPick(instance, `Tap where ${person.mine ? 'you are' : person.name + ' is'}`, (ll) => setLocationFor(userId, ll.lat, ll.lng, '', { via: game.user.isGM && !person.mine ? 'gm' : 'here' }))))
  }
  if (person.mine && !everyoneSeen()) {
    const sharing = !!phone()?.isSharingLocation?.(game.user)
    actions.append(actionBtn(sharing ? 'fa-solid fa-location-arrow' : 'fa-regular fa-eye-slash', sharing ? 'Sharing' : 'Share', async () => {
      await phone()?.setSharingLocation?.(!sharing)
      renderPersonSheet(instance, userId)
    }))
  }
  wrap.append(actions)
  openSheet(instance, 'person', wrap)
}

function renderPeopleTab (instance) {
  const wrap = el('div', 'nm-list')
  wrap.append(sheetHead('People', everyoneSeen() ? 'Where everyone is right now' : 'Everyone sharing their location'))
  const people = peopleList()
  const me = myLocation()
  if (!game.user.isGM && characterOf(game.user) && !me) {
    const card = el('div', 'nm-callout')
    card.innerHTML = '<i class="fa-solid fa-street-view"></i><span>Your map doesn\'t know where you are yet.</span>'
    card.append(btn('nm-pill', 'Set my location', () => startPick(instance, 'Tap where you are', (ll) => setLocationFor(game.user.id, ll.lat, ll.lng, '', { via: 'here' }))))
    wrap.append(card)
  }
  if (!people.length) wrap.append(el('p', 'nm-empty', game.user.isGM ? 'No character has a place yet. Drop a pin and use Move here, or pin the scene.' : 'Nobody is on the map yet.'))
  for (const person of people.sort((a, b) => (b.mine - a.mine) || a.name.localeCompare(b.name))) {
    const row = btn('nm-list-row', '', () => {
      instance.map.setView([person.lat, person.lng], Math.max(instance.map.getZoom(), 16), { animate: !reducedMotion() })
      showPerson(instance, person.userId)
    })
    const face = person.img ? `<img src="${esc(person.img)}" alt="">` : `<span>${esc(person.name.charAt(0))}</span>`
    const sub = [person.label || 'Somewhere in the city', person.mine ? 'You' : H.timeAgo(person.at), !person.mine && me ? formatDistance(haversine(me, person)) : ''].filter(Boolean).join(' · ')
    row.innerHTML = `<div class="nm-list-face${person.sos ? ' is-sos' : ''}${person.offGrid ? ' is-off' : ''}">${face}</div><div class="nm-list-text"><strong></strong><small></small></div>`
    row.querySelector('strong').textContent = person.name + (person.sos ? ' · SOS' : '')
    row.querySelector('small').textContent = sub
    wrap.append(row)
  }
  openSheet(instance, 'people', wrap)
}

function renderSavedTab (instance) {
  const wrap = el('div', 'nm-list')
  wrap.append(sheetHead('Saved', 'Places the table has pinned'))
  const items = [...instance.allItems.values()].filter(i => H.canSee(i, instance.viewer))
  const me = myLocation()
  const mine = i => i.creatorUserId === game.user.id
  items.sort((a, b) => (mine(b) - mine(a)) || String(a.label).localeCompare(String(b.label)))
  if (!items.length) wrap.append(el('p', 'nm-empty', 'Nothing saved yet. Find a place and tap Save, or use Contribute.'))
  for (const item of items) {
    const pt = itemPoint(item)
    const row = btn('nm-list-row', '', () => showItem(instance, item, { fly: true }))
    const sub = [H.itemLabel(item), mine(item) ? 'Yours' : '', me && pt ? formatDistance(haversine(me, pt)) : ''].filter(Boolean).join(' · ')
    row.innerHTML = `<div class="nm-list-icon" style="--c:${esc(H.itemColor(item))}"><i class="${esc(H.itemIcon(item))}"></i></div><div class="nm-list-text"><strong></strong><small></small></div>`
    row.querySelector('strong').textContent = item.label || H.itemLabel(item)
    row.querySelector('small').textContent = sub
    wrap.append(row)
  }
  openSheet(instance, 'saved', wrap)
}

function renderContributeTab (instance) {
  const wrap = el('div', 'nm-list')
  wrap.append(sheetHead('Contribute', 'Add to the map everyone shares'))
  const add = (icon, title, sub, fn) => {
    const row = btn('nm-list-row', '', fn)
    row.innerHTML = `<div class="nm-list-icon"><i class="${icon}"></i></div><div class="nm-list-text"><strong></strong><small></small></div>`
    row.querySelector('strong').textContent = title
    row.querySelector('small').textContent = sub
    wrap.append(row)
  }
  add('fa-solid fa-location-dot', 'Add a place', 'Tap the map where it is', () => { closeSheet(instance); H.toggleDrawMode(instance, 'marker'); toast(instance, 'Tap the map where the place is') })
  add('fa-solid fa-route', 'Draw a route', 'Tap point by point, then Finish', () => { closeSheet(instance); H.toggleDrawMode(instance, 'line') })
  add('fa-solid fa-draw-polygon', 'Draw an area', 'A territory, a block, a hunting ground', () => { closeSheet(instance); H.toggleDrawMode(instance, 'polygon') })
  if (game.user.isGM) {
    add('fa-solid fa-thumbtack', 'Set the starting view', "Everyone's map opens here", () => H.saveDefaultView(instance))
    if (canvas?.scene) add('fa-solid fa-clapperboard', 'Pin this scene to a place', 'Everyone with a token in it shows there', () => { closeSheet(instance); H.startPlaceMode(instance, 'scene') })
  }
  openSheet(instance, 'contribute', wrap)
}

// ------------------------------------------------------------------ picking a spot

function startPick (instance, hint, onPick) {
  closeSheet(instance, { keepPlace: true })
  instance.ui.pick = onPick
  const bar = instance.contentEl.querySelector('.nm-pickbar')
  if (bar) {
    bar.querySelector('.nm-pickbar-text').textContent = hint
    bar.classList.remove('hidden')
  }
  instance.screenEl.classList.add('is-picking')
}

function cancelPick (instance) {
  instance.ui.pick = null
  instance.contentEl.querySelector('.nm-pickbar')?.classList.add('hidden')
  instance.screenEl.classList.remove('is-picking')
}

function finishPick (instance, latlng) {
  const fn = instance.ui.pick
  cancelPick(instance)
  fn?.(latlng)
}

// ------------------------------------------------------------------ search

function searchBox () {
  const box = H.cityBox() // left, top, right, bottom
  return [box[0], box[3], box[2], box[1]] // west, south, east, north
}

function recentList () {
  try { return (game.settings.get(H.MODULE_ID, 'recent')?.list ?? []).filter(p => Number.isFinite(p?.lat)) } catch { return [] }
}

function addRecent (place) {
  const keep = { id: place.id, name: place.name, lat: place.lat, lng: place.lng, category: place.category, icon: place.icon, address: place.address, osm: place.osm ?? null, source: place.source }
  const list = [keep, ...recentList().filter(p => p.id !== keep.id)].slice(0, RECENT_MAX)
  game.settings.set(H.MODULE_ID, 'recent', { list }).catch(() => {})
}

function wireSearch (instance) {
  const root = instance.contentEl
  const input = root.querySelector('.nm-search-input')
  const clear = root.querySelector('[data-action="search-clear"]')
  if (!input) return
  let timer = null
  const syncClear = () => clear?.classList.toggle('hidden', !input.value)
  input.addEventListener('focus', () => { if (!input.value.trim()) renderSuggest(instance, '', [], { idle: true }) })
  input.addEventListener('input', () => {
    syncClear()
    clearTimeout(timer)
    const q = input.value.trim()
    if (!q) return renderSuggest(instance, '', [], { idle: true })
    renderSuggest(instance, q, [], { pending: true })
    timer = setTimeout(() => runSearch(instance, q), 320)
  })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { hideSuggest(instance); input.blur() }
    if (e.key === 'Enter') {
      clearTimeout(timer)
      const first = root.querySelector('.nm-suggest .nm-suggest-row')
      if (first && !instance.ui.searchPending) first.click()
      else if (input.value.trim()) runSearch(instance, input.value.trim(), { pickFirst: true })
    }
  })
  clear?.addEventListener('click', () => {
    input.value = ''
    syncClear()
    hideSuggest(instance)
    clearChip(instance)
    closeSheet(instance)
  })
  // Clicking outside the list closes it.
  root.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.nm-suggest') && !e.target.closest('.nm-search')) hideSuggest(instance)
  })
}

function clearSearchText (instance) {
  const input = instance.contentEl.querySelector('.nm-search-input')
  if (input && document.activeElement !== input) input.value = ''
  instance.contentEl.querySelector('[data-action="search-clear"]')?.classList.toggle('hidden', !input?.value)
}

function hideSuggest (instance) {
  instance.contentEl.querySelector('.nm-suggest')?.classList.add('hidden')
}

async function runSearch (instance, q, { pickFirst = false } = {}) {
  const token = ++instance.ui.searchToken
  instance.ui.searchPending = true
  const visible = [...instance.allItems.values()].filter(i => H.canSee(i, instance.viewer))
  const pins = H.matchPins(visible, q)
  const near = myLocation() ?? (() => { const c = instance.map.getCenter(); return { lat: c.lat, lng: c.lng } })()
  const places = await searchPlaces(q, { box: searchBox(), near })
  if (token !== instance.ui.searchToken) return
  instance.ui.searchPending = false
  const sorted = dedupePlaces(places, haversine)
  renderSuggest(instance, q, sorted, { pins })
  if (pickFirst) instance.contentEl.querySelector('.nm-suggest .nm-suggest-row')?.click()
}

function suggestRow (icon, title, sub, onClick, { color = null, cls = '' } = {}) {
  const row = btn(`nm-suggest-row ${cls}`.trim(), '', onClick)
  row.innerHTML = `<div class="nm-suggest-icon"${color ? ` style="--c:${esc(color)}"` : ''}><i class="${esc(icon)}"></i></div><div class="nm-suggest-text"><strong></strong><small></small></div>`
  row.querySelector('strong').textContent = title
  row.querySelector('small').textContent = sub
  return row
}

function renderSuggest (instance, q, places, { pins = [], idle = false, pending = false } = {}) {
  const box = instance.contentEl.querySelector('.nm-suggest')
  if (!box) return
  box.replaceChildren()
  const me = myLocation()
  const input = instance.contentEl.querySelector('.nm-search-input')
  const pick = (place) => {
    hideSuggest(instance)
    if (input) input.value = place.name
    instance.contentEl.querySelector('[data-action="search-clear"]')?.classList.remove('hidden')
    addRecent(place)
    clearChip(instance)
    showPlace(instance, place)
  }
  if (idle) {
    const recent = recentList()
    const people = peopleList().filter(p => !p.mine)
    if (!recent.length && !people.length) { box.classList.add('hidden'); return }
    for (const p of people.slice(0, 4)) {
      box.append(suggestRow('fa-solid fa-user', p.name, p.label || 'On the map', () => {
        hideSuggest(instance)
        instance.map.setView([p.lat, p.lng], Math.max(instance.map.getZoom(), 16))
        showPerson(instance, p.userId)
      }, { cls: 'is-person' }))
    }
    for (const p of recent) {
      box.append(suggestRow('fa-solid fa-clock-rotate-left', p.name, p.address || p.category || '', () => pick({ ...p }), { cls: 'is-recent' }))
    }
    box.classList.remove('hidden')
    return
  }
  for (const item of pins) {
    const pt = itemPoint(item)
    box.append(suggestRow(H.itemIcon(item), item.label, [H.itemLabel(item) + ' · on your map', me && pt ? formatDistance(haversine(me, pt)) : ''].filter(Boolean).join(' · '), () => {
      hideSuggest(instance)
      clearChip(instance)
      showItem(instance, item, { fly: true })
    }, { color: H.itemColor(item), cls: 'is-pin' }))
  }
  for (const place of places) {
    const dist = me ? formatDistance(haversine(me, place)) : ''
    box.append(suggestRow(place.icon, place.name, [place.address || place.category, dist].filter(Boolean).join(' · '), () => pick(place)))
  }
  if (pending) box.append(el('div', 'nm-suggest-note', '<i class="fa-solid fa-circle-notch fa-spin"></i> Searching…'))
  else if (!pins.length && !places.length) box.append(el('div', 'nm-suggest-note', `No results for “${esc(q)}” in ${esc(H.cityName())}.`))
  box.classList.remove('hidden')
}

// ------------------------------------------------------------------ chips

function buildChips (instance) {
  const row = instance.contentEl.querySelector('.nm-chips')
  if (!row) return
  for (const chip of CHIPS) {
    const b = btn('nm-chip', `<i class="${chip.icon}"></i><span>${esc(chip.label)}</span>`, () => runChip(instance, chip))
    b.dataset.chip = chip.id
    b.style.setProperty('--c', CHIP_COLORS[chip.id] ?? '#1a73e8')
    row.append(b)
  }
  // A mouse wheel scrolls the chips sideways.
  row.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { row.scrollLeft += e.deltaY; e.preventDefault() }
  }, { passive: false })
}

function clearChip (instance) {
  instance.ui.chip = null
  instance.ui.chipGroup.clearLayers()
  instance.contentEl.querySelectorAll('.nm-chip.is-active').forEach(b => b.classList.remove('is-active'))
}

function chipBox (instance) {
  const b = instance.map.getBounds()
  let s = b.getSouth(); let w = b.getWest(); let n = b.getNorth(); let e = b.getEast()
  // Zoomed far out: look around the middle instead of the whole valley.
  const maxSpan = 0.06
  if (n - s > maxSpan || e - w > maxSpan) {
    const c = instance.map.getCenter()
    s = c.lat - maxSpan / 2; n = c.lat + maxSpan / 2; w = c.lng - maxSpan / 2; e = c.lng + maxSpan / 2
  }
  return [s, w, n, e]
}

async function runChip (instance, chip) {
  if (instance.ui.chip === chip.id) { clearChip(instance); closeSheet(instance); return }
  clearChip(instance)
  instance.ui.placeGroup.clearLayers()
  instance.ui.place = null
  clearSearchText(instance)
  instance.ui.chip = chip.id
  instance.contentEl.querySelector(`.nm-chip[data-chip="${chip.id}"]`)?.classList.add('is-active')
  const loading = el('div', 'nm-list')
  loading.append(sheetHead(chip.label, 'Looking nearby…'))
  loading.append(el('div', 'nm-suggest-note', '<i class="fa-solid fa-circle-notch fa-spin"></i> Asking OpenStreetMap…'))
  openSheet(instance, 'chip', loading)
  let places = []
  let failed = false
  try { places = await chipPlaces(chip, chipBox(instance)) } catch (err) { failed = true; console.warn(`${H.MODULE_ID} | chip search failed`, err) }
  if (instance.ui.chip !== chip.id) return
  const c = instance.map.getCenter()
  const origin = myLocation() ?? { lat: c.lat, lng: c.lng }
  places = byDistance(dedupePlaces(places, haversine), origin, haversine).slice(0, 60)
  // The table's own pins of a matching kind join the list.
  const color = CHIP_COLORS[chip.id] ?? '#1a73e8'
  for (const place of places) {
    L.marker([place.lat, place.lng], {
      icon: L.divIcon({ className: 'nm-poi', html: `<div class="nm-poi-dot" style="--c:${esc(color)}"><i class="${esc(place.icon)}"></i></div>`, iconSize: [22, 22], iconAnchor: [11, 11] }),
      zIndexOffset: 400,
      title: place.name
    }).on('click', () => showPlace(instance, place, { fly: false })).addTo(instance.ui.chipGroup)
  }
  const wrap = el('div', 'nm-list')
  wrap.append(sheetHead(chip.label, failed ? "Couldn't reach OpenStreetMap. Try again in a moment." : places.length ? `${places.length} nearby` : 'Nothing here. Move the map and try again.'))
  for (const place of places) {
    const row = btn('nm-list-row', '', () => showPlace(instance, place))
    row.innerHTML = `<div class="nm-list-icon" style="--c:${esc(color)}"><i class="${esc(place.icon)}"></i></div><div class="nm-list-text"><strong></strong><small></small></div><span class="nm-list-dist"></span>`
    row.querySelector('strong').textContent = place.name
    row.querySelector('small').textContent = [place.category, place.address].filter(Boolean).join(' · ')
    row.querySelector('.nm-list-dist').textContent = formatDistance(place.distance)
    wrap.append(row)
  }
  openSheet(instance, 'chip', wrap)
}

// ------------------------------------------------------------------ nav + fabs

function setNavActive (instance, tab) {
  instance.ui.tab = tab
  instance.contentEl.querySelectorAll('.nm-nav [data-tab]').forEach(b => b.classList.toggle('is-active', b.dataset.tab === tab))
}

function wireNav (instance) {
  instance.contentEl.querySelectorAll('.nm-nav [data-tab]').forEach(b => b.addEventListener('click', () => {
    const tab = b.dataset.tab
    if (instance.ui.dir) closeDirections(instance)
    if (tab === 'explore') { closeSheet(instance); clearChip(instance); return }
    if (instance.ui.sheet === tab) { closeSheet(instance); return }
    if (tab === 'people') renderPeopleTab(instance)
    if (tab === 'saved') renderSavedTab(instance)
    if (tab === 'contribute') renderContributeTab(instance)
  }))
}

function wireFabs (instance) {
  const root = instance.contentEl
  root.querySelector('[data-action="locate"]')?.addEventListener('click', () => {
    const me = myLocation()
    if (me) {
      instance.map.setView([me.lat, me.lng], Math.max(instance.map.getZoom(), 16), { animate: !reducedMotion() })
      showPerson(instance, game.user.id)
    } else if (!game.user.isGM && characterOf(game.user)) {
      startPick(instance, 'Tap where you are', (ll) => setLocationFor(game.user.id, ll.lat, ll.lng, '', { via: 'here' }))
    } else {
      const people = peopleList()
      if (people.length) instance.map.fitBounds(L.latLngBounds(people.map(p => [p.lat, p.lng])).pad(0.3), { maxZoom: 16 })
      else toast(instance, 'Nobody is on the map yet')
    }
  })
  root.querySelector('[data-action="go"]')?.addEventListener('click', () => openDirections(instance, {}))
  root.querySelector('[data-action="avatar"]')?.addEventListener('click', () => {
    if (instance.ui.dir) closeDirections(instance)
    renderPeopleTab(instance)
  })
}

function wireLayers (instance) {
  const root = instance.contentEl
  root.querySelectorAll('[data-look]').forEach(b => b.addEventListener('click', async () => {
    await game.settings.set(H.MODULE_ID, 'look', b.dataset.look)
    syncLookTiles(instance)
  }))
  root.querySelector('[data-action="layers-close"]')?.addEventListener('click', () => {
    root.querySelector('.vtm-map-filters-panel')?.classList.add('hidden')
    root.querySelector('[data-action="toggle-filters"]')?.classList.remove('is-active')
  })
}

export function syncLookTiles (instance) {
  const look = H.mapLook()
  instance.contentEl.querySelectorAll('[data-look]').forEach(b => b.classList.toggle('is-active', b.dataset.look === look))
}

let toastTimer = null
export function toast (instance, text) {
  const t = instance.contentEl.querySelector('.nm-toast')
  if (!t) return
  t.textContent = text
  t.classList.add('is-on')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => t.classList.remove('is-on'), 2600)
}

// ------------------------------------------------------------------ directions

function endpointFromPlace (place) {
  const label = placeLabel(place)
  return { lat: place.lat, lng: place.lng, label, placeId: place.id }
}

function endpointFromPerson (person) {
  return { lat: person.lat, lng: person.lng, label: person.mine ? 'Your location' : person.name, userId: person.userId }
}

function defaultOrigin (instance) {
  const me = myLocation()
  if (me) return { ...me, label: 'Your location' }
  if (game.user.isGM) {
    const first = peopleList()[0]
    if (first) return endpointFromPerson(first)
  }
  return null
}

function openDirections (instance, { from = null, to = null } = {}) {
  hideSuggest(instance)
  clearChip(instance)
  const origin = from ?? defaultOrigin(instance)
  instance.ui.dir = {
    from: origin,
    to,
    mode: instance.ui.lastMode ?? 'car',
    res: {},
    token: 0,
    fitted: false,
    stepsOpen: false
  }
  instance.screenEl.classList.add('is-directions')
  instance.ui.placeGroup.clearLayers()
  renderDirBox(instance)
  computeRoutes(instance)
}

export function closeDirections (instance) {
  instance.ui.dir = null
  instance.ui.routeGroup.clearLayers()
  instance.screenEl.classList.remove('is-directions')
  instance.contentEl.querySelector('.nm-dirbox')?.classList.add('hidden')
  closeSheet(instance)
}

/** The options for the From / To pickers: people, the selected place, pins, or a spot on the map. */
function endpointOptions (instance, current) {
  const opts = []
  const me = myLocation()
  if (me) opts.push({ key: 'me', label: 'Your location', ep: { ...me, label: 'Your location' } })
  for (const p of peopleList()) if (!p.mine) opts.push({ key: `u:${p.userId}`, label: p.name, ep: endpointFromPerson(p) })
  const pins = [...instance.allItems.values()].filter(i => i.type === 'marker' && H.canSee(i, instance.viewer)).sort((a, b) => String(a.label).localeCompare(String(b.label))).slice(0, 40)
  for (const i of pins) opts.push({ key: `pin:${i.id}`, label: `★ ${i.label}`, ep: { lat: i.lat, lng: i.lng, label: i.label, pinId: i.id } })
  for (const r of recentList().slice(0, 5)) opts.push({ key: `rec:${r.id}`, label: `↺ ${r.name}`, ep: endpointFromPlace(r) })
  if (current && (!current.userId && !current.pinId ? true : !opts.some(o => sameEp(o.ep, current)))) {
    // A searched place or a dropped pin reads as itself, not as a recent search.
    for (let i = opts.length - 1; i >= 0; i--) if (opts[i].key.startsWith('rec:') && sameEp(opts[i].ep, current)) opts.splice(i, 1)
    if (!opts.some(o => sameEp(o.ep, current))) opts.unshift({ key: 'cur', label: current.label, ep: current })
  }
  opts.push({ key: 'pick', label: 'Choose on map…', ep: null })
  return opts
}

function sameEp (a, b) {
  if (!a || !b) return false
  if (a.userId || b.userId) return a.userId === b.userId
  return Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6
}

function fillEndpointSelect (instance, select, current, which) {
  select.replaceChildren()
  const opts = endpointOptions(instance, current)
  if (!current) select.append(new Option(which === 'to' ? 'Choose destination' : 'Choose starting point', '', true, true))
  for (const o of opts) {
    const opt = new Option(o.label, o.key)
    if (current && o.ep && sameEp(o.ep, current)) opt.selected = true
    select.append(opt)
  }
  select.onchange = () => {
    const o = opts.find(x => x.key === select.value)
    if (!o) return
    if (o.key === 'pick') {
      startPick(instance, which === 'to' ? 'Tap your destination' : 'Tap where to start', async (ll) => {
        if (!instance.ui.dir) return
        const found = await Promise.race([reverseGeocode(ll.lat, ll.lng), new Promise(r => setTimeout(() => r(null), 2500))])
        const label = found ? (found.name !== 'Dropped pin' ? found.name : found.address || 'Dropped pin') : 'Dropped pin'
        instance.ui.dir[which] = { lat: ll.lat, lng: ll.lng, label }
        instance.ui.dir.fitted = false
        renderDirBox(instance)
        computeRoutes(instance)
      })
      fillEndpointSelect(instance, select, current, which)
      return
    }
    instance.ui.dir[which] = o.ep
    instance.ui.dir.fitted = false
    renderDirBox(instance)
    computeRoutes(instance)
  }
}

function travellerOf (dir) {
  const userId = dir?.from?.userId
  return userId ? game.users.get(userId) : null
}

function dotsFor (dir) {
  const actor = characterOf(travellerOf(dir))
  return actor ? celerityDots(actor) : 0
}

function renderDirBox (instance) {
  const box = instance.contentEl.querySelector('.nm-dirbox')
  const dir = instance.ui.dir
  if (!box || !dir) return
  box.classList.remove('hidden')
  fillEndpointSelect(instance, box.querySelector('.nm-dir-from'), dir.from, 'from')
  fillEndpointSelect(instance, box.querySelector('.nm-dir-to'), dir.to, 'to')
  box.querySelector('[data-action="dir-back"]').onclick = () => closeDirections(instance)
  box.querySelector('[data-action="dir-swap"]').onclick = () => {
    const { from, to } = dir
    dir.from = to
    dir.to = from
    dir.fitted = false
    renderDirBox(instance)
    computeRoutes(instance)
  }
  renderModes(instance)
}

function modeAvailable (dir, mode) {
  if (mode === 'celerity') return dotsFor(dir) > 0
  return true
}

function renderModes (instance) {
  const dir = instance.ui.dir
  const row = instance.contentEl.querySelector('.nm-modes')
  if (!row || !dir) return
  row.replaceChildren()
  if (!modeAvailable(dir, dir.mode)) dir.mode = 'car'
  for (const mode of MODE_ORDER) {
    if (!modeAvailable(dir, mode)) continue
    const r = dir.res[mode]
    const time = !dir.from || !dir.to ? '' : r === undefined ? '<i class="fa-solid fa-circle-notch fa-spin"></i>' : r === null ? '—' : esc(formatDuration(r.duration))
    const b = btn(`nm-mode${dir.mode === mode ? ' is-active' : ''} mode-${mode}`, `<i class="${MODES[mode].icon}"></i><span>${time}</span>`, () => {
      dir.mode = mode
      instance.ui.lastMode = mode
      renderModes(instance)
      drawRoute(instance)
      renderDirSheet(instance)
    }, MODES[mode].label)
    row.append(b)
  }
  row.querySelector('.nm-mode.is-active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
}

async function computeRoutes (instance) {
  const dir = instance.ui.dir
  if (!dir) return
  const token = ++dir.token
  dir.res = {}
  instance.ui.routeGroup.clearLayers()
  renderModes(instance)
  renderDirSheet(instance)
  if (!dir.from || !dir.to) return
  const { from, to } = dir
  const live = () => instance.ui.dir === dir && dir.token === token
  const update = () => { if (live()) { renderModes(instance); drawRoute(instance); renderDirSheet(instance) } }
  if (haversine(from, to) < 1100 && dir.mode === 'car' && !instance.ui.lastMode) dir.mode = 'walk'

  const carP = route(from, to, 'car').then(r => { if (live()) { dir.res.car = r; update() } return r })
  const walkP = route(from, to, 'walk').then(r => {
    if (live()) {
      dir.res.walk = r
      dir.res.celerity = celerityPlan(r, dotsFor(dir))
      update()
    }
    return r
  })
  const car = await carP
  await walkP
  if (!live()) return
  if (!car || car.distance < BUS.minTrip) {
    dir.res.bus = null
    update()
    return
  }
  const [a, b] = await Promise.all([nearestBusStop(from), nearestBusStop(to)])
  if (!live()) return
  dir.res.bus = busPlan(car, from, to, { stops: { from: a, to: b }, night: isNight(chronicleNow()) })
  update()
}

function chronicleNow () {
  try {
    const cal = game.modules.get('vtm-chronicle-phone-calendar')
    const d = cal?.active ? cal.api?.getCurrentDate?.() : null
    return d instanceof Date ? d : new Date()
  } catch { return new Date() }
}

function arriveText (seconds) {
  const cal = game.modules.get('vtm-chronicle-phone-calendar')
  const now = chronicleNow()
  const at = new Date(now.getTime() + seconds * 1000)
  try {
    if (cal?.active && cal.api?.formatTime) return cal.api.formatTime(at)
  } catch { /* fall through */ }
  return at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

const ROUTE_STYLE = {
  car: { color: '#1a73e8', weight: 6, opacity: 1 },
  bus: { color: '#1a73e8', weight: 6, opacity: 1 },
  walk: { color: '#1a73e8', weight: 5, opacity: 1, dashArray: '1 10', lineCap: 'round' },
  celerity: { color: '#c0122f', weight: 5, opacity: 1, dashArray: '10 8', lineCap: 'round' }
}

function drawRoute (instance) {
  const dir = instance.ui.dir
  const group = instance.ui.routeGroup
  group.clearLayers()
  if (!dir?.from || !dir?.to) return
  const r = dir.res[dir.mode]
  const geom = r?.geometry ?? null
  if (geom?.length > 1) {
    L.polyline(geom, { color: '#1557b0', weight: (ROUTE_STYLE[dir.mode].weight ?? 6) + 3, opacity: dir.mode === 'walk' || dir.mode === 'celerity' ? 0 : 1, interactive: false, className: 'nm-route-edge' }).addTo(group)
    L.polyline(geom, { ...ROUTE_STYLE[dir.mode], interactive: false, className: `nm-route mode-${dir.mode}` }).addTo(group)
    if (dir.mode === 'bus' && r) {
      const walkStyle = { ...ROUTE_STYLE.walk, className: 'nm-route mode-walk', interactive: false }
      if (r.boardStop) L.polyline([[dir.from.lat, dir.from.lng], [r.boardStop.lat, r.boardStop.lng]], walkStyle).addTo(group)
      if (r.leaveStop) L.polyline([[r.leaveStop.lat, r.leaveStop.lng], [dir.to.lat, dir.to.lng]], walkStyle).addTo(group)
      for (const stop of [r.boardStop, r.leaveStop]) {
        if (!stop) continue
        L.marker([stop.lat, stop.lng], { icon: L.divIcon({ className: 'nm-poi', html: '<div class="nm-poi-dot" style="--c:#1a73e8"><i class="fa-solid fa-bus"></i></div>', iconSize: [22, 22], iconAnchor: [11, 11] }), title: stop.name, interactive: false }).addTo(group)
      }
    }
  }
  L.circleMarker([dir.from.lat, dir.from.lng], { radius: 6, color: '#202124', weight: 3, fillColor: '#ffffff', fillOpacity: 1, className: 'nm-route-start' }).addTo(group)
  redPin({ ...dir.to, icon: 'fa-solid fa-circle' }).addTo(group)
  if (!dir.fitted) {
    dir.fitted = true
    const pts = geom?.length > 1 ? geom : [[dir.from.lat, dir.from.lng], [dir.to.lat, dir.to.lng]]
    instance.map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [24, 150], paddingBottomRight: [24, 200], maxZoom: 17, animate: !reducedMotion() })
  }
}

function renderDirSheet (instance) {
  const dir = instance.ui.dir
  if (!dir) return
  const wrap = el('div', 'nm-dirsheet')
  if (!dir.from || !dir.to) {
    wrap.append(sheetHead(dir.from ? 'Where to?' : 'Where from?', dir.from ? 'Pick a destination above, or choose on the map.' : 'Pick who is travelling, or a starting point.'))
    openSheet(instance, 'directions', wrap)
    return
  }
  const r = dir.res[dir.mode]
  if (r === undefined) {
    wrap.append(el('div', 'nm-suggest-note', '<i class="fa-solid fa-circle-notch fa-spin"></i> Finding the best route…'))
    openSheet(instance, 'directions', wrap)
    return
  }
  if (r === null) {
    const why = dir.mode === 'bus' ? 'Too close for the bus. Walking is quicker.' : dir.mode === 'celerity' ? 'This character has no Celerity.' : 'No route found.'
    wrap.append(sheetHead(MODES[dir.mode].label, why))
    openSheet(instance, 'directions', wrap)
    return
  }
  const head = el('div', 'nm-dir-sum')
  head.innerHTML = `<div class="nm-dir-time"><b></b> <span></span></div><div class="nm-dir-sub"></div>`
  head.querySelector('b').textContent = formatDuration(r.duration)
  head.querySelector('span').textContent = `(${formatDistance(r.distance)})`
  const sub = []
  if (dir.mode === 'car') sub.push(r.estimated ? 'Estimated: the route service is unreachable' : 'Fastest route now, the usual traffic')
  if (dir.mode === 'walk') sub.push(r.estimated ? 'Estimated walking time' : 'Mostly flat')
  if (dir.mode === 'bus') sub.push('Estimated from the street route and night service')
  if (dir.mode === 'celerity') sub.push(`Celerity ${'●'.repeat(r.dots)}${'○'.repeat(Math.max(0, 5 - r.dots))} · ${r.factor}× walking pace`)
  sub.push(`Arrive ${arriveText(r.duration)}`)
  head.querySelector('.nm-dir-sub').textContent = sub.join(' · ')
  wrap.append(head)

  if (dir.mode === 'bus' && r.parts) {
    const legs = el('div', 'nm-bus-legs')
    const leg = (icon, text) => { const d = el('div', 'nm-bus-leg', `<i class="${icon}"></i><span></span>`); d.querySelector('span').textContent = text; return d }
    legs.append(leg('fa-solid fa-person-walking', `Walk ${formatDuration(r.parts.walkTo)}${r.boardStop ? ` to ${r.boardStop.name}` : ' to the nearest stop'}`))
    legs.append(leg('fa-regular fa-clock', `Wait about ${formatDuration(r.parts.wait)}`))
    legs.append(leg('fa-solid fa-bus', `Ride ${formatDuration(r.parts.ride)}${r.leaveStop ? `, get off at ${r.leaveStop.name}` : ''}`))
    legs.append(leg('fa-solid fa-person-walking', `Walk ${formatDuration(r.parts.walkFrom)} to ${dir.to.label}`))
    wrap.append(legs)
  }

  const actions = el('div', 'nm-actions')
  const traveller = travellerOf(dir)
  const canGo = traveller && canMove(traveller.id)
  const start = actionBtn('fa-solid fa-location-arrow', 'Start', () => startTrip(instance), { primary: true, cls: 'nm-start' })
  if (!canGo) {
    start.disabled = true
    start.title = game.user.isGM ? 'Start from a character to move them' : 'You can only move yourself'
  }
  actions.append(start)
  const steps = r.steps?.length ? stepRows(r.steps) : []
  if (steps.length) {
    actions.append(actionBtn('fa-solid fa-list', dir.stepsOpen ? 'Hide steps' : 'Steps', () => { dir.stepsOpen = !dir.stepsOpen; renderDirSheet(instance) }))
  }
  const cal = game.modules.get('vtm-chronicle-phone-calendar')
  if (game.user.isGM && cal?.active && typeof cal.api?.advanceSeconds === 'function') {
    actions.append(actionBtn('fa-solid fa-forward', `+${formatDuration(r.duration)}`, async () => {
      await cal.api.advanceSeconds(Math.round(r.duration))
      toast(instance, `Clock moved on ${formatDuration(r.duration)}`)
    }, { cls: 'nm-clock' }))
  }
  wrap.append(actions)

  if (dir.stepsOpen && steps.length) {
    const list = el('ol', 'nm-steps')
    for (const s of steps) {
      const li = el('li', '', `<i class="${esc(s.icon)}"></i><div><span></span><small></small></div>`)
      li.querySelector('span').textContent = s.text
      li.querySelector('small').textContent = s.distance > 5 && s.type !== 'arrive' ? formatDistance(s.distance) : ''
      list.append(li)
    }
    wrap.append(list)
  }
  openSheet(instance, 'directions', wrap, { tall: dir.stepsOpen })
}

/** Start: the traveller's dot runs the route, then they are there. */
async function startTrip (instance) {
  const dir = instance.ui.dir
  const r = dir?.res?.[dir.mode]
  const traveller = travellerOf(dir)
  if (!dir || !r || !traveller || !canMove(traveller.id)) return
  const marker = instance.ui.peopleMarkers.get(traveller.id)
  const geom = r.geometry?.length > 1 ? r.geometry : [[dir.from.lat, dir.from.lng], [dir.to.lat, dir.to.lng]]
  if (marker && !reducedMotion()) {
    marker._nmAnimating = true
    const ms = Math.min(4200, 1400 + geom.length * 6)
    const start = performance.now()
    await new Promise(resolve => {
      const step = (now) => {
        const t = Math.min(1, (now - start) / ms)
        const p = pointAlong(geom, t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
        if (p) marker.setLatLng(p)
        if (t < 1) requestAnimationFrame(step)
        else resolve()
      }
      requestAnimationFrame(step)
    })
    marker._nmAnimating = false
  }
  const to = dir.to
  await setLocationFor(traveller.id, to.lat, to.lng, to.label === 'Your location' ? '' : to.label, { via: dir.mode })
  closeDirections(instance)
  toast(instance, `${traveller.id === game.user.id ? 'You' : nameOf(traveller)} arrived at ${to.label}`)
}
