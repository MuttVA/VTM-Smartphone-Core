// Bringing in what the Slate Scenes and Slate Scene Defaults modules had saved: your scene settings, and the settings every new scene was given. Those modules are gone; what they saved is
// still in the world. No Foundry in the pure parts (see tools/scenes/migrate-test.mjs).

import { SID } from "./ids.js";
import { normalizeConfig } from "./settings-core.js";

/** What Scene Defaults had set (its saved choices), as rows for these settings: only the ones this Foundry has. */
export function fromSceneDefaults(old, descriptors) {
  const rows = {};
  for (const [path, r] of Object.entries(old?.rows ?? {})) {
    if (!r || r.on !== true) continue;
    // a few settings changed their place or their kind in Foundry 14
    const alias = path === "fog.exploration" ? "fog.mode" : path === "backgroundColor" && !descriptors.some(x => x.scope === "scene" && x.path === "backgroundColor") ? "background.color" : path;
    const d = descriptors.find(x => x.scope === "scene" && x.path === alias);
    if (!d) continue;
    rows[d.key] = { on: true, value: path === "fog.exploration" ? (r.value === false || r.value === "false" ? 0 : 1) : r.value };
  }
  return rows;
}

/**
 * The config with Scene Defaults' choices added to it: its rows where this config has no row of its own, its folder (if the config has none), and its two switches (which kinds of scene it
 * gave them to) when it had anything switched on. Nothing already set here is overwritten. Returns { config, brought } (how many settings came in).
 */
export function mergeOldDefaults(config, old, descriptors) {
  const cfg = normalizeConfig(config);
  const rows = fromSceneDefaults(old, descriptors);
  let brought = 0;
  for (const [key, row] of Object.entries(rows)) {
    if (cfg.rows[key]?.on) continue;
    cfg.rows[key] = row;
    brought++;
  }
  const folder = old?.rows?.folder;
  if (folder?.on === true && folder.value && !cfg.place.folder) {
    cfg.place = { mode: "chosen", folder: String(folder.value) };
    brought++;
  }
  if (brought) cfg.apply = { created: old.applyNew !== false, imported: old.applyImported !== false };
  return { config: cfg, brought };
}

/** A setting another (now removed) module saved in the world, straight from the world's settings: "slate-scenes.config". undefined if it was never saved. */
export function readOldSetting(key, storage = globalThis.game?.settings?.storage) {
  try {
    let value = storage?.get("world")?.getSetting(key)?.value;
    if (typeof value === "string") {
      try { value = JSON.parse(value); } catch (err) { /* a plain string */ }
    }
    return value ?? undefined;
  } catch (err) {
    return undefined;
  }
}

const objectOrNull = v => (v && typeof v === "object" && !Array.isArray(v) ? v : null);

/** Scene Defaults' saved config (works with that module gone), or null. */
export const readOldDefaults = storage => objectOrNull(readOldSetting("slate-scene-defaults.config", storage));

/** Slate Scenes' saved scene settings (works with that module gone), or null. */
export const readOldScenes = storage => objectOrNull(readOldSetting("slate-scenes.config", storage));

/**
 * Once, as the GM: bring in what Slate Scenes and Scene Defaults saved. Slate Scenes' scene settings come first (when nothing is set here yet), then Scene Defaults' on top of them where they
 * add something. Returns how many settings came in (a folder counts as one).
 */
export async function migrateSceneDefaults(descriptors, { get = (...a) => game.settings.get(...a), set = (...a) => game.settings.set(...a), defaults = readOldDefaults(), scenes = readOldScenes() } = {}) {
  if (get(SID, "sceneMigrated")) return 0;
  let brought = 0;
  let changed = false;
  let config = normalizeConfig(get(SID, "sceneConfig"));
  const nothingHere = !Object.keys(config.rows).length && !config.advanced && !config.advancedLevel && !config.place.folder;
  if (scenes && nothingHere) {
    const old = normalizeConfig(scenes);
    brought += Object.values(old.rows).filter(r => r.on).length;
    config = { ...old, apply: config.apply };
    changed = true;
  }
  if (defaults) {
    const merged = mergeOldDefaults(config, defaults, descriptors);
    brought += merged.brought;
    if (merged.brought) changed = true;
    config = merged.config;
  }
  if (changed) await set(SID, "sceneConfig", config);
  await set(SID, "sceneMigrated", true);
  return brought;
}
