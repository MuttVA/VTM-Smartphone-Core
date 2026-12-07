// Battle Mode 0.23.1: a Blood Surge Rouse check ("Rousing Blood - Punch") lands in chat before the roll it belongs to and must not be taken as the strike.
// Run: node --import ./tests/battle-mode/register.mjs tests/battle-mode-rouse-order-test.mjs
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
const M = pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "minds-theater-wod5e", "scripts")).href + "/";
const handlers = {};
globalThis.foundry = { utils: { getProperty: (o, p) => p.split(".").reduce((a, k) => a?.[k], o), deepClone: (x) => structuredClone(x), randomID: () => Math.random().toString(36).slice(2) } };
globalThis.game = {
  user: { isGM: false, id: "P1" }, userId: "P1", i18n: { localize: (s) => (s === "WOD5E.VTM.RousingBlood" ? "Rousing Blood" : s) },
  users: { activeGM: { id: "GM" }, get: () => ({ name: "P" }) },
  socket: { emit() {}, on: (ch, h) => (handlers[ch] = h) },
  modules: { get: () => null }, settings: { get: (m, k) => (k === "round" ? 2 : k === "autoDamage" ? true : "always") }
};
const hookFns = {};
globalThis.Hooks = { on(n, f) { (hookFns[n] ??= []).push(f); }, once() {}, callAll(n, ...a) { for (const f of hookFns[n] ?? []) f(...a); } };
globalThis.fromUuidSync = () => null;
globalThis.ui = { notifications: { info() {}, warn() {} } };
globalThis.document = { querySelector: () => null, getElementById: () => null, body: { classList: { contains: () => false } } };
globalThis.CSS = { escape: (s) => s };
const travis = { id: "travis", type: "vampire", name: "Travis Davenport", system: { gamesystem: "vampire", hunger: { value: 3 } }, isOwner: true };
globalThis.ChatMessage = { getSpeakerActor: () => travis };
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); } else console.log("ok  ", m); };

const claims = await import(M + "claims.js");
const strikes = await import(M + "strikes.js");
const auras = await import(M + "auras.js");
ok(claims.isRouseTitle("Rousing Blood - Punch") && claims.isRouseTitle("Rousing Blood") && !claims.isRouseTitle("Punch") && !claims.isRouseTitle("Brawl + Strength"), "isRouseTitle");

strikes.initStrikes();
auras.initAuras();
const msg = (id, title, basic, hunger) => ({ id, author: { id: "P1" }, speaker: { actor: "travis" }, flavor: "", rolls: [{ options: { system: "vampire", title, difficulty: 0 }, terms: [{ results: basic.map((result) => ({ result })) }, null, { results: hunger.map((result) => ({ result })) }] }] });
strikes.registerPendingStrike({ actor: travis, title: "Punch", figureId: "f1", targetId: null, move: "punch" });
const rouse = msg("mR", "Rousing Blood - Punch", [], [3]);
const real = msg("mP", "Punch", [7, 8, 2, 9, 6, 1], [4, 5]);
ok(claims.handlesRoll(rouse), "the Rouse check is kept off Combat FX while the strike is pending");
Hooks.callAll("createChatMessage", rouse);
ok(claims.handlesRoll(real), "after the Rouse check, the strike is still waiting for the real roll");
try { Hooks.callAll("createChatMessage", real); } catch (err) { /* playing the strike needs a stage */ }
ok(claims.handlesRoll(real), "the real Punch roll is the one taken");
ok(!claims.handlesRoll(msg("mX", "Punch", [6], [])), "nothing left pending afterwards");

auras.registerPendingAura({ actor: travis, title: "Lightning Strike", figureId: "f1", key: "celerity" });
Hooks.callAll("createChatMessage", msg("aR", "Rousing Blood - Lightning Strike", [], [2]));
ok(claims.handlesRoll(msg("aP", "Lightning Strike", [6], [])), "aura still waits for the Power's own roll after its Rouse check");

console.log(fails ? `${fails} failed` : "all passed");
process.exitCode = fails ? 1 : 0;
