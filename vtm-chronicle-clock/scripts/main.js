import { MODULE_ID, refreshClock } from "./clock.js";
import { registerMapWeather, syncMapWeather } from "./map-weather.js";

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "showPlayers", {
    name: "Players see the clock",
    hint: "Players see the same clock (the time, the date and the weather), view-only. Off: only you see it.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => refreshClock()
  });
  game.settings.register(MODULE_ID, "mapWeather", {
    name: "Weather on the map",
    hint: "When the weather changes, FXMaster plays the matching effect on the active scene (rain, thunderstorm, dust storm...), and a scene made active picks it up. Mark a scene Indoors on the clock to keep it dry. Needs Gambit's FXMaster. Only the weather the clock put there is ever removed.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => refreshClock()
  });
  // where it stands and whether it is locked, on this computer
  game.settings.register(MODULE_ID, "position", { scope: "client", config: false, type: Object, default: {} });
});

Hooks.once("ready", () => {
  refreshClock();
  registerMapWeather();
  // the chronicle Calendar has no live "tick" event of its own — it only writes its world setting on explicit changes (start/pause/advance/set), so this catches up on those and polls
  // gently while it runs on its own between them, the same approach Mind's Theater's calendar bridge uses.
  Hooks.on("updateSetting", (setting) => {
    if (setting?.key === "vtm-chronicle-phone-calendar.chronicleTime" || setting?.key === "vtm-chronicle-phone-weather.weatherState") refreshClock();
  });
  setTimeout(() => refreshClock(), 500);
  setInterval(() => refreshClock(), 30000);
  // the active scene changed, or its Indoors switch: the clock shows it
  Hooks.on("updateScene", (scene, changes) => {
    if (changes?.active !== undefined || changes?.flags?.[MODULE_ID]) refreshClock();
  });
  game.modules.get(MODULE_ID).api = { refresh: refreshClock, syncMapWeather };
});
