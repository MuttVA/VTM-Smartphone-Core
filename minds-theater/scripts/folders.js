// The Scenes tab's folders in Foundry: the master folders (world setting "masterFolders", Las Vegas by Night's fifteen by default), making a folder path in the Foundry Scene folders
// or in the Library when something is first put there, and renaming or deleting a folder in both at once. The rules are in folder-rules.js.

import { MODULE_ID, getFolders, saveFolders, getLibrary, saveLibrary, randomId } from "./state.js";
import { SEP, splitPath, pathKey, masterOf, folderTree, folderChoices, guessFolder, resolveSaveFolder } from "./folder-rules.js";
import { isBackdropEntry, backdropCardOf } from "./scenes-rules.js";

export { guessFolder, resolveSaveFolder, pathKey, splitPath };

const MASTER_COLOR = "#7a0f1c";
const lower = (s) => String(s ?? "").trim().toLowerCase();

/** The master folders ({ name, words }). */
export function getMaster() {
  let names = [];
  try { names = game.settings.get(MODULE_ID, "masterFolders"); } catch { /* not registered yet */ }
  return masterOf(names);
}

/** The Foundry Scene folders as plain records for the rules. */
export const sceneFolderRecords = () => game.folders.filter((f) => f.type === "Scene").map((f) => ({ id: f.id, name: f.name, parent: f.folder?.id ?? null, color: f.color?.css ?? f.color ?? "" }));

/** Every folder as a choice for a dropdown, in the Scenes tab's order: [{ path, name, depth, master }]. */
export function allFolderChoices() {
  const libFolders = getFolders();
  const cards = getLibrary().filter(isBackdropEntry).map((e) => backdropCardOf(e, { folders: libFolders }));
  return folderChoices({ sceneFolders: sceneFolderRecords(), libFolders, cards, master: getMaster() });
}

/** The tree the Scenes tab draws. */
export const treeOf = (cards, { searching = false } = {}) => folderTree({ sceneFolders: sceneFolderRecords(), libFolders: getFolders(), cards, master: getMaster(), searching });

/** The Foundry Scene folder at `path`, made (with the folders above it) if it isn't there. Returns its id, or null for no path. Foundry keeps folders at most four deep. */
export async function sceneFolderFor(path) {
  const names = splitPath(path).slice(0, 4);
  let parent = null;
  for (const [i, name] of names.entries()) {
    let f = game.folders.find((x) => x.type === "Scene" && (x.folder?.id ?? null) === parent && lower(x.name) === lower(name));
    if (!f) {
      const m = i === 0 ? getMaster().findIndex((x) => lower(x.name) === lower(name)) : -1;
      f = await Folder.create({ name, type: "Scene", folder: parent, ...(m >= 0 ? { sort: (m + 1) * 1000, color: MASTER_COLOR } : {}) });
    }
    parent = f?.id ?? parent;
  }
  return parent;
}

/** The Library folder at `path`, made (with the folders above it) if it isn't there. Returns its id, or null for no path. */
export async function libFolderFor(path) {
  const names = splitPath(path);
  if (!names.length) return null;
  const folders = getFolders();
  let parent = null;
  let changed = false;
  for (const name of names) {
    let f = folders.find((x) => (x.parent ?? null) === parent && lower(x.name) === lower(name));
    if (!f) {
      f = { id: randomId(), name, parent, created: Date.now() };
      folders.push(f);
      changed = true;
    }
    parent = f.id;
  }
  if (changed) await saveFolders(folders);
  return parent;
}

/** The Foundry Scene folder and the Library folder at a path, where they exist. */
export function twinsOf(path) {
  const key = pathKey(path);
  const scene = game.folders.find((f) => f.type === "Scene" && pathKey(sceneNames(f)) === key) ?? null;
  const folders = getFolders();
  const libF = folders.find((f) => pathKey(libNames(f.id, folders)) === key) ?? null;
  return { scene, lib: libF };
}
const sceneNames = (f) => { const out = []; for (let x = f, i = 0; x && i < 12; x = x.folder, i++) out.unshift(x.name); return out; };
const libNames = (id, folders) => { const out = []; for (let x = folders.find((f) => f.id === id), i = 0; x && i < 12; x = folders.find((f) => f.id === x.parent), i++) out.unshift(x.name); return out; };

/** Rename a folder: the Foundry Scene folder and the Library folder with that path both. */
export async function renamePath(path, name) {
  const n = String(name ?? "").trim();
  if (!n) return;
  const { scene, lib: libF } = twinsOf(path);
  if (scene) await scene.update({ name: n });
  if (libF) {
    const folders = getFolders();
    const f = folders.find((x) => x.id === libF.id);
    if (f) { f.name = n; await saveFolders(folders); }
  }
}

/** Delete a folder in both places. What was in it (scenes, backdrops, folders) moves up a level; nothing else is deleted. */
export async function deletePath(path) {
  const { scene, lib: libF } = twinsOf(path);
  if (scene) await Folder.deleteDocuments([scene.id], { deleteSubfolders: false, deleteContents: false });
  if (libF) {
    const folders = getFolders();
    const up = libF.parent ?? null;
    for (const f of folders) if (f.parent === libF.id) f.parent = up;
    await saveFolders(folders.filter((f) => f.id !== libF.id));
    const entries = getLibrary();
    let moved = false;
    for (const e of entries) if (e.folder === libF.id) { e.folder = up; moved = true; }
    if (moved) await saveLibrary(entries);
  }
}

/** How many things a folder holds (scenes and Library pictures, in it and below). */
export function countIn(path) {
  const key = pathKey(path);
  const under = (p) => { const k = pathKey(p); return k === key || k.startsWith(`${key}${SEP}`); };
  const scenes = game.scenes.filter((s) => s.folder && under(sceneNames(s.folder))).length;
  const folders = getFolders();
  const pics = getLibrary().filter((e) => e.folder && under(libNames(e.folder, folders))).length;
  return { scenes, pics };
}

/** Master folders that aren't in the Foundry Scene folders yet. */
export const missingMaster = () => getMaster().filter((m) => !game.folders.some((f) => f.type === "Scene" && !f.folder && lower(f.name) === lower(m.name)));

/** Make the master folders as Foundry Scene folders (the ones missing), in their order, and put the existing ones in order too. GM. Returns how many were made. */
export async function ensureMasterFolders() {
  if (!game.user.isGM) return 0;
  const master = getMaster();
  const make = [];
  const fix = [];
  master.forEach((m, i) => {
    const f = game.folders.find((x) => x.type === "Scene" && !x.folder && lower(x.name) === lower(m.name));
    if (!f) make.push({ name: m.name, type: "Scene", folder: null, sort: (i + 1) * 1000, color: MASTER_COLOR });
    else if (f.sort !== (i + 1) * 1000) fix.push({ _id: f.id, sort: (i + 1) * 1000 });
  });
  if (make.length) await Folder.createDocuments(make);
  if (fix.length) await Folder.updateDocuments(fix);
  return make.length;
}

/** On the GM's first start with this version: make the master folders once (after that, only from the Scenes tab, so a folder you delete stays deleted). */
export async function masterFoldersOnce() {
  if (!game.user.isGM) return;
  if (game.users.activeGM && game.users.activeGM !== game.user) return;
  let made = 0;
  try { made = game.settings.get(MODULE_ID, "masterMade"); } catch { return; }
  if (made >= 1) return;
  const n = await ensureMasterFolders();
  await game.settings.set(MODULE_ID, "masterMade", 1);
  if (n) ui.notifications.info(`Mind's Theater: made the ${n} master scene folders for the chronicle. They're at the top of the Scenes tab and in the Scenes sidebar.`);
}
