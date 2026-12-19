/**
 * VtM Chronicle Suite — Forge: the Character brief's fold-out (drawing and wiring)
 *
 * Shared by the Profile tab and the Create tab's SPC mode. Every input writes
 * straight into the tab's brief as it is typed, so switching tabs or redrawing
 * never loses anything. The logic and the text sent to the AI are in brief.js.
 */

import { MODULE_ID, chat, extractJson, isConfigured } from './ai.js'
import { BRIEF_GROUPS, BRIEF_FIELDS, BRIEF_LISTS, TONES, TIE_ROLES, NOTES_MAX, fieldApplies, briefCount, makeTie, newBrief, parseBriefPaste, applyBriefPaste, fieldLabel, briefSortMessages, briefFromAi } from './brief.js'
import { castOfWorld } from './cast-world.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const options = (list, selected) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(selected) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')

/** The people a tie can point at: everyone of the world's cast, or failing that every named actor. */
export function people () {
  try {
    const cast = castOfWorld({ all: true })
    if (cast.length) return cast.map(e => ({ id: e.id, name: e.name, what: e.what }))
  } catch (err) { console.warn(`${MODULE_ID} | brief: the cast`, err) }
  return chronicleActors().filter(a => a.type !== 'group' && a.name).map(a => ({ id: a.id, name: a.name, what: '' })).sort((a, b) => a.name.localeCompare(b.name))
}

function summaryLine (c) {
  if (!c.any) return 'optional: clan, sect, role in the city, personality, must-have powers, tone, ties, background notes'
  return [
    c.fields && `${c.fields} field${c.fields === 1 ? '' : 's'}`,
    c.tones && `${c.tones} tone${c.tones === 1 ? '' : 's'}`,
    c.ties && `${c.ties} tie${c.ties === 1 ? '' : 's'}`,
    c.avoid && 'an avoid list',
    c.include && `${c.include} must-include detail${c.include === 1 ? '' : 's'}`,
    c.notes && `${c.notes.toLocaleString()} words of notes`
  ].filter(Boolean).join(', ')
}

function field (f, brief, dis) {
  const value = brief.fields?.[f.id] ?? ''
  const lean = !!brief.lean?.[f.id]
  const toggle = `<button type="button" class="vtm-forge-brief-lock ${lean ? 'lean' : 'must'}" data-brief-lean="${f.id}" ${dis} title="${lean ? 'A preference the AI follows unless it clashes with something. Click to make it a must.' : 'A hard rule the sheet and the profile must follow. Click to make it only a preference.'}"><i class="fa-solid ${lean ? 'fa-feather' : 'fa-lock'}"></i> ${lean ? 'Lean' : 'Must'}</button>`
  return `<div class="vtm-forge-brief-field ${value.trim() ? 'filled' : ''}">
    <div class="vtm-forge-brief-head"><span>${esc(f.label)}</span>${toggle}</div>
    <input type="text" data-brief="${f.id}" value="${esc(value)}" placeholder="${esc(f.placeholder ?? '')}" ${f.list ? `list="vtm-forge-brief-${f.list}"` : ''} ${dis}>
  </div>`
}

/** The fold-out's HTML. `charType`: the type chosen on the form ('' = any), which decides the type-only fields. */
export function briefPanel (brief, charType = '', { busy = false, kind = 'character' } = {}) {
  const dis = busy ? 'disabled' : ''
  const c = briefCount(brief, charType)
  const groups = BRIEF_GROUPS.map(g => {
    const fields = g.fields.filter(f => fieldApplies(f, charType))
    if (!fields.length) return ''
    return `<fieldset class="vtm-forge-brief-group"><legend><i class="fa-solid ${g.icon}"></i> ${esc(g.label)}</legend>
      <div class="vtm-forge-brief-grid">${fields.map(f => field(f, brief, dis)).join('')}</div></fieldset>`
  }).join('')
  const tones = TONES.map(t => `<button type="button" class="vtm-forge-brief-tone ${brief.tones.includes(t) ? 'on' : ''}" data-brief-tone="${esc(t)}" ${dis}>${esc(t)}</button>`).join('')
  const ties = brief.ties.map((t, i) => `<li class="vtm-forge-chip"><i class="fa-solid fa-link"></i> <strong>${esc(TIE_ROLES[t.role]?.label ?? 'Tie')}:</strong> ${esc(t.name)}${t.what ? ` <span class="vtm-forge-quiet">${esc(t.what)}</span>` : ''}${t.note ? ` <em>${esc(t.note)}</em>` : ''}${t.unresolved ? ' <span class="vtm-forge-new" title="From a blueprint: no actor in this world matched, so the AI gets the name only. Remove it and add the right person with Add tie to bind it.">not found in this world</span>' : ''} <button type="button" data-brief-untie="${i}" ${dis} title="Remove this tie"><i class="fa-solid fa-xmark"></i></button></li>`).join('')
  const folks = people()
  const tieRow = folks.length
    ? `<div class="vtm-forge-row">
        <select name="briefTiePerson" ${dis} title="Someone already in your world">${options(folks.map(p => [p.id, p.what ? `${p.name} (${p.what})` : p.name]), '')}</select>
        <select name="briefTieRole" ${dis} title="Who they are to the new ${kind}">${options(Object.entries(TIE_ROLES).map(([id, r]) => [id, r.label]), 'ally')}</select>
        <input type="text" name="briefTieNote" placeholder="optional: how, e.g. she sold him out in 1994" ${dis}>
        <button type="button" data-act="brief-add-tie" ${dis}><i class="fa-solid fa-plus"></i> Add tie</button>
      </div>`
    : '<p class="vtm-forge-quiet">No characters in this world yet to tie to.</p>'
  const lists = Object.entries(BRIEF_LISTS).map(([id, l]) => `<datalist id="vtm-forge-brief-${id}">${l.map(x => `<option value="${esc(x)}"></option>`).join('')}</datalist>`).join('')
  // 0.42.0: paste everything at once; it is sorted into the boxes below, which stay editable
  const pdis = busy || brief.pasteBusy ? 'disabled' : ''
  const paste = `<fieldset class="vtm-forge-brief-group vtm-forge-brief-paste"><legend><i class="fa-solid fa-paste"></i> Paste it all at once</legend>
      <textarea data-brief-paste rows="5" placeholder="Paste a whole write-up, one item per line, e.g.&#10;Name: Delphine Okafor&#10;Clan: Toreador&#10;Sect: Camarilla&#10;Role: casino host at the Flamingo&#10;Personality: warm in public, cold arithmetic in private&#10;Tone: glamorous, menacing&#10;Avoid: no dead spouse&#10;Background: anything after this goes to the notes" ${dis}>${esc(brief.pasteDraft ?? '')}</textarea>
      <div class="vtm-forge-row"><button type="button" data-act="brief-paste" ${pdis}><i class="fa-solid fa-wand-magic"></i> Sort into the brief</button><button type="button" data-act="brief-paste-ai" ${pdis} title="For loose prose without labels: one short AI call sorts it into the boxes. Anything it doesn't place goes to the background notes."><i class="fa-solid fa-wand-magic-sparkles"></i> Sort with AI</button><span class="vtm-forge-quiet">Labels like Clan, Sect, Role, Look, Secret fill their boxes; anything else goes to the background notes. Add (lean) after a value to make it a preference. Loose prose? Use Sort with AI.</span></div>
      ${brief.pasteBusy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(brief.pasteBusy)}</p>` : brief.pasteNote ? `<p class="vtm-forge-hint">${esc(brief.pasteNote)}</p>` : ''}
    </fieldset>`
  return `<details class="vtm-forge-brief" data-brief-fold ${brief.open ? 'open' : ''}>
    <summary><i class="fa-solid fa-sliders"></i> Character brief <span class="vtm-forge-quiet">${esc(summaryLine(c))}</span></summary>
    <p class="vtm-forge-hint">Fill in only what you care about; the AI decides the rest. A filled field is a <strong>Must</strong> (a hard rule) until you switch it to <strong>Lean</strong> (a preference).</p>
    ${paste}
    ${groups}
    <fieldset class="vtm-forge-brief-group"><legend><i class="fa-solid fa-palette"></i> Tone</legend><div class="vtm-forge-brief-tones">${tones}</div></fieldset>
    <fieldset class="vtm-forge-brief-group"><legend><i class="fa-solid fa-people-arrows"></i> Ties to people already in the world</legend>
      ${ties ? `<ul class="vtm-forge-chiplist">${ties}</ul>` : ''}
      ${tieRow}
      <p class="vtm-forge-quiet">The AI gets what their own sheets say, so the new ${kind} fits around them.</p>
    </fieldset>
    <fieldset class="vtm-forge-brief-group"><legend><i class="fa-solid fa-scroll"></i> Background notes, lore and ideas</legend>
      <textarea data-brief-notes rows="8" maxlength="${NOTES_MAX}" placeholder="As much as you like: history, bullet points, scenes you want them to have been part of, how they talk, rumors, lore of the city they touch. All of it is treated as canon and woven into the profile." ${dis}>${esc(brief.notes)}</textarea>
      <label class="vtm-forge-brief-field"><span>Avoid</span><input type="text" data-brief-avoid value="${esc(brief.avoid)}" placeholder="e.g. no tragic dead spouse, not another ex-cop, no Dominate" ${dis}></label>
      <label class="vtm-forge-brief-field"><span>Must include</span><textarea data-brief-include rows="3" placeholder="One per line. Details that must come through, checked after writing. e.g. Lights his cigarettes with a blue flame from his fingertip" ${dis}>${esc(brief.include ?? '')}</textarea></label>
    </fieldset>
    ${c.any ? `<div class="vtm-forge-row"><button type="button" data-act="brief-clear" ${dis}><i class="fa-solid fa-eraser"></i> Clear the brief</button></div>` : ''}
    ${lists}
  </details>`
}

/**
 * Wire the fold-out. `get` returns the tab's current brief (so a cleared brief is replaced in its state),
 * `set` stores a new one, `val` reads a named form field, `redraw` redraws the tab.
 */
export function bindBrief ({ get, set, getType = () => '', setType = null }, on, val, redraw) {
  on('[data-brief-fold]', (e, n) => { get().open = n.open }, 'toggle')
  on('[data-brief-paste]', (e, n) => { get().pasteDraft = n.value }, 'input')
  /** Put a parsed paste into the brief and say what went where. `how`: a lead-in for the note. */
  const fill = (b, parsed, how = '') => {
    // a Type line switches the form's type, so the type-only boxes (Clan, Tribe...) show
    const typeSet = parsed.type && setType ? setType(parsed.type) : false
    const next = applyBriefPaste(b, parsed)
    const type = getType()
    const hidden = parsed.filled.filter(id => !fieldApplies(BRIEF_FIELDS.find(f => f.id === id), type)).map(fieldLabel)
    const noteLines = parsed.notes ? parsed.notes.split('\n').filter(l => l.trim()).length : 0
    next.pasteNote = [
      how,
      parsed.filled.length ? `Filled ${parsed.filled.length} box${parsed.filled.length === 1 ? '' : 'es'}: ${parsed.filled.map(fieldLabel).join(', ')}.` : 'No labelled boxes found.',
      typeSet ? `Type set to ${typeSet}.` : '',
      parsed.tones.length ? `Tone: ${parsed.tones.join(', ')}.` : '',
      parsed.avoid ? 'Added to Avoid.' : '',
      noteLines ? `${noteLines} line${noteLines === 1 ? '' : 's'} added to the background notes.` : '',
      hidden.length ? `${hidden.join(', ')} ${hidden.length === 1 ? "doesn't" : "don't"} apply to the chosen type, so ${hidden.length === 1 ? "it's" : "they're"} kept but not sent; change the Type to use ${hidden.length === 1 ? 'it' : 'them'}.` : ''
    ].filter(Boolean).join(' ')
    next.pasteDraft = ''
    next.pasteBusy = ''
    next.open = true
    set(next)
    redraw()
  }
  const draft = () => {
    const b = get()
    const text = String(b.pasteDraft ?? '').trim()
    if (!text) {
      b.pasteNote = 'Paste something first.'
      redraw()
    }
    return text
  }
  on('[data-act="brief-paste"]', () => {
    const text = draft()
    if (!text) return
    const parsed = parseBriefPaste(text)
    // nothing labelled at all: point at the AI sort rather than dumping it all into the notes silently
    fill(get(), parsed, parsed.filled.length ? '' : (isConfigured() ? 'No labels found, so it all went to the notes; for loose prose, Sort with AI places it in the boxes.' : ''))
  })
  // 0.43.0: loose prose, sorted by one short AI call; what it places is checked like a labelled paste
  on('[data-act="brief-paste-ai"]', async () => {
    const text = draft()
    if (!text) return
    const b = get()
    if (!isConfigured()) {
      b.pasteNote = 'Set up the AI connection first (Connection tab), or use Sort into the brief.'
      return redraw()
    }
    b.pasteBusy = 'Sorting with the AI…'
    b.pasteNote = ''
    redraw()
    try {
      const reply = await chat(briefSortMessages(text, getType()), { json: true, temperature: 0.2, timeout: 90000, area: 'background.brief' })
      fill(get(), briefFromAi(extractJson(reply), text), 'Sorted by the AI; check the boxes.')
    } catch (err) {
      console.error(`${MODULE_ID} | brief: AI sort`, err)
      const now = get()
      now.pasteBusy = ''
      now.pasteNote = `The AI sort failed (${err.message}). Your paste is still in the box; Sort into the brief works without the AI.`
      redraw()
    }
  })
  on('[data-brief]', (e, n) => {
    const b = get()
    b.fields[n.dataset.brief] = n.value
    // the Must/Lean switch shows once a field has something in it (CSS hides it on an empty one)
    n.closest('.vtm-forge-brief-field')?.classList.toggle('filled', !!n.value.trim())
  }, 'input')
  on('[data-brief-lean]', (e, n) => {
    const b = get()
    b.lean[n.dataset.briefLean] = !b.lean[n.dataset.briefLean]
    redraw()
  })
  on('[data-brief-tone]', (e, n) => {
    const b = get()
    const t = n.dataset.briefTone
    b.tones = b.tones.includes(t) ? b.tones.filter(x => x !== t) : [...b.tones, t]
    redraw()
  })
  on('[data-brief-notes]', (e, n) => { get().notes = n.value }, 'input')
  on('[data-brief-avoid]', (e, n) => { get().avoid = n.value }, 'input')
  on('[data-brief-include]', (e, n) => { get().include = n.value }, 'input')
  on('[data-act="brief-add-tie"]', () => {
    const id = val('briefTiePerson')
    const who = people().find(p => p.id === id)
    if (!who) return
    const b = get()
    b.ties = [...b.ties.filter(t => !(t.actorId === who.id && t.role === val('briefTieRole'))), makeTie(who, val('briefTieRole'), val('briefTieNote'))]
    redraw()
  })
  on('[data-brief-untie]', (e, n) => {
    const b = get()
    b.ties.splice(Number(n.dataset.briefUntie), 1)
    redraw()
  })
  on('[data-act="brief-clear"]', () => {
    set({ ...newBrief(), open: true })
    redraw()
  })
}
