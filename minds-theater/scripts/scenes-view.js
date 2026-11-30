// The Scenes tab: the world's real Foundry scenes, in their Foundry folders (the same folders as the Scenes sidebar), as picture cards.
// Click a card: it becomes the Theater's backdrop. Its buttons: move everyone's map there, look at it on your own map, move it to a folder, rename, configure, delete.
// Drag cards (or a Ctrl/Shift-click selection) onto a folder to sort them; Scene Scout's finds arrive in its own folder ("Las Vegas") marked Scout, ready to be sorted.
// GM only. The rules (grouping, search, order) are at the top with no Foundry in them; mountSceneBrowser draws and wires.

import { scenePicture } from "./scene-picture.js";

const SCOUT_ID = "vtm-chronicle-scout";
const FOLDS_KEY = "minds-theater.sceneFolds";
const SIZE_KEY = "minds-theater.sceneCard";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
const isVideo = (src) => /\.(webm|mp4|m4v|ogv)(\?|$)/i.test(src ?? "");
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) ?? "null") ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* not kept: fine */ } };

/* ---------------- rules ---------------- */

/** A folder's path, outermost first, as names ("Las Vegas / Casinos"). */
export function folderPath(folder) {
  const names = [];
  for (let f = folder, i = 0; f && i < 12; f = f.folder, i++) names.unshift(String(f.name ?? "").trim() || "Folder");
  return names.join(" / ");
}

/** What a card shows for a Scene. */
export function cardOf(scene, { backdrop = "" } = {}) {
  const pic = scenePicture(scene);
  return {
    id: scene.id,
    name: String(scene.name ?? ""),
    nav: String(scene.navName ?? ""),
    pic,
    thumb: scene.thumb || (isVideo(pic) ? "" : pic),
    video: isVideo(pic),
    folderId: scene.folder?.id ?? "",
    path: folderPath(scene.folder),
    active: !!scene.active,
    viewed: !!scene.isView,
    scout: !!scene.flags?.[SCOUT_ID]?.scouted,
    backdrop: !!pic && !!backdrop && pic.replace(/^\/+/, "") === String(backdrop).replace(/^\/+/, "")
  };
}

/** Cards matching the search (every word in the name, nav name or folder) and the filter ("all", "scout", "unfiled", "nopic"). */
export function filterCards(cards, { q = "", filter = "all" } = {}) {
  const words = String(q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return cards.filter((c) => {
    if (filter === "scout" && !c.scout) return false;
    if (filter === "unfiled" && c.folderId) return false;
    const hay = `${c.name} ${c.nav} ${c.path}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * The sections to draw: every Scene folder (even an empty one, so there is somewhere to drop), in tree order (a folder, then the ones inside it), each with its cards by name;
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
 * What the delete confirmation says for these cards: the question, and a warning if one of them is the players' map or the Theater's backdrop.
 * Deleting removes the Foundry scene only; its picture file stays where it is.
 */
export function deletePrompt(cards) {
  const n = cards.length;
  const what = n === 1 ? `the scene <b>${esc(cards[0].name)}</b>` : `<b>${n} scenes</b>`;
  const warn = [];
  if (cards.some((c) => c.active)) warn.push(n === 1 ? "The players' map is on it right now." : "The players' map is on one of them right now.");
  if (cards.some((c) => c.backdrop)) warn.push("The Theater keeps showing its picture as the backdrop until you pick another.");
  return { title: n === 1 ? "Delete scene" : `Delete ${n} scenes`, html: `<p>Delete ${what}? This can't be undone. The picture file itself is kept.</p>${warn.map((w) => `<p><b>${w}</b></p>`).join("")}` };
}

/* ---------------- the view ---------------- */

/**
 * Draw the browser into `root`. `host` (kept by the panel across re-renders) holds the search, filter, folds and selection. `api`:
 *   backdrop()                 the Theater's background src now
 *   useAsBackdrop(scene)       make that scene's picture the backdrop
 *   say(msg)                   a notification
 */
export function mountSceneBrowser(root, host, api) {
  host.q ??= "";
  host.filter ??= "all";
  host.closed ??= new Set(load(FOLDS_KEY, []));
  host.sel ??= new Set();
  host.size ??= Math.min(360, Math.max(140, Number(load(SIZE_KEY, 210)) || 210));
  const scout = game.modules.get(SCOUT_ID);

  const sceneFolders = () => game.folders.filter((f) => f.type === "Scene");
  const ask = async (title, label, value = "") => {
    const v = await foundry.applications.api.DialogV2.prompt({
      window: { title },
      content: `<label style="display:flex;flex-direction:column;gap:4px">${esc(label)}<input type="text" name="v" value="${esc(value)}" maxlength="80" autofocus></label>`,
      ok: { label: "OK", callback: (e, button) => button.form.elements.v.value },
      rejectClose: false
    }).catch(() => null);
    return v && String(v).trim() ? String(v).trim() : "";
  };
  const folderOptions = (current) => [`<option value="">No folder</option>`]
    .concat(sceneFolders().map((f) => ({ f, p: folderPath(f) })).sort((a, b) => natural(a.p, b.p)).map(({ f, p }) => `<option value="${f.id}" ${f.id === current ? "selected" : ""}>${esc(p)}</option>`))
    .join("");

  const moveScenes = async (ids, folderId) => {
    const updates = ids.filter((id) => game.scenes.get(id)).map((_id) => ({ _id, folder: folderId || null }));
    if (!updates.length) return;
    await Scene.updateDocuments(updates);
    host.sel.clear();
    const f = folderId ? game.folders.get(folderId) : null;
    if (f) host.closed.delete(f.id);
    api.say(`moved ${updates.length} ${updates.length === 1 ? "scene" : "scenes"} to ${f ? folderPath(f) : "no folder"}.`);
  };
  const askMove = async (ids) => {
    const first = game.scenes.get(ids[0]);
    const choice = await foundry.applications.api.DialogV2.prompt({
      window: { title: ids.length === 1 ? `Move “${first?.name}”` : `Move ${ids.length} scenes` },
      content: `<label style="display:flex;flex-direction:column;gap:4px">Folder<select name="f">${folderOptions(ids.length === 1 ? first?.folder?.id ?? "" : "")}</select></label>
        <label style="display:flex;flex-direction:column;gap:4px;margin-top:8px">…or a new folder in it<input type="text" name="n" placeholder="New folder name (optional)" maxlength="80"></label>`,
      ok: { label: "Move", callback: (e, button) => ({ f: button.form.elements.f.value, n: button.form.elements.n.value.trim() }) },
      rejectClose: false
    }).catch(() => null);
    if (!choice) return;
    let target = choice.f;
    if (choice.n) target = (await Folder.create({ name: choice.n, type: "Scene", folder: choice.f || null }))?.id ?? target;
    await moveScenes(ids, target);
  };

  const askDelete = async (ids) => {
    const backdrop = api.backdrop();
    const cards = ids.map((i) => game.scenes.get(i)).filter(Boolean).map((sc) => cardOf(sc, { backdrop }));
    if (!cards.length) return;
    const { title, html } = deletePrompt(cards);
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title }, content: html, rejectClose: false }).catch(() => false);
    if (!ok) return;
    await Scene.deleteDocuments(cards.map((c) => c.id));
    for (const c of cards) host.sel.delete(c.id);
    api.say(cards.length === 1 ? `deleted ${cards[0].name}.` : `deleted ${cards.length} scenes.`);
  };

  const cardHtml = (c) => {
    const pic = c.video && !c.thumb
      ? `<video src="${esc(c.pic)}#t=1" muted preload="metadata" playsinline></video>`
      : c.thumb ? `<img src="${esc(c.thumb)}" alt="" loading="lazy" decoding="async" draggable="false">` : `<span class="sv-nopic"><i class="fa-solid fa-image"></i> No picture</span>`;
    const badges = [
      c.backdrop ? `<span class="sv-badge sv-b-back" title="The Theater's backdrop now"><i class="fa-solid fa-masks-theater"></i> Backdrop</span>` : "",
      c.active ? `<span class="sv-badge sv-b-live" title="The players' map is on this scene"><i class="fa-solid fa-bullseye"></i> Players</span>` : "",
      c.scout ? `<span class="sv-badge sv-b-scout" title="Found with Scene Scout"><i class="fa-solid fa-binoculars"></i></span>` : "",
      c.video ? `<span class="sv-badge" title="Animated"><i class="fa-solid fa-film"></i></span>` : ""
    ].join("");
    return `<figure class="sv-card ${host.sel.has(c.id) ? "sel" : ""} ${c.backdrop ? "on" : ""}" data-scene="${c.id}" draggable="true" tabindex="0"
        data-tooltip="${esc(c.pic ? "Click: make it the backdrop. Ctrl/Shift-click: select. Drag onto a folder to move." : "This scene has no picture.")}">
      <div class="sv-pic">${pic}<span class="sv-badges">${badges}</span></div>
      <figcaption><span class="sv-name">${esc(c.name)}</span>
        <span class="sv-tools">
          <button type="button" data-do="activate" data-tooltip="Move everyone's map here (activate)"><i class="fa-solid fa-bullseye"></i></button>
          <button type="button" data-do="view" data-tooltip="Look at it on your map only"><i class="fa-solid fa-eye"></i></button>
          <button type="button" data-do="move" data-tooltip="Move to a folder"><i class="fa-solid fa-folder-tree"></i></button>
          <button type="button" data-do="rename" data-tooltip="Rename"><i class="fa-solid fa-pen"></i></button>
          <button type="button" data-do="config" data-tooltip="Scene configuration"><i class="fa-solid fa-gear"></i></button>
          <button type="button" data-do="delete" class="sv-danger" data-tooltip="Delete scene"><i class="fa-solid fa-trash"></i></button>
        </span></figcaption>
    </figure>`;
  };

  const draw = () => {
    const backdrop = api.backdrop();
    const all = game.scenes.contents.map((s) => cardOf(s, { backdrop }));
    for (const id of [...host.sel]) if (!game.scenes.get(id)) host.sel.delete(id);
    const searching = !!host.q.trim() || host.filter !== "all";
    const shown = filterCards(all, host);
    const sections = sectionsOf(shown, sceneFolders(), { searching });
    const scoutCount = all.filter((c) => c.scout).length;
    const chip = (id, label, n) => `<button type="button" class="sv-chip ${host.filter === id ? "on" : ""}" data-filter="${id}">${label}${n != null ? ` <span>${n}</span>` : ""}</button>`;
    const sectionHtml = (s) => {
      const open = searching || !host.closed.has(s.id || "_none");
      return `<section class="sv-folder ${open ? "" : "shut"}" data-folder-drop="${s.id}" style="--sv-depth:${s.depth};${s.color ? `--sv-fcolor:${esc(s.color)}` : ""}">
        <header class="sv-fhead">
          <button type="button" class="sv-fold" data-fold="${s.id || "_none"}" aria-expanded="${open}"><i class="fa-solid fa-chevron-${open ? "down" : "right"}"></i><i class="fa-solid fa-folder${open ? "-open" : ""} sv-ficon"></i><span class="sv-fname">${esc(s.name)}</span><span class="sv-count">${s.cards.length}</span></button>
          ${s.id ? `<span class="sv-ftools">
            <button type="button" data-ftool="sub" data-id="${s.id}" data-tooltip="New folder inside"><i class="fa-solid fa-folder-plus"></i></button>
            <button type="button" data-ftool="rename" data-id="${s.id}" data-tooltip="Rename folder"><i class="fa-solid fa-pen"></i></button>
            <button type="button" data-ftool="delete" data-id="${s.id}" data-tooltip="Delete folder (its scenes move up a level)"><i class="fa-solid fa-trash"></i></button>
          </span>` : ""}
        </header>
        ${open ? (s.cards.length ? `<div class="sv-grid">${s.cards.map(cardHtml).join("")}</div>` : `<p class="sv-empty">Empty. Drag scenes here.</p>`) : ""}
      </section>`;
    };
    root.innerHTML = `<div class="sv-wrap" style="--sv-card:${host.size}px">
      <div class="sv-bar">
        <input type="search" class="sv-search" data-q placeholder="Search scenes and folders…" value="${esc(host.q)}" aria-label="Search scenes" autocomplete="off">
        <span class="sv-chips">${chip("all", "All", all.length)}${scoutCount ? chip("scout", '<i class="fa-solid fa-binoculars"></i> Scout', scoutCount) : ""}${chip("unfiled", "No folder", all.filter((c) => !c.folderId).length)}</span>
        <span class="sv-spacer"></span>
        <button type="button" class="sv-btn" data-newfolder><i class="fa-solid fa-folder-plus"></i> New folder</button>
        ${scout?.active ? `<button type="button" class="sv-btn sv-accent" data-scout data-tooltip="Find more scenes with Scene Scout"><i class="fa-solid fa-binoculars"></i> Scene Scout</button>` : ""}
        <span class="sv-folds"><button type="button" class="sv-link" data-folds="open">Open all</button> · <button type="button" class="sv-link" data-folds="shut">Fold all</button></span>
        <label class="sv-size" title="Card size"><i class="fa-solid fa-image"></i><input type="range" data-size min="140" max="360" step="10" value="${host.size}"></label>
      </div>
      <div class="sv-selbar" ${host.sel.size ? "" : "hidden"}><i class="fa-solid fa-hand-pointer"></i> <b>${host.sel.size} selected</b> <span class="sv-muted">Drag them onto a folder, or</span>
        <button type="button" class="sv-btn" data-selmove><i class="fa-solid fa-folder-tree"></i> Move to…</button><button type="button" class="sv-btn sv-danger" data-seldelete><i class="fa-solid fa-trash"></i> Delete</button><button type="button" class="sv-btn" data-selclear>Clear</button></div>
      ${all.length ? "" : `<div class="sv-blank"><i class="fa-solid fa-map"></i><p>No scenes in this world yet.</p>${scout?.active ? `<p>Find some with <b>Scene Scout</b>.</p>` : ""}</div>`}
      ${all.length && !shown.length ? `<p class="sv-empty">No scene matches that.</p>` : ""}
      <div class="sv-folders">${all.length ? sections.map(sectionHtml).join("") : ""}</div>
    </div>`;
    wire();
  };

  const selected = (id) => (host.sel.has(id) && host.sel.size > 1 ? [...host.sel] : [id]);
  let lastClicked = null;

  const wire = () => {
    const search = root.querySelector("[data-q]");
    search.addEventListener("input", (e) => {
      host.q = e.target.value;
      const caret = e.target.selectionStart;
      draw();
      const box = root.querySelector("[data-q]");
      box?.focus();
      box?.setSelectionRange(caret, caret);
    });
    root.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => { host.filter = b.dataset.filter; draw(); }));
    root.querySelector("[data-size]")?.addEventListener("input", (e) => {
      host.size = Number(e.target.value);
      root.querySelector(".sv-wrap")?.style.setProperty("--sv-card", `${host.size}px`);
    });
    root.querySelector("[data-size]")?.addEventListener("change", () => keep(SIZE_KEY, host.size));
    root.querySelector("[data-scout]")?.addEventListener("click", () => scout?.api?.open?.());
    root.querySelector("[data-newfolder]")?.addEventListener("click", async () => {
      const name = await ask("New scene folder", "Name");
      if (name) await Folder.create({ name, type: "Scene" });
    });
    root.querySelectorAll("[data-fold]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.fold;
      if (host.closed.has(k)) host.closed.delete(k); else host.closed.add(k);
      keep(FOLDS_KEY, [...host.closed]);
      draw();
    }));
    root.querySelectorAll("[data-folds]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.folds === "open") host.closed.clear();
      else { for (const f of sceneFolders()) host.closed.add(f.id); host.closed.add("_none"); }
      keep(FOLDS_KEY, [...host.closed]);
      draw();
    }));
    root.querySelectorAll("[data-ftool]").forEach((b) => b.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const f = game.folders.get(b.dataset.id);
      if (!f) return;
      const what = b.dataset.ftool;
      if (what === "sub") {
        const name = await ask(`New folder in ${f.name}`, "Name");
        if (name) { host.closed.delete(f.id); await Folder.create({ name, type: "Scene", folder: f.id }); }
      } else if (what === "rename") {
        const name = await ask("Rename folder", "Name", f.name);
        if (name && name !== f.name) await f.update({ name });
      } else if (what === "delete") {
        const n = f.contents.length;
        const ok = await foundry.applications.api.DialogV2.confirm({
          window: { title: "Delete scene folder" },
          content: `<p>Delete the folder <b>${esc(f.name)}</b>? ${n ? `Its ${n} ${n === 1 ? "scene moves" : "scenes move"} up a level, and folders inside it do too.` : "It is empty."} No scene is deleted.</p>`,
          rejectClose: false
        }).catch(() => false);
        if (ok) await Folder.deleteDocuments([f.id], { deleteSubfolders: false, deleteContents: false });
      }
    }));
    root.querySelector("[data-selclear]")?.addEventListener("click", () => { host.sel.clear(); draw(); });
    root.querySelector("[data-selmove]")?.addEventListener("click", () => askMove([...host.sel]));
    root.querySelector("[data-seldelete]")?.addEventListener("click", () => askDelete([...host.sel]));

    const order = [...root.querySelectorAll(".sv-card")].map((el) => el.dataset.scene);
    root.querySelectorAll(".sv-card").forEach((el) => {
      const id = el.dataset.scene;
      const scene = () => game.scenes.get(id);
      el.addEventListener("click", async (ev) => {
        const tool = ev.target.closest("[data-do]");
        if (tool) {
          ev.stopPropagation();
          const s = scene();
          if (!s) return;
          const what = tool.dataset.do;
          if (what === "activate") { await s.activate(); api.say(`everyone's map is on ${s.name}.`); }
          else if (what === "view") await s.view();
          else if (what === "move") await askMove(selected(id));
          else if (what === "rename") { const name = await ask("Rename scene", "Name", s.name); if (name && name !== s.name) await s.update({ name }); }
          else if (what === "config") s.sheet.render(true);
          else if (what === "delete") await askDelete(selected(id));
          return;
        }
        if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
          if (ev.shiftKey && lastClicked && order.includes(lastClicked)) {
            const [a, b] = [order.indexOf(lastClicked), order.indexOf(id)].sort((x, y) => x - y);
            for (const k of order.slice(a, b + 1)) host.sel.add(k);
          } else if (host.sel.has(id)) host.sel.delete(id);
          else host.sel.add(id);
          lastClicked = id;
          draw();
          return;
        }
        lastClicked = id;
        const s = scene();
        if (s) await api.useAsBackdrop(s);
      });
      el.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") { ev.preventDefault(); const s = scene(); if (s) api.useAsBackdrop(s); }
      });
      el.addEventListener("dragstart", (ev) => {
        const ids = selected(id);
        ev.dataTransfer.setData("text/plain", JSON.stringify({ type: "Scene", uuid: `Scene.${id}`, mtScenes: ids }));
        ev.dataTransfer.effectAllowed = "move";
        root.classList.add("sv-dragging");
      });
      el.addEventListener("dragend", () => root.classList.remove("sv-dragging"));
    });
    root.querySelectorAll("[data-folder-drop]").forEach((zone) => {
      zone.addEventListener("dragover", (ev) => { ev.preventDefault(); zone.classList.add("sv-over"); });
      zone.addEventListener("dragleave", (ev) => { if (!zone.contains(ev.relatedTarget)) zone.classList.remove("sv-over"); });
      zone.addEventListener("drop", async (ev) => {
        zone.classList.remove("sv-over");
        root.classList.remove("sv-dragging");
        let data = null;
        try { data = JSON.parse(ev.dataTransfer.getData("text/plain")); } catch { return; }
        // our own cards carry their ids; a scene dragged in from the sidebar carries its uuid
        const ids = Array.isArray(data?.mtScenes) ? data.mtScenes : data?.type === "Scene" && /^Scene\.[A-Za-z0-9]+$/.test(data.uuid ?? "") ? [data.uuid.slice(6)] : [];
        if (!ids.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        const target = zone.dataset.folderDrop;
        const moving = ids.filter((i) => (game.scenes.get(i)?.folder?.id ?? "") !== target);
        if (moving.length) await moveScenes(moving, target);
      });
    });
  };

  draw();
}
