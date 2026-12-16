/**
 * VtM Chronicle Suite — Co-Storyteller: the Session Runner (pure logic, 0.13.0)
 *
 * One focused screen for running a session live. Start the session and it
 * writes the night's outline from the chronicle and the table as it stands:
 * an intro to read aloud, the scenes, the places likely to come up, the SPCs
 * likely to be met, missions, triggered events and a d10 random encounter
 * table. Then, as play goes, one click writes what the Storyteller needs
 * this minute: a place described as the players walk in, branching dialogue
 * for an SPC they meet (and the next branch from what a player actually
 * says), a random encounter, an event, a new mission, or an answer.
 *
 * Every request carries the live table: each player character's Hunger,
 * Health, Willpower, Humanity and Stains (and the same for SPCs met
 * tonight), where they are, the chronicle time and weather, Heat, and what
 * has happened so far tonight. Nothing here sends texts, posts or messages
 * to players: the Storyteller posts read-alouds to chat by hand.
 *
 * No Foundry calls, so it is checked in Node.
 */

// 1.4.0: prose fields get four times their nominal room (the dry run showed hooks, rolls and senses cut
// mid-word), and anything still too long ends at a sentence or word with an ellipsis. Short fields
// (names, labels, under 150) keep their exact cap.
const room = max => (max >= 150 ? max * 4 : max)
const clip = (t, max) => {
  const n = room(max)
  if (t.length <= n) return t
  const cut = t.slice(0, n - 1)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  if (end > n * 0.6) return cut.slice(0, end + 1)
  const sp = cut.lastIndexOf(' ')
  return `${sp > n * 0.6 ? cut.slice(0, sp) : cut}…`
}
const str = (v, max = 600) => (typeof v === 'string' ? clip(v.trim(), max) : v == null ? '' : typeof v === 'number' ? String(v) : '')
const arr = (v, max = 20) => (Array.isArray(v) ? v.slice(0, max) : [])
const strs = (v, max = 12, len = 400) => arr(v, max).map(x => str(typeof x === 'string' ? x : x?.text ?? x?.name ?? '', len)).filter(Boolean)
const slug = (s, i) => (str(s, 40).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x') + (i != null ? `-${i}` : '')
export const uid = () => Math.random().toString(36).slice(2, 10)

export const KINDS = ['intro', 'place', 'dialogue', 'encounter', 'event', 'mission', 'ask', 'note', 'roll', 'beast']
export const LOG_MAX = 200
export const KEEP_RUNS = 8

// ------------------------------------------------------------------ the table

/** A damage track as the model and the chips read it: { max, sup, agg, left, impaired, text }. */
export function trackOf (t = {}) {
  const max = Math.max(0, Number(t?.max) || 0)
  const sup = Math.max(0, Number(t?.superficial) || 0)
  const agg = Math.max(0, Number(t?.aggravated) || 0)
  const left = Math.max(0, max - sup - agg)
  const impaired = max > 0 && left === 0
  const text = max ? `${left}/${max}${sup || agg ? ` (${[sup && `${sup} superficial`, agg && `${agg} aggravated`].filter(Boolean).join(', ')})` : ''}${impaired ? ', IMPAIRED' : ''}` : ''
  return { max, sup, agg, left, impaired, text }
}

/** One character's live state as the Runner keeps it. */
export function normalizeState (raw = {}) {
  return {
    id: str(raw.id, 40),
    name: str(raw.name, 120),
    pc: !!raw.pc,
    player: str(raw.player, 80),
    clan: str(raw.clan, 80),
    kind: str(raw.kind, 80),
    hunger: Math.max(0, Math.min(5, Number(raw.hunger) || 0)),
    humanity: Math.max(0, Math.min(10, Number(raw.humanity ?? 7) || 0)),
    stains: Math.max(0, Number(raw.stains) || 0),
    potency: Math.max(0, Number(raw.potency) || 0),
    health: raw.health && typeof raw.health === 'object' && 'left' in raw.health ? raw.health : trackOf(raw.health),
    willpower: raw.willpower && typeof raw.willpower === 'object' && 'left' in raw.willpower ? raw.willpower : trackOf(raw.willpower),
    ambition: str(raw.ambition, 300),
    desire: str(raw.desire, 300),
    predator: str(raw.predator, 80),
    img: str(raw.img, 400),
    vampire: raw.vampire !== false
  }
}

/** A plain-English read of one character's state, for the model. */
export function stateLine (s) {
  const bits = []
  if (s.vampire) bits.push(`Hunger ${s.hunger}${s.hunger >= 5 ? ' (STARVING: frenzy risk on any Rouse, every drop of blood calls)' : s.hunger >= 4 ? ' (very hungry: the Beast pushes hard, they smell every pulse)' : s.hunger >= 3 ? ' (hungry)' : s.hunger <= 1 ? ' (sated)' : ''}`)
  if (s.health.text) bits.push(`Health ${s.health.text}${s.health.agg ? ' — visibly hurt' : ''}`)
  if (s.willpower.text) bits.push(`Willpower ${s.willpower.text}${s.willpower.impaired ? ' — no Willpower left to spend' : ''}`)
  if (s.vampire && s.pc) bits.push(`Humanity ${s.humanity}${s.stains ? ` with ${s.stains} Stain${s.stains === 1 ? '' : 's'}${s.stains + s.humanity > 10 ? ' (degeneration looming)' : ''}` : ''}`)
  if (s.potency) bits.push(`Blood Potency ${s.potency}`)
  const who = [s.clan, s.kind, s.predator && `${s.predator} predator`].filter(Boolean).join(', ')
  const want = [s.ambition && `Ambition: ${s.ambition}`, s.desire && `Desire: ${s.desire}`].filter(Boolean).join('; ')
  return `- ${s.name}${s.player ? ` (played by ${s.player})` : ''}${who ? `, ${who}` : ''}: ${bits.join('; ')}${want ? `. ${want}` : ''}`
}

/** Which way the table leans, so the writing can lean with it. */
export function pressureNotes (states = []) {
  const pcs = states.filter(s => s.pc)
  const notes = []
  const starving = pcs.filter(s => s.vampire && s.hunger >= 4)
  if (starving.length) notes.push(`${starving.map(s => s.name).join(' and ')} ${starving.length === 1 ? 'is' : 'are'} at Hunger 4+: put blood, temptation and feeding chances in front of them; describe heartbeats, sweat, the smell of a cut.`)
  const hurt = pcs.filter(s => s.health.agg > 0 || s.health.impaired)
  if (hurt.length) notes.push(`${hurt.map(s => s.name).join(' and ')} ${hurt.length === 1 ? 'is' : 'are'} badly hurt: mortals notice, mending costs Rouse checks, enemies smell weakness.`)
  const spent = pcs.filter(s => s.willpower.impaired || (s.willpower.max && s.willpower.left <= 1))
  if (spent.length) notes.push(`${spent.map(s => s.name).join(' and ')} ${spent.length === 1 ? 'has' : 'have'} almost no Willpower: social pressure and temptation land harder.`)
  const stained = pcs.filter(s => s.stains > 0)
  if (stained.length) notes.push(`${stained.map(s => s.name).join(' and ')} carr${stained.length === 1 ? 'ies' : 'y'} Stains tonight: give chances to make amends or to sink further.`)
  if (pcs.length && pcs.every(s => !s.vampire || s.hunger <= 1)) notes.push('The coterie is well fed: threats come from people and politics, not the Beast.')
  return notes
}

/** The live table block that goes with every request. */
export function tableBlock ({ states = [], where = '', time = '', hours = '', weather = '', heat = null, scene = '', focus = '' } = {}) {
  const pcs = states.filter(s => s.pc)
  const spcs = states.filter(s => !s.pc)
  const lines = ['THE TABLE RIGHT NOW (from the sheets; this is the truth, where anything else disagrees the sheet wins)']
  if (time) lines.push(`Chronicle time (from the Calendar; use this date, day and hour): ${time}`)
  if (hours) lines.push(`Night hours: ${hours}`)
  if (weather) lines.push(`Weather: ${weather}`)
  if (heat != null && heat !== '') lines.push(`Masquerade Heat: ${heat}`)
  if (where) lines.push(`Where the coterie is: ${where}`)
  if (scene) lines.push(`Current scene: ${scene}`)
  if (focus) lines.push(`The Storyteller's focus for tonight: ${focus}`)
  lines.push(pcs.length ? `Player characters present:\n${pcs.map(stateLine).join('\n')}` : 'Player characters present: (none picked)')
  if (spcs.length) lines.push(`SPCs met tonight:\n${spcs.map(stateLine).join('\n')}`)
  const p = pressureNotes(states)
  if (p.length) lines.push(`What that means for the writing:\n${p.map(x => `- ${x}`).join('\n')}`)
  return lines.join('\n')
}

/** What has happened tonight, newest last, for the model. */
export function storySoFar (log = [], max = 18) {
  const lines = log.filter(e => e.kind !== 'ask').slice(-max).map(e => `- [${e.kind}] ${e.title}${e.gist ? `: ${e.gist}` : ''}`)
  if (!lines.length) return 'WHAT HAS HAPPENED TONIGHT\n- The session has just started.'
  const cast = castTonight(log)
  const facts = factsTonight(log)
  return [
    `WHAT HAS HAPPENED TONIGHT (oldest first)\n${lines.join('\n')}`,
    cast.length ? `PEOPLE ALREADY IN TONIGHT'S STORY (reuse these exact people and names; never rename one or invent a second person for the same job, such as another house mom or bartender at the same place)\n${cast.join('\n')}` : '',
    facts.length ? `FACTS ALREADY SAID AT THE TABLE (keep every name, number, item and address exactly as given)\n${facts.join('\n')}` : ''
  ].filter(Boolean).join('\n\n')
}

/** 1.4.0: everyone a place, encounter, event, mission or conversation tonight has put in the story. Pure. */
export function castTonight (log = [], max = 30) {
  const seen = new Map()
  const add = (name, what, where) => {
    const n = String(name ?? '').replace(/\s*\((?:new SPC|[^)]*new SPC[^)]*)\)\s*/i, ' ').trim()
    if (!n || seen.has(n.toLowerCase())) return
    seen.set(n.toLowerCase(), `- ${n}${what ? `: ${String(what).replace(/\s+/g, ' ').slice(0, 160)}` : ''}${where ? ` (${where})` : ''}`)
  }
  for (const e of log) {
    const d = e?.data ?? {}
    if (e.kind === 'place') for (const w of d.whoIsHere ?? []) add(w.name, w.what, d.name)
    if (e.kind === 'encounter') for (const w of d.who ?? []) add(w.name, w.what, d.title)
    if (e.kind === 'event') for (const w of d.whoReacts ?? []) add(w.name, w.how, d.title)
    if (e.kind === 'dialogue') add(d.spc, 'spoken to tonight', '')
    if (e.kind === 'mission' && d.giver) add(String(d.giver).split(/[,.]/)[0], `gave the mission "${d.title}"`, '')
  }
  return [...seen.values()].slice(-max)
}

/** 1.4.0: what SPCs actually told the players tonight (the turns of live conversations). Pure. */
export function factsTonight (log = [], max = 12) {
  const out = []
  for (const e of log) {
    if (e.kind !== 'dialogue') continue
    for (const t of e.data?.turns ?? []) if (t.reveals) out.push(`- ${e.data.spc}: ${String(t.reveals).replace(/\s+/g, ' ').slice(0, 400)}`)
  }
  return out.slice(-max)
}

// ------------------------------------------------------------------ depth (1.5.0)

/** The Runner's depth dial: Quick for mid-scene answers in seconds, Normal as written, Deep for prep. */
export const DEPTHS = ['quick', 'normal', 'deep']
export const normalizeDepth = d => (DEPTHS.includes(d) ? d : 'normal')

/** The line added to a request for this depth ('' for Normal). Pure. */
export function depthNote (depth = 'normal') {
  const d = normalizeDepth(depth)
  if (d === 'quick') return `DEPTH: QUICK. The players are waiting at the table right now, so answer fast and short, still in the same JSON shape:
- Read-aloud text: one paragraph, at most 90 words, still concrete and specific to this place and tonight.
- Every other text field: one or two sentences.
- Lists: at most 2 entries (people, details, rolls, steps, outs, hooks), and leave the rest empty.
- Dialogue: 3 branches at most, each with "followUps": [] (no follow-ups).
- Keep the dice pools. Leave out anything the Storyteller won't need in the next five minutes.`
  if (d === 'deep') return `DEPTH: DEEP. This is prep, not a waiting table: take the room. Fuller read-aloud, every list filled, follow-ups under every dialogue branch, and more hidden layers, secrets and consequences for the Storyteller.`
  return ''
}

// ------------------------------------------------------------------ prompts

/**
 * 1.6.4 + 1.7.0: how read-aloud text sounds (one constant, so the voice test can swap it). The 1.6.3 rule asked for "sensory" prose with "a song bleeding through
 * a wall", and with the persona's novelist line and the Memory STYLE page the dry runs came back as a
 * novel: things acting like people ("the asphalt hasn't noticed", a sign "thinking about quitting",
 * carpet shampoo "losing a fight"), a simile per sentence and roll-calls of fragments ("Velvet. Graves.
 * Van Buren Avenue."). 1.6.4 asked for flowing sentences and no fragments; 1.7.0 adds no personified
 * things and no novelist similes.
 */
export const READ_ALOUD_VOICE = `- Read-aloud text is prose the Storyteller can speak as written, in present tense, the way a good storyteller talks at the table: ordinary, complete sentences of about 12-25 words that flow into each other, specific to this place in this city tonight. A few concrete details (a sound, a smell, the heat, one thing someone is doing) woven into those sentences, not stacked as a list.
- No stilted tics in read-aloud text or dialogue: no strings of sentence fragments ("Chain-link. Swamp coolers. A dog."), no one- or two-word sentences, no opening by calling out names ("Velvet. Graves."), no catalogues of nouns, no punchline or aphorism to end a paragraph, no "not X, but Y". If a sentence would read as a caption, join it to the one before.
- Plain, not literary: objects, buildings, weather and the city never act like people (no asphalt that "hasn't noticed", no sign "thinking about quitting", no valley that "hums", no smell "losing a fight"), and no clever similes or metaphors (at most one comparison in a passage, the plain kind a local would say). Specific and real beats pretty: the sign over the door, the brand of beer, what the bouncer is doing.`

/**
 * 1.8.3: how SPCs talk. Poorly found Sunday Love's doorstep scene unreal: every line was a polished zinger
 * (lists of three, "Sometimes both. Sometimes in that order.", "Take the TV. Take the toaster."), she explained
 * her own feelings ("I got tired of being a number"), and nobody hesitated, asked a question or misheard. The
 * House Voice's "crude, funny, frightening words" and a bestselling-author persona pull toward screenwriter
 * dialogue; this pulls it back to how people really talk.
 */
export const SPOKEN_VOICE = `- SPC dialogue sounds like that real person talking, not a screenwriter's draft. Every voice is different: a Prince is formal and wastes no words, a fixer is smooth and brief, a Brujah enforcer is loud and blunt, a dealer talks fast and sells, a cop is flat and procedural, a 200-year-old Ventrue is precise and old-fashioned, a tourist rambles, a ghoul is eager to please. Eloquent, charming or frightening people stay that way; it is their skill, used for something they want, not the writer showing off.
- Make it sound spoken: people ask questions, interrupt, answer a different question or don't answer, and react to what is in front of them first (strangers at the door get suspicion, a cop gets lies, a boss gets caution). Nervous, tired, drunk or cornered people also repeat themselves, trail off and start over; calm, powerful people don't.
- People don't explain their own feelings or motives out loud. They deflect, lie, bargain, threaten, flatter or go quiet, and the subtext stays under the words. Leave the why for the GM notes.
- No zingers on every line: no lists of three, no "Sometimes X. Sometimes Y.", no setup-and-punchline rhythm, no comeback to everything. At most one line in a scene that sticks. A witty character is witty now and then, the way real funny people are. Swearing is how they talk, not a joke.
- Match the person: age, money, schooling, clan, where they're from, and their state right now (Hunger, wounds, fear, drink).
- Example (a tired woman at her door at 1 AM). Not this: "Six figures. That's what he's saying? Honey, I got a rhinestone habit and a dead man's wedding ring. Come in and count it. Take the TV. Take the toaster." This: "Six figures? Who told you that, Ricky? No. No, I don't have that. I don't have anything, okay? You want to look, come look. I'm not doing this on the porch."`

export function runnerSystem ({ city = 'Las Vegas', year = '', tone = '', precedence = '', name = 'Co-Storyteller', persona = '' } = {}) {
  return `You are ${name}, running a live Vampire: The Masquerade 5th Edition session beside the Storyteller. The chronicle is set in ${city}${year ? `, ${year}` : ''}. The players are at the table right now, so everything you write must be usable this minute, with no preamble.
${persona ? `\nWHO YOU ARE (this shapes your ideas, your pitches and your GM notes; read-aloud text and SPC dialogue stay in the world's own voice, never yours)\n${persona}\n` : ''}
How you write:
${READ_ALOUD_VOICE}
${SPOKEN_VOICE}
- GM notes are short, scannable and practical: who wants what, what is hidden, what happens if the players push.
- Mechanics are V5 as written: dice pools as Attribute + Skill (or a Discipline) with a Difficulty, Rouse checks, Hunger dice, messy criticals, bestial failures, Stains. Give the pool every time a roll could matter.
- Let the live state of the characters shape what you write. Hunger, wounds, empty Willpower and Stains change what they notice, what tempts them and how people react to them.
- Branch. Never assume what the players do. Offer the choices they are likely to make and what each leads to, and end read-alouds at a moment of choice.
- Use the established chronicle (its people, places, factions, threads and past sessions) before inventing. When you invent a person, give them a plain, realistic name that is not already taken.
- Do not write phone texts, social media posts or messages to send to the players unless the Storyteller asks for them in so many words.
- Reply with ONE JSON object only, in exactly the shape asked, with no Markdown fences.
${tone ? `\n${tone}\n` : ''}${precedence ? `\n${precedence}\n` : ''}`
}

const OUTLINE_SHAPE = `{
  "title": "a short, plain name for tonight's session",
  "premise": "GM only: 3-5 sentences on what tonight is really about, the pressure behind it, and how it ties to the ongoing threads",
  "intro": {
    "readAloud": "the opening to read aloud: 2-3 paragraphs in plain spoken sentences that set the night (the hour, the weather, where each character is right now and who is with them) and end on a hook that demands a choice",
    "gmNotes": "what is going on behind the intro, and what the players don't know yet",
    "hook": "the inciting thing, in one sentence",
    "firstChoices": ["the 2-4 obvious things the players might do first, each with where it leads"]
  },
  "scenes": [
    { "id": "s1", "title": "", "place": "place name", "goal": "what the players want here", "stakes": "what is won or lost", "whatHappens": "how the scene plays, 3-5 sentences", "rolls": ["Pool vs Difficulty: what it's for"], "ifTheyFail": "fail-forward: how the story still moves", "leadsTo": "where it can go next" }
  ],
  "places": [
    { "name": "", "kind": "bar / casino floor / haven / street / ...", "oneLine": "what it is in one line", "mood": "two or three mood words", "feeding": "who could be fed on here and the risk" }
  ],
  "spcs": [
    { "name": "existing SPC name where one fits, or a new realistic name", "role": "who they are tonight", "attitude": "how they feel about the coterie", "wants": "what they want tonight", "voice": "how they talk: rhythm, words they use, a tic", "secret": "what they hide", "where": "where they can be met" }
  ],
  "missions": [
    { "title": "", "giver": "who offers it", "pitch": "how it is offered, in the giver's own words", "objective": "", "complications": ["2-3 complications"], "reward": "boons, Resources, information, status...", "ifIgnored": "what happens if the players pass" }
  ],
  "events": [
    { "title": "", "trigger": "when it fires: a time, a place, a choice, a Hunger level, a failed roll", "whatHappens": "", "readAloud": "1 short paragraph to read when it fires" }
  ],
  "encounters": [
    { "roll": 1, "title": "", "where": "where it can happen (street, casino, desert road, anywhere)", "whatHappens": "2-3 sentences: who, what they want, how it escalates", "pool": "the roll most likely needed" }
  ]
}`

/** The request for tonight's outline. */
/**
 * 1.6.0: a camera-only description of a place for Scene Scout's Generate. place: a Runner place
 * ({ name, kind, senses: { sight }, readAloud }) or { name, sight }. Only what a camera sees:
 * no sounds, smells, story or people's names; the hour and weather from the table.
 */
export function picturePrompt (place = {}, { time = '', weather = '', city = 'Las Vegas' } = {}) {
  const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim()
  const first = clean(String(place.readAloud ?? '').split(/\n\s*\n/)[0])
  const sight = clean(place.sight ?? place.senses?.sight)
  const look = [sight, !sight || sight.length < 200 ? first : ''].filter(Boolean).join(' ')
  const hour = clean(time).replace(/^.*?(\d{1,2}:\d{2}\s*[AP]M).*$/i, '$1')
  const lines = [
    `${clean(place.name) || 'A place'}${place.kind ? ` (${clean(place.kind)})` : ''}, ${city}, at night${hour && hour !== clean(time) ? `, ${hour}` : ''}.`,
    look && `What the camera sees: ${look}`,
    weather && `Weather: ${clean(weather).split(',').slice(0, 3).join(',').trim()}.`,
    'A wide, real-looking photograph of the location itself, eye level, no text overlays, no readable brand names, nobody posing for the camera.'
  ].filter(Boolean)
  const out = lines.join('\n')
  return out.length > 1400 ? `${out.slice(0, 1399)}…` : out
}

/** 1.6.3: how hard the AI thinks before writing, by the Runner's dial: Quick none, Normal low, Deep the Forge's own setting (null). */
export function thinkingFor (depth) {
  const d = normalizeDepth(depth)
  return d === 'quick' ? 'none' : d === 'normal' ? 'low' : null
}

/** 1.6.2: the status line while the AI works: characters written, or how long it has been thinking. */
export function progressLine (label, text = '', { thinking = 0, secs = 0 } = {}) {
  const t = String(text ?? '')
  const time = secs >= 60 ? `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, '0')}s` : `${secs}s`
  if (t.length) return `${label}… (${t.length.toLocaleString()} characters, ${time})`
  return `${label}… (the AI is thinking before it writes${thinking ? `, ${thinking.toLocaleString()} characters of thought` : ''}, ${time})`
}

/** Where each character opens the night: the focus wins, otherwise the chronicle's last word on them. */
export const START_WHERE_LEFT = `WHERE EACH CHARACTER STARTS: Open every player character exactly where the chronicle last left them (see WHERE THINGS STAND NOW, the last session recap and the newest notes), with whoever they left with. Example: if the record says a character left with their sire, the opening finds them with that sire. Only move a character somewhere else if the Storyteller's focus or plan above says so. If the record doesn't say where someone is, open them somewhere plausible and quiet for them and mark it (SUGGESTION) in gmNotes. Don't send anyone to a place, or put an SPC or rival there ahead of them, unless the record, the focus or the plan gives a reason. If the record says play resumes later the same night, it is still that night: the last session happened earlier tonight (never "last night"), the opening picks up soon after it, and the hour can't be earlier than when it ended. If the Calendar's hour is earlier than that, follow the record and flag the clock in gmNotes.`

export function outlineRequest ({ table = '', context = '', focus = '', plan = '', prepped = '', minutes = 240, names = '' } = {}) {
  return `${context ? `${context}\n\n` : ''}${prepped ? `THE STORYTELLER PREPPED THIS SESSION ALREADY (follow it, flesh it out, don't contradict it)\n${prepped}\n\n` : ''}${plan ? `WHAT THE STORYTELLER PLANNED FOR TONIGHT (1.8.0: agreed in conversation before the session. Build the outline on it: use its scenes, people, reveals and openings, flesh them out, and don't contradict it. The sheets and the chronicle record still win on facts.)\n${plan}\n\n` : ''}${table}\n\n${names ? `${names}\n\n` : ''}THE STORYTELLER
We are starting the session now${minutes ? ` (about ${Math.round(minutes / 60 * 10) / 10} hours of play)` : ''}. ${focus ? `Tonight's focus: ${focus}.` : 'Pick up from where the chronicle stands: the ripest threads, what the last session left open, and what each character wants.'}

${START_WHERE_LEFT}

Write tonight's session outline as JSON in exactly this shape:
${OUTLINE_SHAPE}

Give 4-6 scenes, 5-8 places, 4-8 SPCs (prefer people already in the chronicle), 2-4 missions, 3-5 events and exactly 10 encounters numbered 1-10 that fit tonight's city, time, weather and the characters' state (hungry characters draw temptation; hurt ones draw predators and nosy mortals; high Heat draws police, hunters and the Second Inquisition). Give every player character at least one scene, mission or event aimed at their Ambition, Desire, Touchstones or Hunger. Be specific and detailed throughout.`
}

const PLACE_SHAPE = `{
  "name": "",
  "kind": "",
  "readAloud": "2-3 paragraphs to read as they arrive: the first look, the sound and smell, the people, one detail they will remember, ending where the players can act",
  "short": "one sentence to read if they come back later tonight",
  "senses": { "sight": "", "sound": "", "smell": "", "blood": "what a vampire's senses catch: pulses, a cut, fear-sweat, the Beast's reaction at their Hunger" },
  "whoIsHere": [ { "name": "", "what": "who they are and what they are doing right now", "hook": "why the players might talk to them" } ],
  "details": [ { "what": "something to find, notice or use", "notice": "the pool and Difficulty to spot it, or 'obvious'" } ],
  "feeding": { "prey": "who could be fed on here", "pool": "the hunting pool for this place", "risk": "what goes wrong if it's messy" },
  "masquerade": "how exposed vampires are here: cameras, crowds, security, phones",
  "trouble": "what could go wrong here tonight, made worse by the characters' state",
  "exits": ["ways out and where they lead"],
  "hooks": ["2-3 ways this place pushes the story forward"]
}`

/** Describe a place as the players walk in. */
export function placeRequest ({ table = '', story = '', context = '', place = '', known = null, doing = '', sheet = '' } = {}) {
  return `${context ? `${context}\n\n` : ''}${table}\n\n${story}\n\nTHE STORYTELLER
The players have just arrived at: ${place}${known ? ` (from tonight's outline: ${[known.kind, known.oneLine, known.mood, known.feeding && `feeding: ${known.feeding}`].filter(Boolean).join('; ')})` : ''}.${doing ? `\nWhat they came here for: ${doing}` : ''}${sheet ? `\nWhat the chronicle already says about it:\n${sheet}` : ''}

Describe it, as JSON in exactly this shape:
${PLACE_SHAPE}

Use what the chronicle already says about this place and who would be here. 2-4 people in whoIsHere (existing SPCs where they fit), 3-5 details. Make it dense with specifics.`
}

const DIALOGUE_SHAPE = `{
  "spc": "their name",
  "attitude": "one or two words: wary, warm, hostile, hungry, scared, amused...",
  "appearance": "1-2 sentences to read when they appear: what the players see right now (posture, clothes, what they are doing)",
  "opening": "their first line, in their own voice",
  "voice": "how to play them: rhythm, vocabulary, a physical tic",
  "wants": "what they want out of this conversation",
  "hides": "what they won't say unless pushed",
  "leverage": "what moves them: fear, money, a boon, flattery, a name",
  "branches": [
    {
      "approach": "what the players might say or do (short, as a menu item)",
      "type": "talk | persuade | intimidate | deceive | seduce | bribe | threaten | discipline | ask | leave",
      "roll": "Attribute + Skill vs Difficulty, or empty when no roll is needed",
      "success": { "says": "their reply on a win, in their voice", "reveals": "what the players learn or get", "shift": "how their attitude moves" },
      "failure": { "says": "their reply on a loss", "consequence": "what it costs the players" },
      "followUps": [ { "approach": "", "roll": "", "success": { "says": "", "reveals": "" }, "failure": { "says": "", "consequence": "" } } ]
    }
  ],
  "ifAttacked": "what they do if it turns violent, with a dice pool",
  "exitLine": "how they end the conversation if the players stall"
}`

/** Branching dialogue for an SPC the players meet. */
export function dialogueRequest ({ table = '', story = '', context = '', spc = '', sheet = '', known = null, situation = '', where = '', memory = '' } = {}) {
  return `${context ? `${context}\n\n` : ''}${table}\n\n${story}\n\n${sheet ? `${spc.toUpperCase()}'S SHEET AND STORY (their truth)\n${sheet}\n\n` : ''}${memory ? `${memory}\n\n` : ''}THE STORYTELLER
The players are talking to ${spc}${where ? ` at ${where}` : ''}.${known ? ` From tonight's outline: ${[known.role, known.attitude && `attitude ${known.attitude}`, known.wants && `wants ${known.wants}`, known.voice && `voice ${known.voice}`, known.secret && `secret ${known.secret}`].filter(Boolean).join('; ')}.` : ''}${situation ? `\nThe situation: ${situation}` : ''}

Write their side of the conversation as a branching dialogue, as JSON in exactly this shape:
${DIALOGUE_SHAPE}

Give 5-7 branches covering the realistic approaches (including one that uses a Discipline if a character has a fitting one, and one where the players simply leave), each with 1-2 followUps. Their lines must sound like one specific person, consistent with everything the chronicle says about them, and react to the characters' state (Hunger, wounds, reputation).`
}

const TURN_SHAPE = `{
  "action": "1-2 sentences to read: what they do as they answer (a look, a gesture), or empty",
  "says": "their reply, in their own voice",
  "reveals": "what the players learned, or empty",
  "attitude": "their attitude now",
  "roll": "a roll this reply calls for, or empty",
  "remember": "one line on what this exchange leaves them remembering about the characters (a promise, a threat, a debt, a slight, a kindness), with who; empty if nothing sticks",
  "branches": [ { "approach": "", "roll": "", "success": { "says": "", "reveals": "" }, "failure": { "says": "", "consequence": "" } } ]
}`

/** The next turn of a live conversation, from what a player actually said. */
/** 1.4.0: the answers this SPC's prepared branches already put on the table, so a live turn doesn't contradict them. Pure. */
function prepared (d) {
  const lines = (d.branches ?? []).map(b => b?.success?.reveals).filter(Boolean).slice(0, 8).map(r => `- ${String(r).replace(/\s+/g, ' ').slice(0, 300)}`)
  return lines.length ? `\nWHAT ${String(d.spc).toUpperCase()} HAS ALREADY BEEN WRITTEN TO KNOW AND OFFER (the prepared answers; when this turn touches the same things, use the same amounts, items, names and places)\n${lines.join('\n')}\n` : ''
}

export function turnRequest ({ table = '', dialogue = null, said = '', result = '' } = {}) {
  const d = dialogue ?? {}
  const past = (d.turns ?? []).map(t => `PLAYER: ${t.said}${t.result ? ` [${t.result}]` : ''}\n${d.spc}: ${t.says}`).join('\n')
  return `${table}\n\nTHE CONVERSATION SO FAR with ${d.spc} (attitude ${d.attitude || 'unknown'}; voice ${d.voice || 'as established'}; wants ${d.wants || '?'}; hides ${d.hides || '?'}; leverage ${d.leverage || '?'})
${d.spc}: ${d.opening}
${past}
${prepared(d)}
THE STORYTELLER
A player says or does: ${said}${result ? `\nThe roll: ${result}.` : ''}

Answer as ${d.spc}, as JSON in exactly this shape:
${TURN_SHAPE}

Keep their voice exactly. Give 3-4 branches for where the players can take it next.`
}

const ENCOUNTER_SHAPE = `{
  "title": "",
  "readAloud": "1-2 paragraphs to read as it starts, ending on a choice",
  "setup": "GM only: what is really going on",
  "who": [ { "name": "", "what": "who they are", "wants": "", "pools": "the 2-3 dice pools they'd use, and Health" } ],
  "howItPlays": ["3-5 steps of how it unfolds if nobody intervenes"],
  "rolls": [ { "what": "", "pool": "Attribute + Skill vs Difficulty", "win": "", "fail": "" } ],
  "escalation": "how it gets worse, especially given the characters' Hunger, wounds and Heat",
  "outs": ["2-3 ways out: talk, run, fight, feed, pay"],
  "tieIn": "how it can tie back into tonight's story or a thread",
  "aftermath": "what it leaves behind (a witness, a debt, a clue, Heat)"
}`

/** A random encounter (from the table's row, or fresh). */
export function encounterRequest ({ table = '', story = '', context = '', seed = null, where = '' } = {}) {
  return `${context ? `${context}\n\n` : ''}${table}\n\n${story}\n\nTHE STORYTELLER
${seed ? `Roll on tonight's encounter table came up ${seed.roll}: "${seed.title}" — ${seed.whatHappens}${seed.where ? ` (${seed.where})` : ''}. Play it out.` : `Give me a random encounter that fits ${where ? `${where}, ` : ''}the hour, the weather and the characters' state right now. Surprise me, but keep it grounded in this city and this chronicle.`}

Write it as JSON in exactly this shape:
${ENCOUNTER_SHAPE}`
}

const EVENT_SHAPE = `{
  "title": "",
  "readAloud": "1-2 paragraphs to read as it lands",
  "whatChanged": "what is different in the city or the story now",
  "whoReacts": [ { "name": "", "how": "what they do about it" } ],
  "gmMoves": ["3-4 things the Storyteller can do with it in the next scenes"],
  "ifIgnored": "what happens if the players ignore it"
}`

/** An event that shakes the night (an outline event firing, or a fresh one). */
export function eventRequest ({ table = '', story = '', context = '', seed = null, about = '' } = {}) {
  return `${context ? `${context}\n\n` : ''}${table}\n\n${story}\n\nTHE STORYTELLER
${seed ? `This event from tonight's outline fires now: "${seed.title}" (trigger: ${seed.trigger}) — ${seed.whatHappens}` : `Something should happen in the city right now${about ? `: ${about}` : ''}. Make it grow out of the threads, factions and what the players did tonight.`}

Write it as JSON in exactly this shape:
${EVENT_SHAPE}`
}

const MISSION_SHAPE = `{
  "title": "",
  "giver": "",
  "pitch": "how the giver offers it, in their own words",
  "objective": "",
  "where": "",
  "steps": ["3-5 steps or scenes it takes"],
  "complications": ["3 complications, at least one tied to a character's Hunger, Humanity or Touchstones"],
  "twist": "what the giver didn't say",
  "reward": "",
  "failure": "what failing costs",
  "deadline": "when it has to be done"
}`

/** A mission, from the outline or fresh. */
export function missionRequest ({ table = '', story = '', context = '', seed = null, about = '' } = {}) {
  return `${context ? `${context}\n\n` : ''}${table}\n\n${story}\n\nTHE STORYTELLER
${seed ? `Flesh out this mission from tonight's outline: "${seed.title}" from ${seed.giver}: ${seed.objective}` : `Give me a mission someone in this chronicle would offer the coterie right now${about ? `: ${about}` : ''}.`}

Write it as JSON in exactly this shape:
${MISSION_SHAPE}`
}

/** A free question mid-session: answered in Markdown, not JSON. */
export function askRequest ({ table = '', story = '', context = '', question = '', where = '' } = {}) {
  return `${context ? `${context}\n\n` : ''}${table}\n\n${story}\n\nTHE STORYTELLER (mid-session${where ? `, the coterie is at ${where}` : ''})
${question}

Answer in Markdown, ready to use at the table right now: no preamble, short paragraphs or bullets, dice pools where a roll is needed, and any read-aloud text on "> " lines.`
}

/** The recap at the end. */
export function recapRequest ({ title = '', log = [] } = {}) {
  return `The session "${title}" is over. Here is everything that came up, in order:
${log.map(e => `- [${e.kind}] ${e.title}${e.gist ? `: ${e.gist}` : ''}${e.note ? ` (Storyteller's note: ${e.note})` : ''}`).join('\n')}

Write the recap for the Chronicle History in Markdown: a few tight paragraphs of what happened, in order, with the names, the choices and what they cost; then "### Open threads" as a short list of what is unresolved. Only what is listed happened; things described but never used did not.`
}

// ------------------------------------------------------------------ reading replies

const branch = (b = {}, deep = true) => ({
  approach: str(b.approach, 200),
  type: str(b.type, 30).toLowerCase(),
  roll: str(b.roll, 160),
  success: { says: str(b.success?.says, 900), reveals: str(b.success?.reveals, 600), shift: str(b.success?.shift, 120) },
  failure: { says: str(b.failure?.says, 900), consequence: str(b.failure?.consequence, 600) },
  followUps: deep ? arr(b.followUps, 3).map(f => branch(f, false)).filter(f => f.approach) : []
})

export function normalizeOutline (o = {}) {
  const intro = o.intro ?? {}
  return {
    title: str(o.title, 160) || 'Tonight',
    premise: str(o.premise, 2000),
    intro: { readAloud: str(intro.readAloud, 5000), gmNotes: str(intro.gmNotes, 2000), hook: str(intro.hook, 400), firstChoices: strs(intro.firstChoices, 6, 400) },
    scenes: arr(o.scenes, 10).map((s, i) => ({ id: str(s?.id, 12) || `s${i + 1}`, title: str(s?.title, 160), place: str(s?.place, 160), goal: str(s?.goal, 400), stakes: str(s?.stakes, 400), whatHappens: str(s?.whatHappens, 1500), rolls: strs(s?.rolls, 6, 200), ifTheyFail: str(s?.ifTheyFail, 500), leadsTo: str(typeof s?.leadsTo === 'string' ? s.leadsTo : strs(s?.leadsTo).join(', '), 300) })).filter(s => s.title),
    places: arr(o.places, 12).map((p, i) => ({ id: slug(p?.name, i), name: str(p?.name, 160), kind: str(p?.kind, 80), oneLine: str(p?.oneLine, 300), mood: str(p?.mood, 120), feeding: str(p?.feeding, 300) })).filter(p => p.name),
    spcs: arr(o.spcs, 12).map((p, i) => ({ id: slug(p?.name, i), name: str(p?.name, 160), role: str(p?.role, 300), attitude: str(p?.attitude, 120), wants: str(p?.wants, 300), voice: str(p?.voice, 300), secret: str(p?.secret, 400), where: str(p?.where, 160) })).filter(p => p.name),
    missions: arr(o.missions, 6).map((m, i) => ({ id: slug(m?.title, i), title: str(m?.title, 160), giver: str(m?.giver, 160), pitch: str(m?.pitch, 800), objective: str(m?.objective, 400), complications: strs(m?.complications, 5, 300), reward: str(m?.reward, 300), ifIgnored: str(m?.ifIgnored, 300) })).filter(m => m.title),
    events: arr(o.events, 8).map((e, i) => ({ id: slug(e?.title, i), title: str(e?.title, 160), trigger: str(e?.trigger, 300), whatHappens: str(e?.whatHappens, 800), readAloud: str(e?.readAloud, 1500) })).filter(e => e.title),
    encounters: arr(o.encounters, 12).map((e, i) => ({ roll: Math.max(1, Math.min(10, Number(e?.roll) || i + 1)), title: str(e?.title, 160), where: str(e?.where, 160), whatHappens: str(e?.whatHappens, 600), pool: str(e?.pool, 160) })).filter(e => e.title).slice(0, 10)
  }
}

export function normalizePlace (p = {}) {
  return {
    name: str(p.name, 160),
    kind: str(p.kind, 80),
    readAloud: str(p.readAloud, 5000),
    short: str(p.short, 500),
    senses: { sight: str(p.senses?.sight, 400), sound: str(p.senses?.sound, 400), smell: str(p.senses?.smell, 400), blood: str(p.senses?.blood, 500) },
    whoIsHere: arr(p.whoIsHere, 6).map(w => ({ name: str(w?.name, 120), what: str(w?.what, 300), hook: str(w?.hook, 300) })).filter(w => w.name),
    details: arr(p.details, 8).map(d => ({ what: str(d?.what, 300), notice: str(d?.notice, 160) })).filter(d => d.what),
    feeding: { prey: str(p.feeding?.prey, 300), pool: str(p.feeding?.pool, 160), risk: str(p.feeding?.risk, 300) },
    masquerade: str(p.masquerade, 400),
    trouble: str(p.trouble, 500),
    exits: strs(p.exits, 6, 200),
    hooks: strs(p.hooks, 5, 300)
  }
}

export function normalizeDialogue (d = {}) {
  return {
    spc: str(d.spc, 160),
    attitude: str(d.attitude, 80),
    appearance: str(d.appearance, 1000),
    opening: str(d.opening, 1200),
    voice: str(d.voice, 400),
    wants: str(d.wants, 400),
    hides: str(d.hides, 400),
    leverage: str(d.leverage, 400),
    branches: arr(d.branches, 8).map(b => branch(b)).filter(b => b.approach),
    ifAttacked: str(d.ifAttacked, 500),
    exitLine: str(d.exitLine, 500),
    turns: arr(d.turns, 40).map(normalizeTurn)
  }
}

export function normalizeTurn (t = {}) {
  return { said: str(t.said, 600), result: str(t.result, 40), action: str(t.action, 600), says: str(t.says, 1200), reveals: str(t.reveals, 600), attitude: str(t.attitude, 80), roll: str(t.roll, 160), remember: str(t.remember, 300), branches: arr(t.branches, 5).map(b => branch(b, false)).filter(b => b.approach), at: Number(t.at) || 0 }
}

export function normalizeEncounter (e = {}) {
  return {
    title: str(e.title, 160),
    readAloud: str(e.readAloud, 4000),
    setup: str(e.setup, 1500),
    who: arr(e.who, 6).map(w => ({ name: str(w?.name, 120), what: str(w?.what, 300), wants: str(w?.wants, 300), pools: str(w?.pools, 300) })).filter(w => w.name),
    howItPlays: strs(e.howItPlays, 6, 400),
    rolls: arr(e.rolls, 6).map(r => ({ what: str(r?.what, 200), pool: str(r?.pool, 160), win: str(r?.win, 300), fail: str(r?.fail, 300) })).filter(r => r.what || r.pool),
    escalation: str(e.escalation, 600),
    outs: strs(e.outs, 5, 300),
    tieIn: str(e.tieIn, 500),
    aftermath: str(e.aftermath, 500)
  }
}

export function normalizeEvent (e = {}) {
  return {
    title: str(e.title, 160),
    readAloud: str(e.readAloud, 3000),
    whatChanged: str(e.whatChanged, 800),
    whoReacts: arr(e.whoReacts, 6).map(w => ({ name: str(w?.name, 120), how: str(w?.how, 300) })).filter(w => w.name),
    gmMoves: strs(e.gmMoves, 6, 300),
    ifIgnored: str(e.ifIgnored, 500)
  }
}

export function normalizeMission (m = {}) {
  return {
    title: str(m.title, 160),
    giver: str(m.giver, 160),
    pitch: str(m.pitch, 1500),
    objective: str(m.objective, 500),
    where: str(m.where, 200),
    steps: strs(m.steps, 6, 400),
    complications: strs(m.complications, 5, 400),
    twist: str(m.twist, 500),
    reward: str(m.reward, 400),
    failure: str(m.failure, 400),
    deadline: str(m.deadline, 160)
  }
}

export const NORMALIZE = { place: normalizePlace, dialogue: normalizeDialogue, encounter: normalizeEncounter, event: normalizeEvent, mission: normalizeMission }

/** A one-line gist of an entry, for "what has happened tonight". */
export function gistOf (kind, d = {}) {
  const cut = (s, n = 180) => { const t = str(s, 2000); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
  switch (kind) {
    case 'intro': return cut(d.hook || d.readAloud)
    case 'place': return cut(d.short || d.readAloud)
    case 'dialogue': return cut([d.attitude && `attitude ${d.attitude}`, ...(d.turns ?? []).slice(-2).map(t => `"${t.said}" → ${t.reveals || t.says}`)].filter(Boolean).join('; ') || d.opening)
    case 'encounter': return cut(d.setup || d.readAloud)
    case 'event': return cut(d.whatChanged || d.readAloud)
    case 'mission': return cut(`${d.giver ? `${d.giver}: ` : ''}${d.objective}`)
    case 'roll': case 'note': return cut(d.text)
    case 'beast': return cut(`${d.compulsion}: ${d.fit?.temptation || d.temptation}`)
    case 'ask': return cut(d.question)
    default: return ''
  }
}

// ------------------------------------------------------------------ the run

/** A new run (one session). */
export function newRun ({ focus = '', plan = '', pcIds = [], minutes = 240, prepId = '', startedAt = Date.now() } = {}) {
  return { id: uid(), startedAt, endedAt: 0, focus: str(focus, 600), plan: str(plan, 8000), pcIds: pcIds.map(String), minutes: Number(minutes) || 240, prepId: str(prepId, 40), outline: null, log: [], where: '', scene: '', met: [], done: {}, rolled: [], recap: '', journalId: '', pocket: [] }
}

export function normalizeRun (r = {}) {
  return {
    id: str(r.id, 20) || uid(),
    startedAt: Number(r.startedAt) || 0,
    endedAt: Number(r.endedAt) || 0,
    focus: str(r.focus, 600),
    plan: str(r.plan, 8000),
    pcIds: arr(r.pcIds, 12).map(String),
    minutes: Number(r.minutes) || 240,
    prepId: str(r.prepId, 40),
    outline: r.outline ? normalizeOutline(r.outline) : null,
    log: arr(r.log, LOG_MAX).map(e => ({ id: str(e?.id, 20) || uid(), kind: KINDS.includes(e?.kind) ? e.kind : 'note', at: Number(e?.at) || 0, title: str(e?.title, 200), gist: str(e?.gist, 400), note: str(e?.note, 1000), pinned: !!e?.pinned, data: e?.data && typeof e.data === 'object' ? e.data : {} })),
    where: str(r.where, 160),
    scene: str(r.scene, 20),
    met: arr(r.met, 30).map(m => ({ name: str(m?.name, 160), actorId: str(m?.actorId, 40) })).filter(m => m.name),
    done: r.done && typeof r.done === 'object' ? r.done : {},
    rolled: arr(r.rolled, 20).map(Number).filter(Boolean),
    recap: str(r.recap, 20000),
    journalId: str(r.journalId, 40),
    pocket: arr(r.pocket, 8).map(normalizePocketName).filter(n => n.name)
  }
}

/** Put an entry on the log (newest last). Returns it. */
export function addEntry (run, kind, title, data = {}, { at = Date.now() } = {}) {
  const e = { id: uid(), kind, at, title: str(title, 200), gist: gistOf(kind, data), note: '', pinned: false, data }
  run.log = [...run.log, e].slice(-LOG_MAX)
  return e
}

/** Someone met tonight, once. */
export function meet (run, name, actorId = '') {
  const n = str(name, 160)
  if (!n || run.met.some(m => m.name.toLowerCase() === n.toLowerCase())) return
  run.met = [...run.met, { name: n, actorId: str(actorId, 40) }]
}

/** Roll on the encounter table: an unrolled row if any is left (rows already used are skipped). `rnd` for tests. */
export function rollEncounter (run, rnd = Math.random) {
  const rows = run.outline?.encounters ?? []
  if (!rows.length) return null
  const fresh = rows.filter(r => !run.rolled.includes(r.roll))
  const pool = fresh.length ? fresh : rows
  const d10 = Math.floor(rnd() * 10) + 1
  const exact = pool.find(r => r.roll === d10)
  const row = exact ?? pool[Math.floor(rnd() * pool.length)]
  run.rolled = [...new Set([...run.rolled, row.roll])]
  return { d10, row }
}

/** Find an outline entry by name (case and punctuation ignored). */
export function findIn (list = [], name = '') {
  const k = String(name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  if (!k) return null
  const n = x => String(x?.name ?? x?.title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return list.find(x => n(x) === k) ?? list.find(x => n(x).startsWith(k) || k.startsWith(n(x))) ?? list.find(x => n(x).includes(k)) ?? null
}

/** The read-aloud text of an entry, for Post to chat. */
export function readAloudOf (entry) {
  const d = entry?.data ?? {}
  switch (entry?.kind) {
    case 'intro': return d.readAloud
    case 'place': return d.readAloud
    case 'dialogue': return [d.appearance, d.opening && `"${d.opening}"`].filter(Boolean).join('\n\n')
    case 'encounter': return d.readAloud
    case 'event': return d.readAloud
    case 'mission': return d.pitch
    default: return ''
  }
}

/** Minutes since the run started. */
export const elapsed = (run, now = Date.now()) => (run?.startedAt ? Math.max(0, Math.round((now - run.startedAt) / 60000)) : 0)

/**
 * Turn the Markdown-ish text that sometimes wraps a JSON reply into the object, or null.
 * `extract` is the Forge's extractJson when given (it copes with more).
 */
export function readJson (text, extract = null) {
  if (extract) { try { const o = extract(text); if (o && typeof o === 'object') return o } catch { /* fall through */ } }
  const t = String(text ?? '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim()
  try { return JSON.parse(t) } catch { /* try the outermost braces */ }
  const a = t.indexOf('{')
  const b = t.lastIndexOf('}')
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)) } catch { return null } }
  return null
}

// ------------------------------------------------------------------ quiet table

/**
 * The suite's automatic player-facing chatter that the Quiet table switch turns off: [module, setting, quiet value, label].
 * Only things that text, post or message the players on their own. Money (bills, takings) is left alone.
 */
export const QUIET = [
  ['vtm-chronicle-phone-jobs', 'textOffers', false, 'Dead Drop: SPCs text their job offers'],
  ['vtm-chronicle-phone-jobs', 'crewChat', false, 'Dead Drop: crew group chats'],
  ['vtm-chronicle-phone-feed', 'cityPulse', 'off', 'Twitter: the city posts on its own'],
  ['vtm-chronicle-phone-feed', 'fanComments', false, 'Twitter: fan comments'],
  ['vtm-chronicle-phone-feed', 'aiFans', false, 'Twitter: AI fan comments'],
  ['vtm-chronicle-phone-feed', 'brandDeals', false, 'Twitter: brand deal DMs'],
  ['vtm-chronicle-phone-feed', 'autoExposure', false, 'Twitter: strangers post exposure'],
  ['vtm-chronicle-phone-feed', 'npcReactions', false, 'Twitter: SPCs react to posts'],
  ['vtm-chronicle-phone-feed', 'npcReplies', false, 'Twitter: SPCs answer replies'],
  ['vtm-chronicle-phone-feed', 'hunters', false, 'Twitter: hunter accounts'],
  ['vtm-chronicle-phone-dating', 'aiReplies', 'draft', 'Tinder: matches reply on their own (kept as drafts)']
]

/**
 * What to change to go quiet, from the current values: [{ module, key, from, to, label }], skipping settings that
 * are missing (`has` false) or already quiet. 'draft' for aiReplies only replaces 'auto'.
 */
export function quietPlan (get, has = () => true) {
  const out = []
  for (const [module, key, to, label] of QUIET) {
    if (!has(module, key)) continue
    const from = get(module, key)
    if (from === to) continue
    if (key === 'aiReplies' && from !== 'auto') continue
    out.push({ module, key, from, to, label })
  }
  return out
}


// ------------------------------------------------------------------ 1.1.0: rolls, the Beast, the night clock, people, the name pocket

const ATTRIBUTES = { strength: ['str'], dexterity: ['dex'], stamina: ['sta', 'stam'], charisma: ['cha', 'char'], manipulation: ['man', 'manip'], composure: ['com', 'comp'], intelligence: ['int', 'intel'], wits: ['wit', 'wits'], resolve: ['res'] }
const SKILLS = {
  athletics: [], brawl: [], craft: ['crafts'], drive: ['driving'], firearms: [], larceny: [], melee: [], stealth: [], survival: [],
  animalken: ['animal ken'], etiquette: [], insight: [], intimidation: [], leadership: [], performance: [], persuasion: [], streetwise: [], subterfuge: [],
  academics: [], awareness: [], finance: [], investigation: [], medicine: [], occult: [], politics: [], science: [], technology: ['tech']
}
const DISCIPLINES = { animalism: [], auspex: [], celerity: [], dominate: [], fortitude: [], obfuscate: [], potence: [], presence: [], protean: [], 'blood sorcery': ['bloodsorcery', 'sorcery', 'thaumaturgy'], oblivion: [], 'thin-blood alchemy': ['alchemy', 'thinbloodalchemy'] }
const WORD = {}
for (const [k, al] of Object.entries(ATTRIBUTES)) for (const w of [k, ...al]) WORD[w] = { path: `attributes.${k}`, label: k[0].toUpperCase() + k.slice(1) }
for (const [k, al] of Object.entries(SKILLS)) for (const w of [k, ...al]) WORD[w] = { path: `skills.${k}`, label: (al.find(a => a.includes(' ')) ?? k).replace(/\b\w/g, c => c.toUpperCase()) }
const DISC_KEY = { 'blood sorcery': 'sorcery', 'thin-blood alchemy': 'alchemy' } // wod5e's own keys
for (const [k, al] of Object.entries(DISCIPLINES)) for (const w of [k, ...al]) WORD[w] = { path: `disciplines.${DISC_KEY[k] ?? k}`, label: k.replace(/\b\w/g, c => c.toUpperCase()) }

/**
 * Read a dice pool the way the model writes them: "Wits + Awareness 3", "Dex + Firearms vs 4", "Cha + Dominate (Difficulty 2)",
 * "Resolve + Composure". Returns { label, paths: ['attributes.wits', 'skills.awareness'], difficulty } or null when no trait is known.
 */
export function parsePool (text = '') {
  const t = String(text ?? '').toLowerCase().split(/[:;,(]|\bto\b|\bfor\b/)[0] ?? ''
  const head = String(text ?? '').toLowerCase()
  const diff = Number((head.match(/(?:difficulty|diff\.?|dc|vs\.?|versus)\s*(\d{1,2})/) ?? head.match(/\+\s*[a-z][a-z .-]*?\s(\d{1,2})\b/) ?? [])[1]) || 0
  const parts = t.split('+').map(x => x.replace(/\d+/g, '').replace(/\b(?:difficulty|diff|vs|versus|dc)\b\.?/g, '').trim()).filter(Boolean)
  if (parts.length < 1 || parts.length > 3) return null
  const found = []
  for (const part of parts) {
    const w = WORD[part] ?? WORD[part.replace(/\s+/g, '')] ?? WORD[part.split(' ')[0]]
    if (!w) return null
    found.push(w)
  }
  if (!found.length) return null
  return { label: found.map(f => f.label).join(' + '), paths: found.map(f => f.path), difficulty: Math.min(10, diff) }
}

/** A read roll as one of the result words the dialogue box uses. */
export function rollResult (r = {}) {
  if (r.messy) return 'messy critical'
  if (r.critical) return 'critical'
  if (r.bestial) return 'bestial failure'
  return r.passed ? 'success' : 'failure'
}

/** Clan compulsions in a few words of our own (V5), and the general ones for the clanless. */
export const COMPULSIONS = {
  brujah: ['Rebellion', 'they must push against whoever holds authority in the room, or the next order they are given'],
  gangrel: ['Feral Impulses', 'speech fails them and the animal takes over: growling, territory, fight-or-flee'],
  malkavian: ['Delusion', 'a vision or a false certainty bends what they see; they act on it'],
  nosferatu: ['Cryptophilia', 'they have to have the secret in the room, whatever it costs'],
  toreador: ['Obsession', 'one beautiful thing (a face, a song, a piece of light) holds them; everything else is a chore'],
  tremere: ['Perfectionism', 'nothing less than flawless will do; any slip means doing it again'],
  ventrue: ['Arrogance', 'they must be obeyed; someone in the scene has to bow to them'],
  'banu haqim': ['Judgment', 'someone here has done wrong and must pay, in blood'],
  hecata: ['Morbidity', 'death calls: they must find out how something died or is dying'],
  lasombra: ['Ruthlessness', 'the next failure means they cut someone loose; only winning matters'],
  ministry: ['Transgression', 'they must tempt someone into breaking their own rule'],
  ravnos: ['Tempting Fate', 'the riskiest way is the only way; they raise the stakes'],
  salubri: ['Affective Empathy', 'someone\'s pain becomes theirs; they cannot walk away from it'],
  tzimisce: ['Covetousness', 'something or someone here must become theirs'],
  hunger: ['Hunger', 'the Beast wants blood now, and the nearest vessel looks very good'],
  dominance: ['Dominance', 'they must win this, show who is stronger, here and now'],
  harm: ['Harm', 'the Beast wants to hurt something, anything, before the scene ends'],
  paranoia: ['Paranoia', 'everyone is a threat; they trust no one in the scene']
}
const clanKey = clan => { const c = String(clan ?? '').toLowerCase(); return Object.keys(COMPULSIONS).find(k => c.includes(k)) ?? (/setite|ministry/.test(c) ? 'ministry' : /assamite/.test(c) ? 'banu haqim' : /giovanni/.test(c) ? 'hecata' : '') }

/**
 * The GM-only Beast watch line for a player character: trigger is 'hunger' (Hunger reached 4+), 'messy' or 'bestial'.
 * Returns { name, trigger, compulsion, what, temptation } (no model call).
 */
export function beastNote (state = {}, trigger = 'hunger') {
  const key = trigger === 'hunger' ? 'hunger' : clanKey(state.clan) || (trigger === 'bestial' ? 'harm' : 'dominance')
  const [compulsion, what] = COMPULSIONS[key]
  const temptation = trigger === 'hunger'
    ? `Hunger ${state.hunger}: every heartbeat in the scene is loud. Put a vessel within reach (a cut, a flirt, a drunk alone) and let them choose.`
    : trigger === 'messy'
      ? 'They win, but the Beast picks how: the win is louder, bloodier or crueler than they meant, or the Compulsion takes the scene.'
      : 'They fail, and the Beast takes the wheel: the Compulsion, or the failure lands hard on someone they care about.'
  return { name: str(state.name, 160), actorId: str(state.id, 40), trigger, compulsion, what, temptation, hunger: Number(state.hunger) || 0 }
}

const BEAST_SHAPE = `{
  "howItShows": "1-2 sentences: how the Compulsion shows in this scene, right now, for this character",
  "temptation": "the specific temptation in front of them here (a person, an object, a line someone says)",
  "readAloud": "1-2 sentences you can read to that player alone: what their Beast notices",
  "resist": "what it costs to resist (a Willpower test with its pool, or a Rouse, or a Stain) and what happens if they do",
  "giveIn": "what happens if they give in, and the fallout for the scene"
}`

export function beastRequest ({ table = '', story = '', note = {}, where = '' } = {}) {
  return `${table}\n\n${story}\n\nTHE STORYTELLER\nBeast watch for ${note.name}: ${note.trigger === 'hunger' ? `Hunger just reached ${note.hunger}` : note.trigger === 'messy' ? 'a messy critical' : 'a bestial failure'}${where ? ` at ${where}` : ''}. The Compulsion that fits: ${note.compulsion} (${note.what}).\n\nMake it fit this exact scene, for the Storyteller's eyes, as JSON in exactly this shape:\n${BEAST_SHAPE}\n\nUse the people and things already in the scene. Personal horror, not spectacle.`
}

export function normalizeBeast (b = {}) {
  return { howItShows: str(b.howItShows, 600), temptation: str(b.temptation, 500), readAloud: str(b.readAloud, 800), resist: str(b.resist, 500), giveIn: str(b.giveIn, 500) }
}

/**
 * The night clock. `now` is the in-game Date (or null when there is no calendar), dawnHour 6 (the chronicle's sun-up).
 * Returns { toDawn: minutes or null, dawnText, sceneNo, scenes, done, elapsed, minutes, pace: 'behind'|'ahead'|'on', pct }.
 */
export function nightClock ({ now = null, elapsedMin = 0, minutes = 240, scenes = [], done = {}, current = '', dawnHour = 6 } = {}) {
  let toDawn = null
  if (now instanceof Date && !Number.isNaN(now.getTime())) {
    const dawn = new Date(now)
    dawn.setHours(dawnHour, 0, 0, 0)
    if (dawn <= now) dawn.setDate(dawn.getDate() + 1)
    toDawn = Math.round((dawn - now) / 60000)
  }
  const hm = m => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`)
  const total = scenes.length
  const doneN = scenes.filter(s => done[`scene:${s.id}`]).length
  const idx = scenes.findIndex(s => s.id === current)
  const sceneNo = idx >= 0 ? idx + 1 : Math.min(total, doneN + 1)
  const pct = Math.min(1, elapsedMin / (Number(minutes) || 240))
  const progress = total ? doneN / total : pct
  const pace = !total || elapsedMin < 20 ? 'on' : pct - progress > 0.2 ? 'behind' : progress - pct > 0.2 ? 'ahead' : 'on'
  return { toDawn, dawnText: toDawn == null ? '' : hm(toDawn), sceneNo, scenes: total, done: doneN, elapsed: hm(elapsedMin), planned: hm(Number(minutes) || 240), pace, pct }
}

/** Someone the players have met, as remembered across sessions. */
export function normalizePerson (p = {}) {
  return {
    name: str(p.name, 160),
    actorId: str(p.actorId, 40),
    attitude: str(p.attitude, 80),
    voice: str(p.voice, 400),
    wants: str(p.wants, 400),
    hides: str(p.hides, 400),
    leverage: str(p.leverage, 400),
    lastSaid: str(p.lastSaid, 600),
    remembers: str(p.remembers, 2000),
    sessions: arr(p.sessions, 12).map(x => str(x, 160)).filter(Boolean),
    at: Number(p.at) || 0
  }
}
export const personKey = (name = '', actorId = '') => (actorId ? `a:${actorId}` : `n:${String(name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`)

/** Fold a dialogue (and its newest turn) into what a person remembers. */
export function rememberFrom (person = {}, d = {}, { session = '', turn = null, at = Date.now() } = {}) {
  const p = normalizePerson({ ...person, name: person.name || d.spc })
  for (const k of ['voice', 'wants', 'hides', 'leverage', 'attitude']) if (d[k]) p[k] = str(d[k], 400)
  if (turn?.attitude) p.attitude = str(turn.attitude, 80)
  p.lastSaid = str(turn?.says || d.opening || p.lastSaid, 600)
  if (turn?.remember) {
    const line = `- ${session ? `(${session}) ` : ''}${str(turn.remember, 300)}`
    if (!p.remembers.includes(str(turn.remember, 300))) p.remembers = [p.remembers, line].filter(Boolean).join('\n').split('\n').slice(-12).join('\n').slice(-2000)
  }
  if (session && !p.sessions.includes(session)) p.sessions = [...p.sessions, session].slice(-12)
  if (d.actorId) p.actorId = str(d.actorId, 40)
  p.at = at
  return p
}

/** What an SPC remembers, for their dialogue request. */
export function memoryBlock (p = null) {
  if (!p || !(p.remembers || p.lastSaid || p.sessions?.length)) return ''
  return `WHAT ${String(p.name).toUpperCase()} REMEMBERS FROM EARLIER (keep it consistent; they bring it up when it matters)\n${[
    p.sessions?.length && `Met in: ${p.sessions.join(', ')}`,
    p.attitude && `Last attitude: ${p.attitude}`,
    p.lastSaid && `The last thing they said: "${p.lastSaid}"`,
    p.remembers
  ].filter(Boolean).join('\n')}`
}

/** A name in the pocket. */
export function normalizePocketName (n = {}) {
  return { name: str(n.name, 120), page: str(n.page, 80), button: str(n.button, 20), role: str(n.role, 20), vibe: str(n.vibe, 160), who: str(n.who, 300) }
}

export function pocketRequest ({ city = 'Las Vegas', count = 5, avoid = [] } = {}) {
  return `THE STORYTELLER\nGive me ${count} ready names for people the players might meet tonight in ${city} (staff, marks, cops, hustlers, Kindred, ghouls), realistic and mixed in heritage the way the city is. Not any of: ${avoid.join(', ') || 'none'}.\n\nJSON in exactly this shape:\n{ "names": [ { "name": "first and last", "vibe": "a few words: who they could be" } ] }`
}
