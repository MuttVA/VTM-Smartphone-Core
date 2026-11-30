// The Scenes tab: every backdrop the GM has, in one place. The world's Foundry scenes (in their Foundry folders, the same as the Scenes sidebar) and the Theater Library's backdrops
// (wide pictures, and everything Scene Scout saved, in their Library folders), as picture cards. At the top: Tonight's set list (setlist.js) and a Scene Scout search bar.
//
// Click a card: it becomes the Theater's backdrop. Its list button puts it on Tonight's set list; right-click (or its ⋯ button) for everything else: move everyone's map there, look at
// it on your own map, find more like it with Scene Scout, move it to a folder, rename, configure, delete. Hover a picture to see it large. Keys: arrows move between cards, Enter makes
// it the backdrop, Space selects, T adds to Tonight, Delete deletes, Escape clears the selection, / goes to the search box.
// Drag cards (or a Ctrl/Shift-click selection) onto a folder to sort them, or onto Tonight to plan the night.
// GM only. The rules (cards, search, sections, the delete question, arrow keys) are in scenes-rules.js; this file draws and wires.

import { getLibrary, getFolders } from "./state.js";
import { removeFromLibrary, renameInLibrary, moveToFolder, createFolder } from "./library.js";
import { wantThumbs, wantPreviews } from "./thumbs.js";
import { roleOf } from "./lib-rules.js";
import { getSetList, saveSetList, addToSetList, goToItem, stepSetList, removeItem, moveItem, addItems, itemPicture, preloadPicture } from "./setlist.js";
import {
  SCOUT_ID, folderPath, libFolderPath, cardOf, backdropCardOf, isBackdropEntry, filterCards, sectionsOf, backdropSections, deletePrompt, arrowTarget, setListItemOf
} from "./scenes-rules.js";

// The rules, for whoever imported them from here before 0.26.0
export { folderPath, cardOf, filterCards, sectionsOf, deletePrompt };

const FOLDS_KEY = "minds-theater.sceneFolds";
const SIZE_KEY = "minds-theater.sceneCard";
const PEEK_KEY = "minds-theater.scenePeek";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) ?? "null") ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* not kept: fine */ } };
const same = (a, b) => !!a && !!b && String(a).replace(/^\/+/, "") === String(b).replace(/^\/+/, "");

/**
 * Draw the browser into `root`. `host` (kept by the panel across re-renders) holds the search, filter, folds, selection and the card in focus. `api`:
 *   backdrop()                 the Theater's background src now
 *   useAsBackdrop(scene)       make that scene's picture the backdrop
 *   useSrc(src, name)          make a picture the backdrop
 *   say(msg)                   a notification
 */
export function mountSceneBrowser(root, host, api) {
  host.q ??= "";
  host.filter ??= "all";
  host.closed ??= new Set(load(FOLDS_KEY, []));
  host.sel ??= new Set();
  host.size ??= Math.min(360, Math.max(140, Number(load(SIZE_KEY, 210)) || 210));
  host.peek ??= load(PEEK_KEY, true) !== false;
  const scout = game.modules.get(SCOUT_ID);
  const scoutOn = !!scout?.active;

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

  /* ---------------- the cards ---------------- */

  let previews = {};
  const allCards = () => {
    const backdrop = api.backdrop();
    try { previews = game.settings.get("minds-theater", "previews") ?? {}; } catch { previews = {}; }
    const libFolders = getFolders();
    const scenes = game.scenes.contents.map((s) => cardOf(s, { backdrop, previews }));
    const backs = getLibrary().filter(isBackdropEntry).map((e) => backdropCardOf(e, { backdrop, folders: libFolders }));
    return { scenes, backs, libFolders };
  };
  const cardByKey = (key) => {
    const [kind, id] = [key.slice(0, 1), key.slice(2)];
    if (kind === "s") { const sc = game.scenes.get(id); return sc ? cardOf(sc, { backdrop: api.backdrop(), previews }) : null; }
    const e = getLibrary().find((x) => x.id === id);
    return e ? backdropCardOf(e, { backdrop: api.backdrop(), folders: getFolders() }) : null;
  };
  const cardsOf = (keys) => keys.map(cardByKey).filter(Boolean);
  const selected = (key) => (host.sel.has(key) && host.sel.size > 1 ? [...host.sel] : [key]);

  /* ---------------- doing things ---------------- */

  const listIndexOf = (c) => getSetList().items.findIndex((it) => (c.kind === "scene" && it.sceneId === c.id) || same(it.src, c.pic));

  const use = async (c) => {
    if (!c) return;
    const k = listIndexOf(c);
    if (k >= 0) return goToItem(k); // on tonight's list: go there in the list too (and load the one after it)
    if (c.kind === "scene") {
      const s = game.scenes.get(c.id);
      if (s) await api.useAsBackdrop(s);
    } else if (c.pic) api.useSrc(c.pic, c.name);
  };

  const addTonight = async (cards) => {
    const n = await addToSetList(cards.filter((c) => c.pic || c.kind === "scene").map(setListItemOf));
    api.say(n ? `added ${n === 1 ? cards[0].name : `${n} pictures`} to Tonight's set list.` : "already on Tonight's set list.");
  };

  const moreLike = (c) => {
    if (!scoutOn) return;
    const words = String(c.nav || c.name || "").replace(/\s*\(\d+\)\s*$/, "").trim();
    if (scout.api?.search) scout.api.search(words);
    else scout.api?.open?.();
  };

  const moveScenes = async (ids, folderId) => {
    const updates = ids.filter((id) => game.scenes.get(id)).map((_id) => ({ _id, folder: folderId || null }));
    if (!updates.length) return;
    await Scene.updateDocuments(updates);
    host.sel.clear();
    const f = folderId ? game.folders.get(folderId) : null;
    if (f) host.closed.delete(f.id);
    api.say(`moved ${updates.length} ${updates.length === 1 ? "scene" : "scenes"} to ${f ? folderPath(f) : "no folder"}.`);
  };
  const moveBackdrops = async (ids, folderId) => {
    await moveToFolder({ items: ids }, folderId || null);
    host.sel.clear();
    if (folderId) host.closed.delete(`b:${folderId}`);
    api.say(`moved ${ids.length} ${ids.length === 1 ? "backdrop" : "backdrops"} to ${folderId ? libFolderPath(folderId, getFolders()) : "no folder"}.`);
  };
  const askMove = async (keys) => {
    const cards = cardsOf(keys);
    if (!cards.length) return;
    const kinds = new Set(cards.map((c) => c.kind));
    if (kinds.size > 1) return ui.notifications.warn("Mind's Theater: move the scenes and the backdrops separately (they live in different folders).");
    const isScene = cards[0].kind === "scene";
    const options = isScene
      ? sceneFolders().map((f) => ({ id: f.id, p: folderPath(f) }))
      : getFolders().map((f) => ({ id: f.id, p: libFolderPath(f.id, getFolders()) }));
    const current = cards.length === 1 ? cards[0].folderId : "";
    const sel = [`<option value="">No folder</option>`].concat(options.sort((a, b) => natural(a.p, b.p)).map(({ id, p }) => `<option value="${id}" ${id === current ? "selected" : ""}>${esc(p)}</option>`)).join("");
    const choice = await foundry.applications.api.DialogV2.prompt({
      window: { title: cards.length === 1 ? `Move “${cards[0].name}”` : `Move ${cards.length} ${isScene ? "scenes" : "backdrops"}` },
      content: `<label style="display:flex;flex-direction:column;gap:4px">${isScene ? "Scene folder" : "Library folder"}<select name="f">${sel}</select></label>
        <label style="display:flex;flex-direction:column;gap:4px;margin-top:8px">…or a new folder in it<input type="text" name="n" placeholder="New folder name (optional)" maxlength="80"></label>`,
      ok: { label: "Move", callback: (e, button) => ({ f: button.form.elements.f.value, n: button.form.elements.n.value.trim() }) },
      rejectClose: false
    }).catch(() => null);
    if (!choice) return;
    let target = choice.f;
    if (isScene) {
      if (choice.n) target = (await Folder.create({ name: choice.n, type: "Scene", folder: choice.f || null }))?.id ?? target;
      await moveScenes(cards.map((c) => c.id), target);
    } else {
      if (choice.n) target = (await createFolder(choice.n, choice.f || null))?.id ?? target;
      await moveBackdrops(cards.map((c) => c.id), target);
    }
  };

  const askDelete = async (keys) => {
    const cards = cardsOf(keys);
    if (!cards.length) return;
    const { title, html } = deletePrompt(cards);
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title }, content: html, rejectClose: false }).catch(() => false);
    if (!ok) return;
    const scenes = cards.filter((c) => c.kind === "scene").map((c) => c.id);
    const backs = cards.filter((c) => c.kind === "backdrop").map((c) => c.id);
    if (scenes.length) await Scene.deleteDocuments(scenes);
    if (backs.length) await removeFromLibrary(backs);
    for (const c of cards) host.sel.delete(c.key);
    api.say(cards.length === 1 ? `${cards[0].kind === "scene" ? "deleted" : "took out of the Library"} ${cards[0].name}.` : `done: ${scenes.length} deleted, ${backs.length} taken out of the Library.`);
  };

  const rename = async (c) => {
    const name = await ask(c.kind === "scene" ? "Rename scene" : "Rename backdrop", "Name", c.name);
    if (!name || name === c.name) return;
    if (c.kind === "scene") await game.scenes.get(c.id)?.update({ name });
    else await renameInLibrary(c.id, name);
  };

  /** Everything a card (or the selection it is in) can do, for the right-click menu. */
  const menuItems = (c) => {
    const keys = selected(c.key);
    const many = keys.length > 1;
    if (many) {
      const cards = cardsOf(keys);
      return [
        { icon: "fa-list-ol", label: `Add ${keys.length} to Tonight`, key: "T", run: () => addTonight(cards) },
        { icon: "fa-folder-tree", label: `Move ${keys.length} to…`, run: () => askMove(keys) },
        { icon: "fa-xmark", label: "Clear the selection", key: "Esc", run: () => { host.sel.clear(); drawList(); } },
        { sep: true },
        { icon: "fa-trash", label: `Delete ${keys.length}…`, key: "Del", danger: true, run: () => askDelete(keys) }
      ];
    }
    const s = c.kind === "scene" ? game.scenes.get(c.id) : null;
    return [
      { icon: "fa-masks-theater", label: "Make it the backdrop", key: "Enter", run: () => use(c), off: !c.pic },
      { icon: "fa-list-ol", label: listIndexOf(c) >= 0 ? "On Tonight's set list" : "Add to Tonight", key: "T", run: () => addTonight([c]), off: listIndexOf(c) >= 0 },
      ...(s ? [
        { icon: "fa-bullseye", label: "Move everyone's map here", run: async () => { await s.activate(); api.say(`everyone's map is on ${s.name}.`); } },
        { icon: "fa-eye", label: "Look at it on your map only", run: () => s.view() }
      ] : []),
      ...(scoutOn ? [{ icon: "fa-binoculars", label: "Find more like this (Scene Scout)", run: () => moreLike(c) }] : []),
      { sep: true },
      { icon: "fa-folder-tree", label: "Move to a folder…", run: () => askMove([c.key]) },
      { icon: "fa-pen", label: "Rename…", run: () => rename(c) },
      ...(s ? [{ icon: "fa-gear", label: "Scene configuration", run: () => s.sheet.render(true) }] : []),
      { sep: true },
      c.kind === "scene"
        ? { icon: "fa-trash", label: "Delete scene…", key: "Del", danger: true, run: () => askDelete([c.key]) }
        : { icon: "fa-trash", label: "Take out of the Library…", key: "Del", danger: true, run: () => askDelete([c.key]) }
    ];
  };

  /* ---------------- drawing ---------------- */

  const thumbFor = (src) => {
    if (!src) return "";
    const e = getLibrary().find((x) => same(x.src, src));
    if (e?.thumb) return e.thumb;
    if (previews[src]) return previews[src];
    const sc = game.scenes.find((x) => x.thumb && same(cardOf(x).pic, src));
    return sc?.thumb ?? "";
  };

  const tonightHtml = () => {
    const list = getSetList();
    const n = list.items.length;
    const now = list.items[list.at];
    const next = list.items[list.at + 1] ?? (list.at < 0 ? list.items[0] : null);
    const items = list.items.map((it, i) => {
      const t = thumbFor(itemPicture(it));
      return `<figure class="sv-tl ${i === list.at ? "on" : ""} ${it === next ? "next" : ""}" data-tl="${esc(it.id)}" data-i="${i}" draggable="true" tabindex="0"
          data-tooltip="${esc(`${i + 1}. ${it.name}${i === list.at ? " (showing)" : ""}. Click: show it. Drag to reorder.`)}">
        <span class="sv-tl-pic">${t ? `<img src="${esc(t)}" alt="" loading="lazy" draggable="false">` : `<i class="fa-solid ${it.kind === "scene" ? "fa-map" : "fa-image"}"></i>`}<span class="sv-tl-n">${i + 1}</span></span>
        <figcaption>${esc(it.name)}</figcaption>
        <button type="button" class="sv-tl-x" data-tlx="${esc(it.id)}" data-tooltip="Take it off tonight's list" aria-label="Remove"><i class="fa-solid fa-xmark"></i></button>
      </figure>`;
    }).join("");
    return `<section class="sv-tonight ${n ? "" : "empty"}" data-tonight-drop>
      <header class="sv-tl-head">
        <span class="sv-tl-title"><i class="fa-solid fa-list-ol"></i> Tonight <span class="sv-count">${n}</span></span>
        ${n ? `<span class="sv-tl-now sv-muted">${now ? `Showing <b>${esc(now.name)}</b>` : "Nothing from the list showing yet"}</span>
        <span class="sv-spacer"></span>
        <button type="button" class="sv-btn" data-tlstep="-1" ${list.at > 0 ? "" : "disabled"} data-tooltip="Back one"><i class="fa-solid fa-backward-step"></i></button>
        <button type="button" class="sv-btn sv-accent" data-tlstep="1" ${next ? "" : "disabled"} data-tooltip="${next ? esc(`Show ${next.name} (already loaded on every screen)`) : "That was the last"}"><i class="fa-solid fa-forward-step"></i> ${next ? `Next: ${esc(next.name)}` : "End of the list"}</button>
        <button type="button" class="sv-link" data-tlclear>Clear</button>` : `<span class="sv-muted">Plan the night: press <i class="fa-solid fa-list-ol"></i> on any card, or drag cards here. Next loads ahead on every screen, so the cut is instant.</span>`}
      </header>
      ${n ? `<div class="sv-tl-row">${items}</div>` : ""}
    </section>`;
  };

  const scoutHtml = () => scoutOn
    ? `<form class="sv-scout" data-scoutform autocomplete="off">
        <i class="fa-solid fa-binoculars"></i>
        <input type="search" data-scoutq placeholder="Find new backdrops on the web: “Fremont Street at 3 AM”, “motel off Boulder Highway”…" aria-label="Find new backdrops with Scene Scout">
        <button type="submit" class="sv-btn sv-accent">Scene Scout</button>
      </form>`
    : "";

  const chip = (id, label, n) => `<button type="button" class="sv-chip ${host.filter === id ? "on" : ""}" data-filter="${id}">${label}${n != null ? ` <span>${n}</span>` : ""}</button>`;

  const barHtml = ({ scenes, backs }) => {
    const all = [...scenes, ...backs];
    const scoutCount = all.filter((c) => c.scout).length;
    return `<div class="sv-bar">
      <input type="search" class="sv-search" data-q placeholder="Search scenes, backdrops and folders… ( / )" value="${esc(host.q)}" aria-label="Search scenes" autocomplete="off">
      <span class="sv-chips">${chip("all", "All", all.length)}${chip("scenes", '<i class="fa-solid fa-map"></i> Scenes', scenes.length)}${chip("backdrops", '<i class="fa-solid fa-image"></i> Backdrops', backs.length)}${scoutCount ? chip("scout", '<i class="fa-solid fa-binoculars"></i> Scout', scoutCount) : ""}${chip("unfiled", "No folder", all.filter((c) => !c.folderId).length)}</span>
      <span class="sv-spacer"></span>
      <button type="button" class="sv-btn" data-newfolder data-tooltip="A new Foundry scene folder"><i class="fa-solid fa-folder-plus"></i> New folder</button>
      <span class="sv-folds"><button type="button" class="sv-link" data-folds="open">Open all</button> · <button type="button" class="sv-link" data-folds="shut">Fold all</button></span>
      <button type="button" class="sv-iconbtn ${host.peek ? "on" : ""}" data-peektoggle data-tooltip="${host.peek ? "Hovering a picture shows it large (click to turn off)" : "Show a picture large when you hover it"}" aria-pressed="${host.peek}"><i class="fa-solid fa-magnifying-glass-plus"></i></button>
      <label class="sv-size" data-tooltip="Card size"><i class="fa-solid fa-image"></i><input type="range" data-size min="140" max="360" step="10" value="${host.size}" aria-label="Card size"></label>
    </div>`;
  };

  const selbarHtml = () => {
    const cards = cardsOf([...host.sel]);
    const mixed = new Set(cards.map((c) => c.kind)).size > 1;
    return `<div class="sv-selbar" ${host.sel.size ? "" : "hidden"}><i class="fa-solid fa-hand-pointer"></i> <b>${host.sel.size} selected</b> <span class="sv-muted">Drag them onto a folder or Tonight, or</span>
      <button type="button" class="sv-btn" data-seltonight><i class="fa-solid fa-list-ol"></i> Add to Tonight</button>
      <button type="button" class="sv-btn" data-selmove ${mixed ? `disabled data-tooltip="Scenes and backdrops live in different folders: select one kind to move"` : ""}><i class="fa-solid fa-folder-tree"></i> Move to…</button>
      <button type="button" class="sv-btn sv-danger" data-seldelete><i class="fa-solid fa-trash"></i> Delete</button><button type="button" class="sv-btn" data-selclear>Clear</button></div>`;
  };

  const onList = () => {
    const l = getSetList();
    return { ids: new Set(l.items.map((i) => i.sceneId).filter(Boolean)), srcs: new Set(l.items.map((i) => String(i.src).replace(/^\/+/, ""))) };
  };

  const cardHtml = (c, listed) => {
    const inList = (c.kind === "scene" && listed.ids.has(c.id)) || listed.srcs.has(String(c.pic).replace(/^\/+/, ""));
    const pic = c.thumb
      ? `<img src="${esc(c.thumb)}" alt="" loading="lazy" decoding="async" draggable="false">`
      : c.video ? `<video src="${esc(c.pic)}#t=1" muted preload="metadata" playsinline></video>`
        : c.pic ? `<span class="sv-nopic sv-wait" data-want><i class="fa-solid fa-image"></i></span>` : `<span class="sv-nopic"><i class="fa-solid fa-image"></i> No picture</span>`;
    const badges = [
      c.backdrop ? `<span class="sv-badge sv-b-back" title="The Theater's backdrop now"><i class="fa-solid fa-masks-theater"></i> Backdrop</span>` : "",
      c.active ? `<span class="sv-badge sv-b-live" title="The players' map is on this scene"><i class="fa-solid fa-bullseye"></i> Players</span>` : "",
      inList ? `<span class="sv-badge sv-b-list" title="On Tonight's set list"><i class="fa-solid fa-list-ol"></i></span>` : "",
      c.scout ? `<span class="sv-badge sv-b-scout" title="Found with Scene Scout"><i class="fa-solid fa-binoculars"></i></span>` : "",
      c.video ? `<span class="sv-badge" title="Animated"><i class="fa-solid fa-film"></i></span>` : ""
    ].join("");
    return `<figure class="sv-card ${host.sel.has(c.key) ? "sel" : ""} ${c.backdrop ? "on" : ""}" data-key="${esc(c.key)}" data-kind="${c.kind}" draggable="true" tabindex="0"
        data-tooltip="${esc(c.pic ? "Click: make it the backdrop. Right-click: more. Ctrl/Shift-click: select. Drag onto a folder or Tonight." : "This scene has no picture.")}" data-tooltip-direction="DOWN">
      <div class="sv-pic" data-peek>${pic}<span class="sv-badges">${badges}</span></div>
      <figcaption><i class="fa-solid ${c.kind === "scene" ? "fa-map" : "fa-image"} sv-kindico" title="${c.kind === "scene" ? "A Foundry scene" : "A Library backdrop"}"></i><span class="sv-name">${esc(c.name)}</span>
        <span class="sv-tools">
          <button type="button" data-do="tonight" class="${inList ? "on" : ""}" data-tooltip="${inList ? "On Tonight's set list" : "Add to Tonight's set list (T)"}" aria-label="Add to Tonight"><i class="fa-solid fa-list-ol"></i></button>
          ${c.kind === "scene" ? `<button type="button" data-do="activate" data-tooltip="Move everyone's map here (activate)" aria-label="Activate"><i class="fa-solid fa-bullseye"></i></button>` : ""}
          <button type="button" data-do="menu" data-tooltip="More (or right-click)" aria-label="More"><i class="fa-solid fa-ellipsis"></i></button>
        </span></figcaption>
    </figure>`;
  };

  const sectionHtml = (s, kind, listed, searching) => {
    const foldKey = kind === "scene" ? s.id || "_none" : `b:${s.id || "_none"}`;
    const open = searching || !host.closed.has(foldKey);
    const tools = kind === "scene" && s.id ? `<span class="sv-ftools">
        <button type="button" data-ftool="sub" data-id="${s.id}" data-tooltip="New folder inside"><i class="fa-solid fa-folder-plus"></i></button>
        <button type="button" data-ftool="rename" data-id="${s.id}" data-tooltip="Rename folder"><i class="fa-solid fa-pen"></i></button>
        <button type="button" data-ftool="delete" data-id="${s.id}" data-tooltip="Delete folder (its scenes move up a level)"><i class="fa-solid fa-trash"></i></button>
      </span>` : "";
    return `<section class="sv-folder ${open ? "" : "shut"}" data-folder-drop="${s.id}" data-drop-kind="${kind}" style="--sv-depth:${s.depth};${s.color ? `--sv-fcolor:${esc(s.color)}` : ""}">
      <header class="sv-fhead">
        <button type="button" class="sv-fold" data-fold="${esc(foldKey)}" aria-expanded="${open}"><i class="fa-solid fa-chevron-${open ? "down" : "right"}"></i><i class="fa-solid fa-folder${open ? "-open" : ""} sv-ficon"></i><span class="sv-fname">${esc(s.name)}</span><span class="sv-count">${s.cards.length}</span></button>
        ${tools}
      </header>
      ${open ? (s.cards.length ? `<div class="sv-grid">${s.cards.map((c) => cardHtml(c, listed)).join("")}</div>` : `<p class="sv-empty">Empty. Drag ${kind === "scene" ? "scenes" : "backdrops"} here.</p>`) : ""}
    </section>`;
  };

  const groupHtml = (key, icon, title, hint, body, n) => {
    const open = !host.closed.has(key);
    return `<div class="sv-group ${open ? "" : "shut"}">
      <button type="button" class="sv-ghead" data-fold="${key}" aria-expanded="${open}"><i class="fa-solid fa-chevron-${open ? "down" : "right"}"></i><i class="fa-solid ${icon}"></i> ${title} <span class="sv-count">${n}</span><span class="sv-muted sv-ghint">${hint}</span></button>
      ${open ? body : ""}
    </div>`;
  };

  const listHtml = (data) => {
    const { scenes, backs, libFolders } = data;
    const searching = !!host.q.trim() || !["all", "scenes", "backdrops"].includes(host.filter);
    const listed = onList();
    const shownScenes = filterCards(scenes, host);
    const shownBacks = filterCards(backs, host);
    const total = scenes.length + backs.length;
    if (!total) return `<div class="sv-blank"><i class="fa-solid fa-map"></i><p>No scenes or backdrops yet.</p>${scoutOn ? `<p>Find some with the <b>Scene Scout</b> bar above.</p>` : ""}</div>`;
    if (!shownScenes.length && !shownBacks.length) return `<p class="sv-empty">Nothing matches that.${scoutOn && host.q.trim() ? ` <button type="button" class="sv-link" data-scoutthis>Look for “${esc(host.q.trim())}” with Scene Scout</button>` : ""}</p>`;
    const showScenes = host.filter !== "backdrops" && (shownScenes.length || !searching);
    const showBacks = host.filter !== "scenes" && shownBacks.length > 0;
    const sceneBody = `<div class="sv-folders">${sectionsOf(shownScenes, sceneFolders(), { searching }).map((s) => sectionHtml(s, "scene", listed, searching)).join("")}</div>`;
    const backBody = `<div class="sv-folders">${backdropSections(shownBacks, libFolders).map((s) => sectionHtml(s, "backdrop", listed, searching)).join("")}</div>`;
    const both = showScenes && showBacks;
    if (!both) return showScenes ? sceneBody : backBody;
    return groupHtml("g:scenes", "fa-map", "Foundry scenes", "maps players can be moved to", sceneBody, shownScenes.length)
      + groupHtml("g:backdrops", "fa-image", "Theater backdrops", "pictures in the Library, Scout's finds among them", backBody, shownBacks.length);
  };

  const draw = () => {
    const data = allCards();
    for (const k of [...host.sel]) if (!cardByKey(k)) host.sel.delete(k);
    root.innerHTML = `<div class="sv-wrap" style="--sv-card:${host.size}px">
      <div class="sv-tonight-slot">${tonightHtml()}</div>
      ${scoutHtml()}
      ${barHtml(data)}
      <div class="sv-sel-slot">${selbarHtml()}</div>
      <div class="sv-list" data-list>${listHtml(data)}</div>
    </div>`;
    wireTop();
    afterList();
    preloadFirst();
  };

  /** Only the cards (and the selection bar): for typing in the search, selecting and folding, so the search box keeps its focus. */
  const drawList = () => {
    const focusKey = root.contains(document.activeElement) ? document.activeElement.closest?.(".sv-card")?.dataset.key : null;
    const list = root.querySelector("[data-list]");
    const sel = root.querySelector(".sv-sel-slot");
    if (!list) return draw();
    list.innerHTML = listHtml(allCards());
    if (sel) {
      sel.innerHTML = selbarHtml();
      wireSel();
    }
    afterList();
    if (focusKey) focusCard(focusKey);
  };

  const focusCard = (key) => {
    const el = root.querySelector(`.sv-card[data-key="${CSS.escape(key)}"]`);
    if (!el) return false;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest" });
    host.focusKey = key;
    return true;
  };

  /** Ask for small previews of the cards drawn without one (Library backdrops and scenes that have no thumbnail). */
  const afterList = () => {
    wireList();
    // Library pictures whose shape isn't known yet: a preview tells, and the wide ones then show up here
    const unknown = getLibrary().filter((e) => roleOf(e) === null && !e.thumb && e.kind !== "video").slice(0, 40);
    if (unknown.length) wantThumbs(unknown);
    const want = [...root.querySelectorAll("[data-want]")].map((el) => el.closest(".sv-card")?.dataset.key).filter(Boolean);
    if (!want.length) return;
    const ids = new Set(want.filter((k) => k.startsWith("b:")).map((k) => k.slice(2)));
    if (ids.size) wantThumbs(getLibrary().filter((e) => ids.has(e.id)));
    const pics = want.filter((k) => k.startsWith("s:")).map((k) => cardOf(game.scenes.get(k.slice(2)) ?? {}).pic).filter(Boolean);
    if (pics.length) wantPreviews(pics);
  };

  /** Nothing from tonight's list showing yet: load the first one ahead on this screen. */
  const preloadFirst = () => {
    const l = getSetList();
    if (l.at < 0 && l.items[0]) preloadPicture(itemPicture(l.items[0]));
  };

  /* ---------------- wiring ---------------- */

  const wireTop = () => {
    const search = root.querySelector("[data-q]");
    search?.addEventListener("input", (e) => {
      host.q = e.target.value;
      clearTimeout(host._qTimer);
      host._qTimer = setTimeout(drawList, 140); // wait for a pause in the typing
    });
    search?.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); const first = root.querySelector(".sv-card"); if (first) focusCard(first.dataset.key); }
      if (e.key === "Escape" && host.q) { e.stopPropagation(); host.q = ""; e.target.value = ""; drawList(); }
    });
    root.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => { host.filter = b.dataset.filter; draw(); }));
    root.querySelector("[data-size]")?.addEventListener("input", (e) => {
      host.size = Number(e.target.value);
      root.querySelector(".sv-wrap")?.style.setProperty("--sv-card", `${host.size}px`);
    });
    root.querySelector("[data-size]")?.addEventListener("change", () => keep(SIZE_KEY, host.size));
    root.querySelector("[data-peektoggle]")?.addEventListener("click", () => { host.peek = !host.peek; keep(PEEK_KEY, host.peek); hidePeek(); draw(); });
    root.querySelector("[data-scoutform]")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = root.querySelector("[data-scoutq]")?.value.trim();
      if (q) scout.api?.search ? scout.api.search(q) : scout.api?.open?.();
      else scout.api?.open?.();
    });
    root.querySelector("[data-newfolder]")?.addEventListener("click", async () => {
      const name = await ask("New scene folder", "Name");
      if (name) await Folder.create({ name, type: "Scene" });
    });
    root.querySelectorAll("[data-folds]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.folds === "open") host.closed.clear();
      else {
        for (const f of sceneFolders()) host.closed.add(f.id);
        for (const f of getFolders()) host.closed.add(`b:${f.id}`);
        host.closed.add("_none");
        host.closed.add("b:_none");
      }
      keep(FOLDS_KEY, [...host.closed]);
      drawList();
    }));
    wireTonight();
    wireSel();
  };

  const wireSel = () => {
    root.querySelector("[data-selclear]")?.addEventListener("click", () => { host.sel.clear(); drawList(); });
    root.querySelector("[data-selmove]")?.addEventListener("click", () => askMove([...host.sel]));
    root.querySelector("[data-seldelete]")?.addEventListener("click", () => askDelete([...host.sel]));
    root.querySelector("[data-seltonight]")?.addEventListener("click", () => addTonight(cardsOf([...host.sel])));
  };

  const wireTonight = () => {
    const box = root.querySelector("[data-tonight-drop]");
    if (!box) return;
    box.querySelectorAll("[data-tlstep]").forEach((b) => b.addEventListener("click", async () => { b.disabled = true; await stepSetList(Number(b.dataset.tlstep)); }));
    box.querySelector("[data-tlclear]")?.addEventListener("click", async () => {
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: "Clear tonight's list" }, content: "<p>Take everything off Tonight's set list? The scenes and pictures themselves are kept.</p>", rejectClose: false }).catch(() => false);
      if (ok) await saveSetList({ items: [], at: -1 });
    });
    box.querySelectorAll("[data-tlx]").forEach((b) => b.addEventListener("click", async (ev) => { ev.stopPropagation(); await saveSetList(removeItem(getSetList(), b.dataset.tlx)); }));
    box.querySelectorAll("[data-tl]").forEach((el) => {
      el.addEventListener("click", () => goToItem(Number(el.dataset.i)));
      el.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") { ev.preventDefault(); goToItem(Number(el.dataset.i)); }
        if (ev.key === "Delete" || ev.key === "Backspace") { ev.preventDefault(); saveSetList(removeItem(getSetList(), el.dataset.tl)); }
      });
      el.addEventListener("mouseenter", () => preloadPicture(itemPicture(getSetList().items[Number(el.dataset.i)])));
      el.addEventListener("dragstart", (ev) => {
        ev.dataTransfer.setData("text/plain", JSON.stringify({ mtTonight: el.dataset.tl }));
        ev.dataTransfer.effectAllowed = "move";
      });
    });
    box.addEventListener("dragover", (ev) => { ev.preventDefault(); box.classList.add("sv-over"); });
    box.addEventListener("dragleave", (ev) => { if (!box.contains(ev.relatedTarget)) box.classList.remove("sv-over"); });
    box.addEventListener("drop", async (ev) => {
      ev.preventDefault();
      box.classList.remove("sv-over");
      root.classList.remove("sv-dragging");
      let data = null;
      try { data = JSON.parse(ev.dataTransfer.getData("text/plain")); } catch { return; }
      const onItem = ev.target.closest?.("[data-tl]");
      const at = onItem ? Number(onItem.dataset.i) : null;
      if (data?.mtTonight) return saveSetList(moveItem(getSetList(), data.mtTonight, at ?? getSetList().items.length));
      const keys = Array.isArray(data?.mtCards) ? data.mtCards : data?.type === "Scene" && /^Scene\.[A-Za-z0-9]+$/.test(data.uuid ?? "") ? [`s:${data.uuid.slice(6)}`] : [];
      const cards = cardsOf(keys);
      if (!cards.length) return;
      const { list, added } = addItems(getSetList(), cards.map(setListItemOf), { before: at });
      if (added) await saveSetList(list);
      api.say(added ? `added ${added} to Tonight's set list.` : "already on Tonight's set list.");
    });
  };

  let lastClicked = null;
  const wireList = () => {
    const list = root.querySelector("[data-list]");
    if (!list) return;
    list.querySelector("[data-scoutthis]")?.addEventListener("click", () => scout.api?.search?.(host.q.trim()));
    list.querySelectorAll("[data-fold]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.fold;
      if (host.closed.has(k)) host.closed.delete(k); else host.closed.add(k);
      keep(FOLDS_KEY, [...host.closed]);
      drawList();
    }));
    list.querySelectorAll("[data-ftool]").forEach((b) => b.addEventListener("click", async (ev) => {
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

    const order = [...list.querySelectorAll(".sv-card")].map((el) => el.dataset.key);
    list.querySelectorAll(".sv-card").forEach((el) => {
      const key = el.dataset.key;
      el.addEventListener("click", async (ev) => {
        hidePeek();
        const tool = ev.target.closest("[data-do]");
        const c = cardByKey(key);
        if (!c) return;
        if (tool) {
          ev.stopPropagation();
          const what = tool.dataset.do;
          if (what === "tonight") return addTonight(cardsOf(selected(key)));
          if (what === "activate") { const s = game.scenes.get(c.id); if (s) { await s.activate(); api.say(`everyone's map is on ${s.name}.`); } return; }
          if (what === "menu") { const r = tool.getBoundingClientRect(); return openMenu(c, r.left, r.bottom + 4); }
          return;
        }
        if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
          if (ev.shiftKey && lastClicked && order.includes(lastClicked)) {
            const [a, b] = [order.indexOf(lastClicked), order.indexOf(key)].sort((x, y) => x - y);
            for (const k of order.slice(a, b + 1)) host.sel.add(k);
          } else if (host.sel.has(key)) host.sel.delete(key);
          else host.sel.add(key);
          lastClicked = key;
          host.focusKey = key;
          drawList();
          focusCard(key);
          return;
        }
        lastClicked = key;
        await use(c);
      });
      el.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        hidePeek();
        const c = cardByKey(key);
        if (c) openMenu(c, ev.clientX, ev.clientY);
      });
      el.addEventListener("focus", () => { host.focusKey = key; });
      el.addEventListener("keydown", (ev) => onCardKey(ev, key, order));
      el.addEventListener("dragstart", (ev) => {
        hidePeek();
        const keys = selected(key);
        const payload = { mtCards: keys };
        if (key.startsWith("s:")) Object.assign(payload, { type: "Scene", uuid: `Scene.${key.slice(2)}` });
        ev.dataTransfer.setData("text/plain", JSON.stringify(payload));
        ev.dataTransfer.effectAllowed = "copyMove";
        root.classList.add("sv-dragging");
      });
      el.addEventListener("dragend", () => root.classList.remove("sv-dragging"));
      const pic = el.querySelector("[data-peek]");
      pic?.addEventListener("mouseenter", () => schedulePeek(el, key));
      pic?.addEventListener("mouseleave", hidePeek);
    });
    list.querySelectorAll("[data-folder-drop]").forEach((zone) => {
      zone.addEventListener("dragover", (ev) => { ev.preventDefault(); zone.classList.add("sv-over"); });
      zone.addEventListener("dragleave", (ev) => { if (!zone.contains(ev.relatedTarget)) zone.classList.remove("sv-over"); });
      zone.addEventListener("drop", async (ev) => {
        zone.classList.remove("sv-over");
        root.classList.remove("sv-dragging");
        let data = null;
        try { data = JSON.parse(ev.dataTransfer.getData("text/plain")); } catch { return; }
        // our own cards carry their keys; a scene dragged in from the sidebar carries its uuid
        const keys = Array.isArray(data?.mtCards) ? data.mtCards : data?.type === "Scene" && /^Scene\.[A-Za-z0-9]+$/.test(data.uuid ?? "") ? [`s:${data.uuid.slice(6)}`] : [];
        if (!keys.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        const target = zone.dataset.folderDrop;
        const kind = zone.dataset.dropKind;
        const mine = cardsOf(keys).filter((c) => c.kind === kind && c.folderId !== target);
        if (!mine.length) {
          if (cardsOf(keys).some((c) => c.kind !== kind)) ui.notifications.warn(`Mind's Theater: ${kind === "scene" ? "backdrops go in Library folders" : "scenes go in scene folders"}.`);
          return;
        }
        if (kind === "scene") await moveScenes(mine.map((c) => c.id), target);
        else await moveBackdrops(mine.map((c) => c.id), target);
      });
    });
  };

  /* ---------------- keys ---------------- */

  const onCardKey = async (ev, key, order) => {
    if (ev.target.closest("button")) return;
    const dirs = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
    if (dirs[ev.key]) {
      ev.preventDefault();
      const rects = [...root.querySelectorAll(".sv-card")].map((el) => { const r = el.getBoundingClientRect(); return { key: el.dataset.key, x: r.left, y: r.top, w: r.width, h: r.height }; });
      const to = arrowTarget(rects, key, dirs[ev.key]);
      if (to) {
        if (ev.shiftKey) { host.sel.add(key); host.sel.add(to); drawList(); }
        focusCard(to);
      } else if (dirs[ev.key] === "up" && order[0] === key) root.querySelector("[data-q]")?.focus();
      return;
    }
    const c = cardByKey(key);
    if (!c) return;
    if (ev.key === "Enter") { ev.preventDefault(); return use(c); }
    if (ev.key === " ") {
      ev.preventDefault();
      if (host.sel.has(key)) host.sel.delete(key); else host.sel.add(key);
      lastClicked = key;
      drawList();
      return;
    }
    if (ev.key === "Delete" || ev.key === "Backspace") { ev.preventDefault(); return askDelete(selected(key)); }
    if (ev.key === "Escape" && host.sel.size) { ev.preventDefault(); ev.stopPropagation(); host.sel.clear(); drawList(); return; }
    if (ev.key.toLowerCase() === "t" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { ev.preventDefault(); return addTonight(cardsOf(selected(key))); }
    if (ev.key === "ContextMenu" || (ev.key === "F10" && ev.shiftKey)) {
      ev.preventDefault();
      const r = ev.currentTarget.getBoundingClientRect();
      return openMenu(c, r.left + 12, r.top + 12);
    }
  };

  // "/" anywhere in the tab (not while typing) goes to the search box
  root.addEventListener("keydown", (ev) => {
    if (ev.key !== "/" || ev.target.matches?.("input, textarea, select")) return;
    ev.preventDefault();
    root.querySelector("[data-q]")?.focus();
  });

  /* ---------------- the right-click menu ---------------- */

  const openMenu = (c, x, y) => {
    closeMenu();
    const items = menuItems(c);
    const menu = document.createElement("div");
    menu.className = "mt-sv-menu";
    menu.setAttribute("role", "menu");
    menu.innerHTML = items.map((it, i) => it.sep
      ? `<div class="mt-sv-sep" role="separator"></div>`
      : `<button type="button" role="menuitem" data-i="${i}" class="${it.danger ? "danger" : ""}" ${it.off ? "disabled" : ""}><i class="fa-solid ${it.icon}"></i><span>${esc(it.label)}</span>${it.key ? `<kbd>${esc(it.key)}</kbd>` : ""}</button>`).join("");
    document.body.appendChild(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - r.width - 6))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 6))}px`;
    const buttons = [...menu.querySelectorAll("button:not([disabled])")];
    buttons[0]?.focus();
    menu.addEventListener("click", async (ev) => {
      const b = ev.target.closest("button[data-i]");
      if (!b) return;
      closeMenu();
      await items[Number(b.dataset.i)]?.run?.();
    });
    menu.addEventListener("keydown", (ev) => {
      const at = buttons.indexOf(document.activeElement);
      if (ev.key === "ArrowDown") { ev.preventDefault(); buttons[(at + 1) % buttons.length]?.focus(); }
      if (ev.key === "ArrowUp") { ev.preventDefault(); buttons[(at - 1 + buttons.length) % buttons.length]?.focus(); }
      if (ev.key === "Escape" || ev.key === "Tab") { ev.preventDefault(); closeMenu(); focusCard(c.key); }
    });
    const away = (ev) => { if (!menu.contains(ev.target)) closeMenu(); };
    setTimeout(() => {
      document.addEventListener("pointerdown", away, true);
      window.addEventListener("wheel", closeMenu, { once: true, passive: true });
      window.addEventListener("blur", closeMenu, { once: true });
    }, 0);
    menu._away = away;
  };
  const closeMenu = () => {
    for (const m of document.querySelectorAll(".mt-sv-menu")) {
      if (m._away) document.removeEventListener("pointerdown", m._away, true);
      m.remove();
    }
  };

  /* ---------------- hover to see it large ---------------- */

  let peekTimer = null;
  const schedulePeek = (el, key) => {
    if (!host.peek) return;
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => showPeek(el, key), 450);
  };
  const showPeek = (el, key) => {
    const c = cardByKey(key);
    if (!c?.pic || !el.isConnected || document.querySelector(".mt-sv-menu")) return;
    let peek = document.getElementById("mt-sv-peek");
    if (!peek) {
      peek = document.createElement("div");
      peek.id = "mt-sv-peek";
      document.body.appendChild(peek);
    }
    const w = Math.round(Math.min(640, window.innerWidth * 0.46));
    const h = Math.round(w * 9 / 16);
    peek.innerHTML = `${c.video ? `<video src="${esc(c.pic)}" muted autoplay loop playsinline></video>` : `${c.thumb ? `<img class="lo" src="${esc(c.thumb)}" alt="">` : ""}<img class="hi" src="${esc(c.pic)}" alt="" decoding="async">`}<span class="cap">${esc(c.name)}${c.path ? ` <small>${esc(c.path)}</small>` : ""}</span>`;
    peek.querySelector("img.hi")?.addEventListener("load", (e) => e.target.classList.add("in"), { once: true });
    const r = el.getBoundingClientRect();
    const right = r.right + 12 + w < window.innerWidth;
    const left = right ? r.right + 12 : Math.max(8, r.left - 12 - w);
    const top = Math.max(8, Math.min(r.top + r.height / 2 - h / 2, window.innerHeight - h - 8));
    Object.assign(peek.style, { width: `${w}px`, height: `${h}px`, left: `${left}px`, top: `${top}px` });
    peek.classList.add("show");
  };
  const hidePeek = () => {
    clearTimeout(peekTimer);
    const p = document.getElementById("mt-sv-peek");
    if (p) {
      p.classList.remove("show");
      p.querySelector("video")?.pause?.();
    }
  };
  root.addEventListener("scroll", hidePeek, { capture: true, passive: true });

  draw();
}

/** Take the floating bits away (the panel closed or changed tab). */
export function closeSceneBrowserOverlays() {
  document.querySelectorAll(".mt-sv-menu").forEach((m) => m.remove());
  document.getElementById("mt-sv-peek")?.classList.remove("show");
}
