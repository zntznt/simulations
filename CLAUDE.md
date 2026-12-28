# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

A browser-based designer for resource economies and game-system feedback loops,
with a discrete-time simulation engine. **Pure vanilla JS, no build step, no
framework** — static files served as-is. The only runtime dependency is the
vendored math.js bundle (`vendor/math.min.js`) powering the formula language.

See `README.md` for the full feature list and `docs/CONCEPTS.md` for the simulation
model (tick order, fair allocation, one-step variable lag, synchronous conditions).

## Commands

```bash
# Serve the app (required for the smoke test, and recommended over file://).
python3 -m http.server 8080            # → http://localhost:8080/

# Headless unit tests — engine/model only, no browser. Run this for any change
# to js/model.js or js/engine.js.
node test/run.js                       # (alias: npm test)
node test/run.js "#50"                 # only tests whose name contains the text

# Browser smoke test — drives the real app via Playwright/Chromium and FAILS on
# any console or page error. Run this for any change to the UI layer (app*.js,
# renderer/editor/charts, index.html, css). Needs the server above already up.
npm install                            # once, pulls Playwright
npx playwright install chromium        # once, the browser build
npm run smoke                          # (node test/smoke.js)
# SMOKE_URL overrides the default http://localhost:8080/
# SMOKE_BROWSER=firefox (or webkit, Safari's engine) runs it in that browser

# Headless CLI — simulate a saved diagram (JSON or .econ text) from the terminal.
node cli.js diagram.json --steps 500 > trace.csv
node cli.js diagram.json --runs 1000 --steps 200 --seed 42 --param rate=3

# Economy-as-code (docs/ECONOMY_AS_CODE.md): assertions, format conversion,
# standalone-module codegen. Assertions exit 2 on failure (CI-friendly).
node cli.js economy.econ --assert "always gold < 500" --assert "at end: score >= 10"
node cli.js economy.econ --check                     # run assertions saved in the diagram
node cli.js diagram.json --to-dsl > economy.econ     # and .econ --to-json back
node cli.js economy.econ --emit economy.module.js    # dependency-free JS module
node cli.js diagram.json --loops                     # feedback-loop table (R/B/F/?)
node cli.js diagram.json --why "Gold@120"            # attribute a node's change at a step
```

**Running a single unit test:** pass part of its name, `node test/run.js "<text>"`;
only tests whose name contains the text run. Tests and the CLI load formulas
from `vendor/math.min.js`, the same bundle the browser ships, so the unit tests
need no `npm install`.

**No linter or formatter, by choice.** Match the style of the surrounding code;
the test suites are the gate.

**CI:** `.github/workflows/tests.yml` runs the unit tests (`npm test`) and the
browser smoke test (`npm run smoke`, in Chromium, Firefox and WebKit) on every push to `main` and every
PR. It uses `npm install`, not `npm ci`, because `package-lock.json` is gitignored.
`test/export.js` is a manual-run export check and is **not** part of CI.

## Architecture

### No build, load order matters

`index.html` loads every script with plain `<script>` tags in dependency order.
There is no bundler and no ES modules — files communicate through globals
(`class Diagram`, `const NodeType`, etc.). Adding a `.js` file means adding a
`<script>` tag in the right position.

### The model/engine layer is DOM-free — keep it that way

`js/model.js` (data classes: `MNode`, `MConnection`, `MGroup`, `MNote`, `MChart`,
`Diagram`, plus pure helpers like `evalFormula`, `rollDice`, `sampleDist`) and
`js/engine.js` (`SimEngine`: tick loop, fair allocation, triggers/activators/
modifiers, variables/registers, Monte Carlo) touch **no DOM**. This is load-bearing:
it lets `test/run.js` load them into a bare `new Function` sandbox, lets `cli.js`
run them under Node, and lets Monte Carlo clone a `Diagram` + `SimEngine` per trial.
Do not reach for `document`/`window` in these two files.

The economy-as-code layer lives under the same contract: `js/dsl.js` (the `.econ`
text format: `dslSerialize`/`dslParse`/`normalizeEconJSON`), `js/assertions.js`
(`parseAssertion`/`AssertionChecker`/`assertionScope`), `js/codegen.js`
(`buildEconomyModule`), `js/loops.js` (`detectLoops`: feedback-cycle
enumeration + R/B/F/? classification), and `js/attribution.js`
(`attributeChange`: per-step change breakdowns from the flow records the
engine attaches to history entries) are DOM-free, load after
`model.js`/`engine.js` in `index.html`, `cli.js`, and `test/run.js`, and are
documented in `docs/ECONOMY_AS_CODE.md`. When you add a serialized field to
the model, the DSL's generic key=value attrs pick it up automatically, but
extend the `kitchenSink()` fixture in `test/run.js` so the round-trip test
covers it.

Two engine invariants to preserve when editing the tick:
- **Conditions are synchronous.** Activator and connection-condition checks read a
  start-of-step snapshot (`_tickSnap`, via `_condValueOf`), so a step's outcome does
  not depend on node storage order. Trigger and reverse-trigger cascades are the
  deliberate exception and read live mid-step state (queue entries carry a `live`
  flag). A permutation test in `test/run.js` guards this.
- **Reproducible RNG.** Seeded randomness flows through `SimRandom`; formula
  randomness (`random`/`randomInt`/`pickRandom`, and `Math.random`) is routed through
  it too, and `SimRandom.getState`/`setState` let checkpoints capture and restore the
  stream position. See docs/CONCEPTS.md "Conditions are synchronous" and §13.

### The App class is split across files via prototype mixins

`App` is one logical class, but it was too large for one file, so it is physically
split. **`js/app.js` declares `class App`** (constructor, lifecycle, history/undo,
scrubbing, onboarding, menus, KB, toast, and the big `_bindControls` wiring). The
rest of its methods live in sibling files, each a throwaway helper class whose
methods are copied onto `App.prototype`:

| File | What lives here |
| --- | --- |
| `js/app-props.js` | Properties panel + diagram-rail feature editors |
| `js/app-demos.js` | Built-in example diagrams (`_demo*`) |
| `js/app-analysis.js` | Monte Carlo, parameter sweeps, sensitivity |
| `js/app-fields.js` | Reusable property-panel form primitives (`_field`, `_section`, …) |
| `js/app-library.js` | Library, components, starter templates |
| `js/app-clipboard.js` | Copy/paste/duplicate + right-click context menu |
| `js/app-export.js` | SVG/PNG/CSV export + shareable-URL encoding |
| `js/app-knob.js` | Try a change: one setting turned, one node watched, before and after, and pointing at the chart to find a value |
| `js/app-trail.js` | Try a change: undo of a turn, and the trail of experiments to go back to |
| `js/app-workspace.js` | Try a change as a workspace: the same controls beside the canvas, the mixer in a dock |
| `js/app-find.js` | Find on the canvas by name |
| `js/app-replay.js` | One run of a batch on a canvas of its own (`TrialReplay`) |

The mixin pattern at the bottom of each file:

```js
class AppProps { /* methods, plain class-method syntax */ }
App._mixin(AppProps);
```

`App._mixin` (in `app.js`) throws if a method name is already on `App.prototype`,
so two files defining the same method fail page load (and the smoke test)
instead of one silently replacing the other.

**Invariants when working here:**
- All these methods run on the App instance — they call each other via `this._x()`
  regardless of which file they sit in. There is no per-file state; pick the file by
  topic/cohesion.
- The mixin `<script>` tags **must come after `js/app.js`** in `index.html` (they
  reference `App`). Construction is safe because `new App()` runs inside a
  `DOMContentLoaded` handler at the end of `app.js`, which fires only after every
  synchronous script has executed — so the prototype is fully assembled first.
- Adding a new App method: drop it in the matching mixin file (or core `app.js`).
  Adding a new mixin file: add its `<script>` after `app.js`.

### How it's wired together

`App` owns one `Diagram`, `SimEngine`, `Renderer`, and `Editor`. The engine drives
the app through callbacks set in the constructor — `engine.onStep` (animate balls/
flow badges, update sparklines/timeline/readouts) and `engine.onEnd`. The editor
reports up through `editor.onSelect`, `onChange` (→ `_commit`), `onHint` (→ toast),
`onToolChange`, and `onContextMenu`. When adding interaction, prefer extending these
callback seams over reaching across objects.

### Serialization is the single source of truth

`Diagram.toJSON()` / `loadJSON()` back **everything** persistent: save/load, the
library, autosave, undo/redo snapshots, shareable URLs (deflate-compressed base64url in `#z=`, older links in `#d=`), and the
test round-trips. New fields are written **only when they differ from defaults**, so
files stay small and forward-compatible — preserve that pattern when adding fields,
and add a round-trip assertion in `test/run.js`.

### Monte Carlo worker pool

`js/mc-pool.js` (browser only, loaded after `engine.js`) sets `SimEngine.mcPool`;
`runMonteCarloAsync` hands it plain batches and keeps batches with `perStep` /
`onTrialEnd` callbacks in-page. Each worker runs a slice of trial indices with the
same `_mcTrial`, and the pool merges the slices with `_mcSummary`. That is only sound
because trials are independent: keep each trial's randomness on its own sub-seed
and engine stream. Small batches (`minWork`) and worker failures run in-page.

Workers run the page's own code: the text of math.js, model.js and engine.js, taken
right after the page started and checked against what it runs (`mcOwnCode`), plus the
function `mcWorker`. Do not let a worker load files itself: once the site was updated
it would get another engine than the open page, and one batch would mix the two.
Of math.js only the version is compared: give a bundle changed by hand its own.

### Plugin hooks

`SimEngine.use(plugin)` registers `onNodeFire` / `onTransfer` / `onStepEnd` on a
page-wide list (`SimEngine.plugins`) and returns an unregister function; the
engine calls them through `_hook`, which logs a throwing hook once and moves on.
Call sites guard on `SimEngine.plugins.length` so the hot path stays free when
none are registered. Workers and the CLI do not load plugins, so
`runMonteCarloAsync` keeps batches in-page while any are registered.

### Folded groups are a view

`MGroup.folded` (member ids, fixed when folded) and `reading` are read only by the renderer,
editor and panel, never by the engine. Hidden nodes get no elements, so walk `renderer._nodeEls`
or check `renderer.isHidden(id)` rather than `diagram.nodes` when you mean "on screen". Folding
is not an undo step: `App._toggleFold` saves through `_keepFolds`, and undo, redo and checkpoints
keep the current folds (`_withFolds`). Never reorder `diagram.nodes` to change paint order: runs
depend on it.

### Changes in a run

`SimEngine.move(id, key, value)` turns a wire's fixed rate, chance or gate weight from the next step
on, in this run only. The engine holds it (`moves`, `held`) and the diagram never has it, so files,
undo and batches cannot pick it up. Read a wire's value through `engine.valueOf(conn, key)` wherever
the app shows or uses what the run does; `conn[key]` is what the model says. `playLog` plays a run
again from `runLog()` and `sameRun` checks it against the original: never claim a rerun is the same
without that check, because hand edits and clicks are not in the log. Changes in a run are in no undo
snapshot, so `App.undo` takes them back first (`_undoRunChanges`) while they are the latest thing done.

### Undo/redo

Every structural mutation funnels through `App._commit()`, which pushes a JSON
snapshot onto `_undoStack` (100 deep, and about 30 MB of snapshot text, see `_pushUndo`). `undo`/`redo` restore via `_restoreState`.
If you add a mutation path, make sure it ends in `_commit()` (or `_commitReplace`
for whole-diagram swaps).

## Conventions

- **CSS design tokens** in `css/style.css` `:root` ("Graphite · Lime" system:
  `--bg`, `--canvas`, `--panel`, `--panel2`, `--border`, `--border-soft`, `--text`,
  `--text-bright`, `--text-dim`, `--text-faint`, `--accent #b6e94d` lime,
  `--accent-ink #14151a` for text on lime, `--accent-tint`, `--red`, `--green`,
  `--font` Space Grotesk, `--mono` JetBrains Mono). Style with tokens, not
  hardcoded hex. Every numeric value renders in `--mono`. Text on a lime fill is
  always `--accent-ink` (dark), never white — that pairing is what passes WCAG AA.
  Fonts are vendored in `vendor/fonts/` (no Google Fonts requests at runtime).
- **Type, space, radius and control sizes** follow the one scale noted above `:root`.
  Anything that takes the accent uses `var(--accent)` or `--accent-tint` (SVG
  attributes accept them too); a 2D canvas asks `accentColor()` in `charts.js`. A
  hardcoded lime breaks the other color schemes.
- **Node shapes come from one table** (`NODE_PTS` / `NODE_D` in `renderer.js`). The
  silhouette, where wires attach, hit testing, selection and label clearance all
  read it, and all types cover about the same area. The palette, panel and welcome
  symbols in `index.html` are copies of it: change both.
- **On the canvas, outline = node type, color inside or on a wire = resource.** Values
  and levels are always exact and never eased; only light may linger (`FX`). Drive
  activity from units moved (`transfers`), not from the engine's `fired` list.
- **A resource's color is its identity.** Never change a type's color directly: go
  through `App._recolorType`, which moves its units, filters, recipes, ledger,
  checkpoints and branches with it.
- **Shared App helpers:** `_faIcon(name)` (Font Awesome `<i aria-hidden>`),
  `_toast(msg)`, and `_confirmGuard(message, title)` (Promise-based styled confirm —
  use instead of `confirm()`).
- **localStorage keys:** `sim_library`, `sim_components`, `sim_autosave`,
  `sim_palette_sections`, `sim_seen_welcome`, `sim_seen_tour`, `sim_seen_mc_hint`,
  `sim_seen_tl_compare`, `sim_flow_dots`.
- **User-facing copy: no em dashes (`—`), ever.** Every string a user reads on screen
  (labels, tooltips, hints, toasts, placeholders, knowledge-base and demo text in
  `index.html`, `js/kb.js`, `js/app*.js`, `renderer`/`editor`/`charts`) must be written
  without an em dash. Do not swap one for an en dash (`–`), hyphen, or other symbol —
  rephrase so the sentence stands on its own: split it with a period, use a comma or
  parentheses for a true aside, or join with a conjunction. For a bare `—` placeholder
  (a null/empty value) use a word like `n/a`; for dropdown framing like `— type —` use
  `(type)`. Keep meaningful notation (`→ × ± ∈ ≈ ·`, Greek letters). Follow AP style
  (no serial comma, sentence case). This rule covers user-facing copy only, not code
  comments or this file.
- Develop on a feature branch and keep the model/engine DOM-free; run the matching
  test (`run.js` for engine changes, `smoke.js` for UI changes) before committing.
