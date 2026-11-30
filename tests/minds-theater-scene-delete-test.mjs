// Mind's Theater 0.25.1: the Scenes tab's delete confirmation. Run: node tests/minds-theater-scene-delete-test.mjs
import assert from "node:assert/strict";
const { deletePrompt } = await import("../minds-theater/scripts/scenes-view.js");

let p = deletePrompt([{ id: "a", name: "Fremont <Alley>", active: false, backdrop: false }]);
assert.equal(p.title, "Delete scene");
assert.match(p.html, /Fremont &lt;Alley&gt;/, "names are escaped");
assert.match(p.html, /can't be undone/);
assert.doesNotMatch(p.html, /players' map/);

p = deletePrompt([{ id: "a", name: "A", active: true, backdrop: false }, { id: "b", name: "B", active: false, backdrop: true }]);
assert.equal(p.title, "Delete 2 scenes");
assert.match(p.html, /2 scenes/);
assert.match(p.html, /players' map is on one of them/);
assert.match(p.html, /backdrop/);

console.log("minds-theater scene delete: all checks passed");
