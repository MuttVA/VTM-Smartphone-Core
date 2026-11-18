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
 * Tapping a contact's picture opens a private Relationship screen instead
 * of their character sheet — titles, a Blood Bond tracker, Boons, and
 * Notes, all stored on the same contact record and visible only to the
 * viewer who wrote them (never the contact themselves, and never other
 * players looking at the same Actor through their own Contacts).
 */

const MODULE_ID = 'vtm-chronicle-phone-contacts'
const DEFAULT_IMG = 'icons/svg/mystery-man.svg'

let phoneRef = null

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
  return (phoneRef?.allPhoneActors?.() ?? game.actors.contents)
    .filter(actor => actor.testUserPermission(user, 'LIMITED'))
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

// ------------------------------------------------------------------ render

async function renderContactsApp (contentEl, context) {
  const contactId = context.params?.contactId
  if (contactId) {
    await renderRelationshipScreen(contentEl, context, contactId)
    return
  }
  await renderContactsListScreen(contentEl, context)
}

async function renderContactsListScreen (contentEl, context) {
  const { user, openApp } = context
  const identity = resolveIdentity(context)
  const actors = getAvailableActors(user)

  const messagesActive = !!game.modules.get('vtm-chronicle-phone-messages')?.active
  const callsActive = !!game.modules.get('vtm-chronicle-phone-calls')?.active

  const contacts = getContacts(identity)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(contact => {
      const actor = game.actors.get(contact.actorId)
      return {
        ...contact,
        img: contact.img || faceOf(actor) || DEFAULT_IMG,
        actorName: actor?.name ?? game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
        firstTitle: (contact.titles ?? []).find(t => t) || null,
        canMessage: messagesActive,
        canCall: callsActive
      }
    })

  const myActorId = context.actor?.id ?? null
  const myNickname = myActorId ? getSelfNickname(myActorId) : null

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/contacts-app.hbs`,
    { contacts, actors, hasMyActor: !!myActorId, myNickname }
  )
  contentEl.innerHTML = html

  // ---- your own nickname, as everyone else will see you by default ----
  const nicknameForm = contentEl.querySelector('.vtm-contacts-self-nickname-form')
  nicknameForm?.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (!myActorId) return
    const value = (new FormData(nicknameForm).get('nickname') ?? '').toString()
    await setSelfNickname(myActorId, value)
    ui.notifications.info(game.i18n.localize(`${MODULE_ID}.info.NicknameSaved`))
  })

  // ---- delete ----
  contentEl.querySelectorAll('[data-action="delete-contact"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.id
      await setContacts(getContacts(identity).filter(contact => contact.id !== id), identity)
      await renderContactsListScreen(contentEl, context)
    })
  })

  // ---- open the relationship screen ----
  contentEl.querySelectorAll('[data-action="open-relationship"]').forEach(el => {
    el.addEventListener('click', () => {
      openApp(MODULE_ID, { contactId: el.dataset.contactId })
    })
  })

  // ---- toggle the message/call/edit/delete row — a tap, not a hover, same as Messages' "•••" menu ----
  contentEl.querySelectorAll('[data-action="toggle-contact-actions"]').forEach(button => {
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      const id = event.currentTarget.dataset.id
      const row = contentEl.querySelector(`.vtm-contact-actions[data-actions-id="${id}"]`)
      contentEl.querySelectorAll('.vtm-contact-actions').forEach(r => { if (r !== row) r.classList.add('hidden') })
      row?.classList.toggle('hidden')
    })
  })

  // ---- message this contact ----
  contentEl.querySelectorAll('[data-action="message-contact"]').forEach(button => {
    button.addEventListener('click', () => {
      openApp?.('vtm-chronicle-phone-messages', { actorId: button.dataset.actorId })
    })
  })

  // ---- call this contact ----
  contentEl.querySelectorAll('[data-action="call-contact"]:not([disabled])').forEach(button => {
    button.addEventListener('click', () => {
      openApp?.('vtm-chronicle-phone-calls', { callActorId: button.dataset.actorId })
    })
  })

  // ---- toggle inline edit panel ----
  contentEl.querySelectorAll('[data-action="edit-contact"]').forEach(button => {
    button.addEventListener('click', (event) => {
      const id = event.currentTarget.dataset.id
      contentEl.querySelector(`.vtm-contact-edit[data-edit-id="${id}"]`)?.classList.toggle('hidden')
    })
  })

  // ---- choose a custom picture (Phone 0.27+: Photos, Files, Camera, or drop/paste) ----
  const setContactImage = async (id, path) => {
    if (!path) return
    const cropped = await phoneRef?.openImageCropper(path, { aspectRatio: 1, shape: 'circle', outputWidth: 400 })
    if (!cropped) return
    const contacts = getContacts(identity)
    const contact = contacts.find(c => c.id === id)
    if (!contact) return
    contact.img = cropped
    await setContacts(contacts, identity)
    await renderContactsListScreen(contentEl, context)
  }
  contentEl.querySelectorAll('[data-action="choose-image"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.id
      if (phoneRef?.pickImage) {
        const actorId = getContacts(identity).find(c => c.id === id)?.actorId
        setContactImage(id, await phoneRef.pickImage({ title: 'Contact photo', portraitsOf: actorId ? [actorId] : null }))
        return
      }
      const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
      new FilePickerImpl({ type: 'image', callback: (path) => setContactImage(id, path) }).render(true)
    })
  })
  // Drop or paste a picture onto a contact's edit panel (or its row) to use it.
  contentEl.querySelectorAll('.vtm-contact-edit[data-edit-id]').forEach(panel => {
    phoneRef?.acceptImageDrops?.(panel, (path) => setContactImage(panel.dataset.editId, path), { hint: 'Set contact photo' })
  })

  // ---- reset picture back to the linked actor's current portrait ----
  contentEl.querySelectorAll('[data-action="reset-image"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.id
      const contacts = getContacts(identity)
      const contact = contacts.find(c => c.id === id)
      if (!contact) return
      contact.img = ''
      await setContacts(contacts, identity)
      await renderContactsListScreen(contentEl, context)
    })
  })

  // ---- save nickname edit ----
  contentEl.querySelectorAll('[data-action="save-contact"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.id
      const panel = contentEl.querySelector(`.vtm-contact-edit[data-edit-id="${id}"]`)
      const name = panel?.querySelector('.vtm-contact-edit-name')?.value.trim()
      if (!name) return
      const contacts = getContacts(identity)
      const contact = contacts.find(c => c.id === id)
      if (!contact) return
      contact.name = name
      await setContacts(contacts, identity)
      await renderContactsListScreen(contentEl, context)
    })
  })

  // ---- add a new contact ----
  const form = contentEl.querySelector('.vtm-contact-form')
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
        ui.notifications.warn('Nobody picks up at that number.')
        return
      }
      actorId = burner.id
      const mine = context.actor?.id
      if (mine) await phoneRef.learnBurnerNumber?.(burner.id, mine)
    }
    if (!name || !actorId || !game.actors.get(actorId)) return

    await setContacts([...getContacts(identity), {
      id: foundry.utils.randomID(),
      name,
      actorId,
      img: ''
    }], identity)
    form.reset()
    await renderContactsListScreen(contentEl, context)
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

  const actor = game.actors.get(contact.actorId)
  const tab = relationshipTab.get(contentEl) ?? 'relationship'

  const titles = contact.titles ?? [null, null, null]
  const myBond = contact.myBond ?? 0
  const theirBond = contact.theirBond ?? 0

  const data = {
    name: contact.name,
    img: contact.img || faceOf(actor) || DEFAULT_IMG,
    actorName: actor?.name ?? game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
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
  wireRelationshipListeners(contentEl, context, contactId)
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

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone

  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-address-book',
    order: 10,
    color: '#3a7bd5',
    render: renderContactsApp
  })

  game.modules.get(MODULE_ID).api = { getContactOverride, getSelfNickname }

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Contacts' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})
