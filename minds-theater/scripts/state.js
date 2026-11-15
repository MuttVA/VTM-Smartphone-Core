export const MODULE_ID = "minds-theater";

export const TIME_PRESETS = {
  // the stage's plain look (it is what a new stage starts with): every time-of-day below changes it, and this puts it back
  default: {
    label: "Default", icon: "fa-solid fa-rotate-left",
    tint: "#ffffff", tintStrength: 0, blend: "normal", brightness: 1, contrast: 1, saturation: 1, sky: "none"
  },
  dawn: {
    label: "Dawn", icon: "fa-solid fa-sun-plant-wilt",
    tint: "#ff9e7a", tintStrength: 0.35, blend: "soft-light", brightness: 0.95, contrast: 1, saturation: 1.05,
    sky: "linear-gradient(to bottom, rgba(255,140,170,.45), rgba(255,200,140,.18) 45%, transparent 75%)"
  },
  morning: {
    label: "Morning", icon: "fa-solid fa-mug-hot",
    tint: "#ffe6b0", tintStrength: 0.18, blend: "soft-light", brightness: 1.05, contrast: 1, saturation: 1.05,
    sky: "linear-gradient(to bottom, rgba(255,235,180,.25), transparent 60%)"
  },
  noon: {
    label: "Midday", icon: "fa-solid fa-sun",
    tint: "#ffffff", tintStrength: 0, blend: "normal", brightness: 1, contrast: 1, saturation: 1, sky: "none"
  },
  golden: {
    label: "Golden Hour", icon: "fa-solid fa-cloud-sun",
    tint: "#ffb347", tintStrength: 0.38, blend: "overlay", brightness: 1.05, contrast: 1.05, saturation: 1.15,
    sky: "linear-gradient(to bottom, rgba(255,170,60,.35), rgba(255,120,60,.12) 50%, transparent 80%)"
  },
  dusk: {
    label: "Dusk", icon: "fa-solid fa-cloud-moon",
    tint: "#7a4ba8", tintStrength: 0.4, blend: "multiply", brightness: 0.8, contrast: 1.05, saturation: 0.9,
    sky: "linear-gradient(to bottom, rgba(120,60,160,.5), rgba(255,120,80,.25) 50%, transparent 80%)"
  },
  night: {
    label: "Night", icon: "fa-solid fa-moon",
    tint: "#1b2e66", tintStrength: 0.55, blend: "multiply", brightness: 0.65, contrast: 1.1, saturation: 0.7,
    sky: "linear-gradient(to bottom, rgba(10,20,60,.6), transparent 70%)"
  },
  midnight: {
    label: "Midnight", icon: "fa-solid fa-star-and-crescent",
    tint: "#0a1030", tintStrength: 0.7, blend: "multiply", brightness: 0.45, contrast: 1.15, saturation: 0.5,
    sky: "linear-gradient(to bottom, rgba(0,0,20,.7), transparent 80%)"
  },
  torch: {
    label: "Torchlight", icon: "fa-solid fa-fire",
    tint: "#ff8a3d", tintStrength: 0.45, blend: "multiply", brightness: 0.7, contrast: 1.1, saturation: 0.95, flicker: true,
    sky: "radial-gradient(ellipse at 50% 85%, rgba(255,150,60,.25), transparent 65%)"
  },
  storm: {
    label: "Storm", icon: "fa-solid fa-cloud-bolt",
    tint: "#4a5a6a", tintStrength: 0.45, blend: "multiply", brightness: 0.75, contrast: 1.1, saturation: 0.6,
    sky: "linear-gradient(to bottom, rgba(40,50,60,.6), transparent 70%)"
  }
};

export const MIST_PRESETS = [
  { label: "Spectral", color: "#9fc4ff" },
  { label: "Moonlit", color: "#d8e2ff" },
  { label: "Grave", color: "#8fbf8a" },
  { label: "Arcane", color: "#b48cff" },
  { label: "Blood", color: "#b3263a" },
  { label: "Ember", color: "#ff8a3d" },
  { label: "Ash", color: "#9a9a9a" },
  { label: "Golden", color: "#ffd27a" },
  { label: "Void", color: "#1a1028" }
];

export function defaultState() {
  return {
    active: false,
    bg: null, // { src, kind: "image"|"video", name, fit: "cover"|"contain", kenBurns, muted }
    arrivals: defaultArrivals(), // the look new people get when they come on stage
    groups: [], // { id, name, color } — people with the same f.group move together
    fg: [], // { id, src, kind, name, x, y, h, flip, state: "shown"|"hidden"|"receded", z, mode: "cutout"|"box", box: {…} }
    focusId: null,
    caption: { show: false, text: "" },
    atmosphere: {
      time: "default",
      light: { ...lightFromPreset("default") },
      mist: { on: true, color: "#9fc4ff", density: 0.6, reach: 50, speed: 1, lowFog: true },
      vignette: 0.45,
      letterbox: 0,
      followCalendar: false // the time of day follows the chronicle Calendar's clock
    },
    display: {
      hideUi: { sidebar: true, hotbar: true, controls: true, navigation: true, players: false, forGM: false },
      coverUi: false,
      showNames: true,
      fadeSeconds: 1.2,
      dimOthers: 0.45,
      focusZoom: 1.1,
      focusGlow: "#ffd27a",
      defaultHeight: 70,
      curve: 28,
      figureLight: 0.6, // how much of a dark scene's dimming the portraits are spared (0 = none)
      float: 0.8,
      exitSame: true, // leave the same way they came in
      entranceSpeed: 1,
      camera: { on: true, zoom: 1.25, pan: 0.6, speed: 2.2, drift: true },
      gmOpacity: 1
    },
    transition: {
      enabled: true,
      title: "",
      subtitle: "",
      font: "Modesto Condensed",
      color: "#f3e7c9",
      curtain: "black",
      hold: 2.5,
      fade: 1.2,
      exitTitle: "",
      showDate: false, // the chronicle Calendar's date under the title
      play: null // { id, at, mode }
    }
  };
}

const clampN = (n, lo, hi) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 1);
const hexRgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ""));
  const n = m ? parseInt(m[1], 16) : 0xffffff;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
};

/**
 * How much of the scene's darkness the PORTRAITS keep. The scene's brightness, contrast and saturation are put on the background alone; the portraits get a softer share of them, and the
 * tint that is multiplied over everything is allowed for, so a dark scene (Night, Midnight, Storm) does not wash the people out. `keep` (0 to 1) is how much of the scene's dimming is taken away from
 * them: 0 = they are as dark as the scene (as before), 1 = not dimmed at all. Returns { brightness, contrast, saturate } for a CSS filter on the portraits' layer.
 */
export function figureLight(light, keep = 0.6) {
  const k = clampN(Number(keep) || 0, 0, 1);
  const B = clampN(Number(light?.brightness ?? 1), 0.05, 3);
  const C = clampN(Number(light?.contrast ?? 1), 0.2, 3);
  const S = clampN(Number(light?.saturation ?? 1), 0, 3);
  // the tint multiplied over the screen takes this much of the light away (only for the "multiply" blend)
  const s = clampN(Number(light?.tintStrength ?? 0), 0, 1);
  let tintGain = 1;
  if (s > 0 && (light?.blend ?? "normal") === "multiply") {
    const [r, g, b] = hexRgb(light?.tint);
    tintGain = clampN(1 - s + s * (0.299 * r + 0.587 * g + 0.114 * b), 0.05, 1);
  }
  const round = (n) => Math.round(n * 1000) / 1000;
  return {
    brightness: round(clampN(B ** (1 - k) * tintGain ** -k, 0.2, 2)),
    contrast: round(C ** (1 - k)),
    saturate: round(S ** (1 - k))
  };
}

/** The CSS filter for a scene's lighting (the same three things, as the scene has them). */
export const filterOf = ({ brightness = 1, contrast = 1, saturate = 1 } = {}) => (brightness === 1 && contrast === 1 && saturate === 1 ? "none" : `brightness(${brightness}) contrast(${contrast}) saturate(${saturate})`);

export function lightFromPreset(key) {
  const p = TIME_PRESETS[key] ?? TIME_PRESETS.noon;
  return {
    tint: p.tint, tintStrength: p.tintStrength, blend: p.blend, brightness: p.brightness,
    contrast: p.contrast, saturation: p.saturation, sky: p.sky, flicker: !!p.flicker
  };
}

/** Merge saved state over defaults so new options always exist. */
export function normalizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== "object") return base;
  const merged = foundry.utils.mergeObject(base, foundry.utils.deepClone(raw), { inplace: false, insertKeys: true, insertValues: true });
  merged.fg = Array.isArray(raw.fg) ? raw.fg.map((f) => ({ ...f })) : [];
  merged.bg = raw.bg ? { fit: "cover", kenBurns: false, muted: true, ...raw.bg } : null;
  // Older worlds: carry the old "new arrivals' size" setting over
  if (!raw.arrivals && raw.display?.defaultHeight) merged.arrivals.h = Number(raw.display.defaultHeight) || 70;
  merged.arrivals.box = { ...defaultBox(), ...(merged.arrivals.box ?? {}) };
  merged.arrivals.box.back = { ...defaultBack(), ...(merged.arrivals.box.back ?? {}) };
  delete merged.speakerId; // an earlier version had a Speaker; it is gone
  return merged;
}

/* -------------------------------------------- */
/*  Store                                       */
/* -------------------------------------------- */

let CURRENT = null; // what players see (live)
let DRAFT = null; // GM's private preview
let MODE = "live"; // "live" | "preview"
const RECENT_WRITES = [];
let writeTimer = null;
let draftTimer = null;
const listeners = new Set();

/** The stage this screen should show: the private preview while rehearsing, otherwise the live stage. */
export function getState() {
  if (MODE === "preview" && DRAFT) return DRAFT;
  return getLiveState();
}

export function getLiveState() {
  if (!CURRENT) CURRENT = normalizeState(game.settings.get(MODULE_ID, "state"));
  return CURRENT;
}

export function isPreview() {
  return MODE === "preview";
}

export function onStateChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(state, { local = false } = {}) {
  for (const fn of listeners) {
    try {
      fn(state, { local, preview: MODE === "preview" });
    } catch (err) {
      console.error("Mind's Theater |", err);
    }
  }
}

function writeLive(delay) {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    const json = JSON.stringify(CURRENT);
    RECENT_WRITES.push(json);
    if (RECENT_WRITES.length > 12) RECENT_WRITES.shift();
    game.settings.set(MODULE_ID, "state", JSON.parse(json));
  }, delay);
}

function saveDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    game.settings.set(MODULE_ID, "draft", MODE === "preview" ? foundry.utils.deepClone(DRAFT) : null);
  }, 400);
}

/**
 * Change the stage. Applies on this screen immediately.
 * Live: saves (debounced) so every player sees it. Preview: only changes your private rehearsal.
 * @param {(state: object) => void} mutate
 * @param {object} [opts]
 * @param {number} [opts.delay]  Debounce for rapid slider changes
 */
export function commit(mutate, { delay = 120 } = {}) {
  if (!game.user.isGM) return;
  const next = foundry.utils.deepClone(getState());
  mutate(next);
  if (MODE === "preview") {
    next.active = true; // the preview always shows on your screen
    DRAFT = next;
    emit(next, { local: true });
    saveDraft();
    return;
  }
  CURRENT = next;
  emit(next, { local: true });
  writeLive(delay);
}

/** Change the live stage directly, even while rehearsing (used for Enter/Leave). */
export function commitLive(mutate, { delay = 0 } = {}) {
  if (!game.user.isGM) return;
  const next = foundry.utils.deepClone(getLiveState());
  mutate(next);
  CURRENT = next;
  if (MODE === "live") emit(next, { local: true });
  writeLive(delay);
}

/** Called by the setting's onChange on every client. */
export function receiveState(value) {
  const json = JSON.stringify(value);
  if (RECENT_WRITES.includes(json)) return; // our own write, already showing
  CURRENT = normalizeState(value);
  if (MODE === "live") emit(CURRENT, { local: false });
}

/* ---------------- Preview (rehearsal) ---------------- */

/** Start rehearsing privately, from a copy of what players currently see (or a saved draft). */
export function startPreview({ fromDraft = null } = {}) {
  if (!game.user.isGM) return;
  DRAFT = normalizeState(fromDraft ?? foundry.utils.deepClone(getLiveState()));
  DRAFT.active = true;
  MODE = "preview";
  emit(DRAFT, { local: true });
  saveDraft();
}

/** Stop rehearsing without showing anything to players. */
export function discardPreview() {
  MODE = "live";
  DRAFT = null;
  emit(getLiveState(), { local: true });
  saveDraft();
}

/**
 * Send the rehearsed stage to everyone.
 * @param {object} opts
 * @param {boolean} [opts.titleCard]  Play the title card (always plays when the theater wasn't showing yet, if enabled)
 */
export function sendPreview({ titleCard = true } = {}) {
  if (!game.user.isGM || MODE !== "preview" || !DRAFT) return;
  const live = getLiveState();
  const next = foundry.utils.deepClone(DRAFT);
  next.active = true;
  if (!live.active) next.transition.play = { id: randomId(), at: Date.now(), mode: "enter" };
  else if (titleCard && next.transition.enabled) next.transition.play = { id: randomId(), at: Date.now(), mode: "replay" };
  else next.transition.play = live.transition?.play ?? null;
  MODE = "live";
  DRAFT = null;
  CURRENT = next;
  emit(next, { local: true });
  writeLive(0);
  saveDraft();
}

/* -------------------------------------------- */
/*  Library & presets                           */
/* -------------------------------------------- */

export function getFolders() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, "folders") ?? []);
}

export async function saveFolders(list) {
  await game.settings.set(MODULE_ID, "folders", list);
}

export function getLibrary() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, "library") ?? []);
}

export async function saveLibrary(list) {
  await game.settings.set(MODULE_ID, "library", list);
}

export function getPresets() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, "presets") ?? []);
}

export async function savePresets(list) {
  await game.settings.set(MODULE_ID, "presets", list);
}

/** The saved groups (Groups tab): [{ id, name, color, figures: [...], saved }]. */
export function getGroupPresets() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, "groupPresets") ?? []);
}

export async function saveGroupPresets(list) {
  await game.settings.set(MODULE_ID, "groupPresets", list);
}

export function randomId() {
  return foundry.utils.randomID();
}


/* ---------------- Shadow Box ---------------- */

export const BOX_SHAPES = {
  "2:3": "Portrait",
  "3:4": "Tall",
  "9:16": "Very tall",
  "1:1": "Square",
  "4:3": "Wide",
  "16:9": "Cinematic"
};

export const BOX_FRAMES = {
  starlight: { label: "Starlight gold", a: "#f2c86b", b: "#fff4d6" },
  arcane: { label: "Arcane violet", a: "#b77bff", b: "#ff8ae0" },
  frost: { label: "Frost", a: "#8fdcff", b: "#effcff" },
  ember: { label: "Ember", a: "#ff7a3d", b: "#ffd27a" },
  moon: { label: "Moonsilver", a: "#c9d1e6", b: "#ffffff" },
  none: { label: "No border", a: "#000000", b: "#000000" }
};

/** What shows through a picture with transparent parts: the dark card (the old look), a color of your choice, or a picture of your own. */
export const BACK_KINDS = { dark: "Dark card", color: "A color", image: "A picture" };

export function defaultBack() {
  return { kind: "dark", color: "#2b2340", src: "" };
}

/** A box's backing with defaults filled in, and whatever is not usable put right. */
export function backOf(box) {
  const b = { ...defaultBack(), ...(box?.back ?? {}) };
  if (!BACK_KINDS[b.kind]) b.kind = "dark";
  if (b.kind === "image" && !b.src) b.kind = "dark";
  if (!/^#[0-9a-fA-F]{6}$/.test(String(b.color))) b.color = defaultBack().color; // a color comes from the color wheel: anything else is not one
  return b;
}

export function defaultBox() {
  return { shape: "2:3", cropX: 50, cropY: 30, zoom: 1, frame: "starlight", color: "", shade: 0.85, back: defaultBack() };
}

/** The box settings for a stage figure, with defaults filled in. */
export function boxOf(f) {
  const box = { ...defaultBox(), ...(f?.box ?? {}) };
  box.back = { ...defaultBack(), ...(f?.box?.back ?? {}) };
  return box;
}

export const GROUP_COLORS = ["#ffb454", "#7fd1ff", "#c38bff", "#7be08a", "#ff7a9c", "#ffe066", "#5ee6d0", "#ff9f6b"];
/** Everyone who moves with this figure (itself included). */
export function groupMates(s, f) {
  if (!f?.group) return f ? [f] : [];
  return s.fg.filter((a) => a.group === f.group);
}
/** Does this group move as one? (Yes unless it has been told to move one at a time: `together: false`.) */
export const groupTogether = (s, groupId) => (s.groups ?? []).find((g) => g.id === groupId)?.together !== false;
/** Who moves when this figure is moved: the whole group if it moves together, else just the figure. `invert` (Ctrl held) is the other of the two. */
export function movers(s, f, invert = false) {
  if (!f?.group) return f ? [f] : [];
  return groupTogether(s, f.group) !== invert ? groupMates(s, f) : [f];
}
/** Which way `f` should be flipped to face the middle from where it stands, honoring `flipBase` — a by-hand correction (via the Flip button, while facing the middle) for art
 * that's naturally drawn facing the "wrong" way, so face-the-middle doesn't stomp it back the next time the figure moves. */
export function faceFlipFor(f) {
  return Number(f.x ?? 50) > 50 !== !!f.flipBase;
}
/** Turn everyone who faces the middle by themselves to face it from where they stand now (call inside commit()). */
export function faceTheMiddle(s) {
  for (const f of s.fg) if (f.faceMiddle) f.flip = faceFlipFor(f);
}
/** Drop groups nobody is in any more. */
export function pruneGroups(s) {
  s.groups ??= [];
  const used = new Set(s.fg.map((f) => f.group).filter(Boolean));
  s.groups = s.groups.filter((g) => used.has(g.id));
  for (const f of s.fg) if (f.group && !s.groups.some((g) => g.id === f.group)) delete f.group;
}

/** The starting look for anyone new on stage (Stage → New Arrivals). */
export function defaultArrivals() {
  return {
    h: 70, // size (% of screen height)
    y: 100, // where their feet are (100 = bottom edge)
    mode: "cutout", // "cutout" | "box"
    box: defaultBox(),
    facing: "center", // "center" (face the middle) | "asis" | "flip"
    state: "shown", // "shown" | "hidden" (arrive faded out, ready to fade in)
    entrance: "fade", // see ENTRANCES
    name: true // use the actor/file name as the spotlight name
  };
}
export const ARRIVAL_KEYS = ["h", "y", "mode", "box", "facing", "state", "name", "entrance"];
export const ENTRANCES = {
  fade: "Fade in",
  slide: "Walk in from the side",
  rise: "Rise from the mist",
  burst: "Burst of light",
  shadow: "Step out of the shadows",
  drop: "Drop in"
};

export function getArrivalPresets() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, "arrivalPresets") ?? []);
}
export async function saveArrivalPresets(list) {
  await game.settings.set(MODULE_ID, "arrivalPresets", list);
}
