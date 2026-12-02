// 0.23.0: ghouls never roll Hunger dice, from anywhere.
//
// wod5e files ghouls under the "vampire" game line and only skips Hunger dice for the full Ghoul actor type. So a ghoul Quick SPC rolled Hunger dice from its own
// sheet (Battle Mode's dock already worked around that since 0.20.0), and any vampire-line character rolling a 0-dice pool, which is what a weapon with no pool on
// its sheet rolls, got one Hunger die in its place: wod5e swaps a 0-dice roll for a Hunger die whenever the character has Hunger, and ghouls carry Hunger 1 from
// the data model. Every wod5e roll goes through WOD5eDice.Roll, so this wraps that one call: for a vampire-line character who isn't Kindred it folds any Hunger
// dice back into normal dice and never lets a roll drop to 0 dice. Kindred, mortals, hunters and werewolves are untouched, and so are Rouse checks and other
// rolls with no normal dice (wod5e's own business). World setting "ghoulDice" turns it off.

import { MODULE_ID, isKindred } from "./adapter.js";

const SYSTEM_ROLLS_PATH = "/systems/wod5e/system/scripts/system-rolls.js";

/** The arguments a WOD5eDice.Roll call should really get. Pure, so it can be tested without Foundry. */
export function guardRollArgs(args) {
  const actor = args?.actor;
  if (!actor || isKindred(actor)) return args;
  const system = args.system ?? actor.system?.gamesystem;
  if (system !== "vampire") return args;
  if (args.disableBasicDice) return args;
  const basic = Math.max(0, Number(args.basicDice) || 0);
  const hunger = Math.max(0, Number(args.advancedDice) || 0);
  return { ...args, basicDice: Math.max(1, basic + hunger), advancedDice: 0, disableAdvancedDice: true, rerollHunger: false, increaseHunger: false };
}

let installed = false;
/** Call once at ready. Safe if wod5e ever moves the file: it logs and leaves rolls alone. */
export async function installHungerGuard() {
  if (installed) return;
  let dice = null;
  try {
    dice = (await import(SYSTEM_ROLLS_PATH)).WOD5eDice;
  } catch (err) {
    console.warn("Mind's Theater — Battle Mode | couldn't reach wod5e's system-rolls.js; ghouls may still roll Hunger dice from sheets.", err);
    return;
  }
  if (typeof dice?.Roll !== "function") return;
  const original = dice.Roll;
  dice.Roll = function (args = {}, ...rest) {
    let use = args;
    try {
      if (game.settings.get(MODULE_ID, "ghoulDice")) use = guardRollArgs(args);
    } catch (err) { /* setting not registered: leave the roll alone */ }
    return original.call(this, use, ...rest);
  };
  installed = true;
}
