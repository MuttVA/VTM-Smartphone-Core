import { MODULE_ID } from "./adapter.js";
import { initOverlay, registerDecorations, redraw, repaintFigures } from "./overlay.js";
import { initAuras } from "./auras.js";
import { initStrikes } from "./strikes.js";
import { initFeel } from "./feel.js";
import { registerRelay } from "./relay.js";
import { initActorSetup } from "./actor-setup.js";
import { initChronicle } from "./chronicle.js";
import { handlesRoll } from "./claims.js";
import { installHungerGuard } from "./hunger-guard.js";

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

  // Turn order (figure ids) and the round number for the turn strip — world-shared, GM-written, repainted everywhere on change. See adapter.js's turnOrderOf/nextTurn.
  game.settings.register(MODULE_ID, "turnOrder", { scope: "world", config: false, type: Array, default: [], onChange: () => redraw() });
  game.settings.register(MODULE_ID, "round", { scope: "world", config: false, type: Number, default: 0, onChange: () => redraw() });
  game.settings.register(MODULE_ID, "skin", {
    name: "Battle Mode: look",
    hint: "Noir is the plain default. Neon dresses the turn strip and fight ticker as a neon sign that flickers on when a fight begins.",
    scope: "world", config: true, type: String, default: "noir", choices: { noir: "Noir", neon: "Neon" },
    onChange: () => redraw()
  });
  game.settings.register(MODULE_ID, "hungerLooks", {
    name: "Hunger looks on portraits",
    hint: "A vampire's portrait on the stage shows their Hunger: a faint red edge at 2, a slow breath at 3, a heartbeat at 4, a racing heartbeat at 5, and the Beast in a frenzy. Always (in any scene), only while Battle Mode is on, or never.",
    scope: "world", config: true, type: String, default: "always", choices: { always: "Always", fights: "Only in fights", off: "Off" },
    onChange: () => repaintFigures()
  });
  game.settings.register(MODULE_ID, "autoDamage", {
    name: "Battle Mode: apply damage automatically",
    hint: "A contest's damage goes straight onto the hurt character's Health track (done by the GM's screen). Off: someone clicks Apply on the chat card.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "standoff", {
    name: "Battle Mode: Willpower window before a contest lands",
    hint: "Once both the attack and the defense are rolled, each side can spend Willpower to reroll before it's settled. It settles when both stand, when this runs out, or when a Storyteller presses Settle. Off settles at once.",
    scope: "world", config: true, type: String, default: "45",
    choices: { "0": "Off", "20": "20 seconds", "45": "45 seconds", "90": "90 seconds", hold: "Until both stand" }
  });
  game.settings.register(MODULE_ID, "ghoulDice", {
    name: "Ghouls never roll Hunger dice",
    hint: "wod5e gives ghoul Quick SPCs Hunger dice, and turns a 0-dice roll (like a weapon with no dice pool on its sheet) into a Hunger die for any ghoul. On: ghouls roll normal dice only, from the sheet too. Kindred are untouched.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "strikeVolume", {
    name: "Battle Mode: strike volume",
    hint: "How loud punches, claws, grapples and bites are on this computer. 0 turns them off.",
    scope: "client", config: true, type: Number, default: 70, range: { min: 0, max: 100, step: 5 }
  });
});

Hooks.once("ready", () => {
  // 0.22.0: lets Combat FX (and anything else that animates rolls) skip the rolls Battle Mode already plays on the stage. See claims.js.
  const self = game.modules.get(MODULE_ID);
  if (self) self.api = Object.assign(self.api ?? {}, { handlesRoll, fighting: () => !!game.settings.get(MODULE_ID, "active") });
  if (game.system.id === "wod5e") installHungerGuard(); // works even without Mind's Theater: it fixes rolls from the sheet too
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
    initAuras();
    initStrikes();
    initFeel();
    registerRelay(); // every client; each branch inside is GM-only
    initChronicle(); // Chronicle Wire posts (lead GM) and the Beast's Frenzy button on contest cards (GM)
    initActorSetup(); // its own figureAdded listener is internally GM-gated, same pattern as the above
  });
});
