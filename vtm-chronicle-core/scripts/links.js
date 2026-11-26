/**
 * Suite links: the suite's apps reacting to each other through the Chronicle Wire.
 *
 * Every link listens on the wire (or diffs data another module already saves) on the lead GM's client,
 * and acts only through each module's public api, so no module has to know about another. Each link
 * has its own world setting, all of them under Core's settings as "Suite link: ...".
 *
 *   spree        traceable card spending in one night past a limit: Masquerade Heat +1, a gossip post
 *   watched      at Masquerade Heat 4+, a large bank move raises the spender's coterie Heat (once a night)
 *                and the bank sends them an "unusual activity" notice
 *   dealPay      a Nightfeed brand deal that has been posted pays its fee into the poster's bank account
 *   seen         a frenzy, Messy Critical or Bestial Failure within an hour of a phone check-in offers the
 *                Storyteller a one-click "a stranger posts about it" on Night Desk's City tab
 *   jukebox      the Jukebox's venue and track changes go on the wire (Night Desk City tab, Dawn recap)
 *   dawnMoney    Night Desk's Dawn recap gets a money line (read by Night Desk itself)
 *
 * Night state (spree tallies, who has been flagged, which actions are done, which deals are paid) is
 * one world setting, `linksState`, reset at Dusk and Dawn from Night Desk.
 *
 * Wire events can carry `data.actions: [{ id, label, icon }]`; Night Desk shows them as buttons and
 * calls api.links.run(eventId, actionId). Any GM can run one; it is marked done for every screen.
 */

import { emit, on, recent, isLeadGM } from './wire.js'
import { raiseCoterieHeat } from './bridges.js'

const SUITE_ID = 'vtm-chronicle-core'
const FEED_ID = 'vtm-chronicle-phone-feed'
const BANK_ID = 'vtm-chronicle-phone-bank'
const PHONE_ID = 'vtm-chronicle-phone'
const JUKEBOX_ID = 'vtm-chronicle-ambiance'
const HEAT_MAX = 5
const HOUR = 60 * 60 * 1000
const NIGHT_MAX = 14 * HOUR // a tally older than this belongs to an earlier night, even without Night Desk

export const LINKS = ['spree', 'watched', 'dealPay', 'seen', 'jukebox', 'dawnMoney']

const active = id => !!game.modules.get(id)?.active
const api = id => (active(id) ? game.modules.get(id)?.api ?? null : null)
const L = (key, data) => (data ? game.i18n.format(`${SUITE_ID}.links.${key}`, data) : game.i18n.localize(`${SUITE_ID}.links.${key}`))
const usd = n => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`
const pick = list => list[Math.floor(Math.random() * list.length)]

export function linkOn (id) {
  try { return !!game.settings.get(SUITE_ID, `link.${id}`) } catch { return false }
}

function spreeLimit () {
  try { return Math.max(0, Number(game.settings.get(SUITE_ID, 'link.spreeLimit')) || 25000) } catch { return 25000 }
}

/* ---------------- night state ---------------- */

const emptyState = () => ({ since: Date.now(), spree: {}, watched: {}, done: {}, paid: {} })

export function getState () {
  let s
  try { s = game.settings.get(SUITE_ID, 'linksState') } catch { s = null }
  return { ...emptyState(), ...(s && typeof s === 'object' ? s : {}) }
}

let saving = Promise.resolve()
function saveState (mutate) {
  saving = saving.then(async () => {
    const s = getState()
    mutate(s)
    await game.settings.set(SUITE_ID, 'linksState', s)
  }).catch(err => console.warn(`${SUITE_ID} | could not save the suite links state`, err))
  return saving
}

/** A new night: spree tallies and the "watched" marks start over. Done actions and paid deals are kept. */
function newNight () {
  return saveState(s => { s.since = Date.now(); s.spree = {}; s.watched = {} })
}

function staleCheck () {
  if (Date.now() - (Number(getState().since) || 0) > NIGHT_MAX) return newNight()
}

/* ---------------- Masquerade Heat (Nightfeed) ---------------- */

function feedHeat () {
  try { return Math.round(Number(game.settings.get(FEED_ID, 'heat')?.level) || 0) } catch { return 0 }
}

/* ---------------- 1. spending spree ---------------- */

const GOSSIP = [
  { name: 'Strip Gossip', handle: 'stripgossip702' },
  { name: 'Vegas After Dark', handle: 'vegasafterdark' },
  { name: 'Fremont Eyes', handle: 'fremonteyes' },
  { name: 'Neon Whispers', handle: 'neonwhispers' }
]

const SPREE_LINES = [
  'somebody just dropped {total} in one night, last stop {merchant}. who has that kind of money at 2 AM?? 👀',
  'overheard at {merchant}: one card, {total} tonight, no hesitation. old money or new trouble?',
  'the staff at {merchant} are still talking about the customer who spent {total} before sunrise 💸',
  '{total} in a single night. same card. {merchant} was just the latest stop. somebody is celebrating, or running.'
]

async function onPurchase (event) {
  if (!linkOn('spree') || !isLeadGM()) return
  const amount = Number(event.data?.amount) || 0
  const actorId = event.actorId
  if (!actorId || !(amount > 0) || event.data?.cash) return
  await staleCheck()
  const merchant = String(event.data?.merchant || 'the Strip')
  let crossed = null
  await saveState(s => {
    const t = s.spree[actorId] ?? { spent: 0, fired: false, biggest: 0, merchant: '' }
    t.spent = Math.round((t.spent + amount) * 100) / 100
    if (amount >= t.biggest) { t.biggest = amount; t.merchant = merchant }
    if (!t.fired && t.spent >= spreeLimit()) { t.fired = true; crossed = { ...t } }
    s.spree[actorId] = t
  })
  if (!crossed) return
  const actor = game.actors.get(actorId)
  const feed = api(FEED_ID)
  const level = feedHeat()
  if (feed?.setHeat && level < HEAT_MAX) await feed.setHeat({ level: level + 1 })
  if (feed?.post) {
    try {
      await feed.post({
        persona: pick(GOSSIP),
        text: pick(SPREE_LINES).replace('{total}', usd(crossed.spent)).replace('{merchant}', crossed.merchant || merchant)
      })
    } catch (err) { console.warn(`${SUITE_ID} | spree gossip post failed`, err) }
  }
  emit('links.spree', {
    title: L('Spree', { name: actor?.name ?? '?', total: usd(crossed.spent) }),
    detail: feed ? L('SpreeDetail', { level: Math.min(HEAT_MAX, level + 1) }) : '',
    severity: 'warn',
    icon: 'fa-solid fa-sack-dollar',
    source: SUITE_ID,
    actorId,
    data: { total: crossed.spent, link: 'spree' }
  })
}

/* ---------------- 2. a hot city watches money ---------------- */

async function onLarge (event) {
  if (!linkOn('watched') || !isLeadGM()) return
  const actorId = event.actorId
  if (!actorId || feedHeat() < 4) return
  await staleCheck()
  if (getState().watched[actorId]) return
  await saveState(s => { s.watched[actorId] = Date.now() })
  const actor = game.actors.get(actorId)
  const raised = await raiseCoterieHeat(actorId, L('WatchedWhy'))
  try { await api(BANK_ID)?.notice?.(actorId, L('WatchedNotice')) } catch (err) { console.warn(`${SUITE_ID} | bank notice failed`, err) }
  emit('links.watched', {
    title: L('Watched', { name: actor?.name ?? '?' }),
    detail: raised ? L('WatchedDetail', { name: raised.name, heat: raised.heat }) : L('WatchedNoCoterie'),
    severity: 'warn',
    icon: 'fa-solid fa-magnifying-glass-dollar',
    source: SUITE_ID,
    actorId,
    data: { link: 'watched' }
  })
}

/* ---------------- 3. brand deals pay ---------------- */

const offerKey = (threadId, msgId) => `${threadId}:${msgId}`

function postedOffers () {
  const out = []
  let threads = []
  try { threads = api(FEED_ID)?.getThreads?.() ?? [] } catch { threads = [] }
  for (const t of threads) {
    for (const [msgId, m] of Object.entries(t.messages ?? {})) {
      if (m?.offer?.status === 'posted') out.push({ key: offerKey(t.id, msgId), offer: m.offer, to: t.members?.find(k => k !== m.from) ?? null })
    }
  }
  return out
}

let dealTimer = null
let dealsPrimed = false

/** Offers already posted when the links start count as paid (the brand paid "in story terms" back then). */
async function primeDeals () {
  if (dealsPrimed || !isLeadGM() || !api(FEED_ID)?.getThreads) return
  dealsPrimed = true
  const paid = getState().paid
  const fresh = postedOffers().filter(o => !paid[o.key])
  if (fresh.length) await saveState(s => { for (const o of fresh) s.paid[o.key] = 'before' })
}

async function payDeals () {
  if (!isLeadGM()) return
  if (!dealsPrimed) return primeDeals() // this client just became the lead GM: start counting from now
  const bank = api(BANK_ID)
  const fresh = postedOffers().filter(o => !getState().paid[o.key])
  if (!fresh.length) return
  if (!linkOn('dealPay') || !bank?.deposit) {
    // switched off: these count as paid, so switching it on later doesn't pay old deals
    await saveState(s => { for (const o of fresh) s.paid[o.key] = 'off' })
    return
  }
  for (const o of fresh) {
    await saveState(s => { s.paid[o.key] = Date.now() })
    let posts = []
    try { posts = api(FEED_ID)?.getPosts?.() ?? [] } catch { posts = [] }
    const post = posts.find(p => p.id === o.offer.postId)
    const actorId = post?.authorActorId ?? (o.to && !String(o.to).startsWith('p_') ? o.to : null)
    const actor = actorId ? game.actors.get(actorId) : null
    const payout = Math.round(Number(o.offer.payout) || 0)
    if (!actor || !(payout > 0)) continue
    try {
      await bank.deposit({ actorId: actor.id, amount: payout, from: o.offer.brand || 'Brand partnership', meta: L('DealMeta', { product: o.offer.product || '' }) })
    } catch (err) { console.warn(`${SUITE_ID} | brand deal deposit failed`, err); continue }
    emit('links.dealPaid', {
      title: L('DealPaid', { name: actor.name, brand: o.offer.brand || '?', amount: usd(payout) }),
      severity: 'good',
      icon: 'fa-solid fa-handshake',
      source: SUITE_ID,
      actorId: actor.id,
      data: { amount: payout, link: 'dealPay' }
    })
  }
}

function onFeedStore (journal) {
  if (!journal.getFlag?.(FEED_ID, 'isFeedStore') || !isLeadGM()) return
  clearTimeout(dealTimer)
  dealTimer = setTimeout(() => payDeals().catch(err => console.warn(`${SUITE_ID} | deal check failed`, err)), 600)
}

/* ---------------- 4. seen in public ---------------- */

const SEEN_KINDS = { 'beast.frenzy': 'Frenzy', 'beast.messy': 'Messy', 'beast.bestial': 'Bestial' }

/** Where this character last checked in on their phone, if it was within the hour. */
export function recentCheckIn (actorId, now = Date.now()) {
  const users = game.users.filter(u => !u.isGM && (u.character?.id === actorId))
  let best = null
  for (const u of users) {
    const here = u.getFlag?.(PHONE_ID, 'here')
    const at = Number(here?.at) || 0
    if (here && now - at <= HOUR && (!best || at > best.at)) best = { ...here, at }
  }
  return best
}

function onBeast (event) {
  if (!linkOn('seen') || !isLeadGM() || !event.actorId) return
  const kind = SEEN_KINDS[event.type]
  if (!kind) return
  const here = recentCheckIn(event.actorId)
  if (!here) return
  const actor = game.actors.get(event.actorId)
  const place = here.label || L('SomewherePublic')
  emit('links.seen', {
    title: L('Seen', { name: actor?.name ?? '?', what: L(`Seen${kind}`), place }),
    detail: L('SeenDetail'),
    severity: 'warn',
    icon: 'fa-solid fa-eye',
    source: SUITE_ID,
    actorId: event.actorId,
    location: Number.isFinite(Number(here.lat)) && Number.isFinite(Number(here.lng)) ? { lat: here.lat, lng: here.lng, label: place } : null,
    data: { link: 'seen', kind, place, actions: api(FEED_ID)?.post ? [{ id: 'expose', label: L('SeenAction'), icon: 'fa-solid fa-camera' }] : [] }
  })
}

const SEEN_LINES = {
  Frenzy: [
    'something is very wrong near {place}. someone just went OFF, like an animal. people are running 😳',
    'did anyone else see that near {place}?? i swear their eyes were not normal. not filming that again',
    'ok what was THAT outside {place}. someone lost it completely. there was blood??'
  ],
  Messy: [
    'just saw someone at {place} do something no person should be able to do. my hands are still shaking',
    'whatever happened at {place} just now was not a normal fight. there was so much blood 🩸',
    'near {place}: one second it was fine, next second it was carnage. police are on the way i think'
  ],
  Bestial: [
    'someone at {place} just snarled like a dog and ran off. what is happening in this city',
    'the way that person moved near {place}... not human. i know how that sounds',
    'something feral at {place} tonight. not an animal. a PERSON. i got a blurry pic and deleted it'
  ]
}

async function exposeSeen (event) {
  const feed = api(FEED_ID)
  if (!feed?.post) return false
  const { kind = 'Frenzy', place = '' } = event.data ?? {}
  let id = null
  // a character with a Nightfeed account gets a real exposure post (it raises their coterie's Heat, if that link is on)
  try { id = await feed.expose?.(event.actorId, 'scene') } catch { id = null }
  if (!id) {
    const persona = pick([{ name: 'Night Owl', handle: 'nightowl702' }, { name: 'Late Shift Lena', handle: 'lateshiftlena' }, { name: 'Downtown Dez', handle: 'downtowndez' }])
    id = await feed.post({ persona, text: pick(SEEN_LINES[kind] ?? SEEN_LINES.Frenzy).replaceAll('{place}', place || 'the Strip'), location: place })
  }
  return !!id
}

const ACTIONS = { expose: exposeSeen }

/** Run an action button from a wire event (Night Desk). GM only; each action runs once. */
export async function run (eventId, actionId) {
  if (!game.user.isGM) return false
  const key = `${eventId}:${actionId}`
  if (getState().done[key]) return false
  const event = recent({ limit: 200 }).find(e => e.id === eventId)
  const fn = ACTIONS[actionId]
  if (!event || !fn) return false
  await saveState(s => { s.done[key] = Date.now() })
  let ok = false
  try { ok = await fn(event) } catch (err) { console.error(`${SUITE_ID} | suite link action ${actionId} failed`, err) }
  if (!ok) await saveState(s => { delete s.done[key] })
  return ok
}

export const isDone = (eventId, actionId) => !!getState().done[`${eventId}:${actionId}`]

/* ---------------- 5. the Jukebox on the wire ---------------- */

let jukeboxSeen = null
const jukeboxSnap = (np) => ({ venueId: np?.venueId ?? '', playlistId: np?.playlistId ?? '', trackIndex: np?.trackIndex ?? -1, isPlaying: !!np?.isPlaying })

function onJukeboxStore (journal) {
  if (journal.getFlag?.(JUKEBOX_ID, 'jukeboxStore') !== true || !isLeadGM()) return
  const np = journal.getFlag(JUKEBOX_ID, 'nowPlaying')
  const now = jukeboxSnap(np)
  const was = jukeboxSeen
  jukeboxSeen = now
  if (!was || !linkOn('jukebox')) return
  let venues = []
  try { venues = game.settings.get(JUKEBOX_ID, 'venues') ?? [] } catch { venues = [] }
  const venue = venues.find(v => v.id === now.venueId)
  const playlist = (journal.getFlag(JUKEBOX_ID, 'playlists') ?? []).find(p => p.id === now.playlistId)
  const track = playlist?.tracks?.[now.trackIndex]
  if (now.venueId && now.venueId !== was.venueId && venue) {
    emit('music.venue', {
      title: L('Venue', { venue: venue.name }),
      detail: track ? L('TrackLine', { title: track.title, author: track.author || '' }).replace(/ · $/, '') : '',
      icon: venue.icon || 'fa-solid fa-champagne-glasses',
      source: JUKEBOX_ID,
      data: { venueId: venue.id, venue: venue.name, track: track?.title ?? '' }
    })
    return
  }
  const trackChanged = now.playlistId !== was.playlistId || now.trackIndex !== was.trackIndex
  if (track && now.isPlaying && (trackChanged || !was.isPlaying)) {
    emit('music.track', {
      title: L('Track', { title: track.title }),
      detail: [track.author, venue?.name ?? playlist?.name].filter(Boolean).join(' · '),
      icon: 'fa-solid fa-music',
      source: JUKEBOX_ID,
      data: { title: track.title, author: track.author ?? '', venue: venue?.name ?? '', playlist: playlist?.name ?? '' }
    })
  }
}

function primeJukebox () {
  const j = game.journal?.find?.(x => x.getFlag?.(JUKEBOX_ID, 'jukeboxStore') === true)
  jukeboxSeen = j ? jukeboxSnap(j.getFlag(JUKEBOX_ID, 'nowPlaying')) : jukeboxSnap(null)
}

/* ---------------- settings and start ---------------- */

export function registerLinkSettings () {
  for (const id of LINKS) {
    game.settings.register(SUITE_ID, `link.${id}`, {
      name: `${SUITE_ID}.links.settings.${id}.Name`,
      hint: `${SUITE_ID}.links.settings.${id}.Hint`,
      scope: 'world',
      config: true,
      type: Boolean,
      default: true
    })
  }
  game.settings.register(SUITE_ID, 'link.spreeLimit', {
    name: `${SUITE_ID}.links.settings.spreeLimit.Name`,
    hint: `${SUITE_ID}.links.settings.spreeLimit.Hint`,
    scope: 'world',
    config: true,
    type: Number,
    default: 25000
  })
  game.settings.register(SUITE_ID, 'linksState', { scope: 'world', config: false, type: Object, default: {} })
}

export function installLinks () {
  on('bank.purchase', e => onPurchase(e).catch(err => console.warn(`${SUITE_ID} | spree link failed`, err)))
  on('bank.large', e => onLarge(e).catch(err => console.warn(`${SUITE_ID} | watched-money link failed`, err)))
  on('beast.', onBeast)
  on('night.dusk', () => { if (isLeadGM()) newNight() })
  on('night.dawn', () => { if (isLeadGM()) newNight() })

  if (active(FEED_ID)) {
    if (api(FEED_ID)?.getThreads) primeDeals()
    else Hooks.once('vtm-chronicle-phone.ready', () => setTimeout(() => primeDeals(), 0))
    Hooks.on('updateJournalEntry', onFeedStore)
  }
  if (active(JUKEBOX_ID)) {
    primeJukebox()
    Hooks.on('updateJournalEntry', onJukeboxStore)
  }
}

export const SuiteLinks = { LINKS, linkOn, run, isDone, getState, recentCheckIn }
