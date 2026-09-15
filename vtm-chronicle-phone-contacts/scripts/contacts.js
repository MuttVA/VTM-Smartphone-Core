/**
 * VtM Chronicle Suite — Phone: Contacts
 *
 * Each contact is permanently linked to an Actor the player has at least
 * Limited permission on (the "number" the player picks). The nickname and
 * picture are editable; the linked Actor is not. Picture defaults to the
 * linked Actor's current portrait unless the player picks a custom image.
 * Stored on the viewing player's own user account — "viewing" being either
 * the actual logged-in player, or the GM using "View Player Phone".
 */

const MODULE_ID = 'vtm-chronicle-phone-contacts'
const DEFAULT_IMG = 'icons/svg/mystery-man.svg'

function getContacts (user) {
  return user.getFlag(MODULE_ID, 'contacts') ?? []
}

async function setContacts (contacts, user) {
  return user.setFlag(MODULE_ID, 'contacts', contacts)
}

/**
 * Looks up how `user` has personalized their contact for `actorId` — a
 * custom nickname and/or picture — for other modules (e.g. Messages) that
 * want to show "what this viewer calls them" instead of the Actor's own
 * raw name/portrait. Returns null if this user has no contact entry for
 * that Actor at all.
 */
function getContactOverride (actorId, user) {
  const contact = getContacts(user).find(c => c.actorId === actorId)
  if (!contact) return null
  return { name: contact.name || null, img: contact.img || null }
}

function getAvailableActors (user) {
  return game.actors
    .filter(actor => actor.testUserPermission(user, 'LIMITED'))
    .sort((a, b) => a.name.localeCompare(b.name))
}

async function renderContactsApp (contentEl, { user, openApp }) {
  const actors = getAvailableActors(user)

  const messagesActive = !!game.modules.get('vtm-chronicle-phone-messages')?.active
  const callsActive = !!game.modules.get('vtm-chronicle-phone-calls')?.active

  const contacts = getContacts(user)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(contact => {
      const actor = game.actors.get(contact.actorId)
      return {
        ...contact,
        img: contact.img || actor?.img || DEFAULT_IMG,
        actorName: actor?.name ?? game.i18n.localize(`${MODULE_ID}.UnknownCharacter`),
        canMessage: messagesActive,
        canCall: callsActive
      }
    })

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/contacts-app.hbs`,
    { contacts, actors }
  )
  contentEl.innerHTML = html

  // ---- delete ----
  contentEl.querySelectorAll('[data-action="delete-contact"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.id
      await setContacts(getContacts(user).filter(contact => contact.id !== id), user)
      await renderContactsApp(contentEl, { user, openApp })
    })
  })

  // ---- open the linked character's sheet ----
  contentEl.querySelectorAll('[data-action="open-sheet"]').forEach(img => {
    img.addEventListener('click', () => {
      const actor = game.actors.get(img.dataset.actorId)
      if (!actor) {
        ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.UnknownCharacter`))
        return
      }
      actor.sheet?.render(true)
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

  // ---- choose a custom picture ----
  contentEl.querySelectorAll('[data-action="choose-image"]').forEach(button => {
    button.addEventListener('click', (event) => {
      const id = event.currentTarget.dataset.id
      const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
      const picker = new FilePickerImpl({
        type: 'image',
        callback: async (path) => {
          const contacts = getContacts(user)
          const contact = contacts.find(c => c.id === id)
          if (!contact) return
          contact.img = path
          await setContacts(contacts, user)
          await renderContactsApp(contentEl, { user, openApp })
        }
      })
      picker.render(true)
    })
  })

  // ---- reset picture back to the linked actor's current portrait ----
  contentEl.querySelectorAll('[data-action="reset-image"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.id
      const contacts = getContacts(user)
      const contact = contacts.find(c => c.id === id)
      if (!contact) return
      contact.img = ''
      await setContacts(contacts, user)
      await renderContactsApp(contentEl, { user, openApp })
    })
  })

  // ---- save nickname edit ----
  contentEl.querySelectorAll('[data-action="save-contact"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.id
      const panel = contentEl.querySelector(`.vtm-contact-edit[data-edit-id="${id}"]`)
      const name = panel?.querySelector('.vtm-contact-edit-name')?.value.trim()
      if (!name) return
      const contacts = getContacts(user)
      const contact = contacts.find(c => c.id === id)
      if (!contact) return
      contact.name = name
      await setContacts(contacts, user)
      await renderContactsApp(contentEl, { user, openApp })
    })
  })

  // ---- add a new contact ----
  const form = contentEl.querySelector('.vtm-contact-form')
  form?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(form)
    const name = (data.get('name') ?? '').toString().trim()
    const actorId = (data.get('actorId') ?? '').toString()
    if (!name || !actorId || !game.actors.get(actorId)) return

    await setContacts([...getContacts(user), {
      id: foundry.utils.randomID(),
      name,
      actorId,
      img: ''
    }], user)
    form.reset()
    await renderContactsApp(contentEl, { user, openApp })
  })
}

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-address-book',
    order: 10,
    color: '#3a7bd5',
    render: renderContactsApp
  })

  game.modules.get(MODULE_ID).api = { getContactOverride }

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Contacts' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})
