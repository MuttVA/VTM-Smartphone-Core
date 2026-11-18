/**
 * VtM Chronicle Suite — Forge: lore specs
 *
 * Pure logic, no Foundry calls. Chronicle lore (a location, an organization or
 * coterie, a web of relationships) is written by the AI in a schema suited to
 * each kind, then normalized into ONE uniform document model so a single
 * renderer and set of builders serve all three:
 *
 *   { kind, subtype, name, summary,
 *     sections: [{ title, text }],                    // public prose
 *     entries:  [{ title, items: [{ label, text }] }],// public lists
 *     gm: { hooks: [], secrets: '', entries: [...] }, // GM-only material
 *     domain }                                        // coterie Domain & Politics, if given
 *
 * Anything the AI marks secret lands under `gm`, so when a journal is later
 * shared with players the secrets page stays hidden.
 */

import { clip } from './vocab.js'

export const LORE_KINDS = { location: 'Location', organization: 'Organization / Coterie', relationships: 'Relationships' }

export const SUBTYPES = {
  location: ['haven', 'club', 'district', 'landmark', 'business', 'other'],
  organization: ['coterie', 'faction', 'cult', 'gang', 'agency', 'court', 'other'],
  relationships: []
}

const TIE_TYPES = ['ally', 'enemy', 'rival', 'sire', 'childe', 'lover', 'debtor', 'patron', 'blackmail', 'other']
const THREAT_STATUSES = ['Monitoring', 'Active', 'Resolved']

const str = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max))
const list = v => (Array.isArray(v) ? v : v ? [v] : [])
const strings = v => list(v).map(x => str(x, 400)).filter(Boolean)
const int = (v, min, max, fallback) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && v !== '' && v !== null ? Math.min(max, Math.max(min, n)) : fallback
}
const pick = (v, options, fallback) => options.find(o => o.toLowerCase() === str(v, 40).toLowerCase()) ?? fallback

/** { name, role, text } people/things -> { label: "Name (role)", text } */
const person = p => (typeof p === 'string'
  ? { label: str(p, 120), text: '' }
  : { label: `${str(p?.name, 120)}${p?.role ? ` (${str(p.role, 80)})` : ''}`, text: str(p?.text ?? p?.description, 1200) })
const named = p => (typeof p === 'string' ? { label: str(p, 120), text: '' } : { label: str(p?.name, 120), text: str(p?.text ?? p?.description, 1200) })
const keep = items => items.filter(i => i.label)

/** A hook may be a plain sentence or { title, text, ifIgnored }; either way it is stored as one readable line. */
const hook = h => {
  if (typeof h === 'string') return str(h, 600)
  const head = str(h?.title ?? h?.name, 120)
  const body = str(h?.text ?? h?.description, 500)
  const ignored = str(h?.ifIgnored ?? h?.ignored, 300)
  return [head && body ? `${head}: ${body}` : head || body, ignored && `If ignored: ${ignored}`].filter(Boolean).join(' ')
}
const hooks = v => list(v).map(hook).filter(Boolean).slice(0, 8)

/** What the piece is anchored to and what it adds, so the Storyteller can vet it against canon (GM-only). */
const provenance = raw => nonEmpty([
  entry('Canon connections', strings(raw.canonConnections).slice(0, 12).map(t => ({ label: t, text: '' }))),
  entry('New lore introduced (a proposal)', strings(raw.newLore).slice(0, 12).map(t => ({ label: t, text: '' })))
])

const section = (title, text) => ({ title, text: str(text) })
const entry = (title, items) => ({ title, items: keep(items) })
const nonEmpty = a => a.filter(s => (s.text !== undefined ? s.text : s.items.length))

/** A coterie's Domain & Politics, in the shape the Coteries module stores (ids are added when it is built). */
export function normalizeDomain (raw) {
  if (!raw || typeof raw !== 'object') return null
  const d = {
    sect: str(raw.sect, 80),
    territoryName: str(raw.territoryName, 100),
    territoryDescription: str(raw.territoryDescription),
    rack: str(raw.rack, 300),
    havenDescription: str(raw.havenDescription),
    havenTraits: list(raw.havenTraits).slice(0, 10).map(t => ({
      name: str(t?.name, 100),
      type: pick(t?.type, ['merit', 'flaw'], 'merit').toLowerCase(),
      dots: int(t?.dots, 0, 5, 1),
      description: str(t?.description ?? t?.text, 600)
    })).filter(t => t.name),
    threats: list(raw.threats).slice(0, 10).map(t => ({
      name: str(t?.name, 100),
      status: pick(t?.status, THREAT_STATUSES, 'Monitoring'),
      description: str(t?.description ?? t?.text, 600)
    })).filter(t => t.name),
    resources: list(raw.resources).slice(0, 10).map(r => ({ name: str(r?.name, 100), description: str(r?.description ?? r?.text, 600) })).filter(r => r.name),
    knownRumors: str(raw.knownRumors)
  }
  const any = d.sect || d.territoryName || d.territoryDescription || d.rack || d.havenDescription || d.havenTraits.length || d.threats.length || d.resources.length || d.knownRumors
  return any ? d : null
}

function normalizeLocation (raw) {
  return {
    sections: nonEmpty([section('Description', raw.description), section('Atmosphere', raw.atmosphere), section('History', raw.history), section('Who holds it', raw.holder), section('Access and daytime use', raw.access ?? raw.daytime), section('Feeding and the Masquerade', raw.feeding)]),
    entries: nonEmpty([entry('Notable features', list(raw.features).map(named)), entry('People', list(raw.people).map(person)), entry('Rumors', strings(raw.rumors).map(t => ({ label: t, text: '' })))]),
    gm: { hooks: hooks(raw.hooks), secrets: str(raw.secrets), entries: nonEmpty([entry('Security and weaknesses', strings(raw.security ?? raw.weaknesses).map(t => ({ label: t, text: '' }))), ...provenance(raw)]) },
    domain: null
  }
}

function normalizeOrganization (raw) {
  return {
    sections: nonEmpty([section('Public face', raw.publicFace), section('Purpose', raw.purpose ?? raw.goals), section('Structure', raw.structure), section('Territory', raw.territory), section('History', raw.history)]),
    entries: nonEmpty([entry('Members', list(raw.members).map(person)), entry('Allies', list(raw.allies).map(named)), entry('Rivals', list(raw.rivals).map(named)), entry('Resources', list(raw.resources).map(named))]),
    gm: { hooks: hooks(raw.hooks), secrets: str(raw.secrets), entries: nonEmpty([entry('Internal fractures', strings(raw.fractures).map(t => ({ label: t, text: '' }))), entry('Current moves', strings(raw.currentMoves).map(t => ({ label: t, text: '' }))), ...provenance(raw)]) },
    domain: normalizeDomain(raw.domain)
  }
}

function normalizeRelationships (raw) {
  const ties = list(raw.ties).slice(0, 24).map(t => ({
    label: `${str(t?.from, 100)} → ${str(t?.to, 100)} (${pick(t?.type, TIE_TYPES, 'other')})`,
    text: str(t?.text ?? t?.description, 800),
    secret: t?.secret === true,
    valid: !!(str(t?.from) && str(t?.to))
  })).filter(t => t.valid)
  const open = ties.filter(t => !t.secret).map(({ label, text }) => ({ label, text }))
  const hidden = ties.filter(t => t.secret).map(({ label, text }) => ({ label, text }))
  return {
    sections: [],
    entries: nonEmpty([entry('Ties', open), entry('Tensions', strings(raw.tensions).map(t => ({ label: t, text: '' })))]),
    gm: { hooks: hooks(raw.hooks), secrets: str(raw.secrets), entries: nonEmpty([entry('Secret ties', hidden), ...provenance(raw)]) },
    domain: null
  }
}

/** Clean up whatever the AI returned into the uniform lore model. */
export function normalizeLore (raw, kind) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return any lore.")
  if (!LORE_KINDS[kind]) throw new Error(`Unknown lore kind "${kind}".`)
  const body = kind === 'location' ? normalizeLocation(raw) : kind === 'organization' ? normalizeOrganization(raw) : normalizeRelationships(raw)
  const subtypes = SUBTYPES[kind]
  return {
    kind,
    subtype: subtypes.length ? pick(raw.subtype, subtypes, subtypes.at(-1)) : '',
    name: str(raw.name ?? raw.title, 120) || `Unnamed ${LORE_KINDS[kind]}`,
    summary: str(raw.summary, 600),
    ...body
  }
}

// ---------------------------------------------------------------- rendering

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')
const listHtml = e => `<h3>${esc(e.title)}</h3><ul>${e.items.map(i => `<li><strong>${esc(i.label)}</strong>${i.text ? `: ${esc(i.text)}` : ''}</li>`).join('')}</ul>`

/** The public half of a lore piece as HTML (safe to share with players once the journal is shared). */
export function loreToHtml (spec) {
  return [
    spec.summary ? `<p><em>${esc(spec.summary)}</em></p>` : '',
    ...spec.sections.map(s => `<h3>${esc(s.title)}</h3>${paragraphs(s.text)}`),
    ...spec.entries.map(listHtml)
  ].join('')
}

/** The GM-only half (hooks, secrets, secret ties) as HTML; '' if there is none. */
export function loreGmHtml (spec) {
  const g = spec.gm
  return [
    g.secrets ? `<h3>Secrets</h3>${paragraphs(g.secrets)}` : '',
    ...g.entries.map(listHtml),
    g.hooks.length ? `<h3>Hooks</h3><ul>${g.hooks.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''
  ].join('')
}

const mdList = e => `**${e.title}**\n${e.items.map(i => `- ${i.label}${i.text ? `: ${i.text}` : ''}`).join('\n')}`

// ------------------------------------------------------------ lorebook card

/**
 * A compact "lorebook" reference card for the Chronicle Memory: names and one
 * clipped clause of substance per entry, hook and secret, never the full
 * write-up — the same reasoning as spec-profile.js's condenseProfile, so
 * saving many locations/organizations/relationship webs doesn't balloon the
 * context every future request pays for. Point future generations at the
 * journal for the full text.
 */
export function condenseLore (spec, { maxChars = 2600 } = {}) {
  const lines = [`### ${spec.name}${spec.subtype ? ` (${spec.subtype})` : ''} — ${LORE_KINDS[spec.kind]}`]
  if (spec.summary) lines.push(clip(spec.summary, 200))
  for (const s of spec.sections) if (s.text) lines.push(`${s.title}: ${clip(s.text, 150)}`)
  const bullets = e => {
    if (!e.items.length) return
    lines.push(`${e.title}: ${e.items.slice(0, 8).map(i => `${i.label}${i.text ? ` (${clip(i.text, 90)})` : ''}`).join('; ')}`)
  }
  spec.entries.forEach(bullets)
  const d = spec.domain
  if (d) {
    const bits = [
      d.sect && `Sect ${d.sect}`,
      (d.territoryName || d.territoryDescription) && `Territory: ${d.territoryName || clip(d.territoryDescription, 80)}`,
      d.rack && `Rack: ${clip(d.rack, 80)}`,
      d.threats.length && `Threats: ${d.threats.map(t => t.name).join(', ')}`,
      d.resources.length && `Resources: ${d.resources.map(r => r.name).join(', ')}`
    ].filter(Boolean)
    if (bits.length) lines.push(`Domain: ${bits.join('; ')}`)
  }
  if (spec.gm.secrets) lines.push(`Secrets: ${clip(spec.gm.secrets, 200)}`)
  spec.gm.entries.forEach(bullets)
  if (spec.gm.hooks.length) lines.push(`Hooks: ${spec.gm.hooks.slice(0, 6).map(h => clip(h, 120)).join(' | ')}`)
  return clip(lines.join('\n'), maxChars)
}

/** Everything (public and GM) as markdown, for the journal's full text — always the complete write-up, unlike condenseLore. */
export function loreToMarkdown (spec) {
  const g = spec.gm
  const d = spec.domain
  const domainBits = d ? [
    d.sect && `Sect: ${d.sect}`,
    (d.territoryName || d.territoryDescription) && `Territory: ${[d.territoryName, d.territoryDescription].filter(Boolean).join(' — ')}`,
    d.rack && `Rack: ${d.rack}`,
    d.havenDescription && `Haven: ${d.havenDescription}`,
    d.threats.length && `Threats: ${d.threats.map(t => `${t.name} [${t.status}]`).join('; ')}`,
    d.resources.length && `Resources: ${d.resources.map(r => r.name).join('; ')}`
  ].filter(Boolean).join('\n') : ''
  return [
    `${LORE_KINDS[spec.kind]}${spec.subtype ? ` (${spec.subtype})` : ''}: ${spec.name}`,
    spec.summary,
    ...spec.sections.filter(s => s.text).map(s => `**${s.title}**\n${s.text}`),
    ...spec.entries.map(mdList),
    domainBits,
    g.secrets && `**Secrets (GM only)**\n${g.secrets}`,
    ...g.entries.map(mdList),
    g.hooks.length && `**Hooks**\n${g.hooks.map(h => `- ${h}`).join('\n')}`
  ].filter(Boolean).join('\n\n')
}
