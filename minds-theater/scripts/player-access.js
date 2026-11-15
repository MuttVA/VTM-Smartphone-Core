// Players managing their own portraits: what the GM allows, and what a player's request may do. The players' screens cannot write the stage (it is the GM's), so a request goes to the GM's screen,
// which checks it here before doing anything: is this player allowed, is this person theirs, is what they ask for within limits. The rules are here with no Foundry in them (see
// tools/player-access-test.mjs); main.js and player-socket.js do the sending and the asking of Foundry who owns what.

import { boxOf, backOf, faceFlipFor, pruneGroups, ENTRANCES } from "./state.js";
import { applyPortrait, normalizeLook } from "./suite.js";

/** The things a player can be allowed: change which portrait they wear, change how it looks (and show or hide themselves, their layer and entrance), move themselves (and put themselves on the stage or leave it), raise a hand for the spotlight, add new art to their suite. */
export const CAPABILITIES = {
  wear: "Change which portrait they wear",
  look: "Customize how it looks (size, facing, Cut-out or Shadow Box, frame and crop)",
  move: "Move themselves around the stage, and put themselves on it or leave it",
  hand: "Raise a hand to ask for the spotlight",
  art: "Add new art to their portrait suite"
};

export const DEFAULT_ACCESS = () => ({ enabled: false, users: {}, wear: true, look: true, move: true, hand: true, art: true });

/** A saved setting read back safely. `users` holds a yes or no per player; a player not in it has what the master switch says. */
export function normalizeAccess(raw) {
  const base = DEFAULT_ACCESS();
  if (!raw || typeof raw !== "object") return base;
  base.enabled = !!raw.enabled;
  for (const k of Object.keys(CAPABILITIES)) if (typeof raw[k] === "boolean") base[k] = raw[k];
  if (raw.users && typeof raw.users === "object") for (const [id, v] of Object.entries(raw.users)) if (typeof v === "boolean") base.users[String(id)] = v;
  return base;
}

/** What this player may do: { wear, look, move, art }, or null if they may do nothing (the switch is off, or they are turned off). */
export function capsFor(access, userId) {
  const a = normalizeAccess(access);
  if (!a.enabled || a.users[userId] === false) return null;
  const caps = Object.fromEntries(Object.keys(CAPABILITIES).map((k) => [k, !!a[k]]));
  return Object.values(caps).some(Boolean) ? caps : null;
}

export const can = (access, userId, cap) => !!capsFor(access, userId)?.[cap];

// ---------------------------------------------------------------------------- limits on what a player may ask for

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const num = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? undefined : Number(v));

/** A picture address a player may put behind their portrait: a path or a web address, not a script or an inline blob. */
export function safeSrc(src) {
  const s = typeof src === "string" ? src.trim() : "";
  if (!s || s.length > 600 || /^(javascript|data|vbscript|file):/i.test(s) || /[\n\r]/.test(s)) return "";
  return s;
}

/** The part of a look a player may set, kept within sensible limits: { mode, h, y, facing, box } with only what was asked for. */
export function playerLook(raw) {
  const look = normalizeLook(raw);
  if (!look) return null;
  if (look.h !== undefined) look.h = clamp(look.h, 15, 120);
  if (look.y !== undefined) look.y = clamp(look.y, 40, 110);
  if (look.box?.back) {
    const src = look.box.back.kind === "image" ? safeSrc(look.box.back.src) : "";
    if (look.box.back.kind === "image" && !src) delete look.box.back;
    else if (look.box.back.kind === "image") look.box.back = { ...look.box.back, src };
  }
  return look;
}

/** Put a look on a person (call inside commit): what is in `look` changes, the rest stays. */
export function applyLookPatch(figure, look) {
  if (!look) return figure;
  if (look.mode) {
    figure.mode = look.mode;
    if (look.mode === "box") {
      figure.box = boxOf(figure);
      if (look.y === undefined && Number(figure.y ?? 100) > 95) figure.y = 92; // a box on the bottom edge would hide its lower border
    }
  }
  if (look.h !== undefined) figure.h = look.h;
  if (look.y !== undefined) figure.y = look.y;
  if (look.facing === "flip") {
    figure.flip = true;
    figure.faceMiddle = false;
  } else if (look.facing === "asis") {
    figure.flip = false;
    figure.faceMiddle = false;
  } else if (look.facing === "center") {
    figure.faceMiddle = true;
    figure.flip = faceFlipFor(figure);
  }
  if (look.box) {
    const box = { ...boxOf(figure), ...look.box };
    box.back = look.box.back ? backOf({ back: look.box.back }) : boxOf(figure).back;
    figure.box = box;
  }
  return figure;
}

/**
 * A player's request, checked. `req`: { op, figureId, ... } where op is
 *   "wear" { src }            wear a portrait of their own suite (or their own portrait)
 *   "look" { patch }          change how it looks (see playerLook)
 *   "flip" · "face-middle"    turn them round, or have them face the middle by themselves
 *   "move" { x, y }           move
 * `ctx`: { access, userId, figure (the person as it is now, or undefined), owns(figure) (is this person this player's), choices(figure) (what the person may wear: [{ key, src, look }]) }.
 * Gives { ok: true, apply(state) } (call inside commit) or { ok: false, error }.
 */
export function buildMutation(req, { access, userId, figure, owns = () => false, choices = () => [] } = {}) {
  const no = (error) => ({ ok: false, error });
  if (!req || typeof req !== "object") return no("not a request");
  const caps = capsFor(access, userId);
  if (!caps) return no("players cannot manage portraits right now");
  if (!figure) return no("that person is not on the stage");
  if (!owns(figure)) return no("that is not their person");
  const id = figure.id;
  const on = (fn) => ({ ok: true, apply: (s) => { const f = s.fg.find((a) => a.id === id); if (f) fn(f, s); } });

  switch (req.op) {
    case "wear": {
      if (!caps.wear) return no("changing portraits is not allowed");
      const src = typeof req.src === "string" ? req.src : "";
      const choice = choices(figure).find((c) => c.src === src);
      if (!choice) return no("they do not have that portrait");
      const entry = choice.key === "portrait" || choice.key === "token" || !choice.key ? { src } : { id: choice.key, src, look: choice.look };
      return on((f) => applyPortrait(f, entry));
    }
    case "look": {
      if (!caps.look) return no("customizing is not allowed");
      const look = playerLook(req.patch);
      if (!look) return no("nothing to change");
      return on((f) => applyLookPatch(f, look));
    }
    case "flip":
      if (!caps.look) return no("customizing is not allowed");
      return on((f) => {
        if (f.faceMiddle) {
          // they face the middle by themselves: Flip corrects which way this picture's art is drawn, and facing the middle stays on
          f.flipBase = !f.flipBase;
          f.flip = faceFlipFor(f);
        } else f.flip = !f.flip;
      });
    case "face-middle":
      if (!caps.look) return no("customizing is not allowed");
      return on((f) => {
        f.faceMiddle = !f.faceMiddle;
        if (f.faceMiddle) f.flip = faceFlipFor(f);
      });
    case "hand":
      if (!caps.hand) return no("asking for the spotlight is not allowed");
      return on((f) => {
        if (req.on) f.handRaised = true;
        else delete f.handRaised;
      });
    case "state": {
      if (!caps.look) return no("customizing is not allowed");
      if (!["shown", "hidden", "receded"].includes(req.state)) return no("not a way to show themselves");
      return on((f, s) => {
        f.state = req.state;
        if (req.state !== "shown" && s.focusId === f.id) s.focusId = null;
      });
    }
    case "layer": {
      if (!caps.look) return no("customizing is not allowed");
      if (req.dir !== "front" && req.dir !== "back") return no("not a layer");
      return on((f, s) => {
        const i = s.fg.findIndex((a) => a.id === f.id);
        s.fg.splice(i, 1);
        if (req.dir === "front") s.fg.push(f);
        else s.fg.unshift(f);
        s.fg.forEach((a, k) => (a.z = k));
      });
    }
    case "enter": {
      if (!caps.look) return no("customizing is not allowed");
      if (!Object.hasOwn(ENTRANCES, req.value)) return no("not an entrance");
      return on((f) => {
        f.enter = req.value;
      });
    }
    case "remove":
      if (!caps.move) return no("leaving the stage is not allowed");
      return on((f, s) => {
        s.fg = s.fg.filter((a) => a.id !== f.id);
        if (s.focusId === f.id) s.focusId = null;
        s.fg.forEach((a, k) => (a.z = k));
        pruneGroups(s);
      });
    case "move": {
      if (!caps.move) return no("moving is not allowed");
      const x = num(req.x);
      const y = num(req.y);
      if (x === undefined || y === undefined) return no("no place to move to");
      return on((f) => {
        f.x = Math.round(clamp(x, -5, 105) * 10) / 10;
        f.y = Math.round(clamp(y, 30, 140) * 10) / 10;
        if (f.faceMiddle) f.flip = faceFlipFor(f);
      });
    }
    default:
      return no("unknown request");
  }
}

/**
 * A player putting one of their own Actors on the stage. `ctx`: { access, userId, ownsActor (does this player own the Actor), onStage (is the Actor already there) }.
 * Gives { ok: true } or { ok: false, error }; the caller makes the person (see player-socket.js).
 */
export function checkAddSelf({ access, userId, ownsActor = false, onStage = false } = {}) {
  const caps = capsFor(access, userId);
  if (!caps || !(caps.move || caps.wear)) return { ok: false, error: "players cannot put themselves on the stage right now" };
  if (!ownsActor) return { ok: false, error: "that is not their character" };
  if (onStage) return { ok: false, error: "they are already on the stage" };
  return { ok: true };
}
