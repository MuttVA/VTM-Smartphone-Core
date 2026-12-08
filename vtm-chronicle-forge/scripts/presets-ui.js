/**
 * VtM Chronicle Suite — Forge: the Instruction presets card on the Connection tab (0.46.0)
 *
 * Presets are saved in this browser (like the rest of the connection), as a
 * list plus the one in use. The rules for what a preset does are in presets.js.
 */

import { MODULE_ID } from './ai.js'
import { SAMPLING, PRESET_EFFORTS, normalizePreset, newPreset, readPresetList, exportPreset, importPreset, presetIsEmpty, applyPreset } from './presets.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

export function registerPresetSettings () {
  game.settings.register(MODULE_ID, 'presets', { scope: 'client', config: false, type: String, default: '[]' })
  game.settings.register(MODULE_ID, 'activePreset', { scope: 'client', config: false, type: String, default: '' })
}

const getPresets = () => { try { return readPresetList(game.settings.get(MODULE_ID, 'presets')) } catch { return [] } }
const savePresets = list => game.settings.set(MODULE_ID, 'presets', JSON.stringify(list.map(normalizePreset)))
const getActive = () => { try { return game.settings.get(MODULE_ID, 'activePreset') || '' } catch { return '' } }
const setActive = id => game.settings.set(MODULE_ID, 'activePreset', id || '')

/** The card. */
export function presetsCard (st) {
  const list = getPresets()
  const activeId = getActive()
  const p = list.find(x => x.id === activeId) ?? null
  const field = (name, label, value, hint, rows = 5) => `<label class="vtm-forge-label">${label}</label><textarea name="${name}" rows="${rows}" placeholder="${esc(hint)}">${esc(value)}</textarea>`
  const editor = p
    ? `<label class="vtm-forge-label">Name</label><input type="text" name="presetName" value="${esc(p.name)}">
      ${field('presetMain', 'Main prompt <span class="vtm-forge-quiet">(sent first, before the Forge\'s own instructions)</span>', p.main, 'Who the model is and how it writes, e.g. "You are a veteran Vampire: the Masquerade writer. Favor grounded, sensory, character-first prose..."', 6)}
      ${field('presetThinking', 'How to think <span class="vtm-forge-quiet">(sent as reasoning rules before it answers)</span>', p.thinking, 'Steps to work through before writing, e.g. "1. Re-read the brief and list every Must. 2. Decide what the character wants tonight and over decades. 3. Check each fact against the chronicle memory before using it. 4. Cut anything generic."', 6)}
      ${field('presetAfter', 'After the Forge\'s instructions <span class="vtm-forge-quiet">(extra rules placed after them)</span>', p.after, 'House rules that should outrank style habits, e.g. banned clichés, tone, what to never invent.', 4)}
      ${field('presetPost', 'Post-history instructions <span class="vtm-forge-quiet">(added to the end of the newest message, where models weigh them most)</span>', p.postHistory, 'A short last reminder, e.g. "Stay grounded. No purple prose. Follow every Must exactly."', 3)}
      ${field('presetBanned', 'Banned words and phrases <span class="vtm-forge-quiet">(one per line; sent as a rule, then checked: Create and Profile rewrite any passage that still uses one)</span>', p.banned.join('\n'), 'e.g.\na tapestry of\nshivers down her spine\nledger\nnot just X, but Y', 4)}
      <label class="vtm-forge-label">Thinking <span class="vtm-forge-quiet">(for a thinking model; blank = the Connection settings above)</span></label>
      <div class="vtm-forge-row">
        <label class="vtm-forge-inline">Reasoning effort <select name="presetEffort"><option value="">Connection's setting</option>${PRESET_EFFORTS.map(e => `<option value="${e}" ${p.reasoningEffort === e ? 'selected' : ''}>${e[0].toUpperCase()}${e.slice(1)}</option>`).join('')}</select></label>
        <label class="vtm-forge-inline">Thinking budget (tokens) <input type="number" name="presetBudget" min="0" step="500" value="${p.thinkingBudget || ''}" placeholder="Connection's"></label>
      </div>
      <p class="vtm-forge-hint">How to think shapes <em>what</em> the model reasons about; these set <em>how much</em> it reasons. "Longest reply" on the Connection tab must stay higher than the budget.</p>
      <label class="vtm-forge-label">Sampling <span class="vtm-forge-quiet">(blank = the Forge's own setting for each task)</span></label>
      <div class="vtm-forge-row vtm-forge-preset-sampling">${Object.entries(SAMPLING).map(([k, s]) => `<label class="vtm-forge-inline">${s.label} <input type="number" name="preset_${k}" min="${s.min}" max="${s.max}" step="${k === 'topK' ? 1 : 0.05}" value="${p.sampling[k] ?? ''}"></label>`).join('')}</div>
      <p class="vtm-forge-hint">A temperature here replaces the Forge's own, which it varies by task (low for sorting and checking, higher for prose). Top K and the penalties aren't accepted by every service; if one is refused, the request is sent again without them.</p>
      <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="preset-save"><i class="fa-solid fa-floppy-disk"></i> Save preset</button><button type="button" data-act="preset-export"><i class="fa-solid fa-file-export"></i> Export</button><button type="button" data-act="preset-duplicate"><i class="fa-solid fa-clone"></i> Duplicate</button><button type="button" data-act="preset-delete"><i class="fa-solid fa-trash"></i> Delete</button><button type="button" data-act="preset-preview"><i class="fa-solid fa-eye"></i> ${st.presetPreview ? 'Hide what is sent' : 'Show what is sent'}</button></div>
      ${st.presetPreview ? previewHtml(p) : ''}`
    : '<p class="vtm-forge-quiet">No preset in use: the Forge sends only its own instructions.</p>'
  return `<section class="vtm-forge-card vtm-forge-presets">
    <h3><i class="fa-solid fa-sliders"></i> Instruction presets</h3>
    <p class="vtm-forge-hint">Your own standing instructions for the model, like a SillyTavern preset: who it is, how it should think, house rules and a last reminder, plus sampling. The preset in use wraps <strong>every</strong> AI request in the suite (the Forge's SPCs, profiles, lore and sessions, the Co-Storyteller, and the phone apps that write through the Forge: Twitter, Nightcap, Airbnb, Hustle, Messages, Scout, the Night Desk). Your main prompt and house rules outrank the Forge's own notes on voice and style, and are repeated at the end of each request; only the reply format and the chronicle's facts outrank them. The usage line after each request names the preset it used. Saved in this browser only.</p>
    <div class="vtm-forge-row">
      <label class="vtm-forge-inline">Use <select name="presetActive"><option value="">None</option>${list.map(x => `<option value="${esc(x.id)}" ${x.id === activeId ? 'selected' : ''}>${esc(x.name)}${presetIsEmpty(x) ? ' (empty)' : ''}</option>`).join('')}</select></label>
      <button type="button" data-act="preset-new"><i class="fa-solid fa-plus"></i> New</button>
      <label class="vtm-forge-filepick" title="A Forge preset, or a SillyTavern chat-completion preset (.json)"><i class="fa-solid fa-file-import"></i> Import<input type="file" name="presetFile" accept=".json,application/json"></label>
    </div>
    ${editor}
    ${st.presetNote ? `<p class="${st.presetOk === false ? 'vtm-forge-error' : 'vtm-forge-hint'}">${esc(st.presetNote)}</p>` : ''}
  </section>`
}

/** 0.49.0: the preset wrapped around a stand-in request, exactly as it is sent. */
function previewHtml (p) {
  const sample = applyPreset([
    { role: 'system', content: '[The task\'s own instructions: what to write and the exact reply format, plus the Chronicle Memory]' },
    { role: 'user', content: '[The request]' }
  ], p)
  const text = sample.map(m => `── ${m.role.toUpperCase()} ──\n${typeof m.content === 'string' ? m.content : JSON.stringify(m.content)}`).join('\n\n')
  return `<p class="vtm-forge-hint">What this preset adds around a request (the bracketed lines stand for the task's own text):</p><pre class="vtm-forge-preset-preview">${esc(text)}</pre>`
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
  // keep the open preset's edits when switching or making another
  const keepEdits = async () => {
    const id = getActive()
    if (!id || val('presetName') === undefined) return
    const list = getPresets()
    const i = list.findIndex(p => p.id === id)
    if (i >= 0) { list[i] = normalizePreset({ ...readForm(), id }); await savePresets(list) }
  }
  // the Connection tab's own Save also keeps the open preset's edits
  on('[data-act="save-connection"]', () => { keepEdits() })
  on('[name="presetActive"]', async (e, n) => {
    await saveConnection()
    await keepEdits()
    await setActive(n.value)
    done(n.value ? `Using "${getPresets().find(p => p.id === n.value)?.name}" for every request.` : 'No preset: the Forge sends only its own instructions.')
  }, 'change')
  on('[data-act="preset-new"]', async () => {
    await saveConnection()
    await keepEdits()
    const p = newPreset()
    await savePresets([...getPresets(), p])
    await setActive(p.id)
    done('New preset made and in use. Fill it in and Save preset.')
  })
  on('[data-act="preset-save"]', async () => {
    await saveConnection()
    await keepEdits()
    done('Preset saved. It applies from the next request.')
  })
  on('[data-act="preset-duplicate"]', async () => {
    await saveConnection()
    await keepEdits()
    const src = getPresets().find(p => p.id === getActive())
    if (!src) return
    const copy = normalizePreset({ ...src, id: '', name: `${src.name} (copy)` })
    await savePresets([...getPresets(), copy])
    await setActive(copy.id)
    done(`Made "${copy.name}" and put it in use.`)
  })
  on('[data-act="preset-delete"]', async () => {
    const src = getPresets().find(p => p.id === getActive())
    if (!src) return
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: 'Delete preset' }, content: `<p>Delete the preset "${esc(src.name)}"? This can't be undone (Export it first to keep a copy).</p>` }).catch(() => false)
    if (!ok) return
    await saveConnection()
    await savePresets(getPresets().filter(p => p.id !== src.id))
    await setActive('')
    done(`Deleted "${src.name}". No preset is in use now.`)
  })
  on('[data-act="preset-preview"]', async () => {
    await saveConnection()
    await keepEdits()
    st.presetPreview = !st.presetPreview
    return app.draw()
  })
  on('[data-act="preset-export"]', async () => {
    await keepEdits()
    const src = getPresets().find(p => p.id === getActive())
    if (!src) return
    const saver = foundry.utils.saveDataToFile ?? globalThis.saveDataToFile
    saver(JSON.stringify(exportPreset(src), null, 2), 'application/json', `${src.name.replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'preset'}.forge-preset.json`)
  })
  on('[name="presetFile"]', async (e, n) => {
    const file = n.files?.[0]
    n.value = ''
    if (!file) return
    await saveConnection()
    await keepEdits()
    try {
      const { preset, notes } = importPreset(JSON.parse(await file.text()), file.name)
      await savePresets([...getPresets(), preset])
      await setActive(preset.id)
      done(`Imported "${preset.name}" and put it in use. ${notes.join(' ')}`)
    } catch (err) {
      done(`Couldn't import ${file.name}: ${err.message}`, false)
    }
  }, 'change')
}
