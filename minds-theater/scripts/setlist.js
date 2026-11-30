// Tonight's set list: the backdrops and scenes the GM means to use tonight, in order. It sits at the top of the Scenes tab and in the live bar (Previous / Next), and Scene Scout and
// Night Desk can add to it and run it. Going to one makes its picture the Theater's backdrop, and the one after it is loaded ahead on every screen (the GM's and the players'), so the
// cut is instant instead of a big picture arriving piece by piece.
//
// Kept in the world setting "setList": { items: [{ id, kind: "backdrop" | "scene", src, name, sceneId? }], at: index of the one showing, or -1 }.
// It is separate from the Acts (which are saved stages with their cast and mood); a set list item is only a picture.
// The rules (top) have no Foundry in them: tests/minds-theater-setlist-test.mjs.

import { MODULE_ID } from "./state.js";
import { scenePicture } from "./scene-picture.js";

const clean = (src) => (typeof src === "string" ? src.trim().replace(/^\/+/, "") : "");
const str = (v, max = 80) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const newId = () => `sl${Math.random().toString(36).slice(2, 10)}`;

/* ---------------- rules ---------------- */

/** A set list read back safely: items with a picture (or a scene) only, ids unique, `at` inside the list or -1. */
export function normalizeSetList(raw, { makeId = newId } = {}) {
  const items = [];
  const ids = new Set();
  for (const it of Array.isArray(raw?.items) ? raw.items : []) {
    if (!it || typeof it !== "object") continue;
    const kind = it.kind === "scene" ? "scene" : "backdrop";
    const src = clean(it.src);
    const sceneId = kind === "scene" && typeof it.sceneId === "string" ? it.sceneId : null;
    if (!src && !sceneId) continue;
    let id = typeof it.id === "string" && it.id ? it.id : makeId();
    while (ids.has(id)) id = makeId();
    ids.add(id);
    items.push({ id, kind, src, name: str(it.name) || "Untitled", ...(sceneId ? { sceneId } : {}) });
  }
  const at = Number.isInteger(raw?.at) && raw.at >= 0 && raw.at < items.length ? raw.at : -1;
  return { items, at };
}

/** The same picture (or the same scene) is only on the list once. */
const sameAs = (a, b) => (a.sceneId && b.sceneId ? a.sceneId === b.sceneId : !!a.src && clean(a.src) === clean(b.src));

/** Add items at the end (or before index `before`). Ones already on the list are skipped. Returns { list, added }. */
export function addItems(list, items, { before = null, makeId = newId } = {}) {
  const out = normalizeSetList(list, { makeId });
  const fresh = [];
  for (const raw of items ?? []) {
    const one = normalizeSetList({ items: [raw] }, { makeId }).items[0];
    if (!one || out.items.some((x) => sameAs(x, one)) || fresh.some((x) => sameAs(x, one))) continue;
    if (out.items.some((x) => x.id === one.id) || fresh.some((x) => x.id === one.id)) one.id = makeId();
    fresh.push(one);
  }
  const at = before == null || before < 0 || before > out.items.length ? out.items.length : before;
  const showing = out.items[out.at]?.id;
  out.items.splice(at, 0, ...fresh);
  out.at = showing ? out.items.findIndex((x) => x.id === showing) : -1;
  return { list: out, added: fresh.length };
}

/** Take an item off. The one showing stays the one showing (or none, if it was the one taken off). */
export function removeItem(list, id) {
  const out = normalizeSetList(list);
  const showing = out.items[out.at]?.id;
  out.items = out.items.filter((x) => x.id !== id);
  out.at = showing && showing !== id ? out.items.findIndex((x) => x.id === showing) : -1;
  return out;
}

/** Move an item to index `to` (in the list as it is after taking it out). */
export function moveItem(list, id, to) {
  const out = normalizeSetList(list);
  const from = out.items.findIndex((x) => x.id === id);
  if (from < 0) return out;
  const showing = out.items[out.at]?.id;
  const [it] = out.items.splice(from, 1);
  const k = Math.max(0, Math.min(out.items.length, Number(to) || 0));
  out.items.splice(k, 0, it);
  out.at = showing ? out.items.findIndex((x) => x.id === showing) : -1;
  return out;
}

/** The index one step from the one showing (dir 1 = next, -1 = previous), or -1 at either end. Nothing showing yet: Next is the first. */
export function stepIndex(list, dir) {
  const n = list?.items?.length ?? 0;
  if (!n) return -1;
  const at = Number.isInteger(list.at) ? list.at : -1;
  if (at < 0) return dir > 0 ? 0 : -1;
  const k = at + (dir > 0 ? 1 : -1);
  return k >= 0 && k < n ? k : -1;
}

/** The item that would come after `index` (what to load ahead), or null. */
export const upNext = (list, index) => list?.items?.[(Number.isInteger(index) ? index : -1) + 1] ?? null;

/* ---------------- the store (Foundry) ---------------- */

export const getSetList = () => normalizeSetList(game.settings.get(MODULE_ID, "setList"));
export const saveSetList = (list) => game.settings.set(MODULE_ID, "setList", normalizeSetList(list));

/** The picture an item shows now: a scene's own picture (it may have changed since it was added), else the saved path. */
export function itemPicture(item) {
  if (item?.kind === "scene" && item.sceneId) {
    const sc = game.scenes?.get(item.sceneId);
    const pic = sc ? scenePicture(sc) : "";
    if (pic) return pic;
  }
  return clean(item?.src);
}

/** Add to tonight's list (GM). Returns how many were added. */
export async function addToSetList(items, opts = {}) {
  if (!game.user.isGM) return 0;
  const { list, added } = addItems(getSetList(), Array.isArray(items) ? items : [items], opts);
  if (added) await saveSetList(list);
  return added;
}

/** Make item `index` the Theater's backdrop, mark it as showing, and load the next one ahead everywhere. */
export async function goToItem(index) {
  const list = getSetList();
  const item = list.items[index];
  if (!item) return false;
  const src = itemPicture(item);
  if (!src) {
    ui.notifications.warn(`Mind's Theater: “${item.name}” has no picture any more.`);
    return false;
  }
  game.modules.get(MODULE_ID)?.api?.setBackground?.(src, item.name);
  list.at = index;
  await saveSetList(list);
  const next = upNext(list, index);
  if (next) preloadEverywhere(itemPicture(next));
  return true;
}

/** Previous / Next. Returns false at either end. */
export async function stepSetList(dir) {
  const k = stepIndex(getSetList(), dir);
  return k >= 0 ? goToItem(k) : false;
}

/* ---------------- loading ahead ---------------- */

const kept = new Map(); // src -> the element holding it (a few, so the browser keeps them decoded)
const isVideo = (src) => /\.(webm|mp4|m4v|ogv)(\?|$)/i.test(src ?? "");

/** Load a picture (or the start of a video) into this screen's cache, so showing it later is instant. */
export function preloadPicture(src) {
  const s = clean(src);
  if (!s || kept.has(s) || /^(javascript|data):/i.test(s)) return;
  let el;
  if (isVideo(s)) {
    el = document.createElement("video");
    el.preload = "auto";
    el.muted = true;
    el.src = s;
    el.load?.();
  } else {
    el = new Image();
    el.decoding = "async";
    el.src = s;
    el.decode?.().catch(() => {});
  }
  kept.set(s, el);
  while (kept.size > 4) {
    const [oldest, old] = kept.entries().next().value;
    kept.delete(oldest);
    if (old?.tagName === "VIDEO") old.removeAttribute("src");
  }
}

/** Load it ahead on this screen and on every player's screen (they get it through the module's socket). */
export function preloadEverywhere(src) {
  const s = clean(src);
  if (!s) return;
  preloadPicture(s);
  try {
    game.socket?.emit(`module.${MODULE_ID}`, { type: "preload", src: s });
  } catch {
    /* no socket: the GM's own screen still has it */
  }
}
