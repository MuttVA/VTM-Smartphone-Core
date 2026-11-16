# VtM Chronicle Suite — Phone: Nightfeed

Adds **Nightfeed** to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)): the city's
in-character social and news feed. Everyone sees the same live timeline,
and a public **Masquerade** meter at the top shows how loudly the city is
talking about things it shouldn't be.

## For players

- **Post** as your character (up to 500 characters, optional image).
  `#tags` and `@handles` light up. Ctrl/Cmd+Enter posts.
- **Like** and **reply** to any post. Replies open under the post.
- You get a lock-screen notification for new posts, Breaking news, replies
  to your posts, and whenever the Masquerade heat goes up.
- The app icon shows a badge for posts you haven't seen yet.
- You can delete your own posts and replies.

## For the GM

Nightfeed is listed under **Chronicle Settings** in the GM Panel.

- **Post as anyone.** Your own phone posts as a free-text persona: a news
  outlet, a gossip account, an anonymous tipster. Set the name, handle and
  avatar (tap the circle) above the composer; the last one you used is
  remembered. To post as an NPC Actor, use that NPC's phone instead.
- **Breaking news.** Tick *Breaking* before posting for a gold headline and a "Breaking:" notification.
- **Moderate.** Every post has GM tools: *pin* to the top, *scrub* (players
  see "This post is no longer available" and its replies disappear; you
  still see the original and can restore it), *mark as breach*, and
  *delete*.
- **Masquerade heat (0–5):** Silent, Murmurs, Chatter, Trending, Viral,
  Breach. Raise and lower it with − and +, and add a short public note
  ("Clips of the Wynwood fire are everywhere"). Marking a post as a breach
  raises the heat by one. Players see breach-marked posts as *Trending*,
  never as "breach".

## For macros and other modules

```js
const feed = game.modules.get('vtm-chronicle-phone-feed').api
feed.getHeat()                       // { level, note }
await feed.setHeat({ level: 3, note: 'Something is trending in Overtown.' })
feed.getPosts()                      // every post that isn't deleted
await feed.post({                    // GM only
  persona: { name: 'Biscayne Wire', handle: 'biscaynewire' },
  text: 'Power out across Little Havana. #blackout',
  breaking: true
})
// or post as an NPC: feed.post({ actorId: '…', text: '…' })
```

## Storage

Posts live as flags on one shared JournalEntry named **Nightfeed** (created
by the GM the first time they log in with this enabled, owned by everyone so
players can post without a GM relay). Each write targets one post's path, so
two people posting at once don't overwrite each other. Don't delete that
journal unless you want to wipe the feed. The heat meter is a world setting.

If **Phone: Calendar** is enabled, posts are stamped with the chronicle's
in-character date and time instead of "5m ago".

Requires `vtm-chronicle-phone`, which requires `vtm-chronicle-core`.

## Installing it

Copy this `vtm-chronicle-phone-feed` folder into Foundry's
`Data\modules\` (or run `sync-to-foundry.bat`), restart Foundry, and enable
it under **Game Settings → Manage Modules**.
