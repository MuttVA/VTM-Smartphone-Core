// Portrait suites: each Actor can have a set of portraits (calm, angry, hurt, in disguise...) kept on the Actor itself, to switch between on the stage. Each portrait can have its own look (size,
// where the feet stand, which way it faces, Cut-out or Shadow Box with everything about the box and what is behind it), and one of them is the Actor's default: the one the Actors picker shows and
// the one that arrives when the Actor is put on the stage. The rules are here, with no Foundry in them (see tools/suite-test.mjs, suite-back-test.mjs, suite-look-test.mjs); the editor is suite-view.js.

import { MODULE_ID, backOf, BOX_SHAPES, BOX_FRAMES, faceFlipFor, boxOf, defaultBox, defaultArrivals } from "./state.js";

export const SUITE_KEY = "portraits";
export const DEFAULT_KEY = "defaultPortrait";
export const MAX_PORTRAITS = 40;
const MYSTERY = /mystery-man|icons\/svg\//i;

/** Which way a portrait faces when it arrives. */
export const FACINGS = { center: "Face the middle", flip: "Always mirrored", asis: "As drawn" };

/** A readable name from a file name. */
export function niceName(src) {
  let base = String(src ?? "").split("/").pop().split("?")[0];
  try {
    base = decodeURIComponent(base);
  } catch (err) {
    // a stray percent sign: leave it
  }
  return base.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}

let counter = 0;
const newId = () => `p${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** The CSS for what is behind a portrait's picture where it is transparent: a color, a picture, or nothing (the dark card). */
export function backStyle(back) {
  const b = backOf({ back });
  if (b.kind === "color") return `background-color:${b.color}`;
  if (b.kind === "image") return `background-image:url('${String(b.src).replace(/['"\\\n]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`)}');background-size:cover;background-position:center`;
  return "";
}

// ---------------------------------------------------------------------------- a portrait's look

const clamp = (v, lo, hi) => {
  if (v === "" || v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : undefined;
};
const round = (n, d = 1) => (n === undefined ? undefined : Math.round(n * 10 ** d) / 10 ** d);

/**
 * A look read back safely: { mode, h, y, facing, box } where each is there only if it was chosen (what is not chosen is the stage's New Arrivals look). `box` has only what was chosen too:
 * shape, frame, color, cropX, cropY, zoom, shade, back (the dark card is the same as nothing chosen, so it is not kept). null if nothing was chosen.
 */
export function normalizeLook(raw) {
  if (!raw || typeof raw !== "object") return null;
  const look = {};
  if (raw.mode === "box" || raw.mode === "cutout") look.mode = raw.mode;
  const h = round(clamp(raw.h, 10, 160));
  if (h !== undefined) look.h = h;
  const y = round(clamp(raw.y, 30, 140));
  if (y !== undefined) look.y = y;
  if (FACINGS[raw.facing]) look.facing = raw.facing;
  const rb = raw.box;
  if (rb && typeof rb === "object") {
    const box = {};
    if (BOX_SHAPES[rb.shape]) box.shape = rb.shape;
    if (BOX_FRAMES[rb.frame]) box.frame = rb.frame;
    if (/^#[0-9a-f]{6}$/i.test(String(rb.color ?? ""))) box.color = rb.color;
    for (const [k, lo, hi, d] of [["cropX", 0, 100, 1], ["cropY", 0, 100, 1], ["zoom", 1, 4, 2], ["shade", 0, 1, 2]]) {
      const v = round(clamp(rb[k], lo, hi), d);
      if (v !== undefined) box[k] = v;
    }
    if (rb.back) {
      const b = backOf({ back: rb.back });
      if (b.kind !== "dark") box.back = b;
    }
    if (Object.keys(box).length) look.box = box;
  }
  return Object.keys(look).length ? look : null;
}

/** What the editor shows for a look: each thing as chosen, or else as New Arrivals has it. */
export function effectiveLook(look, arrivals) {
  const ar = { ...defaultArrivals(), ...(arrivals ?? {}) };
  const box = { ...defaultBox(), ...(ar.box ?? {}), ...(look?.box ?? {}) };
  box.back = backOf({ back: look?.box?.back });
  const y = look?.y ?? Number(ar.y ?? 100);
  // a box standing on the bottom edge would hide its lower border (see applyPortrait)
  return { mode: look?.mode ?? (ar.mode === "box" ? "box" : "cutout"), h: look?.h ?? Number(ar.h ?? 70), y: look?.mode === "box" && look.y === undefined && y > 95 ? 92 : y, facing: look?.facing ?? ar.facing ?? "center", box };
}

// ---------------------------------------------------------------------------- the suite

/** A saved suite read back safely: only portraits with a picture, one of each picture, each with an id, a name and (if it has one) its look, no more than MAX_PORTRAITS. */
export function normalizeSuite(raw) {
  const seenSrc = new Set();
  const seenId = new Set();
  const out = [];
  for (const p of Array.isArray(raw) ? raw : []) {
    const src = typeof p?.src === "string" ? p.src.trim() : "";
    if (!src || seenSrc.has(src)) continue;
    let id = typeof p.id === "string" && p.id ? p.id : newId();
    if (seenId.has(id)) id = newId();
    seenSrc.add(src);
    seenId.add(id);
    const entry = { id, name: String(p.name ?? "").trim().slice(0, 60) || niceName(src) || "Portrait", src };
    // what is behind the picture used to be kept as `back` on the portrait: it is part of its look now
    const look = normalizeLook({ ...(p.look ?? {}), box: { ...(p.back ? { back: p.back } : {}), ...(p.look?.box ?? {}) } });
    if (look) entry.look = look;
    out.push(entry);
    if (out.length >= MAX_PORTRAITS) break;
  }
  return out;
}

/** An actor's suite (the actor's own portrait is separate: see choicesFor). */
export const suiteOf = (actor) => normalizeSuite(actor?.flags?.[MODULE_ID]?.[SUITE_KEY]);

/** The actor's own portrait, when it is a real picture. */
export function actorArt(actor) {
  return { portrait: actor?.img && !MYSTERY.test(actor.img) ? actor.img : "" };
}

/**
 * The Actor's default portrait: { key, name, src, id?, look?, explicit }. `key` is "portrait" (their own) or a suite portrait's id. It is the one chosen in the portrait window, else their
 * own portrait. null if they have no real picture at all.
 */
export function defaultPortraitOf(actor) {
  const art = actorArt(actor);
  const suite = suiteOf(actor);
  const find = (key) => {
    if (key === "portrait") return art.portrait ? { key, name: "Actor portrait", src: art.portrait } : null;
    const p = suite.find((x) => x.id === key);
    return p ? { key, id: p.id, name: p.name, src: p.src, ...(p.look ? { look: p.look } : {}) } : null;
  };
  const wanted = actor?.flags?.[MODULE_ID]?.[DEFAULT_KEY];
  const chosen = typeof wanted === "string" && wanted ? find(wanted) : null;
  if (chosen) return { ...chosen, explicit: true };
  const fallback = find("portrait");
  return fallback ? { ...fallback, explicit: false } : null;
}

/**
 * Everything a stage figure of this actor can wear: [{ key, name, src, look, current }]. The actor's portrait first (if it is a real picture), then the suite. A picture that is
 * in two places appears once. `current` marks the one the figure wears now.
 */
export function choicesFor(figure, actor) {
  const art = actorArt(actor);
  const list = [];
  const seen = new Set();
  const add = (key, name, src, look) => {
    if (!src || seen.has(src)) return;
    seen.add(src);
    list.push({ key, name, src, look, back: look?.box?.back, current: figure?.src === src });
  };
  add("portrait", "Actor portrait", art.portrait);
  for (const p of suiteOf(actor)) add(p.id, p.name, p.src, p.look);
  return list;
}

/** Add a portrait: returns { list, added } (nothing is added if that picture is already there or the suite is full). */
export function addPortrait(list, { src, name } = {}) {
  const current = normalizeSuite(list);
  const clean = typeof src === "string" ? src.trim() : "";
  if (!clean || current.some((p) => p.src === clean) || current.length >= MAX_PORTRAITS) return { list: current, added: false };
  return { list: [...current, { id: newId(), name: String(name ?? "").trim() || niceName(clean) || "Portrait", src: clean }], added: true };
}

/** Change a portrait's look: `patch` has what to change ({ mode, h, y, facing, box: { shape, ... back } }); a value of undefined/null puts that one back to the stage's way, `box: null` all of the box's. */
export const setLook = (list, id, patch) => normalizeSuite(list).map((p) => {
  if (p.id !== id) return p;
  const { look: old, ...rest } = p;
  const merged = { ...(old ?? {}), ...patch };
  if (patch.box === null) delete merged.box;
  else if (patch.box) merged.box = { ...(old?.box ?? {}), ...patch.box };
  for (const k of Object.keys(merged)) if (merged[k] === undefined || merged[k] === null) delete merged[k];
  if (merged.box) for (const k of Object.keys(merged.box)) if (merged.box[k] === undefined || merged.box[k] === null) delete merged.box[k];
  const look = normalizeLook(merged);
  return look ? { ...rest, look } : rest;
});

/** Put a portrait's look back to the stage's usual one. */
export const clearLook = (list, id) => setLook(list, id, { mode: null, h: null, y: null, facing: null, box: null });

/** Choose what is behind a portrait: back is { kind: "dark" | "color" | "image", color, src }. The dark card is the same as nothing chosen. */
export const setPortraitBack = (list, id, back) => setLook(list, id, { box: { back: backOf({ back }).kind === "dark" ? null : back } });

/** The same background for every portrait in the suite. */
export const setAllBacks = (list, back) => normalizeSuite(list).reduce((acc, p) => setPortraitBack(acc, p.id, back), normalizeSuite(list));

/**
 * A stage figure wears a portrait: its picture changes, and if the portrait is one of the suite's, its look comes with it: what was chosen (size, where the feet stand, facing, Cut-out or Shadow
 * Box, the box's settings) and what is behind it (a portrait with nothing chosen puts the dark card back). The actor's own portrait, which is not in the suite, leaves the figure
 * as it is. Call inside commit().
 */
export function applyPortrait(figure, entry) {
  if (!entry?.src) return figure;
  figure.src = entry.src;
  figure.kind = /\.(webm|mp4|m4v|ogv)(\?|$)/i.test(entry.src) ? "video" : "image";
  if (entry.id) {
    const look = entry.look ?? {};
    if (look.mode) figure.mode = look.mode;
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
    const box = { ...boxOf(figure), ...(look.box ?? {}) };
    box.back = backOf({ back: look.box?.back });
    figure.box = box;
    // a box standing on the bottom edge would hide its lower border
    if (look.mode === "box" && look.y === undefined && Number(figure.y ?? 100) > 95) figure.y = 92;
  }
  return figure;
}

export const renamePortrait = (list, id, name) => normalizeSuite(list).map((p) => (p.id === id && String(name ?? "").trim() ? { ...p, name: String(name).trim().slice(0, 60) } : p));
export const removePortrait = (list, id) => normalizeSuite(list).filter((p) => p.id !== id);

/** Move a portrait up (-1) or down (+1) the list. */
export function movePortrait(list, id, delta) {
  const out = normalizeSuite(list);
  const i = out.findIndex((p) => p.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

// ---------------------------------------------------------------------------- 0.26.0: many at once, copy and paste, drag to reorder, their own art

/** Drag to reorder: put portrait `id` just before `beforeId` (null or unknown: at the end). */
export function reorderPortrait(list, id, beforeId) {
  const out = normalizeSuite(list);
  const i = out.findIndex((p) => p.id === id);
  if (i < 0 || id === beforeId) return out;
  const [moved] = out.splice(i, 1);
  const j = beforeId ? out.findIndex((p) => p.id === beforeId) : -1;
  out.splice(j < 0 ? out.length : j, 0, moved);
  return out;
}

/** Take several out at once. */
export const removePortraits = (list, ids) => { const drop = new Set(ids); return normalizeSuite(list).filter((p) => !drop.has(p.id)); };

/** A portrait's look given exactly (what it had is replaced; null: back to the stage's usual look). */
export const replaceLook = (list, id, look) => normalizeSuite(list).map((p) => {
  if (p.id !== id) return p;
  const { look: _old, ...rest } = p;
  const clean = normalizeLook(look ? JSON.parse(JSON.stringify(look)) : null);
  return clean ? { ...rest, look: clean } : rest;
});

/** The same look on several portraits (a copied look, or the selected portrait's). */
export const lookToMany = (list, ids, look) => ids.reduce((acc, id) => replaceLook(acc, id, look), normalizeSuite(list));

/** The same background behind several portraits. */
export const backToMany = (list, ids, back) => ids.reduce((acc, id) => setPortraitBack(acc, id, back), normalizeSuite(list));

/** The ids from `a` to `b` in the suite's order, both included (Shift-click). */
export function rangeOf(list, a, b) {
  const ids = normalizeSuite(list).map((p) => p.id);
  const i = ids.indexOf(a), j = ids.indexOf(b);
  if (j < 0) return [];
  if (i < 0) return [b];
  return ids.slice(Math.min(i, j), Math.max(i, j) + 1);
}

/**
 * Is a Library picture this Actor's own art? The Athenaeum names pictures after the person ("Iaxus", "Iaxus 2", "Rafael Serrat 3"), so: its name, or its file's name, is the Actor's
 * full name or first name, alone or followed by a number (or by more words that start with the full name). "Iaxusine" and "Bruna's Iaxus" are not.
 */
export function isTheirArt(entry, actorName) {
  const full = String(actorName ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!full) return false;
  const first = full.split(" ")[0];
  const names = [String(entry?.name ?? ""), niceName(String(entry?.src ?? ""))].map((s) => s.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " "));
  const re = (n) => new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s+\\d+)?$`);
  return names.some((n) => n && (re(full).test(n) || re(first).test(n) || n.startsWith(full + " ")));
}

/** The Actor a stage figure came from, if it still exists. */
export function actorOfFigure(figure) {
  if (!figure?.actorUuid) return null;
  try {
    return fromUuidSync(figure.actorUuid) ?? null;
  } catch (err) {
    return null;
  }
}

/** Keep the suite on the Actor (GM, or the Actor's owner). */
export async function saveSuite(actor, list) {
  if (!game.user.isGM && !actor?.isOwner) throw new Error("Only the GM and the Actor's owner can change its portraits.");
  const clean = normalizeSuite(list);
  if (clean.length) await actor.setFlag(MODULE_ID, SUITE_KEY, clean);
  else await actor.unsetFlag(MODULE_ID, SUITE_KEY);
  return clean;
}

/** Keep which portrait is the Actor's default (GM, or the Actor's owner): "portrait" or a suite portrait's id; "" puts it back to their own portrait. */
export async function saveDefault(actor, key) {
  if (!game.user.isGM && !actor?.isOwner) throw new Error("Only the GM and the Actor's owner can change its portraits.");
  if (key) await actor.setFlag(MODULE_ID, DEFAULT_KEY, String(key));
  else await actor.unsetFlag(MODULE_ID, DEFAULT_KEY);
}
