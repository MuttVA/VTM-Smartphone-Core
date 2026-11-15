// The Effect Library's catalog: the 22 bundled procedural presets (shipped in code, from vendor/portrait-fx.js — a fresh install has a populated library with zero
// configuration), merged with GM-created variants (a duplicate of a built-in with overridden name/intensity/scale/color/tags, or a promoted legacy media
// assignment) kept in a world setting. Mirrors the exact precedent Mind's Theater's own saved-Groups feature already establishes (minds-theater/scripts/state.js:
// game.settings.register(MODULE_ID, "groupPresets", {scope:"world", config:false, type:Array, default:[]})) — Foundry enforces world-scope settings as
// GM-write-only automatically, so no custom permission check is needed for "the GM curates/publishes shared presets."

import { MODULE_ID } from "./adapter.js";
import { PRESETS as BUILTIN } from "./vendor/portrait-fx.js";

const BUILTIN_BY_ID = new Map(BUILTIN.map((p) => [`core:${p.id}`, p]));

/** User request: back up the procedural originals (done — see minds-theater-wod5e-backup-procedural-<date> alongside this module's own folder) and fill the
 * built-in catalog slots with real JB2A clips (installed: jb2a_patreon) wherever a genuinely fitting asset exists in that library. A preset id with no entry
 * here keeps its original procedural renderer — Dodge/Block/Form/Obfuscate/Neutral had no good match in the installed pack (no dedicated dodge/block cue, no
 * invisibility/mist asset found under Generic/), so forcing a mismatched clip onto them would read worse than what they already had. Paths verified to exist
 * in the installed jb2a_patreon pack, not guessed. Re-running the Auto-resolver/picker/broadcast needs no changes — these are still ordinary "core:<id>"
 * catalog entries, just {kind:"media"} instead of {kind:"procedural"}. */
const JB2A_MEDIA = {
  pistol: "modules/jb2a_patreon/Library/Generic/Muzzle_Flash/MuzzleFlashBurst01_01_Regular_Yellow_600x300.webm",
  rifle: "modules/jb2a_patreon/Library/Generic/Muzzle_Flash/MuzzleFlashBurst01_02_Regular_Yellow_600x300.webm",
  shotgun: "modules/jb2a_patreon/Library/Generic/Muzzle_Flash/MuzzleFlashBurst01_03_Regular_Yellow_600x300.webm",
  arrow: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Ranged/Arrow01_01_Regular_White_15ft_1000x400.webm",
  slash: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/GenericSlash01_01_Regular_Orange_800x600.webm",
  thrust: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/Group01/MeleeAttack01_BoneSword01_01_800x600.webm",
  jab: "modules/jb2a_patreon/Library/Generic/Unarmed_Attacks/Unarmed_Strike/UnarmedStrikeNoHit_01_Regular_Yellow_800x600.webm",
  heavy: "modules/jb2a_patreon/Library/Generic/Unarmed_Attacks/Unarmed_Strike/UnarmedStrike_01_Dark_Purple_Physical01_800x600.webm",
  claw: "modules/jb2a_patreon/Library/Generic/Creature/Claw/CreatureAttackClaw_001_001_Red_800x600.webm",
  bite: "modules/jb2a_patreon/Library/Generic/Creature/Claw/CreatureAttackClaw_001_002_Red_800x600.webm",
  dominate: "modules/jb2a_patreon/Library/Generic/Magic_Signs/Runes/AbjurationRuneComplete_01_Regular_Grey_400x400.webm",
  presence: "modules/jb2a_patreon/Library/Generic/Magic_Signs/Runes/AbjurationRuneComplete_01_Regular_Orange_400x400.webm",
  blood: "modules/jb2a_patreon/Library/Generic/Magic_Signs/Runes/AbjurationRuneComplete_01_Regular_Red_400x400.webm",
  oblivion: "modules/jb2a_patreon/Library/Generic/Impact/DropShadow_01_Dark_Black_400x400.webm",
  self: "modules/jb2a_patreon/Library/Generic/Magic_Signs/Runes/AbjurationRuneComplete_01_Regular_Pink_400x400.webm",
  celerity: "modules/jb2a_patreon/Library/Generic/Energy/Teleport/Teleport01_01_Regular_Blue_500x300.webm",
  potence: "modules/jb2a_patreon/Library/Generic/Unarmed_Attacks/Unarmed_Strike/UnarmedStrike_01_Dark_Purple_Magical01_800x600.webm",
  fortitude: "modules/jb2a_patreon/Library/Generic/Magic_Signs/Runes/AbjurationRuneComplete_01_Regular_Green_400x400.webm"
};

/** A built-in's catalog-facing shape, under its stable "core:<id>" catalog id — kept distinct from its renderer id (`rendererId`) so a GM variant can point at
 * the same renderer under its own separate catalog id, and so a JB2A-backed entry (see JB2A_MEDIA above) still resolves correctly everywhere a procedural one
 * would — the Auto-resolver, the picker, and the broadcast payload only ever deal with the catalog id and {kind, ...}, never the renderer directly. */
function builtinEntry(p) {
  const jb2a = JB2A_MEDIA[p.id];
  const base = {
    id: `core:${p.id}`, builtin: true, name: p.label, category: p.category, description: p.description,
    tags: [p.category.toLowerCase()], family: p.role, color: p.color, revision: 0
  };
  if (jb2a) return { ...base, kind: "media", src: jb2a, mediaKind: "video" };
  return { ...base, kind: "procedural", rendererId: p.id, intensity: 1, scale: 1 };
}

/** GM-created variants — world-scope, so Foundry itself restricts writes to the GM. Never raw drawing code: {id, rendererId|src, kind, name, tags, intensity,
 * scale, color, revision} only. */
export function allVariants() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, "effectVariants") ?? []);
}

export async function saveVariant(variant) {
  const list = allVariants().filter((v) => v.id !== variant.id);
  list.push(variant);
  await game.settings.set(MODULE_ID, "effectVariants", list);
}

export async function deleteVariant(id) {
  await game.settings.set(MODULE_ID, "effectVariants", allVariants().filter((v) => v.id !== id));
}

/** The full merged catalog: every built-in (always present, always first by category) plus every GM variant. A variant never replaces or removes its built-in —
 * duplicating "Pistol" into a louder "Pistol — Loud" variant leaves the original Pistol exactly as it was. */
export function allPresets() {
  return [...BUILTIN.map(builtinEntry), ...allVariants()];
}

export function presetById(id) {
  if (!id) return null;
  return allPresets().find((p) => p.id === id) ?? null;
}

/** The renderer-facing shape for a procedural preset: whatever vendor/portrait-fx.js's own PRESETS entry says about role/outcomes/duration/contact, with the
 * catalog entry's own color/intensity/scale as the per-preset defaults `effects.js` passes into PortraitFX.play(). Returns null for a media-kind entry. */
export function rendererPresetOf(entry) {
  if (!entry || entry.kind !== "procedural") return null;
  return BUILTIN_BY_ID.get(`core:${entry.rendererId}`) ?? BUILTIN.find((p) => p.id === entry.rendererId) ?? null;
}

/* ---------------- per-viewer Favorites / Recent (client settings — no GM involvement needed to favorite something) ---------------- */

export function favorites() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, "effectFavorites") ?? []);
}

export async function toggleFavorite(id) {
  const list = favorites();
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1); else list.push(id);
  await game.settings.set(MODULE_ID, "effectFavorites", list);
}

export function recent() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, "effectRecent") ?? []);
}

export async function markRecent(id) {
  const list = recent().filter((x) => x !== id);
  list.unshift(id);
  await game.settings.set(MODULE_ID, "effectRecent", list.slice(0, 8));
}
