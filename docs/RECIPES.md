# Probability and game theory recipes

Short `.econ` models for questions that come up in game design beyond
economies: dice and card odds, pity timers, risk of ruin, Markov chains,
streaks, queues, curves, delays, and how strategies spread through a
population. Each one checks
itself against an exact value, and the test suite runs every block on this
page, so they stay correct.

Run one with the flags on its first line, for example
`node cli.js dice.econ --runs 4000 --steps 1 --check`. The format and
assertions are covered in [ECONOMY_AS_CODE.md](ECONOMY_AS_CODE.md).
Five of them (dice pool, pity timer, Markov chain, hawk and dove, matchup
meta) also ship as ready-to-load templates in the app's Library.

## Ground rules

- **A run is a trial.** For "how often" questions, run a batch (`--runs`) and
  check the share with `on average: <condition> = <exact value>`. The check
  passes when the exact value lies in the batch's 99.9% interval.
- **Step 0 counts.** Registers also evaluate at reset (step 0), so a model
  that draws once per step draws `--steps + 1` times. Guard draws with
  `step >= 1` when the count matters, and start a running value with
  `step < 1 ? start : prev(x, start) + ...`.
- **Time to an event** is a `goal` plus `on average: step = V`. Size
  `--steps` well past the event: a run that never reaches its goal ends at
  `--steps` and pulls the mean down. The batch summary's median ("Half of
  all runs reach it by step N") counts those runs too, so it holds still
  whatever `--steps` is, as long as more than half of the runs reach the goal.
- **Rare events need many runs.** A check that passes with too few runs to
  tell says so and suggests a run count. The batch table's "95% interval"
  column shows how sure each mean is: `(6/1000 not 0)` means six runs decide it,
  `same in 100/100` that nothing else has come up yet, `exact` that nothing can.
- **Compare and watch over time.** `--sweep p=a:b:n` runs a batch at each of n
  values of a param on one seed and prints every mean with its interval,
  then each value's difference from the first, run by run (runs with the same
  seed are paired, so shared luck cancels; `p=a:b:2` compares two designs);
  `--bands` prints each value's mean, p10, p50 and p90 at every step, for
  the spread over a season rather than only at its end. `--sensitivity 10`
  nudges every param 10% down and up and ranks which one moves each node and
  the goal most, with an interval per cell. Give `--sweep` twice for a grid
  over two params (say drop rate and pity timer) and the interaction at the
  corners: how much one knob's effect depends on the other.
- **Read the exact values from elsewhere.** Simulations samples; it does not
  solve. Work the exact value out by hand, in a spreadsheet or in a script,
  and assert it here.

## Probability

**Dice pool.** Successes on 5d6 where a 1 or 2 succeeds; P(at least 2):

```econ
// run: --runs 4000 --steps 1
seed: 1
register K = "binomial(5, 2 / 6)"
assert "on average: K >= 2 = 0.5390947"
```

**Card draw.** Copies of a card in a 7-card hand from a 40-card deck holding
4: `hypergeometric(N, K, n)` draws without replacement. P(at least one):

```econ
// run: --runs 4000 --steps 1
seed: 1
register copies = "hypergeometric(40, 4, 7)"
assert "on average: copies >= 1 = 0.5522486"
```

**Pity timer.** A 2% drop, guaranteed on the 50th pull. Expected pulls to
the first drop, (1 - 0.98^50) / 0.02:

```econ
// run: --runs 4000 --steps 300
seed: 1
param chance = 0.02
param hard = 50
register got = "step >= 1 and (step >= hard or random() < chance) ? 1 : 0" goal >= 1
assert "on average: step = 31.79152"
```

**Risk of ruin.** Start with 3, win 1 with chance 0.4 or lose 1, stop at 0
or 6. P(reach 6) = (1 - 1.5^3) / (1 - 1.5^6):

```econ
// run: --runs 4000 --steps 300
seed: 1
param p = 0.4
register m = "step < 1 ? 3 : prev(m, 3) + (random() < p ? 1 : -1)"
register won = "m >= 6 ? 1 : 0"
register done = "m >= 6 or m <= 0 ? 1 : 0" goal >= 1
assert "on average: won = 0.2285714"
```

**Markov chain absorption.** Rows are from-states. State 3 never leaves, so
the run ends there; the mean end step is the expected time to absorption
(solve t1 = 1 + 0.5 t1 + 0.4 t2, t2 = 1 + 0.2 t1 + 0.5 t2):

```econ
// run: --runs 4000 --steps 300
seed: 1
register s = "step < 1 ? 1 : pickRandom([1, 2, 3], [[0.5, 0.4, 0.1], [0.2, 0.5, 0.3], [0, 0, 1]][prev(s, 1), :])"
register absorbed = "s == 3 ? 1 : 0" goal >= 1
assert "on average: step = 5.294118"
```

For long-run shares instead, leave out the goal and average `s == k` over a
long run (see "Markov chains" in ECONOMY_AS_CODE.md).

**Longest dry streak.** The current streak resets on a drop; the longest is
a running maximum. Average `longest >= 60` over a batch for the chance of a
painful streak:

```econ
// run: --runs 1000 --steps 300
seed: 1
param chance = 0.05
register miss = "step >= 1 and random() >= chance ? 1 : 0"
register dry = "miss ? prev(dry, 0) + 1 : 0"
register longest = "max(prev(longest, 0), dry)"
assert "always dry <= longest"
```

## Queues, curves and delays

**Matchmaking queue.** Players arrive 0.8 a step; two servers each take 2 to
4 steps (`processFormula` draws each player's own time); the line holds 20 and
turns the rest away. A queue publishes `<Label>_waiting`, `_served`,
`_avgWait`, `_maxWait`, `_peak`, `_balked` and `_reneged` for formulas and
checks. Capacity is 2 / 3 a step, under the arrival rate, so the line fills
and about 13% of players leave:

```econ
// run: --runs 200 --steps 500
seed: 1
source Players
queue Lobby processFormula="randomInt(2, 5)" servers=2 maxLine=20
drain Matched
Players -> Lobby : 0.8
Lobby -> Matched : 9
register lostShare = "Lobby_served + Lobby_balked > 0 ? Lobby_balked / (Lobby_served + Lobby_balked) : 0"
assert "always Lobby_waiting <= 20"
```

Steps are whole, so textbook queue formulas (M/M/1, Erlang C) are for
continuous time and come out a little higher than a stepped queue; a unit
also takes a step to enter. Compare against a discrete-time result, or
treat the textbook value as a rough guide.

**A curve from a table.** `lookup(x, xs, ys)` draws straight lines between
points and holds the ends: a retention curve from D1, D7 and D30 values.
Day 4 is halfway from D1 (0.4) to D7 (0.2):

```econ
// run: --steps 30
seed: 1
param installs = 1000
register retained = "installs * lookup(step, [0, 1, 7, 30], [1, 0.4, 0.2, 0.08])"
assert "at step 4: abs(retained - 300) < 0.001"
```

**Smoothing (a first-order delay).** A value that catches up a fraction
1/tau of the gap each step: how players "feel" a short event. Chain three
of these for a third-order delay:

```econ
// run: --steps 40
param tau = 5
register spike = "step >= 10 and step < 12 ? 100 : 0"
register felt = "step < 1 ? 0 : prev(felt, 0) + (spike - prev(felt, 0)) / tau"
assert "always felt <= 100"
assert "at step 11: felt > 0 and felt < 40"
```

## Game theory

These need no randomness: one run is the answer.

**Hawk and dove.** Replicator dynamics: a strategy's share grows with how
much better than average it scores against the current population. With
prize V and fight cost C, hawks settle at V / C:

```econ
// run: --steps 300
param V = 2
param C = 4
register fHawk = "prev(h, 0.1) * (V - C) / 2 + (1 - prev(h, 0.1)) * V"
register fDove = "(1 - prev(h, 0.1)) * V / 2"
register h = "step < 1 ? 0.1 : prev(h, 0.1) + 0.1 * prev(h, 0.1) * (1 - prev(h, 0.1)) * (fHawk - fDove)"
assert "at end: abs(h - V / C) < 0.01"
```

**Matchup meta.** Each row is a faction's win chance against every faction,
written once with `repeat`. A faction's fitness is its row times the
current shares; shares grow by how far fitness beats the average. Knight
wins less than half its games against the field and drops out:

```econ
// run: --steps 300
param dt = 0.5
repeat F row x0: Arch [0.5,0.6,0.35,0.55] 0.25; Cav [0.4,0.5,0.65,0.6] 0.25; Pike [0.65,0.35,0.5,0.5] 0.25; Knight [0.45,0.4,0.5,0.45] 0.25
  register f{F} = "multiply({row}, [prev(Arch, 0.25), prev(Cav, 0.25), prev(Pike, 0.25), prev(Knight, 0.25)])"
  register {F} = "step < 1 ? {x0} : prev({F}, {x0}) * (1 + dt * (f{F} - avg))"
end
register avg = "prev(Arch, 0.25) * fArch + prev(Cav, 0.25) * fCav + prev(Pike, 0.25) * fPike + prev(Knight, 0.25) * fKnight"
register total = "Arch + Cav + Pike + Knight"
assert "at end: Knight < 0.01"
assert "always abs(total - 1) < 0.001"
```

When the matchups are a pure counter cycle (rock, paper, scissors), shares
circle instead of settling; read the meta from a running average of each
share.

**Iterated prisoner's dilemma.** A strategy is a register that reads the
other's last move (1 cooperates, 0 defects). Tit-for-tat with 5% noise
against grim trigger, with running payoffs; batch it to compare payoff
spreads:

```econ
// run: --runs 500 --steps 50
param noise = 0.05
register a = "step < 1 ? 1 : (random() < noise ? 1 - prev(b, 1) : prev(b, 1))"
register b = "step < 1 ? 1 : (prev(a, 1) == 1 and prev(grim, 0) == 0 ? 1 : 0)"
register grim = "prev(grim, 0) == 1 or (step >= 1 and prev(a, 1) == 0) ? 1 : 0"
register payA = "prev(payA, 0) + (a == 1 and b == 1 ? 3 : a == 1 ? 0 : b == 1 ? 5 : 1)"
register payB = "prev(payB, 0) + (a == 1 and b == 1 ? 3 : b == 1 ? 0 : a == 1 ? 5 : 1)"
assert "always payA + payB <= 6 * (step + 1)"
```

## Out of scope

Simulations steps a model through time and samples it. Use a dedicated tool
for exact answers with no time in them: full dice distributions (AnyDice),
Nash equilibria of a payoff matrix (Gambit, nashpy), or Markov stationary
shares (a few lines of numpy). Models that need state per player, such as a
ladder of many players or the order of a shuffled deck, are also outside it.
For those, `--emit` writes the model as a standalone JS module: a short
script can run one copy per player and combine them (1000 copies for 100
steps take under a second).
