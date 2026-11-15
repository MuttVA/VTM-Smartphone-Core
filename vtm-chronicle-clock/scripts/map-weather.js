// Chronicle Clock: the weather on the map. When the weather changes (on this clock, or the Weather app directly), FXMaster plays the matching preset on the active scene; when another scene
// is made active, it picks the weather up. A scene marked Indoors gets none. Only the preset this clock put there is ever stopped (remembered on the scene, flags["vtm-chronicle-clock"]
// .weatherFx), so effects set up by hand in FXMaster are left alone. Needs Gambit's FXMaster; done on one screen only (the active GM's).

import { weatherPlan } from "./clock-core.js";

const MODULE_ID = "vtm-chronicle-clock";
const WEATHER_MODULE_ID = "vtm-chronicle-phone-weather";

const fxm = () => (game.modules.get("fxmaster")?.active ? globalThis.FXMASTER?.api?.presets ?? null : null);
export const hasMapWeather = () => !!fxm();
const iAmTheGM = () => game.user.isGM && (game.users?.activeGM ? (game.users.activeGM.isSelf ?? game.users.activeGM.id === game.user.id) : true);
const weatherNow = () => {
  try {
    return game.modules.get(WEATHER_MODULE_ID)?.api?.getWeatherState?.()?.condition ?? "clear";
  } catch {
    return "clear";
  }
};
const mapOn = () => {
  try {
    return game.settings.get(MODULE_ID, "mapWeather") !== false;
  } catch {
    return true;
  }
};

export const isIndoors = (scene) => !!scene?.getFlag?.(MODULE_ID, "indoors");

let busy = Promise.resolve();

/** Bring a scene's weather effect up to date (the active scene when none is given). */
export function syncMapWeather(scene = game.scenes?.active) {
  busy = busy.then(() => sync(scene)).catch((err) => console.warn(`${MODULE_ID} | couldn't set the map's weather`, err));
  return busy;
}

async function sync(scene) {
  const api = fxm();
  if (!api || !scene || !iAmTheGM()) return;
  const current = scene.getFlag(MODULE_ID, "weatherFx") ?? null;
  const { stop, play } = weatherPlan({ conditionKey: weatherNow(), current, indoors: isIndoors(scene), on: mapOn() });
  if (!stop && !play) return;
  if (stop) await api.stop(stop, { scene });
  if (play) await api.play(play, { scene, silent: true });
  if (play) await scene.setFlag(MODULE_ID, "weatherFx", play);
  else await scene.unsetFlag(MODULE_ID, "weatherFx");
}

/** The GM's switch on the clock: is the active scene indoors (no weather)? */
export async function setIndoors(scene, on) {
  if (!scene || !game.user.isGM) return;
  if (on) await scene.setFlag(MODULE_ID, "indoors", true);
  else await scene.unsetFlag(MODULE_ID, "indoors");
  await syncMapWeather(scene);
}

export function registerMapWeather() {
  // the weather changed (the clock, the Weather app, a macro): the active scene follows
  Hooks.on("updateSetting", (setting) => {
    if (setting?.key === `${WEATHER_MODULE_ID}.weatherState` || setting?.key === `${MODULE_ID}.mapWeather`) syncMapWeather();
  });
  // another scene was made active: it picks the weather up
  Hooks.on("updateScene", (scene, changes) => {
    if (changes?.active === true) syncMapWeather(scene);
  });
  // and once now, in case the weather changed while the world was closed
  setTimeout(() => syncMapWeather(), 1500);
}
