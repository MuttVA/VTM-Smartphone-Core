// The Groups tab: saved groups of people, to put on the stage of any scene in one click, and an editor to make them (a little stage to drag people about on, their pictures, size, facing,
// Cut-out or Shadow Box and everything about the box). Everything is saved as it is changed. The rules (what a saved group is, how it is put on a stage) are groups.js.
//
// The tab is drawn into a slot the panel gives it, each time the panel is drawn; `host` is kept by the panel between draws (which group is open, who is selected, how to put one on).

import { BOX_SHAPES, BOX_FRAMES, BACK_KINDS, ENTRANCES, GROUP_COLORS, boxOf, backOf, defaultBox } from "./state.js";
import { normalizePreset, blankPreset, savedFigure, newFigure, applyPreset, centerOf } from "./groups.js";
import { mountActors } from "./actors-view.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const isVideo = (f) => f.kind === "video";
const url = (src) => String(src).replace(/'/g, "%27");

/** What is behind a boxed picture, as CSS. */
function backCss(box) {
  const b = backOf(box);
  if (b.kind === "color") return `background-color:${esc(b.color)}`;
  if (b.kind === "image") return `background-image:url('${esc(url(b.src))}');background-size:cover;background-position:center`;
  return "";
}

/** One person on a little stage: where they stand (% across, feet at % down), how tall (% of the stage), facing, and as a Shadow Box if they are one. */
export function figureHtml(f, i, { selected = false, editable = false } = {}) {
  const media = isVideo(f)
    ? `<video src="${esc(f.src)}#t=0.5" muted loop playsinline preload="metadata"></video>`
    : `<img src="${esc(f.src)}" alt="" draggable="false">`;
  const boxed = f.mode === "box";
  const b = boxed ? boxOf(f) : null;
  const frame = boxed ? BOX_FRAMES[b.frame] ?? BOX_FRAMES.starlight : null;
  const style = `left:${f.x}%;top:${f.y}%;--h:${f.h};--flip:${f.flip ? -1 : 1}`;
  const inner = boxed
    ? `<span class="gr-box" style="--ar:${esc(String(b.shape).replace(":", "/"))};--fa:${esc(b.color || frame.a)};--cx:${b.cropX}%;--cy:${b.cropY}%;--z:${b.zoom};${b.frame === "none" ? "border-color:transparent;" : ""}${backCss(b)}">${media}</span>`
    : media;
  return `<div class="gr-fig ${boxed ? "boxed" : ""} ${f.state === "hidden" ? "faded" : ""} ${selected ? "sel" : ""}" data-i="${i}" style="${style}" title="${esc(f.name)}">${inner}${editable && f.name ? `<span class="gr-fname">${esc(f.name)}</span>` : ""}</div>`;
}

/** A group as a little stage. */
export function stageHtml(preset, opts = {}) {
  return `<div class="gr-stage ${opts.editable ? "edit" : ""}" data-stage>${preset.figures.map((f, i) => figureHtml(f, i, { editable: opts.editable, selected: opts.selected === i })).join("")}${preset.figures.length ? "" : `<p class="gr-empty">${opts.editable ? "Nobody yet. Add people from the Library below, or drop an actor or a picture here." : "Nobody in it yet"}</p>`}</div>`;
}

const sel = (name, list, cur, attrs = "") => `<select ${attrs} data-f="${name}">${Object.entries(list).map(([k, v]) => `<option value="${esc(k)}" ${String(k) === String(cur) ? "selected" : ""}>${esc(typeof v === "string" ? v : v.label)}</option>`).join("")}</select>`;
/** How a slider's number is shown beside it. */
const readout = (key, v) => (key === "box.zoom" ? `${Number(v).toFixed(2)}×` : key === "box.shade" ? `${Math.round(Number(v) * 100)}%` : `${v}%`);
const range = (name, label, min, max, step, value, fmt = (x) => x) => `<label class="gr-range"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-f="${name}"><output>${fmt(value)}</output></label>`;

/** One person in the editor's list. */
function memberHtml(f, i, { selected, pickBack }) {
  const boxed = f.mode === "box";
  const b = boxOf(f);
  const back = backOf(b);
  const box = boxed
    ? `<details class="gr-box-controls" ${selected ? "open" : ""}><summary>Frame, crop and what is behind the picture</summary>
        <div class="gr-grid">
          <label>Shape ${sel("box.shape", BOX_SHAPES, b.shape)}</label>
          <label>Border ${sel("box.frame", BOX_FRAMES, b.frame)}</label>
          <label>Border color <input type="color" value="${esc(b.color || (BOX_FRAMES[b.frame] ?? BOX_FRAMES.starlight).a)}" data-f="box.color"></label>
          ${range("box.cropX", "Crop ← →", 0, 100, 0.5, b.cropX, (x) => `${x}%`)}
          ${range("box.cropY", "Crop ↑ ↓", 0, 100, 0.5, b.cropY, (x) => `${x}%`)}
          ${range("box.zoom", "Zoom", 1, 4, 0.02, b.zoom, (x) => `${Number(x).toFixed(2)}×`)}
          ${range("box.shade", "Edge shadow", 0, 1, 0.05, b.shade, (x) => `${Math.round(x * 100)}%`)}
        </div>
        <div class="gr-back" data-backzone="${i}">
          <label>Behind the picture ${sel("box.back.kind", BACK_KINDS, back.kind)}</label>
          ${back.kind === "color" ? `<label>Color <input type="color" value="${esc(back.color)}" data-f="box.back.color"></label>` : ""}
          ${back.kind === "image" ? `<span class="gr-back-thumb" style="${backCss(b)}"></span>` : ""}
          <button type="button" class="gr-btn small ${pickBack === i ? "on" : ""}" data-pick-back="${i}"><i class="fa-solid fa-image"></i> ${pickBack === i ? "Click a picture in the Library below…" : back.src ? "Change picture" : "Choose picture"}</button>
          <span class="gr-hint">or drop a picture here</span>
        </div>
      </details>`
    : "";
  return `<li class="gr-member ${selected ? "sel" : ""}" data-i="${i}">
    <span class="gr-mthumb ${boxed ? "boxed" : ""}" style="${boxed ? backCss(b) : ""}">${isVideo(f) ? `<video src="${esc(f.src)}#t=0.5" muted preload="metadata"></video>` : `<img src="${esc(f.src)}" alt="" draggable="false">`}</span>
    <div class="gr-mmain">
      <div class="gr-mrow">
        <input type="text" class="gr-mname" value="${esc(f.name)}" data-f="name" placeholder="Name" aria-label="Name">
        <button type="button" class="gr-ico ${f.flip ? "on" : ""}" data-op="flip" title="Face the other way"><i class="fa-solid fa-arrows-left-right"></i></button>
        <span class="gr-mode" role="group" aria-label="Display mode"><button type="button" class="${boxed ? "" : "on"}" data-op="cutout" title="Show the picture as it is (for cut-outs with a transparent background)">Cut-out</button><button type="button" class="${boxed ? "on" : ""}" data-op="box" title="Frame it in a glowing box">Shadow Box</button></span>
        <button type="button" class="gr-ico" data-op="up" title="Bring forward"><i class="fa-solid fa-arrow-up"></i></button>
        <button type="button" class="gr-ico" data-op="down" title="Send back"><i class="fa-solid fa-arrow-down"></i></button>
        <button type="button" class="gr-ico danger" data-op="remove" title="Take out of this group"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="gr-mrow wrap">
        ${range("h", "Size", 10, 160, 1, f.h, (x) => `${x}%`)}
        ${range("x", "Left ↔ Right", -5, 105, 0.5, f.x, (x) => `${x}%`)}
        ${range("y", "Up ↕ Down (feet)", 30, 140, 0.5, f.y, (x) => `${x}%`)}
        <label>Entrance ${sel("enter", ENTRANCES, f.enter || "fade")}</label>
        <label>Arrives ${sel("state", { shown: "Visible", hidden: "Faded out", receded: "In the background" }, f.state)}</label>
      </div>
      ${box}
    </div>
  </li>`;
}

/** Draw the Groups tab into `root`. `api`: the panel's side (see the panel's #mountGroups). */
export function mountGroups(root, host, api) {
  host.put ??= { replace: false, arrive: "saved", center: false, centerAt: 50 };
  host.list ??= api.presets().map(normalizePreset);
  host.view ??= "list";
  const list = () => host.list;
  const preset = () => list().find((p) => p.id === host.id);

  let timer = null;
  const persist = () => {
    clearTimeout(timer);
    timer = setTimeout(() => api.save(list()), 250);
  };
  const flush = () => {
    clearTimeout(timer);
    return api.save(list());
  };

  // ------------------------------------------------------------------ the list of groups
  const putOpts = () => ({ replace: host.put.replace, arrive: host.put.arrive, centerAt: host.put.center ? host.put.centerAt : null });
  const listHtml = () => {
    const q = (host.search ?? "").trim().toLowerCase();
    const shown = list().filter((p) => !q || p.name.toLowerCase().includes(q) || p.figures.some((f) => f.name.toLowerCase().includes(q)));
    const stageGroups = api.stageGroups();
    const cards = shown.map((p) => `<li class="gr-card" data-id="${p.id}" style="--gc:${esc(p.color)}">
        ${stageHtml(p)}
        <div class="gr-cbody">
          <input type="text" class="gr-cname" value="${esc(p.name)}" data-rename aria-label="Group name">
          <span class="gr-ccount">${p.figures.length} ${p.figures.length === 1 ? "person" : "people"}</span>
          <div class="gr-cbtns">
            <button type="button" class="gr-btn primary" data-put-id="${p.id}" ${p.figures.length ? "" : "disabled"} title="Put this group on the stage"><i class="fa-solid fa-users-viewfinder"></i> Put on stage</button>
            <button type="button" class="gr-btn" data-edit="${p.id}"><i class="fa-solid fa-pen"></i> Edit</button>
            <button type="button" class="gr-btn" data-dup="${p.id}" title="Make a copy"><i class="fa-solid fa-copy"></i></button>
            <button type="button" class="gr-btn danger" data-del="${p.id}" title="Delete this saved group"><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>
      </li>`).join("");
    const stageOpts = stageGroups.map((g) => `<option value="${g.id}">${esc(g.name)} (${g.count})</option>`).join("");
    return `<div class="gr-wrap">
      <p class="gr-intro">Set up a group of people once (who, where they stand, how big, how they look) and put them on any scene's stage in one click.</p>
      <div class="gr-put" role="group" aria-label="When I put a group on the stage">
        <strong>When I put one on the stage:</strong>
        <label><input type="checkbox" data-put="replace" ${host.put.replace ? "checked" : ""}> clear the stage first</label>
        <label>they arrive <select data-put="arrive"><option value="saved" ${host.put.arrive === "saved" ? "selected" : ""}>as saved</option><option value="shown" ${host.put.arrive === "shown" ? "selected" : ""}>visible</option><option value="hidden" ${host.put.arrive === "hidden" ? "selected" : ""}>faded out (fade them in together)</option></select></label>
        <label><input type="checkbox" data-put="center" ${host.put.center ? "checked" : ""}> stand around <input type="range" min="0" max="100" step="1" value="${host.put.centerAt}" data-put="centerAt" ${host.put.center ? "" : "disabled"}><output>${host.put.centerAt}%</output></label>
      </div>
      <div class="gr-bar">
        <button type="button" class="gr-btn primary" data-new><i class="fa-solid fa-plus"></i> New group</button>
        <select data-from-stage ${stageGroups.length ? "" : "disabled"} aria-label="Save a group from the stage"><option value="">${stageGroups.length ? "Save a group from the stage…" : "No groups on the stage to save"}</option>${stageOpts}</select>
        <input type="search" class="gr-search" data-search placeholder="Find a group or a person…" value="${esc(host.search ?? "")}">
      </div>
      ${shown.length ? `<ul class="gr-cards">${cards}</ul>` : `<p class="gr-empty big">${list().length ? "No group matches that." : "No saved groups yet. Make one with <b>New group</b>, or set up a group on the Stage tab and save it from the group bar there (or from the box above)."}</p>`}
    </div>`;
  };

  // ------------------------------------------------------------------ the editor
  const libraryHtml = () => {
    const q = (host.libSearch ?? "").trim().toLowerCase();
    const items = api.library().filter((e) => !q || e.name.toLowerCase().includes(q)).slice(0, 80);
    const mode = host.pickBack != null ? "pictures" : host.libMode ?? "pictures";
    const modes = `<span class="gr-libmode" role="group" aria-label="What to add">${[["pictures", "Pictures"], ["actors", "Actors"]].map(([k, label]) => `<button type="button" class="gr-btn small ${mode === k ? "on" : ""}" data-libmode="${k}" ${k === "actors" && host.pickBack != null ? "disabled" : ""}>${label}</button>`).join("")}</span>`;
    if (mode === "actors") return `<details class="gr-lib" ${host.libOpen === false ? "" : "open"}><summary>Add people</summary>${modes}<div class="gr-actors" data-gr-actors></div></details>`;
    return `<details class="gr-lib" ${host.libOpen === false ? "" : "open"}><summary>Add people ${host.pickBack != null ? `<b class="gr-picking">— click the picture to put behind them</b>` : ""}</summary>${modes}
      <input type="search" class="gr-search" data-lib-search placeholder="Search the Library…" value="${esc(host.libSearch ?? "")}">
      <div class="gr-libgrid">${items.map((e) => `<button type="button" class="gr-lthumb" data-lib="${esc(e.id)}" title="${esc(e.name)}">${e.kind === "video" ? `<video src="${esc(e.src)}#t=0.5" muted preload="metadata"></video>` : `<img src="${esc(e.src)}" alt="" loading="lazy" draggable="false">`}<span>${esc(e.name)}</span></button>`).join("") || `<p class="gr-empty">Nothing in the Library matches. Add pictures on the Library tab, or drop them on the little stage above.</p>`}</div>
    </details>`;
  };
  const editHtml = () => {
    const p = preset();
    if (!p) return listHtml();
    return `<div class="gr-wrap gr-edit" style="--gc:${esc(p.color)}">
      <div class="gr-ehead">
        <button type="button" class="gr-btn" data-back><i class="fa-solid fa-arrow-left"></i> All groups</button>
        <input type="text" class="gr-ename" value="${esc(p.name)}" data-pname aria-label="Group name">
        <span class="gr-swatches" role="group" aria-label="Group color">${GROUP_COLORS.map((c) => `<button type="button" class="gr-swatch ${c === p.color ? "on" : ""}" style="background:${c}" data-color="${c}" aria-label="${c}"></button>`).join("")}</span>
        <span class="gr-saved" data-saved>Saved</span>
        <button type="button" class="gr-btn primary" data-put-id="${p.id}" ${p.figures.length ? "" : "disabled"}><i class="fa-solid fa-users-viewfinder"></i> Put on stage</button>
      </div>
      <div class="gr-drop" data-drop>${stageHtml(p, { editable: true, selected: host.sel })}</div>
      <p class="gr-hint">Drag people to place them. Drop an actor, a token or a picture on the stage to add them. The little stage is not to scale for sizes on your screen, but the layout is.</p>
      ${libraryHtml()}
      <ul class="gr-members">${p.figures.map((f, i) => memberHtml(f, i, { selected: host.sel === i, pickBack: host.pickBack })).join("") || `<li class="gr-empty">Nobody in this group yet.</li>`}</ul>
    </div>`;
  };

  // ------------------------------------------------------------------ wiring
  const draw = () => {
    root.innerHTML = host.view === "edit" && preset() ? editHtml() : listHtml();
    if (host.view === "edit" && !preset()) host.view = "list";
    wire();
  };
  const setSaved = (text) => {
    const el = root.querySelector("[data-saved]");
    if (el) el.textContent = text;
  };
  const touch = () => {
    setSaved("Saving…");
    persist();
    Promise.resolve().then(() => setTimeout(() => setSaved("Saved"), 400));
  };

  const put = (p) => {
    api.putOnStage(p, putOpts());
  };

  const wireList = () => {
    root.querySelectorAll("[data-put]").forEach((el) => el.addEventListener(el.type === "range" ? "input" : "change", () => {
      const k = el.dataset.put;
      if (el.type === "checkbox") host.put[k] = el.checked;
      else if (el.type === "range") host.put[k] = Number(el.value);
      else host.put[k] = el.value;
      if (k === "center") draw();
      else if (k === "centerAt") el.nextElementSibling.textContent = `${el.value}%`;
    }));
    root.querySelectorAll("[data-put-id]").forEach((b) => b.addEventListener("click", () => put(list().find((p) => p.id === b.dataset.putId))));
    root.querySelector("[data-new]")?.addEventListener("click", () => {
      const used = new Set(list().map((p) => p.color));
      const p = blankPreset(`Group ${list().length + 1}`, GROUP_COLORS.find((c) => !used.has(c)) ?? GROUP_COLORS[list().length % GROUP_COLORS.length]);
      list().push(p);
      host.id = p.id;
      host.view = "edit";
      host.sel = null;
      flush();
      draw();
    });
    root.querySelector("[data-from-stage]")?.addEventListener("change", (e) => {
      const p = api.fromStage(e.target.value);
      if (!p) return;
      list().push(p);
      flush();
      api.notify(`Saved “${p.name}” as a group (${p.figures.length}).`);
      draw();
    });
    root.querySelector("[data-search]")?.addEventListener("input", (e) => {
      host.search = e.target.value;
      const at = e.target.selectionStart;
      draw();
      const box = root.querySelector("[data-search]");
      box?.focus();
      box?.setSelectionRange(at, at);
    });
    root.querySelectorAll("[data-rename]").forEach((inp) => inp.addEventListener("change", () => {
      const p = list().find((x) => x.id === inp.closest("[data-id]").dataset.id);
      if (p && inp.value.trim()) p.name = inp.value.trim();
      flush();
      draw();
    }));
    root.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => {
      host.id = b.dataset.edit;
      host.view = "edit";
      host.sel = null;
      host.pickBack = null;
      draw();
    }));
    root.querySelectorAll("[data-dup]").forEach((b) => b.addEventListener("click", () => {
      const p = list().find((x) => x.id === b.dataset.dup);
      if (!p) return;
      const copy = normalizePreset({ ...JSON.parse(JSON.stringify(p)), id: "", name: `${p.name} copy`, saved: Date.now() });
      list().splice(list().indexOf(p) + 1, 0, copy);
      flush();
      draw();
    }));
    root.querySelectorAll("[data-del]").forEach(async (b) => b.addEventListener("click", async () => {
      const p = list().find((x) => x.id === b.dataset.del);
      if (!p || !(await api.confirm(`Delete the saved group “${p.name}”? The people already on a stage stay there.`))) return;
      host.list = list().filter((x) => x.id !== p.id);
      flush();
      draw();
    }));
  };

  /** Where, as % of the little stage, a pointer is. */
  const at = (stage, ev) => {
    const r = stage.getBoundingClientRect();
    return { x: clamp(((ev.clientX - r.left) / r.width) * 100, -5, 105), y: clamp(((ev.clientY - r.top) / r.height) * 100, 0, 140) };
  };
  const round1 = (n) => Math.round(n * 10) / 10;

  const wireEdit = () => {
    const p = preset();
    const stage = root.querySelector("[data-stage]");
    root.querySelector("[data-back]")?.addEventListener("click", () => {
      flush();
      host.view = "list";
      host.pickBack = null;
      draw();
    });
    root.querySelector("[data-pname]")?.addEventListener("input", (e) => { p.name = e.target.value; touch(); });
    root.querySelector("[data-pname]")?.addEventListener("change", (e) => { p.name = e.target.value.trim() || "Group"; flush(); });
    root.querySelectorAll("[data-color]").forEach((b) => b.addEventListener("click", () => { p.color = b.dataset.color; flush(); draw(); }));
    root.querySelector("[data-put-id]")?.addEventListener("click", () => put(p));

    // dragging people about on the little stage
    let drag = null;
    stage?.addEventListener("pointerdown", (ev) => {
      const el = ev.target.closest?.(".gr-fig");
      if (!el) return;
      const i = Number(el.dataset.i);
      host.sel = i;
      try {
        stage.setPointerCapture(ev.pointerId);
      } catch (err) {
        // a pointer that is already gone: the drag still works while it stays over the stage
      }
      const f = p.figures[i];
      const start = at(stage, ev);
      drag = { i, el, dx: f.x - start.x, dy: f.y - start.y, moved: false };
      root.querySelectorAll(".gr-fig.sel").forEach((n) => n.classList.remove("sel"));
      el.classList.add("sel");
      root.querySelectorAll(".gr-member").forEach((m) => m.classList.toggle("sel", Number(m.dataset.i) === i));
    });
    stage?.addEventListener("pointermove", (ev) => {
      if (!drag) return;
      const pos = at(stage, ev);
      const f = p.figures[drag.i];
      f.x = round1(clamp(pos.x + drag.dx, -5, 105));
      f.y = round1(clamp(pos.y + drag.dy, 30, 140));
      drag.el.style.left = `${f.x}%`;
      drag.el.style.top = `${f.y}%`;
      drag.moved = true;
    });
    const end = () => {
      if (!drag) return;
      const moved = drag.moved;
      drag = null;
      if (moved) {
        touch();
        draw();
      }
    };
    stage?.addEventListener("pointerup", end);
    stage?.addEventListener("pointercancel", end);

    // dropping an actor, a token or a picture onto the little stage adds them where they were dropped
    const dropZone = root.querySelector("[data-drop]");
    dropZone?.addEventListener("dragover", (ev) => { ev.preventDefault(); dropZone.classList.add("over"); });
    dropZone?.addEventListener("dragleave", () => dropZone.classList.remove("over"));
    dropZone?.addEventListener("drop", async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      dropZone.classList.remove("over");
      const where = at(stage, ev);
      const entries = await api.entriesFromDrop(ev);
      entries.forEach((e, k) => {
        const f = newFigure({ ...e, x: clamp(where.x + (k - (entries.length - 1) / 2) * 9, -5, 105), y: 100 }, p, api.arrivals());
        if (f) p.figures.push(f);
      });
      if (entries.length) { flush(); draw(); }
    });

    // adding from the Library, or choosing what goes behind a picture
    root.querySelector("[data-lib-search]")?.addEventListener("input", (e) => {
      host.libSearch = e.target.value;
      const caret = e.target.selectionStart;
      draw();
      const box = root.querySelector("[data-lib-search]");
      box?.focus();
      box?.setSelectionRange(caret, caret);
    });
    root.querySelector(".gr-lib")?.addEventListener("toggle", (e) => { host.libOpen = e.currentTarget.open; });
    root.querySelectorAll("[data-libmode]").forEach((b) => b.addEventListener("click", () => { host.libMode = b.dataset.libmode; draw(); }));
    const actorSlot = root.querySelector("[data-gr-actors]");
    if (actorSlot) {
      host.actorPicker ??= {};
      mountActors(actorSlot, host.actorPicker, {
        compact: true,
        actors: () => api.actors(),
        addToShelf: api.addToShelf,
        removeFromShelf: api.removeFromShelf,
        primary: { label: "Add to the group" },
        choose: (tile, ev) => {
          const entry = api.actorEntry(tile.uuid);
          const f = entry ? newFigure(entry, p, api.arrivals()) : null;
          if (!f) return api.notify(`${tile.name} has no picture to add.`);
          p.figures.push(f);
          host.sel = p.figures.length - 1;
          flush();
          draw();
        },
        portraits: (tile) => api.openSuite(tile.uuid)
      });
    }
    root.querySelectorAll("[data-lib]").forEach((b) => b.addEventListener("click", () => {
      const entry = api.library().find((e) => e.id === b.dataset.lib);
      if (!entry) return;
      if (host.pickBack != null) {
        const f = p.figures[host.pickBack];
        if (f) {
          f.box = { ...boxOf(f), back: { ...backOf(f.box), kind: "image", src: entry.src } };
        }
        host.pickBack = null;
      } else {
        const f = newFigure(entry, p, api.arrivals());
        if (f) { p.figures.push(f); host.sel = p.figures.length - 1; }
      }
      flush();
      draw();
    }));
    root.querySelectorAll("[data-pick-back]").forEach((b) => b.addEventListener("click", () => {
      const i = Number(b.dataset.pickBack);
      host.pickBack = host.pickBack === i ? null : i;
      host.libOpen = true;
      draw();
    }));
    root.querySelectorAll("[data-backzone]").forEach((zone) => {
      zone.addEventListener("dragover", (ev) => { ev.preventDefault(); zone.classList.add("over"); });
      zone.addEventListener("dragleave", () => zone.classList.remove("over"));
      zone.addEventListener("drop", async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        zone.classList.remove("over");
        const entries = await api.entriesFromDrop(ev);
        const first = entries.find((e) => e.kind !== "video");
        const f = p.figures[Number(zone.dataset.backzone)];
        if (first && f) {
          f.box = { ...boxOf(f), back: { ...backOf(f.box), kind: "image", src: first.src } };
          flush();
          draw();
        }
      });
    });

    // each person: the list's controls
    root.querySelectorAll(".gr-member").forEach((row) => {
      const i = Number(row.dataset.i);
      const f = () => p.figures[i];
      row.addEventListener("click", (ev) => {
        if (ev.target.closest("input,select,button,summary")) return;
        host.sel = i;
        draw();
      });
      row.querySelectorAll("[data-f]").forEach((el) => {
        const key = el.dataset.f;
        const ev = el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "input";
        el.addEventListener(ev, () => {
          const value = el.type === "range" || el.type === "number" ? Number(el.value) : el.value;
          const fig = f();
          if (key.startsWith("box.")) fig.box = boxOf(fig);
          const path = key.split(".");
          let node = fig;
          path.slice(0, -1).forEach((k) => (node = node[k] ??= {}));
          node[path.at(-1)] = value;
          if (key === "box.back.kind" && value === "image" && !fig.box.back.src) fig.box.back.kind = "dark";
          const out = el.parentElement?.querySelector("output");
          if (out && el.type === "range") out.textContent = readout(key, value);
          touch();
          // the little stage follows at once; the controls that depend on the choice are drawn again
          const node2 = stage.querySelector(`.gr-fig[data-i="${i}"]`);
          if (key === "x" || key === "y" || key === "h") {
            if (node2) { node2.style.left = `${fig.x}%`; node2.style.top = `${fig.y}%`; node2.style.setProperty("--h", fig.h); }
          } else if (ev === "change") draw();
          else if (node2) node2.outerHTML = figureHtml(fig, i, { editable: true, selected: host.sel === i });
        });
      });
      row.querySelectorAll("[data-op]").forEach((b) => b.addEventListener("click", () => {
        const op = b.dataset.op;
        const fig = f();
        if (op === "flip") fig.flip = !fig.flip;
        else if (op === "cutout") fig.mode = "cutout";
        else if (op === "box") {
          fig.mode = "box";
          fig.box = boxOf(fig);
          if (fig.y > 95) fig.y = 92; // a box standing on the bottom edge would hide its lower border
        } else if (op === "remove") {
          p.figures.splice(i, 1);
          host.sel = null;
        } else if (op === "up" || op === "down") {
          const j = op === "up" ? i + 1 : i - 1;
          if (j >= 0 && j < p.figures.length) {
            [p.figures[i], p.figures[j]] = [p.figures[j], p.figures[i]];
            host.sel = j;
          }
        }
        flush();
        draw();
      }));
    });
  };

  const wire = () => {
    if (host.view === "edit" && preset()) wireEdit();
    else wireList();
  };

  draw();
}

/** For tests and macros: the middle of a saved group. */
export { centerOf, applyPreset, savedFigure };
