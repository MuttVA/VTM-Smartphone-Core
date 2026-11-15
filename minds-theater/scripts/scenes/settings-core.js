// The scene settings: ALL of them, found from Foundry's own Scene (and Level) schema rather than from a list kept here, so a setting that Foundry has is in the menu and one it has
// dropped is not (Foundry 14 changed several: fog exploration became a fog mode, and a scene's picture moved onto its level). No Foundry in this file: it is given the schema's
// fields (see tools/settings-core-test.mjs, which runs it against Foundry's real 13 and 14 schemas).

/** What each kind of schema field is as a control. Kinds not named here (arrays, embedded collections, flags...) are not settings you tick; "Anything else" takes those as JSON. */
const KINDS = {
  BooleanField: "bool", NumberField: "number", AlphaField: "number", AngleField: "number", HueField: "number",
  StringField: "text", ColorField: "color", FilePathField: "path", DocumentIdField: "id", ForeignDocumentField: "id"
};

/**
 * Settings that belong to one map, not to all of them, or that are handled elsewhere: its name, size, picture, where it starts, the things placed on it, who owns it.
 * `Scene` and `Level` are the two documents a scene is made of (Foundry 14's levels carry the picture and its tint; Foundry 13 has none).
 */
export const SKIP = {
  scene: new Set(["_id", "name", "active", "thumb", "width", "height", "grid.size", "initial.x", "initial.y", "initialLevel", "shiftX", "shiftY", "navOrder", "sort", "ownership", "flags", "_stats",
    "folder", "playlistSound", "journalEntryPage", "background.src", "foreground", "fog.overlay", "foregroundElevation", "levels"]),
  level: new Set(["_id", "name", "sort", "flags", "background.src", "foreground.src", "fog.src", "visibility.levels", "elevation.bottom", "elevation.top"])
};

/** The title of the group a setting is shown under. */
export function groupOf(scope, path) {
  const top = path.split(".")[0];
  if (scope === "level") return "Each level's picture";
  return ({
    navigation: "Where it shows", navName: "Where it shows", padding: "View", initial: "View", grid: "Grid", tokenVision: "Vision and fog", fog: "Vision and fog",
    environment: "Light and darkness", transition: "Transition", weather: "Weather and sound", playlist: "Weather and sound", journal: "Weather and sound"
  })[top] ?? "Other";
}

/** The order the groups are shown in. */
export const GROUP_ORDER = ["Where it shows", "View", "Grid", "Vision and fog", "Light and darkness", "Weather and sound", "Transition", "Each level's picture", "Other"];

/** Plain words for the settings people look for; any other is its own name spaced out. */
const LABELS = {
  navigation: "Show it in the scene navigation bar", navName: "Name in the navigation bar", padding: "Padding around the map", "initial.scale": "Starting zoom",
  "grid.type": "Grid type", "grid.style": "Grid style", "grid.thickness": "Grid line thickness", "grid.color": "Grid colour", "grid.alpha": "Grid opacity",
  "grid.distance": "Distance across one square", "grid.units": "Distance units",
  tokenVision: "Token vision", "fog.exploration": "Fog of war exploration", "fog.mode": "Fog of war", "fog.reset": "Fog reset", "fog.colors.explored": "Explored fog colour", "fog.colors.unexplored": "Unexplored fog colour",
  backgroundColor: "Background colour", "background.color": "Background colour", "background.tint": "Picture tint", "background.alphaThreshold": "Picture transparency threshold",
  "foreground.tint": "Foreground tint", "foreground.alphaThreshold": "Foreground transparency threshold",
  "environment.darknessLevel": "Darkness level", "environment.darknessLock": "Lock the darkness level", "environment.cycle": "Darkness follows the time of day",
  "environment.globalLight.enabled": "Global illumination", "environment.globalLight.bright": "Global illumination makes everything bright", "environment.globalLight.alpha": "Global illumination strength",
  "environment.globalLight.color": "Global illumination colour", "environment.globalLight.coloration": "Global illumination coloration", "environment.globalLight.luminosity": "Global illumination luminosity",
  "environment.globalLight.saturation": "Global illumination saturation", "environment.globalLight.contrast": "Global illumination contrast", "environment.globalLight.shadows": "Global illumination shadows",
  "environment.globalLight.darkness.min": "Global illumination works from darkness", "environment.globalLight.darkness.max": "Global illumination works up to darkness",
  "environment.base.hue": "Daylight hue", "environment.base.intensity": "Daylight tint strength", "environment.base.luminosity": "Daylight luminosity", "environment.base.saturation": "Daylight saturation", "environment.base.shadows": "Daylight shadows",
  "environment.dark.hue": "Darkness hue", "environment.dark.intensity": "Darkness tint strength", "environment.dark.luminosity": "Darkness luminosity", "environment.dark.saturation": "Darkness saturation", "environment.dark.shadows": "Darkness shadows",
  "transition.type": "Transition into the scene", "transition.duration": "Transition length (ms)", "transition.activeOnly": "Only when it is the active scene",
  weather: "Weather effect", playlist: "Playlist", journal: "Journal entry", "textures.fit": "How the picture fits"
};

/** Plain words for choices that Foundry's field gives as bare numbers. */
const CHOICE_WORDS = {
  "grid.type": { 0: "Gridless", 1: "Square", 2: "Hex, rows, odd rows pushed right", 3: "Hex, rows, even rows pushed right", 4: "Hex, columns, odd columns pushed down", 5: "Hex, columns, even columns pushed down" },
  "fog.mode": { 0: "Off", 1: "On, each player has their own", 2: "On, shared by all players" }
};

const words = s => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[._]/g, " ").trim().replace(/^./, c => c.toUpperCase());
export const labelOf = path => LABELS[path] ?? words(path.split(".").slice(-2).join(" "));

const kindOf = field => field?.constructor?.name ?? "";

/** What a new scene has for this setting, for the control to show before it is ticked (undefined if it is not a plain value). */
function initialOf(field) {
  try {
    const i = typeof field.initial === "function" ? field.initial() : field.initial;
    return i === undefined || (typeof i === "object" && i !== null) ? undefined : i;
  } catch (err) {
    return undefined;
  }
}

/** A field's choices as [[value, label]], whether Foundry gives them as an object, an array or a function. [] if it has none. */
function choicesOf(field, localize) {
  let c = field?.choices;
  try { if (typeof c === "function") c = c(); } catch (err) { c = null; }
  if (!c) return [];
  const say = v => localize(String(v?.label ?? v));
  if (Array.isArray(c)) return c.map(v => [v, say(v)]);
  return Object.entries(c).map(([k, v]) => [field.constructor.name === "NumberField" && k !== "" && Number.isFinite(Number(k)) ? Number(k) : k, say(v)]);
}

/**
 * The settings in a set of schema fields, in the order Foundry has them: [{ key, scope, path, label, group, type, min, max, step, nullable, choices }]. `fields` is a SchemaField's
 * `fields`; `scope` is "scene" or "level"; `localize` turns a label into words (Foundry's i18n; the identity if not given).
 */
export function describe(fields, { scope = "scene", localize = s => s, choicesFor = () => null } = {}) {
  const out = [];
  const skip = SKIP[scope] ?? new Set();
  const walk = (fs, prefix) => {
    for (const [name, field] of Object.entries(fs ?? {})) {
      const path = prefix + name;
      if (skip.has(path) || skip.has(path.split(".")[0] + ".*")) continue;
      const kind = kindOf(field);
      if (kind === "SchemaField") { walk(field.fields, `${path}.`); continue; }
      const type = KINDS[kind];
      if (!type) continue;
      const base = { key: `${scope}:${path}`, scope, path, label: labelOf(path), group: groupOf(scope, path), nullable: !!field.nullable, initial: initialOf(field) };
      const extra = choicesFor(path);
      const named = CHOICE_WORDS[path];
      // a choice whose label is just its own value ("fill", 3) is given words
      const choices = (extra ?? choicesOf(field, localize)).map(([v, label]) => [v, named?.[v] ?? (typeof v === "string" && label === v && v ? words(v) : label)]);
      if (type === "bool") { out.push({ ...base, type }); continue; }
      if (choices.length && (type === "number" || type === "text")) { out.push({ ...base, type: "select", number: type === "number", choices }); continue; }
      if (extra && type === "id") { out.push({ ...base, type: "select", choices: extra }); continue; }
      if (type === "number") {
        const min = Number.isFinite(field.min) ? field.min : undefined;
        const max = Number.isFinite(field.max) ? field.max : undefined;
        const range = min != null && max != null ? max - min : Infinity;
        // a step that Foundry's own field has is one it rounds to; any other is only a guide for the control
        const own = Number.isFinite(field.step) && field.step > 0 ? field.step : undefined;
        out.push({ ...base, type, min, max, step: own ?? (field.integer || kind === "AngleField" ? 1 : range <= 2 ? (kind === "HueField" ? 0.01 : 0.05) : "any"), snap: own, integer: !!field.integer });
        continue;
      }
      if (type === "id" || type === "path") continue; // a document or a file belongs to one map: not a setting to give to all of them
      out.push({ ...base, type });
    }
  };
  walk(fields, "");
  return out;
}

export const DEFAULT_CONFIG = () => ({ rows: {}, advanced: "", advancedLevel: "", place: { mode: "chosen", folder: "" }, apply: { created: false, imported: false } });

/** A saved config, made safe: whatever comes in, what comes out is usable. Rows for settings this Foundry does not have are kept (they are ignored, and come back if it does). */
export function normalizeConfig(raw) {
  const out = DEFAULT_CONFIG();
  if (!raw || typeof raw !== "object") return out;
  out.advanced = typeof raw.advanced === "string" ? raw.advanced : "";
  out.advancedLevel = typeof raw.advancedLevel === "string" ? raw.advancedLevel : "";
  const mode = raw.place?.mode;
  out.place = { mode: ["chosen", "perScene", "none"].includes(mode) ? mode : "chosen", folder: typeof raw.place?.folder === "string" ? raw.place.folder : "" };
  // whether the settings are also given to every scene created in Foundry (new ones, and imported or duplicated ones), not only the ones added from the Scenes tab
  out.apply = { created: raw.apply?.created === true, imported: raw.apply?.imported === true };
  for (const [key, r] of Object.entries(raw.rows ?? {})) {
    if (/^(scene|level):[\w.]+$/.test(key) && r && typeof r === "object" && "value" in r) out.rows[key] = { on: r.on === true, value: r.value };
  }
  return out;
}

/** One setting's value made the right kind for it, or undefined if it can't be. */
export function coerce(d, value) {
  switch (d.type) {
    case "bool": return value === true || value === "true" || value === "on";
    case "number": {
      if (value === "" || value == null) return d.nullable ? null : undefined;
      let n = Number(value);
      if (!Number.isFinite(n)) return undefined;
      if (d.integer) n = Math.round(n);
      if (d.snap) n = Number((Math.round(n / d.snap) * d.snap).toFixed(8)); // as Foundry's own field rounds it
      return Math.min(d.max ?? Infinity, Math.max(d.min ?? -Infinity, n));
    }
    case "color": {
      const s = String(value ?? "").trim();
      return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : undefined;
    }
    case "select": {
      const hit = d.choices.find(([v]) => String(v) === String(value));
      if (!hit) return undefined;
      return hit[0] === "" && d.nullable ? null : hit[0]; // "(none)" in a list of documents is no document at all
    }
    case "text": {
      if (value == null) return undefined;
      const s = String(value).trim();
      return s === "" && d.nullable ? null : s;
    }
    default: return undefined;
  }
}

/** { "a.b": 1 } as { a: { b: 1 } }. */
export function expand(flat) {
  const out = {};
  for (const [key, value] of Object.entries(flat)) {
    const parts = key.split(".");
    let node = out;
    parts.slice(0, -1).forEach(p => { node = typeof node[p] === "object" && node[p] !== null ? node[p] : (node[p] = {}); });
    const last = parts.at(-1);
    node[last] = value && typeof value === "object" && !Array.isArray(value) && node[last] && typeof node[last] === "object" ? merge(node[last], value) : value;
  }
  return out;
}

/** Deep merge: b onto a, neither changed. Arrays and plain values in b replace. */
export function merge(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b ?? {})) out[k] = v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object" && !Array.isArray(out[k]) ? merge(out[k], v) : v;
  return out;
}

/** The "anything else" box (JSON of fields, dotted names allowed): { ok, value } or { ok: false, error }. */
export function parseAdvanced(text) {
  const t = String(text ?? "").trim();
  if (!t) return { ok: true, value: {} };
  try {
    const v = JSON.parse(t);
    if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, error: 'It must be a JSON object, like { "flags.levels.backgroundElevation": 0 }.' };
    return { ok: true, value: v };
  } catch (err) {
    return { ok: false, error: "That isn't valid JSON: " + err.message };
  }
}

/**
 * What to give a scene being added: { scene, level }, each a nested object of what the ticked settings say (and the "anything else" box, applied last). `descriptors` is every setting
 * this Foundry has (scene and level together). Empty objects when nothing is ticked.
 */
export function buildUpdate(config, descriptors) {
  const cfg = normalizeConfig(config);
  const flat = { scene: {}, level: {} };
  for (const d of descriptors) {
    const row = cfg.rows[d.key];
    if (!row?.on) continue;
    const v = coerce(d, row.value);
    if (v !== undefined) flat[d.scope][d.path] = v;
  }
  const adv = parseAdvanced(cfg.advanced);
  const advLevel = parseAdvanced(cfg.advancedLevel);
  return {
    scene: adv.ok ? merge(expand(flat.scene), expand(adv.value)) : expand(flat.scene),
    level: advLevel.ok ? merge(expand(flat.level), expand(advLevel.value)) : expand(flat.level)
  };
}

const isEmpty = o => !o || !Object.keys(o).length;

/** How many settings are switched on (the "anything else" boxes count as one each that has something in them), for the summary. */
export function countOn(config, descriptors) {
  const cfg = normalizeConfig(config);
  const keys = new Set(descriptors.map(d => d.key));
  const adv = parseAdvanced(cfg.advanced);
  const advLevel = parseAdvanced(cfg.advancedLevel);
  return Object.entries(cfg.rows).filter(([k, r]) => r.on && keys.has(k) && coerce(descriptors.find(d => d.key === k), r.value) !== undefined).length + (adv.ok && !isEmpty(adv.value) ? 1 : 0) + (advLevel.ok && !isEmpty(advLevel.value) ? 1 : 0);
}

/**
 * A scene's data (from a compendium) made ready to add to the world: the ticked settings given to it (and, in Foundry 14, to each of its levels), and where it goes. `folder`: an id,
 * "" for no folder, or undefined to leave it as it is. A copy is returned; `data` is not changed.
 */
export function prepareScene(data, { update = {}, levelUpdate = {}, folder } = {}) {
  let out = merge({}, data);
  if (!isEmpty(update)) out = merge(out, update);
  if (!isEmpty(levelUpdate) && Array.isArray(out.levels)) out.levels = out.levels.map(l => (l && typeof l === "object" ? merge(l, levelUpdate) : l));
  if (folder !== undefined) out.folder = folder || null;
  return out;
}

/** The "which settings does this scene have" for "Copy the settings of a scene": every setting in `descriptors` as the scene has it, ticked: { rows } to merge into the config. */
export function readSettings(sceneData, descriptors, get) {
  const rows = {};
  for (const d of descriptors) {
    let v;
    if (d.scope === "scene") v = get(sceneData, d.path);
    else {
      const level = Array.isArray(sceneData?.levels) ? sceneData.levels[0] : null;
      v = level ? get(level, d.path) : undefined;
    }
    if (v !== undefined) rows[d.key] = { on: true, value: v };
  }
  return rows;
}
