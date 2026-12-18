/**
 * VtM Chronicle Suite — Forge
 *
 * A GM-only generator: describe an SPC, power, merit or item in plain words,
 * an AI service writes it with the Chronicle Memory as context, and it is
 * built as real WoD5e documents. Architecture ported from the DnD "Slate"
 * modules (Bestiary / Essence / Memory), merged into one module with tabs.
 */

import { applyModelPicksOnce } from './model-picks.js'
import { MODULE_ID, chat, extractJson, getConnection, isConfigured } from './ai.js'
import { ForgeApp } from './forge-app.js'
import { getContext, getSections, addSection, updateSection } from './memory.js'
import { addRecap } from './history.js'
import { worldContext, spcSystemPrompt, buildSpcRequest } from './prompts.js'
import { requestContext } from './context.js'
import { liveVocab } from './vocab.js'
import { prepareSpc, prepareItems, commitSpc, commitItems } from './pipeline.js'
import { registerGrantHook } from './grants.js'
import { registerNameSettings } from './names.js'
import { registerStyleSettings, getMotifs } from './style-ui.js'
import { spcMotifHits, styleCheck, motifRewriteInstruction } from './style.js'
import { buildPatchRevision } from './polish.js'
import { mergePatch, patchIsEmpty } from './patch.js'
import { rulesSummary, rulesLine, keepRules } from './rules-ui.js'
import { registerPresetSettings } from './presets-ui.js'
import { registerCastJournal, castOfWorld, syncCastJournal, setCastFlags } from './cast-world.js'
import { STANCES } from './world-cast.js'
import { SPC_TYPES, TIER_GUIDE, normalizeSpc } from './spec-spc.js'
import { feedFlags, newNightfeed } from './nightfeed-ui.js'
import { openPhoneSetup } from './phone-ui.js'
import { applyPhone, undoPhone, phoneSetupOf } from './phone-world.js'
import { readCoterieFile } from './coterie-plan.js'
import { importCoterie, undoImport, getImports } from './coterie-world.js'
import { readPhoneBlock } from './phone-plan.js'
import { openRevise, addReviseButton } from './revise-app.js'
import { startConversion } from './profile-tab.js'
import { withLibrary } from './library-menu.js'

const CORE_ID = 'vtm-chronicle-core'
const REQUIRED_SYSTEM = 'wod5e'
const TOGGLE_SIZE = 44
const DRAG_THRESHOLD = 6

let app = null
let togglePosition = null

function openForge () {
  if (!app) app = new ForgeApp()
  app.render(true)
}

/** Open the Forge on the Session tab with one session journal (made by the Co-Storyteller's prep, for one). */
function openSession (journalId) {
  if (!app) app = new ForgeApp()
  Object.assign(app.st.session, { journalId: journalId ?? '', liveResult: null, liveTruncated: false, liveHistory: [], liveText: '', liveAsk: '', liveStreamingPreview: null, recapPreview: null })
  app.st.tab = 'session'
  if (app.rendered) app.draw({ resetScroll: true })
  app.render(true)
}

/** 0.53.0: open the Profile tab filled from a Quick SPC, to convert it into a full character. */
async function openConversion (actor) {
  const a = typeof actor === 'string' ? game.actors.get(actor) : actor
  if (!a) return
  if (!app) app = new ForgeApp()
  try {
    startConversion(app.st.profile, a, await withLibrary(liveVocab()))
  } catch (err) { return ui.notifications.error(err.message) }
  app.st.tab = 'profile'
  if (app.rendered) app.draw({ resetScroll: true })
  app.render(true)
}

// ------------------------------------------------------------ toggle button
// Same draggable, position-persisting fixed button used by the Coteries
// toggle, defaulting just below it so the two never overlap.

function defaultTogglePosition () {
  return { x: 16, y: 68 }
}

function clampTogglePosition (x, y) {
  const maxX = window.innerWidth - TOGGLE_SIZE - 8
  const maxY = window.innerHeight - TOGGLE_SIZE - 8
  return { x: Math.min(Math.max(x, 8), Math.max(8, maxX)), y: Math.min(Math.max(y, 8), Math.max(8, maxY)) }
}

function setTogglePosition (button, x, y) {
  togglePosition = clampTogglePosition(x, y)
  button.style.left = `${togglePosition.x}px`
  button.style.top = `${togglePosition.y}px`
}

function restoreTogglePosition (button) {
  const saved = game.settings.get(MODULE_ID, 'togglePosition')
  const { x, y } = saved ?? defaultTogglePosition()
  setTogglePosition(button, x, y)
}

function makeToggleDraggable (button) {
  let startX, startY, originX, originY, moved, pointerId

  button.addEventListener('pointerdown', (event) => {
    event.preventDefault()
    pointerId = event.pointerId
    button.setPointerCapture(pointerId)
    startX = event.clientX
    startY = event.clientY
    originX = togglePosition?.x ?? 16
    originY = togglePosition?.y ?? 68
    moved = false

    const onMove = (moveEvent) => {
      const dx = moveEvent.clientX - startX
      const dy = moveEvent.clientY - startY
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        moved = true
        button.classList.add('dragging')
      }
      if (moved) setTogglePosition(button, originX + dx, originY + dy)
    }

    const onUp = async () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      button.releasePointerCapture(pointerId)
      button.classList.remove('dragging')
      if (moved) await game.settings.set(MODULE_ID, 'togglePosition', togglePosition)
      else openForge()
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  })
}

function injectToggleButton () {
  if (document.getElementById('vtm-forge-toggle')) return
  const button = document.createElement('button')
  button.type = 'button'
  button.id = 'vtm-forge-toggle'
  button.title = game.i18n.localize(`${MODULE_ID}.ToggleTitle`)
  button.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i>'
  document.body.appendChild(button)

  makeToggleDraggable(button)
  restoreTogglePosition(button)
  window.addEventListener('resize', () => {
    if (togglePosition) setTogglePosition(button, togglePosition.x, togglePosition.y)
  })
}

/** The Chronicle Suite's one shared "hide every module's floating button" toggle (vtm-chronicle-core), checked here instead of this module keeping its own show/hide setting. */
function applyButtonVisibility () {
  const button = document.getElementById('vtm-forge-toggle')
  if (button) button.style.display = game.modules.get(CORE_ID)?.api?.hideButtons() ? 'none' : ''
}

// ---------------------------------------------------------------- lifecycle

Hooks.once('init', () => {
  console.log(`${MODULE_ID} | Initializing`)

  // Connection settings are per-browser (client scope): the API key never goes into the world.
  // reasoningEffort is a pass-through for routers (e.g. OpenRouter) that expose a `reasoning`
  // param for thinking-capable models — left blank, nothing is sent, so this is a no-op for
  // any service/model that doesn't use it.
  // 0.59.0 areaModels: a model per part of the suite (JSON: area or 'group:<name>' -> model name)
  for (const [key, initial] of [['baseUrl', ''], ['apiKey', ''], ['model', ''], ['notes', ''], ['reasoningEffort', ''], ['areaModels', '{}']]) {
    game.settings.register(MODULE_ID, key, { scope: 'client', config: false, type: String, default: initial })
  }

  // 0.59.1: Claude's recommended model per box, filled once in this browser (model-picks.js)
  game.settings.register(MODULE_ID, 'modelPicks', { scope: 'client', config: false, type: Number, default: 0 })
  Hooks.once('ready', () => applyModelPicksOnce(MODULE_ID))

  // 0.33.0: the chronicle's city, for every prompt that names it (world scope: the same for every GM browser)
  game.settings.register(MODULE_ID, 'city', { scope: 'world', config: false, type: String, default: 'Las Vegas' })

  // 0.38.0: real names from Fantasy Name Generators through the Name Bridge (names.js)
  registerNameSettings()

  // 0.45.0: words and images kept out of every character's writing (style.js)
  registerStyleSettings()

  // 0.46.0: instruction presets, saved in this browser like the rest of the connection (presets.js)
  registerPresetSettings()

  // 0 = the service's own default; some services need a limit set for long book profiles
  game.settings.register(MODULE_ID, 'maxTokens', { scope: 'client', config: false, type: Number, default: 0 })
  // 0 = don't send a thinking budget. A hard, known cap on reasoning tokens (see ai.js's `chat`),
  // as an alternative or complement to reasoningEffort's opaque effort level.
  game.settings.register(MODULE_ID, 'reasoningMaxTokens', { scope: 'client', config: false, type: Number, default: 0 })

  // Hidden — managed by dragging the toggle button, not a settings menu.
  game.settings.register(MODULE_ID, 'togglePosition', {
    scope: 'client',
    config: false,
    type: Object,
    default: null
  })
})

Hooks.once(`${CORE_ID}.ready`, () => {
  // The Forge is a GM tool: nothing is added for players.
  if (!game.user.isGM) return

  if (game.system.id !== REQUIRED_SYSTEM) {
    ui.notifications.error(game.i18n.format(`${MODULE_ID}.errors.WrongSystem`, { actual: game.system.id }))
    return
  }

  injectToggleButton()
  applyButtonVisibility()
  const hideHook = game.modules.get(CORE_ID)?.api?.HIDE_BUTTONS_HOOK
  if (hideHook) Hooks.on(hideHook, applyButtonVisibility)

  game.modules.get(MODULE_ID).api = {
    open: openForge,
    /** 0.51.0: open the Revise window for an actor: api.revise(actor). */
    revise: actor => openRevise(typeof actor === 'string' ? game.actors.get(actor) : actor),
    /** 0.53.0: turn a Quick SPC into a full character on the Profile tab: api.convert(actor). */
    convert: openConversion,
    /** Open the Session tab on a session journal: api.openSession(journal.id). */
    openSession,
    getContext,
    getSections,
    /** True when this browser has an AI connection set up (the key lives only in the GM's browser). */
    isConfigured,
    /**
     * One request to the GM's AI connection, for other suite modules (Nightfeed, the Night Desk). The
     * Chronicle Memory and the Connection tab's notes are sent as context unless withMemory is
     * false. GM-only. With json: true the reply is parsed (and repaired) into an object.
     *   await api.ask('Write three posts about…', { system: 'You write…', json: true })
     * 0.48.1: images (up to 4 image URLs, usually data: URLs) go with the prompt for a vision-capable
     * model, the way the Create tab's attachments do. Nightfeed's "make accounts from pictures" uses it.
     * 0.50.0: area names the part of the suite asking ('twitter.dm', 'airbnb'...; preset-areas.js), so
     * the Storyteller's preset for that area wraps it. Without one, the default preset is used.
     */
    async ask (prompt, { system = '', json = false, temperature = 0.9, withMemory = true, timeout = 90000, images = [], area = '' } = {}) {
      if (!game.user.isGM) throw new Error('The Forge AI connection is GM-only.')
      if (!isConfigured()) throw new Error('Set up the AI connection first (Forge → Connection tab).')
      const context = withMemory ? worldContext({ memory: getContext(), notes: getConnection().notes }) : ''
      const pics = (Array.isArray(images) ? images : []).filter(u => typeof u === 'string' && u).slice(0, 4)
      const content = pics.length
        ? [{ type: 'text', text: String(prompt) }, ...pics.map(url => ({ type: 'image_url', image_url: { url } }))]
        : String(prompt)
      const messages = [
        { role: 'system', content: [system, context].filter(Boolean).join('\n\n') || 'You are a helpful assistant.' },
        { role: 'user', content }
      ]
      const text = await chat(messages, { json, temperature, timeout, area })
      return json ? extractJson(text) : text
    },
    /** Adds a Chronicle Memory section with this title, or replaces the text of the one that already has it. GM-only. */
    async upsertSection (title, text, { enabled } = {}) {
      if (!game.user.isGM) throw new Error('The Chronicle Memory is GM-only.')
      const existing = getSections().find(sec => sec.title === title)
      const id = existing?.id ?? (await addSection(title)).id
      await updateSection(id, { text, ...(enabled === undefined ? {} : { enabled }) })
      return id
    },
    /**
     * 0.33.1: add a session recap to the Chronicle History (or replace the one with the same title), so
     * every later request remembers it. The Night Desk's Dawn saves each night here. GM-only.
     */
    async addRecap ({ title, text, source = 'api' } = {}) {
      if (!game.user.isGM) throw new Error('The Chronicle History is GM-only.')
      if (!String(text ?? '').trim()) return null
      return addRecap({ title, text: String(text), source })
    },
    /**
     * 0.35.0: one SPC from one line, through the same path as the Create tab (Chronicle Memory and
     * Cast as context, the SPC prompt, the same builder), with no preview. For the Night Desk's
     * Quick NPC box. spcType / tier / stance are optional; depth defaults to a quick sketch; qty > 1
     * makes numbered copies, as the Create tab does. Returns { actor, copies }.
     *   await api.quickSpc({ request: 'bouncer at the Neon Saint', spcType: 'ghoul', stance: 'enemy' })
     * 0.41.0: nightfeed { mode: 'auto'|'yes'|'none', notes, history: 'none'|'few'|'some'|'lots' } sets up their Nightfeed account.
     * 0.62.0: phone: a blueprint "phone" block (number, hideCallerId, contacts, places, airbnb, tinder), set up on the first actor.
     */
    async quickSpc ({ request, spcType = '', tier = '', depth = 'quick', stance = '', place = '', qty = 1, nightfeed = null, phone = null } = {}) {
      if (!game.user.isGM) throw new Error('The Forge is GM-only.')
      if (!isConfigured()) throw new Error('Set up the AI connection first (Forge → Connection tab).')
      if (!String(request ?? '').trim()) throw new Error('Describe the character first.')
      const type = SPC_TYPES[spcType] ? spcType : ''
      const lvl = TIER_GUIDE[tier] ? tier : ''
      const vocab = liveVocab()
      const { text: context } = await requestContext({ about: [request, type, lvl].filter(Boolean).join('\n'), place, notes: getConnection().notes })
      const since = Date.now()
      // 0.56.0: the same Keep out / banned-phrase rule and after-write check as the Create tab
      const motifs = getMotifs('forge.spc')
      const messages = [
        { role: 'system', content: spcSystemPrompt(vocab) },
        { role: 'user', content: buildSpcRequest({ request: String(request), spcType: type, tier: lvl, depth, context, motifs }) }
      ]
      let raw = extractJson(await chat(messages, { area: 'forge.spc' }))
      const firstHits = spcMotifHits(normalizeSpc(raw, vocab, { spcType: type }), motifs)
      if (firstHits.length) {
        try {
          const json = JSON.stringify(raw)
          const patch = extractJson(await chat([...messages, { role: 'assistant', content: json }, { role: 'user', content: buildPatchRevision(motifRewriteInstruction(firstHits, motifs), 'the SPC above') }], { area: 'forge.spc' }))
          if (!patchIsEmpty(patch)) raw = mergePatch(raw, patch)
        } catch (err) { console.error(`${MODULE_ID} | quick SPC rewrite`, err) }
      }
      const prepared = await prepareSpc(raw, vocab, { spcType: type })
      const rules = rulesSummary({ since, check: styleCheck(firstHits, spcMotifHits(prepared.spec, motifs)) })
      const n = Math.max(1, Math.min(10, Number(qty) || 1))
      const flags = nightfeed ? feedFlags({ ...newNightfeed(), ...nightfeed }) : null
      const { actor, group } = await commitSpc(prepared, { vocab, prompt: String(request), model: getConnection().model ?? '', place, qty: n, flags })
      const copies = (group ?? []).filter(a => a && a.id !== actor?.id)
      if (actor && STANCES.includes(stance)) {
        const disposition = ['ally', 'friendly'].includes(stance) ? 1 : ['rival', 'enemy'].includes(stance) ? -1 : 0
        for (const a of [actor, ...copies]) {
          await setCastFlags(a.id, { stance })
          await a.update({ 'prototypeToken.disposition': disposition })
        }
      }
      await keepRules([actor, ...copies], rules)
      const plan = phone ? readPhoneBlock(phone).plan : null
      const phoneDone = actor && plan ? (await applyPhone(actor, plan)).lines : []
      // 0.56.0: rules = which presets wrote it and what the banned-phrase check found (one line)
      return { actor, copies, rules: rulesLine(rules), phone: phoneDone }
    },
    /**
     * 0.62.0 (GM): set up a character on the phone apps from a blueprint "phone" block: Calls number and
     * caller ID, who has them in Contacts, Nocturne Maps pins, Airbnb places, a Tinder profile. With no
     * block, opens the Phone setup window. Resolves to [{ ok, app, text }] (one per thing done or skipped).
     *   await api.phoneSetup(actor, { number: '702-555-0142', contacts: [{ who: 'Vincent Graves', as: 'Marco' }] })
     */
    async phoneSetup (actorOrId, block = null) {
      const actor = typeof actorOrId === 'string' ? game.actors.get(actorOrId) : actorOrId
      if (!actor) throw new Error('No such character.')
      if (!block) { openPhoneSetup(actor); return [] }
      const warnings = []
      const plan = readPhoneBlock(block, warnings).plan
      if (!plan) return warnings.map(text => ({ ok: false, app: 'calls', text }))
      return [...(await applyPhone(actor, plan)).lines, ...warnings.map(text => ({ ok: false, app: 'calls', text }))]
    },
    /** 0.62.0 (GM): take back what phoneSetup made for a character. Resolves to the lines of what was undone. */
    undoPhoneSetup: (actorOrId) => undoPhone(typeof actorOrId === 'string' ? game.actors.get(actorOrId) : actorOrId),
    /** 0.62.0: the last phone setup kept on a character ({ plan, made, done, at }), or null. */
    phoneSetupOf: (actorOrId) => phoneSetupOf(typeof actorOrId === 'string' ? game.actors.get(actorOrId) : actorOrId),
    /**
     * 0.63.0 (GM): bring a coterie into the world from a coterie file (docs/coterie-file.md): the group, the Register
     * record, the journal, a Memory section, members (light characters for new ones), haven and phones. No AI.
     * Resolves to { lines, importId }; throws on a file that can't be used.
     */
    async importCoterie (file) {
      const { plan, errors } = readCoterieFile(typeof file === 'string' ? JSON.parse(file) : file)
      if (!plan) throw new Error(errors.join(' '))
      const { lines, record } = await importCoterie(plan)
      return { lines, importId: record.id }
    },
    /** 0.63.0 (GM): take an import back out. Resolves to the lines of what was undone. */
    undoCoterieImport: id => undoImport(id),
    /** 0.63.0: every import kept for Undo, newest first: [{ id, name, at, made }]. */
    coterieImports: () => getImports(),
    /**
     * Build documents from a hand-written spec, exactly as if the AI had returned it, without
     * spending a request. mode: 'spc' | 'power' | 'feature' | 'gear'; raw: the JSON object.
     * e.g. game.modules.get('vtm-chronicle-forge').api.createFromSpec('spc', { name: 'Thug', spcType: 'mortal' })
     */
    async createFromSpec (mode, raw, { qty = 1, actorId = '' } = {}) {
      const vocab = liveVocab()
      const meta = { vocab, prompt: '(console)', model: '', place: '' }
      if (mode === 'spc') return commitSpc(await prepareSpc(raw, vocab), { ...meta, qty })
      const { items } = await prepareItems(raw, vocab, { mode })
      return commitItems(items, meta, actorId)
    }
  }

  // The Cast journal: one page per place or coterie, kept in step with the sheets (active GM)
  registerCastJournal()
  game.modules.get(MODULE_ID).api.cast = castOfWorld
  game.modules.get(MODULE_ID).api.rebuildCastJournal = syncCastJournal

  game.modules.get(CORE_ID)?.api?.registerModule(MODULE_ID, { title: 'Forge' })
  console.log(`${MODULE_ID} | Ready`)
})

// Keep the Roster tab current while it is showing
for (const hook of ['createActor', 'updateActor', 'deleteActor', 'createItem', 'updateItem', 'deleteItem']) {
  Hooks.on(hook, () => game.user.isGM && app?.refreshRoster())
}

Hooks.once('ready', () => {
  if (game.user.isGM && !game.modules.get(CORE_ID)?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CoreMissing`))
  }
  // Every client needs this locally (not just the GM): it fires for whichever user embeds the item,
  // GM or player, wherever the drop happens — a compendium drag, not only Forge's own "give to actor".
  if (game.system.id === REQUIRED_SYSTEM) registerGrantHook()
})

// 0.51.0: a Revise button in every character sheet's title bar (GM only)
Hooks.on('renderActorSheetV2', (app, element) => addReviseButton(app, element))
Hooks.on('renderActorSheet', (app, element) => addReviseButton(app, element))
