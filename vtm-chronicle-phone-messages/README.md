# VtM Chronicle Suite — Phone: Messages

A live, dynamic Messages app for the Chronicle phone — text, send pictures
(upload or paste), drop in an emoji, and get a notification sound plus a
lock-screen/app-badge notification when someone texts you back.

Requires **VtM Chronicle Suite — Phone** (≥0.12.0) and **VtM Chronicle Suite
— Phone: Contacts** (≥0.6.0).

## How it works

- Conversations are tied to **Actors**, not Foundry user accounts — so
  players can message each other's characters and NPCs alike, the same way
  Contacts links to Actors. Tap the green message icon on a Contact to jump
  straight into that conversation, or open the Messages app itself for the
  full conversation list and a "new message" composer.
- All messages are stored on a single shared Journal Entry ("Chronicle
  Messages"), created automatically the first time anyone opens the app.
  Its permissions are opened so every player can write to it directly — no
  GM relay needed, same approach as the Calendar app's shared events.
- As the **GM**, use the "Speaking as" picker at the top of your own
  Messages app to choose which character (including any NPC) you're
  texting as. This is how NPCs actually text players back. When you open a
  player's phone via Player Phones in Customize, Messages there behaves
  exactly as it does for that player — it always speaks as their assigned
  character, not as an NPC.
- Notifications, the unread badge on the Messages icon, and the chime only
  fire for messages sent *to* your own assigned character
  (`User#character`), matching how the rest of the suite resolves "your"
  character.

## Sending images

Players can either tap the image button to pick a file already on the
server, or simply **paste an image directly into the message box**
(copy an image, click the text field, Ctrl+V / Cmd+V).

Pasted/uploaded images are saved to `data/messages/<world id>/` on your
Foundry server. **Players need Foundry's "Upload New Files" permission**
(Game Settings → Configure Permissions) for this to work — it's off by
default, so as GM you'll likely want to enable it for your players if you
want them sending pictures.

## Scope notes

- No sound file is bundled — the notification chime is synthesized in the
  browser (Web Audio), so there's nothing to license or attribute.
- "Emotes" are handled as a quick emoji picker in the compose bar for now,
  not iMessage-style tapback reactions on existing messages — that's a
  reasonable follow-up if you want it later.
- Conversations are one-on-one only; there's no group messaging yet.
