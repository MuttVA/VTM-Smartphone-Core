/**
 * VtM Chronicle Suite — Forge: the Roster tab
 *
 * Every character the Forge has a hand in — quick SPCs from the Create tab
 * AND full vampire/ghoul/mortal characters from the Profile tab — plus every
 * item, power and Unique Ability it has made, one click from the sheet.
 * "Edit" pulls a character back into whichever tab made it, exactly as if it
 * had just finished generating, so it can be revised and saved in place.
 * Also where the compendium index can be rescanned after adding a pack.
 */

import { MODULE_ID } from './ai.js'
import { makeCopies } from './build-spc.js'
import { resetIndex, findPreferredPowerPack } from './packs.js'
import { liveVocab } from './vocab.js'
import { withLibrary } from './library-menu.js'
import { SPC_TYPES } from './spec-spc.js'
import { CHAR_TYPES } from './spec-sheet.js'
import { ITEM_KINDS } from './spec-item.js'
import { startEditSpc } from './create-tab.js'
import { startEditProfile, startConversion } from './profile-tab.js'
import { openRevise } from './revise-app.js'
import { openPhoneSetup } from './phone-ui.js'
import { anyPhoneAppOn, phoneSetupOf } from './phone-world.js'
import { LORE_KINDS } from './spec-lore.js'
import { saveLoreToMemory, markLoreSavedToMemory } from './build-lore.js'
import { saveRecapToMemory, markRecapSavedToMemory } from './build-session.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

export const newRosterState = () => ({ filter: '', copyFor: '', copyCount: 3, note: '', powers: null, powersLoading: false })

const generated = doc => !!doc.getFlag(MODULE_ID, 'generated')
const isProfileActor = a => ['vampire', 'ghoul', 'mortal'].includes(a.type) && a.getFlag(MODULE_ID, 'kind') === 'profile'

/** A character's badge text and whether it can be cloned (only a quick SPC can). */
function characterMeta (a) {
  if (a.type === 'spc') return { label: SPC_TYPES[a.system?.spcType] ?? 'SPC', clonable: true, editKind: 'spc' }
  const charType = a.getFlag(MODULE_ID, 'charType')
  return { label: CHAR_TYPES[charType] ?? a.type, clonable: false, editKind: 'profile' }
}

/** Powers/Unique Abilities the Forge has made, read from its preferred power compendium (async — cached in `rs.powers`). */
async function loadForgePowers () {
  const pack = findPreferredPowerPack()
  if (!pack) return []
  const index = await pack.getIndex({ fields: ['type', 'flags'] })
  return index.filter(e => e.type === 'power' && e.flags?.[MODULE_ID]?.generated)
    .map(e => ({ uuid: e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`, name: e.name, kind: e.flags[MODULE_ID].kind }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** A journal is Forge-made lore (a Location, Organization/Coterie or Relationships web) if it carries the flag. */
const isLoreJournal = j => generated(j) && j.getFlag(MODULE_ID, 'kind') === 'lore'
const isSessionJournal = j => generated(j) && j.getFlag(MODULE_ID, 'kind') === 'session'

export function drawRoster (app) {
  const rs = app.st.roster
  const q = rs.filter.trim().toLowerCase()
  const chars = chronicleActors().filter(a => (a.type === 'spc' || isProfileActor(a)) && (!q || a.name.toLowerCase().includes(q)))
    .sort((a, b) => (generated(b) ? 1 : 0) - (generated(a) ? 1 : 0) || a.name.localeCompare(b.name))
  const items = game.items.filter(i => generated(i) && (!q || i.name.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name))
  const powers = (rs.powers ?? []).filter(p => !q || p.name.toLowerCase().includes(q))
  const lore = game.journal.filter(j => isLoreJournal(j) && (!q || j.name.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name))
  const sessions = game.journal.filter(j => isSessionJournal(j) && (!q || j.name.toLowerCase().includes(q)))
    .sort((a, b) => (b.getFlag(MODULE_ID, 'at') ?? 0) - (a.getFlag(MODULE_ID, 'at') ?? 0))

  const editButton = (a, meta) => generated(a) && a.getFlag(MODULE_ID, meta.editKind === 'spc' ? 'spec' : 'sheet')
    ? `<button type="button" data-act="edit-${meta.editKind}" data-id="${a.id}" title="Pull this character back into ${meta.editKind === 'spc' ? 'Create' : 'Profile'} to revise it"><i class="fa-solid fa-pen-to-square"></i></button>`
    : ''
  // 0.62.0: Phone & city (number, contacts, pins, Airbnb, Tinder) with Undo
  const phoneOn = anyPhoneAppOn()
  const phoneButton = a => (phoneOn ? `<button type="button" data-act="phone-actor" data-id="${a.id}" class="${phoneSetupOf(a) ? 'vtm-forge-on' : ''}" title="${phoneSetupOf(a) ? 'Phone & city: set up by the Forge (open to add more or undo)' : 'Phone & city: their number, who has them saved, map pins, Airbnb places, a Tinder profile'}"><i class="fa-solid fa-mobile-screen-button"></i></button>` : '')
  // 0.51.0: Revise (new concept or fine-tune, side by side, with undo) for every character
  const reviseButton = a => `<button type="button" data-act="revise-actor" data-id="${a.id}" title="Revise: rewrite the concept or fine-tune stats, powers and bio, with a side-by-side preview and undo"><i class="fa-solid fa-feather-pointed"></i></button>`

  return `<section class="vtm-forge-card">
    <div class="vtm-forge-row"><input type="text" name="filter" value="${esc(rs.filter)}" placeholder="Search…"><span class="vtm-forge-quiet">${chars.length} character${chars.length === 1 ? '' : 's'} · ${items.length + powers.length} item${items.length + powers.length === 1 ? '' : 's'} · ${lore.length} lore · ${sessions.length} session${sessions.length === 1 ? '' : 's'}</span>
      <button type="button" data-act="rescan" title="Re-read every compendium (after adding or removing a pack)"><i class="fa-solid fa-rotate"></i> Rescan compendiums</button></div>
    ${rs.note ? `<p class="vtm-forge-status">${esc(rs.note)}</p>` : ''}
    <h4>Characters</h4>
    <ul class="vtm-forge-roster">${chars.map(a => {
      const meta = characterMeta(a)
      return `<li class="vtm-forge-npc">
        <img src="${esc(a.img)}" alt="">
        <div class="vtm-forge-npc-text"><strong>${esc(a.name)}</strong><small>${esc(meta.label)}${generated(a) ? ' · <span class="vtm-forge-ai">Forge</span>' : ''}</small></div>
        <button type="button" data-act="open-actor" data-id="${a.id}" title="Open the sheet"><i class="fa-solid fa-file-lines"></i></button>
        ${editButton(a, meta)}${reviseButton(a)}${phoneButton(a)}${a.type === 'spc' && !a.getFlag(MODULE_ID, 'convertedTo') ? `<button type="button" data-act="convert-actor" data-id="${a.id}" title="Make a full profile: a complete sheet and book profile from this Quick SPC, taking over all its links"><i class="fa-solid fa-arrow-up-right-dots"></i></button>` : ''}
        ${meta.clonable ? `<button type="button" data-act="copy-toggle" data-id="${a.id}" title="Make more of this SPC"><i class="fa-solid fa-clone"></i></button>` : ''}
        <button type="button" data-act="delete-actor" data-id="${a.id}" title="Delete this character"><i class="fa-solid fa-trash"></i></button>
      </li>${rs.copyFor === a.id ? `<li class="vtm-forge-copyform"><label class="vtm-forge-inline">Make <input type="number" name="copyCount" min="1" max="50" value="${rs.copyCount}"> more of ${esc(a.name)}</label><button type="button" class="vtm-forge-primary" data-act="copy-go" data-id="${a.id}"><i class="fa-solid fa-clone"></i> Make copies</button><button type="button" data-act="copy-toggle" data-id="${a.id}">Cancel</button></li>` : ''}`
    }).join('') || '<li class="vtm-forge-quiet">No characters yet.</li>'}</ul>
    <h4>Items made by the Forge</h4>
    <ul class="vtm-forge-roster">${items.map(i => `<li class="vtm-forge-npc">
        <img src="${esc(i.img)}" alt="">
        <div class="vtm-forge-npc-text"><strong>${esc(i.name)}</strong><small>${esc(ITEM_KINDS[i.getFlag(MODULE_ID, 'kind')] ?? i.type)}</small></div>
        <button type="button" data-act="open-item" data-id="${i.id}" title="Open the item"><i class="fa-solid fa-file-lines"></i></button>
        <button type="button" data-act="delete-item" data-id="${i.id}" title="Delete this item"><i class="fa-solid fa-trash"></i></button>
      </li>`).join('') || '<li class="vtm-forge-quiet">Nothing yet.</li>'}</ul>
    <h4>Powers &amp; Unique Abilities <span class="vtm-forge-quiet">(your power compendium)</span></h4>
    <ul class="vtm-forge-roster">${
      rs.powersLoading ? '<li class="vtm-forge-quiet"><i class="fa-solid fa-spinner fa-spin"></i> Reading the compendium…</li>'
        : powers.map(p => `<li class="vtm-forge-npc">
        <div class="vtm-forge-npc-text"><strong>${esc(p.name)}</strong><small>${esc(ITEM_KINDS[p.kind] ?? 'Power')}</small></div>
        <button type="button" data-act="open-power" data-uuid="${esc(p.uuid)}" title="Open the item"><i class="fa-solid fa-file-lines"></i></button>
        <button type="button" data-act="delete-power" data-uuid="${esc(p.uuid)}" data-name="${esc(p.name)}" title="Delete this power"><i class="fa-solid fa-trash"></i></button>
      </li>`).join('') || '<li class="vtm-forge-quiet">None yet, or no preferred power compendium is installed.</li>'
    }</ul>
    <h4>Lore <span class="vtm-forge-quiet">(locations, organizations/coteries, relationship webs)</span></h4>
    <ul class="vtm-forge-roster">${lore.map(j => {
      const saved = !!j.getFlag(MODULE_ID, 'savedToMemory')
      const canSave = !!j.getFlag(MODULE_ID, 'spec')
      return `<li class="vtm-forge-npc">
        <div class="vtm-forge-npc-text"><strong>${esc(j.name)}</strong><small>${esc(LORE_KINDS[j.getFlag(MODULE_ID, 'loreKind')] ?? 'Lore')} · <span class="vtm-forge-ai">Forge</span></small></div>
        <button type="button" data-act="open-lore" data-id="${j.id}" title="Open the journal"><i class="fa-solid fa-file-lines"></i></button>
        ${canSave ? `<button type="button" data-act="lore-save-memory" data-id="${j.id}" ${saved ? 'disabled' : ''} title="${saved ? 'Already saved' : 'Add a compact summary to the Chronicle Memory'}"><i class="fa-solid fa-brain"></i></button>` : ''}
        <button type="button" data-act="delete-journal" data-id="${j.id}" title="Delete this journal"><i class="fa-solid fa-trash"></i></button>
      </li>`
    }).join('') || '<li class="vtm-forge-quiet">No Lore yet.</li>'}</ul>
    <h4>Sessions <span class="vtm-forge-quiet">(co-Storyteller scripts, from the Session tab)</span></h4>
    <ul class="vtm-forge-roster">${sessions.map(j => {
      const recap = j.getFlag(MODULE_ID, 'recap')
      const saved = !!j.getFlag(MODULE_ID, 'recapSavedToMemory')
      return `<li class="vtm-forge-npc">
        <div class="vtm-forge-npc-text"><strong>${esc(j.name)}</strong><small>${recap ? 'Wrapped up' : 'Not yet run'} · <span class="vtm-forge-ai">Forge</span></small></div>
        <button type="button" data-act="open-lore" data-id="${j.id}" title="Open the journal"><i class="fa-solid fa-file-lines"></i></button>
        <button type="button" data-act="continue-session" data-id="${j.id}" title="Open in the Session tab"><i class="fa-solid fa-play"></i></button>
        ${recap ? `<button type="button" data-act="session-save-memory" data-id="${j.id}" ${saved ? 'disabled' : ''} title="${saved ? 'Already saved' : 'Add the recap to the Chronicle History'}"><i class="fa-solid fa-book"></i></button>` : ''}
        <button type="button" data-act="delete-journal" data-id="${j.id}" title="Delete this journal"><i class="fa-solid fa-trash"></i></button>
      </li>`
    }).join('') || '<li class="vtm-forge-quiet">No sessions yet.</li>'}</ul>
  </section>`
}

/** The same "Delete X? This can't be undone." confirm used for the Chronicle Memory's own delete. */
const confirmDelete = name => confirm(game.i18n.format(`${MODULE_ID}.ConfirmDeleteRoster`, { name }))

export function bindRoster (app, root, on, val) {
  const rs = app.st.roster
  const redraw = () => app.draw()

  if (rs.powers === null && !rs.powersLoading) {
    rs.powersLoading = true
    loadForgePowers().then(list => {
      rs.powers = list
      rs.powersLoading = false
      redraw()
    })
  }

  on('[data-act="revise-actor"]', (e, n) => { const a = game.actors.get(n.dataset.id); if (a) openRevise(a) })
  on('[data-act="phone-actor"]', (e, n) => { const a = game.actors.get(n.dataset.id); if (a) openPhoneSetup(a) })
  // 0.53.0: Quick SPC -> full character, on the Profile tab
  on('[data-act="convert-actor"]', async (e, n) => {
    const a = game.actors.get(n.dataset.id)
    if (!a) return
    try {
      startConversion(app.st.profile, a, await withLibrary(liveVocab()))
      app.st.tab = 'profile'
      app.draw({ resetScroll: true })
    } catch (err) { ui.notifications.error(err.message) }
  })
  on('[data-act="open-actor"]', (e, n) => game.actors.get(n.dataset.id)?.sheet.render(true))
  on('[data-act="open-item"]', (e, n) => game.items.get(n.dataset.id)?.sheet.render(true))
  on('[data-act="open-power"]', async (e, n) => (await fromUuid(n.dataset.uuid))?.sheet.render(true))
  on('[data-act="open-lore"]', (e, n) => game.journal.get(n.dataset.id)?.sheet.render(true))

  on('[data-act="delete-actor"]', async (e, n) => {
    const actor = game.actors.get(n.dataset.id)
    if (!actor || !confirmDelete(actor.name)) return
    if (rs.copyFor === actor.id) rs.copyFor = ''
    // Clear a stale reference if this actor was mid-edit on Create or Profile
    if (app.st.create.editActorId === actor.id) app.st.create.editActorId = ''
    if (app.st.profile.editActorId === actor.id) app.st.profile.editActorId = ''
    await actor.delete()
    rs.note = `Deleted "${actor.name}".`
    redraw()
  })
  on('[data-act="delete-item"]', async (e, n) => {
    const item = game.items.get(n.dataset.id)
    if (!item || !confirmDelete(item.name)) return
    await item.delete()
    rs.note = `Deleted "${item.name}".`
    redraw()
  })
  on('[data-act="delete-power"]', async (e, n) => {
    const { uuid, name } = n.dataset
    if (!confirmDelete(name)) return
    try {
      const doc = await fromUuid(uuid)
      if (!doc) throw new Error("Couldn't find that item — it may already be gone.")
      await doc.delete()
      rs.powers = null // re-read the compendium on next draw so the list reflects the deletion
      rs.note = `Deleted "${name}".`
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      rs.note = `Couldn't delete "${name}": ${err.message}`
    }
    redraw()
  })
  on('[data-act="delete-journal"]', async (e, n) => {
    const journal = game.journal.get(n.dataset.id)
    if (!journal || !confirmDelete(journal.name)) return
    // Clear a stale reference if this was the session currently open on the Session tab
    if (app.st.session.journalId === journal.id) {
      app.st.session.journalId = ''
      app.st.session.liveResult = null
      app.st.session.liveHistory = []
    }
    await journal.delete()
    rs.note = `Deleted "${journal.name}".`
    redraw()
  })
  on('[data-act="lore-save-memory"]', async (e, n) => {
    const journal = game.journal.get(n.dataset.id)
    const spec = journal?.getFlag(MODULE_ID, 'spec')
    if (!spec) return
    try {
      await saveLoreToMemory(spec)
      await markLoreSavedToMemory(journal)
      rs.note = `Saved a compact summary of "${journal.name}" to the Chronicle Memory.`
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      rs.note = `Couldn't save "${journal.name}" to Memory: ${err.message}`
    }
    redraw()
  })
  on('[data-act="continue-session"]', (e, n) => {
    app.st.session.journalId = n.dataset.id
    app.st.session.liveResult = null
    app.st.session.liveHistory = []
    app.st.tab = 'session'
    app.draw({ resetScroll: true })
  })
  on('[data-act="session-save-memory"]', async (e, n) => {
    const journal = game.journal.get(n.dataset.id)
    const recap = journal?.getFlag(MODULE_ID, 'recap')
    if (!recap) return
    try {
      await saveRecapToMemory(recap)
      await markRecapSavedToMemory(journal)
      rs.note = `Saved the recap of "${journal.name}" to the Chronicle History. Update the story so far in the Memory tab when you're ready.`
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      rs.note = `Couldn't save "${journal.name}" to the Chronicle History: ${err.message}`
    }
    redraw()
  })

  const edit = (kind, start) => on(`[data-act="edit-${kind}"]`, async (e, n) => {
    const actor = game.actors.get(n.dataset.id)
    if (!actor) return
    try {
      await start(kind === 'spc' ? app.st.create : app.st.profile, actor, await withLibrary(liveVocab()))
      app.st.tab = kind === 'spc' ? 'create' : 'profile'
      app.draw({ resetScroll: true })
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      rs.note = err.message
      redraw()
    }
  })
  edit('spc', startEditSpc)
  edit('profile', startEditProfile)

  on('[data-act="copy-toggle"]', (e, n) => {
    rs.copyFor = rs.copyFor === n.dataset.id ? '' : n.dataset.id
    redraw()
  })
  on('[data-act="copy-go"]', async (e, n) => {
    const actor = game.actors.get(n.dataset.id)
    const count = Math.max(1, Math.floor(Number(val('copyCount'))) || 1)
    rs.copyCount = count
    try {
      const made = await makeCopies(actor, count, { numberFirst: true })
      rs.note = `Made ${made.length} more of ${actor.name.replace(/\s+\d+$/, '')}: ${made.map(m => m.name).join(', ')}.`
      rs.copyFor = ''
    } catch (err) {
      rs.note = `Couldn't make copies: ${err.message}`
    }
    redraw()
  })
  on('[data-act="rescan"]', () => {
    resetIndex()
    rs.powers = null
    rs.note = 'Compendiums will be re-read the next time something is generated.'
    redraw()
  })
  on('[name="filter"]', (e, n) => {
    rs.filter = n.value
    redraw().then?.(() => root.querySelector('[name="filter"]')?.focus())
  }, 'change')
}
