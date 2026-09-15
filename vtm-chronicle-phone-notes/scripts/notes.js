/**
 * VtM Chronicle Suite — Phone: Notes
 *
 * Each player keeps their own private list of rich-text notes, stored on
 * their own user account (persists until deleted) — "their own" being
 * either the actual logged-in player, or the GM using "View Player Phone".
 * Formatting uses a small, purpose-built toolbar (bold, italic, heading,
 * bullet/numbered list) over a plain contenteditable div — not Foundry's
 * ProseMirror editor, whose toolbar is built for full-page document
 * editing and doesn't fit a 280px-wide phone screen.
 */

const MODULE_ID = 'vtm-chronicle-phone-notes'

const TOOLBAR_BUTTONS = [
  { cmd: 'bold', icon: 'fa-solid fa-bold', title: 'Bold' },
  { cmd: 'italic', icon: 'fa-solid fa-italic', title: 'Italic' },
  { cmd: 'heading', icon: 'fa-solid fa-heading', title: 'Heading' },
  { cmd: 'insertUnorderedList', icon: 'fa-solid fa-list-ul', title: 'Bullet List' },
  { cmd: 'insertOrderedList', icon: 'fa-solid fa-list-ol', title: 'Numbered List' }
]

function getNotes (user) {
  return user.getFlag(MODULE_ID, 'notes') ?? []
}

async function setNotes (notes, user) {
  return user.setFlag(MODULE_ID, 'notes', notes)
}

function isBlank (html) {
  return !html || !html.replace(/<[^>]*>/g, '').trim()
}

function runCommand (editable, cmd) {
  editable.focus()
  if (cmd === 'heading') {
    const current = document.queryCommandValue('formatBlock')
    document.execCommand('formatBlock', false, current?.toLowerCase() === 'h3' ? 'p' : 'h3')
  } else {
    document.execCommand(cmd, false, null)
  }
}

async function renderNotesApp (contentEl, user, editingId = null) {
  const notes = getNotes(user)
    .slice()
    .sort((a, b) => (b.updated ?? b.created) - (a.updated ?? a.created))
    .map(note => ({
      ...note,
      isEditing: note.id === editingId,
      dateLabel: new Date(note.updated ?? note.created).toLocaleString()
    }))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/notes-app.hbs`,
    { notes, toolbar: TOOLBAR_BUTTONS }
  )
  contentEl.innerHTML = html

  // ---- start a new note and go straight into editing it ----
  contentEl.querySelector('[data-action="new-note"]')?.addEventListener('click', async () => {
    const notes = getNotes(user)
    const id = foundry.utils.randomID()
    notes.push({ id, text: '', created: Date.now(), updated: Date.now() })
    await setNotes(notes, user)
    await renderNotesApp(contentEl, user, id)
  })

  // ---- delete ----
  contentEl.querySelectorAll('[data-action="delete-note"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.id
      await setNotes(getNotes(user).filter(note => note.id !== id), user)
      await renderNotesApp(contentEl, user, id === editingId ? null : editingId)
    })
  })

  // ---- open a note for editing ----
  contentEl.querySelectorAll('[data-action="edit-note"]').forEach(button => {
    button.addEventListener('click', (event) => {
      renderNotesApp(contentEl, user, event.currentTarget.dataset.id)
    })
  })

  // ---- wire up the editor for the note currently being edited ----
  if (editingId) {
    const wrapper = contentEl.querySelector(`.vtm-note-editor[data-id="${editingId}"]`)
    const editable = wrapper?.querySelector('.vtm-note-editable')
    if (editable) {
      const note = getNotes(user).find(n => n.id === editingId)
      editable.innerHTML = note?.text ?? ''

      wrapper.querySelectorAll('[data-cmd]').forEach(button => {
        // Prevent the button from stealing focus/selection away from the editable area.
        button.addEventListener('mousedown', (event) => event.preventDefault())
        button.addEventListener('click', () => runCommand(editable, button.dataset.cmd))
      })

      wrapper.querySelector('[data-action="save-note"]')?.addEventListener('click', async () => {
        const contentHtml = editable.innerHTML

        const notes = getNotes(user)
        if (isBlank(contentHtml)) {
          await setNotes(notes.filter(n => n.id !== editingId), user)
        } else {
          const note = notes.find(n => n.id === editingId)
          if (note) {
            note.text = contentHtml
            note.updated = Date.now()
          }
          await setNotes(notes, user)
        }
        await renderNotesApp(contentEl, user, null)
      })

      wrapper.querySelector('[data-action="cancel-note"]')?.addEventListener('click', async () => {
        const notes = getNotes(user)
        const note = notes.find(n => n.id === editingId)
        if (note && isBlank(note.text)) {
          await setNotes(notes.filter(n => n.id !== editingId), user)
        }
        await renderNotesApp(contentEl, user, null)
      })

      editable.focus()
    }
  }
}

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-note-sticky',
    order: 20,
    color: '#e8b923',
    // Inside a GM's NPC Phone, context.user is still the GM's own account
    // (NPCs have no User of their own) — scope to the NPC's own Actor
    // instead, so every NPC phone doesn't share one Notes list: the GM's
    // personal one. Actor documents support getFlag/setFlag exactly like
    // User does.
    render: (contentEl, context) => renderNotesApp(contentEl, context.isNpcPhone ? context.actor : context.user)
  })

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Notes' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})
