// The Scenes tab's rules, with no Foundry in them (tests/minds-theater-scenes-tab-test.mjs): what a card shows for a Foundry scene and for a Library backdrop, which cards a search and
// a filter keep, the folder sections to draw, the delete question, and which card the arrow keys go to.

import { scenePicture } from "./scene-picture.js";
import { roleOf } from "./lib-rules.js";

export const SCOUT_ID = "vtm-chronicle-scout";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
const isVideo = (src) => /\.(webm|mp4|m4v|ogv)(\?|$)/i.test(src ?? "");
const same = (a, b) => !!a && !!b && String(a).replace(/^\/+/, "") === String(b).replace(/^\/+/, "");

/** A Foundry folder's path, outermost first, as names ("Las Vegas / Casinos"). */
export function folderPath(folder) {
  const names = [];
  for (let f = folder, i = 0; f && i < 12; f = f.folder, i++) names.unshift(String(f.name ?? "").trim() || "Folder");
  return names.join(" / ");
}

/** A Library folder's path ("Scene Scout / Downtown"), from the Library's own folders ({ id, name, parent }). */
export function libFolderPath(id, folders = []) {
  const names = [];
  let cur = folders.find((f) => f.id === id);
  for (let i = 0; cur && i < 12; i++) {
    names.unshift(String(cur.name ?? "").trim() || "Folder");
    cur = folders.find((f) => f.id === cur.parent);
  }
  return names.join(" / ");
}

/**
 * What a card shows for a Foundry Scene. `previews` (picture path -> small preview) fills in for a scene that has no thumbnail of its own, so a card never loads a 4K picture just
 * to draw it small; with neither, `thumb` is "" and the card asks for a preview (`needsPreview`).
 */
export function cardOf(scene, { backdrop = "", previews = {} } = {}) {
  const pic = scenePicture(scene);
  const own = scene.thumb || "";
  const made = pic ? previews?.[pic] ?? "" : "";
  return {
    key: `s:${scene.id}`,
    kind: "scene",
    id: scene.id,
    name: String(scene.name ?? ""),
    nav: String(scene.navName ?? ""),
    pic,
    thumb: own || made,
    needsPreview: !own && !made && !!pic && !isVideo(pic),
    video: isVideo(pic),
    folderId: scene.folder?.id ?? "",
    path: folderPath(scene.folder),
    when: Number(scene.flags?.["minds-theater"]?.filedAt ?? scene._stats?.createdTime ?? 0) || 0, // 0.29.0: when it was put in its folder (or made), for "Newest first"
    active: !!scene.active,
    viewed: !!scene.isView,
    scout: !!scene.flags?.[SCOUT_ID]?.scouted,
    backdrop: !!pic && same(pic, backdrop)
  };
}

const hasTag = (e, t) => Array.isArray(e?.tags) && e.tags.some((x) => String(x).toLowerCase() === t);

/** Is a Library picture a backdrop (shown in the Scenes tab)? A background by its shape or the GM's choice, or anything Scene Scout saved. Portraits stay in the Library. */
export const isBackdropEntry = (e) => !!e?.src && (roleOf(e) === "bg" || hasTag(e, "scout"));

/** What a card shows for a Library backdrop. */
export function backdropCardOf(entry, { backdrop = "", folders = [] } = {}) {
  const video = entry.kind === "video" || isVideo(entry.src);
  return {
    key: `b:${entry.id}`,
    kind: "backdrop",
    id: entry.id,
    name: String(entry.name ?? ""),
    nav: (entry.tags ?? []).filter((t) => t !== "fav").join(" "),
    pic: entry.src,
    thumb: entry.thumb || "",
    needsPreview: !entry.thumb && !video,
    video,
    folderId: entry.folder ?? "",
    path: entry.folder ? libFolderPath(entry.folder, folders) : "",
    when: Number(entry.filedAt ?? entry.added ?? 0) || 0,
    active: false,
    viewed: false,
    scout: hasTag(entry, "scout"),
    backdrop: same(entry.src, backdrop)
  };
}

/** Cards matching the search (every word in the name, nav name/tags or folder) and the filter: all, scenes, backdrops, scout, unfiled. */
export function filterCards(cards, { q = "", filter = "all" } = {}) {
  const words = String(q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return cards.filter((c) => {
    if (filter === "scout" && !c.scout) return false;
    if (filter === "unfiled" && c.folderId) return false;
    if (filter === "scenes" && c.kind === "backdrop") return false;
    if (filter === "backdrops" && c.kind !== "backdrop") return false;
    const hay = `${c.name} ${c.nav} ${c.path}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * The Foundry scene sections: every Scene folder (even an empty one, so there is somewhere to drop), in tree order (a folder, then the ones inside it), each with its cards by name;
 * the scenes in no folder last. While searching, only the folders with a match.
 */
export function sectionsOf(cards, folders, { searching = false } = {}) {
  const byFolder = new Map();
  for (const c of cards) {
    if (!byFolder.has(c.folderId)) byFolder.set(c.folderId, []);
    byFolder.get(c.folderId).push(c);
  }
  const out = [];
  const kids = (parentId) => folders.filter((f) => (f.folder?.id ?? "") === parentId).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || natural(a.name, b.name));
  const walk = (parentId, depth) => {
    for (const f of kids(parentId)) {
      const list = (byFolder.get(f.id) ?? []).sort((a, b) => natural(a.name, b.name));
      if (!searching || list.length) out.push({ id: f.id, name: f.name, path: folderPath(f), depth, color: f.color?.css ?? f.color ?? "", cards: list });
      walk(f.id, depth + 1);
    }
  };
  walk("", 0);
  const loose = (byFolder.get("") ?? []).sort((a, b) => natural(a.name, b.name));
  if (loose.length || !searching) out.push({ id: "", name: "No folder", path: "", depth: 0, color: "", cards: loose });
  return out;
}

/**
 * The backdrop sections: the Library folders that hold a backdrop (the Library's folders also hold portraits, so empty ones are left out), in tree order, newest pictures first
 * in each (Scout's saves on top); the ones in no folder last.
 */
export function backdropSections(cards, folders = []) {
  const byFolder = new Map();
  for (const c of cards) {
    const k = c.folderId && folders.some((f) => f.id === c.folderId) ? c.folderId : "";
    if (!byFolder.has(k)) byFolder.set(k, []);
    byFolder.get(k).push(c);
  }
  const holds = new Set();
  for (const id of byFolder.keys()) for (let f = folders.find((x) => x.id === id), i = 0; f && i < 12; f = folders.find((x) => x.id === f.parent), i++) holds.add(f.id);
  const out = [];
  const walk = (parent, depth) => {
    for (const f of folders.filter((x) => (x.parent ?? null) === parent && holds.has(x.id)).sort((a, b) => natural(a.name, b.name))) {
      out.push({ id: f.id, name: f.name, path: libFolderPath(f.id, folders), depth, color: "", cards: byFolder.get(f.id) ?? [] });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  const loose = byFolder.get("") ?? [];
  if (loose.length) out.push({ id: "", name: "Not in a folder", path: "", depth: 0, color: "", cards: loose });
  return out;
}

/**
 * What the delete confirmation says for these cards: the question, and a warning if one of them is the players' map or the Theater's backdrop. Deleting removes the Foundry scene,
 * or takes the backdrop out of the Library; the picture files stay where they are.
 */
export function deletePrompt(cards) {
  const scenes = cards.filter((c) => c.kind !== "backdrop");
  const backs = cards.filter((c) => c.kind === "backdrop");
  const n = cards.length;
  const warn = [];
  if (cards.some((c) => c.active)) warn.push(scenes.length === 1 ? "The players' map is on it right now." : "The players' map is on one of them right now.");
  if (cards.some((c) => c.backdrop)) warn.push("The Theater keeps showing its picture as the backdrop until you pick another.");
  const tail = `${warn.map((w) => `<p><b>${w}</b></p>`).join("")}`;
  if (!backs.length) {
    const what = n === 1 ? `the scene <b>${esc(cards[0].name)}</b>` : `<b>${n} scenes</b>`;
    return { title: n === 1 ? "Delete scene" : `Delete ${n} scenes`, html: `<p>Delete ${what}? This can't be undone. The picture file itself is kept.</p>${tail}` };
  }
  if (!scenes.length) {
    const what = n === 1 ? `<b>${esc(cards[0].name)}</b>` : `<b>${n} backdrops</b>`;
    return { title: n === 1 ? "Remove backdrop" : `Remove ${n} backdrops`, html: `<p>Take ${what} out of the Theater's Library? The picture file itself is kept, so you can add it again.</p>${tail}` };
  }
  return {
    title: `Delete ${n} items`,
    html: `<p>Delete <b>${scenes.length} ${scenes.length === 1 ? "scene" : "scenes"}</b> (can't be undone) and take <b>${backs.length} ${backs.length === 1 ? "backdrop" : "backdrops"}</b> out of the Library? The picture files are kept.</p>${tail}`
  };
}

/**
 * Which card the arrow keys go to, from where the cards are on screen (`rects`: [{ key, x, y, w, h }] in reading order). Left / Right: the one before or after. Up / Down: the nearest
 * card in the row above or below (by its middle), so moving through a grid feels like a grid. Returns a key, or null at an edge.
 */
export function arrowTarget(rects, fromKey, dir) {
  const i = rects.findIndex((r) => r.key === fromKey);
  if (i < 0) return rects[0]?.key ?? null;
  if (dir === "left") return rects[i - 1]?.key ?? null;
  if (dir === "right") return rects[i + 1]?.key ?? null;
  const me = rects[i];
  const cx = me.x + me.w / 2;
  const cy = me.y + me.h / 2;
  const down = dir === "down";
  const ahead = rects.filter((r) => (down ? r.y + r.h / 2 > cy + me.h / 3 : r.y + r.h / 2 < cy - me.h / 3));
  if (!ahead.length) return null;
  const rowY = down ? Math.min(...ahead.map((r) => r.y)) : Math.max(...ahead.map((r) => r.y));
  const row = ahead.filter((r) => Math.abs(r.y - rowY) < me.h / 3);
  row.sort((a, b) => Math.abs(a.x + a.w / 2 - cx) - Math.abs(b.x + b.w / 2 - cx));
  return row[0]?.key ?? null;
}

/** A set list item for a card. */
export const setListItemOf = (c) => (c.kind === "backdrop" ? { kind: "backdrop", src: c.pic, name: c.name } : { kind: "scene", sceneId: c.id, src: c.pic, name: c.nav || c.name });
