/**
 * VtM Chronicle Suite — Forge: character blueprints (JSON import / export) (0.44.0)
 *
 * Pure logic, no Foundry calls, so it is checked in Node. blueprint-ui.js
 * reads the file, shows the preview and writes the result into the tab.
 *
 * A blueprint is a versioned JSON file that fills the Create tab (SPC) or the
 * Profile tab: the settings, the description, every Character brief field with
 * its Must/Lean, tones, ties, avoid, notes, Nightfeed, Phone & city (0.62.0), creation requirements
 * (XP), mechanics (guided, or EXACT and locked: see blueprint-lock.js) and a
 * portrait path. The full format is in docs/character-blueprint.md, with an
 * example beside it.
 *
 * Importing only fills the form. It never generates, never creates an actor,
 * and never touches an existing document.
 */

import { BRIEF_FIELDS, TONES, TIE_ROLES, NOTES_MAX, newBrief, briefFieldId } from './brief.js'
import { lockCount, lockedText, sheetIsComplete, sheetGaps, SHEET_SCHEMA, SPC_SCHEMA } from './blueprint-lock.js'
import { FOCUS } from './style.js'
import { readPhoneBlock, phoneSummary, phoneBlock, mergePhone, newPhone } from './phone-plan.js'

const listKeys = schema => Object.entries(schema).filter(([, s]) => s.kind === 'list' || s.kind === 'map').map(([k]) => k)
const SHEET_KEYS = listKeys(SHEET_SCHEMA)
const SPC_KEYS = listKeys(SPC_SCHEMA)

export const BLUEPRINT_FORMAT = 'vtm-forge-character-blueprint'
export const BLUEPRINT_VERSION = 1
export const GENERATORS = { create: 'Create (quick SPC)', profile: 'Profile (full character)' }
const FEED_MODES = ['auto', 'yes', 'none']
const FEED_HISTORY = ['none', 'few', 'some', 'lots']
const MECH_MODES = ['guided', 'exact']
const IMAGE_RE = /\.(png|jpe?g|webp|gif|avif|svg)$/i

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v, max = 4000) => (v == null ? '' : String(typeof v === 'object' ? '' : v).trim().slice(0, max))
const lines = v => (Array.isArray(v) ? v.map(x => str(x, 2000)).filter(Boolean) : str(v, NOTES_MAX) ? [str(v, NOTES_MAX)] : [])
const lower = s => String(s ?? '').trim().toLowerCase()

/** Look a value up in a { id: label } map by id or by label, case-insensitively. Returns the id or ''. */
function pick (value, map) {
  const v = lower(value)
  if (!v) return ''
  for (const [id, label] of Object.entries(map ?? {})) if (lower(id) === v || lower(label) === v || lower(String(label).split(' (')[0]) === v) return id
  return ''
}

/** A Foundry data path for an image that is safe to point an actor at: relative, no "..", no protocol, an image extension. */
export function safeImagePath (p) {
  const s = String(p ?? '').trim().replace(/\\/g, '/')
  if (!s || /^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith('//') || s.split('/').includes('..') || !IMAGE_RE.test(s.split('?')[0])) return ''
  return s.replace(/^\/+/, '')
}

/**
 * Read and check a parsed blueprint against what this world offers.
 * `ctx`: { tab: 'create'|'profile' (where it is being imported), options: { spcTypes, tiers, depths,
 * charTypes, details, ageClasses, powerTiers }, coteries: [{id,name}], people: [{id,name,what}] }.
 * Returns { ok, errors, warnings, data, summary }. `data` is the cleaned blueprint (only what can be used).
 */
/**
 * 0.55.1: actors a tie's name means when no actor has exactly that name. Pure. Nicknames in quotes
 * and notes in brackets are ignored ('Dahlia "Dolly" du Pont' -> Dahlia du Pont), the nickname itself
 * also counts, and a short name matches an actor whose name holds all its words ("Sal" -> Sal Moretti).
 */
export function looseMatches (name, people) {
  const words = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(Boolean)
  const bare = s => words(String(s ?? '').replace(/["\u201c\u201d][^"\u201c\u201d]*["\u201c\u201d]/g, ' ').replace(/\([^)]*\)/g, ' ')).join(' ')
  const nick = (String(name).match(/["\u201c\u201d]([^"\u201c\u201d]+)["\u201c\u201d]/) ?? [])[1]
  const want = bare(name)
  if (!want) return []
  let hits = people.filter(p => bare(p.name) === want)
  if (hits.length) return hits
  if (nick) {
    hits = people.filter(p => words(p.name).join(' ').includes(words(nick).join(' ')))
    if (hits.length === 1) return hits
  }
  const w = want.split(' ')
  return people.filter(p => { const pw = words(bare(p.name)); return w.every(x => pw.includes(x)) || (pw.length > 1 && pw.every(x => w.includes(x))) })
}

export function readBlueprint (json, ctx = {}) {
  const errors = []
  const warnings = []
  if (!isObj(json)) return { ok: false, errors: ['The file is not a JSON object.'], warnings, data: null, summary: null }
  if (json.format && json.format !== BLUEPRINT_FORMAT) errors.push(`This file says it is a "${str(json.format, 60)}", not a Forge character blueprint.`)
  const version = json.schemaVersion == null ? BLUEPRINT_VERSION : Number(json.schemaVersion)
  if (!Number.isFinite(version) || version < 1) errors.push(`Unknown schemaVersion "${str(json.schemaVersion, 20)}".`)
  else if (version > BLUEPRINT_VERSION) errors.push(`This blueprint uses schema version ${version}; this Forge reads version ${BLUEPRINT_VERSION}. Update the Forge, or save it as version ${BLUEPRINT_VERSION}.`)
  if (json.schemaVersion == null) warnings.push(`No schemaVersion; read as version ${BLUEPRINT_VERSION}.`)
  if (errors.length) return { ok: false, errors, warnings, data: null, summary: null }

  const o = ctx.options ?? {}
  let generator = lower(json.generator)
  if (!GENERATORS[generator]) {
    if (json.generator) warnings.push(`Unknown generator "${str(json.generator, 30)}"; reading it for the ${ctx.tab === 'profile' ? 'Profile' : 'Create'} tab.`)
    generator = GENERATORS[ctx.tab] ? ctx.tab : 'profile'
  }

  // ---- metadata
  const m = isObj(json.metadata) ? json.metadata : {}
  const metadata = Object.fromEntries(['title', 'author', 'description', 'chronicle', 'created', 'modified'].map(k => [k, str(m[k], 400)]).filter(([, v]) => v))

  // ---- settings: flat, or split per generator ({ create: {...}, profile: {...} })
  const s0 = isObj(json.settings) ? json.settings : {}
  const s = { ...s0, ...(isObj(s0[generator]) ? s0[generator] : {}) }
  const settings = {}
  const setting = (key, raw, map, what) => {
    if (raw == null || raw === '') return
    const id = pick(raw, map)
    if (id) settings[key] = id
    else warnings.push(`${what} "${str(raw, 40)}" isn't an option here (${Object.values(map ?? {}).map(l => String(l).split(' (')[0]).join(', ')}); left as it is on the form.`)
  }
  if (generator === 'create') {
    const t = s.spcType ?? s.type ?? s.charType
    if (['thinblood', 'thin-blood', 'thin blood'].includes(lower(t))) {
      settings.spcType = 'vampire'
      warnings.push('A Thin-Blood SPC is made as a Vampire SPC (the Create tab has no Thin-Blood type).')
    } else setting('spcType', t, o.spcTypes, 'SPC type')
    setting('tier', s.tier ?? s.threat ?? s.threatTier, o.tiers, 'Threat')
    setting('depth', s.depth, o.depths, 'Depth')
  } else {
    setting('charType', s.charType ?? s.type, o.charTypes, 'Character type')
    setting('detail', s.importance ?? s.detail, o.details, 'Importance')
    setting('ageClass', s.ageClass, Object.fromEntries((o.ageClasses ?? []).map(a => [a, a])), 'Age class')
    setting('powerTier', s.powerTier, o.powerTiers, 'Power tier')
  }
  setting('focus', s.focus, FOCUS, 'Focus')
  const where = s.coterie ?? s.coterieId ?? s.where
  if (where) {
    const c = (ctx.coteries ?? []).find(x => x.id === where || lower(x.name) === lower(where))
    if (c) settings.coterieId = c.id
    else warnings.push(`No coterie "${str(where, 60)}" in this world${(ctx.coteries ?? []).length ? '' : ' (the Coteries module is off or has none)'}; "Where" is left as it is.`)
  }

  // ---- request
  const request = str(json.request ?? json.description, 8000)

  // ---- brief
  const b0 = isObj(json.brief) ? json.brief : {}
  const fields = {}
  const lean = {}
  const fieldSrc = { ...(isObj(b0.fields) ? b0.fields : {}) }
  // also accept brief fields at the top of "brief" ({ "brief": { "clan": "Toreador" } })
  for (const [k, v] of Object.entries(b0)) if (!['fields', 'lean', 'tones', 'ties', 'avoid', 'notes', 'must', 'include', 'mustInclude', 'must_include'].includes(k) && briefFieldId(k)) fieldSrc[k] ??= v
  for (const [k, v] of Object.entries(fieldSrc)) {
    const id = briefFieldId(k)
    if (!id) { warnings.push(`Brief field "${str(k, 40)}" isn't one the Forge has; its text was added to the notes.`); continue }
    const value = isObj(v) ? str(v.value ?? v.text, 1000) : str(v, 1000)
    if (!value) continue
    fields[id] = value
    const isLean = isObj(v) ? (v.lean === true || v.must === false || lower(v.priority) === 'lean') : (b0.lean?.[k] === true || b0.lean?.[id] === true)
    if (isLean) lean[id] = true
  }
  const unknownFieldText = Object.entries(fieldSrc).filter(([k]) => !briefFieldId(k)).map(([k, v]) => `${k}: ${isObj(v) ? str(v.value ?? v.text) : str(v)}`).filter(x => !x.endsWith(': '))
  const tones = []
  for (const t of Array.isArray(b0.tones) ? b0.tones : str(b0.tones) ? String(b0.tones).split(',') : []) {
    const known = TONES.find(x => x === lower(t))
    if (known) { if (!tones.includes(known)) tones.push(known) } else if (str(t)) warnings.push(`Tone "${str(t, 30)}" isn't one of the tone tags; added to the notes.`)
  }
  const unknownTones = (Array.isArray(b0.tones) ? b0.tones : []).filter(t => str(t) && !TONES.includes(lower(t)))
  const avoid = lines(b0.avoid).join('; ')
  // 0.65.0: details that must come through in the writing, checked after it is written
  const include = lines(b0.include ?? b0.mustInclude ?? b0.must_include ?? json.include ?? json.mustInclude).join('\n')

  // character prose and canon become clearly marked notes, so the AI treats them as canon
  const c = isObj(json.character) ? json.character : {}
  const notesParts = [...lines(b0.notes)]
  const section = (title, v) => { const t = lines(v); if (t.length) notesParts.push(`${title}:\n${t.map(x => (Array.isArray(v) ? `- ${x}` : x)).join('\n')}`) }
  section('Established canon (never contradict)', c.canon ?? json.canon)
  section('Mortal history', c.history?.mortal ?? c.mortalHistory)
  section('Kindred history', c.history?.kindred ?? c.kindredHistory)
  section('Personality', c.personality)
  section('Motivations', c.motivations)
  section('Relationships', c.relationships)
  if (unknownFieldText.length) notesParts.push(unknownFieldText.join('\n'))
  if (unknownTones.length) notesParts.push(`Tone: ${unknownTones.join(', ')}`)
  const notes = notesParts.join('\n\n').slice(0, NOTES_MAX)

  // ties: by actor id, then by name; an ambiguous or missing one is kept and flagged
  const people = ctx.people ?? []
  const ties = []
  for (const t of Array.isArray(b0.ties) ? b0.ties : []) {
    if (!isObj(t) || !(str(t.name) || str(t.actorId))) continue
    const roleRaw = lower(t.role ?? t.relationship)
    const role = TIE_ROLES[roleRaw] ? roleRaw : (Object.entries(TIE_ROLES).find(([, r]) => lower(r.label) === roleRaw)?.[0] ?? 'other')
    if (roleRaw && role === 'other' && roleRaw !== 'other') warnings.push(`Tie role "${str(t.role ?? t.relationship, 30)}" for ${str(t.name) || t.actorId} isn't one the Forge knows; kept as "Other" with the role in its note.`)
    const note = [str(t.note ?? t.notes, 300), role === 'other' && roleRaw && roleRaw !== 'other' ? `(${str(t.role ?? t.relationship, 40)})` : ''].filter(Boolean).join(' ')
    const byId = str(t.actorId) ? people.find(p => p.id === str(t.actorId)) : null
    let byName = people.filter(p => lower(p.name) === lower(t.name))
    // 0.55.1: 'Dahlia "Dolly" du Pont' is the actor Dahlia du Pont; "Sal" is Sal Moretti when he is the only Sal
    let loose = false
    if (!byName.length && str(t.name)) {
      byName = looseMatches(t.name, people)
      loose = byName.length === 1
    }
    let status = 'unresolved'
    let match = null
    if (byId) { status = 'id'; match = byId } else if (byName.length === 1) { status = 'name'; match = byName[0] } else if (byName.length > 1) status = 'ambiguous'
    if (loose && !byId) warnings.push(`Tie to "${str(t.name)}": matched to the actor ${byName[0].name}.`)
    if (str(t.actorId) && !byId) warnings.push(`Tie to ${str(t.name) || 'someone'}: actor id ${str(t.actorId, 40)} isn't in this world${status === 'name' ? '; matched by name instead' : ''}.`)
    if (status === 'ambiguous') warnings.push(`Tie to "${str(t.name)}": ${byName.length} actors have that name; choose which one below.`)
    if (status === 'unresolved') warnings.push(`Tie to "${str(t.name) || t.actorId}": no one by that name in this world; kept as an unresolved tie (the AI gets the name).`)
    ties.push({ name: match?.name ?? str(t.name, 100), what: match?.what ?? str(t.what, 160), actorId: match?.id ?? '', role, note, status, choices: status === 'ambiguous' ? byName.map(p => ({ id: p.id, name: p.name, what: p.what ?? '' })) : [] })
  }

  // ---- creation requirements and XP
  const cr = isObj(json.creation) ? json.creation : {}
  const creation = {}
  if (str(cr.mode) && MECH_MODES.includes(lower(cr.mode))) creation.mode = lower(cr.mode)
  if (cr.startingXP != null && cr.startingXP !== '') {
    const n = Number(cr.startingXP)
    if (Number.isFinite(n) && n >= 0) creation.startingXP = n
    else warnings.push(`startingXP "${str(cr.startingXP, 20)}" isn't a number; ignored.`)
  }
  const instructions = lines(cr.instructions ?? cr.requirements)
  if (instructions.length) creation.instructions = instructions
  const xpLog = (Array.isArray(cr.xp?.spent ?? cr.xpLog ?? cr.advancement) ? (cr.xp?.spent ?? cr.xpLog ?? cr.advancement) : []).filter(isObj).map(x => ({ trait: str(x.trait ?? x.name, 80), from: x.from ?? '', to: x.to ?? '', cost: Number(x.cost) || 0, note: str(x.note, 200) })).filter(x => x.trait)
  if (xpLog.length) creation.xpLog = xpLog
  const spent = xpLog.reduce((sum, x) => sum + x.cost, 0)
  if (xpLog.length && creation.startingXP != null && spent > creation.startingXP) warnings.push(`The XP log spends ${spent} XP but startingXP is ${creation.startingXP}.`)

  // ---- mechanics
  const me = isObj(json.mechanics) ? json.mechanics : {}
  const mechanics = {}
  const mode = lower(me.mode ?? creation.mode ?? 'guided')
  if (!MECH_MODES.includes(mode)) warnings.push(`Mechanics mode "${str(me.mode, 20)}" isn't guided or exact; read as guided.`)
  mechanics.mode = MECH_MODES.includes(mode) ? mode : 'guided'
  const own = generator === 'create' ? me.spc : me.sheet
  const other = generator === 'create' ? me.sheet : me.spc
  if (isObj(own) && Object.keys(own).length) mechanics.block = own
  if (isObj(other) && Object.keys(other).length) warnings.push(`The blueprint's ${generator === 'create' ? '"sheet" (Profile)' : '"spc" (Create)'} mechanics don't apply on the ${GENERATORS[generator]} and were left out.`)
  mechanics.closed = (Array.isArray(me.closed) ? me.closed : []).map(x => str(x, 40)).filter(Boolean)
  if (me.complete === false) mechanics.complete = false
  if (!mechanics.block) delete mechanics.closed
  const schemaKeys = generator === 'create' ? SPC_KEYS : SHEET_KEYS
  for (const k of mechanics.closed ?? []) if (!schemaKeys.includes(k)) warnings.push(`"closed" names "${k}", which isn't a list on the ${generator === 'create' ? 'SPC' : 'sheet'} (${schemaKeys.join(', ')}); ignored.`)
  if (mechanics.closed) mechanics.closed = mechanics.closed.filter(k => schemaKeys.includes(k))
  if (mechanics.block && mechanics.mode === 'guided' && mechanics.closed?.length) warnings.push('"closed" lists only apply in exact mode; in guided mode they are a suggestion.')

  // ---- Nightfeed
  const nf0 = isObj(json.nightfeed) ? json.nightfeed : null
  let nightfeed = null
  if (nf0) {
    nightfeed = {}
    if (nf0.mode != null) { if (FEED_MODES.includes(lower(nf0.mode))) nightfeed.mode = lower(nf0.mode); else warnings.push(`Twitter mode "${str(nf0.mode, 20)}" isn't auto, yes or none; left as it is.`) }
    if (nf0.history != null) { if (FEED_HISTORY.includes(lower(nf0.history))) nightfeed.history = lower(nf0.history); else warnings.push(`Twitter history "${str(nf0.history, 20)}" isn't none, few, some or lots; left as it is.`) }
    if (str(nf0.notes)) nightfeed.notes = str(nf0.notes, 4000)
  }

  // ---- phone & city (0.62.0): Calls, Contacts, Maps, Airbnb, Tinder
  const phone = readPhoneBlock(json.phone, warnings).plan

  // ---- assets
  const a = isObj(json.assets) ? json.assets : {}
  const assets = {}
  if (a.portrait) {
    const p = safeImagePath(a.portrait)
    if (p) assets.portrait = p
    else warnings.push(`The portrait "${str(a.portrait, 120)}" isn't a usable Foundry image path (a relative path inside Foundry's data folder, ending in an image extension; no web addresses). Attach the image with the paperclip instead.`)
  }
  if (a.replacePortrait === true) assets.replacePortrait = true

  const data = { schemaVersion: BLUEPRINT_VERSION, format: BLUEPRINT_FORMAT, generator, metadata, settings, request, brief: { fields, lean, tones, ties, avoid, include, notes }, creation, mechanics, nightfeed, phone, assets }
  const summary = summarize(data, ctx)
  return { ok: true, errors, warnings, data, summary }
}

/** The numbers and lines the import preview shows. */
export function summarize (data, ctx = {}) {
  const f = data.brief.fields
  const must = Object.keys(f).filter(id => !data.brief.lean[id]).length
  const mech = data.mechanics
  const locked = mech.block ? lockCount(mech.block) : 0
  return {
    name: f.name || data.mechanics.block?.name || data.metadata.title || '(no name given)',
    generator: data.generator,
    settings: data.settings,
    briefFields: Object.keys(f).length,
    must,
    lean: Object.keys(f).length - must,
    tones: data.brief.tones.length,
    ties: data.brief.ties.length,
    unresolvedTies: data.brief.ties.filter(t => t.status === 'unresolved').length,
    ambiguousTies: data.brief.ties.filter(t => t.status === 'ambiguous').length,
    notesWords: data.brief.notes.split(/\s+/).filter(Boolean).length,
    mechanics: mech.block ? `${mech.mode === 'exact' ? 'Exact (locked)' : 'Guided'}: ${locked} value${locked === 1 ? '' : 's'}${mech.closed?.length ? `, closed lists: ${mech.closed.join(', ')}` : ''}` : 'None (the AI builds them)',
    skipsSheetStep: data.generator === 'profile' && mech.mode === 'exact' && mech.complete !== false && !!ctx.vocab && sheetIsComplete(mech.block, ctx.vocab) && !sheetGaps(mech.block).length,
    xp: data.creation.startingXP != null || data.creation.xpLog?.length ? `${data.creation.startingXP ?? '?'} XP${data.creation.xpLog?.length ? `, ${data.creation.xpLog.length} advancement${data.creation.xpLog.length === 1 ? '' : 's'} logged (${data.creation.xpLog.reduce((s, x) => s + x.cost, 0)} spent)` : ''}` : 'None',
    nightfeed: data.nightfeed ? [data.nightfeed.mode && `mode ${data.nightfeed.mode}`, data.nightfeed.history && `${data.nightfeed.history} history`, data.nightfeed.notes && 'a note'].filter(Boolean).join(', ') || 'Empty' : 'Not set',
    phone: phoneSummary(data.phone),
    portrait: data.assets.portrait || ''
  }
}

/** Whether the tab already has a draft worth asking about before an import overwrites it. */
export function hasDraft (state) {
  const b = state.brief ?? {}
  return !!(String(state.request ?? '').trim() || Object.values(b.fields ?? {}).some(v => String(v ?? '').trim()) || (b.tones ?? []).length || (b.ties ?? []).length || String(b.notes ?? '').trim() || String(b.avoid ?? '').trim() || state.blueprint)
}

const tieKey = t => `${t.actorId || lower(t.name)}|${t.role}`

/**
 * Write a read blueprint into a tab's state. `mode`: 'replace' (the form becomes the blueprint;
 * attachments and the portrait are kept) or 'merge' (the blueprint's values win where it gives one;
 * everything else on the form stays: tones and ties are added without duplicates, notes and avoid
 * are appended unless already there). `tab`: 'create' | 'profile'. `tieChoices`: { index: actorId }
 * for ambiguous ties. Returns a list of what changed, for the note under the form.
 */
export function applyBlueprint (state, data, { tab, mode = 'replace', tieChoices = {}, people = [], newNightfeed = () => ({ mode: 'auto', notes: '', history: 'some', open: false }) } = {}) {
  const changed = []
  const merge = mode === 'merge'
  const s = data.settings
  const keys = tab === 'create' ? ['spcType', 'tier', 'depth', 'focus', 'coterieId'] : ['charType', 'detail', 'ageClass', 'powerTier', 'focus', 'coterieId']
  for (const k of keys) if (s[k] !== undefined && s[k] !== state[k]) { state[k] = s[k]; changed.push(k) }
  if (data.request) {
    if (merge && String(state.request ?? '').trim() && !String(state.request).includes(data.request)) state.request = `${String(state.request).trim()}\n\n${data.request}`
    else state.request = data.request
    changed.push('description')
  } else if (!merge) state.request = ''

  // brief
  const b = merge ? { ...newBrief(), ...state.brief, fields: { ...(state.brief?.fields ?? {}) }, lean: { ...(state.brief?.lean ?? {}) }, tones: [...(state.brief?.tones ?? [])], ties: [...(state.brief?.ties ?? [])] } : { ...newBrief(), open: true }
  for (const [id, v] of Object.entries(data.brief.fields)) {
    b.fields[id] = v
    if (data.brief.lean[id]) b.lean[id] = true
    else delete b.lean[id]
  }
  for (const t of data.brief.tones) if (!b.tones.includes(t)) b.tones.push(t)
  data.brief.ties.forEach((t, i) => {
    let tie = { actorId: t.actorId, name: t.name, what: t.what, role: t.role, note: t.note }
    if (t.status === 'ambiguous') {
      const chosen = t.choices.find(c => c.id === tieChoices[i])
      tie = chosen ? { ...tie, actorId: chosen.id, name: chosen.name, what: chosen.what } : { ...tie, unresolved: true }
    } else if (t.status === 'unresolved') tie.unresolved = true
    if (!b.ties.some(x => tieKey(x) === tieKey(tie))) b.ties.push(tie)
  })
  if (data.brief.avoid) {
    const have = String(b.avoid ?? '').trim()
    b.avoid = merge && have ? (have.toLowerCase().includes(data.brief.avoid.toLowerCase()) ? have : `${have}; ${data.brief.avoid}`) : data.brief.avoid
  }
  if (data.brief.include) {
    const have = String(b.include ?? '').trim()
    const add = data.brief.include.split('\n').filter(x => !merge || !have.toLowerCase().includes(x.toLowerCase()))
    b.include = merge && have ? [have, ...add].filter(Boolean).join('\n') : data.brief.include
  }
  if (data.brief.notes) {
    const have = String(b.notes ?? '').trim()
    b.notes = merge && have ? (have.includes(data.brief.notes) ? have : `${have}\n\n${data.brief.notes}`.slice(0, NOTES_MAX)) : data.brief.notes
  }
  b.open = true
  state.brief = b
  const nb = Object.keys(data.brief.fields).length + data.brief.tones.length + data.brief.ties.length
  if (nb || data.brief.notes || data.brief.avoid || data.brief.include) changed.push('character brief')

  // Nightfeed: only the keys the blueprint gives
  if (data.nightfeed) {
    state.nightfeed = { ...(merge ? state.nightfeed ?? newNightfeed() : newNightfeed()), ...data.nightfeed, open: true }
    changed.push('Twitter account')
  } else if (!merge) state.nightfeed = newNightfeed()

  // 0.62.0: Phone & city: replace takes the blueprint's plan (or none); merge adds to the tab's
  if (data.phone) {
    state.phone = { ...(merge ? mergePhone(state.phone, data.phone) : { ...newPhone(), ...data.phone }), jsonDraft: null, jsonError: '', open: true }
    changed.push('phone & city')
  } else if (!merge) state.phone = newPhone()

  // creation, mechanics and metadata ride on the tab as its blueprint
  const prev = merge ? state.blueprint : null
  state.blueprint = {
    metadata: { ...(prev?.metadata ?? {}), ...data.metadata },
    creation: { ...(prev?.creation ?? {}), ...data.creation },
    mechanics: data.mechanics.block ? data.mechanics : (prev?.mechanics ?? data.mechanics),
    generator: data.generator
  }
  if (data.mechanics.block) changed.push(data.mechanics.mode === 'exact' ? 'locked mechanics' : 'guided mechanics')
  if (Object.keys(data.creation).length) changed.push('creation requirements')

  // portrait: a new draft takes it; an actor being edited keeps its own unless the blueprint asks to replace it
  if (data.assets.portrait && (!state.editActorId || data.assets.replacePortrait)) {
    state.portraitPath = data.assets.portrait
    state.portraitOff = false
    changed.push('portrait')
  }
  state.lockAck = false
  return changed
}

/** The blueprint's extra request text: creation requirements, the XP log, and its mechanics (guided as guidance, exact as locked). */
export function blueprintRequestText (bp, generator) {
  if (!bp) return ''
  const out = []
  const c = bp.creation ?? {}
  const req = []
  if (c.startingXP != null) req.push(`- Starting XP: ${c.startingXP}. Spend it on the sheet as the instructions say.`)
  for (const i of c.instructions ?? []) req.push(`- ${i}`)
  if (c.xpLog?.length) req.push('- Advancement already bought (reflect it on the sheet):', ...c.xpLog.map(x => `  - ${x.trait}${x.from !== '' || x.to !== '' ? ` ${x.from} → ${x.to}` : ''}${x.cost ? ` (${x.cost} XP)` : ''}${x.note ? `: ${x.note}` : ''}`))
  if (req.length) out.push('CREATION REQUIREMENTS (from the Storyteller\'s blueprint; follow them exactly)', ...req)
  const m = bp.mechanics
  if (m?.block) {
    const what = generator === 'create' ? 'SPC' : 'sheet'
    if (m.mode === 'exact') out.push(lockedText(m.block, { closed: m.closed ?? [], what }))
    else out.push(`SUGGESTED MECHANICS (from the Storyteller's blueprint; follow them closely, adjusting only where the rules or the rest of the request demand it)\n${JSON.stringify(m.block, null, 1)}`)
  }
  return out.join('\n')
}

/** The locked block in force for a tab (exact mode only), or null. */
export const lockedBlock = bp => (bp?.mechanics?.mode === 'exact' && bp.mechanics.block ? bp.mechanics.block : null)

/**
 * A blueprint of what is on the tab now. `generated`: the generated sheet (Profile) or SPC spec (Create),
 * included as EXACT mechanics only when asked (`lockGenerated`).
 */
export function exportBlueprint (state, tab, { generated = null, lockGenerated = false, now = new Date().toISOString() } = {}) {
  const b = state.brief ?? newBrief()
  const fields = {}
  for (const f of BRIEF_FIELDS) {
    const v = String(b.fields?.[f.id] ?? '').trim()
    if (v) fields[f.id] = { value: v, lean: !!b.lean?.[f.id] }
  }
  const bp = state.blueprint ?? {}
  const settings = tab === 'create'
    ? { spcType: state.spcType || '', tier: state.tier || '', depth: state.depth || 'standard', focus: state.focus || '', coterie: state.coterieId || '' }
    : { charType: state.charType, importance: state.detail, ageClass: state.ageClass || '', powerTier: state.powerTier, focus: state.focus || '', coterie: state.coterieId || '' }
  for (const k of Object.keys(settings)) if (settings[k] === '') delete settings[k]
  let mechanics = bp.mechanics?.block ? { mode: bp.mechanics.mode, [tab === 'create' ? 'spc' : 'sheet']: bp.mechanics.block, ...(bp.mechanics.closed?.length ? { closed: bp.mechanics.closed } : {}), ...(bp.mechanics.complete === false ? { complete: false } : {}) } : { mode: 'guided' }
  if (generated && lockGenerated) {
    const block = JSON.parse(JSON.stringify(generated))
    for (const k of ['warnings', 'actorType']) delete block[k]
    mechanics = { mode: 'exact', [tab === 'create' ? 'spc' : 'sheet']: block }
  }
  const nf = state.nightfeed
  const name = fields.name?.value || generated?.name || ''
  return {
    schemaVersion: BLUEPRINT_VERSION,
    format: BLUEPRINT_FORMAT,
    generator: tab,
    metadata: { ...(bp.metadata ?? {}), title: bp.metadata?.title || name || 'Untitled character', modified: now, created: bp.metadata?.created || now },
    settings,
    request: String(state.request ?? '').trim(),
    brief: {
      fields,
      tones: [...(b.tones ?? [])],
      ties: (b.ties ?? []).map(t => ({ actorId: t.actorId || '', name: t.name, role: t.role, note: t.note || '', ...(t.unresolved ? { unresolved: true } : {}) })),
      avoid: String(b.avoid ?? '').trim(),
      ...(String(b.include ?? '').trim() ? { include: String(b.include).trim().split('\n').map(x => x.trim()).filter(Boolean) } : {}),
      notes: String(b.notes ?? '').trim()
    },
    creation: { ...(bp.creation ?? {}) },
    mechanics,
    nightfeed: nf ? { mode: nf.mode, history: nf.history, notes: String(nf.notes ?? '').trim() } : { mode: 'auto', history: 'some', notes: '' },
    phone: phoneBlock(state.phone),
    assets: state.portraitPath ? { portrait: state.portraitPath } : {}
  }
}

/** A file name for an exported blueprint. */
export const blueprintFileName = bp => `${String(bp.metadata?.title || 'character').normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'character'}.blueprint.json`
