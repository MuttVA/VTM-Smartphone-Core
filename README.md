# VtM Chronicle Suite

A set of Foundry VTT modules for running Vampire: The Masquerade 5th Edition
chronicles on the **WoD5e** system, built for Foundry V14+.

Each module lives in its own folder here and installs into Foundry
separately. Install them in the order listed — each depends on the one
before it.

| Module | Status | What it's for |
|---|---|---|
| [vtm-chronicle-core](vtm-chronicle-core/README.md) | done | Shared API, module registry, and settings the rest of the suite builds on |
| [vtm-chronicle-phone](vtm-chronicle-phone/README.md) | done | A persistent in-character smartphone HUD (shell + app-registry) |
| [vtm-chronicle-phone-contacts](vtm-chronicle-phone-contacts/README.md) | done | Contacts app for the phone |
| [vtm-chronicle-phone-notes](vtm-chronicle-phone-notes/README.md) | done | Notes app for the phone |
| [vtm-chronicle-phone-calendar](vtm-chronicle-phone-calendar/README.md) | done | In-character chronicle date/time (GM-controlled), drives the phone's clock |
| [vtm-chronicle-phone-weather](vtm-chronicle-phone-weather/README.md) | done | GM-controlled weather (Miami climate), lock screen widget, ambient sound via Playlists |
| vtm-chronicle-phone-messages | planned | In-character text messages, GM can send as any NPC |
| vtm-chronicle-phone-map | planned | Live Google Maps embed (needs your own Google Maps API key) |
| vtm-chronicle-phone-relationships | planned | Relationship tracker app |

Also discussed, not started — lower priority than the phone apps above:

- **Chronicle compendium** — your own NPCs/coterie/locations (rules content
  like Clans/Disciplines is already covered by the
  `vampire-the-masquerade-5e-compendium` module you have installed)
- **Mechanics automation** — Hunger/Frenzy/Humanity-stain automation beyond
  what `wod5e-impairment` already handles
- **GM dashboard tools** — chronicle-specific tracking beyond your existing
  `gm-screen`/`monks-tokenbar`/etc.

Install `vtm-chronicle-core` first, then `vtm-chronicle-phone`, then whichever
phone apps you want — each module's README has install steps.
