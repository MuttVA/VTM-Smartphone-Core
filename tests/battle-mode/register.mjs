// Registers hooks.mjs. Run: node --import ./tests/battle-mode/register.mjs tests/battle-mode-spc-kindred-test.mjs
import { register } from "node:module";
register("./hooks.mjs", import.meta.url);
