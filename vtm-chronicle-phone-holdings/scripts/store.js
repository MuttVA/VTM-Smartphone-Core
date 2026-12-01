/**
 * Holdings: where the places live and how they change hands.
 *
 * Everything is one world setting (`state`): the catalog of listings, every owned place, and the
 * Storyteller's inbox of offers. Only a GM can write world settings, so every change is an op: a GM
 * runs it on their own client, a player's client sends it over the module socket to the lead GM, who
 * runs it and answers (the same relay the Bank uses).
 *
 * The lead GM is also where the links to the rest of the suite happen: the Bank (a purchase is a
 * charge, collected takings are a deposit), Maps (a pin for each place), the sheet (Haven and Herd
 * backgrounds), the phone (notifications), chat, and the Chronicle Wire.
 */

import {
  normalizeState, normalizeListing, normalizeProp, accrue, hit, feedFrom, resaleValue, nightSummary,
  canManage, TYPES, UPGRADES, usd, CLOSED_NIGHTS
} from './rules.js'

export const MODULE_ID = 'vtm-chronicle-phone-holdings'
export const SOCKET = `module.${MODULE_ID}`
const MAP_ID = 'vtm-chronicle-phone-map'
const BANK_ID = 'vtm-chronicle-phone-bank'

/* ------------------------------------------------------------------ settings */

export const setting = (key) => { try { return game.settings.get(MODULE_ID, key) } catch { return undefined } }
export const getState = () => normalizeState(setting('state'))
export const realtorName = () => setting('realtorName') || 'Silver State Realty'

async function saveState (state) {
  await game.settings.set(MODULE_ID, 'state', {
    listings: state.listings,
    props: state.props,
    requests: state.requests.slice(0, 100),
    lastNight: state.lastNight,
    lastRunAt: state.lastRunAt,
    log: state.log.slice(0, 60)
  })
}

const rid = () => foundry.utils.randomID()

/* ------------------------------------------------------------- who owns what */

const coteriesApi = () => {
  const mod = game.modules.get('vtm-chronicle-coteries')
  return mod?.active ? (mod.api ?? game.coteries ?? null) : null
}

/** The coteries (group Actors) this character is in. */
/** The coteries (wod5e group Actors of type "coterie") this character is in. Factions and organizations don't count. */
export function coteriesOf (actor) {
  if (!actor) return []
  let groups = []
  try {
    const api = coteriesApi()
    groups = api?.getActorCoteries ? (api.getActorCoteries(actor) ?? []) : game.actors.filter(a => a.type === 'group' && (a.system?.members ?? []).includes(actor.uuid))
  } catch { groups = [] }
  return groups.filter(g => (g.system?.groupType ?? 'coterie') === 'coterie')
}

function ownerFacts (ownerId) {
  const a = game.actors.get(ownerId)
  if (!a) return null
  return { id: a.id, memberUuids: a.type === 'group' ? (a.system?.members ?? []) : [] }
}

function meFacts (user, actor) {
  const mine = game.actors.filter(a => a.testUserPermission?.(user, 'OWNER'))
  const ids = new Set(mine.map(a => a.id))
  const uuids = new Set(mine.map(a => a.uuid))
  if (actor) { ids.add(actor.id); uuids.add(actor.uuid) }
  return { isGM: !!user?.isGM, actorIds: [...ids], uuids: [...uuids] }
}

/** May this user act on this place (collect, feed, upgrade, sell)? */
export function mayManage (prop, user, actor = null) {
  return canManage(ownerFacts(prop.ownerId), meFacts(user, actor))
}

/** The places this character holds: their own, and their coteries'. */
export function propsOf (actor, state = getState()) {
  if (!actor) return []
  const ids = new Set([actor.id, ...coteriesOf(actor).map(c => c.id)])
  return state.props.filter(p => ids.has(p.ownerId))
}

/** The players who should hear about a place: owners of the Actor, or of the coterie's members. */
function audience (ownerId) {
  const a = game.actors.get(ownerId)
  if (!a) return []
  const actors = a.type === 'group'
    ? (a.system?.members ?? []).map(u => { try { return fromUuidSync(u) } catch { return null } }).filter(Boolean)
    : [a]
  return game.users.filter(u => !u.isGM && actors.some(x => x.testUserPermission?.(u, 'OWNER')))
}

/** For the Heat module (and anyone else): where this character can lie low. */
export function havensOf (actorId) {
  const actor = game.actors.get(actorId)
  return propsOf(actor).filter(p => p.haven > 0 || p.type === 'haven')
    .map(p => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, haven: p.haven, upgrades: [...p.upgrades], ownerId: p.ownerId }))
}

/* ------------------------------------------------------------- side effects */

let phoneRef = null
export function setPhone (p) { phoneRef = p }
const phone = () => phoneRef ?? game.modules.get('vtm-chronicle-phone')?.api ?? null

function wire (type, data) {
  try { game.modules.get('vtm-chronicle-core')?.api?.wire?.emit(type, { source: MODULE_ID, icon: 'fa-solid fa-key', ...data }) } catch { /* optional */ }
}

async function notify (ownerId, title, body, params = null) {
  const p = phone()
  if (!p?.pushNotification) return
  for (const user of audience(ownerId)) {
    try { await p.pushNotification({ title, body, icon: 'fa-solid fa-key', appId: MODULE_ID, params }, user) } catch (err) { console.warn(`${MODULE_ID} | notification failed`, err) }
  }
}

async function alertStoryteller (title, body) {
  if (!game.user?.isGM) return
  try {
    const toast = game.modules.get('vtm-chronicle-core')?.api?.ui?.toast
    if (toast) toast(body, { title, icon: 'fa-solid fa-key' })
    else ui.notifications?.info(`${title}: ${body}`)
  } catch { /* no UI */ }
  try { await phone()?.pushNotification?.({ title, body, icon: 'fa-solid fa-key', appId: MODULE_ID, params: { screen: 'inbox' } }, game.user) } catch { /* optional */ }
  try {
    if (typeof ChatMessage === 'undefined') return
    await ChatMessage.create({
      content: `<div class="hx-chat"><div class="hx-chat-head"><i class="fa-solid fa-key"></i> ${esc(title)}</div><div>${esc(body)}</div><div class="hx-chat-foot">Open Holdings on your phone to answer.</div></div>`,
      whisper: game.users.filter(u => u.isGM).map(u => u.id),
      speaker: { alias: realtorName() }
    })
  } catch { /* optional */ }
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const bank = () => { const m = game.modules.get(BANK_ID); return m?.active ? m.api : null }

/* ----- Maps: one pin per place, written straight into the Maps stores (the lead GM may write any). */

function mapStores () {
  if (!game.modules.get(MAP_ID)?.active) return []
  return game.journal?.filter?.(j => j.getFlag?.(MAP_ID, 'isMapStore')) ?? []
}
const storeOwner = (j) => j.getFlag(MAP_ID, 'owner') ?? 'gm'

/** Which store and visibility a place's pin goes in. */
function pinPlan (prop) {
  const T = TYPES[prop.type]
  const owner = game.actors.get(prop.ownerId)
  if (T.vis === 'public' || !owner) return { store: 'gm', vis: 'public', userId: null, coterieId: null }
  if (owner.type === 'group') return { store: 'gm', vis: 'coterie', userId: null, coterieId: owner.id }
  const user = game.users.find(u => !u.isGM && owner.testUserPermission?.(u, 'OWNER'))
  if (!user) return { store: 'gm', vis: 'gm', userId: null, coterieId: null }
  return { store: user.id, vis: 'private', userId: user.id, coterieId: null }
}

async function placePin (prop) {
  if (!Number.isFinite(prop.lat) || !Number.isFinite(prop.lng)) return null
  const stores = mapStores()
  if (!stores.length) return null
  const plan = pinPlan(prop)
  const journal = stores.find(j => storeOwner(j) === plan.store) ?? stores.find(j => storeOwner(j) === 'gm')
  if (!journal) return null
  const T = TYPES[prop.type]
  const id = rid()
  const now = Date.now()
  const item = {
    id,
    type: 'marker',
    creatorActorId: null,
    creatorUserId: plan.userId ?? game.user.id,
    label: prop.name,
    description: [prop.area, prop.blurb].filter(Boolean).join(' · ').slice(0, 300),
    kind: T.mapKind,
    icon: T.icon,
    color: T.color,
    vis: plan.vis,
    coterieId: plan.coterieId,
    heat: null,
    resonance: null,
    spcName: null,
    spcActorId: null,
    seenAt: null,
    lat: prop.lat,
    lng: prop.lng,
    points: null,
    holdingsId: prop.id,
    createdAt: now,
    updatedAt: now
  }
  try {
    await journal.update({ [`flags.${MAP_ID}.items.${id}`]: item })
    return { id, store: storeOwner(journal) }
  } catch (err) {
    console.warn(`${MODULE_ID} | could not place a map pin`, err)
    return null
  }
}

async function removePin (prop) {
  if (!prop.pin) return
  const journal = mapStores().find(j => storeOwner(j) === prop.pin.store)
  if (!journal) return
  try { await journal.update({ [`flags.${MAP_ID}.items.-=${prop.pin.id}`]: null }) } catch { /* already gone */ }
}

/** The Haven / Herd ratings already on a sheet (backgrounds or merits named so), to warn before adding more. */
export function sheetBackgrounds (actor) {
  const out = { haven: 0, herd: 0 }
  const list = actor?.items?.contents ?? actor?.items
  for (const i of (Array.isArray(list) ? list : (list?.[Symbol.iterator] ? [...list] : []))) {
    if (i.type !== 'feature') continue
    const pts = Number(i.system?.points) || 0
    if (/^\s*haven/i.test(i.name ?? '')) out.haven = Math.max(out.haven, pts)
    if (/herd/i.test(i.name ?? '')) out.herd = Math.max(out.herd, pts)
  }
  return out
}

/* ----- the sheet: Haven and Herd backgrounds, named after the place so they can be found again. */

async function addSheetBackgrounds (prop) {
  const actor = game.actors.get(prop.ownerId)
  if (!actor || typeof actor.createEmbeddedDocuments !== 'function') return []
  const items = []
  const desc = `<p>${esc(prop.name)}${prop.area ? `, ${esc(prop.area)}` : ''}. Added by Holdings.</p>`
  if (prop.haven > 0) items.push({ name: `Haven (${prop.name})`, type: 'feature', system: { featuretype: 'background', points: prop.haven, description: desc }, flags: { [MODULE_ID]: { propId: prop.id } } })
  if (prop.herd > 0) items.push({ name: `Herd (${prop.name})`, type: 'feature', system: { featuretype: 'background', points: prop.herd, description: desc }, flags: { [MODULE_ID]: { propId: prop.id } } })
  if (!items.length) return []
  try {
    const made = await actor.createEmbeddedDocuments('Item', items)
    return made.map(i => i.id)
  } catch (err) {
    console.warn(`${MODULE_ID} | could not add backgrounds to ${actor.name}`, err)
    return []
  }
}

async function removeSheetBackgrounds (prop) {
  const actor = game.actors.get(prop.ownerId)
  if (!actor || !prop.sheetItemIds.length) return
  const ids = prop.sheetItemIds.filter(id => actor.items?.get?.(id))
  if (ids.length) { try { await actor.deleteEmbeddedDocuments('Item', ids) } catch { /* fine */ } }
}

/* ------------------------------------------------------------------ the ops */

function logLine (state, text) {
  state.log.unshift({ at: Date.now(), text: String(text).slice(0, 200) })
}

/** Make a place from a listing (or an existing request) and do everything that comes with it. */
async function acquire (state, { listing, ownerId, how, paid, sheet = true, pin = true }) {
  const prop = normalizeProp({ ...listing, id: rid(), listingId: listing.id, ownerId, how, paid, at: Date.now(), take: 0, vessels: 0, upgrades: [] })
  prop.vessels = prop.herd
  if (pin) prop.pin = await placePin(prop)
  if (sheet) prop.sheetItemIds = await addSheetBackgrounds(prop)
  state.props.push(prop)
  return prop
}

const ownerName = (id) => game.actors.get(id)?.name ?? 'Someone'

const OPS = {
  /** A player makes an offer, stakes a claim, asks for an upgrade, or puts a place up for sale. */
  async ask ({ kind, actorId, ownerId = null, listingId = null, propId = null, upgradeId = null, note = '' }, user) {
    const state = getState()
    const actor = game.actors.get(actorId)
    if (!actor) return { status: 'error' }
    const req = { id: rid(), at: Date.now(), kind, actorId, userId: user?.id ?? null, note: String(note ?? '').slice(0, 200) }
    let what = ''
    if (kind === 'buy' || kind === 'claim') {
      const listing = state.listings.find(l => l.id === listingId && !l.hidden)
      if (!listing) return { status: 'error' }
      if (state.props.some(p => p.listingId === listing.id)) return { status: 'taken' }
      if (state.requests.some(r => r.listingId === listing.id && r.actorId === actorId)) return { status: 'already' }
      const owner = ownerId && ownerId !== actorId ? game.actors.get(ownerId) : actor
      if (!owner || (owner.id !== actor.id && !coteriesOf(actor).some(c => c.id === owner.id))) return { status: 'error' }
      Object.assign(req, { listingId: listing.id, ownerId: owner.id, price: listing.price, name: listing.name })
      what = kind === 'claim'
        ? `${actor.name} wants to claim ${listing.name}${owner.id !== actor.id ? ` for ${owner.name}` : ''}`
        : `${actor.name} made an offer on ${listing.name}, ${usd(listing.price)}${owner.id !== actor.id ? `, for ${owner.name}` : ''}`
    } else if (kind === 'upgrade' || kind === 'sell') {
      const prop = state.props.find(p => p.id === propId)
      if (!prop || !mayManage(prop, user, actor)) return { status: 'error' }
      if (state.requests.some(r => r.propId === prop.id && r.kind === kind && r.upgradeId === upgradeId)) return { status: 'already' }
      if (kind === 'upgrade') {
        const up = UPGRADES[upgradeId]
        if (!up || !up.types.includes(prop.type) || prop.upgrades.includes(upgradeId)) return { status: 'error' }
        Object.assign(req, { propId: prop.id, upgradeId, price: up.cost, name: `${up.label}, ${prop.name}` })
        what = `${actor.name} asked for ${up.label} at ${prop.name}, ${usd(up.cost)}`
      } else {
        Object.assign(req, { propId: prop.id, price: resaleValue(prop), name: prop.name })
        what = `${actor.name} wants to sell ${prop.name}${req.price ? ` (about ${usd(req.price)})` : ''}`
      }
    } else return { status: 'error' }
    req.title = what
    state.requests.unshift(req)
    await saveState(state)
    wire('holdings.offer', { title: what, detail: req.note, actorId, data: { kind, amount: req.price ?? 0 } })
    await alertStoryteller('Holdings', what)
    return { status: 'sent', requestId: req.id }
  },

  /** A player takes back an offer they made. */
  async withdraw ({ requestId, actorId }, user) {
    const state = getState()
    const req = state.requests.find(r => r.id === requestId)
    if (!req) return { status: 'error' }
    const actor = game.actors.get(req.actorId)
    if (!user?.isGM && !actor?.testUserPermission?.(user, 'OWNER')) return { status: 'error' }
    state.requests = state.requests.filter(r => r.id !== requestId)
    await saveState(state)
    return { status: 'ok' }
  },

  /** Collect the takings: the safe goes into the collector's bank account (or ledger). */
  async collect ({ propId, actorId }, user) {
    const state = getState()
    const prop = state.props.find(p => p.id === propId)
    const actor = game.actors.get(actorId)
    if (!prop || !actor || !mayManage(prop, user, actor)) return { status: 'error' }
    const amount = prop.take
    if (!(amount > 0)) return { status: 'empty' }
    const b = bank()
    if (b?.deposit) {
      const res = await b.deposit({ actorId: actor.id, amount, from: prop.name, meta: 'Takings' })
      if (res?.status && res.status !== 'ok') return { status: 'error' }
    }
    prop.take = 0
    logLine(state, `${actor.name} collected ${usd(amount)} from ${prop.name}`)
    await saveState(state)
    wire('holdings.collected', { title: `${actor.name} collected ${usd(amount)} from ${prop.name}`, actorId: actor.id, severity: 'good', location: Number.isFinite(prop.lat) ? { lat: prop.lat, lng: prop.lng, label: prop.name } : null, data: { amount, propId: prop.id, banked: !!b?.deposit } })
    return { status: 'ok', amount, banked: !!b?.deposit }
  },

  /** Feed on one of the regulars (the Herd): one Hunger slaked, never below 1. */
  async feed ({ propId, actorId }, user) {
    const state = getState()
    const idx = state.props.findIndex(p => p.id === propId)
    const actor = game.actors.get(actorId)
    if (idx < 0 || !actor || !mayManage(state.props[idx], user, actor)) return { status: 'error' }
    if (actor.system?.hunger === undefined) return { status: 'notKindred' }
    const hunger = Number(actor.system?.hunger?.value ?? 0)
    const res = feedFrom(state.props[idx], hunger)
    if (!res.ok) return { status: res.reason }
    state.props[idx] = res.prop
    const prop = res.prop
    const slake = setting('herdSlakes') !== false
    if (slake && actor.system?.hunger !== undefined) await actor.update({ 'system.hunger.value': res.hungerAfter })
    logLine(state, `${actor.name} fed at ${prop.name}`)
    await saveState(state)
    const bagged = prop.type === 'blood'
    const line = bagged
      ? `${actor.name} slips into the cooler at ${prop.name} and drinks a bag cold.`
      : `${actor.name} finds one of the regulars at ${prop.name} and takes them somewhere quiet.`
    try {
      if (typeof ChatMessage !== 'undefined') {
        await ChatMessage.create({
          content: `<div class="hx-chat"><div class="hx-chat-head"><i class="fa-solid fa-droplet"></i> ${esc(prop.name)}</div><div>${esc(line)}</div><div class="hx-chat-foot">${slake ? `Hunger ${hunger} to ${res.hungerAfter}.` : 'Feeding from the Herd (Hunger left to the Storyteller).'} ${prop.vessels} left tonight.</div></div>`,
          speaker: ChatMessage.getSpeaker?.({ actor }) ?? { alias: actor.name }
        })
      }
    } catch { /* chat optional */ }
    wire('holdings.fed', { title: `${actor.name} fed at ${prop.name}`, detail: bagged ? 'Bagged blood.' : 'One of the regulars.', actorId: actor.id, icon: 'fa-solid fa-droplet', location: Number.isFinite(prop.lat) ? { lat: prop.lat, lng: prop.lng, label: prop.name } : null })
    return { status: 'ok', hungerAfter: res.hungerAfter, left: prop.vessels }
  },

  /* ----- Storyteller only from here ----- */

  /** Say yes to a request. charge: what to take from the bank (0 = free). sheet: add backgrounds. */
  async stApprove ({ requestId, charge = null, sheet = true }) {
    const state = getState()
    const req = state.requests.find(r => r.id === requestId)
    if (!req) return { status: 'error' }
    const amount = Math.max(0, Math.round(Number(charge ?? req.price) || 0))
    const b = bank()
    const payer = req.actorId
    if (req.kind === 'buy' || req.kind === 'claim') {
      const listing = state.listings.find(l => l.id === req.listingId)
      if (!listing || state.props.some(p => p.listingId === listing.id)) { state.requests = state.requests.filter(r => r.id !== requestId); await saveState(state); return { status: 'taken' } }
      if (amount > 0 && b?.charge) await b.charge({ actorId: payer, amount, from: realtorName(), meta: listing.name })
      const prop = await acquire(state, { listing, ownerId: req.ownerId ?? payer, how: req.kind === 'claim' ? 'claimed' : 'bought', paid: amount, sheet })
      // Anyone else waiting on this listing loses out.
      const losers = state.requests.filter(r => r.listingId === listing.id && r.id !== requestId)
      state.requests = state.requests.filter(r => r.listingId !== listing.id)
      logLine(state, `${ownerName(prop.ownerId)} ${prop.how === 'claimed' ? 'claimed' : 'bought'} ${prop.name}`)
      await saveState(state)
      await notify(prop.ownerId, prop.how === 'claimed' ? 'It\'s yours' : 'Offer accepted', prop.how === 'claimed' ? `${prop.name} is yours now. Nobody is going to argue.` : `${realtorName()}: your offer on ${prop.name} was accepted. Keys are under the mat.`, { propId: prop.id })
      for (const l of losers) await notify(l.ownerId ?? l.actorId, 'Listing closed', `${listing.name} went to someone else.`)
      wire(prop.how === 'claimed' ? 'holdings.claimed' : 'holdings.bought', { title: `${ownerName(prop.ownerId)} ${prop.how === 'claimed' ? 'claimed' : 'bought'} ${prop.name}${amount ? `, ${usd(amount)}` : ''}`, detail: TYPES[prop.type].label, actorId: payer, severity: 'good', location: Number.isFinite(prop.lat) ? { lat: prop.lat, lng: prop.lng, label: prop.name } : null, data: { amount, propId: prop.id, type: prop.type } })
      return { status: 'ok', propId: prop.id }
    }
    const idx = state.props.findIndex(p => p.id === req.propId)
    if (idx < 0) { state.requests = state.requests.filter(r => r.id !== requestId); await saveState(state); return { status: 'error' } }
    const prop = state.props[idx]
    if (req.kind === 'upgrade') {
      if (amount > 0 && b?.charge) await b.charge({ actorId: payer, amount, from: UPGRADES[req.upgradeId]?.label ?? 'Contractor', meta: prop.name })
      prop.upgrades = [...new Set([...prop.upgrades, req.upgradeId])]
      state.requests = state.requests.filter(r => r.id !== requestId)
      logLine(state, `${prop.name}: ${UPGRADES[req.upgradeId]?.label}`)
      await saveState(state)
      await notify(prop.ownerId, prop.name, `${UPGRADES[req.upgradeId]?.label} is in.`, { propId: prop.id })
      wire('holdings.upgraded', { title: `${prop.name}: ${UPGRADES[req.upgradeId]?.label}${amount ? `, ${usd(amount)}` : ''}`, actorId: payer, data: { amount, propId: prop.id } })
      return { status: 'ok' }
    }
    if (req.kind === 'sell') {
      if (amount > 0 && b?.deposit) await b.deposit({ actorId: payer, amount, from: realtorName(), meta: `Sale of ${prop.name}` })
      await removePin(prop)
      await removeSheetBackgrounds(prop)
      state.props.splice(idx, 1)
      state.requests = state.requests.filter(r => r.propId !== prop.id)
      logLine(state, `${ownerName(prop.ownerId)} sold ${prop.name}`)
      await saveState(state)
      await notify(prop.ownerId, 'Sold', `${prop.name} is sold${amount ? ` for ${usd(amount)}` : ''}.`)
      wire('holdings.sold', { title: `${ownerName(prop.ownerId)} sold ${prop.name}${amount ? `, ${usd(amount)}` : ''}`, actorId: payer, data: { amount, propId: prop.id } })
      return { status: 'ok' }
    }
    return { status: 'error' }
  },

  async stDecline ({ requestId, reason = '' }) {
    const state = getState()
    const req = state.requests.find(r => r.id === requestId)
    if (!req) return { status: 'error' }
    state.requests = state.requests.filter(r => r.id !== requestId)
    await saveState(state)
    const msg = req.kind === 'buy' ? `Your offer on ${req.name} was turned down.` : req.kind === 'claim' ? `${req.name}: someone already has a claim on it.` : `${req.name}: not tonight.`
    await notify(req.ownerId ?? req.actorId, req.kind === 'buy' ? realtorName() : 'Holdings', reason ? `${msg} "${String(reason).slice(0, 120)}"` : msg)
    return { status: 'ok' }
  },

  /** Hand a listing to a character or coterie with no offer. */
  async stGrant ({ listingId, ownerId, sheet = true }) {
    const state = getState()
    const listing = state.listings.find(l => l.id === listingId)
    if (!listing || !game.actors.get(ownerId) || state.props.some(p => p.listingId === listing.id)) return { status: 'error' }
    const prop = await acquire(state, { listing, ownerId, how: 'granted', paid: 0, sheet })
    state.requests = state.requests.filter(r => r.listingId !== listing.id)
    logLine(state, `${ownerName(ownerId)} was given ${prop.name}`)
    await saveState(state)
    await notify(ownerId, 'Holdings', `${prop.name} is yours now.`, { propId: prop.id })
    wire('holdings.granted', { title: `${ownerName(ownerId)} now holds ${prop.name}`, actorId: ownerId, location: Number.isFinite(prop.lat) ? { lat: prop.lat, lng: prop.lng, label: prop.name } : null, data: { propId: prop.id } })
    return { status: 'ok', propId: prop.id }
  },

  /** Take a place away (lost, seized, burned down). Sheet backgrounds and the pin go with it. */
  async stRemove ({ propId, why = '' }) {
    const state = getState()
    const idx = state.props.findIndex(p => p.id === propId)
    if (idx < 0) return { status: 'error' }
    const prop = state.props[idx]
    await removePin(prop)
    await removeSheetBackgrounds(prop)
    state.props.splice(idx, 1)
    state.requests = state.requests.filter(r => r.propId !== propId)
    logLine(state, `${ownerName(prop.ownerId)} lost ${prop.name}`)
    await saveState(state)
    await notify(prop.ownerId, prop.name, why ? `Gone. ${why}` : 'It isn\'t yours anymore.')
    wire('holdings.lost', { title: `${ownerName(prop.ownerId)} lost ${prop.name}`, detail: why, actorId: prop.ownerId, severity: 'warn', data: { propId } })
    return { status: 'ok' }
  },

  /** A raid, a robbery, a shakedown. Empties the safe (security halves it, a ghoul keeps it) and closes the place. */
  async stHit ({ propId, why = '', closeFor = CLOSED_NIGHTS }) {
    const state = getState()
    const idx = state.props.findIndex(p => p.id === propId)
    if (idx < 0) return { status: 'error' }
    const res = hit(state.props[idx], { closeFor })
    state.props[idx] = res.prop
    const prop = res.prop
    const reason = String(why || '').slice(0, 160)
    logLine(state, `${prop.name} was hit${res.lost ? `, ${usd(res.lost)} gone` : ''}`)
    await saveState(state)
    const safeText = prop.cash > 0 || res.lost ? (res.lost ? `${usd(res.lost)} gone from the safe.` : 'The safe held.') : (reason ? '' : 'Someone got in.')
    const body = `${reason ? `${reason} ` : ''}${safeText}${prop.closed ? ` Closed for ${prop.closed} night${prop.closed === 1 ? '' : 's'}.` : ''}`
    await notify(prop.ownerId, `${prop.name} was hit`, body, { propId: prop.id })
    wire('holdings.hit', { title: `${prop.name} was hit${res.lost ? `: ${usd(res.lost)} taken` : ''}`, detail: reason, actorId: prop.ownerId, severity: 'danger', location: Number.isFinite(prop.lat) ? { lat: prop.lat, lng: prop.lng, label: prop.name } : null, data: { propId, lost: res.lost } })
    return { status: 'ok', lost: res.lost }
  },

  /** Change a place by hand (takings, regulars, closed nights, name, note, the numbers). */
  async stEditProp ({ propId, patch = {} }) {
    const state = getState()
    const idx = state.props.findIndex(p => p.id === propId)
    if (idx < 0) return { status: 'error' }
    const keep = ['name', 'area', 'blurb', 'cash', 'herd', 'haven', 'take', 'vessels', 'closed', 'note', 'upgrades', 'img', 'lat', 'lng']
    const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => keep.includes(k)))
    state.props[idx] = normalizeProp({ ...state.props[idx], ...clean })
    await saveState(state)
    return { status: 'ok' }
  },

  async stSaveListing ({ listing }) {
    const state = getState()
    const clean = normalizeListing({ ...listing, id: listing.id || `l-${rid()}` })
    const i = state.listings.findIndex(l => l.id === clean.id)
    if (i >= 0) state.listings[i] = clean
    else state.listings.unshift(clean)
    await saveState(state)
    return { status: 'ok', id: clean.id }
  },

  async stDeleteListing ({ listingId }) {
    const state = getState()
    state.listings = state.listings.filter(l => l.id !== listingId)
    state.requests = state.requests.filter(r => r.listingId !== listingId)
    await saveState(state)
    return { status: 'ok' }
  },

  /**
   * A night passes for every place: takings pile up, regulars come back, closed places count down.
   * `night` (Night Desk's counter) keeps one night from paying twice.
   */
  async stRunNight ({ night = null, force = false } = {}) {
    const state = getState()
    if (!force && night != null && state.lastNight != null && Number(night) <= state.lastNight) return { status: 'already' }
    if (!force && night == null && Date.now() - state.lastRunAt < 6 * 3600 * 1000) return { status: 'already', lastRunAt: state.lastRunAt }
    const results = state.props.map(p => accrue(p))
    state.props = results.map(r => r.prop)
    if (night != null) state.lastNight = Number(night)
    state.lastRunAt = Date.now()
    const sum = nightSummary(results)
    logLine(state, `Night ran: ${usd(sum.earned)} across ${sum.earners} place${sum.earners === 1 ? '' : 's'}`)
    await saveState(state)
    // One notification per owner, not per place.
    const byOwner = new Map()
    for (const r of results) {
      if (!r.earned && !r.reopened && !r.prop.vessels) continue
      const o = byOwner.get(r.prop.ownerId) ?? { earned: 0, names: [], regulars: 0, reopened: [] }
      o.earned += r.earned
      o.regulars += r.prop.vessels
      if (r.earned) o.names.push(r.prop.name)
      if (r.reopened) o.reopened.push(r.prop.name)
      byOwner.set(r.prop.ownerId, o)
    }
    for (const [ownerId, o] of byOwner) {
      const bits = []
      if (o.earned) bits.push(`${usd(o.earned)} came in while you slept${o.names.length === 1 ? ` at ${o.names[0]}` : ''}.`)
      if (o.regulars) bits.push(`${o.regulars} regular${o.regulars === 1 ? '' : 's'} waiting.`)
      if (o.reopened.length) bits.push(`${o.reopened.join(', ')} open${o.reopened.length === 1 ? 's' : ''} again.`)
      if (bits.length) await notify(ownerId, 'Overnight', bits.join(' '))
    }
    if (results.length) {
      wire('holdings.night', {
        title: sum.earned ? `Overnight takings: ${usd(sum.earned)} across ${sum.earners} place${sum.earners === 1 ? '' : 's'}` : 'Overnight: nothing came in',
        detail: [sum.wasted ? `${usd(sum.wasted)} lost to full safes.` : '', sum.reopened.length ? `Open again: ${sum.reopened.join(', ')}.` : ''].filter(Boolean).join(' '),
        severity: 'good',
        data: { amount: sum.earned }
      })
    }
    return { status: 'ok', ...sum }
  }
}

const PLAYER_OPS = new Set(['ask', 'withdraw', 'collect', 'feed'])

/* ------------------------------------------------------------ the relay */

let queue = Promise.resolve()
function runQueued (fn) {
  const next = queue.then(fn, fn)
  queue = next.catch(() => {})
  return next
}

export const isLeadGM = () => !!game.user?.isGM && (game.users.activeGM ? game.users.activeGM.id === game.user.id : true)

function allowed (user, op, payload) {
  if (user?.isGM) return true
  if (!PLAYER_OPS.has(op)) return false
  const actor = game.actors.get(payload.actorId)
  return !!actor?.testUserPermission?.(user, 'OWNER')
}

const waiting = new Map()

/** Do an op. A GM runs it here; a player asks the lead GM. { status: 'offline' } when no GM is on. */
export async function request (op, payload = {}) {
  if (!OPS[op]) return { status: 'error' }
  if (game.user.isGM) return runQueued(() => OPS[op](payload, game.user))
  if (!game.users.activeGM) return { status: 'offline' }
  const reqId = rid()
  return new Promise(resolve => {
    const timer = setTimeout(() => { waiting.delete(reqId); resolve({ status: 'offline' }) }, 12000)
    waiting.set(reqId, (result) => { clearTimeout(timer); resolve(result) })
    game.socket.emit(SOCKET, { type: 'op', op, payload, reqId, userId: game.user.id })
  })
}

export function listenSocket () {
  game.socket.on(SOCKET, async (msg) => {
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'done') {
      if (msg.userId !== game.user.id) return
      const cb = waiting.get(msg.reqId)
      if (cb) { waiting.delete(msg.reqId); cb(msg.result) }
      return
    }
    if (msg.type === 'op' && isLeadGM()) {
      const user = game.users.get(msg.userId)
      let result
      try {
        result = allowed(user, msg.op, msg.payload ?? {}) && OPS[msg.op]
          ? await runQueued(() => OPS[msg.op](msg.payload ?? {}, user))
          : { status: 'error' }
      } catch (err) {
        console.error(`${MODULE_ID} | ${msg.op} failed`, err)
        result = { status: 'error' }
      }
      game.socket.emit(SOCKET, { type: 'done', reqId: msg.reqId, userId: msg.userId, result })
    }
  })
}

export const _OPS_FOR_TESTS = OPS
