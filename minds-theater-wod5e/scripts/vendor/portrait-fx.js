/*
 * Mind's Theater Original FX — vendored and reworked for Battle Mode.
 * Source: "Minds_Theater_Original_FX_Library" (v0.1.0) — original procedural portrait effects, Canvas2D + additive Web Animations, synthesized Web Audio.
 * No video, image, network, or token dependencies. Rendering is local presentation only: no Actor/resource/roll writes.
 *
 * Kept as-is from the source package: the PortraitFX class (job/handle system, pause/seek/resume/cancel, bounded concurrency, conflict replacement, the RAF loop
 * that re-reads live portrait rects every frame so dragging/camera changes during playback don't leave an effect behind), the additive composite:"add" WAAPI card
 * motion (layers on top of Mind's Theater's own .mt-actor/.mt-actor-media transform instead of replacing it — that's what makes it safe to touch those elements
 * at all), and the zero-asset SynthAudio engine. None of that needed rewriting.
 *
 * Reworked: every drawing function and the shared drawing primitives, for materially richer visual quality (layered/gradient strokes, tapered blade arcs,
 * motion-blur-style travel trails, rim-lit multi-layer impacts) — the originals were functional but thin (a single stroke or flat ring per effect). Two presets
 * added beyond the original 20: "arrow" (Arrow/bolt) and "neutral" (the Auto-resolver's safe fallback). Every existing preset's id/role/outcome set/category is
 * unchanged, so nothing above this file (the catalog, the resolver, the broadcast payload) needs to know anything changed.
 */
export const VERSION = "0.2.0";

const definitions = [
  ["pistol", "Pistol", "Firearms", "A sharp muzzle flare, a fast tracer, and a compact contact spark.", 620, "#edbf7e", "attack", .38],
  ["rifle", "Rifle burst", "Firearms", "Three tightly timed flashes and ballistic streaks, one resolved action.", 820, "#ead4a1", "attack", .42],
  ["shotgun", "Shotgun", "Firearms", "A broad cone of streaks and a heavier, wider contact beat.", 800, "#e5af6d", "attack", .38],
  ["arrow", "Arrow / bolt", "Firearms", "A fletched shaft on a tight air-trail, ending in a focused puncture.", 700, "#cdd0a7", "attack", .5],
  ["slash", "Blade slash", "Close combat", "A tapered, curved steel arc with a trailing cut-light.", 700, "#c6d4dc", "attack", .43],
  ["thrust", "Blade thrust", "Close combat", "A narrow advancing point and a focused puncture accent.", 650, "#d7dfe3", "attack", .44],
  ["jab", "Quick strike", "Close combat", "A fast feint and a compact pressure impact.", 600, "#c4b8a9", "attack", .40],
  ["heavy", "Heavy strike", "Close combat", "Measured anticipation and a heavier, fractured contact.", 900, "#c69c6f", "attack", .45],
  ["claw", "Claw strike", "Close combat", "Three offset, naturalistic rakes within one presentation.", 800, "#b56c77", "attack", .44],
  ["bite", "Bite", "Close combat", "A close lunge and a brief fang-shaped contact — no cartoon mouth.", 850, "#a92c4a", "attack", .46],
  ["dodge", "Dodge", "Responses", "A short directional slip with a fading echo outline — a clear near miss.", 750, "#8ca4b1", "response", .44],
  ["block", "Deflection", "Responses", "An angled interception line and a glancing steel spark.", 760, "#b1bdc1", "response", .42],
  ["dominate", "Command", "Supernatural", "A cold eye-line and a closing geometric field of focus.", 1050, "#9aabb9", "influence", .52],
  ["presence", "Presence", "Supernatural", "A warm, slow attention-drawing halo and rising motes.", 1200, "#c09b76", "influence", .50],
  ["blood", "Blood sorcery", "Supernatural", "Curving crimson ribbons and an original geometric sigil.", 1200, "#b12549", "attack", .52],
  ["oblivion", "Oblivion", "Supernatural", "Connected shadow tendrils with a cold, faint edge-light.", 1300, "#716a9c", "attack", .53],
  ["self", "Self pulse", "Self & state", "A single local ripple with suspended, rising motes.", 1100, "#b44663", "self", .48],
  ["celerity", "Celerity", "Supernatural", "Directional afterimages, a short rush, exact restoration.", 850, "#88a9bb", "attack", .44],
  ["potence", "Potence", "Supernatural", "A compressed pressure wave and a fractured force accent.", 1000, "#c39865", "attack", .48],
  ["fortitude", "Fortitude", "Self & state", "A protective contour that catches and holds the light.", 1150, "#b1a479", "self", .48],
  ["form", "Form transition", "Self & state", "A veil of mist and a closing/reopening silhouette.", 1500, "#8c959d", "self", .50],
  ["obfuscate", "Obfuscate", "Supernatural", "A cold shimmer, edges dissolving toward translucency.", 1100, "#7b8a93", "self", .5],
  ["neutral", "Neutral fallback", "Self & state", "A quiet source emphasis and an abstract directional cue.", 550, "#9c968d", "attack", .45]
];

export const PRESETS = Object.freeze(definitions.map(function (d) {
  const role = d[6];
  return Object.freeze({
    id: d[0], label: d[1], category: d[2], description: d[3],
    duration: d[4], color: d[5], role: role, contact: d[7],
    outcomes: Object.freeze(role === "response" ? [d[0]] :
      role === "self" ? ["activate"] :
      role === "influence" ? ["hit", "resist"] : ["hit", "miss"])
  });
}));

const byId = new Map(PRESETS.map(function (p) { return [p.id, p]; }));
export const clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
const finite = function (v, fallback) { return Number.isFinite(Number(v)) ? Number(v) : fallback; };
const lerp = function (a, b, t) { return a + (b - a) * t; };
const segment = function (t, a, b) { return clamp((t - a) / Math.max(.0001, b - a), 0, 1); };
const ease = function (t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); };
const bell = function (t) { return Math.sin(Math.PI * clamp(t, 0, 1)); };
const rgba = function (hex, alpha) {
  const n = parseInt(hex.replace("#", ""), 16);
  return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + clamp(alpha, 0, 1) + ")";
};

export function seededRandom(seed) {
  let value = (finite(seed, 1) >>> 0) || 1;
  return function () {
    value += 0x6D2B79F5;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function directionBetween(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  return len > .01 ? { x: dx / len, y: dy / len, length: len } : { x: 1, y: 0, length: 0 };
}

function center(r) { return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
function borderPoint(r, direction, inset) {
  const c = center(r), hw = Math.max(1, r.width / 2 - inset), hh = Math.max(1, r.height / 2 - inset);
  const k = Math.min(Math.abs(direction.x) > .001 ? hw / Math.abs(direction.x) : Infinity,
    Math.abs(direction.y) > .001 ? hh / Math.abs(direction.y) : Infinity);
  return { x: c.x + direction.x * k, y: c.y + direction.y * k };
}
function point(a, b, t) { return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) }; }
function roundRect(ctx, r, pad, radius) {
  const x = r.x - pad, y = r.y - pad, w = r.width + pad * 2, h = r.height + pad * 2;
  const k = Math.min(radius, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + w - k, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + k); ctx.lineTo(x + w, y + h - k);
  ctx.quadraticCurveTo(x + w, y + h, x + w - k, y + h); ctx.lineTo(x + k, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - k); ctx.lineTo(x, y + k);
  ctx.quadraticCurveTo(x, y, x + k, y); ctx.closePath();
}

/* ---------------- shared drawing primitives (reworked for richer layering) ---------------- */

// True additive ("lighter") compositing for every primitive that represents light itself — glows, sparks, rim rings, bright travel trails — is the single
// biggest lever for making these read as actual light/energy instead of flat translucent shapes stacking into mud. Reserved for primitives that are always
// used with bright/accent colors in practice (verified against every call site below); taper()/line() stay normal-blend since they're also used for things
// meant to look like solid dark matter (Oblivion's tendrils, blood ribbons), where additive would wrongly wash them out against a dark stage.
function glow(ctx, p, radius, color, alpha) {
  if (radius <= 0 || alpha <= 0) return;
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
  g.addColorStop(0, rgba(color, alpha)); g.addColorStop(.25, rgba(color, alpha * .48));
  g.addColorStop(1, rgba(color, 0)); ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2); ctx.fill(); ctx.restore();
}
function line(ctx, a, b, color, width, alpha, blur) {
  if (alpha <= 0) return;
  ctx.save(); ctx.strokeStyle = rgba(color, alpha); ctx.lineWidth = width;
  ctx.lineCap = "round"; ctx.shadowBlur = blur || 0; ctx.shadowColor = color;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.restore();
}
/** A line whose stroke fades from `colorA` (at `a`) to `colorB` (at `b`, usually transparent) — the basic unit for a motion-blur-style travel trail. Additive:
 * every call site uses it for a bright tracer/afterimage, never a dark shape. */
function streak(ctx, a, b, colorA, colorB, width, alpha, blur) {
  if (alpha <= 0) return;
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
  g.addColorStop(0, rgba(colorA, alpha)); g.addColorStop(1, rgba(colorB, 0));
  ctx.strokeStyle = g; ctx.lineWidth = width; ctx.lineCap = "round";
  ctx.shadowBlur = blur || 0; ctx.shadowColor = colorA;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.restore();
}
/** A short N-ray star-burst, additive — the "lens flare" accent at a muzzle flash or a hit, the thing that reads as a genuine burst of light rather than a
 * circle. Rays alternate a hot white core and the preset's own color for a layered, less uniform look. */
function flare(ctx, p, radius, color, alpha, rays) {
  if (radius <= 0 || alpha <= 0) return;
  ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.translate(p.x, p.y);
  const n = rays || 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ctx.save(); ctx.rotate(a);
    const g = ctx.createLinearGradient(0, 0, radius, 0);
    const hot = i % 2 === 0;
    g.addColorStop(0, rgba(hot ? "#fffaf0" : color, alpha)); g.addColorStop(1, rgba(color, 0));
    ctx.strokeStyle = g; ctx.lineWidth = hot ? 1.6 : .9; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(radius, 0); ctx.stroke(); ctx.restore();
  }
  ctx.restore();
}
/** A stroke whose width tapers from `w0` to `w1` along a short curve through 2-4 points — the unit for blade arcs, tendrils, and ribbons that shouldn't read as
 * a constant-width wire. Draws as a sequence of short segments, each a hair narrower than the last. */
function taper(ctx, pts, w0, w1, color, alpha, blur) {
  if (alpha <= 0 || pts.length < 2) return;
  ctx.save(); ctx.strokeStyle = rgba(color, alpha); ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.shadowBlur = blur || 0; ctx.shadowColor = color;
  for (let i = 0; i < pts.length - 1; i++) {
    const t = i / (pts.length - 1);
    ctx.lineWidth = lerp(w0, w1, t);
    ctx.beginPath(); ctx.moveTo(pts[i].x, pts[i].y); ctx.lineTo(pts[i + 1].x, pts[i + 1].y); ctx.stroke();
  }
  ctx.restore();
}
function ring(ctx, p, radius, color, alpha, width) {
  if (alpha <= 0 || radius <= 0) return;
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  ctx.strokeStyle = rgba(color, alpha); ctx.lineWidth = width || 1;
  ctx.shadowBlur = (width || 1) * 2.5; ctx.shadowColor = color;
  ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
}
/** One spark: a short bright core line plus a tiny glowing tip, rather than a single flat segment — reads as a fleck of light in motion, not a wire. */
function spark(ctx, p, angle, dist, width, color, alpha, job) {
  if (alpha <= 0) return;
  const ux = Math.cos(angle), uy = Math.sin(angle);
  const tip = { x: p.x + ux * dist, y: p.y + uy * dist };
  streak(ctx, p, tip, "#f8f1e4", color, width, alpha, 3 * job.scale);
  glow(ctx, tip, width * 2.2, color, alpha * .7);
}
/** A richer multi-layer impact: a hot core flash, a crisp thin rim ring (the "rim light" the plan calls for) layered over the original soft ring, and a spray
 * of true sparks (core+tip+glow each, via spark()) instead of flat line segments — plus a couple of slower drifting embers for heavier presets. */
function impact(ctx, p, q, job, heavy) {
  if (q <= 0 || q >= 1) return;
  const s = job.scale, rand = seededRandom(job.seed + 52);
  const strength = Math.pow(1 - q, 1.7) * job.intensity;
  glow(ctx, p, (heavy ? 60 : 34) * s, "#fff6e6", .55 * strength);
  glow(ctx, p, (heavy ? 100 : 58) * s, job.preset.color, .46 * strength);
  flare(ctx, p, (heavy ? 72 : 46) * s, job.preset.color, strength * .85, heavy ? 8 : 6);
  ring(ctx, p, (6 + ease(q) * (heavy ? 20 : 10)) * s, "#fff6e6", .7 * strength, 1 * s);
  ring(ctx, p, (10 + ease(q) * (heavy ? 60 : 27)) * s, job.preset.color, .55 * strength, 1.4 * s);
  const count = heavy ? 16 : 10;
  for (let i = 0; i < count; i++) {
    const angle = rand() * Math.PI * 2, d = (10 + rand() * (heavy ? 70 : 38)) * s * ease(q);
    spark(ctx, p, angle, d, (i % 4 === 0 ? 2 : 1) * s, i % 3 === 0 ? "#f5eee1" : job.preset.color, strength * (i % 3 === 0 ? .9 : .65), job);
  }
  if (heavy) for (let i = 0; i < 4; i++) {
    const angle = rand() * Math.PI * 2, r = (30 + rand() * 50) * s * q;
    glow(ctx, { x: p.x + Math.cos(angle) * r, y: p.y + Math.sin(angle) * r }, (3 + rand() * 4) * s, job.preset.color, strength * .3);
  }
}
/** A glowing contour around a portrait — the base unit for every aura/activation preset (self/presence/fortitude/form), and now also for persistent
 * Discipline auras (see effects.js's reconcilePersistentPowers). Additive and three-layered: a soft wide bloom pass, the crisp colored contour, and a thin
 * hot inner rim-light — reads as actual light wrapping the frame instead of a single flat stroke. */
function frameHalo(ctx, rect, phase, color, strength, expansion) {
  const alpha = bell(phase) * strength;
  if (alpha <= 0) return;
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  const pad = 4 + phase * (expansion || 16);
  ctx.strokeStyle = rgba(color, alpha * .35); ctx.lineWidth = 6; ctx.shadowBlur = 0;
  roundRect(ctx, rect, pad, 11); ctx.stroke();
  ctx.shadowColor = color; ctx.shadowBlur = 16;
  ctx.strokeStyle = rgba(color, alpha); ctx.lineWidth = 1.3;
  roundRect(ctx, rect, pad, 10); ctx.stroke();
  ctx.shadowBlur = 0; ctx.strokeStyle = rgba("#fff6e6", alpha * .5); ctx.lineWidth = .6;
  roundRect(ctx, rect, 2 + (expansion || 16) * phase * .6, 9); ctx.stroke(); ctx.restore();
}
function motes(ctx, rect, t, job, color, count) {
  const rand = seededRandom(job.seed + 8);
  for (let i = 0; i < count; i++) {
    const start = rand(), life = (t + start) % 1, side = rand() > .5 ? 1 : -1;
    const x = rect.x + rect.width / 2 + side * rect.width * (.45 + .1 * rand()) + Math.sin(life * 5 + i) * 8;
    const y = rect.y + rect.height * (1 - life);
    glow(ctx, { x: x, y: y }, (2 + rand() * 3) * job.scale, color, bell(life) * bell(t) * .65 * job.intensity);
  }
}
function sigil(ctx, p, radius, phase, color, alpha) {
  if (phase <= 0 || phase >= 1) return;
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(phase * .45);
  ctx.strokeStyle = rgba(color, bell(phase) * alpha); ctx.lineWidth = 1;
  for (let i = 0; i < 2; i++) {
    ctx.beginPath(); ctx.arc(0, 0, radius * (1 - i * .18), -.3, - .3 + Math.PI * 2 * ease(phase)); ctx.stroke();
  }
  ctx.beginPath();
  for (let i = 0; i <= 3; i++) {
    const a = -Math.PI / 2 + i * Math.PI * 2 / 3;
    const x = Math.cos(a) * radius * .72, y = Math.sin(a) * radius * .72;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke(); ctx.restore();
}
function geometry(job, origin) {
  function read(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left - origin.x, y: r.top - origin.y, width: r.width, height: r.height };
  }
  const sr = read(job.source), tr = job.target ? read(job.target) : sr;
  const self = job.forceSelf || job.target === job.source || !job.target;
  const d = directionBetween(center(sr), center(tr));
  const from = borderPoint(sr, d, 8);
  const to = self ? center(sr) : borderPoint(tr, { x: -d.x, y: -d.y }, 12);
  const miss = { x: to.x + d.x * 28 * job.scale - d.y * tr.height * .23,
    y: to.y + d.y * 28 * job.scale + d.x * tr.height * .23 };
  return { sr: sr, tr: tr, self: self, d: d, from: self ? center(sr) : from, to: to,
    end: job.success ? to : miss };
}

/* ---------------- per-preset drawing ---------------- */

function drawGun(ctx, job, t, g) {
  const bursts = job.preset.id === "rifle" ? [.13, .23, .33] : [.16];
  const travel = job.preset.id === "shotgun" ? .15 : .11;
  bursts.forEach(function (at, shot) {
    const q = segment(t, at, at + travel);
    const flash = 1 - segment(t, at, at + .07);
    if (t >= at && flash > 0) {
      const size = job.preset.id === "shotgun" ? 58 : job.preset.id === "arrow" ? 0 : 40;
      glow(ctx, g.from, size * 1.5 * job.scale, "#fff6df", .9 * flash);
      glow(ctx, g.from, size * job.scale, "#ffd7a1", .75 * flash);
      flare(ctx, g.from, size * 1.3 * job.scale, "#ffd7a1", flash * .9, job.preset.id === "shotgun" ? 10 : 7);
      const rand = seededRandom(job.seed + shot * 7);
      for (let i = 0; i < 8; i++) {
        const a = Math.atan2(g.d.y, g.d.x) + (rand() - .5) * 1.7;
        spark(ctx, g.from, a, (9 + rand() * 30) * job.scale, (1 + rand()) * job.scale, "#fff2c8", flash * .95, job);
      }
    }
    if (q > 0 && q < 1 && !g.self) {
      const end = point(g.from, g.end, ease(q));
      const start = point(g.from, g.end, Math.max(0, ease(q) - .22));
      if (job.preset.id === "shotgun") {
        for (let i = -2; i <= 2; i++) streak(ctx,
          { x: start.x - g.d.y * i * 3, y: start.y + g.d.x * i * 3 },
          { x: end.x - g.d.y * i * 10 * q, y: end.y + g.d.x * i * 10 * q },
          "#fff3da", job.preset.color, .9 * job.scale, bell(q) * .4, 1.5);
      } else {
        streak(ctx, start, end, "#fff6e3", job.preset.color, 1.6 * job.scale, bell(q) * .85, 5);
        streak(ctx, start, end, "#fff6e3", "#fff6e3", .6 * job.scale, bell(q) * .9, 1);
      }
    }
    if (job.success && job.target) impact(ctx, g.to, segment(t, at + travel, at + travel + .29), job, job.preset.id === "shotgun");
    const smoke = segment(t, at + .03, at + .6);
    if (smoke > 0 && smoke < 1) glow(ctx,
      { x: g.from.x - g.d.x * smoke * 10, y: g.from.y - smoke * 26 },
      (12 + smoke * 26) * job.scale, "#b4b3b3", bell(smoke) * .12);
  });
}

function drawArrow(ctx, job, t, g) {
  const q = segment(t, .1, .62), s = job.scale;
  const anchor = Math.atan2(g.d.y, g.d.x);
  if (q > 0 && q < 1) {
    const head = point(g.from, g.end, ease(q));
    const tail = { x: head.x - g.d.x * 150 * s, y: head.y - g.d.y * 150 * s };
    streak(ctx, tail, head, "#eef0d6", job.preset.color, .6 * s, bell(q) * .4, 2);
    ctx.save(); ctx.translate(head.x, head.y); ctx.rotate(anchor);
    ctx.fillStyle = rgba("#eef0d6", bell(q) * .95); ctx.shadowColor = "#cfd3ab"; ctx.shadowBlur = 5 * s;
    ctx.beginPath(); ctx.moveTo(10 * s, 0); ctx.lineTo(-4 * s, -5 * s); ctx.lineTo(-1 * s, 0);
    ctx.lineTo(-4 * s, 5 * s); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = rgba(job.preset.color, bell(q) * .5); ctx.lineWidth = 1.2 * s;
    ctx.beginPath(); ctx.moveTo(-1 * s, 0); ctx.lineTo(-26 * s, -7 * s);
    ctx.moveTo(-1 * s, 0); ctx.lineTo(-26 * s, 7 * s); ctx.stroke(); ctx.restore();
  }
  if (job.success && job.target) impact(ctx, g.to, segment(t, .5, .92), job, false);
}

function drawBlade(ctx, job, t, g) {
  const q = segment(t, .18, .58), s = job.scale;
  if (q > 0 && q < 1) {
    const p = point(g.from, g.end, ease(q)), perp = { x: -g.d.y, y: g.d.x };
    if (job.preset.id === "thrust") {
      const tail = { x: p.x - g.d.x * 110 * s, y: p.y - g.d.y * 110 * s };
      streak(ctx, tail, p, "#ffffff", "#f5f3ed", 2.2 * s, bell(q), 8);
      taper(ctx, [{ x: tail.x + perp.x * 4, y: tail.y + perp.y * 4 }, p], .3 * s, 1.1 * s, "#8294a3", bell(q) * .6, 2);
    } else {
      const phase = ease(q), r = 58 * s, a0 = anchorAngle(g) - .9, a1 = -.3 + phase * 1.9;
      const pts = []; const n = 7;
      for (let i = 0; i <= n; i++) {
        const u = i / n, ang = a0 + (a1 - a0) * u;
        pts.push({ x: p.x + Math.cos(ang) * r, y: p.y + Math.sin(ang) * r });
      }
      taper(ctx, pts, .8 * s, 3.2 * s * bell(q), "#e9eff0", bell(q) * .95, 10);
      taper(ctx, pts.map((pt, i) => ({ x: lerp(p.x, pt.x, .94), y: lerp(p.y, pt.y, .94) })), .4 * s, 1.1 * s, "#8e9ba7", bell(q) * .4, 2);
      // trailing cut-light: a fading afterimage of the same arc, slightly behind in phase
      const trailPts = []; const a1b = -.3 + Math.max(0, phase - .22) * 1.9;
      for (let i = 0; i <= n; i++) { const u = i / n, ang = a0 + (a1b - a0) * u; trailPts.push({ x: p.x + Math.cos(ang) * r * .94, y: p.y + Math.sin(ang) * r * .94 }); }
      taper(ctx, trailPts, .3 * s, 1.4 * s, job.preset.color, bell(q) * .35, 4);
    }
  }
  if (job.success && job.target) impact(ctx, g.to, segment(t, .45, .85), job, false);
}
function anchorAngle(g) { return Math.atan2(g.d.y, g.d.x); }

function drawStrike(ctx, job, t, g) {
  const heavy = job.preset.id === "heavy" || job.preset.id === "potence";
  const q = segment(t, .12, job.preset.contact), p = point(g.from, g.end, ease(q)), s = job.scale;
  if (q > 0 && q < 1) {
    glow(ctx, p, (heavy ? 65 : 30) * s, job.preset.color, bell(q) * .3);
    for (let i = 0; i < 3; i++) {
      const side = (i - 1) * 7 * s;
      streak(ctx, { x: p.x - g.d.x * 42 * s - g.d.y * side, y: p.y - g.d.y * 42 * s + g.d.x * side },
        { x: p.x - g.d.y * side, y: p.y + g.d.x * side }, "#f5eee1", job.preset.color, 1.1 * s, bell(q) * .45, 3);
    }
  }
  const hit = segment(t, job.preset.contact, .93);
  if (job.success && job.target) {
    impact(ctx, g.to, hit, job, heavy);
    if (heavy && hit > 0 && hit < 1) {
      const rand = seededRandom(job.seed + 21);
      for (let i = 0; i < 6; i++) {
        const a = rand() * 6.28, r = (25 + rand() * 45) * s;
        const m = { x: g.to.x + Math.cos(a) * r * .55, y: g.to.y + Math.sin(a) * r * .55 };
        taper(ctx, [g.to, m], 1.6 * s, .4 * s, "#e8d8b5", (1 - hit) * .8, 4);
        taper(ctx, [m, { x: m.x + Math.cos(a + .5) * r * .35, y: m.y + Math.sin(a + .5) * r * .35 }], .9 * s, .2 * s, job.preset.color, (1 - hit) * .7, 2);
      }
    }
  }
}

function drawClaw(ctx, job, t, g) {
  const s = job.scale, angle = Math.atan2(g.d.y, g.d.x) + .65;
  for (let i = 0; i < 3; i++) {
    const q = segment(t, .2 + i * .06, .62 + i * .07);
    if (q <= 0 || q >= 1) continue;
    const p = point(g.from, g.end, ease(q));
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(angle + (i - 1) * .12);
    const w0 = (3.1 - i * .35) * s, pts = [
      { x: -44 * s, y: (i - 1) * 14 * s - 27 * s },
      { x: -14 * s, y: (i - 1) * 14 * s - 7 * s },
      { x: 14 * s, y: (i - 1) * 14 * s + 17 * s },
      { x: 33 * s, y: (i - 1) * 14 * s + 41 * s }
    ];
    ctx.restore();
    taper(ctx, pts.map((pt) => ({ x: pt.x + p.x, y: pt.y + p.y })), w0, w0 * .25, "#e4c5c6", bell(q) * .9, 7);
    taper(ctx, pts.map((pt) => ({ x: pt.x + p.x, y: pt.y + p.y })), w0 * .4, w0 * .1, job.preset.color, bell(q) * .5, 3);
  }
  if (job.success && job.target) {
    const q = segment(t, .5, 1);
    if (q > 0 && q < 1) for (let i = -1; i <= 1; i++) {
      const dx = i * 11 * s, rand = seededRandom(job.seed + 60 + i);
      taper(ctx, [{ x: g.to.x - 9 * s + dx, y: g.to.y - 17 * s }, { x: g.to.x + 6 * s + dx + rand() * 3, y: g.to.y + 19 * s }],
        2.1 * s, .3 * s, "#a52c47", (1 - q) * .85, 3);
    }
  }
}

function drawBite(ctx, job, t, g) {
  const q = segment(t, .18, .76), s = job.scale;
  if (q > 0 && q < 1) {
    const p = point(g.from, g.end, ease(segment(t, .15, .43)));
    glow(ctx, p, 20 * s, job.preset.color, bell(q) * .18);
    for (let i = -1; i <= 1; i += 2) {
      ctx.save(); ctx.fillStyle = rgba("#e2d9cb", bell(q) * .8); ctx.shadowColor = "#a92c4a"; ctx.shadowBlur = 4 * s;
      ctx.beginPath(); ctx.moveTo(p.x + i * 13 * s - 4 * s, p.y - 17 * s);
      ctx.lineTo(p.x + i * 13 * s + 4 * s, p.y - 17 * s);
      ctx.lineTo(p.x + i * 11 * s, p.y + 9 * s); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    if (job.success && job.target && t > .46) {
      const h = segment(t, .46, .92);
      for (let i = -1; i <= 1; i += 2) {
        glow(ctx, { x: g.to.x + i * 11 * s, y: g.to.y + h * 9 * s }, (3 + h * 3) * s, "#b22e49", (1 - h) * .85);
        glow(ctx, { x: g.to.x + i * 11 * s, y: g.to.y + h * 9 * s }, (1.4 + h) * s, "#ffdede", (1 - h) * .5);
      }
    }
  }
}

function drawDodge(ctx, job, t, g) {
  const r = job.target ? g.tr : g.sr, s = job.scale, q = segment(t, .12, .9);
  if (q <= 0 || q >= 1) return;
  for (let i = 0; i < 4; i++) {
    ctx.save(); ctx.strokeStyle = rgba(job.preset.color, bell(q) * .26 * (1 - i * .18));
    ctx.lineWidth = .9; const shifted = Object.assign({}, r, { x: r.x - (i + 1) * 11 * s * bell(q) });
    roundRect(ctx, shifted, 2, 8); ctx.stroke(); ctx.restore();
  }
  const p = { x: r.x + r.width / 2, y: r.y + r.height * .46 };
  streak(ctx, { x: p.x - r.width * .7, y: p.y - 30 * s }, { x: p.x + r.width * .85, y: p.y - 47 * s },
    "#dfe8eb", "#abb8be", 1.2, bell(q) * .55, 3);
}

function shield(ctx, rect, q, color, strength) {
  if (q <= 0 || q >= 1) return;
  const c = center(rect), w = Math.min(rect.width * .43, 100), h = Math.min(rect.height * .23, 85);
  ctx.save(); ctx.translate(c.x, c.y); ctx.strokeStyle = rgba(color, bell(q) * strength); ctx.lineWidth = 1.5;
  ctx.shadowColor = color; ctx.shadowBlur = 13;
  ctx.beginPath(); ctx.moveTo(-w, -h); ctx.lineTo(0, -h * 1.3); ctx.lineTo(w, -h);
  ctx.lineTo(w * .85, h * .25); ctx.quadraticCurveTo(w * .45, h, 0, h * 1.45);
  ctx.quadraticCurveTo(-w * .45, h, -w * .85, h * .25); ctx.closePath(); ctx.stroke();
  ctx.shadowBlur = 0; ctx.strokeStyle = rgba("#fff6e6", bell(q) * strength * .45); ctx.lineWidth = .7;
  ctx.beginPath(); ctx.moveTo(-w * .92, -h * .92); ctx.lineTo(0, -h * 1.2); ctx.lineTo(w * .92, -h * .92); ctx.stroke();
  ctx.globalAlpha = .2; ctx.fillStyle = rgba(color, bell(q)); ctx.fill(); ctx.restore();
}
function drawBlock(ctx, job, t, g) {
  const r = job.target ? g.tr : g.sr;
  shield(ctx, r, segment(t, .08, .93), job.preset.color, .88);
  const q = segment(t, .17, .43);
  if (q > 0 && q < 1 && !g.self) streak(ctx, point(g.from, g.to, Math.max(0, ease(q) - .18)), point(g.from, g.to, ease(q)),
    "#f4f6f3", "#d7d9d6", 1.6, bell(q) * .7, 4);
  const h = segment(t, .42, .84);
  impact(ctx, g.to, h, job, false);
  if (h > 0 && h < 1) streak(ctx, g.to, { x: g.to.x - g.d.y * 85 * ease(h), y: g.to.y + g.d.x * 85 * ease(h) - 34 * ease(h) },
    "#f3f3ea", "#deded7", 1, (1 - h) * .75, 3);
}

function drawCommand(ctx, job, t, g) {
  const q = segment(t, .08, .88), s = job.scale, source = center(g.sr);
  const eye = { x: source.x, y: g.sr.y + g.sr.height * .22 };
  if (q > 0 && q < 1) {
    ctx.save(); ctx.strokeStyle = rgba("#dfe9ec", bell(q) * .75); ctx.shadowColor = "#b8c9d0"; ctx.shadowBlur = 5; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(eye.x - 25 * s, eye.y);
    ctx.quadraticCurveTo(eye.x, eye.y - 16 * s, eye.x + 25 * s, eye.y);
    ctx.quadraticCurveTo(eye.x, eye.y + 16 * s, eye.x - 25 * s, eye.y); ctx.stroke();
    ctx.beginPath(); ctx.arc(eye.x, eye.y, 5 * s, 0, 6.28); ctx.stroke(); ctx.restore();
    glow(ctx, eye, 16 * s, job.preset.color, bell(q) * .3);
    if (!g.self) streak(ctx, g.from, g.end, "#b8c9d0", job.preset.color, .8, bell(q) * .25, 2);
    const h = segment(t, .3, .97), p = job.target ? center(g.tr) : source, size = 47 * s;
    const spread = job.success ? (1 - ease(h)) * 35 : ease(h) * 45;
    ctx.save(); ctx.strokeStyle = rgba(job.preset.color, bell(h) * (job.success ? .92 : .45)); ctx.lineWidth = 1.3;
    ctx.shadowColor = job.preset.color; ctx.shadowBlur = 6;
    for (let i = 0; i < 4; i++) {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.PI * i / 2);
      ctx.beginPath(); ctx.moveTo(-size - spread, -size * .4); ctx.lineTo(-size - spread, -size);
      ctx.lineTo(-size * .4, -size); ctx.stroke(); ctx.restore();
    }
    ctx.restore(); glow(ctx, p, 72 * s, job.preset.color, bell(h) * (job.success ? .17 : .06));
  }
}

function drawPresence(ctx, job, t, g) {
  const q = segment(t, .02, .98), a = bell(q) * job.intensity, sc = center(g.sr);
  glow(ctx, sc, Math.max(g.sr.width, g.sr.height) * .65, job.preset.color, .17 * a);
  frameHalo(ctx, g.sr, q, job.preset.color, .42 * job.intensity, 18);
  motes(ctx, g.sr, q, job, job.preset.color, 18);
  if (job.target && !g.self) {
    const h = segment(t, .23, .98), p = center(g.tr);
    glow(ctx, p, g.tr.height * .6, job.preset.color, bell(h) * (job.success ? .15 : .05));
    frameHalo(ctx, g.tr, h, job.preset.color, job.success ? .44 : .13, job.success ? 12 : 35);
  }
}

function drawBlood(ctx, job, t, g) {
  const q = segment(t, .08, .63), s = job.scale;
  if (q > 0 && q < 1) {
    for (let i = 0; i < 4; i++) {
      const end = point(g.from, g.end, ease(q)), bend = ((i - 1.5) * 52 + Math.sin(q * 7 + i) * 14) * s * Math.sin(q * Math.PI);
      const c1 = { x: g.from.x + g.d.x * 80 - g.d.y * bend, y: g.from.y + g.d.y * 80 + g.d.x * bend };
      const c2 = { x: end.x - g.d.x * 70 + g.d.y * bend, y: end.y - g.d.y * 70 - g.d.x * bend };
      const pts = [g.from]; const n = 8;
      for (let k = 1; k <= n; k++) {
        const u = k / n, mt = 1 - u;
        pts.push({ x: mt * mt * mt * g.from.x + 3 * mt * mt * u * c1.x + 3 * mt * u * u * c2.x + u * u * u * end.x,
          y: mt * mt * mt * g.from.y + 3 * mt * mt * u * c1.y + 3 * mt * u * u * c2.y + u * u * u * end.y });
      }
      taper(ctx, pts, (i === 1 ? 2.4 : 1) * s, (i === 1 ? .8 : .2) * s, i % 2 ? "#d05a70" : "#8f1839", bell(q) * .78, 6);
      glow(ctx, end, 9 * s, "#cb4c68", bell(q) * .5);
    }
  }
  if (job.success && job.target) {
    const h = segment(t, .48, .99);
    sigil(ctx, g.to, 53 * s, h, "#c54564", .85);
    glow(ctx, g.to, 40 * s, "#9e2448", bell(h) * .25);
    motes(ctx, g.tr, h, job, "#c84967", 10);
  }
}

function drawOblivion(ctx, job, t, g) {
  const q = segment(t, .04, .75), s = job.scale;
  if (q > 0 && q < 1) {
    const rand = seededRandom(job.seed + 13);
    const head = point(g.from, g.end, ease(q));
    const reach = Math.hypot(head.x - g.from.x, head.y - g.from.y);
    for (let i = 0; i < 4; i++) {
      const bend = ((i - 1.5) * 42 + Math.sin(q * 8 + i * 1.7) * 24) * s * bell(q);
      const c1 = { x: g.from.x + g.d.x * reach * .34 - g.d.y * bend, y: g.from.y + g.d.y * reach * .34 + g.d.x * bend };
      const c2 = { x: head.x - g.d.x * reach * .24 + g.d.y * bend * .6, y: head.y - g.d.y * reach * .24 - g.d.x * bend * .6 };
      const pts = [g.from]; const n = 9;
      for (let k = 1; k <= n; k++) {
        const u = k / n, mt = 1 - u;
        pts.push({ x: mt * mt * mt * g.from.x + 3 * mt * mt * u * c1.x + 3 * mt * u * u * c2.x + u * u * u * head.x,
          y: mt * mt * mt * g.from.y + 3 * mt * mt * u * c1.y + 3 * mt * u * u * c2.y + u * u * u * head.y });
      }
      taper(ctx, pts, (10 - i * 1.4) * s * bell(q), (2 - i * .2) * s * bell(q), "#04020b", bell(q) * .88, 9);
      taper(ctx, pts, .9 * s, .2 * s, "#9b8cb8", bell(q) * .32, 2);
    }
    for (let i = 0; i < 12; i++) {
      const lag = rand() * .28, u = clamp(ease(q) - lag, 0, 1), p = point(g.from, g.end, u);
      const wave = Math.sin(u * 8 + i * 1.3) * (12 + rand() * 25) * s;
      const x = p.x - g.d.y * wave, y = p.y + g.d.x * wave;
      const radius = (7 + rand() * 17) * s * bell(q);
      if (radius > 0) {
        const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
        gradient.addColorStop(0, "rgba(3,2,10,.8)"); gradient.addColorStop(.6, "rgba(20,13,33,.5)"); gradient.addColorStop(1, "rgba(29,21,45,0)");
        ctx.fillStyle = gradient; ctx.beginPath(); ctx.arc(x, y, radius, 0, 6.28); ctx.fill();
        ctx.strokeStyle = rgba("#8b83b7", bell(q) * .24); ctx.lineWidth = .7;
        ctx.beginPath(); ctx.arc(x, y, radius * .82, i, i + 1.8); ctx.stroke();
      }
    }
  }
  if (job.success && job.target) {
    const h = segment(t, .48, .98);
    frameHalo(ctx, g.tr, h, "#8273a7", .45, 7);
    glow(ctx, g.to, 62 * s, "#66548e", bell(h) * .22);
  }
}

function drawSelf(ctx, job, t, g) {
  const q = segment(t, .04, .98), r = g.sr, c = center(r), s = job.scale;
  frameHalo(ctx, r, q, job.preset.color, .68 * job.intensity, 24);
  glow(ctx, c, r.height * .65, job.preset.color, bell(q) * .14 * job.intensity);
  for (let i = 0; i < 3; i++) {
    const h = segment(t, .12 + i * .12, .67 + i * .1);
    if (h > 0 && h < 1) {
      ctx.save(); ctx.strokeStyle = rgba(job.preset.color, bell(h) * .45); ctx.lineWidth = 1.2 * s;
      ctx.shadowColor = job.preset.color; ctx.shadowBlur = 5;
      ctx.beginPath(); ctx.ellipse(c.x, r.y + r.height * .7 - ease(h) * r.height * .4,
        r.width * (.48 + h * .25), 13 * s + h * 8 * s, 0, 0, 6.28); ctx.stroke(); ctx.restore();
    }
  }
  motes(ctx, r, q, job, job.preset.color, 22);
}

function drawCelerity(ctx, job, t, g) {
  const q = segment(t, .08, .83), s = job.scale;
  for (let i = 1; i <= 4; i++) {
    const r = Object.assign({}, g.sr, { x: g.sr.x - g.d.x * i * 16 * s * bell(q), y: g.sr.y - g.d.y * i * 16 * s * bell(q) });
    frameHalo(ctx, r, q, job.preset.color, .35 * (1 - i * .15), 0);
  }
  if (!g.self && q > 0 && q < 1) {
    const p = point(g.from, g.end, ease(q));
    for (let i = -2; i <= 2; i++) streak(ctx,
      { x: p.x - g.d.x * 115 * s - g.d.y * i * 7, y: p.y - g.d.y * 115 * s + g.d.x * i * 7 },
      { x: p.x - g.d.y * i * 7, y: p.y + g.d.x * i * 7 }, "#dcecf3", job.preset.color, .7, bell(q) * .4, 3);
  }
  if (job.success && job.target && !g.self) impact(ctx, g.to, segment(t, .47, .94), job, false);
}

function drawFortitude(ctx, job, t, g) {
  const q = segment(t, .04, .98);
  frameHalo(ctx, g.sr, q, job.preset.color, .74, 5);
  shield(ctx, g.sr, q, job.preset.color, .82);
  const c = center(g.sr), y = g.sr.y + g.sr.height * ease(q);
  streak(ctx, { x: g.sr.x + 7, y: y }, { x: g.sr.x + g.sr.width - 7, y: y }, "#fff3d8", "#e8dbb2", 1.3, bell(q) * .6, 6);
  glow(ctx, c, g.sr.width * .7, job.preset.color, bell(q) * .12);
}

function drawForm(ctx, job, t, g) {
  const r = g.sr, q = segment(t, .03, .98), rand = seededRandom(job.seed + 33);
  const veil = Math.pow(bell(q), 2);
  ctx.save(); roundRect(ctx, r, 3, 8); ctx.clip();
  const grad = ctx.createLinearGradient(r.x, r.y, r.x + r.width, r.y);
  grad.addColorStop(0, "rgba(4,7,11,0)"); grad.addColorStop(.5, "rgba(4,7,11," + veil * .78 + ")");
  grad.addColorStop(1, "rgba(4,7,11,0)"); ctx.fillStyle = grad; ctx.fillRect(r.x, r.y, r.width, r.height);
  for (let i = 0; i < 20; i++) {
    const x = r.x + rand() * r.width, y = r.y + ((rand() + q * .6) % 1) * r.height;
    glow(ctx, { x: x, y: y }, (18 + rand() * 35) * job.scale, "#b6bcc0", veil * .08);
  }
  ctx.restore();
  frameHalo(ctx, r, q, "#9babb2", .54, 13);
  const c = center(r);
  for (let i = -1; i <= 1; i += 2) {
    ctx.save(); ctx.strokeStyle = rgba("#cad1cf", veil * .5); ctx.lineWidth = .9; ctx.shadowColor = "#9babb2"; ctx.shadowBlur = 3;
    ctx.beginPath(); ctx.moveTo(c.x + i * r.width * .43, r.y + r.height * .75);
    ctx.quadraticCurveTo(c.x + i * r.width * (.7 - veil * .2), c.y, c.x + i * 10, r.y + r.height * .15);
    ctx.stroke(); ctx.restore();
  }
}

/** Obfuscate — a cold shimmer and a dissolve toward translucency, read as "becoming hard to notice" rather than any specific shape. The portrait itself is
 * never actually made transparent (this module never touches the real Actor/figure) — the cue is conveyed entirely by the overlay: a cool, slightly
 * desaturating veil that breathes in and out, with faint vertical shimmer lines like heat-haze, and no hard edges anywhere. */
function drawObfuscate(ctx, job, t, g) {
  const r = g.sr, q = segment(t, .03, .98), s = job.scale, rand = seededRandom(job.seed + 41);
  const breathe = .55 + .45 * bell(segment(t, .1, .9));
  frameHalo(ctx, r, q, job.preset.color, .4 * breathe, 10);
  ctx.save(); roundRect(ctx, r, 2, 8); ctx.clip(); ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 14; i++) {
    const x = r.x + rand() * r.width, y0 = r.y + rand() * r.height;
    const y = y0 - breathe * 10 * s;
    const grad = ctx.createLinearGradient(x, y - 24 * s, x, y + 24 * s);
    grad.addColorStop(0, "rgba(180,195,200,0)"); grad.addColorStop(.5, rgba("#c9d6d9", breathe * .1));
    grad.addColorStop(1, "rgba(180,195,200,0)");
    ctx.strokeStyle = grad; ctx.lineWidth = .8; ctx.beginPath(); ctx.moveTo(x, y - 24 * s); ctx.lineTo(x + rand() * 4 - 2, y + 24 * s); ctx.stroke();
  }
  ctx.restore();
  glow(ctx, center(r), r.height * .6, job.preset.color, breathe * .08 * job.intensity);
}

/** The Auto-resolver's safe fallback — deliberately the simplest preset in the catalogue, but still a considered, two-part effect rather than a placeholder:
 * a quiet source emphasis, and (only when a target and a hit are both present) one restrained directional cue and contact ring. */
function drawNeutral(ctx, job, t, g) {
  const s = job.scale, q = segment(t, .1, .9);
  glow(ctx, g.from, 30 * s, job.preset.color, bell(q) * .22);
  frameHalo(ctx, g.sr, segment(t, .06, .85), job.preset.color, .3, 10);
  if (job.target && !g.self) {
    const travel = segment(t, .15, .55);
    if (travel > 0 && travel < 1) streak(ctx, point(g.from, g.end, Math.max(0, travel - .2)), point(g.from, g.end, travel),
      "#efece6", job.preset.color, .8 * s, bell(travel) * .4, 2);
    if (job.success) impact(ctx, g.to, segment(t, .5, .95), job, false);
  }
}

const renderers = {
  pistol: drawGun, rifle: drawGun, shotgun: drawGun, arrow: drawArrow, slash: drawBlade, thrust: drawBlade,
  jab: drawStrike, heavy: drawStrike, claw: drawClaw, bite: drawBite,
  dodge: drawDodge, block: drawBlock, dominate: drawCommand, presence: drawPresence,
  blood: drawBlood, oblivion: drawOblivion, self: drawSelf, celerity: drawCelerity,
  potence: drawStrike, fortitude: drawFortitude, form: drawForm, obfuscate: drawObfuscate, neutral: drawNeutral
};

class SynthAudio {
  constructor() { this.context = null; this.groups = new Map(); }
  async start(job, volume) {
    try {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctor || job.paused || job.done) return;
      if (!this.context) this.context = new Ctor();
      const ac = this.context;
      if (ac.state === "suspended") await ac.resume();
      if (job.done || job.paused) return;
      const gain = ac.createGain(); gain.gain.value = clamp(volume, 0, 1) * .35; gain.connect(ac.destination);
      const nodes = [], stops = [], now = ac.currentTime + .015, length = job.duration / 1000;
      const rand = seededRandom(job.seed + 99);
      function noise(when, duration, amplitude, frequency) {
        const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * duration), ac.sampleRate);
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = (rand() * 2 - 1) * Math.pow(1 - i / samples.length, 2);
        const source = ac.createBufferSource(), filter = ac.createBiquadFilter(), envelope = ac.createGain();
        source.buffer = buffer; filter.type = "lowpass"; filter.frequency.value = frequency;
        envelope.gain.value = amplitude; source.connect(filter); filter.connect(envelope); envelope.connect(gain);
        source.start(when); stops.push(source); nodes.push(source, filter, envelope);
      }
      function tone(when, duration, frequency, end, amplitude, type) {
        const osc = ac.createOscillator(), envelope = ac.createGain(); osc.type = type || "sine";
        osc.frequency.setValueAtTime(frequency, when); osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), when + duration);
        envelope.gain.setValueAtTime(.0001, when); envelope.gain.exponentialRampToValueAtTime(Math.max(.0002, amplitude), when + .008);
        envelope.gain.exponentialRampToValueAtTime(.0001, when + duration); osc.connect(envelope); envelope.connect(gain);
        osc.start(when); osc.stop(when + duration + .02); stops.push(osc); nodes.push(osc, envelope);
      }
      const id = job.preset.id;
      if (["pistol", "rifle", "shotgun"].includes(id)) {
        const times = id === "rifle" ? [.13, .23, .33] : [.16];
        times.forEach(function (t) { noise(now + t * length, id === "shotgun" ? .17 : .09, .8, 3400); tone(now + t * length, .13, 120, 40, .55); });
      } else if (id === "arrow") { noise(now + .12 * length, .1, .35, 2600); tone(now + job.preset.contact * length, .08, 500, 180, .2); }
      else if (["slash", "thrust", "claw", "dodge"].includes(id)) noise(now + .18 * length, .18, .3, 1900);
      else if (["jab", "heavy", "potence", "bite", "block"].includes(id)) {
        if (job.success || id === "block") {
          tone(now + job.preset.contact * length, .15, id === "jab" ? 125 : 85, 35, .5);
          noise(now + job.preset.contact * length, .05, .45, 1100);
        } else noise(now + .18 * length, .15, .2, 1700);
      } else if (id === "neutral") tone(now + .1 * length, .25, 220, 90, .12);
      else {
        tone(now + .08 * length, Math.min(.7, length * .75), id === "oblivion" ? 66 : 190, id === "presence" ? 230 : 90, .09);
        noise(now + .12 * length, Math.min(.5, length * .65), .08, 600);
      }
      const group = { gain: gain, nodes: nodes, stops: stops };
      this.groups.set(job.id, group);
    } catch (_) { /* Audio policy/device failure must not prevent visual playback. */ }
  }
  stop(id) {
    const g = this.groups.get(id); if (!g) return;
    for (const n of g.stops) { try { n.stop(); } catch (_) {} }
    for (const n of g.nodes) { try { n.disconnect(); } catch (_) {} }
    try { g.gain.disconnect(); } catch (_) {} this.groups.delete(id);
  }
  destroy() {
    for (const id of this.groups.keys()) this.stop(id);
    if (this.context) { this.context.close().catch(function () {}); this.context = null; }
  }
}

export class PortraitFX {
  constructor(options = {}) {
    if (!globalThis.document) throw new Error("PortraitFX needs a browser document.");
    this.root = options.root || document.body;
    this.volume = clamp(finite(options.volume, .22), 0, 1);
    this.sound = Boolean(options.sound);
    this.reducedMotion = options.reducedMotion == null ? matchMedia("(prefers-reduced-motion: reduce)").matches : Boolean(options.reducedMotion);
    this.maxConcurrent = clamp(Math.round(finite(options.maxConcurrent, 6)), 1, 12);
    this.jobs = new Map(); this.audio = new SynthAudio(); this.destroyed = false; this.raf = 0; this.count = 0;
    this.canvas = document.createElement("canvas");
    this.canvas.className = "mt-original-fx-surface"; this.canvas.setAttribute("aria-hidden", "true");
    Object.assign(this.canvas.style, { position: "fixed", pointerEvents: "none", margin: "0", zIndex: String(options.zIndex || 2147482000) });
    (options.root && options.root !== document.body && options.root !== document.documentElement ? document.body : document.body).append(this.canvas);
    this.ctx = this.canvas.getContext("2d");
    if (!this.ctx) { this.canvas.remove(); throw new Error("A Canvas2D context is required."); }
    this.origin = { x: 0, y: 0 }; this.width = 1; this.height = 1;
    this._onVisibility = () => { if (document.hidden) this.cancelAll("hidden"); };
    document.addEventListener("visibilitychange", this._onVisibility);
    this._onResize = () => this._request();
    window.addEventListener("resize", this._onResize);
    this.observer = globalThis.ResizeObserver ? new ResizeObserver(this._onResize) : null;
    this.observer?.observe(this.root); this._layout();
  }
  list() { return PRESETS; }
  get activeCount() { return this.jobs.size; }
  play(presetId, options = {}) {
    if (this.destroyed) throw new Error("This PortraitFX instance was destroyed.");
    const preset = byId.get(presetId); if (!preset) throw new Error("Unknown effect preset: " + presetId);
    const source = options.source;
    if (!source || typeof source.getBoundingClientRect !== "function" || !source.isConnected) throw new Error("A connected source portrait Element is required.");
    const requestedTarget = options.target || null;
    if (requestedTarget && (typeof requestedTarget.getBoundingClientRect !== "function" || !requestedTarget.isConnected)) throw new Error("Target portrait must be connected.");
    const outcome = options.outcome || preset.outcomes[0];
    if (!preset.outcomes.includes(outcome)) throw new Error("Unsupported outcome " + outcome + " for " + presetId);
    if (options.overlap !== "allow") {
      for (const other of Array.from(this.jobs.values())) {
        if (other.source === source || (requestedTarget && other.target === requestedTarget)) this._end(other, "cancelled", "replaced");
      }
    }
    while (this.jobs.size >= this.maxConcurrent) this._end(this.jobs.values().next().value, "cancelled", "capacity");
    const id = "mtfx-" + (++this.count), duration = clamp(finite(options.duration, preset.duration), 180, 6000);
    const rect = source.getBoundingClientRect();
    let resolveFinished;
    const finished = new Promise(function (resolve) { resolveFinished = resolve; });
    const job = {
      id: id, preset: preset, source: source, target: preset.role === "self" ? source : requestedTarget,
      forceSelf: preset.role === "self" || options.self === true,
      duration: duration, intensity: clamp(finite(options.intensity, 1), .15, 2),
      scale: clamp(Math.min(rect.width / 210, rect.height / 320), .55, 1.75) * clamp(finite(options.scale, 1), .5, 2),
      seed: finite(options.seed, 1) >>> 0, outcome: outcome, success: !["miss", "resist"].includes(outcome),
      start: performance.now(), elapsed: 0, paused: false, done: false, animations: [],
      resolve: resolveFinished, finished: finished, reduced: options.reducedMotion == null ? this.reducedMotion : Boolean(options.reducedMotion)
    };
    if (job.forceSelf) job.target = source;
    this.jobs.set(id, job); this._motion(job, options);
    if ((options.sound == null ? this.sound : options.sound) && !job.reduced) this.audio.start(job, this.volume);
    const api = this;
    const handle = {
      id: id, finished: finished,
      cancel: function () { api._end(job, "cancelled", "manual"); },
      pause: function () {
        if (job.done) return;
        if (!job.paused) job.elapsed = clamp(performance.now() - job.start, 0, job.duration);
        job.paused = true; api.audio.stop(id); api._request();
      },
      resume: function () {
        if (job.done) return;
        job.paused = false; job.start = performance.now() - job.elapsed; api._request();
      },
      seek: function (progress) {
        if (job.done) return;
        job.elapsed = clamp(finite(progress, 0), 0, 1) * job.duration;
        job.start = performance.now() - job.elapsed; job.paused = true; api.audio.stop(id); api._request();
      },
      get progress() { return clamp((job.paused ? job.elapsed : performance.now() - job.start) / job.duration, 0, 1); },
      get paused() { return job.paused; }
    };
    this._request(); return handle;
  }
  _motion(job, options) {
    if (job.reduced) return;
    const sr = job.source.getBoundingClientRect(), tr = job.target?.getBoundingClientRect() || sr;
    const d = directionBetween({ x: sr.left + sr.width / 2, y: sr.top + sr.height / 2 }, { x: tr.left + tr.width / 2, y: tr.top + tr.height / 2 });
    const s = job.scale * job.intensity;
    function add(el, frames) {
      if (!el?.animate) return;
      try {
        const a = el.animate(frames, { duration: job.duration, fill: "both", composite: "add" });
        a.pause(); a.currentTime = 0; a.finished.catch(function () {}); job.animations.push(a);
      } catch (_) { /* Canvas effect remains usable if additive motion is unavailable. */ }
    }
    const sourceEl = options.sourceMotion || job.source;
    const targetEl = job.target && job.target !== job.source ? options.targetMotion || job.target : sourceEl;
    function move(el, x, y, angle, at) {
      add(el, [
        { transform: "translate(0px,0px) rotate(0deg)", offset: 0 },
        { transform: "translate(" + (-x * .2) + "px," + (-y * .2) + "px) rotate(" + (-angle * .3) + "deg)", offset: .13 },
        { transform: "translate(" + x + "px," + y + "px) rotate(" + angle + "deg)", offset: at },
        { transform: "translate(" + (-x * .13) + "px," + (-y * .13) + "px) rotate(0deg)", offset: Math.min(.9, at + .23) },
        { transform: "translate(0px,0px) rotate(0deg)", offset: 1 }
      ]);
    }
    const id = job.preset.id, c = job.preset.contact;
    if (["pistol", "rifle", "shotgun", "arrow"].includes(id)) move(sourceEl, -d.x * 5 * s, -d.y * 5 * s, -.5 * d.x, .18);
    else if (["slash", "thrust", "jab", "heavy", "claw", "bite", "potence", "celerity"].includes(id)) {
      const amount = ["heavy", "potence", "celerity"].includes(id) ? 17 : 10;
      move(sourceEl, d.x * amount * s, d.y * amount * s, d.x * .7, c);
    }
    if (id === "dodge") move(targetEl || sourceEl, -d.y * 16 * s, d.x * 8 * s, 1.1, .43);
    else if (id === "block") move(targetEl || sourceEl, d.x * 3 * s, d.y * 3 * s, -d.x * .6, .44);
    else if (job.success && job.target && job.target !== job.source &&
      ["pistol", "rifle", "shotgun", "arrow", "slash", "thrust", "jab", "heavy", "claw", "bite", "potence", "celerity"].includes(id)) {
      const a = 4 * s;
      add(targetEl, [
        { transform: "translate(0px,0px) rotate(0deg)", offset: 0 },
        { transform: "translate(0px,0px) rotate(0deg)", offset: Math.max(.01, c - .02) },
        { transform: "translate(" + (d.x * a) + "px," + (d.y * a) + "px) rotate(" + (d.x * .6) + "deg)", offset: Math.min(.85, c + .06) },
        { transform: "translate(0px,0px) rotate(0deg)", offset: Math.min(.98, c + .35) },
        { transform: "translate(0px,0px) rotate(0deg)", offset: 1 }
      ]);
    }
  }
  _layout() {
    const body = this.root === document.body || this.root === document.documentElement;
    const r = body ? { left: 0, top: 0, width: innerWidth, height: innerHeight } : this.root.getBoundingClientRect();
    const w = Math.max(1, r.width), h = Math.max(1, r.height), dpr = Math.min(2, devicePixelRatio || 1);
    this.origin = { x: r.left, y: r.top }; this.width = w; this.height = h;
    const style = this.canvas.style;
    style.left = r.left + "px"; style.top = r.top + "px"; style.width = w + "px"; style.height = h + "px";
    const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  _request() {
    if (this.destroyed || this.raf) return;
    this.raf = requestAnimationFrame((time) => this._frame(time));
  }
  _frame(now) {
    this.raf = 0; if (this.destroyed) return;
    this._layout(); this.ctx.clearRect(0, 0, this.width, this.height);
    let running = false;
    for (const job of Array.from(this.jobs.values())) {
      if (!job.source.isConnected || (job.target && !job.target.isConnected)) { this._end(job, "cancelled", "removed"); continue; }
      if (!job.paused) job.elapsed = Math.max(0, now - job.start);
      if (job.elapsed >= job.duration && !job.paused) { this._end(job, "finished", "complete"); continue; }
      const t = clamp(job.elapsed / job.duration, 0, 1);
      for (const a of job.animations) a.currentTime = job.elapsed;
      this.ctx.save();
      const g = geometry(job, this.origin);
      if (job.reduced) frameHalo(this.ctx, job.preset.role === "self" || !job.target ? g.sr : g.tr,
        t, job.preset.color, .35, 0);
      else renderers[job.preset.id](this.ctx, job, t, g);
      this.ctx.restore();
      if (!job.paused) running = true;
    }
    if (running) this._request();
  }
  _end(job, status, reason) {
    if (!job || job.done) return;
    job.done = true;
    for (const a of job.animations) a.cancel();
    job.animations.length = 0; this.audio.stop(job.id); this.jobs.delete(job.id);
    job.resolve({ id: job.id, status: status, reason: reason }); this._request();
  }
  cancelAll(reason = "manual") {
    for (const job of Array.from(this.jobs.values())) this._end(job, "cancelled", reason);
  }
  refresh() { this._request(); }
  destroy() {
    if (this.destroyed) return;
    this.cancelAll("destroyed"); this.destroyed = true;
    cancelAnimationFrame(this.raf); this.raf = 0; this.observer?.disconnect();
    document.removeEventListener("visibilitychange", this._onVisibility);
    window.removeEventListener("resize", this._onResize); this.audio.destroy(); this.canvas.remove();
  }
}
