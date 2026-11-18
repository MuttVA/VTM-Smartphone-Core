# VtM Chronicle Suite — Core

The foundation module for the VtM Chronicle Suite. It has no buttons or menus
of its own — installing it alone changes nothing you can see. What it does:

- Checks that the world is running the **WoD5e** system, and warns you (once,
  in a red banner) if it isn't.
- Adds one world setting, **Chronicle Name**, under *Game Settings → Configure
  Settings → Module Settings*, for the rest of the suite to display.
- Adds a **Rouse Check** helper (roll 1d10; 6–10 costs nothing, 1–5 costs 1
  Hunger) that other suite modules — and your own macros — can call.
- Ships the suite's shared look, **Chronicle UI**: the fonts, colors, glass
  window frame, buttons, toasts and small interface sounds every other suite
  module uses, so they all look like one product. Each player can pick an
  **Interface accent** (Blood, Elysium gold, Anarch violet, Inquisition cyan,
  Ember), lower **Glass effects** if Foundry feels slow, turn on **Reduce
  motion**, and set **Interface sounds** volume, all under *Configure Settings
  → Module Settings*. Module authors: see [DESIGN.md](DESIGN.md).
- Exposes all of the above at `game.modules.get('vtm-chronicle-core').api` so
  other modules in the suite (and future modules) can attach to it instead of
  duplicating logic.

Every other module in the suite will list this one as a dependency.

## Installing it

Foundry loads modules from its **Data/modules** folder. To install by hand:

1. Find your Foundry *User Data* folder. In Foundry's setup screen, it's
   listed under **Configuration** → *Data Directory* (on Windows this is
   commonly `C:\Users\<you>\AppData\Local\FoundryVTT\Data`, but confirm yours
   there rather than guessing).
2. Copy this whole `vtm-chronicle-core` folder into
   `<your data folder>\Data\modules\`, so you end up with
   `Data\modules\vtm-chronicle-core\module.json`.
3. Restart Foundry (or reload the Setup page) so it picks up the new module.
4. Open your world, go to **Game Settings → Manage Modules**, tick
   **VtM Chronicle Suite — Core**, and click Save.

## Checking it worked

With the module active, open the browser console (F12) in your world and run:

```js
game.modules.get('vtm-chronicle-core').api
```

You should get back an object with `rouseCheck`, `getHunger`, `setHunger`,
`getChronicleName`, and `isSystemActive`. You can also try a Rouse Check
directly on a selected token's actor:

```js
game.modules.get('vtm-chronicle-core').api.rouseCheck(canvas.tokens.controlled[0]?.actor)
```

That should post a chat message and, on a 1–5, bump the character's Hunger by 1.

## For other suite modules

Wait for the `vtm-chronicle-core.ready` hook before using the API, since
module load order isn't guaranteed:

```js
Hooks.once('vtm-chronicle-core.ready', (ChronicleSuite) => {
  ChronicleSuite.registerModule('your-module-id', { title: 'Your Module' })
  // ChronicleSuite.rouseCheck(actor), .getHunger(actor), etc. are now safe to call
})
```
