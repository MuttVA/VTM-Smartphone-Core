// The Auto-resolver: picks a sensible built-in preset for an attack/activation with no explicit assignment, so a common weapon already has a suitable animation
// the first time it's used — opening the Effect Library is optional customization, not a prerequisite. Resolves lazily, at roll time (see pool-editor.js's
// registerPendingEffect call), never writes a new assignment onto the Item/Actor — renaming a weapon or editing a GM rule changes the *next* Auto match, no
// migration needed, and an explicit Preset/Off assignment is never touched by any of this.
//
// Field paths verified against the installed wod5e system source, not guessed:
//  - system/item/data-models/shared/weapon-item-model.js + system/api/def/weapons.js: item.system.weaponType is one of exactly "ranged" | "melee" |
//    "supernatural" — nothing more specific exists anywhere in wod5e (no "pistol"/"shotgun" subtype field). Structured matching can only narrow which of these
//    three buckets a name-alias match is allowed to pick from.
//  - system/item/data-models/vtm/power-item-model.js + system/api/def/disciplines.js: Vampire Powers carry item.system.discipline, one of exactly
//    animalism|auspex|celerity|dominate|fortitude|obfuscate|potence|presence|protean|sorcery|oblivion|alchemy|rituals|ceremonies (Blood Sorcery's real id is
//    "sorcery", not a guessable "bloodSorcery"). Werewolf Gifts (giftType/renown) and Hunter Edges (edge) carry no equivalent field — there is nothing
//    structured to map for those game lines, so they fall straight through to name matching.
//
// Name/alias matching only ever reads the action's own short name — never a description, never the whole Actor sheet, never every trait in an edited dice
// pool — and only for a real weapon Item or bare Unarmed, never a free-text custom-attack name. A player-typed custom attack name is prose-like and far more
// prone to an accidental false match ("Rifle through pockets") than a weapon's own name field; custom attacks fall through to GM rules, explicit tags, and the
// safe fallback only. A Discipline being present in a pool is not enough on its own either — only the actual rolled Power Item's own system.discipline counts.

import { MODULE_ID } from "./adapter.js";

const stripDiacritics = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
/** Case/Unicode/accent/punctuation/repeated-whitespace normalized, for literal token/phrase matching — never treated as a regex. */
export function normalize(s) {
  return stripDiacritics(String(s ?? "").toLowerCase()).replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

const RANGED_ALIASES = [
  { phrase: "assault rifle", presetId: "rifle" },
  { phrase: "submachine gun", presetId: "rifle" },
  { tokens: ["rifle", "carbine", "smg"], presetId: "rifle" },
  { tokens: ["shotgun", "scattergun", "buckshot"], presetId: "shotgun" },
  { tokens: ["pistol", "handgun", "revolver", "sidearm"], presetId: "pistol" },
  { tokens: ["bow", "crossbow"], presetId: "arrow" }
];
const MELEE_ALIASES = [
  { phrase: "heavy punch", presetId: "heavy" },
  { phrase: "hammer fist", presetId: "heavy" },
  { tokens: ["haymaker", "uppercut"], presetId: "heavy" },
  { tokens: ["thrust", "stab", "rapier"], presetId: "thrust" },
  { tokens: ["knife", "dagger", "sword", "machete", "pocketknife"], presetId: "slash" },
  { tokens: ["punch", "jab", "unarmed", "fist"], presetId: "jab" },
  { tokens: ["claw", "claws", "talon", "talons", "rake"], presetId: "claw" },
  { tokens: ["bite", "fangs"], presetId: "bite" }
];
/** Vampire Discipline id -> this catalogue's preset. Disciplines with no matching preset (animalism, auspex, protean, alchemy, rituals, ceremonies)
 * intentionally fall through to the safe fallback rather than guessing. */
export const DISCIPLINE_PRESET = {
  dominate: "dominate", presence: "presence", sorcery: "blood", oblivion: "oblivion",
  celerity: "celerity", potence: "potence", fortitude: "fortitude", obfuscate: "obfuscate"
};

/** The best (longest-phrase-wins, then any token) match in `list` for `rawText`, or null. */
function matchAliasList(list, rawText) {
  const norm = normalize(rawText);
  if (!norm) return null;
  const words = new Set(norm.split(" "));
  let best = null;
  for (const entry of list) {
    if (entry.phrase) {
      const p = normalize(entry.phrase);
      if ((" " + norm + " ").includes(" " + p + " ")) {
        const specificity = p.split(" ").length * 100;
        if (!best || specificity > best.specificity) best = { presetId: entry.presetId, label: entry.phrase, specificity };
      }
    } else {
      for (const tok of entry.tokens) {
        if (words.has(tok) && (!best || best.specificity < 10)) best = { presetId: entry.presetId, label: tok, specificity: 10 };
      }
    }
  }
  return best;
}

/* ---------------- GM-authored rule overrides (world setting; Foundry enforces GM-only writes) ---------------- */

export function autoRules() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, "effectAutoRules") ?? []);
}
export async function saveAutoRule(rule) {
  const list = autoRules().filter((r) => r.id !== rule.id);
  list.push(rule);
  list.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || String(a.id).localeCompare(String(b.id)));
  await game.settings.set(MODULE_ID, "effectAutoRules", list);
}
export async function deleteAutoRule(id) {
  await game.settings.set(MODULE_ID, "effectAutoRules", autoRules().filter((r) => r.id !== id));
}
/** `rule.match` is matched as a literal phrase (never a regex) against the action's normalized name. `rule.scope`, if set, restricts it to that `context.kind`. */
function matchGmRules(context) {
  const norm = normalize(context.name);
  for (const rule of autoRules()) {
    if (!rule.match || !rule.presetId) continue;
    if (rule.scope && rule.scope !== context.kind) continue;
    const p = normalize(rule.match);
    if (p && (" " + norm + " ").includes(" " + p + " ")) return rule;
  }
  return null;
}

/**
 * `context`: {kind: "weapon"|"unarmed"|"custom"|"power", name, weaponType?, discipline?, tags?: string[]}.
 * Returns {presetId, matchLabel} — never throws, always resolves to *something* playable (the "neutral" fallback at worst).
 */
export function resolveAuto(context) {
  const rule = matchGmRules(context);
  if (rule) return { presetId: rule.presetId, matchLabel: `Rule "${rule.match}"` };

  if (context.discipline && DISCIPLINE_PRESET[context.discipline]) {
    return { presetId: DISCIPLINE_PRESET[context.discipline], matchLabel: `Discipline: ${context.discipline}` };
  }

  if (context.tags?.length) {
    const tagHit = matchAliasList([...RANGED_ALIASES, ...MELEE_ALIASES], context.tags.join(" "));
    if (tagHit) return { presetId: tagHit.presetId, matchLabel: `Tag "${tagHit.label}"` };
  }

  // Name matching: only for a real weapon Item (scoped to its own declared bucket) or bare Unarmed — never a free-text custom-attack name or a Power (Powers
  // are handled entirely by the structured discipline check above; an unmatched Discipline falls straight to the generic fallback below, not name matching).
  if (context.kind === "weapon" || context.kind === "unarmed") {
    const pool = context.weaponType === "ranged" ? RANGED_ALIASES
      : context.weaponType === "melee" ? MELEE_ALIASES
      : context.weaponType === "supernatural" ? []
      : [...RANGED_ALIASES, ...MELEE_ALIASES]; // Unarmed has no weaponType at all
    const hit = matchAliasList(pool, context.name);
    if (hit) return { presetId: hit.presetId, matchLabel: `Matched "${hit.label}"` };
  }

  if (context.weaponType === "ranged") return { presetId: "pistol", matchLabel: "Unknown ranged weapon" };
  if (context.weaponType === "melee" || context.kind === "unarmed") return { presetId: "jab", matchLabel: "No specific match" };
  return { presetId: "neutral", matchLabel: "No specific match" };
}
