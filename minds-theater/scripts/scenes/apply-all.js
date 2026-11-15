// Giving the scene settings to every scene that is created in Foundry, not only the ones added from the Theater's Scenes tab (this is what Slate Scene Defaults used to do). Whether it
// happens is two switches on the Scene settings page: scenes that are new (ones you make, and ones other modules make), and scenes imported from a compendium or duplicated.

import { SID } from "./ids.js";
import { buildUpdate, normalizeConfig, merge } from "./settings-core.js";
import { describeAll } from "./schema.js";

/**
 * What a scene being created is given: { scene, level, folder } (empty parts when nothing applies), or null if the switch for its kind is off. `imported`: it came from a compendium or is
 * a duplicate. `hasFolder`: it arrives in a folder already (that is left alone). No Foundry in here (see tools/scenes/apply-all-test.mjs).
 */
export function creationUpdate(config, descriptors, { imported = false, hasFolder = false } = {}) {
  const cfg = normalizeConfig(config);
  if (!(imported ? cfg.apply.imported : cfg.apply.created)) return null;
  const built = buildUpdate(cfg, descriptors);
  const folder = !hasFolder && cfg.place.mode === "chosen" && cfg.place.folder ? cfg.place.folder : "";
  return { scene: built.scene, level: built.level, folder };
}

const isEmpty = o => !o || !Object.keys(o).length;

function onPreCreate(scene, data, options, userId) {
  // only the GM's own client applies them, and not to the scenes the Scenes tab adds (they were given the settings already)
  if (userId !== game.user.id || !game.user.isGM || options?.mtScenes) return;
  try {
    const imported = !!(scene._stats?.compendiumSource || scene._stats?.duplicateSource || data?._stats?.compendiumSource || data?._stats?.duplicateSource);
    const u = creationUpdate(game.settings.get(SID, "sceneConfig"), describeAll(), { imported, hasFolder: !!(scene.folder ?? data?.folder) });
    if (!u) return;
    const update = { ...u.scene };
    if (u.folder && game.folders.get(u.folder)?.type === "Scene") update.folder = u.folder;
    if (!isEmpty(update)) scene.updateSource(update);
    if (!isEmpty(u.level)) {
      const levels = scene.toObject().levels;
      if (Array.isArray(levels) && levels.length) scene.updateSource({ levels: levels.map(l => merge(l, u.level)) });
    }
  } catch (err) {
    console.warn(`${SID} | couldn't give the scene settings to "${scene?.name}"`, err);
  }
}

export function registerApplyAll() {
  Hooks.on("preCreateScene", onPreCreate);
}
