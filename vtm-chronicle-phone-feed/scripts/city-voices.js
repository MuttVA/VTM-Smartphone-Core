/**
 * Nightfeed 0.13 — the city's everyday voices.
 *
 * Pure helpers, no Foundry document access. A satirical, sun-bleached,
 * neon-lit Las Vegas feed in the spirit of a crime-sandbox game's social
 * apps: a local news page, a scanner page, a foodie, a gym bro, a hustle
 * guy, tourists, a conspiracy guy, street racers, a wedding chapel, brand
 * accounts with ridiculous ads. Photo posts are described (they draw as
 * blurred snaps, like an account's history). The After Dark cast from 0.11
 * is one voice among many. feed.js owns storage, the roster the GM edits,
 * and when posts go up. Every name here is original: no real people,
 * casinos, outlets or brands. Real street and neighbourhood names are fine.
 */

const pickWith = (list, rnd = Math.random) => list[Math.floor(rnd() * list.length) % list.length]

// ------------------------------------------------------------------ places

/** Real neighbourhoods and roads, and invented venues. */
export const SPOTS = {
  area: ['the Strip', 'Fremont East', 'Summerlin', 'Henderson', 'North Las Vegas', 'the Arts District', 'Chinatown on Spring Mountain', 'Boulder Highway', 'Downtown', 'Paradise', 'Spring Valley', 'Green Valley', 'the Medical District', 'Enterprise'],
  road: ['the 15', 'the 95', 'the 215', 'Tropicana', 'Flamingo', 'Sahara', 'Charleston', 'Las Vegas Blvd', 'Desert Inn', 'Rainbow', 'Decatur', 'Boulder Highway', 'Eastern', 'Maryland Pkwy'],
  casino: ['The Velvet Crown', 'Starfall Resort', 'The Gilded Sphinx', 'Silver Saguaro', 'Oasis Royale', 'The Neon Abbey', 'Desert Jewel', 'The Monarch', 'Copper Coyote', 'Lucky Mesa'],
  food: ['Big Lou\'s 24hr Diner', 'Taco Pharaoh', 'the Golden Spatula buffet', 'Pho Real Noodle Bar', 'Jade Dragon Dumpling', 'Smokestack BBQ', 'the late-night taco truck on Sahara', 'Crisp & Crumb', 'Mesa Burger', 'Neon Noodle'],
  outdoor: ['Red Rock', 'Lake Mead', 'Mount Charleston', 'the Valley of Fire road', 'Sunset Park', 'the desert past Blue Diamond', 'the dry lake bed', 'Floyd Lamb Park']
}

/** Fills {area} {road} {casino} {food} {outdoor} and {place} (any of them). */
export function fillSpots (text, rnd = Math.random) {
  return String(text)
    .replace(/\{(area|road|casino|food|outdoor)\}/g, (m, k) => pickWith(SPOTS[k], rnd))
    .replace(/\{place\}/g, () => pickWith([...SPOTS.area, ...SPOTS.casino, ...SPOTS.food], rnd))
}

// ------------------------------------------------------------------ voices

/**
 * Every voice: label (for the GM), icon, how often it posts a photo, the
 * lines it posts, photo descriptions, an optional `strange` list (the city
 * brushing against something it can't explain; more of it at higher heat),
 * where it posts from, and `ai`: one line for the AI about how it sounds.
 */
export const VOICES = {
  news: {
    label: 'Local news', icon: 'fa-solid fa-tv', photo: 0.45, news: true,
    ai: 'a breathless local TV news page: headlines, "developing", a bit sensational',
    lines: [
      'DEVELOPING: lanes closed on {road} after a box truck full of novelty slot machines tipped over. Drivers urged to "stop taking them".',
      'Clark County commissioners vote 4-3 to study whether to study the monorail extension. Again.',
      'Heat advisory continues: 112 expected today. Officials remind residents not to leave pets, kids or chocolate in cars.',
      'A man was arrested on {area} after trying to pay for a used Corvette entirely in casino chips. Police say he "almost had it".',
      'Water district says Lake Mead rose two inches this week. Residents urged not to "celebrate with long showers".',
      'New study: Las Vegas ranks #1 nationwide for "people who say they\'ll leave next year and don\'t".',
      'Power outage hits parts of {area}; crews blame a balloon from a gender reveal. The gender was not revealed.',
      'Police are asking for help identifying a man in a gorilla suit who robbed a vape shop on {road}. He was polite, witnesses say.',
      '{casino} announces a $900 million renovation, including "more carpet".',
      'A coyote was spotted riding the escalator at a {area} mall. Animal control says it "seemed to know where it was going".'
    ],
    photos: ['news chyron over a traffic jam at dusk', 'reporter in front of police tape and a food truck', 'aerial shot of the Strip under orange haze', 'press conference podium, too many microphones'],
    strange: [
      'Police investigating the third "anemic collapse" outside a {area} nightclub this month. All three victims "felt fine, just tired".',
      'Night-shift workers report a man on the {casino} roof at 3 AM "just watching". Security found no one. Roof access is locked.',
      'Blood bank on {road} reports a break-in. Nothing was taken except, police say, "some of the inventory".'
    ],
    where: ['area', 'road']
  },
  scanner: {
    label: 'Scanner / traffic page', icon: 'fa-solid fa-tower-broadcast', photo: 0.35,
    ai: 'a citizen police-scanner and traffic page: clipped, all caps sometimes, "units responding"',
    lines: [
      'SCANNER: units responding to {road} for a man "directing traffic" in a bathrobe. He\'s doing a good job tbh.',
      'TRAFFIC: {road} northbound is a parking lot. Someone dropped a mattress. Again. Whose mattress is this.',
      'SCANNER: reports of fireworks near {area}. It\'s a Tuesday. Nobody knows why.',
      'Wrong-way driver reported on {road}. Please. Please look at the arrows.',
      'SCANNER: brawl at a {area} buffet over the last crab leg. Two detained. The crab leg is evidence now.',
      'TRAFFIC: Strip is gridlocked, there\'s a convention in town and every guy has a lanyard and a dream.',
      'Heads up {area}: helicopter circling for 20 minutes. Lock your doors, take in your patio stuff, do NOT go outside to film it. (you will go outside to film it)',
      'SCANNER: shoplifting call at a {area} pharmacy. Suspect fled with 14 bottles of sunscreen. Respect the hustle, honestly.'
    ],
    photos: ['red and blue lights reflected on a wet road', 'screenshot of a traffic map that is all red', 'police helicopter spotlight over rooftops'],
    strange: [
      'SCANNER: second call tonight for "a person on foot keeping pace with a car" on {road}. At 50 mph. Officers found nothing.',
      'SCANNER: units responding to a {area} parking garage, man found pale and confused, "says he went on a date". Third one this week.',
      'SCANNER: report of a man who "walked into the desert" off {road} at 2 AM with no water or shoes. Caller says he looked "happy". ???'
    ],
    where: ['road', 'area']
  },
  foodie: {
    label: 'Foodie', icon: 'fa-solid fa-utensils', photo: 0.85,
    ai: 'an enthusiastic food reviewer who rates everything out of 10 and loves late-night spots',
    lines: [
      'ok {food} at 2 AM hits different. 9.2/10, would cry here again',
      'tried the "Volcano Challenge" at {food}. I am the volcano now.',
      'ranking every 24hr diner in {area}, part 6: this one has a cat. automatic 10',
      'hot take: the best breakfast in Vegas is at a gas station off {road} and I will not elaborate',
      'buffet strategy guide: skip the bread. skip the salad. go straight for the prime rib and your destiny.',
      'birria at {food} might be the best thing I\'ve eaten in 2024 and it was served to me in a parking lot',
      'the line at {food} was 45 minutes. worth it? the sandwich said yes, my legs said no',
      'new spot alert 🚨 {food} opened a second location and the hot honey wings are UNREAL'
    ],
    photos: ['a towering burger with a steak knife through it', 'tacos on a paper plate on a car hood at night', 'buffet plate piled impossibly high', 'neon diner sign and a milkshake', 'dumplings in a steamer, glasses fogged'],
    where: ['food']
  },
  gymbro: {
    label: 'Gym bro', icon: 'fa-solid fa-dumbbell', photo: 0.6,
    ai: 'a loud, positive gym bro with too many caps and protein jokes',
    lines: [
      'leg day at 5 AM because the sun is the only thing hotter than me 💪',
      'some of you have never done a 4 AM cardio session in 95 degrees and it shows',
      'PR today. 405. my ex is watching. hi.',
      'cutting season in Vegas is brutal. there is a buffet on every corner and they all know my name',
      'gym crush finally said hi to me. I was mid-sneeze. bulking from sadness now',
      'grindset: wake up, protein, gym, protein, work, protein, sleep. repeat. no days off. no friends either.',
      'drank so much pre-workout I can see sounds',
      'spotted a guy at the {area} gym benching like 500 with no warmup and NO sweat. who are you. teach me.'
    ],
    photos: ['mirror selfie mid-flex in a gym bathroom', 'shaker bottle on a squat rack', 'shirtless at a bus stop, sun-bleached', 'meal-prep containers in a perfect grid'],
    strange: ['the guy at the {area} gym who only lifts after midnight just curled the dumbbell rack. the RACK. I need answers.'],
    where: ['area']
  },
  hustle: {
    label: 'Hustle / crypto guy', icon: 'fa-solid fa-chart-line', photo: 0.3,
    ai: 'a self-help hustle-culture guy pushing his course, crypto and "mindset", oblivious',
    lines: [
      'while you were sleeping I was building generational wealth (in a coin my cousin made)',
      'reminder: the casino is just a bank that you haven\'t learned to beat yet. my course drops friday 🚀',
      'lost 40% this week. that\'s just 60% that believed in me.',
      'quit your 9 to 5. join my 24/7. link in bio.',
      'went to {casino} with $200 and a vision. left with a vision.',
      'they laughed when I bought a timeshare. they\'re not laughing now. they\'re just confused.',
      'mindset tip: don\'t say "I can\'t afford it". say "I\'m going to finance it at 29%".',
      'my landlord asked for rent so I gave him a seminar ticket. we\'re in talks.'
    ],
    photos: ['rented lambo with the rental sticker visible', 'laptop by a pool with a chart going down', 'whiteboard that says MINDSET in red'],
    where: ['casino', 'area']
  },
  tourist: {
    label: 'Tourist', icon: 'fa-solid fa-camera-retro', photo: 0.8,
    ai: 'an overexcited tourist on their first Vegas trip, lots of exclamation marks',
    lines: [
      'DAY 1 IN VEGAS!!! already lost $60 and my sunglasses and I have never been happier',
      'nobody told me the Strip is like 4 miles long and every hotel is "just over there". my feet are gone.',
      'we got married?? at a drive-through??? love you Kevin I guess!!!',
      'the fountains at {casino} made my husband cry. he says it\'s allergies.',
      'free drinks while you gamble is the best and worst policy ever created',
      'won $14 on a slot shaped like a cowboy. retiring here.',
      'it\'s 3 AM and the casino looks exactly like 3 PM. what is time. who am I.',
      'first time at {outdoor} and it\'s honestly gorgeous. also 108 degrees. also I forgot water.'
    ],
    photos: ['selfie with the Welcome sign, squinting into the sun', 'yard-long frozen drink on the Strip', 'blurry photo of fountains at night', 'sunburned couple at a slot machine'],
    where: ['casino', 'area', 'outdoor']
  },
  conspiracy: {
    label: 'Conspiracy guy', icon: 'fa-solid fa-eye', photo: 0.25,
    ai: 'a paranoid local conspiracy theorist, connecting dots that are not connected, sometimes accidentally right',
    lines: [
      'the pigeons on {road} are not real. look at their eyes. LOOK at them.',
      'why does every casino have no clocks? because TIME IS A PRODUCT and they are selling it back to you.',
      'the monorail was never meant for people. ask yourself who it WAS meant for.',
      'counted the lights on the Welcome sign. one is new. who added it. why.',
      'they put fluoride in the buffet ice. I have done my research. my research is a feeling.',
      'the water in Lake Mead is going DOWN and the number of hotels is going UP. coincidence? (it\'s math. but is it?)',
      'Area 51 is 90 minutes away and NOBODY in this city talks about it. suspicious silence.'
    ],
    photos: ['blurry photo of a light in the night sky', 'map with red string pinned to a wall', 'zoomed-in photo of a pigeon'],
    strange: [
      'I\'ve been tracking it: people who go to the after-hours clubs off {road} come out PALER. every time. I have spreadsheets.',
      'why is there a whole group of people in this city who only post after sunset and never age? I have screenshots from 2009. SAME FACE.',
      'blood banks in {area} keep reporting "inventory errors". what inventory. whose errors. wake up.',
      'saw a woman at {casino} at 4 AM who didn\'t show up in the window reflection. I know what I saw. I had one beer.'
    ],
    where: ['area', 'road']
  },
  racer: {
    label: 'Street racers', icon: 'fa-solid fa-car-side', photo: 0.75,
    ai: 'a car-culture crew page: street meets, burnouts, mods, a little outlaw',
    lines: [
      'meet tonight. you know where. if you don\'t know where you\'re not invited 🏁',
      'new turbo is IN. neighbors hate us. we love them anyway.',
      'shoutout to the guy in the purple Skyline who smoked everyone on {road} last night. who ARE you',
      'cops broke up the meet at the {area} parking lot again. see y\'all at the other parking lot.',
      'someone in a minivan pulled up to the meet and honestly? respect. it was fast.',
      'desert run past {outdoor} at sunrise, 140 on the speedo, zero regrets',
      'reminder: drifting in a Walmart parking lot is NOT a personality. (it is a little bit a personality)'
    ],
    photos: ['tire smoke under a sodium lamp', 'row of tuned cars in an empty lot at night', 'speedometer at 140, desert blur outside', 'neon underglow on a lowered coupe'],
    strange: ['some guy in a black sedan with NO lights joined the run last night, kept up with everyone, never revved once. nobody got the plate.'],
    where: ['road', 'area']
  },
  chapel: {
    label: 'Wedding chapel', icon: 'fa-solid fa-ring', photo: 0.6, brand: true,
    ai: 'a cheesy 24-hour wedding chapel business account with puns and package deals',
    lines: [
      'Love is patient. Love is kind. Love is $149 with the Elvis package. 💍',
      'Congrats to Brandy & Tyler, married 3:12 AM, divorced (pending) 3:40 AM! We wish you both the best!',
      'Drive-through window now open 24/7. Say "I do" without unbuckling!',
      'This week\'s special: second marriage half off with proof of first marriage.',
      'Reminder: we cannot legally marry you to a slot machine. We have checked. Twice.',
      'Our new "Desert Elopement" package includes a ride to {outdoor}, a cactus, and a witness named Rick.'
    ],
    photos: ['pink neon chapel sign with a heart', 'couple in matching tracksuits holding a marriage license', 'officiant in a gold jumpsuit giving a thumbs up'],
    where: ['area']
  },
  dj: {
    label: 'DJ / musician', icon: 'fa-solid fa-headphones', photo: 0.5,
    ai: 'a struggling local DJ and producer who is sure they are about to blow up',
    lines: [
      'playing a pool party at {casino} today!! (I am the guy who turns the music on when the real DJ is late)',
      'new track out now, link in bio, it\'s 11 minutes long and 9 of them are the drop',
      'some guy requested "Free Bird" at a techno set. I played it. I am a changed person.',
      'landed a residency!!! (it\'s Tuesdays, 4 to 6 AM, at a laundromat bar on {road})',
      'shoutout to everyone who stayed till close last night. all four of you. I love you.',
      'my mom came to my set and asked if I was "just pressing play". mom.'
    ],
    photos: ['DJ booth from behind, crowd lit purple', 'cheap mixer on a folding table by a pool', 'hand-drawn flyer taped to a light pole'],
    where: ['casino', 'area']
  },
  dealer: {
    label: 'Casino worker', icon: 'fa-solid fa-diamond', photo: 0.2,
    ai: 'a tired, funny casino dealer and service worker who has seen everything on the graveyard shift',
    lines: [
      'graveyard shift highlights: a man tipped me in breath mints. a woman bet her ring. both lost.',
      'no sir I cannot "make the cards hotter"',
      'the craps table cheered so loud my soul left my body and stayed on break',
      'someone asked me where the clocks are. sir. there are no clocks. there is only the shift.',
      'saw a bachelor party lose $12k and then fight over a $9 cab. men.',
      '16 hours on my feet, 4 hours of sleep, back for more. union strong 💪',
      'regular at my table always plays exactly 3 hands, always at 2 AM, never drinks the comped drink. legend.'
    ],
    photos: ['dealer\'s tired feet in black shoes on a breakroom floor', 'empty casino floor at 6 AM', 'chips stacked under green felt light'],
    strange: ['the high roller who only shows after midnight tipped me $500 and asked if I "sleep well". I do not anymore.'],
    where: ['casino']
  },
  local: {
    label: 'Suburban local', icon: 'fa-solid fa-house-chimney', photo: 0.35,
    ai: 'a nosy suburban neighbourhood-group poster: HOA drama, lost cats, ring-camera footage',
    lines: [
      'Whose peacock is this? It has been on my roof in {area} since Tuesday. Please come get your peacock.',
      'Ring camera caught someone stealing my ceramic frog AGAIN. Same frog. Different guy. What is happening.',
      'PSA to whoever is doing donuts in the cul-de-sac at 2 AM: we see you, Gary\'s son.',
      'HOA fined me $200 because my rocks were "too beige". It\'s the desert. Everything is beige.',
      'Lost cat in {area}: orange, fat, answers to "Mr. Pickles" or the sound of a can opener.',
      'Does anyone know a good handyman? Not the one who did Linda\'s pool. We all know what happened.',
      'Nextdoor is saying there\'s a mountain lion in {area}. Kids, stay inside. Adults, take pictures.'
    ],
    photos: ['grainy doorbell-camera screenshot of a figure at night', 'peacock on a stucco roof', 'flyer for a lost cat on a mailbox'],
    strange: [
      'Ring camera caught someone standing at the end of our street at 3 AM. Didn\'t move for an hour. Then just gone between frames.',
      'Third dog on our block that won\'t stop barking at the new neighbors\' house. They seem nice. We\'ve never seen them in daytime.'
    ],
    where: ['area']
  },
  influencer: {
    label: 'Lifestyle influencer', icon: 'fa-solid fa-wand-sparkles', photo: 0.9,
    ai: 'a shallow but self-aware lifestyle influencer: aesthetic, sponsored, "unplugging"',
    lines: [
      'unplugging for a few days to focus on me 🤍 (posting daily)',
      'living my best life at {casino} pool, thank you for comping me, that\'s what this caption is for',
      'my therapist says I need to stop living for the content. anyway here\'s me crying in golden hour',
      'manifested this sunset. you\'re welcome Vegas.',
      'outfit check for the day party: 3 hours to get ready, 20 minutes at the party, 1 hour to edit',
      'detox week day 2: only drinking smoothies and other people\'s energy',
      'link in bio for my new candle "Desert Rain" (it smells like hot asphalt and hope)'
    ],
    photos: ['poolside cabana with an untouched acai bowl', 'mirror selfie in a hotel elevator', 'sunset over Red Rock, posed silhouette', 'latte art next to a ring light'],
    where: ['casino', 'outdoor']
  },
  comedian: {
    label: 'Shitposter', icon: 'fa-solid fa-face-grin-squint-tears', photo: 0.2,
    ai: 'a dry, extremely online local comedian who mostly posts one-line jokes',
    lines: [
      'Vegas has two seasons: oven and slightly smaller oven',
      'my landlord raised the rent because "the Sphere is near you" I live 9 miles away',
      'every guy in Vegas has either a startup, a mixtape, or a "system" for blackjack',
      'went to a buffet and accidentally became a different person',
      'the Strip at 4 AM is just people asking where their friends are',
      'saw a guy in a full suit eating a gas station hot dog at 3 AM and thought "same"',
      'what happens in Vegas gets posted by 9 AM'
    ],
    photos: ['meme-style photo of a cactus wearing sunglasses'],
    where: ['area']
  },
  bettor: {
    label: 'Sports bettor', icon: 'fa-solid fa-football', photo: 0.3,
    ai: 'a degenerate sports bettor: parlays, locks, bad beats, unshakeable faith',
    lines: [
      '12-leg parlay. 11 hit. the 12th was a kicker. never trusting feet again.',
      'LOCK OF THE CENTURY tonight. (last week\'s lock of the century is not discussed)',
      'cashed out early and watched it hit anyway. healing journey begins now.',
      'sportsbook at {casino} knows me by name. not in a good way.',
      'bet my rent on the over. the over is my landlord now.',
      'if you\'re not betting on preseason, are you even living'
    ],
    photos: ['phone screenshot of a parlay ticket, one leg red', 'wall of TVs in a sportsbook'],
    where: ['casino']
  },
  realtor: {
    label: 'Realtor', icon: 'fa-solid fa-sign-hanging', photo: 0.7, brand: true,
    ai: 'a relentlessly upbeat real-estate agent selling suspect properties with euphemisms',
    lines: [
      'JUST LISTED in {area}: 3 bed, 2 bath, "cozy" (small), "character" (old), "near the Strip" (not)',
      'Buyer\'s market? Seller\'s market? It\'s MY market. Call me.',
      'This {area} charmer has a pool, a view, and only one reported haunting!',
      'Open house Sunday! Free cookies and a disclosure form you shouldn\'t read too closely.',
      'Sold above asking in 4 days!! The buyers never visited. Nobody has visited. It\'s fine.'
    ],
    photos: ['realtor grinning next to a SOLD sign', 'stucco house with a cracked pool', 'bus-bench ad with the realtor\'s face'],
    strange: ['Listing in {area}: gorgeous estate, blackout curtains included, sellers ask that showings be "after dark only". Motivated sellers!'],
    where: ['area']
  },
  wellness: {
    label: 'Astrology / wellness', icon: 'fa-solid fa-moon', photo: 0.4,
    ai: 'a crystals-and-astrology wellness account with daily readings and gentle chaos',
    lines: [
      'Mercury is in retrograde so if you lost money at the tables that\'s not your fault babe',
      'your sign as a Vegas buffet station 🧵 Scorpio: the carving station. dangerous. alluring.',
      'today\'s energy: drink water, set boundaries, do not text him',
      'full moon tonight. charge your crystals. lock your doors. both are self-care.',
      'sound bath at {outdoor} at sunrise this Saturday. bring a mat and an open heart and sunscreen'
    ],
    photos: ['crystals on a windowsill in desert light', 'tarot spread on a velvet cloth', 'full moon over the desert'],
    strange: ['did a tarot reading for a stranger at {casino} who wanted to know "how long until the sun stops hurting". pulled the Moon three times. I\'m shaken.'],
    where: ['outdoor', 'casino']
  },
  brand: {
    label: 'Brand / ads', icon: 'fa-solid fa-bullhorn', photo: 0.6, brand: true,
    ai: 'an absurd invented brand doing aggressive social marketing for its own product, always the same product',
    lines: [
      'NEW this week at {brand}: it\'s bigger, it\'s louder, it\'s legally distinct. Find us on {road}!',
      '{brand} is hiring! Must be 18+, love the night shift, and fear nothing. Apply in bio.',
      'It\'s 3 AM. You know who\'s open? {brand}. You know who\'s judging you? Not {brand}.',
      'Tag a friend who needs {brand} right now. Not that friend. The other one.'
    ],
    photos: ['billboard ad on a truck parked on the Strip', 'glossy product shot under neon', 'bus-stop poster, sun-faded'],
    where: ['road', 'area']
  },
  preacher: {
    label: 'Street preacher', icon: 'fa-solid fa-bullhorn', photo: 0.15,
    ai: 'a fire-and-brimstone street preacher on Fremont, all caps, oddly poetic',
    lines: [
      'REPENT, Fremont. The slot machines will not save you. The buffet will not save you. Only you can save you.',
      'I SAW A MAN LOSE HIS SOUL AT A CRAPS TABLE LAST NIGHT. He also lost $300. Mostly the $300.',
      'The neon lights are not stars, brothers and sisters. The stars are behind them, weeping.',
      'BEWARE the city that never sleeps, for it is TIRED and it is CRANKY.'
    ],
    photos: ['handmade REPENT sign under the Fremont canopy'],
    strange: [
      'THEY WALK AMONG YOU AFTER DARK, FREMONT. THEY DO NOT EAT THE BUFFET. THEY DO NOT FEAR THE SLOTS. THEY ONLY FEAR THE DAWN.',
      'I have preached on this corner 20 years and I tell you: some of the faces in this crowd have not aged ONE DAY.'
    ],
    where: ['area']
  },
  afterdark: {
    label: 'After Dark (thirst traps)', icon: 'fa-solid fa-pepper-hot', photo: 1, spicy: true,
    ai: 'a sultry night-life model or dancer: suggestive, flirty, never explicit',
    lines: [], photos: [], where: []
  },
  gossip: {
    label: 'Night-life gossip', icon: 'fa-solid fa-comment-dots', photo: 0,
    ai: 'a night-life gossip page: blind items, "spotted", tips welcome',
    lines: [], photos: [], where: []
  },
  custom: {
    label: 'Your own (AI writes from the personality)', icon: 'fa-solid fa-user-pen', photo: 0.5,
    ai: 'write from the account\'s own personality notes',
    lines: [
      'up late again. this city doesn\'t let you sleep 🌙',
      'what a night. {area} never disappoints',
      'coffee at 9 PM is a lifestyle not a mistake',
      'somebody tell me why {road} is ALWAYS under construction'
    ],
    photos: ['night selfie under a neon sign', 'view of the city lights from a parking garage roof'],
    where: ['area']
  }
}

export const VOICE_IDS = Object.keys(VOICES)

/** Lines for one starter account (by id), used instead of its voice's lines: brands post their own ads. */
export const ACCOUNT_LINES = {
  burger: [
    'NEW from Burger Bandit: the Triple Bypass. Three patties, one doctor, zero regrets. 🍔',
    'Burger Bandit late-night menu drops at midnight. Your cardiologist is asleep. Go.',
    'Steal the deal: 2 Bandit Burgers for $5 after 2 AM. We don\'t ask questions and neither should you.',
    'Our fries are seasoned with salt, pepper, and the tears of people on diets. 🍟'
  ],
  lawyer: [
    'Hurt in a crash? Hurt in a casino? Hurt by love? CALL 1-800-PAYDAY-LAW. We fight for you (for 40%).',
    'Slipped on a buffet shrimp? You may be entitled to COMPENSATION. Call Payday Law Group today.',
    'Did a pool float injure your pride? We take those cases. We take all the cases.'
  ],
  voltage: [
    'Feeling tired? Drink VOLTAGE energy. Now with 900mg of caffeine and a waiver. ⚡',
    'VOLTAGE Midnight Grape: for people who don\'t sleep and don\'t want to start.',
    'Our lawyers asked us to say "please drink responsibly". We said it. ⚡⚡⚡'
  ]
}

// ------------------------------------------------------------------ the starter cast

/** The city's own accounts, on from the start. `id` never changes; the GM can edit everything else. */
export const STARTER_CAST = [
  { id: 'nvn', name: 'Neon Valley News', handle: 'neonvalleynews', voice: 'news', bio: 'Las Vegas news, weather and traffic. Tips: DM us. 📺', followers: 412000, verified: true },
  { id: 'eight', name: 'The Late Desk LV', handle: 'latedesklv', voice: 'news', bio: 'The overnight desk. If it happens after 12, we\'re on it.', followers: 96000 },
  { id: 'scanner', name: 'LV Scanner Watch', handle: 'lvscannerwatch', voice: 'scanner', bio: 'Unofficial scanner updates for the valley. Not affiliated with any agency. Stay safe out there.', followers: 188000 },
  { id: 'jam', name: 'I-15 Jam Report', handle: 'i15jamreport', voice: 'scanner', bio: 'Traffic. It\'s always traffic.', followers: 54000 },
  { id: 'foodie', name: 'Buffet Brandon', handle: 'buffetbrandon', voice: 'foodie', bio: 'eating every 24hr spot in Vegas so you don\'t have to. currently on #218', followers: 71000 },
  { id: 'tacos', name: 'Tacos After Two', handle: 'tacosaftertwo', voice: 'foodie', bio: 'late night eats only. ranking trucks since 2019 🌮', followers: 23000 },
  { id: 'gym', name: 'Chad Ironwell', handle: 'ironwellchad', voice: 'gymbro', bio: 'Summerlin. 4 AM club. Protein is a personality.', followers: 31000 },
  { id: 'hustle', name: 'Tyler Moneymind', handle: 'moneymindtyler', voice: 'hustle', bio: 'Founder. Visionary. Course in bio. DM "WEALTH".', followers: 47000 },
  { id: 'tourist', name: 'Debbie from Ohio', handle: 'debbieinvegas', voice: 'tourist', bio: 'Vegas trip with the girls!!! 🎰 (Ohio forever)', followers: 840 },
  { id: 'tourist2', name: 'Mark & Jen Travel', handle: 'markandjentravel', voice: 'tourist', bio: 'Two teachers, one summer, every buffet.', followers: 6100 },
  { id: 'conspiracy', name: 'Truth Under Neon', handle: 'truthunderneon', voice: 'conspiracy', bio: 'They don\'t want you to see this. Stay awake. 👁', followers: 19000 },
  { id: 'racers', name: 'Desert Smoke Crew', handle: 'desertsmokecrew', voice: 'racer', bio: 'Meets, mods, mayhem. LV 🏁 (we don\'t condone illegal street racing wink)', followers: 66000 },
  { id: 'chapel', name: 'Little Chapel of Forever-ish', handle: 'chapelforeverish', voice: 'chapel', bio: 'Open 24/7. Drive-through available. Elvis on call.', followers: 12000 },
  { id: 'dj', name: 'DJ Lo-Fi Larry', handle: 'djlofilarry', voice: 'dj', bio: 'producer / DJ / about to blow up. bookings in bio', followers: 3400 },
  { id: 'dealer', name: 'Dealer Dana', handle: 'dealerdana', voice: 'dealer', bio: 'graveyard shift, blackjack. I have seen things.', followers: 15000 },
  { id: 'hoa', name: 'Green Valley Neighbors', handle: 'greenvalleyneighbors', voice: 'local', bio: 'Community page for Green Valley. Be kind. No politics. (there is always politics)', followers: 28000 },
  { id: 'karen', name: 'Linda Pruitt', handle: 'lindapruitthenderson', voice: 'local', bio: 'Henderson mom of 3. HOA board. Ring camera enthusiast.', followers: 1200 },
  { id: 'influencer', name: 'Skye Valentina', handle: 'skyevalentina', voice: 'influencer', bio: 'lifestyle ✨ wellness ✨ Vegas ✨ collabs: email in bio', followers: 233000, verified: true },
  { id: 'comedian', name: 'Neon Dad Jokes', handle: 'neondadjokes', voice: 'comedian', bio: 'jokes about Vegas from a guy who can\'t leave', followers: 88000 },
  { id: 'bettor', name: 'Parlay Pete', handle: 'parlaypete', voice: 'bettor', bio: 'Locks only. (Not financial advice.) (Not good advice.)', followers: 9200 },
  { id: 'realtor', name: 'Rhonda Sells Vegas', handle: 'rhondasellsvegas', voice: 'realtor', bio: 'Your #1 agent in the valley!! ☎ Call Rhonda!', followers: 14000 },
  { id: 'astro', name: 'Mojave Mystic', handle: 'mojavemystic', voice: 'wellness', bio: 'tarot ☾ astrology ☾ desert energy. readings in bio', followers: 41000 },
  { id: 'burger', name: 'Burger Bandit', handle: 'burgerbandit', voice: 'brand', bio: 'Fast food. Faster regret. 🍔 Open 24/7.', followers: 156000, verified: true },
  { id: 'lawyer', name: 'Payday Law Group', handle: 'paydaylaw', voice: 'brand', bio: 'Injured? We fight for YOU. 1-800-PAYDAY-LAW', followers: 21000 },
  { id: 'voltage', name: 'VOLTAGE Energy', handle: 'voltageenergy', voice: 'brand', bio: '900mg of pure LIFE. ⚡', followers: 99000 },
  { id: 'preacher', name: 'Brother Amos Fremont', handle: 'brotheramos', voice: 'preacher', bio: 'Preaching under the canopy since 2004. REPENT.', followers: 2600 }
]

// ------------------------------------------------------------------ mix

/** How much After Dark is in the everyday mix. */
export const AFTER_DARK_SHARE = { none: 0, little: 0.35, normal: 1, lots: 3 }

/** Weight of one account in the random pick: its own weight, voice and the After Dark share. */
export function accountWeight (account, { afterDark = 'little' } = {}) {
  if (!account || account.active === false) return 0
  const base = Number.isFinite(Number(account.weight)) ? Math.max(0, Number(account.weight)) : 1
  if (account.voice === 'afterdark') return base * (AFTER_DARK_SHARE[afterDark] ?? AFTER_DARK_SHARE.little)
  if (account.voice === 'gossip') return base * Math.max(0.5, AFTER_DARK_SHARE[afterDark] ?? 1)
  return base
}

/** A weighted pick from the roster. Returns null when nothing can post. */
export function pickAccount (roster, opts = {}, rnd = Math.random) {
  const weights = roster.map(a => accountWeight(a, opts))
  const total = weights.reduce((x, y) => x + y, 0)
  if (!total) return null
  let r = rnd() * total
  for (let i = 0; i < roster.length; i++) {
    r -= weights[i]
    if (r <= 0 && weights[i] > 0) return roster[i]
  }
  return roster.findLast((a, i) => weights[i] > 0) ?? null
}

/**
 * A built-in post for one account (not After Dark or gossip, which
 * after-dark.js writes): { persona, text, photos, location, spicy, sponsored, breaking }.
 * `heat` (0-5) lets the strange lines in more often.
 */
export function voicePost (account, { heat = 0, recent = [] } = {}, rnd = Math.random) {
  const voice = VOICES[account?.voice] ?? VOICES.custom
  const strange = voice.strange?.length && rnd() < 0.06 + heat * 0.07
  const own = ACCOUNT_LINES[account?.id]
  const pool = (strange ? voice.strange : own?.length ? own : voice.lines).filter(Boolean)
  const lines = pool.length ? pool : VOICES.custom.lines
  // Avoid the lines this account posted lately when there's anything else.
  const fresh = lines.filter(l => !recent.includes(l))
  const raw = pickWith(fresh.length ? fresh : lines, rnd)
  const text = fillSpots(raw, rnd).replaceAll('{brand}', account.name)
  const photos = voice.photos?.length && rnd() < (voice.photo ?? 0) ? [fillSpots(pickWith(voice.photos, rnd), rnd)] : []
  // A line that already names a place doesn't get a different one as its location tag.
  const where = !/\{(area|road|casino|food|outdoor|place)\}/.test(raw) && voice.where?.length && rnd() < 0.45 ? pickWith(SPOTS[pickWith(voice.where, rnd)] ?? SPOTS.area, rnd) : ''
  return {
    persona: { name: account.name, handle: account.handle },
    text,
    template: raw,
    photos,
    location: where,
    spicy: false,
    sponsored: !!voice.brand && rnd() < 0.5,
    breaking: !!voice.news && (strange || rnd() < 0.15)
  }
}

// ------------------------------------------------------------------ when posts go up

/**
 * Spread `count` times between `from` and `to` (ms), heavier in the evening
 * and at night (local hours 18:00 to 03:00) when `nightBias` is on. Sorted.
 */
export function planTimes (count, from, to, { nightBias = true } = {}, rnd = Math.random) {
  const n = Math.max(0, Math.min(500, Math.round(Number(count) || 0)))
  const span = Math.max(0, to - from)
  if (!n || !span) return []
  const out = []
  let guard = 0
  while (out.length < n && guard++ < n * 40) {
    const t = from + rnd() * span
    if (nightBias && span > 6 * 3600 * 1000) {
      const h = new Date(t).getHours()
      const night = h >= 18 || h < 3
      const dead = h >= 4 && h < 9
      const keep = night ? 1 : dead ? 0.25 : 0.55
      if (rnd() > keep) continue
    }
    out.push(Math.round(t))
  }
  while (out.length < n) out.push(Math.round(from + rnd() * span))
  return out.sort((a, b) => a - b)
}

/** Likes and reposts a post would have gathered by now, for a backfilled or late post. */
export function settledNumbers (followers, rnd = Math.random) {
  const f = Math.max(50, Number(followers) || 500)
  const likes = Math.round(f * (0.004 + rnd() * 0.03) + rnd() * 25)
  return { likes, reposts: Math.round(likes * (0.03 + rnd() * 0.08)) }
}

// ------------------------------------------------------------------ roster helpers

export const slug = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '').slice(0, 20)

/** Cleans one account record from the GM or the AI. */
export function normalizeAccount (raw = {}, fallbackId = '') {
  const name = String(raw.name ?? '').trim().slice(0, 40) || 'New account'
  const handle = slug(raw.handle) || slug(name) || 'account'
  const voice = VOICES[raw.voice] ? raw.voice : 'custom'
  const followers = Math.max(0, Math.min(50000000, Math.round(Number(raw.followers) || 0)))
  return {
    id: String(raw.id || fallbackId || handle).slice(0, 40),
    name,
    handle,
    voice,
    bio: String(raw.bio ?? '').trim().slice(0, 160),
    personality: String(raw.personality ?? '').trim().slice(0, 600),
    avatar: String(raw.avatar ?? '').trim(),
    banner: String(raw.banner ?? '').trim(),
    followers,
    verified: raw.verified === true,
    weight: Number.isFinite(Number(raw.weight)) ? Math.max(0, Math.min(5, Number(raw.weight))) : 1,
    active: raw.active !== false,
    ...(raw.builtin ? { builtin: true } : {}),
    ...(raw.source ? { source: String(raw.source).slice(0, 200) } : {})
  }
}

/**
 * The roster: the starter cast and the After Dark cast (built in), with the
 * GM's edits on top (`stored[id]`), plus the GM's own accounts. A stored
 * `{removed: true}` hides a built-in account.
 */
export function mergeRoster (stored = {}, { afterDarkCast = [] } = {}) {
  const builtIn = [
    ...STARTER_CAST.map(a => ({ ...a, builtin: true })),
    ...afterDarkCast.map(c => ({ id: `ad_${c.handle}`, name: c.name, handle: c.handle, voice: c.kind === 'gossip' ? 'gossip' : 'afterdark', bio: '', followers: c.kind === 'gossip' ? 90000 : 30000, builtin: true }))
  ]
  const out = []
  const seen = new Set()
  for (const base of builtIn) {
    const edit = stored?.[base.id]
    seen.add(base.id)
    if (edit?.removed) continue
    out.push(normalizeAccount({ ...base, ...(edit ?? {}), id: base.id, builtin: true }))
  }
  for (const [id, acc] of Object.entries(stored ?? {})) {
    if (seen.has(id) || !acc || acc.removed) continue
    out.push(normalizeAccount({ ...acc, id }))
  }
  return out
}
