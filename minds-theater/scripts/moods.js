// A backdrop's mood: the Jukebox music and the light that come with a picture. When a picture with a mood becomes the Theater's backdrop (a card in the Scenes tab, Tonight's set
// list, Scene Scout, Night Desk), its light goes on the stage and its music starts, so one click changes the room. Weather is left alone.
//
// Kept in the world setting "moods": { [picture path]: { time, tint, strength, music } }
//   time      "" (leave the light as it is), a time-of-day key from TIME_PRESETS ("night", "midnight"...), or "custom" (tint + strength)
//   music     "" (leave the music), "silence" (pause the Jukebox), or { playlistId, trackId? } (a Jukebox playlist, from its first song or from one song)
// The rules (top) have no Foundry in them: tests/minds-theater-moods-test.mjs.

import { MODULE_ID, TIME_PRESETS, lightFromPreset } from "./state.js";

const AMBIANCE_ID = "vtm-chronicle-ambiance";
const clean = (src) => (typeof src === "string" ? src.trim().replace(/^\/+/, "") : "");
const HEX = /^#[0-9a-f]{6}$/i;

/* ---------------- rules ---------------- */

/** A mood read back safely, or null when it changes nothing. */
export function normalizeMood(raw, { times = TIME_PRESETS } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const time = raw.time === "custom" || times[raw.time] ? raw.time : "";
  const tint = HEX.test(raw.tint ?? "") ? raw.tint.toLowerCase() : "#7a0f1c";
  const strength = Math.max(0, Math.min(1, Number(raw.strength ?? 0.35) || 0));
  let music = "";
  if (raw.music === "silence") music = "silence";
  else if (raw.music && typeof raw.music === "object" && typeof raw.music.playlistId === "string" && raw.music.playlistId) {
    music = { playlistId: raw.music.playlistId, ...(typeof raw.music.trackId === "string" && raw.music.trackId ? { trackId: raw.music.trackId } : {}) };
  }
  if (!time && !music) return null;
  return { time, ...(time === "custom" ? { tint, strength } : {}), music };
}

/** The light a mood puts on the stage: { time, light } for the atmosphere, or null to leave it. */
export function moodLight(mood, { fromPreset = lightFromPreset } = {}) {
  const m = normalizeMood(mood);
  if (!m?.time) return null;
  if (m.time !== "custom") return { time: m.time, light: fromPreset(m.time) };
  const base = fromPreset("default");
  const dark = lum(m.tint) < 0.4;
  return { time: "custom", light: { ...base, tint: m.tint, tintStrength: m.strength, blend: dark ? "multiply" : "soft-light", brightness: dark ? Math.max(0.55, 1 - m.strength * 0.5) : base.brightness } };
}

const lum = (hex) => {
  const n = parseInt(String(hex).slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

/**
 * What the Jukebox should do for a mood: { play: { playlistId, index } }, { silence: true }, or null (leave it). `playlists` [{ id, tracks: [{ id }] }], `now` the Jukebox's now playing
 * ({ playlistId, trackId, isPlaying }). Music that is already playing is left alone, so going between two pictures with the same playlist doesn't restart the song.
 */
export function musicPlan(mood, { playlists = [], now = {} } = {}) {
  const m = normalizeMood(mood);
  if (!m?.music) return null;
  if (m.music === "silence") return now?.isPlaying ? { silence: true } : null;
  const pl = playlists.find((p) => p.id === m.music.playlistId);
  if (!pl?.tracks?.length) return null;
  const playing = !!now?.isPlaying && now.playlistId === pl.id;
  if (m.music.trackId) {
    const index = pl.tracks.findIndex((t) => t.id === m.music.trackId);
    if (index < 0) return playing ? null : { play: { playlistId: pl.id, index: 0 } };
    return playing && now.trackId === m.music.trackId ? null : { play: { playlistId: pl.id, index } };
  }
  return playing ? null : { play: { playlistId: pl.id, index: 0 } };
}

/** A short line for a mood ("Midnight · Lounge Act"), for a card's tooltip. */
export function moodLabel(mood, { playlists = [], times = TIME_PRESETS } = {}) {
  const m = normalizeMood(mood, { times });
  if (!m) return "";
  const parts = [];
  if (m.time === "custom") parts.push("Own light color");
  else if (m.time) parts.push(`${times[m.time]?.label ?? m.time} light`);
  if (m.music === "silence") parts.push("Jukebox off");
  else if (m.music) {
    const pl = playlists.find((p) => p.id === m.music.playlistId);
    const tr = m.music.trackId ? pl?.tracks?.find((t) => t.id === m.music.trackId) : null;
    parts.push(pl ? `♪ ${pl.name}${tr ? `: ${tr.title}` : ""}` : "♪ a Jukebox playlist that is gone");
  }
  return parts.join(" · ");
}

/* ---------------- the store (Foundry) ---------------- */

export function getMoods() {
  try { return game.settings.get(MODULE_ID, "moods") ?? {}; } catch { return {}; }
}

/** The mood of a picture, or null. */
export const moodOf = (src) => normalizeMood(getMoods()[clean(src)]);

/** Save (or with null, clear) a picture's mood. GM. */
export async function setMood(src, mood) {
  const key = clean(src);
  if (!key || !game.user.isGM) return;
  const all = { ...getMoods() };
  const m = normalizeMood(mood);
  if (m) all[key] = m;
  else delete all[key];
  await game.settings.set(MODULE_ID, "moods", all);
}

/** The Jukebox, if it's here and new enough: { jukebox: { playlists(), nowPlaying(), play(playlistId, index), stop() } }. */
export function jukebox() {
  const api = game.modules.get(AMBIANCE_ID);
  return api?.active && api.api?.jukebox?.playlists ? api.api : null;
}
export const jukeboxPlaylists = () => jukebox()?.jukebox.playlists() ?? [];

/** The music part of a mood, done (the light is set with the backdrop, in the same change). */
export async function playMoodMusic(src) {
  const m = moodOf(src);
  const amb = jukebox();
  if (!m?.music || !amb) return;
  const plan = musicPlan(m, { playlists: amb.jukebox.playlists(), now: amb.jukebox.nowPlaying() });
  try {
    if (plan?.silence) await amb.jukebox.stop();
    else if (plan?.play) await amb.jukebox.play(plan.play.playlistId, plan.play.index);
  } catch (err) {
    console.warn(`${MODULE_ID} | mood music`, err);
  }
}
