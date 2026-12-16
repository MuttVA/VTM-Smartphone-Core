/**
 * VtM Chronicle Suite — Phone: Maps
 *
 * A live map for the Chronicle phone: pins, routes and areas that sync to every connected client.
 * Runs on Leaflet (vendored locally, see lib/leaflet/) with no API key.
 *
 * 0.5.0 (noir and Kindred-aware):
 * - Dark noir tiles with a blood tint; Street look still a choice. (1.0: Esri tiles, see TILES.)
 * - Every pin has a kind (Elysium, feeding ground, haven, Heat hotspot, last seen, ...) and a
 *   visibility (everyone, my coterie, only me, Storyteller only).
 * - Storage: each player has a map store of their own that only they (and the GM) can write, so
 *   nobody can change or delete anyone else's pins. The GM store ("Chronicle Map") holds the GM's
 *   pins and the starting view. All stores are hidden from players' Journal sidebar.
 * - Search stays inside the city (the GM's starting view) unless you ask to look further.
 *
 * 1.0.0 ("Nocturne Maps"): the screen works like the big real-world maps app (see nocturne.js):
 * search bar with real places, category chips, bottom sheets, a live dot for every character,
 * directions with Car/Bus/Walk/Celerity times. Light "Default" look, plus Night, Satellite, Noir, Classic.
 *
 * Each client's own Leaflet map keeps its own pan/zoom: live sync only touches the data layer.
 * Rules with no Foundry in them live in map-rules.js.
 */

import {
  KINDS, KINDRED_KINDS, VISIBILITY, RESONANCES, DEFAULT_COLOR,
  kindOf, visOf, safeColor, clampHeat, canSee, canEdit,
  cityBox, shortPlaceName, matchPins, newestSightings, heatRadius, planMigration
} from './map-rules.js'
import * as NM from './nocturne.js'
import * as V2 from './v2/app.js'
import * as G2 from './v2/geo2.js'
import { makeHost, onUserUpdate as v2UserUpdate, startTripClock } from './v2/bridge.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const MODULE_ID = 'vtm-chronicle-phone-map'
const MAP_MARKER = 'isMapStore'
// Las Vegas, matching vtm-chronicle-phone-weather's own default location: a GM can overwrite this via "Set Current View as Default".
const DEFAULT_VIEW = { lat: 36.1699, lng: -115.1398, zoom: 12 }
const LOOKS = ['day', 'night', 'satellite', 'noir', 'street']
const LIGHT_LOOKS = ['day', 'satellite', 'street']
const DEFAULT_FILTERS = {
  marker: true, line: true, polygon: true, onlyMine: false, people: true, feed: true,
  elysium: true, feeding: true, haven: true, heat: true, seen: true
}
// 1.0: CARTO's free basemaps now answer every request with an "API KEY REQUIRED" picture (checked
// 2026-12-02), so the looks use Esri's keyless tiles, with OpenStreetMap as the fallback.
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/'
const ESRI_ATTR = 'Tiles &copy; <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>, HERE, Garmin, &copy; OpenStreetMap contributors'
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
const esriTile = (name) => `${ESRI}${name}/MapServer/tile/{z}/{y}/{x}`
const TILES = {
  day: { url: esriTile('World_Street_Map'), attribution: ESRI_ATTR, maxNative: 19 },
  dark: { url: esriTile('Canvas/World_Dark_Gray_Base'), attribution: ESRI_ATTR, maxNative: 16, labels: [esriTile('Canvas/World_Dark_Gray_Reference')] },
  satellite: { url: esriTile('World_Imagery'), attribution: `Imagery ${ESRI_ATTR}, Maxar, Earthstar Geographics`, maxNative: 19, labels: [esriTile('Reference/World_Transportation'), esriTile('Reference/World_Boundaries_and_Places')] },
  street: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: OSM_ATTR, maxNative: 19 }
}
let phoneRef = null
let v2Host = null

/** contentEl -> live map instance state, so a live-sync update or a re-render of the same screen can find the already-running Leaflet map instead of rebuilding it (which would lose the viewer's own pan/zoom). */
const mapInstances = new Map()

const isLeadGM = () => {
  const lead = game.users?.activeGM
  return lead ? lead.id === game.user.id : !!game.user?.isGM
}

// ------------------------------------------------------------------ store

function allStores () {
  return game.journal.filter(j => j.getFlag(MODULE_ID, MAP_MARKER))
}

/** 'gm' for the GM store (and the 0.4 shared journal, which becomes it), else the owning user's id. */
function storeOwner (journal) {
  return journal.getFlag(MODULE_ID, 'owner') ?? 'gm'
}

function storeFor (key) {
  return allStores().find(j => storeOwner(j) === key) ?? null
}

function gmStore () {
  return storeFor('gm')
}

/** Every pin, route and area from every store, each tagged with the store it lives in (storeKey is never saved). */
function getAllMapItems () {
  const out = {}
  for (const journal of allStores()) {
    const key = storeOwner(journal)
    for (const item of Object.values(journal.getFlag(MODULE_ID, 'items') ?? {})) {
      if (item?.id) out[item.id] = { ...item, storeKey: key }
    }
  }
  return out
}

/** A saved starting view more than this far from Las Vegas is left over from the Miami chronicle. */
const STALE_VIEW_KM = 150

function isStaleView (view) {
  if (!view || !Number.isFinite(view.lat) || !Number.isFinite(view.lng)) return true
  const r = d => d * Math.PI / 180
  const a = Math.sin(r(view.lat - DEFAULT_VIEW.lat) / 2) ** 2 + Math.cos(r(view.lat)) * Math.cos(r(DEFAULT_VIEW.lat)) * Math.sin(r(view.lng - DEFAULT_VIEW.lng) / 2) ** 2
  // A chronicle deliberately set elsewhere (Forge city not Las Vegas, and not the old Miami) keeps its view.
  return 2 * 6371 * Math.asin(Math.sqrt(a)) > STALE_VIEW_KM && /vegas|miami/i.test(cityName())
}

function getDefaultView () {
  const saved = gmStore()?.getFlag(MODULE_ID, 'defaultView')
  return saved && !isStaleView(saved) ? saved : DEFAULT_VIEW
}

async function mapFolder () {
  let folder = game.folders.find(f => f.type === 'JournalEntry' && f.getFlag(MODULE_ID, 'folder'))
  if (!folder) {
    folder = await Folder.create({ name: 'Phone: Maps', type: 'JournalEntry', color: '#3a1018', flags: { [MODULE_ID]: { folder: true } } })
  }
  return folder
}

/**
 * Lead GM, at ready and whenever a user is added: the GM store, one store per player, and the
 * one-time move of 0.4 pins out of the old everyone-can-write journal into their makers' stores.
 */
async function ensureStores () {
  if (!game.user.isGM || !isLeadGM()) return
  const { OBSERVER, OWNER } = CONST.DOCUMENT_OWNERSHIP_LEVELS
  const folder = await mapFolder().catch(() => null)
  let gm = gmStore()
  if (!gm) {
    gm = await JournalEntry.create({
      name: 'Chronicle Map',
      folder: folder?.id ?? null,
      ownership: { default: OBSERVER },
      flags: { [MODULE_ID]: { [MAP_MARKER]: true, owner: 'gm', items: {}, defaultView: DEFAULT_VIEW, version: 5 } }
    })
    console.log(`${MODULE_ID} | Created the GM map store`)
  }

  const players = game.users.filter(u => !u.isGM)
  for (const user of players) {
    if (storeFor(user.id)) continue
    await JournalEntry.create({
      name: `Map pins: ${user.name}`,
      folder: folder?.id ?? null,
      ownership: { default: OBSERVER, [user.id]: OWNER },
      flags: { [MODULE_ID]: { [MAP_MARKER]: true, owner: user.id, items: {} } }
    })
  }

  // 1.0.1: a starting view saved in the old Miami chronicle moves to Las Vegas.
  const savedView = gm.getFlag(MODULE_ID, 'defaultView')
  if (savedView && isStaleView(savedView)) {
    await gm.update({ [`flags.${MODULE_ID}.defaultView`]: DEFAULT_VIEW })
    console.log(`${MODULE_ID} | The saved starting view was outside Las Vegas; reset it to Las Vegas`)
  }

  // 0.4 -> 0.5: the old journal was default OWNER, so any player could change or delete any pin.
  if ((gm.getFlag(MODULE_ID, 'version') ?? 0) < 5) {
    const items = gm.getFlag(MODULE_ID, 'items') ?? {}
    const actorOwner = (actorId) => players.find(u => u.character?.id === actorId)?.id ?? null
    const moves = planMigration(items, players.map(u => u.id), actorOwner)
    for (const [userId, ids] of Object.entries(moves)) {
      const store = storeFor(userId)
      if (!store) continue
      const patch = {}
      for (const id of ids) patch[`flags.${MODULE_ID}.items.${id}`] = { ...items[id], creatorUserId: userId }
      await store.update(patch)
      const removal = {}
      for (const id of ids) removal[`flags.${MODULE_ID}.items.-=${id}`] = null
      await gm.update(removal)
    }
    await gm.update({
      ownership: { default: OBSERVER },
      folder: folder?.id ?? gm.folder?.id ?? null,
      [`flags.${MODULE_ID}.owner`]: 'gm',
      [`flags.${MODULE_ID}.version`]: 5
    })
    const moved = Object.values(moves).reduce((n, ids) => n + ids.length, 0)
    console.log(`${MODULE_ID} | Map store upgraded: ${moved} player pins moved to their own stores; players can no longer change each other's pins`)
  }
}

async function writeMapItem (item) {
  const key = item.storeKey ?? (game.user.isGM ? 'gm' : game.user.id)
  const journal = storeFor(key) ?? (game.user.isGM ? gmStore() : null)
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return null
  }
  const { storeKey, ...clean } = item
  await journal.update({ [`flags.${MODULE_ID}.items.${clean.id}`]: clean })
  return clean
}

/** 1.6.0: photos people added to places, from every store, each tagged with its store (storeKey is never saved). */
function getAllPhotoSets () {
  const out = []
  for (const journal of allStores()) {
    const key = storeOwner(journal)
    for (const set of Object.values(journal.getFlag(MODULE_ID, 'photos') ?? {})) {
      if (set?.id) out.push({ ...set, storeKey: key })
    }
  }
  return out
}

async function writePhotoSet (set) {
  const key = set.storeKey ?? (game.user.isGM ? 'gm' : game.user.id)
  const journal = storeFor(key) ?? (game.user.isGM ? gmStore() : null)
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return null
  }
  const { storeKey, ...clean } = set
  // Its lists are arrays, which an update replaces whole (never merges).
  await journal.update({ [`flags.${MODULE_ID}.photos.${clean.id}`]: clean })
  return clean
}

async function deletePhotoSet (set) {
  const journal = storeFor(set.storeKey ?? 'gm')
  if (!journal) return
  await journal.update({ [`flags.${MODULE_ID}.photos.-=${set.id}`]: null })
}

async function deleteMapItemStore (item) {
  const journal = storeFor(item.storeKey ?? 'gm')
  if (!journal) return
  await journal.update({ [`flags.${MODULE_ID}.items.-=${item.id}`]: null })
}

async function saveDefaultViewAt (view) {
  const journal = gmStore()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return
  }
  await journal.update({ [`flags.${MODULE_ID}.defaultView`]: view })
}

async function saveDefaultView (instance) {
  const journal = gmStore()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return
  }
  const center = instance.map.getCenter()
  await journal.update({ [`flags.${MODULE_ID}.defaultView`]: { lat: center.lat, lng: center.lng, zoom: instance.map.getZoom() } })
  ui.notifications.info(game.i18n.localize(`${MODULE_ID}.DefaultViewSaved`))
}

/** The map stores are data, not reading: keep them out of players' Journal sidebar. */
function hideStoresFromSidebar (app, html) {
  if (game.user.isGM) return
  const root = html instanceof HTMLElement ? html : html?.[0]
  if (!root) return
  for (const journal of allStores()) root.querySelectorAll(`[data-entry-id="${journal.id}"]`).forEach(el => el.remove())
  const folder = game.folders.find(f => f.type === 'JournalEntry' && f.getFlag(MODULE_ID, 'folder'))
  if (folder) root.querySelectorAll(`[data-folder-id="${folder.id}"]`).forEach(el => el.remove())
}

// --------------------------------------------------------------- identity

/** A player's own assigned character; null for the GM's own main phone or a player with no character yet. */
function resolveMyActorId (context) {
  return context.actor?.id ?? null
}

/** Whose Contacts nicknames a creator's name should be shown through: the viewing player, or an NPC phone's own NPC. */
function resolveViewerIdentity (context) {
  return context.isNpcPhone ? context.actor : context.user
}

function coteriesApi () {
  const mod = game.modules.get('vtm-chronicle-coteries')
  return mod?.active ? (mod.api ?? game.coteries ?? null) : null
}

/** The coteries this viewer can share with: their character's, or every coterie for a GM. */
function myCoteries (context) {
  const api = coteriesApi()
  if (!api) return []
  try {
    if (context.user.isGM) return api.getAllCoteries?.() ?? []
    return context.actor ? (api.getActorCoteries?.(context.actor) ?? []) : []
  } catch { return [] }
}

function viewerOf (context) {
  return {
    userId: context.user.id,
    isGM: !!context.user.isGM,
    actorId: resolveMyActorId(context),
    coterieIds: myCoteries(context).map(c => c.id)
  }
}

function getCreatorDisplay (item, identity) {
  const unknown = game.i18n.localize(`${MODULE_ID}.UnknownCreator`)
  const actorId = item.creatorActorId
  if (!actorId) {
    const user = item.creatorUserId ? game.users.get(item.creatorUserId) : null
    return user?.isGM ? 'Storyteller' : (user?.name ?? unknown)
  }
  const actor = game.actors.get(actorId)
  const contactsApi = game.modules.get('vtm-chronicle-phone-contacts')?.api
  const override = contactsApi?.getContactOverride?.(actorId, identity)
  const selfNickname = contactsApi?.getSelfNickname?.(actorId)
  return override?.name || selfNickname || actor?.name || unknown
}

function typeLabelFor (type) {
  if (type === 'marker') return game.i18n.localize(`${MODULE_ID}.PinType`)
  if (type === 'polygon') return game.i18n.localize(`${MODULE_ID}.AreaType`)
  return game.i18n.localize(`${MODULE_ID}.RouteType`)
}

function itemLabelFor (item) {
  return item.type === 'marker' ? KINDS[kindOf(item)].label : typeLabelFor(item.type)
}

const esc = s => foundry.utils.escapeHTML?.(String(s ?? '')) ?? String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** The chronicle's city, from the Forge's setting when there is one. */
function cityName () {
  try { return game.settings.get('vtm-chronicle-forge', 'city') || 'Las Vegas' } catch { return 'Las Vegas' }
}

async function confirmDelete (what) {
  const DialogV2 = foundry.applications?.api?.DialogV2
  const content = `<p>${esc(game.i18n.format(`${MODULE_ID}.ConfirmDelete`, { type: what.toLowerCase() }))}</p>`
  if (DialogV2?.confirm) {
    return !!(await DialogV2.confirm({ window: { title: `Delete ${what.toLowerCase()}`, icon: 'fa-solid fa-trash' }, content, rejectClose: false, modal: true }))
  }
  return confirm(game.i18n.format(`${MODULE_ID}.ConfirmDelete`, { type: what.toLowerCase() }))
}

// -------------------------------------------------------------- layers

function visBadge (item) {
  const vis = visOf(item)
  if (vis === 'public') return ''
  return `<span class="vtm-map-pin-vis is-${vis}"><i class="${VISIBILITY[vis].icon}"></i></span>`
}

function seenFace (item) {
  const actor = item.spcActorId ? game.actors.get(item.spcActorId) : null
  const img = actor ? (phoneRef?.portraitOf?.(actor) || actor.img) : ''
  if (img && !/mystery-man|icons\/svg/.test(img)) return `<img src="${esc(img)}" alt="">`
  const name = item.spcName || actor?.name || item.label || '?'
  return `<span>${esc(name.trim().charAt(0).toUpperCase())}</span>`
}

function buildPinIcon (instance, item) {
  const kind = kindOf(item)
  const color = safeColor(item.color, kind)
  const stale = kind === 'seen' && !instance.newestSeen.has(item.id)
  let inner
  if (kind === 'seen') {
    inner = `<div class="vtm-map-pin-face">${seenFace(item)}</div><i class="${KINDS.seen.icon} vtm-map-pin-mini"></i>`
  } else {
    inner = `<i class="${KINDS[kind].icon}"></i>`
  }
  const heatBadge = kind === 'heat' ? `<b class="vtm-map-pin-heat">${clampHeat(item.heat)}</b>` : ''
  return L.divIcon({
    className: `vtm-map-pin kind-${kind}${stale ? ' is-stale' : ''}`,
    html: `<div class="vtm-map-pin-dot" style="--pin:${color}">${inner}</div>${heatBadge}${visBadge(item)}`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -16],
    tooltipAnchor: [0, 18]
  })
}

function popupDetails (item) {
  const kind = kindOf(item)
  const rows = []
  if (kind === 'heat') rows.push(`<span class="vtm-map-chip is-heat"><i class="fa-solid fa-fire"></i> Heat ${clampHeat(item.heat)}</span>`)
  if (kind === 'feeding' && item.resonance) rows.push(`<span class="vtm-map-chip is-blood"><i class="fa-solid fa-droplet"></i> ${esc(item.resonance)}</span>`)
  if (kind === 'seen') {
    const actor = item.spcActorId ? game.actors.get(item.spcActorId) : null
    const who = item.spcName || actor?.name
    if (who) rows.push(`<span class="vtm-map-chip"><i class="fa-solid fa-user-secret"></i> ${esc(who)}</span>`)
    rows.push(`<span class="vtm-map-chip">${esc(timeAgo(item.seenAt ?? item.createdAt) || 'some time ago')}</span>`)
  }
  return rows.join('')
}

/** The popup shown when tapping a pin/route/area, built as DOM so free text never needs escaping by hand. */
function buildPopupContent (instance, item) {
  const identity = resolveViewerIdentity(instance.context)
  const creatorName = getCreatorDisplay(item, identity)
  const viewer = viewerOf(instance.context)
  const typeLabel = itemLabelFor(item)
  const kind = item.type === 'marker' ? kindOf(item) : null
  const vis = visOf(item)

  const wrapper = document.createElement('div')
  wrapper.className = `vtm-map-popup${kind ? ` kind-${kind}` : ''}`
  wrapper.style.setProperty('--pin', safeColor(item.color, kind ?? 'pin'))

  const head = document.createElement('div')
  head.className = 'vtm-map-popup-kind'
  head.innerHTML = `<i class="${kind ? KINDS[kind].icon : item.type === 'polygon' ? 'fa-solid fa-draw-polygon' : 'fa-solid fa-route'}"></i> ${esc(typeLabel)}`
  wrapper.appendChild(head)

  const title = document.createElement('div')
  title.className = 'vtm-map-popup-title'
  title.textContent = item.label || typeLabel
  wrapper.appendChild(title)

  const details = popupDetails(item)
  if (details) {
    const row = document.createElement('div')
    row.className = 'vtm-map-popup-chips'
    row.innerHTML = details
    wrapper.appendChild(row)
  }

  if (item.description) {
    const desc = document.createElement('div')
    desc.className = 'vtm-map-popup-desc'
    desc.textContent = item.description
    wrapper.appendChild(desc)
  }

  const meta = document.createElement('div')
  meta.className = 'vtm-map-popup-meta'
  meta.innerHTML = `<span>${esc(creatorName)}</span><span class="vtm-map-popup-vis is-${vis}"><i class="${VISIBILITY[vis].icon}"></i> ${esc(visText(item))}</span>`
  wrapper.appendChild(meta)

  if (canEdit(item, viewer)) {
    const actions = document.createElement('div')
    actions.className = 'vtm-map-popup-actions'

    const editBtn = document.createElement('button')
    editBtn.type = 'button'
    editBtn.innerHTML = '<i class="fa-solid fa-pen"></i> Edit'
    editBtn.addEventListener('click', () => {
      openEditPanelForExisting(instance, item)
    })

    const deleteBtn = document.createElement('button')
    deleteBtn.type = 'button'
    deleteBtn.className = 'is-danger'
    deleteBtn.innerHTML = '<i class="fa-solid fa-trash"></i> Delete'
    deleteBtn.addEventListener('click', async () => {
      if (!(await confirmDelete(typeLabel))) return
      await deleteMapItemStore(item)
      NM.closeSheet(instance)
    })

    actions.append(editBtn, deleteBtn)
    wrapper.appendChild(actions)
  }

  return wrapper
}

/** "Everyone", "Only me", "Coterie: The Night Shift", "Storyteller only". */
function visText (item) {
  const vis = visOf(item)
  if (vis === 'coterie') {
    const name = item.coterieId ? game.actors.get(item.coterieId)?.name : null
    return name ? `Coterie: ${name}` : VISIBILITY.coterie.label
  }
  if (vis === 'private' && item.creatorUserId && item.creatorUserId !== game.user.id) {
    const user = game.users.get(item.creatorUserId)
    return `Only ${user?.character?.name ?? user?.name ?? 'them'}`
  }
  return VISIBILITY[vis].label
}

function buildLayerForItem (instance, item) {
  const kind = item.type === 'marker' ? kindOf(item) : null
  const color = safeColor(item.color, kind ?? 'pin')
  let layer
  if (item.type === 'marker') {
    const marker = L.marker([item.lat, item.lng], {
      icon: buildPinIcon(instance, item),
      zIndexOffset: kind === 'elysium' ? 300 : kind === 'seen' && instance.newestSeen.has(item.id) ? 250 : 0,
      riseOnHover: true
    })
    // Elysium is a landmark: its name always shows. Everything else names itself on hover.
    marker.bindTooltip(item.label || KINDS[kind].label, {
      permanent: kind === 'elysium',
      direction: 'bottom',
      className: `vtm-map-tip kind-${kind}`,
      offset: [0, 4]
    })
    if (kind === 'heat') {
      layer = L.featureGroup([
        L.circle([item.lat, item.lng], { radius: heatRadius(item.heat), stroke: false, fillColor: color, fillOpacity: 0.12 + clampHeat(item.heat) * 0.03, className: 'vtm-map-heat-glow', interactive: false }),
        marker
      ])
    } else {
      layer = marker
    }
  } else if (item.type === 'polygon') {
    layer = L.polygon((item.points ?? []).map(p => [p.lat, p.lng]), { color, weight: 2, fillOpacity: 0.18, className: 'vtm-map-shape' })
  } else {
    layer = L.polyline((item.points ?? []).map(p => [p.lat, p.lng]), { color, weight: 3.5, opacity: 0.9, className: 'vtm-map-shape' })
  }
  // 1.0: a tap opens the bottom sheet, like a place in the real app.
  layer.on('click', (e) => {
    if (instance.drawMode || instance.ui?.pick) return
    L.DomEvent.stopPropagation(e)
    NM.showItem(instance, instance.allItems.get(item.id) ?? item)
  })
  return layer
}

function shouldShowItem (instance, item) {
  if (!canSee(item, instance.viewer)) return false
  if (!instance.filters[item.type]) return false
  if (item.type === 'marker') {
    const kind = kindOf(item)
    if (KINDRED_KINDS.includes(kind) && instance.filters[kind] === false) return false
  }
  if (instance.filters.onlyMine) {
    const mine = item.creatorUserId ? item.creatorUserId === game.user.id : item.creatorActorId === resolveMyActorId(instance.context)
    if (!mine) return false
  }
  return true
}

function addItemLayer (instance, item) {
  const layer = buildLayerForItem(instance, item)
  layer.addTo(instance.layerGroup)
  instance.activeLayers.set(item.id, layer)
}

function removeItemLayer (instance, itemId) {
  const layer = instance.activeLayers.get(itemId)
  if (layer) instance.layerGroup.removeLayer(layer)
  instance.activeLayers.delete(itemId)
}

/** Re-evaluates one item's layer against the current filters and redraws it. */
function refreshItemLayer (instance, item) {
  removeItemLayer(instance, item.id)
  if (shouldShowItem(instance, item)) addItemLayer(instance, item)
}

/** Re-applies the current filters to every already-known item, without touching the journal. */
function applyFilters (instance) {
  for (const item of instance.allItems.values()) refreshItemLayer(instance, item)
}

/**
 * Diffs the stores' items against what this instance last saw (by updatedAt and store) and redraws
 * only what changed; never moves the viewer's own pan/zoom. Also the first population.
 */
function checkForMapUpdates (instance) {
  instance.viewer = viewerOf(instance.context)
  const items = getAllMapItems()
  const seenIds = new Set()
  const prevNewest = instance.newestSeen
  instance.newestSeen = newestSightings(Object.values(items).filter(i => canSee(i, instance.viewer)))
  const sightingsMoved = [...prevNewest].some(id => !instance.newestSeen.has(id)) || [...instance.newestSeen].some(id => !prevNewest.has(id))

  for (const item of Object.values(items)) {
    seenIds.add(item.id)
    const version = `${item.updatedAt}|${item.storeKey}`
    const prevVersion = instance.lastKnownItemVersions.get(item.id)
    instance.lastKnownItemVersions.set(item.id, version)
    instance.allItems.set(item.id, item)
    if (prevVersion === version && !(sightingsMoved && kindOf(item) === 'seen')) continue
    refreshItemLayer(instance, item)
  }

  for (const itemId of [...instance.lastKnownItemVersions.keys()]) {
    if (!seenIds.has(itemId)) {
      instance.allItems.delete(itemId)
      removeItemLayer(instance, itemId)
      instance.lastKnownItemVersions.delete(itemId)
    }
  }
  if (instance.ui) NM.onItemsChanged(instance)
}

/** Coterie membership changed: who sees which coterie pins changes with it. */
function recheckVisibility (instance) {
  instance.viewer = viewerOf(instance.context)
  applyFilters(instance)
}

// -------------------------------------------------------------- Nightfeed posts (0.4.0)

const FEED_ID = 'vtm-chronicle-phone-feed'
const feedApi = () => {
  const mod = game.modules.get(FEED_ID)
  return mod?.active && typeof mod.api?.geotags === 'function' ? mod.api : null
}
const escText = s => foundry.utils.escapeHTML?.(String(s ?? '')) ?? String(s ?? '')

function feedPinIcon (tag, n = null) {
  const face = tag.avatar ? `<img src="${escText(tag.avatar)}" alt="">` : `<span>${escText(tag.initials || (tag.name || '?').charAt(0))}</span>`
  return L.divIcon({
    className: `vtm-map-feed-pin ${n ? 'is-trail' : ''}`,
    html: `<div class="vtm-map-feed-face">${face}</div><i class="fa-solid fa-moon"></i>${n ? `<b>${n}</b>` : ''}`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -16]
  })
}

/** A post's popup: who, where, when, what, and a way into Nightfeed. */
function feedPopup (instance, tag) {
  const el = document.createElement('div')
  el.className = 'vtm-map-feed-popup'
  el.innerHTML = `<strong>@${escText(tag.handle)}</strong> <small>${escText(tag.time)}${tag.history ? '' : ''}</small>
    <div class="vtm-map-feed-where"><i class="fa-solid fa-location-dot"></i> ${escText(tag.label)}</div>
    ${tag.text ? `<p>${escText(tag.text)}</p>` : tag.reel ? '<p><i class="fa-solid fa-clapperboard"></i> Reel</p>' : ''}`
  const open = typeof instance.context.openApp === 'function'
  if (open) {
    const row = document.createElement('div')
    row.className = 'vtm-map-feed-actions'
    const post = document.createElement('button')
    post.type = 'button'
    post.innerHTML = '<i class="fa-solid fa-moon"></i> Open post'
    post.addEventListener('click', () => instance.context.openApp(FEED_ID, { profile: tag.key, post: tag.postId }))
    row.append(post)
    if (instance.trailKey !== tag.key) {
      const trail = document.createElement('button')
      trail.type = 'button'
      trail.innerHTML = '<i class="fa-solid fa-route"></i> Their trail'
      trail.addEventListener('click', () => { instance.map.closePopup(); showTrail(instance, tag.key) })
      row.append(trail)
    }
    el.append(row)
  }
  return el
}

/** Posts at the same spot fan out a little, so each pin can be tapped. */
function spread (tags) {
  const seen = new Map()
  return tags.map(t => {
    const k = `${t.lat.toFixed(4)},${t.lng.toFixed(4)}`
    const n = seen.get(k) ?? 0
    seen.set(k, n + 1)
    if (!n) return t
    const angle = n * 2.4
    const r = 0.00018 * Math.sqrt(n)
    return { ...t, lat: t.lat + Math.sin(angle) * r, lng: t.lng + Math.cos(angle) * r }
  })
}

/** Redraws the Nightfeed layer and, when one is open, an account's trail. */
function refreshFeed (instance) {
  if (!instance.feedGroup) return
  instance.feedGroup.clearLayers()
  instance.trailGroup.clearLayers()
  const api = feedApi()
  const banner = instance.contentEl.querySelector('.vtm-map-trail-banner')
  if (!api) { banner?.classList.add('hidden'); return }
  const viewer = resolveMyActorId(instance.context)
  if (instance.trailKey) {
    const trail = api.geotags({ viewer, key: instance.trailKey })
    const points = spread(trail)
    if (points.length > 1) L.polyline(points.map(p => [p.lat, p.lng]), { color: '#ff2d6f', weight: 3, opacity: 0.85, dashArray: '6 7' }).addTo(instance.trailGroup)
    points.forEach((t, i) => {
      L.marker([t.lat, t.lng], { icon: feedPinIcon(t, i + 1), zIndexOffset: 1500 + i }).bindPopup(() => feedPopup(instance, t)).addTo(instance.trailGroup)
    })
    if (banner) {
      banner.classList.remove('hidden')
      const who = trail[0]?.handle ?? api.getProfile?.(instance.trailKey)?.handle ?? ''
      banner.querySelector('.vtm-map-trail-text').textContent = trail.length
        ? `@${who}'s trail · ${trail.length} ${trail.length === 1 ? 'post' : 'posts'}, oldest first`
        : 'No posts with a place on the map yet.'
    }
    if (points.length && !instance.trailFitted) {
      instance.trailFitted = true
      instance.map.fitBounds(L.latLngBounds(points.map(p => [p.lat, p.lng])).pad(0.3), { maxZoom: 15 })
    }
  } else {
    banner?.classList.add('hidden')
  }
  if (!instance.filters.feed) return
  // The rest of the city's posts, the newest 150, quieter than a trail.
  const others = api.geotags({ viewer }).filter(t => t.key !== instance.trailKey).slice(-150)
  for (const t of spread(others)) {
    L.marker([t.lat, t.lng], { icon: feedPinIcon(t), zIndexOffset: 500 }).bindPopup(() => feedPopup(instance, t)).addTo(instance.feedGroup)
  }
}

function showTrail (instance, key) {
  instance.trailKey = key || null
  instance.trailFitted = false
  refreshFeed(instance)
}

let feedTimer = null
function scheduleFeedRefresh () {
  clearTimeout(feedTimer)
  feedTimer = setTimeout(() => {
    for (const [contentEl, instance] of mapInstances) if (contentEl.isConnected) refreshFeed(instance)
  }, 400)
}

function ensureFeedStyle () {
  if (document.getElementById('vtm-map-feed-style')) return
  const style = document.createElement('style')
  style.id = 'vtm-map-feed-style'
  style.textContent = `
.vtm-map-feed-pin { background: none; border: none; }
.vtm-map-feed-pin .vtm-map-feed-face { width: 30px; height: 30px; border-radius: 50%; overflow: hidden; display: grid; place-items: center; background: linear-gradient(145deg, #ff2d6f, #5b1fa8); color: #fff; font: 700 12px/1 var(--vtmc-font-ui, system-ui, sans-serif); box-shadow: 0 0 0 2px #fff, 0 3px 8px rgba(0, 0, 0, 0.45); }
.vtm-map-feed-pin .vtm-map-feed-face img { width: 100%; height: 100%; object-fit: cover; }
.vtm-map-feed-pin > i { position: absolute; right: -4px; bottom: -3px; width: 15px; height: 15px; border-radius: 50%; display: grid; place-items: center; background: #1a0f1f; color: #ff7aa2; font-size: 8px; box-shadow: 0 0 0 1.5px #fff; }
.vtm-map-feed-pin.is-trail .vtm-map-feed-face { box-shadow: 0 0 0 2px #ff2d6f, 0 3px 8px rgba(0, 0, 0, 0.45); }
.vtm-map-feed-pin > b { position: absolute; left: -6px; top: -6px; min-width: 16px; height: 16px; padding: 0 3px; border-radius: 8px; background: #ff2d6f; color: #fff; font: 800 10px/16px var(--vtmc-font-ui, system-ui, sans-serif); text-align: center; box-shadow: 0 0 0 1.5px #fff; }
.vtm-map-feed-popup { min-width: 170px; max-width: 220px; font-size: 12px; }
.vtm-map-feed-popup small { opacity: 0.65; }
.vtm-map-feed-popup p { margin: 6px 0 0; line-height: 1.35; }
.vtm-map-feed-where { margin-top: 2px; opacity: 0.8; }
.vtm-map-feed-where i { color: #ff2d6f; }
.vtm-map-feed-actions { display: flex; gap: 6px; margin-top: 8px; }
.vtm-map-feed-actions button { flex: 1 1 auto; padding: 4px 6px; border: none; border-radius: 7px; background: linear-gradient(135deg, #ff2d6f, #7b3cf0); color: #fff; font: 600 11px/1.2 var(--vtmc-font-ui, system-ui, sans-serif); cursor: pointer; }
.vtm-map-trail-banner { position: absolute; bottom: 72px; left: 50%; z-index: 1000; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; max-width: calc(100% - 24px); padding: 6px 8px 6px 12px; border-radius: 999px; background: rgba(20, 10, 24, 0.88); backdrop-filter: blur(8px); color: #fff; font: 600 11.5px/1.2 var(--vtmc-font-ui, system-ui, sans-serif); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255, 45, 111, 0.45); }
.vtm-map-trail-banner.hidden { display: none; }
.vtm-map-trail-banner > i { color: #ff2d6f; }
.vtm-map-trail-banner button { display: grid; place-items: center; width: 22px; height: 22px; padding: 0; border: none; border-radius: 50%; background: rgba(255, 255, 255, 0.12); color: #fff; cursor: pointer; }
.vtm-map-trail-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }`
  document.head.appendChild(style)
}

// -------------------------------------------------------------- drawing

function setToolbarActive (contentEl, mode) {
  contentEl.querySelectorAll('.vtm-map-tool-btn').forEach(btn => btn.classList.remove('is-active'))
  const actionByMode = { marker: 'tool-pin', line: 'tool-line', polygon: 'tool-area' }
  if (mode) contentEl.querySelector(`[data-action="${actionByMode[mode]}"]`)?.classList.add('is-active')
}

function redrawDraftLayer (instance) {
  if (instance.draftLayer) {
    instance.map.removeLayer(instance.draftLayer)
    instance.draftLayer = null
  }
  const latlngs = instance.draftPoints.map(p => [p.lat, p.lng])
  if (latlngs.length === 1) {
    instance.draftLayer = L.circleMarker(latlngs[0], { radius: 6, color: '#fff', weight: 2, fillColor: DEFAULT_COLOR, fillOpacity: 1 }).addTo(instance.map)
  } else if (latlngs.length > 1) {
    const Ctor = instance.drawMode === 'polygon' ? L.polygon : L.polyline
    instance.draftLayer = Ctor(latlngs, { color: '#fff', weight: 3, dashArray: '6 4' }).addTo(instance.map)
  }
}

function updateDrawBarHint (instance) {
  const hint = instance.contentEl.querySelector('.vtm-map-draw-hint')
  if (!hint) return
  const n = instance.draftPoints.length
  const noun = instance.drawMode === 'polygon' ? 'area' : 'route'
  hint.textContent = n === 0 ? `Tap the map to start the ${noun}.` : `${n} point${n === 1 ? '' : 's'} — tap Finish when done.`
}

function cancelDraw (instance) {
  instance.drawMode = null
  instance.draftPoints = []
  if (instance.draftLayer) {
    instance.map.removeLayer(instance.draftLayer)
    instance.draftLayer = null
  }
  setToolbarActive(instance.contentEl, null)
  instance.contentEl.querySelector('.vtm-map-draw-bar')?.classList.add('hidden')
  instance.contentEl.querySelector('[data-action="draw-finish"]')?.classList.remove('hidden')
}

function toggleDrawMode (instance, mode) {
  if (instance.drawMode === mode) {
    cancelDraw(instance)
    return
  }
  cancelDraw(instance)
  instance.drawMode = mode
  setToolbarActive(instance.contentEl, mode)
  if (mode !== 'marker') {
    instance.contentEl.querySelector('.vtm-map-draw-bar')?.classList.remove('hidden')
    updateDrawBarHint(instance)
  }
}

function finishDraw (instance) {
  if (instance.draftPoints.length < 2) {
    ui.notifications.warn('Add at least two points first.')
    return
  }
  const type = instance.drawMode
  const points = [...instance.draftPoints]
  cancelDraw(instance)
  openEditPanelForNew(instance, { type, points })
}

// ------------------------------------------------- people (Find My, 0.3)

function timeAgo (at) {
  if (!at) return ''
  const mins = Math.round((Date.now() - at) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`
}

/** 1.0: the people layer lives in nocturne.js (a live dot per character, draggable). */
function refreshPeople (instance) {
  NM.refreshPeople(instance)
}

/**
 * 0.3.1: an SOS sends its sender's location to everyone, whether or not they share it day to day, so
 * every map shows a pulsing red pin there until it is cancelled (or an hour passes).
 */
function withSOS (people) {
  if (!phoneRef?.activeSOS) return people
  const out = people.slice()
  for (const user of game.users) {
    if (user.isGM) continue
    const sos = phoneRef.activeSOS(user)
    const loc = sos?.location
    if (!sos || Date.now() - (Number(sos.at) || 0) > 60 * 60 * 1000 || !Number.isFinite(loc?.lat) || !Number.isFinite(loc?.lng)) continue
    const i = out.findIndex(p => p.userId === user.id)
    const base = i >= 0 ? out[i] : { userId: user.id, name: sos.name || user.character?.name || user.name, img: (user.character && (phoneRef.portraitOf?.(user.character) || user.character.img)) || '', mine: user.id === game.user.id, sharing: false }
    const pin = { ...base, ...loc, sos: true, label: loc.label || 'SOS', at: sos.at }
    if (i >= 0) out[i] = pin
    else out.push(pin)
  }
  return out
}

function ensureSOSStyle () {
  if (document.getElementById('vtm-map-sos-style')) return
  const style = document.createElement('style')
  style.id = 'vtm-map-sos-style'
  style.textContent = `
.vtm-map-sos { background: none; border: none; }
.vtm-map-sos .vtm-map-person-face { box-shadow: 0 0 0 4px rgba(255, 59, 48, 0.75), 0 4px 10px rgba(0, 0, 0, 0.5) !important; position: relative; z-index: 1; }
.vtm-map-sos .vtm-map-person-name { background: #ff3b30 !important; color: #fff !important; font-weight: 700; }
.vtm-map-sos-ring { position: absolute; left: 0; top: 0; width: 44px; height: 44px; border-radius: 50%; border: 3px solid #ff3b30; animation: vtm-map-sos 1.4s ease-out infinite; pointer-events: none; }
@keyframes vtm-map-sos { from { transform: scale(0.8); opacity: 1; } to { transform: scale(2.2); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .vtm-map-sos-ring { animation: none; opacity: 0.6; } }
body.vtmc-reduce-motion .vtm-map-sos-ring { animation: none; opacity: 0.6; }`
  document.head.appendChild(style)
}

function focusOn (instance, focus) {
  if (!focus || !Number.isFinite(focus.lat) || !Number.isFinite(focus.lng)) return
  NM.showPlace(instance, { id: `focus-${focus.lat},${focus.lng}`, name: focus.label || 'Here', lat: focus.lat, lng: focus.lng, category: 'Shared location', icon: 'fa-solid fa-location-dot', address: '', tags: {}, osm: null, source: 'focus', tagsLoaded: true })
}

function startPlaceMode (instance, mode) {
  cancelDraw(instance)
  instance.drawMode = mode
  const bar = instance.contentEl.querySelector('.vtm-map-draw-bar')
  bar?.classList.remove('hidden')
  const hint = instance.contentEl.querySelector('.vtm-map-draw-hint')
  if (hint) hint.textContent = mode === 'scene' ? 'Tap where this scene takes place' : 'Tap where your character is'
  bar?.querySelector('[data-action="draw-finish"]')?.classList.add('hidden')
}

function handleMapClick (instance, latlng) {
  if (!instance.drawMode) return NM.onMapClick(instance, latlng)
  if (instance.drawMode === 'here' || instance.drawMode === 'scene') {
    const mode = instance.drawMode
    cancelDraw(instance)
    instance.contentEl.querySelector('[data-action="draw-finish"]')?.classList.remove('hidden')
    if (mode === 'scene') {
      const scene = canvas?.scene
      if (!scene) return ui.notifications?.warn('No scene is open to pin.')
      phoneRef?.setSceneLocation?.(scene, latlng.lat, latlng.lng, scene.navName || scene.name)
      ui.notifications?.info(`"${scene.navName || scene.name}" now happens here. Characters with a token in it show up at this spot.`)
    } else {
      phoneRef?.setHere?.(latlng.lat, latlng.lng, '')
    }
    return
  }
  if (instance.drawMode === 'marker') {
    instance.drawMode = null
    setToolbarActive(instance.contentEl, null)
    openEditPanelForNew(instance, { type: 'marker', lat: latlng.lat, lng: latlng.lng })
    return
  }
  instance.draftPoints.push({ lat: latlng.lat, lng: latlng.lng })
  redrawDraftLayer(instance)
  updateDrawBarHint(instance)
}

// ---------------------------------------------------------------- editing

function fillKindOptions (select) {
  if (select.options.length) return
  const groups = [
    ['Kindred', ['elysium', 'feeding', 'haven', 'heat', 'seen']],
    ['Places', ['pin', 'business', 'nightlife', 'transit', 'watched', 'danger', 'kill']]
  ]
  for (const [label, kinds] of groups) {
    const group = document.createElement('optgroup')
    group.label = label
    for (const kind of kinds) group.append(new Option(KINDS[kind].label, kind))
    select.append(group)
  }
}

function fillVisOptions (instance, select, current) {
  select.innerHTML = ''
  const coteries = myCoteries(instance.context)
  select.append(new Option(VISIBILITY.public.label, 'public'))
  if (coteries.length) {
    for (const c of coteries) select.append(new Option(`Coterie: ${c.name}`, `coterie:${c.id}`))
  }
  select.append(new Option(VISIBILITY.private.label, 'private'))
  if (instance.context.user.isGM) select.append(new Option(VISIBILITY.gm.label, 'gm'))
  // A coterie pin whose coterie this viewer can't pick (a GM editing, or a coterie since left) keeps it.
  if (current.startsWith('coterie:') && ![...select.options].some(o => o.value === current)) {
    const name = game.actors.get(current.slice(8))?.name ?? 'their coterie'
    select.append(new Option(`Coterie: ${name}`, current))
  }
  select.value = [...select.options].some(o => o.value === current) ? current : 'public'
}

/** The visibility a new pin of this kind starts with, as a select value. */
function defaultVisValue (instance, kind) {
  const vis = KINDS[kind]?.vis ?? 'public'
  if (vis !== 'coterie') return vis
  const coteries = myCoteries(instance.context)
  if (instance.context.user.isGM) return 'public'
  return coteries.length ? `coterie:${coteries[0].id}` : 'private'
}

function fillSpcNames (instance, list) {
  // A unique id, since a GM can have more than one phone (and map) open.
  if (!list.dataset.unique) {
    list.id = `vtm-map-spc-names-${foundry.utils.randomID()}`
    list.dataset.unique = '1'
    list.closest('.vtm-map-edit-row')?.querySelector('.vtm-map-edit-spc')?.setAttribute('list', list.id)
  }
  list.innerHTML = ''
  const names = new Set()
  const isGM = instance.context.user.isGM
  for (const actor of chronicleActors()) {
    if (actor.type === 'group' || actor.hasPlayerOwner) continue
    if (!isGM && !actor.testUserPermission?.(game.user, 'LIMITED')) continue
    names.add(actor.name)
  }
  for (const item of instance.allItems.values()) if (item.spcName && canSee(item, instance.viewer)) names.add(item.spcName)
  for (const name of [...names].sort((a, b) => a.localeCompare(b)).slice(0, 300)) list.append(new Option(name))
}

/** Shows the rows that belong to this kind (Heat level, resonance, who was seen). */
function syncKindRows (panel, type, kind) {
  const isMarker = type === 'marker'
  panel.querySelector('.vtm-map-edit-kind-row').style.display = isMarker ? '' : 'none'
  panel.querySelector('.vtm-map-edit-heat-row').style.display = isMarker && kind === 'heat' ? '' : 'none'
  panel.querySelector('.vtm-map-edit-resonance-row').style.display = isMarker && kind === 'feeding' ? '' : 'none'
  panel.querySelector('.vtm-map-edit-seen-row').style.display = isMarker && kind === 'seen' ? '' : 'none'
  const heat = panel.querySelector('.vtm-map-edit-heat')
  panel.querySelector('.vtm-map-edit-heat-value').textContent = heat.value
  panel.dataset.kind = kind
}

function showEditPanel (instance, values, isExisting) {
  const panel = instance.contentEl.querySelector('.vtm-map-edit-panel')
  if (!panel) return
  const kind = values.type === 'marker' ? kindOf(values) : 'pin'
  panel.querySelector('.vtm-map-edit-title').textContent = `${isExisting ? 'Edit' : 'New'} ${values.type === 'marker' ? 'pin' : typeLabelFor(values.type).toLowerCase()}`
  panel.querySelector('.vtm-map-edit-label').value = values.label ?? ''
  const addr = panel.querySelector('.vtm-map-edit-address')
  if (addr) {
    addr.value = values.address ?? ''
    addr.style.display = values.type === 'marker' ? '' : 'none'
  }
  panel.querySelector('.vtm-map-edit-description').value = values.description ?? ''
  panel.querySelector('.vtm-map-edit-color').value = safeColor(values.color, kind)
  const kindSelect = panel.querySelector('.vtm-map-edit-kind')
  fillKindOptions(kindSelect)
  kindSelect.value = kind
  const visValue = isExisting
    ? (visOf(values) === 'coterie' && values.coterieId ? `coterie:${values.coterieId}` : visOf(values))
    : defaultVisValue(instance, kind)
  fillVisOptions(instance, panel.querySelector('.vtm-map-edit-vis'), visValue)
  panel.querySelector('.vtm-map-edit-heat').value = String(clampHeat(values.heat ?? 2))
  const res = panel.querySelector('.vtm-map-edit-resonance')
  if (!res.options.length) for (const r of RESONANCES) res.append(new Option(r || 'Resonance (unknown)', r))
  res.value = RESONANCES.includes(values.resonance) ? values.resonance : ''
  fillSpcNames(instance, panel.querySelector('.vtm-map-spc-names'))
  const spc = values.spcActorId ? game.actors.get(values.spcActorId) : null
  panel.querySelector('.vtm-map-edit-spc').value = values.spcName || spc?.name || ''
  panel.dataset.touchedColor = isExisting ? '1' : ''
  panel.dataset.touchedVis = isExisting ? '1' : ''
  syncKindRows(panel, values.type, kind)
  panel.querySelector('.vtm-map-edit-delete').classList.toggle('hidden', !isExisting)
  panel.classList.remove('hidden')
  panel.querySelector('.vtm-map-edit-label').focus()
}

function openEditPanelForNew (instance, draft, preset = {}) {
  instance.editingItem = null
  instance.editingDraft = draft
  showEditPanel(instance, { type: draft.type, label: preset.label ?? '', address: preset.address ?? '', description: '', kind: preset.kind ?? 'pin' }, false)
}

function openEditPanelForExisting (instance, item) {
  instance.editingItem = item
  instance.editingDraft = null
  showEditPanel(instance, item, true)
}

function closeEditPanel (instance) {
  instance.editingItem = null
  instance.editingDraft = null
  instance.contentEl.querySelector('.vtm-map-edit-panel')?.classList.add('hidden')
}

function readEditPanel (instance) {
  const panel = instance.contentEl.querySelector('.vtm-map-edit-panel')
  const type = instance.editingItem?.type ?? instance.editingDraft?.type ?? 'marker'
  const kind = type === 'marker' ? panel.querySelector('.vtm-map-edit-kind').value : null
  const visValue = panel.querySelector('.vtm-map-edit-vis').value
  const vis = visValue.startsWith('coterie:') ? 'coterie' : visValue
  const out = {
    label: panel.querySelector('.vtm-map-edit-label').value.trim(),
    address: type === 'marker' ? (panel.querySelector('.vtm-map-edit-address')?.value.trim() || null) : null,
    description: panel.querySelector('.vtm-map-edit-description').value.trim(),
    color: panel.querySelector('.vtm-map-edit-color').value,
    vis,
    coterieId: vis === 'coterie' ? visValue.slice(8) : null,
    kind,
    icon: kind ? KINDS[kind].icon : null,
    heat: kind === 'heat' ? clampHeat(panel.querySelector('.vtm-map-edit-heat').value) : null,
    resonance: kind === 'feeding' ? (panel.querySelector('.vtm-map-edit-resonance').value || null) : null,
    spcName: null,
    spcActorId: null
  }
  if (kind === 'seen') {
    const name = panel.querySelector('.vtm-map-edit-spc').value.trim()
    const actor = name ? chronicleActors().find(a => a.name === name && a.type !== 'group' && !a.hasPlayerOwner) : null
    out.spcName = name || null
    out.spcActorId = actor?.id ?? null
    if (!out.label && name) out.label = `${name} seen here`
  }
  return out
}

async function saveEditPanel (instance) {
  const values = readEditPanel(instance)
  if (!values.label) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.errors.NoLabel`))
    return
  }
  const now = Date.now()
  if (instance.editingItem) {
    const prev = instance.editingItem
    // A changed "last seen" person is a new sighting: it becomes the newest one.
    const seenAt = values.kind === 'seen' && (prev.spcName !== values.spcName || kindOf(prev) !== 'seen') ? now : (prev.seenAt ?? null)
    await writeMapItem({ ...prev, ...values, seenAt, updatedAt: now })
  } else if (instance.editingDraft) {
    const draft = instance.editingDraft
    await writeMapItem({
      id: foundry.utils.randomID(),
      type: draft.type,
      creatorActorId: resolveMyActorId(instance.context),
      creatorUserId: game.user.id,
      ...values,
      seenAt: values.kind === 'seen' ? now : null,
      lat: draft.lat ?? null,
      lng: draft.lng ?? null,
      points: draft.points ?? null,
      createdAt: now,
      updatedAt: now
    })
  }
  closeEditPanel(instance)
}

async function deleteFromEditPanel (instance) {
  const item = instance.editingItem
  if (!item) return
  if (!(await confirmDelete(itemLabelFor(item)))) return
  await deleteMapItemStore(item)
  closeEditPanel(instance)
}

function wireEditPanel (instance) {
  const panel = instance.contentEl.querySelector('.vtm-map-edit-panel')
  if (!panel) return
  panel.querySelector('.vtm-map-edit-kind')?.addEventListener('change', (e) => {
    const kind = e.target.value
    // A new pin takes the kind's own color and starting visibility, until you pick your own.
    if (!panel.dataset.touchedColor) panel.querySelector('.vtm-map-edit-color').value = KINDS[kind].color
    if (!panel.dataset.touchedVis) fillVisOptions(instance, panel.querySelector('.vtm-map-edit-vis'), defaultVisValue(instance, kind))
    syncKindRows(panel, 'marker', kind)
  })
  panel.querySelector('.vtm-map-edit-color')?.addEventListener('input', () => { panel.dataset.touchedColor = '1' })
  panel.querySelector('.vtm-map-edit-vis')?.addEventListener('change', () => { panel.dataset.touchedVis = '1' })
  panel.querySelector('.vtm-map-edit-heat')?.addEventListener('input', (e) => {
    panel.querySelector('.vtm-map-edit-heat-value').textContent = e.target.value
  })
}

// ----------------------------------------------------------- view controls

function syncFilterCheckboxes (instance) {
  for (const input of instance.contentEl.querySelectorAll('[data-filter]')) {
    input.checked = instance.filters[input.dataset.filter] !== false
  }
  const look = instance.contentEl.querySelector('.vtm-map-look')
  if (look) look.value = mapLook()
  if (instance.ui) NM.syncLookTiles(instance)
}

function toggleFiltersPanel (instance) {
  const panel = instance.contentEl.querySelector('.vtm-map-filters-panel')
  if (!panel) return
  panel.classList.toggle('hidden')
  const nowOpen = !panel.classList.contains('hidden')
  instance.contentEl.querySelector('[data-action="toggle-filters"]')?.classList.toggle('is-active', nowOpen)
}

function updateFilter (instance, key, value) {
  instance.filters[key] = value
  game.settings.set(MODULE_ID, 'filters', instance.filters)
  if (key === 'people') return refreshPeople(instance)
  if (key === 'feed') return refreshFeed(instance)
  applyFilters(instance)
}

/** Breaks the map out of the phone's narrow frame into a big floating view (same Leaflet instance). */
function toggleExpanded (instance) {
  const isExpanded = instance.screenEl.classList.toggle('is-expanded')
  const btn = instance.contentEl.querySelector('[data-action="toggle-expand"]')
  btn?.classList.toggle('is-active', isExpanded)
  const icon = btn?.querySelector('i')
  if (icon) icon.className = isExpanded ? 'fa-solid fa-compress' : 'fa-solid fa-expand'
  requestAnimationFrame(() => instance.map.invalidateSize())
  setTimeout(() => instance.map.invalidateSize(), 260)
}

// ------------------------------------------------------------------ tiles

function mapLook () {
  try {
    const look = game.settings.get(MODULE_ID, 'look')
    return LOOKS.includes(look) ? look : 'day'
  } catch { return 'day' }
}

/**
 * day: Esri's street map, light like the big maps apps. night: Esri's dark gray map tinted navy.
 * satellite: Esri imagery with roads and place names on top. noir: the dark map with a blood tint.
 * street (Classic): plain OpenStreetMap. If Esri can't be reached, OpenStreetMap's own tiles stand
 * in (inverted for the dark looks, so the map stays dark).
 */
function applyLook (instance, look = mapLook()) {
  instance.tileLayer?.remove()
  for (const l of instance.labelLayers ?? []) l.remove()
  instance.labelLayers = []
  const wanted = look === 'street' ? 'street' : look === 'satellite' ? 'satellite' : look === 'day' ? 'day' : 'dark'
  const source = wanted !== 'street' && instance.esriFailed ? 'street' : wanted
  const cfg = TILES[source]
  const layer = L.tileLayer(cfg.url, { attribution: cfg.attribution, maxZoom: 20, maxNativeZoom: cfg.maxNative, detectRetina: false, className: 'vtm-map-tiles' })
  if (source !== 'street') {
    let loaded = 0
    let failed = 0
    layer.on('tileload', () => { loaded++ })
    layer.on('tileerror', () => {
      failed++
      if (!loaded && failed >= 4 && !instance.esriFailed) {
        instance.esriFailed = true
        console.warn(`${MODULE_ID} | Esri map tiles failed to load; using OpenStreetMap tiles instead`)
        applyLook(instance, mapLook())
      }
    })
  }
  layer.addTo(instance.map)
  layer.bringToBack()
  instance.tileLayer = layer
  for (const url of cfg.labels ?? []) {
    instance.labelLayers.push(L.tileLayer(url, { maxZoom: 20, maxNativeZoom: cfg.maxNative, className: 'nm-label-tiles' }).addTo(instance.map))
  }
  const screen = instance.screenEl
  screen.classList.remove(...LOOKS.map(l => `look-${l}`), 'is-inverted', 'nm-light', 'nm-dark')
  screen.classList.add(`look-${look}`, LIGHT_LOOKS.includes(look) ? 'nm-light' : 'nm-dark')
  if ((look === 'night' || look === 'noir') && source === 'street') screen.classList.add('is-inverted')
  if (instance.ui) NM.syncLookTiles(instance)
}

// ------------------------------------------------------------------ render

function wireToolbar (instance) {
  const contentEl = instance.contentEl
  contentEl.querySelector('[data-action="tool-pin"]')?.addEventListener('click', () => toggleDrawMode(instance, 'marker'))
  contentEl.querySelector('[data-action="tool-line"]')?.addEventListener('click', () => toggleDrawMode(instance, 'line'))
  contentEl.querySelector('[data-action="tool-area"]')?.addEventListener('click', () => toggleDrawMode(instance, 'polygon'))

  contentEl.querySelector('[data-action="draw-finish"]')?.addEventListener('click', () => finishDraw(instance))
  contentEl.querySelector('[data-action="draw-cancel"]')?.addEventListener('click', () => cancelDraw(instance))

  contentEl.querySelector('[data-action="edit-close"]')?.addEventListener('click', () => closeEditPanel(instance))
  contentEl.querySelector('[data-action="edit-cancel"]')?.addEventListener('click', () => closeEditPanel(instance))
  contentEl.querySelector('[data-action="edit-save"]')?.addEventListener('click', () => saveEditPanel(instance))
  contentEl.querySelector('[data-action="edit-delete"]')?.addEventListener('click', () => deleteFromEditPanel(instance))
  wireEditPanel(instance)

  contentEl.querySelector('[data-action="set-default-view"]')?.addEventListener('click', () => saveDefaultView(instance))

  contentEl.querySelector('[data-action="toggle-filters"]')?.addEventListener('click', () => toggleFiltersPanel(instance))
  contentEl.querySelector('[data-action="toggle-expand"]')?.addEventListener('click', () => toggleExpanded(instance))

  for (const input of contentEl.querySelectorAll('[data-filter]')) {
    input.addEventListener('change', (e) => updateFilter(instance, input.dataset.filter, e.target.checked))
  }
  contentEl.querySelector('.vtm-map-look')?.addEventListener('change', async (e) => {
    await game.settings.set(MODULE_ID, 'look', e.target.value)
  })
  contentEl.querySelector('[data-action="trail-close"]')?.addEventListener('click', () => showTrail(instance, null))
  contentEl.querySelector('[data-action="im-here"]')?.addEventListener('click', () => startPlaceMode(instance, 'here'))
  contentEl.querySelector('[data-action="pin-scene"]')?.addEventListener('click', () => startPlaceMode(instance, 'scene'))
}

function initializeMap (contentEl, context) {
  const mapEl = contentEl.querySelector('.vtm-map-canvas')
  // Zoom buttons bottom-right: top-left is the Layers/Expand buttons, which they used to sit under.
  const map = L.map(mapEl, { zoomControl: false, attributionControl: true })
  // Zoom buttons only show in the big view (CSS); on the phone you pinch or scroll like the real app.
  L.control.zoom({ position: 'bottomright' }).addTo(map)
  map.attributionControl.setPrefix(false)
  const defaultView = getDefaultView()
  map.setView([defaultView.lat, defaultView.lng], defaultView.zoom)

  const instance = {
    contentEl,
    containerEl: mapEl,
    screenEl: contentEl.querySelector('.vtm-map-screen'),
    context,
    viewer: viewerOf(context),
    map,
    tileLayer: null,
    esriFailed: false,
    labelLayers: [],
    layerGroup: L.layerGroup().addTo(map),
    peopleGroup: L.layerGroup().addTo(map),
    feedGroup: L.layerGroup().addTo(map),
    trailGroup: L.layerGroup().addTo(map),
    trailKey: context.params?.feedTrail ?? null,
    trailFitted: false,
    activeLayers: new Map(),
    allItems: new Map(),
    lastKnownItemVersions: new Map(),
    newestSeen: new Set(),
    filters: { ...DEFAULT_FILTERS, ...game.settings.get(MODULE_ID, 'filters') },
    drawMode: null,
    draftPoints: [],
    draftLayer: null,
    editingItem: null,
    editingDraft: null
  }

  // A vignette over the map (under the controls) for the noir look.
  const vignette = document.createElement('div')
  vignette.className = 'vtm-map-vignette'
  mapEl.appendChild(vignette)

  NM.initUI(instance)
  applyLook(instance)
  syncFilterCheckboxes(instance)
  checkForMapUpdates(instance)
  refreshPeople(instance)
  refreshFeed(instance)
  if (context.params?.focus) setTimeout(() => focusOn(instance, context.params.focus), 250)
  wireToolbar(instance)
  map.on('click', (e) => handleMapClick(instance, e.latlng))

  // Leaflet measures its container at construction; nudge it once the phone frame has settled.
  requestAnimationFrame(() => map.invalidateSize())
  setTimeout(() => map.invalidateSize(), 200)

  instance.onWindowResize = () => map.invalidateSize()
  window.addEventListener('resize', instance.onWindowResize)

  return instance
}

function destroyMapInstance (instance) {
  if (instance.onWindowResize) window.removeEventListener('resize', instance.onWindowResize)
  try { instance.map.remove() } catch (err) { /* container already gone */ }
}

/** 2.0 is the Maps screen for everyone (1.4.0); the old 1.0 screen stays as a per-computer fallback. */
function useV2 () {
  try { return !game.settings.get(MODULE_ID, 'classicMap') && !!window.maplibregl } catch { return !!window.maplibregl }
}

async function renderMapApp (contentEl, context) {
  if (useV2()) {
    const old = mapInstances.get(contentEl)
    if (old) { destroyMapInstance(old); mapInstances.delete(contentEl) }
    return V2.render(contentEl, context)
  }
  const existing = mapInstances.get(contentEl)
  if (existing && contentEl.contains(existing.containerEl)) {
    existing.context = context
    recheckVisibility(existing)
    if (context.params?.focus) focusOn(existing, context.params.focus)
    if (context.params?.feedTrail && context.params.feedTrail !== existing.trailKey) showTrail(existing, context.params.feedTrail)
    return
  }
  if (existing) {
    destroyMapInstance(existing)
    mapInstances.delete(contentEl)
  }

  if (typeof window.L === 'undefined') {
    contentEl.innerHTML = `<p class="vtm-phone-empty">${game.i18n.localize(`${MODULE_ID}.errors.LeafletMissing`)}</p>`
    return
  }

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/map-app.hbs`,
    { isGM: context.user.isGM, isPlayer: !context.user.isGM && !context.isNpcPhone && !!context.user.character, canPinScene: context.user.isGM && !!canvas?.scene }
  )
  contentEl.innerHTML = html
  mapInstances.set(contentEl, initializeMap(contentEl, context))
}

function liveInstances () {
  const out = []
  for (const [contentEl, instance] of [...mapInstances.entries()]) {
    if (!contentEl.isConnected || !contentEl.contains(instance.containerEl)) {
      destroyMapInstance(instance)
      mapInstances.delete(contentEl)
      continue
    }
    out.push(instance)
  }
  return out
}

// ------------------------------------------------------------- the wire

/** Lead GM: new Kindred pins go on the Chronicle Wire, so Night Desk sees them. Ids already known at ready are not news. */
const knownIds = new Set()
let wireReady = false
function wirePins () {
  if (!wireReady || !game.user.isGM || !isLeadGM()) return
  const wire = game.modules.get('vtm-chronicle-core')?.api?.wire
  for (const item of Object.values(getAllMapItems())) {
    if (knownIds.has(item.id)) continue
    knownIds.add(item.id)
    const kind = item.type === 'marker' ? kindOf(item) : null
    if (!wire?.emit || !kind || !KINDRED_KINDS.includes(kind)) continue
    const user = item.creatorUserId ? game.users.get(item.creatorUserId) : null
    if (user?.isGM) continue
    const who = item.creatorActorId ? (game.actors.get(item.creatorActorId)?.name ?? user?.name) : user?.name
    try {
      wire.emit(`map.${kind}`, {
        title: `${who ?? 'Someone'} marked ${KINDS[kind].label.toLowerCase()}: ${item.label}`,
        detail: `${VISIBILITY[visOf(item)].label}${item.description ? ` · ${item.description}` : ''}`,
        icon: KINDS[kind].icon,
        severity: kind === 'heat' ? 'warn' : 'info',
        source: MODULE_ID,
        actorId: item.creatorActorId ?? null,
        userId: item.creatorUserId ?? null,
        location: { lat: item.lat, lng: item.lng, label: item.label },
        data: { itemId: item.id, kind, vis: visOf(item), heat: item.heat ?? null }
      })
    } catch (err) { console.warn(`${MODULE_ID} | wire emit failed`, err) }
  }
}

// ------------------------------------------------------------------ host for nocturne.js

const itemColor = (item) => safeColor(item.color, item.type === 'marker' ? kindOf(item) : 'pin')
const itemIcon = (item) => item.type === 'marker' ? KINDS[kindOf(item)].icon : item.type === 'polygon' ? 'fa-solid fa-draw-polygon' : 'fa-solid fa-route'

const host = {
  MODULE_ID,
  esc,
  phone: () => phoneRef,
  withSOS,
  timeAgo,
  canSee,
  matchPins,
  itemLabel: itemLabelFor,
  itemIcon,
  itemColor,
  cityName,
  cityBox: () => cityBox(getDefaultView()),
  mapLook,
  buildPinCard: buildPopupContent,
  openEditForNew: (instance, draft, preset) => openEditPanelForNew(instance, draft, preset),
  toggleDrawMode,
  startPlaceMode,
  saveDefaultView
}

// ------------------------------------------------------------------ hooks

Hooks.once('init', () => {
  // Hidden: managed by the Layers panel's checkboxes. Client-scoped, so each player's declutter sticks for them alone.
  game.settings.register(MODULE_ID, 'filters', {
    scope: 'client',
    config: false,
    type: Object,
    default: DEFAULT_FILTERS
  })
  game.settings.register(MODULE_ID, 'look', {
    name: `${MODULE_ID}.settings.Look.Name`,
    hint: `${MODULE_ID}.settings.Look.Hint`,
    scope: 'client',
    config: true,
    type: String,
    choices: {
      day: `${MODULE_ID}.settings.Look.Day`,
      night: `${MODULE_ID}.settings.Look.Night`,
      satellite: `${MODULE_ID}.settings.Look.Satellite`,
      noir: `${MODULE_ID}.settings.Look.Noir`,
      street: `${MODULE_ID}.settings.Look.Street`
    },
    default: 'day',
    onChange: (look) => { for (const instance of liveInstances()) { applyLook(instance, look); syncFilterCheckboxes(instance) } }
  })
  // 1.0: every character's dot on every player's map (off: only those who share, like before).
  game.settings.register(MODULE_ID, 'everyoneSeen', {
    name: `${MODULE_ID}.settings.EveryoneSeen.Name`,
    hint: `${MODULE_ID}.settings.EveryoneSeen.Hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    onChange: () => { for (const instance of liveInstances()) refreshPeople(instance) }
  })
  // Recent searches, per player.
  game.settings.register(MODULE_ID, 'recent', { scope: 'client', config: false, type: Object, default: { list: [] } })
  // 2.0: the Geoapify key (exact addresses, nearby places, routes). Kept in the world, never in the code.
  game.settings.register(MODULE_ID, 'geoapifyKey', {
    name: `${MODULE_ID}.settings.GeoapifyKey.Name`,
    hint: `${MODULE_ID}.settings.GeoapifyKey.Hint`,
    scope: 'world',
    config: true,
    type: String,
    default: '',
    onChange: () => G2.reset()
  })
  // 1.4.0: 2.0 is the default. A new key, so an old "off" from the preview doesn't keep anyone on 1.0.
  game.settings.register(MODULE_ID, 'classicMap', {
    name: `${MODULE_ID}.settings.ClassicMap.Name`,
    hint: `${MODULE_ID}.settings.ClassicMap.Hint`,
    scope: 'client',
    config: true,
    type: Boolean,
    default: false,
    onChange: () => phoneRef?.refreshHomeScreens?.()
  })
  // 2.0: map type and layer switches, per person.
  // 1.5.0: SPCs on the map and people riding together (the Storyteller writes these).
  game.settings.register(MODULE_ID, 'spcs', { scope: 'world', config: false, type: Object, default: {}, onChange: () => V2.onPeopleChanged() })
  game.settings.register(MODULE_ID, 'groups', { scope: 'world', config: false, type: Array, default: [], onChange: () => V2.onPeopleChanged() })
  game.settings.register(MODULE_ID, 'prefs2', { scope: 'client', config: false, type: Object, default: {}, onChange: () => V2.onLookChanged() })
  // 1.6.0: pin colours the Storyteller picked for everyone ({ slot: '#rrggbb' }); a player's own choices live in prefs2.
  game.settings.register(MODULE_ID, 'pinColors', { scope: 'world', config: false, type: Object, default: {}, onChange: () => V2.onLookChanged() })
})

function onStoreChange (journal) {
  // 0.4.0: Nightfeed posts got (or lost) a place.
  if (journal.getFlag(FEED_ID, 'isFeedStore')) return scheduleFeedRefresh()
  if (!journal.getFlag(MODULE_ID, MAP_MARKER)) return
  for (const instance of liveInstances()) checkForMapUpdates(instance)
  V2.onItemsChanged()
  wirePins()
}

Hooks.on('updateJournalEntry', onStoreChange)
Hooks.on('createJournalEntry', onStoreChange)
Hooks.on('deleteJournalEntry', (journal) => {
  if (journal.getFlag(MODULE_ID, MAP_MARKER)) for (const instance of liveInstances()) checkForMapUpdates(instance)
})
Hooks.on('renderJournalDirectory', hideStoresFromSidebar)
Hooks.on('createUser', () => { ensureStores() })

// Coterie membership changed: coterie pins appear or go.
Hooks.on('updateActor', (actor, changes) => {
  if (actor.type !== 'group' || !changes?.system?.members) return
  for (const instance of liveInstances()) recheckVisibility(instance)
})

// Phone 0.30: people moved, started or stopped sharing.
Hooks.on('vtm-chronicle-phone.locationsChanged', () => {
  for (const [contentEl, instance] of mapInstances) if (contentEl.isConnected) refreshPeople(instance)
  V2.onPeopleChanged()
})

// 0.3.1: an SOS sent or cancelled redraws the people layer too.
Hooks.on('updateUser', (user, changes) => {
  if (v2Host) v2UserUpdate(user, changes, MODULE_ID, v2Host)
  // A trip, a blip's look or Hide/Show changed.
  if (changes?.flags?.[MODULE_ID]) V2.onPeopleChanged()
  const f = changes?.flags?.['vtm-chronicle-phone']
  if (!f || !Object.keys(f).some(k => k.includes('sos'))) return
  for (const [contentEl, instance] of mapInstances) if (contentEl.isConnected) refreshPeople(instance)
  V2.onPeopleChanged()
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone
  NM.setHost(host)
  v2Host = makeHost({
    MODULE_ID,
    esc,
    phone: () => phoneRef,
    getAllMapItems,
    getDefaultView,
    viewerOf,
    myCoteries,
    canSee,
    canEdit,
    matchPins,
    itemLabel: itemLabelFor,
    itemIcon,
    itemColor,
    visText,
    creatorName: (item, context) => getCreatorDisplay(item, resolveViewerIdentity(context)),
    timeAgo,
    cityName,
    cityBox: () => cityBox(getDefaultView()),
    peopleList: () => NM.peopleList(),
    setLocationFor: (...a) => NM.setLocationFor(...a),
    writeMapItem,
    deleteMapItemStore,
    saveDefaultViewAt,
    photoSets: getAllPhotoSets,
    writePhotoSet,
    deletePhotoSet
  })
  startTripClock(v2Host, () => V2.onPeopleChanged())
  G2.configure({
    getKey: () => { try { return game.settings.get(MODULE_ID, 'geoapifyKey') } catch { return '' } },
    problem: (why) => { if (game.user.isGM) ui.notifications.warn(`Maps: ${why}. Searches use the free services for now.`) }
  })
  ensureSOSStyle()
  ensureFeedStyle()
  if (typeof window.L === 'undefined') {
    console.error(`${MODULE_ID} | Leaflet (window.L) is missing — lib/leaflet/leaflet.js failed to load`)
  } else {
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: `modules/${MODULE_ID}/lib/leaflet/images/marker-icon-2x.png`,
      iconUrl: `modules/${MODULE_ID}/lib/leaflet/images/marker-icon.png`,
      shadowUrl: `modules/${MODULE_ID}/lib/leaflet/images/marker-shadow.png`
    })
  }

  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-map-location-dot',
    order: 50,
    color: '#7a1424',
    // Also list Maps under "Chronicle Settings" in the GM Panel: the GM moves
    // people, sets the starting view and adds places from here.
    adminAccess: true,
    render: renderMapApp
  })

  if (game.user.isGM) {
    ensureStores().then(() => {
      for (const item of Object.values(getAllMapItems())) knownIds.add(item.id)
      wireReady = true
      ui.journal?.render?.()
    }).catch(err => console.error(`${MODULE_ID} | Could not set up the map stores`, err))
  } else {
    ui.journal?.render?.()
  }

  const mod = game.modules.get(MODULE_ID)
  mod.api = {
    KINDS,
    /** Every pin/route/area the current user may see. */
    items: () => Object.values(getAllMapItems()).filter(i => canSee(i, { userId: game.user.id, isGM: game.user.isGM, coterieIds: [] })),
    /** 1.6.1, GM: remove a pin by id (the Co-Storyteller's Undo). Returns true when it was there. */
    async removePin (id) {
      if (!game.user.isGM) return false
      const item = getAllMapItems()[id]
      if (!item) return false
      await deleteMapItemStore(item)
      return true
    },
    /** GM: add a pin to the GM store, e.g. from a macro. { label, lat, lng, kind?, vis?, description?, heat?, resonance?, spcName? } */
    async addPin (spec = {}) {
      if (!game.user.isGM) return null
      const kind = KINDS[spec.kind] ? spec.kind : 'pin'
      const now = Date.now()
      return writeMapItem({
        id: foundry.utils.randomID(),
        type: 'marker',
        creatorActorId: null,
        creatorUserId: game.user.id,
        label: String(spec.label ?? KINDS[kind].label),
        description: String(spec.description ?? ''),
        address: spec.address ? String(spec.address) : null,
        kind,
        icon: KINDS[kind].icon,
        color: safeColor(spec.color, kind),
        vis: VISIBILITY[spec.vis] ? spec.vis : 'public',
        coterieId: spec.coterieId ?? null,
        heat: kind === 'heat' ? clampHeat(spec.heat ?? 2) : null,
        resonance: kind === 'feeding' ? (spec.resonance ?? null) : null,
        spcName: kind === 'seen' ? (spec.spcName ?? null) : null,
        spcActorId: kind === 'seen' ? (spec.spcActorId ?? null) : null,
        seenAt: kind === 'seen' ? now : null,
        lat: Number(spec.lat),
        lng: Number(spec.lng),
        points: null,
        createdAt: now,
        updatedAt: now
      })
    }
  }

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Maps' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})
