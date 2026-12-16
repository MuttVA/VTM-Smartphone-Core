/**
 * VtM Chronicle Suite — Co-Storyteller: craft playbooks (1.9.0)
 *
 * Poorly, after Vesper's Salem's Trials plan came out in writers'-room shorthand: "is she going to be this stupid on
 * EVERY little thing? Can we not teach her how to handle session prep/character/worldbuilding?" Patching one symptom
 * at a time wasn't enough, so each kind of work gets a playbook: what a Storyteller needs from it, in what order, and
 * the checks before answering. The message (and the last two the Storyteller sent, for follow-ups like "redo it")
 * picks at most two playbooks, which go with that message only, so they cost little.
 *
 * Pure (no Foundry calls), checked in Node.
 */

export const PLAYBOOKS = {
  session: {
    label: 'Session prep',
    words: /\b(?:session|prep|outline|scene list|tonight'?s (game|plan)|run sheet|arc|episode|story ?line|plan (the|for|out)|next game|plot)(?:e?s)?\b/i,
    text: `PLAYBOOK: SESSION PREP (the Storyteller will run this at a live table)
Give them a tool, not a story. Lay it out in this order:
1. Where things stand: two or three lines on what happened last and where each player character is now (from the record).
2. The situation: who wants what tonight, and what happens if the players do nothing (the clock).
3. Scenes as situations, not a script. For each: where, who is there and what they want, what the players can find out, how it can go (two or three likely player choices and what each leads to), and the rolls that matter (pool and Difficulty).
4. People: every SPC who appears gets one line the first time: who they are, what they want tonight, how they talk.
5. Loose ends and secrets: what is true but hidden, and how the players could learn it.
Rules: never decide what the player characters do or feel. Every name is explained the first time. Give every challenge a success and a failure that both move the story. Mark what you invented as a suggestion. Keep the Storyteller's established facts exactly.
Check before you answer: could the Storyteller run this cold, with no other notes?`
  },
  character: {
    label: 'Characters (SPCs)',
    words: /\b(?:spc|npc|character|sire|childe|ghoul|retainer|contact|villain|antagonist|rival|who is|personality|backstory|profile|motivation)(?:e?s)?\b/i,
    text: `PLAYBOOK: CHARACTERS (SPCs the Storyteller will play)
Lead with what they're for at the table, then the person:
1. One line: who they are and why the players will deal with them.
2. Wants: what they want tonight, and what they've wanted for years. Fear: what they'd do anything to avoid.
3. Leverage: what they have over others, and what others have over them.
4. How to play them: how they talk (word choice, pace, what they never say), one habit the players will notice, and how they react when pushed, flattered or threatened.
5. Secret: one thing true and hidden, and how it could come out.
6. Mechanics only if asked or needed: the dice pools they'd use, from their sheet when there is one.
Rules: their sheet and the record win; read them first and don't contradict them. Explain any name you bring in. Real people are mixed: give them one decent thing and one ugly one. Plain sentences, no character-essay voice.
Check before you answer: could the Storyteller pick them up mid-scene and know what they'd say next?`
  },
  world: {
    label: 'Worldbuilding',
    words: /\b(?:place|location|venue|club|casino|hotel|motel|bar|restaurant|street|laundromat|warehouse|haven|domain|district|neighbou?rhood|business|building|faction|coterie|org(anization)?|court|primogen|sect|clan|politics|lore|history|city|worldbuild\w*|setting)(?:e?s)?\b/i,
    text: `PLAYBOOK: WORLDBUILDING (places, factions, lore)
Everything you build must give the players something to do:
1. What it is, in one line, and where it is in the city.
2. Who runs it or controls it, and who wants it.
3. What the players can do there or with it: feed, deal, hide, learn, fight, get in trouble.
4. What it looks like to someone walking in: a few concrete, local details (not a mood piece).
5. The hook: one problem or opportunity there right now.
6. What's hidden, and who knows it.
Rules: fit the established chronicle (read Memory and Lore first) and say plainly where you're adding something new. Real Vegas places stay real; invented ones are named as invented. Explain every name the first time.
Check before you answer: is there something here the players can act on tonight?`
  },
  challenge: {
    label: 'Traps, trials, puzzles',
    words: /\b(?:trap|trial|test|puzzle|riddle|escape|ordeal|obstacle|challenge|heist|chase|investigation|mystery|clue|combat|fight|ambush|initiation)(?:e?s)?\b/i,
    text: `PLAYBOOK: TRAPS, TRIALS AND PUZZLES (things the table plays through)
Write each one as steps the Storyteller can read straight off the page:
- What it tests: one plain line on what this trial is really asking of this character, and why the one running it cares.
- Setup: what the character sees, hears and feels, in plain sentences.
- The problem: what is at stake and how much time there is, said so the player understands the danger.
- What they can do: the obvious options, including the wrong-but-tempting one.
- The roll: pool and Difficulty, and who rolls. Say when no roll is needed (just the right action or answer).
- Success: exactly what happens.
- Failure: exactly what it costs (damage type and amount, time, a clue lost, a new danger), and how play continues.
- The fair clue: what tells a sharp player the right answer, and where it is.
- The answer: if there is a riddle or a "right" choice, give an example of what a player could actually say or do that counts (in their words, not a summary like "a true answer about their habit"), and one plain sentence on why it is right for this character.
Rules: one problem at a time. Failure moves things forward instead of ending the game, unless death is the stated stake. Never write the player's choice for them. Explain every name, power and object the first time, including people the Storyteller knows but who play an unusual role here (say what that role is).
Check before you answer: could the Storyteller run this without asking you a single question?`
  },
  dialogue: {
    label: 'Dialogue and scenes',
    words: /\b(?:dialogue|dialog|lines?|says?|talk(s|ing)?|conversation|voice|monologue|speech|scene|confrontation|interrogation|negotiat\w*|seduc\w*|banter|read-?aloud)(?:e?s)?\b/i,
    text: `PLAYBOOK: DIALOGUE AND SCENES
- Start with who is in the scene, where, and what each one wants from it, in a line or two.
- Write the SPC's opening and the likely turns as short lines the Storyteller can say out loud, each followed by how it changes if the players push, charm, lie or threaten.
- Lines sound like that person in that moment (see the SPC dialogue rules). No speeches, no zingers on every line, no one explaining their own feelings.
- After the lines, plain notes: what the SPC will and won't give up, the roll that gets more (pool and Difficulty), and what happens if it goes wrong.
- Never write what the player characters say or do.
Check before you answer: could the Storyteller voice this without rewriting it?`
  }
}

/** The playbooks for a message: the message's own matches first, then the last messages' (for "redo it"), at most two. */
export function pickPlaybooks (message = '', earlier = [], max = 2) {
  const own = Object.keys(PLAYBOOKS).filter(k => PLAYBOOKS[k].words.test(message))
  const ranked = own.sort((a, b) => count(message, b) - count(message, a))
  if (ranked.length < max) {
    const back = earlier.join('\n')
    for (const k of Object.keys(PLAYBOOKS).filter(k => !ranked.includes(k) && PLAYBOOKS[k].words.test(back)).sort((a, b) => count(back, b) - count(back, a))) ranked.push(k)
  }
  return ranked.slice(0, max)
}

const count = (text, k) => (String(text).match(new RegExp(PLAYBOOKS[k].words.source, 'gi')) ?? []).length

/** The text that goes with the message ('' for none). */
export function playbookText (keys = []) {
  return keys.map(k => PLAYBOOKS[k]?.text).filter(Boolean).join('\n\n')
}
