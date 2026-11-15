// The "Scene settings" page: ALL of Foundry's scene settings, in groups, each with a tick (give it to every scene that is added) and its value. Whatever is ticked here is what "Give them my
// scene settings" gives. Changes are saved as they are made.

import { GROUP_ORDER, normalizeConfig, countOn, parseAdvanced, readSettings } from "../settings-core.js";
import { describeAll } from "../schema.js";
import { SID } from "../ids.js";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** One setting's control, showing the value saved for it, or what a new scene has when nothing is saved. */
export function controlHtml(d, row) {
  const v = row ? row.value : d.initial;
  const attrs = `data-val="${esc(d.key)}" aria-label="${esc(d.label)}"`;
  switch (d.type) {
    case "bool": return `<select ${attrs}><option value="true" ${v === true || v === "true" ? "selected" : ""}>On</option><option value="false" ${v === true || v === "true" ? "" : "selected"}>Off</option></select>`;
    case "number": return `<input type="number" ${attrs} ${d.min != null ? `min="${d.min}"` : ""} ${d.max != null ? `max="${d.max}"` : ""} step="${d.step ?? "any"}" value="${esc(v ?? "")}">`;
    case "color": return `<input type="color" ${attrs} value="${/^#[0-9a-f]{6}$/i.test(v ?? "") ? esc(v) : "#000000"}">`;
    case "select": return `<select ${attrs}>${d.choices.map(([val, label]) => `<option value="${esc(val)}" ${String(val) === String(v ?? "") ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
    default: return `<input type="text" ${attrs} value="${esc(v ?? "")}">`;
  }
}

function rowHtml(d, row) {
  return `<div class="sc-row ${row?.on ? "is-on" : ""}" data-row="${esc(d.key)}" data-search="${esc(`${d.label} ${d.path} ${d.group}`.toLowerCase())}">
    <label class="sc-on"><input type="checkbox" data-on="${esc(d.key)}" ${row?.on ? "checked" : ""}> <span>${esc(d.label)}</span></label>
    <span class="sc-control">${controlHtml(d, row)}</span>
    <code class="sc-path">${esc(d.path)}</code>
  </div>`;
}

/** The page's groups of settings. */
export function groupsHtml(config, descriptors) {
  const by = new Map();
  for (const d of descriptors) (by.get(d.group) ?? by.set(d.group, []).get(d.group)).push(d);
  const order = [...GROUP_ORDER.filter(g => by.has(g)), ...[...by.keys()].filter(g => !GROUP_ORDER.includes(g))];
  return order.map((title, i) => {
    const rows = by.get(title);
    const on = rows.filter(d => config.rows[d.key]?.on).length;
    return `<details class="sc-group" data-group="${esc(title)}" ${i < 3 ? "open" : ""}><summary><span>${esc(title)}</span><small>${rows.length} ${rows.length === 1 ? "setting" : "settings"}${on ? ` · ${on} on` : ""}</small></summary>${rows.map(d => rowHtml(d, config.rows[d.key])).join("")}</details>`;
  }).join("");
}

/** Where they go: nowhere, one folder, or a folder named after each scene. */
export function placeHtml(config, folders) {
  const p = config.place;
  const opts = [["", "(no folder)"], ...folders.map(f => [f.id, f.name])];
  return `<fieldset class="sc-place"><legend>Where added scenes go</legend>
    <label><input type="radio" name="sc-place" value="chosen" ${p.mode === "chosen" ? "checked" : ""}> In one folder</label>
    <label><input type="radio" name="sc-place" value="perScene" ${p.mode === "perScene" ? "checked" : ""}> In a folder named after each scene (made for you, inside the folder below if you choose one)</label>
    <label><input type="radio" name="sc-place" value="none" ${p.mode === "none" ? "checked" : ""}> Not in a folder</label>
    <label class="sc-folder">Folder <select data-folder>${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === p.folder ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
  </fieldset>`;
}

/** Whether the settings are also given to scenes that are not added from here: new ones, and imported or duplicated ones. */
export function applyHtml(config) {
  return `<fieldset class="sc-place sc-apply"><legend>Every scene created in Foundry</legend>
    <p class="sc-hint">The settings you tick below are given to the scenes you add here. These switches give them to <b>every</b> scene Foundry creates as well.</p>
    <label><input type="checkbox" data-apply="created" ${config.apply.created ? "checked" : ""}> New scenes: ones you make, and ones other modules make (the Bestiary...)</label>
    <label><input type="checkbox" data-apply="imported" ${config.apply.imported ? "checked" : ""}> Scenes imported from a compendium, and duplicates</label>
  </fieldset>`;
}

/** The whole page. `scenes`: the scenes in the world, to copy settings from; `folders`: the scene folders. */
export function settingsHtml({ config, descriptors, scenes = [], folders = [], saved = "" }) {
  const n = countOn(config, descriptors);
  return `<div class="sc-settings">
    <p class="sc-lead">Tick a setting to give it to every scene you add, and choose its value. Nothing is changed unless it is ticked. These are all of Foundry's own scene settings (${descriptors.length}); ones that belong to one map (its size, picture and what is placed on it) are not here.</p>
    <div class="sc-bar">
      <span class="sc-summary"><b data-n>${n}</b> ${n === 1 ? "setting" : "settings"} on</span>
      <input class="sc-input" type="search" data-find placeholder="Find a setting: grid, fog, darkness…" aria-label="Find a setting" autocomplete="off">
      <span class="sc-saved" data-saved role="status" aria-live="polite">${esc(saved)}</span>
    </div>
    <div class="sc-copy">
      <select data-copy-from aria-label="Copy the settings of a scene"><option value="">Copy the settings of a scene…</option>${scenes.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select>
      <button type="button" class="sc-btn small" data-copy>Copy and tick them all</button>
      <button type="button" class="sc-btn small ghost" data-untick>Untick everything</button>
    </div>
    ${placeHtml(config, folders)}
    ${applyHtml(config)}
    <div class="sc-groups">${groupsHtml(config, descriptors)}</div>
    <fieldset class="sc-adv"><legend>Anything else</legend>
      <p class="sc-hint">JSON of fields, applied last. Dotted names work: <code>{ "flags.levels.backgroundElevation": 0, "initial.scale": 0.5 }</code></p>
      <label>For the scene <textarea data-adv="advanced" rows="3" spellcheck="false">${esc(config.advanced)}</textarea></label>
      <label>For each of its levels (Foundry 14) <textarea data-adv="advancedLevel" rows="2" spellcheck="false">${esc(config.advancedLevel)}</textarea></label>
      <p class="sc-bad" data-adv-error></p>
    </fieldset>
  </div>`;
}

/** Wire the page. */
export function mountSettings(el) {
  const descriptors = describeAll();
  let config = normalizeConfig(game.settings.get(SID, "sceneConfig"));
  let timer = null;
  const saved = () => el.querySelector("[data-saved]");

  const draw = (message = "") => {
    const scenes = [...game.scenes].sort((a, b) => a.name.localeCompare(b.name));
    const folders = game.folders.filter(f => f.type === "Scene").sort((a, b) => a.name.localeCompare(b.name));
    const find = el.querySelector("[data-find]")?.value ?? "";
    el.innerHTML = settingsHtml({ config, descriptors, scenes, folders, saved: message });
    if (find) { el.querySelector("[data-find]").value = find; filter(find); }
    wire();
  };

  const save = () => {
    clearTimeout(timer);
    const s = saved();
    if (s) s.textContent = "Saving…";
    timer = setTimeout(async () => {
      try {
        await game.settings.set(SID, "sceneConfig", normalizeConfig(config));
        const t = saved();
        if (t) t.textContent = "Saved";
      } catch (err) {
        const t = saved();
        if (t) t.textContent = `Couldn't save: ${err.message}`;
      }
    }, 350);
    const count = el.querySelector("[data-n]");
    if (count) count.textContent = String(countOn(config, descriptors));
  };

  const row = key => (config.rows[key] ??= { on: false, value: descriptors.find(d => d.key === key)?.initial });
  const filter = text => {
    const words = String(text).toLowerCase().split(/\s+/).filter(Boolean);
    el.querySelectorAll(".sc-row").forEach(r => { r.hidden = !words.every(w => r.dataset.search.includes(w)); });
    el.querySelectorAll(".sc-group").forEach(g => {
      const any = [...g.querySelectorAll(".sc-row")].some(r => !r.hidden);
      g.hidden = !any;
      if (words.length && any) g.open = true;
    });
  };

  const wire = () => {
    el.querySelector("[data-find]").addEventListener("input", e => filter(e.target.value));
    el.querySelectorAll("[data-on]").forEach(b => b.addEventListener("change", () => {
      row(b.dataset.on).on = b.checked;
      b.closest(".sc-row").classList.toggle("is-on", b.checked);
      save();
    }));
    // changing a value ticks the setting: choosing a value means you want it
    el.querySelectorAll("[data-val]").forEach(c => c.addEventListener("change", () => {
      const key = c.dataset.val;
      const r = row(key);
      const d = descriptors.find(x => x.key === key);
      r.value = d.type === "bool" ? c.value === "true" : c.value;
      r.on = true;
      const box = el.querySelector(`[data-on="${CSS.escape(key)}"]`);
      if (box) box.checked = true;
      c.closest(".sc-row").classList.add("is-on");
      save();
    }));
    el.querySelectorAll('input[name="sc-place"]').forEach(r => r.addEventListener("change", () => { config.place.mode = r.value; save(); }));
    el.querySelector("[data-folder]").addEventListener("change", e => { config.place.folder = e.target.value; save(); });
    el.querySelectorAll("[data-adv]").forEach(t => t.addEventListener("input", () => {
      config[t.dataset.adv] = t.value;
      const bad = parseAdvanced(t.value);
      el.querySelector("[data-adv-error]").textContent = bad.ok ? "" : bad.error;
      if (bad.ok) save();
    }));
    el.querySelector("[data-copy]").addEventListener("click", () => {
      const scene = game.scenes.get(el.querySelector("[data-copy-from]").value);
      if (!scene) return ui.notifications.warn("Choose a scene to copy from first.");
      Object.assign(config.rows, readSettings(scene.toObject(), descriptors, foundry.utils.getProperty));
      save();
      draw(`Copied ${scene.name}'s settings. Untick any you don't want.`);
    });
    el.querySelector("[data-untick]").addEventListener("click", () => {
      for (const r of Object.values(config.rows)) r.on = false;
      save();
      draw("Everything is unticked.");
    });
    el.querySelectorAll("[data-apply]").forEach(b => b.addEventListener("change", () => { config.apply[b.dataset.apply] = b.checked; save(); }));
  };

  draw();
}
