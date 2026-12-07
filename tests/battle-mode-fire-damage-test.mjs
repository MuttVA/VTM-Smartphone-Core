// Battle Mode 0.24.0: fire weapons (house rule). On a hit the margin doesn't count; the weapon's rating lands as flat Aggravated.
// Run: node --import ./tests/battle-mode/register.mjs tests/battle-mode-fire-damage-test.mjs
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
const M = pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "minds-theater-wod5e", "scripts")).href + "/";
globalThis.foundry = { utils: { getProperty: (o, p) => p.split(".").reduce((a, k) => a?.[k], o), deepClone: (x) => structuredClone(x), randomID: () => "x" } };
globalThis.game = { user: { isGM: true, id: "GM" }, userId: "GM", i18n: { localize: (s) => s }, users: { activeGM: { id: "GM" } }, socket: { emit() {}, on() {} }, modules: { get: () => null }, settings: { get: () => "always" } };
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); } else console.log("ok  ", m); };
const s = await import(M + "strikes.js");
ok(s.finalDamage(7, { type: "fire", weapon: 4 }) === 4, "shotgun +4, margin 7: flat 4");
ok(s.finalDamage(1, { type: "fire", weapon: 4 }) === 4, "shotgun +4, margin 1: still 4");
ok(s.finalDamage(0, { type: "fire", weapon: 4 }) === 0, "a miss does nothing");
ok(s.finalDamage(7, { type: "halved", weapon: 4 }) === 6 && s.finalDamage(7, { type: "aggravated", weapon: 4 }) === 11, "other types unchanged");
ok(s.isAggravated("fire") && s.isAggravated("aggravated") && !s.isAggravated("halved"), "fire counts as Aggravated");
ok(s.damageControlsHtml({ type: "fire", weapon: 4 }).includes('data-dmg-type="fire"'), "Fire button in the damage block");
console.log(fails ? `${fails} failed` : "all passed");
process.exitCode = fails ? 1 : 0;
