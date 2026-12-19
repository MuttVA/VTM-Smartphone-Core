/**
 * VtM Chronicle Suite — Forge: the Profile tab
 *
 * Book-ready character profiles in two AI steps, so the prose can never
 * contradict the mechanics and neither reply is huge:
 *   1. the character SHEET (Attributes, Skills, Disciplines, Advantages...);
 *   2. the PROSE profile, written against that sheet as locked data.
 * If step 2 fails, the sheet is kept and only the prose is retried. The result
 * can become a real actor, a two-page journal (book text + a GM-only
 * Storyteller Utility page), or Markdown copied for the manuscript.
 */

import { titledName } from './spec-item.js'
import { MODULE_ID, chat, extractJson, getConnection, isConfigured } from './ai.js'
import { coteriesList, coterieBlock, addSection, updateSection } from './memory.js'
import { requestContext } from './context.js'
import { liveVocab } from './vocab.js'
import { withLibrary } from './library-menu.js'
import { sheetSystemPrompt, buildSheetRequest, profileSystemPrompt, buildProfileRequest, buildSheetPatch, buildProfilePatch, tightenInstruction, sheetForProse } from './prompts-profile.js'
import { CHAR_TYPES, AGE_CLASSES, POWER_TIERS, normalizeSheet, checkSheet, summarizeSheet } from './spec-sheet.js'
import { DETAIL, profileTier, normalizeProfile, checkProfile, profileBlocks, blocksToHtml, condenseProfile } from './spec-profile.js'
import { statRows, statPatch, statValue } from './stat-edit.js'
import { conversionStart, moveActorLinks } from './convert-world.js'
import { resolveSheetItems, createProfileActor, createProfileJournal, profileMarkdown, updateProfileActor } from './build-profile.js'
import { mark } from './preview-spc.js'
import { mergePatch, mergeProfilePatch, patchIsEmpty, patchedFields } from './patch.js'
import { castMembers, castRequestText } from './cast.js'
import { startSpc } from './create-tab.js'
import { withAttachments } from './attachments.js'
import { attachRow, bindAttach } from './attach-ui.js'
import { takeRealNames, settleRealNames, namesBlock, usedOffered, keepsGivenName } from './names.js'
import { chronicleCity } from './chronicle.js'
import { arrivalInstruction, includeInstruction, customPowerCheck } from './arrival.js'
import { gapQuestionMessages, parseGapQuestions, gapAnswersBlock, gapKey, gapsPanel } from './gaps-ask.js'
import { worldFactsFor, worldFixInstruction } from './places-facts.js'
import { newBrief, requestWithBrief, requestForNames, briefAbout, hasBrief, includeLines } from './brief.js'
import { briefPanel, bindBrief } from './brief-ui.js'
import { newNightfeed, nightfeedPanel, bindNightfeed, feedFlags } from './nightfeed-ui.js'
import { newPhone, phonePanel, bindPhone, setupNewActor, phoneDoneText, openPhoneSetup } from './phone-ui.js'
import { portraitPanel, bindPortrait, restoreGallery, resolvePortrait, aiAttachments, portraitForAi, portraitLine, describeFromPortrait } from './portrait.js'
import { blueprintRequestText, lockedBlock } from './blueprint.js'
import { mergeLocked, lockConflicts, sheetIsComplete, sheetGaps, SHEET_SCHEMA } from './blueprint-lock.js'
import { blueprintBar, importCard, lockPanel, lockBlocks, bindBlueprint, stampActor } from './blueprint-ui.js'
import { DEFAULT_FOCUS, profileMotifHits, motifRewriteInstruction, styleCheck } from './style.js'
import { rulesSummary, rulesUsedHtml, keepRules } from './rules-ui.js'
import { focusSelect, motifsPanel, bindStyle, getMotifs } from './style-ui.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

const chooseNamePages = messages => chat(messages, { json: true, temperature: 0.4, timeout: 60000, area: 'background.names' }) // 0.38.1: the AI picks the Real Names pages that match the character

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

const PLACEHOLDER = 'e.g. A Ventrue ancilla who runs a high-roller casino host desk on the Strip and quietly launders for the Prince\'s court, hiding a debt to a Brujah she once betrayed.'

export function newProfileState () {
  return {
    request: '', detail: 'major', charType: 'vampire', ageClass: '', powerTier: 'average', coterieId: '', scope: 'auto',
    busy: '', error: '', note: '', prepared: null, vocab: null, sheetHistory: [], profileHistory: [], sheetRaw: null, profileRaw: null, prompt: '', place: '', results: [],
    attachments: [], parked: [], autostart: false, editActorId: '', portraitPath: '', portraitOff: false, portraitChanged: false, currentImg: '', statEdit: '', brief: newBrief(), nightfeed: newNightfeed(), phone: newPhone(),
    blueprint: null, lockConflicts: [], lockAck: false, focus: DEFAULT_FOCUS, convertFrom: '', convertName: '',
    // 0.67.0: ask about missing names and facts before writing
    askGaps: true, gapsFor: '', gapsPending: false, gapQuestions: [], gapAnswers: {}
  }
}

const reset = ps => {
  ps.prepared = null
  ps.sheetHistory = []
  ps.profileHistory = []
  ps.sheetRaw = null
  ps.profileRaw = null
  ps.results = []
  ps.error = ''
  ps.note = ''
  ps.statEdit = ''
  ps.rulesSince = 0
  ps.rulesCheck = null
}

/** A draft can be set aside (to build someone it mentions) and resumed later, so following the chain never loses work. */
const SNAPSHOT = ['prepared', 'sheetHistory', 'profileHistory', 'sheetRaw', 'profileRaw', 'prompt', 'place', 'results', 'request', 'detail', 'charType', 'ageClass', 'powerTier', 'coterieId', 'attachments', 'editActorId', 'portraitPath', 'portraitOff', 'currentImg', 'brief', 'nightfeed', 'phone', 'blueprint', 'lockConflicts', 'lockAck', 'focus']
const park = ps => {
  if (ps.prepared) ps.parked.push(Object.fromEntries(SNAPSHOT.map(k => [k, ps[k]])))
}

const existingNames = (ps = {}) => chronicleActors().filter(a => a.id !== ps.convertFrom).map(a => a.name)

/**
 * Fill the Profile tab with a request from elsewhere (the Register's "To create" list), setting
 * any draft in progress aside first. Not sent: the Storyteller checks the type and importance.
 */
export function startProfile (ps, { request, detail = 'notable', charType = 'vampire' }) {
  park(ps)
  reset(ps)
  Object.assign(ps, { request, detail: profileTier(detail), charType, ageClass: '', attachments: [], editActorId: '', convertFrom: '', convertName: '', portraitPath: '', portraitOff: false, portraitChanged: false, currentImg: '', autostart: false, brief: newBrief(), blueprint: null, lockConflicts: [], lockAck: false })
}

/**
 * 0.53.0: turn a Quick SPC into a full character. The tab is filled with the SPC as it stands; saving
 * makes a new actor and moves every suite link from the old one to it (convert-world.js).
 */
export function startConversion (ps, actor, vocab) {
  const c = conversionStart(actor, vocab)
  startProfile(ps, { request: c.request, detail: 'notable', charType: c.charType })
  Object.assign(ps, { convertFrom: actor.id, convertName: c.name, portraitPath: c.img && !/mystery-man/.test(c.img) ? c.img : '', currentImg: c.img || '' })
}

/**
 * Pull an existing Forge-made profile actor's sheet and profile back into this
 * tab, as if generation had just finished, so it can be revised (with a
 * synthetic conversation history standing in for the original, which isn't
 * kept between sessions) and re-saved onto the SAME actor.
 */
export async function startEditProfile (ps, actor, vocab) {
  const sheet = actor.getFlag(MODULE_ID, 'sheet')
  const profile = actor.getFlag(MODULE_ID, 'profile')
  if (!sheet || !profile) throw new Error(`${actor.name} has no Forge data to edit — it predates this feature, or wasn't made by the Forge.`)
  reset(ps)
  ps.convertFrom = ''
  ps.convertName = ''
  const sheetJson = JSON.stringify(sheet)
  const profileJson = JSON.stringify(profile)
  const tier = profileTier(actor.getFlag(MODULE_ID, 'tier'))
  Object.assign(ps, {
    vocab, charType: sheet.charType, ageClass: sheet.ageClass, powerTier: sheet.powerTier || 'average', detail: tier, coterieId: '', attachments: [], portraitPath: '', portraitOff: false, portraitChanged: false, currentImg: actor.img || '', scope: 'auto', brief: newBrief(), blueprint: null, lockConflicts: [], lockAck: false,
    request: actor.getFlag(MODULE_ID, 'prompt') || `Editing ${actor.name}.`,
    prompt: actor.getFlag(MODULE_ID, 'prompt') || '', place: actor.getFlag(MODULE_ID, 'place') || '',
    sheetRaw: sheet, profileRaw: profile,
    prepared: { sheet, resolved: await resolveSheetItems(sheet), profile },
    sheetHistory: [
      { role: 'system', content: sheetSystemPrompt(vocab, sheet.powerTier) },
      { role: 'user', content: `Here is the existing character sheet to edit:\n${sheetJson}` },
      { role: 'assistant', content: sheetJson }
    ],
    profileHistory: [
      { role: 'system', content: profileSystemPrompt(tier) },
      { role: 'user', content: `Here is the locked character sheet and the existing profile to edit:\n${sheetForProse(sheet, vocab)}\n\nExisting profile:\n${profileJson}` },
      { role: 'assistant', content: profileJson }
    ],
    editActorId: actor.id
  })
}

// ------------------------------------------------------------------- drawing

const options = (list, selected, any) => `${any ? `<option value="">${any}</option>` : ''}${list.map(([v, l]) => `<option value="${esc(v)}" ${String(selected) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}`

function itemTicks (prepared, vocab) {
  const r = prepared.resolved
  const discName = id => vocab.disciplines.find(d => d.id === id)?.name ?? id
  const rows = [
    ...(r.clan ? [`Clan: ${esc(r.clan.name)} ${mark(r.clan.hit)}`] : []),
    ...(r.predator ? [`Predator type: ${esc(r.predator.name)} ${r.predator.hit ? mark(r.predator.hit) : '<span class="vtm-forge-quiet">(noted in the biography)</span>'}`] : []),
    ...r.powers.map(p => `<span class="vtm-forge-lvl">Lv ${p.spec.level}</span> ${esc(p.spec.name)} <em>(${esc(discName(p.discipline))})</em> ${mark(p.hit)}`),
    ...r.advantages.map(a => `${esc(titledName(a.spec))} <em>(${a.spec.kind}, ${a.spec.points})</em> ${mark(a.hit)}`),
    ...r.equipment.map(e => `${esc(e.spec.name)} <em>(${e.spec.kind})</em> ${mark(e.hit)}`)
  ]
  return rows.length ? `<details class="vtm-forge-bio"><summary>What will be built on the sheet (${rows.length})</summary><ul class="vtm-forge-items">${rows.map(x => `<li>${x}</li>`).join('')}</ul></details>` : ''
}

/** The people this profile invented, each a click from a full profile or a quick SPC. */
function castCard (ps) {
  const { sheet, profile } = ps.prepared
  if (!profile) return ''
  const members = castMembers(profile, sheet, existingNames())
  if (!members.length) return ''
  const busy = ps.busy ? 'disabled' : ''
  const rows = members.map((m, i) => `<li class="vtm-forge-cast">
    <div><strong>${esc(m.name)}</strong>${m.role ? ` <em>(${esc(m.role)})</em>` : ''} <span class="vtm-forge-tag ${m.importance}">${m.importance}</span>
      <div class="vtm-forge-desc">${esc(m.brief)}</div></div>
    ${m.exists
    ? '<span class="vtm-forge-found"><i class="fa-solid fa-circle-check"></i> already in your world</span>'
    : `<div class="vtm-forge-row"><select name="castType${i}" ${busy} title="What they are">${options(Object.entries(CHAR_TYPES), m.type)}</select>
        <button type="button" ${m.importance === 'major' ? 'class="vtm-forge-primary"' : ''} data-act="cast-full" data-cast="${i}" ${busy} title="A full sheet and book profile, in two steps"><i class="fa-solid fa-book-open"></i> Full profile</button>
        <button type="button" ${m.importance === 'minor' ? 'class="vtm-forge-primary"' : ''} data-act="cast-spc" data-cast="${i}" ${busy} title="A quick SPC stat block on the Create tab"><i class="fa-solid fa-user-secret"></i> Quick SPC</button></div>`}
  </li>`).join('')
  return `<div class="vtm-forge-cardlet"><h4><i class="fa-solid fa-people-group"></i> Cast this profile created (${members.length})</h4>
    <p class="vtm-forge-hint">Build the people it names, so the cast stays connected. What this profile says about each one is passed along, so they agree with it. This draft is set aside, not lost.</p>
    <ul class="vtm-forge-castlist">${rows}</ul></div>`
}

/**
 * The stat block in the book's order, every value a button: click one to change just that value
 * (an Attribute, a Skill and its specialties, a Discipline's dots, Generation, Blood Potency...)
 * without asking the AI to revise anything. Health and Willpower follow from the Attributes.
 */
function statBlock (ps) {
  const { sheet } = ps.prepared
  const busy = !!ps.busy
  const startValue = p => { const v = statValue(sheet, p); return v === '0' ? '1' : v } // a newly added Skill or Discipline starts at 1
  const chip = it => {
    if (!it.path) return `${it.name ? `${esc(it.name)} ` : ''}${esc(it.value)}`
    if (ps.statEdit === it.path) {
      return `<span class="vtm-forge-statedit">${it.name ? `${esc(it.name)} ` : ''}<input type="text" name="statValue" data-path="${esc(it.path)}" value="${esc(startValue(it.path))}" size="${Math.max(3, Math.min(40, String(it.value).length + 2))}">
        <button type="button" data-act="stat-save" title="Save (Enter)"><i class="fa-solid fa-check"></i></button><button type="button" data-act="stat-cancel" title="Cancel (Esc)"><i class="fa-solid fa-xmark"></i></button></span>`
    }
    return `${it.name ? `${esc(it.name)} ` : ''}<button type="button" class="vtm-forge-stat" data-act="stat-edit" data-path="${esc(it.path)}" ${busy ? 'disabled' : ''} title="Click to change only this">${esc(it.value)}</button>`
  }
  const pending = ps.statEdit && !statRows(sheet, ps.vocab).some(r => [...(r.items ?? []), ...(r.groups ?? []).flat()].some(it => it.path === ps.statEdit))
  const rows = statRows(sheet, ps.vocab).map(r => {
    let body = r.groups ? r.groups.filter(g => g.length).map(g => g.map(chip).join(', ')).join('; ') : r.items.map((it, i) => (r.label === 'Embraced' && i === 1 ? `(Born ${chip({ ...it, name: '' })})` : chip(it))).join(r.label === 'Embraced' ? ' ' : ', ')
    if (pending && r.add && ps.statEdit.startsWith(`${r.add.group}.`)) {
      const id = ps.statEdit.split('.')[1]
      body += `${body ? ', ' : ''}${chip({ name: r.add.options.find(o => o[0] === id)?.[1] ?? id, value: '1', path: ps.statEdit })}`
    } else if (r.add?.options.length) {
      body += ` <select name="statAdd" data-group="${r.add.group}" ${busy ? 'disabled' : ''} title="Add one"><option value="">+ add</option>${r.add.options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>`
    }
    return `<p><strong>${esc(r.label)}:</strong> ${body}</p>`
  }).join('')
  return `<h3>TRAITS</h3><div class="vtm-forge-statblock">${rows}<p class="vtm-forge-hint"><i class="fa-solid fa-hand-pointer"></i> Click any value to change just that. Convictions and Touchstones change through Revise.</p></div>`
}

function preview (ps) {
  const { sheet, profile } = ps.prepared
  const vocab = ps.vocab
  const busy = ps.busy ? 'disabled' : ''
  const done = key => ps.results.some(r => r.key === key)
  const warnings = [...sheet.warnings, ...checkSheet(sheet, { existingNames: existingNames() }), ...(profile ? checkProfile(profile, sheet, ps.detail) : []), ...profileMotifHits(profile, getMotifs('forge.profile.prose')).map(h => `${h.label} still uses a banned motif (${h.hits.join(', ')}); Revise it, or edit the list under Keep out of the writing.`)]

  let book = ''
  if (profile) {
    const pub = profileBlocks(sheet, profile, vocab, { stOnly: false, stats: false })
    const full = profileBlocks(sheet, profile, vocab, { stOnly: true, stats: false })
    const st = full.slice(pub.length)
    book = `<div class="vtm-forge-book">${blocksToHtml(pub)}${statBlock(ps)}${profile.statNote ? `<p><strong>Note:</strong> ${esc(profile.statNote)}</p>` : ''}</div>${st.length ? `<div class="vtm-forge-gm vtm-forge-book"><h4><i class="fa-solid fa-lock"></i> GM only</h4>${blocksToHtml(st)}</div>` : ''}`
  } else {
    book = `<p class="vtm-forge-warn"><i class="fa-solid fa-triangle-exclamation"></i> The character sheet is ready, but its profile hasn't been written yet. <button type="button" data-act="write-profile" ${busy}><i class="fa-solid fa-feather-pointed"></i> Write the profile</button></p><div class="vtm-forge-book">${statBlock(ps)}</div>`
  }

  return `<section class="vtm-forge-card vtm-forge-preview">
    <div class="vtm-forge-head"><div class="vtm-forge-headtext"><h3>${esc(sheet.name)}${sheet.alias ? ` <small>“${esc(sheet.alias)}”</small>` : ''}</h3><small>${esc(summarizeSheet(sheet))}${sheet.concept ? ` · ${esc(sheet.concept)}` : ''}</small></div></div>
    ${portraitPanel(ps, { busy: !!ps.busy })}
    ${lockPanel(ps, { busy: !!ps.busy })}
    ${warnings.length ? `<ul class="vtm-forge-warnlist">${warnings.map(w => `<li><i class="fa-solid fa-triangle-exclamation"></i> ${esc(w)}</li>`).join('')}</ul>` : ''}
    ${itemTicks(ps.prepared, vocab)}
    ${book}
    ${castCard(ps)}
    ${ps.results.length ? `<ul class="vtm-forge-results">${ps.results.map(r => `<li><i class="fa-solid fa-circle-check"></i> ${esc(r.text)}${r.action ? ` <button type="button" data-act="${r.action}" data-id="${esc(r.id)}"><i class="fa-solid fa-arrow-up-right-from-square"></i> Open</button>` : ''}</li>`).join('')}</ul>` : ''}
    <div class="vtm-forge-refine"><label class="vtm-forge-label"><i class="fa-solid fa-wand-magic-sparkles"></i> Not quite right?</label>
      <p class="vtm-forge-hint">Describe the change in plain words — everything else stays the same.</p>
      <div class="vtm-forge-row"><input type="text" name="revise" placeholder="e.g. make her Toreador, give her a rival in the Anarchs, trim the mortal years" ${busy}>
        <select name="scope" ${busy} title="Only the parts that need to change are rewritten"><option value="auto" ${ps.scope === 'auto' ? 'selected' : ''}>Let the Forge decide</option><option value="prose" ${ps.scope === 'prose' ? 'selected' : ''}>Profile text only</option></select>
        <button type="button" data-act="revise" ${busy}><i class="fa-solid fa-pen-to-square"></i> Revise</button></div>
      ${profile && tightenInstruction(profile, ps.detail) ? `<div class="vtm-forge-row"><button type="button" data-act="tighten" ${busy} title="Shorten only the fields that ran over their own length guidance, by exactly how much they're over — not a fresh guess at a word count"><i class="fa-solid fa-compress"></i> Tighten to length</button></div>` : ''}</div>
    <div class="vtm-forge-row vtm-forge-actions">
      <button type="button" class="vtm-forge-primary" data-act="create-actor" ${busy || done('actor') ? 'disabled' : ''}><i class="fa-solid ${ps.editActorId ? 'fa-floppy-disk' : 'fa-user-plus'}"></i> ${done('actor') ? (ps.editActorId ? 'Saved' : 'Actor created') : ps.editActorId ? 'Save changes' : ps.convertFrom ? `Create full ${esc(CHAR_TYPES[sheet.charType].toLowerCase())}, replacing the SPC` : `Create ${esc(CHAR_TYPES[sheet.charType].toLowerCase())} actor`}</button>
      <button type="button" data-act="create-journal" ${busy || !profile || done('journal') ? 'disabled' : ''}><i class="fa-solid fa-book"></i> ${done('journal') ? 'Journal created' : 'Create journal'}</button>
      <button type="button" data-act="save-memory" ${busy || !profile || done('memory') ? 'disabled' : ''} title="Add a compact summary (names, relationships, open threads) to the Chronicle Memory — not the full text, so it stays cheap to send with every request"><i class="fa-solid fa-brain"></i> ${done('memory') ? 'Saved to Memory' : 'Save to Memory'}</button>
      <button type="button" data-act="copy-book" ${busy || !profile ? 'disabled' : ''} title="The book profile only, as Markdown, ready for the manuscript"><i class="fa-solid fa-copy"></i> Copy book text</button>
      <button type="button" data-act="copy-full" ${busy || !profile ? 'disabled' : ''} title="Also includes the Storyteller Utility block"><i class="fa-solid fa-lock"></i> Copy with Storyteller Utility</button>
      <button type="button" data-act="regenerate" ${busy}><i class="fa-solid fa-dice"></i> Try a different one</button>
      <button type="button" data-act="discard">Discard</button>
    </div>
  </section>`
}

export function drawProfile (app) {
  const ps = app.st.profile
  const configured = isConfigured()
  const disabled = ps.busy ? 'disabled' : ''
  const where = coteriesList()
  const ageable = ps.charType === 'vampire' || ps.charType === 'thinblood'
  return `
    ${configured ? '' : '<p class="vtm-forge-warn"><i class="fa-solid fa-triangle-exclamation"></i> Set up the AI connection first. <button type="button" data-tab="connection">Open Connection</button></p>'}
    <section class="vtm-forge-card">
      ${ps.convertFrom ? `<p class="vtm-forge-hint vtm-forge-join"><i class="fa-solid fa-arrow-up-right-dots"></i> Converting the Quick SPC <strong>${esc(ps.convertName)}</strong> into a full character. Creating the actor makes a new one and moves every link (map, properties, phone, Twitter, coteries, tokens) over to it; the old SPC is kept in "Converted SPCs". <button type="button" data-act="convert-off" title="Stop converting: this becomes an ordinary new character">×</button></p>` : ''}
      <p class="vtm-forge-hint">A full character for the book: a complete sheet (Attributes, Skills, Disciplines, Advantages, Touchstones) and an 11-section profile written against it, in two steps. It takes a minute or two. For a quick stat block, use an SPC on the Create tab.</p>
      <label class="vtm-forge-label">Describe the character</label>
      <textarea name="request" rows="4" placeholder="${esc(PLACEHOLDER)}" ${disabled}>${esc(ps.request)}</textarea>
      ${blueprintBar(ps, { busy: !!ps.busy, generated: !!ps.prepared })}
      <div class="vtm-forge-row">
        <label class="vtm-forge-inline" title="How much room the character gets, the way a city sourcebook gives its ruler the longest entry">Importance <select name="detail" ${disabled}>${options(Object.entries(DETAIL), profileTier(ps.detail))}</select></label>
        <label class="vtm-forge-inline">Type <select name="charType" ${disabled}>${options(Object.entries(CHAR_TYPES), ps.charType)}</select></label>
        ${ageable ? `<label class="vtm-forge-inline">Age class <select name="ageClass" ${disabled}>${options(AGE_CLASSES.map(a => [a, a[0].toUpperCase() + a.slice(1)]), ps.ageClass, 'Any')}</select></label>` : ''}
        <label class="vtm-forge-inline" title="How weak or deadly they are — independent of age class"><i class="fa-solid fa-scale-balanced"></i> Power tier <select name="powerTier" ${disabled}>${options(Object.entries(POWER_TIERS).map(([id, t]) => [id, t.label]), ps.powerTier)}</select></label>
        ${focusSelect(ps, { busy: !!ps.busy })}
        ${where.length ? `<label class="vtm-forge-inline">Where <select name="coterieId" ${disabled}>${options(where.map(c => [c.id, c.name]), ps.coterieId, 'Anywhere')}</select></label>` : ''}
      </div>
      ${briefPanel(ps.brief, ps.charType, { busy: !!ps.busy })}
      ${motifsPanel({ area: 'forge.profile.prose', busy: !!ps.busy })}
      ${ps.editActorId ? '' : nightfeedPanel(ps.nightfeed ??= newNightfeed(), { busy: !!ps.busy })}
      ${ps.editActorId ? '' : phonePanel(ps.phone ??= newPhone(), { busy: !!ps.busy })}
      ${attachRow(ps, !!ps.busy)}
      ${ps.prepared ? '' : portraitPanel(ps, { busy: !!ps.busy, compact: true })}
      <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="generate" ${ps.busy || !configured ? 'disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i> ${ps.prepared ? 'Start over' : 'Generate'}</button>
        <label class="vtm-forge-inline" title="Before writing, list the names and facts the request doesn't give and pause so you can fill them in or let the Forge make them up"><input type="checkbox" data-gaps-ask ${ps.askGaps === false ? '' : 'checked'} ${disabled}> Ask me about missing details first</label></div>
      ${gapsPanel(ps)}
      ${ps.busy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(ps.busy)}</p>` : ''}
      ${ps.error ? `<p class="vtm-forge-error">${esc(ps.error)}</p>` : ''}
      ${ps.note ? `<p class="vtm-forge-note"><i class="fa-solid fa-circle-info"></i> ${esc(ps.note)}</p>` : ''}
      ${ps.prepared?.profile && ps.rulesSince && !ps.busy ? rulesUsedHtml(rulesSummary({ since: ps.rulesSince, check: ps.rulesCheck })) : ''}
    </section>
    ${importCard(app, 'profile', ps)}
    ${ps.parked.length ? `<section class="vtm-forge-card"><h4><i class="fa-solid fa-layer-group"></i> Set-aside drafts</h4><ul class="vtm-forge-items">${ps.parked.map((p, i) => `<li>${esc(p.prepared.sheet.name)} <button type="button" data-act="resume" data-i="${i}" ${disabled}><i class="fa-solid fa-rotate-left"></i> Resume</button> <button type="button" data-act="drop-parked" data-i="${i}" ${disabled} title="Throw this draft away"><i class="fa-solid fa-xmark"></i></button></li>`).join('')}</ul></section>` : ''}
    ${ps.prepared ? preview(ps) : ''}`
}

// ------------------------------------------------------------------ behaviour

async function run (app, label, work) {
  const ps = app.st.profile
  ps.busy = label
  ps.error = ''
  await app.draw()
  try {
    await work()
  } catch (err) {
    console.error(`${MODULE_ID} |`, err)
    ps.error = err.message
  }
  ps.busy = ''
  await app.draw()
}

/** What was typed plus the Character brief (before any answers to the missing-details questions). */
const baseRequest = ps => [requestWithBrief(ps.request, ps.brief, ps.charType) || (ps.blueprint ? 'Create the character the blueprint below describes.' : ''), blueprintRequestText(ps.blueprint, 'profile')].filter(Boolean).join('\n\n')

/** The request every step sends: the base request plus the Storyteller's answers (0.67.0), when they are for this request. */
const fullRequest = ps => {
  const base = baseRequest(ps)
  const answers = ps.gapsFor && ps.gapsFor === gapKey(base) ? gapAnswersBlock(ps.gapQuestions, ps.gapAnswers) : ''
  return [base, answers].filter(Boolean).join('\n\n')
}


/** 0.44.0: a blueprint's exact mechanics, written over a sheet (the AI's reply, or a hand edit's base). */
const lockSheetRaw = (ps, raw) => {
  const block = lockedBlock(ps.blueprint)
  return block ? mergeLocked(raw, block, SHEET_SCHEMA, ps.vocab, { closed: ps.blueprint.mechanics.closed ?? [] }) : raw
}

/** The normalized sheet, with every locked value that still differs listed in ps.lockConflicts (never silently changed). */
const lockedSheet = ps => {
  const sheet = normalizeSheet(ps.sheetRaw, ps.vocab, { charType: ps.charType, powerTier: ps.powerTier })
  const block = lockedBlock(ps.blueprint)
  ps.lockConflicts = block ? lockConflicts(sheet, block, SHEET_SCHEMA, ps.vocab, { closed: ps.blueprint.mechanics.closed ?? [] }) : []
  ps.lockAck = false
  return sheet
}

const placeName = ps => coteriesList().find(c => c.id === ps.coterieId)?.name ?? ''
const PROFILE_TIMEOUT = 300000

/**
 * A streamed reply, with a live character count in the status line, and one
 * automatic retry if the connection drops (long replies are the ones a router may cut).
 */
async function ask (app, ps, messages, timeout, area) {
  const base = ps.busy
  const progress = text => {
    const n = text.length
    const line = app.root?.querySelector('.vtm-forge-status')
    if (line) line.lastChild.textContent = ` ${base}${n ? ` (${n.toLocaleString()} characters so far)` : ''}`
  }
  for (let attempt = 0; ; attempt++) {
    try {
      return await chat(messages, { stream: true, timeout, onProgress: progress, area })
    } catch (err) {
      if (attempt > 0 || !/Couldn't reach|dropped partway/.test(err.message)) throw err
      ps.busy = `${base} The connection dropped, so trying once more…`
      await app.draw()
    }
  }
}

/**
 * Step 1: ask for the sheet and repair it. With `patch`, the reply holds only the
 * fields that change and is merged into the sheet already written.
 * Returns { sheet, changed, fields }.
 */
async function fetchSheet (app, ps, messages, { patch = false } = {}) {
  const reply = await ask(app, ps, messages, patch ? 120000 : 180000, 'forge.profile.sheet')
  const obj = extractJson(reply)
  const changed = !patch || !patchIsEmpty(obj)
  ps.sheetRaw = lockSheetRaw(ps, patch ? mergePatch(ps.sheetRaw, obj) : obj)
  ps.sheetHistory = [...messages, { role: 'assistant', content: reply }]
  return { sheet: lockedSheet(ps), changed, fields: patch ? patchedFields(obj) : [] }
}

/** Step 2: ask for the prose against the locked sheet (or, with `patch`, only the changed fields). Returns { profile, changed, fields }. */
async function fetchProfile (app, ps, messages, { patch = false, keepAll = true } = {}) {
  const reply = await ask(app, ps, messages, PROFILE_TIMEOUT, 'forge.profile.prose')
  const obj = extractJson(reply)
  const changed = !patch || !patchIsEmpty(obj)
  // 0.65.0: lists stay whole (an automatic pass can no longer wipe the whispers)
  ps.profileRaw = patch ? mergeProfilePatch(ps.profileRaw, obj, { keepAll }) : obj
  ps.profileHistory = [...messages, { role: 'assistant', content: reply }]
  return { profile: normalizeProfile(ps.profileRaw), changed, fields: patch ? patchedFields(obj) : [] }
}

// 0.48.0: the portrait goes first, and "mien" is written from it
const freshProfileMessages = async (ps, sheet, context) => {
  const sent = await aiAttachments(ps)
  // 0.51.1: the people the sheet and the request name, with their sheet facts and journals
  // 0.52.0: and the places they name (journals, map pins, properties)
  const people = worldFactsFor(`${fullRequest(ps)}\n${JSON.stringify(sheet)}`, { selfName: sheet?.name, selfId: ps.editActorId }).text
  const text = buildProfileRequest({ request: fullRequest(ps), detail: ps.detail, sheetJson: sheetForProse(sheet, ps.vocab), context: people ? `${context}\n\n${people}` : context, realNames: ps.realNamesCast ?? '', focus: ps.focus, motifs: getMotifs('forge.profile.prose') })
  return [
    { role: 'system', content: profileSystemPrompt(ps.detail) },
    { role: 'user', content: withAttachments(sent.portrait ? `${text}\n\n${portraitLine('"mien" (and the physical side of "presentation")')}` : text, sent.attachments) }
  ]
}

/**
 * Runs right after any fresh profile write or revision: if the result came back over its overall
 * word target, silently tighten it once more before the Storyteller ever sees it. Without this, an
 * over-length field's only fate was normalizeProfile's own hard per-field cap — a clean word-boundary
 * clip(), but still a real sentence stopping cold mid-thought in what's meant to be finished prose.
 * "Tighten to length" already existed as something to click after noticing this; this is the same
 * call, just run automatically so noticing it is never necessary in the first place.
 */
async function autoTighten (app, ps) {
  await checkPeople(app, ps)
  await checkArrival(app, ps)
  await tightenOnce(app, ps)
  await checkInclude(app, ps)
  await rewriteMotifs(app, ps)
}

/**
 * 0.51.1: everyone already in the chronicle that the profile mentions is checked against their own
 * sheet and Forge Lore journal, and the AI corrects what contradicts them or was made up about them
 * (Sterling's profile called Sebastian St. Clair "a Toreador elder" his sheet doesn't support).
 */
async function checkPeople (app, ps) {
  const { sheet, profile } = ps.prepared ?? {}
  if (!profile) return
  const block = worldFixInstruction(worldFactsFor(JSON.stringify(profile), { selfName: sheet?.name, selfId: ps.editActorId }))
  if (!block) return
  ps.busy = 'Checking what it says about people and places already in the chronicle…'
  await app.draw()
  try {
    const r = await fetchProfile(app, ps, [...ps.profileHistory, { role: 'user', content: buildProfilePatch(block) }], { patch: true })
    if (r.changed) ps.prepared.profile = r.profile
  } catch (err) {
    console.error(`${MODULE_ID} |`, err)
  }
}

/**
 * 0.64.0: born outside the chronicle's city but never brought to it (Icarus: Abilene, Texas, then
 * simply in Las Vegas). One short patch adds when, why and how they came; mortalDays/nights only.
 */
async function checkArrival (app, ps) {
  const instruction = arrivalInstruction(ps.prepared?.profile)
  if (!instruction) return
  ps.busy = `Adding how they came to ${chronicleCity()}…`
  await app.draw()
  try {
    const r = await fetchProfile(app, ps, [...ps.profileHistory, { role: 'user', content: buildProfilePatch(instruction) }], { patch: true })
    if (r.changed) ps.prepared.profile = r.profile
  } catch (err) {
    console.error(`${MODULE_ID} |`, err)
  }
}

/** 0.65.0: the brief's "must include" details, added where they are missing. */
async function checkInclude (app, ps) {
  const instruction = includeInstruction(includeLines(ps.brief))
  if (!instruction || !ps.prepared?.profile) return
  ps.busy = 'Checking the must-include details…'
  await app.draw()
  try {
    const r = await fetchProfile(app, ps, [...ps.profileHistory, { role: 'user', content: buildProfilePatch(instruction) }], { patch: true })
    if (r.changed) ps.prepared.profile = r.profile
  } catch (err) {
    console.error(`${MODULE_ID} |`, err)
  }
}

/**
 * 0.45.0: the banned motifs (style.js) are a rule in the request, and are also checked here: any field
 * that still uses one is rewritten once, alone, the same way Tighten to length works. Whatever is left
 * after that shows as a warning in the preview.
 */
async function rewriteMotifs (app, ps) {
  const motifs = getMotifs('forge.profile.prose')
  // 0.56.0: what the check found first and what is left, for the Rules used readout
  const first = profileMotifHits(ps.prepared?.profile, motifs)
  try { await rewriteMotifRounds(app, ps, motifs) } finally {
    ps.rulesCheck = styleCheck(first, profileMotifHits(ps.prepared?.profile, motifs))
  }
}

async function rewriteMotifRounds (app, ps, motifs) {
  // 0.55.2: a few fields at a time, and a second round for what is left, so it actually finishes
  for (let round = 0; round < 2; round++) {
    const hits = profileMotifHits(ps.prepared?.profile, motifs)
    if (!hits.length) return
    const fields = [...new Set(hits.map(h => h.field))]
    for (let i = 0; i < fields.length; i += 4) {
      const group = fields.slice(i, i + 4)
      const now = profileMotifHits(ps.prepared?.profile, motifs).filter(h => group.includes(h.field))
      if (!now.length) continue
      ps.busy = `Rewriting passages that use a banned motif (${group.join(', ')})…`
      await app.draw()
      try {
        const r = await fetchProfile(app, ps, [...ps.profileHistory, { role: 'user', content: buildProfilePatch(motifRewriteInstruction(now, motifs)) }], { patch: true })
        if (r.changed) ps.prepared.profile = r.profile
      } catch (err) {
        console.error(`${MODULE_ID} |`, err)
      }
    }
  }
}

async function tightenOnce (app, ps) {
  const instruction = tightenInstruction(ps.prepared.profile, ps.detail)
  if (!instruction) return
  ps.busy = 'Tightening the profile to length…'
  await app.draw()
  try {
    const r = await fetchProfile(app, ps, [...ps.profileHistory, { role: 'user', content: buildProfilePatch(instruction) }], { patch: true })
    if (r.changed) ps.prepared.profile = r.profile
  } catch (err) {
    // This step is a bonus, not the main event: leave the profile exactly as generated (over
    // target, but complete and coherent) rather than turning a working generation into a visible
    // error. The Tighten to length button stays available (the instruction is still non-empty) as
    // a manual retry.
    console.error(`${MODULE_ID} |`, err)
  }
}

export function bindProfile (app, root, on, val) {
  const ps = app.st.profile

  const keep = () => {
    for (const f of ['request', 'detail', 'charType', 'ageClass', 'powerTier', 'coterieId', 'scope', 'focus']) {
      const v = val(f)
      if (v !== undefined) ps[f] = v
    }
  }
  const redraw = () => {
    keep()
    return app.draw()
  }
  const context = async () => (await requestContext({ about: [ps.request, ps.charType, ps.ageClass, briefAbout(ps.brief, ps.charType)].filter(Boolean).join('\n'), place: coterieBlock(ps.coterieId) })).text
  const meta = () => ({ vocab: ps.vocab, prompt: ps.prompt, model: getConnection().model, place: ps.place, img: ps.portraitPath, tier: profileTier(ps.detail) })

  bindAttach(ps, on, redraw)
  bindBrief({
    get: () => ps.brief,
    set: b => { ps.brief = b },
    getType: () => ps.charType,
    // a pasted Type line sets the form's Type (the form is read back on redraw, so set the dropdown too)
    setType: t => {
      if (!CHAR_TYPES[t]) return false
      ps.charType = t
      const sel = root.querySelector('[name="charType"]')
      if (sel) sel.value = t
      return CHAR_TYPES[t]
    }
  }, on, val, redraw)
  bindNightfeed(() => (ps.nightfeed ??= newNightfeed()), on, redraw)
  bindPhone(() => (ps.phone ??= newPhone()), on, redraw)
  on('[data-act="phone-setup"]', (e, n) => openPhoneSetup(game.actors.get(n.dataset.id)))

  // The type decides which other fields exist, so a change redraws
  on('[name="charType"]', () => redraw(), 'change')

  bindPortrait(ps, on, redraw)
  restoreGallery(root, ps)
  bindStyle(on, redraw)
  bindBlueprint(app, 'profile', { on, redraw, keep, state: () => ps, stateOf: t => app.st[t], generated: () => ps.prepared?.sheet ?? null })

  const generate = () => {
    keep()
    if (!ps.request.trim() && !hasBrief(ps.brief, ps.charType) && !ps.blueprint) {
      ps.error = 'Describe the character, or fill in the Character brief, first.'
      return redraw()
    }
    // 0.67.0: pause and ask about missing names and facts (once per request)
    const key = gapKey(baseRequest(ps))
    if (ps.askGaps !== false && ps.gapsFor !== key) {
      let ready = false
      return run(app, 'Checking which names and facts the request leaves out…', async () => {
        ps.gapQuestions = []
        ps.gapAnswers = {}
        try {
          const reply = await chat(gapQuestionMessages(baseRequest(ps), { city: chronicleCity() }), { area: 'forge.profile.sheet', usePreset: false, motifs: false, temperature: 0.2, timeout: 120000 })
          ps.gapQuestions = parseGapQuestions(extractJson(reply))
        } catch (err) {
          console.error(`${MODULE_ID} | missing-details check`, err)
        }
        ps.gapsFor = key
        ps.gapsPending = ps.gapQuestions.length > 0
        ready = !ps.gapsPending
      }).then(() => (ready ? generate() : null))
    }
    ps.gapsPending = false
    return run(app, 'Step 1 of 2: designing the character sheet…', async () => {
      reset(ps)
      // 0.56.0: everything sent from here on is this draft's, for the Rules used readout
      ps.rulesSince = Date.now()
      ps.rulesCheck = null
      ps.portraitChanged = false
      ps.vocab = await withLibrary(liveVocab())
      const ctx = await context()
      // 0.38.0: real names (Name Bridge): the character chooses from a few, the people the entry names take the rest
      ps.busy = 'Step 1 of 2: getting real names, then designing the character sheet…'
      await app.draw()
      // 0.53.0: a conversion keeps its name and everyone it names, so it takes no real names
      const names = ps.convertFrom ? { pool: [], note: '', given: ps.convertName } : await takeRealNames({ request: requestForNames(ps.request, ps.brief, ps.charType), cast: 6, choose: chooseNamePages, charType: ps.charType, ageClass: ps.ageClass, city: chronicleCity() })
      ps.realNames = namesBlock(names.pool)
      ps.realNamesCast = namesBlock(names.pool.filter(p => p.role === 'cast')) // the profile step: the name is locked by then
      const namesNote = names.note
      try {
        ps.busy = 'Step 1 of 2: designing the character sheet…'
        await app.draw()
        const block = lockedBlock(ps.blueprint)
        let sheet
        const gaps = block ? sheetGaps(block) : []
        if (block && ps.blueprint.mechanics.complete !== false && sheetIsComplete(block, ps.vocab) && !gaps.length) {
          // 0.44.0: the blueprint's sheet is complete, so it IS the sheet; the AI writes only the prose around it
          ps.sheetRaw = lockSheetRaw(ps, {})
          sheet = lockedSheet(ps)
          const sheetJson = JSON.stringify(ps.sheetRaw)
          ps.sheetHistory = [{ role: 'system', content: sheetSystemPrompt(ps.vocab, ps.powerTier) }, { role: 'user', content: `Here is the character sheet, fixed by the Storyteller's blueprint:\n${sheetJson}` }, { role: 'assistant', content: sheetJson }]
          ps.note = 'The blueprint\'s sheet is complete, so it was used exactly as given; the AI wrote only the profile.'
        } else {
          const sheetUser = buildSheetRequest({ request: fullRequest(ps), charType: ps.charType, ageClass: ps.ageClass, powerTier: ps.powerTier, existingNames: existingNames(ps), context: ctx, realNames: ps.realNames })
          const sent = await aiAttachments(ps)
          const messages = [{ role: 'system', content: sheetSystemPrompt(ps.vocab, ps.powerTier) }, { role: 'user', content: withAttachments(sent.portrait ? `${sheetUser}\n\nThe first attached image is this character's portrait: their apparent age, look and bearing should fit it.` : sheetUser, sent.attachments) }]
          ;({ sheet } = await fetchSheet(app, ps, messages))
          // 0.66.0: custom powers and Blood Sorcery paths named in the request must be on the sheet as powers
          const powerCheck = customPowerCheck(fullRequest(ps))
          if (powerCheck) {
            ps.busy = 'Making sure every custom power is on the sheet…'
            await app.draw()
            try {
              const r = await fetchSheet(app, ps, [...ps.sheetHistory, { role: 'user', content: buildSheetPatch(powerCheck) }], { patch: true })
              if (r.changed) sheet = r.sheet
            } catch (err) { console.error(`${MODULE_ID} |`, err) }
          }
          // 0.51.0: a complete blueprint sheet with gaps (powerless Disciplines, bare Backgrounds, lumped gear) is filled in by the AI, its locked values kept
          if (gaps.length) ps.note = `The blueprint's sheet was missing ${gaps.join(', ')}, so the AI filled those in; every locked value was kept.`
          // 0.48.0: a name the request gave wins over any other the AI chose
          if (names.given && !keepsGivenName(sheet.name, names.given)) {
            sheet.name = names.given
            if (ps.sheetRaw && typeof ps.sheetRaw === 'object') ps.sheetRaw.name = names.given
          }
        }
        ps.prepared = { sheet, resolved: await resolveSheetItems(sheet), profile: null }
        ps.prompt = fullRequest(ps)
        ps.place = placeName(ps)
        // The sheet is kept even if the prose fails, so it can be retried on its own
        ps.busy = 'Step 2 of 2: writing the profile (this is the long one)…'
        await app.draw()
        ps.prepared.profile = (await fetchProfile(app, ps, await freshProfileMessages(ps, sheet, ctx))).profile
        await autoTighten(app, ps)
      } finally {
        // the names the draft used are kept for it; the rest go back into stock
        const used = await settleRealNames(names.pool, JSON.stringify([ps.prepared?.sheet ?? {}, ps.prepared?.profile ?? {}]), ps.prepared?.sheet?.name ?? '')
        const offeredMain = names.pool.some(p => p.role === 'main')
        const missed = offeredMain && ps.prepared?.sheet && !usedOffered(ps.prepared.sheet.name, names.pool)
        ps.note = [ps.note, namesNote, used.length ? `Real names used: ${used.map(u => u.name).join(', ')}.` : '', missed ? `The AI did not take one of the real names offered for "${ps.prepared.sheet.name}"; ask it to in a revision if you want one.` : ''].filter(Boolean).join(' ')
        ps.realNames = ''
        ps.realNamesCast = ''
      }
    })
  }
  on('[data-act="generate"]', generate)
  on('[data-gaps-ask]', (e, n) => { ps.askGaps = n.checked }, 'change')
  on('[data-gap]', (e, n) => { (ps.gapAnswers[n.dataset.gap] ??= {}).value = n.value }, 'input')
  on('[data-gap-choice]', (e, n) => { (ps.gapAnswers[n.dataset.gapChoice] ??= {}).choice = n.value }, 'change')
  on('[data-act="gaps-go"]', () => generate())
  on('[data-act="gaps-cancel"]', () => { ps.gapsPending = false; ps.gapsFor = ''; redraw() })
  on('[data-act="regenerate"]', generate)

  on('[data-act="write-profile"]', () => run(app, 'Writing the profile…', async () => {
    ps.prepared.profile = (await fetchProfile(app, ps, await freshProfileMessages(ps, ps.prepared.sheet, await context()))).profile
    await autoTighten(app, ps)
    ps.results = []
  }))

  on('[data-act="revise"]', () => {
    keep()
    const instruction = val('revise')?.trim()
    if (!instruction) {
      ps.error = 'Say what to change first.'
      return redraw()
    }
    const hasProfile = !!(ps.prepared.profile && ps.profileHistory.length)
    const proseOnly = ps.scope === 'prose' && hasProfile
    return run(app, proseOnly ? 'Updating the affected parts of the profile…' : 'Checking whether the sheet needs to change…', async () => {
      const said = []
      let sheetJson = ''
      if (!proseOnly) {
        const r = await fetchSheet(app, ps, [...ps.sheetHistory, { role: 'user', content: buildSheetPatch(instruction) }], { patch: true })
        if (r.changed) {
          ps.prepared.sheet = r.sheet
          ps.prepared.resolved = await resolveSheetItems(r.sheet)
          sheetJson = sheetForProse(r.sheet, ps.vocab)
          said.push(`sheet (${r.fields.join(', ')})`)
        }
      }
      if (hasProfile) {
        ps.busy = 'Updating only the affected parts of the profile…'
        await app.draw()
        const r = await fetchProfile(app, ps, [...ps.profileHistory, { role: 'user', content: buildProfilePatch(instruction, sheetJson) }], { patch: true, keepAll: false })
        if (r.changed) {
          ps.prepared.profile = r.profile
          await autoTighten(app, ps)
          said.push(`profile (${r.fields.join(', ')})`)
        }
      } else {
        // The sheet has no profile yet, so it is written now, with the change in mind
        ps.busy = 'Writing the profile…'
        await app.draw()
        ps.prepared.profile = (await fetchProfile(app, ps, await freshProfileMessages({ ...ps, request: `${ps.request}\n\nRevision requested: ${instruction}`.trim() }, ps.prepared.sheet, await context()))).profile
        await autoTighten(app, ps)
        said.push('profile')
      }
      if (said.length) ps.results = [] // the content changed, so earlier "created" marks no longer apply
      ps.note = said.length ? `Updated only: ${said.join('; ')}. Everything else is exactly as it was.` : 'Nothing needed to change, so nothing was rewritten. Try wording the change more specifically.'
    })
  })

  // 0.48.0: rewrite only the looks from the portrait on screen (after a new pick, or for an edited actor)
  on('[data-act="portrait-describe"]', () => {
    keep()
    if (!ps.prepared?.profile || !ps.profileHistory.length) {
      ps.error = 'Write the profile first; its looks come from the portrait.'
      return redraw()
    }
    return run(app, 'Describing their looks from the portrait…', async () => {
      const p = await portraitForAi(ps, { force: true })
      if (!p) throw new Error("Couldn't read the portrait image. Pick it again, or attach it with the paperclip.")
      const instruction = describeFromPortrait('only "mien"', 'If the physical side of "presentation" now clashes with the picture, fix that too. ')
      const r = await fetchProfile(app, ps, [...ps.profileHistory, { role: 'user', content: withAttachments(buildProfilePatch(instruction), [p]) }], { patch: true })
      if (r.changed) {
        ps.prepared.profile = r.profile
        ps.results = []
      }
      ps.portraitChanged = false
      ps.note = r.changed ? `Rewrote only ${r.fields.join(', ')}, from the portrait.` : 'The looks already match the portrait; nothing was changed.'
    })
  })

  on('[data-act="tighten"]', () => {
    const instruction = tightenInstruction(ps.prepared.profile, ps.detail)
    if (!instruction) {
      ps.note = "Nothing is over its length guidance right now — there's nothing to tighten."
      return redraw()
    }
    return run(app, 'Tightening the over-long fields…', async () => {
      const r = await fetchProfile(app, ps, [...ps.profileHistory, { role: 'user', content: buildProfilePatch(instruction) }], { patch: true })
      if (r.changed) {
        ps.prepared.profile = r.profile
        ps.results = []
        ps.note = `Tightened: ${r.fields.join(', ')}.`
      } else {
        ps.note = 'The AI made no changes — the fields it was asked to shorten came back the same.'
      }
    })
  })

  const copy = async text => {
    try {
      if (game.clipboard?.copyPlainText) await game.clipboard.copyPlainText(text)
      else await navigator.clipboard.writeText(text)
      ui.notifications.info('Copied.')
    } catch (err) {
      ps.error = `Couldn't copy: ${err.message}`
      app.draw()
    }
  }
  on('[data-act="copy-book"]', () => copy(profileMarkdown(ps.prepared.sheet, ps.prepared.profile, ps.vocab)))
  on('[data-act="copy-full"]', () => copy(profileMarkdown(ps.prepared.sheet, ps.prepared.profile, ps.vocab, { stOnly: true })))

  on('[data-act="convert-off"]', () => { ps.convertFrom = ''; ps.convertName = ''; redraw() })
  on('[data-act="create-actor"]', () => {
    const editing = !!ps.editActorId
    if (lockBlocks(ps)) {
      ps.error = 'Some locked mechanics from the blueprint aren\'t on this sheet. Read the list under the portrait and tick the box to create it anyway, or fix them.'
      return redraw()
    }
    return run(app, editing ? 'Saving changes…' : 'Creating the actor…', async () => {
      const { sheet, profile, resolved } = ps.prepared
      if (!profile) throw new Error('Write the profile first, so the actor gets its notes.')
      if (editing) {
        const actor = game.actors.get(ps.editActorId)
        if (!actor) throw new Error('That actor no longer exists.')
        await updateProfileActor(actor, sheet, profile, { ...meta(), img: await resolvePortrait(ps), resolved })
        await stampActor(actor, ps)
        if (ps.rulesSince) await keepRules(actor, rulesSummary({ since: ps.rulesSince, check: ps.rulesCheck }))
        ps.results.push({ key: 'actor', text: `Saved changes to ${actor.name}, updated in place. The full profile, secrets included, is in their GM-only private notes.`, action: 'open-actor', id: actor.id })
        ps.editActorId = ''
      } else {
        const old = ps.convertFrom ? game.actors.get(ps.convertFrom) : null
        if (old && ps.convertName && sheet.name !== ps.convertName) sheet.name = ps.convertName
        const actor = await createProfileActor(sheet, profile, { ...meta(), img: await resolvePortrait(ps), resolved, flags: old ? null : feedFlags(ps.nightfeed) })
        await stampActor(actor, ps)
        if (ps.rulesSince) await keepRules(actor, rulesSummary({ since: ps.rulesSince, check: ps.rulesCheck }))
        if (old) {
          // 0.53.0: the new actor takes over everything the suite tied to the Quick SPC
          if (old.folder && old.folder.id !== actor.folder?.id) await actor.update({ folder: old.folder.id })
          ps.busy = `Moving ${old.name}'s links to the new actor…`
          await app.draw()
          const moved = await moveActorLinks(old, actor)
          ps.results.push({ key: 'actor', text: `${actor.name} is now a full ${actor.type}, in the old SPC's folder. Moved over: ${moved.length ? moved.join(', ') : 'nothing else was linked to them'}. The old Quick SPC is kept, renamed "(converted)", in the Converted SPCs folder; delete it once you're happy.`, action: 'open-actor', id: actor.id })
          ps.convertFrom = ''
        } else ps.results.push({ key: 'actor', text: `${actor.name} created as a ${actor.type} in the Forge actors folder. The full profile, secrets included, is in their GM-only private notes.`, action: 'open-actor', id: actor.id })
        // 0.62.0: Phone & city (a converted SPC keeps the phone links it already had)
        const phoneLines = old ? [] : await setupNewActor(actor, ps.phone, { coterieId: ps.coterieId })
        if (phoneLines.length) ps.results.push({ key: 'phone', text: phoneDoneText(phoneLines), action: 'phone-setup', id: actor.id })
      }
    })
  })
  on('[data-act="create-journal"]', () => run(app, 'Creating the journal…', async () => {
    const { sheet, profile } = ps.prepared
    const journal = await createProfileJournal(sheet, profile, ps.vocab, { ...meta(), img: await resolvePortrait(ps), actorId: ps.results.find(r => r.key === 'actor')?.id })
    ps.results.push({ key: 'journal', text: `Journal "${journal.name}" created in the Forge Lore folder (GM only; the Storyteller Utility page stays hidden even if you share the journal).`, action: 'open-journal', id: journal.id })
  }))

  on('[data-act="save-memory"]', () => run(app, 'Saving to the Chronicle Memory…', async () => {
    const { sheet, profile } = ps.prepared
    const page = await addSection(`Character (summary): ${sheet.name}`)
    await updateSection(page.id, { text: condenseProfile(sheet, profile) })
    ps.results.push({ key: 'memory', text: 'Saved a compact summary to the Chronicle Memory (GM-only) — names, relationships and open threads only, not the full text, so it stays cheap to send with every future request. Edit or switch it off in the Memory tab; the actor and journal still hold the full profile.' })
  }))

  // ---- click-to-edit stat block
  const focusStat = () => setTimeout(() => {
    const input = app.root?.querySelector('[name="statValue"]')
    if (input) { input.focus(); input.select() }
  }, 0)
  on('[data-act="stat-edit"]', (e, n) => {
    keep()
    ps.statEdit = n.dataset.path
    ps.error = ''
    Promise.resolve(redraw()).then(focusStat)
  })
  on('[name="statAdd"]', (e, n) => {
    if (!n.value) return
    keep()
    ps.statEdit = `${n.dataset.group}.${n.value}`
    Promise.resolve(redraw()).then(focusStat)
  }, 'change')
  const cancelStat = () => { ps.statEdit = ''; redraw() }
  const saveStat = () => {
    const path = ps.statEdit
    const input = val('statValue')
    if (!path || input === undefined) return
    keep()
    return run(app, 'Updating the sheet…', async () => {
      const { patch, label, from, to, note } = statPatch(ps.prepared.sheet, path, input, ps.vocab)
      ps.statEdit = ''
      if (from === to) return
      ps.sheetRaw = mergePatch(ps.sheetRaw, patch)
      const sheet = lockedSheet(ps) // a hand edit is the Storyteller's call; a locked value it changes is listed, not undone
      ps.prepared.sheet = sheet
      ps.prepared.resolved = await resolveSheetItems(sheet)
      // Later AI revisions build on the edited sheet, not the one they last wrote
      const said = `The Storyteller changed ${label} from ${from || 'nothing'} to ${to} by hand.`
      if (ps.sheetHistory.length) ps.sheetHistory = [...ps.sheetHistory, { role: 'user', content: `${said} The full sheet is now as follows; build any later change on it.` }, { role: 'assistant', content: JSON.stringify(ps.sheetRaw) }]
      if (ps.profileHistory.length) ps.profileHistory = [...ps.profileHistory, { role: 'user', content: `${said} The locked sheet is now:\n${sheetForProse(sheet, ps.vocab)}\nNothing in the profile needs rewriting for this unless asked. Reply {}.` }, { role: 'assistant', content: '{}' }]
      ps.results = []
      ps.note = `${label}: ${from || '—'} → ${to}. Nothing else was touched.${note ? ` ${note}` : ''} If the profile text mentions it, use Revise with "Profile text only".`
    })
  }
  on('[data-act="stat-save"]', saveStat)
  on('[data-act="stat-cancel"]', cancelStat)
  on('[name="statValue"]', e => {
    if (e.key === 'Enter') { e.preventDefault(); saveStat() } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelStat() }
  }, 'keydown')

  // ---- the cast chain
  const castMember = n => castMembers(ps.prepared.profile, ps.prepared.sheet, existingNames())[Number(n.dataset.cast)]
  on('[data-act="cast-full"]', (e, n) => {
    keep()
    const m = castMember(n)
    if (!m) return
    const type = val(`castType${n.dataset.cast}`) || m.type
    const request = castRequestText(m, ps.prepared.sheet, ps.prepared.profile)
    park(ps)
    reset(ps)
    Object.assign(ps, { request, charType: type, detail: m.importance === 'major' ? 'major' : 'minor', ageClass: '', attachments: [], editActorId: '', autostart: true, brief: newBrief(), blueprint: null, lockConflicts: [], lockAck: false })
    app.draw({ resetScroll: true })
  })
  on('[data-act="cast-spc"]', (e, n) => {
    keep()
    const m = castMember(n)
    if (!m) return
    const type = val(`castType${n.dataset.cast}`) || m.type
    startSpc(app.st.create, { request: castRequestText(m, ps.prepared.sheet, ps.prepared.profile), spcType: type === 'thinblood' ? 'vampire' : type, coterieId: ps.coterieId })
    app.st.tab = 'create'
    app.draw({ resetScroll: true })
  })
  on('[data-act="resume"]', (e, n) => {
    keep()
    const snap = ps.parked.splice(Number(n.dataset.i), 1)[0]
    if (!snap) return
    park(ps)
    Object.assign(ps, snap, { error: '', note: '' })
    app.draw({ resetScroll: true })
  })
  on('[data-act="drop-parked"]', (e, n) => {
    ps.parked.splice(Number(n.dataset.i), 1)
    redraw()
  })

  on('[data-act="open-actor"]', (e, n) => game.actors.get(n.dataset.id)?.sheet.render(true))
  on('[data-act="open-journal"]', (e, n) => game.journal.get(n.dataset.id)?.sheet.render(true))
  on('[data-act="discard"]', () => {
    reset(ps)
    ps.editActorId = ''
    redraw()
  })

  // A cast member was chosen: start writing them right away
  if (ps.autostart) {
    ps.autostart = false
    setTimeout(generate, 0)
  }
}
