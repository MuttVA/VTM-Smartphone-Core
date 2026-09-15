# VtM Chronicle Suite — Phone: Messages

A live, dynamic Messages app for the Chronicle phone — text, send pictures
(upload or paste), drop in an emoji, edit or delete your own messages, and
get "Delivered"/"Read" receipts, a notification chime, and a lock-screen/
app-badge notification when someone texts you back.

Requires **VtM Chronicle Suite — Phone** (≥0.14.0) and **VtM Chronicle Suite
— Phone: Contacts** (≥0.7.0).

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
  raw character name/portrait. Each viewer sees their own labels.
- All messages are stored on a single shared Journal Entry ("Chronicle
  Messages"), created automatically the first time the GM's client loads
  the module. Its permissions are opened so every player can write to it
  directly — no GM relay needed, same approach as the Calendar app's shared
  events.
- Press **Enter** for a new line, same as the real iPhone keyboard — only
  the send button (or Ctrl/Cmd+Enter) actually sends. Long messages wrap
  into a real, readable paragraph instead of one run-on line.
- Tap the **•••** button on any message to copy it; on your own messages it
  also offers **Edit** and **Delete** (an edited message is marked
  "Edited"). It's a tap, not a hover, so it doesn't vanish while you're
  moving the mouse toward it.
- Plain URLs in a message become real clickable links that open in your
  system browser.
- Your last sent message in a thread shows **Delivered**, switching to
  **Read** once the other participant has opened the conversation.

## NPC phones (GM)

As the **GM**, open **Customize → NPC Phones** to launch a full separate
phone "as" any NPC Actor — same apps, same GM-level access as your own main
phone, just permanently speaking as that NPC in Messages (and anywhere else
that cares who "you" are). Open as many at once as you like, side by side —
each one is minimizable and labeled with the NPC's name, and each NPC's
wallpaper, accent color, icon layout and lock PIN are independent of every
other NPC's and of your own main phone.

When an NPC gets texted, you don't have to already be looking at their
phone — it opens itself straight into that conversation, then minimizes to
a small floating portrait bubble with a red alert dot so you notice it
without a window popping over whatever else you're doing. Click the bubble
to pop it back open, already on the right conversation.

Your own main phone still has a quick "Speaking as" picker in Messages
itself, for one-off NPC lines without opening a dedicated NPC phone.
Opening a player's phone via **Customize → Player Phones** always behaves
exactly as it does for that player — it speaks as their own character, not
as an NPC.

## Sending images

Players can either tap the image button to pick a file already on the
server, or simply **paste an image directly into the message box**
(copy an image, click the text field, Ctrl+V / Cmd+V).

Pasted/uploaded images are saved to `data/messages/<world id>/` on your
Foundry server. The GM's client creates that folder automatically the
first time it loads the module. **Players still need Foundry's "Upload New
Files" permission** (Game Settings → Configure Permissions) to actually
upload into it — it's off by default, so enable it for your players if you
want them sending pictures.

## Scope notes

- No sound file is bundled — the notification chime is synthesized in the
  browser (Web Audio), so there's nothing to license or attribute.
- "Emotes" are handled as an emoji picker in the compose bar, not
  iMessage-style tapback reactions on existing messages.
- Conversations are one-on-one only; there's no group messaging yet.
