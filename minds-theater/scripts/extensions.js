// What other modules attach to: Mind's Theater is the core that encounter and combat modules require. They register things here (little decorations on each person on the stage, tabs in the panel,
// themselves as connected modules) and listen for what changes on the stage. The rules are here with no Foundry in them (see tools/extensions-test.mjs); main.js turns them into the public api.
//
// The contract is versioned: API_VERSION goes up only when something that exists is changed or removed. New things are added without changing it.

export const API_VERSION = 1;

/** The panel's own tabs: a module cannot take these ids. */
export const BUILTIN_TABS = ["stage", "library", "groups", "scenes", "atmosphere", "transition", "display"];
/** Where a decoration can sit on a person: above their head, below their feet, or over them (all of them, for hit numbers and the like). */
export const SLOTS = ["above", "below", "over"];

const ID = /^[a-z0-9][a-z0-9_-]*(\.[a-z0-9][a-z0-9_-]*)*$/i;

/** The stable id of a thing a module registers: "my-module.hp-bar". */
const checkId = (id, what) => {
  if (typeof id !== "string" || !ID.test(id)) throw new Error(`Mind's Theater | ${what} needs an id like "my-module.name" (letters, numbers, - and _, dots between parts); got ${JSON.stringify(id)}.`);
  return id;
};

/** Which module an id belongs to: the part before the first dot. */
export const ownerOf = (id) => String(id).split(".")[0];

/**
 * The registry. `onChange` is called when something is registered or taken away (the overlay draws again, the panel too). Nothing a module gives it can break the stage: a decoration that
 * throws is left out and reported once.
 */
export function createExtensions({ onChange = () => {}, report = (...a) => console.error(...a) } = {}) {
  const decorators = new Map();
  const tabs = new Map();
  const connected = new Map();
  const reported = new Set();
  const changed = () => {
    try {
      onChange();
    } catch (err) {
      report("Mind's Theater |", err);
    }
  };
  const once = (id, err) => {
    if (reported.has(id)) return;
    reported.add(id);
    report(`Mind's Theater | the decoration "${id}" threw and is left out until it works again:`, err);
  };
  const bySlotThenOrder = (a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) || a.order - b.order || a.id.localeCompare(b.id);

  return {
    API_VERSION,

    /**
     * A decoration on every person on the stage (drawn on every screen, so players see it too).
     *   slot     "above" | "below" | "over"
     *   order    smaller comes first within a slot (default 0)
     *   key(f, ctx)     (optional) a short string that changes when what is drawn should change; the default is what the module keeps on the person (`f.ext[yourModuleId]`).
     *   render(f, ctx)  returns HTML text, a DOM node, or null for nothing. `f` is the person, `ctx` is { state, focus, isGM, api }.
     */
    decorators: {
      register(id, spec = {}) {
        checkId(id, "A decoration");
        if (typeof spec.render !== "function") throw new Error(`Mind's Theater | the decoration "${id}" needs a render(figure, ctx) function.`);
        const slot = SLOTS.includes(spec.slot) ? spec.slot : "above";
        decorators.set(id, { id, owner: ownerOf(id), slot, order: Number(spec.order) || 0, key: typeof spec.key === "function" ? spec.key : null, render: spec.render });
        reported.delete(id);
        changed();
        return id;
      },
      unregister(id) {
        if (decorators.delete(id)) changed();
      },
      has: (id) => decorators.has(id),
      /** What the overlay draws, in order, each already safe to call: { id, slot, key(f, ctx), render(f, ctx) }. */
      entries() {
        return [...decorators.values()].sort(bySlotThenOrder).map((d) => ({
          id: d.id,
          slot: d.slot,
          key: (f, ctx) => {
            try {
              return String(d.key ? d.key(f, ctx) : JSON.stringify(f?.ext?.[d.owner] ?? null));
            } catch (err) {
              once(d.id, err);
              return "!";
            }
          },
          render: (f, ctx) => {
            try {
              return d.render(f, ctx) ?? null;
            } catch (err) {
              once(d.id, err);
              return null;
            }
          }
        }));
      },
      list: () => [...decorators.keys()]
    },

    /**
     * A tab in the Theater panel (GM). `{ id, label, icon, order, mount(el, ctx) }`: `icon` is a Font Awesome class ("fa-solid fa-swords"); `mount` fills `el` each time the panel is drawn,
     * with ctx = { state, api }. The id is "my-module.name", and cannot be one of the panel's own.
     */
    tabs: {
      register(spec = {}) {
        const id = checkId(spec.id, "A tab");
        if (BUILTIN_TABS.includes(id)) throw new Error(`Mind's Theater | "${id}" is one of the panel's own tabs.`);
        if (typeof spec.mount !== "function") throw new Error(`Mind's Theater | the tab "${id}" needs a mount(element, ctx) function.`);
        tabs.set(id, { id, label: String(spec.label ?? id), icon: String(spec.icon ?? "fa-solid fa-puzzle-piece"), order: Number(spec.order) || 0, mount: spec.mount });
        changed();
        return id;
      },
      unregister(id) {
        if (tabs.delete(id)) changed();
      },
      get: (id) => tabs.get(id) ?? null,
      list: () => [...tabs.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    },

    /**
     * A module says it is attached: `connect({ id, title, apiVersion })`. `apiVersion` is the version of this contract it was written for. Returns { ok, message }: not ok if the module needs
     * a newer contract than this Theater has (it should not carry on), with a message to show. Connected modules are listed in the panel's Display tab.
     */
    connect({ id, title, apiVersion = 1 } = {}) {
      checkId(id, "A connecting module");
      const need = Number(apiVersion) || 1;
      const ok = need <= API_VERSION;
      const message = ok ? "" : `${title || id} needs a newer Mind's Theater (it was written for api ${need}; this is api ${API_VERSION}). Update Mind's Theater.`;
      connected.set(id, { id, title: String(title || id), apiVersion: need, ok, message });
      changed();
      return { ok, message };
    },
    connected: () => [...connected.values()].sort((a, b) => a.title.localeCompare(b.title)),

    /** Things the registry is holding, for a quick look from the console. */
    summary: () => ({ apiVersion: API_VERSION, decorators: [...decorators.keys()], tabs: [...tabs.keys()], connected: [...connected.keys()] })
  };
}

// ---------------------------------------------------------------------------- what changed on the stage

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * What changed between two stage states, for the hooks: { added: [figure], removed: [figure], changed: [{ figure, previous }], spotlight: { from, to } | null, active: { from, to } | null }.
 * A figure counts as changed when anything about it is different (where it stands, what it wears, what a module keeps on it...).
 */
export function diffState(prev, next) {
  const before = new Map((prev?.fg ?? []).map((f) => [f.id, f]));
  const after = new Map((next?.fg ?? []).map((f) => [f.id, f]));
  const added = [...after.values()].filter((f) => !before.has(f.id));
  const removed = [...before.values()].filter((f) => !after.has(f.id));
  const changedFigures = [...after.values()].filter((f) => before.has(f.id) && !same(before.get(f.id), f)).map((f) => ({ figure: f, previous: before.get(f.id) }));
  const from = prev?.focusId ?? null;
  const to = next?.focusId ?? null;
  return {
    added,
    removed,
    changed: changedFigures,
    spotlight: from === to ? null : { from, to },
    active: !!prev?.active === !!next?.active ? null : { from: !!prev?.active, to: !!next?.active }
  };
}

/** True if nothing in a diff happened. */
export const isEmptyDiff = (d) => !d.added.length && !d.removed.length && !d.changed.length && !d.spotlight && !d.active;

// ---------------------------------------------------------------------------- what a module keeps on a person

/** What a module keeps on a person (`f.ext[moduleId]`), or undefined. */
export const getExt = (figure, moduleId) => figure?.ext?.[moduleId];

/**
 * Keep something on a person for a module (call inside commit()). It is saved with the stage, so every screen has it and it is there after a reload. `data` is merged over what is there; a
 * key set to null is taken away; `data` of null takes it all away. Keep it small and plain (it is saved in the world's settings with the stage).
 */
export function setExt(figure, moduleId, data) {
  if (!figure) return figure;
  checkId(moduleId, "A module");
  if (data === null) {
    if (figure.ext) {
      delete figure.ext[moduleId];
      if (!Object.keys(figure.ext).length) delete figure.ext;
    }
    return figure;
  }
  if (typeof data !== "object" || Array.isArray(data)) throw new Error("Mind's Theater | what a module keeps on a person is an object.");
  const merged = { ...(figure.ext?.[moduleId] ?? {}), ...data };
  for (const k of Object.keys(merged)) if (merged[k] === null) delete merged[k];
  figure.ext = { ...(figure.ext ?? {}), [moduleId]: merged };
  if (!Object.keys(figure.ext[moduleId]).length) delete figure.ext[moduleId];
  if (!Object.keys(figure.ext).length) delete figure.ext;
  return figure;
}

/** What `stage.update(id, patch)` may change on a person: these things, plus `ext` through setExt. Everything else (the id, the picture's kind...) is not changed this way. */
export const UPDATABLE = ["x", "y", "h", "flip", "faceMiddle", "flipBase", "state", "name", "mode", "box", "enter", "group", "src"];

/** The part of a patch that may be applied, as a plain object. */
export function cleanPatch(patch) {
  const out = {};
  for (const k of UPDATABLE) if (patch && Object.hasOwn(patch, k) && patch[k] !== undefined) out[k] = patch[k];
  if (out.state && !["shown", "hidden", "receded"].includes(out.state)) delete out.state;
  for (const k of ["x", "y", "h"]) if (k in out && !Number.isFinite(Number(out[k]))) delete out[k];
  for (const k of ["x", "y", "h"]) if (k in out) out[k] = Number(out[k]);
  return out;
}
