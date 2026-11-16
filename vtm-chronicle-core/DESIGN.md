# Chronicle UI — the suite's shared design language

Every VtM Chronicle Suite module should look like it came out of the same
night: near-black glass laid over the scene, one neon accent that bleeds
through edges, focus rings and meters, carved **Cinzel** for titles and
names, and clean **Inter** for everything you read at a glance. Motion is
quick and soft (things rise into place, they never bounce around), and the
interface makes small synthesized sounds that players can turn down.

Core ships it all in `styles/chronicle-ui.css` and `scripts/ui.js`.

## Rules for module authors

1. **Read tokens with a fallback.** `color: var(--vtmc-text, #f3ebed);`
   Modules that don't depend on Core (Clock, Mind's Theater) still render
   when Core is off.
2. **Alias, don't copy.** If your module has its own palette variables, point
   them at the tokens: `--vtm-cot-gold: var(--vtmc-gold, #c9a227);`
3. **One accent.** Use `--vtmc-accent` / `rgba(var(--vtmc-accent-rgb), a)` for
   anything that glows or marks "active". Use `--vtmc-blood` and `--vtmc-gold`
   only when the meaning is literally blood or Camarilla gold, since those
   don't change with the player's Accent setting.
4. **Windows** add `vtmc-window` to `DEFAULT_OPTIONS.classes` and get the
   glass frame, neon title rule and display-font title for free.
5. **Floating launcher buttons** add `vtmc-fab`.
6. **Respect motion settings.** Use the `--vtmc-dur*` tokens for transitions
   (they drop to 0 under Reduce motion) and put `vtmc-anim` on anything with
   a looping animation.
7. **Derive on your own element.** If you build a custom property from an
   accent token (`--my-edge: rgba(var(--vtmc-accent-rgb), .4)`), declare it
   on your module's element, not `:root`, or it won't follow the player's
   accent (CSS resolves it where it's declared).
8. **Sounds** go through `api.ui.sound(name)`, never your own audio files,
   so one volume slider controls them all.

## Tokens (stable: never renamed or removed, only added to)

| Group | Tokens |
|---|---|
| Surfaces | `--vtmc-void` `--vtmc-ink` `--vtmc-ink-2` `--vtmc-surface` `--vtmc-surface-2` `--vtmc-surface-hover` `--vtmc-surface-active` |
| Glass | `--vtmc-glass` `--vtmc-glass-strong` `--vtmc-glass-sheen` (a gradient) `--vtmc-blur` `--vtmc-saturate` |
| Lines | `--vtmc-line` `--vtmc-line-strong` `--vtmc-line-accent` |
| Text | `--vtmc-text` `--vtmc-text-bright` `--vtmc-text-dim` `--vtmc-text-faint` `--vtmc-text-on-accent` |
| Accent (follows the player's setting) | `--vtmc-accent` `--vtmc-accent-rgb` `--vtmc-accent-strong` `--vtmc-accent-deep` `--vtmc-accent-2` `--vtmc-accent-2-rgb` |
| Fixed palette | `--vtmc-blood` `--vtmc-blood-rgb` `--vtmc-blood-bright` `--vtmc-blood-deep` `--vtmc-gold` `--vtmc-gold-rgb` `--vtmc-gold-soft` `--vtmc-neon-red` `--vtmc-neon-violet` `--vtmc-neon-cyan` |
| Status | `--vtmc-success` `--vtmc-warn` `--vtmc-danger` `--vtmc-info` |
| Type | `--vtmc-font-display` `--vtmc-font-ui` `--vtmc-font-mono` `--vtmc-text-xs/sm/md/lg/xl/2xl` (11/12/13/15/18/24px) `--vtmc-tracking-caps` |
| Shape | `--vtmc-radius-xs/s/m/l/xl/pill` (4/7/11/16/22/999px) `--vtmc-space-1..5` (4/8/12/16/24px) |
| Depth | `--vtmc-shadow-1/2/3` `--vtmc-inset` `--vtmc-glow` `--vtmc-glow-strong` `--vtmc-focus-ring` |
| Motion | `--vtmc-ease-out` `--vtmc-ease-in-out` `--vtmc-ease-spring` `--vtmc-dur-fast/dur/dur-slow` (120/220/420ms, 0 under Reduce motion) |

Accent presets set on `body[data-vtmc-accent]`: `blood` (default, neon
crimson), `gold`, `violet`, `cyan`, `ember`. Glass level on
`body[data-vtmc-glass]`: `high`, `low`, `off`. Reduce motion adds
`body.vtmc-reduce-motion`. `body.vtmc-ui` is present whenever Core is on.

## Components (opt-in classes)

| Class | What it is |
|---|---|
| `vtmc-window` | Glass frame for an ApplicationV2 window |
| `vtmc-glass` (+ `vtmc-edge`) | A free-standing glass panel (+ neon edge) |
| `vtmc-card` (+ `is-active`) | A list row or tile |
| `vtmc-btn` + `--primary` `--ghost` `--danger` `--icon` | Buttons |
| `vtmc-fab` | Floating launcher button |
| `vtmc-chip` (+ `--accent`), `vtmc-badge` | Tags and counters |
| `vtmc-input`, or `vtmc-form` on a container | Text fields and selects |
| `vtmc-meter` with a `<span>` child and `--vtmc-value: 40%` | Hunger, Heat, progress |
| `vtmc-display`, `vtmc-eyebrow`, `vtmc-neon-text`, `vtmc-num` | Type helpers |
| `vtmc-divider`, `vtmc-scroll`, `vtmc-skeleton` | Rule, thin scrollbar, loading shimmer |
| `vtmc-enter`, `vtmc-enter-pop`, `vtmc-enter-side`, `vtmc-pulse`, `vtmc-flicker` | Entrance and ambient animations |

Keyframes you can reuse: `vtmc-fade-in` `vtmc-rise-in` `vtmc-pop-in`
`vtmc-slide-in-right` `vtmc-pulse-glow` `vtmc-heartbeat` `vtmc-flicker`
`vtmc-shimmer` `vtmc-scan`.

## Runtime API

```js
const ui = game.modules.get('vtm-chronicle-core')?.api?.ui
ui?.sound('open')            // tap open close notify message success error alert heartbeat
ui?.toast('Text', { title: 'Nightfeed', tone: 'warn' })  // accent success warn danger info
ui?.accent()                 // 'blood' | 'gold' | 'violet' | 'cyan' | 'ember'
ui?.reducedMotion()
ui?.cssVar('accent')         // computed value of --vtmc-accent
Hooks.on('vtm-chronicle-core.themeChanged', ({ accent, glass, reduceMotion }) => {})
```

`api.ui` is attached to the Core API object at module load, so it is safe to
use from `ready` or any later hook. Use optional chaining so your module still
works without Core.
