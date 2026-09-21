# VtM Chronicle Suite — Forge

A **GM-only** generator for the chronicle. Describe an SPC, a Discipline power,
a merit or flaw, or an item in plain words; an AI service writes it using your
**Chronicle Memory** as context; you preview it, revise it in plain words, and
create it as real WoD5e documents.

The design is ported from the DnD "Slate" modules (Bestiary, Essence, Memory),
merged into one module with tabs.

Requires **VtM Chronicle Suite — Core** and the **wod5e** game system.
Optional: the **Coteries** module (its domain and politics can feed the
memory) and the **Vampire: the Masquerade 5e Compendium** (existing powers,
clans and merits get reused instead of reinvented).

## What's in this version (0.1.0)

- **Connection tab** — any OpenAI-compatible service: address, API key, model.
  **Load models** lists what the service offers; **Test connection** checks it.
  These settings are saved only in this browser, never in the world.
- **Memory tab** — a long, editable, GM-only summary of your chronicle that is
  sent with every request. It lives in a GM-only journal called *VtM Chronicle
  Memory (GM only)*; each section is a page you can retitle, switch off,
  reorder, or delete. Starter sections are empty prompts — nothing about your
  chronicle is invented for you. Optionally includes every coterie's Domain &
  Politics from the Coteries module.
- **Create tab** — a ready check, and a "show what the AI will receive" view so
  you can see exactly what gets sent.

## Coming next

SPC generator, then Discipline powers, merits/flaws/backgrounds/boons, and gear.

## Notes

- The service must allow requests from a web page (CORS). Hosted services
  usually do. For a local service, switch its CORS setting on.
- Only the GM's browser ever reads the memory; players never receive it.
