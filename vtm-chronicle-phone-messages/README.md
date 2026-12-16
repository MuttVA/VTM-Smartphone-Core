# VtM Chronicle Suite — Phone: Messages

A live, dynamic Messages app for the Chronicle phone — text, send pictures
(upload or paste), react with emoji, edit or delete your own messages, and
get "Delivered"/"Read" receipts, a notification chime, and a lock-screen/
app-badge notification when someone texts you back. Group chats too.

Requires **VtM Chronicle Suite — Phone** (≥0.18.0) and **VtM Chronicle Suite
— Phone: Contacts** (≥0.10.0).

## How it works

- Conversations are tied to **Actors**, not Foundry user accounts — so
  players can message each other's characters and NPCs alike, the same way
  Contacts links to Actors. Tap the green message icon on a Contact to jump
  straight into that conversation, or open the Messages app itself for the
  full conversation list and a "new message" composer.
- A conversation's header has its own green **call** icon (when
  `vtm-chronicle-phone-calls` is installed) — jumps straight into calling
  that same contact without leaving to find them in Contacts first.
- Whoever you've renamed or given a custom picture to in **Contacts** shows
  up that way in Messages too — your own nickname/photo for them, not their
  raw character name/portrait. Each viewer sees their own labels. If
  *they've* set their own **Nickname** on their own phone (in Contacts —
  visible to anyone who hasn't already picked their own label for them),
  that's the fallback before their raw character name.
- All messages are stored on a single shared Journal Entry ("Chronicle
  Messages"), created automatically the first time the GM's client loads
  the module. Its permissions are opened so every player can write to it
  directly — no GM relay needed, same approach as the Calendar app's shared
  events.
- Press **Enter** for a new line, same as the real iPhone keyboard — only
  the send button (or Ctrl/Cmd+Enter) actually sends. Long messages wrap
  into a real, readable paragraph instead of one run-on line.
- Tap the **•••** button on any message to copy it, or **React** with an
  emoji; on your own messages it also offers **Edit** and **Delete** (an
  edited message is marked "Edited"). It's a tap, not a hover, so it
  doesn't vanish while you're moving the mouse toward it. Tap an existing
  reaction pill to toggle your own reaction on/off directly.
- Plain URLs in a message become real clickable links that open in your
  system browser.
- Your last sent message in a thread shows **Delivered**, switching to
  **Read** once the other participant has opened the conversation.
- While someone's actively typing in a thread you have open, a small
  "X is typing…" indicator appears above the compose bar — live, and gone
  again a few seconds after they stop or send. It's pure presence, not
  saved anywhere, so it only shows up for whoever already has that exact
  conversation or group open at the time.

## Group chats

Tap **New Group** in the Messages list, name it (or don't — it'll say "New
Group"), and check off who's in it. From there it works like any 1:1
thread — text, images, edit/delete your own messages, reactions — plus:

- **Anyone in the group** can add new members, rename the group, change its
  icon (an uploaded image) or its background (also an uploaded image, shown
  behind the message thread) — both open a crop dialog to drag/zoom into
  frame before saving, see
  [vtm-chronicle-phone](../vtm-chronicle-phone/README.md). Every one of
  those changes posts an activity line into the thread itself ("X renamed
  the group to...", "X added Y...") and pings every member, the same as a
  real group chat.
- **Removing a member** is restricted to the group's creator and anyone
  they've made an **admin** — set that from the group's info screen (tap
  the group name at the top of the thread). Only the creator can
  promote/demote admins.
- Anyone can **leave** a group themselves at any time from that same info
  screen.
- Each member sees every other member through their own Contacts
  nickname/photo (or that person's own self-set Nickname, same fallback
  order as everywhere else) — not a single shared label.
- If `vtm-chronicle-phone-calls` is installed, a group's header also has a
  green call icon that rings every current member at once — see that
  module's own README for how group calls work.

## NPCs (GM)

Give an NPC a phone from the **GM Panel** (your own toggle button) →
**NPC Phones** — an explicit roster you build, not every Actor in the
world. Opening one gives that NPC a full phone with your own GM-level
access, permanently speaking as that NPC in Messages (and anywhere else an
app cares who "you" are).

When an NPC gets texted, you don't have to already be looking at their
phone — it opens itself straight into that conversation, then minimizes to
a small floating portrait bubble with a red alert dot so you notice it
without a window popping over whatever else you're doing. Click the bubble
to pop it back open, already on the right conversation — or drag it
anywhere on screen; the whole stack of bubbles moves together and
remembers where you put it.

Your own main phone still has a quick "Speaking as" picker in Messages
itself, for one-off NPC lines without opening a dedicated NPC phone.
Opening a player's phone via the GM Panel's **Player Phones** always
behaves exactly as it does for that player — it speaks as their own
character, not as an NPC.

## Sideways phone (0.14.0)

With the phone turned sideways (Phone 0.32+), Messages shows your conversations on the left and the open chat on the right, like a
tablet. Pick a chat or start one from the list and it opens beside it. Turning the phone keeps the chat you're in and anything half-typed.
Upright is unchanged. New stylesheet `styles/messages-wide.css`. Test: `tests/browser/comms-wide-smoke.mjs`.

## Forge drafts (0.13.0)

When the GM is texting as an NPC (an NPC phone, or the "speaking as" picker) and the Forge is set up, the compose bar has a wand. It
asks the Forge for the NPC's next text, in their voice, from the last few messages, the NPC's own notes and the Chronicle Memory, and puts
it in the box. Nothing is sent until you press send, so edit away. For macros and the Night Desk's timed drops:
`game.modules.get('vtm-chronicle-phone-messages').api.send(fromActorId, toActorId, text)` (GM only).

## Places from Maps (0.14.1)

Maps' **Send** button texts a place to another character. It shows as a card with the name and
address; tapping it opens Maps at that spot. API: `api.sendPlace(fromActorId, toActorId, { lat, lng, label, address })`.

## Group chats for other apps (0.14.2)

For the GM only, three API calls let another module run a group chat: `api.createGroup(creatorActorId, name, memberActorIds)`,
`api.addToGroup(groupId, byActorId, actorId)` and `api.sendGroup(groupId, fromActorId, text)`. Dead Drop (the jobs app)
uses them to put a job's crew and the SPC who gave it into one chat.

## Sending images and videos

Players can tap the image button to pick or upload a photo *or a video* —
it's one picker for both — or simply **paste an image directly into the
message box** (copy an image, click the text field, Ctrl+V / Cmd+V; only
images can be pasted this way, browsers don't support pasting video files).
A photo's bubble shows a small thumbnail — tap it to see the actual full
image, with scroll or double-tap to zoom in and drag to pan around it. A
video plays right in its bubble with normal playback controls, including
the browser's own fullscreen button.

Pasted/uploaded images and videos are saved to `data/messages/<world id>/`
on your Foundry server. The GM's client creates that folder automatically
the first time it loads the module. **Players still need Foundry's "Upload
New Files" permission** (Game Settings → Configure Permissions) to
actually upload into it — it's off by default, so enable it for your
players if you want them sending pictures or clips. There's no file-size
limit enforced by this module — a very large video will just take a while
to upload and to load for whoever opens the thread.

## Scope notes

- No sound file is bundled by default — the notification chime is
  synthesized in the browser (Web Audio), so there's nothing to license or
  attribute. Anyone can upload their own **Text Tone** instead from the
  phone's Customize app (see
  [vtm-chronicle-phone](../vtm-chronicle-phone/README.md)) — including a
  GM setting a different one for each NPC's own phone. Either way, it
  plays at Foundry's own Interface Volume setting.
- A group's icon/background need an uploaded image, same as a wallpaper —
  no emoji-only shortcut.

## Presets per area (0.14.3, 2026-12-09)

With Forge 0.50.0, the NPC text drafts name the **Messages** preset area, so the preset picked for Messages on the Forge's Connection tab writes them. Not yet tried in Foundry.

## Kept out of the Chronicle (0.14.4, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
