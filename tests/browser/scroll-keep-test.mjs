// Core 0.6.0 scroll keeper in a real browser: suite windows keep their place when they redraw. Run: node tests/browser/scroll-keep-test.mjs
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": types[path.extname(p)] ?? "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
}).listen(0);
const browser = await chromium.launch();
const errors = [];
try {
  const p = await browser.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/tests/browser/scroll-keep.html`);
  await p.waitForFunction(() => window.READY);
  const frames = (n = 4) => p.evaluate((k) => new Promise((ok) => { const f = () => (k-- > 0 ? requestAnimationFrame(f) : ok()); f(); }), n);
  const top = (sel) => p.evaluate((s) => document.querySelector(s).scrollTop, sel);
  const scrollTo = async (sel, y) => { await p.hover(sel); await p.mouse.wheel(0, y - (await top(sel))); await p.waitForTimeout(500); };

  // 1. the box stays, its contents are redrawn: the place is kept
  await scrollTo("#wc", 800);
  assert.ok(Math.abs((await top("#wc")) - 800) < 5, "scrolled to 800");
  await p.evaluate(() => redraw(document.getElementById("wc"), rows(50)));
  await frames();
  assert.ok(Math.abs((await top("#wc")) - 800) < 5, `redraw keeps the place (got ${await top("#wc")})`);

  // 2. a box inside the window is thrown away and drawn again: the new one starts where the old one was
  await p.evaluate(() => { const wc = document.getElementById("wc"); wc.style.overflow = "hidden"; wc.innerHTML = `<div class="inner box" data-block="cards">${rows(60)}</div>`; });
  await scrollTo("#wc .inner", 600);
  await p.evaluate(() => { document.getElementById("wc").innerHTML = `<div class="inner box" data-block="cards">${rows(60)}</div>`; });
  await frames();
  assert.ok(Math.abs((await top("#wc .inner")) - 600) < 5, `a redrawn box starts where the old one was (got ${await top("#wc .inner")})`);

  // 3. another view in the same box is left at its start
  await p.evaluate(() => { const wc = document.getElementById("wc"); wc.style.overflow = "auto"; wc.innerHTML = rows(50, "a"); });
  await scrollTo("#wc", 700);
  await p.evaluate(() => redraw(document.getElementById("wc"), rows(50, "b")));
  await frames();
  assert.equal(await top("#wc"), 0, "a different tab starts at the top");

  // 4. code scrolling to the top on purpose wins
  await p.evaluate(() => redraw(document.getElementById("wc"), rows(50, "a")));
  await scrollTo("#wc", 500);
  await p.evaluate(() => { const wc = document.getElementById("wc"); wc.scrollTop = 0; redraw(wc, rows(50, "a")); });
  await frames();
  assert.equal(await top("#wc"), 0, "scrollTop = 0 by the window's own code is kept");

  // 5. you scrolling up yourself is yours
  await scrollTo("#wc", 900);
  await scrollTo("#wc", 300);
  await p.evaluate(() => redraw(document.getElementById("wc"), rows(50, "a")));
  await frames();
  assert.ok(Math.abs((await top("#wc")) - 300) < 5, "the place you scrolled back to is the one kept");

  // 6. not one of ours: left alone
  await scrollTo("#chat-log", 800);
  await p.evaluate(() => redraw(document.getElementById("chat-log"), rows(50)));
  await frames();
  assert.equal(await top("#chat-log"), 0, "Foundry's own boxes are not touched");

  // 7. a box that is shorter after the redraw goes as far as it can
  await p.evaluate(() => redraw(document.getElementById("wc"), rows(50, "a")));
  await scrollTo("#wc", 1500);
  await p.evaluate(() => redraw(document.getElementById("wc"), rows(20, "a")));
  await frames();
  const max = await p.evaluate(() => { const w = document.getElementById("wc"); return w.scrollHeight - w.clientHeight; });
  assert.ok(Math.abs((await top("#wc")) - max) < 5, "a shorter list ends at its bottom");

  // 8. a window puts its place back right away, before the rest of its contents are drawn (Mind's Theater's panel and its Scenes tab)
  await p.evaluate(() => { document.getElementById("wc").innerHTML = `<section class="mt-body box" data-tabbody="scenes">${rows(60)}</section>`; document.getElementById("wc").style.overflow = "hidden"; });
  await scrollTo("#wc .mt-body", 900);
  await p.evaluate(async () => {
    const wc = document.getElementById("wc");
    const was = wc.querySelector(".mt-body").scrollTop;
    wc.innerHTML = `<section class="mt-body box" data-tabbody="scenes"><div class="slot"></div></section>`;
    wc.querySelector(".mt-body").scrollTop = was; // too early: nothing to scroll yet
    await Promise.resolve();
    wc.querySelector(".slot").innerHTML = rows(60); // the tab fills itself in after
  });
  await frames();
  assert.ok(Math.abs((await top("#wc .mt-body")) - 900) < 5, `the place put back too early still lands (got ${await top("#wc .mt-body")})`);
} finally {
  await browser.close();
  server.close();
}
assert.deepEqual(errors, []);
console.log("scroll keeper browser test: ok");
