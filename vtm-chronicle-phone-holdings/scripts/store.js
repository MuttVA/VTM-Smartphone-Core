/**
 * Holdings: where the places live and how they change hands.
 *
 * Everything is one world setting (`state`): the catalog of listings, every owned place, and the
 * Storyteller's inbox of offers. Only a GM can write world settings, so every change is an op: a GM
 * runs it on their own client, a player's client sends it over the module socket to the lead GM, who
 * runs it and answers (the same relay the Bank uses).
 *
 * The lead GM is also where the links to the rest of the suite happen: the Bank (a purchase is a
 * payment, collected takings go to the Cash wallet, banking them goes through a front), Lifestyle
 * (rent, mortgage, tax and running costs as bills; missed ones evict), Maps (a pin for each place),
 * the sheet (Haven, Herd and the merits and flaws a place comes with), Heat (raids at Dusk, big cash
 * deposits), Hustle (jobs at a place), the phone (notifications), chat, and the Chronicle Wire.
 */

import {
  normalizeState, normalizeListing, normalizeProp, accrue, hit, raid, raidChance, feedFrom, resaleValue, nightSummary,
  canManage, TYPES, UPGRADES, TENURES, USES, usd, CLOSED_NIGHTS, terms, financeCheck, cleanRoom, effectiveHaven,
  repairCost, tenureOf, defaultUses, upkeepOf, NO_ROLL_BELOW, fromAi, CITY_BOUNDS, grossPerNight, isHavenPlace,
  normalizeHost, normalizeReviews, photoQuery, photosOf, IMPORT_NOTE
} from './rules.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


export const MODULE_ID = 'vtm-chronicle-phone-holdings'
export const SOCKET = `module.${MODULE_ID}`
const MAP_ID = 'vtm-chronicle-phone-map'
const BANK_ID = 'vtm-chronicle-phone-bank'
const LIFE_ID = 'vtm-chronicle-phone-lifestyle'
const HEAT_ID = 'vtm-chronicle-heat'
const JOBS_ID = 'vtm-chronicle-phone-jobs'
const FORGE_ID = 'vtm-chronicle-forge'

/* ------------------------------------------------------------------ settings */

export const setting = (key) => { try { return game.settings.get(MODULE_ID, key) } catch { return undefined } }
export const getState = () => normalizeState(setting('state'))
export const realtorName = () => setting('realtorName') || 'Silver State Realty'
const lenderName = () => 'Silver State Mortgage'

async function saveState (state) {
  await game.settings.set(MODULE_ID, 'state', {
    listings: state.listings,
    props: state.props,
    requests: state.requests.slice(0, 100),
    lastNight: state.lastNight,
    lastRunAt: state.lastRunAt,
    log: state.log.slice(0, 60),
    history: state.history.slice(0, 30),
    denials: state.denials.slice(0, 60),
    recent: state.recent.slice(0, 12),
    jobs: state.jobs
  })
}

const rid = () => foundry.utils.randomID()
const modApi = (id) => { const m = game.modules.get(id); return m?.active ? (m.api ?? null) : null }

/* ------------------------------------------------------------- who owns what */

const coteriesApi = () => {
  const mod = game.modules.get('vtm-chronicle-coteries')
  return mod?.active ? (mod.api ?? game.coteries ?? null) : null
}

/** The coteries (wod5e group Actors of type "coterie") this character is in. Factions and organizations don't count. */
export function coteriesOf (actor) {
  if (!actor) return []
  let groups = []
  try {
    const api = coteriesApi()
    groups = api?.getActorCoteries ? (api.getActorCoteries(actor) ?? []) : chronicleActors().filter(a => a.type === 'group' && (a.system?.members ?? []).includes(actor.uuid))
  } catch { groups = [] }
  return groups.filter(g => (g.system?.groupType ?? 'coterie') === 'coterie')
}

function ownerFacts (ownerId) {
  const a = game.actors.get(ownerId)
  if (!a) return null
  return { id: a.id, memberUuids: a.type === 'group' ? (a.system?.members ?? []) : [] }
}

function meFacts (user, actor) {
  const mine = chronicleActors().filter(a => a.testUserPermission?.(user, 'OWNER'))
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

/** The characters behind an owner: the Actor itself, or a coterie's members. */
function membersOf (ownerId) {
  const a = game.actors.get(ownerId)
  if (!a) return []
  return a.type === 'group'
    ? (a.system?.members ?? []).map(u => { try { return fromUuidSync(u) } catch { return null } }).filter(Boolean)
    : [a]
}

/** The players who should hear about a place: owners of the Actor, or of the coterie's members. */
function audience (ownerId) {
  const actors = membersOf(ownerId)
  return game.users.filter(u => !u.isGM && actors.some(x => x.testUserPermission?.(u, 'OWNER')))
}

/** For the Heat module and Maps: where this character can lie low (their own havens and their coteries'). */
export function havensOf (actorId) {
  const actor = game.actors.get(actorId)
  const mine = propsOf(actor)
  const guestOf = getState().props.filter(p => p.sleepers.includes(actorId) && !mine.includes(p))
  return [...mine, ...guestOf].filter(p => (p.haven > 0 || p.type === 'haven') && p.uses.includes('live'))
    .map(p => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, haven: effectiveHaven(p), upgrades: [...p.upgrades], ownerId: p.ownerId, damaged: p.damaged }))
}

/** Who could sleep at a place: the owner (or a coterie's members), and the owner's coterie-mates. */
export function sleeperChoices (prop) {
  const out = new Map()
  for (const a of membersOf(prop.ownerId)) out.set(a.id, a)
  const owner = game.actors.get(prop.ownerId)
  if (owner && owner.type !== 'group') for (const c of coteriesOf(owner)) for (const a of membersOf(c.id)) out.set(a.id, a)
  for (const id of prop.sleepers ?? []) { const a = game.actors.get(id); if (a) out.set(a.id, a) }
  return [...out.values()].filter(a => a.type !== 'group')
}

/** The coterie's haven in Holdings (the one Coteries shows), or null. */
export function havenFor (coterieId, state = getState()) {
  const own = state.props.filter(p => p.ownerId === coterieId && isHavenPlace(p))
  return own.sort((a, b) => (b.haven - a.haven) || (a.at - b.at))[0] ?? null
}

/* ------------------------------------------------------------- money facts */

/** The Bank's view of a character: { funds (checking + savings), checking, savings, cash, dots, finance, strain, style }, or null with no Bank. */
export function moneyFacts (actor) {
  const bank = modApi(BANK_ID)
  if (!bank?.summary || !actor) return null
  let sum = null
  try { sum = bank.summary(actor) } catch { sum = null }
  if (!sum) return null
  const acct = actor.getFlag?.(BANK_ID, 'account') ?? {}
  const cash = sum.style === 'ledger' ? 0 : Math.max(0, Number(sum.cash ?? acct.cash) || 0)
  return {
    funds: Math.max(0, (Number(sum.balance) || 0) + (Number(sum.savings) || 0)),
    checking: Number(sum.balance) || 0,
    savings: Number(sum.savings) || 0,
    cash,
    dots: Number(sum.dots) || 0,
    finance: Math.max(0, Number(actor.system?.skills?.finance?.value) || 0),
    strain: Number(sum.strain) || 0,
    style: sum.style,
    frozen: !!sum.frozen
  }
}

/** The Bank's money table ("no roll below" per Resources dot), or the default. */
export function noRollBelow () {
  try {
    const t = game.settings.get(BANK_ID, 'moneyTable')
    const levels = Array.isArray(t?.levels) ? t.levels : null
    if (levels && levels.length === 6) return levels.map((l, i) => Math.max(1, Number(l?.noRollBelow) || NO_ROLL_BELOW[i]))
  } catch { /* no Bank */ }
  return [...NO_ROLL_BELOW]
}

/** Everything a deal needs to know for one character and one listing. */
export function dealFor (actor, listing, tenure, useList = null) {
  const t = terms(listing, tenure, { useList })
  const m = moneyFacts(actor)
  const check = financeCheck({ tenure: t.tenure, upfront: t.upfront, loan: t.loan, funds: m ? m.funds : null, dots: m?.dots ?? 0, finance: m?.finance ?? 0, strain: m?.strain ?? 0, noRollBelow: noRollBelow() })
  return { ...t, money: m, check }
}

/**
 * The Finance + Resources roll for a mortgage, made on the player's own client so the dice are theirs.
 * Plain d10s, posted to chat. Returns { pool, difficulty, values, successes, ok }.
 */
export async function financeRoll (actor, { pool, difficulty, rating, listing, loan }) {
  const roll = await new Roll(`${Math.max(1, pool)}d10`).evaluate()
  const values = roll.dice[0]?.results?.map(r => r.result) ?? []
  const v = values.map(Number)
  const tens = v.filter(x => x === 10).length
  const successes = v.filter(x => x >= 6).length + Math.floor(tens / 2) * 2
  const ok = successes >= difficulty
  const dice = values.map(x => `<span class="hx-die${x === 10 ? ' crit' : x >= 6 ? ' hit' : ''}">${x}</span>`).join('')
  try {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="hx-chat hx-chat-roll">
        <div class="hx-chat-head"><i class="fa-solid fa-building-columns"></i> Mortgage application</div>
        <div>${esc(listing)}: a loan of ${esc(usd(loan))} (cost ${rating})</div>
        <div class="hx-chat-foot">Finance + Resources: ${pool} ${pool === 1 ? 'die' : 'dice'} · Difficulty ${difficulty}</div>
        <div class="hx-chat-dice">${dice}</div>
        <div class="hx-chat-result ${ok ? 'ok' : 'fail'}">${successes} ${successes === 1 ? 'success' : 'successes'}: ${ok ? 'Approved. The offer goes to the seller.' : `${lenderName()} turned it down. Try again tomorrow night, or pay in full.`}</div>
      </div>`,
      rolls: [roll],
      flags: { [MODULE_ID]: { financeRoll: true } }
    })
  } catch (err) {
    console.warn(`${MODULE_ID} | couldn't post the roll to chat`, err)
  }
  return { pool, difficulty, values, successes, ok }
}

/* ------------------------------------------------------------- side effects */

let phoneRef = null
export function setPhone (p) { phoneRef = p }
const phone = () => phoneRef ?? game.modules.get('vtm-chronicle-phone')?.api ?? null

function wire (type, data) {
  try { game.modules.get('vtm-chronicle-core')?.api?.wire?.emit(type, { source: MODULE_ID, icon: 'fa-solid fa-key', ...data }) } catch { /* optional */ }
}

/* 0.4.0: the Inbox tab. Every message the app sends an owner is kept (newest first, 150 at most). */
let inboxQueue = Promise.resolve()
export function getInbox () {
  try { const v = game.settings.get(MODULE_ID, 'inbox'); return Array.isArray(v?.items) ? v.items : [] } catch { return [] }
}
function keepInInbox (ownerId, title, body, params) {
  if (!game.user?.isGM || !ownerId) return
  inboxQueue = inboxQueue.then(async () => {
    const items = [{ id: rid(), at: Date.now(), ownerId: String(ownerId), title: String(title ?? '').slice(0, 80), body: String(body ?? '').slice(0, 400), propId: params?.propId ?? null }, ...getInbox()].slice(0, 150)
    try { await game.settings.set(MODULE_ID, 'inbox', { items }) } catch (err) { console.warn(`${MODULE_ID} | inbox`, err) }
  })
  return inboxQueue
}
/** The Inbox for a character: their own messages and their coteries'. */
export function inboxFor (actor) {
  if (!actor) return []
  const ids = new Set([actor.id, ...coteriesOf(actor).map(c => c.id)])
  return getInbox().filter(m => ids.has(m.ownerId))
}

async function notify (ownerId, title, body, params = null) {
  await keepInInbox(ownerId, title, body, params)
  const p = phone()
  if (!p?.pushNotification) return
  for (const user of audience(ownerId)) {
    try { await p.pushNotification({ title, body, icon: 'fa-brands fa-airbnb', appId: MODULE_ID, params }, user) } catch (err) { console.warn(`${MODULE_ID} | notification failed`, err) }
  }
}

async function alertStoryteller (title, body) {
  if (!game.user?.isGM) return
  try {
    const toast = game.modules.get('vtm-chronicle-core')?.api?.ui?.toast
    if (toast) toast(body, { title, icon: 'fa-solid fa-key' })
    else ui.notifications?.info(`${title}: ${body}`)
  } catch { /* no UI */ }
  try { await phone()?.pushNotification?.({ title, body, icon: 'fa-brands fa-airbnb', appId: MODULE_ID, params: { screen: 'inbox' } }, game.user) } catch { /* optional */ }
  try {
    if (typeof ChatMessage === 'undefined') return
    await ChatMessage.create({
      content: `<div class="hx-chat"><div class="hx-chat-head"><i class="fa-solid fa-key"></i> ${esc(title)}</div><div>${esc(body)}</div><div class="hx-chat-foot">Open Airbnb on your phone to answer.</div></div>`,
      whisper: game.users.filter(u => u.isGM).map(u => u.id),
      speaker: { alias: realtorName() }
    })
  } catch { /* optional */ }
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const locOf = (prop) => Number.isFinite(prop.lat) ? { lat: prop.lat, lng: prop.lng, label: prop.name } : null

/** Take money for a deal: checking first, savings covering the rest (the Bank's bill payment). */
async function takePayment (actorId, amount, payee, meta) {
  const bank = modApi(BANK_ID)
  if (!(amount > 0) || !bank) return { status: 'paid' }
  if (bank.payBill) return bank.payBill({ actorId, payee, amount, meta, from: 'checking' })
  if (bank.charge) { await bank.charge({ actorId, amount, from: payee, meta }); return { status: 'paid' } }
  return { status: 'paid' }
}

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

/* ----- the sheet */

/** The Haven / Herd ratings already on a sheet (backgrounds or merits named so), to warn before adding more. */
export function sheetBackgrounds (actor) {
  const out = { haven: 0, herd: 0 }
  for (const i of itemsOf(actor)) {
    if (i.type !== 'feature') continue
    const pts = Number(i.system?.points) || 0
    if (/^\s*haven/i.test(i.name ?? '')) out.haven = Math.max(out.haven, pts)
    if (/herd/i.test(i.name ?? '')) out.herd = Math.max(out.herd, pts)
  }
  return out
}

function itemsOf (actor) {
  const list = actor?.items?.contents ?? actor?.items
  return Array.isArray(list) ? list : (list?.[Symbol.iterator] ? [...list] : [])
}

const featureCache = new Map()

/**
 * A merit, flaw or background by name, as item data to copy: from the world's Items, then from any
 * Item compendium (the chronicle library first). null when nobody has one by that name.
 */
async function findFeature (name, kind) {
  const want = String(name ?? '').trim().toLowerCase()
  if (!want) return null
  const key = `${kind}:${want}`
  if (featureCache.has(key)) return featureCache.get(key)
  const fits = (e) => e.type === 'feature' && String(e.name ?? '').trim().toLowerCase() === want
  const better = (list) => list.find(e => (e.system?.featuretype ?? e['system.featuretype']) === kind) ?? list[0] ?? null
  let found = null
  try {
    const world = better((game.items?.contents ?? []).filter(fits))
    if (world) found = world.toObject()
  } catch { /* fine */ }
  if (!found) {
    const packs = (game.packs?.contents ?? [...(game.packs ?? [])]).filter(p => p.documentName === 'Item')
      .sort((a, b) => (b.collection.startsWith('vtm-chronicle-library') ? 1 : 0) - (a.collection.startsWith('vtm-chronicle-library') ? 1 : 0))
    for (const pack of packs) {
      try {
        const index = await pack.getIndex({ fields: ['type', 'system.featuretype'] })
        const hitEntry = better([...index].filter(fits))
        if (!hitEntry) continue
        const doc = await pack.getDocument(hitEntry._id)
        if (doc) { found = doc.toObject(); break }
      } catch { /* a broken pack */ }
    }
  }
  if (found) featureCache.set(key, found)
  return found
}

/** Item data for one merit, flaw or background a place puts on the sheet, named after the place. */
async function featureData (prop, { name, kind, dots, note }) {
  const base = await findFeature(name, kind)
  const tail = `<p><em>Comes with ${esc(prop.name)}${prop.area ? `, ${esc(prop.area)}` : ''}.${note ? ` ${esc(note)}` : ''} Added by Holdings.</em></p>`
  const data = base ? foundry.utils.deepClone(base) : { name, type: 'feature', system: { description: '' } }
  delete data._id
  delete data._stats
  delete data.folder
  delete data.sort
  data.name = `${name} (${prop.name})`
  data.type = 'feature'
  data.system = { ...(data.system ?? {}), featuretype: kind, points: dots, description: `${data.system?.description ?? ''}${tail}` }
  data.flags = { ...(data.flags ?? {}), [MODULE_ID]: { propId: prop.id, comes: name } }
  return data
}

/** Put a place on its owner's sheet: Haven, Herd, and everything it comes with. Returns the new item ids. */
async function addSheetItems (prop, { comes = true } = {}) {
  const actor = game.actors.get(prop.ownerId)
  if (!actor || typeof actor.createEmbeddedDocuments !== 'function') return []
  const items = []
  const desc = `<p>${esc(prop.name)}${prop.area ? `, ${esc(prop.area)}` : ''}. Added by Holdings.</p>`
  const haven = effectiveHaven(prop)
  if (haven > 0 && prop.uses.includes('live')) items.push({ name: `Haven (${prop.name})`, type: 'feature', system: { featuretype: 'background', points: haven, description: desc }, flags: { [MODULE_ID]: { propId: prop.id, haven: true } } })
  if (prop.herd > 0) items.push({ name: `Herd (${prop.name})`, type: 'feature', system: { featuretype: 'background', points: prop.herd, description: desc }, flags: { [MODULE_ID]: { propId: prop.id } } })
  if (comes) for (const c of prop.comes) items.push(await featureData(prop, c))
  if (!items.length) return []
  try {
    const made = await actor.createEmbeddedDocuments('Item', items)
    return made.map(i => i.id)
  } catch (err) {
    console.warn(`${MODULE_ID} | could not add to ${actor.name}'s sheet`, err)
    return []
  }
}

/** One more item on the sheet for a place (an upgrade's merit). */
async function addSheetFeature (prop, spec) {
  const actor = game.actors.get(prop.ownerId)
  if (!actor || typeof actor.createEmbeddedDocuments !== 'function') return []
  try {
    const made = await actor.createEmbeddedDocuments('Item', [await featureData(prop, spec)])
    return made.map(i => i.id)
  } catch { return [] }
}

async function removeSheetItems (prop) {
  const actor = game.actors.get(prop.ownerId)
  if (!actor || !prop.sheetItemIds.length) return
  const ids = prop.sheetItemIds.filter(id => actor.items?.get?.(id))
  if (ids.length) { try { await actor.deleteEmbeddedDocuments('Item', ids) } catch { /* fine */ } }
}

/** Keep the Haven background Holdings added in step with a damaged or repaired haven. */
async function syncHavenDots (prop) {
  const actor = game.actors.get(prop.ownerId)
  if (!actor) return
  const ids = prop.sheetItemIds.filter(id => {
    const item = actor.items?.get?.(id)
    return item && (item.getFlag?.(MODULE_ID, 'haven') ?? item.flags?.[MODULE_ID]?.haven)
  })
  if (!ids.length || typeof actor.updateEmbeddedDocuments !== 'function') return
  try { await actor.updateEmbeddedDocuments('Item', ids.map(_id => ({ _id, 'system.points': Math.max(0, effectiveHaven(prop)) }))) } catch { /* fine */ }
}

/* ----- Lifestyle: rent, mortgage, tax and running costs as bills */

const billSource = (prop) => `holdings:${prop.id}`

async function addBills (prop, actorId, costs) {
  const life = modApi(LIFE_ID)
  if (!life?.addBill || !actorId || !costs.length) return []
  const out = []
  for (const c of costs) {
    try {
      const bill = await life.addBill(actorId, {
        kind: c.kind,
        name: c.name,
        payee: c.kind === 'rent' ? realtorName() : c.kind === 'mortgage' ? lenderName() : c.kind === 'tax' ? 'Clark County Treasurer' : prop.name,
        amount: c.amount,
        every: c.every,
        autopay: true,
        from: 'checking',
        locked: true,
        source: billSource(prop),
        note: `Holdings: ${prop.name}`.slice(0, 140)
      })
      if (bill?.id) out.push({ id: bill.id, kind: c.kind })
    } catch (err) { console.warn(`${MODULE_ID} | could not add a bill`, err) }
  }
  return out
}

async function removeBills (prop, { kind = null } = {}) {
  const life = modApi(LIFE_ID)
  const actorId = prop.billActorId
  if (!life || !actorId) return
  try {
    if (!kind && life.removeBySource) await life.removeBySource(actorId, billSource(prop))
    else for (const b of prop.bills.filter(x => !kind || x.kind === kind)) await life.removeBill?.(actorId, b.id)
  } catch { /* fine */ }
}

/* ----- Heat */

/** An owner's Heat (0-5): the character's own, or the hottest member of a coterie. */
function heatOf (ownerId) {
  const heat = modApi(HEAT_ID)
  if (!heat?.get) return 0
  let level = 0
  for (const a of membersOf(ownerId)) { try { level = Math.max(level, Number(heat.get(a.id)?.level) || 0) } catch { /* fine */ } }
  return level
}

/* ------------------------------------------------------------------ the ops */

function logLine (state, text) {
  state.log.unshift({ at: Date.now(), text: String(text).slice(0, 200) })
}

function remember (state, prop, how, amount = 0) {
  state.recent.unshift({ at: Date.now(), name: prop.name, type: prop.type, ownerId: prop.ownerId, how, amount })
}

/** Make a place from a listing and do everything that comes with it. */
async function acquire (state, { listing, ownerId, how, tenure = 'own', useList = null, paid, loan = 0, costs = [], billActorId = null, sheet = true, bills = true, pin = true }) {
  const prop = normalizeProp({
    ...listing, id: rid(), listingId: listing.id, ownerId, how, tenure, uses: useList ?? defaultUses(listing.type),
    paid, loan, costs, at: Date.now(), take: 0, vessels: 0, upgrades: [], billActorId
  })
  prop.vessels = prop.herd
  if (pin) prop.pin = await placePin(prop)
  if (sheet) prop.sheetItemIds = await addSheetItems(prop)
  if (bills && billActorId) prop.bills = await addBills(prop, billActorId, prop.costs)
  state.props.push(prop)
  return prop
}

const ownerName = (id) => game.actors.get(id)?.name ?? 'Someone'
const nightNow = (state) => state.lastNight ?? Math.floor((state.lastRunAt || 0) / 86400000)

/** Let a place go: map pin, sheet items and bills go with it. */
async function letGo (state, idx, how, amount = 0) {
  const prop = state.props[idx]
  await removePin(prop)
  await removeSheetItems(prop)
  await removeBills(prop)
  state.props.splice(idx, 1)
  state.requests = state.requests.filter(r => r.propId !== prop.id)
  for (const [jobId, j] of Object.entries(state.jobs)) if (j?.propId === prop.id) delete state.jobs[jobId]
  remember(state, prop, how, amount)
  return prop
}

export const PICTURE_DIR = () => `worlds/${game.world.id}/assets/holdings`

/** Save a picture (a data: URL) into the world's Holdings folder. Returns its path, or '' if it couldn't. */
export async function savePicture (dataUrl, name) {
  try {
    const m = /^data:(image\/(png|jpe?g|webp|gif|avif));base64,/i.exec(String(dataUrl))
    if (!m) return ''
    const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker
    const dir = PICTURE_DIR()
    for (const part of ['assets', 'assets/holdings']) await FP.createDirectory('data', `worlds/${game.world.id}/${part}`).catch(() => {})
    const blob = await (await fetch(dataUrl)).blob()
    const ext = m[2].toLowerCase() === 'jpeg' ? 'jpg' : m[2].toLowerCase()
    const file = new File([blob], `${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'place'}-${Date.now().toString(36)}.${ext}`, { type: m[1] })
    const res = await FP.upload('data', dir, file, {}, { notify: false })
    return res?.path ?? `${dir}/${file.name}`
  } catch (err) {
    console.warn(`${MODULE_ID} | couldn't save the picture`, err)
    return ''
  }
}

const OPS = {
  /**
   * A player makes an offer (rent, mortgage, buy outright), stakes a claim, asks for an upgrade, a
   * repair or to pay off the mortgage, or puts a place up for sale. A mortgage carries the roll the
   * player's client made.
   */
  async ask ({ kind, actorId, ownerId = null, listingId = null, propId = null, upgradeId = null, note = '', tenure = null, uses: useList = null, roll = null }, user) {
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
      const t = kind === 'claim' ? 'squat' : tenureOf(tenure ?? (listing.price ? 'own' : 'rent'))
      const okUses = Array.isArray(useList) ? useList.filter(u => USES[u]) : null
      const deal = dealFor(actor, listing, t, okUses?.length ? okUses : null)
      if (!deal.check.ok) return { status: deal.check.reason }
      if (deal.check.needsRoll) {
        const night = nightNow(state)
        if (state.denials.some(d => d.actorId === actorId && d.listingId === listing.id && d.night === night)) return { status: 'deniedTonight' }
        if (!roll || !Number.isFinite(Number(roll.successes))) return { status: 'needRoll' }
        if (Number(roll.successes) < deal.check.difficulty) {
          state.denials.unshift({ actorId, listingId: listing.id, night, at: Date.now() })
          await saveState(state)
          wire('holdings.denied', { title: `${actor.name} was turned down for a mortgage on ${listing.name}`, actorId, severity: 'warn', data: { listingId: listing.id } })
          return { status: 'denied' }
        }
      }
      Object.assign(req, {
        listingId: listing.id, ownerId: owner.id, price: deal.upfront, name: listing.name, tenure: t,
        uses: okUses?.length ? okUses : defaultUses(listing.type), loan: deal.loan, costs: deal.costs,
        roll: roll ? { pool: Number(roll.pool) || 0, difficulty: Number(roll.difficulty) || 0, successes: Number(roll.successes) || 0, values: (roll.values ?? []).slice(0, 20) } : null
      })
      const forWho = owner.id !== actor.id ? ` for ${owner.name}` : ''
      what = t === 'squat'
        ? `${actor.name} wants to claim ${listing.name}${forWho}`
        : t === 'rent'
          ? `${actor.name} wants to rent ${listing.name}${forWho}, ${usd(deal.costs[0]?.amount ?? 0)} a ${listing.rentEvery}`
          : t === 'mortgage'
            ? `${actor.name} wants to buy ${listing.name} with a mortgage${forWho}: ${usd(deal.upfront)} down, ${usd(deal.loan)} loan (approved on the roll)`
            : `${actor.name} wants to buy ${listing.name} outright${forWho}, ${usd(deal.upfront)}`
    } else if (['upgrade', 'sell', 'repair', 'payoff'].includes(kind)) {
      const prop = state.props.find(p => p.id === propId)
      if (!prop || !mayManage(prop, user, actor)) return { status: 'error' }
      if (state.requests.some(r => r.propId === prop.id && r.kind === kind && (kind !== 'upgrade' || r.upgradeId === upgradeId))) return { status: 'already' }
      if (kind === 'upgrade') {
        const up = UPGRADES[upgradeId]
        if (!up || !up.types.includes(prop.type) || prop.upgrades.includes(upgradeId)) return { status: 'error' }
        Object.assign(req, { propId: prop.id, upgradeId, price: up.cost, name: `${up.label}, ${prop.name}` })
        what = `${actor.name} asked for ${up.label} at ${prop.name}, ${usd(up.cost)}`
      } else if (kind === 'repair') {
        if (!prop.damaged) return { status: 'error' }
        Object.assign(req, { propId: prop.id, price: repairCost(prop), name: `Repairs, ${prop.name}` })
        what = `${actor.name} wants ${prop.name} fixed up, ${usd(req.price)}`
      } else if (kind === 'payoff') {
        if (prop.tenure !== 'mortgage' || !prop.loan) return { status: 'error' }
        const m = moneyFacts(actor)
        if (m && m.funds < prop.loan) return { status: 'short' }
        Object.assign(req, { propId: prop.id, price: prop.loan, name: `Pay off ${prop.name}` })
        what = `${actor.name} wants to pay off the mortgage on ${prop.name}, ${usd(prop.loan)}`
      } else {
        Object.assign(req, { propId: prop.id, price: resaleValue(prop), name: prop.name })
        what = prop.tenure === 'rent' ? `${actor.name} wants to give up the lease on ${prop.name}` : `${actor.name} wants to sell ${prop.name}${req.price ? ` (about ${usd(req.price)})` : ''}`
      }
    } else return { status: 'error' }
    req.title = what
    state.requests.unshift(req)
    await saveState(state)
    wire('holdings.offer', { title: what, detail: req.note, actorId, data: { kind, tenure: req.tenure ?? null, amount: req.price ?? 0 } })
    if (setting('autoApprove') && (kind === 'buy' || kind === 'claim')) {
      const res = await OPS.stApprove({ requestId: req.id, sheet: true, bills: true })
      if (res.status === 'ok') return { status: 'closed', propId: res.propId }
    }
    await alertStoryteller('Airbnb', what)
    return { status: 'sent', requestId: req.id }
  },

  /** A player takes back an offer they made. */
  async withdraw ({ requestId }, user) {
    const state = getState()
    const req = state.requests.find(r => r.id === requestId)
    if (!req) return { status: 'error' }
    const actor = game.actors.get(req.actorId)
    if (!user?.isGM && !actor?.testUserPermission?.(user, 'OWNER')) return { status: 'error' }
    state.requests = state.requests.filter(r => r.id !== requestId)
    await saveState(state)
    return { status: 'ok' }
  },

  /** Collect the takings: the safe goes into the collector's Cash wallet (a ledger: their cash on hand). */
  async collect ({ propId, actorId }, user) {
    const state = getState()
    const prop = state.props.find(p => p.id === propId)
    const actor = game.actors.get(actorId)
    if (!prop || !actor || !mayManage(prop, user, actor)) return { status: 'error' }
    const amount = prop.take
    if (!(amount > 0)) return { status: 'empty' }
    const b = modApi(BANK_ID)
    if (b?.deposit) {
      const res = await b.deposit({ actorId: actor.id, amount, from: prop.name, meta: 'Takings', account: 'cash' })
      if (res?.status && res.status !== 'ok') return { status: 'error' }
    }
    prop.take = 0
    logLine(state, `${actor.name} collected ${usd(amount)} from ${prop.name}`)
    await saveState(state)
    wire('holdings.collected', { title: `${actor.name} collected ${usd(amount)} from ${prop.name}`, actorId: actor.id, severity: 'good', location: locOf(prop), data: { amount, propId: prop.id, banked: !!b?.deposit, cash: true } })
    return { status: 'ok', amount, banked: !!b?.deposit }
  },

  /**
   * Put cash from the wallet into Checking through a front or a club, as the business's takings.
   * Up to three nights of its takings a night is clean; more than that gets reported (Heat +1).
   */
  async bankIt ({ propId, actorId, amount }, user) {
    const state = getState()
    const prop = state.props.find(p => p.id === propId)
    const actor = game.actors.get(actorId)
    if (!prop || !actor || !mayManage(prop, user, actor)) return { status: 'error' }
    if (!['front', 'club'].includes(prop.type) || !prop.uses.includes('run')) return { status: 'error' }
    const bank = modApi(BANK_ID)
    const m = moneyFacts(actor)
    if (!bank?.payBill || !bank?.deposit || !m || m.style === 'ledger') return { status: 'noBank' }
    const want = Math.round(Number(amount) || 0)
    if (!(want > 0)) return { status: 'error' }
    if (want > m.cash) return { status: 'shortCash' }
    const room = cleanRoom(prop)
    const out = await bank.payBill({ actorId: actor.id, payee: prop.name, amount: want, meta: 'Into the register', from: 'cash' })
    if (!['paid', 'covered'].includes(out?.status)) return { status: 'error' }
    await bank.deposit({ actorId: actor.id, amount: want, from: prop.name, meta: 'Business deposit', account: 'checking' })
    prop.laundered = (prop.laundered || 0) + want
    const flagged = want > room
    logLine(state, `${actor.name} banked ${usd(want)} through ${prop.name}${flagged ? ' (reported)' : ''}`)
    await saveState(state)
    if (flagged) {
      try { await modApi(HEAT_ID)?.raise?.(actor.id, 1, `A cash deposit through ${prop.name} the bank had to report`, { source: MODULE_ID }) } catch { /* no Heat */ }
    }
    wire('holdings.laundered', { title: `${actor.name} banked ${usd(want)} through ${prop.name}`, detail: flagged ? 'Too much in one night: the bank filed a report.' : 'Clean.', actorId: actor.id, severity: flagged ? 'warn' : 'good', data: { amount: want, propId: prop.id, flagged } })
    return { status: 'ok', amount: want, flagged }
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
    wire('holdings.fed', { title: `${actor.name} fed at ${prop.name}`, detail: bagged ? 'Bagged blood.' : 'One of the regulars.', actorId: actor.id, icon: 'fa-solid fa-droplet', location: locOf(prop) })
    return { status: 'ok', hungerAfter: res.hungerAfter, left: prop.vessels }
  },

  /** What a place is for (live in, run, rent out). Running a business carries its running costs. */
  /** The haven side of a place: who sleeps there, its merits and flaws, what it's like, the owners' notes. */
  async setHaven ({ propId, actorId = null, patch = {} }, user) {
    const state = getState()
    const i = state.props.findIndex(p => p.id === propId)
    const prop = state.props[i]
    if (!prop) return { status: 'error' }
    if (!user?.isGM && !mayManage(prop, user, game.actors.get(actorId))) return { status: 'error' }
    const next = { ...prop }
    if (Array.isArray(patch.sleepers)) {
      const ok = new Set(sleeperChoices(prop).map(a => a.id))
      next.sleepers = patch.sleepers.map(String).filter(id => user?.isGM ? !!game.actors.get(id) : ok.has(id))
    }
    if (Array.isArray(patch.traits)) next.traits = patch.traits
    if (patch.havenText != null) next.havenText = String(patch.havenText)
    if (patch.ownerNotes != null) next.ownerNotes = String(patch.ownerNotes)
    state.props[i] = normalizeProp(next)
    await saveState(state)
    return { status: 'ok' }
  },

  /**
   * A picture for a place (or, for the GM, a listing). `img` is a path or URL; `dataUrl` is a picture the
   * player dropped or chose on their own computer, which the lead GM saves into the world's folder first.
   */
  async setPicture ({ propId = null, listingId = null, actorId = null, img = null, dataUrl = null, name = 'place' }, user) {
    const state = getState()
    const prop = propId ? state.props.find(p => p.id === propId) : null
    const listing = !prop && listingId ? state.listings.find(l => l.id === listingId) : null
    if (!prop && !listing) return { status: 'error' }
    if (listing && !user?.isGM) return { status: 'error' }
    if (prop && !user?.isGM && !mayManage(prop, user, game.actors.get(actorId))) return { status: 'error' }
    let path = img == null ? null : String(img).trim()
    if (dataUrl) {
      path = await savePicture(dataUrl, name)
      if (!path) return { status: 'uploadFailed' }
    }
    if (path == null) return { status: 'error' }
    const target = prop ?? listing
    target.img = path
    const clean = prop ? normalizeProp(target) : normalizeListing(target)
    if (path && !clean.img) return { status: 'badImage' }
    if (prop) state.props[state.props.indexOf(prop)] = clean
    else state.listings[state.listings.indexOf(listing)] = clean
    await saveState(state)
    return { status: 'ok', img: clean.img }
  },

  async setUses ({ propId, actorId, uses: useList }, user) {
    const state = getState()
    const prop = state.props.find(p => p.id === propId)
    const actor = game.actors.get(actorId)
    if (!prop || !actor || !mayManage(prop, user, actor)) return { status: 'error' }
    const next = [...new Set((Array.isArray(useList) ? useList : []).filter(u => USES[u]))]
    if (!next.length) return { status: 'error' }
    const wasRun = prop.uses.includes('run')
    prop.uses = next
    const nowRun = next.includes('run')
    if (prop.type !== 'haven' && wasRun !== nowRun) {
      const upkeep = upkeepOf(prop)
      if (nowRun && upkeep) {
        const cost = { kind: 'upkeep', name: `Running costs: ${prop.name}`, amount: upkeep, every: 'month' }
        prop.costs = [...prop.costs.filter(c => c.kind !== 'upkeep'), cost]
        if (prop.billActorId) prop.bills = [...prop.bills, ...(await addBills(prop, prop.billActorId, [cost]))]
      } else if (!nowRun) {
        await removeBills(prop, { kind: 'upkeep' })
        prop.costs = prop.costs.filter(c => c.kind !== 'upkeep')
        prop.bills = prop.bills.filter(b => b.kind !== 'upkeep')
      }
    }
    await saveState(state)
    return { status: 'ok' }
  },

  /* ----- Storyteller only from here ----- */

  /** Say yes to a request. charge: what to take (default: the request's amount). sheet: Haven, Herd and what it comes with. bills: put them on Lifestyle. */
  async stApprove ({ requestId, charge = null, sheet = true, bills = true }) {
    const state = getState()
    const req = state.requests.find(r => r.id === requestId)
    if (!req) return { status: 'error' }
    const amount = Math.max(0, Math.round(Number(charge ?? req.price) || 0))
    const payer = req.actorId
    if (req.kind === 'buy' || req.kind === 'claim') {
      const listing = state.listings.find(l => l.id === req.listingId)
      if (!listing || state.props.some(p => p.listingId === listing.id)) { state.requests = state.requests.filter(r => r.id !== requestId); await saveState(state); return { status: 'taken' } }
      const tenure = req.kind === 'claim' ? 'squat' : tenureOf(req.tenure ?? 'own')
      const costs = Array.isArray(req.costs) ? req.costs : terms(listing, tenure).costs
      if (amount > 0) {
        const paid = await takePayment(payer, amount, tenure === 'rent' ? realtorName() : realtorName(), tenure === 'rent' ? `First payment and deposit, ${listing.name}` : tenure === 'mortgage' ? `Down payment, ${listing.name}` : listing.name)
        if (paid?.status === 'declined' || paid?.status === 'offline' || paid?.status === 'error') return { status: 'declined', reason: paid?.reason ?? paid?.status }
      }
      const how = tenure === 'squat' ? 'claimed' : tenure === 'rent' ? 'rented' : 'bought'
      const prop = await acquire(state, {
        listing, ownerId: req.ownerId ?? payer, how, tenure, useList: req.uses, paid: tenure === 'mortgage' ? (listing.price || amount) : amount,
        loan: tenure === 'mortgage' ? (req.loan ?? Math.max(0, listing.price - amount)) : 0, costs, billActorId: payer, sheet, bills
      })
      const losers = state.requests.filter(r => r.listingId === listing.id && r.id !== requestId)
      state.requests = state.requests.filter(r => r.listingId !== listing.id)
      logLine(state, `${ownerName(prop.ownerId)} ${how} ${prop.name}`)
      await saveState(state)
      const body = tenure === 'squat'
        ? `${prop.name} is yours now. Nobody is going to argue.`
        : tenure === 'rent'
          ? `${realtorName()}: the lease on ${prop.name} is signed. Here are your keys.`
          : `${realtorName()}: ${prop.name} is yours. Here are your keys.`
      await notify(prop.ownerId, tenure === 'squat' ? 'It\'s yours' : 'Keys', body, { propId: prop.id })
      for (const l of losers) await notify(l.ownerId ?? l.actorId, 'Listing closed', `${listing.name} went to someone else.`)
      wire(`holdings.${how}`, { title: `${ownerName(prop.ownerId)} ${how} ${prop.name}${amount ? `, ${usd(amount)}` : ''}`, detail: `${TYPES[prop.type].label} · ${TENURES[tenure].label}`, actorId: payer, severity: 'good', location: locOf(prop), data: { amount, propId: prop.id, type: prop.type, tenure } })
      return { status: 'ok', propId: prop.id }
    }
    const idx = state.props.findIndex(p => p.id === req.propId)
    if (idx < 0) { state.requests = state.requests.filter(r => r.id !== requestId); await saveState(state); return { status: 'error' } }
    const prop = state.props[idx]
    if (req.kind === 'sell') {
      const b = modApi(BANK_ID)
      if (amount > 0 && b?.deposit) await b.deposit({ actorId: payer, amount, from: realtorName(), meta: `Sale of ${prop.name}` })
      await letGo(state, idx, prop.tenure === 'rent' ? 'leaseEnded' : 'sold', amount)
      logLine(state, `${ownerName(prop.ownerId)} ${prop.tenure === 'rent' ? 'gave up' : 'sold'} ${prop.name}`)
      await saveState(state)
      await notify(prop.ownerId, prop.tenure === 'rent' ? 'Lease ended' : 'Sold', prop.tenure === 'rent' ? `You handed back the keys to ${prop.name}.` : `${prop.name} is sold${amount ? ` for ${usd(amount)}` : ''}.`)
      wire('holdings.sold', { title: `${ownerName(prop.ownerId)} ${prop.tenure === 'rent' ? 'gave up the lease on' : 'sold'} ${prop.name}${amount ? `, ${usd(amount)}` : ''}`, actorId: payer, data: { amount, propId: prop.id } })
      return { status: 'ok' }
    }
    if (amount > 0) {
      const paid = await takePayment(payer, amount, req.kind === 'payoff' ? lenderName() : req.kind === 'repair' ? 'Contractor' : (UPGRADES[req.upgradeId]?.label ?? 'Contractor'), prop.name)
      if (paid?.status === 'declined' || paid?.status === 'offline' || paid?.status === 'error') return { status: 'declined', reason: paid?.reason ?? paid?.status }
    }
    let line = ''
    if (req.kind === 'upgrade') {
      prop.upgrades = [...new Set([...prop.upgrades, req.upgradeId])]
      const merit = UPGRADES[req.upgradeId]?.merit
      if (merit && sheet) prop.sheetItemIds = [...prop.sheetItemIds, ...(await addSheetFeature(prop, { name: merit, kind: 'merit', dots: 1, note: UPGRADES[req.upgradeId].label }))]
      line = `${UPGRADES[req.upgradeId]?.label} is in.`
    } else if (req.kind === 'repair') {
      prop.damaged = false
      await syncHavenDots(prop)
      line = 'Fixed up. It\'s home again.'
    } else if (req.kind === 'payoff') {
      await removeBills(prop, { kind: 'mortgage' })
      prop.bills = prop.bills.filter(b => b.kind !== 'mortgage')
      prop.costs = prop.costs.filter(c => c.kind !== 'mortgage')
      prop.paid = (prop.paid || 0)
      prop.loan = 0
      prop.tenure = 'own'
      line = 'Paid off. It\'s all yours.'
    } else return { status: 'error' }
    state.requests = state.requests.filter(r => r.id !== requestId)
    logLine(state, `${prop.name}: ${req.name}`)
    await saveState(state)
    await notify(prop.ownerId, prop.name, line, { propId: prop.id })
    wire(`holdings.${req.kind === 'upgrade' ? 'upgraded' : req.kind === 'repair' ? 'repaired' : 'paidOff'}`, { title: `${prop.name}: ${req.name}${amount ? `, ${usd(amount)}` : ''}`, actorId: payer, data: { amount, propId: prop.id } })
    return { status: 'ok' }
  },

  async stDecline ({ requestId, reason = '' }) {
    const state = getState()
    const req = state.requests.find(r => r.id === requestId)
    if (!req) return { status: 'error' }
    state.requests = state.requests.filter(r => r.id !== requestId)
    await saveState(state)
    const msg = req.kind === 'buy' ? `Your offer on ${req.name} was turned down.` : req.kind === 'claim' ? `${req.name}: someone already has a claim on it.` : `${req.name}: not tonight.`
    await notify(req.ownerId ?? req.actorId, req.kind === 'buy' ? realtorName() : 'Airbnb', reason ? `${msg} "${String(reason).slice(0, 120)}"` : msg)
    return { status: 'ok' }
  },

  /** Hand a listing to a character or coterie with no offer (free, owned outright, no bills unless asked). */
  async stGrant ({ listingId, ownerId, sheet = true, tenure = 'own', bills = false, quiet = false }) {
    const state = getState()
    const listing = state.listings.find(l => l.id === listingId)
    if (!listing || !game.actors.get(ownerId) || state.props.some(p => p.listingId === listing.id)) return { status: 'error' }
    const owner = game.actors.get(ownerId)
    const billActor = owner.type === 'group' ? null : owner.id
    const t = tenureOf(tenure)
    const prop = await acquire(state, { listing, ownerId, how: 'granted', tenure: t, paid: 0, loan: t === 'mortgage' ? Math.round(listing.price * 0.8) : 0, costs: terms(listing, t).costs, billActorId: billActor, sheet, bills: bills && !!billActor })
    state.requests = state.requests.filter(r => r.listingId !== listing.id)
    logLine(state, `${ownerName(ownerId)} was given ${prop.name}`)
    await saveState(state)
    // 0.4.8: quiet = the Forge setting up a new character's places (no "Keys" notice)
    if (!quiet) await notify(ownerId, 'Keys', `${prop.name} is yours now.`, { propId: prop.id })
    wire('holdings.granted', { title: `${ownerName(ownerId)} now holds ${prop.name}`, actorId: ownerId, location: locOf(prop), data: { propId: prop.id } })
    return { status: 'ok', propId: prop.id }
  },

  /** Take a place away (lost, seized, burned down, evicted). Sheet items, bills and the pin go with it. */
  async stRemove ({ propId, why = '', how = 'lost', quiet = false }) {
    const state = getState()
    const idx = state.props.findIndex(p => p.id === propId)
    if (idx < 0) return { status: 'error' }
    const prop = await letGo(state, idx, how)
    logLine(state, `${ownerName(prop.ownerId)} lost ${prop.name}`)
    await saveState(state)
    // 0.4.8: the Forge's Undo takes a place back without telling anyone
    if (quiet) return { status: 'ok' }
    await notify(prop.ownerId, prop.name, why ? `Gone. ${why}` : 'It isn\'t yours anymore.')
    wire('holdings.lost', { title: `${ownerName(prop.ownerId)} lost ${prop.name}`, detail: why, actorId: prop.ownerId, severity: 'warn', data: { propId, how } })
    return { status: 'ok' }
  },

  /** A raid, a robbery, a shakedown. Empties the safe (security halves it, a ghoul keeps it); a business closes, a haven is damaged. */
  async stHit ({ propId, why = '', closeFor = CLOSED_NIGHTS }) {
    const state = getState()
    const idx = state.props.findIndex(p => p.id === propId)
    if (idx < 0) return { status: 'error' }
    const before = state.props[idx]
    const res = before.type === 'haven' ? raid(before) : hit(before, { closeFor })
    state.props[idx] = res.prop
    const prop = res.prop
    if (res.damaged) await syncHavenDots(prop)
    const reason = String(why || '').slice(0, 160)
    logLine(state, `${prop.name} was hit${res.lost ? `, ${usd(res.lost)} gone` : ''}`)
    await saveState(state)
    await tellHit(prop, res, reason)
    return { status: 'ok', lost: res.lost }
  },

  /** Change a place by hand (takings, regulars, closed nights, name, note, the numbers, tenure, damage). */
  async stEditProp ({ propId, patch = {} }) {
    const state = getState()
    const idx = state.props.findIndex(p => p.id === propId)
    if (idx < 0) return { status: 'error' }
    const keep = ['name', 'area', 'address', 'city', 'blurb', 'cash', 'herd', 'haven', 'take', 'vessels', 'closed', 'note', 'upgrades', 'img', 'lat', 'lng', 'tenure', 'uses', 'damaged', 'loan', 'comes', 'sleepers', 'traits', 'havenText', 'ownerNotes']
    const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => keep.includes(k)))
    const was = state.props[idx]
    state.props[idx] = normalizeProp({ ...was, ...clean })
    if (was.damaged !== state.props[idx].damaged || was.haven !== state.props[idx].haven) await syncHavenDots(state.props[idx])
    const now = state.props[idx]
    if (was.lat !== now.lat || was.lng !== now.lng || was.name !== now.name) {
      await removePin(was)
      now.pin = await placePin(now)
    }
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

  /** 0.4.0: pictures for listings and places: items [{ kind: 'listing'|'prop', id, img, imgs, imgCredit }]. A listing's pictures go to places bought from it that have none. */
  async stPhotos ({ items = [] }) {
    const state = getState()
    let n = 0
    for (const it of items) {
      const list = it.kind === 'prop' ? state.props : state.listings
      const i = list.findIndex(x => x.id === it.id)
      if (i < 0) continue
      const next = { ...list[i], img: it.img ?? list[i].img, imgs: it.imgs ?? list[i].imgs, imgCredit: it.imgCredit ?? list[i].imgCredit }
      list[i] = it.kind === 'prop' ? normalizeProp(next) : normalizeListing(next)
      n++
      if (it.kind !== 'prop') {
        state.props = state.props.map(p => p.listingId === it.id && !p.img ? normalizeProp({ ...p, img: list[i].img, imgs: list[i].imgs, imgCredit: list[i].imgCredit }) : p)
      }
    }
    if (n) await saveState(state)
    return { status: 'ok', count: n }
  },

  /** 0.4.0: the host card and reviews of a listing (and the places bought from it). */
  async stReviews ({ listingId, host = undefined, reviews = undefined }) {
    const state = getState()
    const i = state.listings.findIndex(l => l.id === listingId)
    if (i < 0) return { status: 'error' }
    const patch = {}
    if (host !== undefined) patch.host = normalizeHost(host)
    if (reviews !== undefined) patch.reviews = normalizeReviews(reviews)
    state.listings[i] = normalizeListing({ ...state.listings[i], ...patch })
    state.props = state.props.map(p => p.listingId === listingId ? normalizeProp({ ...p, ...patch }) : p)
    await saveState(state)
    return { status: 'ok' }
  },

  async stDeleteListing ({ listingId }) {
    const state = getState()
    state.listings = state.listings.filter(l => l.id !== listingId)
    state.requests = state.requests.filter(r => r.listingId !== listingId)
    await saveState(state)
    return { status: 'ok' }
  },

  /** Bring in the havens already on player sheets (Haven backgrounds and merits), without touching the sheets. */
  async stImport () {
    const state = getState()
    const linked = new Set(state.props.map(p => p.sheetLinkId).filter(Boolean))
    const made = []
    for (const actor of chronicleActors().filter(a => a.hasPlayerOwner && a.type !== 'group')) {
      for (const item of itemsOf(actor)) {
        if (item.type !== 'feature' || !/^\s*haven/i.test(item.name ?? '') || /no haven/i.test(item.name ?? '')) continue
        const pts = Number(item.system?.points) || 0
        if (pts < 1 || linked.has(item.id) || item.getFlag?.(MODULE_ID, 'propId')) continue
        const inside = /\(([^)]+)\)/.exec(item.name ?? '')?.[1]?.trim()
        const name = inside && inside.length > 2 ? inside : `${actor.name.split(' ')[0]}'s haven`
        const prop = normalizeProp({ id: rid(), name, type: 'haven', haven: pts, ownerId: actor.id, how: 'imported', tenure: 'own', uses: ['live'], at: Date.now(), sheetLinkId: item.id, note: IMPORT_NOTE })
        state.props.push(prop)
        made.push(`${actor.name}: ${name}`)
      }
    }
    if (made.length) {
      logLine(state, `Imported ${made.length} haven${made.length === 1 ? '' : 's'} from sheets`)
      await saveState(state)
    }
    return { status: 'ok', count: made.length, names: made }
  },

  /** Hustle: a job at a place. protect = trouble on the way (fail: it gets hit); collect = someone owes the place (done: cash into the safe). */
  async stJob ({ propId, kind = 'protect', pay = 0 }) {
    const state = getState()
    const prop = state.props.find(p => p.id === propId)
    const jobs = modApi(JOBS_ID)
    if (!prop || !jobs?.create) return { status: 'noJobs' }
    const crew = membersOf(prop.ownerId).map(a => a.id)
    const place = { label: prop.name, area: prop.area, lat: prop.lat, lng: prop.lng }
    const job = kind === 'collect'
      ? { type: 'collect', title: `${prop.name} is owed`, giverName: `${prop.name}, the night manager`, pitch: `A regular ran up a tab at ${prop.name} and stopped answering. Go remind them. Bring it back to the safe.`, place, pay: { cash: Math.round(Number(pay) || 0) }, offeredTo: crew, risk: 2 }
      : { type: 'custom', title: `Trouble at ${prop.name}`, giverName: `${prop.name}, the night manager`, pitch: `Some people came by ${prop.name} asking who owns it. They said they'd be back tonight. Be there.`, steps: [`Get to ${prop.name}`, 'Deal with the visitors', 'Make sure they don\'t come back'], place, pay: { cash: Math.round(Number(pay) || 0) }, offeredTo: crew, risk: 3 }
    const made = await jobs.create(job, { send: true })
    if (!made?.id) return { status: 'error' }
    state.jobs[made.id] = { propId: prop.id, kind, at: Date.now() }
    await saveState(state)
    return { status: 'ok', jobId: made.id }
  },

  /**
   * A night passes for every place: takings pile up, regulars come back, closed places count down,
   * and (with raids on) a place whose owner is hot may be raided.
   * `night` (Night Desk's counter) keeps one night from paying twice.
   */
  async stRunNight ({ night = null, force = false, rng = Math.random } = {}) {
    const state = getState()
    if (!force && night != null && state.lastNight != null && Number(night) <= state.lastNight) return { status: 'already' }
    if (!force && night == null && Date.now() - state.lastRunAt < 6 * 3600 * 1000) return { status: 'already', lastRunAt: state.lastRunAt }
    const results = state.props.map(p => accrue(p))
    state.props = results.map(r => r.prop)
    const raids = []
    const scale = Number(setting('raidScale') ?? 1)
    if (setting('raids') !== false && modApi(HEAT_ID)) {
      for (let i = 0; i < state.props.length; i++) {
        const p = state.props[i]
        if (typeof rng === 'function' && rng() < raidChance(p, heatOf(p.ownerId), scale)) {
          const r = raid(p)
          state.props[i] = r.prop
          raids.push(r)
        }
      }
    }
    if (night != null) state.lastNight = Number(night)
    state.lastRunAt = Date.now()
    const sum = nightSummary(results)
    const byOwner = {}
    const byProp = {}
    for (const r of results) if (r.earned) { byOwner[r.prop.ownerId] = (byOwner[r.prop.ownerId] ?? 0) + r.earned; byProp[r.prop.id] = r.earned }
    state.history.unshift({ night: state.lastNight, at: state.lastRunAt, earned: sum.earned, byOwner, byProp })
    logLine(state, `Night ran: ${usd(sum.earned)} across ${sum.earners} place${sum.earners === 1 ? '' : 's'}${raids.length ? `, ${raids.length} raid${raids.length === 1 ? '' : 's'}` : ''}`)
    await saveState(state)
    for (const r of raids) {
      if (r.damaged) await syncHavenDots(r.prop)
      await tellHit(r.prop, r, r.prop.type === 'haven' ? 'Someone came in while you slept.' : 'Police raid at closing time.', true)
    }
    // One notification per owner, not per place.
    const per = new Map()
    for (const r of results) {
      if (!r.earned && !r.reopened && !r.prop.vessels) continue
      const o = per.get(r.prop.ownerId) ?? { earned: 0, names: [], regulars: 0, reopened: [] }
      o.earned += r.earned
      o.regulars += r.prop.vessels
      if (r.earned) o.names.push(r.prop.name)
      if (r.reopened) o.reopened.push(r.prop.name)
      per.set(r.prop.ownerId, o)
    }
    for (const [ownerId, o] of per) {
      const bits = []
      if (o.earned) bits.push(`${usd(o.earned)} came in while you slept${o.names.length === 1 ? ` at ${o.names[0]}` : ''}.`)
      if (o.regulars) bits.push(`${o.regulars} regular${o.regulars === 1 ? '' : 's'} waiting.`)
      if (o.reopened.length) bits.push(`${o.reopened.join(', ')} open${o.reopened.length === 1 ? 's' : ''} again.`)
      if (bits.length) await notify(ownerId, 'Takings ready', bits.join(' '))
    }
    if (results.length) {
      wire('holdings.night', {
        title: sum.earned ? `Overnight takings: ${usd(sum.earned)} across ${sum.earners} place${sum.earners === 1 ? '' : 's'}` : 'Overnight: nothing came in',
        detail: [sum.wasted ? `${usd(sum.wasted)} lost to full safes.` : '', sum.reopened.length ? `Open again: ${sum.reopened.join(', ')}.` : '', raids.length ? `Raided: ${raids.map(r => r.prop.name).join(', ')}.` : ''].filter(Boolean).join(' '),
        severity: raids.length ? 'warn' : 'good',
        data: { amount: sum.earned, raids: raids.length }
      })
    }
    return { status: 'ok', ...sum, raids: raids.length }
  }
}

/** Tell the owner and the wire about a hit or a raid. */
async function tellHit (prop, res, reason, raided = false) {
  const safeText = prop.type === 'haven'
    ? (res.held ? 'Your ghoul was awake. They found nothing.' : `The place is tossed: Haven down a dot until you fix it.${res.lost ? ` ${usd(res.lost)} gone.` : ''}`)
    : (prop.cash > 0 || res.lost ? (res.lost ? `${usd(res.lost)} gone from the safe.` : 'The safe held.') : 'Someone got in.')
  const body = `${reason ? `${reason} ` : ''}${safeText}${prop.closed ? ` Closed for ${prop.closed} night${prop.closed === 1 ? '' : 's'}.` : ''}`
  await notify(prop.ownerId, `${prop.name} was ${raided ? 'raided' : 'hit'}`, body, { propId: prop.id })
  wire(raided ? 'holdings.raided' : 'holdings.hit', { title: `${prop.name} was ${raided ? 'raided' : 'hit'}${res.lost ? `: ${usd(res.lost)} taken` : ''}`, detail: reason, actorId: prop.ownerId, severity: 'danger', location: locOf(prop), data: { propId: prop.id, lost: res.lost, damaged: !!res.damaged } })
}

const PLAYER_OPS = new Set(['ask', 'withdraw', 'collect', 'feed', 'bankIt', 'setUses', 'setPicture', 'setHaven'])

/* ------------------------------------------------------------ the rest of the suite talking back */

/** Lifestyle: two missed payments on a Holdings rent or mortgage evict; on running costs, the place closes. */
export async function onOverdue (event) {
  if (!isLeadGM()) return
  const source = String(event?.data?.source ?? '')
  if (!source.startsWith('holdings:')) return
  const propId = source.slice(9)
  const state = getState()
  const prop = state.props.find(p => p.id === propId)
  if (!prop) return
  const kind = event.data.kind
  if (kind === 'rent' || kind === 'mortgage') {
    await runQueued(() => OPS.stRemove({ propId, how: kind === 'rent' ? 'evicted' : 'foreclosed', why: kind === 'rent' ? 'Evicted. The locks were changed while you slept.' : 'Foreclosed. The bank has taken it back.' }))
  } else if (kind === 'upkeep') {
    await runQueued(() => OPS.stEditProp({ propId, patch: { closed: Math.max(prop.closed, 3) } }))
    await notify(prop.ownerId, prop.name, 'The suppliers stopped coming and the staff walked. Closed until the bills are paid.', { propId })
  } else if (kind === 'tax') {
    await notify(prop.ownerId, prop.name, 'The county filed a tax lien. Pay it before they take the place.', { propId })
  }
}

/** Hustle: a job at a place was done or blown. */
export async function onJob (event, outcome) {
  if (!isLeadGM()) return
  const jobId = event?.data?.jobId
  const state = getState()
  const link = jobId ? state.jobs[jobId] : null
  if (!link) return
  const prop = state.props.find(p => p.id === link.propId)
  delete state.jobs[jobId]
  await saveState(state)
  if (!prop) return
  if (link.kind === 'protect' && outcome === 'failed') await runQueued(() => OPS.stHit({ propId: prop.id, why: 'The visitors came back and nobody stopped them.' }))
  if (link.kind === 'collect' && outcome === 'done') {
    const bonus = Math.max(500, grossPerNight(prop) * 3)
    await runQueued(() => OPS.stEditProp({ propId: prop.id, patch: { take: prop.take + bonus } }))
    await notify(prop.ownerId, prop.name, `The tab is settled: ${usd(bonus)} back in the safe.`, { propId: prop.id })
  }
}

/* ------------------------------------------------------------ AI listings (GM) */

const KNOWN_FEATURES = [
  'Merits: Business Establishment, Cell, Furcus, Hidden Armory, Holy Ground, House of Leaves, Laboratory, Library, Location, Luxury, Machine Shop, Mobile Shelter, Nightspot, Postern, Security System, Shrine, Stomping Grounds, Surgery, Terrific Acoustics, Warding, Watchmen, Watering Hole, Resilient, Spawning Pool, Guardian, Unusual, Steady Income',
  'Flaws: Compromised (2), Creepy, Haunted, Shared, Secret Lair (2), Total Eyesore, Red-flagged, Obvious Predator (2)'
].join('\n')

/** GM: ask the Forge's AI for new listings from a prompt. Returns checked drafts (not saved). */
export async function askAiListings ({ prompt, count = 3, city = 'Las Vegas' }) {
  const forge = modApi(FORGE_ID)
  if (!forge?.ask) throw new Error('The Forge is not active.')
  if (forge.isConfigured && !forge.isConfigured()) throw new Error('Set up the AI connection first (Forge → Connection tab).')
  const n = Math.max(1, Math.min(6, Math.round(Number(count) || 3)))
  const b = CITY_BOUNDS[city]
  const system = `You write property listings for a Vampire: The Masquerade 5th edition chronicle set in ${city} in 2024. Places are invented but sit in real neighborhoods at real coordinates. Prices are 2024 ${city} dollars. Write like a slick realtor who knows what the buyer really is: short, sensual, a little dangerous. Never mention vampires, blood or the Masquerade outright.`
  const ask = `${String(prompt ?? '').trim() || 'A mix of places.'}

Write ${n} listing${n === 1 ? '' : 's'}. Reply as JSON: {"listings":[{...}]} where each listing has:
- name (string, under 60 characters), type ("haven" | "front" | "club" | "blood"), area (the real neighborhood)
- blurb (2 sentences, under 300 characters)
- price (number, 0 if it can't be bought), rent (number a month, or a week with "rentEvery":"week"; 0 if not for rent), claim (true only for squats nobody sells)
- haven (0-5 Haven dots, havens only), herd (0-5 regulars a night), cash (dollars a night it takes in; havens 0, fronts 80-400, clubs 300-900)
- lat, lng (real coordinates${b ? ` between latitude ${b.south} and ${b.north}, longitude ${b.west} and ${b.east}` : ''})
- comes: 0-3 of [{"name","kind":"merit"|"flaw","dots":1-2,"note":"why, in under 15 words"}], names from this list:
${KNOWN_FEATURES}`
  const out = await forge.ask(ask, { system, json: true, temperature: 0.95, withMemory: true, timeout: 120000, area: 'airbnb' })
  const list = Array.isArray(out?.listings) ? out.listings : Array.isArray(out) ? out : []
  return list.map(raw => fromAi(raw, { city, makeId: () => `ai-${rid()}` })).filter(Boolean).slice(0, n)
}

/**
 * 0.4.0: GM: ask the Forge's AI for a listing's host and a few in-world reviews (Kindred, ghouls and mortals who
 * stayed or drank there). Returns { host, reviews } (not saved).
 */
export async function askAiReviews (listing, { count = 4 } = {}) {
  const forge = modApi(FORGE_ID)
  if (!forge?.ask) throw new Error('The Forge is not active.')
  if (forge.isConfigured && !forge.isConfigured()) throw new Error('Set up the AI connection first (Forge → Connection tab).')
  const n = Math.max(2, Math.min(6, Math.round(Number(count) || 4)))
  const system = `You write the host blurb and guest reviews on a property app, inside a Vampire: The Masquerade 5th edition chronicle set in ${listing.city || 'Las Vegas'} in 2024. Reviews sound like real app reviews: short, casual, specific, some funny, some petty. Kindred reviewers write in code (they never say vampire, blood or Masquerade; they say things like "great for night owls", "the regulars are delicious company", "landlord never asks questions"). Hint at the neighborhood, trouble, who else hangs around, and what the place is really good for.`
  const ask = `The place: ${listing.name} (${listing.type}) in ${listing.area || listing.city}. ${listing.blurb || ''}
It comes with: ${(listing.comes ?? []).map(c => `${c.name} (${c.kind})`).join(', ') || 'nothing special'}.
Selling or letting it: ${realtorName()}.

Reply as JSON: {"host":{"name":"a person's name (the agent or owner)","blurb":"one or two sentences in their own voice, under 200 characters","since":"e.g. Hosting since 2011"},
"reviews":[${n} of {"who":"a first name and last initial, or a handle","kind":"kindred"|"ghoul"|"mortal","stars":1-5,"when":"e.g. October 2024","text":"1-3 sentences, under 260 characters"}]}
Mix the kinds and the stars (mostly 4-5, at least one lower).`
  const out = await forge.ask(ask, { system, json: true, temperature: 1, withMemory: true, timeout: 120000, area: 'airbnb' })
  return { host: normalizeHost(out?.host), reviews: normalizeReviews(out?.reviews) }
}

const HELPER_DEFAULT = 'http://127.0.0.1:30777'
const HELPER_FALLBACKS = ['http://127.0.0.1:30787', 'http://127.0.0.1:30797', 'http://127.0.0.1:30807']
let helperBase = null
/** Scene Scout's helper on this PC, if it's running. */
export async function findScoutHelper () {
  if (helperBase) return helperBase
  let custom = ''
  try { custom = String(game.settings.get('vtm-chronicle-scout', 'helperUrl') ?? '').trim().replace(/\/+$/, '') } catch { /* Scout not installed */ }
  for (const base of [...new Set([custom, HELPER_DEFAULT, ...HELPER_FALLBACKS].filter(Boolean))]) {
    try {
      const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) })
      const h = await res.json()
      if (h?.ok) { helperBase = base; return base }
    } catch { /* not there */ }
  }
  return null
}

/** An Unsplash picture address re-cut wide for a listing (the helper cuts them square for faces). */
export const widePhoto = (url) => String(url ?? '').replace(/([?&])w=\d+&h=\d+&fit=crop&crop=[^&]*/, '$1w=900&h=640&fit=crop&crop=entropy')

/**
 * 0.4.0: GM: photos for every listing (and owned place) that has fewer than `per` pictures, from Unsplash through
 * Scene Scout's helper. Pictures stay on Unsplash (their rules) and keep the photographer's name.
 * Returns { given, places, reason, limited }.
 */
export async function fillPhotos ({ per = 4, all = false } = {}) {
  const base = await findScoutHelper()
  if (!base) return { given: 0, places: 0, reason: 'needs-helper' }
  const state = getState()
  const targets = [
    ...state.listings.filter(l => all || photosOf(l).length < per).map(l => ({ kind: 'listing', p: l })),
    ...state.props.filter(p => !state.listings.some(l => l.id === p.listingId) && (all || photosOf(p).length < per)).map(p => ({ kind: 'prop', p }))
  ]
  if (!targets.length) return { given: 0, places: 0, reason: 'enough' }
  const wants = {}
  for (const t of targets) { const q = photoQuery(t.p); wants[q] = (wants[q] ?? 0) + per }
  const seen = [...state.listings, ...state.props].flatMap(x => photosOf(x)).map(u => (String(u).match(/photo-[\w-]+/) ?? [])[0]).filter(Boolean)
  const res = await fetch(`${base}/crowdpics`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ wants, seen }), signal: AbortSignal.timeout(120000) })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.error || `helper ${res.status}`)
  if (body.ok === false) return { given: 0, places: 0, reason: body.reason || 'failed' }
  const pics = body.pics ?? {}
  const items = []
  let given = 0
  for (const t of targets) {
    const got = []
    const keep = all ? [] : photosOf(t.p).filter(u => !String(u).startsWith('data:'))
    while (keep.length + got.length < per) { const x = pics[photoQuery(t.p)]?.shift(); if (!x?.url) break; got.push(x) }
    if (!got.length) continue
    const urls = [...keep, ...got.map(x => widePhoto(x.url))]
    const credits = [...new Set(got.map(x => x.credit).filter(Boolean))].slice(0, 3).join(', ')
    items.push({ kind: t.kind, id: t.p.id, img: urls[0], imgs: urls.slice(1), imgCredit: credits ? `Photos: ${credits} / Unsplash` : (t.p.imgCredit || 'Photos: Unsplash') })
    given += got.length
  }
  if (items.length) await OPS.stPhotos({ items })
  return { given, places: items.length, limited: !!body.limited, reason: items.length ? '' : 'none' }
}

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
    const timer = setTimeout(() => { waiting.delete(reqId); resolve({ status: 'offline' }) }, 15000)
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
        const payload = { ...(msg.payload ?? {}) }
        delete payload.rng
        result = allowed(user, msg.op, payload) && OPS[msg.op]
          ? await runQueued(() => OPS[msg.op](payload, user))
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
export const _notifyForTests = notify
