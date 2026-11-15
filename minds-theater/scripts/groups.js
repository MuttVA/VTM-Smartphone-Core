// Saved Groups: a set of people (their pictures, where they stand, how big, which way they face, Cut-out or Shadow Box with everything about the box, how they arrive) kept under a name, to
// put on the stage of any scene in one click. The rules here have no Foundry in them but the id maker (see tools/groups-test.mjs); the tab is groups-view.js.

import { randomId, boxOf, backOf, GROUP_COLORS, pruneGroups, defaultBox, faceFlipFor } from "./state.js";
import { applyPortrait } from "./suite.js";

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round = (n, d = 1) => Math.round(Number(n) * 10 ** d) / 10 ** d;
const STATES = ["shown", "hidden", "receded"];

/** One person as a saved group keeps them. Everything that is about them, nothing about this stage (no id, no group, no spotlight). Returns null if there is no picture. */
export function savedFigure(f) {
  if (!f?.src || typeof f.src !== "string") return null;
  const out = {
    src: f.src,
    kind: f.kind === "video" ? "video" : "image",
    name: String(f.name ?? ""),
    x: round(clamp(Number(f.x ?? 50), -5, 105)),
    y: round(clamp(Number(f.y ?? 100), 0, 140)),
    h: round(clamp(Number(f.h ?? 70), 10, 160)),
    flip: !!f.flip,
    faceMiddle: !!f.faceMiddle,
    flipBase: !!f.flipBase,
    state: STATES.includes(f.state) ? f.state : "shown",
    mode: f.mode === "box" ? "box" : "cutout",
    enter: typeof f.enter === "string" && f.enter ? f.enter : "fade"
  };
  if (out.mode === "box") {
    const box = boxOf(f);
    out.box = { ...box, back: backOf(box) };
  } else if (f.box) {
    // kept, so switching them to a Shadow Box later brings their old settings back
    out.box = { ...boxOf(f) };
  }
  if (f.actorUuid) out.actorUuid = String(f.actorUuid);
  return out;
}

/** A saved group read back safely (from the world's settings, or a macro): whatever comes in, a usable one comes out. */
export function normalizePreset(raw) {
  const figures = (Array.isArray(raw?.figures) ? raw.figures : []).map(savedFigure).filter(Boolean);
  return {
    id: typeof raw?.id === "string" && raw.id ? raw.id : randomId(),
    name: String(raw?.name ?? "").trim() || "Group",
    color: /^#[0-9a-f]{6}$/i.test(raw?.color ?? "") ? raw.color : GROUP_COLORS[0],
    figures,
    ...(raw?.together === false ? { together: false } : {}), // moves one at a time
    saved: Number(raw?.saved) || Date.now()
  };
}

export const blankPreset = (name = "New group", color = GROUP_COLORS[0]) => normalizePreset({ name, color, figures: [] });

/** The people of a group on this stage, as a saved group (in the order they stand in front of each other). null if nobody is in it. */
export function presetFromStage(s, groupId, { name } = {}) {
  const g = (s.groups ?? []).find((x) => x.id === groupId);
  const figures = s.fg.filter((f) => f.group === groupId).map(savedFigure).filter(Boolean);
  if (!figures.length) return null;
  return { id: randomId(), name: String(name ?? g?.name ?? "Group").trim() || "Group", color: g?.color ?? GROUP_COLORS[0], figures, ...(g?.together === false ? { together: false } : {}), saved: Date.now() };
}

/** The middle of a group, left to right (where the people stand, on average). */
export function centerOf(preset) {
  const xs = (preset?.figures ?? []).map((f) => Number(f.x ?? 50));
  return xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length) : 50;
}

/**
 * Put a saved group on a stage (call inside commit()). Everyone comes as a new person in a new group of its name; nothing already there is touched unless `replace`.
 * `centerAt`: stand the group around this point (% across the screen) instead of where it was saved. `arrive`: "saved" (as each was saved), "shown" or "hidden" (all faded out, to fade in
 * together when ready). Returns { groupId, count }.
 */
export function applyPreset(s, rawPreset, { replace = false, centerAt = null, arrive = "saved" } = {}) {
  const preset = normalizePreset(rawPreset);
  if (replace) {
    s.fg = [];
    s.groups = [];
    s.focusId = null;
  }
  s.groups ??= [];
  const used = new Set(s.groups.map((g) => g.color));
  const color = used.has(preset.color) ? GROUP_COLORS.find((c) => !used.has(c)) ?? preset.color : preset.color;
  // the name is kept; if the same name is already on this stage it is numbered, so two copies can be told apart
  let name = preset.name;
  for (let n = 2; s.groups.some((g) => g.name === name); n++) name = `${preset.name} ${n}`;
  const group = { id: randomId(), name, color, ...(preset.together === false ? { together: false } : {}) };
  s.groups.push(group);
  const dx = centerAt == null ? 0 : Number(centerAt) - centerOf(preset);
  for (const f of preset.figures) {
    const fig = {
      ...JSON.parse(JSON.stringify(f)),
      id: randomId(),
      x: round(clamp(f.x + dx, -5, 105)),
      state: arrive === "shown" ? "shown" : arrive === "hidden" ? "hidden" : f.state,
      z: s.fg.length,
      group: group.id
    };
    if (fig.faceMiddle) fig.flip = faceFlipFor(fig); // the group may have been moved to the other side of the middle
    if (fig.mode !== "box") delete fig.box;
    s.fg.push(fig);
  }
  pruneGroups(s);
  return { groupId: group.id, count: preset.figures.length };
}

/** Where the next person added to a group stands: the first of the usual places not already taken. */
const SLOTS = [50, 28, 72, 14, 86, 39, 61, 6, 94];
export function nextSlot(preset) {
  const used = (preset?.figures ?? []).map((f) => f.x);
  return SLOTS.find((slot) => used.every((u) => Math.abs(u - slot) > 8)) ?? 50;
}

/** A new person for a saved group, from a picture (a library or stage entry), with the New Arrivals look when given. */
export function newFigure(entry, preset, arrivals = {}) {
  if (!entry?.src) return null;
  const x = entry.x ?? nextSlot(preset);
  const raw = {
    src: entry.src,
    kind: entry.kind,
    name: entry.name ?? "",
    x,
    y: entry.y ?? arrivals.y ?? 100,
    h: arrivals.h ?? 70,
    flip: arrivals.facing === "flip" ? true : arrivals.facing === "asis" ? false : x > 50,
    faceMiddle: (arrivals.facing ?? "center") === "center",
    mode: arrivals.mode === "box" ? "box" : "cutout",
    box: arrivals.mode === "box" ? { ...defaultBox(), ...(arrivals.box ?? {}) } : undefined,
    enter: arrivals.entrance || "fade",
    actorUuid: entry.actorUuid
  };
  if (entry.portrait) applyPortrait(raw, entry.portrait); // a chosen default brings its own look
  return savedFigure(raw);
}
