// Foundry stand-ins for the browser smoke test (scenes-scout-smoke.mjs). Only what the Scenes tab and Scene Scout touch.
window.LOG = [];
const settings = new Map();
const regs = new Map();
window.SETTINGS = settings;
const hooks = {};
window.Hooks = {
  on: (n, f) => ((hooks[n] ??= []).push(f)),
  once: (n, f) => ((hooks[n] ??= []).push(f)),
  callAll: (n, ...a) => { LOG.push(["hook", n]); (hooks[n] ?? []).forEach((f) => f(...a)); },
  call: (n, ...a) => (hooks[n] ?? []).forEach((f) => f(...a))
};
window.foundry = {
  utils: { deepClone: (x) => structuredClone(x), randomID: () => Math.random().toString(36).slice(2, 12) },
  applications: {
    api: {
      DialogV2: {
        prompt: async (o) => { LOG.push(["prompt", o.window.title]); return window.PROMPT_ANSWER ?? null; },
        confirm: async (o) => { LOG.push(["confirm", o.window.title, o.content]); return !!window.CONFIRM_ANSWER; }
      },
      ApplicationV2: class {
        constructor() { this.options = this.constructor.DEFAULT_OPTIONS; this.element = null; }
        get rendered() { return !!this.element; }
        async render() {
          let first = false;
          if (!this.element) {
            first = true;
            this.element = document.createElement("div");
            this.element.id = this.options.id;
            this.element.className = this.options.classes.join(" ");
            this.element.style.cssText = "position:fixed;left:0;top:0;width:1040px;height:780px;display:flex;flex-direction:column";
            const wc = document.createElement("div");
            wc.className = "window-content";
            wc.style.cssText = "flex:1;min-height:0;overflow:hidden";
            this.element.append(wc);
            document.body.append(this.element);
            this.element.addEventListener("click", (ev) => {
              const t = ev.target.closest("[data-action]");
              const fn = t && this.options.actions[t.dataset.action];
              if (fn) fn.call(this, ev, t);
            });
          }
          this._replaceHTML(await this._renderHTML(), this.element.querySelector(".window-content"), {});
          if (first) this._onFirstRender?.();
          this._onRender?.();
          window.RENDERS = (window.RENDERS ?? 0) + 1;
          return this;
        }
        bringToFront() {}
      }
    }
  }
};
window.ui = { notifications: { info: (m) => LOG.push(["info", m]), warn: (m) => LOG.push(["warn", m]), error: (m) => LOG.push(["error", m]) } };
const coll = (arr) => Object.assign(arr, { contents: arr, get: (id) => arr.find((x) => x.id === id) });
const vegas = { id: "F1", name: "Las Vegas", type: "Scene", folder: null, sort: 0, contents: [] };
window.SCENES = coll([
  { id: "S1", name: "Fremont Street", navName: "", folder: vegas, levels: [{ background: { src: "pics/a.svg" } }], thumb: "pics/a.svg", active: true, flags: {}, activate: async () => LOG.push(["activate", "S1"]), view: async () => {}, update: async (d) => LOG.push(["sceneUpdate", d]), sheet: { render: () => {} } },
  { id: "S2", name: "Boulder Highway Motel", navName: "", folder: null, levels: [{ background: { src: "pics/b.svg" } }], thumb: "", active: false, flags: { "vtm-chronicle-scout": { scouted: true } }, activate: async () => {}, view: async () => {}, update: async () => {}, sheet: { render: () => {} } },
  { id: "S3", name: "Chapel", navName: "", folder: vegas, levels: [{ background: { src: "pics/c.svg" } }], thumb: "pics/c.svg", active: false, flags: {}, activate: async () => {}, view: async () => {}, update: async () => {}, sheet: { render: () => {} } }
]);
window.game = {
  world: { id: "test-world" },
  user: { isGM: true, id: "gm", can: () => false },
  users: { get: () => ({ isGM: true }), activeGM: { id: "gm" } },
  scenes: SCENES,
  folders: coll([vegas]),
  socket: { emit: (ch, msg) => LOG.push(["socket", ch, msg]), on: () => {} },
  modules: new Map(),
  settings: {
    register: (mod, key, data) => { regs.set(`${mod}.${key}`, data); if (!settings.has(`${mod}.${key}`)) settings.set(`${mod}.${key}`, structuredClone(data.default)); },
    get: (mod, key) => settings.get(`${mod}.${key}`),
    set: async (mod, key, v) => { settings.set(`${mod}.${key}`, structuredClone(v)); LOG.push(["set", `${mod}.${key}`]); regs.get(`${mod}.${key}`)?.onChange?.(v); return v; }
  }
};
game.modules.get = Map.prototype.get.bind(game.modules);
window.Scene = { updateDocuments: async (u) => LOG.push(["sceneUpdates", u]), deleteDocuments: async (ids) => LOG.push(["sceneDelete", ids]), create: async (d) => ({ id: "NEW", ...d, createThumbnail: async () => null, update: async () => {} }), metadata: {} };
window.Folder = { create: async (d) => ({ id: "NF", ...d }), deleteDocuments: async () => {} };
window.CONST = { GRID_TYPES: { GRIDLESS: 0 } };
window.fromUuidSync = () => null;
