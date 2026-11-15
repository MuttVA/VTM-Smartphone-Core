// Acts: saved scenes kept in named groups ("The Chantry", "The Strip", "Downtown"), each an ordered list, switched between from the scene strip at the top of the panel and from the
// live bar. The scenes themselves stay in the world setting "presets" ({ id, name, data, card? }); the Acts (world setting "acts") only say which scenes are in which Act and in what
// order: [{ id, name, scenes: [scene id, ...] }]. Every scene is in exactly one Act.
// The rules are here with no Foundry in them.

export const UNSORTED = "Unsorted";

const str = (v, max = 60) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * The Acts read back safely against the scenes that exist (`presets`). A scene that is gone is left out; a scene in two Acts stays in the first; a scene in none goes to Unsorted
 * (made if needed). Acts keep their order.
 */
export function normalizeActs(raw, presets = [], { makeId = () => `act${Math.random().toString(36).slice(2, 10)}` } = {}) {
  const exists = new Set((presets ?? []).map((p) => p?.id).filter(Boolean));
  const seen = new Set();
  const acts = [];
  for (const a of Array.isArray(raw) ? raw : []) {
    if (!a || typeof a !== "object") continue;
    const scenes = [];
    for (const id of Array.isArray(a.scenes) ? a.scenes : []) {
      if (typeof id !== "string" || !exists.has(id) || seen.has(id)) continue;
      seen.add(id);
      scenes.push(id);
    }
    acts.push({ id: typeof a.id === "string" && a.id ? a.id : makeId(), name: str(a.name) || "Act", scenes });
  }
  const loose = (presets ?? []).map((p) => p?.id).filter((id) => id && !seen.has(id));
  if (loose.length) {
    let u = acts.find((a) => a.name === UNSORTED);
    if (!u) acts.push((u = { id: makeId(), name: UNSORTED, scenes: [] }));
    u.scenes.push(...loose);
  }
  return acts;
}

/** The first time (no Acts saved yet): every saved scene goes to Unsorted. Returns the Acts (empty when there are no saved scenes). */
export function migrateActs(presets = [], opts = {}) {
  return normalizeActs([], presets, opts);
}

/** The Act a scene is in (or null). */
export const actOf = (acts, sceneId) => (acts ?? []).find((a) => a.scenes.includes(sceneId)) ?? null;

/** A new Act at the end. */
export const addAct = (acts, act) => [...acts, { id: act.id, name: str(act.name) || "Act", scenes: [] }];

/** Rename an Act. */
export const renameAct = (acts, id, name) => acts.map((a) => (a.id === id && str(name) ? { ...a, name: str(name) } : a));

/** Delete an Act: its scenes are not deleted, they go to Unsorted (made if needed). */
export function deleteAct(acts, id, { makeId } = {}) {
  const gone = acts.find((a) => a.id === id);
  if (!gone) return acts;
  let rest = acts.filter((a) => a.id !== id);
  if (!gone.scenes.length) return rest;
  let u = rest.find((a) => a.name === UNSORTED);
  if (!u) {
    u = { id: makeId ? makeId() : `act${Date.now().toString(36)}`, name: UNSORTED, scenes: [] };
    rest = [...rest, u];
  }
  return rest.map((a) => (a.id === u.id ? { ...a, scenes: [...a.scenes, ...gone.scenes] } : a));
}

/** Put a scene into an Act (taking it out of the one it was in), at `index` (default: the end). */
export function placeScene(acts, sceneId, actId, index = null) {
  const out = acts.map((a) => ({ ...a, scenes: a.scenes.filter((s) => s !== sceneId) }));
  const target = out.find((a) => a.id === actId);
  if (!target) return acts;
  const at = index == null ? target.scenes.length : Math.max(0, Math.min(target.scenes.length, index));
  target.scenes.splice(at, 0, sceneId);
  return out;
}

/** Take a scene out of every Act (it is being deleted). */
export const dropScene = (acts, sceneId) => acts.map((a) => ({ ...a, scenes: a.scenes.filter((s) => s !== sceneId) }));

/** The scene Previous (-1) or Next (+1) goes to in an Act from `sceneId` (none showing: Next is the first), or null at either end. */
export function stepInAct(act, sceneId, dir) {
  const list = act?.scenes ?? [];
  if (!list.length) return null;
  const i = list.indexOf(sceneId);
  if (i < 0) return dir > 0 ? list[0] : null;
  return list[i + dir] ?? null;
}

/**
 * Does this scene play its title card when gone to? Its own switch (`card`), else only when title cards are on for scene changes (`cardsOn`, the strip's toggle, off by default)
 * and it has a title or a subtitle and its title card is on.
 */
export function sceneCard(preset, cardsOn = false) {
  if (typeof preset?.card === "boolean") return preset.card;
  if (!cardsOn) return false;
  const t = preset?.data?.transition ?? {};
  return t.enabled !== false && !!(t.title || t.subtitle);
}

/**
 * The people a scene brings when gone to. A scene saved with people brings them (those also on the stage now walk to their saved place); a scene saved with nobody keeps whoever is
 * on the stage now, where they stand. Returns { fg, groups, focusId }.
 */
export function castFor(scene, stage) {
  const saved = Array.isArray(scene?.fg) ? scene.fg : [];
  if (saved.length) return { fg: saved, groups: scene.groups, focusId: scene.focusId ?? null };
  const c = (x) => JSON.parse(JSON.stringify(x ?? null));
  return { fg: c(stage?.fg ?? []), groups: c(stage?.groups ?? []), focusId: stage?.focusId ?? null };
}

/** A saved scene with the people on the stage now (who, where, groups, spotlight), its background and the rest kept: what leaving it remembers. */
export function withPeople(preset, stage) {
  const c = (x) => JSON.parse(JSON.stringify(x ?? null));
  return { ...preset, data: { ...(preset?.data ?? {}), fg: c(stage?.fg ?? []), groups: c(stage?.groups ?? []), focusId: stage?.focusId ?? null } };
}

/** The picture a scene's chip shows: its background ({ src, kind }), or null. */
export const sceneThumb = (preset) => (preset?.data?.bg?.src ? { src: preset.data.bg.src, kind: preset.data.bg.kind || (/\.(webm|mp4|m4v|ogv)(\?|$)/i.test(preset.data.bg.src) ? "video" : "image") } : null);

/**
 * The seamless change of scene: people who are on the stage now AND in the scene coming in keep their place on the stage, so they walk to their new spot instead of leaving and coming
 * back. `incoming` is the new scene's people (changed in place: their ids become the matching people's ids now on the stage). Matched by Actor (or by token), else by the same picture.
 * Returns the map { old incoming id: id now }, for the spotlight and anything else that names them.
 */
export function matchCast(current = [], incoming = []) {
  const taken = new Set();
  const map = {};
  const keyed = (f, k) => (f?.[k] ? String(f[k]) : "");
  const pick = (f, k) => {
    const key = keyed(f, k);
    if (!key) return null;
    return current.find((c) => !taken.has(c.id) && keyed(c, k) === key) ?? null;
  };
  // first the people with an Actor or a token, then plain pictures
  for (const pass of ["actorUuid", "tokenUuid", "src"]) {
    for (const f of incoming) {
      if (map[f.id] !== undefined) continue;
      if (pass === "src" && (f.actorUuid || f.tokenUuid)) continue;
      const hit = pick(f, pass);
      if (!hit) continue;
      taken.add(hit.id);
      map[f.id] = hit.id;
    }
  }
  // an incoming person whose id is the id of someone on the stage now (who is leaving) gets a new one: otherwise the leaving person's picture would turn into theirs
  const used = new Set(Object.values(map));
  for (const f of incoming) {
    if (map[f.id] !== undefined) continue;
    map[f.id] = used.has(f.id) || current.some((c) => c.id === f.id) ? `${f.id}x${Math.random().toString(36).slice(2, 6)}` : f.id;
    used.add(map[f.id]);
  }
  for (const f of incoming) f.id = map[f.id];
  return map;
}

/** What a saved scene keeps of the stage: everything that makes the scene, nothing that is the GM's own preference. */
export function sceneFromStage(s) {
  const c = (x) => JSON.parse(JSON.stringify(x ?? null));
  return { bg: c(s.bg), fg: c(s.fg ?? []), groups: c(s.groups ?? []), focusId: s.focusId ?? null, caption: c(s.caption), atmosphere: c(s.atmosphere), transition: { ...c(s.transition), play: null } };
}
