// Battle Mode's own socket channel — separate from base Mind's Theater's own player-stage.js relay (module.minds-theater), since this is Battle Mode-only data and
// there's no reason to couple the two modules' socket protocols together. Two unrelated things share it, dispatched by `kind`:
//  - "set-target": a player asking the GM to set/clear who their owned figure is targeting (stage.ext.set is GM-authoritative, so a non-GM client's own setTarget()
//    call would silently no-op — this is the same shape as player-stage.js's own figure-move/crop/wear relay).
//  - "play-fx": the GM/attacking player's client telling every OTHER client to play an already-hit-confirmed attack flourish — see effects.js. Unlike "set-target",
//    every connected client (not just the GM) needs to receive this one, so the listener below is registered unconditionally for everyone.
// Validation for "set-target" mirrors player-stage.js's own relay exactly: resolve the figure, confirm its actorUuid matches the claimed one. No heavier sender
// authentication than that — matching this module's established trust model (the same relay already ships unauthenticated beyond that check).

import { MODULE_ID, setTarget, setActivePowers } from "./adapter.js";

const CHANNEL = `module.${MODULE_ID}`;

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
  game.socket.emit(CHANNEL, { kind: "set-target", actorUuid: actor.uuid, attackerFigureId, targetFigureId: targetFigureId || null });
}

/** GM: applies directly. Player: sent to the GM to apply — same shape as requestSetTarget. Used both to auto-add a preset on a successful Power roll and for
 * the dock's manual toggle-off; `list` is the figure's full new active-powers list, not a delta. */
export function requestSetActivePowers(actor, figureId, list) {
  if (!actor?.uuid || !figureId) return;
  if (game.user.isGM) {
    if (ownedFigure(figureId, actor.uuid)) setActivePowers(figureId, list);
    return;
  }
  game.socket.emit(CHANNEL, { kind: "set-powers", actorUuid: actor.uuid, figureId, list });
}

/** effects.js registers to receive "play-fx"/"cancel-all" broadcasts here instead of listening to the socket itself, so this file stays the one place that
 * owns the channel. */
const fxHandlers = new Set();
export function onPlayFx(handler) {
  fxHandlers.add(handler);
}
const cancelHandlers = new Set();
export function onCancelAll(handler) {
  cancelHandlers.add(handler);
}

/** Tells every other connected client to play an already-resolved, already-hit-confirmed flourish (or, with `payload.replay: true`, to cosmetically replay
 * one — see effects.js's replayLast()). The caller plays it locally itself first — this is only for everyone else, since Foundry's socket relay doesn't echo
 * a client's own emit back to itself. */
export function broadcastPlayFx(payload) {
  game.socket.emit(CHANNEL, { kind: "play-fx", ...payload });
}

/** The GM's Skip-effects control: table-wide, not just the caller's own screen — a GM button that only cleared the GM's own screen wouldn't actually be
 * "Skip" for the table. Purely cosmetic; never touches mechanics. */
export function broadcastCancelAll() {
  game.socket.emit(CHANNEL, { kind: "cancel-all" });
}

/** Call once at ready, on every client (not just the GM) — "play-fx"/"cancel-all" have to reach players too. The "set-target" branch is still GM-only
 * internally. */
export function registerRelay() {
  game.socket.on(CHANNEL, (msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.kind === "set-target") {
      if (!game.user.isGM) return;
      if (ownedFigure(msg.attackerFigureId, msg.actorUuid)) setTarget(msg.attackerFigureId, msg.targetFigureId || null);
    } else if (msg.kind === "set-powers") {
      if (!game.user.isGM) return;
      if (ownedFigure(msg.figureId, msg.actorUuid)) setActivePowers(msg.figureId, Array.isArray(msg.list) ? msg.list : []);
    } else if (msg.kind === "play-fx") {
      for (const handler of fxHandlers) handler(msg);
    } else if (msg.kind === "cancel-all") {
      for (const handler of cancelHandlers) handler();
    }
  });
}
