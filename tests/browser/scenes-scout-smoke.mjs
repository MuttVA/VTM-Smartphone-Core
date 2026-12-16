// Browser smoke test for Mind's Theater's Scenes tab (0.26.0, folders and moods 0.27.0) and Scene Scout (0.6.0, Save into 0.8.0), with Foundry stand-ins (stubs.js) and the real helper on stand-in sources (fake_helper.py).
// Not a Foundry test: it checks that the pages draw and the main flows work in a real browser. Run from the repo root: node tests/browser/scenes-scout-smoke.mjs
// Needs Playwright with Chromium, and Python 3 with requests, pillow, numpy.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const SHOTS = process.env.SHOTS || "";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": types[path.extname(p)] ?? "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
}).listen(0);
const PORT = server.address().port;
const HPORT = 30000 + Math.floor(Math.random() * 500);
const helper = spawn("python3", [path.join(ROOT, "tests/browser/fake_helper.py"), String(HPORT)], { stdio: ["ignore", "pipe", "pipe"] });
await new Promise((ok) => helper.stdout.on("data", (d) => String(d).includes("ready") && ok()));

const browser = await chromium.launch();
const errors = [];
const page = async (url) => {
  const p = await browser.newPage({ viewport: { width: 1100, height: 820 } });
  p.on("pageerror", (e) => errors.push(`${url}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_NAME_NOT_RESOLVED|net::/.test(m.text())) errors.push(`${url}: ${m.text()}`); });
  await p.goto(`http://127.0.0.1:${PORT}${url}`);
  await p.waitForFunction(() => window.READY === true);
  return p;
};
const log = (p) => p.evaluate(() => window.LOG);

try {
  /* ---------------- Scenes tab ---------------- */
  const s = await page("/tests/browser/scenes.html");
  assert.equal(await s.locator(".sv-card").count(), 5, "3 scenes + 2 backdrops (the portrait stays out)");
  assert.equal(await s.locator(".sv-ghead").count(), 0, "0.27.0: one folder tree, no separate groups");
  assert.equal(await s.locator(".sv-folder.sv-master").count(), 15, "the fifteen Las Vegas master folders show, even empty");
  assert.equal(await s.locator(".sv-folder").first().getAttribute("data-folder-path"), "The Strip & Resort Corridor", "master folders first, in their order");
  assert.equal(await s.locator(".sv-folder.sv-master .sv-fnum").first().textContent(), "01");
  assert.ok(await s.locator('.sv-card[data-key="s:S2"] .sv-wait').count(), "a scene with no thumbnail waits for a preview instead of loading the big picture");
  if (SHOTS) await s.screenshot({ path: `${SHOTS}/scenes-tab.png` });

  // search waits for a pause and keeps the box focused
  await s.fill("[data-q]", "strip");
  await s.waitForTimeout(250);
  assert.equal(await s.locator(".sv-card").count(), 1);
  assert.ok(await s.evaluate(() => document.activeElement?.matches("[data-q]")), "the search box keeps its focus");
  await s.fill("[data-q]", "");
  await s.waitForTimeout(250);

  // click: backdrop
  await s.click('.sv-card[data-key="b:E2"] .sv-pic');
  assert.equal(await s.evaluate(() => window.BG), "pics/e.svg");

  // Tonight: add three, then Next
  for (const k of ["s:S1", "b:E1", "s:S3"]) {
    await s.hover(`.sv-card[data-key="${k}"]`);
    await s.click(`.sv-card[data-key="${k}"] [data-do="tonight"]`);
  }
  assert.equal(await s.locator(".sv-tl").count(), 3);
  await s.click('[data-tlstep="1"]');
  await s.waitForTimeout(50);
  let L = await log(s);
  assert.ok(L.some((x) => x[0] === "bg" && x[1] === "pics/a.svg"), "Next shows the first item");
  assert.ok(L.some((x) => x[0] === "socket" && x[2]?.type === "preload" && x[2].src === "pics/d.svg"), "and loads the second ahead on every screen");
  assert.ok(L.some((x) => x[0] === "hook" && x[1] === "mindsTheater.setList"), "other modules hear about it");
  assert.equal(await s.locator(".sv-tl.on").count(), 1);

  // right-click menu
  await s.click('.sv-card[data-key="s:S3"]', { button: "right" });
  assert.ok(await s.locator(".mt-sv-menu").isVisible());
  const labels = await s.locator(".mt-sv-menu button span").allTextContents();
  assert.ok(labels.includes("Find more like this (Scene Scout)") && labels.includes("Move everyone's map here"));
  if (SHOTS) await s.screenshot({ path: `${SHOTS}/scenes-menu.png` });
  await s.click('.mt-sv-menu button:has-text("Find more like this")');
  L = await log(s);
  assert.ok(L.some((x) => x[0] === "scoutSearch" && x[1] === "Chapel"));
  assert.equal(await s.locator(".mt-sv-menu").count(), 0);

  // keyboard: arrows, space selects, Escape clears
  await s.focus('.sv-card[data-key="s:S1"]');
  await s.keyboard.press("ArrowRight");
  const k1 = await s.evaluate(() => document.activeElement?.dataset.key);
  assert.ok(k1 && k1 !== "s:S1", "arrow moves focus");
  await s.keyboard.press(" ");
  assert.equal(await s.locator(".sv-card.sel").count(), 1);
  assert.ok(await s.locator(".sv-selbar:not([hidden])").count());
  await s.keyboard.press("Escape");
  assert.equal(await s.locator(".sv-card.sel").count(), 0);

  // hover: the big preview
  await s.mouse.move(5, 5);
  await s.hover('.sv-card[data-key="s:S1"] .sv-pic');
  await s.waitForTimeout(650);
  assert.ok(await s.locator("#mt-sv-peek.show").count(), "hovering shows the picture large");
  if (SHOTS) await s.screenshot({ path: `${SHOTS}/scenes-peek.png` });
  await s.mouse.move(5, 5);

  // 0.27.0: move a scene and a backdrop into the same new subfolder of a master folder: they share one section
  await s.evaluate(() => { window.PROMPT_ANSWER = { f: "Downtown & Fremont Street", n: "Casinos" }; });
  await s.click('.sv-card[data-key="s:S1"]', { button: "right" });
  await s.click('.mt-sv-menu button:has-text("Move to a folder")');
  await s.waitForTimeout(250);
  await s.click('.sv-card[data-key="b:E2"]', { button: "right" });
  await s.click('.mt-sv-menu button:has-text("Move to a folder")');
  await s.waitForTimeout(250);
  const casinos = s.locator('.sv-folder[data-folder-path="Downtown & Fremont Street / Casinos"]');
  assert.equal(await casinos.count(), 1, "the subfolder shows under its master folder");
  assert.deepEqual(await casinos.locator(".sv-card").evaluateAll((els) => els.map((e) => e.dataset.key)), ["s:S1", "b:E2"], "a scene and a backdrop in the same folder path share a section");
  L = await log(s);
  assert.ok(L.some((x) => x[0] === "folderCreate" && x[1] === "Downtown & Fremont Street"), "the master folder is made as a Foundry folder when first used");
  const libF = await s.evaluate(() => SETTINGS.get("minds-theater.folders"));
  assert.ok(libF.some((f) => f.name === "Casinos") && libF.some((f) => f.name === "Downtown & Fremont Street"), "and in the Library for the backdrop");
  const order = await s.locator(".sv-folder").evaluateAll((els) => els.map((e) => e.dataset.folderPath));
  assert.equal(order.indexOf("Downtown & Fremont Street / Casinos"), order.indexOf("Downtown & Fremont Street") + 1);
  // master folders can't be renamed or deleted from here; others can
  assert.equal(await s.locator('.sv-folder.sv-master [data-ftool="delete"]').count(), 0);
  assert.ok(await casinos.locator('[data-ftool="delete"]').count());
  if (SHOTS) await s.screenshot({ path: `${SHOTS}/scenes-folders.png` });

  // 0.27.2: a picture file dropped on a folder, and a picture dragged out of a web page onto the tab, become backdrops (they used to be ignored)
  await s.evaluate(() => { globalThis.FilePicker = { upload: async (src, dir, file) => ({ path: `${dir}/${file.name}` }), createDirectory: async () => {} }; });
  const drop = (sel, fill) => s.evaluate(([sel, fill]) => {
    const dt = new DataTransfer();
    if (fill === "file") dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "back-alley.png", { type: "image/png" }));
    else dt.setData("text/uri-list", new URL("pics/street.png", location.href).href);
    const el = document.querySelector(sel);
    el.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
    el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, [sel, fill]);
  await drop('.sv-folder[data-folder-path="Downtown & Fremont Street / Casinos"]', "file");
  await s.waitForFunction(() => (SETTINGS.get("minds-theater.library") ?? []).some((e) => e.src === "minds-theater/back-alley.png" && e.role === "bg"), null, { timeout: 5000 });
  await s.waitForFunction(() => document.querySelectorAll('.sv-folder[data-folder-path="Downtown & Fremont Street / Casinos"] .sv-card').length === 3, null, { timeout: 5000 });
  assert.ok((await log(s)).some((x) => x[0] === "say" && /added 1 backdrop in Casinos/.test(x[1])));
  // 0.29.0: the folder's sort button puts what came in last on top, and back to A to Z
  const keysIn = () => casinos.locator(".sv-card").evaluateAll((els) => els.map((e) => e.dataset.key));
  const azKeys = await keysIn();
  assert.equal(azKeys[0], "s:S1", "A to Z by default: scenes first");
  await casinos.locator("[data-fsort]").click();
  await s.waitForTimeout(150);
  const newKeys = await keysIn();
  assert.equal(await s.evaluate((k) => SETTINGS.get("minds-theater.library").find((e) => e.id === k.slice(2))?.src, newKeys[0]), "minds-theater/back-alley.png", "newest first: the picture just dropped in is on top");
  assert.equal(newKeys[1], "b:E2", "then the backdrop moved in earlier");
  assert.ok(await casinos.locator(".sv-fsort.on").count(), "the folder shows it is on newest first");
  assert.equal(await s.evaluate(() => JSON.parse(localStorage.getItem("minds-theater.sceneSort")).folders["p:downtown & fremont street / casinos"]), "new");
  if (SHOTS) await s.screenshot({ path: `${SHOTS}/scenes-sort-newest.png` });
  await casinos.locator("[data-fsort]").click();
  await s.waitForTimeout(150);
  assert.deepEqual(await keysIn(), azKeys, "and back to A to Z");
  await drop(".sv-search", "web");
  await s.waitForFunction(() => (SETTINGS.get("minds-theater.library") ?? []).some((e) => /street.*\.png$/.test(e.src) && e.role === "bg" && !e.folder), null, { timeout: 5000 });

  // a mood: light + a Jukebox playlist, shown as a badge
  await s.evaluate(() => { window.PROMPT_ANSWER = { time: "midnight", tint: "#7a0f1c", strength: 0.35, music: { playlistId: "P1", trackId: "T2" } }; });
  await s.click('.sv-card[data-key="b:E2"]', { button: "right" });
  assert.ok((await s.locator(".mt-sv-menu button span").allTextContents()).some((t) => t.startsWith("Mood (music and light)")));
  await s.click('.mt-sv-menu button:has-text("Mood (music and light)")');
  await s.waitForTimeout(200);
  assert.deepEqual(await s.evaluate(() => SETTINGS.get("minds-theater.moods")["pics/e.svg"]), { time: "midnight", music: { playlistId: "P1", trackId: "T2" } });
  assert.equal(await s.locator('.sv-card[data-key="b:E2"] .sv-b-mood').count(), 1, "the card shows it has a mood");
  assert.match(await s.locator('.sv-card[data-key="b:E2"] .sv-b-mood').getAttribute("title"), /Midnight light · ♪ Lounge Act: Last Call/);
  await s.evaluate(() => { window.PROMPT_ANSWER = null; });

  // Core 0.6.0: deleting a scene far down the list doesn't throw the scroll back to the top
  const panel = s.locator(".minds-theater-panel .mt-body");
  await s.hover('.sv-card[data-key="s:S3"]');
  await s.mouse.wheel(0, 4000);
  await s.waitForTimeout(400);
  const top0 = await panel.evaluate((el) => el.scrollTop);
  assert.ok(top0 > 300, `scrolled down first (${top0})`);
  await s.evaluate(() => { window.CONFIRM_ANSWER = true; });
  await s.click('.sv-card[data-key="s:S3"]', { button: "right" });
  await s.click('.mt-sv-menu button:has-text("Delete scene")');
  await s.waitForTimeout(300);
  assert.equal(await s.locator('.sv-card[data-key="s:S3"]').count(), 0, "the scene is gone");
  const after = await panel.evaluate((el) => el.scrollTop);
  const maxNow = await panel.evaluate((el) => el.scrollHeight - el.clientHeight);
  assert.ok(Math.abs(after - Math.min(top0, maxNow)) < 10, `the list stays where it was after a delete (${top0} -> ${after})`);
  await s.evaluate(() => { window.CONFIRM_ANSWER = false; });

  // the Scout bar
  await s.fill("[data-scoutq]", "Fremont Street at 3 AM");
  await s.press("[data-scoutq]", "Enter");
  L = await log(s);
  assert.ok(L.some((x) => x[0] === "scoutSearch" && x[1] === "Fremont Street at 3 AM"));

  /* ---------------- Scene Scout ---------------- */
  const c = await page(`/tests/browser/scout.html?helper=http://127.0.0.1:${HPORT}`);
  await c.evaluate(() => game.modules.get("vtm-chronicle-scout").api.open());
  await c.waitForSelector(".sc-pill.ok");
  await c.fill('[name="scenario"]', "police station at 3 AM");
  await c.click('[data-action="search"]');
  // cards arrive while the search is still going
  await c.waitForFunction(() => document.querySelectorAll(".sc-card").length > 0 && document.querySelector(".sc-busy:not([hidden])"));
  const early = await c.locator(".sc-card").count();
  if (SHOTS) await c.screenshot({ path: `${SHOTS}/scout-streaming.png` });
  await c.waitForFunction(() => document.querySelector(".sc-busy[hidden]"), null, { timeout: 15000 });
  const total = await c.locator(".sc-card").count();
  assert.ok(total >= early && total > 3, `results streamed in (${early} early, ${total} at the end)`);
  assert.ok(await c.locator(".sc-rchip, .sc-queries").count());

  // scroll down, save a card: the list keeps its place and untouched cards are the same elements
  const box = c.locator(".sc-cards");
  await box.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const firstEl = await c.evaluateHandle(() => document.querySelector(".sc-card"));
  const id = await c.locator(".sc-card").nth(total - 2).getAttribute("data-id");
  await c.locator(`.sc-card[data-id="${id}"] [data-name-for]`).fill("Precinct lobby");
  await c.locator(`.sc-card[data-id="${id}"] [data-action="save"]`).evaluate((el) => el.scrollIntoView({ block: "nearest" }));
  const s0 = await box.evaluate((el) => el.scrollTop);
  assert.ok(s0 > 100, "scrolled down before saving");
  await c.click(`.sc-card[data-id="${id}"] [data-action="save"]`);
  await c.waitForFunction((i) => document.querySelector(`.sc-card[data-id="${i}"]`)?.classList.contains("is-active"), id, { timeout: 8000 });
  const s1 = await box.evaluate((el) => el.scrollTop);
  assert.ok(Math.abs(s1 - s0) < 40, `the list did not jump to the top (${s0} -> ${s1})`);
  assert.ok(await c.evaluate((el) => el.isConnected, firstEl), "cards that did not change were not redrawn");
  let CL = await log(c);
  const added = CL.find((x) => x[0] === "addPictures");
  assert.equal(added?.[2]?.folderPath, "General & Reusable Environments", "0.8.0: Save into guesses the folder from the search (police station -> General)");
  assert.match(await c.locator('[name="saveFolder"] option:checked').textContent(), /Best match for the search: General & Reusable Environments/);
  assert.equal(added?.[1]?.[0]?.name, "Precinct lobby", "the Library gets the typed name");
  assert.deepEqual(added?.[1]?.[0]?.tags, ["Scout", "Las Vegas"]);
  assert.ok(CL.some((x) => x[0] === "bg"), "a single Save still makes it the backdrop");
  // a chosen folder (a master folder from the list) is used for the next saves
  assert.ok((await c.locator('[name="saveFolder"] option').allTextContents()).some((t) => t.includes("02 · Downtown & Fremont Street")), "the master folders are in the Save into list, numbered");
  await c.selectOption('[name="saveFolder"]', "Downtown & Fremont Street");

  // tick three, Save all with Tonight: queued, one at a time, no backdrop change
  const before = CL.filter((x) => x[0] === "bg").length;
  for (let i = 0; i < 3; i++) await c.locator(".sc-card").nth(i).locator("[data-tick]").check();
  assert.ok(await c.locator(".sc-batch:not([hidden])").count());
  await c.check('[name="batchTonight"]');
  if (SHOTS) await c.screenshot({ path: `${SHOTS}/scout-batch.png` });
  await c.click('[data-action="saveTicked"]');
  await c.waitForFunction(() => window.LOG.filter((x) => x[0] === "setListAdd").length === 3, null, { timeout: 10000 });
  CL = await log(c);
  assert.equal(CL.filter((x) => x[0] === "bg").length, before, "a batch never flips the backdrop");
  assert.equal(CL.filter((x) => x[0] === "addPictures").length, 4);
  assert.ok(CL.filter((x) => x[0] === "addPictures").slice(1).every((x) => x[2]?.folderPath === "Downtown & Fremont Street"), "the batch went into the chosen folder");

  // 0.7.0: the three prompt boxes; Never include is saved for the world and sent with searches
  await c.click(".sc-gen summary");
  assert.equal(await c.locator(".sc-pbox").count(), 3);
  await c.fill('[name="avoid"]', "people, snow");
  await c.waitForTimeout(700);
  assert.equal(await c.evaluate(() => SETTINGS.get("vtm-chronicle-scout.avoid")), "people, snow");
  if (SHOTS) await c.screenshot({ path: `${SHOTS}/scout-prompt.png` });

  // 0.18.0: on ready the world got the camera-first vibes once (7 of them), and the boxes hold the Default one
  assert.equal(await c.evaluate(() => SETTINGS.get("vtm-chronicle-scout.promptSet")), 2);
  assert.equal(await c.evaluate(() => (SETTINGS.get("vtm-chronicle-scout.vibes") ?? []).length), 7);
  assert.ok((await c.evaluate(() => SETTINGS.get("vtm-chronicle-scout.houseStyle"))).startsWith("A real night photograph"));
  await c.evaluate(() => SETTINGS.set("vtm-chronicle-scout.vibes", []));

  // 0.10.0: vibes: save the two boxes under a name, load them back, see when they've been edited, delete
  await c.fill('[name="houseStyle"]', "Gritty noir, wet streets");
  await c.fill('[name="avoid"]', "people, daylight");
  await c.fill('[name="vibeName"]', "Noir");
  await c.click('[data-action="saveVibe"]');
  await c.waitForFunction(() => (SETTINGS.get("vtm-chronicle-scout.vibes") ?? []).length === 1);
  await c.fill('[name="houseStyle"]', "Neon glow, purple and pink");
  await c.fill('[name="avoid"]', "snow");
  assert.ok(await c.locator(".sc-vibes .sc-edited").count(), "typing after loading a vibe marks it edited");
  await c.fill('[name="vibeName"]', "Neon");
  await c.click('[data-action="saveVibe"]');
  await c.waitForFunction(() => (SETTINGS.get("vtm-chronicle-scout.vibes") ?? []).length === 2);
  await c.selectOption('[name="vibe"]', "Noir");
  await c.waitForTimeout(200);
  assert.equal(await c.inputValue('[name="houseStyle"]'), "Gritty noir, wet streets");
  assert.equal(await c.inputValue('[name="avoid"]'), "people, daylight");
  assert.equal(await c.evaluate(() => SETTINGS.get("vtm-chronicle-scout.houseStyle")), "Gritty noir, wet streets", "loading a vibe sets the world's boxes");
  assert.equal(await c.locator(".sc-vibes .sc-edited").count(), 0);
  if (SHOTS) await c.screenshot({ path: `${SHOTS}/scout-vibes.png` });
  await c.click('[data-action="deleteVibe"]');
  await c.waitForFunction(() => (SETTINGS.get("vtm-chronicle-scout.vibes") ?? []).map((v) => v.name).join() === "Neon");
  assert.equal(await c.inputValue('[name="houseStyle"]'), "Gritty noir, wet streets", "deleting a vibe leaves the boxes alone");

  // 0.9.0: Generate through OpenRouter with the Forge's key (no Higgsfield on this PC)
  assert.ok(await c.locator('[data-action="generate"]').isDisabled(), "no Higgsfield and no OpenRouter: Generate is off");
  await c.evaluate(() => {
    game.modules.set("vtm-chronicle-forge", { active: true, api: { isConfigured: () => false } });
    SETTINGS.set("vtm-chronicle-forge.baseUrl", "https://openrouter.ai/api/v1");
    SETTINGS.set("vtm-chronicle-forge.apiKey", "sk-or-forge");
  });
  if (!(await c.locator('[name="genModel2"]').isVisible())) await c.click("summary >> text=Options");
  await c.selectOption('[name="genModel2"]', "or:google/gemini-3-pro-image");
  await c.waitForTimeout(300);
  assert.equal(await c.evaluate(() => SETTINGS.get("vtm-chronicle-scout.genModel2")), "or:google/gemini-3-pro-image");
  assert.ok(await c.locator(".sc-pill", { hasText: "openrouter.ai ready" }).count(), "the Forge's OpenRouter connection is picked up");
  assert.ok(!(await c.locator('[data-action="generate"]').isDisabled()), "Generate is on with OpenRouter");
  assert.equal(await c.locator('[name="orKey"]').getAttribute("placeholder"), "using the Forge's openrouter.ai key");
  const n0 = await c.locator(".sc-card").count();
  await c.click('[data-action="generate"]');
  await c.waitForFunction((n) => document.querySelectorAll(".sc-card").length === n + 1, n0, { timeout: 10000 });
  assert.match(await c.locator(".sc-card .sc-sub").first().textContent(), /^OpenRouter · gemini-3-pro-image · 1920×1080/);
  assert.equal(await c.evaluate(() => SETTINGS.get("vtm-chronicle-scout.orKey")), "", "the Forge's key is not copied into Scout's settings");
  if (SHOTS) await c.screenshot({ path: `${SHOTS}/scout-openrouter.png` });

  // 0.9.1: the Forge on its own proxy (UnoRouter): named after it, and its picture models listed
  await c.evaluate(() => { SETTINGS.set("vtm-chronicle-forge.baseUrl", "https://api.unorouter.com/v1"); const app = game.modules.get("vtm-chronicle-scout").api.app(); app.aiModels = undefined; app.render(); });
  await c.waitForFunction(() => document.querySelectorAll('[name="genModel2"] option[value="or:gemini-nano-banana-2.1"]').length === 1, null, { timeout: 8000 });
  assert.ok(await c.locator(".sc-pill", { hasText: "unorouter.com ready" }).count());
  assert.match(await c.locator('[name="genModel2"] option[value="or:google/gemini-3-pro-image"]').textContent(), /Nano Banana Pro via unorouter\.com$/);
  await c.selectOption('[name="genModel2"]', "or:gemini-nano-banana-2.1");
  const n1 = await c.locator(".sc-card").count();
  await c.click('[data-action="generate"]');
  await c.waitForFunction((n) => document.querySelectorAll(".sc-card").length === n + 1, n1, { timeout: 10000 });
  // 0.9.3: a generated card's name box is wide enough to type in, and typing lands in it
  await c.evaluate(() => { document.querySelector(".sc-card").style.width = "300px"; }); // as narrow as a card gets in a small window
  const nameBox = c.locator(".sc-card").first().locator(".sc-name");
  assert.ok((await nameBox.boundingBox()).width > 150, "the name box has its own row");
  await nameBox.fill("");
  await nameBox.type("McDonald's lobby");
  assert.equal(await nameBox.inputValue(), "McDonald's lobby");

  // the same search again is instant (from the helper's memory)
  await c.click('.sc-rchip, [data-action="search"]');
  const t0 = Date.now();
  await c.click('[data-action="search"]');
  await c.waitForFunction(() => document.querySelector(".sc-busy[hidden]") && document.querySelectorAll(".sc-card").length > 3, null, { timeout: 8000 });
  assert.ok(Date.now() - t0 < 2500, "cached search");
  // 0.11.0: after the search, the AI look marks every picture; the ones it turns down sink, dimmed
  await c.waitForFunction(() => document.querySelectorAll(".sc-card .sc-ai").length > 3, null, { timeout: 8000 });
  const firstAi = await c.locator(".sc-card").first().locator(".sc-ai").textContent();
  assert.match(firstAi, /8\/10/, "a picture the AI likes comes first");
  // 0.18.0: with no words of its own, Generate is guided by the web photo the AI look liked best
  await c.waitForFunction(() => [...document.querySelectorAll(".sc-gen .sc-refs")].some((e) => e.textContent.includes("Built from a real photo")), null, { timeout: 5000 });
  const lastCard = c.locator(".sc-card").last();
  assert.match(await lastCard.locator(".sc-ai").textContent(), /2\/10 · a news still/);
  assert.ok(await lastCard.evaluate((el) => el.classList.contains("is-avoided")), "turned down: dimmed");
  if (SHOTS) await c.screenshot({ path: `${SHOTS}/scout-ailook.png` });
  // 0.12.0: Night fix makes a new card from a found photo, just before it; Revise changes one thing in it
  const photo = c.locator(".sc-card").first();
  const photoId = await photo.getAttribute("data-id");
  assert.match(await photo.locator('[data-action="fixup"]').textContent(), /Night fix/);
  const n2 = await c.locator(".sc-card").count();
  await photo.locator('[data-action="fixup"]').dispatchEvent("click");
  await c.waitForFunction((n) => document.querySelectorAll(".sc-card").length === n + 1, n2, { timeout: 10000 });
  const fixed = c.locator(".sc-card").first();
  assert.notEqual(await fixed.getAttribute("data-id"), photoId);
  assert.match(await fixed.locator(".sc-title").textContent(), /\(fixed up\)$/);
  assert.match(await fixed.locator(".sc-sub").textContent(), /^unorouter\.com · gemini-nano-banana-2\.1 · 1920×1080/, "says which service made it, not 'openrouter'");
  assert.equal(await c.locator(".sc-card").nth(1).getAttribute("data-id"), photoId, "the original stays, just after");
  await fixed.locator('[data-action="revise"]').dispatchEvent("click");
  const reviseBox = fixed.locator("[data-revise-for]");
  await reviseBox.waitFor();
  await reviseBox.type("add rain");
  assert.equal(await reviseBox.inputValue(), "add rain", "typing lands in the Revise box");
  await reviseBox.press("Enter");
  await c.waitForFunction((n) => document.querySelectorAll(".sc-card").length === n + 2, n2, { timeout: 10000 });
  const revised = c.locator(".sc-card").first();
  assert.match(await revised.locator(".sc-title").textContent(), /\(revised\)$/);
  assert.doesNotMatch(await revised.locator(".sc-title").textContent(), /fixed up/, "the marks don't pile up");
  assert.equal(await revised.locator("[data-revise-for]").inputValue(), "", "the new card keeps a Revise box open for the next change");
  // 0.13.0: Touch up: a new card, the same picture made sharper
  const n3 = await c.locator(".sc-card").count();
  await revised.locator('[data-action="touchup"]').first().dispatchEvent("click");
  await c.waitForFunction((n) => document.querySelectorAll(".sc-card").length === n + 1, n3, { timeout: 10000 });
  assert.match(await c.locator(".sc-card").first().locator(".sc-title").textContent(), /\(touched up\)$/);
  if (SHOTS) { await c.evaluate(() => document.querySelectorAll(".vtm-scout details").forEach((d) => { d.open = false; })); await c.screenshot({ path: `${SHOTS}/scout-revise.png` }); }
  // 0.14.0: Auto upgrade on Save: a small found photo is touched up first, and the touched-up one is saved
  if (!(await c.locator('[name="autoUpgrade"]').isVisible())) await c.click("summary >> text=Options");
  assert.equal(await c.locator('[name="autoUpgrade"]').inputValue(), "needed", "on by default");
  const found = c.locator(".sc-card:not(.is-active)", { has: c.locator(".sc-sub", { hasText: /^(wikimedia|openverse|brave) · / }) }).first();
  const foundId = await found.getAttribute("data-id");
  const n4 = await c.locator(".sc-card").count();
  await found.locator('[data-action="save"]').dispatchEvent("click");
  await c.waitForFunction((id) => document.querySelector(`.sc-card[data-id="${id}"]`)?.classList.contains("is-active"), foundId, { timeout: 15000 });
  assert.equal(await c.locator(".sc-card").count(), n4 + 1, "the touched-up picture is a new card");
  const up = c.locator(`.sc-card[data-id="${foundId}"]`).locator("xpath=preceding-sibling::div[contains(@class,'sc-card')][1]");
  assert.match(await up.locator(".sc-title").textContent(), /\(touched up\)$/);
  assert.ok(await up.evaluate((el) => el.classList.contains("is-active")), "the touched-up picture is the one saved");
  assert.match(await c.locator(`.sc-card[data-id="${foundId}"] .sc-tags`).textContent(), /small/, "the card says why");
  await c.locator(`.sc-card[data-id="${foundId}"] [data-action="save"]`).dispatchEvent("click");
  await c.waitForFunction((id) => !document.querySelector(`.sc-card[data-id="${id}"] .sc-cardbusy`), foundId, { timeout: 15000 });
  assert.equal(await c.locator(".sc-card").count(), n4 + 1, "saving it again reuses the touched-up picture (no second AI picture)");
  if (SHOTS) await c.screenshot({ path: `${SHOTS}/scout-autoupgrade.png` });
  // 0.15.0: Send to Scout. The bookmark on a web page lists its pictures (biggest of each srcset) and opens the helper's window
  const href = await c.locator(".sc-sendlink").getAttribute("href");
  assert.ok(href.startsWith("javascript:"), "the bookmark is a javascript: address");
  const web = await browser.newPage();
  await web.setContent(`<title>Vic's Supper Club</title><meta property="og:image" content="https://pics.example/hero.jpg">
    <img alt="Bar" width="300" height="200" srcset="https://pics.example/bar-300.jpg 300w, https://pics.example/bar-2000.jpg 2000w">
    <a href="https://pics.example/booth.jpg">booth</a><img src="https://pics.example/icon.svg">`);
  let opened = "";
  await web.exposeFunction("caught", (u) => { opened = u; });
  await web.evaluate(() => { window.open = (u) => { window.caught(u); return null; }; });
  await web.evaluate(decodeURIComponent(href.slice("javascript:".length)));
  await web.waitForTimeout(200);
  assert.ok(opened.startsWith(`http://127.0.0.1:${HPORT}/send#`), opened);
  const sent = JSON.parse(decodeURIComponent(opened.split("#")[1]));
  assert.deepEqual(sent.items.map((i) => i.url).sort(), ["https://pics.example/bar-2000.jpg", "https://pics.example/booth.jpg", "https://pics.example/hero.jpg"]);
  assert.equal(sent.title, "Vic's Supper Club");
  await web.close();
  // the Send to Scout window: tick, send, and the cards arrive in Scout by themselves
  const win = await browser.newPage();
  await win.goto(opened);
  assert.equal(await win.locator("label").count(), 3);
  await win.click("#send");
  await win.waitForFunction(() => /Sent 3 to Scout/.test(document.getElementById("msg").textContent), null, { timeout: 10000 });
  await win.close();
  await c.waitForFunction(() => [...document.querySelectorAll('.sc-card .sc-tags .vtmc-chip')].filter((t) => t.textContent === 'sent').length === 3, null, { timeout: 10000 });
  assert.match(await c.locator(".sc-card").first().locator(".sc-sub").textContent(), /^web · 1600×900/);
  // Ctrl+V a page address outside the text boxes: its pictures come in
  const nPaste = await c.locator(".sc-card").count();
  await c.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", "https://pics.example/full.jpg"); document.querySelector(".vtm-scout .sc-cards").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true })); });
  await c.waitForFunction((n) => document.querySelectorAll(".sc-card").length === n + 1, nPaste, { timeout: 10000 });
  // the Mapillary source and its key box
  assert.ok(await c.locator('[name="src-mapillary"]').isDisabled(), "street photos need the free key");
  assert.equal(await c.locator('[name="mlyKey"]').count(), 1);
  if (SHOTS) await c.screenshot({ path: `${SHOTS}/scout-web.png` });
  await c.selectOption('[name="autoUpgrade"]', "off");
  assert.equal(await c.evaluate(() => SETTINGS.get("vtm-chronicle-scout.autoUpgrade")), "off");
  assert.ok(await c.locator('[data-action="fresh"]').count(), "offers a fresh search");
} finally {
  await browser.close();
  helper.kill();
  server.close();
}
assert.deepEqual(errors, [], `page errors:\n${errors.join("\n")}`);
console.log("scenes + scout browser smoke: ok");
