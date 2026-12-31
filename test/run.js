#!/usr/bin/env node
// Headless test suite for the Simulations engine (no DOM required).
//
// model.js and engine.js are plain browser scripts that declare globals via
// `const`/`class`. We load them into a single function scope and return the
// symbols the tests need.
//
// Run with:  node test/run.js
'use strict';

const fs = require('fs');
const path = require('path');

// The browser loads math.js from vendor/math.min.js; headlessly we expose the
// npm package as the same `math` global so formulas take the math.js path.
// math.js is REQUIRED: the legacy `new Function(expr)` evaluator was removed
// because it made every formula field a code-execution sink, so without math.js
// every formula evaluates to 0 and the formula tests fail.
// The math.js bundle the browser ships: one source, so tests run what users run.
global.math = require(path.join(__dirname, '..', 'vendor', 'math.min.js'));

function loadEngine() {
  const base = path.join(__dirname, '..', 'js');
  const src =
    fs.readFileSync(path.join(base, 'model.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'engine.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'dsl.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'assertions.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'codegen.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'loops.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'attribution.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'gif.js'), 'utf8') + '\n' +
    // The built-in demos only touch the model, so a stub App collects them.
    'let demos; const App = { _mixin(c) { demos = c.prototype; } };\n' +
    fs.readFileSync(path.join(base, 'app-demos.js'), 'utf8') + '\n' +
    'return { demos, NodeType, ConnectionType, ActivationMode, RateMode, DEFAULT_COLOR,' +
    ' MNode, MConnection, MGroup, MNote, MChart, Diagram, SimEngine, TrialReplay, flowReadout, moverOf, knobsOf, knobValues, knobNear, knobSamples, sameReading, samePath, runGap, readsSame, settingsAt, turnKnob, traceRun, compareRuns, flowAt, flowChanges, compareFlow, playLog, sameRun, evalFormula, rollDice, dominantColor, sampleDist, sampleCustomVar, validateFormula, unknownFormulaNames, formulaProblem, diagramFormulaProblems, formulaRuntimeErrors, SimRandom, componentParams, modelKey, parseTableSpec, tableSpecText,' +
    ' MARK_COLUMNS, markRows, markMetrics, resourceLabel, seekTarget, sensitivityRows, dslSerialize, dslParse, normalizeEconJSON, parseAssertion, AssertionChecker, assertionScope, summarizeAverages, buildEconomyModule, detectLoops, attributeChange, encodeGIF, queueVarNames, resourceIconProblem, RESOURCE_ICONS, goalSummary, runsWithin, meanInterval, tailRuns, meanReadout, sameSummary, bagTickets, pairedDiff, fmtDiff, quantileRanks, elasticity, interaction, faucetSinkReport, sweepFlows, balancePoints, balanceText, balanceRanges, runsFor, zoomRange };';
  // eslint-disable-next-line no-new-func
  return new Function(src)();
}

const API = loadEngine();
const { goalSummary, runsWithin, meanInterval, tailRuns, meanReadout, sameSummary, markRows, markMetrics, resourceLabel, seekTarget, sensitivityRows, pairedDiff, quantileRanks, elasticity, interaction, faucetSinkReport, sweepFlows, balancePoints, balanceText, balanceRanges, runsFor, zoomRange } = API;
const {
  NodeType, ConnectionType, ActivationMode, RateMode, DEFAULT_COLOR,
  MNode, MConnection, MGroup, MNote, MChart, Diagram, SimEngine, TrialReplay, flowReadout, moverOf, knobsOf, knobValues, knobNear, knobSamples, sameReading, samePath, runGap, readsSame, settingsAt, turnKnob, traceRun, compareRuns, flowAt, flowChanges, compareFlow, playLog, sameRun, evalFormula, rollDice, sampleDist, sampleCustomVar, validateFormula, unknownFormulaNames, formulaProblem, diagramFormulaProblems, formulaRuntimeErrors, SimRandom, componentParams, modelKey, parseTableSpec, tableSpecText,
  dslSerialize, dslParse, normalizeEconJSON, parseAssertion, AssertionChecker, assertionScope, summarizeAverages, buildEconomyModule, detectLoops, attributeChange, encodeGIF,
} = API;

// A fresh Diagram built by one of the app's demo builders (e.g. '_demoCiv').
function buildDemo(name) {
  const d = new Diagram();
  const ctx = Object.assign(Object.create(API.demos), { diagram: d, renderer: { render() {} } });
  ctx[name]();
  return d;
}

// ── Tiny test harness ───────────────────────────────────────────────────────
let passed = 0, failed = 0;
const failures = [];

// `node test/run.js <text>` runs only the tests whose name contains <text>.
const only = process.argv[2];
function test(name, fn) {
  if (only && !name.includes(only)) return;
  try {
    fn();
    passed++;
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    console.log(`  \x1b[31m✗\x1b[0m ${name}\n      ${err.message}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}
function eq(actual, expected, msg) {
  if (actual !== expected)
    throw new Error(`${msg || 'expected equal'}: got ${actual}, want ${expected}`);
}

// Async tests are registered here and awaited just before the summary prints
// (the sync `test` harness can't await a promise-returning body).
const asyncTests = [];
function testAsync(name, fn) { if (!only || name.includes(only)) asyncTests.push({ name, fn }); }

// Deterministic Math.random for the duration of `fn`.
function withRandom(value, fn) {
  const orig = Math.random;
  Math.random = typeof value === 'function' ? value : () => value;
  try { fn(); } finally { Math.random = orig; }
}

// Build helpers
function setup() {
  const d = new Diagram();
  const e = new SimEngine(d);
  return { d, e };
}
function node(d, type, x = 0, y = 0) { return d.addNode(new MNode(type, x, y)); }
function conn(d, src, tgt, type = ConnectionType.RESOURCE) {
  return d.addConnection(new MConnection(src.id, tgt.id, type));
}
function steps(e, n) { e.reset(); for (let i = 0; i < n; i++) e.doStep(); }

// ── Regression: core flows ──────────────────────────────────────────────────
console.log('\nCore flows');

test('queueVarNames gives the names a queue publishes, matching the engine', () => {
  const names = API.queueVarNames('Service Desk');
  assert(names.join() === 'Service_Desk_waiting,Service_Desk_served,Service_Desk_avgWait,Service_Desk_maxWait,Service_Desk_peak,Service_Desk_balked,Service_Desk_reneged', names.join());
  assert(API.queueVarNames('!!').length === 0, 'no identifier, no names');
  const d = new Diagram();
  const q = d.addNode(new MNode(NodeType.QUEUE, 0, 0)); q.label = 'Line 2';
  const e = new SimEngine(d); e.reset();
  for (const n of API.queueVarNames('Line 2')) assert(n in d.variables, 'engine publishes ' + n);
});

test('direct pool readings follow committed stock and finite capacity without a state link', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.label = 'Fuel tank'; p.setCount(2); p.capacity = 12;
  const r = node(d, NodeType.REGISTER); r.label = 'Free';
  r.formula = 'Fuel_tank_capacity - Fuel_tank_value';
  const flow = conn(d, node(d, NodeType.SOURCE), p);
  flow.rateMode = RateMode.FORMULA; flow.formula = 'Fuel_tank_value';
  e.reset();
  eq(r.value, 10);
  e.doStep();
  eq(p.resources, 4);
  eq(r.value, 8);
  assert(detectLoops(d).loops.some(l => l.type === 'R'));
  e.doStep();
  eq(p.resources, 8);
  eq(r.value, 4);
  p.capacity = Infinity;
  e.reset();
  assert(!('Fuel_tank_capacity' in d.variables));
});

test('direct pool readings reject ambiguous labels, respect declarations and drop stale values', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.label = 'Fuel tank'; p.setCount(3);
  const r = node(d, NodeType.REGISTER); r.label = 'Read'; r.formula = 'Fuel_tank_value';
  d.customVars = [{ name: 'first', kind: 'math', update: 'play', formula: r.formula }];
  e.reset(); eq(d.variables.first, 3);
  const q = node(d, NodeType.POOL); q.label = 'Fuel_tank';
  e.doStep(); assert(!('Fuel_tank_value' in d.variables));
  q.label = 'Other'; d.params.Fuel_tank_value = 42;
  e.reset(); eq(r.value, 42);
  delete d.params.Fuel_tank_value;
  e.reset(); eq(r.value, 3);
  p.label = 'New';
  e.doStep(); assert(!('Fuel_tank_value' in d.variables));
});

test('source pushes a fixed rate into a pool', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 3;
  steps(e, 2);
  eq(p.resources, 6, 'pool after 2 steps');
  eq(s.produced, 6, 'source produced count');
});

test('pool drains into a drain and records throughput', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(10);
  const dr = node(d, NodeType.DRAIN);
  conn(d, p, dr).rate = 2;
  steps(e, 1);
  eq(p.resources, 8, 'pool after drain');
  eq(dr.drained, 2, 'drained count');
});

test('capacity caps inflow without losing extra into the void', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL); p.capacity = 5;
  conn(d, s, p).rate = 10;
  steps(e, 3);
  eq(p.resources, 5, 'pool clamps to capacity');
});

test('a blocked delay never makes units: it holds what it was given, no more', () => {
  const { d, e } = setup();
  const mine = Object.assign(node(d, NodeType.SOURCE), { limited: true }); mine.setCount(40);
  const belt = Object.assign(node(d, NodeType.DELAY), { delay: 3, capacity: 12 }), shelf = Object.assign(node(d, NodeType.POOL), { capacity: 6 }), shop = node(d, NodeType.DRAIN);
  const c = (a, b, o) => d.addConnection(Object.assign(new MConnection(a.id, b.id), o));
  c(mine, belt, { rate: 4 }); c(belt, shelf, { rate: 4 }); c(shelf, shop, { rate: 1, interval: 3 });
  for (let i = 0; i < 400; i++) {
    e.doStep();
    eq(belt._queue.reduce((s, b) => s + b.amount, 0), belt.resources, `step ${i + 1}: the batches inside add up to the shown amount`);
    eq(mine.resources + belt.resources + shelf.resources + shop.drained, 40, `step ${i + 1}: nothing made or lost`);
  }
  eq(shop.drained, 40, 'all of it arrives in the end');
});

test('delays and gates in any arrangement neither make nor lose units', () => {
  for (let seed = 1; seed <= 60; seed++) {
    let s = seed * 7919; const rnd = n => (s = (s * 48271) % 2147483647) % n;
    const { d, e } = setup();
    const src = Object.assign(node(d, NodeType.SOURCE), { limited: true }); src.setCount(60);
    const mids = Array.from({ length: 3 }, () => rnd(2)
      ? Object.assign(node(d, NodeType.DELAY), { delay: 1 + rnd(4), capacity: 3 + rnd(12) })
      : Object.assign(node(d, NodeType.GATE), { gateMode: ['deterministic', 'priority', 'least'][rnd(3)] }));
    const ends = Array.from({ length: 3 }, () => Object.assign(node(d, NodeType.POOL), { capacity: 4 + rnd(30) }));
    const c = (a, b, o) => d.addConnection(Object.assign(new MConnection(a.id, b.id), o));
    c(src, mids[0], { rate: 1 + rnd(5) }); c(src, mids[1], { rate: 1 + rnd(3) });
    mids.forEach((m, i) => { for (const t of ends) if (rnd(3)) c(m, t, { rate: 1 + rnd(4), weight: 1 + rnd(4) }); if (i < 2) c(m, mids[2], { rate: 1 + rnd(3), weight: 1 + rnd(3) }); });
    const drain = node(d, NodeType.DRAIN); c(ends[0], drain, { rate: 1, interval: 1 + rnd(4) });
    for (let i = 0; i < 80; i++) {
      e.doStep();
      const held = [src, ...mids, ...ends].reduce((x, n) => x + n.resources, 0) + drain.drained;
      eq(held, 60, `arrangement ${seed}, step ${i + 1}: total`);
      for (const m of mids) if (m.type === NodeType.DELAY) eq((m._queue || []).reduce((x, b) => x + b.amount, 0), m.resources, `arrangement ${seed}, step ${i + 1}: batches match the count`);
    }
  }
});

test('color filter only passes matching resources', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.resourceColor = '#ff0000';
  const pass = node(d, NodeType.POOL);
  const block = node(d, NodeType.POOL);
  conn(d, s, pass).colorFilter = '#ff0000';
  conn(d, s, block).colorFilter = '#0000ff';
  steps(e, 1);
  assert(pass.resources > 0, 'matching color passes');
  eq(block.resources, 0, 'non-matching color blocked');
});

test('converter consumes input ratio and emits output color', () => {
  const { d, e } = setup();
  const c = node(d, NodeType.CONVERTER); c.setCount(4); c.inputAmount = 2; c.outputColor = '#00ff00';
  const out = node(d, NodeType.POOL);
  conn(d, c, out).rate = 1;
  steps(e, 1);
  eq(c.resources, 0, 'converter consumed all input');
  eq(out.resources, 2, 'two conversions emitted one each');
  eq(out.colorMap['#00ff00'], 2, 'output is in converter output color');
});

test('delay holds resources then releases', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(5);
  const dl = node(d, NodeType.DELAY); dl.delay = 2;
  const b = node(d, NodeType.POOL);
  conn(d, a, dl).rate = 5;
  conn(d, dl, b).rate = 5;
  e.reset();
  e.doStep();                       // step1: 5 enters delay (stepsLeft=2)
  eq(b.resources, 0, 'nothing released yet (step1)');
  e.doStep();                       // step2: stepsLeft 2->1
  eq(b.resources, 0, 'still held (step2)');
  e.doStep();                       // step3: released
  eq(b.resources, 5, 'released after delay');
});

// ── Fair contention (order-independent allocation) ──────────────────────────
console.log('\nFair contention');

test('pool allocates max-min fair; greedy output cannot starve small ones', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(3);
  const greedy = node(d, NodeType.DRAIN);  // created first, wants 5
  const a = node(d, NodeType.DRAIN);
  const b = node(d, NodeType.DRAIN);
  conn(d, p, greedy).rate = 5;             // would have hogged everything before
  conn(d, p, a).rate = 1;
  conn(d, p, b).rate = 1;
  steps(e, 1);
  eq(greedy.drained, 1, 'greedy gets only its fair first unit');
  eq(a.drained, 1, 'small output served');
  eq(b.drained, 1, 'small output served');
  eq(p.resources, 0, 'pool emptied');
});

test('pool fair allocation gives surplus to the high-demand output', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(6);
  const big = node(d, NodeType.DRAIN);
  const a = node(d, NodeType.DRAIN);
  const b = node(d, NodeType.DRAIN);
  conn(d, p, big).rate = 5;
  conn(d, p, a).rate = 1;
  conn(d, p, b).rate = 1;
  steps(e, 1);
  eq(big.drained, 4, 'big output gets the surplus after others satisfied');
  eq(a.drained, 1, 'small satisfied');
  eq(b.drained, 1, 'small satisfied');
});

test('delay splits matured resources across multiple outputs', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const dl = node(d, NodeType.DELAY); dl.delay = 1;
  const a = node(d, NodeType.DRAIN);
  const b = node(d, NodeType.DRAIN);
  conn(d, s, dl).rate = 2;
  conn(d, dl, a).rate = 1;
  conn(d, dl, b).rate = 1;
  e.reset();
  e.doStep();   // 2 enters delay
  e.doStep();   // matures, splits across both outputs
  eq(a.drained, 1, 'output A gets its share');
  eq(b.drained, 1, 'output B not starved');
});

// ── Capacity & integrity ────────────────────────────────────────────────────
console.log('\nCapacity & integrity');

test('pool allocation is work-conserving when one target is full', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.POOL); s.setCount(10);
  const a = node(d, NodeType.POOL); a.capacity = 1; a.setCount(1);  // already full
  const b = node(d, NodeType.POOL);
  conn(d, s, a).rate = 5;
  conn(d, s, b).rate = 10;
  steps(e, 1);
  eq(b.resources, 10, 'B uses the resources A could not accept');
  eq(a.resources, 1, 'A stays full');
});

test('fractional requests: previewing odds never samples, and split weights have no rounding odds', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), tank = node(d, NodeType.POOL);
  const c = conn(d, s, tank);
  c.rate = 2.25;
  e.reset('odds');
  const fork = new SimEngine(new Diagram());
  fork.restoreState(e.captureState());
  for (let i = 0; i < 100; i++) {
    const { low, up } = SimEngine.fixedRequestOdds(d, c);
    eq(low, 2); eq(up, 0.25);
    const before = tank.resources;
    e.doStep(); fork.doStep();
    assert([2, 3].includes(tank.resources - before));
    eq(tank.resources, fork.diagram.nodes.get(tank.id).resources);
  }
  for (const rate of [0, 1, 1 + 1e-10, 2 - 1e-10, Infinity, NaN]) {
    eq(SimEngine.fixedRequestOdds(d, c, rate), null);
  }
  for (const kind of [NodeType.DELAY, NodeType.QUEUE, NodeType.GATE]) {
    eq(SimEngine.fixedRequestOdds(d, conn(d, node(d, kind), tank), 0.3), null);
  }
});

test('fractional requests: a missed scheduled release expires unless the formula tracks delivery', () => {
  for (const retry of [false, true]) {
    const { d, e } = setup();
    d.loadJSON(dslParse(`economy v1
source Tap
pool Tank = 1 cap=1
drain Used
register Outstanding = "floor(step * 3 / 10) - sent"
Tap ~> Outstanding name=sent
Tap -> Tank : (floor(step * 3 / 10) - ${retry ? 'sent' : 'floor((step-1) * 3 / 10)'})
Tank -> Used : (step >= 5 ? 1 : 0)`));
    const [tap, tank, used, outstanding] = d.nodes.values();
    e.reset();
    for (let step = 1; step <= 10; step++) {
      e.doStep();
      eq(tank.resources + used.drained, 1 + tap.produced);
      eq(outstanding.value, Math.floor(step * 3 / 10) - tap.produced);
      if (step === 4) eq(outstanding.value, 1);
      if (step === 6) eq(tap.produced, retry ? 1 : 0);
    }
    eq(tap.produced, retry ? 3 : 2);
  }
});

test('a fractional capacity is floored, never overfilled', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL); p.capacity = 5.5;
  conn(d, s, p).rate = 10;
  steps(e, 3);
  eq(p.resources, 5, 'pool fills to floor(capacity) only');
});

// ── Multi-ingredient recipe converter ────────────────────────────────────────
console.log('\nConverter recipes');

test('recipe converter fires only when all ingredients are available', () => {
  const { d, e } = setup();
  const c = node(d, NodeType.CONVERTER);
  c.inputRecipe = [{ color: '#ff0000', amount: 2 }, { color: '#0000ff', amount: 1 }];
  // Pre-load: 4 red, 2 blue → should yield 2 conversions
  c.resources = 6; c.colorMap = { '#ff0000': 4, '#0000ff': 2 };
  c._initialResources = 6; c._initialColorMap = { '#ff0000': 4, '#0000ff': 2 };
  const out = node(d, NodeType.POOL);
  conn(d, c, out).rate = 1;
  steps(e, 1);
  eq(out.resources, 2, 'two conversions when both ingredients available');
  eq(c.colorMap['#ff0000'] || 0, 0, 'red ingredient consumed');
  eq(c.colorMap['#0000ff'] || 0, 0, 'blue ingredient consumed');
});

test('recipe converter does not fire when one ingredient is missing', () => {
  const { d, e } = setup();
  const c = node(d, NodeType.CONVERTER);
  c.inputRecipe = [{ color: '#ff0000', amount: 2 }, { color: '#0000ff', amount: 1 }];
  // Only red available, no blue
  c.resources = 4; c.colorMap = { '#ff0000': 4 };
  c._initialResources = 4; c._initialColorMap = { '#ff0000': 4 };
  const out = node(d, NodeType.POOL);
  conn(d, c, out).rate = 1;
  steps(e, 1);
  eq(out.resources, 0, 'no conversion without blue ingredient');
  eq(c.resources, 4, 'red stays unconsumed');
});

test('recipe converter does not fire when one ingredient is insufficient', () => {
  const { d, e } = setup();
  const c = node(d, NodeType.CONVERTER);
  c.inputRecipe = [{ color: '#ff0000', amount: 3 }, { color: '#0000ff', amount: 1 }];
  // Only 2 red (need 3) but 2 blue
  c.resources = 4; c.colorMap = { '#ff0000': 2, '#0000ff': 2 };
  c._initialResources = 4; c._initialColorMap = { '#ff0000': 2, '#0000ff': 2 };
  const out = node(d, NodeType.POOL);
  conn(d, c, out).rate = 1;
  steps(e, 1);
  eq(out.resources, 0, 'no conversion when red below recipe amount');
});

test('recipe converter partial batches: fires once then stops when ingredients run short', () => {
  const { d, e } = setup();
  const c = node(d, NodeType.CONVERTER);
  c.inputRecipe = [{ color: '#ff0000', amount: 2 }, { color: '#0000ff', amount: 1 }];
  // Exactly one batch: 2 red + 1 blue
  c.resources = 3; c.colorMap = { '#ff0000': 2, '#0000ff': 1 };
  c._initialResources = 3; c._initialColorMap = { '#ff0000': 2, '#0000ff': 1 };
  const out = node(d, NodeType.POOL);
  conn(d, c, out).rate = 1;
  steps(e, 1);
  eq(out.resources, 1, 'one conversion fired');
  eq(c.resources, 0, 'all ingredients consumed');
});

test('recipe converter: per-connection output color via colorFilter', () => {
  const { d, e } = setup();
  const c = node(d, NodeType.CONVERTER);
  c.inputRecipe = [{ color: '#ff0000', amount: 1 }, { color: '#0000ff', amount: 1 }];
  c.resources = 4; c.colorMap = { '#ff0000': 2, '#0000ff': 2 };
  c._initialResources = 4; c._initialColorMap = { '#ff0000': 2, '#0000ff': 2 };
  const out1 = node(d, NodeType.POOL);
  const out2 = node(d, NodeType.POOL);
  const c1 = conn(d, c, out1); c1.rate = 1; c1.colorFilter = '#00ff00';
  const c2 = conn(d, c, out2); c2.rate = 1; c2.colorFilter = '#ffff00';
  steps(e, 1);
  assert(out1.colorMap['#00ff00'] >= 1, 'out1 receives connection mint color green');
  assert(out2.colorMap['#ffff00'] >= 1, 'out2 receives connection mint color yellow');
});

function commandFixture(mode = 'interactive', extra = '') {
  const { d, e } = setup();
  d.loadJSON(dslParse(`economy v1
source Button ${mode} chooseOne=true
source A passive
source B passive
pool Left
pool Right
Button ~> A trigger weight=1
Button ~> B trigger weight=3
A -> Left : 1
B -> Right : 1
${extra}`));
  d.loadJSON(dslParse(dslSerialize(d.toJSON())));
  e.reset('command');
  const [button, a, b, left, right] = d.nodes.values();
  const [first, second] = d.connections.values();
  return { d, e, button, a, b, left, right, first, second };
}

test('command choice: idle steps cost nothing; one weighted click moves only the selected output', () => {
  const { d, e, button, left, right, first } = commandFixture();
  const rng = e._rng >>> 0;
  e.doStep();
  eq(d.commandShare(button, first), '1/4');
  eq(e._rng >>> 0, rng);
  eq(e.choiceAt(button.id), null);
  first.triggerChance = 0;
  for (let i = 1; i <= 400; i++) {
    const transfers = e.fireInteractive(button.id);
    eq(transfers.length, 1);
    eq(left.resources + right.resources, i);
    eq(e.choiceAt(button.id).status, 'Fired');
  }
  assert(left.resources > 65 && left.resources < 135, 'relative shares');
  e.doStep();
  eq(e.choiceAt(button.id), null);
});

test('command choice: blocked selection gets no retry, no draw for one or zero options', () => {
  const { e, button, second, first, right } = commandFixture('interactive', 'pool Lock\nLock ~> A act="> 0"');
  const rng = e._rng >>> 0;
  second.weight = 0;
  eq(e.fireInteractive(button.id).length, 0);
  eq(e.choiceAt(button.id).status, 'Blocked');
  first.weight = 0;
  e.doStep();
  e.fireInteractive(button.id);
  eq(e.choiceAt(button.id), null);
  eq(e._rng >>> 0, rng);
  first.weight = second.weight = 1;
  let blocked = 0;
  for (let i = 0; i < 40; i++) {
    e.fireInteractive(button.id);
    if (e.choiceAt(button.id).status === 'Blocked') blocked++;
  }
  assert(blocked > 0 && blocked < 40);
  eq(right.resources, 40 - blocked);
});

test('command choice: sparse clock, checkpoint and guarded cycle', () => {
  const { d, e, button } = commandFixture('automatic');
  d.timeMode = 'async'; button.fireEvery = 3;
  e.doStep();
  const rng = e._rng >>> 0;
  assert(e.choiceAt(button.id));
  e.doStep();
  eq(e.choiceAt(button.id), null);
  eq(e._rng >>> 0, rng);
  eq(e.choiceAt(button.id, 1).step, 1);
  const fork = new SimEngine(new Diagram());
  fork.restoreState(e.captureState());
  for (let i = 0; i < 30; i++) {
    e.doStep(); fork.doStep();
    eq(fork.choiceAt(button.id)?.wire, e.choiceAt(button.id)?.wire);
  }
  const loop = commandFixture('interactive', 'A ~> Button trigger');
  loop.second.weight = 0;
  eq(loop.e.fireInteractive(loop.button.id).length, 1);
});

test('command choice: a failed resource source cannot become a free button', () => {
  const { e, button, left, right } = commandFixture('interactive', 'drain Waste\nButton -> Waste : 1');
  button.limited = true; button.resources = 0;
  e.fireInteractive(button.id);
  eq(e.choiceAt(button.id), null);
  eq(left.resources + right.resources, 0);
});

test('overflow: only refused stock spills, including a last slot lost to a competitor', () => {
  for (const reverse of [false, true]) {
    const d = new Diagram();
    d.loadJSON(dslParse(`economy v1
pool Supply = 4
pool Store = 2 cap=3
drain Waste
pool Rival = 1
Supply -> Store : available
Supply -> Waste : overflow
Rival -> Store : 1`));
    const saved = dslSerialize(d.toJSON());
    assert(saved.includes(': overflow'), saved);
    d.loadJSON(dslParse(saved));
    const [s, t, w, rival] = d.nodes.values(), [feed, waste] = d.connections.values();
    if (reverse) d.nodes = new Map([...d.nodes].reverse());
    eq(knobsOf(d, waste.id).length, 0);
    const e = new SimEngine(d); e.why = new Map(); e.reset('room');
    const fork = new SimEngine(new Diagram()); fork.restoreState(e.captureState());
    e.doStep(); fork.doStep();
    const lost = reverse ? 4 : 3;
    eq(w.drained, lost); eq(t.resources, 3); eq(s.resources, 0);
    eq(t.resources + w.drained + rival.resources, 7);
    eq(fork.diagram.nodes.get(w.id).drained, lost);
    const flows = e.history.at(-1).flows;
    eq(flows.spills[feed.id], lost); eq(flows.conns[feed.id] || 0, 4 - lost);
    eq(flows.conns[waste.id], lost); eq(flows.pools[s.id].sent, 4);
    eq(flowReadout(e.why.get(feed.id), d).at(-1), 'Spilled ' + lost + ' → Waste');
    eq(SimEngine._mergeFlows(flows, flows).spills[feed.id], 2 * lost);
    e.doStep(); eq(w.drained, lost);
  }
});

test('overflow: full destination, color ledger, limited and unlimited suppliers, no second chance roll', () => {
  for (const limited of [false, true]) {
    const { d, e } = setup(), red = '#ff0000';
    const s = node(d, NodeType.SOURCE), t = node(d, NodeType.POOL), w = node(d, NodeType.DRAIN);
    s.limited = limited; s.resourceColor = red;
    if (limited) s.setCount(2, red);
    t.capacity = 1; t.setCount(1);
    const feed = conn(d, s, t), waste = conn(d, s, w);
    feed.rate = 5; feed.colorFilter = red;
    waste.rateMode = RateMode.OVERFLOW; waste.chance = 0; waste.interval = 3;
    e.reset('red'); e.doStep();
    const expected = limited ? 2 : 5;
    eq(w.drained, expected); eq(s.produced, expected);
    eq(e.ledger.used.get(w.id).get(red), expected);
    eq(e.ledger.made.get(s.id).get(red), expected);
    e.doStep(); eq(w.drained, limited ? 2 : 10);
  }
});

test('overflow: failed attempts, pulls, duplicate drains and disconnected routes never discard stock', () => {
  for (const mode of ['chance','condition','filter','pull','two','none','drain pull']) {
    const { d, e } = setup();
    const s = node(d, NodeType.POOL), t = node(d, NodeType.POOL), w = node(d, NodeType.DRAIN);
    s.setCount(5); t.capacity = 1; t.setCount(1);
    const spill = conn(d, s, w); spill.rateMode = RateMode.OVERFLOW;
    if (mode === 'drain pull') w.flowMode = 'pull';
    if (mode === 'two') conn(d, s, node(d, NodeType.DRAIN)).rateMode = RateMode.OVERFLOW;
    if (mode !== 'none') {
      const feed = conn(d, s, t); feed.rate = 5;
      if (mode === 'chance') feed.chance = 0;
      if (mode === 'condition') Object.assign(feed, {condEnabled:true, condRefMode:'formula', condFormula:'0'});
      if (mode === 'filter') feed.colorFilter = '#ff0000';
      if (mode === 'pull') t.flowMode = 'pull';
    }
    steps(e, 1); eq(s.resources, 5, mode); eq(w.drained, 0, mode);
  }
});

test('overflow: restricted spill leaves flexible deliveries funded, not a second claim on pulled stock', () => {
  for (const pull of [false, true]) {
    const { d, e } = setup();
    const s = node(d, NodeType.POOL), store = node(d, NodeType.POOL), open = node(d, NodeType.POOL);
    const w = node(d, NodeType.DRAIN), other = node(d, NodeType.POOL);
    s.resources = s._initialResources = 5;
    s.colorMap = { '#ff0000': 2, '#0000ff': 3 }; s._initialColorMap = { ...s.colorMap };
    store.capacity = 1; store.setCount(1);
    const blocked = conn(d, s, store); blocked.rate = 7; blocked.colorFilter = '#ff0000';
    conn(d, s, open).rate = 3;
    conn(d, s, w).rateMode = RateMode.OVERFLOW;
    if (pull) { other.flowMode = 'pull'; conn(d, s, other).rate = 2; }
    steps(e, 1);
    eq(open.resources, 3); eq(other.resources, pull ? 2 : 0); eq(w.drained, pull ? 0 : 2);
    eq(s.resources, 0);
    if (!pull) eq(e.ledger.used.get(w.id).get('#ff0000'), 2);
  }
});

test('draw one: seeded depletion is independent of color order, storage and replay', () => {
  const orders = new Set();
  for (let i = 0; i < 16; i++) {
    const seed = 'draw' + i;
    let baseline;
    for (const kind of ['pool', 'source']) for (const reverse of [false, true]) {
      const d = new Diagram();
      d.loadJSON(dslParse(`economy v1
type Red = #ff0000
type Blue = #0000ff
${kind} Bag ${kind === 'source' ? 'limited' : ''} resources=3 colorMap=${reverse ? '{"#0000ff":1,"#ff0000":2}' : '{"#ff0000":2,"#0000ff":1}'}
pool Hand
Bag -> Hand : draw`));
      const saved = dslSerialize(d.toJSON());
      assert(saved.includes(': draw'));
      d.loadJSON(dslParse(saved));
      const [bag, hand] = d.nodes.values(), wire = [...d.connections.values()][0];
      const e = new SimEngine(d); if (reverse) e.why = new Map();
      e.reset(seed);
      let trace = '', fork;
      for (let step = 1; step <= 3; step++) {
        e.doStep(); fork?.doStep();
        const pick = e.drawAt(wire.id);
        eq(pick.total, 4 - step);
        if (fork) eq(fork.drawAt(wire.id).color, pick.color);
        eq(hand.resources, step); eq(bag.resources + hand.resources, 3);
        eq((hand.colorMap['#ff0000'] || 0) + (bag.colorMap['#ff0000'] || 0), 2);
        if (e.why) assert(flowReadout(e.why.get(wire.id), d).join().includes('before draw'));
        trace += pick.color === '#ff0000' ? 'R' : 'B';
        if (step === 1) { fork = new SimEngine(new Diagram()); fork.restoreState(e.captureState()); }
      }
      eq(trace, baseline ?? trace); baseline = trace; orders.add(trace);
      e.doStep(); eq(e.drawAt(wire.id), null); eq(e.drawAt(wire.id, 1).total, 3);
      if (kind === 'source') eq(bag.produced, 3);
    }
  }
  eq([...orders].sort().join(), 'BRR,RBR,RRB');
});

test('draw one: only granted mixed draws use randomness, including on pull and overflow', () => {
  for (const mode of ['blocked','filtered','pull','overflow','click','pull-all']) {
    const { d, e } = setup(), red = '#ff0000', blue = '#0000ff';
    const bag = node(d, NodeType.POOL), store = node(d, NodeType.POOL), waste = node(d, NodeType.DRAIN);
    bag.resources = bag._initialResources = 3;
    bag.colorMap = { [red]:2, [blue]:1 }; bag._initialColorMap = { ...bag.colorMap };
    const wire = conn(d, bag, store); wire.rateMode = RateMode.DRAW;
    if (mode === 'blocked' || mode === 'overflow') { store.capacity = 1; store.setCount(1); }
    if (mode === 'overflow') conn(d, bag, waste).rateMode = RateMode.OVERFLOW;
    if (mode === 'filtered') wire.colorFilter = blue;
    if (mode === 'pull') store.flowMode = 'pull';
    if (mode === 'pull-all') {
      store.flowMode = 'pull'; store.pullPolicy = 'all';
      conn(d, node(d, NodeType.POOL), store).rate = 1;
    }
    if (mode === 'click') bag.activation = ActivationMode.INTERACTIVE;
    e.why = new Map(); e.reset('color');
    const before = e._rng >>> 0;
    e.drawStock(wire); e.drawStock(wire); eq(e._rng >>> 0, before);
    if (mode === 'click') e.fireInteractive(bag.id); else e.doStep();
    const pick = e.drawAt(wire.id);
    const blocked = mode === 'blocked' || mode === 'pull-all';
    eq(bag.resources, blocked ? 3 : 2, mode);
    eq(e._rng >>> 0 === before, blocked || mode === 'filtered', mode);
    if (blocked) { eq(pick, null); continue; }
    if (mode === 'filtered') { eq(pick.color, blue); eq(pick.total, 1); }
    if (mode === 'overflow') eq(e.ledger.used.get(waste.id).get(pick.color), 1);
    else eq(store.colorMap[pick.color], 1);
  }
});

test('draw one: reserve filtered grants first on push and shared pull', () => {
  for (const pull of [false, true]) {
    const { d, e } = setup();
    const bag = node(d, NodeType.POOL), hand = node(d, NodeType.POOL), fixed = node(d, NodeType.POOL);
    bag.resources = bag._initialResources = 2;
    bag.colorMap = { '#ff0000':1, '#0000ff':1 }; bag._initialColorMap = { ...bag.colorMap };
    const wire = conn(d, bag, hand); wire.rateMode = RateMode.DRAW;
    conn(d, bag, fixed).colorFilter = '#ff0000';
    if (pull) hand.flowMode = fixed.flowMode = 'pull';
    steps(e, 1);
    eq(hand.colorMap['#0000ff'], 1); eq(fixed.colorMap['#ff0000'], 1);
    eq(e.drawAt(wire.id).total, 1);
  }
});

test('draw one: a trillion units stay compact and new arrivals wait a step', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), bag = node(d, NodeType.POOL), hand = node(d, NodeType.POOL);
  conn(d, s, bag).rate = 1e12;
  const wire = conn(d, bag, hand); wire.rateMode = RateMode.DRAW;
  steps(e, 1); eq(hand.resources, 0); eq(e.drawAt(wire.id), null);
  e.doStep(); eq(e.drawAt(wire.id).total, 1e12); eq(hand.resources, 1);
});

test('available rate: Pull all requests matching stock, not the total, and preserves the filter on reload', () => {
  const d = new Diagram();
  d.loadJSON(dslParse(`economy v1
type Red = #ff0000
type Blue = #0000ff
source Paint color=Red
pool Supply = 3 of Blue
pool Store pull=all
Paint -> Supply : (step == 1 ? 2 : 0)
Supply -> Store : available color=Red`));
  const saved = dslSerialize(d.toJSON());
  assert(saved.includes(': available'), saved);
  d.loadJSON(dslParse(saved));
  const [, supply, store] = d.nodes.values(), wire = [...d.connections.values()][1];
  assert(!knobsOf(d, wire.id).some(k => k.key === 'rate'));
  const e = new SimEngine(d);
  e.why = new Map(); steps(e, 1);
  eq(supply.resources, 5); eq(store.resources, 0);
  eq(e.availableStock(wire), 2);
  eq(flowReadout(e.why.get(wire.id), d)[0], 'No Red');
  const fork = new SimEngine(new Diagram());
  fork.restoreState(e.captureState());
  store.capacity = 1;
  e.doStep();
  eq(store.resources, 0); eq(supply.resources, 5);
  eq(flowReadout(e.why.get(wire.id), d)[0], 'Room 1/2');
  fork.doStep();
  eq(fork.diagram.nodes.get(store.id).colorMap['#ff0000'], 2);
  eq(fork.diagram.nodes.get(supply.id).resources, 3);
  store.capacity = 2; e.doStep();
  eq(flowReadout(e.why.get(wire.id), d)[0], 'Sent 2/2');
  eq(supply.colorMap['#0000ff'], 3);
});

test('available rate: mixed and duplicate requests conserve each color on push and pull', () => {
  for (const pull of [false, true]) for (const flexible of [false, true]) for (const reverse of [false, true]) {
    const { d, e } = setup();
    const stock = node(d, NodeType.POOL);
    stock.resources = stock._initialResources = 5;
    stock.colorMap = { '#ff0000': 2, '#0000ff': 3 };
    stock._initialColorMap = { ...stock.colorMap };
    const bins = ['#ff0000', '#ff0000', flexible ? null : '#0000ff'].map(filter => {
      const bin = node(d, NodeType.POOL);
      if (pull) bin.flowMode = 'pull';
      const wire = conn(d, stock, bin);
      wire.rateMode = RateMode.AVAILABLE; wire.colorFilter = filter;
      return bin;
    });
    if (reverse) {
      d.connections = new Map([...d.connections].reverse());
      d.nodes = new Map([...d.nodes].reverse());
    }
    steps(e, 1);
    eq(stock.resources, 0);
    eq(bins[0].colorMap['#ff0000'], 1);
    eq(bins[1].colorMap['#ff0000'], 1);
    eq(bins[2].colorMap['#0000ff'], 3);
  }
});

test('available rate: timing, room, finite sources and unlimited sources', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), t = node(d, NodeType.POOL);
  const c = conn(d, s, t); c.rateMode = RateMode.AVAILABLE; c.interval = 2;
  e.why = new Map(); steps(e, 1);
  eq(e.availableStock(c), null);
  eq(t.resources, 0);
  s.limited = true; s.setCount(5); t.capacity = 3;
  steps(e, 1);
  eq(s.resources, 2); eq(t.resources, 3);
  t.capacity = 5; e.doStep();
  eq(t.resources, 3);
  e.doStep();
  eq(t.resources, 5); eq(s.resources, 0);
});

test('available rate: whole pulls never take half a duplicated color claim', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.POOL), t = node(d, NodeType.POOL), other = node(d, NodeType.POOL);
  s.resources = s._initialResources = 5;
  s.colorMap = { '#ff0000': 2, '#0000ff': 3 }; s._initialColorMap = { ...s.colorMap };
  t.flowMode = other.flowMode = 'pull'; t.pullPolicy = 'all';
  for (const target of [t, t, other]) {
    const wire = conn(d, s, target); wire.rateMode = RateMode.AVAILABLE;
    wire.colorFilter = target === t ? '#ff0000' : '#0000ff';
  }
  steps(e, 1);
  eq(t.resources, 0); eq(other.resources, 3); eq(s.resources, 2);
});

test('batch limit: caps consumption, not output units, survives .econ and exposes a knob', () => {
  const d = new Diagram();
  d.loadJSON(dslParse(`economy v1
pool Stock = 6
converter Mill in=2 batchLimit=1
pool Left
pool Right
Stock -> Mill : available
Mill -> Left : 2
Mill -> Right : 1`));
  const text = dslSerialize(d.toJSON());
  assert(text.includes('batchLimit=1'), text);
  d.loadJSON(dslParse(text));
  const [, m, left, right] = d.nodes.values(), wire = [...d.connections.values()][1];
  const k = knobsOf(d, m.id).find(k => k.key === 'batchLimit');
  eq(k.value, 1); eq(k.min, 1);
  const e = new SimEngine(d); e.why = new Map();
  steps(e, 1);
  eq(m.resources, 6); eq(e.batchAt(m.id).short.has, 0);
  for (let i = 1; i <= 3; i++) {
    e.doStep();
    eq(m.resources, 6 - 2*i); eq(left.resources, 2*i); eq(right.resources, i);
    eq(e.batchAt(m.id).completed, 1);
    const why = flowReadout(e.why.get(wire.id), d);
    eq(why[0], 'Sent 2/2');
    eq(why.includes('Batch limit 1/step'), i < 3, 'only if another input batch was ready');
  }
  turnKnob(d, k, 2); steps(e, 2);
  eq(m.resources, 2); eq(left.resources, 4);
  m.batchLimit = 0; steps(e, 2);
  eq(m.resources, 0); eq(left.resources, 6);
  assert(!knobsOf(d, m.id).some(k => k.key === 'batchLimit'));
  assert(!dslSerialize(d.toJSON()).includes('batchLimit='));
});

test('batch limit: repeated clicks and restored checkpoints share the budget, even at step zero', () => {
  const { d, e } = setup();
  const m = node(d, NodeType.CONVERTER), out = node(d, NodeType.POOL);
  m.activation = ActivationMode.INTERACTIVE; m.setCount(5); m.batchLimit = 1;
  conn(d, m, out).rate = 1;
  e.fireInteractive(m.id); e.fireInteractive(m.id);
  eq(out.resources, 1); eq(e.batchAt(m.id).completed, 1);
  const fork = new SimEngine(new Diagram()); fork.restoreState(e.captureState());
  for (const run of [e, fork]) {
    const bin = run.diagram.nodes.get(out.id);
    run.fireInteractive(m.id); eq(bin.resources, 1);
    run.doStep(); run.fireInteractive(m.id); run.fireInteractive(m.id);
    eq(bin.resources, 2); eq(run.batchAt(m.id).completed, 1);
    run.reset(); run.fireInteractive(m.id); eq(bin.resources, 1);
  }
});

test('batch limit: blocking never spends a slot; a successful retry stops before another roll', () => {
  for (const complete of [false, true]) {
    const { d, e } = setup();
    const m = node(d, NodeType.CONVERTER), out = node(d, NodeType.POOL);
    m.activation = ActivationMode.INTERACTIVE; m.setCount(5); m.batchLimit = 1;
    m.completeBatch = complete; out.capacity = 1; out.setCount(1);
    const wire = conn(d, m, out); wire.rateMode = RateMode.DICE; wire.dice = '1d6';
    let rolls = 0; const rate = e._connRate.bind(e);
    e._connRate = c => { rolls++; return rate(c); };
    e.reset('work'); e.fireInteractive(m.id);
    eq(e.batchAt(m.id).completed, 0); eq(e.batchAt(m.id).blocked.room, 0);
    out.capacity = 20; e.fireInteractive(m.id);
    eq(m.resources, 4); eq(rolls, 2);
    const after = e._rng;
    e.fireInteractive(m.id);
    // Restoring a seed normalizes its signed representation to uint32.
    eq(rolls, 2); eq(e._rng >>> 0, after >>> 0); eq(m.resources, 4);
    e.why = new Map(); e.fireInteractive(m.id);
    eq(flowReadout(e.why.get(wire.id), d).join(), 'Batch limit 1/step');
    eq(rolls, 2);
  }
});

test('batch limit: triggered colored recipes share the same allowance and keep unused inputs', () => {
  const { d, e } = setup();
  const go = node(d, NodeType.SOURCE), drain = node(d, NodeType.DRAIN);
  go.activation = ActivationMode.INTERACTIVE; conn(d, go, drain).rate = 1;
  const m = node(d, NodeType.CONVERTER), out = node(d, NodeType.POOL);
  m.activation = ActivationMode.PASSIVE; m.batchLimit = 1; m.completeBatch = true;
  m.resources = m._initialResources = 6;
  m.colorMap = { '#ff0000': 3, '#0000ff': 3 }; m._initialColorMap = { ...m.colorMap };
  m.inputRecipe = Object.keys(m.colorMap).map(color => ({ color, amount: 1 }));
  conn(d, m, out).rate = 1;
  conn(d, go, m, ConnectionType.STATE).trigger = true;
  e.reset(); e.fireInteractive(go.id); e.fireInteractive(go.id);
  eq(out.resources, 1); eq(m.colorMap['#ff0000'], 2); eq(m.colorMap['#0000ff'], 2);
  e.doStep(); e.fireInteractive(go.id);
  eq(out.resources, 2); eq(m.resources, 2);
});

test('complete batch: partial remains default, two outlets wait together and retry after room opens', () => {
  for (const complete of [false, true]) {
    const d = new Diagram();
    d.loadJSON(dslParse(`economy v1
converter Mill = 4 in=4
pool Left
pool Right cap=1
Mill -> Left : 2
Mill -> Right : 2`));
    const [mill, left, right] = d.nodes.values();
    eq(mill.completeBatch, false);
    mill.completeBatch = complete;
    const copy = new Diagram();
    copy.loadJSON(dslParse(dslSerialize(d.toJSON())));
    eq([...copy.nodes.values()][0].completeBatch, complete);
    const e = new SimEngine(d);
    e.why = new Map();
    steps(e, 1);
    const stock = () => [mill, left, right].map(n => n.resources).join();
    eq(stock(), complete ? '4,0,0' : '0,2,1');
    if (!complete) continue;
    for (const w of e.why.values()) eq(flowReadout(w, d).join('; '), 'Batch held; Right · room 1/2');
    const fork = new SimEngine(new Diagram());
    fork.restoreState(e.captureState());
    fork.diagram.nodes.get(right.id).capacity = right.capacity = 2;
    e.doStep(); fork.doStep();
    eq(stock(), '0,2,2');
    eq([...fork.diagram.nodes.values()].map(n => n.resources).join(), stock());
    eq(e.batchAt(mill.id, 1).blocked.target, right.id);
    eq(e.batchAt(mill.id).conversions, 1);
    eq(e.batchAt(mill.id).blocked, null);
  }
});

test('complete batch: a merged history sample never borrows an older stop', () => {
  const { d, e } = setup();
  const m = node(d, NodeType.CONVERTER), bin = node(d, NodeType.POOL);
  m.completeBatch = true; m.setCount(1); bin.capacity = 1;
  conn(d, m, bin).rate = 2;
  e.reset(); e._histStride = 2;
  e.doStep();
  eq(e.batchAt(m.id).blocked.room, 1);
  m.activation = ActivationMode.PASSIVE;
  e.doStep();
  eq(e.batchAt(m.id), null);
  eq(e.batchAt(m.id, 1), null);
});

test('complete batch: shared destinations reserve nothing on failure, including for other claimants', () => {
  const { d, e } = setup();
  const m = node(d, NodeType.CONVERTER), bin = node(d, NodeType.POOL), s = node(d, NodeType.SOURCE);
  m.completeBatch = true; m.setCount(1); bin.capacity = 3;
  conn(d, m, bin).rate = 2; conn(d, m, bin).rate = 2;
  conn(d, s, bin).rate = 3;
  steps(e, 1);
  eq(m.resources, 1); eq(bin.resources, 3); eq(s.produced, 3);
  eq(e.batchAt(m.id).blocked.required, 4);
  eq(e.batchAt(m.id).blocked.room, 3);
});

test('complete batch: a blocked second recipe keeps both colors and the first delivery', () => {
  const { d, e } = setup();
  const m = node(d, NodeType.CONVERTER), bin = node(d, NodeType.POOL), other = node(d, NodeType.POOL);
  m.completeBatch = true;
  m.resources = m._initialResources = 4;
  m.colorMap = { '#ff0000': 2, '#0000ff': 2 };
  m._initialColorMap = { ...m.colorMap };
  m.inputRecipe = Object.keys(m.colorMap).map(color => ({ color, amount: 1 }));
  bin.capacity = 3;
  conn(d, m, bin).rate = 2;
  const wire = conn(d, m, other); wire.rate = 1; wire.colorFilter = '#00ff00';
  e.why = new Map();
  steps(e, 1);
  eq(m.colorMap['#ff0000'], 1); eq(m.colorMap['#0000ff'], 1);
  eq(bin.resources, 2); eq(other.colorMap['#00ff00'], 1);
  eq(e.batchAt(m.id).conversions, 1);
  eq(e.batchAt(m.id).blocked.room, 1);
  eq(flowReadout(e.why.get(wire.id), d).slice(0, 2).join(), 'Sent 1/2,Batch held');
});

test('complete batch: zero demand needs no room and each output rate is sampled just once per attempt', () => {
  const { d, e } = setup();
  const m = node(d, NodeType.CONVERTER), full = node(d, NodeType.POOL), bin = node(d, NodeType.POOL);
  m.completeBatch = true; m.setCount(2); full.capacity = 1; full.setCount(1); bin.capacity = 1;
  conn(d, m, full).rate = 0;
  conn(d, m, bin).rate = 1;
  let calls = 0;
  const rate = e._connRate.bind(e);
  e._connRate = c => { calls++; return rate(c); };
  e.why = new Map(); steps(e, 1);
  eq(calls, 4); eq(bin.resources, 1); eq(m.resources, 1);
  eq(e.batchAt(m.id).blocked.target, bin.id);
});

test('legacy converter: colorFilter on outgoing connection overrides outputColor', () => {
  const { d, e } = setup();
  const c = node(d, NodeType.CONVERTER);
  c.setCount(4); c.inputAmount = 2; c.outputColor = '#00ff00';
  const out = node(d, NodeType.POOL);
  const co = conn(d, c, out); co.rate = 1; co.colorFilter = '#ff00ff';
  steps(e, 1);
  assert(out.colorMap['#ff00ff'] >= 1, 'legacy converter respects per-connection override color');
  assert(!out.colorMap['#00ff00'], 'node outputColor not used when connection overrides');
});

test('recipe survives JSON round-trip and is omitted when empty', () => {
  const { d } = setup();
  const c = node(d, NodeType.CONVERTER);
  // Empty recipe omitted from JSON
  const j1 = JSON.parse(JSON.stringify(d.toJSON()));
  const cj1 = j1.nodes.find(n => n.id === c.id);
  assert(cj1.inputRecipe === undefined, 'empty inputRecipe omitted from JSON');

  // Non-empty recipe round-trips
  c.inputRecipe = [{ color: '#ff0000', amount: 3 }, { color: '#00ff00', amount: 1 }];
  const j2 = JSON.parse(JSON.stringify(d.toJSON()));
  const d2 = new Diagram(); d2.loadJSON(j2);
  const c2 = d2.nodes.get(c.id);
  assert(Array.isArray(c2.inputRecipe), 'inputRecipe is an array after round-trip');
  eq(c2.inputRecipe.length, 2, 'recipe length preserved');
  eq(c2.inputRecipe[0].color, '#ff0000', 'first ingredient color preserved');
  eq(c2.inputRecipe[0].amount, 3, 'first ingredient amount preserved');
  eq(c2.inputRecipe[1].color, '#00ff00', 'second ingredient color preserved');
});

test('converter cannot exceed a shared target capacity', () => {
  const { d, e } = setup();
  const c = node(d, NodeType.CONVERTER); c.setCount(10); c.inputAmount = 1;
  const t = node(d, NodeType.POOL); t.capacity = 3;
  conn(d, c, t).rate = 2;
  conn(d, c, t).rate = 2;
  steps(e, 1);
  eq(t.resources, 3, 'two outputs to one target respect its capacity');
});

test('resources cannot flow into a register', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const r = node(d, NodeType.REGISTER);
  conn(d, s, r).rate = 5;
  steps(e, 5);
  eq(r.resources, 0, 'register never holds resources');
});

test('a closed resource cycle conserves total exactly', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(100);
  const b = node(d, NodeType.POOL);
  const c = node(d, NodeType.POOL);
  conn(d, a, b).rate = 7;
  conn(d, b, c).rate = 3;
  conn(d, c, a).rate = 5;
  e.reset();
  for (let i = 0; i < 500; i++) {
    e.doStep();
    eq(a.resources + b.resources + c.resources, 100, 'total conserved at step ' + (i + 1));
  }
});

// ── Registers, variables, formulas ──────────────────────────────────────────
console.log('\nRegisters & formulas');

test('register evaluates a formula over a state variable', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(5);
  const r = node(d, NodeType.REGISTER); r.formula = 'p * 2';
  const sc = conn(d, p, r, ConnectionType.STATE); sc.variableName = 'p';
  steps(e, 1);
  eq(r.value, 10, 'register = p*2');
});

test('register chains resolve in one tick regardless of node order', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(5);
  // Create the dependent register FIRST so creation order != dependency order.
  const rb = node(d, NodeType.REGISTER); rb.label = 'b'; rb.formula = 'a * 2';
  const ra = node(d, NodeType.REGISTER); ra.label = 'a'; ra.formula = 'x';
  const sc = conn(d, p, ra, ConnectionType.STATE); sc.variableName = 'x';
  steps(e, 1);
  eq(ra.value, 5, 'a = x');
  eq(rb.value, 10, 'b = a*2 resolved same tick (no lag)');
});

test('a random register is drawn once per step, and its dependents see that draw', () => {
  // Registers settled by re-evaluating all of them until nothing changed, so a
  // random formula re-rolled on every pass and a dependent created before it
  // kept the previous pass's roll: net = K disagreed with K on ~60% of steps.
  const { d, e } = setup();
  const net = node(d, NodeType.REGISTER); net.label = 'net'; net.formula = 'K - 1';
  const k = node(d, NodeType.REGISTER); k.label = 'K'; k.formula = 'binomial(6, 0.5)';
  d.seed = 'once';
  let mismatch = 0;
  for (let i = 0; i < 200; i++) { e.doStep(); if (net.value !== k.value - 1) mismatch++; }
  eq(mismatch, 0, 'net always equals the K drawn this step');
});

test('formulas read the step number as step', () => {
  // Models used a clock source, a pool and a state connection just to know the
  // step, mostly to keep step 0 (the reset) from rolling.
  const { d, e } = setup();
  const r = node(d, NodeType.REGISTER); r.label = 'at'; r.formula = 'step';
  d.customVars = [{ name: 'v', kind: 'math', formula: 'step * 10', update: 'step', value: 0 }];
  e.reset();
  eq(r.value, 0, 'the reset is step 0');
  const seen = [];
  for (let i = 0; i < 3; i++) { e.doStep(); seen.push(`${r.value}/${d.variables.v}`); }
  eq(seen.join(','), '1/10,2/20,3/30', 'registers and per-step variables see the step being run');
});

test('a name the model defines as step wins over the built-in', () => {
  const { d, e } = setup();
  d.params = { step: 5 };
  const r = node(d, NodeType.REGISTER); r.label = 'at'; r.formula = 'step';
  e.reset(); e.doStep(); e.doStep();
  eq(r.value, 5, 'the param named step is kept');
  const { d: d2, e: e2 } = setup();
  e2.reset(); e2.doStep(); d2.params = { step: 7 }; e2.doStep();
  eq(JSON.parse(JSON.stringify(d2.variables)).step, 7, 'a step param added later is saved like any other');
});

test('prev(x) reads last step\'s value, with a default before the first step', () => {
  // Models read last step's value through a math variable sampled before the
  // registers (var prevB = math(Bravery)), an ordering trick nothing named.
  const { d, e } = setup();
  const x = node(d, NodeType.REGISTER); x.label = 'x'; x.formula = 'step * 10';
  const p = node(d, NodeType.REGISTER); p.label = 'p'; p.formula = 'prev(x, -1)';
  const p0 = node(d, NodeType.REGISTER); p0.label = 'p0'; p0.formula = 'prev(x)';
  e.reset();
  eq(`${p.value}/${p0.value}`, '-1/0', 'before the first step: the default, else 0');
  const seen = [];
  for (let i = 0; i < 3; i++) { e.doStep(); seen.push(p.value); }
  eq(seen.join(','), '0,10,20', 'each step sees x as the previous step left it');
  eq(validateFormula('prev(x + 1)'), false, 'prev takes a name');
  eq(validateFormula('prev(x, 3)'), true, 'and an optional default');
  eq(unknownFormulaNames('prev(typo)', ['x']).join(), 'typo', 'a misspelled name is reported');
});

test('prev(x) does not order registers, so a pair can read each other a step late', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.REGISTER); a.label = 'a'; a.formula = 'prev(b, 1) + 1';
  const b = node(d, NodeType.REGISTER); b.label = 'b'; b.formula = 'a * 2';
  e.reset();
  const seen = [];
  for (let i = 0; i < 3; i++) { e.doStep(); seen.push(`${a.value}/${b.value}`); }
  eq(seen.join(','), '5/10,11/22,23/46', 'b uses this step\'s a; a uses last step\'s b');
});

test('a table variable draws one weighted row per step and publishes its columns', () => {
  // A model that drew from a list of records packed each record into one
  // number (attr*100000 + skill*1000 + ...) and decoded it with registers.
  const spec = parseTableSpec('attr skill d; 6 4 2 x3; 4 0 1');
  eq(JSON.stringify(spec), '{"columns":["attr","skill","d"],"rows":[[6,4,2],[4,0,1]],"weights":[3,1]}', 'parses columns, rows and weights');
  eq(tableSpecText(spec), 'attr skill d; 6 4 2 x3; 4 0 1', 'and writes the same text back');
  for (const bad of ['', 'a b', 'a b; 1', 'a b; 1 x', 'a 1b; 1 2', 'a b; 1 2 x0']) {
    let threw = false;
    try { parseTableSpec(bad); } catch { threw = true; }
    assert(threw, `rejects "${bad}"`);
  }
  const { d, e } = setup();
  d.seed = 'table';
  d.customVars = [{ name: 'test', kind: 'table', ...spec, update: 'step', value: 1 }];
  const sum = node(d, NodeType.REGISTER); sum.label = 'sum'; sum.formula = 'test_attr + test_skill + test_d';
  e.reset();
  let first = 0, mixed = 0;
  for (let i = 0; i < 4000; i++) {
    e.doStep();
    if (d.variables.test === 1) first++;
    if (sum.value !== 12 && sum.value !== 5) mixed++;
  }
  eq(mixed, 0, 'every column comes from the same row');
  assert(Math.abs(first / 4000 - 0.75) < 0.03, `weight 3 against 1 picks the first row 75% of the time: ${first / 4000}`);
  const back = new Diagram(); back.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  d.customVars[0].rows[0][0] = 99;
  eq(back.customVars[0].rows[0][0], 6, 'rows are copied, not shared');
  const text = dslSerialize(back.toJSON());
  assert(text.includes('var test = table(attr skill d; 6 4 2 x3; 4 0 1)'), `serializes: ${text}`);
  eq(JSON.stringify(dslParse(text).customVars[0].rows), '[[6,4,2],[4,0,1]]', 'and parses back');
});

test('link protection: restore the block and the complete offline model together', () => {
  const { d, e } = setup();
  d.loadJSON(dslParse(`economy v1
meta blockSharing=true
var Visits = series(step count; 1 42)
register Score = "Visits_count"`));
  e.reset(); e.doStep();
  const json = d.toJSON(), text = dslSerialize(json);
  assert(text.includes('blockSharing=true'));
  assert(normalizeEconJSON(json).meta.blockSharing);
  for (const data of [JSON.parse(JSON.stringify(json)), dslParse(text)]) {
    const copy = Diagram.analysisCopy(data);
    assert(copy.linksBlocked);
    eq(copy.customVars[0].rows[0][1], 42);
    copy.customVars = [];
    assert(copy.linksBlocked);
  }
  const fork = new SimEngine(new Diagram());
  fork.restoreState(e.captureState());
  assert(fork.diagram.linksBlocked);
  eq([...fork.diagram.nodes.values()][0].value, 42);
  const recipient = new Diagram();
  assert(!recipient.linksBlocked);
  recipient.insertComponent({ nodes: json.nodes, conns: [], blockSharing: true });
  assert(recipient.linksBlocked);
  recipient.loadJSON(dslParse('economy v1\npool Empty'));
  assert(!recipient.linksBlocked);
});

test('step series: zero, absent rows and missing cells survive export, analysis and resume', () => {
  const { d, e } = setup();
  d.loadJSON(dslParse(`economy v1
var Visits = series(step count cost; 0 2 -4; 1 0 12; 3 6 ?)
register Recorded = "Visits"
register Count = "Visits_count"
register Known = "Visits_count_known"
register Cost = "Visits_cost_known ? Visits_cost : -1"`));
  const json = d.toJSON(), text = dslSerialize(json);
  assert(text.includes('series(step count cost; 0 2 -4; 1 0 12; 3 6 ?)'));
  d.loadJSON(dslParse(text));
  const fork = new SimEngine(new Diagram());
  const compare = new SimEngine(Diagram.analysisCopy(json));
  e.reset('exact'); compare.reset('different');
  const seed = e._rng >>> 0;
  const read = engine => [...engine.diagram.nodes.values()].map(n => n.value).join();
  const expected = ['1,2,1,-4', '1,0,1,12', '0,0,0,-1', '1,6,1,-1', '0,0,0,-1'];
  for (let k = 0; k < expected.length; k++) {
    if (k) { e.doStep(); compare.doStep(); }
    if (k === 1) fork.restoreState(e.captureState());
    if (k > 1) { fork.doStep(); eq(read(fork), expected[k]); }
    eq(read(e), expected[k]); eq(read(compare), expected[k]);
    eq(e._rng >>> 0, seed);
  }
  d.customVars[0].rows[1][1] = 80;
  eq(compare.diagram.customVars[0].rows[1][1], 0);
});

test('step series: reject malformed records before replacing a diagram', () => {
  for (const spec of ['step n; 2 1; 2 4', 'step n; 3 1; 2 1', 'step n n; 1 2 3',
    'step n_known; 0 1', 'step n; ? 1', 'step n; 1.2 4', 'step n; 1 Infinity',
    'step n; 1', 'step n; 1 random()', 'step n; 1 2 x3']) {
    let rejected = false;
    try { dslParse('economy v1\nvar Obs = series(' + spec + ')'); } catch { rejected = true; }
    assert(rejected, spec);
  }
  const { d } = setup(), existing = node(d, NodeType.POOL);
  let rejected = false;
  try { d.loadJSON({ nodes: [], connections: [], customVars: [
    { kind: 'series', name: 'Obs', columns: ['x'], rows: [[1, '2']] },
  ] }); } catch { rejected = true; }
  assert(rejected && d.nodes.has(existing.id));
});

test('a self-referencing register advances once per step beside other registers', () => {
  // With a second register present, R = R + 1 was evaluated once per settling
  // pass and climbed 2, 4, 6 instead of 1, 2, 3.
  const { d, e } = setup();
  const r = node(d, NodeType.REGISTER); r.label = 'R'; r.formula = 'R + 1';
  const o = node(d, NodeType.REGISTER); o.label = 'other'; o.formula = '7';
  steps(e, 1);
  const seen = [];
  for (let i = 0; i < 4; i++) { const before = r.value; e.doStep(); seen.push(r.value - before); }
  eq(seen.join(','), '1,1,1,1', 'R rises by one per step');
  eq(o.value, 7, 'the other register is unaffected');
});

test('source state value is produced count, never Infinity', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const r = node(d, NodeType.REGISTER); r.formula = 'made';
  conn(d, s, p).rate = 3;
  const sc = conn(d, s, r, ConnectionType.STATE); sc.variableName = 'made';
  steps(e, 2);
  eq(r.value, 6, 'register mirrors produced, not Infinity');
  assert(isFinite(r.value), 'register value finite');
});

test('evalFormula ignores invalid variable names safely', () => {
  eq(evalFormula('a + b', { a: 2, b: 3 }), 5, 'basic');
  eq(evalFormula('a + 1', { a: 2, 'bad name': 99 }), 3, 'bad var ignored');
  eq(evalFormula('nope', {}), 0, 'unknown identifier -> 0');
  eq(evalFormula('1/0', {}), 0, 'non-finite -> 0');
});

// ── Connection gating: interval / chance / condition ────────────────────────
console.log('\nConnection gating');

test('wire interval follows a register before chance, including across a checkpoint', () => {
  function trace(bound, chance) {
    const d = new Diagram();
    d.loadJSON(dslParse(`economy v1
source Feed
pool Store = 0
register Pace = "step < 6 ? 4 : 3"
Feed -> Store : 1 every=4`));
    const c = [...d.connections.values()][0];
    c.chance = chance;
    if (bound) c.intervalVar = 'Pace';
    eq(knobsOf(d, c.id).some(k => k.key === 'interval'), !bound);
    eq(dslParse(dslSerialize(d.toJSON())).connections[0].intervalVar || '', c.intervalVar);
    let e = new SimEngine(d);
    e.reset('phase');
    const trace = [];
    for (let i = 1; i <= 13; i++) {
      if (i === 7) {
        if (bound) {
          const fork = new SimEngine(new Diagram());
          fork.restoreState(e.captureState());
          e = fork;
        } else assert(e.move(c.id, 'interval', 3));
      }
      e.doStep();
      trace.push([e.diagram.nodes.get(c.targetId).resources, e._rng]);
    }
    return trace;
  }
  eq(trace(true, 100).map(t => t[0]).join(), '1,1,1,1,2,2,3,3,3,4,4,4,5');
  eq(JSON.stringify(trace(true, 50)), JSON.stringify(trace(false, 50)), 'same stock and draw position each step');
});

test('wire interval rounds positive values, falling back without changing the authored period', () => {
  const { d, e } = setup();
  const c = conn(d, node(d, NodeType.SOURCE), node(d, NodeType.POOL));
  c.interval = 4; c.intervalVar = 'Pace';
  e.reset();
  for (const raw of [undefined, 0, -1, Infinity, NaN]) {
    d.variables.Pace = raw;
    eq(e.wirePeriod(c), null);
  }
  d.variables.Pace = 0.2; eq(e.wirePeriod(c), 1);
  d.variables.Pace = 2.7; eq(e.wirePeriod(c), 3);
  delete d.variables.Pace;
  e.doStep(); e.doStep();
  eq(d.nodes.get(c.targetId).resources, 1);
  eq(c.interval, 4);
});

test('interval fires every N steps', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p); c.rate = 1; c.interval = 2;
  e.reset();
  e.doStep(); eq(p.resources, 1, 'fires on step 1');
  e.doStep(); eq(p.resources, 1, 'skips step 2');
  e.doStep(); eq(p.resources, 2, 'fires on step 3');
});

test('chance gates firing by Math.random', () => {
  withRandom(0.4, () => {
    const { d, e } = setup();
    const s = node(d, NodeType.SOURCE); const p = node(d, NodeType.POOL);
    const c = conn(d, s, p); c.rate = 1; c.chance = 50;
    steps(e, 1);
    eq(p.resources, 1, '40% roll < 50% -> fires');
  });
  withRandom(0.9, () => {
    const { d, e } = setup();
    const s = node(d, NodeType.SOURCE); const p = node(d, NodeType.POOL);
    const c = conn(d, s, p); c.rate = 1; c.chance = 50;
    steps(e, 1);
    eq(p.resources, 0, '90% roll >= 50% -> blocked');
  });
});

test('condition compares source value to a threshold', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(5);
  const dr = node(d, NodeType.DRAIN);
  const c = conn(d, a, dr); c.rate = 1; c.condEnabled = true; c.condOperator = '>'; c.condValue = 3;
  steps(e, 10);
  eq(a.resources, 3, 'drains only while > 3, settles at 3');
});

test('dice rate uses XdY notation', () => {
  withRandom(0, () => {           // floor(0*sides)+1 = 1 per die
    const { d, e } = setup();
    const s = node(d, NodeType.SOURCE); const p = node(d, NodeType.POOL);
    const c = conn(d, s, p); c.rateMode = RateMode.DICE; c.dice = '3d6';
    steps(e, 1);
    eq(p.resources, 3, '3d6 with min rolls = 3');
  });
});

// ── NEW: triggers ───────────────────────────────────────────────────────────
console.log('\nTriggers');

test('a passive node does not fire on its own', () => {
  const { d, e } = setup();
  const c = node(d, NodeType.CONVERTER); c.setCount(6); c.inputAmount = 2;
  c.activation = ActivationMode.PASSIVE;
  const out = node(d, NodeType.POOL);
  conn(d, c, out).rate = 1;
  steps(e, 3);
  eq(out.resources, 0, 'passive converter stays idle');
});

test('trigger fires a passive node when the source fires', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10);
  const dr = node(d, NodeType.DRAIN);
  conn(d, a, dr).rate = 1;                    // makes A fire each step

  const c = node(d, NodeType.CONVERTER); c.setCount(6); c.inputAmount = 2;
  c.activation = ActivationMode.PASSIVE;
  const out = node(d, NodeType.POOL);
  conn(d, c, out).rate = 1;

  const trig = conn(d, a, c, ConnectionType.STATE); trig.trigger = true;
  steps(e, 1);
  eq(dr.drained, 1, 'A fired into drain');
  eq(out.resources, 3, 'triggered converter ran (6/2 conversions)');
  eq(c.resources, 0, 'converter consumed its input');
});

test('trigger cascade is loop-guarded (no infinite loop)', () => {
  const { d, e } = setup();
  // Two pools that trigger each other; both have resources to keep firing.
  const a = node(d, NodeType.POOL); a.setCount(100);
  const b = node(d, NodeType.POOL); b.setCount(100);
  const sink = node(d, NodeType.DRAIN);
  conn(d, a, sink).rate = 1;
  conn(d, b, sink).rate = 1;
  conn(d, a, b, ConnectionType.STATE).trigger = true;
  conn(d, b, a, ConnectionType.STATE).trigger = true;
  // Should terminate without hanging.
  steps(e, 1);
  assert(true, 'completed without hanging');
});

// ── NEW: activators ─────────────────────────────────────────────────────────
console.log('\nActivators');

test('activator disables target node while condition fails', () => {
  const { d, e } = setup();
  const g = node(d, NodeType.POOL); g.setCount(5);   // gate value
  const a = node(d, NodeType.POOL); a.setCount(10);
  const b = node(d, NodeType.POOL);
  conn(d, a, b).rate = 2;
  const act = conn(d, g, a, ConnectionType.STATE);
  act.activator = true; act.actOperator = '>='; act.actValue = 10;
  steps(e, 1);
  eq(b.resources, 0, 'A disabled while g(5) < 10');
});

test('activator enables target node when condition holds', () => {
  const { d, e } = setup();
  const g = node(d, NodeType.POOL); g.setCount(20);
  const a = node(d, NodeType.POOL); a.setCount(10);
  const b = node(d, NodeType.POOL);
  conn(d, a, b).rate = 2;
  const act = conn(d, g, a, ConnectionType.STATE);
  act.activator = true; act.actOperator = '>='; act.actValue = 10;
  steps(e, 1);
  eq(b.resources, 2, 'A enabled while g(20) >= 10');
});

// ── NEW: weighted gates ─────────────────────────────────────────────────────
console.log('\nWeighted gates');

test('deterministic gate splits proportionally to weights', () => {
  const { d, e } = setup();
  const g = node(d, NodeType.GATE); g.setCount(10); g.gateMode = 'deterministic';
  const p1 = node(d, NodeType.POOL);
  const p2 = node(d, NodeType.POOL);
  conn(d, g, p1).weight = 3;
  conn(d, g, p2).weight = 1;
  steps(e, 1);
  eq(p1.resources, 8, 'weight 3 share (7 + remainder)');
  eq(p2.resources, 2, 'weight 1 share');
  eq(g.resources, 0, 'gate emptied');
});

test('deterministic gate carries its remainder, so a trickle still splits by weight', () => {
  // One unit a step used to round to 0 for every output, and the leftover
  // always went to the first one: the other outputs never got anything.
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const g = node(d, NodeType.GATE); g.gateMode = 'deterministic';
  const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL), c = node(d, NodeType.POOL);
  conn(d, s, g).rate = 1;
  conn(d, g, a).weight = 1; conn(d, g, b).weight = 1;
  steps(e, 21); // a unit takes a step to reach the gate: 20 routed
  eq(`${a.resources},${b.resources}`, '10,10', 'equal weights alternate');
  const { d: d2, e: e2 } = setup();
  const s2 = node(d2, NodeType.SOURCE), g2 = node(d2, NodeType.GATE);
  const x = node(d2, NodeType.POOL), y = node(d2, NodeType.POOL);
  conn(d2, s2, g2).rate = 1;
  conn(d2, g2, x).weight = 1; conn(d2, g2, y).weight = 2;
  steps(e2, 31);
  eq(`${x.resources},${y.resources}`, '10,20', '1:2 delivers exactly 1 in 3');
  void c;
});

test('a delay with two outputs alternates single units instead of starving one', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const dl = node(d, NodeType.DELAY); dl.delay = 1;
  const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
  conn(d, s, dl).rate = 1;
  conn(d, dl, a).rate = 1; conn(d, dl, b).rate = 1;
  steps(e, 30);
  assert(Math.abs(a.resources - b.resources) <= 1 && a.resources + b.resources >= 27, `split evenly (${a.resources}, ${b.resources})`);
});

test('a checkpoint restores the gate remainder, so the run replays the same', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), g = node(d, NodeType.GATE);
  const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
  conn(d, s, g).rate = 1;
  conn(d, g, a).weight = 1; conn(d, g, b).weight = 1;
  steps(e, 3);
  const cp = e.captureState();
  e.doStep(); e.doStep(); e.doStep();
  const first = `${a.resources},${b.resources}`;
  e.restoreState(cp);
  e.doStep(); e.doStep(); e.doStep();
  const A = d.nodes.get(a.id), B = d.nodes.get(b.id);
  eq(`${A.resources},${B.resources}`, first, 'same split after restore');
  e.reset(); e.doStep(); e.doStep();
  eq(`${d.nodes.get(a.id).resources},${d.nodes.get(b.id).resources}`, '1,0', 'reset starts the turn over');
});

test('priority gate fills the highest-weight output first and overflows down', () => {
  const { d, e } = setup();
  const g = node(d, NodeType.GATE); g.setCount(10); g.gateMode = 'priority';
  const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL), c = node(d, NodeType.POOL);
  a.capacity = 4;
  conn(d, g, c).weight = 0;          // off
  conn(d, g, b).weight = 2;
  conn(d, g, a).weight = 3;          // tried first, though wired last
  steps(e, 1);
  eq(`${a.resources},${b.resources},${c.resources}`, '4,6,0', 'a to capacity, the rest to b, none to the off output');
});

test('priority gate follows a weight formula, so a criterion picks the output', () => {
  const { d, e } = setup();
  d.params = { rare: 0 };
  const g = node(d, NodeType.GATE); g.setCount(3); g.gateMode = 'priority';
  const inv = node(d, NodeType.POOL), sell = node(d, NodeType.POOL);
  conn(d, g, inv).weightFormula = 'rare == 1 ? 2 : 0';
  conn(d, g, sell).weight = 1;
  steps(e, 1);
  eq(`${inv.resources},${sell.resources}`, '0,3', 'not rare: sold');
  d.params = { rare: 1 };
  steps(e, 1);
  eq(`${inv.resources},${sell.resources}`, '3,0', 'rare: kept');
});

test('bag gate deals exact shares per cycle in a shuffled order', () => {
  const { d, e } = setup();
  d.seed = 'bag';
  const s = node(d, NodeType.SOURCE);
  const g = node(d, NodeType.GATE); g.gateMode = 'bag';
  const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
  conn(d, s, g).rate = 1;
  conn(d, g, a).weight = 1; conn(d, g, b).weight = 3;
  e.reset();
  const order = [];
  for (let i = 0; i < 41; i++) {
    const before = a.resources;
    e.doStep();
    if (i > 0) order.push(a.resources > before ? 'a' : 'b');
  }
  for (let k = 0; k < 40; k += 4) eq(order.slice(k, k + 4).filter(x => x === 'a').length, 1, `one a in units ${k + 1}..${k + 4}`);
  assert(new Set([0, 4, 8, 12, 16, 20, 24, 28, 32, 36].map(k => order.slice(k, k + 4).indexOf('a'))).size > 1, 'the a moves around within cycles');
});

test('least-filled and bag gates handle a huge stock in bulk, not one unit at a time', () => {
  // A shared link can hold any amount; a per-unit loop over 1e12 froze the tab.
  for (const mode of ['least', 'bag']) {
    const { d, e } = setup();
    d.seed = 'huge';
    const g = node(d, NodeType.GATE); g.setCount(1e12); g.gateMode = mode;
    const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
    a.setCount(mode === 'least' ? 1000 : 0);
    conn(d, g, a).weight = 1; conn(d, g, b).weight = 3;
    const t0 = Date.now();
    steps(e, 1);
    assert(Date.now() - t0 < 1000, `${mode}: one step in under a second (${Date.now() - t0} ms)`);
    if (mode === 'least') eq(`${a.resources},${b.resources}`, '500000000500,500000000500', 'least: levelled');
    else eq(`${a.resources},${b.resources}`, '250000000000,750000000000', 'bag: whole cycles at 1:3');
  }
});

test('least-filled gate still routes when a target value is not a number', () => {
  // A NaN level never equals the minimum, so the group came out empty and the
  // loop spun forever without moving anything.
  const { d, e } = setup();
  const g = node(d, NodeType.GATE); g.setCount(10); g.gateMode = 'least';
  const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
  conn(d, g, a).weight = 1; conn(d, g, b).weight = 1;
  e.reset();
  const real = e._stateValueOf.bind(e);
  e._stateValueOf = n => (n.id === a.id ? NaN : n.id === b.id ? Infinity : real(n));
  e.doStep();
  eq(a.resources + b.resources, 10, 'every unit routed');
});

test('a deterministic gate or delay holding a huge stock finishes its step', () => {
  // Float rounding left a remainder above 2^53, where rem-- does nothing, so the
  // payout loop never ended.
  for (const kind of [NodeType.GATE, NodeType.DELAY]) {
    const { d, e } = setup();
    const g = node(d, kind); g.setCount(1e25);
    if (kind === NodeType.DELAY) g.delay = 1;
    for (const w of [0.1, 0.2, 0.3]) { const c = conn(d, g, node(d, NodeType.POOL)); c.weight = w; c.rate = w; }
    e.reset();
    const t = Date.now();
    e.doStep(); e.doStep();
    assert(Date.now() - t < 2000, `${kind} step took ${Date.now() - t} ms`);
  }
});

test('gate weights near the float limit split instead of turning stock into NaN', () => {
  for (const mode of ['deterministic', 'probabilistic']) {
    const { d, e } = setup();
    d.seed = 'big';
    const g = node(d, NodeType.GATE); g.setCount(1000); g.gateMode = mode;
    const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
    conn(d, g, a).weight = 1e308; conn(d, g, b).weight = 1e308;
    e.reset(); e.doStep();
    eq(a.resources + b.resources, 1000, `${mode}: every unit routed`);
    assert(a.resources > 300 && b.resources > 300, `${mode}: split ${a.resources}/${b.resources}`);
  }
});

test('a queue with a huge server count finishes its step', () => {
  const { d, e } = setup();
  const q = node(d, NodeType.QUEUE); q.servers = 1e9; q.setCount(1e12);
  conn(d, q, node(d, NodeType.POOL));
  e.reset();
  const t = Date.now();
  e.doStep();
  assert(Date.now() - t < 2000, `step took ${Date.now() - t} ms`);
});

test('a random gate never sends more than a fractional stock holds', () => {
  const { d, e } = setup();
  d.seed = 'frac';
  const g = node(d, NodeType.GATE); g.setCount(2.5); g.gateMode = 'probabilistic';
  const a = node(d, NodeType.POOL);
  conn(d, g, a);
  e.reset(); e.doStep();
  eq(a.resources, 2, 'two whole units moved');
  eq(g.resources, 0.5, 'the half unit stays');
});

test('a fractional connection interval rounds like every other interval', () => {
  for (const [interval, fires] of [[1.5, 15], [2.5, 10]]) {
    const { d, e } = setup();
    const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
    const c = conn(d, s, p); c.rate = 1; c.interval = interval;
    steps(e, 30);
    eq(p.resources, fires, `interval ${interval}`);
  }
});

test('a bag gate deals fractional weights in their exact ratio', () => {
  for (const [wa, wb, want] of [[0.25, 0.75, 2000], [0.4, 0.4, 4000], [1.5, 2.5, 3000]]) {
    const { d, e } = setup();
    d.seed = 'fracbag';
    const g = node(d, NodeType.GATE); g.setCount(8000); g.gateMode = 'bag';
    const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
    conn(d, g, a).weight = wa; conn(d, g, b).weight = wb;
    e.reset(); e.doStep();
    eq(a.resources, want, `${wa}:${wb} first output`);
    eq(a.resources + b.resources, 8000, `${wa}:${wb} all routed`);
  }
});

test('a bag gate stops dealing to an output switched off mid-cycle', () => {
  const { d, e } = setup();
  d.seed = 'bagoff';
  const s = node(d, NodeType.SOURCE);
  const g = node(d, NodeType.GATE); g.gateMode = 'bag';
  const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
  conn(d, s, g).rate = 1;
  const ca = conn(d, g, a); ca.weight = 10; conn(d, g, b).weight = 1;
  steps(e, 3);
  ca.weight = 0;
  const before = a.resources;
  for (let i = 0; i < 10; i++) e.doStep();
  eq(a.resources, before, 'weight 0 means off at once');
});

test('a pool short of stock takes turns with its leftover unit', () => {
  // The round-robin restarted at the first output every step, so a pool fed one
  // unit a step with two rate-1 outputs sent all of it to the first.
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
  const a = node(d, NodeType.DRAIN), b = node(d, NodeType.DRAIN);
  conn(d, s, p).rate = 1; conn(d, p, a).rate = 1; conn(d, p, b).rate = 1;
  steps(e, 100);
  assert(Math.abs(a.drained - b.drained) <= 1, `A ${a.drained} B ${b.drained}`);
});

test('pools pushing into a full target take turns with its room', () => {
  const { d, e } = setup();
  const s1 = node(d, NodeType.SOURCE), s2 = node(d, NodeType.SOURCE);
  const p1 = node(d, NodeType.POOL), p2 = node(d, NodeType.POOL);
  const t = node(d, NodeType.POOL); t.capacity = 1;
  conn(d, s1, p1).rate = 1; conn(d, s2, p2).rate = 1;
  conn(d, p1, t).rate = 1; conn(d, p2, t).rate = 1;
  conn(d, t, node(d, NodeType.DRAIN)).rate = 1;
  steps(e, 100);
  assert(Math.abs(p1.resources - p2.resources) <= 1, `backlogs P1 ${p1.resources} P2 ${p2.resources}`);
});

test('delays releasing into one full target take turns with its room', () => {
  // Delays released in storage order, so the first one always got the room.
  const { d, e } = setup();
  const s1 = node(d, NodeType.SOURCE), s2 = node(d, NodeType.SOURCE);
  const d1 = node(d, NodeType.DELAY), d2 = node(d, NodeType.DELAY);
  const t = node(d, NodeType.POOL); t.capacity = 1;
  conn(d, s1, d1).rate = 1; conn(d, s2, d2).rate = 1;
  conn(d, d1, t).rate = 1; conn(d, d2, t).rate = 1;
  conn(d, t, node(d, NodeType.DRAIN)).rate = 1;
  steps(e, 100);
  assert(Math.abs(d1.resources - d2.resources) <= 2, `backlogs D1 ${d1.resources} D2 ${d2.resources}`);
});

test('sharing room among delays draws no extra random numbers', () => {
  // The pre-pass evaluates release rates; a random rate must not be drawn twice.
  const run = skip => {
    const d = new Diagram(); d.seed = 'delay-rng';
    const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
    for (let k = 0; k < 2; k++) {
      const dl = node(d, NodeType.DELAY);
      conn(d, s, dl).rate = 3;
      const c = conn(d, dl, p); c.rateMode = RateMode.FORMULA; c.formula = 'randomInt(1,5)';
      conn(d, dl, node(d, NodeType.POOL)).rate = 1;
    }
    const e = new SimEngine(d);
    if (skip) e._delayBudgets = () => ({ budget: new Map(), rates: new Map() });
    e.reset(); for (let i = 0; i < 30; i++) e.doStep();
    SimRandom.seed(null);
    return [...d.nodes.values()].map(n => n.resources).join(',');
  };
  eq(run(false), run(true), 'same trace with and without the pre-pass');
});

test('traders paying from one short pool take turns', () => {
  // Traders paid during the fire phase, so the first one stored always traded.
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), a = node(d, NodeType.POOL);
  conn(d, s, a).rate = 1;
  const ts = [0, 1].map(() => {
    const t = node(d, NodeType.TRADER), b = node(d, NodeType.POOL); b.setCount(1000);
    conn(d, a, t).rate = 1; conn(d, t, b).rate = 0;
    return t;
  });
  steps(e, 100);
  assert(ts[0].trades > 0 && Math.abs(ts[0].trades - ts[1].trades) <= 1, `T1 ${ts[0].trades} T2 ${ts[1].trades}`);
});

for (const type of ['GATE', 'CONVERTER']) {
  test(`${type.toLowerCase()}s feeding one full target take turns with its room`, () => {
    // Gates and converters claim room as they fire, so the first one stored got it all.
    const { d, e } = setup();
    const t = node(d, NodeType.POOL); t.capacity = 1;
    const ns = [0, 1].map(() => {
      const s = node(d, NodeType.SOURCE), n = node(d, NodeType[type]);
      conn(d, s, n).rate = 1; conn(d, n, t).rate = 1;
      return n;
    });
    conn(d, t, node(d, NodeType.DRAIN)).rate = 1;
    steps(e, 100);
    const [a, b] = ns.map(n => n.resources);
    assert(Math.abs(a - b) <= 2, `backlogs ${a} ${b}`);
  });
}

test('a queue with several outputs takes turns releasing to them', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), q = node(d, NodeType.QUEUE);
  const a = node(d, NodeType.DRAIN), b = node(d, NodeType.DRAIN);
  conn(d, s, q).rate = 1; conn(d, q, a).rate = 1; conn(d, q, b).rate = 1;
  steps(e, 100);
  assert(a.drained > 0 && Math.abs(a.drained - b.drained) <= 1, `A ${a.drained} B ${b.drained}`);
});

test('a checkpoint restores whose turn the leftover unit is', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
  const a = node(d, NodeType.DRAIN), b = node(d, NodeType.DRAIN);
  conn(d, s, p).rate = 1; conn(d, p, a).rate = 1; conn(d, p, b).rate = 1;
  steps(e, 3);
  const cp = e.captureState();
  const run = () => { for (let i = 0; i < 5; i++) e.doStep(); return `${a.drained},${b.drained}`; };
  const first = run();
  e.restoreState(cp);
  eq(run(), first, 'same turns after restore');
});

test('a checkpoint restores a bag gate mid-cycle, and reset refills it', () => {
  const { d, e } = setup();
  d.seed = 'bag2';
  const s = node(d, NodeType.SOURCE);
  const g = node(d, NodeType.GATE); g.gateMode = 'bag';
  const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
  conn(d, s, g).rate = 1;
  conn(d, g, a).weight = 1; conn(d, g, b).weight = 4;
  steps(e, 3);
  const cp = e.captureState();
  const run = () => { const out = []; for (let i = 0; i < 7; i++) { e.doStep(); out.push(d.nodes.get(a.id).resources); } return out.join(','); };
  const first = run();
  e.restoreState(cp);
  eq(run(), first, 'same draws after restore');
  e.reset();
  eq(e._gateBags.size, 0, 'reset empties the bags');
});

test('least-filled gate sends each unit to the emptiest target', () => {
  const { d, e } = setup();
  const g = node(d, NodeType.GATE); g.setCount(7); g.gateMode = 'least';
  const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL), c = node(d, NodeType.POOL), off = node(d, NodeType.POOL);
  a.setCount(5);
  conn(d, g, a).weight = 1; conn(d, g, b).weight = 1; conn(d, g, c).weight = 1; conn(d, g, off).weight = 0;
  steps(e, 1);
  eq(`${a.resources},${b.resources},${c.resources},${off.resources}`, '5,4,3,0', 'b and c level up; ties go in wiring order; weight 0 is off');
});

test('deterministic gate remainder never lands on a zero-weight output', () => {
  const { d, e } = setup();
  const g = node(d, NodeType.GATE); g.setCount(4); g.gateMode = 'deterministic';
  const p0 = node(d, NodeType.POOL);
  const p1 = node(d, NodeType.POOL);
  const p2 = node(d, NodeType.POOL);
  conn(d, g, p0).weight = 0;
  conn(d, g, p1).weight = 2;
  conn(d, g, p2).weight = 3;
  steps(e, 1);
  eq(p0.resources, 0, 'zero-weight output routes nothing');
  eq(p1.resources + p2.resources, 4, 'all units routed to the weighted outputs');
  eq(g.resources, 0, 'gate emptied');
});

test('probabilistic gate never routes to a zero-weight output', () => {
  withRandom(0.5, () => {
    const { d, e } = setup();
    const g = node(d, NodeType.GATE); g.setCount(10); g.gateMode = 'probabilistic';
    const p1 = node(d, NodeType.POOL);
    const p2 = node(d, NodeType.POOL);
    conn(d, g, p1).weight = 1;
    conn(d, g, p2).weight = 0;
    steps(e, 1);
    eq(p1.resources, 10, 'all units to weight-1 output');
    eq(p2.resources, 0, 'zero-weight output gets nothing');
  });
});

test('a probabilistic gate routes a huge stock promptly and by weight', () => {
  const n = 3e7;
  const { d, e } = setup();
  d.seed = 'gate'; // reset() reseeds from the diagram
  const g = node(d, NodeType.GATE); g.setCount(n); g.gateMode = 'probabilistic';
  const p1 = node(d, NodeType.POOL), p2 = node(d, NodeType.POOL);
  conn(d, g, p1).weight = 1;
  conn(d, g, p2).weight = 3;
  const t0 = Date.now();
  steps(e, 1);
  assert(Date.now() - t0 < 1000, `routes promptly (${Date.now() - t0}ms)`);
  eq(p1.resources + p2.resources, n, 'no units created or lost');
  eq(g.resources, 0, 'the gate is emptied');
  assert(Math.abs(p1.resources / n - 0.25) < 0.001, `split follows the weights (${p1.resources / n})`);
});

test('a huge probabilistic split respects capacity and keeps colors', () => {
  const n = 3e7;
  const { d, e } = setup();
  d.seed = 'gate'; // reset() reseeds from the diagram
  const g = node(d, NodeType.GATE); g.setCount(n, '#ff0000'); g.gateMode = 'probabilistic';
  const p1 = node(d, NodeType.POOL), p2 = node(d, NodeType.POOL);
  p1.capacity = 100;
  conn(d, g, p1).weight = 1;
  conn(d, g, p2).weight = 1;
  steps(e, 1);
  eq(p1.resources, 100, 'the full output stops at capacity');
  eq(p2.resources, n - 100, 'the overflow goes to the output with room');
  eq(p2.colorMap['#ff0000'], n - 100, 'units keep their color');
});

test('a probabilistic gate holds an infinite stock instead of hanging', () => {
  const { d } = setup();
  node(d, NodeType.GATE).gateMode = 'probabilistic';
  const p = node(d, NodeType.POOL);
  conn(d, [...d.nodes.values()][0], p);
  // JSON.parse turns 1e999 into Infinity, so a diagram file can carry this.
  const j = JSON.parse(JSON.stringify(d.toJSON()));
  Object.assign(j.nodes[0], JSON.parse('{"resources":1e999,"colorMap":{"#ff0000":1e999}}'));
  const d2 = new Diagram();
  d2.loadJSON(j);
  const e2 = new SimEngine(d2);
  e2.reset();
  e2.doStep();
  eq(d2.nodes.get(p.id).resources, 0, 'nothing is routed');
});

test('a huge probabilistic split handles a tiny weight on either side', () => {
  for (const tinyFirst of [true, false]) {
    const n = 3e7;
    const { d, e } = setup();
    d.seed = 'gate';
    const g = node(d, NodeType.GATE); g.setCount(n); g.gateMode = 'probabilistic';
    const p1 = node(d, NodeType.POOL), p2 = node(d, NodeType.POOL);
    conn(d, g, p1).weight = tinyFirst ? 2e-7 : 1;
    conn(d, g, p2).weight = tinyFirst ? 1 : 2e-7;
    steps(e, 1);
    const tiny =tinyFirst ? p1.resources : p2.resources;
    // Expected share is 6 units, so 40 is far out in the tail.
    assert(tiny >= 0 && tiny < 40, `tiny output gets a few units (got ${tiny})`);
    eq(p1.resources + p2.resources, n, 'no units created or lost');
  }
});

test('legacy "random" gate mode still works (alias of probabilistic)', () => {
  withRandom(0.5, () => {
    const { d, e } = setup();
    const g = node(d, NodeType.GATE); g.setCount(4); g.gateMode = 'random';
    const p1 = node(d, NodeType.POOL);
    conn(d, g, p1).weight = 1;
    steps(e, 1);
    eq(p1.resources, 4, 'all routed to the only output');
  });
});

test('formula gate weight drives the deterministic split from a variable', () => {
  const { d, e } = setup();
  d.params = { hard: 3 };
  const g = node(d, NodeType.GATE); g.setCount(8); g.gateMode = 'deterministic';
  const easy = node(d, NodeType.POOL);
  const hard = node(d, NodeType.POOL);
  conn(d, g, easy).weight = 1;             // fixed share
  conn(d, g, hard).weightFormula = 'hard'; // formula share (evaluates to 3)
  steps(e, 1);
  eq(easy.resources, 2, 'fixed weight 1 → 1/4 of 8');
  eq(hard.resources, 6, 'formula weight 3 → 3/4 of 8');
  eq(g.resources, 0, 'gate emptied');
});

test('a formula gate weight of 0 routes nothing (probabilistic)', () => {
  withRandom(0.5, () => {
    const { d, e } = setup();
    d.params = { off: 0 };
    const g = node(d, NodeType.GATE); g.setCount(10); g.gateMode = 'probabilistic';
    const p1 = node(d, NodeType.POOL);
    const p2 = node(d, NodeType.POOL);
    conn(d, g, p1).weight = 1;
    conn(d, g, p2).weightFormula = 'off'; // 0 → never chosen
    steps(e, 1);
    eq(p1.resources, 10, 'all units to the live output');
    eq(p2.resources, 0, 'formula-zero output gets nothing');
  });
});

test('weightFormula round-trips through JSON', () => {
  const { d } = setup();
  const g = node(d, NodeType.GATE);
  const p = node(d, NodeType.POOL);
  conn(d, g, p).weightFormula = 'gold * 0.1';
  const json = JSON.parse(JSON.stringify(d.toJSON()));
  const d2 = new Diagram(); d2.loadJSON(json);
  const c2 = [...d2.connections.values()][0];
  eq(c2.weightFormula, 'gold * 0.1', 'weightFormula preserved');
});

// ── NEW: end conditions ─────────────────────────────────────────────────────
console.log('\nEnd conditions');

test('end condition halts the simulation when met', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 5;
  p.endEnabled = true; p.endOperator = '>='; p.endValue = 12;
  e.reset();
  e.doStep(); assert(!e.ended, 'not ended at 5');
  e.doStep(); assert(!e.ended, 'not ended at 10');
  e.doStep();
  assert(e.ended, 'ended at 15');
  eq(e.ended.nodeId, p.id, 'correct node');
  eq(e.ended.step, 3, 'ended on step 3');
  assert(!e.running, 'engine stopped');
});

test('end condition fires onEnd callback once', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 100;
  p.endEnabled = true; p.endOperator = '>='; p.endValue = 50;
  let calls = 0;
  e.onEnd = () => calls++;
  e.reset();
  e.doStep();             // 100 >= 50 -> end
  e.doStep();             // already ended -> no second callback
  eq(calls, 1, 'onEnd called exactly once');
});

// ── Serialization round-trip ────────────────────────────────────────────────
console.log('\nSerialization');

test('loadJSON replaces unknown comparison operators with defaults (#43)', () => {
  const { d } = setup();
  const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
  conn(d, a, b);
  const json = JSON.parse(JSON.stringify(d.toJSON()));
  json.nodes[0].endOperator = '=>';
  json.nodes[1].endOperator = '';
  json.connections[0].condOperator = 'gt';
  json.connections[0].actOperator = null;
  const d2 = new Diagram(); d2.loadJSON(json);
  const [n1, n2] = [...d2.nodes.values()];
  const c2 = [...d2.connections.values()][0];
  eq(n1.endOperator, '>=', 'typo endOperator reset');
  eq(n2.endOperator, '>=', 'empty endOperator reset');
  eq(c2.condOperator, '>', 'unknown condOperator reset');
  eq(c2.actOperator, '>=', 'null actOperator reset');
  json.connections[0].condOperator = 'between';
  const d3 = new Diagram(); d3.loadJSON(json);
  eq([...d3.connections.values()][0].condOperator, 'between', 'valid operator kept');
});

test('_evalCond fails closed on an unknown operator (#43)', () => {
  const { e } = setup();
  const warn = console.warn; let warned = 0; console.warn = () => { warned++; };
  try {
    eq(e._evalCond(5, 'bogus', 1), false, 'unknown operator is false');
    eq(warned, 1, 'unknown operator warns');
  } finally { console.warn = warn; }
  eq(e._evalCond(5, '>', 1), true, 'known operator still works');
});

test('toJSON/loadJSON preserves new fields', () => {
  const { d } = setup();
  const a = node(d, NodeType.POOL); a.setCount(7);
  a.endEnabled = true; a.endOperator = '<'; a.endValue = 3;
  const b = node(d, NodeType.POOL);
  const c = conn(d, a, b);
  c.weight = 4;
  const tr = conn(d, a, b, ConnectionType.STATE); tr.trigger = true;
  const ac = conn(d, a, b, ConnectionType.STATE); ac.activator = true; ac.actOperator = '<='; ac.actValue = 9;

  const json = JSON.parse(JSON.stringify(d.toJSON()));
  const d2 = new Diagram();
  d2.loadJSON(json);

  const a2 = [...d2.nodes.values()].find(n => n.endEnabled);
  assert(a2, 'end node survived');
  eq(a2.endOperator, '<', 'endOperator preserved');
  eq(a2.endValue, 3, 'endValue preserved');

  const conns = [...d2.connections.values()];
  assert(conns.find(x => x.weight === 4), 'weight preserved');
  assert(conns.find(x => x.trigger === true), 'trigger preserved');
  const av = conns.find(x => x.activator === true);
  assert(av, 'activator preserved');
  eq(av.actOperator, '<=', 'actOperator preserved');
  eq(av.actValue, 9, 'actValue preserved');
});

test('delay in-flight resources survive a JSON round-trip and still release', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(2);
  const dl = node(d, NodeType.DELAY); dl.delay = 3;
  const b = node(d, NodeType.POOL);
  conn(d, a, dl).rate = 2;
  conn(d, dl, b).rate = 2;
  e.reset();
  e.doStep(); // the 2 units are now in flight inside the delay
  eq(d.nodes.get(dl.id).resources, 2, 'delay holds the units');

  // Saving keeps the node's counts but not its _queue; reset() must rebuild
  // the in-flight batch or the units would sit in the node forever.
  const d2 = new Diagram();
  d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  const e2 = new SimEngine(d2);
  e2.reset();
  for (let i = 0; i < 10; i++) e2.doStep();
  eq(d2.nodes.get(b.id).resources, 2, 'units arrive downstream after the round-trip');
  eq(d2.nodes.get(dl.id).resources, 0, 'delay drained');
});

// ── P1: finite source / queue / modifiers ──────────────────────────────────
console.log('\nFinite source');

test('a limited source emits its stock then runs dry', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.limited = true; s.setCount(10, s.resourceColor);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 3;
  steps(e, 10);
  eq(p.resources, 10, 'pool received exactly the stock');
  eq(s.resources, 0, 'source ran dry');
  eq(s.produced, 10, 'produced equals the emitted stock');
});

test('a mid-run save keeps the authored colour mix when the total is unchanged', () => {
  // The amount and the colour mix drift independently. Gating the map write on
  // the amount meant a balanced loop (income and spend at matching rates) never
  // recorded either, so the reload rebased the authored mix to whatever was in
  // transit and any colour filter keyed on the authored colour drew from less
  // than the model says it holds.
  const ORANGE = '#ffa726', GREEN = '#4caf50';
  const d = new Diagram();
  const gold = new MNode(NodeType.POOL, 200, 100); gold.label = 'Gold'; gold.setCount(20, ORANGE);
  const mine = new MNode(NodeType.SOURCE, 0, 100); mine.label = 'Mine'; mine.resourceColor = GREEN;
  const spend = new MNode(NodeType.DRAIN, 400, 100); spend.label = 'Spend';
  d.addNode(gold); d.addNode(mine); d.addNode(spend);
  d.addConnection(new MConnection(mine.id, gold.id, ConnectionType.RESOURCE));
  d.addConnection(new MConnection(gold.id, spend.id, ConnectionType.RESOURCE));

  const e = new SimEngine(d); e.reset();
  for (let i = 0; i < 6; i++) e.doStep();
  eq(gold.resources, 20, 'the balanced loop leaves the total untouched');
  assert(gold.colorMap[GREEN] > 0, 'but the mix has drifted');

  const back = new Diagram(); back.loadJSON(d.toJSON());
  const g2 = [...back.nodes.values()].find(n => n.label === 'Gold');
  const e2 = new SimEngine(back); e2.reset();
  eq(g2.colorMap[ORANGE], 20, 'reset after reload restores the authored colour');
  eq(g2.colorMap[GREEN], undefined, 'and holds none of what was in transit');
});

test('an at-rest diagram still writes no baseline fields', () => {
  // The point of the guard: files that never ran stay byte-identical.
  const d = new Diagram();
  const p = new MNode(NodeType.POOL, 0, 0); p.label = 'Gold'; p.setCount(20, '#ffa726');
  const s = new MNode(NodeType.SOURCE, 100, 0); s.label = 'Mine';
  d.addNode(p); d.addNode(s);
  d.addConnection(new MConnection(s.id, p.id, ConnectionType.RESOURCE));
  const before = JSON.stringify(d.toJSON());
  assert(!/initial(Resources|ColorMap)/.test(before), 'no baseline fields at rest');
  const e = new SimEngine(d); e.reset();
  eq(JSON.stringify(d.toJSON()), before, 'reset() alone changes nothing on disk');
});

test('a formula cannot execute arbitrary JavaScript', () => {
  // evalFormula used to fall through to `new Function(expr)` whenever math.js
  // could not parse the expression, and validateFormula reported such a payload
  // as valid so nothing warned. A diagram is untrusted input: it arrives as a
  // shared #d= link, a downloaded .json or .econ, a library component or a
  // cli.js argument, and reset() evaluates register formulas on load. Opening a
  // link therefore ran the author's JavaScript.
  delete globalThis.__FORMULA_SIDE_EFFECT;
  const payloads = [
    "(function(){ globalThis.__FORMULA_SIDE_EFFECT = 1; return 7 })()",
    "(() => { globalThis.__FORMULA_SIDE_EFFECT = 1; return 7 })()",
    "[].constructor.constructor('globalThis.__FORMULA_SIDE_EFFECT = 1')()",
    "this.constructor.constructor('globalThis.__FORMULA_SIDE_EFFECT = 1')()",
  ];
  for (const p of payloads) {
    eq(evalFormula(p, {}), 0, `payload evaluates to 0: ${p.slice(0, 40)}`);
    eq(validateFormula(p), false, `payload is reported invalid: ${p.slice(0, 40)}`);
  }
  eq(globalThis.__FORMULA_SIDE_EFFECT, undefined, 'no payload had any side effect');
});

test('a formula cannot exhaust memory, hang, or change the shared math.js', () => {
  // Without the guard these crash or hang the tab that opens a shared link. Check
  // validateFormula first so a regression fails here instead of killing the run.
  const payloads = [
    'zeros(20000,20000)', 'ones(20000,20000)', 'identity(30000)', 'range(0,1e10)',
    '1:1e10', 'sum(1:1e9)', 'map(1:1e8, sin)', 'combinations(2e9,1e9)',
    'f(x)=x>0?f(x-1)+f(x-1):0; f(40)',
    // Reaching a blocked function through an alias or an allowed name. Assignment
    // goes with it: a multi-statement formula only ever evaluated to 0 anyway.
    'a = 2; a * 3', 'g=zeros; g(20000,20000)', 'max=zeros; max(20000,20000)',
    'Math=zeros; Math(20000,20000)', 'Math.round=zeros; Math.round(20000,20000)',
    'o={f:zeros}; o.f(20000,20000)', '[zeros][1](20000,20000)',
    // Reaching into the math.js instance every formula shares.
    'createUnit("leakunit")', 'import({leak:1})', 'evaluate("1")', 'parse("1")',
  ];
  for (const p of payloads) {
    eq(validateFormula(p), false, `reported invalid: ${p}`);
    eq(evalFormula(p, {}), 0, `evaluates to 0: ${p}`);
  }
  let leaked = true;
  try { math.evaluate('1 leakunit'); } catch { leaked = false; }
  eq(leaked, false, 'a formula cannot register a unit');
});

test('the formula language keeps its numeric functions', () => {
  const cases = [
    ['round(2.6)', 3], ['floor(2.6)', 2], ['ceil(2.1)', 3], ['abs(-4)', 4], ['sqrt(16)', 4],
    ['pow(2,3)', 8], ['mod(7,3)', 1], ['min(1,2)', 1], ['max(1,2)', 2], ['log(1)', 0],
    ['log10(100)', 2], ['exp(0)', 1], ['sin(0)', 0], ['cos(0)', 1], ['sign(-2)', -1],
    ['sum(1,2,3)', 6], ['mean(2,4)', 3], ['hypot(3,4)', 5], ['pickRandom([5])', 5],
    ['randomInt(3,4)', 3], ['Math.sqrt(16)', 4], ['pi > 3 ? 1 : 0', 1],
  ];
  for (const [expr, want] of cases) {
    eq(validateFormula(expr), true, `valid: ${expr}`);
    eq(evalFormula(expr, {}), want, expr);
  }
});

test('formulas written in the older JS syntax still evaluate', () => {
  // Removing the legacy evaluator must not silently break saved diagrams, so
  // the Math object and the JS spellings of the operators are handled by the
  // math.js path instead.
  SimRandom.seed('legacy');
  const vars = { gold: 9, a: 1, b: 2 };
  const cases = [
    ['Math.round(2.6)', 3], ['Math.floor(gold/3)', 3], ['Math.max(1, gold-2)', 7],
    ['Math.min(a,b)', 1], ['Math.abs(0-4)', 4], ['Math.pow(2,3)', 8],
    ['gold > 5 ? 2 : 1', 2], ['a && b', 1], ['!a', 0], ['2**3', 8],
    ['gold % 4', 1], ['round(gold/2)', 5], ['a === 1', 1], ['a !== 1', 0],
  ];
  for (const [expr, want] of cases) {
    eq(evalFormula(expr, vars), want, `legacy syntax still works: ${expr}`);
    eq(validateFormula(expr), true, `and validates: ${expr}`);
  }
  // Math.random() must still draw from the seeded stream.
  SimRandom.seed('s1');
  const first = [0, 0, 0].map(() => evalFormula('Math.random()*1000', {}));
  SimRandom.seed('s1');
  const again = [0, 0, 0].map(() => evalFormula('Math.random()*1000', {}));
  SimRandom.seed(null);
  eq(JSON.stringify(first), JSON.stringify(again), 'Math.random stays reproducible under a seed');
});

test('a diagram name cannot break out of the generated module header comment', () => {
  // meta.name is interpolated into a /* */ banner. A name containing the
  // comment terminator ended it early and everything after became top-level
  // code in the emitted module, running on require().
  delete globalThis.__CODEGEN_SIDE_EFFECT;
  const { d } = setup();
  const p = node(d, NodeType.POOL); p.label = 'Gold';
  const json = d.toJSON();
  json.meta = { ...(json.meta || {}), name: 'Evil */ ; globalThis.__CODEGEN_SIDE_EFFECT = 1; /*' };
  const Economy = buildTestModule(json);
  eq(globalThis.__CODEGEN_SIDE_EFFECT, undefined, 'nothing escaped the banner');
  assert(typeof Economy.createEconomy === 'function', 'the module still loads and works');
});

test('a trader cannot hand resources to another trader either', () => {
  // _acceptable already refuses a trader as a flow target ("a trader never
  // holds resources"), but the trader's own canAccept rejected only sources and
  // registers. A trader used as another trader's partner therefore took the
  // payment and kept it forever, invisibly: its canvas number, chart value and
  // history entry all report the trade count, so the units simply left the
  // economy and a mid-run save wrote them into the file as a hidden holding.
  const d = new Diagram();
  const gold = new MNode(NodeType.POOL, 0, 0); gold.label = 'Gold'; gold.setCount(100);
  const mkt = new MNode(NodeType.TRADER, 200, 0); mkt.label = 'Market';
  const broker = new MNode(NodeType.TRADER, 400, 0); broker.label = 'Broker';
  d.addNode(gold); d.addNode(mkt); d.addNode(broker);
  const cin = new MConnection(gold.id, mkt.id, ConnectionType.RESOURCE); cin.rate = 2;
  const cout = new MConnection(mkt.id, broker.id, ConnectionType.RESOURCE); cout.rate = 0;
  d.addConnection(cin); d.addConnection(cout);

  const e = new SimEngine(d); e.reset();
  for (let i = 0; i < 10; i++) e.doStep();
  eq(gold.resources, 100, 'nothing leaves the pool for a trader partner');
  eq(broker.resources, 0, 'and nothing is stashed on the partner trader');
  eq(mkt.trades || 0, 0, 'the trade never happens');
});

test('a gate whose output weights are all zero routes nothing, in every mode', () => {
  // A weight of 0 is off: the panel says so and shows 0%. Deterministic split
  // ran through a shared splitter whose zero-total fallback spread evenly
  // (right for a delay releasing a matured batch, the opposite of what a gate's
  // weights mean), so Split emptied the gate while Random and All held it.
  for (const mode of ['split', 'random', 'all', 'priority', 'bag', 'least']) {
    const d = new Diagram();
    const g = new MNode(NodeType.GATE, 0, 0); g.label = 'G'; g.setCount(30); g.gateMode = mode;
    const p1 = new MNode(NodeType.POOL, 200, -50); p1.label = 'P1';
    const p2 = new MNode(NodeType.POOL, 200, 50); p2.label = 'P2';
    d.addNode(g); d.addNode(p1); d.addNode(p2);
    for (const p of [p1, p2]) {
      const c = new MConnection(g.id, p.id, ConnectionType.RESOURCE); c.weight = 0;
      d.addConnection(c);
    }
    const e = new SimEngine(d); e.reset();
    for (let i = 0; i < 5; i++) e.doStep();
    eq(g.resources, 30, `${mode}: the gate holds everything`);
    eq(p1.resources + p2.resources, 0, `${mode}: no output receives anything`);
  }
  // A positive weight still routes, so the guard has not turned gates off.
  const d = new Diagram();
  const g = new MNode(NodeType.GATE, 0, 0); g.setCount(30); g.gateMode = 'split';
  const p1 = new MNode(NodeType.POOL, 200, -50);
  const p2 = new MNode(NodeType.POOL, 200, 50);
  d.addNode(g); d.addNode(p1); d.addNode(p2);
  const a = new MConnection(g.id, p1.id, ConnectionType.RESOURCE); a.weight = 2;
  const b = new MConnection(g.id, p2.id, ConnectionType.RESOURCE); b.weight = 0;
  d.addConnection(a); d.addConnection(b);
  const e = new SimEngine(d); e.reset(); e.doStep();
  eq(p1.resources, 30, 'the weighted output still takes everything');
  eq(p2.resources, 0, 'and the zero-weight output stays off');
});

test('firing an interactive node before the first tick does not rewrite the baseline', () => {
  // run() captures the baseline at step 0 and the first doStep() captured it
  // again, so a click landing in the gap between them was recorded as the
  // diagram's authored starting amount and Reset could never undo it.
  const d = new Diagram();
  const gold = new MNode(NodeType.POOL, 0, 0); gold.label = 'Gold'; gold.setCount(100);
  gold.activation = ActivationMode.INTERACTIVE;
  const buy = new MNode(NodeType.DRAIN, 200, 0); buy.label = 'Buy';
  d.addNode(gold); d.addNode(buy);
  const c = new MConnection(gold.id, buy.id, ConnectionType.RESOURCE); c.rate = 10;
  d.addConnection(c);

  const e = new SimEngine(d); e.reset();
  e.saveInitial();          // what run() does at step 0
  e.fireInteractive(gold.id);
  eq(gold.resources, 90, 'the click spends from the pool');
  e.doStep();
  e.reset();
  eq(gold.resources, 100, 'Reset returns to the authored starting amount');

  // Same through the Step button, which bootstraps inside doStep itself.
  const e2 = new SimEngine(d); e2.reset();
  e2.fireInteractive(gold.id);
  e2.doStep();
  e2.reset();
  eq(gold.resources, 100, 'and when the click precedes the very first Step');
});

test('a trader cannot pay out of a delay or a queue', () => {
  // Their contents are mirrored by an internal queue that releases on its own
  // schedule. takeResources would draw the count down and leave that queue
  // intact, handing the same units to the partner and releasing them again:
  // resources created from nothing, every step.
  const qlen = (n) => (n._queue ? n._queue.reduce((s, b) => s + b.amount, 0) : 0)
    + (n._fifo ? n._fifo.reduce((s, b) => s + b.amount, 0) : 0);

  for (const partnerType of [NodeType.DELAY, NodeType.QUEUE, NodeType.POOL]) {
    const d = new Diagram();
    const gold = new MNode(NodeType.POOL, 0, 0); gold.label = 'Gold'; gold.setCount(20);
    const mkt = new MNode(NodeType.TRADER, 200, 0); mkt.label = 'Market';
    const ship = new MNode(partnerType, 400, 0); ship.label = 'Shipping'; ship.setCount(5);
    const spent = new MNode(NodeType.DRAIN, 600, 0); spent.label = 'Spent';
    d.addNode(gold); d.addNode(mkt); d.addNode(ship); d.addNode(spent);
    d.addConnection(new MConnection(gold.id, mkt.id, ConnectionType.RESOURCE));
    d.addConnection(new MConnection(mkt.id, ship.id, ConnectionType.RESOURCE));
    d.addConnection(new MConnection(ship.id, spent.id, ConnectionType.RESOURCE));

    const e = new SimEngine(d); e.reset();
    const conserved = () => gold.resources + ship.resources + (spent.drained || 0);
    const start = conserved();
    for (let i = 0; i < 12; i++) e.doStep();
    eq(conserved(), start, `${partnerType} partner: nothing is created or destroyed`);
    if (partnerType !== NodeType.POOL) {
      eq(qlen(ship), ship.resources, `${partnerType} partner: queue agrees with the count`);
    }
  }
});

test('a Monte Carlo batch yields inside a trial, not only between trials', () => {
  // runMonteCarloAsync is time-boxed at 14ms per chunk, but the generator only
  // yielded once a whole trial had finished, so a single long trial ran
  // uninterruptible: the UI froze in blocks as long as one trial and Cancel
  // went unanswered until it ended.
  const d = new Diagram();
  const src = new MNode(NodeType.SOURCE, 0, 0); src.label = 'Mine';
  const pool = new MNode(NodeType.POOL, 200, 0); pool.label = 'Gold';
  d.addNode(src); d.addNode(pool);
  d.addConnection(new MConnection(src.id, pool.id, ConnectionType.RESOURCE));

  const e = new SimEngine(d);
  const job = e._mcTrials(2, 25, {});
  let yields = 0, progressYields = 0;
  for (let r = job.next(); !r.done; r = job.next()) {
    yields++;
    if (!r.value.partial) progressYields++;
  }
  eq(progressYields, 2, 'one progress yield per completed trial');
  assert(yields >= 2 * 25, `yields inside each trial too (got ${yields})`);
});

// The worker pool (js/mc-pool.js) runs slices of trials apart and merges them;
// that is only sound if trials are independent and merge by index.
// Folding is a way of looking. The model it hides must play as if nothing had happened.
test('folding changes no number, in a run, a batch, a replay or the CLI', () => {
  const shut = dslParse('economy v1\nseed: f\nsource Mine\npool One\npool Two\ngate Split gateMode=probabilistic\npool A\npool B cap=20\nregister R = "random() * 10"\n'
    + 'Mine -> One : 2d6\nOne -> Split : 3\nSplit -> A : 1 chance=60\nSplit -> B : 1\nMine -> Two : 1d4\ngroup "In" @ -500,-500 9000x9000 folded=One,Split,A reading=Split');
  for (const n of shut.nodes) if (/One|Two/.test(n.label)) n.label = '';   // told apart by order alone
  const open = structuredClone(shut);
  assert(shut.groups[0].folded.length === 3, 'folded in the file');
  delete open.groups[0].folded; delete open.groups[0].reading;
  eq(modelKey(shut), modelKey(open), 'not a rule change, so a batch is not outdated');
  const engine = json => { const d = new Diagram(); d.loadJSON(structuredClone(json)); const e = new SimEngine(d); e.reset(); return e; };
  const state = e => { const { json, ...rest } = e.captureState(); return JSON.stringify([rest, json.nodes, json.connections, [...e.diagram.nodes.keys()]]); };
  const a = engine(shut), b = engine(open), g = [...b.diagram.groups.values()][0];
  for (let i = 0; i < 60; i++) {
    a.doStep(); b.doStep();
    if (i % 7 === 0) g.folded = g.folded.length ? [] : b.diagram.groupMembers(g).map(n => n.id);   // mid-run, over and over
    if (state(a) !== state(b)) throw new Error(`differs after step ${i + 1}`);
  }
  const batch = json => { const res = new SimEngine(new Diagram()).runMonteCarlo(40, 30, { baseJSON: json, seed: 's', keepSeries: true }); return res; };
  const res = batch(shut); eq(JSON.stringify(res), JSON.stringify(batch(open)), 'the same batch');
  const play = new TrialReplay(shut, res, 7).play(); let x = play.next(); while (!x.done) x = play.next();
  eq(x.value ?? null, null, 'and its runs replay, matching what the batch kept');
  const { spawnSync } = require('child_process'), dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fold-'));
  const cli = (json, name) => { const f = path.join(dir, name); fs.writeFileSync(f, JSON.stringify(json)); return ['--steps 40', '--runs 20 --steps 20 --seed s'].map(o => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, ...o.split(' ')], { encoding: 'utf8' }).stdout).join('---'); };
  const out = cli(shut, 'a.json'); assert(out.length > 200, 'the CLI ran'); eq(out, cli(open, 'b.json'), 'the same CLI output');
});

test('a folded group: fixed members, a reading, and files that make no sense', () => {
  const d = new Diagram(), at = (t, x, y, label) => { const n = new MNode(t, x, y); n.label = label; return d.addNode(n); };
  const a = at(NodeType.POOL, 50, 50, 'A'), b = at(NodeType.POOL, 100, 50, 'B'), out = at(NodeType.POOL, 500, 50, 'Out');
  const g = d.addGroup(new MGroup(0, 0, 200, 200)), names = x => d.groupMembers(x).map(n => n.label).join();
  d.addConnection(new MConnection(b.id, out.id));
  eq(names(g), 'A,B', 'open: by position'); eq(d.groupReading(g).label, 'B', 'the pool that supplies the rest');
  g.folded = [a.id, b.id]; out.x = 60;
  eq(names(g), 'A,B', 'folded: a node moved over it is not taken in');
  const over = d.addGroup(new MGroup(0, 0, 300, 300)); eq(names(over), 'Out', 'nor are its nodes taken by another frame');
  g.reading = a.id; eq(d.groupReading(g).label, 'A', 'the chosen one');
  d.removeNode(a.id); eq(names(g) + d.groupReading(g).label, 'BB', 'a deleted node is gone, and so is its reading');
  d.removeNode(b.id); eq(names(g), 'Out', 'with none left it is open');
  const base = { version: 1, nodes: ['x', 'y'].map(id => ({ id, type: 'pool', x: 10, y: 10, label: id })), connections: [] };
  const load = groups => { const t = new Diagram(); t.loadJSON({ ...structuredClone(base), groups }); JSON.stringify(t.toJSON()); return [...t.groups.values()].map(g => `${[...t.foldedNodes()].filter(([, x]) => x === g).map(([id]) => id)}/${t.groupReading(g)?.id}`).join(' '); };
  const frame = (id, more) => ({ id, x: 0, y: 0, w: 100, h: 100, label: id, color: '#fff', ...more });
  eq(load([frame('g', { folded: 5 }), frame('h', { folded: 'x' }), frame('i', { folded: [null, 'nope', {}, '__proto__'], reading: {} })]), '/x /x /x', 'nonsense is open');
  eq(load([frame('g', { folded: ['x', 'x'], reading: 'nope' }), frame('h', { folded: ['x', 'y'], reading: 'y' })]), 'x/x y/y', 'one place per node');
  // Text with no place for the group: laid out around its nodes.
  const laid = dslParse('economy v1\npool P\npool Q\nP -> Q : 1\ngroup "Mine" folded=P,Q'), f = laid.groups[0];
  assert(laid.nodes.every(n => n.x > f.x && n.x < f.x + f.w && n.y > f.y && n.y < f.y + f.h) && f.folded.length === 2, JSON.stringify(f));
});

test('Monte Carlo trials run in any order merge to the same batch', () => {
  const { e } = diceEngine('x');
  const full = e.runMonteCarlo(20, 30, { seed: 's' });
  const job = structuredClone(e._mcSetup(20, 30, { seed: 's' })); // crosses into a worker
  const drain = it => { let x = it.next(); while (!x.done) x = it.next(); return x.value; };
  const trials = [];
  for (const r of [13, 19, 0, 7, 3, 18, 1, 2, 4, 5, 6, 8, 9, 10, 11, 12, 14, 15, 16, 17])
    trials[r] = drain(e._mcTrial(job, r));
  eq(JSON.stringify(e._mcSummary(job, trials)), JSON.stringify(full), 'merged slices equal the whole batch');
});

test('100 runs and 100 more are the 200', () => {
  const d = new Diagram(); d.loadJSON(dslParse('economy v1\nsource Roll\npool Score goal >= 40\npool Luck milestone >= 2\nRoll -> Score : 1d6\nRoll -> Luck : 1 chance=5'));
  const e = new SimEngine(d), o = { seed: 's', keepSeries: true, baseJSON: d.toJSON() }, whole = JSON.stringify(e.runMonteCarlo(200, 30, o));
  const first = e.runMonteCarlo(100, 30, o), before = JSON.stringify(first);
  let played = 0;
  const more = e.runMonteCarlo(200, 30, { ...o, prior: first, onTrialEnd() { played++; } });
  eq(JSON.stringify(more), whole, 'the same result, goals, milestones, flows and all');
  eq(played, 100, 'only the new runs are played');
  eq(JSON.stringify(first), before, 'the first result is left as it was');
  eq(JSON.stringify(e.runMonteCarlo(200, 30, { ...o, prior: e.runMonteCarlo(130, 30, { ...o, prior: first }) })), whole, 'in three parts');
  // Another seed, other steps or fewer runs are not more of the same: all of it is played.
  for (const [runs, steps, seed] of [[150, 30, 't'], [150, 20, 's'], [50, 30, 's']]) {
    played = 0;
    const own = e.runMonteCarlo(runs, steps, { ...o, seed, prior: first, onTrialEnd() { played++; } });
    eq(played, runs, `${runs} ${steps} ${seed}`);
    eq(JSON.stringify(own), JSON.stringify(e.runMonteCarlo(runs, steps, { ...o, seed })), 'and right');
  }
  // Enough runs to record fewer steps: the first ones lack them.
  const tight = { ...o, bandBudget: 100 * 2 * 31 }; played = 0;
  const big = e.runMonteCarlo(200, 30, { ...tight, prior: e.runMonteCarlo(100, 30, tight), onTrialEnd() { played++; } });
  eq(big.nodes[0].bands.steps.length, 15, 'fewer steps'); eq(played, 200, 'played again');
  eq(JSON.stringify(big), JSON.stringify(e.runMonteCarlo(200, 30, tight)), 'and right');
  assert(!e.runMonteCarlo(5, 5, { seed: 's' }).trials, 'other batches do not hold on to their runs');
});

test('runs needed for a chosen distance: the first count that gets there', () => {
  const Z = 1.959964, reach = xs => { const s = meanInterval(xs, Z); return Math.max(s.hi - s.mean, s.mean - s.lo); };
  // A share: exactly what a batch of that size with the same share would give.
  const half = Array.from({ length: 100 }, (_, i) => i % 2), n = runsWithin(half, 0.05);
  const share = k => reach(Array.from({ length: k }, (_, i) => (i < k / 2 ? 1 : 0)));
  assert(Math.abs(n - 381) <= 1 && share(n + n % 2) <= 0.05 && share(n - 2 - n % 2) > 0.05, `a coin within 5 points: ${n}`);
  eq(runsWithin(Array(50).fill(0), 0.05), 73, 'no hits: the open side counts');
  // A mean: t(n - 1) * sd / sqrt(n).
  const xs = Array.from({ length: 100 }, (_, i) => (i % 2 ? 10 : 12)), m = runsWithin(xs, 0.1);
  assert(m > 384 && m < 392, `sd about 1 within 0.1: ${m}`);
  eq(runsWithin(xs, 5), 3, 'a wide aim still needs a few');
  eq([runsWithin([5, 5, 5], 1), runsWithin(xs, 0), runsWithin(xs, NaN), runsWithin([5], 1)].join(), ',,,', 'nothing to go by');
  assert(Number.isFinite(runsWithin(xs, 1e-12)), 'an absurd aim ends');
  // Per measure: a node that never varied has no estimate, a share of runs has.
  const d = new Diagram(); d.loadJSON(dslParse('source A\npool X\npool Y goal >= 99\nA -> X : 1d6\nA -> Y : 50 chance=0.01'));
  const res = new SimEngine(d).runMonteCarlo(60, 10, { seed: 's' }), by = Object.fromEntries(sensitivityRows(res, 10).map(r => [r.label, r.needs(res, 2)]));
  assert(by.X > 1 && by.Y === null && by['Goal reached (%)'] === 189, JSON.stringify(by));
});

test('runMonteCarloAsync uses an installed pool unless the batch has callbacks', () => {
  const { e } = diceEngine('x');
  SimEngine.mcPool = { run: () => 'pooled' };
  try {
    eq(e.runMonteCarloAsync(2, 2, {}), 'pooled', 'plain batch goes to the pool');
    assert(e.runMonteCarloAsync(2, 2, { perStep() {} }) instanceof Promise, 'perStep stays in-page');
    assert(e.runMonteCarloAsync(2, 2, { onTrialEnd() {} }) instanceof Promise, 'onTrialEnd stays in-page');
  } finally { SimEngine.mcPool = null; }
});

testAsync('a Monte Carlo batch reports progress while it runs', async () => {
  // The async driver drains yields for a 14ms chunk and then looks at the last
  // one. Once the generator started yielding after every step, well under 1% of
  // yields ended a trial, so a chunk hardly ever stopped on one and the dialog
  // sat at "Running..." with a 0% bar for the whole batch. Every yield carries
  // the completed-trial count, so the chunk's last yield is always current.
  const d = new Diagram();
  const src = new MNode(NodeType.SOURCE, 0, 0); src.label = 'Mine';
  const pool = new MNode(NodeType.POOL, 200, 0); pool.label = 'Gold';
  d.addNode(src); d.addNode(pool);
  const c = new MConnection(src.id, pool.id, ConnectionType.RESOURCE);
  c.rateMode = RateMode.FORMULA; c.formula = 'randomInt(1,5)';
  d.addConnection(c);

  const e = new SimEngine(d);
  const seen = [];
  const res = await e.runMonteCarloAsync(300, 400, {
    seed: 'progress',
    onProgress: (done, total) => seen.push({ done, total }),
  });
  assert(res && res.runs === 300, 'the batch still completes');
  assert(seen.length >= 3, `progress is reported repeatedly (got ${seen.length} reports)`);
  assert(seen.every((v, i) => i === 0 || v.done >= seen[i - 1].done), 'the count never goes backwards');
  assert(seen.every(v => v.total === 300), 'the total is the run count');
  const last = seen[seen.length - 1].done;
  assert(last > 300 * 0.5, `progress gets most of the way to the end before finishing (reached ${last}/300)`);
});

testAsync('a cancelled Monte Carlo batch still restores the RNG it borrowed', async () => {
  // The driver dropped the generator on cancel instead of closing it, so the
  // finally block never ran and the shared RNG stayed parked on the last
  // trial's sub-seed.
  const d = new Diagram();
  d.seed = 'live';
  const src = new MNode(NodeType.SOURCE, 0, 0); src.label = 'Mine';
  const pool = new MNode(NodeType.POOL, 200, 0); pool.label = 'Gold';
  const c = new MConnection(src.id, pool.id, ConnectionType.RESOURCE);
  c.rateMode = RateMode.DICE; c.dice = '2d6';
  d.addNode(src); d.addNode(pool); d.addConnection(c);

  const e = new SimEngine(d); e.reset();
  for (let i = 0; i < 5; i++) e.doStep();
  const before = SimRandom.getState();
  let ticks = 0;
  const res = await e.runMonteCarloAsync(2000, 500, { seed: 'batch', shouldCancel: () => (++ticks > 1) });
  eq(res, null, 'a cancelled batch resolves null');
  assert(ticks >= 2, 'the batch ran a chunk of trials before being cancelled');
  eq(SimRandom.getState(), before, 'the live run keeps its stream position');
});

test('a Monte Carlo batch leaves a paused seeded run where it found it', () => {
  // Batch Analysis stops the live run but does not reset it, so the run resumes
  // on the shared RNG. Every trial reseeds that RNG and the batch used to clear
  // it back to Math.random, so a paused seeded run silently finished its
  // remaining steps unseeded and unreproducible.
  const build = () => {
    const d = new Diagram();
    d.seed = 'live-42';
    const src = new MNode(NodeType.SOURCE, 0, 0); src.label = 'Mine';
    const pool = new MNode(NodeType.POOL, 200, 0); pool.label = 'Gold';
    d.addNode(src); d.addNode(pool);
    const c = new MConnection(src.id, pool.id, ConnectionType.RESOURCE);
    c.rateMode = RateMode.DICE; c.dice = '2d6';
    d.addConnection(c);
    return { d, pool };
  };

  // Reference: a seeded run of 20 steps, uninterrupted.
  const a = build();
  const ea = new SimEngine(a.d); ea.reset();
  for (let i = 0; i < 20; i++) ea.doStep();
  const want = a.pool.resources;

  for (const batchSeed of ['mc-seed', null]) {
    const b = build();
    const eb = new SimEngine(b.d); eb.reset();
    for (let i = 0; i < 10; i++) eb.doStep();
    eb.runMonteCarlo(5, 8, { seed: batchSeed });
    for (let i = 0; i < 10; i++) eb.doStep();
    eq(b.pool.resources, want,
      `batch seed ${batchSeed}: the paused run resumes on its own seeded stream`);
  }
});

test('detectLoops finds a ring economy longer than ten nodes', () => {
  // The depth limit was 10, so a 12-stage production ring - one loop and
  // nothing else - enumerated no cycles at all and the Loops panel reported
  // "No feedback loops found" for a diagram that is entirely one loop.
  const ring = (n) => {
    const d = new Diagram();
    const ns = [];
    for (let i = 0; i < n; i++) {
      const p = new MNode(NodeType.POOL, i * 60, 0); p.label = 'Stage' + (i + 1);
      p.setCount(5); d.addNode(p); ns.push(p);
    }
    for (let i = 0; i < n; i++) {
      d.addConnection(new MConnection(ns[i].id, ns[(i + 1) % n].id, ConnectionType.RESOURCE));
    }
    return d;
  };
  for (const n of [12, 20, 30]) {
    const { loops, truncated } = detectLoops(ring(n));
    eq(loops.length, 1, `${n}-stage ring: exactly one cycle`);
    eq(loops[0].nodes.length, n, `${n}-stage ring: the whole ring`);
    eq(loops[0].type, 'F', `${n}-stage ring: a pure resource circulation`);
    eq(truncated, false, `${n}-stage ring: search was not cut short`);
  }
  // Past the limit the caller is told the search stopped early rather than
  // being handed a bare empty list.
  const big = detectLoops(ring(40));
  eq(big.loops.length, 0, 'a 40-stage ring is past the depth limit');
  eq(big.truncated, true, 'and reports that the search was truncated');
});

test('detectLoops sees through round() in a self-modifier formula', () => {
  // Logistic growth, rounded: the probe's ~7% nudge never moved round(...),
  // so the formula looked inert and the CONCEPTS logistic example reported
  // "No feedback loops found."
  const d = new Diagram();
  d.loadJSON(dslParse('pool Rabbits @ 0,0 = 10\nRabbits ~> Rabbits name=r\n'
    + 'Rabbits ~> Rabbits mod="step (round(0.3 * r * (1 - r / 100)))"\n'));
  const { loops } = detectLoops(d);
  eq(loops.length, 1, 'the self-loop is found');
  eq(loops[0].nodes.length, 1, 'a one-node loop');
});

test('a flow whose rate reads its own source is a balancing loop', () => {
  // "Drain 10% of the stock": the rate formula drains G, so G feeds back on
  // itself negatively. Only the edge into the drain was drawn, so --loops
  // reported none for the most common economy loop.
  const d = new Diagram();
  d.loadJSON(dslParse('source S\npool G\ndrain D\nS -> G : 100\nG -> D : (round(g * 0.1))\nG ~> D name=g\n'));
  const { loops } = detectLoops(d);
  const self = loops.find(l => l.nodes.length === 1 && l.labels[0] === 'G');
  assert(self, `G's self-loop is found: ${JSON.stringify(loops.map(l => l.type + ':' + l.labels.join('>')))}`);
  eq(self.type, 'B', 'and it balances');
});

test('a delay or queue releases its authored starting stock without a Reset first', () => {
  // _queue/_fifo were only ever built in reset(), but the app's Run and Step
  // buttons do not reset: they bootstrap at step 0 with saveInitial() alone. So
  // a freshly authored delay held its stock forever, releasing nothing.
  for (const kind of [NodeType.DELAY, NodeType.QUEUE]) {
    const d = new Diagram();
    const belt = new MNode(kind, 0, 0); belt.label = 'Belt';
    belt.delay = 2; belt.processTime = 2; belt.servers = 4;
    belt.setCount(10, '#8d6e63');
    const out = new MNode(NodeType.POOL, 200, 0); out.label = 'Out';
    d.addNode(belt); d.addNode(out);
    const c = new MConnection(belt.id, out.id, ConnectionType.RESOURCE); c.rate = 99;
    d.addConnection(c);

    const e = new SimEngine(d); // deliberately NO reset(), like pressing Run
    for (let i = 0; i < 30; i++) e.doStep();
    eq(out.resources, 10, `${kind}: the starting stock reaches the output`);
    eq(belt.resources, 0, `${kind}: nothing is stranded in the node`);
  }
});

test('setLiveCount moves a delay or queue pipeline, not just the count', () => {
  // The properties panel's Amount field and +/- steppers reach for the model
  // primitives, which write `resources` and leave `_queue`/`_fifo` owing the old
  // amount: the node then releases units it no longer has (created from
  // nothing), or keeps ones nothing will ever release. Same hazard as the
  // trader guard, at the panel's call site.
  const pipeline = (n) => (n._queue || []).reduce((s, b) => s + b.amount, 0)
    + (n._fifo || []).reduce((s, b) => s + b.amount, 0) + (n._procs || []).length;

  for (const kind of [NodeType.DELAY, NodeType.QUEUE]) {
    for (const [nudge, want] of [[-3, 7], [3, 13]]) {
      const d = new Diagram();
      const belt = new MNode(kind, 0, 0); belt.label = 'Belt';
      belt.delay = 4; belt.processTime = 4; belt.servers = 4;
      belt.setCount(10, '#8d6e63');
      const out = new MNode(NodeType.POOL, 200, 0); out.label = 'Out';
      d.addNode(belt); d.addNode(out);
      const c = new MConnection(belt.id, out.id, ConnectionType.RESOURCE); c.rate = 99;
      d.addConnection(c);

      const e = new SimEngine(d); e.reset();
      e.doStep(); e.doStep(); // everything is in transit inside the node
      eq(pipeline(belt), belt.resources, `${kind}: pipeline agrees before the edit`);
      for (let k = 0; k < Math.abs(nudge); k++) {
        e.setLiveCount(belt, belt.resources + Math.sign(nudge), '#8d6e63');
      }
      eq(belt.resources, want, `${kind} ${nudge}: the count follows the edit`);
      eq(pipeline(belt), belt.resources, `${kind} ${nudge}: pipeline follows too`);
      for (let i = 0; i < 60; i++) e.doStep();
      eq(belt.resources + out.resources, want,
        `${kind} ${nudge}: nothing created or stranded over the whole run`);
    }
  }
});

test('.econ round-trip survives a node labelled with a DSL head keyword', () => {
  // dslParse dispatches on tokens[0] before scanning for an arrow, so a node
  // labelled `pool` that is the SOURCE of a connection emitted `pool -> Gold`
  // and was read back as a declaration. Most heads threw on reload; `economy`
  // and `assert` matched their handlers and dropped the connection silently.
  const HEADS = ['economy', 'meta', 'param', 'type', 'var', 'assert', 'player', 'repeat',
    'group', 'note', 'chart', 'pool', 'source', 'drain', 'gate', 'converter',
    'register', 'delay', 'queue', 'trader'];
  for (const kw of HEADS) {
    const d = new Diagram();
    const a = new MNode(NodeType.POOL, 100, 100); a.label = kw;
    const b = new MNode(NodeType.POOL, 400, 100); b.label = 'Gold';
    d.addNode(a); d.addNode(b);
    d.addConnection(new MConnection(a.id, b.id, ConnectionType.RESOURCE));
    const back = new Diagram();
    back.loadJSON(dslParse(dslSerialize(d.toJSON())));
    eq(back.nodes.size, 2, `label "${kw}": both nodes survive`);
    eq(back.connections.size, 1, `label "${kw}": the connection survives`);
  }

  // An ordinary label must still serialize bare, not newly quoted.
  const d = new Diagram();
  const a = new MNode(NodeType.POOL, 0, 0); a.label = 'Gold';
  const b = new MNode(NodeType.POOL, 100, 0); b.label = 'Silver';
  d.addNode(a); d.addNode(b);
  d.addConnection(new MConnection(a.id, b.id, ConnectionType.RESOURCE));
  assert(/(^|\n)Gold -> Silver/.test(dslSerialize(d.toJSON())), 'ordinary labels stay unquoted');
});

test('attribution reports trader swaps between the partners, not through the trader', () => {
  // _fireTrader books what A pays under the INCOMING leg and what B pays under
  // the OUTGOING one, so reading direction off sourceId/targetId called B's
  // payment income, never credited either side with what it received, and gave
  // the trader two rows for resources it never held. Asymmetric rates so the
  // two legs cannot cancel and hide the error.
  const d = new Diagram();
  const A = new MNode(NodeType.POOL, 0, 0);   A.label = 'A'; A.setCount(50);
  const B = new MNode(NodeType.POOL, 400, 0); B.label = 'B'; B.setCount(50);
  const T = new MNode(NodeType.TRADER, 200, 0); T.label = 'Market';
  d.addNode(A); d.addNode(B); d.addNode(T);
  const cin = new MConnection(A.id, T.id, ConnectionType.RESOURCE);  cin.rate = 3;
  const cout = new MConnection(T.id, B.id, ConnectionType.RESOURCE); cout.rate = 1;
  d.addConnection(cin); d.addConnection(cout);

  const e = new SimEngine(d); e.reset();
  for (let i = 0; i < 3; i++) e.doStep();
  const last = e.history.length - 1;

  const ra = attributeChange(d, e.history, A.id, last);
  eq(ra.residual, 0, 'A: every unit accounted for');
  const aOut = ra.entries.find(x => x.kind === 'flow out');
  const aIn = ra.entries.find(x => x.kind === 'flow in');
  eq(aOut.amount, -3, 'A paid 3 out');
  eq(aIn.amount, 1, 'A received 1 back');
  assert(/B/.test(aOut.label) && /B/.test(aIn.label), 'A trades with B, not with the trader');

  const rb = attributeChange(d, e.history, B.id, last);
  eq(rb.residual, 0, 'B: every unit accounted for');
  eq(rb.entries.find(x => x.kind === 'flow out').amount, -1, 'B paid 1 out, not received');
  eq(rb.entries.find(x => x.kind === 'flow in').amount, 3, 'B received 3');

  const rt = attributeChange(d, e.history, T.id, last);
  eq(rt.entries.length, 0, 'the trader holds nothing, so it gets no flow rows');
});

test('.econ repeat writes one block per row', () => {
  const j = dslParse([
    'param base = 2',
    'repeat F rival k: S W 1; C P 2',
    '  // a comment inside',
    '  register raw{F} = "base * {k} + prev(raw{rival}, 0)"',
    '  pool {F}Pool = {k}',
    'end',
    'register total = "rawS + rawC"',
  ].join('\n'));
  const regs = j.nodes.filter(n => n.type === 'register');
  eq(regs.map(n => n.label).join(), 'rawS,rawC,total', 'one register per row, in row order, then the rest');
  eq(regs[0].formula, 'base * 1 + prev(rawW, 0)', 'names are replaced inside quotes');
  eq(regs[1].formula, 'base * 2 + prev(rawP, 0)');
  eq(j.nodes.filter(n => n.type === 'pool').map(n => `${n.label}=${n.resources}`).join(), 'SPool=1,CPool=2', 'and in labels and values');
  const d = new Diagram(); d.loadJSON(j);
  const e = new SimEngine(d); e.reset(); e.doStep();
  eq(d.variables.total, 6, 'the expanded model runs');
});

test('.econ repeat reports mistakes at the line written', () => {
  const err = (src) => { try { dslParse(src); return 'no error'; } catch (e) { return e.message; } };
  assert(/line 1: repeat .*no matching end/.test(err('repeat F: S; C\nregister r{F} = "1"')), err('repeat F: S; C\nregister r{F} = "1"'));
  assert(/line 1: .*row 2 has 1 value.*2 names/.test(err('repeat F k: S 1; C\nend')), err('repeat F k: S 1; C\nend'));
  assert(/line 2: .*inside another repeat/.test(err('repeat F: S\nrepeat G: x\nend\nend')), err('repeat F: S\nrepeat G: x\nend\nend'));
  assert(/line 3: register needs/.test(err('repeat F: S\n\nregister\nend')) || /line 3:/.test(err('repeat F: S\n\nregister\nend')), `body errors keep their own line (${err('repeat F: S\n\nregister\nend')})`);
  assert(/line 1: /.test(err('repeat : S\nend')), 'a repeat with no names');
});

test('.econ round-trip keeps a fixed weight next to a weight formula', () => {
  // Both were written as weight=, so the fixed one was dropped and clearing the
  // formula later showed 1 instead of what the designer set.
  const d = new Diagram();
  const g = d.addNode(new MNode(NodeType.GATE, 0, 0)); g.label = 'G';
  const p = d.addNode(new MNode(NodeType.POOL, 100, 0)); p.label = 'P';
  const c = d.addConnection(new MConnection(g.id, p.id, ConnectionType.RESOURCE));
  c.weight = 3; c.weightFormula = 'step % 2';
  const back = new Diagram();
  back.loadJSON(dslParse(dslSerialize(d.toJSON())));
  const c2 = [...back.connections.values()][0];
  eq(c2.weightFormula, 'step % 2', 'formula kept');
  eq(c2.weight, 3, 'fixed weight kept');
});

test('.econ round-trip keeps a limited source colored stock', () => {
  // dslSerialize writes the stock as `= N of color`, but the parser skipped the
  // colorMap for sources, so reconcile() refilled it as untyped grey. Any
  // outgoing colorFilter then matched nothing and the run changed completely.
  const ORE = '#8d6e63';
  const build = () => {
    const d = new Diagram();
    const s = new MNode(NodeType.SOURCE, 100, 100); s.label = 'Mine';
    s.limited = true; s.resourceColor = ORE; s.setCount(20, ORE);
    const p = new MNode(NodeType.POOL, 400, 100); p.label = 'Store';
    d.addNode(s); d.addNode(p);
    const c = new MConnection(s.id, p.id, ConnectionType.RESOURCE);
    c.colorFilter = ORE;
    d.addConnection(c);
    return d;
  };
  const back = new Diagram();
  back.loadJSON(dslParse(dslSerialize(build().toJSON())));
  const s2 = [...back.nodes.values()].find(n => n.type === NodeType.SOURCE);
  eq(s2.colorMap[ORE], 20, 'colored stock survives the round-trip');

  const run = (d) => {
    const e = new SimEngine(d); e.reset();
    for (let i = 0; i < 10; i++) e.doStep();
    return [...d.nodes.values()].find(n => n.label === 'Store').resources;
  };
  eq(run(back), run(build()), 'the round-tripped diagram simulates identically');
});

test('.econ round-trip leaves an unlimited source unstocked', () => {
  // The guard that caused the bug above was load-bearing: `limited` can appear
  // later on the line, and an unlimited source has its stock zeroed afterwards.
  // Restoring the colorMap must not give an unlimited source a phantom stock.
  const d = new Diagram();
  const u = new MNode(NodeType.SOURCE, 0, 0); u.label = 'Inf'; u.resourceColor = '#8d6e63';
  d.addNode(u);
  const back = new Diagram();
  back.loadJSON(dslParse(dslSerialize(d.toJSON())));
  const u2 = [...back.nodes.values()][0];
  eq(u2.limited, false, 'still unlimited');
  eq(Object.keys(u2.colorMap).length, 0, 'no stale colorMap');

  // Same for hand-written .econ that gives an unlimited source an amount.
  const hand = new Diagram();
  hand.loadJSON(dslParse('source X @ 0,0 = 20 of "#8d6e63"\n'));
  const h = [...hand.nodes.values()][0];
  eq(Object.keys(h.colorMap).length, 0, 'hand-written unlimited source keeps no stock');
});

test('an unlimited source is unaffected (regression)', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 4;
  steps(e, 5);
  eq(p.resources, 20, 'unlimited source keeps emitting');
});

console.log('\nQueue (FIFO + parallel servers)');

test('queue serializes throughput to ~1 per process-time', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const q = node(d, NodeType.QUEUE); q.processTime = 3;
  const dr = node(d, NodeType.DRAIN);
  conn(d, s, q).rate = 1;     // 1 unit in per step
  conn(d, q, dr).rate = 1;
  steps(e, 30);
  assert(dr.drained >= 8 && dr.drained <= 10, `~30/3 released (got ${dr.drained})`);
  assert(dr.drained < 30, 'far below the 30 that arrived (bottleneck)');
  assert(q.resources > 15, 'queue backs up behind the bottleneck');
});

test('queue adds per-item latency before the first release', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const q = node(d, NodeType.QUEUE); q.processTime = 3;
  const dr = node(d, NodeType.DRAIN);
  conn(d, s, q).rate = 1;
  conn(d, q, dr).rate = 1;
  e.reset();
  for (let i = 0; i < 4; i++) e.doStep();
  eq(dr.drained, 0, 'nothing released yet during the processing latency');
  e.doStep();
  eq(dr.drained, 1, 'first unit released after latency');
});

test('parallel servers multiply queue throughput', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const q = node(d, NodeType.QUEUE); q.processTime = 3; q.servers = 3;
  const dr = node(d, NodeType.DRAIN);
  conn(d, s, q).rate = 3;     // 3 units in per step
  conn(d, q, dr).rate = 1;
  steps(e, 30);
  // 3 servers × (1 unit / 3 steps) ≈ 1 unit/step — roughly 3× a single server's
  // ~9-10 over the same run.
  assert(dr.drained >= 24 && dr.drained <= 30, `~3× single-server throughput (got ${dr.drained})`);
});

test('an uncongested queue reports the minimum one-step wait', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const q = node(d, NodeType.QUEUE); q.processTime = 1; q.servers = 2;
  const dr = node(d, NodeType.DRAIN);
  conn(d, s, q).rate = 1;
  conn(d, q, dr).rate = 1;
  steps(e, 8);
  assert(q.processed >= 5, `units served (got ${q.processed})`);
  eq(q.maxWait, 1, 'no unit waits more than one step when servers keep up');
});

test('queue records waiting time and peak line under congestion', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const q = node(d, NodeType.QUEUE); q.processTime = 2; q.servers = 1;
  const dr = node(d, NodeType.DRAIN);
  conn(d, s, q).rate = 3;     // arrivals outpace the single server
  conn(d, q, dr).rate = 1;
  steps(e, 20);
  assert(q.processed >= 8 && q.processed <= 11, `~20/2 served (got ${q.processed})`);
  assert(q.maxLen >= 10, `the line builds up under congestion (got ${q.maxLen})`);
  assert(q.maxWait > 1, `later units wait many steps (got ${q.maxWait})`);
  assert(q.totalWait / q.processed > 1, 'average wait exceeds the uncongested minimum');
});

// ── Gap tests: queue balk / renege / loss conservation ──────────────────────
// The waiting-line cap (maxLine) and patience (renege) paths were untested.
// They are loss paths, so the key invariant is conservation: every unit that
// arrives is either served, balked, reneged, or still in the system.

test('queue balks arrivals when the waiting line is full', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  // Slow server, tiny line: the line fills and stays full, so most arrivals balk.
  const q = node(d, NodeType.QUEUE); q.processTime = 5; q.servers = 1; q.maxLine = 2;
  const dr = node(d, NodeType.DRAIN);
  conn(d, s, q).rate = 3;     // 3 arrive/step, far more than the line + server absorb
  conn(d, q, dr).rate = 1;
  steps(e, 10);
  assert(q.balked > 0, `arrivals are turned away at the full line (got ${q.balked})`);
  // The line never exceeds its cap.
  assert(q.maxLen <= 2, `waiting line never exceeds maxLine (got ${q.maxLen})`);
});

test('queue balk conserves units: arrived = served + balked + in-system', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const q = node(d, NodeType.QUEUE); q.processTime = 4; q.servers = 1; q.maxLine = 2;
  const dr = node(d, NodeType.DRAIN);
  const inConn = conn(d, s, q); inConn.rate = 3;
  conn(d, q, dr).rate = 1;
  const N = 12;
  steps(e, N);
  // A fixed-rate source emits `rate` every step it fires (N steps).
  const arrived = inConn.rate * N;
  const accounted = dr.drained + q.balked + q.resources;
  eq(accounted, arrived,
    `served(${dr.drained}) + balked(${q.balked}) + in-system(${q.resources}) = arrived(${arrived})`);
});

test('queue reneges units that wait past their patience', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  // One slow server, no line cap, short patience: units that pile up behind the
  // server give up before they ever reach it.
  const q = node(d, NodeType.QUEUE); q.processTime = 6; q.servers = 1; q.patience = 2;
  const dr = node(d, NodeType.DRAIN);
  conn(d, s, q).rate = 3;
  conn(d, q, dr).rate = 1;
  steps(e, 12);
  assert(q.reneged > 0, `impatient units leave the line (got ${q.reneged})`);
});

test('queue with infinite patience never reneges', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const q = node(d, NodeType.QUEUE); q.processTime = 6; q.servers = 1; q.patience = 0;
  const dr = node(d, NodeType.DRAIN);
  conn(d, s, q).rate = 3;
  conn(d, q, dr).rate = 1;
  steps(e, 12);
  eq(q.reneged, 0, 'patience 0 means infinite patience — nobody gives up');
});

test('queue renege conserves units: arrived = served + reneged + in-system', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const q = node(d, NodeType.QUEUE); q.processTime = 5; q.servers = 1; q.patience = 3;
  const dr = node(d, NodeType.DRAIN);
  const inConn = conn(d, s, q); inConn.rate = 2;
  conn(d, q, dr).rate = 1;
  const N = 14;
  steps(e, N);
  const arrived = inConn.rate * N;
  const accounted = dr.drained + q.reneged + q.resources;
  eq(accounted, arrived,
    `served(${dr.drained}) + reneged(${q.reneged}) + in-system(${q.resources}) = arrived(${arrived})`);
});

test('queue with both a line cap and patience conserves across all loss paths', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const q = node(d, NodeType.QUEUE);
  q.processTime = 5; q.servers = 1; q.maxLine = 3; q.patience = 4;
  const dr = node(d, NodeType.DRAIN);
  const inConn = conn(d, s, q); inConn.rate = 4;
  conn(d, q, dr).rate = 1;
  const N = 16;
  steps(e, N);
  const arrived = inConn.rate * N;
  const accounted = dr.drained + q.balked + q.reneged + q.resources;
  eq(accounted, arrived,
    `served(${dr.drained}) + balked(${q.balked}) + reneged(${q.reneged}) + in-system(${q.resources}) = arrived(${arrived})`);
});

test('queue servers round-trip through JSON', () => {
  const { d } = setup();
  const q = node(d, NodeType.QUEUE); q.processTime = 4; q.servers = 3;
  const json = JSON.parse(JSON.stringify(d.toJSON()));
  const d2 = new Diagram(); d2.loadJSON(json);
  const q2 = [...d2.nodes.values()][0];
  eq(q2.servers, 3, 'servers preserved');
  eq(q2.processTime, 4, 'process time preserved');
});

test('a full queue turns away (balks) excess arrivals', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const q = node(d, NodeType.QUEUE); q.processTime = 50; q.servers = 1; q.maxLine = 3;
  conn(d, s, q).rate = 5;     // far more than the line can hold
  steps(e, 6);
  const waiting = (q._fifo || []).reduce((a, it) => a + it.amount, 0);
  assert(waiting <= 3, `waiting line capped at maxLine (got ${waiting})`);
  assert(q.maxLen <= 3, `peak line respects the cap (got ${q.maxLen})`);
  assert(q.balked > 0, `excess arrivals are counted as balked (got ${q.balked})`);
});

test('impatient units renege after waiting past their patience', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const q = node(d, NodeType.QUEUE); q.processTime = 2; q.servers = 1; q.patience = 3;
  const dr = node(d, NodeType.DRAIN);
  conn(d, s, q).rate = 5;     // arrivals pile up behind a slow single server
  conn(d, q, dr).rate = 1;
  steps(e, 15);
  assert(q.reneged > 0, `over-patient units give up and leave (got ${q.reneged})`);
  assert(q.processed > 0, `some units are still served (got ${q.processed})`);
  const waiting = (q._fifo || []).reduce((a, it) => a + it.amount, 0);
  assert(waiting <= 5 * 3, `reneging bounds the line to the patience window (got ${waiting})`);
});

test('queue balking/reneging settings round-trip', () => {
  const { d } = setup();
  const q = node(d, NodeType.QUEUE); q.maxLine = 8; q.patience = 4;
  const json = JSON.parse(JSON.stringify(d.toJSON()));
  const d2 = new Diagram(); d2.loadJSON(json);
  const q2 = [...d2.nodes.values()][0];
  eq(q2.maxLine, 8, 'maxLine preserved');
  eq(q2.patience, 4, 'patience preserved');
});

console.log('\nState modifiers');

test('self modifier grows a pool (interest)', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(100);
  const c = conn(d, p, p, ConnectionType.STATE); c.modifier = true; c.modFactor = 0.1;
  e.reset();
  e.doStep(); eq(p.resources, 110, '+10% after one step');
  e.doStep(); eq(p.resources, 121, 'compounds');
});

test('self modifier with negative factor decays a pool', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(100);
  const c = conn(d, p, p, ConnectionType.STATE); c.modifier = true; c.modFactor = -0.2;
  steps(e, 1);
  eq(p.resources, 80, '-20% after one step');
});

test('modifier from another node adds source value each step', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(5);   // no outflow, stays 5
  const b = node(d, NodeType.POOL);
  const c = conn(d, a, b, ConnectionType.STATE); c.modifier = true; c.modFactor = 1;
  steps(e, 2);
  eq(b.resources, 10, 'B grew by A (5) each step');
  eq(a.resources, 5, 'A unchanged');
});

test('modifier respects target capacity', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(100);
  const b = node(d, NodeType.POOL); b.capacity = 8;
  const c = conn(d, a, b, ConnectionType.STATE); c.modifier = true; c.modFactor = 1;
  steps(e, 1);
  eq(b.resources, 8, 'capped at capacity');
});

test('step modifier adds a flat amount every step (pool → pool)', () => {
  const { d, e } = setup();
  // The simplest case: two passive pools, "+2 to the target each step".
  const a = node(d, NodeType.POOL); a.setCount(5); a.activation = ActivationMode.PASSIVE;
  const b = node(d, NodeType.POOL);
  const m = conn(d, a, b, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'step'; m.modFactor = 2;
  steps(e, 3);
  eq(b.resources, 6, '+2 per step, no firing required');
  eq(a.resources, 5, 'source untouched');
});

test('step modifier with a formula evaluates every step', () => {
  const { d, e } = setup();
  d.params.income = 3;
  const a = node(d, NodeType.POOL); a.activation = ActivationMode.PASSIVE;
  const b = node(d, NodeType.POOL);
  const m = conn(d, a, b, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'step'; m.modFormula = 'income * 2';
  steps(e, 2);
  eq(b.resources, 12, '+6 (income×2) per step');
});

test('pulse modifier adds a flat amount when the source fires', () => {
  const { d, e } = setup();
  // Source fires automatically each step; the score pool gets +1 per firing.
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 2;
  const score = node(d, NodeType.POOL);
  const m = conn(d, s, score, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'pulse'; m.modFactor = 1;
  steps(e, 4);
  eq(score.resources, 4, '+1 per source firing over 4 steps');
  eq(p.resources, 8, 'resource flow unaffected');
});

test('pulse modifier stays silent when the source does not fire', () => {
  const { d, e } = setup();
  // Passive pool never fires; its pulse modifier must never run.
  const a = node(d, NodeType.POOL); a.setCount(5); a.activation = ActivationMode.PASSIVE;
  const score = node(d, NodeType.POOL);
  const m = conn(d, a, score, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'pulse'; m.modFactor = 3;
  steps(e, 3);
  eq(score.resources, 0, 'no firings, no pulses');
});

test('pulse modifier applies when an interactive node is CLICKED', () => {
  const { d, e } = setup();
  // A button-style interactive source: clicking it must pulse +1 to score.
  const btn = node(d, NodeType.SOURCE); btn.activation = ActivationMode.INTERACTIVE;
  const p = node(d, NodeType.POOL);
  conn(d, btn, p).rate = 1;
  const score = node(d, NodeType.POOL);
  const m = conn(d, btn, score, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'pulse'; m.modFactor = 1;
  e.reset();
  e.fireInteractive(btn.id);
  e.fireInteractive(btn.id);
  eq(score.resources, 2, '+1 per click');
  eq(p.resources, 2, 'flow also ran per click');
});

test('rate/delta modifiers do NOT run on interactive clicks (per-step only)', () => {
  const { d, e } = setup();
  const btn = node(d, NodeType.SOURCE); btn.activation = ActivationMode.INTERACTIVE;
  const p = node(d, NodeType.POOL);
  conn(d, btn, p).rate = 1;
  const bank = node(d, NodeType.POOL); bank.setCount(100);
  const m = conn(d, bank, bank, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'rate'; m.modFactor = 0.1;
  e.reset();
  e.fireInteractive(btn.id);
  eq(bank.resources, 100, 'interest is per-step, not per-click');
  e.doStep();
  eq(bank.resources, 110, 'interest applied on the tick');
});

test('modifier amount can be a formula over diagram variables', () => {
  const { d, e } = setup();
  d.params.bonus = 4;
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 1;
  const score = node(d, NodeType.POOL);
  const m = conn(d, s, score, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'pulse'; m.modFormula = 'bonus + 1';
  steps(e, 2);
  eq(score.resources, 10, '+5 (bonus+1) per firing over 2 steps');
});

test('formula modifier tracks a published state variable', () => {
  const { d, e } = setup();
  // gold pool grows 2/step and publishes 'gold'; tax pool gains gold*0.5
  // per step (rate-mode formula, factor read live each step).
  const s = node(d, NodeType.SOURCE);
  const gold = node(d, NodeType.POOL);
  conn(d, s, gold).rate = 2;
  const reg = conn(d, gold, gold, ConnectionType.STATE); reg.variableName = 'gold';
  const tax = node(d, NodeType.POOL);
  const m = conn(d, s, tax, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'pulse'; m.modFormula = 'gold * 0.5';
  steps(e, 3);
  // Variables hold last-step committed values: pulses see gold = 0, 2, 4.
  eq(tax.resources, 3, 'round(0)+round(1)+round(2) from the lagged gold value');
});

test('modFormula survives JSON round-trip', () => {
  const { d } = setup();
  const a = node(d, NodeType.POOL);
  const b = node(d, NodeType.POOL);
  const m = conn(d, a, b, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'pulse'; m.modFormula = 'round(gold * 0.1)';
  const json = JSON.parse(JSON.stringify(d.toJSON()));
  const d2 = new Diagram(); d2.loadJSON(json);
  const m2 = [...d2.connections.values()].find(c => c.modifier);
  assert(m2 && m2.modFormula === 'round(gold * 0.1)', 'formula preserved');
});

test('negative pulse modifier subtracts on each source firing', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 1;
  const hp = node(d, NodeType.POOL); hp.setCount(10);
  const m = conn(d, s, hp, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'pulse'; m.modFactor = -2;
  steps(e, 3);
  eq(hp.resources, 4, '10 - 2×3 firings');
});

test('delta modifier mirrors the source\'s change, not its value', () => {
  const { d, e } = setup();
  // A grows by 2/step from a source; B should also grow by 2/step (×1 change),
  // NOT by A's full value every step.
  const s = node(d, NodeType.SOURCE);
  const a = node(d, NodeType.POOL);
  conn(d, s, a).rate = 2;
  const b = node(d, NodeType.POOL);
  const m = conn(d, a, b, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'delta'; m.modFactor = 1;
  steps(e, 3);
  eq(a.resources, 6, 'A grew 2/step');
  eq(b.resources, 6, 'B tracked A\'s change 1:1');
});

test('a delta modifier switched off by its formula does not bank the change for later', () => {
  // The snapshot only moved on steps it applied, so the first step after a
  // factor of 0 applied every change since: a level jumped from 0 to 6.
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), xp = node(d, NodeType.POOL);
  conn(d, s, xp).rate = 1;
  const lvl = node(d, NodeType.POOL);
  const m = conn(d, xp, lvl, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'delta'; m.modFormula = 'step > 5 ? 1 : 0';
  steps(e, 7);
  eq(lvl.resources, 2, 'only the changes while on (steps 6 and 7)');
});

test('a register keeps updating after the diagram is reloaded, as undo and checkpoints do', () => {
  // The evaluation order was cached with the node objects themselves; a reload
  // made new nodes with the same ids, so the stale ones kept being evaluated.
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL); p.label = 'gold';
  conn(d, s, p).rate = 1;
  const r = node(d, NodeType.REGISTER); r.label = 'Score'; r.formula = 'gold * 10';
  conn(d, p, r, ConnectionType.STATE).variableName = 'gold';
  steps(e, 3);
  d.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  e.doStep();
  const live = [...d.nodes.values()].find(n => n.label === 'Score');
  const gold = [...d.nodes.values()].find(n => n.label === 'gold');
  eq(live.value, gold.resources * 10, 'the live register follows gold');
});

test('delta modifier scales the change and sees decreases', () => {
  const { d, e } = setup();
  // A drains by 1/step; B (×-1 of the change) should GROW by 1/step.
  const a = node(d, NodeType.POOL); a.setCount(10);
  const dr = node(d, NodeType.DRAIN);
  conn(d, a, dr).rate = 1;
  const b = node(d, NodeType.POOL);
  const m = conn(d, a, b, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'delta'; m.modFactor = -1;
  steps(e, 4);
  eq(a.resources, 6, 'A drained 1/step');
  eq(b.resources, 4, 'B grew by -1 × (-1 change) per step');
});

test('trigger fires the target only every Nth source firing', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10);
  const dr = node(d, NodeType.DRAIN);
  conn(d, a, dr).rate = 1;                          // A fires every step
  const c = node(d, NodeType.SOURCE); c.activation = ActivationMode.PASSIVE;
  const out = node(d, NodeType.POOL);
  conn(d, c, out).rate = 1;
  const t = conn(d, a, c, ConnectionType.STATE);
  t.trigger = true; t.triggerEvery = 3;
  steps(e, 6);
  eq(out.resources, 2, 'triggered on the 3rd and 6th firing only');
});

test('trigger chance 0 never propagates; 100 always does', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10);
  const dr = node(d, NodeType.DRAIN);
  conn(d, a, dr).rate = 1;
  const c = node(d, NodeType.SOURCE); c.activation = ActivationMode.PASSIVE;
  const out = node(d, NodeType.POOL);
  conn(d, c, out).rate = 1;
  const t = conn(d, a, c, ConnectionType.STATE);
  t.trigger = true; t.triggerChance = 0;
  steps(e, 3);
  eq(out.resources, 0, '0% chance: never triggers');
  t.triggerChance = 100;
  steps(e, 3);
  eq(out.resources, 3, '100% chance: triggers every firing');
});

test('activator between operator gates by inclusive range', () => {
  const { d, e } = setup();
  const g = node(d, NodeType.POOL); g.setCount(5);
  const a = node(d, NodeType.POOL); a.setCount(10);
  const b = node(d, NodeType.POOL);
  conn(d, a, b).rate = 1;
  const act = conn(d, g, a, ConnectionType.STATE);
  act.activator = true; act.actOperator = 'between'; act.actValue = 3; act.actValue2 = 7;
  steps(e, 1);
  eq(b.resources, 1, 'enabled while g(5) in 3..7');
  g.setCount(8);
  e.doStep();
  eq(b.resources, 1, 'disabled once g(8) leaves the range');
});

test('new connection fields survive JSON round-trip', () => {
  const { d } = setup();
  const a = node(d, NodeType.POOL);
  const b = node(d, NodeType.POOL);
  const t = conn(d, a, b, ConnectionType.STATE);
  t.trigger = true; t.triggerChance = 40; t.triggerEvery = 2;
  const m = conn(d, a, b, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'pulse'; m.modFactor = -2;
  const ac = conn(d, a, b, ConnectionType.STATE);
  ac.activator = true; ac.actOperator = 'between'; ac.actValue = 1; ac.actValue2 = 9;
  const json = JSON.parse(JSON.stringify(d.toJSON()));
  const d2 = new Diagram(); d2.loadJSON(json);
  const conns = [...d2.connections.values()];
  const t2 = conns.find(c => c.trigger);
  assert(t2 && t2.triggerChance === 40 && t2.triggerEvery === 2, 'trigger chance/every preserved');
  const m2 = conns.find(c => c.modifier);
  assert(m2 && m2.modMode === 'pulse' && m2.modFactor === -2, 'pulse modifier preserved');
  const a2 = conns.find(c => c.activator);
  assert(a2 && a2.actOperator === 'between' && a2.actValue === 1 && a2.actValue2 === 9, 'range activator preserved');
});

test('toJSON/loadJSON preserves limited source, queue, and modifier', () => {
  const { d } = setup();
  const s = node(d, NodeType.SOURCE); s.limited = true; s.setCount(7, s.resourceColor);
  const q = node(d, NodeType.QUEUE); q.processTime = 4;
  const m = conn(d, s, q, ConnectionType.STATE); m.modifier = true; m.modFactor = -0.5;
  const json = JSON.parse(JSON.stringify(d.toJSON()));
  const d2 = new Diagram(); d2.loadJSON(json);
  const s2 = [...d2.nodes.values()].find(n => n.type === NodeType.SOURCE);
  const q2 = [...d2.nodes.values()].find(n => n.type === NodeType.QUEUE);
  const m2 = [...d2.connections.values()].find(c => c.modifier);
  assert(s2 && s2.limited === true && s2.resources === 7, 'limited stock preserved');
  assert(q2 && q2.processTime === 4, 'queue process time preserved');
  assert(m2 && m2.modFactor === -0.5, 'modifier factor preserved');
});

console.log('\nMonte Carlo');

test('deterministic diagram gives identical stats across runs', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 5;
  const res = e.runMonteCarlo(5, 10);
  const pn = res.nodes.find(x => x.id === p.id);
  eq(pn.mean, 50, 'mean'); eq(pn.min, 50, 'min'); eq(pn.max, 50, 'max');
  assert(!res.nodes.find(x => x.type === NodeType.SOURCE), 'unlimited source not tracked');
});

test('a batch reports each node\'s spread over time (mean, p10, p50, p90 per sampled step)', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 3;
  const res = e.runMonteCarlo(4, 200);
  const b = res.nodes.find(x => x.id === p.id).bands;
  assert(b && b.steps.length >= 50 && b.steps.length <= 61, 'about 60 sampled steps: ' + (b && b.steps.length));
  eq(b.steps[0], 0, 'starts at step 0'); eq(b.steps[b.steps.length - 1], 200, 'ends at the last step');
  b.steps.forEach((st, i) => { eq(b.p50[i], 3 * st, 'p50 at ' + st); eq(b.mean[i], 3 * st, 'mean at ' + st); });

  // A run that ends early holds its last value for the rest of the band.
  const { d: d2, e: e2 } = setup();
  const s2 = node(d2, NodeType.SOURCE), p2 = node(d2, NodeType.POOL);
  conn(d2, s2, p2).rate = 1;
  p2.endEnabled = true; p2.endOperator = '>='; p2.endValue = 5;
  const b2 = e2.runMonteCarlo(3, 20).nodes.find(x => x.id === p2.id).bands;
  eq(b2.p90[b2.p90.length - 1], 5, 'held at the end value');
  // Ending between two sampled steps still holds the true end value.
  const { d: d4, e: e4 } = setup();
  const s4 = node(d4, NodeType.SOURCE), p4 = node(d4, NodeType.POOL);
  conn(d4, s4, p4).rate = 1;
  p4.endEnabled = true; p4.endOperator = '>='; p4.endValue = 5;
  const n4 = e4.runMonteCarlo(3, 200).nodes.find(x => x.id === p4.id);
  assert(!n4.bands.steps.includes(5), 'step 5 is not sampled');
  eq(n4.bands.p50[n4.bands.p50.length - 1], n4.p50, 'band ends on the table value');

  // A random node spreads: p10 <= p50 <= p90 everywhere, and they differ somewhere.
  const { d: d3, e: e3 } = setup();
  const s3 = node(d3, NodeType.SOURCE), p3 = node(d3, NodeType.POOL);
  const c3 = conn(d3, s3, p3); c3.rate = 1; c3.chance = 50;
  const b3 = e3.runMonteCarlo(200, 50, { seed: 'b' }).nodes.find(x => x.id === p3.id).bands;
  assert(b3.p10.every((v, i) => v <= b3.p50[i] && b3.p50[i] <= b3.p90[i]), 'ordered');
  assert(b3.p25.every((v, i) => b3.p10[i] <= v && v <= b3.p50[i] && b3.p50[i] <= b3.p75[i] && b3.p75[i] <= b3.p90[i]), 'the 50% band is inside the 80% one');
  const end = e3.runMonteCarlo(200, 50, { seed: 'b' }).nodes.find(x => x.id === p3.id);
  eq([b3.lo.at(-1), b3.hi.at(-1)].map(v => v.toFixed(9)).join(), [end.lo, end.hi].map(v => v.toFixed(9)).join(), 'the strip ends on the table\'s interval');
  assert(b3.p90[b3.p90.length - 1] > b3.p10[b3.p10.length - 1], 'spread at the end');
});

test('selecting outcome bins preserves trial identities, boundaries and held values', () => {
  const { groups } = SimEngine.histogram([4, 0, 1, 2], 2, true);
  eq(SimEngine.histogram([-1e308, 0, 1e308], 2, true).groups[1].join(','), '1,2', 'wide range');
  eq(JSON.stringify(groups), '[[1,2],[0,3]]', 'middle and max belong to upper bin');
  const series = [[1, 2], [3], [4], [1, 8, 9]];
  eq(SimEngine.seriesColumn(series, 2).join(','), '2,3,4,9', 'early stops held');
  const b = SimEngine.seriesBands([0, 1, 2], groups[1].map(i => series[i]));
  eq(b.mean.join(','), '1,5,5.5', 'same runs at every step');
  const { d, e } = setup();
  conn(d, node(d, NodeType.SOURCE), node(d, NodeType.POOL)).chance = 50;
  const n = e.runMonteCarlo(20, 10, { seed: 'pair', keepSeries: true }).nodes[0];
  eq(SimEngine.seriesColumn(n.series, 10).join(','), n.samples.join(','), 'trial order');
  eq(e.runMonteCarlo(2, 2).nodes[0].series, undefined, 'off by default');
  eq(e.runMonteCarlo(20, 10, { keepSeries: true, bandBudget: 1 }).nodes[0].series, undefined, 'budget enforced');
});

test('bands are left out when a batch would hold too many values', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  for (let i = 0; i < 40; i++) conn(d, s, node(d, NodeType.POOL)).rate = 1;
  const res = e.runMonteCarlo(50, 2);
  assert(res.nodes[0].bands && res.nodes[0].bands.steps.length === 3, 'short runs keep every step');
  const big = e.runMonteCarlo(50, 400, { bandBudget: 1e4 });
  eq(big.nodes[0].bands, undefined, 'over budget: no bands');
});

test('random diagram yields a spread around the expected mean', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p); c.rate = 1; c.chance = 50;
  const res = e.runMonteCarlo(60, 100);
  const pn = res.nodes.find(x => x.id === p.id);
  assert(pn.mean >= 35 && pn.mean <= 65, `~50 mean (got ${pn.mean})`);
  assert(pn.max > pn.min, 'runs vary');
});

test('Monte Carlo reports goal reach rate and end-step stats', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 5;
  p.endEnabled = true; p.endOperator = '>='; p.endValue = 12;
  const res = e.runMonteCarlo(10, 50);
  eq(res.endedRate, 1, 'always reaches the goal');
  assert(res.endStep && res.endStep.min === 3 && res.endStep.max === 3, 'ends at step 3 each run');
});

test('Monte Carlo time to goal counts every run, not only those that reached it', () => {
  const { e } = setup();
  const job = { runs: 10, maxSteps: 50, seed: null, tracked: [], bandSteps: [] };
  const ends = [6, 1, null, 3, 5, null, 2, 4, null, null];
  const res = e._mcSummary(job, ends.map(end => ({ vals: [], end, series: null })));
  eq(res.endBy.p50, 5, 'half of all 10 runs reached it by step 5');
  eq(res.endBy.p90, null, 'only 6 of 10 reached it, so no 90% step');
  eq(res.endSteps.join(','), '1,2,3,4,5,6', 'sorted end steps of the runs that reached it');
  // Runs ranked 2 to 9 of 10 bound the median at 95%; rank 9 never got there.
  eq(goalSummary(res), 'Goal reached in 60% of runs. Half of all runs reach it by step 5 (95% interval: step 2 to over 50);'
    + ' 90% do not within 50 steps. Among those that reached it: mean step 3.5, min 1, max 6.', 'summary text');
});

test('quantileRanks bounds a quantile by run ranks (distribution-free)', () => {
  const r = quantileRanks(100, 0.5);
  eq(`${r.lo},${r.hi}`, '40,61', 'the textbook ranks for a median of 100');
  const small = quantileRanks(3, 0.5);
  eq(`${small.lo},${small.hi}`, '0,4', 'three runs cannot bound a median from either side');
  const big = quantileRanks(100000, 0.99);
  assert(big.lo > 98900 && big.lo < 99000 && big.hi > 99000 && big.hi < 99100, `no underflow at 100000 runs (${big.lo},${big.hi})`);
});

test('time to goal: the 90% and 99% steps come with intervals that hold the true value', () => {
  // A 10% drop each step: P(by step k) = 1 - 0.9^k, so 90% by step 22, 99% by 44.
  const { d, e } = setup();
  const r = node(d, NodeType.REGISTER); r.label = 'got';
  r.formula = 'step >= 1 and random() < 0.1 ? 1 : 0';
  r.endEnabled = true; r.endOperator = '>='; r.endValue = 1;
  const res = e.runMonteCarlo(2000, 200, { seed: 'drop' });
  const [l90, h90] = res.endBy.ci.p90, [l99, h99] = res.endBy.ci.p99;
  assert(l90 <= 22 && 22 <= h90 && l90 < h90, `p90 ${res.endBy.p90} in ${l90}..${h90}`);
  assert(l99 <= 44 && 44 <= h99, `p99 ${res.endBy.p99} in ${l99}..${h99}`);
  assert(goalSummary(res).includes(`99% reach it by step ${res.endBy.p99}`), goalSummary(res));
});

test('Monte Carlo splits runs by the goal that ended them', () => {
  const { d, e } = setup();
  const job = { runs: 10, maxSteps: 50, seed: null, tracked: [], bandSteps: [],
    goals: [{ id: 'w', label: 'Win' }, { id: 'l', label: 'Lose' }] };
  const t = (end, endNode) => ({ vals: [], end, endNode, series: null });
  const res = e._mcSummary(job, [t(4, 'w'), t(9, 'w'), t(6, 'w'), t(2, 'l'), t(3, 'l'),
    t(null, null), t(5, 'w'), t(7, 'w'), t(8, 'w'), t(1, 'l')]);
  eq(res.goals.map(g => `${g.label} ${g.rate} ${g.p50}`).join('; '), 'Win 0.6 6; Lose 0.3 2', 'rate and median step per goal');
  eq(goalSummary(res), 'Goal reached in 90% of runs. Half of all runs reach it by step 5 (95% interval: step 2 to 9); 90% reach it by step 9 (95% interval: step 7 to over 50).'
    + ' Among those that reached it: mean step 5, min 1, max 9. By goal: Win 60% (median step 6), Lose 30% (median step 2), none 10%.', 'summary names each goal');
  // A real run records which node ended it.
  const s = node(d, NodeType.SOURCE), w = node(d, NodeType.POOL), l = node(d, NodeType.POOL);
  w.label = 'Win'; l.label = 'Lose';
  conn(d, s, w).rate = 1; conn(d, s, l).rate = 2;
  w.endEnabled = l.endEnabled = true; w.endOperator = l.endOperator = '>='; w.endValue = 10; l.endValue = 4;
  const real = e.runMonteCarlo(5, 50);
  eq(real.goals.map(g => `${g.label} ${g.rate}`).join('; '), 'Win 0; Lose 1', 'Lose always comes first');
});

test('a goal reached on the same step as another counts as a tie, not as the first one created', () => {
  // _checkEnd stopped at the first node in creation order, so a symmetric race
  // read about 60:40 for whichever goal was made first.
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), w = node(d, NodeType.POOL), l = node(d, NodeType.POOL);
  w.label = 'Win'; l.label = 'Lose';
  conn(d, s, w).rate = 1; conn(d, s, l).rate = 1;
  for (const g of [w, l]) { g.endEnabled = true; g.endOperator = '>='; g.endValue = 3; }
  e.reset(); for (let i = 0; i < 5 && !e.ended; i++) e.doStep();
  eq(e.ended && e.ended.tied && e.ended.tied.map(t => t.label).join(','), 'Win,Lose', 'both goals named');
  const res = e.runMonteCarlo(4, 10);
  eq(res.goals.map(g => g.rate).join(','), '0,0', 'neither goal wins a tie');
  eq(res.tieRate, 1, 'every run tied');
  assert(goalSummary(res).includes('tie 100%'), goalSummary(res));
});

test('a milestone tallies first, held and longest without touching the run', () => {
  const build = () => {
    const { d, e } = setup();
    const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL), dr = node(d, NodeType.DRAIN);
    conn(d, s, p).rate = 1;
    const out = conn(d, p, dr); out.rate = 6; out.interval = 6;   // 1 a step, emptied every sixth
    return { d, e, p };
  };
  const a = build(), b = build();
  b.p.markEnabled = true; b.p.markValue = 4;
  a.e.reset(); b.e.reset();
  const on = [];
  for (let i = 1; i <= 20; i++) { a.e.doStep(); b.e.doStep(); on.push(b.p.resources >= 4); eq(b.p.resources, a.p.resources, 'same run with and without'); }
  const m = b.e.markOf(b.p), longest = Math.max(...on.map(v => (v ? 1 : 0)).join('').split('0').map(x => x.length));
  assert(on.includes(true) && on.lastIndexOf(false) > on.indexOf(true), 'the value comes and goes');
  eq(m.first, on.indexOf(true) + 1, 'first step'); eq(m.held, on.filter(Boolean).length, 'steps held'); eq(m.longest, longest, 'longest stretch');
  // Checkpoints carry it, an edit starts it over, Reset clears it.
  const cp = b.e.captureState(); steps(b.e, 5); b.e.restoreState(cp);
  const p = b.d.nodes.get(b.p.id);
  eq(JSON.stringify(b.e.markOf(p)), JSON.stringify(m), 'restored with the checkpoint');
  p.markValue = 1; assert(b.e.markOf(p) === null, 'an edited milestone has no tally yet');
  b.e.doStep(); eq(b.e.markOf(p).since, 20, 'and counts from the edit');
  b.e.reset(); eq(b.e.markOf(p).held, 0, 'cleared by Reset');
  p.markOperator = '<'; b.e.doStep(); eq(b.e.markOf(p).first, 0, 'true before the first step counts as the start');
  b.e.reset(); p.setCount(3); eq(b.e.markOf(p).first, null, 'read fresh after an edit at rest');
  b.e.doStep(); eq(b.e.markOf(p).first, null, 'and the run starts from the edited amount');
});

test('a batch reports how often, when and for how long a milestone held', () => {
  const { e } = setup();
  const job = { runs: 4, maxSteps: 50, seed: 's', tracked: [], bandSteps: [], marks: [{ id: 'a', label: 'Shop', op: '<', value: 1 }] };
  const run = (...m) => ({ vals: [], end: null, endNode: null, series: null, marks: [m] });
  const res = e._mcSummary(job, [run(5, 0.2, 3), run(null, 0, 0), run(9, 0.4, 10), run(null, 0, 0)]);
  eq(markRows(res)[0].join(' | '), 'Shop < 1 | 50% | step 9 | 15% of steps | 0 | 10', 'the row');
  eq(markRows(e._mcSummary(job, [run(5, 0.2, 3), run(null, 0, 0), run(null, 0, 0), run(null, 0, 0)]))[0][2], 'not by 50', 'fewer than half got there');
  const { d, e: live } = setup();
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL); conn(d, s, p).rate = 1;
  p.markEnabled = true; p.markValue = 5; p.endEnabled = true; p.endValue = 10;
  const real = live.runMonteCarlo(6, 100, { seed: 'x' });
  eq(markRows(real)[0].slice(1).join(' | '), '100% | step 5 | 60% of steps | 6 | 6', 'counts within the run, which the goal ended at 10');
  assert(!live.marks.size, 'the live run is untouched');
});

test('milestones join sweeps, sensitivity and comparisons, paired run by run', () => {
  const batch = (rate, value = 1) => {
    const { d, e } = setup();
    const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL), dr = node(d, NodeType.DRAIN);
    p.setCount(5); p.label = 'Shop'; p.markEnabled = true; p.markOperator = '<='; p.markValue = value; p.id = 'shop'; d.nodes.clear(); for (const n of [s, p, dr]) d.addNode(n);
    s.id = 'in'; dr.id = 'out'; d.nodes.clear(); for (const n of [s, p, dr]) d.addNode(n);
    conn(d, s, p).rate = rate; const out = conn(d, p, dr); out.rateMode = 'dice'; out.dice = '1d4';
    return e.runMonteCarlo(30, 40, { seed: 'x' });
  };
  const slow = batch(1), fast = batch(3), rows = markMetrics(slow);
  eq(rows.map(r => r.label).join('; '), 'Shop <= 1 reached (%); Shop <= 1 held (% of steps); Shop <= 1 longest stretch', 'three measures');
  eq(sensitivityRows(slow, 40).slice(-3).map(r => r.label).join(), rows.map(r => r.label).join(), 'the same rows everywhere');
  for (const r of rows) eq(r.of(slow).length, 30, 'one value per run');
  const pd = pairedDiff(rows[1].of(slow), rows[1].of(fast));
  assert(pd.sign === -1, 'restocking faster clearly shortens the shortage');
  const all = rows[0].stat(slow);
  assert(all.mean === 100 && all.lo > 80 && all.lo < 95 && all.hi === 100, `30 of 30 runs is not certainty (${JSON.stringify(all)})`);
  eq(rows[0].of(batch(1, 2)), null, 'another threshold is another milestone');
  eq(pairedDiff(rows[0].of(slow), rows[0].of(batch(1, 2))), null, 'so the two are not compared');
});

test("cli --sweep and its grid carry milestones", () => {
  const { spawnSync } = require('child_process');
  const path = require('path'), fs = require('fs'), os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-mark-')), 'm.econ');
  fs.writeFileSync(f, 'param restock = 1\nparam ask = 2\nsource Truck\npool Shop = 6 milestone <= 0\ndrain Sold\nTruck -> Shop : (restock)\nShop -> Sold : (randomInt(1, ask))\n');
  const cli = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, '--runs', '20', '--steps', '30', '--seed', 's', ...a], { encoding: 'utf8' });
  const txt = cli('--sweep', 'restock=1:3:2');
  assert(/Milestones; mean and 95% interval/.test(txt.stdout) && /Shop <= 0 longest stretch/.test(txt.stdout), txt.stdout + txt.stderr);
  const csv = cli('--sweep', 'restock=1:3:2', '--csv').stdout.split('\n');
  assert(csv[0].includes('Shop <= 0 reached (%)_mean') && csv[0].split(',').length === csv[1].split(',').length, csv[0]);
  const grid = cli('--sweep', 'restock=1:3:2', '--sweep', 'ask=2:4:2').stdout;
  eq((grid.match(/Shop <= 0 reached \(%\)/g) || []).length, 2, 'a grid table and its interaction');
});

test('a goal already met at step 0 ends a batch run at step 0', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL);
  p.endEnabled = true; p.endOperator = '<='; p.endValue = 0;
  const res = e.runMonteCarlo(5, 10);
  eq(res.endedRate, 1, 'every run counts as reaching it');
  eq(res.endStep.max, 0, 'at step 0');
});

test('goal shares below one percent are not shown as 0%', () => {
  const { e } = setup();
  const job = { runs: 1000, maxSteps: 50, seed: null, tracked: [], bandSteps: [] };
  const trials = Array.from({ length: 1000 }, (_, i) => ({ vals: [], end: i < 4 ? 7 : null, series: null }));
  assert(goalSummary(e._mcSummary(job, trials)).startsWith('Goal reached in 0.4% of runs.'), goalSummary(e._mcSummary(job, trials)));
});

test('medians and percentiles use one convention everywhere', () => {
  // Nearest rank: the p-th percentile is the smallest value with at least p of
  // the samples at or below it, the same rule as "half of all runs by step".
  const { e } = setup();
  const xs = Array.from({ length: 100 }, (_, i) => i + 1);
  const st = e._stats(xs);
  eq(`${st.p10} ${st.p50} ${st.p90}`, '10 50 90', '1..100');
  eq(e._stats([0, 100]).p50, 0, 'median of two is the lower');
});

test('a batch mean interval uses the t distribution, so small batches are not overconfident', () => {
  // mean +/- z*sd/sqrt(n) at 3 runs flagged about 1 in 9 correct checks instead of 1 in 1000.
  const { e } = setup();
  const st = e._stats([1, 2, 6]);
  // mean 3, sd sqrt(7), t(0.975, 2) = 4.303
  assert(Math.abs(st.lo - (3 - 4.3027 * Math.sqrt(7) / Math.sqrt(3))) < 1e-3, `lo ${st.lo}`);
  const [avg] = summarizeAverages([parseAssertion('on average: x = 3')], [[{ value: 1 }], [{ value: 2 }], [{ value: 6 }]]);
  assert(Math.abs(avg.hi - (3 + 31.599 * Math.sqrt(7) / Math.sqrt(3))) < 0.01, `99.9% hi ${avg.hi}`);
  // Every run the same: the check fails but says why it may be a rare outcome.
  const [same] = summarizeAverages([parseAssertion('on average: x = 0.5')], Array.from({ length: 100 }, () => [{ value: 0 }]));
  assert(!same.pass && /every run gave 0/.test(same.detail), same.detail);
});

test('a percentile needs enough runs to be bounded on both sides', () => {
  eq([0.01, 0.05, 0.1, 0.5, 0.9, 0.95, 0.99].map(tailRuns).join(), '368,72,36,6,36,72,368', 'runs needed');
  // The same line quantileRanks draws: one run fewer leaves a side open.
  for (const p of [0.01, 0.05, 0.1, 0.5, 0.9, 0.95, 0.99]) {
    const open = n => { const r = quantileRanks(n, p); return r.lo < 1 || r.hi > n; };
    assert(!open(tailRuns(p)) && open(tailRuns(p) - 1), `p${p * 100}`);
  }
});

test('a rare loss with a median of zero says how few runs its mean rests on', () => {
  const { e } = setup(), of = (n, k, v = 50) => e._stats([...Array(n - k).fill(0), ...Array(k).fill(v)]);
  const rare = of(1000, 6);
  eq([rare.p50, rare.p90, rare.p99, rare.max, rare.mean].join(), '0,0,0,50,0.3', 'only the max and the mean show it');
  eq(JSON.stringify(meanReadout(rare)), '{"text":"0.06027 to 0.5397","note":"6/1000 not 0"}', 'six runs decide it');
  eq(meanReadout(of(1000, 10)).note, '', 'ten is enough');
  eq(meanReadout(of(8, 3)).note, '3/8 not 0', 'few of a small batch');
  eq(meanReadout(e._stats([1, 2, 3, 4, 5])).note, '', 'values that all differ have no rare one');
});

test('no variation is not proof of no chance, and no draw is', () => {
  const batch = (src, runs, seed = 's') => { const d = new Diagram(); d.loadJSON(dslParse(src)); return new SimEngine(d).runMonteCarlo(runs, 10, { seed }); };
  const lost = res => meanReadout(res.nodes[0], res.drew).text;
  const unseen = batch('source Storm\npool Lost\nStorm -> Lost : 50 chance=0.05', 60);
  assert(unseen.drew && lost(unseen) === 'same in 60/60', lost(unseen));
  assert(/^Same in all 60 runs at the recorded steps\. .* up to 4\.87% of runs/.test(sameSummary(unseen)), sameSummary(unseen));
  // The same setup with more runs: the loss was there all along.
  assert(batch('source Storm\npool Lost\nStorm -> Lost : 50 chance=0.05', 1000).nodes[0].apart > 0, 'it shows up');
  const fixed = batch('source A\npool X\nA -> X : 2', 60);
  assert(!fixed.drew && lost(fixed) === 'exact' && /Nothing in it was left to chance/.test(sameSummary(fixed)), lost(fixed));
  assert(batch('source A\npool X\nA -> X : 2', 5, '').drew, 'without a seed there is no telling');
  eq(lost(batch('source A\npool X\nA -> X : 1d6', 1)), 'n/a', 'one run has no interval');
  // Alike at every sampled step, yet the runs got there at different times.
  for (const goal of ['goal', 'cap=3 milestone']) {
    const d = new Diagram(); d.loadJSON(dslParse(`source A\npool Gold ${goal} >= 3\nA -> Gold : 1 chance=50`));
    eq(sameSummary(new SimEngine(d).runMonteCarlo(100, 1000, { seed: 's' })), 'No variation across runs at the recorded steps.', goal);
  }
  assert(batch('source A\npool X\nA -> X : 1d1', 5).drew, 'a die with one side still draws');
  const off = SimEngine.use({ onStepEnd() {} });
  assert(batch('source A\npool X\nA -> X : 2', 5).drew, 'a plugin may bring its own chance'); off();
});

test('runs that agree have no interval on the chart, and no rounding noise', () => {
  const b = SimEngine.seriesBands([0, 1, 2], Array.from({ length: 50 }, (_, i) => [0, 0.1, i % 2]));
  eq([b.lo, b.hi, b.mean].map(q => q.slice(0, 2).join()).join('|'), '0,0.1|0,0.1|0,0.1', 'step 0 is known, not doubted');
  assert(b.lo[2] < 0.5 && b.hi[2] > 0.5, 'a real spread keeps its interval');
  const { e } = setup(), s = e._stats(Array(100).fill(0.1));
  eq(`${s.mean} ${s.sd}`, '0.1 0', 'a constant');
});

test('a share interval is exactly 0 or 1 at the edges, not float noise', () => {
  const { e } = setup();
  const none = e._stats(new Array(200).fill(0)), all = e._stats(new Array(200).fill(1));
  eq(none.lo, 0, 'no hits: low end is 0'); eq(all.hi, 1, 'all hits: high end is 1');
});

test('Monte Carlo returns raw samples for distribution charts', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p); c.rate = 1; c.chance = 50;
  const res = e.runMonteCarlo(20, 30);
  const pn = res.nodes.find(x => x.id === p.id);
  eq(pn.samples.length, 20, 'one sample per run');
  assert(pn.samples.every(v => v >= 0 && v <= 30), 'samples within plausible range');
});

test('histogram buckets samples between min and max', () => {
  const h = SimEngine.histogram([0, 1, 1, 2, 2, 2, 10], 5);
  eq(h.lo, 0, 'lo'); eq(h.hi, 10, 'hi');
  eq(h.counts.reduce((a, b) => a + b, 0), 7, 'all samples bucketed');
  eq(h.counts[4], 1, 'max lands in the last bin');
  const flat = SimEngine.histogram([4, 4, 4], 5);
  eq(flat.counts[0], 3, 'identical samples collapse into one bin');
  eq(SimEngine.histogram([], 5).counts.length, 0, 'empty input → empty histogram');
});

test('Monte Carlo does not disturb the live diagram', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL); p.setCount(7);
  conn(d, s, p).rate = 5;
  e.runMonteCarlo(10, 20);
  eq(p.resources, 7, 'live pool untouched');
  eq(e.step, 0, 'live engine step untouched');
});

// ── Pull mode ────────────────────────────────────────────────────────────────
console.log('\nPull mode');

test('a pull pool draws from a provider pool (no double flow)', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10);
  const b = node(d, NodeType.POOL); b.flowMode = 'pull';
  conn(d, a, b).rate = 3;
  steps(e, 1);
  eq(b.resources, 3, 'B pulled exactly its rate (not 6)');
  eq(a.resources, 7, 'provider reduced by the pulled amount');
});

test('a pull drain consumes from an infinite source', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const dr = node(d, NodeType.DRAIN); dr.flowMode = 'pull';
  conn(d, s, dr).rate = 2;
  steps(e, 3);
  eq(dr.drained, 6, 'drain pulled 2 per step');
});

test('pull-all is atomic — nothing moves unless every provider can supply', () => {
  const { d, e } = setup();
  const a1 = node(d, NodeType.POOL); a1.setCount(1);
  const a2 = node(d, NodeType.POOL); a2.setCount(10);
  const b = node(d, NodeType.POOL); b.flowMode = 'pull'; b.pullPolicy = 'all';
  conn(d, a1, b).rate = 3;
  conn(d, a2, b).rate = 3;
  steps(e, 1);
  eq(b.resources, 0, 'A1 cannot supply 3, so pull-all takes nothing');
  eq(a2.resources, 10, 'A2 untouched');
});

test('pull-any takes what is available from each provider', () => {
  const { d, e } = setup();
  const a1 = node(d, NodeType.POOL); a1.setCount(1);
  const a2 = node(d, NodeType.POOL); a2.setCount(10);
  const b = node(d, NodeType.POOL); b.flowMode = 'pull'; b.pullPolicy = 'any';
  conn(d, a1, b).rate = 3;
  conn(d, a2, b).rate = 3;
  steps(e, 1);
  eq(b.resources, 4, 'took 1 from A1 and 3 from A2');
});

test('a pull pool still pushes its own (source-driven) outgoing', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10);
  const b = node(d, NodeType.POOL); b.setCount(5); b.flowMode = 'pull';
  const c = node(d, NodeType.POOL);
  conn(d, a, b).rate = 3;   // pulled by B
  conn(d, b, c).rate = 2;   // pushed by B (C is push-mode)
  steps(e, 1);
  eq(c.resources, 2, 'B pushed 2 to C from its starting stock');
  eq(b.resources, 6, 'B = 5 - 2 pushed + 3 pulled');
});

test('pull respects the pulling node capacity', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(100);
  const b = node(d, NodeType.POOL); b.flowMode = 'pull'; b.capacity = 4;
  conn(d, a, b).rate = 10;
  steps(e, 1);
  eq(b.resources, 4, 'capped at capacity');
  eq(a.resources, 96, 'only the accepted amount left the provider');
});

test('pull nodes sharing a short pool split it evenly', () => {
  // The first puller to fire took the whole stock, so creation order decided.
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(6);
  const b = node(d, NodeType.POOL); b.flowMode = 'pull';
  const c = node(d, NodeType.POOL); c.flowMode = 'pull';
  conn(d, a, b).rate = 5; conn(d, a, c).rate = 5;
  steps(e, 1);
  eq(b.resources, 3, 'B gets half'); eq(c.resources, 3, 'C gets half');
});

test('pull nodes sharing a pool fed one unit a step take turns', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
  const a = node(d, NodeType.DRAIN); a.flowMode = 'pull';
  const b = node(d, NodeType.DRAIN); b.flowMode = 'pull';
  conn(d, s, p).rate = 1; conn(d, p, a).rate = 1; conn(d, p, b).rate = 1;
  steps(e, 100);
  assert(a.drained > 0 && Math.abs(a.drained - b.drained) <= 1, `A ${a.drained} B ${b.drained}`);
});

test('fair split: filled requests do not skew the next turn, including after restore', () => {
  for (const policy of ['push', 'pull']) {
    const { d, e } = setup();
    const stock = node(d, NodeType.POOL);
    const targets = [1, 3, 3].map(rate => {
      const t = node(d, NodeType.POOL);
      t.flowMode = policy;
      conn(d, stock, t).rate = rate;
      return t.id;
    });
    e.reset();
    let run = e;
    for (let i = 1; i <= 12; i++) {
      run.diagram.nodes.get(stock.id).setCount(4);
      run.doStep();
      const [small, left, right] = targets.map(id => run.diagram.nodes.get(id).resources);
      eq(small, i);
      eq(left + right, i * 3);
      assert(Math.abs(left - right) <= 1, policy + ' step ' + i);
      if (i === 5) {
        run = new SimEngine(new Diagram());
        run.restoreState(e.captureState());
      }
    }
  }
});

test('fair split: each remaining request gets at most one extra before another turn', () => {
  const { e } = setup();
  const first = e._fairAllocate(6, [2, 2, 3, 3], 'group');
  const second = e._fairAllocate(6, [2, 2, 3, 3], 'group');
  eq(first.join(), '2,2,1,1');
  eq(second.join(), '1,1,2,2');
  eq(e._fairAllocate(5, [5, 2, 5], 'other').join(), '2,2,1');
});

test('pull-all nodes sharing a short pool: the one that cannot be filled takes nothing', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(4);
  const b = node(d, NodeType.POOL); b.flowMode = 'pull'; b.pullPolicy = 'all';
  const c = node(d, NodeType.POOL); c.flowMode = 'pull';
  conn(d, a, b).rate = 3; conn(d, a, c).rate = 3;
  steps(e, 1);
  // A fair split is 2 and 2. B needs all 3 or nothing, so it backs out and C
  // gets its full rate.
  eq(b.resources, 0, 'B all-or-nothing'); eq(c.resources, 3, 'C gets its rate'); eq(a.resources, 1, 'stock kept');
});

test('pull-all stays all-or-nothing when only one of its providers is shared', () => {
  const { d, e } = setup();
  const own = node(d, NodeType.POOL); own.setCount(10);
  const shared = node(d, NodeType.POOL); shared.setCount(4);
  const b = node(d, NodeType.POOL); b.flowMode = 'pull'; b.pullPolicy = 'all';
  const c = node(d, NodeType.POOL); c.flowMode = 'pull';
  conn(d, own, b).rate = 2; conn(d, shared, b).rate = 3; conn(d, shared, c).rate = 3;
  steps(e, 1);
  eq(b.resources, 0, 'B backs out of both'); eq(own.resources, 10, 'its own provider is untouched');
});

test('pull-all backing out of a shared pool also skips its infinite source', () => {
  const { d, e } = setup();
  const src = node(d, NodeType.SOURCE);
  const shared = node(d, NodeType.POOL); shared.setCount(4);
  const b = node(d, NodeType.POOL); b.flowMode = 'pull'; b.pullPolicy = 'all';
  const c = node(d, NodeType.POOL); c.flowMode = 'pull';
  conn(d, src, b).rate = 2; conn(d, shared, b).rate = 3; conn(d, shared, c).rate = 3;
  steps(e, 1);
  eq(b.resources, 0, 'B takes nothing'); eq(src.produced, 0, 'the source produced nothing');
});

// ── P2: reverse triggers ─────────────────────────────────────────────────────
console.log('\nReverse triggers');

test('reverse trigger fires when a pool is empty (source fails)', () => {
  const { d, e } = setup();
  const empty = node(d, NodeType.POOL);   // starts with 0 resources — always fails
  const sink = node(d, NodeType.POOL);
  // Normal outgoing resource connection (goes nowhere useful, just keeps pool auto)
  const marker = node(d, NodeType.DRAIN);
  conn(d, empty, marker).rate = 1;
  // Passive target fired only on failure of empty
  const alert = node(d, NodeType.POOL); alert.setCount(10);
  alert.activation = ActivationMode.PASSIVE;
  const tgt = node(d, NodeType.DRAIN);
  conn(d, alert, tgt).rate = 1;
  const rc = conn(d, empty, alert, ConnectionType.STATE);
  rc.reverseTrigger = true;
  steps(e, 1);
  eq(tgt.drained, 1, 'passive alert node fired because pool was empty');
});

test('reverse trigger does NOT fire when source successfully acts', () => {
  const { d, e } = setup();
  const pool = node(d, NodeType.POOL); pool.setCount(10);
  const sink = node(d, NodeType.DRAIN);
  conn(d, pool, sink).rate = 1;
  const passive = node(d, NodeType.POOL); passive.setCount(5);
  passive.activation = ActivationMode.PASSIVE;
  const pSink = node(d, NodeType.DRAIN);
  conn(d, passive, pSink).rate = 1;
  const rc = conn(d, pool, passive, ConnectionType.STATE);
  rc.reverseTrigger = true;
  steps(e, 1);
  eq(pSink.drained, 0, 'passive not triggered when source succeeded');
  eq(sink.drained, 1, 'source did fire normally');
});

// ── P2: conditions referencing variables ─────────────────────────────────────
console.log('\nCondition over variable');

test('condition can compare against a named diagram variable', () => {
  const { d, e } = setup();
  // Use diagram.params as the simplest way to put a constant into variables.
  d.params['level'] = 8;
  const src = node(d, NodeType.SOURCE);
  const pool = node(d, NodeType.POOL);
  const rc = conn(d, src, pool); rc.rate = 3;
  rc.condEnabled = true; rc.condRefMode = 'variable'; rc.condVariable = 'level';
  rc.condOperator = '>='; rc.condValue = 5;
  steps(e, 1);
  eq(pool.resources, 3, 'fires when level(8) >= 5');
});

test('condition over variable blocks flow when variable is too low', () => {
  const { d, e } = setup();
  const src = node(d, NodeType.SOURCE);
  const pool = node(d, NodeType.POOL);
  // Variable 'lvl' stays at 0 (no state conn sets it)
  const rc = conn(d, src, pool); rc.rate = 5;
  rc.condEnabled = true; rc.condRefMode = 'variable'; rc.condVariable = 'lvl';
  rc.condOperator = '>='; rc.condValue = 10;
  steps(e, 3);
  eq(pool.resources, 0, 'blocked — lvl not set (defaults to 0 < 10)');
});

test('a condition can be any formula, and fires while it is nonzero', () => {
  // Conditions took only "var op number", so "a + b >= 1" needed a helper register.
  const { d, e } = setup();
  d.params = { a: 0, b: 1 };
  const src = node(d, NodeType.SOURCE);
  const pool = node(d, NodeType.POOL);
  const rc = conn(d, src, pool); rc.rate = 2;
  rc.condEnabled = true; rc.condRefMode = 'formula'; rc.condFormula = 'a + b >= 1 and step <= 2';
  steps(e, 4);
  eq(pool.resources, 4, 'fires on steps 1 and 2 only');
  const back = new Diagram(); back.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  eq([...back.connections.values()][0].condFormula, 'a + b >= 1 and step <= 2', 'condFormula survives JSON');
  const used = componentParams([], [{ condRefMode: 'formula', condFormula: 'a * 2 > 1' }], { a: 1, z: 2 });
  eq(Object.keys(used).join(), 'a', 'a component carries the params its condition reads');
});

test('if= in .econ takes a formula, and the old "var op n" form is unchanged', () => {
  const src = 'source S @ 0,0\npool P @ 100,0\nS -> P : 1 if="a + b >= 1"\nS -> P : 2 if="gold < 5"\n';
  const d = new Diagram(); d.loadJSON(dslParse(src));
  const [f, old] = [...d.connections.values()];
  eq(`${f.condRefMode}|${f.condFormula}`, 'formula|a + b >= 1', 'a formula condition');
  eq(`${old.condRefMode}|${old.condVariable}|${old.condOperator}|${old.condValue}`, 'variable|gold|<|5', 'the old form');
  const text = dslSerialize(d.toJSON());
  assert(text.includes('if="a + b >= 1"') && text.includes('if="gold < 5"'), `round-trips: ${text}`);
  let threw = false;
  try { dslParse('source S @ 0,0\npool P @ 100,0\nS -> P : 1 if="a +"\n'); } catch { threw = true; }
  assert(threw, 'an unparseable condition is an error');
});

// ── P2: diagram params seeded into variables ─────────────────────────────────
console.log('\nDiagram params');

test('diagram.params constants are available in register formulas', () => {
  const { d, e } = setup();
  d.params['rate'] = 7;
  const reg = node(d, NodeType.REGISTER); reg.formula = 'rate * 2';
  steps(e, 1);
  eq(reg.value, 14, 'register reads diagram param');
});

test('deleting a param or variable takes it out of the shared store', () => {
  const { d, e } = setup();
  d.params['boost'] = 5;
  d.customVars = [{ name: 'jitter', kind: 'array', values: [2], dist: 'uniform', update: 'step', value: 2 }];
  const src = node(d, NodeType.SOURCE);
  const pool = node(d, NodeType.POOL);
  const c = conn(d, src, pool); c.rateMode = RateMode.FORMULA; c.formula = 'boost + jitter';
  steps(e, 3);
  eq(pool.resources, 21, '7 per step while both are defined');

  // The user deletes both mid-run. Variables commit at the end of a tick
  // (CONCEPTS.md "one-step lag"), so the step already in flight still sees the
  // old values and everything after it sees nothing.
  delete d.params['boost'];
  d.customVars = [];
  e.doStep();
  eq('boost' in d.variables, false, 'deleted param dropped from the store');
  eq('jitter' in d.variables, false, 'deleted variable dropped from the store');
  e.doStep(); e.doStep();
  eq(pool.resources, 28, 'flow stops once the lagged step has passed');
});

test('renaming a param does not leave the old name resolvable', () => {
  const { d, e } = setup();
  d.params['rate_a'] = 3;
  const src = node(d, NodeType.SOURCE);
  const pool = node(d, NodeType.POOL);
  const c = conn(d, src, pool); c.rateMode = RateMode.FORMULA; c.formula = 'rate_a';
  steps(e, 1);
  eq(d.variables['rate_a'], 3, 'old name live before the rename');
  d.params = { rate_b: 3 };
  e.doStep();
  eq('rate_a' in d.variables, false, 'old name gone, so a stale formula cannot silently keep working');
  eq(d.variables['rate_b'], 3, 'new name live');
});

test('pruning the store leaves live register labels alone', () => {
  const { d, e } = setup();
  const pool = node(d, NodeType.POOL); pool.label = 'Gold'; pool.setCount(4);
  const reg = node(d, NodeType.REGISTER); reg.label = 'Score'; reg.formula = 'gold * 2';
  conn(d, pool, reg, ConnectionType.STATE).variableName = 'gold';
  steps(e, 2);
  eq(d.variables['Score'], 8, 'register publishes under its own label');
  e.doStep();
  eq(d.variables['Score'], 8, 'and survives the prune on later steps');

  // A register that is removed should still fall out of the store.
  d.removeNode(reg.id);
  e.doStep();
  eq('Score' in d.variables, false, 'deleted register label pruned');
});

// ── P2: distribution rate mode ───────────────────────────────────────────────
console.log('\nDistribution rates');

test('normal distribution produces non-negative integers near mean', () => {
  let sum = 0;
  for (let i = 0; i < 200; i++) sum += sampleDist('normal', 10, 1);
  const mean = sum / 200;
  assert(mean >= 8 && mean <= 12, `normal(10,1) mean ~10 (got ${mean.toFixed(2)})`);
});

test('uniform distribution stays in [min,max]', () => {
  withRandom(0, () => eq(sampleDist('uniform', 3, 8), 3, 'min at r=0'));
  withRandom(0.9999, () => {
    const v = sampleDist('uniform', 3, 8);
    assert(v >= 3 && v <= 8, `uniform in range (got ${v})`);
  });
});

test('uniform over whole bounds gives every value the same chance', () => {
  // Rounding a continuous draw gave the two ends half the weight of the rest.
  SimRandom.seed('uni');
  const n = 60000, counts = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) counts[sampleDist('uniform', 1, 6)]++;
  SimRandom.seed(null);
  eq(counts[0], 0, 'never below min');
  for (let f = 1; f <= 6; f++) assert(Math.abs(counts[f] / n - 1 / 6) < 0.01, `face ${f}: ${(counts[f] / n).toFixed(4)}`);
});

test('distribution draws keep their mean when it is fractional', () => {
  // Rounding each draw to a whole number pulled small means toward 0.
  SimRandom.seed('dist');
  const mean = (type, a, b) => { let s = 0; for (let i = 0; i < 40000; i++) s += sampleDist(type, a, b); return s / 40000; };
  const cases = [['uniform', 0, 0.4, 0.2], ['exponential', 0.3, 0, 0.3], ['exponential', 1, 0, 1], ['normal', 0.3, 0.1, 0.3]];
  for (const [type, a, b, want] of cases) {
    const got = mean(type, a, b);
    assert(Math.abs(got - want) < 0.03, `${type}(${a}, ${b}) mean ${got.toFixed(3)}, want ${want}`);
  }
  for (let i = 0; i < 100; i++) assert(Number.isInteger(sampleDist('exponential', 0.3)), 'whole units');
  SimRandom.seed(null);
});

test('exponential distribution produces non-negative integers', () => {
  for (let i = 0; i < 50; i++) assert(sampleDist('exponential', 2) >= 0, 'non-negative');
});

test('poisson distribution produces non-negative integers', () => {
  let sum = 0;
  for (let i = 0; i < 200; i++) { const v = sampleDist('poisson', 5); assert(v >= 0); sum += v; }
  const mean = sum / 200;
  assert(mean >= 3 && mean <= 7, `poisson(5) mean ~5 (got ${mean.toFixed(2)})`);
});

test('distribution rate mode moves resources stochastically', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p);
  c.rateMode = RateMode.DISTRIBUTION; c.distType = 'normal'; c.distParam1 = 5; c.distParam2 = 1;
  steps(e, 20);
  assert(p.resources > 50 && p.resources < 200, `pool grew stochastically (got ${p.resources})`);
});

// ── Run seed (reproducible live runs) ────────────────────────────────────────
console.log('\nRun seed');

// A stochastic source→pool whose per-step dice rate draws from SimRandom. Return
// the full per-step trace so two runs are compared trajectory-by-trajectory — a
// single final value can collide by chance, a 30-long trace effectively cannot.
function seededTrace(seed, n = 30) {
  const { d, e } = setup();
  d.seed = seed;
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p); c.rateMode = RateMode.DICE; c.dice = '3d6';
  e.reset(); // applies d.seed to SimRandom
  const trace = [];
  for (let i = 0; i < n; i++) { e.doStep(); trace.push(p.resources); }
  return trace.join(',');
}

test('a run seed makes a stochastic run reproducible', () => {
  eq(seededTrace('abc'), seededTrace('abc'), 'same seed → identical trace');
});

test('different seeds produce different traces', () => {
  assert(seededTrace('abc') !== seededTrace('xyz'), 'distinct seeds → distinct traces');
});

// Formula randomness must draw from SimRandom too — math.js's own random
// functions are Math.random-backed and would break seeded reproducibility.
function formulaTrace(seed, n = 10) {
  const { d, e } = setup();
  d.seed = seed;
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p); c.rateMode = RateMode.FORMULA; c.formula = 'randomInt(1,100)';
  e.reset();
  const trace = [];
  for (let i = 0; i < n; i++) { e.doStep(); trace.push(p.resources); }
  SimRandom.seed(null);
  return trace.join(',');
}

test('a randomInt() formula rate is reproducible under the run seed', () => {
  eq(formulaTrace('abc'), formulaTrace('abc'), 'same seed → identical trace');
  assert(formulaTrace('abc') !== formulaTrace('xyz'), 'distinct seeds → distinct traces');
});

test('random()/pickRandom() in formulas draw from the seeded stream too', () => {
  SimRandom.seed('f2');
  const a = [evalFormula('random()'), evalFormula('random(5,10)'), evalFormula('pickRandom([10,20,30])')];
  SimRandom.seed('f2');
  const b = [evalFormula('random()'), evalFormula('random(5,10)'), evalFormula('pickRandom([10,20,30])')];
  SimRandom.seed(null);
  eq(a.join(','), b.join(','), 'same seed → identical formula draws');
  assert(a[1] >= 5 && a[1] < 10, 'random(min,max) stays in range');
  assert([10, 20, 30].includes(a[2]), 'pickRandom returns a list element');
});

test('binomial(n, p) counts dice-pool successes from the seeded stream', () => {
  // Dice pools (roll n, count faces at or below s) had no formula form: dice
  // were sums only, and an array workaround was rejected and read as 0.
  eq(validateFormula('binomial(5, 0.5)'), true, 'binomial is an allowed function');
  eq(evalFormula('binomial(0, 0.5)'), 0, 'no dice, no successes');
  eq(evalFormula('binomial(7, 1)'), 7, 'p = 1: every die succeeds');
  eq(evalFormula('binomial(7, 0)'), 0, 'p = 0: none do');
  eq(evalFormula('binomial(-3, 0.5)'), 0, 'a negative pool rolls nothing');
  SimRandom.seed('pool');
  const a = Array.from({ length: 5 }, () => evalFormula('binomial(n, s / 6)', { n: 4, s: 3 }));
  SimRandom.seed('pool');
  const b = Array.from({ length: 5 }, () => evalFormula('binomial(n, s / 6)', { n: 4, s: 3 }));
  eq(a.join(','), b.join(','), 'same seed, same rolls');
  // Mean of Bin(4, 1/2) is 2; 20000 draws put the sample mean within ±0.05
  // (sd of the mean ≈ 0.007). P(K >= 2) is 11/16, Layan's (n 4, s 3, d 2).
  let sum = 0, pass = 0;
  for (let i = 0; i < 20000; i++) { const k = evalFormula('binomial(4, 0.5)'); sum += k; if (k >= 2) pass++; }
  SimRandom.seed(null);
  assert(Math.abs(sum / 20000 - 2) < 0.05, `mean ≈ n·p (got ${sum / 20000})`);
  assert(Math.abs(pass / 20000 - 11 / 16) < 0.015, `P(K >= 2) ≈ 11/16 (got ${pass / 20000})`);
  const big = evalFormula('binomial(1000000, 0.5)');
  assert(big > 495000 && big < 505000, 'a huge pool samples its total, not a million draws');
});

test('older JS-syntax formulas (Math.random) are seeded as well', () => {
  // `Math` resolves to _seededMathScope, which draws from SimRandom.
  SimRandom.seed('legacy');
  const a = [evalFormula('Math.round(Math.random()*1000)'), evalFormula('Math.round(Math.random()*1000)')];
  SimRandom.seed('legacy');
  const b = [evalFormula('Math.round(Math.random()*1000)'), evalFormula('Math.round(Math.random()*1000)')];
  SimRandom.seed(null);
  eq(a.join(','), b.join(','), 'same seed → identical legacy draws');
});

test('an empty seed leaves the RNG on Math.random', () => {
  // With the seed cleared, reset() must restore Math.random so stubs still work.
  SimRandom.seed('leftover');           // simulate a seed left by a prior batch
  let v;
  withRandom(0.5, () => {
    const { d, e } = setup();           // d.seed === '' by default
    const s = node(d, NodeType.SOURCE);
    const p = node(d, NodeType.POOL);
    const c = conn(d, s, p); c.rateMode = RateMode.DICE; c.dice = '1d6';
    steps(e, 1);                        // reset() → SimRandom.seed(null)
    v = p.resources;
  });
  SimRandom.seed(null);
  eq(v, 4, 'floor(0.5*6)+1 = 4 from the stubbed Math.random');
});

// ── P2: gate all-outputs mode ─────────────────────────────────────────────────
console.log('\nGate all-outputs mode');

test('gate "all" fires every output with its weight amount', () => {
  const { d, e } = setup();
  const g = node(d, NodeType.GATE); g.setCount(10); g.gateMode = 'all';
  const p1 = node(d, NodeType.POOL);
  const p2 = node(d, NodeType.POOL);
  const p3 = node(d, NodeType.POOL);
  conn(d, g, p1).weight = 2;
  conn(d, g, p2).weight = 3;
  conn(d, g, p3).weight = 1;
  steps(e, 1);
  eq(p1.resources, 2, 'p1 got its weight (2)');
  eq(p2.resources, 3, 'p2 got its weight (3)');
  eq(p3.resources, 1, 'p3 got its weight (1)');
  eq(g.resources, 4, 'gate has 10-6=4 remaining');
});

test('gate "all" stops when resources exhausted mid-outputs', () => {
  const { d, e } = setup();
  const g = node(d, NodeType.GATE); g.setCount(3); g.gateMode = 'all';
  const p1 = node(d, NodeType.POOL);
  const p2 = node(d, NodeType.POOL);
  conn(d, g, p1).weight = 2;
  conn(d, g, p2).weight = 2;
  steps(e, 1);
  eq(p1.resources + p2.resources, 3, 'total distributed = 3 (all available)');
  eq(g.resources, 0, 'gate emptied');
});

// ── P2: serialization of new fields ──────────────────────────────────────────
console.log('\nP2 serialization');

test('.econ nodes without @ are laid out, flow left to right, and fit= groups wrap their members', () => {
  // A generated model had to invent every coordinate and refit its groups by hand.
  const src = [
    'source Mine', 'pool Ore', 'converter Smelt', 'pool Bars', 'register score = "bars * 2"',
    'pool Fixed @ 40,40',
    'Mine -> Ore : 2', 'Ore -> Smelt : 1', 'Smelt -> Bars : 1', 'Bars ~> score name=bars',
    'group "Mining" fit=Mine,Ore', 'group "Making" fit=Smelt,Bars,score',
    'note "Read me"', 'chart "Bars" tracks=Bars',
  ].join('\n');
  const j = dslParse(src);
  const at = Object.fromEntries(j.nodes.map(n => [n.label, n]));
  eq(`${at.Fixed.x},${at.Fixed.y}`, '40,40', 'a node with @ keeps its position');
  for (let i = 0; i < j.nodes.length; i++) for (let k = i + 1; k < j.nodes.length; k++) {
    const a = j.nodes[i], b = j.nodes[k];
    assert(Math.hypot(a.x - b.x, a.y - b.y) >= 100, `${a.label} and ${b.label} are apart`);
  }
  assert(at.Mine.x < at.Ore.x && at.Smelt.x < at.Bars.x && at.Bars.x < at.score.x, 'each step of the flow sits to the right of the one before');
  const [mining, making] = j.groups;
  const holds = (g, n) => n.x - g.x >= 70 && g.x + g.w - n.x >= 70 && n.y - g.y >= 90 && g.y + g.h - n.y >= 70;
  assert(holds(mining, at.Mine) && holds(mining, at.Ore), `Mining wraps its members: ${JSON.stringify(mining)}`);
  assert(['Smelt', 'Bars', 'score'].every(l => holds(making, at[l])), `Making wraps its members: ${JSON.stringify(making)}`);
  assert(mining.x + mining.w <= making.x || making.x + making.w <= mining.x, 'groups do not overlap');
  assert(!holds(mining, at.Fixed) && !holds(making, at.Fixed), 'placed nodes stay clear of fitted groups');
  const bottom = Math.max(...j.nodes.map(n => n.y), ...j.groups.map(g => g.y + g.h));
  assert(j.notes[0].y > bottom && j.charts[0].y > bottom, 'notes and charts without @ go below');
  assert(/group "Mining" @ -?\d+,-?\d+ \d+x\d+/.test(dslSerialize(j)), 'serializing writes the computed geometry');
  let threw = false;
  try { dslParse('pool A\ngroup "G" fit=A,Nope'); } catch { threw = true; }
  assert(threw, 'fit= names must be nodes');
});

test('reverse trigger and condRefMode survive JSON round-trip', () => {
  const { d } = setup();
  const a = node(d, NodeType.POOL);
  const b = node(d, NodeType.POOL);
  const rt = conn(d, a, b, ConnectionType.STATE);
  rt.reverseTrigger = true;
  const rc = conn(d, a, b);
  rc.condEnabled = true; rc.condRefMode = 'variable'; rc.condVariable = 'speed';

  const d2 = new Diagram(); d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  const conns = [...d2.connections.values()];
  const rt2 = conns.find(c => c.reverseTrigger === true);
  assert(rt2, 'reverseTrigger preserved');
  const rc2 = conns.find(c => c.condRefMode === 'variable');
  assert(rc2 && rc2.condVariable === 'speed', 'condRefMode/condVariable preserved');
});

test('distribution rate fields survive JSON round-trip', () => {
  const { d } = setup();
  const s = node(d, NodeType.SOURCE); const p = node(d, NodeType.POOL);
  const c = conn(d, s, p);
  c.rateMode = RateMode.DISTRIBUTION; c.distType = 'poisson'; c.distParam1 = 3; c.distParam2 = 0;
  const d2 = new Diagram(); d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  const c2 = [...d2.connections.values()][0];
  eq(c2.rateMode, RateMode.DISTRIBUTION, 'rateMode preserved');
  eq(c2.distType, 'poisson', 'distType preserved');
  eq(c2.distParam1, 3, 'distParam1 preserved');
});

test('diagram.params survive JSON round-trip', () => {
  const { d } = setup();
  d.params['alpha'] = 0.5; d.params['cap'] = 100;
  const d2 = new Diagram(); d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  assert(d2.params['alpha'] === 0.5 && d2.params['cap'] === 100, 'params preserved');
});

// ── P3: time modes ───────────────────────────────────────────────────────────
console.log('\nTime modes');

test('async time mode fires a node on its own interval', () => {
  const { d, e } = setup();
  d.timeMode = 'async';
  const s = node(d, NodeType.SOURCE); s.fireEvery = 2;   // every other step
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 1;
  e.reset();
  e.doStep(); eq(p.resources, 1, 'fires on step 1 (t=0)');
  e.doStep(); eq(p.resources, 1, 'skips step 2');
  e.doStep(); eq(p.resources, 2, 'fires on step 3');
});

test('async firePhase offsets the first firing', () => {
  const { d, e } = setup();
  d.timeMode = 'async';
  const s = node(d, NodeType.SOURCE); s.fireEvery = 2; s.firePhase = 1;
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 1;
  e.reset();
  e.doStep(); eq(p.resources, 0, 'phase delays step 1 (t=-1)');
  e.doStep(); eq(p.resources, 1, 'fires on step 2 (t=0)');
  e.doStep(); eq(p.resources, 1, 'skips step 3');
  e.doStep(); eq(p.resources, 2, 'fires on step 4');
});

test('a click and a trigger skip interval, chance and condition, as the settings of a wire say', () => {
  const off = [c => { c.chance = 0; }, c => { c.interval = 1000; }, c => { Object.assign(c, { condEnabled: true, condRefMode: 'formula', condFormula: '0' }); }];
  for (const [k, set] of off.entries()) {
    const moved = mode => {
      const d = new Diagram(); d.loadJSON(dslParse('source Tick\npool Tock\npool Box = 50\npool Out\nBox -> Out : 1\nTick -> Tock : 1'));
      const [tick, , box, out] = [...d.nodes.values()]; set([...d.connections.values()][0]); box.activation = mode;
      if (mode === ActivationMode.PASSIVE) d.addConnection(Object.assign(new MConnection(tick.id, box.id, ConnectionType.STATE), { trigger: true }));
      const e = new SimEngine(d); e.reset(); e.doStep(); const first = out.resources;   // an interval always lets step 1 through
      for (let i = 0; i < 3; i++) { if (mode === ActivationMode.INTERACTIVE) e.fireInteractive(box.id); e.doStep(); }
      return out.resources - first;
    };
    eq([ActivationMode.AUTOMATIC, ActivationMode.INTERACTIVE, ActivationMode.PASSIVE].map(moved).join(), '0,3,3', `setting ${k}`);
  }
});

test('no built-in example sets an interval, chance or condition that a click or trigger skips', () => {
  const idle = [];
  for (const name of Object.getOwnPropertyNames(API.demos).filter(k => /^_demo[A-Z]/.test(k))) {
    const d = buildDemo(name);
    for (const c of d.connections.values()) {
      if (c.type !== ConnectionType.RESOURCE) continue;
      const src = d.nodes.get(c.sourceId), tgt = d.nodes.get(c.targetId), acts = moverOf(d, c);
      if ([ActivationMode.INTERACTIVE, ActivationMode.PASSIVE].includes(acts.activation) && (c.chance < 100 || c.interval > 1 || c.condEnabled)) idle.push(`${name}: ${src.label} to ${tgt.label}`);
    }
  }
  eq(idle.join(), '');
});

test('sync time mode (default) ignores per-node fireEvery', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.fireEvery = 5;   // ignored when sync
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 1;
  steps(e, 3);
  eq(p.resources, 3, 'every step in synchronous mode');
});

// ── P3: artificial player ─────────────────────────────────────────────────────
console.log('\nArtificial player');

test('Goal rules follow the remaining gap and can switch back to the default player', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(100);
  p.activation = ActivationMode.INTERACTIVE;
  const dr = node(d, NodeType.DRAIN);
  conn(d, p, dr).rate = 1;
  const rule = { nodeId: p.id, mode: 'goal', goalId: dr.id, chance: 100, target: 1 };
  d.aiPlayer = { enabled: true, rules: [{ nodeId: p.id, every: 1 }],
    profiles: [{ name: 'Saver', rules: [rule] }], active: 1 };
  e.reset();
  e.doStep(); eq(dr.drained, 1, 'empty goal triggers a certain action');
  eq(e.playerDecisions.get(rule).value, 0, 'reads before transfers');
  e.doStep(); eq(dr.drained, 1, 'stops at target');
  eq(e.playerDecisions.get(rule).percent, 0, 'no chance left');
  rule.target = 2;
  e.doStep(); eq(e.playerDecisions.get(rule).percent, 50, 'halfway');
  rule.goalId = 'gone';
  const before = dr.drained;
  e.doStep(); eq(dr.drained, before, 'missing goal does not fire');
  eq(e.playerDecisions.size, 0, 'no stale decision');
  delete d.aiPlayer.active;
  e.doStep(); eq(dr.drained, before + 1, 'default rules are intact');
});

test('Goal profiles replay and keep action and goal bindings through JSON and .econ', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(100);
  p.activation = ActivationMode.INTERACTIVE;
  const dr = node(d, NodeType.DRAIN);
  conn(d, p, dr).rate = 1;
  d.seed = 'goal-test';
  d.aiPlayer = { enabled: true, rules: [], active: 1,
    profiles: [{ name: 'Save some', rules: [{ nodeId: p.id, mode: 'goal', goalId: dr.id, chance: 65, target: 50 }] }] };
  const json = d.toJSON();
  const trace = eng => {
    eng.reset();
    return Array.from({ length: 30 }, () => {
      eng.doStep();
      return eng.playerDecisions.get(eng.diagram.playerRules[0]).attempt;
    }).join(',');
  };
  const expected = trace(e);
  assert(expected.includes('true') && expected.includes('false'), 'nontrivial random decisions');
  eq(trace(e), expected, 'reset repeats the stream');
  for (const data of [json, dslParse(dslSerialize(json))]) {
    const copy = new Diagram(); copy.loadJSON(data);
    eq(copy.aiPlayer.profiles[0].name, 'Save some', 'name preserved');
    eq(trace(new SimEngine(copy)), expected, 'same actions on reload');
    copy.playerRules[0].target = 2;
    eq(json.aiPlayer.profiles[0].rules[0].target, 50, 'snapshot isolated');
  }
});

test('AI player fires an interactive node on an interval', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(100);
  p.activation = ActivationMode.INTERACTIVE;
  const dr = node(d, NodeType.DRAIN);
  conn(d, p, dr).rate = 1;
  d.aiPlayer = { enabled: true, rules: [{ nodeId: p.id, mode: 'interval', every: 2 }] };
  e.reset();
  e.doStep(); eq(dr.drained, 1, 'AI fired on step 1 (t=0)');
  e.doStep(); eq(dr.drained, 1, 'skipped step 2');
  e.doStep(); eq(dr.drained, 2, 'AI fired on step 3');
});

test('AI player does nothing while disabled', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(100);
  p.activation = ActivationMode.INTERACTIVE;
  const dr = node(d, NodeType.DRAIN);
  conn(d, p, dr).rate = 1;
  d.aiPlayer = { enabled: false, rules: [{ nodeId: p.id, mode: 'interval', every: 1 }] };
  steps(e, 5);
  eq(dr.drained, 0, 'interactive node never fired (AI off, no clicks)');
});

test('AI player fires on a variable condition', () => {
  const { d, e } = setup();
  const src = node(d, NodeType.SOURCE);
  const bank = node(d, NodeType.POOL);
  conn(d, src, bank).rate = 2;                        // bank grows by 2/step
  const sc = conn(d, bank, bank, ConnectionType.STATE); sc.variableName = 'bank';

  const spender = node(d, NodeType.POOL); spender.setCount(100);
  spender.activation = ActivationMode.INTERACTIVE;
  const dr = node(d, NodeType.DRAIN);
  conn(d, spender, dr).rate = 1;
  d.aiPlayer = { enabled: true, rules: [
    { nodeId: spender.id, mode: 'condition', condVar: 'bank', condOp: '>=', condValue: 6 },
  ]};
  e.reset();
  for (let i = 0; i < 3; i++) e.doStep();             // variables lag one step; bank var hits 6 now
  eq(dr.drained, 0, 'not fired while the prior-step bank value was < 6');
  const rule = d.playerRules[0];
  eq(e.playerDecisions.get(rule).value, 4, 'decision preserves the reading before bank rose to 6');
  eq(e.playerDecisions.get(rule).attempt, false, 'skipped');
  e.doStep();
  eq(dr.drained, 1, 'AI fired once bank >= 6');
  eq(e.playerDecisions.get(rule).value, 6, 'did not reread the final 8');
  eq(e.playerDecisions.get(rule).attempt, true, 'attempted');
});

// ── P3: serialization of new fields ──────────────────────────────────────────
console.log('\nP3 serialization');

test('time mode and per-node async fields survive JSON round-trip', () => {
  const { d } = setup();
  d.timeMode = 'async';
  const s = node(d, NodeType.SOURCE); s.fireEvery = 3; s.firePhase = 2;
  const d2 = new Diagram(); d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  eq(d2.timeMode, 'async', 'timeMode preserved');
  const s2 = [...d2.nodes.values()].find(n => n.type === NodeType.SOURCE);
  eq(s2.fireEvery, 3, 'fireEvery preserved');
  eq(s2.firePhase, 2, 'firePhase preserved');
});

test('run seed survives JSON round-trip and is omitted when empty', () => {
  const { d } = setup();
  assert(d.toJSON().seed === undefined, 'empty seed omitted from JSON');
  d.seed = 'level-42';
  const json = JSON.parse(JSON.stringify(d.toJSON()));
  eq(json.seed, 'level-42', 'seed serialized when set');
  const d2 = new Diagram(); d2.loadJSON(json);
  eq(d2.seed, 'level-42', 'seed restored on load');
});

test('AI player rules survive JSON round-trip', () => {
  const { d } = setup();
  const p = node(d, NodeType.POOL); p.activation = ActivationMode.INTERACTIVE;
  d.aiPlayer = { enabled: true, rules: [
    { nodeId: p.id, mode: 'interval', every: 4 },
    { nodeId: p.id, mode: 'condition', condVar: 'gold', condOp: '>', condValue: 10 },
  ]};
  const d2 = new Diagram(); d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  assert(d2.aiPlayer.enabled === true, 'enabled preserved');
  eq(d2.aiPlayer.rules.length, 2, 'rules preserved');
  eq(d2.aiPlayer.rules[1].condVar, 'gold', 'rule condVar preserved');
  eq(d2.aiPlayer.rules[0].every, 4, 'rule interval preserved');
});

test('default (sync, no AI) diagram omits the new fields from JSON', () => {
  const { d } = setup();
  node(d, NodeType.POOL);
  const json = d.toJSON();
  assert(json.timeMode === undefined, 'sync timeMode omitted');
  assert(json.aiPlayer === undefined, 'empty aiPlayer omitted');
  assert(json.seed === undefined, 'empty seed omitted');
});

// ── P2: groups and sticky notes ───────────────────────────────────────────────
console.log('\nGroups and sticky notes');

test('MGroup serializes and deserializes correctly', () => {
  const g = new MGroup(10, 20, 200, 150);
  g.label = 'Layer A'; g.color = '#ba68c8';
  const json = JSON.parse(JSON.stringify(g.toJSON()));
  eq(json.x, 10, 'x'); eq(json.y, 20, 'y'); eq(json.w, 200, 'w'); eq(json.h, 150, 'h');
  eq(json.label, 'Layer A', 'label'); eq(json.color, '#ba68c8', 'color');
  const g2 = new MGroup(0, 0, 10, 10); g2.loadJSON(json);
  eq(g2.label, 'Layer A', 'label round-trip'); eq(g2.w, 200, 'w round-trip');
});

test('MNote serializes and deserializes correctly', () => {
  const n = new MNote(50, 80);
  n.text = 'Hello\nWorld'; n.color = '#f6e05e'; n.w = 180; n.h = 90;
  const json = JSON.parse(JSON.stringify(n.toJSON()));
  eq(json.x, 50, 'x'); eq(json.y, 80, 'y'); eq(json.text, 'Hello\nWorld', 'text');
  const n2 = new MNote(0, 0); n2.loadJSON(json);
  eq(n2.text, 'Hello\nWorld', 'text round-trip'); eq(n2.w, 180, 'w round-trip');
});

test('Diagram with groups and notes round-trips through JSON', () => {
  const { d } = setup();
  const g = d.addGroup(new MGroup(0, 0, 200, 100)); g.label = 'Section'; g.color = '#4caf50';
  const note = d.addNote(new MNote(50, 50)); note.text = 'annotate'; note.color = '#ff9800';
  const d2 = new Diagram(); d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  eq(d2.groups.size, 1, 'groups preserved');
  eq(d2.notes.size, 1, 'notes preserved');
  const g2 = [...d2.groups.values()][0];
  eq(g2.label, 'Section', 'group label'); eq(g2.color, '#4caf50', 'group color');
  const n2 = [...d2.notes.values()][0];
  eq(n2.text, 'annotate', 'note text'); eq(n2.color, '#ff9800', 'note color');
});

test('Diagram without groups/notes omits those fields from JSON', () => {
  const { d } = setup();
  node(d, NodeType.POOL);
  const json = d.toJSON();
  assert(json.groups === undefined, 'groups omitted when empty');
  assert(json.notes === undefined, 'notes omitted when empty');
});

test('removeGroup and removeNote delete entries from the diagram', () => {
  const { d } = setup();
  const g = d.addGroup(new MGroup(0, 0, 100, 80));
  const note = d.addNote(new MNote(10, 10));
  eq(d.groups.size, 1, 'group added'); eq(d.notes.size, 1, 'note added');
  d.removeGroup(g.id); d.removeNote(note.id);
  eq(d.groups.size, 0, 'group removed'); eq(d.notes.size, 0, 'note removed');
});

// ── P2: on-canvas chart elements ──────────────────────────────────────────────
console.log('\nOn-canvas charts');

test('MChart serializes and deserializes correctly', () => {
  const c = new MChart(40, 60);
  c.label = 'Economy'; c.w = 300; c.h = 200; c.nodeIds = ['n_a', 'n_b'];
  const json = JSON.parse(JSON.stringify(c.toJSON()));
  eq(json.x, 40, 'x'); eq(json.label, 'Economy', 'label'); eq(json.w, 300, 'w');
  eq(json.nodeIds.length, 2, 'nodeIds length');
  const c2 = new MChart(0, 0); c2.loadJSON(json);
  eq(c2.label, 'Economy', 'label round-trip');
  eq(c2.nodeIds[1], 'n_b', 'nodeIds round-trip');
});

test('chart type round-trips (default omitted, non-default kept)', () => {
  const c = new MChart(0, 0);
  eq(c.chartType, 'line', 'default type is line');
  const j1 = JSON.parse(JSON.stringify(c.toJSON()));
  eq(j1.chartType, undefined, 'default type omitted from JSON');
  c.chartType = 'bars';
  const j2 = JSON.parse(JSON.stringify(c.toJSON()));
  const c2 = new MChart(0, 0); c2.loadJSON(j2);
  eq(c2.chartType, 'bars', 'non-default type preserved');
  const c3 = new MChart(0, 0); c3.loadJSON(j1);
  eq(c3.chartType, 'line', 'legacy JSON without type defaults to line');
});

test('chart nodeIds is copied, not aliased, on load', () => {
  const c = new MChart(0, 0); c.nodeIds = ['x'];
  const json = c.toJSON();
  const c2 = new MChart(0, 0); c2.loadJSON(json);
  c2.nodeIds.push('y');
  eq(c.nodeIds.length, 1, 'source array unaffected by mutating the loaded copy');
});

test('Diagram with charts round-trips through JSON', () => {
  const { d } = setup();
  const pool = node(d, NodeType.POOL);
  const ch = d.addChart(new MChart(10, 10));
  ch.label = 'Pools'; ch.nodeIds = [pool.id];
  const d2 = new Diagram(); d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  eq(d2.charts.size, 1, 'charts preserved');
  const ch2 = [...d2.charts.values()][0];
  eq(ch2.label, 'Pools', 'chart label'); eq(ch2.nodeIds[0], pool.id, 'tracked node id');
});

test('Diagram without charts omits the field from JSON', () => {
  const { d } = setup();
  node(d, NodeType.POOL);
  assert(d.toJSON().charts === undefined, 'charts omitted when empty');
});

test('removeChart deletes the chart from the diagram', () => {
  const { d } = setup();
  const ch = d.addChart(new MChart(0, 0));
  eq(d.charts.size, 1, 'chart added');
  d.removeChart(ch.id);
  eq(d.charts.size, 0, 'chart removed');
});

// ── P2: named resource types ──────────────────────────────────────────────────
console.log('\nNamed resource types');

test('resourceTypeName maps a color to its type name (case-insensitive)', () => {
  const { d } = setup();
  d.resourceTypes = [{ name: 'Gold', color: '#FFD700' }, { name: 'Wood', color: '#8d6e63' }];
  eq(d.resourceTypeName('#ffd700'), 'Gold', 'matches lowercase variant');
  eq(d.resourceTypeName('#8d6e63'), 'Wood', 'matches second type');
  eq(d.resourceTypeName('#123456'), null, 'unknown color → null');
  eq(d.resourceTypeName(''), null, 'empty → null');
});

test('resource types survive JSON round-trip', () => {
  const { d } = setup();
  d.resourceTypes = [{ name: 'Gold', color: '#ffd700' }, { name: 'Mana', color: '#42a5f5' }];
  const d2 = new Diagram(); d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  eq(d2.resourceTypes.length, 2, 'count preserved');
  eq(d2.resourceTypes[0].name, 'Gold', 'name preserved');
  eq(d2.resourceTypes[1].color, '#42a5f5', 'color preserved');
  eq(d2.resourceTypeName('#ffd700'), 'Gold', 'lookup still works after load');
});

test('resource types are copied, not aliased, on load', () => {
  const { d } = setup();
  d.resourceTypes = [{ name: 'Gold', color: '#ffd700' }];
  const json = d.toJSON();
  const d2 = new Diagram(); d2.loadJSON(JSON.parse(JSON.stringify(json)));
  d2.resourceTypes[0].name = 'Silver';
  eq(d.resourceTypes[0].name, 'Gold', 'source diagram unaffected by mutating the loaded copy');
});

test('recoloring a resource moves everything of that color and changes no result', () => {
  const build = () => {
    const { d, e } = setup();
    d.resourceTypes = [{ name: 'Ore', color: '#90A4AE' }, { name: 'Coal', color: '#455a64' }];
    const s = Object.assign(node(d, NodeType.SOURCE), { resourceColor: '#90a4ae' }), delay = node(d, NodeType.DELAY), pool = node(d, NodeType.POOL);
    const conv = Object.assign(node(d, NodeType.CONVERTER), { outputColor: '#ffd700', inputRecipe: [{ color: '#90a4ae', amount: 2 }] }), out = node(d, NodeType.POOL);
    pool.setCount(5, '#90a4ae'); pool.addResources(3, '#455a64');
    d.addConnection(new MConnection(s.id, delay.id)); d.addConnection(new MConnection(delay.id, pool.id));
    const f = d.addConnection(new MConnection(pool.id, conv.id)); f.colorFilter = '#90a4ae'; f.rate = 2;
    d.addConnection(new MConnection(conv.id, out.id));
    return { d, e, f, pool, delay, conv, s, out };
  };
  const plain = build(), re = build();
  for (let i = 0; i < 6; i++) { plain.e.doStep(); re.e.doStep(); }
  assert(re.d.usesColor('#90a4ae') && !re.d.usesColor('#e91e63'), 'knows which colors are taken');
  re.d.recolorResource('#90A4AE', '#e91e63');
  assert(![re.s, re.pool, re.delay, re.conv].some(n => JSON.stringify([n.resourceColor, n.colorMap, n._initialColorMap, n._queue, n.inputRecipe]).toLowerCase().includes('#90a4ae')), 'no node keeps the old color');
  eq(re.f.colorFilter, '#e91e63', 'filter follows');
  eq(Object.keys(re.pool.colorMap).join(), Object.keys(plain.pool.colorMap).join().replace('#90a4ae', '#e91e63'), 'other colors and their order untouched');
  for (let i = 0; i < 12; i++) { plain.e.doStep(); re.e.doStep(); }
  for (const k of ['pool', 'delay', 'conv', 'out']) eq(re[k].resources, plain[k].resources, `${k} runs on exactly as before`);
  re.e.reset();
  eq(re.pool.colorMap['#e91e63'], 5, 'Reset returns to the starting amount in the new color');
});

test('default diagram omits resourceTypes from JSON', () => {
  const { d } = setup();
  node(d, NodeType.POOL);
  assert(d.toJSON().resourceTypes === undefined, 'resourceTypes omitted when empty');
});

const TINY_SVG = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMCAxMCI+PGNpcmNsZSBjeD0iNSIgY3k9IjUiIHI9IjQiLz48L3N2Zz4=';

test('resource type icons: built-in names and SVG data URLs are valid, anything else is not', () => {
  assert(Object.keys(API.RESOURCE_ICONS).length >= 12, 'a built-in set ships');
  eq(API.resourceIconProblem('coin'), null, 'built-in name');
  eq(API.resourceIconProblem(TINY_SVG), null, 'SVG data URL');
  assert(API.resourceIconProblem('nope'), 'unknown built-in');
  assert(API.resourceIconProblem('https://example.com/a.svg'), 'remote URL refused (would leak a request)');
  assert(API.resourceIconProblem('data:image/png;base64,AAAA'), 'not an SVG');
  assert(API.resourceIconProblem('data:image/svg+xml;base64,' + 'A'.repeat(20000)), 'too large');
});

test('resource type icons survive JSON round-trip, are omitted when unset, and bad ones are dropped on load', () => {
  const { d } = setup();
  d.resourceTypes = [{ name: 'Gold', color: '#ffd700', icon: 'coin' }, { name: 'Mana', color: '#42a5f5', icon: TINY_SVG }, { name: 'Wood', color: '#8d6e63' }];
  const j = JSON.parse(JSON.stringify(d.toJSON()));
  assert(!('icon' in j.resourceTypes[2]), 'no icon key when unset');
  const d2 = new Diagram(); d2.loadJSON(j);
  eq(d2.resourceTypeIcon('#FFD700'), 'coin', 'built-in kept, case-insensitive lookup');
  eq(d2.resourceTypeIcon('#42a5f5'), TINY_SVG, 'custom kept');
  eq(d2.resourceTypeIcon('#8d6e63'), null, 'none');
  j.resourceTypes[0].icon = 'javascript:alert(1)';
  const d3 = new Diagram(); d3.loadJSON(j);
  eq(d3.resourceTypeIcon('#ffd700'), null, 'invalid icon dropped');
});

test('resource type icons round-trip through .econ', () => {
  const { d } = setup();
  node(d, NodeType.POOL);
  d.resourceTypes = [{ name: 'Gold', color: '#ffd700', icon: 'coin' }, { name: 'Mana', color: '#42a5f5', icon: TINY_SVG }, { name: 'Wood', color: '#8d6e63' }];
  const text = dslSerialize(d.toJSON());
  assert(/type Gold = #ffd700 icon=coin/.test(text), text);
  const back = dslParse(text);
  eq(JSON.stringify(back.resourceTypes), JSON.stringify(d.toJSON().resourceTypes), 'same types');
  let err = '';
  try { dslParse('type Gold = #ffd700 icon=nope\n'); } catch (e) { err = e.message; }
  assert(/icon/.test(err), 'bad icon reported: ' + err);
});

test('named-type resources still flow as colors through the engine', () => {
  const { d, e } = setup();
  d.resourceTypes = [{ name: 'Gold', color: '#ffd700' }];
  const s = node(d, NodeType.SOURCE); s.resourceColor = '#ffd700';
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 3;
  steps(e, 2);
  eq(p.resources, 6, 'pool accumulated gold');
  eq(p.colorMap['#ffd700'], 6, 'tracked under the type color');
  eq(d.resourceTypeName(Object.keys(p.colorMap)[0]), 'Gold', 'held color resolves to the type name');
});

// ── Sweep fixes: per-tick fire dedup ──────────────────────────────────────────
console.log('\nPer-tick fire dedup');

test('a passive node targeted by two triggers fires only once per step', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10);
  const b = node(d, NodeType.POOL); b.setCount(10);
  const c = node(d, NodeType.POOL); c.setCount(50); c.activation = ActivationMode.PASSIVE;
  conn(d, a, node(d, NodeType.DRAIN)).rate = 1;   // give a an outflow so it fires
  conn(d, b, node(d, NodeType.DRAIN)).rate = 1;   // and b
  const dc = node(d, NodeType.DRAIN);
  conn(d, c, dc).rate = 5;
  const t1 = conn(d, a, c, ConnectionType.STATE); t1.trigger = true;
  const t2 = conn(d, b, c, ConnectionType.STATE); t2.trigger = true;
  steps(e, 1);
  eq(dc.drained, 5, 'C activated once (5), not twice (10)');
});

test('a node that is both automatic and triggered fires once', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10);
  conn(d, a, node(d, NodeType.DRAIN)).rate = 1;
  const t = node(d, NodeType.POOL); t.setCount(50);  // automatic
  const dt = node(d, NodeType.DRAIN);
  conn(d, t, dt).rate = 5;
  const tr = conn(d, a, t, ConnectionType.STATE); tr.trigger = true;
  steps(e, 1);
  eq(dt.drained, 5, 'auto+triggered node activates once (5), not twice (10)');
});

test('mutual triggers each fire once and terminate', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(100);
  const b = node(d, NodeType.POOL); b.setCount(100);
  const da = node(d, NodeType.DRAIN); const db = node(d, NodeType.DRAIN);
  conn(d, a, da).rate = 1;
  conn(d, b, db).rate = 1;
  const t1 = conn(d, a, b, ConnectionType.STATE); t1.trigger = true;
  const t2 = conn(d, b, a, ConnectionType.STATE); t2.trigger = true;
  steps(e, 1);
  eq(da.drained, 1, 'A fired once');
  eq(db.drained, 1, 'B fired once');
});

// ── Sweep fixes: non-finite rate sanitization ─────────────────────────────────
console.log('\nNon-finite rate sanitization');

test('sampleDist with a non-finite parameter never returns NaN', () => {
  for (let i = 0; i < 50; i++) {
    const v = sampleDist('uniform', NaN, 5);
    assert(isFinite(v) && v >= 0, `uniform(NaN,5) finite & >=0 (got ${v})`);
  }
  assert(isFinite(sampleDist('normal', NaN, NaN)), 'normal(NaN,NaN) finite');
  assert(isFinite(sampleDist('poisson', Infinity)), 'poisson(Infinity) finite');
});

test('a NaN connection rate moves nothing and never corrupts node state', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p); c.rate = NaN;
  steps(e, 3);
  assert(isFinite(p.resources), 'pool resources stay finite');
  eq(p.resources, 0, 'no resources moved by a NaN rate');
});

test('a huge dice count rolls the right distribution, promptly', () => {
  // These used to be capped at 10000 dice, which froze nothing but silently
  // returned about half the right total for 20000d6.
  SimRandom.seed('dice');
  const t0 = Date.now();
  const v = rollDice('20000d6'), huge = rollDice('999999999d6');
  assert(Date.now() - t0 < 1000, 'rollDice returns promptly');
  assert(Math.abs(v - 70000) < 5 * Math.sqrt(20000 * 35 / 12), `20000d6 near its mean (got ${v})`);
  assert(Math.abs(huge - 3.5e9) < 5 * Math.sqrt(999999999 * 35 / 12), `999999999d6 near its mean (got ${huge})`);
  eq(rollDice('20000d1'), 20000, 'one-sided dice have no spread');
  eq(rollDice('9'.repeat(400) + 'd6'), 0, 'a count too large for a number evaluates to 0');
  SimRandom.seed(null);
});

test('a register whose formula is not a string does not break the engine', () => {
  for (const [bad, want] of [[5, 5], [[], 0], [{}, 0]]) {
    const { d } = setup();
    node(d, NodeType.REGISTER);
    const j = JSON.parse(JSON.stringify(d.toJSON()));
    j.nodes[0].formula = bad;
    const d2 = new Diagram();
    d2.loadJSON(j);
    const e2 = new SimEngine(d2);
    e2.reset();
    e2.doStep();
    detectLoops(d2);
    eq([...d2.nodes.values()][0].value, want, `formula ${JSON.stringify(bad)}`);
  }
});

test('loading a diagram rejects field values of the wrong type', () => {
  // A diagram is untrusted input, and Object.assign used to copy anything in: a
  // share link with a numeric note text stopped the whole app from starting.
  const d = new Diagram();
  d.loadJSON(JSON.parse(JSON.stringify({
    nodes: [
      { id: 'a', type: 'pool', x: 'x', y: {}, label: 5, resources: 'x', capacity: 'x', colorMap: { '#f00': 'x', '#0f0': 3 }, initialResources: 'x', initialColorMap: 7 },
      { id: 'b', type: 'pool', x: 1, y: 2, capacity: null, colorMap: [], endEnabled: 1 },
    ],
    connections: [{ id: 'c', sourceId: 'a', targetId: 'b', rate: '5', interval: [], waypoints: 5, label: null }],
    notes: [{ id: 'n', x: 'x', y: 2, text: 5, w: {} }],
    groups: [{ id: 'g', x: null, y: 2, w: 'x', h: 50, label: [] }],
    charts: [{ id: 'k', x: 'x', y: 2, nodeIds: 5, label: {} }],
  })));
  const a = d.nodes.get('a'), b = d.nodes.get('b'), c = d.connections.get('c');
  eq(a.x, 0, 'a non-numeric position falls back to the default');
  eq(a.y, 0, 'an object position falls back to the default');
  eq(a.label, '5', 'a number is usable as a label');
  eq(a.resources, 0, 'non-numeric resources fall back to the default');
  eq(a.capacity, Infinity, 'non-numeric capacity falls back to the default');
  eq(JSON.stringify(a.colorMap), '{"#0f0":3}', 'non-numeric color counts are dropped');
  eq(a._initialResources, a.resources, 'a non-numeric baseline falls back to the live count');
  eq(JSON.stringify(a._initialColorMap), '{}', 'a non-object color baseline is ignored');
  eq(b.capacity, Infinity, 'a null capacity still means unlimited');
  eq(JSON.stringify(b.colorMap), '{}', 'an array is not a color map');
  eq(b.endEnabled, true, 'a truthy flag becomes a boolean');
  eq(c.rate, 5, 'a numeric string is still a number');
  eq(c.interval, 1, 'an array is not a number');
  eq(JSON.stringify(c.waypoints), '[]', 'a number is not a list');
  eq(c.label, '', 'null is not a label');
  const note = d.notes.get('n'), group = d.groups.get('g'), chart = d.charts.get('k');
  eq(note.text, '5', 'a numeric note text is usable');
  eq(note.x, 0, 'non-numeric note position');
  eq(note.w, 160, 'non-numeric note width');
  eq(group.x, 0, 'null group position');
  eq(group.w, 40, 'non-numeric group width');
  eq(group.label, 'Group', 'an array is not a label');
  eq(chart.x, 0, 'non-numeric chart position');
  eq(JSON.stringify(chart.nodeIds), '[]', 'a number is not a node list');
  eq(chart.label, 'Chart', 'an object is not a label');
});

test('loading a diagram cannot replace methods or the prototype', () => {
  const j = JSON.parse('{"nodes":[{"id":"a","type":"pool","x":1,"y":2,"reconcile":5,"displayCount":9,"__proto__":{"x":1}}],"connections":[{"id":"c","sourceId":"a","targetId":"a","toJSON":5,"__proto__":{}}]}');
  const d = new Diagram();
  d.loadJSON(j);
  assert(d.nodes.get('a') instanceof MNode, 'the node keeps its class');
  eq(typeof d.nodes.get('a').reconcile, 'function', 'a method cannot be shadowed');
  eq(typeof d.connections.get('c').toJSON, 'function', 'a connection method cannot be shadowed');
  JSON.stringify(d.toJSON());
});

test('loading a diagram keeps fields this build does not know', () => {
  const d = new Diagram();
  d.loadJSON({ nodes: [{ id: 'a', type: 'pool', x: 1, y: 2, futureField: 'kept' }], connections: [] });
  eq(d.nodes.get('a').futureField, 'kept', 'a newer file keeps its extra data');
});

test('a large Poisson mean still produces randomness', () => {
  // exp(-mean) underflows to 0 above a mean of about 745, and this used to return
  // the mean itself, every time.
  SimRandom.seed('poisson');
  const a = sampleDist('poisson', 1e6), b = sampleDist('poisson', 1e6);
  SimRandom.seed(null);
  assert(a !== b, `two draws differ (${a}, ${b})`);
  assert(Math.abs(a - 1e6) < 5000 && Math.abs(b - 1e6) < 5000, `near the mean (${a}, ${b})`);
});

// ── Sweep fixes: delay honours a finite capacity ──────────────────────────────
console.log('\nDelay capacity');

test('a delay with a finite capacity does not overfill', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const dl = node(d, NodeType.DELAY); dl.delay = 5; dl.capacity = 3;
  const p = node(d, NodeType.POOL);
  conn(d, s, dl).rate = 10;
  conn(d, dl, p).rate = 99;
  steps(e, 3);
  assert(dl.resources <= 3, `delay never exceeds capacity 3 (got ${dl.resources})`);
  eq(dl.resources, 3, 'delay fills to exactly its capacity');
});

// ── Sweep fixes: modifiers are order-independent (atomic) ──────────────────────
console.log('\nModifier atomicity');

test('mutual modifiers read the step-start values (order-independent)', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(100);
  const b = node(d, NodeType.POOL); b.setCount(100);
  const m1 = conn(d, a, b, ConnectionType.STATE); m1.modifier = true; m1.modFactor = 0.5;
  const m2 = conn(d, b, a, ConnectionType.STATE); m2.modifier = true; m2.modFactor = 0.5;
  steps(e, 1);
  eq(a.resources, 150, 'A grew by 0.5×B(100), not by the post-mutation B');
  eq(b.resources, 150, 'B grew by 0.5×A(100)');
});

test('chained modifiers do not leak a value across nodes in one step', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(100);
  const b = node(d, NodeType.POOL); b.setCount(0);
  const c = node(d, NodeType.POOL); c.setCount(0);
  const m1 = conn(d, a, b, ConnectionType.STATE); m1.modifier = true; m1.modFactor = 1;
  const m2 = conn(d, b, c, ConnectionType.STATE); m2.modifier = true; m2.modFactor = 1;
  steps(e, 1);
  eq(b.resources, 100, 'B received A\'s step-start value');
  eq(c.resources, 0, 'C received B\'s step-start value (0), not the leaked 100');
});

// ── Sweep fixes: pull-all is truly atomic ─────────────────────────────────────
console.log('\nPull-all atomicity');

test('pull-all moves nothing when the puller cannot hold the whole batch', () => {
  const { d, e } = setup();
  const prov1 = node(d, NodeType.POOL); prov1.setCount(10);
  const prov2 = node(d, NodeType.POOL); prov2.setCount(10);
  const pull = node(d, NodeType.POOL); pull.capacity = 3;
  pull.flowMode = 'pull'; pull.pullPolicy = 'all';
  conn(d, prov1, pull).rate = 3;
  conn(d, prov2, pull).rate = 3;     // total want 6 > capacity 3
  steps(e, 1);
  eq(pull.resources, 0, 'nothing pulled (atomic) — capacity too small for the batch');
  eq(prov1.resources, 10, 'provider 1 untouched');
  eq(prov2.resources, 10, 'provider 2 untouched');
});

test('pull-all moves nothing when one provider lacks the filtered colour', () => {
  const { d, e } = setup();
  const provA = node(d, NodeType.POOL); provA.setCount(5, '#aaaaaa');
  const provB = node(d, NodeType.POOL); provB.setCount(5, '#bbbbbb');
  const pull = node(d, NodeType.POOL); pull.flowMode = 'pull'; pull.pullPolicy = 'all';
  const cA = conn(d, provA, pull); cA.rate = 2; cA.colorFilter = '#aaaaaa'; // can supply
  const cB = conn(d, provB, pull); cB.rate = 2; cB.colorFilter = '#cccccc'; // cannot
  steps(e, 1);
  eq(pull.resources, 0, 'nothing pulled — provB cannot supply #cccccc');
  eq(provA.resources, 5, 'provider A untouched (atomic)');
});

// ── Cross-node contention: fair allocation across competing push pools ────────
console.log('\nCross-node push contention');

test('two pools competing for a shared capacity-limited target split fairly', () => {
  // Pool A (5 resources) and Pool B (5 resources) both push into Target (capacity 6).
  // Old behaviour: A fires first, claims all 5; B only gets 1.
  // New behaviour: fair-allocate 6 across A:5 + B:5 → A gets 3, B gets 3.
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(5);
  const b = node(d, NodeType.POOL); b.setCount(5);
  const t = node(d, NodeType.POOL); t.capacity = 6;
  conn(d, a, t).rate = 5;
  conn(d, b, t).rate = 5;
  steps(e, 1);
  eq(t.resources, 6, 'target filled to capacity');
  eq(a.resources + b.resources, 4, 'remaining resources conserved across both pools');
  assert(a.resources >= 2 && a.resources <= 4, `A got a fair share (resources=${a.resources})`);
  assert(b.resources >= 2 && b.resources <= 4, `B got a fair share (resources=${b.resources})`);
});

test('three pools competing for shared capacity get max-min fair shares', () => {
  // Three pools each want 4; target capacity 6.
  // Max-min fair: each pool gets 2 (6 / 3 = 2 each).
  const { d, e } = setup();
  const pools = [
    (() => { const p = node(d, NodeType.POOL); p.setCount(4); return p; })(),
    (() => { const p = node(d, NodeType.POOL); p.setCount(4); return p; })(),
    (() => { const p = node(d, NodeType.POOL); p.setCount(4); return p; })(),
  ];
  const t = node(d, NodeType.POOL); t.capacity = 6;
  for (const p of pools) conn(d, p, t).rate = 4;
  steps(e, 1);
  eq(t.resources, 6, 'target filled to capacity');
  for (const p of pools) {
    assert(p.resources >= 1 && p.resources <= 3, `each pool lost a fair share (remaining=${p.resources})`);
  }
});

test('cross-node push: conservation holds — no resources created or lost', () => {
  // Two pools (total 10) push into target (capacity 6). After step:
  // target + pool remainders must still equal 10.
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(5);
  const b = node(d, NodeType.POOL); b.setCount(5);
  const t = node(d, NodeType.POOL); t.capacity = 6;
  conn(d, a, t).rate = 5;
  conn(d, b, t).rate = 5;
  steps(e, 1);
  eq(a.resources + b.resources + t.resources, 10, 'total conserved');
});

// ── Trader ──────────────────────────────────────────────────────────────────
console.log('\nTrader');

test('trader swaps resources between two pools at the connection rates', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10, '#gold');
  const b = node(d, NodeType.POOL); b.setCount(10, '#wood');
  const t = node(d, NodeType.TRADER);
  conn(d, a, t).rate = 3;  // A pays 3
  conn(d, t, b).rate = 2;  // B pays 2 back
  steps(e, 1);
  eq(a.resources, 9, 'A: 10 - 3 + 2');
  eq(b.resources, 11, 'B: 10 - 2 + 3');
  eq(a.colorMap['#wood'], 2, 'A received wood');
  eq(b.colorMap['#gold'], 3, 'B received gold');
  eq(t.trades, 1, 'one exchange counted');
  eq(t.resources, 0, 'trader holds nothing');
});

test('trade is atomic: nothing moves if one side cannot pay in full', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10);
  const b = node(d, NodeType.POOL); b.setCount(1);
  const t = node(d, NodeType.TRADER);
  conn(d, a, t).rate = 3;
  conn(d, t, b).rate = 2;  // B holds only 1 — cannot pay 2
  steps(e, 1);
  eq(a.resources, 10, 'A unchanged');
  eq(b.resources, 1, 'B unchanged');
  eq(t.trades, 0, 'no exchange');
});

test('trade is atomic: nothing moves if a receiver lacks capacity', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10);
  const b = node(d, NodeType.POOL); b.setCount(5); b.capacity = 6;  // room for 1, x=3 (pays 2 → room 3 < 3? 6-5+2=3 ≥ 3 OK)
  const c = node(d, NodeType.POOL); c.setCount(5); c.capacity = 5;  // pays 1, receives 3 → 5-5+1=1 < 3: blocked
  const t = node(d, NodeType.TRADER);
  conn(d, a, t).rate = 3;
  conn(d, t, c).rate = 1;
  steps(e, 1);
  eq(a.resources, 10, 'A unchanged (C could not receive)');
  eq(c.resources, 5, 'C unchanged');
  eq(t.trades, 0, 'no exchange');
});

test('a full pool can still swap like-for-like (room credited for what it pays)', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10);
  const b = node(d, NodeType.POOL); b.setCount(8, '#wood'); b.capacity = 8; // full, pays 2, receives 2
  const t = node(d, NodeType.TRADER);
  conn(d, a, t).rate = 2;
  conn(d, t, b).rate = 2;
  steps(e, 1);
  eq(b.resources, 8, 'B still full after the swap');
  eq(b.colorMap[DEFAULT_COLOR], 2, 'B now holds 2 of what A paid');
  eq(a.resources, 10, 'A count unchanged by an even swap');
  eq(a.colorMap['#wood'], 2, 'A received wood');
  eq(t.trades, 1, 'exchange happened');
});

test('an unlimited source can be a trade partner (pays freely, accepts nothing)', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.resourceColor = '#gold';
  const b = node(d, NodeType.POOL); b.setCount(10, '#wood');
  const t = node(d, NodeType.TRADER);
  conn(d, s, t).rate = 5;  // source pays 5
  conn(d, t, b).rate = 0;  // B pays nothing back (a gift via trade)
  steps(e, 2);
  eq(b.resources, 20, 'B gained 5/step from the source');
  eq(b.colorMap['#gold'], 10, 'in the source colour');
  eq(s.produced, 10, 'source production tracked');
  eq(t.trades, 2, 'one exchange per step');
});

test('colour filters constrain what each side pays', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL);
  a.addResources(5, '#gold'); a.addResources(5, '#iron');
  a._initialResources = a.resources; a._initialColorMap = { ...a.colorMap };
  const b = node(d, NodeType.POOL); b.setCount(10, '#wood');
  const t = node(d, NodeType.TRADER);
  const cin = conn(d, a, t); cin.rate = 2; cin.colorFilter = '#gold';
  const cout = conn(d, t, b); cout.rate = 3; cout.colorFilter = '#wood';
  steps(e, 1);
  eq(b.colorMap['#gold'], 2, 'B got gold only');
  eq(a.colorMap['#gold'], 3, 'A paid from its gold');
  eq(a.colorMap['#iron'], 5, 'iron untouched');
  eq(a.colorMap['#wood'], 3, 'A received wood');
});

test('pools do not push into a trader on their own (trade routes are trader-driven)', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10);
  const t = node(d, NodeType.TRADER);
  t.activation = ActivationMode.PASSIVE;  // trader never fires
  conn(d, a, t).rate = 3;
  steps(e, 3);
  eq(a.resources, 10, 'A kept its resources');
  eq(t.resources, 0, 'trader holds nothing');
});

test('multiple in/out pairs trade independently in wiring order', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(10, '#gold');
  const b = node(d, NodeType.POOL); b.setCount(10, '#wood');
  const c = node(d, NodeType.POOL); c.setCount(10, '#fish');
  const x = node(d, NodeType.POOL); x.setCount(0);
  const t = node(d, NodeType.TRADER);
  conn(d, a, t).rate = 1;  // pair 1: A pays 1 …
  conn(d, t, b).rate = 2;  //   … B pays 2 back
  conn(d, c, t).rate = 4;  // pair 2: C pays 4 …
  conn(d, t, x).rate = 0;  //   … X pays 0 back
  steps(e, 1);
  eq(a.resources, 11, 'A: 10 - 1 + 2');
  eq(b.resources, 9, 'B: 10 - 2 + 1');
  eq(c.resources, 6, 'C: 10 - 4');
  eq(x.resources, 4, 'X received 4');
  eq(t.trades, 2, 'two exchanges in one step');
});

test('trader conservation: total resources unchanged by any number of trades', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.setCount(20);
  const b = node(d, NodeType.POOL); b.setCount(15);
  const t = node(d, NodeType.TRADER);
  conn(d, a, t).rate = 3;
  conn(d, t, b).rate = 2;
  steps(e, 10);
  eq(a.resources + b.resources, 35, 'total conserved');
  assert(t.trades > 0, 'trades happened');
});

// ── Gap tests: gate inside a feedback loop ──────────────────────────────────
// A gate's output drives an activator back onto its own upstream source, so the
// loop closes THROUGH the gate. This exercises gate routing + activator gating
// + the engine's one-step variable lag together — a combination none of the
// split-mode gate tests cover.

test('gate feedback loop throttles its source once the sink fills (all mode)', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const g = node(d, NodeType.GATE); g.gateMode = 'all';
  const p = node(d, NodeType.POOL);
  conn(d, s, g).rate = 2;
  conn(d, g, p).rate = 2;
  // Activator: source may fire only while pool < 5.
  const act = conn(d, p, s, ConnectionType.STATE);
  act.activator = true; act.actOperator = '<'; act.actValue = 5;
  e.reset();
  for (let i = 0; i < 30; i++) e.doStep();
  // The loop bounds PRODUCTION (the source freezes once the sink crosses the
  // threshold). In-flight units still drain out of the gate afterward, so the
  // pool settles at total production — not at the activator threshold.
  const settled = s.produced;
  assert(settled <= 14, `production is bounded by the feedback loop (got ${settled})`);
  eq(p.resources, settled, 'every produced unit eventually lands in the bounded pool');
  // Run further: nothing changes once the loop has shut the source off.
  for (let i = 0; i < 10; i++) e.doStep();
  eq(s.produced, settled, 'production stays frozen — the loop holds');
});

test('gate feedback respects one-step lag: activator reads the prior step', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const g = node(d, NodeType.GATE); g.gateMode = 'all';
  const p = node(d, NodeType.POOL);
  conn(d, s, g).rate = 2;
  conn(d, g, p).rate = 2;
  const act = conn(d, p, s, ConnectionType.STATE);
  act.activator = true; act.actOperator = '<'; act.actValue = 5;
  e.reset();
  // Step the loop to exactly the point the threshold is crossed. Because the
  // activator reads the previous step's pool value, the source fires one extra
  // time AFTER the sink reaches the threshold — the documented one-step lag.
  for (let i = 0; i < 6; i++) e.doStep();
  eq(p.resources, 5, 'pool reaches the threshold');
  eq(s.produced, 12, 'source produced through the crossing step (lag), not before');
  e.doStep();
  eq(s.produced, 12, 'source is now disabled — no further production');
});

test('gate feedback loop conserves what the source emitted (no leak through the gate)', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const g = node(d, NodeType.GATE); g.gateMode = 'all';
  const p = node(d, NodeType.POOL);
  conn(d, s, g).rate = 2;
  conn(d, g, p).rate = 2;
  const act = conn(d, p, s, ConnectionType.STATE);
  act.activator = true; act.actOperator = '<'; act.actValue = 5;
  e.reset();
  for (let i = 0; i < 12; i++) e.doStep();
  // Everything the source emitted is either sitting in the gate or in the pool —
  // the gate neither created nor destroyed resources in the loop.
  eq(g.resources + p.resources, s.produced,
    `in-gate(${g.resources}) + in-pool(${p.resources}) = produced(${s.produced})`);
});

// ── Custom variables ─────────────────────────────────────────────────────────
console.log('\nCustom variables');

test('interval uniform sample stays in [min, max]', () => {
  const rv = { name: 'r', kind: 'interval', min: 2, max: 5, dist: 'uniform', update: 'step' };
  for (let i = 0; i < 200; i++) {
    const v = sampleCustomVar(rv);
    assert(v >= 2 && v <= 5, `sample ${v} out of range`);
  }
  withRandom(0, () => eq(sampleCustomVar(rv), 2, 'u=0 → min'));
});

test('interval gaussian sample stays in [min, max] and centres', () => {
  const rv = { name: 'r', kind: 'interval', min: 0, max: 10, dist: 'gaussian', update: 'step' };
  let sum = 0;
  const N = 2000;
  for (let i = 0; i < N; i++) {
    const v = sampleCustomVar(rv);
    assert(v >= 0 && v <= 10, `sample ${v} out of range`);
    sum += v;
  }
  const mean = sum / N;
  assert(mean > 4 && mean < 6, `gaussian mean ${mean} should be near 5`);
});

test('array picks only listed values; gaussian favours the middle', () => {
  const rv = { name: 'r', kind: 'array', values: [1, 7, 42], dist: 'uniform', update: 'step' };
  for (let i = 0; i < 100; i++)
    assert([1, 7, 42].includes(sampleCustomVar(rv)), 'picked a listed value');
  rv.dist = 'gaussian';
  const counts = { 1: 0, 7: 0, 42: 0 };
  for (let i = 0; i < 2000; i++) counts[sampleCustomVar(rv)]++;
  assert(counts[7] > counts[1] && counts[7] > counts[42], `middle element most likely: ${JSON.stringify(counts)}`);
});

test('dice uniform follows roll convention; gaussian stays in [X, X*Y]', () => {
  const rv = { name: 'r', kind: 'dice', dice: '2d6', dist: 'uniform', update: 'step' };
  withRandom(0, () => eq(sampleCustomVar(rv), 2, 'all-ones roll'));
  withRandom(0.999, () => eq(sampleCustomVar(rv), 12, 'all-sixes roll'));
  rv.dist = 'gaussian';
  for (let i = 0; i < 200; i++) {
    const v = sampleCustomVar(rv);
    assert(v >= 2 && v <= 12 && v === Math.round(v), `gaussian dice ${v} valid`);
  }
});

test('step-updated random var resamples each step and feeds formulas', () => {
  const { d, e } = setup();
  d.customVars = [{ name: 'flow', kind: 'array', values: [3], dist: 'uniform', update: 'step', value: 0 }];
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p);
  c.rateMode = RateMode.FORMULA; c.formula = 'flow';
  e.reset();
  eq(d.variables.flow, 3, 'sampled at reset');
  e.doStep(); e.doStep();
  eq(p.resources, 6, 'formula read the random var each step');
});

test('play-updated random var holds its value across steps', () => {
  const { d, e } = setup();
  d.customVars = [{ name: 'k', kind: 'interval', min: 0, max: 100, dist: 'uniform', update: 'play', value: 0 }];
  e.reset();
  const first = d.variables.k;
  e.doStep(); e.doStep(); e.doStep();
  eq(d.variables.k, first, 'value unchanged by steps');
});

test('random variables survive JSON round-trip', () => {
  const { d } = setup();
  d.customVars = [
    { name: 'a', kind: 'interval', min: 1, max: 9, dist: 'gaussian', update: 'play', value: 4 },
    { name: 'b', kind: 'array', values: [2, 4, 8], dist: 'uniform', update: 'step', value: 4 },
    { name: 'c', kind: 'dice', dice: '3d4', dist: 'uniform', update: 'step', value: 7 },
  ];
  const d2 = new Diagram(); d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  eq(d2.customVars.length, 3, 'all vars restored');
  eq(d2.customVars[0].dist, 'gaussian', 'dist preserved');
  eq(d2.customVars[0].update, 'play', 'update preserved');
  assert(Array.isArray(d2.customVars[1].values) && d2.customVars[1].values.join() === '2,4,8', 'array values preserved');
  eq(d2.customVars[2].dice, '3d4', 'dice preserved');
});

// ── Math-kind custom variables + math.js formulas ───────────────────────────
console.log('\nMath variables & math.js formulas');

test('math.js syntax works in formulas (power, ternary, functions)', () => {
  assert(typeof math !== 'undefined', 'math.js should be loaded for these tests');
  eq(evalFormula('2 ^ 10'), 1024, 'caret is power, not XOR');
  eq(evalFormula('a > 5 ? 10 : 0', { a: 9 }), 10, 'ternary');
  eq(evalFormula('round(2.6) + max(1, b, 3)', { b: 99 }), 102, 'round/max');
  eq(evalFormula('log(e)'), 1, 'constants');
});

test('older JS-syntax formulas still evaluate through math.js', () => {
  eq(evalFormula('Math.round(2.6)'), 3, 'Math.round resolves via the Math scope');
  eq(evalFormula('Math.min(a, 5)', { a: 3 }), 3, 'Math.min with vars');
});

test('validateFormula accepts both syntaxes, rejects garbage', () => {
  assert(validateFormula('round(x * 2)'), 'math.js syntax valid');
  assert(validateFormula('Math.round(x * 2)'), 'JS syntax valid');
  assert(!validateFormula('2 +* )'), 'garbage rejected');
  assert(!validateFormula(''), 'empty rejected');
});

test('math var computes from params and other custom vars each step', () => {
  const { d, e } = setup();
  d.params = { base: 4 };
  d.customVars = [
    { name: 'roll', kind: 'array', values: [2], dist: 'uniform', update: 'step', value: 0 },
    { name: 'dmg', kind: 'math', formula: 'base + roll * 3', update: 'step', value: 0 },
  ];
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p);
  c.rateMode = RateMode.FORMULA; c.formula = 'dmg';
  e.reset();
  eq(d.variables.dmg, 10, 'math var = base + roll*3 at reset');
  e.doStep(); e.doStep();
  eq(p.resources, 20, 'flow driven by computed var each step');
});

test('play-updated math var freezes its value across steps', () => {
  const { d, e } = setup();
  d.customVars = [
    { name: 'seed', kind: 'interval', min: 0, max: 1000, dist: 'uniform', update: 'step', value: 0 },
    { name: 'snap', kind: 'math', formula: 'seed', update: 'play', value: 0 },
  ];
  e.reset();
  const first = d.variables.snap;
  e.doStep(); e.doStep(); e.doStep();
  eq(d.variables.snap, first, 'play math var holds while seed keeps changing');
});

test('math var formula survives JSON round-trip (and old randomVars key loads)', () => {
  const { d } = setup();
  d.customVars = [{ name: 'm', kind: 'math', formula: 'round(x/2)', update: 'play', value: 0 }];
  const json = JSON.parse(JSON.stringify(d.toJSON()));
  assert(json.customVars && !json.randomVars, 'serialised under customVars');
  const d2 = new Diagram(); d2.loadJSON(json);
  eq(d2.customVars[0].formula, 'round(x/2)', 'formula preserved');
  // Pre-rename saves used the `randomVars` key.
  const d3 = new Diagram();
  d3.loadJSON({ nodes: [], connections: [], randomVars: [{ name: 'old', kind: 'dice', dice: '1d6', dist: 'uniform', update: 'step', value: 3 }] });
  eq(d3.customVars.length, 1, 'legacy randomVars key still loads');
  eq(d3.customVars[0].name, 'old', 'legacy var restored');
});

// ── Seeded RNG & reproducibility ────────────────────────────────────────────
console.log('\nSeeded RNG & reproducibility');

test('SimRandom: same seed yields the same sequence; clears back to Math.random', () => {
  SimRandom.seed('hello');
  const a = [SimRandom.random(), SimRandom.random(), SimRandom.random()];
  SimRandom.seed('hello');
  const b = [SimRandom.random(), SimRandom.random(), SimRandom.random()];
  SimRandom.seed('other');
  const c = SimRandom.random();
  SimRandom.seed(null);
  assert(a.every((v, i) => v === b[i]), 'reseeding replays the sequence');
  assert(a[0] !== c, 'different seed, different stream');
  assert(a.every(v => v >= 0 && v < 1), 'values in [0,1)');
  // Unseeded path delegates to Math.random (so test stubs keep working).
  withRandom(0.42, () => eq(SimRandom.random(), 0.42, 'unseeded uses Math.random'));
});

test('seeded Monte Carlo batches are bit-for-bit reproducible', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p);
  c.rateMode = RateMode.DICE; c.dice = '2d6';
  const r1 = e.runMonteCarlo(20, 10, { seed: 'abc' });
  const r2 = e.runMonteCarlo(20, 10, { seed: 'abc' });
  const r3 = e.runMonteCarlo(20, 10, { seed: 'xyz' });
  const v1 = r1.nodes.find(n => n.id === p.id).samples;
  const v2 = r2.nodes.find(n => n.id === p.id).samples;
  const v3 = r3.nodes.find(n => n.id === p.id).samples;
  assert(v1.every((v, i) => v === v2[i]), 'same seed, identical samples');
  assert(v1.some((v, i) => v !== v3[i]), 'different seed, different samples');
  eq(r1.seed, 'abc', 'seed echoed in the result');
});

test('a batch with no seed of its own uses the diagram\'s saved seed', () => {
  const d = new Diagram(); d.loadJSON(dslParse('seed: 1\nregister x = "random()"\n'));
  const mean = () => new SimEngine(d).runMonteCarlo(50, 3).nodes[0].mean;
  eq(mean(), mean(), 'same saved seed, same batch');
  const e = new SimEngine(d);
  eq(e.runMonteCarlo(50, 3, { seed: '1' }).nodes[0].mean, mean(), 'the saved seed acts as seed 1');
  d.seed = '';
  assert(new SimEngine(d).runMonteCarlo(50, 3).nodes[0].mean !== new SimEngine(d).runMonteCarlo(50, 3).nodes[0].mean, 'unseeded batches still differ');
});

test('cli: a seed saved in the file seeds a batch and a sweep', () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fileseed-')), 'm.econ');
  fs.writeFileSync(f, 'seed: 1\nparam p = 0.5\nregister x = "random() < p ? 1 : 0"\n');
  const cli = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, ...a], { encoding: 'utf8' }).stdout;
  eq(cli('--runs', '200', '--steps', '3'), cli('--runs', '200', '--steps', '3'), 'batch');
  eq(cli('--runs', '200', '--steps', '3'), cli('--runs', '200', '--steps', '3', '--seed', '1'), 'file seed = --seed');
  eq(cli('--sweep', 'p=0:1:3', '--runs', '50', '--steps', '3'), cli('--sweep', 'p=0:1:3', '--runs', '50', '--steps', '3'), 'sweep');
});

test('Monte Carlo accepts a baseJSON override (parameter sweep path)', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p);
  c.rateMode = RateMode.FORMULA; c.formula = 'rate';
  d.params = { rate: 1 };
  const json = d.toJSON();
  json.params = { rate: 5 };
  const res = e.runMonteCarlo(3, 4, { baseJSON: json });
  eq(res.nodes.find(n => n.id === p.id).mean, 20, 'swept param drives the clone');
  eq(d.params.rate, 1, 'live diagram untouched');
});

test('history uses adaptive stride: long runs keep full-range coverage, bounded size', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 1;
  e.reset();
  for (let i = 0; i < 2000; i++) e.doStep();
  assert(e.history.length <= 600, `history bounded (${e.history.length})`);
  assert(e.history.length >= 250, `history not starved (${e.history.length})`);
  const steps = e.history.map(h => h.step);
  assert(steps[0] <= 8, `oldest snapshot near the start (step ${steps[0]})`);
  eq(steps[steps.length - 1], 2000, 'newest snapshot is the last step');
  for (let i = 1; i < steps.length; i++) assert(steps[i] > steps[i - 1], 'steps strictly increasing');
});

test('history stays uniformly spaced across decimations (no post-doubling gaps)', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 1;
  e.reset();
  for (let i = 0; i < 1300; i++) e.doStep();
  const st = e.history.map(h => h.step);
  // After each doubling the retained snapshots must stay on the new stride's
  // grid, so recording continues seamlessly — every gap equals the stride.
  for (let i = 1; i < st.length; i++)
    eq(st[i] - st[i - 1], e._histStride, `uniform spacing at #${i} (${st[i - 1]}→${st[i]})`);
});

test('diagram JSON carries a schema version and loads without one (legacy)', () => {
  const { d } = setup();
  eq(d.toJSON().version, 1, 'version written');
  const d2 = new Diagram();
  d2.loadJSON({ nodes: [], connections: [] }); // pre-version file
  eq(d2.nodes.size, 0, 'legacy file loads');
});

// #50: every engine owns its random stream, so engines stepping in turn (a live
// run during an async Monte Carlo batch) cannot draw from each other's seeds.
function diceEngine(seed) {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
  const c = conn(d, s, p); c.rateMode = RateMode.DICE; c.dice = '1d100';
  d.seed = seed; e.reset();
  return { e, p };
}

test('seeded engines stepping in turn keep their own streams (#50)', () => {
  const alone = seed => { const { e, p } = diceEngine(seed); const t = []; for (let i = 0; i < 6; i++) { e.doStep(); t.push(p.resources); } return t.join(','); };
  const wantA = alone('a'), wantB = alone('b');
  const A = diceEngine('a'), B = diceEngine('b');
  const ta = [], tb = [];
  for (let i = 0; i < 6; i++) { A.e.doStep(); ta.push(A.p.resources); B.e.doStep(); tb.push(B.p.resources); }
  eq(ta.join(','), wantA, 'engine A unaffected by B');
  eq(tb.join(','), wantB, 'engine B unaffected by A');
});

test('a live run stepping mid-batch changes neither the batch nor itself (#50)', () => {
  const batch = live => {
    const { e } = diceEngine('live');
    const job = e._mcTrials(20, 30, { seed: 'x' });
    let r = job.next();
    while (!r.done) { if (live) live.e.doStep(); r = job.next(); }
    return r.value.nodes.map(n => n.mean).join(',');
  };
  const quiet = batch(null);
  const live = diceEngine('live');
  eq(batch(live), quiet, 'same seed, same batch with a live run interleaved');
  const ref = diceEngine('live');
  for (let i = 0; i < live.e.step; i++) ref.e.doStep();
  eq(live.p.resources, ref.p.resources, 'live run matches an uninterrupted replay');
});

// ── Scenario branching: capture / restore ───────────────────────────────────
console.log('\nScenario branching: capture / restore');

test('captureState/restoreState round-trips mid-run state and resumes correctly', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 3;
  e.reset();
  for (let i = 0; i < 4; i++) e.doStep();
  eq(p.resources, 12, 'pool before capture');
  const snap = e.captureState();

  for (let i = 0; i < 4; i++) e.doStep();
  eq(p.resources, 24, 'pool advanced past checkpoint');
  eq(e.step, 8, 'step advanced');

  e.restoreState(snap);
  eq(e.step, 4, 'step restored');
  eq(d.nodes.get(p.id).resources, 12, 'pool restored');
  eq(e.history.length, 5, 'history truncated to checkpoint (step-0 baseline + 4 steps)');

  // The fork can be advanced again — and a second restore replays it.
  e.doStep();
  eq(e.step, 5, 'fork resumes from checkpoint step');
  eq(d.nodes.get(p.id).resources, 15, 'flow continues from restored state');
  e.restoreState(snap);
  eq(d.nodes.get(p.id).resources, 12, 'snapshot restores repeatedly');
});

test('restoreState preserves the Reset baseline (reset returns to run start, not checkpoint)', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(50);
  const dr = node(d, NodeType.DRAIN);
  conn(d, p, dr).rate = 5;
  e.reset();
  for (let i = 0; i < 3; i++) e.doStep();
  eq(p.resources, 35, 'pool drained');
  const snap = e.captureState();
  e.doStep();
  e.restoreState(snap);
  eq(d.nodes.get(p.id).resources, 35, 'restored to checkpoint');
  e.reset();
  eq(d.nodes.get(p.id).resources, 50, 'Reset still returns to the true initial state');
});

test('captureState carries in-flight delay queue contents', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const dl = node(d, NodeType.DELAY); dl.delay = 3;
  const p = node(d, NodeType.POOL);
  conn(d, s, dl).rate = 2;
  conn(d, dl, p).rate = 2;
  e.reset();
  e.doStep(); e.doStep(); // batches now in flight inside the delay
  const inFlight = d.nodes.get(dl.id)._queue.length;
  assert(inFlight > 0, 'delay holds in-flight batches');
  const snap = e.captureState();
  for (let i = 0; i < 6; i++) e.doStep();
  e.restoreState(snap);
  eq(d.nodes.get(dl.id)._queue.length, inFlight, 'in-flight batches restored');
  // Releases continue on the original schedule after the fork.
  for (let i = 0; i < 6; i++) e.doStep();
  assert(d.nodes.get(p.id).resources > 0, 'delayed batches still release after restore');
});

test('captureState/restoreState replays a seeded run identically (RNG position)', () => {
  const { d, e } = setup();
  d.seed = 'fork';
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  const c = conn(d, s, p);
  c.rateMode = RateMode.DICE; c.dice = '2d6';
  e.reset();
  for (let i = 0; i < 3; i++) e.doStep();
  const snap = e.captureState();
  const t1 = [];
  for (let i = 0; i < 2; i++) { e.doStep(); t1.push(d.nodes.get(p.id).resources); }
  e.restoreState(snap);
  const t2 = [];
  for (let i = 0; i < 2; i++) { e.doStep(); t2.push(d.nodes.get(p.id).resources); }
  SimRandom.seed(null);
  eq(t2.join(','), t1.join(','), 'post-restore trace matches the original branch');
});

test('restoreState restores structure removed after the checkpoint', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 1;
  e.reset();
  e.doStep();
  const snap = e.captureState();
  d.removeNode(p.id);
  eq(d.nodes.size, 1, 'node removed');
  e.restoreState(snap);
  eq(d.nodes.size, 2, 'node restored from checkpoint');
  eq(d.connections.size, 1, 'connection restored from checkpoint');
});

// ── Synchronous conditions (tick-start snapshot) ────────────────────────────
console.log('\nSynchronous conditions');

test('activator result does not depend on node insertion order', () => {
  // A pull-mode drain empties P during the fire phase; a source gated by an
  // activator "P >= 5" must see P's tick-start value regardless of whether
  // the drain was inserted before or after it.
  const build = (drainFirst) => {
    const d = new Diagram();
    d.seed = 'sync-a';
    const p = node(d, NodeType.POOL); p.setCount(5);
    let dr, out;
    const mkDrain = () => { dr = node(d, NodeType.DRAIN); dr.flowMode = 'pull'; conn(d, p, dr).rate = 5; };
    const mkSource = () => {
      const s = node(d, NodeType.SOURCE);
      out = node(d, NodeType.POOL);
      conn(d, s, out).rate = 1;
      const a = conn(d, p, s, ConnectionType.STATE);
      a.activator = true; a.actOperator = '>='; a.actValue = 5;
    };
    if (drainFirst) { mkDrain(); mkSource(); } else { mkSource(); mkDrain(); }
    const e = new SimEngine(d);
    e.reset();
    const trace = [];
    for (let i = 0; i < 3; i++) { e.doStep(); trace.push([p.resources, out.resources, dr.drained].join('/')); }
    SimRandom.seed(null);
    return trace.join(' ');
  };
  const first = build(true), second = build(false);
  eq(first, second, 'both insertion orders produce the same trace');
  // Tick-start semantics: on step 1 P started at 5, so the source DOES fire
  // even though the drain empties P within that same tick.
  eq(first, '0/1/5 0/1/5 0/1/5', 'source fired exactly on the step P started at 5');
});

test('trace is invariant under node-array permutation (property test)', () => {
  // A nontrivial seeded diagram (source, pools, conditional gate feed, pull
  // drain, register, activator, trigger). Rebuilding it from the same JSON
  // with the nodes array permuted must yield a byte-identical trace.
  const d = new Diagram();
  d.seed = 'perm';
  const s = node(d, NodeType.SOURCE);
  const a = node(d, NodeType.POOL);
  conn(d, s, a).rate = 2;
  const g = node(d, NodeType.GATE);
  const toGate = conn(d, a, g); toGate.rate = 3;
  toGate.condEnabled = true; toGate.condOperator = '>='; toGate.condValue = 3;
  const b = node(d, NodeType.POOL);
  const c = node(d, NodeType.POOL);
  conn(d, g, b).weight = 2;
  conn(d, g, c).weight = 1;
  const dr = node(d, NodeType.DRAIN); dr.flowMode = 'pull';
  conn(d, b, dr).rate = 2;
  const r = node(d, NodeType.REGISTER); r.formula = 'cv * 2';
  conn(d, c, r, ConnectionType.STATE).variableName = 'cv';
  const s2 = node(d, NodeType.SOURCE);
  const e2 = node(d, NodeType.POOL);
  conn(d, s2, e2).rate = 1;
  const act = conn(d, b, s2, ConnectionType.STATE);
  act.activator = true; act.actOperator = '>='; act.actValue = 2;
  const f = node(d, NodeType.POOL); f.setCount(20); f.activation = ActivationMode.PASSIVE;
  conn(d, f, c).rate = 1;
  conn(d, s2, f, ConnectionType.STATE).trigger = true;

  const json = d.toJSON();
  const runWith = (permute) => {
    const j = JSON.parse(JSON.stringify(json));
    j.nodes = permute(j.nodes);
    const dg = new Diagram(); dg.loadJSON(j);
    const eng = new SimEngine(dg);
    eng.reset();
    const trace = [];
    for (let i = 0; i < 25; i++) {
      eng.doStep();
      trace.push([...dg.nodes.values()].sort((x, y) => x.id.localeCompare(y.id))
        .map(n => `${n.id}=${n.chartValue}`).join(','));
    }
    SimRandom.seed(null);
    return trace.join('\n');
  };
  // Deterministic permutations only (no Math.random in tests).
  const identity = runWith(ns => ns);
  const reversed = runWith(ns => ns.slice().reverse());
  const rotated = runWith(ns => ns.slice(3).concat(ns.slice(0, 3)));
  eq(reversed, identity, 'reversed node order gives an identical trace');
  eq(rotated, identity, 'rotated node order gives an identical trace');
});

test('trigger cascade reads live mid-step state (causal exception)', () => {
  // The drain empties P and triggers T within the same tick. T's activator
  // "P == 0" must see the live, post-pull value (a cascade is a causal
  // reaction inside the step), while an identical automatic node stored
  // after the drain checks the tick-start snapshot and stays put.
  const d = new Diagram();
  d.seed = 'sync-c';
  const p = node(d, NodeType.POOL); p.setCount(5);
  const dr = node(d, NodeType.DRAIN); dr.flowMode = 'pull';
  conn(d, p, dr).rate = 5;
  const t = node(d, NodeType.SOURCE); t.activation = ActivationMode.PASSIVE;
  const out1 = node(d, NodeType.POOL);
  conn(d, t, out1).rate = 1;
  const at = conn(d, p, t, ConnectionType.STATE);
  at.activator = true; at.actOperator = '=='; at.actValue = 0;
  conn(d, dr, t, ConnectionType.STATE).trigger = true;
  const t2 = node(d, NodeType.SOURCE);
  const out2 = node(d, NodeType.POOL);
  conn(d, t2, out2).rate = 1;
  const at2 = conn(d, p, t2, ConnectionType.STATE);
  at2.activator = true; at2.actOperator = '=='; at2.actValue = 0;
  const e = new SimEngine(d);
  e.reset();
  e.doStep();
  SimRandom.seed(null);
  eq(out1.resources, 1, 'cascade-fired node saw live P == 0 and fired');
  eq(out2.resources, 0, 'automatic node saw tick-start P = 5 and did not fire');
});

// ── Async engine API (Monte Carlo runner) ────────────────────────────────────

testAsync('runMonteCarloAsync honours shouldCancel — resolves null, no results', async () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 1;
  // A caller that always asks to stop bails on the first chunk.
  const res = await e.runMonteCarloAsync(1000, 1000, { shouldCancel: () => true });
  assert(res === null, `cancelled batch resolves to null (got ${res && typeof res})`);
});

testAsync('runMonteCarloAsync rejects when a trial fails late, and gives the random stream back', async () => {
  const { d, e } = setup(); conn(d, node(d, NodeType.SOURCE), node(d, NodeType.POOL)).rate = 1; let slices = 0;
  const before = JSON.stringify(SimRandom.getState());
  const failing = e.runMonteCarloAsync(1000, 1000, { seed: 'late', onProgress: () => { slices++; }, perStep: () => { if (slices > 1) throw new Error('late'); } });
  const said = await Promise.race([failing.then(() => 'resolved', err => err.message), new Promise(r => setTimeout(r, 3000, 'never settled'))]);
  eq(said, 'late'); eq(JSON.stringify(SimRandom.getState()), before, 'random stream');
});

testAsync('runMonteCarloAsync completes normally without a cancel signal', async () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 5;
  const res = await e.runMonteCarloAsync(5, 10);
  const pn = res.nodes.find(x => x.id === p.id);
  eq(pn.mean, 50, 'async batch matches the deterministic mean');
});

// ── Economy as code: .econ text format ──────────────────────────────────────
console.log('\nEconomy as code: .econ text format');

// A diagram exercising every serializable feature at once. Used by the
// round-trip tests; extend it whenever a new field is added to the model so
// the DSL keeps covering everything.
function kitchenSink() {
  const d = new Diagram();
  d.meta.name = 'Kitchen Sink';
  d.meta.description = 'Every feature.\nSecond line.';
  d.meta.scheme = 'ocean'; d.meta.bgColor = '#101318'; d.meta.font = 'Space Grotesk';
  d.seed = 'abc';
  d.timeMode = 'async';
  d.params = { mine_rate: 3, tax: 0.25 };
  d.resourceTypes = [{ name: 'Wood', color: '#8d6e63', icon: 'log' }, { name: 'Iron Ore', color: '#b0bec5' }];
  d.customVars = [
    { name: 'luck', kind: 'dice', dice: '2d6', dist: 'gaussian', update: 'step', value: 0 },
    { name: 'span', kind: 'interval', min: 1, max: 10, dist: 'uniform', update: 'play', value: 0 },
    { name: 'pick', kind: 'array', values: [1, 2, 3], dist: 'uniform', update: 'step', value: 0 },
    { name: 'calc', kind: 'math', formula: 'gold * 2', dist: 'uniform', update: 'step', value: 0 },
  ];
  d.aiPlayer = { enabled: true, rules: [{ nodeId: 'x', every: 3, condVar: 'gold', condOp: '>', condVal: 5 }] };
  d.assertions = ['always Gold < 1000', 'eventually Score >= 0'];

  const mk = (t, x, y, label) => { const n = new MNode(t, x, y); n.label = label; return d.addNode(n); };
  const pool = mk(NodeType.POOL, 100, 100, 'Gold'); pool.setCount(50, '#ffd54f'); pool.capacity = 500;
  pool.endEnabled = true; pool.endOperator = '>='; pool.endValue = 400;
  pool.markEnabled = true; pool.markOperator = '<'; pool.markValue = 20;
  const pool2 = mk(NodeType.POOL, 100, 200, 'Gold'); // duplicate label on purpose
  pool2.flowMode = 'pull'; pool2.pullPolicy = 'all'; pool2.activation = 'passive';
  const multi = mk(NodeType.POOL, 100, 300, 'Mixed Bag');
  multi.resources = 30; multi.colorMap = { '#ff0000': 10, '#00ff00': 20 };
  // A node caught mid-run: its live count and colours have drifted from the
  // reset baseline, which is the only state that serializes the baseline back.
  const drifted = mk(NodeType.POOL, 100, 400, 'Drifted');
  drifted.setCount(60, '#ffd54f');
  drifted.resources = 25; drifted.colorMap = { '#ffd54f': 25 };
  const src1 = mk(NodeType.SOURCE, 0, 100, 'Mine'); src1.resourceColor = '#8d6e63';
  const src2 = mk(NodeType.SOURCE, 0, 200, 'Well'); src2.limited = true; src2.resources = 40; src2.fireEvery = 3; src2.firePhase = 1;
  const drain = mk(NodeType.DRAIN, 300, 100, 'Spend');
  const gate = mk(NodeType.GATE, 300, 200, 'Split'); gate.gateMode = 'probabilistic';
  const conv = mk(NodeType.CONVERTER, 300, 300, 'Forge'); conv.inputAmount = 2;
  conv.inputRecipe = [{ color: '#8d6e63', amount: 2 }, { color: '#b0bec5', amount: 1 }];
  const reg = mk(NodeType.REGISTER, 500, 100, 'Score'); reg.formula = 'gold * 2 + luck';
  const reg2 = mk(NodeType.REGISTER, 500, 150, 'Manual'); reg2.value = 7;
  const delay = mk(NodeType.DELAY, 500, 200, 'Ship'); delay.delay = 4;
  const q = mk(NodeType.QUEUE, 500, 300, 'Desk'); q.processTime = 3; q.servers = 2; q.maxLine = 10; q.patience = 5; q.processFormula = 'randomInt(1, 6)';
  const trader = mk(NodeType.TRADER, 700, 100, 'Swap'); trader.activation = 'interactive';

  const c = (a, b, t) => d.addConnection(new MConnection(a.id, b.id, t));
  const c1 = c(src1, pool); c1.rate = 2; c1.interval = 3; c1.chance = 40;
  c1.condEnabled = true; c1.condOperator = 'between'; c1.condValue = 2; c1.condValue2 = 8;
  const c2 = c(pool, drain); c2.rateMode = RateMode.DICE; c2.dice = '2d6'; c2.colorFilter = '#ffd54f';
  const c3 = c(pool, gate); c3.rateMode = RateMode.FORMULA; c3.formula = 'mine_rate * 2';
  const c4 = c(gate, conv); c4.rateMode = RateMode.DISTRIBUTION; c4.distType = 'poisson'; c4.distParam1 = 3;
  c4.weight = 3; c4.pathStyle = 'ortho'; c4.bendPct = 0.3; c4.waypoints = [{ x: 1, y: 2 }, { x: 3, y: 4 }];
  const c5 = c(gate, delay); c5.weightFormula = 'luck * 2'; c5.labelT = 0.25; c5.label = 'lucky path';
  const c6 = c(pool, reg, ConnectionType.STATE); c6.variableName = 'gold';
  const c7 = c(reg, conv, ConnectionType.STATE); c7.activator = true; c7.actOperator = 'between'; c7.actValue = 1; c7.actValue2 = 99;
  const c8 = c(src1, trader, ConnectionType.STATE); c8.trigger = true; c8.triggerChance = 50; c8.triggerEvery = 2;
  const c9 = c(drain, pool2, ConnectionType.STATE); c9.reverseTrigger = true;
  const c10 = c(reg, pool2, ConnectionType.STATE); c10.modifier = true; c10.modMode = 'delta'; c10.modFactor = 2;
  const c11 = c(reg2, multi, ConnectionType.STATE); c11.modifier = true; c11.modFormula = 'round(score * 0.1)';
  const c12 = c(pool2, drain); c12.condEnabled = true; c12.condRefMode = 'variable'; c12.condVariable = 'gold';
  c12.condOperator = '>'; c12.condValue = 5; c12.cpDx = 10; c12.cpDy = -20;

  d.addGroup(Object.assign(new MGroup(50, 50, 400, 300), { label: 'Economy Core', color: '#7cb342', folded: [pool2.id, reg.id], reading: reg.id }));
  d.addNote(Object.assign(new MNote(600, 50), { text: 'Note with "quotes" and\nnewline' }));
  const ch = new MChart(700, 300); ch.label = 'Gold over time'; ch.nodeIds = [pool.id, pool2.id]; ch.chartType = 'area';
  d.addChart(ch);
  return d;
}

test('a mid-run save keeps the authored starting amount', () => {
  const d = new Diagram();
  const src = d.addNode(new MNode(NodeType.SOURCE, 0, 0)); src.label = 'Mine';
  const pool = d.addNode(new MNode(NodeType.POOL, 100, 0)); pool.label = 'Gold';
  pool.setCount(80, '#ffd54f');
  d.addConnection(new MConnection(src.id, pool.id, ConnectionType.RESOURCE)).rate = 1;

  // At rest the baseline and the live count agree, so nothing extra is written
  // and existing files keep their exact shape.
  const atRest = d.toJSON().nodes.find(n => n.label === 'Gold');
  eq(atRest.initialResources, undefined, 'no baseline field written at rest');
  eq(atRest.initialColorMap, undefined, 'no baseline colorMap written at rest');

  // Run a few steps, then serialize mid-run, exactly as autosave would.
  const e = new SimEngine(d);
  e.reset();
  for (let i = 0; i < 5; i++) e.doStep();
  assert(pool.resources !== 80, 'the live count actually moved');
  const saved = JSON.parse(JSON.stringify(d.toJSON()));
  const savedPool = saved.nodes.find(n => n.label === 'Gold');
  eq(savedPool.resources, pool.resources, 'live count still serialized as-is');
  eq(savedPool.initialResources, 80, 'authored baseline recorded alongside it');

  // Reload that file and reset: the run must return to the authored 80, not to
  // wherever the run happened to be when it was written.
  const d2 = new Diagram(); d2.loadJSON(saved);
  const pool2 = [...d2.nodes.values()].find(n => n.label === 'Gold');
  eq(pool2.resources, pool.resources, 'reopens showing the mid-run count');
  const e2 = new SimEngine(d2);
  e2.reset();
  eq(pool2.resources, 80, 'Reset returns to the authored starting amount');
  eq(pool2.colorMap['#ffd54f'], 80, 'and to the authored colours');
  eq(pool2.initialResources, undefined, 'no stray public field left on the node');
});

test('a file with no baseline field keeps the old meaning', () => {
  // Every diagram saved before this field existed: the live count IS the
  // baseline, so loading one must not change how it resets.
  const d = new Diagram();
  d.loadJSON({ nodes: [{ id: 'p1', type: 'pool', x: 0, y: 0, label: 'Gold',
    resources: 42, colorMap: { '#ffd54f': 42 }, capacity: null }], connections: [] });
  const p = d.nodes.get('p1');
  eq(p._initialResources, 42, 'baseline derived from the live count as before');
  const e = new SimEngine(d); e.reset();
  eq(p.resources, 42, 'resets to it');
});

test('kitchen-sink diagram round-trips through .econ text', () => {
  const json1 = kitchenSink().toJSON();
  const json2 = dslParse(dslSerialize(json1));
  const a = JSON.stringify(normalizeEconJSON(json1));
  const b = JSON.stringify(normalizeEconJSON(json2));
  eq(b, a, 'normalized JSON identical after text round trip');
});

test('serialize∘parse is a fixpoint on .econ text', () => {
  const t1 = dslSerialize(kitchenSink().toJSON());
  const t2 = dslSerialize(dslParse(t1));
  eq(t2, t1, 'second serialization byte-identical');
});

test('parsed .econ loads into a Diagram and simulates', () => {
  const json = dslParse([
    'name: Terse Mine',
    'param rate = 2',
    'source Mine @ 80,100',
    'pool Gold @ 240,100 goal >= 19',
    'drain Spend @ 400,100',
    'Mine -> Gold : (rate)',
    'Gold -> Spend : 1',
  ].join('\n'));
  const d = new Diagram(); d.loadJSON(json);
  const e = new SimEngine(d);
  e.reset();
  for (let i = 0; i < 50 && !e.ended; i++) e.doStep();
  assert(e.ended, 'goal reached');
  eq(e.ended.step, 18, 'net +1 per step after the first reaches 19 at step 18');
});

test('.econ sugar: recipes, types, colors, conditions, distributions', () => {
  const json = dslParse([
    'type Wood = #8d6e63',
    'source Lumber @ 0,0 color=Wood',
    'pool Store @ 100,0 = 5 of Wood cap=50',
    'converter Mill @ 200,0 recipe(2 Wood, 1 #b0bec5) out=#ffa726',
    'queue Line @ 300,0 time=3 servers=2',
    'Lumber -> Store : ~poisson(3, 2) 40% every=2 if="self < 40"',
    'Store -> Mill : 2d6 color=Wood',
  ].join('\n'));
  const src = json.nodes.find(n => n.label === 'Lumber');
  eq(src.resourceColor, '#8d6e63', 'type name resolved to color');
  const store = json.nodes.find(n => n.label === 'Store');
  eq(store.capacity, 50, 'cap alias');
  eq(store.colorMap['#8d6e63'], 5, 'start amount typed by name');
  const mill = json.nodes.find(n => n.label === 'Mill');
  eq(mill.inputRecipe.length, 2, 'recipe parsed');
  eq(mill.inputRecipe[0].color, '#8d6e63', 'recipe type name resolved');
  eq(mill.outputColor, '#ffa726', 'out alias');
  const line = json.nodes.find(n => n.label === 'Line');
  eq(line.processTime, 3, 'time alias'); eq(line.servers, 2, 'servers kept');
  const c1 = json.connections[0];
  eq(c1.rateMode, 'distribution', 'distribution rate');
  eq(c1.distType, 'poisson', 'dist type'); eq(c1.distParam1, 3, 'dist p1');
  eq(c1.chance, 40, 'percent token'); eq(c1.interval, 2, 'every alias');
  assert(c1.condEnabled, 'if enables condition'); eq(c1.condOperator, '<', 'cond op');
  const c2 = json.connections[1];
  eq(c2.rateMode, 'dice', 'dice rate'); eq(c2.colorFilter, '#8d6e63', 'color filter via type');
});

test('.econ duplicate labels disambiguate with #N and resolve back', () => {
  const d = new Diagram();
  const a = d.addNode(new MNode(NodeType.POOL, 0, 0)); a.label = 'Gold';
  const b = d.addNode(new MNode(NodeType.POOL, 10, 0)); b.label = 'Gold';
  d.addConnection(new MConnection(a.id, b.id));
  const text = dslSerialize(d.toJSON());
  assert(text.includes('Gold#2'), 'second Gold gets a #2 suffix');
  const back = dslParse(text);
  eq(back.connections[0].sourceId, back.nodes[0].id, 'first Gold resolved');
  eq(back.connections[0].targetId, back.nodes[1].id, '#2 resolved to second node');
});

test('.econ assert directive round-trips diagram assertions', () => {
  const json = dslParse([
    'source Mine @ 0,0', 'pool Gold @ 100,0',
    'Mine -> Gold : 2',
    'assert "always Gold < 100"',
    'assert eventually Gold >= 5', // unquoted remainder also accepted
  ].join('\n'));
  eq(json.assertions.length, 2, 'both assert lines parsed');
  eq(json.assertions[0], 'always Gold < 100', 'quoted form');
  eq(json.assertions[1], 'eventually Gold >= 5', 'bare form');
  const d = new Diagram(); d.loadJSON(json);
  eq(d.assertions.length, 2, 'Diagram carries assertions');
  const text = dslSerialize(d.toJSON());
  eq((text.match(/^assert /gm) || []).length, 2, 'serializer writes assert lines');
  eq(JSON.stringify(dslParse(text).assertions), JSON.stringify(json.assertions), 'assertions survive the round trip');
});

test('.econ parse errors carry the line number', () => {
  let threw = null;
  try { dslParse('pool A @ 0,0\n???'); } catch (e) { threw = e; }
  assert(threw, 'throws on garbage');
  eq(threw.line, 2, 'line number attached');
  assert(/line 2/.test(threw.message), 'message names the line');
  threw = null;
  try { dslParse('A -> B : 1'); } catch (e) { threw = e; }
  assert(threw && /unknown node reference/.test(threw.message), 'unknown ref reported');
});

test('.econ rejects an attribute no node or connection has', () => {
  // `cap=3` mistyped as `capp=3` vanished on load, so the pool had no capacity
  // and nothing said why.
  const msg = (src) => { try { dslParse(src); return ''; } catch (err) { return err.message; } };
  assert(/line 1: unknown pool attribute capp/.test(msg('pool A @ 0,0 = 5 capp=3')), msg('pool A @ 0,0 = 5 capp=3'));
  assert(/line 3: unknown connection attribute evry/.test(msg('pool A @ 0,0\npool B @ 1,1\nA -> B : 1 evry=2')), 'connection attrs too');
  eq(dslParse('pool A @ 0,0 = 5 cap=3').nodes[0].capacity, 3, 'aliases still work');
  eq(dslParse('pool A @ 0,0 capacity=3').nodes[0].capacity, 3, 'full field names still work');
});

// ── Economy as code: assertions ─────────────────────────────────────────────
console.log('\nEconomy as code: assertions');

function assertRig() {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.label = 'Mine';
  const p = node(d, NodeType.POOL); p.label = 'Gold Pool';
  conn(d, s, p).rate = 2;
  return { d, e, p };
}

function runChecked(e, srcs, steps) {
  const checker = new AssertionChecker(srcs.map(parseAssertion));
  e.reset();
  checker.check(e);
  for (let i = 0; i < steps && !e.ended; i++) { e.doStep(); checker.check(e); }
  return checker.finish(e);
}

test('parseAssertion understands every quantifier form', () => {
  eq(parseAssertion('always x > 1').quant, 'always', 'always');
  eq(parseAssertion('never x > 1').quant, 'never', 'never');
  eq(parseAssertion('eventually x > 1').quant, 'eventually', 'eventually');
  eq(parseAssertion('at end: x > 1').quant, 'end', 'at end');
  eq(parseAssertion('at step 25: x > 1').quant, 'step', 'at step');
  eq(parseAssertion('at step 25: x > 1').atStep, 25, 'step number');
  eq(parseAssertion('x > 1').quant, 'end', 'bare expression defaults to end');
  eq(parseAssertion('always: x > 1').expr, 'x > 1', 'optional colon');
  let threw = false;
  try { parseAssertion('always +++'); } catch { threw = true; }
  assert(threw, 'rejects an unparseable expression');
});

test('on average: checks a batch mean against an exact value at 99.9%', () => {
  const a = parseAssertion('on average: K = 3');
  eq(`${a.quant} ${a.expr} ${a.target}`, 'average K 3', 'parses the expression and the exact value');
  let threw = false;
  try { parseAssertion('on average: K'); } catch { threw = true; }
  assert(threw, 'an average check needs "= value"');

  const batch = (src, runs) => {
    const { d, e } = setup();
    const k = node(d, NodeType.REGISTER); k.label = 'K'; k.formula = 'binomial(10, 0.3)';
    const parsed = [parseAssertion(src)];
    const checkers = new Map(), perRun = [];
    e.runMonteCarlo(runs, 1, { seed: 'avg',
      perStep: (eng, r) => { if (!checkers.has(r)) checkers.set(r, new AssertionChecker(parsed)); checkers.get(r).check(eng); },
      onTrialEnd: (eng, r) => { perRun[r] = checkers.get(r).finish(eng); } });
    return summarizeAverages(parsed, perRun)[0];
  };
  const ok = batch('on average: K = 3', 2000);
  assert(ok.pass && ok.lo < 3 && ok.hi > 3 && ok.n === 2000, `mean of binomial(10, 0.3) holds 3: ${JSON.stringify(ok)}`);
  eq(batch('on average: K = 3.3', 2000).pass, false, 'a wrong exact value fails');
  const share = batch('on average: K >= 5 = 0.1502683', 2000);
  assert(share.pass && share.wilson, `a 0/1 expression uses the Wilson interval: ${JSON.stringify(share)}`);

  const [single] = runChecked(setup().e, ['on average: 1 = 1'], 3);
  eq(single.pass, null, 'one run cannot judge an average');
  assert(/batch/.test(single.detail), 'and says a batch is needed');
});

test('parseAssertion edge cases (#49)', () => {
  const err = s => { try { parseAssertion(s); return null; } catch (e) { return e.message; } };
  // A quantifier with no condition used to become an end check on a variable
  // named after the keyword.
  for (const s of ['always', 'Never:', 'eventually', 'at end', 'at end:', 'at step 5', 'at step 5:'])
    assert(/has no expression/.test(err(s) || ''), `"${s}" reports a missing expression (got ${err(s)})`);
  assert(/empty/.test(err('   ')), 'whitespace only is empty');
  eq(parseAssertion('at step 0: x > 1').atStep, 0, 'step 0 checks the starting state');
  for (const s of ['at step -3: x > 1', 'at step 2.5: x > 1', 'always "x > 1', 'at end: a: b > 1'])
    assert(err(s), `"${s}" is rejected`);
});

test('always reports the first violating step; never is its inverse', () => {
  const { e } = assertRig();
  const res = runChecked(e, ['always Gold_Pool < 5', 'never Gold_Pool >= 5'], 10);
  assert(!res[0].pass, 'always fails');
  eq(res[0].failStep, 3, 'first violation at step 3 (2/step: 6 >= 5)');
  assert(!res[1].pass, 'never fails at the same step');
  eq(res[1].failStep, 3, 'same step');
});

test('eventually, at end and at step semantics', () => {
  const { e } = assertRig();
  const res = runChecked(e, [
    'eventually Gold_Pool >= 10',
    'at end: Gold_Pool == 20',
    'at step 4: Gold_Pool == 8',
    'at step 99: Gold_Pool > 0',
    'Gold_Pool == 20',
  ], 10);
  assert(res[0].pass, 'eventually met');
  assert(/step 5/.test(res[0].detail), 'reports first-true step');
  assert(res[1].pass, 'at end true');
  assert(res[2].pass, 'at step 4 true');
  assert(!res[3].pass, 'step beyond run length fails');
  assert(/before step 99/.test(res[3].detail), 'explains the short run');
  assert(res[4].pass, 'bare expression checked at end');
});

test('assertion scope: sanitized labels, duplicates, variables, step', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL); a.label = 'My Gold!'; a.setCount(7);
  const b = node(d, NodeType.POOL); b.label = 'My Gold!'; b.setCount(3);
  d.params = { bonus: 5 };
  e.reset();
  const scope = assertionScope(e);
  eq(scope.My_Gold, 7, 'label sanitized to identifier');
  eq(scope.My_Gold_2, 3, 'duplicate label suffixed');
  eq(scope.bonus, 5, 'params visible via variables');
  eq(scope.step, 0, 'step in scope');
});

test('Monte Carlo perStep/onTrialEnd hooks check every trial', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL); p.label = 'P';
  conn(d, s, p).rate = 1;
  const parsed = [parseAssertion('at end: P == 5')];
  const checkers = new Map();
  const results = [];
  e.runMonteCarlo(4, 5, {
    perStep: (eng, r) => {
      if (!checkers.has(r)) checkers.set(r, new AssertionChecker(parsed));
      checkers.get(r).check(eng);
    },
    onTrialEnd: (eng, r) => { results[r] = checkers.get(r).finish(eng); },
  });
  eq(results.length, 4, 'one result set per trial');
  assert(results.every(rs => rs[0].pass), 'assertion holds in every trial');
});

test('an assertion that names an unknown node fails and says so, whatever its quantifier', () => {
  // Evaluation errors counted as false, so `never Gld > 5` (typo for Gold)
  // passed every run: a design test that could never catch anything.
  const { e } = assertRig();
  const r = runChecked(e, ['never Gold_Pol > 5', 'always Gold_Pol >= 0', 'eventually Gold_Pool > 4 and Mne >= 0', 'always Gold_Pool >= 0 and step >= 0'], 5);
  for (const i of [0, 1, 2]) {
    eq(r[i].pass, false, `${r[i].src} fails`);
    assert(/unknown name/.test(r[i].detail), `${r[i].src} names the problem: ${r[i].detail}`);
  }
  assert(/Gold_Pol/.test(r[0].detail) && /Mne/.test(r[2].detail), 'the detail quotes the unknown name');
  eq(r[3].pass, true, 'known names (nodes, step) still pass');
});

test('an unknown quantifier is a parse error, not an end-of-run check', () => {
  // `sometimes x > 3` parsed as the implicit product sometimes*x > 3.
  let msg = '';
  try { parseAssertion('sometimes Gold > 3'); } catch (err) { msg = err.message; }
  assert(/unknown quantifier "sometimes"/.test(msg), `rejected with a clear message: ${msg}`);
  eq(parseAssertion('not (x > 3)').quant, 'end', 'math keywords are not quantifiers');
  eq(parseAssertion('Gold > 3').quant, 'end', 'a bare comparison still works');
});

// ── Economy as code: generated module ───────────────────────────────────────
console.log('\nEconomy as code: generated module');

function buildTestModule(diagramJSON) {
  const base = path.join(__dirname, '..', 'js');
  const src = buildEconomyModule(diagramJSON,
    fs.readFileSync(path.join(base, 'model.js'), 'utf8'),
    fs.readFileSync(path.join(base, 'engine.js'), 'utf8'),
    { generator: 'test/run.js' });
  const mod = { exports: {} };
  // eslint-disable-next-line no-new-func
  new Function('module', 'exports', src)(mod, mod.exports);
  return mod.exports;
}

test('generated module simulates the embedded economy', () => {
  const { d } = setup();
  const s = node(d, NodeType.SOURCE); s.label = 'Mine';
  const p = node(d, NodeType.POOL); p.label = 'Gold';
  conn(d, s, p).rate = 2;
  const Economy = buildTestModule(d.toJSON());
  const eco = Economy.createEconomy();
  eco.run(10);
  eq(eco.get('Gold'), 20, 'module run matches the engine');
  eq(eco.t, 10, 'clock advanced');
  eq(eco.values().Gold, 20, 'values() maps labels');
  eco.reset();
  eq(eco.t, 0, 'reset rewinds');
  eq(eco.get('Gold'), 0, 'reset restores the baseline');
});

test('generated module set() keeps a pool\'s resource type', () => {
  // set() wrote `resources` and let reconcile() backfill the difference, which
  // types every added unit DEFAULT_COLOR grey. A colour-filtered connection or
  // a converter recipe then refused the units the host game had just added.
  const WOOD = '#8d6e63';
  const { d } = setup();
  const p = node(d, NodeType.POOL); p.label = 'Warehouse'; p.setCount(10, WOOD);
  const mill = node(d, NodeType.POOL); mill.label = 'Mill';
  const c = conn(d, p, mill); c.rate = 5; c.colorFilter = WOOD;

  const Economy = buildTestModule(d.toJSON());
  const eco = Economy.createEconomy();
  eco.set('Warehouse', 50);
  eq(eco.get('Warehouse'), 50, 'set() applies the amount');
  eco.run(20);
  eq(eco.get('Mill'), 50, 'the colour-filtered flow accepts every unit set() added');
  eq(eco.get('Warehouse'), 0, 'and the warehouse empties');

  // Setting downward must not invent a type either.
  const eco2 = Economy.createEconomy();
  eco2.set('Warehouse', 4);
  eco2.run(20);
  eq(eco2.get('Mill'), 4, 'trimming leaves only typed units behind');
});

test('generated module honors seed and param overrides deterministically', () => {
  const { d } = setup();
  const s = node(d, NodeType.SOURCE); s.label = 'Mine';
  const p = node(d, NodeType.POOL); p.label = 'Gold';
  const c1 = conn(d, s, p); c1.rateMode = RateMode.DICE; c1.dice = '1d6';
  d.params = { level: 1 };
  const Economy = buildTestModule(d.toJSON());
  const runOnce = () => Economy.createEconomy({ seed: 'k', params: { level: 4 } }).run(20).get('Gold');
  const a = runOnce(), b = runOnce();
  eq(a, b, 'same seed, same result');
  const eco = Economy.createEconomy({ params: { level: 4 } });
  eq(eco.diagram.params.level, 4, 'param override applied');
  const other = Economy.createEconomy({ seed: 'different-seed' }).run(20).get('Gold');
  assert(typeof other === 'number', 'other seed still simulates');
});

test('generated module set() and fire() manipulate the live run', () => {
  const { d } = setup();
  const p = node(d, NodeType.POOL); p.label = 'Gold'; p.setCount(5);
  const dr = node(d, NodeType.DRAIN); dr.label = 'Sink';
  const btn = node(d, NodeType.POOL); btn.label = 'Buy'; btn.activation = ActivationMode.INTERACTIVE;
  conn(d, p, dr).rate = 1;
  const Economy = buildTestModule(d.toJSON());
  const eco = Economy.createEconomy();
  eco.set('Gold', 100);
  eq(eco.get('Gold'), 100, 'set() writes a pool');
  let threw = false;
  try { eco.set('Sink', 1); } catch { threw = true; }
  assert(threw, 'set() rejects a drain');
  eco.fire('Buy'); // interactive node fires without throwing
  let steps = 0;
  eco.onStep(() => steps++);
  eco.step(3);
  eq(steps, 3, 'onStep callback saw each step');
});

// ── The why layer: feedback-loop detection ──────────────────────────────────
console.log('\nFeedback loops');

test('modifier self-loop classifies by factor sign (interest R, decay B)', () => {
  const { d } = setup();
  const p = node(d, NodeType.POOL); p.label = 'Bank'; p.setCount(100);
  const grow = conn(d, p, p, ConnectionType.STATE);
  grow.modifier = true; grow.modMode = 'rate'; grow.modFactor = 0.1;
  let r = detectLoops(d);
  eq(r.loops.length, 1, 'one loop');
  eq(r.loops[0].type, 'R', 'positive interest reinforces');
  eq(r.loops[0].labels.join(','), 'Bank', 'self loop names the pool');
  grow.modFactor = -0.1;
  r = detectLoops(d);
  eq(r.loops[0].type, 'B', 'decay balances');
});

test('two-node modifier loop: signs multiply (+,− is balancing)', () => {
  const { d } = setup();
  const prey = node(d, NodeType.POOL); prey.label = 'Prey'; prey.setCount(50);
  const pred = node(d, NodeType.POOL); pred.label = 'Predators'; pred.setCount(5);
  const up = conn(d, prey, pred, ConnectionType.STATE);
  up.modifier = true; up.modFactor = 0.05;       // more prey feeds predators
  const down = conn(d, pred, prey, ConnectionType.STATE);
  down.modifier = true; down.modFactor = -0.2;   // predators eat prey
  const r = detectLoops(d);
  eq(r.loops.length, 1, 'one cycle');
  eq(r.loops[0].type, 'B', 'predator-prey is a balancing loop');
  eq(r.loops[0].nodes.length, 2, 'two nodes in the cycle');
});

test('pure resource cycles are circulations (F), not feedback', () => {
  const { d } = setup();
  const a = node(d, NodeType.POOL); a.label = 'TownA'; a.setCount(10);
  const b = node(d, NodeType.POOL); b.label = 'TownB';
  conn(d, a, b).rate = 1;
  conn(d, b, a).rate = 1;
  const r = detectLoops(d);
  eq(r.loops.length, 1, 'one cycle');
  eq(r.loops[0].type, 'F', 'flow-only cycle is a circulation');
});

test('activator operator sets link sign; register formulas probe numerically', () => {
  const { d } = setup();
  // Pool publishes gold; register doubles it; register activates the drain
  // connection's source pool only while low (a < condition = negative link);
  // drain lowers the pool: a balancing control loop.
  const pool = node(d, NodeType.POOL); pool.label = 'Gold'; pool.setCount(20);
  const reg = node(d, NodeType.REGISTER); reg.label = 'Score'; reg.formula = 'gold * 2';
  const pub = conn(d, pool, reg, ConnectionType.STATE); pub.variableName = 'gold';
  const act = conn(d, reg, pool, ConnectionType.STATE);
  act.activator = true; act.actOperator = '<'; act.actValue = 100;
  const r = detectLoops(d);
  eq(r.loops.length, 1, 'one loop through the register');
  const loop = r.loops[0];
  eq(loop.type, 'B', 'one negative activator link makes it balancing');
  // The formula edge (gold → Score) probed positive; activator negative.
  const signs = loop.links.map(l => l.sign).sort().join(',');
  eq(signs, '-1,1', 'probe found +, operator found −');
});

test('negative-slope rate formulas probe as balancing feedback', () => {
  const { d } = setup();
  const src = node(d, NodeType.SOURCE); src.label = 'Mint';
  const pool = node(d, NodeType.POOL); pool.label = 'Gold'; pool.setCount(0);
  const reg = node(d, NodeType.REGISTER); reg.label = 'Level';
  conn(d, pool, reg, ConnectionType.STATE).variableName = 'gold';
  const flow = conn(d, src, pool);
  flow.rateMode = RateMode.FORMULA; flow.formula = 'max(0, 10 - gold)';
  const r = detectLoops(d);
  // gold → (rate formula, negative slope) → Gold inflow: a balancing loop.
  const b = r.loops.find(l => l.type === 'B');
  assert(b, 'balancing loop found via formula probe');
  assert(b.links.some(l => l.sign === -1), 'formula edge probed negative');
});

test('triggers are positive links; reverse triggers negative', () => {
  const { d } = setup();
  const a = node(d, NodeType.POOL); a.label = 'A'; a.setCount(1);
  const b = node(d, NodeType.POOL); b.label = 'B'; b.setCount(1);
  const t1 = conn(d, a, b, ConnectionType.STATE); t1.trigger = true;
  const t2 = conn(d, b, a, ConnectionType.STATE); t2.reverseTrigger = true;
  const r = detectLoops(d);
  eq(r.loops.length, 1, 'one loop');
  eq(r.loops[0].type, 'B', 'trigger (+) times reverse trigger (−) balances');
});

test('loop enumeration dedupes, caps and reports truncation', () => {
  const { d } = setup();
  // A dense all-to-all state-modifier graph has factorially many cycles.
  const nodes = [];
  for (let i = 0; i < 7; i++) { const n = node(d, NodeType.POOL); n.label = 'N' + i; nodes.push(n); }
  for (const x of nodes) for (const y of nodes) {
    if (x === y) continue;
    const c = conn(d, x, y, ConnectionType.STATE);
    c.modifier = true; c.modFactor = 1;
  }
  const r = detectLoops(d, { maxLoops: 25 });
  eq(r.loops.length, 25, 'capped at maxLoops');
  assert(r.truncated, 'truncation reported');
  const keys = new Set(r.loops.map(l => l.nodes.join('>')));
  eq(keys.size, 25, 'no duplicate cycles');
});

test('cli --loops prints the loop table', () => {
  const { execFileSync } = require('child_process');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loops-test-'));
  const f = path.join(dir, 'loop.econ');
  fs.writeFileSync(f, [
    'pool Bank @ 0,0 = 100',
    'Bank ~> Bank mod="rate 0.1"',
  ].join('\n'));
  const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, '--loops'], { encoding: 'utf8' });
  assert(/^R  Bank -> Bank/m.test(out), 'reinforcing self-loop printed');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cli evaluates formulas without the mathjs package (#45)', () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomath-test-'));
  // Preload that makes require('mathjs') fail, as on a fresh clone without npm install.
  const block = path.join(dir, 'block.js');
  fs.writeFileSync(block, `const M = require('module'); const r = M._resolveFilename;
M._resolveFilename = function (req, ...a) { if (req === 'mathjs') throw new Error('blocked'); return r.call(this, req, ...a); };`);
  const { d } = setup();
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
  p.label = 'Pool';
  const c = conn(d, s, p); c.rateMode = RateMode.FORMULA; c.formula = 'max(2, 3)';
  const f = path.join(dir, 'd.json');
  fs.writeFileSync(f, JSON.stringify(d.toJSON()));
  const res = spawnSync(process.execPath, ['-r', block, path.join(__dirname, '..', 'cli.js'), f, '--steps', '2'], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  eq(res.status, 0, 'cli exits cleanly: ' + res.stderr);
  const rows = res.stdout.trim().split('\n');
  const col = rows[0].split(',').indexOf('Pool');
  eq(Number(rows[rows.length - 1].split(',')[col]), 6, 'formula rate applied for two steps');
});

// ── Phase portrait chart type ───────────────────────────────────────────────
console.log('\nPhase portraits');

test('phase chart type round-trips through JSON and .econ text', () => {
  const d = new Diagram();
  const a = d.addNode(new MNode(NodeType.POOL, 0, 0)); a.label = 'Prey';
  const b = d.addNode(new MNode(NodeType.POOL, 100, 0)); b.label = 'Predators';
  const ch = new MChart(200, 0); ch.label = 'Portrait'; ch.chartType = 'phase';
  ch.nodeIds = [a.id, b.id];
  d.addChart(ch);
  const back = new Diagram(); back.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
  eq([...back.charts.values()][0].chartType, 'phase', 'JSON round trip keeps the type');
  const text = dslSerialize(d.toJSON());
  assert(/type=phase/.test(text), '.econ writes type=phase');
  const parsed = dslParse(text);
  eq(parsed.charts[0].chartType, 'phase', '.econ parse keeps the type');
  eq(parsed.charts[0].nodeIds.length, 2, 'both axes tracked');
});

// ── The why layer: spike attribution ────────────────────────────────────────
console.log('\nSpike attribution');

test('checkpoint restores the formula clock before the first resumed transfer', () => {
  const resumed = new SimEngine(new Diagram());
  for (const prefix of ['', 'param step = 7', '']) {
    const {d,e} = setup();
    d.loadJSON(dslParse(prefix + '\nsource In @ 100,100\npool Box @ 300,100 = 0\nIn -> Box : (step)'));
    steps(e, 2);
    const state = e.captureState();
    if (prefix) delete state.stepBuiltin; // legacy checkpoint with a user-defined clock
    resumed.restoreState(state);
    eq(resumed.diagram.variables.step, prefix ? 7 : 2);
    e.doStep(); resumed.doStep();
    eq(JSON.stringify(resumed.history), JSON.stringify(e.history));
  }
});

test('pool net change starts from a newly authored pool without Reset', () => {
  const {d,e} = setup();
  const src = node(d, NodeType.SOURCE), pool = node(d, NodeType.POOL);
  pool.setCount(8);
  conn(d,src,pool).rate = 2;
  const wire = conn(d,pool,node(d, NodeType.REGISTER),ConnectionType.STATE);
  wire.readNet = true;
  e.doStep();
  eq(e.stateReading(wire), 2);
});

test('pool net change uses completed balances including clicks, edits and modifiers', () => {
  const { d, e } = setup();
  d.loadJSON(dslParse(`economy v1
source Drop @ 100,100 interactive
pool Wallet @ 300,100 = 4
drain Spend @ 500,100
source Topup @ 100,300
register Mirror @ 300,300
Drop -> Wallet : 2
Wallet -> Spend : (step == 1 or step == 3 ? 1 : 0)
Topup -> Wallet : (step == 1 ? 1 : 0)
Topup ~> Wallet mod="step (step == 4 ? 3 : 0)"
Wallet ~> Mirror name=net readNet=true`));
  d.loadJSON(dslParse(dslSerialize(d.toJSON())));
  const [drop, wallet] = d.nodes.keys();
  e.reset();
  eq(d.variables.net, 0);
  for (const expected of [0, 2, -1, 3, -1, 0]) {
    if (e.step === 1) { e.fireInteractive(drop); eq(d.variables.net, 0); }
    if (e.step === 4) e.setAmount(wallet, { by: -1 });
    const other = new SimEngine(new Diagram());
    other.restoreState(e.captureState());
    e.doStep(); other.doStep();
    eq(d.variables.Mirror, expected);
    eq(other.diagram.variables.net, expected);
  }
  while (e.step < 600) e.doStep();
  e.fireInteractive(drop); e.doStep(); eq(d.variables.net, 2);
  e.doStep(); eq(d.variables.net, 0);
  e.reset(); eq(d.variables.net, 0);
});

test('receipt signal: color, stock-neutral arrivals, order independence and DSL round trip', () => {
  const model = `economy v1
type Red = #ff0000
type Blue = #0000ff
source Supply @ 100,100 color=Red
source Other @ 100,200 color=Blue
pool Wallet @ 300,100 = 1 of Red
drain Spend @ 500,100
source Reward @ 300,300
pool Points @ 500,300 = 0
register Mirror @ 400,450
Supply -> Wallet : (step == 1 ? 1 : 0)
Other -> Wallet : (step == 3 ? 1 : 0)
Wallet -> Spend : (step == 2 ? 0 : 1)
Reward -> Points : 1
Wallet ~> Reward act="> 0" readReceived=true color=Red
Wallet ~> Mirror name=arrived readReceived=true`;
  const d = new Diagram();
  d.loadJSON(dslParse(model));
  const saved = dslSerialize(d.toJSON());
  assert(saved.includes('readReceived=true'), saved);
  for (const reverse of [false,true]) {
    const json = dslParse(saved);
    if (reverse) { json.nodes.reverse(); json.connections.reverse(); }
    const diagram = new Diagram(); diagram.loadJSON(json);
    const e = new SimEngine(diagram);
    e.reset();
    const lookup = label => [...diagram.nodes.values()].find(n => n.label === label);
    const path = [];
    eq(diagram.variables.arrived, 0);
    for (let i = 0; i < 4; i++) {
      e.doStep();
      eq(lookup('Mirror').value, diagram.variables.arrived);
      path.push([lookup('Wallet').resources, diagram.variables.arrived, lookup('Points').resources]);
    }
    eq(JSON.stringify(path), '[[1,1,0],[1,0,1],[1,1,1],[0,0,1]]');
    e.reset(); eq(diagram.variables.arrived, 0);
  }
});

test('receipt signal: blocked and aggregated clicks, checkpoint and sampling stride', () => {
  const {d,e} = setup();
  const src = node(d,NodeType.SOURCE), wallet = node(d,NodeType.POOL), r = node(d,NodeType.REGISTER);
  src.activation = 'interactive'; wallet.capacity = 2;
  conn(d, src, wallet).rate = 1;
  const signal = conn(d,wallet,r,ConnectionType.STATE);
  signal.readReceived = true; signal.variableName = 'arrived';
  e.reset();
  for (let i = 0; i < 3; i++) e.fireInteractive(src.id);
  eq(d.variables.arrived, 0);
  const other = new SimEngine(new Diagram());
  other.restoreState(e.captureState());
  other.doStep();
  eq(other.diagram.variables.arrived, 2);
  e.restoreState(other.captureState());
  e.fireInteractive(src.id);
  eq(d.variables.arrived, 2);
  e.doStep(); eq(d.variables.arrived, 0);
  while (e.step < 600) e.doStep();
  e.setAmount(wallet.id, {to:0});
  e.fireInteractive(src.id); e.doStep();
  eq(d.variables.arrived, 1);
  e.doStep(); eq(d.variables.arrived, 0);
  eq(e.history.at(-1).flows.pools[wallet.id].received[src.resourceColor || '#9e9e9e'], 1);
});

test('pool receipts distinguish colors and actual payments across a trade', () => {
  const { d, e } = setup();
  const a = node(d, NodeType.POOL), b = node(d, NodeType.POOL), t = node(d, NodeType.TRADER);
  a.setCount(3, '#ff0000'); b.setCount(3, '#0000ff');
  conn(d, a, t).rate = 1; conn(d, t, b).rate = 1;
  steps(e, 1);
  const rows = e.history[1].flows.pools;
  eq(rows[a.id].received['#0000ff'], 1);
  eq(rows[b.id].received['#ff0000'], 1);
  eq(rows[a.id].sent, 1); eq(rows[b.id].sent, 1);
  eq(a.resources, 3); eq(b.resources, 3);
});

test('pool receipts survive a checkpoint, between-step clicks and history thinning', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
  s.activation = 'interactive'; s.resourceColor = '#ff0000';
  conn(d, s, p).rate = 1;
  e.reset(); e.fireInteractive(s.id);
  const restored = new SimEngine(new Diagram());
  restored.restoreState(e.captureState());
  restored.fireInteractive(s.id);
  restored.doStep();
  eq(restored.history[1].flows.pools[p.id].received['#ff0000'], 2);
  for (let i = 1; i < 600; i++) {
    restored.fireInteractive(s.id);
    restored.doStep();
  }
  eq(restored.history[1].step, 2);
  eq(restored.history[1].flows.pools[p.id].received['#ff0000'], 3);
  eq(restored.history.at(-1).flows.pools[p.id].received['#ff0000'], 2);
  assert(!SimEngine._mergeFlows({ conns: {}, mods: {} }, restored.history[1].flows).pools);
});

test('history records a step-0 baseline and per-span flows', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.label = 'Mine';
  const p = node(d, NodeType.POOL); p.label = 'Gold';
  const c = conn(d, s, p); c.rate = 2;
  steps(e, 3);
  eq(e.history[0].step, 0, 'baseline at step 0');
  eq(e.history.length, 4, 'baseline + 3 steps');
  eq(e.history[1].flows.conns[c.id], 2, 'flow recorded on the entry');
  eq(Object.keys(e.history[0].flows.conns).length, 0, 'baseline has no flows');
});

test('attributeChange balances inflow, outflow and delta exactly', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.label = 'Mine';
  const p = node(d, NodeType.POOL); p.label = 'Gold';
  const dr = node(d, NodeType.DRAIN); dr.label = 'Spend';
  const cin = conn(d, s, p); cin.rate = 3;
  const cout = conn(d, p, dr); cout.rate = 1;
  steps(e, 5);
  const a = attributeChange(d, e.history, p.id, 3);
  eq(a.delta, 2, 'net +2 per settled step');
  eq(a.entries.length, 2, 'one inflow, one outflow');
  const inflow = a.entries.find(x => x.kind === 'flow in');
  const outflow = a.entries.find(x => x.kind === 'flow out');
  eq(inflow.amount, 3, 'inflow from Mine');
  eq(inflow.label, 'from Mine', 'inflow labeled by source');
  eq(outflow.amount, -1, 'outflow to Spend');
  eq(a.residual, 0, 'fully accounted');
  // Drain semantics: cumulative intake only, no outflows.
  const ad = attributeChange(d, e.history, dr.id, 3);
  eq(ad.delta, 1, 'drained grows by intake');
  eq(ad.entries.length, 1, 'single inflow entry');
  eq(ad.entries[0].amount, 1, 'intake amount');
});

test('modifier deltas are attributed with applied amounts', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.label = 'Bank'; p.setCount(100);
  const m = conn(d, p, p, ConnectionType.STATE);
  m.modifier = true; m.modMode = 'rate'; m.modFactor = 0.1;
  steps(e, 1);
  const a = attributeChange(d, e.history, p.id, 1);
  eq(a.delta, 10, '10% interest applied');
  eq(a.entries.length, 1, 'one modifier entry');
  eq(a.entries[0].kind, 'modifier', 'kind is modifier');
  eq(a.entries[0].amount, 10, 'applied amount recorded');
  eq(a.residual, 0, 'fully accounted');
});

test('converter consumption lands in the residual, keeping the identity', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.label = 'Mine';
  const cv = node(d, NodeType.CONVERTER); cv.label = 'Forge'; cv.inputAmount = 2;
  const p = node(d, NodeType.POOL); p.label = 'Out';
  conn(d, s, cv).rate = 2;
  conn(d, cv, p).rate = 1;
  steps(e, 4);
  for (let i = 1; i < e.history.length; i++) {
    const a = attributeChange(d, e.history, cv.id, i);
    const sum = a.entries.reduce((x, y) => x + y.amount, 0) + a.residual;
    eq(sum, a.delta, `identity holds at entry ${i}`);
  }
});

test('a gate records what each output was due and which one was short of room', () => {
  for (const mode of ['deterministic', 'probabilistic', 'bag']) {
    const { d, e } = setup();
    const s = node(d, NodeType.SOURCE), g = node(d, NodeType.GATE), a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
    g.gateMode = mode; a.capacity = 40;
    conn(d, s, g).rate = 10;
    const ca = conn(d, g, a), cb = conn(d, g, b);
    ca.weight = 7; cb.weight = 3;
    steps(e, 4);
    assert(e.history.every(h => !h.flows.short), `${mode}: room for all, so nothing is short`);
    steps(e, 1500);                                   // a fills; the stride doubles, so records merge
    const f = e.history.find(h => h.flows.short).flows, due = f.due[ca.id] + f.due[cb.id];
    assert(e._histStride > 1 && f.short[ca.id] && !f.short[cb.id], `${mode}: only the full output is short`);
    assert(Math.abs(due - (f.conns[ca.id] || 0) - (f.conns[cb.id] || 0)) < 1e-6, `${mode}: due adds up to what went out`);
    assert(Math.abs(f.due[ca.id] / due - 0.7) < 1e-6, `${mode}: due follows the weights`);
  }
});

test('a trader records which side fell short, also when it loses its turn at a shared payer', () => {
  const { d, e } = setup();
  const bank = node(d, NodeType.POOL), t1 = node(d, NodeType.TRADER), t2 = node(d, NodeType.TRADER), a = node(d, NodeType.POOL), b = node(d, NodeType.POOL);
  bank.setCount(4); a.setCount(9); b.setCount(9);
  for (const [t, p] of [[t1, a], [t2, b]]) { conn(d, bank, t).rate = 3; conn(d, t, p).rate = 1; }
  steps(e, 1);
  const lost = [t1, t2].filter(t => !t.trades), snag = e.tradeSnags.get(lost[0].id);
  assert(lost.length === 1 && e.tradeSnags.size === 1, 'one trade went through, one fell short');
  assert(snag.id === bank.id && snag.why === 'goods' && snag.has === 1 && snag.need === 3, 'the bank had 1 of 3 left');
  bank.setCount(50); steps(e, 1);
  assert(e.tradeSnags.size === 0, 'a step in which all trade leaves no note');
});

test('flows merge through stride decimation: attribution still adds up', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.label = 'Mine';
  const p = node(d, NodeType.POOL); p.label = 'Gold';
  const c = conn(d, s, p); c.rate = 1;
  steps(e, 1500); // stride doubles past 600 entries
  assert(e._histStride > 1, 'stride actually doubled');
  for (let i = 1; i < e.history.length; i++) {
    const a = attributeChange(d, e.history, p.id, i);
    const span = e.history[i].step - e.history[i - 1].step;
    eq(a.delta, span, `delta spans ${span} steps at entry ${i}`);
    eq(a.entries[0].amount, span, 'merged flows cover the whole span');
    eq(a.residual, 0, 'nothing lost in decimation');
  }
});

test('attributeChange handles registers and the run start', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.label = 'Gold'; p.setCount(4);
  const r = node(d, NodeType.REGISTER); r.label = 'Score'; r.formula = 'gold * 2';
  conn(d, p, r, ConnectionType.STATE).variableName = 'gold';
  const s = node(d, NodeType.SOURCE); s.label = 'Mine';
  conn(d, s, p).rate = 1;
  steps(e, 2);
  const a0 = attributeChange(d, e.history, p.id, 0);
  assert(a0.initial, 'index 0 flagged as run start');
  const ar = attributeChange(d, e.history, r.id, 2);
  assert(ar.register, 'register flagged');
  eq(ar.entries.length, 0, 'no flow entries for a register');
  assert(Math.abs(ar.delta - 2) < 1e-9, 'register delta reflects formula inputs');
});

// The steps() helper resets first, so nothing here used to exercise a fresh
// engine. In the app that is the whole first-run path: boot on an empty canvas,
// draw a Source into a Pool, press Run. Only reset() seeded the flow
// accumulator, so the first transfer threw, and with it went _record and
// onStep: the step counter stuck at 0 and every chart stayed empty while the
// node values on the canvas kept climbing.
test('a fresh engine steps without a reset first', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.label = 'Mine';
  const p = node(d, NodeType.POOL); p.label = 'Gold';
  conn(d, s, p).rate = 2;
  for (let i = 0; i < 3; i++) e.doStep();   // deliberately no reset()
  eq(e.step, 3, 'stepped three times');
  eq(p.resources, 6, 'resources actually moved');
  eq(e.history.length, 3, 'every step recorded');
  eq(attributeChange(d, e.history, p.id, 2).entries[0].amount, 2, 'flows attributed');
});

test('cli --why prints an attribution table', () => {
  const { execFileSync } = require('child_process');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'why-test-'));
  const f = path.join(dir, 'mine.econ');
  fs.writeFileSync(f, [
    'source Mine @ 0,0', 'pool Gold @ 100,0', 'drain Spend @ 200,0',
    'Mine -> Gold : 3', 'Gold -> Spend : 1',
  ].join('\n'));
  const cli = path.join(__dirname, '..', 'cli.js');
  const run = (args) => {
    try {
      return execFileSync(process.execPath, [cli, ...args],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) { return String(err.stderr || ''); }
  };
  // Capture stderr: spawn with stderr piped via a wrapper.
  const { spawnSync } = require('child_process');
  const res = spawnSync(process.execPath, [cli, f, '--steps', '10', '--why', 'Gold@5'], { encoding: 'utf8' });
  assert(/why Gold: step 4 -> 5/.test(res.stderr), 'header names node and span');
  assert(/\+3\s+from Mine \(flow in\)/.test(res.stderr), 'inflow row printed');
  assert(/-1\s+to Spend \(flow out\)/.test(res.stderr), 'outflow row printed');
  const bad = spawnSync(process.execPath, [cli, f, '--steps', '5', '--why', 'Nope'], { encoding: 'utf8' });
  eq(bad.status, 1, 'unknown node fails fast');
  assert(run([f, '--steps', '5']).length > 0, 'plain run unaffected');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ── Economy as code: CLI end-to-end ─────────────────────────────────────────
test('generated module reports typos instead of ignoring them', () => {
  const { d } = setup();
  d.params = { rate: 2 };
  const s = node(d, NodeType.SOURCE); s.label = 'Mine';
  const p = node(d, NodeType.POOL); p.label = 'Gold';
  conn(d, s, p).rate = 2;
  const Economy = buildTestModule(d.toJSON());
  const throwsLike = (fn, re, msg) => { let m = ''; try { fn(); } catch (err) { m = err.message; } assert(re.test(m), `${msg}: ${m}`); };
  throwsLike(() => Economy.createEconomy({ params: { rat: 3 } }), /unknown param "rat"/, 'a mistyped param');
  eq(Economy.createEconomy({ params: { rate: 3 } }).diagram.params.rate, 3, 'a real param still applies');
  const eco = Economy.createEconomy();
  throwsLike(() => eco.get('Gld'), /get\(\): no node or variable named "Gld"/, 'get() of an unknown name');
  eq(eco.get('rate'), 2, 'get() still falls back to variables');
  throwsLike(() => eco.fire('Gold'), /fire\(\): "Gold" is not interactive/, 'fire() of a non-interactive node');
});

test('generated module refuses to run formulas without math.js', () => {
  // Without a global math every formula evaluated to 0, so the economy froze
  // with no error.
  const { d } = setup();
  d.params = { rate: 2 };
  const s = node(d, NodeType.SOURCE); s.label = 'Mine';
  const p = node(d, NodeType.POOL); p.label = 'Gold';
  const c = conn(d, s, p); c.rateMode = RateMode.FORMULA; c.formula = 'rate';
  const Economy = buildTestModule(d.toJSON());
  const saved = global.math;
  let m = '';
  try { delete global.math; Economy.createEconomy().step(2); } catch (err) { m = err.message; } finally { global.math = saved; }
  assert(/needs math\.js/.test(m), `explains the missing dependency: ${m}`);
  eq(Economy.createEconomy().step(2).get('Gold'), 4, 'runs once math is present');
});

console.log('\nEconomy as code: CLI');

test('cli prints assertion results without colour codes when not on a terminal', () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'econ-cli-tty-'));
  const econPath = path.join(dir, 'g.econ');
  fs.writeFileSync(econPath, 'source Mine @ 0,0\npool Gold @ 100,0\nMine -> Gold : 1\n');
  const cli = path.join(__dirname, '..', 'cli.js');
  const r = spawnSync(process.execPath, [cli, econPath, '--steps', '3', '--assert', 'always Gold >= 0'], { encoding: 'utf8' });
  assert(/PASS/.test(r.stderr), 'result printed');
  assert(!/\x1b\[/.test(r.stderr), 'no ANSI escapes in piped output');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cli rejects a malformed numeric option instead of running a different economy', () => {
  // parseFloat/parseInt stop at the first character they cannot use, so
  // `--param carrying=1,000` ran with a carrying capacity of 1 and exited 0:
  // a different simulation than the one asked for, with nothing to say so.
  const { execFileSync } = require('child_process');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'econ-cli-num-'));
  const econPath = path.join(dir, 'mine.econ');
  fs.writeFileSync(econPath, [
    'param rate = 2',
    'source Mine @ 0,0', 'pool Gold @ 100,0',
    'Mine -> Gold : (rate)',
  ].join('\n'));
  const cli = path.join(__dirname, '..', 'cli.js');
  const run = (args) => {
    try { return { out: execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), err: '', code: 0 }; }
    catch (e) { return { out: String(e.stdout || ''), err: String(e.stderr || ''), code: e.status }; }
  };

  for (const bad of ['rate=1,000', 'rate=abc', 'rate=3x', 'rate=']) {
    const r = run([econPath, '--steps', '5', '--param', bad]);
    eq(r.code, 1, `--param ${bad} is a usage error`);
    assert(/expects a number|expects name=value/.test(r.err), `--param ${bad} says why`);
  }
  for (const good of ['rate=3', 'rate=2.5', 'rate=1e2', 'rate=-4', 'rate=.5']) {
    eq(run([econPath, '--steps', '5', '--param', good]).code, 0, `--param ${good} still runs`);
  }
  // A mistyped name ran the diagram's own value and exited 0.
  const typo = run([econPath, '--steps', '5', '--param', 'rat=3']);
  eq(typo.code, 1, '--param with an unknown name is a usage error');
  assert(/unknown param "rat".*rate/.test(typo.err), `--param typo names the params: ${typo.err}`);
  eq(run([econPath, '--steps', '30x']).code, 1, '--steps 30x is a usage error');
  eq(run([econPath, '--steps', '5', '--runs', '2y']).code, 1, '--runs 2y is a usage error');
  eq(run([econPath, '--steps', '5', '--pass-rate', 'high']).code, 1, '--pass-rate high is a usage error');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cli --compare finds hidden path differences and matches seeded CSV runs', () => {
  const { spawnSync } = require('child_process');
  const run = (model, ...args) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'),
    path.join(__dirname, '..', 'docs', model + '.econ'), ...args], { encoding: 'utf8' });
  const pair = run('repayment', '--compare', 'wage=2:3', '--steps', '14');
  eq(pair.status, 0, pair.stderr);
  const result = JSON.parse(pair.stdout);
  eq(result.seed, 'settlement');
  const paid = result.nodes.find(n => n.label === 'Paid');
  eq(paid.firstDifference.step, 5);
  eq(paid.lastDifference.step, 9);
  eq(paid.sustainedAgreementFrom, 10);
  eq(paid.lastShared.from, 15);
  eq(paid.lastShared.to, 15);
  const args = ['--steps', '12', '--seed', '42'];
  const out = run('restock', ...args, '--compare', 'delivery=1:5');
  eq(out.status, 0, out.stderr);
  const shop = JSON.parse(out.stdout);
  eq(shop.nodes.find(n => n.label === 'Shelf').firstDifference.step, 1);
  eq(shop.nodes.find(n => n.label === 'Sales').firstDifference.step, 6);
  for (const side of ['from', 'to']) {
    const csv = run('restock', ...args, '--param', 'delivery=' + shop.parameter[side]).stdout.trim().split('\n');
    const labels = csv.shift().split(',');
    for (const n of shop.nodes) for (const point of [n.firstDifference, n.lastDifference, n.lastShared]) {
      if (point) eq(point[side], Number(csv[point.step].split(',')[labels.indexOf(n.label)]));
    }
  }
  for (const bad of [['--emit', 'out.js'], ['--runs', '2'], ['--param', 'delivery=3'], ['--check']])
    eq(run('restock', '--compare', 'delivery=1:5', ...bad).status, 1);
  eq(run('restock', '--compare', 'absent=1:2').status, 1);
});

test('cli --compare keeps reset, duplicate labels and unequal endings distinct', () => {
  const { spawnSync } = require('child_process');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'compare-'));
  try {
    const file = path.join(dir, 'model.json');
    const { d } = setup();
    d.params = { rate: 1 };
    const source = node(d, NodeType.SOURCE), pool = node(d, NodeType.POOL);
    pool.endEnabled = true; pool.endOperator = '>='; pool.endValue = 4;
    const c = conn(d, source, pool);
    c.rateMode = RateMode.FORMULA; c.formula = 'rate';
    const other = node(d, NodeType.POOL);
    pool.label = other.label = 'Shared';
    const reg = node(d, NodeType.REGISTER); reg.formula = 'rate';
    const text = JSON.stringify(d.toJSON());
    fs.writeFileSync(file, text);
    const run = (...args) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), file,
      '--compare', 'rate=1:2', ...args], { encoding: 'utf8' });
    eq(run().status, 1, 'requires seed');
    const out = run('--seed', 'pair');
    eq(out.status, 0, out.stderr);
    const report = JSON.parse(out.stdout), byId = id => report.nodes.find(n => n.id === id);
    eq(report.fromEnd.step, 4);
    eq(report.toEnd.step, 2);
    eq(report.sharedThrough, 2);
    eq(byId(reg.id).firstDifference.step, 0);
    eq(byId(other.id).firstDifference, null);
    eq(byId(pool.id).lastShared.from, 2);
    eq(byId(pool.id).lastShared.to, 4);
    eq(byId(pool.id).lastDifference.step, 2);
    eq(fs.readFileSync(file, 'utf8'), text);
    pool.endEnabled = false;
    c.formula = 'step == 601 ? rate : 0';
    fs.writeFileSync(file, JSON.stringify(d.toJSON()));
    const long = run('--seed', 'pair', '--steps', '610');
    eq(long.status, 0, long.stderr);
    eq(JSON.parse(long.stdout).nodes.find(n => n.id === pool.id).firstDifference.step, 601);
    c.formula = 'unknownRate';
    fs.writeFileSync(file, JSON.stringify(d.toJSON()));
    const broken = run('--seed', 'pair');
    eq(broken.status, 2);
    eq(broken.stdout, '', 'no misleading comparison for a broken formula');
    fs.writeFileSync(file, [
      'economy v1', 'seed: split', 'param rate = 1', 'var luck = dice(1d100) per=play',
      'register Score @ 300,200 = "rate + step" goal >= 2',
      'register Draw @ 300,300 = "luck + rate"',
    ].join('\n'));
    const early = run();
    eq(early.status, 0, early.stderr);
    const atReset = JSON.parse(early.stdout);
    eq(atReset.fromEnd.step, 1);
    eq(atReset.toEnd.step, 0);
    eq(atReset.toEnd.goalReached, true);
    eq(atReset.sharedThrough, 0);
    eq(atReset.resampledOnRun.join(','), 'luck');
    eq(atReset.nodes.find(n => n.label === 'Score').lastShared.to, 2);
    const single = spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), file,
      '--param', 'rate=2', '--why', 'Score@0', '--assert', 'at end: Score == 2'], { encoding: 'utf8' });
    eq(single.status, 0, single.stderr);
    eq(single.stdout.trim().split('\n').length, 2, 'header and reset only');
    assert(single.stderr.includes('starts at 2 at step 0'), single.stderr);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('cli static inspection and validation run without constructing an engine', () => {
  const { spawnSync } = require('child_process');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'static-model-'));
  const file = path.join(dir, 'model.json'), guard = path.join(dir, 'guard.cjs');
  const cli = path.join(__dirname, '..', 'cli.js');
  const example = path.join(__dirname, '..', 'docs', 'restock.econ');
  const run = (...args) => spawnSync(process.execPath, ['-r', guard, cli, ...args], { encoding: 'utf8' });
  try {
    fs.writeFileSync(guard, `const fs = require('fs'), read = fs.readFileSync;
fs.readFileSync = function (file, ...args) {
  const text = read.call(this, file, ...args);
  return require('path').basename(file) === 'engine.js'
    ? text.replace('constructor(diagram) {', 'constructor(diagram) { throw Error("engine constructed");') : text;
};`);
    assert(run(example, '--steps', '1').stderr.includes('engine constructed'), 'guard catches a real run');
    const result = run(example, '--inspect');
    eq(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    eq(report.params.delivery, 5);
    assert(report.poolReadings.includes('Shelf_value') && report.variables.includes('EmptySteps'));
    eq(report.issues.length, 0);
    eq(run('--validate', example).status, 0);
    const json = JSON.parse(run(example, '--to-json').stdout);
    json.connections[0].targetId = 'gone';
    json.nodes.push({ ...json.nodes[0] });
    json.nodes.find(n => n.type === 'register').formula = 'missingRate + 1';
    json.variables = { missingRate: 3 }; // not a declared input
    json.connections[1].formula = '2 + (';
    json.assertions = ['always'];
    const original = JSON.stringify(json);
    fs.writeFileSync(file, original);
    const check = run(file, '--validate'), inspect = run(file, '--inspect');
    eq(check.status, 2, check.stderr);
    eq(inspect.status, 2, inspect.stderr);
    const issues = JSON.parse(inspect.stdout).issues;
    eq(issues.join('\n'), check.stderr.trim());
    for (const what of ['Duplicate node', 'gone', 'missingRate', 'does not parse', 'Assertion 1'])
      assert(check.stderr.includes(what), what + ': ' + check.stderr);
    eq(run(file, '--inspect', '--emit', file).status, 1);
    eq(run(file, '--validate', '--check').status, 1);
    eq(fs.readFileSync(file, 'utf8'), original);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('cli --help prints the header block, not the whole source comment set', () => {
  // The help text was every `//` line in the file, so it trailed off into
  // implementation notes from the middle of cli.js.
  const { execFileSync } = require('child_process');
  const cli = path.join(__dirname, '..', 'cli.js');
  const out = execFileSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  assert(/Options:/.test(out), 'options section is present');
  assert(/--param name=val/.test(out), 'options are documented');
  assert(/Examples:/.test(out), 'examples section is present');
  assert(!/loading trick|Exit quietly when the consumer/.test(out),
    'implementation notes stay out of the help text');
  assert(!/Load the diagram: JSON/.test(out), 'section rules stay out of the help text');
  assert(!out.includes('\u2014'), 'no em dashes in user-facing help copy');
});

test('cli runs .econ input, checks assertions and converts formats', () => {
  const { execFileSync } = require('child_process');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'econ-test-'));
  const econPath = path.join(dir, 'mine.econ');
  fs.writeFileSync(econPath, [
    'name: CLI Mine',
    'source Mine @ 0,0', 'pool Gold @ 100,0', 'drain Spend @ 200,0',
    'Mine -> Gold : 2', 'Gold -> Spend : 1',
  ].join('\n'));
  const cli = path.join(__dirname, '..', 'cli.js');
  const run = (args) => {
    try { return { out: execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), code: 0 }; }
    catch (e) { return { out: String(e.stdout || ''), err: String(e.stderr || ''), code: e.status }; }
  };
  const ok = run([econPath, '--steps', '10', '--assert', 'always Gold <= 11', '--assert', 'eventually Gold >= 5']);
  eq(ok.code, 0, 'passing assertions exit 0');
  const bad = run([econPath, '--steps', '10', '--assert', 'always Gold < 5']);
  eq(bad.code, 2, 'failing assertion exits 2');
  assert(/violated at step/.test(bad.err), 'failure detail printed');
  const dsl = run([econPath, '--to-dsl']);
  assert(/Mine -> Gold : 2/.test(dsl.out), '--to-dsl emits .econ text');
  const jsonOut = run([econPath, '--to-json']);
  const parsed = JSON.parse(jsonOut.out);
  eq(parsed.nodes.length, 3, '--to-json emits loadable JSON');
  // First step nets +2 (the pool has nothing to drain yet), then +1 per step.
  const mc = run([econPath, '--steps', '10', '--runs', '5', '--seed', '1', '--assert', 'at end: Gold == 11']);
  eq(mc.code, 0, 'Monte Carlo assertions pass across trials');
  const emitPath = path.join(dir, 'eco.module.js');
  const emit = run([econPath, '--emit', emitPath]);
  eq(emit.code, 0, '--emit exits 0');
  const Economy = require(emitPath);
  eq(Economy.createEconomy().run(10).get('Gold'), 11, 'emitted module simulates');

  // --check runs the assertions embedded in the file itself.
  const withChecks = path.join(dir, 'checked.econ');
  fs.writeFileSync(withChecks, [
    'source Mine @ 0,0', 'pool Gold @ 100,0',
    'Mine -> Gold : 2',
    'assert "always Gold <= 20"',
  ].join('\n'));
  eq(run([withChecks, '--steps', '10', '--check']).code, 0, '--check passes embedded suite');
  const failing = run([withChecks, '--steps', '20', '--check']);
  eq(failing.code, 2, '--check fails when the embedded assertion breaks');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ── index.html script tags (#47) ────────────────────────────────────────────
// The smoke test catches tags that break page load (a mixin before app.js, a
// 404, a duplicate class). This catches the silent case: a js/ file nothing loads.
test('index.html loads every js/ file once, mixins after app.js', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const tags = [...html.matchAll(/<script src="js\/([^"]+)"/g)].map(m => m[1]);
  const onDisk = fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js')).sort();
  eq([...tags].sort().join(' '), onDisk.join(' '), 'script tags match js/ on disk');
  const app = tags.indexOf('app.js');
  for (const f of tags.filter(t => t.startsWith('app-')))
    assert(tags.indexOf(f) > app, `${f} loads after app.js`);
});

// ── Plugin hooks ────────────────────────────────────────────────────────────
test('plugin hooks see fires, transfers and step ends', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
  conn(d, s, p);
  e.reset();
  const seen = { fires: [], transfers: 0, ends: [] };
  const off = SimEngine.use({
    onNodeFire: (n, eng) => { assert(eng === e, 'engine passed'); seen.fires.push(n.id); },
    onTransfer: t => { seen.transfers += t.amount; },
    // A step-end hook can change state; history records it.
    onStepEnd: eng => { seen.ends.push(eng.step); p.resources += 10; },
  });
  try {
    for (let i = 0; i < 3; i++) e.doStep();
  } finally { off(); }
  eq(seen.fires.join(','), [s.id, s.id, s.id].join(','), 'source fired each step');
  eq(seen.transfers, 3, 'every transfer reported');
  eq(seen.ends.join(','), '1,2,3', 'step end after each step');
  eq(e.history.at(-1).snap[p.id], 33, 'step-end change is recorded');
  e.doStep();
  eq(p.resources, 34, 'unregistered plugin stops running');
});

test('a throwing plugin hook warns and the run continues', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
  conn(d, s, p);
  e.reset();
  const warn = console.warn; let warned = 0;
  console.warn = () => { warned++; };
  const off = SimEngine.use({ onStepEnd() { throw new Error('boom'); } });
  try {
    e.doStep(); e.doStep();
  } finally { off(); console.warn = warn; }
  eq(p.resources, 2, 'steps still ran');
  eq(warned, 1, 'warned once per plugin');
});

test('Monte Carlo stays in-page while plugins are registered', () => {
  const { e } = diceEngine('x');
  SimEngine.mcPool = { run: () => 'pooled' };
  const off = SimEngine.use({ onStepEnd() {} });
  try {
    assert(e.runMonteCarloAsync(2, 2, {}) instanceof Promise, 'workers do not have the plugin');
  } finally { off(); SimEngine.mcPool = null; }
});

// ── Parameterized components ────────────────────────────────────────────────
function rateComponent() {
  const { d } = setup();
  d.params = { rate: 3, unused: 9 };
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
  const c = conn(d, s, p); c.rateMode = RateMode.FORMULA; c.formula = 'rate * 2 + Math.rate + rated';
  c.condRefMode = 'variable'; c.condVariable = 'rate';
  const nodes = [s, p].map(n => n.toJSON()), conns = [c.toJSON()];
  return { name: 'Faucet', nodes, conns, params: componentParams(nodes, conns, d.params) };
}

test('a saved component records the params its formulas use', () => {
  eq(JSON.stringify(rateComponent().params), '{"rate":3}', 'only referenced params, with their values');
});

test('inserting a component gives each copy its own param', () => {
  const comp = rateComponent();
  const { d } = setup();
  const first = d.insertComponent(comp, { rate: 5 });
  eq(first.length, 2, 'both nodes inserted');
  eq(d.params.rate, 5, 'first copy keeps the name, with the chosen value');
  const firstConn = [...d.connections.values()][0];
  eq(firstConn.formula, 'rate * 2 + Math.rate + rated', 'no rename without a clash');
  d.insertComponent(comp, { rate: 7 });
  eq(d.params.rate_2, 7, 'second copy gets a fresh param');
  eq(d.params.rate, 5, 'first copy untouched');
  const second = [...d.connections.values()][1];
  eq(second.formula, 'rate_2 * 2 + Math.rate + rated', 'whole identifiers renamed, members and longer names kept');
  eq(second.condVariable, 'rate_2', 'condition variable renamed');
  assert(first.includes(second.sourceId) === false, 'second copy has its own nodes');
});

test('components saved without params insert as before', () => {
  const { nodes, conns } = rateComponent();
  const { d } = setup();
  const ids = d.insertComponent({ name: 'Old', nodes, conns });
  eq(d.nodes.get(ids[0]).x, nodes[0].x + 40, 'offset so the copy does not cover the original');
  eq(Object.keys(d.params).length, 0, 'no params added');
  eq([...d.connections.values()][0].sourceId, ids[0], 'connection rewired to the new ids');
});

test('a component saved during a run starts like the model it came from', () => {
  const d = new Diagram(); d.loadJSON(dslParse('type Ore = #ff0000\nsource S\npool Gold = 10\nsource Mine\npool Mixed = 4\ndelay W\nqueue Q\ndrain Out\nS -> Gold : 3\nGold -> W : 2\nW -> Out : 1\nS -> Q : 2\nQ -> Out : 1\nMine -> Mixed : 1'));
  const by = (d, l) => [...d.nodes.values()].find(n => n.label === l), mine = by(d, 'Mine'), mix = by(d, 'Mixed'); mine.limited = true; mine.setCount(100); mix.colorMap = { '#ff0000': 1, '#0000ff': 3 }; mix._initialColorMap = { ...mix.colorMap };
  const saved = () => JSON.parse(JSON.stringify({ nodes: [...d.nodes.values()], conns: [...d.connections.values()] })), e = new SimEngine(d); e.reset();
  const played = comp => { const t = new Diagram(); t.insertComponent(comp); t.seed = 'copy'; const x = new SimEngine(t), all = () => JSON.stringify([...t.nodes.values()].map(n => [n.label, n.resources, n.colorMap])), out = [all()]; for (let i = 0; i < 6; i++) x.doStep(); out.push(all()); x.reset(); return [...out, all()].join('\n'); };
  const before = played(saved()); for (let i = 0; i < 15; i++) e.doStep(); eq(by(d, 'Gold').resources, 25, 'it has moved on'); eq(played(saved()), before, 'inserted, played and reset');
  // An old one that never had an amount.
  const bare = new Diagram(); bare.insertComponent({ nodes: [{ id: 'a', type: 'pool', label: 'P', x: 0, y: 0 }], conns: [] }); const p = by(bare, 'P'); eq([p.resources, p._initialResources, JSON.stringify(p.colorMap)].join(), '0,0,{}');
});

test('a delay and a queue inserted during a run let their units go like ones that were there', () => {
  const c = new Diagram(); c.loadJSON(dslParse('delay W = 4\nqueue Q = 3\npool Out\nW -> Out : 1\nQ -> Out : 1')); [...c.nodes.values()][0].delay = 2;
  const comp = JSON.parse(JSON.stringify({ nodes: [...c.nodes.values()], conns: [...c.connections.values()] }));
  const play = before => {
    const d = new Diagram(); d.loadJSON(dslParse('source S\npool P\ndelay Own\nS -> P : 1\nS -> Own : 2\nOwn -> P : 1')); d.nodes.get([...d.nodes.keys()][2]).delay = 3;
    const e = new SimEngine(d); e.reset(); for (let i = 0; i < before; i++) e.doStep();
    const own = JSON.stringify([...d.nodes.values()][2]._queue), ids = d.insertComponent(comp); if (!before) e.reset(); e.joinRun(ids);
    if (before) eq(JSON.stringify([...d.nodes.values()][2]._queue), own, 'what was on its way stays as it was');
    const seen = []; for (let i = 0; i < 8; i++) { e.doStep(); seen.push(ids.map(id => d.nodes.get(id).resources).join('/')); }
    const q = d.nodes.get(ids[1]); return `${seen.join(' ')}, served ${q.processed}, waited ${q.totalWait}`;
  };
  eq(play(7), play(0)); assert(/0\/0\/7, served 3/.test(play(7)), 'all of it came out');
});

test('insertComponent takes a separate x and y offset', () => {
  const { nodes, conns } = rateComponent();
  const { d } = setup();
  const ids = d.insertComponent({ name: 'Old', nodes, conns }, {}, { x: 300, y: -20 });
  const n = d.nodes.get(ids[0]);
  eq(n.x, nodes[0].x + 300, 'x shifted by offset.x');
  eq(n.y, nodes[0].y - 20, 'y shifted by offset.y');
});

// ── GIF encoder ─────────────────────────────────────────────────────────────
// A reference decoder, written from the GIF89a spec, so the encoder is checked
// by decoding what it wrote rather than by comparing bytes with itself.
function decodeGIF(bytes) {
  let p = 6;
  const w = bytes[p] | bytes[p + 1] << 8, h = bytes[p + 2] | bytes[p + 3] << 8, flags = bytes[p + 4];
  p += 7;
  const pal = bytes.slice(p, p + 3 * (2 << (flags & 7)));
  p += pal.length;
  const frames = [], delays = [];
  let loops = false;
  while (bytes[p] !== 0x3B) {
    if (bytes[p] === 0x21) {
      const label = bytes[p + 1]; p += 2;
      if (label === 0xF9) delays.push(bytes[p + 2] | bytes[p + 3] << 8);
      if (label === 0xFF) loops = true;
      while (bytes[p]) p += bytes[p] + 1;
      p++;
      continue;
    }
    if (bytes[p] !== 0x2C) throw new Error(`bad block 0x${bytes[p].toString(16)} at ${p}`);
    p += 10;
    const min = bytes[p++], data = [];
    while (bytes[p]) { for (const x of bytes.slice(p + 1, p + 1 + bytes[p])) data.push(x); p += bytes[p] + 1; }
    p++;
    const clear = 1 << min, eoi = clear + 1, out = [];
    let size, dict, prev, bit = 0;
    const reset = () => { dict = []; for (let i = 0; i < clear + 2; i++) dict[i] = [i]; size = min + 1; prev = null; };
    reset();
    for (;;) {
      let code = 0;
      for (let i = 0; i < size; i++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << i;
      if (code === clear) { reset(); continue; }
      if (code === eoi) break;
      const entry = code < dict.length ? dict[code] : prev.concat(prev[0]);
      for (const x of entry) out.push(x);
      if (prev) { dict.push(prev.concat(entry[0])); if (dict.length === (1 << size) && size < 12) size++; }
      prev = entry;
    }
    eq(out.length, w * h, 'frame decodes to w*h pixels');
    frames.push(out.map(i => [pal[i * 3], pal[i * 3 + 1], pal[i * 3 + 2]]));
  }
  return { w, h, frames, delays, loops };
}

function rgbaFrame(w, h, colorAt) {
  const f = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { f.set(colorAt(i), i * 4); f[i * 4 + 3] = 255; }
  return f;
}

test('GIF frames with up to 256 colors decode exactly, looping', () => {
  // 120x90 of noise from 200 colors overflows the 4096-entry LZW table, so
  // the clear-and-restart path is exercised too.
  const pal = Array.from({ length: 200 }, (_, i) => [i, 255 - i, (i * 7) % 256]);
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) % 200;
  const frames = [0, 1, 2].map(() => rgbaFrame(120, 90, () => pal[rnd()]));
  const g = decodeGIF(encodeGIF(frames, 120, 90, 25));
  eq(`${g.w}x${g.h}`, '120x90', 'size');
  eq(g.frames.length, 3, 'frame count');
  eq(g.delays.join(','), '25,25,25', 'delay per frame');
  assert(g.loops, 'loops forever');
  frames.forEach((f, k) => {
    const want = [...f].filter((_, i) => i % 4 !== 3).join(',');
    eq(g.frames[k].flat().join(','), want, `frame ${k} exact`);
  });
});

test('GIF frames with more than 256 colors stay close', () => {
  const frame = rgbaFrame(64, 64, i => [(i * 3) % 256, (i >> 4) % 256, (i * 11) % 256]);
  const g = decodeGIF(encodeGIF([frame], 64, 64, 10));
  let worst = 0;
  g.frames[0].forEach((c, i) => c.forEach((v, ch) => { worst = Math.max(worst, Math.abs(v - frame[i * 4 + ch])); }));
  assert(worst <= 26, `every channel within 26 of the source (worst ${worst})`);
});

test("unknownFormulaNames flags only names the formula cannot resolve", () => {
  const known = ["income", "rate"];
  assert(unknownFormulaNames("income + Level", known).join() === "Level", "unknown variable");
  assert(unknownFormulaNames("speed * 2 + speed", known).join() === "speed", "listed once");
  assert(unknownFormulaNames("size * 2", known).join() === "size", "a math.js function name used as a variable is still unknown");
  assert(unknownFormulaNames("max(income, rate) * pi + Math.round(e)", known).length === 0, "functions and constants are fine");
  assert(unknownFormulaNames("random() < 0.5 and income > 0", known).length === 0, "operators and calls");
  assert(unknownFormulaNames("income +", known).length === 0, "unparseable formulas are left to validateFormula");
});

test("formulaProblem says what is wrong with a formula", () => {
  const known = ["x", "step"];
  eq(formulaProblem("x + step + prev(x)", known), null, "a good formula has no problem");
  eq(formulaProblem("pick(1, x)", known), "unknown function pick", "an unknown function is named");
  eq(formulaProblem("1 +", known), "does not parse", "a syntax error");
  eq(formulaProblem("y * 2 + z", known), "not defined: y, z", "undefined names are listed");
  eq(formulaProblem("[x, 2, 3][2]", known), null, "a list lookup is allowed");
});

test("diagramFormulaProblems lists every formula a run would evaluate", () => {
  const d = new Diagram();
  d.loadJSON(dslParse([
    'economy v1', 'name: t', 'param a = 1',
    'var r = math(a + typo)',
    'register ok = "a + r"',
    'register bad = "pick(a, 2)"',
    'source S', 'pool P',
    'S -> P : 1 if="a + nope >= 1"',
  ].join('\n')));
  const e = new SimEngine(d); e.reset();
  const got = diagramFormulaProblems(d, ['step', ...Object.keys(d.variables)]);
  eq(got.map(p => `${p.where}: ${p.problem}`).sort().join(' | '),
    ['register bad: unknown function pick', 'S -> P condition: not defined: nope', 'variable r: not defined: typo'].sort().join(' | '));
});

test('repayment: pending transfers count against bills, not spendable cash', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'docs', 'repayment.econ'), 'utf8');
  const read = e => Object.fromEntries([...e.diagram.nodes.values()].map(n => [n.label, n.chartValue]));
  for (const [wage, cap, lag] of [[2, 3, 2], [1, 1, 4], [9, 7, 1], [0, 3, 2]]) {
    const { d, e } = setup();
    d.loadJSON(dslParse(text.replace('wage = 2', 'wage = ' + wage)
      .replace('limitPerStep = 3', 'limitPerStep = ' + cap).replace('delay=2', 'delay=' + lag)));
    d.loadJSON(dslParse(dslSerialize(d.toJSON())));
    e.reset();
    const fork = new SimEngine(new Diagram());
    const sent = [];
    for (let i = 1; i <= 24; i++) {
      const before = read(e);
      const grant = Math.min(before.Wallet, cap, before.Due);
      sent.push(grant);
      e.doStep();
      const { Wallet, Paid, Charges, Pending, Due, Balance, Arrears } = read(e);
      eq(Wallet, before.Wallet + wage - grant);
      eq(Paid, before.Paid + (sent[i - lag - 1] || 0));
      eq(Charges, Math.min(i, 5) * 3);
      eq(Arrears, Charges - Paid);
      eq(Due, Arrears - Pending);
      eq(Balance, 1 + wage * i - Charges);
      eq(Balance, Wallet + Pending - Arrears);
      assert(Wallet >= 0 && Pending >= 0 && Due >= 0);
      if (i === 3) fork.restoreState(e.captureState());
      if (i > 3) {
        fork.doStep();
        eq(JSON.stringify(read(fork)), JSON.stringify(read(e)));
      }
    }
    eq(read(e).Paid, wage ? 15 : 1);
  }
});

test('restock template matches the documented shop, including its seed and player', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'docs', 'restock.econ'), 'utf8');
  const expected = new Diagram();
  expected.loadJSON(API.dslParse(text));
  eq(API.dslSerialize(buildDemo('_demoRestock').toJSON()), API.dslSerialize(expected.toJSON()));
});

test("no built-in demo has a broken formula", () => {
  const names = Object.getOwnPropertyNames(API.demos).filter(k => /^_demo[A-Z]/.test(k));
  assert(names.length > 5, `found the demos (${names.length})`);
  for (const name of names) {
    const d = buildDemo(name);
    new SimEngine(d).reset();
    const got = diagramFormulaProblems(d, ['step', ...Object.keys(d.variables)]);
    eq(got.map(p => `${p.where}: ${p.problem}`).join(' | '), '', name);
  }
});

test("a formula that throws while running is recorded, not only zeroed", () => {
  formulaRuntimeErrors.clear();
  eq(evalFormula("[1, 2][5]", {}), 0, "still evaluates to 0");
  eq(evalFormula("[1, 2][5]", {}), 0);
  const r = formulaRuntimeErrors.get("[1, 2][5]");
  assert(r && r.count === 2 && /index/i.test(r.message), `recorded with its message (${JSON.stringify(r)})`);
  evalFormula("1 + 1", {});
  eq(formulaRuntimeErrors.size, 1, "a good formula records nothing");
});

test("a formula can take a whole row or column of a matrix, and no other range", () => {
  assert(validateFormula("[[1, 2], [3, 4]][i, :]"), "a row");
  assert(validateFormula("[[1, 2], [3, 4]][:, i]"), "a column");
  assert(!validateFormula("[1, 2][1:3]"), "an explicit range stays forbidden");
  assert(!validateFormula("1:1e9"), "a bare range stays forbidden");
  assert(!validateFormula("[[1, 2]][1, 2:end]"), "a partial range stays forbidden");
  eq(unknownFormulaNames("[[1, 2], [3, 4]][i, :]", ["i"]).join(), "", "the range's end is not a variable");
  eq(evalFormula("sum([[1, 2], [3, 4]][i, :])", { i: 2 }), 7, "the second row");
});

test("pickRandom honours weights, given alone or after a count of 1", () => {
  SimRandom.seed('weights');
  const freq = (f) => {
    const c = { 1: 0, 2: 0, 3: 0 };
    for (let i = 0; i < 20000; i++) c[evalFormula(f, { i: 2 })]++;
    return [1, 2, 3].map(k => c[k] / 20000);
  };
  const near = (got, want, what) => got.forEach((g, k) => assert(Math.abs(g - want[k]) < 0.015, `${what}: ${got.map(x => x.toFixed(3))} vs ${want}`));
  near(freq("pickRandom([1, 2, 3], [0.2, 0.5, 0.3])"), [0.2, 0.5, 0.3], "weights");
  near(freq("pickRandom([1, 2, 3], 1, [2, 5, 3])"), [0.2, 0.5, 0.3], "math.js order, unnormalised");
  near(freq("pickRandom([1, 2, 3], [[0.5, 0.5, 0], [0.1, 0.8, 0.1]][i, :])"), [0.1, 0.8, 0.1], "a matrix row");
  near(freq("pickRandom([1, 2, 3])"), [1 / 3, 1 / 3, 1 / 3], "no weights is uniform");
  eq(freq("pickRandom([1, 2, 3], [0, 1, 0])")[1], 1, "a zero weight is never drawn");
  SimRandom.seed(null);
  formulaRuntimeErrors.clear();
  for (const bad of ["pickRandom([1, 2], [1, 2, 3])", "pickRandom([1, 2], [1, -1])", "pickRandom([1, 2], [0, 0])", "pickRandom([1, 2], 2)"]) {
    eq(evalFormula(bad, {}), 0, bad);
    assert(formulaRuntimeErrors.has(bad), `${bad} is reported, not silently uniform`);
  }
});

test("a Markov chain written as a matrix reaches its stationary shares", () => {
  const d = new Diagram();
  d.loadJSON(dslParse([
    'seed: 7',
    'register s = "step < 1 ? 1 : pickRandom([1, 2, 3], [[0.5, 0.3, 0.2], [0.1, 0.8, 0.1], [0.3, 0.3, 0.4]][prev(s, 1), :])"',
  ].join('\n')));
  const e = new SimEngine(d); e.reset();
  const c = { 1: 0, 2: 0, 3: 0 }, N = 30000;
  for (let i = 0; i < N; i++) { e.doStep(); c[d.variables.s]++; }
  const got = [1, 2, 3].map(k => c[k] / N);
  [0.225, 0.6, 0.175].forEach((w, k) => assert(Math.abs(got[k] - w) < 0.02, `shares ${got.map(x => x.toFixed(3))} vs 0.225, 0.6, 0.175`));
});

test("a formula that gives a list is reported, not read as 0", () => {
  formulaRuntimeErrors.clear();
  eq(evalFormula("[0.5, 0.3, 0.2]", {}), 0, "still 0");
  assert(formulaRuntimeErrors.has("[0.5, 0.3, 0.2]"), "but recorded as broken");
  assert(/list/.test(formulaRuntimeErrors.get("[0.5, 0.3, 0.2]").message), "and says why");
  eq(evalFormula("[0.5, 0.3, 0.2][2]", {}), 0.3, "one element of a list is a number");
  formulaRuntimeErrors.clear();
});

test("hypergeometric(N, K, n) draws without replacement", () => {
  eq(validateFormula("hypergeometric(40, 4, 7)"), true, "an allowed function");
  eq(evalFormula("hypergeometric(10, 10, 3)"), 3, "every card a success");
  eq(evalFormula("hypergeometric(10, 0, 3)"), 0, "no successes in the deck");
  eq(evalFormula("hypergeometric(10, 4, 10)"), 4, "drawing the whole deck finds them all");
  eq(evalFormula("hypergeometric(10, 4, 0)"), 0, "drawing nothing");
  SimRandom.seed('deck');
  // 40-card deck, 4 copies, 7-card hand: P(at least one) = 1 - C(36,7)/C(40,7) = 0.5522.
  let hit = 0, sum = 0;
  for (let i = 0; i < 20000; i++) { const k = evalFormula("hypergeometric(40, 4, 7)"); sum += k; if (k >= 1) hit++; }
  SimRandom.seed(null);
  assert(Math.abs(hit / 20000 - 0.5522) < 0.015, `P(at least one) ≈ 0.5522 (got ${hit / 20000})`);
  assert(Math.abs(sum / 20000 - 0.7) < 0.03, `mean n·K/N = 0.7 (got ${sum / 20000})`);
  formulaRuntimeErrors.clear();
  for (const bad of ["hypergeometric(10, 11, 3)", "hypergeometric(10, 4, 11)", "hypergeometric(-1, 0, 0)", "hypergeometric(1e9, 5, 1e8)"]) {
    eq(evalFormula(bad, {}), 0, bad);
    assert(formulaRuntimeErrors.has(bad), `${bad} is reported`);
  }
});

test("batch stats keep full precision and give a 95% interval and spread", () => {
  const e = new SimEngine(new Diagram());
  const rare = e._stats([...Array(996).fill(0), 1, 1, 1, 1]);
  eq(rare.mean, 0.004, "a 0.4% rate is not rounded to 0");
  assert(rare.lo > 0 && rare.lo < 0.004 && rare.hi > 0.004 && rare.hi < 0.011, `Wilson interval ${rare.lo}..${rare.hi}`);
  const none = e._stats(Array(100).fill(0));
  assert(none.lo === 0 && none.hi > 0.02, `no hits still leaves room above 0 (${none.hi})`);
  const s = e._stats([1, 2, 3, 4]);
  assert(Math.abs(s.sd - 1.2909944) < 1e-6, `sample sd (${s.sd})`);
  assert(s.lo < 2.5 && s.hi > 2.5 && Math.abs((s.hi - s.lo) / 2 - 3.1824 * s.sd / 2) < 1e-3, "mean ± t(3)·sd/√n");
});

test("a passing average check warns when the batch is too small to tell", () => {
  const parsed = [parseAssertion("on average: d = 0.03")];
  const perRun = (n, hits) => Array.from({ length: n }, (_, r) => [{ value: r < hits ? 1 : 0 }]);
  const weak = summarizeAverages(parsed, perRun(100, 1))[0];
  assert(weak.pass && weak.weak, `passes, but flagged: ${JSON.stringify(weak)}`);
  assert(/runs/.test(weak.detail) && weak.suggestRuns > 1000, `suggests a run count (${weak.suggestRuns})`);
  const sure = summarizeAverages(parsed, perRun(40000, 1200))[0];
  assert(sure.pass && !sure.weak, `a big batch is not flagged: ${JSON.stringify(sure)}`);
});

test("every recipe in docs/RECIPES.md runs and passes its checks", () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const md = fs.readFileSync(path.join(__dirname, '..', 'docs', 'RECIPES.md'), 'utf8');
  const blocks = [...md.matchAll(/```econ\n([\s\S]*?)```/g)].map(m => m[1]);
  assert(blocks.length >= 9, `found ${blocks.length} recipes`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recipes-'));
  blocks.forEach((src, i) => {
    const flags = (src.match(/^\/\/ run: (.*)$/m) || [])[1];
    assert(flags, `recipe ${i + 1} names its flags`);
    const f = path.join(dir, `r${i}.econ`);
    fs.writeFileSync(f, src);
    const res = spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, ...flags.split(/\s+/), '--check'], { encoding: 'utf8' });
    eq(res.status, 0, `recipe ${i + 1} (${src.split('\n')[1]}): ${res.stderr.slice(-400)}`);
    assert(!/too few runs|failed \d+ times/.test(res.stderr), `recipe ${i + 1} is clean: ${res.stderr.slice(-400)}`);
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the probability and game theory templates pass their saved checks", () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const runs = {
    _demoDicePool: '--runs 4000 --steps 1', _demoPity: '--runs 4000 --steps 300',
    _demoMarkov: '--runs 4000 --steps 300', _demoHawkDove: '--steps 300', _demoMeta: '--steps 300',
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'probtpl-'));
  for (const [name, flags] of Object.entries(runs)) {
    assert(typeof API.demos[name] === 'function', `${name} exists`);
    const d = buildDemo(name);
    assert(d.assertions.length >= 1, `${name} saves a check`);
    const f = path.join(dir, name + '.json');
    fs.writeFileSync(f, JSON.stringify(d.toJSON()));
    const res = spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, ...flags.split(' '), '--seed', '1', '--check'], { encoding: 'utf8' });
    eq(res.status, 0, `${name}: ${res.stderr.slice(-400)}`);
    assert(!/too few runs|failed \d+ times/.test(res.stderr), `${name} is clean: ${res.stderr.slice(-400)}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a fractional flow is rounded by chance, so its average is right", () => {
  // Rounding each step's flow to the nearest unit stalled 2% churn at 24
  // players (0.48 rounds to 0) and made a 0.3 flow move nothing at all.
  const { d, e } = setup();
  d.seed = 'frac';
  const s = node(d, NodeType.SOURCE), p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 0.3;
  e.reset(); steps(e, 10000);
  assert(Math.abs(p.resources - 3000) < 150, `0.3 a step for 10000 steps ≈ 3000 (got ${p.resources})`);
});

test("percentage churn drains a small pool to 0 instead of stalling", () => {
  const { d, e } = setup();
  d.seed = 'churn';
  const p = node(d, NodeType.POOL), g = node(d, NodeType.DRAIN);
  p.setCount(100);
  const out = conn(d, p, g); out.rateMode = RateMode.FORMULA; out.formula = '0.02 * a';
  const v = conn(d, p, g, ConnectionType.STATE); v.variableName = 'a';
  e.reset(); steps(e, 1000);
  eq(p.resources, 0, 'everyone churns eventually');
});

test("a fractional modifier decays a pool to 0 and keeps its sign", () => {
  const { d, e } = setup();
  d.seed = 'decay';
  const p = node(d, NodeType.POOL); p.setCount(100);
  const c = conn(d, p, p, ConnectionType.STATE); c.modifier = true; c.modFactor = -0.02;
  e.reset(); steps(e, 1000);
  eq(p.resources, 0, 'decays all the way');
});

test("an overflow or 0/0 is reported, not read as 0", () => {
  formulaRuntimeErrors.clear();
  for (const f of ["1e200 * 1e200", "0 / 0", "log(-1) * 0 + 1 / 0"]) {
    eq(evalFormula(f, {}), 0, f);
    assert(formulaRuntimeErrors.has(f), `${f} is recorded as broken`);
  }
  formulaRuntimeErrors.clear();
});

test("no built-in example has a formula that breaks while running", () => {
  const names = Object.getOwnPropertyNames(API.demos).filter(n => n.startsWith('_demo') && typeof API.demos[n] === 'function');
  assert(names.length >= 10, `found ${names.length} examples`);
  for (const name of names) {
    let d;
    try { d = buildDemo(name); } catch { continue; }   // helpers that are not whole examples
    formulaRuntimeErrors.clear();
    d.seed = 'broken';
    const e = new SimEngine(d); e.reset();
    for (let i = 0; i < 200 && !e.ended; i++) e.doStep();
    eq([...formulaRuntimeErrors].map(([f, v]) => `${f}: ${v.message}`).join('; '), '', name);
  }
  formulaRuntimeErrors.clear();
});

test(".econ rejects a word or formula in a number field", () => {
  let msg = '';
  try { dslParse('queue Q processTime="randomInt(1,6)" servers=2'); } catch (e) { msg = e.message; }
  assert(/processTime must be a number/.test(msg), `rejected with a reason (got "${msg}")`);
  dslParse('queue Q processTime=3 servers=2');
});

test("a queue publishes its metrics for formulas and assertions", () => {
  const d = new Diagram();
  d.loadJSON(dslParse([
    'source In', 'queue Desk processTime=3 servers=1 maxLine=2', 'drain Out',
    'In -> Desk : 1', 'Desk -> Out : 1',
    'register lost = "Desk_balked"',
  ].join('\n')));
  const e = new SimEngine(d); e.reset();
  for (let i = 0; i < 30; i++) e.doStep();
  const v = d.variables;
  assert(v.Desk_served >= 8 && v.Desk_served <= 10, `about 1 served per 3 steps (${v.Desk_served})`);
  assert(v.Desk_balked > 0 && v.Desk_peak === 2, `a full line turns arrivals away (${v.Desk_balked}, peak ${v.Desk_peak})`);
  assert(v.Desk_avgWait > 0 && v.Desk_maxWait >= v.Desk_avgWait, 'waits are tracked');
  assert(v.lost > 0, 'a register reads them');
  eq(diagramFormulaProblems(d, ['step', ...Object.keys(d.variables)]).length, 0, 'no unknown-name warning');
  const [r] = runChecked(e, ['at end: Desk_balked > 0'], 30);
  eq(r.pass, true, 'an assertion reads them');
});

test("lookup(x, xs, ys) interpolates a curve and holds its ends", () => {
  const f = (x) => evalFormula("lookup(x, [1, 7, 30], [0.4, 0.2, 0.05])", { x });
  eq(f(1), 0.4, "a listed point");
  assert(Math.abs(f(4) - 0.3) < 1e-12, `halfway between points (${f(4)})`);
  eq(f(0), 0.4, "held below the first point");
  eq(f(90), 0.05, "held past the last");
  formulaRuntimeErrors.clear();
  for (const bad of ["lookup(2, [1, 2], [1])", "lookup(2, [3, 1], [1, 2])", "lookup(2, [], [])"]) {
    eq(evalFormula(bad, {}), 0, bad);
    assert(formulaRuntimeErrors.has(bad), `${bad} is reported`);
  }
  formulaRuntimeErrors.clear();
});

test("a queue's process formula draws each unit's service time", () => {
  const d = new Diagram();
  d.seed = 'svc';
  d.loadJSON(dslParse([
    'source In', 'queue Desk processFormula="randomInt(1, 6)" servers=1', 'drain Out',
    'In -> Desk : 1', 'Desk -> Out : 9',
  ].join('\n')));
  d.seed = 'svc';
  const e = new SimEngine(d); e.reset();
  for (let i = 0; i < 3000; i++) e.doStep();
  // randomInt(1, 6) is 1..5, mean 3: one server serves about 1/3 a step.
  const served = d.variables.Desk_served;
  assert(served > 900 && served < 1100, `about 1000 served in 3000 steps (${served})`);
  assert(JSON.stringify(d.toJSON()).includes('"processFormula":"randomInt(1, 6)"'), 'saved with the diagram');
});

test("cli --sweep runs a batch per value with one seed and prints means", () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-')), 'm.econ');
  fs.writeFileSync(f, 'param p = 0.5\nregister hit = "random() < p ? 1 : 0"\n');
  const cli = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, ...a], { encoding: 'utf8' });
  const res = cli('--sweep', 'p=0:1:3', '--runs', '400', '--steps', '1', '--csv', '--seed', 's');
  eq(res.status, 0, res.stderr);
  const lines = res.stdout.trim().split('\n');
  eq(lines[0], 'p,hit_mean,hit_lo,hit_hi', 'CSV header');
  eq(lines.length, 4, 'one row per value');
  const means = lines.slice(1).map(l => Number(l.split(',')[1]));
  eq(means[0], 0, 'p = 0 never hits'); eq(means[2], 1, 'p = 1 always hits');
  assert(means[1] > 0.4 && means[1] < 0.6, `p = 0.5 about half (${means[1]})`);
  eq(cli('--sweep', 'p=0:1:3', '--runs', '400', '--steps', '1', '--csv', '--seed', 's').stdout, res.stdout, 'same seed, same table');
  assert(/unknown param/.test(cli('--sweep', 'q=0:1:3').stderr), 'an unknown param is refused');
  assert(/--sweep/.test(cli('--sweep', 'p=0:1').stderr), 'a malformed range is refused');
});

test("cli --sweep adds the median goal step when the model has a goal", () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-goal-')), 'm.econ');
  fs.writeFileSync(f, 'param p = 0.5\nregister got = "step >= 1 and random() < p ? 1 : 0" goal >= 1\n');
  const cli = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, ...a], { encoding: 'utf8' });
  const csv = cli('--sweep', 'p=0:1:2', '--runs', '50', '--steps', '20', '--csv', '--seed', 's');
  eq(csv.status, 0, csv.stderr);
  const lines = csv.stdout.trim().split('\n');
  eq(lines[0], 'p,got_mean,got_lo,got_hi,goal_p50', 'goal column in the header');
  eq(lines[1].split(',').pop(), '', 'p = 0 never reaches it');
  eq(lines[2].split(',').pop(), '1', 'p = 1 reaches it at step 1');
  const txt = cli('--sweep', 'p=0:1:2', '--runs', '50', '--steps', '20', '--seed', 's').stdout;
  assert(/goal median/.test(txt) && /\s>20\s*$/m.test(txt), `text table shows the goal median (${txt})`);
});

test("cli --sensitivity ranks params by elasticity with intervals and goal rows", () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sens-')), 'm.econ');
  // gold = 10 per step reaches 30 at step 3; at 9 per step at 4, at 11 at 3,
  // so steps to goal has elasticity ((3 - 4) / 3) / 0.2 = -1.667. junk is unused.
  fs.writeFileSync(f, 'param rate = 10\nparam junk = 5\nparam off = 0\nregister gold = "step * rate" goal >= 30\n');
  const cli = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, ...a], { encoding: 'utf8' });
  const txt = cli('--sensitivity', '10', '--runs', '20', '--steps', '10', '--seed', 's');
  eq(txt.status, 0, txt.stderr);
  assert(/^Steps to goal \(capped at 10\)\s+-1\.667 \(-1\.667\.\.-1\.667\) \*\s+0 \(0\.\.0\)\s*$/m.test(txt.stdout), `steps to goal row (${txt.stdout})`);
  assert(/Most influential: rate/.test(txt.stdout), `rate ranks first (${txt.stdout})`);
  assert(/Skipped \(value 0\): off/.test(txt.stdout), `zero param skipped (${txt.stdout})`);
  const csv = cli('--sensitivity', '10', '--runs', '20', '--steps', '10', '--seed', 's', '--csv');
  eq(csv.status, 0, csv.stderr);
  const lines = csv.stdout.trim().split('\n');
  eq(lines[0], 'row,baseline_mean,elasticity:rate,elasticity_lo:rate,elasticity_hi:rate,elasticity:junk,elasticity_lo:junk,elasticity_hi:junk', 'csv header');
  eq(lines.find(l => l.startsWith('Steps to goal')).split(',').slice(2, 4).join(','), '-1.6667,-1.6667', 'csv steps to goal');
  eq(cli('--sensitivity', '0').status, 1, 'percent must be above 0');
  eq(cli('--sensitivity', '10').status, 1, 'one run cannot give an interval');
});

test('interaction: the effect of A at high B minus at low B, run by run', () => {
  // Only both on pays: 0, 0, 0, 1 in every run, so the interaction is +1.
  const z = [0, 0, 0], one = [1, 1, 1];
  const i = interaction(z, z, z, one);
  eq(i.mean, 1, 'only together'); eq(i.sign, 1, 'clear');
  // Additive knobs: A adds 1 at either B, so they do not interact.
  eq(interaction([0, 0], [1, 1], [5, 5], [6, 6]).mean, 0, 'additive is 0');
  eq(interaction([0, 1], [1, 1], [0, 0], [1, 2]).sign, 0, 'mixed runs are not clear');
  eq(interaction([0], [1, 1], [0], [1]), null, 'batches that do not pair');
});

test("cli --sweep twice prints a grid and the interaction at the corners", () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'grid-')), 'm.econ');
  // got = a * b reaches the goal only when both are on.
  fs.writeFileSync(f, 'param a = 0\nparam b = 0\nregister got = "a * b" goal >= 1\n');
  const cli = (...x) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, ...x], { encoding: 'utf8' });
  const txt = cli('--sweep', 'a=0:1:2', '--sweep', 'b=0:1:2', '--runs', '20', '--steps', '3', '--seed', 's');
  eq(txt.status, 0, txt.stderr);
  assert(/^Goal reached \(%\)\na \\ b\s+0\s+1\n0\s+0\s+0\n1\s+0\s+100$/m.test(txt.stdout), `goal grid (${txt.stdout})`);
  assert(/^Goal reached \(%\)\s+\+100 \(100\.\.100\) \*$/m.test(txt.stdout), `goal interaction (${txt.stdout})`);
  assert(/^got\s+\+1 \(1\.\.1\) \*$/m.test(txt.stdout), `node interaction (${txt.stdout})`);
  // Steps to goal, capped at 3: 3 at three corners, 0 when both on (registers
  // are read at step 0), so (0 - 3) - (3 - 3) = -3.
  assert(/^Steps to goal \(capped at 3\)\s+-3 \(-3\.\.-3\) \*$/m.test(txt.stdout), `steps interaction (${txt.stdout})`);
  const csv = cli('--sweep', 'a=0:1:2', '--sweep', 'b=0:1:2', '--runs', '20', '--steps', '3', '--seed', 's', '--csv');
  eq(csv.status, 0, csv.stderr);
  const lines = csv.stdout.trim().split('\n');
  eq(lines[0], 'a,b,got_mean,got_lo,got_hi,goal_rate,goal_p50', 'csv header');
  eq(lines.length, 5, 'one row per cell');
  const c = lines[4].split(',');
  eq([c[0], c[1], c[2], c[5], c[6]].join(','), '1,1,1,1,0', 'both on: got 1, every run reached it at step 0');
  eq(cli('--sweep', 'a=0:1:2', '--sweep', 'b=0:1:2', '--sweep', 'a=0:1:2').status, 1, 'at most two sweeps');
  eq(cli('--sweep', 'a=0:1:2', '--sweep', 'a=0:1:2').status, 1, 'two different params');
});

test('pairedDiff: mean and interval of the run-by-run differences', () => {
  const pd = pairedDiff([1, 2, 3, 4], [2, 3, 4, 5]);
  eq(pd.mean, 1, 'mean difference'); eq(pd.lo, 1, 'no spread'); eq(pd.hi, 1, 'no spread');
  eq(pd.sign, 1, 'B is higher');
  eq(pairedDiff([1, 2, 3], [3, 1, 2]).sign, 0, 'mixed differences are not clear');
  eq(pairedDiff([5], [9]).sign, 0, 'one run proves nothing');
  eq(pairedDiff([1, 2], [1]), null, 'batches of different sizes do not pair');
});

test('elasticity: paired percent change per 1% of a parameter, with an interval', () => {
  // Baseline mean 10; +10% gives 11 and -10% gives 9 in every run: elasticity 1.
  const e = elasticity([10, 10, 10], [9, 9, 9], [11, 11, 11], 0.1);
  assert(Math.abs(e.e - 1) < 1e-9 && Math.abs(e.lo - 1) < 1e-9, 'one to one, no spread'); eq(e.clear, true, 'clear');
  // A negative baseline flips the interval ends; growing further from 0 is still +.
  const n = elasticity([-10, -10], [-9, -9], [-11, -12], 0.1);
  assert(n.e > 0 && n.lo < n.e && n.e < n.hi, 'a negative baseline that grows in size is positive, lo < e < hi');
  eq(elasticity([10, 10, 10], [9, 12, 10], [11, 8, 10], 0.1).clear, false, 'mixed runs are not clear');
  eq(elasticity([0, 0], [1, 1], [2, 2], 0.1), null, 'zero baseline is undefined');
  eq(elasticity([1, 2], [1], [1, 2], 0.1), null, 'batches that do not pair');
});

test('paired runs see a small change that separate intervals miss', () => {
  // A big per-step noise hides a +2 bonus when each batch is judged alone.
  // Same seeds, so run r at bonus 0 and run r at bonus 2 share their luck.
  const d = new Diagram();
  d.params = { bonus: 0 };
  const s = d.addNode(new MNode(NodeType.SOURCE, 0, 0)), p = d.addNode(new MNode(NodeType.POOL, 100, 0));
  const c = d.addConnection(new MConnection(s.id, p.id, ConnectionType.RESOURCE));
  c.rateMode = RateMode.FORMULA; c.formula = 'randomInt(0, 100) + bonus';
  const e = new SimEngine(d);
  const json = d.toJSON();
  const run = bonus => e.runMonteCarlo(30, 20, { seed: 'pair', baseJSON: { ...json, params: { bonus } } });
  const a = run(0).nodes.find(n => n.id === p.id), b = run(2).nodes.find(n => n.id === p.id);
  assert(b.lo < a.hi, `the separate intervals overlap (${a.lo}..${a.hi} vs ${b.lo}..${b.hi})`);
  const pd = pairedDiff(a.samples, b.samples);
  eq(pd.mean, 40, '+2 a step for 20 steps'); eq(pd.sign, 1, 'paired, the gain is clear');
});

test("cli --sweep prints each value's paired difference from the first", () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-diff-')), 'm.econ');
  fs.writeFileSync(f, 'param p = 0\nregister hit = "random() < p ? 1 : 0"\n');
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, '--sweep', 'p=0:1:3', '--runs', '200', '--steps', '1', '--seed', 's'], { encoding: 'utf8' });
  eq(r.status, 0, r.stderr);
  assert(/Difference from p=0/.test(r.stdout), `difference table (${r.stdout})`);
  assert(/^1\s+\+1 \(1\.\.1\) \*\s*$/m.test(r.stdout), `p = 1 is +1 on every run, marked (${r.stdout})`);
});

test("cli --sweep splits runs by goal when there are several", () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-split-')), 'm.econ');
  fs.writeFileSync(f, ['param p = 0',
    'register win = "step >= 1 and random() < p ? 1 : 0" goal >= 1',
    'register lose = "step >= 2 ? 1 : 0" goal >= 1'].join('\n'));
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, '--sweep', 'p=0:1:2', '--runs', '20', '--steps', '9', '--csv', '--seed', 's'], { encoding: 'utf8' });
  eq(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert(lines[0].endsWith(',win_rate,lose_rate'), `goal columns (${lines[0]})`);
  eq(lines[1].split(',').slice(-2).join(','), '0,1', 'p = 0: lose ends every run');
  eq(lines[2].split(',').slice(-2).join(','), '1,0', 'p = 1: win ends every run at step 1');
});

test("cli --bands prints each node's spread across runs at every step", () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bands-')), 'm.econ');
  // A coin-flip walk: its spread widens with time.
  fs.writeFileSync(f, 'register m = "step < 1 ? 0 : prev(m, 0) + (random() < 0.5 ? 1 : -1)"\nregister done = "step >= 5 ? 1 : 0" goal >= 1\n');
  const res = spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, '--runs', '500', '--steps', '50', '--bands', '--seed', 'b'], { encoding: 'utf8' });
  eq(res.status, 0, res.stderr);
  const lines = res.stdout.trim().split('\n');
  eq(lines[0], 'step,m_mean,m_p10,m_p50,m_p90,done_mean,done_p10,done_p50,done_p90', 'header');
  eq(lines.length, 7, 'steps 0..5: the goal ends every run at step 5');
  const row = k => lines[k + 1].split(',').map(Number);
  eq(row(0)[2], 0, 'no spread at step 0');
  assert(row(5)[4] - row(5)[2] >= 4, `spread grows (${lines[6]})`);
});

test('cli --bands ranks runs as the app does', () => {
  const { spawnSync } = require('child_process');
  const f = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'bands-')), 'm.econ');
  fs.writeFileSync(f, 'source A\npool X\nA -> X : 1d100\n');
  const run = x => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, '--runs', '4', '--steps', '3', '--seed', 'b', x], { encoding: 'utf8' }).stdout.trim().split('\n');
  const vals = run('--csv').slice(1).map(l => Number(l.split(',')[1])).sort((a, b) => a - b);
  eq(new Set(vals).size, 4, 'four different runs');
  eq(run('--bands').at(-1).split(',').slice(2).join(), [vals[0], vals[1], vals[3]].join(), 'p10, p50 and p90 by nearest rank');
});

test("a math variable can read step at reset", () => {
  const d = new Diagram();
  d.loadJSON(dslParse('var spike = math(step >= 2 ? 5 : 0)\nregister r = "spike"'));
  formulaRuntimeErrors.clear();
  const e = new SimEngine(d); e.reset();
  eq(formulaRuntimeErrors.size, 0, [...formulaRuntimeErrors.keys()].join());
  e.doStep(); e.doStep();
  eq(d.variables.r, 5, 'reads step once running');
});

// ── Large-diagram performance guards ───────────────────────────────────────
console.log('\nLarge-diagram performance');

// Digests of an 80-step seeded run of each large template, captured before the
// formula-scope and adjacency-index speedups. Any change to evaluation order,
// formula scope or RNG draws changes a digest.
// Fair remainder correction: Civ first changes at Production step 20
// (3,3,2,2 -> 2,3,3,2), Business Cycle at Households step 41
// (47,46,6 -> 46,47,6). The previous allocator restores both old traces.
test('seeded template traces are bit-identical to the recorded baseline', () => {
  const crypto = require('crypto');
  const want = {
    _demoF2P: '30f091d89ccbb135', _demoCiv: '0737d7f20239f919', _demoFactory: 'bbf2867be0bccc9c',
    _demoBusinessCycle: '8a9e8ff9b6b8ee4e', _demoFoodWeb: '8383d7070a7072a6',
    _demoAuction: '887195a207e7fb56', _demoQueue: 'f4599a9e3cf35a8a',
  };
  for (const [name, digest] of Object.entries(want)) {
    const d = buildDemo(name);
    d.seed = 'perf';
    const e = new SimEngine(d);
    e.reset();
    for (let i = 0; i < 80; i++) e.doStep();
    // Ids carry a random suffix, so name each element by its position instead.
    // Keep the original baseline format. Per-pool transfer breakdowns, like
    // gate notes, are extra observations, tested separately above.
    let trace = JSON.stringify(e.history, (k, v) => k === 'due' || k === 'short' || k === 'pools' ? undefined : v) + JSON.stringify(d.variables);
    [...d.nodes.keys(), ...d.connections.keys()].forEach((id, i) => { trace = trace.split(id).join('#' + i); });
    const got = crypto.createHash('sha1').update(trace).digest('hex').slice(0, 16);
    eq(got, digest, name);
  }
  SimRandom.seed(null);
});

test('detectLoops keeps the short loops when a dense graph hits the cap', () => {
  // A complete 12-node graph has 66 two-node loops and millions of longer
  // ones. A plain DFS filled the 100-loop cap with 30-node cycles.
  const d = new Diagram();
  const ns = [];
  for (let i = 0; i < 12; i++) ns.push(d.addNode(new MNode(NodeType.POOL, 0, 0)));
  for (const a of ns) for (const b of ns) if (a !== b) d.addConnection(new MConnection(a.id, b.id));
  const { loops, truncated } = detectLoops(d, { maxLoops: 100 });
  assert(truncated, 'the cap bit');
  eq(loops.length, 100, 'capped at 100');
  eq(loops.filter(l => l.nodes.length === 2).length, 66, 'every two-node loop is included');
  assert(loops.every(l => l.nodes.length <= 3), 'the rest are the next shortest');
});

test('outgoing/incoming stay correct as connections change', () => {
  const d = new Diagram();
  const a = d.addNode(new MNode(NodeType.POOL, 0, 0));
  const b = d.addNode(new MNode(NodeType.POOL, 0, 0));
  const c = d.addNode(new MNode(NodeType.POOL, 0, 0));
  const ab = d.addConnection(new MConnection(a.id, b.id));
  eq(d.outgoing(a.id).length, 1, 'a → b');
  eq(d.incoming(b.id)[0], ab, 'b ← a');
  const ac = d.addConnection(new MConnection(a.id, c.id));
  eq(d.outgoing(a.id).map(x => x.id).join(), [ab.id, ac.id].join(), 'add is seen, in connection order');
  d.removeConnection(ab.id);
  eq(d.incoming(b.id).length, 0, 'remove is seen');
  d.removeNode(c.id);
  eq(d.outgoing(a.id).length, 0, 'removing a node drops its connections');
  d.addConnection(new MConnection(b.id, a.id));
  d.connections.clear();
  eq(d.outgoing(b.id).length, 0, 'a direct clear of the map is seen');
  d.loadJSON({ nodes: [a.toJSON(), b.toJSON()], connections: [new MConnection(b.id, a.id).toJSON()] });
  eq(d.incoming(a.id).length, 1, 'loadJSON is seen');
  const e = new SimEngine(d);
  e.reset();
  const ba = d.incoming(a.id)[0];
  ba.targetId = b.id; // an endpoint edited in place
  e.doStep();
  eq(d.incoming(a.id).length, 0, 'a step rebuilds the index');
  eq(d.incoming(b.id).length, 1, 'a step rebuilds the index (new endpoint)');
});


// ── Faucets and sinks ───────────────────────────────────────────────────────
console.log('\nFaucets and sinks');

test('faucetSinkReport: source is a faucet, drain a sink, net per step', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.label = 'Quest'; s.resourceColor = DEFAULT_COLOR;
  const p = node(d, NodeType.POOL); p.setCount(10);
  const dr = node(d, NodeType.DRAIN); dr.label = 'Shop';
  conn(d, s, p).rate = 3;
  conn(d, p, dr).rate = 2;
  steps(e, 10);
  const [g] = faucetSinkReport(d, e.ledger, e.step);
  eq(g.made, 30, 'made'); eq(g.used, 20, 'used');
  eq(g.net, 10, 'net'); eq(g.netPerStep, 1, 'net per step');
  eq(g.faucets[0].label, 'Quest', 'faucet label'); eq(g.faucets[0].perStep, 3, 'faucet per step');
  eq(g.sinks[0].label, 'Shop', 'sink label'); eq(g.sinks[0].share, 1, 'sink share');
});

test('faucetSinkReport: a converter consumes one colour and mints another', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(10);
  const c = node(d, NodeType.CONVERTER); c.inputAmount = 2; c.outputColor = '#00ff00'; c.label = 'Forge';
  const out = node(d, NodeType.POOL);
  conn(d, p, c).rate = 2;
  conn(d, c, out).rate = 1;
  steps(e, 5);
  const rep = faucetSinkReport(d, e.ledger, e.step);
  const grey = rep.find(r => r.color === DEFAULT_COLOR), green = rep.find(r => r.color === '#00ff00');
  eq(grey.used, 2 * out.resources, 'inputs consumed');
  eq(green.made, out.resources, 'outputs minted');
  eq(green.faucets[0].label, 'Forge', 'converter is the faucet');
  assert(out.resources > 0, 'converter ran');
});

test('faucetSinkReport: a negative modifier is a sink, labelled by its connection', () => {
  const { d, e } = setup();
  const p = node(d, NodeType.POOL); p.setCount(100); p.label = 'Gold';
  const c = conn(d, p, p, ConnectionType.STATE); c.modifier = true; c.modFactor = -0.2;
  steps(e, 1);
  const [g] = faucetSinkReport(d, e.ledger, e.step);
  eq(g.used, 20, 'decay is used up'); eq(g.made, 0, 'nothing made');
  assert(/Gold → Gold/.test(g.sinks[0].label) && /modifier/.test(g.sinks[0].label), 'label: ' + g.sinks[0].label);
});

test('faucetSinkReport: a node id like __proto__ cannot pollute Object.prototype', () => {
  const { d, e } = setup();
  const s = new MNode(NodeType.SOURCE, 0, 0); s.id = '__proto__'; s.resourceColor = 'polluted';
  d.addNode(s);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 2;
  steps(e, 3);
  const leaked = ({}).polluted;
  delete Object.prototype.polluted;
  eq(leaked, undefined, 'Object.prototype untouched');
  eq(faucetSinkReport(d, e.ledger, e.step)[0].made, 6, 'still tallied');
});

test('batch: net per step per resource with a 95% interval', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE); s.resourceColor = DEFAULT_COLOR;
  const p = node(d, NodeType.POOL); p.setCount(10);
  const dr = node(d, NodeType.DRAIN);
  conn(d, s, p).rate = 3;
  const out = conn(d, p, dr); out.rateMode = RateMode.DICE; out.dice = '1d3';
  const res = e.runMonteCarlo(40, 10, { seed: 'net' });
  eq(res.flows.length, 1, 'one resource');
  const f = res.flows[0];
  eq(f.color, DEFAULT_COLOR, 'colour');
  // In: 3 a step. Out: 1d3 a step, mean 2. Net about +1, clearly above 0.
  assert(f.lo > 0 && f.mean > 0.6 && f.mean < 1.4 && f.hi > f.lo, `interval ${f.mean} (${f.lo}..${f.hi})`);
  eq(f.sign, 1, 'clearly inflating');
  eq(f.samples.length, 40, 'one sample per run');
});

test('faucetSinkReport: the ledger follows checkpoints', () => {
  const { d, e } = setup();
  const s = node(d, NodeType.SOURCE);
  const p = node(d, NodeType.POOL);
  conn(d, s, p).rate = 2;
  steps(e, 3);
  const cp = e.captureState();
  for (let i = 0; i < 4; i++) e.doStep();
  e.restoreState(cp);
  eq(faucetSinkReport(d, e.ledger, e.step)[0].made, 6, 'made at the checkpoint');
});


test('cli --sinks prints faucets, sinks and net per step after a run', () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sinks-')), 'm.econ');
  fs.writeFileSync(f, 'source Quest\npool Gold\ndrain Shop\nQuest -> Gold : 3\nGold -> Shop : 2\n');
  const cli = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, ...a], { encoding: 'utf8' });
  const r = cli('--sinks', '--steps', '10');
  eq(r.status, 0, r.stderr);
  assert(/Faucets and sinks over 10 steps/.test(r.stderr), r.stderr);
  assert(/^\s+\+3\s+100%\s+Quest$/m.test(r.stderr), `faucet row (${r.stderr})`);
  // The pool is empty at step 1, so the shop takes 2 on 9 of the 10 steps.
  assert(/^\s+-1\.8\s+100%\s+Shop$/m.test(r.stderr), `sink row (${r.stderr})`);
  assert(/Net \+1\.2 per step \(inflating\)/.test(r.stderr), `net row (${r.stderr})`);
  const b = cli('--sinks', '--runs', '5', '--steps', '10', '--seed', 'x');
  eq(b.status, 0, b.stderr);
  assert(/Net per step over 5 runs/.test(b.stderr), `batch header (${b.stderr})`);
  assert(/^From \S.* \(#[0-9a-f]+\)\s+\+1\.2 \(1\.2\.\.1\.2\) \*\s+inflating$/m.test(b.stderr), `batch net row (${b.stderr})`);
  assert(/^From \S.* \(#[0-9a-f]+\)$/m.test(r.stderr), `single-run heading (${r.stderr})`);
});

test('runsAt splits a batch into runs at a step, ending on it and already over', () => {
  const at = (ends, step) => { const m = SimEngine.runsAt(ends, step); return [m.here, m.ending, m.over].map(x => x.join('')).join('|'); };
  const ends = [3, null, 0, 3, 5];
  eq(at(ends, 0), '01234|2|', 'a goal met at the start ends on step 0');
  eq(at(ends, 1), '0134||2', 'and is over by step 1');
  eq(at(ends, 3), '0134|03|2', 'the last step of a run still counts as being there');
  eq(at(ends, 4), '14||023', 'an ending between two samples');
  eq(at(ends, 9), '1||0234', 'a run that never ends is there at every step');
  eq(at([null, null], 7), '01||', 'no goal: everyone, always');
  eq(at([2, 2], 3), '||01', 'nobody left');
  // A set of runs that vanishes from a later step comes back at an earlier one.
  const picked = [0, 3], still = step => SimEngine.runsAt(ends, step).here.filter(i => picked.includes(i)).join('');
  eq([still(3), still(4), still(3)].join('|'), '03||03', 'the set itself never changes');
});

test('a batch read at a step: only runs that got there, or finished ones held', () => {
  // The die: 1 to 6 a step, over at 10 or more. The callback sees what really ran.
  const d = new Diagram();
  d.loadJSON(dslParse('economy v1\nseed: reach\nsource Roll\npool Score goal >= 10\nRoll -> Score : 1d6'));
  const seen = Array.from({ length: 11 }, () => new Map());
  const res = new SimEngine(d).runMonteCarlo(1000, 10, { keepSeries: true, perStep(e, i) { seen[e.step].set(i, [...e.diagram.nodes.values()][1].chartValue); } });
  const n = res.nodes[0], live = SimEngine.seriesBands(n.bands.steps, n.series, res.endAt);
  seen.forEach((m, step) => {
    const { here, ending } = SimEngine.runsAt(res.endAt, step), mean = m.size ? [...m.values()].reduce((a, b) => a + b, 0) / m.size : null;
    eq(here.join(), [...m.keys()].join(), `who is at step ${step}`);
    eq(live.n[step], m.size, `how many at step ${step}`);
    assert(mean === null ? live.mean[step] === null && live.p10[step] === null : Math.abs(live.mean[step] - mean) < 1e-9, `their mean at step ${step}, or a gap and not a zero`);
    if (step === 4) eq([here.length, ending.length, live.mean[4].toFixed(3), n.bands.mean[4].toFixed(3)].join(), '395,283,10.803,11.150', 'the two readings differ');
  });
  eq(JSON.stringify(SimEngine.seriesBands(n.bands.steps, n.series).mean), JSON.stringify(n.bands.mean), 'holding finished runs is still the default');
  // Samples further apart than the endings.
  const b = SimEngine.seriesBands([0, 4, 8], [[0, 7], [0, 5, 9], [0, 4, 8]], [3, 6, null]);
  eq(JSON.stringify([b.n, b.mean]), '[[3,2,1],[0,4.5,8]]', 'a run over at 3 or 6 is not at 4 or 8, though its last value was recorded there');
});

test('modelKey changes with the rules, not with layout or a run in progress', () => {
  const d = new Diagram(); d.loadJSON(kitchenSink().toJSON());
  const key = () => modelKey(d.toJSON()), at = key(), same = (k, what) => assert(k === at, what), nodes = [...d.nodes.values()], wire = [...d.connections.values()][0];
  const eng = new SimEngine(d); eng.reset();
  same(key(), 'at rest');
  for (let i = 0; i < 15; i++) eng.doStep();
  same(key(), 'mid-run');
  same(modelKey(JSON.parse(JSON.stringify(d.toJSON()))), 'saved mid-run');
  eng.reset();
  nodes[0].x += 40; wire.waypoints = [{ x: 1, y: 2 }]; wire.labelT = 0.3; d.meta.name = 'Other'; d.seed = 'other'; d.assertions = ['x > 1'];
  for (const n of [...d.notes.values(), ...d.groups.values(), ...d.charts.values()]) n.x += 10;
  same(key(), 'layout, notes, checks, the name and the seed');
  const change = (what, on, off) => { on(); assert(key() !== at, what); off(); same(key(), `${what}, undone`); };
  const pool = nodes.find(n => n.type === NodeType.POOL), was = [pool.label, pool.capacity, wire.chance];
  change('a node name, which formulas read', () => { pool.label = 'Zed'; }, () => { pool.label = was[0]; });
  change('a capacity', () => { pool.capacity = 7; }, () => { pool.capacity = was[1]; });
  change('a chance', () => { wire.chance = 41; }, () => { wire.chance = was[2]; });
  // Settings the engine does not read while they are off, and a resource wire's name.
  const idle = nodes.find(n => !n.endEnabled && !n.markEnabled), state = [...d.connections.values()].find(c => c.type === ConnectionType.STATE && !c.variableName);
  idle.endValue = 9; idle.markValue = 9; wire.label = 'upkeep'; d.aiPlayer.profiles = [{ name: 'Spare', rules: [] }];
  same(key(), 'switched off goals, a wire name and a spare player');
  change('a goal switched on', () => { idle.endEnabled = true; }, () => { idle.endEnabled = false; });
  change('the player in use', () => { d.aiPlayer.active = 1; }, () => { delete d.aiPlayer.active; });
  change('a state connection name, which can be a variable', () => { state.label = 'tide'; }, () => { state.label = ''; });
  change('a parameter', () => { d.params.extra = 1; }, () => { delete d.params.extra; });
});

// A batch, with every tracked value of every step as it really happened.
function watchedBatch(d, runs, steps, opts = {}) {
  const seen = Array.from({ length: runs }, () => []), base = d.toJSON();
  const res = new SimEngine(d).runMonteCarlo(runs, steps, { seed: 'watch', keepSeries: true, baseJSON: base, ...opts,
    perStep(e, i) { seen[i][e.step] = [...e.diagram.nodes.values()].map(n => n.chartValue); } });
  return { base, res, seen };
}
const finish = replay => { const p = replay.play(); let r; do r = p.next(); while (!r.done); return r.value; };

test('TrialReplay plays a run of any demo again, step for step, from any direction', () => {
  for (const name of Object.getOwnPropertyNames(API.demos).filter(n => n.startsWith('_demo'))) {
    const { base, res, seen } = watchedBatch(buildDemo(name), 3, 40);
    for (let i = 0; i < 3; i++) {
      const r = new TrialReplay(base, res, i);
      eq(finish(r), null, `${name}, run ${i + 1}: matches the batch`);
      eq(r.last, seen[i].length - 1, `${name}: last step`);
      for (const k of [0, r.last, 7, 8, 7, 33, 1, 16, 15].map(k => Math.min(k, r.last))) {
        r.seek(k);
        eq(r.engine.step, k, `${name}: at step ${k}`);
        assert([...r.diagram.nodes.values()].every((n, j) => Object.is(n.chartValue, seen[i][k][j])), `${name}, run ${i + 1}: values at step ${k}`);
      }
    }
  }
});

test('TrialReplay keeps a one-step event that a long history drops', () => {
  const d = new Diagram();
  d.loadJSON(dslParse('source A\npool Spike\ndrain Out\nregister Now = "step == 701 ? 1 : 0"\nA -> Spike : 1d6\nSpike -> Out : 1d6'));
  const { base, res, seen } = watchedBatch(d, 1, 1500), r = new TrialReplay(base, res, 0), now = [...r.diagram.nodes.keys()][3];
  eq(finish(r), null);
  assert(!r.engine.history.some(h => h.step === 701), 'the history has no step 701');
  const at = k => { r.seek(k); return r.diagram.nodes.get(now).value; };
  eq([at(700), at(701), at(702), at(1500), at(701)].join(), [700, 701, 702, 1500, 701].map(k => seen[0][k][3]).join());
  eq(at(701) + at(702) + at(700), 1, 'and it lasts one step');
  eq(r.seek(701).reduce((t, m) => t + m.amount, 0), r.seek(701).reduce((t, m) => t + m.amount, 0), 'what moved is the same each time');
  assert(r.seek(700).length > 0 && r.seek(0).length === 0, 'a step says what moved, the start says nothing');
  // Charts on the canvas read the history: it runs up to the step shown, with true values.
  for (const k of [900, 250, 1499]) {
    r.seek(k);
    const h = r.engine.history, spike = [...r.diagram.nodes.keys()][1];
    assert(h[0].step === 0 && h.at(-1).step <= k && h.at(-1).step > k - 8 && h.every((e, i) => (!i || e.step > h[i - 1].step) && e.snap[spike] === seen[0][e.step][1]), `history at step ${k}`);
  }
});

test('TrialReplay stops where the run did, and says when it differs from the batch', () => {
  const d = new Diagram();
  d.loadJSON(dslParse('source Roll\npool Score goal >= 10\nRoll -> Score : 1d6'));
  const { base, res } = watchedBatch(d, 30, 20), i = res.endAt.findIndex(e => e === 4), of = (r, b = base) => finish(new TrialReplay(b, r, i));
  const r = new TrialReplay(base, res, i);
  eq(finish(r), null); eq(r.last, 4); r.seek(99); eq([r.engine.step, r.engine.ended.label].join(), '4,Score');
  eq(new TrialReplay(base, res, i).last, 4, 'known before it is played');
  eq(of({ ...res, seed: 'other' }) > 0, true, 'other luck');
  const nodes = res.nodes.map(n => ({ ...n, series: n.series.map((s, j) => (j === i ? s.map((v, k) => (k === 2 ? v + 1 : v)) : s)) }));
  eq(of({ ...res, nodes }), 2, 'one value, at its step');
  eq(of({ ...res, endAt: res.endAt.map((e, j) => (j === i ? 6 : e)) }), 4, 'ended early');
  eq(of({ ...res, endNodes: res.endNodes.map(() => 'tie') }), 4, 'ended by something else');
  const bare = { ...res, nodes: res.nodes.map(({ series, bands, ...n }) => n) };
  eq(of(bare), null, 'a batch without time samples still has its endings');
  eq(of({ ...bare, nodes: bare.nodes.map(n => ({ ...n, samples: n.samples.map(v => v + 1) })) }), 4);
  // Over before it began.
  d.loadJSON(dslParse('source Roll\npool Score = 12 goal >= 10\nRoll -> Score : 1d6'));
  const z = watchedBatch(d, 2, 5), zero = new TrialReplay(z.base, z.res, 1);
  eq([finish(zero), zero.last, zero.seek(3).length, zero.engine.step].join(), ',0,0,0');
});

// The readout of a model's wires after some steps, recorded as they were played.
function whyAfter(src, steps = 1, setup = () => {}) {
  const d = new Diagram();
  d.loadJSON(dslParse(src)); setup(d);
  const e = new SimEngine(d);
  e.why = new Map(); e.reset();
  for (let i = 0; i < steps; i++) e.doStep();
  return [...d.connections.values()].filter(c => c.type === ConnectionType.RESOURCE).map(c => flowReadout(e.why.get(c.id), d).join('; '));
}

test('why a wire did not move: each limit is named where the engine meets it', () => {
  const one = (src, want, steps, setup) => eq(whyAfter(src, steps, setup)[0], want, src.split('\n').slice(1).join(' / '));
  const wire = d => [...d.connections.values()][0], node = (d, l) => [...d.nodes.values()].find(n => n.label === l);
  one('source A\npool B\nA -> B : 3', 'Sent 3/3');
  one('pool A = 9\npool B\nA -> B : 3', 'Sent 3/3');
  one('pool A\npool B\nA -> B : 3', 'Stock 0');
  one('pool A = 1\npool B\nA -> B : 3', 'Sent 1/3; Stock 1/3');
  one('pool A = 9\npool B = 4 cap=4\nA -> B : 3', 'Room 0/3');
  one('source A\npool B = 4 cap=4\nA -> B : 3', 'Room 0/3');
  one('source A\npool B = 3 cap=4\nA -> B : 3', 'Sent 1/3; Room 1/3');
  one('pool A = 9\npool B = 3 cap=4\nA -> B : 3', 'Sent 1/3; Room 1/3');
  one('pool A = 9\npool B\nA -> B : 3', 'Not due 2/5', 2, d => { wire(d).interval = 5; });
  one('pool A = 9\npool B\nA -> B : 3', 'Chance missed 0%', 1, d => { wire(d).chance = 0; });
  one('pool A = 9\npool B\nA -> B : 3', 'Condition off; A 9, needs > 20', 1, d => { Object.assign(wire(d), { condEnabled: true, condOperator: '>', condValue: 20 }); });
  one('pool A = 9\npool B\nA -> B : 3', 'Condition off; A 9, needs between 1 and 3', 1, d => { Object.assign(wire(d), { condEnabled: true, condOperator: 'between', condValue: 1, condValue2: 3 }); });
  one('param tide = 2\npool A = 9\npool B\nA -> B : 3', 'Condition off; tide 2, needs >= 5', 1, d => { Object.assign(wire(d), { condEnabled: true, condRefMode: 'variable', condVariable: 'tide', condOperator: '>=', condValue: 5 }); });
  one('param tide = 2\npool A = 9\npool B\nA -> B : 3', 'Condition off; tide > 5', 1, d => { Object.assign(wire(d), { condEnabled: true, condRefMode: 'formula', condFormula: 'tide > 5' }); });
  one('pool A = 9\npool B\nA -> B : 0', 'Rate 0');
  one('source A\npool B\nA -> B : 0', 'Rate 0');
  one('pool A = 9\npool B\nA -> B : 3', 'Waits for a click', 1, d => { node(d, 'A').activation = ActivationMode.INTERACTIVE; });
  one('pool A = 9\npool B\nA -> B : 3', 'Waits for a trigger', 1, d => { node(d, 'A').activation = ActivationMode.PASSIVE; });
  one('pool A = 9\npool B\nA -> B : 1', 'Fires at the start only', 2, d => { node(d, 'A').activation = ActivationMode.STARTING; });
  one('pool A = 9\npool B\nA -> B : 1', 'A not due 2/3', 2, d => { d.timeMode = 'async'; node(d, 'A').fireEvery = 3; });
  one('pool A = 9\npool B\nA -> B : 1', 'A starts at step 4', 2, d => { d.timeMode = 'async'; node(d, 'A').firePhase = 3; });
  const gate = d => { const c = d.addConnection(new MConnection(node(d, 'Key').id, node(d, 'A').id)); c.type = ConnectionType.STATE; c.activator = true; c.actOperator = '>='; c.actValue = 2; };
  one('pool A = 9\npool B\npool Key = 1\nA -> B : 1', 'A is off; Key 1, needs >= 2', 1, gate);
  // Colors: the filter wants something the source does not have.
  one('type Wood = #8d6e63\npool A = 9\npool B\nA -> B : 3', 'Wood 0/3', 1, d => { wire(d).colorFilter = '#8d6e63'; });
  one('type Wood = #8d6e63\nsource A\npool B\nA -> B : 3', 'Wood 0/3', 1, d => { wire(d).colorFilter = '#8d6e63'; });
  one('pool A = 9\npool B\nA -> B : 3', 'Filtered color 0/3', 1, d => { wire(d).colorFilter = '#123456'; });
  one('source A\npool B\nA -> B : 3', 'Filtered color 0/3', 1, d => { wire(d).colorFilter = '#123456'; });
  // Tried and stuck is not the same as never tried.
  const triggered = type => d => { const t = d.addNode(new MNode(NodeType.SOURCE, 0, 0)), o = d.addNode(new MNode(NodeType.POOL, 0, 0)), n = [...d.nodes.values()].find(n => n.type === type); d.addConnection(new MConnection(t.id, o.id));
    n.activation = ActivationMode.PASSIVE; const c = d.addConnection(new MConnection(t.id, n.id)); c.type = ConnectionType.STATE; c.trigger = true; };
  eq(whyAfter('converter C\npool B\nC -> B : 1', 1, triggered(NodeType.CONVERTER))[0], 'Input 0/1');
  eq(whyAfter('gate G = 5\npool B = 4 cap=4\nG -> B', 1, triggered(NodeType.GATE))[0], 'Room 0; G had 5');
  // Not plain wires yet: it says what is known, and does not guess.
  eq(whyAfter('pool A = 9\ngate G\npool B\nA -> G : 2\nG -> B').join(' | '), 'Sent 2/2 | Stock 0');
  eq(whyAfter('pool A\ndelay W\npool B\nA -> W : 2\nW -> B').join(' | '), 'Stock 0 | Stock 0');
  eq(whyAfter('pool A = 9\npool B = 9\npool C\npool D\ntrader T\nA -> T : 1\nB -> T : 1\nT -> C : 1\nT -> D : 1')[0], 'No deal; C 0/1');
  eq(flowReadout(undefined, new Diagram()).join(), '', 'nothing recorded, nothing said');
});

test('why a converter sent nothing, or less: what it lacked, or where it did not fit', () => {
  const conv = (o = {}) => d => { Object.assign([...d.nodes.values()].find(n => n.type === NodeType.CONVERTER), o); };
  const one = (src, want, o, setup = () => {}) => eq(whyAfter(src, 1, d => { conv(o)(d); setup(d); }).join(' | '), want, src.split('\n').join(' / '));
  one('converter C = 1\npool B\nC -> B : 2', 'Input 1/3', { inputAmount: 3 });
  one('converter C = 7\npool B\nC -> B : 2', 'Sent 4/4', { inputAmount: 3 });
  // It keeps going until a store is full, and says how far it got over all its goes.
  one('converter C = 9\npool B cap=3\nC -> B : 2', 'Sent 3/6; Room 3/6', { inputAmount: 3 });
  one('converter C = 9\npool B = 3 cap=3\nC -> B : 2', 'Room 0/2', { inputAmount: 3 });
  one('converter C = 6\npool B = 3 cap=3\npool W\nC -> B : 2\nC -> W : 1', 'Room 0/4 | Sent 2/2', { inputAmount: 3 });
  one('converter C = 3\npool B cap=2\nC -> B : 2\nC -> B : 1', 'Sent 2/2 | Shared room 0/1', { inputAmount: 3 });
  one('converter C = 9\npool B\nC -> B : 0', 'Rate 0', { inputAmount: 3 });
  // A recipe names each ingredient that is short, and only those.
  const RED = '#ff0000', BLUE = '#0000ff', holds = map => d => { const c = [...d.nodes.values()].find(n => n.type === NodeType.CONVERTER); c.colorMap = map; c.resources = Object.values(map).reduce((a, b) => a + b, 0); c._initialResources = c.resources; c._initialColorMap = { ...map }; };
  const recipe = { inputRecipe: [{ color: RED, amount: 3 }, { color: BLUE, amount: 2 }] }, types = 'type Ore = #ff0000\ntype Coal = #0000ff\n';
  one(types + 'converter C\npool B\nC -> B : 1', 'Input short; Ore 1/3', recipe, holds({ [RED]: 1, [BLUE]: 5 }));
  one(types + 'converter C\npool B\nC -> B : 1', 'Input short; Ore 0/3; Coal 0/2', recipe);
  one('converter C\npool B\nC -> B : 1', 'Input short; Unnamed resource 0/3; Unnamed resource 0/2', recipe);
  one(types + 'converter C\npool B\nC -> B : 1', 'Sent 1/1', recipe, holds({ [RED]: 3, [BLUE]: 2 }));
});

test('why an output of a gate got nothing: off, full or passed over', () => {
  const one = (mode, src, want, setup = () => {}) => eq(whyAfter(src, 1, d => { [...d.nodes.values()].find(n => n.type === NodeType.GATE).gateMode = mode; setup(d); }).join(' | '), want, `${mode}: ${src.split('\n').join(' / ')}`);
  const w = (...ws) => d => { let i = 0; for (const c of d.connections.values()) c.weight = ws[i++]; }, two = 'gate G = 1\npool A\npool B\nG -> A\nG -> B', five = two.replace('= 1', '= 5');
  for (const mode of ['deterministic', 'probabilistic', 'priority', 'least', 'bag', 'all']) one(mode, five.replace('= 5', '= 0'), 'Stock 0 | Stock 0');
  for (const mode of ['deterministic', 'probabilistic', 'priority', 'least', 'bag']) {
    one(mode, five, 'Sent 5; G had 5 | Weight 0', w(1, 0));
    // Even shares and tickets keep what is meant for the full one. The other modes send it on.
    one(mode, 'gate G = 5\npool A = 2 cap=2\npool B\nG -> A\nG -> B', `Room 0; G had 5 | Sent ${{ deterministic: 2, bag: 1 }[mode] || 5}; G had 5`);
    one(mode, 'gate G = 5\npool A cap=2\nG -> A', 'Sent 2; G had 5; Full now');
  }
  one('deterministic', two, 'Sent 1; G had 1 | Share 0/1; Weight 1/4; G had 1', w(3, 1));
  // Parts of a unit: some modes hand them on, some only deal in whole ones.
  one('priority', five.replace('= 5', '= 0.5'), 'Sent 0.5; G had 0.5 | Others first; G had 0.5', w(2, 1));
  one('probabilistic', five.replace('= 5', '= 0.5'), 'Stock 0.5 | Stock 0.5');
  one('random', 'gate G = 3\npool A = 2 cap=2.5\npool B\nG -> A\nG -> B', 'Room 0.5; G had 3 | Sent 3; G had 3');
  one('priority', 'gate G = 1\npool A = 2 cap=2.5\npool B\nG -> A\nG -> B', 'Others first; G had 1 | Sent 1; G had 1', w(1, 2));
  // Two tickets, one unit a step: every second draw is no draw at all.
  for (let k = 1; k <= 6; k++) { const got = whyAfter('source S\ngate G\npool A\npool B\nS -> G : 1\nG -> A\nG -> B', k + 1, d => { [...d.nodes.values()][1].gateMode = 'bag'; d.seed = 'bag'; }).slice(1).sort(); eq(got[0], k % 2 ? 'Drawn 0/1; Weight 1/2; G had 1' : 'No tickets left; G had 1', `step ${k + 1}`); }
  // Held back for the full one: the other is not short of stock, it has had its part.
  const held = 'gate G = 5\npool A = 2 cap=2\npool B\nG -> A\nG -> B', then = mode => whyAfter(held, 2, d => { [...d.nodes.values()][0].gateMode = mode; }).join(' | ');
  eq(then('bag'), 'Room 0; G had 4 | No tickets left; G had 4');
  eq(whyAfter('gate G = 1\npool A = 2 cap=2\npool B\nG -> A\nG -> B', 1, w(3, 1)).join(' | '), 'Room 0; G had 1 | Share 0/1; Weight 1/4; G had 1');
  one('priority', five, 'Others first; G had 5 | Sent 5; G had 5', w(1, 2));
  one('priority', 'gate G = 5\npool A cap=2\nG -> A\nG -> A', 'Sent 2; G had 5; Full now | Others first; G had 5; Full now', w(2, 1));
  one('least', 'gate G = 1\npool A = 9\npool B\nG -> A\nG -> B', 'Others first; G had 1 | Sent 1; G had 1');
  for (const mode of ['probabilistic', 'bag']) { const got = whyAfter(two, 1, d => { [...d.nodes.values()][0].gateMode = mode; w(3, 1)(d); }).sort().join(' | '); assert(/^Drawn 0\/1; Weight [13]\/4; G had 1 \| Sent 1; G had 1$/.test(got), got); }
  // Each output takes its weight, so here a wire does ask for something.
  one('all', five, 'Sent 3/3 | Sent 2/4; Stock 2/4; taken earlier this step', w(3, 4));
  one('all', five, 'Sent 5/5 | Weight 0', w(5, 0));
  one('all', five.replace('= 5', '= 2'), 'Sent 2/4; Stock 2/4 | Stock 0; taken earlier this step', w(4, 4));
  // Part of a unit is rounded by chance, up or down. Down is said, with the weight it came from.
  const rounded = new Set(Array.from({ length: 20 }, (_, k) => whyAfter(five, 1, d => { [...d.nodes.values()][0].gateMode = 'all'; w(0.5, 1)(d); d.seed = 'r' + k; })[0]));
  eq([...rounded].sort().join(' | '), 'Sent 1/1 | Weight 0.5, rounded to 0');
  one('all', five, 'Sent 5/5 | Stock 0; taken earlier this step', w(5, 4));
  one('all', 'gate G = 5\npool A cap=2\npool B\nG -> A\nG -> B', 'Sent 2/3; Room 2/3 | Sent 1/1', w(3, 1));
  one('all', five, 'Weight 0 | Sent 1/1', w(0, 1));
});

test('least gate: the same counts as handing out one unit at a time, also when outputs fill up', () => {
  let k = 7; const int = n => { k = (k * 1103515245 + 12345) % 2147483648; return Math.floor(k / 2147483648 * n); };
  for (let m = 0; m < 400; m++) {
    const units = 1 + int(12), outs = Array.from({ length: 2 + int(4) }, () => { const holds = int(5); return { holds, cap: int(3) ? holds + int(4) : Infinity }; });
    const d = new Diagram(); d.loadJSON(dslParse(`gate G = ${units}\n` + outs.map((o, i) => `pool P${i} = ${o.holds}${o.cap === Infinity ? '' : ` cap=${o.cap}`}`).join('\n') + '\n' + outs.map((o, i) => `G -> P${i}`).join('\n')));
    [...d.nodes.values()][0].gateMode = 'least'; const e = new SimEngine(d); e.reset(); e.doStep();
    const want = outs.map(o => o.holds); let left = units;
    for (; left; left--) { const low = Math.min(...want.filter((v, i) => v < outs[i].cap)); const i = want.findIndex((v, i) => v === low && v < outs[i].cap); if (i < 0) break; want[i]++; }
    eq([...d.nodes.values()].map(n => n.resources).join(), [left, ...want].join(), `${units} units, ${JSON.stringify(outs)}`);
  }
});

test('why a delay or a queue sent nothing, or less: on the way, no room, or the turn of another', () => {
  // What each step said on the wires out of the first node of that type.
  const steps = (src, n, setup = () => {}) => Array.from({ length: n }, (_, k) => { const type = /queue/.test(src) ? NodeType.QUEUE : NodeType.DELAY; let from = 0; return whyAfter(src, k + 1, d => { setup(d); from = [...d.connections.values()].filter(c => c.type === ConnectionType.RESOURCE).findIndex(c => d.nodes.get(c.sourceId).type === type); }).slice(from).join(' | '); });
  const of = (type, o) => d => { for (const x of d.nodes.values()) if (x.type === type) Object.assign(x, o); }, once = d => { [...d.nodes.values()][0].activation = ActivationMode.STARTING; };
  const D = o => d => { once(d); of(NodeType.DELAY, o)(d); }, Q = o => d => { once(d); of(NodeType.QUEUE, o)(d); };
  eq(steps('source S\ndelay W\npool B\nS -> W : 5\nW -> B : 1', 5, D({ delay: 3 })).join(' / '), 'Stock 0 / Not due; next in 2 steps / Not due; next in 1 step / Sent 5/5 / Stock 0');
  eq(steps('source S\ndelay W\npool B cap=2\nS -> W : 5\nW -> B : 1', 3, D({ delay: 1 })).slice(1).join(' / '), 'Sent 2/5; Room 2/5 / Room 0/3');
  // The rates of a delay divide what is due.
  eq(steps('source S\ndelay W\npool A\npool B\npool C\nS -> W : 1\nW -> A : 3\nW -> B : 1\nW -> C : 0', 2, D({ delay: 1 }))[1], 'Sent 1/1 | Share 0/1; Rate 1/4 | Rate 0');
  // Two batches due at once are asked for together, and the rates stay those of the model.
  const both = (t, delay = 1) => steps(`source S\nsource Z\ndelay W\npool A${t}\npool B\nS -> W : 1\nZ -> W : 1\nW -> A : 1\nW -> B : 3`, 6, of(NodeType.DELAY, { delay }));
  eq(both('')[2], 'Share 0/2; Rate 1/4 | Sent 2/2');
  eq(both('').filter(t => /Rate/.test(t) && !/Rate 1\/4/.test(t)).join(), '', 'no other rate, ever');
  eq(steps('source S\nsource Z\ndelay W\npool A cap=3\nS -> W : 2\nZ -> W : 3\nW -> A : 1', 3, of(NodeType.DELAY, { delay: 1 })).join(' / '), 'Stock 0 / Sent 3/5; Room 3/5 / Room 0/7', 'what was held is asked for again');
  eq(steps('source S\ndelay W\npool B\nS -> W : 1\nW -> B : 1', 4, of(NodeType.DELAY, { delay: 3 }))[2], 'Not due; next in 1 step', 'the oldest of two on the way');
  eq(steps('source S\ndelay W\npool A\npool B\nS -> W : 1\nW -> A : 0\nW -> B : 0', 2, D({ delay: 1 }))[1], 'Sent 1/1 | Share 0/1', 'no rate at all: evenly, in turn');
  // Two delays, or two wires, and one store.
  eq(whyAfter('source S\ndelay V\ndelay W\npool B cap=4\nS -> V : 4\nS -> W : 4\nV -> B : 1\nW -> B : 1', 2, D({ delay: 1 })).slice(2).join(' | '), 'Sent 2/4; Shared room 2/4 | Sent 2/4; Shared room 2/4');
  eq(whyAfter('source S\ndelay V\ndelay W\npool B = 4 cap=4\nS -> V : 4\nS -> W : 4\nV -> B : 1\nW -> B : 1', 2, D({ delay: 1 })).slice(2).join(' | '), 'Room 0/4 | Room 0/4', 'nobody got any');
  eq(steps('source S\ndelay W\npool B cap=2\nS -> W : 4\nW -> B : 1\nW -> B : 1', 2, D({ delay: 1 }))[1], 'Sent 2/2 | Shared room 0/2');
  eq(steps('source S\nqueue Q\npool B\nS -> Q : 2\nQ -> B : 1', 6, Q({ processTime: 2 })).join(' / '), 'Stock 0 / Not due; next in 2 steps / Not due; next in 1 step / Sent 1 / Not due; next in 1 step / Sent 1');
  eq(steps('source S\nqueue Q\npool B = 3 cap=3\nS -> Q : 3\nQ -> B : 1', 3, Q({ processTime: 1, servers: 2 })).at(-1), 'Room 0/2');
  eq(steps('source S\nqueue Q\npool B cap=1\nS -> Q : 3\nQ -> B : 1', 3, Q({ processTime: 1, servers: 3 })).at(-1), 'Sent 1/3; Room 1/3');
  eq(steps('source S\nqueue Q\npool A\npool B\nS -> Q : 2\nQ -> A : 1\nQ -> B : 1', 4, Q({ processTime: 1 })).slice(2).join(' / '), 'Sent 1 | Not its turn / Not its turn | Sent 1');
  eq(steps('source S\nqueue Q\npool A cap=1\nS -> Q : 2\nQ -> A : 1\nQ -> A : 1', 3, Q({ processTime: 1, servers: 2 })).at(-1), 'Sent 1/2; Room 1/2 | Shared room 0/1');
  eq(steps('source S\nqueue Q\npool A = 1 cap=1.5\nS -> Q : 2\nQ -> A : 1', 3, Q({ processTime: 1 })).at(-1), 'Room 0.5/1');
  eq(steps('source S\nqueue Q\npool A = 1 cap=1\npool B\nS -> Q : 2\nQ -> A : 1\nQ -> B : 1', 3, Q({ processTime: 1 })).at(-1), 'Room 0 | Sent 1');
});

test('why a deal fell through: both wires say the same, or point to the other side', () => {
  // Shop pays 3 to Smith, Smith pays 2 back.
  const deal = (shop, smith, want, setup = () => {}, steps = 1) => eq(whyAfter(`pool Shop${shop}\npool Smith${smith}\ntrader T\nShop -> T : 3\nT -> Smith : 2`, steps, setup).join(' | '), want);
  const wire = (d, i) => [...d.connections.values()][i], T = d => [...d.nodes.values()].find(n => n.type === NodeType.TRADER), both = t => `${t} | ${t}`;
  deal(' = 9', ' = 9', 'Sent 3/3 | Sent 2/2');
  deal(' = 1', ' = 9', both('No deal; Shop 1/3'));
  deal(' = 9', ' = 1', both('No deal; Smith 1/2'));
  // Room counts what it gives away in the same deal.
  deal(' = 9', ' = 4 cap=4', both('No deal; Smith room 2/3'));
  deal(' = 9', ' = 4 cap=4', both('No deal; Smith full'), d => { wire(d, 1).rate = 0; });
  deal(' = 9', ' = 9', 'Not due 2/5 | Other side; Not due 2/5', d => { wire(d, 0).interval = 5; }, 2);
  deal(' = 9', ' = 9', 'Other side; Chance missed 0% | Chance missed 0%', d => { wire(d, 1).chance = 0; });
  deal(' = 9', ' = 9', 'Other side; Condition off; Smith 9, needs > 20 | Condition off; Smith 9, needs > 20', d => { Object.assign(wire(d, 1), { condEnabled: true, condOperator: '>', condValue: 20 }); });
  deal(' = 9', ' = 9', 'Sent 3/3 | Rate 0', d => { wire(d, 1).rate = 0; });
  deal(' = 9', ' = 9', 'Rate 0 | Rate 0', d => { wire(d, 0).rate = wire(d, 1).rate = 0; });
  deal(' = 9', ' = 9', both('Waits for a trigger'), d => { T(d).activation = ActivationMode.PASSIVE; });
  deal(' = 9', ' = 9', both('T is off; Smith 9, needs >= 20'), d => { const c = d.addConnection(new MConnection([...d.nodes.values()][1].id, T(d).id)); c.type = ConnectionType.STATE; c.activator = true; c.actOperator = '>='; c.actValue = 20; });
  deal(' = 9', ' = 9', both('No deal; Shop Ore 0/3'), d => { d.resourceTypes = [{ name: 'Ore', color: '#ff0000' }]; wire(d, 0).colorFilter = '#ff0000'; });
  eq(whyAfter('pool A = 9\ntrader T\nA -> T : 1')[0], 'No wire to pair with');
  eq(whyAfter('pool A = 9\ntrader T\nA -> T : 1\nT -> A : 1').join(' | '), both('Same node on both sides'));
  eq(whyAfter('pool A = 9\nregister R = "1"\ntrader T\nA -> T : 1\nT -> R : 0').join(' | '), both('No deal; R no input'));
  eq(whyAfter('pool A = 9\ndelay W = 5\ntrader T\nA -> T : 1\nT -> W : 1').join(' | '), both('No deal; W no output'));
  for (const n of ['queue Q', 'drain Q', 'register Q = "1"']) eq(whyAfter(`pool A = 9\n${n}\ntrader T\nA -> T : 0\nT -> Q : 1`).join(' | '), both('No deal; Q no output'));
  eq(whyAfter('drain D\npool B\nD -> B : 1')[0], 'Sends nothing');
  eq(whyAfter('drain D\npool B\nD -> B : 1', 1, d => { [...d.nodes.values()][0].activation = ActivationMode.INTERACTIVE; })[0], 'Sends nothing', 'a click changes nothing about that');
  // Words of one step do not stand in the next, nor those of a click in between.
  deal(' = 9', ' = 9', both('T not due 2/2'), d => { d.timeMode = 'async'; T(d).fireEvery = 2; }, 2);
  const d = new Diagram(); d.loadJSON(dslParse('pool Shop = 9\npool Smith = 9\ntrader T\nShop -> T : 3\nT -> Smith : 2')); T(d).activation = ActivationMode.INTERACTIVE;
  const e = new SimEngine(d); e.why = new Map(); e.reset(); e.fireInteractive(T(d).id); e.doStep(); eq(flowReadout(e.why.get(wire(d, 0).id), d).join(), 'Waits for a click');
  // The paying wire is asked first, and when it is closed the other rolls no dice.
  const asked = [], fires = e._connFires; e._connFires = function (c, n) { asked.push(c.id); return fires.call(this, c, n); }; T(d).activation = ActivationMode.AUTOMATIC; d.nodes.get(wire(d, 0).sourceId).activation = ActivationMode.PASSIVE;
  e.doStep(); eq(asked.join(), [wire(d, 0).id, wire(d, 1).id].join()); asked.length = 0; wire(d, 0).chance = 0; e.doStep(); eq(asked.join(), wire(d, 0).id);
  // One seller, two buyers, enough for one: the other was too late, not too poor.
  eq(whyAfter('pool Shop = 3\npool A = 9\npool B = 9\ntrader T\ntrader U\nShop -> T : 3\nT -> A : 1\nShop -> U : 3\nU -> B : 1').join(' | '), 'Sent 3/3 | Sent 1/1 | No deal; Shop 0/3; taken earlier this step | No deal; Shop 0/3; taken earlier this step', 'what it got back comes at the end of the step');
});

test('why the player left a node alone: what each of its rules read', () => {
  const one = (rules, want, steps = 1, set = () => {}) => eq(whyAfter('pool A = 9\npool B = 2\nA -> B : 1', steps, d => { const [a, b] = d.nodes.values(); a.activation = ActivationMode.INTERACTIVE; d.params = { gold: 3 }; d.aiPlayer = { enabled: true, rules: rules.map(r => ({ nodeId: a.id, ...(r.mode === 'goal' ? { goalId: b.id } : {}), ...r })) }; set(d); })[0], want);
  one([], 'Waits for a click');
  one([{ mode: 'interval', every: 3 }], 'Sent 1/1');
  one([{ mode: 'interval', every: 3 }], 'Player waits; not due 2/3', 2);
  one([{ mode: 'interval', every: 3 }], 'Waits for a click', 2, d => { d.aiPlayer.enabled = false; });
  one([{ mode: 'condition', condVar: 'gold', condOp: '>=', condValue: 5 }], 'Player waits; gold 3, needs >= 5');
  one([{ mode: 'goal', target: 2, chance: 80 }], 'Player waits; goal reached');
  one([{ mode: 'goal', target: 4, chance: 0 }], 'Player waits; chance missed 0%');
  one([{ mode: 'goal', target: 0, chance: 50 }], 'Player waits; goal not set');
  one([{ mode: 'condition', condOp: '>=', condValue: 5 }], 'Player waits; variable not set');
  one([{ mode: 'condition', condVar: 'nope', condValue: '5' }], 'Player waits; nope 0, needs >= 5');
  one([{ mode: 'interval', every: 3 }, { mode: 'condition', condVar: 'gold', condOp: '<', condValue: 1 }], 'Player waits; not due 2/3; gold 3, needs < 1', 2);
  one([{ mode: 'interval', every: 1 }], 'A is off; B 2, needs >= 5', 1, d => { const [a, b] = d.nodes.values(), c = d.addConnection(new MConnection(b.id, a.id)); c.type = ConnectionType.STATE; c.activator = true; c.actOperator = '>='; c.actValue = 5; });
});

test('recording a gate rolls no dice of its own', () => {
  for (const mode of ['deterministic', 'probabilistic', 'priority', 'least', 'bag', 'all']) {
    const run = why => { const d = new Diagram(); d.loadJSON(dslParse('source S\ngate G\npool A cap=9\npool B\npool C\nS -> G : 1d6\nG -> A\nG -> B\nG -> C')); [...d.nodes.values()][1].gateMode = mode; for (const c of [...d.connections.values()].slice(1)) c.weightFormula = 'randomInt(0, 4)'; d.seed = 'dice'; const e = new SimEngine(d); if (why) e.why = new Map(); e.reset(); for (let i = 0; i < 40; i++) e.doStep(); return JSON.stringify([...d.nodes.values()].map(n => n.resources)) + e._rng; };
    eq(run(true), run(false), mode);
  }
});

test('why a wire got less: shared stock, shared room, pulls and all-or-nothing', () => {
  eq(whyAfter('pool A = 4\npool B\npool C\nA -> B : 3\nA -> C : 3').join(' | '), 'Sent 2/3; Shared stock 2/3 | Sent 2/3; Shared stock 2/3');
  eq(whyAfter('pool A = 9\npool B = 9\npool C cap=3\nA -> C : 3\nB -> C : 3').join(' | '), 'Sent 2/3; Shared room 2/3 | Sent 1/3; Shared room 1/3');
  const pull = (...labels) => d => { for (const n of d.nodes.values()) if (labels.includes(n.label)) { n.flowMode = 'pull'; n.pullPolicy = 'any'; } };
  const all = (...labels) => d => { pull(...labels)(d); for (const n of d.nodes.values()) if (labels.includes(n.label)) n.pullPolicy = 'all'; };
  eq(whyAfter('pool A = 2\npool B\nA -> B : 3', 1, pull('B'))[0], 'Sent 2/3; Stock 2/3');
  eq(whyAfter('pool A\npool B\nA -> B : 3', 1, pull('B'))[0], 'Stock 0/3');
  eq(whyAfter('pool A = 9\npool B = 4 cap=4\nA -> B : 3', 1, pull('B'))[0], 'Room 0/3');
  eq(whyAfter('pool A = 4\npool B\npool C\nA -> B : 3\nA -> C : 3', 1, pull('B', 'C')).join(' | '), 'Sent 2/3; Shared stock 2/3 | Sent 2/3; Shared stock 2/3');
  eq(whyAfter('pool A = 9\npool C = 1\npool B\nA -> B : 3\nC -> B : 3', 1, all('B')).join(' | '), 'All or nothing; C 1/3 | Stock 1/3');
  // Shared means somebody else was given some.
  const mixed = d => { all('Y')(d); pull('X')(d); [...d.nodes.values()].find(n => n.label === 'X').pullPolicy = 'any'; };
  eq(whyAfter('pool A = 5\npool X\npool Y\nA -> X : 6\nA -> Y : 4', 1, mixed).join(' | '), 'Sent 5/6; Stock 5/6 | All or nothing; A · rejected share 2/4');
  eq(whyAfter('pool A = 3\npool X\npool Y\nA -> X : 3\nA -> Y : 3', 1, all('X', 'Y')).join(' | '), 'All or nothing; A · rejected share 2/3 | All or nothing; A · rejected share 1/3');
  eq(whyAfter('pool A = 3\npool B\npool M = 5\ntrader T\nA -> B : 3\nA -> T : 3\nT -> M : 1')[0], 'Stock 0/3; taken earlier this step', 'a trade is not a pull');
  eq(whyAfter('pool A = 9\npool C = 9\npool B cap=5\nA -> B : 3\nC -> B : 3', 1, all('B')).join(' | '), 'Room 5/6 | Room 5/6');
  // Two all-or-nothing pulls on one stock that serves only one of them: the other backs out whole.
  const two = whyAfter('pool A = 3\npool X = 9\npool B\npool C\nA -> B : 3\nX -> B : 1\nA -> C : 3', 1, all('B', 'C'));
  assert(two.some(t => /^All or nothing/.test(t)) && !two.some(t => /unknown|undefined|NaN/.test(t)), two.join(' | '));
  // A pull goes first and leaves the push short.
  eq(whyAfter('pool A = 3\npool B\npool C\nA -> B : 3\nA -> C : 3', 1, pull('B')).join(' | '), 'Sent 3/3 | Stock 0/3; taken earlier this step');
});

test('recording why changes no run, and accounts for every plain wire at every step', () => {
  const names = Object.getOwnPropertyNames(API.demos).filter(n => n.startsWith('_demo')), seen = new Set();
  for (const name of [...names, null]) for (const seed of ['one', 'two', 'three']) {
    const make = () => { const d = name ? buildDemo(name) : new Diagram(); if (!name) d.loadJSON(kitchenSink().toJSON()); d.seed = seed; const e = new SimEngine(d); return e; };
    const plain = make(), traced = make(); traced.why = new Map();
    plain.reset(); traced.reset();
    let moved = []; traced.onStep = (_, f, t) => { moved = t; };
    for (let step = 1; step <= 60; step++) {
      plain.doStep(); traced.doStep();
      const vals = e => JSON.stringify([...e.diagram.nodes.values()].map(n => [n.resources, n.chartValue, n.colorMap])) + e._rng;
      assert(vals(plain) === vals(traced), `${name}, step ${step}: same with and without`);
      // The canvas asks these on every draw. Asking must not rewrite the record.
      const kept = new Map(traced.why), record = JSON.stringify([...kept]);
      for (const n of traced.diagram.nodes.values()) { traced._nodeEnabled(n, true); traced._nodeEnabled(n); }
      assert(JSON.stringify([...traced.why]) === record, `${name}, step ${step}: looking changes nothing`);
      for (const c of traced.diagram.connections.values()) {
        if (c.type !== ConnectionType.RESOURCE) continue;
        const w = kept.get(c.id), sent = moved.filter(t => t.connId === c.id).reduce((t, m) => t + m.amount, 0), at = `${name}, step ${step}, ${c.id}: ${JSON.stringify(w)}`;
        assert(w && w.sent === sent, `what moved: ${at}`);
        const s = traced.diagram.nodes.get(c.sourceId), t = traced.diagram.nodes.get(c.targetId);
        const text = flowReadout(w, traced.diagram).join('; ');
        assert(text && !/undefined|NaN|null|unknown/.test(text), `words: ${text} ${at}`);
        assert(w.why !== 'untraced', `these are always explained: ${at}`);
        assert((w.why === 'sent') === (sent > 0 && !(sent < w.need)), `sent only when all of it went: ${at}`);
        if (w.why !== 'sent' && sent) assert(sent < w.need && w.has !== undefined, `a part has a limit: ${at}`);
        seen.add(w.why);
      }
    }
  }
  assert(['input', 'next'].every(k => seen.has(k)) && seen.size >= 10, `the demos meet many of them: ${[...seen]}`);
});

const runOut = it => { let r; do r = it.next(); while (!r.done); return r.value; };

test('knobsOf offers a chance only where it is asked for: not on a click or a trigger', () => {
  const keys = (src, who, mode, set = () => {}) => { const d = new Diagram(); d.loadJSON(dslParse(src)); const n = [...d.nodes.values()].find(n => n.label === who); n.activation = mode; set(n, [...d.connections.values()][0]); return knobsOf(d, [...d.connections.keys()][0]).map(k => k.key).join(); };
  const push = 'source A\npool B\nA -> B : 3', deal = 'pool A\npool B\ntrader T\nA -> T : 1\nT -> B : 1', pull = n => { n.flowMode = 'pull'; };
  for (const [mode, chance] of [['automatic', ',chance,interval'], ['starting', ',chance,interval'], ['interactive', ''], ['passive', '']]) {
    eq(keys(push, 'A', mode), 'rate' + chance, `pushed, ${mode}`); eq(keys(push, 'B', mode, pull), 'rate' + chance, `pulled, ${mode}`); eq(keys(deal, 'T', mode), 'rate' + chance, `traded, ${mode}`);
  }
  eq(keys(push, 'B', 'interactive'), 'rate,chance,interval', 'the other end does not matter'); eq(keys(push, 'A', 'interactive', (n, c) => { c.rateMode = 'dice'; }), '', 'then nothing is left to turn');
});

test('knobsOf offers what a wire or node can be turned to, within a range', () => {
  const d = new Diagram();
  d.loadJSON(dslParse('source In\npool A = 4\npool B = 30 cap=40\ngate G\ndrain Out\nregister R = "1"\nIn -> A : 3\nA -> B : 1d6\nB -> G : 12\nG -> Out'));
  const id = l => [...d.nodes.values()].find(n => n.label === l).id, [w1, w2, w3, w4] = [...d.connections.values()];
  const say = x => knobsOf(d, x).map(k => `${k.label} ${k.value} of ${k.max}`).join(', ');
  eq([w1.id, w2.id, w3.id, w4.id].map(say).join(' | '), 'Rate 3 of 10, Chance % 100 of 100, Interval 1 of 20 | Chance % 100 of 100, Interval 1 of 20 | Rate 12 of 24, Chance % 100 of 100, Interval 1 of 20 | Weight 1 of 10');
  eq([id('A'), id('B'), id('In'), id('Out'), id('R'), 'gone'].map(say).join(' | '), 'Start 4 of 20 | Start 30 of 40, Capacity 40 of 80 |  |  |  | ');
  w4.weightFormula = 'step'; eq(say(w4.id), '', 'a formula is not a knob');
  // Mid-run it is the starting amount that turns, not the count on the canvas.
  const e = new SimEngine(d); e.reset(); e.doStep(); d.nodes.get(id('A')).resources = 17; eq(say(id('A')), 'Start 4 of 20');
});

test('interval spaces arrivals and delay shifts their release without editing the diagram', () => {
  const d = new Diagram();
  d.loadJSON(dslParse('source S\ndelay W\npool Out\nS -> W : 2\nW -> Out : 1'));
  const [, wait, out] = [...d.nodes.values()], [feed, release] = [...d.connections.values()];
  const interval = knobsOf(d, feed.id).find(x => x.key === 'interval');
  const delay = knobsOf(d, wait.id).find(x => x.key === 'delay');
  eq([interval.min, delay.min].join(), '1,1');
  assert(!knobsOf(d, release.id).some(x => x.key === 'interval'));
  const base = d.toJSON();
  const trace = runOut(traceRun(base, interval, 2.8, 8, feed.id, [{ ...delay, value: 3 }]));
  eq(trace.moved.slice(1).join(), '2,0,0,2,0,0,2,0');
  eq(trace.values.get(out.id).join(), '0,0,0,0,2,2,2,4,4');
  eq(JSON.stringify(d.toJSON()), JSON.stringify(base));
  turnKnob(d, interval, 0); turnKnob(d, delay, 0);
  eq([feed.interval,wait.delay].join(), '1,1');
});

test('changing interval mid-run respects the global beat, including in replay', () => {
  const { d, e } = setup(), src = node(d, NodeType.SOURCE), pool = node(d, NodeType.POOL);
  const wire = conn(d, src, pool); wire.rate = 2;
  e.reset(); e.doStep(); e.doStep();
  eq(e.move(wire.id, 'interval', 2.8).value, 3);
  e.doStep(); eq(pool.resources, 4);
  e.doStep(); eq(pool.resources, 6);
  eq(e.valueAt(wire, 'interval', 2), 1);
  eq(e.valueAt(wire, 'interval', 3), 3);
  eq(e.move(wire.id, 'interval', 0).value, 1);
  e.doStep(); eq(pool.resources, 8);
  eq(wire.interval, 1);
  eq(sameRun(e, runOut(playLog(d.toJSON(), e.runLog()))), null);
});

test('knobValues spans the range in about twenty values, its own among them', () => {
  const say = (key, value, max) => knobValues({ key, value, max }).join();
  eq(say('rate', 3, 10), '0,1,2,3,4,5,6,7,8,9,10');
  eq(say('start', 33, 66), '0,4,8,12,16,20,24,28,32,33,36,40,44,48,52,56,60,64,66', 'whole units, the ends and its own value');
  eq(say('rate', 0.25, 10).slice(0, 20), '0,0.25,0.5,1,1.5,2,2', 'fractions where the rate has one');
  eq(say('start', 0, 0), '0');
  for (const max of [1, 19, 20, 21, 100, 399, 12345, 0.7]) { const v = knobValues({ key: 'rate', value: max / 2, max }); assert(v.length <= 22 && v[0] === 0 && v.at(-1) === max && v.includes(max / 2) && v.every((x, i) => !i || x > v[i - 1]), `${max}: ${v}`); }
});

test('knobsOf: what a converter consumes, what it holds and how long a queue takes', () => {
  const d = new Diagram(); d.loadJSON(dslParse('pool A = 9\nconverter C\nqueue Q\npool B\nA -> C : 1\nC -> Q : 1\nQ -> B'));
  const [, C, Q] = [...d.nodes.values()], say = n => knobsOf(d, n.id).map(k => `${k.key} ${k.value} ${k.min}-${k.max}`).join();
  C.inputAmount = 12; Q.processTime = 3;
  eq(`${say(C)} | ${say(Q)}`, 'start 0 0-20,inputAmount 12 1-24 | start 0 0-20,processTime 3 1-20,servers 1 1-20,maxLine 0 0-20,patience 0 0-20'); C.capacity = 15; eq(say(C), 'start 0 0-15,capacity 15 0-30,inputAmount 12 1-24');
  C.inputRecipe = [{ color: '#fff', amount: 1 }]; Q.processFormula = 'step'; eq(`${say(C)} | ${say(Q)}`, 'start 0 0-15,capacity 15 0-30 | start 0 0-20,servers 1 1-20,maxLine 0 0-20,patience 0 0-20', 'a recipe and a formula are not a number to turn');
  turnKnob(d, { id: C.id, key: 'capacity' }, 0); turnKnob(d, { id: C.id, key: 'inputAmount' }, 0); turnKnob(d, { id: Q.id, key: 'processTime' }, 4.4); eq([C.capacity, C.inputAmount, Q.processTime].join(), '0,1,4', 'as their panel allows');
  eq(knobValues({ key: 'processTime', value: 3, min: 1, max: 20 }).slice(0, 3).join(), '1,2,3', 'the range starts where the setting does');
});

test('queue server previews change parallel service independently of process time, without editing the model', () => {
  const { d } = setup(), source = node(d, NodeType.SOURCE), q = node(d, NodeType.QUEUE), sink = node(d, NodeType.POOL);
  conn(d, source, q).rate = 3;
  conn(d, q, sink).rate = 1;
  q.processTime = 3;
  const base = d.toJSON(), servers = knobsOf(d, q.id).find(k => k.key === 'servers');
  const delivered = (n, also = []) => runOut(traceRun(base, servers, n, 30, null, also)).values.get(sink.id).at(-1);
  const single = delivered(1);
  assert(single > 0);
  eq(delivered(3), 3 * single);
  assert(delivered(3, [{ id:q.id, key:'processTime', value:6 }]) < delivered(3));
  eq(delivered(0), single);
  eq(delivered(2.6), delivered(3));
  eq(JSON.stringify(d.toJSON()), JSON.stringify(base));
  q.processFormula = '3';
  const formula = d.toJSON();
  eq(runOut(traceRun(formula, servers, 3, 30)).values.get(sink.id).at(-1), 3 * single);
});

test('Max line and Patience preview independently and zero removes either limit', () => {
  const { d } = setup(), src = node(d, NodeType.SOURCE), q = node(d, NodeType.QUEUE), sink = node(d, NodeType.POOL);
  conn(d, src, q).rate = 3;
  conn(d, q, sink).rate = 1;
  q.processTime = 6;
  const held = (base, also=[]) => runOut(traceRun(base, null, 0, 12, null, also)).values.get(q.id);
  const base = d.toJSON(), unbounded = held(base);
  for (const key of ['maxLine','patience']) {
    const limit = { id:q.id, key, value:2 };
    const limited = held(base, [limit]);
    assert(limited.at(-1) < unbounded.at(-1));
    eq(q[key], 0);
    turnKnob(d, limit, 2);
    eq(held(d.toJSON(), [{ ...limit, value:0 }]).join(), unbounded.join());
    eq(q[key], 2);
    turnKnob(d, limit, 0);
  }
  eq(JSON.stringify(d.toJSON()), JSON.stringify(base));
});

test('knobSamples: up to nine values over the range and its own', () => {
  const say = (key, value, max, min = 0) => knobSamples({ key, value, min, max }).join();
  eq([say('processTime', 3, 20, 1), say('start', 1, 1), say('chance', 100, 100), say('rate', 0.5, 1), say('capacity', 2.5, 20), say('start', 2.5, 2.5), say('start', 0, 0)].join(' | '),
    '1,3,6,8,11,13,15,18,20 | 0,1 | 0,13,25,38,50,63,75,88,100 | 0,0.125,0.25,0.375,0.5,0.625,0.75,0.875,1 | 0,2.5,3,5,8,10,13,15,18,20 | 0,1,2.5 | 0');
});

test('knobsOf: the range of a node setting ends on a whole unit, as it is turned', () => {
  const d = new Diagram(); d.loadJSON(dslParse('source S\npool P cap=12.25\nS -> P : 1'));
  const k = knobsOf(d, [...d.nodes.keys()][1]).find(x => x.key === 'capacity'); eq([k.value, k.max].join(), '12.25,24');
});

test('knobNear: five values around one, inside what the setting allows', () => {
  const say = (key, value, max, min = 0, at) => knobNear({ key, value, max, min }, at).join();
  eq([say('rate', 3, 10), say('processTime', 3, 20, 1), say('processTime', 1, 20, 1), say('chance', 100, 100), say('start', 9, 9), say('rate', 1000, 2000), say('rate', 0.5, 1), say('rate', 3, 10, 0, 40)].join(' | '),
    '1,2,3,4,5 | 1,2,3,4,5 | 1,2,3,4,5 | 80,85,90,95,100 | 5,6,7,8,9 | 800,900,1000,1100,1200 | 0.4,0.45,0.5,0.55,0.6 | 38,39,40,41,42');
  eq(say('start', 1, 1), '0,1', 'fewer where there are no more');
  eq(say('capacity', 2.5, 20), '1,2,2.5,4,5', 'whole units around a fraction from a file');
});

test('a fraction from a file is not rounded for turning something else', () => {
  const d = new Diagram(); d.loadJSON(dslParse('source S\npool P cap=2.5\npool Q = 5\npool Z\nS -> P : 0.5\nQ -> Z : 0.5')); const [, P, Q] = [...d.nodes.keys()], base = { ...d.toJSON(), seed: 'x' };
  const plain = runOut(traceRun(base, null, 0, 20)), tried = runOut(traceRun(base, { id: P, key: 'capacity' }, 2.5, 20, null, [{ id: Q, key: 'start', value: 6 }]));
  eq(plain.values.get(P).at(-1), 2); assert(samePath(plain, tried, P), 'Q has no link to it'); assert(!samePath(plain, tried, Q));
  turnKnob(d, { id: P, key: 'capacity' }, 2.5); eq(d.nodes.get(P).capacity, 2.5); turnKnob(d, { id: P, key: 'capacity' }, 3.4); eq(d.nodes.get(P).capacity, 3);
});

test('traceRun queue measurements: same stock, different losses, stable identities', () => {
  const {d}=setup(), src=node(d,NodeType.SOURCE), q=node(d,NodeType.QUEUE), out=node(d,NodeType.DRAIN);
  Object.assign(q,{label:'Desk',servers:1,processTime:5,maxLine:1,patience:0});
  const wire=conn(d,src,q);
  conn(d,q,out);
  const trace=(tried,listen=true)=>runOut(traceRun(d.toJSON(),tried?{id:q.id,key:'maxLine'}:null,0,5,wire.id,
    tried?[{id:q.id,key:'patience',value:1}]:[],null,listen));
  const a=trace(false), b=trace(true), plain=trace(true,false);
  eq(plain.losses,undefined);
  eq(b.dice.join(),plain.dice.join());
  eq(a.moved.join(),b.moved.join());
  eq(b.values.size,d.nodes.size);
  eq(a.values.get(q.id).join(),'0,1,2,2,2,2');
  eq(compareRuns(a,b,q.id).split,null);
  eq(compareRuns(a,b,q.id,'balked').split,3);
  eq(compareRuns(a,b,q.id,'reneged').split,3);
  eq(a.losses.get(q.id).balked.join(),'0,0,0,1,2,3');
  eq(b.losses.get(q.id).reneged.join(),'0,0,0,1,2,3');
  eq(a.losses.get(q.id).reneged.join(),'0,0,0,0,0,0');
  eq(b.losses.get(q.id).balked.join(),'0,0,0,0,0,0');
  for(const key of ['balked','reneged']){
    const reg=node(d,NodeType.REGISTER);
    reg.label='count_'+key; reg.formula='Desk_'+key;
    for(const trial of [false,true]){
      const r=trace(trial);
      eq(r.values.get(reg.id).join(),r.losses.get(q.id)[key].join());
    }
  }
  const idle=node(d,NodeType.QUEUE);
  idle.label=q.label;
  d.params.Desk_balked=99;
  const collision=trace(false);
  eq(collision.losses.get(idle.id).balked.join(),'0,0,0,0,0,0');
  eq(collision.losses.get(q.id).balked[5],3);
  const end=node(d,NodeType.POOL);
  conn(d,src,end);
  Object.assign(end,{endEnabled:true,endOperator:'>=',endValue:2});
  const short=trace(false);
  eq(short.last,2);
  eq(short.losses.get(q.id).balked[3],undefined);
});

test('traceRun with a second knob: where one setting stops mattering, and what brings it back', () => {
  const d = buildDemo('_demoFactory'), base = { ...d.toJSON(), seed: 'perf' }, id = l => [...d.nodes.values()].find(n => n.label === l).id, lab = id('Circuit Lab'), out = id('Shipping'), time = { id: id('Assembly Station'), key: 'processTime' };
  const row = (from, ...also) => [2, 3, 4, 5].map(v => runOut(traceRun(from, time, v, 80, null, also))), ends = runs => runs.map(t => t.values.get(out).at(-1)).join(), ways = runs => runs.filter((t, i) => !runs.slice(0, i).some(u => samePath(t, u, out))).length;
  const needs = value => ({ id: lab, key: 'inputAmount', value }), nine = row(base, needs(9)), ten = row(base, needs(10));
  eq(`${ends(nine)} ${ways(nine)} | ${ends(ten)} ${ways(ten)}`, '57,46,41,38 4 | 30,30,30,30 1');
  const m = new Diagram(); m.loadJSON(structuredClone(base)); turnKnob(m, { id: lab, key: 'inputAmount' }, 10); const room = row({ ...m.toJSON(), seed: 'perf' }, { id: lab, key: 'capacity', value: 10 });
  eq(`${ends(room)} ${ways(room)}`, '57,46,41,38 4');
  const holds = { id: lab, key: 'capacity', value: 10 }, all = row(base, needs(10), holds), turned = row(base, holds, needs(10));
  assert(all.every((t, i) => [...t.values.keys()].every(n => samePath(t, room[i], n) && samePath(t, turned[i], n))), 'three at once: as one of them in the model, in any order');
  // A setting nobody touched: how many of its values still make a run of their own while others are turned.
  const own = knobsOf(d, time.id).find(k => k.key === time.key), can = (...also) => ways(knobSamples(own).map(v => runOut(traceRun(base, null, 0, 80, null, [...also, { ...time, value: v }]))));
  eq([can(), can(needs(9)), can(needs(10)), can(needs(10), holds)].join(), '9,9,1,9', 'it loses its effect and gets it back');
  const plain = runOut(traceRun(base, null, 0, 80)); assert(samePath(runOut(traceRun(base, time, 3, 80, null, [needs(3)])), plain, out), 'their own values change nothing');
  assert(!samePath(plain, runOut(traceRun(base, null, 0, 79)), out), 'a shorter run is another one');
});

test('settingsAt: the played settings closest to a spot, ties included', () => {
  const d = new Diagram(); d.loadJSON(dslParse('source A\npool X cap=12\nA -> X : 3')); const base = { ...d.toJSON(), seed: 's' }, wire = [...d.connections.values()][0], X = [...d.nodes.keys()][1];
  const lines = new Map([0, 1, 2, 3, 4, 6].map(v => [v, runOut(traceRun(base, { id: wire.id, key: 'rate' }, v, 10))]));
  const say = (step, at, near = 3) => { const r = settingsAt(lines, X, step, at, near); return `${r.values} read ${r.reads}`; };
  eq([say(2, 6), say(2, 7.2), say(2, 100)].join(' | '), '3 read 6 | 4 read 8 | 6 read 12', 'one step, one line each, and the nearest where none passes');
  eq([say(10, 12), say(10, 12, 6), say(0, 0, 0)].join(' | '), '3,2,4,6 read 12 | 6,4,3,2 read 12 | 0,1,2,3,4,6 read 0', 'all that tie, the closest to where it stands first');
  for (const v of settingsAt(lines, X, 10, 12, 3).values) eq(runOut(traceRun(base, { id: wire.id, key: 'rate' }, v, 10)).values.get(X)[10], 12, 'each one does lead there');
  eq([sameReading(0.1 + 0.2, 0.3), sameReading(1e6, 1e6 + 1e-4), sameReading(2.4, 2.4001), sameReading(0, 0)].join(), 'true,true,false,true', 'float noise is a tie');
  // A run that ended has no reading later, and neither does a value that is not a number.
  const t = (...v) => ({ last: v.length - 1, values: new Map([['x', v]]) }), some = new Map([[1, t(0, 5)], [2, t(0, 1, 9)], [3, t(0, NaN, Infinity)]]);
  eq(JSON.stringify([settingsAt(some, 'x', 2, 5, 1), settingsAt(some, 'x', 1, 5, 1), settingsAt(some, 'x', 3, 5, 1)]), '[{"reads":9,"values":[2]},{"reads":5,"values":[1]},null]');
});

test('turnKnob sets one value, and a mixed start keeps its colors', () => {
  const d = new Diagram(); d.loadJSON(dslParse('pool A = 4\npool B\nA -> B : 3'));
  const A = [...d.nodes.values()][0], wire = [...d.connections.values()][0], start = { id: A.id, key: 'start' };
  turnKnob(d, { id: wire.id, key: 'rate' }, 5); turnKnob(d, { id: wire.id, key: 'chance' }, 250); eq([wire.rate, wire.chance].join(), '5,100', 'a chance stays a chance');
  turnKnob(d, { id: wire.id, key: 'rate' }, -2); eq(wire.rate, 0);
  A.colorMap = { '#111111': 3, '#222222': 1 }; A._initialColorMap = { ...A.colorMap };
  turnKnob(d, start, 10); eq(JSON.stringify([A.resources, A._initialResources, A._initialColorMap]), '[10,10,{"#111111":8,"#222222":2}]', 'up, in the same mix');
  turnKnob(d, start, 5); eq(JSON.stringify(A._initialColorMap), '{"#111111":4,"#222222":1}', 'and down, none of them first'); turnKnob(d, start, 2.6); eq(A.resources, 3, 'whole units');
  turnKnob(d, start, 0); eq(JSON.stringify([A.resources, A._initialColorMap]), '[0,{}]');
  turnKnob(d, start, 2); new SimEngine(d).reset(); eq(A.resources, 2, 'and a reset returns to it');
  // An empty source or converter starts in its own color, as its settings do.
  const own = (type, field) => { const n = d.addNode(new MNode(type, 0, 0)); if (type === NodeType.SOURCE) n.limited = true; n[field] = '#ff0000'; n.setCount(0); turnKnob(d, { id: n.id, key: 'start' }, 10); return JSON.stringify(n._initialColorMap); };
  eq(own(NodeType.SOURCE, 'resourceColor') + own(NodeType.CONVERTER, 'outputColor'), '{"#ff0000":10}{"#ff0000":10}');
});

test('traceRun is what Run gives, step by step, and leaves id counting alone', () => {
  for (const name of Object.getOwnPropertyNames(API.demos).filter(n => n.startsWith('_demo'))) {
    const d = buildDemo(name), seen = []; d.seed = 'knob'; const base = d.toJSON();
    const e = new SimEngine(d); e.reset(); e.run(); e.stop(); const note = () => seen.push(Object.fromEntries([...d.nodes.values()].map(n => [n.id, n.chartValue]))); note();
    while (e.step < 40 && !e.ended) { e.doStep(); note(); }
    const t = runOut(traceRun(base, null, 0, 40));
    eq(t.last, seen.length - 1, name);
    for (const [id, vals] of t.values) assert(vals.every((v, k) => Object.is(v, seen[k][id])), `${name}: ${id}`);
  }
  // Run rolls dice before its first step here: a variable drawn on play and a random register.
  for (const src of ['source A\npool X\nA -> X : (round(v))', 'source A\npool X\nregister R = "random()"\nA -> X : 1d6']) {
    const m = new Diagram(); m.loadJSON(dslParse(src)); m.seed = 'abc'; if (/round/.test(src)) m.customVars = [{ name: 'v', kind: 'interval', min: 1, max: 9, dist: 'uniform', update: 'play' }];
    const X = [...m.nodes.keys()][1], t = runOut(traceRun(m.toJSON(), null, 0, 10)), e = new SimEngine(m); e.reset(); e.run(); e.stop(); for (let i = 0; i < 10; i++) e.doStep();
    eq(t.values.get(X)[10], m.nodes.get(X).chartValue, src);
  }
  const d = new Diagram(); d.loadJSON(dslParse('source A\npool B\nA -> B : 1')); const at = d.toJSON()._idSeq; runOut(traceRun(d.toJSON(), null, 0, 5)); eq(d.toJSON()._idSeq, at);
});

test('runGap: which way one node reads differently, step by step, and where first and last', () => {
  const run = (...v) => ({ last: v.length - 1, values: new Map([['x', v]]), dice: v.map(() => 1) }), gap = (a, b) => { const g = runGap(run(...a), run(...b), 'x'); return g && `${g.signs.join()} ${g.first} ${g.last}`; };
  eq(gap([1, 2, 3], [1, 2, 3]), null); eq(gap([1, 2, 3, 3], [1, 4, 1, 3]), '0,1,-1,0 1 2', 'more, less, the same again');
  // What is no number is the same as itself, and neither more nor less than a number. Float noise is no difference.
  eq(gap([NaN, Infinity, -Infinity, 0], [NaN, Infinity, -Infinity, -0]), null); eq(gap([1, NaN, 1], [1, 2, Infinity]), '0,2,1 1 2'); eq(gap([0.1 + 0.2, 1e12], [0.3, 1e12 + 1e-3]), null); eq(gap([5000000003], [5000000006]), '1 0 0', 'whole numbers are exact at any size');
  // After one run ended there is nothing to compare: not a difference, and not the same either.
  eq(gap([1, 1, 5], [1, 1]), null); eq(gap([1, 2], [1, 3, 9, 9]), '0,1 1 1');
  // The chart's Splits at and a mark say the same.
  for (const [a, b] of [[[0.1 + 0.2, 1], [0.3, 1]], [[1, 2, 3], [1, 2, 4]], [[1, NaN], [1, NaN]], [[1, 5], [2, 5]]]) eq(compareRuns(run(...a), run(...b), 'x').split, runGap(run(...a), run(...b), 'x')?.first ?? null);
  // The factory with Lab Consumes 10: many nodes differ, some of them only on the way.
  const d = buildDemo('_demoFactory'); d.seed = 'perf';
  const base = { ...d.toJSON(), seed: 'perf' }, lab = [...d.nodes.values()].find(n => n.label === 'Circuit Lab').id, a = runOut(traceRun(base, null, 0, 80)), b = runOut(traceRun(base, { id: lab, key: 'inputAmount' }, 10, 80));
  const gaps = [...d.nodes.keys()].map(id => runGap(a, b, id)).filter(Boolean), now = gaps.filter(g => g.signs[80]), before = gaps.filter(g => !g.signs[80]);
  assert(now.length && before.length && gaps.length < d.nodes.size, 'all three kinds');
  for (const id of d.nodes.keys()) { const g = runGap(a, b, id), x = a.values.get(id), y = b.values.get(id); for (let s = 0; s <= 80; s++) eq(!!g?.signs[s], !readsSame(x[s], y[s])); }
});

test('compareRuns: where two runs part, when they agree again and when the dice part', () => {
  const go = (src, key, value, steps = 20, pick = d => [...d.connections.values()][0]) => {
    const d = new Diagram(); d.loadJSON(dslParse(src)); const base = { ...d.toJSON(), seed: 's' }, watch = [...d.nodes.values()].find(n => n.label === 'X').id;
    const a = runOut(traceRun(base, null, 0, steps)), b = runOut(traceRun(base, { id: pick(d).id, key }, value, steps)), r = compareRuns(a, b, watch);
    return [r.from, r.to, r.split, r.same, r.dice, a.last, b.last].map(String).join();
  };
  const first = d => [...d.nodes.values()][0];
  eq(go('source A\npool X\nA -> X : 3', 'rate', 4), '60,80,1,null,null,20,20', 'from the first step on, no dice in it');
  eq(go('source A\npool X\nA -> X : 3', 'rate', 3), '60,60,null,null,null,20,20', 'no change, no split');
  eq(go('source A\npool X cap=12\nA -> X : 3', 'rate', 6), '12,12,1,4,null,20,20', 'full either way in the end');
  eq(go('pool S = 5\npool X\nS -> X : 1', 'start', 9, 20, first), '5,9,6,null,null,20,20', 'a bigger start shows once the smaller runs out');
  eq(go('source A\npool X goal >= 12\nA -> X : 3', 'rate', 6), '12,12,1,null,null,4,2', 'they end at different steps, so they never agree again');
  const trace = v => ({ last: v.length - 1, values: new Map([['x', v]]), dice: v.map(() => 1) }), flat = n => Array(n).fill(5), meets = (n, tail) => compareRuns(trace(flat(n + 1)), trace([...Array(n + 1 - tail).fill(1), ...flat(tail)]), 'x').same;
  eq([meets(100, 1), meets(100, 9), meets(100, 10), meets(10, 1), meets(10, 2)].map(String).join(), 'null,null,91,null,9', 'meeting at the last moment is not agreeing again');
  for (const [a,b] of [[[0,1],[0,1,2]],[[0,1,2],[0,1]]]) {
    eq(compareRuns(trace(a),trace(b),'x').split,null,'the last shared step is not a split');
    assert(!samePath(trace(a),trace(b),'x'),'equal prefix does not mean equal histories');
  }
  eq(compareRuns(trace([0, 0]), trace([-0, 0]), 'x').split, null, 'zero is zero');
  // A changed chance uses the same rolls. A roll that disappears moves every later one.
  const luck = go('source A\npool X\nA -> X : 1d6', 'chance', 50).split(','); assert(Number(luck[2]) > 0); eq(luck[4], '1', 'the chance roll is an extra one from step 1');
  const paired = 'source A\npool X\nA -> X : 3', half = d => [...d.connections.values()][0];
  const d = new Diagram(); d.loadJSON(dslParse(paired)); half(d).chance = 50; const base = { ...d.toJSON(), seed: 's' }, k = { id: half(d).id, key: 'chance' }, X = [...d.nodes.keys()][1];
  const r = compareRuns(runOut(traceRun(base, null, 0, 30)), runOut(traceRun(base, k, 80, 30)), X); eq(r.dice, null, 'the same rolls against another chance'); assert(r.to > r.from && r.split > 0);
});

// ── What one wire moves, before and after ──
// The factory, 80 steps on one seed, seen from its labels. `edit` changes the second side's model.
const flowPair = (from, to, { knob = null, value = 0, edit = null } = {}) => {
  const d = buildDemo('_demoFactory'), base = { ...d.toJSON(), seed: 'perf' }, other = structuredClone(base), id = l => [...d.nodes.values()].find(n => n.label === l).id;
  const wire = [...d.connections.values()].find(c => c.sourceId === id(from) && c.targetId === id(to)).id;
  if (edit) edit(other, id, wire);
  const a = runOut(traceRun(base, null, 0, 80, wire)), b = runOut(traceRun(other, knob && { id: wire, key: knob }, value, 80, wire));
  return { a, b, id, wire, base, other, r: compareFlow(a, b) };
};

test('flowChanges ignores unshared steps and distinguishes a missing wire from a silent one', () => {
  const trace = (...values) => ({ last: values.length, moved: [null, ...values] });
  const a = trace(4,4,4,0,4,0), b = trace(4,0,0,0,0);
  eq(flowChanges(a,b).map(x => x.step + (x.differs ? ' split' : ' match')).join(), '2 split,4 match,5 split');
  eq(flowChanges(a,{ last: 6, moved:null }).length,0);
  eq(flowChanges(a,a).length,0);
});

test('compareFlow: 69 units either way, but not at the same steps', () => {
  const { a, b, r } = flowPair('Wire Drawer', 'Wire', { knob: 'rate', value: 2 });
  eq(JSON.stringify(r), '{"from":69,"to":69,"split":7}'); eq([a.moved[7], b.moved[7]].join(), '6,4');
  for (let k = 1; k < 7; k++) eq(a.moved[k], b.moved[k], `step ${k}`);
  eq(a.moved.length, 81, 'one entry for every step, the reset among them');
});

test('compareFlow: the same stock can hide a different flow', () => {
  const needs = n => flowPair('Wire Drawer', 'Wire', { edit: (m, id) => { m.nodes.find(x => x.id === id('Circuit Lab')).inputAmount = n; } }), x = needs(8), y = needs(9), stock = t => t.b.values.get(t.id('Wire Drawer'));
  eq(stock(x).length, 81); eq(stock(x).join(), stock(y).join(), 'every reading');
  eq(JSON.stringify(compareFlow(x.b, y.b)), '{"from":131,"to":146,"split":13}'); eq([x.b.moved[13], y.b.moved[13]].join(), '2,3');
});

test('compareFlow: the same flow can arrive somewhere else', () => {
  const edit = (m, id) => { m.connections.find(c => c.sourceId === id('QC Sorter') && c.targetId === id('Scrap Bin')).targetId = id('Shipping'); };
  const pass = flowPair('QC Sorter', 'Shipping', { edit }), scrap = flowPair('QC Sorter', 'Scrap Bin', { edit });
  eq(JSON.stringify([pass.r, scrap.r]), '[{"from":46,"to":46,"split":null},{"from":9,"to":9,"split":null}]', 'two wires, each with its own amounts');
  const end = m => m.nodes.find(n => n.id === scrap.id(m.connections.find(c => c.id === scrap.wire).targetId === scrap.id('Shipping') ? 'Shipping' : 'Scrap Bin')).label;
  eq([end(scrap.base), end(scrap.other)].join(), 'Scrap Bin,Shipping'); const ship = scrap.id('Shipping'); eq([scrap.a, scrap.b].map(t => t.values.get(ship)[80]).join(), '46,55');
});

test('a wire trace adds up every transfer, tells its wires apart and says what it did not measure', () => {
  const go = (src, steps, pick = 0, knob = null, value = 0) => { const d = new Diagram(); d.loadJSON(dslParse(src)); const c = [...d.connections.values()][pick]; return runOut(traceRun({ ...d.toJSON(), seed: 's' }, knob && { id: c.id, key: knob }, value, steps, c?.id ?? 'gone')); };
  // Two wires between the same nodes, and a tick that sends several colors along one wire.
  const twin = 'source A\npool X\nA -> X : 3\nA -> X : 1'; eq([0, 1].map(i => go(twin, 2, i).moved.join()).join(' | '), ',3,3 | ,1,1');
  const d = new Diagram(); d.loadJSON(dslParse('pool P\npool Q\nP -> Q : 6')); const [P] = d.nodes.values(), [w] = d.connections.values(); P.setCount(6); P.colorMap = { '#111111': 4, '#222222': 2 }; P._initialColorMap = { ...P.colorMap };
  let parts = 0; const e = new SimEngine(d); e.onStep = (s, _, t) => { parts += t.length; }; const base = d.toJSON(); e.reset(); e.doStep(); assert(parts > 1, 'more than one transfer'); const both = runOut(traceRun(base, null, 0, 2, w.id));
  eq(both.moved.join(), ',6,0', 'added up, and a step without any is a measured 0');
  // Nothing moves at a reset, a run that ended has no later step, and a wire that is not there has none at all.
  const short = go('source A\npool X goal >= 12\nA -> X : 3', 20), fast = go('source A\npool X goal >= 12\nA -> X : 3', 20, 0, 'rate', 6);
  eq([0, 2, 3, 4, 5].map(k => `${flowAt(short, k)}/${flowAt(fast, k)}`).join(' '), 'reset/reset 3/6 3/ended 3/ended ended/ended'); eq(JSON.stringify(compareFlow(short, fast)), '{"from":12,"to":12,"split":1}');
  const none = runOut(traceRun(base, null, 0, 2, 'gone')); eq([none.moved, flowAt(none, 1), JSON.stringify(compareFlow(both, none))].join(), ',absent,{"from":6,"to":null,"split":null}'); eq(JSON.stringify(compareFlow(both, both)), '{"from":6,"to":6,"split":null}');
  const same = { last: 2, moved: [null, 1, 1] }, longer = { last: 3, moved: [null, 1, 1, 5] }; eq(compareFlow(same, longer).split, null, 'a step only one run has is no measured difference');
});

test('measuring a wire changes nothing about the run', () => {
  for (const name of Object.getOwnPropertyNames(API.demos).filter(n => n.startsWith('_demo'))) {
    const d = buildDemo(name), base = { ...d.toJSON(), seed: 'knob' }, plain = runOut(traceRun(base, null, 0, 30)); assert(!plain.moved, 'only on request');
    const wires = [...d.connections.values()].filter(c => c.type === ConnectionType.RESOURCE);
    for (const c of [wires[0], wires.at(-1)].filter(Boolean)) { const t = runOut(traceRun(base, null, 0, 30, c.id)); eq(JSON.stringify([t.last, [...t.values], t.dice, t.ended]), JSON.stringify([plain.last, [...plain.values], plain.dice, plain.ended]), `${name}: readings and dice`); eq(t.moved.length, t.last + 1); }
  }
});

test('runsIn keeps the runs inside every mark, both bounds included', () => {
  const values = [1, 5, 5, 8, 10], ids = [0, 1, 2, 3, 4], other = [0, 9, 0, 9, 9];
  const mark = (lo, hi, o) => ({ ids, values, lo, hi, ...o }), pick = (...marks) => SimEngine.runsIn(marks, 5).join('');
  eq(pick(), '01234', 'no marks: every run');
  eq(pick(mark(5, 8)), '123', 'a value equal to either bound is in, ties and all');
  eq(pick(mark(-Infinity, 5)) + '|' + pick(mark(8, Infinity)), '012|34', 'an open end is a tail');
  const a = mark(5, Infinity), b = mark(9, 9, { values: other });
  eq([pick(a, b), pick(b, a), pick(a), pick(b)].join('|'), '134|134|1234|134', 'marks intersect in any order and come apart whole');
  eq(pick(mark(5, 8, { ids: [2, 3, 4] })), '23', 'only runs the mark was made over');
  eq(pick(mark(8, 5)), '', 'nothing lies between crossed bounds');
});

test('trialRows lists a set of runs with where each stopped and what was observed', () => {
  const d = new Diagram();
  d.loadJSON(dslParse('economy v1\nseed: reach\nsource Roll\npool Score goal >= 10\nRoll -> Score : 1d6'));
  const res = new SimEngine(d).runMonteCarlo(50, 10, { keepSeries: true });
  const [head, ...rows] = SimEngine.trialRows(res, [7, 3]);
  eq(head.join(), 'run,last step,ended by,step,value is,Score');
  eq(rows.length, 2 * res.nodes[0].bands.steps.length, 'a row per run and sampled step');
  eq([...new Set(rows.map(r => r[0]))].join(), '8,4', 'runs keep the numbers they have in the full export');
  for (const [run, last, by, step, is, score] of rows) {
    eq(last + by, res.endAt[run - 1] + 'Score', 'where it stopped and why');
    eq(is, step <= last ? 'observed' : 'held', `run ${run} at step ${step}`);
    if (step >= last) eq(score, res.nodes[0].samples[run - 1], 'from its end on, its final value');
  }
  assert(rows.some(r => r[4] === 'held') && rows.some(r => r[4] === 'observed'), 'both kinds are in there');
  // Never ended, and a batch too large for time samples: one row, at its last step.
  const flat = { ...res, endAt: res.endAt.map(() => null), endNodes: res.endAt.map(() => null), nodes: res.nodes.map(({ series, bands, ...n }) => n) };
  eq(JSON.stringify(SimEngine.trialRows(flat, [0]).slice(1)), JSON.stringify([[1, 10, '', 10, 'observed', res.nodes[0].samples[0]]]));
});

test('seekTarget finds the smallest change that meets a target', () => {
  // f gives a value's mean; the interval is +-w around it.
  const run = (o, f, w = 0) => {
    const it = seekTarget({ from: 0, to: 10, step: 0.1, current: 2, op: '<=', target: 5, ...o });
    let s = it.next(), n = 0;
    for (; !s.done; n++) { const m = f(s.value); s = it.next({ mean: m, lo: m - w, hi: m + w }); }
    return { ...s.value, n };
  };
  const falling = x => 20 - 2 * x;                         // at most 5 from 7.5 up
  const a = run({}, falling, 1);
  eq([a.just.value, a.clear.value, a.met, a.just.edges].join(), '7.5,8,false,1', 'the edge, and the edge with its interval clear');
  assert(a.n < 25, `few batches (${a.n})`);
  eq(run({ step: 1 }, falling, 1).just.value, 8, 'whole numbers only');
  eq(run({ current: 9 }, falling).just.value, 7.5, 'already met: how far it can move');
  assert(run({ current: 9 }, falling).met, 'and says so');
  const none = run({ target: -5 }, falling);
  eq([none.just, none.clear, none.closest.value].join(), ',,10', 'nothing gets there: the closest');
  eq(run({ target: 99 }, falling).just.value, 2, 'everything does: stay put');
  eq(run({ op: '>=', target: 15 }, falling).just.value, 2.5, 'at least');
  const dip = x => Math.abs(x - 5) * 4;                    // at most 5 between 3.75 and 6.25
  eq([run({}, dip).just.value, run({ current: 9 }, dip).just.value, run({}, dip).just.edges].join(), '3.8,6.2,2', 'the nearer side of two');
  eq(run({ from: 10, to: 0 }, falling).just.value, 7.5, 'a range given backwards');
  eq(run({}, falling, 99).clear, null, 'too noisy to be clear of it');
  eq(run({ from: 0, to: 0.02, step: 0.001, current: 0.013, target: 0.5 }, x => x * 100).just.value, 0.005, 'small ranges');
  eq(run({ current: 50 }, falling).now, null, 'a current value outside the range is not tried');
});

test('cli --find searches a param for a target', () => {
  const { spawnSync } = require('child_process');
  const path = require('path'), fs = require('fs'), os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'find-')), 'm.econ');
  fs.writeFileSync(f, 'param rate = 2\nsource In\npool Gold milestone >= 30\nIn -> Gold : (rate)\n');
  const cli = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, '--runs', '5', '--steps', '10', '--seed', 's', ...a], { encoding: 'utf8' });
  const ok = cli('--find', 'rate=1:9:1', '--target', 'Gold >= 50');
  assert(ok.status === 0 && /just meets it\s+5\s+50\s/.test(ok.stdout), ok.stdout + ok.stderr);
  assert(/just meets it\s+3\s+100\s/.test(cli('--find', 'rate=1:9:1', '--target', 'Gold >= 30 reached (%) >= 60').stdout), 'a milestone, whose name has >= in it');
  const no = cli('--find', 'rate=1:3', '--target', 'Gold >= 500');
  assert(no.status === 2 && /No value tried gets there/.test(no.stdout) && /closest\s+3\s/.test(no.stdout), no.stdout);
  eq(cli('--find', 'rate=1:9:1', '--target', 'Gold >= 50', '--csv').stdout.split('\n')[0], 'rate,mean,lo,hi', 'csv');
  assert(/Measures: Gold; /.test(cli('--find', 'rate=1:9', '--target', 'Silver >= 5').stderr), 'lists what can be a target');
  assert(/go together/.test(cli('--find', 'rate=1:9').stderr) && /unknown param/.test(cli('--find', 'x=1:9', '--target', 'Gold >= 5').stderr), 'usage errors');
});

test('unnamed resources are told apart by where they come from', () => {
  const { d, e } = setup();
  const truck = node(d, NodeType.SOURCE), shop = node(d, NodeType.POOL), sold = node(d, NodeType.DRAIN), forge = node(d, NodeType.CONVERTER), bars = node(d, NodeType.POOL);
  truck.label = 'Truck'; forge.label = 'Forge'; shop.setCount(6); forge.outputColor = '#123456';
  conn(d, truck, shop).rate = 2; conn(d, shop, sold).rate = 3; conn(d, forge, bars); conn(d, shop, forge).rate = 1;
  eq([DEFAULT_COLOR, truck.resourceColor.toUpperCase(), '#123456', '#abcdef'].map(c => d.resourceOrigin(c)).join('; '), 'Starting stock; From Truck; From Forge; Unnamed resource', 'origins');
  e.reset(); steps(e, 5);
  const labels = faucetSinkReport(d, e.ledger, 5).map(g => resourceLabel(g));
  assert(labels.length > 1 && new Set(labels).size === labels.length, `each its own name (${labels})`);
  const res = e.runMonteCarlo(3, 5, { seed: 'x' });
  eq(sweepFlows([res, res]).map(f => resourceLabel(f)).sort().join(), [...labels].sort().join(), 'the same names in batches and sweeps');
  d.resourceTypes = [{ name: 'Crates', color: truck.resourceColor }];
  assert(faucetSinkReport(d, e.ledger, 5).some(g => resourceLabel(g, true) === 'Crates'), 'a type name wins, without a code');
  const second = node(d, NodeType.SOURCE); second.label = 'Van';
  eq(d.resourceOrigin(truck.resourceColor), 'From Truck and 1 more', 'two makers');
});

test('sweepFlows lines up each resource across sweep values; a missing one is 0', () => {
  const r = (net, n) => ({ flows: net.map(([color, name, xs]) => ({ color, name, samples: xs })), runs: n });
  const out = sweepFlows([r([['#a', 'Gold', [1, 1, 1]]], 3), r([['#a', 'Gold', [2, 3, 4]], ['#b', 'Gems', [1, 1, 1]]], 3)]);
  eq(out.map(f => f.name).join(','), 'Gold,Gems', 'union, first seen first');
  eq(out[1].cells[0].mean, 0, 'a resource missing at a value counts as 0');
  eq(out[1].cells[0].samples.length, 3, 'one zero per run');
  eq(out[0].cells[1].mean, 3, 'mean');
  eq(pairedDiff(out[0].cells[0].samples, out[0].cells[1].samples).mean, 2, 'pairs run by run');
});

test('balancePoints: where a net per step crosses 0 across sweep values', () => {
  const c = ms => ms.map(mean => ({ mean }));
  eq(JSON.stringify(balancePoints([1, 2, 3], c([-1, 1, 3]))), '[1.5]', 'linear between the two values');
  eq(JSON.stringify(balancePoints([0, 10], c([2, -6]))), '[2.5]', 'falling');
  eq(JSON.stringify(balancePoints([1, 2, 3], c([-1, 0, 1]))), '[2]', 'exactly 0 at a value counts once');
  eq(JSON.stringify(balancePoints([1, 2, 3, 4], c([-1, 1, 1, -1]))), '[1.5,3.5]', 'every crossing');
  eq(JSON.stringify(balancePoints([1, 2], c([1, 2]))), '[]', 'never crosses');
});

test('balanceText: the crossing with a 95% range, or which side of 0 it stays', () => {
  const c = ms => ms.map(mean => ({ mean, lo: mean, hi: mean }));
  eq(balanceText('rate', [1, 4], c([-1, 2])), 'rate ≈ 2 (95% range 2..2)', 'no noise, no width');
  eq(balanceText('rate', [4, 1], c([2, -1])), 'rate ≈ 2 (95% range 2..2)', 'a falling sweep');
  eq(balanceText('rate', [1, 2, 3], c([-1, 0, 1])), 'rate = 2 (95% range 2..2)', 'at a swept value');
  eq(balanceText('rate', [1, 2], c([-1, -2])), 'stays below 0 from rate=1 to 2', 'below');
  // The interval's edges cross 0 at their own values: hi (0 at 1) at 1,
  // lo (-2 at 1, 1 at 4) at 3.
  eq(balanceText('rate', [1, 4], [{ mean: -1, lo: -2, hi: 0 }, { mean: 2, lo: 1, hi: 3 }]), 'rate ≈ 2 (95% range 1..3)', 'edges');
  // lo stays below 0 over the whole sweep: the range runs past the end.
  eq(balanceText('rate', [1, 4], [{ mean: -1, lo: -2, hi: 0 }, { mean: 2, lo: -1, hi: 5 }]), 'rate ≈ 2 (95% range 1..past 4)', 'open above');
  eq(balanceText('rate', [1, 4], [{ mean: -1, lo: -2, hi: 1 }, { mean: 2, lo: 1, hi: 3 }]), 'rate ≈ 2 (95% range before 1..3)', 'open below');
  eq(balanceText('rate', [1, 4], [{ mean: -1, lo: -2, hi: 1 }, { mean: 2, lo: -1, hi: 3 }]), 'rate ≈ 2 (95% range wider than the sweep)', 'open both');
});

test('balanceRanges: each crossing with its 95% edges, null where the sweep cannot bound it', () => {
  const r = (cells) => JSON.stringify(balanceRanges([1, 4], cells));
  eq(r([{ mean: -1, lo: -2, hi: 0 }, { mean: 2, lo: 1, hi: 3 }]), '[{"x":2,"lo":1,"hi":3}]', 'closed');
  eq(r([{ mean: -1, lo: -2, hi: 0 }, { mean: 2, lo: -1, hi: 5 }]), '[{"x":2,"lo":1,"hi":null}]', 'open above');
  eq(r([{ mean: -1, lo: -2, hi: 1 }, { mean: 2, lo: -1, hi: 3 }]), '[{"x":2,"lo":null,"hi":null}]', 'open both');
  eq(r([{ mean: 1, lo: 1, hi: 1 }, { mean: 2, lo: 2, hi: 2 }]), '[]', 'no crossing');
});

test('runsFor: runs needed for a rounder, at least twice as tight range', () => {
  // half-width 0.107 from 50 runs: aim for ±0.05, 50 * (0.107 / 0.05)^2 = 229.
  eq(JSON.stringify(runsFor(0.107, 50)), '{"target":0.05,"runs":230}', 'nice target, 2 significant digits');
  eq(JSON.stringify(runsFor(3, 10)), '{"target":1,"runs":90}', 'half of 3 rounds down to 1');
  eq(runsFor(0, 10), null, 'no width, nothing to tighten');
  const cells = [{ mean: -1, lo: -1.107, hi: -0.893, samples: new Array(50).fill(0) }, { mean: 2, lo: 1.893, hi: 2.107, samples: new Array(50).fill(0) }];
  assert(/; ±\S+ needs about \d+ runs\)$/.test(balanceText('rate', [1, 4], cells)), balanceText('rate', [1, 4], cells));
});

test('zoomRange: the first balance range padded a quarter each side, outward to 4 decimals', () => {
  eq(JSON.stringify(zoomRange([1, 4], [{ mean: -1, lo: -2, hi: 0 }, { mean: 2, lo: 1, hi: 3 }])), '{"from":0.5,"to":3.5}', 'range 1..3 padded by 0.5');
  // Open above: the range runs to the sweep's end (4) before padding.
  eq(JSON.stringify(zoomRange([1, 4], [{ mean: -1, lo: -2, hi: 0 }, { mean: 2, lo: -1, hi: 5 }])), '{"from":0.25,"to":4.75}', 'open side stops at the sweep end');
  eq(zoomRange([1, 4], [{ mean: -1, lo: -1, hi: -1 }, { mean: 2, lo: 2, hi: 2 }]), null, 'no width');
  eq(zoomRange([1, 4], [{ mean: -1, lo: -2, hi: 1 }, { mean: 2, lo: -1, hi: 3 }]), null, 'open both: the sweep itself');
  eq(zoomRange([1, 2], [{ mean: 1, lo: 1, hi: 1 }, { mean: 2, lo: 2, hi: 2 }]), null, 'no crossing');
});

test('cli --sweep --sinks adds net per step per value and its run-by-run difference', () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-sinks-')), 'm.econ');
  fs.writeFileSync(f, 'param rate = 2\nsource Quest\npool Gold\ndrain Shop\nQuest -> Gold : (rate)\nGold -> Shop : 1\n');
  const cli = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f, ...a], { encoding: 'utf8' });
  const r = cli('--sweep', 'rate=2:4:2', '--sinks', '--runs', '5', '--steps', '10', '--seed', 'x');
  eq(r.status, 0, r.stderr);
  assert(/Net per step \(faucets minus sinks\)/.test(r.stdout), r.stdout);
  assert(/^2\s+\+1\.1 \(1\.1\.\.1\.1\) \*$/m.test(r.stdout), `net at 2 (${r.stdout})`);
  assert(/^4\s+\+3\.1 \(3\.1\.\.3\.1\) \*$/m.test(r.stdout), `net at 4 (${r.stdout})`);
  assert(/Net per step, difference from rate=2/.test(r.stdout), r.stdout);
  assert(/^4\s+\+2 \(2\.\.2\) \*$/m.test(r.stdout), `net difference (${r.stdout})`);
  assert(!/Net per step/.test(cli('--sweep', 'rate=2:4:2', '--runs', '5', '--steps', '10', '--seed', 'x').stdout), 'only with --sinks');
  assert(/stays above 0 from rate=2 to 4/.test(r.stdout), `no crossing (${r.stdout})`);
  // Stock to spend from: the shop takes 2 every step, so the net is rate - 2
  // and -1 at 1, +2 at 4 put the balance at 2.
  const f2 = f.replace(/m\.econ$/, 'b.econ');
  fs.writeFileSync(f2, 'param rate = 2\nsource Quest color=#9e9e9e\npool Bank = 100\ndrain Shop\nQuest -> Bank : (rate)\nBank -> Shop : 2\n');
  const z = spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f2, '--sweep', 'rate=1:4:2', '--sinks', '--runs', '3', '--steps', '10', '--seed', 'x'], { encoding: 'utf8' });
  assert(/Balanced \(net per step crosses 0\)/.test(z.stdout), z.stdout);
  assert(/rate ≈ 2 \(95% range 2\.\.2\)/.test(z.stdout), `crossing (${z.stdout})`);
  assert(/^\S.* \(#9e9e9e\)  rate ≈ 2/m.test(z.stdout), `balance label (${z.stdout})`);
  assert(/net_[^,]+ \(#9e9e9e\)_mean/.test(spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), f2, '--sweep', 'rate=1:4:2', '--sinks', '--runs', '3', '--steps', '10', '--seed', 'x', '--csv'], { encoding: 'utf8' }).stdout), 'csv label');
  const csv = cli('--sweep', 'rate=2:4:2', '--sinks', '--runs', '5', '--steps', '10', '--seed', 'x', '--csv').stdout.trim().split('\n');
  const h = csv[0].split(','), row = csv[2].split(',');
  const i = h.findIndex(c => /^net_.*_mean$/.test(c));
  assert(i > 0, `net column (${csv[0]})`);
  eq(Number(row[i]), 3.1, 'csv net mean at 4');
});

// ── Results ─────────────────────────────────────────────────────────────────
// ── The same run again ─────────────────────────────────────────────────────
{
  const add = (d, text) => d.loadJSON({ ...dslParse(text), seed: d.seed }), named = (d, l) => [...d.nodes.values()].find(n => n.label === l);
  const steps = (e, l, n) => Array.from({ length: n }, () => { e.doStep(); return named(e.diagram, l).resources; }).join();
  test('a model built after the reset runs as it does after another reset', () => {
    const play = (how, of) => {
      const d = new Diagram(), e = new SimEngine(d); d.seed = 'same'; e.reset();
      add(d, 'economy v1\nsource S\npool Gold\npool Tax\npool Luck\nS -> Gold : 3\nS -> Luck : 1d6');
      const c = new MConnection(named(d, 'Gold').id, named(d, 'Tax').id); c.type = ConnectionType.STATE; c.modifier = true; c.modMode = 'delta'; d.addConnection(c);
      d.customVars = [{ name: 'v', kind: 'random', min: 1, max: 6, update: 'step' }];
      if (how === 'reset') { e.saveInitial(); e.reset(); } else e.freshStart();
      return steps(e, of, 8);
    };
    eq(play('fresh', 'Tax'), '3,6,9,12,15,18,21,24', 'the first change counts');
    for (const l of ['Tax', 'Luck']) eq(play('fresh', l), play('reset', l), l);
  });
  test('a fresh start keeps the luck, the starting amounts and a click made before the first step', () => {
    let picks = 0; const d = new Diagram(), e = new SimEngine(d); e.pickSeed = () => 'luck' + (++picks);
    e.reset(); add(d, 'economy v1\nsource S\npool P = 5\nS -> P : 2'); named(d, 'S').activation = ActivationMode.INTERACTIVE;
    const p = () => named(d, 'P').resources;
    e.freshStart(); eq(e.runSeed, 'luck1', 'same luck'); eq(p(), 5, 'start kept');
    e.fireInteractive(named(d, 'S').id); eq(p(), 7, 'clicked'); e.freshStart(); eq(p(), 7, 'the click stays');
    const clicked = e.captureState(); e.reset(); eq(p(), 5, 'Reset still takes it back');
    e.restoreState(clicked); e.freshStart(); eq(p(), 7, 'a checkpoint of it keeps it too');
    e.doStep(); e.reset(); eq(p(), 5, 'and Reset after it is the authored amount');
    e.doStep(); const at = p(); e.freshStart(); eq([e.step, p()].join(), [1, at].join(), 'nothing once it has started');
    const typed = new SimEngine(d); let said = 0; typed.pickSeed = () => 'luck'; typed.reset(); d.seed = 'typed'; named(d, 'P').resources = 9; typed.onStep = () => said++;
    typed.freshStart(); eq(typed.runSeed, 'typed', 'a seed typed since the reset wins'); eq(p(), 9, 'what stands there now is the start'); eq(said, 0, 'and it is not a step'); typed.reset(); eq(p(), 9, 'also for Reset'); d.seed = '';
    const never = new SimEngine(d); never.pickSeed = () => 'first'; never.freshStart(); eq(never.runSeed, 'first', 'never reset: it gets a seed to repeat it by');
  });
  test('changing speed keeps one timer', () => {
    const set = globalThis.setInterval, clear = globalThis.clearInterval, on = new Set(); let id = 0;
    globalThis.setInterval = (f, ms) => { on.add(++id); timers[id] = ms; return id; }; globalThis.clearInterval = i => { on.delete(i); }; const timers = {};
    try { const e = new SimEngine(new Diagram()); e.reset(); e.speed = 2; e.run(); for (const v of [4, 5, 10]) { e.speed = v; e.retime(); } eq([...on].map(i => timers[i]).join(), '100', 'one, at the last speed'); e.stop(); eq(on.size, 0, 'none after stop'); }
    finally { globalThis.setInterval = set; globalThis.clearInterval = clear; }
  });
  test('a checkpoint knows the seed of its run', () => {
    const d = new Diagram(), e = new SimEngine(d); add(d, 'economy v1\nsource S\npool P\nS -> P : 1d6');
    d.seed = 'one'; e.reset(); e.doStep(); const at = e.captureState(); d.seed = 'two'; e.reset(); e.restoreState(at); eq(e.runSeed, 'one', 'runSeed');
  });
}

// ── Changing a run while it plays ──────────────────────────────────────────
{
  const load = (text, seed = 'moves') => { const d = new Diagram(); d.loadJSON({ ...dslParse(text), seed }); const e = new SimEngine(d); e.reset(); return e; };
  const named = (e, l) => [...e.diagram.nodes.values()].find(n => n.label === l), wire = (e, i = 0) => [...e.diagram.connections.values()][i], go = (e, n) => { for (let i = 0; i < n; i++) e.doStep(); };
  const line = (e, l) => e.history.map(h => h.snap[named(e, l).id]).join();
  const finish = run => { for (;;) { const r = run.next(); if (r.done) return r.value; } };
  const FLAT = 'economy v1\nsource S\npool Gold\nS -> Gold : 3';
  test('a change in a run lands at the next step and leaves the model alone', () => {
    const e = load(FLAT), before = JSON.stringify(e.diagram.toJSON().connections); go(e, 4); const four = JSON.stringify(e.history[4]);
    eq(JSON.stringify(e.move(wire(e).id, 'rate', 6)), JSON.stringify({ step: 5, id: wire(e).id, key: 'rate', from: 3, value: 6 }), 'logged');
    eq(e.valueOf(wire(e), 'rate'), 3, 'not yet in force'); go(e, 4);
    eq(line(e, 'Gold'), '0,3,6,9,12,18,24,30,36', 'from step 5'); eq(JSON.stringify(e.history[4]), four, 'the past stays');
    eq(JSON.stringify(e.diagram.toJSON().connections), before, 'the model stays'); eq(e.valueOf(wire(e), 'rate'), 6, 'in force');
    e.reset(); eq(e.moves.length, 0, 'Reset drops it'); go(e, 2); eq(line(e, 'Gold'), '0,3,6', 'and plays the model');
  });
  test('turning a value again before the step keeps one change, and turning it back keeps none', () => {
    const e = load(FLAT), id = wire(e).id; go(e, 1);
    e.move(id, 'rate', 6); e.move(id, 'rate', 9); eq(e.moves.map(m => `${m.from} ${m.value}`).join(), '3 9', 'one');
    e.move(id, 'rate', 6); e.move(id, 'rate', 3); eq(e.moves.length, 0, 'none');
    e.move(id, 'rate', 6); go(e, 1); e.move(id, 'rate', 3); go(e, 1); eq(e.moves.map(m => `${m.step} ${m.from} ${m.value}`).join(), '2 3 6,3 6 3', 'back to the model is a change too');
    eq(line(e, 'Gold'), '0,3,9,12', 'both played');
  });
  test('only a number that is really in use can be changed in a run', () => {
    const e = load('economy v1\nsource S\npool P\ngate G\npool A\npool B\nS -> P : 1d6\nS -> G : 10\nG -> A : 3\nG -> B : 1'), [dice, , a] = e.diagram.connections.values();
    eq(e.move(dice.id, 'rate', 5), null, 'dice'); eq(e.move(named(e, 'P').id, 'start', 5), null, 'an amount'); eq(e.move('gone', 'rate', 5), null, 'nothing there'); eq(e.move(dice.id, 'chance', NaN), null, 'not a number');
    eq(e.move(dice.id, 'chance', 250), null, 'over 100 is 100, as it was'); eq(e.move(dice.id, 'chance', -5).value, 0, 'under 0'); eq(e.moves.length, 1, 'one kept');
    e.move(a.id, 'weight', 0); go(e, 3); eq([named(e, 'P').resources, named(e, 'A').resources, named(e, 'B').resources].join(), '0,0,20', 'chance and weight are used (the last 10 are still in the gate)');
    const f = load(FLAT), w = wire(f); f.move(w.id, 'rate', 6); go(f, 1); w.rateMode = 'formula'; w.formula = '1'; go(f, 1); eq(line(f, 'Gold'), '0,6,7', 'a formula set later wins');
  });
  test('the same changes give the same run again, dice, pauses and thinned history included', () => {
    const e = load('economy v1\nsource S\npool P goal >= 900\npool Q\nS -> P : 1d6\nS -> Q : 2 chance=50'), q = wire(e, 1);
    e.diagram.customVars = [{ name: 'w', kind: 'random', min: 1, max: 6, update: 'play' }]; e.reset();
    const press = () => { e.run(); e.stop(); };
    press(); go(e, 5); e.move(q.id, 'rate', 7); go(e, 5); press(); go(e, 300); e.move(q.id, 'chance', 90); go(e, 400);
    eq(e._histStride > 1 && !!e.ended, true, 'thinned, and past the goal');
    const log = e.runLog(), again = finish(playLog(e.diagram.toJSON(), log)); eq(sameRun(e, again), null, 'same run'); eq(again.step, 710, 'as far'); eq(JSON.stringify(again.runLog()), JSON.stringify(log), 'and the same log');
    const short = load('economy v1\nsource S\npool P\npool Q\nS -> P : 1d6\nS -> Q : 2 chance=50'), w = wire(short, 1); go(short, 5); short.move(w.id, 'rate', 7); go(short, 3); short.move(w.id, 'rate', 1); go(short, 12);
    const all = short.runLog(), less = finish(playLog(short.diagram.toJSON(), { ...all, moves: all.moves.slice(1) }));
    eq(sameRun(short, less), short.history.find(h => h.step >= 6 && h.flows.conns[w.id]).step, 'without the first it differs from the first time that wire moves again'); eq(less.moves.map(m => `${m.step} ${m.from} ${m.value}`).join(), '9 2 1', 'and the later one is still made');
  });
  test('clicks are in the log: the same run again, in the order things were done, and one can be left out', () => {
    const again = (e, log = e.runLog()) => finish(playLog(e.diagram.toJSON(), log)), click = (e, l) => e.fireInteractive(named(e, l).id), press = e => { e.run(); e.stop(); };
    const model = 'economy v1\nsource S\npool Box = 40\npool Out\npool Bag = 40\nS -> Out : 1d6\nBox -> Out : 1d6\nBag -> Out : 2 chance=50', make = () => { const e = load(model); for (const l of ['Box', 'Bag']) named(e, l).activation = ActivationMode.INTERACTIVE; e.diagram.customVars = [{ name: 'w', kind: 'random', min: 1, max: 6, update: 'play' }]; e.reset(); return e; };
    const e = make(); click(e, 'Box'); press(e); click(e, 'Box'); click(e, 'Box'); press(e); click(e, 'Bag'); go(e, 4); click(e, 'Bag'); e.move(wire(e).id, 'chance', 60); click(e, 'Bag'); press(e); go(e, 3); click(e, 'Box');
    eq(e.moves.map(m => m.clicks ? `${m.step} ${e.diagram.nodes.get(m.id).label} ${m.clicks}x${m.plays}` : `${m.step} ${m.key}`).join(', '), '0 Box 1x0, 0 Box 2x1, 0 Bag 1x2, 4 Bag 1x2, 5 chance, 4 Bag 1x2, 7 Box 1x3');
    eq(sameRun(e, again(e)), null, 'same run'); eq(JSON.stringify(again(e).runLog()), JSON.stringify(e.runLog()), 'same log');
    const two = make(); go(two, 1); for (const l of ['Box', 'Bag', 'Box', 'Box']) click(two, l); eq(two.moves.map(m => m.clicks).join(), '1,1,2', 'another node is another line'); eq(two.acts, 4, 'all counted'); go(two, 2); eq(sameRun(two, again(two)), null, 'in that order');
    // Wire changes come into force however many clicks are around them.
    two.move(wire(two).id, 'chance', 0); for (let i = 0; i < 50; i++) click(two, i % 2 ? 'Box' : 'Bag'); const outBefore = named(two, 'S').produced; go(two, 3); eq(named(two, 'S').produced, outBefore, 'chance 0 from the next step'); eq(sameRun(two, again(two)), null, 'and in the rerun');
    // Each click left out gives the run that never had it.
    const f = make(); press(f); go(f, 4); const plain = f.captureState(); click(f, 'Box'); click(f, 'Box'); go(f, 5); const log = f.runLog(), g = make(); g.restoreState(plain); go(g, 5);
    eq(sameRun(g, again(f, { ...log, moves: [] })), null, 'as if never clicked'); eq(sameRun(f, g) !== null, true, 'and it did matter');
    // The order at one step matters: Run rolls the variable, the click rolls the dice.
    const h = make(); click(h, 'Box'); press(h); go(h, 2); eq(sameRun(h, again(h)), null, 'click, then Run'); const swapped = h.runLog(); swapped.moves[0].plays = 1; eq(sameRun(h, again(h, swapped)) !== null, true, 'not the other way round');
    click(h, 'Out'); eq(h.moves.length, 1, 'only nodes that wait for a click'); const at = h.captureState(); click(h, 'Box'); h.restoreState(at); eq(h.moves.length, 1, 'a checkpoint has its own list'); h.reset(); eq(h.moves.length, 0, 'Reset forgets them');
    // A click that reaches the goal, and playing on.
    const w = load('economy v1\npool Box = 9\npool Win goal >= 3\nBox -> Win : 3'); named(w, 'Box').activation = ActivationMode.INTERACTIVE; w.reset(); press(w); go(w, 2); click(w, 'Box'); eq(w.ended?.step, 2, 'ended by the click'); press(w); go(w, 2); eq(sameRun(w, again(w)), null, 'past the goal');
  });
  test('amounts changed by hand are in the log: typed ones are set again, plus and minus add and take', () => {
    const again = (e, log = e.runLog()) => finish(playLog(e.diagram.toJSON(), log)), RED = '#ff0000', G = DEFAULT_COLOR, set = (e, l, to, color = G) => e.setAmount(named(e, l).id, { to, color }), by = (e, l, by, color = G) => e.setAmount(named(e, l).id, { by, color });
    const lines = e => e.moves.map(m => `${m.step} ${e.diagram.nodes.get(m.id).label} ${m.clicks ? 'click' : m.by ? m.by * m.times : `${m.from}>${m.to}`}`).join(', ');
    const e = load(FLAT); go(e, 4); set(e, 'Gold', 5); set(e, 'Gold', 50); go(e, 2); for (let i = 0; i < 3; i++) by(e, 'Gold', 1); by(e, 'Gold', -1); go(e, 2);
    eq(line(e, 'Gold'), '0,3,6,9,12,53,56,61,64'); eq(lines(e), '4 Gold 12>50, 6 Gold 3, 6 Gold -1', 'typing 50 is one line'); eq(sameRun(e, again(e)), null, 'same run'); eq(JSON.stringify(again(e).runLog()), JSON.stringify(e.runLog()), 'same log');
    const without = i => { const log = e.runLog(); log.moves.splice(i, 1); return again(e, log); };
    eq(line(without(0), 'Gold'), '0,3,6,9,12,15,18,23,26', 'the rest still adds'); eq(line(without(1), 'Gold'), '0,3,6,9,12,53,56,58,61');
    const typed = load(FLAT); go(typed, 2); by(typed, 'Gold', 1); go(typed, 1); set(typed, 'Gold', 50); const log = typed.runLog(); log.moves.shift(); const less = again(typed, log); eq(named(less, 'Gold').resources, 50, 'typed is typed'); eq(less.moves[0].from, 9, 'told from what it was then');
    // Only this run: Reset goes back to the start of the model.
    const start = JSON.stringify(typed.diagram.toJSON().nodes.map(n => n.initialResources ?? n.resources)); typed.reset(); eq(JSON.stringify(typed.diagram.toJSON().nodes.map(n => n.initialResources ?? n.resources)), start); eq([named(typed, 'Gold').resources, typed.moves.length].join(), '0,0');
    // Nothing to change is no line: full, empty, gone.
    const f = load('economy v1\nsource S\npool P = 2 cap=2\npool E\nS -> E : 0'); go(f, 1); by(f, 'P', 1); by(f, 'E', -1); set(f, 'E', 0); f.setAmount('gone', { by: 1 }); eq(f.moves.length, 0); by(f, 'P', -1); by(f, 'P', 1); by(f, 'P', 1); eq(lines(f), '1 P -1, 1 P 1', 'up to the brim');
    // Colors, and what stands in line in a delay or a queue, unit by unit.
    const m = load('economy v1\nsource S\npool P\ndelay W\nqueue Q\npool A\npool B\nS -> P : 3\nP -> W : 2\nW -> A : 1\nW -> B : 1\nS -> Q : 2\nQ -> A : 1'); named(m, 'W').delay = 3; named(m, 'Q').processTime = 2; m.reset(); go(m, 4);
    set(m, 'P', 7, RED); by(m, 'P', 1); by(m, 'P', 1, RED); by(m, 'P', -1, RED); for (let i = 0; i < 5; i++) by(m, 'W', 1); set(m, 'W', 4); set(m, 'W', 9); by(m, 'Q', -1); by(m, 'Q', -1); set(m, 'Q', 8, RED); go(m, 6); by(m, 'W', -1); go(m, 3);
    eq(sameRun(m, again(m)), null, 'pool, delay and queue'); const q = named(m, 'Q'), w = named(m, 'W'), total = xs => xs.reduce((t, x) => t + (x.amount ?? 1), 0); set(m, 'Q', 6); set(m, 'W', 5); eq([total(q._fifo) + q._procs.length, total(w._queue)].join(), '6,5', 'what stands in line is what they hold'); eq(m.moves.filter(x => x.to !== undefined && named(m, 'W').id === x.id).length, 3, 'in a line each typed amount counts');
    // With clicks, Run and wire changes at the same step.
    const c = load('economy v1\nsource S\npool Box = 20\npool Out\nS -> Out : 1d6\nBox -> Out : 1d6'); named(c, 'Box').activation = ActivationMode.INTERACTIVE; c.diagram.customVars = [{ name: 'w', kind: 'random', min: 1, max: 6, update: 'play' }]; c.reset(); go(c, 2);
    by(c, 'Box', 1); c.fireInteractive(named(c, 'Box').id); c.run(); c.stop(); by(c, 'Box', 1); c.move(wire(c).id, 'chance', 50); set(c, 'Out', 3); const at = c.captureState(); go(c, 5); eq(sameRun(c, again(c)), null, 'all together'); eq(lines({ ...c, moves: c.moves.filter(x => !x.key), diagram: c.diagram }).split(', ').length, 4); c.restoreState(at); go(c, 5); eq(sameRun(c, again(c)), null, 'after a checkpoint');
  });
  test('what the log does not know shows as a difference, with its step', () => {
    const e = load(FLAT); go(e, 3); named(e, 'Gold').addResources(5); go(e, 3); eq(sameRun(e, finish(playLog(e.diagram.toJSON(), e.runLog()))), 4, 'an amount changed by hand');
  });
  test('a hand edit after the last recorded step is not passed off as the same run', () => {
    const again = e => sameRun(e, finish(playLog(e.diagram.toJSON(), e.runLog())));
    const e = load(FLAT); go(e, 4); e.move(wire(e).id, 'rate', 6); go(e, 4); eq(again(e), null, 'untouched'); named(e, 'Gold').addResources(64); eq(again(e), 8, 'an amount');
    const f = load(FLAT); go(f, 3); const g = named(f, 'Gold'); g.colorMap = { '#ff0000': g.resources }; eq(again(f), 3, 'only its color');
    const long = load(FLAT); go(long, 1202); named(long, 'Gold').addResources(5); go(long, 1); eq(long._histStride > 1, true, 'thinned'); eq(again(long), 1203, 'between two recorded steps');
    const newer = new Diagram(), file = load(FLAT).diagram.toJSON(); Object.assign(file.nodes[1], { note: 'from a newer build', delay: 7 }); newer.loadJSON(file); const n = new SimEngine(newer); n.reset(); go(n, 3); n.move(wire(n).id, 'rate', 6); go(n, 3); eq(again(n), null, 'a field this build does not use is no difference');
    eq([1, 4, 5, 6].map(s => e.valueAt(wire(e), 'rate', s)).join(), '3,3,6,6', 'the value as it was at a step');
    const dice = load('economy v1\nsource S\npool P\nS -> P : 1d1'); go(dice, 3); dice._rng = 1; eq(again(dice), 3, 'only the dice');
    const paid = load(FLAT); go(paid, 3); paid.history[2].flows.conns[wire(paid).id] = 1; eq(again(paid), 2, 'only what moved');
  });
  test('Run past a goal, a goal reached again and a seed of its own are as in the run', () => {
    const e = load('economy v1\nsource S\npool P goal >= 6\nS -> P : 3', ''); e.pickSeed = () => 'own'; e.reset(); go(e, 2); eq(e.ended.step, 2, 'goal'); e.run(); e.stop(); go(e, 2);
    const r = finish(playLog(e.diagram.toJSON(), e.runLog())); eq(r.ended.step, e.ended.step, 'the later goal'); eq(r.runSeed, 'own', 'same luck'); eq(r.diagram.toJSON().seed, e.diagram.toJSON().seed, 'the model gets no seed');
    e.reset(); eq(e.plays.length, 0, 'Reset forgets the presses');
  });
  test('a rate kept as text is a number to a run, changed or not', () => {
    const e = load(FLAT); wire(e).rate = '4'; go(e, 1); eq(line(e, 'Gold'), '0,4', 'plays'); eq(e.move(wire(e).id, 'rate', 6).from, 4, 'and is told as one');
  });
  test('a checkpoint carries the changes, played and waiting', () => {
    { const e = load(FLAT); e.run(); e.stop(); go(e, 1); e.move(wire(e).id, 'rate', 6); go(e, 1); const at = e.captureState(); e.reset(); e.restoreState(at); go(e, 1); eq(line(e, 'Gold'), '0,3,9,15', 'one in force'); eq(e.plays.join(), '0', 'and the Run presses'); }
    const e = load(FLAT), id = wire(e).id; go(e, 2); e.move(id, 'rate', 6); go(e, 2); e.move(id, 'rate', 1); const at = e.captureState(); go(e, 2); const first = line(e, 'Gold');
    e.reset(); e.restoreState(at); eq(e.moves.length, 2, 'both'); go(e, 2); eq(line(e, 'Gold'), first, 'and goes on the same'); eq(first, '0,3,6,12,18,19,20', 'as told');
  });
  test('a batch plays the model, not the changes made in the run', () => {
    const e = load('economy v1\nsource S\npool P\nS -> P : 3\nS -> P : 1d6'), batch = () => JSON.stringify(e.runMonteCarlo(20, 10, { seed: 'b' })), before = batch();
    go(e, 2); e.move(wire(e).id, 'rate', 50); go(e, 2); eq(batch(), before, 'untouched'); eq(e.moves.length, 1, 'and the run keeps them');
  });
}

(async () => {
  if (asyncTests.length) console.log('\nAsync engine API');
  for (const { name, fn } of asyncTests) {
    try { await fn(); passed++; console.log(`  \x1b[32m✓\x1b[0m ${name}`); }
    catch (err) {
      failed++; failures.push({ name, err });
      console.log(`  \x1b[31m✗\x1b[0m ${name}\n      ${err.message}`);
    }
  }
  console.log(`\n${passed} passed, ${failed} failed\n`);
  if (failed) process.exitCode = 1;
})();
