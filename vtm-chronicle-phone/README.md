# VtM Chronicle Suite — Phone

A persistent in-character smartphone, docked to a corner of the screen. A
round toggle button is always visible; clicking it opens a phone-shaped
frame showing a home screen of app icons. By itself this module has no apps
— install `vtm-chronicle-phone-contacts` and `vtm-chronicle-phone-notes`
alongside it to see it do something, or build your own app (see below).

Requires [vtm-chronicle-core](../vtm-chronicle-core/README.md).

## Customizing the phone

Open the phone and tap the gear icon (**Customize**) to set your own accent
color and wallpaper image — stored on your own user account, so it's yours
regardless of which device you log in from. Nobody else's phone changes when
you customize yours.

## Installing it

Same as `vtm-chronicle-core`: copy this whole `vtm-chronicle-phone` folder
into `<your Foundry data folder>\Data\modules\`, restart Foundry, then
enable **VtM Chronicle Suite — Phone** (and vtm-chronicle-core) under
**Game Settings → Manage Modules**.

If the toggle button overlaps your Players list, hotbar, or another
module's HUD, open **Game Settings → Configure Settings → Module Settings**
and adjust **Phone Position** / **Phone Offset**.

## Building an app for the phone

Any module can add an app to the phone. Wait for the
`vtm-chronicle-phone.ready` hook (registered at your script's top level, not
inside another hook), then call `registerApp`:

```js
Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phone.registerApp({
    id: 'your-module-id',       // unique — use your module id
    label: 'Your App',          // shown under the icon (or an i18n key)
    icon: 'fa-solid fa-map',    // any Font Awesome class; Foundry ships FA free
    order: 30,                  // sort position on the home screen, lower first
    render: async (contentEl, { user, actor }) => {
      // Populate contentEl with your app's markup and wire up listeners.
      // Called every time the player opens your app.
    }
  })
})
```

Also add, in case the phone module isn't active:

```js
Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error('Your Module requires the VtM Chronicle Phone module.')
  }
})
```

### Where to store your app's data

There's no shared storage API — each app module manages its own data under
its own module id, the normal Foundry convention:

- **Per-player data** (contacts, notes, anything private to one player):
  `game.user.getFlag('your-module-id', 'key')` /
  `game.user.setFlag('your-module-id', 'key', value)`. This is what
  Contacts and Notes both do.
- **Shared/world data that only the GM should write** (e.g. a shared map's
  pins): a `game.settings.register(..., { scope: 'world' })` setting — but
  note only GMs can call `game.settings.set` on a world-scope setting.
  A player-editable shared app (Messages, the shared Map) needs the change
  relayed through a GM client instead — `socketlib` is already installed in
  this Foundry instance and is the standard way to do that. Not needed for
  Contacts or Notes, which are both per-player.

### Shared CSS classes

`phone.css` (loaded by this module) defines classes your app's template can
reuse so everything looks like one phone instead of a patchwork:

- `.vtm-phone-list` / `.vtm-phone-list-item` — a scrollable list of rows
- `.vtm-phone-item-avatar`, `.vtm-phone-item-body`,
  `.vtm-phone-item-title`, `.vtm-phone-item-subtitle` — row contents
- `.vtm-phone-item-action` — a small icon button on a row (e.g. delete)
- `.vtm-phone-compose` — a bottom input bar (works with `<input>` or
  `<textarea>` plus one button)
- `.vtm-phone-empty` — empty-state text
- `.vtm-phone-compose--stacked` / `.vtm-phone-compose-row` — for a compose
  bar with more than one field (label its own class on the `<form>`, wrap
  extra fields in a `.vtm-phone-compose-row`)
- `.hidden` — generic `display: none !important;` utility, handy for
  toggling panels open/closed

See `vtm-chronicle-phone-contacts/templates/contacts-app.hbs` for a working
example.

## Planned apps

Messages, a shared Map (Google Maps embed — needs your own Google Cloud API
key), Relationships, and a Calendar are planned as separate modules on top
of this shell.
