// Combat FX 0.3.0 + Battle Mode 0.22.0: Combat FX stays quiet for rolls Battle Mode plays, and a power plays once, not again for its Rouse check.
// Run: node --import ./tests/battle-mode/register.mjs tests/combat-fx-battle-mode-test.mjs
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BM = pathToFileURL(path.join(ROOT, "minds-theater-wod5e", "scripts")).href + "/";
const FX = pathToFileURL(path.join(ROOT, "vtm-chronicle-combat-fx", "scripts")).href + "/";

let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); } else console.log("ok  ", m); };

const settings = { "minds-theater-wod5e.active": false, "vtm-chronicle-combat-fx.withBattleMode": "defer", "vtm-chronicle-combat-fx.enabled": true };
const modules = { "minds-theater-wod5e": { active: true }, sequencer: { active: true } };
globalThis.foundry = { utils: { getProperty: (o, p) => p.split(".").reduce((a, k) => a?.[k], o), deepClone: (x) => structuredClone(x), randomID: () => Math.random().toString(36).slice(2) } };
globalThis.game = {
  user: { isGM: false, id: "P1", targets: new Set() }, userId: "P1", i18n: { localize: (s) => s },
  users: { activeGM: { id: "GM" }, filter: () => [] },
  socket: { emit() {}, on() {} },
  modules: { get: (id) => modules[id] ?? null },
  settings: { get: (m, k) => settings[`${m}.${k}`] ?? (k === "round" ? 1 : "always") }
};
const hookFns = {};
globalThis.Hooks = { on(n, f) { (hookFns[n] ??= []).push(f); }, once() {}, callAll(n, ...a) { for (const f of hookFns[n] ?? []) f(...a); } };
globalThis.ui = { notifications: { info() {}, warn() {} } };
globalThis.fromUuidSync = () => null;
globalThis.document = { querySelector: () => null, body: { classList: { contains: () => false } } };
const actor = { id: "A1", name: "Velvet", items: [{ id: "I1", name: "Claws", type: "power" }, { id: "I2", name: "Switchblade", type: "weapon", system: { weaponType: "melee" } }], getActiveTokens: () => [{ id: "T1" }] };
globalThis.ChatMessage = { getSpeakerActor: () => actor, create() {} };

const claims = await import(BM + "claims.js");
const strikes = await import(BM + "strikes.js");
const auras = await import(BM + "auras.js");
strikes.initStrikes();
auras.initAuras();
const fxBm = await import(FX + "battle-mode.js");
const detect = await import(FX + "roll-detect.js");

let n = 0;
const msg = (title, total = 3) => ({ id: `m${++n}`, author: { id: "P1" }, speaker: {}, rolls: [{ total, options: { system: "vampire", title, difficulty: 0 }, terms: [] }] });
modules["minds-theater-wod5e"].api = { handlesRoll: claims.handlesRoll };

// A dock strike: Battle Mode has a pending strike for "Switchblade".
strikes.registerPendingStrike({ actor, title: "Switchblade", figureId: "F1", targetId: null, move: "slash" });
let m = msg("Switchblade");
ok(fxBm.battleModeHandles(m), "pending dock strike: Combat FX defers when it runs first (peek)");
for (const f of hookFns.createChatMessage) f(m); // Battle Mode takes it (no target, so it finishes the strike)
ok(fxBm.battleModeHandles(m), "Combat FX still defers when Battle Mode ran first (claimed)");
ok(!fxBm.battleModeHandles(msg("Switchblade")), "a later sheet roll of the same weapon still plays");

// Discipline from the dock: aura pending covers the power roll and its Rouse check.
auras.registerPendingAura({ actor, title: "Claws", figureId: "F1", key: "protean" });
ok(fxBm.battleModeHandles(msg("Claws")), "dock Discipline roll defers");

// Someone else's message is never claimed here.
strikes.registerPendingStrike({ actor, title: "Switchblade", figureId: "F1", targetId: null, move: "slash" });
const other = { ...msg("Switchblade"), author: { id: "P2" } };
ok(!fxBm.battleModeHandles(other), "another user's roll isn't this client's to claim");

// Modes.
settings["vtm-chronicle-combat-fx.withBattleMode"] = "always";
ok(!fxBm.battleModeHandles(msg("Switchblade")), "always: plays even for a pending dock strike");
settings["vtm-chronicle-combat-fx.withBattleMode"] = "fights";
ok(!fxBm.battleModeHandles(msg("Anything")), "fights: plays when no fight is running");
settings["minds-theater-wod5e.active"] = true;
ok(fxBm.battleModeHandles(msg("Anything")), "fights: quiet during a fight");
settings["vtm-chronicle-combat-fx.withBattleMode"] = "defer";
delete modules["minds-theater-wod5e"].api;
ok(fxBm.battleModeHandles(msg("Anything")), "old Battle Mode (no api): quiet during a fight");
settings["minds-theater-wod5e.active"] = false;
ok(!fxBm.battleModeHandles(msg("Anything")), "old Battle Mode (no api): plays outside fights");
modules["minds-theater-wod5e"].active = false;
settings["minds-theater-wod5e.active"] = true;
ok(!fxBm.battleModeHandles(msg("Anything")), "Battle Mode not active: always plays");

// Rouse check pairs.
const main = detect.readCombatRoll(msg("Claws"));
const rouse = detect.readCombatRoll(msg("Rouse the Blood - Claws"));
ok(main && !main.subRoll && main.item.id === "I1", "power roll reads as the item itself");
ok(rouse && rouse.subRoll && rouse.item.id === "I1", "Rouse check reads as a sub-roll of the item");
ok(detect.firstOfPair(main, 1000) && !detect.firstOfPair(rouse, 2500), "Rouse check right after its power roll doesn't play again");
ok(detect.firstOfPair({ ...rouse, item: { id: "I9" } }, 3000), "Rouse-only power (no roll of its own) plays");
ok(detect.firstOfPair(rouse, 20000), "a Rouse check long after the last roll plays");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
