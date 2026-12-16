// The Scenes tab: every backdrop the GM has, in one place. The world's Foundry scenes (in their Foundry folders, the same as the Scenes sidebar) and the Theater Library's backdrops
// (wide pictures, and everything Scene Scout saved, in their Library folders), as picture cards. At the top: Tonight's set list (setlist.js) and a Scene Scout search bar.
//
// Click a card: it becomes the Theater's backdrop. Its list button puts it on Tonight's set list; right-click (or its ⋯ button) for everything else: move everyone's map there, look at
// it on your own map, find more like it with Scene Scout, move it to a folder, rename, configure, delete. Hover a picture to see it large. Keys: arrows move between cards, Enter makes
// it the backdrop, Space selects, T adds to Tonight, Delete deletes, Escape clears the selection, / goes to the search box.
// Drag cards (or a Ctrl/Shift-click selection) onto a folder to sort them, or onto Tonight to plan the night.
// 0.27.0: one folder tree for both (folders.js): a folder is its path, so a scene and a backdrop filed under "Downtown & Fremont Street / Casinos" sit in the same section. The chronicle's
// master folders come first, in their order. A picture can have a mood (moods.js): its Jukebox music and light come on with it.
// GM only. The rules (cards, search, sections, the delete question, arrow keys) are in scenes-rules.js; this file draws and wires.

import { getLibrary, getFolders } from "./state.js";
import { removeFromLibrary, renameInLibrary, moveToFolder, uploadFiles, addToLibrary, markBackdrops } from "./library.js";
import { imageUrlFromDrop, entryFromWebImage } from "./web-drop.js";
import { treeOf, allFolderChoices, sceneFolderFor, libFolderFor, renamePath, deletePath, countIn, missingMaster, ensureMasterFolders, getMaster } from "./folders.js";
import { SEP, splitPath, pathKey, sortCards, sortOf } from "./folder-rules.js";
import { getMoods, moodOf, setMood, moodLabel, jukebox, jukeboxPlaylists, normalizeMood } from "./moods.js";
import { TIME_PRESETS } from "./state.js";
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
const SORT_KEY = "minds-theater.sceneSort"; // 0.29.0: { all: "name" | "new", folders: { [fold key]: "name" | "new" } }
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
  if (!host.sort) {
    const s = load(SORT_KEY, {});
    host.sort = { all: s?.all === "new" ? "new" : "name", folders: s?.folders && typeof s.folders === "object" ? { ...s.folders } : {} };
  }
  const keepSort = () => keep(SORT_KEY, host.sort);
  const sortFor = (foldKey) => sortOf(foldKey, { all: host.sort.all, perFolder: host.sort.folders });
  const scout = game.modules.get(SCOUT_ID);
  const scoutOn = !!scout?.active;

  const ask = async (title, label, value = "") => {
    const v = await foundry.applications.api.DialogV2.prompt({
      window: { title },
      content: `<label style="display:flex;flex-direction:column;gap:4px">${esc(label)}<input type="text" name="v" value="${esc(value)}" maxlength="80" autofocus></label>`,
      ok: { label: "OK", callback: (e, button) => button.form.elements.v.value },
      rejectClose: false
    }).catch(() => null);
    return v && String(v).trim() ? String(v).trim() : "";
  };

  /* ---------------- pictures dragged in from the computer or a web page (0.27.2) ---------------- */

  // Before 0.27.2 the tab showed a drop as welcome and then ignored it: only cards and scenes were read. Now a picture file, or a picture dragged out of a web page,
  // becomes a backdrop in the folder it was dropped on (no folder when dropped elsewhere in the tab).
  const mayBePictures = (ev) => {
    const t = [...(ev.dataTransfer?.types ?? [])];
    return t.includes("Files") || t.includes("text/uri-list") || t.includes("text/html");
  };
  /** What a drop carries, read at once (it is gone after the first wait): { files } or { url }, or null when it is a card, a scene or other Foundry data. */
  const picturesIn = (ev) => {
    const dt = ev.dataTransfer;
    if (!dt) return null;
    if (dt.files?.length) return { files: [...dt.files] };
    if (dt.getData("application/x-minds-theater")) return null;
    const text = dt.getData("text/plain") ?? "";
    if (text.trim().startsWith("{")) return null;
    const url = imageUrlFromDrop(dt);
    return url ? { url } : null;
  };
  /** Add the dropped pictures as backdrops in the folder at `path`. Returns their Library entries. */
  const addDropped = async (got, path = "") => {
    if (!game.user.isGM) { api.say("only the GM can add backdrops."); return []; }
    const folder = path ? await libFolderFor(path) : null;
    let srcs = [];
    if (got.files) srcs = (await uploadFiles(got.files, { folder })).map((e) => e.src);
    else if (got.url) {
      const e = await entryFromWebImage(got.url, { folder });
      if (e?.src) {
        if (/^https?:/i.test(e.src)) await addToLibrary([{ ...e, role: "bg" }], { folder }); // a copy made in the world is in the Library already
        srcs = [e.src];
      }
    }
    if (!srcs.length) return [];
    await markBackdrops(srcs, { folder });
    const lib = getLibrary();
    const added = srcs.map((src) => lib.find((x) => x.src === src)).filter(Boolean);
    const where = path ? ` in ${splitPath(path).pop()}` : "";
    if (added.length) api.say(`added ${added.length} backdrop${added.length === 1 ? "" : "s"}${where}.`);
    return added;
  };
  root.addEventListener("dragover", (ev) => {
    if (!mayBePictures(ev)) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
  });
  root.addEventListener("drop", async (ev) => {
    const got = picturesIn(ev);
    if (!got) return;
    ev.preventDefault();
    ev.stopPropagation();
    root.classList.remove("sv-dragging");
    await addDropped(got, "");
  });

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

  /** Put cards in the folder at `path` ("" = no folder): scenes in the Foundry Scene folder with that path, backdrops in the Library folder with it (each made if needed). */
  const moveTo = async (cards, path) => {
    const p = splitPath(path).join(SEP);
    const scenes = cards.filter((c) => c.kind === "scene");
    const backs = cards.filter((c) => c.kind === "backdrop");
    if (scenes.length) {
      const folder = p ? await sceneFolderFor(p) : null;
      const updates = scenes.filter((c) => game.scenes.get(c.id)).map((c) => ({ _id: c.id, folder }));
      if (updates.length) await Scene.updateDocuments(updates);
    }
    if (backs.length) await moveToFolder({ items: backs.map((c) => c.id) }, p ? await libFolderFor(p) : null);
    host.sel.clear();
    for (const k of splitPath(p).map((_, i, a) => pathKey(a.slice(0, i + 1)))) host.closed.delete(`p:${k}`);
    keep(FOLDS_KEY, [...host.closed]);
    const n = cards.length;
    api.say(`moved ${n === 1 ? cards[0].name : `${n} items`} to ${p || "no folder"}.`);
  };

  /** A dropdown of every folder (master folders first), indented. */
  const folderOptions = (current = "", { none = "No folder" } = {}) => {
    const cur = pathKey(current);
    return [`<option value="">${esc(none)}</option>`].concat(allFolderChoices().map((f) => `<option value="${esc(f.path)}" ${pathKey(f.path) === cur ? "selected" : ""}>${"\u00a0\u00a0".repeat(f.depth)}${f.depth ? "└ " : ""}${esc(f.name)}</option>`)).join("");
  };

  const askMove = async (keys) => {
    const cards = cardsOf(keys);
    if (!cards.length) return;
    const current = cards.length === 1 ? cards[0].path : "";
    const choice = await foundry.applications.api.DialogV2.prompt({
      window: { title: cards.length === 1 ? `Move “${cards[0].name}”` : `Move ${cards.length} items` },
      content: `<label style="display:flex;flex-direction:column;gap:4px">Folder<select name="f">${folderOptions(current)}</select></label>
        <label style="display:flex;flex-direction:column;gap:4px;margin-top:8px">…or a new folder in it<input type="text" name="n" placeholder="New folder name (optional)" maxlength="80"></label>`,
      ok: { label: "Move", callback: (e, button) => ({ f: button.form.elements.f.value, n: button.form.elements.n.value.trim().replace(/\//g, "-") }) },
      rejectClose: false
    }).catch(() => null);
    if (!choice) return;
    await moveTo(cards, choice.n ? [...splitPath(choice.f), choice.n].join(SEP) : choice.f);
  };

  /** A picture's mood: the light and the Jukebox music that come on when it becomes the backdrop. */
  const askMood = async (c) => {
    if (!c?.pic) return;
    const m = moodOf(c.pic) ?? { time: "", music: "" };
    const lists = jukeboxPlaylists();
    const jb = !!jukebox();
    const musicVal = m.music === "silence" ? "silence" : m.music ? `${m.music.playlistId}|${m.music.trackId ?? ""}` : "";
    const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(label)}</option>`;
    const times = Object.entries(TIME_PRESETS).filter(([k]) => k !== "default").map(([k, p]) => opt(k, p.label, m.time)).join("");
    const music = [opt("", "Leave the music as it is", musicVal), opt("silence", "Pause the Jukebox", musicVal)]
      .concat(lists.map((pl) => `<optgroup label="${esc(pl.name)}">${opt(`${pl.id}|`, `${pl.name}: from the top`, musicVal)}${pl.tracks.map((t) => opt(`${pl.id}|${t.id}`, t.title, musicVal)).join("")}</optgroup>`)).join("");
    const row = "display:flex;flex-direction:column;gap:4px;margin-top:8px";
    const res = await foundry.applications.api.DialogV2.prompt({
      window: { title: `Mood for “${c.name}”`, icon: "fa-solid fa-wand-magic-sparkles" },
      position: { width: 440 },
      content: `<p style="margin:0 0 6px">When this becomes the backdrop, these come on with it. The weather is left alone.</p>
        <label style="${row}">Light<select name="time">${opt("", "Leave the light as it is", m.time)}${times}${opt("custom", "Own color…", m.time)}</select></label>
        <div style="display:flex;gap:10px;align-items:end;margin-top:6px"><label style="display:flex;flex-direction:column;gap:4px">Own color<input type="color" name="tint" value="${esc(m.tint ?? "#7a0f1c")}"></label>
          <label style="display:flex;flex-direction:column;gap:4px;flex:1">How strong (own color only)<input type="range" name="strength" min="0.05" max="0.9" step="0.05" value="${m.strength ?? 0.35}"></label></div>
        <label style="${row}">Jukebox${jb ? `<select name="music">${music}</select>` : `<span class="sv-muted">The Jukebox (Chronicle Ambiance 0.13 or newer) isn't on, so only the light can be set.</span>`}</label>`,
      ok: {
        label: "Save mood",
        callback: (e, button) => {
          const f = button.form.elements;
          const mv = f.music?.value ?? musicVal;
          const [playlistId, trackId] = mv.includes("|") ? mv.split("|") : ["", ""];
          return { time: f.time.value, tint: f.tint.value, strength: Number(f.strength.value), music: mv === "silence" ? "silence" : playlistId ? { playlistId, ...(trackId ? { trackId } : {}) } : "" };
        }
      },
      buttons: [{ action: "clear", label: "No mood", callback: () => "clear" }],
      rejectClose: false
    }).catch(() => null);
    if (!res) return;
    await setMood(c.pic, res === "clear" ? null : res);
    const now = res === "clear" ? null : normalizeMood(res);
    api.say(now ? `${c.name} now brings: ${moodLabel(now, { playlists: lists })}.` : `${c.name} has no mood now.`);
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
      { icon: "fa-wand-magic-sparkles", label: moodOf(c.pic) ? "Mood (music and light)… ✓" : "Mood (music and light)…", run: () => askMood(c), off: !c.pic },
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
    const missing = missingMaster();
    const scoutCount = all.filter((c) => c.scout).length;
    return `<div class="sv-bar">
      <input type="search" class="sv-search" data-q placeholder="Search scenes, backdrops and folders… ( / )" value="${esc(host.q)}" aria-label="Search scenes" autocomplete="off">
      <span class="sv-chips">${chip("all", "All", all.length)}${chip("scenes", '<i class="fa-solid fa-map"></i> Scenes', scenes.length)}${chip("backdrops", '<i class="fa-solid fa-image"></i> Backdrops', backs.length)}${scoutCount ? chip("scout", '<i class="fa-solid fa-binoculars"></i> Scout', scoutCount) : ""}${chip("unfiled", "No folder", all.filter((c) => !c.folderId).length)}</span>
      <span class="sv-spacer"></span>
      ${missing.length ? `<button type="button" class="sv-btn" data-restoremaster data-tooltip="${esc(`Make the missing master folders: ${missing.map((m) => m.name).join(", ")}`)}"><i class="fa-solid fa-folder-tree"></i> Restore ${missing.length === 1 ? "a master folder" : `${missing.length} master folders`}</button>` : ""}
      <button type="button" class="sv-btn" data-newfolder data-tooltip="A new top-level folder"><i class="fa-solid fa-folder-plus"></i> New folder</button>
      <button type="button" class="sv-btn sv-sortall ${host.sort.all === "new" ? "on" : ""}" data-sortall data-tooltip="${host.sort.all === "new" ? "Every folder: newest first (what was generated, saved or dragged in last is on top). Click for A to Z." : "Every folder: A to Z. Click for newest first (what was generated, saved or dragged in last on top)."} Each folder also has its own sort button."><i class="fa-solid ${host.sort.all === "new" ? "fa-clock-rotate-left" : "fa-arrow-down-a-z"}"></i> ${host.sort.all === "new" ? "Newest first" : "A to Z"}</button>
      <span class="sv-folds"><button type="button" class="sv-link" data-folds="open">Open all</button> · <button type="button" class="sv-link" data-folds="shut">Fold all</button></span>
      <button type="button" class="sv-iconbtn ${host.peek ? "on" : ""}" data-peektoggle data-tooltip="${host.peek ? "Hovering a picture shows it large (click to turn off)" : "Show a picture large when you hover it"}" aria-pressed="${host.peek}"><i class="fa-solid fa-magnifying-glass-plus"></i></button>
      <label class="sv-size" data-tooltip="Card size"><i class="fa-solid fa-image"></i><input type="range" data-size min="140" max="360" step="10" value="${host.size}" aria-label="Card size"></label>
    </div>`;
  };

  const selbarHtml = () => {
    return `<div class="sv-selbar" ${host.sel.size ? "" : "hidden"}><i class="fa-solid fa-hand-pointer"></i> <b>${host.sel.size} selected</b> <span class="sv-muted">Drag them onto a folder or Tonight, or</span>
      <button type="button" class="sv-btn" data-seltonight><i class="fa-solid fa-list-ol"></i> Add to Tonight</button>
      <button type="button" class="sv-btn" data-selmove><i class="fa-solid fa-folder-tree"></i> Move to…</button>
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
      moods[String(c.pic ?? "").replace(/^\/+/, "")] ? `<span class="sv-badge sv-b-mood" title="${esc(`Mood: ${moodLabel(moods[String(c.pic).replace(/^\/+/, "")], { playlists: lists })}`)}"><i class="fa-solid fa-wand-magic-sparkles"></i></span>` : "",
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

  let moods = {};
  let lists = [];

  const sectionHtml = (sec, listed, searching) => {
    const foldKey = sec.key ? `p:${sec.key}` : "p:_none";
    const open = searching || !host.closed.has(foldKey);
    const isMaster = sec.master >= 0;
    const tools = sec.key ? `<span class="sv-ftools">
        <button type="button" data-ftool="sub" data-path="${esc(sec.path)}" data-tooltip="New folder inside"><i class="fa-solid fa-folder-plus"></i></button>
        ${isMaster ? "" : `<button type="button" data-ftool="rename" data-path="${esc(sec.path)}" data-tooltip="Rename folder"><i class="fa-solid fa-pen"></i></button>
        <button type="button" data-ftool="delete" data-path="${esc(sec.path)}" data-tooltip="Delete folder (what's in it moves up a level)"><i class="fa-solid fa-trash"></i></button>`}
      </span>` : "";
    const how = sortFor(foldKey);
    const own = foldKey in host.sort.folders;
    const sortBtn = sec.cards.length > 1 ? `<button type="button" class="sv-fsort ${how === "new" ? "on" : ""} ${own ? "own" : ""}" data-fsort="${esc(foldKey)}" data-tooltip="${how === "new" ? "This folder: newest first. Click for A to Z." : "This folder: A to Z. Click for newest first (last generated or dragged in on top)."}" aria-label="Sort this folder"><i class="fa-solid ${how === "new" ? "fa-clock-rotate-left" : "fa-arrow-down-a-z"}"></i>${how === "new" ? "<span>Newest</span>" : ""}</button>` : "";
    const num = isMaster ? `<span class="sv-fnum">${String(sec.master + 1).padStart(2, "0")}</span>` : "";
    const below = sec.total - sec.cards.length;
    return `<section class="sv-folder ${open ? "" : "shut"} ${isMaster ? "sv-master" : ""}" data-folder-path="${esc(sec.path)}" style="--sv-depth:${sec.depth};${sec.color ? `--sv-fcolor:${esc(sec.color)}` : ""}">
      <header class="sv-fhead">
        <button type="button" class="sv-fold" data-fold="${esc(foldKey)}" aria-expanded="${open}"><i class="fa-solid fa-chevron-${open ? "down" : "right"}"></i>${num}<i class="fa-solid fa-folder${open ? "-open" : ""} sv-ficon"></i><span class="sv-fname">${esc(sec.name)}</span><span class="sv-count" title="${below ? `${sec.cards.length} here, ${below} in folders inside` : ""}">${sec.total}</span>${sec.total ? "" : `<span class="sv-muted sv-fempty">empty: drag scenes or backdrops here</span>`}</button>
        ${sortBtn}${tools}
      </header>
      ${open && sec.cards.length ? `<div class="sv-grid">${sortCards(sec.cards, how).map((c) => cardHtml(c, listed)).join("")}</div>` : ""}
    </section>`;
  };

  /** Is a section hidden because a folder above it is folded? */
  const underShut = (sec) => {
    const names = splitPath(sec.path);
    for (let i = 1; i < names.length; i++) if (host.closed.has(`p:${pathKey(names.slice(0, i))}`)) return true;
    return false;
  };

  const listHtml = (data) => {
    const { scenes, backs } = data;
    const searching = !!host.q.trim() || !["all", "scenes", "backdrops"].includes(host.filter);
    const listed = onList();
    moods = getMoods();
    lists = jukeboxPlaylists();
    const shown = filterCards([...scenes, ...backs], host);
    const total = scenes.length + backs.length;
    if (!total && !getMaster().length) return `<div class="sv-blank"><i class="fa-solid fa-map"></i><p>No scenes or backdrops yet.</p>${scoutOn ? `<p>Find some with the <b>Scene Scout</b> bar above.</p>` : ""}</div>`;
    if (!shown.length && searching) return `<p class="sv-empty">Nothing matches that.${scoutOn && host.q.trim() ? ` <button type="button" class="sv-link" data-scoutthis>Look for “${esc(host.q.trim())}” with Scene Scout</button>` : ""}</p>`;
    const sections = treeOf(shown, { searching });
    return `<div class="sv-folders">${sections.filter((sec) => searching || !underShut(sec)).map((sec) => sectionHtml(sec, listed, searching)).join("")}</div>`;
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
      const name = await ask("New folder", "Name");
      if (name) await sceneFolderFor(name.replace(/\//g, "-"));
    });
    root.querySelector("[data-restoremaster]")?.addEventListener("click", async (ev) => {
      ev.currentTarget.disabled = true;
      const n = await ensureMasterFolders();
      api.say(n ? `made ${n} master ${n === 1 ? "folder" : "folders"} again.` : "the master folders are all there.");
    });
    root.querySelector("[data-sortall]")?.addEventListener("click", () => {
      host.sort = { all: host.sort.all === "new" ? "name" : "new", folders: {} }; // the tab-wide choice resets each folder's own
      keepSort();
      draw();
    });
    root.querySelectorAll("[data-folds]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.folds === "open") host.closed.clear();
      else {
        for (const sec of treeOf([...allCards().scenes, ...allCards().backs])) host.closed.add(sec.key ? `p:${sec.key}` : "p:_none");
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
      ev.stopPropagation();
      box.classList.remove("sv-over");
      root.classList.remove("sv-dragging");
      const got = picturesIn(ev);
      const dropAt = ev.target.closest?.("[data-tl]");
      if (got) {
        const added = await addDropped(got, "");
        const cards = added.map((e) => backdropCardOf(e, { backdrop: api.backdrop(), folders: getFolders() }));
        if (!cards.length) return;
        const { list } = addItems(getSetList(), cards.map(setListItemOf), { before: dropAt ? Number(dropAt.dataset.i) : null });
        await saveSetList(list);
        return;
      }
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
    list.querySelectorAll("[data-fsort]").forEach((b) => b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const k = b.dataset.fsort;
      const next = sortFor(k) === "new" ? "name" : "new";
      if (next === host.sort.all) delete host.sort.folders[k]; // back to what every folder does
      else host.sort.folders[k] = next;
      keepSort();
      drawList();
    }));
    list.querySelectorAll("[data-ftool]").forEach((b) => b.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const path = b.dataset.path;
      const name = splitPath(path).pop() ?? "";
      const what = b.dataset.ftool;
      if (what === "sub") {
        const sub = await ask(`New folder in ${name}`, "Name");
        if (sub) {
          host.closed.delete(`p:${pathKey(path)}`);
          await sceneFolderFor([...splitPath(path), sub.replace(/\//g, "-")].join(SEP));
        }
      } else if (what === "rename") {
        const n = await ask("Rename folder", "Name", name);
        if (n && n !== name) await renamePath(path, n.replace(/\//g, "-"));
      } else if (what === "delete") {
        const { scenes, pics } = countIn(path);
        const what = [scenes ? `${scenes} ${scenes === 1 ? "scene" : "scenes"}` : "", pics ? `${pics} Library ${pics === 1 ? "picture" : "pictures"}` : ""].filter(Boolean).join(" and ");
        const ok = await foundry.applications.api.DialogV2.confirm({
          window: { title: "Delete folder" },
          content: `<p>Delete the folder <b>${esc(name)}</b>? ${what ? `Its ${what} move up a level, and folders inside it do too.` : "It is empty."} Nothing in it is deleted.</p>`,
          rejectClose: false
        }).catch(() => false);
        if (ok) await deletePath(path);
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
    list.querySelectorAll("[data-folder-path]").forEach((zone) => {
      zone.addEventListener("dragover", (ev) => { ev.preventDefault(); ev.stopPropagation(); list.querySelectorAll(".sv-over").forEach((z) => z !== zone && z.classList.remove("sv-over")); zone.classList.add("sv-over"); });
      zone.addEventListener("dragleave", (ev) => { if (!zone.contains(ev.relatedTarget)) zone.classList.remove("sv-over"); });
      zone.addEventListener("drop", async (ev) => {
        zone.classList.remove("sv-over");
        root.classList.remove("sv-dragging");
        const got = picturesIn(ev);
        if (got) {
          ev.preventDefault();
          ev.stopPropagation();
          await addDropped(got, zone.dataset.folderPath);
          return;
        }
        let data = null;
        try { data = JSON.parse(ev.dataTransfer.getData("text/plain")); } catch { return; }
        // our own cards carry their keys; a scene dragged in from the sidebar carries its uuid
        const keys = Array.isArray(data?.mtCards) ? data.mtCards : data?.type === "Scene" && /^Scene\.[A-Za-z0-9]+$/.test(data.uuid ?? "") ? [`s:${data.uuid.slice(6)}`] : [];
        if (!keys.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        const target = zone.dataset.folderPath;
        const mine = cardsOf(keys).filter((c) => pathKey(c.path) !== pathKey(target));
        if (mine.length) await moveTo(mine, target);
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
