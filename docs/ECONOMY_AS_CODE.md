# Economy as code

The designer's diagrams don't have to live only on the canvas. Three features
turn an economy into a first-class code artifact:

1. **The `.econ` text format** — a readable, diff-friendly projection of the
   diagram JSON that round-trips losslessly with the canvas.
2. **Assertions** — temporal checks the CLI runs against a simulation (and
   against every Monte Carlo trial), with CI-friendly exit codes.
3. **Generated JS modules** — the diagram, the engine, and a small API compiled
   into one dependency-free file you can ship inside a game or tool.

Everything here is implemented in three DOM-free files — `js/dsl.js`,
`js/assertions.js`, `js/codegen.js` — shared verbatim by the browser app,
`cli.js`, and the test suite.

---

## 1. The `.econ` text format

**File → Save as text (.econ)** writes it; **File → Open file** reads it back
(any file that doesn't start with `{`/`[` is treated as `.econ`). On the CLI,
`--to-dsl` and `--to-json` convert in both directions, and any input file
ending in `.econ` (or that isn't valid JSON) is parsed as text.

```econ
economy v1
name: Widget Factory
desc: A tiny two-tier production chain.
seed: 42
param mine_rate = 3
type Wood = #8d6e63

// nodes: <kind> <Name> @ x,y [sugar…] [key=value…]
source Mine @ 80,180 color=Wood
pool Warehouse @ 300,180 = 10 of Wood cap=100 goal >= 90
converter Forge @ 520,180 recipe(2 Wood, 1 #b0bec5) out=#ffa726
register Score @ 520,60 = "warehouse * 2"

// connections: -> moves resources, ~> carries state
Mine -> Warehouse : (mine_rate) every=2 75% if="self < 100"
Warehouse -> Forge : 2d6 color=Wood
Warehouse ~> Score name=warehouse
```

### Ground rules

- One statement per line; blank lines are free; `//` starts a comment (`#` is
  reserved for colors).
- Node references are **labels**: bare when they look like identifiers, quoted
  (`"Gold Mine"`) otherwise. Duplicate labels get `#2`, `#3`, … suffixes in
  declaration order (`Gold`, `Gold#2`).
- Anything not covered by the sugar below round-trips as generic `key=value`
  attributes whose names are the diagram-JSON field names. Only fields that
  differ from that node/connection type's defaults are written, so files stay
  minimal — and new model fields serialize automatically without DSL changes.
- An attribute no node or connection has (a typo like `capp=3`) is a parse
  error that names the line, not a field silently dropped on load.
- Attribute values: numbers and bare words as-is, strings quoted when needed,
  booleans `true`/`false`, JSON for arrays/objects
  (`waypoints=[{"x":1,"y":2}]`).

### Header directives

| Directive | Meaning |
| --- | --- |
| `economy v1` | format marker (optional on input, always written) |
| `name:` / `desc:` | diagram name/description (rest of line; `\n` escapes in desc) |
| `seed: 42` | run seed (reproducible runs) |
| `timeMode: async` | asynchronous time mode |
| `meta scheme=ocean bgColor=#101318 font="Space Grotesk"` | presentation extras |
| `param rate = 3` | a diagram parameter (repeatable) |
| `type Wood = #8d6e63 icon=log` | named resource type; the name is usable wherever a color is. `icon=` is optional: a built-in name (`coin`, `gem`, `log`, …) or an SVG data URL |
| `var luck = dice(2d6) gaussian` | custom variable; kinds `interval(min,max)`, `array(1,2,3)`, `dice(XdY)`, `math(expr)`, `table(attr d; 6 2 x3; 4 1)` (draws one row, weighted by `xN`, and publishes each column as `name_column`: `luck_attr`, `luck_d`); modifiers `gaussian` and `per=play` |
| `meta blockSharing=true` | Prevent the designer from generating share links or iframe code. The file itself still contains the data. |
| `var Visits = series(step count cost; 1 0 12; 3 6 ?)` | Exact simulation steps in increasing order, including optional step 0. Use numbers or `?` for missing cells. No sampling modifiers. |
| `player enabled rules=[…] profiles=[…] active=1` | Default rules and optional named profiles (JSON). Omit `active` for the default or use a one-based profile number. |
| `assert "always gold < 500"` | a saved design test (see Assertions below; run with `--check`) |

A profile is `{"name":"Top up","rules":[…]}`. A rule like
`{"nodeId":"n1","mode":"goal","goalId":"n2","target":15,"chance":95}`
tries the first node (interactive) with a 95% chance when the second is empty.
The chance falls linearly to zero as the reading reaches 15. The number in
`n1` refers to declaration order, starting at 1. See [restock.econ](restock.econ).

### Nodes

`<kind> <Name> @ x,y …` where kind is `pool`, `source`, `drain`, `gate`,
`converter`, `register`, `delay`, `queue` or `trader`. `@ x,y` is optional:
see [Automatic layout](#automatic-layout).

Sugar, all optional:

- `= 50` / `= 50 of Wood` — starting amount (with color/type). On a register:
  `= "formula"`. A register's `= 7` only sets its stored `value`; the run
  recomputes it (without a formula, a register mirrors its first incoming state
  connection's source, or reads 0).
- `cap=100` — capacity.
- `goal >= 400` — end condition (any comparison operator).
- `milestone >= 90` — watch for a value without ending the run. A batch
  (`--runs`) prints how many runs got there, by when and for how long, and
  `--sweep` shows how that changes with a parameter.
- `passive` / `interactive` / `starting` — activation mode (default automatic).
- `pull` / `pull=all` — pull flow mode (policy `any` unless `=all`).
- `limited` (source) — finite stock; give the amount with `= 40`.
- `color=Wood` (source) — emitted resource color.
- `recipe(2 Wood, 1 #b0bec5)` (converter) — multi-ingredient recipe;
  `in=2` (single-input amount) and `out=#ffa726` (output color) also available.
- Aliases: `cap→capacity, in→inputAmount, out→outputColor, color→resourceColor,
  mode→gateMode, time→processTime, every→fireEvery, phase→firePhase`.

### Connections

`A -> B` moves resources; `A ~> B` carries state. After the target, an optional
rate clause, then attributes:

- `: 3` — fixed rate; `: 2d6` — dice; `: (gold * 0.1)` — formula;
  `: ~normal(10, 2)` — distribution: `normal(mean, std)`, `uniform(min, max)`,
  `exponential(mean)` or `poisson(mean)`. The last two ignore a second
  parameter, but the serializer always writes one (`~poisson(3, 2)`).
- `every=3` — fire interval; `40%` — chance per firing.
- `color=Wood` — color filter (also the converter's per-output mint color).
- `if="self > 5"` / `if="gold >= 2"` / `if="self between 2 8"` — condition on
  the source's value (`self`) or a named variable. Any other text is a formula,
  and the connection fires while it is nonzero: `if="a + b >= 1 and step > 3"`.
- `name=gold` — state connection's variable name.
- `trigger`, `triggerChance=50`, `triggerEvery=2`, `reverseTrigger`.
- `act=">= 5"` / `act="between 1 99"` — activator on the target.
- `mod="rate 0.1"`, `mod="step 2"`, `mod="pulse 1"`, `mod="delta 2"`, or a
  formula amount: `mod="rate (round(score * 0.1))"`.
- `weight=3` or `weight=(difficulty * 2)` — gate output weight.
- `label="tax"` plus any raw fields (`pathStyle=ortho`, `cpDx=10`, …).

### Annotations

```econ
group "Economy Core" @ 50,50 400x300 color=#7cb342
note @ 620,50 160x80 "Balance this before shipping"
chart "Gold over time" @ 620,160 240x150 type=area tracks=Gold,Score
```

### Repeat

A block written once for several things (one register per faction, say)
can be a `repeat`: names, a colon, then one row of values per copy,
separated by `;` like a table. The body runs to a line that is just `end`,
and is written out once per row with every `{name}` replaced, inside quotes
too:

```econ
repeat F rival k: S W 1; C P 2; P C 3; W S 4
  register gain{F} = "f == {k} ? net : 0"
  register {F} = "prev({F}, 0) + gain{F} - (f == {k} ? 0 : gain{rival})"
end
```

Repeats are expanded when the file is read, so the model (and a file saved
from the app, or printed with `--to-dsl`) holds the expanded copies. A repeat
cannot sit inside another, and an error inside one reports the line it was
written on.

### Automatic layout

A file can leave out coordinates, which suits a model written by a script.

- A node without `@ x,y` is placed for you. Each node sits to the right of
  what feeds it (connections and the names its formula reads), in columns
  200 apart, right of any node that does have a position.
- `group "Mining" @ 60,40 520x300 folded=Mine,Ore reading=Ore` is a folded group: those
  nodes are out of sight and `Ore` stands for them. Without `@` it is laid out around them.
  It changes no result. A version of the app from before folding opens JSON files
  that have it with the group open, and may refuse the text form.
- `group "Mining" fit=Mine,Ore` lays out its unplaced members together as one
  block and wraps itself around them, with room for its title. Each block
  sits to the right of the previous one; unplaced nodes outside any `fit=`
  group come last.
- A note or chart without `@` goes in a row below everything else.

Serializing writes the computed positions, so
`node cli.js generated.econ --to-dsl > placed.econ` turns a file without
coordinates into an ordinary one you can adjust by hand.

```econ
source Mine
pool Ore
Mine -> Ore : 2
group "Mining" fit=Mine,Ore
chart "Ore" tracks=Ore
```

### Round-trip guarantees

`serialize(parse(serialize(x))) === serialize(x)` byte-for-byte, and the parsed
JSON is semantically identical to the original up to node/connection id
renaming and runtime fields (live variable values, thumbnails, timestamps).
`normalizeEconJSON()` in `js/dsl.js` is the canonical comparison form the tests
use. Ids are regenerated deterministically (`n1`, `c1`, …) on parse, so saving
the same economy twice produces identical text — that's what makes diffs clean.

---

## 2. Assertions

```bash
node cli.js economy.econ --steps 300 \
  --assert "always gold < 500" \
  --assert "eventually score >= 100" \
  --assert "at step 25: queue <= 3" \
  --assert "at end: widgets > 50" \
  --assert "widgets > 50"            # bare expression = at end
```

Assertions can also be **saved with the diagram** — edit them in the app's
**Checks** rail panel (with one-click checking against a single run or a Monte
Carlo batch), or write `assert "…"` lines in a `.econ` file:

```econ
assert "always gold < 500"
assert "eventually score >= 100"
```

`node cli.js economy.econ --check` runs the saved suite (plus any extra
`--assert` flags), so the economy file carries its own tests.

| Quantifier | Passes when |
| --- | --- |
| `always E` | E is true at every step, including step 0 |
| `never E` | E is false at every step |
| `eventually E` | E becomes true at one or more steps |
| `at end: E` | E is true at the final step |
| `at step N: E` | E is true at exactly step N (fails if the run ends sooner) |
| `on average: E = V` | Across a batch (`--runs N`), the exact value V lies inside the 99.9% interval of E's mean at the end of each run. A single run skips it |

The expression language is the same one rates and registers use (math.js
syntax; older JS-style spellings like `Math.round(x)` still work): comparisons,
arithmetic, `and`/`or`,
ternaries, `round/floor/min/max/…`.

**Scope**: every node's label (sanitized to an identifier — `Gold Mine` becomes
`Gold_Mine`, duplicates get `_2`, `_3`, …) holds its chart value (pool contents,
drain total, register value, limited-source stock, trader trades); all diagram
variables (params, custom variables, state-connection names, register labels)
are visible; `step` is the current step.

A name the scope does not define fails the assertion with `unknown name …`
instead of evaluating to 0 (which let `never typo > 5` pass), and a leading
word that is not a quantifier (`sometimes x > 3`) is a parse error.

**Exit codes**: `0` all assertions pass, `2` any fail (`1` stays reserved for
usage/file errors), so a CI job is just the command itself.

**Monte Carlo**: with `--runs N` every trial is checked independently.
`--pass-rate 95` passes the batch when at least 95% of trials satisfy *all*
assertions (default 100). The report shows per-assertion failure counts and the
first failing run. `--assert-file checks.txt` loads one assertion per line
(`//` comments allowed).

**Averages**: `on average: E = V` checks a model against a value worked out
independently, such as an exact probability. `on average: K = 3` with
`K = binomial(10, 0.3)` passes; `on average: K >= 5 = 0.1502683` checks a
share of runs. When E is 0 or 1 in every run the interval is Wilson's,
otherwise the mean ± 3.29 standard errors. A correct value still fails about
once in 1000 checks, so rerun a single failure with another seed before
believing it, and size `--runs` so the interval is tighter than the error you
care about. A pass whose interval is wider than ±25% of V is too weak to
mean much (a 1% drop "passes" `= 0.03` at 100 runs), so the report says so and
suggests a run count. These checks do not count toward `--pass-rate`; a
failing one exits with code 2.

**Time to an event**: give the event a `goal` and average `step`. The run
stops when the goal is met, so `step` at the end is the step it happened:

```econ
var up = math(random() < 0.5 ? 1 : -1)
register m = "step < 1 ? 3 : prev(m, 3) + up"
register tipped = "m >= 6 or m <= 0 ? 1 : 0" goal >= 1
assert "on average: step = 9"
```

Size `--steps` well past the event, since a run that never meets its goal
ends at `--steps` and pulls the mean down.

**Broken formulas**: before running, the CLI lists every formula that does
not parse, calls a function that is not allowed or reads an undefined name
(`formula register x: not defined: y (y + 1); it evaluates to 0`), and after
the run any formula that threw, such as a list index out of range. Each of
these counts as 0, so with assertions either one exits with code 2.

**Lookups**: a list literal indexes from 1, so `[body, mind, soul, aura][i]`
picks the i-th attribute without a chain of `?:`.

**Markov chains**: `pickRandom(list, weights)` draws one element by weight
(math.js's `pickRandom(list, 1, weights)` works too), and `M[i, :]` takes
row i of a matrix, so a chain's step is one register over its transition
matrix, with rows as from-states:

```econ
register s = "step < 1 ? 1 : pickRandom([1, 2, 3], [[0.5, 0.3, 0.2], [0.1, 0.8, 0.1], [0.3, 0.3, 0.4]][prev(s, 1), :])"
assert "on average: s == 2 = 0.6"
```

Run it long (`--steps 2000`) and the share of runs ending in each state
approaches the chain's stationary distribution (here 0.225, 0.6, 0.175).
Weights must match the list's length, be finite and not negative, and not
all be 0; otherwise the formula fails and the CLI reports it.

More tested models (dice pools, card draws with `hypergeometric`, pity timers,
risk of ruin, absorption times, streaks, replicator dynamics and iterated
games) are in [RECIPES.md](RECIPES.md).

---

## 3. Generated JS modules

**File → Export as JS module** in the app, or:

```bash
node cli.js economy.econ --emit economy.module.js
```

The output is one UMD file (~130 KB, no dependencies) containing the model,
the engine, the diagram, and this API:

```js
const { createEconomy } = require('./economy.module.js'); // or window.Economy

const eco = createEconomy({ seed: 42, params: { mine_rate: 3 } });

eco.step();          // advance one step
eco.step(5);         // advance five
eco.run(200);        // advance until a goal ends the run, or 200 steps
eco.t;               // current step
eco.ended;           // did a goal condition end the run?
eco.get('Gold');     // node value by label (falls back to variables; throws on an unknown name)
eco.set('Gold', 10); // set a pool / limited source / register
eco.fire('Buy');     // fire an interactive node (a player action; throws if not interactive)
eco.values();        // { label: value } for every tracked node
eco.vars();          // the shared variable store
eco.onStep((values, step) => { ... });
eco.reset();         // back to step 0 (re-applies the seed)
```

Notes:

- Formulas need math.js through a global `math` (`global.math =
  require('mathjs')` in Node). Without it the first formula throws an error
  that names the missing dependency.
- Names are checked: an unknown param in `createEconomy({ params })`, or an
  unknown name in `get()`, `set()` or `fire()`, throws instead of being ignored.
  Economies with no formulas need nothing.
- Each economy's engine keeps its own seeded RNG stream, so several seeded
  economies can step interleaved in one process and each still reproduces
  bit-exactly.
- `createEconomy()` parses a fresh copy of the embedded diagram each call, so
  instances never share mutable state.
- `set()` keeps the node's own resource type: topping a pool up adds units of
  whatever it already holds (or of the type it was authored with, when empty),
  so colour-filtered connections and converter recipes still accept them.
- The module also exports `Diagram`, `SimEngine`, `SimRandom` and `NodeType`
  for power users who want to go under the hood.

## 4. Loops and change attribution

Two more CLI reports read a diagram without writing anything.

`--loops` lists every feedback loop (up to 32 nodes long) and classifies it:
**R** reinforcing, **B** balancing, **F** a pure resource circulation, **?**
when a link's sign cannot be determined. Each link shows how it carries
influence (`flow`, `formula`, `modifier`, `trigger`, `activator` ...). The
logistic rabbits from CONCEPTS §15:

```bash
$ node cli.js rabbits.econ --loops
R  Rabbits -> Rabbits  [+formula]
```

`--why "Node@step"` runs once and breaks down a node's change at that step
into inflows, outflows, modifiers and internal changes. `"Node"` alone means
the final step, and the flag repeats:

```bash
$ node cli.js rabbits.econ --why "Rabbits@5"
why Rabbits: step 4 -> 5, 25 -> 31 (delta +6)
        +6  Rabbits modifier (modifier)
```

The trace CSV is printed first, as for a plain run. Both live in DOM-free
files (`js/loops.js`, `js/attribution.js`) and drive the app's Loops panel and the
popover that opens when you click a point on the timeline.
