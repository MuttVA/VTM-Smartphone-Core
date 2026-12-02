// Battle Mode 0.23.0: the Willpower standoff, grapples that do no damage, weapons with no pool, ghouls without Hunger dice.
// Run: node --import ./tests/battle-mode/register.mjs tests/battle-mode-standoff-test.mjs
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
const M = pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "minds-theater-wod5e", "scripts")).href + "/";

/* ---------- a very small DOM: enough for panels to be created, found and removed ---------- */
const nodes = [];
class El {
  constructor(tag) { this.tagName = tag; this.dataset = {}; this.style = { setProperty() {} }; this.children = []; this.className = ""; this.innerHTML = ""; this.attrs = {}; this.classList = { add: (c) => (this.className += " " + c), remove() {}, contains: () => false, toggle() {} }; }
  setAttribute(k, v) { this.attrs[k] = v; }
  appendChild(c) { this.children.push(c); c.parent = this; nodes.push(c); return c; }
  remove() { const i = nodes.indexOf(this); if (i >= 0) nodes.splice(i, 1); }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  addEventListener() {}
  dispatchEvent() {}
  getBoundingClientRect() { return { left: 0, top: 0, bottom: 0, width: 0, height: 0 }; }
}
const body = new El("body");
body.classList.contains = () => false;
globalThis.document = {
  body,
  createElement: (t) => new El(t),
  getElementById: (id) => nodes.find((n) => n.id === id) ?? null,
  querySelector: (sel) => {
    const m = /\.mt-bm-so\[data-id="([^"]+)"\]/.exec(sel);
    return m ? nodes.find((n) => n.className.startsWith("mt-bm-so") && n.dataset.id === m[1]) ?? null : null;
  },
  addEventListener() {}, removeEventListener() {}
};
globalThis.window = { innerWidth: 1600, innerHeight: 900, matchMedia: () => ({ matches: false }) };
globalThis.CSS = { escape: (s) => s };

/* ---------- Foundry stand-ins ---------- */
const sent = []; const handlers = {};
const settings = { standoff: "hold", ghoulDice: true, round: 0, autoDamage: true };
globalThis.foundry = { utils: { getProperty: (o, p) => p.split(".").reduce((a, k) => a?.[k], o), deepClone: (x) => structuredClone(x), randomID: () => Math.random().toString(36).slice(2) } };
const messages = new Map();
const cards = [];
globalThis.game = {
  user: { isGM: false, id: "P2" }, userId: "P2", i18n: { localize: (s) => s },
  users: { activeGM: { id: "GM" }, get: () => ({ name: "Sushi" }), filter: () => [] },
  socket: { emit: (ch, msg) => sent.push(msg), on: (ch, h) => (handlers[ch] = h) },
  modules: { get: () => null },
  settings: { get: (m, k) => settings[k], set: async () => {} },
  messages: { get: (id) => messages.get(id), contents: [] },
  actors: { get: () => null }
};
const hookFns = {};
globalThis.Hooks = { on(n, f) { (hookFns[n] ??= []).push(f); }, once() {}, callAll(n, ...a) { for (const f of hookFns[n] ?? []) f(...a); } };
globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
globalThis.fromUuidSync = (u) => actorsByUuid[u] ?? null;
globalThis.ChatMessage = { getSpeakerActor: (s) => actorsByUuid[s?.actor] ?? null, getSpeaker: () => ({}), create: (d) => cards.push(d) };
class FakeItem { constructor(d, o) { Object.assign(this, structuredClone(d)); this.parent = o?.parent; } toObject() { const { parent, ...r } = this; return structuredClone(r); } }
globalThis.Item = { implementation: FakeItem };
const rolledFromDataset = [];
globalThis.WOD5E = { api: { RollFromDataset: (a) => rolledFromDataset.push(a) } };
const nativeRolls = [];
const diceCalls = [];
globalThis.__wod5e = { rollItem: (a, i) => nativeRolls.push({ actor: a, item: i }), dice: { Roll(args) { diceCalls.push(args); return "rolled"; } } };

let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); } else console.log("ok  ", m); };

const willpower = (left) => ({ max: 5, superficial: 5 - left, aggravated: 0 });
const actorsByUuid = {
  atk: { id: "atk", uuid: "Actor.atk", name: "Soldier", type: "spc", system: { spcType: "ghoul", gamesystem: "vampire", willpower: willpower(3) } },
  def: { id: "def", uuid: "Actor.def", name: "Velvet", type: "vampire", system: { gamesystem: "vampire", willpower: willpower(2), hunger: { value: 2 } } },
  tired: { id: "tired", uuid: "Actor.tired", name: "Tired", type: "vampire", system: { gamesystem: "vampire", willpower: willpower(0) } }
};
actorsByUuid["Actor.atk"] = actorsByUuid.atk; actorsByUuid["Actor.def"] = actorsByUuid.def; actorsByUuid["Actor.tired"] = actorsByUuid.tired;
const die = (result, discarded = false) => ({ result, discarded, active: !discarded });
const rollOf = (basic, hunger = []) => ({ terms: [{ results: basic.map((v) => die(v)) }, null, { results: hunger.map((v) => die(v)) }], options: { system: "vampire", title: "x" } });
const msg = (id, actor, roll, author) => ({ id, speaker: { actor }, rolls: [roll], author: { id: author } });

/* ---------- weapons ---------- */
const weapons = await import(M + "weapons.js");
const shotgun = { name: "Tactical Pump Shotgun", type: "weapon", system: { dicepool: {}, weaponType: "melee", weaponvalue: 3 } };
ok(weapons.hasNoPool(shotgun), "a weapon with an empty pool has no pool");
ok(weapons.weaponPool(shotgun).map((e) => e.path).join() === "attributes.dexterity,skills.firearms", "shotgun rolls Dexterity + Firearms");
ok(weapons.weaponPool({ name: "Machete", system: {} }).map((e) => e.path).join() === "attributes.strength,skills.melee", "machete rolls Strength + Melee");
ok(weapons.weaponPool({ name: "Claws", system: { weaponType: "supernatural" } })[1].path === "skills.brawl", "supernatural weapon rolls Brawl");
ok(!weapons.hasNoPool({ system: { dicepool: { a: { path: "skills.melee" } } } }), "a saved pool counts");
ok(weapons.poolLabel(weapons.weaponPool(shotgun)) === "Dexterity + Firearms", "pool label");

/* ---------- rollItem fills a missing weapon pool ---------- */
const rolls = await import(M + "rolls.js");
const vamp = actorsByUuid.def;
await rolls.rollItem(vamp, new FakeItem(shotgun, { parent: vamp }));
const passed = nativeRolls.at(-1)?.item;
ok(passed && Object.values(passed.system.dicepool).map((v) => v.path).join() === "attributes.dexterity,skills.firearms", "Kindred shotgun with no pool goes to wod5e with Dex + Firearms " + JSON.stringify(passed?.system?.dicepool));
const ghoulSpc = { type: "spc", system: { spcType: "ghoul", gamesystem: "vampire", hunger: { value: 1 }, standarddicepools: { physical: { value: 4 } }, exceptionaldicepools: { firearms: { value: 6, displayName: "Firearms" } } } };
await rolls.rollItem(ghoulSpc, new FakeItem(shotgun, { parent: ghoulSpc }));
const ds = rolledFromDataset.at(-1)?.dataset;
ok(ds && ds.valuePaths === "exceptionaldicepools.firearms.value" && ds.disableAdvancedDice === true, "ghoul SPC shotgun rolls its Firearms pool, no Hunger " + JSON.stringify(ds));

/* ---------- the hunger guard ---------- */
const guard = await import(M + "hunger-guard.js");
const ghoul = { type: "ghoul", system: { gamesystem: "vampire", hunger: { value: 1 } } };
let g = guard.guardRollArgs({ actor: ghoul, basicDice: 0, advancedDice: 0 });
ok(g.basicDice === 1 && g.advancedDice === 0 && g.disableAdvancedDice === true, "ghoul 0-dice roll becomes 1 normal die, not a Hunger die");
g = guard.guardRollArgs({ actor: ghoulSpc, basicDice: 4, advancedDice: 1 });
ok(g.basicDice === 5 && g.advancedDice === 0, "ghoul SPC: wod5e's Hunger die is folded back into normal dice");
g = guard.guardRollArgs({ actor: vamp, basicDice: 3, advancedDice: 2 });
ok(g.basicDice === 3 && g.advancedDice === 2 && !g.disableAdvancedDice, "Kindred untouched");
const mortal = { type: "mortal", system: { gamesystem: "mortal" } };
ok(guard.guardRollArgs({ actor: mortal, basicDice: 0 }).basicDice === 0, "mortals untouched (wod5e already rolls them a normal die)");
ok(guard.guardRollArgs({ actor: ghoul, basicDice: 0, advancedDice: 1, disableBasicDice: true }).advancedDice === 1, "Rouse-style rolls untouched");
await guard.installHungerGuard();
globalThis.__wod5e.dice.Roll({ actor: ghoul, basicDice: 0, advancedDice: 1 });
ok(diceCalls.at(-1).advancedDice === 0 && diceCalls.at(-1).basicDice === 1, "installed guard wraps WOD5eDice.Roll");
settings.ghoulDice = false;
globalThis.__wod5e.dice.Roll({ actor: ghoul, basicDice: 0, advancedDice: 1 });
ok(diceCalls.at(-1).advancedDice === 1, "setting off leaves wod5e alone");
settings.ghoulDice = true;

/* ---------- the standoff ---------- */
const so = await import(M + "standoff.js");
const settled = [];
const bcast = [];
so.initStandoff({ settle: (st) => settled.push(st), broadcast: (m) => bcast.push(m) });
const atkMsg = msg("mA", "Actor.atk", rollOf([7, 3, 2, 8]), "P1");
const defMsg = msg("mD", "Actor.def", rollOf([6, 4], [2]), "P2");
messages.set("mA", atkMsg); messages.set("mD", defMsg);
const contest = { id: "c1", byUser: "P1", defenderUser: "P2", attackerName: "Soldier", targetActorUuid: "Actor.def", move: "punch", attack: 2, messageId: "mA" };

settings.standoff = "0";
ok(so.openStandoff({ contest, defense: 1, label: "Dodge", defenseMessageId: "mD" }) === false, "window Off: settles at once like before");
settings.standoff = "hold";
ok(so.canReroll(defMsg, actorsByUuid.def) && !so.canReroll(defMsg, actorsByUuid.tired), "no Willpower left, no reroll");
ok(so.openStandoff({ contest, defense: 1, label: "Dodge", defenseMessageId: "mD" }) === true, "both rolls in: the standoff opens");
const v1 = bcast.at(-1);
ok(v1.phase === "standoff" && v1.attack === 2 && v1.defense === 1 && v1.ready.def === false && v1.ready.atk === false, "view goes out with both numbers " + JSON.stringify(v1));
ok(nodes.some((n) => n.className.startsWith("mt-bm-so") && n.dataset.id === "c1"), "the owner sees the panel");
ok(so.openStandoffs()[0]?.attack === 2, "strip knows about it");
// the attacker stands (its relay message)
so.onStandoffRelay({ phase: "stand", id: "c1", side: "atk", rev: 1 });
ok(!settled.length && bcast.at(-1).ready.atk === true, "attacker stands, still open for the defender");
// the defender rerolls: a discarded die appears and the count goes up
defMsg.rolls[0].terms[0].results[1] = die(4, true);
defMsg.rolls[0].terms[0].results.push(die(9));
so.defenseChanged("c1", { defense: 2, defenseResult: {}, rerolled: so.alreadyRerolled(defMsg) });
const v2 = bcast.at(-1);
ok(v2.defense === 2 && v2.ready.def === true && v2.final.def === true && v2.ready.atk === false, "defender rerolled: done, and the attacker gets to answer " + JSON.stringify(v2));
// the attacker rerolls back (arrives as the attack update)
contest.attack = 3;
so.attackChanged("c1", { rerolled: true });
ok(settled.length === 1 && settled[0].defense === 2 && settled[0].contest.attack === 3, "both done: settles with the new numbers");
await new Promise((r) => setTimeout(r, 200));
ok(bcast.at(-1).phase === "settled" && !nodes.some((n) => n.className.startsWith("mt-bm-so") && n.dataset.id === "c1"), "settled goes out and the panel closes");

// nobody can reroll: no standoff at all
const spent = msg("mS", "Actor.tired", rollOf([6]), "P2");
messages.set("mS", spent);
const c2 = { ...contest, id: "c2", byUser: "P2", messageId: "mS" };
ok(so.openStandoff({ contest: c2, defense: 0, label: "Dodge", defenseMessageId: "mS" }) === false, "nothing to reroll on either side: lands at once");

// a GM settles one that lives on another screen
const c3 = { ...contest, id: "c3" };
so.onStandoffRelay({ phase: "standoff", id: "c3", rev: 1, attackerUser: "P1", ownerUser: "P9", attack: 2, defense: 2, ready: { atk: false, def: false }, final: {}, remainingMs: null });
game.user.isGM = true;
so.settleAnywhere("c3");
ok(bcast.at(-1).phase === "settle" && bcast.at(-1).id === "c3", "Settle now from a GM screen asks the owner");
game.user.isGM = false;
so.onStandoffRelay({ phase: "settled", id: "c3", rev: 9 });
ok(!so.isStandoff("c3"), "settled clears it everywhere");

/* ---------- grapples do no damage ---------- */
game.user.isGM = true; game.userId = "GM"; game.user.id = "GM";
game.modules.get = (id) => (id === "minds-theater" ? { api: { stage: { figures: () => [], ext: { get: () => null } } } } : null);
const strikes = await import(M + "strikes.js");
const relay = await import(M + "relay.js");
relay.registerRelay();
strikes.initStrikes();
const grab = { bm: "minds-theater-wod5e", kind: "defend", id: "g1", defenderUser: "P2", targetActorUuid: "Actor.def", attackerName: "Soldier", attack: 4, move: "grapple", figureId: "f1", targetId: "f2", byUser: "P1", damage: { type: "unhalved", weapon: 2 }, result: { success: true } };
handlers["module.minds-theater"](grab);
strikes.resolveWaiting("g1");
const card = cards.at(-1);
ok(card && /Grappled/.test(card.content) && /does no damage/.test(card.content), "grapple card says grappled, no damage");
ok(card && !card.flags["minds-theater-wod5e"].damage && card.flags["minds-theater-wod5e"].contest.damage === 0, "grapple applies no damage " + JSON.stringify(card?.flags));
const punch = { ...grab, id: "p1", move: "punch" };
handlers["module.minds-theater"](punch);
strikes.resolveWaiting("p1");
ok(cards.at(-1).flags["minds-theater-wod5e"].damage?.amount === 6, "a punch still does margin + weapon (4 + 2)");

console.log(fails ? `${fails} failed` : "all passed");
process.exitCode = fails ? 1 : 0;
