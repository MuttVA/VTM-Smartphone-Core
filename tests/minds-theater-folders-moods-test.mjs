// Mind's Theater 0.27.0: the Scenes tab's one folder tree (master folders first), Scene Scout's folder guess, and a picture's mood (music and light).
// Run: node tests/minds-theater-folders-moods-test.mjs
import assert from "node:assert/strict";
import { VEGAS_MASTER, masterOf, folderTree, folderChoices, guessFolder, resolveSaveFolder, pathKey, splitPath, masterIndexOf } from "../minds-theater/scripts/folder-rules.js";
import { normalizeMood, moodLight, musicPlan, moodLabel } from "../minds-theater/scripts/moods.js";

/* ---- the master list ---- */
const master = masterOf();
assert.equal(master.length, 15, "Las Vegas by Night has fifteen master folders");
assert.equal(master[0].name, "The Strip & Resort Corridor");
assert.equal(master[14].name, "General & Reusable Environments");
assert.ok(master.every((m) => m.words.length), "every Vegas folder has words for the guess");
const custom = masterOf(["Downtown & Fremont Street", "downtown & fremont street", "  ", "The Docks"]);
assert.deepEqual(custom.map((m) => m.name), ["Downtown & Fremont Street", "The Docks"], "duplicates and blanks dropped");
assert.ok(custom[0].words.includes("fremont"), "a known name keeps its Vegas words");
assert.deepEqual(custom[1].words, ["docks"], "an unknown name guesses from its own words");

/* ---- paths ---- */
assert.deepEqual(splitPath("Downtown & Fremont Street / Casinos"), ["Downtown & Fremont Street", "Casinos"]);
assert.deepEqual(splitPath("A › B"), ["A", "B"], "the Library's › separator reads too");
assert.equal(pathKey(" Downtown  & Fremont Street /  Casinos "), "downtown & fremont street / casinos");
assert.equal(masterIndexOf("North Las Vegas / Nellis", master), 10);
assert.equal(masterIndexOf("Somewhere", master), -1);

/* ---- the tree ---- */
const sceneFolders = [
  { id: "F1", name: "Downtown & Fremont Street", parent: null },
  { id: "F2", name: "Casinos", parent: "F1" },
  { id: "F3", name: "Old Stuff", parent: null },
  { id: "F4", name: "Empty One", parent: null }
];
const libFolders = [
  { id: "L1", name: "downtown & fremont street", parent: null }, // same path as F1, other case
  { id: "L2", name: "Casinos", parent: "L1" },
  { id: "L3", name: "Portraits", parent: null }, // only portraits: hidden
  { id: "L4", name: "Scene Scout", parent: null }
];
const cards = [
  { key: "s:1", kind: "scene", id: "1", name: "Golden Nugget", folderId: "F2" },
  { key: "b:1", kind: "backdrop", id: "1", name: "Binion's at night", folderId: "L2" },
  { key: "b:2", kind: "backdrop", id: "2", name: "A desert road", folderId: "L4" },
  { key: "s:2", kind: "scene", id: "2", name: "Loose scene", folderId: "" },
  { key: "b:3", kind: "backdrop", id: "3", name: "Loose pic", folderId: "gone" }
];
let tree = folderTree({ sceneFolders, libFolders, cards, master });
const names = tree.map((s) => s.name);
assert.equal(names[0], "The Strip & Resort Corridor", "master folders first, even empty");
assert.equal(names[1], "Downtown & Fremont Street", "a master folder found in the scene folders keeps its place");
assert.equal(names[2], "Casinos", "subfolders right under their folder");
assert.equal(tree[2].depth, 1);
assert.deepEqual(tree[2].cards.map((c) => c.key), ["s:1", "b:1"], "a scene and a backdrop with the same folder path share a section (scenes first)");
assert.equal(tree[2].sceneFolderId, "F2");
assert.equal(tree[2].libFolderId, "L2");
assert.equal(tree[1].total, 2, "a folder counts what's inside its subfolders");
const iEmpty = names.indexOf("Empty One");
const iOld = names.indexOf("Old Stuff");
const iScout = names.indexOf("Scene Scout");
assert.ok(iEmpty > 15 && iOld > iEmpty && iScout > iOld, "other top-level folders after the masters, by name");
assert.ok(!names.includes("Portraits"), "a Library folder with no backdrops stays out");
assert.equal(tree.at(-1).name, "No folder");
assert.deepEqual(tree.at(-1).cards.map((c) => c.key), ["s:2", "b:3"], "cards with no (or a missing) folder go to No folder");
assert.equal(tree.filter((s) => s.master >= 0).length, 15);

tree = folderTree({ sceneFolders, libFolders, cards: [cards[1]], master, searching: true });
assert.deepEqual(tree.map((s) => s.name), ["Downtown & Fremont Street", "Casinos"], "searching: only folders with a match (and the ones above them)");

const choices = folderChoices({ sceneFolders, libFolders, cards, master });
assert.equal(choices[0].path, "The Strip & Resort Corridor");
assert.ok(choices.some((c) => c.path === "Downtown & Fremont Street / Casinos" && c.depth === 1));
assert.ok(!choices.some((c) => c.path === ""), "no 'No folder' row among the choices");

/* ---- the guess ---- */
const g = (t) => guessFolder(t, master);
assert.equal(g("Fremont Street at 3 AM"), "Downtown & Fremont Street");
assert.equal(g("an abandoned motel off Boulder Highway"), "East Valley — Sunrise Manor, Whitney & Boulder Highway");
assert.equal(g("Bellagio fountains at night"), "The Strip & Resort Corridor");
assert.equal(g("casino floor in the Golden Nugget"), "Downtown & Fremont Street", "a strong name beats a weak word");
assert.equal(g("Summerlin gated community"), "West Valley — Summerlin & Spring Valley");
assert.equal(g("Lake Mead marina"), "Surrounding Desert & Satellite Towns");
assert.equal(g("storm drain tunnels under the city"), "Industrial & Infrastructure — Reusable");
assert.equal(g("a dive bar bathroom"), "East Valley — Sunrise Manor, Whitney & Boulder Highway", "weak words still pick somewhere");
assert.equal(g("a hospital corridor"), "General & Reusable Environments");
assert.equal(g("Henderson cul-de-sac"), "Henderson, Green Valley & Southeast Valley", "a place name beats a weak word elsewhere");
assert.equal(g("Paris balcony"), "The Strip & Resort Corridor");
assert.equal(g("paradise road"), "Paradise, Winchester & Central Valley", "whole words only: Paradise is not Paris");
assert.equal(g("something nobody listed"), "");
assert.equal(g(""), "");
assert.equal(resolveSaveFolder("__guess__", { query: "Chinatown karaoke bar", master }), "Chinatown & Spring Mountain Corridor");
assert.equal(resolveSaveFolder("North Las Vegas /  Nellis", { master }), "North Las Vegas / Nellis");
assert.equal(resolveSaveFolder("", { master }), "");

/* ---- moods ---- */
const times = { default: { label: "Default" }, night: { label: "Night" }, midnight: { label: "Midnight" } };
assert.equal(normalizeMood(null), null);
assert.equal(normalizeMood({ time: "", music: "" }), null, "a mood that changes nothing is no mood");
assert.equal(normalizeMood({ time: "noon-ish" }), null, "an unknown time is dropped");
assert.deepEqual(normalizeMood({ time: "custom", tint: "#FF0000", strength: 3 }), { time: "custom", tint: "#ff0000", strength: 1, music: "" });
assert.deepEqual(normalizeMood({ time: "night", music: { playlistId: "P1", trackId: "" } }), { time: "night", music: { playlistId: "P1" } });
assert.deepEqual(normalizeMood({ music: "silence" }), { time: "", music: "silence" });

const fromPreset = (k) => ({ tint: k === "night" ? "#1b2e66" : "#ffffff", tintStrength: k === "night" ? 0.55 : 0, blend: "normal", brightness: 1, contrast: 1, saturation: 1, sky: "none", flicker: false });
assert.equal(moodLight({ music: "silence" }, { fromPreset }), null, "no light in the mood: the light is left alone");
assert.deepEqual(moodLight({ time: "night" }, { fromPreset }), { time: "night", light: fromPreset("night") });
const red = moodLight({ time: "custom", tint: "#8a0000", strength: 0.4 }, { fromPreset });
assert.equal(red.light.tint, "#8a0000");
assert.equal(red.light.tintStrength, 0.4);
assert.equal(red.light.blend, "multiply", "a dark color darkens");
assert.ok(red.light.brightness < 1);
assert.equal(moodLight({ time: "custom", tint: "#ffd27a", strength: 0.3 }, { fromPreset }).light.blend, "soft-light", "a light color washes softly");

const playlists = [{ id: "P1", name: "Lounge Act", tracks: [{ id: "T1", title: "Song A" }, { id: "T2", title: "Song B" }] }, { id: "P2", name: "Empty", tracks: [] }];
assert.deepEqual(musicPlan({ music: { playlistId: "P1" } }, { playlists, now: { isPlaying: false } }), { play: { playlistId: "P1", index: 0 } }, "a playlist starts from the top");
assert.equal(musicPlan({ music: { playlistId: "P1" } }, { playlists, now: { isPlaying: true, playlistId: "P1", trackId: "T2" } }), null, "the same playlist already playing is left alone");
assert.deepEqual(musicPlan({ music: { playlistId: "P1", trackId: "T2" } }, { playlists, now: { isPlaying: true, playlistId: "P1", trackId: "T1" } }), { play: { playlistId: "P1", index: 1 } }, "a chosen song plays");
assert.equal(musicPlan({ music: { playlistId: "P1", trackId: "T2" } }, { playlists, now: { isPlaying: true, playlistId: "P1", trackId: "T2" } }), null, "the chosen song already playing is left alone");
assert.deepEqual(musicPlan({ music: { playlistId: "P1", trackId: "gone" } }, { playlists, now: {} }), { play: { playlistId: "P1", index: 0 } }, "a song taken off the playlist: the playlist from the top");
assert.equal(musicPlan({ music: { playlistId: "P2" } }, { playlists, now: {} }), null, "an empty playlist does nothing");
assert.equal(musicPlan({ music: { playlistId: "nope" } }, { playlists, now: {} }), null, "a deleted playlist does nothing");
assert.deepEqual(musicPlan({ music: "silence" }, { playlists, now: { isPlaying: true } }), { silence: true });
assert.equal(musicPlan({ music: "silence" }, { playlists, now: { isPlaying: false } }), null, "already quiet");
assert.equal(musicPlan({ time: "night" }, { playlists, now: { isPlaying: true } }), null, "no music in the mood: the music is left alone");

assert.equal(moodLabel({ time: "midnight", music: { playlistId: "P1", trackId: "T2" } }, { playlists, times }), "Midnight light · ♪ Lounge Act: Song B");
assert.equal(moodLabel({ time: "custom", tint: "#123456", music: "silence" }, { playlists, times }), "Own light color · Jukebox off");
assert.equal(moodLabel({ music: { playlistId: "X" } }, { playlists, times }), "♪ a Jukebox playlist that is gone");
assert.equal(moodLabel(null), "");

console.log("minds-theater folders + moods: all passed");
