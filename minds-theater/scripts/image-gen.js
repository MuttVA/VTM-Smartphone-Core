/**
 * Mind's Theater — AI background generation (Scenes tab)
 *
 * Talks to any OpenAI-compatible images endpoint (POST {baseUrl}/images/generations), the same
 * generic-service philosophy as the sibling vtm-chronicle-forge module's ai.js (which talks to
 * {baseUrl}/chat/completions). Connection settings are CLIENT settings: they live only in this
 * GM's browser, never in world data, so the API key never syncs to other clients.
 */

import { MODULE_ID } from "./state.js";

// Appended to every prompt, never shown/editable in the UI — the standing "house style" for this chronicle's backgrounds.
const STYLE_PREAMBLE =
  "Dark, moody, gothic-modern Vampire-the-Masquerade atmosphere. Cinematic, photorealistic " +
  "establishing/location shot. 16:9 widescreen framing. No people, no characters, no readable " +
  "text, no watermark or logo.";

export const EXAMPLE_PROMPTS = [
  "Rain-slicked city street at night, neon signs reflected in puddles, empty",
  "Gothic cathedral nave lit by candlelight, long shadows between the pillars",
  "Underground nightclub, strobing neon and shadow, no one on the dance floor",
  "Derelict subway tunnel, flickering emergency lights, graffiti on damp concrete",
  "Elysium ballroom, opulent and cold, chandeliers over an empty marble floor",
  "Foggy waterfront docks at midnight, cranes silhouetted against a dim skyline",
  "Penthouse window at night overlooking a rain-streaked city skyline",
  "Haven bedroom, heavy velvet drapes, a single shaft of dusty light",
  "Victorian back alley, wet cobblestones, a lone gas lamp in the mist",
  "Abandoned asylum corridor, peeling paint, moonlight through broken windows"
];

export function getImageConnection() {
  const s = game.settings;
  return {
    baseUrl: (s.get(MODULE_ID, "imageBaseUrl") || "").trim(),
    apiKey: (s.get(MODULE_ID, "imageApiKey") || "").trim(),
    model: (s.get(MODULE_ID, "imageModel") || "").trim(),
    size: (s.get(MODULE_ID, "imageSize") || "").trim(),
    quality: (s.get(MODULE_ID, "imageQuality") || "").trim()
  };
}

export const isImageConfigured = () => {
  const c = getImageConnection();
  return !!(c.baseUrl && c.apiKey && c.model);
};

/** Best-effort read of Forge's own connection, for the "Copy from Forge" convenience — never throws. */
export function forgeConnection() {
  try {
    return {
      baseUrl: (game.settings.get("vtm-chronicle-forge", "baseUrl") || "").trim(),
      apiKey: (game.settings.get("vtm-chronicle-forge", "apiKey") || "").trim()
    };
  } catch {
    return { baseUrl: "", apiKey: "" };
  }
}

const endpoint = (base, path) => `${base.replace(/\/+$/, "")}${path}`;

/** Turn a failed request into a message the GM can act on. */
function explain(err, base) {
  if (err.name === "AbortError") return "The image service took too long to answer.";
  if (err instanceof TypeError) {
    return `Couldn't reach ${base}. Check the address, and note that the service must allow requests from a web page (CORS). If you run it locally, enable its CORS setting.`;
  }
  return err.message;
}

/** Best-effort list of model names the service offers (GET /models) — free, never calls the paid images endpoint. Also used to populate the Model field's datalist. */
export async function listImageModels() {
  const { baseUrl, apiKey } = getImageConnection();
  if (!baseUrl) throw new Error("Enter the service address first.");
  try {
    const res = await fetch(endpoint(baseUrl, "/models"), { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} });
    if (!res.ok) throw new Error(`The service answered ${res.status}.`);
    const data = await res.json();
    return (data.data ?? data.models ?? []).map((m) => m.id ?? m.name).filter(Boolean).sort();
  } catch (err) {
    throw new Error(explain(err, baseUrl));
  }
}

/** model-conditional body: only dall-e-* gets an explicit response_format (gpt-image-1 rejects the param outright; most third-party services don't need it either). */
function buildBody(prompt, { model, size, quality }) {
  const body = { model, prompt: `${STYLE_PREAMBLE}\n\n${prompt}`.trim() };
  if (size) body.size = size;
  if (quality) body.quality = quality;
  if (/dall-e/i.test(model)) body.response_format = "b64_json";
  return body;
}

/** b64_json OR url, either shape, from any OpenAI-compatible service. */
async function entryToBlob(entry) {
  if (entry.b64_json) {
    const bytes = Uint8Array.from(atob(entry.b64_json), (c) => c.charCodeAt(0));
    return new Blob([bytes], { type: "image/png" });
  }
  if (entry.url) {
    const res = await fetch(entry.url);
    if (!res.ok) throw new Error(`Couldn't download the generated image (${res.status}).`);
    return res.blob();
  }
  throw new Error("The image service's reply didn't include an image (no b64_json or url).");
}

/** Turns a Blob into a File named per this module's own convention — the one place that conversion happens. */
export function blobToFile(blob, name = `atmosphere-${foundry.utils.randomID()}.png`) {
  return new File([blob], name, { type: blob.type || "image/png" });
}

/** Calls the images endpoint, returns a ready-to-upload File. Throws a user-actionable Error. */
export async function generateImage(prompt, { timeout = 120000 } = {}) {
  const c = getImageConnection();
  if (!c.baseUrl || !c.apiKey || !c.model) throw new Error("Set up the image service connection first.");
  if (!prompt?.trim()) throw new Error("Describe what you want first.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(endpoint(c.baseUrl, "/images/generations"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.apiKey}` },
      body: JSON.stringify(buildBody(prompt, c)),
      signal: controller.signal
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    if (!res.ok) throw new Error(`The image service answered ${res.status}${data?.error?.message ? `: ${data.error.message}` : text ? `: ${text.slice(0, 300)}` : ""}`);
    const entry = data?.data?.[0];
    if (!entry) throw new Error("The image service's reply had no image in it.");
    const blob = await entryToBlob(entry);
    return blobToFile(blob);
  } catch (err) {
    throw new Error(explain(err, c.baseUrl));
  } finally {
    clearTimeout(timer);
  }
}
