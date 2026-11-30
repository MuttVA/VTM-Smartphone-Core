// Small previews for the Library. A Library picture can be huge, and a card that showed the picture itself loaded and decoded all of it just to draw it small: opening a folder of
// fifty places froze Foundry. Now each picture gets a small preview once (made on the GM's screen, in the background, one at a time, only for the cards that come into view), saved as
// a .webp file in "<upload folder>/_thumbs/", and kept on the Library entry as `thumb` (with its shape, `aspect`). Cards show the preview; the full picture is only loaded to put it
// on the stage or to look at it large. Videos keep their own lazy loading.

import { MODULE_ID, getLibrary, saveLibrary } from "./state.js";
import { FP, ensureFolder, uploadSource } from "./library.js";

export const THUMB_MAX = { w: 480, h: 360 };

/** The size a preview is drawn at: the picture's shape, within `max`. */
export function thumbSize(w, h, max = THUMB_MAX) {
  if (!(w > 0 && h > 0)) return { w: max.w, h: max.h };
  const k = Math.min(1, max.w / w, max.h / h);
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

const isVideo = (e) => e?.kind === "video" || /\.(webm|mp4|m4v|ogv)(\?|$)/i.test(e?.src ?? "");
/** Does this picture still need a preview made? */
export const needsThumb = (e) => !!e?.src && !isVideo(e) && !e.thumb;

/** Make one picture's preview: { thumb, aspect }, or null. */
const makeThumb = (entry) => makePreview(entry.src, entry.id);

/** Make a small preview of any picture, saved as "<upload folder>/_thumbs/<stem>.webp": { thumb, aspect }, or null. */
export async function makePreview(src, stem) {
  // the file itself, decoded and shrunk by the browser off the page's thread (a big picture decoded on the page held Foundry still for a moment each time)
  const file0 = await (await fetch(src)).blob();
  let bmp = await createImageBitmap(file0, { resizeWidth: THUMB_MAX.w, resizeQuality: "medium" }); // the height follows the picture's shape
  const aspect = bmp.width / bmp.height;
  if (!(aspect > 0)) return null;
  const { w, h } = thumbSize(bmp.width, bmp.height);
  if (w !== bmp.width || h !== bmp.height) {
    // a tall picture: fit it to the height as well
    bmp.close?.();
    bmp = await createImageBitmap(file0, { resizeWidth: w, resizeHeight: h, resizeQuality: "medium" });
  }
  const cv = new OffscreenCanvas(w, h);
  cv.getContext("2d").drawImage(bmp, 0, 0);
  bmp.close?.();
  const blob = await cv.convertToBlob({ type: "image/webp", quality: 0.82 });
  if (!blob) return null;
  const source = uploadSource();
  const dir = `${String(game.settings.get(MODULE_ID, "uploadFolder") || "minds-theater").replace(/^\/+|\/+$/g, "")}/_thumbs`;
  await ensureFolder(source, dir);
  const file = new File([blob], `${stem}.webp`, { type: "image/webp" });
  const res = await FP().upload(source, dir, file, {}, { notify: false });
  const path = res?.path ?? (typeof res === "string" ? res : `${dir}/${stem}.webp`);
  return { thumb: path, aspect: Math.round(aspect * 1000) / 1000 };
}

/* ---------------------------------------------------------------- the queue: one at a time, newest wish first */

const queue = []; // entry ids, the next one first
const tried = new Set();
const made = new Map(); // id -> { thumb, aspect }, waiting to be saved
let running = false;
let saveTimer = null;
let listeners = new Set();

/** Ask for previews of these pictures (the cards now in view). Only on the GM's screen (the previews are files, and the Library is the GM's). */
export function wantThumbs(entries) {
  if (!game.user?.isGM || !game.user.can?.("FILES_UPLOAD")) return;
  for (const e of entries ?? []) {
    if (!needsThumb(e) || tried.has(e.id)) continue;
    const at = queue.indexOf(e.id);
    if (at >= 0) queue.splice(at, 1);
    queue.unshift(e.id); // what came into view last is made first
  }
  pump();
}

/** How many previews are waiting to be made (for the progress line). */
export const thumbsWaiting = () => queue.length + (running ? 1 : 0);
/** Called after each batch is saved (the panel draws again), and after every preview (progress). */
export const onThumbs = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const tell = (kind) => listeners.forEach((fn) => { try { fn(kind); } catch { /* a listener that fails is skipped */ } });

async function pump() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const id = queue.shift();
      tried.add(id);
      const e = getLibrary().find((x) => x.id === id);
      if (!needsThumb(e)) continue;
      try {
        const r = await makeThumb(e);
        if (r) made.set(id, r);
      } catch (err) {
        console.warn(`${MODULE_ID} | couldn't make a preview of ${e.name}`, err);
      }
      tell("progress");
      if (made.size >= 6) await flush(); // save in batches, so the panel is not drawn again for every picture
      await new Promise((r) => setTimeout(r, 30)); // breathe between pictures
    }
  } finally {
    running = false;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 200);
  }
}

async function flush() {
  if (!made.size) return;
  const batch = new Map(made);
  made.clear();
  await saveLibrary(getLibrary().map((e) => (batch.has(e.id) ? { ...e, ...batch.get(e.id) } : e)));
  tell("saved");
}

/** The picture a card shows: the preview if there is one; else null (the card shows a placeholder and asks for one). Videos and pictures with no preview yet are null. */
export const thumbOf = (e) => e?.thumb || null;

/* ---------------------------------------------------------------- previews of other pictures (the Scenes tab's scenes that have no thumbnail of their own) */

// Kept in the world setting "previews": { "<picture path>": "<preview path>" }. One at a time, on the GM's screen, only for the cards in view.
const pQueue = [];
const pTried = new Set();
let pRunning = false;
const pMade = {};
let pTimer = null;

/** The preview made for this picture, or "". */
export function previewOf(src) {
  try {
    return game.settings.get(MODULE_ID, "previews")?.[src] ?? "";
  } catch {
    return "";
  }
}

/** Ask for previews of these pictures (paths). */
export function wantPreviews(srcs) {
  if (!game.user?.isGM || !game.user.can?.("FILES_UPLOAD")) return;
  for (const src of srcs ?? []) {
    if (!src || isVideo({ src }) || pTried.has(src) || previewOf(src)) continue;
    if (!pQueue.includes(src)) pQueue.unshift(src);
  }
  pPump();
}

const stemOf = (src) => {
  let h = 0;
  for (const ch of String(src)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return `scene-${(h >>> 0).toString(36)}`;
};

async function pPump() {
  if (pRunning) return;
  pRunning = true;
  try {
    while (pQueue.length) {
      const src = pQueue.shift();
      pTried.add(src);
      try {
        const r = await makePreview(src, stemOf(src));
        if (r?.thumb) pMade[src] = r.thumb;
      } catch (err) {
        console.warn(`${MODULE_ID} | couldn't make a preview of ${src}`, err);
      }
      await new Promise((r) => setTimeout(r, 30));
    }
  } finally {
    pRunning = false;
    clearTimeout(pTimer);
    pTimer = setTimeout(pFlush, 200);
  }
}

async function pFlush() {
  const keys = Object.keys(pMade);
  if (!keys.length) return;
  const next = { ...(game.settings.get(MODULE_ID, "previews") ?? {}) };
  for (const k of keys) (next[k] = pMade[k]), delete pMade[k];
  await game.settings.set(MODULE_ID, "previews", next);
}
