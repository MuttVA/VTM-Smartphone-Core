/**
 * VtM Chronicle Suite — Phone: Notes (0.7.0)
 *
 * A modern notes app for the phone:
 *   - notes with a compact rich-text toolbar (bold, italic, strike, heading, lists, checklists)
 *   - autosave while typing, pinned notes, folders, search, undo after delete
 *   - handouts: the Storyteller sends a letter, a clue or a picture to players' phones. It arrives
 *     as a notification, sits read-only in the Handouts folder, and can be kept as a note.
 *
 * Where things live:
 *   notes     flag `notes`   on the User (or, inside a GM's NPC Phone, on that NPC's Actor)
 *   folders   flag `folders` on the same document
 *   handouts  flag `handouts` on each receiving User (the GM writes it, the player marks it read)
 *
 * For other modules and macros (GM only):
 *   const notes = game.modules.get('vtm-chronicle-phone-notes').api
 *   await notes.sendHandout({ to: ['userId'] | 'all', title, html, img, from, fromImg })
 *   await notes.sendJournal(journalEntryOrPage, { to, from })
 *   await notes.unsendHandout(handoutId)
 */

import * as R from './rules.js'

const MODULE_ID = 'vtm-chronicle-phone-notes'
const PHONE_ID = 'vtm-chronicle-phone'
const HANDOUT_ICON = 'fa-solid fa-envelope-open-text'
const MAX_HANDOUTS = 100
const SAVE_DELAY = 600

const L = (key, fallback, data = null) => {
  const full = `${MODULE_ID}.${key}`
  const text = data ? game.i18n?.format?.(full, data) : game.i18n?.localize?.(full)
  if (text && text !== full) return text
  return data ? fallback.replace(/\{(\w+)\}/g, (_, k) => data[k] ?? '') : fallback
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const phoneApi = () => game.modules.get(PHONE_ID)?.api
const coreUi = () => game.modules.get('vtm-chronicle-core')?.api?.ui
const sound = (name) => { try { coreUi()?.sound?.(name) } catch { /* sounds are optional */ } }

/* ------------------------------------------------------------ storage */

const notesOf = (doc) => foundry.utils.deepClone(doc?.getFlag(MODULE_ID, 'notes') ?? [])
const foldersOf = (doc) => foundry.utils.deepClone(doc?.getFlag(MODULE_ID, 'folders') ?? [])
const handoutsOf = (user) => (user?.documentName === 'User' ? foundry.utils.deepClone(user.getFlag(MODULE_ID, 'handouts') ?? []) : [])
const saveNotes = (doc, notes) => doc.setFlag(MODULE_ID, 'notes', notes)
const saveFolders = (doc, folders) => doc.setFlag(MODULE_ID, 'folders', folders)
const saveHandouts = (user, list) => user.setFlag(MODULE_ID, 'handouts', list)
const unreadCount = (user) => handoutsOf(user).filter(h => !h.readAt).length

/** Players (not GMs), with their character's name, for the send sheet. */
function players () {
  return game.users.filter(u => !u.isGM).map(u => ({
    id: u.id,
    name: u.name,
    character: u.character?.name ?? '',
    active: !!u.active,
    color: u.color?.css ?? u.color ?? '#888'
  }))
}

/** Journal text can carry @UUID[...]{Label} links players couldn't open from a phone: keep the label. */
function cleanJournalHTML (html = '') {
  return String(html)
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, '$1')
    .replace(/@\w+\[[^\]]*\]/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
}

/* ------------------------------------------------------------ handouts (GM) */

/**
 * Send a handout to players' phones. Every recipient gets the same id, so the Storyteller's
 * Sent list shows one entry with who has read it.
 */
async function sendHandout ({ to = 'all', title = '', html = '', img = '', from = '', fromImg = '' } = {}) {
  if (!game.user.isGM) {
    ui.notifications.warn(L('errors.GMOnly', 'Only the Storyteller can send handouts.'))
    return null
  }
  const ids = to === 'all' ? players().map(p => p.id) : [...new Set([].concat(to ?? []))]
  const users = ids.map(id => game.users.get(id)).filter(u => u && !u.isGM)
  if (!users.length) {
    ui.notifications.warn(L('errors.NoRecipients', 'Pick at least one player.'))
    return null
  }
  const entry = {
    id: foundry.utils.randomID(),
    title: String(title || R.titleOf({ text: html }, L('handout.Untitled', 'Handout'))).slice(0, 120),
    html: String(html ?? ''),
    img: String(img ?? ''),
    from: String(from ?? '').slice(0, 60),
    fromImg: String(fromImg ?? ''),
    sent: Date.now(),
    sentBy: game.user.id,
    readAt: null
  }
  const phone = phoneApi()
  for (const user of users) {
    await saveHandouts(user, [entry, ...handoutsOf(user)].slice(0, MAX_HANDOUTS))
    try {
      await phone?.pushNotification?.({
        title: entry.from || L('handout.NewTitle', 'New handout'),
        body: entry.title,
        icon: HANDOUT_ICON,
        appId: MODULE_ID,
        params: { handout: entry.id }
      }, user)
    } catch (err) { console.warn(`${MODULE_ID} | notification failed`, err) }
  }
  try {
    game.modules.get('vtm-chronicle-core')?.api?.wire?.emit('notes.handout', {
      source: MODULE_ID,
      icon: HANDOUT_ICON,
      title: L('wire.Sent', 'Handout "{title}" sent to {names}', { title: entry.title, names: users.map(u => u.name).join(', ') }),
      data: { handoutId: entry.id, userIds: users.map(u => u.id) }
    })
  } catch { /* the wire is optional */ }
  return { id: entry.id, users: users.map(u => u.id) }
}

/** Take a handout back from every phone it went to. */
async function unsendHandout (id) {
  if (!game.user.isGM || !id) return 0
  let n = 0
  for (const user of game.users) {
    const list = handoutsOf(user)
    if (!list.some(h => h.id === id)) continue
    await saveHandouts(user, list.filter(h => h.id !== id))
    n++
  }
  return n
}

/** Everything the Storyteller has sent, newest first: { entry, recipients: [{ id, name, readAt }] }. */
function sentHandouts () {
  const byId = new Map()
  for (const user of game.users) {
    if (user.isGM) continue
    for (const h of handoutsOf(user)) {
      if (!h.sentBy) continue
      if (!byId.has(h.id)) byId.set(h.id, { entry: h, recipients: [] })
      byId.get(h.id).recipients.push({ id: user.id, name: user.name, character: user.character?.name ?? '', readAt: h.readAt ?? null })
    }
  }
  return [...byId.values()].sort((a, b) => b.entry.sent - a.entry.sent)
}

/** A Journal entry (all its pages) or one page, as handout title/html/img. */
function journalToHandout (doc) {
  const pages = doc?.documentName === 'JournalEntryPage' ? [doc] : [...(doc?.pages?.contents ?? doc?.pages ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))
  let img = ''
  const parts = []
  for (const page of pages) {
    if (page.type === 'image' && page.src) {
      if (!img) img = page.src
      else parts.push(`<p><img src="${esc(page.src)}" alt=""></p>`)
      if (page.image?.caption) parts.push(`<p><em>${esc(page.image.caption)}</em></p>`)
    } else if (page.type === 'text' && page.text?.content) {
      if (pages.length > 1) parts.push(`<h3>${esc(page.name)}</h3>`)
      parts.push(cleanJournalHTML(page.text.content))
    }
  }
  return { title: doc?.name ?? '', html: parts.join(''), img }
}

/** Send a Journal entry or page. With no `to`, asks the GM who it goes to. */
async function sendJournal (doc, { to = null, from = '' } = {}) {
  if (!game.user.isGM || !doc) return null
  const handout = journalToHandout(doc)
  if (!handout.html && !handout.img) {
    ui.notifications.warn(L('errors.EmptyJournal', 'That journal has no text or picture to send.'))
    return null
  }
  if (to) return sendHandout({ ...handout, to, from })
  const picked = await askRecipients(handout.title, from)
  if (!picked) return null
  return sendHandout({ ...handout, title: picked.title || handout.title, to: picked.to, from: picked.from })
}

/** The Journal sidebar's "Send to phones" asks here: players, who it's from, title. */
async function askRecipients (title, from = '') {
  const Dialog = foundry.applications?.api?.DialogV2
  if (!Dialog) return null
  const list = players()
  const content = `
    <div class="vn-dialog">
      <label>${esc(L('send.Title', 'Title'))}<input type="text" name="title" value="${esc(title)}"></label>
      <label>${esc(L('send.From', 'From'))}<input type="text" name="from" value="${esc(from)}" placeholder="${esc(L('send.FromHint', 'Left empty: no sender'))}"></label>
      <fieldset><legend>${esc(L('send.To', 'Send to'))}</legend>
        ${list.map(p => `<label class="vn-dialog-check"><input type="checkbox" name="to" value="${p.id}" checked> ${esc(p.name)}${p.character ? ` <span>(${esc(p.character)})</span>` : ''}</label>`).join('') || `<p>${esc(L('send.NoPlayers', 'No players in this world.'))}</p>`}
      </fieldset>
    </div>`
  const result = await Dialog.prompt({
    window: { title: L('send.DialogTitle', 'Send to phones'), icon: HANDOUT_ICON },
    content,
    ok: {
      label: L('send.Send', 'Send'),
      icon: 'fa-solid fa-paper-plane',
      callback: (event, button) => {
        const form = button.form
        return {
          title: form.elements.title.value.trim(),
          from: form.elements.from.value.trim(),
          to: [...form.querySelectorAll('input[name="to"]:checked')].map(i => i.value)
        }
      }
    },
    rejectClose: false
  }).catch(() => null)
  if (!result?.to?.length) return null
  return result
}

/* ------------------------------------------------------------ app state */

/** Every place the app is drawn right now. */
const mounts = new Set()
/** Last folder each notebook was on, so coming back to Notes lands where you left it. */
const lastFolder = new Map()

const TOOLBAR = [
  { cmd: 'bold', icon: 'fa-solid fa-bold', title: 'Bold' },
  { cmd: 'italic', icon: 'fa-solid fa-italic', title: 'Italic' },
  { cmd: 'strikeThrough', icon: 'fa-solid fa-strikethrough', title: 'Strikethrough' },
  { cmd: 'heading', icon: 'fa-solid fa-heading', title: 'Heading' },
  { cmd: 'insertUnorderedList', icon: 'fa-solid fa-list-ul', title: 'Bullet list' },
  { cmd: 'insertOrderedList', icon: 'fa-solid fa-list-ol', title: 'Numbered list' },
  { cmd: 'checklist', icon: 'fa-solid fa-list-check', title: 'Checklist' }
]

const GROUP_LABELS = {
  pinned: () => L('group.Pinned', 'Pinned'),
  today: () => L('group.Today', 'Today'),
  week: () => L('group.Week', 'Previous 7 Days'),
  month: () => L('group.Month', 'Previous 30 Days'),
  earlier: () => L('group.Earlier', 'Earlier')
}

function injectStylesheet () {
  // Foundry only reads a module's `styles` at server start, so make sure ours is on the page anyway.
  const href = `modules/${MODULE_ID}/styles/notes.css`
  if (document.querySelector(`link[href$="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

/* ------------------------------------------------------------ the app */

function mountApp (contentEl, context) {
  injectStylesheet()
  const owner = context.isNpcPhone ? context.actor : context.user
  if (!owner) {
    contentEl.innerHTML = `<p class="vtm-phone-empty">${esc(L('NoOwner', 'No one to keep notes for.'))}</p>`
    return
  }
  const hasHandouts = owner.documentName === 'User'
  // The Storyteller writes handouts from their own phone or an NPC's (signed as that NPC).
  const storyteller = game.user.isGM && (context.isNpcPhone || owner.id === game.user.id)
  // Reading a handout only counts when its player reads it, not a GM looking at their phone.
  const ownReader = hasHandouts && owner.id === game.user.id
  const key = owner.uuid ?? owner.id
  const params = context.params ?? {}

  const state = {
    view: 'list',
    folder: lastFolder.get(key) ?? 'all',
    query: '',
    noteId: null,
    handoutId: null,
    sheet: null,
    undo: null,
    send: null
  }
  if (params.handout && hasHandouts) { state.view = 'handout'; state.handoutId = params.handout; state.folder = 'handouts' }
  if (params.noteId) { state.view = 'edit'; state.noteId = params.noteId }

  const token = foundry.utils.randomID()
  contentEl.dataset.vnMount = token
  const mount = { el: contentEl, owner, state, draw: null, flush: null }
  mounts.add(mount)

  let saveTimer = null
  let pendingHTML = null

  const alive = () => contentEl.isConnected && contentEl.dataset.vnMount === token

  /* ---------- saving ---------- */

  const flush = async () => {
    clearTimeout(saveTimer)
    saveTimer = null
    if (pendingHTML === null || !state.noteId) return
    const html = pendingHTML
    pendingHTML = null
    const notes = notesOf(owner)
    const note = notes.find(n => n.id === state.noteId)
    if (!note || note.text === html) return
    note.text = html
    note.updated = Date.now()
    await saveNotes(owner, notes)
    const status = contentEl.querySelector('.vn-status-saved')
    if (status) status.textContent = L('editor.Saved', 'Saved')
  }
  mount.flush = flush

  const queueSave = (html) => {
    pendingHTML = html
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => { flush().catch(err => console.error(`${MODULE_ID} | save failed`, err)) }, SAVE_DELAY)
    const status = contentEl.querySelector('.vn-status-saved')
    if (status) status.textContent = L('editor.Saving', 'Editing…')
    const count = contentEl.querySelector('.vn-status-words')
    if (count) count.textContent = L('editor.Words', '{n} words', { n: R.wordCount(html) })
  }

  /** Leave the editor: save, and forget a note that was never written in. */
  const closeEditor = async () => {
    const editable = contentEl.querySelector('.vn-editable')
    if (editable && state.noteId) pendingHTML = editable.innerHTML
    await flush()
    const notes = notesOf(owner)
    const note = notes.find(n => n.id === state.noteId)
    if (note && R.isBlank(note.text)) await saveNotes(owner, notes.filter(n => n.id !== note.id))
    state.noteId = null
    state.view = 'list'
    state.sheet = null
  }

  /* ---------- note ops ---------- */

  const newNote = async () => {
    const notes = R.withoutBlank(notesOf(owner))
    const id = foundry.utils.randomID()
    const folder = !['all', 'pinned', 'handouts', 'sent'].includes(state.folder) ? state.folder : null
    notes.push({ id, text: '', created: Date.now(), updated: Date.now(), pinned: state.folder === 'pinned', folder })
    await saveNotes(owner, notes)
    state.view = 'edit'
    state.noteId = id
    state.sheet = null
    sound('open')
    draw()
  }

  const updateNote = async (id, patch) => {
    const notes = notesOf(owner)
    const note = notes.find(n => n.id === id)
    if (!note) return
    Object.assign(note, patch)
    await saveNotes(owner, notes)
  }

  const deleteNote = async (id) => {
    const before = notesOf(owner)
    const note = before.find(n => n.id === id)
    if (!note) return
    await saveNotes(owner, before.filter(n => n.id !== id))
    sound('close')
    if (!R.isBlank(note.text)) showUndo(L('undo.NoteDeleted', 'Note deleted'), () => saveNotes(owner, [...notesOf(owner).filter(n => n.id !== id), note]))
  }

  const deleteHandout = async (id) => {
    const before = handoutsOf(owner)
    const h = before.find(x => x.id === id)
    if (!h) return
    await saveHandouts(owner, before.filter(x => x.id !== id))
    phoneApi()?.refreshHomeScreens?.()
    showUndo(L('undo.HandoutDeleted', 'Handout deleted'), () => saveHandouts(owner, [h, ...handoutsOf(owner).filter(x => x.id !== id)]))
  }

  const keepHandout = async (id) => {
    const h = handoutsOf(owner).find(x => x.id === id)
    if (!h) return
    const parts = [`<h3>${esc(h.title)}</h3>`]
    if (h.from) parts.push(`<p><em>${esc(L('handout.FromLine', 'From {from}', { from: h.from }))}</em></p>`)
    if (h.img) parts.push(`<p><img src="${esc(h.img)}" alt=""></p>`)
    parts.push(h.html || '')
    const notes = notesOf(owner)
    const nid = foundry.utils.randomID()
    notes.push({ id: nid, text: parts.join(''), created: Date.now(), updated: Date.now(), pinned: false, folder: null, fromHandout: h.id })
    await saveNotes(owner, notes)
    toast(L('handout.Kept', 'Saved to your notes'))
    state.view = 'edit'
    state.noteId = nid
    draw()
  }

  const markRead = async (id) => {
    if (!ownReader) return
    const list = handoutsOf(owner)
    const h = list.find(x => x.id === id)
    if (!h || h.readAt) return
    h.readAt = Date.now()
    await saveHandouts(owner, list)
    phoneApi()?.refreshHomeScreens?.()
  }

  /* ---------- folders ---------- */

  const addFolder = async (name) => {
    name = String(name ?? '').trim().slice(0, 40)
    if (!name) return null
    const folders = foldersOf(owner)
    const existing = folders.find(f => f.name.toLowerCase() === name.toLowerCase())
    if (existing) return existing.id
    const id = foundry.utils.randomID()
    folders.push({ id, name })
    await saveFolders(owner, folders)
    return id
  }

  const renameFolder = async (id, name) => {
    name = String(name ?? '').trim().slice(0, 40)
    if (!name) return
    const folders = foldersOf(owner)
    const f = folders.find(x => x.id === id)
    if (!f) return
    f.name = name
    await saveFolders(owner, folders)
  }

  /** Deleting a folder keeps its notes: they go back to All. */
  const deleteFolder = async (id) => {
    const folders = foldersOf(owner)
    const f = folders.find(x => x.id === id)
    if (!f) return
    const notes = notesOf(owner)
    const moved = notes.filter(n => n.folder === id).map(n => n.id)
    for (const n of notes) if (n.folder === id) n.folder = null
    await saveNotes(owner, notes)
    await saveFolders(owner, folders.filter(x => x.id !== id))
    state.folder = 'all'
    lastFolder.set(key, 'all')
    showUndo(L('undo.FolderDeleted', 'Folder "{name}" deleted', { name: f.name }), async () => {
      await saveFolders(owner, [...foldersOf(owner), f])
      const again = notesOf(owner)
      for (const n of again) if (moved.includes(n.id)) n.folder = id
      await saveNotes(owner, again)
    })
  }

  /* ---------- little UI helpers ---------- */

  function toast (text) {
    const ui2 = coreUi()
    if (ui2?.toast) ui2.toast(text, { icon: 'fa-solid fa-note-sticky', duration: 2600 })
    else ui.notifications.info(text)
  }

  function showUndo (label, restore) {
    clearTimeout(state.undo?.timer)
    state.undo = {
      label,
      restore,
      timer: setTimeout(() => { state.undo = null; contentEl.querySelector('.vn-snack')?.remove() }, 6000)
    }
    if (alive()) draw()
  }

  /* ---------- drawing ---------- */

  function folderLabel (id, folders = foldersOf(owner)) {
    if (id === 'all') return L('folder.All', 'Notes')
    if (id === 'pinned') return L('folder.Pinned', 'Pinned')
    if (id === 'handouts') return L('folder.Handouts', 'Handouts')
    if (id === 'sent') return L('folder.Sent', 'Sent')
    return folders.find(f => f.id === id)?.name ?? L('folder.All', 'Notes')
  }

  function noteRow (note, folders) {
    const folderName = state.folder === 'all' && note.folder ? folders.find(f => f.id === note.folder)?.name : ''
    return `
      <li class="vn-row" data-act="open" data-id="${note.id}" tabindex="0">
        <div class="vn-row-main">
          <div class="vn-row-title">${note.pinned ? '<i class="fa-solid fa-thumbtack vn-row-pin"></i>' : ''}${esc(R.titleOf(note, L('note.New', 'New Note')))}</div>
          <div class="vn-row-sub"><span class="vn-when">${esc(R.shortWhen(note.updated ?? note.created))}</span>${esc(R.snippetOf(note, L('note.NoText', 'No additional text')))}</div>
          ${folderName ? `<div class="vn-row-folder"><i class="fa-regular fa-folder"></i> ${esc(folderName)}</div>` : ''}
        </div>
        <div class="vn-row-tools">
          <button type="button" data-act="pin" data-id="${note.id}" title="${esc(note.pinned ? L('note.Unpin', 'Unpin') : L('note.Pin', 'Pin'))}" class="${note.pinned ? 'on' : ''}"><i class="fa-solid fa-thumbtack"></i></button>
          <button type="button" data-act="delete" data-id="${note.id}" title="${esc(L('note.Delete', 'Delete'))}"><i class="fa-solid fa-trash-can"></i></button>
        </div>
      </li>`
  }

  function handoutRow (h) {
    return `
      <li class="vn-row vn-row-handout ${h.readAt ? '' : 'unread'}" data-act="handout" data-id="${h.id}" tabindex="0">
        <div class="vn-row-icon">${h.fromImg ? `<img src="${esc(h.fromImg)}" alt="">` : `<i class="${HANDOUT_ICON}"></i>`}</div>
        <div class="vn-row-main">
          <div class="vn-row-title">${esc(h.title)}</div>
          <div class="vn-row-sub"><span class="vn-when">${esc(R.shortWhen(h.sent))}</span>${esc(h.from ? L('handout.FromLine', 'From {from}', { from: h.from }) : R.snippetOf(h, ''))}</div>
        </div>
        ${h.img ? `<div class="vn-row-thumb" style="background-image:url('${esc(h.img)}')"></div>` : ''}
      </li>`
  }

  function bodyHTML () {
    const folders = foldersOf(owner)
    const all = R.withoutBlank(notesOf(owner), state.noteId)
    const q = state.query.trim()

    if (q) {
      const notes = R.sortNotes(all.filter(n => R.matches(n, q)))
      const hs = hasHandouts ? handoutsOf(owner).filter(h => R.matches(h, q)) : []
      if (!notes.length && !hs.length) return `<div class="vn-empty"><i class="fa-solid fa-magnifying-glass"></i><p>${esc(L('search.None', 'No results for "{q}"', { q }))}</p></div>`
      return `
        ${notes.length ? `<h3 class="vn-sec">${esc(L('search.Notes', 'Notes'))} <span>${notes.length}</span></h3><ul class="vn-list">${notes.map(n => noteRow(n, folders)).join('')}</ul>` : ''}
        ${hs.length ? `<h3 class="vn-sec">${esc(L('folder.Handouts', 'Handouts'))} <span>${hs.length}</span></h3><ul class="vn-list">${hs.map(handoutRow).join('')}</ul>` : ''}`
    }

    if (state.folder === 'handouts') {
      const hs = handoutsOf(owner).sort((a, b) => b.sent - a.sent)
      if (!hs.length) return `<div class="vn-empty"><i class="${HANDOUT_ICON}"></i><p>${esc(L('handout.None', 'Nothing has been slipped to you yet.'))}</p></div>`
      return `<ul class="vn-list">${hs.map(handoutRow).join('')}</ul>`
    }

    if (state.folder === 'sent') {
      const sent = sentHandouts()
      if (!sent.length) return `<div class="vn-empty"><i class="fa-solid fa-paper-plane"></i><p>${esc(L('sent.None', 'Handouts you send show up here, with who has read them.'))}</p></div>`
      return `<ul class="vn-list">${sent.map(({ entry, recipients }) => `
        <li class="vn-row vn-row-sent" data-act="sent-open" data-id="${entry.id}" tabindex="0">
          <div class="vn-row-main">
            <div class="vn-row-title">${esc(entry.title)}</div>
            <div class="vn-row-sub"><span class="vn-when">${esc(R.shortWhen(entry.sent))}</span>${esc(entry.from ? L('handout.FromLine', 'From {from}', { from: entry.from }) : L('sent.NoSender', 'No sender'))}</div>
            <div class="vn-receipts">${recipients.map(r => `<span class="vn-receipt ${r.readAt ? 'read' : ''}" title="${esc(r.readAt ? L('sent.ReadAt', 'Read {when}', { when: R.shortWhen(r.readAt) }) : L('sent.Unread', 'Not read yet'))}"><i class="fa-solid ${r.readAt ? 'fa-check-double' : 'fa-check'}"></i> ${esc(r.name)}</span>`).join('')}</div>
          </div>
          <div class="vn-row-tools vn-row-tools-on">
            <button type="button" data-act="unsend" data-id="${entry.id}" title="${esc(L('sent.Unsend', 'Unsend'))}"><i class="fa-solid fa-rotate-left"></i></button>
          </div>
        </li>`).join('')}</ul>`
    }

    const shown = all.filter(n => R.inFolder(n, state.folder))
    if (!shown.length) {
      const msg = state.folder === 'all'
        ? L('note.NoneYet', 'No notes yet. Tap the pen to write one.')
        : state.folder === 'pinned' ? L('note.NonePinned', 'Pin a note to keep it at the top.') : L('note.NoneInFolder', 'This folder is empty.')
      return `<div class="vn-empty"><i class="fa-regular fa-note-sticky"></i><p>${esc(msg)}</p></div>`
    }
    return R.groupNotes(shown).map(g => `
      <h3 class="vn-sec">${esc(GROUP_LABELS[g.key]())}</h3>
      <ul class="vn-list">${g.notes.map(n => noteRow(n, folders)).join('')}</ul>`).join('')
  }

  function chipsHTML () {
    const folders = foldersOf(owner)
    const unread = hasHandouts ? unreadCount(owner) : 0
    const notes = R.withoutBlank(notesOf(owner), state.noteId)
    const chip = (id, label, icon = '', extra = '') => `<button type="button" class="vn-chip ${state.folder === id ? 'on' : ''}" data-act="folder" data-id="${esc(id)}">${icon ? `<i class="${icon}"></i>` : ''}<span>${esc(label)}</span>${extra}</button>`
    return [
      chip('all', L('folder.AllChip', 'All')),
      notes.some(n => n.pinned) ? chip('pinned', L('folder.Pinned', 'Pinned'), 'fa-solid fa-thumbtack') : '',
      ...folders.map(f => chip(f.id, f.name, 'fa-regular fa-folder', `<em>${notes.filter(n => n.folder === f.id).length}</em>`)),
      hasHandouts && !storyteller ? chip('handouts', L('folder.Handouts', 'Handouts'), HANDOUT_ICON, unread ? `<b class="vn-dot">${unread}</b>` : '') : '',
      storyteller ? chip('sent', L('folder.Sent', 'Sent'), 'fa-solid fa-paper-plane') : '',
      `<button type="button" class="vn-chip vn-chip-add" data-act="folder-new" title="${esc(L('folder.New', 'New folder'))}"><i class="fa-solid fa-folder-plus"></i></button>`
    ].join('')
  }

  function listHTML () {
    const custom = !['all', 'pinned', 'handouts', 'sent'].includes(state.folder)
    const count = state.folder === 'handouts'
      ? handoutsOf(owner).length
      : state.folder === 'sent' ? sentHandouts().length : R.withoutBlank(notesOf(owner)).filter(n => R.inFolder(n, state.folder)).length
    const countLabel = state.folder === 'handouts' || state.folder === 'sent'
      ? (count === 1 ? L('count.OneHandout', '1 handout') : L('count.Handouts', '{n} handouts', { n: count }))
      : (count === 1 ? L('count.One', '1 note') : L('count.Notes', '{n} notes', { n: count }))
    return `
      <div class="vn vn-view-list" data-view="list">
        <header class="vn-head">
          <h2 class="vn-title">${esc(folderLabel(state.folder))}</h2>
          ${custom ? `<button type="button" class="vn-icon" data-act="folder-menu" title="${esc(L('folder.Options', 'Folder options'))}"><i class="fa-solid fa-ellipsis"></i></button>` : ''}
        </header>
        <label class="vn-search">
          <i class="fa-solid fa-magnifying-glass"></i>
          <input type="search" data-search placeholder="${esc(L('search.Placeholder', 'Search'))}" value="${esc(state.query)}" autocomplete="off" spellcheck="false">
          <button type="button" class="vn-search-clear ${state.query ? '' : 'hidden'}" data-act="clear-search" title="${esc(L('search.Clear', 'Clear'))}"><i class="fa-solid fa-circle-xmark"></i></button>
        </label>
        <nav class="vn-chips">${chipsHTML()}</nav>
        <div class="vn-body">${bodyHTML()}</div>
        <footer class="vn-foot">
          <span class="vn-foot-count">${esc(countLabel)}</span>
          ${state.folder === 'handouts' || state.folder === 'sent' ? '<span class="vn-compose-spacer"></span>' : `<button type="button" class="vn-compose" data-act="new" title="${esc(L('note.NewNote', 'New note'))}"><i class="fa-solid fa-pen-to-square"></i></button>`}
        </footer>
        ${sheetHTML()}
        ${snackHTML()}
      </div>`
  }

  function editHTML () {
    const note = notesOf(owner).find(n => n.id === state.noteId)
    if (!note) { state.view = 'list'; state.noteId = null; return listHTML() }
    const folders = foldersOf(owner)
    const back = folderLabel(state.folder === 'handouts' || state.folder === 'sent' ? 'all' : state.folder, folders)
    const inFolder = note.folder ? folders.find(f => f.id === note.folder)?.name : ''
    return `
      <div class="vn vn-view-edit" data-view="edit">
        <div class="vn-bar">
          <button type="button" class="vn-back" data-act="back"><i class="fa-solid fa-chevron-left"></i><span>${esc(back)}</span></button>
          <span class="vn-bar-gap"></span>
          <button type="button" class="vn-icon ${note.pinned ? 'on' : ''}" data-act="pin-this" title="${esc(note.pinned ? L('note.Unpin', 'Unpin') : L('note.Pin', 'Pin'))}"><i class="fa-solid fa-thumbtack"></i></button>
          <button type="button" class="vn-icon" data-act="move" title="${esc(L('note.Move', 'Move to folder'))}"><i class="fa-regular fa-folder"></i></button>
          ${storyteller ? `<button type="button" class="vn-icon" data-act="send" title="${esc(L('send.Button', 'Send to phones'))}"><i class="fa-solid fa-paper-plane"></i></button>` : ''}
          <button type="button" class="vn-icon" data-act="delete-this" title="${esc(L('note.Delete', 'Delete'))}"><i class="fa-solid fa-trash-can"></i></button>
        </div>
        <div class="vn-meta">${esc(L('editor.Edited', 'Edited {when}', { when: R.shortWhen(note.updated ?? note.created) }))}${inFolder ? ` · <i class="fa-regular fa-folder"></i> ${esc(inFolder)}` : ''}</div>
        <div class="vn-editable" contenteditable="true" spellcheck="true" data-placeholder="${esc(L('editor.Placeholder', 'Start writing. The first line is the title.'))}"></div>
        <div class="vn-status"><span class="vn-status-saved">${esc(L('editor.Saved', 'Saved'))}</span><span class="vn-status-words">${esc(L('editor.Words', '{n} words', { n: R.wordCount(note.text) }))}</span></div>
        <div class="vn-tools">
          ${TOOLBAR.map(b => `<button type="button" data-cmd="${b.cmd}" title="${esc(L(`tool.${b.cmd}`, b.title))}"><i class="${b.icon}"></i></button>`).join('')}
        </div>
        ${sheetHTML()}
        ${snackHTML()}
      </div>`
  }

  function letterHTML (h, { preview = false } = {}) {
    return `
      <article class="vn-letter">
        <header class="vn-letter-head">
          ${h.fromImg ? `<img class="vn-letter-avatar" src="${esc(h.fromImg)}" alt="">` : `<span class="vn-letter-avatar vn-letter-seal"><i class="${HANDOUT_ICON}"></i></span>`}
          <div>
            <div class="vn-letter-from">${esc(h.from || L('handout.Anonymous', 'Left for you'))}</div>
            <div class="vn-letter-when">${esc(R.shortWhen(h.sent))}${preview ? ` · ${esc(L('sent.Preview', 'as the players see it'))}` : ''}</div>
          </div>
        </header>
        <h2 class="vn-letter-title">${esc(h.title)}</h2>
        ${h.img ? `<img class="vn-letter-img" src="${esc(h.img)}" alt="" data-act="zoom">` : ''}
        <div class="vn-letter-body">${h.html || ''}</div>
      </article>`
  }

  function handoutHTML () {
    const h = handoutsOf(owner).find(x => x.id === state.handoutId)
    if (!h) { state.view = 'list'; state.folder = 'handouts'; return listHTML() }
    return `
      <div class="vn vn-view-handout" data-view="handout">
        <div class="vn-bar">
          <button type="button" class="vn-back" data-act="back"><i class="fa-solid fa-chevron-left"></i><span>${esc(L('folder.Handouts', 'Handouts'))}</span></button>
          <span class="vn-bar-gap"></span>
          <button type="button" class="vn-icon" data-act="handout-delete" data-id="${h.id}" title="${esc(L('handout.Delete', 'Delete'))}"><i class="fa-solid fa-trash-can"></i></button>
        </div>
        <div class="vn-body vn-letter-wrap">${letterHTML(h)}</div>
        <footer class="vn-foot vn-foot-center">
          <button type="button" class="vn-btn" data-act="keep" data-id="${h.id}"><i class="fa-solid fa-note-sticky"></i> ${esc(L('handout.Keep', 'Save to my notes'))}</button>
        </footer>
        ${snackHTML()}
      </div>`
  }

  function sentPreviewHTML () {
    const item = sentHandouts().find(s => s.entry.id === state.handoutId)
    if (!item) { state.view = 'list'; state.folder = 'sent'; return listHTML() }
    return `
      <div class="vn vn-view-handout" data-view="sent">
        <div class="vn-bar">
          <button type="button" class="vn-back" data-act="back"><i class="fa-solid fa-chevron-left"></i><span>${esc(L('folder.Sent', 'Sent'))}</span></button>
          <span class="vn-bar-gap"></span>
          <button type="button" class="vn-icon" data-act="unsend" data-id="${item.entry.id}" title="${esc(L('sent.Unsend', 'Unsend'))}"><i class="fa-solid fa-rotate-left"></i></button>
        </div>
        <div class="vn-body vn-letter-wrap">
          <div class="vn-receipts vn-receipts-big">${item.recipients.map(r => `<span class="vn-receipt ${r.readAt ? 'read' : ''}"><i class="fa-solid ${r.readAt ? 'fa-check-double' : 'fa-check'}"></i> ${esc(r.name)}${r.readAt ? ` · ${esc(R.shortWhen(r.readAt))}` : ''}</span>`).join('')}</div>
          ${letterHTML(item.entry, { preview: true })}
        </div>
      </div>`
  }

  function sheetHTML () {
    if (!state.sheet) return ''
    const folders = foldersOf(owner)
    let inner = ''
    if (state.sheet === 'move') {
      const note = notesOf(owner).find(n => n.id === state.noteId)
      inner = `
        <h3>${esc(L('note.Move', 'Move to folder'))}</h3>
        <ul class="vn-pick">
          <li><button type="button" data-act="move-to" data-id="" class="${!note?.folder ? 'on' : ''}"><i class="fa-regular fa-note-sticky"></i> ${esc(L('folder.None', 'No folder'))}</button></li>
          ${folders.map(f => `<li><button type="button" data-act="move-to" data-id="${f.id}" class="${note?.folder === f.id ? 'on' : ''}"><i class="fa-regular fa-folder"></i> ${esc(f.name)}</button></li>`).join('')}
        </ul>
        <form class="vn-inline-form" data-form="move-new"><input type="text" name="name" maxlength="40" placeholder="${esc(L('folder.NewPlaceholder', 'New folder name'))}"><button type="submit" class="vn-btn vn-btn-sm">${esc(L('folder.Add', 'Add'))}</button></form>`
    } else if (state.sheet === 'folder-new') {
      inner = `
        <h3>${esc(L('folder.New', 'New folder'))}</h3>
        <form class="vn-inline-form" data-form="folder-new"><input type="text" name="name" maxlength="40" placeholder="${esc(L('folder.NewPlaceholder', 'New folder name'))}" autofocus><button type="submit" class="vn-btn vn-btn-sm">${esc(L('folder.Add', 'Add'))}</button></form>`
    } else if (state.sheet === 'folder-menu') {
      const f = folders.find(x => x.id === state.folder)
      inner = `
        <h3>${esc(f?.name ?? '')}</h3>
        <form class="vn-inline-form" data-form="folder-rename"><input type="text" name="name" maxlength="40" value="${esc(f?.name ?? '')}"><button type="submit" class="vn-btn vn-btn-sm">${esc(L('folder.Rename', 'Rename'))}</button></form>
        <button type="button" class="vn-btn vn-btn-danger vn-btn-wide" data-act="folder-delete"><i class="fa-solid fa-trash-can"></i> ${esc(L('folder.Delete', 'Delete folder (keeps its notes)'))}</button>`
    } else if (state.sheet === 'send') {
      const s = state.send
      const list = players()
      inner = `
        <h3><i class="fa-solid fa-paper-plane"></i> ${esc(L('send.Button', 'Send to phones'))}</h3>
        <div class="vn-field"><span>${esc(L('send.To', 'Send to'))}</span>
          <div class="vn-people">
            <button type="button" class="vn-person ${s.to.length === list.length && list.length ? 'on' : ''}" data-act="send-all">${esc(L('send.Everyone', 'Everyone'))}</button>
            ${list.map(p => `<button type="button" class="vn-person ${s.to.includes(p.id) ? 'on' : ''}" data-act="send-toggle" data-id="${p.id}" title="${esc(p.character)}"><span class="vn-person-dot" style="background:${esc(p.color)}"></span>${esc(p.name)}</button>`).join('') || `<em>${esc(L('send.NoPlayers', 'No players in this world.'))}</em>`}
          </div>
        </div>
        <label class="vn-field"><span>${esc(L('send.Title', 'Title'))}</span><input type="text" data-send="title" maxlength="120" value="${esc(s.title)}"></label>
        <label class="vn-field"><span>${esc(L('send.From', 'From'))}</span><input type="text" data-send="from" maxlength="60" value="${esc(s.from)}" placeholder="${esc(L('send.FromHint', 'Left empty: no sender'))}"></label>
        <div class="vn-field"><span>${esc(L('send.Picture', 'Picture'))}</span>
          ${s.img
            ? `<div class="vn-send-img" style="background-image:url('${esc(s.img)}')"><button type="button" data-act="send-img-clear" title="${esc(L('send.RemovePicture', 'Remove picture'))}"><i class="fa-solid fa-xmark"></i></button></div>`
            : `<button type="button" class="vn-btn vn-btn-ghost vn-btn-wide" data-act="send-img"><i class="fa-regular fa-image"></i> ${esc(L('send.AddPicture', 'Add a picture'))}</button>`}
        </div>
        <button type="button" class="vn-btn vn-btn-wide" data-act="send-go" ${s.to.length ? '' : 'disabled'}><i class="fa-solid fa-paper-plane"></i> ${esc(s.to.length ? L('send.SendTo', 'Send to {n}', { n: s.to.length === list.length ? L('send.Everyone', 'Everyone') : s.to.map(id => game.users.get(id)?.name).join(', ') }) : L('send.PickSomeone', 'Pick who gets it'))}</button>`
    }
    return `<div class="vn-sheet-back" data-act="sheet-close"></div><div class="vn-sheet" role="dialog"><span class="vn-grabber"></span>${inner}</div>`
  }

  function snackHTML () {
    if (!state.undo) return ''
    return `<div class="vn-snack"><span>${esc(state.undo.label)}</span><button type="button" data-act="undo">${esc(L('undo.Undo', 'Undo'))}</button></div>`
  }

  function draw () {
    if (!alive()) { mounts.delete(mount); return }
    lastFolder.set(key, state.folder)
    let html
    if (state.view === 'edit') html = editHTML()
    else if (state.view === 'handout') html = handoutHTML()
    else if (state.view === 'sent') html = sentPreviewHTML()
    else html = listHTML()
    contentEl.innerHTML = html
    contentEl.classList.add('vn-screen')
    wire()
  }
  mount.draw = draw

  function redrawBody () {
    const body = contentEl.querySelector('.vn-view-list .vn-body')
    if (!body) return draw()
    body.innerHTML = bodyHTML()
    contentEl.querySelector('.vn-search-clear')?.classList.toggle('hidden', !state.query)
  }

  /* ---------- wiring ---------- */

  function wire () {
    const root = contentEl.querySelector('.vn')
    if (!root) return
    root.addEventListener('click', onClick)
    root.addEventListener('keydown', (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('.vn-row')) { event.preventDefault(); event.target.click() }
      if (event.key === 'Escape' && state.sheet) { event.stopPropagation(); state.sheet = null; draw() }
    })
    root.addEventListener('contextmenu', (event) => {
      const row = event.target.closest('.vn-row[data-act="open"]')
      if (!row) return
      event.preventDefault()
      row.classList.toggle('show-tools')
    })

    const search = root.querySelector('[data-search]')
    if (search) {
      let t = null
      search.addEventListener('input', () => {
        clearTimeout(t)
        t = setTimeout(() => { state.query = search.value; redrawBody() }, 120)
      })
      search.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && search.value) { event.stopPropagation(); search.value = ''; state.query = ''; redrawBody() }
      })
    }

    root.querySelectorAll('form[data-form]').forEach(form => form.addEventListener('submit', onForm))
    root.querySelector('.vn-sheet input[autofocus]')?.focus()

    root.querySelectorAll('[data-send]').forEach(input => input.addEventListener('input', () => { state.send[input.dataset.send] = input.value }))

    if (state.view === 'edit') wireEditor(root)
    if (state.view === 'handout') markRead(state.handoutId).catch(() => {})
  }

  function wireEditor (root) {
    const editable = root.querySelector('.vn-editable')
    const note = notesOf(owner).find(n => n.id === state.noteId)
    if (!editable || !note) return
    editable.innerHTML = note.text ?? ''

    const tools = [...root.querySelectorAll('.vn-tools [data-cmd]')]
    const refreshTools = () => {
      for (const b of tools) {
        let on = false
        try {
          if (b.dataset.cmd === 'heading') on = /^h\d$/i.test(document.queryCommandValue('formatBlock') || '')
          else if (b.dataset.cmd === 'checklist') on = !!selectionList(editable)?.classList.contains('vn-check')
          else on = document.queryCommandState(b.dataset.cmd)
        } catch { on = false }
        b.classList.toggle('on', !!on && editable.contains(document.getSelection()?.anchorNode))
      }
    }
    for (const b of tools) {
      // Keep the caret in the text while pressing a toolbar button.
      b.addEventListener('mousedown', (event) => event.preventDefault())
      b.addEventListener('click', () => {
        runCommand(editable, b.dataset.cmd)
        queueSave(editable.innerHTML)
        refreshTools()
      })
    }

    try { document.execCommand('defaultParagraphSeparator', false, 'div') } catch { /* older browsers */ }
    editable.addEventListener('input', () => {
      // Keep the first line in its own block so it can be styled as the title.
      const first = editable.firstChild
      if (first?.nodeType === Node.TEXT_NODE && first.textContent.trim() && document.getSelection()?.anchorNode === first) {
        document.execCommand('formatBlock', false, 'div')
      }
      queueSave(editable.innerHTML)
    })
    editable.addEventListener('blur', () => { if (pendingHTML !== null) flush().catch(() => {}) })
    editable.addEventListener('keyup', refreshTools)
    editable.addEventListener('mouseup', refreshTools)
    editable.addEventListener('keydown', (event) => {
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === 's') { event.preventDefault(); pendingHTML = editable.innerHTML; flush() }
      if (mod && event.shiftKey && event.key.toLowerCase() === 'l') { event.preventDefault(); runCommand(editable, 'checklist'); queueSave(editable.innerHTML) }
      // Keys pressed while writing shouldn't move the canvas or open Foundry windows.
      event.stopPropagation()
    })
    // Pasting keeps the words and drops outside styling, so notes keep the phone's look.
    editable.addEventListener('paste', (event) => {
      const text = event.clipboardData?.getData('text/plain')
      if (text == null) return
      event.preventDefault()
      document.execCommand('insertText', false, text)
    })
    // Tick a checklist item by clicking its box.
    editable.addEventListener('click', (event) => {
      const li = event.target.closest?.('ul.vn-check > li')
      if (!li || !editable.contains(li)) return
      const box = li.getBoundingClientRect()
      if (event.clientX - box.left > 24) return
      if (li.dataset.done) delete li.dataset.done
      else li.dataset.done = '1'
      sound('tap')
      queueSave(editable.innerHTML)
    })

    if (!note.text) editable.focus()
    else {
      editable.focus()
      const range = document.createRange()
      range.selectNodeContents(editable)
      range.collapse(false)
      const sel = document.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
    }
  }

  async function onForm (event) {
    event.preventDefault()
    const form = event.currentTarget
    const name = form.elements.name?.value ?? ''
    if (form.dataset.form === 'folder-new') {
      const id = await addFolder(name)
      if (id) state.folder = id
      state.sheet = null
    } else if (form.dataset.form === 'move-new') {
      const id = await addFolder(name)
      if (id) await updateNote(state.noteId, { folder: id })
      state.sheet = null
    } else if (form.dataset.form === 'folder-rename') {
      await renameFolder(state.folder, name)
      state.sheet = null
    }
    draw()
  }

  async function onClick (event) {
    const el = event.target.closest('[data-act]')
    if (!el || el.disabled) return
    const act = el.dataset.act
    const id = el.dataset.id
    switch (act) {
      case 'new': return newNote()
      case 'open':
        state.view = 'edit'; state.noteId = id; state.sheet = null; sound('open'); return draw()
      case 'handout':
        state.view = 'handout'; state.handoutId = id; sound('open'); return draw()
      case 'sent-open':
        state.view = 'sent'; state.handoutId = id; return draw()
      case 'back':
        if (state.view === 'edit') await closeEditor()
        state.view = 'list'
        state.handoutId = null
        return draw()
      case 'folder':
        state.folder = id; state.query = ''; state.sheet = null; return draw()
      case 'folder-new':
        state.sheet = 'folder-new'; return draw()
      case 'folder-menu':
        state.sheet = 'folder-menu'; return draw()
      case 'folder-delete':
        state.sheet = null; await deleteFolder(state.folder); return draw()
      case 'clear-search':
        state.query = ''
        contentEl.querySelector('[data-search]').value = ''
        return redrawBody()
      case 'pin': {
        const note = notesOf(owner).find(n => n.id === id)
        await updateNote(id, { pinned: !note?.pinned })
        return draw()
      }
      case 'delete':
        await deleteNote(id); return draw()
      case 'pin-this': {
        await flush()
        const note = notesOf(owner).find(n => n.id === state.noteId)
        await updateNote(state.noteId, { pinned: !note?.pinned })
        return draw()
      }
      case 'move':
        await flush(); state.sheet = 'move'; return draw()
      case 'move-to':
        await updateNote(state.noteId, { folder: id || null }); state.sheet = null; return draw()
      case 'delete-this': {
        const nid = state.noteId
        pendingHTML = null
        clearTimeout(saveTimer)
        state.noteId = null
        state.view = 'list'
        await deleteNote(nid)
        return draw()
      }
      case 'sheet-close':
        state.sheet = null; return draw()
      case 'undo': {
        const u = state.undo
        clearTimeout(u?.timer)
        state.undo = null
        await u?.restore?.()
        return draw()
      }
      case 'keep':
        return keepHandout(id)
      case 'handout-delete':
        state.view = 'list'; state.folder = 'handouts'
        await deleteHandout(id)
        return draw()
      case 'zoom': {
        const src = el.getAttribute('src')
        if (src) new (foundry.applications?.apps?.ImagePopout ?? globalThis.ImagePopout)({ src, window: { title: L('folder.Handouts', 'Handouts') } }).render(true)
        return
      }
      case 'unsend': {
        const item = sentHandouts().find(s => s.entry.id === id)
        const ok = await foundry.applications.api.DialogV2.confirm({
          window: { title: L('sent.Unsend', 'Unsend') },
          content: `<p>${esc(L('sent.UnsendConfirm', 'Take "{title}" back from every phone it went to?', { title: item?.entry.title ?? '' }))}</p>`,
          rejectClose: false
        }).catch(() => false)
        if (!ok) return
        await unsendHandout(id)
        state.view = 'list'; state.folder = 'sent'
        return draw()
      }
      case 'send': {
        const editable = contentEl.querySelector('.vn-editable')
        if (editable) pendingHTML = editable.innerHTML
        await flush()
        const note = notesOf(owner).find(n => n.id === state.noteId)
        if (!note || R.isBlank(note.text)) { ui.notifications.warn(L('errors.EmptyNote', 'Write something first.')); return }
        const npc = context.isNpcPhone ? context.actor : null
        state.send = {
          to: state.send?.to ?? [],
          title: R.titleOf(note, ''),
          from: npc?.name ?? '',
          fromImg: npc ? (phoneApi()?.portraitOf?.(npc) || npc.img || '') : '',
          img: ''
        }
        state.sheet = 'send'
        return draw()
      }
      case 'send-all': {
        const all = players().map(p => p.id)
        state.send.to = state.send.to.length === all.length ? [] : all
        return draw()
      }
      case 'send-toggle': {
        const set = new Set(state.send.to)
        if (set.has(id)) set.delete(id)
        else set.add(id)
        state.send.to = [...set]
        return draw()
      }
      case 'send-img': {
        const phone = phoneApi()
        let path = null
        if (phone?.pickImage) path = await phone.pickImage({ title: L('send.Picture', 'Picture') })
        else {
          const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker
          path = await new Promise(resolve => new FP({ type: 'image', callback: resolve }).render(true))
        }
        if (path && alive()) { state.send.img = path; draw() }
        return
      }
      case 'send-img-clear':
        state.send.img = ''; return draw()
      case 'send-go': {
        const note = notesOf(owner).find(n => n.id === state.noteId)
        if (!note) return
        const s = state.send
        // The first line is already the title; don't repeat it in the letter.
        let html = note.text
        if (s.title && R.titleOf(note, '') === s.title) html = dropFirstBlock(html)
        el.disabled = true
        const res = await sendHandout({ to: s.to, title: s.title, html, img: s.img, from: s.from, fromImg: s.fromImg })
        if (res) {
          sound('notify')
          toast(L('send.Done', 'Sent to {names}', { names: res.users.map(uid => game.users.get(uid)?.name).join(', ') }))
          state.sheet = null
        }
        return draw()
      }
    }
  }

  draw()
}

/** Remove a note's first line (its title) so a handout doesn't say it twice. */
function dropFirstBlock (html = '') {
  const div = document.createElement('div')
  div.innerHTML = html
  const first = [...div.childNodes].find(n => (n.textContent ?? '').trim() || n.nodeName === 'IMG')
  if (!first) return html
  if (first.nodeType === Node.TEXT_NODE) {
    // Plain text before the first block: drop up to the first <br> or block.
    let n = first
    while (n && n.nodeName !== 'BR' && !/^(DIV|P|H\d|UL|OL)$/.test(n.nodeName)) { const next = n.nextSibling; n.remove(); n = next }
    if (n?.nodeName === 'BR') n.remove()
  } else if (/^(UL|OL)$/.test(first.nodeName)) {
    return html
  } else {
    first.remove()
  }
  return div.innerHTML
}

/** The list (UL/OL) the caret is in, if any. */
function selectionList (editable) {
  let n = document.getSelection()?.anchorNode
  while (n && n !== editable) {
    if (n.nodeName === 'UL' || n.nodeName === 'OL') return n
    n = n.parentNode
  }
  return null
}

function runCommand (editable, cmd) {
  editable.focus()
  if (cmd === 'heading') {
    const current = document.queryCommandValue('formatBlock')
    document.execCommand('formatBlock', false, /^h\d$/i.test(current || '') ? 'p' : 'h3')
    return
  }
  if (cmd === 'checklist') {
    const list = selectionList(editable)
    if (list?.nodeName === 'UL' && list.classList.contains('vn-check')) {
      document.execCommand('insertUnorderedList', false, null)
      return
    }
    if (list?.nodeName === 'UL') { list.classList.add('vn-check'); return }
    if (list?.nodeName === 'OL') document.execCommand('insertOrderedList', false, null)
    document.execCommand('insertUnorderedList', false, null)
    selectionList(editable)?.classList.add('vn-check')
    return
  }
  if (cmd === 'insertUnorderedList') {
    // A checklist turned into a plain bullet list keeps its items.
    const list = selectionList(editable)
    if (list?.classList.contains('vn-check')) { list.classList.remove('vn-check'); list.querySelectorAll('li[data-done]').forEach(li => delete li.dataset.done); return }
  }
  document.execCommand(cmd, false, null)
}

/* ------------------------------------------------------------ live updates */

function redrawFor (doc) {
  for (const m of [...mounts]) {
    if (!m.el.isConnected || !m.el.dataset.vnMount) { mounts.delete(m); continue }
    const mine = m.owner === doc || m.owner?.uuid === doc?.uuid
    const watchingSent = m.state.folder === 'sent' || m.state.view === 'sent'
    if (!mine && !watchingSent) continue
    // Never redraw under someone's typing or an open sheet.
    if (m.state.view === 'edit' || m.state.sheet) continue
    m.draw()
  }
}

Hooks.on('updateUser', (user, changes) => {
  const f = changes?.flags?.[MODULE_ID]
  if (!f) return
  if (Object.keys(f).some(k => k.includes('handouts'))) phoneApi()?.refreshHomeScreens?.()
  redrawFor(user)
})

Hooks.on('updateActor', (actor, changes) => {
  if (changes?.flags?.[MODULE_ID]) redrawFor(actor)
})

/* ------------------------------------------------------------ the Journal sidebar */

function journalOptions (options) {
  options.push({
    name: L('journal.Send', 'Send to phones (Notes)'),
    icon: `<i class="${HANDOUT_ICON}"></i>`,
    condition: () => game.user.isGM,
    callback: (li) => {
      const el = li instanceof HTMLElement ? li : li?.[0]
      const id = el?.dataset?.entryId ?? el?.dataset?.documentId
      const entry = game.journal.get(id)
      if (entry) sendJournal(entry)
    }
  })
}
Hooks.on('getJournalEntryContextOptions', (app, options) => journalOptions(options))

/* ------------------------------------------------------------ registration */

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-note-sticky',
    order: 20,
    color: '#e8b923',
    // Listed in the Storyteller's own phone too, where handouts are written and sent.
    adminAccess: true,
    // Unread handouts. Inside a GM's NPC Phone, Notes belongs to that NPC's Actor instead,
    // so every NPC phone doesn't share one Notes list (NPCs have no User of their own).
    badge: (user, pinnedActor) => (pinnedActor || user?.isGM ? 0 : unreadCount(user)),
    render: (contentEl, context) => mountApp(contentEl, context),
    // Phone 0.32+: sideways layout in notes.css (notes in columns, a centred page to write on).
    wide: true
  })
  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Notes' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  game.modules.get(MODULE_ID).api = { sendHandout, sendJournal, unsendHandout, sentHandouts, journalToHandout }
  injectStylesheet()
  if (!game.modules.get(PHONE_ID)?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})
