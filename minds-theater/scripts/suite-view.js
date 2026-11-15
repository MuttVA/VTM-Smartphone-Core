// The portrait suite editor: one window for one Actor's portraits. The portraits are cards in a grid; the one you pick is opened beside the grid on a little stage, where you can name it, make it
// the Actor's default (the star), and set its look exactly as on the Stage tab and in Groups: size, where the feet stand, which way it faces, Cut-out or Shadow Box with the frame, the crop and
// what is behind the picture (a color, or a picture of your own). Add pictures from the Library, from Foundry's files, or by dropping them on the window. Every change is saved on the Actor as
// it is made. The rules are suite.js.

import { suiteOf, actorArt, addPortrait, renamePortrait, removePortrait, movePortrait, setLook, clearLook, setPortraitBack, setAllBacks, effectiveLook, backStyle, saveSuite, saveDefault, FACINGS } from "./suite.js";
import { backOf, BACK_KINDS, BOX_SHAPES, BOX_FRAMES, MODULE_ID, ENTRANCES } from "./state.js";
import { figureHtml } from "./groups-view.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** The window (made on demand: `new SuiteEditor(actor, api).render(true)`). `api`: { library(), arrivals(), entriesFromDrop(ev), pickFile(), useOnStage(actorUuid, portrait), onStage(actorUuid), wearing(actorUuid) }. */
export function defineSuiteEditor() {
  const { ApplicationV2 } = foundry.applications.api;
  return class SuiteEditor extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      classes: ["minds-theater-panel", "mt-suite-window"],
      tag: "div",
      window: { title: "Portraits", icon: "fa-solid fa-image-portrait", resizable: true },
      position: { width: 900, height: 760 }
    };

    constructor(actor, api, options = {}) {
      super({ ...options, id: `minds-theater-suite-${actor.id}` });
      this.actor = actor;
      this.api = api;
      this.mts = { search: "" };
    }

    get title() {
      return `Portraits: ${this.actor.name}`;
    }

    async _renderHTML() {
      return `<div class="mt-suite-host"></div>`;
    }

    _replaceHTML(result, content) {
      content.innerHTML = result;
    }

    _onRender(context, options) {
      super._onRender?.(context, options);
      mountSuite(this.element.querySelector(".mt-suite-host"), this.mts, this.actor, this.api);
    }
  };
}

/** A picture on what is behind it (for a card). */
const framed = (src, back, cls = "") => `<span class="su-frame ${cls}" style="${esc(backStyle(back))}"><img src="${esc(src)}" alt="" draggable="false"></span>`;

/** The little stage: the portrait as it would stand, at its size and place, as Cut-out or Shadow Box. */
export function stageOf(src, eff) {
  const fig = { src, kind: /\.(webm|mp4|m4v|ogv)(\?|$)/i.test(src) ? "video" : "image", name: "", x: 50, y: eff.y, h: eff.h, flip: eff.facing === "flip", state: "shown", mode: eff.mode, box: eff.box };
  return `<div class="gr-stage su-stage" aria-label="How this portrait stands on the stage">${figureHtml(fig, 0)}</div>`;
}

const FRAME_NAMES = Object.fromEntries(Object.entries(BOX_FRAMES).map(([k, v]) => [k, v.label]));
/**
 * The preview: a big close-up of the portrait (or its card, with the shape, border, crop, zoom and what is behind it) that fills the space, or "stage": how it stands at its real size and
 * place on the stage. The close-up is for judging the picture and the crop; size and where the feet stand only show on the stage.
 */
export function previewOf(src, eff, view = "close") {
  if (view === "stage") return stageOf(src, eff);
  const [w, h] = String(eff.box.shape).split(":").map(Number);
  const fig = { src, kind: /\.(webm|mp4|m4v|ogv)(\?|$)/i.test(src) ? "video" : "image", name: "", x: 50, y: 100, h: 90, flip: eff.facing === "flip", state: "shown", mode: eff.mode, box: eff.box };
  return `<div class="gr-stage su-stage su-closeup ${eff.mode === "box" ? "" : "cut"}" style="--arn:${w && h ? w / h : 0.667}" aria-label="Close-up of the portrait">${figureHtml(fig, 0)}</div>`;
}

const sel = (key, list, cur) => `<select data-lk="${key}">${Object.entries(list).map(([k, v]) => `<option value="${esc(k)}" ${String(k) === String(cur) ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>`;
const range = (key, label, min, max, step, value, fmt) => `<label class="su-range"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-lk="${key}" data-fmt="${esc(fmt)}"><output>${format(fmt, value)}</output></label>`;
const format = (fmt, v) => (fmt === "x" ? `${Number(v).toFixed(2)}×` : fmt === "pc" ? `${Math.round(Number(v) * 100)}%` : `${v}%`);

/** Draw the editor into `root`. `state` is kept between draws (what is selected, the Library search). */
export function mountSuite(root, state, actor, api) {
  let list = suiteOf(actor);
  const art = actorArt(actor);
  const uuid = actor.uuid;
  let timer = null;
  let defKey = String(actor.flags?.[MODULE_ID]?.defaultPortrait ?? ""); // which portrait the Actor has chosen as their default ("" = their own portrait)
  const save = () => {
    clearTimeout(timer);
    return saveSuite(actor, list).then((clean) => { list = clean; });
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => save(), 300);
  };

  const own = [["portrait", "Actor portrait", art.portrait]].filter(([, , src]) => src);
  const exists = (key) => own.some(([k]) => k === key) || list.some((p) => p.id === key);
  /** The default now: the chosen one if it is still there, else their own portrait. */
  const defaultKey = () => (defKey && exists(defKey) ? defKey : own[0]?.[0] ?? "");
  const srcOf = (key) => own.find(([k]) => k === key)?.[2] ?? list.find((p) => p.id === key)?.src ?? "";
  const nameOf = (key) => own.find(([k]) => k === key)?.[1] ?? list.find((p) => p.id === key)?.name ?? "";
  const selected = () => list.find((p) => p.id === state.sel) ?? null;
  const selectedOwn = () => own.find(([k]) => k === state.sel) ?? null;
  if (!selected() && !selectedOwn()) state.sel = defaultKey() || list[0]?.id || null;
  const arrivals = () => api.arrivals?.() ?? {};
  const caps = api.caps ?? { wear: true, look: true, art: true }; // a player has only what the GM has allowed

  const setDefault = async (key) => {
    // choosing the one that is the default already, when it was chosen, goes back to automatic (their own portrait)
    const same = key === defaultKey();
    defKey = same && defKey ? "" : key;
    await saveDefault(actor, defKey === own[0]?.[0] ? "" : defKey);
    draw();
  };

  // ------------------------------------------------------------------ the pieces
  const card = (id, name, src, back, { fixed = false } = {}) => {
    const worn = api.wearing(uuid).has(src);
    const isDef = defaultKey() === id;
    const look = fixed ? null : list.find((p) => p.id === id)?.look;
    return `<li class="su-card ${state.sel === id ? "sel" : ""} ${fixed ? "own" : ""} ${isDef ? "def" : ""}" data-card="${esc(id)}" tabindex="0" title="${esc(name)}">
      ${framed(src, back)}
      <button type="button" class="su-star ${isDef ? "on" : ""}" data-star="${esc(id)}" title="${isDef ? "This is the default portrait: shown in the Actors picker, and it arrives first on the stage" : "Make this their default portrait"}" aria-label="Make ${esc(name)} the default portrait" aria-pressed="${isDef}"><i class="fa-${isDef ? "solid" : "regular"} fa-star"></i></button>
      ${worn ? `<span class="su-badge" title="On the stage now">On stage</span>` : ""}
      ${fixed ? `<span class="su-badge own">From the Actor</span>` : ""}
      <span class="su-cname">${esc(name)}</span>
      ${look ? `<span class="su-behind" title="Has its own look"><i class="fa-solid fa-sliders"></i></span>` : ""}
    </li>`;
  };

  const backControls = (p, eff) => {
    const b = eff.box.back;
    // "A picture" chosen but no file yet: the chooser is shown, and what is behind stays the dark card until one is picked
    const kind = state.wantImage && b.kind !== "color" ? "image" : b.kind;
    return `<div class="su-section">
      <h4>Behind the picture</h4>
      <p class="su-hint">Where the picture is see-through (a cut-out with no background), what shows behind it in the Shadow Box.</p>
      <div class="su-seg" role="group" aria-label="Behind the picture">${Object.entries(BACK_KINDS).map(([k, label]) => `<button type="button" class="${kind === k ? "on" : ""}" data-kind="${k}">${esc(label)}</button>`).join("")}</div>
      ${kind === "color" ? `<div class="su-color"><label>Color <input type="color" value="${esc(b.color)}" data-color></label>
        <span class="su-swatches">${["#07050d", "#2b2340", "#1b2e66", "#3a1d2e", "#14301f", "#5a3b1d", "#c9c9d6", "#ffffff"].map((c) => `<button type="button" class="su-swatch ${b.color.toLowerCase() === c ? "on" : ""}" style="background:${c}" data-swatch="${c}" aria-label="${c}"></button>`).join("")}</span></div>` : ""}
      ${kind === "image" ? `<div class="su-picture" data-backdrop>
        <span class="su-bthumb" style="${esc(backStyle(b))}"></span>
        <span class="su-pbtns"><button type="button" class="su-btn ${state.pickBack ? "on" : ""}" data-pickback><i class="fa-solid fa-image"></i> ${state.pickBack ? "Click a picture below…" : "Choose from the Library"}</button>
        <button type="button" class="su-btn" data-backfile><i class="fa-solid fa-file-image"></i> From Foundry's files…</button></span>
        <span class="su-hint">or drop a picture on this box</span></div>` : ""}
      ${list.length > 1 ? `<button type="button" class="su-link" data-allback>Use this for every portrait in the suite</button>` : ""}
    </div>`;
  };

  /** How it stands: the same things as the Stage tab and the Groups editor. */
  const lookControls = (p, eff) => {
    const boxed = eff.mode === "box";
    const b = eff.box;
    return `<div class="su-section">
      <h4>How it looks on the stage ${p.look ? `<button type="button" class="su-link inline" data-resetlook title="Back to the stage's New Arrivals look">Reset</button>` : ""}</h4>
      <p class="su-hint">${p.look ? "What you change here comes with this portrait when it is put on the stage or switched to." : "Nothing changed yet: it looks as New Arrivals says. Change anything and it comes with this portrait."}</p>
      <div class="su-seg two" role="group" aria-label="Display mode"><button type="button" class="${boxed ? "" : "on"}" data-mode="cutout" title="Show the picture as it is (for cut-outs with a transparent background)">Cut-out</button><button type="button" class="${boxed ? "on" : ""}" data-mode="box" title="Frame it in a glowing box">Shadow Box</button></div>
      <div class="su-grid2">
        ${range("h", "Size", 10, 160, 1, eff.h, "pct")}
        ${range("y", "Up ↕ Down (feet)", 30, 140, 0.5, eff.y, "pct")}
        <label class="su-field"><span>Facing</span>${sel("facing", FACINGS, eff.facing)}</label>
      </div>
      ${boxed ? `<h4 class="sub">Frame and crop</h4>
      <div class="su-grid2">
        <label class="su-field"><span>Shape</span>${sel("box.shape", BOX_SHAPES, b.shape)}</label>
        <label class="su-field"><span>Border</span>${sel("box.frame", FRAME_NAMES, b.frame)}</label>
        <label class="su-field"><span>Border color</span><input type="color" value="${esc(b.color || (BOX_FRAMES[b.frame] ?? BOX_FRAMES.starlight).a)}" data-lk="box.color"></label>
        ${range("box.cropX", "Crop ← →", 0, 100, 0.5, b.cropX, "pct")}
        ${range("box.cropY", "Crop ↑ ↓", 0, 100, 0.5, b.cropY, "pct")}
        ${range("box.zoom", "Zoom", 1, 4, 0.02, b.zoom, "x")}
        ${range("box.shade", "Edge shadow", 0, 1, 0.05, b.shade, "pc")}
      </div>` : `<p class="su-hint">Choose <b>Shadow Box</b> to frame it, crop it and put a color or a picture behind it.</p>`}
    </div>${boxed ? backControls(p, eff) : ""}`;
  };

  const defaultBar = (key) => {
    const isDef = defaultKey() === key;
    return `<button type="button" class="su-btn ${isDef ? "on" : ""}" data-default="${esc(key)}" aria-pressed="${isDef}" title="${isDef ? "This is the default portrait. Click to go back to the Actor's own portrait" : "Show this in the Actors picker, and have it arrive first on the stage"}"><i class="fa-${isDef ? "solid" : "regular"} fa-star"></i> ${isDef ? "Default portrait" : "Make default"}</button>`;
  };

  const viewSwitch = () => `<span class="su-viewseg" role="group" aria-label="Preview"><button type="button" class="${state.view === "stage" ? "" : "on"}" data-view="close" title="A big look at the picture and its crop">Close-up</button><button type="button" class="${state.view === "stage" ? "on" : ""}" data-view="stage" title="How big it is, and where it stands, on the stage">On the stage</button></span>`;

  const inspector = () => {
    const p = selected();
    const o = selectedOwn();
    if (!p && !o) return `<div class="su-inspector empty"><p>No portraits yet.</p><p class="su-hint">Add some with <b>Add portraits</b>, or drop pictures anywhere in this window.</p></div>`;
    if (o) {
      const [key, name, src] = o;
      return `<div class="su-inspector">
        <div class="su-preview">${viewSwitch()}${previewOf(src, effectiveLook(null, arrivals()), state.view)}</div>
        <div class="su-ibody">
          <h3>${esc(name)}</h3>
          <p class="su-hint">This is the Actor's own picture, so it cannot be named or given its own look. Add it to the suite to do that.</p>
          <div class="su-actions">${defaultBar(key)}<button type="button" class="su-btn primary" data-addown><i class="fa-solid fa-plus"></i> Add to the suite</button>
          <button type="button" class="su-btn" data-use ${api.onStage(uuid) && caps.wear ? "" : "disabled"}><i class="fa-solid fa-users-viewfinder"></i> Use on the stage now</button></div>
        </div></div>`;
    }
    const i = list.findIndex((x) => x.id === p.id);
    const eff = effectiveLook(p.look, arrivals());
    return `<div class="su-inspector">
      <div class="su-preview" data-backdrop>${viewSwitch()}${previewOf(p.src, eff, state.view)}<span class="su-drop-hint">Drop a picture here to put it behind</span></div>
      <div class="su-ibody">
        <input type="text" class="su-title" value="${esc(p.name)}" data-rename aria-label="Name">
        <div class="su-actions">
          ${defaultBar(p.id)}
          <button type="button" class="su-btn primary" data-use ${api.onStage(uuid) && caps.wear ? "" : "disabled"} title="${api.onStage(uuid) ? "Put this on everyone on the stage who is this actor" : "They are not on the stage"}"><i class="fa-solid fa-users-viewfinder"></i> Use on the stage now</button>
          <button type="button" class="su-ico" data-move="-1" ${i ? "" : "disabled"} title="Earlier"><i class="fa-solid fa-arrow-left"></i></button>
          <button type="button" class="su-ico" data-move="1" ${i < list.length - 1 ? "" : "disabled"} title="Later"><i class="fa-solid fa-arrow-right"></i></button>
          <button type="button" class="su-ico danger" data-remove title="Take out of the suite"><i class="fa-solid fa-trash"></i></button>
        </div>
        ${caps.look ? lookControls(p, eff) : `<p class="su-hint">The GM has not allowed changing how portraits look.</p>`}
      </div></div>`;
  };

  const library = () => {
    if (!caps.art) return "";
    const q = (state.search ?? "").trim().toLowerCase();
    const items = api.library().filter((e) => e.kind !== "video" && (!q || e.name.toLowerCase().includes(q))).slice(0, 80);
    return `<details class="su-add" ${state.addOpen || state.pickBack ? "open" : ""}>
      <summary><i class="fa-solid fa-plus"></i> Add portraits ${state.pickBack ? `<b class="su-picking">— choosing a background: click a picture</b>` : ""}</summary>
      <div class="su-addbar">
        <button type="button" class="su-btn" data-file><i class="fa-solid fa-file-image"></i> From Foundry's files…</button>
        <input type="search" data-search placeholder="Search the Library…" value="${esc(state.search ?? "")}">
        <span class="su-hint">or drop pictures, actors or tokens anywhere in this window</span>
      </div>
      <div class="su-grid">${items.map((e) => `<button type="button" class="su-lib" data-lib="${esc(e.id)}" title="${esc(e.name)}"><img src="${esc(e.src)}" alt="" loading="lazy" draggable="false"><span>${esc(e.name)}</span></button>`).join("") || `<p class="su-empty">Nothing in the Library matches.</p>`}</div>
    </details>`;
  };

  const draw = () => {
    const dkey = defaultKey();
    const dsrc = srcOf(dkey);
    const entrancePref = actor.getFlag(MODULE_ID, "entrancePref") ?? "";
    root.innerHTML = `<div class="su-wrap" data-drop>
      <header class="su-head">
        <span class="su-avatar">${dsrc ? `<img src="${esc(dsrc)}" alt="">` : ""}</span>
        <div class="su-htext"><h2>${esc(actor.name)}</h2><p>${list.length} ${list.length === 1 ? "portrait" : "portraits"} in the suite${api.onStage(uuid) ? " · on the stage now" : ""}</p>
          <p class="su-defline"><i class="fa-solid fa-star"></i> Default: <b>${esc(nameOf(dkey) || "none")}</b> <span>(what the Actors picker shows, and what arrives when they are put on the stage)</span></p>
          ${caps.look ? `<label class="su-entrance"><i class="fa-solid fa-person-walking-arrow-right"></i> Entrance <select data-entrance>
            <option value="">Use the table's default</option>
            ${Object.entries(ENTRANCES).map(([k, v]) => `<option value="${k}" ${entrancePref === k ? "selected" : ""}>${esc(v)}</option>`).join("")}
          </select> <span>(remembered for next time they're put on stage, instead of the table's usual one)</span></label>` : ""}
        </div>
        <p class="su-hint su-intro">Click the <i class="fa-regular fa-star"></i> on a portrait to make it the default. Right-click them on the stage, then <b>Portrait</b>, to switch.</p>
      </header>
      <div class="su-body">
        <ul class="su-cards">${own.map(([k, name, src]) => card(k, name, src, undefined, { fixed: true })).join("")}${list.map((p) => card(p.id, p.name, p.src, p.look?.box?.back)).join("")}</ul>
        ${inspector()}
      </div>
      ${library()}
    </div>`;
    wire();
  };

  const add = async (entries) => {
    if (!caps.art) return;
    let added = 0;
    let last = null;
    for (const e of entries) {
      if (!e?.src || e.kind === "video") continue;
      const r = addPortrait(list, { src: e.src, name: e.name === actor.name ? "" : e.name });
      list = r.list;
      if (r.added) { added++; last = list.at(-1).id; }
    }
    if (added) {
      state.sel = last;
      await save();
    }
    draw();
  };
  const patchLook = async (patch, { redraw = true } = {}) => {
    list = setLook(list, state.sel, patch);
    await save();
    if (redraw) draw();
  };
  const currentBack = () => backOf({ back: selected()?.look?.box?.back });
  const setBack = async (back) => {
    list = setPortraitBack(list, state.sel, back);
    await save();
    draw();
  };

  // ------------------------------------------------------------------ wiring
  const wire = () => {
    root.querySelectorAll("[data-card]").forEach((el) => {
      const pick = () => { state.sel = el.dataset.card; state.pickBack = false; state.wantImage = false; draw(); };
      el.addEventListener("click", (e) => { if (!e.target.closest("[data-star]")) pick(); });
      el.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === el) { e.preventDefault(); pick(); } });
    });
    root.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => { state.view = b.dataset.view; draw(); }));
    root.querySelectorAll("[data-star]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); setDefault(b.dataset.star); }));
    root.querySelector("[data-default]")?.addEventListener("click", (e) => setDefault(e.currentTarget.dataset.default));
    root.querySelector("[data-entrance]")?.addEventListener("change", async (e) => {
      const v = e.target.value;
      if (v) await actor.setFlag(MODULE_ID, "entrancePref", v);
      else await actor.unsetFlag(MODULE_ID, "entrancePref");
    });
    const p = selected();
    root.querySelector("[data-rename]")?.addEventListener("input", (e) => {
      list = renamePortrait(list, p.id, e.target.value);
      const name = root.querySelector(`[data-card="${CSS.escape(p.id)}"] .su-cname`);
      if (name) name.textContent = list.find((x) => x.id === p.id)?.name ?? "";
      later();
    });
    root.querySelector("[data-use]")?.addEventListener("click", () => {
      const o = selectedOwn();
      api.useOnStage(uuid, p ? { id: p.id, src: p.src, look: p.look } : { src: o[2] });
      setTimeout(draw, 250);
    });
    root.querySelectorAll("[data-move]").forEach((b) => b.addEventListener("click", async () => { list = movePortrait(list, p.id, Number(b.dataset.move)); await save(); draw(); }));
    root.querySelector("[data-remove]")?.addEventListener("click", async () => {
      const i = list.findIndex((x) => x.id === p.id);
      const wasDefault = defKey === p.id;
      list = removePortrait(list, p.id);
      if (wasDefault) {
        defKey = "";
        await saveDefault(actor, "");
      }
      state.sel = list[Math.min(i, list.length - 1)]?.id ?? own[0]?.[0] ?? null;
      await save();
      draw();
    });
    root.querySelector("[data-addown]")?.addEventListener("click", () => add([{ src: selectedOwn()[2], name: selectedOwn()[1] }]));

    // the look: the same controls as the Stage tab and the Groups editor. Sliders move the little stage at once; the rest draw again.
    root.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => patchLook({ mode: b.dataset.mode })));
    root.querySelector("[data-resetlook]")?.addEventListener("click", async () => { list = clearLook(list, p.id); state.wantImage = false; await save(); draw(); });
    root.querySelectorAll("[data-lk]").forEach((el) => {
      const key = el.dataset.lk;
      const apply = () => {
        const value = el.type === "range" ? Number(el.value) : el.value;
        return key.startsWith("box.") ? { box: { [key.slice(4)]: value } } : { [key]: value };
      };
      if (el.type === "range") {
        el.addEventListener("input", () => {
          list = setLook(list, p.id, apply());
          const out = el.parentElement.querySelector("output");
          if (out) out.textContent = format(el.dataset.fmt, el.value);
          const now = list.find((x) => x.id === p.id);
          const preview = root.querySelector(".su-preview .su-stage");
          if (preview) preview.outerHTML = previewOf(now.src, effectiveLook(now.look, arrivals()), state.view);
          const sw = root.querySelector(`[data-card="${CSS.escape(p.id)}"]`);
          if (sw && !sw.querySelector(".su-behind")) sw.insertAdjacentHTML("beforeend", `<span class="su-behind" title="Has its own look"><i class="fa-solid fa-sliders"></i></span>`);
          later();
        });
      } else {
        el.addEventListener(el.type === "color" ? "input" : "change", () => {
          list = setLook(list, p.id, apply());
          if (el.type === "color") {
            const now = list.find((x) => x.id === p.id);
            const preview = root.querySelector(".su-preview .su-stage");
            if (preview) preview.outerHTML = previewOf(now.src, effectiveLook(now.look, arrivals()), state.view);
            later();
          } else save().then(draw);
        });
      }
    });

    root.querySelectorAll("[data-kind]").forEach((b) => b.addEventListener("click", () => {
      const kind = b.dataset.kind;
      const now = currentBack();
      if (kind === "image" && !now.src) {
        // a picture with no file is the dark card until one is chosen: open the Library to choose it
        state.wantImage = true;
        state.pickBack = true;
        state.addOpen = true;
        draw();
        return;
      }
      state.wantImage = false;
      setBack({ ...now, kind });
    }));
    root.querySelector("[data-color]")?.addEventListener("input", (e) => {
      list = setPortraitBack(list, p.id, { ...currentBack(), kind: "color", color: e.target.value });
      const now = list.find((x) => x.id === p.id);
      const preview = root.querySelector(".su-preview .su-stage");
      if (preview) preview.outerHTML = previewOf(now.src, effectiveLook(now.look, arrivals()), state.view);
      later();
    });
    root.querySelectorAll("[data-swatch]").forEach((b) => b.addEventListener("click", () => setBack({ ...currentBack(), kind: "color", color: b.dataset.swatch })));
    root.querySelector("[data-pickback]")?.addEventListener("click", () => { state.pickBack = !state.pickBack; state.addOpen = true; draw(); });
    root.querySelector("[data-backfile]")?.addEventListener("click", async () => {
      const src = await api.pickFile();
      if (src) setBack({ ...currentBack(), kind: "image", src });
    });
    root.querySelector("[data-allback]")?.addEventListener("click", async () => { list = setAllBacks(list, currentBack()); await save(); draw(); });
    root.querySelector(".su-add")?.addEventListener("toggle", (e) => { state.addOpen = e.currentTarget.open; });
    root.querySelector("[data-file]")?.addEventListener("click", async () => {
      const src = await api.pickFile();
      if (src) await add([{ src }]);
    });
    root.querySelector("[data-search]")?.addEventListener("input", (e) => {
      state.search = e.target.value;
      const caret = e.target.selectionStart;
      draw();
      const box = root.querySelector("[data-search]");
      box?.focus();
      box?.setSelectionRange(caret, caret);
    });
    root.querySelectorAll("[data-lib]").forEach((b) => b.addEventListener("click", async () => {
      const entry = api.library().find((e) => e.id === b.dataset.lib);
      if (!entry) return;
      if (state.pickBack && p) {
        state.pickBack = false;
        state.wantImage = false;
        await setBack({ ...currentBack(), kind: "image", src: entry.src });
      } else await add([entry]);
    }));

    // a picture dropped on the preview goes behind the portrait; dropped anywhere else it is added as a portrait
    const wrap = root.querySelector("[data-drop]");
    wrap.addEventListener("dragover", (ev) => { ev.preventDefault(); wrap.classList.add("over"); });
    wrap.addEventListener("dragleave", (ev) => { if (!wrap.contains(ev.relatedTarget)) wrap.classList.remove("over"); });
    wrap.addEventListener("drop", async (ev) => {
      ev.preventDefault();
      wrap.classList.remove("over");
      const entries = await api.entriesFromDrop(ev);
      const onBack = ev.target.closest?.("[data-backdrop]");
      if (onBack && p) {
        const first = entries.find((e) => e.kind !== "video");
        if (first) await setBack({ ...currentBack(), kind: "image", src: first.src });
      } else await add(entries);
    });
  };

  draw();
}
