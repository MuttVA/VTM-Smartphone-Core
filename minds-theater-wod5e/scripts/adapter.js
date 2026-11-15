// Reading an Actor's native wod5e resources and keeping Battle Mode's own per-figure data (which side they're on) — no Foundry writes except setSide, and no dice here at
// all. Field paths are verified against the installed wod5e 5.3.16 source, not guessed: see the plan for exact citations.

export const MODULE_ID = "minds-theater-wod5e";

const api = () => game.modules.get("minds-theater")?.api ?? null;

/** vampire | werewolf | hunter | mortal. Prefers the derived, already-collapsed bucket (actor.system.gamesystem); falls back to a direct actor.type map if that hasn't been
 * computed yet (gamesystem only exists after Foundry's normal prepare-data lifecycle has run once). */
export function gameLineOf(actor) {
  if (!actor) return null;
  const g = actor.system?.gamesystem;
  if (g) return g;
  if (actor.type === "spc") {
    const spc = { vampire: "vampire", ghoul: "vampire", hunter: "hunter", werewolf: "werewolf", spirit: "werewolf" };
    return spc[actor.system?.spcType] ?? "mortal";
  }
  const map = { vampire: "vampire", ghoul: "vampire", hunter: "hunter", werewolf: "werewolf", spirit: "werewolf" };
  return map[actor.type] ?? "mortal";
}

/** Only the Actor's owner (or the GM) sees their resource numbers; everyone else gets name/art only — never their game line, Hunger, powers, Frenzy or alternate forms. */
export const canSeeDetail = (actor) => game.user.isGM || !!actor?.isOwner;

/** The linked Cell/Group actor for a Hunter (system.group is a bare Actor id, not a UUID), or null. Danger lives only here — it is not auto-synced onto the Hunter the way
 * Desperation is. */
function cellOf(actor) {
  const id = actor?.system?.group;
  return id ? game.actors.get(id) ?? null : null;
}

/**
 * A privacy-aware snapshot of what a character's dock/badges should show: { gameLine, visible, health, willpower, hunger?, rage?, form?, frenzy?, despair?, desperation?,
 * danger? }. `visible` is false for anyone but the owner/GM — render name/art only in that case, nothing from here.
 */
export function snapshot(actor) {
  const gameLine = gameLineOf(actor);
  const visible = canSeeDetail(actor);
  const out = { gameLine, visible };
  if (!actor || !visible) return out;
  const s = actor.system ?? {};
  // .value on these is derived (max - (aggravated + superficial/2)) every prepare pass; the boxes are drawn from max/aggravated/superficial directly, never .value.
  out.health = { max: s.health?.max ?? 0, aggravated: s.health?.aggravated ?? 0, superficial: s.health?.superficial ?? 0 };
  out.willpower = { max: s.willpower?.max ?? 0, aggravated: s.willpower?.aggravated ?? 0, superficial: s.willpower?.superficial ?? 0 };
  if (gameLine === "vampire") {
    out.hunger = { value: s.hunger?.value ?? 0, max: s.hunger?.max ?? 5 };
    out.frenzy = !!s.frenzyActive;
  } else if (gameLine === "werewolf") {
    out.rage = { value: s.rage?.value ?? 0, max: s.rage?.max ?? 5 };
    out.form = s.activeForm || "homid";
    out.frenzy = !!s.frenzyActive;
  } else if (gameLine === "hunter") {
    out.despair = s.despair?.value ?? 0;
    out.desperation = s.desperation?.value ?? 0;
    const cell = cellOf(actor);
    out.danger = cell ? { value: cell.system?.danger?.value ?? 0, max: cell.system?.danger?.max ?? 0 } : null;
  }
  return out;
}

/** The Actor's real weapon Items, for the Attack list. */
export const weaponsOf = (actor) => actor?.items?.filter((i) => i.type === "weapon") ?? [];

/** The Actor's Disciplines (vampire) / Gifts (werewolf) / Edges (hunter) Items — whichever applies to their game line. */
export function powersOf(actor, gameLine) {
  const type = gameLine === "vampire" ? "power" : gameLine === "werewolf" ? "gift" : gameLine === "hunter" ? "edgepool" : null;
  if (!type) return [];
  return actor?.items?.filter((i) => i.type === type) ?? [];
}

/** The label for whichever secondary-powers button applies to this game line. */
export const powersLabel = (gameLine) => (gameLine === "vampire" ? "Disciplines" : gameLine === "werewolf" ? "Gifts" : gameLine === "hunter" ? "Edges" : "Powers");

/** Unarmed has no real Item behind it, so there's no saved dicepool to read — this is the same Strength+Brawl default the Attack picker's own empty-state hint has always
 * pointed players at, now also used to seed Unarmed's own entry in the pool editor (see pool-editor.js). */
export const UNARMED_POOL = [{ path: "attributes.strength" }, { path: "skills.brawl" }];

/* ---------------- custom named Attacks (player-defined pool presets, no real Item backing them) ---------------- */

const CUSTOM_ATTACKS_FLAG = "customAttacks";

/** [{id, name, pool: [{path}]}] — saved on the Actor itself (a flag, not a world setting), so each character keeps their own list. */
export const customAttacksOf = (actor) => actor?.getFlag(MODULE_ID, CUSTOM_ATTACKS_FLAG) ?? [];

/** Creates or overwrites (by id) one custom attack. */
export async function saveCustomAttack(actor, attack) {
  if (!actor) return;
  const list = customAttacksOf(actor).filter((a) => a.id !== attack.id);
  list.push(attack);
  await actor.setFlag(MODULE_ID, CUSTOM_ATTACKS_FLAG, list);
}

export async function deleteCustomAttack(actor, id) {
  if (!actor) return;
  await actor.setFlag(MODULE_ID, CUSTOM_ATTACKS_FLAG, customAttacksOf(actor).filter((a) => a.id !== id));
}

/* ---------------- per-attack animation, one per attack source: effect shape everywhere is {src, kind: "video"|"image"} | null ---------------- */

const WEAPON_EFFECT_FLAG = "attackEffect";
const UNARMED_EFFECT_FLAG = "unarmedEffect";

/** A real weapon Item's assigned effect, or null. Stored as a flag (not system data) — never touches the Item's own saved pool/fields. */
export const weaponEffectOf = (item) => item?.getFlag(MODULE_ID, WEAPON_EFFECT_FLAG) ?? null;

export async function setWeaponEffect(item, effect) {
  if (!item) return;
  if (effect) await item.setFlag(MODULE_ID, WEAPON_EFFECT_FLAG, effect);
  else await item.unsetFlag(MODULE_ID, WEAPON_EFFECT_FLAG);
}

/** Unarmed has no real Item to hold a flag, so its effect lives on the Actor itself instead — one per character, same as the rest of Unarmed's own defaults. */
export const unarmedEffectOf = (actor) => actor?.getFlag(MODULE_ID, UNARMED_EFFECT_FLAG) ?? null;

export async function setUnarmedEffect(actor, effect) {
  if (!actor) return;
  if (effect) await actor.setFlag(MODULE_ID, UNARMED_EFFECT_FLAG, effect);
  else await actor.unsetFlag(MODULE_ID, UNARMED_EFFECT_FLAG);
}

/* ---------------- formation: Ally / Enemy / Neutral ---------------- */

export const SIDES = { ally: "Ally", enemy: "Enemy", neutral: "Neutral" };
export const NEXT_SIDE = { ally: "enemy", enemy: "neutral", neutral: "ally" };

/** Which side a figure is on (kept on the figure itself via Mind's Theater's own ext() mechanism — Battle Mode never touches the stage's own state shape). */
export function sideOf(figureId) {
  return api()?.stage.ext.get(figureId, MODULE_ID)?.side ?? "neutral";
}

/** GM only (Mind's Theater's stage.ext.set already enforces this): assign a figure's side. Preserves this figure's own targetId, below — a separate concern that
 * happens to live in the same ext slot, so a plain overwrite here would silently clear it. */
export function setSide(figureId, side) {
  if (!SIDES[side]) return;
  const existing = api()?.stage.ext.get(figureId, MODULE_ID) ?? {};
  api()?.stage.ext.set(figureId, MODULE_ID, { ...existing, side });
}

/* ---------------- targeting: who the current-turn figure is aiming at, and whose turn it is ---------------- */

/** Who figure `attackerId` is currently targeting, or null. Not enforced to only be meaningful for the current-turn figure — overlay.js only ever offers the UI to
 * set it for whoever currently has the turn, but reading it back doesn't care who's asking. */
export function targetOf(attackerId) {
  return api()?.stage.ext.get(attackerId, MODULE_ID)?.targetId ?? null;
}

/** GM only (stage.ext.set already enforces this). Preserves the figure's own side — see setSide's note. `targetId` of `null` clears it. */
export function setTarget(attackerId, targetId) {
  const existing = api()?.stage.ext.get(attackerId, MODULE_ID) ?? {};
  api()?.stage.ext.set(attackerId, MODULE_ID, { ...existing, targetId });
}

/* ---------------- persistent Discipline/Gift/Edge auras: effects the owner or GM toggles off by hand, not a timed flourish ---------------- */

/** Catalog preset ids (e.g. "core:presence") currently toggled on for this figure, or []. A successful Power roll offers to add one (see effects.js); it never
 * auto-clears on its own — only an explicit dock toggle removes it. Same per-figure stage.ext slot as side/targetId, same merge-preserving write. */
export function activePowersOf(figureId) {
  return api()?.stage.ext.get(figureId, MODULE_ID)?.powers ?? [];
}

/** GM only (stage.ext.set already enforces this). Preserves the figure's own side/targetId. */
export function setActivePowers(figureId, list) {
  const existing = api()?.stage.ext.get(figureId, MODULE_ID) ?? {};
  api()?.stage.ext.set(figureId, MODULE_ID, { ...existing, powers: [...new Set(list)] });
}

const CURRENT_TURN_SETTING = "currentTurnFigureId";

/** A single freeform, world-shared "whose turn is it" marker — no fixed initiative order, just whichever figure the GM last pointed at (or none). */
export const currentTurnOf = () => game.settings.get(MODULE_ID, CURRENT_TURN_SETTING) || null;

/** GM only, self-enforced here (a plain world setting isn't permission-gated by Foundry the way an embedded-document update is) — matches toggleActive()'s own
 * same-style guard in main.js/overlay.js. `figureId` falsy clears it. */
export async function setCurrentTurn(figureId) {
  if (!game.user.isGM) return;
  await game.settings.set(MODULE_ID, CURRENT_TURN_SETTING, figureId || "");
}
