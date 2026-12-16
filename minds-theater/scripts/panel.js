import {
  MODULE_ID, TIME_PRESETS, MIST_PRESETS, getState, getLiveState, commit, commitLive, getLibrary, getFolders,
  getPresets, savePresets, getGroupPresets, saveGroupPresets, lightFromPreset, defaultState, randomId, isPreview, startPreview, discardPreview, sendPreview,
  BOX_SHAPES, BOX_FRAMES, BACK_KINDS, defaultBox, boxOf, backOf, groupMates, movers, faceTheMiddle, pruneGroups,
  defaultArrivals, ARRIVAL_KEYS, getArrivalPresets, saveArrivalPresets, ENTRANCES
} from "./state.js";
import { addToStage, addManyToStage, newGroup, tokenEntry, actorEntry, entriesFromDropData, figureOp } from "./cast.js";
export { addToStage };
import {
  uploadFiles, pickFile, pickPortraits, pickFolder, importFolder, addToLibrary, removeFromLibrary, renameInLibrary, handleDrop, kindOf,
  createFolder, renameFolder, deleteFolder, moveToFolder, folderPath, folderAndDescendants
} from "./library.js";
import { overlay } from "./overlay-instance.js";
import { cssFont } from "./overlay.js";
import { mountSceneBrowser, closeSceneBrowserOverlays } from "./scenes-view.js";
import { moodOf, moodLight, playMoodMusic } from "./moods.js";
import { scenePicture } from "./scene-picture.js";
import { mountGroups } from "./groups-view.js";
import { EXT } from "./extension-registry.js";
import { mountActors } from "./actors-view.js";
import { applyPreset, presetFromStage, normalizePreset } from "./groups.js";
import { dropEntries } from "./drop.js";
import { choicesFor, actorOfFigure } from "./suite.js";
import { wireSelection, dragIds } from "./library-select.js";
import { normalizeShelf, addToShelf, removeFromShelf, addManyToShelf, shelfActors, shelvesItself, folderInfoOf } from "./actors.js";

/** An Actor's place among the Actors sidebar's folders, as a sort key. */
const actorFolderKey = (actor) => folderInfoOf(actor).folderKey;
import { openPortraitPicker } from "./portrait-pick.js";
import { wantThumbs, thumbsWaiting, onThumbs } from "./thumbs.js";
import { setBackstage, isBackstage } from "./backstage.js";
import { stripHtml, wireStrip } from "./scene-strip.js";
import { followNow, dateLine, calendarApi, calendarPreset } from "./run-control.js";
import { twinOfSrc } from "./lib-view.js";
import { normalizeAccess, CAPABILITIES } from "./player-access.js";
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const { ApplicationV2 } = foundry.applications.api;

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const isVid = (e) => (e?.kind ?? kindOf(e?.src)) === "video";

/** The CSS for what is behind a boxed picture (a color, a picture, or nothing: the dark card). */
function backStyle(box) {
  const back = backOf(box);
  if (back.kind === "color") return `background-color:${esc(back.color)}`;
  if (back.kind === "image") return `background-image:url('${esc(String(back.src).replace(/'/g, "%27"))}');background-size:cover;background-position:center`;
  return "";
}

/** The "behind the picture" controls. `key` is how the fields are named (data-fg for a person, data-bind for New Arrivals). */
function backControls(box, { fg = null, bind = null, owner = "" }) {
  const b = backOf(box);
  const at = (k) => (fg ? `data-fg="${fg}" data-fgkey="box.back.${k}"` : `data-bind="${bind}.back.${k}"`);
  return `<div class="mt-box-row mt-back-row" data-backdrop="${owner}">
      <label data-tooltip="What shows through the parts of the picture that are transparent">Behind the picture
        <select ${at("kind")}>${Object.entries(BACK_KINDS).map(([k, v]) => `<option value="${k}" ${k === b.kind ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
      ${b.kind === "color" ? `<label data-tooltip="Pick the color">Color <input type="color" value="${esc(b.color)}" ${at("color")} /></label>` : ""}
      ${b.kind === "image" ? `<span class="mt-back-thumb" style="${backStyle(box)}"></span>` : ""}
      <button type="button" class="mt-mini" data-action="mtPick" data-pick="back:${owner}" data-tooltip="Choose a picture from the Library (or drop one here)"><i class="fa-solid fa-image"></i> ${b.src ? "Change picture" : "Choose picture"}</button>
    </div>`;
}

function media(entry, cls = "", { controls = false } = {}) {
  if (!entry?.src) return "";
  return isVid(entry)
    ? `<video class="${cls}" src="${esc(entry.src)}#t=0.5" muted loop playsinline preload="metadata" ${controls ? "controls" : ""}></video>`
    : `<img class="${cls}" src="${esc(entry.src)}" loading="lazy" alt="" draggable="false" />`;
}

/** What a Library card shows: the small preview when there is one; a placeholder that asks for one when there is not (the GM's screen makes it once the card is in view, see
 * thumbs.js). Only a screen that cannot make previews (a player's) falls back to the full picture. */
function preview(entry) {
  if (!entry?.src) return "";
  if (isVid(entry)) return media(entry);
  if (entry.thumb) return `<img src="${esc(entry.thumb)}" loading="lazy" decoding="async" alt="" draggable="false" />`;
  if (!game.user.isGM) return `<img src="${esc(entry.src)}" loading="lazy" decoding="async" alt="" draggable="false" />`;
  return `<div class="mt-thumb-wait" data-thumb-for="${esc(entry.id)}"><i class="fa-solid fa-image"></i></div>`;
}

export function setBackground(entry, { mood = true } = {}) {
  const lit = mood ? moodLight(moodOf(entry.src)) : null;
  commit((s) => {
    if (lit) {
      // the picture's mood: its light goes on with it (and Follow the Calendar steps aside, as when a time is picked by hand)
      s.atmosphere.followCalendar = false;
      s.atmosphere.time = lit.time;
      s.atmosphere.light = lit.light;
    }
    s.bg = {
      src: entry.src,
      kind: entry.kind ?? kindOf(entry.src),
      name: entry.name ?? "",
      fit: s.bg?.fit ?? "cover",
      kenBurns: s.bg?.kenBurns ?? false,
      muted: s.bg?.muted ?? true
    };
  });
  if (mood && !isPreview()) playMoodMusic(entry.src); // a private preview keeps the table's music as it is
}

export class TheaterPanel extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "minds-theater-panel",
    classes: ["minds-theater-panel"],
    tag: "div",
    window: { title: "Mind's Theater", icon: "fa-solid fa-masks-theater", resizable: true },
    position: { width: 940, height: 760 },
    actions: {
      mtTab: TheaterPanel.#onTab,
      mtBackstage: () => setBackstage(),
      mtEnter: TheaterPanel.#onEnter,
      mtExit: TheaterPanel.#onExit,
      mtReplay: TheaterPanel.#onReplay,
      mtPreview: TheaterPanel.#onPreview,
      mtPick: TheaterPanel.#onPick,
      mtPickActor: TheaterPanel.#onPickActor,
      mtWear: TheaterPanel.#onWear,
      mtCancelPick: TheaterPanel.#onCancelPick,
      mtClearBg: TheaterPanel.#onClearBg,
      mtFg: TheaterPanel.#onFg,
      mtCast: TheaterPanel.#onCast,
      mtGroup: TheaterPanel.#onGroup,
      mtArrive: TheaterPanel.#onArrive,
      mtUpload: TheaterPanel.#onUpload,
      mtAddFile: TheaterPanel.#onAddFile,
      mtAddFolder: TheaterPanel.#onAddFolder,
      mtFilter: TheaterPanel.#onFilter,
      mtUse: TheaterPanel.#onUse,
      mtRename: TheaterPanel.#onRename,
      mtRemoveLib: TheaterPanel.#onRemoveLib,
      mtLightbox: TheaterPanel.#onLightbox,
      mtLightboxNav: TheaterPanel.#onLightboxNav,
      mtCloseLightbox: TheaterPanel.#onCloseLightbox,
      mtTime: TheaterPanel.#onTime,
      mtMistColor: TheaterPanel.#onMistColor,
      mtSavePreset: TheaterPanel.#onSavePreset,
      mtLoadPreset: TheaterPanel.#onLoadPreset,
      mtDeletePreset: TheaterPanel.#onDeletePreset,
      mtReset: TheaterPanel.#onReset,
      mtStartPreview: TheaterPanel.#onStartPreview,
      mtSendPreview: TheaterPanel.#onSendPreview,
      mtDiscardPreview: TheaterPanel.#onDiscardPreview,
      mtOpenFolder: TheaterPanel.#onOpenFolder,
      mtNewFolder: TheaterPanel.#onNewFolder,
      mtRenameFolder: TheaterPanel.#onRenameFolder,
      mtDeleteFolder: TheaterPanel.#onDeleteFolder,
      mtMove: TheaterPanel.#onMove,
      mtTwin: TheaterPanel.#onTwin
    }
  };

  constructor(options = {}) {
    super(options);
    this.mtv = { tab: "stage", filter: "all", search: "", pick: null, lightbox: null, status: "", folder: null, sendTitle: true, sel: new Set() };
  }

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  async _renderHTML() {
    const v = this.mtv;
    const s = getState();
    const tabs = [
      ["stage", "fa-solid fa-masks-theater", "Stage"],
      ["scenes", "fa-solid fa-map", "Scenes"],
      ["characters", "fa-solid fa-user-group", "Characters"],
      ["groups", "fa-solid fa-users-rectangle", "Groups"],
      ["atmosphere", "fa-solid fa-cloud-moon", "Atmosphere"],
      ["transition", "fa-solid fa-clapperboard", "Title Card"],
      ["display", "fa-solid fa-sliders", "Display & Presets"]
    ];
    // tabs other modules have added come after the panel's own
    for (const t of EXT.tabs.list()) tabs.push([t.id, t.icon, t.label]);
    const nav = tabs
      .map(([id, icon, label]) => `<button type="button" class="mt-tabbtn ${v.tab === id ? "active" : ""}" data-action="mtTab" data-target="${id}"><i class="${icon}"></i><span>${label}</span></button>`)
      .join("");
    let body = "";
    if (v.tab === "library") body = `<div class="mt-pagehead"><button type="button" data-action="mtCancelPick"><i class="fa-solid fa-arrow-left"></i> Back</button><span class="mt-pagehead-title"><i class="fa-solid fa-images"></i> Pictures</span><span class="mt-muted">Uploaded pictures and videos, for props, backdrops and what goes behind a portrait.</span></div>${this.#library(s)}`;
    else if (v.tab === "characters") body = this.#characters();
    else if (v.tab === "groups") body = `<div class="mt-groups-tab" data-mt-groups></div>`;
    else if (v.tab === "scenes") body = `<div class="mt-scenes" data-mt-scenes></div>`;
    else if (v.tab === "atmosphere") body = this.#atmosphere(s);
    else if (v.tab === "transition") body = this.#transition(s);
    else if (v.tab === "display") body = this.#display(s);
    else if (EXT.tabs.get(v.tab)) body = `<div class="mt-ext-tab" data-mt-ext="${esc(v.tab)}"></div>`;
    else body = this.#stage(s);
    return `
      <div class="mt-panel">
        <header class="mt-head">
          <nav class="mt-tabs">${nav}</nav>
          ${isPreview()
            ? `<div class="mt-live preview"><i class="fa-solid fa-eye"></i> Previewing — only you</div>`
            : `<div class="mt-live ${getLiveState().active ? "on" : ""}">${getLiveState().active ? `<i class="fa-solid fa-circle"></i> Live for players` : `<i class="fa-regular fa-circle"></i> Not showing`}</div>`}
          ${!isPreview() && getLiveState().active ? `<button type="button" class="mt-backstage-btn ${isBackstage() ? "on" : ""}" data-action="mtBackstage" data-tooltip="${isBackstage() ? "Show the stage on your screen again" : "Hide the stage on your screen only, to prep other scenes; the players keep it"}"><i class="fa-solid fa-${isBackstage() ? "arrow-right-to-bracket" : "person-walking-dashed-line-arrow-right"}"></i> ${isBackstage() ? "Back to the stage" : "Step backstage"}</button>` : ""}
        </header>
        ${stripHtml()}
        ${v.status ? `<div class="mt-status">${esc(v.status)}</div>` : ""}
        <section class="mt-body" data-tabbody="${v.tab}">${body}</section>
        ${v.lightbox ? this.#lightbox() : ""}
      </div>`;
  }

  _replaceHTML(result, content) {
    const scroller = content.querySelector(".mt-body");
    const scroll = scroller?.scrollTop ?? 0;
    const sameTab = scroller?.dataset.tabbody === this.mtv.tab;
    content.innerHTML = result;
    // the place goes back after _onRender: the Scenes, Groups and Characters tabs fill themselves in there, and before that there is nothing to scroll
    this._keepScroll = sameTab ? scroll : null;
    if (sameTab) {
      const next = content.querySelector(".mt-body");
      if (next) next.scrollTop = scroll;
    }
  }

  /* ---------------- Stage ---------------- */

  #stage(s) {
    const bg = s.bg;
    const cast = s.fg
      .map((f, i) => {
        const focus = s.focusId === f.id;
        const btn = (act, icon, title, on = false) =>
          `<button type="button" class="mt-icon ${on ? "on" : ""}" data-action="mtFg" data-op="${act}" data-id="${f.id}" data-tooltip="${title}" aria-label="${title}"><i class="${icon}"></i></button>`;
        const boxed = f.mode === "box";
        const b = boxOf(f);
        const fr = BOX_FRAMES[b.frame] ?? BOX_FRAMES.starlight;
        const sel = (key, list, cur) =>
          `<select data-fg="${f.id}" data-fgkey="${key}">${Object.entries(list).map(([k, v]) => `<option value="${k}" ${k === cur ? "selected" : ""}>${esc(typeof v === "string" ? `${v} (${k})` : v.label)}</option>`).join("")}</select>`;
        const boxStyle = boxed
          ? `style="--ar:${String(b.shape).replace(":", "/")};--cx:${b.cropX}%;--cy:${b.cropY}%;--z:${b.zoom};--fl:${f.flip ? -1 : 1};--fa:${esc(b.color || fr.a)}"`
          : "";
        const modeSwitch = `<div class="mt-mode-switch" role="group" aria-label="Display mode">
            <button type="button" class="${boxed ? "" : "on"}" data-action="mtFg" data-op="mode-cutout" data-id="${f.id}" data-tooltip="Show the picture as-is — best for cut-outs with a transparent background"><i class="fa-solid fa-person"></i> Cut-out</button>
            <button type="button" class="${boxed ? "on" : ""}" data-action="mtFg" data-op="mode-box" data-id="${f.id}" data-tooltip="Frame the picture in a glowing star-bordered box — for pictures that aren't cut out"><i class="fa-regular fa-square"></i> Shadow Box</button>
          </div>`;
        const boxControls = boxed
          ? `<div class="mt-box-controls">
              <div class="mt-cast-sliders">
                <label>Crop ← → <input type="range" min="0" max="100" step="0.5" value="${b.cropX}" data-fg="${f.id}" data-fgkey="box.cropX" /></label>
                <label>Crop ↑ ↓ <input type="range" min="0" max="100" step="0.5" value="${b.cropY}" data-fg="${f.id}" data-fgkey="box.cropY" /></label>
                <label>Zoom <input type="range" min="1" max="4" step="0.02" value="${b.zoom}" data-fg="${f.id}" data-fgkey="box.zoom" /></label>
                <label>Edge shadow <input type="range" min="0" max="1" step="0.05" value="${b.shade}" data-fg="${f.id}" data-fgkey="box.shade" /></label>
              </div>
              <div class="mt-box-row">
                <label>Shape ${sel("box.shape", BOX_SHAPES, b.shape)}</label>
                <label>Border ${sel("box.frame", BOX_FRAMES, b.frame)}</label>
                <label data-tooltip="Pick your own border color (Reset goes back to the border's own color)">Color <input type="color" value="${esc(b.color || fr.a)}" data-fg="${f.id}" data-fgkey="box.color" /></label>
                ${b.color ? `<button type="button" class="mt-mini" data-action="mtFg" data-op="box-color-reset" data-id="${f.id}">Reset</button>` : ""}
                <button type="button" class="mt-mini" data-action="mtFg" data-op="box-crop-reset" data-id="${f.id}" data-tooltip="Center the crop and zoom out"><i class="fa-solid fa-crop-simple"></i> Reset crop</button>
              </div>
              ${backControls(b, { fg: f.id, owner: "fig:" + f.id })}
              <p class="mt-muted mt-box-hint"><i class="fa-solid fa-hand"></i> On the stage: <strong>Alt + drag</strong> the picture inside its box to crop, <strong>Alt + scroll</strong> to zoom.</p>
            </div>`
          : "";
        const grp = (s.groups ?? []).find((g) => g.id === f.group);
        const groupSel = `<label class="mt-group-pick" data-tooltip="People in the same group move together (unless the group is set to move one at a time; Ctrl-drag does the other)">
            <i class="fa-solid fa-link"></i>
            <select class="mt-group-select" data-fgid="${f.id}">
              <option value="">No group</option>
              ${(s.groups ?? []).map((g) => `<option value="${g.id}" ${g.id === f.group ? "selected" : ""}>${esc(g.name)}</option>`).join("")}
              <option value="__new">+ New group</option>
            </select></label>`;
        const enterSel = `<label class="mt-group-pick" data-tooltip="How they appear (and leave)"><i class="fa-solid fa-person-walking-arrow-right"></i>
            <select data-fg="${f.id}" data-fgkey="enter">${Object.entries(ENTRANCES).map(([k, v]) => `<option value="${k}" ${k === (f.enter || "fade") ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>`;
        const lookBtn = `<button type="button" class="mt-mini" data-action="mtFg" data-op="as-arrival" data-id="${f.id}" data-tooltip="Make new arrivals look like this one (size, height, mode and Shadow Box settings)"><i class="fa-solid fa-person-walking-arrow-right"></i> Use for new arrivals</button>`;
        const wearer = actorOfFigure(f);
        const wears = wearer ? choicesFor(f, wearer) : [];
        const wearSel = wearer
          ? `<button type="button" class="mt-mini mt-wear" data-action="mtWear" data-id="${f.id}" data-tooltip="Choose which of this actor's pictures they wear (point at a name for a big look)"><i class="fa-solid fa-image-portrait"></i> ${esc(wears.find((c) => c.current)?.name ?? "Portrait")} <i class="fa-solid fa-caret-down"></i></button>
            <button type="button" class="mt-mini" data-action="mtFg" data-op="suite" data-id="${f.id}" data-tooltip="Add and arrange this actor's portraits"><i class="fa-solid fa-pen"></i> Portraits</button>`
          : "";
        return `
        <li class="mt-cast-row mt-state-${f.state} ${focus ? "mt-is-focus" : ""} ${boxed ? "mt-cast-boxed" : ""} ${grp ? "mt-in-group" : ""}" ${grp ? `style="--gc:${esc(grp.color)}"` : ""}>
          <div class="mt-cast-thumb ${boxed ? "mt-thumb-box" : ""}" ${boxStyle} ${boxed ? `data-backdrop="fig:${f.id}" data-tooltip="Drop a picture here to put it behind them"` : ""}>${boxed ? `<div class="mt-thumb-frame" style="${backStyle(b)}">${media(f)}</div>` : media(f)}</div>
          <div class="mt-cast-main">
            <div class="mt-cast-top">
              <input type="text" class="mt-cast-name" value="${esc(f.name)}" placeholder="Name (shown in spotlight)" data-fg="${f.id}" data-fgkey="name" />
              <div class="mt-cast-buttons">
                ${btn("show", "fa-solid fa-eye", "Fade in", f.state === "shown")}
                ${btn("recede", "fa-solid fa-circle-half-stroke", "Fade to the background", f.state === "receded")}
                ${btn("hide", "fa-solid fa-eye-slash", "Fade out", f.state === "hidden")}
                ${btn("focus", "fa-solid fa-star", focus ? "Remove spotlight" : "Spotlight", focus)}
                ${btn("flip", "fa-solid fa-arrows-left-right", "Flip", !!f.flip)}
                ${btn("up", "fa-solid fa-arrow-up", "Bring forward")}
                ${btn("down", "fa-solid fa-arrow-down", "Send back")}
                ${btn("remove", "fa-solid fa-xmark", "Remove from stage")}
              </div>
            </div>
            <div class="mt-cast-sliders">
              <label>Size <input type="range" min="10" max="160" step="1" value="${f.h ?? 70}" data-fg="${f.id}" data-fgkey="h" /></label>
              <label>Left ↔ Right <input type="range" min="-10" max="110" step="0.5" value="${f.x ?? 50}" data-fg="${f.id}" data-fgkey="x" /></label>
              <label>Up ↕ Down <input type="range" min="30" max="140" step="0.5" value="${f.y ?? 100}" data-fg="${f.id}" data-fgkey="y" /></label>
            </div>
            <div class="mt-cast-extras">${modeSwitch}${groupSel}${enterSel}${wearSel}${lookBtn}</div>
            ${boxControls}
          </div>
        </li>`;
      })
      .join("");

    return `
      ${this.#showbar(s)}

      <div class="mt-grid2">
        <div class="mt-box">
          <h3><i class="fa-solid fa-mountain-sun"></i> Background</h3>
          <div class="mt-bg-preview">${bg ? media(bg, "", {}) : `<div class="mt-empty">No background yet</div>`}</div>
          ${bg ? `<div class="mt-muted mt-ellipsis">${esc(bg.name || bg.src)}</div>` : ""}
          <div class="mt-row mt-wrap">
            <button type="button" class="mt-accent" data-action="mtTab" data-target="scenes" data-tooltip="Pick one of your scenes as the backdrop"><i class="fa-solid fa-map"></i> Choose a scene</button>
            <button type="button" data-action="mtPick" data-pick="bg" data-tooltip="Use an uploaded picture or video instead"><i class="fa-solid fa-images"></i> Picture…</button>
            ${bg ? `<button type="button" data-action="mtClearBg"><i class="fa-solid fa-xmark"></i> Clear</button>` : ""}
            ${(() => { const t = bg ? twinOfSrc(bg.src) : null; return t ? `<button type="button" data-action="mtTwin" data-id="${t.entry.id}" data-tooltip="The same place ${t.night ? "at night" : "by day"}${s.atmosphere.followCalendar ? " (Follow the Calendar does this by itself)" : ""}"><i class="fa-solid ${t.night ? "fa-moon" : "fa-sun"}"></i> ${t.night ? "Night version" : "Day version"}</button>` : ""; })()}
          </div>
          ${bg ? `
          <div class="mt-row mt-wrap">
            <label>Fit <select data-bind="bg.fit">
              <option value="cover" ${bg.fit !== "contain" ? "selected" : ""}>Fill screen</option>
              <option value="contain" ${bg.fit === "contain" ? "selected" : ""}>Show whole image</option>
            </select></label>
            <label class="mt-check"><input type="checkbox" data-bind="bg.kenBurns" ${bg.kenBurns ? "checked" : ""}/> Slow drift</label>
            ${isVid(bg) ? `<label class="mt-check"><input type="checkbox" data-bind="bg.muted" ${bg.muted !== false ? "checked" : ""}/> Mute video</label>` : ""}
          </div>` : ""}
        </div>
        <div class="mt-box">
          <h3><i class="fa-solid fa-location-dot"></i> On-screen caption</h3>
          <label class="mt-check"><input type="checkbox" data-bind="caption.show" ${s.caption.show ? "checked" : ""}/> Show a caption in the corner</label>
          <input type="text" data-bind="caption.text" value="${esc(s.caption.text)}" placeholder="${calendarApi() ? "The place (blank: the backdrop's name)" : "e.g. The Drowned Chapel — Midnight"}" />
          ${calendarApi() ? `<label class="mt-check" data-tooltip="Under the place: the chronicle's time, date and weather from the Clock, kept up to date on every screen"><input type="checkbox" data-bind="caption.clock" ${s.caption.clock !== false ? "checked" : ""}/> <i class="fa-solid fa-clock"></i> Add the time and weather</label>` : ""}
          <h3 class="mt-mt"><i class="fa-solid fa-sun"></i> Time of day</h3>
          ${calendarApi() ? `<label class="mt-check" data-tooltip="The stage turns to Dawn, Midday, Dusk, Night... as the chronicle Calendar's clock moves. Choosing a time yourself turns this off."><input type="checkbox" data-bind="atmosphere.followCalendar" ${s.atmosphere.followCalendar ? "checked" : ""}/> <i class="fa-solid fa-calendar-days"></i> Follow the Calendar${s.atmosphere.followCalendar && calendarPreset() ? ` <span class="mt-muted">(now ${esc(TIME_PRESETS[calendarPreset()]?.label ?? "")})</span>` : ""}</label>` : ""}
          <div class="mt-chips">${Object.entries(TIME_PRESETS)
            .map(([k, p]) => `<button type="button" class="mt-chip ${s.atmosphere.time === k ? "on" : ""}" data-action="mtTime" data-time="${k}"><i class="${p.icon}"></i> ${p.label}</button>`)
            .join("")}</div>
        </div>
      </div>

      ${this.#arrivals(s)}

      <div class="mt-box mt-dropzone" data-drop="stage">
        <h3><i class="fa-solid fa-people-group"></i> On stage <span class="mt-muted">(${s.fg.length})</span></h3>
        <div class="mt-row mt-wrap">
          <button type="button" class="mt-accent" data-action="mtTab" data-target="characters" data-tooltip="Pick from your characters"><i class="fa-solid fa-user-plus"></i> Bring someone on</button>
          <button type="button" data-action="mtPick" data-pick="fg" data-tooltip="Put an uploaded picture on stage (a prop, a stranger with no Actor)"><i class="fa-solid fa-image"></i> A picture…</button>
          <button type="button" data-action="mtCast" data-op="hideAll"><i class="fa-solid fa-eye-slash"></i> Fade all out</button>
          <button type="button" data-action="mtCast" data-op="showAll"><i class="fa-solid fa-eye"></i> Bring all back</button>
          <button type="button" data-action="mtCast" data-op="unfocus"><i class="fa-regular fa-star"></i> Clear spotlight</button>
          <button type="button" data-action="mtCast" data-op="removeHidden"><i class="fa-solid fa-broom"></i> Remove faded</button>
          <button type="button" class="mt-danger" data-action="mtCast" data-op="clearAll" data-tooltip="Take everyone off the stage in one go (they leave the way they came in)"><i class="fa-solid fa-user-slash"></i> Clear the stage</button>
          <button type="button" data-action="mtCast" data-op="tokens" data-tooltip="Put the tokens you have selected on the map onto the stage (as a group if there are several)"><i class="fa-solid fa-chess-pawn"></i> Add selected tokens</button>
        </div>
        ${this.#groupsBar(s)}
        <ul class="mt-cast">${cast || `<li class="mt-empty">Nobody on stage. Use “Bring someone on stage”, drag pictures, actors or items here (or straight onto the stage), or add your selected tokens.</li>`}</ul>
        <p class="mt-hint"><i class="fa-solid fa-hand-pointer"></i> On the stage itself: drag people to move them (their whole group moves along; hold Ctrl to move just one), double-click to spotlight, Shift + scroll to resize. Drop actors from the sidebar straight onto the stage.</p>
      </div>`;
  }

  /** Stage → New Arrivals: the starting look for anyone added to the stage, with saved presets. */
  #arrivals(s) {
    const a = { ...defaultArrivals(), ...(s.arrivals ?? {}) };
    const b = { ...defaultBox(), ...(a.box ?? {}) };
    const fr = BOX_FRAMES[b.frame] ?? BOX_FRAMES.starlight;
    const boxed = a.mode === "box";
    const rng = (bind, label, min, max, step, value, fmt) =>
      `<label class="mt-range"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-bind="${bind}" data-type="number" /><output>${fmt(value)}</output></label>`;
    const sel = (bind, list, cur) =>
      `<select data-bind="${bind}">${Object.entries(list).map(([k, v]) => `<option value="${k}" ${k === cur ? "selected" : ""}>${esc(typeof v === "string" ? v : v.label)}</option>`).join("")}</select>`;
    const presets = getArrivalPresets();
    const summary = [
      boxed ? `Shadow Box (${esc(BOX_SHAPES[b.shape] ?? b.shape)}, ${esc(fr.label)})` : "Cut-out",
      `size ${a.h}%`,
      a.state === "hidden" ? "arrive faded out" : null,
      a.entrance && a.entrance !== "fade" ? esc(ENTRANCES[a.entrance] ?? a.entrance).toLowerCase() : null
    ].filter(Boolean).join(" · ");
    return `
      <details class="mt-box mt-arrivals" ${this.mtv.arrivalsOpen ? "open" : ""}>
        <summary><h3><i class="fa-solid fa-person-walking-arrow-right"></i> New Arrivals</h3><span class="mt-muted mt-arrivals-sum">${summary}</span><i class="fa-solid fa-chevron-down mt-caret"></i></summary>
        <p class="mt-muted mt-arrivals-note">Everyone you add from now on starts with this look — from the library, dropped actors, tokens, anything. People already on stage don't change unless you press <em>Apply to everyone on stage</em>.</p>
        ${presets.length ? `<div class="mt-arrival-presets">${presets
          .map((pr) => `<span class="mt-arrival-preset"><button type="button" class="mt-chip" data-action="mtArrive" data-op="load" data-id="${pr.id}" data-tooltip="Use this preset for new arrivals"><i class="fa-solid fa-bookmark"></i> ${esc(pr.name)}</button><button type="button" class="mt-icon mt-arrival-del" data-action="mtArrive" data-op="delete" data-id="${pr.id}" data-tooltip="Delete preset" aria-label="Delete preset"><i class="fa-solid fa-xmark"></i></button></span>`)
          .join("")}</div>` : ""}
        <div class="mt-mode-switch mt-arrive-mode" role="group" aria-label="New arrivals come in as">
          <button type="button" class="${boxed ? "" : "on"}" data-action="mtArrive" data-op="mode-cutout"><i class="fa-solid fa-person"></i> Cut-out</button>
          <button type="button" class="${boxed ? "on" : ""}" data-action="mtArrive" data-op="mode-box"><i class="fa-regular fa-square"></i> Shadow Box</button>
        </div>
        <div class="mt-grid2 mt-arrive-grid">
          <div>
            ${rng("arrivals.h", "Size", 10, 160, 1, a.h, (x) => `${x}%`)}
            ${rng("arrivals.y", "Up ↕ Down (feet)", 30, 140, 0.5, a.y, (x) => `${x}%`)}
            <label class="mt-field"><span>Facing</span>${sel("arrivals.facing", { center: "Turn to face the middle", asis: "As the picture is", flip: "Always flipped" }, a.facing)}</label>
            <label class="mt-field"><span>Entrance</span>${sel("arrivals.entrance", ENTRANCES, a.entrance || "fade")}</label>
            <label class="mt-field"><span>They arrive</span>${sel("arrivals.state", { shown: "Visible right away", hidden: "Faded out (fade them in when ready)" }, a.state)}</label>
            <label class="mt-check"><input type="checkbox" data-bind="arrivals.name" ${a.name ? "checked" : ""}/> Fill in their name for the spotlight</label>
          </div>
          <div class="${boxed ? "" : "mt-dim-off"}">
            ${boxed ? "" : `<p class="mt-muted mt-tiny">Shadow Box settings (used when new arrivals come in as Shadow Boxes):</p>`}
            <label class="mt-field"><span>Shape</span>${sel("arrivals.box.shape", BOX_SHAPES, b.shape)}</label>
            <label class="mt-field"><span>Border</span>${sel("arrivals.box.frame", BOX_FRAMES, b.frame)}
              <input type="color" value="${esc(b.color || fr.a)}" data-bind="arrivals.box.color" data-tooltip="Your own border color" />
              ${b.color ? `<button type="button" class="mt-mini" data-action="mtArrive" data-op="color-reset">Reset</button>` : ""}</label>
            ${backControls(b, { bind: "arrivals.box", owner: "arrivals" })}
            ${rng("arrivals.box.shade", "Edge shadow", 0, 1, 0.05, b.shade, (x) => `${Math.round(x * 100)}%`)}
            ${rng("arrivals.box.cropX", "Crop ← →", 0, 100, 0.5, b.cropX, (x) => `${x}%`)}
            ${rng("arrivals.box.cropY", "Crop ↑ ↓", 0, 100, 0.5, b.cropY, (x) => `${x}%`)}
            ${rng("arrivals.box.zoom", "Zoom", 1, 4, 0.02, b.zoom, (x) => `${Number(x).toFixed(2)}×`)}
          </div>
        </div>
        <div class="mt-row mt-wrap mt-arrive-actions">
          <input type="text" class="mt-arrival-name" placeholder="Preset name, e.g. Party portraits" />
          <button type="button" class="mt-accent" data-action="mtArrive" data-op="save"><i class="fa-solid fa-floppy-disk"></i> Save as preset</button>
          <button type="button" data-action="mtArrive" data-op="apply" data-tooltip="Give everyone already on stage this size and look (positions stay)"><i class="fa-solid fa-wand-magic-sparkles"></i> Apply to everyone on stage</button>
          <button type="button" data-action="mtArrive" data-op="reset" data-tooltip="Back to the standard look"><i class="fa-solid fa-rotate-left"></i> Reset</button>
        </div>
      </details>`;
  }

  #groupsBar(s) {
    const groups = s.groups ?? [];
    if (!groups.length) return "";
    return `<div class="mt-groups">${groups
      .map((g) => {
        const n = s.fg.filter((f) => f.group === g.id).length;
        const b = (op, icon, tip) => `<button type="button" class="mt-icon" data-action="mtGroup" data-op="${op}" data-gid="${g.id}" data-tooltip="${tip}" aria-label="${tip}"><i class="${icon}"></i></button>`;
        return `<div class="mt-group" style="--gc:${esc(g.color)}">
          <span class="mt-group-dot"></span>
          <input type="text" class="mt-group-name" value="${esc(g.name)}" data-gid="${g.id}" aria-label="Group name" />
          <span class="mt-muted">${n}</span>
          ${b("show", "fa-solid fa-eye", "Fade the group in")}
          ${b("hide", "fa-solid fa-eye-slash", "Fade the group out")}
          ${b("recede", "fa-solid fa-circle-half-stroke", "Fade the group to the background")}
          <button type="button" class="mt-icon ${g.together === false ? "" : "mt-on"}" data-action="mtGroup" data-op="together" data-gid="${g.id}" data-tooltip="${g.together === false ? "Moving one at a time: click to move the group together (Ctrl-drag moves the group)" : "Moves together: click to move one at a time (Ctrl-drag moves just one)"}" aria-pressed="${g.together !== false}"><i class="fa-solid ${g.together === false ? "fa-person-walking" : "fa-link"}"></i></button>
          ${b("save", "fa-solid fa-floppy-disk", "Save this group (who, where they stand, how they look) in the Groups tab, to put on any scene")}
          ${b("ungroup", "fa-solid fa-link-slash", "Ungroup (everyone stays on stage)")}
        </div>`;
      })
      .join("")}</div>`;
  }

  #showbar(s) {
    const live = getLiveState();
    if (isPreview()) {
      return `
      <div class="mt-showbar mt-showbar-preview">
        <div class="mt-preview-note"><i class="fa-solid fa-eye"></i> <strong>Previewing privately.</strong> Only you see this stage. Players still see ${live.active ? "the current theater" : "the map"}.</div>
        <button type="button" class="mt-big mt-enter" data-action="mtSendPreview"><i class="fa-solid fa-paper-plane"></i> Send to everyone</button>
        ${live.active
          ? `<label class="mt-check"><input type="checkbox" class="mt-send-title" ${this.mtv.sendTitle ? "checked" : ""}/> Replay the title card</label>`
          : `<label class="mt-check"><input type="checkbox" data-bind="transition.enabled" ${s.transition.enabled ? "checked" : ""}/> Play the title card</label>`}
        <button type="button" data-action="mtPreview" data-tooltip="Only you see this"><i class="fa-solid fa-clapperboard"></i> Preview card</button>
        <button type="button" class="mt-danger" data-action="mtDiscardPreview"><i class="fa-solid fa-xmark"></i> Discard preview</button>
        ${live.active ? `<button type="button" data-action="mtExit" data-tooltip="Players return to the map"><i class="fa-solid fa-door-closed"></i> End the live theater</button>` : ""}
      </div>`;
    }
    return `
      <div class="mt-showbar">
        ${live.active
          ? `<button type="button" class="mt-big mt-exit" data-action="mtExit"><i class="fa-solid fa-door-closed"></i> Leave the Theater</button>`
          : `<button type="button" class="mt-big mt-enter" data-action="mtEnter"><i class="fa-solid fa-masks-theater"></i> Enter the Theater</button>`}
        <button type="button" class="mt-preview-btn" data-action="mtStartPreview" data-tooltip="Set the stage up privately, then send it to everyone"><i class="fa-solid fa-eye"></i> Preview privately</button>
        <label class="mt-check"><input type="checkbox" data-bind="transition.enabled" ${s.transition.enabled ? "checked" : ""}/> Play the title card</label>
        <button type="button" data-action="mtReplay" data-tooltip="Show the title card again for everyone"><i class="fa-solid fa-rotate-right"></i> Replay card</button>
        <button type="button" data-action="mtPreview" data-tooltip="Only you see this"><i class="fa-solid fa-clapperboard"></i> Preview card</button>
      </div>`;
  }

  /* ---------------- Library ---------------- */

  #currentFolder(folders = getFolders()) {
    const id = this.mtv.folder;
    return id && folders.some((f) => f.id === id) ? id : null;
  }

  /** Library entries in the current view (current folder, or search results across all folders). */
  #viewList() {
    const v = this.mtv;
    const folders = getFolders();
    const known = new Set(folders.map((f) => f.id));
    const q = v.search.trim().toLowerCase();
    const kindOk = (e) => v.filter === "all" || e.kind === v.filter;
    const all = getLibrary();
    if (q) return all.filter((e) => kindOk(e) && (e.name.toLowerCase().includes(q) || e.src.toLowerCase().includes(q) || (e.tags ?? []).some((t) => String(t).toLowerCase().includes(q))));
    const cur = this.#currentFolder(folders);
    return all.filter((e) => kindOk(e) && (known.has(e.folder) ? e.folder : null) === cur);
  }

  #library() {
    const v = this.mtv;
    const all = getLibrary();
    const folders = getFolders();
    const known = new Set(folders.map((f) => f.id));
    const cur = this.#currentFolder(folders);
    const searching = !!v.search.trim();
    const list = this.#viewList();
    const size = Math.min(520, Math.max(160, Number(game.settings.get(MODULE_ID, "cardSize")) || 260));

    // Breadcrumb
    const chain = [];
    let f = folders.find((x) => x.id === cur);
    while (f && chain.length < 20) {
      chain.unshift(f);
      f = folders.find((x) => x.id === f.parent);
    }
    const crumbs = [`<button type="button" class="mt-crumb ${!cur ? "on" : ""}" data-action="mtOpenFolder" data-id="" data-folder-drop=""><i class="fa-solid fa-house"></i> Library</button>`]
      .concat(chain.map((c) => `<i class="fa-solid fa-chevron-right mt-crumb-sep"></i><button type="button" class="mt-crumb ${c.id === cur ? "on" : ""}" data-action="mtOpenFolder" data-id="${c.id}" data-folder-drop="${c.id}">${esc(c.name)}</button>`))
      .join("");

    // Folder tiles
    const countIn = (id) => {
      const ids = new Set([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const x of folders) if (x.parent && ids.has(x.parent) && !ids.has(x.id)) { ids.add(x.id); grew = true; }
      }
      return all.filter((e) => ids.has(e.folder)).length;
    };
    const subfolders = searching ? [] : folders.filter((x) => (known.has(x.parent) ? x.parent : null) === cur).sort((a, b) => a.name.localeCompare(b.name));
    const folderTiles = subfolders
      .map((x) => {
        const sample = all.find((e) => e.folder === x.id && e.kind === "image" && e.thumb) ?? all.find((e) => e.folder === x.id && e.kind === "image");
        return `
        <div class="mt-folder" data-folder-drop="${x.id}" data-drag-folder="${x.id}" draggable="true">
          <button type="button" class="mt-folder-open" data-action="mtOpenFolder" data-id="${x.id}">
            <span class="mt-folder-icon">${sample?.thumb ? `<img src="${esc(sample.thumb)}" alt="" loading="lazy" decoding="async" />` : sample ? `<span class="mt-thumb-wait" data-thumb-for="${esc(sample.id)}"></span>` : ""}<i class="fa-solid fa-folder"></i></span>
            <span class="mt-folder-name mt-ellipsis">${esc(x.name)}</span>
            <span class="mt-muted">${countIn(x.id)}</span>
          </button>
          <span class="mt-folder-tools">
            <button type="button" class="mt-icon" data-action="mtRenameFolder" data-id="${x.id}" data-tooltip="Rename folder"><i class="fa-solid fa-pen"></i></button>
            <button type="button" class="mt-icon" data-action="mtDeleteFolder" data-id="${x.id}" data-tooltip="Delete folder (keeps the pictures)"><i class="fa-solid fa-trash"></i></button>
          </span>
        </div>`;
      })
      .join("");

    const cards = list
      .map((e) => {
        const where = searching && known.has(e.folder) ? folderPath(e.folder, folders).join(" › ") : "";
        return `
        <figure class="mt-lcard ${v.sel?.has(e.id) ? "mt-selected" : ""}" data-id="${e.id}" data-drag-item="${e.id}" draggable="true">
          <button type="button" class="mt-sel" data-sel="${e.id}" aria-pressed="${!!v.sel?.has(e.id)}" aria-label="Select ${esc(e.name)}" data-tooltip="Select (Shift-click to select a range), then drag any selected picture onto a folder"><i class="fa-solid fa-check"></i></button>
          <div class="mt-lcard-media" data-action="mtLightbox" data-id="${e.id}">
            ${preview(e)}
            ${e.kind === "video" ? `<span class="mt-badge"><i class="fa-solid fa-film"></i></span>` : ""}
            ${where ? `<span class="mt-badge mt-badge-folder"><i class="fa-solid fa-folder"></i> ${esc(where)}</span>` : ""}
          </div>
          <figcaption>
            <span class="mt-ellipsis" title="${esc(e.src)}">${esc(e.name)}</span>
            <span class="mt-lcard-tools">
              <button type="button" class="mt-icon" data-action="mtMove" data-id="${e.id}" data-tooltip="Move to folder"><i class="fa-solid fa-folder-tree"></i></button>
              <button type="button" class="mt-icon" data-action="mtRename" data-id="${e.id}" data-tooltip="Rename"><i class="fa-solid fa-pen"></i></button>
              <button type="button" class="mt-icon" data-action="mtRemoveLib" data-id="${e.id}" data-tooltip="Remove from library"><i class="fa-solid fa-trash"></i></button>
            </span>
          </figcaption>
          <div class="mt-lcard-use">
            <button type="button" data-action="mtUse" data-as="bg" data-id="${e.id}" class="${v.pick === "bg" ? "mt-accent" : ""}"><i class="fa-solid fa-mountain-sun"></i> Background</button>
            <button type="button" data-action="mtUse" data-as="fg" data-id="${e.id}" class="${v.pick === "fg" ? "mt-accent" : ""}"><i class="fa-solid fa-user-plus"></i> On stage</button>
          </div>
        </figure>`;
      })
      .join("");
    const chip = (id, label) => `<button type="button" class="mt-chip ${v.filter === id ? "on" : ""}" data-action="mtFilter" data-filter="${id}">${label}</button>`;
    const empty = searching
      ? `<div class="mt-empty mt-empty-big"><i class="fa-solid fa-magnifying-glass"></i><p>Nothing matches “${esc(v.search)}”.</p></div>`
      : cur
        ? `<div class="mt-empty mt-empty-big"><i class="fa-solid fa-folder-open"></i><p>This folder is empty.</p><p class="mt-muted">Upload here, or drag pictures onto this folder's name in the path above.</p></div>`
        : `<div class="mt-empty mt-empty-big"><i class="fa-solid fa-images"></i><p>Your library is empty.</p><p class="mt-muted">Upload pictures and webm videos, add files already in Foundry, import a whole folder, or drag files, actors and items here.</p></div>`;
    if (v.filter === "actors") {
      return `
      ${v.pick ? `<div class="mt-pickbar"><i class="fa-solid fa-hand-pointer"></i> ${v.pick === "bg" ? "Choose a background" : v.pick.startsWith("back:") ? "Choose who to put behind them" : "Choose who to bring on stage"} — click an Actor. <button type="button" data-action="mtCancelPick">Cancel</button></div>` : ""}
      <div class="mt-libbar mt-libbar-2"><div class="mt-chips">${chip("all", `All <span class="mt-muted">${all.length}</span>`)}${chip("image", "Pictures")}${chip("video", "Videos")}${chip("actors", "Actors")}</div></div>
      <div class="mt-actors-host" data-mt-actors="library"></div>`;
    }
    return `
      ${v.pick ? `<div class="mt-pickbar"><i class="fa-solid fa-hand-pointer"></i> ${v.pick === "bg" ? "Choose a background" : v.pick.startsWith("back:") ? "Choose the picture to put behind them" : "Choose who to bring on stage"} — click a picture, or use its button. <button type="button" data-action="mtCancelPick">Cancel</button></div>` : ""}
      <div class="mt-libbar">
        <button type="button" class="mt-accent" data-action="mtUpload"><i class="fa-solid fa-upload"></i> Upload from computer</button>
        <input type="file" class="mt-file" multiple accept="image/*,video/webm,video/mp4,.webm,.mp4" hidden />
        <button type="button" data-action="mtAddFile"><i class="fa-solid fa-file-image"></i> Add from Foundry files</button>
        <button type="button" data-action="mtAddFolder"><i class="fa-solid fa-folder-plus"></i> Import a folder</button>
        <button type="button" data-action="mtNewFolder"><i class="fa-solid fa-folder-plus"></i> New folder</button>
        <input type="search" class="mt-search" placeholder="Search all folders…" value="${esc(v.search)}" />
      </div>
      <div class="mt-libbar mt-libbar-2">
        <nav class="mt-crumbs">${searching ? `<span class="mt-muted"><i class="fa-solid fa-magnifying-glass"></i> Searching every folder</span>` : crumbs}</nav>
        <div class="mt-chips">${chip("all", `All <span class="mt-muted">${all.length}</span>`)}${chip("image", "Pictures")}${chip("video", "Videos")}${chip("actors", "Actors")}</div>
        <button type="button" class="mt-selall" data-selall data-tooltip="Select every picture shown here, then drag them onto a folder"><i class="fa-regular fa-square-check"></i> Select all</button>
        <label class="mt-size">Picture size <input type="range" class="mt-cardsize" min="160" max="520" step="10" value="${size}" /></label>
      </div>
      <div class="mt-selbar" data-selbar ${v.sel?.size ? "" : "hidden"}><i class="fa-solid fa-hand-pointer"></i> <b class="mt-selcount">${v.sel?.size ?? 0} selected</b> <span class="mt-muted">Drag any selected picture onto a folder (or the Library path above) to move them all.</span>
        <button type="button" data-selmove><i class="fa-solid fa-folder-tree"></i> Move to folder…</button><button type="button" class="mt-danger" data-seldelete><i class="fa-solid fa-trash"></i> Delete</button><button type="button" data-selclear>Clear</button></div>
      ${game.user.isGM && thumbsWaiting() ? `<div class="mt-thumbs-note"><i class="fa-solid fa-spinner fa-spin"></i> Making small previews of your pictures (once, in the background): <b class="mt-thumbs-left">${thumbsWaiting()}</b> to go.</div>` : ""}
      <div class="mt-dropzone mt-libwrap" data-drop="library">
        ${folderTiles ? `<div class="mt-folders">${folderTiles}</div>` : ""}
        <div class="mt-libgrid" style="--mt-card:${size}px">${cards || (folderTiles ? "" : empty)}</div>
      </div>`;
  }

  #lightbox() {
    const lib = this.#viewList();
    const i = lib.findIndex((e) => e.id === this.mtv.lightbox);
    const e = lib[i];
    if (!e) return "";
    return `
      <div class="mt-lightbox">
        <button type="button" class="mt-lb-close" data-action="mtCloseLightbox" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
        <button type="button" class="mt-lb-nav mt-lb-prev" data-action="mtLightboxNav" data-dir="-1" aria-label="Previous"><i class="fa-solid fa-chevron-left"></i></button>
        <div class="mt-lb-stage">${isVid(e) ? `<video src="${esc(e.src)}" autoplay muted loop playsinline></video>` : `<img src="${esc(e.src)}" alt="" />`}</div>
        <button type="button" class="mt-lb-nav mt-lb-next" data-action="mtLightboxNav" data-dir="1" aria-label="Next"><i class="fa-solid fa-chevron-right"></i></button>
        <div class="mt-lb-bar">
          <span class="mt-lb-name">${esc(e.name)} <span class="mt-muted">${i + 1} / ${lib.length}</span></span>
          <button type="button" data-action="mtUse" data-as="bg" data-id="${e.id}"><i class="fa-solid fa-mountain-sun"></i> Set as background</button>
          <button type="button" class="mt-accent" data-action="mtUse" data-as="fg" data-id="${e.id}"><i class="fa-solid fa-user-plus"></i> Bring on stage</button>
        </div>
      </div>`;
  }

  /* ---------------- Atmosphere ---------------- */

  #atmosphere(s) {
    const a = s.atmosphere;
    const L = a.light;
    const m = a.mist;
    const range = (bind, label, min, max, step, value, fmt = (x) => x) =>
      `<label class="mt-range"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-bind="${bind}" data-type="number" /><output>${fmt(value)}</output></label>`;
    const pct = (x) => `${Math.round(Number(x) * 100)}%`;
    return `
      <div class="mt-box">
        <h3><i class="fa-solid fa-sun"></i> Time of day & lighting</h3>
        <div class="mt-chips">${Object.entries(TIME_PRESETS)
          .map(([k, p]) => `<button type="button" class="mt-chip ${a.time === k ? "on" : ""}" data-action="mtTime" data-time="${k}"><i class="${p.icon}"></i> ${p.label}</button>`)
          .join("")}<span class="mt-chip mt-chip-static ${a.time === "custom" ? "on" : ""}"><i class="fa-solid fa-sliders"></i> Custom</span></div>
        <div class="mt-grid2 mt-tight">
          <div>
            ${range("atmosphere.light.brightness", "Brightness", 0.2, 1.6, 0.01, L.brightness, pct)}
            ${range("atmosphere.light.contrast", "Contrast", 0.5, 1.6, 0.01, L.contrast, pct)}
            ${range("atmosphere.light.saturation", "Color", 0, 2, 0.01, L.saturation, pct)}
          </div>
          <div>
            <label class="mt-range"><span>Light color</span><input type="color" value="${esc(L.tint)}" data-bind="atmosphere.light.tint" /><output></output></label>
            ${range("atmosphere.light.tintStrength", "Light strength", 0, 1, 0.01, L.tintStrength, pct)}
            <label class="mt-range"><span>Light blend</span><select data-bind="atmosphere.light.blend">
              ${["multiply", "soft-light", "overlay", "color", "screen", "normal"].map((b) => `<option value="${b}" ${L.blend === b ? "selected" : ""}>${b}</option>`).join("")}
            </select><output></output></label>
            <label class="mt-check"><input type="checkbox" data-bind="atmosphere.light.flicker" ${L.flicker ? "checked" : ""}/> Flickering firelight</label>
          </div>
        </div>
      </div>

      <div class="mt-box">
        <h3><i class="fa-solid fa-smog"></i> Mist</h3>
        <div class="mt-row mt-wrap">
          <label class="mt-check"><input type="checkbox" data-bind="atmosphere.mist.on" ${m.on ? "checked" : ""}/> Mist creeps in from the corners</label>
          <label class="mt-check"><input type="checkbox" data-bind="atmosphere.mist.lowFog" ${m.lowFog ? "checked" : ""}/> Low fog along the ground</label>
        </div>
        <div class="mt-swatches">
          <input type="color" value="${esc(m.color)}" data-bind="atmosphere.mist.color" data-tooltip="Pick any color" />
          ${MIST_PRESETS.map((p) => `<button type="button" class="mt-swatch ${m.color?.toLowerCase() === p.color ? "on" : ""}" style="--sw:${p.color}" data-action="mtMistColor" data-color="${p.color}" data-tooltip="${p.label}" aria-label="${p.label}"></button>`).join("")}
        </div>
        <div class="mt-grid2 mt-tight">
          <div>
            ${range("atmosphere.mist.density", "Thickness", 0, 1, 0.01, m.density, pct)}
            ${range("atmosphere.mist.reach", "How far it creeps", 10, 100, 1, m.reach, (x) => `${x}%`)}
          </div>
          <div>
            ${range("atmosphere.mist.speed", "Drift speed", 0.2, 3, 0.05, m.speed, (x) => `${Number(x).toFixed(1)}×`)}
          </div>
        </div>
      </div>

      <div class="mt-box">
        <h3><i class="fa-solid fa-film"></i> Framing</h3>
        <div class="mt-grid2 mt-tight">
          <div>
            ${range("atmosphere.vignette", "Dark edges", 0, 1, 0.01, a.vignette, pct)}
          </div>
          <div>
            ${range("atmosphere.letterbox", "Cinema bars", 0, 20, 0.5, a.letterbox, (x) => `${x}%`)}
          </div>
        </div>
      </div>`;
  }

  /* ---------------- Title card ---------------- */

  #transition(s) {
    const t = s.transition;
    const fonts = [...new Set(["Modesto Condensed", "Signika", "Amiri", "Nunito", ...Object.keys(CONFIG.fontDefinitions ?? {})])].sort();
    const range = (bind, label, min, max, step, value, unit) =>
      `<label class="mt-range"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-bind="${bind}" data-type="number" /><output>${value}${unit}</output></label>`;
    const bg = t.curtain === "white" ? "#f4efe6" : t.curtain === "mist" ? s.atmosphere.mist.color : "#050307";
    return `
      <div class="mt-grid2">
        <div class="mt-box">
          <h3><i class="fa-solid fa-clapperboard"></i> Entering the theater</h3>
          <label class="mt-check"><input type="checkbox" data-bind="transition.enabled" ${t.enabled ? "checked" : ""}/> Play a title card when entering and leaving</label>
          <label class="mt-field">Title<input type="text" data-bind="transition.title" value="${esc(t.title)}" placeholder="e.g. The Whispering Wood" /></label>
          <label class="mt-field">Subtitle<input type="text" data-bind="transition.subtitle" value="${esc(t.subtitle)}" placeholder="e.g. Three nights after the eclipse" /></label>
          <label class="mt-field">Leaving message <span class="mt-muted">(optional)</span><input type="text" data-bind="transition.exitTitle" value="${esc(t.exitTitle)}" placeholder="e.g. …and the mist parts." /></label>
          ${calendarApi() ? `<label class="mt-check"><input type="checkbox" data-bind="transition.showDate" ${t.showDate ? "checked" : ""}/> <i class="fa-solid fa-calendar-days"></i> Show the chronicle's date under the title</label>` : ""}
          <div class="mt-row mt-wrap">
            <label>Font <select data-bind="transition.font">${fonts.map((f) => `<option value="${esc(f)}" ${t.font === f ? "selected" : ""}>${esc(f)}</option>`).join("")}</select></label>
            <label>Text color <input type="color" data-bind="transition.color" value="${esc(t.color)}" /></label>
            <label>Curtain <select data-bind="transition.curtain">
              <option value="black" ${t.curtain === "black" ? "selected" : ""}>Black</option>
              <option value="mist" ${t.curtain === "mist" ? "selected" : ""}>Mist color</option>
              <option value="white" ${t.curtain === "white" ? "selected" : ""}>White</option>
            </select></label>
          </div>
          ${range("transition.hold", "Hold the title", 0, 10, 0.5, t.hold, "s")}
          ${range("transition.fade", "Fade speed", 0.3, 4, 0.1, t.fade, "s")}
          <div class="mt-row">
            <button type="button" data-action="mtPreview"><i class="fa-solid fa-eye"></i> Preview (only you)</button>
            <button type="button" data-action="mtReplay"><i class="fa-solid fa-tower-broadcast"></i> Play for everyone now</button>
          </div>
        </div>
        <div class="mt-box">
          <h3><i class="fa-solid fa-display"></i> Preview</h3>
          <div class="mt-card-preview" style="background:${esc(bg)};color:${esc(t.color)};font-family:${esc(cssFont(t.font))}">
            <div class="mt-cp-title">${esc(t.title || "Your Title")}</div>
            ${t.subtitle ? `<div class="mt-cp-rule" style="background:linear-gradient(90deg,transparent,${esc(t.color)},transparent)"></div><div class="mt-cp-sub">${esc(t.subtitle)}</div>` : ""}
            ${t.showDate && dateLine() ? `<div class="mt-cp-date">${esc(dateLine())}</div>` : ""}
          </div>
          <p class="mt-hint">When you press <strong>Enter the Theater</strong>, everyone's screen fades to the curtain, shows this card, then reveals the stage.</p>
        </div>
      </div>`;
  }

  /* ---------------- Display & presets ---------------- */

  #display(s) {
    const d = s.display;
    const h = d.hideUi;
    const range = (bind, label, min, max, step, value, fmt = (x) => x) =>
      `<label class="mt-range"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-bind="${bind}" data-type="number" /><output>${fmt(value)}</output></label>`;
    const pct = (x) => `${Math.round(Number(x) * 100)}%`;
    const check = (bind, label, on) => `<label class="mt-check"><input type="checkbox" data-bind="${bind}" ${on ? "checked" : ""}/> ${label}</label>`;
    const presets = getPresets()
      .map(
        (p) => `<li><span class="mt-ellipsis"><i class="fa-solid fa-bookmark"></i> ${esc(p.name)}</span>
          <button type="button" data-action="mtLoadPreset" data-id="${p.id}"><i class="fa-solid fa-play"></i> Load</button>
          <button type="button" class="mt-icon" data-action="mtDeletePreset" data-id="${p.id}" data-tooltip="Delete"><i class="fa-solid fa-trash"></i></button></li>`
      )
      .join("");
    return `
      <div class="mt-grid2">
        <div class="mt-box">
          <h3><i class="fa-solid fa-eye-low-vision"></i> What players see</h3>
          <p class="mt-muted">Hide parts of Foundry while the theater is up:</p>
          ${check("display.hideUi.sidebar", "Sidebar & chat", h.sidebar)}
          ${check("display.hideUi.hotbar", "Macro hotbar", h.hotbar)}
          ${check("display.hideUi.controls", "Scene controls (left toolbar)", h.controls)}
          ${check("display.hideUi.navigation", "Scene navigation (top)", h.navigation)}
          ${check("display.hideUi.players", "Player list", h.players)}
          ${check("display.hideUi.forGM", "Hide them for me too", h.forGM)}
          ${check("display.coverUi", "Cover everything (full cinematic, on top of all of Foundry)", d.coverUi)}
          <h3 class="mt-mt"><i class="fa-solid fa-user-secret"></i> Just for you</h3>
          ${range("display.gmOpacity", "See-through stage (only you)", 0.15, 1, 0.01, d.gmOpacity, pct)}
        </div>
        <div class="mt-box">
          <h3><i class="fa-solid fa-star"></i> Spotlight & fades</h3>
          ${check("display.showNames", "Show the name of whoever is in the spotlight", d.showNames)}
          ${range("display.dimOthers", "Dim everyone else", 0, 0.9, 0.01, d.dimOthers, pct)}
          ${range("display.focusZoom", "Spotlight zoom", 1, 1.4, 0.01, d.focusZoom, (x) => `${Number(x).toFixed(2)}×`)}
          <label class="mt-range"><span>Spotlight glow</span><input type="color" data-bind="display.focusGlow" value="${esc(d.focusGlow)}" /><output></output></label>
          <h3 class="mt-mt"><i class="fa-solid fa-person-walking-arrow-right"></i> Entrances</h3>
          <p class="mt-muted mt-tiny">Pick each person's entrance in the stage list, and the default for newcomers under Stage → New Arrivals.</p>
          ${check("display.exitSame", "Leave the same way they came in (when faded out or removed)", d.exitSame ?? true)}
          ${range("display.entranceSpeed", "Entrance speed", 0.25, 3, 0.05, d.entranceSpeed ?? 1, (x) => `${Number(x).toFixed(2)}×`)}
          <h3 class="mt-mt"><i class="fa-solid fa-video"></i> Camera</h3>
          ${check("display.camera.on", "Move the camera in on whoever is in the spotlight", d.camera?.on ?? true)}
          ${range("display.camera.zoom", "Zoom in", 1, 2, 0.01, d.camera?.zoom ?? 1.25, (x) => `${Number(x).toFixed(2)}×`)}
          ${range("display.camera.pan", "Bring them toward the center", 0, 1, 0.05, d.camera?.pan ?? 0.6, pct)}
          ${range("display.camera.speed", "Camera move time", 0.3, 6, 0.1, d.camera?.speed ?? 2.2, (x) => `${x}s`)}
          ${check("display.camera.drift", "Slowly keep pushing in while they hold the spotlight", d.camera?.drift ?? true)}
          ${range("display.fadeSeconds", "Fade speed", 0.2, 5, 0.1, d.fadeSeconds, (x) => `${x}s`)}
          <p class="mt-muted mt-tiny"><i class="fa-solid fa-person-walking-arrow-right"></i> The size and look of new arrivals is set on the Stage tab → New Arrivals.</p>
          ${range("display.float", "Floating (people drift gently up and down)", 0, 3, 0.1, d.float ?? 0.8, (x) => (Number(x) > 0 ? `${Number(x).toFixed(1)}` : "Off"))}
          ${range("display.curve", "Stage curve (people at the sides turn inward)", 0, 45, 1, d.curve ?? 28, (x) => `${x}°`)}
          ${range("display.figureLight", "Keep portraits bright in dark scenes (night, storm…)", 0, 1, 0.05, d.figureLight ?? 0.6, (x) => (Number(x) > 0 ? `${Math.round(x * 100)}%` : "Off"))}
        </div>
      </div>
      <div class="mt-box">
        <h3><i class="fa-solid fa-users"></i> Players and their portraits</h3>
        ${(() => {
          const a = normalizeAccess(game.settings.get(MODULE_ID, "playerAccess"));
          const users = game.users.filter((u) => !u.isGM);
          return `<label class="mt-check"><input type="checkbox" data-pa="enabled" ${a.enabled ? "checked" : ""}/> Let players manage their own portraits</label>
            <p class="mt-muted mt-tiny">Only the Actors they own, and only what you allow below. They get a <i class="fa-solid fa-image-portrait"></i> button for their portrait suite, can right-click and drag their own person on the stage, and their changes are done on your screen (you must be connected). Everything else on the stage stays yours.</p>
            ${a.enabled ? `<div class="mt-pa-caps">${Object.entries(CAPABILITIES).map(([k, label]) => `<label class="mt-check"><input type="checkbox" data-pa="${k}" ${a[k] ? "checked" : ""}/> ${esc(label)}</label>`).join("")}</div>
            <div class="mt-pa-users"><span class="mt-muted mt-tiny">Which players</span>${users.map((u) => `<label class="mt-check"><input type="checkbox" data-pa-user="${u.id}" ${a.users[u.id] === false ? "" : "checked"}/> ${esc(u.name)}</label>`).join("") || `<span class="mt-muted mt-tiny">No players in this world.</span>`}</div>
            <p class="mt-muted mt-tiny">Adding new art uses Foundry's own file permissions: a player needs "Upload New Files" to upload, or "Use File Browser" to pick a file (Game Settings, Configure Permissions). They can always choose from your Library.</p>` : ""}`;
        })()}
      </div>
      <div class="mt-box">
        <h3><i class="fa-solid fa-plug"></i> Connected modules</h3>
        ${(() => {
          const list = EXT.connected();
          if (!list.length) return `<p class="mt-muted mt-tiny">No encounter or combat modules are connected. Modules built on Mind's Theater show up here (api ${EXT.API_VERSION}).</p>`;
          return `<ul class="mt-connected">${list.map((m) => `<li class="${m.ok ? "" : "mt-bad"}"><i class="fa-solid ${m.ok ? "fa-circle-check" : "fa-triangle-exclamation"}"></i> <b>${esc(m.title)}</b> <span class="mt-muted">api ${m.apiVersion}</span>${m.ok ? "" : `<br><span class="mt-tiny">${esc(m.message)}</span>`}</li>`).join("")}</ul>`;
        })()}
      </div>
      <div class="mt-box">
        <h3><i class="fa-solid fa-bookmark"></i> Saved scenes</h3>
        <p class="mt-muted">Save the whole setup (background, who's on stage, lighting, mist, title card) and bring it back in one click.</p>
        <div class="mt-row"><input type="text" class="mt-preset-name" placeholder="e.g. Haunted Chapel" /><button type="button" class="mt-accent" data-action="mtSavePreset"><i class="fa-solid fa-floppy-disk"></i> Save current scene</button></div>
        <ul class="mt-presets">${presets || `<li class="mt-empty">No saved scenes yet.</li>`}</ul>
        <div class="mt-row mt-danger-row"><button type="button" class="mt-danger" data-action="mtReset"><i class="fa-solid fa-rotate-left"></i> Reset the stage</button></div>
      </div>`;
  }

  /* -------------------------------------------- */
  /*  Events                                      */
  /* -------------------------------------------- */

  /** Put a saved group on the stage (GM): `opts` as applyPreset takes them. */
  putGroup(preset, opts = {}) {
    let result = null;
    commit((s) => {
      result = applyPreset(s, preset, opts);
    }, { delay: 60 });
    ui.notifications.info(`Mind's Theater: ${result?.count ?? 0} on stage from “${preset.name}”${isPreview() ? " (previewing privately)" : ""}.`);
    return result;
  }

  /** The Groups tab: saved groups, and the editor. Drawn into its slot each time the panel is; what is open and selected is kept in `this.mtGroups`. */
  #mountGroups(root) {
    const slot = root.querySelector("[data-mt-groups]");
    if (!slot) return;
    const host = (this.mtGroups ??= {});
    mountGroups(slot, host, {
      presets: () => getGroupPresets(),
      save: (list) => saveGroupPresets(list),
      stageGroups: () => (getState().groups ?? []).map((g) => ({ id: g.id, name: g.name, count: getState().fg.filter((f) => f.group === g.id).length })).filter((g) => g.count),
      fromStage: (gid) => presetFromStage(getState(), gid),
      putOnStage: (preset, opts) => this.putGroup(preset, opts),
      library: () => getLibrary(),
      arrivals: () => ({ ...defaultArrivals(), ...(getState().arrivals ?? {}) }),
      entriesFromDrop: (ev) => this.entriesFromDrop(ev),
      ...this.#shelfApi(),
      actorEntry: (uuid) => {
        const actor = fromUuidSync(uuid);
        return actor ? actorEntry(actor) : null;
      },
      openSuite: (uuid) => game.modules.get(MODULE_ID).api?.openSuite?.(uuid),
      notify: (msg) => ui.notifications.info(`Mind's Theater: ${msg}`),
      confirm: (content) => foundry.applications.api.DialogV2.confirm({ window: { title: "Delete saved group" }, content: `<p>${esc(content)}</p>` }).catch(() => false)
    });
  }

  /** The Scenes tab: the world's Foundry scenes in their folders (scenes-view.js). Search, filter, folds and selection are kept in `this.mtScenes`. */
  #mountScenes(root) {
    const slot = root.querySelector("[data-mt-scenes]");
    if (!slot) return;
    if (!game.user.isGM) {
      slot.innerHTML = `<p class="mt-muted">Only the GM can browse the scenes.</p>`;
      return;
    }
    mountSceneBrowser(slot, (this.mtScenes ??= {}), {
      backdrop: () => getState().bg?.src ?? "",
      useAsBackdrop: async (scene) => {
        const src = scenePicture(scene);
        if (!src) return ui.notifications.warn(`Mind's Theater: “${scene.name}” has no picture.`);
        const name = scene.navName || scene.name;
        setBackground({ src, name });
        ui.notifications.info(`Mind's Theater: the backdrop is now ${name}${isPreview() ? " (previewing privately)" : getLiveState().active ? "" : " (the Theater isn't showing yet)"}.`);
      },
      useSrc: (src, name) => {
        setBackground({ src, name });
        ui.notifications.info(`Mind's Theater: the backdrop is now ${name}${isPreview() ? " (previewing privately)" : getLiveState().active ? "" : " (the Theater isn't showing yet)"}.`);
      },
      say: (m) => ui.notifications.info(`Mind's Theater: ${m}`)
    });
  }

  /* ---------------- Characters ---------------- */

  #characters() {
    return `<div class="mt-actors-host mt-chars" data-mt-actors="characters"></div>`;
  }

  /** The Characters tab: every Actor in the world (not only the shelf), by folder; click to put on stage, the pencil for their portraits. */
  #mountCharacters(slot) {
    const host = (this.mtChars ??= { byFolder: true });
    mountActors(slot, host, {
      actors: () => chronicleActors().filter((a) => shelvesItself(a) && a.type !== "group"),
      primary: { label: "Put on stage" },
      choose: (tile, ev) => this.#chooseActor(tile, ev),
      portraits: (tile) => game.modules.get(MODULE_ID).api?.openSuite?.(tile.uuid),
      onStage: (tile) => getState().fg.some((f) => f.actorUuid === tile.uuid),
      folders: () => game.folders.filter((f) => f.type === "Actor"),
      // wod5e groups (the Coteries module's Coteries, Cells, Packs and Organizations), in the Actors sidebar's order
      groups: () => {
        const key = (a) => `${actorFolderKey(a)}#${String(Math.round(Number(a.sort) || 0) + 1e9).padStart(12, "0")}~${String(a.name).toLowerCase()}`;
        return chronicleActors().filter((a) => a.type === "group").sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)).map((a) => {
          const t = a.system?.groupType;
          return { id: a.id, name: a.name, members: a.system?.members ?? [], label: t ? t.charAt(0).toUpperCase() + t.slice(1) : "", color: t === "organization" ? "#8a8a8a" : "#8b1a22" };
        });
      },
      moveToGroup: async (uuid, fromId, toId, copy) => {
        const actor = fromUuidSync(uuid);
        if (!actor || fromId === toId) return;
        const cot = game.modules.get("vtm-chronicle-coteries")?.active ? game.modules.get("vtm-chronicle-coteries").api : null;
        const add = async (gid) => {
          const g = game.actors.get(gid);
          if (!g || (g.system?.members ?? []).includes(uuid)) return;
          if (cot?.addMember && g.flags?.["vtm-chronicle-coteries"]) return cot.addMember(gid, uuid);
          await g.update({ "system.members": [...(g.system?.members ?? []), uuid] });
        };
        const remove = async (gid) => {
          const g = game.actors.get(gid);
          if (!g || !(g.system?.members ?? []).includes(uuid)) return;
          if (cot?.removeMember && g.flags?.["vtm-chronicle-coteries"]) return cot.removeMember(gid, uuid);
          await g.update({ "system.members": (g.system?.members ?? []).filter((u) => u !== uuid) });
        };
        if (toId) await add(toId);
        if (fromId && (!copy || !toId)) await remove(fromId);
        const to = toId ? game.actors.get(toId)?.name : "";
        ui.notifications.info(`Mind's Theater: ${actor.name} ${to ? `${copy && fromId ? "added to" : "moved to"} ${to}` : `taken out of ${game.actors.get(fromId)?.name ?? "the group"}`}.`);
      },
      moveToFolder: async (uuid, folderId) => {
        const actor = fromUuidSync(uuid);
        if (!actor || (actor.folder?.id ?? null) === (folderId || null)) return;
        await actor.update({ folder: folderId || null });
        const f = folderId ? game.folders.get(folderId) : null;
        ui.notifications.info(`Mind's Theater: ${actor.name} moved to ${f ? f.name : "no folder"}.`);
      },
      extraBar: `<button type="button" class="ac-btn" data-action="mtPick" data-pick="fg" data-tooltip="Put an uploaded picture on stage (a prop, a stranger with no Actor)"><i class="fa-solid fa-image"></i> A picture…</button>`,
      hint: "Click someone to put them on stage, or drag them onto the stage. Drag them onto another coterie or folder (or its chip) to move them there; hold Ctrl to add them without taking them out. The pencil opens their portraits."
    });
  }

  /**
   * Whatever was dropped, as stage/library entries: a picture from the Library, an actor, token, item or journal picture, a file from Foundry's file browser, or files from the computer
   * (those are added to the Library first).
   */
  async entriesFromDrop(ev) {
    return (await this.#withStatus(() => dropEntries(ev, { onProgress: (m) => this.#setStatus(m) }))) ?? [];
  }

  /** Ask for previews of the Library cards that come into view (the GM's screen makes them, one at a time), and keep the progress line current. */
  #watchThumbs(root) {
    this._thumbObs?.disconnect();
    const waiting = [...root.querySelectorAll("[data-thumb-for]")];
    if (!waiting.length) return;
    const lib = new Map(getLibrary().map((e) => [e.id, e]));
    const scroller = root.querySelector(".mt-body");
    this._thumbObs = new IntersectionObserver((seen) => {
      const now = seen.filter((x) => x.isIntersecting).map((x) => lib.get(x.target.dataset.thumbFor)).filter(Boolean);
      if (now.length) wantThumbs(now);
    }, { root: scroller, rootMargin: "300px 0px" });
    waiting.forEach((el) => this._thumbObs.observe(el));
    this._thumbOff ??= onThumbs((kind) => {
      const left = this.element?.querySelector(".mt-thumbs-left");
      if (left) left.textContent = String(thumbsWaiting());
      if (kind === "progress" && !thumbsWaiting()) this.element?.querySelector(".mt-thumbs-note")?.remove();
    });
  }

  _onClose(options) {
    closeSceneBrowserOverlays();
    super._onClose?.(options);
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    if (this.mtv.tab === "scenes") this.#mountScenes(root);
    if (this.mtv.tab === "groups") this.#mountGroups(root);
    if (this.mtv.tab === "library") this.#watchThumbs(root);
    wireStrip(root, () => this.render()); // the scene strip (Acts)
    const extSlot = root.querySelector("[data-mt-ext]");
    if (extSlot) {
      try {
        EXT.tabs.get(extSlot.dataset.mtExt)?.mount(extSlot, { state: getState(), api: game.modules.get(MODULE_ID)?.api });
      } catch (err) {
        console.error("Mind's Theater | a module's tab failed:", err);
        extSlot.innerHTML = `<p class="mt-muted">This tab (from another module) hit an error. See the console (F12).</p>`;
      }
    }
    const actorSlot = root.querySelector('[data-mt-actors="library"]');
    if (actorSlot) this.#mountActorsLibrary(actorSlot);
    const charSlot = root.querySelector('[data-mt-actors="characters"]');
    if (charSlot) this.#mountCharacters(charSlot);
    if (this._keepScroll != null) {
      const body = root.querySelector(".mt-body");
      if (body && body.scrollTop !== this._keepScroll) body.scrollTop = this._keepScroll;
      this._keepScroll = null;
    }

    // Bound settings (sliders, checkboxes, text) — update live without re-rendering
    root.querySelectorAll("[data-bind]").forEach((el) => {
      const handler = (ev) => this.#onBind(el, ev);
      el.addEventListener(el.type === "range" || el.type === "text" || el.type === "color" ? "input" : "change", handler);
      if (el.type === "text") el.addEventListener("change", handler);
    });
    root.querySelectorAll("[data-pa], [data-pa-user]").forEach((el) => el.addEventListener("change", async () => {
      const a = normalizeAccess(game.settings.get(MODULE_ID, "playerAccess"));
      if (el.dataset.pa) a[el.dataset.pa] = el.checked;
      else a.users[el.dataset.paUser] = el.checked;
      await game.settings.set(MODULE_ID, "playerAccess", a);
    }));
    root.querySelectorAll("[data-fg]").forEach((el) => {
      const evt = el.tagName === "SELECT" ? "change" : "input";
      el.addEventListener(evt, () => {
        const id = el.dataset.fg;
        const key = el.dataset.fgkey;
        const value = el.type === "range" ? Number(el.value) : el.value;
        commit((s) => {
          const f = s.fg.find((a) => a.id === id);
          if (!f) return;
          if (key.startsWith("box.")) f.box = boxOf(f);
          if (key === "x" || key === "y") {
            // Moving someone in a group moves the whole group (unless the group is set to move one at a time)
            const d = value - Number(f[key] ?? (key === "x" ? 50 : 100));
            for (const m of movers(s, f)) if (m !== f) m[key] = Math.round((Number(m[key] ?? (key === "x" ? 50 : 100)) + d) * 10) / 10;
          }
          foundry.utils.setProperty(f, key, value);
          faceTheMiddle(s);
        }, { delay: 200 });
        // Keep the little preview in step
        const thumb = el.closest(".mt-cast-row")?.querySelector(".mt-thumb-box");
        if (thumb) {
          if (key === "box.cropX") thumb.style.setProperty("--cx", `${value}%`);
          else if (key === "box.cropY") thumb.style.setProperty("--cy", `${value}%`);
          else if (key === "box.zoom") thumb.style.setProperty("--z", value);
          else if (key === "box.color") thumb.style.setProperty("--fa", value);
          else if (key === "box.back.color") thumb.querySelector(".mt-thumb-frame")?.style.setProperty("background-color", value);
          else if (key === "box.shape") thumb.style.setProperty("--ar", String(value).replace(":", "/"));
          if (key === "box.frame" || key === "box.back.kind") this.render();
        }
      });
    });

    root.querySelectorAll(".mt-group-select").forEach((sel) => {
      sel.addEventListener("change", () => {
        const id = sel.dataset.fgid;
        commit((s) => {
          const f = s.fg.find((a) => a.id === id);
          if (!f) return;
          if (sel.value === "__new") f.group = newGroup(s).id;
          else if (sel.value) f.group = sel.value;
          else delete f.group;
          pruneGroups(s);
        }, { delay: 0 });
        this.render();
      });
    });
    root.querySelectorAll(".mt-group-name").forEach((inp) => {
      inp.addEventListener("change", () => {
        const gid = inp.dataset.gid;
        const name = inp.value.trim();
        if (!name) return;
        commit((s) => {
          const g = (s.groups ?? []).find((x) => x.id === gid);
          if (g) g.name = name;
        }, { delay: 0 });
        this.render();
      });
    });

    root.querySelector(".mt-arrivals")?.addEventListener("toggle", (ev) => (this.mtv.arrivalsOpen = ev.currentTarget.open));

    // Library
    root.querySelector(".mt-send-title")?.addEventListener("change", (ev) => (this.mtv.sendTitle = ev.target.checked));
    const fileInput = root.querySelector(".mt-file");
    fileInput?.addEventListener("change", async () => {
      if (!fileInput.files?.length) return;
      const folder = this.mtv.search.trim() ? null : this.#currentFolder();
      await this.#withStatus(() => uploadFiles(fileInput.files, { onProgress: (m) => this.#setStatus(m), folder }));
    });
    const search = root.querySelector(".mt-search");
    search?.addEventListener("input", () => {
      this.mtv.search = search.value;
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => this.render().then(() => {
        const s2 = this.element.querySelector(".mt-search");
        s2?.focus();
        s2?.setSelectionRange(s2.value.length, s2.value.length);
      }), 250);
    });
    const size = root.querySelector(".mt-cardsize");
    size?.addEventListener("input", () => {
      root.querySelector(".mt-libgrid")?.style.setProperty("--mt-card", `${size.value}px`);
      game.settings.set(MODULE_ID, "cardSize", Number(size.value));
    });
    root.querySelectorAll(".mt-lcard video, .mt-cast-thumb video, .mt-bg-preview video").forEach((v) => {
      const host = v.closest(".mt-lcard, .mt-cast-row, .mt-bg-preview");
      host?.addEventListener("mouseenter", () => v.play().catch(() => {}));
      host?.addEventListener("mouseleave", () => v.pause());
    });

    wireSelection(root, (this.mtv.sel ??= new Set()), (ids) => this.#askMove(ids), (ids) => this.#askDelete(ids));

    // Drag library pictures/folders onto folders (or the path) to move them; onto the stage list to bring them on. Dragging a selected picture takes the whole selection.
    root.querySelectorAll("[data-drag-item], [data-drag-folder]").forEach((el) => {
      el.addEventListener("dragstart", (ev) => {
        const id = el.dataset.dragItem;
        const sel = this.mtv.sel;
        const ids = id ? dragIds(id, sel) : null;
        const payload = ids ? { items: ids } : { folders: [el.dataset.dragFolder] };
        ev.dataTransfer.setData("application/x-minds-theater", JSON.stringify(payload));
        ev.dataTransfer.effectAllowed = "move";
        el.classList.add("mt-dragging-card");
        if (ids?.length > 1) {
          const ghost = document.createElement("div");
          ghost.className = "mt-drag-ghost";
          ghost.textContent = `${ids.length} pictures`;
          document.body.append(ghost);
          ev.dataTransfer.setDragImage(ghost, 16, 16);
          setTimeout(() => ghost.remove(), 0);
        }
      });
      el.addEventListener("dragend", () => el.classList.remove("mt-dragging-card"));
    });
    root.querySelectorAll("[data-folder-drop]").forEach((target) => {
      target.addEventListener("dragover", (ev) => {
        if (!ev.dataTransfer.types.includes("application/x-minds-theater")) return;
        ev.preventDefault();
        ev.stopPropagation();
        target.classList.add("mt-drop-target");
      });
      target.addEventListener("dragleave", () => target.classList.remove("mt-drop-target"));
      target.addEventListener("drop", async (ev) => {
        const raw = ev.dataTransfer.getData("application/x-minds-theater");
        if (!raw) return;
        ev.preventDefault();
        ev.stopPropagation();
        target.classList.remove("mt-drop-target");
        const dest = target.dataset.folderDrop || null;
        const payload = JSON.parse(raw);
        if (payload.folders?.includes(dest)) return;
        await moveToFolder(payload, dest);
        if (payload.items?.length) this.mtv.sel?.clear();
        this.render();
      });
    });

    // Drag & drop: files from your computer, actors/items/scenes from Foundry
    root.querySelectorAll("[data-drop]").forEach((zone) => {
      zone.addEventListener("dragover", (ev) => {
        ev.preventDefault();
        zone.classList.add("mt-dragover");
      });
      zone.addEventListener("dragleave", () => zone.classList.remove("mt-dragover"));
      zone.addEventListener("drop", async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        zone.classList.remove("mt-dragover");
        const internal = ev.dataTransfer.getData("application/x-minds-theater");
        if (internal) {
          // A library picture dropped on the stage list comes on stage
          if (zone.dataset.drop === "stage") {
            const ids = JSON.parse(internal).items ?? [];
            addManyToStage(getLibrary().filter((x) => ids.includes(x.id)));
            this.render();
          }
          return;
        }
        if (zone.dataset.drop === "stage" && !ev.dataTransfer.files?.length) {
          // Actors, tokens, items… dropped on the stage list go straight on stage (one picture each)
          let data = null;
          try {
            data = JSON.parse(ev.dataTransfer.getData("text/plain"));
          } catch {}
          const entries = await entriesFromDropData(data);
          if (entries.length) {
            addManyToStage(entries);
            this.render();
            return;
          }
        }
        const folder = zone.dataset.drop === "library" && !this.mtv.search.trim() ? this.#currentFolder() : null;
        const entries = await this.#withStatus(() => handleDrop(ev, { onProgress: (m) => this.#setStatus(m), folder }));
        if (zone.dataset.drop === "stage") addManyToStage(entries ?? []);
        this.render();
      });
    });

    // A picture dropped on a "behind the picture" area (a person's little picture, or the New Arrivals row) goes behind them
    root.querySelectorAll("[data-backdrop]").forEach((zone) => {
      zone.addEventListener("dragover", (ev) => {
        ev.preventDefault();
        zone.classList.add("mt-dragover");
      });
      zone.addEventListener("dragleave", () => zone.classList.remove("mt-dragover"));
      zone.addEventListener("drop", async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        zone.classList.remove("mt-dragover");
        const entries = await this.entriesFromDrop(ev);
        const first = entries.find((e) => e.kind !== "video" && (e.kind ?? kindOf(e.src)) === "image") ?? entries[0];
        if (first) this.#setBacking(zone.dataset.backdrop, first.src);
        this.render();
      });
    });

    // Lightbox keyboard
    if (!this._keyBound) {
      this._keyBound = true;
      root.addEventListener("keydown", (ev) => {
        if (!this.mtv.lightbox) return;
        if (ev.key === "ArrowRight") this.#navLightbox(1);
        else if (ev.key === "ArrowLeft") this.#navLightbox(-1);
        else if (ev.key === "Escape") {
          ev.stopPropagation();
          this.mtv.lightbox = null;
          this.render();
        }
      });
    }
    if (this.mtv.lightbox) root.querySelector(".mt-lightbox")?.focus?.();
  }

  #onBind(el, ev) {
    const path = el.dataset.bind;
    let value;
    if (el.type === "checkbox") value = el.checked;
    else if (el.dataset.type === "number" || el.type === "range") value = Number(el.value);
    else value = el.value;
    const out = el.parentElement?.querySelector("output");
    if (out && el.type === "range") {
      const label = el.closest(".mt-range")?.querySelector("span")?.textContent ?? "";
      out.textContent = formatOut(path, value, label);
    }
    const structural = el.type === "checkbox" || el.tagName === "SELECT";
    commit((s) => {
      foundry.utils.setProperty(s, path, value);
      if (path.startsWith("atmosphere.light.")) {
        s.atmosphere.time = "custom";
        s.atmosphere.followCalendar = false;
      }
      if (path === "atmosphere.followCalendar" && value) followNow(s);
    }, { delay: el.type === "range" ? 150 : 250 });
    if (path === "atmosphere.followCalendar" || path === "transition.showDate") setTimeout(() => this.render(), 30);
    if ((structural || el.type === "color") && path.startsWith("arrivals.")) clearTimeout(this._arrTimer), (this._arrTimer = setTimeout(() => this.render(), 300));
    if (structural && (path.startsWith("bg.") || path.startsWith("atmosphere.light.") || path === "transition.curtain")) {
      // Re-render to refresh dependent controls/preview
      setTimeout(() => this.render(), 30);
    }
    if (this.mtv.tab === "transition" && ev.type === "input") this.#refreshCardPreview();
    if (path.startsWith("atmosphere.light.")) this.element.querySelectorAll(".mt-chip.on").forEach((c) => c.classList.toggle("on", c.classList.contains("mt-chip-static")));
  }

  #refreshCardPreview() {
    clearTimeout(this._previewTimer);
    this._previewTimer = setTimeout(() => this.render(), 400);
  }

  #setStatus(msg) {
    this.mtv.status = msg;
    const el = this.element?.querySelector(".mt-status");
    if (el) el.textContent = msg;
    else this.render();
  }

  async #withStatus(fn) {
    try {
      return await fn();
    } finally {
      this.mtv.status = "";
      this.render();
    }
  }

  #navLightbox(dir) {
    const lib = this.#viewList();
    if (!lib.length) return;
    const i = lib.findIndex((e) => e.id === this.mtv.lightbox);
    this.mtv.lightbox = lib[(i + dir + lib.length) % lib.length].id;
    this.render();
  }

  /* -------------------------------------------- */
  /*  Actions                                     */
  /* -------------------------------------------- */

  static #onTab(event, target) {
    closeSceneBrowserOverlays();
    this.mtv.tab = target.dataset.target;
    this.mtv.lightbox = null;
    if (this.mtv.tab !== "library") this.mtv.pick = null;
    this.render();
  }

  static #onEnter() {
    commitLive((s) => {
      s.active = true;
      s.transition.play = { id: randomId(), at: Date.now(), mode: "enter" };
    }, { delay: 0 });
    this.render();
  }

  static #onExit() {
    commitLive((s) => {
      s.active = false;
      s.transition.play = { id: randomId(), at: Date.now(), mode: "exit" };
    }, { delay: 0 });
    this.render();
  }

  static #onReplay() {
    commitLive((s) => {
      s.transition.play = { id: randomId(), at: Date.now(), mode: "replay" };
    }, { delay: 0 });
  }

  static #onPreview() {
    overlay.runTransition(getState(), "preview");
  }

  /** From the Stage tab: choose one of the Actors (the Library opens on its Actors, and comes back here). */
  static #onPickActor() {
    this.mtv.pick = null;
    this.mtv.tab = "characters";
    this.render();
  }

  /** An Actor chosen in the Actors picker: onto the stage (as their default portrait), or behind a picture. */
  #chooseActor(tile, ev) {
    const actor = fromUuidSync(tile.uuid);
    if (!actor) return;
    const pick = this.mtv.pick;
    if (pick?.startsWith("back:")) {
      this.#setBacking(pick.slice(5), tile.src);
      ui.notifications.info(`Mind's Theater: ${tile.name} is behind the picture.`);
    } else {
      const entry = actorEntry(actor);
      if (!entry) return ui.notifications.warn(`Mind's Theater: ${tile.name} has no picture to put on the stage.`);
      addToStage(entry);
      ui.notifications.info(`Mind's Theater: brought on stage: ${tile.name}`);
    }
    if (pick) {
      this.mtv.pick = null;
      this.mtv.lightbox = null;
      this.mtv.tab = pick.startsWith("back:") ? this.mtv.pickReturn || "stage" : "stage";
      this.mtv.filter = this.mtv.filterReturn ?? "all";
      this.mtv.filterReturn = null;
    }
    this.render();
  }

  /** The Actors shelf: only the Actors that have been put in the Library's Actors are offered (dropped there from the sidebar). */
  #shelfApi() {
    const shelf = () => normalizeShelf(game.settings.get(MODULE_ID, "actorShelf"));
    return {
      actors: () => shelfActors(shelf(), (uuid) => fromUuidSync(uuid)),
      world: () => chronicleActors(),
      addToShelf: async (uuid) => {
        const r = addToShelf(shelf(), uuid);
        if (r.added) await game.settings.set(MODULE_ID, "actorShelf", r.list);
        return r.added;
      },
      addManyToShelf: async (uuids) => {
        const r = addManyToShelf(shelf(), uuids);
        if (r.added) await game.settings.set(MODULE_ID, "actorShelf", r.list);
        return r.added;
      },
      removeFromShelf: async (tile) => game.settings.set(MODULE_ID, "actorShelf", removeFromShelf(shelf(), tile.uuid))
    };
  }

  /** The Actors picker inside the Library. */
  #mountActorsLibrary(slot) {
    const host = (this.mtActors ??= {});
    mountActors(slot, host, {
      ...this.#shelfApi(),
      primary: { label: this.mtv.pick?.startsWith("back:") ? "Put behind them" : "Put on stage" },
      choose: (tile, ev) => this.#chooseActor(tile, ev),
      portraits: (tile) => game.modules.get(MODULE_ID).api?.openSuite?.(tile.uuid)
    });
  }

  /** The list of an Actor's pictures to wear, each with a little picture and a big look beside it when pointed at. */
  static #onWear(event, target) {
    const f = getState().fg.find((a) => a.id === target.dataset.id);
    const actor = f ? actorOfFigure(f) : null;
    if (!actor) return;
    openPortraitPicker({
      anchor: target,
      choices: choicesFor(f, actor),
      title: f.name || actor.name,
      onPick: (c) => {
        commit((s) => figureOp(s, f.id, "portrait", c.src), { delay: 0 });
        this.render();
      }
    });
  }

  static #onPick(event, target) {
    this.mtv.pick = target.dataset.pick;
    // choosing a picture comes back to where it was asked from
    if (this.mtv.tab !== "library") this.mtv.pickReturn = this.mtv.tab;
    if (this.mtv.filter === "actors") this.mtv.filter = "all";
    this.mtv.tab = "library";
    this.render();
  }

  /** A picture chosen (or dropped) for what goes behind a boxed picture: `owner` is "fig:<id>" or "arrivals". */
  #setBacking(owner, src) {
    if (!src) return;
    const set = (box) => ({ ...boxOf({ box }), back: { ...backOf(box), kind: "image", src } });
    commit((s) => {
      if (owner === "arrivals") s.arrivals = { ...defaultArrivals(), ...(s.arrivals ?? {}), box: set(s.arrivals?.box) };
      else {
        const f = s.fg.find((a) => a.id === owner.slice(4));
        if (f) f.box = set(f.box);
      }
    }, { delay: 0 });
  }

  /** In the library while choosing a backing: take the picture, go back. Returns true if it was one. */
  #takePick(entry) {
    const pick = this.mtv.pick;
    if (!pick?.startsWith("back:")) return false;
    this.#setBacking(pick.slice(5), entry.src);
    this.mtv.pick = null;
    this.mtv.lightbox = null;
    this.mtv.tab = this.mtv.pickReturn || "stage";
    ui.notifications.info(`Mind's Theater: ${entry.name} is behind the picture.`);
    this.render();
    return true;
  }

  static #onCancelPick() {
    this.mtv.pick = null;
    this.mtv.lightbox = null;
    if (this.mtv.tab === "library") this.mtv.tab = this.mtv.pickReturn || "stage";
    this.render();
  }

  static #onClearBg() {
    commit((s) => {
      s.bg = null;
    });
    this.render();
  }

  static #onFg(event, target) {
    if (target.dataset.op === "suite") {
      const f = getState().fg.find((a) => a.id === target.dataset.id);
      return game.modules.get(MODULE_ID).api?.openSuite?.(f?.actorUuid);
    }
    const { id, op } = target.dataset;
    commit((s) => figureOp(s, id, op), { delay: 60 });
    this.render();
  }

  static async #onArrive(event, target) {
    const { op, id } = target.dataset;
    const pick = (a) => Object.fromEntries(ARRIVAL_KEYS.map((k) => [k, foundry.utils.deepClone(a[k])]));
    if (op === "save") {
      const input = this.element.querySelector(".mt-arrival-name");
      const name = input?.value.trim() || `Arrivals ${getArrivalPresets().length + 1}`;
      const list = getArrivalPresets();
      list.push({ id: randomId(), name, arrivals: pick({ ...defaultArrivals(), ...(getState().arrivals ?? {}) }) });
      await saveArrivalPresets(list);
      ui.notifications.info(`Mind's Theater: saved the “${name}” new-arrivals preset.`);
      return this.render();
    }
    if (op === "delete") {
      await saveArrivalPresets(getArrivalPresets().filter((p) => p.id !== id));
      return this.render();
    }
    if (op === "load") {
      const pr = getArrivalPresets().find((p) => p.id === id);
      if (!pr) return;
      commit((s) => {
        s.arrivals = { ...defaultArrivals(), ...pr.arrivals, box: { ...defaultBox(), ...(pr.arrivals.box ?? {}) } };
        s.arrivals.h = Math.min(160, Math.max(10, Number(s.arrivals.h) || 70));
        s.arrivals.y = Math.min(140, Math.max(30, Number(s.arrivals.y) || 100));
      }, { delay: 0 });
      ui.notifications.info(`Mind's Theater: new arrivals now use “${pr.name}”.`);
      return this.render();
    }
    if (op === "apply") {
      const ok = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Apply to everyone on stage" },
        content: "<p>Give everyone already on stage the New Arrivals size, height, mode and Shadow Box look? (Where they stand left to right stays the same.)</p>",
        rejectClose: false
      });
      if (!ok) return;
    }
    commit((s) => {
      const a = (s.arrivals = { ...defaultArrivals(), ...(s.arrivals ?? {}) });
      a.box = { ...defaultBox(), ...(a.box ?? {}) };
      if (op === "mode-cutout") a.mode = "cutout";
      else if (op === "mode-box") {
        a.mode = "box";
        if (Number(a.y) > 95) a.y = 92; // keep the bottom of the frame on screen
      }
      else if (op === "color-reset") a.box.color = "";
      else if (op === "reset") s.arrivals = defaultArrivals();
      else if (op === "apply")
        for (const f of s.fg) {
          f.h = Math.min(160, Math.max(10, Number(a.h) || 70));
          f.y = Math.min(140, Math.max(30, Number(a.y) || 100));
          f.enter = a.entrance || "fade";
          if (a.mode === "box") {
            f.mode = "box";
            f.box = { ...a.box };
          } else f.mode = "cutout";
        }
    }, { delay: 0 });
    this.render();
  }

  static async #onGroup(event, target) {
    const { gid, op } = target.dataset;
    if (op === "save") {
      const preset = presetFromStage(getState(), gid);
      if (!preset) return;
      const list = getGroupPresets();
      list.push(normalizePreset(preset));
      await saveGroupPresets(list);
      ui.notifications.info(`Mind's Theater: saved “${preset.name}” in the Groups tab (${preset.figures.length} ${preset.figures.length === 1 ? "person" : "people"}).`);
      return;
    }
    commit((s) => {
      const members = s.fg.filter((f) => f.group === gid);
      if (op === "show") members.forEach((f) => (f.state = "shown"));
      else if (op === "hide") {
        members.forEach((f) => (f.state = "hidden"));
        if (members.some((f) => f.id === s.focusId)) s.focusId = null;
      } else if (op === "recede") {
        const all = members.every((f) => f.state === "receded");
        members.forEach((f) => (f.state = all ? "shown" : "receded"));
        if (members.some((f) => f.id === s.focusId)) s.focusId = null;
      } else if (op === "ungroup") members.forEach((f) => delete f.group);
      else if (op === "together") {
        const g = (s.groups ?? []).find((x) => x.id === gid);
        if (g) g.together = g.together === false;
      }
      pruneGroups(s);
    }, { delay: 60 });
    this.render();
  }

  static #onCast(event, target) {
    const op = target.dataset.op;
    if (op === "tokens") {
      const toks = canvas?.tokens?.controlled ?? [];
      if (!toks.length) return ui.notifications.info("Mind's Theater: select one or more tokens on the map first.");
      addManyToStage(toks.map((t) => tokenEntry(t.document)), null, { group: toks.length > 1 });
      return this.render();
    }
    commit((s) => {
      if (op === "hideAll") {
        s.fg.forEach((f) => (f.state = "hidden"));
        s.focusId = null;
      } else if (op === "showAll") s.fg.forEach((f) => (f.state = "shown"));
      else if (op === "unfocus") s.focusId = null;
      else if (op === "clearAll") {
        s.fg = [];
        s.groups = [];
        s.focusId = null;
      } else if (op === "removeHidden") {
        s.fg = s.fg.filter((f) => f.state !== "hidden");
        pruneGroups(s);
      }
    }, { delay: 60 });
    this.render();
  }

  static #onUpload() {
    this.element.querySelector(".mt-file")?.click();
  }

  static async #onAddFile() {
    // 0.28.0: the SPC portraits drawer beside the panel (Other file… inside it opens Foundry's picker)
    const paths = await pickPortraits(this.element, { title: "Add to the library" });
    if (!paths.length) return;
    const added = await addToLibrary(paths.map((src) => ({ src })), { folder: this.#currentFolder() });
    if (!added) ui.notifications.info(`Mind's Theater: ${paths.length > 1 ? "those files are" : "that file is"} already in the library.`);
    this.render();
  }

  static async #onAddFolder() {
    const path = await pickFolder();
    if (!path) return;
    this.#setStatus(`Scanning ${path}…`);
    await this.#withStatus(() => importFolder(path, { parent: this.#currentFolder() }));
  }

  static #onFilter(event, target) {
    this.mtv.filter = target.dataset.filter;
    this.render();
  }

  static #onUse(event, target) {
    const e = getLibrary().find((x) => x.id === target.dataset.id);
    if (!e) return;
    if (this.#takePick(e)) return;
    if (target.dataset.as === "bg") setBackground(e);
    else addToStage(e);
    ui.notifications.info(`Mind's Theater: ${target.dataset.as === "bg" ? "background set to" : "brought on stage:"} ${e.name}`);
    if (this.mtv.pick) {
      this.mtv.pick = null;
      this.mtv.lightbox = null;
      this.mtv.tab = this.mtv.pickReturn || "stage";
    }
    this.render();
  }

  static async #onRename(event, target) {
    const e = getLibrary().find((x) => x.id === target.dataset.id);
    if (!e) return;
    const name = await foundry.applications.api.DialogV2.prompt({
      window: { title: "Rename" },
      content: `<input type="text" name="name" value="${esc(e.name)}" autofocus style="width:100%">`,
      ok: { label: "Rename", callback: (ev, button) => button.form.elements.name.value }
    }).catch(() => null);
    if (name && name.trim()) {
      await renameInLibrary(e.id, name.trim());
      this.render();
    }
  }

  static async #onRemoveLib(event, target) {
    const e = getLibrary().find((x) => x.id === target.dataset.id);
    if (!e) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Remove from library" },
      content: `<p>Remove <strong>${esc(e.name)}</strong> from the Mind's Theater library? The file itself stays in your Foundry data.</p>`
    }).catch(() => false);
    if (ok) {
      await removeFromLibrary(e.id);
      this.render();
    }
  }

  static #onLightbox(event, target) {
    const id = target.dataset.id;
    if (this.mtv.pick) {
      const e = getLibrary().find((x) => x.id === id);
      if (e && this.#takePick(e)) return;
      if (e) {
        if (this.mtv.pick === "bg") setBackground(e);
        else addToStage(e);
        ui.notifications.info(`Mind's Theater: ${this.mtv.pick === "bg" ? "background set to" : "brought on stage:"} ${e.name}`);
        this.mtv.pick = null;
        this.mtv.tab = this.mtv.pickReturn || "stage";
        this.render();
        return;
      }
    }
    this.mtv.lightbox = id;
    this.render();
  }

  static #onLightboxNav(event, target) {
    this.#navLightbox(Number(target.dataset.dir));
  }

  static #onCloseLightbox() {
    this.mtv.lightbox = null;
    this.render();
  }

  static #onTime(event, target) {
    const key = target.dataset.time;
    commit((s) => {
      s.atmosphere.time = key;
      s.atmosphere.light = lightFromPreset(key);
      s.atmosphere.followCalendar = false;
    }, { delay: 60 });
    this.render();
  }

  static #onTwin(event, target) {
    const e = getLibrary().find((x) => x.id === target.dataset.id);
    if (!e) return;
    commit((s) => {
      if (s.bg) s.bg = { ...s.bg, src: e.src, name: e.name, kind: e.kind ?? s.bg.kind };
    }, { delay: 0 });
    this.render();
  }

  static #onMistColor(event, target) {
    commit((s) => {
      s.atmosphere.mist.color = target.dataset.color;
      s.atmosphere.mist.on = true;
    }, { delay: 60 });
    this.render();
  }

  static async #onSavePreset() {
    const input = this.element.querySelector(".mt-preset-name");
    const name = input?.value?.trim() || `Scene ${getPresets().length + 1}`;
    const s = foundry.utils.deepClone(getState());
    const data = { bg: s.bg, fg: s.fg, focusId: s.focusId, caption: s.caption, atmosphere: s.atmosphere, transition: { ...s.transition, play: null } };
    const list = getPresets();
    list.unshift({ id: randomId(), name, data, saved: Date.now() });
    await savePresets(list);
    ui.notifications.info(`Mind's Theater: saved “${name}”.`);
    this.render();
  }

  static #onLoadPreset(event, target) {
    const p = getPresets().find((x) => x.id === target.dataset.id);
    if (!p) return;
    commit((s) => {
      const play = s.transition.play;
      Object.assign(s, foundry.utils.deepClone(p.data));
      s.transition.play = play;
    }, { delay: 0 });
    ui.notifications.info(`Mind's Theater: loaded “${p.name}”.`);
    this.mtv.tab = "stage";
    this.render();
  }

  static async #onDeletePreset(event, target) {
    await savePresets(getPresets().filter((x) => x.id !== target.dataset.id));
    this.render();
  }

  static #onStartPreview() {
    startPreview();
    ui.notifications.info("Mind's Theater: previewing privately. Set the stage up, then press Send to everyone.");
    this.mtv.tab = "stage";
    this.render();
  }

  static #onSendPreview() {
    const live = getLiveState();
    sendPreview({ titleCard: live.active ? this.mtv.sendTitle : true });
    ui.notifications.info("Mind's Theater: sent to everyone.");
    this.render();
  }

  static async #onDiscardPreview() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Discard preview" },
      content: "<p>Throw away your private preview? Players keep seeing what they see now.</p>"
    }).catch(() => false);
    if (!ok) return;
    discardPreview();
    this.render();
  }

  static #onOpenFolder(event, target) {
    this.mtv.folder = target.dataset.id || null;
    this.mtv.search = "";
    this.mtv.lightbox = null;
    this.render();
  }

  static async #onNewFolder() {
    const name = await foundry.applications.api.DialogV2.prompt({
      window: { title: "New folder" },
      content: `<input type="text" name="name" placeholder="e.g. Villains" autofocus style="width:100%">`,
      ok: { label: "Create", callback: (ev, button) => button.form.elements.name.value }
    }).catch(() => null);
    if (name === null || name === undefined) return;
    const f = await createFolder(name, this.#currentFolder());
    this.mtv.folder = f.id;
    this.mtv.search = "";
    this.render();
  }

  static async #onRenameFolder(event, target) {
    const f = getFolders().find((x) => x.id === target.dataset.id);
    if (!f) return;
    const name = await foundry.applications.api.DialogV2.prompt({
      window: { title: "Rename folder" },
      content: `<input type="text" name="name" value="${esc(f.name)}" autofocus style="width:100%">`,
      ok: { label: "Rename", callback: (ev, button) => button.form.elements.name.value }
    }).catch(() => null);
    if (name?.trim()) {
      await renameFolder(f.id, name);
      this.render();
    }
  }

  static async #onDeleteFolder(event, target) {
    const f = getFolders().find((x) => x.id === target.dataset.id);
    if (!f) return;
    const doomed = new Set(folderAndDescendants(f.id));
    const subCount = doomed.size - 1;
    const picCount = getLibrary().filter((e) => doomed.has(e.folder)).length;
    const detail = [subCount ? `${subCount} sub-folder${subCount === 1 ? "" : "s"}` : null, picCount ? `${picCount} picture${picCount === 1 ? "" : "s"}` : null]
      .filter(Boolean).join(" and ");
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Delete folder" },
      content: `<p>Delete the folder <strong>${esc(f.name)}</strong>${detail ? ` and everything inside it (${detail})` : ""}? ${picCount ? "Those pictures are removed from the Mind's Theater library — the files themselves stay in your Foundry data." : "Nothing is in it."}</p>`
    }).catch(() => false);
    if (!ok) return;
    await deleteFolder(f.id);
    this.render();
  }

  static async #onMove(event, target) {
    await this.#askMove([target.dataset.id]);
  }

  /** Ask where to move some Library pictures (by id), and move them. */
  async #askMove(ids) {
    const items = getLibrary().filter((x) => ids.includes(x.id));
    if (!items.length) return;
    const e = items[0];
    const folders = getFolders();
    const options = [`<option value="">Library (top level)</option>`]
      .concat(
        folders
          .map((f) => ({ id: f.id, path: folderPath(f.id, folders).join(" › ") }))
          .sort((a, b) => a.path.localeCompare(b.path))
          .map((f) => `<option value="${f.id}" ${e.folder === f.id ? "selected" : ""}>${esc(f.path)}</option>`)
      )
      .join("");
    const dest = await foundry.applications.api.DialogV2.prompt({
      window: { title: items.length === 1 ? `Move “${e.name}”` : `Move ${items.length} pictures` },
      content: `<select name="folder" style="width:100%">${options}</select>`,
      ok: { label: "Move", callback: (ev, button) => button.form.elements.folder.value }
    }).catch(() => null);
    if (dest === null || dest === undefined) return;
    await moveToFolder({ items: items.map((x) => x.id) }, dest || null);
    this.mtv.sel?.clear();
    this.render();
  }

  /** Ask to remove some Library pictures (by id) for good. The files themselves stay in your Foundry data. */
  async #askDelete(ids) {
    const items = getLibrary().filter((x) => ids.includes(x.id));
    if (!items.length) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: items.length === 1 ? `Remove "${items[0].name}"` : `Remove ${items.length} pictures` },
      content: `<p>Remove ${items.length === 1 ? `<strong>${esc(items[0].name)}</strong>` : `these ${items.length} pictures`} from the Mind's Theater library? The files themselves stay in your Foundry data.</p>`
    }).catch(() => false);
    if (!ok) return;
    await removeFromLibrary(items.map((x) => x.id));
    this.mtv.sel?.clear();
    this.render();
  }


  static async #onReset() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Reset the stage" },
      content: "<p>Clear the background, everyone on stage, and all atmosphere settings? Your library and saved scenes are kept.</p>"
    }).catch(() => false);
    if (!ok) return;
    commit((s) => {
      const fresh = defaultState();
      fresh.active = s.active;
      fresh.transition.play = s.transition.play;
      Object.assign(s, fresh);
    }, { delay: 0 });
    this.render();
  }
}

function formatOut(path, value, label) {
  const v = Number(value);
  if (/^arrivals\.(h|y)$|arrivals\.box\.crop[XY]/.test(path)) return `${v}%`;
  if (/arrivals\.box\.zoom/.test(path)) return `${v.toFixed(2)}×`;
  if (/reach|letterbox|defaultHeight/.test(path)) return `${v}%`;
  if (/speed/.test(path) && path.includes("mist")) return `${v.toFixed(1)}×`;
  if (/focusZoom/.test(path)) return `${v.toFixed(2)}×`;
  if (/display\.curve/.test(path)) return `${v}°`;
  if (/entranceSpeed/.test(path)) return `${v.toFixed(2)}×`;
  if (/camera\.zoom/.test(path)) return `${v.toFixed(2)}×`;
  if (/camera\.speed/.test(path)) return `${v}s`;
  if (/display\.float/.test(path)) return v > 0 ? v.toFixed(1) : "Off";
  if (/display\.figureLight/.test(path)) return v > 0 ? `${Math.round(v * 100)}%` : "Off";
  if (/fadeSeconds|transition\.(hold|fade)/.test(path)) return `${v}s`;
  return `${Math.round(v * 100)}%`;
}
