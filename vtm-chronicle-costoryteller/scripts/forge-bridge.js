/**
 * VtM Chronicle Suite — Co-Storyteller: the one door into the Forge
 *
 * The Co-Storyteller builds on the Forge instead of copying it: the same AI
 * connection, Chronicle Memory, Cast, Register, threads, History, libraries
 * and attachment reader. Everything it uses is imported here, by a relative
 * path, so the browser loads the very same module instances the Forge runs
 * (one usage log, one set of caches). If the Forge ever renames something,
 * this is the only file to change.
 */

export { MODULE_ID as FORGE_ID, REASONING_EFFORTS, activePreset, rememberSent, getConnection, isConfigured, extractJson, readUsage, usageLog, lastUsage, usageLine, wantsCacheMarks, withCacheMarks, withMotifRule } from '../../vtm-chronicle-forge/scripts/ai.js'
export { getContext, getSections, addSection, updateSection, removeSection, getSettings, coteriesList, coterieBlock, pageText } from '../../vtm-chronicle-forge/scripts/memory.js'
export { requestContext, followUpContext } from '../../vtm-chronicle-forge/scripts/context.js'
export { castOfWorld, presentNames } from '../../vtm-chronicle-forge/scripts/cast-world.js'
export { castLine } from '../../vtm-chronicle-forge/scripts/world-cast.js'
export { getOrgs, getBoons, saveOrg, deleteOrg, saveBoons, getThreads, saveThreads, findRegister, peopleOf } from '../../vtm-chronicle-forge/scripts/register-world.js'
export { normalizeOrg, standingName, claims, orgKey, recordMarkdown, boonLine, boonsOf, namesOf, liveBoon } from '../../vtm-chronicle-forge/scripts/register.js'
export { normalizeThread, personNoteHtml } from '../../vtm-chronicle-forge/scripts/threads.js'
export { getRecaps, getDigest } from '../../vtm-chronicle-forge/scripts/history.js'
export { getLore, getRules, rulesAvailable } from '../../vtm-chronicle-forge/scripts/libraries.js'
export { pick, passages, stripHtml } from '../../vtm-chronicle-forge/scripts/retrieval.js'
export { readAttachment, pdfText, imageDataUrl, attachmentKind, withAttachments } from '../../vtm-chronicle-forge/scripts/attachments.js'
export { tableSnapshot } from '../../vtm-chronicle-forge/scripts/table-world.js'
export { tableText, tableChanges, TABLE_DEFAULTS } from '../../vtm-chronicle-forge/scripts/table.js'
export { chronicleCity } from '../../vtm-chronicle-forge/scripts/chronicle.js'
// 0.7.0: the Forge's instruction preset wraps the Co-Storyteller's requests too
export { applyPreset, presetSampling, presetReasoning, presetIsEmpty } from '../../vtm-chronicle-forge/scripts/presets.js'
// 0.9.0: each request names its area, so the preset the Storyteller picked for it is used
export { areaLabel } from '../../vtm-chronicle-forge/scripts/preset-areas.js'
export { MEMORY_PRECEDENCE } from '../../vtm-chronicle-forge/scripts/prompts.js'

/** The Forge's public API (quickSpc, ask, …), or null when the Forge isn't running. */
export const forgeApi = () => game.modules.get('vtm-chronicle-forge')?.api ?? null
export { normalizeLore, condenseLore, loreToHtml, loreGmHtml } from '../../vtm-chronicle-forge/scripts/spec-lore.js'
export { createLoreJournal } from '../../vtm-chronicle-forge/scripts/build-lore.js'
export { normalizeSession, sessionToHtml } from '../../vtm-chronicle-forge/scripts/spec-session.js'
export { createSessionJournal } from '../../vtm-chronicle-forge/scripts/build-session.js'
export { SESSION_SCHEMA, TONE_NOTE } from '../../vtm-chronicle-forge/scripts/prompts-session.js'
export { appendLiveEntry } from '../../vtm-chronicle-forge/scripts/build-session.js'
export { addRecap } from '../../vtm-chronicle-forge/scripts/history.js'
// 0.12.0: new people the Co-Storyteller invents take their names from the Forge's Real Names stock (the Name Bridge)
export { takeRealNames, settleRealNames, realNamesOn } from '../../vtm-chronicle-forge/scripts/names.js'
