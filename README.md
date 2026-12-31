# Simulations — an economy & game-systems designer

[![tests](https://github.com/zntznt/simulations/actions/workflows/tests.yml/badge.svg)](https://github.com/zntznt/simulations/actions/workflows/tests.yml)

A browser-based tool for modelling resource economies and game-system feedback
loops, then **simulating** them step by step. Draw nodes and connections on a
canvas, press Run, and watch resources flow, accumulate, convert, and drain —
with charts, batch (Monte Carlo) analysis, and shareable diagrams.

Pure vanilla JavaScript. **No build step, no framework** — just static files and
an SVG canvas. The only runtime code dependency is a vendored copy of
[math.js](https://mathjs.org/) powering the formula language; Font Awesome icons
are vendored too.

![A running factory model: ore, belts and assembly, with resources moving along the wires](docs/img/megafactory.webp)

**New here?** [Build your first model](docs/GUIDE.md) step by step, with pictures.

---

## Quick start

There's nothing to install. Serve the folder and open it:

```bash
# any static server works; here's one that ships with Python
python3 -m http.server 8080
# then open http://localhost:8080/
```

Opening `index.html` directly via `file://` also works for the core editor and
simulation. A few conveniences (clipboard copy of share links, embed routing)
behave best over `http://`, so a local server is recommended.

The first run opens on an empty canvas with a welcome that offers a guided
tour. Use the **Library** to load the bundled samples, or start from scratch.
Later visits restore your last diagram.

To run an exact number of steps, click the step counter in the toolbar.

---

## What it does

You build a directed graph of **nodes** (pools, sources, drains, gates, converters,
registers, delays, queues, traders) joined by **connections** (resource flows or state
links). A discrete-time engine then advances the model one step at a time:

- Resources move along resource connections at configurable rates (fixed, dice,
  formula, or sampled from a statistical distribution).
- Contended pools split their output **max‑min fairly** and **work‑conservingly**,
  rotating leftover units among requests still waiting. Order breaks the first tie.
- State connections publish named variables, drive triggers, gate nodes with
  activators, and apply in‑place growth/decay — enabling feedback loops.
- The whole step **commits atomically**: incoming transfers become available together.

You can then analyse the model with live charts, export the run history, run
thousands of Monte‑Carlo trials, and share the whole diagram in a URL.

---

## Try an experiment

In **Library → Templates**, load **When does the shelf run dry?** You can also
open [restock.econ](docs/restock.econ) via **File → Open file**. The shop sells two units
per step. The emptier the shelf, the more likely the shop is to order a delivery.

1. In **Parameters → Try settings**, choose **EmptySteps** as the outcome.
   Change `delivery` as a control and `demand` as an assumption. Compare the
   preview with the controls-only run. **Discard** leaves the live model alone.
   To turn any other setting, select a wire or node and choose **Try a change**.
   **Apply to run** uses a wire's new rate, chance or weight from the next step on, in the run on screen only.
2. Run a **Monte Carlo** batch of 200 runs for 50 steps with seed `stock`.
   Select a bar for low
   **Sales**, then choose an earlier step under **At**. The statistics and spread chart
   follow those same runs, and every bar shows their part in lime. Clear **To** to
   take that value and up, or select a bar on another node to keep only runs that
   match both. **Open a run** plays one of them
   step by step, and **Export selected** saves just those runs. Goals, net flows and
   **Export all runs** still cover the whole batch. Very large batches offer final
   values only.
3. In replay, check **Restock → Shelf** and **Shelf → Sales** around an empty
   step. Did the missed sale happen when the shelf emptied, or later?
   Choose **Try after step** and change `delivery`. Compare when stock and sales
   first differ. **Keep experiment** holds that comparison for this visit.
   **Save readings** downloads both measured outcomes. **File → Open file**
   reopens them without rerunning the model or replacing the canvas.
4. In **Artificial player**, switch from **Top up** to **Default** to order
   every other step instead. Run the batch again. Which policy leaves the
   shelf empty more often?

The register counts empty steps using `Shelf_value`. Try
`Shelf_capacity - Shelf_value` in a new register to track space instead.
See [pool readings](docs/CONCEPTS.md#8-variables--registers) for naming rules.

## Feature overview

### Nodes
- **Pool** — accumulates resources (optional capacity).
- **Source** — emits resources; **infinite** by default or a **limited** finite stock that can run dry.
- **Drain** — consumes resources and tallies throughput.
- **Gate** — routes incoming resources across outputs by weight: **deterministic** (proportional, carrying fractions), **probabilistic** (weighted random per unit), **bag** (exact shares per cycle in a shuffled order), **priority** (highest weight first, overflowing down; a weight formula makes it a criterion), **least** (each unit to the emptiest target), or **all** (each output gets its full weight).
- **Converter** — consumes N held resources per conversion and emits an output (in its own colour/type).
- **Register** — a computed value from a **formula** over shared variables (chains across registers, resolved to a fixpoint each tick).
- **Delay** — holds a batch of resources for N steps, then releases them together.
- **Queue** — a FIFO line feeding one or more parallel `servers` (`servers ÷ processTime` throughput); a single server is the classic bottleneck with per‑item latency, distinct from Delay. Optional `maxLine` (balk) and `patience` (renege) model lost demand. Reports live metrics: throughput, average/longest wait, peak line length, balked/reneged losses.
- **Trader** — an atomic exchange between two partners: `A → T → B` means A pays the in‑rate to B and B pays the out‑rate back to A, all or nothing. Extra in/out pairs trade in wiring order; the trader itself never holds resources.

### Activation modes
`automatic` (fires every step), `passive` (only when triggered), `interactive`
(fired by a click or the artificial player), and `starting` (fires once on step 1).

### Connections
- **Resource connections** — rate modes: **fixed**, **dice** (`XdY`), **formula**
  (over shared variables), and **distribution** (normal / uniform / exponential /
  Poisson). Plus per‑connection **interval** (every N steps), **chance %**,
  **colour/type filter**, and a **condition** that compares the source value — or
  any named variable — against a threshold.
- **State connections** — publish a named **variable**; act as a **trigger** (`✷`,
  fire the target when the source fires), a **fail/reverse trigger** (fire the
  target when the source *fails* to act), an **activator** (`⊢`, the target may
  only fire while a condition holds), or a **modifier** (`Δ`, add `factor × source`
  to the target each step — negative decays; self‑loops enable interest/decay).

### Simulation engine
- Discrete time‑step engine with **atomic, order‑independent commits**.
- **Max‑min fair, work‑conserving** allocation under contention.
- **Capacity reservation** — no overfill, no resource creation/loss; capacity‑blocked shares are retried next step, never lost.
- **Pull mode** — pools/drains can draw along incoming connections from pool/source providers (`any` = partial, `all` = atomic). Each connection is driven by exactly one endpoint, so there's no double flow.
- **A canvas you can read at a glance**: every node type has its own shape, pools
  fill to their exact level, and wires take the colour of what they carry, thicker
  for larger amounts. Dots (or the resource's icon) travel along them.
- **Coloured resources** tracked end‑to‑end, with optional **named resource types** layered over the colours (with per‑type readouts and an optional icon, built‑in or your own SVG, that the resources travel as).
- **Shared variable store** + register formulas (chaining, fixpoint evaluation).
- **math.js formula language** — every formula (rates, registers, math variables) is evaluated with [math.js](https://mathjs.org/): `^` power, ternaries, comparisons, `round`/`floor`/`ceil`/`abs`/`min`/`max`/`sqrt`/`log`/`exp`/`mod`, trig, constants (`pi`, `e`), `random()`, `randomInt(a,b)`, `pickRandom([…])` (or `pickRandom([…], weights)`, by weight: with a matrix row `P[s, :]` as the weights, a Markov chain step is one formula), `binomial(n,p)` (successes in a dice pool, e.g. `binomial(5, 3/6)`), `hypergeometric(N,K,n)` (copies of a card in a hand drawn from a deck), `lookup(x, xs, ys)` (a curve through points, e.g. retention by day), and other numeric functions. Every formula can read `step`, the step being run (0 at reset), unless the model defines that name itself, and `prev(x, d)`, the value `x` had at the end of the last step (`d`, default 0, before the first). Older JavaScript-style spellings (e.g. `Math.round(x)`) still work. Since diagrams are untrusted input, formulas can't build ranges or matrices, assign variables or define functions.
- **Custom variables** — named values usable in any formula. Random kinds: **interval** (any number between min and max), **array** (one of a validated number list), **dice** (`XdY`), or **table** (one weighted row of named columns, each published as `name_column`), each with a **uniform or gaussian** distribution. Computed kind: **math**, a formula over the other variables. All re-evaluate **every step** or **once per Run press**.
- **Goals / end conditions** on any node halt the run when met.
- **Plugin hooks** — `SimEngine.use({ onNodeFire(node, engine), onTransfer(transfer, engine), onStepEnd(engine) })` adds custom behaviour without forking the engine (load it from a `<script>` after `js/engine.js`, or the console); it returns a function that unregisters the plugin.

### Time & agents
- **Time modes** — `sync` (turn‑based: every automatic node fires each step) or `async` (real‑time: each automatic node fires on its own *fire every* / *phase* rhythm).
- **Artificial player**: a scripted actor that fires interactive nodes during a run, on a fixed interval, while a condition holds or with a chance that falls as a target approaches. Switch profiles to compare rules. An attempted action does not guarantee a transfer.

### Editor
Place / select / move / delete; click‑ or drag‑to‑connect; pan & zoom (wheel,
fit, minimap); undo/redo; marquee multi‑select, shift‑click, copy/paste/duplicate, group
delete; grid snap; optional auto‑revert to the Select tool after placing; touch /
mobile support (single‑touch gestures, two‑finger pinch‑zoom & pan); an
accessibility pass (keyboard tool shortcuts, focus outlines, ARIA roles/labels,
higher‑contrast text); plus **container groups**, **sticky notes**, and **on‑canvas
charts** as annotations (groups, notes, and charts are **drag‑resizable** by their
corner handles).

### Diagram settings rail
A far‑right icon rail holds the **diagram‑wide** settings, each opening in the
properties panel so they're never crammed together: **time mode**,
**parameters**, **custom variables**, **resource types**, the **artificial
player**, **scenario branches** (checkpoint / fork / compare), **design
tests** (Checks), **feedback loops** (Loops), and a live
**variable watch** that ticks with the simulation. Clicking
a rail icon shows that editor in the panel; selecting a node or connection hands
the panel back to the selection. The left palette stays for tools/nodes and the
top bar for run/zoom/file controls.

### Analysis & data
- **Feedback-loop detection** — the Loops rail panel finds every feedback cycle in the causal graph (flows, triggers, activators, modifiers, and formula reads via published variables) and classifies it **reinforcing (R)**, **balancing (B)**, a pure **resource circulation (F)**, or **unclear (?)** from link polarities; formula links are probed numerically. Click a loop to spotlight it on the canvas; `cli.js --loops` prints the same table.
- **Faucets and sinks** — the Flows rail panel lists, for each resource colour, what creates it (sources, converter outputs, positive modifiers) and what destroys it (drains, converter inputs, queue losses, negative modifiers) per step over the run, with each one's share and the net (inflating, deflating or balanced). A batch run adds each resource's net per step with a 95% interval, so "inflating" means clearly above 0. A parameter sweep adds each resource's net per step at every value and its run-by-run difference from the first, and estimates where each net crosses 0 (the value that brings a resource back to balanced) with a 95% range and about how many runs would halve it; Zoom in reruns the sweep over that range. `cli.js --sinks` prints the table after a single run, the intervals with `--runs`, and the same per value with `--sweep`.
- **Spike attribution** — click any point on the timeline to see **why** that value changed there: per‑connection inflows and outflows, applied modifiers, and internal changes (conversions, queue losses), summing exactly to the delta even on stride‑sampled long runs. The contributing connections spotlight on the canvas while the breakdown is open; `cli.js --why "Gold@120"` prints the same from the terminal.
- **Scenario branching** — checkpoint the simulation mid-run (full state: resources, in-flight queues, variables, history), fork back to it with any tweaks, and run forward again. The previous run is kept automatically as a **ghost branch** — dashed, faded traces overlaid on the timeline chart (same colour = same node across timelines), toggleable from the legend or the Branch rail panel. Reset still returns to the true run start, and with no run seed it replays the latest branch's luck, so a tweak is compared against the same rolls (**Reset with new luck** rolls fresh once). The Branch panel lists each node's difference from the latest branch at the same step. **Check with a batch** reruns the branch's model and the current one 200 times on shared seeds and gives each difference a 95% interval, plus goal reached (%) and steps to goal when the model has a goal. Session-only — branches aren't saved with the diagram.
- **Global timeline chart** — every tracked node's value over time, with a legend.
- **On‑canvas charts** — live charts placed in the diagram itself, tracking chosen nodes (line / area / bars / step), plus a **phase portrait** style that plots one node against another in state space — limit cycles draw themselves as orbits, equilibria as inward spirals.
- **Fold a group** — put a group's nodes out of sight and show one live value, the node count and how many are blocked, with the wires that cross its edge. A view only: runs, seeds and results are untouched.
- **Milestones** — watch any node for a value without ending the run: when it was first
  reached, how many steps it held and the longest stretch in a row, live and across a batch.
- **Monte Carlo / batch runs** — run N isolated simulations for up to M steps and report per‑node distributions (mean with its 95% interval, sd, min / p10 / p50 / p90 / max, optional p1 / p5 / p95 / p99, and a count when fewer than ten runs depart from a value the rest share or a tail has too few) plus **time to goal** (reach rate, the step by which half, 90% and (from 100 runs) 99% of all runs reached it, each with a distribution‑free 95% interval, a reached‑by‑step curve, and with several goals the share of runs each one ended, such as win vs loss, with same-step ties counted apart), and a **spread over time** fan chart (middle 80% and 50% bands, median, and the mean with its 95% interval at each step) for any node — non‑destructive to the live diagram. **Add runs** to a result without starting over (100 and 100 more is exactly the 200), with an estimate of how many it takes to know a mean or a share within a chosen distance. Batches run on a pool of **Web Workers** (falling back to time‑boxed chunks in the page) with live progress, so the UI never freezes.
- **Seeded, reproducible randomness** — set a **run seed** in the Simulation panel to make a live run reproducible, or give a batch its own seed in the Monte Carlo modal; use the same model and engine version to reproduce results bit for bit. Every stochastic decision (dice, distributions, chance %, probabilistic gates, custom variables) draws from the seedable RNG, and the headless CLI's `--seed` flag does the same from the terminal.
- **Parameter sweeps** — vary one diagram parameter across a range (e.g. 5 values from 0.5× to 1.5×) and compare per‑node means and goal reach‑rates side by side, one column per value, plus each value's difference from the first, paired run by run on the same seeds so a small real change stands out from noise. Pick a second parameter for a grid over both: a heatmap per node, goal reach-rate or steps to goal, and the interaction at the corners (does one knob change what the other does?). Runs on clones; the live diagram is untouched.
- **Find a setting** — name a target ("the shop runs dry in at most 5% of runs") and one
  parameter, and the app searches for the value that meets it, with its 95% interval.
- **Sensitivity analysis** — perturb every parameter ±10% (configurable) and get a diverging heatmap of each node's **elasticity** (the % change in its mean outcome per 1% change in the parameter), so the knobs that matter most stand out at a glance. The most‑influential parameter is called out, and results export to CSV. Runs on clones with common random numbers, and every cell carries a 95% interval from the run-by-run differences: cells that could be chance are faded and left out of the ranking. Models with a goal add rows for the share of runs that reach it and the steps to get there.
- **Raw results export** — download the Monte Carlo batch as CSV (one row per run, one column per node) for R / pandas / spreadsheets, alongside the in‑app stats.
- **CSV export** of the recorded run history.
- **Full‑run history at bounded memory** — long runs are recorded with an adaptive stride (the history always spans step 0 → now at 300–600 samples) instead of silently dropping the oldest steps.
- **Per‑type readouts** — holdings by type on each node, and live totals across the whole diagram.

### Persistence & sharing
- **localStorage autosave** with a recovery banner on next launch.
- **Diagram library** — save, rename, load, and delete named diagrams.
- **Components** — save a selection as a reusable component; the params its formulas use become fields on insert, and each copy gets its own param (`rate`, `rate_2`, …).
- **JSON** save/load, **SVG / PNG** export of the diagram, and **animated GIF** export of the next 60 steps of the run (the run is put back afterwards).
- **Shareable URL** — the whole diagram is compressed into the URL hash (`#z=…`; older `#d=…` links still open); opening it restores the diagram, even in a tab where the app is already open. `?embed` (or `#embed`) hides the editing chrome for a clean, embeddable view; **File → Copy embed code** copies a ready `<iframe>` that plays on load (`?embed&play`).

### Economy as code
- **`.econ` text format** — save/open the diagram as readable, diff‑friendly text
  that lives happily in git (one line per node/connection; full round‑trip with
  the canvas). Coordinates are optional: nodes without them are laid out by
  flow, and `fit=` groups wrap their members. See **[docs/ECONOMY_AS_CODE.md](docs/ECONOMY_AS_CODE.md)**.
- **Design tests (assertions)** — checks like `always gold < 500` or
  `eventually score >= 100`, run per step (and across Monte Carlo trials),
  plus `on average: K = 3`, which checks a batch mean against an exact value
  at 99.9%.
  Edit and run them in the **Checks** rail panel; they save with the diagram
  (`assert` lines in `.econ`), and `cli.js --check` runs the same suite with a
  non‑zero exit on failure — balance regressions become CI failures.
- **Export as JS module** — compile the diagram + engine into one
  dependency‑free `.js` file with a `createEconomy()` API (`step/run/get/set/
  fire/onStep`), so the economy you designed is the economy your game ships.

For the **why** and **how** behind the model — the tick order, the fair‑allocation
algorithm, the one‑step variable lag, and more — see
**[docs/CONCEPTS.md](docs/CONCEPTS.md)**. For dice and card odds, pity timers, risk
of ruin, Markov chains and game theory (replicator dynamics, matchup metas,
iterated games), see the tested models in **[docs/RECIPES.md](docs/RECIPES.md)**.

---

## Headless CLI

The model and engine are DOM‑free, so diagrams can be simulated from the command
line — for scripting, CI, or piping into other analysis tools:

```bash
# single run → per-step CSV trace on stdout
node cli.js my-diagram.json --steps 500 > trace.csv

# Monte Carlo summary stats (reproducible with --seed)
node cli.js my-diagram.json --runs 1000 --steps 200 --seed 42

# raw per-run final values as CSV, with a parameter override
node cli.js my-diagram.json --runs 500 --csv --param mine_rate=3 > samples.csv

# one batch per value of a parameter, all on one seed
node cli.js my-diagram.json --runs 500 --sweep mine_rate=1:5:5

# a grid over two parameters, and whether they work together
node cli.js my-diagram.json --runs 500 --sweep drop=0.01:0.05:3 --sweep pity=20:100:3

# which parameter moves each node (and the goal) most, nudging each by 10%
node cli.js my-diagram.json --runs 500 --sensitivity 10

# each node's mean, p10, p50 and p90 at every step, across runs
node cli.js my-diagram.json --runs 500 --bands > bands.csv
```

`--param name=value` (repeatable) overrides diagram parameters without editing
the file; `--seed` makes any run or batch bit‑for‑bit reproducible. Save a
diagram with **File → Save as JSON** (or take one from the library) to feed it
to the CLI. Files ending in `.econ` are parsed as the text format automatically.

Before running an unfamiliar model:

```bash
node cli.js docs/restock.econ --inspect
node cli.js docs/restock.econ --validate
```

`--inspect` prints JSON with the seed, parameter values, available names, pool
readings, nodes, links, saved assertions and any static issues. Use `--to-dsl`
for the actual formulas. `--validate` reports just the checks: graph IDs,
types and endpoints, formula syntax and names, and saved assertion syntax.
Both accept only a model file. Neither resets the engine, samples values or
tests outcomes. Exit 0 means no static findings, 1 a usage or load error,
2 findings. Use `--check` to actually run the saved assertions.

### Compare two paths, not just their endings

```bash
node cli.js docs/repayment.econ --steps 14 --compare wage=2:3
node cli.js docs/repayment.econ --steps 14 --param wage=2 --why Paid@5
node cli.js docs/repayment.econ --steps 14 --param wage=3 --why Paid@5
```

Both runs finish with **15 paid**. The JSON comparison shows that Paid first
differs at step 5 (5 vs 6), last differs at 9 and agrees from 10 onward.
The two `--why` runs show what entered Paid at step 5: 2 vs 3 from Pending.

To follow that difference on the canvas, open `docs/repayment.econ` via
**File**, then **Params → Try settings**. Choose **Paid**, set **Steps from
reset** to 14, and try **wage** 3. Open **Trial over time**. Focus the plot,
press Home, then Right five times. **Moved at 5** shows the two transfers
without changing the model.

For other files, match the seed and starting parameters first. Try settings
and CLI single runs start at reset and stop even if a goal is already met
at step 0. Use **Step** for manual stepping. **Run** can draw fresh values
even with the same seed: `resampledOnRun` lists per-play variables.

`--compare name=from:to` uses the saved seed or `--seed`. Other `--param`
overrides apply to both sides. It compares ordinary CLI readings by node ID
from reset through the last shared step, never extending an early finish.
A null first difference means no measured difference in that overlap.
First and last differences need not span a continuous disagreement.
As in Fieldwork, sustained agreement requires equal run lengths and a
matching tail after a difference of at least two samples and at least 10%
of the step count. A shared seed does not guarantee matched draws:
`firstRandomStateDifference` flags the first observed split in random state.
For batch statistics across many runs, use `--sweep` instead.

### Economy‑as‑code workflows

```bash
# design tests: fail CI when a balance change breaks the economy (exit code 2)
node cli.js economy.econ --steps 300 \
  --assert "always gold < 500" \
  --assert "eventually tutorial_done >= 1" \
  --assert "at step 60: churn <= 3"

# or run the suite saved in the diagram itself (the app's Checks rail panel /
# `assert` lines in .econ files)
node cli.js economy.econ --check

# the same assertions across 1000 Monte Carlo trials; tolerate 5% unlucky runs
node cli.js economy.econ --runs 1000 --seed 42 --pass-rate 95 \
  --assert "at end: gold >= 100"

# assertions can live in a file (one per line, // comments)
node cli.js economy.econ --assert-file economy.checks

# convert between formats (text ↔ JSON)
node cli.js economy.json --to-dsl  > economy.econ
node cli.js economy.econ --to-json > economy.json

# emit a standalone, dependency-free JS module of the economy
node cli.js economy.econ --emit economy.module.js
node -e "global.math=require('./vendor/math.min.js'); const E=require('./economy.module.js');
         console.log(E.createEconomy({seed:42}).run(200).values())"
```

The `.econ` grammar, assertion language, and generated‑module API are documented
in **[docs/ECONOMY_AS_CODE.md](docs/ECONOMY_AS_CODE.md)**.

---

## Keyboard shortcuts

> Press `?` in the app (or the `?` button, top right) for the full in‑app
> overlay, including mouse gestures.

| Key | Action |
| --- | --- |
| `S` | Select tool |
| `D` | Delete tool |
| `R` | Resource‑connection tool |
| `T` | State‑connection tool |
| `?` | Shortcuts & gestures overlay |
| `Ctrl/⌘ + Z` | Undo |
| `Ctrl/⌘ + Shift + Z` / `Ctrl + Y` | Redo |
| `Ctrl/⌘ + C` / `V` / `D` | Copy / paste / duplicate selection |
| `Ctrl/⌘ + A` | Select all nodes |
| `Ctrl/⌘ + 0` | Fit / reset view |
| Arrow keys | Nudge selection (`Shift` = fine) |
| `Delete` / `Backspace` | Delete selection |
| `Esc` | Cancel pending connection / clear selection |

---

## Bundled examples

Each is a self-contained systems model with emergent behaviour, shipped with an
explanatory note and (all but Barter Economy) an on-canvas chart. Open the
**Library** to load one.

### Concept demos — one idea each, easy to read

- **Predator & Prey** — coupled populations settle into a stable limit cycle (foxes peak just after rabbits). Logistic growth via a register, predation via a formula rate, starvation via a self-modifier.
- **Epidemic (SIR)** — the textbook outbreak curve; infections crest exactly as the effective reproduction number Rₑ falls through 1, and the run halts when the outbreak fades.
- **Supply Chain** — ore smelted 2:1 into ingots and shipped through a 3-step delay; nothing sells until the pipeline fills, then output holds steady. Speed up the mine to create a bottleneck.
- **Barter Economy** — two towns swap grain for timber through a Trader (an atomic 2-for-2 exchange); each storehouse ends up holding both colours.
- **Service Desk** — a single-server queue with random (Poisson) arrivals; the line builds and clears — the M/D/1 queue behind every checkout.

### Sprawling demos — full systems at production scale

Each is a large (29–37 node), multi-subsystem model that exercises nearly every
engine feature at once, designed by a panel of domain experts and tuned to
produce rich, non-degenerate dynamics. Open the **Timeline** and press **Run**.

- **F2P Mobile Economy** (32 nodes) — a free-to-play live-ops loop: energy regen → play levels → Gold/XP faucets, a sqrt XP→level curve gating an Elite stage via an activator, a probabilistic gacha gate (70/22/7/1% rarity), a battle pass, a gold→gear crafting sink, and a DAU birth-death process feeding an IAP gem faucet. Faucets and sinks self-balance into limit cycles.
- **Civilization Empire** (34 nodes) — a 4X economy: logistic population that follows an S-curve up to a food-determined carrying capacity; five yields (food/production/gold/science/culture); buildings as converters; and a Science-accumulation tech tree that unlocks four techs in sequence (irrigation, drama, banking, university): Irrigation lifts food, Drama opens Theaters through an activator, Banking boosts market gold and University boosts science.
- **Megafactory Line** (35 nodes) — a 4-tier automated factory (extraction → smelting → components → assembly/shipping) with finite ore, belt delays, a serial assembly queue, a probabilistic QC gate and pull-mode dispatch. A deliberately undersized circuit buffer drained by a slow station creates classic capacity back-pressure.
- **Business Cycle** (31 nodes) — a circular-flow macroeconomy: households↔firms money circulation, a gate splitting income into consume/save/tax, banking with interest and an accelerator, government deficit spending, and countercyclical central-bank stimulus through a policy lag that makes output overshoot — a self-sustaining boom-bust cycle.
- **Food Web** (29 nodes) — a four-trophic ecosystem: seasonal sunlight and recycled nutrients feed logistic producers; three grazers, two carnivores and an apex predator couple through Lotka-Volterra predation; a decomposer loop closes the nutrient cycle. Prey and predators cycle against each other, and the foxes boom, crash and stay scarce for hundreds of steps; with the apex predator hunting less they rebound twice before fading.
- **Auction Economy** (37 nodes) — a player-driven MMO virtual economy: three gathering→refining chains (with a Forge delay and a Brew queue), a tier-2 toolsmith, an auction house built on Traders, and scarcity-driven price registers feeding price-elastic demand. Stocks and prices oscillate around a balanced gold faucet/sink loop. Exercises all nine node types.

### Probability and game theory: small register models with exact answers

Each saves a check that pins the exact value, and a unit test runs them all.
Most are read from a batch run (**Analysis → Monte Carlo**). The `.econ`
versions, and more, are in [docs/RECIPES.md](docs/RECIPES.md).

- **Dice Pool**: successes on 5d6 where a 1 or 2 succeeds. A batch draws the histogram; P(2 or more) is 53.9%.
- **Pity Timer**: a 2% drop guaranteed on pull 50. The batch mean of pulls is the expected wait, 31.8.
- **Markov Chain**: three states with one absorbing. The average end step is the expected time to absorption, 5.29.
- **Hawk and Dove**: replicator dynamics; hawks settle at V / C. No randomness, so one run is the answer.
- **Matchup Meta**: four factions and a win chance table; the faction that loses to the field (Knight) drops out.

---

## Architecture

Plain `<script>` includes, loaded in dependency order from `index.html`. No modules,
no bundler.

| File | Responsibility |
| --- | --- |
| `js/model.js` | Data classes — `MNode`, `MConnection`, `MGroup`, `MNote`, `MChart`, `Diagram` — plus pure helpers (`evalFormula`, `rollDice`, `sampleDist`, `dominantColor`). No DOM. |
| `js/engine.js` | `SimEngine` — the tick loop, fair allocation, triggers/activators/modifiers, variables & registers, and Monte Carlo. No DOM. |
| `js/renderer.js` | `Renderer` (SVG drawing, hit‑testing, pan/zoom) and `BallSystem` (flow animation). |
| `js/editor.js` | `Editor` — pointer/keyboard/touch input, tools, selection, drag‑to‑connect. |
| `js/charts.js` | `Sparkline` and `TimelineChart` (canvas 2D). |
| `js/kb.js` | Concept‑guide / knowledge‑base article content shown in the in‑app help. |
| `js/app.js` (+ `js/app-props.js`, `-demos`, `-analysis`, `-fields`, `-library`, `-clipboard`, `-export`) | `App` — one logical class split across prototype‑mixin files: toolbar, properties panel, persistence, examples, import/export, Monte Carlo / sweeps / sensitivity, and clipboard. |
| `js/mc-pool.js` | Browser‑only Web Worker pool that runs Monte Carlo batches off the main thread. |
| `js/dsl.js`, `js/assertions.js`, `js/codegen.js`, `js/loops.js`, `js/attribution.js` | Economy‑as‑code and analysis layer: `.econ` text format, design tests, JS module export, feedback‑loop detection, spike attribution. No DOM. |
| `js/gif.js` | Animated GIF encoder for the GIF export. No DOM. |
| `cli.js` | Headless Node runner: simulate a diagram (JSON or `.econ`) from the terminal (traces, Monte Carlo, seeds, param overrides, assertions, loops, attribution, format conversion, module export). |
| `css/style.css` | All styling. |
| `vendor/math.min.js` | Vendored [math.js](https://mathjs.org/) bundle — the formula evaluator. |
| `index.html` | Markup + script includes. |

**Data flow.** `App` owns a `Diagram`, a `SimEngine`, a `Renderer`, and an `Editor`.
The engine mutates the diagram and calls back on each step; the app re‑renders, drives
animations, updates charts, and refreshes the panel. The model layer is intentionally
DOM‑free so it can be unit‑tested headlessly and reused (e.g. Monte Carlo clones a
`Diagram` + `SimEngine` per trial).

**Serialization.** `Diagram.toJSON()` / `loadJSON()` are the single source of truth
for persistence — used by save/load, the library, autosave, undo/redo snapshots,
shareable URLs, and the test round‑trips. New fields are written only when they
differ from defaults, keeping saved files small and forward‑compatible.

---

## Testing

**Headless unit tests** (no browser; loads `model.js` + `engine.js` into a sandbox):

```bash
node test/run.js            # no install needed
node test/run.js "seed"     # only tests whose name contains "seed"
```

Covers core flows, fair contention, capacity integrity, registers/formulas,
gating, triggers/activators, end conditions, finite sources, queues, state
modifiers, pull mode, distributions, time modes, the artificial player, and
serialization round‑trips for every model type.

**Browser smoke test** (Playwright + Chromium) — exercises the real app and fails
on any console/page error:

```bash
# in one shell: serve the app
python3 -m http.server 8080
# in another: run the smoke test
npm install && npx playwright install chromium   # once
npm run smoke
# override the URL with SMOKE_URL if needed
```

Both suites run automatically on every push to `main` and every pull request via GitHub Actions
(`.github/workflows/tests.yml`); the badge at the top of this file reflects the
latest run. (`test/export.js` is a manual‑run export check, not part of CI.)

---

## Browser support

Modern evergreen browsers (Chrome, Firefox, Safari, Edge). Uses SVG, Canvas 2D,
`localStorage`, the Clipboard API (with a prompt fallback), and standard ES2020+
JavaScript. No transpilation.

---

## Roadmap

All P1, P2, and P3 items in [ROADMAP.md](ROADMAP.md) are implemented. The roadmap
also records intentional design decisions and known limitations.

---

## License

This project is licensed under the **GNU Affero General Public License v3.0**
(AGPL‑3.0). See [LICENSE](LICENSE) for the full text. In short: you are free to
use, study, modify, and share it; if you run a modified version as a network
service, you must offer its source to your users under the same license.
