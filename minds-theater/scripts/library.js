import { MODULE_ID, getLibrary, saveLibrary, getFolders, saveFolders, randomId } from "./state.js";
import { scenePicture } from "./scene-picture.js";
import { imageUrlFromDrop, entryFromWebImage } from "./web-drop.js";

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|svg)(\?|$)/i;
const VIDEO_EXT = /\.(webm|mp4|m4v|ogv)(\?|$)/i;

export function FP() {
  return foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
}

export function kindOf(src) {
  if (VIDEO_EXT.test(src)) return "video";
  if (IMAGE_EXT.test(src)) return "image";
  return null;
}

function niceName(src) {
  let file = String(src).split("/").pop().split("?")[0];
  try {
    file = decodeURIComponent(file);
  } catch {
    /* keep raw */
  }
  return file
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function uploadSource() {
  if (globalThis.ForgeVTT?.usingTheForge) return "forgevtt";
  return "data";
}

/** Add entries (by path) to the library, skipping duplicates. Returns how many were added. The library is a GM-owned world setting, so a non-GM quietly adds none — their own
 * caller (e.g. the portrait suite, adding a player's own art straight to their Actor) still gets back whatever it already had from the file itself. */
export async function addToLibrary(entries, { folder = null } = {}) {
  if (!game.user.isGM) return 0;
  const lib = getLibrary();
  const have = new Set(lib.map((e) => e.src));
  let added = 0;
  for (const e of entries) {
    if (!e?.src || have.has(e.src)) continue;
    const kind = e.kind ?? kindOf(e.src);
    if (!kind) continue;
    lib.unshift({
      id: randomId(),
      src: e.src,
      kind,
      name: e.name || niceName(e.src),
      tags: e.tags ?? [],
      folder: e.folder ?? folder ?? null,
      ...(e.role === "bg" || e.role === "person" ? { role: e.role } : {}),
      added: Date.now()
    });
    have.add(e.src);
    added++;
  }
  if (added) await saveLibrary(lib);
  return added;
}

/** Remove one entry (by id) or several (by an array of ids) from the library in one save. */
/** 0.27.2: these pictures are backdrops (they show in the Scenes tab), and go in `folder` when it is given. Returns how many were changed. */
export async function markBackdrops(srcs, { folder = null } = {}) {
  const want = new Set((srcs ?? []).filter(Boolean));
  if (!want.size || !game.user.isGM) return 0;
  const lib = getLibrary();
  let n = 0;
  for (const e of lib) {
    if (!want.has(e.src)) continue;
    if (e.role !== "bg" || (folder && e.folder !== folder)) {
      e.role = "bg";
      if (folder && e.folder !== folder) e.folder = folder;
      e.filedAt = Date.now();
      n++;
    }
  }
  if (n) await saveLibrary(lib);
  return n;
}

export async function removeFromLibrary(ids) {
  const set = new Set(Array.isArray(ids) ? ids : [ids]);
  await saveLibrary(getLibrary().filter((e) => !set.has(e.id)));
}

export async function renameInLibrary(id, name) {
  const lib = getLibrary();
  const e = lib.find((x) => x.id === id);
  if (e) {
    e.name = name;
    await saveLibrary(lib);
  }
}

/* -------------------------------------------- */
/*  Upload from your computer                   */
/* -------------------------------------------- */

export async function ensureFolder(source, path) {
  const parts = path.split("/").filter(Boolean);
  let cur = "";
  for (const p of parts) {
    cur = cur ? `${cur}/${p}` : p;
    try {
      await FP().createDirectory(source, cur, {});
    } catch {
      /* already exists */
    }
  }
}

/**
 * Upload local files into the Foundry data folder and add them to the library.
 * @param {FileList|File[]} files
 */
export async function uploadFiles(files, { onProgress, folder = null } = {}) {
  const list = [...files].filter((f) => kindOf(f.name));
  if (!list.length) {
    ui.notifications.warn("Mind's Theater: pick image (png, jpg, webp, gif) or video (webm, mp4) files.");
    return [];
  }
  const source = uploadSource();
  const dir = String(game.settings.get(MODULE_ID, "uploadFolder") || "minds-theater").replace(/^\/+|\/+$/g, "");
  await ensureFolder(source, dir);
  const entries = [];
  let i = 0;
  for (const file of list) {
    i++;
    onProgress?.(`Uploading ${i}/${list.length}: ${file.name}`);
    try {
      const res = await FP().upload(source, dir, file, {}, { notify: false });
      const path = res?.path ?? (typeof res === "string" ? res : `${dir}/${file.name}`);
      entries.push({ src: path, name: niceName(file.name) });
    } catch (err) {
      console.error("Mind's Theater | upload failed", err);
      ui.notifications.error(`Mind's Theater: couldn't upload ${file.name}.`);
    }
  }
  const added = await addToLibrary(entries, { folder });
  if (added) ui.notifications.info(`Mind's Theater: added ${added} item${added === 1 ? "" : "s"} to the library.`);
  return entries;
}

/* -------------------------------------------- */
/*  Pick from Foundry's files                   */
/* -------------------------------------------- */

export function pickFile() {
  return new Promise((resolve) => {
    const picker = new (FP())({
      type: "imagevideo",
      callback: (path) => resolve(path)
    });
    picker.render(true);
  });
}

/**
 * 0.28.0: pick character pictures from the suite's SPC portraits drawer
 * (Chronicle Core 0.7+, tokenizer/npc-images/SPCs), docked to `anchor`.
 * Falls back to Foundry's file picker without Core. Resolves an array of
 * paths (empty when cancelled).
 */
export async function pickPortraits(anchor, { multi = true, title = "SPC portraits" } = {}) {
  const api = game.modules.get("vtm-chronicle-core")?.active ? game.modules.get("vtm-chronicle-core")?.api?.portraits : null;
  if (!api?.available?.()) {
    const path = await pickFile();
    return path ? [path] : [];
  }
  const got = await api.pick({ anchor, title, multi, onOther: () => pickFile() });
  return [].concat(got ?? []).filter(Boolean);
}

export function pickFolder() {
  return new Promise((resolve) => {
    const picker = new (FP())({
      type: "folder",
      callback: (path) => resolve(path)
    });
    picker.render(true);
  });
}

/** Every image/video under `path` (and up to three sub-folder levels), each paired with the exact sub-folder it was found in. */
async function listFolder(source, path, depth = 0, out = []) {
  const dir = String(path).replace(/\/+$/, "");
  let res;
  try {
    res = await FP().browse(source, dir);
  } catch {
    return out;
  }
  for (const f of res.files ?? []) if (kindOf(f)) out.push({ src: f, dir });
  if (depth < 3) for (const d of res.dirs ?? []) await listFolder(source, d, depth + 1, out);
  return out;
}

/**
 * Add every image/video in a folder (and up to three sub-folder levels) into a new library folder named after it, keeping its sub-folders as library folders of their own
 * instead of flattening everything into one.
 */
export async function importFolder(path, { parent = null } = {}) {
  if (!path) return 0;
  const base = String(path).replace(/\/+$/, "");
  const sources = globalThis.ForgeVTT?.usingTheForge ? ["forgevtt", "forge-bazaar", "data"] : ["data", "public"];
  let entries = [];
  for (const s of sources) {
    entries = await listFolder(s, base);
    if (entries.length) break;
  }
  if (!entries.length) {
    ui.notifications.info("Mind's Theater: found 0 files, added 0 new.");
    return 0;
  }
  const root = (await createFolder(niceName(base) || "Imported", parent)).id;
  const byDir = new Map([[base, root]]);
  const folderFor = async (dir) => {
    if (byDir.has(dir)) return byDir.get(dir);
    const parentDir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : base;
    const parentId = await folderFor(parentDir);
    const f = await createFolder(niceName(dir) || "Folder", parentId);
    byDir.set(dir, f.id);
    return f.id;
  };
  const withFolders = [];
  for (const { src, dir } of entries) withFolders.push({ src, folder: await folderFor(dir) });
  const added = await addToLibrary(withFolders);
  ui.notifications.info(`Mind's Theater: found ${entries.length} file${entries.length === 1 ? "" : "s"}, added ${added} new.`);
  return added;
}

/* -------------------------------------------- */
/*  Drag & drop                                 */
/* -------------------------------------------- */

/**
 * Handle a drop: files from your computer, or actors / items / tiles / journal images from Foundry.
 * Adds everything to the library and returns the entries (with src/name/kind).
 */
export async function handleDrop(event, { onProgress, folder = null } = {}) {
  const dt = event.dataTransfer;
  if (dt?.files?.length) return withKinds(await uploadFiles(dt.files, { onProgress, folder }));
  let data;
  try {
    data = JSON.parse(dt.getData("text/plain"));
  } catch {
    // a picture dragged from a web browser (a link, an <img>, or an address): copied into the world when the site allows, else used by its address (see web-drop.js). Read now: what a
    // drop carries is gone once this handler has waited for anything.
    const url = imageUrlFromDrop(dt);
    const text = dt?.getData("text/plain");
    if (url) {
      const e = await entryFromWebImage(url, { folder });
      if (!e) return [];
      if (/^https?:/i.test(e.src)) await addToLibrary([e], { folder }); // a copy made in the world is already in the Library
      return withKinds([e]);
    }
    if (text && kindOf(text)) {
      await addToLibrary([{ src: text }], { folder });
      return withKinds([{ src: text }]);
    }
    return [];
  }
  const doc = data?.uuid ? await fromUuid(data.uuid) : null;
  const entries = [];
  if (doc?.documentName === "Actor") {
    if (doc.img) entries.push({ src: doc.img, name: doc.name });
    const tok = doc.prototypeToken?.texture?.src;
    if (tok && tok !== doc.img && !tok.includes("*")) entries.push({ src: tok, name: `${doc.name} (token)` });
  } else if (doc?.documentName === "Item" || doc?.documentName === "Scene") {
    const src = doc.documentName === "Scene" ? scenePicture(doc) : doc.img;
    if (src) entries.push({ src, name: doc.name });
  } else if (doc?.documentName === "Tile") {
    if (doc.texture?.src) entries.push({ src: doc.texture.src });
  } else if (doc?.documentName === "JournalEntryPage" && doc.src) {
    entries.push({ src: doc.src, name: doc.name });
  } else if (data?.src) entries.push({ src: data.src });
  await addToLibrary(entries, { folder });
  return withKinds(entries);
}

function withKinds(entries) {
  return entries
    .map((e) => ({ ...e, kind: e.kind ?? kindOf(e.src), name: e.name || niceName(e.src) }))
    .filter((e) => e.kind);
}

/* -------------------------------------------- */
/*  Folders                                     */
/* -------------------------------------------- */

export async function createFolder(name, parent = null) {
  const folders = getFolders();
  const f = { id: randomId(), name: String(name || "New Folder").trim() || "New Folder", parent: parent ?? null, created: Date.now() };
  folders.push(f);
  await saveFolders(folders);
  return f;
}

export async function renameFolder(id, name) {
  const folders = getFolders();
  const f = folders.find((x) => x.id === id);
  if (f && name?.trim()) {
    f.name = name.trim();
    await saveFolders(folders);
  }
}

/** `id` plus every folder nested under it, any number of levels deep. */
export function folderAndDescendants(id, folders = getFolders()) {
  const ids = [id];
  for (let i = 0; i < ids.length; i++) for (const f of folders) if (f.parent === ids[i]) ids.push(f.id);
  return ids;
}

/** Delete a folder, every sub-folder nested inside it, and every library entry filed under any of them
 * (removed from the library only — the underlying files stay in Foundry's data, same as removing a single picture). */
export async function deleteFolder(id) {
  const folders = getFolders();
  if (!folders.some((x) => x.id === id)) return;
  const doomed = new Set(folderAndDescendants(id, folders));
  await saveFolders(folders.filter((x) => !doomed.has(x.id)));
  const lib = getLibrary();
  const kept = lib.filter((e) => !doomed.has(e.folder));
  if (kept.length !== lib.length) await saveLibrary(kept);
}

/** Move library entries (and/or folders) into a folder (null = top level). */
export async function moveToFolder({ items = [], folders: folderIds = [] }, target = null) {
  if (items.length) {
    const lib = getLibrary();
    const now = Date.now();
    for (const e of lib) if (items.includes(e.id)) {
      if ((e.folder ?? null) !== (target ?? null)) e.filedAt = now; // 0.29.0: "Newest first" in the Scenes tab counts from when it came into this folder
      e.folder = target;
    }
    await saveLibrary(lib);
  }
  if (folderIds.length) {
    const folders = getFolders();
    // Never move a folder into itself or one of its own sub-folders
    const isInside = (fid, ancestor) => {
      let cur = folders.find((x) => x.id === fid);
      while (cur) {
        if (cur.id === ancestor) return true;
        cur = folders.find((x) => x.id === cur.parent);
      }
      return false;
    };
    for (const f of folders) if (folderIds.includes(f.id) && !(target && isInside(target, f.id))) f.parent = target;
    await saveFolders(folders);
  }
}

/** "Parent › Child" path for a folder id. */
export function folderPath(id, folders = getFolders()) {
  const names = [];
  let cur = folders.find((x) => x.id === id);
  let guard = 0;
  while (cur && guard++ < 20) {
    names.unshift(cur.name);
    cur = folders.find((x) => x.id === cur.parent);
  }
  return names;
}
