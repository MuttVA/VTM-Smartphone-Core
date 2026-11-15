// What the panel's scene strip and the live bar both do: load a saved scene, step through an Act, save the stage into an Act, and keep the time of day on the chronicle Calendar's
// clock. The rules are acts.js and calendar-link.js; this is the part that needs Foundry.

import { MODULE_ID, getState, getLiveState, getPresets, savePresets, commit, commitLive, isPreview, startPreview, randomId, lightFromPreset, pruneGroups } from "./state.js";
import { normalizeActs, migrateActs, actOf, stepInAct, sceneCard as cardRule, matchCast, placeScene, dropScene, sceneFromStage, castFor, withPeople } from "./acts.js";

/** Title cards on a change of scene, the strip's toggle (world setting "actTitleCards", off by default). */
export const titleCardsOn = () => !!game.settings.get(MODULE_ID, "actTitleCards");
export const setTitleCards = (on) => game.settings.set(MODULE_ID, "actTitleCards", !!on);
/** Does this saved scene play its title card when gone to (its own switch, else the toggle)? */
export const sceneCard = (p) => cardRule(p, titleCardsOn());
/** Scenes remember who was on the stage when you leave them (world setting "scenesRememberPeople", on by default). */
const remembers = () => game.settings.get(MODULE_ID, "scenesRememberPeople") !== false;
import { vtmCalendarApi, presetForDate, dateLine as calDateLine } from "./calendar-link.js";
import { swapToTime } from "./lib-view.js";

/** The times of day a background shows its night version at. */
export const NIGHT_TIMES = new Set(["dusk", "night", "midnight"]);

/* ---------------------------------------------------------------- the Acts */

export const getActs = () => normalizeActs(game.settings.get(MODULE_ID, "acts"), getPresets(), { makeId: randomId });
export const saveActs = (acts) => game.settings.set(MODULE_ID, "acts", acts.map((a) => ({ id: a.id, name: a.name, scenes: [...a.scenes] })));

/** Which Act the GM has open, and which scene is showing: { act, scene } (world setting "actNow", so the panel and the bar agree). */
export function getNow() {
  const raw = game.settings.get(MODULE_ID, "actNow") ?? {};
  const acts = getActs();
  const act = acts.find((a) => a.id === raw.act) ?? actOf(acts, raw.scene) ?? acts[0] ?? null;
  return { act, scene: raw.scene && getPresets().some((p) => p.id === raw.scene) ? raw.scene : null, acts };
}
export const setNow = (patch) => game.settings.set(MODULE_ID, "actNow", { ...(game.settings.get(MODULE_ID, "actNow") ?? {}), ...patch });

/** The first time this loads: every saved scene becomes an Act (Unsorted). */
export async function migrateToActs() {
  if (!game.user.isGM || game.settings.get(MODULE_ID, "actsMigrated")) return;
  const presets = getPresets();
  const acts = migrateActs(presets, { makeId: randomId });
  if (acts.length) await saveActs(acts);
  await game.settings.set(MODULE_ID, "actsMigrated", true);
  if (presets.length) ui.notifications.info(`Mind's Theater: your ${presets.length} saved scene${presets.length === 1 ? " is" : "s are"} now in Acts (the scene strip at the top of the panel).`);
}

/**
 * Go to a saved scene. Live: if the theater is not up it comes up with the scene's title card (unless `bringUp` is false); if it is up, the scene's title card plays when it has one switched
 * on. `preview`: rehearse it privately first (Shift-click). People who are in both scenes stay on the stage and walk to their new place. Returns the scene's name, or "".
 */
export async function goToScene(id, { preview = false, bringUp = true, titleCard = null } = {}) {
  const p = getPresets().find((x) => x.id === id);
  if (!p) return "";
  if (preview && !isPreview()) startPreview();
  const card = titleCard ?? sceneCard(p);
  // the scene being left keeps who is on the stage now, so coming back brings them back where they stood
  const from = getNow().scene;
  if (!preview && !isPreview() && remembers() && from && from !== id && getLiveState().active) {
    const list = getPresets();
    const i = list.findIndex((x) => x.id === from);
    if (i >= 0) {
      list[i] = withPeople(list[i], getLiveState());
      await savePresets(list);
    }
  }
  const put = (s) => {
    const data = foundry.utils.deepClone(p.data ?? {});
    // a scene saved with nobody keeps whoever is on the stage (it used to empty it); one saved with people brings them
    Object.assign(data, castFor(data, s));
    const map = matchCast(s.fg ?? [], data.fg ?? []);
    if (data.focusId && map[data.focusId]) data.focusId = map[data.focusId];
    const play = s.transition?.play ?? null;
    Object.assign(s, data);
    if (!Array.isArray(data.groups)) s.groups = s.groups ?? []; // a scene saved before Acts existed kept no groups
    pruneGroups(s);
    s.transition.play = play;
    s.sceneChange = { id: randomId(), at: Date.now() }; // the overlay gives people this long to walk to their new place
    followNow(s);
  };
  if (isPreview()) commit(put, { delay: 0 });
  else {
    const wasUp = !!getLiveState().active;
    commitLive((s) => {
      put(s);
      if (!wasUp && !bringUp) s.active = false;
      else if (!wasUp) {
        s.active = true;
        // without a card it simply comes up (the stage's own title card setting is left as it is)
        s.transition.play = { id: randomId(), at: Date.now(), mode: "enter", ...(card ? {} : { plain: true }) };
      } else if (card) s.transition.play = { id: randomId(), at: Date.now(), mode: "replay" };
    }, { delay: 0 });
  }
  const act = actOf(getActs(), id);
  await setNow({ scene: id, ...(act ? { act: act.id } : {}) });
  return p.name;
}

/** Previous (-1) or Next (+1) in the Act that is open. Returns the scene's name, or "" at either end. */
export async function stepAct(dir, opts = {}) {
  const { act, scene } = getNow();
  const next = stepInAct(act, scene, dir);
  return next ? goToScene(next, opts) : "";
}

/** Save the stage as it is now as a new scene in an Act (the one open, by default). Returns the new scene's id. */
export async function saveStageAs(name, actId = null) {
  // the Acts as they are BEFORE the new scene exists (read after, the new scene would be loose for a moment and an empty Unsorted Act would be made for it)
  const { act, acts } = getNow();
  const list = getPresets();
  const id = randomId();
  list.unshift({ id, name: String(name || `Scene ${list.length + 1}`).trim().slice(0, 60), data: sceneFromStage(getState()), saved: Date.now() });
  await savePresets(list);
  const target = actId ?? act?.id ?? acts[0]?.id;
  if (target) await saveActs(placeScene(acts, id, target));
  await setNow({ scene: id, ...(target ? { act: target } : {}) });
  return id;
}

/** Put the stage as it is now into a saved scene (it keeps its name, its Act and its title card switch). */
export async function updateScene(id) {
  const list = getPresets();
  const p = list.find((x) => x.id === id);
  if (!p) return false;
  p.data = sceneFromStage(getState());
  p.saved = Date.now();
  await savePresets(list);
  return true;
}

/** Change a saved scene's name or its own title card switch. */
export async function editScene(id, patch) {
  const list = getPresets();
  const p = list.find((x) => x.id === id);
  if (!p) return false;
  if (typeof patch.name === "string" && patch.name.trim()) p.name = patch.name.trim().slice(0, 60);
  if (typeof patch.card === "boolean") p.card = patch.card;
  await savePresets(list);
  return true;
}

/** Delete a saved scene (and take it out of its Act). */
export async function deleteScene(id) {
  await savePresets(getPresets().filter((x) => x.id !== id));
  await saveActs(dropScene(getActs(), id));
  if (game.settings.get(MODULE_ID, "actNow")?.scene === id) await setNow({ scene: null });
}

/* ---------------------------------------------------------------- the Calendar */

export const calendarApi = vtmCalendarApi;
export const dateLine = () => calDateLine(vtmCalendarApi());

/** The time of day the Calendar says it is now (a stage preset key), or null. */
export function calendarPreset() {
  const cal = calendarApi();
  if (!cal?.getCurrentDate) return null;
  try {
    return presetForDate(cal.getCurrentDate());
  } catch (err) {
    console.warn(`${MODULE_ID} | couldn't read the Calendar`, err);
    return null;
  }
}

/** Inside a commit: if this stage follows the Calendar, set its time of day to the Calendar's. True if it changed. */
export function followNow(s) {
  if (!s?.atmosphere?.followCalendar) return false;
  const key = calendarPreset();
  if (!key) return false;
  let changed = false;
  if (s.atmosphere.time !== key) {
    s.atmosphere.time = key;
    s.atmosphere.light = lightFromPreset(key);
    changed = true;
  }
  // a background with a night version (a Library place) shows it at night, and its day version by day
  if (swapToTime(s, NIGHT_TIMES.has(key))) changed = true;
  return changed;
}

/** Called when the Calendar's time changes (GM's screen): the live stage, and the rehearsal, follow it if they are set to. */
export function onCalendarChange() {
  if (!game.user.isGM) return;
  const want = calendarPreset();
  if (!want) return;
  const live = getLiveState();
  // followNow decides whether anything changes (the time, or the background's night version)
  if (live.atmosphere?.followCalendar) {
    const probe = foundry.utils.deepClone(live);
    if (followNow(probe)) commitLive((s) => followNow(s), { delay: 0 });
  }
  if (isPreview()) {
    const d = getState();
    if (d.atmosphere?.followCalendar && followNow(foundry.utils.deepClone(d))) commit((s) => followNow(s), { delay: 0 });
  }
}
