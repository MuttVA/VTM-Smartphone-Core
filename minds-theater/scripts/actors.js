// The Actors picker: the world's Actors as tiles to choose from (to put on the stage, add to a group, or open their portraits). The rules (which Actors, in what order, what each tile shows) are here with
// no Foundry in them (see tools/actors-test.mjs); the picker itself is actors-view.js.

import { suiteOf, defaultPortraitOf } from "./suite.js";

/**
 * The kind of Actor, as the picker's filter sees it: a player's character (dnd5e "character", or any Actor a player owns, as in wod5e where every type is a vampire, ghoul,
 * mortal...), or an NPC (everyone else).
 */
export const kindOfActor = (actor) => {
  if (actor?.type === "character" || actor?.hasPlayerOwner) return "character";
  return actor ? "npc" : "other";
};

/** A short label for an Actor's type when it says more than PC/NPC (wod5e: Vampire, Ghoul, Mortal, SPC, Hunter, Werewolf). */
export const typeLabel = (type) => {
  const t = String(type ?? "");
  if (!t || t === "character" || t === "npc" || t === "base") return "";
  return t === "spc" ? "SPC" : t.charAt(0).toUpperCase() + t.slice(1);
};

/** What a tile shows for an Actor: { id, uuid, name, kind, type, src, back, hasArt, suite, folder } (`src` is their default portrait: the one chosen in the portrait window, else their own portrait; `back` what is behind it; `suite` is how many portraits are in their suite). */
export function tileOf(actor) {
  const chosen = defaultPortraitOf(actor);
  const src = chosen?.src || "";
  return {
    id: actor.id,
    uuid: actor.uuid ?? `Actor.${actor.id}`,
    name: String(actor.name ?? ""),
    kind: kindOfActor(actor),
    type: String(actor.type ?? ""),
    src,
    back: chosen?.look?.box?.back,
    hasArt: !!src,
    suite: suiteOf(actor).length,
    folder: folderPathOf(actor),
    ...folderInfoOf(actor)
  };
}

// ---------------------------------------------------------------------------- folders, and new Actors on the shelf by themselves

/** An Actor's Foundry folder as a path, outermost first ("Chantry / Primogen"); "" when it is in none. */
export function folderPathOf(actor) {
  const names = [];
  for (let f = actor?.folder, i = 0; f && i < 12; f = f.folder, i++) names.unshift(String(f.name ?? "").trim() || "Folder");
  return names.join(" / ");
}

/**
 * Where an Actor's folder sits in the Actors sidebar: { folderName (its own name), folderParent (the folders above it, "Las Vegas by Night"), folderColor, folderKey (sorts the
 * folders the way the sidebar shows them: each level by the folder's manual order, then by name) }.
 */
export function folderInfoOf(actor) {
  const chain = [];
  for (let f = actor?.folder, i = 0; f && i < 12; f = f.folder, i++) chain.unshift(f);
  if (!chain.length) return { folderId: "", folderName: "", folderParent: "", folderColor: "", folderKey: "" };
  const leaf = chain[chain.length - 1];
  const color = leaf.color?.css ?? (typeof leaf.color === "string" ? leaf.color : "");
  return {
    folderId: leaf.id ?? "",
    folderName: String(leaf.name ?? "").trim() || "Folder",
    folderParent: chain.slice(0, -1).map((f) => String(f.name ?? "").trim() || "Folder").join(" / "),
    folderColor: color || "",
    folderKey: chain.map((f) => `${String(Math.round(Number(f.sort) || 0) + 1e9).padStart(12, "0")}~${String(f.name ?? "").toLowerCase()}`).join("/")
  };
}

/**
 * The tiles in their folders: [{ folder, name, parent, color, tiles }], the folders in the Actors sidebar's order (a folder before the ones inside it), the Actors in no folder last.
 * Each tile keeps its order.
 */
export function groupByFolder(tiles) {
  const groups = new Map();
  for (const t of tiles ?? []) {
    const k = t.folder ?? "";
    if (!groups.has(k)) groups.set(k, { folder: k, id: t.folderId ?? "", name: t.folderName || k, parent: t.folderParent ?? "", color: t.folderColor ?? "", key: t.folderKey || k, tiles: [] });
    groups.get(k).tiles.push(t);
  }
  return [...groups.values()].sort((a, b) => (a.folder ? 0 : 1) - (b.folder ? 0 : 1) || (a.key < b.key ? -1 : a.key > b.key ? 1 : natural(a.folder, b.folder)));
}

/** Does a newly made Actor go on the shelf by itself? A world Actor, yes, except any Actor marked flags["minds-theater"].noShelf. */
export function shelvesItself(actor) {
  if (!actor || actor.pack || actor.parent || actor.isToken) return false;
  if (actor.flags?.["minds-theater"]?.noShelf) return false;
  if (actor.flags?.["vtm-chronicle-core"]?.keptOut) return false; // VtM Chronicle Core 0.9.0: kept out of the Chronicle
  return /^Actor.[A-Za-z0-9]+$/.test(actor.uuid ?? `Actor.${actor.id}`);
}

const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/**
 * The tiles for a list of Actors. `kind`: "all", "character" or "npc". `withArt`: leave out Actors with no real picture (the mystery man). `q`: words that must all be in the name.
 * Characters come first, then by name. Returns { tiles (at most `limit`), total (that match), all (how many Actors there are) }.
 */
export function actorTiles(actors, { q = "", kind = "all", withArt = true, limit = 120 } = {}) {
  const words = String(q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const all = [...(actors ?? [])].map(tileOf);
  const matches = all
    .filter((t) => (kind === "all" || t.kind === kind) && (!withArt || t.hasArt) && words.every((w) => t.name.toLowerCase().includes(w)))
    .sort((a, b) => (a.kind === "character" ? 0 : 1) - (b.kind === "character" ? 0 : 1) || natural(a.name, b.name));
  return { tiles: matches.slice(0, limit), total: matches.length, all: all.length };
}

/** How many Actors of each kind have a picture (for the filter's counts). */
export function actorCounts(actors) {
  const out = { all: 0, character: 0, npc: 0 };
  for (const t of (actors ?? []).map(tileOf)) {
    if (!t.hasArt) continue;
    out.all++;
    if (t.kind === "character") out.character++;
    else if (t.kind === "npc") out.npc++;
  }
  return out;
}

// ---------------------------------------------------------------------------- the shelf: only the Actors you have put in the Library's Actors are offered

const isActorUuid = (u) => typeof u === "string" && /^Actor\.[A-Za-z0-9]+$/.test(u);

/** A saved shelf read back safely: world Actor uuids, each once. */
export function normalizeShelf(raw) {
  const seen = new Set();
  const out = [];
  for (const u of Array.isArray(raw) ? raw : []) {
    if (!isActorUuid(u) || seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

/** Put an Actor on the shelf: { list, added } (nothing is added if it is not a world Actor, or is already there). */
export function addToShelf(list, uuid) {
  const current = normalizeShelf(list);
  if (!isActorUuid(uuid) || current.includes(uuid)) return { list: current, added: false };
  return { list: [...current, uuid], added: true };
}

export const removeFromShelf = (list, uuid) => normalizeShelf(list).filter((u) => u !== uuid);

/** Put several Actors on the shelf at once: { list, added } (how many were new). */
export function addManyToShelf(list, uuids) {
  let cur = normalizeShelf(list);
  let added = 0;
  for (const u of uuids ?? []) {
    const r = addToShelf(cur, u);
    cur = r.list;
    if (r.added) added++;
  }
  return { list: cur, added };
}

/** The Actor a drag carries (an Actor dragged from the sidebar), as its uuid, or "". */
export function actorUuidFromDrop(data) {
  return data?.type === "Actor" && isActorUuid(data.uuid) ? data.uuid : "";
}

/** The shelf's Actors, as documents: `resolve(uuid)` finds one (an Actor that has been deleted is simply not there). */
export function shelfActors(list, resolve) {
  return normalizeShelf(list).map((u) => resolve(u)).filter((a) => a && a.documentName !== "Item" && a.name !== undefined);
}
