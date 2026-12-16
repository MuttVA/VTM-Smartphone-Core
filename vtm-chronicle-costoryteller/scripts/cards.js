/**
 * VtM Chronicle Suite — Co-Storyteller: change cards (pure logic)
 *
 * Every change the Co-Storyteller wants to make arrives as a card: its type,
 * the fields the Storyteller can edit, and whether it has been applied or
 * dismissed. The propose_ tools (tools.js) and the JSON fallback both come
 * through cardFromTool. apply.js does the writing, only when Apply is pressed.
 * No Foundry calls here, so it is checked in Node.
 */

import { AREA_IDS, OFFICES, TRUTHS, areaName } from './board.js'

const str = (v, max = 20000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).trim().slice(0, max))
const list = v => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[;\n,]/) : []).map(x => str(x, 160)).filter(Boolean)
const oneOf = (v, options, fallback) => { const k = String(v ?? '').toLowerCase().trim(); return k && options.includes(k) ? k : fallback }

// The Forge's own SPC types and threat tiers (spec-spc.js)
export const SPC_TYPES = ['', 'mortal', 'ghoul', 'vampire', 'hunter', 'werewolf']
export const TIERS = ['', 'minor', 'competent', 'dangerous', 'elite']
export const STANCES = ['', 'ally', 'friendly', 'neutral', 'wary', 'rival', 'enemy']
export const BOON_LEVELS = ['Trivial', 'Minor', 'Major', 'Blood', 'Life']
export const ORG_CATEGORIES = ['', 'sect', 'clan', 'coterie', 'cult', 'hunters', 'mortal', 'other']
export const PLACE_KINDS = ['haven', 'club', 'district', 'landmark', 'business', 'other']
// Dead Drop's job kinds (vtm-chronicle-phone-jobs rules.js JOB_TYPES)
export const JOB_KINDS = ['pickup', 'collect', 'tail', 'retrieve', 'honey', 'message', 'wet', 'cleanup', 'escort', 'protect', 'custom']
export const JOB_BOONS = ['', 'Trivial', 'Minor', 'Major']
// 0.8: the phones and the map. WHEN: send now, when a Foundry scene opens, or at a time on the chronicle clock (Night Desk timed drops)
export const WHEN = ['now', 'scene', 'time']
export const PHONE_HOW = ['text', 'call']
// Nocturne Maps pin kinds and who sees a pin (vtm-chronicle-phone-map map-rules.js KINDS / VISIBILITY)
export const PIN_KINDS = ['pin', 'elysium', 'feeding', 'haven', 'heat', 'business', 'nightlife', 'transit', 'watched', 'danger', 'kill']
export const PIN_VIS = ['gm', 'public', 'coterie', 'private']
export const PORTRAIT = ['pick', 'none']
export const FEED_SETUP = ['', 'auto', 'yes', 'none']
// 1.2.0: Tinder, Twitter, Airbnb, contacts
export const RESONANCES = ['sanguine', 'choleric', 'melancholic', 'phlegmatic', 'animal', 'none']
export const INTENSITIES = ['none', 'fleeting', 'intense', 'acute']
export const LISTING_TYPES = ['haven', 'front', 'club', 'blood']
export const HISTORY = ['none', 'few', 'some', 'lots']
// 1.3.0: everything else the apps can do
export const WEATHER = ['', 'clear', 'partlyCloudy', 'cloudy', 'windy', 'dustStorm', 'heat', 'thunderstorm', 'rain', 'flashFlood', 'smoke', 'snow']
export const TENURE = ['own', 'rent', 'mortgage', 'squat']
export const BILL_EVERY = ['month', 'week', 'year']
export const REMOVE_KINDS = ['actor', 'journal', 'pin', 'job', 'profile', 'listing', 'event', 'contact']
const WHEN_FIELDS = [['when', 'When it goes out (now, when a scene opens, at a time)', 'select', WHEN], ['scene', 'Scene it waits for (when "scene")', 'text'], ['at', 'Chronicle time, e.g. 23:30 (when "time")', 'text']]

/**
 * The card types. fields: [key, label, kind, options?]. kind: 'text' | 'area' | 'select' | 'list' (comma separated) | 'number'.
 * `title` is the card's headline from its data.
 */
export const CARD_TYPES = {
  memory: {
    label: 'Chronicle Memory',
    icon: 'fa-brain',
    tool: 'propose_memory',
    fields: [['title', 'Section', 'text'], ['mode', 'How', 'select', ['append', 'replace', 'new']], ['text', 'Text', 'area']],
    title: d => d.title || 'Memory section'
  },
  thread: {
    label: 'Story thread',
    icon: 'fa-route',
    tool: 'propose_thread',
    fields: [['title', 'Thread', 'text'], ['status', 'Status', 'select', ['open', 'dormant', 'resolved']], ['detail', 'Where it stands', 'area'], ['ties', 'Ties (comma separated)', 'list']],
    title: d => d.title || 'Thread'
  },
  org: {
    label: 'Register',
    icon: 'fa-landmark',
    tool: 'propose_org',
    fields: [['name', 'Organization', 'text'], ['category', 'Kind', 'select', ORG_CATEGORIES], ['kindLine', 'One line', 'text'], ['wants', 'What they want', 'area'], ['face', 'The face they show', 'area'], ['secrets', 'Secret (GM only)', 'area'], ['clockLabel', 'Their next move (clock)', 'text'], ['standing', 'Standing step (-1, 0, +1)', 'number'], ['notes', 'Notes to add', 'area']],
    title: d => d.name || 'Organization'
  },
  boon: {
    label: 'Boon',
    icon: 'fa-handshake',
    tool: 'propose_boon',
    fields: [['debtor', 'Who owes', 'text'], ['creditor', 'Owed to', 'text'], ['level', 'Weight', 'select', BOON_LEVELS], ['what', 'For what', 'text'], ['status', 'Status', 'select', ['owed', 'called', 'paid', 'broken']], ['note', 'Note', 'text']],
    title: d => `${d.debtor || '?'} owes ${d.creditor || '?'}`
  },
  person: {
    label: 'GM note on a character',
    icon: 'fa-user-pen',
    tool: 'propose_person_note',
    fields: [['name', 'Character', 'text'], ['note', 'Note', 'area']],
    title: d => d.name || 'Character'
  },
  npc: {
    label: 'New SPC',
    icon: 'fa-user-secret',
    tool: 'propose_npc',
    fields: [['request', 'Who they are (the Forge builds the sheet from this)', 'area'], ['spcType', 'Type', 'select', SPC_TYPES], ['tier', 'Tier', 'select', TIERS], ['stance', 'Stance to the coterie', 'select', STANCES], ['place', 'Where they are found', 'text'], ['portrait', 'Portrait (pick = choose a face from the portraits drawer)', 'select', PORTRAIT], ['social', 'Nightfeed account (blank = the Forge\'s default)', 'select', FEED_SETUP]],
    title: d => (d.request || 'SPC').split(/[.,:;\n]/)[0].slice(0, 80)
  },
  edit: {
    label: 'Edit words',
    icon: 'fa-pen-to-square',
    tool: 'propose_edit',
    fields: [['where', 'Where', 'select', ['journal', 'memory']], ['name', 'Journal name, or Memory section title', 'text'], ['page', 'Page (optional)', 'text'], ['find', 'The words there now (exactly as they read)', 'area'], ['replace', 'The new words', 'area']],
    title: d => `Edit: ${d.name || '?'}${d.page ? ` › ${d.page}` : ''}`
  },
  journal: {
    label: 'Journal page',
    icon: 'fa-book',
    tool: 'propose_journal',
    fields: [['journal', 'Journal', 'text'], ['page', 'Page', 'text'], ['mode', 'How', 'select', ['replace', 'append']], ['text', 'Text (markdown)', 'area']],
    title: d => `${d.journal || 'Journal'}${d.page ? ` › ${d.page}` : ''}`
  },
  board: {
    label: 'City board',
    icon: 'fa-city',
    tool: 'propose_board',
    fields: [['area', 'Area', 'select', AREA_IDS], ['name', 'Name', 'text'], ['status', 'Status', 'select', ['idea', 'agreed']], ['office', 'Court office', 'select', ['', ...OFFICES]], ['when', 'When (timeline)', 'text'], ['truth', 'Is the rumor true?', 'select', TRUTHS], ['summary', 'In a line or two', 'area'], ['detail', 'Detail', 'area'], ['ties', 'Ties (comma separated)', 'list']],
    title: d => `${areaName(d.area)}: ${d.office ? `${d.office} ` : ''}${d.name || '?'}`
  },
  place: {
    label: 'Forge Lore place',
    icon: 'fa-location-dot',
    tool: 'propose_place',
    fields: [['name', 'Place', 'text'], ['subtype', 'Kind', 'select', PLACE_KINDS], ['memory', 'Also in the Memory', 'select', ['yes', 'no']], ['summary', 'In a line or two', 'area'], ['description', 'Description', 'area'], ['atmosphere', 'Atmosphere', 'area'], ['holder', 'Who holds it', 'text'], ['feeding', 'Feeding and the Masquerade', 'area'], ['secrets', 'Secrets (GM only)', 'area']],
    title: d => d.name || 'Place'
  },
  job: {
    label: 'Dead Drop job',
    icon: 'fa-envelope',
    tool: 'propose_job',
    fields: [['giver', 'From (the SPC who offers it)', 'text'], ['type', 'Kind of job', 'select', JOB_KINDS], ['title', 'Job name', 'text'], ['pitch', 'The text they send', 'area'], ['place', 'Where', 'text'], ['cash', 'Pay in dollars', 'number'], ['boon', 'Plus a boon', 'select', JOB_BOONS], ['offerTo', 'Offer to (comma separated; blank = the open board)', 'list'], ['brief', 'What the crew learns once in', 'area'], ['steps', 'Steps (one per line or comma separated)', 'list'], ['risk', 'Risk 1-5 (0 = the job kind\'s own)', 'number'], ['deadline', 'Deadline (e.g. before 3 AM)', 'text'], ['crewMax', 'Crew size (0 = 1)', 'number'], ['secret', 'What is really going on (GM only)', 'area'], ['send', 'Offer it to the players now', 'select', ['no', 'yes']], ['id', 'Or: an existing draft\'s id, to send that one', 'text']],
    title: d => (d.id && !d.title ? `Send job ${d.id}` : `${d.giver ? `${d.giver}: ` : ''}${d.title || 'a job'}`)
  },
  settle: {
    label: 'Settle a Dead Drop job',
    icon: 'fa-flag-checkered',
    tool: 'propose_job_result',
    outward: true,
    fields: [['job', 'Job (its id or exact name)', 'text'], ['outcome', 'Outcome', 'select', ['done', 'failed', 'cancelled']], ['grade', 'How it went (done only: clean pays in full, messy half, bonus 1.5x)', 'select', ['clean', 'messy', 'bonus']], ['note', 'What happened (the giver\'s last word)', 'area']],
    title: d => `${d.job || 'A job'}: ${d.outcome}`
  },
  heat: {
    label: 'Heat',
    icon: 'fa-fire',
    tool: 'propose_heat',
    outward: true,
    fields: [['level', 'Heat 0-5', 'number'], ['note', 'Why (shown on the Heat strip)', 'text']],
    title: d => `Heat ${d.level}`
  },
  money: {
    label: 'Bank money',
    icon: 'fa-building-columns',
    tool: 'propose_money',
    outward: true,
    fields: [['who', 'Whose account', 'text'], ['how', 'Money in or out', 'select', ['deposit', 'charge']], ['amount', 'Amount ($)', 'number'], ['from', 'Shown as (payer or merchant)', 'text'], ['note', 'Memo', 'text'], ['account', 'Account', 'select', ['checking', 'savings']]],
    title: d => `${d.how === 'charge' ? '−' : '+'}$${Number(d.amount || 0).toLocaleString('en-US')} ${d.who || '?'}`
  },
  event: {
    label: 'Calendar event',
    icon: 'fa-calendar-plus',
    tool: 'propose_event',
    fields: [['text', 'What', 'text'], ['date', 'Date (blank = tonight, tomorrow, or YYYY-MM-DD)', 'text'], ['time', 'Time (HH:MM, optional)', 'text'], ['place', 'Where (optional)', 'text'], ['private', 'Only the GM sees it', 'select', ['no', 'yes']]],
    title: d => d.text || 'Event'
  },
  time: {
    label: 'Chronicle clock',
    icon: 'fa-clock',
    tool: 'propose_time',
    outward: true,
    fields: [['to', 'Move the clock (+30m, +2h, 23:30, dusk, dawn)', 'text']],
    title: d => `Clock → ${d.to || '?'}`
  },
  weather: {
    label: 'Weather',
    icon: 'fa-cloud-bolt',
    tool: 'propose_weather',
    outward: true,
    fields: [['condition', 'Weather (blank = keep)', 'select', WEATHER], ['temp', 'Temperature °F (blank = keep)', 'text'], ['roll', 'Or roll it for the season', 'select', ['no', 'yes']]],
    title: d => (d.roll === 'yes' ? 'Roll the weather' : `Weather: ${[d.condition, d.temp && `${d.temp}°F`].filter(Boolean).join(', ') || '?'}`)
  },
  grant: {
    label: 'Give a place',
    icon: 'fa-key',
    tool: 'propose_grant',
    outward: true,
    fields: [['listing', 'Airbnb listing', 'text'], ['to', 'To (a character or coterie)', 'text'], ['tenure', 'How they hold it', 'select', TENURE], ['bills', 'Put its bills on Lifestyle', 'select', ['no', 'yes']]],
    title: d => `${d.listing || '?'} → ${d.to || '?'}`
  },
  bill: {
    label: 'Lifestyle bill',
    icon: 'fa-file-invoice-dollar',
    tool: 'propose_bill',
    outward: true,
    fields: [['who', 'Whose plan', 'text'], ['name', 'Bill', 'text'], ['payee', 'Paid to', 'text'], ['amount', 'Amount ($)', 'number'], ['every', 'Every', 'select', BILL_EVERY], ['remove', 'Remove this bill instead', 'select', ['no', 'yes']]],
    title: d => `${d.remove === 'yes' ? 'Drop ' : ''}${d.name || 'Bill'} (${d.who || '?'})`
  },
  dm: {
    label: 'Twitter DM',
    icon: 'fa-envelope-open-text',
    tool: 'propose_dm',
    outward: true,
    fields: [['from', 'From (a character or city account)', 'text'], ['to', 'To (a character)', 'text'], ['text', 'The message', 'area']],
    title: d => `DM ${d.from || '?'} → ${d.to || '?'}`
  },
  scene: {
    label: 'Switch scene',
    icon: 'fa-map',
    tool: 'propose_scene',
    outward: true,
    fields: [['name', 'Foundry scene', 'text']],
    title: d => `Scene: ${d.name || '?'}`
  },
  session: {
    label: 'Start the session',
    icon: 'fa-book-skull',
    tool: 'propose_session',
    outward: true,
    fields: [['who', 'Who plays (comma separated; blank = every player character)', 'list'], ['focus', 'Tonight\'s focus (one or two lines)', 'text'], ['plan', 'What we planned (the outline is built on it)', 'area'], ['hours', 'Hours of play', 'number']],
    title: d => `Start the session${d.focus ? `: ${d.focus.slice(0, 60)}` : ''}`
  },
  picture: {
    label: 'Picture this place',
    icon: 'fa-image',
    tool: 'propose_picture',
    outward: true,
    fields: [['place', 'Place', 'text'], ['description', 'What the camera sees', 'area']],
    title: d => `Picture: ${d.place || '?'}`
  },
  remove: {
    label: 'Delete',
    icon: 'fa-trash-can',
    tool: 'propose_remove',
    outward: true,
    fields: [['kind', 'What kind', 'select', REMOVE_KINDS], ['name', 'Name (or id)', 'text'], ['owner', 'Whose phone (contacts only)', 'text']],
    title: d => `Delete ${d.kind}: ${d.name || '?'}`
  },
  sheet: {
    label: 'Sheet edit',
    icon: 'fa-pen-ruler',
    tool: 'propose_sheet_edit',
    fields: [['name', 'Character', 'text'], ['changes', 'Changes, one per line (Hunger = 3, Potence +1, Health aggravated = 2, Ambition = …, Add: Bond Famulus, Remove: Prey Exclusion)', 'area'], ['revise', 'Then open the Forge\'s Revise window (for powers, merits, a rewrite)', 'select', ['no', 'yes']], ['reviseNote', 'What Revise should do', 'area']],
    title: d => `${d.name || 'Someone'}'s sheet`
  },
  profile: {
    label: 'Tinder profile',
    icon: 'fa-fire-flame-curved',
    tool: 'propose_tinder_profile',
    fields: [['name', 'First name', 'text'], ['age', 'Age', 'number'], ['job', 'Job', 'text'], ['area', 'Area of the city', 'text'], ['bio', 'Bio', 'area'], ['prompts', 'Prompts (Question? Answer | Question? Answer)', 'text'], ['opener', 'Their opening line', 'text'], ['intent', 'Looking for', 'text'], ['resonance', 'Resonance', 'select', RESONANCES], ['intensity', 'Intensity', 'select', INTENSITIES], ['forActors', 'Only shown to (comma separated; blank = everyone)', 'list'], ['interest', 'How interested in the player, 0-100 (GM only; 0 = 60)', 'number'], ['replyMode', 'Their replies (auto = written for you, gm = you answer)', 'select', ['auto', 'gm']], ['secret', 'Their secret (GM only)', 'area'], ['live', 'Live in the app (— = new ones hidden, existing ones as they are)', 'select', ['', 'no', 'yes']]],
    title: d => `${d.name || 'Someone'}${d.age ? `, ${d.age}` : ''}`
  },
  account: {
    label: 'Twitter account',
    icon: 'fa-hashtag',
    tool: 'propose_social_account',
    outward: true,
    fields: [['name', 'Character', 'text'], ['notes', 'How the account looks and posts', 'area'], ['history', 'Post history to write', 'select', HISTORY]],
    title: d => `${d.name || 'Someone'} on Twitter`
  },
  listing: {
    label: 'Airbnb listing',
    icon: 'fa-house-chimney',
    tool: 'propose_listing',
    fields: [['name', 'Name', 'text'], ['type', 'Kind', 'select', LISTING_TYPES], ['area', 'Area', 'text'], ['address', 'Address', 'text'], ['blurb', 'The listing text', 'area'], ['price', 'Buy price ($, 0 = not for sale)', 'number'], ['rent', 'Rent ($, 0 = not for rent)', 'number'], ['rentEvery', 'Rent every', 'select', ['month', 'week']], ['haven', 'Haven dots', 'number'], ['herd', 'Herd dots', 'number'], ['host', 'Host (an SPC, optional)', 'text'], ['hidden', 'Hidden from players (— = new ones hidden, existing ones as they are)', 'select', ['', 'yes', 'no']]],
    title: d => d.name || 'Listing'
  },
  contact: {
    label: 'Phone contact',
    icon: 'fa-address-book',
    tool: 'propose_contact',
    outward: true,
    fields: [['owner', 'In whose phone (a player character)', 'text'], ['name', 'Contact (an existing character)', 'text'], ['shownAs', 'Saved as (blank = their name)', 'text'], ['notes', 'Note on the contact', 'area'], ['remove', 'Remove them from the phone instead', 'select', ['no', 'yes']]],
    title: d => `${d.name || '?'} in ${d.owner || '?'}'s phone`
  },
  phone: {
    label: 'Text or call on a phone',
    icon: 'fa-mobile-screen',
    tool: 'propose_phone',
    outward: true,
    fields: [['from', 'From (the SPC)', 'text'], ['to', 'To (a player character)', 'text'], ['how', 'Text or call (a call nobody answers leaves the words as a voicemail)', 'select', PHONE_HOW], ['text', 'The message, exactly as it appears', 'area'], ...WHEN_FIELDS],
    title: d => `${d.from || '?'} ${d.how === 'call' ? 'calls' : 'texts'} ${d.to || '?'}`
  },
  post: {
    label: 'Nightfeed post',
    icon: 'fa-hashtag',
    tool: 'propose_post',
    outward: true,
    fields: [['by', 'Posted by (a character, a city account by name or @handle, or any other name)', 'text'], ['text', 'The post', 'area'], ['news', 'Breaking news (accounts only)', 'select', ['no', 'yes']], ['location', 'Location tag', 'text'], ['image', 'Picture (a file path or URL, optional; sent now only)', 'text'], ...WHEN_FIELDS],
    title: d => `${d.by || 'Someone'} posts`
  },
  pin: {
    label: 'Map pin',
    icon: 'fa-map-pin',
    tool: 'propose_pin',
    fields: [['label', 'Name on the map', 'text'], ['where', 'Address or place in the city (found on the map for you)', 'text'], ['kind', 'Kind of pin', 'select', PIN_KINDS], ['vis', 'Who sees it (gm = only you)', 'select', PIN_VIS], ['description', 'What the pin says', 'area']],
    title: d => d.label || d.where || 'Pin'
  },
  chat: {
    label: 'To the players\' chat',
    icon: 'fa-comment-dots',
    tool: 'propose_chat',
    fields: [['text', 'Text', 'area'], ['speaker', 'Speaker (blank = the narrator)', 'text'], ['to', 'Who sees it', 'select', ['everyone', 'gm', 'player']], ['player', 'Player or character (when "player")', 'text']],
    title: d => (d.speaker ? `${d.speaker} says` : 'Read aloud')
  }
}

export const TOOL_TO_TYPE = Object.fromEntries(Object.entries(CARD_TYPES).map(([type, t]) => [t.tool, type]))

/** A card's data in its one shape for its type. */
export function normalizeData (type, raw = {}) {
  const r = raw ?? {}
  switch (type) {
    case 'memory': return { title: str(r.title ?? r.section, 160), mode: oneOf(r.mode, ['append', 'replace', 'new'], 'append'), text: str(r.text) }
    case 'thread': return { id: str(r.id, 40), title: str(r.title, 200), status: oneOf(r.status, ['open', 'dormant', 'resolved'], 'open'), detail: str(r.detail, 1500), ties: list(r.ties).slice(0, 12) }
    case 'org': {
      const step = Math.sign(Math.round(Number(r.standing) || 0))
      return { id: str(r.id, 40), name: str(r.name, 120), category: oneOf(r.category, ORG_CATEGORIES, ''), kindLine: str(r.kindLine ?? r.kind_line, 200), wants: str(r.wants, 2000), face: str(r.face, 1200), secrets: str(r.secrets ?? r.secret, 2000), clockLabel: str(r.clockLabel ?? r.clock_label ?? r.clock, 200), standing: step, notes: str(r.notes, 4000) }
    }
    case 'boon': return { id: str(r.id, 40), debtor: str(r.debtor, 120), creditor: str(r.creditor, 120), level: BOON_LEVELS.find(l => l.toLowerCase() === str(r.level, 20).toLowerCase()) ?? 'Minor', what: str(r.what, 600), status: oneOf(r.status, ['owed', 'called', 'paid', 'broken'], 'owed'), note: str(r.note, 600) }
    case 'person': return { name: str(r.name, 120), note: str(r.note, 4000) }
    case 'npc': return { request: str(r.request ?? r.description, 4000), spcType: oneOf(r.spcType ?? r.type, SPC_TYPES, ''), tier: oneOf(r.tier, TIERS, ''), stance: oneOf(r.stance, STANCES, ''), place: str(r.place, 200), portrait: oneOf(r.portrait, PORTRAIT, 'pick'), social: oneOf(r.social ?? r.nightfeed, FEED_SETUP, '') }
    case 'phone': return { from: str(r.from, 120), to: str(r.to, 120), how: oneOf(r.how, PHONE_HOW, 'text'), text: str(r.text ?? r.message, 2000), ...whenOf(r) }
    case 'post': return { by: str(r.by ?? r.from ?? r.author, 120), text: str(r.text, 2000), news: oneOf(r.news ?? (r.breaking === true ? 'yes' : r.breaking), ['no', 'yes'], 'no'), location: str(r.location, 60), image: str(r.image, 500), ...whenOf(r) }
    case 'pin': return { label: str(r.label ?? r.name, 120), where: str(r.where ?? r.address ?? r.place, 200), kind: oneOf(r.kind, PIN_KINDS, 'pin'), vis: oneOf(r.vis ?? r.visibility, PIN_VIS, 'gm'), description: str(r.description, 1000) }
    case 'journal': return { journal: str(r.journal, 160), page: str(r.page, 160), mode: oneOf(r.mode, ['replace', 'append'], 'replace'), text: str(r.text) }
    case 'board': return { id: str(r.id, 40), area: oneOf(r.area, AREA_IDS, 'spcs'), name: str(r.name, 160), status: oneOf(r.status, ['idea', 'agreed'], 'idea'), office: OFFICES.find(o => o.toLowerCase() === str(r.office, 40).toLowerCase()) ?? '', when: str(r.when, 80), truth: oneOf(r.truth, TRUTHS, ''), summary: str(r.summary, 600), detail: str(r.detail, 6000), ties: list(r.ties).slice(0, 16) }
    case 'place': return { name: str(r.name, 120), subtype: oneOf(r.subtype ?? r.kind, PLACE_KINDS, 'other'), memory: oneOf(r.memory, ['yes', 'no'], 'yes'), summary: str(r.summary, 600), description: str(r.description, 4000), atmosphere: str(r.atmosphere, 2000), holder: str(r.holder, 400), feeding: str(r.feeding, 2000), secrets: str(r.secrets, 3000) }
    case 'job': return { giver: str(r.giver ?? r.from, 120), type: oneOf(r.type ?? r.kind, JOB_KINDS, 'custom'), title: str(r.title, 80), pitch: str(r.pitch ?? r.text, 600), place: str(r.place ?? r.where, 160), cash: Math.max(0, Math.round(Number(String(r.cash ?? r.pay ?? 0).replace(/[$,]/g, '')) || 0)), boon: JOB_BOONS.find(b => b.toLowerCase() === str(r.boon, 20).toLowerCase()) ?? '', offerTo: list(r.offerTo ?? r.offer_to ?? r.to).slice(0, 8), brief: str(r.brief, 1200), steps: list(r.steps).slice(0, 8), risk: clampN(r.risk, 0, 5), deadline: str(r.deadline, 60), crewMax: clampN(r.crewMax ?? r.crew, 0, 6), secret: str(r.secret, 1200), send: yesNo(r.send ?? r.offer, 'no'), id: str(r.id ?? r.jobId, 40) }
    case 'settle': return { job: str(r.job ?? r.id ?? r.title, 120), outcome: oneOf(r.outcome, ['done', 'failed', 'cancelled'], 'done'), grade: oneOf(r.grade, ['clean', 'messy', 'bonus'], 'clean'), note: str(r.note, 600) }
    case 'heat': return { level: clampN(r.level ?? r.heat, 0, 5), note: str(r.note ?? r.why, 200) }
    case 'money': return { who: str(r.who ?? r.name ?? r.to, 120), how: oneOf(r.how ?? r.kind, ['deposit', 'charge'], Number(r.amount) < 0 ? 'charge' : 'deposit'), amount: Math.abs(Math.round(Number(String(r.amount ?? 0).replace(/[$,]/g, '')) || 0)), from: str(r.from ?? r.payer ?? r.merchant, 80), note: str(r.note ?? r.memo, 120), account: oneOf(r.account, ['checking', 'savings'], 'checking') }
    case 'event': return { text: str(r.text ?? r.what ?? r.title, 200), date: str(r.date, 20), time: str(r.time, 10), place: str(r.place ?? r.where, 80), private: yesNo(r.private, 'no') }
    case 'time': return { to: str(r.to ?? r.time ?? r.advance, 40) }
    case 'weather': return { condition: (WEATHER.find(w => w.toLowerCase() === str(r.condition ?? r.weather, 30).toLowerCase().replace(/[^a-z]/g, '')) ?? ''), temp: str(r.temp ?? r.temperature, 6).replace(/[^0-9-]/g, ''), roll: yesNo(r.roll, 'no') }
    case 'grant': return { listing: str(r.listing ?? r.place, 80), to: str(r.to ?? r.owner, 120), tenure: oneOf(r.tenure, TENURE, 'own'), bills: yesNo(r.bills, 'no') }
    case 'bill': return { who: str(r.who ?? r.name, 120), name: str(r.bill ?? r.title ?? (r.who ? r.name : ''), 60), payee: str(r.payee, 80), amount: Math.max(0, Number(String(r.amount ?? 0).replace(/[$,]/g, '')) || 0), every: oneOf(r.every, BILL_EVERY, 'month'), remove: yesNo(r.remove, 'no') }
    case 'dm': return { from: str(r.from, 120), to: str(r.to, 120), text: str(r.text ?? r.message, 1000) }
    case 'scene': return { name: str(r.name ?? r.scene, 160) }
    case 'edit': return { where: oneOf(r.where ?? r.kind, ['journal', 'memory'], r.section ? 'memory' : 'journal'), name: str(r.name ?? r.journal ?? r.section ?? r.title, 160), page: str(r.page, 160), find: str(r.find ?? r.old ?? r.from, 4000), replace: str(r.replace ?? r.new ?? r.to ?? r.with, 6000) }
    case 'session': return { who: list(r.who ?? r.players ?? r.pcs).slice(0, 12), focus: str(r.focus, 600), plan: str(r.plan ?? r.brief ?? r.notes, 8000), hours: Number(r.hours) > 0 ? clampN(r.hours, 1, 12) : 4 }
    case 'picture': return { place: str(r.place ?? r.name ?? r.title, 120), description: str(r.description ?? r.prompt ?? r.text, 1500) }
    case 'remove': return { kind: oneOf(r.kind ?? r.type, REMOVE_KINDS, 'actor'), name: str(r.name ?? r.id, 160), owner: str(r.owner, 120) }
    case 'sheet': return { name: str(r.name ?? r.character, 120), changes: str(Array.isArray(r.changes) ? r.changes.join('\n') : r.changes, 3000), revise: yesNo(r.revise, 'no'), reviseNote: str(r.reviseNote ?? r.revise_note, 1500) }
    case 'profile': return { name: str(r.name, 40), age: Number(r.age) ? clampN(r.age, 18, 99) : 25, job: str(r.job, 60), area: str(r.area, 50), bio: str(r.bio, 400), prompts: promptsText(r.prompts), opener: str(r.opener, 200), intent: str(r.intent, 40), resonance: oneOf(r.resonance, RESONANCES, 'none'), intensity: oneOf(r.intensity, INTENSITIES, 'none'), forActors: list(r.forActors ?? r.for ?? r.shownTo).slice(0, 12), interest: clampN(r.interest, 0, 100), replyMode: oneOf(r.replyMode ?? r.reply_mode, ['auto', 'gm'], 'auto'), secret: str(r.secret, 800), live: r.live == null && r.active == null ? '' : yesNo(r.live ?? r.active, '') }
    case 'account': return { name: str(r.name ?? r.character, 120), notes: str(r.notes ?? r.look, 1500), history: oneOf(r.history, HISTORY, 'some') }
    case 'listing': return { name: str(r.name, 80), type: oneOf(r.type ?? r.kind, LISTING_TYPES, 'haven'), area: str(r.area, 60), address: str(r.address, 160), blurb: str(r.blurb ?? r.text, 500), price: clampN(String(r.price ?? 0).replace(/[$,]/g, ''), 0, 1e9), rent: clampN(String(r.rent ?? 0).replace(/[$,]/g, ''), 0, 1e8), rentEvery: oneOf(r.rentEvery, ['month', 'week'], 'month'), haven: clampN(r.haven, 0, 5), herd: clampN(r.herd, 0, 5), host: str(r.host, 120), hidden: r.hidden == null ? '' : yesNo(r.hidden, '') }
    case 'contact': return { owner: str(r.owner ?? r.phone ?? r.pc, 120), name: str(r.name ?? r.contact, 120), shownAs: str(r.shownAs ?? r.shown_as, 60), notes: str(r.notes ?? r.note, 600), remove: yesNo(r.remove, 'no') }
    case 'chat': return { text: str(r.text, 6000), speaker: str(r.speaker, 120), to: oneOf(r.to, ['everyone', 'gm', 'player'], 'everyone'), player: str(r.player, 120) }
    default: return {}
  }
}

/** What's missing before a card can be applied ('' when it is ready). */
export function cardProblem (type, d) {
  switch (type) {
    case 'memory': return !d.title ? 'Name the section.' : !d.text ? 'Write the text.' : ''
    case 'thread': return d.title ? '' : 'Name the thread.'
    case 'org': return d.name ? '' : 'Name the organization.'
    case 'boon': return d.debtor && d.creditor ? '' : 'Say who owes whom.'
    case 'person': return !d.name ? 'Name the character.' : !d.note ? 'Write the note.' : ''
    case 'npc': return d.request ? '' : 'Describe the SPC.'
    case 'journal': return !d.journal ? 'Name the journal.' : !d.text ? 'Write the text.' : ''
    case 'board': return d.name ? '' : 'Name it.'
    case 'place': return d.name ? '' : 'Name the place.'
    case 'job': return d.id ? (d.send === 'yes' ? '' : 'Set send to yes to send that draft.') : !d.giver ? 'Say which SPC offers it.' : !d.title && !d.pitch ? 'Write the job.' : ''
    case 'settle': return d.job ? '' : 'Name the job.'
    case 'heat': return ''
    case 'phone': return !d.from || !d.to ? 'Say who it is from and to.' : !d.text && d.how === 'text' ? 'Write the message.' : whenProblem(d)
    case 'post': return !d.text && !d.image ? 'Write the post.' : whenProblem(d)
    case 'pin': return !d.where ? 'Say where it is.' : ''
    case 'money': return !d.who ? 'Name whose account.' : !d.amount ? 'Give the amount.' : ''
    case 'event': return d.text ? '' : 'Say what happens.'
    case 'time': return d.to ? '' : 'Say where the clock goes.'
    case 'weather': return d.roll === 'yes' || d.condition || d.temp ? '' : 'Pick the weather.'
    case 'grant': return d.listing && d.to ? '' : 'Name the listing and who gets it.'
    case 'bill': return !d.who || !d.name ? 'Name whose plan and the bill.' : d.remove !== 'yes' && !d.amount ? 'Give the amount.' : ''
    case 'dm': return d.from && d.to && d.text ? '' : 'Say from, to and the message.'
    case 'scene': return d.name ? '' : 'Name the scene.'
    case 'edit': return !d.name ? 'Name the journal or Memory section.' : !d.find ? 'Quote the words to change.' : ''
    case 'session': return d.focus || d.plan ? '' : 'Say what tonight is about.'
    case 'picture': return d.description || d.place ? '' : 'Describe the place.'
    case 'remove': return d.name ? '' : 'Name what to delete.'
    case 'sheet': return !d.name ? 'Name the character.' : !d.changes && d.revise !== 'yes' ? 'Write the changes.' : ''
    case 'profile': return d.name ? '' : 'Name them.'
    case 'account': return d.name ? '' : 'Name the character.'
    case 'listing': return d.name ? '' : 'Name the place.'
    case 'contact': return !d.owner || !d.name ? 'Say whose phone and which contact.' : ''
    case 'chat': return !d.text ? 'Write the text.' : d.to === 'player' && !d.player ? 'Name the player or character.' : ''
    default: return 'Unknown card.'
  }
}

const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)))
const yesNo = (v, fallback) => (v === true ? 'yes' : v === false ? 'no' : oneOf(v, ['yes', 'no'], fallback))
/** Tinder prompts as "Q? A | Q? A" (the card's one-line form), from an array of {q, a} or text. */
function promptsText (v) {
  if (Array.isArray(v)) return v.map(x => (typeof x === 'string' ? x : `${str(x?.q, 60)} ${str(x?.a, 160)}`.trim())).filter(Boolean).slice(0, 3).join(' | ').slice(0, 700)
  return str(v, 700)
}
/** "Q? A | Q? A" back into Tinder's [{ q, a }]. */
export function promptsOf (text = '') {
  return String(text ?? '').split('|').map(x => x.trim()).filter(Boolean).slice(0, 3).map(x => {
    const i = x.indexOf('?')
    return i > 0 ? { q: x.slice(0, i + 1).trim().slice(0, 60), a: x.slice(i + 1).trim().slice(0, 160) } : { q: 'About me', a: x.slice(0, 160) }
  }).filter(p => p.a)
}

function whenOf (r) {
  const scene = str(r.scene, 120)
  const at = str(r.at ?? r.time, 40)
  return { when: oneOf(r.when, WHEN, scene ? 'scene' : at ? 'time' : 'now'), scene, at }
}
const whenProblem = d => (d.when === 'scene' && !d.scene ? 'Name the scene it waits for.' : d.when === 'time' && !d.at ? 'Give the chronicle time.' : '')

/**
 * A chronicle time typed on a card, as epoch ms. `now` is the chronicle clock's now (ms).
 * "23:30", "11:30 pm", "1am" = the next time the clock reaches it; "+45m" / "+2h" = from now;
 * a full date ("2024-10-31 22:00") as written. null when it can't be read.
 */
export function parseWhen (text, now) {
  const t = String(text ?? '').trim().toLowerCase()
  if (!t || !Number.isFinite(now)) return null
  const rel = /^\+\s*(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hrs?|hours?)$/.exec(t)
  if (rel) return now + Number(rel[1]) * (rel[2].startsWith('h') ? 3600000 : 60000)
  const hm = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/.exec(t)
  if (hm) {
    let h = Number(hm[1])
    const m = Number(hm[2] ?? 0)
    if (hm[3]?.startsWith('p') && h < 12) h += 12
    if (hm[3]?.startsWith('a') && h === 12) h = 0
    if (h > 23 || m > 59 || (!hm[2] && !hm[3])) return null
    const d = new Date(now)
    d.setHours(h, m, 0, 0)
    if (d.getTime() <= now) d.setDate(d.getDate() + 1)
    return d.getTime()
  }
  const full = Date.parse(t.replace(' ', 'T'))
  return Number.isFinite(full) ? full : null
}

let seq = 0
const newId = () => `c${Date.now().toString(36)}${(seq++).toString(36)}`

/** A new card from a propose_ tool call, or null when the tool isn't one. */
export function cardFromTool (tool, args = {}) {
  const type = TOOL_TO_TYPE[tool]
  if (!type) return null
  return { id: newId(), type, data: normalizeData(type, args), why: str(args?.why, 400), status: 'pending', result: '' }
}

/** A blank card of a type (the Storyteller's own "+ card"). */
export function blankCard (type, data = {}, { why = '', link = null } = {}) {
  if (!CARD_TYPES[type]) return null
  return { id: newId(), type, data: normalizeData(type, data), why, status: 'pending', result: '', ...(link ? { link } : {}) }
}

/** A card's data from the form's values (strings), back in shape. */
export function cardFromForm (card, values = {}) {
  const t = CARD_TYPES[card.type]
  const next = { ...card.data }
  for (const [key, , kind] of t.fields) {
    if (!(key in values)) continue
    next[key] = kind === 'list' ? list(values[key]) : values[key]
  }
  return { ...card, data: normalizeData(card.type, next) }
}

/**
 * The line the next turn tells the model, so it knows what the Storyteller did with its cards:
 * "APPLIED: Story thread "The ledger" (updated). DISMISSED: Boon "Ned owes Rosa"."
 */
export function cardOutcomes (cards = []) {
  const done = cards.filter(c => c.status === 'applied' && !c.told)
  const gone = cards.filter(c => c.status === 'dismissed' && !c.told)
  if (!done.length && !gone.length) return ''
  const name = c => `${CARD_TYPES[c.type]?.label ?? c.type} "${CARD_TYPES[c.type]?.title(c.data) ?? ''}"`
  const parts = []
  if (done.length) parts.push(`APPLIED by the Storyteller: ${done.map(c => `${name(c)}${c.result ? ` (${c.result})` : ''}`).join('; ')}.`)
  if (gone.length) parts.push(`DISMISSED by the Storyteller (don't propose these again unless asked): ${gone.map(name).join('; ')}.`)
  return parts.join(' ')
}
