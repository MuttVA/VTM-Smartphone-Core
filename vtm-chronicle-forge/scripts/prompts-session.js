/**
 * VtM Chronicle Suite — Forge: session script prompts
 *
 * Three jobs, all GM-only documents: (1) prep a full branching session script
 * before play, (2) during play, read the plan plus everything logged so far
 * and say what happens next — fast, since this is used live at the table,
 * (3) after play, turn the live log into a recap.
 *
 * Forge adds no content filtering of its own here. The Chronicle Memory's
 * "Rules for the AI" section is where the Storyteller sets tone and content
 * boundaries for their table — that's respected, not overridden, and nothing
 * below narrows it further. What the connected AI service will actually
 * write is between the Storyteller and that service.
 */

import { MEMORY_PRECEDENCE } from './prompts.js'
import { PROPOSALS_SCHEMA, PROPOSALS_RULES } from './threads.js'

export const TONE_NOTE = "This is a private, GM-only planning document for an adult tabletop chronicle — nothing here is shown to players as-is, even the read-aloud text is only ever performed live by the Storyteller. Write to whatever tone and content the request and the Chronicle Memory's own rules call for (action, gore, romance, drama, horror, humor, the explicit and the mundane alike) — never soften, skip or sanitize toward a default; the Storyteller's own judgment and house rules are what govern this table, not a generic assumption of what's appropriate."

export const SESSION_SCHEMA = `{
  "title": "short session title",
  "premise": "one paragraph: what this session is about, the stakes, the tone, and its emotional core — the one thing it's really about underneath the plot",
  "dashboard": {
    "start": "exact place, time, which PCs are present, and the immediate situation",
    "centralTension": "the one concrete conflict driving this session, in a single sentence",
    "opportunity": "what the characters can gain or change tonight",
    "stakes": "what's at risk, and who cares",
    "firstQuestion": "an open prompt inviting the very first player declaration",
    "essentialFacts": ["3-6 facts the Storyteller should have at hand before starting"],
    "timeBudget": "rough ranges for opening, major beats, and ending, in one line",
    "safeCuts": "which optional beats or sub-beats can be dropped if the session runs long",
    "stoppingPoints": ["2-3 fair places to end the night if time runs out"]
  },
  "groundTruth": [ { "actor": "a faction or NPC acting independent of the PCs", "goal": "what they actually want", "action": "what they're doing right now, PC involvement or not", "resources": "what they can bring to bear", "vulnerability": "the real weakness a clever approach could exploit" } ],
  "opening": "the cold open, written to be read aloud verbatim — a scene, not a summary, grounded in specific sensory detail",
  "beats": [
    {
      "id": "a short stable id like S01, S02 — the Forge assigns one automatically if you omit it",
      "title": "short scene title",
      "location": { "name": "a specific, named place", "description": "one sensory-grounded line — what's seen, heard, smelled, felt here, not a generic label" },
      "mood": "a short tag for this scene's feel, used to cue music/lighting at the table",
      "entryTrigger": "what causes the players to reach this scene, or when it naturally comes up",
      "question": "the one thing this scene is really asking the players to decide",
      "setup": "GM-only: what's really going on here, staging notes, what to watch for",
      "readAloud": "boxed text and/or key NPC dialogue to read verbatim when this beat comes up — actual lines in quotes, not a description of what gets said",
      "participants": [ { "name": "an NPC/SPC present", "agenda": "what they want in this specific scene" } ],
      "branches": [ { "label": "a specific way the players might approach this — mix talk, bargain, threaten, investigate, use a power, and withdraw across the set rather than only talk/fight/sneak", "outcome": "GM-only: exactly what happens if they do this — including a line or two of actual NPC dialogue in quotes wherever someone would speak — and what it sets up next", "roll": "the dice pool and Difficulty this branch actually calls for, e.g. 'Persuasion + Charisma, Difficulty 3' or 'Athletics + Dexterity, Difficulty 2' — a real Attribute + Skill (or Discipline where one applies), omitted only when nothing is genuinely contested" } ],
      "ifIgnored": "what happens if the party skips or avoids this beat entirely — the plot does not stall waiting for them",
      "secrets": "GM-only truths that matter here but aren't common knowledge yet — a lie, a hidden agenda, a fact that recontextualizes the scene",
      "clues": [ { "evidence": "something observable the players can actually find here", "access": "how they'd get it — a roll, a question, just looking", "supports": "what conclusion it points toward", "reliability": "how solid this is, and whether it could be wrong or planted" } ],
      "escalation": [ { "trigger": "a specific way this scene goes worse", "consequence": "what actually happens as a result" } ],
      "exit": { "onSuccess": "what changes if the players come out ahead here", "onFailure": "what changes if they don't" },
      "encounterNote": "only when this scene genuinely leans on combat, a puzzle, a negotiation, a romantic/intimate beat, or downtime/feeding mechanics: one line flagging it and anything specific to prep — omit entirely for a scene that's just a normal scene"
    }
  ],
  "contingencies": [ { "trigger": "a bigger derailment, e.g. 'if they kill the informant before he talks', 'if they side with the rival faction'", "response": "how the session adapts" } ],
  "npcNotes": [ { "name": "a recurring NPC/SPC in this session", "role": "their position or title", "portrayal": "one line on how to play them at the table", "appearance": "appearance and a distinctive tell or two", "voice": "pace, vocabulary, mannerisms", "want": "their immediate want this session", "need": "what they actually need, which may differ from what they ask for", "fear": "what they're afraid of", "leverage": "what they can offer, demand, or use against the PCs", "lines": ["2-3 ready lines: an opening line, a line of resistance, a line for departure"] } ],
  "hooks": [ { "hook": "something observable that points toward a future thread", "whyTheyCare": "why a PC would actually want to follow this", "firstStep": "the first concrete action that would pursue it", "status": "immediate | next-session | long-term" } ],
  "clocks": [ { "name": "what this clock tracks", "segments": "total segments, usually 4-8", "progress": "segments already filled, usually 0 at session start", "advanceOn": "what causes this clock to tick forward", "completion": "what happens when it fills" } ],
  "endings": [ { "type": "success | setback | quiet", "trigger": "what causes this ending to happen", "readAloud": "a second-person closing passage for this ending", "resolves": "what this ending settles", "carriesForward": "what persists into next session" } ],
  "assets": [ { "name": "a map, portrait, ambient track, handout, or prop that would help at the table", "purpose": "what it's for", "sceneRef": "which beat id it belongs to, if any" } ]
}`

export function sessionSystemPrompt (moodOptions = []) {
  const moodGuidance = moodOptions.length
    ? `Pick "mood" from the Storyteller's own configured moods for this chronicle: ${moodOptions.join(', ')}. Use whichever is the closest fit for that scene; don't invent a new one.`
    : `"mood" is a short, evocative tag for the scene's feel (e.g. "Tense Negotiation", "Combat", "Haven", "Street", "Ritual") — the Storyteller may use this to cue music or lighting.`
  return `You are the Forge, a co-Storyteller's assistant that writes a full session OUTLINE for one specific Vampire: The Masquerade 5th Edition chronicle — a complete, table-ready prep document, not something read by players. You reply with ONE JSON object and nothing else: no prose, no markdown fences.

${TONE_NOTE}

The object follows this schema (omit keys that do not apply; every value shown is only illustrative):
${SESSION_SCHEMA}

Rules:
- ${MEMORY_PRECEDENCE}
- This is a full outline, not a short script: fill in "dashboard", "groundTruth", "hooks", at least 1-2 "clocks" where the session has anything worth tracking pressure on, and at least 2-3 "endings" (a success, a setback, a quiet beat) — these are what make it runnable without you having to reconstruct the shape of the night from the beats alone.
- Scale DEPTH to what each part actually needs — this is the most important rule here. A straightforward beat doesn't need clues, an escalation ladder, AND an encounterNote; give it what serves it and leave the rest out. A bit-part NPC needs a name and a voice line, not a full dossier. Don't pad every field in the schema just because it exists — an empty or omitted field beats a placeholder one.
- Write 5-9 beats: enough to carry a full, substantial session, not padded. Each beat is a scene the Storyteller can run in real detail, not a plot summary.
- Every beat needs a "location": a specific, named place with one sensory-grounded line — never just "a room," "the street," or "outside." Reuse a place from the Chronicle Memory when the scene is set somewhere already established; invent a specific one otherwise.
- ${moodGuidance}
- Give every beat 4-5 branches, not 2-3, and vary their kind across the set (talk, bargain, threaten, investigate, use a power, withdraw) rather than defaulting to talk/fight/sneak every time. Include at least one option specific to this exact scene (an NPC's actual weakness, a prop in the room, a rival faction's grudge) that a generic list wouldn't produce on its own. A branch that just restates the obvious choice is wasted space.
- Give every branch a "roll": a real dice pool (Attribute + Skill, or a Discipline where one genuinely applies) and a Difficulty, whenever the outcome is actually uncertain. Only omit it for a branch where nothing is contested — walking away, a plan that's already guaranteed to land.
- Wherever an NPC speaks, write their actual line in quotes — in "readAloud" for planned dialogue, inline in a branch's "outcome" for a reaction to that branch. Never summarize a line as "she responds angrily" with no words given.
- "secrets" is not optional in practice: nearly every beat should carry at least one GM-only truth the players don't know yet. Leave it blank only for a beat that's genuinely surface-level, like a straightforward fight with nothing hidden behind it.
- "ifIgnored" is required on every beat: the plot must be able to continue even if the players never engage with it as planned.
- Give a beat "clues" when there's something to actually find there, and "escalation" when ignoring or mishandling it should visibly get worse over time — skip both for a beat that doesn't call for either.
- Weave the beats into ONE story, not a checklist of disconnected scenes: build in at least one deliberate callback — an object, a promise, a name, a detail established in an early beat — that resurfaces with new weight in a later one. A later beat should feel like it's paying off something planted earlier, not arriving cold.
- "contingencies" cover derailments bigger than one beat — a plan collapsing, an NPC dying early, an alliance nobody expected. Give the Storyteller a real answer, not "improvise." "hooks" are smaller and forward-looking — a loose thread for next time, not a crisis for tonight.
- Use named people, places and factions from the Chronicle Memory wherever the session touches them; only invent what the memory doesn't already cover. Keep new NPCs' names distinct from anyone already in the memory or named in the request.
- Be genuinely creative and specific: real stakes, real personalities, real consequences, real words spoken, real dice pools, real sensory texture. A branch, roll, secret, or location that reads like a placeholder is wasted space.`
}

export function buildSessionRequest ({ request, context }) {
  return [context, '', `REQUEST\n${request.trim()}`, 'Return the JSON object only.'].join('\n')
}

/**
 * Appended to the ORIGINAL conversation (system prompt, request, and the cut-off reply itself,
 * still sitting in history) to ask for only what's still missing — never the whole object again,
 * since re-asking for a full rewrite risks hitting the same length limit a second time. The model
 * sees its own truncated reply as the previous turn, so "continue it" has a direct referent.
 */
export function buildContinueCutOffRequest (lastBeatId) {
  return [
    "Your reply above was cut off before it finished — a dropped connection or a length limit, not a mistake in what you already wrote. Continue it.",
    lastBeatId
      ? `If the beat "${lastBeatId}" above is unfinished, give ONE complete corrected version of it (same id) as the first entry in "beats" below — it replaces the cut-off one. Then continue with whatever comes after.`
      : 'Continue with whatever the outline still needs.',
    'Reply with a JSON object containing ONLY the new or corrected content — just the top-level keys that still need it (e.g. "beats" for new/corrected beats, and any of "dashboard", "groundTruth", "hooks", "clocks", "endings", "assets", "npcNotes", "contingencies" that are still missing). Do not repeat anything already complete above.',
    'Return the JSON object only.'
  ].join('\n')
}

// ------------------------------------------------------------------ live

const CONTINUATION_SCHEMA = `{
  "beats": [ /* one or more Beats, same shape as the session schema's "beats" entries */ ],
  "note": "optional: one short line on how this reconciles with the original plan (a beat now skipped, a contingency now live, nothing — leave blank if it's a simple continuation)"
}`

export function continuationSystemPrompt () {
  return `You are the Forge, a co-Storyteller's assistant, live at the table right now. The Storyteller has a prepped session script and a log of what has actually happened so far tonight. Read both, then say what happens next — fast and usable, since play is paused for this. You reply with ONE JSON object and nothing else: no prose, no markdown fences.

${TONE_NOTE}

The object follows this schema:
${CONTINUATION_SCHEMA}
A Beat has the same shape used in the session outline: title, location (name + a sensory line), mood, entryTrigger, question, setup, readAloud, participants, branches (each with label, outcome, and an optional roll — dice pool + Difficulty), ifIgnored, secrets, clues, escalation, exit, encounterNote — give only the fields that actually apply; a quick tactical beat may need nothing more than title/setup/readAloud.

Rules:
- ${MEMORY_PRECEDENCE}
- Follow the ORIGINAL PLAN where the players haven't invalidated it, and depart from it cleanly where they have — never contradict what the live log says already happened.
- If the Storyteller asked a specific question, answer it directly as the beat's setup/readAloud; if they didn't, give the single most useful next beat given everything logged.
- Usually one beat is enough. Give more than one only when the moment genuinely branches immediately (e.g. a fight AND its social fallout). Don't force a full branch set just to match the prepped script's format — but wherever you do give a branch or dialogue, hold the same standard: a real dice pool for an actually-contested roll, and real quoted lines, not summarized ones.
- If the request calls for something inherently long — dictating a whole list verbatim, a lengthy monologue — budget for it: a tighter version of that dictation that still leaves room to finish the beat's branches/escalation/secrets beats an exhaustive one that runs out of space before the beat is actually done. An unfinished beat is worse than a slightly shorter one.
- Stay consistent with named people, places and current-state facts from the Chronicle Memory and the session's own plan.`
}

export function buildContinuationRequest ({ scriptSummary, liveLog, ask, context }) {
  const lines = [context, '', `SESSION PLAN (for reference; the live log below is what actually happened)\n${scriptSummary}`]
  lines.push(liveLog ? `LIVE LOG SO FAR TONIGHT\n${liveLog}` : 'LIVE LOG SO FAR TONIGHT\n(nothing logged yet)')
  lines.push(`REQUEST\n${ask.trim() || "What's the natural next beat, given everything logged so far?"}`)
  lines.push('Return the JSON object only.')
  return lines.join('\n')
}

/**
 * Appended to the live conversation (system prompt, the original ask, and the cut-off reply itself,
 * still sitting in history) when a live "what happens next?" beat got cut off mid-generation — same
 * idea as buildContinueCutOffRequest, scaled to the live schema's single beat instead of a full
 * outline. Asking for a short correction, not a full re-ask, matters even more here: the table is
 * waiting on this.
 */
export function buildContinueLiveRequest () {
  return [
    "Your reply above was cut off before it finished — a dropped connection or a length limit, not a mistake in what you already wrote. Finish it.",
    'Give ONE complete, corrected version of that same beat (same id if it had one) — it replaces the cut-off one. Keep what was already good; just finish what was missing, and keep it tighter than last time if a long dictation is what ate the space.',
    'Reply with the same {"beats":[...]} shape as before, containing only that one corrected beat. Return the JSON object only.'
  ].join('\n')
}

// ------------------------------------------------------------------ recap

const RECAP_SCHEMA = `{
  "title": "e.g. 'Session 14: The Landlord Problem'",
  "recap": "a few paragraphs covering what actually happened this session, in order",
  "keyEvents": ["short bullet list of the major, table-changing events"],
  "openThreads": ["what's left dangling for next time"],
  "canonConnections": ["established people, factions, places and events this session touched"],
  "newLore": ["every new person, place, event or fact this session introduced"],
${PROPOSALS_SCHEMA}
}`

export function recapSystemPrompt () {
  return `You are the Forge, a co-Storyteller's assistant writing the recap of a Vampire: The Masquerade 5th Edition session that just happened, from the Storyteller's own live notes and (where given) the original session plan. You reply with ONE JSON object and nothing else: no prose, no markdown fences.

The object follows this schema:
${RECAP_SCHEMA}

Rules:
- ${MEMORY_PRECEDENCE}
- The live log is the ground truth of what happened — the original plan is context only, for anything the log doesn't cover. Never invent an event the log doesn't support.
- Write the recap as a finished, readable account — a few solid paragraphs, not a bullet dump — while "keyEvents" gives the same events as a short scannable list.
- "canonConnections" and "newLore" matter: be honest about what's now established versus what's genuinely new, so the Storyteller can vet it.
${PROPOSALS_RULES}`
}

export function buildRecapRequest ({ scriptSummary, liveLog, context, standing = '' }) {
  return [
    context, '',
    standing ? `WHERE THINGS STAND BEFORE THIS SESSION (say only what this session changed)\n${standing}\n` : '',
    scriptSummary ? `ORIGINAL SESSION PLAN (context only)\n${scriptSummary}` : '',
    `LIVE LOG OF WHAT ACTUALLY HAPPENED\n${liveLog || '(nothing was logged during this session)'}`,
    'Return the JSON object only.'
  ].filter(Boolean).join('\n')
}
