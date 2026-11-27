// Driving wod5e's own native roll/activation pathways — never a parallel dice engine. Signatures verified by reading the installed wod5e 5.3.16 source directly (see the plan).

// _rollItem(actor, item) is the one safe, context-free native entry point: it builds the item's real dice pool/selectors, runs native macros, and (through the roll's own
// callback) handles Vampire Rouse / Werewolf Gift cost automatically. It isn't attached to window.WOD5E, only exported from this file, so it has to be reached by importing
// the file directly — a small, version-sensitive adapter, with a safe fallback if a future wod5e release ever moves or renames it.
const ITEM_ROLL_PATH = "/systems/wod5e/system/actor/scripts/item-roll.js";

let cachedRollItem = null;
async function getRollItem() {
  if (cachedRollItem) return cachedRollItem;
  try {
    const mod = await import(ITEM_ROLL_PATH);
    if (typeof mod._rollItem === "function") cachedRollItem = mod._rollItem;
  } catch (err) {
    console.error("Mind's Theater — Battle Mode | couldn't load wod5e's native item-roll.js:", err);
  }
  return cachedRollItem;
}

/** Activate a weapon/power/gift/edge Item through wod5e's own native workflow. Falls back to opening the Item's own sheet if the installed wod5e version ever changes this
 * internal path, rather than silently claiming success. */
export async function rollItem(actor, item) {
  if (!actor || !item) return;
  const fn = await getRollItem();
  if (fn) return fn(actor, item);
  ui.notifications.warn("Mind's Theater — Battle Mode: couldn't reach wod5e's native roll workflow — opening the item instead.");
  item.sheet?.render(true);
}

/** The generic native pool-selection roll dialog for `actor` (checks, social conflicts, defenses, custom pools). Calling RollFromDataset directly, not through wod5e's own
 * PromptRoll wrapper — PromptRoll calls it with the wrong (positional) argument shape and silently ignores the actor it was given. */
export function openRollDialog(actor) {
  if (!actor) return;
  const roll = globalThis.WOD5E?.api?.RollFromDataset;
  if (!roll) {
    ui.notifications.warn("Mind's Theater — Battle Mode: wod5e's roll API isn't available — opening the sheet instead.");
    return actor.sheet?.render(true);
  }
  roll({ dataset: { selectDialog: true }, actor });
}
