/**
 * VtM Chronicle Suite — Co-Storyteller 1.2.0: reach (pure logic)
 *
 * What Vesper may do on her own and what waits for the Storyteller's click,
 * and the sheet-edit lines ("Hunger = 3", "Potence +1") read into changes.
 * No Foundry calls here, so it is checked in Node. reach-world.js reads the
 * apps and does the writing.
 */

const lc = s => String(s ?? '').toLowerCase().trim()

const ATTRIBUTES = ['strength', 'dexterity', 'stamina', 'charisma', 'manipulation', 'composure', 'intelligence', 'wits', 'resolve']
const SKILLS = ['athletics', 'brawl', 'craft', 'drive', 'firearms', 'larceny', 'melee', 'stealth', 'survival', 'animalken', 'etiquette', 'insight', 'intimidation', 'leadership', 'performance', 'persuasion', 'streetwise', 'subterfuge', 'academics', 'awareness', 'finance', 'investigation', 'medicine', 'occult', 'politics', 'science', 'technology']
const DISCIPLINES = { animalism: 'animalism', auspex: 'auspex', celerity: 'celerity', dominate: 'dominate', fortitude: 'fortitude', obfuscate: 'obfuscate', potence: 'potence', presence: 'presence', protean: 'protean', bloodsorcery: 'sorcery', sorcery: 'sorcery', oblivion: 'oblivion', thinbloodalchemy: 'alchemy', alchemy: 'alchemy', rituals: 'rituals', ceremonies: 'ceremonies' }
const HEADERS = ['concept', 'ambition', 'desire', 'sire', 'generation', 'domitor']

/**
 * Every trait a sheet-edit line can name: key (letters only) -> { label, path, min, max, text? }.
 * Paths are WoD5e's (system.*). SPC dice pools are system.standarddicepools.<physical|social|mental>.value.
 */
export const SHEET_TRAITS = (() => {
  const t = {}
  const cap = s => s[0].toUpperCase() + s.slice(1)
  t.hunger = { label: 'Hunger', path: 'system.hunger.value', min: 0, max: 5 }
  t.humanity = { label: 'Humanity', path: 'system.humanity.value', min: 0, max: 10 }
  t.stains = { label: 'Stains', path: 'system.humanity.stains', min: 0, max: 10 }
  t.bloodpotency = { label: 'Blood Potency', path: 'system.blood.potency', min: 0, max: 10 }
  for (const track of ['health', 'willpower']) {
    t[track] = { label: `${cap(track)} (max)`, path: `system.${track}.max`, min: 1, max: 20 }
    t[`${track}max`] = t[track]
    t[`${track}superficial`] = { label: `${cap(track)} superficial damage`, path: `system.${track}.superficial`, min: 0, max: 20 }
    t[`${track}aggravated`] = { label: `${cap(track)} aggravated damage`, path: `system.${track}.aggravated`, min: 0, max: 20 }
    t[`superficial${track}`] = t[`${track}superficial`]
    t[`aggravated${track}`] = t[`${track}aggravated`]
  }
  for (const a of ATTRIBUTES) t[a] = { label: cap(a), path: `system.attributes.${a}.value`, min: 1, max: 5 }
  for (const s of SKILLS) t[s] = { label: s === 'animalken' ? 'Animal Ken' : cap(s), path: `system.skills.${s}.value`, min: 0, max: 5 }
  for (const [k, d] of Object.entries(DISCIPLINES)) t[k] = { label: d === 'sorcery' ? 'Blood Sorcery' : d === 'alchemy' ? 'Thin-Blood Alchemy' : cap(d), path: `system.disciplines.${d}.value`, min: 0, max: 5 }
  for (const p of ['physical', 'social', 'mental']) {
    t[`${p}pool`] = { label: `${cap(p)} pool`, path: `system.standarddicepools.${p}.value`, min: 0, max: 15 }
    t[`${p}dicepool`] = t[`${p}pool`]
  }
  for (const h of HEADERS) t[h] = { label: cap(h), path: `system.headers.${h}`, text: true }
  return t
})()

/**
 * Sheet-edit lines into changes. One per line (or separated by ";"):
 *   "Hunger = 3", "Hunger: 3", "Hunger +1", "Potence -1", "Health aggravated = 2", "Ambition = Take the Strip from Mercer".
 * Returns { changes: [{ key, label, path, op: 'set'|'add', value, min?, max?, text? }], bad: [line] }.
 */
export function parseSheetLines (text = '') {
  const changes = []
  const bad = []
  const lines = String(text ?? '').split(/\n|;/).map(x => x.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean)
  for (const line of lines) {
    // 1.3.0: "Add: Bond Famulus", "Remove: Prey Exclusion" (powers, merits, flaws, gear)
    const item = /^(add|give|remove|drop|take away)\s*:?\s+(.+)$/i.exec(line)
    if (item) { changes.push({ key: 'item', label: item[2].trim(), op: /^(add|give)/i.test(item[1]) ? 'addItem' : 'removeItem', value: item[2].trim().slice(0, 120) }); continue }
    const m = /^(.+?)\s*(?:(=|:|to)\s*(.+)|([+-]\s*\d+))$/i.exec(line)
    if (!m) { bad.push(line); continue }
    const key = lc(m[1]).replace(/^(set|make)\s+/, '').replace(/[^a-z]/g, '')
    const trait = SHEET_TRAITS[key]
    if (!trait) { bad.push(line); continue }
    if (trait.text) {
      const v = String(m[3] ?? '').trim()
      if (!v) { bad.push(line); continue }
      changes.push({ key, label: trait.label, path: trait.path, op: 'set', value: v.slice(0, 600), text: true })
      continue
    }
    if (m[4]) {
      changes.push({ key, label: trait.label, path: trait.path, op: 'add', value: Number(m[4].replace(/\s+/g, '')), min: trait.min, max: trait.max })
      continue
    }
    const raw = String(m[3]).trim()
    const rel = /^([+-])\s*(\d+)$/.exec(raw)
    const n = rel ? Number(`${rel[1]}${rel[2]}`) : Number(raw.replace(/\s*(dots?|points?)$/i, ''))
    if (!Number.isFinite(n)) { bad.push(line); continue }
    changes.push({ key, label: trait.label, path: trait.path, op: rel ? 'add' : 'set', value: n, min: trait.min, max: trait.max })
  }
  return { changes, bad }
}

/** A change's new value from the current one (numbers clamped to the trait's range). */
export function changedValue (current, c) {
  if (c.text) return String(c.value)
  const base = Number(current) || 0
  const next = c.op === 'add' ? base + Number(c.value) : Number(c.value)
  return Math.max(c.min ?? 0, Math.min(c.max ?? 99, Math.round(next)))
}

/** "Hunger 2 → 3, Potence 1 → 2" */
export const changeLine = rows => rows.map(r => `${r.label} ${r.from === '' || r.from == null ? '—' : r.from} → ${r.to}`).join(', ')

/**
 * 1.2.0: does a card apply the moment it arrives (with Undo), or wait for the Storyteller's click?
 * Behind the scenes = at once. Anything a player could see, or that sends something out = waits.
 * facts: { pcSheet: the sheet card names a player's character, journalShared: the journal exists and players can see it }
 */
/**
 * 1.8.1: find a passage in a page or Memory text the way it reads (tags, entities, curly quotes and spacing
 * ignored) and swap it for new words. Returns the new text, or null when the passage isn't there (or is there
 * more than once). `html`: the text is a page's HTML, so the new words are escaped and the passage may cross tags.
 */
const ENT = { '&': '(?:&amp;|&)', '<': '(?:&lt;|<)', '>': '(?:&gt;|>)', '"': '(?:&quot;|"|\u201c|\u201d)', "'": "(?:&#39;|&#x27;|&apos;|'|\u2018|\u2019)" }
const QUOTES = s => String(s ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-')
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export function editPassage (text, find, replace, { html = false } = {}) {
  const words = QUOTES(find).trim().split(/\s+/).filter(Boolean)
  if (!words.length) return null
  const gap = html ? '(?:\\s|&nbsp;|<[^>]+>)+' : '\\s+'
  const word = w => [...w].map(ch => ENT[ch] ?? (ch === '-' ? '(?:-|\u2013|\u2014|&ndash;|&mdash;)' : escRe(ch))).join(html ? '(?:<[^>]+>)*' : '')
  const re = new RegExp(words.map(word).join(gap), 'gi')
  const hits = [...String(text ?? '').matchAll(re)]
  if (hits.length !== 1) return null
  const h = hits[0]
  const put = html ? String(replace ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n+/g, '<br>') : String(replace ?? '')
  // tags inside the old words stay (before the new ones), so bold, lists and paragraphs stay balanced
  const kept = html ? (h[0].match(/<[^>]+>/g) ?? []).join('') : ''
  return text.slice(0, h.index) + kept + put + text.slice(h.index + h[0].length)
}

export function autoOK (type, d = {}, facts = {}) {
  switch (type) {
    case 'edit': return d.where === 'memory' || !facts.journalShared
    case 'memory': case 'person': case 'thread': case 'board': case 'org': case 'boon': case 'place':
      return true
    case 'journal': return !facts.journalShared
    case 'npc': return !d.social || d.social === 'none'
    case 'job': return d.send !== 'yes'
    case 'sheet': return !facts.pcSheet
    case 'profile': return d.live !== 'yes' && !facts.shown
    case 'listing': return d.hidden !== 'no' && !facts.shown
    case 'pin': return d.vis === 'gm'
    case 'event': return d.private === 'yes'
    default: return false // account, contact, phone, post, pin, chat
  }
}

/** Why a card waits, in one line for the card (empty when it applies at once). */
export function waitReason (type, d = {}, facts = {}) {
  if (autoOK(type, d, facts)) return ''
  switch (type) {
    case 'sheet': return 'A player\'s character: their sheet changes only when you apply it.'
    case 'job': return 'Saved and offered to the players when you apply it.'
    case 'profile': return facts.shown ? 'Players can see this profile: it changes when you apply it.' : 'Goes live in Tinder when you apply it.'
    case 'listing': return facts.shown ? 'Players can see this listing: it changes when you apply it.' : 'Shows in Airbnb when you apply it.'
    case 'settle': return 'Pays the crew and texts them when you apply it.'
    case 'heat': return 'Players see the Heat strip change when you apply it.'
    case 'pin': return 'Players see the pin when you apply it.'
    case 'event': return 'On the players\' calendar when you apply it.'
    case 'remove': return 'Deleted when you apply it (Undo brings it back).'
    case 'edit': return 'Players can see this journal: the words change when you apply it.'
    case 'session': return 'Starts the Session Runner when you apply it; the outline takes a few minutes.'
    case 'picture': return 'Generates in Scene Scout when you apply it (a few cents on UnoRouter).'
    case 'account': return 'The account and its posts go public on Twitter when you apply it.'
    case 'contact': return 'Appears in the player\'s phone when you apply it.'
    case 'npc': return 'Makes the SPC and a public Twitter account when you apply it.'
    case 'journal': return 'Players can see this journal: it changes when you apply it.'
    default: return ''
  }
}

// ------------------------------------------------------------------ reading the apps, as text

const cut = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
const money = n => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`

/** Dead Drop jobs as lines. names: id -> name. */
export function jobsText (jobs = [], names = {}, { status = '' } = {}) {
  const want = status && status !== 'all' ? jobs.filter(j => j.status === status) : status === 'all' ? jobs : jobs.filter(j => !['cancelled', 'expired'].includes(j.status))
  if (!want.length) return 'No Dead Drop jobs match.'
  const who = ids => (ids ?? []).map(id => names[id] ?? id).join(', ')
  return want.slice(0, 40).map(j => {
    const pay = [j.pay?.cash ? `${money(j.pay.cash)} ${j.pay.split === 'split' ? 'split' : 'each'}` : '', j.pay?.boon ? `${j.pay.boon} boon` : ''].filter(Boolean).join(' + ')
    const bits = [
      `- [${j.status}${j.suggested ? ', suggested' : ''}] "${j.title}" (${j.type}, id ${j.id}) from ${j.giverName}`,
      pay && `pay ${pay}`,
      j.place?.name && `at ${j.place.name}`,
      j.deadline && `by ${j.deadline}`,
      `risk ${j.risk}/5`,
      j.offeredTo?.length ? `offered to ${who(j.offeredTo)}` : j.open ? 'on the open board' : '',
      j.crew?.length ? `crew ${who(j.crew)}` : '',
      j.grade && `graded ${j.grade}`
    ].filter(Boolean)
    const more = [j.pitch && `  Pitch: ${cut(j.pitch, 300)}`, j.secret && `  Secret: ${cut(j.secret, 300)}`, j.outcome && `  Outcome: ${cut(j.outcome, 300)}`, j.steps?.length ? `  Steps: ${j.steps.map(s => `${s.done ? '[x]' : '[ ]'} ${s.text}`).join('; ')}` : ''].filter(Boolean)
    return [bits.join(', '), ...more].join('\n')
  }).join('\n')
}

/** Tinder profiles as lines. secrets: id -> secret half. */
export function profilesText (profiles = [], secrets = {}, names = {}) {
  if (!profiles.length) return 'Tinder has no profiles yet.'
  return profiles.slice(0, 40).map(p => {
    const s = secrets[p.id] ?? {}
    const head = `- ${p.name}, ${p.age}${p.job ? `, ${p.job}` : ''}${p.area ? `, ${p.area}` : ''} (id ${p.id}; ${p.gone ? 'gone' : p.active ? 'live' : 'hidden'}; resonance ${p.resonance}${p.intensity && p.intensity !== 'none' ? ` ${p.intensity}` : ''})${p.forActors?.length ? ` shown to ${p.forActors.map(id => names[id] ?? id).join(', ')}` : ''}`
    const more = [p.bio && `  Bio: ${cut(p.bio, 240)}`, s.secret && `  Secret: ${cut(s.secret, 240)}`, s.interest && `  Interest: ${s.interest}`].filter(Boolean)
    return [head, ...more].join('\n')
  }).join('\n')
}

/** Tinder matches of one character. */
export function matchesText (actorName, matches = [], profileName = id => id) {
  if (!matches.length) return `${actorName} has no Tinder matches.`
  return `${actorName}'s Tinder:\n${matches.slice(0, 20).map(m => `- ${profileName(m.id)}: ${m.status ?? 'liked'}${m.msgs?.length ? `, ${m.msgs.length} messages; last: "${cut(m.msgs.at(-1).text, 160)}"` : ''}`).join('\n')}`
}

/** Twitter posts (newest first) as lines. */
export function postsText (posts = [], { query = '', max = 25 } = {}) {
  const q = lc(query)
  const list = posts.filter(p => !q || lc(`${p.authorName} ${p.text} ${p.location}`).includes(q)).sort((a, b) => (b.created || 0) - (a.created || 0)).slice(0, max)
  if (!list.length) return q ? `No posts about "${query}".` : 'Twitter has no posts.'
  return list.map(p => `- ${p.authorName ?? 'someone'}${p.kind === 'news' ? ' (news)' : ''}${p.location ? ` @ ${p.location}` : ''}: ${cut(p.text, 280)}`).join('\n')
}

/** Airbnb listings and held places as text. */
export function holdingsText (state = {}, names = {}) {
  const listings = (state.listings ?? []).filter(Boolean)
  const props = (state.props ?? []).filter(Boolean)
  const L = listings.slice(0, 30).map(l => `- [${l.hidden ? 'hidden' : 'listed'}] ${l.name} (${l.type}, id ${l.id})${l.area ? `, ${l.area}` : ''}${l.price ? `, buy ${money(l.price)}` : ''}${l.rent ? `, rent ${money(l.rent)}/${l.rentEvery ?? 'month'}` : ''}${l.host?.name ? `, host ${l.host.name}` : ''}${l.blurb ? `: ${cut(l.blurb, 200)}` : ''}`)
  const P = props.slice(0, 30).map(p => `- ${p.name} (${p.type}), held by ${names[p.ownerId] ?? p.ownerId ?? '?'} (${p.tenure ?? p.how})${p.area ? `, ${p.area}` : ''}`)
  return [`LISTINGS\n${L.join('\n') || '- none'}`, `HELD PLACES\n${P.join('\n') || '- none'}`].join('\n\n')
}

/** Map pins as lines. */
export function pinsText (items = [], { query = '' } = {}) {
  const q = lc(query)
  const list = items.filter(i => i && (i.type ?? 'marker') === 'marker').filter(i => !q || lc(`${i.label} ${i.description} ${i.address} ${i.kind}`).includes(q))
  if (!list.length) return q ? `No map pins about "${query}".` : 'The map has no pins.'
  return list.slice(0, 40).map(i => `- ${i.label} (${i.kind ?? 'pin'}, seen by ${i.vis ?? 'public'})${i.address ? `, ${i.address}` : ''}${i.description ? `: ${cut(i.description, 200)}` : ''}`).join('\n')
}

/** Session Runner: tonight's log and the people remembered. */
export function sessionText (run, people = []) {
  const parts = []
  if (run) {
    parts.push(`TONIGHT'S SESSION: ${run.outline?.title ?? '(no outline yet)'}${run.where ? `, now at ${run.where}` : ''}`)
    if (run.outline?.premise) parts.push(`Premise: ${cut(run.outline.premise, 600)}`)
    const log = (run.log ?? []).slice(-30).map(e => `- [${e.kind}] ${e.title}${e.gist ? `: ${e.gist}` : ''}${e.note ? ` (GM note: ${cut(e.note, 200)})` : ''}`)
    parts.push(log.length ? `What has happened (oldest first):\n${log.join('\n')}` : 'Nothing has happened yet.')
    if (run.met?.length) parts.push(`Met tonight: ${run.met.map(m => m.name).join(', ')}`)
  } else {
    parts.push('No session is running right now.')
  }
  const ppl = people.filter(p => p?.name).slice(0, 30)
  if (ppl.length) parts.push(`PEOPLE THE RUNNER REMEMBERS\n${ppl.map(p => `- ${p.name}${p.attitude ? ` (${p.attitude})` : ''}${p.sessions?.length ? `, met in ${p.sessions.join('; ')}` : ''}${p.remembers ? `: ${cut(p.remembers, 300)}` : ''}`).join('\n')}`)
  return parts.join('\n\n')
}

// The apps read_app can read. Kept here (pure) so tools.js can build its tool list
// at load time without waiting on reach-world.js (they import each other).
export const APPS = ['deaddrop', 'tinder', 'twitter', 'airbnb', 'bank', 'map', 'contacts', 'clock']
