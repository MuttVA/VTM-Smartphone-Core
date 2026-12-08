/**
 * Nightfeed 0.15 — the city crowd.
 *
 * Before 0.15 every stranger who commented was built on the spot from ~20 x 18
 * handle words and ~30 stock lines, so the same few names kept coming back.
 * Now the city has a standing crowd (400 people by default): each has a
 * handle in one of many styles, a display name, a colour or a face, a bio, a
 * neighbourhood and a persona (tourist, church auntie, sports bro, spam bot…)
 * with its own way of talking and its own topics.
 *
 * The crowd is not stored person by person. It is rebuilt the same way on
 * every client from a seed and a count, plus the GM's changes (removed
 * people, pictures, regulars, edits), so the world setting stays tiny.
 *
 * Pure helpers, no Foundry access: feed.js owns the setting and the posts.
 */

/* ---------------------------------------------------------------- seeded randomness */

export function rng (seed) {
  let a = (Number(seed) >>> 0) || 1
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashString (s) {
  let h = 2166136261
  for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) }
  return h >>> 0
}

const pickR = (r, list) => list[Math.floor(r() * list.length)]
const intR = (r, min, max) => min + Math.floor(r() * (max - min + 1))
const chance = (r, p) => r() < p

/* ---------------------------------------------------------------- names */

const FIRST = [
  // Las Vegas mix: Latino, Black, white, Filipino, Asian, Pacific Islander, Middle Eastern
  'Marisol', 'Diego', 'Yesenia', 'Javier', 'Carlos', 'Lupe', 'Andres', 'Daniela', 'Mateo', 'Ximena', 'Rosa', 'Hector', 'Valeria', 'Iván', 'Camila', 'Luis', 'Paola', 'Rafael', 'Itzel', 'Gabriel',
  'Keisha', 'Darnell', 'Tasha', 'Malik', 'Jalen', 'Imani', 'Andre', 'Shanice', 'Terrence', 'Aaliyah', 'DeShawn', 'Monique', 'Tyrell', 'Kiara', 'Marcus', 'Jasmine', 'Rashad', 'Nia',
  'Tyler', 'Kayla', 'Brandon', 'Ashley', 'Cody', 'Brittany', 'Jake', 'Megan', 'Hunter', 'Kelsey', 'Dustin', 'Amber', 'Travis', 'Courtney', 'Chase', 'Heather', 'Kyle', 'Lindsey', 'Garrett', 'Shelby',
  'Linda', 'Gary', 'Debbie', 'Ron', 'Patty', 'Doug', 'Carol', 'Rick', 'Sharon', 'Frank', 'Barb', 'Walt',
  'Jericho', 'Maricel', 'Rommel', 'Jhoanna', 'Rodel', 'Kristine', 'Arnel', 'Lovely', 'Jun', 'Analyn',
  'Kenji', 'Mei', 'Kevin', 'Jenny', 'Minh', 'Linh', 'Sung', 'Hana', 'Ryan', 'Vivian', 'Raj', 'Priya', 'Arjun', 'Sana',
  'Keoni', 'Leilani', 'Kai', 'Malia', 'Tavita', 'Sione',
  'Omar', 'Layla', 'Sami', 'Nadia', 'Tariq', 'Yasmin',
  'Riley', 'Jordan', 'Avery', 'Quinn', 'Skye', 'Rowan', 'Sage', 'Phoenix', 'River', 'Jules',
  'Olivia', 'Liam', 'Emma', 'Noah', 'Ava', 'Ethan', 'Mia', 'Logan', 'Chloe', 'Mason', 'Zoe', 'Aiden', 'Lily', 'Owen', 'Nora', 'Caleb',
  'Brenda', 'Tony', 'Gina', 'Vince', 'Angela', 'Sal', 'Dolores', 'Eddie', 'Trish', 'Manny'
]
const LAST = [
  'Vega', 'Ramirez', 'Gutierrez', 'Morales', 'Delgado', 'Castillo', 'Navarro', 'Herrera', 'Ortiz', 'Mendoza', 'Flores', 'Reyes', 'Cruz', 'Torres', 'Salazar', 'Ibarra', 'Aguilar', 'Rios', 'Cardenas', 'Luna',
  'Washington', 'Jackson', 'Robinson', 'Coleman', 'Brooks', 'Freeman', 'Hayes', 'Bryant', 'Simmons', 'Banks', 'Gaines', 'Holloway',
  'Miller', 'Anderson', 'Thompson', 'Baker', 'Walsh', 'Kowalski', 'Becker', 'Sullivan', 'Hoffman', 'Parker', 'Reed', 'Carlson', 'Nelson', 'Fischer', 'Dunn', 'Pruitt', 'Haskins', 'Whitaker',
  'Santos', 'Dela Cruz', 'Bautista', 'Villanueva', 'Mercado', 'Aquino', 'Pascual', 'Manalo', 'Ramos', 'Domingo',
  'Nguyen', 'Tran', 'Kim', 'Park', 'Chen', 'Wong', 'Tanaka', 'Sato', 'Lee', 'Huang', 'Patel', 'Shah', 'Singh', 'Kapoor',
  'Kealoha', 'Tuilagi', 'Fonoti', 'Mahoe',
  'Haddad', 'Nasser', 'Khoury', 'Saleh',
  'Romano', 'DeLuca', 'Russo', 'Moretti', 'Esposito', 'Caruso', 'Greco',
  'Murphy', 'Kelly', 'Doyle', 'Brennan', 'Quinlan', 'Novak', 'Petrov', 'Ivanova', 'Kovac'
]
const NICK = [
  'bigmike', 'lilj', 'mamabear', 'tio', 'primo', 'chula', 'flaca', 'gordo', 'boss', 'sunny', 'peaches', 'smokey', 'buddy', 'chief', 'doc', 'kiddo', 'shorty', 'tank', 'bebe', 'nene',
  'coco', 'mochi', 'boba', 'pancake', 'nugget', 'biscuit', 'pickles', 'taco', 'waffles', 'beans'
]
const WORD_A = ['night', 'moon', 'neon', 'velvet', 'salt', 'coral', 'mango', 'static', 'glass', 'ember', 'echo', 'lux', 'nova', 'palm', 'tide', 'violet', 'riot', 'honey', 'silk', 'ghost',
  'desert', 'cactus', 'dusty', 'sunset', 'chrome', 'lucky', 'jackpot', 'mojave', 'sage', 'canyon', 'dice', 'cherry', 'blue', 'paper', 'cosmic', 'retro', 'sleepy', 'grumpy', 'tiny', 'wild']
const WORD_B = ['owl', 'kid', 'girl', 'boy', 'wave', 'drift', 'babe', 'heart', 'rider', 'queen', 'cat', 'fox', 'lover', 'club', 'vibes', 'diary', 'baby', 'era',
  'coyote', 'lizard', 'hawk', 'roller', 'dealer', 'tourist', 'local', 'goblin', 'gremlin', 'witch', 'cowboy', 'angel', 'bandit', 'raccoon', 'possum', 'bean', 'muffin', 'wizard']
const GAMER = ['frag', 'noob', 'sniper', 'pixel', 'lag', 'clutch', 'tryhard', 'respawn', 'glitch', 'headshot', 'turbo', 'combo', 'boss', 'loot', 'crit', 'aggro', 'nerf', 'speedrun']
const AREAS = ['Henderson', 'Summerlin', 'North Las Vegas', 'Spring Valley', 'Paradise', 'Enterprise', 'the east side', 'downtown', 'Chinatown', 'Boulder City', 'Whitney', 'Sunrise Manor', 'Centennial Hills', 'Green Valley', 'the Arts District', 'Mountain\'s Edge', 'Aliante', 'Silverado Ranch']
const HOMETOWNS = ['Ohio', 'Phoenix', 'LA', 'San Diego', 'Chicago', 'Dallas', 'Boise', 'Salt Lake', 'Seattle', 'Denver', 'Houston', 'Toronto', 'Manila', 'the UK', 'Jersey', 'Atlanta', 'Minneapolis', 'Fresno']
const BIZ_A = ['Desert Bloom', 'Lucky Seven', 'Sun Valley', 'Neon Palm', 'Silver Sage', 'Golden Mesa', 'Red Rock', 'Sin City', 'High Roller', 'Midnight', 'Oasis', 'Copper Canyon', 'Jackpot', 'Starlight']
const BIZ_B = ['Nails', 'Smoke Shop', 'Tattoo', 'Auto Detail', 'Taqueria', 'Barbershop', 'Bail Bonds', 'Realty', 'Pawn', 'Vape', 'Lash Studio', 'Tire & Brake', 'Boba', 'Pizza', 'Notary', 'Pool Service', 'Locksmith', 'Fitness']

/* ---------------------------------------------------------------- topics a post can be about */

export const TOPICS = {
  food: /\b(food|eat|ate|eating|taco|tacos|burger|pizza|brunch|dinner|lunch|breakfast|buffet|dumpling|ramen|sushi|bbq|wings|fries|dessert|coffee|boba|menu|chef|restaurant|hungry|snack|chicken)\b/i,
  drinks: /\b(drink|drinks|cocktail|bar|shots?|beer|wine|tequila|martini|happy hour|bottle service|hangover|tipsy|drunk)\b/i,
  night: /\b(club|clubs|party|dj|tonight|vip|rooftop|lounge|dance|dancing|afterparty|after party|line|bouncer|guest ?list|nightlife|late)\b/i,
  casino: /\b(casino|slots?|poker|blackjack|craps|roulette|jackpot|dealer|table|chips|comp|comps|sportsbook|bet|betting|odds|won|lost|strip)\b/i,
  cars: /\b(car|cars|race|racing|drift|engine|turbo|ride|whip|truck|lowrider|meet|exhaust|speed|freeway|traffic|crash)\b/i,
  sports: /\b(game|games|team|knights|win|wins|score|fight|ufc|boxing|playoffs?|season|coach|stadium|arena|ball|hockey|football|basketball)\b/i,
  crime: /\b(police|cops?|shooting|shot|arrest|arrested|crime|robbery|stolen|missing|body|found dead|investigation|suspect|sirens?|helicopter|metro)\b/i,
  news: /\b(breaking|report|reports|update|officials|council|mayor|closed|closure|evacuat\w*|fire|power outage|outage|weather|warning|alert)\b/i,
  music: /\b(song|songs|album|show|concert|band|set|tour|mixtape|track|singer|rapper|residency|music|vinyl|karaoke)\b/i,
  heat: /\b(heat|hot|degrees|desert|sun|monsoon|storm|dust|wind|humid|ac\b|air ?conditioning|pool)\b/i,
  faith: /\b(church|pray|prayer|blessed|chapel|wedding|married|god|lord|sunday|amen|faith)\b/i,
  look: /\b(outfit|fit|dress|makeup|hair|nails|lashes|selfie|look|looking|wearing|style|drip|mirror)\b/i,
  spooky: /\b(blood|vampire|creepy|weird|strange|ghost|haunted|pale|fangs?|bite|bitten|cult|missing|eyes|shadow|dark)\b/i,
  money: /\b(rent|money|broke|paycheck|bills?|tips|cash|price|prices|expensive|cheap|deal|sale|job|hiring|work|shift)\b/i,
  pets: /\b(dog|dogs|cat|cats|puppy|kitten|pet|pets|adopt|rescue)\b/i
}

export function topicsOf (text) {
  const t = String(text ?? '')
  return Object.keys(TOPICS).filter(id => TOPICS[id].test(t))
}

/* ---------------------------------------------------------------- personas */

/**
 * Each persona: weight in a new crowd, topics it shows up for, how it names
 * itself, how it types, its bios, its own posts (for its profile), its general
 * comments, and comments for a topic.
 */
export const PERSONAS = {
  local: {
    label: 'Born-and-raised local', weight: 14, topics: ['casino', 'heat', 'news', 'money', 'food'], handles: ['dotted', 'first702', 'firstLastNum', 'nick702', 'words'],
    bios: ['born and raised in {area}. no i don\'t live in a casino', 'native. {area}. 702 forever', 'locals only energy 🌵', '{area} since day one', 'the strip is for tourists'],
    posts: ['ok who else is up because this heat is not letting anyone sleep', 'locals know the best food is in a strip mall', 'the 15 at rush hour is a personality test', 'tourists walking 4 abreast on the strip should be a crime'],
    lines: ['this is so vegas lmao', 'only in this city', 'tourists will never understand', 'been here 30 yrs and still', 'lol classic', 'not surprised at all', 'yep that tracks', 'i drive past there every day', 'this town man', 'the locals know', 'tell me you live here without telling me'],
    topic: {
      heat: ['it\'s 112 and they want us to be normal', 'my steering wheel is a weapon right now', 'dry heat my ass'],
      casino: ['locals don\'t gamble on the strip lol', 'the house always wins baby', 'go off strip, better odds'],
      news: ['again??', 'that\'s right by my house', 'the news never covers the full story here'],
      money: ['rent in {area} is insane now', 'paychecks here don\'t match the prices anymore']
    }
  },
  tourist: {
    label: 'Tourist', weight: 8, topics: ['casino', 'night', 'drinks', 'food', 'heat'], handles: ['firstLastNum', 'travel', 'dotted', 'words'],
    bios: ['{hometown} ✈️ vegas', 'here for a bachelorette, send help', 'wanderlust 🌍 {hometown}', 'living my best life (until monday)', 'what happens in vegas goes on my story'],
    posts: ['first time in vegas and i already lost $200 and my dignity', 'bachelorette weekend day 2: nobody has slept', 'why is everything here so loud and why do i love it', 'flight home is tomorrow and i am not ready'],
    lines: ['omg adding this to my list!!', 'we\'re here this weekend, where is this??', 'ok vegas you win', 'first time here and wow', 'is this on the strip?', 'saving this for our trip', 'we need to go back already', 'this city is unreal', 'never want to leave', 'how far is this from the bellagio-type places lol'],
    topic: {
      casino: ['i lost $80 in like 6 minutes 😭', 'is the minimum really $25 at night??', 'won $40 and we celebrated like it was a million'],
      heat: ['how do people LIVE here in this heat', 'my sunscreen gave up'],
      night: ['what time does this get busy?', 'is there a dress code??'],
      food: ['is it worth the line??', 'adding to our food list rn']
    }
  },
  auntie: {
    label: 'Church regular', weight: 5, topics: ['faith', 'crime', 'news', 'pets', 'food'], handles: ['fullName', 'blessed', 'dotted'],
    bios: ['parent, grandparent. blessed beyond measure 🙏', 'Jesus first. family second. {area}', 'retired teacher. love my grandbabies', 'proud grandparent 💕 choir every sunday'],
    posts: ['Praying for everyone in this city tonight. God is good 🙏', 'Sunday dinner with the whole family. Blessed!!', 'Somebody please tell me how to turn off the caps lock on this phone', 'Be kind to your waitress. She is somebody\'s baby.'],
    lines: ['Praying for everyone 🙏', 'Lord have mercy', 'Be careful out there babies', 'This is beautiful!! God is good', 'Who is this??', 'Mm mm mm', 'So proud!!', 'Bless your heart', 'Please be safe', 'This city needs Jesus', 'Amen 🙏🙏'],
    topic: {
      crime: ['Lord protect our city 🙏', 'Lock your doors everyone!!', 'This is why I don\'t go out after dark'],
      night: ['Why are you out so late baby?', 'Nothing good happens after midnight'],
      look: ['You look beautiful sweetheart', 'Is that appropriate for church?? lol']
    }
  },
  sportsbro: {
    label: 'Sports bro', weight: 6, topics: ['sports', 'casino', 'drinks', 'cars'], handles: ['sporty', 'firstLastNum', 'nick702'],
    bios: ['knights in 6. golden knights season ticket holder', 'parlays and protein', 'if you don\'t bet the over what are we doing', 'gym. game. grill.'],
    posts: ['who else hit the over last night', 'my parlay died on the last leg AGAIN', 'game day. not answering texts.', 'sportsbook was electric tonight'],
    lines: ['let\'s gooo', 'W', 'absolute dog', 'sheesh', 'that\'s a dub', 'bro what', 'goated', 'no shot', 'easy money', 'locked in', 'the boys would love this'],
    topic: {
      sports: ['refs were cooked tonight', 'this team is BUILT different', 'season over if they lose this'],
      casino: ['parlay szn', 'hammer the over', 'sportsbook is calling my name'],
      drinks: ['round on me boys', 'we were absolutely sending it']
    }
  },
  gamer: {
    label: 'Gamer', weight: 5, topics: ['night', 'music', 'spooky'], handles: ['gamer', 'words'],
    bios: ['streamer (12 viewers, all legends)', 'touch grass? never heard of her', 'gg no re', 'night shift = gaming shift'],
    posts: ['3am and still on the grind', 'lost a ranked match because my cat stepped on the keyboard', 'anyone in vegas want to run duos', 'just saw a guy downtown dressed like a final boss'],
    lines: ['this is a side quest', 'main character dlc', 'npc behavior', 'lore drop', 'unlocked new area', 'speedrun any%', 'actual boss fight', 'the graphics on this city are insane', 'gg', 'respawn point'],
    topic: {
      spooky: ['this is literally a horror game opening', 'i would not go in there without a save point', 'jumpscare incoming'],
      night: ['night level unlocked', 'enemies spawn after midnight']
    }
  },
  foodie: {
    label: 'Foodie', weight: 6, topics: ['food', 'drinks'], handles: ['eats', 'dotted', 'words'],
    bios: ['eating my way through {area} 🍜', 'will drive 40 min for good birria', 'food reviews no one asked for', 'hole-in-the-wall hunter'],
    posts: ['found a strip mall taco spot in {area} that might be the best in the city', 'ranking every late night menu in town, part 7', 'buffets are overrated, fight me', 'dumplings at 2am is self care'],
    lines: ['where is this??', 'name of the place pls', 'need to try this', 'is it worth the hype?', 'adding to my list', 'that looks unreal', 'my mouth is watering', 'ok now i\'m hungry'],
    topic: {
      food: ['the sauce situation looks elite', 'how much was it tho', 'the late night menu there hits different', 'their other location is better tbh'],
      drinks: ['what\'s in that??', 'that looks dangerous in a good way']
    }
  },
  clubkid: {
    label: 'Nightlife regular', weight: 6, topics: ['night', 'drinks', 'music', 'look'], handles: ['its', 'words', 'x'],
    bios: ['sleep is for daytime people 🖤', 'guest list queen', 'dancing til the lights come on', 'bottle girl by night, mess by day'],
    posts: ['who\'s out tonight', 'that afterparty was a fever dream', 'the line was 2 hours and worth every minute', 'i need a nap that lasts a week'],
    lines: ['who was there??', 'i was there!!', 'need this energy', 'tonight??', 'pull up', 'the vibes are unreal', 'that set went crazy', 'saw you there!!', 'say less', 'we outside', 'iconic'],
    topic: {
      night: ['line was insane tho', 'the dj tonight was unreal', 'afterparty where'],
      look: ['the fit!!', 'who are you wearing', 'ok serve'],
      music: ['this song lives in my head now']
    }
  },
  worker: {
    label: 'Casino or hotel worker', weight: 7, topics: ['casino', 'money', 'night', 'drinks'], handles: ['dotted', 'firstLastNum', 'nick702'],
    bios: ['dealer. don\'t tip me in chips, tip me in cash', 'graveyard shift survivor', 'housekeeping. i\'ve seen things.', 'bartender on the strip. yes we notice the bad tippers', 'valet, {area}'],
    posts: ['graveyard shift again. pray for me', 'a guy tipped me in expired comps today', 'tourists please stop putting your drink on my table', 'housekeeping horror stories thread, go'],
    lines: ['the stories i could tell', 'i work there lol', 'i was working that night!!', 'please tip your bartender', 'coming off a double, this is too real', 'management would never', 'we see everything', 'not my shift thank god'],
    topic: {
      casino: ['as a dealer this is so real', 'the pit boss would lose his mind', 'the cameras saw all of that btw'],
      money: ['tips have been dead lately', 'they raised the parking fee for employees too'],
      drinks: ['and then they wonder why we cut them off']
    }
  },
  nurse: {
    label: 'Night-shift nurse', weight: 3, topics: ['crime', 'news', 'heat', 'spooky'], handles: ['dotted', 'rn', 'firstLastNum'],
    bios: ['ER nurse. nights. coffee is a food group', 'RN 🩺 {area}', 'night shift, ask me about the full moon'],
    posts: ['full moon tonight. the ER already knows', 'please drink water in this heat, signed every ER nurse in town', 'just got off a 14 hour shift, goodnight world (it\'s 9am)'],
    lines: ['ER is gonna be busy tonight', 'please be safe out there', 'we see the aftermath of this lol', 'full moon energy', 'as a nurse i am begging you', 'drink water!!'],
    topic: {
      crime: ['we got a few of these tonight', 'please stop doing this, the ER is full'],
      spooky: ['weirdest shift of my life was a lot like this', 'we had a patient like this and nobody talks about it'],
      heat: ['heat stroke is real, hydrate']
    }
  },
  student: {
    label: 'College student', weight: 6, topics: ['night', 'money', 'food', 'music'], handles: ['words', 'its', 'x', 'firstLastNum'],
    bios: ['class of 2026 (hopefully)', 'majoring in hospitality and bad decisions', 'broke but happy', 'study? never heard of her'],
    posts: ['finals week and i\'m on the strip, great planning', 'ramen for the 5th night in a row', 'professor said the exam is "easy", sure jan', 'why is textbook more than my rent'],
    lines: ['no bc same', 'this is so real', 'i\'m crying', 'not me doing this tonight', 'i can\'t afford this but i\'m going', 'lowkey obsessed', 'highkey need this', 'ok but why is this me', 'deceased 💀'],
    topic: {
      money: ['college students cannot afford this city', 'me with $12 in my account'],
      night: ['skipping my 8am for this'],
      food: ['student discount??']
    }
  },
  parent: {
    label: 'Busy parent', weight: 5, topics: ['news', 'crime', 'heat', 'money', 'pets', 'food'], handles: ['mom', 'fullName', 'dotted'],
    bios: ['parent of 3. surviving on iced coffee', 'soccer practice and juice boxes', '{area} parent. pta. send wine', 'raising tiny humans in the desert'],
    posts: ['is it normal for school pickup to be this chaotic', 'kids are finally asleep. what is a hobby', 'which splash pad in {area} is open in this heat', 'my toddler just called the strip "the shiny"'],
    lines: ['not with my kids around', 'this is why i never go out lol', 'is this kid friendly?', 'my teenager would love this', 'stay safe everyone 🙏', 'remember when we could go out? me neither', 'parent brain says yes'],
    topic: {
      crime: ['this is so close to the school', 'keeping my kids inside tonight'],
      heat: ['kids can\'t even play outside', 'splash pad or nothing'],
      night: ['what is sleep tho']
    }
  },
  conspiracy: {
    label: 'Conspiracy guy', weight: 3, topics: ['crime', 'news', 'spooky'], handles: ['truth', 'words'],
    bios: ['question everything. the casinos know.', 'they don\'t want you to know', 'do your own research', 'awake 👁️'],
    posts: ['why are there so many tunnels under this city. ask yourself.', 'notice how the news never says WHO', 'the lights on the strip are not for tourists'],
    lines: ['they don\'t want you to know', 'notice how nobody is talking about this', 'wake up people', 'this is all connected', 'follow the money', 'deleted in 3 2 1', 'and they call me crazy', 'look at the eyes', 'nobody asks WHY'],
    topic: {
      crime: ['notice the cops never say who', 'third one this month, coincidence?'],
      spooky: ['i\'ve been saying this for YEARS', 'the night people. i\'ve told you about them.'],
      news: ['the official story is a lie']
    }
  },
  troll: {
    label: 'Troll', weight: 3, topics: ['look', 'music', 'sports'], handles: ['words', 'gamer', 'x'],
    bios: ['just here for the comments', 'i say what everyone thinks', 'ratio enjoyer'],
    posts: ['ratio + you fell off + the strip is mid', 'imagine posting this unironically'],
    lines: ['who asked', 'ratio', 'mid', 'L', 'cringe', 'this aged badly already', 'nobody cares lol', 'ok and?', 'touch grass', 'you thought'],
    topic: {
      look: ['the filter is doing a lot', 'brave'],
      music: ['song is mid'],
      sports: ['washed']
    }
  },
  hater: {
    label: 'Grumpy hater', weight: 3, topics: ['money', 'news', 'food', 'casino'], handles: ['fullName', 'firstLastNum'],
    bios: ['complaining is my cardio', 'vegas used to be better', 'been here too long'],
    posts: ['$28 for a burger. this city has lost its mind.', 'vegas was better in the 90s and i will die on this hill', 'resort fees are a scam'],
    lines: ['overpriced', 'not worth it', 'this place used to be good', 'enjoy the resort fee lol', 'hard pass', 'tourist trap', 'the old vegas would never', 'meh'],
    topic: {
      food: ['$30 for that?? no', 'used to be better'],
      money: ['and they wonder why people are leaving'],
      casino: ['the machines are tighter than ever']
    }
  },
  thirsty: {
    label: 'Thirsty replier', weight: 4, topics: ['look', 'night'], handles: ['words', 'x', 'nick702'],
    bios: ['just a simple guy', 'dm me ;)', 'looking for my person', 'gentleman (allegedly)'],
    posts: ['wyd tonight', 'single and ready to mingle (it\'s been 3 years)'],
    lines: ['hey 👀', 'wyd later', 'ok wow', 'dm open?', 'marry me', 'hello??', 'stop 😍', 'i\'m in love', 'need your @ in my life', '😍😍'],
    topic: { look: ['the fit is lethal', 'angel', 'wow just wow'] }
  },
  bot: {
    label: 'Spam bot', weight: 3, topics: [], handles: ['bot'],
    bios: ['💸 crypto mentor 💸 dm for $$$', 'investing changed my life 🚀', 'follow for daily motivation ✨', 'promo? send it to our page'],
    posts: ['I made $4,500 this week from home 💸 DM me to learn how', 'Turn $200 into $2,000 🚀 link in bio', 'Send pic to our page for promo ✨'],
    lines: ['Nice post! DM us for promo ✨', 'send this to our page for a feature 🔥', 'I made $4,500 this week 💸 DM me', 'Great content! Check my bio 🚀', 'collab? 📩', 'follow back? 🙏'],
    topic: {}
  },
  business: {
    label: 'Local small business', weight: 4, topics: ['food', 'look', 'cars', 'money'], handles: ['business'],
    bios: ['family owned in {area} since 2009', 'walk-ins welcome! open late', 'book online, link below', 'proudly local'],
    posts: ['Open late tonight! Come see us 🌵', 'Locals get 10% off all week, just show your ID', 'Thank you {area} for 10 years!!'],
    lines: ['Come see us! 🌵', 'We\'re just around the corner 👋', 'Love to see it! Locals support locals', 'We\'re open late tonight if you need us!', 'This is the {area} energy 💪'],
    topic: {
      look: ['Book with us for your next look 💅'],
      cars: ['We can get that shining like new ✨'],
      food: ['Our kitchen is open till 2!']
    }
  },
  cars: {
    label: 'Car person', weight: 3, topics: ['cars', 'news'], handles: ['cars', 'firstLastNum'],
    bios: ['built not bought', 'car meets every friday', 'turbo everything', 'lowrider club {area}'],
    posts: ['meet in {area} friday, no burnouts or we get shut down again', 'just put new rims on, she\'s finally done (she\'s never done)'],
    lines: ['what\'s under the hood?', 'clean', 'sounds mean', 'whip is hard', 'the meet was crazy', 'bring that to the next meet', 'stock?'],
    topic: { cars: ['the exhaust on that 🔥', 'cops shut down the last meet too', 'what tune is that'] }
  },
  fitness: {
    label: 'Gym rat', weight: 3, topics: ['look', 'heat', 'food'], handles: ['fit', 'dotted'],
    bios: ['5am club 💪', 'coach | {area}', 'discipline > motivation'],
    posts: ['leg day in this heat is a war crime', 'protein pancakes at 4am, we move'],
    lines: ['love this energy', 'discipline 💪', 'no excuses', 'get after it', 'grind never stops', 'proud of you'],
    topic: { food: ['macros on that? 😂'], look: ['the gains are showing'] }
  },
  goth: {
    label: 'Goth kid', weight: 3, topics: ['spooky', 'night', 'music', 'look'], handles: ['goth', 'words'],
    bios: ['born in the wrong century 🦇', 'i only go out after sunset', 'black is a mood', 'tarot readings $10'],
    posts: ['finally cloudy. the sun hates me and i hate it back', 'goth night downtown was perfect'],
    lines: ['this is so dark i love it 🖤', 'vampire behavior', 'the aesthetic', 'take me there', 'sunlight could never', '🦇🖤', 'giving gothic', 'this has to be cursed'],
    topic: { spooky: ['finally someone said it', 'i\'ve seen them too', 'the night knows'], night: ['night creature energy'] }
  },
  musician: {
    label: 'Musician', weight: 3, topics: ['music', 'night'], handles: ['music', 'words'],
    bios: ['beats for sale', 'playing the {area} bar circuit', 'lounge singer, ask me for a song'],
    posts: ['new track out friday, i\'m nervous', 'played to 6 people tonight and they were the best 6 people'],
    lines: ['this would be a hard album cover', 'needs a soundtrack', 'what song is this?', 'vibes for days', 'putting this in my next track'],
    topic: { music: ['the bass on that set was unreal', 'sound guy deserves a raise'] }
  },
  newsjunkie: {
    label: 'News junkie', weight: 4, topics: ['news', 'crime', 'heat'], handles: ['fullName', 'dotted'],
    bios: ['watching the scanner so you don\'t have to', 'local news, all day', 'retweets are not endorsements'],
    posts: ['scanner is going crazy in {area} right now, anyone know what\'s up?', 'traffic alert: avoid the 95 northbound'],
    lines: ['source?', 'anyone have more info?', 'sharing this', 'developing story', 'heard sirens near {area}', 'any update?', 'why is nobody covering this', 'scanner said something about this too'],
    topic: { crime: ['scanner was going crazy around then', 'metro is not saying anything yet'], news: ['update when you can!!'] }
  },
  grandpa: {
    label: 'Wholesome grandparent', weight: 2, topics: ['faith', 'pets', 'food', 'casino'], handles: ['fullName'],
    bios: ['retired. veteran. married 52 years', 'Grandparent to 7. Penny slots on Tuesdays'],
    posts: ['My granddaughter set up this account for me. Hello everyone.', 'Won $14 on the penny slots today. Best day all year.'],
    lines: ['Very nice.', 'Beautiful picture.', 'Good for you kid!', 'How do I share this', 'Be safe out there kids.', 'Wonderful.', 'Back in my day this was all desert.'],
    topic: { casino: ['Penny slots are the way to go.'], food: ['Looks delicious. We should go there.'] }
  },
  photog: {
    label: 'Photographer', weight: 2, topics: ['look', 'night', 'heat'], handles: ['photo', 'dotted'],
    bios: ['shooting {area} after dark 📷', 'film is not dead', 'portraits | events | the occasional chaos'],
    posts: ['golden hour in the desert never misses', 'shot a whole roll downtown last night'],
    lines: ['the lighting!!', 'what lens?', 'gorgeous shot', 'this composition 🔥', 'the colors', 'frame this'],
    topic: { look: ['would love to shoot you sometime'], night: ['the neon is perfect here'] }
  },
  techbro: {
    label: 'Tech bro', weight: 2, topics: ['money', 'casino'], handles: ['tech', 'dotted'],
    bios: ['founder @ stealth startup', 'building in public. vegas for the conferences', 'ai | web | coffee'],
    posts: ['in town for the conference, who wants to talk disruption', 'vegas is just a big ux experiment'],
    lines: ['this is a startup idea', 'scalable', 'the roi on this', 'bullish', 'someone should build an app for this', 'interesting take'],
    topic: { casino: ['the math on these odds is wild'], money: ['just invest it lol'] }
  }
}
export const PERSONA_IDS = Object.keys(PERSONAS)

/* ---------------------------------------------------------------- handles */

const clean = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')
const yy = r => String(chance(r, 0.6) ? intR(r, 70, 99) : intR(r, 0, 9)).padStart(2, '0')

function handleOf (r, style, p) {
  const f = clean(p.first)
  const l = clean(p.last)
  switch (style) {
    case 'dotted': return pickR(r, [`${f}.${l}`, `${f}_${l}`, `${f}.${l[0]}`, `${f}${l}`, `${f[0]}${l}`, `${l}.${f}`])
    case 'first702': return pickR(r, [`${f}702`, `${f}_702`, `${f}lv`, `${f}vegas`, `${f}inlv`])
    case 'firstLastNum': return `${f}${pickR(r, [l, l.slice(0, 4), l[0]])}${pickR(r, [intR(r, 1, 99), yy(r), intR(r, 100, 999), ''])}`
    case 'nick702': return `${pickR(r, NICK)}${pickR(r, ['702', '725', '_lv', '_vegas', intR(r, 1, 99)])}`
    case 'words': return `${pickR(r, WORD_A)}${pickR(r, ['', '_', '.'])}${pickR(r, WORD_B)}${chance(r, 0.4) ? intR(r, 1, 999) : ''}`
    case 'travel': return pickR(r, [`${f}travels`, `${f}.goes.places`, `wanderwith${f}`, `${f}abroad`, `${f}_${clean(pickR(r, HOMETOWNS))}`])
    case 'fullName': return pickR(r, [`${f}${l}`, `${f}.${l}${intR(r, 1, 9)}`, `${f}${l}${yy(r)}`])
    case 'blessed': return pickR(r, [`${f}blessed`, `blessed${f}${intR(r, 1, 99)}`, `${f}prays`, `${f}${l}4jesus`])
    case 'sporty': return pickR(r, [`${f}bets`, `parlay${f}`, `${f}_sports`, `goldenfan${intR(r, 1, 999)}`, `${f}${l[0]}${pickR(r, ['23', '24', '12', '8', '34'])}`, `overunder${f}`])
    case 'gamer': return pickR(r, [`xX${pickR(r, GAMER)}${f}Xx`, `${pickR(r, GAMER)}${pickR(r, WORD_B)}${intR(r, 1, 9999)}`, `${pickR(r, GAMER)}_${f}`, `${f}${pickR(r, ['ttv', 'gg', 'plays'])}`])
    case 'eats': return pickR(r, [`${f}eats`, `${f}eatslv`, `hungry${f}`, `${f}.food.diary`, `eatwith${f}`, `${l}eats`])
    case 'its': return pickR(r, [`its${f}`, `itsreally${f}`, `just${f}`, `${f}xo`, `the${f}${l}`])
    case 'x': return pickR(r, [`x${f}x`, `${f}xx`, `_${f}_`, `${f}__`, `${f}.${pickR(r, ['x', 'xo', 'zz'])}`])
    case 'rn': return pickR(r, [`${f}_rn`, `nurse${f}`, `${f}.rn`, `${f}nightshift`])
    case 'mom': return pickR(r, [`${f}${l}fam`, `${f}and${pickR(r, ['kids', 'twins', 'crew'])}`, `${f}_parenting`, `${clean(pickR(r, AREAS))}parent${intR(r, 1, 99)}`])
    case 'truth': return pickR(r, [`truthseeker${intR(r, 1, 999)}`, `awake${f}`, `wakeup${l}`, `${f}knows`, `redpill${intR(r, 1, 99)}`, `thetruth${yy(r)}`])
    case 'bot': return `${f}${l}${intR(r, 10000000, 99999999)}`
    case 'business': return clean(p.biz)
    case 'cars': return pickR(r, [`${f}builds`, `${f}_${pickR(r, ['boosted', 'lowered', 'stanced'])}`, `${clean(pickR(r, BIZ_A))}garage`, `${f}rides`])
    case 'fit': return pickR(r, [`${f}lifts`, `${f}.fit`, `coach${f}`, `${f}trains`])
    case 'goth': return pickR(r, [`${f}.noir`, `${pickR(r, ['coffin', 'raven', 'crypt', 'bat', 'hex'])}${pickR(r, WORD_B)}`, `${f}666`, `${f}inblack`])
    case 'music': return pickR(r, [`${f}beats`, `${f}music`, `dj${f}`, `${f}${l[0]}sings`])
    case 'photo': return pickR(r, [`${f}shoots`, `${f}.photo`, `${f}${l}photo`, `${f}onfilm`])
    case 'tech': return pickR(r, [`${f}builds`, `${f}${l[0]}.dev`, `${f}_ai`, `${f}vc`])
    default: return `${f}${l}`
  }
}

function displayNameOf (r, persona, p) {
  if (persona === 'business') return p.biz
  if (persona === 'bot') return pickR(r, [`${p.first} ${p.last}`, `${p.first} 💸`, `${p.first} | Crypto`, `${p.first} ✨ Promo`])
  const styles = [
    () => `${p.first} ${p.last}`,
    () => `${p.first} ${p.last[0]}.`,
    () => p.first,
    () => p.first.toLowerCase(),
    () => `${p.first} ${pickR(r, ['🌵', '🖤', '✨', '🎰', '🌙', '💅', '🙏', '🔥', '🍀', '🎲'])}`,
    () => `${p.first} ${p.last}`.toUpperCase(),
    () => `${p.first} (${pickR(r, AREAS)})`
  ]
  const weights = persona === 'auntie' || persona === 'grandpa' || persona === 'newsjunkie' || persona === 'hater' ? [6, 1, 1, 0, 2, 2, 0] : [4, 2, 3, 2, 2, 0, 1]
  let total = weights.reduce((a, b) => a + b, 0)
  let x = r() * total
  for (let i = 0; i < styles.length; i++) { x -= weights[i]; if (x < 0) return styles[i]() }
  return styles[0]()
}

const fill = (text, p) => String(text).replace(/\{area\}/g, p.area).replace(/\{hometown\}/g, p.hometown)

/* ---------------------------------------------------------------- building the crowd */

function weightedPersona (r) {
  const total = PERSONA_IDS.reduce((a, id) => a + PERSONAS[id].weight, 0)
  let x = r() * total
  for (const id of PERSONA_IDS) { x -= PERSONAS[id].weight; if (x < 0) return id }
  return 'local'
}

/** One crowd member, the same every time for this seed and number. */
export function makeMember (seed, n) {
  const r = rng(hashString(`${seed}:${n}`))
  const persona = weightedPersona(r)
  const P = PERSONAS[persona]
  const p = {
    first: pickR(r, FIRST),
    last: pickR(r, LAST),
    area: pickR(r, AREAS),
    hometown: pickR(r, HOMETOWNS),
    biz: `${pickR(r, BIZ_A)} ${pickR(r, BIZ_B)}`
  }
  let handle = handleOf(r, pickR(r, P.handles), p).replace(/[^A-Za-z0-9._]/g, '').slice(0, 24)
  if (handle.length < 3) handle = `${clean(p.first)}${intR(r, 10, 999)}`
  const followers = persona === 'bot' ? intR(r, 0, 40)
    : persona === 'business' ? intR(r, 300, 6000)
      : Math.round(Math.exp(3.5 + r() * 4.2))
  return {
    // The seed is in the id, so a rebuilt crowd never takes over the old crowd's comments.
    id: `${(Number(seed) >>> 0).toString(36)}-${n}`,
    n,
    persona,
    name: displayNameOf(r, persona, p),
    handle,
    area: p.area,
    bio: fill(pickR(r, P.bios), p),
    hue: intR(r, 0, 359),
    followers,
    following: persona === 'bot' ? intR(r, 2000, 7500) : intR(r, 40, 900),
    regular: chance(r, 0.04),
    joined: intR(r, 2009, 2024),
    // How they type: some never capitalise, some never punctuate, some always add an emoji.
    lower: persona !== 'auntie' && persona !== 'grandpa' && persona !== 'business' && chance(r, 0.45),
    bare: chance(r, 0.3),
    habit: chance(r, 0.25) ? pickR(r, ['😭', '💀', '🔥', '😂', '🙏', '👀', '🖤', '✨', '🤣', '😩', '💯', '🌵']) : '',
    posts: [0, 1, 2].map(i => fill(P.posts[(n + i) % P.posts.length], p)).filter((t, i, a) => a.indexOf(t) === i),
    vars: { area: p.area, hometown: p.hometown }
  }
}

/**
 * The whole crowd from the stored state:
 * { seed, count, removed: {id: true}, edits: {id: {name, handle, bio, img, regular, persona}} }.
 * Handles stay unique.
 */
const crowdCache = { key: '', list: [] }
export function buildCrowd (state = {}) {
  const seed = Number(state.seed) || 1
  const count = Math.max(0, Math.min(2000, Number(state.count ?? 400)))
  const removed = state.removed ?? {}
  const edits = state.edits ?? {}
  const key = `${seed}|${count}|${JSON.stringify(removed)}|${JSON.stringify(edits)}`
  if (crowdCache.key === key) return crowdCache.list
  const seen = new Set()
  const list = []
  for (let n = 0; n < count; n++) {
    const m = makeMember(seed, n)
    if (removed[m.id]) continue
    const e = edits[m.id]
    if (e) {
      for (const f of ['name', 'handle', 'bio', 'img', 'imgCredit', 'imgId']) if (typeof e[f] === 'string') m[f] = e[f]
      if (typeof e.regular === 'boolean') m.regular = e.regular
      if (e.persona && PERSONAS[e.persona]) m.persona = e.persona
    }
    let h = m.handle
    for (let i = 2; seen.has(h.toLowerCase()); i++) h = `${m.handle}${i}`
    m.handle = h
    seen.add(h.toLowerCase())
    list.push(m)
  }
  crowdCache.key = key
  crowdCache.list = list
  return list
}

export function initialsOf (name) {
  const words = String(name ?? '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean)
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase()
}

/* ---------------------------------------------------------------- who comments */

/**
 * Picks `count` different crowd members to comment on a post.
 * @param {object[]} crowd - buildCrowd()
 * @param {object} opts
 *   text: the post's text; news: is it a news post; mood: 'thirsty' for a thirstier room;
 *   recent: Map(memberId -> last time they commented); already: Set of ids on this post;
 *   now: ms; random: () => 0..1
 */
export function pickCommenters (crowd, { count = 1, text = '', news = false, mood = '', recent = new Map(), already = new Set(), now = Date.now(), random = Math.random } = {}) {
  if (!crowd.length || count < 1) return []
  const topics = new Set(topicsOf(text))
  if (news) topics.add('news')
  const weights = crowd.map(m => {
    if (already.has(m.id)) return 0
    const P = PERSONAS[m.persona] ?? PERSONAS.local
    let w = 1
    if (P.topics.some(t => topics.has(t))) w *= 4
    if (news && ['newsjunkie', 'local', 'auntie', 'conspiracy', 'parent', 'nurse'].includes(m.persona)) w *= 2
    if (news && ['thirsty', 'bot', 'clubkid'].includes(m.persona)) w *= 0.2
    if (mood === 'thirsty' && m.persona === 'thirsty') w *= 10
    if (mood === 'thirsty' && ['clubkid', 'photog'].includes(m.persona)) w *= 2
    if (m.persona === 'bot') w *= 0.6
    const last = recent.get(m.id)
    if (m.regular) {
      w *= 3
      if (last && now - last < 2 * 3600 * 1000) w *= 0.1
    } else if (last) {
      const age = now - last
      w *= age < 24 * 3600 * 1000 ? 0.03 : age < 72 * 3600 * 1000 ? 0.4 : 1
    } else {
      w *= 1.6 // new faces
    }
    return w
  })
  const chosen = []
  for (let k = 0; k < count; k++) {
    const total = weights.reduce((a, b) => a + b, 0)
    if (total <= 0) break
    let x = random() * total
    let i = 0
    for (; i < weights.length; i++) { x -= weights[i]; if (x < 0) break }
    i = Math.min(i, weights.length - 1)
    chosen.push(crowd[i])
    weights[i] = 0
  }
  return chosen
}

/** A comment in this member's voice, about this post. `used` avoids repeats on one post. */
export function lineFor (member, { text = '', news = false, used = new Set(), random = Math.random } = {}) {
  const P = PERSONAS[member.persona] ?? PERSONAS.local
  const topics = topicsOf(text)
  if (news) topics.push('news')
  const topical = topics.flatMap(t => P.topic?.[t] ?? [])
  const pool = topical.length && random() < 0.65 ? topical : P.lines
  let line = pool[Math.floor(random() * pool.length)]
  for (let i = 0; i < 5 && used.has(line); i++) line = P.lines[Math.floor(random() * P.lines.length)]
  used.add(line)
  return styleLine(member, fill(line, member.vars ?? { area: member.area, hometown: '' }), random)
}

/** Types it the way this person types. */
export function styleLine (member, line, random = Math.random) {
  let s = String(line)
  if (member.lower) s = s.toLowerCase()
  if (member.bare) s = s.replace(/[.!?,]+$/u, '')
  if (member.habit && random() < 0.5 && !s.includes(member.habit)) s = `${s} ${member.habit}`
  return s
}

/** A short line about who this is, for the AI. */
export function describe (member) {
  const P = PERSONAS[member.persona] ?? PERSONAS.local
  const typing = [member.lower && 'types in lowercase', member.bare && 'skips punctuation', member.habit && `often adds ${member.habit}`].filter(Boolean).join(', ')
  return `@${member.handle} (${member.name}): ${P.label.toLowerCase()} from ${member.area}. Bio: "${member.bio}"${typing ? `. ${typing}` : ''}`
}

/** Persona counts, for the City accounts window. */
export function personaMix (crowd) {
  const counts = {}
  for (const m of crowd) counts[m.persona] = (counts[m.persona] ?? 0) + 1
  return PERSONA_IDS.filter(id => counts[id]).map(id => ({ id, label: PERSONAS[id].label, n: counts[id] }))
}

/* ---------------------------------------------------------------- profile pictures (0.15.1) */

/**
 * What a crowd member's profile picture is a photo of, as an image search. Most people use a face; plenty use
 * their dog, their car, their food or a sunset, like real accounts. A small shared set of searches, so one run
 * stays inside Unsplash's free limit (50 searches an hour).
 */
export const PIC_QUERIES = {
  youngWoman: 'young woman portrait',
  youngMan: 'young man portrait',
  woman: 'woman portrait smiling',
  man: 'man portrait smiling',
  olderWoman: 'older woman portrait',
  olderMan: 'older man portrait',
  selfie: 'selfie',
  neon: 'portrait neon night',
  dark: 'dark moody portrait',
  dog: 'dog portrait',
  cat: 'cat portrait',
  food: 'food plate',
  car: 'sports car night',
  desert: 'desert sunset',
  vegas: 'las vegas night',
  gym: 'gym portrait',
  music: 'musician portrait',
  shop: 'small business storefront',
  money: 'luxury lifestyle',
  camera: 'film camera'
}
const PIC_IDEAS = {
  local: { man: 3, woman: 3, selfie: 2, dog: 2, desert: 1, vegas: 1 },
  tourist: { selfie: 4, youngWoman: 2, youngMan: 2, vegas: 2 },
  auntie: { olderWoman: 5, olderMan: 3, woman: 1, dog: 1 },
  sportsbro: { youngMan: 4, man: 2, gym: 2, selfie: 1 },
  gamer: { youngMan: 3, youngWoman: 1, neon: 2, cat: 2 },
  foodie: { food: 5, woman: 2, man: 2 },
  clubkid: { neon: 4, youngWoman: 3, youngMan: 2, selfie: 2 },
  worker: { man: 3, woman: 3, selfie: 1 },
  nurse: { woman: 3, man: 2, selfie: 2, cat: 1 },
  student: { youngWoman: 4, youngMan: 4, selfie: 2 },
  parent: { woman: 3, man: 3, dog: 2 },
  conspiracy: { man: 3, dark: 2, desert: 2 },
  troll: { cat: 2, dog: 1, youngMan: 3, dark: 1 },
  hater: { olderMan: 3, man: 3, olderWoman: 2 },
  thirsty: { youngMan: 5, selfie: 3, car: 1, gym: 1 },
  bot: { money: 4, youngWoman: 3, car: 1 },
  business: { shop: 5, food: 1 },
  cars: { car: 6, man: 2 },
  fitness: { gym: 6, selfie: 2 },
  goth: { dark: 6, cat: 2 },
  musician: { music: 6, neon: 1 },
  newsjunkie: { man: 3, woman: 3, olderMan: 2, vegas: 1 },
  grandpa: { olderMan: 4, olderWoman: 4, dog: 1 },
  photog: { camera: 4, desert: 2, woman: 1, man: 1 },
  techbro: { man: 4, youngMan: 3 }
}

/** The picture search for this person (the same every time). */
export function picQuery (member) {
  const ideas = Object.entries(PIC_IDEAS[member.persona] ?? PIC_IDEAS.local)
  const total = ideas.reduce((a, [, w]) => a + w, 0)
  let x = (hashString(`pic:${member.id}`) % 1000) / 1000 * total
  for (const [id, w] of ideas) { x -= w; if (x < 0) return PIC_QUERIES[id] }
  return PIC_QUERIES[ideas[0][0]]
}
