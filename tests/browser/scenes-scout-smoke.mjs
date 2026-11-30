// Browser smoke test for Mind's Theater's Scenes tab (0.26.0) and Scene Scout (0.6.0), with Foundry stand-ins (stubs.js) and the real helper on stand-in sources (fake_helper.py).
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
  assert.equal(await s.locator(".sv-ghead").count(), 2, "two groups: Foundry scenes and Theater backdrops");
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
  assert.ok(Math.abs((await box.evaluate((el) => el.scrollTop)) - s0) < 40, "the list did not jump to the top");
  assert.ok(await c.evaluate((el) => el.isConnected, firstEl), "cards that did not change were not redrawn");
  let CL = await log(c);
  const added = CL.find((x) => x[0] === "addPictures");
  assert.equal(added?.[1]?.[0]?.name, "Precinct lobby", "the Library gets the typed name");
  assert.deepEqual(added?.[1]?.[0]?.tags, ["Scout", "Las Vegas"]);
  assert.ok(CL.some((x) => x[0] === "bg"), "a single Save still makes it the backdrop");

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

  // 0.7.0: the three prompt boxes; Never include is saved for the world and sent with searches
  await c.click(".sc-gen summary");
  assert.equal(await c.locator(".sc-pbox").count(), 3);
  await c.fill('[name="avoid"]', "people, snow");
  await c.waitForTimeout(700);
  assert.equal(await c.evaluate(() => SETTINGS.get("vtm-chronicle-scout.avoid")), "people, snow");
  if (SHOTS) await c.screenshot({ path: `${SHOTS}/scout-prompt.png` });

  // the same search again is instant (from the helper's memory)
  await c.click('.sc-rchip, [data-action="search"]');
  const t0 = Date.now();
  await c.click('[data-action="search"]');
  await c.waitForFunction(() => document.querySelector(".sc-busy[hidden]") && document.querySelectorAll(".sc-card").length > 3, null, { timeout: 8000 });
  assert.ok(Date.now() - t0 < 2500, "cached search");
  assert.ok(await c.locator('[data-action="fresh"]').count(), "offers a fresh search");
} finally {
  await browser.close();
  helper.kill();
  server.close();
}
assert.deepEqual(errors, [], `page errors:\n${errors.join("\n")}`);
console.log("scenes + scout browser smoke: ok");
