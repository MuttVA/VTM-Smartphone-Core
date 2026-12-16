/**
 * VtM Chronicle Suite — Co-Storyteller: its hands
 *
 * The lookups read the chronicle where the Forge keeps it (Memory, Cast,
 * sheets, Register, boons, threads, History, journals, the rules library, the
 * table) and the reference library. They only read. The propose_ tools never
 * write either: each one puts a card in front of the Storyteller (cards.js),
 * and only the card's Apply button changes anything (apply.js).
 */

import {
  getSections, castOfWorld, castLine, getOrgs, getBoons, getThreads, peopleOf, recordMarkdown, boonLine, boonsOf, namesOf, liveBoon,
  standingName, claims, getRecaps, getDigest, getLore, getRules, rulesAvailable, getSettings, pick, passages, stripHtml, pageText,
  tableSnapshot, tableText, TABLE_DEFAULTS
} from './forge-bridge.js'
import { searchLibrary } from './library.js'
import { CARD_TYPES, cardFromTool, SPC_TYPES, TIERS, STANCES, BOON_LEVELS, ORG_CATEGORIES, PLACE_KINDS, JOB_KINDS, JOB_BOONS, WHEN, PHONE_HOW, PIN_KINDS, PIN_VIS, RESONANCES, INTENSITIES, LISTING_TYPES, HISTORY, WEATHER, TENURE, BILL_EVERY, REMOVE_KINDS } from './cards.js'
import { readApp, readSession, autoFacts } from './reach-world.js'
import { APPS, autoOK, waitReason } from './reach.js'
import { AREA_IDS, OFFICES, TRUTHS } from './board.js'
import { cityText } from './board-world.js'
import { MODULE_ID } from './store.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const fn = (name, description, properties = {}, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } })
const S = (description, extra = {}) => ({ type: 'string', description, ...extra })
const E = (values, description) => ({ type: 'string', enum: values.filter(Boolean), description })
const WHY = { why: S('one short line for the Storyteller: why this change') }

export const LOOKUP_TOOLS = [
  fn('search_memory', 'Search the Chronicle Memory (the Storyteller\'s own notes on the chronicle) for passages about something, or read one section whole by its title.', { query: S('what to look for'), section: S('a section title to read whole (optional)') }),
  fn('search_cast', 'List the people of the chronicle (SPCs and the players\' characters) who match a name, clan, place or group, with one line each. Leave query empty for everyone.', { query: S('a name, clan, role, place or group (optional)') }),
  fn('read_character', 'Read one character in full: who they are, their story and secrets, and their sheet (clan, Hunger, Humanity and Stains, Health and Willpower, Convictions and Touchstones, ambition and desire, Attributes, Skills, Disciplines and powers, merits and flaws, and the GM notes).', { name: S('the character\'s name') }, ['name']),
  fn('read_characters', 'Read several characters in full at once (up to 12): use it instead of read_character when a question or job touches many people, such as the court, a clan or every SPC.', { names: { type: 'array', items: { type: 'string' }, description: 'the characters\' names' } }, ['names']),
  fn('list_register', 'List every organization in the Register (sects, courts, coteries, cults, hunters, mortal powers) with its standing with the coterie and its next move.', {}),
  fn('read_org', 'Read one organization\'s full record from the Register: what they want, the face they show, their secret, their clock, ties, people, holdings and boons.', { name: S('the organization\'s name') }, ['name']),
  fn('list_boons', 'List the boons ledger: who owes whom, at what weight, and whether it was called in or paid. Give a name to see only the boons that involve it.', { name: S('a person or organization (optional)'), all: { type: 'boolean', description: 'include paid and broken boons' } }),
  fn('list_threads', 'List the story threads (the chronicle\'s open questions): open ones in play, dormant ones kept for later, resolved ones.', { status: E(['open', 'dormant', 'resolved', 'all'], 'which threads (default: open and dormant)'), query: S('only threads about this (optional)') }),
  fn('search_history', 'Search the Chronicle History: where things stand now, and what happened in past sessions about something.', { query: S('what to look for') }, ['query']),
  fn('search_journals', 'Search the Storyteller\'s journals (lore, locations, book profiles, wrapped sessions) for passages about something.', { query: S('what to look for') }, ['query']),
  fn('read_journal', 'Read a journal (or one page of it) by its name.', { name: S('the journal\'s name'), page: S('a page name (optional)') }, ['name']),
  fn('search_rules', 'Search the V5 rules library (Disciplines and powers, merits and flaws, clans, blood, equipment) for real entries.', { query: S('a power, merit, rule or mechanic') }, ['query']),
  fn('search_library', 'Search the reference library: the files and images the Storyteller gave you to read and remember.', { query: S('what to look for') }, ['query']),
  fn('read_city_board', 'Read the city build board: the court and the Prince, sects, domains, havens, Elysia, hunting grounds, SPCs, threats, the timeline and rumors, each entry an idea, agreed, or already in the Forge. Give an area for that area with every detail.', { area: E(AREA_IDS, 'one area in full (optional)'), details: { type: 'boolean', description: 'include each entry\'s detail' } }),
  fn('table_now', 'Read the table as it is right now: the chronicle\'s date, hour and weather, the scene and who is on it, the players\' characters\' Hunger, damage and Humanity, the fight, and the last lines of chat and rolls.', {}),
  fn('read_app', 'Read one of the suite\'s apps: deaddrop (every Dead Drop job: drafts, offers, crews, pay, outcomes), tinder (the profiles with their hidden secrets; name a player character for their matches and chats), twitter (Heat, recent posts, city accounts; name a character for their account and posts, or give words to search posts), airbnb (listings and the places characters hold), bank (each player character\'s checking, savings and bills), map (the pins; give words to search), contacts (who is saved in each player\'s phone), clock (the date, hour, weather, tonight\'s calendar and Heat).', { app: E(APPS, 'which app'), name: S('a character, or words to search (optional)'), status: S('deaddrop only: draft, offered, active, done, failed or all (optional)') }, ['app']),
  fn('read_session', 'Read the Session Runner: tonight\'s session as it has gone so far (intro, places, dialogue, encounters, rolls, the Beast), who was met, and what the Runner remembers about everyone met in past sessions.', {})
]

export const PROPOSE_TOOLS = [
  fn('propose_memory', 'Propose a change to the Chronicle Memory: add to a section, replace it, or start a new one. Use the exact title of an existing section to update it.', { title: S('the section\'s title'), mode: E(['append', 'replace', 'new'], 'append (default) adds the text to the end'), text: S('the text to write, in full'), ...WHY }, ['title', 'text']),
  fn('propose_thread', 'Propose a new story thread, or a change to one (give its exact title or id).', { id: S('an existing thread\'s id (optional)'), title: S('the thread'), status: E(['open', 'dormant', 'resolved'], 'default open'), detail: S('where it stands now and what could happen next'), ties: { type: 'array', items: { type: 'string' }, description: 'the people and organizations it involves' }, ...WHY }, ['title']),
  fn('propose_org', 'Propose a new organization for the Register, or a change to one (give its exact name). Only the fields you give change; notes are added to its notes.', { name: S('the organization'), category: E(ORG_CATEGORIES, 'its kind'), kindLine: S('one line: what it is'), wants: S('what they want'), face: S('the face they show'), secrets: S('their secret (GM only)'), clockLabel: S('their next move, as a clock\'s label'), standing: { type: 'number', description: 'step their standing with the coterie: -1, 0 or +1' }, notes: S('notes to add'), ...WHY }, ['name']),
  fn('propose_boon', 'Propose a new boon in the ledger, or a change of status to one that exists (same debtor and creditor).', { debtor: S('who owes'), creditor: S('who is owed'), level: E(BOON_LEVELS, 'its weight'), what: S('what it was for'), status: E(['owed', 'called', 'paid', 'broken'], 'default owed'), note: S('a note'), ...WHY }, ['debtor', 'creditor']),
  fn('propose_person_note', 'Propose a line for a character\'s GM notes (what they now know, want or owe).', { name: S('the character\'s exact name'), note: S('the note'), ...WHY }, ['name', 'note']),
  fn('propose_npc', 'Create a new SPC: the Forge builds a full statted sheet from the description. It is made at once (with Undo) unless you ask for a Twitter account (social yes or auto), which waits for the Storyteller\'s click.', { request: S('who they are: name, concept, clan or type, look, voice, wants, secret, where they are found'), spcType: E(SPC_TYPES, 'the kind of character'), tier: E(TIERS, 'how dangerous'), stance: E(STANCES, 'their stance to the coterie'), place: S('where they are found'), social: E(['none', 'yes', 'auto'], 'a public Twitter account too (default none)'), ...WHY }, ['request']),
  fn('propose_journal', 'Propose a journal page: a new journal or page, or replacing or adding to one that exists (give its exact names). For handouts, location write-ups, session notes.', { journal: S('the journal\'s name'), page: S('the page\'s name (default: the journal\'s name)'), mode: E(['replace', 'append'], 'default replace'), text: S('the page text, in markdown'), ...WHY }, ['journal', 'text']),
  fn('propose_board', 'Propose an entry for the city build board, or a change to one (give its id, or the same area and name). Use it while building the city: anything settled goes on as "agreed", options the Storyteller likes but hasn\'t settled as "idea".', { id: S('an existing entry\'s id (optional)'), area: E(AREA_IDS, 'which part of the city'), name: S('the person, place, faction, event or rumor'), status: E(['idea', 'agreed'], 'default idea'), office: E(OFFICES, 'court office, for the court'), when: S('the date or era, for the timeline'), truth: E(TRUTHS, 'for a rumor: true, half or false'), summary: S('one or two lines'), detail: S('everything else that matters: wants, secrets, look, history, risks'), ties: { type: 'array', items: { type: 'string' }, description: 'people, places and factions it ties to' }, ...WHY }, ['area', 'name']),
  fn('propose_place', 'Propose a place as a Forge Lore journal (a haven, club, district, landmark or business), or an update to one with the same name. Use it to put a decided place into the Forge.', { name: S('the place'), subtype: E(PLACE_KINDS, 'what kind of place'), summary: S('one or two lines'), description: S('what it is and looks like'), atmosphere: S('how it feels'), holder: S('who holds it'), feeding: S('feeding there and the Masquerade risk'), secrets: S('what the players don\'t know'), memory: E(['yes', 'no'], 'also write it to the Chronicle Memory (default yes)'), ...WHY }, ['name']),
  fn('propose_job', 'Propose a job for Dead Drop, the phone\'s jobs app: an SPC texts the players work (pickup, collection, tail, retrieval, honey trap, sending a message, wet work, cleanup, escort, protection). Grow it from what happened tonight and who wants what. Built as a whole mission (steps, risk, deadline, crew size, secret). A draft is saved in Dispatch at once; with send = yes it waits for the Storyteller\'s click and then goes out to the players.', { giver: S('the SPC offering it (an existing character\'s name when there is one)'), type: E(JOB_KINDS, 'the kind of job'), title: S('2-5 word job name'), pitch: S('the text message they send: short, in their voice, careful on a phone'), place: S('where in the city'), cash: { type: 'number', description: 'pay in dollars (500 easy, 2000 some risk, 5000 dangerous, 15000+ deadly)' }, boon: E(JOB_BOONS, 'a boon on top (optional)'), offerTo: { type: 'array', items: { type: 'string' }, description: 'player characters to offer it to; leave empty for the open board' }, brief: S('what the crew learns once they take it'), steps: { type: 'array', items: { type: 'string' }, description: 'the mission\'s steps, 2-6 short lines (optional)' }, risk: { type: 'number', description: 'risk 1-5 (optional)' }, deadline: S('when it must be done, e.g. before 3 AM (optional)'), crewMax: { type: 'number', description: 'how many can take it, 1-6 (optional)' }, secret: S('what is really going on, for the Storyteller'), send: E(['no', 'yes'], 'yes = offer it to the players as soon as the Storyteller applies it; no (default) = a draft saved at once in Dispatch'), id: S('to send a draft that already exists: its id from read_app deaddrop, with send yes and nothing else'), ...WHY }, ['title']),
  fn('propose_phone', 'Propose a text or a phone call from an SPC to a player character\'s phone (Messages / Calls). It goes out now, when a scene opens, or at a time on the chronicle clock, only if the Storyteller applies it. Write it the way they would text: short, in their voice, careful on a phone.', { from: S('the SPC (an existing character\'s name)'), to: S('the player character'), how: E(PHONE_HOW, 'text (default) or call; an unanswered call leaves the words as a voicemail'), text: S('the message exactly as it appears'), when: E(WHEN, 'now (default), scene or time'), scene: S('the scene it waits for, when "scene"'), at: S('a chronicle time such as 23:30 or +45m, when "time"'), ...WHY }, ['from', 'to', 'text']),
  fn('propose_sheet_edit', 'Change a character\'s sheet: Hunger, Humanity, Stains, Blood Potency, Health or Willpower (max, superficial, aggravated), any Attribute, Skill or Discipline, SPC dice pools (physical/social/mental pool), or Concept, Ambition, Desire, Sire. One change per line: "Hunger = 3", "Potence +1", "Health aggravated = 2", "Ambition = Own the Strip". Powers, merits, flaws, backgrounds and gear by name: "Add: Bond Famulus", "Remove: Prey Exclusion" (taken from the world or the compendiums). For things no compendium has, or a rewrite, set revise to yes and say what in reviseNote: the Forge\'s Revise window opens. An SPC\'s sheet changes at once (with Undo); a player\'s character waits for the Storyteller\'s click.', { name: S('the character\'s exact name'), changes: S('the changes, one per line'), revise: E(['no', 'yes'], 'also open the Forge\'s Revise window'), reviseNote: S('what Revise should do (when revise is yes)'), ...WHY }, ['name', 'changes']),
  fn('propose_tinder_profile', 'Make a Tinder profile (the hunting/dating app), or change one (same name updates it): a mortal or a lure the players can swipe on. Resonance is what their blood tastes of. Saved hidden at once (with Undo); live = yes puts it on the deck after the Storyteller\'s click.', { name: S('first name'), age: { type: 'number', description: '18-99' }, job: S('their job'), area: S('area of the city'), bio: S('the bio, in their voice'), prompts: { type: 'array', items: { type: 'object', properties: { q: { type: 'string' }, a: { type: 'string' } } }, description: 'up to 3 profile prompts' }, opener: S('their first message on a match'), intent: S('what they are looking for'), resonance: E(RESONANCES, 'their blood\'s Resonance'), intensity: E(INTENSITIES, 'how strong it is'), forActors: { type: 'array', items: { type: 'string' }, description: 'only shown to these player characters (empty = everyone)' }, interest: { type: 'number', description: 'how interested they are, 0-100' }, replyMode: E(['auto', 'gm'], 'auto = their chat replies are written for the Storyteller; gm = the Storyteller answers'), secret: S('what they hide (GM only)'), live: E(['no', 'yes'], 'yes puts it on the deck, no takes it off (waits for a click); leave it out to keep an existing profile as it is'), ...WHY }, ['name', 'bio']),
  fn('propose_social_account', 'Give a character a public Twitter account with a written post history. It goes public, so it waits for the Storyteller\'s click.', { name: S('the character'), notes: S('how the account looks and posts'), history: E(HISTORY, 'how much post history to write (default some)'), ...WHY }, ['name']),
  fn('propose_listing', 'Make an Airbnb listing, or change one (same name updates it): a haven, a front, a club or a blood source the players could buy or rent. Saved hidden at once (with Undo); hidden = no lists it for players after the Storyteller\'s click.', { name: S('the place'), type: E(LISTING_TYPES, 'what kind'), area: S('area of the city'), address: S('a real-looking address'), blurb: S('the listing text, as the app shows it'), price: { type: 'number', description: 'buy price in dollars (0 = not for sale)' }, rent: { type: 'number', description: 'rent in dollars (0 = not for rent)' }, rentEvery: E(['month', 'week'], 'rent period'), haven: { type: 'number', description: 'Haven dots it gives, 0-5' }, herd: { type: 'number', description: 'Herd dots it gives, 0-5' }, host: S('the SPC selling or letting it (optional)'), hidden: E(['yes', 'no'], 'no lists it for players; leave it out to keep an existing listing as it is (new ones start hidden)'), ...WHY }, ['name', 'type', 'blurb']),
  fn('propose_contact', 'Save a character in a player character\'s phone contacts (Contacts app), or take one out (remove yes). The player sees it, so it waits for the Storyteller\'s click.', { remove: E(['no', 'yes'], 'yes = remove them from that phone'), owner: S('the player character whose phone'), name: S('the contact: an existing character'), shownAs: S('the name it is saved under (optional)'), notes: S('a note on the contact (optional)'), ...WHY }, ['owner', 'name']),
  fn('propose_job_result', 'Settle a Dead Drop job when the crew finishes, fails or it is called off: Dead Drop pays the crew (clean = full pay, messy = half, bonus = 1.5x) and the giver texts them. Waits for the Storyteller\'s click.', { job: S('the job\'s id or exact name (read_app deaddrop lists them)'), outcome: E(['done', 'failed', 'cancelled'], 'what happened'), grade: E(['clean', 'messy', 'bonus'], 'for done: how it went'), note: S('what happened, in a line'), ...WHY }, ['job', 'outcome']),
  fn('propose_heat', 'Set the city\'s Heat (0-5, the Twitter Heat strip players see) after a Masquerade breach or when things cool down. Waits for the Storyteller\'s click.', { level: { type: 'number', description: '0 (quiet) to 5 (the city is hunting)' }, note: S('why, in a few words'), ...WHY }, ['level']),
  fn('propose_money', 'Move money in a character\'s bank account (Mojave Mutual): a deposit (pay, a job, a windfall) or a charge (a bribe, a fine, a purchase). The player sees it, so it waits for the Storyteller\'s click.', { who: S('whose account'), how: E(['deposit', 'charge'], 'money in or out'), amount: { type: 'number', description: 'dollars' }, from: S('the payer or merchant as the statement shows it'), note: S('a memo (optional)'), account: E(['checking', 'savings'], 'default checking'), ...WHY }, ['who', 'how', 'amount']),
  fn('propose_event', 'Put an event on the calendar: a meeting, Elysium, a deadline, a party. A GM-only event (private yes) is added at once with Undo; one players see waits for the click.', { text: S('what it is'), date: S('tonight (default), tomorrow, or YYYY-MM-DD'), time: S('HH:MM (optional)'), place: S('where (optional)'), private: E(['no', 'yes'], 'yes = only the GM sees it'), ...WHY }, ['text']),
  fn('propose_time', 'Move the chronicle clock forward: "+30m", "+2h", a time like "23:30", or "dusk" / "dawn". Everyone\'s phones change, so it waits for the click.', { to: S('where the clock goes'), ...WHY }, ['to']),
  fn('propose_weather', 'Change the weather (players see it on their phones; waits for the click), or roll it for the season.', { condition: E(WEATHER, 'the weather'), temp: { type: 'number', description: 'temperature in °F (optional)' }, roll: E(['no', 'yes'], 'yes = roll it instead'), ...WHY }, []),
  fn('propose_grant', 'Hand an Airbnb listing to a character or coterie (they own, rent, mortgage or squat it). Waits for the click.', { listing: S('the listing\'s name'), to: S('the character or coterie'), tenure: E(TENURE, 'how they hold it (default own)'), bills: E(['no', 'yes'], 'put its bills on Lifestyle'), ...WHY }, ['listing', 'to']),
  fn('propose_bill', 'Add, change or drop a recurring bill on a character\'s Lifestyle plan (rent, a phone, a ghoul\'s retainer, protection money). Waits for the click.', { who: S('whose plan'), name: S('the bill'), payee: S('paid to (optional)'), amount: { type: 'number', description: 'dollars each time' }, every: E(BILL_EVERY, 'default month'), remove: E(['no', 'yes'], 'yes = drop this bill'), ...WHY }, ['who', 'name']),
  fn('propose_dm', 'Send a Twitter direct message from a character or a city account to a character. Waits for the click.', { from: S('a character, or a city account\'s name or @handle'), to: S('the character'), text: S('the message, in their voice'), ...WHY }, ['from', 'to', 'text']),
  fn('propose_edit', 'Change some words in place: a line or passage in a journal (book profiles, Lore, GM journals) or a Chronicle Memory section, without rewriting the rest. Read it first, then quote the words exactly as they read now in find, and give the new words in replace (empty replace deletes them). One card per passage. A GM-only journal or Memory changes at once with Undo; a journal players can see waits for the click. Use this, never paste-ready text, when the Storyteller wants a profile, journal or Memory corrected.', { where: E(['journal', 'memory'], 'a journal (default) or a Memory section'), name: S('the journal\'s name, or the Memory section\'s title'), page: S('the page (optional; searched if left out)'), find: S('the words there now, exactly'), replace: S('the new words'), ...WHY }, ['name', 'find', 'replace']),
  fn('propose_session', 'Start tonight\'s session in the Session Runner, built on what you and the Storyteller planned. Use it when they say to start (or ask you to). Put everything you agreed in plan: the opening, scenes, people they meet, reveals, threats, missions, where each character starts, and anything to avoid. Waits for the click; the Runner then writes the outline (a few minutes).', { who: { type: 'array', items: { type: 'string' }, description: 'the player characters playing tonight (leave out for all of them)' }, focus: S('tonight\'s focus in one or two lines'), plan: S('the full plan you agreed, as notes'), hours: { type: 'number', description: 'hours of play (default 4)' }, ...WHY }, ['focus', 'plan']),
  fn('propose_picture', 'Make a picture of a place in Scene Scout (AI image, a few cents each). Waits for the click; the picture lands in Scout for the Storyteller to pick, save or set as the scene. Describe only what a camera sees: the place, the light, the hour, the weather, the details; no story, no names of real brands on signs.', { place: S('the place\'s name'), description: S('what the camera sees, 2-5 sentences'), ...WHY }, ['place', 'description']),
  fn('propose_scene', 'Switch everyone to a Foundry scene (a map or a backdrop) by its name. Waits for the click.', { name: S('the scene\'s name'), ...WHY }, ['name']),
  fn('propose_remove', 'Delete something: an actor, a journal, a map pin, a Dead Drop draft, a Tinder profile, an Airbnb listing, a calendar event or a phone contact. Use the exact name or id. It waits for the Storyteller\'s click, and keeps a copy so Undo can bring it back. Only when the Storyteller asks for it.', { kind: E(REMOVE_KINDS, 'what kind of thing'), name: S('its exact name or id'), owner: S('for a contact: whose phone'), ...WHY }, ['kind', 'name']),
  fn('propose_post', 'Propose a post on Twitter (the city\'s social feed, Nightfeed): by a character (from their own account), by one of the city accounts (give its name or @handle exactly as read_app twitter lists it, and it posts from that account with its picture), or by any other name such as a tourist or a gossip page. Use it to put the city\'s reaction, a rumor or a lead in front of the players.', { by: S('a character\'s name, or an account name'), text: S('the post, as it reads on the feed'), news: E(['no', 'yes'], 'breaking news (accounts only)'), location: S('a location tag (optional)'), when: E(WHEN, 'now (default), scene or time'), scene: S('the scene it waits for, when "scene"'), at: S('a chronicle time, when "time"'), ...WHY }, ['by', 'text']),
  fn('propose_pin', 'Propose a pin on the city map (Nocturne Maps): a place in the real Las Vegas by address or a well-known name. Elysium, feeding grounds, havens, Heat hotspots, danger and the like. A pin only the GM sees (vis gm) is placed at once with Undo; one players can see waits for the click.', { label: S('the name on the map'), where: S('a street address or a well-known place in Las Vegas'), kind: E(PIN_KINDS, 'the kind of pin'), vis: E(PIN_VIS, 'who sees it: gm (default, only the Storyteller), public, coterie'), description: S('what the pin says'), ...WHY }, ['where']),
  fn('propose_chat', 'Propose a message for the players\' chat: read-aloud narration, an SPC\'s line, or a whisper to one player. It is only posted if the Storyteller applies it.', { text: S('what is posted'), speaker: S('an SPC\'s name, or blank for the narrator'), to: E(['everyone', 'gm', 'player'], 'who sees it (default everyone)'), player: S('the player or their character, when to is "player"'), ...WHY }, ['text'])
]

export const ALL_TOOLS = [...LOOKUP_TOOLS, ...PROPOSE_TOOLS]

const LABELS = {
  search_memory: a => `Memory${a.section ? ` › ${a.section}` : a.query ? `: ${a.query}` : ''}`,
  search_cast: a => `Cast${a.query ? `: ${a.query}` : ''}`,
  read_character: a => `Sheet › ${a.name}`,
  read_characters: a => `Sheets › ${(a.names ?? []).slice(0, 4).join(', ')}${(a.names ?? []).length > 4 ? ` +${a.names.length - 4}` : ''}`,
  list_register: () => 'Register',
  read_org: a => `Register › ${a.name}`,
  list_boons: a => `Boons${a.name ? ` › ${a.name}` : ''}`,
  list_threads: a => `Threads${a.query ? `: ${a.query}` : ''}`,
  search_history: a => `History: ${a.query}`,
  search_journals: a => `Journals: ${a.query}`,
  read_journal: a => `Journal › ${a.name}${a.page ? ` › ${a.page}` : ''}`,
  search_rules: a => `Rules: ${a.query}`,
  search_library: a => `Library: ${a.query}`,
  table_now: () => 'The table now',
  read_app: a => `App › ${a.app ?? '?'}${a.name ? `: ${a.name}` : ''}`,
  read_session: () => 'Session Runner',
  read_city_board: a => `City board${a.area ? ` › ${a.area}` : ''}`
}
export const toolLabel = (name, args = {}) => {
  try { return (LABELS[name]?.(args ?? {}) ?? name).slice(0, 80) } catch { return name }
}

// -------------------------------------------------------------- readers

const lc = s => String(s ?? '').toLowerCase().trim()
const cut = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
const val = v => (v && typeof v === 'object' ? Number(v.value) : Number(v)) || 0

/** One actor by name: exact, then starts-with, then contains. */
export function findActor (name) {
  const n = lc(name)
  if (!n) return null
  const all = chronicleActors()
  return all.find(a => lc(a.name) === n) ?? all.find(a => lc(a.name).startsWith(n)) ?? all.find(a => lc(a.name).includes(n)) ?? null
}

const dots = obj => Object.entries(obj ?? {}).map(([k, v]) => [k, val(v)]).filter(([, n]) => n > 0).map(([k, n]) => `${k[0].toUpperCase()}${k.slice(1)} ${n}`).join(', ')

/** The sheet as text, read defensively from WoD5e's data. */
export function sheetText (a) {
  const s = a.system ?? {}
  const h = s.headers ?? {}
  const lines = []
  const clan = a.items.find(i => i.type === 'clan')?.name
  const pred = a.items.find(i => /predator/i.test(i.type))?.name
  lines.push(`${a.name}: ${[a.type === 'spc' ? `SPC (${s.spcType ?? ''})` : a.type, clan, pred && `predator type ${pred}`].filter(Boolean).join(', ')}${a.hasPlayerOwner ? ' (a player\'s character)' : ''}`)
  for (const [k, label] of [['concept', 'Concept'], ['ambition', 'Ambition'], ['desire', 'Desire'], ['sire', 'Sire'], ['domitor', 'Domitor'], ['generation', 'Generation'], ['tenets', 'Chronicle tenets'], ['touchstones', 'Convictions and Touchstones']]) {
    const t = stripHtml(String(h[k] ?? ''))
    if (t) lines.push(`${label}: ${cut(t, 900)}`)
  }
  const track = (label, t) => (t && Number(t.max) ? `${label} ${t.max} (${Number(t.superficial) || 0} superficial, ${Number(t.aggravated) || 0} aggravated)` : '')
  const state = [s.hunger && `Hunger ${val(s.hunger)}`, s.humanity && `Humanity ${val(s.humanity)}${Number(s.humanity?.stains) ? `, ${s.humanity.stains} Stains` : ''}`, track('Health', s.health), track('Willpower', s.willpower), s.blood?.potency !== undefined && `Blood Potency ${Number(s.blood.potency) || 0}`].filter(Boolean)
  if (state.length) lines.push(state.join('; '))
  const attrs = dots(s.attributes)
  if (attrs) lines.push(`Attributes: ${attrs}`)
  const skills = Object.entries(s.skills ?? {}).filter(([, v]) => val(v) > 0).map(([k, v]) => `${k[0].toUpperCase()}${k.slice(1)} ${val(v)}${v?.specialties?.length ? ` (${v.specialties.map(x => x.name ?? x).join(', ')})` : ''}`).join(', ')
  if (skills) lines.push(`Skills: ${skills}`)
  const discs = dots(s.disciplines)
  if (discs) lines.push(`Disciplines: ${discs}`)
  if (s.spcType && s.standarddicepools) {
    const pools = Object.entries(s.standarddicepools).filter(([, v]) => val(v) > 0).map(([k, v]) => `${k} ${val(v)}`).join(', ')
    if (pools) lines.push(`Dice pools: ${pools}`)
  }
  const powers = a.items.filter(i => i.type === 'power').map(i => `${i.name}${i.system?.discipline ? ` (${i.system.discipline} ${i.system.level ?? ''})` : ''}`.trim())
  if (powers.length) lines.push(`Powers: ${powers.join(', ')}`)
  const feats = a.items.filter(i => i.type === 'feature').map(i => `${i.name}${i.system?.featuretype ? ` [${i.system.featuretype}${i.system.points ? ` ${i.system.points}` : ''}]` : ''}`)
  if (feats.length) lines.push(`Merits, flaws and backgrounds: ${feats.join(', ')}`)
  const bio = stripHtml(String(s.biography ?? ''))
  if (bio) lines.push(`Biography: ${cut(bio, 2500)}`)
  const gm = stripHtml(String(s.privatenotes ?? ''))
  if (gm) lines.push(`GM notes (secret): ${cut(gm, 2500)}`)
  return lines.join('\n')
}

function searchMemory ({ query = '', section = '' }) {
  const sections = getSections().filter(s => s.enabled && s.text.trim())
  if (section) {
    const s = sections.find(x => lc(x.title) === lc(section)) ?? sections.find(x => lc(x.title).includes(lc(section)))
    if (s) return `## ${s.title}\n${cut(s.text, 12000)}`
  }
  const items = []
  sections.forEach((s, si) => { for (const p of passages(s.text)) items.push({ text: p.text, title: s.title, key: `${si}:${p.at}`, order: si * 100000 + p.at }) })
  const chosen = pick(query || section, items, { count: 8, maxChars: 8000 })
  const titles = `Sections: ${sections.map(s => s.title).join('; ')}`
  return chosen.length ? `${chosen.map(c => `## ${c.title}\n${c.text}`).join('\n\n')}\n\n${titles}` : `Nothing in the Memory bears on "${query}". ${titles}`
}

function searchCast ({ query = '' }) {
  const cast = castOfWorld()
  const q = lc(query)
  const hits = q ? cast.filter(e => [e.name, e.what, e.place, ...(e.groups ?? [])].some(x => lc(x).includes(q))) : cast
  const list = (hits.length ? hits : cast).slice(0, 60).map(castLine)
  return `${hits.length || !q ? '' : `No one matches "${query}"; everyone:\n`}${list.join('\n') || 'The cast is empty.'}${cast.length > 60 ? `\n(${cast.length - 60} more)` : ''}`
}

function readCharacter ({ name }) {
  const a = findActor(name)
  if (!a) return `No character called "${name}". ${searchCast({ query: '' }).split('\n').slice(0, 40).join('\n')}`
  const entry = castOfWorld({ all: true }).find(e => e.id === a.id)
  return [sheetText(a), entry?.bio && `STORY\n${cut(entry.bio, 4000)}`].filter(Boolean).join('\n\n')
}

/**
 * 0.11: the characters a message names, so their sheets go with it (the model used to ask about things a sheet said).
 * Matches a full name, or a first or last name of 4+ letters that only one character has. At most `max`.
 */
export function namedActors (text, max = 6) {
  const t = ` ${lc(text).replace(/[^a-z0-9' ]+/g, ' ')} `
  if (t.trim().length < 3) return []
  const all = chronicleActors().filter(a => a.name)
  const parts = new Map()
  for (const a of all) {
    for (const w of lc(a.name).replace(/["“”(][^"“”)]*["“”)]/g, ' ').split(/[^a-z0-9']+/).filter(x => x.length >= 4)) parts.set(w, parts.has(w) ? null : a)
  }
  const hit = new Map()
  for (const a of all) {
    const full = lc(a.name).replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (full.length >= 3 && t.includes(` ${full} `)) hit.set(a.id, a)
  }
  for (const [w, a] of parts) if (a && t.includes(` ${w} `)) hit.set(a.id, a)
  return [...hit.values()].slice(0, max)
}

/** Their sheets, for the message. */
export const namedSheets = (text, max = 6) => namedActors(text, max).map(a => readCharacter({ name: a.name })).join('\n\n=====\n\n')

function listRegister () {
  const orgs = getOrgs()
  if (!orgs.length) return 'The Register is empty.'
  return orgs.map(o => `- ${o.name}${o.kindLine ? ` (${o.kindLine})` : ''}: ${standingName(o.standing)} with the coterie${o.clock.label ? `; next move "${o.clock.label}" ${o.clock.filled}/${o.clock.size}${o.clock.filled >= o.clock.size ? ' DUE' : ''}` : ''}${o.wants ? `; wants ${cut(o.wants, 160)}` : ''}`).join('\n')
}

function readOrg ({ name }) {
  const o = getOrgs().find(x => claims(x, name)) ?? getOrgs().find(x => lc(x.name).includes(lc(name)))
  if (!o) return `No organization called "${name}". ${listRegister()}`
  return `# ${o.name} (id ${o.id})\n${recordMarkdown(o, { members: peopleOf(o), boons: boonsOf(getBoons(), namesOf(o)) })}`
}

function listBoons ({ name = '', all = false }) {
  let boons = getBoons()
  if (!all) boons = boons.filter(liveBoon)
  if (name) boons = boons.filter(b => [b.debtor, b.creditor].some(x => lc(x).includes(lc(name))))
  return boons.length ? boons.map(b => `- ${boonLine(b)}`).join('\n') : 'No boons match.'
}

function listThreads ({ status = '', query = '' }) {
  let ts = getThreads()
  ts = status === 'all' ? ts : status ? ts.filter(t => t.status === status) : ts.filter(t => t.status !== 'resolved')
  if (query) {
    const items = ts.map((t, i) => ({ text: `${t.title} ${t.detail} ${t.ties.join(' ')}`, key: t.id, order: i, t }))
    ts = pick(query, items, { count: 12, maxChars: 20000 }).map(x => x.t)
  }
  return ts.length ? ts.map(t => `- [${t.status}] ${t.title} (id ${t.id})${t.ties.length ? ` [${t.ties.join(', ')}]` : ''}${t.detail ? `: ${t.detail}` : ''}`).join('\n') : 'No threads match.'
}

function searchHistory ({ query }) {
  const digest = getDigest()
  const items = []
  getRecaps().filter(r => r.enabled).forEach((r, ri) => { for (const p of passages(r.text)) items.push({ text: p.text, title: r.title, key: `${r.id}:${p.at}`, order: ri * 100000 + p.at }) })
  const chosen = pick(query, items, { count: 6, maxChars: 7000 })
  return [digest && `THE STORY SO FAR\n${cut(digest, 3000)}`, chosen.length ? `FROM THE SESSIONS\n${chosen.map(c => `### ${c.title}\n${c.text}`).join('\n\n')}` : 'No past session bears on that.'].filter(Boolean).join('\n\n')
}

function readJournal ({ name, page = '' }) {
  const all = game.journal?.contents ?? []
  const j = all.find(x => lc(x.name) === lc(name)) ?? all.find(x => lc(x.name).includes(lc(name)))
  if (!j) return `No journal called "${name}".`
  const pages = j.pages.contents.slice().sort((a, b) => a.sort - b.sort)
  const chosen = page ? pages.filter(p => lc(p.name).includes(lc(page))) : pages
  const body = (chosen.length ? chosen : pages).map(p => `## ${p.name}\n${p.type === 'text' ? pageText(p) : `(${p.type} page)`}`).join('\n\n')
  return `# ${j.name}\nPages: ${pages.map(p => p.name).join('; ')}\n\n${cut(body, 14000)}`
}

async function searchRules ({ query }) {
  if (!rulesAvailable()) return 'The rules library (vtm-chronicle-library) is not active. Use your knowledge of V5, and say so.'
  const got = await getRules(query, { ...getSettings().rules, enabled: true, passages: 5, maxChars: 7000 })
  return got.text || 'No rules entry matches.'
}

function tableNow () {
  const snap = tableSnapshot({ parts: TABLE_DEFAULTS })
  return tableText(snap, TABLE_DEFAULTS) || 'Nothing is known about the table right now (no scene, calendar or chat).'
}

/**
 * Run one tool call. Returns { text, card?, label }. A propose_ tool returns a card and tells the model it is waiting
 * for the Storyteller.
 */
export async function runTool (name, args = {}) {
  const a = args && typeof args === 'object' ? args : {}
  const label = toolLabel(name, a)
  if (name.startsWith('propose_')) {
    const card = cardFromTool(name, a)
    if (!card) return { text: `There is no tool called ${name}.`, label }
    let auto = false
    try { auto = autoOK(card.type, card.data, autoFacts(card)) } catch { /* tests without Foundry */ }
    const what = CARD_TYPES[card.type].label
    const text = auto
      ? `The ${what} card applies on its own when you finish this reply; the Storyteller can Undo it. Say in your reply what you did.`
      : `The ${what} card waits for the Storyteller\'s click (${waitReason(card.type, card.data, (() => { try { return autoFacts(card) } catch { return {} } })()) || 'players would see it'}). Nothing has changed yet.`
    return { text, card, label: `Card: ${what}` }
  }
  try {
    let text
    switch (name) {
      case 'search_memory': text = searchMemory(a); break
      case 'search_cast': text = searchCast(a); break
      case 'read_character': text = readCharacter(a); break
      case 'read_characters': text = (Array.isArray(a.names) ? a.names : String(a.names ?? '').split(',')).map(x => String(x).trim()).filter(Boolean).slice(0, 12).map(name => readCharacter({ name })).join('\n\n=====\n\n') || 'Name the characters.'; break
      case 'list_register': text = listRegister(); break
      case 'read_org': text = readOrg(a); break
      case 'list_boons': text = listBoons(a); break
      case 'list_threads': text = listThreads(a); break
      case 'search_history': text = searchHistory(a); break
      case 'search_journals': text = getLore(String(a.query ?? ''), { ...getSettings().lore, passages: 6, maxChars: 8000 }).text || 'No journal passage bears on that.'; break
      case 'read_journal': text = readJournal(a); break
      case 'search_rules': text = await searchRules(a); break
      case 'search_library': text = searchLibrary(String(a.query ?? '')); break
      case 'table_now': text = tableNow(); break
      case 'read_app': text = await readApp(a); break
      case 'read_session': text = readSession(); break
      case 'read_city_board': text = cityText({ area: a.area ?? '', details: !!a.details || !!a.area }); break
      default: text = `There is no tool called ${name}. The tools are: ${ALL_TOOLS.map(t => t.function.name).join(', ')}.`
    }
    return { text, label }
  } catch (err) {
    console.warn(`${MODULE_ID} | ${name}`, err)
    return { text: `The lookup failed: ${err.message}`, label, failed: true }
  }
}
