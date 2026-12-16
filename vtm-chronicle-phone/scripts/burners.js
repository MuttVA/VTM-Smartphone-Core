// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

/**
 * VtM Chronicle Suite — Phone 0.29: burner phones without Actors.
 *
 * A burner is just a phone number. Its record lives in one shared journal
 * ("Chronicle Burner Phones", open to everyone like the Messages store), so
 * the Actors sidebar never fills up with throwaway phones.
 *
 * Every phone app already identifies a phone by an Actor id and reads its
 * data through getFlag/setFlag. So a burner gets an id that can never be a
 * Foundry id ("burner-…", Foundry ids have no dash) and game.actors.get()
 * hands back a small stand-in object for it with the same name/img/getFlag/
 * setFlag/update/testUserPermission surface. Every other id goes straight
 * to Foundry, untouched.
 */

const MODULE_ID = 'vtm-chronicle-phone'
const STORE_MARKER = 'burnerStore'
export const BURNER_PREFIX = 'burner-'
export const isBurnerId = (id) => typeof id === 'string' && id.startsWith(BURNER_PREFIX)

/** A little flip phone, used wherever a burner needs a picture. */
export const BURNER_IMG = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">' +
  '<rect width="128" height="128" fill="#1b1d22"/>' +
  '<rect x="40" y="14" width="48" height="50" rx="9" fill="#3a3e47"/>' +
  '<rect x="46" y="22" width="36" height="30" rx="3" fill="#7fb7c9"/>' +
  '<rect x="40" y="64" width="48" height="52" rx="9" fill="#2c2f36"/>' +
  '<rect x="38" y="61" width="52" height="6" rx="3" fill="#15171b"/>' +
  '<g fill="#5b606b">' +
  [0, 1, 2, 3].map(r => [0, 1, 2].map(c => `<rect x="${48 + c * 12}" y="${74 + r * 9}" width="8" height="5" rx="2"/>`).join('')).join('') +
  '</g></svg>'
)

// ------------------------------------------------------------------ store

function store () {
  return game.journal?.find(j => j.getFlag(MODULE_ID, STORE_MARKER)) ?? null
}

export async function ensureBurnerStore () {
  const existing = store()
  if (existing || !game.user.isGM) return existing
  return JournalEntry.create({
    name: 'Chronicle Burner Phones',
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
    flags: { [MODULE_ID]: { [STORE_MARKER]: true, burners: {} } }
  })
}

export function isBurnerStore (journal) {
  return !!journal?.getFlag?.(MODULE_ID, STORE_MARKER)
}

function records () {
  return store()?.getFlag(MODULE_ID, 'burners') ?? {}
}

function record (id) {
  return records()[id] ?? null
}

async function writeStore (changes) {
  const journal = store() ?? await ensureBurnerStore()
  if (!journal) {
    ui.notifications?.warn('The burner phone store isn\'t set up yet. A GM needs to be logged in once.')
    return
  }
  await journal.update(changes)
}

const base = (id) => `flags.${MODULE_ID}.burners.${id}`

/** "a.b.c" → "a.b.-=c", so a write removes that key (Foundry merges objects otherwise). */
function removalPath (path) {
  const parts = path.split('.')
  const last = parts.pop()
  return [...parts, `-=${last}`].join('.')
}

// --------------------------------------------------------------- numbers

/** 555-01xx is the range set aside for fiction, so no real person gets these calls. */
function newNumber () {
  const taken = new Set(Object.values(records()).map(r => r.number))
  for (let i = 0; i < 200; i++) {
    const area = 200 + Math.floor(Math.random() * 790)
    const line = String(Math.floor(Math.random() * 100)).padStart(2, '0')
    const number = `${area}55501${line}`
    if (!taken.has(number)) return number
  }
  return String(Date.now()).slice(-10)
}

const digits = (value) => String(value ?? '').replace(/\D/g, '')

/** "3125550142" → "(312) 555-0142". */
export function formatNumber (number) {
  const d = digits(number)
  if (d.length !== 10) return number || ''
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
}

// ------------------------------------------------------- the stand-in

const OWNER = () => CONST.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3
const LIMITED = () => CONST.DOCUMENT_OWNERSHIP_LEVELS?.LIMITED ?? 1

function levelOf (level) {
  if (typeof level === 'number') return level
  return CONST.DOCUMENT_OWNERSHIP_LEVELS?.[level] ?? 0
}

/** True when `user` plays one of the characters that has this number. */
function userKnows (user, rec) {
  const known = rec?.knownBy ?? []
  if (!known.length) return false
  if (user.character && known.includes(user.character.id)) return true
  return known.some(actorId => {
    if (isBurnerId(actorId)) return record(actorId)?.flags?.[MODULE_ID]?.heldBy === user.id
    const actor = game.actors.get(actorId)
    return !!actor && actor.testUserPermission?.(user, 'OWNER')
  })
}

export class BurnerIdentity {
  constructor (id) {
    this.id = id
    this._id = id
    // Own properties, so templates can read them like an Actor's.
    for (const key of ['name', 'img', 'uuid']) {
      const getter = Object.getOwnPropertyDescriptor(BurnerIdentity.prototype, key).get
      Object.defineProperty(this, key, { get: getter.bind(this), enumerable: true })
    }
  }

  get _rec () { return record(this.id) }
  get isBurner () { return true }
  get documentName () { return 'Actor' }
  get type () { return 'burner' }
  get uuid () { return `Burner.${this.id}` }
  get number () { return this._rec?.number ?? '' }
  get displayNumber () { return formatNumber(this.number) }
  /** Everyone sees a burner as its number; your own Contacts nickname still wins in the apps. */
  get name () { return this.displayNumber || 'Burner' }
  /** The GM's private note for it ("Marco's burner"), shown only in the GM panel. */
  get label () { return this._rec?.label ?? '' }
  get img () { return BURNER_IMG }
  get dead () { return !!this._rec?.dead }
  get flags () { return this._rec?.flags ?? {} }
  get heldBy () { return this.flags?.[MODULE_ID]?.heldBy ?? null }
  get ownership () { return this.heldBy ? { default: 0, [this.heldBy]: OWNER() } : { default: 0 } }
  get isOwner () { return game.user.isGM || this.heldBy === game.user.id }
  get hasPlayerOwner () { return !!this.heldBy && !game.users.get(this.heldBy)?.isGM }
  get sheet () { return null }
  get prototypeToken () { return {} }
  get system () { return {} }
  get folder () { return null }
  getActiveTokens () { return [] }

  getFlag (scope, key) {
    return foundry.utils.getProperty(this.flags?.[scope] ?? {}, key)
  }

  async setFlag (scope, key, value) {
    await writeStore({ [`${base(this.id)}.flags.${scope}.${key}`]: value })
    return this
  }

  async unsetFlag (scope, key) {
    await writeStore({ [removalPath(`${base(this.id)}.flags.${scope}.${key}`)]: null })
    return this
  }

  /** Only flag writes mean anything for a burner; everything else (ownership, img…) is ignored. */
  async update (data = {}) {
    const flat = foundry.utils.flattenObject(data)
    const changes = {}
    for (const [key, value] of Object.entries(flat)) {
      if (key.startsWith('flags.')) changes[`${base(this.id)}.${key}`] = value
    }
    if (Object.keys(changes).length) await writeStore(changes)
    return this
  }

  testUserPermission (user, level = 'LIMITED') {
    if (!user) return false
    if (user.isGM) return true
    const rec = this._rec
    if (!rec) return false
    if (this.heldBy === user.id) return true
    if (rec.dead) return false
    // People who have the number can text and call it, but never open it.
    return levelOf(level) <= LIMITED() && userKnows(user, rec)
  }
}

const identities = new Map()

export function burnerIdentity (id) {
  if (!isBurnerId(id) || !record(id)) return null
  if (!identities.has(id)) identities.set(id, new BurnerIdentity(id))
  return identities.get(id)
}

/** Every burner, newest first. Dead ones too unless asked not to. */
export function allBurners ({ includeDead = true } = {}) {
  return Object.entries(records())
    .sort(([, a], [, b]) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .map(([id]) => burnerIdentity(id))
    .filter(b => b && (includeDead || !b.dead))
}

/**
 * Teach game.actors.get() about burner ids. Ids with a dash can't be
 * Foundry ids, so nothing else is affected.
 */
export function patchActorLookup () {
  const collection = game.actors
  if (!collection || collection._vtmBurnerPatched) return
  const original = collection.get.bind(collection)
  collection.get = function (id, options) {
    if (isBurnerId(id)) return burnerIdentity(id)
    return original(id, options)
  }
  collection._vtmBurnerPatched = true
}

// ------------------------------------------------------- phone methods

export function installBurners (ChroniclePhone) {
  const P = ChroniclePhone.prototype

  P.isBurner = function (id) { return isBurnerId(id) }
  P.burners = function (options) { return allBurners(options) }
  P.formatNumber = formatNumber

  /** Every phone a picker may offer: real Actors plus working burners. Callers still filter by permission. */
  P.allPhoneActors = function () {
    return [...chronicleActors(), ...allBurners({ includeDead: false })]
  }

  /** GM: a fresh burner. Optionally straight into someone's hand. */
  P.createBurner = async function ({ holder = null, label = '' } = {}) {
    if (!game.user.isGM) return null
    await ensureBurnerStore()
    const id = `${BURNER_PREFIX}${foundry.utils.randomID(10)}`
    const rec = {
      number: newNumber(),
      label,
      createdAt: Date.now(),
      knownBy: [],
      flags: { [MODULE_ID]: { customization: { finish: 'midnight', wallpaper: 'builtin:obsidian' } } }
    }
    if (holder) rec.flags[MODULE_ID].heldBy = holder
    await writeStore({ [base(id)]: rec })
    return burnerIdentity(id)
  }

  P.renameBurner = async function (id, label) {
    if (!game.user.isGM || !record(id)) return
    await writeStore({ [`${base(id)}.label`]: String(label ?? '').trim() })
  }

  /** GM: throw it away for good (the GM panel's ✕). Messages already sent stay where they are. */
  P.deleteBurner = async function (id) {
    if (!game.user.isGM || !record(id)) return
    this._secondaryFrames?.get(`npc-${id}`)?.view?.close?.()
    await writeStore({ [`flags.${MODULE_ID}.burners.-=${id}`]: null })
    identities.delete(id)
  }

  /** Look a number up the way someone would dial it. Dead phones don't answer. */
  P.findBurnerByNumber = function (value) {
    const d = digits(value)
    if (d.length < 7) return null
    const hit = Object.entries(records()).find(([, r]) => !r.dead && (digits(r.number) === d || digits(r.number).endsWith(d)))
    return hit ? burnerIdentity(hit[0]) : null
  }

  /** `actorId` now has this burner's number (they were texted or called by it, or saved it). */
  P.learnBurnerNumber = async function (burnerId, actorId) {
    const rec = record(burnerId)
    if (!rec || !actorId || actorId === burnerId || (rec.knownBy ?? []).includes(actorId)) return
    await writeStore({ [`${base(burnerId)}.knownBy`]: [...(rec.knownBy ?? []), actorId] })
  }

  /** Apps call this whenever `fromId` texts or calls `toIds`: a burner that reaches out gives away its number. */
  P.noteContact = async function (fromId, toIds) {
    if (!isBurnerId(fromId)) return
    for (const toId of [toIds].flat().filter(Boolean)) await this.learnBurnerNumber(fromId, toId)
  }
}

// ------------------------------------------------------ flip-phone keys

const KEYPAD_W = 272
const KEYPAD_H = 264
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#']

/** Which drawn key (see styles/flip.css) sits under a point in keypad coordinates. */
function flipKeyAt (x, y) {
  const inBox = (x0, y0, x1, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1
  const dx = x - 136
  const dy = y - 58
  const r = Math.hypot(dx, dy)
  if (r <= 15) return 'ok'
  if (r <= 34) return Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? 'up' : 'down') : (dx < 0 ? 'left' : 'right')
  if (inBox(18, 30, 80, 52)) return 'soft-left'
  if (inBox(192, 30, 254, 52)) return 'soft-right'
  if (inBox(18, 62, 80, 86)) return 'call'
  if (inBox(192, 62, 254, 86)) return 'end'
  const cols = [22, 100, 178]
  const rows = [104, 140, 176, 212]
  for (let i = 0; i < DIGITS.length; i++) {
    const kx = cols[i % 3]
    const ky = rows[Math.floor(i / 3)]
    if (inBox(kx, ky, kx + 72, ky + 30)) return DIGITS[i]
  }
  return null
}

export function installFlipKeys (ChroniclePhone, { uiSound = () => {} } = {}) {
  ChroniclePhone.prototype._wireFlipKeys = function (frameEl, view) {
    frameEl.addEventListener('click', async (event) => {
      // Only clicks on the drawn keypad itself, never on the screen's own buttons.
      if (event.target !== frameEl) return
      const rect = frameEl.getBoundingClientRect()
      const y = event.clientY - (rect.bottom - KEYPAD_H)
      if (y < 0) return
      const x = (event.clientX - rect.left) * KEYPAD_W / rect.width
      const key = flipKeyAt(x, y)
      if (!key) return
      event.stopPropagation()
      uiSound('tap')
      const press = (selector) => {
        const button = frameEl.querySelector(selector)
        if (!button) return false
        button.click()
        return true
      }
      const open = (appId) => this.apps.has(appId) ? view.openApp(appId) : null
      const scroller = () => frameEl.querySelector('.vtm-phone-app-content, .vtm-phone-screen')
      switch (key) {
        case 'call':
          if (!press('[data-action="answer-call"], [data-action="answer-group-call"], [data-action="place-call"]:not(.is-disabled)')) await open('vtm-chronicle-phone-calls')
          break
        case 'end':
          if (press('[data-action="end-call"], [data-action="decline-call"], [data-action="decline-group-call"]')) break
          if (view.activeAppId) await view.goHome()
          else view.close()
          break
        case 'ok': await open('vtm-chronicle-phone-messages'); break
        case 'soft-left': await view.goHome(); break
        case 'soft-right': await open('vtm-chronicle-phone-contacts'); break
        case 'up': scroller()?.scrollBy({ top: -80, behavior: 'smooth' }); break
        case 'down': scroller()?.scrollBy({ top: 80, behavior: 'smooth' }); break
        case 'left': case 'right': break
        default:
          // Number keys type on the Phone app's keypad when it's showing.
          press(`[data-digit="${key}"]`)
      }
    })
  }
}
