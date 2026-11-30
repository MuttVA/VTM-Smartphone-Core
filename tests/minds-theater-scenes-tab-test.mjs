// Mind's Theater 0.26.0: Tonight's set list rules and the Scenes tab's rules (backdrops beside scenes, filters, sections, delete question, arrow keys).
// Run: node tests/minds-theater-scenes-tab-test.mjs
import assert from "node:assert/strict";
import { normalizeSetList, addItems, removeItem, moveItem, stepIndex, upNext } from "../minds-theater/scripts/setlist.js";
import { cardOf, backdropCardOf, isBackdropEntry, filterCards, backdropSections, deletePrompt, arrowTarget, setListItemOf, libFolderPath } from "../minds-theater/scripts/scenes-rules.js";

let n = 0;
const makeId = () => `id${++n}`;

/* ---- set list ---- */
let l = normalizeSetList({ items: [{ src: "/a.webp", name: "A" }, { kind: "scene", sceneId: "S1", name: "Scene" }, { name: "no picture" }, null], at: 7 }, { makeId });
assert.equal(l.items.length, 2, "items without a picture or scene are dropped");
assert.equal(l.items[0].src, "a.webp", "leading slash cleaned");
assert.equal(l.at, -1, "at outside the list becomes -1");

let r = addItems(l, [{ src: "a.webp", name: "A again" }, { src: "b.webp", name: "B" }, { kind: "scene", sceneId: "S1", src: "x", name: "dup scene" }], { makeId });
assert.equal(r.added, 1, "duplicates (same picture, same scene) are skipped");
assert.deepEqual(r.list.items.map((i) => i.name), ["A", "Scene", "B"]);
l = { ...r.list, at: 1 };
r = addItems(l, [{ src: "c.webp", name: "C" }], { before: 0, makeId });
assert.deepEqual(r.list.items.map((i) => i.name), ["C", "A", "Scene", "B"]);
assert.equal(r.list.items[r.list.at].name, "Scene", "the one showing stays the one showing");
l = r.list;
l = moveItem(l, l.items[0].id, 3);
assert.deepEqual(l.items.map((i) => i.name), ["A", "Scene", "B", "C"]);
assert.equal(l.items[l.at].name, "Scene");
assert.equal(stepIndex(l, 1), 2);
assert.equal(stepIndex(l, -1), 0);
assert.equal(upNext(l, l.at).name, "B");
const showing = l.items[l.at].id;
l = removeItem(l, showing);
assert.equal(l.at, -1, "taking off the one showing leaves nothing showing");
assert.equal(stepIndex(l, 1), 0, "Next with nothing showing is the first");
assert.equal(stepIndex(l, -1), -1);
assert.equal(stepIndex({ items: [], at: -1 }, 1), -1);
assert.equal(stepIndex({ ...l, at: l.items.length - 1 }, 1), -1, "Next at the end is nothing");

/* ---- cards ---- */
const folderA = { id: "F1", name: "Las Vegas", folder: null };
const scene = { id: "S1", name: "Fremont", navName: "", folder: folderA, levels: [{ background: { src: "pics/fremont.webp" } }], thumb: "", active: true, flags: {} };
let c = cardOf(scene, { backdrop: "/pics/fremont.webp", previews: {} });
assert.equal(c.key, "s:S1");
assert.equal(c.thumb, "", "no thumbnail: the card does not fall back to the 4K picture");
assert.ok(c.needsPreview && c.backdrop && c.active);
c = cardOf(scene, { previews: { "pics/fremont.webp": "minds-theater/_thumbs/scene-x.webp" } });
assert.equal(c.thumb, "minds-theater/_thumbs/scene-x.webp");
assert.equal(c.needsPreview, false);

const libFolders = [{ id: "L1", name: "Scene Scout", parent: null }, { id: "L2", name: "Downtown", parent: "L1" }, { id: "L3", name: "Portraits", parent: null }];
assert.equal(libFolderPath("L2", libFolders), "Scene Scout / Downtown");
const wide = { id: "E1", src: "a/strip.webp", name: "The Strip", kind: "image", aspect: 1.78, folder: "L2", tags: ["Scout", "Las Vegas"] };
const face = { id: "E2", src: "a/face.webp", name: "Face", kind: "image", aspect: 0.7, folder: "L3", tags: [] };
const scoutTall = { id: "E3", src: "a/tall.webp", name: "Tall find", kind: "image", aspect: 0.8, tags: ["scout"] };
const unknown = { id: "E4", src: "a/u.webp", name: "Unknown", kind: "image" };
assert.ok(isBackdropEntry(wide));
assert.ok(!isBackdropEntry(face), "portraits stay out of the Scenes tab");
assert.ok(isBackdropEntry(scoutTall), "anything Scout saved shows");
assert.ok(!isBackdropEntry(unknown), "shape not known yet: left out until its preview tells");
const b = backdropCardOf(wide, { backdrop: "a/strip.webp", folders: libFolders });
assert.equal(b.key, "b:E1");
assert.ok(b.scout && b.backdrop && b.needsPreview);
assert.equal(b.path, "Scene Scout / Downtown");

const cards = [cardOf(scene), b];
assert.deepEqual(filterCards(cards, { filter: "scenes" }).map((x) => x.key), ["s:S1"]);
assert.deepEqual(filterCards(cards, { filter: "backdrops" }).map((x) => x.key), ["b:E1"]);
assert.deepEqual(filterCards(cards, { filter: "scout" }).map((x) => x.key), ["b:E1"]);
assert.deepEqual(filterCards(cards, { q: "downtown" }).map((x) => x.key), ["b:E1"], "search reads the Library folder path");
assert.deepEqual(filterCards(cards, { q: "vegas" }).map((x) => x.key).sort(), ["b:E1", "s:S1"], "search reads tags and scene folders");

const secs = backdropSections([b, backdropCardOf(scoutTall, { folders: libFolders })], libFolders);
assert.deepEqual(secs.map((s) => [s.name, s.depth, s.cards.length]), [["Scene Scout", 0, 0], ["Downtown", 1, 1], ["Not in a folder", 0, 1]], "only Library folders holding a backdrop (and their parents)");

/* ---- delete question ---- */
let p = deletePrompt([b]);
assert.equal(p.title, "Remove backdrop");
assert.match(p.html, /out of the Theater's Library/);
p = deletePrompt([cardOf(scene), b]);
assert.match(p.title, /2 items/);
assert.match(p.html, /1 scene/);
assert.match(p.html, /1 backdrop/);

/* ---- arrow keys: a 3-wide grid ---- */
const rects = [];
for (let i = 0; i < 7; i++) rects.push({ key: `k${i}`, x: (i % 3) * 110, y: Math.floor(i / 3) * 80, w: 100, h: 70 });
assert.equal(arrowTarget(rects, "k1", "right"), "k2");
assert.equal(arrowTarget(rects, "k1", "down"), "k4");
assert.equal(arrowTarget(rects, "k5", "down"), "k6", "nearest in the next row when the column is short");
assert.equal(arrowTarget(rects, "k4", "up"), "k1");
assert.equal(arrowTarget(rects, "k0", "up"), null);
assert.equal(arrowTarget(rects, "k0", "left"), null);

/* ---- set list items from cards ---- */
assert.deepEqual(setListItemOf(b), { kind: "backdrop", src: "a/strip.webp", name: "The Strip" });
assert.deepEqual(setListItemOf(cardOf(scene)), { kind: "scene", sceneId: "S1", src: "pics/fremont.webp", name: "Fremont" });
console.log("minds-theater scenes tab: all checks passed");
