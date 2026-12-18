/**
 * VtM Chronicle Suite — Forge: the cast of the chronicle (pure logic)
 *
 * Everyone who already exists in the world, one line each: name, what they
 * are (clan, sect, concept), where they are, how they stand with the coterie.
 * Every request is told about the people it bears on (those it names, those of
 * the place or coterie chosen, and for the Co-GM those on the scene), with the
 * parts of their own sheets that bear on it, so the AI ties new characters to
 * the people already there instead of inventing near-duplicates. The rest of
 * the cast goes as names only. Ported from the DnD Athenaeum's Cast index
 * (1.14.0 to 1.20.3). No Foundry calls here, so it is checked in Node;
 * cast-world.js reads Foundry.
 */

import { passages, pick } from './retrieval.js'

export const CAST_DEFAULTS = { use: true, max: 16, budget: 8000, roster: 1500 }
export const STANCES = ['ally', 'friendly', 'neutral', 'wary', 'rival', 'enemy']
const STANCE_TEXT = { ally: 'an ally of the coterie', friendly: 'friendly to the coterie', neutral: 'neutral toward the coterie', wary: 'wary of the coterie', rival: 'a rival of the coterie', enemy: 'an enemy of the coterie' }
const TYPE_TEXT = { vampire: 'vampire', ghoul: 'ghoul', mortal: 'mortal', hunter: 'hunter', werewolf: 'werewolf', spc: '' }

const NOWHERE = 'No place yet'
const NAMED_MAX = 2200
const NEARBY_MAX = 500

export const norm = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’]/g, "'").replace(/[^a-z0-9' -]+/g, ' ').replace(/\s+/g, ' ').trim()
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const plain = html => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()

/** A sheet's HTML as text that keeps its paragraphs and headings (so passages are cut at them). */
export function blocks (html) {
  return String(html ?? '')
    .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, (m, t) => `\n\n### ${plain(t)}\n`)
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|li|div|blockquote)>|<br\s*\/?>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** A sheet's HTML by its headings: [{ title, text }] (text before the first heading has the title ""). */
export function sectionsOf (html) {
  const out = []
  const parts = String(html ?? '').split(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i)
  for (let i = 0; i < parts.length; i += 2) {
    const title = i ? plain(parts[i - 1]) : ''
    const text = plain(parts[i])
    if (text) out.push({ title, text })
  }
  return out
}

const LINE = 420
const sentences = (t, n = LINE) => {
  const s = String(t ?? '').trim()
  if (s.length <= n) return s
  const cut = s.slice(0, n)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  return end > n * 0.45 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`
}
const firstSentence = t => { const s = String(t ?? '').trim().split(/(?<=[.!?])\s/)[0] ?? ''; return s.length > 20 && s.length < 240 ? s : '' }

/** Whether a text names someone: their full name, or a first or last name of four letters or more that is not a common word. */
export function names (text, name) {
  const t = ` ${norm(text)} `
  const n = norm(name)
  if (!n) return false
  if (t.includes(` ${n} `) || t.includes(` ${n}'s `)) return true
  return n.split(' ').filter(w => w.length >= 4 && !COMMON.has(w)).some(w => t.includes(` ${w} `) || t.includes(` ${w}'s `))
}
const COMMON = new Set(['the', 'black', 'white', 'iron', 'stone', 'storm', 'night', 'silver', 'golden', 'young', 'elder', 'sister', 'brother', 'father', 'mother', 'captain', 'master', 'keeper', 'lady', 'lord', 'prince', 'baron', 'doctor', 'saint', 'king', 'queen', 'blood', 'dark', 'officer', 'detective', 'sheriff', 'nosferatu', 'ventrue', 'toreador', 'brujah', 'gangrel', 'malkavian', 'tremere', 'lasombra', 'banu', 'haqim', 'ministry', 'hecata', 'ravnos', 'salubri', 'tzimisce', 'caitiff', 'thin', 'blooded'])

const KIND_TEXT = { vampire: 'vampire', ghoul: 'ghoul', mortal: 'mortal', hunter: 'hunter', werewolf: 'werewolf', thinblood: 'thin-blood' }

/**
 * One line of the cast from an actor's data: { id, name, what, place, placeFrom, groups, stance, pc, note, bio, card }, or null for
 * something that is not a person of the story (a group actor, a numbered copy, a nameless stat block, someone the GM left out).
 * `a`: { id, name, type, system, flags, items: [{ type, name }], prototypeToken }. `pcIds`: the players' characters.
 * `groupsOf`: { [actor id]: [coterie names] }.
 */
export function castEntry (a, { pcIds = new Set(), groupsOf = {}, moduleId = 'vtm-chronicle-forge' } = {}) {
  if (!a?.name || a.type === 'group') return null
  const f = a.flags?.[moduleId] ?? {}
  if (f.copyOf || f.castHidden) return null
  const id = a.id ?? a._id
  const pc = pcIds.has(id)
  const sys = a.system ?? {}
  const headers = sys.headers ?? {}
  const spec = f.spec ?? {}
  const sheet = f.sheet ?? {}
  const profile = f.profile ?? {}
  const bioHtml = String(sys.biography ?? '')
  const gmHtml = String(sys.privatenotes ?? '')
  const bioPlain = plain(bioHtml)
  const story = pc || f.generated || bioPlain.length + plain(gmHtml).length >= 60 || headers.concept || headers.ambition
  if (!story) return null

  const clan = sheet.clan || spec.vampire?.clan || (a.items ?? []).find(i => i.type === 'clan')?.name || f.light?.clan || ''
  const kind = sheet.charType || (a.type === 'spc' ? sys.spcType : a.type) || ''
  const sect = sheet.sect || ''
  const concept = f.title || spec.title || sheet.concept || headers.concept || ''
  const what = pc
    ? ['player character', clan || KIND_TEXT[kind] || TYPE_TEXT[a.type] || ''].filter(Boolean).join(', ')
    : [concept, clan || KIND_TEXT[kind] || '', sect].filter(Boolean).filter((x, i, l) => l.findIndex(y => norm(y) === norm(x)) === i).join(', ')
  const groups = (groupsOf[id] ?? []).filter(Boolean)
  const place = f.castPlace || f.place || sheet.coterie || groups[0] || ''
  const disp = a.prototypeToken?.disposition
  const stance = pc ? '' : (STANCES.includes(f.stance) ? f.stance : disp === 1 ? 'ally' : disp === -1 ? 'enemy' : '')
  const summary = spec.summary || profile.quote || ''
  const note = firstSentence(summary) || firstSentence(bioPlain.replace(/^Found at:[^.]*\.?/i, ''))

  // Everything the sheet says, for the passages a request bears on: the public story, the GM's notes (marked), what they want
  const want = [headers.ambition && `Ambition: ${plain(headers.ambition)}`, headers.desire && `Desire: ${plain(headers.desire)}`].filter(Boolean).join('\n')
  const ties = [headers.sire && `Sire: ${plain(headers.sire)}`, headers.domitor && `Domitor: ${plain(headers.domitor)}`, ...(profile.relationships ?? []).map(r => `${r.name}${r.stance ? ` (${r.stance})` : ''}: ${r.text}`)].filter(Boolean)
  const bio = pc ? '' : [
    want,
    ties.length ? `### Ties\n${ties.join('\n')}` : '',
    blocks(bioHtml),
    gmHtml.trim() ? `### For the Storyteller only\n${blocks(gmHtml)}` : ''
  ].filter(Boolean).join('\n\n')

  const facts = factsOf({ kind, clan, sect, concept, sheet, spec, headers, sys })

  // 0.51.2: who they are bound to, from their own Forge profile (lover, sire, rival...), so others are written consistently with it
  const rels = (profile.relationships ?? []).map(r => ({ name: r.name ?? '', stance: r.stance ?? '', text: plain(r.text) })).filter(r => r.name)
  if (headers.sire && !rels.some(r => norm(r.name) === norm(plain(headers.sire)))) rels.unshift({ name: plain(headers.sire), stance: 'Sire', text: '' })
  const epitaph = profile.epitaph || ''

  return { id, name: a.name, what, facts, rels, epitaph, place, placeFrom: f.castPlace ? 'gm' : place ? 'sheet' : '', groups, stance, pc, note, bio, card: pc ? null : card({ bioHtml, gmHtml, headers, spec, profile, ties, summary }) }
}

const ordinalOf = g => {
  const t = String(g ?? '').trim()
  if (!/^\d+$/.test(t)) return t
  const n = Number(t)
  return `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

/**
 * 0.51.1: the hard facts on someone's sheet (kind, clan, Generation, age class, when Embraced and
 * born, true and apparent age, Blood Potency, sect, role), one line. A new character written next to
 * them must never contradict these, and must not make up the ones that are missing.
 */
export function factsOf ({ kind = '', clan = '', sect = '', concept = '', sheet = {}, spec = {}, headers = {}, sys = {} } = {}) {
  const v = spec.vampire ?? {}
  const gen = ordinalOf(sheet.generation || v.generation || headers.generation || '')
  const embraced = sheet.embraced || (['vampire', 'thinblood'].includes(kind) ? sys.bio?.dateof?.death : '') || ''
  const born = sheet.born || sys.bio?.dateof?.birth || ''
  const trueAge = sheet.actualAge || sys.bio?.age?.trueage || ''
  const looks = sheet.apparentAge || sys.bio?.age?.apparent || ''
  const bp = sheet.bloodPotency ?? v.bloodPotency ?? sys.blood?.potency
  const isVamp = ['vampire', 'thinblood'].includes(kind)
  return [
    KIND_TEXT[kind] ?? '',
    clan,
    isVamp && gen ? `${gen} Generation` : '',
    sheet.ageClass || '',
    isVamp && Number.isFinite(Number(bp)) && bp !== '' && bp != null ? `Blood Potency ${bp}` : '',
    embraced ? `Embraced ${plain(embraced)}` : '',
    born ? `born ${plain(born)}` : '',
    trueAge ? `true age ${plain(trueAge)}` : '',
    looks ? `looks ${plain(looks)}` : '',
    sect,
    concept ? `role: ${plain(concept)}` : ''
  ].filter(Boolean).join('; ')
}

// which sections answer which question, first match wins
const CARD = [
  ['who', /^(at a glance|identity|overview|who they are|role|background|history|summary|personality)$/i],
  ['wants', /ambition|motivat|goals?\b|want|agenda|desire|schemes?/i],
  ['ties', /relationship|connection|\bbonds?\b|\bties\b|allies|touchstone/i],
  ['secret', /secret|hidden|\bdebt\b|breaking point/i],
  ['hook', /hooks?\b|first appearance|at the table|story use/i]
]
const NOT_CARD = /appearance|mien|possession|gear|equipment|dice|pool/i

/** The GM's card for someone: { who, wants, ties, secret, hook } ("" where the sheet has nothing). */
export function card ({ bioHtml = '', gmHtml = '', headers = {}, spec = {}, profile = {}, ties = [], summary = '' }) {
  const secs = [...sectionsOf(bioHtml), ...sectionsOf(gmHtml)]
  const out = {}
  for (const [key, re] of CARD) {
    const s = secs.find(x => x.title && !NOT_CARD.test(x.title) && re.test(x.title))
    out[key] = s ? sentences(s.text) : ''
  }
  const want = [plain(headers.ambition), plain(headers.desire)].filter(Boolean)
  if (want.length) out.wants = sentences(want.join(' Desire: '))
  if (!out.who) out.who = sentences(summary || secs.find(x => !x.title || !NOT_CARD.test(x.title))?.text || '')
  if (!out.ties && ties.length) out.ties = sentences(ties.join('; '))
  if (!out.secret && spec.bio?.secrets) out.secret = sentences(spec.bio.secrets)
  if (!out.hook && spec.bio?.hooks?.length) out.hook = sentences(spec.bio.hooks[0])
  if (!out.hook && profile.firstAppearance) out.hook = sentences(profile.firstAppearance)
  return out
}

/**
 * Where people are, from the Forge's own lore journals: a location's People and an organization's or coterie's Members.
 * `journals`: [{ name, spec }] (the lore spec). Returns { [normalized name]: journal name }; locations win over organizations.
 */
export function inferPlaces (journals = []) {
  const out = {}
  const rank = j => (j.spec?.kind === 'location' ? 0 : 1)
  for (const j of [...journals].sort((a, b) => rank(a) - rank(b))) {
    for (const e of j.spec?.entries ?? []) {
      if (!/^(people|members)$/i.test(e.title)) continue
      for (const it of e.items ?? []) {
        const k = norm(String(it.label ?? '').split(/[,(“"]/)[0])
        if (k && !(k in out)) out[k] = j.name
      }
    }
  }
  return out
}

/** Give everyone without a place the one the lore journals say (marked placeFrom "journal"). */
export const withInferredPlaces = (entries, inferred) => entries.map(e => {
  if (e.place || e.pc) return e
  const p = inferred[norm(e.name)]
  return p ? { ...e, place: p, placeFrom: 'journal' } : e
})

/** The facts not already said in `what` (so a line never repeats its clan or sect). */
const extraFacts = e => String(e.facts ?? '').split('; ').filter(f => f && !norm(e.what).includes(norm(f)) && !(norm(f).startsWith('role ') && norm(e.what).includes(norm(f.slice(6))))).join('; ')
export const castLine = e => `- ${e.name}${e.what ? ` (${e.what})` : ''}${e.place ? `, ${e.place}` : ''}${e.groups?.length && !e.groups.every(g => norm(g) === norm(e.place)) ? `, of ${e.groups.join(' and ')}` : ''}${e.stance ? `, ${STANCE_TEXT[e.stance]}` : ''}${e.note ? `: ${e.note}` : ''}${extraFacts(e) ? ` [facts: ${extraFacts(e)}]` : ''}`

/**
 * The cast a request bears on: { text, picked, keys }. Everyone the request names, then those of a place or coterie it names
 * (the chosen coterie's text is part of the request), then those on the scene (`present`, for the Co-GM), at most `max`.
 * Each named one gets up to 2,200 characters of their own sheet, the passages that bear on the request; the rest a short paragraph;
 * all within `budget`. Then everyone else, names only, within `roster` characters, so no new character reuses or echoes a name.
 * `skip`: keys already sent in this conversation ("cast:<id>"); those are left out (but stay in the names-only list).
 */
export function castFor (entries, { request = '', present = [], max = CAST_DEFAULTS.max, budget = CAST_DEFAULTS.budget, roster = CAST_DEFAULTS.roster, skip = new Set(), followUp = false } = {}) {
  const picked = new Map()
  const named = new Set()
  const add = (e, isNamed) => {
    if (!e || picked.has(e.id) || picked.size >= max) return
    picked.set(e.id, e)
    if (isNamed) named.add(e.id)
  }
  for (const e of entries) if (names(request, e.name)) add(e, true)
  const here = new Set(present.map(norm))
  for (const e of entries) if (here.has(norm(e.name))) add(e, true)
  for (const e of entries) {
    const at = [e.place, ...(e.groups ?? [])].filter(Boolean)
    if (at.some(p => norm(p).length >= 4 && ` ${norm(request)} `.includes(` ${norm(p)} `))) add(e, false)
  }
  const fresh = [...picked.values()].filter(e => !skip.has(`cast:${e.id}`))
  const parts = []
  if (fresh.length) {
    parts.push(`PEOPLE ALREADY IN THE CHRONICLE (the ones this request bears on: keep them as they are, tie new characters to them where it fits, and never invent a near-duplicate of one or reuse their names)\n${fresh.map(castLine).join('\n')}`)
    const stories = storiesOf(fresh, { request, named, budget })
    if (stories) parts.push(stories)
  }
  if (!followUp && roster > 0) {
    const others = entries.filter(e => !picked.has(e.id)).map(e => e.name)
    let list = ''
    for (const n of others) { if (list.length + n.length + 2 > roster) { list += '…'; break } list += (list ? '; ' : '') + n }
    if (list) parts.push(`EVERYONE ELSE ALREADY IN THE CHRONICLE (names only; don't reuse or echo these names for someone new. If you mention one of them, say nothing about them you were not given here: no clan, age, Generation, rank or history of your own invention)\n${list}`)
  }
  return { text: parts.join('\n\n'), picked: fresh.map(e => ({ id: e.id, name: e.name, named: named.has(e.id) })), keys: fresh.map(e => `cast:${e.id}`) }
}

/** The parts of their own sheets a request bears on (player characters are left out: their journals reach the AI through the Lore library). */
export function storiesOf (people, { request = '', named = new Set(), budget = CAST_DEFAULTS.budget } = {}) {
  const order = [...people.filter(e => named.has(e.id)), ...people.filter(e => !named.has(e.id))].filter(e => !e.pc && e.bio)
  const out = []
  let left = budget
  for (const e of order) {
    const cap = Math.min(named.has(e.id) ? NAMED_MAX : NEARBY_MAX, left - e.name.length - 8)
    if (cap < 200) break
    const items = passages(e.bio, { size: named.has(e.id) ? 600 : 450, max: 900 }).map(p => ({ text: p.text, key: `${e.id}#${p.at}`, order: p.at }))
    let chosen = pick(`${request} ${e.name}`, items, { count: 12, maxChars: cap })
    if (!chosen.length && items.length) chosen = [{ text: items[0].text.length > cap ? `${items[0].text.slice(0, cap - 1)}…` : items[0].text }]
    const text = chosen.map(c => c.text).join('\n\n')
    if (!text) continue
    out.push(`### ${e.name}\n${text}`)
    left -= text.length + e.name.length + 8
  }
  return out.length ? `WHAT IS KNOWN OF THEM (from their own sheets, the parts that bear on this request; keep it true, and keep each one's secrets from the other characters)\n${out.join('\n\n')}` : ''
}

/** The Cast journal's pages: [{ name, html }], one per place or coterie, "No place yet" last. Player characters are left out. */
export function castPages (entries) {
  const by = new Map()
  for (const e of entries ?? []) {
    if (e?.pc) continue
    const place = e.place || NOWHERE
    if (!by.has(place)) by.set(place, [])
    by.get(place).push(e)
  }
  const places = [...by.keys()].sort((a, b) => (a === NOWHERE) - (b === NOWHERE) || a.localeCompare(b))
  return places.map(place => {
    const people = by.get(place).sort((a, b) => a.name.localeCompare(b.name))
    const rows = people.map(e => {
      const c = e.card ?? {}
      const tags = [e.what, e.groups?.length && !e.groups.every(g => g === place) ? `of ${e.groups.join(' and ')}` : '', e.stance ? STANCE_TEXT[e.stance] : '', e.placeFrom === 'journal' ? 'place from a lore journal' : ''].filter(Boolean).map(esc).join(' · ')
      const lines = [['Who', c.who], ['Wants', c.wants], ['Ties', c.ties], ['Secret', c.secret], ['Hook', c.hook]].filter(([, t]) => t)
      const body = lines.length ? `<ul>${lines.map(([k, t]) => `<li><strong>${k}:</strong> ${esc(t)}</li>`).join('')}</ul>` : e.note ? `<p>${esc(e.note)}</p>` : ''
      return `<h3>@UUID[Actor.${e.id}]{${esc(e.name)}}</h3>${tags ? `<p><em>${tags}</em></p>` : ''}${body}`
    }).join('')
    const intro = place === NOWHERE
      ? '<p>These people have no place yet. Give them one in the Forge\'s Memory tab (Cast), list them among a location\'s People or a coterie\'s Members in a Forge lore journal, or add them to a coterie.</p>'
      : `<p>${people.length} ${people.length === 1 ? 'person' : 'people'} of ${esc(place)}. Rebuilt from their sheets: edit a sheet, not this page.</p>`
    return { name: place, html: intro + rows }
  })
}
