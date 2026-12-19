/**
 * VtM Chronicle Suite — Forge: character blueprint import / export, on screen (0.44.0)
 *
 * The Import JSON / Export JSON row on the Create tab (SPC) and the Profile
 * tab, the import preview (with Replace / Merge / Cancel, a tab switch, and a
 * choice for ties that name more than one actor), and the locked-mechanics
 * panel in the previews. The rules are in blueprint.js and blueprint-lock.js.
 *
 * The pending import lives on the app (`app.st.bpImport`) so it survives a
 * switch between the two tabs.
 */

import { MODULE_ID } from './ai.js'
import { readBlueprint, applyBlueprint, hasDraft, exportBlueprint, blueprintFileName, GENERATORS, lockedBlock } from './blueprint.js'
import { lockCount } from './blueprint-lock.js'
import { SPC_TYPES, TIER_GUIDE } from './spec-spc.js'
import { CHAR_TYPES, AGE_CLASSES, POWER_TIERS } from './spec-sheet.js'
import { DETAIL } from './spec-profile.js'
import { DEPTHS } from './polish.js'
import { coteriesList } from './memory.js'
import { liveVocab } from './vocab.js'
import { people } from './brief-ui.js'
import { newNightfeed } from './nightfeed-ui.js'
import { includeLines } from './brief.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const TAB_LABEL = { create: 'Create', profile: 'Profile' }

/** What this world offers, for checking a blueprint's settings, ties and mechanics. */
function context (tab) {
  let vocab = null
  try { vocab = liveVocab() } catch (err) { console.warn(`${MODULE_ID} | blueprint: vocabulary`, err) }
  let cast = []
  try { cast = people() } catch (err) { console.warn(`${MODULE_ID} | blueprint: people`, err) }
  let coteries = []
  try { coteries = coteriesList() } catch { /* the Coteries module is optional */ }
  return {
    tab,
    vocab,
    people: cast,
    coteries,
    options: {
      spcTypes: SPC_TYPES,
      tiers: Object.fromEntries(Object.entries(TIER_GUIDE).map(([k, g]) => [k, g.label])),
      depths: DEPTHS,
      charTypes: CHAR_TYPES,
      details: DETAIL,
      ageClasses: AGE_CLASSES,
      powerTiers: Object.fromEntries(Object.entries(POWER_TIERS).map(([k, t]) => [k, t.label]))
    }
  }
}

/** The Import / Export row, plus a line for a blueprint already loaded. `generated`: whether a draft is on screen. */
export function blueprintBar (state, { busy = false, generated = false } = {}) {
  const dis = busy ? 'disabled' : ''
  const bp = state.blueprint
  const m = bp?.mechanics
  const loaded = bp
    ? `<p class="vtm-forge-hint vtm-forge-bp-loaded"><i class="fa-solid fa-file-import"></i> Blueprint: <strong>${esc(bp.metadata?.title || 'untitled')}</strong>${m?.block ? ` · ${m.mode === 'exact' ? `<span class="vtm-forge-bp-lock"><i class="fa-solid fa-lock"></i> ${lockCount(m.block)} locked mechanics</span>` : `${lockCount(m.block)} guided mechanics`}` : ''}${bp.creation?.startingXP != null ? ` · ${esc(bp.creation.startingXP)} XP` : ''}${bp.creation?.instructions?.length ? ` · ${bp.creation.instructions.length} creation rule${bp.creation.instructions.length === 1 ? '' : 's'}` : ''} <button type="button" data-act="bp-drop" ${dis} title="Stop using the blueprint's mechanics and creation rules (the form stays as it is)">Drop</button></p>`
    : ''
  return `<div class="vtm-forge-row vtm-forge-bp-bar">
      <label class="vtm-forge-filepick ${busy ? 'disabled' : ''}" title="Fill this form from a character blueprint (.json). Nothing is generated or created until you say so."><i class="fa-solid fa-file-import"></i> Import JSON<input type="file" name="bpFile" accept=".json,application/json" ${dis}></label>
      <button type="button" data-act="bp-export" ${dis} title="Download what is on this form as a blueprint; nothing needs to be generated first"><i class="fa-solid fa-file-export"></i> Export JSON</button>
      ${generated ? `<button type="button" data-act="bp-export-locked" ${dis} title="Also put the generated mechanics in the file, locked, so importing it rebuilds exactly this character"><i class="fa-solid fa-lock"></i> Export with these mechanics locked</button>` : ''}
    </div>${loaded}`
}

function settingLine (s) {
  const names = { spcType: v => SPC_TYPES[v], tier: v => TIER_GUIDE[v]?.label, depth: v => DEPTHS[v], charType: v => CHAR_TYPES[v], detail: v => DETAIL[v], ageClass: v => v, powerTier: v => POWER_TIERS[v]?.label?.split(' (')[0], coterieId: v => coteriesList().find(c => c.id === v)?.name ?? v }
  const label = { spcType: 'Type', tier: 'Threat', depth: 'Depth', charType: 'Type', detail: 'Importance', ageClass: 'Age class', powerTier: 'Power tier', coterieId: 'Where' }
  const bits = Object.entries(s).map(([k, v]) => `${label[k] ?? k}: ${names[k]?.(v) ?? v}`)
  return bits.length ? bits.join(' · ') : 'None (the form keeps its own)'
}

/** The import preview card, when an import is waiting on this tab. */
export function importCard (app, tab, state) {
  const imp = app.st.bpImport
  if (!imp || imp.tab !== tab) return ''
  if (imp.error) {
    return `<section class="vtm-forge-card vtm-forge-bp-card"><h3><i class="fa-solid fa-file-circle-xmark"></i> Couldn't import ${esc(imp.fileName)}</h3>
      <ul class="vtm-forge-warnlist">${imp.errors.map(e => `<li><i class="fa-solid fa-circle-xmark"></i> ${esc(e)}</li>`).join('')}</ul>
      <div class="vtm-forge-row"><button type="button" data-act="bp-cancel">Close</button></div></section>`
  }
  const r = imp.result
  const s = r.summary
  const other = r.data.generator !== tab
  const ties = r.data.brief.ties.map((t, i) => {
    if (t.status !== 'ambiguous') return ''
    return `<li>Tie (${esc(t.role)}) to <strong>${esc(t.name)}</strong>: <select data-bp-tie="${i}"><option value="">Leave it unresolved</option>${t.choices.map(c => `<option value="${esc(c.id)}" ${imp.tieChoices[i] === c.id ? 'selected' : ''}>${esc(c.name)}${c.what ? ` (${esc(c.what)})` : ''}</option>`).join('')}</select></li>`
  }).join('')
  const draft = hasDraft(state)
  const rows = [
    ['Name', s.name],
    ['Made for', `${GENERATORS[s.generator]}${other ? ` <span class="vtm-forge-new">you are on ${TAB_LABEL[tab]}</span>` : ''}`],
    ['Settings', esc(settingLine(s.settings))],
    ['Character brief', `${s.briefFields} field${s.briefFields === 1 ? '' : 's'} (${s.must} Must, ${s.lean} Lean), ${s.tones} tone${s.tones === 1 ? '' : 's'}, ${s.ties} tie${s.ties === 1 ? '' : 's'}${s.unresolvedTies ? ` (${s.unresolvedTies} not found)` : ''}, ${s.notesWords} words of notes`],
    ['Mechanics', `${esc(s.mechanics)}${s.skipsSheetStep ? ' <span class="vtm-forge-found">complete: the AI only writes the prose</span>' : ''}`],
    ['XP', esc(s.xp)],
    ['Twitter account', esc(s.nightfeed)],
    ['Phone & city', esc(s.phone)],
    ['Portrait', s.portrait ? `${esc(s.portrait)}${imp.portraitMissing ? ' <span class="vtm-forge-new">not found</span>' : ''}${state.editActorId && !r.data.assets.replacePortrait ? ' <span class="vtm-forge-quiet">(kept off: editing an actor keeps its portrait unless the blueprint says replacePortrait)</span>' : ''}` : 'None']
  ].map(([k, v]) => `<tr><th>${k}</th><td>${k === 'Name' ? esc(v) : v}</td></tr>`).join('')
  const warnings = [...r.warnings, ...(imp.portraitMissing ? [`The portrait "${s.portrait}" wasn't found in Foundry's data folder.`] : [])]
  const actions = other
    ? `<button type="button" class="vtm-forge-primary" data-act="bp-switch"><i class="fa-solid fa-arrow-right-arrow-left"></i> Switch to ${TAB_LABEL[r.data.generator]} and import</button><button type="button" data-act="bp-here" title="Read it for this tab instead: its settings and mechanics for the other generator are left out">Import here anyway</button><button type="button" data-act="bp-cancel">Cancel</button>`
    : draft
      ? `<button type="button" class="vtm-forge-primary" data-act="bp-apply" data-mode="replace" title="The form becomes the blueprint. Attachments and the portrait you picked stay."><i class="fa-solid fa-file-circle-plus"></i> Replace current draft</button><button type="button" data-act="bp-apply" data-mode="merge" title="The blueprint's values win where it gives one; everything else on the form stays. Tones and ties are added without duplicates; notes and Avoid are appended unless already there."><i class="fa-solid fa-code-merge"></i> Merge into current draft</button><button type="button" data-act="bp-cancel">Cancel</button>`
      : `<button type="button" class="vtm-forge-primary" data-act="bp-apply" data-mode="replace"><i class="fa-solid fa-file-circle-plus"></i> Import</button><button type="button" data-act="bp-cancel">Cancel</button>`
  return `<section class="vtm-forge-card vtm-forge-bp-card">
    <h3><i class="fa-solid fa-file-import"></i> Import ${esc(imp.fileName)}</h3>
    ${r.data.metadata.description ? `<p class="vtm-forge-quiet">${esc(r.data.metadata.description)}</p>` : ''}
    <table class="vtm-forge-bp-table">${rows}</table>
    ${ties ? `<p class="vtm-forge-label">Which actor do these ties mean?</p><ul class="vtm-forge-bp-ties">${ties}</ul>` : ''}
    ${warnings.length ? `<ul class="vtm-forge-warnlist">${warnings.map(w => `<li><i class="fa-solid fa-triangle-exclamation"></i> ${esc(w)}</li>`).join('')}</ul>` : '<p class="vtm-forge-hint"><i class="fa-solid fa-circle-check"></i> Everything in the file can be used.</p>'}
    <p class="vtm-forge-quiet">Importing only fills the form: nothing is generated, and no actor is created or changed.${state.prepared ? ' A generated draft is on screen; it stays until you Generate again.' : ''}</p>
    <div class="vtm-forge-row">${actions}</div>
  </section>`
}

/** Whether the locked mechanics conflict with the draft and haven't been acknowledged (Create waits). */
export const lockBlocks = state => !!(lockedBlock(state.blueprint) && state.lockConflicts?.length && !state.lockAck)

/** The locked-mechanics panel for a preview ('' when nothing is locked). */
export function lockPanel (state, { busy = false } = {}) {
  const block = lockedBlock(state.blueprint)
  if (!block) return ''
  const n = lockCount(block)
  const c = state.lockConflicts ?? []
  if (!c.length) return `<p class="vtm-forge-hint vtm-forge-bp-held"><i class="fa-solid fa-lock"></i> All ${n} locked value${n === 1 ? '' : 's'} from the blueprint are on this draft exactly.</p>`
  return `<div class="vtm-forge-bp-conflicts">
    <p class="vtm-forge-label"><i class="fa-solid fa-lock-open"></i> ${c.length} locked value${c.length === 1 ? '' : 's'} from the blueprint ${c.length === 1 ? "isn't" : "aren't"} on this draft as given</p>
    <ul class="vtm-forge-warnlist">${c.map(x => `<li><i class="fa-solid fa-triangle-exclamation"></i> ${esc(x)}</li>`).join('')}</ul>
    <label class="vtm-forge-check"><input type="checkbox" data-bp-ack ${state.lockAck ? 'checked' : ''} ${busy ? 'disabled' : ''}> I've read these; create it anyway</label>
  </div>`
}

/** Save the blueprint's record on a newly created or saved actor (metadata, creation rules and XP, mechanics mode). */
export async function stampActor (actor, state) {
  const bp = state.blueprint
  if (!actor) return
  // 0.65.0: the brief's must-include details, so Revise checks them too
  const include = includeLines(state.brief)
  if (include.length) { try { await actor.setFlag(MODULE_ID, 'include', include) } catch (err) { console.warn(`${MODULE_ID} | must-include flag`, err) } }
  if (!bp) return
  try {
    await actor.setFlag(MODULE_ID, 'blueprint', { metadata: bp.metadata ?? {}, creation: bp.creation ?? {}, mechanicsMode: bp.mechanics?.mode ?? 'guided', locked: bp.mechanics?.block ? lockCount(bp.mechanics.block) : 0, conflictsAccepted: state.lockConflicts ?? [] })
  } catch (err) { console.warn(`${MODULE_ID} | blueprint: stamping the actor`, err) }
}

/** Does a relative data path answer? (Same-origin only; nothing remote is ever fetched.) */
async function pathExists (path) {
  try { return (await fetch(encodeURI(decodeURI(path)), { method: 'HEAD' })).ok } catch { return false }
}

/**
 * Wire the row, the card and the panel on one tab. `states`: { create, profile } getters for the
 * two tabs' states; `generated`: the current generated sheet/spec for "export with mechanics locked".
 */
export function bindBlueprint (app, tab, { on, redraw, keep = () => {}, state, stateOf, generated = () => null }) {
  const read = (json, fileName, forTab) => {
    const result = readBlueprint(json, context(forTab))
    app.st.bpImport = result.ok ? { tab: forTab, fileName, json, result, tieChoices: {} } : { tab: forTab, fileName, error: true, errors: result.errors }
  }
  on('[name="bpFile"]', async (e, n) => {
    const file = n.files?.[0]
    n.value = ''
    if (!file) return
    let json
    try {
      json = JSON.parse(await file.text())
    } catch (err) {
      app.st.bpImport = { tab, fileName: file.name, error: true, errors: [`It isn't valid JSON: ${err.message}`] }
      return redraw()
    }
    read(json, file.name, tab)
    const p = app.st.bpImport.result?.data.assets.portrait
    if (p) app.st.bpImport.portraitMissing = !(await pathExists(p))
    redraw()
  }, 'change')
  on('[data-bp-tie]', (e, n) => { if (app.st.bpImport) app.st.bpImport.tieChoices[Number(n.dataset.bpTie)] = n.value }, 'change')
  on('[data-act="bp-cancel"]', () => { app.st.bpImport = null; redraw() })
  on('[data-act="bp-here"]', () => {
    const imp = app.st.bpImport
    if (!imp) return
    read({ ...imp.json, generator: tab }, imp.fileName, tab)
    app.st.bpImport.portraitMissing = imp.portraitMissing
    redraw()
  })
  on('[data-act="bp-switch"]', () => {
    const imp = app.st.bpImport
    if (!imp) return
    const target = imp.result.data.generator
    keep()
    read(imp.json, imp.fileName, target)
    app.st.bpImport.portraitMissing = imp.portraitMissing
    app.st.tab = target
    if (target === 'create') stateOf('create').mode = 'spc'
    app.draw({ resetScroll: true })
  })
  on('[data-act="bp-apply"]', (e, n) => {
    const imp = app.st.bpImport
    if (!imp?.result) return
    keep()
    const s = state()
    const changed = applyBlueprint(s, imp.result.data, { tab, mode: n.dataset.mode, tieChoices: imp.tieChoices, newNightfeed })
    s.lockConflicts = []
    s.note = `Imported "${imp.result.summary.name}" (${n.dataset.mode === 'merge' ? 'merged' : 'replaced the draft'}): ${changed.length ? changed.join(', ') : 'nothing new'}. Check the form, then Generate.`
    s.error = ''
    app.st.bpImport = null
    // the form is read back into state on every redraw, so draw straight from the new state
    app.draw()
  })
  on('[data-act="bp-drop"]', () => {
    const s = state()
    s.blueprint = null
    s.lockConflicts = []
    s.lockAck = false
    s.note = 'Blueprint dropped: its mechanics and creation rules no longer apply. The form is unchanged.'
    redraw()
  })
  on('[data-bp-ack]', (e, n) => { state().lockAck = n.checked; redraw() }, 'change')
  const save = lockGenerated => {
    const s = state()
    const bp = exportBlueprint(s, tab, { generated: generated(), lockGenerated })
    const saver = foundry.utils.saveDataToFile ?? globalThis.saveDataToFile
    saver(JSON.stringify(bp, null, 2), 'application/json', blueprintFileName(bp))
  }
  on('[data-act="bp-export"]', () => save(false))
  on('[data-act="bp-export-locked"]', () => save(true))
}
