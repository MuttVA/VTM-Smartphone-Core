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

import { MODULE_ID, chat, extractJson, getConnection, isConfigured } from './ai.js'
import { getContext, coteriesList, coterieBlock } from './memory.js'
import { liveVocab } from './vocab.js'
import { worldContext, buildRevision } from './prompts.js'
import { sheetSystemPrompt, buildSheetRequest, profileSystemPrompt, buildProfileRequest, buildProfileRevision, sheetForProse } from './prompts-profile.js'
import { CHAR_TYPES, AGE_CLASSES, normalizeSheet, checkSheet, summarizeSheet } from './spec-sheet.js'
import { DETAIL, normalizeProfile, checkProfile, profileBlocks, blocksToHtml } from './spec-profile.js'
import { resolveSheetItems, createProfileActor, createProfileJournal, profileMarkdown } from './build-profile.js'
import { mark } from './preview-spc.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

const PLACEHOLDER = 'e.g. A Ventrue ancilla who runs a boutique bond-trading firm in Brickell and quietly launders for the Prince\'s court, hiding a debt to a Brujah she once betrayed.'

export function newProfileState () {
  return {
    request: '', detail: 'full', charType: 'vampire', ageClass: '', coterieId: '', scope: 'everything',
    busy: '', error: '', prepared: null, vocab: null, sheetHistory: [], profileHistory: [], prompt: '', place: '', results: []
  }
}

const reset = ps => {
  ps.prepared = null
  ps.sheetHistory = []
  ps.profileHistory = []
  ps.results = []
  ps.error = ''
}

const existingNames = () => game.actors.map(a => a.name)

// ------------------------------------------------------------------- drawing

const options = (list, selected, any) => `${any ? `<option value="">${any}</option>` : ''}${list.map(([v, l]) => `<option value="${esc(v)}" ${String(selected) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}`

function itemTicks (prepared, vocab) {
  const r = prepared.resolved
  const discName = id => vocab.disciplines.find(d => d.id === id)?.name ?? id
  const rows = [
    ...(r.clan ? [`Clan: ${esc(r.clan.name)} ${mark(r.clan.hit)}`] : []),
    ...(r.predator ? [`Predator type: ${esc(r.predator.name)} ${r.predator.hit ? mark(r.predator.hit) : '<span class="vtm-forge-quiet">(noted in the biography)</span>'}`] : []),
    ...r.powers.map(p => `<span class="vtm-forge-lvl">Lv ${p.spec.level}</span> ${esc(p.spec.name)} <em>(${esc(discName(p.discipline))})</em> ${mark(p.hit)}`),
    ...r.advantages.map(a => `${esc(a.spec.name)} <em>(${a.spec.kind}, ${a.spec.points})</em> ${mark(a.hit)}`),
    ...r.equipment.map(e => `${esc(e.spec.name)} <em>(${e.spec.kind})</em> ${mark(e.hit)}`)
  ]
  return rows.length ? `<details class="vtm-forge-bio"><summary>What will be built on the sheet (${rows.length})</summary><ul class="vtm-forge-items">${rows.map(x => `<li>${x}</li>`).join('')}</ul></details>` : ''
}

function preview (ps) {
  const { sheet, profile } = ps.prepared
  const vocab = ps.vocab
  const busy = ps.busy ? 'disabled' : ''
  const done = key => ps.results.some(r => r.key === key)
  const warnings = [...sheet.warnings, ...checkSheet(sheet, { existingNames: existingNames() }), ...(profile ? checkProfile(profile, sheet, ps.detail) : [])]

  let book = ''
  if (profile) {
    const pub = profileBlocks(sheet, profile, vocab, { stOnly: false })
    const full = profileBlocks(sheet, profile, vocab, { stOnly: true })
    const st = full.slice(pub.length)
    book = `<div class="vtm-forge-book">${blocksToHtml(pub)}</div>${st.length ? `<div class="vtm-forge-gm vtm-forge-book"><h4><i class="fa-solid fa-lock"></i> GM only</h4>${blocksToHtml(st)}</div>` : ''}`
  } else {
    book = `<p class="vtm-forge-warn"><i class="fa-solid fa-triangle-exclamation"></i> The character sheet is ready, but its profile hasn't been written yet. <button type="button" data-act="write-profile" ${busy}><i class="fa-solid fa-feather-pointed"></i> Write the profile</button></p>`
  }

  return `<section class="vtm-forge-card vtm-forge-preview">
    <div class="vtm-forge-head"><div class="vtm-forge-headtext"><h3>${esc(sheet.name)}${sheet.alias ? ` <small>“${esc(sheet.alias)}”</small>` : ''}</h3><small>${esc(summarizeSheet(sheet))}${sheet.concept ? ` · ${esc(sheet.concept)}` : ''}</small></div></div>
    ${warnings.length ? `<ul class="vtm-forge-warnlist">${warnings.map(w => `<li><i class="fa-solid fa-triangle-exclamation"></i> ${esc(w)}</li>`).join('')}</ul>` : ''}
    ${itemTicks(ps.prepared, vocab)}
    ${book}
    ${ps.results.length ? `<ul class="vtm-forge-results">${ps.results.map(r => `<li><i class="fa-solid fa-circle-check"></i> ${esc(r.text)}${r.action ? ` <button type="button" data-act="${r.action}" data-id="${esc(r.id)}"><i class="fa-solid fa-arrow-up-right-from-square"></i> Open</button>` : ''}</li>`).join('')}</ul>` : ''}
    <div class="vtm-forge-refine"><label class="vtm-forge-label">Change something</label>
      <div class="vtm-forge-row"><input type="text" name="revise" placeholder="e.g. make her Toreador, give her a rival in the Anarchs, trim the mortal years" ${busy}>
        <select name="scope" ${busy} title="Whether the mechanics may change"><option value="everything" ${ps.scope === 'everything' ? 'selected' : ''}>Sheet and profile</option><option value="prose" ${ps.scope === 'prose' ? 'selected' : ''}>Profile text only</option></select>
        <button type="button" data-act="revise" ${busy}><i class="fa-solid fa-pen-to-square"></i> Revise</button></div></div>
    <div class="vtm-forge-row vtm-forge-actions">
      <button type="button" class="vtm-forge-primary" data-act="create-actor" ${busy || done('actor') ? 'disabled' : ''}><i class="fa-solid fa-user-plus"></i> ${done('actor') ? 'Actor created' : `Create ${esc(CHAR_TYPES[sheet.charType].toLowerCase())} actor`}</button>
      <button type="button" data-act="create-journal" ${busy || !profile || done('journal') ? 'disabled' : ''}><i class="fa-solid fa-book"></i> ${done('journal') ? 'Journal created' : 'Create journal'}</button>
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
      <p class="vtm-forge-hint">A full character for the book: a complete sheet (Attributes, Skills, Disciplines, Advantages, Touchstones) and an 11-section profile written against it, in two steps. It takes a minute or two. For a quick stat block, use an SPC on the Create tab.</p>
      <label class="vtm-forge-label">Describe the character</label>
      <textarea name="request" rows="4" placeholder="${esc(PLACEHOLDER)}" ${disabled}>${esc(ps.request)}</textarea>
      <div class="vtm-forge-row">
        <label class="vtm-forge-inline">Detail <select name="detail" ${disabled}>${options(Object.entries(DETAIL), ps.detail)}</select></label>
        <label class="vtm-forge-inline">Type <select name="charType" ${disabled}>${options(Object.entries(CHAR_TYPES), ps.charType)}</select></label>
        ${ageable ? `<label class="vtm-forge-inline">Age class <select name="ageClass" ${disabled}>${options(AGE_CLASSES.map(a => [a, a[0].toUpperCase() + a.slice(1)]), ps.ageClass, 'Any')}</select></label>` : ''}
        ${where.length ? `<label class="vtm-forge-inline">Where <select name="coterieId" ${disabled}>${options(where.map(c => [c.id, c.name]), ps.coterieId, 'Anywhere')}</select></label>` : ''}
      </div>
      <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="generate" ${ps.busy || !configured ? 'disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i> ${ps.prepared ? 'Start over' : 'Generate'}</button></div>
      ${ps.busy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(ps.busy)}</p>` : ''}
      ${ps.error ? `<p class="vtm-forge-error">${esc(ps.error)}</p>` : ''}
    </section>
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

const placeName = ps => coteriesList().find(c => c.id === ps.coterieId)?.name ?? ''
const PROFILE_TIMEOUT = 300000

/**
 * A streamed reply, with a live character count in the status line, and one
 * automatic retry if the connection drops (long replies are the ones a router may cut).
 */
async function ask (app, ps, messages, timeout) {
  const base = ps.busy
  const progress = n => {
    const line = app.root?.querySelector('.vtm-forge-status')
    if (line) line.lastChild.textContent = ` ${base}${n ? ` (${n.toLocaleString()} characters so far)` : ''}`
  }
  for (let attempt = 0; ; attempt++) {
    try {
      return await chat(messages, { stream: true, timeout, onProgress: progress })
    } catch (err) {
      if (attempt > 0 || !/Couldn't reach|dropped partway/.test(err.message)) throw err
      ps.busy = `${base} The connection dropped, so trying once more…`
      await app.draw()
    }
  }
}

/** Step 1: ask for the sheet and repair it. */
async function fetchSheet (app, ps, messages) {
  const reply = await ask(app, ps, messages, 180000)
  const sheet = normalizeSheet(extractJson(reply), ps.vocab, { charType: ps.charType })
  ps.sheetHistory = [...messages, { role: 'assistant', content: reply }]
  return sheet
}

/** Step 2: ask for the prose against the locked sheet. */
async function fetchProfile (app, ps, messages) {
  const reply = await ask(app, ps, messages, PROFILE_TIMEOUT)
  const profile = normalizeProfile(extractJson(reply))
  ps.profileHistory = [...messages, { role: 'assistant', content: reply }]
  return profile
}

const freshProfileMessages = (ps, sheet, context) => [
  { role: 'system', content: profileSystemPrompt(ps.detail) },
  { role: 'user', content: buildProfileRequest({ request: ps.request, detail: ps.detail, sheetJson: sheetForProse(sheet, ps.vocab), context }) }
]

export function bindProfile (app, root, on, val) {
  const ps = app.st.profile

  const keep = () => {
    for (const f of ['request', 'detail', 'charType', 'ageClass', 'coterieId', 'scope']) {
      const v = val(f)
      if (v !== undefined) ps[f] = v
    }
  }
  const redraw = () => {
    keep()
    return app.draw()
  }
  const context = () => worldContext({ memory: getContext(), notes: getConnection().notes, place: coterieBlock(ps.coterieId) })
  const meta = () => ({ vocab: ps.vocab, prompt: ps.prompt, model: getConnection().model, place: ps.place })

  // The type decides which other fields exist, so a change redraws
  on('[name="charType"]', () => redraw(), 'change')

  const generate = () => {
    keep()
    if (!ps.request.trim()) {
      ps.error = 'Describe the character first.'
      return redraw()
    }
    return run(app, 'Step 1 of 2: designing the character sheet…', async () => {
      reset(ps)
      ps.vocab = liveVocab()
      const ctx = context()
      const messages = [{ role: 'system', content: sheetSystemPrompt(ps.vocab) }, { role: 'user', content: buildSheetRequest({ request: ps.request, charType: ps.charType, ageClass: ps.ageClass, existingNames: existingNames(), context: ctx }) }]
      const sheet = await fetchSheet(app, ps, messages)
      ps.prepared = { sheet, resolved: await resolveSheetItems(sheet), profile: null }
      ps.prompt = ps.request
      ps.place = placeName(ps)
      // The sheet is kept even if the prose fails, so it can be retried on its own
      ps.busy = 'Step 2 of 2: writing the profile (this is the long one)…'
      await app.draw()
      ps.prepared.profile = await fetchProfile(app, ps, freshProfileMessages(ps, sheet, ctx))
    })
  }
  on('[data-act="generate"]', generate)
  on('[data-act="regenerate"]', generate)

  on('[data-act="write-profile"]', () => run(app, 'Writing the profile…', async () => {
    ps.prepared.profile = await fetchProfile(app, ps, freshProfileMessages(ps, ps.prepared.sheet, context()))
    ps.results = []
  }))

  on('[data-act="revise"]', () => {
    keep()
    const instruction = val('revise')?.trim()
    if (!instruction) {
      ps.error = 'Say what to change first.'
      return redraw()
    }
    const prose = ps.scope === 'prose' && ps.prepared.profile
    return run(app, prose ? 'Revising the profile…' : 'Revising the sheet, then the profile…', async () => {
      let { sheet, profile } = ps.prepared
      let sheetJson = ''
      if (!prose) {
        sheet = await fetchSheet(app, ps, [...ps.sheetHistory, { role: 'user', content: buildRevision(instruction, 'the character sheet above') }])
        ps.prepared.sheet = sheet
        ps.prepared.resolved = await resolveSheetItems(sheet)
        sheetJson = sheetForProse(sheet, ps.vocab)
      }
      ps.busy = 'Revising the profile…'
      await app.draw()
      const messages = profile && ps.profileHistory.length
        ? [...ps.profileHistory, { role: 'user', content: buildProfileRevision(instruction, sheetJson) }]
        : freshProfileMessages({ ...ps, request: `${ps.request}\n\nRevision requested: ${instruction}` }, sheet, context())
      ps.prepared.profile = await fetchProfile(app, ps, messages)
      ps.results = [] // the content changed, so earlier "created" marks no longer apply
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

  on('[data-act="create-actor"]', () => run(app, 'Creating the actor…', async () => {
    const { sheet, profile, resolved } = ps.prepared
    if (!profile) throw new Error('Write the profile first, so the actor gets its notes.')
    const actor = await createProfileActor(sheet, profile, { ...meta(), resolved })
    ps.results.push({ key: 'actor', text: `${actor.name} created as a ${actor.type} in the Forge actors folder. The full profile, secrets included, is in their GM-only private notes.`, action: 'open-actor', id: actor.id })
  }))
  on('[data-act="create-journal"]', () => run(app, 'Creating the journal…', async () => {
    const { sheet, profile } = ps.prepared
    const journal = await createProfileJournal(sheet, profile, ps.vocab, { ...meta(), actorId: ps.results.find(r => r.key === 'actor')?.id })
    ps.results.push({ key: 'journal', text: `Journal "${journal.name}" created in the Forge Lore folder (GM only; the Storyteller Utility page stays hidden even if you share the journal).`, action: 'open-journal', id: journal.id })
  }))

  on('[data-act="open-actor"]', (e, n) => game.actors.get(n.dataset.id)?.sheet.render(true))
  on('[data-act="open-journal"]', (e, n) => game.journal.get(n.dataset.id)?.sheet.render(true))
  on('[data-act="discard"]', () => {
    reset(ps)
    redraw()
  })
}
