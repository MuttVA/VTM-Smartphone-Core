// Night Desk: everything the window shows, gathered from the live world. The desk's own state (night number, notes, clocks, pinned characters) is one world setting, read and
// written as a whole. Everything else is read live from Actors and the sibling modules' APIs, never copied.

export const MODULE_ID = 'vtm-chronicle-nightdesk'
export const BEAST_ID = 'vtm-chronicle-beast'
export const LIBRARY_ID = 'vtm-chronicle-library'

export const beast = () => (game.modules.get(BEAST_ID)?.active ? game.modules.get(BEAST_ID).api ?? null : null)
const calendar = () => game.modules.get('vtm-chronicle-phone-calendar')?.api ?? null
const weather = () => game.modules.get('vtm-chronicle-phone-weather')?.api ?? null
export const FORGE_ID = 'vtm-chronicle-forge'
export const AMBIANCE_ID = 'vtm-chronicle-ambiance'
const forge = () => (game.modules.get(FORGE_ID)?.active ? game.modules.get(FORGE_ID).api ?? null : null)
const ambiance = () => (game.modules.get(AMBIANCE_ID)?.active ? game.modules.get(AMBIANCE_ID).api ?? null : null)

/* ---------------- the GM's view of the desk (per client: compact cards, sort, filter, tab, side panel) ---------------- */

const VIEW_DEFAULTS = { compact: false, sort: 'kindred', filter: 'all', tab: 'clocks', side: true }

export function getView () {
  return { ...VIEW_DEFAULTS, ...(game.settings.get(MODULE_ID, 'view') ?? {}) }
}

export function setView (patch) {
  return game.settings.set(MODULE_ID, 'view', { ...getView(), ...patch })
}

/* ---------------- the desk's own state ---------------- */

function emptyDesk () {
  return { night: 1, notes: '', clocks: [], pinned: [] }
}

export function getDesk () {
  return foundry.utils.mergeObject(emptyDesk(), game.settings.get(MODULE_ID, 'desk') ?? {}, { inplace: false })
}

export async function updateDesk (patch) {
  const next = { ...getDesk(), ...patch }
  await game.settings.set(MODULE_ID, 'desk', next)
  return next
}

/* ---------------- progress clocks ---------------- */

export async function addClock ({ name, size = 6, heat = '' }) {
  const desk = getDesk()
  desk.clocks.push({ id: foundry.utils.randomID(), name: name || 'New clock', size: Math.max(2, Math.min(12, Number(size) || 6)), filled: 0, heat: heat || '' })
  return updateDesk({ clocks: desk.clocks })
}

/** Change a clock. A clock linked to a coterie's Heat that fills up raises that Heat by one and starts again from empty. */
export async function setClock (id, patch) {
  const desk = getDesk()
  const c = desk.clocks.find(x => x.id === id)
  if (!c) return
  const was = c.filled
  Object.assign(c, patch)
  c.filled = Math.max(0, Math.min(c.size, Number(c.filled) || 0))
  let raised = null
  if (c.heat && was < c.size && c.filled >= c.size) {
    raised = await raiseHeat(c.heat)
    if (raised) c.filled = 0
  }
  await updateDesk({ clocks: desk.clocks })
  if (raised) {
    ui.notifications.info(game.i18n.format(`${MODULE_ID}.clocks.HeatRaised`, { clock: c.name, coterie: raised.name, heat: raised.heat }))
    await ChatMessage.create({
      content: `<div class="nd-chat-clock"><strong>${esc(c.name)}</strong><span>${esc(game.i18n.format(`${MODULE_ID}.clocks.HeatRaised`, { clock: c.name, coterie: raised.name, heat: raised.heat }))}</span></div>`,
      whisper: ChatMessage.getWhisperRecipients('GM').map(u => u.id),
      speaker: { alias: game.i18n.localize(`${MODULE_ID}.WindowTitle`) }
    })
  }
}

async function raiseHeat (coterieId) {
  const api = game.coteries
  const cot = api?.getCoterie?.(coterieId)
  if (!cot || !api.updateDomain) return null
  const heat = (Number(api.getDomain(coterieId)?.heat) || 0) + 1
  await api.updateDomain(coterieId, { heat })
  return { name: cot.name, heat }
}

export const coterieChoices = () => (game.coteries?.getAllCoteries?.() ?? []).map(c => ({ id: c.id, name: c.name }))

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))

/** Show a clock to the whole table as a chat card (a picture of the face, its name and count). */
export async function postClock (id) {
  const c = getDesk().clocks.find(x => x.id === id)
  if (!c) return
  const face = clockSlices(c.size, c.filled).map(sl => `<path d="${sl.d}" class="${sl.on ? 'on' : ''}"></path>`).join('')
  return ChatMessage.create({
    content: `<div class="nd-chat-clock"><svg viewBox="0 0 60 60">${face}</svg><strong>${esc(c.name)}</strong><span>${c.filled} / ${c.size}</span></div>`,
    speaker: { alias: game.i18n.localize(`${MODULE_ID}.WindowTitle`) }
  })
}

export async function removeClock (id) {
  const desk = getDesk()
  return updateDesk({ clocks: desk.clocks.filter(c => c.id !== id) })
}

/** One SVG pie slice per segment, filled ones first, for the clock face. */
export function clockSlices (size, filled) {
  const r = 26
  const cx = 30
  const cy = 30
  const out = []
  for (let i = 0; i < size; i++) {
    const a0 = (i / size) * Math.PI * 2 - Math.PI / 2
    const a1 = ((i + 1) / size) * Math.PI * 2 - Math.PI / 2
    const x0 = (cx + r * Math.cos(a0)).toFixed(2)
    const y0 = (cy + r * Math.sin(a0)).toFixed(2)
    const x1 = (cx + r * Math.cos(a1)).toFixed(2)
    const y1 = (cy + r * Math.sin(a1)).toFixed(2)
    const large = a1 - a0 > Math.PI ? 1 : 0
    out.push({ index: i + 1, d: `M${cx},${cy} L${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} Z`, on: i < filled })
  }
  return out
}

/* ---------------- the roster ---------------- */

const isKindred = (a) => a?.type === 'vampire' || (a?.type === 'spc' && a.system?.spcType === 'vampire')

function track (max, superficial, aggravated) {
  const boxes = []
  for (let i = 0; i < max; i++) boxes.push(i < aggravated ? 'agg' : i < aggravated + superficial ? 'sup' : 'ok')
  return { boxes, impaired: max > 0 && superficial + aggravated >= max }
}

function rosterActors () {
  const desk = getDesk()
  const pinned = desk.pinned.map(uuid => fromUuidSync(uuid)).filter(a => a && a.documentName === 'Actor')
  const players = game.actors.filter(a => a.hasPlayerOwner && ['vampire', 'ghoul', 'mortal', 'hunter', 'werewolf'].includes(a.type))
  const seen = new Set()
  return [...players, ...pinned].filter(a => !seen.has(a.uuid) && seen.add(a.uuid))
}

export function rosterUuids () {
  return new Set(rosterActors().map(a => a.uuid))
}

function readCard (actor, pinnedSet, selected) {
  const s = actor.system ?? {}
  const kindred = isKindred(actor)
  const hunger = Math.max(0, Math.min(5, s.hunger?.value ?? 0))
  const humanity = Number(s.humanity?.value ?? 0) || 0
  const stains = Number(s.humanity?.stains ?? 0) || 0
  const compulsion = actor.getFlag(BEAST_ID, 'compulsion') ?? null
  const health = track(s.health?.max ?? 0, s.health?.superficial ?? 0, s.health?.aggravated ?? 0)
  const willpower = track(s.willpower?.max ?? 0, s.willpower?.superficial ?? 0, s.willpower?.aggravated ?? 0)
  const owners = game.users.filter(u => !u.isGM && actor.testUserPermission(u, 'OWNER'))
  const humanityBoxes = []
  for (let i = 1; i <= 10; i++) humanityBoxes.push(i <= humanity ? 'dot' : i > 10 - stains ? 'stain' : 'empty')
  return {
    uuid: actor.uuid,
    id: actor.id,
    name: actor.name,
    img: actor.img,
    clan: actor.items.find(i => i.type === 'clan')?.name ?? (actor.type === 'spc' ? 'SPC' : actor.type.charAt(0).toUpperCase() + actor.type.slice(1)),
    player: owners.map(u => u.name).join(', '),
    online: owners.some(u => u.active),
    pinned: pinnedSet.has(actor.uuid),
    pc: actor.hasPlayerOwner,
    selected: selected.has(actor.uuid),
    kindred,
    hungerPips: kindred ? [1, 2, 3, 4, 5].map(n => ({ n, on: n <= hunger })) : [],
    hunger,
    hungerHigh: kindred && hunger >= 4,
    humanity,
    stains,
    humanityBoxes: kindred ? humanityBoxes : [],
    bloodPotency: s.blood?.potency ?? 0,
    health,
    willpower,
    hurt: (s.health?.superficial ?? 0) + 2 * (s.health?.aggravated ?? 0) + (s.willpower?.superficial ?? 0) + 2 * (s.willpower?.aggravated ?? 0),
    frenzy: !!s.frenzyActive,
    compulsion,
    impaired: health.impaired || willpower.impaired
  }
}

const FILTERS = {
  all: () => true,
  pcs: (c) => c.pc,
  npcs: (c) => !c.pc,
  kindred: (c) => c.kindred,
  trouble: (c) => c.hungerHigh || c.frenzy || !!c.compulsion || c.impaired || c.stains > 0
}

const SORTS = {
  kindred: (a, b) => Number(b.kindred) - Number(a.kindred) || a.name.localeCompare(b.name),
  name: (a, b) => a.name.localeCompare(b.name),
  hunger: (a, b) => b.hunger - a.hunger || a.name.localeCompare(b.name),
  hurt: (a, b) => b.hurt - a.hurt || a.name.localeCompare(b.name)
}

/** The cards, filtered and sorted as the GM's view asks. `all` is every card before the filter, for the counts on the filter chips. */
export function readRoster ({ filter = 'all', sort = 'kindred', selected = new Set() } = {}) {
  const pinnedSet = new Set(getDesk().pinned)
  const all = rosterActors().map(a => readCard(a, pinnedSet, selected))
  const counts = Object.fromEntries(Object.entries(FILTERS).map(([k, f]) => [k, all.filter(f).length]))
  const cards = all.filter(FILTERS[filter] ?? FILTERS.all).sort(SORTS[sort] ?? SORTS.kindred)
  return { cards, counts, total: all.length }
}

/* ---------------- damage: V5 tracks (Superficial fills empty boxes; on a full track each new point turns a Superficial box Aggravated) ---------------- */

export function damageTrack ({ max = 0, superficial = 0, aggravated = 0 }, kind, n = 1) {
  let sup = superficial
  let agg = aggravated
  for (let i = 0; i < n; i++) {
    if (sup + agg < max) { if (kind === 'agg') agg++; else sup++ } else if (sup > 0) { sup--; agg++ }
  }
  return { superficial: sup, aggravated: Math.min(agg, max) }
}

/** trackKey 'health' | 'willpower'; kind 'sup' | 'agg'; n > 0 hurts, n < 0 heals that kind. */
export async function changeTrack (actor, trackKey, kind, n) {
  const t = actor.system?.[trackKey]
  if (!t) return
  const next = n > 0
    ? damageTrack(t, kind, n)
    : { superficial: kind === 'sup' ? Math.max(0, (t.superficial ?? 0) + n) : t.superficial ?? 0, aggravated: kind === 'agg' ? Math.max(0, (t.aggravated ?? 0) + n) : t.aggravated ?? 0 }
  if (next.superficial === t.superficial && next.aggravated === t.aggravated) return
  return actor.update({ [`system.${trackKey}.superficial`]: next.superficial, [`system.${trackKey}.aggravated`]: next.aggravated })
}

/** wod5e's own pool dialog for this character (Attribute + Skill, difficulty, modifiers): the same entry point Battle Mode uses. Falls back to the sheet. */
export function openRoll (actor) {
  const roll = globalThis.WOD5E?.api?.RollFromDataset
  if (!roll) return actor.sheet?.render(true)
  return roll({ dataset: { selectDialog: true }, actor })
}

/** Show a picture to every player (Foundry's own image popout share). */
export function showImage (img, title) {
  if (!img) return
  const Popout = foundry.applications?.apps?.ImagePopout ?? globalThis.ImagePopout
  if (!Popout) return
  try {
    const pop = new Popout({ src: img, window: { title } })
    if (typeof pop.shareImage === 'function') return pop.shareImage()
  } catch { /* the older constructor signature */ }
  const pop = new Popout(img, { title, shareable: true })
  return pop.shareImage?.()
}

export async function pin (uuid) {
  const desk = getDesk()
  if (!desk.pinned.includes(uuid)) desk.pinned.push(uuid)
  return updateDesk({ pinned: desk.pinned })
}

export async function unpin (uuid) {
  const desk = getDesk()
  return updateDesk({ pinned: desk.pinned.filter(u => u !== uuid) })
}

/* ---------------- the night bar ---------------- */

export function readNight () {
  const desk = getDesk()
  const cal = calendar()
  const wx = weather()
  let date = null
  let time = null
  try {
    const d = cal?.getCurrentDate?.()
    if (d) { date = cal.formatDateFull(d); time = cal.formatTime(d) }
  } catch (err) { console.warn(`${MODULE_ID} | calendar read failed`, err) }
  let wxDisplay = null
  try { wxDisplay = wx?.getWeatherDisplay?.() ?? null } catch (err) { console.warn(`${MODULE_ID} | weather read failed`, err) }
  const coteries = (game.coteries?.getAllCoteries?.() ?? []).map(c => {
    const heat = Number(game.coteries.getDomain(c.id)?.heat) || 0
    return { id: c.id, name: c.name, heat, heatPips: [1, 2, 3, 4, 5].map(n => ({ on: n <= heat })) }
  })
  return {
    chronicle: game.modules.get('vtm-chronicle-core')?.api?.getChronicleName?.() || game.world.title,
    night: desk.night,
    date,
    time,
    hasCalendar: !!cal,
    weather: wxDisplay ? { icon: wxDisplay.icon, temp: wxDisplay.temp, condition: wxDisplay.condition } : null,
    conditions: wx?.CONDITIONS ? wx.CONDITIONS.map(c => ({ key: c.key, label: c.label, active: c.key === wx.getWeatherState?.()?.condition })) : [],
    coteries,
    moods: readMoods()
  }
}

/** Nudge the weather: { condition } or { tempBy: ±n }. */
export async function changeWeather ({ condition, tempBy } = {}) {
  const wx = weather()
  if (!wx?.setWeatherState) return
  const cur = wx.getWeatherState?.() ?? {}
  const patch = {}
  if (condition) patch.condition = condition
  if (tempBy) patch.temp = (Number(cur.temp) || 0) + tempBy
  return wx.setWeatherState(patch)
}

/** Move the chronicle clock: 'm10' | 'm30' | 'h1'. */
export function stepTime (step) {
  const cal = calendar()
  if (!cal) return
  if (step === 'm10') return cal.advanceSeconds?.(600)
  if (step === 'm30') return cal.advanceSeconds?.(1800)
  if (step === 'h1') return cal.advanceTime?.('hour', 1)
}

/* ---------------- Ambiance moods ---------------- */

function readMoods () {
  const amb = ambiance()
  if (!amb?.getPresets) return null
  let current = null
  try { current = game.settings.get(AMBIANCE_ID, 'currentMood') } catch { /* older Ambiance */ }
  return amb.getPresets().map(p => ({ id: p.id, name: p.name, icon: p.icon || 'fa-solid fa-music', color: p.color || '', active: p.id === current }))
}

export const playMood = (id) => ambiance()?.triggerMood?.(id)
export const silenceMood = () => ambiance()?.silence?.()

/* ---------------- Who's here: the scene, and the Forge's Cast and Register ---------------- */

const REGISTER_MARKER = 'isRegister'
const findRegister = () => game.journal?.find(j => j.getFlag(FORGE_ID, REGISTER_MARKER))

// the Register's own standing names, -3 to +3 (Forge register.js STANDING)
const STANDING = ['Hunted', 'Hostile', 'Cold', 'Unknown', 'Noticed', 'Trusted', 'Sworn']

/**
 * Everything the Who's here tab shows. `place` narrows the Cast to one place ('' = the scene's people only).
 * Reads the Forge's Cast through its api and the Register's records straight from the Register journal's flags, read-only.
 */
export function readCast ({ place = '', selectedUuids = new Set() } = {}) {
  const onDesk = rosterUuids()
  const tokens = globalThis.canvas?.scene?.tokens?.contents ?? []
  const seen = new Set()
  const scene = []
  for (const t of tokens) {
    const a = t.actor
    if (!a || seen.has(a.uuid)) continue
    seen.add(a.uuid)
    scene.push({ uuid: a.uuid, name: t.name || a.name, img: a.img, onDesk: onDesk.has(a.uuid), hidden: t.hidden })
  }
  scene.sort((a, b) => Number(a.onDesk) - Number(b.onDesk) || a.name.localeCompare(b.name))

  const f = forge()
  let cast = []
  try { cast = typeof f?.cast === 'function' ? f.cast() : [] } catch (err) { console.warn(`${MODULE_ID} | Forge cast read failed`, err) }
  const places = [...new Set(cast.map(c => c.place).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const atPlace = place
    ? cast.filter(c => !c.pc && c.place === place).map(c => {
      const a = game.actors.get(c.id)
      return { uuid: a?.uuid ?? '', name: c.name, img: a?.img ?? '', what: c.what, stance: c.stance, note: c.note, onDesk: a ? onDesk.has(a.uuid) : false }
    }).filter(c => c.uuid)
    : []

  const reg = findRegister()
  const threads = (reg?.getFlag(FORGE_ID, 'threads') ?? [])
    .filter(t => (t.status ?? 'open') === 'open')
    .sort((a, b) => (Number(b.updated) || Number(b.at) || 0) - (Number(a.updated) || Number(a.at) || 0))
    .map(t => ({ title: t.title || 'Untitled thread', detail: t.detail || '', ties: (t.ties ?? []).join(', ') }))
  const boons = (reg?.getFlag(FORGE_ID, 'boons') ?? [])
    .filter(b => !b.status || b.status === 'owed' || b.status === 'called')
    .map(b => ({ debtor: b.debtor, creditor: b.creditor, level: b.level || 'Minor', what: b.what || '', called: b.status === 'called' }))
  const orgs = (reg?.pages?.contents ?? [])
    .map(p => ({ page: p, org: p.getFlag(FORGE_ID, 'org') }))
    .filter(x => x.org)
    .map(({ page, org }) => {
      const size = Number(org.clock?.size) || 0
      const filled = Math.max(0, Math.min(size, Number(org.clock?.filled) || 0))
      const standing = Math.max(-3, Math.min(3, Number(org.standing) || 0))
      return {
        name: org.name || page.name,
        uuid: page.uuid,
        standing,
        standingLabel: STANDING[standing + 3],
        tone: standing > 0 ? 'good' : standing < 0 ? 'bad' : '',
        clockLabel: org.clock?.label || '',
        pips: size && org.clock?.label ? Array.from({ length: size }, (_, i) => ({ on: i < filled })) : [],
        atPlace: !!place && (org.places ?? []).includes(place)
      }
    })
    .sort((a, b) => Number(b.atPlace) - Number(a.atPlace) || a.name.localeCompare(b.name))

  return { scene, hasForge: !!f, places: places.map(name => ({ name, active: name === place })), place, atPlace, hasRegister: !!reg, threads, boons, orgs, registerUuid: reg?.uuid ?? '' }
}

/* ---------------- the night log ---------------- */

const LOG_ICONS = {
  hunger: 'fa-droplet', messy: 'fa-burst', bestial: 'fa-paw', compulsion: 'fa-brain', frenzy: 'fa-fire', calm: 'fa-wind',
  stain: 'fa-hand-holding-droplet', remorse: 'fa-scale-balanced', degeneration: 'fa-heart-crack', night: 'fa-moon'
}

export function readLog () {
  const log = beast()?.getLog?.() ?? []
  return log.map(e => ({
    ...e,
    icon: LOG_ICONS[e.kind] ?? 'fa-circle',
    when: new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }))
}

/** Counts of tonight's log by kind, for the dawn summary card. */
export function summarizeLog () {
  const counts = {}
  for (const e of beast()?.getLog?.() ?? []) counts[e.kind] = (counts[e.kind] ?? 0) + 1
  return counts
}

/* ---------------- the library search ---------------- */

const indexCache = new Map()

const DOC_ICONS = { Item: 'fa-suitcase', Actor: 'fa-user', JournalEntry: 'fa-book-open', RollTable: 'fa-table-list', Macro: 'fa-code', Scene: 'fa-map', Adventure: 'fa-treasure-chest' }

/** Which packs a scope covers: 'library' is the Chronicle Library module's packs, 'all' every compendium in the world. */
export function packsFor (scope) {
  const all = [...game.packs]
  if (scope === 'all') return all
  return all.filter(p => p.metadata.packageName === LIBRARY_ID || p.metadata.id?.startsWith(`${LIBRARY_ID}.`))
}

export const hasLibrary = () => !!game.modules.get(LIBRARY_ID)?.active

async function indexOf (pack) {
  if (indexCache.has(pack.collection)) return indexCache.get(pack.collection)
  const idx = await pack.getIndex({ fields: ['type', 'folder'] })
  const folders = new Map((pack.folders ?? []).map(f => [f.id, f]))
  const pathOf = (fid) => {
    const parts = []
    let f = folders.get(fid)
    while (f && parts.length < 6) { parts.unshift(f.name); f = f.folder ? folders.get(f.folder.id ?? f.folder) : null }
    return parts.join(' › ')
  }
  const rows = [...idx].map(e => ({
    uuid: e.uuid ?? `Compendium.${pack.collection}.${pack.documentName}.${e._id}`,
    name: e.name,
    lower: e.name.toLowerCase(),
    type: e.type ?? '',
    doc: pack.documentName,
    pack: pack.metadata.label,
    path: e.folder ? pathOf(e.folder) : '',
    icon: DOC_ICONS[pack.documentName] ?? 'fa-file'
  }))
  indexCache.set(pack.collection, rows)
  return rows
}

/** Every word must appear in the name (or the folder path, for words like "Celerity"); names that start with the query sort first. */
export async function search (query, { scope = 'library', limit = 80 } = {}) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const packs = packsFor(scope)
  const lists = await Promise.all(packs.map(p => indexOf(p).catch(() => [])))
  const q = words.join(' ')
  const hits = []
  for (const rows of lists) {
    for (const r of rows) {
      const hay = `${r.lower} ${r.path.toLowerCase()}`
      if (words.every(w => hay.includes(w))) hits.push(r)
    }
  }
  hits.sort((a, b) => Number(b.lower.startsWith(q)) - Number(a.lower.startsWith(q)) || Number(b.lower.includes(q)) - Number(a.lower.includes(q)) || a.name.localeCompare(b.name))
  return hits.slice(0, limit)
}

export const clearIndexCache = () => indexCache.clear()
