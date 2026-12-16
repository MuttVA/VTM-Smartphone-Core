# VtM Chronicle Suite — Phone

A persistent in-character smartphone. A round toggle button is always
visible — **drag it anywhere on screen** — and clicking (not dragging) it
opens a phone-shaped frame near wherever you left it, showing a home screen
of app icons. By itself this module has no apps — install
`vtm-chronicle-phone-contacts` and `vtm-chronicle-phone-notes` alongside it
to see it do something, or build your own app (see below).

Requires [vtm-chronicle-core](../vtm-chronicle-core/README.md).

## Fonts

The clock displays (lock screen, home screen, status bar, Calendar) use a
bundled font, **M PLUS Rounded 1c**, as a stand-in for Apple's SF Pro
Rounded — which can't legally be bundled in third-party software, since
Apple's license restricts it to Apple-platform design/mockup use and
prohibits redistribution. M PLUS Rounded 1c is released under the SIL
Open Font License 1.1 (see `fonts/OFL.txt`), which explicitly permits
exactly this kind of bundling.

## The GM Panel

The GM doesn't have a character of their own to text or call as — they
voice NPCs — so the GM's own toggle button doesn't open a simulated
personal phone at all. It opens the **GM Panel**: no lock screen, no
personal wallpaper/PIN, just:

- **NPC Phones** — a roster the GM builds explicitly ("Add an NPC…"),
  not every Actor in the world. Click one to open a full phone with the
  GM's own account-level access (same contacts/notes access as before)
  but permanently acting as that NPC anywhere an app cares who "you" are
  (see Messages, Calls). Each NPC phone is independently labeled and
  minimizable, and its own wallpaper/accent color/icon layout/lock PIN
  never affect any other NPC phone. When an NPC gets texted or called, its
  phone opens itself to the right screen and minimizes to a small alert
  bubble automatically — see Messages'/Calls' READMEs.
- **Player Phones** — click a player's character (not their Foundry
  username) to open their actual phone — contacts, notes, home screen
  layout, wallpaper, all of it — as a floating frame, draggable by its
  status bar. It's a live second view onto that player's real data, not a
  snapshot or a copy — editing something there edits their actual phone.
  It skips their lock screen entirely, since gating a GM's own access
  behind a player's PIN wouldn't serve any purpose. Multiple players'
  frames can be open at once.
- **Chronicle Settings** — quick access to any installed app's GM-only
  controls (Calendar's date/time, Weather's temperature/condition/
  per-player location) without needing "a phone" of the GM's own to hold
  those app icons.

App developers: this is why `render(contentEl, { user, actor })`'s `user`
and `actor` matter — use `user` (not `game.user`) for anything personal to
the viewing player, and prefer `actor` over `user.character` for anything
that should track "who I'm acting as" (texting, speaking, etc.), since
inside an NPC Phone `actor` is the NPC while `user` stays the GM's own
account. See Contacts/Notes for the `user` pattern and Messages for the
`actor` one.

## Using it like a modern phone (0.25)

**Lock screen.** Every time you open the phone it shows the lock screen
first: clock, weather, and your notifications grouped by app (tap "N more"
to expand a group). Swipe up (on the screen or the home bar at the bottom)
or tap to unlock. If you've set a 4-digit PIN in Customize, that brings up
the keypad instead, and you can type the PIN on your keyboard too. Tapping a
notification opens the app it came from, straight to the right
conversation, after the PIN. The Flashlight button toggles your phone's
flashlight (a glow around the phone); the Camera button opens Nightfeed if
it's installed. The phone locks itself after 5 minutes without use (change
or turn off in Control Center); it never locks during a call.

**Notifications.** While your phone is open and unlocked, new notifications
drop in as banners at the top: tap to open, swipe up or sideways to
dismiss, hover to keep it from timing out. While the phone is closed, a
small banner slides out next to the phone button, and the button shows a
red count of notifications you haven't seen yet. Tap the **time** in the
status bar for the **Notification Center**: everything grouped by app,
swipe a card sideways (or hover and tap the x) to clear it.

**Control Center.** Tap the **status icons** (top right) for Airplane mode,
Wi-Fi, Silent, Flashlight, Do Not Disturb, brightness and phone volume,
Auto-Lock (tap to cycle 1/2/5/10 minutes or off), Lock Now, and shortcuts
to Calendar/Weather/Notes/Map. These are per device. **Silent** and **Do Not
Disturb** mute every ring and chime (they set `getInterfaceVolume()` to 0);
Do Not Disturb also holds back banners and shows a moon on the lock screen.
The volume slider scales the phone's sounds on top of Foundry's Interface
Volume. Airplane and Wi-Fi are in-character flavor (the status bar shows
them).

**Getting around.** Apps zoom open from their icon. Swipe up on the home
bar (or click it, or press **Esc**) to go Home; swipe right from the left
edge to go back. Hold the home bar, swipe it up further, or double-click it
for the **app switcher**: recent apps as cards with a picture of where you
left them. Tap a card to resume exactly there (same conversation, same
scroll position); swipe a card up to close it.

**Home screen.** Pages slide under your pointer (drag on empty space, use
a trackpad's sideways scroll, or tap the dots). The last page is the **App
Library**, every app A to Z. **Search** (the pill above the dock, a
downward pull on the home screen, or **/** or **Ctrl+K**) finds apps and
notifications; arrow keys and Enter work. Press and hold an icon to enter
**jiggle mode**, then drag icons anywhere, including onto another page by
holding at the screen's edge; tap Done, empty space, Esc, or the home bar
to finish. Badges update in place now, so a message arriving mid-drag no
longer resets the screen.

If your Chronicle Suite Core has **Reduce motion** on (or your system
does), the phone skips its animations.

## Making it look like a real phone (0.26)

- **The body.** The phone has a metal rim, a black bezel, a faint glass sheen that shifts as you move the mouse over it, and a camera island at the top. Pick the finish in Customize: Graphite, Silver, Gold, Crimson, Midnight Blue, or Cracked (a shattered screen, for the character who's had a rough night).
- **Wallpapers.** Customize has a gallery of nine built-in wallpapers (Nocturne, Night City, Neon Rain, Blood Moon, Velvet, Embers, Midnight Tide, Obsidian, False Dawn), separately for the home and lock screens. Your own image still works too. The wallpaper sits behind everything, drifts slightly with the mouse, and blurs behind open apps. On a bright wallpaper the clock and status bar turn dark so they stay readable.
- **Icons.** The suite's own apps have designed icons, and Calendar shows today's date. Pick an icon style in Customize: Default, Tinted (your accent color), Dark, or Clear (frosted glass). An icon you recolored yourself keeps your color.
- **Status bar.** Drawn signal bars and a battery with its percentage. Brightness in Control Center also changes how much the screen glows on the table around it. The screen dims ten seconds before Auto-Lock.
- **Battery.** Each player's battery drains slowly while their phone is open (about 1% every 4 minutes) and the GM can set it from the GM Panel: level, and plug it in to charge. At 0% the phone shows an empty battery and won't open until it's charged.
- **Signal.** The GM Panel sets each player's bars (Auto, or 0 to 4, where 0 is No Service). Other modules can supply signal by location (see below).

## Neon Strip skin (0.31)

A Las Vegas look for the whole phone, picked under **Customize → Skin**
(Classic, Neon Strip, or Table default). The GM sets the table default in
the module settings (**Default phone skin**, Classic out of the box).

- A hot-pink neon tube around the body, with a cyan haze.
- Icons lit from the edge in alternating pink and cyan; glowing labels and badges.
- A marquee dock framed by chasing gold bulbs.
- The lock-screen clock as a flickering neon sign, the date in cyan capitals.
  A lock-screen color you picked yourself still wins.
- Hot-pink glass on widgets, banners and the camera island.
- Its own wallpaper, **The Strip** (original art: casino towers in neon,
  an "Open All Night" marquee, palms and light trails), used whenever you
  haven't picked one. It is also in the wallpaper gallery for any skin.

Reduce motion stops the bulbs and the flicker. Not yet tried in Foundry.

**0.31.1:** hovering anything inside a pop-out, View Player Phone or NPC
phone no longer shows the owner's name as a tooltip. The name label on top
of those phones stays.

## Sideways, wide-screen phone (0.32)

Turn the phone sideways to hold it in two hands: everything gets more room.
Three ways to turn it, all doing the same thing:

- the small phone button next to pop out / close (home screen, every app's
  top bar, the GM Panel),
- the **Rotate** tile in Control Center,
- the hotkey **Alt+R** (change it under Configure Controls).

Each player's choice is their own and is remembered on their computer; the
Storyteller cannot turn anyone else's phone. Two sizes: **Large** (about
880 x 440, a two-handed phone) and **Huge** (most of the screen), picked with
the **Size** tile in Control Center while sideways, or the **Phone: Sideways
size** setting. The sideways phone sits low in the middle of the screen and
can be dragged by its top bar; it refits when the window changes size.

Sideways, the camera island moves to the left edge, the clock row and the
app's title share one slim bar, the home screen puts the clock on the left,
icons in the middle and the dock down the right, the lock screen puts its
notifications beside the clock, and Control Center, Notification Center, the
app switcher and the GM Panel spread out. Clock, Camera, Photos and
Customize have their own sideways layouts. Apps that don't have one yet show
in a phone-width column in the middle (they scroll and click exactly as
upright; nothing is shrunk). Burner flip phones and a player's real pop-up
window stay upright.

Turning never re-renders anything, so a half-typed message, an open
contact, a running timer, a call or a live map stay exactly as they were.
Upright is unchanged and is still the default. Not yet tried in Foundry
(checked in a browser with Foundry stand-ins: `tests/browser/phone-wide-smoke.mjs`).

**0.32.1:** an app's `wide` can be a function, so an app decides each time
(Maps 1.5 has a sideways layout only in its 2.0 look).

## Moving the phone (0.33)

Grab the phone by its **top strip** (the row with the time, the notch and
the battery, anywhere that isn't a button) or by its **rim**, or **hold Alt
and drag anywhere** on it. Hovering a grab spot shows a grab cursor and a
small grip line at the top. It works upright and sideways, and on View
Player Phone / NPC phone windows too.

Your phone remembers where you dropped it on this computer, upright and
sideways separately. **Double-click the top strip** to put it back in its
usual place. Dragging the round phone button brings the upright phone back
beside the button. Customize > Reset Position resets the phone and the button.
Test: `tests/browser/phone-move-smoke.mjs`.

## Night hours: wake at 7 PM, sun up at 6 AM (0.36.0)

The two settings **Night hours: Kindred wake-up** (19:00) and **Night hours:
Dawn (sun up)** (06:00) are now the chronicle's night for the whole suite:
the Clock app and Sunrise widget here, the Calendar's night bar and To
dusk/To dawn, the Weather app's sun times and the Chronicle Clock's buttons
all read `phone.nightHours()`. A world is switched to 19:00 / 06:00 once, by
the lead GM, on the first load of 0.36.0; change them any time in the module
settings. With the Calendar app on, the Calendar sends the dawn warnings and
the phone's own (60 and 15 minutes) stay quiet.

## Picture viewer opens centred (0.35.2)

A tapped picture (Nightfeed, Messages, Photos) opened low and to the right
until you clicked it; it now opens centred. Test: `tests/browser/x-queue-smoke.mjs`.

## Drop outline fix (0.35.1)

The dashed "Drop to ..." outline over the phone could stay stuck after a
picture was dropped on an app's own drop spot (a Nightfeed profile picture
or banner, the compose box) or after a drag ended somewhere else. It now
clears on any drop, when the drag ends, when drag-over stops coming, and on
the next mouse move over the phone. Test: `tests/browser/drop-outline-smoke.mjs`.

## SPC portraits in the picture sheet (0.34)

For the GM, the phone's "Choose a picture" sheet (contact photos, Nightfeed
pictures and banners, Nightcap profile photos, group chat photos) has an
**SPC portraits** button next to Files. It opens Chronicle Core 0.7's
drawer of `Data/tokenizer/npc-images/SPCs` docked to the phone (or to the
sheet when it floats); clicking a face uses it, cropped if the sheet asks.
Players keep the usual sheet. Test: `tests/browser/portraits-drawer-smoke.mjs`.
Not yet tried in Foundry.

## Pictures, widgets, burners and more (0.27)

- **Drag or paste pictures.** Drag an image onto the phone (from your desktop, a browser, Foundry's Tiles or Actors, a journal) or press **Ctrl+V** while the phone has focus or the mouse is over it. It goes where it makes sense: a Messages thread sends it, a contact's edit panel uses it as their photo, Nightfeed starts a post with it, Customize sets it as a wallpaper. Anywhere else it's saved to **Photos** with a "Saved to Photos" banner. Big images are shrunk before they're uploaded.
- **One picture sheet everywhere.** Every "choose a picture" button opens the same sheet: your recent Photos, Camera, Browse Files, and a drop/paste zone, with cropping for profile pictures and banners.
- **Photos.** A camera roll per character: a grid, a viewer with captions, Show (posts it to chat), set as wallpaper, full-size view, delete. The GM can send a player a photo from the GM Panel, from "Unknown number".
- **Camera.** Takes a picture of what your character is looking at (the current scene view) and saves it to Photos.
- **Clock.** Alarms (on phone time, so they follow the chronicle calendar), a sunrise countdown, a timer and a stopwatch. The phone warns you an hour and fifteen minutes before sunrise. Sunrise and sunset times are world settings.
- **Widgets.** In jiggle mode, the (+) button adds widgets to any home page: Weather, Clock, Sunrise, Up Next (calendar), Messages, Nightfeed, Battery, Photos, each Small or Wide. Drag to move them; tap the corner buttons to resize or remove.
- **Lock screen styles.** Customize picks the lock clock's font and color and up to three small lock screen widgets (battery, weather, sunrise, next event, messages, next alarm).
- **Live Activities.** A running call, timer or similar shows in the camera island while you're elsewhere on the phone; tap it to go back.
- **Signal by scene.** The GM Panel sets the signal for everyone in the current scene (a cellar, a warren). With no bars or Airplane mode, texts wait as "Not delivered" and send themselves when signal returns, incoming texts arrive when it does, and calls go straight to voicemail.
- **Buzzing.** When your phone rings or gets a notification, everyone sees it buzz over your character's token (unless Do Not Disturb; a world setting turns this off). The phone button shakes too.
- **Burner phones.** The GM Panel makes a new burner (an NPC phone with a cracked-plastic look) and can hand any NPC phone to a player. The holder gets a second phone button for it, its texts and calls ring for them instead of the GM, and the GM can smash it (it comes back dead and cracked).
- **Seized phones.** The GM can take a player's phone away (it shows "No SIM") and give it back.
- **Voicemail.** In Calls. If nobody answers, you're offered to leave one; or start one from the Voicemail tab. Text, or attach a recording. Unheard voicemail shows on the app's badge.
- **Haptics.** Buttons, keypads and switches give a small tap of motion and sound.

New world settings (Configure Settings): sunrise time, sunset time, sunrise warnings, and showing buzzing phones on tokens. Restart the Foundry server after updating so the new stylesheet loads.

## With Mind's Theater (0.28)

If Mind's Theater is installed, the phone and the stage work together:

- **Faces.** Contacts, Messages, Calls, voicemail, Nightfeed and the GM Panel show each character's **default Theater portrait** (the star in their portrait window) instead of their sheet picture. A photo a player set on a contact still wins.
- **Portraits in the picture sheet.** "Choose a picture" lists the character's portraits (their sheet picture and their whole Theater suite), and a contact's portraits when you're choosing that contact's photo.
- **The caller's face right now.** If someone you know calls you (or you call them) while they're on the stage, the call screen shows the portrait they're wearing at that moment.
- **The phone on the stage.** A small badge over a character on the stage shows their phone ringing or buzzing, "typing…" while they text, and a call timer while they're on a call. Everyone sees it. (World setting: *Show phones on Mind's Theater*.)
- **Theater shots.** While the Theater is up, Camera takes a picture of the stage, people included, instead of the map.
- **Stage.** A photo's **Stage** button puts it up on the stage. Players can do it too unless the GM turns off *Players can put photos on Mind's Theater* (their screen asks the GM's, so a GM has to be logged in).

For app authors: `phone.portraitOf(actor)`, `phone.currentPortraitOf(actor)`, `phone.portraitChoices(actor)`, `phone.pickImage({ portraitsOf: [actorId] })`, `phone.registerActorStatus(id, (actorId) => ({ kind: 'ringing' | 'call' | 'typing' | 'buzz', since }) | null)` with `phone.refreshStageStatus()`, and `phone.showOnStage(src, name)`.

## Customizing app icons

In Customize, under **App Icons**, tap the pencil next to any app to give
it your own icon and/or color — this only changes how it looks on your own
phone, not anyone else's. Icon names come from
[Font Awesome Free](https://fontawesome.com/icons) (use the "fa-solid"
style, e.g. `fa-solid fa-ghost`); "Reset to Default" goes back to whatever
the app itself registered.

## Home screen: dragging and pages

Press and drag an icon to move it to any position in the grid — including
an empty spot, leaving a gap if you want one; it's a real position, not
just a swap with whatever you happened to drop it on (dropping onto an
occupied spot does swap the two, though). Your arrangement is saved to
your own account. Each page holds 20 icons (4 columns x 5 rows); once you
have more apps than that, they split across pages — swipe left/right on
empty grid space (or tap the dots) to move between them.

## Moving the phone

The toggle button's position is per-device (it's stored in your browser,
not your account), since it's a screen-layout thing rather than a
character thing. If it ever ends up somewhere awkward or off-screen after
resizing your window, open the phone → **Customize** → **Reset Position**.

## A second view of your phone

Tap the icon next to Close in the status bar to open a second, independent
view of your phone alongside the docked one — same data (contacts, notes,
etc.), not a copy. What kind of window it opens depends on who you are:

- **Players** get a genuine separate OS pop-up window (`window.open()`),
  since they're normally on a plain browser tab where that works fine.
- The **GM** gets an in-window floating frame instead, draggable by its
  status bar — the GM is confirmed to be on Foundry's Electron desktop app,
  where `window.open()` doesn't produce a real window. If a player's pop-up
  gets blocked (or they also happen to be on Electron), they transparently
  fall back to the same in-window frame.

Either way it's a live second view, not a snapshot: changes in either one
are saved the same way and show up next time the other is opened, but the
two don't live-refresh each other while both are open at once.

## Customizing the phone

Open the phone and tap the gear icon (**Customize**) to set your own accent
color and wallpaper image — stored on your own user account, so it's yours
regardless of which device you log in from. Nobody else's phone changes when
you customize yours. The accent color drives the toggle button, app icons,
status bar tint, and every "primary" button in the suite's apps.

Picking a wallpaper (home or lock screen) opens a crop dialog first — drag
the image to reposition it, use the slider (or scroll) to zoom, then Save.
That's true anywhere in the suite you upload an image that fills a fixed
spot — a contact's custom picture, a group's icon or background — so what
you frame in the crop dialog is what actually shows, not whatever the
original photo's own crop happened to be. Cancelling leaves the previous
image in place; the original file you uploaded is never altered, only a
new cropped copy is saved.

If Messages and/or Calls are installed, Customize also lets you upload your
own **Ringtone** and **Text Tone** (any audio file, mp3 included) — tap the
upload button to pick a file already on the server or add a new one, the
play button to preview it, or the **X** to go back to the default built-in
tone. Every ring/chime, built-in or uploaded, plays at Foundry's own
**Interface Volume** (Configure Settings → Audio/Video), so muting or
turning down that one slider quiets the phone too. Inside a GM's NPC Phone,
this all belongs to that NPC specifically — Contacts, Notes, Favorites,
ringtone, and text tone are independent per NPC, not shared with the GM's
own personal phone or with each other.

## Installing it

Same as `vtm-chronicle-core`: copy this whole `vtm-chronicle-phone` folder
into `<your Foundry data folder>\Data\modules\`, restart Foundry, then
enable **VtM Chronicle Suite — Phone** (and vtm-chronicle-core) under
**Game Settings → Manage Modules**.

If the toggle button lands somewhere awkward (overlapping your Players
list, hotbar, or another module's HUD), just drag it — see "Moving the
phone" below.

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
    color: '#3a7bd5',           // optional flat icon color; omit for the shared accent gradient
    dock: false,                // true pins it in the bottom dock instead of the main grid
    adminAccess: false,         // true also lists this under "Chronicle Settings" in the GM Panel — for apps with GM-only controls (see Calendar, Weather)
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

#### Sideways (wide-screen) layouts (0.32)

Upright is the phone's default; a player can turn it sideways at any time.
Your app shows in a portrait-width column in the middle of the wide screen
until you say it has its own wide layout:

```js
phone.registerApp({
  // ...
  wide: true,                        // you style #vtm-phone-frame[data-orient="wide"] yourself (or a function returning true/false, 0.32.1)
  onOrientationChange (screenEl, { wide, previous, view, sizeKey }) {
    // after the frame has its new size: resize a canvas or map, etc.
  },
  rerenderOnRotate: false,           // true only if your layout is built in JS
  saveState (screenEl) { return { tab: 'chats' } },  // your view state for a re-render
  restoreState (screenEl, state) { /* put it back */ }
})
```

- Turning does **not** re-render your app; the DOM stays, so drafts, focus,
  scroll, timers and live maps survive on their own. Write your wide layout
  in CSS under `#vtm-phone-frame[data-orient="wide"]` (sizes: `data-wide-size`
  = `large` | `huge`; the frame's height is `--vtm-wide-h`).
- `context.wide` is the orientation when you rendered; `context.isWide()`
  is live. The screen element also gets a `vtm-phone-orientation` DOM event,
  and `Hooks.callAll('vtm-chronicle-phone.orientation', view, wide)` fires.
- With `rerenderOnRotate: true` the phone re-renders you on a turn and puts
  back scroll positions, every text field and select, focus and caret, then
  calls `restoreState` with what `saveState` returned. `saveState` /
  `restoreState` are also used when the app switcher brings your app back.
- Keep the left 44px clear (the camera island) and the bottom 18px (the home bar).

### Supplying the status bar clock

By default the status bar shows the real-world clock. A module that tracks
in-character time (e.g. `vtm-chronicle-phone-calendar`) can take over what
it displays:

```js
Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phone.registerClockProvider(() => 'a short string, e.g. "11:42 PM"')
})
```

Call `phone.refreshClock()` whenever your underlying time changes so the
status bar updates immediately instead of waiting for its normal refresh.
The home screen's big hero clock also has a subtitle pill under it —
`phone.registerDateProvider(() => 'a short string')` supplies that (it
defaults to the world's title if nothing registers one).

### Supplying the lock screen weather widget

```js
phone.registerWeatherProvider(() => ({
  icon: 'fa-solid fa-cloud-rain', // Font Awesome class
  temp: 78,
  condition: 'Rain',
  high: 84,
  low: 71
}))
```

No default — if nothing registers a weather provider, the lock screen just
doesn't show a weather widget.

### Sending a notification

Any app can put something on the viewing player's own lock screen:

```js
phone.pushNotification({
  title: 'New message',       // required
  body: 'From: Jane Doe',     // optional
  icon: 'fa-solid fa-comment' // optional, defaults to a bell
})
```

`vtm-chronicle-phone-messages` uses this for incoming texts; any app module
can use it too.

Since 0.25 a notification can also say which app it belongs to, so tapping
it (on the lock screen, as a banner, or in the Notification Center) opens
that app with those params:

```js
phone.pushNotification({
  title: 'Sofia',
  body: 'Are you coming tonight?',
  icon: 'fa-solid fa-comment',
  appId: 'vtm-chronicle-phone-messages', // optional; without it, an app whose icon matches `icon` is used
  params: { actorId: sofiaId }            // optional; passed to the app as context.params
})
```

Messages and Calls pass these. Notifications show as banners on their own;
an app doesn't need to do anything else. Other helpers:
`phone.removeNotification(id, user)`, `phone.clearNotifications(user)`,
`phone.getDeviceState()` (`{ dnd, silent, airplane, wifi, flashlight,
brightness, volume, autoLock }`), and the `vtm-chronicle-phone.deviceState`
hook, called with that object whenever Control Center changes it.

### Battery and signal

```js
const phone = game.modules.get('vtm-chronicle-phone').api
phone.getBattery(user)                        // { level: 0-100, charging }
await phone.setBattery(user, { level: 15 })   // GM or the owner
await phone.setBattery(user, { charging: true })
await phone.setSignal(user, 1)                // 0-4 bars, or null for Auto
// Auto signal: return 0-4 bars, or null to fall through to full signal.
phone.registerSignalProvider((user) => /* e.g. by scene */ null)
```

### Pictures (0.27)

```js
const phone = game.modules.get('vtm-chronicle-phone').api
// The shared picture sheet. Resolves a path, or null if cancelled.
const path = await phone.pickImage({ title: 'Profile photo', crop: { aspectRatio: 1, shape: 'circle' } })
// Let pictures be dragged (or pasted) onto an element. Mark the screen's
// main target with data-vtm-image-primary="1" so Ctrl+V goes there.
phone.acceptImageDrops(el, async (path) => { /* use it */ }, { hint: 'Drop to send' })
await phone.addPhoto(userOrActor, path, { caption: 'Elysium' })
await phone.sendPhoto(user, path, { from: 'Unknown number' })   // GM
phone.registerApp({ /* ... */ onImage: async (path, { contentEl, params }) => true, imageHint: 'Drop to post' })
```

An app's `onImage` gets any picture dropped or pasted on it that no drop
target took. Return `false` to let it fall through to Photos.

### Live Activities, buzzing and signal (0.27)

```js
phone.setActivity('call', { icon: 'fa-solid fa-phone', label: 'Prince Kael', startedAt: Date.now(), color: '#32d74b', appId: 'vtm-chronicle-phone-calls' })
phone.setActivity('timer', { icon: 'fa-solid fa-hourglass', label: 'Timer', endsAt: Date.now() + 60000 })
phone.clearActivity('call')
phone.buzz('notify')                          // or 'call' / 'alarm'
phone.hasService(user)                        // false at 0 bars or (own phone) Airplane mode
await phone.setSceneSignal(scene, 0)          // GM; null clears it
Hooks.on('vtm-chronicle-phone.serviceRestored', () => { /* send what was waiting */ })
Hooks.on('vtm-chronicle-phone.serviceChanged', (hasService) => {})
```

### Burner and seized phones (0.27, burners reworked in 0.29)

Since 0.29 a burner is not an Actor. It is a phone number kept in one
shared journal ("Chronicle Burner Phones"), and it opens as a flip phone.
Its id starts with `burner-`, and `game.actors.get()` returns a small
stand-in for it (name = its number, `getFlag`/`setFlag`/`update`/
`testUserPermission`), so apps that work with Actor ids work with burners
unchanged. Use `phone.allPhoneActors()` instead of `game.actors` when
listing who someone can text or call.

People get a burner's number when it texts or calls them, when they dial
it on the Phone keypad, or when they save it in Contacts by number. Only
then can they see it in their pickers.

```js
const burner = await phone.createBurner({ holder: user.id })  // GM; holder optional
await phone.handPhone(burner.id, user.id)     // GM; null takes it back
await phone.destroyPhone(burner.id)           // GM: smashed and dead
await phone.deleteBurner(burner.id)           // GM: gone for good
phone.findBurnerByNumber('312-555-0142')
await phone.noteContact(fromId, toIds)        // apps call this on every text/call
phone.heldBy(actorId)                         // userId or null
phone.myHeldPhones()                          // Actors and burners this player holds
phone.isHeldByPlayer(actorId)                 // ring the holder, not the GM
await phone.openHeldPhone(actorId, { appId, params })
await phone.setSeized(user, true)             // GM
```

A notification with `params.heldPhone` opens on that held phone.

### Screenshots, Show Screen, Find My and SOS (0.30)

A new Control Center row:

- **Screenshot** saves the screen to Photos (drawn with html2canvas,
  bundled in `lib/html2canvas`, MIT).
- **Show Screen** captures the screen and holds it out to everyone or one
  player; it pops up on their screens (user flag `showing`).
- **Share Location** lets the table see where your character is on Maps.
  Where you are = the newer of "I'm here" (tap on Maps, user flag `here`)
  and your token's scene, if the GM pinned that scene to a place (Maps →
  clapperboard button, scene flag `mapLocation`). The GM sees every phone
  that isn't in airplane mode, dead or seized.
- **SOS** sounds an alarm on every other screen with your location until
  you cancel it (user flag `sos`).

```js
await phone.takeScreenshot(view)
await phone.showScreen(view)
phone.getLocation(user)              // { lat, lng, label, at, source } or null
phone.visibleLocations(viewer)       // who this viewer can see on the map
await phone.setSceneLocation(scene, lat, lng, label)   // GM
await phone.sendSOS() / phone.cancelSOS()
await phone.openMapAt({ lat, lng, label })
```

### Widgets (0.27)

`phone.addWidget(identity, kind, 'small' | 'wide', page)`,
`phone.removeWidget(identity, id)`, `phone.getWidgets(identity)`. Kinds:
weather, clock, sunrise, calendar, messages, nightfeed, battery, photos.
The calendar widget reads `getEvents()` from the Calendar module's api, and
the Nightfeed widget reads `getPosts()` from Nightfeed's.

**Widgets from your module (0.35):** `phone.registerWidget(kind, { label, icon, opens, html, lock, available })`
adds a widget to the (+) gallery. `html({ phone, user, identity, actor, wide })` returns its inside
(style it yourself under `.vtm-widget--<kind>`); `opens` is the app id a tap opens; `lock(...)`
returning `{ icon, value, label, urgent }` (or null) also offers it under the lock screen clock.
Holdings uses it for "My empire". Not yet tried in Foundry.

### Showing a badge on your app's icon

```js
phone.registerApp({
  // ...
  badge: (user, pinnedActor) => {
    // pinnedActor is set only inside a GM's NPC Phone — prefer it over
    // user.character when your app's identity is actor-based (like
    // Messages'), so the badge reflects the NPC, not the GM's own account.
    const actorId = pinnedActor?.id ?? user.character?.id
    return actorId ? myUnreadCountFor(actorId) : 0
  }
})
```

Returns 0/falsy for no badge. Call `phone.refreshHomeScreens()` after
something changes it; since 0.25 that just rewrites the badge numbers on
screen instead of re-rendering the home screen, so it's cheap to call often.

### Where to store your app's data

There's no shared storage API — each app module manages its own data under
its own module id, the normal Foundry convention:

- **Per-player data** (contacts, notes, anything private to one player):
  `game.user.getFlag('your-module-id', 'key')` /
  `game.user.setFlag('your-module-id', 'key', value)`. This is what
  Contacts and Notes both do.
- **Shared, GM-only-write data** (e.g. the chronicle's current date/time):
  a `game.settings.register(..., { scope: 'world' })` setting — only GMs
  can call `game.settings.set` on a world-scope setting, so this isn't for
  anything players need to write.
- **Shared, player-writable data** (Messages' conversations, Calendar's
  events): a single `JournalEntry` created once by a GM with
  `ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER }`, storing
  your data as a flag on it. Journal (and other Document) permissions can
  be opened up per-document, unlike world Settings, so players can write
  straight to it — no GM relay or socket library needed. Target a specific
  nested flag path in the update (e.g.
  `journal.update({ 'flags.your-module-id.someKey.someId': value })`)
  rather than replacing the whole flag object, so two players writing
  different things at the same time don't clobber each other. See
  `vtm-chronicle-phone-messages/scripts/messages.js` or
  `vtm-chronicle-phone-calendar/scripts/calendar.js` for a full example.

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

A shared Map (Google Maps embed — needs your own Google Cloud API key) and
Relationships are planned as separate modules on top of this shell.
Messages, Contacts, Weather, and Calendar already ship.

## Kept out of the Chronicle (0.36.1, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
