// The Scenes tab's "Generate Background" page: an image-service connection (its own, separate from Forge's
// chat connection, but can be copied from it for convenience) and a prompt -> AI-generated atmosphere image ->
// uploaded to the Library (a "Scenes" folder) -> optionally set as the stage background. GM only (the Scenes
// tab itself is already GM-gated by panel.js). `host` is kept by the panel across redraws (same idiom as
// groups-view.js) so an in-flight generation, the typed prompt and the last result all survive an unrelated
// stage-state redraw rather than being wiped by it.

import { MODULE_ID, getFolders } from "../../state.js";
import { uploadFiles, createFolder } from "../../library.js";
import { getImageConnection, isImageConfigured, forgeConnection, listImageModels, generateImage, EXAMPLE_PROMPTS } from "../../image-gen.js";

const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

function modelMenuHtml(host) {
  const models = host.models ?? [];
  // Visible only while explicitly opened (host.modelMenuOpen) — NOT just because models exist, or every
  // redraw (Save/Generate/Test, anything that calls draw()) would pop it back open on its own.
  return `<div class="sc-model-menu" data-model-menu ${host.modelMenuOpen ? "" : "hidden"}>${models.map((m) => `<button type="button" class="sc-model-item" data-model-pick>${esc(m)}</button>`).join("")}</div>`;
}

function connectionHtml(c, host) {
  return `<details class="sc-place" data-conn ${host.connOpen ? "open" : ""}>
    <summary>Image service connection</summary>
    <label class="sc-field"><span>Service address</span><input type="text" class="sc-input" data-field="baseUrl" value="${esc(c.baseUrl)}" placeholder="https://your-service.example/v1"></label>
    <label class="sc-field"><span>API key</span><input type="password" class="sc-input" data-field="apiKey" value="${esc(c.apiKey)}" autocomplete="off"></label>
    <label class="sc-field sc-model-field" data-model-field><span>Model</span><input type="text" class="sc-input" data-field="model" value="${esc(c.model)}" placeholder="e.g. flux.2-pro" autocomplete="off">${modelMenuHtml(host)}</label>
    <label class="sc-field"><span>Size</span><input type="text" class="sc-input" data-field="size" value="${esc(c.size)}" placeholder="e.g. 1536x1024"></label>
    <label class="sc-field"><span>Quality</span><input type="text" class="sc-input" data-field="quality" value="${esc(c.quality)}" placeholder="e.g. high"></label>
    <div class="sc-copy">
      <button type="button" class="sc-btn small" data-save-conn><i class="fa-solid fa-check"></i> Save</button>
      <button type="button" class="sc-btn small ghost" data-copy-forge><i class="fa-solid fa-arrow-right-to-bracket"></i> Copy from Forge</button>
      <button type="button" class="sc-btn small ghost" data-load-models><i class="fa-solid fa-list"></i> Load Models</button>
      <button type="button" class="sc-btn small ghost" data-test-conn><i class="fa-solid fa-plug-circle-check"></i> Test connection</button>
      <span class="${host.testOk === false ? "sc-bad" : "sc-saved"}" data-conn-status>${esc(host.testMsg ?? "")}</span>
    </div>
  </details>`;
}

function chipsHtml() {
  return EXAMPLE_PROMPTS.map((p, i) => `<button type="button" class="sc-btn small ghost" data-chip="${i}" title="${esc(p)}">${esc(p.length > 42 ? `${p.slice(0, 39)}…` : p)}</button>`).join("");
}

function generateHtml(host) {
  const blocked = host.busy || !isImageConfigured();
  const preview = host.entry
    ? `<div class="sc-gen-preview"><img src="${esc(host.entry.src)}" alt=""></div>
      <div class="sc-copy">
        <button type="button" class="sc-btn primary" data-use-bg><i class="fa-solid fa-mountain-sun"></i> Use as background</button>
        <button type="button" class="sc-btn small ghost" data-again><i class="fa-solid fa-rotate"></i> Generate another</button>
      </div>`
    : "";
  return `<div class="sc-settings">
    <p class="sc-lead">Generate a dark, gothic-modern atmosphere image for this chronicle — a location, not a character.</p>
    <label class="sc-field"><span>Describe the scene</span><textarea class="sc-input" data-prompt rows="4" placeholder="e.g. A rain-slicked alley behind a nightclub, neon bleeding into the puddles" ${host.busy ? "disabled" : ""}>${esc(host.prompt)}</textarea></label>
    <div class="sc-copy">${chipsHtml()}</div>
    <div class="sc-copy">
      <button type="button" class="sc-btn primary" data-generate ${blocked ? "disabled" : ""}><i class="fa-solid fa-wand-magic-sparkles"></i> Generate</button>
      <span class="${host.statusBad ? "sc-bad" : "sc-saved"}" data-gen-status>${esc(host.status ?? "")}</span>
    </div>
    <p class="sc-hint">Each generation calls your configured image service and may cost money.</p>
    ${preview}
  </div>`;
}

/** Mount the Generate Background page into `el`. `host` is the panel's own persistent per-tab state (kept across
 * redraws); `theater.useAsBackdrop({src,name})` sets the stage background, same callback panel.js already builds. */
export function mountGenerate(el, host, { theater }) {
  host.prompt ??= "";
  host.status ??= "";
  host.statusBad ??= false;
  host.entry ??= null;
  host.busy ??= false;
  host.connOpen ??= !isImageConfigured();
  host.testMsg ??= "";
  host.testOk ??= true;
  host.models ??= [];
  host.modelMenuOpen ??= false;

  let modelAway = null;

  const draw = () => {
    el.innerHTML = connectionHtml(getImageConnection(), host) + generateHtml(host);
    wire();
  };

  const closeModelMenu = () => {
    host.modelMenuOpen = false;
    const menu = el.querySelector("[data-model-menu]");
    if (menu) menu.hidden = true;
    if (modelAway) {
      document.removeEventListener("mousedown", modelAway);
      modelAway = null;
    }
  };

  const openModelMenu = () => {
    const menu = el.querySelector("[data-model-menu]");
    if (!menu || !menu.children.length) return;
    host.modelMenuOpen = true;
    menu.hidden = false;
    filterModelMenu();
    if (modelAway) document.removeEventListener("mousedown", modelAway);
    modelAway = (e) => {
      if (!el.querySelector("[data-model-field]")?.contains(e.target)) closeModelMenu();
    };
    document.addEventListener("mousedown", modelAway);
  };

  /** Shows only the items matching what's typed so far — direct DOM, no draw(), so typing never steals focus. */
  const filterModelMenu = () => {
    const typed = (el.querySelector('[data-field="model"]')?.value ?? "").toLowerCase();
    el.querySelectorAll("[data-model-pick]").forEach((b) => {
      b.hidden = typed.length > 0 && !b.textContent.toLowerCase().includes(typed);
    });
  };

  const setStatus = (msg, bad = false) => {
    host.status = msg;
    host.statusBad = bad;
    draw();
  };

  const readConnForm = () => ({
    baseUrl: el.querySelector('[data-field="baseUrl"]')?.value ?? "",
    apiKey: el.querySelector('[data-field="apiKey"]')?.value ?? "",
    model: el.querySelector('[data-field="model"]')?.value ?? "",
    size: el.querySelector('[data-field="size"]')?.value ?? "",
    quality: el.querySelector('[data-field="quality"]')?.value ?? ""
  });

  const saveConn = async (v) => {
    await game.settings.set(MODULE_ID, "imageBaseUrl", v.baseUrl.trim());
    await game.settings.set(MODULE_ID, "imageApiKey", v.apiKey.trim());
    await game.settings.set(MODULE_ID, "imageModel", v.model.trim());
    await game.settings.set(MODULE_ID, "imageSize", v.size.trim());
    await game.settings.set(MODULE_ID, "imageQuality", v.quality.trim());
  };

  /** Find-or-create a top-level library folder named "Scenes" — the same convention panel.js's own (currently
   * dead) theater.addToLibrary callback already uses, so generated backgrounds show up next to anything added that way. */
  const scenesFolderId = async () => {
    const found = getFolders().find((f) => f.name === "Scenes" && !f.parent);
    return found ? found.id : (await createFolder("Scenes")).id;
  };

  const wire = () => {
    el.querySelector("[data-conn]")?.addEventListener("toggle", (e) => {
      host.connOpen = e.target.open;
    });

    el.querySelector("[data-save-conn]")?.addEventListener("click", async () => {
      await saveConn(readConnForm());
      host.testMsg = "Saved.";
      host.testOk = true;
      draw();
    });

    el.querySelector("[data-copy-forge]")?.addEventListener("click", () => {
      const f = forgeConnection();
      if (!f.baseUrl && !f.apiKey) {
        host.testMsg = "Forge's connection isn't set up yet.";
        host.testOk = false;
        return draw();
      }
      el.querySelector('[data-field="baseUrl"]').value = f.baseUrl;
      el.querySelector('[data-field="apiKey"]').value = f.apiKey;
      host.testMsg = "Copied from Forge — Save to keep it.";
      host.testOk = true;
      draw();
    });

    el.querySelector("[data-test-conn]")?.addEventListener("click", async () => {
      await saveConn(readConnForm());
      host.testMsg = "Testing…";
      host.testOk = true;
      draw();
      try {
        const models = await listImageModels();
        host.models = models;
        host.testMsg = `Connected. ${models.length} model${models.length === 1 ? "" : "s"} available.`;
        host.testOk = true;
      } catch (err) {
        host.testMsg = err.message;
        host.testOk = false;
      }
      draw();
    });

    el.querySelector("[data-load-models]")?.addEventListener("click", async () => {
      await saveConn(readConnForm());
      host.testMsg = "Loading models…";
      host.testOk = true;
      draw();
      try {
        const models = await listImageModels();
        host.models = models;
        host.testMsg = models.length ? `Loaded ${models.length} model${models.length === 1 ? "" : "s"} — pick one below.` : "The service listed no models.";
        host.testOk = !!models.length;
      } catch (err) {
        host.testMsg = err.message;
        host.testOk = false;
      }
      draw();
      if (host.models.length) {
        el.querySelector('[data-field="model"]')?.focus();
        openModelMenu();
      }
    });

    const modelInput = el.querySelector('[data-field="model"]');
    modelInput?.addEventListener("focus", openModelMenu);
    modelInput?.addEventListener("click", openModelMenu);
    modelInput?.addEventListener("input", filterModelMenu);
    modelInput?.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeModelMenu();
    });
    el.querySelectorAll("[data-model-pick]").forEach((b) => b.addEventListener("click", () => {
      if (modelInput) modelInput.value = b.textContent;
      closeModelMenu();
    }));

    el.querySelector("[data-prompt]")?.addEventListener("input", (e) => {
      host.prompt = e.target.value;
    });

    el.querySelectorAll("[data-chip]").forEach((b) => b.addEventListener("click", () => {
      host.prompt = EXAMPLE_PROMPTS[Number(b.dataset.chip)];
      draw();
    }));

    el.querySelector("[data-generate]")?.addEventListener("click", async () => {
      if (host.busy) return;
      host.busy = true;
      host.entry = null;
      setStatus("Generating…");
      try {
        const file = await generateImage(host.prompt);
        setStatus("Uploading to the library…");
        const folder = await scenesFolderId();
        const [entry] = await uploadFiles([file], { folder });
        host.busy = false;
        host.entry = entry ?? null;
        setStatus(entry ? "Done." : "Generated, but couldn't be added to the library.", !entry);
      } catch (err) {
        host.busy = false;
        setStatus(err.message, true);
      }
    });

    el.querySelector("[data-use-bg]")?.addEventListener("click", () => theater.useAsBackdrop(host.entry));
    el.querySelector("[data-again]")?.addEventListener("click", () => {
      host.entry = null;
      host.status = "";
      host.statusBad = false;
      draw();
    });
  };

  draw();
}
