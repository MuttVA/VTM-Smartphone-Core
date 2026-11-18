// The Beast: the rules, with no Foundry in them. Everything here is a plain function of numbers, so it can be checked with node on its own. main.js and friends do the Foundry side.
//
// Dice reading: a stored wod5e roll keeps its regular dice in terms[0] and its Hunger (vampire) / Rage (werewolf) dice in terms[2], with terms[1] the "+" between them. That layout is
// the one minds-theater-wod5e's reroll.js already reads from the installed wod5e source; it is reused here rather than guessed again.

/** One pool's live results: rerolled-away (discarded) dice dropped, leaving plain face values. */
export function faces (term) {
  return (term?.results ?? []).filter(r => !r.discarded && r.active !== false).map(r => Number(r.result) || 0)
}

/**
 * Reads a VtM roll the way the table does: successes (6+), critical pairs of 10s (each pair is worth 4, not 2), and whether a Hunger die was part of the crit or showed a 1.
 * `difficulty` 0 means "not set" — then any success counts as a pass, matching how wod5e itself labels a difficulty-less roll.
 */
export function readVampireRoll ({ regular = [], hunger = [], difficulty = 0 } = {}) {
  const all = [...regular, ...hunger]
  const tens = all.filter(v => v === 10).length
  const hungerTens = hunger.filter(v => v === 10).length
  const hungerOnes = hunger.filter(v => v === 1).length
  const plain = all.filter(v => v >= 6).length
  const pairs = Math.floor(tens / 2)
  const successes = plain + pairs * 2
  const passed = successes > 0 && (difficulty <= 0 || successes >= difficulty)
  const critical = passed && pairs > 0
  const messy = critical && hungerTens > 0
  const bestial = !passed && hungerOnes > 0
  return { successes, pairs, critical, messy, bestial, passed, hungerDice: hunger.length, hungerOnes, hungerTens }
}

/** Plain pool success count, no Hunger dice: Frenzy and Remorse tests. Pairs of 10s still double up. */
export function countSuccesses (values) {
  const tens = values.filter(v => v === 10).length
  return values.filter(v => v >= 6).length + Math.floor(tens / 2) * 2
}

/** Willpower boxes still clear: max less every mark of damage, superficial or aggravated. */
export function willpowerLeft (willpower = {}) {
  const max = Number(willpower.max) || 0
  const marked = (Number(willpower.superficial) || 0) + (Number(willpower.aggravated) || 0)
  return Math.max(0, max - marked)
}

/** The Frenzy-resistance pool: current Willpower plus a third of Humanity (rounded down), never less than 1 die. */
export function frenzyPool ({ willpower = {}, humanity = 0 } = {}) {
  return Math.max(1, willpowerLeft(willpower) + Math.floor((Number(humanity) || 0) / 3))
}

/** The Remorse pool: the empty Humanity boxes that aren't stained, never less than 1 die. */
export function remorsePool ({ humanity = 0, stains = 0 } = {}) {
  return Math.max(1, 10 - (Number(humanity) || 0) - (Number(stains) || 0))
}

/**
 * Adding `add` Stains to a track of Humanity `humanity` that already holds `stains`. Stains can only fill the empty boxes; anything past that is overflow, which the chronicle treats as
 * Degeneration (one Aggravated Willpower per overflowing Stain, and the character is Impaired until it's dealt with). Returns the new stain count and how many overflowed.
 */
export function addStains ({ humanity = 7, stains = 0, add = 1 } = {}) {
  const room = Math.max(0, 10 - humanity)
  const wanted = Math.max(0, stains + add)
  const next = Math.min(room, wanted)
  const overflow = Math.max(0, wanted - room)
  return { stains: next, overflow, degenerating: overflow > 0 }
}

/** What a Remorse roll does to the track: any success keeps Humanity and wipes the Stains; no success costs a dot and still wipes them. */
export function remorseOutcome ({ humanity = 7, successes = 0 } = {}) {
  const kept = successes > 0
  return { kept, humanity: kept ? humanity : Math.max(0, humanity - 1), stains: 0 }
}

/** Hunger, clamped to the 0-5 track. */
export const clampHunger = (v) => Math.max(0, Math.min(5, Math.round(Number(v) || 0)))

/** The look and words for a Hunger level, for the vignette and the cards. */
export const HUNGER_STATES = [
  { level: 0, key: 'sated', label: 'Sated', line: 'The Beast sleeps. For now.' },
  { level: 1, key: 'peckish', label: 'Restless', line: 'A faint itch behind the teeth.' },
  { level: 2, key: 'wanting', label: 'Wanting', line: 'Every pulse in the room is louder than it should be.' },
  { level: 3, key: 'hungry', label: 'Hungry', line: 'Thoughts keep sliding back to throats.' },
  { level: 4, key: 'starving', label: 'Starving', line: 'The Beast is at the window, breathing on the glass.' },
  { level: 5, key: 'ravenous', label: 'Ravenous', line: 'There is only the Hunger now. One more Rouse and the Beast takes the wheel.' }
]

export const hungerState = (v) => HUNGER_STATES[clampHunger(v)]

/**
 * The Compulsion table (d10). Mechanics follow the core rule — a Compulsion lasts until its condition is met or the scene ends, and costs dice on anything that doesn't serve it — but
 * every word of flavor here is this suite's own.
 */
export const COMPULSIONS = [
  { min: 1, max: 3, key: 'hunger', label: 'Hunger', text: 'Feed. Not later, not after this, now. Until the vampire drinks, every pool that is not about getting blood loses two dice.' },
  { min: 4, max: 5, key: 'dominance', label: 'Dominance', text: 'Someone in the room needs to be put beneath you. Until you win a contest of will or status against them, every pool that does not assert control loses two dice.' },
  { min: 6, max: 7, key: 'harm', label: 'Harm', text: 'Something has to break. Hurt someone or something you can see, at least enough to leave a mark. Until then, every other pool loses two dice.' },
  { min: 8, max: 9, key: 'paranoia', label: 'Paranoia', text: 'They know. Someone here is a threat and you need to find out who. Until you are somewhere safe, or certain, every pool not spent on caution loses two dice.' },
  { min: 10, max: 10, key: 'clan', label: 'Clan Compulsion', text: 'The blood of your line has its own appetite. Use the Clan Compulsion from the character\'s Clan entry.' }
]

export function compulsionFor (d10) {
  const n = Math.max(1, Math.min(10, Math.round(Number(d10) || 1)))
  return COMPULSIONS.find(c => n >= c.min && n <= c.max)
}

/** Frenzy triggers the GM can call, with a sensible default difficulty for each. The GM can change the number on the call. */
export const FRENZY_TRIGGERS = [
  { key: 'fury', label: 'Fury', difficulty: 3, line: 'Rage claws up the throat.' },
  { key: 'terror', label: 'Terror (Rötschreck)', difficulty: 3, line: 'Fire, sunlight, the old fear.' },
  { key: 'hunger', label: 'Hunger', difficulty: 4, line: 'The blood is right there.' }
]

export const triggerFor = (key) => FRENZY_TRIGGERS.find(t => t.key === key) ?? FRENZY_TRIGGERS[0]
