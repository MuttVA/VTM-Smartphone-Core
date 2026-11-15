// Playback core: resolves to either the bundled procedural engine (vendor/portrait-fx.js) or the legacy DOM <video>/<img> player (an unpromoted raw media
// assignment, preserved as a compatibility path), decides hit/miss/resist/activate from wod5e's own actual roll resolution, freezes that into an action
// snapshot at roll-submission time, and broadcasts the resolved presentation to the whole table — not just the roller.

import { MODULE_ID, activePowersOf } from "./adapter.js";
import { onPlayFx, broadcastPlayFx, onCancelAll, broadcastCancelAll, requestSetActivePowers } from "./relay.js";
import { PortraitFX } from "./vendor/portrait-fx.js";

/* ---------------- knowing whether an attack hit ----------------
 * wod5e's own _rollItem (see rolls.js) opens its native roll dialog and never hands the result back to its caller — there's no way to directly await "did this
 * roll succeed." The only way to find out is to watch the resulting ChatMessage, the same way vtm-chronicle-combat-fx already does in production: match it back
 * to the triggering attack by actor + the roll's title (wod5e sets a roll's title to literally the item's name), then recompute success the standard way. Right
 * before calling rollItem(), pool-editor.js registers a short-lived "pending effect" entry here; this file's own createChatMessage listener consumes it. */

let pending = [];

/** Queues a resolved effect (from effect-library.js's resolveEffect — already fully resolved at roll-submission time, see pool-editor.js) to present once
 * `actor`'s next roll titled `title` resolves. `targetFigureId`/`resolved` are captured HERE, not re-read live when the roll resolves — a retarget, a Self
 * switch, or a catalog/GM-rule edit after this point can't redirect or reclassify an already-submitted roll. No-ops if there's nothing to play. */
export function registerPendingEffect({ actor, title, figureId, targetFigureId, resolved, actionId, seed, persistToggle }) {
  if (!actor || !title || !figureId || !actionId || !resolved) return;
  pending.push({ actorId: actor.id, title, figureId, targetFigureId: targetFigureId || null, resolved, actionId, seed, persistToggle: !!persistToggle, expiresAt: Date.now() + 15000 });
}

/** A successful Power roll (Discipline/Gift/Edge) whose preset was flagged persistToggle turns that preset's aura on for the figure, lasting until the
 * owner/GM clears it from the dock — not tied to this roll's own presentation lifecycle at all. Dedup: does nothing if already on. GM-authoritative via the
 * same relay pattern as targeting; player calls are relayed, not applied directly. */
function offerPersistentToggle(actor, figureId, presetId) {
  if (!actor || !figureId || !presetId) return;
  const current = activePowersOf(figureId);
  if (current.includes(presetId)) return;
  requestSetActivePowers(actor, figureId, [...current, presetId]);
}

function matchTitle(pendingTitle, rollTitle) {
  if (!rollTitle) return false;
  if (pendingTitle === rollTitle) return true;
  const dash = rollTitle.lastIndexOf(" - ");
  if (dash < 0) return false;
  return pendingTitle === rollTitle.slice(dash + 3).trim();
}

/** Duplicated (not imported) from vtm-chronicle-combat-fx's roll-detect.js — small, pure, and stable enough that depending on a sibling module Battle Mode
 * doesn't require isn't worth it. wod5e computes this the same way for display but never stores the boolean anywhere on the message. Re-verified against the
 * installed wod5e source for this batch, not assumed: this reads a single rolled pool's own success, it is not a proxy for an opposed resolution wod5e itself
 * hasn't adjudicated. */
function wasSuccessful(roll) {
  const total = roll.total ?? 0;
  const difficulty = roll.options?.difficulty ?? 0;
  return total > 0 && (difficulty === 0 || total >= difficulty);
}

/** Maps a preset's declared role + wod5e's actual roll success to one of that preset's own registered outcomes. Role "response" (dodge/block) is never
 * auto-selected by the resolver (see auto-effects.js) — it only ever reaches here via an explicit manual assignment, so there's nothing to compute: it always
 * plays its own single declared outcome. */
function outcomeFor(resolved, hit) {
  // Checked by role first, regardless of kind — a JB2A-backed built-in (effect-presets.js's JB2A_MEDIA) still carries its original role via resolved.role
  // (see effect-library.js's resolveEffect), so Self/Dominate/Presence compute activate/resist correctly even though their catalog slot now plays a media
  // clip instead of the procedural renderer. A raw legacy media assignment (no catalog entry, so no role) and an "attack" role both fall through to hit/miss.
  if (resolved.role === "self") return "activate";
  if (resolved.role === "influence") return hit ? "hit" : "resist";
  if (resolved.role === "response") return resolved.outcomes?.[0] ?? (hit ? "hit" : "miss");
  return hit ? "hit" : "miss";
}

/* ---------------- the immutable per-message record + revision handling (the Willpower-reroll gap) ----------------
 * reroll.js's confirmReroll calls message.update({rolls: messageRolls}) — it mutates the SAME ChatMessage in place, firing updateChatMessage, not a new
 * createChatMessage. Without this, a reroll that flips a miss into a hit (or the reverse) would play nothing, since the original createChatMessage already
 * consumed the one pending entry. `presented` remembers, per message this client itself presented, enough to recompute and correct the presentation — never
 * to replay an unrelated or already-correct one. */

const presented = new Map(); // message.id -> {actionId, revision, eventId, resolved, figureId, targetFigureId, seed, outcome}
function trimPresented() { while (presented.size > 150) presented.delete(presented.keys().next().value); }

const actionState = new Map(); // actionId -> {revision, eventId} — shared dedup for both this client's own presentations and ones received over the relay
function trimActionState() { while (actionState.size > 200) actionState.delete(actionState.keys().next().value); }

/** The one place a "this actionId, this revision" presentation actually gets drawn — used by both the local trigger (handleChatMessage/its update variant)
 * and the relay's "play-fx" receiver, so both paths get the same stale/duplicate-revision guard and the same cancel-the-old-one-first behavior for free. */
function presentAction({ actionId, revision, eventId, figureId, targetFigureId, resolved, outcome, seed }) {
  const prev = actionState.get(actionId);
  if (prev && revision <= prev.revision) return; // a duplicate delivery, or a stale/out-of-order revision — never redraw over a newer one
  if (prev) cancelEffect(prev.eventId);
  actionState.set(actionId, { revision, eventId }); trimActionState();
  playEffectAt({ figureId, targetFigureId, resolved, outcome, eventId, seed });
}

function handleChatMessage(message) {
  const authorId = message.author?.id ?? message.user?.id;
  if (authorId !== game.userId) return; // only the client that queued the pending entry has one to match against
  const roll = message.rolls?.[0];
  if (!roll || roll.options?.system === undefined) return; // not a wod5e roll (that class always carries roll.options.system)

  const now = Date.now();
  pending = pending.filter((p) => p.expiresAt > now);

  const actor = ChatMessage.getSpeakerActor(message.speaker);
  if (!actor) return;

  const idx = pending.findIndex((p) => p.actorId === actor.id && matchTitle(p.title, roll.options?.title ?? ""));
  if (idx < 0) return;
  const [entry] = pending.splice(idx, 1);

  const outcome = outcomeFor(entry.resolved, wasSuccessful(roll));
  const eventId = foundry.utils.randomID();
  presentAction({ actionId: entry.actionId, revision: 0, eventId, figureId: entry.figureId, targetFigureId: entry.targetFigureId, resolved: entry.resolved, outcome, seed: entry.seed });
  broadcastPlayFx({ actionId: entry.actionId, revision: 0, eventId, sourceFigureId: entry.figureId, targetFigureId: entry.targetFigureId, resolved: entry.resolved, outcome, seed: entry.seed });
  presented.set(message.id, { actionId: entry.actionId, revision: 0, eventId, resolved: entry.resolved, figureId: entry.figureId, targetFigureId: entry.targetFigureId, seed: entry.seed, outcome });
  trimPresented();
  if (entry.persistToggle && (outcome === "activate" || outcome === "hit")) offerPersistentToggle(actor, entry.figureId, entry.resolved.presetId);
}

function handleChatMessageUpdate(message) {
  const rec = presented.get(message.id);
  if (!rec) return; // not a message this client presented — including every message belonging to someone else's roll
  const roll = message.rolls?.[0];
  if (!roll) return;
  const outcome = outcomeFor(rec.resolved, wasSuccessful(roll));
  if (outcome === rec.outcome) return; // the reroll didn't actually change the outcome — nothing to correct
  const eventId = foundry.utils.randomID();
  const revision = rec.revision + 1;
  presentAction({ actionId: rec.actionId, revision, eventId, figureId: rec.figureId, targetFigureId: rec.targetFigureId, resolved: rec.resolved, outcome, seed: rec.seed });
  broadcastPlayFx({ actionId: rec.actionId, revision, eventId, sourceFigureId: rec.figureId, targetFigureId: rec.targetFigureId, resolved: rec.resolved, outcome, seed: rec.seed });
  presented.set(message.id, { ...rec, revision, eventId, outcome });
  trimPresented();
}

export function initEffects() {
  Hooks.on("createChatMessage", (message) => {
    try { handleChatMessage(message); } catch (err) { console.error("Mind's Theater — Battle Mode | failed to present an attack effect", err); }
  });
  Hooks.on("updateChatMessage", (message) => {
    try { handleChatMessageUpdate(message); } catch (err) { console.error("Mind's Theater — Battle Mode | failed to revise an attack effect", err); }
  });
  onPlayFx((msg) => {
    if (!msg?.resolved) return;
    if (msg.replay) { playEffectAt({ figureId: msg.sourceFigureId, targetFigureId: msg.targetFigureId, resolved: msg.resolved, outcome: msg.outcome, eventId: msg.eventId, seed: msg.seed }); showReplayBadge(); return; }
    presentAction({ actionId: msg.actionId, revision: msg.revision ?? 0, eventId: msg.eventId, figureId: msg.sourceFigureId, targetFigureId: msg.targetFigureId, resolved: msg.resolved, outcome: msg.outcome, seed: msg.seed });
  });
  onCancelAll(() => cancelAllEffects());
}

/* ---------------- playback: the bundled procedural engine, or the legacy DOM media player ---------------- */

let engine = null;
function motionParams() {
  const level = game.settings.get(MODULE_ID, "motionLevel") ?? "full";
  const systemReduced = (() => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) { return false; } })();
  return { reduced: level === "reduced" || (level === "full" && systemReduced), intensityScale: level === "subtle" ? .6 : 1 };
}
function sharedEngine() {
  if (engine) return engine;
  engine = new PortraitFX({
    root: document.body,
    sound: !!game.settings.get(MODULE_ID, "fxSound"),
    volume: (Number(game.settings.get(MODULE_ID, "fxVolume")) || 50) / 100,
    reducedMotion: motionParams().reduced,
    maxConcurrent: 8
  });
  return engine;
}

function figureEl(figureId) {
  return figureId ? document.querySelector(`#minds-theater .mt-actor[data-id="${CSS.escape(figureId)}"]`) : null;
}

const playing = new Map(); // eventId -> {kind:"procedural", handle} | {kind:"media", el, anim, timeoutId}
let lastPlayed = null; // the most recent fully-resolved args bundle — Replay's only memory, explicitly cosmetic

/** Plays `resolved` ({kind:"procedural"|"media", ...}, from effect-library.js's resolveEffect) from `figureId`'s portrait toward `targetFigureId`'s if given.
 * Silently does nothing if the attacker isn't on stage right now (e.g. removed between rolling and the chat message resolving), or if there's nothing to
 * play. Self-targeting (`targetFigureId === figureId`) needs no special-casing: both the procedural engine and the legacy travel math already resolve a
 * zero-length vector to a local-only treatment. */
export function playEffectAt({ figureId, targetFigureId, resolved, outcome, eventId, seed }) {
  if (!resolved || !figureId) return;
  const sourceEl = figureEl(figureId);
  if (!sourceEl) return;
  const targetEl = targetFigureId ? figureEl(targetFigureId) : null;
  lastPlayed = { figureId, targetFigureId, resolved, outcome, seed };
  if (resolved.kind === "procedural") playProcedural(sourceEl, targetEl, resolved, outcome, eventId, seed);
  else playMedia(sourceEl, targetEl, resolved, outcome, eventId);
}

function playProcedural(sourceEl, targetEl, resolved, outcome, eventId, seed) {
  const fx = sharedEngine();
  const { reduced, intensityScale } = motionParams();
  let handle;
  try {
    handle = fx.play(resolved.rendererId, {
      source: sourceEl, target: resolved.role === "self" ? null : targetEl, outcome,
      seed: Number(seed) || 1, intensity: (Number(resolved.intensity) || 1) * intensityScale, scale: Number(resolved.scale) || 1,
      sourceMotion: sourceEl, targetMotion: targetEl, reducedMotion: reduced
    });
  } catch (err) {
    console.error("Mind's Theater — Battle Mode | couldn't play preset", resolved.rendererId, err);
    return;
  }
  playing.set(eventId, { kind: "procedural", handle });
  handle.finished.then(() => playing.delete(eventId));
}

let fxLayer = null;
function ensureFxLayer() {
  if (fxLayer) return fxLayer;
  fxLayer = document.createElement("div");
  fxLayer.id = "mt-bm-fx-layer";
  document.body.appendChild(fxLayer);
  return fxLayer;
}

/** The legacy, pre-Effect-Library path: a raw imported {src, kind} never promoted into the library. Kept deliberately simple — one DOM <video>/<img>, no
 * procedural choreography — with one addition this batch: a plain miss branch (reduced opacity, no change to travel/impact) so even an unpromoted legacy
 * assignment gets *some* hit/miss distinction. */
function playMedia(sourceEl, targetEl, resolved, outcome, eventId) {
  const attackerRect = sourceEl.getBoundingClientRect();
  const targetRect = targetEl ? targetEl.getBoundingClientRect() : null;
  const centerOf = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const from = centerOf(attackerRect);
  const to = targetRect ? centerOf(targetRect) : from;
  const dx = to.x - from.x, dy = to.y - from.y;
  const travels = dx !== 0 || dy !== 0;

  const layer = ensureFxLayer();
  const isVideo = resolved.mediaKind === "video";
  const el = document.createElement(isVideo ? "video" : "img");
  el.className = `mt-bm-fx-item mt-bm-fx-${isVideo ? "video" : "image"}`;
  el.dataset.mtBmFx = eventId;
  el.src = resolved.src;
  el.style.opacity = outcome === "miss" || outcome === "resist" ? ".55" : "1"; // "resist" reads the same as "miss" here — the target wasn't affected either way
  if (isVideo) { el.muted = true; el.autoplay = true; el.playsInline = true; }
  const size = Math.max(attackerRect.width, attackerRect.height) * 1.6;
  el.style.width = `${size}px`; el.style.height = `${size}px`;
  el.style.left = `${from.x - size / 2}px`; el.style.top = `${from.y - size / 2}px`;
  layer.appendChild(el);

  const cleanup = () => { playing.delete(eventId); el.remove(); };
  const keyframes = travels
    ? [
        { transform: "translate(0px, 0px) scale(0.85)", opacity: 0.9 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5}px) scale(1.1)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.95)`, opacity: isVideo ? 1 : 0 }
      ]
    : [
        { transform: "scale(0.6)", opacity: 0 },
        { transform: "scale(1.15)", opacity: 1, offset: 0.3 },
        { transform: "scale(1)", opacity: isVideo ? 1 : 0.9 }
      ];
  const anim = el.animate(keyframes, { duration: travels ? 700 : 1000, easing: "ease-out", fill: "forwards" });

  let timeoutId = null;
  if (isVideo) {
    el.addEventListener("ended", cleanup, { once: true });
    el.addEventListener("error", cleanup, { once: true }); // a missing/blocked/unsupported file cleans up instead of leaving a broken frozen element
    el.play?.()?.catch?.(() => {}); // play() can reject (autoplay policy, unsupported codec) — never let that bubble up and never alter the roll
    timeoutId = setTimeout(cleanup, 6000); // backstop — don't trust a single completion signal
  } else {
    anim.finished.then(cleanup).catch(cleanup);
  }
  playing.set(eventId, { kind: "media", el, anim, timeoutId });
}

/** Stops and removes one in-flight effect immediately, wherever it is in its lifecycle (procedural handle or legacy DOM node). Safe to call for an
 * id that's already finished/unknown. */
export function cancelEffect(eventId) {
  const entry = playing.get(eventId);
  if (!entry) return;
  playing.delete(eventId);
  if (entry.kind === "procedural") { entry.handle.cancel(); return; }
  clearTimeout(entry.timeoutId);
  try { entry.anim?.cancel(); } catch (_) { /* already finished/cancelled */ }
  entry.el.remove();
}

/** Battle Mode exiting (toggled off, or this client's own Skip) clears every in-flight effect on this client. Called from overlay.js's redraw() on the same
 * branches that already tear down the dock/cards when Battle Mode stops showing, and from the GM's Skip-effects button (see relay.js's table-wide broadcast). */
export function cancelAllEffects() {
  for (const eventId of [...playing.keys()]) cancelEffect(eventId);
}

/** GM-only control: clears every in-flight effect on **every** connected client, not just the caller's own screen — a local-only cancelAllEffects() call
 * would not actually be "Skip" for the table. Purely cosmetic either way; nothing mechanical is touched. */
export function skipAllEffects() {
  cancelAllEffects();
  broadcastCancelAll();
}

/** GM-only: cosmetically replays the most recent fully-resolved presentation with a fresh event id, broadcast the same way — explicitly not a revision (the
 * actionId/history isn't touched) and never re-rolls or re-spends anything. No-ops if nothing has played yet this session. */
export function replayLast() {
  if (!lastPlayed) return;
  const eventId = foundry.utils.randomID();
  const args = { ...lastPlayed, eventId };
  playEffectAt(args);
  broadcastPlayFx({ actionId: null, revision: 0, eventId, sourceFigureId: args.figureId, targetFigureId: args.targetFigureId, resolved: args.resolved, outcome: args.outcome, seed: args.seed, replay: true });
  showReplayBadge();
}

let replayBadgeTimer = null;
function showReplayBadge() {
  let el = document.getElementById("mt-bm-replay-badge");
  if (!el) {
    el = document.createElement("div");
    el.id = "mt-bm-replay-badge";
    el.innerHTML = `<i class="fa-solid fa-clock-rotate-left"></i> Replay`;
    document.body.appendChild(el);
  }
  el.classList.add("mt-bm-on");
  clearTimeout(replayBadgeTimer);
  replayBadgeTimer = setTimeout(() => el.classList.remove("mt-bm-on"), 1500);
}
