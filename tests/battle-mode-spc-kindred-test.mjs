// Battle Mode 0.20.0: Quick SPC pools, Kindred-only Hunger, and the relay channel. Run: node --import ./tests/battle-mode/register.mjs tests/battle-mode-spc-kindred-test.mjs
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
const M = pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "minds-theater-wod5e", "scripts")).href + "/";
const sent = []; const handlers = {};
globalThis.foundry = { utils: { getProperty: (o, p) => p.split(".").reduce((a, k) => a?.[k], o), deepClone: (x) => structuredClone(x), randomID: () => Math.random().toString(36).slice(2) } };
globalThis.game = {
  user: { isGM: false, id: "P1" }, userId: "P1", i18n: { localize: (s) => s },
  users: { activeGM: { id: "GM" } },
  socket: { emit: (ch, msg) => sent.push([ch, msg]), on: (ch, h) => (handlers[ch] = h) },
  modules: { get: () => null }, settings: { get: (m, k) => (k === "round" ? 2 : k === "autoDamage" ? true : "always") }
};
const hookFns = {};
globalThis.Hooks = { on(n, f) { (hookFns[n] ??= []).push(f); }, once() {}, callAll(n, ...a) { for (const f of hookFns[n] ?? []) f(...a); } };
globalThis.fromUuidSync = (u) => ({ name: u === "Actor.pc" ? "Velvet" : "Someone" });
globalThis.ui = { notifications: { info() {}, warn() {} } };
const rolled = [];
globalThis.WOD5E = { api: { RollFromDataset: (a) => rolled.push(a) } };
class FakeItem { constructor(d, o) { Object.assign(this, structuredClone(d)); this.parent = o?.parent; } toObject() { const { parent, ...r } = this; return structuredClone(r); } }
globalThis.Item = { implementation: FakeItem };
const a = await import(M + "adapter.js");
const rolls = await import(M + "rolls.js");
const feel = await import(M + "feel.js");
const relay = await import(M + "relay.js");
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); } else console.log("ok  ", m); };

const soldier = { type: "spc", system: { spcType: "ghoul", gamesystem: "vampire", hunger: { value: 1 }, standarddicepools: { physical: { value: 4 }, social: { value: 3 }, mental: { value: 3 } }, exceptionaldicepools: { brawl: { value: 6, active: true, displayName: "Brawl" }, athletics: { value: 5, active: true }, melee: { value: 0 } } }, isOwner: true, name: "Soldier" };
const ruby = { type: "spc", system: { spcType: "mortal", gamesystem: "mortal", hunger: { value: 1 }, standarddicepools: { physical: { value: 3 } }, exceptionaldicepools: {} }, isOwner: true };
const vamp = { type: "vampire", system: { gamesystem: "vampire", hunger: { value: 3, max: 5 } }, isOwner: true };
const ghoul = { type: "ghoul", system: { gamesystem: "vampire", hunger: { value: 1 } }, isOwner: true };
const spcVamp = { type: "spc", system: { spcType: "vampire", gamesystem: "vampire", hunger: { value: 4 } }, isOwner: true };

ok(!a.isKindred(soldier) && a.isGhoul(soldier), "ghoul SPC is not Kindred");
ok(a.isKindred(vamp) && a.isKindred(spcVamp) && !a.isKindred(ghoul) && !a.isKindred(ruby), "isKindred");
ok(!a.snapshot(soldier).hunger && !a.snapshot(ghoul).hunger && !a.snapshot(ruby).hunger, "no Hunger in snapshot for non-Kindred");
ok(a.snapshot(vamp).hunger?.value === 3, "vampire snapshot has Hunger");
ok(feel.hungerLook(soldier) === "" && feel.hungerLook({ ...ghoul, system: { ...ghoul.system, hunger: { value: 5 } } }) === "", "no Hunger look for ghouls");
ok(feel.hungerLook(spcVamp) === "h4", "vampire SPC Hunger look");

let p = rolls.spcPool(soldier, ["attributes.strength", "skills.brawl"]);
ok(p.paths.join() === "exceptionaldicepools.brawl" && p.dice === 6, "SPC Strength+Brawl -> Brawl 6 " + JSON.stringify(p));
p = rolls.spcPool(soldier, ["attributes.dexterity", "skills.melee"]);
ok(p.paths.join() === "standarddicepools.physical" && p.dice === 4, "SPC Dex+Melee (no exceptional) -> Physical 4");
p = rolls.spcPool(soldier, ["attributes.dexterity", "skills.athletics"]);
ok(p.dice === 5, "SPC Dodge -> Athletics 5");
p = rolls.spcPool(ruby, ["attributes.strength", "skills.brawl", "disciplines.potence"]);
ok(p.paths.join() === "standarddicepools.physical,disciplines.potence" && p.dice === 3, "mortal SPC + discipline path kept " + JSON.stringify(p));

await rolls.rollItem(soldier, new FakeItem({ name: "Punch", type: "weapon", system: { dicepool: { a: { path: "attributes.strength" }, b: { path: "skills.brawl" } }, modifier: 0 } }, { parent: soldier }));
ok(rolled.length === 1 && rolled[0].dataset.valuePaths === "exceptionaldicepools.brawl.value" && rolled[0].dataset.disableAdvancedDice === true && rolled[0].dataset.label === "Punch", "ghoul SPC rolls Brawl pool without Hunger " + JSON.stringify(rolled[0]?.dataset));

relay.broadcastDefend({ id: "c1", defenderUser: "GM", attack: 3 });
ok(sent[0][0] === "module.minds-theater" && sent[0][1].bm === "minds-theater-wod5e" && sent[0][1].kind === "defend", "defend goes out on Mind's Theater's channel");
relay.registerRelay();
const got = []; relay.onDefend((m) => got.push(m));
handlers["module.minds-theater"]({ ...sent[0][1] });
handlers["module.minds-theater"]({ ...sent[0][1] });
handlers["module.minds-theater"]({ type: "op", req: {} });
ok(got.length === 1 && got[0].defenderUser === "GM", "defend received once, MT traffic ignored");
const strikes = await import(M + "strikes.js");
ok(strikes.defaultDamage("punch", soldier).type === "unhalved" && strikes.defaultDamage("punch", vamp).type === "halved", "only Kindred halve Superficial damage");
ok(strikes.readResult({ terms: [{ results: [{ result: 10 }] }, null, { results: [{ result: 10 }] }] }, "ghoul").messy === false, "no Messy Critical for a ghoul");
// 0.21.0
ok(feel.woundState({ type: "vampire", system: { health: { max: 5, superficial: 3, aggravated: 2 } } }) === "impaired", "full Health track -> Impaired");
ok(feel.woundState({ type: "vampire", system: { health: { max: 5, superficial: 0, aggravated: 5 } } }) === "torpor", "all Aggravated Kindred -> Torpor");
ok(feel.woundState(soldier.system.health ? soldier : { ...soldier, system: { ...soldier.system, health: { max: 4, aggravated: 4 } } }) === "down", "all Aggravated ghoul -> Down");
ok(feel.woundState({ type: "vampire", system: { health: { max: 5, superficial: 2, aggravated: 0 } } }) === "", "lightly hurt -> no tag");

rolled.length = 0;
rolls.quickPoolRoll(soldier, "Punch", ["attributes.strength", "skills.brawl"], -1);
ok(rolled[0].dataset.quickRoll === true && rolled[0].dataset.valuePaths === "exceptionaldicepools.brawl.value" && rolled[0].dataset.disableAdvancedDice === true && rolled[0].dataset.flatMod === -1, "mob roll: quick, SPC pool, no Hunger");
rolled.length = 0;
rolls.quickPoolRoll(vamp, "Punch", ["attributes.strength", "skills.brawl"]);
ok(rolled[0].dataset.disableAdvancedDice === undefined && rolled[0].dataset.valuePaths === "attributes.strength.value skills.brawl.value", "mob roll: Kindred keeps Hunger dice");

game.users.get = (id) => ({ name: id === "P2" ? "Sushi" : "?" });
globalThis.document = { querySelector: () => null, getElementById: () => null, body: { classList: { contains: () => false } } };
globalThis.CSS = { escape: (s) => s };
strikes.initStrikes();
const defend = (id, extra) => handlers["module.minds-theater"]({ bm: "minds-theater-wod5e", kind: "defend", id, defenderUser: "P2", targetActorUuid: "Actor.pc", attackerName: "Soldier " + id, attack: 3, extraAttackers: extra });
defend("k1", 0);
defend("k2", 1);
const w = strikes.openDefenses();
ok(w.length === 2 && w[0].defenderName === "Sushi" && w[0].targetName === "Velvet", "waiting list fills from defense requests " + JSON.stringify(w[0]));
handlers["module.minds-theater"]({ bm: "minds-theater-wod5e", kind: "strike", id: "k1", figureId: "nobody", result: { success: false } });
ok(strikes.openDefenses().length === 1, "a played strike clears its wait");

console.log(fails ? `${fails} failed` : "all passed");
process.exitCode = fails ? 1 : 0;
