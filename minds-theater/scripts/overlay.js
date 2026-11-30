import { MODULE_ID, commit, isPreview, boxOf, backOf, BOX_FRAMES, getState, ENTRANCES, figureLight, filterOf, movers, faceTheMiddle, groupTogether } from "./state.js";
import { addManyToStage, entriesFromDropData, isStageDropData, figureOp } from "./cast.js";
import { handleDrop, addToLibrary } from "./library.js";
import { imageUrlFromDrop, entryFromWebImage } from "./web-drop.js";
import { vtmCalendarApi, dateLine, clockLine } from "./calendar-link.js";
const capEsc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
import { choicesFor, actorOfFigure } from "./suite.js";
import { showPreview, hidePreview } from "./preview.js";
import { portraitGridHtml, wirePortraitGrid } from "./portrait-pick.js";
import { EXT } from "./extension-registry.js";
import { myCaps, iOwn, requestOp } from "./player-socket.js";
import { applyDecorations, resetDecorations } from "./decorations.js";

const CORNERS = ["tl", "tr", "bl", "br"];

/* Shadow Box frame: ONE solid vector shape — a thin ring around the picture with small four-point stars
   at the corners, top and bottom, and tiny ones at the sides — drawn as a single filled path. */
const STAR = (cx, cy, r, inner = 0.24) => {
  const pts = [];
  for (let k = 0; k < 8; k++) {
    const rr = k % 2 ? r * inner : r;
    const a = (k * Math.PI) / 4 - Math.PI / 2;
    pts.push(`${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `M${pts.join(" L")}Z`; // clockwise, so it joins the ring instead of punching a hole
};
/** Frame path for a box of the given aspect (height is always 1000 units). */
function framePath(aw, ah) {
  const H = 1000;
  const W = Math.round((H * (aw || 2)) / (ah || 3));
  const t = 5; // ring thickness: thin
  const g = 7; // small gap between picture and ring
  const o = g + t;
  // Ring: outer rectangle clockwise, inner rectangle counter-clockwise (a hole, with nonzero fill)
  const ring = `M${-o} ${-o} H${W + o} V${H + o} H${-o} Z M${-g} ${-g} V${H + g} H${W + g} V${-g} Z`;
  const m = g + t / 2; // stars sit on the ring's center line
  const stars = [
    STAR(-m, -m, 30), STAR(W + m, -m, 30), STAR(-m, H + m, 30), STAR(W + m, H + m, 30),
    STAR(W / 2, -m, 38, 0.2), STAR(W / 2, H + m, 38, 0.2),
    STAR(-m, H / 2, 18), STAR(W + m, H / 2, 18)
  ].join(" ");
  return { W, H, d: `${ring} ${stars}` };
}
function frameSVG(shape) {
  const [aw, ah] = String(shape || "2:3").split(":").map(Number);
  const { W, H, d } = framePath(aw, ah);
  return `<svg class="mt-frame-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="currentColor" fill-rule="nonzero"/></svg>`;
}
const FRAME_HTML = `<div class="mt-frame"></div>`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isVideo = (src, kind) => kind === "video" || /\.(webm|mp4|m4v|ogv)(\?|$)/i.test(src ?? "");

/* -------------------------------------------- */
/*  Mist texture                                */
/* -------------------------------------------- */

let NOISE_URL = null;

/** Soft tileable fractal noise, generated once, used as a mask so the mist looks wispy. */
function noiseTexture() {
  if (NOISE_URL) return NOISE_URL;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(size, size);
  const grid = (n) => {
    const g = new Float32Array(n * n);
    for (let i = 0; i < g.length; i++) g[i] = Math.random();
    return g;
  };
  const octaves = [
    { n: 4, w: 0.5, g: grid(4) },
    { n: 8, w: 0.25, g: grid(8) },
    { n: 16, w: 0.15, g: grid(16) },
    { n: 32, w: 0.1, g: grid(32) }
  ];
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      for (const o of octaves) {
        const fx = (x / size) * o.n;
        const fy = (y / size) * o.n;
        const x0 = Math.floor(fx) % o.n;
        const y0 = Math.floor(fy) % o.n;
        const x1 = (x0 + 1) % o.n;
        const y1 = (y0 + 1) % o.n;
        const sx = smooth(fx - Math.floor(fx));
        const sy = smooth(fy - Math.floor(fy));
        const a = o.g[y0 * o.n + x0];
        const b = o.g[y0 * o.n + x1];
        const c = o.g[y1 * o.n + x0];
        const d = o.g[y1 * o.n + x1];
        v += o.w * ((a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy);
      }
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * Math.min(1, Math.max(0, (v - 0.25) * 1.9)));
    }
  }
  ctx.putImageData(img, 0, 0);
  NOISE_URL = canvas.toDataURL("image/png");
  return NOISE_URL;
}

/* -------------------------------------------- */
/*  Overlay                                     */
/* -------------------------------------------- */

export class TheaterOverlay {
  constructor() {
    this.root = null;
    this.curtain = null;
    this.actorEls = new Map();
    this.bgKey = null;
    this.playedId = null;
    this.transitioning = false;
    this.visible = false;
    this.lastState = null;
    this.suspended = new Set();
  }

  /**
   * An add-on (such as Backstage) takes the screen over: while any owner has the stage suspended, the stage is hidden on this screen. `owner` is the caller's id, so two
   * callers don't undo each other.
   */
  suspend(owner, on = true) {
    if (on) this.suspended.add(String(owner));
    else this.suspended.delete(String(owner));
    this.root?.classList.toggle("mt-suspended", this.suspended.size > 0);
    document.body.classList.toggle("mt-stage-suspended", this.suspended.size > 0);
    if (this.lastState) this.#applyHideUi(this.lastState);
  }

  get isSuspended() {
    return this.suspended.size > 0;
  }

  mount() {
    if (this.root) return;
    const root = document.createElement("div");
    root.id = "minds-theater";
    root.className = "mt-root";
    root.setAttribute("aria-hidden", "true");
    root.innerHTML = `
      <div class="mt-world">
        <div class="mt-camera"><div class="mt-cam-drift">
          <div class="mt-bg"></div>
          <div class="mt-sky"></div>
          <div class="mt-fg"></div>
        </div></div>
      </div>
      <div class="mt-tint"></div>
      <div class="mt-flicker"></div>
      <div class="mt-mist">
        ${CORNERS.map((c) => `<div class="mt-mist-corner mt-${c}"><div class="mt-wisp mt-wisp-a"></div><div class="mt-wisp mt-wisp-b"></div></div>`).join("")}
        <div class="mt-lowfog"><div class="mt-wisp mt-wisp-a"></div><div class="mt-wisp mt-wisp-b"></div></div>
      </div>
      <div class="mt-vignette"></div>
      <div class="mt-preview-badge"><i class="fa-solid fa-eye"></i> PREVIEW — only you can see this</div>
      <div class="mt-letterbox mt-top"></div>
      <div class="mt-letterbox mt-bottom"></div>
      <div class="mt-caption"></div>`;
    root.style.setProperty("--mt-noise", `url("${noiseTexture()}")`);

    const curtain = document.createElement("div");
    curtain.id = "minds-theater-curtain";
    curtain.innerHTML = `<div class="mt-card"><div class="mt-card-title"></div><div class="mt-card-rule"></div><div class="mt-card-sub"></div><div class="mt-card-date"></div></div>`;

    // Sit right above the game board and below Foundry's interface, so the sidebar etc. stay usable unless hidden.
    const board = document.getElementById("board");
    const iface = document.getElementById("interface");
    const z = parseInt(board ? getComputedStyle(board).zIndex : "", 10);
    this.baseZ = Number.isFinite(z) ? z : 0;
    if (board?.parentElement) board.after(root);
    else if (iface?.parentElement) iface.parentElement.insertBefore(root, iface);
    else document.body.appendChild(root);
    document.body.appendChild(curtain);
    this.root = root;
    this.curtain = curtain;
    this.#bindGMDrag();
  }

  /* -------------------------------------------- */

  apply(state) {
    if (!state?.active && this._menu) this.#closeFigureMenu();
    this.mount();
    this.lastState = state;
    const r = this.root;
    const fade = Math.max(0.1, Number(state.display.fadeSeconds) || 1.2);
    r.style.setProperty("--mt-fade", `${fade}s`);
    r.classList.toggle("mt-cover-ui", !!state.display.coverUi);
    r.style.zIndex = state.display.coverUi ? "90" : String(this.baseZ ?? 0);
    r.classList.toggle("mt-is-gm", game.user.isGM);
    r.classList.toggle("mt-player-steer", !game.user.isGM && !!myCaps());
    r.classList.toggle("mt-hide-icons", !!game.settings.get(MODULE_ID, "hideFigureIcons"));
    r.classList.toggle("mt-preview", game.user.isGM && isPreview());
    r.style.setProperty("--mt-gm-opacity", game.user.isGM ? String(state.display.gmOpacity ?? 1) : "1");

    this.#applyBackground(state);
    this.#applyActors(state);
    this.#applyAtmosphere(state);
    this.#applyCaption(state);

    // Transitions
    const play = state.transition?.play;
    const fresh = play && play.id !== this.playedId && Math.abs(Date.now() - (play.at ?? 0)) < 20000;
    if (fresh) {
      this.playedId = play.id;
      if (state.transition.enabled === false && play.mode !== "replay") this.#setVisible(state.active);
      else this.runTransition(state, play.mode);
    } else if (!this.transitioning) {
      this.#setVisible(state.active);
    }
    this.#applyHideUi(state);
  }

  /** Mark a transition as already seen (used on page load so it doesn't replay). */
  markPlayed(state) {
    this.playedId = state.transition?.play?.id ?? null;
  }

  #setVisible(on) {
    this.visible = !!on;
    this.root.classList.toggle("mt-active", this.visible);
    document.body.classList.toggle("mt-theater-active", this.visible);
  }

  /* -------------------------------------------- */
  /*  Background                                  */
  /* -------------------------------------------- */

  #applyBackground(state) {
    const host = this.root.querySelector(".mt-bg");
    const bg = state.bg;
    const key = bg ? `${bg.src}|${bg.fit}|${bg.kenBurns}` : "none";
    if (bg) {
      const vid = host.querySelector(".mt-bg-layer:last-child video");
      if (vid) vid.muted = bg.muted !== false;
    }
    if (key === this.bgKey) return;
    const srcChanged = (this.bgKey?.split("|")[0] ?? "") !== (bg?.src ?? "none");
    this.bgKey = key;
    const current = host.querySelector(".mt-bg-layer:last-child");

    if (!srcChanged && current && bg) {
      current.classList.toggle("mt-contain", bg.fit === "contain");
      current.classList.toggle("mt-kenburns", !!bg.kenBurns);
      return;
    }
    const old = [...host.querySelectorAll(".mt-bg-layer")];
    if (bg?.src) {
      const layer = document.createElement("div");
      layer.className = "mt-bg-layer";
      layer.classList.toggle("mt-contain", bg.fit === "contain");
      layer.classList.toggle("mt-kenburns", !!bg.kenBurns);
      if (isVideo(bg.src, bg.kind)) {
        const v = document.createElement("video");
        v.src = bg.src;
        v.autoplay = true;
        v.loop = true;
        v.muted = bg.muted !== false;
        v.playsInline = true;
        v.addEventListener("loadeddata", () => v.play().catch(() => {}), { once: true });
        layer.appendChild(v);
      } else {
        const img = document.createElement("img");
        img.src = bg.src;
        img.alt = "";
        layer.appendChild(img);
      }
      host.appendChild(layer);
      requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.add("mt-in")));
    }
    for (const el of old) {
      el.classList.remove("mt-in");
      setTimeout(() => el.remove(), (Number(state.display.fadeSeconds) || 1.2) * 1000 + 200);
    }
  }

  /* -------------------------------------------- */
  /*  Foreground                                  */
  /* -------------------------------------------- */

  /** Camera: glide in on whoever is in the spotlight (and drift slowly while they hold it). */
  #applyCamera(state, focus) {
    const cam = this.root.querySelector(".mt-camera");
    if (!cam) return;
    const c = { on: true, zoom: 1.25, pan: 0.6, speed: 2.2, drift: true, ...(state.display.camera ?? {}) };
    this.root.style.setProperty("--mt-cam-speed", `${clamp(Number(c.speed) || 2.2, 0.2, 10)}s`);
    const key = !c.on || !focus || !state.active ? "off" : JSON.stringify([focus.id, focus.x, focus.y, focus.h, c.zoom, c.pan, c.speed, c.drift]);
    if (key === this._camKey) return; // nothing changed: let any slow push-in carry on
    this._camKey = key;
    clearTimeout(this._driftTimer);
    const speed = clamp(Number(c.speed) || 2.2, 0.2, 10);
    if (key === "off") {
      this.cam = { z: 1, tx: 0, ty: 0 };
      cam.style.transitionDuration = `${speed}s`;
      cam.style.transform = "translate(0%, 0%) scale(1)";
      return;
    }
    const z = clamp(Number(c.zoom) || 1.25, 1, 3);
    const pan = clamp(Number(c.pan ?? 0.6), 0, 1);
    // The spotlighted figure's middle, in % of the screen
    const fx = clamp(Number(focus.x ?? 50), 0, 100);
    const fy = clamp(Number(focus.y ?? 100) - Number(focus.h ?? 70) * 0.5, 0, 100);
    // Where it should end up on screen: part-way toward the center
    const sx = fx + (50 - fx) * pan;
    const sy = fy + (50 - fy) * pan;
    const place = (zz) => {
      // Never pull so far that the edge of the scene shows
      const tx = clamp(sx - zz * fx, 100 * (1 - zz), 0);
      const ty = clamp(sy - zz * fy, 100 * (1 - zz), 0);
      this.cam = { z: zz, tx, ty };
      cam.style.transform = `translate(${tx.toFixed(2)}%, ${ty.toFixed(2)}%) scale(${zz.toFixed(4)})`;
    };
    cam.style.transitionDuration = `${speed}s`;
    place(z);
    if (c.drift) {
      // Once there, keep creeping in very slowly while they hold the spotlight
      this._driftTimer = setTimeout(() => {
        cam.style.transitionDuration = "20s";
        place(z * 1.06);
      }, speed * 1000 + 50);
    }
  }

  /**
   * Entrance styles. "in" plays the arrival, "out" plays it backwards for a departure.
   * Uses the Web Animations API on top of everything else (floating, the stage curve), so nothing is overwritten.
   * Returns how long it takes (ms).
   */
  #playEntrance(el, f, state, dir) {
    const style = f.enter || state.arrivals?.entrance || "fade";
    if (dir === "out" && state.display.exitSame === false) return 0;
    const speed = clamp(Number(state.display.entranceSpeed ?? 1) || 1, 0.25, 4);
    const x = Number(f.x ?? 50);
    const h = Number(f.h ?? 70);
    let frames = null;
    let ms = 1000;
    let easing = "cubic-bezier(0.2, 0.75, 0.25, 1)";
    switch (style) {
      case "slide": {
        // Walk in from (or off toward) the nearer side of the stage
        const from = x <= 50 ? `${-(x + 25)}vw` : `${125 - x}vw`;
        frames = [
          { translate: `${from} 0`, opacity: 0 },
          { translate: `calc(${from} * 0.15) 0`, opacity: 1, offset: 0.7 },
          { translate: "0 0", opacity: 1 }
        ];
        ms = 1300;
        break;
      }
      case "rise":
        frames = [
          { translate: `0 ${Math.max(8, h * 0.25)}vh`, opacity: 0, filter: "blur(10px) brightness(0.5)" },
          { translate: "0 0", opacity: 1, filter: "blur(0px) brightness(1)" }
        ];
        ms = 1800;
        break;
      case "burst":
        frames = [
          { scale: "0.6", opacity: 0, filter: "brightness(3.2) blur(6px)" },
          { scale: "1.06", opacity: 1, filter: "brightness(2) blur(1px)", offset: 0.45 },
          { scale: "1", opacity: 1, filter: "brightness(1) blur(0px)" }
        ];
        ms = 950;
        easing = "cubic-bezier(0.3, 0.9, 0.3, 1)";
        this.#flash(el, f, dir === "in" ? 0 : 0.5 * ms / speed);
        break;
      case "shadow":
        frames = [
          { opacity: 0, filter: "brightness(0) blur(8px)" },
          { opacity: 0.85, filter: "brightness(0.15) blur(3px)", offset: 0.45 },
          { opacity: 1, filter: "brightness(1) blur(0px)" }
        ];
        ms = 2000;
        easing = "ease-out";
        break;
      case "drop":
        frames = [
          { translate: `0 ${-(h + 40)}vh`, opacity: 1 },
          { translate: "0 0", opacity: 1, offset: 0.62 },
          { translate: "0 -2.5vh", offset: 0.8 },
          { translate: "0 0" }
        ];
        ms = 1100;
        easing = "cubic-bezier(0.5, 0, 0.75, 0)";
        if (dir === "in") easing = "linear";
        break;
      default:
        return 0; // plain fade: the normal crossfade does it
    }
    ms /= speed;
    if (dir === "out" && style !== "drop") easing = "cubic-bezier(0.6, 0, 0.75, 0.3)"; // leaving: start slow, speed up
    if (dir === "out") frames = frames.slice().reverse().map((k, i, arr) => ({ ...k, offset: k.offset !== undefined ? 1 - k.offset : undefined }));
    // Translate/scale/filter add on top of floating and dimming; opacity takes over while it plays
    const anims = [];
    const motion = frames.map(({ opacity, ...rest }) => rest);
    const fades = frames.map(({ opacity, offset }) => (opacity === undefined ? { offset } : { opacity, offset }));
    try {
      if (motion.some((k) => Object.keys(k).some((p) => p !== "offset"))) anims.push(el.animate(motion.map(cleanKey), { duration: ms, easing, composite: "add", fill: "none" }));
      if (fades.some((k) => k.opacity !== undefined)) anims.push(el.animate(fades.map(cleanKey), { duration: ms, easing: dir === "in" ? "ease-out" : "ease-in", fill: dir === "out" ? "forwards" : "none" }));
    } catch (err) {
      console.warn("Mind's Theater | entrance animation failed", err);
    }
    if (dir === "in") {
      // Hold the normal fade-in back so the entrance is what you see
      el.style.transition = "none";
      requestAnimationFrame(() => (el.style.transition = ""));
    }
    if (dir === "out") anims.forEach((a) => a.finished.then(() => a.cancel()).catch(() => {}));
    return ms;
  }

  /** A soft flash of light where someone appears (burst entrance). */
  #flash(el, f, delay = 0) {
    const host = this.root.querySelector(".mt-fg");
    const h = Number(f.h ?? 70);
    const fl = document.createElement("div");
    fl.className = "mt-flash";
    fl.style.left = el.style.left;
    fl.style.top = `calc(${el.style.top} - ${h * 0.5}vh)`;
    fl.style.width = fl.style.height = `${h * 1.1}vh`;
    host.appendChild(fl);
    fl.animate(
      [
        { opacity: 0, transform: "translate(-50%, -50%) scale(0.2)" },
        { opacity: 1, transform: "translate(-50%, -50%) scale(0.9)", offset: 0.3 },
        { opacity: 0, transform: "translate(-50%, -50%) scale(1.5)" }
      ],
      { duration: 1100, delay, easing: "ease-out", fill: "both" }
    ).finished.finally(() => fl.remove());
  }

  /** Screen point → stage % (undoing the camera). */
  screenToStage(clientX, clientY) {
    const { z = 1, tx = 0, ty = 0 } = this.cam ?? {};
    return { x: ((clientX / window.innerWidth) * 100 - tx) / z, y: ((clientY / window.innerHeight) * 100 - ty) / z };
  }

  #applyActors(state) {
    const host = this.root.querySelector(".mt-fg");
    const fadeMs = (Number(state.display.fadeSeconds) || 1.2) * 1000;
    const seen = new Set();
    const focus = state.fg.find((f) => f.id === state.focusId && f.state === "shown");
    host.classList.toggle("mt-has-focus", !!focus);
    this.#applyCamera(state, focus);
    host.style.setProperty("--mt-dim", String(state.display.dimOthers ?? 0.45));
    host.style.setProperty("--mt-focus-zoom", String(state.display.focusZoom ?? 1.1));
    const float = Number(state.display.float ?? 0.8);
    host.style.setProperty("--mt-float", `${float}vh`);
    host.classList.toggle("mt-nofloat", !(float > 0));
    host.style.setProperty("--mt-focus-glow", state.display.focusGlow ?? "#ffd27a");

    this.latestFgState = state;
    this.latestFocus = focus;
    this.lastFig ??= new Map();
    // After the first paint, new arrivals get their entrance (a player joining mid-scene sees everyone already there)
    if (!this._bootTimer) this._bootTimer = setTimeout(() => (this._booted = true), 600);
    state.fg.forEach((f, i) => {
      seen.add(f.id);
      let el = this.actorEls.get(f.id);
      if (!el) {
        el = document.createElement("div");
        el.className = "mt-actor";
        el.dataset.id = f.id;
        el.dataset.fresh = "1";
        const media = isVideo(f.src, f.kind) ? document.createElement("video") : document.createElement("img");
        if (media.tagName === "VIDEO") {
          media.autoplay = true;
          media.loop = true;
          media.muted = true;
          media.playsInline = true;
        } else media.alt = "";
        media.className = "mt-actor-media";
        media.src = f.src;
        media.draggable = false;
        // Wrapper used by Shadow Box mode (it lays out as if absent in cut-out mode)
        const box = document.createElement("div");
        box.className = "mt-sbox";
        const pic = document.createElement("div");
        pic.className = "mt-sbox-pic";
        pic.appendChild(media);
        box.appendChild(pic);
        box.insertAdjacentHTML("beforeend", `<div class="mt-sbox-shade"></div>${FRAME_HTML}`);
        el.appendChild(box);
        const name = document.createElement("div");
        name.className = "mt-name";
        el.appendChild(name);
        // A raised hand: a player asking for the spotlight. The badge (seen by everyone, GM can click to dismiss it) and the request button (the owner only, to raise or lower it).
        const hand = document.createElement("div");
        hand.className = "mt-hand-badge";
        hand.dataset.tooltip = "Asking for the spotlight — click to dismiss";
        hand.innerHTML = '<i class="fa-solid fa-hand"></i>';
        hand.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        hand.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (!game.user.isGM) return;
          const id = el.dataset.id;
          commit((s) => {
            const fig = s.fg.find((a) => a.id === id);
            if (fig) fig.handRaised = false;
          });
        });
        el.appendChild(hand);
        const handBtn = document.createElement("button");
        handBtn.type = "button";
        handBtn.className = "mt-hand-request";
        handBtn.dataset.tooltip = "Ask for the spotlight";
        handBtn.innerHTML = '<i class="fa-solid fa-hand"></i>';
        handBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        handBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const fig = getState().fg.find((a) => a.id === el.dataset.id);
          if (fig && !game.user.isGM && myCaps()?.hand && iOwn(fig)) requestOp({ op: "hand", figureId: fig.id, on: !fig.handRaised });
        });
        el.appendChild(handBtn);
        // Quick portrait cycling: hover reveals small arrows that step through the suite without opening anything
        const prevBtn = document.createElement("button");
        prevBtn.type = "button";
        prevBtn.className = "mt-portrait-cycle mt-portrait-prev";
        prevBtn.dataset.tooltip = "Previous portrait";
        prevBtn.innerHTML = '<i class="fa-solid fa-chevron-left"></i>';
        prevBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        prevBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          cyclePortrait(el.dataset.id, -1);
        });
        el.appendChild(prevBtn);
        const nextBtn = document.createElement("button");
        nextBtn.type = "button";
        nextBtn.className = "mt-portrait-cycle mt-portrait-next";
        nextBtn.dataset.tooltip = "Next portrait";
        nextBtn.innerHTML = '<i class="fa-solid fa-chevron-right"></i>';
        nextBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        nextBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          cyclePortrait(el.dataset.id, 1);
        });
        el.appendChild(nextBtn);
        host.appendChild(el);
        el.dataset.src = f.src;
        this.actorEls.set(f.id, el);
        // Start invisible, then let the state class fade it in
        // (use the newest state by then, in case it changed in between)
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const st = this.latestFgState ?? state;
          const k = st.fg.findIndex((a) => a.id === f.id);
          if (k < 0) return;
          const fo = st.focusId ? st.fg.find((a) => a.id === st.focusId && a.state !== "hidden") ?? null : null;
          this.#styleActor(el, st.fg[k], k, st, this.latestFocus !== undefined ? this.latestFocus : fo);
        }));
      } else {
        if (el.dataset.src !== f.src) {
          this.#swapPicture(el, f.src);
          el.dataset.src = f.src;
        }
        el.classList.remove("mt-leaving");
        this.#styleActor(el, f, i, state, focus);
      }
    });

    for (const [id, el] of this.actorEls) {
      if (seen.has(id)) {
        const fig = state.fg.find((a) => a.id === id);
        if (fig) this.lastFig.set(id, { ...fig });
        continue;
      }
      let exitMs = 0;
      if (this._booted && state.active && (el.classList.contains("mt-shown") || el.classList.contains("mt-receded"))) {
        exitMs = this.#playEntrance(el, this.lastFig?.get(id) ?? { x: parseFloat(el.style.left), h: parseFloat(el.style.height) }, state, "out") ?? 0;
      }
      el.classList.add("mt-leaving");
      el.classList.remove("mt-shown", "mt-receded", "mt-focus");
      setTimeout(() => {
        if (el.classList.contains("mt-leaving")) el.remove();
      }, Math.max(fadeMs, exitMs) + 200);
      this.actorEls.delete(id);
    }
  }

  /** Another picture for someone already on stage: the new one fades in over the old (a picture is only swapped outright for a video, or before the stage has settled). */
  #swapPicture(el, src) {
    const media = el.querySelector(".mt-actor-media");
    if (!media) return;
    const plain = () => { media.src = src; };
    if (!this._booted || media.tagName !== "IMG" || !media.src) return plain();
    const token = Symbol("swap");
    el._swap = token;
    const incoming = new Image();
    incoming.src = src;
    const go = () => {
      if (el._swap !== token || !el.isConnected) return plain();
      const ghost = media.cloneNode(false);
      ghost.classList.add("mt-ghost");
      ghost.removeAttribute("id");
      ghost.style.cssText = el.classList.contains("mt-boxed")
        ? "position:absolute;inset:0;width:100%;height:100%;pointer-events:none"
        : "position:absolute;left:50%;top:0;translate:-50% 0;height:100%;width:auto;pointer-events:none";
      media.parentElement.insertBefore(ghost, media);
      media.src = src;
      const ms = Math.max(200, (Number(this.latestFgState?.display?.fadeSeconds) || 1.2) * 450);
      media.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: "ease-in-out" });
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "ease-in-out", fill: "forwards" }).finished.finally(() => ghost.remove());
    };
    (incoming.decode?.() ?? Promise.resolve()).then(go, go);
  }

  /** The decorations other modules have registered: drawn on every screen, for every person. */
  #decorate(el, f, state, isFocus) {
    const entries = EXT.decorators.entries();
    if (!entries.length && !el._decoKeys?.size) return;
    applyDecorations(el, f, entries, { state, focus: !!isFocus, isGM: game.user.isGM, api: game.modules.get(MODULE_ID)?.api });
  }

  /** The registry changed: every person's decorations are drawn again. */
  redecorate() {
    for (const el of this.actorEls?.values?.() ?? []) resetDecorations(el);
    if (this.lastState) this.apply(this.lastState);
  }

  #styleActor(el, f, i, state, focus) {
    const isFocus = focus && focus.id === f.id;
    this.#decorate(el, f, state, isFocus);
    el.style.left = `${Number(f.x ?? 50)}%`;
    this.curveMax = Number(state.display.curve ?? 28);
    el.style.setProperty("--mt-curve", curveFor(Number(f.x ?? 50), this.curveMax));
    // Each figure floats at its own pace so they don't bob in sync
    if (!el.dataset.floatSet) {
      let hsh = 0;
      for (const ch of String(f.id)) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
      el.style.setProperty("--mt-float-dur", `${(4.2 + (hsh % 1000) / 400).toFixed(2)}s`);
      el.style.setProperty("--mt-float-delay", `-${((hsh >>> 10) % 5000) / 1000}s`);
      el.dataset.floatSet = "1";
    }
    // Each figure gets its own depth, so big and small figures bend alike
    el.style.setProperty("--mt-persp", `${Math.max(60, Number(f.h ?? state.display.defaultHeight ?? 70) * 2.4)}vh`);
    el.style.top = `${Number(f.y ?? 100)}%`;
    el.style.height = `${Number(f.h ?? state.display.defaultHeight ?? 70)}vh`;
    el.style.zIndex = String(isFocus ? 500 : (f.z ?? i) + 10);
    el.style.setProperty("--mt-flip", f.flip ? "-1" : "1");
    // Shadow Box
    const boxed = f.mode === "box";
    el.classList.toggle("mt-boxed", boxed);
    if (boxed) {
      const b = boxOf(f);
      const [aw, ah] = String(b.shape).split(":").map(Number);
      const frame = BOX_FRAMES[b.frame] ?? BOX_FRAMES.starlight;
      el.style.setProperty("--mt-bh", `${Number(f.h ?? state.display.defaultHeight ?? 70)}vh`);
      el.style.setProperty("--mt-ar", `${aw || 2} / ${ah || 3}`);
      el.style.setProperty("--mt-cx", `${clamp(Number(b.cropX), 0, 100)}%`);
      el.style.setProperty("--mt-cy", `${clamp(Number(b.cropY), 0, 100)}%`);
      el.style.setProperty("--mt-zoom", String(clamp(Number(b.zoom) || 1, 1, 4)));
      el.style.setProperty("--mt-shade", String(clamp(Number(b.shade ?? 0.85), 0, 1)));
      el.style.setProperty("--mt-fa", b.color || frame.a);
      el.style.setProperty("--mt-fb", frame.b);
      el.classList.toggle("mt-noframe", b.frame === "none");
      // behind a picture that is partly transparent: a color or a picture of the GM's own (otherwise the dark card)
      const back = backOf(b);
      const pic = el.querySelector(".mt-sbox-pic");
      if (pic) {
        pic.style.backgroundColor = back.kind === "color" ? back.color : "";
        pic.style.backgroundImage = back.kind === "image" ? `url("${String(back.src).replace(/["\\]/g, "\\$&")}")` : "";
      }
      if (el.dataset.frameShape !== String(b.shape)) {
        el.querySelector(".mt-frame").innerHTML = frameSVG(b.shape);
        el.dataset.frameShape = String(b.shape);
      }
    }
    // Entrance / exit styles: play when someone appears or disappears (not when a player joins mid-scene)
    const prevSt = el.dataset.st;
    const visible = (st) => st === "shown" || st === "receded";
    if (this._booted && state.active) {
      if (visible(f.state) && (prevSt === "hidden" || (prevSt === undefined && el.dataset.fresh))) this.#playEntrance(el, f, state, "in");
      else if (f.state === "hidden" && visible(prevSt)) this.#playEntrance(el, f, state, "out");
    }
    el.dataset.st = f.state;
    delete el.dataset.fresh;
    el.classList.toggle("mt-shown", f.state === "shown");
    el.classList.toggle("mt-receded", f.state === "receded");
    el.classList.toggle("mt-focus", !!isFocus);
    el.classList.toggle("mt-dimmed", !!focus && !isFocus && f.state === "shown");
    const mine = !game.user.isGM && this.#mayAct(f);
    el.classList.toggle("mt-mine", mine);
    // A player's own figure, faded out, is otherwise invisible and unclickable — there'd be nothing left to right-click to fade back in. A faint ghost, seen only on
    // their own screen (the figure's real state is still "hidden" for everyone else), keeps the way back reachable.
    el.classList.toggle("mt-mine-hidden", mine && f.state === "hidden");
    el.classList.toggle("mt-hand-raised", !!f.handRaised);
    const handBtn = el.querySelector(".mt-hand-request");
    if (handBtn) handBtn.dataset.tooltip = f.handRaised ? "Lower your hand" : "Ask for the spotlight";
    const name = el.querySelector(".mt-name");
    name.textContent = f.name ?? "";
    name.classList.toggle("mt-show-name", !!state.display.showNames && !!isFocus && !!f.name);
  }

  /** Can I (a player) do anything to this person? Only to my own, and only what the GM has allowed. */
  #mayAct(f) {
    if (game.user.isGM) return true;
    const caps = myCaps();
    return !!caps && (caps.move || caps.wear || caps.look) && iOwn(f);
  }

  /* -------------------------------------------- */
  /*  Atmosphere                                  */
  /* -------------------------------------------- */

  #applyAtmosphere(state) {
    const a = state.atmosphere;
    const L = a.light;
    const r = this.root;
    // The scene's light goes on the background; the portraits get a softer share (and allowance for the tint), so a dark scene does not wash them out
    r.querySelector(".mt-bg").style.filter = filterOf({ brightness: L.brightness ?? 1, contrast: L.contrast ?? 1, saturate: L.saturation ?? 1 });
    r.querySelector(".mt-fg").style.filter = filterOf(figureLight(L, state.display?.figureLight ?? 0.6));
    const tint = r.querySelector(".mt-tint");
    tint.style.background = L.tint ?? "#ffffff";
    tint.style.opacity = String(L.tintStrength ?? 0);
    tint.style.mixBlendMode = L.blend ?? "normal";
    r.querySelector(".mt-sky").style.background = L.sky && L.sky !== "none" ? L.sky : "transparent";
    r.querySelector(".mt-flicker").classList.toggle("mt-on", !!L.flicker);

    // Mist
    const m = a.mist;
    const mist = r.querySelector(".mt-mist");
    mist.style.setProperty("--mt-mist-color", m.color ?? "#9fc4ff");
    mist.style.setProperty("--mt-mist-density", String(m.on ? m.density ?? 0.55 : 0));
    const speed = Math.max(0.1, Number(m.speed) || 1);
    mist.style.setProperty("--mt-mist-dur", `${(38 / speed).toFixed(1)}s`);
    mist.style.setProperty("--mt-mist-drift", `${(70 / speed).toFixed(1)}s`);
    const reach = Math.max(10, Math.min(100, Number(m.reach) || 55));
    for (const c of mist.querySelectorAll(".mt-mist-corner")) {
      c.style.width = m.on ? `${reach * 0.9}vw` : "0vw";
      c.style.height = m.on ? `${reach * 1.1}vh` : "0vh";
    }
    mist.querySelector(".mt-lowfog").classList.toggle("mt-on", !!(m.on && m.lowFog));
    // Stop drawing the mist entirely once it has faded out
    clearTimeout(this._mistOffTimer);
    if (m.on) mist.classList.remove("mt-mist-off");
    else this._mistOffTimer = setTimeout(() => mist.classList.add("mt-mist-off"), 8000);

    r.querySelector(".mt-vignette").style.opacity = String(a.vignette ?? 0.45);
    const lb = Math.max(0, Math.min(20, Number(a.letterbox) || 0));
    r.querySelectorAll(".mt-letterbox").forEach((el) => (el.style.height = `${lb}vh`));
  }

  /** The caption again, with the clock's time (called when the Calendar or the weather changes, and every half minute). */
  refreshCaption() {
    if (this.root && this.lastState) this.#applyCaption(this.lastState);
  }

  #applyCaption(state) {
    const cap = this.root.querySelector(".mt-caption");
    // 0.25.0: under the place, the chronicle's time, date and weather from the Clock (caption.clock, on unless turned off). With no text of its own, the place is the backdrop's name.
    const live = state.caption?.clock !== false ? clockLine() : "";
    const place = state.caption?.text || (live ? state.bg?.name ?? "" : "");
    const show = !!state.caption?.show && !!(place || live);
    const html = `${place ? `<span class="mt-cap-place">${capEsc(place)}</span>` : ""}${live ? `<span class="mt-cap-clock">${capEsc(live)}</span>` : ""}`;
    if (cap.innerHTML !== html) cap.innerHTML = html;
    cap.style.fontFamily = cssFont(state.transition?.font);
    cap.style.color = state.transition?.color ?? "#f3e7c9";
    cap.classList.toggle("mt-on", show);
  }

  #applyHideUi(state) {
    const h = state.display.hideUi ?? {};
    const apply = this.visible && !this.isSuspended && (!game.user.isGM || h.forGM) && !(game.user.isGM && isPreview());
    const b = document.body.classList;
    for (const key of ["sidebar", "hotbar", "controls", "navigation", "players"]) b.toggle(`mt-hide-${key}`, apply && !!h[key]);
  }

  /* -------------------------------------------- */
  /*  Transition                                  */
  /* -------------------------------------------- */

  /**
   * Play the curtain + title card.
   * mode "enter": cover the canvas, reveal the stage. "exit": cover the stage, reveal the canvas.
   * "preview"/"replay": just play the card over whatever is showing.
   */
  async runTransition(state, mode = "enter") {
    if (this.transitioning) return;
    this.transitioning = true;
    const t = state.transition;
    const fade = Math.max(0.2, Number(t.fade) || 1.2) * 1000;
    const hold = Math.max(0, Number(t.hold) || 0) * 1000;
    const c = this.curtain;
    const title = mode === "exit" ? t.exitTitle ?? "" : t.title ?? "";
    const sub = mode === "exit" ? "" : t.subtitle ?? "";
    // the in-world date under the title (the chronicle Calendar's, at this moment; every screen reads the same world time)
    const date = mode !== "exit" && t.showDate ? dateLine(vtmCalendarApi()) : "";
    c.style.setProperty("--mt-curtain-fade", `${fade}ms`);
    c.style.background =
      t.curtain === "white" ? "#f4efe6" : t.curtain === "mist" ? state.atmosphere.mist.color : "#050307";
    c.classList.toggle("mt-light-curtain", t.curtain === "white");
    c.querySelector(".mt-card-title").textContent = title;
    c.querySelector(".mt-card-sub").textContent = sub;
    c.querySelector(".mt-card-rule").style.display = title && (sub || date) ? "" : "none";
    const dateEl = c.querySelector(".mt-card-date");
    if (dateEl) dateEl.textContent = date;
    c.style.setProperty("--mt-card-font", cssFont(t.font));
    c.style.setProperty("--mt-card-color", t.color ?? "#f3e7c9");

    try {
      c.classList.add("mt-on");
      await wait(fade);
      if (mode === "enter") this.#setVisible(true);
      if (mode === "exit") this.#setVisible(false);
      this.#applyHideUi(this.lastState ?? state);
      if (title || sub) {
        c.classList.add("mt-show-card");
        await wait(fade * 0.8 + hold);
        c.classList.remove("mt-show-card");
        await wait(fade * 0.6);
      } else await wait(250);
      c.classList.remove("mt-on");
      await wait(fade);
    } finally {
      this.transitioning = false;
      if (this.lastState && mode !== "preview" && mode !== "replay") this.#setVisible(this.lastState.active);
      this.#applyHideUi(this.lastState ?? state);
    }
  }

  /* -------------------------------------------- */
  /*  GM: drag actors directly on the stage       */
  /* -------------------------------------------- */

  /* ---------------- Right-click menu ---------------- */

  #closeFigureMenu() {
    hidePreview();
    this._menu?.remove();
    this._menu = null;
    if (this._menuOff) {
      this._menuOff();
      this._menuOff = null;
    }
  }

  #openFigureMenu(id, x, y) {
    this.#closeFigureMenu();
    const s = getState();
    const f = s.fg.find((a) => a.id === id);
    if (!f) return;
    const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const focus = s.focusId === id;
    const group = (s.groups ?? []).find((g) => g.id === f.group);
    const item = (op, icon, label, { value = "", danger = false, on = false, thumb = "" } = {}) =>
      `<button type="button" class="mt-ctx-item ${danger ? "mt-ctx-danger" : ""} ${on ? "mt-ctx-on" : ""}" data-op="${op}" data-value="${esc(value)}" ${thumb ? `data-preview="${esc(thumb)}"` : ""}><i class="${icon}"></i>${thumb ? `<img class="mt-ctx-thumb" src="${esc(thumb)}" alt="">` : ""}<span>${label}</span></button>`;
    const sub = (icon, label, inner) =>
      `<div class="mt-ctx-sub"><button type="button" class="mt-ctx-item mt-ctx-parent"><i class="${icon}"></i><span>${label}</span><i class="fa-solid fa-chevron-right mt-ctx-arrow"></i></button><div class="mt-ctx-flyout">${inner}</div></div>`;
    const sep = `<div class="mt-ctx-sep"></div>`;
    const actor = actorOfFigure(f);
    const wears = actor ? choicesFor(f, actor) : [];
    const isGM = game.user.isGM;
    const sizeLayer = sub("fa-solid fa-up-right-and-down-left-from-center", "Size &amp; layer",
      item("size-up", "fa-solid fa-plus", "Bigger") + item("size-down", "fa-solid fa-minus", "Smaller") + sep +
      item("front", "fa-solid fa-angles-up", "Bring to front") + item("back", "fa-solid fa-angles-down", "Send to back"));
    const entrance = sub("fa-solid fa-person-walking-arrow-right", "Entrance",
      Object.entries(ENTRANCES).map(([k, v]) => item("enter", (f.enter || "fade") === k ? "fa-solid fa-check" : "fa-regular fa-circle", esc(v), { value: k, on: (f.enter || "fade") === k })).join(""));
    const head = `<div class="mt-ctx-head">${group ? `<span class="mt-ctx-dot" style="background:${esc(group.color)}"></span>` : ""}${esc(f.name || "Someone")}${group ? `<span class="mt-ctx-group">${esc(group.name)}</span>` : ""}</div>`;
    const html = isGM
      ? [
          head,
          item("focus", focus ? "fa-regular fa-star" : "fa-solid fa-star", focus ? "Remove spotlight" : "Spotlight"),
          f.state === "hidden" ? item("show", "fa-solid fa-eye", "Fade in") : item("hide", "fa-solid fa-eye-slash", "Fade out"),
          item("recede", "fa-solid fa-circle-half-stroke", f.state === "receded" ? "Bring back from the background" : "Fade to the background"),
          sep,
          item("flip", "fa-solid fa-arrows-left-right", "Flip"),
          item("face-middle", f.faceMiddle ? "fa-solid fa-check" : "fa-regular fa-circle", "Always face the middle", { on: !!f.faceMiddle }),
          f.mode === "box" ? item("mode-cutout", "fa-solid fa-person", "Switch to Cut-out") : item("mode-box", "fa-regular fa-square", "Switch to Shadow Box"),
          actor
            ? sub("fa-solid fa-image-portrait", "Portrait",
                (wears.length ? portraitGridHtml(wears) + sep : "") + item("suite-edit", "fa-solid fa-pen", "Manage portraits…"))
            : "",
          sizeLayer,
          entrance,
          sub("fa-solid fa-link", "Group",
            item("group", f.group ? "fa-regular fa-circle" : "fa-solid fa-check", "No group", { value: "" }) +
            (s.groups ?? []).map((g) => item("group", f.group === g.id ? "fa-solid fa-check" : "fa-regular fa-circle", esc(g.name), { value: g.id })).join("") +
            item("group", "fa-solid fa-plus", "New group", { value: "__new" }) +
            (group ? sep + item("group-together", groupTogether(s, f.group) ? "fa-solid fa-check" : "fa-regular fa-circle", "Move together", { on: groupTogether(s, f.group) }) + item("group-show", "fa-solid fa-eye", "Fade the group in") + item("group-hide", "fa-solid fa-eye-slash", "Fade the group out") + item("group-remove", "fa-solid fa-users-slash", "Remove the whole group", { danger: true }) : "")),
          sep,
          item("as-arrival", "fa-solid fa-person-walking-arrow-right", "Use this look for new arrivals"),
          item("panel", "fa-solid fa-sliders", "Edit in the panel…"),
          sep,
          item("remove", "fa-solid fa-trash", "Remove from stage", { danger: true })
        ].join("")
      : (() => {
          // A player's own figure: just self-presentation, and only what the GM has allowed. No portrait (the hover arrows and the bubble's shelf already cover that), no
          // group and no director-only actions.
          const caps = myCaps() ?? {};
          return [
            head,
            caps.look ? (f.state === "hidden" ? item("show", "fa-solid fa-eye", "Fade in") : item("hide", "fa-solid fa-eye-slash", "Fade out")) : "",
            caps.look ? item("recede", "fa-solid fa-circle-half-stroke", f.state === "receded" ? "Bring back from the background" : "Fade to the background") : "",
            sep,
            caps.look ? item("flip", "fa-solid fa-arrows-left-right", "Flip") : "",
            caps.look ? sizeLayer : "",
            caps.look ? entrance : "",
            sep,
            actor ? item("suite-edit", "fa-solid fa-image-portrait", "Manage portraits…") : "",
            sep,
            caps.move ? item("remove", "fa-solid fa-trash", "Leave the stage", { danger: true }) : ""
          ].join("");
        })();
    const menu = document.createElement("div");
    menu.id = "mt-ctx";
    menu.innerHTML = html;
    document.body.appendChild(menu);
    // Keep it on screen
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(6, Math.min(x, window.innerWidth - r.width - 6))}px`;
    menu.style.top = `${Math.max(6, Math.min(y, window.innerHeight - r.height - 6))}px`;
    if (x + r.width * 2 > window.innerWidth) menu.classList.add("mt-ctx-left"); // flyouts open to the left near the right edge
    this._menu = menu;
    if (menu.querySelector(".mt-pgrid")) wirePortraitGrid(menu); // number keys 1-9 pick a portrait while the menu is open
    menu.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".mt-ctx-item[data-op]");
      if (!btn) return;
      const { op, value } = btn.dataset;
      this.#closeFigureMenu();
      if (op === "suite-edit") return game.modules.get(MODULE_ID).api?.openSuite?.(f.actorUuid);
      if (isGM) {
        if (op === "panel") return game.modules.get(MODULE_ID).api?.open?.();
        commit((st) => figureOp(st, id, op, value), { delay: 0 });
        return;
      }
      // a player's choice goes to the GM's screen, in player-access.js's own op vocabulary
      const req = { figureId: id };
      if (op === "flip") req.op = "flip";
      else if (op === "size-up" || op === "size-down") Object.assign(req, { op: "look", patch: { h: Math.max(15, Math.min(120, Number(f.h ?? 70) + (op === "size-up" ? 8 : -8))) } });
      else if (op === "show") Object.assign(req, { op: "state", state: "shown" });
      else if (op === "hide") Object.assign(req, { op: "state", state: "hidden" });
      else if (op === "recede") Object.assign(req, { op: "state", state: f.state === "receded" ? "shown" : "receded" });
      else if (op === "front" || op === "back") Object.assign(req, { op: "layer", dir: op });
      else if (op === "enter") Object.assign(req, { op: "enter", value });
      else if (op === "remove") req.op = "remove";
      else return;
      requestOp(req);
    });
    menu.addEventListener("contextmenu", (ev) => ev.preventDefault());
    // pointing at a portrait's name opens it large beside the menu
    menu.addEventListener("mouseover", (ev) => {
      const b = ev.target.closest?.("[data-preview]");
      if (b) showPreview(b.dataset.preview, b.closest(".mt-ctx-flyout") ?? menu);
      else hidePreview();
    });
    menu.addEventListener("mouseleave", hidePreview);
    // Sub-menus: keep them on screen (shift up if they'd run off the bottom)
    menu.querySelectorAll(".mt-ctx-sub").forEach((subEl) => {
      subEl.addEventListener("mouseenter", () => {
        const fly = subEl.querySelector(".mt-ctx-flyout");
        fly.style.top = "-6px";
        const fr = fly.getBoundingClientRect();
        const over = fr.bottom - (window.innerHeight - 6);
        if (over > 0) fly.style.top = `${-6 - over}px`;
      });
    });
    const away = (ev) => {
      if (!menu.contains(ev.target)) this.#closeFigureMenu();
    };
    const key = (ev) => {
      if (ev.key === "Escape") this.#closeFigureMenu();
    };
    setTimeout(() => {
      document.addEventListener("pointerdown", away, true);
      document.addEventListener("keydown", key, true);
      window.addEventListener("blur", away);
    });
    this._menuOff = () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", away);
    };
  }

  /** GM: drop actors, items or pictures straight onto the stage while the theater is up (the map never sees the drop). */
  #bindStageDrop() {
    if (this._stageDropBound) return;
    this._stageDropBound = true;
    const overStage = (ev) => {
      if (!game.user.isGM || !getState().active || !this.root?.isConnected) return false;
      if (this.suspended?.has?.("backstage")) return false; // backstage: the map is the GM's, a drop there is the map's
      const t = ev.target;
      if (!(t instanceof Element)) return false;
      // Over the map/stage area, not over a window, the sidebar or other interface
      if (t.closest(".application, .app, #sidebar, #ui-left, #ui-right, #ui-top, #ui-bottom, #mt-bubble, #hotbar, #players, #navigation")) return false;
      return t.id === "board" || !!t.closest("#board, #minds-theater");
    };
    window.addEventListener("dragover", (ev) => {
      if (!overStage(ev)) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = "copy";
    }, true);
    window.addEventListener("drop", async (ev) => {
      if (!overStage(ev)) return;
      const dt = ev.dataTransfer;
      let data = null;
      try {
        data = JSON.parse(dt.getData("text/plain"));
      } catch {}
      const files = dt.files?.length ? [...dt.files] : null;
      const webUrl = !files && !isStageDropData(data) ? imageUrlFromDrop(dt) : null;
      if (!files && !isStageDropData(data) && !webUrl) return; // not ours: let Foundry handle it
      ev.preventDefault();
      ev.stopImmediatePropagation();
      const st = getState();
      const h = Number(st.arrivals?.h ?? st.display.defaultHeight) || 70;
      // Center the figure on where it was dropped (figures stand on their feet, so add half their height)
      const pt = this.screenToStage(ev.clientX, ev.clientY);
      const at = { x: clamp(pt.x, -5, 105), y: clamp(pt.y + h / 2, 30, 110) };
      let entries;
      if (files) entries = await handleDrop(ev);
      else if (webUrl) {
        const e = await entryFromWebImage(webUrl);
        if (e) await addToLibrary([e]);
        entries = e ? [e] : [];
      } else entries = await entriesFromDropData(data);
      if (entries?.length) addManyToStage(entries, at);
    }, true);
  }

  #bindGMDrag() {
    this.#bindStageDrop();
    const host = this.root.querySelector(".mt-fg");
    let drag = null;
    // Mid-drag, not just on release, so a watcher sees the figure glide instead of snapping into place at the end.
    // Own throttle (not commit()'s debounce) so this actually reaches other screens promptly during the drag.
    const syncPosition = (members, { final = false } = {}) => {
      const pos = members.map((m) => ({ id: m.id, x: Math.round(parseFloat(m.el.style.left) * 10) / 10, y: Math.round(parseFloat(m.el.style.top) * 10) / 10 }));
      if (!pos.length) return;
      if (game.user.isGM) {
        commit((s) => {
          for (const p of pos) {
            const f = s.fg.find((a) => a.id === p.id);
            if (f) Object.assign(f, { x: p.x, y: p.y });
          }
          if (final) faceTheMiddle(s); // whoever faces the middle by themselves turns to face it from where they were dropped — once, at the end
        }, { delay: 0 });
      } else {
        requestOp({ op: "move", figureId: pos[0].id, x: pos[0].x, y: pos[0].y });
      }
    };
    host.addEventListener("pointerdown", (ev) => {
      const el = ev.target.closest(".mt-actor");
      if (!el || ev.button !== 0) return;
      const isGM = game.user.isGM;
      if (!isGM) {
        // a player moves (or, with Alt, crops) only their own person, and only if the GM has allowed it
        const mine = getState().fg.find((a) => a.id === el.dataset.id);
        const caps = myCaps();
        const cropping = ev.altKey && el.classList.contains("mt-boxed");
        if (!mine || !caps || !iOwn(mine) || !(cropping ? caps.look : caps.move)) return;
      }
      ev.preventDefault();
      el.setPointerCapture(ev.pointerId);
      if (ev.altKey && el.classList.contains("mt-boxed")) {
        // Alt+drag inside a Shadow Box: move the crop, not the box
        const s = getCropState(el);
        drag = { crop: true, el, id: el.dataset.id, startX: ev.clientX, startY: ev.clientY, ...s, moved: false };
        el.classList.add("mt-cropping");
        return;
      }
      // Everyone in the same group moves along, unless the group is set to move one at a time; hold Ctrl for the other of the two (GM only — a player only ever moves their own figure)
      const st = getState();
      const me = st.fg.find((a) => a.id === el.dataset.id);
      const ids = me && isGM ? movers(st, me, ev.ctrlKey).map((a) => a.id) : [el.dataset.id];
      const members = ids
        .map((mid) => this.actorEls.get(mid))
        .filter(Boolean)
        .map((mel) => ({ el: mel, id: mel.dataset.id, x: parseFloat(mel.style.left), y: parseFloat(mel.style.top) }));
      drag = { el, id: el.dataset.id, members, startX: ev.clientX, startY: ev.clientY, moved: false };
      for (const m of members) m.el.classList.add("mt-dragging");
    });
    host.addEventListener("pointermove", (ev) => {
      if (!drag) return;
      if (drag.crop) {
        const box = drag.el.querySelector(".mt-sbox").getBoundingClientRect();
        // Dragging right reveals more of the left side, like moving a photo behind a window
        const k = 100 / Math.max(40, Math.min(box.width, box.height)) / drag.zoom;
        drag.cx = clamp(drag.cx0 - (ev.clientX - drag.startX) * k, 0, 100);
        drag.cy = clamp(drag.cy0 - (ev.clientY - drag.startY) * k, 0, 100);
        drag.moved = true;
        drag.el.style.setProperty("--mt-cx", `${drag.cx}%`);
        drag.el.style.setProperty("--mt-cy", `${drag.cy}%`);
        return;
      }
      const camZ = this.cam?.z ?? 1; // when the camera is zoomed in, the stage moves less than the mouse
      const dx = ((ev.clientX - drag.startX) / window.innerWidth) * 100 / camZ;
      const dy = ((ev.clientY - drag.startY) / window.innerHeight) * 100 / camZ;
      if (Math.abs(dx) + Math.abs(dy) > 0.3) drag.moved = true;
      for (const m of drag.members) {
        const nx = clamp(m.x + dx, -10, 110);
        m.el.style.left = `${nx}%`;
        m.el.style.top = `${clamp(m.y + dy, 10, 140)}%`;
        m.el.style.setProperty("--mt-curve", curveFor(nx, this.curveMax ?? 28));
      }
      if (drag.moved) {
        const now = performance.now();
        if (!drag.lastSync || now - drag.lastSync >= 100) {
          drag.lastSync = now;
          syncPosition(drag.members, drag.actor);
        }
      }
    });
    const end = () => {
      if (!drag) return;
      if (drag.crop) {
        const { el, id, cx, cy, moved } = drag;
        el.classList.remove("mt-cropping");
        drag = null;
        if (!moved) return;
        const cropX = Math.round(cx * 10) / 10, cropY = Math.round(cy * 10) / 10;
        if (game.user.isGM) {
          commit((s) => {
            const f = s.fg.find((a) => a.id === id);
            if (f) f.box = { ...boxOf(f), cropX, cropY };
          });
        } else requestOp({ op: "look", figureId: id, patch: { box: { cropX, cropY } } });
        return;
      }
      const { members, moved } = drag;
      for (const m of members) m.el.classList.remove("mt-dragging");
      drag = null;
      if (!moved) return;
      syncPosition(members, { final: true });
    };
    host.addEventListener("pointerup", end);
    host.addEventListener("pointercancel", end);
    // Right-click someone: a menu of everything you can do to them
    host.addEventListener("contextmenu", (ev) => {
      const el = ev.target.closest(".mt-actor");
      if (!el) return;
      const f = getState().fg.find((a) => a.id === el.dataset.id);
      if (!f || !this.#mayAct(f)) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.#openFigureMenu(el.dataset.id, ev.clientX, ev.clientY);
    });
    // Double-click: spotlight. Shift+wheel: resize.
    host.addEventListener("dblclick", (ev) => {
      if (!game.user.isGM) return;
      const el = ev.target.closest(".mt-actor");
      if (!el) return;
      const id = el.dataset.id;
      commit((s) => {
        s.focusId = s.focusId === id ? null : id;
        const f = s.fg.find((a) => a.id === id);
        if (f && s.focusId === id) {
          f.state = "shown";
          f.handRaised = false; // spotlight granted — their raised hand is answered
        }
      });
    });
    host.addEventListener(
      "wheel",
      (ev) => {
        const el = ev.target.closest(".mt-actor");
        if (!el) return;
        const id = el.dataset.id;
        const isGM = game.user.isGM;
        if (!isGM) {
          const mine = getState().fg.find((a) => a.id === id);
          if (!mine || !myCaps()?.look || !iOwn(mine)) return;
        }
        const fig = getState().fg.find((a) => a.id === id);
        if (!fig) return;
        if (ev.altKey && el.classList.contains("mt-boxed")) {
          // Alt+wheel inside a Shadow Box: zoom the picture
          ev.preventDefault();
          const step = ev.deltaY < 0 ? 0.08 : -0.08;
          if (isGM) {
            commit((s) => {
              const f = s.fg.find((a) => a.id === id);
              if (f) {
                const b = boxOf(f);
                f.box = { ...b, zoom: Math.round(clamp((Number(b.zoom) || 1) + step, 1, 4) * 100) / 100 };
              }
            }, { delay: 120 });
          } else {
            const zoom = Math.round(clamp((Number(boxOf(fig).zoom) || 1) + step, 1, 4) * 100) / 100;
            this.#playerSteer(el, id, "zoom", zoom, () => el.style.setProperty("--mt-zoom", String(zoom)), { box: { zoom } });
          }
          return;
        }
        if (!ev.shiftKey) return;
        ev.preventDefault();
        const step = ev.deltaY < 0 ? 3 : -3;
        if (isGM) {
          commit((s) => {
            const f = s.fg.find((a) => a.id === id);
            if (f) f.h = clamp((Number(f.h) || 70) + step, 10, 160);
          });
        } else {
          const h = clamp((Number(this._steerH?.get(id) ?? fig.h) || 70) + step, 15, 120);
          this.#playerSteer(el, id, "h", h, () => (el.style.height = `${h}vh`), { h });
        }
      },
      { passive: false }
    );
  }

  /** A player's wheel steering of their own person: shown at once on their own screen, sent to the GM's screen once the wheel stops. */
  #playerSteer(el, id, kind, value, preview, patch) {
    preview();
    (this._steerH ??= new Map()).set(id, kind === "h" ? value : this._steerH.get(id));
    const pending = (this._steerT ??= new Map());
    const key = `${id}:${kind}`;
    clearTimeout(pending.get(key));
    pending.set(key, setTimeout(() => {
      pending.delete(key);
      this._steerH?.delete(id);
      requestOp({ op: "look", figureId: id, patch });
      setTimeout(() => this.lastState && this.apply(this.lastState), 1500);
    }, 220));
  }
}

/** Stage curve: people turn inward the further they stand from center, like standing on a curved stage. */
function curveFor(x, max) {
  const t = clamp((50 - x) / 50, -1, 1);
  // Rise quickly away from center, then level off: anyone well off to a side gets nearly the full turn,
  // so a figure at 20% and one at 90% look about equally curved
  const eased = Math.sign(t) * Math.sin((Math.abs(t) * Math.PI) / 2);
  return `${(eased * max).toFixed(2)}deg`;
}

/** Drop undefined offsets so keyframes are valid. */
function cleanKey(k) {
  const out = {};
  for (const [p, v] of Object.entries(k)) if (v !== undefined) out[p] = v;
  return out;
}

function getCropState(el) {
  return {
    cx0: parseFloat(el.style.getPropertyValue("--mt-cx")) || 50,
    cy0: parseFloat(el.style.getPropertyValue("--mt-cy")) || 30,
    zoom: parseFloat(el.style.getPropertyValue("--mt-zoom")) || 1
  };
}

function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n));
}

/** Step this one figure to the next or previous portrait of its Actor's suite (dir 1 or -1, wrapping). The GM does it; a player asks the GM's screen. Nothing if it cannot be done. */
function cyclePortrait(id, dir) {
  const fig = getState().fg.find((a) => a.id === id);
  if (!fig) return;
  const actor = actorOfFigure(fig);
  if (!actor) return;
  const isGM = game.user.isGM;
  if (!isGM && !(myCaps()?.wear && iOwn(fig))) return;
  const list = choicesFor(fig, actor);
  if (list.length < 2) return;
  const i = Math.max(0, list.findIndex((c) => c.current));
  const next = list[(i + dir + list.length) % list.length];
  if (isGM) commit((st) => figureOp(st, id, "portrait", next.src), { delay: 0 });
  else requestOp({ op: "wear", figureId: id, src: next.src });
}

export function cssFont(name) {
  if (!name) return `"Modesto Condensed", "Signika", serif`;
  return `"${String(name).replace(/"/g, "")}", "Signika", serif`;
}
