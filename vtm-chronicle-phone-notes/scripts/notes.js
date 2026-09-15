/**
 * VtM Chronicle Suite — Phone: Notes
 * Registers a Notes app with vtm-chronicle-phone. Each player's notes are
 * stored privately on their own user account.
 */

const MODULE_ID = 'vtm-chronicle-phone-notes'

function getNotes () {
  return game.user.getFlag(MODULE_ID, 'notes') ?? []
}

async function setNotes (notes) {
  return game.user.setFlag(MODULE_ID, 'notes', notes)
}

async function renderNotesApp (contentEl) {
  const notes = getNotes()
    .slice()
    .sort((a, b) => b.created - a.created)
    .map(note => ({ ...note, date: new Date(note.created).toLocaleString() }))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/notes-app.hbs`,
    { notes }
  )
  contentEl.innerHTML = html

  contentEl.querySelectorAll('[data-action="delete-note"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.id
      await setNotes(getNotes().filter(note => note.id !== id))
      await renderNotesApp(contentEl)
    })
  })

  const form = contentEl.querySelector('.vtm-note-form')
  form?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(form)
    const text = (data.get('text') ?? '').toString().trim()
    if (!text) return

    await setNotes([...getNotes(), { id: foundry.utils.randomID(), text, created: Date.now() }])
    await renderNotesApp(contentEl)
  })
}

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-note-sticky',
    order: 20,
    render: renderNotesApp
  })

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Notes' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})
