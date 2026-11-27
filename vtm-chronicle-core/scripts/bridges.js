/**
 * Chronicle Wire bridges: turn what the suite's modules already save into wire events, so the phone,
 * Nightfeed, the Beast and Coteries feed the wire without any change of their own.
 *
 * Every bridge runs on the lead GM's client only (one event per thing that happens, however many
 * GMs are connected) and starts from a snapshot taken at ready, so a reload never replays the past.
 * A bridge whose module isn't active does nothing.
 *
 * Also here: the Heat link. An exposure post or a breach about a character raises the Heat of that
 * character's coterie by one (world setting `exposureHeat`, on by default).
 */

import { emit, isLeadGM } from './wire.js'

const SUITE_ID = 'vtm-chronicle-core'
const PHONE_ID = 'vtm-chronicle-phone'
const FEED_ID = 'vtm-chronicle-phone-feed'
const BEAST_ID = 'vtm-chronicle-beast'
const COTERIES_ID = 'vtm-chronicle-coteries'
const HEAT_MAX = 5

const active = id => !!game.modules.get(id)?.active
const L = (key, data) => (data ? game.i18n.format(`${SUITE_ID}.wire.${key}`, data) : game.i18n.localize(`${SUITE_ID}.wire.${key}`))
const snip = (text, n = 90) => {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim()
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}
const who = user => user?.character?.name || user?.name || '?'

/* ---------------- the phone: SOS, location sharing, check-ins (user flags) ---------------- */

const phoneSeen = new Map()

function phoneSnap (user) {
  const f = key => user.getFlag?.(PHONE_ID, key)
  return { sos: f('sos')?.id ?? null, sharing: !!f('shareLocation'), hereAt: Number(f('here')?.at) || 0 }
}

function onUserUpdate (user) {
  if (!isLeadGM() || user.isGM) return
  const was = phoneSeen.get(user.id) ?? { sos: null, sharing: false, hereAt: 0 }
  const now = phoneSnap(user)
  phoneSeen.set(user.id, now)
  const actorId = user.character?.id ?? null
  if (now.sos && now.sos !== was.sos) {
    const sos = user.getFlag(PHONE_ID, 'sos')
    emit('phone.sos', {
      title: L('Sos', { name: sos?.name || who(user) }),
      detail: sos?.location?.label || (sos?.location ? L('SosPinned') : L('SosNoLocation')),
      severity: 'danger', source: PHONE_ID, actorId, userId: user.id, location: sos?.location ?? null, data: { sosId: now.sos }
    })
  } else if (!now.sos && was.sos) {
    emit('phone.sosCancelled', { title: L('SosCancelled', { name: who(user) }), severity: 'good', source: PHONE_ID, actorId, userId: user.id })
  }
  if (now.sharing !== was.sharing) {
    const loc = user.getFlag(PHONE_ID, 'here') ?? null
    emit('phone.sharing', { title: L(now.sharing ? 'SharingOn' : 'SharingOff', { name: who(user) }), source: PHONE_ID, actorId, userId: user.id, location: now.sharing ? loc : null, data: { sharing: now.sharing } })
  }
  if (now.hereAt && now.hereAt !== was.hereAt) {
    const here = user.getFlag(PHONE_ID, 'here')
    emit('phone.checkIn', { title: L('CheckIn', { name: who(user), place: here?.label || L('Somewhere') }), source: PHONE_ID, actorId, userId: user.id, location: here })
  }
}

function installPhone () {
  if (!active(PHONE_ID)) return
  for (const user of game.users) phoneSeen.set(user.id, phoneSnap(user))
  Hooks.on('updateUser', onUserUpdate)
}

/* ---------------- Nightfeed: Masquerade Heat, breaches, exposure posts, breaking news ---------------- */

let feedHeat = null
const postSeen = new Map()
let feedTimer = null

const feedApi = () => (active(FEED_ID) ? game.modules.get(FEED_ID)?.api ?? null : null)
const postAuthor = p => p.authorActorId ? (game.actors.get(p.authorActorId)?.name ?? p.authorName ?? '?') : p.persona?.name || '?'
const postSnap = p => ({ breach: !!p.breach, exposure: !!p.exposure })

function feedPosts () {
  try { return feedApi()?.getPosts?.() ?? [] } catch { return [] }
}

function diffPosts () {
  if (!isLeadGM()) return
  for (const p of feedPosts()) {
    const was = postSeen.get(p.id)
    postSeen.set(p.id, postSnap(p))
    if (p.breach && !was?.breach) {
      const actorId = p.authorActorId ?? null
      emit('feed.breach', { title: L('Breach', { name: postAuthor(p) }), detail: snip(p.text), severity: 'danger', source: FEED_ID, actorId, data: { postId: p.id } })
      heatLink(actorId, L('BreachWhy'))
    }
    if (p.exposure && !was?.exposure) {
      const target = String(p.exposure.target ?? '')
      const actorId = target && !target.startsWith('p_') ? target : null
      const name = actorId ? game.actors.get(actorId)?.name ?? '?' : target.replace(/^p_/, '@')
      emit('feed.exposure', { title: L('Exposure', { name, poster: p.persona?.handle ? `@${p.persona.handle}` : postAuthor(p) }), detail: snip(p.text), severity: 'warn', source: FEED_ID, actorId, data: { postId: p.id, kind: p.exposure.type } })
      heatLink(actorId, L('ExposureWhy'))
    }
    if (!was && p.kind === 'news') {
      emit('feed.news', { title: L('News', { name: postAuthor(p) }), detail: snip(p.text), source: FEED_ID, data: { postId: p.id } })
    }
  }
}

function onFeedSetting (setting) {
  if (setting?.key !== `${FEED_ID}.heat` || !isLeadGM()) return
  let heat
  try { heat = game.settings.get(FEED_ID, 'heat') } catch { return }
  const level = Math.max(0, Math.min(HEAT_MAX, Math.round(Number(heat?.level) || 0)))
  if (feedHeat !== null && level !== feedHeat) {
    const tier = game.i18n.localize(`${FEED_ID}.Heat.Tier${level}`)
    emit('feed.heat', {
      title: L(level > feedHeat ? 'HeatUp' : 'HeatDown', { level, tier }),
      detail: String(heat?.note ?? ''),
      severity: level > feedHeat ? (level >= 4 ? 'danger' : 'warn') : 'good',
      source: FEED_ID,
      data: { level, was: feedHeat }
    })
  }
  feedHeat = level
}

function installFeed () {
  if (!active(FEED_ID)) return
  // Nightfeed sets its api when the phone is ready, which can be after Core's ready
  const prime = () => {
    for (const p of feedPosts()) postSeen.set(p.id, postSnap(p))
    try { feedHeat = Math.round(Number(game.settings.get(FEED_ID, 'heat')?.level) || 0) } catch { feedHeat = 0 }
  }
  prime()
  if (!feedApi()) Hooks.once('vtm-chronicle-phone.ready', () => setTimeout(prime, 0))
  const onStore = (journal) => {
    if (!journal.getFlag?.(FEED_ID, 'isFeedStore')) return
    clearTimeout(feedTimer)
    feedTimer = setTimeout(diffPosts, 400)
  }
  Hooks.on('updateJournalEntry', onStore)
  Hooks.on('createJournalEntry', onStore)
  Hooks.on('updateSetting', onFeedSetting)
  Hooks.on('createSetting', onFeedSetting)
}

/* ---------------- the Beast: the night log's big moments ---------------- */

const BEAST_KINDS = ['frenzy', 'messy', 'bestial', 'compulsion', 'degeneration']
let beastLast = 0

function onBeastSetting (setting) {
  if (setting?.key !== `${BEAST_ID}.nightLog` || !isLeadGM()) return
  let log
  try { log = game.settings.get(BEAST_ID, 'nightLog') ?? [] } catch { return }
  const fresh = log.filter(e => Number(e.at) > beastLast).reverse()
  beastLast = Math.max(beastLast, ...log.map(e => Number(e.at) || 0))
  for (const e of fresh) {
    if (!BEAST_KINDS.includes(e.kind)) continue
    emit(`beast.${e.kind}`, {
      title: `${e.actorName || '?'}: ${e.title || e.kind}`,
      severity: ['frenzy', 'degeneration'].includes(e.kind) ? 'danger' : 'warn',
      source: BEAST_ID,
      actorId: e.actorId ?? null
    })
  }
}

function installBeast () {
  if (!active(BEAST_ID)) return
  try { beastLast = Math.max(0, ...(game.settings.get(BEAST_ID, 'nightLog') ?? []).map(e => Number(e.at) || 0)) } catch { beastLast = Date.now() }
  Hooks.on('updateSetting', onBeastSetting)
  Hooks.on('createSetting', onBeastSetting)
}

/* ---------------- Coteries: Heat ---------------- */

const coterieHeat = new Map()
const heatOf = id => Number(game.coteries?.getDomain?.(id)?.heat) || 0

function onActorUpdate (actor) {
  if (!isLeadGM() || !game.coteries?.getCoterie?.(actor.id)) return
  const heat = heatOf(actor.id)
  const was = coterieHeat.get(actor.id) ?? heat
  coterieHeat.set(actor.id, heat)
  if (heat === was) return
  emit('coterie.heat', {
    title: L(heat > was ? 'CoterieHeatUp' : 'CoterieHeatDown', { name: actor.name, heat }),
    severity: heat > was ? (heat >= 4 ? 'danger' : 'warn') : 'good',
    source: COTERIES_ID,
    data: { coterieId: actor.id, heat, was }
  })
}

function installCoteries () {
  if (!active(COTERIES_ID) || !game.coteries?.getAllCoteries) return
  for (const c of game.coteries.getAllCoteries()) coterieHeat.set(c.id, heatOf(c.id))
  Hooks.on('updateActor', onActorUpdate)
}

/* ---------------- the Heat link ---------------- */

async function heatLink (actorId, why) {
  if (!actorId || !isLeadGM()) return
  try { if (!game.settings.get(SUITE_ID, 'exposureHeat')) return } catch { return }
  await raiseCoterieHeat(actorId, why)
}

/**
 * Raise the Heat of this character's coterie by one (max 5) and toast the GM. Used by the Heat link here
 * and by the suite links (links.js). Returns { name, heat } of the coterie, or null when nothing changed.
 */
export async function raiseCoterieHeat (actorId, why) {
  if (!actorId || !isLeadGM()) return null
  const api = game.coteries
  const actor = game.actors.get(actorId)
  const cot = actor && api?.getActorCoterie?.(actor)
  if (!cot || !api.updateDomain) return null
  const heat = heatOf(cot.id)
  if (heat >= HEAT_MAX) return null
  await api.updateDomain(cot.id, { heat: heat + 1 })
  game.modules.get(SUITE_ID)?.api?.ui?.toast?.(L('HeatLinked', { name: cot.name, heat: heat + 1, why }), { title: actor.name, tone: 'warn', icon: 'fa-solid fa-temperature-arrow-up' })
  return { name: cot.name, heat: heat + 1 }
}

export function installBridges () {
  for (const fn of [installPhone, installFeed, installBeast, installCoteries]) {
    try { fn() } catch (err) { console.error(`${SUITE_ID} | a wire bridge failed to start`, err) }
  }
}
