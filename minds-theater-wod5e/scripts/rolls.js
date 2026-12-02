import { isQuickSpc, isGhoul, isKindred } from "./adapter.js";
import { hasNoPool, weaponPool } from "./weapons.js";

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
  // 0.23.0: a weapon with no pool on its sheet (wod5e's default) rolled 0 dice, which wod5e turns into one lone Hunger die. Roll the weapon's V5 pool instead.
  if (item.type === "weapon" && hasNoPool(item)) item = withPool(actor, item, weaponPool(item));
  // 0.20.0: a Quick SPC has no Attributes or Skills, so Strength + Brawl rolled 0 dice. Roll its sheet's own pools instead.
  if (isQuickSpc(actor)) item = spcItem(actor, item);
  // wod5e only drops Hunger dice for the Ghoul actor type, so a ghoul Quick SPC (game line "vampire") rolled Hunger dice it doesn't have.
  if (isQuickSpc(actor) && isGhoul(actor)) return rollWithoutHunger(actor, item);
  const fn = await getRollItem();
  if (fn) return fn(actor, item);
  ui.notifications.warn("Mind's Theater — Battle Mode: couldn't reach wod5e's native roll workflow — opening the item instead.");
  item.sheet?.render(true);
}

/** A never-saved copy of `item` carrying `pool` ([{path}]). */
export function withPool(actor, item, pool) {
  const data = item.toObject ? item.toObject() : foundry.utils.deepClone(item);
  delete data._id;
  data.system = data.system ?? {};
  data.system.dicepool = Object.fromEntries(pool.map((e, i) => [`wp${i}`, { path: e.path }]));
  return new Item.implementation(data, { parent: actor });
}

/* ---------------- Quick SPCs ---------------- */

// V5's SPC rules: a character with an exceptional pool for the skill rolls that pool; otherwise it rolls its standard Physical, Social or Mental pool. wod5e's own
// SPC sheet rolls system.exceptionaldicepools.<skill> and system.standarddicepools.<physical|social|mental> exactly this way.
const ATTRIBUTE_POOL = {
  strength: "physical", dexterity: "physical", stamina: "physical",
  charisma: "social", manipulation: "social", composure: "social",
  intelligence: "mental", wits: "mental", resolve: "mental"
};
const SKILL_POOL = {
  athletics: "physical", brawl: "physical", craft: "physical", drive: "physical", firearms: "physical", larceny: "physical", melee: "physical", stealth: "physical", survival: "physical",
  animalken: "social", etiquette: "social", insight: "social", intimidation: "social", leadership: "social", performance: "social", persuasion: "social", streetwise: "social", subterfuge: "social",
  academics: "mental", awareness: "mental", finance: "mental", investigation: "mental", medicine: "mental", occult: "mental", politics: "mental", science: "mental", technology: "mental"
};
const POOL_LABEL = { physical: "Physical", social: "Social", mental: "Mental" };

/**
 * What a Quick SPC actually rolls for a list of trait paths ("attributes.strength", "skills.brawl", "disciplines.potence"...): its best exceptional pool among the
 * skills, else the standard pool for the attribute's (or skill's) category, plus anything that isn't an Attribute or Skill (Disciplines and the like) as it is.
 * Returns { paths, label, dice }.
 */
export function spcPool(actor, paths) {
  const s = actor?.system ?? {};
  const ex = s.exceptionaldicepools ?? {};
  const std = s.standarddicepools ?? {};
  const extra = [];
  let best = null;
  let attrCat = null;
  let skillCat = null;
  for (const p of paths) {
    const [group, key] = String(p ?? "").split(".");
    if (!group) continue;
    if (group === "skills") {
      const v = Number(ex[key]?.value) || 0;
      if (v > 0 && (!best || v > best.dice)) best = { path: `exceptionaldicepools.${key}`, dice: v, label: game.i18n?.localize?.(ex[key]?.displayName ?? "") || key.charAt(0).toUpperCase() + key.slice(1) };
      skillCat ??= SKILL_POOL[key] ?? null;
    } else if (group === "attributes") {
      attrCat ??= ATTRIBUTE_POOL[key] ?? null;
    } else if (group === "exceptionaldicepools" || group === "standarddicepools") {
      extra.push(p); // already an SPC pool
    } else {
      extra.push(p);
    }
  }
  const cat = attrCat ?? skillCat;
  if (!best && cat) best = { path: `standarddicepools.${cat}`, dice: Number(std[cat]?.value) || 0, label: POOL_LABEL[cat] };
  const out = best ? [best.path, ...extra] : extra;
  const dice = out.reduce((n, p) => n + (Number(foundry.utils.getProperty(s, `${p}.value`)) || 0), 0);
  return { paths: out, label: best?.label ?? "", dice };
}

/** A never-saved copy of `item` whose pool is translated into the SPC's own pools. */
function spcItem(actor, item) {
  const pool = item.system?.dicepool ?? {};
  const paths = Object.values(pool).map((v) => v?.path).filter(Boolean);
  if (!paths.length || paths.every((p) => /^(exceptionaldicepools|standarddicepools)\./.test(p))) return item;
  const data = item.toObject ? item.toObject() : foundry.utils.deepClone(item);
  delete data._id;
  data.system = data.system ?? {};
  data.system.dicepool = Object.fromEntries(spcPool(actor, paths).paths.map((path, i) => [`spc${i}`, { path }]));
  return new Item.implementation(data, { parent: actor });
}

/** The same roll dialog wod5e's own SPC sheet opens for a ghoul: the pool, with no Hunger dice. */
function rollWithoutHunger(actor, item) {
  const api = globalThis.WOD5E?.api;
  const paths = Object.values(item.system?.dicepool ?? {}).map((v) => v?.path).filter(Boolean);
  if (!api?.RollFromDataset) {
    ui.notifications.warn("Mind's Theater — Battle Mode: wod5e's roll API isn't available — opening the sheet instead.");
    return actor.sheet?.render(true);
  }
  const selectors = [...new Set(paths.flatMap((p) => [p, ...p.split(".")]))];
  if (item.type === "power") selectors.push("disciplines", `disciplines.${item.system?.discipline}`);
  return api.RollFromDataset({
    dataset: {
      selectDialog: false,
      label: item.name,
      valuePaths: paths.map((p) => `${p}.value`).join(" "),
      flatMod: Number(item.system?.modifier) || 0,
      flavor: item.system?.description || "",
      selectors: selectors.join(" "),
      disableAdvancedDice: true
    },
    actor
  });
}

/**
 * 0.21.0, mob attacks: one quick roll (no dialog) of a trait pool for `actor`, titled `title` so a pending strike can find it. A Quick SPC rolls its own pools;
 * only Kindred roll Hunger dice. `modifier` is a flat dice change.
 */
export function quickPoolRoll(actor, title, paths, modifier = 0) {
  const api = globalThis.WOD5E?.api;
  if (!actor || !api?.RollFromDataset) return null;
  const use = isQuickSpc(actor) ? spcPool(actor, paths).paths : paths;
  const selectors = [...new Set(use.flatMap((p) => [p, ...p.split(".")]))];
  return api.RollFromDataset({
    dataset: {
      selectDialog: false,
      quickRoll: true,
      label: title,
      valuePaths: use.map((p) => `${p}.value`).join(" "),
      flatMod: Number(modifier) || 0,
      selectors: selectors.join(" "),
      ...(actor.system?.gamesystem === "vampire" && !isKindred(actor) ? { disableAdvancedDice: true } : {})
    },
    actor
  });
}

/** The generic native pool-selection roll dialog for `actor` (checks, social conflicts, defenses, custom pools). Calling RollFromDataset directly, not through wod5e's own
 * PromptRoll wrapper — PromptRoll calls it with the wrong (positional) argument shape and silently ignores the actor it was given. */
export function openRollDialog(actor) {
  if (!actor) return;
  // wod5e's pool picker is built from Attributes + Skills, which a Quick SPC doesn't have; its sheet rolls its own pools with one click.
  if (isQuickSpc(actor)) {
    ui.notifications.info(`${actor.name} is a Quick SPC: click a pool on the sheet to roll it.`);
    return actor.sheet?.render(true);
  }
  const roll = globalThis.WOD5E?.api?.RollFromDataset;
  if (!roll) {
    ui.notifications.warn("Mind's Theater — Battle Mode: wod5e's roll API isn't available — opening the sheet instead.");
    return actor.sheet?.render(true);
  }
  roll({ dataset: { selectDialog: true }, actor });
}
