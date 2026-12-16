// The Library's Foundry side: the Actors' names for pictures named by a code, a picture's small preview (thumbs.js makes them), the recently used pictures (per screen), the
// favourites and the GM's "this is a background / a person", and finding the place a background belongs to (its Day / Night twin).
// The rules are lib-rules.js.

import { MODULE_ID, getLibrary, saveLibrary, getFolders } from "./state.js";
import { normPath, pushRecent, withFav, isFav, placeOf, twinOf } from "./lib-rules.js";
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


/** Picture path -> the name of an Actor whose picture it is (its own, its token's, or one in its portrait suite). */
export function actorNames() {
  const out = new Map();
  for (const a of chronicleActors()) {
    const add = (src) => { if (src && !out.has(normPath(src))) out.set(normPath(src), a.name); };
    add(a.img);
    add(a.prototypeToken?.texture?.src);
    for (const p of a.flags?.[MODULE_ID]?.portraits ?? []) add(p?.src);
  }
  return out;
}

/** The small preview of a picture in the Library (by its path), or "". */
export function libThumb(src) {
  const n = normPath(src);
  return getLibrary().find((e) => e.thumb && normPath(e.src) === n)?.thumb ?? "";
}

/* ---------------------------------------------------------------- favourites, background or person, recent */

const patchEntry = async (id, fn) => {
  const list = getLibrary();
  const k = list.findIndex((e) => e.id === id);
  if (k < 0) return null;
  list[k] = fn(list[k]);
  await saveLibrary(list);
  return list[k];
};
export const toggleFav = (id) => patchEntry(id, (e) => withFav(e, !isFav(e)));
/** "bg", "person", or null (back to its shape). */
export const setRole = (id, role) => patchEntry(id, (e) => { const n = { ...e }; if (role) n.role = role; else delete n.role; return n; });

export const recentPics = () => {
  try {
    return game.settings.get(MODULE_ID, "recentPics") ?? [];
  } catch {
    return [];
  }
};
export const noteRecent = (src) => game.settings.set(MODULE_ID, "recentPics", pushRecent(recentPics(), src));

/** On the GM's screen, after every change of the stage: a new background or a new person on it goes to the front of the recently used. */
export function trackRecent(prev, next) {
  if (!game.user.isGM || !next) return;
  const before = new Set((prev?.fg ?? []).map((f) => f.src));
  const fresh = [];
  if (next.bg?.src && next.bg.src !== prev?.bg?.src) fresh.push(next.bg.src);
  for (const f of next.fg ?? []) if (f.src && !before.has(f.src)) fresh.push(f.src);
  if (!fresh.length) return;
  let list = recentPics();
  for (const s of fresh.reverse()) list = pushRecent(list, s);
  game.settings.set(MODULE_ID, "recentPics", list);
}

/* ---------------------------------------------------------------- the place a background belongs to */

/** The Library place a picture is a version of: { place, entry } (its folder read as a place), or null. */
export function placeOfSrc(src) {
  if (!src) return null;
  const lib = getLibrary();
  const entry = lib.find((e) => normPath(e.src) === normPath(src));
  if (!entry?.folder || !getFolders().some((f) => f.id === entry.folder)) return null;
  const place = placeOf(lib.filter((e) => e.folder === entry.folder));
  return place ? { place, entry } : null;
}

/** The background's other time of day: { entry, night } of its twin, or null. */
export function twinOfSrc(src) {
  const p = placeOfSrc(src);
  if (!p) return null;
  const t = twinOf(p.place, p.entry.id);
  return t ? { entry: t.entry, night: t.night, isNight: !!p.place.versions.find((v) => v.entry.id === p.entry.id)?.night } : null;
}

/** Inside a commit: put the background's night (or day) version up, if it has one. True if it changed. */
export function swapToTime(s, wantNight) {
  if (!s?.bg?.src) return false;
  const t = twinOfSrc(s.bg.src);
  if (!t || t.isNight === !!wantNight) return false;
  s.bg = { ...s.bg, src: t.entry.src, name: t.entry.name, kind: t.entry.kind ?? s.bg.kind };
  return true;
}
