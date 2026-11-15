// The scene settings as this Foundry has them: read from its own Scene and Level schemas (see settings-core.js for what is done with them), with the lists a setting chooses from
// (weather, grid styles, playlists, journals) filled in from this game.

import { describe } from "./settings-core.js";

const say = s => game.i18n.localize(String(s));
const labelled = obj => Object.entries(obj ?? {}).map(([k, v]) => [k, say(v?.label ?? v?.name ?? k)]);

/** The choices of the settings that choose from something this game has; null for any other (the field's own choices are used if it has some). */
export function choicesFor(path) {
  switch (path) {
    case "weather": return [["", "None"], ...labelled(CONFIG.weatherEffects)];
    case "grid.style": return labelled(CONFIG.Canvas?.gridStyles);
    case "playlist": return [["", "(none)"], ...game.playlists.map(p => [p.id, p.name])];
    case "journal": return [["", "(none)"], ...game.journal.map(j => [j.id, j.name])];
    default: return null;
  }
}

/** Every setting this Foundry has for a scene and for its levels (there are none in Foundry 13): see describe(). */
export function describeAll() {
  const scene = foundry.documents.BaseScene;
  const level = foundry.documents.BaseLevel;
  return [
    ...describe(scene.schema.fields, { scope: "scene", localize: say, choicesFor }),
    ...(level ? describe(level.schema.fields, { scope: "level", localize: say }) : [])
  ];
}
