/**
 * VtM Chronicle Suite — Phone: Maps
 *
 * A live, shared map for the Chronicle phone — anyone can drop pins and
 * draw labeled routes/territories that sync instantly to every connected
 * client, the same shared-JournalEntry pattern Messages/Calls/Calendar
 * already use. Runs on Leaflet (vendored locally, see lib/leaflet/) over
 * free OpenStreetMap tiles — no API key, unlike Google Maps.
 *
 * Each client's own Leaflet map keeps its own pan/zoom entirely
 * independent — live sync only ever touches the data layer (pins/routes/
 * areas), incrementally adding/updating/removing individual map items, so
 * one player's edit never yanks another player's view out from under them.
 */

const MODULE_ID = 'vtm-chronicle-phone-map'
const MAP_MARKER = 'isMapStore'
const DEFAULT_COLOR = '#8a2a3a'
// Las Vegas, matching vtm-chronicle-phone-weather's own default location — a GM can immediately overwrite this via "Set Current View as Default".
const DEFAULT_VIEW = { lat: 36.1699, lng: -115.1398, zoom: 12 }
const MARKER_ICONS = new Set([
  'fa-solid fa-location-dot', 'fa-solid fa-house', 'fa-solid fa-building',
  'fa-solid fa-martini-glass', 'fa-solid fa-car', 'fa-solid fa-eye',
  'fa-solid fa-triangle-exclamation', 'fa-solid fa-skull'
])
const SAFE_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/
const DEFAULT_FILTERS = { marker: true, line: true, polygon: true, onlyMine: false, people: true, feed: true }
let phoneRef = null

/** contentEl -> live map instance state, so a live-sync update or a re-render of the same screen can find the already-running Leaflet map instead of tearing it down and rebuilding it (which would lose the viewer's own pan/zoom). */
const mapInstances = new Map()

// ------------------------------------------------------------------ store

function findMapJournal () {
  return game.journal.find(j => j.getFlag(MODULE_ID, MAP_MARKER))
}

async function ensureMapJournal () {
  const existing = findMapJournal()
  if (existing) return existing
  if (!game.user.isGM) return null

  const journal = await JournalEntry.create({
    name: 'Chronicle Map',
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
    flags: { [MODULE_ID]: { [MAP_MARKER]: true, items: {}, defaultView: DEFAULT_VIEW } }
  })
  console.log(`${MODULE_ID} | Created the shared map journal`)
  return journal
}

function getAllMapItems () {
  return findMapJournal()?.getFlag(MODULE_ID, 'items') ?? {}
}

function getDefaultView () {
  return findMapJournal()?.getFlag(MODULE_ID, 'defaultView') ?? DEFAULT_VIEW
}

async function writeMapItem (item) {
  const journal = await ensureMapJournal()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return null
  }
  await journal.update({ [`flags.${MODULE_ID}.items.${item.id}`]: item })
  return item
}

async function deleteMapItemStore (itemId) {
  const journal = findMapJournal()
  if (!journal) return
  await journal.update({ [`flags.${MODULE_ID}.items.-=${itemId}`]: null })
}

async function saveDefaultView (instance) {
  const journal = await ensureMapJournal()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return
  }
  const center = instance.map.getCenter()
  await journal.update({ [`flags.${MODULE_ID}.defaultView`]: { lat: center.lat, lng: center.lng, zoom: instance.map.getZoom() } })
  ui.notifications.info(game.i18n.localize(`${MODULE_ID}.DefaultViewSaved`))
}

// --------------------------------------------------------------- identity

/** A player's own assigned character; null for the GM's own main phone (which isn't "speaking as" anyone) or a player with no character yet. GM-authored items are allowed with a null creatorActorId — the GM doesn't need to be "acting as" a character to annotate the map. */
function resolveMyActorId (context) {
  return context.actor?.id ?? null
}

/** Whose Contacts nicknames a creator's name should be shown through — normally the viewing player's own account, but an NPC Phone should see through that NPC's own Contacts instead. */
function resolveViewerIdentity (context) {
  return context.isNpcPhone ? context.actor : context.user
}

function getCreatorDisplay (actorId, identity) {
  if (!actorId) return game.i18n.localize(`${MODULE_ID}.UnknownCreator`)
  const actor = game.actors.get(actorId)
  const contactsApi = game.modules.get('vtm-chronicle-phone-contacts')?.api
  const override = contactsApi?.getContactOverride?.(actorId, identity)
  const selfNickname = contactsApi?.getSelfNickname?.(actorId)
  return override?.name || selfNickname || actor?.name || game.i18n.localize(`${MODULE_ID}.UnknownCreator`)
}

function canEditItem (item, myActorId, context) {
  return context.user.isGM || (!!myActorId && item.creatorActorId === myActorId)
}

function typeLabelFor (type) {
  if (type === 'marker') return game.i18n.localize(`${MODULE_ID}.PinType`)
  if (type === 'polygon') return game.i18n.localize(`${MODULE_ID}.AreaType`)
  return game.i18n.localize(`${MODULE_ID}.RouteType`)
}

function safeColor (color) {
  return SAFE_COLOR_PATTERN.test(color ?? '') ? color : DEFAULT_COLOR
}

function safeIcon (icon) {
  return MARKER_ICONS.has(icon) ? icon : 'fa-solid fa-location-dot'
}

// -------------------------------------------------------------- geocoding

let lastGeocodeAt = 0

/** OpenStreetMap's free Nominatim search — no API key, courtesy-throttled to Nominatim's own 1 req/sec usage policy. */
async function geocodeSearch (query) {
  const wait = Math.max(0, 1000 - (Date.now() - lastGeocodeAt))
  if (wait) await new Promise(resolve => setTimeout(resolve, wait))
  lastGeocodeAt = Date.now()
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(query)}`
    const res = await fetch(url)
    return res.ok ? await res.json() : []
  } catch (err) {
    console.warn(`${MODULE_ID} | Geocode search failed`, err)
    return []
  }
}

// -------------------------------------------------------------- layers

function buildPinIcon (item) {
  const color = safeColor(item.color)
  const icon = safeIcon(item.icon)
  return L.divIcon({
    className: 'vtm-map-pin',
    html: `<div class="vtm-map-pin-dot" style="background:${color}"><i class="${icon}"></i></div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -16]
  })
}

/** Builds the popup shown when tapping an existing item, as a real DOM element (not an HTML string) so free-text label/description/creator name never need manual escaping and button clicks can just be wired directly. */
function buildPopupContent (instance, item) {
  const identity = resolveViewerIdentity(instance.context)
  const creatorName = getCreatorDisplay(item.creatorActorId, identity)
  const myActorId = resolveMyActorId(instance.context)
  const canEdit = canEditItem(item, myActorId, instance.context)
  const typeLabel = typeLabelFor(item.type)

  const wrapper = document.createElement('div')
  wrapper.className = 'vtm-map-popup'

  const title = document.createElement('div')
  title.className = 'vtm-map-popup-title'
  title.textContent = item.label || typeLabel
  wrapper.appendChild(title)

  if (item.description) {
    const desc = document.createElement('div')
    desc.className = 'vtm-map-popup-desc'
    desc.textContent = item.description
    wrapper.appendChild(desc)
  }

  const meta = document.createElement('div')
  meta.className = 'vtm-map-popup-meta'
  meta.textContent = `${typeLabel} · ${creatorName}`
  wrapper.appendChild(meta)

  if (canEdit) {
    const actions = document.createElement('div')
    actions.className = 'vtm-map-popup-actions'

    const editBtn = document.createElement('button')
    editBtn.type = 'button'
    editBtn.textContent = 'Edit'
    editBtn.addEventListener('click', () => {
      instance.map.closePopup()
      openEditPanelForExisting(instance, item)
    })

    const deleteBtn = document.createElement('button')
    deleteBtn.type = 'button'
    deleteBtn.textContent = 'Delete'
    deleteBtn.addEventListener('click', async () => {
      if (!confirm(game.i18n.format(`${MODULE_ID}.ConfirmDelete`, { type: typeLabel.toLowerCase() }))) return
      instance.map.closePopup()
      await deleteMapItemStore(item.id)
    })

    actions.append(editBtn, deleteBtn)
    wrapper.appendChild(actions)
  }

  return wrapper
}

function buildLayerForItem (instance, item) {
  const color = safeColor(item.color)
  let layer
  if (item.type === 'marker') {
    layer = L.marker([item.lat, item.lng], { icon: buildPinIcon(item) })
  } else if (item.type === 'polygon') {
    layer = L.polygon((item.points ?? []).map(p => [p.lat, p.lng]), { color, weight: 3, fillOpacity: 0.25 })
  } else {
    layer = L.polyline((item.points ?? []).map(p => [p.lat, p.lng]), { color, weight: 4 })
  }
  layer.bindPopup(() => buildPopupContent(instance, item))
  return layer
}

function shouldShowItem (instance, item) {
  if (!instance.filters[item.type]) return false
  if (instance.filters.onlyMine) {
    const myActorId = resolveMyActorId(instance.context)
    if (item.creatorActorId !== myActorId) return false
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

/** Re-evaluates one item's layer against the current filters and (if it changed) redraws it — used both when the item's own data changes and when the filters themselves change. */
function refreshItemLayer (instance, item) {
  removeItemLayer(instance, item.id)
  if (shouldShowItem(instance, item)) addItemLayer(instance, item)
}

/** Re-applies the current filters to every already-known item, without touching the journal — a purely local, instant redraw. */
function applyFilters (instance) {
  for (const item of instance.allItems.values()) refreshItemLayer(instance, item)
}

/**
 * Diffs the store's items against what this instance last saw (by
 * updatedAt) and adds/updates/removes only the layers that actually
 * changed — never touches instance.map's own view, so a sync update never
 * disturbs this viewer's own pan/zoom. Doubles as the initial population
 * on first load, since every item counts as "new" against an empty
 * lastKnownItemVersions map. instance.allItems tracks the full known set
 * regardless of filters, so toggling a filter later can redraw from it
 * without needing to re-read the journal.
 */
function checkForMapUpdates (instance) {
  const items = getAllMapItems()
  const seenIds = new Set()

  for (const item of Object.values(items)) {
    seenIds.add(item.id)
    const prevVersion = instance.lastKnownItemVersions.get(item.id)
    instance.lastKnownItemVersions.set(item.id, item.updatedAt)
    instance.allItems.set(item.id, item)
    if (prevVersion === item.updatedAt) continue
    refreshItemLayer(instance, item)
  }

  for (const itemId of [...instance.lastKnownItemVersions.keys()]) {
    if (!seenIds.has(itemId)) {
      instance.allItems.delete(itemId)
      removeItemLayer(instance, itemId)
      instance.lastKnownItemVersions.delete(itemId)
    }
  }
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

function personIcon (person) {
  if (person.sos) {
    return L.divIcon({
      className: 'vtm-map-person vtm-map-sos',
      html: `<div class="vtm-map-sos-ring"></div><div class="vtm-map-person-face">${person.img ? `<img src="${foundry.utils.escapeHTML?.(person.img) ?? person.img}" alt="">` : '<span>!</span>'}</div><div class="vtm-map-person-name">SOS · ${foundry.utils.escapeHTML?.(person.name) ?? person.name}</div>`,
      iconSize: [44, 56],
      iconAnchor: [22, 22]
    })
  }
  const face = person.img
    ? `<img src="${foundry.utils.escapeHTML?.(person.img) ?? person.img}" alt="">`
    : `<span>${(person.name || '?').charAt(0).toUpperCase()}</span>`
  return L.divIcon({
    className: `vtm-map-person ${person.mine ? 'is-mine' : ''}`,
    html: `<div class="vtm-map-person-face">${face}</div><div class="vtm-map-person-name">${foundry.utils.escapeHTML?.(person.name) ?? person.name}</div>`,
    iconSize: [44, 56],
    iconAnchor: [22, 22]
  })
}

function timeAgo (at) {
  if (!at) return ''
  const mins = Math.round((Date.now() - at) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`
}

/** Redraw everyone this viewer may see: shared locations, your own, and (GM) every phone that isn't off grid. */
function refreshPeople (instance) {
  if (!instance.peopleGroup) return
  instance.peopleGroup.clearLayers()
  if (!instance.filters.people || !phoneRef?.visibleLocations) return
  for (const person of withSOS(phoneRef.visibleLocations(game.user))) {
    const marker = L.marker([person.lat, person.lng], { icon: personIcon(person), zIndexOffset: person.sos ? 2000 : 1000 })
    const note = person.sos ? '<br><strong style="color:#ff3b30">Sent an SOS.</strong>' : person.mine && !person.sharing ? '<br><em>Only you can see this (plus the GM).</em>' : ''
    marker.bindPopup(`<strong>${foundry.utils.escapeHTML?.(person.name) ?? person.name}</strong><br>${foundry.utils.escapeHTML?.(person.label || '') ?? ''}<br><small>${person.source === 'scene' ? 'From the scene' : 'Checked in'} ${timeAgo(person.at)}</small>${note}`)
    marker.addTo(instance.peopleGroup)
  }
  syncPeopleButtons(instance)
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

function syncPeopleButtons (instance) {
  const sharing = !!phoneRef?.isSharingLocation?.(game.user)
  const btn = instance.contentEl.querySelector('[data-action="toggle-share"]')
  btn?.classList.toggle('is-active', sharing)
  if (btn) btn.title = sharing ? 'Sharing your location (tap to stop)' : 'Share your location with the table'
}

function focusOn (instance, focus) {
  if (!focus || !Number.isFinite(focus.lat) || !Number.isFinite(focus.lng)) return
  instance.map.setView([focus.lat, focus.lng], Math.max(instance.map.getZoom(), 15))
  L.popup().setLatLng([focus.lat, focus.lng]).setContent(foundry.utils.escapeHTML?.(focus.label || 'Here') ?? 'Here').openOn(instance.map)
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
  if (!instance.drawMode) return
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

function showEditPanel (instance, values, isExisting) {
  const panel = instance.contentEl.querySelector('.vtm-map-edit-panel')
  if (!panel) return
  panel.querySelector('.vtm-map-edit-title').textContent = `${isExisting ? 'Edit' : 'New'} ${typeLabelFor(values.type)}`
  panel.querySelector('.vtm-map-edit-label').value = values.label ?? ''
  panel.querySelector('.vtm-map-edit-description').value = values.description ?? ''
  panel.querySelector('.vtm-map-edit-color').value = safeColor(values.color)
  const iconSelect = panel.querySelector('.vtm-map-edit-icon')
  iconSelect.value = safeIcon(values.icon)
  iconSelect.closest('.vtm-map-edit-row').style.display = values.type === 'marker' ? '' : 'none'
  panel.querySelector('.vtm-map-edit-delete').classList.toggle('hidden', !isExisting)
  panel.classList.remove('hidden')
  panel.querySelector('.vtm-map-edit-label').focus()
}

function openEditPanelForNew (instance, draft) {
  instance.editingItem = null
  instance.editingDraft = draft
  showEditPanel(instance, { type: draft.type, label: '', description: '', color: DEFAULT_COLOR, icon: 'fa-solid fa-location-dot' }, false)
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

async function saveEditPanel (instance) {
  const panel = instance.contentEl.querySelector('.vtm-map-edit-panel')
  const label = panel.querySelector('.vtm-map-edit-label').value.trim()
  if (!label) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.errors.NoLabel`))
    return
  }
  const description = panel.querySelector('.vtm-map-edit-description').value.trim()
  const color = panel.querySelector('.vtm-map-edit-color').value
  const icon = panel.querySelector('.vtm-map-edit-icon').value
  const myActorId = resolveMyActorId(instance.context)

  if (instance.editingItem) {
    await writeMapItem({ ...instance.editingItem, label, description, color, icon, updatedAt: Date.now() })
  } else if (instance.editingDraft) {
    const draft = instance.editingDraft
    const now = Date.now()
    await writeMapItem({
      id: foundry.utils.randomID(),
      type: draft.type,
      creatorActorId: myActorId,
      creatorUserId: game.user.id,
      label,
      description,
      color,
      icon: draft.type === 'marker' ? icon : null,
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
  if (!instance.editingItem) return
  const typeLabel = typeLabelFor(instance.editingItem.type)
  if (!confirm(game.i18n.format(`${MODULE_ID}.ConfirmDelete`, { type: typeLabel.toLowerCase() }))) return
  await deleteMapItemStore(instance.editingItem.id)
  closeEditPanel(instance)
}

// ----------------------------------------------------------------- search

function toggleSearchBar (contentEl) {
  const bar = contentEl.querySelector('.vtm-map-search-bar')
  if (!bar) return
  bar.classList.toggle('hidden')
  if (!bar.classList.contains('hidden')) contentEl.querySelector('.vtm-map-search-input')?.focus()
}

function renderSearchResults (resultsEl, results, instance) {
  resultsEl.innerHTML = ''
  if (!results.length) {
    const empty = document.createElement('p')
    empty.className = 'vtm-phone-empty'
    empty.textContent = 'No results found.'
    resultsEl.appendChild(empty)
    return
  }
  for (const result of results) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'vtm-map-search-result'
    button.textContent = result.display_name
    button.addEventListener('click', () => {
      instance.map.setView([Number(result.lat), Number(result.lon)], 15)
      resultsEl.innerHTML = ''
      instance.contentEl.querySelector('.vtm-map-search-input').value = ''
      toggleSearchBar(instance.contentEl)
    })
    resultsEl.appendChild(button)
  }
}

function wireSearch (instance) {
  const contentEl = instance.contentEl
  const input = contentEl.querySelector('.vtm-map-search-input')
  const resultsEl = contentEl.querySelector('.vtm-map-search-results')

  contentEl.querySelector('[data-action="search-close"]')?.addEventListener('click', () => {
    toggleSearchBar(contentEl)
    resultsEl.innerHTML = ''
    input.value = ''
  })

  let searchTimeout = null
  input?.addEventListener('input', () => {
    clearTimeout(searchTimeout)
    const query = input.value.trim()
    if (!query) {
      resultsEl.innerHTML = ''
      return
    }
    searchTimeout = setTimeout(async () => {
      const results = await geocodeSearch(query)
      renderSearchResults(resultsEl, results, instance)
    }, 500)
  })
}

// ----------------------------------------------------------- view controls

/** The filter checkboxes are static markup rendered before instance.filters is known (it loads from a per-client setting, not the template context) — sync their checked state to whatever was actually loaded once, at init. */
function syncFilterCheckboxes (instance) {
  const contentEl = instance.contentEl
  const selectorByKey = { marker: '.vtm-map-filter-marker', line: '.vtm-map-filter-line', polygon: '.vtm-map-filter-polygon', onlyMine: '.vtm-map-filter-mine', people: '.vtm-map-filter-people', feed: '.vtm-map-filter-feed' }
  for (const [key, selector] of Object.entries(selectorByKey)) {
    const input = contentEl.querySelector(selector)
    if (input) input.checked = !!instance.filters[key]
  }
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
  applyFilters(instance)
}

/**
 * Escapes the map out of the phone's own ~270px-wide frame into a much
 * bigger, wider, position:fixed overlay — a "landscape" focus mode for
 * players who want to actually see the map instead of a postage stamp of
 * it. Pure CSS class toggle, no DOM reparenting, so the same Leaflet
 * instance just keeps running in place; Leaflet just needs telling its
 * container's size changed.
 */
function toggleExpanded (instance) {
  const isExpanded = instance.screenEl.classList.toggle('is-expanded')
  const btn = instance.contentEl.querySelector('[data-action="toggle-expand"]')
  btn?.classList.toggle('is-active', isExpanded)
  const icon = btn?.querySelector('i')
  if (icon) icon.className = isExpanded ? 'fa-solid fa-compress' : 'fa-solid fa-expand'
  requestAnimationFrame(() => instance.map.invalidateSize())
  setTimeout(() => instance.map.invalidateSize(), 260)
}

// ------------------------------------------------------------------ render

function wireToolbar (instance) {
  const contentEl = instance.contentEl
  contentEl.querySelector('[data-action="tool-pin"]')?.addEventListener('click', () => toggleDrawMode(instance, 'marker'))
  contentEl.querySelector('[data-action="tool-line"]')?.addEventListener('click', () => toggleDrawMode(instance, 'line'))
  contentEl.querySelector('[data-action="tool-area"]')?.addEventListener('click', () => toggleDrawMode(instance, 'polygon'))
  contentEl.querySelector('[data-action="tool-search"]')?.addEventListener('click', () => toggleSearchBar(contentEl))

  contentEl.querySelector('[data-action="draw-finish"]')?.addEventListener('click', () => finishDraw(instance))
  contentEl.querySelector('[data-action="draw-cancel"]')?.addEventListener('click', () => cancelDraw(instance))

  contentEl.querySelector('[data-action="edit-close"]')?.addEventListener('click', () => closeEditPanel(instance))
  contentEl.querySelector('[data-action="edit-cancel"]')?.addEventListener('click', () => closeEditPanel(instance))
  contentEl.querySelector('[data-action="edit-save"]')?.addEventListener('click', () => saveEditPanel(instance))
  contentEl.querySelector('[data-action="edit-delete"]')?.addEventListener('click', () => deleteFromEditPanel(instance))

  contentEl.querySelector('[data-action="set-default-view"]')?.addEventListener('click', () => saveDefaultView(instance))

  contentEl.querySelector('[data-action="toggle-filters"]')?.addEventListener('click', () => toggleFiltersPanel(instance))
  contentEl.querySelector('[data-action="toggle-expand"]')?.addEventListener('click', () => toggleExpanded(instance))

  contentEl.querySelector('.vtm-map-filter-marker')?.addEventListener('change', (e) => updateFilter(instance, 'marker', e.target.checked))
  contentEl.querySelector('.vtm-map-filter-line')?.addEventListener('change', (e) => updateFilter(instance, 'line', e.target.checked))
  contentEl.querySelector('.vtm-map-filter-polygon')?.addEventListener('change', (e) => updateFilter(instance, 'polygon', e.target.checked))
  contentEl.querySelector('.vtm-map-filter-mine')?.addEventListener('change', (e) => updateFilter(instance, 'onlyMine', e.target.checked))
  contentEl.querySelector('.vtm-map-filter-people')?.addEventListener('change', (e) => { updateFilter(instance, 'people', e.target.checked); refreshPeople(instance) })
  contentEl.querySelector('.vtm-map-filter-feed')?.addEventListener('change', (e) => { updateFilter(instance, 'feed', e.target.checked); refreshFeed(instance) })
  contentEl.querySelector('[data-action="trail-close"]')?.addEventListener('click', () => showTrail(instance, null))
  contentEl.querySelector('[data-action="im-here"]')?.addEventListener('click', () => startPlaceMode(instance, 'here'))
  contentEl.querySelector('[data-action="pin-scene"]')?.addEventListener('click', () => startPlaceMode(instance, 'scene'))
  contentEl.querySelector('[data-action="toggle-share"]')?.addEventListener('click', async () => {
    await phoneRef?.setSharingLocation?.(!phoneRef?.isSharingLocation?.(game.user))
    syncPeopleButtons(instance)
  })
}

function initializeMap (contentEl, context) {
  const mapEl = contentEl.querySelector('.vtm-map-canvas')
  const map = L.map(mapEl, { zoomControl: true, attributionControl: true })
  const defaultView = getDefaultView()
  map.setView([defaultView.lat, defaultView.lng], defaultView.zoom)

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    maxZoom: 19,
    subdomains: 'abc'
  }).addTo(map)

  const instance = {
    contentEl,
    containerEl: mapEl,
    screenEl: contentEl.querySelector('.vtm-map-screen'),
    context,
    map,
    layerGroup: L.layerGroup().addTo(map),
    peopleGroup: L.layerGroup().addTo(map),
    feedGroup: L.layerGroup().addTo(map),
    trailGroup: L.layerGroup().addTo(map),
    trailKey: context.params?.feedTrail ?? null,
    trailFitted: false,
    activeLayers: new Map(),
    allItems: new Map(),
    lastKnownItemVersions: new Map(),
    filters: { ...DEFAULT_FILTERS, ...game.settings.get(MODULE_ID, 'filters') },
    drawMode: null,
    draftPoints: [],
    draftLayer: null,
    editingItem: null,
    editingDraft: null
  }

  syncFilterCheckboxes(instance)
  checkForMapUpdates(instance)
  refreshPeople(instance)
  refreshFeed(instance)
  if (context.params?.focus) setTimeout(() => focusOn(instance, context.params.focus), 250)
  wireToolbar(instance)
  wireSearch(instance)
  map.on('click', (e) => handleMapClick(instance, e.latlng))

  // Leaflet measures its container's size at construction time — if the
  // phone frame's own layout hasn't fully settled yet in this same paint
  // (a well-known Leaflet gotcha), tiles can come out wrong-sized or gray
  // until something nudges it. A couple of delayed invalidateSize() calls
  // (one for "next frame", one for "definitely settled by now") fix that
  // without needing to know exactly when the frame finished laying out.
  requestAnimationFrame(() => map.invalidateSize())
  setTimeout(() => map.invalidateSize(), 200)

  // The phone frame itself resizes with the browser window — keep the map
  // in sync. Removed again in destroyMapInstance() so this doesn't pile up
  // a fresh listener every time the app is reopened.
  instance.onWindowResize = () => map.invalidateSize()
  window.addEventListener('resize', instance.onWindowResize)

  return instance
}

function destroyMapInstance (instance) {
  if (instance.onWindowResize) window.removeEventListener('resize', instance.onWindowResize)
  try { instance.map.remove() } catch (err) { /* container already gone */ }
}

async function renderMapApp (contentEl, context) {
  const existing = mapInstances.get(contentEl)
  if (existing && contentEl.contains(existing.containerEl)) {
    existing.context = context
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

// ------------------------------------------------------------------ hooks

Hooks.once('init', () => {
  // Hidden — managed by the Layers panel's checkboxes, not a settings menu. Client-scoped so each player's own declutter preference sticks across sessions without affecting anyone else's view.
  game.settings.register(MODULE_ID, 'filters', {
    scope: 'client',
    config: false,
    type: Object,
    default: DEFAULT_FILTERS
  })
})

Hooks.on('updateJournalEntry', (journal) => {
  // 0.4.0: Nightfeed posts got (or lost) a place.
  if (journal.getFlag(FEED_ID, 'isFeedStore')) return scheduleFeedRefresh()
  if (!journal.getFlag(MODULE_ID, MAP_MARKER)) return
  for (const [contentEl, instance] of [...mapInstances.entries()]) {
    if (!contentEl.isConnected || !contentEl.contains(instance.containerEl)) {
      destroyMapInstance(instance)
      mapInstances.delete(contentEl)
      continue
    }
    checkForMapUpdates(instance)
  }
})

// Phone 0.30: people moved, started or stopped sharing.
Hooks.on('vtm-chronicle-phone.locationsChanged', () => {
  for (const [contentEl, instance] of mapInstances) if (contentEl.isConnected) refreshPeople(instance)
})

// 0.3.1: an SOS sent or cancelled redraws the people layer too.
Hooks.on('updateUser', (user, changes) => {
  const f = changes?.flags?.['vtm-chronicle-phone']
  if (!f || !Object.keys(f).some(k => k.includes('sos'))) return
  for (const [contentEl, instance] of mapInstances) if (contentEl.isConnected) refreshPeople(instance)
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone
  ensureSOSStyle()
  ensureFeedStyle()
  if (typeof window.L === 'undefined') {
    console.error(`${MODULE_ID} | Leaflet (window.L) is missing — lib/leaflet/leaflet.js failed to load`)
  } else {
    // Explicit rather than relying on Leaflet's own CSS-based path-guessing (fragile by Leaflet's own admission).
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
    color: '#4a8f5c',
    render: renderMapApp
  })

  if (game.user.isGM) ensureMapJournal()

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Maps' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})
