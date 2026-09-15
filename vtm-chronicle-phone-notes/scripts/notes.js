/**
 * VtM Chronicle Suite — Phone: Notes
 *
 * Each player keeps their own private list of rich-text notes, stored on
 * their own user account (persists until deleted). Uses Foundry's own
 * ProseMirror editor — the same one Journal Entries use — for formatting
 * (bold, italic, headers, bullet/numbered lists, etc), rather than a
 * hand-built text editor.
 */

const MODULE_ID = 'vtm-chronicle-phone-notes'

function getNotes () {
  return game.user.getFlag(MODULE_ID, 'notes') ?? []
}

async function setNotes (notes) {
  return game.user.setFlag(MODULE_ID, 'notes', notes)
}

function isBlank (html) {
  return !html || !html.replace(/<[^>]*>/g, '').trim()
}

async function renderNotesApp (contentEl, editingId = null) {
  const notes = getNotes()
    .slice()
    .sort((a, b) => (b.updated ?? b.created) - (a.updated ?? a.created))
    .map(note => ({
      ...note,
      isEditing: note.id === editingId,
      dateLabel: new Date(note.updated ?? note.created).toLocaleString()
    }))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/notes-app.hbs`,
    { notes }
  )
  contentEl.innerHTML = html

  // ---- start a new note and go straight into editing it ----
  contentEl.querySelector('[data-action="new-note"]')?.addEventListener('click', async () => {
    const notes = getNotes()
    const id = foundry.utils.randomID()
    notes.push({ id, text: '', created: Date.now(), updated: Date.now() })
    await setNotes(notes)
    await renderNotesApp(contentEl, id)
  })

  // ---- delete ----
  contentEl.querySelectorAll('[data-action="delete-note"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.id
      await setNotes(getNotes().filter(note => note.id !== id))
      await renderNotesApp(contentEl, id === editingId ? null : editingId)
    })
  })

  // ---- open a note for editing ----
  contentEl.querySelectorAll('[data-action="edit-note"]').forEach(button => {
    button.addEventListener('click', (event) => {
      renderNotesApp(contentEl, event.currentTarget.dataset.id)
    })
  })

  // ---- mount the rich-text editor for the note currently being edited ----
  if (editingId) {
    const wrapper = contentEl.querySelector(`.vtm-note-editor[data-id="${editingId}"]`)
    const editorRoot = wrapper?.querySelector('.editor')
    if (editorRoot) {
      const note = getNotes().find(n => n.id === editingId)
      const instance = await foundry.applications.ux.ProseMirrorEditor.create(editorRoot, note?.text ?? '', {})

      wrapper.querySelector('[data-action="save-note"]')?.addEventListener('click', async () => {
        const contentHtml = instance.view.dom.innerHTML
        instance.destroy()

        const notes = getNotes()
        if (isBlank(contentHtml)) {
          await setNotes(notes.filter(n => n.id !== editingId))
        } else {
          const note = notes.find(n => n.id === editingId)
          if (note) {
            note.text = contentHtml
            note.updated = Date.now()
          }
          await setNotes(notes)
        }
        await renderNotesApp(contentEl, null)
      })

      wrapper.querySelector('[data-action="cancel-note"]')?.addEventListener('click', async () => {
        instance.destroy()
        const notes = getNotes()
        const note = notes.find(n => n.id === editingId)
        if (note && isBlank(note.text)) {
          await setNotes(notes.filter(n => n.id !== editingId))
        }
        await renderNotesApp(contentEl, null)
      })
    }
  }
}

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-note-sticky',
    order: 20,
    render: (contentEl) => renderNotesApp(contentEl)
  })

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Notes' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})
