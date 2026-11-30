// The Actors picker: a search box, a filter, and the world's Actors as tiles. One component for the Library (click = put on stage), the Groups editor (click = add to the group) and picking
// someone from the Stage tab. The rules are actors.js.

import { actorTiles, actorCounts, actorUuidFromDrop, groupByFolder, shelvesItself, typeLabel, folderInfoOf, folderPathOf } from "./actors.js";
import { backStyle } from "./suite.js";

// The Actors in their Foundry folders, each folder folding shut (remembered on this computer)
const FOLDS_KEY = "minds-theater.actorFolds";
const loadFolds = () => { try { return new Set(JSON.parse(localStorage.getItem(FOLDS_KEY) ?? "[]")); } catch { return new Set(); } };
const saveFolds = (set) => { try { localStorage.setItem(FOLDS_KEY, JSON.stringify([...set])); } catch { /* not kept: fine */ } };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * Draw the picker into `root`. `host` keeps the search and filter between draws. `api`:
 *   actors()                      the Actors to choose from (the world's)
 *   primary: { label, icon }      what clicking a tile does, as words ("Put on stage", "Add to the group")
 *   choose(tile, event)           do it
 *   portraits(tile)               open that Actor's portrait suite
 *   addToShelf(uuid), removeFromShelf(tile)   the Actors are the ones put on the shelf: drop an Actor here to add one, the cross takes one off
 *   compact                       a smaller grid (inside the Groups editor)
 *   world()                       every Actor in the world, for the "not on the shelf yet" nudge
 *   addManyToShelf(uuids)         put several Actors on the shelf in one go
 *   onStage(tile)                 (optional) is this Actor on the stage now? marks the tile
 *   extraBar                      (optional) more buttons for the bar, as HTML (their data-action is the panel's)
 *   hint                          (optional) the line under the bar, instead of the usual one
 * Without addToShelf/removeFromShelf it is simply every Actor `actors()` gives (the Characters tab): no drop-to-add, no cross.
 */
export function mountActors(root, host, api) {
  host.q ??= "";
  host.kind ??= "all";
  host.withArt ??= false;
  host.limit ??= 120;
  host.byFolder ??= true;
  host.closed ??= loadFolds();
  host.only ??= "";
  // how the tiles are sorted: "group" (wod5e groups: Coteries, organisations; when api.groups is given and there are some), "folder" (the Actors sidebar's folders), "none"
  host.sortBy ??= api.groups && api.groups().length ? "group" : host.byFolder === false ? "none" : "folder";
  if (host.sortBy === "group" && !api.groups) host.sortBy = "folder";

  const tileHtml = (t) => {
    const live = !!api.onStage?.(t);
    const label = typeLabel(t.type) || (t.kind === "npc" ? "NPC" : "");
    return `<div class="ac-tile ${live ? "ac-live" : ""} ${t.kind === "character" ? "ac-pc" : ""}" data-uuid="${esc(t.uuid)}" draggable="true" tabindex="0" role="button" title="${esc(api.primary.label)}: ${esc(t.name)}">
          <span class="ac-pic" style="${esc(backStyle(t.back))}">${t.src ? `<img src="${esc(t.src)}" alt="" loading="lazy" decoding="async" draggable="false">` : `<i class="fa-solid fa-user-secret ac-nopic"></i>`}</span>
          <span class="ac-name">${esc(t.name)}</span>
          ${label ? `<span class="ac-tag">${esc(label)}</span>` : ""}
          ${live ? `<span class="ac-onstage" title="On the stage now"><i class="fa-solid fa-masks-theater"></i></span>` : ""}
          ${t.suite ? `<span class="ac-suite" title="${t.suite} ${t.suite === 1 ? "portrait" : "portraits"} in their suite"><i class="fa-solid fa-image-portrait"></i> ${t.suite}</span>` : ""}
          <button type="button" class="ac-edit" data-portraits title="Portraits (their suite)"><i class="fa-solid fa-pen"></i></button>
          ${api.removeFromShelf ? `<button type="button" class="ac-remove" data-remove title="Take off this shelf (the Actor itself is not touched)"><i class="fa-solid fa-xmark"></i></button>` : ""}
        </div>`;
  };
  /** With api.folders (the Characters tab): every Actor folder gets a section, the empty ones too, so there is somewhere to drag people. */
  const withEmpty = (groups, searching) => {
    if (!api.folders || searching) return groups;
    const have = new Set(groups.map((g) => g.folder));
    const all = api.folders();
    // a folder that only holds other folders (Las Vegas by Night) is left out while it is empty
    const extra = all.filter((f) => !all.some((c) => c.folder?.id === f.id)).map((f) => {
      const info = folderInfoOf({ folder: f });
      return { folder: folderPathOf({ folder: f }), id: f.id, name: info.folderName, parent: info.folderParent, color: info.folderColor, key: info.folderKey, tiles: [] };
    }).filter((g) => !have.has(g.folder));
    return [...groups, ...extra].sort((a, b) => (a.folder ? 0 : 1) - (b.folder ? 0 : 1) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  };
  /**
   * The sections for some tiles: by folder, or by group (each wod5e group with its members; someone in two groups is in both; the rest under "Not in a group"). `filtered`: a search
   * or filter is on, so empty sections are left out. null when not sorting.
   */
  const sectionsFor = (tiles, filtered) => {
    if (api.compact || host.sortBy === "none") return null;
    if (host.sortBy !== "group") return withEmpty(groupByFolder(tiles), filtered);
    const out = [];
    const placed = new Set();
    for (const g of api.groups()) {
      const members = new Set(g.members ?? []);
      const list = tiles.filter((t) => members.has(t.uuid));
      list.forEach((t) => placed.add(t.uuid));
      if (list.length || !filtered) out.push({ folder: `g:${g.id}`, id: g.id, name: g.name, parent: g.label ?? "", color: g.color ?? "", tiles: list, group: true });
    }
    const loose = tiles.filter((t) => !placed.has(t.uuid));
    if (loose.length || !filtered) out.push({ folder: "g:", id: "", name: "Not in a group", parent: "", color: "", tiles: loose, group: true });
    return out;
  };
  /** The grid, or one folding section a folder or group. While searching every section is open. */
  const gridHtml = (tiles, emptyText) => {
    if (!tiles.length) return `<div class="ac-grid"><p class="ac-empty">${emptyText}</p></div>`;
    const searching0 = !!String(host.q ?? "").trim() || host.kind !== "all" || host.withArt;
    const groups = sectionsFor(tiles, searching0)?.filter((g) => !host.only || g.folder === host.only) ?? null;
    if (!groups || (groups.length === 1 && !groups[0].folder)) return `<div class="ac-grid">${tiles.map((t) => tileHtml(t)).join("")}</div>`;
    const searching = !!String(host.q ?? "").trim();
    return `<div class="ac-folders">${groups.map((g) => {
      const open = searching || !!host.only || !host.closed.has(g.folder);
      return `<section class="ac-folder ${open ? "" : "shut"}" data-ac-drop="${esc(g.id ?? "")}" style="${g.color ? `--ac-fcolor:${esc(g.color)}` : ""}">
        <button type="button" class="ac-fhead" data-fold="${esc(g.folder)}" aria-expanded="${open}" title="${open ? "Fold it shut" : "Open it"}"><i class="fa-solid fa-chevron-${open ? "down" : "right"}"></i><i class="fa-solid ${g.group ? (g.id ? "fa-users" : "fa-user") : `fa-folder${open ? "-open" : ""}`}"></i><span class="ac-fname">${esc(g.name || "No folder")}${g.parent ? ` <small class="ac-fparent">${esc(g.parent)}</small>` : ""}</span><span class="ac-count">${g.tiles.length}</span></button>
        ${open ? (g.tiles.length ? `<div class="ac-grid">${g.tiles.map((t) => tileHtml(t)).join("")}</div>` : `<p class="ac-empty ac-fempty">Nobody here. Drag someone in.</p>`) : ""}
      </section>`;
    }).join("")}</div>`;
  };

  const draw = () => {
    const actors = api.actors();
    const counts = actorCounts(actors);
    const { tiles, total, all } = actorTiles(actors, { q: host.q, kind: host.kind, withArt: host.withArt, limit: host.limit });
    // the world's Actors not on the shelf yet (the ones made before new Actors came by themselves)
    const world = api.world ? [...api.world()] : [];
    const onShelf = new Set(actors.map((a) => a.uuid ?? `Actor.${a.id}`));
    const missing = api.compact || !api.addToShelf ? [] : world.filter((a) => shelvesItself(a) && !onShelf.has(a.uuid ?? `Actor.${a.id}`));
    // one chip per folder (the coteries and organisations), to show only that one
    const allGroups = sectionsFor(actorTiles(actors, { q: "", kind: "all", withArt: false, limit: 100000 }).tiles, false) ?? [];
    if (host.only && !allGroups.some((g) => g.folder === host.only)) host.only = "";
    const folderChips = allGroups.length > 1 ? `<div class="ac-fchips" role="group" aria-label="Folders">
        <button type="button" class="ac-fchip ${host.only ? "" : "on"}" data-only="">Everyone</button>
        ${allGroups.map((g) => `<button type="button" class="ac-fchip ${host.only === g.folder ? "on" : ""}" data-only="${esc(g.folder)}" data-ac-drop="${esc(g.id ?? "")}" style="${g.color ? `--ac-fcolor:${esc(g.color)}` : ""}" title="${esc(g.folder || "No folder")}">${esc(g.name || "No folder")} <span>${g.tiles.length}</span></button>`).join("")}
      </div>` : "";
    const chip = (id, label, n) => `<button type="button" class="ac-chip ${host.kind === id ? "on" : ""}" data-kind="${id}">${label} <span class="ac-count">${n}</span></button>`;
    root.innerHTML = `<div class="ac-wrap ${api.compact ? "compact" : ""}">
      <div class="ac-bar">
        <input type="search" class="ac-search" data-q placeholder="Search your Actors…" value="${esc(host.q)}" aria-label="Search your Actors" autocomplete="off">
        <span class="ac-chips" role="group" aria-label="Which Actors">${chip("all", "All", counts.all)}${chip("character", "Players'", counts.character)}${chip("npc", "NPCs", counts.npc)}</span>
        <label class="ac-check" title="Actors that only have the mystery man for a picture"><input type="checkbox" data-art ${host.withArt ? "checked" : ""}> Only with a picture</label>
        ${api.compact ? "" : `<label class="ac-check" title="How to sort them">Sort by <select data-sortby>
          ${api.groups ? `<option value="group" ${host.sortBy === "group" ? "selected" : ""}>Coterie / group</option>` : ""}
          <option value="folder" ${host.sortBy === "folder" ? "selected" : ""}>Folder</option>
          <option value="none" ${host.sortBy === "none" ? "selected" : ""}>Nothing</option></select></label>
        ${host.sortBy !== "none" ? `<span class="ac-folds"><button type="button" class="ac-link" data-folds="open">Open all</button> · <button type="button" class="ac-link" data-folds="shut">Fold all</button></span>` : ""}`}
        ${api.extraBar ?? ""}
      </div>
      ${folderChips}
      ${missing.length && api.addManyToShelf ? `<p class="ac-note ac-missing"><i class="fa-solid fa-user-plus"></i> <span>${missing.length} ${missing.length === 1 ? "Actor in the world is" : "Actors in the world are"} not on the shelf. New ones come by themselves.</span> <button type="button" class="ac-btn" data-shelve-missing>Add ${missing.length === 1 ? "it" : `all ${missing.length}`}</button></p>` : ""}
      <p class="ac-note">${api.hint ? `${esc(api.hint)} ` : ""}${total === all ? `${all} ${all === 1 ? "Actor" : "Actors"}` : `${total} of ${all} Actors`}${total > tiles.length ? ` (showing the first ${tiles.length}: search to narrow it down)` : ""}. ${api.hint ? "" : `Click one to <b>${esc(api.primary.label.toLowerCase())}</b>. They come as their default portrait.`}</p>
      ${all === 0 && api.addToShelf ? `<div class="ac-shelf-empty"><i class="fa-solid fa-user-plus"></i><p><b>Nothing here yet.</b></p><p>Drag an Actor from the <b>Actors</b> sidebar into this area to put them here. Only the Actors you put here are offered.</p></div>` : ""}
      ${gridHtml(tiles, all ? "No Actor matches that." : "")}
      ${total > tiles.length ? `<div class="ac-more"><button type="button" class="ac-btn" data-more>Show more</button></div>` : ""}
    </div>`;
    wire(tiles);
  };

  const wire = (tiles) => {
    const byUuid = new Map(tiles.map((t) => [t.uuid, t]));
    const search = root.querySelector("[data-q]");
    search.addEventListener("input", (e) => {
      host.q = e.target.value;
      host.limit = 120;
      const caret = e.target.selectionStart;
      draw();
      const box = root.querySelector("[data-q]");
      box?.focus();
      box?.setSelectionRange(caret, caret);
    });
    root.querySelectorAll("[data-kind]").forEach((b) => b.addEventListener("click", () => { host.kind = b.dataset.kind; host.limit = 120; draw(); }));
    root.querySelector("[data-art]")?.addEventListener("change", (e) => { host.withArt = e.target.checked; draw(); });
    // Characters tab: drag a tile onto a folder or group (its heading, its cards, or its chip) to move that Actor into it. Between groups, Ctrl or Alt keeps them in the old one too.
    if (host.sortBy === "group" ? api.moveToGroup : api.moveToFolder) root.querySelectorAll("[data-ac-drop]").forEach((zone) => {
      zone.addEventListener("dragover", (ev) => { ev.preventDefault(); zone.classList.add("ac-dropover"); });
      zone.addEventListener("dragleave", (ev) => { if (!zone.contains(ev.relatedTarget)) zone.classList.remove("ac-dropover"); });
      zone.addEventListener("drop", async (ev) => {
        zone.classList.remove("ac-dropover");
        let data = null;
        try { data = JSON.parse(ev.dataTransfer.getData("text/plain")); } catch { return; }
        const uuid = actorUuidFromDrop(data);
        if (!uuid) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (host.sortBy === "group") await api.moveToGroup(uuid, data.mtFrom ?? "", zone.dataset.acDrop || "", ev.ctrlKey || ev.altKey || ev.metaKey);
        else await api.moveToFolder(uuid, zone.dataset.acDrop || null);
      });
    });
    root.querySelectorAll("[data-only]").forEach((b) => b.addEventListener("click", () => { host.only = b.dataset.only; host.limit = 120; draw(); }));
    root.querySelector("[data-more]")?.addEventListener("click", () => { host.limit += 120; draw(); });
    root.querySelector("[data-sortby]")?.addEventListener("change", (e) => { host.sortBy = e.target.value; host.only = ""; draw(); });
    root.querySelectorAll("[data-fold]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.fold;
      if (host.closed.has(k)) host.closed.delete(k);
      else host.closed.add(k);
      saveFolds(host.closed);
      draw();
    }));
    root.querySelectorAll("[data-folds]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.folds === "open") host.closed.clear();
      else for (const g of sectionsFor(tiles, false) ?? []) host.closed.add(g.folder);
      saveFolds(host.closed);
      draw();
    }));
    root.querySelector("[data-shelve-missing]")?.addEventListener("click", async () => {
      const onShelf = new Set(api.actors().map((a) => a.uuid ?? `Actor.${a.id}`));
      const uuids = (api.world ? [...api.world()] : []).filter((a) => shelvesItself(a) && !onShelf.has(a.uuid ?? `Actor.${a.id}`)).map((a) => a.uuid ?? `Actor.${a.id}`);
      await api.addManyToShelf?.(uuids);
      draw();
    });
    root.querySelectorAll(".ac-tile").forEach((el) => {
      const tile = byUuid.get(el.dataset.uuid);
      el.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-portraits], [data-remove]")) return;
        api.choose(tile, ev);
      });
      el.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          api.choose(tile, ev);
        }
      });
      el.querySelector("[data-portraits]")?.addEventListener("click", (ev) => {
        ev.stopPropagation();
        api.portraits(tile);
      });
      el.querySelector("[data-remove]")?.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        await api.removeFromShelf(tile);
        draw();
      });
      // the tile can be dragged like an Actor from the sidebar: onto the stage list, into the Groups editor...
      el.addEventListener("dragstart", (ev) => {
        // which group it was dragged out of (so dropping it on another group moves it)
        const from = host.sortBy === "group" ? el.closest("section[data-ac-drop]")?.dataset.acDrop ?? "" : undefined;
        ev.dataTransfer.setData("text/plain", JSON.stringify({ type: "Actor", uuid: tile.uuid, mtFrom: from }));
        ev.dataTransfer.effectAllowed = "copyMove";
      });
    });
  };

  // an Actor dragged from the sidebar onto the picker is put on the shelf
  const dropZone = root;
  dropZone.addEventListener("dragover", (ev) => {
    if (api.addToShelf) {
      ev.preventDefault();
      dropZone.classList.add("ac-over");
    }
  });
  dropZone.addEventListener("dragleave", (ev) => { if (!dropZone.contains(ev.relatedTarget)) dropZone.classList.remove("ac-over"); });
  dropZone.addEventListener("drop", async (ev) => {
    dropZone.classList.remove("ac-over");
    if (!api.addToShelf) return;
    let data = null;
    try {
      data = JSON.parse(ev.dataTransfer.getData("text/plain"));
    } catch (err) {
      return;
    }
    const uuid = actorUuidFromDrop(data);
    if (!uuid) return;
    ev.preventDefault();
    ev.stopPropagation();
    await api.addToShelf(uuid);
    draw();
  });

  draw();
}
