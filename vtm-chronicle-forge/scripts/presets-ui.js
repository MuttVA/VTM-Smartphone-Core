/**
 * VtM Chronicle Suite — Forge: the Instruction presets card on the Connection tab (0.46.0; per area 0.50.0)
 *
 * Presets are saved in this browser (like the rest of the connection): the
 * list, the default preset, the area table (which preset writes for which
 * part of the suite) and the house rules. The rules for what a preset does
 * are in presets.js; which preset an area gets is in preset-areas.js.
 */

import { applyPlainUpdate, PLAIN_UPDATE_VERSION } from './preset-plain-update.js'
import { applyHouseVoiceUpdate, applyPresetTweaks, HOUSE_VOICE_UPDATE_VERSION } from './house-voice-update.js'
import { MODULE_ID, activePreset, lastSent } from './ai.js'
import { SAMPLING, PRESET_EFFORTS, normalizePreset, newPreset, readPresetList, exportPreset, importPreset, presetIsEmpty, applyPreset } from './presets.js'
import { AREA_GROUPS, AREAS, resolvePreset, readAreaMap, readHouse, normalizeHouse, exportBundle, importBundle, BUNDLE_FORMAT } from './preset-areas.js'
import { addStarters, STARTERS } from './preset-starters.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

export function registerPresetSettings () {
  game.settings.register(MODULE_ID, 'presets', { scope: 'client', config: false, type: String, default: '[]' })
  // the DEFAULT preset (its key is older than areas)
  game.settings.register(MODULE_ID, 'activePreset', { scope: 'client', config: false, type: String, default: '' })
  // 0.50.0: area id -> '' | 'default' | 'none' | preset id (preset-areas.js), and the house rules
  game.settings.register(MODULE_ID, 'presetAreas', { scope: 'client', config: false, type: String, default: '{}' })
  game.settings.register(MODULE_ID, 'houseRules', { scope: 'client', config: false, type: String, default: '{}' })
  // 0.56.0: the default preset under every writing area's own (and an area's under its sub-area's)
  game.settings.register(MODULE_ID, 'presetLayer', { scope: 'client', config: false, type: Boolean, default: true })
  // 0.57.4: the plain-voice preset update, applied once per browser (preset-plain-update.js)
  game.settings.register(MODULE_ID, 'plainUpdate', { scope: 'client', config: false, type: Number, default: 0 })
  Hooks.once('ready', () => applyPlainUpdateOnce().then(() => applyHouseVoiceOnce()))
  // 0.60.0: the House Voice rewrite Poorly approved (house-voice-update.js), once per browser
  game.settings.register(MODULE_ID, 'houseVoiceUpdate', { scope: 'client', config: false, type: Number, default: 0 })
}

/** 0.60.0: the new House Voice, with the old one kept as its own preset. */
async function applyHouseVoiceOnce () {
  try {
    if (!game.user?.isGM || get('houseVoiceUpdate', 0) >= HOUSE_VOICE_UPDATE_VERSION) return
    const r = applyHouseVoiceUpdate(getPresets())
    if (r.changed === 'missing') return
    // version 2: the Tinder, Sessions and Dawn tweaks
    const t = applyPresetTweaks(r.list)
    if (t.changed.length) {
      await savePresets(t.list)
      ui.notifications.info(`Forge: lighter wording in ${t.changed.join(', ')} (jokes only when the person is funny, plain prose).`, { permanent: true })
    }
    if (r.changed === 'updated') {
      await savePresets(t.list)
      ui.notifications.info('Forge: the House Voice has the new wording. Your old version is kept as its own preset ("… (original, kept 2026-12-16)") in Forge → Connection → Instruction presets.', { permanent: true })
    } else if (r.changed === 'edited') {
      ui.notifications.warn('Forge: the House Voice update was skipped because you have edited the House Voice yourself.', { permanent: true })
    }
    await game.settings.set(MODULE_ID, 'houseVoiceUpdate', HOUSE_VOICE_UPDATE_VERSION)
  } catch (err) { console.warn(`${MODULE_ID} | House Voice update`, err) }
}

/** 0.57.4: brings the Storyteller's own presets in this browser up to the plain-voice bundle, once. */
async function applyPlainUpdateOnce () {
  try {
    if (!game.user?.isGM || get('plainUpdate', 0) >= PLAIN_UPDATE_VERSION) return
    const r = applyPlainUpdate({ list: getPresets(), house: getHouse(), map: getMap() })
    if (r.changed.length) {
      await savePresets(r.list)
      await saveHouse(r.house)
      await saveMap(r.map)
      ui.notifications.info(`Forge: plain-voice update applied to your presets (${r.changed.join(', ')}). No import needed.`, { permanent: true })
    }
    await game.settings.set(MODULE_ID, 'plainUpdate', PLAIN_UPDATE_VERSION)
  } catch (err) { console.warn(`${MODULE_ID} | plain-voice preset update`, err) }
}

const get = (k, fb) => { try { return game.settings.get(MODULE_ID, k) } catch { return fb } }
const getPresets = () => readPresetList(get('presets', '[]'))
const savePresets = list => game.settings.set(MODULE_ID, 'presets', JSON.stringify(list.map(normalizePreset)))
const getDefault = () => get('activePreset', '') || ''
const setDefault = id => game.settings.set(MODULE_ID, 'activePreset', id || '')
const getMap = () => readAreaMap(get('presetAreas', '{}'))
const saveMap = m => game.settings.set(MODULE_ID, 'presetAreas', JSON.stringify(readAreaMap(m)))
const getHouse = () => readHouse(get('houseRules', '{}'))
const saveHouse = h => game.settings.set(MODULE_ID, 'houseRules', JSON.stringify(normalizeHouse(h)))
const getLayer = () => get('presetLayer', true) !== false

/** The preset open in the editor: the one picked to edit, else the default, else the first. */
function editingId (st, list) {
  if (st.presetEdit && list.some(p => p.id === st.presetEdit)) return st.presetEdit
  const d = getDefault()
  return list.some(p => p.id === d) ? d : (list[0]?.id ?? '')
}

const field = (name, label, value, hint, rows = 5) => `<label class="vtm-forge-label">${label}</label><textarea name="${name}" rows="${rows}" placeholder="${esc(hint)}">${esc(value)}</textarea>`

function editorHtml (p, st) {
  return `<label class="vtm-forge-label">Name</label><input type="text" name="presetName" value="${esc(p.name)}">
      ${field('presetMain', 'Main prompt <span class="vtm-forge-quiet">(the house style: sent first, and repeated at the end when it is 1,500 characters or less)</span>', p.main, 'Who the model is and how it writes, e.g. "You are a veteran Vampire: the Masquerade writer. Favor grounded, sensory, character-first prose..."', 6)}
      ${field('presetThinking', 'How to think <span class="vtm-forge-quiet">(sent as reasoning rules before it answers)</span>', p.thinking, 'Steps to work through before writing, e.g. "1. Re-read the brief and list every Must. 2. Decide what the character wants tonight and over decades. 3. Cut anything generic."', 5)}
      ${field('presetAfter', 'After the task\'s instructions <span class="vtm-forge-quiet">(this preset\'s own rules, placed after them)</span>', p.after, 'Rules that should outrank the task\'s style habits.', 3)}
      ${field('presetPost', 'Post-history instructions <span class="vtm-forge-quiet">(added to the end of the newest message, where models weigh them most)</span>', p.postHistory, 'A short last reminder, e.g. "Stay grounded. No purple prose."', 2)}
      ${field('presetBanned', 'Banned words and phrases <span class="vtm-forge-quiet">(one per line; this preset only. The house rules below add their own for every area)</span>', p.banned.join('\n'), 'e.g.\na tapestry of\nshivers down her spine', 3)}
      <label class="vtm-forge-label">Thinking <span class="vtm-forge-quiet">(for a thinking model; blank = the Connection settings above)</span></label>
      <div class="vtm-forge-row">
        <label class="vtm-forge-inline">Reasoning effort <select name="presetEffort"><option value="">Connection's setting</option>${PRESET_EFFORTS.map(e => `<option value="${e}" ${p.reasoningEffort === e ? 'selected' : ''}>${e[0].toUpperCase()}${e.slice(1)}</option>`).join('')}</select></label>
        <label class="vtm-forge-inline">Thinking budget (tokens) <input type="number" name="presetBudget" min="0" step="500" value="${p.thinkingBudget || ''}" placeholder="Connection's"></label>
      </div>
      <label class="vtm-forge-label">Sampling <span class="vtm-forge-quiet">(blank = each task's own setting)</span></label>
      <div class="vtm-forge-row vtm-forge-preset-sampling">${Object.entries(SAMPLING).map(([k, s]) => `<label class="vtm-forge-inline">${s.label} <input type="number" name="preset_${k}" min="${s.min}" max="${s.max}" step="${k === 'topK' ? 1 : 0.05}" value="${p.sampling[k] ?? ''}"></label>`).join('')}</div>
      <p class="vtm-forge-hint">A temperature here replaces each task's own (they vary it: low for sorting and checking, higher for prose). Top K and the penalties aren't accepted by every service; if one is refused, the request is sent again without them.</p>
      <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="preset-save"><i class="fa-solid fa-floppy-disk"></i> Save preset</button><button type="button" data-act="preset-export"><i class="fa-solid fa-file-export"></i> Export</button><button type="button" data-act="preset-duplicate"><i class="fa-solid fa-clone"></i> Duplicate</button><button type="button" data-act="preset-delete"><i class="fa-solid fa-trash"></i> Delete</button><button type="button" data-act="preset-preview"><i class="fa-solid fa-eye"></i> ${st.presetPreview ? 'Hide what is sent' : 'Show what is sent'}</button></div>
      ${st.presetPreview ? previewHtml(p) : ''}`
}

const STAND_IN = [
  { role: 'system', content: '[The task\'s own instructions: what to write and the exact reply format, plus the Chronicle Memory]' },
  { role: 'user', content: '[The request]' }
]
const messagesText = msgs => msgs.map(m => `── ${String(m.role).toUpperCase()} ──\n${typeof m.content === 'string' ? m.content : (m.content ?? []).map(p => (p?.type === 'text' ? p.text : `[${p?.type ?? 'part'}]`)).join('\n')}`).join('\n\n')

/** 0.49.0: a preset wrapped around a stand-in request, exactly as it is sent. */
function previewHtml (p) {
  return `<p class="vtm-forge-hint">What this preset adds around a request (the bracketed lines stand for the task's own text; the house rules are added per area, see the table below):</p><pre class="vtm-forge-preset-preview">${esc(messagesText(applyPreset(STAND_IN, p)))}</pre>`
}

/** 0.50.0: the eye on an area row: the last real request from it this session, or a stand-in with its preset. */
function areaPeekHtml (id) {
  const ids = [id, ...Object.keys(AREAS).filter(k => AREAS[k].parent === id)]
  const last = ids.map(k => lastSent[k] && { k, ...lastSent[k] }).filter(Boolean).sort((a, b) => b.at - a.at)[0]
  const preset = activePreset(last?.k ?? id)
  const head = preset ? `Preset: <strong>${esc(preset.name)}</strong>.` : 'No preset: the task\'s own instructions only.'
  if (last) {
    const when = new Date(last.at).toLocaleTimeString()
    return `<div class="vtm-forge-area-peek"><p class="vtm-forge-hint">${head} The last real request from ${esc(AREAS[last.k]?.label ?? last.k)} (${esc(when)}), exactly as sent:</p><pre class="vtm-forge-preset-preview">${esc(messagesText(last.messages))}</pre></div>`
  }
  const text = preset ? messagesText(applyPreset(STAND_IN, preset)) : messagesText(STAND_IN)
  return `<div class="vtm-forge-area-peek"><p class="vtm-forge-hint">${head} Nothing sent from here yet this session, so this is a stand-in request (bracketed lines) with what wraps it:</p><pre class="vtm-forge-preset-preview">${esc(text)}</pre></div>`
}

/** One area dropdown. A sub-area's blank choice follows its area; an area's follows the default (background jobs: none). */
function areaSelect (id, map, list, defaultId) {
  const a = AREAS[id]
  const v = map[id] ?? ''
  const dName = list.find(p => p.id === defaultId)?.name
  const follow = a.parent
    ? `Same as ${AREAS[a.parent].label}`
    : a.background ? 'None (background job)' : `Default${dName ? ` (${dName})` : ' (none set)'}`
  const opts = [['', follow], ...(a.parent || a.background ? [['default', `Default${dName ? ` (${dName})` : ''}`]] : []), ...(a.background && !a.parent ? [] : [['none', 'None (no preset, no house rules)']]), ...list.map(p => [p.id, p.name])]
  return `<select data-area="${esc(id)}" title="${esc(a.label)}">${opts.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
}

/** What an area actually gets, in a few words, for the row (0.56.0: with the layers). */
function areaUses (id, map, list, defaultId, house) {
  const p = resolvePreset(id, { list, map, defaultId, house, layer: getLayer() })
  return p ? (p.layers ?? [p.name]).join(' + ') : 'nothing'
}

function areasHtml (st, list, map, defaultId, house) {
  const open = st.areaOpen ??= {}
  const row = (id, sub = false) => {
    const a = AREAS[id]
    const def = AREA_GROUPS.flatMap(g => g.areas).find(x => x.id === id)
    const subs = Object.keys(def?.subs ?? {})
    const split = subs.filter(s => map[s]).length
    return `<div class="vtm-forge-area-row${sub ? ' vtm-forge-area-sub' : ''}">
        <span class="vtm-forge-area-name">${subs.length ? `<button type="button" class="vtm-forge-area-fold" data-area-fold="${esc(id)}" title="${open[id] ? 'Hide' : 'Show'} the parts of ${esc(a.label)}"><i class="fa-solid fa-chevron-${open[id] ? 'down' : 'right'}"></i></button>` : ''}${esc(a.label)}${def?.hint ? ` <span class="vtm-forge-quiet">${esc(def.hint)}</span>` : ''}${split ? ` <span class="vtm-forge-quiet">(${split} part${split === 1 ? '' : 's'} set apart)</span>` : ''}</span>
        ${areaSelect(id, map, list, defaultId)}
        <span class="vtm-forge-area-uses vtm-forge-quiet">${esc(areaUses(id, map, list, defaultId, house))}</span>
        <button type="button" data-area-peek="${esc(id)}" title="See what is sent from here"><i class="fa-solid fa-eye${st.areaPeek === id ? '-slash' : ''}"></i></button>
      </div>
      ${st.areaPeek === id ? areaPeekHtml(id) : ''}
      ${subs.length && open[id] ? subs.map(s => row(s, true)).join('') : ''}`
  }
  return AREA_GROUPS.map(g => `<h4 class="vtm-forge-area-group">${esc(g.group)}</h4>${g.areas.map(a => row(a.id)).join('')}`).join('')
}

/** The card. */
export function presetsCard (st) {
  const list = getPresets()
  const defaultId = getDefault()
  const map = getMap()
  const house = getHouse()
  const editId = editingId(st, list)
  const p = list.find(x => x.id === editId) ?? null
  const hasStarters = STARTERS.every(s => list.some(x => x.name === s.name))
  return `<section class="vtm-forge-card vtm-forge-presets">
    <h3><i class="fa-solid fa-sliders"></i> Instruction presets</h3>
    <p class="vtm-forge-hint">Your own standing instructions for the model, like a SillyTavern preset. Each part of the suite can use its own preset (the table below), so Twitter can sound like Twitter and a sourcebook entry like a sourcebook. A preset's main prompt and rules outrank the task's own notes on voice and style; only the reply format and the chronicle's facts outrank them. The usage line after each request names the area and the preset it used. All of this is saved in this browser only: use Export all to move it.</p>

    <h4>Presets</h4>
    <div class="vtm-forge-row">
      ${list.length ? `<label class="vtm-forge-inline">Edit <select name="presetEdit">${list.map(x => `<option value="${esc(x.id)}" ${x.id === editId ? 'selected' : ''}>${esc(x.name)}${presetIsEmpty(x) ? ' (empty)' : ''}</option>`).join('')}</select></label>` : ''}
      <button type="button" data-act="preset-new"><i class="fa-solid fa-plus"></i> New</button>
      <label class="vtm-forge-filepick" title="A Forge preset, or a SillyTavern chat-completion preset (.json)"><i class="fa-solid fa-file-import"></i> Import<input type="file" name="presetFile" accept=".json,application/json"></label>
      ${hasStarters ? '' : '<button type="button" data-act="preset-starters" title="Adds the Vegas presets and points Twitter, Bleedr, Airbnb, Dead Drop, Messages and the sourcebook tabs at them, where you haven\'t chosen yet"><i class="fa-solid fa-dice"></i> Add the Vegas starter set</button>'}
    </div>
    ${p ? editorHtml(p, st) : '<p class="vtm-forge-quiet">No presets yet. Make one, import one, or add the Vegas starter set.</p>'}

    <h4>Default preset</h4>
    <div class="vtm-forge-row"><label class="vtm-forge-inline">Used by every area set to Default <select name="presetDefault"><option value="">None</option>${list.map(x => `<option value="${esc(x.id)}" ${x.id === defaultId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label></div>
    <label class="vtm-forge-inline" title="On: an area with its own preset gets the default preset underneath it (and a part with its own gets its area's preset in between), most general first. Off: only the most specific preset is sent."><input type="checkbox" name="presetLayer" ${getLayer() ? 'checked' : ''}> Layer the default under every area's own preset <span class="vtm-forge-quiet">(House Voice → Profiles → Profile Prose). Background jobs never get it.</span></label>

    <h4>House rules for everything</h4>
    <p class="vtm-forge-hint">Added on top of whichever preset an area uses (and on their own where an area has none), so shared rules live in one place. Background jobs and areas set to None skip them.</p>
    ${field('houseAfter', 'Rules', house.after, 'e.g. Adults only. Real Las Vegas places. No moralizing.', 3)}
    ${field('houseBanned', 'Banned words and phrases <span class="vtm-forge-quiet">(one per line; Create and Profile also rewrite any passage that still uses one)</span>', house.banned.join('\n'), 'e.g.\na tapestry of\ntestament to', 3)}
    <div class="vtm-forge-row"><button type="button" data-act="house-save"><i class="fa-solid fa-floppy-disk"></i> Save house rules</button></div>

    <h4>Where each preset is used</h4>
    <p class="vtm-forge-hint">One row per part of the chronicle. Open a row's arrow to give one of its parts its own preset; parts left alone follow their row. The eye shows the last real request from there, exactly as sent.</p>
    <div class="vtm-forge-areas">${areasHtml(st, list, map, defaultId, house)}</div>

    <div class="vtm-forge-row"><button type="button" data-act="presets-export-all"><i class="fa-solid fa-box-archive"></i> Export all</button><label class="vtm-forge-filepick" title="A bundle made by Export all: replaces the presets, default, house rules and area table in this browser"><i class="fa-solid fa-box-open"></i> Import all<input type="file" name="presetBundle" accept=".json,application/json"></label></div>
    ${st.presetNote ? `<p class="${st.presetOk === false ? 'vtm-forge-error' : 'vtm-forge-hint'}">${esc(st.presetNote)}</p>` : ''}
  </section>`
}

/** Wire the card. `saveConnection` keeps whatever was typed in the connection fields before a redraw. */
export function bindPresets (app, { on, val, saveConnection }) {
  const st = app.st
  const done = (note, ok = true) => { st.presetNote = note; st.presetOk = ok; return app.draw() }
  const readForm = () => {
    const sampling = {}
    for (const k of Object.keys(SAMPLING)) sampling[k] = val(`preset_${k}`)
    return { name: val('presetName'), main: val('presetMain'), thinking: val('presetThinking'), after: val('presetAfter'), postHistory: val('presetPost'), banned: val('presetBanned'), reasoningEffort: val('presetEffort'), thinkingBudget: val('presetBudget'), sampling }
  }
  // keep the open preset's edits, and the house rules as typed, before anything redraws
  const keepEdits = async () => {
    const list = getPresets()
    const id = editingId(st, list)
    if (id && val('presetName') !== undefined) {
      const i = list.findIndex(p => p.id === id)
      if (i >= 0) { list[i] = normalizePreset({ ...readForm(), id }); await savePresets(list) }
    }
    if (val('houseAfter') !== undefined) await saveHouse({ after: val('houseAfter'), banned: val('houseBanned') })
  }
  const keepAll = async () => { await saveConnection(); await keepEdits() }
  // the Connection tab's own Save also keeps the open preset's edits
  on('[data-act="save-connection"]', () => { keepEdits() })
  on('[name="presetEdit"]', async (e, n) => {
    await keepAll()
    st.presetEdit = n.value
    st.presetPreview = false
    done('')
  }, 'change')
  on('[name="presetDefault"]', async (e, n) => {
    await keepAll()
    await setDefault(n.value)
    done(n.value ? `"${getPresets().find(p => p.id === n.value)?.name}" is the default preset now.` : 'No default preset: areas set to Default send only their task\'s instructions (plus the house rules).')
  }, 'change')
  on('[name="presetLayer"]', async (e, n) => {
    await keepAll()
    await game.settings.set(MODULE_ID, 'presetLayer', !!n.checked)
    done(n.checked ? 'The default preset now goes under every area\'s own preset.' : 'Each request now gets only its most specific preset.')
  }, 'change')
  on('[data-area]', async (e, n) => {
    await keepAll()
    const map = getMap()
    if (n.value) map[n.dataset.area] = n.value
    else delete map[n.dataset.area]
    await saveMap(map)
    done('')
  }, 'change')
  on('[data-area-fold]', async (e, n) => {
    await keepAll()
    st.areaOpen ??= {}
    st.areaOpen[n.dataset.areaFold] = !st.areaOpen[n.dataset.areaFold]
    return app.draw()
  })
  on('[data-area-peek]', async (e, n) => {
    await keepAll()
    st.areaPeek = st.areaPeek === n.dataset.areaPeek ? '' : n.dataset.areaPeek
    return app.draw()
  })
  on('[data-act="house-save"]', async () => {
    await keepAll()
    done('House rules saved. They apply from the next request.')
  })
  on('[data-act="preset-new"]', async () => {
    await keepAll()
    const p = newPreset()
    await savePresets([...getPresets(), p])
    st.presetEdit = p.id
    done('New preset made. Fill it in, Save preset, then pick it for an area below (or as the default).')
  })
  on('[data-act="preset-save"]', async () => {
    await keepAll()
    done('Preset saved. It applies from the next request.')
  })
  on('[data-act="preset-preview"]', async () => {
    await keepAll()
    st.presetPreview = !st.presetPreview
    return app.draw()
  })
  on('[data-act="preset-duplicate"]', async () => {
    await keepAll()
    const src = getPresets().find(p => p.id === editingId(st, getPresets()))
    if (!src) return
    const copy = normalizePreset({ ...src, id: '', name: `${src.name} (copy)` })
    await savePresets([...getPresets(), copy])
    st.presetEdit = copy.id
    done(`Made "${copy.name}". Pick it for an area below to use it.`)
  })
  on('[data-act="preset-delete"]', async () => {
    const src = getPresets().find(p => p.id === editingId(st, getPresets()))
    if (!src) return
    const map = getMap()
    const users = Object.entries(map).filter(([, v]) => v === src.id).map(([k]) => AREAS[k]?.label ?? k)
    const isDefault = getDefault() === src.id
    const also = [isDefault ? 'it is the default preset' : '', users.length ? `${users.join(', ')} use${users.length === 1 ? 's' : ''} it` : ''].filter(Boolean).join(', and ')
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: 'Delete preset' }, content: `<p>Delete the preset "${esc(src.name)}"?${also ? ` ${esc(also[0].toUpperCase() + also.slice(1))}; ${isDefault ? 'there will be no default, and ' : ''}those areas go back to following the default.` : ''} This can't be undone (Export it first to keep a copy).</p>` }).catch(() => false)
    if (!ok) return
    await saveConnection()
    await savePresets(getPresets().filter(p => p.id !== src.id))
    for (const [k, v] of Object.entries(map)) if (v === src.id) delete map[k]
    await saveMap(map)
    if (isDefault) await setDefault('')
    st.presetEdit = ''
    done(`Deleted "${src.name}".`)
  })
  on('[data-act="preset-export"]', async () => {
    await keepEdits()
    const src = getPresets().find(p => p.id === editingId(st, getPresets()))
    if (!src) return
    saveFile(exportPreset(src), `${slug(src.name) || 'preset'}.forge-preset.json`)
  })
  on('[name="presetFile"]', async (e, n) => {
    const file = n.files?.[0]
    n.value = ''
    if (!file) return
    await keepAll()
    try {
      const json = JSON.parse(await file.text())
      if (json?.format === BUNDLE_FORMAT) return done(`${file.name} is a bundle of everything: use Import all at the bottom of this card.`, false)
      const { preset, notes } = importPreset(json, file.name)
      await savePresets([...getPresets(), preset])
      st.presetEdit = preset.id
      done(`Imported "${preset.name}". Pick it for an area below (or as the default) to use it. ${notes.join(' ')}`)
    } catch (err) {
      done(`Couldn't import ${file.name}: ${err.message}`, false)
    }
  }, 'change')
  on('[data-act="preset-starters"]', async () => {
    await keepAll()
    const r = addStarters({ list: getPresets(), defaultId: getDefault(), map: getMap(), house: getHouse() }, normalizePreset)
    await savePresets(r.list)
    await saveMap(r.map)
    await saveHouse(r.house)
    if (r.defaultId !== getDefault()) await setDefault(r.defaultId)
    done(`Added ${r.added.length ? r.added.map(n => `"${n}"`).join(', ') : 'nothing new'}. Areas you had already chosen and your default preset were left as they were; check the table below.`)
  })
  on('[data-act="presets-export-all"]', async () => {
    await keepAll()
    saveFile(exportBundle({ list: getPresets(), defaultId: getDefault(), map: getMap(), house: getHouse() }), 'forge-presets-all.json')
  })
  on('[name="presetBundle"]', async (e, n) => {
    const file = n.files?.[0]
    n.value = ''
    if (!file) return
    await saveConnection()
    try {
      const b = importBundle(JSON.parse(await file.text()))
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: 'Import all presets' }, content: `<p>Replace this browser's presets, default, house rules and area table with the ${b.list.length} preset${b.list.length === 1 ? '' : 's'} in ${esc(file.name)}? Export all first to keep what is here.</p>` }).catch(() => false)
      if (!ok) return
      await savePresets(b.list)
      await setDefault(b.defaultId)
      await saveMap(b.map)
      await saveHouse(b.house)
      st.presetEdit = ''
      done(`Imported ${b.list.length} preset${b.list.length === 1 ? '' : 's'}, the house rules and the area table from ${file.name}.`)
    } catch (err) {
      done(`Couldn't import ${file.name}: ${err.message}`, false)
    }
  }, 'change')
}

const slug = s => String(s).replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
function saveFile (obj, name) {
  const saver = foundry.utils.saveDataToFile ?? globalThis.saveDataToFile
  saver(JSON.stringify(obj, null, 2), 'application/json', name)
}
