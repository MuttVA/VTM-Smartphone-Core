/**
 * VtM Chronicle Suite — Phone: Contacts
 * Registers a Contacts app with vtm-chronicle-phone. Each contact list is
 * stored privately on the viewing player's user account.
 */

const MODULE_ID = 'vtm-chronicle-phone-contacts'

function getContacts () {
  return game.user.getFlag(MODULE_ID, 'contacts') ?? []
}

async function setContacts (contacts) {
  return game.user.setFlag(MODULE_ID, 'contacts', contacts)
}

function initialsFor (name) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase() ?? '').join('')
}

async function renderContactsApp (contentEl) {
  const contacts = getContacts()
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(contact => ({ ...contact, initials: initialsFor(contact.name) }))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/contacts-app.hbs`,
    { contacts }
  )
  contentEl.innerHTML = html

  contentEl.querySelectorAll('[data-action="delete-contact"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.id
      await setContacts(getContacts().filter(contact => contact.id !== id))
      await renderContactsApp(contentEl)
    })
  })

  const form = contentEl.querySelector('.vtm-contact-form')
  form?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(form)
    const name = (data.get('name') ?? '').toString().trim()
    if (!name) return
    const handle = (data.get('handle') ?? '').toString().trim()

    await setContacts([...getContacts(), { id: foundry.utils.randomID(), name, handle }])
    await renderContactsApp(contentEl)
  })
}

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-address-book',
    order: 10,
    render: renderContactsApp
  })

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Contacts' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})
