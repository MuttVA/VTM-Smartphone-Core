// Folders dropped or imported into the Library keep their shape: a folder with sub-folders becomes a Library folder with Library sub-folders, with each picture in the folder it was in, instead of one
// long list of pictures. The rules (turning paths into a tree, reading a dragged-in folder) are here with no Foundry in them; library.js does the uploading and filing.

/** Folders deeper than this are folded into the one at this depth (so a very deep tree stays usable). */
export const MAX_DEPTH = 8;
/** The most pictures taken from one drop. */
export const MAX_FILES = 5000;

const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });

export const emptyNode = (name = null) => ({ name, files: [], dirs: [] });

/** A name that is safe as a folder in Foundry's data (no slashes, no characters that break a web address). */
export const safeName = (s) => String(s ?? "").replace(/[\\/:*?"<>|#%]/g, "_").replace(/^\.+/, "").trim() || "folder";

/**
 * A tree from items that know where they were: `[{ parts: ["Villains", "Orcs", "grunt.png"], ...whatever }]` (the last part is the file's own name). The root has `name: null`; every other node
 * is a folder `{ name, files: [items], dirs: [nodes] }`. A folder only exists if there is a picture in it or below it. `keep(item)` says which items count (the others are left out).
 */
export function treeFromParts(items, keep = () => true, maxDepth = MAX_DEPTH) {
  const root = emptyNode();
  for (const it of items ?? []) {
    if (!it?.parts?.length || !keep(it)) continue;
    let node = root;
    for (const name of it.parts.slice(0, -1).slice(0, maxDepth)) {
      let next = node.dirs.find((d) => d.name === name);
      if (!next) {
        next = emptyNode(name);
        node.dirs.push(next);
      }
      node = next;
    }
    node.files.push(it);
  }
  return sortTree(root);
}

function sortTree(node) {
  node.dirs.sort((a, b) => natural(a.name, b.name));
  node.files.sort((a, b) => natural(a.parts?.at(-1), b.parts?.at(-1)));
  node.dirs.forEach(sortTree);
  return node;
}

/** How many pictures are in a tree, and how many folders. */
export const countFiles = (node) => node.files.length + node.dirs.reduce((n, d) => n + countFiles(d), 0);
export const countDirs = (node) => node.dirs.reduce((n, d) => n + 1 + countDirs(d), 0);

/** Every item in a tree, in order. */
export const allFiles = (node) => [...node.files, ...node.dirs.flatMap(allFiles)];

/** Fold everything below `depth` levels into the folder at that level (for trees that are not built from paths). */
export function limitDepth(node, depth = MAX_DEPTH, level = 0) {
  if (level >= depth) {
    return { ...node, files: allFiles(node), dirs: [] };
  }
  return { ...node, dirs: node.dirs.map((d) => limitDepth(d, depth, level + 1)) };
}

/** Drop folders that have no pictures in them or below them. */
export function prune(node) {
  const dirs = node.dirs.map(prune).filter((d) => d.files.length || d.dirs.length);
  return { ...node, dirs };
}

// ---------------------------------------------------------------------------- reading a folder dragged in from the computer

const readAll = (reader) =>
  new Promise((resolve, reject) => {
    const out = [];
    const next = () =>
      reader.readEntries(
        (batch) => {
          if (!batch.length) return resolve(out);
          out.push(...batch); // a reader gives a hundred or so at a time, until it gives none
          next();
        },
        reject
      );
    next();
  });

const fileOf = (entry) => new Promise((resolve, reject) => entry.file(resolve, reject));

/**
 * The pictures inside dragged-in entries (what `dataTransfer.items[i].webkitGetAsEntry()` gives, taken at the moment of the drop), with where each was: `[{ parts, file }]`. A folder's own name
 * is the first part, so dropping "Villains" gives parts like ["Villains", "Orcs", "grunt.png"]; a loose file is just [name]. `keep(file)` says which files count. Stops at `maxFiles`.
 */
export async function readEntries(entries, { keep = () => true, maxFiles = MAX_FILES, onSkip = () => {} } = {}) {
  const out = [];
  const walk = async (entry, parts) => {
    if (out.length >= maxFiles) return onSkip(entry);
    if (entry.isFile) {
      if (entry.name.startsWith(".")) return;
      const file = await fileOf(entry);
      if (keep(file)) out.push({ parts: [...parts, entry.name], file });
    } else if (entry.isDirectory) {
      if (entry.name.startsWith(".")) return;
      for (const child of await readAll(entry.createReader())) await walk(child, [...parts, entry.name]);
    }
  };
  for (const entry of entries ?? []) await walk(entry, []);
  return out;
}

// ---------------------------------------------------------------------------- removing from the Library

/** A folder's id and the ids of every folder below it. Prefer library.js's own `folderAndDescendants` for a permanent cascading delete — this is kept only for the
 * undo-aware removal plan below (planRemoval/restorePlan), which needs to carry the removed folders/items along to restore them, not just their ids. */
export function folderAndBelow(folders, id) {
  const ids = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders ?? []) if (f.parent && ids.has(f.parent) && !ids.has(f.id)) (ids.add(f.id), (grew = true));
  }
  return ids;
}

/**
 * What removing these takes out of the Library: { items: [entries], folders: [folders] }. Picture ids go; a folder goes with every folder below it and every picture in any of them.
 * (Only the Library's list: the picture files stay where they are.) Nothing is changed here: the caller keeps the result to be able to put it all back.
 */
export function planRemoval(library, folders, { items = [], folders: folderIds = [] } = {}) {
  const gone = new Set();
  for (const id of folderIds) for (const f of folderAndBelow(folders, id)) gone.add(f);
  const wanted = new Set(items);
  return {
    items: (library ?? []).filter((e) => wanted.has(e.id) || gone.has(e.folder)),
    folders: (folders ?? []).filter((f) => gone.has(f.id))
  };
}

/** The Library and folders with a removal put back (what is already there is not doubled), newest pictures first as they were added. */
export function restorePlan(library, folders, plan) {
  const haveItems = new Set((library ?? []).map((e) => e.id));
  const haveFolders = new Set((folders ?? []).map((f) => f.id));
  const items = [...(library ?? []), ...(plan?.items ?? []).filter((e) => !haveItems.has(e.id))].sort((a, b) => (b.added ?? 0) - (a.added ?? 0));
  return { library: items, folders: [...(folders ?? []), ...(plan?.folders ?? []).filter((f) => !haveFolders.has(f.id))] };
}
