/**
 * VtM Chronicle Suite — Scene Scout
 *
 * Find a backdrop for a place and time, judge it for a VtM night, crop it to
 * 16:9, upscale to 4K, and make it a scene. The heavy lifting (web search,
 * image work, Higgsfield) happens in the local helper (helper/scout_server.py),
 * because a browser page can't do it.
 */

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
function helperUrl () { return (setting('helperUrl') || 'http://127.0.0.1:30777').replace(/\/+$/, '') }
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

/** Optional: let the Forge's AI turn a scenario into better photo-search terms. */
async function smarterQueries (scenario, city) {
  const forge = game.modules.get(FORGE_ID)
  if (!forge?.active || !forge.api?.isConfigured?.()) return null
  const reply = await forge.api.ask(
    `Scenario for a Vampire: the Masquerade scene backdrop in ${city}: "${scenario}".\n` +
    'Give 3 short photo-search queries (3 to 6 words each) that would find real wide photographs of this exact place at night on Wikimedia Commons or Flickr. Use real landmark names. Reply as JSON: {"queries":["...","...","..."]}',
    { json: true, withMemory: false, temperature: 0.3, timeout: 45000 })
  const qs = Array.isArray(reply?.queries) ? reply.queries.map(String).filter(Boolean).slice(0, 3) : []
  return qs.length ? qs : null
}

const KEYED = ['brave', 'pexels', 'unsplash', 'flickr']
const ALL_SOURCES = ['brave', 'wikimedia', 'openverse', 'pexels', 'unsplash', 'flickr']

/** Resolve the folder choice from the panel: '' = no folder, '__new__' = make one called newName, else a folder id. */
async function sceneFolder (choice, newName) {
  if (choice === '__new__') {
    const name = String(newName || '').trim()
    if (!name) return null
    const existing = game.folders.find(f => f.type === 'Scene' && f.name === name)
    return existing ?? Folder.create({ name, type: 'Scene', color: '#7a0f1c' })
  }
  return choice ? (game.folders.get(choice) ?? null) : null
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
      generate: SceneScout.#onGenerate,
      save: SceneScout.#onSave,
      restyle: SceneScout.#onRestyle,
      matchLook: SceneScout.#onMatchLook,
      clearRefs: SceneScout.#onClearRefs,
      editPrompt: SceneScout.#onEditPrompt,
      expand: SceneScout.#onExpand,
      resetStyle: SceneScout.#onResetStyle,
      refresh: SceneScout.#onRefresh,
      focus: SceneScout.#onFocus,
      autofocus: SceneScout.#onAutofocus,
      addLink: SceneScout.#onAddLink
    }
  }

  state = {
    scenario: '',
    busy: '',            // global busy text
    cardBusy: {},        // id -> text
    candidates: [],
    queries: [],
    errors: [],
    health: null,
    focus: {},           // id -> {x, y}
    saved: {},           // id -> scene name
    genText: '',         // the long description used by Generate / Restyle
    refs: []             // candidates marked "match this look" (max 3)
  }

  opts = Object.fromEntries(['city', 'sourcesOff', 'upscale', 'widen', 'genModel2', 'saveTo', 'smartQueries', 'sceneFolder', 'houseStyle', 'lookup'].map(k => [k, setting(k)]))

  async _prepareContext () { return {} }

  async _renderHTML () { return this.#html() }

  _replaceHTML (result, content) {
    content.innerHTML = result
    content.querySelectorAll('[data-opt]').forEach(el => el.addEventListener('change', () => {
      this.#readForm()
      if (el.name === 'sceneFolder' || el.name === 'saveTo') this.render()
    }))
    const input = content.querySelector('[name="scenario"]')
    input?.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); SceneScout.#onSearch.call(this) } })
    input?.addEventListener('input', () => { this.state.scenario = input.value })
    const gen = content.querySelector('[name="genText"]')
    gen?.addEventListener('input', () => { this.state.genText = gen.value })
    const style = content.querySelector('[name="houseStyle"]')
    style?.addEventListener('input', () => { this.opts.houseStyle = style.value })
    const link = content.querySelector('[name="link"]')
    link?.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); SceneScout.#onAddLink.call(this) } })
    content.querySelectorAll('img[data-fallback]').forEach(img => img.addEventListener('error', () => {
      if (img.dataset.fallback && img.src !== img.dataset.fallback) img.src = img.dataset.fallback
    }, { once: true }))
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
      houseStyle: v('houseStyle')?.value ?? this.opts.houseStyle,
      saveTo: v('saveTo')?.value || this.opts.saveTo,
      smartQueries: !!v('smartQueries')?.checked,
      sceneFolder: v('sceneFolder')?.value ?? this.opts.sceneFolder,
      // Remember only what the GM switched OFF, so a source turns on by itself once its key exists
      sourcesOff: ALL_SOURCES.filter(s => { const box = el.querySelector(`[name="src-${s}"]`); return box && !box.disabled && !box.checked })
    }
    sets.sourcesOff = sets.sourcesOff.join(',')
    this.newFolderName = v('newFolder')?.value ?? this.newFolderName
    for (const [k, val] of Object.entries(sets)) {
      if (this.opts[k] === val) continue
      this.opts[k] = val
      if (k !== 'city' || game.user.isGM) game.settings.set(MODULE_ID, k, val).catch(err => console.warn(MODULE_ID, err))
    }
  }

  #html () {
    const s = this.state
    const h = s.health
    const forgeOn = !!game.modules.get(FORGE_ID)?.api?.isConfigured?.()
    const off = String(this.opts.sourcesOff || '').split(',')
    const on = id => !off.includes(id)
    const folders = game.folders.filter(f => f.type === 'Scene').sort((a, b) => a.name.localeCompare(b.name))
    const fsel = this.opts.sceneFolder
    const status = !h
      ? '<span class="sc-pill">checking helper…</span>'
      : h.ok
        ? `<span class="sc-pill ok">helper online</span>${h.higgsfield ? `<span class="sc-pill ${h.higgsfieldSignedIn ? 'ok' : 'warn'}">Higgsfield ${h.credits != null ? esc(h.credits) + ' credits' : (h.higgsfieldSignedIn ? 'ready' : 'signed out')}</span>` : '<span class="sc-pill warn">no Higgsfield CLI</span>'}`
        : `<span class="sc-pill bad">helper offline</span><span class="sc-hint">Run <code>modules/${MODULE_ID}/helper/Start Scene Scout.bat</code>, then <a data-action="refresh">check again</a>.</span>`
    const busy = s.busy ? `<div class="sc-busy"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(s.busy)}</div>` : ''
    const opt = (val, cur, label) => `<option value="${val}" ${val === cur ? 'selected' : ''}>${label}</option>`

    const cards = s.candidates.map(c => this.#card(c)).join('')
    const empty = !s.candidates.length && !s.busy
      ? '<div class="sc-empty">Describe a place and a time, like <em>Fremont Street at 3 AM</em> or <em>an abandoned motel off Boulder Highway</em>. Scout looks for wide night photos first; if nothing fits, generate one.</div>'
      : ''

    return `
    <div class="sc-root">
      <div class="sc-status">${status}</div>
      <div class="sc-bar">
        <input class="vtmc-input sc-scenario" name="scenario" type="text" placeholder="Fremont Street at 3 AM" value="${esc(s.scenario)}" autocomplete="off">
        <input class="vtmc-input sc-city" name="city" data-opt type="text" value="${esc(this.opts.city)}" title="City added to searches">
        <button class="vtmc-btn vtmc-btn--primary" data-action="search" ${s.busy ? 'disabled' : ''}><i class="fa-solid fa-magnifying-glass"></i> Find photos</button>
        <button class="vtmc-btn" data-action="generate" ${s.busy || !h?.higgsfield ? 'disabled' : ''} title="Make a new image with Higgsfield"><i class="fa-solid fa-wand-magic-sparkles"></i> Generate</button>
      </div>
      <details class="sc-gen" ${s.genText || s.refs.length ? 'open' : ''}>
        <summary>Describe the scene to generate <span class="sc-hint">(optional, as long as you like; Generate and the moon button use it instead of the search words)</span></summary>
        <textarea class="vtmc-input sc-gentext" name="genText" rows="5" placeholder="e.g. The public lobby of a run-down LVMPD substation off East Charleston at 3 AM: scuffed linoleum, a bulletproof glass intake window with a pass-through tray, a row of bolted plastic chairs, a flickering fluorescent tube, a vending machine glowing in the corner, wanted posters on a corkboard, rain on the glass doors…">${esc(s.genText)}</textarea>
        <div class="sc-genrow">
          ${forgeOn ? `<button class="vtmc-btn vtmc-btn--ghost" data-action="expand" ${s.busy ? 'disabled' : ''} title="The Forge AI turns your search words (or this text) into a detailed location description you can edit"><i class="fa-solid fa-feather"></i> Write it out with Forge AI</button>` : ''}
          ${s.refs.length ? `<span class="sc-refs">Matching the look of: ${s.refs.map(r => `<img src="${esc(r.thumb?.startsWith('/cache/') ? helperUrl() + r.thumb : r.thumb)}" title="${esc(r.title)}">`).join('')} <a data-action="clearRefs">clear</a></span>` : '<span class="sc-hint">Tip: press the palette button on any picture you like to make new generations match its look.</span>'}
        </div>
      </details>
      <details class="sc-opts">
        <summary>Options</summary>
        <div class="sc-grid">
          <label>Sources
            <span class="sc-checks">
              <label><input type="checkbox" data-opt name="src-wikimedia" ${on('wikimedia') ? 'checked' : ''}> Wikimedia Commons</label>
              <label><input type="checkbox" data-opt name="src-openverse" ${on('openverse') ? 'checked' : ''}> Openverse (Flickr &amp; more)</label>
              ${[['brave', 'The whole web (Brave Search)'], ['pexels', 'Pexels'], ['unsplash', 'Unsplash'], ['flickr', 'Flickr']].map(([id, label]) => {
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
            </select>
          </label>
          <label class="sc-inline" title="Nano Banana 2.1 only: it searches for real photos of the place before drawing it"><input type="checkbox" name="lookup" data-opt ${this.opts.lookup ? 'checked' : ''}> Look up real photos of the place first</label>
          <label class="sc-style">House style (added to every generation, so scenes stay consistent)
            <textarea class="vtmc-input" name="houseStyle" data-opt rows="5">${esc(this.opts.houseStyle || h?.defaultStyle || '')}</textarea>
            <a data-action="resetStyle">Reset to the default style</a>
          </label>
          <label>When I press Save
            <select class="vtmc-input" name="saveTo" data-opt>
              ${theaterOn() ? opt('theater', this.opts.saveTo, "Make it Mind's Theater's backdrop (and add it to its Library)") : ''}
              ${theaterOn() ? opt('library', this.opts.saveTo, "Add it to Mind's Theater's Library only") : ''}
              ${opt('scene', this.opts.saveTo, 'Make a Foundry scene (shows in the Scenes sidebar)')}
              ${opt('file', this.opts.saveTo, 'Just save the picture')}
            </select>
          </label>
          ${this.opts.saveTo === 'scene' ? `<label>Put new scenes in
            <select class="vtmc-input" name="sceneFolder" data-opt>
              <option value="" ${fsel === '' ? 'selected' : ''}>No folder</option>
              ${folders.map(f => `<option value="${f.id}" ${fsel === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
              <option value="__new__" ${fsel === '__new__' ? 'selected' : ''}>New folder…</option>
            </select>
            ${fsel === '__new__' ? `<input class="vtmc-input" name="newFolder" data-opt type="text" placeholder="Folder name" value="${esc(this.newFolderName ?? '')}">` : ''}
          </label>` : ''}
          <label class="sc-inline" title="${forgeOn ? '' : 'Needs the Forge AI connection'}"><input type="checkbox" name="smartQueries" data-opt ${this.opts.smartQueries && forgeOn ? 'checked' : ''} ${forgeOn ? '' : 'disabled'}> Smarter search terms (Forge AI)</label>
          <div class="sc-folder">Saves to <code>${esc(outDir(this.opts.city))}</code></div>
        </div>
      </details>
      <div class="sc-bar sc-own">
        <input class="vtmc-input sc-link" name="link" type="text" placeholder="Paste an image address, or drag an image or file anywhere onto this window" autocomplete="off">
        <button class="vtmc-btn" data-action="addLink" ${s.busy || !h?.ok ? 'disabled' : ''}><i class="fa-solid fa-plus"></i> Add</button>
      </div>
      ${busy}
      ${s.queries.length ? `<div class="sc-queries">Searched: ${s.queries.map(q => `<span class="vtmc-chip">${esc(q)}</span>`).join(' ')}${s.errors.length ? ` <span class="sc-warn">(${esc(s.errors.join(', '))})</span>` : ''}</div>` : ''}
      <div class="sc-cards vtmc-scroll">${cards}${empty}</div>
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
    const tags = [...(c.tags ?? []).map(t => `<span class="vtmc-chip">${esc(t)}</span>`), ...(c.notes ?? []).map(t => `<span class="vtmc-chip sc-note">${esc(t)}</span>`)].join('')
    const hasHF = !!this.state.health?.higgsfield
    return `
    <div class="sc-card vtmc-card ${saved ? 'is-active' : ''}" data-id="${esc(c.id)}">
      <div class="sc-thumb" data-action="focus" data-id="${esc(c.id)}" title="Click to move the 16:9 crop">
        <img src="${esc(thumb)}" style="aspect-ratio:${c.width && c.height ? `${c.width}/${c.height}` : '16/9'}" ${fallback ? `data-fallback="${esc(fallback)}"` : ''} loading="lazy" alt="">
        ${ar < 16 / 9 - 0.01 || ar > 16 / 9 + 0.01 ? `<div class="sc-crop ${f ? '' : 'auto'}" style="left:${left}%;top:${top}%;width:${boxW}%;height:${boxH}%"></div>` : ''}
        <span class="sc-score ${tone}" title="How well it fits a VtM night (guess-weighted: dark, night sky, neon, contrast, resolution)">${esc(c.score ?? '?')}</span>
        ${busy ? `<div class="sc-cardbusy"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(busy)}</div>` : ''}
      </div>
      <div class="sc-meta">
        <div class="sc-title" title="${esc(c.prompt || c.title)}">${esc(c.title)}</div>
        <div class="sc-sub">${esc(c.source)} · ${esc(c.width)}×${esc(c.height)}${c.license ? ' · ' + esc(c.license) : ''}${c.page ? ` · <a href="${esc(c.page)}" target="_blank" rel="noopener">page</a>` : ''}</div>
        <div class="sc-tags">${tags}</div>
        <div class="sc-actions">
          <input class="vtmc-input sc-name" type="text" data-name-for="${esc(c.id)}" value="${esc(saved || this.state.scenario || c.title)}" title="Scene name">
          <button class="vtmc-btn vtmc-btn--primary" data-action="save" data-id="${esc(c.id)}" ${busy ? 'disabled' : ''}><i class="fa-solid fa-floppy-disk"></i> ${saved ? 'Save again' : 'Save'}</button>
          <button class="vtmc-btn" data-action="restyle" data-id="${esc(c.id)}" ${busy || !hasHF ? 'disabled' : ''} title="Re-photograph this place with Higgsfield using your description and house style (~3-4 credits)"><i class="fa-solid fa-moon"></i></button>
          <button class="vtmc-btn ${s.refs.some(r => r.id === c.id) ? 'is-on' : 'vtmc-btn--ghost'}" data-action="matchLook" data-id="${esc(c.id)}" title="Make new generations match this picture's look (up to 3)"><i class="fa-solid fa-palette"></i></button>
          ${c.scene ? `<button class="vtmc-btn vtmc-btn--ghost" data-action="editPrompt" data-id="${esc(c.id)}" title="Put this picture's description back in the box to refine it"><i class="fa-solid fa-pen"></i></button>` : ''}
          ${f ? `<button class="vtmc-btn vtmc-btn--ghost" data-action="autofocus" data-id="${esc(c.id)}" title="Let Scout pick the crop again"><i class="fa-solid fa-crosshairs"></i></button>` : ''}
        </div>
      </div>
    </div>`
  }

  #find (id) { return this.state.candidates.find(c => c.id === id) }

  static async #onRefresh () {
    try { this.state.health = await helper('/health', undefined, { timeout: 30000 }) } catch (err) { this.state.health = { ok: false, error: err.message } }
    this.render()
  }

  static async #onSearch () {
    this.#readForm()
    const scenario = this.state.scenario.trim()
    if (!scenario) return toast('Describe the scene first, like "Fremont Street at 3 AM".', 'warn')
    this.state.busy = 'Searching photo sources and scoring each one…'
    this.state.candidates = []
    this.state.focus = {}
    this.render()
    try {
      let queries = null
      if (this.opts.smartQueries) {
        this.state.busy = 'Asking the Forge AI for search terms…'; this.render()
        queries = await smarterQueries(scenario, this.opts.city).catch(err => { console.warn(MODULE_ID, err); return null })
        this.state.busy = 'Searching photo sources and scoring each one…'; this.render()
      }
      const res = await helper('/search', {
        query: scenario, city: this.opts.city, limit: 30, queries,
        sources: ALL_SOURCES.filter(id => !String(this.opts.sourcesOff || '').split(',').includes(id) && (!KEYED.includes(id) || this.state.health?.keys?.[id]))
      })
      this.state.candidates = res.candidates ?? []
      this.state.queries = res.queries ?? []
      this.state.errors = res.errors ?? []
      if (!this.state.candidates.length) toast('No wide photos found. Try other words, or Generate.', 'warn')
    } catch (err) { toast(err.message, 'danger') }
    this.state.busy = ''
    this.render()
  }

  #genBody () {
    return {
      city: this.opts.city,
      model: this.opts.genModel2,
      style: this.opts.houseStyle || this.state.health?.defaultStyle || null,
      lookup: !!this.opts.lookup,
      refs: this.state.refs.map(r => ({ full: r.full })),
      title: this.state.scenario.trim()
    }
  }

  static async #onGenerate () {
    this.#readForm()
    const text = (this.state.genText || this.state.scenario).trim()
    if (!text) return toast('Describe the scene first.', 'warn')
    this.state.busy = 'Higgsfield is making it (about a minute)…'
    this.render()
    try {
      const { candidate } = await helper('/generate', { ...this.#genBody(), mode: 'new', prompt: text })
      this.state.candidates.unshift(candidate)
      ui16()?.sound?.('success')
    } catch (err) { toast(err.message, 'danger') }
    this.state.busy = ''
    this.render()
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
      this.state.candidates.splice(i, 0, candidate)
    } catch (err) { toast(err.message, 'danger') }
    delete this.state.cardBusy[c.id]
    this.render()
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
    this.render()
    this.element.querySelector('[name="genText"]')?.focus()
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
        'One paragraph, 80 to 150 words. Describe only what a camera would see: the specific real kind of place, the architecture and materials, what is in the room or street, wear and grime, the light sources and where they fall, the time of night and weather, and the camera position. Ground it in the real city. No people. No story, no feelings, no mention of vampires. Reply with the paragraph only.',
        { withMemory: true, temperature: 0.7, timeout: 60000 })
      this.state.genText = String(text || '').trim()
    } catch (err) { toast(err.message, 'danger') }
    this.state.busy = ''
    this.render()
  }

  async #importImage (body, label) {
    this.state.busy = label
    this.render()
    try {
      const { candidate } = await helper('/import', body, { timeout: 120000 })
      this.state.candidates = [candidate, ...this.state.candidates.filter(c => c.id !== candidate.id)]
      ui16()?.sound?.('success')
    } catch (err) { toast(err.message, 'danger') }
    this.state.busy = ''
    this.render()
  }

  static async #onAddLink () {
    const el = this.element.querySelector('[name="link"]')
    const url = (el?.value || '').trim()
    if (!url) return toast('Paste an image address first (right-click an image → Copy image address).', 'warn')
    await this.#importImage({ url }, 'Fetching that image…')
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

  _onRender () {
    if (this._dropBound) return
    this._dropBound = true
    this.element.addEventListener('dragover', ev => { ev.preventDefault(); this.element.classList.add('sc-dragover') })
    this.element.addEventListener('dragleave', ev => { if (!this.element.contains(ev.relatedTarget)) this.element.classList.remove('sc-dragover') })
    this.element.addEventListener('drop', ev => this.#onDrop(ev))
  }

  static #onFocus (event, target) {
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

  static async #onSave (event, target) {
    this.#readForm()
    const c = this.#find(target.dataset.id)
    if (!c) return
    const nameEl = this.element.querySelector(`[data-name-for="${CSS.escape(c.id)}"]`)
    const name = (nameEl?.value || this.state.scenario || c.title).trim()
    const f = this.state.focus[c.id]
    const willUpscale = this.opts.upscale === 'higgsfield' ? 'Upscaling with Higgsfield…' : 'Cropping and upscaling…'
    this.state.cardBusy[c.id] = (this.opts.widen === 'ai' && c.width / c.height < 16 / 9 - 0.02) ? 'Widening with AI…' : willUpscale
    this.render()
    try {
      const res = await helper('/prepare', {
        candidate: c, outDir: outDir(this.opts.city), name,
        focusX: f?.x ?? c.auto?.[0] ?? null, focusY: f?.y ?? c.auto?.[1] ?? null,
        upscale: this.opts.upscale, widen: this.opts.widen, format: 'webp'
      })
      let msg = `Saved ${res.path} (${res.width}×${res.height})`
      const mt = theaterApi()
      const to = (this.opts.saveTo === 'theater' || this.opts.saveTo === 'library') && !mt ? 'scene' : this.opts.saveTo
      if (to === 'theater' || to === 'library') {
        await mt.addToLibrary(res.path)
        if (to === 'theater') {
          mt.setBackground(res.path, name)
          msg = `"${name}" is Mind's Theater's backdrop now, and in its Library`
        } else msg = `"${name}" added to Mind's Theater's Library`
      } else if (to === 'scene') {
        const folder = await sceneFolder(this.opts.sceneFolder, this.newFolderName)
        const scene = await makeScene({ name, path: res.path, folder })
        if (folder && this.opts.sceneFolder === '__new__') { this.opts.sceneFolder = folder.id; game.settings.set(MODULE_ID, 'sceneFolder', folder.id) }
        msg = `Scene "${scene.name}" made from ${res.path.split('/').pop()}`
      }
      this.state.saved[c.id] = name
      toast(msg, 'success')
      ui16()?.sound?.('success')
    } catch (err) { toast(err.message, 'danger') }
    delete this.state.cardBusy[c.id]
    this.render()
  }
}

let app = null
function openScout () {
  if (!game.user.isGM) return ui.notifications.warn('Scene Scout is a GM tool.')
  app ??= new SceneScout()
  app.render({ force: true })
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
  reg('sceneFolder', { scope: 'client', type: String, default: '' })
  reg('upscale', { scope: 'client', type: String, default: 'quick' })
  reg('widen', { scope: 'client', type: String, default: 'crop' })
  reg('genModel2', { scope: 'client', type: String, default: 'nano_banana_2_1' })
  reg('lookup', { scope: 'client', type: Boolean, default: true })
  reg('houseStyle', { scope: 'world', type: String, default: '' })
  reg('saveTo', { scope: 'client', type: String, default: 'theater' })
  reg('smartQueries', { scope: 'client', type: Boolean, default: false })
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
  game.modules.get(MODULE_ID).api = { open: openScout, app: () => app, repairScenes }
  if (game.user.isGM) setTimeout(() => repairScenes().catch(err => console.warn(MODULE_ID, err)), 3000)
})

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
