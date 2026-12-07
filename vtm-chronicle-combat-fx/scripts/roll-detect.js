/**
 * VtM Chronicle Suite — Combat FX: reading a wod5e roll out of a chat message
 *
 * wod5e has no attack-specific hook, no target data, and doesn't record
 * which item was rolled as structured data anywhere — confirmed by reading
 * its actual source (system/scripts/system-rolls.js,
 * system/actor/scripts/item-roll.js, system/ui/message-logic/roll.js). All
 * of this is reconstructed from what IS there: the roll's title string
 * (which is literally `item.name`, nothing more) matched back against the
 * speaking actor's own items.
 */

const MODULE_ID = 'vtm-chronicle-combat-fx'

/** True if this chat message's first roll is a WOD5eRoll — that class always carries a `system` field on roll.options (the splat, e.g. "vampire"), which a plain Foundry Roll never has. */
export function isWod5eRoll (message) {
  const roll = message.rolls?.[0]
  return !!roll && roll.options?.system !== undefined
}

/**
 * success = total > 0 AND (total >= difficulty OR difficulty is 0) — wod5e
 * computes this the same way for display (system/scripts/rolls/roll-labels/
 * base-labels.js) but never stores the boolean anywhere on the message, so
 * every consumer has to recompute it from total/difficulty like this.
 */
export function wasSuccessful (roll) {
  const total = roll.total ?? 0
  const difficulty = roll.options?.difficulty ?? 0
  return total > 0 && (difficulty === 0 || total >= difficulty)
}

/**
 * Finds the Item this roll's title refers to. wod5e's Rouse-check sub-roll
 * prefixes the real title with a localized label and " - " (e.g. "Rouse
 * the Blood - Claws"), so an exact match is tried first and a "take
 * whatever's after the last ' - '" fallback second. `subRoll` is true for
 * the fallback: that message is the Rouse check, not the power's own roll.
 */
export function findRolledItem (actor, title) {
  if (!actor || !title) return null
  const exact = actor.items.find(i => i.name === title)
  if (exact) return { item: exact, subRoll: false }
  const dash = title.lastIndexOf(' - ')
  if (dash < 0) return null
  const tail = title.slice(dash + 3).trim()
  const item = actor.items.find(i => i.name === tail)
  return item ? { item, subRoll: true } : null
}

/**
 * Pulls everything Combat FX needs out of a `createChatMessage` event, or
 * null if this message isn't a wod5e roll it can act on. Deliberately only
 * returns data for the roll's OWN author — `game.user.targets` only
 * reflects what the CURRENT client has targeted, so a message has to be
 * read by the same client that made the roll for the target to mean
 * anything; every other client just ignores it.
 */
export function readCombatRoll (message) {
  const authorId = message.author?.id ?? message.user?.id
  if (authorId !== game.userId) return null
  if (!isWod5eRoll(message)) return null

  const roll = message.rolls[0]

  const actor = ChatMessage.getSpeakerActor(message.speaker)
  if (!actor) return null

  const found = findRolledItem(actor, roll.options?.title ?? '')
  if (!found) {
    console.debug(`${MODULE_ID} | Couldn't match roll title "${roll.options?.title}" to an item on ${actor.name} — skipping`)
    return null
  }

  const sourceToken = actor.getActiveTokens()[0] ?? null
  const targets = [...game.user.targets]
  return { actor, item: found.item, subRoll: found.subRoll, sourceToken, targetToken: targets[0] ?? null, success: wasSuccessful(roll) }
}

// A Discipline power with a dice pool posts two messages: its own roll, then the Rouse check ("Rouse the Blood - Claws"). Both name the same item, so before
// 0.3.0 the effect played twice. The Rouse check now only plays for a power that has no roll of its own (nothing for that item in the last few seconds).
const ROUSE_WINDOW_MS = 8000
const lastMainRoll = new Map()

/** Call for every readable roll, before deciding to play. Returns false when this message is a Rouse check that follows its own power roll. */
export function firstOfPair (read, now = Date.now()) {
  const key = `${read.actor.id}.${read.item.id}`
  if (!read.subRoll) {
    lastMainRoll.set(key, now)
    return true
  }
  const at = lastMainRoll.get(key)
  return !(at && now - at < ROUSE_WINDOW_MS)
}
