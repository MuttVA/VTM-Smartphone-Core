import { getGroupPresets, MODULE_ID, defaultState, getState, getLiveState, receiveState, onStateChange, commit, commitLive, getLibrary, isPreview, startPreview, sendPreview, discardPreview, faceTheMiddle } from "./state.js";
import { overlay } from "./overlay-instance.js";
import { TheaterPanel, addToStage, setBackground } from "./panel.js";
import { addToLibrary } from "./library.js";
import { actorEntry, tokenEntry, addManyToStage, figureOp } from "./cast.js";
import { EXT } from "./extension-registry.js";
import { API_VERSION, diffState, isEmptyDiff, setExt, getExt, cleanPatch } from "./extensions.js";
import { applyPreset } from "./groups.js";
import { defineSuiteEditor } from "./suite-view.js";
import { choicesFor, defaultPortraitOf, saveDefault, applyPortrait } from "./suite.js";
import { DEFAULT_ACCESS } from "./player-access.js";
import { registerSocket, requestOp, myCaps } from "./player-socket.js";
import { registerDraggableSetting, makeDraggable } from "./draggable.js";
import { defaultArrivals } from "./state.js";
import { dropEntries } from "./drop.js";
import { pickFile, pickPortraits } from "./library.js";
import { DEFAULT_CONFIG } from "./scenes/settings-core.js";
import { registerApplyAll } from "./scenes/apply-all.js";
import { addToShelf, normalizeShelf, shelvesItself } from "./actors.js";
import { registerBackstage } from "./backstage.js";
import { refreshLiveBar } from "./live-bar.js";
import { onCalendarChange, migrateToActs } from "./run-control.js";
import { trackRecent } from "./lib-view.js";
import { getSetList, addToSetList, goToItem, stepSetList, saveSetList, removeItem } from "./setlist.js";
import { getFolders } from "./state.js";
import { createFolder } from "./library.js";
import { VEGAS_MASTER } from "./folder-rules.js";
import { getMaster, allFolderChoices, sceneFolderFor, libFolderFor, ensureMasterFolders, masterFoldersOnce, guessFolder, resolveSaveFolder } from "./folders.js";
import { moodOf, setMood } from "./moods.js";
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


let PANEL = null;

/**
 * The public api (game.modules.get("minds-theater").api): what other modules, such as encounter and combat modules, build on. It exists from "init" (decorators, tabs, connect: attach early), and
 * is complete when the hook "mindsTheater.ready" fires (or call api.whenReady(fn)). apiVersion goes up only when something that exists is changed or removed: see the README, "For module authors".
 */
const API = {
  apiVersion: API_VERSION,
  ready: false,
  get version() {
    return game.modules.get(MODULE_ID)?.version;
  },
  whenReady(fn) {
    if (API.ready) fn(API);
    else Hooks.once("mindsTheater.ready", fn);
  },
  /** Is this api at least that version? */
  requires: (n) => API_VERSION >= Number(n),
  /** Decorations on every person on the stage: decorators.register("my-module.hp", { slot: "above", render: (f, ctx) => "<b>..</b>" }). */
  decorators: EXT.decorators,
  /** Tabs in the panel: tabs.register({ id: "my-module.encounter", label: "Encounter", icon: "fa-solid fa-swords", mount: (el, ctx) => {} }). */
  tabs: EXT.tabs,
  /** Say your module is attached: connect({ id: "my-module", title: "My Module", apiVersion: 1 }) gives { ok, message }; not ok means this Theater is too old for it. */
  connect(info) {
    const r = EXT.connect(info);
    if (!r.ok && game.user?.isGM) ui.notifications.error(r.message);
    return r;
  },
  connected: () => EXT.connected(),
  summary: () => EXT.summary()
};
EXT._changed = () => {
  overlay.redecorate?.();
  if (PANEL?.rendered) PANEL.render();
};

/** Tell other modules what changed on the stage (their hooks: see the README). */
function announce(prev, next, info) {
  Hooks.callAll("mindsTheater.stateChanged", next, info);
  const d = diffState(prev, next);
  if (isEmptyDiff(d)) return;
  for (const f of d.added) Hooks.callAll("mindsTheater.figureAdded", f, next, info);
  for (const f of d.removed) Hooks.callAll("mindsTheater.figureRemoved", f, next, info);
  for (const c of d.changed) Hooks.callAll("mindsTheater.figureChanged", c.figure, c.previous, next, info);
  if (d.spotlight) Hooks.callAll("mindsTheater.spotlightChanged", d.spotlight.to, d.spotlight.from, next, info);
  if (d.active) Hooks.callAll("mindsTheater.activeChanged", d.active.to, next, info);
}

/** Open the panel (GM). `tab` opens it on a tab ("scenes", "characters"...). The old "library" tab name still opens the Characters tab. */
export function openPanel({ tab } = {}) {
  if (!game.user.isGM) return ui.notifications.warn("Mind's Theater is run by the GM.");
  PANEL ??= new TheaterPanel();
  if (tab) PANEL.mtv.tab = tab === "library" ? "characters" : tab;
  PANEL.render({ force: true });
  return PANEL;
}

/* -------------------------------------------- */
/*  Settings                                    */
/* -------------------------------------------- */

Hooks.once("init", () => {
  game.modules.get(MODULE_ID).api = API;
  registerBackstage(); // the GM steps out while the players keep the theater (its keybinding is registered here, at init)
  game.settings.register(MODULE_ID, "state", {
    scope: "world", config: false, type: Object, default: defaultState(),
    onChange: (value) => receiveState(value)
  });
  game.settings.register(MODULE_ID, "library", {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => {
      if (PANEL?.rendered && PANEL.mtv.tab === "library") PANEL.render();
      follow("scenes")(); // the Scenes tab shows the Library's backdrops too
    }
  });
  // 0.26.0: Tonight's set list (setlist.js), and previews of scene pictures that have no thumbnail of their own (thumbs.js)
  game.settings.register(MODULE_ID, "setList", {
    scope: "world", config: false, type: Object, default: { items: [], at: -1 },
    onChange: (v) => {
      refreshLiveBar();
      follow("scenes")();
      Hooks.callAll("mindsTheater.setList", v);
    }
  });
  game.settings.register(MODULE_ID, "previews", {
    scope: "world", config: false, type: Object, default: {},
    onChange: () => follow("scenes")()
  });
  game.settings.register(MODULE_ID, "folders", {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => {
      if (PANEL?.rendered && PANEL.mtv.tab === "library") PANEL.render();
      follow("scenes")(); // the Scenes tab shows Library folders that hold backdrops
    }
  });
  // 0.27.0: the chronicle's master scene folders (folders.js; Las Vegas by Night's fifteen by default), made once; and each picture's mood (moods.js)
  game.settings.register(MODULE_ID, "masterFolders", { scope: "world", config: false, type: Array, default: VEGAS_MASTER.map((m) => m.name), onChange: () => follow("scenes")() });
  game.settings.register(MODULE_ID, "masterMade", { scope: "world", config: false, type: Number, default: 0 });
  game.settings.register(MODULE_ID, "moods", { scope: "world", config: false, type: Object, default: {}, onChange: () => follow("scenes")() });
  // The scene settings every new scene gets (no page for them any more since 0.24.0: whatever was ticked keeps being given, e.g. gridless)
  game.settings.register(MODULE_ID, "sceneConfig", { scope: "world", config: false, type: Object, default: DEFAULT_CONFIG() });
  game.settings.register(MODULE_ID, "sceneUseSettings", { scope: "client", config: false, type: Boolean, default: true });
  game.settings.register(MODULE_ID, "sceneMigrated", { scope: "world", config: false, type: Boolean, default: false });
  registerApplyAll();
  game.settings.register(MODULE_ID, "draft", { scope: "client", config: false, type: Object, default: null, nullable: true });
  game.settings.register(MODULE_ID, "presets", {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => {
      refreshLiveBar();
      if (PANEL?.rendered && !PANEL.element.contains(document.activeElement)) PANEL.render();
    }
  });
  // the Actors you have put in the Library's Actors (uuids): empty until you drag some in
  game.settings.register(MODULE_ID, "actorShelf", {
    scope: "world", config: false, type: Array, default: [],
    // an Actor put on the shelf from elsewhere (a new one, by itself) shows at once
    onChange: () => { if (PANEL?.rendered && !PANEL.element?.contains(document.activeElement)) PANEL.render(); }
  });
  game.settings.register(MODULE_ID, "autoShelf", {
    name: "Put new Actors on the Actors shelf",
    hint: "Every Actor made from now on (by hand or imported) is put on the Library's Actors shelf by itself. Helpers other modules make for their own use are left off.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "groupPresets", {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => {
      if (PANEL?.rendered && PANEL.mtv.tab === "groups" && !PANEL.element.contains(document.activeElement)) PANEL.render();
    }
  });
  game.settings.register(MODULE_ID, "arrivalPresets", { scope: "world", config: false, type: Array, default: [] });
  registerDraggableSetting();
  game.settings.register(MODULE_ID, "cardSize", { scope: "client", config: false, type: Number, default: 260 });
  // The pictures used last on this screen (the Library's "Used last" row)
  game.settings.register(MODULE_ID, "recentPics", { scope: "client", config: false, type: Array, default: [] });
  // Acts (saved scenes in named groups), which Act is open and which scene is showing, and the one-time move of saved scenes into Acts
  const redrawActs = () => {
    refreshLiveBar();
    if (PANEL?.rendered && !PANEL.element.contains(document.activeElement)) PANEL.render();
  };
  game.settings.register(MODULE_ID, "acts", { scope: "world", config: false, type: Array, default: [], onChange: redrawActs });
  game.settings.register(MODULE_ID, "actNow", { scope: "world", config: false, type: Object, default: {}, onChange: redrawActs });
  // A change of scene plays no title card unless switched on (the strip's clapperboard); scenes remember their people when left
  game.settings.register(MODULE_ID, "actTitleCards", { scope: "world", config: false, type: Boolean, default: false, onChange: redrawActs });
  game.settings.register(MODULE_ID, "scenesRememberPeople", {
    name: "Scenes remember their people",
    hint: "When you go from one saved scene to another, the scene you leave keeps who was on the stage and where they stood, so coming back brings them back. A scene saved with nobody keeps whoever is on the stage.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "actsMigrated", { scope: "world", config: false, type: Boolean, default: false });
  game.settings.register(MODULE_ID, "barWhenDown", {
    name: "The live bar while the theater is down",
    hint: "A small pill with the Act's scenes and Enter, so you can put a scene up straight from the map. Off: the bar only shows while the theater is up.",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: () => refreshLiveBar()
  });
  game.settings.register(MODULE_ID, "liveBar", {
    name: "The live bar",
    hint: "While the theater is up (or you are previewing it), a slim bar at the bottom of your screen for the spotlight, fading people, their portrait, the time of day and the Act's scenes. Only you see it.",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: () => refreshLiveBar()
  });
  game.settings.register(MODULE_ID, "uploadFolder", {
    name: "MINDSTHEATER.Settings.uploadFolder.name",
    hint: "MINDSTHEATER.Settings.uploadFolder.hint",
    scope: "world", config: true, type: String, default: "minds-theater"
  });
  game.settings.register(MODULE_ID, "showBubble", {
    name: "MINDSTHEATER.Settings.showBubble.name",
    hint: "MINDSTHEATER.Settings.showBubble.hint",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: (v) => (v ? createBubble() : document.getElementById("mt-bubble")?.remove())
  });
  // what players may do with their own portraits (the Display tab's "Players" box); the world setting, so it is the GM's
  game.settings.register(MODULE_ID, "playerAccess", {
    scope: "world", config: false, type: Object, default: DEFAULT_ACCESS(),
    onChange: () => {
      if (getState()) overlay.apply(getState());
      refreshPlayerBubble();
      if (PANEL?.rendered) PANEL.render();
    }
  });
  game.settings.register(MODULE_ID, "hideFigureIcons", {
    name: "MINDSTHEATER.Settings.hideFigureIcons.name",
    hint: "MINDSTHEATER.Settings.hideFigureIcons.hint",
    scope: "client", config: true, type: Boolean, default: false,
    onChange: () => overlay.apply(getState())
  });

  game.keybindings?.register(MODULE_ID, "openPanel", {
    name: "Open Mind's Theater",
    editable: [{ key: "KeyM", modifiers: ["Shift"] }],
    restricted: true,
    onDown: () => {
      openPanel();
      return true;
    }
  });
});

Hooks.once("ready", () => {
  masterFoldersOnce().catch((err) => console.warn(`${MODULE_ID} | master folders`, err));
  // Pick up an unfinished private preview after a reload
  const draft = game.user.isGM ? game.settings.get(MODULE_ID, "draft") : null;
  if (draft && typeof draft === "object" && Object.keys(draft).length) startPreview({ fromDraft: draft });
  const state = getState();
  overlay.mount();
  overlay.markPlayed(state);
  overlay.apply(state);
  let lastSeen = state;
  onStateChange((s, info) => {
    overlay.apply(s);
    updateBubble(s);
    refreshLiveBar();
    if (PANEL?.rendered && !PANEL.element.contains(document.activeElement)) PANEL.render();
    const prev = lastSeen;
    lastSeen = s;
    try { trackRecent(prev, s); } catch (err) { console.warn("minds-theater | couldn't note the pictures used", err); }
    announce(prev, s, info ?? {});
  });
  if (game.user.isGM && game.settings.get(MODULE_ID, "showBubble")) createBubble();
  registerSocket();
  refreshPlayerBubble();
  updateBubble(state);
  refreshLiveBar();
  migrateToActs().then(() => refreshLiveBar()).catch((err) => console.warn("minds-theater | couldn't move the saved scenes into Acts", err));
  // the time of day follows the chronicle Calendar's clock when a stage is set to — the calendar has no live "tick" event of its
  // own, so we catch up on its explicit changes (start/pause/advance/set) and poll gently while it runs on its own between them
  Hooks.on("updateSetting", (setting) => {
    if (setting?.key === "vtm-chronicle-phone-calendar.chronicleTime") onCalendarChange();
    if (setting?.key === "vtm-chronicle-phone-calendar.chronicleTime" || setting?.key === "vtm-chronicle-phone-weather.weatherState") overlay.refreshCaption();
  });
  setTimeout(() => onCalendarChange(), 500);
  setInterval(() => onCalendarChange(), 60000);
  // the caption's clock line, on every screen
  setInterval(() => overlay.refreshCaption(), 30000);

  const clone = (x) => foundry.utils.deepClone(x);
  const gm = (what) => {
    if (game.user.isGM) return true;
    ui.notifications.warn(`Mind's Theater: only the GM can ${what}.`);
    return false;
  };
  const patchFigure = (id, fn) => {
    if (!gm("change the stage")) return false;
    let found = false;
    commit((s) => {
      const f = s.fg.find((a) => a.id === id);
      if (!f) return;
      found = true;
      fn(f, s);
    });
    return found;
  };

  Object.assign(API, {
    open: openPanel,
    /**
     * The stage, for modules that run encounters on it. Reading works for everyone; changing it is the GM's.
     *   get({ live }) · figures() · figure(id) · figuresOfActor(uuid)        copies: change them with the calls below
     *   addActor(actor | uuid, { x, y, hidden, ext: { "my-module": {...} } })  puts them on the stage as their default portrait; gives the new ids
     *   update(id, { x, y, h, flip, state, name, mode, box, enter, ext: { "my-module": {...} } })   move or change one person (ext is merged: see ext.set)
     *   bindActor(id, actorUuid | null, { keepCurrentArt = true })   links/clears a figure's Actor; never touches its own art/crop unless keepCurrentArt:false
     *   move(id, { x, y }) · remove(id | [ids]) · spotlight(id | null) · clear()
     *   ext.get(id, moduleId) · ext.set(id, moduleId, data | null)           what your module keeps on a person; saved with the stage, on every screen
     */
    stage: {
      get: ({ live = false } = {}) => clone(live ? getLiveState() : getState()),
      figures: () => clone(getState().fg),
      figure: (id) => clone(getState().fg.find((f) => f.id === id) ?? null),
      figuresOfActor: (uuid) => clone(getState().fg.filter((f) => f.actorUuid === uuid)),
      addActor(actorOrUuid, opts = {}) {
        if (!gm("put someone on the stage")) return [];
        const actor = typeof actorOrUuid === "string" ? fromUuidSync(actorOrUuid) : actorOrUuid;
        const entry = actor ? actorEntry(actor) : null;
        if (!entry) return [];
        const before = new Set(getState().fg.map((f) => f.id));
        addManyToStage([entry], opts.x != null ? { x: Number(opts.x), y: Number(opts.y ?? 100) } : null);
        const ids = getState().fg.filter((f) => !before.has(f.id)).map((f) => f.id);
        if (opts.hidden || opts.ext) {
          for (const id of ids) {
            patchFigure(id, (f) => {
              if (opts.hidden) f.state = "hidden";
              for (const [mod, data] of Object.entries(opts.ext ?? {})) setExt(f, mod, data);
            });
          }
        }
        return ids;
      },
      update(id, patch = {}) {
        return patchFigure(id, (f, s) => {
          Object.assign(f, cleanPatch(patch));
          for (const [mod, data] of Object.entries(patch.ext ?? {})) setExt(f, mod, data);
          faceTheMiddle(s);
        });
      },
      /** Links (or clears, with a falsy actorUuid) a figure's actorUuid — deliberately its own method, not part of update()'s patch, since actorUuid is
       * excluded from UPDATABLE on purpose: a careless caller spreading a whole figure object into update()'s patch must never be able to re-link a
       * figure's identity by accident. keepCurrentArt (default true) never touches the figure's own src/crop/size/flip/box — only an explicit
       * keepCurrentArt:false would reach for the Actor's own portrait via applyPortrait, and nothing in this module calls it that way yet. */
      bindActor(id, actorUuid, { keepCurrentArt = true } = {}) {
        if (!gm("link this figure to an Actor")) return false;
        let actor = null;
        try {
          actor = actorUuid ? fromUuidSync(actorUuid) : null;
        } catch (err) {
          actor = null;
        }
        if (actorUuid && (!actor || actor.documentName !== "Actor")) {
          ui.notifications.warn("Mind's Theater: that isn't a valid Actor.");
          return false;
        }
        return patchFigure(id, (f) => {
          if (!actorUuid) {
            delete f.actorUuid;
            return;
          }
          f.actorUuid = actor.uuid;
          if (!keepCurrentArt) {
            const entry = actorEntry(actor);
            if (entry) applyPortrait(f, entry.portrait ?? { src: entry.src });
          }
        });
      },
      move: (id, { x, y } = {}) => API.stage.update(id, { x, y }),
      remove(idOrIds) {
        if (!gm("take people off the stage")) return;
        const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
        commit((s) => ids.forEach((id) => figureOp(s, id, "remove")));
      },
      spotlight(id = null) {
        if (!gm("move the spotlight")) return;
        commit((s) => {
          s.focusId = id && s.fg.some((f) => f.id === id) ? id : null;
          const f = s.fg.find((a) => a.id === s.focusId);
          if (f) f.state = "shown";
        });
      },
      clear() {
        if (!gm("clear the stage")) return;
        commit((s) => {
          s.fg = [];
          s.groups = [];
          s.focusId = null;
        });
      },
      ext: {
        get: (id, moduleId) => clone(getExt(getState().fg.find((f) => f.id === id), moduleId) ?? null),
        set: (id, moduleId, data) => patchFigure(id, (f) => setExt(f, moduleId, data))
      }
    },
    /** Open the Scenes tab (GM): openScenes(). */
    /** The saved groups: groups.list() gives them; groups.put("Party", { replace: true, arrive: "hidden", centerAt: 50 }) puts one on the stage by name (or id). */
    groups: {
      list: () => getGroupPresets(),
      put: (nameOrId, opts = {}) => {
        const preset = getGroupPresets().find((p) => p.id === nameOrId || p.name.toLowerCase() === String(nameOrId).toLowerCase());
        if (!preset) return ui.notifications.warn(`Mind's Theater: there is no saved group called "${nameOrId}".`);
        let result = null;
        commit((s) => {
          result = applyPreset(s, preset, opts);
        });
        return result;
      }
    },
    /** Open an Actor's portrait suite (GM): openSuite(actor | uuid). */
    openSuite: (actorOrUuid) => openSuite(actorOrUuid),
    openScenes: () => openPanel({ tab: "scenes" }),
    getState,
    /** Enter or leave the theater (with the title card if enabled). */
    enter: () => commitLive((s) => { s.active = true; s.transition.play = { id: foundry.utils.randomID(), at: Date.now(), mode: "enter" }; }),
    exit: () => commitLive((s) => { s.active = false; s.transition.play = { id: foundry.utils.randomID(), at: Date.now(), mode: "exit" }; }),
    /** Rehearse privately, then send it to everyone. */
    preview: () => startPreview(),
    send: (opts) => sendPreview(opts),
    discardPreview: () => discardPreview(),
    /** Change anything: api.update(s => { s.atmosphere.mist.color = "#b3263a"; }) */
    update: (fn) => commit(fn),
    setBackground: (src, name) => setBackground({ src, name }),
    addToStage: (src, name) => addToStage({ src, name }),
    addToLibrary: (srcs) => addToLibrary((Array.isArray(srcs) ? srcs : [srcs]).map((src) => ({ src }))),
    /**
     * Add pictures with their names and tags: addPictures([{ src, name, tags }], { folderName, folderPath }). With folderPath ("Downtown & Fremont Street / Casinos") or a top-level folderName they are filed in that Library folder (made if needed).
     * Returns how many were added (ones already in the Library are skipped).
     */
    addPictures: async (entries, { folderName = null, folderPath = null } = {}) => {
      let folder = null;
      if (folderPath && game.user.isGM) folder = await libFolderFor(folderPath);
      else if (folderName && game.user.isGM) folder = getFolders().find((f) => !f.parent && f.name === folderName)?.id ?? (await createFolder(folderName, null))?.id ?? null;
      return addToLibrary((Array.isArray(entries) ? entries : [entries]).filter((e) => e?.src).map((e) => ({ src: e.src, name: e.name, tags: Array.isArray(e.tags) ? e.tags.map(String) : [] })), { folder });
    },
    /** Tonight's set list: get(), add(item | items) with { src, name, kind: "backdrop" | "scene", sceneId? }, go(index), next(), prev(), remove(id), clear(), open(). */
    setList: {
      get: () => getSetList(),
      add: (items) => addToSetList(items),
      go: (index) => goToItem(index),
      next: () => stepSetList(1),
      prev: () => stepSetList(-1),
      remove: async (id) => saveSetList(removeItem(getSetList(), id)),
      clear: async () => saveSetList({ items: [], at: -1 }),
      open: () => openPanel({ tab: "scenes" })
    },
    /**
     * The Scenes tab's folders (one tree for Foundry scenes and Library backdrops; a folder is its path, "Downtown & Fremont Street / Casinos"):
     * list() [{ path, name, depth, master }] in order · master() [{ name, words }] · guess(text) the master folder a search belongs in, or "" ·
     * resolve(choice, { query, name }) "__guess__" or a path to a path · sceneFolder(path) / libraryFolder(path) the folder's id there, made if needed · ensureMaster()
     */
    folders: {
      list: () => allFolderChoices(),
      master: () => getMaster(),
      guess: (text) => guessFolder(text, getMaster()),
      resolve: (choice, opts = {}) => resolveSaveFolder(choice, { ...opts, master: getMaster() }),
      sceneFolder: (path) => sceneFolderFor(path),
      libraryFolder: (path) => libFolderFor(path),
      ensureMaster: () => ensureMasterFolders()
    },
    /** A picture's mood (its Jukebox music and light, applied when it becomes the backdrop): get(src), set(src, { time, tint, strength, music } | null). */
    moods: { get: (src) => moodOf(src), set: (src, mood) => setMood(src, mood) },
    library: getLibrary
  });
  API.ready = true;
  Hooks.callAll("mindsTheater.ready", API);
});

/* -------------------------------------------- */
/*  Floating bubble                             */
/* -------------------------------------------- */

function createBubble() {
  if (!game.user.isGM || document.getElementById("mt-bubble")) return;
  const b = document.createElement("div");
  b.id = "mt-bubble";
  b.setAttribute("role", "button");
  b.setAttribute("aria-label", "Open Mind's Theater");
  b.dataset.tooltip = "Mind's Theater (Shift+M)";
  b.innerHTML = `<i class="fa-solid fa-masks-theater"></i><span class="mt-bubble-dot"></span><button type="button" class="mt-drag-lock" data-tooltip="Lock in place"><i class="fa-solid fa-lock-open"></i></button>`;
  document.body.appendChild(b);

  const drag = makeDraggable(b, b, "gmBubble", {
    defaultX: 25, defaultY: Math.round(window.innerHeight * 0.8) - 26,
    onClick: () => {
      if (PANEL?.rendered && !PANEL.minimized) PANEL.close();
      else openPanel();
    }
  });
  wireLockButton(b, drag);
  b.addEventListener("contextmenu", (ev) => {
    // Right-click: quick enter/leave
    ev.preventDefault();
    const api = game.modules.get(MODULE_ID).api;
    if (isPreview()) api.send();
    else if (getLiveState().active) api.exit();
    else api.enter();
  });
  updateBubble(getState());
}

/** Wire a panel's own `.mt-drag-lock` button (added to its markup by the caller) to the `makeDraggable()` lock it already has. */
function wireLockButton(panel, drag) {
  const btn = panel.querySelector(".mt-drag-lock");
  if (!btn) return;
  const sync = () => (btn.innerHTML = drag.isLocked() ? '<i class="fa-solid fa-lock"></i>' : '<i class="fa-solid fa-lock-open"></i>');
  btn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  btn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    drag.setLocked(!drag.isLocked());
    sync();
  });
  sync();
}

/** The characters this player owns (what they can manage). */
function ownedActors() {
  const mine = chronicleActors().filter((a) => a.isOwner);
  const characters = mine.filter((a) => a.type === "character");
  return characters.length ? characters : mine;
}

/** The character this player manages: their assigned one (User Configuration) if they own it, else the only one they own; with several, they are asked. */
async function pickMyActor() {
  const char = game.user.character;
  if (char?.isOwner) return char;
  const list = ownedActors();
  if (list.length === 1) return list[0];
  if (!list.length) return null;
  const id = await foundry.applications.api.DialogV2.wait({
    window: { title: "My portraits" },
    content: "<p>Whose portraits?</p>",
    buttons: list.slice(0, 8).map((a) => ({ action: a.id, label: a.name, callback: () => a.id })),
    rejectClose: false
  }).catch(() => null);
  return id ? game.actors.get(id) : null;
}

/** A player's button for their portraits: there when the GM has allowed it and they own someone, gone when not. Click for a shelf of their portraits; drag to move it; lock it in place. */
function refreshPlayerBubble() {
  if (game.user.isGM) return;
  let b = document.getElementById("mt-player-bubble");
  if (!myCaps() || !ownedActors().length) {
    b?.remove();
    return;
  }
  if (b) return;
  b = document.createElement("div");
  b.id = "mt-player-bubble";
  b.setAttribute("role", "button");
  b.setAttribute("aria-label", "My portraits");
  b.dataset.tooltip = "My portraits";
  b.innerHTML = `<i class="fa-solid fa-image-portrait"></i><button type="button" class="mt-drag-lock" data-tooltip="Lock in place"><i class="fa-solid fa-lock-open"></i></button>`;
  document.body.appendChild(b);
  const drag = makeDraggable(b, b, "playerBubble", {
    defaultX: 25,
    defaultY: Math.round(window.innerHeight * 0.8) - 80,
    onClick: async () => {
      const actor = await pickMyActor();
      if (!actor) return ui.notifications.warn("Mind's Theater: ask your GM to set your character (User Configuration) or give you Owner on it, so you can manage your portraits.");
      if (myCaps()?.wear) togglePortraitShelf(actor, b);
      else openSuite(actor);
    }
  });
  wireLockButton(b, drag);
}

/** A small popover of `actor`'s portraits, anchored near `anchor`: click one to wear it (or, before they're on stage, to set it as their default). "Manage portraits…"
 * opens the full editor for adding, reordering or customizing. Toggles closed if already open for this same Actor. */
function togglePortraitShelf(actor, anchor) {
  const existing = document.getElementById("mt-shelf");
  if (existing) {
    const sameActor = existing.dataset.actor === actor.uuid;
    existing.remove();
    if (sameActor) return;
  }
  const onStageFig = getState().fg.find((f) => f.actorUuid === actor.uuid) ?? null;
  const def = defaultPortraitOf(actor);
  const entries = choicesFor(onStageFig, actor).map((e) => ({ ...e, current: onStageFig ? e.current : def?.key === e.key }));

  const panel = document.createElement("div");
  panel.id = "mt-shelf";
  panel.dataset.actor = actor.uuid;

  const rect = anchor.getBoundingClientRect();
  panel.style.left = `${Math.max(8, Math.min(window.innerWidth - 268, rect.right + 10))}px`;
  panel.style.top = `${Math.max(8, Math.min(window.innerHeight - 220, rect.top))}px`;

  const title = document.createElement("div");
  title.className = "mt-shelf-title";
  title.textContent = actor.name;
  panel.appendChild(title);

  const grid = document.createElement("div");
  grid.className = "mt-shelf-grid";
  for (const e of entries) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `mt-shelf-item${e.current ? " mt-current" : ""}`;
    item.dataset.tooltip = e.name;
    const img = document.createElement("img");
    img.src = e.src;
    img.alt = "";
    item.appendChild(img);
    item.addEventListener("click", async () => {
      if (onStageFig) requestOp({ op: "wear", figureId: onStageFig.id, src: e.src });
      else await saveDefault(actor, e.key === "portrait" ? "" : e.key);
      panel.remove();
    });
    grid.appendChild(item);
  }
  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "mt-shelf-empty";
    empty.textContent = "No portraits yet.";
    grid.appendChild(empty);
  }
  panel.appendChild(grid);

  const manage = document.createElement("button");
  manage.type = "button";
  manage.className = "mt-shelf-manage";
  manage.innerHTML = '<i class="fa-solid fa-sliders"></i> Manage portraits…';
  manage.addEventListener("click", () => {
    panel.remove();
    openSuite(actor);
  });
  panel.appendChild(manage);

  document.body.appendChild(panel);
  setTimeout(() => {
    const close = () => {
      panel.remove();
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", onKey, true);
    };
    const away = (ev) => {
      if (!panel.contains(ev.target) && !anchor.contains(ev.target)) close();
    };
    const onKey = (ev) => {
      if (ev.key === "Escape") close();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", onKey, true);
  });
}

function updateBubble(state) {
  const b = document.getElementById("mt-bubble");
  if (!b) return;
  const live = getLiveState();
  b.classList.toggle("mt-live", !!live.active);
  b.classList.toggle("mt-previewing", isPreview());
  b.dataset.tooltip = isPreview()
    ? "Mind's Theater — previewing privately. Right-click to send it to everyone"
    : live.active
    ? "Mind's Theater is live — click to open, right-click to leave"
    : "Mind's Theater — click to open, right-click to enter (Shift+M)";
}

/* Chat commands: /theater, /theater on, /theater off */
Hooks.on("chatMessage", (log, message) => {
  const m = String(message ?? "").trim().match(/^\/(theater|theatre|mt)\b\s*(\w*)/i);
  if (!m || !game.user.isGM) return;
  const arg = m[2].toLowerCase();
  const api = game.modules.get(MODULE_ID).api;
  if (arg === "on" || arg === "enter") api.enter();
  else if (arg === "off" || arg === "exit" || arg === "leave") api.exit();
  else openPanel();
  return false;
});

/* -------------------------------------------- */
/*  Actors & tokens → stage                     */
/* -------------------------------------------- */

let SuiteEditor = null;
const editors = new Map();

/** Open an Actor's portrait suite editor: the GM, or (once the GM has allowed it) the Actor's own owner. */
function openSuite(actorOrUuid) {
  if (!game.user.isGM && !myCaps()) return ui.notifications.warn("Mind's Theater: the GM has not given players access to their portraits.");
  const actor = typeof actorOrUuid === "string" ? fromUuidSync(actorOrUuid) : actorOrUuid;
  if (!actor || actor.documentName !== "Actor") return ui.notifications.warn("Mind's Theater: that person isn't an actor, so they have no portraits to keep.");
  if (!game.user.isGM && !actor.isOwner) return ui.notifications.warn("Mind's Theater: you can only change the portraits of your own characters.");
  SuiteEditor ??= defineSuiteEditor();
  let win = editors.get(actor.id);
  if (!win?.rendered) {
    win = new SuiteEditor(actor, {
      library: () => getLibrary(),
      entriesFromDrop: (ev) => dropEntries(ev),
      pickFile: () => pickFile(),
      pickPortraits: (anchor, opts) => pickPortraits(anchor, opts),
      // a player's screen cannot write the stage: it asks the GM's (which checks the portrait is theirs)
      useOnStage: (uuid, portrait) => {
        if (game.user.isGM) return commit((s) => s.fg.filter((f) => f.actorUuid === uuid).forEach((f) => applyPortrait(f, portrait)), { delay: 0 });
        for (const f of getState().fg.filter((a) => a.actorUuid === uuid)) requestOp({ op: "wear", figureId: f.id, src: portrait.src });
      },
      get caps() {
        return myCaps() ?? { wear: false, look: false, art: false };
      },
      arrivals: () => ({ ...defaultArrivals(), ...(getState().arrivals ?? {}) }),
      onStage: (uuid) => getState().fg.some((f) => f.actorUuid === uuid),
      wearing: (uuid) => new Set(getState().fg.filter((f) => f.actorUuid === uuid).map((f) => f.src))
    });
    editors.set(actor.id, win);
  }
  win.render({ force: true });
  return win;
}

function stageNote(n) {
  const live = getState().active;
  ui.notifications.info(`Mind's Theater: ${n === 1 ? "put on stage" : `${n} put on stage as a group`}${live ? "" : " (open the panel or enter the theater to see them)"}.`);
}

// Right-click an actor in the sidebar → Put on stage / Portraits…
function actorStageOptions(options) {
  const actorOf = (li) => {
    const el = li instanceof HTMLElement ? li : li?.[0];
    const id = el?.dataset?.entryId ?? el?.dataset?.documentId;
    const actor = id ? game.actors.get(id) : null;
    return actor?.flags?.["vtm-chronicle-core"]?.keptOut ? null : actor; // VtM Chronicle Core 0.9.0: kept out of the Chronicle
  };
  options.push(
    {
      name: "Put on stage (Mind's Theater)",
      icon: '<i class="fa-solid fa-masks-theater"></i>',
      condition: (li) => !!actorOf(li) && (game.user.isGM || (!!myCaps() && (myCaps().move || myCaps().wear) && !!actorOf(li)?.isOwner)),
      callback: (li) => {
        const actor = actorOf(li);
        if (game.user.isGM) {
          const e = actorEntry(actor);
          if (e) addManyToStage([e]), stageNote(1);
        } else if (actor) {
          requestOp({ op: "add-self", actorUuid: actor.uuid });
          ui.notifications.info(`Mind's Theater: putting ${actor.name} on the stage…`);
        }
      }
    },
    {
      name: "Portraits… (Mind's Theater)",
      icon: '<i class="fa-solid fa-image-portrait"></i>',
      condition: (li) => !!actorOf(li) && (game.user.isGM || (!!myCaps() && !!actorOf(li)?.isOwner)),
      callback: (li) => openSuite(actorOf(li))
    }
  );
}
Hooks.on("getActorContextOptions", (app, options) => actorStageOptions(options));
Hooks.on("getActorDirectoryEntryContext", (html, options) => actorStageOptions(options));

// Token HUD: a theater-masks button puts the token (or every selected token, as a group) on stage
Hooks.on("renderTokenHUD", (hud, html) => {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const col = root?.querySelector(".col.left") ?? root?.querySelector(".left");
  if (!col || col.querySelector(".mt-hud-stage")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "control-icon mt-hud-stage";
  btn.dataset.tooltip = "Put on the Mind's Theater stage (all selected tokens go on together as a group)";
  btn.innerHTML = '<i class="fa-solid fa-masks-theater"></i>';
  btn.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const token = hud.object ?? hud.token;
    const sel = canvas.tokens.controlled.length ? canvas.tokens.controlled : [token];
    const list = sel.includes(token) ? sel : [token];
    const entries = list.map((t) => tokenEntry(t.document)).filter(Boolean);
    if (!entries.length) return;
    addManyToStage(entries, null, { group: entries.length > 1 });
    stageNote(entries.length);
  });
  col.appendChild(btn);
});

// A button in the Scenes directory's header opens the Theater's Scenes tab
Hooks.on("renderSceneDirectory", (app, html) => {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const actions = root?.querySelector(".header-actions");
  if (!actions || actions.querySelector(".mt-open-scenes")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mt-open-scenes";
  button.innerHTML = '<i class="fa-solid fa-masks-theater"></i> Theater Scenes';
  button.dataset.tooltip = "Browse your scenes as backdrops in Mind's Theater";
  button.addEventListener("click", () => openPanel({ tab: "scenes" }));
  actions.append(button);
});

// A portrait suite or an Actor's default portrait was changed (in the portrait window): the Actors picker, if it is showing, shows the new default
Hooks.on("updateActor", (actor, changes) => {
  if (!changes?.flags?.[MODULE_ID] && !changes?.flags?.[`-=${MODULE_ID}`]) return;
  if (PANEL?.rendered && ["library", "stage", "groups", "characters"].includes(PANEL.mtv?.tab)) PANEL.render();
});

// The Scenes and Characters tabs follow the world: a scene or folder made, moved, renamed or deleted anywhere (the sidebar, Scene Scout) shows at once. Batched, so moving
// twenty scenes redraws once; not while you are typing in the panel.
let followTimer = null;
const follow = (tab) => () => {
  if (!PANEL?.rendered || PANEL.mtv?.tab !== tab) return;
  clearTimeout(followTimer);
  followTimer = setTimeout(() => {
    const typing = PANEL.element?.contains(document.activeElement) && document.activeElement?.matches?.("input[type=search], input[type=text], textarea");
    if (PANEL?.rendered && PANEL.mtv?.tab === tab && !typing) PANEL.render();
  }, 120);
};
for (const h of ["createScene", "updateScene", "deleteScene"]) Hooks.on(h, follow("scenes"));
// 0.29.0: a scene moved into a folder (from the Scenes tab, the sidebar or Scout) remembers when, so "Newest first" puts what you just dragged in on top
Hooks.on("preUpdateScene", (scene, changes) => {
  if (changes && "folder" in changes && (changes.folder ?? null) !== (scene.folder?.id ?? null)) foundry.utils.setProperty(changes, "flags.minds-theater.filedAt", Date.now());
});
for (const h of ["createActor", "deleteActor"]) Hooks.on(h, follow("characters"));
Hooks.on("updateActor", (actor, changes) => {
  if (["name", "img", "folder", "ownership", "sort"].some((k) => k in (changes ?? {})) || (actor.type === "group" && changes?.system)) follow("characters")();
});
for (const h of ["createFolder", "updateFolder", "deleteFolder"]) {
  Hooks.on(h, (folder) => follow(folder?.type === "Actor" ? "characters" : "scenes")());
}

Hooks.on("mindsTheaterBackstage", () => { if (PANEL?.rendered) PANEL.render(); });

// A new Actor goes on the Actors shelf by itself (the active GM writes it; one at a time, so several made together are all kept)
let shelving = Promise.resolve();
Hooks.on("createActor", (actor) => {
  try {
    if (!game.user.isGM || (game.users.activeGM && game.users.activeGM.id !== game.user.id)) return;
    if (!game.settings.get(MODULE_ID, "autoShelf") || !shelvesItself(actor)) return;
  } catch {
    return;
  }
  shelving = shelving.then(async () => {
    const r = addToShelf(normalizeShelf(game.settings.get(MODULE_ID, "actorShelf")), actor.uuid);
    if (r.added) await game.settings.set(MODULE_ID, "actorShelf", r.list);
  }).catch((err) => console.warn(`${MODULE_ID} | couldn't put the new Actor on the shelf`, err));
});
