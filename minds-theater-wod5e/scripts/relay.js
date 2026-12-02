// Battle Mode's own socket channel — separate from base Mind's Theater's own player-stage.js relay (module.minds-theater), since this is Battle Mode-only data and
// there's no reason to couple the two modules' socket protocols together. Both kinds share it, dispatched by `kind`:
//  - "set-target": a player asking the GM to set/clear who their owned figure is targeting (stage.ext.set is GM-authoritative, so a non-GM client's own setTarget()
//    call would silently no-op — this is the same shape as player-stage.js's own figure-move/crop/wear relay).
//  - "set-powers": the same, for a figure's persistent Discipline auras (auras.js).
//  - "grapple": the same, for a Grapple that really moves the attacker onto its target, or a Release (strikes.js).
//  - "strike": the roller's client telling every OTHER client to play a resolved brawl strike (strikes.js). Everyone receives this one, not just the GM.
// Validation for "set-target" mirrors player-stage.js's own relay exactly: resolve the figure, confirm its actorUuid matches the claimed one. No heavier sender
// authentication than that — matching this module's established trust model (the same relay already ships unauthenticated beyond that check).

import { MODULE_ID, setTarget, setActivePowers } from "./adapter.js";
import { setGrapple } from "./strikes.js";

// 0.20.0: Battle Mode's manifest never had "socket": true, so Foundry silently dropped every message on its own channel: defense prompts never reached the
// defender, players' targets never reached the GM, and strikes only played on the roller's screen. Messages now ride on Mind's Theater's channel, which is
// enabled (its own handler ignores anything that isn't {type: "op"}), tagged with `bm` so neither module mistakes the other's. Our own channel is still listened
// to, and the manifest now asks for it, in case Mind's Theater's channel is ever unavailable.
const OWN_CHANNEL = `module.${MODULE_ID}`;
const CHANNEL = "module.minds-theater";
const TAG = "bm";

function emit(msg) {
  game.socket.emit(CHANNEL, { [TAG]: MODULE_ID, ...msg });
}

const mtApi = () => game.modules.get("minds-theater")?.api ?? null;

function ownedFigure(figureId, actorUuid) {
  const f = mtApi()?.stage.figures().find((x) => x.id === figureId);
  return f && f.actorUuid === actorUuid ? f : null;
}

/** GM: applies directly. Player: sent to the GM to apply. One call site works for both — callers never need to branch on who's asking. */
export function requestSetTarget(actor, attackerFigureId, targetFigureId) {
  if (!actor?.uuid || !attackerFigureId) return;
  if (game.user.isGM) {
    if (ownedFigure(attackerFigureId, actor.uuid)) setTarget(attackerFigureId, targetFigureId || null);
    return;
  }
  emit({ kind: "set-target", actorUuid: actor.uuid, attackerFigureId, targetFigureId: targetFigureId || null });
}

/** GM: applies directly. Player: sent to the GM to apply — same shape as requestSetTarget. Used both to auto-add an aura on a successful Power roll and for
 * the dock's manual toggle-off; `list` is the figure's full new active-powers list, not a delta. */
export function requestSetActivePowers(actor, figureId, list) {
  if (!actor?.uuid || !figureId) return;
  if (game.user.isGM) {
    if (ownedFigure(figureId, actor.uuid)) setActivePowers(figureId, list);
    return;
  }
  emit({ kind: "set-powers", actorUuid: actor.uuid, figureId, list });
}

/** GM: applies directly. Player: sent to the GM. `targetFigureId` null releases the hold. */
export function requestGrapple(actor, figureId, targetFigureId) {
  if (!actor?.uuid || !figureId) return;
  if (game.user.isGM) {
    if (ownedFigure(figureId, actor.uuid)) setGrapple(figureId, targetFigureId || null);
    return;
  }
  emit({ kind: "grapple", actorUuid: actor.uuid, figureId, targetFigureId: targetFigureId || null });
}

const strikeHandlers = new Set();
export function onStrike(handler) {
  strikeHandlers.add(handler);
}
/** Tells every other client to play a strike the caller already played locally (Foundry doesn't echo a client's own emit back to it). */
export function broadcastStrike(payload) {
  emit({ ...payload, kind: "strike" });
}

const defendHandlers = new Set();
export function onDefend(handler) {
  defendHandlers.add(handler);
}
/** Asks the target's defender (one named client) to roll a defense against a resolved attack roll (strikes.js contests). */
export function broadcastDefend(contest) {
  emit({ ...contest, kind: "defend" });
}

/** Call once at ready, on every client. Every branch except "strike" is GM-only internally. */
export function registerRelay() {
  const seen = new Set(); // the same message can't arrive on both channels today, but never act on one twice
  const handle = (msg, own) => {
    if (!msg || typeof msg !== "object") return;
    if (!own && msg[TAG] !== MODULE_ID) return; // Mind's Theater's own traffic
    if (msg.kind === "set-target" || msg.kind === "set-powers" || msg.kind === "grapple") {
      // Only the first connected GM applies a player's request, so two GMs don't both write it.
      if (!game.user.isGM || (game.users.activeGM && game.users.activeGM.id !== game.user.id)) return;
    }
    const key = msg.id && msg.kind ? `${msg.kind}:${msg.phase ?? ""}:${msg.id}:${msg.attack ?? ""}:${msg.rev ?? ""}:${msg.side ?? ""}` : null;
    if (key) {
      if (seen.has(key)) return;
      seen.add(key);
      if (seen.size > 500) seen.clear();
    }
    if (msg.kind === "set-target") {
      if (!game.user.isGM) return;
      if (ownedFigure(msg.attackerFigureId, msg.actorUuid)) setTarget(msg.attackerFigureId, msg.targetFigureId || null);
    } else if (msg.kind === "set-powers") {
      if (!game.user.isGM) return;
      if (ownedFigure(msg.figureId, msg.actorUuid)) setActivePowers(msg.figureId, Array.isArray(msg.list) ? msg.list : []);
    } else if (msg.kind === "grapple") {
      if (!game.user.isGM) return;
      if (ownedFigure(msg.figureId, msg.actorUuid)) setGrapple(msg.figureId, msg.targetFigureId || null);
    } else if (msg.kind === "strike") {
      for (const handler of strikeHandlers) handler(msg);
    } else if (msg.kind === "defend") {
      for (const handler of defendHandlers) handler(msg);
    }
  };
  game.socket.on(CHANNEL, (msg) => {
    try { handle(msg, false); } catch (err) { console.error("Mind's Theater — Battle Mode | relay failed", err); }
  });
  game.socket.on(OWN_CHANNEL, (msg) => {
    try { handle(msg, true); } catch (err) { console.error("Mind's Theater — Battle Mode | relay failed", err); }
  });
}
