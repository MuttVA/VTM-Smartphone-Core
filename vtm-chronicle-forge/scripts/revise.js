/**
 * VtM Chronicle Suite — Forge: revising an existing character (0.51.0), pure logic
 *
 * No Foundry calls, so all of it is checked in Node. revise-world.js does the
 * reading and writing; revise-app.js is the window.
 *
 * A character is revised as SECTIONS (identity, attributes, powers, history,
 * schemes...). The AI writes a new version; the window shows each section that
 * changed side by side, and the Storyteller ticks which sections to take. A
 * locked section is sent to the AI as fixed and is copied back from the old
 * version afterwards, whatever the AI wrote. Two kinds of character exist:
 *  - "sheet": a full vampire / ghoul / mortal / hunter / werewolf actor, with
 *    a Forge Profile (prose) beside the sheet;
 *  - "spc": a wod5e Storyteller character (standard and exceptional pools),
 *    whose story lives in its own bio block.
 * Sheets made by hand (no Forge data) are read back from the actor itself.
 */

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const list = v => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v])
const lower = s => String(s ?? '').trim().toLowerCase()

// ------------------------------------------------------------------ sections

/** The parts of a full sheet, in the order the window shows them. `fields` are paths into the sheet. */
export const SHEET_SECTIONS = [
  { id: 'name', label: 'Name', fields: ['name', 'alias', 'pronouns'] },
  { id: 'identity', label: 'Identity', fields: ['concept', 'clan', 'sect', 'coterie', 'sire', 'generation', 'bloodPotency', 'humanity', 'hunger', 'predatorType', 'predatorNote', 'ageClass', 'apparentAge', 'actualAge', 'born', 'embraced', 'hunter', 'werewolf'] },
  { id: 'drives', label: 'Ambition, Desire, Convictions', fields: ['ambition', 'desire', 'convictions'] },
  { id: 'attributes', label: 'Attributes', fields: ['attributes', 'health', 'willpower'] },
  { id: 'skills', label: 'Skills', fields: ['skills'] },
  { id: 'powers', label: 'Disciplines and powers', fields: ['disciplines', 'edges', 'gifts'] },
  { id: 'advantages', label: 'Merits and Backgrounds', fields: ['advantages'] },
  { id: 'flaws', label: 'Flaws', fields: ['flaws'] },
  { id: 'equipment', label: 'Gear', fields: ['equipment'] },
  { id: 'extras', label: 'Distinctions and dice pools', fields: ['distinctions', 'dicePools'] }
]

/** The parts of a quick SPC. */
export const SPC_SECTIONS = [
  { id: 'name', label: 'Name', fields: ['name'] },
  { id: 'identity', label: 'Identity', fields: ['title', 'summary', 'tier', 'vampire', 'hunter', 'werewolf', 'bio.concept', 'bio.ambition', 'bio.desire'] },
  { id: 'pools', label: 'Dice pools, Health, Willpower', fields: ['standardPools', 'exceptionalPools', 'generalDifficulty', 'health', 'willpower'] },
  { id: 'powers', label: 'Disciplines, powers and traits', fields: ['disciplines', 'edges', 'gifts', 'traits'] },
  { id: 'features', label: 'Merits, Backgrounds, Flaws', fields: ['features'] },
  { id: 'gear', label: 'Gear', fields: ['gear'] },
  { id: 'story', label: 'Look, personality, history', fields: ['bio.appearance', 'bio.personality', 'bio.history'] },
  { id: 'secrets', label: 'Secrets and hooks', fields: ['bio.secrets', 'bio.hooks'] }
]

/** The parts of a Forge Profile (the prose that also fills the Forge Lore journal). */
export const PROFILE_SECTIONS = [
  { id: 'p.headline', label: 'Epitaph and quote', fields: ['epitaph', 'quote'] },
  { id: 'p.history', label: 'Mortal days and Kindred nights', fields: ['mortalTitle', 'mortalDays', 'nightsTitle', 'nights'] },
  { id: 'p.schemes', label: 'Schemes', fields: ['schemes'] },
  { id: 'p.holdings', label: 'Domain and tools', fields: ['domain', 'tools'] },
  { id: 'p.relationships', label: 'Relationships', fields: ['relationships'] },
  { id: 'p.whispers', label: 'Whispers', fields: ['whispers'] },
  { id: 'p.mask', label: 'Mask, Mien, manner, presentation', fields: ['mask', 'mien', 'manner', 'presentation'] },
  { id: 'p.play', label: 'Playing them', fields: ['firstAppearance', 'escalation', 'portrayal', 'sampleLines', 'breakingPoint', 'statNote'] },
  { id: 'p.knowledge', label: 'Who knows what', fields: ['knowledge'] },
  { id: 'p.cast', label: 'Cast and new lore', fields: ['cast', 'canonConnections', 'newLore'] },
  { id: 'p.prompts', label: 'Portrait and token prompts', fields: ['portraitPrompt', 'tokenPrompt'] }
]

export const sectionsFor = kind => (kind === 'spc' ? SPC_SECTIONS : SHEET_SECTIONS)
export const allSections = kind => (kind === 'spc' ? SPC_SECTIONS : [...SHEET_SECTIONS, ...PROFILE_SECTIONS])

export function getPath (obj, path) {
  let cur = obj
  for (const p of path.split('.')) cur = isObj(cur) ? cur[p] : undefined
  return cur
}

export function setPath (obj, path, value) {
  const parts = path.split('.')
  let cur = obj
  for (const p of parts.slice(0, -1)) {
    if (!isObj(cur[p])) cur[p] = {}
    cur = cur[p]
  }
  cur[parts.at(-1)] = value
  return obj
}

const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))

// ------------------------------------------------------------------- display

const LABELS = {
  bloodPotency: 'Blood Potency', predatorType: 'Predator type', predatorNote: 'Hunting', ageClass: 'Age class', apparentAge: 'Looks', actualAge: 'Age',
  mortalTitle: 'Mortal days title', mortalDays: 'Mortal days', nightsTitle: 'Kindred nights title', nights: 'Kindred nights', statNote: 'Stat note',
  firstAppearance: 'First appearance', sampleLines: 'Sample lines', breakingPoint: 'Breaking point', canonConnections: 'Canon used', newLore: 'New lore',
  portraitPrompt: 'Portrait prompt', tokenPrompt: 'Token prompt', standardPools: 'Standard pools', exceptionalPools: 'Exceptional pools', generalDifficulty: 'Difficulty',
  dicePools: 'Dice pools', 'bio.concept': 'Concept', 'bio.ambition': 'Ambition', 'bio.desire': 'Desire', 'bio.appearance': 'Appearance', 'bio.personality': 'Personality',
  'bio.history': 'History', 'bio.secrets': 'Secrets', 'bio.hooks': 'Hooks'
}
const labelOf = path => LABELS[path] ?? (path.split('.').at(-1).replace(/^./, c => c.toUpperCase()))
const titled = s => String(s ?? '').replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase())

function entryText (e) {
  if (!isObj(e)) return String(e ?? '')
  if (e.discipline || e.edge || e.gift) {
    const powers = list(e.powers ?? e.perks).map(p => (isObj(p) ? `${p.name}${p.level ? ` (${p.level})` : ''}` : String(p)))
    return `${titled(e.discipline ?? e.edge ?? e.gift)} ${e.dots ?? ''}${powers.length ? `: ${powers.join(', ')}` : ': no powers'}`
  }
  if (e.conviction) return `${e.conviction}${e.touchstone ? ` (Touchstone: ${e.touchstone})` : ''}`
  if (e.skill && e.value != null) return `${titled(e.skill)} ${e.value}`
  if (e.people) return `${list(e.people).map(p => `${p.name}${p.stance ? ` (${p.stance})` : ''}`).join(', ')}: ${e.text ?? ''}`
  const head = e.name && e.title && e.points != null && !String(e.name).includes('(') ? `${e.name} (${e.title})` : e.name ?? e.title ?? e.label ?? ''
  const dots = e.points != null ? ` ${e.points}` : e.dice != null ? ` ${e.dice} dice` : ''
  const rating = e.rating ? ` [${e.rating}]` : ''
  const body = e.note ?? e.text ?? e.description ?? e.brief ?? (e.paths ? e.paths.join(' + ') : '')
  const verdict = e.verdict ? ` (${e.verdict})` : ''
  return `${head}${dots}${rating}${verdict}${body ? `: ${String(body).split('\n')[0]}` : ''}`
}

/** One value as plain text for the side-by-side view. */
export function valueText (path, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return ''
  if (path === 'attributes' && isObj(v)) return Object.entries(v).map(([k, n]) => `${titled(k)} ${n}`).join(', ')
  if (path === 'skills' && isObj(v)) {
    return Object.entries(v).filter(([, s]) => (isObj(s) ? s.value : s) > 0).map(([k, s]) => `${titled(k)} ${isObj(s) ? s.value : s}${isObj(s) && s.specialties?.length ? ` (${s.specialties.join(', ')})` : ''}`).join(', ')
  }
  if (Array.isArray(v)) return v.map(entryText).filter(Boolean).join('\n')
  if (isObj(v)) return Object.entries(v).filter(([, x]) => x !== '' && x != null && !(Array.isArray(x) && !x.length)).map(([k, x]) => `${labelOf(k)}: ${isObj(x) ? Object.entries(x).map(([a, b]) => `${a} ${b}`).join(', ') : x}`).join('\n')
  return String(v)
}

/** A whole section as labelled plain text. */
export function sectionText (obj, section) {
  if (!obj) return ''
  return section.fields.map(f => {
    const t = valueText(f, getPath(obj, f))
    return t ? `${labelOf(f)}: ${t}` : ''
  }).filter(Boolean).join('\n')
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * Every section, with what it held before and what the new version holds. `changed` says whether
 * the new version is different; `group` is "sheet" or "profile".
 */
export function diffSections (kind, before, after, { beforeProfile = null, afterProfile = null } = {}) {
  const rows = sectionsFor(kind).map(s => ({ id: s.id, label: s.label, group: 'sheet', before: sectionText(before, s), after: sectionText(after, s), changed: s.fields.some(f => !same(getPath(before, f), getPath(after, f))) }))
  if (kind === 'sheet') {
    for (const s of PROFILE_SECTIONS) rows.push({ id: s.id, label: s.label, group: 'profile', before: sectionText(beforeProfile, s), after: sectionText(afterProfile, s), changed: s.fields.some(f => !same(getPath(beforeProfile, f), getPath(afterProfile, f))) })
  }
  return rows
}

// --------------------------------------------------------------------- locks

const findSection = id => [...SHEET_SECTIONS, ...SPC_SECTIONS, ...PROFILE_SECTIONS].find(s => s.id === id)

/** Copy each named section's fields from `from` onto `onto`. Returns a new object. */
function copySections (onto, from, ids, kind, group) {
  const out = clone(onto) ?? {}
  if (!from) return out
  const pool = group === 'profile' ? PROFILE_SECTIONS : sectionsFor(kind)
  for (const id of ids) {
    const s = pool.find(x => x.id === id)
    if (!s) continue
    for (const f of s.fields) {
      const v = getPath(from, f)
      if (v === undefined) continue
      setPath(out, f, clone(v))
    }
  }
  return out
}

/**
 * The new version with every LOCKED section put back exactly as it was. The character's type never
 * changes in a revision (Foundry can't change an actor's type), so those keys always come back too.
 */
export function enforceLocks (kind, before, after, locks = []) {
  const ids = new Set(locks)
  const out = copySections(after, before, [...ids], kind, 'sheet')
  if (kind === 'sheet') {
    out.charType = before?.charType ?? out.charType
    out.actorType = before?.actorType ?? out.actorType
  } else {
    out.spcType = before?.spcType ?? out.spcType
  }
  return out
}

export const enforceProfileLocks = (before, after, locks = []) => (before ? copySections(after, before, locks.filter(id => id.startsWith('p.')), 'sheet', 'profile') : after)

/**
 * The version that gets saved: each TICKED section from the new version, every other section as
 * it was. `take` is the set of ticked section ids. Health and Willpower follow the Attributes taken.
 */
export function combine (kind, before, after, take) {
  const t = take instanceof Set ? take : new Set(take ?? [])
  const keepOld = sectionsFor(kind).map(s => s.id).filter(id => !t.has(id))
  const out = copySections(after, before, keepOld, kind, 'sheet')
  if (kind === 'sheet') {
    out.charType = before?.charType ?? out.charType
    out.actorType = before?.actorType ?? out.actorType
    if (isObj(out.attributes)) {
      out.health = (out.attributes.stamina ?? 1) + 3
      out.willpower = (out.attributes.composure ?? 1) + (out.attributes.resolve ?? 1)
    }
  } else {
    out.spcType = before?.spcType ?? out.spcType
  }
  return out
}

export function combineProfile (before, after, take) {
  const t = take instanceof Set ? take : new Set(take ?? [])
  if (!before) return after
  if (!after) return before
  const keepOld = PROFILE_SECTIONS.map(s => s.id).filter(id => !t.has(id))
  return copySections(after, before, keepOld, 'sheet', 'profile')
}

/** The locked sections as text for the AI's request. */
export function lockedSectionsText (kind, before, beforeProfile, locks = []) {
  const parts = []
  for (const id of locks) {
    const s = findSection(id)
    if (!s) continue
    const isProfile = id.startsWith('p.')
    const obj = isProfile ? beforeProfile : before
    if (!obj) continue
    const vals = Object.fromEntries(s.fields.map(f => [f, getPath(obj, f)]).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)))
    if (Object.keys(vals).length) parts.push(`${s.label}: ${JSON.stringify(vals)}`)
  }
  return parts.length ? `LOCKED (the Storyteller keeps these exactly as they are; reproduce them unchanged and write everything else to fit them):\n${parts.join('\n')}` : ''
}

/** Lines the Storyteller wrote and wants kept word for word, as the AI's instruction. */
export function keepLinesText (lines) {
  const l = list(lines).map(x => String(x).trim()).filter(Boolean)
  return l.length ? `LORE TO KEEP WORD FOR WORD (the Storyteller wrote these; each must appear unchanged somewhere fitting in the profile):\n${l.map(x => `- ${x}`).join('\n')}` : ''
}

/** Split the "keep these lines" box into lines. */
export const parseKeepLines = text => String(text ?? '').split(/\n+/).map(x => x.replace(/^\s*[-*•]\s*/, '').trim()).filter(x => x.length >= 3)

/** Which keep-lines the finished profile no longer contains (spacing and quotes forgiven). */
export function missingKeepLines (profile, lines) {
  const flat = s => lower(s).replace(/[“”"'‘’]/g, '').replace(/\s+/g, ' ')
  const all = flat(JSON.stringify(profile ?? {}))
  return list(lines).filter(l => !all.includes(flat(l)))
}

// ------------------------------------------------------ reading actors back

/** Plain text from the HTML the sheet stores. */
export function htmlToText (html) {
  return String(html ?? '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim()
}

const num = v => {
  const n = Number(isObj(v) ? v.value : v)
  return Number.isFinite(n) ? n : 0
}

/** The Forge character type an actor is (Thin-Blood: a vampire with a Thin-Blood clan or Blood Potency 0 at 14th+ generation). */
export function charTypeOf (actor) {
  if (actor.type !== 'vampire') return ['ghoul', 'mortal', 'hunter', 'werewolf'].includes(actor.type) ? actor.type : ''
  const clan = list(actor.items).find(i => i.type === 'clan')?.name ?? ''
  const gen = parseInt(String(actor.system?.headers?.generation ?? '').replace(/\D/g, ''), 10)
  if (/thin/i.test(clan) || (num(actor.system?.blood?.potency) === 0 && gen >= 14)) return 'thinblood'
  return 'vampire'
}

/** Specialties are skill bonuses with value 1 whose source is the specialty's name (the shape wod5e writes). */
const specialtiesOf = skill => list(skill?.bonuses).filter(b => Number(b?.value) === 1 && list(b?.paths).length === 1 && b?.activeWhen?.check === 'never').map(b => String(b.source ?? '').trim()).filter(Boolean)

/** "<ul><li><strong>Belief</strong> — Touchstone: Name</li></ul>" (or any list) back to pairs. */
export function convictionsFromHtml (html) {
  const items = String(html ?? '').match(/<li[^>]*>[\s\S]*?<\/li>/gi) ?? htmlToText(html).split('\n').filter(Boolean).map(x => `<li>${x}</li>`)
  return items.map(li => {
    const text = htmlToText(li).replace(/^-\s*/, '')
    const m = text.split(/\s+[—–-]\s+Touchstone:\s*/i)
    return { conviction: m[0].trim(), touchstone: (m[1] ?? '').trim() }
  }).filter(c => c.conviction)
}

const itemText = i => htmlToText(i?.system?.description).slice(0, 1500)

/**
 * A full actor (vampire / ghoul / mortal / hunter / werewolf) as the raw sheet the AI writes, read
 * from its own data and items, for a sheet the Forge never made (or one changed by hand since).
 * `actor` is plain data (actor.toObject() with items).
 */
export function sheetRawFromActor (actor) {
  const s = actor.system ?? {}
  const h = s.headers ?? {}
  const items = list(actor.items)
  const of = type => items.filter(i => i.type === type)
  const type = charTypeOf(actor) || 'mortal'
  const raw = {
    name: actor.name,
    charType: type,
    concept: h.concept ?? '',
    ambition: h.ambition ?? '',
    desire: h.desire ?? '',
    sire: h.sire || h.domitor || '',
    generation: h.generation ?? '',
    apparentAge: s.bio?.age?.apparent ?? '',
    actualAge: s.bio?.age?.trueage ?? '',
    born: s.bio?.dateof?.birth ?? '',
    embraced: s.bio?.dateof?.death ?? '',
    bloodPotency: num(s.blood?.potency),
    humanity: num(s.humanity),
    hunger: num(s.hunger),
    clan: of('clan')[0]?.name ?? '',
    predatorType: of('predatorType')[0]?.name ?? '',
    convictions: convictionsFromHtml(h.touchstones),
    attributes: Object.fromEntries(Object.entries(s.attributes ?? {}).map(([k, v]) => [k, num(v) || 1])),
    skills: Object.fromEntries(Object.entries(s.skills ?? {}).filter(([, v]) => num(v) > 0).map(([k, v]) => [k, { value: num(v), specialties: specialtiesOf(v) }])),
    advantages: of('feature').filter(f => f.system?.featuretype !== 'flaw').map(f => ({ kind: f.system?.featuretype === 'merit' ? 'merit' : 'background', name: f.name, points: num(f.system?.points), description: itemText(f) })),
    flaws: of('feature').filter(f => f.system?.featuretype === 'flaw').map(f => ({ name: f.name, points: num(f.system?.points), description: itemText(f) })),
    equipment: [...of('weapon'), ...of('armor'), ...of('gear')].map(g => ({ kind: g.type, name: g.name, description: itemText(g), quantity: g.system?.quantity ?? 1, weaponType: g.system?.weaponType, weaponValue: g.system?.weaponvalue, armorValue: g.system?.armorvalue }))
  }
  const powers = of('power')
  raw.disciplines = Object.entries(s.disciplines ?? {}).filter(([, v]) => num(v) > 0).map(([id, v]) => ({
    discipline: id,
    dots: num(v),
    powers: powers.filter(p => p.system?.discipline === id).map(p => ({ name: p.name, level: num(p.system?.level) || 1, cost: num(p.system?.cost), description: itemText(p) }))
  }))
  if (type === 'hunter') {
    raw.hunter = { creed: of('creed')[0]?.name ?? '', drive: of('drive')[0]?.name ?? '', desperation: num(s.desperation), danger: num(s.danger), despair: num(s.despair) > 0 }
    const perks = of('perk')
    raw.edges = Object.entries(s.edges ?? {}).filter(([, v]) => num(v) > 0).map(([id, v]) => ({ edge: id, dots: num(v), perks: perks.filter(p => p.system?.edge === id).map(p => ({ name: p.name, description: itemText(p) })) }))
  }
  if (type === 'werewolf') {
    raw.werewolf = { auspice: of('auspice')[0]?.name ?? '', tribe: of('tribe')[0]?.name ?? '', rage: num(s.rage) || 1, renown: { glory: num(s.renown?.glory), honor: num(s.renown?.honor), wisdom: num(s.renown?.wisdom) } }
    const gifts = of('gift')
    raw.gifts = Object.entries(s.gifts ?? {}).filter(([, v]) => num(v) > 0).map(([id, v]) => ({ gift: id, dots: num(v), powers: gifts.filter(g => g.system?.giftType === id).map(g => ({ name: g.name, level: num(g.system?.level) || 1, description: itemText(g) })) }))
  }
  return raw
}

/** A wod5e SPC actor as the raw SPC the AI writes. */
export function spcRawFromActor (actor) {
  const s = actor.system ?? {}
  const h = s.headers ?? {}
  const items = list(actor.items)
  const of = type => items.filter(i => i.type === type)
  const type = ['mortal', 'ghoul', 'vampire', 'hunter', 'werewolf'].includes(s.spcType) ? s.spcType : 'mortal'
  const sp = s.standarddicepools ?? {}
  const raw = {
    name: actor.name,
    title: h.concept ?? '',
    spcType: type,
    standardPools: { physical: num(sp.physical), social: num(sp.social), mental: num(sp.mental) },
    exceptionalPools: Object.entries(s.exceptionaldicepools ?? {}).filter(([, v]) => v?.active !== false && num(v) > 0).map(([skill, v]) => ({ skill, value: num(v) })),
    generalDifficulty: { normal: num(s.generaldifficulty?.normal), strongest: num(s.generaldifficulty?.strongest) },
    health: num(s.health?.max) || 4,
    willpower: num(s.willpower?.max) || 3,
    traits: of('trait').map(t => ({ name: t.name, dice: num(t.system?.dice), text: itemText(t) })),
    features: of('feature').map(f => ({ kind: f.system?.featuretype ?? 'merit', name: f.name, points: num(f.system?.points), text: itemText(f) })),
    gear: [...of('weapon'), ...of('armor'), ...of('gear')].map(g => ({ kind: g.type, name: g.name, text: itemText(g), weaponType: g.system?.weaponType, weaponValue: g.system?.weaponvalue, armorValue: g.system?.armorvalue })),
    bio: { concept: h.concept ?? '', ambition: h.ambition ?? '', desire: h.desire ?? '', appearance: htmlToText(s.appearance), history: htmlToText(s.biography), secrets: htmlToText(s.privatenotes), hooks: [] }
  }
  if (type === 'vampire' || type === 'ghoul') {
    raw.vampire = { clan: of('clan')[0]?.name ?? '', generation: h.generation ?? '', bloodPotency: num(s.blood?.potency), hunger: num(s.hunger), humanity: num(s.humanity), predatorType: of('predatorType')[0]?.name ?? '', sire: h.sire || h.domitor || '' }
    const powers = of('power')
    raw.disciplines = Object.entries(s.disciplines ?? {}).filter(([, v]) => num(v) > 0).map(([id, v]) => ({ discipline: id, dots: num(v), powers: powers.filter(p => p.system?.discipline === id).map(p => ({ name: p.name, level: num(p.system?.level) || 1, description: itemText(p) })) }))
  }
  return raw
}

/** The actor's own written notes, as source material the AI must respect when there's no Forge profile. */
export function notesFromActor (actor) {
  const s = actor.system ?? {}
  return [
    ['Biography', s.biography], ['Appearance', s.appearance], ['History', s.bio?.history], ['Private notes', s.privatenotes], ['Notes', s.notes], ['Chronicle tenets', s.headers?.tenets]
  ].map(([label, html]) => [label, htmlToText(html)]).filter(([, t]) => t).map(([label, t]) => `${label}:\n${t.slice(0, 6000)}`).join('\n\n')
}

// ---------------------------------------------------------------- legality

/** In-clan Disciplines (V5 core and the clanbooks), by clan name. Caitiff have none (every Discipline costs 6 per dot). */
export const CLAN_DISCIPLINES = {
  'banu haqim': ['sorcery', 'celerity', 'obfuscate'],
  brujah: ['celerity', 'potence', 'presence'],
  gangrel: ['animalism', 'fortitude', 'protean'],
  hecata: ['auspex', 'fortitude', 'oblivion'],
  lasombra: ['dominate', 'oblivion', 'potence'],
  malkavian: ['auspex', 'dominate', 'obfuscate'],
  ministry: ['obfuscate', 'presence', 'protean'],
  'the ministry': ['obfuscate', 'presence', 'protean'],
  nosferatu: ['animalism', 'obfuscate', 'potence'],
  ravnos: ['animalism', 'obfuscate', 'presence'],
  salubri: ['auspex', 'dominate', 'fortitude'],
  toreador: ['auspex', 'celerity', 'presence'],
  tremere: ['auspex', 'dominate', 'sorcery'],
  tzimisce: ['animalism', 'dominate', 'protean'],
  ventrue: ['dominate', 'fortitude', 'presence'],
  'thin-blood': ['alchemy', 'thin-blood alchemy']
}

/** Blood Potency [lowest, highest] by Generation (V5 core). */
export const BP_RANGE = { 4: [4, 10], 5: [3, 9], 6: [2, 8], 7: [1, 7], 8: [1, 6], 9: [1, 5], 10: [1, 4], 11: [1, 4], 12: [1, 3], 13: [1, 3], 14: [0, 0], 15: [0, 0], 16: [0, 0] }

const NOT_DOT_POWERS = ['sorcery rituals', 'rituals', 'ceremonies', 'alchemy formulae']
const genNumber = g => parseInt(String(g ?? '').replace(/\D/g, ''), 10)
const sumLevels = (from, to, per) => { let c = 0; for (let n = from + 1; n <= to; n++) c += n * per; return c }

/**
 * What a change from `before` to `after` costs in XP under the V5 core rules: Attributes new dots
 * x5, Skills x3, a new specialty 3, in-clan Disciplines x5 (Caitiff x6, out-of-clan x7), Merits and
 * Backgrounds 3 a dot, Blood Potency x10. Lowered traits refund nothing (listed separately).
 * Returns { cost, lines: ["Presence 3 -> 4: 20 XP"], lowered: ["Brawl 3 -> 2"] }.
 */
export function xpCost (before, after) {
  const lines = []
  const lowered = []
  let cost = 0
  const step = (label, a, b, per) => {
    if (b > a) { const c = sumLevels(a, b, per); cost += c; lines.push(`${label} ${a} → ${b}: ${c} XP`) } else if (b < a) lowered.push(`${label} ${a} → ${b}`)
  }
  for (const [k, v] of Object.entries(after?.attributes ?? {})) step(titled(k), num(before?.attributes?.[k]), num(v), 5)
  const skillIds = new Set([...Object.keys(before?.skills ?? {}), ...Object.keys(after?.skills ?? {})])
  for (const k of skillIds) {
    step(titled(k), num(before?.skills?.[k]), num(after?.skills?.[k]), 3)
    const had = new Set(list(before?.skills?.[k]?.specialties).map(lower))
    for (const sp of list(after?.skills?.[k]?.specialties)) if (!had.has(lower(sp))) { cost += 3; lines.push(`${titled(k)} specialty "${sp}": 3 XP`) }
  }
  const clan = lower(after?.clan || before?.clan)
  const inClan = CLAN_DISCIPLINES[clan] ?? []
  const caitiff = clan === 'caitiff'
  const dots = s => Object.fromEntries(list(s?.disciplines).map(d => [d.discipline, d.dots]))
  const b = dots(before)
  const a = dots(after)
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) step(titled(id), num(b[id]), num(a[id]), caitiff ? 6 : inClan.includes(id) ? 5 : 7)
  const feats = s => Object.fromEntries(list(s?.advantages).map(f => [lower(f.name), f]))
  const fb = feats(before)
  for (const [k, f] of Object.entries(feats(after))) {
    const was = num(fb[k]?.points)
    if (num(f.points) > was) { const c = (num(f.points) - was) * 3; cost += c; lines.push(`${f.name} ${was} → ${f.points}: ${c} XP`) } else if (num(f.points) < was) lowered.push(`${f.name} ${was} → ${f.points}`)
  }
  step('Blood Potency', num(before?.bloodPotency), num(after?.bloodPotency), 10)
  return { cost, lines, lowered }
}

/**
 * Rules problems on a full sheet: powers above their Discipline's dots, more powers than dots, dots
 * with no powers, Blood Potency outside its Generation's range, traits out of range. Warnings only:
 * the Storyteller decides.
 */
export function legality (sheet) {
  const w = []
  if (!sheet) return w
  for (const [k, v] of Object.entries(sheet.attributes ?? {})) if (v < 1 || v > 5) w.push(`${titled(k)} is ${v}; Attributes run 1-5.`)
  for (const [k, v] of Object.entries(sheet.skills ?? {})) if (num(v) > 5) w.push(`${titled(k)} is ${num(v)}; Skills run 0-5.`)
  for (const d of [...list(sheet.disciplines), ...list(sheet.edges), ...list(sheet.gifts)]) {
    const name = titled(d.discipline ?? d.edge ?? d.gift)
    const powers = list(d.powers ?? d.perks)
    const counted = powers.filter(p => !NOT_DOT_POWERS.some(x => lower(p.name).includes(x)) && !p.amalgam)
    if (d.dots > 0 && !powers.length) w.push(`${name} ${d.dots} has no powers.`)
    if (d.dots > 0 && d.discipline && counted.length > d.dots) w.push(`${name} has ${counted.length} powers for ${d.dots} dot${d.dots === 1 ? '' : 's'} (one power per dot).`)
    for (const p of powers) if (Number(p.level) > d.dots) w.push(`"${p.name}" is level ${p.level}, above ${name} ${d.dots}.`)
  }
  const gen = genNumber(sheet.generation)
  if (sheet.charType === 'vampire' && BP_RANGE[gen]) {
    const [lo, hi] = BP_RANGE[gen]
    if (sheet.bloodPotency < lo || sheet.bloodPotency > hi) w.push(`Blood Potency ${sheet.bloodPotency} is outside ${gen}th Generation's ${lo}-${hi}.`)
  }
  if (sheet.humanity > 10 || sheet.humanity < 0) w.push(`Humanity ${sheet.humanity} is outside 0-10.`)
  const flawPts = list(sheet.flaws).reduce((s, f) => s + num(f.points), 0)
  const advPts = list(sheet.advantages).reduce((s, f) => s + num(f.points), 0)
  if (['vampire', 'thinblood'].includes(sheet.charType) && advPts > 0 && flawPts === 0) w.push('No Flaws at all; V5 characters usually carry a few points of them.')
  return w
}

// ----------------------------------------------------------- AI requests

/** The note the window sends with a fine-tune, so the profile follows the sheet's changes. */
export function sheetChangeLines (rows) {
  return rows.filter(r => r.group === 'sheet' && r.changed).map(r => `${r.label}: ${r.before ? r.before.replace(/\n/g, '; ') : '(nothing)'} → ${r.after ? r.after.replace(/\n/g, '; ') : '(nothing)'}`).join('\n')
}

/** The user turn for a "new concept" rewrite of a full sheet. */
export function newConceptSheetRequest ({ note, sheetJson, charType, notes = '', locked = '' }) {
  return [
    'REVISION: NEW CONCEPT. Rebuild this EXISTING character around the concept below: clan or bloodline (if the concept calls for it), Attributes, Skills, Disciplines and powers, Merits, Backgrounds, Flaws, gear, ambition, desire and convictions. Keep anything from the old sheet that still fits the new concept; change everything that does not.',
    `The character type stays ${charType} (the sheet's type cannot change).`,
    `NEW CONCEPT\n${String(note ?? '').trim()}`,
    `THE CHARACTER AS THEY ARE NOW\n${sheetJson}`,
    notes ? `WHAT IS WRITTEN ON THEIR SHEET NOW (keep facts from it unless the new concept replaces them)\n${notes}` : '',
    locked
  ].filter(Boolean).join('\n\n')
}

/** The user turn for a fine-tune of a sheet or SPC: only the named changes. */
export function fineTuneRequest ({ note, what = 'character sheet', json, notes = '', locked = '' }) {
  return [
    `REVISION: FINE-TUNE. Here is the existing ${what}. Change ONLY what the Storyteller's note asks for (and whatever that change strictly requires, such as a power's level following its Discipline's dots). Everything else stays exactly as it is.`,
    `THE ${what.toUpperCase()} NOW\n${json}`,
    notes ? `WHAT IS WRITTEN ON THEIR SHEET NOW\n${notes}` : '',
    locked,
    `THE STORYTELLER'S NOTE\n${String(note ?? '').trim()}`
  ].filter(Boolean).join('\n\n')
}

/** Profile-step extras: the old prose (or the sheet's own notes), keep-lines and locks. */
export function profileRevisionExtras ({ mode, note, oldProfileText = '', notes = '', journalText = '', changes = '', locked = '', keep = '' }) {
  return [
    mode === 'concept'
      ? `REVISION: NEW CONCEPT. This character already exists and is being rebuilt as: ${String(note ?? '').trim()}\nWrite the profile for who they are NOW. Carry over the people, places and history from the old version that still fit; replace what the new concept contradicts.`
      : `REVISION: FINE-TUNE. Keep the existing profile below as it is except where the Storyteller's note or the sheet's changes require a change. Storyteller's note: ${String(note ?? '').trim()}`,
    changes ? `THE SHEET CHANGED LIKE THIS\n${changes}` : '',
    oldProfileText ? `THE PROFILE AS IT IS NOW\n${oldProfileText}` : '',
    journalText ? `THEIR FORGE LORE JOURNAL AS IT READS NOW (the Storyteller may have edited it by hand; keep those edits)\n${journalText}` : '',
    notes ? `WHAT IS WRITTEN ON THEIR SHEET NOW (source material: keep its facts)\n${notes}` : '',
    locked,
    keep
  ].filter(Boolean).join('\n\n')
}
