/**
 * VtM Chronicle Suite — Co-Storyteller: running the night (pure logic)
 *
 * The night is one session journal from the Forge (usually a run sheet sent
 * from Prep) and a small record kept beside it: when it started, when each
 * beat began, the alerts, how often each player character has had the
 * floor, and the reserves already spent. This file reads rolls, turns wire
 * events and sheet changes into alerts, keeps the spotlight and pace, and
 * writes the prompts for one-tap help and for Dawn. No Foundry calls, so it
 * is checked in Node.
 */

const str = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).trim().slice(0, max))
const words = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

export const ALERT_MAX = 120

/** A fresh night for one session journal. */
export function newNight ({ journalId = '', title = '', startedAt = Date.now(), pcs = [] } = {}) {
  return { journalId, title, startedAt, beats: [], alerts: [], tally: Object.fromEntries(pcs.map(p => [p.id, { n: 0, last: 0 }])), used: [], notes: [], convoId: '', dawn: null }
}

/** A night as stored, cleaned. */
export function normalizeNight (raw = {}) {
  const n = raw && typeof raw === 'object' ? raw : {}
  return {
    journalId: str(n.journalId, 40),
    title: str(n.title, 160),
    startedAt: Number(n.startedAt) || 0,
    beats: (Array.isArray(n.beats) ? n.beats : []).map(b => ({ id: str(b?.id, 20), at: Number(b?.at) || 0 })).filter(b => b.id && b.at),
    alerts: (Array.isArray(n.alerts) ? n.alerts : []).slice(-ALERT_MAX),
    tally: n.tally && typeof n.tally === 'object' ? n.tally : {},
    used: (Array.isArray(n.used) ? n.used : []).map(String),
    notes: (Array.isArray(n.notes) ? n.notes : []).map(x => ({ at: Number(x?.at) || 0, text: str(x?.text, 2000) })).filter(x => x.text),
    convoId: str(n.convoId, 40),
    dawn: n.dawn && typeof n.dawn === 'object' ? { at: Number(n.dawn.at) || 0, text: str(n.dawn.text, 40000), saved: !!n.dawn.saved } : null
  }
}

// ------------------------------------------------------------------ rolls

/** Plain face values from one wod5e dice term (rerolled-away dice dropped). */
export const faces = term => (term?.results ?? []).filter(r => !r.discarded && r.active !== false).map(r => Number(r.result) || 0)

/** A V5 roll read the table's way: successes, criticals, messy criticals, bestial failures. */
export function readRoll ({ regular = [], hunger = [], difficulty = 0 } = {}) {
  const all = [...regular, ...hunger]
  const tens = all.filter(v => v === 10).length
  const pairs = Math.floor(tens / 2)
  const successes = all.filter(v => v >= 6).length + pairs * 2
  const passed = successes > 0 && (difficulty <= 0 || successes >= difficulty)
  const critical = passed && pairs > 0
  return { successes, passed, critical, messy: critical && hunger.includes(10), bestial: !passed && hunger.includes(1), hungerDice: hunger.length }
}

// ------------------------------------------------------------------ alerts

const alert = (kind, title, { detail = '', severity = 'warn', actorId = null, at = Date.now(), help = '' } = {}) => ({ id: `${kind}:${at}:${Math.random().toString(36).slice(2, 7)}`, kind, title: str(title, 200), detail: str(detail, 400), severity, actorId, at, help })

/** The alert for a roll that matters (messy critical, bestial failure), or null. */
export function rollAlert (name, r, { title = '', actorId = null, at = Date.now() } = {}) {
  if (r.messy) return alert('messy', `${name}: a messy critical${title ? ` on ${title}` : ''}`, { detail: 'They win, but the Beast picks how. A Compulsion, or a win that costs something.', actorId, at, help: 'messy' })
  if (r.bestial) return alert('bestial', `${name}: a bestial failure${title ? ` on ${title}` : ''}`, { detail: 'They fail, and the Beast takes the wheel: a Compulsion, or the failure lands hard.', actorId, at, help: 'bestial' })
  return null
}

const WIRE = {
  'beast.messy': ['messy', 'warn'],
  'beast.bestial': ['bestial', 'warn'],
  'beast.frenzy': ['frenzy', 'danger'],
  'beast.compulsion': ['compulsion', 'warn'],
  'beast.degeneration': ['stains', 'danger'],
  'feed.breach': ['breach', 'danger'],
  'feed.exposure': ['breach', 'warn'],
  'feed.heat': ['heat', 'warn'],
  'coterie.heat': ['heat', 'warn'],
  'phone.sos': ['sos', 'danger'],
  // Battle Mode 0.19: a fight starting and someone going down mid-fight
  'battle.start': ['fight', 'warn'],
  'battle.down': ['down', 'danger']
}

/** The alert for a Chronicle Wire event, or null for one that doesn't matter at the table. */
export function wireAlert (ev) {
  const m = WIRE[ev?.type]
  if (!m) return null
  if ((ev.type === 'feed.heat' || ev.type === 'coterie.heat') && ev.severity === 'good') return null
  return alert(m[0], ev.title, { detail: ev.detail ?? '', severity: ev.severity === 'danger' ? 'danger' : m[1], actorId: ev.actorId ?? null, at: Number(ev.at) || Date.now(), help: m[0] })
}

/** Alerts for a change on a character's sheet: Hunger 4 and 5, a new Stain. */
export function sheetAlerts (name, was = {}, now = {}, { actorId = null, at = Date.now() } = {}) {
  const out = []
  const h0 = Number(was.hunger) || 0
  const h1 = Number(now.hunger) || 0
  if (h1 > h0 && h1 >= 4) out.push(alert('hunger', `${name} is at Hunger ${h1}`, { detail: h1 >= 5 ? 'Hunger 5: no more Rouse checks without risking Frenzy. Feeding is now the scene.' : 'One more Rouse and they are at the edge. Put blood in front of them.', severity: h1 >= 5 ? 'danger' : 'warn', actorId, at, help: 'hunger' }))
  const s0 = Number(was.stains) || 0
  const s1 = Number(now.stains) || 0
  if (s1 > s0) out.push(alert('stains', `${name} takes ${s1 - s0 === 1 ? 'a Stain' : `${s1 - s0} Stains`} (${s1} now)`, { detail: s1 + (Number(now.humanity) || 0) > 10 ? 'More Stains than empty boxes: they face degeneration at the end of the session.' : 'Remorse comes at the end of the session.', severity: s1 + (Number(now.humanity) || 0) > 10 ? 'danger' : 'warn', actorId, at, help: 'stains' }))
  return out
}

/** Add an alert, dropping a duplicate of the last few (the same kind for the same character within a minute). */
export function addAlert (night, a) {
  if (!a) return false
  if (night.alerts.slice(-6).some(x => x.kind === a.kind && x.actorId === a.actorId && x.title === a.title && Math.abs(x.at - a.at) < 60000)) return false
  night.alerts = [...night.alerts, a].slice(-ALERT_MAX)
  return true
}

// ------------------------------------------------------------------ spotlight

/** A character had the floor (a roll, or a line in chat). */
export function touch (night, actorId, at = Date.now(), weight = 1) {
  if (!actorId) return
  const t = night.tally[actorId] ?? { n: 0, last: 0 }
  night.tally[actorId] = { n: t.n + weight, last: Math.max(t.last, at) }
}

/**
 * Who is short on the spotlight: [{ id, name, n, quietFor, short }], quietest first. A character is short when they have
 * not had the floor for `quietMinutes`, or have had it less than half as often as the average.
 */
export function spotlight (night, pcs = [], { now = Date.now(), quietMinutes = 20 } = {}) {
  const rows = pcs.map(p => {
    const t = night.tally[p.id] ?? { n: 0, last: 0 }
    const since = t.last || night.startedAt || now
    return { id: p.id, name: p.name, n: t.n, quietFor: Math.max(0, Math.round((now - since) / 60000)) }
  })
  const avg = rows.length ? rows.reduce((s, r) => s + r.n, 0) / rows.length : 0
  for (const r of rows) r.short = r.quietFor >= quietMinutes || (avg >= 4 && r.n * 2 < avg)
  return rows.sort((a, b) => Number(b.short) - Number(a.short) || b.quietFor - a.quietFor)
}

// ------------------------------------------------------------------ pace

/** The beat running now and how the night is doing against the pacing: { beat, beatIndex, inBeat, planned, elapsed, plannedSoFar, drift }. */
export function paceNow (night, sheet = {}, beats = [], now = Date.now()) {
  const pacing = sheet.pacing ?? []
  const minutesOf = id => pacing.find(p => p.beat === id)?.minutes ?? 0
  const current = night.beats.at(-1)
  const beatIndex = current ? beats.findIndex(b => b.id === current.id) : -1
  const beat = beatIndex >= 0 ? beats[beatIndex] : null
  const elapsed = night.startedAt ? Math.round((now - night.startedAt) / 60000) : 0
  const inBeat = current ? Math.round((now - current.at) / 60000) : 0
  // Planned time up to the end of the current beat: the opening plus every beat up to and including this one
  const plannedSoFar = minutesOf('opening') + beats.slice(0, beatIndex + 1).reduce((s, b) => s + minutesOf(b.id), 0)
  const planned = beat ? minutesOf(beat.id) : minutesOf('opening')
  const total = pacing.reduce((s, p) => s + p.minutes, 0)
  // Positive drift: behind the plan (this beat has run past its time, or the night is past where the plan says it should be)
  const drift = beat ? Math.max(inBeat - planned, elapsed - plannedSoFar) : planned ? elapsed - planned : 0
  return { beat, beatIndex, inBeat, planned, elapsed, plannedSoFar, total, drift }
}

/** One line on the pace, for the help prompt and the bar. */
export function paceLine (p, minutes = 0) {
  const left = Math.max(0, (minutes || p.total) - p.elapsed)
  const state = p.drift > 10 ? `${p.drift} minutes behind` : p.drift < -10 ? `${-p.drift} minutes ahead` : 'on time'
  return `${p.elapsed} minutes in, ${left} left. ${p.beat ? `Beat ${p.beat.id} "${p.beat.title}" has run ${p.inBeat} of its ${p.planned} minutes.` : 'Still in the opening.'} The night is ${state}.`
}

// ------------------------------------------------------------------ help

export const HELP_KINDS = ['spc', 'describe', 'ruling', 'complication', 'improv', 'offscript', 'pace']

/** What one-tap help asks. `ctx`: { beat (the run sheet's beat or null), spc (a dossier or a name), what (the Storyteller's words), pace (paceLine), alert }. */
export function helpPrompt (kind, ctx = {}) {
  const b = ctx.beat
  const where = b ? `We are in beat ${b.id}, "${b.title}"${b.location ? ` at ${b.location.name}` : ''}. Its stakes: ${b.question || 'not set'}.` : 'We are off the run sheet.'
  const what = ctx.what ? `\nWhat just happened: ${ctx.what}` : ''
  const fast = 'We are mid-session: answer in a few lines I can use right now. No preamble.'
  const spcName = typeof ctx.spc === 'string' ? ctx.spc : ctx.spc?.name ?? ''
  const dossier = ctx.spc && typeof ctx.spc === 'object' ? [ctx.spc.role, ctx.spc.voice && `voice: ${ctx.spc.voice}`, ctx.spc.want && `wants: ${ctx.spc.want}`, ctx.spc.fear && `fears: ${ctx.spc.fear}`, ctx.spc.leverage && `leverage: ${ctx.spc.leverage}`].filter(Boolean).join('; ') : ''
  switch (kind) {
    case 'spc': return `${fast}\n${where}${what}\nHow does ${spcName || 'the SPC in front of them'} react? ${dossier ? `(${dossier}) ` : ''}Keep their voice exactly as you have played them so far tonight. Give me two or three lines of their actual dialogue on "> " lines, then one line for me on what they want out of this moment and what they'd do next.`
    case 'describe': return `${fast}\n${where}${what}\nDescribe the scene to read aloud, on "> " lines: three or four sentences, second person, present tense, what the characters see, hear, smell and feel. Then one line for me: a detail they could notice with a roll, and the pool.`
    case 'ruling': return `${fast}\n${where}${what}\nGive me a ruling: the dice pool (Attribute + Skill, or a Discipline), the Difficulty, what a win, a critical, a messy critical and a failure each mean here, and a sentence on why. Use V5 as written.`
    case 'complication': return `${fast}\n${where}${what}\nGive me one complication that grows out of what is established, hits a character's Hunger, Humanity, Convictions, Touchstones or boons, and changes the scene without derailing the night. Two or three sentences, and who it hits.`
    case 'improv': return `${fast}\n${where}${what}\nImprovise an SPC I need right now: a name that isn't taken, what they are (mortal, ghoul, Kindred, clan), one line of appearance, a voice, what they want from the coterie, a secret, and one line of their dialogue on a "> " line. If they should stay, propose a New SPC card.`
    case 'offscript': return `${fast}\n${where}${what}\nThe players have gone off the run sheet. Tell me how the established people and factions react, how to bring the night back to its stakes without forcing it, and which beat or contingency still fits. Three or four lines.`
    case 'pace': return `${fast}\n${where}\nPace: ${ctx.pace || 'unknown'}.${what}\nTell me what to cut, compress or stretch to land the night on time, which stopping point fits best, and one line to move the scene on now.`
    case 'alert': return `${fast}\n${where}\nThis just happened at the table: ${ctx.alert?.title ?? ''}. ${ctx.alert?.detail ?? ''}${what}\nWhat should I do with it right now? For a messy critical or bestial failure, give the clan Compulsion or a fitting complication; for Hunger 4 or 5, how to put feeding or temptation in front of them; for a Stain, what the Remorse scene could look like; for a breach or Heat, who noticed and what it costs. A few lines, with any roll I'll need.`
    default: return `${fast}\n${where}${what}`
  }
}

/** The Dawn prompt: the recap, the cards that update the chronicle, and seeds for the next prep. */
export function dawnPrompt ({ title = '', summary = '', notes = [], alerts = [], beats = [], spot = [], used = [] } = {}) {
  const fmt = t => new Date(t).toISOString().slice(11, 16)
  return `The session "${title}" is over. It's Dawn. Here is what we planned and what actually happened.

THE PLAN
${summary || '(no run sheet)'}

WHAT WE PLAYED
${beats.length ? beats.map(b => `- ${fmt(b.at)} beat ${b.id}`).join('\n') : '- (no beats marked)'}

MY NOTES DURING THE NIGHT
${notes.length ? notes.map(n => `- ${fmt(n.at)} ${n.text}`).join('\n') : '- (none)'}

WHAT THE TABLE THREW UP
${alerts.length ? alerts.map(a => `- ${fmt(a.at)} ${a.title}${a.detail ? `: ${a.detail}` : ''}`).join('\n') : '- (nothing)'}

SPOTLIGHT
${spot.map(s => `- ${s.name}: ${s.n} turns${s.short ? ' (short tonight)' : ''}`).join('\n') || '- (not tracked)'}
${used.length ? `\nRESERVES SPENT: ${used.join('; ')}` : ''}

Do three things.
1. Write the recap under the heading "### Recap": what actually happened, in order, in a few tight paragraphs, with the names, the choices the players made and what they cost. Only what happened, not what we planned.
2. Propose cards for everything that changed: threads opened, moved or resolved; boons made, called or paid; GM notes on characters (Stains, Touchstones hurt, Convictions tested); city board entries (new places, SPCs, rumors) and Memory updates. Look things up first so you update instead of duplicating.
3. Under the heading "### Next session", write the seeds for the next prep: what is now ripe, who is short on spotlight, which threads and clocks are closest to breaking, and one sentence pitching what next session should be about.`
}

/** The "### Next session" part of a Dawn reply, or "" when it has no such heading. */
export function nextSeed (text = '') {
  const m = /###\s*Next session\s*\n([\s\S]*)$/i.exec(String(text))
  return (m ? m[1] : '').trim()
}

/** The "### Recap" part of a Dawn reply. */
export function recapPart (text = '') {
  const m = /###\s*Recap\s*\n([\s\S]*?)(?=\n###\s|$)/i.exec(String(text))
  return (m ? m[1] : String(text)).trim()
}

/** Does this name match this character (full name or a distinctive first name)? */
export const isNamed = (text, name) => {
  const w = ` ${words(text)} `
  const full = words(name)
  const first = full.split(' ')[0]
  return w.includes(` ${full} `) || (first.length > 2 && w.includes(` ${first} `))
}
