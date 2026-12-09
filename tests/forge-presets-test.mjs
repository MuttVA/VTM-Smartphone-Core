// Forge 0.46.0: instruction presets (presets.js), in Node.
//   node tests/forge-presets-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const P = await import('../vtm-chronicle-forge/scripts/presets.js')
const fs = await import('node:fs')

// normalizing
const p = P.normalizePreset({ name: ' Grim ', main: 'You are a grim writer.', thinking: 'List every Must first.', after: 'No clichés.', postHistory: 'Stay grounded.', sampling: { temperature: 3, topP: '0.9', topK: '', frequencyPenalty: 'x' } })
ok(p.name === 'Grim' && p.id && p.sampling.temperature === 2 && p.sampling.topP === 0.9 && !('topK' in p.sampling) && !('frequencyPenalty' in p.sampling), 'normalize: clamps, drops blanks and junk')
ok(P.presetIsEmpty(P.newPreset()) && !P.presetIsEmpty(p), 'empty detection')

// applying
const msgs = [{ role: 'system', content: 'FORGE SYSTEM' }, { role: 'user', content: 'first' }, { role: 'assistant', content: '{}' }, { role: 'user', content: [{ type: 'text', text: 'newest' }, { type: 'image_url', image_url: { url: 'x' } }] }]
const out = P.applyPreset(msgs, p)
const sys = out[0].content
ok(sys.indexOf('You are a grim writer.') < sys.indexOf('HOW TO THINK') && sys.indexOf('HOW TO THINK') < sys.indexOf('FORGE SYSTEM') && sys.indexOf('FORGE SYSTEM') < sys.indexOf('No clichés.'), 'system order: main, thinking, Forge, after')
ok(sys.includes(P.STYLE_PRECEDENCE) && sys.indexOf(P.STYLE_PRECEDENCE) < sys.indexOf('FORGE SYSTEM'), '0.49.0: precedence note says the house style outranks the task\'s style notes')
ok(sys.includes("THE STORYTELLER'S HOUSE STYLE\nYou are a grim writer.") && sys.includes("THE STORYTELLER'S HOUSE RULES") && sys.includes('THE TASK\nFORGE SYSTEM'), '0.49.0: labelled sections')
{
  const t = out[3].content[0].text
  ok(t.startsWith('newest\n\nSTORYTELLER\'S REMINDER') && t.includes('House style, again:\nYou are a grim writer.') && t.endsWith('Stay grounded.') && out[3].content[1].type === 'image_url' && out[1].content === 'first', '0.49.0: closing reminder (house style again, then post-history) on the newest user message, images kept')
  const long = P.normalizePreset({ main: 'x'.repeat(P.REPEAT_MAIN_MAX + 1) })
  const lt = P.applyPreset([{ role: 'system', content: 'S' }, { role: 'user', content: 'u' }], long)[1].content
  ok(lt.includes('house style') && !lt.includes('House style, again'), '0.49.0: a long main prompt is pointed to, not repeated')
  ok(P.closingReminder(P.normalizePreset({ postHistory: 'Only this.' })) === "STORYTELLER'S REMINDER\nOnly this.", '0.49.0: post-history alone, no style line')
  ok(P.closingReminder(P.normalizePreset({ banned: 'ledger' })).includes('Never use: "ledger".'), '0.49.0: banned phrases repeated at the end')
}
ok(msgs[0].content === 'FORGE SYSTEM' && msgs[3].content[0].text === 'newest', 'inputs unchanged')
ok(P.applyPreset(msgs, P.newPreset()) === msgs && P.applyPreset(msgs, null) === msgs, 'empty or no preset: untouched')
ok(P.applyPreset([{ role: 'user', content: 'u' }], P.normalizePreset({ main: 'M' }))[0].role === 'system', 'no system message: one is added')
ok(JSON.stringify(P.presetSampling(p)) === JSON.stringify({ temperature: 2, top_p: 0.9 }), 'sampling becomes request keys')

// storage and files
ok(P.readPresetList('not json').length === 0 && P.readPresetList(JSON.stringify([p, null, 5])).length === 1, 'stored list read safely')
const exported = P.exportPreset(p)
ok(exported.format === P.PRESET_FORMAT && !exported.id, 'export has the format and no id')
const back = P.importPreset(JSON.parse(JSON.stringify(exported)), 'grim.json').preset
ok(back.main === p.main && back.thinking === p.thinking && back.postHistory === p.postHistory && back.sampling.topP === 0.9 && back.id !== p.id, 'Forge preset round trip (new id)')

// SillyTavern
const st = {
  temperature: 1.1, top_p: 0.95, top_k: 40, frequency_penalty: 0, presence_penalty: 0.2,
  prompts: [
    { identifier: 'main', name: 'Main Prompt', system_prompt: true, role: 'system', content: 'Write vividly about {{char}}.' },
    { identifier: 'nsfw', name: 'Auxiliary Prompt', system_prompt: true, role: 'system', content: '' },
    { identifier: 'charDescription', name: 'Char Description', marker: true },
    { identifier: 'chatHistory', name: 'Chat History', marker: true },
    { identifier: 'custom1', name: 'Style rules', role: 'system', content: 'No purple prose.' },
    { identifier: 'custom2', name: 'Disabled one', role: 'system', content: 'Should not appear.' },
    { identifier: 'jailbreak', name: 'Post-History Instructions', system_prompt: true, role: 'system', content: 'Stay in voice.' }
  ],
  prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }, { identifier: 'nsfw', enabled: true }, { identifier: 'charDescription', enabled: true }, { identifier: 'chatHistory', enabled: true }, { identifier: 'custom1', enabled: true }, { identifier: 'custom2', enabled: false }, { identifier: 'jailbreak', enabled: true }] }]
}
const r = P.importPreset(st, 'My ST preset.json')
ok(r.preset.name === 'My ST preset' && r.preset.main === 'Write vividly about {{char}}.' && r.preset.after === 'No purple prose.' && r.preset.postHistory === 'Stay in voice.', 'SillyTavern: main, after-history prompt, post-history')
ok(!JSON.stringify(r.preset).includes('Should not appear'), 'SillyTavern: disabled prompts skipped')
ok(r.preset.sampling.temperature === 1.1 && r.preset.sampling.topK === 40 && r.preset.sampling.presencePenalty === 0.2, 'SillyTavern: sampling')
ok(r.notes.some(n => /\{\{char\}\}/.test(n)) && r.notes.some(n => /fixed format/.test(n)), 'SillyTavern: notes warn about placeholders and roleplay')
let threw = false
try { P.importPreset({ hello: 1 }) } catch { threw = true }
ok(threw, 'unknown file refused')

// the example preset shipped in docs reads
const ex = P.importPreset(JSON.parse(fs.readFileSync(new URL('../vtm-chronicle-forge/docs/presets/sourcebook-writer.forge-preset.json', import.meta.url), 'utf8')))
ok(!P.presetIsEmpty(ex.preset) && ex.preset.thinking.length > 100, 'example preset reads')

// 0.47.0: banned phrases and thinking per preset
{
  const q = P.normalizePreset({ name: 'B', banned: 'a tapestry of\nledger, ledger\n  ', reasoningEffort: 'HIGH', thinkingBudget: '4000.7' })
  ok(q.banned.join('|') === 'a tapestry of|ledger', 'banned phrases parsed, unique')
  ok(q.reasoningEffort === 'high' && q.thinkingBudget === 4000, 'thinking settings normalized')
  ok(!P.presetIsEmpty(q), 'banned/thinking alone make a preset non-empty')
  ok(JSON.stringify(P.presetReasoning(q)) === JSON.stringify({ effort: 'high', maxTokens: 4000 }) && JSON.stringify(P.presetReasoning(P.newPreset())) === '{}', 'reasoning override')
  ok(P.normalizePreset({ reasoningEffort: 'ultra' }).reasoningEffort === '', 'unknown effort dropped')
  const sysB = P.applyPreset([{ role: 'system', content: 'FORGE' }, { role: 'user', content: 'u' }], q)[0].content
  ok(sysB.indexOf('FORGE') < sysB.indexOf('NEVER USE') && sysB.includes('"a tapestry of"'), 'banned rule placed after the Forge instructions')
  const rt = P.importPreset(JSON.parse(JSON.stringify(P.exportPreset(q)))).preset
  ok(rt.banned.length === 2 && rt.thinkingBudget === 4000, 'round trip keeps banned and thinking')
  ok(P.importPreset({ ...st, reasoning_effort: 'medium' }).preset.reasoningEffort === 'medium', 'SillyTavern reasoning_effort read')
}

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
