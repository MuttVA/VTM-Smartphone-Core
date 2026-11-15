// The Theater's Scenes tab: two pages — "Generate Background" (AI atmosphere images, see apps/generate-view.js)
// and "Scene settings" (all of Foundry's own scene settings, ticked ones given to every scene Foundry creates).
// `host` (the panel's own this.mtScenes, kept across re-renders) carries which page is showing and the Generate
// page's own state; `page`, when given, forces which page to open to (from openPanel({scenesPage})) and is
// consumed once. GM only.

import { mountSettings } from "./apps/settings-view.js";
import { mountGenerate } from "./apps/generate-view.js";

/** Draw the tab into `root`. `host` persists across re-renders; `theater` carries useAsBackdrop/addToLibrary. */
export function mountScenes(root, host, { theater, page } = {}) {
  if (page) host.page = page;
  host.page ??= "settings"; // unchanged default: the existing "Scene Settings" entry point still lands here
  host.generate ??= {};

  const draw = () => {
    root.innerHTML = `<div class="sc-host">
      <div class="sc-pages">
        <button type="button" class="${host.page === "generate" ? "on" : ""}" data-scpage="generate"><i class="fa-solid fa-wand-magic-sparkles"></i> Generate Background</button>
        <button type="button" class="${host.page === "settings" ? "on" : ""}" data-scpage="settings"><i class="fa-solid fa-sliders"></i> Scene settings</button>
      </div>
      <div class="sc-page" data-page-body></div>
    </div>`;
    root.querySelectorAll("[data-scpage]").forEach((b) => b.addEventListener("click", () => {
      host.page = b.dataset.scpage;
      draw();
    }));
    const body = root.querySelector("[data-page-body]");
    if (host.page === "generate") mountGenerate(body, host.generate, { theater });
    else mountSettings(body);
  };
  draw();
}
