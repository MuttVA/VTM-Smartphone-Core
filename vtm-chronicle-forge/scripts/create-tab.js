/**
 * VtM Chronicle Suite — Forge: the Create tab
 *
 * One form for every generator (SPC, power, merit/flaw, gear) and the flow the
 * DnD Bestiary/Essence modules use: describe -> generate -> preview -> revise
 * in plain words (the whole conversation is resent) -> create.
 */

import { MODULE_ID, chat, extractJson, getConnection, isConfigured } from './ai.js'
import { coteriesList, coterieBlock } from './memory.js'
import { requestContext } from './context.js'
import { worldFactsFor, worldFixInstruction } from './places-facts.js'
import { withLibrary } from './library-menu.js'
import { liveVocab } from './vocab.js'
import { spcSystemPrompt, itemSystemPrompt, buildSpcRequest, buildItemRequest, buildRevision } from './prompts.js'
import { DEPTHS, buildPatchRevision, lastJson, applyPatch, compactHistory, changedLine, nameClashes } from './polish.js'
import { nameRegistry, calibrationContext } from './polish-world.js'
import { MODES, prepareSpc, prepareItems, commitSpc, commitItems } from './pipeline.js'
import { makeCopies, resolveSpcItems, updateSpcActor } from './build-spc.js'
import { spcPreview } from './preview-spc.js'
import { itemsPreview } from './preview-item.js'
import { SPC_TYPES, TIER_GUIDE } from './spec-spc.js'
import { ITEM_KINDS } from './spec-item.js'
import { withAttachments } from './attachments.js'
import { attachRow, bindAttach } from './attach-ui.js'
import { takeRealNames, settleRealNames, namesBlock, usedOffered, keepsGivenName } from './names.js'
import { chronicleCity } from './chronicle.js'
import { newBrief, requestWithBrief, requestForNames, briefAbout, hasBrief } from './brief.js'
import { addMembers } from './register-world.js'
import { briefPanel, bindBrief } from './brief-ui.js'
import { newNightfeed, nightfeedPanel, bindNightfeed, feedFlags } from './nightfeed-ui.js'
import { newPhone, phonePanel, bindPhone, setupNewActor, phoneDoneHtml, openPhoneSetup } from './phone-ui.js'
import { portraitPanel, bindPortrait, restoreGallery, resolvePortrait, aiAttachments, portraitForAi, portraitLine, describeFromPortrait } from './portrait.js'
import { blueprintRequestText, lockedBlock } from './blueprint.js'
import { gapQuestionMessages, parseGapQuestions, gapAnswersBlock, gapKey, gapsPanel } from './gaps-ask.js'

/** 0.67.0: what was typed plus the brief and blueprint, before any answers to the missing-details questions. */
const spcBaseRequest = cs => [requestWithBrief(cs.request, cs.brief, cs.spcType) || (cs.blueprint ? 'Create the SPC the blueprint below describes.' : ''), blueprintRequestText(cs.blueprint, 'create')].filter(Boolean).join('\n\n')
import { mergeLocked, lockConflicts, SPC_SCHEMA } from './blueprint-lock.js'
import { blueprintBar, importCard, lockPanel, lockBlocks, bindBlueprint, stampActor } from './blueprint-ui.js'
import { DEFAULT_FOCUS, motifRewriteInstruction, spcMotifHits, styleCheck } from './style.js'
import { rulesSummary, rulesUsedHtml, keepRules } from './rules-ui.js'
import { focusSelect, motifsPanel, bindStyle, getMotifs } from './style-ui.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

const chooseNamePages = messages => chat(messages, { json: true, temperature: 0.4, timeout: 60000, area: 'background.names' }) // 0.38.1: the AI picks the Real Names pages that match the character

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

export function newCreateState () {
  return {
    mode: 'spc', request: '', spcType: '', tier: '', kind: '', discipline: '', level: '', count: 1, coterieId: '',
    busy: '', error: '', history: [], prepared: null, vocab: null, kept: new Set(), qty: 1, addTo: '', prompt: '', place: '',
    created: null, more: 3, showContext: false, attachments: [], editActorId: '', portraitPath: '', portraitOff: false, portraitChanged: false, currentImg: '', depth: 'standard', note: '', calibrated: [], brief: newBrief(), nightfeed: newNightfeed(), phone: newPhone(), joinOrg: null,
    blueprint: null, lockConflicts: [], lockAck: false, focus: DEFAULT_FOCUS,
    // 0.67.0: with a blueprint, ask about missing names and facts before writing
    askGaps: true, gapsFor: '', gapsPending: false, gapQuestions: [], gapAnswers: {}
  }
}

/** Fill in the SPC form (e.g. from a profile's cast) and generate as soon as the tab is shown. */
export function startSpc (cs, { request, spcType, coterieId }) {
  resetResults(cs)
  cs.rulesSince = 0
  cs.rulesCheck = null
  Object.assign(cs, { mode: 'spc', request, spcType, tier: '', coterieId: coterieId ?? '', qty: 1, vocab: null, attachments: [], editActorId: '', portraitPath: '', portraitOff: false, portraitChanged: false, currentImg: '', autostart: true, brief: newBrief(), nightfeed: newNightfeed(), phone: newPhone(), joinOrg: null, blueprint: null, lockConflicts: [], lockAck: false })
}

/**
 * Pull an existing Forge-made SPC actor's spec back into the Create tab, as if
 * it had just been generated, so it can be revised (a synthetic conversation
 * history stands in for the original, since none is kept between sessions)
 * and re-saved onto the SAME actor rather than making a duplicate.
 */
export async function startEditSpc (cs, actor, vocab) {
  const spec = actor.getFlag(MODULE_ID, 'spec')
  if (!spec) throw new Error(`${actor.name} has no Forge data to edit — it predates this feature, or wasn't made by the Forge.`)
  resetResults(cs)
  cs.rulesSince = 0
  cs.rulesCheck = null
  const specJson = JSON.stringify(spec)
  Object.assign(cs, {
    mode: 'spc', vocab, request: actor.getFlag(MODULE_ID, 'prompt') || `Editing ${actor.name}.`,
    spcType: spec.spcType, tier: spec.tier, coterieId: '', attachments: [], portraitPath: '', portraitOff: false, portraitChanged: false, currentImg: actor.img || '', brief: newBrief(), blueprint: null, lockConflicts: [], lockAck: false,
    prompt: actor.getFlag(MODULE_ID, 'prompt') || '', place: actor.getFlag(MODULE_ID, 'place') || '',
    prepared: { spec, resolved: await resolveSpcItems(spec) },
    history: [
      { role: 'system', content: spcSystemPrompt(vocab) },
      { role: 'user', content: `Here is the existing character to edit:\n${specJson}` },
      { role: 'assistant', content: specJson }
    ],
    editActorId: actor.id
  })
}

/** 0.50.0: the preset area of a request from this tab. */
const areaOf = cs => (cs.mode === 'spc' ? 'forge.spc' : 'forge.item')

/** The kind forced by the mode itself (power / Unique Power have no other kind to pick), or the GM's own kind choice. */
const forcedKind = cs => (cs.mode === 'power' || cs.mode === 'uniquePower' ? cs.mode : cs.kind)

const resetResults = cs => {
  cs.note = ''
  cs.prepared = null
  cs.created = null
  cs.history = []
  cs.kept = new Set()
  cs.error = ''
}

// ------------------------------------------------------------------- drawing

const options = (list, selected, any) => `${any ? `<option value="">${any}</option>` : ''}${list.map(([v, l]) => `<option value="${esc(v)}" ${String(selected) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}`

function optionRows (cs, vocab) {
  const busy = cs.busy ? 'disabled' : ''
  const where = coteriesList()
  const whereSel = where.length ? `<label class="vtm-forge-inline">Where <select name="coterieId" ${busy}>${options(where.map(c => [c.id, c.name]), cs.coterieId, 'Anywhere')}</select></label>` : ''
  if (cs.mode === 'spc') {
    return `<div class="vtm-forge-row">
      <label class="vtm-forge-inline">Type <select name="spcType" ${busy}>${options(Object.entries(SPC_TYPES), cs.spcType, 'Any')}</select></label>
      <label class="vtm-forge-inline">Threat <select name="tier" ${busy}>${options(Object.entries(TIER_GUIDE).map(([id, g]) => [id, g.label]), cs.tier, 'Any')}</select></label>
      <label class="vtm-forge-inline" title="How much is written out: a quick sketch for someone needed right now, or a detailed character with ties, a secret and hooks">Depth <select name="depth" ${busy}>${options(Object.entries(DEPTHS), cs.depth)}</select></label>${focusSelect(cs, { busy: !!cs.busy })}${whereSel}</div>`
  }
  const count = `<label class="vtm-forge-inline">Options <input type="number" name="count" min="1" max="6" value="${cs.count}" ${busy}></label>`
  const levelSel = `<label class="vtm-forge-inline">Level <select name="level" ${busy}>${options([1, 2, 3, 4, 5].map(n => [n, `Level ${n}`]), cs.level, 'Any')}</select></label>`
  if (cs.mode === 'power') {
    return `<div class="vtm-forge-row">
      <label class="vtm-forge-inline">Discipline <select name="discipline" ${busy}>${options(vocab.disciplines.map(d => [d.id, d.name]), cs.discipline, 'Any')}</select></label>
      ${levelSel}${count}${whereSel}</div>`
  }
  if (cs.mode === 'uniquePower') {
    return `<div class="vtm-forge-row">${levelSel}${count}${whereSel}</div>`
  }
  const kinds = MODES[cs.mode].kinds.map(k => [k, ITEM_KINDS[k]])
  return `<div class="vtm-forge-row"><label class="vtm-forge-inline">Kind <select name="kind" ${busy}>${options(kinds, cs.kind, 'Any')}</select></label>${count}${whereSel}</div>`
}

const PLACEHOLDER = {
  spc: 'e.g. A jaded Anarch bouncer at an off-Strip club who secretly reports to the Prince\'s sheriff.',
  power: 'e.g. A level 3 Obfuscate power that lets the user vanish from a single camera feed, at the cost of leaving a faint blur in the recording.',
  uniquePower: 'e.g. A once-per-night ability, unique to the Prince\'s sheriff, that lets him compel one lie out of anyone who has ever lied to him before.',
  feature: 'e.g. A merit for having a friendly night-shift nurse at a county hospital who looks the other way.',
  gear: 'e.g. A silenced pistol favored by the Camarilla\'s cleaners, custom-fitted with a blood-etched grip.'
}

function createdCard (cs) {
  const c = cs.created
  if (c.kind === 'spc') {
    const a = c.actor
    return `<section class="vtm-forge-card vtm-forge-done">
      <h3><i class="fa-solid fa-circle-check"></i> ${c.edited ? `Saved changes to ${esc(a.name)}` : `${esc(a.name)} is in your world`}</h3>
      <p>${c.edited ? 'Updated in place.' : 'Created in the <strong>Forge</strong> actors folder.'}${c.group.length ? ` Also made: ${c.group.map(g => esc(g.name)).join(', ')}.` : ''}</p>
      <div class="vtm-forge-row"><label class="vtm-forge-inline">Make <input type="number" name="more" min="1" max="50" value="${cs.more}"> more of them</label><button type="button" data-act="more" data-id="${a.id}"><i class="fa-solid fa-clone"></i> Make more</button><span class="vtm-forge-quiet">Each is its own actor with identical stats, numbered.</span></div>
      ${c.phone?.length ? `<h4><i class="fa-solid fa-mobile-screen-button"></i> Phone &amp; city</h4>${phoneDoneHtml(c.phone)}` : ''}
      <div class="vtm-forge-row"><button type="button" data-act="open-actor" data-id="${a.id}"><i class="fa-solid fa-file-lines"></i> Open sheet</button>${c.edited ? '' : `<button type="button" data-act="phone-setup" data-id="${a.id}" title="Their number, who has them saved, map pins, Airbnb places and Tinder profile; Undo is here too"><i class="fa-solid fa-mobile-screen-button"></i> Phone setup</button>`}<button type="button" data-act="another">Make another</button></div>
    </section>`
  }
  return `<section class="vtm-forge-card vtm-forge-done">
    <h3><i class="fa-solid fa-circle-check"></i> ${c.docs.length} item${c.docs.length === 1 ? '' : 's'} created</h3>
    <p>Filed in the <strong>Forge</strong> items folder.${c.actor ? ` Also added to <strong>${esc(c.actor.name)}</strong>.` : ''}</p>
    <ul class="vtm-forge-items">${c.docs.map(d => `<li>${esc(d.name)} <button type="button" data-act="open-item" data-id="${d.id}" title="Open the item"><i class="fa-solid fa-file-lines"></i></button></li>`).join('')}</ul>
    <div class="vtm-forge-row"><button type="button" data-act="another">Make another</button></div>
  </section>`
}

/** The whole Create tab. */
export function drawCreate (app, info) {
  const cs = app.st.create
  const configured = isConfigured()
  const vocab = safeVocab(cs)
  const actors = chronicleActors().filter(a => a.type !== 'group').map(a => ({ id: a.id, name: a.name })).sort((a, b) => a.name.localeCompare(b.name))

  let result = ''
  if (cs.created) result = createdCard(cs)
  else if (cs.prepared && cs.vocab) {
    result = cs.mode === 'spc'
      ? spcPreview(cs.prepared.spec, cs.prepared.resolved, cs.vocab, { busy: !!cs.busy, qty: cs.qty, editing: !!cs.editActorId, portrait: portraitPanel(cs, { busy: !!cs.busy }) + lockPanel(cs, { busy: !!cs.busy }) })
      : itemsPreview(cs.prepared.items, cs.prepared.hits, cs.vocab, { kept: cs.kept, actors, addTo: cs.addTo, busy: !!cs.busy })
  }

  const check = (ok, text) => `<li class="${ok ? 'ok' : 'bad'}"><i class="fa-solid ${ok ? 'fa-circle-check' : 'fa-circle-xmark'}"></i> ${text}</li>`
  const c = info.coteries
  const coteriesLine = !c.available ? '<li class="quiet"><i class="fa-solid fa-circle-minus"></i> Coteries module not active (optional).</li>'
    : c.feeding ? check(true, `Coteries: ${c.count} coterie${c.count === 1 ? '' : 's'} with domain info feeding the memory.`)
      : '<li class="quiet"><i class="fa-solid fa-circle-minus"></i> Coteries feed is switched off (Memory tab).</li>'

  return `
    ${configured ? '' : '<p class="vtm-forge-warn"><i class="fa-solid fa-triangle-exclamation"></i> Set up the AI connection first. <button type="button" data-tab="connection">Open Connection</button></p>'}
    <section class="vtm-forge-card">
      <div class="vtm-forge-modes">${Object.entries(MODES).map(([id, m]) => `<button type="button" class="vtm-forge-mode ${cs.mode === id ? 'active' : ''}" data-mode="${id}" ${cs.busy ? 'disabled' : ''}><i class="fa-solid ${m.icon}"></i> ${m.label}</button>`).join('')}</div>
      <label class="vtm-forge-label">Describe what you need</label>
      <textarea name="request" rows="4" placeholder="${esc(PLACEHOLDER[cs.mode])}" ${cs.busy ? 'disabled' : ''}>${esc(cs.request)}</textarea>
      ${cs.mode === 'spc' ? blueprintBar(cs, { busy: !!cs.busy, generated: !!cs.prepared }) : ''}
      ${optionRows(cs, vocab)}
      ${cs.mode === 'spc' && cs.joinOrg && !cs.editActorId ? `<p class="vtm-forge-hint vtm-forge-join"><i class="fa-solid fa-landmark"></i> Joins <strong>${esc(cs.joinOrg.name)}</strong> as ${esc(cs.joinOrg.rank)} when created. <button type="button" data-act="join-off" title="Make them without joining">×</button></p>` : ''}
      ${cs.mode === 'spc' ? briefPanel(cs.brief, cs.spcType, { busy: !!cs.busy, kind: 'SPC' }) : ''}
      ${cs.mode === 'spc' ? motifsPanel({ busy: !!cs.busy }) : ''}
      ${cs.mode === 'spc' && !cs.editActorId ? nightfeedPanel(cs.nightfeed ??= newNightfeed(), { busy: !!cs.busy }) : ''}
      ${cs.mode === 'spc' && !cs.editActorId ? phonePanel(cs.phone ??= newPhone(), { busy: !!cs.busy }) : ''}
      ${attachRow(cs, !!cs.busy)}
      ${cs.mode === 'spc' ? '<p class="vtm-forge-quiet">Attach a portrait (or pick one below) and leave the description blank to build the SPC from the image alone. The image becomes their portrait unless you choose another.</p>' : ''}
      ${cs.mode === 'spc' && !cs.prepared ? portraitPanel(cs, { busy: !!cs.busy, compact: true }) : ''}
      <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="generate" ${cs.busy || !configured ? 'disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i> ${cs.prepared ? 'Start over' : 'Generate'}</button>
        ${cs.mode === 'spc' && cs.blueprint ? `<label class="vtm-forge-inline" title="Before writing, list the names and facts the blueprint doesn't give and pause so you can fill them in or let the Forge make them up"><input type="checkbox" data-gaps-ask ${cs.askGaps === false ? '' : 'checked'} ${cs.busy ? 'disabled' : ''}> Ask me about missing details first</label>` : ''}</div>
      ${cs.mode === 'spc' ? gapsPanel(cs) : ''}
      ${cs.note && !cs.busy ? `<p class="vtm-forge-hint">${esc(cs.note)}</p>` : ''}
      ${cs.mode === 'spc' && cs.prepared && cs.rulesSince && !cs.busy ? rulesUsedHtml(rulesSummary({ since: cs.rulesSince, check: cs.rulesCheck })) : ''}
      ${cs.busy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(cs.busy)}</p>` : ''}
      ${cs.error ? `<p class="vtm-forge-error">${esc(cs.error)}</p>` : ''}
    </section>
    ${importCard(app, 'create', cs)}
    ${result}
    <details class="vtm-forge-card vtm-forge-ready" ${configured ? '' : 'open'}>
      <summary>Ready check</summary>
      <ul class="vtm-forge-checks">
        ${check(configured, configured ? `AI connection set up (model: ${esc(info.model)}).` : 'AI connection not set up yet.')}
        ${check(info.sectionsInUse > 0, info.sectionsInUse > 0 ? `Chronicle Memory: ${info.sectionsInUse} section${info.sectionsInUse === 1 ? '' : 's'} in use, ${info.lean ? `about ${info.size.tokens.toLocaleString()} tokens in all; each request gets the Always sections plus what bears on it` : `about ${info.size.tokens.toLocaleString()} tokens sent with each request`}${info.loreCount ? `, and passages from ${info.loreCount} journal${info.loreCount === 1 ? '' : 's'} in the Lore library` : ''}.` : 'Chronicle Memory is empty — the AI will have nothing about your chronicle to go on. Add some in the Memory tab.')}
        ${coteriesLine}
      </ul>
      <div class="vtm-forge-row"><button type="button" data-act="toggle-context"><i class="fa-solid fa-eye"></i> ${cs.showContext ? 'Hide' : 'Show'} what the AI will receive</button></div>
      ${cs.showContext ? `${info.lean ? '<p class="vtm-forge-hint">This is the whole memory. Each request gets its Always sections plus only the parts that bear on it, and passages from your journals and the Chronicle Library; the Memory tab\'s <strong>Try a request</strong> shows exactly what one would get.</p>' : ''}<pre class="vtm-forge-context">${esc(info.context || '(nothing yet — add text in the Memory tab)')}</pre>` : ''}
    </details>`
}

/** The live vocabulary, or an empty one if wod5e's registries aren't readable yet. */
function safeVocab (cs) {
  try {
    return cs.vocab ?? liveVocab()
  } catch (err) {
    console.warn(`${MODULE_ID} | couldn't read the wod5e registries`, err)
    return { disciplines: [], attributes: [], skills: [] }
  }
}

// ------------------------------------------------------------------ behaviour

/** Run async work with a status line, showing errors instead of throwing. */
async function run (app, label, work) {
  const cs = app.st.create
  cs.busy = label
  cs.error = ''
  await app.draw()
  try {
    await work()
  } catch (err) {
    console.error(`${MODULE_ID} |`, err)
    cs.error = err.message
  }
  cs.busy = ''
  await app.draw()
}

async function accept (cs, reply, vocab) {
  const raw = extractJson(reply)
  cs.vocab = vocab
  if (cs.mode === 'spc') {
    // The Storyteller's own Type choice (if any) wins over whatever the AI decided — the dropdown
    // is a hard constraint on the finished character, not just a hint the AI might not follow.
    // 0.44.0: a blueprint's exact mechanics are written over the AI's reply, then checked
    const block = lockedBlock(cs.blueprint)
    const closed = cs.blueprint?.mechanics?.closed ?? []
    cs.prepared = await prepareSpc(block ? mergeLocked(raw, block, SPC_SCHEMA, vocab, { closed }) : raw, vocab, { spcType: cs.spcType })
    cs.lockConflicts = block ? lockConflicts(cs.prepared.spec, block, SPC_SCHEMA, vocab, { closed }) : []
    cs.lockAck = false
    // 0.31.0: a name the world already has (an actor, an organization, a lore journal, a coterie), or nearly
    const spec = cs.prepared.spec
    try {
      const clash = nameClashes(spec.name, nameRegistry(), { self: [cs.editActorId].filter(Boolean) }).filter(w => !(spec.warnings ?? []).includes(w))
      if (clash.length) spec.warnings = [...(spec.warnings ?? []), ...clash]
    } catch (err) { console.warn(`${MODULE_ID} | name check`, err) }
  } else {
    cs.prepared = await prepareItems(raw, vocab, { mode: cs.mode, kind: forcedKind(cs) })
    cs.kept = new Set(cs.prepared.items.map((_, i) => i))
  }
}

const placeName = cs => coteriesList().find(c => c.id === cs.coterieId)?.name ?? ''

export function bindCreate (app, root, on, val) {
  const cs = app.st.create
  /** Every redraw first saves what's typed, so a toggle or dropdown never wipes the form. */
  const redraw = () => {
    keep()
    return app.draw()
  }

  /** Read the form back into state before anything redraws it away. */
  const keep = () => {
    for (const f of ['request', 'spcType', 'tier', 'depth', 'kind', 'discipline', 'level', 'coterieId', 'addTo', 'focus']) {
      const v = val(f)
      if (v !== undefined) cs[f] = v
    }
    const n = (name, min, max, fallback) => Math.max(min, Math.min(max, Math.floor(Number(val(name))) || fallback))
    if (val('count') !== undefined) cs.count = n('count', 1, 6, cs.count)
    if (val('qty') !== undefined) cs.qty = n('qty', 1, 30, cs.qty)
  }

  bindAttach(cs, on, redraw)
  bindBrief({
    get: () => cs.brief,
    set: b => { cs.brief = b },
    getType: () => cs.spcType,
    // a pasted Type line sets the form's Type (the form is read back on redraw, so set the dropdown too)
    setType: t => {
      const id = t === 'thinblood' ? 'vampire' : t
      if (!SPC_TYPES[id]) return false
      cs.spcType = id
      const sel = root.querySelector('[name="spcType"]')
      if (sel) sel.value = id
      return SPC_TYPES[id]
    }
  }, on, val, redraw)
  bindNightfeed(() => (cs.nightfeed ??= newNightfeed()), on, redraw)
  bindPhone(() => (cs.phone ??= newPhone()), on, redraw)
  on('[data-act="phone-setup"]', (e, n) => openPhoneSetup(game.actors.get(n.dataset.id)))
  bindPortrait(cs, on, redraw)
  restoreGallery(root, cs)
  bindStyle(on, redraw)
  bindBlueprint(app, 'create', { on, redraw, keep, state: () => cs, stateOf: t => app.st[t], generated: () => cs.prepared?.spec ?? null })
  // the Type decides which brief boxes show
  on('[name="spcType"]', () => redraw(), 'change')

  on('[data-mode]', (e, n) => {
    keep()
    cs.mode = n.dataset.mode
    cs.kind = ''
    resetResults(cs)
    cs.vocab = null
    redraw()
  })
  on('[data-act="toggle-context"]', () => {
    cs.showContext = !cs.showContext
    redraw()
  })

  const generate = () => {
    keep()
    const hasImage = cs.attachments.some(a => a.kind === 'image' && a.dataUrl) || (!!cs.portraitPath && !cs.portraitOff && cs.portraitToAi !== false)
    const briefed = cs.mode === 'spc' && hasBrief(cs.brief, cs.spcType)
    if (!cs.request.trim() && !briefed && !(cs.mode === 'spc' && cs.blueprint)) {
      if (cs.mode === 'spc' && hasImage) {
        cs.request = 'Build this SPC from the attached portrait alone: infer their likely concept, role, age and personality from what the image shows, and invent a fitting name.'
      } else {
        cs.error = cs.mode === 'spc' ? 'Describe what you need, or attach a portrait and leave this blank to build the SPC from the image alone.' : 'Describe what you need first.'
        return redraw()
      }
    }
    // 0.67.0: a blueprint SPC pauses to ask about missing names and facts (once per request)
    if (cs.mode === 'spc' && cs.blueprint && cs.askGaps !== false) {
      const key = gapKey(spcBaseRequest(cs))
      if (cs.gapsFor !== key) {
        let ready = false
        return run(app, 'Checking which names and facts the blueprint leaves out…', async () => {
          cs.gapQuestions = []
          cs.gapAnswers = {}
          try {
            const reply = await chat(gapQuestionMessages(spcBaseRequest(cs), { city: chronicleCity() }), { area: areaOf(cs), usePreset: false, motifs: false, temperature: 0.2, timeout: 120000 })
            cs.gapQuestions = parseGapQuestions(extractJson(reply))
          } catch (err) {
            console.error(`${MODULE_ID} | missing-details check`, err)
          }
          cs.gapsFor = key
          cs.gapsPending = cs.gapQuestions.length > 0
          ready = !cs.gapsPending
        }).then(() => (ready ? generate() : null))
      }
    }
    cs.gapsPending = false
    return run(app, `Writing the ${MODES[cs.mode].label}…`, async () => {
      // 0.56.0: everything sent from here on is this draft's, for the Rules used readout
      cs.rulesSince = Date.now()
      cs.rulesCheck = null
      const vocab = await withLibrary(liveVocab())
      const c = getConnection()
      const disciplineName = cs.mode === 'power' ? vocab.disciplines.find(d => d.id === cs.discipline)?.name ?? '' : ''
      const request = cs.mode === 'spc' ? [spcBaseRequest(cs), cs.gapsFor === gapKey(spcBaseRequest(cs)) ? gapAnswersBlock(cs.gapQuestions, cs.gapAnswers) : ''].filter(Boolean).join('\n\n') : cs.request
      const about = [cs.request, cs.mode === 'spc' ? `${cs.spcType} ${cs.tier}\n${briefAbout(cs.brief, cs.spcType)}` : [MODES[cs.mode].label, disciplineName, cs.level ? `level ${cs.level}` : ''].filter(Boolean).join(' ')].join('\n')
      const { text: base } = await requestContext({ about, place: coterieBlock(cs.coterieId), notes: c.notes })
      // 0.52.0: the people and places the request names, with their sheets, journals, bonds, map pins and property records
      const known = cs.mode === 'spc' ? worldFactsFor(request, { selfId: cs.editActorId ?? '' }).text : ''
      const context = known ? `${base}\n\n${known}` : base
      const system = cs.mode === 'spc' ? spcSystemPrompt(vocab) : itemSystemPrompt(vocab)
      // 0.31.0: a new power is measured against real powers of the same Discipline and level
      const cal = cs.mode === 'power' && disciplineName && cs.level ? await calibrationContext({ discipline: disciplineName, level: cs.level }) : { text: '', picks: [] }
      // 0.38.0: an SPC gets real names (Name Bridge): it chooses its own from a few, anyone it names takes the rest
      const names = cs.mode === 'spc' ? await takeRealNames({ request: requestForNames(cs.request, cs.brief, cs.spcType), cast: 3, choose: chooseNamePages, charType: cs.spcType, city: chronicleCity() }) : { pool: [], note: '' }
      const user = cs.mode === 'spc'
        ? buildSpcRequest({ request, spcType: cs.spcType, tier: cs.tier, depth: cs.depth, context, realNames: namesBlock(names.pool), focus: cs.focus, motifs: getMotifs() })
        : buildItemRequest({ request: cs.request, kind: forcedKind(cs), discipline: disciplineName, level: cs.level, count: cs.count, context, calibration: cal.text })
      // 0.48.0: the portrait goes first, and the appearance is written from it
      const sent = cs.mode === 'spc' ? await aiAttachments(cs) : { attachments: cs.attachments, portrait: false }
      const userText = sent.portrait ? user.replace(/\n?Return the JSON object only\.$/, `\n${portraitLine('bio.appearance')}\nReturn the JSON object only.`) : user
      const messages = [{ role: 'system', content: system }, { role: 'user', content: withAttachments(userText, sent.attachments) }]
      cs.portraitChanged = false
      let reply = ''
      try {
        reply = await chat(messages, { area: areaOf(cs) })
      } finally {
        if (names.pool.length) await settleRealNames(names.pool, reply, '')
      }
      // 0.48.0: a name the request gave wins over any other the AI chose (fixed in the reply itself, so revisions keep it)
      if (cs.mode === 'spc' && names.given) {
        const obj = extractJson(reply)
        if (obj && typeof obj === 'object' && !keepsGivenName(obj.name, names.given)) reply = JSON.stringify({ ...obj, name: names.given })
      }
      resetResults(cs)
      await accept(cs, reply, vocab)
      const spcName = cs.mode === 'spc' ? cs.prepared?.spec?.name ?? '' : ''
      const namesLine = [names.note, names.pool.some(p => p.role === 'main') && spcName && !usedOffered(spcName, names.pool) ? `The AI did not take one of the real names offered for "${spcName}".` : ''].filter(Boolean).join(' ')
      cs.history = [...messages, { role: 'assistant', content: reply }]
      await checkSpcWorld()
      await rewriteSpcMotifs()
      cs.prompt = request
      cs.place = placeName(cs)
      cs.calibrated = cal.picks.map(p => p.name)
      cs.note = [cal.picks.length ? `Measured against ${cal.picks.length} real ${disciplineName} level ${cs.level} power${cal.picks.length === 1 ? '' : 's'}: ${cs.calibrated.join(', ')}.` : '', namesLine].filter(Boolean).join(' ')
    })
  }
  /**
   * 0.52.0: what the SPC says about people and places already in the chronicle is checked against
   * their sheets, journals, bonds, map pins and property records, and corrected in one patch.
   */
  async function checkSpcWorld () {
    if (cs.mode !== 'spc' || !cs.prepared?.spec) return
    const spec = cs.prepared.spec
    const check = worldFixInstruction(worldFactsFor(JSON.stringify(spec), { selfName: spec.name, selfId: cs.editActorId ?? '' }))
    const base = check ? lastJson(cs.history, extractJson) : null
    if (!base) return
    cs.busy = 'Checking what it says about people and places already in the chronicle…'
    await app.draw()
    try {
      const reply = await chat([...cs.history, { role: 'user', content: buildPatchRevision(check, 'the SPC above') }], { area: 'forge.spc' })
      const { merged, fields } = applyPatch(base, extractJson(reply))
      if (!fields?.length) return
      await accept(cs, JSON.stringify(merged), cs.vocab ?? liveVocab())
      cs.history = compactHistory(cs.history, merged)
    } catch (err) { console.error(`${MODULE_ID} |`, err) }
  }

  /**
   * 0.45.0: any SPC text that still uses a banned motif (style.js) is rewritten once, alone; whatever
   * is left after that is flagged on the preview.
   */
  async function rewriteSpcMotifs () {
    if (cs.mode !== 'spc' || !cs.prepared?.spec) return
    const motifs = getMotifs()
    const hits = spcMotifHits(cs.prepared.spec, motifs)
    if (hits.length) {
      const base = lastJson(cs.history, extractJson)
      if (base) {
        cs.busy = 'Rewriting passages that use a banned word or phrase…'
        await app.draw()
        try {
          const reply = await chat([...cs.history, { role: 'user', content: buildPatchRevision(motifRewriteInstruction(hits, motifs), 'the SPC above') }], { area: 'forge.spc' })
          const { merged } = applyPatch(base, extractJson(reply))
          await accept(cs, JSON.stringify(merged), cs.vocab ?? liveVocab())
          cs.history = compactHistory(cs.history, merged)
        } catch (err) { console.error(`${MODULE_ID} |`, err) }
      }
    }
    const left = spcMotifHits(cs.prepared.spec, motifs)
    // 0.56.0: what the check found, for the Rules used readout
    cs.rulesCheck = styleCheck(hits, left)
    for (const h of left) cs.prepared.spec.warnings.push(`${h.label} still uses a banned motif (${h.hits.join(', ')}); Revise it, or edit the list under Keep out of the writing.`)
  }

  on('[data-act="generate"]', generate)
  on('[data-gaps-ask]', (e, n) => { cs.askGaps = n.checked }, 'change')
  on('[data-gap]', (e, n) => { (cs.gapAnswers[n.dataset.gap] ??= {}).value = n.value }, 'input')
  on('[data-gap-choice]', (e, n) => { (cs.gapAnswers[n.dataset.gapChoice] ??= {}).choice = n.value }, 'change')
  on('[data-act="gaps-go"]', () => generate())
  on('[data-act="gaps-cancel"]', () => { cs.gapsPending = false; cs.gapsFor = ''; redraw() })
  on('[data-act="regenerate"]', generate)

  on('[data-act="revise"]', () => {
    keep()
    const instruction = val('revise')?.trim()
    if (!instruction) {
      cs.error = 'Say what to change first.'
      return redraw()
    }
    return run(app, 'Revising…', async () => {
      // 0.31.0: an SPC comes back as only the fields that change, merged into what is on screen
      const base = cs.mode === 'spc' ? lastJson(cs.history, extractJson) : null
      if (!base) {
        const messages = [...cs.history, { role: 'user', content: buildRevision(instruction, cs.mode === 'spc' ? 'the SPC above' : 'the item(s) above') }]
        const reply = await chat(messages, { area: areaOf(cs) })
        await accept(cs, reply, cs.vocab ?? liveVocab())
        cs.history = [...messages, { role: 'assistant', content: reply }]
        cs.note = ''
        return
      }
      cs.rulesCheck = null
      const reply = await chat([...cs.history, { role: 'user', content: buildPatchRevision(instruction, 'the SPC above') }], { area: 'forge.spc' })
      const { merged, fields } = applyPatch(base, extractJson(reply))
      await accept(cs, JSON.stringify(merged), cs.vocab ?? liveVocab())
      cs.history = compactHistory(cs.history, merged)
      await checkSpcWorld()
      // 0.56.0: a revision is checked for banned words and phrases too
      await rewriteSpcMotifs()
      cs.note = changedLine(fields)
    })
  })

  // 0.48.0: rewrite only the appearance from the portrait on screen (after a new pick, or for an edited actor)
  on('[data-act="portrait-describe"]', () => {
    keep()
    if (cs.mode !== 'spc' || !cs.prepared?.spec) return
    return run(app, 'Describing their looks from the portrait…', async () => {
      const p = await portraitForAi(cs, { force: true })
      if (!p) throw new Error("Couldn't read the portrait image. Pick it again, or attach it with the paperclip.")
      const instruction = describeFromPortrait('only bio.appearance')
      const base = lastJson(cs.history, extractJson)
      if (!base) {
        const messages = [...cs.history, { role: 'user', content: withAttachments(buildRevision(instruction, 'the SPC above'), [p]) }]
        const reply = await chat(messages, { area: 'forge.spc' })
        await accept(cs, reply, cs.vocab ?? liveVocab())
        cs.history = [...messages, { role: 'assistant', content: reply }]
      } else {
        const reply = await chat([...cs.history, { role: 'user', content: withAttachments(buildPatchRevision(instruction, 'the SPC above'), [p]) }], { area: 'forge.spc' })
        const { merged } = applyPatch(base, extractJson(reply))
        await accept(cs, JSON.stringify(merged), cs.vocab ?? liveVocab())
        cs.history = compactHistory(cs.history, merged)
      }
      cs.portraitChanged = false
      cs.note = 'Rewrote only their appearance, from the portrait.'
    })
  })

  on('[data-act="create"]', () => {
    keep()
    const editing = cs.mode === 'spc' && cs.editActorId
    if (cs.mode === 'spc' && lockBlocks(cs)) {
      cs.error = 'Some locked mechanics from the blueprint aren\'t on this draft. Read the list above the actions and tick the box to create it anyway, or Revise it.'
      return redraw()
    }
    return run(app, editing ? 'Saving changes…' : cs.mode === 'spc' ? (cs.qty > 1 ? `Creating ${cs.qty} actors…` : 'Creating the actor…') : 'Creating…', async () => {
      // 0.42.0: the picked portrait, else the attached source image (saved into the SPC portraits folder)
      const img = cs.mode === 'spc' ? await resolvePortrait(cs) : ''
      const meta = { vocab: cs.vocab, prompt: cs.prompt, model: getConnection().model, place: cs.place, img }
      if (cs.mode === 'spc') {
        if (editing) {
          const actor = game.actors.get(cs.editActorId)
          if (!actor) throw new Error('That actor no longer exists.')
          await updateSpcActor(actor, cs.prepared.spec, meta)
          await stampActor(actor, cs)
          if (cs.rulesSince) await keepRules(actor, rulesSummary({ since: cs.rulesSince, check: cs.rulesCheck }))
          cs.created = { kind: 'spc', actor, group: [], edited: true }
          cs.editActorId = ''
        } else {
          // 0.41.0: the Nightfeed account choice rides on the new actor; Nightfeed writes it
          const { actor, group } = await commitSpc(cs.prepared, { ...meta, qty: cs.qty, flags: feedFlags(cs.nightfeed) })
          cs.created = { kind: 'spc', actor, group }
          for (const a of [actor, ...group]) await stampActor(a, cs)
          // 0.62.0: Phone & city (number, contacts, pins, Airbnb, Tinder) for the first one only
          cs.created.phone = await setupNewActor(actor, cs.phone, { coterieId: cs.coterieId })
          if (cs.created.phone.length && group.length) cs.created.phone.push({ ok: false, app: 'calls', text: `Only ${actor.name} got the phone setup; the copies have their own numbers and nothing else.` })
          if (cs.rulesSince) await keepRules([actor, ...group], rulesSummary({ since: cs.rulesSince, check: cs.rulesCheck }))
          // 0.40.0: a new member made from the Register joins its organization, with their rank
          if (cs.joinOrg) {
            const j = cs.joinOrg
            cs.joinOrg = null
            try {
              await addMembers(j.id, [actor.id, ...group.map(a => a.id)], { ranks: Object.fromEntries([actor, ...group].map(a => [a.id, j.rank])) })
              cs.note = `${actor.name} joined ${j.name} as ${j.rank}.`
            } catch (err) { console.warn(`${MODULE_ID} | joining the organization`, err); cs.error = `Created, but couldn't add them to ${j.name}: ${err.message}` }
          }
        }
      } else {
        const items = cs.prepared.items.filter((_, i) => cs.kept.has(i))
        const { docs, actor } = await commitItems(items, meta, cs.addTo)
        cs.created = { kind: 'items', docs, actor }
      }
    })
  })

  on('[data-act="join-off"]', () => { cs.joinOrg = null; redraw() })
  on('[data-act="discard"]', () => {
    resetResults(cs)
    cs.editActorId = ''
    redraw()
  })
  on('[data-act="another"]', () => {
    resetResults(cs)
    cs.request = ''
    cs.qty = 1
    cs.attachments = []
    cs.editActorId = ''
    cs.phone = newPhone()
    cs.blueprint = null
    cs.lockConflicts = []
    cs.lockAck = false
    cs.portraitPath = ''
    cs.portraitOff = false
    cs.currentImg = ''
    app.draw()
  })

  // ---- item previews
  on('[data-item-discipline]', (e, n) => {
    const item = cs.prepared?.items[Number(n.dataset.itemDiscipline)]
    if (!item) return
    item.discipline = n.value
    item.warnings = item.warnings.filter(w => !/isn't a Discipline/.test(w))
    redraw()
  }, 'change')
  on('[data-keep]', (e, n) => {
    const i = Number(n.dataset.keep)
    if (n.checked) cs.kept.add(i)
    else cs.kept.delete(i)
    redraw()
  }, 'change')

  // ---- after creation
  on('[data-act="open-actor"]', (e, n) => game.actors.get(n.dataset.id)?.sheet.render(true))
  on('[data-act="open-item"]', (e, n) => game.items.get(n.dataset.id)?.sheet.render(true))
  on('[data-act="more"]', async (e, n) => {
    const actor = game.actors.get(n.dataset.id)
    const count = Math.max(1, Math.floor(Number(val('more'))) || 1)
    cs.more = count
    if (!actor) return
    try {
      const made = await makeCopies(actor, count, { numberFirst: true })
      cs.created.group = [...cs.created.group, ...made]
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      cs.error = `Couldn't make copies: ${err.message}`
    }
    redraw()
  })

  // Sent here from a profile's cast: start writing right away
  if (cs.autostart) {
    cs.autostart = false
    setTimeout(generate, 0)
  }
}

