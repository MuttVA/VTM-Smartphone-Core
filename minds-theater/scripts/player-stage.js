// Letting a player adjust their OWN figure on stage (position, size, Shadow Box crop/zoom, which portrait they are wearing) when the GM has turned that on (Settings → Mind's Theater →
// "Players manage their own portraits"). The stage itself stays one GM-authoritative document (see state.js's commit()), so a player's change is sent to the GM over the socket and the GM's
// own client applies it — trusting the table, the GM side only checks the setting is on, not who sent it.

import { MODULE_ID, commit, commitLive, getState, boxOf, faceTheMiddle } from "./state.js";
import { choicesFor, actorOfFigure, applyPortrait, canEditSuite } from "./suite.js";
import { actorEntry, makeFigure, figureOp } from "./cast.js";

const CHANNEL = `module.${MODULE_ID}`;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v)));

/** Right-click figure-menu actions a player may use on their own figure — the rest (spotlight, Cut-out/Shadow Box, portrait, group, "use for new arrivals", the GM panel,
 * removing a whole group) stay director-level and are never accepted from this relay, even if one were somehow sent. */
const PLAYER_OPS = new Set(["show", "hide", "recede", "flip", "size-up", "size-down", "front", "back", "enter", "remove"]);

/** Figure steering uses the same permission as the Suite editor: the GM, or the Actor's owner once player access is on. */
export const canSteerFigure = canEditSuite;

/** Whichever of this user's owned figures `id` is (null if it is not theirs, or they may not steer it). */
export function ownFigure(id) {
  const f = getState().fg.find((f) => f.id === id);
  return f && canSteerFigure(actorOfFigure(f)) ? f : null;
}

/**
 * Change one of `actor`'s figures on stage: "position" {x,y}, "resize" {h}, "crop" {cropX,cropY}, "zoom" {zoom}, "hand" {on} (raise/lower asking for the spotlight), "wear"
 * {key} (a suite portrait's id, or "portrait" for their own), or "figureOp" {op, value} (one of PLAYER_OPS, dispatched through cast.js's figureOp — the same right-click-menu
 * actions the GM uses, restricted to a safe subset). The GM applies it directly; a player sends it to the GM to apply. `figureId`, when given, scopes the change to that one
 * figure — needed for everything except "wear" and "addSelf", which are deliberately left unscoped: wearing a portrait applies wherever that Actor currently stands (matching
 * the Suite editor's "Use on stage"), and adding yourself has no existing figure to scope to yet.
 */
export function requestFigureChange(actor, kind, payload, figureId = null) {
  if (!actor?.uuid) return;
  if (game.user.isGM) return applyFigureChange(actor.uuid, kind, payload, figureId);
  if (!canSteerFigure(actor)) return;
  game.socket.emit(CHANNEL, { kind, actorUuid: actor.uuid, userId: game.user.id, payload, figureId });
}

/** Put `actor` on stage themselves, if they aren't already there. The GM does it directly; a player sends it to the GM to apply. */
export function requestAddSelf(actor) {
  requestFigureChange(actor, "addSelf", {});
}

/** `live: true` is for a change relayed from a player — it must land on the live stage everyone sees, never inside a GM's unrelated private rehearsal draft. A GM acting directly
 * (e.g. the Suite editor's "Use on stage") keeps the normal commit(), which respects an in-progress rehearsal the same way every other GM action does. */
function applyFigureChange(actorUuid, kind, payload = {}, figureId = null, { live = false } = {}) {
  (live ? commitLive : commit)((s) => {
    if (kind === "addSelf") {
      if (s.fg.some((f) => f.actorUuid === actorUuid)) return; // already on stage
      let actor = null;
      try {
        actor = fromUuidSync(actorUuid);
      } catch (err) {
        return;
      }
      const entry = actor && actorEntry(actor);
      if (entry) s.fg.push(makeFigure(s, entry, null));
      return;
    }
    if (kind === "figureOp") {
      if (!figureId || !PLAYER_OPS.has(payload.op)) return;
      const f = s.fg.find((x) => x.id === figureId);
      if (f?.actorUuid === actorUuid) figureOp(s, figureId, payload.op, payload.value);
      return;
    }
    for (const f of s.fg) {
      if (f.actorUuid !== actorUuid) continue;
      if (figureId && f.id !== figureId) continue;
      if (kind === "position" && Number.isFinite(Number(payload.x)) && Number.isFinite(Number(payload.y))) {
        f.x = clamp(payload.x, -10, 110);
        f.y = clamp(payload.y, 10, 140);
      } else if (kind === "resize" && Number.isFinite(Number(payload.h))) {
        f.h = clamp(payload.h, 10, 160);
      } else if (kind === "crop" && Number.isFinite(Number(payload.cropX)) && Number.isFinite(Number(payload.cropY))) {
        f.box = { ...boxOf(f), cropX: clamp(payload.cropX, 0, 100), cropY: clamp(payload.cropY, 0, 100) };
      } else if (kind === "zoom" && Number.isFinite(Number(payload.zoom))) {
        f.box = { ...boxOf(f), zoom: clamp(payload.zoom, 1, 4) };
      } else if (kind === "hand") {
        f.handRaised = !!payload.on;
      } else if (kind === "wear" && payload.key) {
        const actor = actorOfFigure(f);
        const entry = choicesFor(f, actor).find((c) => c.key === payload.key);
        if (entry) applyPortrait(f, entry);
      }
    }
    faceTheMiddle(s);
  });
}

/** GM only: listen for players' requests and apply them once the setting is on. Call once at ready. */
export function registerPlayerStageSocket() {
  game.socket.on(CHANNEL, (msg) => {
    if (!game.user.isGM || !msg || typeof msg !== "object") return;
    if (!game.settings.get(MODULE_ID, "playerPortraitAccess")) return;
    applyFigureChange(msg.actorUuid, msg.kind, msg.payload ?? {}, msg.figureId ?? null, { live: true });
  });
}
