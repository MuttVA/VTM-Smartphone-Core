// Scene Scout 0.6: result order, streamed lines, recent searches, where queued saves go.
import assert from "node:assert/strict";
import { rankCompare, insertRanked, readLines, pushRecent, saveTarget, queueLine, libraryTags } from "../vtm-chronicle-scout/scripts/scout-rules.js";

// on topic beats a prettier off-topic picture; then relevance; then score
const a = { id: "a", relevance: 1, score: 40 }, b = { id: "b", relevance: 0.2, score: 95 }, c = { id: "c", relevance: 1, score: 80 }, d = { id: "d", relevance: 0.5, score: 99 };
const list = [];
for (const x of [b, a, c, d]) insertRanked(list, x);
assert.deepEqual(list.map((x) => x.id), ["c", "a", "d", "b"]);
assert.ok(rankCompare(a, b) < 0);
// the same picture again replaces itself
insertRanked(list, { id: "b", relevance: 1, score: 100 });
assert.deepEqual(list.map((x) => x.id), ["b", "c", "a", "d"]);

// lines split across chunks
let r = readLines('{"type":"start"}\n{"type":"ca');
assert.deepEqual(r.events, [{ type: "start" }]);
assert.equal(r.rest, '{"type":"ca');
r = readLines(r.rest + 'rd"}\n\nnot json\n{"type":"done"}\n');
assert.deepEqual(r.events.map((e) => e.type), ["card", "done"]);
assert.equal(r.rest, "");

// recent searches: newest first, no repeats (any case), capped
assert.deepEqual(pushRecent(["Fremont Street", "motel"], "fremont street"), ["fremont street", "motel"]);
assert.equal(pushRecent(Array.from({ length: 10 }, (_, i) => `q${i}`), "new").length, 8);
assert.deepEqual(pushRecent(["x"], "  "), ["x"]);

// a batch never flips the backdrop; without the Theater, Library choices become scenes
assert.equal(saveTarget("theater"), "theater");
assert.equal(saveTarget("theater", { batch: true }), "library");
assert.equal(saveTarget("library", { theater: false }), "scene");
assert.equal(saveTarget("file", { batch: true }), "file");
assert.equal(queueLine({ done: 1, total: 5, running: true }), "Saving 2 of 5…");
assert.equal(queueLine({ running: false, total: 3 }), "");
assert.deepEqual(libraryTags("Las Vegas"), ["Scout", "Las Vegas"]);
console.log("scout rules: ok");

// 0.7.0: the Avoid list
import { avoidList } from "../vtm-chronicle-scout/scripts/scout-rules.js";
assert.deepEqual(avoidList("people, daytime\nSnow; people ,  palm trees. "), ["people", "daytime", "Snow", "palm trees"]);
assert.deepEqual(avoidList(""), []);
const av = [];
insertRanked(av, { id: "x", relevance: 1, score: 99, avoided: "people" });
insertRanked(av, { id: "y", relevance: 0.1, score: 10 });
assert.deepEqual(av.map((c) => c.id), ["y", "x"], "a picture showing something on the Avoid list sinks below everything");
console.log("scout avoid: ok");

// 0.11.0: the AI look's mark sorts first; a turned-down picture sinks (but stays above the Avoid ones)
{
  const { rankCompare, aiSummary } = await import('../vtm-chronicle-scout/scripts/scout-rules.js')
  const list = [
    { id: 'a', relevance: 1, score: 90, ai: { fit: 2 } },
    { id: 'b', relevance: 0, score: 40, ai: { fit: 9 } },
    { id: 'c', relevance: 1, score: 70 },
    { id: 'd', relevance: 1, score: 99, avoided: 'people', ai: { fit: 10 } },
    { id: 'e', relevance: 1, score: 50, ai: { fit: 6 } }
  ].sort(rankCompare)
  assert.deepEqual(list.map(x => x.id), ['b', 'e', 'c', 'a', 'd'])
  assert.equal(aiSummary({ a: { fit: 2 }, b: { fit: 9 }, e: { fit: 6 } }), 'The AI looked at 3 pictures: 1 fit well, 1 set aside.')
  assert.equal(aiSummary({}), '')
  console.log('scout ai look rules: ok')
}

// 0.14.0: Auto upgrade on Save
{
  const { upgradeAim, upgradeLabel } = await import('../vtm-chronicle-scout/scripts/scout-rules.js')
  assert.equal(upgradeAim({ source: 'wikimedia' }, 'needed'), '2K')
  assert.equal(upgradeAim({ source: 'web' }, 'under4k'), '4K')
  assert.equal(upgradeAim({ source: 'brave' }, 'off'), '')
  assert.equal(upgradeAim({ source: 'openrouter' }, 'needed'), '', 'an AI-made picture is never touched up again')
  assert.equal(upgradeAim({ source: 'higgsfield' }, 'under4k'), '')
  assert.equal(upgradeAim(null, 'needed'), '')
  assert.equal(upgradeLabel(['small (850×478)', 'blurry']), 'Touching it up first (small, blurry)…')
  assert.equal(upgradeLabel([]), 'Touching it up first…')
  console.log('scout auto upgrade rules: ok')
}
