# VtM Chronicle Suite — Phone: Notes

Adds a **Notes** app to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)). Each player keeps a
private notebook on their own Foundry user account. Inside a GM's NPC Phone,
Notes belongs to that NPC instead, so every NPC keeps its own list.

## What players see

- **Notes list** with a large title, a search box and folder chips (All,
  Pinned, your folders, Handouts). Notes are grouped Pinned / Today /
  Previous 7 Days / Previous 30 Days / Earlier. Dates never show a year (the
  chronicle keeps its own).
- **Writing**: tap the pen. The first line is the title. Toolbar: bold,
  italic, strikethrough, heading, bullet list, numbered list, **checklist**
  (tap a round box to tick it; Ctrl+Shift+L). Notes **save as you type**;
  Ctrl+S saves at once. Pasted text loses outside styling so notes keep the
  phone's look. A note left empty is simply not kept.
- **Pin** (thumbtack) keeps a note at the top. **Folders**: the folder-plus
  chip makes one; a note written inside a folder goes in it; the folder icon
  in the editor moves a note; the "…" on a folder renames or deletes it
  (deleting keeps its notes). Hover or right-click a row for pin and delete.
- **Undo**: deleting a note, a folder or a handout shows "Undo" for 6 seconds.
- **Handouts**: things the Storyteller slipped you. They arrive as a phone
  notification, wait in the Handouts chip with an unread dot (and a badge on
  the app icon), and open as a paper letter with who it's from, a picture
  (click to enlarge) and the text. **Save to my notes** copies it into your
  notebook to annotate. Search covers handouts too.

## The Storyteller's side

- Notes is listed in the GM panel's Chronicle Settings, so the Storyteller
  has their own notebook.
- **Send to phones** (paper plane in the editor): pick players or Everyone,
  set the title, who it's **From** (empty = no sender; inside an NPC phone it
  defaults to that NPC with their portrait), add a picture, Send.
- **Journal sidebar**: right-click a Journal entry, **Send to phones
  (Notes)**. Image pages become the picture, text pages the letter;
  `@UUID[...]{Label}` links keep only their label.
- **Sent** chip: every handout sent, with read receipts per player
  (✓ delivered, ✓✓ read) and **Unsend**, which takes it back from every phone.
- Sending posts `notes.handout` on the Chronicle Wire.

For macros (GM):

```js
const notes = game.modules.get('vtm-chronicle-phone-notes').api
await notes.sendHandout({ to: 'all' /* or [userId, …] */, title: 'Torn matchbook', html: '<p>Room 1408.</p>', img: 'path.webp', from: 'Unknown number' })
await notes.sendJournal(game.journal.getName('Torn matchbook'))        // asks who it goes to
await notes.unsendHandout(handoutId)
notes.sentHandouts()   // [{ entry, recipients: [{ id, name, readAt }] }]
```

## Under the hood

User (or NPC Actor) flags `notes` (`{ id, text, created, updated, pinned,
folder }`) and `folders` (`{ id, name }`); each player's User flag `handouts`
(`{ id, title, html, img, from, fromImg, sent, sentBy, readAt }`, newest 100
kept). The GM writes handouts straight onto the player's User, so no socket
is needed. `scripts/rules.js` holds the pure rules (titles, search, grouping,
dates); styles live in `styles/notes.css`, scoped under `.vn` and injected
by the script too, since Foundry reads a module's `styles` only at server
start. Tests: `tests/notes-rules-test.mjs`, `tests/browser/notes-smoke.mjs`.

## Changelog

- **0.8.0** (2026-12-02): sideways phone. Turned wide, notes show in columns
  with the search beside the title, and the editor is a centred page. Upright
  is unchanged.
- **0.7.0** (2026-12-01): rebuilt app. Checklists, autosave, pinned notes,
  folders, search, undo, Chronicle UI look with Notes' own amber. Storyteller
  handouts to players' phones (from a note, an NPC phone or a Journal entry)
  with notifications, unread badge, read receipts and Unsend. Not yet tried
  in Foundry (checked in a browser with Foundry stand-ins only).
- **0.6.0**: compact rich-text toolbar, per-NPC notes.

Requires `vtm-chronicle-phone`, which requires `vtm-chronicle-core`.
