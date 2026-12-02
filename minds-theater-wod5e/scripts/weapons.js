// 0.23.0: what a weapon is, in one place (strikes.js and rolls.js both need it, and rolls.js can't import strikes.js without a loop).

const GUN_WORDS = /\b(gun|pistol|revolver|rifle|shotgun|smg|uzi|glock|colt|beretta|magnum|carbine|derringer|firearm|sniper|tommy|ak-?47|ar-?15|m4|m16|mp5|9mm|\.\d{2,3})\b|firearm|handgun|shotgun/i;
const BLADE_WORDS = /knife|blade|sword|machete|dagger|razor|stake|axe|katana|switchblade|shiv|cleaver|bat\b|club|pipe|crowbar|hammer|chain|saber|sabre|spear|scythe|sickle/i;

/** Which strike a weapon (or a custom attack's name) plays: guns shoot, everything else is a knife slash. `fallback` is for custom attacks, which stay punches
 * unless their name says otherwise. */
export function strikeForWeapon(item, fallback = "slash") {
  const text = `${item?.name ?? ""}`;
  if (GUN_WORDS.test(text)) return "shoot";
  // wod5e's own weapon type (ranged / melee / supernatural), when the sheet says so.
  const type = item?.system?.weaponType;
  if (type === "ranged") return "shoot";
  if (type === "supernatural") return "claw";
  if (fallback !== "slash" && BLADE_WORDS.test(text)) return "slash";
  return fallback;
}

/** True when an Item has no dice pool saved on it. wod5e weapons start with an empty pool, so a weapon dragged onto a sheet and never edited rolls 0 dice, and
 * wod5e turns a 0-dice roll into a single Hunger die whenever the character has Hunger (every vampire-line actor starts at Hunger 1, ghouls included). */
export const hasNoPool = (item) => !Object.values(item?.system?.dicepool ?? {}).some((v) => v?.path);

/** The V5 pool for a weapon with none saved: guns Dexterity + Firearms, claws and fangs Strength + Brawl, everything else Strength + Melee. */
export function weaponPool(item) {
  const move = strikeForWeapon(item);
  if (move === "shoot") return [{ path: "attributes.dexterity" }, { path: "skills.firearms" }];
  if (move === "claw") return [{ path: "attributes.strength" }, { path: "skills.brawl" }];
  return [{ path: "attributes.strength" }, { path: "skills.melee" }];
}

/** Human label for a pool, e.g. "Dexterity + Firearms". */
export const poolLabel = (pool) => pool.map((e) => String(e.path ?? "").split(".").pop()).map((k) => k.charAt(0).toUpperCase() + k.slice(1)).join(" + ");
