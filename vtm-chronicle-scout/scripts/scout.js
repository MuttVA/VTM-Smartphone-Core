/**
 * VtM Chronicle Suite — Scene Scout
 *
 * Find a backdrop for a place and time, judge it for a VtM night, crop it to
 * 16:9, upscale to 4K, and make it a scene. The heavy lifting (web search,
 * image work, Higgsfield) happens in the local helper (helper/scout_server.py),
 * because a browser page can't do it.
 */

import { insertRanked, rankCompare, readLines, pushRecent, saveTarget, queueLine, libraryTags, avoidList, aiSummary, AI_REJECT, upgradeAim, upgradeLabel, sendToScoutHref, inboxNew } from './scout-rules.js'
import { PROMPT_SET, upgradeVibes } from './vibes.js'

const MODULE_ID = 'vtm-chronicle-scout'
const CORE_ID = 'vtm-chronicle-core'
const FORGE_ID = 'vtm-chronicle-forge'
const { ApplicationV2 } = foundry.applications.api

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const slug = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scenes'
const ui16 = () => game.modules.get(CORE_ID)?.api?.ui
const toast = (text, tone = 'accent') => {
  const u = ui16()
  if (u?.toast) u.toast(text, { title: 'Scene Scout', tone })
  else (tone === 'danger' ? ui.notifications.error : ui.notifications.info)(text)
}

const THEATER_ID = 'minds-theater'
const theaterOn = () => !!game.modules.get(THEATER_ID)?.active
/** Mind's Theater's public api, once it is ready (it has setBackground and addToLibrary). */
const theaterApi = () => { const api = game.modules.get(THEATER_ID)?.api; return theaterOn() && api?.setBackground && api?.addToLibrary ? api : null }

function setting (key) { return game.settings.get(MODULE_ID, key) }
const DEFAULT_HELPER = 'http://127.0.0.1:30777'
/** The helper's fallback ports, when Windows won't give it 30777 (it reserves blocks of ports for Hyper-V/WSL). Same list as scout_server.py. */
const FALLBACK_PORTS = [30787, 30797, 30807]
let foundHelper = ''
function helperUrl () { return foundHelper || (setting('helperUrl') || DEFAULT_HELPER).replace(/\/+$/, '') }

/** With the default address, look for the helper on its fallback ports too. Returns the health answer from wherever it is. */
async function findHelper (path) {
  try { return await helper(path, undefined, { timeout: 30000 }) } catch (err) {
    const custom = (setting('helperUrl') || DEFAULT_HELPER).replace(/\/+$/, '') !== DEFAULT_HELPER
    if (custom) throw err
    for (const port of FALLBACK_PORTS) {
      const url = `http://127.0.0.1:${port}`
      try {
        const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1500) })
        const h = await r.json()
        if (h?.ok && 'dataRoot' in h) { foundHelper = url; return h }
      } catch { /* not there */ }
    }
    foundHelper = ''
    throw err
  }
}
function outDir (city = setting('city')) {
  const custom = (setting('outDir') || '').trim().replace(/^\/+|\/+$/g, '')
  return custom || `worlds/${game.world.id}/assets/scenes/${slug(city)}`
}

async function helper (path, body, { timeout = 30 * 60 * 1000 } = {}) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeout)
  try {
    const res = await fetch(helperUrl() + path, body === undefined
      ? { signal: ctl.signal }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `Helper answered ${res.status}`)
    return data
  } catch (err) {
    if (err instanceof TypeError) throw new Error('The Scene Scout helper is not running. Start "Start Scene Scout.bat" in the module\'s helper folder.')
    if (err.name === 'AbortError') throw new Error('The helper took too long.')
    throw err
  } finally { clearTimeout(t) }
}

/**
 * A helper call whose answer comes in pieces: one JSON event per line, handed to onEvent as each
 * arrives. A helper from before 0.6 answers in one piece; that is handed over as the same events.
 */
async function helperStream (path, body, onEvent, signal) {
  let res
  try {
    res = await fetch(helperUrl() + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  } catch (err) {
    if (err instanceof TypeError) throw new Error('The Scene Scout helper is not running. Start "Start Scene Scout.bat" in the module\'s helper folder.')
    throw err
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.error || `Helper answered ${res.status}`)
  }
  if (!String(res.headers.get('Content-Type') || '').includes('ndjson') || !res.body?.getReader) {
    const data = await res.json()
    onEvent({ type: 'start', queries: data.queries, total: data.candidates?.length ?? 0, errors: data.errors, cached: data.cached })
    for (const c of data.candidates ?? []) onEvent({ type: 'card', candidate: c })
    onEvent({ type: 'done', errors: data.errors, cached: data.cached })
    return
  }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  const hand = events => {
    for (const ev of events) {
      if (ev.type === 'error') throw new Error(ev.error || 'The search failed in the helper.')
      onEvent(ev)
    }
  }
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    const { events, rest } = readLines(buf)
    buf = rest
    hand(events)
  }
  hand(readLines(buf + '\n').events)
}

/** Optional: let the Forge's AI turn a scenario into better photo-search terms. */
async function smarterQueries (scenario, city) {
  const forge = game.modules.get(FORGE_ID)
  if (!forge?.active || !forge.api?.isConfigured?.()) return null
  const reply = await forge.api.ask(
    `Scenario for a Vampire: the Masquerade scene backdrop in ${city}: "${scenario}".\n` +
    'Give 3 short photo-search queries (3 to 6 words each) that would find real wide photographs of this exact place at night on Wikimedia Commons or Flickr. Use real landmark names. Reply as JSON: {"queries":["...","...","..."]}',
    { json: true, withMemory: false, temperature: 0.3, timeout: 45000, area: 'background.search' })
  const qs = Array.isArray(reply?.queries) ? reply.queries.map(String).filter(Boolean).slice(0, 3) : []
  return qs.length ? qs : null
}

const KEYED = ['brave', 'pexels', 'unsplash', 'flickr']

/** The Forge's AI connection (OpenRouter, or your own proxy such as UnoRouter): { base, key, host }, or null. One key pays for both. */
function forgeConnection () {
  try {
    if (!game.modules.get(FORGE_ID)?.active) return null
    const base = String(game.settings.get(FORGE_ID, 'baseUrl') || '').trim()
    if (!base) return null
    let host = base
    try { host = new URL(base).hostname.replace(/^www\.|^api\./, '') } catch { /* not a full address */ }
    return { base, key: String(game.settings.get(FORGE_ID, 'apiKey') || '').trim(), host, openrouter: /openrouter\.ai/i.test(base) }
  } catch { return null }
}
const OPENROUTER = 'https://openrouter.ai/api/v1'
const viaOpenRouter = model => String(model || '').startsWith('or:')
const NB3 = 'or:google/gemini-nano-banana-3' // 0.18.0: the default once the service has it
/** A model id as a short name for a card: 'or:google/gemini-nano-banana-3' -> 'gemini-nano-banana-3'. */
const modelName = m => String(m || '').replace(/^or:/, '').split('/').pop()
const ALL_SOURCES = ['brave', 'wikimedia', 'openverse', 'pexels', 'unsplash', 'flickr', 'mapillary']

/**
 * The folders a save can go to, in the Scenes tab's order: Mind's Theater's folder tree (its master folders first, then the rest, with their subfolders), or without it the Foundry
 * Scene folders. [{ path, name, depth, master }]
 */
function folderChoices () {
  const mt = theaterApi()
  if (mt?.folders?.list) return mt.folders.list()
  const out = []
  const walk = (parent, depth, above) => {
    for (const f of game.folders.filter(x => x.type === 'Scene' && (x.folder?.id ?? null) === parent).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name))) {
      const path = [...above, f.name]
      out.push({ path: path.join(' / '), name: f.name, depth, master: -1 })
      walk(f.id, depth + 1, path)
    }
  }
  walk(null, 0, [])
  return out
}

/** The master folder a search belongs in (Mind's Theater's guess from its words), or ''. */
const guessFolder = text => theaterApi()?.folders?.guess?.(text) ?? ''

/** The folder path a save goes to, from the choice in the Save into box ('__guess__', '', '__new__' or a path). */
function savePath (choice, { query = '', name = '', newName = '' } = {}) {
  if (choice === '__new__') return String(newName || '').split('/').map(x => x.trim()).filter(Boolean).join(' / ')
  if (choice === '__guess__') return guessFolder(`${query} ${name}`)
  return String(choice || '')
}

/** The Foundry Scene folder at a path (made if needed), or null. */
async function sceneFolderAt (path) {
  const mt = theaterApi()
  if (mt?.folders?.sceneFolder) { const id = await mt.folders.sceneFolder(path); return id ? game.folders.get(id) : null }
  let parent = null
  for (const name of String(path || '').split(' / ').map(x => x.trim()).filter(Boolean).slice(0, 4)) {
    const f = game.folders.find(x => x.type === 'Scene' && (x.folder?.id ?? null) === (parent?.id ?? null) && x.name.toLowerCase() === name.toLowerCase()) ??
      await Folder.create({ name, type: 'Scene', folder: parent?.id ?? null })
    parent = f ?? parent
  }
  return parent
}

async function makeScene ({ name, path, folder }) {
  // Foundry 14 keeps a scene's picture on its first Level, so set it there directly
  const levelId = Scene.metadata?.defaultLevelId ?? 'defaultLevel0000'
  const scene = await Scene.create({
    name,
    folder: folder?.id ?? null,
    levels: [{ _id: levelId, name: 'Ground', background: { src: path, color: '#000000' } }],
    initialLevel: levelId,
    width: 3840,
    height: 2160,
    padding: 0,
    grid: { type: CONST.GRID_TYPES.GRIDLESS },
    tokenVision: false,
    fog: { exploration: false },
    navigation: false,
    backgroundColor: '#000000',
    flags: { [MODULE_ID]: { scouted: true, src: path, backdrop: true } }
  })
  // Fallback for a core that ignores the level form
  if (scene && !scene.initialLevel?.background?.src) await scene.update({ background: { src: path } }).catch(() => {})
  // Sidebar thumbnail
  try {
    const t = await scene.createThumbnail()
    if (t?.thumb) await scene.update({ thumb: t.thumb })
  } catch (err) { console.warn(MODULE_ID, 'thumbnail', err) }
  return scene
}

class SceneScout extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: 'vtm-chronicle-scout',
    classes: ['vtmc-window', 'vtm-scout'],
    window: { title: 'Scene Scout', icon: 'fa-solid fa-binoculars', resizable: true },
    position: { width: 1040, height: 780 },
    actions: {
      search: SceneScout.#onSearch,
      fresh: SceneScout.#onFresh,
      recent: SceneScout.#onRecent,
      stop: SceneScout.#onStop,
      generate: SceneScout.#onGenerate,
      save: SceneScout.#onSave,
      saveTonight: SceneScout.#onSaveTonight,
      saveTicked: SceneScout.#onSaveTicked,
      clearTicked: SceneScout.#onClearTicked,
      tickAll: SceneScout.#onTickAll,
      restyle: SceneScout.#onRestyle,
      fixup: SceneScout.#onFixup,
      touchup: SceneScout.#onTouchup,
      revise: SceneScout.#onRevise,
      reviseGo: SceneScout.#onReviseGo,
      matchLook: SceneScout.#onMatchLook,
      clearRefs: SceneScout.#onClearRefs,
      editPrompt: SceneScout.#onEditPrompt,
      expand: SceneScout.#onExpand,
      saveVibe: SceneScout.#onSaveVibe,
      deleteVibe: SceneScout.#onDeleteVibe,
      resetStyle: SceneScout.#onResetStyle,
      refresh: SceneScout.#onRefresh,
      focus: SceneScout.#onFocus,
      autofocus: SceneScout.#onAutofocus,
      addLink: SceneScout.#onAddLink,
      sendHelp: SceneScout.#onSendHelp,
      openInbox: SceneScout.#onOpenInbox,
      saveMlyKey: SceneScout.#onSaveMlyKey
    }
  }

  state = {
    scenario: '',
    busy: '',            // global busy text
    progress: null,      // {done, total} while a search is being scored
    cached: false,       // the results came from a search made earlier today
    cardBusy: {},        // id -> text
    candidates: [],
    queries: [],
    errors: [],
    health: null,
    focus: {},           // id -> {x, y}
    saved: {},           // id -> scene name
    names: {},           // id -> the name typed in its card (kept while the cards redraw)
    revise: {},          // id -> the change being typed in its card's Revise box (0.12.0)
    ticked: {},          // id -> true: picked for "Save all"
    genText: '',         // the long description used by Generate / Restyle
    refs: [],            // candidates marked "match this look" (max 3)
    openGen: false,      // the <details> boxes stay as the GM left them
    openOpts: false,
    batchTonight: false  // "Save all" also adds them to Tonight's set list
  }

  /** The save queue: one picture at a time through the helper, so you can keep searching while it works. */
  jobs = []
  queueRun = { done: 0, total: 0, running: false }

  opts = Object.fromEntries(['city', 'sourcesOff', 'upscale', 'widen', 'genModel2', 'saveTo', 'smartQueries', 'saveFolder', 'houseStyle', 'avoid', 'lookup', 'placeRef', 'orKey', 'orSize', 'aiLook', 'visionModel', 'autoUpgrade'].map(k => [k, setting(k)]))

  async _prepareContext () { return {} }

  async _renderHTML () { return this.#html() }

  /**
   * Draw only what changed. The window is a set of blocks (status, search bar, options, cards…) and
   * each card is its own piece: a block or card whose HTML is the same as before is left alone, so the
   * list keeps its scroll, pictures don't reload, and a box you are typing in keeps its text and focus.
   */
  _replaceHTML (result, content) {
    const tpl = document.createElement('template')
    tpl.innerHTML = result
    const fresh = tpl.content.querySelector('.sc-root')
    const old = content.querySelector(':scope > .sc-root')
    if (!old || !fresh) {
      content.replaceChildren(tpl.content)
      const root = content.querySelector('.sc-root')
      root?.querySelectorAll('[data-block], .sc-card').forEach(el => { el.__scHtml = el.outerHTML })
      if (root) this.#wire(root)
      return
    }
    const active = document.activeElement
    const focusSel = old.contains(active) ? focusSelector(active) : null
    const caret = focusSel && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null
    for (const block of [...fresh.children]) {
      const key = block.dataset.block
      const was = key ? old.querySelector(`:scope > [data-block="${key}"]`) : null
      if (!was) continue
      if (key === 'cards') { this.#patchCards(was, block); continue }
      const html = block.outerHTML
      if (was.__scHtml === html) continue
      block.__scHtml = html
      was.replaceWith(block)
      this.#wire(block)
    }
    if (focusSel && !document.contains(active)) {
      const again = content.querySelector(focusSel)
      if (again) {
        again.focus({ preventScroll: true })
        if (caret) try { again.setSelectionRange(caret[0], caret[1]) } catch { /* not a text box */ }
      }
    }
  }

  /** The cards: keep each card element whose HTML is unchanged; put new or changed ones in their place, in order. */
  #patchCards (box, fresh) {
    const keep = new Map([...box.querySelectorAll(':scope > .sc-card')].map(el => [el.dataset.id, el]))
    const next = []
    for (const el of [...fresh.children]) {
      const id = el.dataset.id
      const html = el.outerHTML
      const was = id ? keep.get(id) : null
      if (was && was.__scHtml === html) { next.push(was); continue }
      el.__scHtml = html
      this.#wire(el)
      next.push(el)
    }
    // Move only what changed (replaceChildren empties the box for a moment, and the browser can throw the scroll position away)
    const top = box.scrollTop
    const keepSet = new Set(next)
    for (const el of [...box.children]) if (!keepSet.has(el)) el.remove()
    next.forEach((el, i) => { if (box.children[i] !== el) box.insertBefore(el, box.children[i] ?? null) })
    if (box.scrollTop !== top) box.scrollTop = top
  }

  /** Listeners for the inputs inside a freshly drawn piece (buttons use data-action, which Foundry handles). */
  #wire (root) {
    const all = sel => [...(root.matches?.(sel) ? [root] : []), ...root.querySelectorAll(sel)]
    all('[data-opt]').forEach(el => el.addEventListener('change', () => {
      this.#readForm()
      if (['saveFolder', 'saveTo', 'genModel2', 'orKey'].includes(el.name)) this.render() // genModel2 / orKey: Generate and the moon button turn on or off
    }))
    all('[name="scenario"]').forEach(input => {
      input.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); SceneScout.#onSearch.call(this) } })
      input.addEventListener('input', () => { this.state.scenario = input.value })
    })
    all('[name="genText"]').forEach(gen => gen.addEventListener('input', () => { this.state.genText = gen.value }))
    // House style and Never include are world settings: kept as you type (the change event alone missed them, since typing had already updated them here)
    all('[name="vibe"]').forEach(sel => sel.addEventListener('change', () => this.#useVibe(sel.value)))
    all('[name="vibeName"]').forEach(box => {
      box.addEventListener('input', () => { this.state.vibeName = box.value })
      box.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); SceneScout.#onSaveVibe.call(this) } })
    })
    all('[name="houseStyle"]').forEach(style => style.addEventListener('input', () => { this.opts.houseStyle = style.value; this.#keepSoon('houseStyle'); this.#vibeMark() }))
    all('[name="avoid"]').forEach(box => box.addEventListener('input', () => { this.opts.avoid = box.value; this.#keepSoon('avoid'); this.#vibeMark() }))
    all('[name="link"]').forEach(link => link.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); SceneScout.#onAddLink.call(this) } }))
    all('[data-name-for]').forEach(el => el.addEventListener('input', () => { this.state.names[el.dataset.nameFor] = el.value }))
    all('[data-revise-for]').forEach(el => {
      el.addEventListener('input', () => { this.state.revise[el.dataset.reviseFor] = el.value })
      el.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); SceneScout.#onReviseGo.call(this, ev, el.closest('.sc-revise').querySelector('[data-action="reviseGo"]')) } })
    })
    all('[data-tick]').forEach(el => el.addEventListener('change', () => {
      if (el.checked) this.state.ticked[el.dataset.tick] = true
      else delete this.state.ticked[el.dataset.tick]
      this.render()
    }))
    all('[name="batchTonight"]').forEach(el => el.addEventListener('change', () => { this.state.batchTonight = el.checked }))
    all('details[data-open]').forEach(d => d.addEventListener('toggle', () => { this.state[d.dataset.open] = d.open }))
    all('img[data-fallback]').forEach(img => img.addEventListener('error', () => {
      if (img.dataset.fallback && img.src !== img.dataset.fallback) img.src = img.dataset.fallback
    }, { once: true }))
  }

  /** Show or hide the vibe's "edited" mark without redrawing the boxes being typed in. */
  #vibeMark () {
    const cur = this.#vibes().find(v => v.name === this.state.vibe)
    const row = this.element?.querySelector('.sc-vibes')
    if (!row || !cur) return
    const edited = (cur.always ?? '') !== (this.opts.houseStyle ?? '') || (cur.never ?? '') !== (this.opts.avoid ?? '')
    let mark = row.querySelector('.sc-edited')
    if (edited && !mark) {
      mark = document.createElement('span')
      mark.className = 'sc-hint sc-edited'
      mark.textContent = 'edited'
      row.querySelector('label')?.after(mark)
    } else if (!edited && mark) mark.remove()
  }

  #keepSoon (key) {
    this._keepTimers ??= {}
    clearTimeout(this._keepTimers[key])
    this._keepTimers[key] = setTimeout(() => {
      if (game.user.isGM) game.settings.set(MODULE_ID, key, this.opts[key] ?? '').catch(err => console.warn(MODULE_ID, err))
    }, 500)
  }

  /** Draw again soon: many small changes (cards arriving from a search) become one redraw. */
  #soon () {
    if (this._soonTimer) return
    this._soonTimer = setTimeout(() => { this._soonTimer = null; if (this.rendered) this.render() }, 120)
  }

  _onFirstRender () { SceneScout.#onRefresh.call(this) }

  #readForm () {
    const el = this.element
    const v = n => el.querySelector(`[name="${n}"]`)
    this.state.scenario = v('scenario')?.value ?? this.state.scenario
    const sets = {
      city: v('city')?.value?.trim() || 'Las Vegas',
      upscale: v('upscale')?.value || 'quick',
      widen: v('widen')?.value || 'crop',
      genModel2: v('genModel2')?.value || 'nano_banana_2_1',
      lookup: !!v('lookup')?.checked,
      placeRef: !!v('placeRef')?.checked,
      orKey: (v('orKey')?.value ?? this.opts.orKey ?? '').trim(),
      orSize: v('orSize')?.value || this.opts.orSize || '2K',
      aiLook: v('aiLook') && !v('aiLook').disabled ? !!v('aiLook').checked : this.opts.aiLook, // a greyed-out box (no AI service yet) changes nothing
      visionModel: (v('visionModel')?.value ?? this.opts.visionModel ?? '').trim(),
      autoUpgrade: v('autoUpgrade')?.value || this.opts.autoUpgrade || 'needed',
      houseStyle: v('houseStyle')?.value ?? this.opts.houseStyle,
      avoid: v('avoid')?.value ?? this.opts.avoid,
      saveTo: v('saveTo')?.value || this.opts.saveTo,
      smartQueries: v('smartQueries') && !v('smartQueries').disabled ? !!v('smartQueries').checked : this.opts.smartQueries,
      saveFolder: v('saveFolder')?.value ?? this.opts.saveFolder,
      // Remember only what the GM switched OFF, so a source turns on by itself once its key exists
      sourcesOff: ALL_SOURCES.filter(s => { const box = el.querySelector(`[name="src-${s}"]`); return box && !box.disabled && !box.checked })
    }
    sets.sourcesOff = sets.sourcesOff.join(',')
    this.newFolderName = v('newFolder')?.value ?? this.newFolderName
    for (const [k, val] of Object.entries(sets)) {
      if (this.opts[k] === val) continue
      this.opts[k] = val
      if (k === 'genModel2' && !setting('modelBumped')) game.settings.set(MODULE_ID, 'modelBumped', true).catch(() => {}) // the GM picked a model: never switch it for them
      if (k !== 'city' || game.user.isGM) game.settings.set(MODULE_ID, k, val).catch(err => console.warn(MODULE_ID, err))
    }
  }

  /** The Save into row: which folder saved pictures go in (scenes in the Foundry Scene folder, Library pictures in the Library folder, same path). */
  #destHtml () {
    if (this.opts.saveTo === 'file') return '<div class="sc-dest" data-block="dest" hidden></div>'
    const fsel = this.opts.saveFolder ?? '__guess__'
    const hasGuess = !!theaterApi()?.folders?.guess
    const q = (this.state.lastQuery || this.state.scenario || '').trim()
    const guess = hasGuess ? guessFolder(q) : ''
    const choices = folderChoices()
    const known = fsel === '' || fsel === '__guess__' || fsel === '__new__' || choices.some(f => f.path.toLowerCase() === String(fsel).toLowerCase())
    const o = (val, label) => `<option value="${esc(val)}" ${String(val).toLowerCase() === String(fsel).toLowerCase() ? 'selected' : ''}>${label}</option>`
    const list = choices.map(f => o(f.path, `${'\u00a0\u00a0\u00a0'.repeat(f.depth)}${f.depth ? '└ ' : f.master >= 0 ? `${String(f.master + 1).padStart(2, '0')} · ` : ''}${esc(f.name)}`)).join('')
    const where = this.opts.saveTo === 'scene' ? 'new scenes go in this Foundry scene folder' : 'pictures go in this folder of the Library (the Scenes tab shows them there)'
    return `<div class="sc-dest" data-block="dest">
      <label><i class="fa-solid fa-folder-tree"></i> Save into
        <select class="vtmc-input" name="saveFolder" data-opt title="${esc(where)}">
          ${hasGuess ? o('__guess__', `Best match for the search${q ? `: ${esc(guess || 'none yet, so no folder')}` : ''}`) : ''}
          ${o('', 'No folder')}
          ${known ? '' : o(fsel, esc(fsel))}
          ${list ? `<optgroup label="Folders">${list}</optgroup>` : ''}
          ${o('__new__', 'New folder…')}
        </select>
      </label>
      ${fsel === '__new__' ? `<input class="vtmc-input" name="newFolder" data-opt type="text" placeholder="Folder name, or Parent / Child" value="${esc(this.newFolderName ?? '')}">` : ''}
      <span class="sc-hint">${hasGuess && fsel === '__guess__' ? 'Picked from the search words, like Fremont → Downtown &amp; Fremont Street. ' : ''}Make subfolders in Mind's Theater's Scenes tab.</span>
    </div>`
  }

  #html () {
    this.#loadAiModels()
    if (this.state.health?.ok && this.#orReady() && this.#onOpenRouter()) this.#bumpModel()
    const s = this.state
    const h = s.health
    const forgeOn = !!game.modules.get(FORGE_ID)?.api?.isConfigured?.()
    const off = String(this.opts.sourcesOff || '').split(',')
    const on = id => !off.includes(id)
    const searching = !!s.progress
    const status = !h
      ? '<span class="sc-pill">checking helper…</span>'
      : h.ok
        ? `<span class="sc-pill ok">helper online</span>${this.#orReady() ? `<span class="sc-pill ok" title="Generate and Restyle can use it (pay per picture)">${esc(this.#serviceName())} ready</span>` : ''}${h.higgsfield ? `<span class="sc-pill ${h.higgsfieldSignedIn ? 'ok' : 'warn'}">Higgsfield ${h.credits != null ? esc(h.credits) + ' credits' : (h.higgsfieldSignedIn ? 'ready' : 'signed out')}</span>` : '<span class="sc-pill warn">no Higgsfield CLI</span>'}`
        : `<span class="sc-pill bad">helper offline</span><span class="sc-hint">Run <code>modules/${MODULE_ID}/helper/Start Scene Scout.bat</code>, then <a data-action="refresh">check again</a>.</span>`
    const pct = s.progress?.total ? Math.round(100 * s.progress.done / s.progress.total) : 0
    const busyText = s.progress
      ? (s.progress.total ? `Scoring pictures as they come in: ${s.progress.done} of ${s.progress.total}` : s.busy || 'Asking the photo sources…')
      : s.busy
    const busy = busyText
      ? `<div class="sc-busy" data-block="busy"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(busyText)}${searching ? ` <a class="sc-stop" data-action="stop">stop</a>` : ''}${s.progress?.total ? `<span class="sc-meter"><span style="width:${pct}%"></span></span>` : ''}</div>`
      : '<div class="sc-busy" data-block="busy" hidden></div>'
    const opt = (val, cur, label) => `<option value="${val}" ${val === cur ? 'selected' : ''}>${label}</option>`
    const recent = (setting('recent') ?? []).filter(q => q && q.toLowerCase() !== s.scenario.trim().toLowerCase()).slice(0, 8)
    const ticked = Object.keys(s.ticked).filter(id => this.#find(id))
    const mtList = !!theaterApi()?.setList

    const cards = s.candidates.map(c => this.#card(c)).join('')
    const empty = !s.candidates.length && !busyText
      ? '<div class="sc-empty">Describe a place and a time, like <em>Fremont Street at 3 AM</em> or <em>an abandoned motel off Boulder Highway</em>. Scout looks for wide night photos first; if nothing fits, generate one.</div>'
      : ''
    const qline = this.queueRun.running ? queueLine(this.queueRun) : ''
    const batch = ticked.length || qline
      ? `<div class="sc-batch" data-block="batch">
          ${qline ? `<span class="sc-qline"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(qline)} <span class="sc-hint">Keep searching; this runs on its own.</span></span>` : ''}
          ${ticked.length ? `<span class="sc-batch-n"><i class="fa-solid fa-square-check"></i> <b>${ticked.length} ticked</b></span>
          <button class="vtmc-btn vtmc-btn--primary" data-action="saveTicked"><i class="fa-solid fa-floppy-disk"></i> Save all ${ticked.length}</button>
          ${mtList ? `<label class="sc-inline"><input type="checkbox" name="batchTonight" ${s.batchTonight ? 'checked' : ''}> and add them to Tonight's set list</label>` : ''}
          <a class="sc-hint-link" data-action="clearTicked">clear</a>
          ${this.opts.saveTo === 'theater' ? '<span class="sc-hint">(they go to the Library; the backdrop stays as it is)</span>' : ''}` : ''}
        </div>`
      : '<div class="sc-batch" data-block="batch" hidden></div>'

    return `
    <div class="sc-root">
      <div class="sc-status" data-block="status">${status}</div>
      <div class="sc-bar" data-block="bar">
        <input class="vtmc-input sc-scenario" name="scenario" type="text" placeholder="Fremont Street at 3 AM" value="${esc(s.scenario)}" autocomplete="off">
        <input class="vtmc-input sc-city" name="city" data-opt type="text" value="${esc(this.opts.city)}" title="City added to searches">
        <button class="vtmc-btn vtmc-btn--primary" data-action="search" ${searching || s.busy ? 'disabled' : ''}><i class="fa-solid fa-magnifying-glass"></i> Find photos</button>
        <button class="vtmc-btn" data-action="generate" ${s.busy || !this.#canGenerate() ? 'disabled' : ''} title="Make a new image (Options → Generate with picks Higgsfield or your AI service)"><i class="fa-solid fa-wand-magic-sparkles"></i> Generate</button>
      </div>
      ${this.#destHtml()}
      <div class="sc-recent" data-block="recent" ${recent.length ? '' : 'hidden'}>${recent.length ? `<span class="sc-hint">Recent:</span> ${recent.map(q => `<button type="button" class="vtmc-chip sc-rchip" data-action="recent" data-q="${esc(q)}">${esc(q)}</button>`).join('')}` : ''}</div>
      <details class="sc-gen" data-block="gen" data-open="openGen" ${s.openGen || s.genText || s.refs.length ? 'open' : ''}>
        <summary>Prompt: what you want, always include, never include <span class="sc-hint">(Generate, Night fix and Re-photograph use these; the search words if the first box is empty)</span></summary>
        ${this.#vibesHtml()}
        <div class="sc-prompt3">
        <label class="sc-pbox sc-want"><span><i class="fa-solid fa-camera"></i> What you want <em>this picture: as long as you like</em></span>
        <textarea class="vtmc-input sc-gentext" name="genText" rows="5" placeholder="e.g. The public lobby of a run-down LVMPD substation off East Charleston at 3 AM: scuffed linoleum, a bulletproof glass intake window with a pass-through tray, a row of bolted plastic chairs, a flickering fluorescent tube, a vending machine glowing in the corner, wanted posters on a corkboard, rain on the glass doors…">${esc(s.genText)}</textarea></label>
        <label class="sc-pbox"><span><i class="fa-solid fa-circle-check"></i> Always include <em>house style, saved for the world, added to every generation</em></span>
          <textarea class="vtmc-input" name="houseStyle" data-opt rows="5">${esc(this.opts.houseStyle || h?.defaultStyle || '')}</textarea>
          <a class="sc-hint-link" data-action="resetStyle">Reset to the default style</a>
        </label>
        <label class="sc-pbox sc-avoid"><span><i class="fa-solid fa-ban"></i> Never include <em>saved for the world; commas or one per line. Web photos that mention these sink to the bottom.</em></span>
          <textarea class="vtmc-input" name="avoid" data-opt rows="5" placeholder="e.g. people, daytime, tourists, snow, palm trees, Christmas lights, cars in motion, text overlays">${esc(this.opts.avoid || '')}</textarea>
          ${avoidList(this.opts.avoid).length ? `<span class="sc-hint">${avoidList(this.opts.avoid).length} kept out</span>` : ''}
        </label>
        </div>
        <div class="sc-genrow">
          ${forgeOn ? `<button class="vtmc-btn vtmc-btn--ghost" data-action="expand" ${s.busy ? 'disabled' : ''} title="The Forge AI turns your search words (or this text) into a detailed location description you can edit"><i class="fa-solid fa-feather"></i> Write it out with Forge AI</button>` : ''}
          ${s.refs.length ? `<span class="sc-refs">Matching the look of: ${s.refs.map(r => `<img src="${esc(r.thumb?.startsWith('/cache/') ? helperUrl() + r.thumb : r.thumb)}" title="${esc(r.title)}">`).join('')} <a data-action="clearRefs">clear</a></span>` : '<span class="sc-hint">Tip: press the palette button on any picture you like to make new generations match its look.</span>'}
          ${(() => { const g = this.#placeGuide((s.genText || s.scenario || '').trim()); return g ? `<span class="sc-refs" title="Generate keeps this place's real buildings and layout, and your words set the time, light and mood. Turn it off under Options.">Built from a real photo: <img src="${esc(g.thumb?.startsWith('/cache/') ? helperUrl() + g.thumb : g.thumb)}"></span>` : '' })()}
        </div>
      </details>
      <details class="sc-opts" data-block="opts" data-open="openOpts" ${s.openOpts ? 'open' : ''}>
        <summary>Options</summary>
        <div class="sc-grid">
          <label>Sources
            <span class="sc-checks">
              <label><input type="checkbox" data-opt name="src-wikimedia" ${on('wikimedia') ? 'checked' : ''}> Wikimedia Commons</label>
              <label><input type="checkbox" data-opt name="src-openverse" ${on('openverse') ? 'checked' : ''}> Openverse (Flickr &amp; more)</label>
              ${[['brave', 'The whole web (Brave Search)'], ['pexels', 'Pexels'], ['unsplash', 'Unsplash'], ['flickr', 'Flickr'], ['mapillary', 'Street photos of a named place (Mapillary)']].map(([id, label]) => {
                const has = !!h?.keys?.[id]
                return `<label title="${has ? '' : `Add a free ${label} API key to the helper config to turn this on`}"><input type="checkbox" data-opt name="src-${id}" ${on(id) && has ? 'checked' : ''} ${has ? '' : 'disabled'}> ${label}${has ? '' : ' (needs key)'}</label>`
              }).join('')}
            </span>
          </label>
          <label>Upscale to 4K
            <select class="vtmc-input" name="upscale" data-opt>
              ${opt('quick', this.opts.upscale, 'Quick (on this PC, free)')}
              ${opt('higgsfield', this.opts.upscale, 'Higgsfield AI upscale (credits)')}
              ${opt('none', this.opts.upscale, 'Keep original size')}
            </select>
          </label>
          <label>Narrow photos
            <select class="vtmc-input" name="widen" data-opt>
              ${opt('crop', this.opts.widen, 'Crop to 16:9')}
              ${opt('ai', this.opts.widen, 'Widen to 16:9 with AI (credits)')}
            </select>
          </label>
          <label>Generate with
            <select class="vtmc-input" name="genModel2" data-opt>
              ${opt('nano_banana_2_1', this.opts.genModel2, 'Nano Banana 2.1, thinking (4K, ~3 credits) — best for real places')}
              ${opt('nano_banana_pro', this.opts.genModel2, 'Nano Banana Pro (4K, ~4 credits)')}
              ${opt('gpt_image_2', this.opts.genModel2, 'GPT Image 2 (4K, ~12 credits)')}
              ${opt('seedream_v5_pro', this.opts.genModel2, 'Seedream 5.0 Pro')}
              ${opt('soul_location', this.opts.genModel2, 'Soul Location (cheap, 2K, generic)')}
              <optgroup label="${esc(this.#serviceName())} (pay per picture, no credits)">
                ${opt(NB3, this.opts.genModel2, `Nano Banana 3 via ${this.#serviceName()} (newest, most real${this.#onOpenRouter() ? '; ~$0.05 at 2K, ~$0.11 at 4K' : ''})`)}
                ${opt('or:openai/gpt-image-2.6-sunburst', this.opts.genModel2, `GPT Image 2.6 Sunburst via ${this.#serviceName()} (top ranked, slow${this.#onOpenRouter() ? ', ~$0.21' : ''})`)}
                ${opt('or:openai/gpt-image-2.6-flare', this.opts.genModel2, `GPT Image 2.6 Flare via ${this.#serviceName()} (fast)`)}
                ${opt('or:google/gemini-nano-banana-2.1', this.opts.genModel2, `Nano Banana 2.1 via ${this.#serviceName()}${this.#onOpenRouter() ? ' (~$0.05 at 2K, ~$0.08 at 4K)' : ''}`)}
                ${opt('or:google/gemini-3-pro-image', this.opts.genModel2, `Nano Banana Pro via ${this.#serviceName()}${this.#onOpenRouter() ? ' ($0.13 at 2K, $0.24 at 4K)' : ''}`)}
                ${opt('or:google/gemini-3.1-flash-image', this.opts.genModel2, `Nano Banana 2 via ${this.#serviceName()}${this.#onOpenRouter() ? ' ($0.10 at 2K, $0.15 at 4K)' : ''}`)}
              </optgroup>
              ${!this.#onOpenRouter() && this.aiModels?.models?.length ? `<optgroup label="Every picture model ${esc(this.#serviceName())} lists">${this.aiModels.models.map(m => opt(`or:${m}`, this.opts.genModel2, m)).join('')}</optgroup>` : ''}
            </select>
          </label>
          <label title="AI service models only. 2K is cheaper; Save's Quick upscale takes it to 4K for free.">AI picture size
            <select class="vtmc-input" name="orSize" data-opt>
              ${opt('2K', this.opts.orSize, '2K (cheaper; Save upscales it to 4K free)')}
              ${opt('4K', this.opts.orSize, '4K')}
            </select>
          </label>
          <label title="Kept in this browser only. Leave empty to use the Forge's connection (its address and key), or the helper's config.json (openrouterKey).">Own OpenRouter key (optional)
            <input class="vtmc-input" name="orKey" data-opt type="password" autocomplete="off" placeholder="${forgeConnection()?.key ? `using the Forge's ${esc(forgeConnection().host)} key` : (h?.openrouter ? "using the helper's key" : 'sk-or-…')}" value="${esc(this.opts.orKey || '')}">
          </label>
          <label title="Free: make a Mapillary account, then Developers → Register an application, and paste its Client Token here. Scout then adds street photos taken within about 100 m of a named place it finds on the map (they are daytime; Night fix them).">Mapillary token (street photos)
            <span class="sc-keyrow"><input class="vtmc-input" name="mlyKey" type="password" autocomplete="off" placeholder="${h?.keys?.mapillary ? 'saved in the helper' : 'MLY|…'}"><button type="button" class="vtmc-btn vtmc-btn--ghost" data-action="saveMlyKey" ${h?.ok ? '' : 'disabled'}>${h?.keys?.mapillary ? 'Replace' : 'Save'}</button></span>
          </label>
          <label class="sc-inline" title="Nano Banana 2.1 only: it searches for real photos of the place before drawing it"><input type="checkbox" name="lookup" data-opt ${this.opts.lookup ? 'checked' : ''}> Look up real photos of the place first</label>
          <label class="sc-inline" title="Generate sends the best real photo of the place from your search (the named place, or a picture the AI look rated 8 or more) as a guide, so the building and street come out as they really are. Your words still set the time, light and mood."><input type="checkbox" name="placeRef" data-opt ${this.opts.placeRef ? 'checked' : ''}> Guide Generate with a real photo of the place</label>
          <label>When I press Save
            <select class="vtmc-input" name="saveTo" data-opt>
              ${theaterOn() ? opt('theater', this.opts.saveTo, "Make it Mind's Theater's backdrop (and add it to its Library)") : ''}
              ${theaterOn() ? opt('library', this.opts.saveTo, "Add it to Mind's Theater's Library only") : ''}
              ${opt('scene', this.opts.saveTo, 'Make a Foundry scene (shows in the Scenes sidebar)')}
              ${opt('file', this.opts.saveTo, 'Just save the picture')}
            </select>
          </label>
          <label title="${esc(`Before a found photo is saved, Scout checks it: under 2K wide (after the 16:9 cut), blurry, or watermarked${this.#orReady() ? '' : ' (the watermark look needs the AI service)'}. If so, it gets a Touch up first: the very same picture, sharper and cleaner, at the AI picture size. Each Touch up is one AI picture (${this.#onOpenRouter() ? 'about $0.05 at 2K' : `one picture on ${this.#serviceName()}`}); pictures that are already good, and ones an AI made, are saved as they are.`)}">Auto upgrade on Save
            <select class="vtmc-input" name="autoUpgrade" data-opt>
              ${opt('needed', this.opts.autoUpgrade, 'Small, blurry or watermarked photos')}
              ${opt('under4k', this.opts.autoUpgrade, 'Every photo under 4K')}
              ${opt('off', this.opts.autoUpgrade, 'Off (save photos as they are)')}
            </select>
          </label>
          <label class="sc-inline" title="After each search, a vision model on ${esc(this.#serviceName())} looks at every picture, marks it out of 10 for your scene, and moves the ones that aren't the place to the bottom. About a cent a search; a search you repeat today is free."><input type="checkbox" name="aiLook" data-opt ${this.opts.aiLook && this.#orReady() ? 'checked' : ''} ${this.#orReady() ? '' : 'disabled'}> AI look: check every picture against the scene</label>
          <label title="Leave empty to let Scout pick a quick, cheap model that can see (a Gemini Flash, Claude Haiku or GPT mini) from your service">AI look model
            <input class="vtmc-input" name="visionModel" data-opt type="text" placeholder="${esc(this.state.visionModelUsed ? `automatic (${this.state.visionModelUsed})` : 'automatic')}" value="${esc(this.opts.visionModel || '')}">
          </label>
          <label class="sc-inline" title="${forgeOn ? '' : 'Needs the Forge AI connection'}"><input type="checkbox" name="smartQueries" data-opt ${this.opts.smartQueries && forgeOn ? 'checked' : ''} ${forgeOn ? '' : 'disabled'}> Smarter search terms (Forge AI)</label>
          <div class="sc-folder">Saves to <code>${esc(outDir(this.opts.city))}</code></div>
        </div>
      </details>
      <div class="sc-bar sc-own" data-block="own">
        <input class="vtmc-input sc-link" name="link" type="text" placeholder="Paste a picture or a whole page's address (Ctrl+V a copied picture works too), or drag pictures onto this window" autocomplete="off">
        <button class="vtmc-btn" data-action="addLink" ${s.busy || !h?.ok ? 'disabled' : ''} title="A picture comes at the biggest size its site keeps; a page brings every big picture on it"><i class="fa-solid fa-plus"></i> Add</button>
        <a class="vtmc-btn vtmc-btn--ghost sc-sendlink" href="${esc(sendToScoutHref(helperUrl()))}" data-action="sendHelp" draggable="true" title="Drag this to your browser's bookmarks bar. Then on any web page, click the bookmark: pick the pictures and they arrive here as cards."><i class="fa-solid fa-bookmark"></i> Send to Scout</a>
        <button class="vtmc-btn vtmc-btn--ghost" data-action="openInbox" ${h?.ok ? '' : 'disabled'} title="${esc(`Pictures you save into this folder show up here as cards: ${this.inboxDir || 'Pictures\\Scout inbox'}`)}"><i class="fa-solid fa-inbox"></i></button>
      </div>
      ${busy}
      <div class="sc-queries" data-block="queries" ${s.queries.length ? '' : 'hidden'}>${s.queries.length ? `${s.place?.name ? `<span class="vtmc-chip sc-place" title="${esc(s.place.mapped ? 'Found on the map (OpenStreetMap)' : s.place.by === 'ai' ? 'Named by the AI' : 'From your words')}${s.place.aka?.length ? `. Also known as ${s.place.aka.join(', ')}` : ''}"><i class="fa-solid fa-location-dot"></i> ${esc(s.place.name)}${s.place.address ? ` · ${esc(s.place.address)}` : ''}</span> ` : ''}Searched: ${s.queries.map(q => `<span class="vtmc-chip">${esc(q)}</span>`).join(' ')}${s.errors.length ? ` <span class="sc-warn">(${esc(s.errors.join(', '))})</span>` : ''}${s.cached && !searching ? ' <span class="sc-hint">· from a search earlier today, so it was instant.</span> <a class="sc-hint-link" data-action="fresh">Search again</a>' : ''}${s.candidates.length && !searching ? ` <a class="sc-hint-link" data-action="tickAll">tick all</a>` : ''}` : ''}</div>
      ${batch}
      <div class="sc-cards vtmc-scroll" data-block="cards">${cards}${empty}</div>
    </div>`
  }

  #card (c) {
    const s = this.state
    const thumb = c.thumb?.startsWith('/cache/') ? helperUrl() + c.thumb : c.thumb
    const fallback = c.thumb?.startsWith('/cache/') ? '' : (c.full ?? '')
    const ar = (c.width && c.height) ? c.width / c.height : 16 / 9
    const boxW = ar > 16 / 9 ? (16 / 9) / ar * 100 : 100
    const boxH = ar > 16 / 9 ? 100 : ar / (16 / 9) * 100
    const f = s.focus[c.id]
    const fx = f ? f.x : (c.auto?.[0] ?? 0.5)
    const fy = f ? f.y : (c.auto?.[1] ?? 0.5)
    const left = Math.min(Math.max(fx * 100 - boxW / 2, 0), 100 - boxW)
    const top = Math.min(Math.max(fy * 100 - boxH / 2, 0), 100 - boxH)
    const tone = c.score >= 75 ? 'good' : c.score >= 50 ? 'mid' : 'low'
    const busy = s.cardBusy[c.id]
    const saved = s.saved[c.id]
    const aiChip = c.ai ? [`<span class="vtmc-chip sc-ai ${c.ai.fit >= 7 ? 'good' : c.ai.fit <= AI_REJECT ? 'bad' : ''}" title="${esc(`The AI look: ${c.ai.why || ''}`)}"><i class="fa-solid fa-eye"></i> ${esc(c.ai.fit)}/10${c.ai.fit <= AI_REJECT && c.ai.why ? ` · ${esc(c.ai.why)}` : ''}</span>`] : []
    const qChip = c.quality?.needs ? [`<span class="vtmc-chip sc-note" title="${esc(`Quality check: ${c.quality.reasons.join(', ')}${c.quality.why ? ` (${c.quality.why})` : ''}. Save touches it up first while Auto upgrade is on.`)}"><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(c.quality.reasons.map(x => x.replace(/\s*\(.*\)$/, '')).join(', '))}</span>`] : []
    const tags = [...aiChip, ...qChip, ...(c.tags ?? []).map(t => `<span class="vtmc-chip">${esc(t)}</span>`), ...(c.notes ?? []).map(t => `<span class="vtmc-chip sc-note">${esc(t)}</span>`)].join('')
    const hasHF = this.#canGenerate()
    const noGen = viaOpenRouter(this.opts.genModel2) ? `Needs the ${this.#serviceName()} connection (the Forge's AI connection)` : `Pick an ${this.#serviceName()} model under Options → Generate with (Higgsfield has no credits)`
    const revising = s.revise[c.id]
    const name = s.names[c.id] ?? (saved || this.state.scenario || c.title)
    const mtList = !!theaterApi()?.setList
    return `
 <div class="sc-card vtmc-card ${saved ? 'is-active' : ''} ${s.ticked[c.id] ? 'is-ticked' : ''} ${c.avoided || (c.ai && c.ai.fit <= AI_REJECT) ? 'is-avoided' : ''}" data-id="${esc(c.id)}">
      <div class="sc-thumb" data-action="focus" data-id="${esc(c.id)}" title="Click to move the 16:9 crop">
        <img src="${esc(thumb)}" style="aspect-ratio:${c.width && c.height ? `${c.width}/${c.height}` : '16/9'}" ${fallback ? `data-fallback="${esc(fallback)}"` : ''} loading="lazy" decoding="async" alt="">
        ${ar < 16 / 9 - 0.01 || ar > 16 / 9 + 0.01 ? `<div class="sc-crop ${f ? '' : 'auto'}" style="left:${left}%;top:${top}%;width:${boxW}%;height:${boxH}%"></div>` : ''}
        <label class="sc-tick" title="Tick to save several at once"><input type="checkbox" data-tick="${esc(c.id)}" ${s.ticked[c.id] ? 'checked' : ''}></label>
        <span class="sc-score ${tone}" title="How well it fits a VtM night (guess-weighted: dark, night sky, neon, contrast, resolution)">${esc(c.score ?? '?')}</span>
        ${busy ? `<div class="sc-cardbusy"><i class="fa-solid ${busy === 'Queued' ? 'fa-hourglass-half' : 'fa-spinner fa-spin'}"></i> ${esc(busy)}</div>` : ''}
      </div>
      <div class="sc-meta">
        <div class="sc-title" title="${esc(c.prompt || c.title)}">${esc(c.title)}</div>
        <div class="sc-sub">${esc(c.source === 'openrouter' ? (c.credit || 'AI') : c.source)}${c.model ? ` · ${esc(modelName(c.model))}` : ''}${c.guide ? ' · <span title="Made from a real photo of the place">from a real photo</span>' : ''} · ${esc(c.width)}×${esc(c.height)}${c.license ? ' · ' + esc(c.license) : ''}${c.page ? ` · <a href="${esc(c.page)}" target="_blank" rel="noopener">page</a>` : ''}</div>
        <div class="sc-tags">${tags}</div>
        <div class="sc-actions">
          <input class="vtmc-input sc-name" type="text" data-name-for="${esc(c.id)}" value="${esc(name)}" title="Scene name">
          <button class="vtmc-btn vtmc-btn--primary" data-action="save" data-id="${esc(c.id)}" ${busy ? 'disabled' : ''}><i class="fa-solid fa-floppy-disk"></i> ${saved ? 'Save again' : 'Save'}</button>
          ${mtList ? `<button class="vtmc-btn vtmc-btn--ghost" data-action="saveTonight" data-id="${esc(c.id)}" ${busy ? 'disabled' : ''} title="Save it to the Library and add it to Tonight's set list (the backdrop stays as it is)"><i class="fa-solid fa-list-ol"></i></button>` : ''}
          <button class="vtmc-btn sc-fixup" data-action="fixup" data-id="${esc(c.id)}" ${busy || !hasHF ? 'disabled' : ''} title="${esc(hasHF ? 'Night fix: the same picture relit as deep night (made 16:9 if needed), sharper; walls, windows and doors stay as they are. Your Always include style sets the colour and mood only. Makes a new card; the original stays.' : noGen)}"><i class="fa-solid fa-moon"></i> Night fix</button>
          <button class="vtmc-btn" data-action="touchup" data-id="${esc(c.id)}" ${busy || !hasHF ? 'disabled' : ''} title="${esc(hasHF ? 'Touch up: the very same picture, sharper and cleaner, keeping its look, framing and light. With words in the Revise box, it makes that small change too.' : noGen)}"><i class="fa-solid fa-wand-magic-sparkles"></i> Touch up</button>
          <button class="vtmc-btn ${revising != null ? 'is-on' : ''}" data-action="revise" data-id="${esc(c.id)}" ${busy || !hasHF ? 'disabled' : ''} title="${esc(hasHF ? 'Change one thing in this picture (add rain, take out the cars, more neon) and keep the rest' : noGen)}"><i class="fa-solid fa-pen-to-square"></i> Revise</button>
          <button class="vtmc-btn vtmc-btn--ghost" data-action="restyle" data-id="${esc(c.id)}" ${busy || !hasHF ? 'disabled' : ''} title="${esc(hasHF ? 'Re-photograph this place from scratch with your description and house style' : noGen)}"><i class="fa-solid fa-camera-rotate"></i></button>
          <button class="vtmc-btn ${s.refs.some(r => r.id === c.id) ? 'is-on' : 'vtmc-btn--ghost'}" data-action="matchLook" data-id="${esc(c.id)}" title="Make new generations match this picture's look (up to 3)"><i class="fa-solid fa-palette"></i></button>
          ${c.scene ? `<button class="vtmc-btn vtmc-btn--ghost" data-action="editPrompt" data-id="${esc(c.id)}" title="Put this picture's description back in the box to refine it"><i class="fa-solid fa-pen"></i></button>` : ''}
          ${f ? `<button class="vtmc-btn vtmc-btn--ghost" data-action="autofocus" data-id="${esc(c.id)}" title="Let Scout pick the crop again"><i class="fa-solid fa-crosshairs"></i></button>` : ''}
        </div>
        ${revising != null && hasHF ? `<div class="sc-revise">
          <input class="vtmc-input" type="text" data-revise-for="${esc(c.id)}" value="${esc(revising)}" placeholder="What to change, e.g. add rain and wet streets, take out the cars, more pink neon" ${busy ? 'disabled' : ''}>
          <button class="vtmc-btn vtmc-btn--primary" data-action="reviseGo" data-id="${esc(c.id)}" ${busy ? 'disabled' : ''} title="Make this change; the rest of the picture stays"><i class="fa-solid fa-pen-to-square"></i> Change it</button>
          <button class="vtmc-btn" data-action="touchup" data-id="${esc(c.id)}" ${busy ? 'disabled' : ''} title="Touch it up (sharper, cleaner, the same look) and make only this small change"><i class="fa-solid fa-wand-magic-sparkles"></i> Touch up</button>
        </div>` : ''}
      </div>
    </div>`
  }

  #find (id) { return this.state.candidates.find(c => c.id === id) }

  static async #onRefresh () {
    try { this.state.health = await findHelper(this.state.health ? '/health?fresh=1' : '/health') } catch (err) { this.state.health = { ok: false, error: err.message } }
    this.render()
  }

  static async #onSearch () { return this.search() }
  static async #onFresh () { return this.search({ fresh: true }) }
  static async #onRecent (event, target) {
    this.state.scenario = target.dataset.q || ''
    const box = this.element.querySelector('[name="scenario"]')
    if (box) box.value = this.state.scenario
    return this.search()
  }

  static #onStop () {
    this.searchCtl?.abort()
  }

  /**
   * Search, showing each picture as soon as it is scored (best first, the list re-sorting as they
   * come). `query` replaces the words in the box; `fresh` skips the helper's memory of today's searches.
   */
  async search ({ query, fresh = false } = {}) {
    if (this.element) this.#readForm()
    if (query != null) this.state.scenario = String(query)
    const scenario = this.state.scenario.trim()
    if (!scenario) return toast('Describe the scene first, like "Fremont Street at 3 AM".', 'warn')
    this.state.lastQuery = scenario
    this.searchCtl?.abort()
    const ctl = this.searchCtl = new AbortController()
    game.settings.set(MODULE_ID, 'recent', pushRecent(setting('recent'), scenario)).catch(() => {})
    this.state.candidates = []
    this.state.focus = {}
    this.state.names = {}
    this.state.queries = []
    this.state.place = null
    this.state.errors = []
    this.state.cached = false
    this.state.progress = { done: 0, total: 0 }
    this.state.busy = 'Asking the photo sources…'
    this.render()
    try {
      let queries = null
      if (this.opts.smartQueries) {
        this.state.busy = 'Asking the Forge AI for search terms…'; this.render()
        queries = await smarterQueries(scenario, this.opts.city).catch(err => { console.warn(MODULE_ID, err); return null })
        this.state.busy = 'Asking the photo sources…'; this.render()
      }
      if (ctl.signal.aborted) return
      await helperStream('/search', {
        query: scenario, city: this.opts.city, limit: 30, queries, stream: true, fresh, avoid: this.opts.avoid || '',
        ...(this.#orReady() ? { orBase: this.#orBase(), orKey: this.#orKey() } : {}), // 0.13.0: the AI names the place ("Spectra Paradise Motel") and its address
        sources: ALL_SOURCES.filter(id => !String(this.opts.sourcesOff || '').split(',').includes(id) && (!KEYED.includes(id) || this.state.health?.keys?.[id]))
      }, ev => {
        if (this.searchCtl !== ctl) return
        if (ev.type === 'start') {
          this.state.queries = ev.queries ?? []
          this.state.place = ev.place ?? null
          this.state.errors = ev.errors ?? []
          this.state.cached = !!ev.cached
          this.state.progress = { done: 0, total: ev.total ?? 0 }
          if (!ev.total) this.state.progress = null
        } else if (ev.type === 'card' && ev.candidate) {
          insertRanked(this.state.candidates, ev.candidate)
          if (this.state.progress) this.state.progress.done++
        } else if (ev.type === 'done') {
          this.state.errors = ev.errors ?? this.state.errors
        }
        this.#soon()
      }, ctl.signal)
      if (this.searchCtl === ctl && !this.state.candidates.length) toast('No wide photos found. Try other words, or Generate.', 'warn')
    } catch (err) {
      if (err.name !== 'AbortError') toast(err.message, 'danger')
    }
    if (this.searchCtl !== ctl) return
    this.searchCtl = null
    this.state.busy = ''
    this.state.progress = null
    this.render()
    if (this.opts.aiLook && this.#orReady() && this.state.candidates.length) await this.#aiLook(scenario)
  }

  /** 0.11.0: a vision model looks at the results and marks each out of 10 for the scene; the list re-sorts by it. */
  async #aiLook (scene) {
    const list = this.state.candidates.filter(c => c.thumb && c.source !== 'openrouter' && c.source !== 'higgsfield' && !c.ai)
    if (!list.length) return
    const ctl = this.searchCtl
    this.state.busy = `The AI is looking at ${list.length} picture${list.length === 1 ? '' : 's'}…`
    this.render()
    try {
      const r = await helper('/vision', {
        orBase: this.#orBase(), orKey: this.#orKey(), model: this.opts.visionModel || '', scene, place: this.state.place || null,
        candidates: list.map(c => ({ id: c.id, thumb: c.thumb }))
      }, { timeout: 180000 })
      if (this.searchCtl !== ctl || this.state.lastQuery !== scene) return // a new search started meanwhile
      this.state.visionModelUsed = r.model
      for (const c of this.state.candidates) if (r.ratings?.[c.id]) c.ai = r.ratings[c.id]
      this.state.candidates.sort(rankCompare)
      const line = aiSummary(r.ratings)
      if (line) toast(`${line}${r.cost ? ` ($${Number(r.cost).toFixed(3)})` : ''}`)
      if (r.errors?.length) toast(`AI look: ${r.errors[0]}`, 'warn')
    } catch (err) {
      toast(`AI look: ${err.message}`, 'warn')
    }
    if (this.state.busy.startsWith('The AI is looking')) this.state.busy = ''
    this.render()
  }

  #genBody () {
    return {
      city: this.opts.city,
      model: this.opts.genModel2,
      ...(viaOpenRouter(this.opts.genModel2) ? { orKey: this.#orKey(), orBase: this.#orBase(), orSize: this.opts.orSize || '2K' } : {}),
      style: this.opts.houseStyle || this.state.health?.defaultStyle || null,
      avoid: this.opts.avoid || '',
      lookup: !!this.opts.lookup,
      refs: this.state.refs.map(r => ({ full: r.full })),
      title: this.state.scenario.trim()
    }
  }

  /** Where pictures go and with which key: this browser's own OpenRouter key, else the Forge's connection (the helper falls back to its config.json). */
  #orKey () { return (this.opts.orKey || '').trim() || forgeConnection()?.key || '' }
  #orBase () { return (this.opts.orKey || '').trim() ? OPENROUTER : (forgeConnection()?.base || '') }
  #onOpenRouter () { const b = this.#orBase(); return !b ? !!this.state.health?.openrouter || !forgeConnection() : /openrouter\.ai/i.test(b) }
  #serviceName () { return (this.opts.orKey || '').trim() || !forgeConnection() ? (this.state.health?.aiService || 'OpenRouter') : forgeConnection().host }
  #orReady () { return !!(this.#orKey() || this.#orBase() || this.state.health?.openrouter) }
  /** The proxy's picture models, for Options (asked once). */
  #loadAiModels () {
    if (this.aiModels !== undefined || this.#onOpenRouter() || !this.#orBase() || !this.state.health?.ok) return
    this.aiModels = null
    helper('/aimodels', { orBase: this.#orBase(), orKey: this.#orKey() }, { timeout: 30000 })
      .then(r => { this.aiModels = r; this.#bumpModel(); this.render() })
      .catch(err => { console.warn(MODULE_ID, 'AI service models', err); this.aiModels = { models: [] } })
  }
  /** 0.18.0: move to Nano Banana 3 once, when the service has it (OpenRouter does; a proxy only if its list shows it). */
  #bumpModel () {
    if (setting('modelBumped') || this.opts.genModel2 === NB3) return
    const listed = this.#onOpenRouter() || (this.aiModels?.models ?? []).some(m => /nano-?banana-?3/i.test(m))
    if (!listed) return
    this.opts.genModel2 = NB3
    game.settings.set(MODULE_ID, 'genModel2', NB3).catch(err => console.warn(MODULE_ID, err))
    game.settings.set(MODULE_ID, 'modelBumped', true).catch(err => console.warn(MODULE_ID, err))
    toast(`Scene Scout now makes pictures with Nano Banana 3 on ${this.#serviceName()}. Change it under Options → Generate with.`)
  }

  /** 0.18.0: a real photo of the place to guide Generate: a search result of the named place when the description names it,
   * else the web photo the AI look liked best when the description is the search itself. Null when there is none. */
  #placeGuide (text) {
    if (!setting('placeRef') || this.state.refs.length >= 3) return null
    const web = this.state.candidates.filter(c => !['openrouter', 'higgsfield'].includes(c.source) && c.full && !c.avoided && !this.state.refs.some(r => r.full === c.full))
    const t = String(text || '').toLowerCase()
    const name = String(this.state.place?.name || '').toLowerCase()
    const best = list => list.sort((a, b) => (b.ai?.fit ?? 5) - (a.ai?.fit ?? 5) || (b.score ?? 0) - (a.score ?? 0))[0] || null
    if (name && t.includes(name)) {
      const hit = best(web.filter(c => (c.place ?? 0) >= 1 && (c.ai?.fit ?? 5) > AI_REJECT))
      if (hit) return hit
    }
    const q = String(this.state.lastQuery || this.state.scenario || '').trim().toLowerCase()
    if (q && (t === q || t.startsWith(q))) return best(web.filter(c => (c.ai?.fit ?? 0) >= 8))
    return null
  }

  #canGenerate () { return viaOpenRouter(this.opts.genModel2) ? this.#orReady() : !!this.state.health?.higgsfield }
  #made (candidate) {
    if (candidate?.cost != null) toast(`Made with ${candidate.credit || 'OpenRouter'} for $${Number(candidate.cost).toFixed(3)}.`)
    else if (!viaOpenRouter(this.opts.genModel2)) this.#creditsLater()
  }

  static async #onGenerate () {
    this.#readForm()
    const text = (this.state.genText || this.state.scenario).trim()
    if (!text) return toast('Describe the scene first.', 'warn')
    this.state.busy = `${viaOpenRouter(this.opts.genModel2) ? this.#serviceName() : 'Higgsfield'} is making it (about a minute)…`
    this.render()
    let made = null
    try {
      const guide = this.#placeGuide(text)
      const { candidate } = await helper('/generate', { ...this.#genBody(), mode: 'new', prompt: text, ...(guide ? { placeRef: { full: guide.full } } : {}) })
      this.state.candidates.unshift(candidate)
      ui16()?.sound?.('success')
      this.#made(candidate)
      made = candidate
    } catch (err) { toast(err.message, 'danger'); this.lastError = err.message }
    this.state.busy = ''
    this.render()
    return made // 0.17.1: other modules get the picture back
  }

  /** 0.17.0: another module (the Co-Storyteller) asks for a picture of a place. Fills the
   * "What you want" box with the description and runs Generate; the result lands in the
   * list like any other, so the GM still picks it and saves or sets it as the scene. */
  async generateFor ({ prompt = '', title = '' } = {}) {
    const text = String(prompt ?? '').trim()
    if (!text) return toast('Describe the scene first.', 'warn')
    if (title) this.state.scenario = String(title)
    this.state.genText = text
    this.state.openGen = true
    await this.render({ force: true })
    if (!this.#canGenerate()) throw new Error('Scout can\'t generate yet: start the Scout helper, or set Generate with in Options.')
    this.lastError = ''
    const made = await SceneScout.#onGenerate.call(this)
    if (!made) throw new Error(this.lastError || 'Scout made nothing.')
    return made
  }

  /** 0.17.1: the picture's thumbnail address, for another module's window. */
  thumbOf (c) { const t = c?.thumb || c?.full || ''; return t.startsWith('/cache/') ? helperUrl() + t : t }

  /** 0.17.1: save a picture Scout holds (by id) as the scene: Mind's Theater's backdrop when the Theater is on, else a new Foundry scene. Returns the line Scout shows. */
  async setSceneFor (id, name = '') {
    const c = this.#find(id)
    if (!c) throw new Error('Scout no longer has that picture (it forgets them when Foundry reloads). Make another.')
    if (this.jobs.some(j => j.c.id === c.id)) throw new Error('Scout is already saving that picture.')
    const res = await this.#saveOne({ c, name: (name || this.state.names[c.id] || c.title || 'Picture').trim(), focus: this.state.focus[c.id] ?? null, batch: false, tonight: false, folder: '', force: 'theater' })
    this.render()
    if (!res) throw new Error(this.lastError || 'Scout could not save it.')
    return res
  }

  /** Credits changed: ask the helper again (it keeps the count for a minute otherwise). */
  #creditsLater () {
    helper('/health?fresh=1', undefined, { timeout: 30000 }).then(h => { this.state.health = h; this.render() }).catch(() => {})
  }

  static async #onRestyle (event, target) {
    this.#readForm()
    const c = this.#find(target.dataset.id)
    if (!c) return
    this.state.cardBusy[c.id] = 'Re-photographing…'
    this.render()
    try {
      const prompt = (this.state.genText || this.state.scenario || c.title).trim()
      const body = { ...this.#genBody(), mode: 'restyle', prompt, candidate: c }
      body.refs = body.refs.filter(r => r.full !== c.full)
      const { candidate } = await helper('/generate', body)
      const i = this.state.candidates.indexOf(c)
      this.state.candidates.splice(i < 0 ? 0 : i, 0, candidate)
      this.#made(candidate)
    } catch (err) { toast(err.message, 'danger') }
    delete this.state.cardBusy[c.id]
    this.render()
  }

  /** 0.12.0: change the picture itself (Night fix or Revise); the new picture lands just before the old one. */
  async #edit (c, mode, extra = {}, label = 'Working…') {
    this.#readForm()
    this.state.cardBusy[c.id] = label
    this.render()
    let made = null
    try {
      const body = { ...this.#genBody(), mode, prompt: '', candidate: c, ...extra }
      body.refs = mode === 'fixup' ? body.refs.filter(r => r.full !== c.full) : []
      const { candidate } = await helper('/generate', body)
      if (!candidate.title || candidate.title === 'photo') candidate.title = c.title
      const i = this.state.candidates.indexOf(c)
      this.state.candidates.splice(i < 0 ? 0 : i, 0, candidate)
      if (this.state.names[c.id]) this.state.names[candidate.id] = this.state.names[c.id]
      this.#made(candidate)
      made = candidate
    } catch (err) { toast(err.message, 'danger') }
    delete this.state.cardBusy[c.id]
    this.render()
    return made
  }

  static async #onFixup (event, target) {
    const c = this.#find(target.dataset.id)
    if (c) await this.#edit(c, 'fixup', {}, 'Making it night…')
  }

  /** 0.13.0: the same picture, sharper and cleaner; with words in its Revise box, that small change too. */
  static async #onTouchup (event, target) {
    const c = this.#find(target.dataset.id)
    if (!c) return
    const change = String(this.state.revise[c.id] ?? '').trim()
    const made = await this.#edit(c, 'touchup', { change }, 'Touching it up…')
    if (made && change) {
      delete this.state.revise[c.id]
      this.state.revise[made.id] = ''
      this.render()
    }
  }

  static #onRevise (event, target) {
    const id = target.dataset.id
    if (this.state.revise[id] != null) delete this.state.revise[id]
    else this.state.revise[id] = ''
    this.render()
    if (this.state.revise[id] != null) this.element?.querySelector(`[data-revise-for="${CSS.escape(id)}"]`)?.focus()
  }

  static async #onReviseGo (event, target) {
    const c = this.#find(target?.dataset.id)
    if (!c) return
    const change = String(this.state.revise[c.id] ?? '').trim()
    if (!change) return toast('Say what to change first, like "add rain" or "take out the cars".', 'warn')
    const made = await this.#edit(c, 'revise', { change }, 'Changing it…')
    if (made) {
      delete this.state.revise[c.id]
      this.state.revise[made.id] = ''   // the new card keeps a Revise box open, to change something else
      this.render()
    }
  }

  static #onMatchLook (event, target) {
    const c = this.#find(target.dataset.id)
    if (!c) return
    const i = this.state.refs.findIndex(r => r.id === c.id)
    if (i >= 0) this.state.refs.splice(i, 1)
    else {
      if (this.state.refs.length >= 3) this.state.refs.shift()
      this.state.refs.push(c)
    }
    this.render()
  }

  static #onClearRefs () { this.state.refs = []; this.render() }

  static #onEditPrompt (event, target) {
    const c = this.#find(target.dataset.id)
    if (!c?.scene) return
    this.state.genText = c.scene
    this.state.openGen = true
    this.render()
    this.element.querySelector('[name="genText"]')?.focus()
  }

  /* ---- 0.10.0: vibes, saved pairs of Always include + Never include (world setting "vibes") ---- */

  #vibes () { const v = setting('vibes'); return Array.isArray(v) ? v.filter(x => x?.name) : [] }

  #vibesHtml () {
    const vibes = this.#vibes()
    const cur = vibes.find(v => v.name === this.state.vibe)
    const edited = cur && ((cur.always ?? '') !== (this.opts.houseStyle ?? '') || (cur.never ?? '') !== (this.opts.avoid ?? ''))
    return `<div class="sc-vibes">
      <label><i class="fa-solid fa-masks-theater"></i> Vibe
        <select class="vtmc-input" name="vibe" title="Load a saved pair of Always include + Never include">
          <option value="">${vibes.length ? '— pick a saved vibe —' : '— no saved vibes yet —'}</option>
          ${vibes.map(v => `<option value="${esc(v.name)}" ${v.name === this.state.vibe ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}
        </select>
      </label>
      ${edited ? '<span class="sc-hint sc-edited" title="The boxes differ from the saved vibe; Save vibe to keep the changes">edited</span>' : ''}
      <input class="vtmc-input sc-vibename" name="vibeName" type="text" placeholder="${cur ? 'Save under this name, or a new one' : 'Name this vibe, e.g. Gritty noir'}" value="${esc(this.state.vibeName ?? cur?.name ?? '')}">
      <button type="button" class="vtmc-btn vtmc-btn--ghost" data-action="saveVibe" title="Save the Always include and Never include boxes as this vibe (for the whole world)"><i class="fa-solid fa-floppy-disk"></i> Save vibe</button>
      ${cur ? '<button type="button" class="vtmc-btn vtmc-btn--ghost" data-action="deleteVibe" title="Delete this saved vibe (the boxes stay as they are)"><i class="fa-solid fa-trash"></i></button>' : ''}
    </div>`
  }

  /** Load a vibe into the two boxes (they are saved for the world as usual). */
  #useVibe (name) {
    this.state.vibe = name
    this.state.vibeName = undefined
    const v = this.#vibes().find(x => x.name === name)
    if (v) {
      this.opts.houseStyle = v.always ?? ''
      this.opts.avoid = v.never ?? ''
      if (game.user.isGM) {
        game.settings.set(MODULE_ID, 'houseStyle', this.opts.houseStyle).catch(err => console.warn(MODULE_ID, err))
        game.settings.set(MODULE_ID, 'avoid', this.opts.avoid).catch(err => console.warn(MODULE_ID, err))
      }
    }
    this.render()
  }

  static async #onSaveVibe () {
    this.#readForm()
    const name = String(this.state.vibeName ?? this.state.vibe ?? '').trim()
    if (!name) return toast('Give the vibe a name first.', 'warn')
    const vibes = this.#vibes().filter(v => v.name.toLowerCase() !== name.toLowerCase())
    const existed = vibes.length < this.#vibes().length
    vibes.push({ name, always: this.opts.houseStyle ?? '', never: this.opts.avoid ?? '' })
    vibes.sort((a, b) => a.name.localeCompare(b.name))
    await game.settings.set(MODULE_ID, 'vibes', vibes)
    this.state.vibe = name
    this.state.vibeName = undefined
    toast(existed ? `Vibe "${name}" updated.` : `Vibe "${name}" saved.`)
    this.render()
  }

  static async #onDeleteVibe () {
    const name = this.state.vibe
    if (!name) return
    await game.settings.set(MODULE_ID, 'vibes', this.#vibes().filter(v => v.name !== name))
    this.state.vibe = ''
    this.state.vibeName = undefined
    toast(`Vibe "${name}" deleted.`)
    this.render()
  }

  static #onResetStyle () {
    this.opts.houseStyle = ''
    game.settings.set(MODULE_ID, 'houseStyle', '')
    this.render()
  }

  static async #onExpand () {
    this.#readForm()
    const seed = (this.state.genText || this.state.scenario).trim()
    if (!seed) return toast('Type a few words about the place first.', 'warn')
    const forge = game.modules.get(FORGE_ID)?.api
    if (!forge?.isConfigured?.()) return toast('Set up the Forge AI connection first.', 'warn')
    this.state.busy = 'The Forge AI is writing the scene out…'
    this.render()
    try {
      const text = await forge.ask(
        `Write a location description for an image generator, for this scene in a Vampire: the Masquerade chronicle set in ${this.opts.city}: "${seed}".\n` +
        'One paragraph, 80 to 150 words. Describe only what a camera would see: the specific real kind of place, the architecture and materials, what is in the room or street, wear and grime, the light sources and where they fall, the time of night and weather, and the camera position. Ground it in the real city. No people. No story, no feelings, no mention of vampires.' +
        (avoidList(this.opts.avoid).length ? ` Leave out entirely: ${avoidList(this.opts.avoid).join(', ')}.` : '') +
        ' Reply with the paragraph only.',
        { withMemory: true, temperature: 0.7, timeout: 60000, area: 'scout.scene' })
      this.state.genText = String(text || '').trim()
    } catch (err) { toast(err.message, 'danger') }
    this.state.busy = ''
    this.render()
  }

  async #importImage (body, label) {
    this.state.busy = label
    this.render()
    try {
      const r = await helper('/import', body, { timeout: 180000 })
      const got = r.candidates ?? [r.candidate]
      const ids = new Set(got.map(c => c.id))
      this.state.candidates = [...got, ...this.state.candidates.filter(c => !ids.has(c.id))]
      if (r.candidates) toast(`${got.length} picture${got.length === 1 ? '' : 's'} from "${r.title || r.page}"${r.skipped ? ` (${r.skipped} small or tall ones left out)` : ''}.`)
      else if (r.candidate?.tags?.includes('full size found')) toast(`Found the full-size picture (${r.candidate.width}×${r.candidate.height}).`)
      ui16()?.sound?.('success')
    } catch (err) { toast(err.message, 'danger') }
    this.state.busy = ''
    this.render()
  }

  static async #onAddLink () {
    const el = this.element.querySelector('[name="link"]')
    const url = (el?.value || '').trim()
    if (!url) return toast('Paste a picture or page address first (right-click a picture → Copy image address, or copy the page address).', 'warn')
    await this.#importImage({ url }, 'Fetching it (a page can take a little while)…')
    if (el) el.value = ''
  }

  async #onDrop (ev) {
    ev.preventDefault()
    this.element.classList.remove('sc-dragover')
    const dt = ev.dataTransfer
    const file = [...(dt?.files ?? [])].find(f => f.type.startsWith('image/'))
    if (file) {
      const dataUrl = await new Promise((resolve, reject) => {
        const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file)
      })
      return this.#importImage({ dataUrl, name: file.name }, `Reading ${file.name}…`)
    }
    // Dragged from a web page: prefer the <img src> from the HTML, else the link
    const html = dt?.getData('text/html') || ''
    const src = html.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1]
    const url = (src && /^https?:/i.test(src) ? src : '') || (dt?.getData('text/uri-list') || dt?.getData('text/plain') || '').split('\n').find(l => /^https?:/i.test(l.trim()))?.trim()
    if (url) return this.#importImage({ url: url.replace(/&amp;/g, '&') }, 'Fetching that image…')
    toast('Could not read that. Try dragging the image itself, or paste its address.', 'warn')
  }

  /** 0.15.0: Ctrl+V a copied picture (or a picture/page address, outside the text boxes) straight into Scout. */
  async #onPaste (ev) {
    const dt = ev.clipboardData
    const file = [...(dt?.files ?? [])].find(f => f.type.startsWith('image/')) ??
      [...(dt?.items ?? [])].find(i => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile()
    if (file) {
      ev.preventDefault()
      const dataUrl = await new Promise((resolve, reject) => {
        const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file)
      })
      return this.#importImage({ dataUrl, name: file.name && file.name !== 'image.png' ? file.name : 'pasted picture' }, 'Reading the pasted picture…')
    }
    if (ev.target?.closest?.('input, textarea')) return
    const text = (dt?.getData('text/plain') || '').trim()
    if (/^https?:\/\/\S+$/i.test(text)) {
      ev.preventDefault()
      return this.#importImage({ url: text }, 'Fetching it (a page can take a little while)…')
    }
  }

  /** 0.15.0: pictures sent by the Send to Scout bookmark or saved in the Scout inbox folder arrive as cards. */
  async #pollInbox () {
    if (this._inboxBusy || !this.rendered || !this.state.health?.ok) return
    this._inboxBusy = true
    try {
      const mark = this.inboxMark ?? setting('inboxMark') ?? {}
      const r = await helper(`/inbox?after=${mark.seq ?? 0}&boot=${encodeURIComponent(mark.boot ?? '')}`, undefined, { timeout: 60000 })
      this.inboxDir = r.dir
      const fresh = inboxNew(this.state.candidates, r.candidates)
      this.inboxMark = { boot: r.boot, seq: r.seq }
      if (mark.boot !== r.boot || mark.seq !== r.seq) game.settings.set(MODULE_ID, 'inboxMark', this.inboxMark).catch(() => {})
      if (fresh.length) {
        this.state.candidates = [...fresh, ...this.state.candidates]
        const sent = fresh.filter(c => c.tags?.[0] === 'sent').length
        toast(`${fresh.length} picture${fresh.length === 1 ? '' : 's'} arrived ${sent === fresh.length ? 'from Send to Scout' : sent ? 'from Send to Scout and the inbox folder' : 'from the Scout inbox folder'}.`)
        ui16()?.sound?.('success')
        this.render()
      }
    } catch (err) {
      if (/unknown endpoint/i.test(err.message)) clearInterval(this._inboxTimer)   // an older helper: no inbox
    } finally { this._inboxBusy = false }
  }

  static #onSendHelp (event) {
    event.preventDefault()
    toast('Drag the Send to Scout button onto your browser\'s bookmarks bar (show it with Ctrl+Shift+B). On any web page, click that bookmark, tick the pictures you want and press Send: they show up here.')
  }

  static async #onOpenInbox () {
    try {
      const r = await helper('/inbox/open', {}, { timeout: 15000 })
      this.inboxDir = r.dir
      toast(`Save or drop pictures into ${r.dir}: they show up here as cards within a few seconds.`)
    } catch (err) { toast(err.message, 'danger') }
  }

  static async #onSaveMlyKey () {
    const box = this.element.querySelector('[name="mlyKey"]')
    const value = (box?.value || '').trim()
    if (!value) return toast('Paste your Mapillary Client Token first (it starts with MLY|).', 'warn')
    try {
      await helper('/setkey', { name: 'mapillaryKey', value }, { timeout: 15000 })
      if (box) box.value = ''
      toast('Mapillary token saved in the helper. Street photos are on for named places.', 'success')
      SceneScout.#onRefresh.call(this)
    } catch (err) { toast(err.message, 'danger') }
  }

  _onRender () {
    if (!this._inboxTimer) {
      this._inboxTimer = setInterval(() => this.#pollInbox(), 4000)
      setTimeout(() => this.#pollInbox(), 800)
    }
    if (this._dropBound) return
    this._dropBound = true
    this.element.addEventListener('paste', ev => this.#onPaste(ev))
    this.element.addEventListener('dragover', ev => { ev.preventDefault(); this.element.classList.add('sc-dragover') })
    this.element.addEventListener('dragleave', ev => { if (!this.element.contains(ev.relatedTarget)) this.element.classList.remove('sc-dragover') })
    this.element.addEventListener('drop', ev => this.#onDrop(ev))
  }

  _onClose (options) {
    this.searchCtl?.abort()
    clearInterval(this._inboxTimer)
    this._inboxTimer = null
    super._onClose?.(options)
  }

  static #onFocus (event, target) {
    if (event.target.closest('.sc-tick')) return
    const img = target.querySelector('img')
    if (!img) return
    const r = img.getBoundingClientRect()
    const x = Math.min(Math.max((event.clientX - r.left) / r.width, 0), 1)
    const y = Math.min(Math.max((event.clientY - r.top) / r.height, 0), 1)
    this.state.focus[target.dataset.id] = { x, y }
    this.render()
  }

  static #onAutofocus (event, target) {
    delete this.state.focus[target.dataset.id]
    this.render()
  }

  /* ---------------- saving: a queue, one picture at a time ---------------- */

  /** Put a picture in the save queue. `front` puts it next in line (a single Save); a batch goes to the back. */
  #enqueue (c, { batch = false, tonight = false, front = false } = {}) {
    if (!c || this.jobs.some(j => j.c.id === c.id)) return false
    const nameEl = this.element?.querySelector(`[data-name-for="${CSS.escape(c.id)}"]`)
    const name = (nameEl?.value || this.state.names[c.id] || this.state.scenario || c.title).trim()
    const f = this.state.focus[c.id]
    const folder = savePath(this.opts.saveFolder ?? '__guess__', { query: this.state.lastQuery || this.state.scenario, name, newName: this.newFolderName })
    const job = { c, name, focus: f ? { ...f } : null, batch, tonight, folder }
    if (!this.queueRun.running && !this.jobs.length) this.queueRun = { done: 0, total: 0, running: false }
    if (front) this.jobs.unshift(job)
    else this.jobs.push(job)
    this.state.cardBusy[c.id] = 'Queued'
    this.queueRun.total++
    return true
  }

  async #pump () {
    if (this.queueRun.running) return
    this.queueRun.running = true
    this.render()
    try {
      while (this.jobs.length) {
        const job = this.jobs.shift()
        await this.#saveOne(job)
        this.queueRun.done++
        this.render()
      }
    } finally {
      if (this.upgradeCost) toast(`Auto upgrade touched up pictures for $${this.upgradeCost.toFixed(3)} in all.`)
      this.upgradeCost = 0
      this.queueRun = { done: 0, total: 0, running: false }
      this.render()
    }
  }

  /**
   * 0.14.0 Auto upgrade: check the picture before it is saved (helper /quality: small, blurry, watermarked) and,
   * if it needs it, Touch it up first. Returns the picture to save: the touched-up one, or the same one. Any
   * failure saves the original, with a note.
   */
  async #upgraded (c, { quiet = false } = {}) {
    const aim = upgradeAim(c, this.opts.autoUpgrade ?? 'needed')
    if (!aim) return c
    const done = c.upgradedTo && this.#find(c.upgradedTo)
    if (done) return done                                     // touched up on an earlier save: no second picture
    if (!this.#canGenerate()) return c
    this.state.cardBusy[c.id] = 'Checking quality…'
    this.render()
    let q
    try {
      q = await helper('/quality', {
        candidate: c, upTo: aim, model: this.opts.visionModel || '', watermark: this.#orReady(),
        ...(this.#orReady() ? { orBase: this.#orBase(), orKey: this.#orKey() } : {})
      }, { timeout: 180000 })
    } catch (err) {
      if (/unknown endpoint/i.test(err.message)) {
        if (!this._oldHelperSaid) toast('Auto upgrade needs the new helper: close the Scene Scout helper window and start "Start Scene Scout.bat" again.', 'warn')
        this._oldHelperSaid = true
      } else console.warn(MODULE_ID, 'quality check', err)
      return c
    }
    if (q.bigger?.full) {                                     // 0.15.0: the site keeps a bigger copy: use that
      Object.assign(c, { full: q.bigger.full, width: q.bigger.width, height: q.bigger.height })
      c.tags = ['full size found', ...(c.tags ?? []).filter(t => t !== 'full size found')]
    }
    c.quality = q
    if (!q.needs) return c
    this.state.cardBusy[c.id] = upgradeLabel(q.reasons)
    this.render()
    try {
      const body = { ...this.#genBody(), mode: 'touchup', prompt: '', candidate: c, change: '', refs: [] }
      const { candidate } = await helper('/generate', body)
      if (!candidate.title || candidate.title === 'photo') candidate.title = c.title
      candidate.upgradedFrom = c.id
      const i = this.state.candidates.indexOf(c)
      this.state.candidates.splice(i < 0 ? 0 : i, 0, candidate)
      if (this.state.names[c.id]) this.state.names[candidate.id] = this.state.names[c.id]
      c.upgradedTo = candidate.id
      if (!quiet) this.#made(candidate)
      else if (candidate.cost != null) this.upgradeCost = (this.upgradeCost ?? 0) + Number(candidate.cost)
      return candidate
    } catch (err) {
      toast(`Touch up failed, saving the original: ${err.message}`, 'warn')
      return c
    }
  }

  async #saveOne ({ c: picked, name, focus, batch, tonight, folder = '', force = '' }) {
    let said = ''
    const c = await this.#upgraded(picked, { quiet: batch })
    const fixed = c !== picked
    if (fixed) delete this.state.cardBusy[picked.id]
    const willUpscale = this.opts.upscale === 'higgsfield' ? 'Upscaling with Higgsfield…' : 'Cropping and upscaling…'
    this.state.cardBusy[c.id] = (this.opts.widen === 'ai' && c.width / c.height < 16 / 9 - 0.02) ? 'Widening with AI…' : willUpscale
    this.render()
    try {
      const res = await helper('/prepare', {
        candidate: c, outDir: outDir(this.opts.city), name,
        focusX: focus?.x ?? c.auto?.[0] ?? null, focusY: focus?.y ?? c.auto?.[1] ?? null,
        upscale: this.opts.upscale, widen: this.opts.widen, format: 'webp'
      })
      let msg = `Saved ${res.path} (${res.width}×${res.height})`
      const mt = theaterApi()
      const to = saveTarget(force || this.opts.saveTo, { batch: force ? false : batch || tonight, theater: !!mt })
      let listItem = { kind: 'backdrop', src: res.path, name }
      if (to === 'theater' || to === 'library') {
        await addPicture(mt, { src: res.path, name, tags: libraryTags(this.opts.city) }, folder)
        if (to === 'theater') {
          mt.setBackground(res.path, name)
          msg = `"${name}" is Mind's Theater's backdrop now, and in its Library`
        } else msg = `"${name}" added to Mind's Theater's Library`
        if (folder && mt.folders) msg += ` (${folder})`
      } else if (to === 'scene') {
        const sf = folder ? await sceneFolderAt(folder) : null
        const scene = await makeScene({ name, path: res.path, folder: sf })
        msg = `Scene "${scene.name}" made from ${res.path.split('/').pop()}${folder ? ` in ${folder}` : ''}`
        listItem = { kind: 'scene', sceneId: scene.id, src: res.path, name: scene.name }
        if (force) { await scene.activate(); msg += ', and everyone is on it now' }
      }
      if (this.opts.saveFolder === '__new__' && folder) { this.opts.saveFolder = folder; this.newFolderName = ''; game.settings.set(MODULE_ID, 'saveFolder', folder).catch(() => {}) }
      if ((tonight || (batch && this.state.batchTonight)) && mt?.setList) {
        await mt.setList.add(listItem)
        msg += ", and on Tonight's set list"
      }
      this.state.saved[c.id] = name
      if (fixed) {
        this.state.saved[picked.id] = name
        msg += ` (touched up first: ${picked.quality.reasons.join(', ')})`
      }
      if (!batch) toast(msg, 'success')
      said = msg
      ui16()?.sound?.('success')
      if (this.opts.upscale === 'higgsfield' || this.opts.widen === 'ai') this.#creditsLater()
    } catch (err) { toast(`${name}: ${err.message}`, 'danger'); this.lastError = err.message }
    delete this.state.cardBusy[c.id]
    delete this.state.cardBusy[picked.id]
    delete this.state.ticked[picked.id]
    return said
  }

  static async #onSave (event, target) {
    this.#readForm()
    if (this.#enqueue(this.#find(target.dataset.id), { front: true })) this.#pump()
    else this.render()
  }

  static async #onSaveTonight (event, target) {
    this.#readForm()
    if (this.#enqueue(this.#find(target.dataset.id), { front: true, tonight: true })) this.#pump()
    else this.render()
  }

  static async #onSaveTicked () {
    this.#readForm()
    const list = Object.keys(this.state.ticked).map(id => this.#find(id)).filter(Boolean)
    let n = 0
    for (const c of list) if (this.#enqueue(c, { batch: true })) n++
    this.state.ticked = {}
    if (n) toast(`Saving ${n} picture${n === 1 ? '' : 's'} one after another. Keep searching if you like.`)
    this.#pump()
  }

  static #onClearTicked () { this.state.ticked = {}; this.render() }

  static #onTickAll () {
    for (const c of this.state.candidates) if (!this.state.saved[c.id]) this.state.ticked[c.id] = true
    this.render()
  }
}

/** A selector that finds the same input again after its block was redrawn. */
function focusSelector (el) {
  if (!el?.matches?.('input, textarea, select')) return null
  if (el.dataset.nameFor) return `[data-name-for="${CSS.escape(el.dataset.nameFor)}"]`
  if (el.dataset.reviseFor) return `[data-revise-for="${CSS.escape(el.dataset.reviseFor)}"]`
  const n = el.getAttribute('name')
  return n ? `[name="${CSS.escape(n)}"]` : null
}

/** Add a saved picture to Mind's Theater's Library with its name and tags (older Theaters take only the path). */
async function addPicture (mt, entry, folder = '') {
  if (mt.folders && mt.addPictures) return mt.addPictures([entry], { folderPath: folder || null })
  if (mt.addPictures) return mt.addPictures([entry], { folderName: 'Scene Scout' })
  return mt.addToLibrary(entry.src)
}

let app = null
/**
 * Open Scout. With `query`, those words go in the box; with `run`, the search starts at once (the
 * Scenes tab's search bar and "more like this" use this).
 */
function openScout ({ query, run = false } = {}) {
  if (!game.user.isGM) return ui.notifications.warn('Scene Scout is a GM tool.')
  app ??= new SceneScout()
  if (query != null) app.state.scenario = String(query)
  const shown = app.render({ force: true })
  if (run && query) Promise.resolve(shown).then(() => app.search({ query }))
  else app.bringToFront?.()
  return app
}

Hooks.once('init', () => {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, { config: false, ...data })
  game.settings.register(MODULE_ID, 'helperUrl', {
    name: 'Helper address', hint: 'Where the Scene Scout helper listens. Change only if you changed its port.',
    scope: 'client', config: true, type: String, default: 'http://127.0.0.1:30777'
  })
  game.settings.register(MODULE_ID, 'lockBackdrops', {
    name: 'Lock Scout scenes as backdrops',
    hint: 'Scenes made by Scene Scout fill the screen with black edges and can\'t be dragged or zoomed, like a Mind\'s Theater backdrop. Untick to move around them like a normal map.',
    scope: 'world', config: true, type: Boolean, default: true,
    onChange: () => { if (globalThis.canvas?.ready) canvas.pan({}) }
  })
  game.settings.register(MODULE_ID, 'outDir', {
    name: 'Save folder', hint: 'Inside the Foundry Data folder. Blank = worlds/<this world>/assets/scenes/<city>.',
    scope: 'world', config: true, type: String, default: ''
  })
  reg('city', { scope: 'world', type: String, default: 'Las Vegas' })
  reg('sourcesOff', { scope: 'client', type: String, default: '' })
  reg('sceneFolder', { scope: 'client', type: String, default: '' }) // before 0.8.0 (a Foundry folder id); Save into replaced it
  reg('saveFolder', { scope: 'client', type: String, default: '__guess__' })
  reg('upscale', { scope: 'client', type: String, default: 'quick' })
  reg('widen', { scope: 'client', type: String, default: 'crop' })
  reg('genModel2', { scope: 'client', type: String, default: 'nano_banana_2_1' })
  reg('lookup', { scope: 'client', type: Boolean, default: true })
  reg('orKey', { scope: 'client', type: String, default: '' }) // 0.9.0: this browser only, never in the world
  reg('orSize', { scope: 'client', type: String, default: '2K' })
  reg('aiLook', { scope: 'client', type: Boolean, default: true }) // 0.11.0
  reg('visionModel', { scope: 'client', type: String, default: '' })
  reg('autoUpgrade', { scope: 'client', type: String, default: 'needed' }) // 0.14.0: needed | under4k | off
  reg('inboxMark', { scope: 'client', type: Object, default: {} }) // 0.15.0: { boot, seq } of the last inbox picture seen
  reg('houseStyle', { scope: 'world', type: String, default: '' })
  reg('avoid', { scope: 'world', type: String, default: '' })
  reg('vibes', { scope: 'world', type: Array, default: [] }) // 0.10.0: [{ name, always, never }]
  reg('promptSet', { scope: 'world', type: Number, default: 0 }) // 0.18.0: which built-in vibe set the world has had
  reg('placeRef', { scope: 'client', type: Boolean, default: true }) // 0.18.0: send a real photo of the place with Generate
  reg('modelBumped', { scope: 'client', type: Boolean, default: false }) // 0.18.0: moved to Nano Banana 3 once
  reg('saveTo', { scope: 'client', type: String, default: 'theater' })
  reg('smartQueries', { scope: 'client', type: Boolean, default: false })
  reg('recent', { scope: 'client', type: Array, default: [] })
})

/**
 * Scenes made by Scout 0.1.0-0.1.3 lost their picture on Foundry 14 (the background went to a field
 * v14 no longer reads). Give each one back the picture Scout saved for it.
 */
async function repairScenes () {
  if (!game.user.isGM) return []
  // 0.4.0: every Scout scene is a backdrop: black edges (Foundry's default is light grey), no padding, view locked
  for (const sc of game.scenes.filter(x => x.getFlag(MODULE_ID, 'scouted') && x.getFlag(MODULE_ID, 'backdrop') === undefined)) {
    try {
      const lvl = sc.initialLevel
      if (lvl) await sc.updateEmbeddedDocuments('Level', [{ _id: lvl.id, 'background.color': '#000000' }])
      await sc.update({ padding: 0, [`flags.${MODULE_ID}.backdrop`]: true })
    } catch (err) { console.warn(MODULE_ID, 'backdrop setup failed for', sc.name, err) }
  }
  const broken = game.scenes.filter(sc => sc.getFlag(MODULE_ID, 'scouted') && !sc.initialLevel?.background?.src)
  if (!broken.length) return []
  const dir = outDir()
  let files = []
  try {
    const FP = foundry.applications.apps.FilePicker.implementation
    files = (await FP.browse('data', dir)).files ?? []
  } catch (err) { console.warn(MODULE_ID, 'repair: cannot list', dir, err) }
  const fixed = []
  for (const sc of broken) {
    let src = sc.getFlag(MODULE_ID, 'src')
    if (!src) {
      const base = `${dir}/${slug(sc.name)}`
      const matches = files.filter(f => {
        const stem = decodeURIComponent(f).replace(/\.[a-z0-9]+$/i, '')
        if (!/\.(webp|jpe?g|png)$/i.test(f)) return false
        return stem === base || (stem.startsWith(base + '-') && /^\d+$/.test(stem.slice(base.length + 1)))
      })
      src = matches.sort().pop()
    }
    if (!src) continue
    const levelId = sc.initialLevel?.id ?? Scene.metadata?.defaultLevelId ?? 'defaultLevel0000'
    try {
      if (sc.levels?.get?.(levelId)) await sc.updateEmbeddedDocuments('Level', [{ _id: levelId, 'background.src': src }])
      else await sc.update({ levels: [{ _id: levelId, name: 'Ground', background: { src } }], initialLevel: levelId })
      await sc.setFlag(MODULE_ID, 'src', src)
      try { const t = await sc.createThumbnail(); if (t?.thumb) await sc.update({ thumb: t.thumb }) } catch (e) {}
      fixed.push(sc.name)
    } catch (err) { console.warn(MODULE_ID, 'repair failed for', sc.name, err) }
  }
  if (fixed.length) toast(`Gave ${fixed.length} Scout scene${fixed.length > 1 ? 's' : ''} back their picture: ${fixed.join(', ')}`, 'success')
  return fixed
}

/**
 * A Scout scene is a backdrop, not a map: the picture always fills the screen (no grey edges) and the
 * view can't be dragged or zoomed. Every pan, zoom and resize in Foundry goes through
 * Canvas#_constrainView, so that is where the view is pinned. Untick "Lock Scout scenes as backdrops"
 * in the module settings to move around them like a normal map.
 */
const isBackdrop = scene => !!scene?.getFlag?.(MODULE_ID, 'backdrop') && game.settings.get(MODULE_ID, 'lockBackdrops')
function coverView () {
  const r = canvas.dimensions?.sceneRect
  if (!r) return null
  const scale = Math.max(window.innerWidth / r.width, window.innerHeight / r.height)
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, scale }
}
Hooks.once('canvasInit', () => {
  const proto = foundry.canvas?.Canvas?.prototype ?? Object.getPrototypeOf(canvas)
  if (!proto?._constrainView || proto._scoutWrapped) return
  const original = proto._constrainView
  proto._constrainView = function (view) {
    if (isBackdrop(this.scene)) { const v = coverView(); if (v) return v }
    return original.call(this, view)
  }
  proto._scoutWrapped = true
})
Hooks.on('canvasReady', () => { if (isBackdrop(canvas.scene)) canvas.pan({}) })
window.addEventListener('resize', () => { if (globalThis.canvas?.ready && isBackdrop(canvas.scene)) canvas.pan({}) })

Hooks.once('ready', () => {
  game.modules.get(MODULE_ID).api = {
    open: openScout,
    /** Open Scout and search for these words at once. */
    search: (query) => openScout({ query, run: true }),
    /** 0.17.0: open Scout and generate a picture from this description ({ prompt, title }). */
    generate: (args = {}) => { const a = openScout(); return Promise.resolve(a?.generateFor?.(args)) },
    /** 0.17.1: a picture's thumbnail address, and saving it as the scene (Theater backdrop, else a Foundry scene). */
    thumbOf: (c) => (app ?? new SceneScout()).thumbOf(c),
    setScene: (id, name) => { app ??= new SceneScout(); return app.setSceneFor(id, name) },
    app: () => app,
    repairScenes
  }
  if (game.user.isGM) setTimeout(() => repairScenes().catch(err => console.warn(MODULE_ID, err)), 3000)
  if (game.user.isGM) upgradePrompts().catch(err => console.warn(MODULE_ID, 'vibe upgrade failed', err))
})

/** 0.18.0: once per world, the short camera-first vibes replace the long ones (kept as "Old · <name>"), and the boxes take the new version of the vibe they held. */
async function upgradePrompts () {
  if ((Number(game.settings.get(MODULE_ID, 'promptSet')) || 0) >= PROMPT_SET) return
  const r = upgradeVibes(game.settings.get(MODULE_ID, 'vibes'), game.settings.get(MODULE_ID, 'houseStyle'), game.settings.get(MODULE_ID, 'avoid'))
  await game.settings.set(MODULE_ID, 'vibes', r.vibes)
  await game.settings.set(MODULE_ID, 'houseStyle', r.houseStyle)
  await game.settings.set(MODULE_ID, 'avoid', r.avoid)
  await game.settings.set(MODULE_ID, 'promptSet', PROMPT_SET)
  if (app) { app.opts.houseStyle = r.houseStyle; app.opts.avoid = r.avoid; app.state.vibe = r.vibe; if (app.rendered) app.render() }
  ui.notifications.info(`Scene Scout: new camera-style vibes are in (now using "${r.vibe}"). Your old ones are kept as "Old · …" in the vibe list.`)
}

// Scene Scout's button sits in its own row under the Scenes tab header. Foundry's own Create Scene /
// Create Folder buttons are left exactly as they are.
Hooks.on('renderSceneDirectory', (dir, html) => {
  if (!game.user.isGM) return
  const root = html instanceof HTMLElement ? html : html?.[0]
  if (!root || root.querySelector('.vtm-scout-row')) return
  const header = root.querySelector('.directory-header')
  if (!header) return
  const row = document.createElement('div')
  row.className = 'vtm-scout-row'
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'vtm-scout-open'
  btn.innerHTML = '<i class="fa-solid fa-binoculars"></i> Find a backdrop (Scene Scout)'
  btn.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); openScout() })
  row.append(btn)
  header.after(row)
})
