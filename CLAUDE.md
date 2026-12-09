# CLAUDE.md

Read [HANDOFF.md](HANDOFF.md) first: current module versions, open branches
and their merge order, untested features, and the house rules.

Short rules:

- Push every finished change to GitHub on a `claude/<topic>` branch without
  asking, and give Eki the compare link (no `gh` on the PC).
- Never commit the `vtm-chronicle-library` module or any API key / local config.
  Its Vampire text export lives in `library/vampire/` (search `index.json`);
  that is the one exception, and only while the repo is private.
- Keep files LF. Bump the module version and add a README changelog line.
- The live install is `C:\Users\genny\AppData\Local\FoundryVTT\Data\modules`;
  it is a separate copy, so deploy changed folders by hand (back up first).
- Update HANDOFF.md when you finish a piece of work.
