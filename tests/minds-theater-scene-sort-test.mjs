// Mind's Theater 0.29.0: sort a Scenes tab folder A to Z or newest first (last generated / dragged in on top).
// Run: node tests/minds-theater-scene-sort-test.mjs
import assert from "node:assert/strict";
import { sortCards, sortOf } from "../minds-theater/scripts/folder-rules.js";
import { cardOf, backdropCardOf } from "../minds-theater/scripts/scenes-rules.js";

const cards = [
  { kind: "backdrop", name: "Alley", when: 300 },
  { kind: "scene", name: "Zebra Lounge", when: 100 },
  { kind: "scene", name: "Bar 2", when: 500 },
  { kind: "backdrop", name: "Neon", when: 0 },
  { kind: "scene", name: "Bar 10", when: 500 }
];
assert.deepEqual(sortCards(cards).map((c) => c.name), ["Bar 2", "Bar 10", "Zebra Lounge", "Alley", "Neon"], "A to Z: scenes then backdrops, natural names");
assert.deepEqual(sortCards(cards, "new").map((c) => c.name), ["Bar 2", "Bar 10", "Alley", "Zebra Lounge", "Neon"], "newest first, mixed kinds, name breaks ties, no time last");
assert.equal(cards[0].name, "Alley", "the input is not changed");

assert.equal(sortOf("p:a", {}), "name");
assert.equal(sortOf("p:a", { all: "new" }), "new");
assert.equal(sortOf("p:a", { all: "new", perFolder: { "p:a": "name" } }), "name", "a folder's own choice wins");
assert.equal(sortOf("p:b", { all: "name", perFolder: { "p:a": "new" } }), "name");
assert.equal(sortOf("p:a", { all: "name", perFolder: { "p:a": "junk" } }), "name");

const sc = { id: "s1", name: "S", flags: {}, _stats: { createdTime: 42 } };
assert.equal(cardOf(sc).when, 42, "a scene counts from when it was made");
assert.equal(cardOf({ ...sc, flags: { "minds-theater": { filedAt: 99 } } }).when, 99, "until it is moved into a folder");
assert.equal(cardOf({ id: "s2", name: "T" }).when, 0);
assert.equal(backdropCardOf({ id: "b", src: "a.jpg", added: 7 }).when, 7);
assert.equal(backdropCardOf({ id: "b", src: "a.jpg", added: 7, filedAt: 8 }).when, 8);
console.log("minds-theater scene sort: ok");
