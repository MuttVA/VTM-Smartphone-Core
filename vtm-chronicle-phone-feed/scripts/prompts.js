/**
 * Twitter (module id vtm-chronicle-phone-feed, once called Nightfeed) — the AI prompts, and the GM's own versions of them.
 *
 * Every AI job has a default prompt the GM can replace in Settings ("AI
 * prompts"). A prompt can use {placeholders}, which are filled in with the
 * details of that moment. The reply format (the JSON shape Nightfeed reads
 * back) is fixed and added after the prompt, so a custom prompt can change
 * the voice and the rules without breaking what comes back.
 *
 * Pure: no Foundry access. forge-link.js passes in the GM's overrides.
 */

/** The jobs, in the order the editor lists them. vars: placeholder -> what it holds. */
export const JOBS = [
  {
    id: 'voice',
    icon: 'fa-solid fa-masks-theater',
    vars: { city: 'the chronicle\'s city (the Forge\'s City setting)' }
  },
  {
    id: 'city',
    icon: 'fa-solid fa-wand-magic-sparkles',
    vars: {
      event: 'what happened, in your words',
      count: 'how many posts to write',
      accounts: 'your existing outlets and personas, one per line',
      heat: 'a line about the current Masquerade heat (empty when unknown)'
    }
  },
  {
    id: 'fans',
    icon: 'fa-regular fa-comment',
    vars: {
      author: 'who posted',
      followers: 'their follower count',
      kind: '", a news account" for outlets, otherwise empty',
      text: 'the post',
      photo: '"(It includes a photo.)" when there is one',
      count: 'how many comments',
      commenters: 'who is commenting, one per line: handle, name, what kind of person, bio, how they type'
    }
  },
  {
    id: 'live',
    icon: 'fa-solid fa-tower-broadcast',
    vars: {
      author: 'who is live',
      followers: 'their follower count',
      title: 'the stream title',
      count: 'how many chat lines'
    }
  },
  {
    id: 'dm',
    icon: 'fa-regular fa-paper-plane',
    vars: {
      persona: 'the account you are answering as',
      personaBio: 'its bio',
      other: 'who they are talking to',
      otherBio: 'that account\'s bio',
      history: 'the conversation so far, oldest first',
      heat: 'the current Masquerade heat'
    }
  },
  {
    id: 'deal',
    icon: 'fa-solid fa-sack-dollar',
    vars: {
      name: 'the character\'s display name',
      handle: 'their @handle',
      bio: 'their bio',
      tier: 'their fame tier',
      followers: 'their follower count',
      recent: 'their latest posts',
      payout: 'what the brand pays'
    }
  },
  {
    id: 'exposure',
    icon: 'fa-solid fa-eye',
    vars: {
      handle: 'the character\'s @handle',
      name: 'their display name',
      type: 'the kind of slip (late nights, location, not aging, crime scene, mirror)',
      typeHint: 'what that kind of slip means',
      recent: 'their latest posts',
      heat: 'the current Masquerade heat'
    }
  },
  {
    id: 'npc',
    icon: 'fa-solid fa-user-plus',
    vars: {
      character: 'the character\'s details from the Forge, one per line',
      setup: 'how you said their account is set up (empty when you didn\'t say)'
    }
  },
  {
    id: 'history',
    icon: 'fa-solid fa-clock-rotate-left',
    vars: {
      name: 'the character\'s name',
      handle: 'their handle',
      bio: 'their public bio',
      followers: 'their follower count',
      style: 'how they post, from their account',
      setup: 'how you said their account is set up, with the tweets and people it names (empty when you didn\'t say)',
      character: 'the character\'s details from the Forge, one per line',
      count: 'how many posts to write'
    }
  },
  {
    id: 'setupplan',
    icon: 'fa-solid fa-list-check',
    vars: {
      name: 'the character\'s name',
      notes: 'your setup note, word for word'
    }
  },
  {
    id: 'react',
    icon: 'fa-solid fa-comment-dots',
    vars: {
      name: 'the character who is commenting',
      handle: 'their handle',
      bio: 'their public bio',
      style: 'how they post, from their account',
      character: 'the commenting character\'s details, one per line',
      author: 'who wrote the post they are answering',
      post: 'the post',
      thread: 'the comments so far, oldest first',
      task: 'what to write: a comment on the post, or an answer to the last reply'
    }
  },
  {
    id: 'hunter',
    icon: 'fa-solid fa-user-secret',
    vars: {
      persona: 'the hunter\'s cover account (name and handle)',
      bio: 'the cover account\'s bio',
      target: 'the character they are watching (name and @handle)',
      place: 'a place the character often posts from',
      recent: 'the character\'s latest posts',
      stage: 'coincidence (a post of their own) or contact (a reply to the character)'
    }
  },
  {
    id: 'cityfeed',
    icon: 'fa-solid fa-city',
    vars: {
      count: 'how many posts to write',
      accounts: 'the city accounts that may post, one per line: name, @handle, voice, bio, personality',
      heat: 'a line about the current Masquerade heat (empty when unknown)',
      theme: 'your optional note for this batch (empty when none)',
      when: 'when these posts go up, e.g. "over the next 24 hours"'
    }
  },
  {
    id: 'castimage',
    icon: 'fa-solid fa-image-portrait',
    vars: {
      notes: 'what you typed about this picture, or the actor\'s name and notes (may be empty)',
      voices: 'the kinds of account Twitter knows, one per line',
      count: 'how many first posts to write'
    }
  },
  {
    id: 'xrewrite',
    icon: 'fa-brands fa-x-twitter',
    vars: {
      original: 'the real post from X you picked: its author, words, and whether it has photos',
      accounts: 'the city account(s) that may post it, one per line: name, @handle, voice, bio, personality',
      note: 'your optional note for this post (empty when none)'
    }
  },
  {
    id: 'xshot',
    icon: 'fa-solid fa-mobile-screen',
    vars: {}
  },
  {
    id: 'memory',
    icon: 'fa-solid fa-brain',
    vars: {
      digest: 'notable posts and accounts from the feed'
    }
  }
]

export const DEFAULTS = {
  voice: `You write in-world social media for a Vampire: The Masquerade chronicle set in {city}, as the city's ordinary mortal residents, outlets and accounts would post it.
Rules:
- Mortals don't know vampires exist. Strange events can be rumors, jokes, conspiracy theories or eyewitness weirdness, never confirmed fact.
- Keep every detail consistent with the chronicle memory when it's given. Don't invent major plot facts; react to what you're told.
- Sound like real people on a phone: short, varied, lowercase is fine, a hashtag now and then, an emoji sometimes. No more than 260 characters per post.
- Invent original outlet and account names. Never use real-world brands, real news organizations or real people.`,

  city: `Something just happened in the city:
"""{event}"""

Write {count} posts reacting to it, each from a different voice: for example a local news outlet, a gossip or nightlife account, a conspiracy theorist, an eyewitness, a jokester, a worried neighbor. Mix them; don't use all of those every time.
Existing accounts you may reuse when they fit (keep their names and handles exactly):
{accounts}
{heat}
At most one post should be "breaking" news, and only from a news-style outlet, and only if it suits the event.`,

  fans: `A post on the city's social network:
Author: {author} ({followers} followers){kind}
Text: """{text}"""
{photo}

The people commenting, in order:
{commenters}

Write {count} short comments, one from each of these people in that order, in their own voice (how they talk, what they care about, how they type). Each is 2 to 15 words and reacts to this post specifically. No hashtags. At most one emoji each. Do not include their handle.`,

  live: `{author} ({followers} followers) is streaming LIVE on the city's social network right now.
Stream title: "{title}"

Write {count} live chat lines from different viewers: greetings, requests, jokes, reactions to the title, the odd weird remark. Each is 1 to 12 words, chat-style, lowercase is fine. At most one emoji each.`,

  dm: `You are writing a direct message on the city's social network as {persona}.
About {persona}: {personaBio}
They are talking to {other}. About {other}: {otherBio}
How much the city is talking about the supernatural (0 silent to 5 out of control): {heat}

The conversation so far (oldest first):
{history}

Write three different replies {persona} could send next, in their own voice, each a natural next message in this conversation (1 to 3 sentences, texting style). Make them different in tone: for example warm, guarded and pushy. Stay in character; never reveal supernatural secrets unless {persona} would.`,

  deal: `A brand on the city's social network wants to pay {name} (@{handle}) to promote something.
About them: {bio}
Fame: {tier}, {followers} followers. The brand pays {payout}.
Their latest posts:
{recent}

Invent an original brand (never a real one) that would chase this account, what it wants promoted, the first DM it sends (friendly, a little salesy, 1 to 2 sentences) and a catch: a complication that is awkward or dangerous for a vampire, such as daylight, mirrors, cameras, food or drink, a home address, or someone too curious. The catch should fit this character.`,

  exposure: `On the city's social network, a stranger has noticed something odd about {name} (@{handle}).
The slip: {type}. That means: {typeHint}
How much the city is talking about the supernatural (0 silent to 5 out of control): {heat}
Their latest posts:
{recent}

Write the stranger's post about it, mentioning @{handle}. It's an ordinary mortal: curious, joking, creeped out or nosy, never certain of anything supernatural. Tie it to something they actually posted when you can. At most 260 characters. Also invent the stranger's display name and handle.`,

  npc: `A character in the chronicle:
{character}

Decide how this character presents on the city's social network, "Twitter".
- Many Kindred avoid social media entirely (old, paranoid, or careful about the Masquerade); others use a mortal-facing persona. Mortals usually have an account. Decide what fits this character.
- The bio is what strangers see: public-facing, in the character's own voice or their persona's, at most 150 characters. Never reveal supernatural secrets in it.
- The handle is lowercase letters and digits only, at most 20 characters.
- Followers should fit who they are in the city: a nobody has tens or hundreds; a local name has thousands; a club owner, artist or public figure has tens of thousands; only real celebrities have hundreds of thousands.
- "style" says in one sentence how and what they post: how often, photos or words, the mood. "private" is true only for a locked account that approves its followers.
{setup}`,

  history: `{name} (@{handle}) has had an account on the city's social network, "Twitter", for a while.
About them:
{character}
Public bio: {bio}
Followers: {followers}
How they post: {style}
{setup}

Write their {count} most recent posts from before tonight, newest first, spread over the past weeks and months the way this person really posts (some post every night, some once a month).
- Each sounds like them, at most 220 characters. Hashtags and emoji only if they'd use them.
- A post may have a photo: say in a few words what it shows (e.g. "neon sign over a wet parking lot"); leave "photo" empty for a text-only post. Use photos as often as this person would.
- A post may instead be a short video (a reel): describe it in "video" the same way and leave "photo" empty. Only if this person would post videos.
- Never reveal anything supernatural. Kindred keep their mortal-facing mask: no daylight photos, no mirrors, nothing that would give them away.
- "daysAgo" is how many days before tonight it was posted (1 or more), growing down the list.
- "comments" holds up to 4 short replies left on it, each with the "handle" of who wrote it. When the setup names people (fans, stalkers, trolls, haters, friends), put their replies under the tweets they would answer, in their own voice, with their exact handle. Leave "handle" empty for a stranger.
- A tweet the setup asks for keeps its "ref" (T1, T2...). Leave "ref" empty on the others.`,
  setupplan: `The Storyteller wrote a note on how {name}'s account on the city's social network, "Twitter", is set up. Turn it into exact settings, so every detail in it can be carried out. Copy what the note says. Never invent a detail it doesn't give: use null, "" or [] instead.

The note:
"""
{notes}
"""

- handle and bio: only when the note gives them (handle without the @).
- followers and following: numbers, when the note gives them ("about 20K followers" is 20000). private and verified: true or false, only when the note says.
- historyCount: how many past tweets the note asks for, when it says.
- replies, likes and retweets: how many people usually reply to, like or retweet one of their tweets, as {"min":..,"max":..}, when the note says ("30 to 50 replies" is min 30 max 50; "around 200 likes" is min 160 max 240; "one or two replies" is min 1 max 2). Only an account-wide usual figure goes here: numbers the note gives for one particular tweet (a pinned or viral one) go on that tweet under "tweets", never here.
- kinds: when the note gives different usual numbers for different kinds of post ("jokes 15-90 likes, fire 2000-8000"), one entry per kind: {"label": the note's words for the kind, "likes": {"min","max"}, "retweets": {"min","max"} or null, "replies": {"min","max"} or null}. Otherwise [].
- people: every specific person the note names or describes who follows, replies to, stalks, trolls, hates, fans over, flirts with or argues with them. For each: name; handle (invent a fitting one only when the note gives none); role (fan, stalker, troll, hater, friend, rival, ex, follower, bot or other); how (what they do, in the note's words); share (how many of their tweets this person replies under, 0 to 1: "every tweet" is 1, "most" 0.7, "often" 0.6, "sometimes" 0.3, "once" 0); lines (4 short sample replies in this person's voice; the note's own words first when it quotes them).
- tweets: every specific tweet the note asks for. "text" is the exact words when the note quotes them, otherwise "" with "about" saying what it is about. Give photo, video, location, daysAgo and pinned only when the note says. Give its own likes, retweets, replies and views only when the note gives numbers for that tweet. "comments" are the replies the note wants under that tweet: {"handle": the person's handle (one of the people above when it's them), "text": their exact words, or "" when the note doesn't give them}.
- rest: anything else in the note about how they post (tone, topics, times, rules), in the note's words.`,

  react: `{name} (@{handle}) is a character in the chronicle with an account on the city's social network, "Twitter".
About them:
{character}
Public bio: {bio}
How they post: {style}

{author} posted:
"{post}"

Comments so far:
{thread}

{task}
- Write it as {name} would, in their own voice and with what they know about {author}. It's public: anyone can read it.
- At most 160 characters. Hashtags and emoji only if they'd use them.
- Kindred never say anything supernatural in public. They hint, tease, warn or flirt.`,

  hunter: `A hunter is quietly watching {target} on the city's social network, "Twitter", through a harmless-looking account: {persona} ({bio}).
{target} often posts from: {place}
Their latest posts:
{recent}

Write the hunter's next move, stage "{stage}":
- coincidence: a post on their own account that mentions being at {place} or seeing someone there, innocent to anyone else but unsettling to {target}. Don't @mention them.
- contact: a reply to {target} that starts with their @handle: friendly on the surface, but it shows the hunter has noticed something (their hours, their places, that they never change).
At most 200 characters. Sound like an ordinary local, never like a hunter. Never name vampires.`,

  cityfeed: `Write {count} posts for the city's social network, "Twitter", going up {when}. They fill the timeline the way the feed of a big crime-sandbox game's city does: a satirical, sun-bleached, neon-lit {city} full of ordinary people, outlets and brands living their own lives.
Use only these accounts, each in its own voice (copy the handle exactly). Spread the posts over many different accounts; no account more than twice:
{accounts}
{heat}
{theme}
- Mostly everyday city life: traffic, heat, food, money, work, tourists, gossip, hobbies, ads, petty drama, dumb jokes. Funny and specific beats generic.
- Only now and then (one post in eight, more if the heat is high) something brushes against what the city can't explain: a pale stranger, a collapse outside a club, someone who never ages. Never confirm anything supernatural.
- About half the posts have a photo: say in a few words what it shows (e.g. "tacos on a car hood under a street light"); leave "photo" empty for text only.
- "location" is a real neighbourhood or road, or an invented venue, or empty.
- Each post at most 240 characters. Hashtags and emoji only when that account would use them.`,

  castimage: `Look at the attached picture of a person (or character). Invent who they are on {city}'s social network, "Twitter", from what the picture shows: their look, style, setting and mood.
{notes}
Pick the kind of account that fits best (copy the id exactly):
{voices}
- An ordinary mortal resident unless the notes say otherwise. If the notes name a character, keep that name and what the notes say about them.
- The handle is lowercase letters and digits only, at most 20 characters. The bio is public, at most 140 characters, in their own voice.
- "personality" says in two or three sentences how they post: tone, topics, habits, what they care about. It steers every post they write later.
- "followers" fits who they are: a nobody has hundreds, a local name thousands, a club face or influencer tens of thousands.
- "looks" describes the picture in one sentence, so later posts can mention their style.
- Write their {count} first posts in that voice; about half have a photo described in a few words.`,

  xrewrite: `The Storyteller picked a real post from X to bring into {city}'s in-world social network, "Twitter". Rewrite it as a post by one of these accounts, in that account's own voice (copy the handle exactly):
{accounts}

The real post:
{original}
{note}
- Keep what it is about, its mood and its joke or point, so it still fits the photo if there is one. It happens in {city}, tonight.
- Swap real people's names and real brands for invented ones; famous public places and neighbourhoods can stay.
- Nothing supernatural unless the original already hints at something strange.
- At most 240 characters. Hashtags and emoji only when that account would use them.
- "location" is a real neighbourhood or road, an invented venue, or empty.`,

  xshot: `This picture is a screenshot of one post on a social network (X/Twitter, Instagram, Threads, TikTok, Reddit or similar). Read it exactly.
- "name" is the author's display name and "handle" their @handle without the @ (empty if not shown).
- "text" is the post's words exactly as written, without the author line, buttons, counts or the app's own words.
- "likes" is the like/heart count as a whole number (12.4K = 12400), or null.
- "photo" is where the post's own photo or video frame sits in the screenshot, as fractions of the screenshot's width and height (x and y of the top-left corner, then width and height, 0 to 1), or null when there is none. Not the profile picture.
- "avatar" is where the author's round profile picture sits, the same way, or null.`,

  memory: `Below is what has been happening on the city's social network ("Twitter") in this chronicle.

{digest}

Summarize it for the Storyteller's reference in at most 220 words: the stories the city is talking about, which characters and accounts are famous or rising, and anything that brushes against the Masquerade. Plain prose and short bullet points, no preamble.`
}

/** The reply shape Nightfeed reads back. Always added after the prompt; not editable. */
export const FORMATS = {
  voice: '',
  city: 'Reply with JSON only, in this shape:\n{"posts":[{"name":"Display Name","handle":"handlewithoutat","text":"the post","breaking":false}]}',
  fans: 'Reply with JSON only: {"comments":["...","..."]}',
  live: 'Reply with JSON only: {"comments":["...","..."]}',
  dm: 'Reply with JSON only: {"replies":["...","...","..."]}',
  deal: 'Reply with JSON only: {"brand":"Brand Name","product":"what they want promoted, a short phrase","pitch":"the first DM","catch":"the complication, one or two sentences"}',
  exposure: 'Reply with JSON only: {"name":"Display Name","handle":"handlewithoutat","text":"the post"}',
  npc: 'Reply with JSON only: {"hasAccount":true,"handle":"...","bio":"...","followers":1234,"private":false,"style":"..."}',
  history: 'Reply with JSON only: {"posts":[{"ref":"","kind":"","text":"...","photo":"","video":"","location":"","daysAgo":2,"comments":[{"handle":"","text":"..."}]}]}',
  setupplan: 'Reply with JSON only: {"handle":"","bio":"","followers":null,"following":null,"private":null,"verified":null,"historyCount":null,"replies":null,"likes":null,"retweets":null,"kinds":[{"label":"","likes":{"min":0,"max":0},"retweets":null,"replies":null}],"people":[{"name":"","handle":"","role":"fan","how":"","share":0.5,"lines":["..."]}],"tweets":[{"text":"","about":"","photo":"","video":"","location":"","daysAgo":null,"pinned":false,"likes":null,"retweets":null,"replies":null,"views":null,"comments":[{"handle":"","text":""}]}],"rest":""}',
  react: 'Reply with JSON only: {"text":"..."}',
  hunter: 'Reply with JSON only: {"text":"..."}',
  cityfeed: 'Reply with JSON only: {"posts":[{"handle":"handlewithoutat","text":"the post","photo":"","location":""}]}',
  castimage: 'Reply with JSON only: {"name":"Display Name","handle":"handlewithoutat","voice":"one of the ids","bio":"...","personality":"...","looks":"...","followers":1234,"posts":[{"text":"...","photo":"","location":""}]}',
  xrewrite: 'Reply with JSON only: {"handle":"handlewithoutat","text":"the post","location":""}',
  xshot: 'Reply with JSON only: {"name":"","handle":"","verified":false,"text":"","likes":null,"photo":{"x":0,"y":0,"w":1,"h":0.5},"avatar":{"x":0,"y":0,"w":0.1,"h":0.05}}',
  memory: ''
}

/**
 * Whether a job sends the Forge's Chronicle Memory (what has happened in the
 * chronicle) along with the prompt, unless the GM changed it. Fan comments
 * and live chat run constantly, so they stay small by default.
 */
export const MEMORY_DEFAULTS = {
  voice: false,
  city: true,
  fans: false,
  live: false,
  dm: true,
  deal: true,
  exposure: true,
  npc: true,
  history: true,
  setupplan: false,
  react: false,
  hunter: true,
  cityfeed: true,
  castimage: false,
  xrewrite: false,
  xshot: false,
  memory: false
}

/** Whether this job sends the Chronicle Memory: the GM's choice, else the default. */
export function usesMemory (id, choices = {}) {
  return typeof choices?.[id] === 'boolean' ? choices[id] : !!MEMORY_DEFAULTS[id]
}

/** Example values for the editor's preview and "Try it". */
export const SAMPLES = {
  voice: {},
  city: {
    event: 'A fire broke out at an abandoned warehouse by the river around 2 AM. Witnesses say they saw someone walk out of the flames.',
    count: 4,
    accounts: '- Riverside Wire (@riversidewire)\n- Night Owl (@nightowl702)',
    heat: 'How much the city is already talking about the supernatural (0 silent to 5 out of control): 2 (Whispers). Match the tone to that.'
  },
  fans: { author: 'Mara Vex', followers: '12.4K', kind: '', text: 'rooftop season is back 🖤 who is coming out tonight', photo: '(It includes a photo.)', count: 4, commenters: '1. @shelby.xo (shelby): nightlife regular from Paradise. Bio: "guest list queen". types in lowercase\n2. @debbiewashington (Debbie Washington): church regular from Henderson. Bio: "proud grandparent 💕 choir every sunday"\n3. @kyle.food.diary (Kyle): foodie from Spring Valley. Bio: "hole-in-the-wall hunter"\n4. @frag_tyler (Tyler Brooks): gamer from Whitney. Bio: "gg no re". often adds 💀' },
  live: { author: 'Mara Vex', followers: '12.4K', title: 'late night drive, ask me anything', count: 6 },
  dm: {
    persona: 'Detective R. Calloway',
    personaBio: 'Homicide. Off duty, mostly.',
    other: 'Mara Vex (@maravex)',
    otherBio: 'nights only. dms open for collabs',
    history: 'Detective R. Calloway: Saw your post from the warehouse district last night. You were there around 2?\nMara Vex: lol who is this',
    heat: '2 (Whispers)'
  },
  deal: { name: 'Mara Vex', handle: 'maravex', bio: 'nights only. dms open for collabs', tier: 'Rising', followers: '12.4K', recent: '- "rooftop season is back 🖤"\n- "the city looks better at 4 AM"', payout: '$1,200' },
  exposure: {
    handle: 'maravex',
    name: 'Mara Vex',
    type: 'not aging',
    typeHint: 'someone found an old photo where they look exactly the same',
    recent: '- "rooftop season is back 🖤"\n- "the city looks better at 4 AM"',
    heat: '2 (Whispers)'
  },
  npc: { character: 'name: Ines Okafor\ntype: mortal\nconcept: club promoter\npersonality: loud, generous, always on her phone', setup: 'How the Storyteller wants this account set up (follow it): a busy promoter account, about 20K followers, posts every night from the clubs.' },
  history: {
    name: 'Ines Okafor',
    handle: 'inesafterdark',
    bio: 'promoter · guest list in bio · see you at 1am',
    followers: '18.2K',
    style: 'posts every night, mostly blurry club photos and lineup announcements',
    setup: '',
    character: 'type: mortal\nconcept: club promoter\npersonality: loud, generous, always on her phone',
    count: 6
  },
  setupplan: {
    name: 'Ines Okafor',
    notes: 'Busy promoter account, about 20K followers, follows ~900. Pinned tweet: "guest list closes at midnight. no exceptions". A stalker, @desertrose92, replies to almost every tweet with creepy compliments. Her ex Marco (@marcolv) leaves passive-aggressive replies sometimes. 30-50 people reply to each tweet.'
  },
  react: {
    name: 'Ines Okafor',
    handle: 'inesafterdark',
    bio: 'promoter · guest list in bio · see you at 1am',
    style: 'posts every night, mostly blurry club photos',
    character: 'type: mortal\nconcept: club promoter\npersonality: loud, generous, always on her phone',
    author: 'Mara Vex (@maravex)',
    post: 'rooftop season is back 🖤 who is coming out tonight',
    thread: '@nightowl702: me!!',
    task: 'Write the comment Ines leaves on this post.'
  },
  hunter: {
    persona: 'Dale R. (@desertdad_photo42)',
    bio: 'just a guy with a camera',
    target: 'Mara Vex (@maravex)',
    place: 'Fremont Street',
    recent: '- "rooftop season is back 🖤"\n- "the city looks better at 4 AM"',
    stage: 'coincidence'
  },
  cityfeed: {
    count: 6,
    accounts: '- Neon Valley News @neonvalleynews (Local news) — Las Vegas news, weather and traffic.\n- Buffet Brandon @buffetbrandon (Foodie) — eating every 24hr spot in Vegas\n- Truth Under Neon @truthunderneon (Conspiracy guy) — They don\'t want you to see this.',
    heat: 'How much the city is talking about the supernatural (0 silent to 5 out of control): 2, Chatter.',
    theme: 'Note from the Storyteller for this batch: a heat wave and a big boxing match this weekend.',
    when: 'over the next 24 hours'
  },
  castimage: { notes: 'Notes from the Storyteller: a bartender at a Fremont dive, sarcastic, knows everyone.', voices: '- foodie: Foodie\n- dj: DJ / musician\n- custom: Your own', count: 3 },
  xrewrite: {
    original: 'Jess (@jessinvegas): the line at the 3am taco truck on Fremont is longer than the line for the club. priorities\n(It has a photo, which will be kept.)',
    accounts: '- Buffet Brandon @buffetbrandon (Foodie) — eating every 24hr spot in Vegas',
    note: ''
  },
  xshot: {},
  memory: { digest: 'Notable posts:\n- Riverside Wire: "Fire at the old warehouse, crews on scene" (2.1K likes)\n- Mara Vex: "rooftop season is back" (640 likes)' }
}

/** The prompt text for a job: the GM's version when they wrote one, else the default. */
export function promptText (id, overrides = {}) {
  const custom = typeof overrides?.[id] === 'string' ? overrides[id].trim() : ''
  return custom || DEFAULTS[id] || ''
}

export const isCustom = (id, overrides = {}, memory = null) => (memory && usesMemory(id, memory) !== !!MEMORY_DEFAULTS[id]) || !!(typeof overrides?.[id] === 'string' && overrides[id].trim() && overrides[id].trim() !== DEFAULTS[id]?.trim())

/** Fills {placeholders}. Unknown names are left as written, so a typo shows up in the preview. */
export function fill (text, vars = {}) {
  return String(text ?? '').replace(/\{(\w+)\}/g, (whole, name) => Object.hasOwn(vars, name) ? String(vars[name] ?? '') : whole)
}

/** The full prompt sent to the AI: the (possibly custom) prompt, filled, plus the fixed reply format. */
export function buildPrompt (id, vars = {}, overrides = {}) {
  const body = fill(promptText(id, overrides), { city: 'Las Vegas', ...vars }).replace(/\n{3,}/g, '\n\n').trim()
  const format = FORMATS[id]
  return format ? `${body}\n\n${format}` : body
}

/** The system prompt (the city's voice). */
export const systemPrompt = (overrides = {}, vars = {}) => fill(promptText('voice', overrides), { city: 'Las Vegas', ...vars })

/** Placeholders a prompt uses that this job doesn't know about. */
export function unknownVars (id, text) {
  const known = { city: true, ...(JOBS.find(j => j.id === id)?.vars ?? {}) }
  return [...new Set([...String(text ?? '').matchAll(/\{(\w+)\}/g)].map(m => m[1]))].filter(v => !Object.hasOwn(known, v))
}
