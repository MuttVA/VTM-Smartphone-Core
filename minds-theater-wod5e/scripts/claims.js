// 0.22.0: which wod5e roll messages Battle Mode plays itself. Other modules that animate rolls (the suite's Combat FX) ask through
// game.modules.get("minds-theater-wod5e").api.handlesRoll(message) and stay quiet for those, so a dock strike doesn't also fire a canvas effect.
//
// Both sides listen to createChatMessage and Foundry doesn't promise which runs first, so a roll counts as handled either way: once a listener here has matched it
// (claimRoll), or while it still matches a pending strike, defense or aura that a listener here is about to take (the peek functions registered below).

const claimed = new Map(); // message id -> time claimed
const peeks = [];
const KEEP_MS = 60000;

export function claimRoll(message) {
  if (!message?.id) return;
  const now = Date.now();
  claimed.set(message.id, now);
  for (const [id, at] of claimed) if (now - at > KEEP_MS) claimed.delete(id);
}

/** `fn(message)` returns true while a pending entry would take this message. */
export function registerPeek(fn) {
  peeks.push(fn);
}

export function handlesRoll(message) {
  if (!message) return false;
  if (claimed.has(message.id)) return true;
  return peeks.some((fn) => {
    try { return !!fn(message); } catch (err) { return false; }
  });
}
