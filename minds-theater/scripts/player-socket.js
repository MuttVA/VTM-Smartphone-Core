// Players' requests to the GM's screen. A player's screen cannot write the stage, so what a player does to their own portrait (wear another, change its look, move) is sent to the GM's screen,
// which checks it (player-access.js) and does it. Ownership is Foundry's own: a person is a player's if they own the Actor the person is. The GM who is connected and first in line does it, so it
// is done once. Needs "socket": true in module.json (read when the world is launched).

import { MODULE_ID, commitLive, getLiveState } from "./state.js";
import { buildMutation, checkAddSelf, normalizeAccess, capsFor } from "./player-access.js";
import { actorOfFigure, choicesFor } from "./suite.js";
import { actorEntry, makeFigure } from "./cast.js";
import { preloadPicture } from "./setlist.js";

export const CHANNEL = `module.${MODULE_ID}`;

/** What the GM allows (the world setting). */
export const getAccess = () => normalizeAccess(game.settings.get(MODULE_ID, "playerAccess"));

/** What I may do: everything for the GM, else what the GM has allowed me, or null. */
export function myCaps() {
  if (game.user.isGM) return { wear: true, look: true, move: true, art: true };
  return capsFor(getAccess(), game.user.id);
}

/** Is this person on the stage one of my Actors? */
export function iOwn(figure) {
  const actor = actorOfFigure(figure);
  return !!actor?.isOwner;
}

/** Ask the GM's screen to do something to one of my people (a player). Returns false if there is no GM to ask. */
export function requestOp(req) {
  if (game.user.isGM) return false;
  if (!game.users.activeGM) {
    ui.notifications.warn("Mind's Theater: the GM is not connected, so nothing can change on the stage right now.");
    return false;
  }
  game.socket.emit(CHANNEL, { type: "op", req });
  return true;
}

/** The GM's side: listen. */
export function registerSocket() {
  game.socket.on(CHANNEL, (msg, senderId) => {
    try {
      handle(msg, senderId);
    } catch (err) {
      console.error("Mind's Theater | a player's request failed:", err);
    }
  });
}

function handle(msg, senderId) {
  // Tonight's set list: the GM's screen asks every screen to load the next backdrop ahead (setlist.js)
  if (msg?.type === "preload") {
    if (game.users.get(senderId)?.isGM && typeof msg.src === "string") preloadPicture(msg.src);
    return;
  }
  if (!game.user.isGM || msg?.type !== "op") return;
  if (game.users.activeGM?.id !== game.user.id) return; // another GM is first in line
  const user = game.users.get(senderId);
  if (!user || user.isGM) return;
  const req = msg.req ?? {};
  if (req.op === "add-self") return addSelf(req, user);
  const figure = getLiveState().fg.find((f) => f.id === req.figureId);
  const result = buildMutation(req, {
    access: getAccess(),
    userId: user.id,
    figure,
    owns: (f) => !!actorOfFigure(f)?.testUserPermission(user, "OWNER"),
    choices: (f) => {
      const actor = actorOfFigure(f);
      return actor ? choicesFor(f, actor) : [];
    }
  });
  if (!result.ok) return console.warn(`Mind's Theater | ${user.name}'s request was not done: ${result.error}`);
  commitLive((s) => result.apply(s), { delay: 0 });
}

/** A player putting one of their own characters on the stage. */
function addSelf(req, user) {
  let actor = null;
  try {
    actor = typeof req.actorUuid === "string" ? fromUuidSync(req.actorUuid) : null;
  } catch (err) {
    actor = null;
  }
  const isActor = actor?.documentName === "Actor";
  const check = checkAddSelf({
    access: getAccess(),
    userId: user.id,
    ownsActor: isActor && !!actor.testUserPermission(user, "OWNER"),
    onStage: isActor && getLiveState().fg.some((f) => f.actorUuid === actor.uuid)
  });
  if (!check.ok) return console.warn(`Mind's Theater | ${user.name}'s request was not done: ${check.error}`);
  const entry = actorEntry(actor);
  if (!entry) return;
  commitLive((s) => {
    s.fg.push(makeFigure(s, entry, null));
  }, { delay: 0 });
}
