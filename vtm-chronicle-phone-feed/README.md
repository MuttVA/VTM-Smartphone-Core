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
- **Profiles.** Tap any name or avatar to open that account: banner, bio,
  posts, followers, following, a photo grid and a fame bar. Edit your own
  handle, bio and banner from **Edit profile**; open yours with the person icon.
- **Follow** accounts, and switch the feed between **For you**,
  **Following** and **Photos**. Trending `#tags` sit under the tabs; tap one
  to filter.
- **Repost** a post as-is, or add your own words to quote it.

## Fame

Four players can't be each other's audience, so the city is. Every new post
gets a wave of likes, reposts, new followers and a few fan comments that
trickles in over 2–5 minutes (the pink dot means the city is still
reacting). How big the wave is depends on the account's followers, whether
there's a photo, and whether it's Breaking news. Big accounts reach more
people but grow more slowly, so climbing high takes the story's help.

| Tier | Followers |
|---|---|
| Unknown | 0 |
| Local | 500 |
| Rising | 5K |
| Influencer | 50K (verified check) |
| Celebrity | 500K |

Players get a lock-screen notification when their character reaches a new
tier. What fame *means* in play (invites, brand DMs, being recognized, any
Fame dots) is up to the GM; nothing changes the character sheet.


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
- **Boost** (rocket) on any post: it blew up. Likes, reposts and followers
  climb for the next few minutes; Boost again to go properly viral.
  **Flop** (down arrow) stops a wave where it is.
- **Set followers and verified** on any profile (players' or your personas')
  from **Edit profile**, e.g. give a news outlet 120K followers from the
  start.
- **Settings:** *Audience growth* (Slow, Normal, Fast, Wild) and *Fan
  comments* (on/off) under Configure Settings. The simulated audience only
  runs while a GM is logged in.
- **Masquerade heat (0–5):** Silent, Murmurs, Chatter, Trending, Viral,
  Breach. Raise and lower it with − and +, and add a short public note
  ("Clips of the Wynwood fire are everywhere"). Marking a post as a breach
  raises the heat by one. Players see breach-marked posts as *Trending*,
  never as "breach".

## With Forge (AI)

If **VtM Chronicle Suite — Forge** is enabled and its AI connection is set
up, Nightfeed can use it. Everything runs in the GM's browser, where the
Forge key lives; players never touch it.

- **City reacts** (wand icon, GM's own phone): describe what happened in
  plain words, pick how many posts, and **Write posts**. The AI writes them
  from different voices (news outlet, nightlife gossip, conspiracy theorist,
  eyewitness…), reusing outlets you've already posted as and keeping to your
  Chronicle Memory and the current Masquerade heat. Edit, drop or retag any
  draft, then **Post all**, or **Drip** them out one every 2 minutes (the
  queue lives in your browser, so it stops if you reload).
- **AI fan comments:** when a post gets fan comments, they're written for
  that post instead of drawn from the built-in list. One small request per
  post, no Chronicle Memory sent. Turn it off with the *Nightfeed: AI fan
  comments* setting; without Forge the built-in lines are used.
- **Accounts for Forge characters:** when Forge creates an SPC or
  character, the AI decides whether they'd be on Nightfeed at all (plenty
  of Kindred aren't) and, if so, writes a handle, a public bio and a
  follower count that fits who they are. It never sees their secrets or
  history, since the profile is public. A batch of copies ("Thug ×5") gets
  one decision, not five. On any character's profile, the GM's wand button
  writes (or rewrites) the account for an existing Actor. Turn the
  automatic part off with *Nightfeed: accounts for Forge characters*.
- **Sum up the feed into Chronicle Memory** (in the City reacts panel):
  writes a short section, *Nightfeed: what the city is saying*, covering
  the big stories, who's famous, and anything brushing the Masquerade.
  Press it again to refresh that same section. Session, Lore and SPC
  generation then know what's trending. Without an AI connection it saves a
  plain digest instead.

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
feed.getProfile(actorId)            // followers, tier, verified, bio…
await feed.setFollowers('p_biscaynewire', 120000)  // personas are p_<handle>
await feed.boost(postId)            // GM only; also feed.flop(postId)
feed.writeSocial(actorId)           // GM + Forge: AI-written account for an Actor
```

## Storage

Posts and profiles live as flags on one shared JournalEntry named **Nightfeed** (created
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
