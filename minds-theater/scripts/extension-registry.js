import { createExtensions } from "./extensions.js";

/** The one registry on this screen: what other modules attach to Mind's Theater (see extensions.js). The overlay and the panel draw again when it changes. */
export const EXT = createExtensions({ onChange: () => EXT._changed?.() });
