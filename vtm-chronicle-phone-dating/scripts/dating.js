/**
 * VtM Chronicle Suite — Phone: Bleedr (a swipe-dating app for finding vessels)
 *
 *   data.js        pure rules: Resonance as vibes, the deck, the hunt dice, the profile generator
 *   store.js       roster (world setting), Storyteller notes (hidden journal), each character's flags,
 *                  and the lead GM's automatic answers
 *   player-view.js the player's app: Discover (swipe), Matches (chat, ask out, make your move), Profile
 *   st-view.js     the Storyteller's side on the GM's own phone: Inbox, Roster, Chats (feed, ghost)
 *   forge-link.js  optional AI profiles and replies through the Forge
 */

import {
  MODULE_ID, appName, answer, ensureNotesJournal, notesJournal, isLeadGM, matchesOf, profileById, roster, saveProfile, feed, decide, reply,
  removeProfile, setProfileField, secretOf
} from './store.js'
import { renderPlayer, unreadCount } from './player-view.js'
import { renderStoryteller, inboxItems } from './st-view.js'
import { draftReply, forgeReady } from './forge-link.js'
import { look } from './tinder-view.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const mounts = new Set()

function redrawAll (actorId = null) {
  for (const m of [...mounts]) {
    if (!m.el.isConnected || m.el.dataset.ncMount !== m.token) { mounts.delete(m); continue }
    if (actorId && m.actorId && m.actorId !== actorId) continue
    if (m.state.busy) continue
    // Don't wipe what someone is typing.
    const active = document.activeElement
    if (active && m.el.contains(active) && active.matches('input[type="text"], textarea') && active.value) { m.dirty = true; continue }
    m.draw()
  }
}

function injectStylesheet () {
  const href = `modules/${MODULE_ID}/styles/dating.css`
  if (document.querySelector(`link[href$="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

Hooks.once('init', () => {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, { name: `${MODULE_ID}.settings.${key}.name`, hint: `${MODULE_ID}.settings.${key}.hint`, ...data })
  reg('appName', { scope: 'world', config: true, type: String, default: 'Tinder', onChange: () => { redrawAll(); game.modules.get('vtm-chronicle-phone')?.api?.refreshHomeScreens?.() } })
  reg('resonanceDisplay', {
    scope: 'world', config: true, type: String, default: 'vibes',
    choices: { vibes: `${MODULE_ID}.settings.resonanceDisplay.vibes`, plain: `${MODULE_ID}.settings.resonanceDisplay.plain`, hidden: `${MODULE_ID}.settings.resonanceDisplay.hidden` },
    onChange: () => redrawAll()
  })
  // Bleedr 0.2: how steamy profiles, openers and date answers read.
  reg('spice', {
    scope: 'world', config: true, type: String, default: 'steamy',
    choices: { sweet: `${MODULE_ID}.settings.spice.sweet`, flirty: `${MODULE_ID}.settings.spice.flirty`, steamy: `${MODULE_ID}.settings.spice.steamy` },
    onChange: () => redrawAll()
  })
  reg('beastSwipes', { scope: 'world', config: true, type: Boolean, default: true })
  reg('aiReplies', {
    scope: 'world', config: true, type: String, default: 'draft',
    choices: { off: `${MODULE_ID}.settings.aiReplies.off`, draft: `${MODULE_ID}.settings.aiReplies.draft`, auto: `${MODULE_ID}.settings.aiReplies.auto` }
  })
  // Bleedr 0.4: the Tinder look (default) or the original midnight look.
  reg('look', {
    scope: 'world', config: true, type: String, default: 'tinder',
    choices: { tinder: `${MODULE_ID}.settings.look.tinder`, classic: `${MODULE_ID}.settings.look.classic` },
    onChange: () => { redrawAll(); refreshBadges() }
  })
  game.settings.register(MODULE_ID, 'renamedTinder', { scope: 'world', config: false, type: Boolean, default: false })
  // The droplet button in the Tinder look: Hunger and the hunt, for this user only.
  game.settings.register(MODULE_ID, 'showGame', { scope: 'client', config: false, type: Boolean, default: false, onChange: () => redrawAll() })
  reg('instant', { scope: 'world', config: true, type: Boolean, default: false })
  game.settings.register(MODULE_ID, 'roster', { scope: 'world', config: false, type: Array, default: [], onChange: () => { redrawAll(); refreshBadges() } })
})

const refreshBadges = () => { try { game.modules.get('vtm-chronicle-phone')?.api?.refreshHomeScreens?.() } catch { /* fine */ } }
const aiReply = (actor, candId) => (forgeReady() ? draftReply(actor, candId) : Promise.resolve(''))

Hooks.once('ready', async () => {
  injectStylesheet()
  game.modules.get(MODULE_ID).api = {
    roster,
    profile: profileById,
    matches: matchesOf,
    inbox: inboxItems,
    /** GM: add a profile from another module (Forge, a macro). Returns its id. */
    addProfile: (profile, secret) => saveProfile(profile, secret),
    /** 0.6.1, GM: delete a profile (and its hidden half). */
    removeProfile: (id) => removeProfile(id),
    /** 0.6.1, GM: show a profile in the app (true) or keep it off the deck (false). */
    setActive: (id, on = true) => setProfileField(id, { active: !!on }),
    /** 0.6.1, GM: the hidden half of a profile (interest, replyMode, secret, notes). */
    secret: (id) => (game.user.isGM ? secretOf(id) : null),
    feed,
    decide,
    reply
  }
  if (game.user.isGM) {
    if (isLeadGM()) await renameFromNightcap()
    await ensureNotesJournal()
    // Anything that came in while no GM was here.
    if (isLeadGM()) for (const a of chronicleActors()) if (a.getFlag(MODULE_ID, 'matches')) answer(a, { aiReply })
  }
  if (!game.modules.get('vtm-chronicle-phone')?.active) ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
})

/**
 * The app used to be called Nightcap, then Bleedr; since 0.5.0 it is Tinder (Poorly). A world that saved
 * one of the old defaults moves over (and the notes journal's title with it). Any other name the GM
 * typed is left alone, and typing Bleedr back in after this keeps it (the move happens once).
 */
async function renameFromNightcap () {
  try {
    const name = String(game.settings.get(MODULE_ID, 'appName')).trim()
    if (name === 'Nightcap') await game.settings.set(MODULE_ID, 'appName', 'Bleedr')
    if (!game.settings.get(MODULE_ID, 'renamedTinder')) {
      if (['Nightcap', 'Bleedr'].includes(name)) await game.settings.set(MODULE_ID, 'appName', 'Tinder')
      await game.settings.set(MODULE_ID, 'renamedTinder', true)
    }
    const j = notesJournal()
    if (j?.name && /^(Nightcap|Bleedr):/.test(j.name) && !j.name.startsWith(`${appName()}:`)) await j.update({ name: j.name.replace(/^(Nightcap|Bleedr):/, `${appName()}:`) })
  } catch (err) { console.warn(`${MODULE_ID} | rename from Nightcap failed`, err) }
}

/** When a GM opens the app from a notification it carries {actorId, candId}. */
function storytellerState (params) {
  if (params.actorId && params.candId) return { screen: 'thread', actorId: params.actorId, candId: params.candId, from: 'inbox' }
  return { screen: 'inbox' }
}

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phone.registerApp({
    id: MODULE_ID,
    label: () => appName(),
    icon: () => (look() === 'tinder' ? 'fa-solid fa-fire-flame-curved' : 'fa-solid fa-martini-glass'),
    order: 42,
    color: () => (look() === 'tinder' ? 'linear-gradient(45deg, #fd267a, #ff7854)' : 'linear-gradient(135deg, #ff5470, #b0134a)'),
    adminAccess: true,
    wide: true,
    badge: (user, pinnedActor) => {
      if (user?.isGM && !pinnedActor) return inboxItems().length
      const actor = pinnedActor ?? user?.character
      return actor ? unreadCount(actor) : 0
    },
    render: (contentEl, context) => {
      injectStylesheet()
      const storyteller = game.user.isGM && !context.isNpcPhone && context.user?.id === game.user.id
      const actor = storyteller ? null : context.actor
      const token = foundry.utils.randomID()
      contentEl.dataset.ncMount = token
      const params = context.params ?? {}
      const state = storyteller
        ? storytellerState(params)
        : { screen: params.candId ? (params.screen === 'match' ? 'match' : 'chat') : 'discover', candId: params.candId ?? null }
      const mount = { el: contentEl, token, actorId: actor?.id ?? null, storyteller, state, draw: null, known: null }
      const ctx = { phone, user: context.user, isNpcPhone: context.isNpcPhone, rerender: () => mount.draw() }
      mount.draw = () => {
        if (!contentEl.isConnected || contentEl.dataset.ncMount !== token) { mounts.delete(mount); return }
        try {
          if (storyteller) return renderStoryteller(contentEl, state, ctx)
          // A new match while the app is open shows the celebration screen.
          const matched = matchesOf(actor).filter(m => m.status === 'matched').map(m => m.id)
          if (mount.known && state.screen === 'discover') {
            const fresh = matched.find(id => !mount.known.has(id))
            if (fresh) Object.assign(state, { screen: 'match', candId: fresh })
          }
          mount.known = new Set(matched)
          renderPlayer(contentEl, actor, state, ctx)
        } catch (err) {
          console.error(`${MODULE_ID} | render failed`, err)
        }
      }
      // Leaving a text box after typing catches up on anything that changed meanwhile.
      contentEl.addEventListener('focusout', () => { if (mount.dirty) { mount.dirty = false; setTimeout(() => { if (!contentEl.contains(document.activeElement)) mount.draw() }, 50) } })
      mounts.add(mount)
      mount.draw()
    }
  })
  game.modules.get('vtm-chronicle-core')?.api?.registerModule?.(MODULE_ID, { title: `Phone: ${appName()}` })
})

Hooks.on('updateActor', (actor, changes) => {
  if (foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`)) {
    // Storyteller views draw every character, so redraw them all.
    redrawAll(game.user.isGM ? null : actor.id)
    refreshBadges()
    if (game.user.isGM) answer(actor, { aiReply })
  } else if (foundry.utils.hasProperty(changes, 'system.hunger')) {
    redrawAll(actor.id)
  }
})
Hooks.on('updateJournalEntry', (j) => { if (j.getFlag?.(MODULE_ID, 'notesStore') && game.user.isGM) redrawAll() })
