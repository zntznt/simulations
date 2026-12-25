# Simulations — Roadmap & Feature Tracker

A living list of what the engine/editor can do today and what's still missing.
Check items off as they land. Priorities: **P1** = core / high value,
**P2** = valuable, **P3** = nice-to-have.

---

## 🎯 Next up — prioritized (effort / impact)

The open items below, ranked best effort-to-impact first. Impact is weighted for
**new-user adoption** (the current priority); effort is sized against the code
(S = a few dozen lines, M = new methods across files + authoring, L = touches the
core loop or vendoring). Full detail for each lives in its section further down.

**Nothing is queued right now.** New items should come from real use.

### Exploration plan, as of main `0c52837` (24 December 2026)

What a working plan of 22 December proposed, against what is merged. The numbers are the plan's own.

**Merged**

| Plan | What it is | Merged in |
|---|---|---|
| 2A | The end of each run told apart from a step | #179 |
| 2B | Follow a range, a tail or two marks, and export those runs | #180 |
| 2C | Spread of runs told apart from how sure the mean is | #186 |
| 2D | Add runs to a batch | #187 |
| 3A | Keep the last result with its setup. It needs no engine version: a batch runs on the engine of its page | #181, #196 |
| 3B | Open one run of a batch and step through it | #182 |
| 3C | Why a wire moved nothing, or less, for every kind of node and for the player | #183, #200, #202, #203 |
| 4A | Try a change on a wire or node before keeping it | #184 |
| 4B | Point at the chart to find the values that lead there | #185 |
| 4C | Change the run on screen, and play it again with or without each change: wires, clicks and amounts | #192, #204, #205 |
| 5A | Fold a group | #191 |

**Proposed, not started:** 3D (a notebook of pinned results), 4D (traits and weighted goals for the player), the rest of 5B
(hide and lock on a large canvas), and waves 6 (events and flow policies), 7 (computed starts, signed and
fractional amounts, tables of inputs to look values up in) and 8 (importing observations). None is promised.

The new-user sprint (items 1–3), plugin hooks (item 4), the Monte Carlo worker pool (item 5), parameterized components (item 6), GIF export (item 7) and easier connection picking (item 8) have shipped. Everything else is in the [reviewed backlog](#-backlog--reviewed-for-usefulness).

---

## ✅ Implemented

### Nodes
- [x] Pool, Source (infinite), Drain, Gate, Converter, Register, Delay
- [x] Activation modes: automatic, passive, interactive, starting
- [x] Per-node capacity, end/goal conditions (halt the run when met)

### Connections
- [x] Resource and State connections
- [x] Resource rate: fixed / dice (`XdY`) / formula (shared variables)
- [x] Interval (every N steps), chance %, color filter, source-value condition
- [x] State connections: named variable, **trigger** (`✷`), **activator** (`⊢`)
- [x] Gate distribution: deterministic (weighted) and probabilistic (weighted)

### Simulation
- [x] Discrete time-step engine with atomic, order-independent commits
- [x] Max-min fair, work-conserving resource allocation under contention
- [x] Capacity reservation (no overfill, no resource creation/loss)
- [x] Colored resources tracked through the whole diagram
- [x] Shared variable store + register formulas (with chaining, fixpoint eval)

### Editor / app
- [x] Place / select / move / delete; click- and drag-to-connect; pan
- [x] Properties panel scoped per node/connection type
- [x] Animated resource balls along connections
- [x] Per-node history sparkline
- [x] Save / load JSON, sample diagrams (Basic / Loot Farm / Factory Line)
- [x] Headless unit test suite + Playwright smoke test, run automatically on every
      push and PR via GitHub Actions (`.github/workflows/tests.yml`; status badge in the README)

---

## 🔭 Missing — Simulation engine

- [x] **Pull-mode nodes (P1).** Pools/drains have a Flow mode (push/pull). A
      pull node draws each incoming connection's rate from its pool/source
      provider; `pullPolicy` any/all controls partial vs atomic pulls. Each
      connection is driven by exactly one endpoint (pull takes precedence), so
      there's no double flow.
- [x] **Finite / limited Source (P1).** Source can hold a finite starting stock
      ("Limited stock" toggle) and run dry.
- [x] **Queue node (P1).** A FIFO line feeding one or more parallel **servers**:
      up to `servers` units in service at once, each taking `processTime` steps,
      so throughput is `servers ÷ processTime` (M/D/1 at one server, M/D/c beyond).
      Per-item latency and a shared waiting line; distinct from Delay's batch
      release. Tracks **live metrics** — throughput, average/longest wait before
      service, and peak line length — shown in the properties panel and refreshed
      each step.
- [x] **Queue balking & reneging (P3).** A queue can model lost demand: a
      `maxLine` turns away arrivals that find the waiting line full (balking),
      and a `patience` makes a unit that waits that many steps without a server
      give up (reneging). Both **drop** the units (counted as `balked` / `reneged`
      losses) — distinct from a `capacity`, which makes the source hold and retry.
- [x] **State-connection modifiers (P1).** A state connection can add
      `factor × sourceValue` to a target pool/converter each step (negative =
      decay); self-connections enable interest/decay in place. _(Connection-rate
      modifiers are already covered by formula rates; edge-targeting a
      connection is still future.)_
- [x] **Reverse triggers / interrupts (P2).** A state connection with "Fail
      trigger" fires its target when the source *fails* to produce output (pool
      stays empty / gate blocked).
- [x] **Conditions referencing arbitrary nodes (P2).** Connection conditions can
      compare against any named diagram variable (`condRefMode = 'variable'`) in
      addition to the source node's value.
- [x] **Richer randomness (P2).** Distribution rate mode: normal, uniform,
      exponential, and Poisson; parameters editable in the properties panel.
- [x] **Gate "all-outputs" / explicit per-output % labels (P2).** New "all"
      gate mode pushes the full weight to every output; probabilistic mode shows
      computed % labels on each outgoing connection.
- [x] **Formula-driven gate weights (P1).** A gate output's weight can be a
      fixed number *or* a formula over the shared variables (params, custom vars,
      published state values), re-evaluated each step — so the split can shift
      with simulation state (difficulty scaling, adaptive routing). Mirrors
      formula rates; the % labels stay live during a run.
- [x] **Synchronous turn-based vs asynchronous real-time time modes (P3).**
      Diagram-level Time mode: `sync` fires every automatic node each step;
      `async` gives each automatic node its own "Fire every" / "Phase" rhythm.
- [x] **Artificial player (P3).** Scripted actor (diagram panel) that fires
      interactive nodes during a run — on a fixed interval or when a named
      variable condition holds.

## 🔭 Missing — Editor / UX

- [x] **Undo / redo (P1).** Snapshot-based, Ctrl+Z / Ctrl+Shift+Z (+ toolbar
      buttons); covers placement, connection, deletion, move, and property edits.
- [x] **Zoom (P1).** Wheel zooms toward the cursor; "⤢ Fit" / Ctrl+0 resets;
      pan via middle/alt-drag.
- [x] **Multi-select, copy / paste, duplicate (P1).** Marquee drag + Shift-click
      to select many nodes, drag them as a group, Ctrl+C/V, Ctrl+D, group delete.
- [x] **Keyboard shortcuts for tools** (P2). `S` = Select, `D` = Delete,
      `R` = Resource connection, `T` = State connection; modifier shortcuts
      (Ctrl+Z/C/V etc.) unchanged.
- [x] **Grid snap (P2).** "⊞ Snap" toolbar toggle; snaps placement and drag to
      a 20 px grid.
- [x] **Grouping / containers, sticky-note annotations (P2).** Drag the Group tool to
      draw a labeled, color-coded container rect (moves with its contained nodes); click
      the Note tool to place a resizable sticky note with text, color, and a properties
      panel textarea. Both are serialized in diagram JSON and undo/redo.
- [x] **Edit node value during play (P2).** +/− steppers in the properties
      panel let you increment/decrement pool/converter/delay/queue resources
      while the simulation is running.
- [x] **Tool reverts to Select after placing a node** (optional toggle) (P3).
      "↩ Auto" toolbar toggle; when on, the tool snaps back to Select after a
      single placement.
- [x] **Touch / mobile support (P3).** Single-touch maps to select/move/connect;
      two-finger pinch-zoom and pan; `touch-action: none` on the canvas.
- [x] **Accessibility pass (P3).** Keyboard tool shortcuts, `:focus-visible`
      outlines, `role`/`aria-label` on the canvas and icon buttons, `aria-pressed`
      on toggles, decorative icons hidden from assistive tech, higher-contrast
      dimmed text.

## 🔭 Missing — Analysis & data

- [x] **Global timeline chart (P1).** Toggleable bottom panel plotting every
      tracked node's value over time, with a legend ("📈 Chart").
- [x] **Monte Carlo / batch runs (P1).** "🎲 Batch" runs N isolated
      simulations for up to M steps and reports per-node distributions
      (mean / min / p10 / p50 / p90 / max) plus goal reach-rate and end-step
      stats — non-destructive to the live diagram.
- [x] **Chart/graph element placed on the canvas (P2).** A "Chart" annotation tool
      drops a live multi-series line chart directly onto the diagram. Pick which nodes
      to plot in the properties panel; each series is color-coded with a live end-value
      readout and the chart redraws every step (distinct from the global timeline panel).
      Movable, resizable, deletable, and serialized in diagram JSON.
- [x] **Named resource types** (not just colors) with per-type readouts (P2). A
      "Resource Types" registry (diagram panel) maps readable names to colors; the
      colour fields on sources, converters, and filters gain a type dropdown. Nodes
      show a live "Holdings by type" readout, and the diagram panel shows live
      per-type totals across the whole model. Tracked under the existing color key,
      so the engine is unchanged; types serialize in diagram JSON.
- [x] **Diagram-level parameters panel (P2).** Shown in the properties panel
      when nothing is selected; add/edit/delete named numeric constants that seed
      into the shared variable store before each step.
- [x] **CSV / data export of run history (P3).** "⬇ CSV" exports every tracked
      node's value at each recorded step as a CSV file.

## 🔭 Missing — Persistence & sharing

- [x] **localStorage autosave / recover last diagram (P2).** Auto-saves on
      every commit; recovery banner offered on next launch.
- [x] **Multiple named diagrams / library (P2).** "📚 Library" modal — save,
      rename, load, and delete named diagrams stored in localStorage.
- [x] **PNG / SVG export of the diagram (P2).** "⬇ SVG" and "⬇ PNG" toolbar
      buttons; PNG renders at 2× DPI for retina quality.
- [x] **Shareable URL / embed (P3).** "🔗 Share" copies a link with the whole
      diagram base64-encoded in the URL hash (`#d=…`); opening it restores the
      diagram. `?embed` (or `#embed`) hides the editing chrome for a clean view.
      **File > Copy embed code** copies a ready `<iframe>` (`?embed&play`)
      that plays on load: a live widget for blogs and docs.

---

## ✅ Ultrabuff pass — analysis depth & headless power

- [x] **Seeded, reproducible RNG.** A `SimRandom` source (mulberry32) feeds every
      stochastic decision — dice, distributions, chance %, probabilistic gates,
      custom variables. Seed a Monte Carlo batch (or a CLI run) and the same
      seed reproduces the exact same results; unseeded it delegates to
      `Math.random`.
- [x] **Non-blocking Monte Carlo.** Batches run in time-boxed chunks off the
      event loop with a live "Running… N / total" progress readout — 5000 runs
      no longer freeze the UI. Trials clone via `structuredClone` instead of a
      JSON round-trip per run.
- [x] **Monte Carlo on Web Workers.** Batches large enough to outweigh worker
      start-up (~300 ms) split their trials across one worker per core
      (`js/mc-pool.js`) and merge in trial order, so
      a seeded batch gives exactly the in-page result. ~1.8× faster on 4 cores
      for the F2P template. Batches with per-step callbacks (design checks), or
      a page where workers cannot start (`file://`), stay in-page. The live
      tick loop stays on the main thread: it is cheap and drives the animation.
- [x] **Animated GIF export.** File > Export as GIF renders the current state
      plus the next 60 steps (one frame per step, at the run speed) and puts
      the run back. Encoded by a ~90-line GIF89a encoder (`js/gif.js`) instead
      of a vendored gif.js: no worker file to load, works from `file://`.
      Colors are exact up to 256, else a fixed 6x7x6 cube. Frames show the
      static layers (counts, labels, charts), not the flowing balls.
- [x] **Plugin hooks.** `SimEngine.use({ onNodeFire, onTransfer, onStepEnd })`
      adds custom behaviour without forking the engine and returns an
      unregister function. A throwing hook is logged once and skipped. Plugins
      are page-wide, so Monte Carlo batches run in-page (workers and the CLI do
      not load them) while any are registered.
- [x] **Parameterized components.** A saved component records the diagram
      params its formulas use. Its Library row shows a field per param, and
      each insert gets its own copy of the param (`rate`, then `rate_2`...)
      with the copy's formulas renamed to match, so every instance can be
      tuned and swept on its own. A live linked `ComponentRef` node (edit the
      definition once, every instance updates) is not built.
- [x] **Parameter sweep.** Vary one diagram parameter across a range from the
      Monte Carlo modal; per-node means and goal reach-rate are tabulated one
      column per value. Sweeps run on clones with a shared sub-seed per value,
      so column differences come from the parameter, not RNG noise.
- [x] **Raw Monte Carlo export.** One CSV row per run, one column per node —
      ready for R / pandas / spreadsheets.
- [x] **Adaptive history stride.** Long runs decimate the recorded history
      (stride doubles when full) instead of silently dropping the oldest steps:
      the timeline always spans the whole run at 300–600 samples. The timeline
      x-axis labels real step numbers.
- [x] **Headless CLI runner (`cli.js`).** Simulate any saved diagram from Node:
      per-step CSV traces, Monte Carlo stats or raw CSV, `--seed`, repeatable
      `--param name=value` overrides.
- [x] **Diagram schema version.** `version: 1` marker in saved JSON plus a
      documented migration point in `loadJSON`.
- [x] **Shortcuts & gestures overlay.** `?` key or the topbar Help button opens
      a reference of every keyboard shortcut and hidden mouse gesture
      (Space-pan, label-pill drag, curve-handle reshape, interactive-node
      firing, …).

## ✅ Scenario branching

- [x] **Checkpoint / fork / compare.** `SimEngine.captureState()` /
      `restoreState()` snapshot the complete simulation state — diagram
      structure, node runtime (resources, in-flight delay/queue contents,
      counters) plus the Reset baselines, the variable store, the engine
      clock/history/trigger state, and the RNG position (so a forked branch
      replays reproducibly under a seed). A "Branch" rail panel checkpoints the run
      mid-flight and forks back to any checkpoint; the superseded run is kept
      automatically as a **ghost branch** — dashed, faded traces overlaid on
      the timeline chart (same colour = same node across timelines, x-axis in
      real step units), toggleable from the legend chips or the panel.
      Session-only; Reset still returns to the true run start.

## ✅ Sprawling example library

- [x] **Six large, expert-designed demos** added alongside the five concept
      demos, to show the engine at production scale. Each is ~30-37 nodes,
      spans multiple interacting subsystems, exercises most of the engine at
      once, and is tuned for rich non-degenerate dynamics (verified headlessly
      through the real `_demo*` methods — no NaN/Inf, no dead/pegged values):
      **F2P Mobile Economy** (32), **Civilization Empire** (34), **Megafactory
      Line** (35), **Business Cycle** (31), **Food Web** (29), **Auction
      Economy** (37, all nine node types). Loaded from the Library like any
      template; covered by the smoke suite.

## ✅ Moderated usability pass

A four-participant moderated study (two total beginners, two with basic
knowledge) drove the real app and reported friction. Fixes that shipped from it:

- [x] **First-run welcome overlay** — explains what the app is, the
      place → connect → Run loop, and a plain-language glossary of the building
      blocks; now asks "Build from scratch" / "Tour a finished economy". Shown once
      (localStorage `sim_seen_welcome`), skipped for embed/shared links, and
      reopenable from **Help → Getting started**. (Beginners had no
      concept-level onboarding; the empty-canvas hint was unreachable behind the
      always-loaded demo.)
- [x] **Plain-language node tooltips** — every palette node now says what it's
      *for* ("Pool — stores a resource amount", "Source — produces resources", …)
      rather than "Place Pool node".
- [x] **Formula field help + validation** — the rate/register formula input now
      lists the in-scope variable names, shows the non-obvious tip that a node's
      value reaches a formula only via a *named state connection*, and flags
      invalid formulas with a red border (wires up `validateFormula`). This was
      the #1 power-user blocker.
- [x] **Parameter-sweep CSV export** + a **deterministic-model note** in Monte
      Carlo (explains why all percentiles match when there's no randomness).
- [x] **Library-save confirmation toast**, and a **wider connection hit area**
      (24px) so re-selecting a curved connection isn't fiddly.
- [x] **Interactive tour reaches past "draw a pipe."** A second persona pass (an
      ideal user — a game-economy designer — drove the live app) found the tour
      taught the *gesture* but not the *model*: it never showed a **rate**, and
      dropped graduates onto a blank canvas. Added a **"set a rate"** step (it
      spotlights the connection's Rate field and advances when you edit it) so the
      loop is now *place → connect → set a rate → Run*, and replaced the passive
      final card with click-through **hand-off cards** spotlighting the
      **Library**, the **Mechanics rail** (params/vars/types), and
      **Analysis → Batch (Monte Carlo)** — the depth that was previously
      undiscoverable to a new user.

  *Tour — open follow-ups (refine before deciding what else to add).
  Ranked in the [Next up](#-next-up--prioritized-effort--impact) table:*
  - [x] **Refine the hand-off cards (P0 #2).** Each card now opens its destination
        (Library, Parameters, Batch) while it's showing and closes it on leaving.
  - [x] **Tour Part 2 — walk a real economy.** The basics tour's final card and
        Help offer it: it loads the F2P economy and walks its formula faucet, dice
        faucet, gacha gate, a register formula, a run and a chart.
  - [x] **Branch the welcome by intent** — "Build from scratch" vs. "Tour a
        finished economy", routing to the basics tour or Part 2.
  - [x] **Usability snags surfaced by the persona pass (not tour-specific):**
        re-selecting a connection was fiddly despite the 24px hit area. The
        hit area only set the cursor; selection used a 12-unit band in diagram
        space, 4-7 px wide at the 31-58% zoom big templates open at. Picking is
        now 12 screen px at any zoom, the nearest line wins, and the cursor
        band matches.
        _(Two earlier snags here have since shipped: the welcome glossary now
        lists all nine node types, and connections show their configured rate
        at rest — `renderer.js` ~L1163 — not only the flow badge while running.)_

## ✅ Second usability pass: building and editing

A second pass drove the live app through building, editing and running a model
on desktop and phone widths. Fifteen findings, all fixed (PRs #89 to #95):

- [x] **Properties panel.** Name fields keep focus while typing; formulas
      warn about names that are not defined; the title, held inputs and
      register values follow edits; long formulas, names and in-scope chips
      wrap inside the panel.
- [x] **Registers at rest.** Editing a parameter a register reads updates its
      canvas value at step 0, live while typing.
- [x] **Run exactly N steps.** The step counter opens a popover that runs a
      set number of steps; on phones it also carries the speed slider.
- [x] **Toolbar and layout.** The run status is a pill over the canvas, the
      step counter reserves room for five digits so the toolbar never re-wraps
      mid-run, the timeline drawer sits under the canvas only, and on phones a
      long step counter truncates instead of pushing the menu off screen.
- [x] **Tour.** The rate step advances as it is typed, and after Run a card
      lets the run play before the Library opens.
- [x] **Shared links** no longer open under the welcome; the **Analysis menu**
      names sweep and sensitivity.

## ✅ Third usability pass: analysis tools

A pass drove Batch, sweep and sensitivity on several templates and at phone
width. Six findings, all fixed (PR #97):

- [x] **Escape cancels a batch**, like the close button and the backdrop.
- [x] **Wide result tables scroll** inside the dialog, so its title and close
      button stay in view.
- [x] **Inputs show the value used.** Runs, Steps, sweep count and sensitivity
      percent are clamped and written back; a sweep with equal ends asks for a
      range.
- [x] **Sensitivity is sorted** by peak elasticity, and nodes no parameter
      moves fold into one line.
- [x] **No parameters:** a hint explains why sweep and sensitivity are off,
      with an Add a parameter button. An empty diagram says there is nothing
      to measure.

## ✅ Fourth usability pass: economy as code

A pass drove the CLI, `.econ` save and open, the Checks panel and the exported
JS module across all 11 templates. Typos used to be ignored; now they are
reported (PR #98):

- [x] **Checks:** an unknown name fails with `unknown name X` (`never typo > 5`
      used to pass), and an unknown quantifier is a parse error.
- [x] **.econ:** an unknown attribute is a parse error with its line number.
- [x] **CLI:** plain PASS/FAIL when not on a terminal; an unknown `--param`
      name is a usage error.
- [x] **JS module:** unknown params, `get()` names and `fire()` on a
      non-interactive node throw; formulas without math.js throw instead of
      evaluating to 0.
- [x] **Panels:** Checks, Params and Resource types rows stay on one line;
      Check shows the Steps and Runs it used.

## ✅ Fifth usability pass: sharing and saving

A pass drove share links, embeds, the Library, components, branches and every
export across all 11 templates. Eight findings, all fixed (PR #100):

- [x] **Short links:** share and embed links are compressed into `#z=` (F2P
      went from 32 KB to about 5 KB); older `#d=` links still open.
- [x] **Damaged links** say so instead of silently showing the old diagram.
- [x] **A link pasted into an open tab** loads without a reload.
- [x] **The shared-diagram dialog** reads Keep mine / Open shared diagram, and
      opening it keeps a Library copy of the reader's diagram.
- [x] **Library save** without a name uses the diagram's name, not Untitled.
- [x] **Phone-width embeds** fit the diagram and keep the open link reachable.
- [x] **Components:** styled param fields; an inserted copy lands clear of
      existing nodes.
- [x] **Share and embed** refuse an empty diagram.

## ✅ Sixth usability pass: running and reading results

A pass drove Run N steps, the timeline, replay, the why popover,
checkpoints and branches, the artificial player and Watch, at desktop and
phone width. Seven findings, all fixed (PR #102):

- [x] **Artificial player:** rule labels no longer sit on 70px blocks; the
      first rule turns the player on; F2P's Watch Ad is interactive and
      driven by a rule, so one template shows the feature.
- [x] **Checkpoint now** no longer shows a step that goes stale mid-run.
- [x] **Drag-to-compare works with touch** (pointer events).
- [x] **Jump** runs N steps with no animation (100 steps took 50 s at 2x).
- [x] **Step or Run from replay** says it went back to the live run.

## ✅ Seventh usability pass: large diagrams

A pass loaded 100, 300 and 1000-node diagrams (the large templates tiled)
and timed the engine, the canvas, undo, zoom, fit, the timeline and loop
detection. Nine findings, all fixed:

- [x] **Engine step at 1000 nodes: 308 ms to 11 ms.** Formulas read a lazy
      scope instead of copying every variable per call, outgoing/incoming
      come from an adjacency index, and the fire queue no longer shifts.
      A seeded trace test keeps the results bit-identical.
- [x] **Render at 1000 nodes: 490 ms to about 70 ms.** Path lengths and
      badge positions are measured in JS (no forced layouts), identical
      attribute and text writes are skipped, and Step, undo and load each
      redraw once.
- [x] **Dragging redraws only the moved nodes** and their connections;
      selection and rubber-band select coalesce to one redraw per frame.
- [x] **Undo history** stays within about 30 MB of snapshots (it held
      about 150 MB at 1000 nodes) and always keeps the last five.
- [x] **Wheel zoom** reads a cached canvas rect (1.3 s to 18 ms for 20 wheel
      steps at 1000 nodes).
- [x] **Long share and embed links** still copy, with a warning to share the
      file instead.
- [x] **Library entries** store the diagram as an object, not a JSON string
      inside JSON (15% smaller); old entries still open.
- [x] **Fit** zooms out as far as it takes to show a 15k-unit diagram whole.
- [x] **Timeline** starts with 12 series past that many (charted nodes, then
      pools), with a "+N more" chip to list the rest.
- [x] **Feedback loops** are found shortest first, so a capped search on a
      dense graph keeps the short loops and omits the longer ones.

## ✅ Eighth usability pass: keyboard and screen readers

A keyboard-only pass drove the canvas, the properties panel, the timeline,
the analysis dialog, the Library and the tour, at desktop and phone width.
Ten findings, all fixed (PR #103):

- [x] **Tab walks every canvas item** (connections, notes, groups and charts
      as well as nodes) and announces each. Enter or F6 moves into the
      selected item's properties and Escape comes back; Tab past the last item
      lands in its properties instead of the Simulation fields.
- [x] **Focus no longer drops to the page** when a control disables, hides or
      rebuilds itself: batch runs, Back to live, closing the timeline, the
      branch panel, the last undo and the welcome dialog.
- [x] **The closed phone sheet** leaves the Tab order, and Close panel returns
      to the canvas.
- [x] **Announcements** for Step, Jump, finished batches (which also take
      focus), deletes, undo and redo, and placed nodes. They clear after a few
      seconds.
- [x] **Every Simulation field has a name**: Name, Description, Color scheme,
      Display font and Run seed.
- [x] **Formula errors** set `aria-invalid` and point at their message.
- [x] **Faint text and placeholders meet AA** (4.9:1 on panels, 5.4:1 on the
      canvas), still dimmer than secondary text.
- [x] **Library Load and Insert buttons** name their entry; the tabs follow
      the ARIA tab pattern.
- [x] **The File menu and the run popover** close when focus leaves them.
- [x] **Help documents the canvas keys**, the tour's first step says how to
      place with the keyboard and its card takes focus, the timeline chart and
      slider have spoken names, and the drag-to-compare tip skips keyboard
      users.

## ✅ Ninth pass: the examples

Every Library template was reviewed on the live site for layout, copy and
behavior. A new layout lint (`test/layout-lint.js`, run by the smoke test and
by `node test/lint-examples.js`) measures the rendered canvas; it found 165
problems across the 11 templates, and the smallest fit zoom was 0.34.

- [x] **Zero layout problems in all 11 templates**, and every one fits at a
      readable zoom (0.55 or more, was as low as 0.34). Large templates use a
      2x2 or row-per-chain grid with one reading direction.
- [x] **Notes are short and sized to their text**: what to watch, then
      something to try. `b.note(x, y, w, 0, text)` sizes a note automatically.
- [x] **Charts tell one story each**: running totals no longer share an axis
      with small levels, and titles say what to look for.
- [x] **Label pills draw above the moving balls**, so a running diagram keeps
      its rates and names readable.
- [x] **The Library groups templates** into "Start here" and "Full economies",
      with a one-line description and the building blocks each one shows.
- [x] **Templates do what they say**: Business Cycle now sustains its cycle
      (cbCap 120 to 200; at 120 the swings faded by step 250), Civilization's
      granaries feed food as wired, and the notes for Food Web and Civilization
      describe what actually happens.

## ✅ Visual redesign: canvas, shell and live feedback

- [x] **Nine silhouettes, one visual weight.** Pools, delays, queues and traders were
      the same circle and a source had 44% of a pool's area. Shape and outline now
      say the type, color inside says the resource.
- [x] **Wires carry the reading.** Color is the resource, thickness the amount, and
      the exact figure stands beside the wire. Each wire starts on its node.
      Flow as dots (view menu) switches between dots and one pulse per wire.
- [x] **What is drawn is what the engine holds**: full pools, steps with no transfer,
      replay, jumps, moved nodes, trades and negative charts.
- [x] **Label placement** finds the nearest free spot on either side of a wire, so
      templates no longer pin label positions by hand.
- [x] **Recoloring a resource type** moves its resource with it.
- [x] **A stopped node says why**, from what the engine recorded: blocked, off, empty,
      a gate's real split (Stash 20/50%) or what a deal had over what it needed
      (Grain 1/5).
- [x] **Panels show values, not lessons.** Settings and analysis panels carry live
      readouts and link to the guide instead of explaining themselves.
- [ ] Replay colors a wire by its latest resource, since history keeps no color per
      flow.

## ✅ Reading a batch at a step

- [x] **The end of each run is not the last step.** After a goal, a step says how many
      runs got there, ended there or had already ended, and can count only the first.
- [x] **Follow a set of runs.** A range or a tail of one node's outcomes, narrowed by a
      second one on another node or step, shown against the rest and exported run by run.
- [x] **Spread apart from estimate**: a 50% band inside the 80% one, the mean's own 95%
      interval, tail percentiles, and a count when a tail or a rare outcome has few runs.
- [x] **Add runs** to a result on the same frozen setup, with an estimate of how many it
      takes to know a mean or a share within a chosen distance.
- [ ] Stop on its own once a result is close enough, with a hard limit and a method that
      stays honest when it looks along the way.

## ✅ Keep a result

- [x] **The last analysis stays** when the window closes, with its selection, and says
      when the model's rules have changed since. A batch without a seed records one.
- [x] **Open one run** of a batch on a canvas of its own, at any exact step, checked against
      the values the batch kept.
- [x] **Why a wire moved nothing**, or less than it asked for, recorded as the step is played:
      not due, a missed chance, a condition, stock, room or a share taken by others.
- [x] The same for gates, converters, delays, queues, traders and what the player decided.

## ✅ Turn a knob

- [x] **Try a change** on any wire or node (rate, chance, weight, starting amount) while
      watching another node: before and after from the same seed, where they split, where
      they agree again and where the dice part. Nothing changes until it is applied.
- [x] **Point at a spot on the chart** to find the values that lead there, out of about
      twenty played across the range: every value that ties, and the nearest when none
      comes close.
- [x] **Apply to run**: a wire's rate, chance or weight from the next step on, listed with its step.
  Rerun plays the run again and says whether it is the same; a change can be left out
- [x] Clicks on nodes in that list, played again and left out like the rest
- [x] Amounts changed by hand in that list

## ✅ Move between scales

- [x] **Fold a group** into its own frame: one chosen value, how many nodes and how many of
      them are blocked. Wires stop at the edge, and no run, seed or result changes.
- [x] **Find on the canvas** by name (Ctrl+F): nodes, groups and notes, also inside a folded group.
- [ ] Groups inside groups, and folding that gives the space back.

## ✅ Find a setting

- [x] **Search one parameter for a target** (batch window, `cli.js --find --target`):
      the value that just meets it, the one that clearly does and every value tried.
- [ ] Several parameters or several targets at once.

## ✅ Milestones

- [x] **Goals that do not end the run.** A node can watch for a value: a light on the
      canvas, first step, steps held and longest stretch in the panel, and a table
      across runs in batches and the CLI. Written `milestone >= 90` in `.econ`.
- [x] **Milestone rows** in parameter sweeps, two-parameter grids, sensitivity and
      branch comparisons: reached, held and longest stretch, paired run by run.

## ✅ Sensitivity analysis

- [x] **Parameter sensitivity heatmap.** From the Monte Carlo modal, "Run
      sensitivity" perturbs every diagram parameter by ±10% (configurable), one
      at a time, on isolated clones, and reports the **elasticity** of each
      tracked node's mean outcome to each parameter — the % change in the node
      per 1% change in the parameter. Results are a diverging green/red heatmap
      (same vs opposite direction, brighter = stronger) with the most-influential
      parameter called out and a CSV export. All batches share one seed (common
      random numbers) so cells reflect the parameter, not RNG noise; the live
      diagram is never touched.

## 🔮 Backlog — reviewed for usefulness

Ideas from a design review ("council of geniuses" pass), re-checked against the
app as it stands. The sensitivity dashboard, run-comparison overlay (as
Scenario branching), guided tour, worker pool, GIF export and embeddable live
widget have shipped (above).

**On demand** (build when a real user asks, not before):

- **Linked components.** A `ComponentRef` node whose instances follow the
  saved definition, so editing the module once updates every copy. Copies with
  their own params (above) cover reuse with different numbers; live links only
  pay off in big models edited after the fact, and they touch serialization,
  the editor, the .econ format, codegen and attribution.
- **Example gallery with live previews.** Thumbnails for Library templates.
  Low value: 11 templates with one-line descriptions, and loading one is a
  single undoable click.
- **External diagram importer.** Parse other tools' file formats into diagram
  JSON. Parked: needs real exported files to be a concrete job.

**Not planned:**

- **WASM engine.** Profiling puts ~40% of batch time in math.js formula
  evaluation, which WASM would not speed up; batch throughput is covered by the
  worker pool and single runs are fast enough.
- **Live collaboration.** Multi-user editing needs a sync server, and this is a
  static app with no backend by design.

---

## ⚠️ Known limitations & intentional design notes

- **Flow direction.** Push is the default; pools/drains can opt into pull mode
  (drawing from pool/source providers). Gates/converters/delays/queues always
  push; pull draws only from pool/source providers, so each connection is
  driven exactly once.
- **Goals are terminal on Run.** Reaching a goal stops the engine; pressing Run
  clears the goal and resumes (it re-triggers if still satisfied). No
  "resume past goal" mode yet.
- **Place tool stays active** after placing a node (rapid placement) unless the
  "↩ Auto" toggle is on, which snaps back to Select after one placement.
- **Capacity-blocked shares aren't re-routed mid-tick** when two connections
  target the *same* full node (rare); resources stay in the source pool and are
  retried next step (never lost).
- **Sub-unit fairness remainder** is handed out round-robin in connection
  order within a single pool's outputs, and round-robin in source-node order
  across competing pushers to the same target; only matters when capacity
  is exhausted and no even split exists.
- **Single time granularity** (integer steps); rates are rounded to integers.
