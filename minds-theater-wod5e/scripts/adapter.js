// Reading an Actor's native wod5e resources and keeping Battle Mode's own per-figure data (which side they're on) — no Foundry writes except setSide, and no dice here at
// all. Field paths are verified against the installed wod5e 5.3.16 source, not guessed: see the plan for exact citations.

import { faceTheMiddle } from "/modules/minds-theater/scripts/state.js";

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

/** A real vampire: wod5e files ghouls (and ghoul or vampire Quick SPCs) under the "vampire" game line, so `gamesystem === "vampire"` alone also catches every
 * ghoul. Only Kindred have Hunger, frenzy, Rouse checks, Messy Criticals and halved Superficial damage. */
export const isKindred = (actor) => !!actor && (actor.type === "vampire" || (actor.type === "spc" && actor.system?.spcType === "vampire"));

/** A ghoul: a full Ghoul actor or a Quick SPC whose type is ghoul. Ghouls use Disciplines but have no Hunger. */
export const isGhoul = (actor) => !!actor && (actor.type === "ghoul" || (actor.type === "spc" && actor.system?.spcType === "ghoul"));

/** A Quick SPC (wod5e's "spc" actor type): no Attributes or Skills, only Physical/Social/Mental pools and a few exceptional pools. */
export const isQuickSpc = (actor) => actor?.type === "spc";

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
  const out = { gameLine, visible, kindred: isKindred(actor), ghoul: isGhoul(actor), spc: isQuickSpc(actor) };
  if (!actor || !visible) return out;
  const s = actor.system ?? {};
  // .value on these is derived (max - (aggravated + superficial/2)) every prepare pass; the boxes are drawn from max/aggravated/superficial directly, never .value.
  out.health = { max: s.health?.max ?? 0, aggravated: s.health?.aggravated ?? 0, superficial: s.health?.superficial ?? 0 };
  out.willpower = { max: s.willpower?.max ?? 0, aggravated: s.willpower?.aggravated ?? 0, superficial: s.willpower?.superficial ?? 0 };
  if (gameLine === "vampire") {
    // Ghouls share the vampire game line (Disciplines) but have no Hunger and don't frenzy.
    if (out.kindred) {
      out.hunger = { value: s.hunger?.value ?? 0, max: s.hunger?.max ?? 5 };
      out.frenzy = !!s.frenzyActive;
    }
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

/* ---------------- formation: Ally / Enemy / Neutral ---------------- */

/** Internal keys stay ally/enemy/neutral so existing saved sides keep working; the labels are what the table sees. */
export const SIDES = { ally: "Coterie", enemy: "Opposition", neutral: "Bystander" };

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

/** Aura keys (a Discipline/Gift/Edge key like "presence"; older saves may hold "core:presence", see auras.js's auraKey) currently toggled on for this figure, or []. A successful Power roll offers to add one (see auras.js); it never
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

/** The world-shared "whose turn is it" marker: the figure id, or null. Next/turn-strip order lives in turnOrderOf() below. */
export const currentTurnOf = () => game.settings.get(MODULE_ID, CURRENT_TURN_SETTING) || null;

/** GM only, self-enforced here (a plain world setting isn't permission-gated by Foundry the way an embedded-document update is) — matches toggleActive()'s own
 * same-style guard in main.js/overlay.js. `figureId` falsy clears it. */
export async function setCurrentTurn(figureId) {
  if (!game.user.isGM) return;
  await game.settings.set(MODULE_ID, CURRENT_TURN_SETTING, figureId || "");
}

/* ---------------- turn order and rounds ---------------- */

const TURN_ORDER_SETTING = "turnOrder";
const ROUND_SETTING = "round";

/** The round number, 0 when no fight is running. */
export const roundOf = () => Number(game.settings.get(MODULE_ID, ROUND_SETTING)) || 0;

/** The fighters (Coterie and Opposition, never Bystanders) in turn order: the GM's saved order first, then anyone not in it yet, Coterie before Opposition,
 * in stage order. Figures no longer on stage simply drop out. */
export function turnOrderOf(figures) {
  const fighters = figures.filter((f) => sideOf(f.id) !== "neutral");
  const saved = game.settings.get(MODULE_ID, TURN_ORDER_SETTING) ?? [];
  const byId = new Map(fighters.map((f) => [f.id, f]));
  const ordered = saved.filter((id) => byId.has(id)).map((id) => byId.get(id));
  const rest = fighters.filter((f) => !saved.includes(f.id));
  rest.sort((a, b) => (sideOf(a.id) === "ally" ? 0 : 1) - (sideOf(b.id) === "ally" ? 0 : 1));
  return [...ordered, ...rest];
}

/** GM only. `ids` is the full new order. */
export async function setTurnOrder(ids) {
  if (!game.user.isGM) return;
  await game.settings.set(MODULE_ID, TURN_ORDER_SETTING, [...new Set(ids)]);
}

/** The Begin line-up, in stage percent (x = portrait center, y = feet; 100 is the bottom edge). Each side stands in its own neat grid: the Coterie centered a
 * quarter of the way across, the Opposition three quarters across, Bystanders in a narrower grid at the back of the middle. Up to `cols` per row, rows step
 * back (higher on screen, drawn behind) as a side grows, and a short last row is centered under the rest. */
const GRIDS = {
  ally: { x: 25, y: 70, cols: 3, colGap: 12, rowGap: 9, z: 60 },
  enemy: { x: 75, y: 70, cols: 3, colGap: 12, rowGap: 9, z: 60 },
  neutral: { x: 50, y: 54, cols: 3, colGap: 7, rowGap: 6, z: 20 }
};

function gridSpots(ids, g) {
  const out = [];
  ids.forEach((id, i) => {
    const row = Math.floor(i / g.cols);
    const inRow = Math.min(g.cols, ids.length - row * g.cols);
    const col = i % g.cols;
    out.push([id, { x: g.x + (col - (inRow - 1) / 2) * g.colGap, y: g.y - row * g.rowGap, z: g.z - row * 10 + col }]);
  });
  return out;
}

/** GM only. Lines the stage up for a fight in one stage write, each side in its own grid (turn order runs left to right, front row first). Only position and
 * stacking change; everyone can still be dragged anywhere afterwards. */
export function arrangeBySide(figures) {
  if (!game.user.isGM) return;
  const order = turnOrderOf(figures).map((f) => f.id);
  const rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length);
  const ids = (side) => figures.filter((f) => sideOf(f.id) === side).map((f) => f.id).sort((a, b) => rank(a) - rank(b));
  const spots = new Map(["ally", "enemy", "neutral"].flatMap((side) => gridSpots(ids(side), GRIDS[side])));
  api()?.update((s) => {
    for (const f of s.fg) {
      const spot = spots.get(f.id);
      if (spot) Object.assign(f, spot);
    }
    faceTheMiddle(s); // anyone set to face the middle turns toward the other side
  });
}

/** GM only. Passes the turn to the next fighter; wrapping past the last one starts a new round. Starts the fight at round 1 if none is running, and Begin
 * (no fight running yet) lines everyone up by side first. */
export async function nextTurn(figures) {
  if (!game.user.isGM) return;
  const order = turnOrderOf(figures);
  if (!order.length) return;
  if (!roundOf()) arrangeBySide(figures);
  const current = currentTurnOf();
  const idx = order.findIndex((f) => f.id === current);
  let round = roundOf() || 1;
  let next = order[0];
  if (idx >= 0 && idx < order.length - 1) next = order[idx + 1];
  else if (idx === order.length - 1) round += 1;
  if (round !== roundOf()) await game.settings.set(MODULE_ID, ROUND_SETTING, round);
  await setCurrentTurn(next.id);
}

/** GM only. Ends the fight: no one's turn, round back to 0. Sides, targets and the saved order are kept for the next fight. */
export async function endFight() {
  if (!game.user.isGM) return;
  await game.settings.set(MODULE_ID, ROUND_SETTING, 0);
  await setCurrentTurn(null);
}
