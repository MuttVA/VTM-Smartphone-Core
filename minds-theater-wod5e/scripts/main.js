import { MODULE_ID } from "./adapter.js";
import { initOverlay, registerDecorations, redraw, repaintFigures } from "./overlay.js";
import { initEffects } from "./effects.js";
import { registerRelay } from "./relay.js";
import { initActorSetup } from "./actor-setup.js";

Hooks.once("init", () => {
  // Toggling this doesn't touch the stage itself, so mindsTheater.stateChanged never fires for it — redraw() has to be wired here explicitly, or the button would update
  // the setting with no visible effect.
  game.settings.register(MODULE_ID, "active", { scope: "world", config: false, type: Boolean, default: false, onChange: () => redraw() });
  // Same reasoning as "active": the turn marker doesn't touch the stage, so nothing else would repaint the turn decorator or the topbar readout when it changes.
  game.settings.register(MODULE_ID, "currentTurnFigureId", {
    scope: "world",
    config: false,
    type: String,
    default: "",
    onChange: () => {
      repaintFigures();
      redraw();
    }
  });

  // The Effect Library: GM-curated variants/overrides (Foundry enforces world-scope settings as GM-write-only automatically — the 22 built-ins themselves
  // ship in code, from vendor/portrait-fx.js, never from here) and GM-authored Auto-matching rule overrides.
  game.settings.register(MODULE_ID, "effectVariants", { scope: "world", config: false, type: Array, default: [] });
  game.settings.register(MODULE_ID, "effectAutoRules", { scope: "world", config: false, type: Array, default: [] });
  // Per-viewer Favorites/Recent — client-scoped, so anyone can favorite something without GM involvement.
  game.settings.register(MODULE_ID, "effectFavorites", { scope: "client", config: false, type: Array, default: [] });
  game.settings.register(MODULE_ID, "effectRecent", { scope: "client", config: false, type: Array, default: [] });
  // Playback preferences — client-scoped and config:true, so they show directly in Foundry's own module settings menu (same convention Mind's Theater's own
  // "Hide figure hover icons" setting already uses) rather than needing a bespoke settings UI.
  game.settings.register(MODULE_ID, "motionLevel", {
    name: "Battle Mode: effect motion",
    hint: "How much movement/particle motion Battle Mode's animations use on this client. Reduced also follows if your OS/browser asks for reduced motion.",
    scope: "client", config: true, type: String, default: "full",
    choices: { full: "Full", subtle: "Subtle", reduced: "Reduced" }
  });
  game.settings.register(MODULE_ID, "fxSound", {
    name: "Battle Mode: effect sound",
    hint: "Synthesized attack/activation sound cues (no audio files) on this client. Off by default.",
    scope: "client", config: true, type: Boolean, default: false
  });
  game.settings.register(MODULE_ID, "fxVolume", {
    name: "Battle Mode: effect volume",
    hint: "0–100, only matters if effect sound is on.",
    scope: "client", config: true, type: Number, default: 50, range: { min: 0, max: 100, step: 5 }
  });
});

Hooks.once("ready", () => {
  const theater = game.modules.get("minds-theater");
  if (!theater?.active) {
    console.warn("Mind's Theater — Battle Mode | Mind's Theater isn't active; Battle Mode needs it and will stay dormant.");
    return;
  }
  if (game.system.id !== "wod5e") {
    console.warn(`Mind's Theater — Battle Mode | this world's system is "${game.system.id}", not wod5e; Battle Mode will stay dormant.`);
    return;
  }
  theater.api.whenReady(() => {
    const { ok, message } = theater.api.connect({ id: MODULE_ID, title: "Battle Mode", apiVersion: 1 });
    if (!ok) {
      if (game.user.isGM) ui.notifications.error(message);
      return;
    }
    registerDecorations();
    initOverlay();
    initEffects();
    registerRelay(); // every client, not just the GM — "play-fx" broadcasts have to reach players too; the "set-target" branch inside is still GM-only
    initActorSetup(); // its own figureAdded listener is internally GM-gated, same pattern as the above
  });
});
