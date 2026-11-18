// Forge 0.30.0: what the Co-GM sees at the table, in Node.
//   node tests/forge-table-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const MOD = 'vtm-chronicle-forge'

const T = await import('../vtm-chronicle-forge/scripts/table.js')

// --- pure
ok(T.damageLine('Health', { max: 7, superficial: 2, aggravated: 1 }) === 'Health 7, 2 superficial and 1 aggravated', 'damage')
ok(T.damageLine('Health', { max: 4, superficial: 3, aggravated: 1 }).endsWith('(Impaired)') && T.damageLine('Health', { max: 4, aggravated: 4 }).endsWith('(FALLEN: all aggravated)'), 'impaired and fallen')
ok(T.damageLine('Willpower', { max: 5 }) === 'Willpower 5, unhurt' && T.damageLine('x', null) === '', 'unhurt and none')
const mack = { name: 'Mack Ferris', owner: 'Sam', clan: 'Brujah', kind: 'vampire', hunger: 4, health: { max: 7, superficial: 2 }, willpower: { max: 5, superficial: 1 }, humanity: 6, stains: 2, potency: 1 }
const line = T.characterLine(mack)
ok(line.startsWith('Mack Ferris (played by Sam), Brujah; Hunger 4 (close to frenzy') && /Humanity 6 with 2 stains/.test(line) && /Blood Potency 1/.test(line), line)
ok(!/Hunger/.test(T.characterLine({ name: 'Joe', kind: 'mortal', hunger: null })), 'a mortal has no Hunger')

const snap = {
  date: 'Monday, November 16, 2026', hour: '23:40 (deep night)', weather: 'Rain, 61°', mood: 'Elysium tension',
  scene: 'The Larkspur', sceneNote: 'A Toreador salon above a florist.', present: ['Rosa Delacroix', 'Mack Ferris'],
  stage: { active: true, backdrop: 'Salon', shown: ['Rosa Delacroix', 'Mack Ferris'], spotlight: 'Rosa Delacroix', caption: '', title: 'The Auction' },
  heat: { coterie: 'The Night Shift', value: 3, notes: 'A news crew sniffing around.', threats: [{ name: 'Det. Ruiz', status: 'Active', description: 'Connects the bodies.' }] },
  party: [mack],
  combat: { round: 2, turn: 'Mack Ferris', order: [{ name: 'Mack Ferris', health: 'Health 7, 2 superficial' }, { name: 'Thug', defeated: true }] },
  chat: [{ who: 'Sam', text: 'I punch him.' }, { who: 'Mack Ferris', text: 'Brawl', roll: '6d10 = 4' }],
  tonight: ['The coterie arrived at the Larkspur.', 'Rosa offered a boon.']
}
const text = T.tableText(snap)
ok(text.startsWith('AT THE TABLE NOW'), 'heading')
ok(/THE NIGHT\nWhen: Monday, November 16, 2026, 23:40 \(deep night\)\nWeather: Rain, 61°\nScene: The Larkspur \(A Toreador salon above a florist\.\)\nMood \(the music playing\): Elysium tension\nOn the map: Rosa Delacroix, Mack Ferris/.test(text), 'the night')
ok(/MIND'S THEATER[^\n]*\nScene title: The Auction\nBackdrop: Salon\nOn stage: Rosa Delacroix, Mack Ferris\nIn the spotlight: Rosa Delacroix/.test(text), 'the stage')
ok(/MASQUERADE HEAT \(The Night Shift's domain\)\nHeat 3: A news crew[^\n]*\nThreat: Det\. Ruiz \(Active\): Connects the bodies\./.test(text), 'the heat')
ok(/THE COTERIE[^\n]*\n- Mack Ferris/.test(text) && /THE FIGHT \(round 2, Mack Ferris's turn\)\n- Mack Ferris: Health 7, 2 superficial\n- Thug \(down\)/.test(text), 'the coterie and the fight')
ok(/THE LAST LINES OF CHAT[^\n]*\n- Sam: I punch him\.\n- Mack Ferris: Brawl \[6d10 = 4\]/.test(text) && /TONIGHT SO FAR[^\n]*\n- The coterie arrived/.test(text), 'chat and tonight')
const off = T.tableText(snap, { scene: false, chat: false, coterie: true, combat: false, session: false })
ok(!/THE NIGHT|THEATER|HEAT|CHAT|FIGHT|TONIGHT/.test(off) && /THE COTERIE/.test(off), 'parts switched off are left out')
ok(T.tableText({}) === '' && T.tableText({ stage: { active: false, shown: ['x'] } }) === '', 'nothing known, nothing sent; a closed stage is not shown')

// --- what changed
const blocks = T.tableBlocks(text)
ok(Object.keys(blocks).join() === "THE NIGHT,MIND'S THEATER,MASQUERADE HEAT,THE COTERIE,THE FIGHT,THE LAST LINES OF CHAT,TONIGHT SO FAR", `blocks (${Object.keys(blocks)})`)
ok(T.tableChanges(text, text) === '', 'nothing changed, nothing sent')
const later = T.tableText({ ...snap, party: [{ ...mack, hunger: 5 }], combat: null, chat: [...snap.chat, { who: 'GM', text: 'He falls.' }] })
const ch = T.tableChanges(text, later)
ok(/what changed since your last answer/.test(ch) && /THE COTERIE[\s\S]*Hunger 5/.test(ch) && /He falls/.test(ch), 'the changed blocks')
ok(!/THE NIGHT|THEATER/.test(ch) && /THE FIGHT: nothing now/.test(ch), 'unchanged blocks left out; a block that ended is said')
ok(T.tableChanges('', text) === text, 'the first time, everything')

// --- chat lines
ok(JSON.stringify(T.chatLine({ alias: 'Sam', content: '<p>I punch <b>him</b>.</p>' })) === JSON.stringify({ who: 'Sam', text: 'I punch him .', roll: '' }), 'a plain message')
const r = T.chatLine({ alias: 'Mack', content: '<div>2 successes</div>', flavor: 'Strength + Brawl', rolls: [{ formula: '5dv + 1dg', total: 2 }] })
ok(r.text === 'Strength + Brawl' && r.roll === '5dv + 1dg = 2; 2 successes', JSON.stringify(r))

// --- the live world (stand-in Foundry)
const settings = { 'minds-theater.state': { active: true, bg: { name: 'Salon' }, fg: [{ id: 'f1', name: 'Rosa Delacroix', state: 'shown' }, { id: 'f2', name: 'Hidden Guy', state: 'hidden' }], focusId: 'f1', caption: { show: true, text: 'Midnight.' }, transition: { title: 'The Auction' } }, 'vtm-chronicle-ambiance.currentMood': 'm1' }
const coll = arr => Object.assign(arr, { contents: arr, get: id => arr.find(x => x.id === id) })
const actor = (id, name, type, system, owned, items = []) => ({ id, name, type, system, hasPlayerOwner: owned, items: coll(items), testUserPermission: (u) => owned && u.id === 'u1', prototypeToken: {}, flags: {}, getFlag: () => undefined })
const sam = actor('pc', 'Mack Ferris', 'vampire', { hunger: { value: 3 }, health: { max: 7, superficial: 1, aggravated: 0 }, willpower: { max: 5 }, humanity: { value: 7, stains: 0 }, blood: { potency: 1 } }, true, [{ type: 'clan', name: 'Brujah' }])
const npc = actor('n', 'Thug', 'spc', { health: { max: 4, superficial: 4 } }, false)
const live = { id: 'sj', getFlag: (s, k) => (k === 'liveLog' ? [{ text: 'They arrived.' }] : undefined) }
globalThis.game = {
  user: { isGM: true },
  modules: new Map(Object.entries({
    'vtm-chronicle-phone-calendar': { active: true, api: { getCurrentDate: () => new Date(2026, 10, 16, 23, 40), formatDateFull: d => d.toDateString(), formatTime: () => '23:40' } },
    'vtm-chronicle-phone-weather': { active: true, api: { getWeatherDisplay: () => ({ condition: 'Rain', temp: 61 }) } },
    'vtm-chronicle-ambiance': { active: true, api: { getPresets: () => [{ id: 'm1', name: 'Elysium tension' }] } },
    'minds-theater': { active: true }
  })),
  settings: { get: (m, k) => settings[`${m}.${k}`] },
  users: coll([{ id: 'gm', isGM: true, name: 'GM' }, { id: 'u1', isGM: false, name: 'Sam' }]),
  actors: coll([sam, npc]),
  journal: coll([live]),
  combat: { started: true, round: 1, combatant: { name: 'Mack Ferris' }, turns: [{ name: 'Mack Ferris', actor: sam, isDefeated: false }, { name: 'Thug', actor: npc, isDefeated: true }] },
  messages: coll([{ speaker: { alias: 'Sam' }, content: '<p>Hi</p>', rolls: [] }, { speaker: { alias: 'Mack' }, content: '', flavor: 'Dexterity + Athletics', rolls: [{ formula: '4dv', total: 1 }] }, { speaker: { alias: 'X' }, content: '<p></p>', rolls: [] }]),
  coteries: { getCoterie: id => (id === 'c1' ? { name: 'The Night Shift' } : null), getDomain: () => ({ heat: 2, heatNotes: 'A body in the river.', threats: [{ name: 'Ruiz', status: 'Active' }, { name: 'Old', status: 'Resolved' }] }) }
}
globalThis.canvas = { scene: { name: 'The Larkspur', tokens: coll([{ name: 'Rosa', actor: { name: 'Rosa Delacroix' } }]), journal: null } }
const TW = await import('../vtm-chronicle-forge/scripts/table-world.js')
const s = TW.tableSnapshot({ coterieId: 'c1', sessionJournalId: 'sj' })
ok(s.date === new Date(2026, 10, 16).toDateString() && s.hour === '23:40 (deep night)' && s.weather === 'Rain, 61°' && s.mood === 'Elysium tension', `the night (${s.date}, ${s.hour}, ${s.weather}, ${s.mood})`)
ok(s.stage.shown.join() === 'Rosa Delacroix' && s.stage.spotlight === 'Rosa Delacroix' && s.stage.caption === 'Midnight.' && s.stage.title === 'The Auction', 'the stage: only those shown')
ok(s.party.length === 1 && s.party[0].owner === 'Sam' && s.party[0].clan === 'Brujah' && s.party[0].hunger === 3, 'the party')
ok(s.combat.order[1].defeated && /Impaired/.test(s.combat.order[1].health), 'the fight')
ok(s.chat.length === 2 && s.chat[1].roll === '4dv = 1', 'the chat, empty lines dropped')
ok(s.heat.value === 2 && s.heat.threats.length === 1 && s.tonight[0] === 'They arrived.' && s.present.join() === 'Rosa Delacroix', 'heat, tonight, the map')
const none = TW.tableSnapshot({})
ok(!none.heat && !none.tonight, 'no coterie chosen and no session: no heat, no live log')
game.modules.delete('minds-theater')
game.modules.delete('vtm-chronicle-phone-calendar')
const less = TW.tableSnapshot({})
ok(!less.stage && !less.date && less.weather, 'a module that is not there is left out')
const PC = await import('../vtm-chronicle-forge/scripts/prompts-cogm.js')
ok(/AT THE TABLE NOW/.test(PC.cogmSystemPrompt()) && /lines that start with "> "/.test(PC.cogmSystemPrompt()), 'the Co-GM is told to use the table')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
