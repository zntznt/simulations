# Concepts — how the simulation model works

This is the durable reference for the **model and engine** — the parts that don't
change when the UI is redesigned. If you want the feature list and how to run the
project, start with the [README](../README.md).

Everything here is implemented in two DOM‑free files: `js/model.js` (data) and
`js/engine.js` (behaviour). They're loaded into a sandbox by `test/run.js`, so every
rule below is exercised by the unit suite.

---

## 1. The big picture

A **diagram** is a directed graph of **nodes** connected by **connections**, plus a
shared **variable store**. A **discrete‑time engine** advances the model one
**step** (tick) at a time. Each tick:

1. Decides which nodes fire this step.
2. Lets each firing node propose resource movements and trigger others.
3. Resolves contention fairly and respects capacity.
4. **Commits all movements atomically.**
5. Applies in‑place modifiers, then refreshes variables and registers.

Because the commit is atomic, conditions read a start‑of‑step snapshot, and pool and
source contention is fair‑allocated, the result of a step mostly does **not** depend on
the order nodes happen to be stored in. The few exceptions are listed in §14.

---

## 2. Nodes

Every node has a position, label, **activation mode**, optional **capacity**, and an
optional **end/goal condition**. Resource‑holding nodes track a `colorMap`
(`{ color: count }`) so resources keep their identity as they move.

| Type | Role | Key fields |
| --- | --- | --- |
| **Pool** | Accumulates resources. | `capacity`, `flowMode`, `pullPolicy` |
| **Source** | Emits resources. Infinite by default; toggle **Limited** for a finite stock that runs dry. | `resourceColor`, `limited`, `produced` |
| **Drain** | Consumes resources; tallies `drained`. | `flowMode`, `pullPolicy` |
| **Gate** | Routes incoming resources across outputs by weight. | `gateMode` (`deterministic` / `probabilistic` / `bag` / `priority` / `least` / `all`) |
| **Converter** | Consumes `inputAmount` held resources (or a multi‑colour `inputRecipe`) per conversion, emits what fits by default. **Complete batch** keeps the inputs unless all outputs fit together. | `inputAmount`, `inputRecipe`, `outputColor`, `capacity`, `completeBatch`, `batchLimit` |
| **Register** | Computed value from a formula over variables. | `formula`, `value` |
| **Delay** | Holds a batch for `delay` steps, then releases it together. | `delay` |
| **Queue** | FIFO line feeding `servers` parallel servers; each unit takes `processTime` steps, so throughput is `servers ÷ processTime`. Optional `maxLine` (balk) and `patience` (renege) model lost demand; an optional `processFormula` draws each unit its own service time. Tracks live metrics (throughput, waiting time, peak line, balked/reneged losses), published as `<Label>_waiting`, `_served`, `_avgWait`, `_maxWait`, `_peak`, `_balked` and `_reneged` for formulas and assertions. | `processTime`, `servers`, `maxLine`, `patience`, `processFormula` |
| **Trader** | Atomic exchange between two partners: `A → T → B` means A pays the in‑rate to B and B pays the out‑rate back to A — all or nothing. Extra in/out pairs trade in wiring order. | `trades` |

**Display vs. chart value.** A node's `chartValue` (used by history, charts, and
goals) is its resource count for pools/gates/converters/queues/delays, `drained` for
drains, `value` for registers, the remaining stock for a limited source (0 for
an infinite one), and the completed-exchange count for a trader.

**Starting amount.** A resource‑holding node's starting stock is simply what it holds
when the run begins — you set it on the node (a pool can start holding 50, say). There
is no separate "initial value" field: whatever a node holds at step 0 *is* its starting
amount, and `reset()` restores every node to it. Resource counts never go below 0 (§14).

**Trader details.** The trader never holds resources — its connections are trade
routes that only the trader itself drives when it fires (pools won't push into
one). A trade executes only if both sides can pay their full rate *and* receive
what the other pays (capacity is credited with what a node pays away, so a full
pool can still swap like‑for‑like). Each connection's colour filter constrains
what that side pays; resources keep their colours as they change hands. An
unlimited source may be a partner (it pays freely but accepts nothing back, so
the return rate must be 0). When several traders pay out of the same node and it
can't cover them all, they take turns: the one that missed out goes first next
time.

---

## 3. Activation modes

| Mode | Fires when… |
| --- | --- |
| `automatic` | Every step (subject to the time mode — see §8). |
| `passive` | Only when **triggered** by a state connection. |
| `interactive` | When clicked, or fired by the **artificial player**. |
| `starting` | Once, on step 1. |

A node can additionally be **gated by activators** (§5): even an automatic node
won't fire while an incoming activator's condition is false.

---

## 4. Resource connections

Resource connections move resources from source to target. Their **rate** is
evaluated each time they fire:

| Rate mode | Meaning |
| --- | --- |
| **fixed** | A constant number. |
| **draw** | Draw one item without replacement from a pool or limited source. Each eligible unit has the same chance. A color filter restricts the choice. |
| **available** | Request all stock matching the wire’s filter from a pool or limited source. Room, sharing and pull policy still apply. |
| **dice** | `XdY` notation, e.g. `2d6` → 2–12. |
| **formula** | A [math.js](https://mathjs.org/) expression over the shared variables, e.g. `treasury * 0.1`, `round(gold ^ 1.5)`, `a > 5 ? 10 : 0`, `randomInt(1, 7)`, `binomial(n, s / 6)` (successes among n d6 that roll s or under), `hypergeometric(N, K, n)` (successes among n cards drawn without replacement from N holding K), `lookup(x, xs, ys)` (the curve through points (xs, ys) at x, straight between points and flat past the ends), `step >= 1 ? x : 0` (the built-in `step` is the step being run: 0 at reset, 1 on the first step; a param, variable, state connection or register named `step` takes its place), `prev(Bravery, 3)` (the value Bravery had at the end of the last step, 3 before the first; `prev` does not make a register wait for the one it names, so two registers can read each other a step apart). Older JavaScript‑style spellings like `Math.round(x)` still work. Formulas may only call numeric functions (the list is `_FORMULA_FUNCTIONS` in `js/model.js`) and can't build ranges (except a whole row or column, `M[i, :]`), assign variables or define functions, because a diagram is untrusted input. Anything else, including invalid names or a formula that gives a list instead of a number, evaluates to 0, and the CLI and editor say which formula and why. |
| **distribution** | A sample from `normal` (mean, std), `uniform` (min, max), `exponential` (mean), or `poisson` (λ). Always a non‑negative integer: `uniform` with whole bounds gives each whole value an equal chance, and other draws round at random so a fractional mean like 0.3 holds on average. |

Additional per‑connection controls:

- **Interval** — only fire every N steps.
- **Chance %** — fire with probability `chance/100` each time.
- **Colour / type filter** — only move resources of a given colour (type).
- **Condition** — compare the **source value** *or* a **named variable** against a
  threshold with `> >= < <= == !=` or `between` (two thresholds, inclusive), or write a
  **formula** (`condRefMode: 'formula'`, `condFormula`) that fires the connection while it
  is nonzero; skip the connection when false.

A resource connection **out of a gate** carries a **weight** (its share of the
split) instead of a rate. A weight can be a fixed number *or* a **formula** over
the shared variables — re‑evaluated each step, just like a formula rate — so the
split itself can shift as the run unfolds (e.g. send more flow down the hard
branch as `difficulty` climbs). An invalid or negative formula weight routes
nothing down that output.

The engine requests whole resources. A fixed rate of 0.3 asks for 1 with
30% probability and 0 otherwise, **not** exactly 3 every ten steps. Stock
and room may reduce delivery. The inspector shows request odds, not wire
activation chance. Whole requests use no rounding draw.

### Choose what happens to a fraction

- **Random event:** use 0.3 for an occasional whole request.
- **Divisible amount:** for exactly $0.30, count cents and request 30.
  Scale opening stock, capacity, prices and thresholds together. Use a
  separate stock for indivisible goods. A shared capacity counts raw units,
  not their economic value. Two competing claims can split 100 cents evenly
  but cannot split one whole item. A queue serving one unit at a time sees
  100 cents as 100 jobs: queue the order, not its price.
  Keep counts and intermediate integer calculations
  within the safe range (at most 9,007,199,254,740,991).
- **Scheduled release:** on an automatic source, use
  `floor(step * 3 / 10) - floor((step - 1) * 3 / 10)` to request one
  whole item at steps 4, 7 and 10. A full destination at step 4 misses
  that release. For a continuing obligation, give the source a single
  output and publish its cumulative production as `sent` on a state wire.
  Use `max(0, floor(step * 3 / 10) - sent)` instead. If the first slot
  opens at step 6 the missed item is requested again. This clock accrues
  even while blocked. For settlement delays, [count pending payments too](#signed-balances-and-delayed-repayment).

---

## 5. State connections

State connections carry **information**, not resources. One connection can play any
combination of these roles:

- **Variable** — each step, publish the source's value under a name into the shared
  store (pool count, source `produced`, drain `drained`, register `value`, or trader
  trade count). Use
  it in register or rate formulas.
- **Trigger (`✷`)** — when the source fires, immediately fire the target. Drives
  cascades and on‑demand passive nodes. The cascade is loop‑guarded (a node fires at
  most once per tick, and each fire queue stops after 5000 entries) so cycles can't
  hang the engine.
- **Choose one** — on a Source’s forward trigger, choose one wire per firing.
  For example, give `source Button interactive chooseOne=true` two passive
  targets with `Button ~> A trigger weight=1` and `Button ~> B trigger weight=3`.
  Each click picks A or B with shares 1/4 and 3/4. No resource output is needed.
  A Source with resource outputs must still fire normally. Zero disables a wire;
  no positive weights means no selection. Independent chances and rhythms are
  suspended, not erased. Failure triggers are separate. The marker shows the
  last selection at this step, not delivery: a blocked target gets no retry,
  and even a fired target may lose a claim during settlement.
- **Fail / reverse trigger** — fire the target when the source **fails** to act this
  step (e.g. an empty pool, a dry limited source). The opposite of a trigger.
- **Activator (`⊢`)** — the target may only fire while the source value satisfies a
  condition.
- **Modifier (`Δ`)** — adjusts the target's resources **in place** each step (no
  resource flows), in one of four **modes**:

  | Mode | Effect each step |
  | --- | --- |
  | `rate` *(default)* | add `factor × sourceValue`. `factor` is a *fraction*, so `0.05` means **+5%** — this is interest/growth; a negative factor decays. |
  | `step` | add a flat `factor` every step. |
  | `pulse` | add a flat `factor` only on steps when the source **fired**. |
  | `delta` | add `factor × (change in sourceValue since last step)`. |

  The amount can be a **formula** (over the shared variables) instead of a constant.
  Modifiers target only **pools and converters**, respect capacity, never push a
  target below 0, and read the **committed, post‑flow** state. The per‑step delta is
  **rounded to a whole unit by chance** (§14): a delta of 0.3 adds 1 unit 30% of the
  time, so a small percentage of a small pool still moves at the right average rate.
  Self‑connections are allowed: a node modifying itself is how you do in‑place
  interest, decay, or a homemade **clock** (`step` mode, `+1` per step).

---

## 6. Flow direction: push vs. pull

By default flow is **push**: a firing source/pool/gate/converter/delay/queue drives
its outgoing connections.

Pools and drains can instead be set to **pull**. A pull node draws each incoming
connection's rate from its provider (a pool's stock or a source). `pullPolicy`
controls partial vs. atomic:

- **any** — take whatever each provider can supply.
- **all** — move nothing unless **every** provider can supply its full rate.

When several pull nodes draw on the same pool, the pool is split fairly among them
(each gets a unit before any gets a second, and a leftover unit takes turns). A
**pull‑all** node whose full rate doesn't fit in its share takes nothing, and its
share goes to the others.

Each connection is driven by exactly one endpoint — **pull takes precedence** — so a
connection is never double‑counted.

---

## 7. The tick, in order

From `SimEngine._tick()`:

1. **Seed the fire queue.** Automatic nodes (subject to the time mode) and, on step
   1, starting nodes. Triggers cascade as nodes fire (loop‑guarded).
2. **Fire each node.** A pull node draws its inputs before it pushes. Gates,
   converters and pull draws claim target room as they fire; pools and sources queue
   push proposals. Arrivals accumulate in a per‑tick context, so no target is
   credited yet.
3. **Reverse triggers.** Automatic nodes that *didn't* fire pulse their fail‑trigger
   targets.
4. **Artificial player.** Scheduled/conditional interactive nodes fire as if clicked
   (still within this tick).
5. **Resolve shared pulls, then push contention** (`_applyPullClaims`,
   `_applyPushProposals`). A pool that several pull nodes draw on is split fairly
   among them first. Where several source nodes
   pushed into the same target, capacity is fair‑allocated among them before delays
   and queues claim any remaining room.
6. **Advance delays and queues.** Matured delay batches and finished queue units are
   released (respecting target capacity). Delays that release into the same full
   target split its room fairly, with a leftover unit taking turns.
7. **Commit atomically** (`_applyCtx`). All accumulated movements apply at once.
8. **Apply modifiers**, then **refresh variables** and **evaluate registers**.

### Conditions are synchronous

Activator conditions and connection conditions are evaluated against the state as it
stood at the **start of the step**: the engine snapshots every node's value (including
registers, which keep their usual one‑step lag) before the fire phase, and every check
reads that snapshot. A pull node that empties a pool mid‑step therefore can't flip a
condition another node was about to test, so results never depend on the order nodes
happen to be stored in. **Trigger cascades are the exception.** A node fired by a
trigger or reverse trigger sees the current mid‑step state, because a cascade is a
causal reaction within the step and its order comes from the graph, not from storage:
its activators read live state. Any forced fire (a trigger, a reverse trigger, a click,
or the artificial player) also skips its outgoing connections' interval, chance and
condition checks entirely.

### Fair allocation under contention

When several outgoing connections compete for one pool's resources, the engine uses
**max‑min fair** integer allocation: every active connection gets its first unit
before any gets a second, and so on. If there are too few units for another
full round, only the requests still waiting take turns. Wiring order breaks
the first push tie; for pulls the order of the receivers matters. With four
units each step and requests for 1, 3 and 3, the split alternates between
1/2/1 and 1/1/2. Older versions could skip a turn when a smaller request
was filled, so seeded traces under contention can differ after this fix.

A **Pull all** receiver rejects a share that cannot fill its whole request.
For example, two such receivers asking for two units each from a pool of
two both reject their one-unit shares. Neither receives anything. A rejected
share in replay is the offer, not a transfer or the pool's total stock.

### Converter throughput

Set **Batches / step** to limit input-consuming conversions (for example,
`converter Mill in=2 batchLimit=1`). Blank or zero keeps the default unlimited
behavior. One conversion may send several units on several wires. A failed
attempt spends no allowance. Clicks, triggers and scheduled firings share
the displayed step’s allowance. Changing the limit does not undo deliveries.
After the last allowed batch, the converter checks for remaining ingredients
without rolling another output rate.

### Drawing from a mixed pool

`Bag -> Hand : draw` requests one physical item, not one of the colors
with equal probability. Two red and one blue give red two chances in three.
A granted transfer removes its actual color; no room means no draw unless
the item is sent to an explicit overflow drain. Filtered grants from the same
push or shared pull settle before flexible draws. The inspector separates
the odds at the draw from the eligible stock now. A seed repeats the draw
even if the color entries in the file were reordered.

### Explicit overflow

Connect a pool or source to a drain and choose **Overflow** (`Supply -> Waste : overflow`).
Its direct pushes to pools now commit funded offers before the destinations
divide room. The drain collects only the refused portion still available,
in its original colors. A missed chance, failed condition, shortage or pull
is not overflow. The drain wire takes no independent rate, timing or filter.
Only one overflow wire per supplier is allowed; ambiguous routes block
instead of spilling. With no such wire, normal blocking is unchanged.

### Capacity & conservation

Targets reserve capacity as they accept resources within a tick, so two connections
can't jointly overfill the same node. Allocation is **work‑conserving**: if a target
is full, the share it can't take is offered to other outputs rather than wasted. A
share that still can't be placed stays in the source and is retried next step — it's
**never lost**. A closed resource cycle conserves its total exactly.

---

## 8. Variables & registers

The shared store is rebuilt each tick: first seeded from the diagram's **parameters**
(user‑defined constants), then its **custom (random) variables**, then overwritten by
every state connection's published **variable**, then by every **register** value
(published under the register's label if it's a valid identifier).

**Pool readings.** A formula can use a uniquely labeled pool without drawing a
state connection. For a pool labeled `Fuel tank`, try `Fuel_tank_capacity - Fuel_tank_value`
to read free space. The value follows the same timing as a named state connection.
Capacity is available only for a finite limit. The formula editor lists the exact
names under **Insert a pool reading**. Spaces and punctuation become underscores;
if two pool labels map to the same name, rename one. Explicit variables take
precedence. Only readings used in formulas enter the shared store. Renaming a pool
does not rewrite formulas that reference it.

Registers are evaluated in **dependency order**, so a register that references
another register's label resolves correctly in a single tick, regardless of creation
order. Each register outside a cycle is evaluated **once per step**: a random formula
(`binomial(n, s / 6)`) draws once, and every register that reads it sees that draw.
Only registers that reference each other in a cycle settle by re-evaluation, bounded
by the cycle's size.

**One‑step lag.** Variables are committed at the *end* of a tick, so a **rate
formula**, and any **condition that references a named variable**, reads the value
as of the end of the **previous** step: it never sees flows from the step being
computed. This is by design and is consistent across the model (the unit tests encode
it explicitly). A condition that tests a **source node's value** reads that node's
**tick‑start snapshot** (§7, "Conditions are synchronous"), which is the same moment,
so `if="self >= 3"` and `if="p >= 3"` (with `p` published from that same node) switch
on the same step.

**Computing vs. accumulating.** A register is **recomputed from its formula every
tick** — it holds an *instantaneous* value, not a running total. A register that
references its own label reads last step's value, so `R + 1` counts steps, but a
pool shows the running total on the canvas and in charts. To **accumulate or
compound** a value over time (a cumulative
total, an inflation index, a savings balance), use a **pool with a self‑modifier**
instead: the pool carries the value forward and the self‑modifier grows or decays it
each step. Rule of thumb: *a register computes, a pool remembers.*

**Time.** Every formula can read `step`, the current step number (0 at reset,
1 on the first step); a model's own variable named `step` wins. A seasonal
multiplier is `1 + 0.5 * sin(2 * pi * step / 52)`. `prev(x, d)` reads `x` as it
was at the end of the previous step (`d` before there was one).

**A broken formula counts as 0.** A formula that does not parse, calls a function
that is not allowed, or reads a name that is not defined evaluates to 0 as a whole,
so the run goes on. The editor marks such a formula and says why, and the CLI lists
every one before running (`formula register x: not defined: y`), plus any formula
that threw while running (an index out of range, say). With assertions, either makes
the run exit with code 2.

---

### Step series: is that zero an observation?

In **Vars → Add step series**, paste rows like these, then leave the field to
apply the whole edit. The example uses the series name `Visits`.

```text
step count cost
1 0 12
3 6 ?
```

The key is the simulation step (including 0), even if a parameter is named
`step`. Use increasing whole keys without duplicates. Unlike a random Table
or `lookup`, no row is sampled, interpolated or carried forward.

| Step | Visits | Visits_count | Visits_count_known | Visits_cost_known |
|---|---:|---:|---:|---:|
| 1: recorded zero | 1 | 0 | 1 | 1 |
| 2: no row | 0 | 0 | 0 | 0 |
| 3: missing cost | 1 | 6 | 1 | 0 |

The series name reports row presence. Missing numeric cells fall back to 0;
**check the column flag before using the number**. For example, use a register
`Visits_cost_known ? Visits_cost : -1` when costs are always nonnegative.
For signed readings, compare a second register containing the known flag
alongside the value. Choose distinct names for these variables and other
model readings. Columns cannot be named `step` or end in `_known`.

By default, manually entered rows go into share links and embeds. In **Vars**,
choose **Block links and embeds** before entering sensitive values. This stops
both actions for the whole diagram, even after deleting a series. Saved
components and pasted nodes carry the block into their destination. Undo
restores the previous state. Existing links are not revoked.

This is not encryption. Browser storage, local copies and file exports can
contain the observations or derived results. Keep them private. Both JSON and
`.econ` files preserve the block when reopened in a supporting version.

### Import observations from a local file

Use **Vars → Import observations…** with a UTF-8 CSV with headers or a JSON
array of records (up to 1 MiB, 32 columns, 5,000 records). For example:

```csv
day,visits,cost
1,0,12
3,6,
```

Choose **Step** beside `day`, check the numeric columns to retain, and edit
their names if needed. A unit suffix such as `USD` makes the column
`cost_USD`; it does not convert the numbers. The preview sorts by step.
It reports gaps between records separately from missing cells. Blank cells,
`?`, JSON null and absent JSON fields are missing; zero is a measurement.
Duplicate steps, invalid keys and nonnumeric selected cells prevent apply.
Formulas in cells are not evaluated.

**Apply & reset** stores only the mapped step series, blocks links and embeds
for the whole model, and resets the run. Undo reverses the edit. Cancel
leaves the diagram unchanged. The original file is not linked or uploaded.
To reuse the data offline, save the diagram and keep that file private.

### Check a prediction against held-out observations

To check a prediction **without feeding measurements to the model**, open a
kept Monte Carlo or Sweep comparison. Choose **Compare observations…**, pick
the reading if prompted, and map a step and one numeric column from a local
CSV or JSON file. Match units yourself. This changes the comparison only;
it does not create variables, rerun the model or change a saved source file.

Each side reports the number of steps compared out of its own measured
steps. A continuation starts *after* the edit. A sweep includes step 0.
A missing row, a missing cell, and a row outside that side’s prediction
are counted separately. Zero counts. No overlap is not agreement.
Use **First difference** to inspect a mismatch. **Previous** and **Next**
jump between numeric observations within either prediction, including
agreements and zeroes. The slider still visits gaps. **Kept** returns to
the original bookmark.
Agreement uses the same numeric tolerance as the comparison.

**Replace observations** previews a revised local file before you apply it.
The preview distinguishes deleted rows from missing cells and shows changes
to the reading or column name. It compares the exact numeric values in the
files, even if the prediction tolerance treats a small change as a match.
Check both coverage and mismatches: fewer mismatches can simply mean fewer
observations. An identical selection leaves the previous attachment alone.

**File read** is when this local file was read for attachment, not the date
the observations were made. Older recordings may not have a time. There is
no live file link or automatic refresh. **Undo attachment change** restores
the previous data and its read time without changing either prediction.

**Save private readings** includes the selected column, even its rows outside
the prediction. Reopen with **File → Open file**. **Detach** before saving
to omit that column. You can undo the most recent attachment change until
you close or reload the page. This does not erase earlier downloads.

### Signed balances and delayed repayment

Open [repayment.econ](repayment.econ) with **File → Open file…** or run
`node cli.js docs/repayment.econ --steps 13 --check`. The wallet starts with
1. Each step brings in 2 and the first five steps each add a bill of 3.
A payment takes two steps to arrive. The chart tracks three different questions:

| Register | What it measures | Step 5 | Step 8 | Step 10 |
|---|---|---:|---:|---:|
| Balance | Opening cash + earnings − bills | −4 | 2 | 6 |
| Arrears | Bills − payments received | 10 | 4 | 0 |
| Due | Arrears − payments in transit | 6 | 0 | 0 |

The wallet requests `min(limitPerStep, Due)` from the previous close. The
pool caps that request at its available cash. At step 8, all 4 outstanding
units are already on their way. To see why that matters, change **Due** to
**Arrears** in the wire formula. At step 9 the wallet sends 2 too many.
By step 12 the creditor has received 19 against bills of 15. The books still
balance: `Balance == Wallet + Pending - Arrears`. That is why the model also
checks `Paid + Pending <= Charges` at every step.

## 9. Time modes

- **Synchronous (`sync`)** — turn‑based. Every automatic node fires once per step.
- **Asynchronous (`async`)** — real‑time feel. Each automatic node fires on its own
  rhythm: every `fireEvery` steps, offset by `firePhase`. Starting nodes still fire
  once on step 1.

---

## 10. The artificial player

A scripted actor that fires **interactive** nodes during a run, as if a player were
clicking them. Each rule targets a node and fires either:

- **on an interval** — every N steps, or
- **on a condition** — while a named variable satisfies a comparison.

Because variables lag by one step (§8), a condition rule reacts to the previous
step's value. Rules fire inside the normal tick, so their flows still commit
atomically with everything else.

---

## 11. Coloured resources & named types

Resources carry a **colour** end‑to‑end (`colorMap`). Sources emit their
`resourceColor`; converters emit their `outputColor`; gates and pools preserve the
colours they move; filters can restrict a connection to one colour.

**Named resource types** are a thin naming layer on top: a diagram‑level registry of
`{ name, color }`. The colour stays the underlying tracking key, so the engine is
unchanged — types just let the UI show readable names ("Gold", "Wood") and per‑type
holdings/totals. `Diagram.resourceTypeName(color)` resolves a colour to its type
name (case‑insensitive). A type may add an `icon`: a built‑in name from
`RESOURCE_ICONS` (`coin`, `gem`, `log`, …) or the user's own SVG as a base64
data URL (16,000 characters at most). Resources of that type travel along
connections as the icon, and pools and sources show it. The canvas draws a custom
SVG as an `<image>`, where the browser runs no script and loads nothing external;
`resourceIconProblem` checks the rest, and loading drops an icon that fails it.

---

## 12. Goals / end conditions

Any node can carry an end/goal condition (`operator`, `value`) compared against its
`chartValue`. When met, the engine records the terminal state and stops. Pressing
Run again clears the goal and resumes (it re‑triggers if the condition still holds) —
there's no "resume past goal" mode.

A **milestone** (`markEnabled`, `markOperator`, `markValue`) is the same test without
the stop. After each step the engine updates `SimEngine.marks`: the first step it was
true, the steps it held and the longest stretch in a row. The start of the run and a
click on an interactive node count towards the first time only, since neither is a
step. The tally reads values and changes nothing, so a run is the same with or
without it.

---

## 13. Monte Carlo (batch analysis)

`runMonteCarlo(runs, maxSteps)` clones the diagram into an isolated `Diagram` +
`SimEngine` per trial (fresh RNG), runs each up to `maxSteps` (or until its goal),
and summarises every tracked node's final value as **mean, 95% interval of the mean,
sd, min, p10, p50, p90 and max** (the interval is Wilson when every run ends at
0 or 1, so a rare event with few hits still gets an honest range), p1, p5, p95 and p99, plus the **goal reach‑rate** and **end‑step** statistics. It never touches the
live diagram.

**Spread and estimate.** The sd and percentiles describe how runs differ; the interval
describes how well the batch knows the mean. Three cases need more than an interval
(`meanReadout`): fewer than ten runs apart from a value most share (`6/1000 not 0`), no
run apart at all (`same in 60/60`, which does not rule out a rare one), and a batch
that never drew a random number (`res.drew` false: `exact`). A percentile needs
`tailRuns(p)` runs before it has a 95% bound on both sides: 36 for p10 and p90, 72 for p5
and p95, 368 for p1 and p99.

**Adding runs.** Run `r` depends only on the frozen model, the steps and `seed#r`, so a
batch can take over the runs of a smaller one (`opts.prior`) and play the rest: 100 and
then 100 more is the same result as 200, on workers or not. When the larger batch
records fewer steps over time (the value budget in `_mcSetup`), all of it is played
again. `runsWithin` estimates how many runs in all bring the 95% interval within a chosen
distance. Nothing stops on its own: stopping when a result looks good favors lucky ones.

**Seeding & reproducibility.** Every stochastic decision draws from `SimRandom`, a
small seedable PRNG (mulberry32). Unseeded it delegates to `Math.random`. There are
three ways to pin it: the diagram's **run seed** (`Diagram.seed`, edited in the
Simulation panel) is applied by `SimEngine.reset()`, so a seeded live run replays
identically; the **Monte Carlo** modal seeds a whole batch (each trial gets an
independent sub‑stream `seed#n`); and the **CLI** `--seed` flag does the same from the
terminal. Each engine (the live one and every trial's) keeps its own RNG stream, so a
batch never leaks a seed into a later live run, and `reset()` re‑applies (or clears)
the diagram seed regardless.

---

## 14. Known limitations & intentional choices

- **Integer granularity & non‑negative values.** Time advances in whole steps;
  connection rates *and* modifier deltas become whole units (a fraction rounds up with
  chance equal to the fraction, so averages stay exact), and resource counts never
  fall below 0. [Registers can track debt](#signed-balances-and-delayed-repayment)
  without making it spendable. Model a loss of stock by
  **draining** resources out or applying a **negative‑`factor` modifier** (which stops
  at 0), not a negative quantity. Random draws on a *rate* are non‑negative too, so
  model downside with a drain or a negative modifier rather than a negative rate.
- **Goals are terminal on Run.** Reaching a goal stops the engine; Run clears and
  resumes.
- **Place tool reverts to Select** after one placement while the auto‑revert toggle
  is on (the default); turn it off to keep placing.
- **Immediate claimers beat fair allocation.** Gates, converters and pull draws
  claim target capacity as they fire, ahead of the fair‑allocated pool and source
  pushes. Automatic gates and converters that feed the same capacity‑limited target
  take turns firing first (the one served goes to the back); one fired by a trigger
  claims when the trigger reaches it. Delays releasing
  into one full target split its room fairly, but they release before queues, so a
  queue feeding the same target gets what is left. A trigger cascade sees a pool
  that several pull nodes or traders share before they take from it, not after.
- **Capacity‑blocked shares aren't re‑routed mid‑tick** when two connections target
  the *same* full node (rare); the resources stay in the source and retry next step
  (never lost).
- **Edge‑targeting a connection** (a state link modifying another connection) isn't
  supported; connection‑rate modulation is done with formula rates instead.

These mirror the notes in [ROADMAP.md](../ROADMAP.md).

---

## 15. Worked example: a feedback loop

The pieces above combine into feedback loops, which is where the model gets its life.
Here is the smallest complete one — a population that grows fast when small and levels
off near a carrying capacity (logistic growth, the classic *negative* feedback loop).

**Build it:** *(to draw a self‑loop, click the same node twice with the state tool.)*

1. Add a **Pool** named `Rabbits` and set its **Starting amount** to `10` (§2).
2. Draw a **state connection from `Rabbits` back to `Rabbits`**, role **Variable**,
   name `r`. This publishes the population count as `r` so formulas can read it (§5, §8).
3. Draw a **second state connection from `Rabbits` to itself**, role **Modifier**,
   mode `step`, with a **formula** amount: `round(0.3 * r * (1 - r / 100))`.

That formula *is* the loop. When `r` is small, `(1 - r / 100)` is near 1, so the pool
grows quickly. As `r` climbs toward 100, the term shrinks toward 0 and growth stops —
the population regulates itself. Cross 100 and the term goes negative, nudging it back
down. There's your negative feedback.

**Run it** and the count traces an S‑curve: a slow start, a fast middle, a plateau
near 100. Two model rules from above are visible here — the **one‑step lag** (the
modifier reads the previous step's `r`, §8) and **integer rounding** (the increment is
whole rabbits, so growth stalls cleanly at the cap rather than wobbling on fractions,
§14).

**Make it a predator‑prey loop** by adding a second pool, `Foxes`, publishing its
count as `f`, then: a modifier on `Rabbits` of `round(-0.01 * r * f)` (foxes eat
rabbits) and a modifier on `Foxes` of `round(0.005 * r * f - 0.1 * f)` (foxes grow by
eating, starve otherwise). Two coupled loops with a lag produce boom‑and‑bust
swings. Here they damp out and the two counts settle at a steady state, but that is
the `round()` in each formula dropping small changes, not ecology: the textbook
continuous model cycles forever. Treat the settling as a property of this
whole‑unit model, and check it against the continuous model before reading it as
a prediction.
