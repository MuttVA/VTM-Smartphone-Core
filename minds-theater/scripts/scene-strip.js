// The scene strip: at the top of the panel, on every tab. The Act that is open (pick another, make a new one, rename or delete it), its scenes as small picture chips (click: go
// there; Shift-click: rehearse it privately first; right-click: update it with the stage as it is now, rename it, its title card, move it to another Act, delete it; drag: reorder or move
// to another Act), and "Save this stage" (into the Act that is open). The live bar uses the same scene list (openSceneList) and menus.

import { getPresets, randomId } from "./state.js";
import { getActs, saveActs, getNow, setNow, goToScene, stepAct, saveStageAs, updateScene, editScene, deleteScene, sceneCard, titleCardsOn, setTitleCards } from "./run-control.js";
import { addAct, renameAct, deleteAct, placeScene, stepInAct, sceneThumb } from "./acts.js";
import { libThumb } from "./lib-view.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const NEW_ACT = "__new";

const ask = async (title, label, value = "") => {
  const v = await foundry.applications.api.DialogV2.prompt({
    window: { title },
    content: `<label style="display:flex;flex-direction:column;gap:4px">${esc(label)}<input type="text" name="v" value="${esc(value)}" maxlength="60" autofocus></label>`,
    ok: { label: "OK", callback: (e, button) => button.form.elements.v.value },
    rejectClose: false
  });
  return v && String(v).trim() ? String(v).trim() : "";
};
const sure = (title, text) => foundry.applications.api.DialogV2.confirm({ window: { title }, content: `<p>${esc(text)}</p>`, rejectClose: false });
const say = (m) => ui.notifications.info(`Mind's Theater: ${m}`);

/** A scene's chip. */
export function chipHtml(p, { on = false, small = false } = {}) {
  const t = sceneThumb(p);
  const preview = t && t.kind !== "video" ? libThumb(t.src) : ""; // its Library preview, when it has one (a background can be tens of MB)
  if (preview) t.src = preview;
  const pic = t ? (t.kind === "video" ? `<video src="${esc(t.src)}#t=0.5" muted preload="metadata" playsinline></video>` : `<img src="${esc(t.src)}" alt="" loading="lazy" draggable="false">`) : `<i class="fa-solid fa-image"></i>`;
  const card = sceneCard(p);
  return `<button type="button" class="mt-sc ${on ? "on" : ""} ${small ? "small" : ""}" data-scene="${esc(p.id)}" draggable="true" data-tooltip="${esc(`${p.name}${card ? "" : " (no title card)"}. Click to go there, Shift-click to preview it privately, right-click for more`)}">
      <span class="mt-sc-pic">${pic}</span><span class="mt-sc-name">${esc(p.name)}</span>${card ? "" : `<i class="fa-solid fa-clapperboard mt-sc-nocard" aria-label="no title card"></i>`}</button>`;
}

/** The Act picker (a select). */
export function actSelectHtml(acts, act, cls = "mt-strip-act") {
  return `<select class="${cls}" data-act-pick aria-label="Act">${acts.map((a) => `<option value="${esc(a.id)}" ${a.id === act?.id ? "selected" : ""}>${esc(a.name)} (${a.scenes.length})</option>`).join("")}<option value="${NEW_ACT}">＋ New Act…</option></select>`;
}

/** The strip at the top of the panel. */
export function stripHtml() {
  const { act, scene, acts } = getNow();
  const presets = getPresets();
  const scenes = (act?.scenes ?? []).map((id) => presets.find((p) => p.id === id)).filter(Boolean);
  const prev = stepInAct(act, scene, -1), next = stepInAct(act, scene, 1);
  const nameOf = (id) => presets.find((p) => p.id === id)?.name ?? "";
  return `<div class="mt-strip" data-mt-strip>
      <div class="mt-strip-left">
        ${acts.length ? actSelectHtml(acts, act) : `<button type="button" class="mt-strip-btn" data-strip="new-act"><i class="fa-solid fa-folder-plus"></i> New Act</button>`}
        ${act ? `<button type="button" class="mt-strip-btn mt-icon-only" data-strip="act-menu" data-tooltip="Rename or delete this Act" aria-label="Act options"><i class="fa-solid fa-ellipsis"></i></button>` : ""}
      </div>
      <button type="button" class="mt-strip-btn mt-icon-only" data-strip="prev" ${prev ? "" : "disabled"} data-tooltip="${esc(prev ? `Back to ${nameOf(prev)}` : "This is the first")}" aria-label="Previous scene"><i class="fa-solid fa-backward-step"></i></button>
      <div class="mt-strip-chips" data-strip-drop>${scenes.map((p) => chipHtml(p, { on: p.id === scene })).join("") || `<span class="mt-strip-empty">${act ? "No scenes in this Act yet: set the stage, then Save this stage." : "Make an Act, then save scenes into it."}</span>`}</div>
      <button type="button" class="mt-strip-btn mt-icon-only" data-strip="next" ${next ? "" : "disabled"} data-tooltip="${esc(next ? `Next: ${nameOf(next)}` : "That is the last")}" aria-label="Next scene"><i class="fa-solid fa-forward-step"></i></button>
      <button type="button" class="mt-strip-btn mt-icon-only ${titleCardsOn() ? "mt-on" : ""}" data-strip="cards" aria-pressed="${titleCardsOn()}" data-tooltip="${titleCardsOn() ? "Title cards on a change of scene: ON (a scene's own switch, in its menu, still wins). Click to switch off." : "Title cards on a change of scene: OFF, scenes change without one (a scene's own switch, in its menu, still wins). Click to switch on."}" aria-label="Title cards on a change of scene"><i class="fa-solid fa-clapperboard"></i></button>
      <button type="button" class="mt-strip-btn mt-strip-save" data-strip="save" data-tooltip="Save the stage as it is now as a new scene in this Act"><i class="fa-solid fa-plus"></i> Save this stage</button>
    </div>`;
}

/** Make an Act (asks its name); returns its id or "". */
export async function newAct() {
  const name = await ask("New Act", "Name (a place, a chapter: The Chantry, The Strip...)");
  if (!name) return "";
  const id = randomId();
  await saveActs(addAct(getActs(), { id, name }));
  await setNow({ act: id, scene: null });
  return id;
}

/** The click on a chip (or a scene in the list): go there; Shift: preview it privately. */
export async function chooseScene(id, ev) {
  const name = await goToScene(id, { preview: !!ev?.shiftKey });
  if (name && ev?.shiftKey) say(`previewing ${name} privately. Send it to everyone when it is ready.`);
}

/** Wire the strip inside `root` (the panel). `redraw()` draws the panel again. */
export function wireStrip(root, redraw) {
  const strip = root.querySelector("[data-mt-strip]");
  if (!strip) return;
  strip.addEventListener("change", async (ev) => {
    const sel = ev.target.closest("[data-act-pick]");
    if (!sel) return;
    if (sel.value === NEW_ACT) await newAct();
    else await setNow({ act: sel.value, scene: null });
    redraw();
  });
  strip.addEventListener("click", async (ev) => {
    const chip = ev.target.closest("[data-scene]");
    if (chip) return chooseScene(chip.dataset.scene, ev);
    const b = ev.target.closest("[data-strip]");
    if (!b || b.disabled) return;
    const op = b.dataset.strip;
    if (op === "new-act") await newAct();
    else if (op === "cards") {
      await setTitleCards(!titleCardsOn());
      say(titleCardsOn() ? "title cards play when the scene changes." : "scenes change without a title card.");
    }
    else if (op === "prev" || op === "next") await stepAct(op === "next" ? 1 : -1);
    else if (op === "save") {
      const name = await ask("Save this stage", "The scene's name");
      if (!name) return;
      if (!getNow().act) await saveActs(addAct(getActs(), { id: randomId(), name: "Act 1" }));
      await saveStageAs(name);
      say(`saved "${name}".`);
    } else if (op === "act-menu") return openActMenu(b, redraw);
    redraw();
  });
  strip.addEventListener("contextmenu", (ev) => {
    const chip = ev.target.closest("[data-scene]");
    if (!chip) return;
    ev.preventDefault();
    openSceneMenu(chip, chip.dataset.scene, redraw, ev);
  });
  wireDrag(strip, redraw);
}

/* ---------------------------------------------------------------- dragging chips: reorder, or onto the Act picker to move to the Act that is chosen there */

function wireDrag(strip, redraw) {
  let dragId = null;
  strip.addEventListener("dragstart", (ev) => {
    const chip = ev.target.closest("[data-scene]");
    if (!chip) return;
    dragId = chip.dataset.scene;
    ev.dataTransfer.setData("text/plain", JSON.stringify({ type: "mtScene", id: dragId }));
    ev.dataTransfer.effectAllowed = "move";
    chip.classList.add("mt-sc-dragging");
  });
  strip.addEventListener("dragend", () => {
    dragId = null;
    strip.querySelectorAll(".mt-sc-dragging, .mt-sc-before, .mt-sc-after").forEach((e) => e.classList.remove("mt-sc-dragging", "mt-sc-before", "mt-sc-after"));
  });
  strip.addEventListener("dragover", (ev) => {
    if (!dragId || !ev.target.closest("[data-strip-drop]")) return;
    ev.preventDefault();
    strip.querySelectorAll(".mt-sc-before, .mt-sc-after").forEach((e) => e.classList.remove("mt-sc-before", "mt-sc-after"));
    const over = ev.target.closest("[data-scene]");
    if (over && over.dataset.scene !== dragId) {
      const r = over.getBoundingClientRect();
      over.classList.add(ev.clientX < r.left + r.width / 2 ? "mt-sc-before" : "mt-sc-after");
    }
  });
  strip.addEventListener("drop", async (ev) => {
    if (!dragId || !ev.target.closest("[data-strip-drop]")) return;
    ev.preventDefault();
    const { act } = getNow();
    if (!act) return;
    const list = act.scenes.filter((s) => s !== dragId);
    const over = ev.target.closest("[data-scene]");
    let index = list.length;
    if (over && over.dataset.scene !== dragId) {
      const r = over.getBoundingClientRect();
      index = list.indexOf(over.dataset.scene) + (ev.clientX < r.left + r.width / 2 ? 0 : 1);
    }
    await saveActs(placeScene(getActs(), dragId, act.id, index));
    dragId = null;
    redraw();
  });
}

/* ---------------------------------------------------------------- menus */

export function menu(anchor, title, items, ev = null) {
  document.getElementById("mt-ctx")?.remove();
  const el = document.createElement("div");
  el.id = "mt-ctx";
  el.className = "mt-scene-menu";
  el.innerHTML = `<div class="mt-ctx-head">${esc(title)}</div>${items.map((it, i) => (it.sep ? `<div class="mt-ctx-sep"></div>` : `<button type="button" class="mt-ctx-item ${it.danger ? "mt-ctx-danger" : ""}" data-i="${i}" ${it.off ? "disabled" : ""}><i class="${it.icon}"></i><span>${esc(it.label)}</span></button>`)).join("")}`;
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  const m = el.getBoundingClientRect();
  const x = ev?.clientX ?? r.left, y = ev?.clientY ?? r.bottom + 4;
  el.style.left = `${Math.max(6, Math.min(x, window.innerWidth - m.width - 6))}px`;
  el.style.top = `${y + m.height > window.innerHeight - 6 ? Math.max(6, y - m.height) : y}px`;
  const close = () => {
    el.remove();
    document.removeEventListener("pointerdown", away, true);
    document.removeEventListener("keydown", key, true);
  };
  const away = (e) => { if (!el.contains(e.target)) close(); };
  const key = (e) => { if (e.key === "Escape") close(); };
  setTimeout(() => {
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
  });
  el.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-i]");
    if (!b || b.disabled) return;
    close();
    await items[Number(b.dataset.i)].run?.();
  });
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}

/** Right-click on a scene. */
export function openSceneMenu(anchor, id, redraw = () => {}, ev = null) {
  const p = getPresets().find((x) => x.id === id);
  if (!p) return;
  const acts = getActs();
  const here = acts.find((a) => a.scenes.includes(id));
  const card = sceneCard(p);
  menu(anchor, p.name, [
    { icon: "fa-solid fa-play", label: "Go there", run: () => goToScene(id) },
    { icon: "fa-solid fa-eye", label: "Preview it privately", run: () => chooseScene(id, { shiftKey: true }) },
    { sep: true },
    { icon: "fa-solid fa-floppy-disk", label: "Update it with the stage as it is now", run: async () => { if (await updateScene(id)) say(`updated "${p.name}".`); redraw(); } },
    { icon: "fa-solid fa-pen", label: "Rename", run: async () => { const n = await ask("Rename the scene", "Name", p.name); if (n) await editScene(id, { name: n }); redraw(); } },
    { icon: "fa-solid fa-clapperboard", label: card ? "Don't play its title card" : "Play its title card", run: async () => { await editScene(id, { card: !card }); redraw(); } },
    ...acts.filter((a) => a.id !== here?.id).map((a) => ({ icon: "fa-solid fa-folder-open", label: `Move to ${a.name}`, run: async () => { await saveActs(placeScene(getActs(), id, a.id)); redraw(); } })),
    { sep: true },
    { icon: "fa-solid fa-trash", label: "Delete this scene", danger: true, run: async () => { if (await sure("Delete the scene", `Delete "${p.name}" for good? The stage itself is not changed.`)) await deleteScene(id); redraw(); } }
  ], ev);
}

/** The Act's own menu. */
export function openActMenu(anchor, redraw = () => {}) {
  const { act } = getNow();
  if (!act) return;
  menu(anchor, act.name, [
    { icon: "fa-solid fa-pen", label: "Rename this Act", run: async () => { const n = await ask("Rename the Act", "Name", act.name); if (n) await saveActs(renameAct(getActs(), act.id, n)); redraw(); } },
    { icon: "fa-solid fa-folder-plus", label: "New Act…", run: async () => { await newAct(); redraw(); } },
    { sep: true },
    { icon: "fa-solid fa-trash", label: "Delete this Act (its scenes go to Unsorted)", danger: true, run: async () => {
      if (!(await sure("Delete the Act", `Delete the Act "${act.name}"? Its ${act.scenes.length} scene(s) are kept, in Unsorted.`))) return;
      await saveActs(deleteAct(getActs(), act.id, { makeId: randomId }));
      await setNow({ act: null });
      redraw();
    } }
  ]);
}

/** The scenes of the Act that is open, as a list that opens above (or below) `anchor`: the live bar's. */
export function openSceneList(anchor, { up = true } = {}) {
  document.getElementById("mt-scene-list")?.remove();
  const { act, scene } = getNow();
  const presets = getPresets();
  const scenes = (act?.scenes ?? []).map((id) => presets.find((p) => p.id === id)).filter(Boolean);
  const el = document.createElement("div");
  el.id = "mt-scene-list";
  el.className = "mt-scene-list";
  el.innerHTML = `<div class="mt-sl-head">${esc(act?.name ?? "No Act")}</div><div class="mt-sl-grid">${scenes.map((p) => chipHtml(p, { on: p.id === scene, small: true })).join("") || `<span class="mt-strip-empty">No scenes in this Act yet.</span>`}</div><div class="mt-sl-foot">Click to go there · Shift-click to preview privately · right-click for more</div>`;
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  const m = el.getBoundingClientRect();
  el.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - m.width - 6))}px`;
  el.style.top = `${up ? Math.max(6, r.top - m.height - 6) : r.bottom + 6}px`;
  const close = () => {
    el.remove();
    document.removeEventListener("pointerdown", away, true);
    document.removeEventListener("keydown", key, true);
  };
  const away = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target) && !document.getElementById("mt-ctx")?.contains(e.target)) close(); };
  const key = (e) => { if (e.key === "Escape") close(); };
  setTimeout(() => {
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
  });
  el.addEventListener("click", async (e) => {
    const chip = e.target.closest("[data-scene]");
    if (!chip) return;
    close();
    await chooseScene(chip.dataset.scene, e);
  });
  el.addEventListener("contextmenu", (e) => {
    const chip = e.target.closest("[data-scene]");
    if (!chip) return;
    e.preventDefault();
    openSceneMenu(chip, chip.dataset.scene, () => { close(); }, e);
  });
}
