/**
 * VtM Chronicle Suite — Phone: Contacts
 *
 * Each contact is permanently linked to an Actor the player has at least
 * Limited permission on (the "number" the player picks). The nickname and
 * picture are editable; the linked Actor is not. Picture defaults to the
 * linked Actor's current portrait unless the player picks a custom image.
 * Stored on the viewing player's own user account — "viewing" being either
 * the actual logged-in player, or the GM using "View Player Phone".
 *
 * 0.14.0: the list has search, A-Z sections, a Favourites strip (shared with
 * the Calls app's Favourites), a Recent tab (who you last called or texted,
 * one row per person, built from the Calls and Messages stores) and a Groups
 * tab (wod5e group actors such as coteries). Tapping a contact opens their
 * card: big portrait, quick Message / Call / Edit, and the private
 * Relationship tabs (titles, Blood Bond, Boons, Notes) below.
 */

import {
  buildRecents, byName, callLabel, digitsOf, fold, groupTypeLabel,
  relativeTime, sectionByLetter, visibleGroups, actorIdFromUuid
} from './rules.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const MODULE_ID = 'vtm-chronicle-phone-contacts'
const CALLS_ID = 'vtm-chronicle-phone-calls'
const MESSAGES_ID = 'vtm-chronicle-phone-messages'
const DEFAULT_IMG = 'icons/svg/mystery-man.svg'
const ROW_PARTIAL = 'vcx-contact-row'

let phoneRef = null
let partialsReady = null

const RELATIONSHIP_TITLES = [
  'Ally', 'Friend', 'Rival', 'Enemy', 'Sworn Enemy',
  'Partner', 'Lover', 'Married',
  'Coterie Member', 'Sire', 'Childe', 'Broodmate',
  'Ghoul', 'Retainer', 'Herd',
  'Bloodbound', 'Mentor', 'Confidant', 'Informant', 'Business Contact'
]

const BOND_LABELS = ['None', 'Faint Tie', 'Tie', 'Bond', 'Strong Bond', 'Thrall', 'Blood Bound']
const BOON_LEVELS = ['Trivial', 'Minor', 'Major']

/** contentEl -> which Relationship tab it's currently showing. */
const relationshipTab = new Map()
/** contentEl -> list screen state { tab, query, adding, addPrefill, editingMe }. */
const listState = new Map()
/** contentEl -> card screen state { editing, confirmDelete }. */
const cardState = new Map()
/** contentEl -> { context, contactId|null } for live refreshes. */
const openScreens = new Map()
/** The list tab last looked at, so Back from a contact card returns to it. */
let lastListTab = 'contacts'

const isActive = (id) => !!game.modules.get(id)?.active

// ------------------------------------------------------------------ store

/** Phone 0.28+: their default Mind's Theater portrait, else the sheet picture. */
function faceOf (actor) {
  if (!actor) return null
  return phoneRef?.portraitOf?.(actor) || actor.img || null
}

function getContacts (user) {
  return user.getFlag(MODULE_ID, 'contacts') ?? []
}

async function setContacts (contacts, user) {
  return user.setFlag(MODULE_ID, 'contacts', contacts)
}

function getContact (user, contactId) {
  return getContacts(user).find(c => c.id === contactId) ?? null
}

async function updateContact (user, contactId, patch) {
  const contacts = getContacts(user)
  const contact = contacts.find(c => c.id === contactId)
  if (!contact) return
  Object.assign(contact, patch)
  await setContacts(contacts, user)
}

/**
 * Looks up how `viewerIdentity` has personalized their contact for
 * `actorId` — a custom nickname and/or picture — for other modules (e.g.
 * Messages) that want to show "what this viewer calls them" instead of
 * the Actor's own raw name/portrait. `viewerIdentity` is a User for a real
 * player's own phone, or an NPC's own Actor document for a GM's NPC Phone
 * (both support getFlag identically) — pass whichever one is actually
 * "looking" at actorId, not always the logged-in Foundry user. Returns
 * null if that identity has no contact entry for that Actor at all.
 */
function getContactOverride (actorId, viewerIdentity) {
  if (!viewerIdentity) return null
  const contact = getContacts(viewerIdentity).find(c => c.actorId === actorId)
  if (!contact) return null
  return { name: contact.name || null, img: contact.img || null }
}

/**
 * The name an Actor has declared for themselves — set from their own
 * phone, visible to anyone who hasn't already picked their own nickname
 * for that Actor. Stored on the Actor (not per-viewer), since it's a
 * public default, not any one player's private label.
 */
function getSelfNickname (actorId) {
  return game.actors.get(actorId)?.getFlag(MODULE_ID, 'selfNickname') || null
}

async function setSelfNickname (actorId, value) {
  const actor = game.actors.get(actorId)
  if (!actor) return
  const trimmed = value.trim()
  if (trimmed) await actor.setFlag(MODULE_ID, 'selfNickname', trimmed)
  else await actor.unsetFlag(MODULE_ID, 'selfNickname')
}

function getAvailableActors (user) {
  return (phoneRef?.allPhoneActors?.() ?? chronicleActors())
    .filter(actor => actor.type !== 'group' && actor.testUserPermission(user, 'LIMITED'))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Whose Contacts data a screen reads and writes — normally the viewing
 * player's own User account, but inside a GM's NPC Phone, context.user is
 * still the GM's own account (NPCs have no User of their own), so every
 * NPC phone would otherwise all share one Contacts list: the GM's
 * personal one. Actor documents support getFlag/setFlag exactly like User
 * does, so scoping to the NPC itself keeps each NPC phone's Contacts
 * independent — same pattern the Customize app already uses.
 */
function resolveIdentity (context) {
  return context.isNpcPhone ? context.actor : context.user
}

/** The actor this phone speaks as: its owner's character, or the GM's "speaking as" pick from Messages/Calls. */
function resolveMyActorId (context) {
  if (context.actor) return context.actor.id
  if (context.user?.isGM) {
    for (const id of [MESSAGES_ID, CALLS_ID]) {
      if (!isActive(id)) continue
      const picked = game.user.getFlag(id, 'gmSpeakingAs')
      if (picked) return picked
    }
  }
  return null
}

// ------------------------------------------------------------- favourites

/**
 * 0.14: Favourites are shared with the Calls app (its Favourites tab), so a
 * star set in either place shows in both. Contacts keeps its own copy too,
 * so they survive with Calls turned off. Stored as actor ids.
 */
function getFavoriteIds (identity) {
  const own = identity.getFlag(MODULE_ID, 'favorites') ?? []
  const calls = isActive(CALLS_ID) ? (identity.getFlag(CALLS_ID, 'favorites') ?? []) : []
  return new Set([...own, ...calls])
}

async function setFavorite (identity, actorId, on) {
  const write = async (scope) => {
    const list = identity.getFlag(scope, 'favorites') ?? []
    const next = on ? [...new Set([...list, actorId])] : list.filter(id => id !== actorId)
    if (next.length !== list.length) await identity.setFlag(scope, 'favorites', next)
  }
  await write(MODULE_ID)
  if (isActive(CALLS_ID)) await write(CALLS_ID)
}

// ------------------------------------------------ other modules (0.16)

/**
 * Whose Contacts list stands for a character's phone: the players who play them (their User,
 * which is what a player's own phone reads), else the character itself (a GM-run NPC phone).
 * Returns [{ ref: 'user:<id>' | 'actor:<id>', doc }].
 */
function phonesOf (actorId) {
  const actor = game.actors.get(actorId)
  if (!actor) return []
  const players = game.users.filter(u => !u.isGM && u.character?.id === actor.id)
  const owners = players.length ? players : game.users.filter(u => !u.isGM && actor.testUserPermission?.(u, 'OWNER'))
  if (owners.length) return owners.map(u => ({ ref: `user:${u.id}`, doc: u }))
  return [{ ref: `actor:${actor.id}`, doc: actor }]
}

const identityOf = (ref) => {
  const [kind, id] = String(ref ?? '').split(':')
  return kind === 'user' ? game.users.get(id) : kind === 'actor' ? game.actors.get(id) : null
}

/**
 * GM: save `contact.actorId` in `ownerActorId`'s phone, as if they had added it themselves.
 * contact: { actorId, name, titles: [], notes, favorite }. A phone that already has them only
 * gets the fields given. Returns [{ ref, contactId, added }] (one per phone written).
 */
async function addContact (ownerActorId, contact = {}) {
  if (!game.user.isGM || !contact.actorId || !game.actors.get(contact.actorId)) return []
  const out = []
  for (const { ref, doc } of phonesOf(ownerActorId)) {
    const list = getContacts(doc).slice()
    const name = String(contact.name ?? '').trim().slice(0, 60) || game.actors.get(contact.actorId).name
    const titles = (Array.isArray(contact.titles) ? contact.titles : []).map(t => String(t ?? '').trim().slice(0, 60)).filter(Boolean)
    const notes = String(contact.notes ?? '').trim().slice(0, 600)
    let row = list.find(c => c.actorId === contact.actorId)
    const added = !row
    if (row) {
      if (contact.name) row.name = name
      if (titles.length) row.titles = titles
      if (notes) row.notes = row.notes && !row.notes.includes(notes) ? `${row.notes}\n${notes}` : notes
    } else {
      row = { id: foundry.utils.randomID(), name, actorId: contact.actorId, img: '', ...(titles.length ? { titles } : {}), ...(notes ? { notes } : {}) }
      list.push(row)
    }
    await setContacts(list, doc)
    if (contact.favorite) await setFavorite(doc, contact.actorId, true)
    out.push({ ref, contactId: row.id, added })
  }
  return out
}

/** GM: take a contact back out of a phone (`ref` from addContact). */
async function removeContact (ref, contactId) {
  const doc = identityOf(ref)
  if (!game.user.isGM || !doc) return false
  const list = getContacts(doc)
  const row = list.find(c => c.id === contactId)
  if (!row) return false
  await setContacts(list.filter(c => c.id !== contactId), doc)
  await setFavorite(doc, row.actorId, false)
  return true
}

// ---------------------------------------------------------------- recents

function storeFlag (moduleId, marker, key) {
  if (!isActive(moduleId)) return {}
  const journal = game.journal.find(j => j.getFlag(moduleId, marker))
  return journal?.getFlag(moduleId, key) ?? {}
}

function recentsFor (myActorId) {
  return buildRecents({
    myActorId,
    calls: Object.values(storeFlag(CALLS_ID, 'isCallStore', 'calls')),
    conversations: Object.values(storeFlag(MESSAGES_ID, 'isMessageStore', 'conversations'))
  })
}

// ----------------------------------------------------------------- groups

/** wod5e group actors (coteries, cells, packs…) this viewer may see, with member actor ids. */
function groupsFor (context, myActorId) {
  const raw = chronicleActors()
    .filter(a => a.type === 'group')
    .map(g => ({
      id: g.id,
      name: g.name,
      img: g.img || DEFAULT_IMG,
      type: g.system?.groupType ?? null,
      memberIds: (g.system?.members ?? []).map(actorIdFromUuid).filter(Boolean),
      canSee: !context.isNpcPhone && g.testUserPermission(context.user, 'LIMITED')
    }))
  return visibleGroups(raw, myActorId)
}

// ------------------------------------------------------------------ render

// ------------------------------------------------------------------ sideways (Phone 0.32+)

/** Phone frame -> the list's search/tab state, kept while you pick contacts sideways. */
const splitListState = new WeakMap()
/** Phone frame -> { at, list, card, relTab } carried across the rebuild a turn causes. */
const turnCarry = new WeakMap()

/**
 * Sideways the app is two panes: the list on the left, the open contact's card on the right.
 * Each pane is drawn by the same functions as upright, into its own element.
 */
async function renderSplit (contentEl, context) {
  const params = context.params ?? {}
  const frame = contentEl.parentElement ?? contentEl
  contentEl.innerHTML = `<div class="vcx-split">
    <div class="vcx-pane vcx-pane--list"></div>
    <div class="vcx-pane vcx-pane--main"></div>
  </div>`
  contentEl.classList.add('vcx-split-host')
  const listEl = contentEl.querySelector('.vcx-pane--list')
  const mainEl = contentEl.querySelector('.vcx-pane--main')
  const identity = resolveIdentity(context)
  const contactId = params.contactId && getContact(identity, params.contactId) ? params.contactId : null
  const split = { selected: contactId, params }

  // A turn just rebuilt the screen: put back the search, the tab and an open edit.
  const carry = turnCarry.get(frame)
  if (carry && Date.now() - carry.at < 4000) seedCarry(carry, listEl, mainEl)
  turnCarry.delete(frame)
  const kept = splitListState.get(frame)
  if (kept && !listState.has(listEl)) listState.set(listEl, { ...kept, adding: false, editingMe: false })

  const listContext = { ...context, params: { tab: params.tab }, split }
  await renderContactsListScreen(listEl, listContext)
  splitListState.set(frame, listState.get(listEl))
  if (contactId) await renderRelationshipScreen(mainEl, { ...context, split }, contactId)
  else {
    mainEl.classList.add('is-empty')
    mainEl.innerHTML = `<div class="vcx vcx-pick"><i class="fa-regular fa-address-card"></i><span>Pick a contact</span></div>`
  }
}

function seedCarry (carry, listEl, mainEl) {
  if (carry.list) listState.set(listEl, { ...carry.list })
  if (carry.card) cardState.set(mainEl, { ...carry.card })
  if (carry.relTab) relationshipTab.set(mainEl, carry.relTab)
}

/** Fields keyed by which screen they're on and their place in it, so they survive the panes moving. */
function paneFields (screen) {
  const out = []
  for (const pane of screen.querySelectorAll('.vcx-list-screen, .vcx-card-screen')) {
    const kind = pane.classList.contains('vcx-list-screen') ? 'list' : 'card'
    pane.querySelectorAll('input, textarea, select').forEach((el, i) => out.push({ kind, i, el }))
  }
  return out
}

function saveContactsState (screen) {
  const listHost = screen.querySelector('.vcx-list-screen')?.parentElement
  const cardHost = screen.querySelector('.vcx-card-screen')?.parentElement
  const active = screen.ownerDocument.activeElement
  const state = {
    list: listHost ? listState.get(listHost) ?? null : null,
    card: cardHost ? cardState.get(cardHost) ?? null : null,
    relTab: cardHost ? relationshipTab.get(cardHost) ?? null : null,
    fields: paneFields(screen).map(({ kind, i, el }) => ({ kind, i, cls: el.className, value: el.type === 'checkbox' ? null : el.value, checked: el.type === 'checkbox' ? el.checked : null, focus: el === active }))
  }
  const frame = screen.parentElement ?? screen
  turnCarry.set(frame, { at: Date.now(), list: state.list, card: state.card, relTab: state.relTab })
  return state
}

function restoreContactsState (screen, state) {
  if (!state?.fields) return
  const now = paneFields(screen)
  for (const f of state.fields) {
    const hit = now.find(n => n.kind === f.kind && n.i === f.i && n.el.className === f.cls)
    if (!hit) continue
    if (f.checked != null) hit.el.checked = f.checked
    else if (f.value != null && hit.el.value !== f.value) hit.el.value = f.value
    if (f.focus) { try { hit.el.focus({ preventScroll: true }) } catch { hit.el.focus() } }
  }
  const q = screen.querySelector('.vcx-search-input')
  if (q?.value) applySearch(q.closest('.vcx-pane, .vtm-phone-screen') ?? screen, q.value)
}

function markSelectedContact (contentEl, context) {
  const sel = context.split?.selected
  contentEl.querySelectorAll('[data-action="open-contact"]').forEach(el => el.classList.toggle('is-selected', !!sel && el.dataset.contactId === sel))
}

async function renderContactsApp (contentEl, context) {
  await partialsReady
  if (context.isWide?.()) return renderSplit(contentEl, context)
  // Turned back upright: put back what the sideways panes had (search, tab, an open edit).
  const frame = contentEl.parentElement ?? contentEl
  const carry = turnCarry.get(frame)
  if (carry && Date.now() - carry.at < 4000) seedCarry(carry, contentEl, contentEl)
  turnCarry.delete(frame)
  const contactId = context.params?.contactId
  if (contactId) {
    await renderRelationshipScreen(contentEl, context, contactId)
    return
  }
  await renderContactsListScreen(contentEl, context)
}

function stateFor (contentEl, context) {
  if (!listState.has(contentEl)) {
    listState.set(contentEl, {
      tab: context.params?.tab ?? lastListTab,
      query: '',
      adding: false,
      addPrefill: {},
      editingMe: false
    })
  }
  return listState.get(contentEl)
}

async function renderContactsListScreen (contentEl, context) {
  const { user } = context
  const identity = resolveIdentity(context)
  const state = stateFor(contentEl, context)
  const myActorId = resolveMyActorId(context)
  openScreens.set(contentEl, { context, contactId: null })

  const canMessage = isActive(MESSAGES_ID)
  const canCall = isActive(CALLS_ID)
  const favorites = getFavoriteIds(identity)
  const recents = recentsFor(myActorId)
  const unreadBy = new Map(recents.map(r => [r.actorId, r.unread]))
  const groups = groupsFor(context, myActorId)
  const groupNamesOf = (actorId) => groups.filter(g => g.memberIds.includes(actorId)).map(g => g.name)

  const contacts = getContacts(identity).slice().sort(byName)
  const contactByActor = new Map(contacts.map(c => [c.actorId, c]))

  const rowFor = (contact) => {
    const actor = game.actors.get(contact.actorId)
    const titles = (contact.titles ?? []).filter(Boolean)
    const groupNames = groupNamesOf(contact.actorId)
    return {
      id: contact.id,
      actorId: contact.actorId,
      name: contact.name,
      img: contact.img || faceOf(actor) || DEFAULT_IMG,
      subtitle: [titles[0], groupNames[0]].filter(Boolean).join(' · ') || null,
      favorite: favorites.has(contact.actorId),
      unread: unreadBy.get(contact.actorId) || 0,
      hay: fold([contact.name, ...titles, ...groupNames, contact.notes ?? ''].join(' ')),
      canMessage,
      canCall
    }
  }

  const rows = contacts.map(rowFor)
  const data = {
    tab: state.tab,
    isContacts: state.tab === 'contacts',
    isRecent: state.tab === 'recent',
    isGroups: state.tab === 'groups',
    query: state.query,
    adding: state.adding,
    addPrefill: state.addPrefill,
    editingMe: state.editingMe,
    unreadTotal: recents.reduce((n, r) => n + (r.unread || 0), 0),
    count: rows.length,
    oneContact: rows.length === 1
  }

  if (state.adding) {
    const pre = state.addPrefill?.actorId
    data.actors = getAvailableActors(user)
      .filter(a => a.id !== myActorId && !phoneRef?.isBurner?.(a.id))
      .map(a => ({ id: a.id, name: a.name, selected: a.id === pre }))
  }

  if (data.isContacts) {
    if (myActorId) {
      const me = game.actors.get(myActorId)
      data.me = { img: faceOf(me) || DEFAULT_IMG, nickname: getSelfNickname(myActorId) || '' }
    }
    data.favorites = rows.filter(r => r.favorite)
    data.sections = sectionByLetter(rows)
  }

  if (data.isRecent) {
    data.noActor = !myActorId
    const available = new Set(getAvailableActors(user).map(a => a.id))
    data.recents = recents.map(r => {
      const contact = contactByActor.get(r.actorId)
      const actor = game.actors.get(r.actorId)
      const burner = phoneRef?.isBurner?.(r.actorId) ? actor : null
      let name
      let img
      if (contact) {
        name = contact.name
        img = contact.img || faceOf(actor) || DEFAULT_IMG
      } else if (burner) {
        name = burner.name
        img = DEFAULT_IMG
      } else if (r.initiated && actor) {
        name = getSelfNickname(r.actorId) || actor.name
        img = faceOf(actor) || DEFAULT_IMG
      } else {
        name = 'Unknown'
        img = DEFAULT_IMG
      }
      const isText = r.kind === 'text'
      const line = isText ? `${r.outgoing ? 'You: ' : ''}${r.preview}` : callLabel(r)
      const icon = isText ? 'fa-comment' : (r.missed ? 'fa-phone-slash' : (r.outgoing ? 'fa-arrow-up-right' : 'fa-arrow-down-left'))
      const canSave = !contact && (burner || available.has(r.actorId)) && r.actorId !== myActorId
      return {
        ...r,
        name,
        img,
        line,
        icon,
        time: relativeTime(r.at),
        contactId: contact?.id ?? '',
        hay: fold(`${name} ${line}`),
        canSave,
        saveActorId: burner ? '' : r.actorId,
        number: burner ? burner.name : '',
        suggestName: burner ? '' : (actor && (r.initiated || available.has(r.actorId)) ? (getSelfNickname(r.actorId) || actor.name) : '')
      }
    })
  }

  if (data.isGroups) {
    const available = new Set(getAvailableActors(user).map(a => a.id))
    data.groups = groups.map(g => {
      const memberRows = []
      for (const actorId of g.memberIds) {
        if (actorId === myActorId) continue
        const contact = contactByActor.get(actorId)
        if (contact) { memberRows.push(rowFor(contact)); continue }
        if (!available.has(actorId)) continue
        const actor = game.actors.get(actorId)
        if (!actor) continue
        const suggestName = getSelfNickname(actorId) || actor.name
        memberRows.push({
          actorId,
          name: suggestName,
          img: faceOf(actor) || DEFAULT_IMG,
          subtitle: 'Not in your contacts',
          dim: true,
          suggestName,
          hay: fold(`${suggestName} ${g.name}`)
        })
      }
      memberRows.sort((a, b) => (!!a.dim - !!b.dim) || byName(a, b))
      return {
        ...g,
        typeLabel: groupTypeLabel(g.type),
        memberCount: g.memberIds.length,
        oneMember: g.memberIds.length === 1,
        rows: memberRows
      }
    })
  }

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/contacts-app.hbs`,
    data
  )
  contentEl.innerHTML = html
  applySearch(contentEl, state.query)
  wireListListeners(contentEl, context)
  markSelectedContact(contentEl, context)
}

/** Filters what is on screen without a re-render, so typing never loses focus. */
function applySearch (contentEl, query) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const hit = (el) => !words.length || words.every(w => (el.dataset.hay ?? '').includes(w))
  let shown = 0
  contentEl.querySelectorAll('.vcx-row[data-hay], .vcx-fav[data-hay]').forEach(el => {
    const ok = hit(el)
    el.classList.toggle('hidden', !ok)
    if (ok && !el.classList.contains('vcx-fav')) shown++
  })
  contentEl.querySelectorAll('.vcx-section').forEach(section => {
    section.classList.toggle('hidden', !section.querySelector('.vcx-row:not(.hidden)'))
  })
  contentEl.querySelectorAll('.vcx-group').forEach(group => {
    const anyRow = group.querySelector('.vcx-row')
    group.classList.toggle('hidden', !!words.length && !!anyRow && !group.querySelector('.vcx-row:not(.hidden)'))
  })
  const favs = contentEl.querySelector('.vcx-favs')
  if (favs) {
    const any = !!favs.querySelector('.vcx-fav:not(.hidden)')
    favs.classList.toggle('hidden', !any)
    favs.previousElementSibling?.classList.toggle('hidden', !any)
  }
  contentEl.querySelector('.vcx-me')?.classList.toggle('hidden', !!words.length)
  contentEl.querySelector('.vcx-count')?.classList.toggle('hidden', !!words.length)
  contentEl.querySelector('.vcx-no-match')?.classList.toggle('hidden', !words.length || shown > 0)
}

function wireListListeners (contentEl, context) {
  const { openApp } = context
  const identity = resolveIdentity(context)
  const state = stateFor(contentEl, context)
  const rerender = () => renderContactsListScreen(contentEl, context)

  const search = contentEl.querySelector('.vcx-search-input')
  search?.addEventListener('input', () => {
    state.query = search.value
    applySearch(contentEl, state.query)
  })
  search?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && search.value) {
      event.stopPropagation()
      search.value = ''
      state.query = ''
      applySearch(contentEl, '')
    }
  })

  contentEl.querySelectorAll('[data-action="tab"]').forEach(button => {
    button.addEventListener('click', () => {
      state.tab = button.dataset.tab
      lastListTab = state.tab
      rerender()
    })
  })

  contentEl.querySelectorAll('[data-action="toggle-add"]').forEach(button => {
    button.addEventListener('click', () => {
      state.adding = !state.adding
      state.addPrefill = {}
      rerender().then(() => contentEl.querySelector('.vcx-add-form [name="name"]')?.focus())
    })
  })

  contentEl.querySelectorAll('[data-action="prefill-add"]').forEach(button => {
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      state.adding = true
      state.addPrefill = {
        actorId: button.dataset.actorId || '',
        name: button.dataset.name || '',
        number: button.dataset.number || ''
      }
      rerender().then(() => {
        contentEl.querySelector('.vcx-list-screen')?.scrollIntoView?.({ block: 'start' })
        contentEl.querySelector('.vcx-add-form [name="name"]')?.focus()
      })
    })
  })

  // Rows: the whole row opens the card; its own buttons stop the click.
  contentEl.querySelectorAll('[data-action="open-contact"]').forEach(el => {
    const open = () => openApp(MODULE_ID, { contactId: el.dataset.contactId })
    el.addEventListener('click', open)
    el.addEventListener('keydown', (event) => { if (event.key === 'Enter' && event.target === el) open() })
  })

  contentEl.querySelectorAll('[data-action="open-thread"]').forEach(el => {
    const open = () => {
      const actorId = el.dataset.actorId
      if (el.dataset.kind === 'call' && isActive(CALLS_ID)) openApp(CALLS_ID, { tab: 'recents' })
      else if (isActive(MESSAGES_ID)) openApp(MESSAGES_ID, { actorId })
    }
    el.addEventListener('click', open)
    el.addEventListener('keydown', (event) => { if (event.key === 'Enter' && event.target === el) open() })
  })

  wireQuickActions(contentEl, context)

  // ---- My card: your own nickname, as everyone else will see you by default ----
  contentEl.querySelector('[data-action="edit-me"]')?.addEventListener('click', () => {
    state.editingMe = true
    rerender().then(() => {
      const input = contentEl.querySelector('.vcx-me-form input')
      input?.focus()
      input?.select()
    })
  })
  const meForm = contentEl.querySelector('.vcx-me-form')
  meForm?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const myActorId = resolveMyActorId(context)
    if (!myActorId) return
    await setSelfNickname(myActorId, (new FormData(meForm).get('nickname') ?? '').toString())
    state.editingMe = false
    ui.notifications.info(game.i18n.localize(`${MODULE_ID}.info.NicknameSaved`))
    await rerender()
  })
  meForm?.querySelector('input')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    state.editingMe = false
    rerender()
  })

  // ---- add a new contact ----
  const form = contentEl.querySelector('.vcx-add-form')
  form?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(form)
    const name = (data.get('name') ?? '').toString().trim()
    let actorId = (data.get('actorId') ?? '').toString()
    // Phone 0.29: or type a burner's number.
    const number = (data.get('number') ?? '').toString().trim()
    if (number) {
      const burner = phoneRef?.findBurnerByNumber?.(number)
      if (!burner) {
        ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoSuchNumber`))
        return
      }
      actorId = burner.id
      const mine = resolveMyActorId(context)
      if (mine) await phoneRef.learnBurnerNumber?.(burner.id, mine)
    }
    if (!name) {
      form.querySelector('[name="name"]')?.focus()
      return
    }
    if (!actorId || !game.actors.get(actorId)) {
      ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.PickSomeone`))
      return
    }
    const existing = getContacts(identity).find(c => c.actorId === actorId)
    if (existing) {
      ui.notifications.info(game.i18n.format(`${MODULE_ID}.info.AlreadySaved`, { name: existing.name }))
      state.adding = false
      openApp(MODULE_ID, { contactId: existing.id })
      return
    }
    await setContacts([...getContacts(identity), { id: foundry.utils.randomID(), name, actorId, img: '' }], identity)
    state.adding = false
    state.addPrefill = {}
    await rerender()
  })
  // Typing a number clears the character pick, and the reverse, so it is obvious which one counts.
  const pick = form?.querySelector('[name="actorId"]')
  const num = form?.querySelector('[name="number"]')
  const nameInput = form?.querySelector('[name="name"]')
  pick?.addEventListener('change', () => {
    if (pick.value && num) num.value = ''
    if (pick.value && nameInput && !nameInput.value.trim()) {
      nameInput.value = getSelfNickname(pick.value) || pick.selectedOptions[0]?.textContent || ''
    }
  })
  num?.addEventListener('input', () => { if (digitsOf(num.value) && pick) pick.value = '' })
}

/** Message / Call buttons on rows and on the card. */
function wireQuickActions (contentEl, context) {
  const { openApp } = context
  contentEl.querySelectorAll('[data-action="message"]:not([disabled])').forEach(button => {
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      openApp(MESSAGES_ID, { actorId: button.dataset.actorId })
    })
  })
  contentEl.querySelectorAll('[data-action="call"]:not([disabled])').forEach(button => {
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      openApp(CALLS_ID, { callActorId: button.dataset.actorId })
    })
  })
}

// ------------------------------------------------------- relationship screen

async function renderRelationshipScreen (contentEl, context, contactId) {
  const identity = resolveIdentity(context)
  const contact = getContact(identity, contactId)
  if (!contact) {
    await renderContactsListScreen(contentEl, context)
    return
  }
  openScreens.set(contentEl, { context, contactId })
  if (!cardState.has(contentEl)) cardState.set(contentEl, { editing: false, confirmDelete: false })
  const card = cardState.get(contentEl)

  const actor = game.actors.get(contact.actorId)
  const tab = relationshipTab.get(contentEl) ?? 'relationship'
  const myActorId = resolveMyActorId(context)

  const titles = contact.titles ?? [null, null, null]
  const myBond = contact.myBond ?? 0
  const theirBond = contact.theirBond ?? 0
  const recent = recentsFor(myActorId).find(r => r.actorId === contact.actorId) ?? null
  const groupNames = groupsFor(context, myActorId).filter(g => g.memberIds.includes(contact.actorId)).map(g => g.name)
  const actorName = actor?.name ?? game.i18n.localize(`${MODULE_ID}.UnknownCharacter`)

  let lastTouch = null
  if (recent) {
    const when = relativeTime(recent.at)
    const ago = /^\d/.test(when) ? `${when} ago` : when === 'now' ? 'just now' : when === 'Yesterday' ? 'yesterday' : `on ${when}`
    lastTouch = recent.kind === 'text'
      ? { icon: 'fa-comment', text: `${recent.outgoing ? 'You texted' : 'Texted you'} ${ago}` }
      : { icon: recent.missed ? 'fa-phone-slash' : 'fa-phone', text: `${callLabel(recent)} ${ago}` }
  }

  const data = {
    name: contact.name,
    actorId: contact.actorId,
    img: contact.img || faceOf(actor) || DEFAULT_IMG,
    hasCustomImg: !!contact.img,
    actorName,
    showActorName: fold(actorName) !== fold(contact.name) && !phoneRef?.isBurner?.(contact.actorId),
    titleLine: titles.filter(Boolean).join(' · '),
    groupNames,
    lastTouch,
    unread: recent?.unread || 0,
    favorite: getFavoriteIds(identity).has(contact.actorId),
    canMessage: isActive(MESSAGES_ID),
    canCall: isActive(CALLS_ID),
    editing: card.editing,
    confirmDelete: card.confirmDelete,
    isRelationship: tab === 'relationship',
    isBond: tab === 'bond',
    isBoons: tab === 'boons',
    isNotes: tab === 'notes',
    titleSlots: [0, 1, 2].map(i => ({
      index: i,
      displayIndex: i + 1,
      options: RELATIONSHIP_TITLES.map(t => ({ value: t, label: t, isSelected: titles[i] === t }))
    })),
    myDroplets: [1, 2, 3, 4, 5, 6].map(n => ({ level: n, filled: n <= myBond })),
    theirDroplets: [1, 2, 3, 4, 5, 6].map(n => ({ level: n, filled: n <= theirBond })),
    myBondLabel: BOND_LABELS[myBond],
    theirBondLabel: BOND_LABELS[theirBond],
    boonsOwed: (contact.boonsOwed ?? []).map(b => ({ ...b, levelClass: (b.level || '').toLowerCase() })),
    boonsOwing: (contact.boonsOwing ?? []).map(b => ({ ...b, levelClass: (b.level || '').toLowerCase() })),
    boonLevels: BOON_LEVELS,
    notes: contact.notes ?? ''
  }

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/relationship-app.hbs`,
    data
  )
  contentEl.innerHTML = html
  wireCardListeners(contentEl, context, contactId)
  wireRelationshipListeners(contentEl, context, contactId)
}

function wireCardListeners (contentEl, context, contactId) {
  const identity = resolveIdentity(context)
  const card = cardState.get(contentEl)
  const rerender = () => renderRelationshipScreen(contentEl, context, contactId)

  wireQuickActions(contentEl, context)

  contentEl.querySelector('[data-action="toggle-favorite"]')?.addEventListener('click', async () => {
    const contact = getContact(identity, contactId)
    if (!contact) return
    await setFavorite(identity, contact.actorId, !getFavoriteIds(identity).has(contact.actorId))
    await rerender()
  })

  contentEl.querySelector('[data-action="toggle-edit"]')?.addEventListener('click', async () => {
    card.editing = !card.editing
    card.confirmDelete = false
    await rerender()
    contentEl.querySelector('.vcx-edit-name')?.focus()
  })

  const saveName = async () => {
    const name = contentEl.querySelector('.vcx-edit-name')?.value.trim()
    if (!name) return
    await updateContact(identity, contactId, { name })
    card.editing = false
    await rerender()
  }
  contentEl.querySelector('[data-action="save-contact"]')?.addEventListener('click', saveName)
  contentEl.querySelector('.vcx-edit-name')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); saveName() }
    if (event.key === 'Escape') { event.stopPropagation(); card.editing = false; rerender() }
  })

  contentEl.querySelector('[data-action="ask-delete"]')?.addEventListener('click', async () => {
    card.confirmDelete = true
    await rerender()
  })
  contentEl.querySelector('[data-action="cancel-delete"]')?.addEventListener('click', async () => {
    card.confirmDelete = false
    await rerender()
  })
  contentEl.querySelector('[data-action="delete-contact"]')?.addEventListener('click', async () => {
    const contact = getContact(identity, contactId)
    await setContacts(getContacts(identity).filter(c => c.id !== contactId), identity)
    if (contact && getFavoriteIds(identity).has(contact.actorId)) await setFavorite(identity, contact.actorId, false)
    cardState.delete(contentEl)
    context.openApp(MODULE_ID, null)
  })

  // ---- picture (Phone 0.27+: Photos, Files, Camera, or drop/paste) ----
  const setContactImage = async (path) => {
    if (!path) return
    const cropped = await phoneRef?.openImageCropper?.(path, { aspectRatio: 1, shape: 'circle', outputWidth: 400 }) ?? path
    if (!cropped) return
    await updateContact(identity, contactId, { img: cropped })
    await rerender()
  }
  contentEl.querySelector('[data-action="choose-image"]')?.addEventListener('click', async () => {
    if (phoneRef?.pickImage) {
      const actorId = getContact(identity, contactId)?.actorId
      setContactImage(await phoneRef.pickImage({ title: 'Contact photo', portraitsOf: actorId ? [actorId] : null }))
      return
    }
    // 0.15.1: older phones: the suite's SPC portraits drawer (Core 0.7) when the GM can browse, else Foundry's picker
    const portraits = game.modules.get('vtm-chronicle-core')?.api?.portraits
    if (portraits?.available?.()) {
      const anchor = contentEl.closest('.application, .app') ?? contentEl
      return setContactImage(await portraits.pick({ anchor, title: 'Contact photo' }))
    }
    const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
    new FilePickerImpl({ type: 'image', callback: setContactImage }).render(true)
  })
  const editPanel = contentEl.querySelector('.vcx-edit')
  if (editPanel) phoneRef?.acceptImageDrops?.(editPanel, setContactImage, { hint: 'Set contact photo' })

  contentEl.querySelector('[data-action="reset-image"]')?.addEventListener('click', async () => {
    await updateContact(identity, contactId, { img: '' })
    await rerender()
  })
}

function wireRelationshipListeners (contentEl, context, contactId) {
  const { openApp } = context
  const identity = resolveIdentity(context)

  contentEl.querySelector('[data-action="back-to-contacts"]')?.addEventListener('click', () => {
    openApp(MODULE_ID, null)
  })

  contentEl.querySelectorAll('[data-action="switch-relationship-tab"]').forEach(button => {
    button.addEventListener('click', async () => {
      relationshipTab.set(contentEl, button.dataset.tab)
      await renderRelationshipScreen(contentEl, context, contactId)
    })
  })

  // ---- titles ----
  contentEl.querySelectorAll('[data-action="set-title"]').forEach(select => {
    select.addEventListener('change', async () => {
      const index = Number(select.dataset.index)
      const contact = getContact(identity, contactId)
      if (!contact) return
      const titles = [...(contact.titles ?? [null, null, null])]
      titles[index] = select.value || null
      await updateContact(identity, contactId, { titles })
    })
  })

  // ---- blood bond droplets — click the currently-set level to clear it back to 0 ----
  contentEl.querySelectorAll('[data-action="set-my-bond"]').forEach(droplet => {
    droplet.addEventListener('click', async () => {
      const level = Number(droplet.dataset.level)
      const contact = getContact(identity, contactId)
      if (!contact) return
      const current = contact.myBond ?? 0
      await updateContact(identity, contactId, { myBond: current === level ? level - 1 : level })
      await renderRelationshipScreen(contentEl, context, contactId)
    })
  })

  contentEl.querySelectorAll('[data-action="set-their-bond"]').forEach(droplet => {
    droplet.addEventListener('click', async () => {
      const level = Number(droplet.dataset.level)
      const contact = getContact(identity, contactId)
      if (!contact) return
      const current = contact.theirBond ?? 0
      await updateContact(identity, contactId, { theirBond: current === level ? level - 1 : level })
      await renderRelationshipScreen(contentEl, context, contactId)
    })
  })

  // ---- boons ----
  const addOwedForm = contentEl.querySelector('.vtm-relationship-add-boon-owed')
  addOwedForm?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(addOwedForm)
    const level = (data.get('level') ?? '').toString()
    const text = (data.get('text') ?? '').toString().trim()
    if (!level || !text) return
    const contact = getContact(identity, contactId)
    if (!contact) return
    const boonsOwed = [...(contact.boonsOwed ?? []), { id: foundry.utils.randomID(), level, text }]
    await updateContact(identity, contactId, { boonsOwed })
    await renderRelationshipScreen(contentEl, context, contactId)
  })

  const addOwingForm = contentEl.querySelector('.vtm-relationship-add-boon-owing')
  addOwingForm?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(addOwingForm)
    const level = (data.get('level') ?? '').toString()
    const text = (data.get('text') ?? '').toString().trim()
    if (!level || !text) return
    const contact = getContact(identity, contactId)
    if (!contact) return
    const boonsOwing = [...(contact.boonsOwing ?? []), { id: foundry.utils.randomID(), level, text }]
    await updateContact(identity, contactId, { boonsOwing })
    await renderRelationshipScreen(contentEl, context, contactId)
  })

  contentEl.querySelectorAll('[data-action="remove-boon-owed"]').forEach(button => {
    button.addEventListener('click', async () => {
      const contact = getContact(identity, contactId)
      if (!contact) return
      const boonsOwed = (contact.boonsOwed ?? []).filter(b => b.id !== button.dataset.boonId)
      await updateContact(identity, contactId, { boonsOwed })
      await renderRelationshipScreen(contentEl, context, contactId)
    })
  })

  contentEl.querySelectorAll('[data-action="remove-boon-owing"]').forEach(button => {
    button.addEventListener('click', async () => {
      const contact = getContact(identity, contactId)
      if (!contact) return
      const boonsOwing = (contact.boonsOwing ?? []).filter(b => b.id !== button.dataset.boonId)
      await updateContact(identity, contactId, { boonsOwing })
      await renderRelationshipScreen(contentEl, context, contactId)
    })
  })

  // ---- notes ----
  contentEl.querySelector('[data-action="save-relationship-notes"]')?.addEventListener('click', async () => {
    const value = contentEl.querySelector('.vtm-relationship-notes-input')?.value ?? ''
    await updateContact(identity, contactId, { notes: value })
    ui.notifications.info(game.i18n.localize(`${MODULE_ID}.info.NotesSaved`))
  })
}

// ------------------------------------------------------------ live refresh

let refreshTimer = null
/** Calls and texts change Recent and the unread badges; group and portrait edits change rows. Redraw open screens, unless someone is typing in one. */
function scheduleRefresh () {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => {
    for (const [el, { context, contactId }] of openScreens) {
      if (!el.isConnected || !el.querySelector('.vcx')) { openScreens.delete(el); listState.delete(el); cardState.delete(el); relationshipTab.delete(el); continue }
      const active = document.activeElement
      if (active && el.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) continue
      if (listState.get(el)?.adding || cardState.get(el)?.editing) continue
      if (contactId) renderRelationshipScreen(el, context, contactId)
      else renderContactsListScreen(el, context)
    }
  }, 300)
}

Hooks.on('updateJournalEntry', (journal, change) => {
  const flags = change?.flags ?? {}
  if (flags[CALLS_ID] || flags[MESSAGES_ID]) scheduleRefresh()
})
Hooks.on('updateActor', (actor, change) => {
  if (actor.type === 'group' || 'img' in (change ?? {}) || 'name' in (change ?? {}) || change?.flags?.[MODULE_ID]) scheduleRefresh()
})
Hooks.on('updateUser', (user, change) => {
  if (user.id !== game.user.id && change?.flags?.[MODULE_ID]) scheduleRefresh()
})

// ------------------------------------------------------------------ setup

function ensureStyles () {
  // Foundry only reads a module's `styles` at server start, so put ours on the page ourselves.
  const href = `modules/${MODULE_ID}/styles/contacts.css`
  if (document.querySelector(`link[href*="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone
  ensureStyles()
  const load = foundry.applications?.handlebars?.loadTemplates ?? globalThis.loadTemplates
  partialsReady = Promise.resolve(load?.({ [ROW_PARTIAL]: `modules/${MODULE_ID}/templates/contact-row.hbs` })).catch(err => {
    console.error(`${MODULE_ID} | Could not load the contact row template`, err)
  })

  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-address-book',
    order: 10,
    color: '#3a7bd5',
    render: renderContactsApp,
    // Sideways (Phone 0.32+): list and card side by side. A turn rebuilds the screen, keeping
    // the search, the tab, the open card, an edit in progress and anything half-typed.
    wide: true,
    rerenderOnRotate: true,
    saveState: saveContactsState,
    restoreState: restoreContactsState
  })

  game.modules.get(MODULE_ID).api = { getContactOverride, getSelfNickname, getFavoriteIds, phonesOf, addContact, removeContact }

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Contacts' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})
