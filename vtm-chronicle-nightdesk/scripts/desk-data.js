// Night Desk: everything the window shows, gathered from the live world. The desk's own state (night number, notes, clocks, pinned characters) is one world setting, read and
// written as a whole. Everything else is read live from Actors and the sibling modules' APIs, never copied.

export const MODULE_ID = 'vtm-chronicle-nightdesk'
export const BEAST_ID = 'vtm-chronicle-beast'
export const LIBRARY_ID = 'vtm-chronicle-library'

export const beast = () => (game.modules.get(BEAST_ID)?.active ? game.modules.get(BEAST_ID).api ?? null : null)
const calendar = () => game.modules.get('vtm-chronicle-phone-calendar')?.api ?? null
const weather = () => game.modules.get('vtm-chronicle-phone-weather')?.api ?? null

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

export async function addClock ({ name, size = 6 }) {
  const desk = getDesk()
  desk.clocks.push({ id: foundry.utils.randomID(), name: name || 'New clock', size: Math.max(2, Math.min(12, Number(size) || 6)), filled: 0 })
  return updateDesk({ clocks: desk.clocks })
}

export async function setClock (id, patch) {
  const desk = getDesk()
  const c = desk.clocks.find(x => x.id === id)
  if (!c) return
  Object.assign(c, patch)
  c.filled = Math.max(0, Math.min(c.size, Number(c.filled) || 0))
  return updateDesk({ clocks: desk.clocks })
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

function readCard (actor, pinnedSet) {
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
    frenzy: !!s.frenzyActive,
    compulsion,
    impaired: health.impaired || willpower.impaired
  }
}

export function readRoster () {
  const pinnedSet = new Set(getDesk().pinned)
  return rosterActors().map(a => readCard(a, pinnedSet)).sort((a, b) => Number(b.kindred) - Number(a.kindred) || a.name.localeCompare(b.name))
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
    coteries
  }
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
