import { MODULE_ID, commit, randomId, pruneGroups, GROUP_COLORS, getState, defaultArrivals, defaultBox, boxOf, faceTheMiddle, faceFlipFor } from "./state.js";
import { kindOf } from "./library.js";
import { applyPortrait, suiteOf, actorOfFigure, defaultPortraitOf } from "./suite.js";

/* Putting people on stage: library pictures, actors (by their portrait) and tokens. */

const SLOTS = [50, 28, 72, 14, 86, 39, 61, 6, 94];
const MYSTERY = /mystery-man|icons\/svg\//i;

function niceName(src) {
  const base = decodeURIComponent(String(src).split("/").pop() ?? "").replace(/\.[^.]+$/, "");
  return base.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** A stage entry for an actor: their default portrait (the one chosen in the portrait window, else their own portrait), with that portrait's look. */
export function actorEntry(actor) {
  if (!actor) return null;
  const chosen = defaultPortraitOf(actor);
  const src = chosen?.src || actor.img;
  if (!src) return null;
  const entry = { src, name: actor.name, actorUuid: actor.uuid };
  if (chosen?.id) entry.portrait = { id: chosen.id, src: chosen.src, look: chosen.look };
  return entry;
}

/** A stage entry for a token on the map (its own art, its own name). */
export function tokenEntry(tokenDoc) {
  if (!tokenDoc) return null;
  const actor = tokenDoc.actor;
  const tok = tokenDoc.texture?.src && !tokenDoc.texture.src.includes("*") ? tokenDoc.texture.src : "";
  const portrait = actor?.img && !MYSTERY.test(actor.img) ? actor.img : "";
  const src = tok || portrait;
  if (!src) return null;
  return { src, name: tokenDoc.name || actor?.name || "", actorUuid: actor?.uuid ?? null, tokenUuid: tokenDoc.uuid ?? null };
}

/** An Actor's own remembered entrance (Suite editor → Entrance), used instead of the table's New Arrivals default when they have one set. */
function entrancePrefFor(actorUuid) {
  if (!actorUuid) return null;
  try {
    return fromUuidSync(actorUuid)?.getFlag(MODULE_ID, "entrancePref") || null;
  } catch (err) {
    return null;
  }
}

export function makeFigure(s, entry, at) {
  const ar = { ...defaultArrivals(), ...(s.arrivals ?? {}) };
  const used = s.fg.filter((f) => f.state !== "hidden").map((f) => f.x);
  const x = at?.x ?? SLOTS.find((slot) => used.every((u) => Math.abs(u - slot) > 8)) ?? 50;
  const flip = ar.facing === "flip" ? true : ar.facing === "asis" ? false : x > 50;
  const fig = {
    id: randomId(),
    src: entry.src,
    kind: entry.kind ?? kindOf(entry.src) ?? "image",
    name: ar.name === false ? "" : entry.name ?? niceName(entry.src),
    x,
    y: at?.y ?? Number(ar.y ?? 100),
    h: Number(ar.h) || 70,
    flip,
    faceMiddle: ar.facing === "center", // turns to face the middle by itself when moved
    state: ar.state === "hidden" ? "hidden" : "shown",
    enter: entrancePrefFor(entry.actorUuid) || ar.entrance || "fade",
    z: s.fg.length
  };
  if (ar.mode === "box") {
    fig.mode = "box";
    fig.box = { ...defaultBox(), ...(ar.box ?? {}) };
  }
  if (entry.actorUuid) fig.actorUuid = entry.actorUuid;
  if (entry.tokenUuid) fig.tokenUuid = entry.tokenUuid; // the exact token (an unlinked NPC's own actor lives on it)
  if (at?.group) fig.group = at.group;
  if (entry.portrait) applyPortrait(fig, entry.portrait); // a chosen default brings its own look
  return fig;
}

/** Put one entry on stage (at an empty slot, or at {x, y}). */
export function addToStage(entry, at = null) {
  if (!entry?.src) return;
  commit((s) => {
    s.fg.push(makeFigure(s, entry, at));
  });
}

/**
 * Put several on stage at once. At a point, they line up side by side around it.
 * With { group: true } (and more than one) they become a new group that moves together.
 */
export function addManyToStage(entries, at = null, { group = false } = {}) {
  const list = (entries ?? []).filter((e) => e?.src);
  if (!list.length) return;
  commit((s) => {
    let gid = null;
    if (group && list.length > 1) {
      gid = newGroup(s).id;
      // A new group stands together: line them up around a free spot
      if (!at) {
        const used = s.fg.filter((f) => f.state !== "hidden").map((f) => f.x);
        const x = SLOTS.find((slot) => used.every((u) => Math.abs(u - slot) > 8)) ?? 50;
        at = { x: Math.max(10 + (list.length - 1) * 4.5, Math.min(90 - (list.length - 1) * 4.5, x)), y: 100 };
      }
    }
    const gap = 9;
    list.forEach((e, i) => {
      const pos = at ? { x: Math.max(-5, Math.min(105, at.x + (i - (list.length - 1) / 2) * gap)), y: at.y } : null;
      s.fg.push(makeFigure(s, e, { ...(pos ?? {}), group: gid }));
    });
    pruneGroups(s);
  });
}

export function newGroup(s) {
  s.groups ??= [];
  let n = 1;
  while (s.groups.some((g) => g.name === `Group ${n}`)) n++;
  const used = new Set(s.groups.map((g) => g.color));
  const color = GROUP_COLORS.find((c) => !used.has(c)) ?? GROUP_COLORS[s.groups.length % GROUP_COLORS.length];
  const g = { id: randomId(), name: `Group ${n}`, color };
  s.groups.push(g);
  return g;
}

/** Read a Foundry drag payload (actor, token, item, tile, journal image, or picture path) into stage entries. */
export async function entriesFromDropData(data) {
  if (!data) return [];
  const doc = data.uuid ? await fromUuid(data.uuid) : null;
  if (doc?.documentName === "Actor") return [actorEntry(doc)].filter(Boolean);
  if (doc?.documentName === "Token") return [tokenEntry(doc)].filter(Boolean);
  if (doc?.documentName === "Item" && doc.img) return [{ src: doc.img, name: doc.name }];
  if (doc?.documentName === "Tile" && doc.texture?.src) return [{ src: doc.texture.src }];
  if (doc?.documentName === "JournalEntryPage" && doc.src) return [{ src: doc.src, name: doc.name }];
  if (data.src && kindOf(data.src)) return [{ src: data.src }];
  return [];
}

/** Is this drag something we can put on stage? (Decided synchronously, before the map sees the drop.) */
export function isStageDropData(data) {
  return !!data && (["Actor", "Token", "Item", "Tile", "JournalEntryPage"].includes(data.type) || (data.src && kindOf(data.src)));
}

/**
 * Everything you can do to one person on stage (used by the panel buttons and the right-click menu).
 * Call inside commit(): figureOp(s, id, "hide").  Some ops take a value: "enter" (style), "group" (id | "" | "__new").
 */
export function figureOp(s, id, op, value) {
  const i = s.fg.findIndex((f) => f.id === id);
  const f = s.fg[i];
  if (!f) return;
  const mates = f.group ? s.fg.filter((a) => a.group === f.group) : [f];
  const unfocusIf = (list) => {
    if (list.some((a) => a.id === s.focusId)) s.focusId = null;
  };
  if (op === "show") f.state = "shown";
  else if (op === "hide") {
    f.state = "hidden";
    unfocusIf([f]);
  } else if (op === "recede") {
    f.state = f.state === "receded" ? "shown" : "receded";
    unfocusIf([f]);
  } else if (op === "focus") {
    s.focusId = s.focusId === id ? null : id;
    if (s.focusId) f.state = "shown";
  } else if (op === "flip") {
    if (f.faceMiddle) {
      // Correct which way this particular picture's own art naturally faces, rather than escaping face-the-middle — it stays on, honoring the correction from then on.
      f.flipBase = !f.flipBase;
      f.flip = faceFlipFor(f);
    } else {
      f.flip = !f.flip;
    }
  } else if (op === "face-middle") {
    f.faceMiddle = !f.faceMiddle;
    if (f.faceMiddle) f.flip = faceFlipFor(f);
  } else if (op === "group-together") {
    const g = (s.groups ?? []).find((x) => x.id === f.group);
    if (g) g.together = g.together === false;
  }
  else if (op === "as-arrival") {
    const h = Math.min(160, Math.max(10, Number(f.h ?? 70) || 70));
    const y = Math.min(140, Math.max(30, Number(f.y ?? 100) || 100));
    s.arrivals = { ...defaultArrivals(), ...(s.arrivals ?? {}), h, y, mode: f.mode === "box" ? "box" : "cutout", box: { ...boxOf(f) }, entrance: f.enter || "fade" };
    ui.notifications.info(`Mind's Theater: new arrivals will now look like ${f.name || "this one"}.`);
  } else if (op === "portrait") {
    // wear another picture of the same actor (a portrait from their suite, with its look; their own portrait)
    if (value) applyPortrait(f, suiteOf(actorOfFigure(f)).find((p) => p.src === String(value)) ?? { src: String(value) });
  } else if (op === "mode-cutout") f.mode = "cutout";
  else if (op === "mode-box") {
    f.mode = "box";
    f.box = boxOf(f);
    // A box standing on the bottom edge would hide its lower border
    if ((f.y ?? 100) > 95) f.y = 92;
  } else if (op === "box-crop-reset") f.box = { ...boxOf(f), cropX: 50, cropY: defaultBox().cropY, zoom: 1 };
  else if (op === "box-color-reset") f.box = { ...boxOf(f), color: "" };
  else if (op === "box-back-clear") f.box = { ...boxOf(f), back: { ...boxOf(f).back, kind: "dark", src: "" } };
  else if (op === "remove") {
    s.fg.splice(i, 1);
    unfocusIf([f]);
  } else if (op === "up" || op === "down") {
    const j = op === "up" ? i + 1 : i - 1;
    if (j >= 0 && j < s.fg.length) [s.fg[i], s.fg[j]] = [s.fg[j], s.fg[i]];
  } else if (op === "front" || op === "back") {
    s.fg.splice(i, 1);
    if (op === "front") s.fg.push(f);
    else s.fg.unshift(f);
  } else if (op === "enter") f.enter = value || "fade";
  else if (op === "group") {
    if (value === "__new") f.group = newGroup(s).id;
    else if (value) f.group = value;
    else delete f.group;
  } else if (op === "group-show") mates.forEach((a) => (a.state = "shown"));
  else if (op === "group-hide") {
    mates.forEach((a) => (a.state = "hidden"));
    unfocusIf(mates);
  } else if (op === "group-remove") {
    const ids = new Set(mates.map((a) => a.id));
    s.fg = s.fg.filter((a) => !ids.has(a.id));
    unfocusIf(mates);
  } else if (op === "size-up" || op === "size-down") f.h = Math.max(10, Math.min(160, Number(f.h ?? 70) + (op === "size-up" ? 8 : -8)));
  s.fg.forEach((a, k) => (a.z = k));
  pruneGroups(s);
  faceTheMiddle(s);
}
