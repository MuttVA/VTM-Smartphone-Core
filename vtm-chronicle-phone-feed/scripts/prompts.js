/**
 * Nightfeed — the AI prompts, and the GM's own versions of them.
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
      count: 'how many comments'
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
      setup: 'how you said their account is set up (empty when you didn\'t say)',
      character: 'the character\'s details from the Forge, one per line',
      count: 'how many posts to write'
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

Write {count} short comments strangers leave on it. Each is 2 to 15 words, a different kind of person, reacting to this post specifically. No hashtags. At most one emoji each.`,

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

Decide how this character presents on the city's social network, "Nightfeed".
- Many Kindred avoid social media entirely (old, paranoid, or careful about the Masquerade); others use a mortal-facing persona. Mortals usually have an account. Decide what fits this character.
- The bio is what strangers see: public-facing, in the character's own voice or their persona's, at most 150 characters. Never reveal supernatural secrets in it.
- The handle is lowercase letters and digits only, at most 20 characters.
- Followers should fit who they are in the city: a nobody has tens or hundreds; a local name has thousands; a club owner, artist or public figure has tens of thousands; only real celebrities have hundreds of thousands.
- "style" says in one sentence how and what they post: how often, photos or words, the mood. "private" is true only for a locked account that approves its followers.
{setup}`,

  history: `{name} (@{handle}) has had an account on the city's social network, "Nightfeed", for a while.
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
- "comments" holds 0 to 2 short comments strangers left on it.`,

  react: `{name} (@{handle}) is a character in the chronicle with an account on the city's social network, "Nightfeed".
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

  hunter: `A hunter is quietly watching {target} on the city's social network, "Nightfeed", through a harmless-looking account: {persona} ({bio}).
{target} often posts from: {place}
Their latest posts:
{recent}

Write the hunter's next move, stage "{stage}":
- coincidence: a post on their own account that mentions being at {place} or seeing someone there, innocent to anyone else but unsettling to {target}. Don't @mention them.
- contact: a reply to {target} that starts with their @handle: friendly on the surface, but it shows the hunter has noticed something (their hours, their places, that they never change).
At most 200 characters. Sound like an ordinary local, never like a hunter. Never name vampires.`,

  memory: `Below is what has been happening on the city's social network ("Nightfeed") in this chronicle.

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
  history: 'Reply with JSON only: {"posts":[{"text":"...","photo":"","video":"","location":"","daysAgo":2,"comments":["..."]}]}',
  react: 'Reply with JSON only: {"text":"..."}',
  hunter: 'Reply with JSON only: {"text":"..."}',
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
  react: false,
  hunter: true,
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
  fans: { author: 'Mara Vex', followers: '12.4K', kind: '', text: 'rooftop season is back 🖤 who is coming out tonight', photo: '(It includes a photo.)', count: 4 },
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
