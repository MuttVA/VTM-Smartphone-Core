// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

// Night Desk: everything the window shows, gathered from the live world. The desk's own state (night number, notes, clocks, pinned characters) is one world setting, read and
// written as a whole. Everything else is read live from Actors and the sibling modules' APIs, never copied.

export const MODULE_ID = 'vtm-chronicle-nightdesk'
export const BEAST_ID = 'vtm-chronicle-beast'
export const LIBRARY_ID = 'vtm-chronicle-library'

export const beast = () => (game.modules.get(BEAST_ID)?.active ? game.modules.get(BEAST_ID).api ?? null : null)
const calendar = () => game.modules.get('vtm-chronicle-phone-calendar')?.api ?? null
const weather = () => game.modules.get('vtm-chronicle-phone-weather')?.api ?? null
export const FORGE_ID = 'vtm-chronicle-forge'
const forge = () => (game.modules.get(FORGE_ID)?.active ? game.modules.get(FORGE_ID).api ?? null : null)
export const FEED_ID = 'vtm-chronicle-phone-feed'
export const PHONE_ID = 'vtm-chronicle-phone'
const feed = () => (game.modules.get(FEED_ID)?.active ? game.modules.get(FEED_ID).api ?? null : null)
export const phone = () => (game.modules.get(PHONE_ID)?.active ? game.modules.get(PHONE_ID).api ?? null : null)
/** Core 0.4.0's Chronicle Wire, or null on an older Core. */
export const wire = () => game.modules.get('vtm-chronicle-core')?.api?.wire ?? null
export const links = () => game.modules.get('vtm-chronicle-core')?.api?.links ?? null
export const BANK_ID = 'vtm-chronicle-phone-bank'
/** Phone: Bank 0.1.4's api (summary, openAccount), or null. */
export const bank = () => (game.modules.get(BANK_ID)?.active ? game.modules.get(BANK_ID).api ?? null : null)

/** The money line on a card: Resources dots, cash, strain and anything waiting on the Storyteller. */
function readMoney (actor) {
  const b = bank()
  if (!b?.summary) return null
  let m = null
  try { m = b.summary(actor) } catch { return null }
  // only characters who have money worth showing: an account, or Resources on the sheet
  if (!m || (!m.hasAccount && !m.dots)) return null
  return {
    ...m,
    dotPips: [1, 2, 3, 4, 5].map(n => ({ on: n <= m.dots })),
    ledger: m.style === 'ledger',
    title: [m.tier, m.strain ? `strain ${m.strain}` : '', m.frozen ? 'restricted' : ''].filter(Boolean).join(' · ')
  }
}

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
  return { night: 1, notes: '', clocks: [], pinned: [], duskAt: 0 }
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
  const players = chronicleActors().filter(a => a.hasPlayerOwner && ['vampire', 'ghoul', 'mortal', 'hunter', 'werewolf'].includes(a.type))
  const seen = new Set()
  return [...players, ...pinned].filter(a => !seen.has(a.uuid) && seen.add(a.uuid))
}

/** One card, for a popped-out card window (null if the Actor is gone). */
export function readOne (uuid) {
  const actor = fromUuidSync(uuid)
  if (!actor || actor.documentName !== 'Actor') return null
  return readCard(actor, new Set(getDesk().pinned), new Set())
}

/* ---------------- Quick NPC: one line to the Forge, a statted SPC pinned to the desk ---------------- */

const QUICK_TYPES = { mortal: 'mortal', human: 'mortal', ghoul: 'ghoul', vampire: 'vampire', kindred: 'vampire', lick: 'vampire', hunter: 'hunter', werewolf: 'werewolf', garou: 'werewolf' }
const QUICK_TIERS = { minor: 'minor', weak: 'minor', mook: 'minor', competent: 'competent', tough: 'competent', dangerous: 'dangerous', veteran: 'dangerous', elite: 'elite', elder: 'elite' }
const QUICK_STANCES = { hostile: 'enemy', enemy: 'enemy', rival: 'rival', wary: 'wary', suspicious: 'wary', neutral: 'neutral', friendly: 'friendly', ally: 'ally', allied: 'ally' }

/**
 * "bouncer, ghoul, hostile" → { request: 'bouncer', spcType: 'ghoul', tier: '', stance: 'enemy' }.
 * Comma-separated; any part that is exactly a type, tier or stance word is read as that, the rest is the description.
 * "elder" means the Elite tier; "x3" or "3x" makes that many copies.
 */
export function parseQuickNpc (text) {
  const out = { request: '', spcType: '', tier: '', stance: '', qty: 1 }
  const rest = []
  for (const raw of String(text ?? '').split(',')) {
    const part = raw.trim()
    const key = part.toLowerCase()
    if (!part) continue
    const n = key.match(/^(?:x\s*(\d+)|(\d+)\s*x)$/)
    if (n) { out.qty = Math.max(1, Math.min(10, Number(n[1] || n[2]))); continue }
    if (!out.spcType && QUICK_TYPES[key]) { out.spcType = QUICK_TYPES[key]; continue }
    if (!out.tier && QUICK_TIERS[key]) { out.tier = QUICK_TIERS[key]; continue }
    if (!out.stance && QUICK_STANCES[key]) { out.stance = QUICK_STANCES[key]; continue }
    rest.push(part)
  }
  out.request = rest.join(', ')
  // a bare "ghoul, hostile" still says something: let the type stand in for the description
  if (!out.request) out.request = [out.tier, out.stance === 'enemy' ? 'hostile' : out.stance, out.spcType].filter(Boolean).join(' ')
  return out
}

/** Can the Forge build one right now? '' when it can, else why not. */
export function quickNpcBlocker () {
  const f = game.modules.get(FORGE_ID)
  if (!f?.active) return 'NoForge'
  if (typeof f.api?.quickSpc !== 'function') return 'OldForge'
  if (!f.api.isConfigured?.()) return 'NoConnection'
  return ''
}

/** Build the SPC through the Forge and pin it (and any copies) to the desk. Returns the Actors made. */
export async function quickNpc (text) {
  const q = parseQuickNpc(text)
  if (!q.request) return []
  const api = game.modules.get(FORGE_ID).api
  const { actor, copies = [] } = await api.quickSpc({ request: q.request, spcType: q.spcType, tier: q.tier, stance: q.stance, qty: q.qty }) ?? {}
  if (!actor) return []
  const made = [actor, ...copies]
  const desk = getDesk()
  for (const a of made) if (!desk.pinned.includes(a.uuid)) desk.pinned.push(a.uuid)
  await updateDesk({ pinned: desk.pinned })
  return made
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
  const p = phone()
  // the phone's SOS and Find My, for the player whose character this is (0.3.0)
  const phoneUser = owners.find(u => u.character?.id === actor.id) ?? null
  const sos = phoneUser ? phoneUser.getFlag(PHONE_ID, 'sos') ?? null : null
  const sharing = !!(phoneUser && phoneUser.getFlag(PHONE_ID, 'shareLocation'))
  let where = null
  try { where = phoneUser && p?.getLocation ? p.getLocation(phoneUser) : null } catch { where = null }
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
    impaired: health.impaired || willpower.impaired,
    sos: sos && Date.now() - (Number(sos.at) || 0) < 60 * 60 * 1000 ? { where: sos.location?.label || '', hasPin: !!sos.location } : null,
    sharing,
    whereLabel: where?.label || '',
    hasWhere: !!where,
    money: readMoney(actor)
  }
}

const FILTERS = {
  all: () => true,
  pcs: (c) => c.pc,
  npcs: (c) => !c.pc,
  kindred: (c) => c.kindred,
  trouble: (c) => !!c.sos || c.hungerHigh || c.frenzy || !!c.compulsion || c.impaired || c.stains > 0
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
    // the command bar shows the hottest coterie; the rest are in its panel
    heatTop: coteries.length ? [...coteries].sort((a, b) => b.heat - a.heat)[0] : null,
    heatMore: Math.max(0, coteries.length - 1),
    masquerade: readMasquerade()
  }
}

/** Nightfeed's city-wide Masquerade Heat (0-5), or null without Nightfeed. */
function readMasquerade () {
  const f = feed()
  if (!f?.getHeat) return null
  let heat
  try { heat = f.getHeat() } catch { return null }
  const level = Math.max(0, Math.min(5, Number(heat?.level) || 0))
  return {
    level,
    tier: game.i18n.localize(`${FEED_ID}.Heat.Tier${level}`),
    note: heat?.note ?? '',
    pips: [1, 2, 3, 4, 5].map(n => ({ on: n <= level })),
    hot: level >= 4
  }
}

/** Raise or lower Nightfeed's Masquerade Heat by one. */
export async function changeMasquerade (by) {
  const f = feed()
  if (!f?.getHeat || !f.setHeat) return
  const level = Math.max(0, Math.min(5, (Number(f.getHeat()?.level) || 0) + by))
  return f.setHeat({ level })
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

/* ---------------- the city: Core's Chronicle Wire (0.3.0) ---------------- */

const CITY_FILTERS = {
  all: null,
  phone: ['phone.'],
  feed: ['feed.'],
  beast: ['beast.'],
  money: ['bank.', 'links.spree', 'links.watched', 'links.dealPaid'],
  heat: ['feed.heat', 'coterie.heat', 'feed.breach', 'feed.exposure', 'links.spree', 'links.watched', 'links.seen'],
  music: ['music.']
}
export const CITY_FILTER_IDS = Object.keys(CITY_FILTERS)

/** Tonight's wire events (since Dusk, or the last 100 if the night hasn't been started), for the City tab. */
export function readCity ({ filter = 'all' } = {}) {
  const w = wire()
  if (!w) return { hasWire: false, events: [] }
  const since = getDesk().duskAt || 0
  const events = w.recent({ since, types: CITY_FILTERS[filter] ?? null, limit: 100 }).map(e => {
    const actor = e.actorId ? game.actors.get(e.actorId) : null
    return {
      ...e,
      img: actor?.img ?? '',
      actorUuid: actor?.uuid ?? '',
      when: new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      hasPin: !!e.location,
      lat: e.location?.lat ?? '',
      lng: e.location?.lng ?? '',
      place: e.location?.label ?? '',
      // Suite links (Core 0.5): one-click buttons a wire event offers, e.g. "A stranger posts about it"
      actions: (Array.isArray(e.data?.actions) ? e.data.actions : []).map(a => ({ ...a, done: !!links()?.isDone?.(e.id, a.id) }))
    }
  })
  return { hasWire: true, events, hasMap: !!phone()?.openMapAt }
}

/** Open the GM's phone on Maps at a spot. */
export function openMap (location) {
  return phone()?.openMapAt?.(location)
}

const esc2 = (v) => String(v ?? '').replace(/[<>]/g, '')

/**
 * A plain-text recap of the night: the desk's notes, the city's events, the Beast's big moments and the
 * clocks. It is what Dawn saves to the Chronicle History, and what the AI turns into prose when the Forge
 * is set up.
 */
export function buildRecapFacts () {
  const desk = getDesk()
  const since = desk.duskAt || 0
  const lines = []
  const night = readNight()
  lines.push(`Night ${desk.night}${night.date ? ` (${night.date})` : ''} in ${night.chronicle}.`)
  if (desk.notes?.trim()) lines.push('', "Storyteller's notes:", desk.notes.trim())
  const events = (wire()?.recent({ since, limit: 200 }) ?? []).slice().reverse()
    .filter(e => !['night.dusk', 'night.dawn', 'phone.sharing', 'music.track', 'battle.hit'].includes(e.type))
  if (events.length) {
    lines.push('', 'What happened in the city tonight, in order:')
    for (const e of events) {
      const t = new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      lines.push(`- ${t} ${esc2(e.title)}${e.detail ? `: ${esc2(e.detail)}` : ''}`)
    }
  }
  const moneyOn = (() => { try { return game.settings.get('vtm-chronicle-core', 'link.dawnMoney') !== false } catch { return true } })()
  const money = moneyOn ? moneyFacts(events) : ''
  if (money) lines.push('', money)
  const beastLog = (beast()?.getLog?.() ?? []).filter(e => (Number(e.at) || 0) >= since && !['night'].includes(e.kind)).slice().reverse()
  if (beastLog.length && !wire()) {
    lines.push('', 'The Beast tonight:')
    for (const e of beastLog) lines.push(`- ${e.actorName || '?'}: ${e.title || e.kind}`)
  }
  const counts = summarizeLog()
  const tallies = Object.entries(counts).filter(([k]) => k !== 'night').map(([k, n]) => `${k} ${n}`)
  if (tallies.length) lines.push('', `Beast tally: ${tallies.join(', ')}.`)
  const clocks = desk.clocks.filter(c => c.filled > 0)
  if (clocks.length) lines.push('', 'Clocks:', ...clocks.map(c => `- ${c.name}: ${c.filled}/${c.size}`))
  const heat = night.coteries.map(c => `${c.name} ${c.heat}`)
  if (night.masquerade) heat.unshift(`Masquerade ${night.masquerade.level} (${night.masquerade.tier})`)
  if (heat.length) lines.push('', `Heat at dawn: ${heat.join(', ')}.`)
  return lines.join('\n')
}

const usd = n => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`

/**
 * The night's money in one line, from the wire's bank events (Suite links: money in the Dawn recap).
 * Pure: takes wire events, returns '' when no money moved.
 */
export function moneyFacts (events = []) {
  let card = 0; let cash = 0; let deposits = 0; let made = 0; let failed = 0; let lost = 0
  let heatFrom = null; let heatTo = null
  for (const e of events) {
    const amount = Number(e.data?.amount) || 0
    if (e.type === 'bank.purchase') { if (e.data?.cash) cash += amount; else card += amount }
    else if (e.type === 'bank.deposit') deposits += amount
    else if (e.type === 'bank.resourcesRoll') { if (e.severity === 'good') made++; else failed++ }
    else if (e.type === 'bank.resourcesLost') lost++
    else if (e.type === 'feed.heat' && Number.isFinite(Number(e.data?.level))) {
      if (heatFrom === null) heatFrom = Number(e.data?.was) || 0
      heatTo = Number(e.data.level)
    }
  }
  const parts = []
  if (card) parts.push(`${usd(card)} spent on cards`)
  if (cash) parts.push(`${usd(cash)} in cash`)
  if (deposits) parts.push(`${usd(deposits)} paid in`)
  if (made || failed) parts.push(`Resources rolls ${made} made, ${failed} failed`)
  if (lost) parts.push(`${lost} Resources dot${lost === 1 ? '' : 's'} lost`)
  if (!parts.length) return ''
  if (heatFrom !== null && heatTo !== heatFrom) parts.push(`Masquerade Heat ${heatFrom} to ${heatTo}`)
  return `Money tonight: ${parts.join('; ')}.`
}

const forgeApi = () => forge()
export const forgeCanWrite = () => { try { return !!forge()?.ask && forge().isConfigured?.() !== false } catch { return false } }
export const forgeCanSave = () => typeof forge()?.addRecap === 'function'

/** The AI turns the night's facts into a short recap, in the chronicle's voice. */
export async function writeRecap (facts) {
  const f = forgeApi()
  const prompt = `Write a recap of tonight's session of a Vampire: the Masquerade chronicle for the Storyteller's records, from the facts below.
Write 2 to 4 short paragraphs of past-tense prose, then a line "Loose ends:" with a short bullet list of what is unresolved.
Use only the facts given and the chronicle's own context; do not invent new events. Plain text, no headings.

FACTS
${facts}`
  return String(await f.ask(prompt, { json: false, temperature: 0.5, withMemory: true, timeout: 120000, area: 'nightdesk.dawn' }) ?? '').trim()
}

const RECAP_MARKER = 'isRecapJournal'

/** Save the recap: the Forge's Chronicle History when it can take it, else a GM-only "Night Desk recaps" journal. Returns where it went. */
export async function saveRecap (title, text) {
  const f = forge()
  if (typeof f?.addRecap === 'function') {
    await f.addRecap({ title, text, source: MODULE_ID })
    return 'forge'
  }
  let j = game.journal.find(x => x.getFlag(MODULE_ID, RECAP_MARKER))
  if (!j) j = await JournalEntry.create({ name: 'Night Desk recaps (GM only)', ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { [MODULE_ID]: { [RECAP_MARKER]: true } } })
  const md = CONST.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2
  const same = j.pages.find(p => p.name === title)
  if (same) await same.update({ text: { format: md, markdown: text, content: '' } })
  else await j.createEmbeddedDocuments('JournalEntryPage', [{ name: title, type: 'text', sort: Date.now(), text: { format: md, markdown: text, content: '' } }])
  return 'journal'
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

/* ---------------- 0.5.0: unread counts on the side tabs ---------------- */

/** How many City events and Tonight log entries arrived after the GM last looked at each tab. `seen` = { city: ms, log: ms }. */
export function unreadCounts (seen = {}) {
  const dusk = getDesk().duskAt || 0
  let city = 0
  let cityAlert = false
  try {
    const evs = wire()?.recent({ since: Math.max(dusk, Number(seen.city) || 0), limit: 200 }) ?? []
    // songs changing don't count toward the badge; a venue change does
    const fresh = evs.filter(e => (Number(e.at) || 0) > (Number(seen.city) || 0) && e.type !== 'music.track')
    city = fresh.length
    cityAlert = fresh.some(e => e.severity === 'danger')
  } catch { city = 0 }
  const log = (beast()?.getLog?.() ?? []).filter(e => (Number(e.at) || 0) > (Number(seen.log) || 0) && e.kind !== 'night')
  return {
    city: { n: city, alert: cityAlert },
    log: { n: log.length, alert: log.some(e => ['frenzy', 'bestial', 'messy'].includes(e.kind)) }
  }
}
