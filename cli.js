#!/usr/bin/env node
// Headless CLI runner. Simulate a diagram without a browser.
//
//   node cli.js <diagram.json | economy.econ> [options]
//
// Options:
//   --steps N          steps to simulate (default 200)
//   --runs N           Monte Carlo: run N isolated trials and print summary
//                      stats instead of a single-run trace (default 1)
//   --seed S           seed the RNG (same seed, same results)
//   --param name=val   override a diagram parameter (repeatable)
//   --compare p=a:b    compare two single runs as JSON, including first and
//                      last differences on shared steps. Needs a saved seed
//                      or --seed. Also accepts --steps and other --param values.
//   --sweep p=a:b:n    run a --runs batch at n evenly spaced values of param p
//                      from a to b, all on one seed, and print each node's
//                      mean with its 95% interval (CSV with --csv), then
//                      each value's difference from the first, run by run
//                      (p=a:b:2 compares two designs). Give --sweep twice for
//                      a grid over two params: a table per node (and goal %
//                      and median steps to goal), then the interaction at the
//                      corners, run by run (0 means the two simply add up)
//   --find name=from:to[:step]  with --target: search a param for the value that
//                      meets a target, starting from its current value, one batch
//                      per value tried, all on one seed. Prints the value that
//                      just meets it, the one that clearly does (its whole 95%
//                      interval) and every value tried. Exit code 2 if none does
//   --target "M <= N"  what --find aims for: a node's mean, or any row a sweep
//                      prints, such as "Goal reached (%) >= 60". <= or >= only
//   --sensitivity P    nudge every non-zero param down and up by P% (one at
//                      a time, all on one seed) and print each node's
//                      elasticity: the % change in its mean per 1% change in
//                      the param, with a 95% interval. Models with a goal add
//                      rows for the share of runs that reach it and the steps
//                      to get there. Ranks the most influential param. CSV
//                      with --csv
//   --csv              with --runs>1: print raw per-run final values as CSV
//   --bands            with --runs>1: print every node's mean, p10, p50 and
//                      p90 across runs at each step as CSV (a run that ended
//                      early holds its last value)
//                      (one row per run) instead of the stats table
//
// Economy-as-code:
//   --assert "A"       check an assertion over the run (repeatable), e.g.
//                      "always gold < 500", "eventually score >= 100",
//                      "at step 25: queue <= 3", "widgets > 50" (= at end).
//                      With --runs>1 every trial is checked. Exit code 2 when
//                      assertions fail. "on average: K = 3" needs --runs: it
//                      passes when 3 lies in the 99.9% interval of K's batch
//                      mean at the end of each run (Wilson for a 0/1 value).
//   --assert-file F    read assertions from a file (one per line, // comments)
//   --check            also run the assertions saved in the diagram itself
//                      (the Checks rail panel in the app; `assert` lines in
//                      .econ files)
//   --pass-rate P      with --runs>1: minimum % of trials where every
//                      assertion holds (default 100)
//   --inspect          print model inputs, graph and static findings as JSON
//   --validate         check graph, formulas and saved assertion syntax
//                      Both take only a file, never run it, and exit 2 on findings.
//   --to-dsl           print the diagram as .econ text and exit
//   --to-json          print the diagram as JSON and exit (parses .econ input)
//   --loops            print the diagram's feedback loops (reinforcing R,
//                      balancing B, resource circulation F, unclear ?) and exit
//   --why "Node@step"  after a single run, explain the change in that node at
//                      that step: inflows, outflows, modifiers and internal
//                      changes (repeatable; "Node" alone = the final step)
//   --sinks            after a single run, list each resource's faucets
//                      (sources, converter outputs, positive modifiers) and
//                      sinks (drains, converter inputs, queue losses,
//                      negative modifiers) per step, and the net; with
//                      --runs, each resource's net per step with a 95%
//                      interval; with --sweep, that per value and its
//                      run-by-run difference from the first value, and
//                      where each net crosses 0
//   --emit out.js      write a standalone dependency-free JS module of this
//                      economy (createEconomy API) and exit
//
// Input files ending in .econ (or that fail JSON.parse) are parsed as the
// .econ text format. Single run prints CSV to stdout: step,<node>,… per step.
// Exit codes: 0 ok, 1 usage or file error, 2 assertion failure (or, when
// assertions are given, a formula that is broken or fails while running).
//
// Examples:
//   node cli.js examples/economy.json --steps 500 > trace.csv
//   node cli.js economy.econ --runs 1000 --seed 42 --param mine_rate=3
//   node cli.js economy.json --assert "always gold < 500" --assert "at end: score >= 10"
//   node cli.js economy.json --to-dsl > economy.econ
//   node cli.js economy.econ --emit economy.module.js
'use strict';

const fs = require('fs');
const path = require('path');

// Exit quietly when the consumer closes the pipe early (e.g. `| head`).
process.stdout.on('error', e => { if (e.code === 'EPIPE') process.exit(0); throw e; });

// Same loading trick as test/run.js: the js/ files are plain browser scripts,
// evaluated into one function scope. Formulas use the math.js bundle the
// browser ships, so the CLI evaluates exactly what the app does.
global.math = require(path.join(__dirname, 'vendor', 'math.min.js'));

function loadEngine() {
  const base = path.join(__dirname, 'js');
  const src =
    fs.readFileSync(path.join(base, 'model.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'engine.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'dsl.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'assertions.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'codegen.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'loops.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(base, 'attribution.js'), 'utf8') + '\n' +
    'return { compareRuns, runGap, ConnectionType, diagramVariableNames, poolReadings, NodeType, Diagram, SimEngine, SimRandom, dslSerialize, dslParse,' +
    ' parseAssertion, AssertionChecker, summarizeAverages, buildEconomyModule, detectLoops, attributeChange,' +
    ' diagramFormulaProblems, formulaRuntimeErrors, fmtStat, goalSummary, meanReadout, quantile, MARK_COLUMNS, markRows, markMetrics, seekTarget, resourceLabel, pairedDiff, fmtDiff, elasticity, sensitivityRows, sensitivityScores, interaction, faucetSinkReport, sweepFlows, balancePoints, balanceText, balanceRanges, runsFor, zoomRange };';
  // eslint-disable-next-line no-new-func
  return new Function(src)();
}

function fail(msg) {
  process.stderr.write(msg + '\n');
  process.exit(1);
}

// Strict numeric option parse. parseFloat/parseInt stop at the first character
// they cannot use, so `--param carrying=1,000` quietly ran with a carrying
// capacity of 1 and `--steps 30x` with 30, both exiting 0 on a different
// simulation than the one asked for. A malformed value is a usage error.
function num(raw, what) {
  const v = String(raw ?? '').trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v)) {
    fail(`${what} expects a number, got "${raw ?? ''}"`);
  }
  return parseFloat(v);
}

function parseArgs(argv) {
  const mode = argv.find(a => a === '--inspect' || a === '--validate');
  if (mode) {
    const files = argv.filter(a => !a.startsWith('-'));
    if (argv.length !== 2 || files.length !== 1) fail(mode + ' takes only a model file');
    return { file: files[0], mode, params: {} };
  }
  const comparing = argv.includes('--compare');
  const opts = {
    steps: 200, runs: 1, seed: null, params: {}, csv: false, file: null,
    asserts: [], passRate: 100, emit: null, toDsl: false, toJson: false, check: false, loops: false, sinks: false,
    whys: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (comparing && a.startsWith('-') && !['--compare', '--param', '--steps', '--seed'].includes(a))
      fail('--compare only accepts --steps, --seed and --param');
    if (a === '--compare') {
      if (opts.compare) fail('--compare takes one parameter pair');
      const m = String(argv[++i] || '').match(/^([A-Za-z_$][A-Za-z0-9_$]*)=([^:]+):([^:]+)$/);
      if (!m) fail('--compare expects name=from:to');
      opts.compare = { name: m[1], from: num(m[2], '--compare from'), to: num(m[3], '--compare to') };
    }
    else if (a === '--steps') opts.steps = num(argv[++i], '--steps');
    else if (a === '--runs') opts.runs = num(argv[++i], '--runs');
    else if (a === '--seed') opts.seed = argv[++i];
    else if (a === '--csv') opts.csv = true;
    else if (a === '--bands') opts.bands = true;
    else if (a === '--assert') opts.asserts.push(argv[++i]);
    else if (a === '--assert-file') {
      const f = argv[++i];
      let text;
      try { text = fs.readFileSync(f, 'utf8'); }
      catch (e) { fail(`Cannot read ${f}: ${e.message}`); }
      for (const line of text.split(/\r?\n/)) {
        const s = line.replace(/\/\/.*$/, '').trim();
        if (s) opts.asserts.push(s);
      }
    }
    else if (a === '--check') opts.check = true;
    else if (a === '--pass-rate') opts.passRate = num(argv[++i], '--pass-rate');
    else if (a === '--emit') opts.emit = argv[++i];
    else if (a === '--to-dsl') opts.toDsl = true;
    else if (a === '--to-json') opts.toJson = true;
    else if (a === '--loops') opts.loops = true;
    else if (a === '--sinks') opts.sinks = true;
    else if (a === '--why') opts.whys.push(argv[++i]);
    else if (a === '--sweep') {
      const m = String(argv[++i] || '').match(/^([A-Za-z_$][A-Za-z0-9_$]*)=([^:]+):([^:]+):(\d+)$/);
      if (!m || Number(m[4]) < 2) fail(`--sweep expects name=from:to:count with count >= 2, got "${argv[i]}"`);
      const from = num(m[2], '--sweep from'), to = num(m[3], '--sweep to'), n = Number(m[4]);
      const sw = { name: m[1], values: Array.from({ length: n }, (_, k) => from + (to - from) * k / (n - 1)) };
      if (!opts.sweep) opts.sweep = sw;
      else if (opts.sweep2) fail('--sweep: at most two (a grid over two params)');
      else if (sw.name === opts.sweep.name) fail(`--sweep: the two sweeps need different params, both are "${sw.name}"`);
      else opts.sweep2 = sw;
    }
    else if (a === '--find') {
      const m = String(argv[++i] || '').match(/^([A-Za-z_$][A-Za-z0-9_$]*)=([^:]+):([^:]+)(?::([^:]+))?$/);
      if (!m) fail(`--find expects name=from:to or name=from:to:step, got "${argv[i]}"`);
      const from = num(m[2], '--find from'), to = num(m[3], '--find to');
      if (from === to) fail('--find: from and to are the same');
      const step = m[4] ? num(m[4], '--find step') : Number((Math.abs(to - from) / 100).toPrecision(1));
      if (!(step > 0)) fail('--find: step must be above 0');
      opts.find = { name: m[1], from, to, step };
    }
    else if (a === '--target') {
      const m = String(argv[++i] || '').match(/^(.*\S)\s*(<=|>=)\s*(\S+)$/);
      if (!m) fail(`--target expects "measure <= number" or "measure >= number", got "${argv[i]}"`);
      opts.target = { what: m[1], op: m[2], target: num(m[3], '--target') };
    }
    else if (a === '--sensitivity') {
      opts.sensitivity = num(argv[++i], '--sensitivity');
      if (!(opts.sensitivity > 0 && opts.sensitivity < 100)) fail(`--sensitivity expects a percent above 0 and below 100, got "${argv[i]}"`);
    }
    else if (a === '--param') {
      const m = String(argv[++i] || '').match(/^([^=]+)=(.+)$/);
      if (!m) fail(`--param expects name=value, got "${argv[i]}"`);
      opts.params[m[1]] = num(m[2], `--param ${m[1]}`);
    } else if (a === '--help' || a === '-h') {
      // The header block only. Filtering the whole file for `//` lines swept up
      // implementation notes from the middle of the source and printed them as
      // help ("Same loading trick as test/run.js", section rules, and so on).
      const help = [];
      for (const l of fs.readFileSync(__filename, 'utf8').split('\n').slice(1)) {
        if (!l.startsWith('//')) break;
        help.push(l.slice(3));
      }
      process.stdout.write(help.join('\n') + '\n');
      process.exit(0);
    } else if (!a.startsWith('-') && !opts.file) opts.file = a;
    else fail(`Unknown option: ${a}`);
  }
  if (comparing && (!opts.compare || !Number.isSafeInteger(opts.steps) || opts.seed === undefined))
    fail('--compare needs a pair, whole steps and a value for any --seed');
  if (!opts.file) fail('Usage: node cli.js <diagram.json|economy.econ> [--steps N] [--runs N] [--seed S] [--param k=v] [--assert A] [--to-dsl] [--emit out.js]');
  if (!isFinite(opts.steps) || opts.steps < 1) fail('--steps must be a positive integer');
  if (!isFinite(opts.runs) || opts.runs < 1) fail('--runs must be a positive integer');
  if (!isFinite(opts.passRate) || opts.passRate < 0 || opts.passRate > 100) fail('--pass-rate must be 0..100');
  if (!opts.find !== !opts.target) fail('--find and --target go together');
  if (opts.find && opts.runs < 2) fail('--find needs --runs 2 or more');
  return opts;
}

function csvCell(s) {
  s = String(s ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

const opts = parseArgs(process.argv.slice(2));
const {
  compareRuns, runGap, ConnectionType, diagramVariableNames, poolReadings, NodeType, Diagram, SimEngine, SimRandom,
  dslSerialize, dslParse, parseAssertion, AssertionChecker, summarizeAverages, fmtStat, goalSummary, meanReadout, quantile, MARK_COLUMNS, markRows, markMetrics, seekTarget, resourceLabel, pairedDiff, fmtDiff, elasticity, sensitivityRows, sensitivityScores, interaction, faucetSinkReport, sweepFlows, balancePoints, balanceText, balanceRanges, runsFor, zoomRange, buildEconomyModule, detectLoops, attributeChange,
  diagramFormulaProblems, formulaRuntimeErrors,
} = loadEngine();

// ── Load the diagram: JSON, or .econ text ───────────────────────────────────
let raw;
try { raw = fs.readFileSync(opts.file, 'utf8'); }
catch (e) { fail(`Cannot read ${opts.file}: ${e.message}`); }
let json = null;
if (!/\.econ$/i.test(opts.file)) {
  try { json = JSON.parse(raw); } catch { /* fall through to .econ */ }
}
if (json === null) {
  try { json = dslParse(raw); }
  catch (e) { fail(`Cannot parse ${opts.file}: ${e.message}`); }
}
if ((opts.mode || opts.compare) && (!Array.isArray(json.nodes) || !Array.isArray(json.connections)))
  fail('Expected a diagram with nodes and connections');
for (const k of Object.keys(opts.params)) {
  if (!Object.hasOwn(json.params || {}, k)) {
    fail(`--param: unknown param "${k}". Params: ${Object.keys(json.params || {}).join(', ') || 'none'}`);
  }
}
for (const [flag, sw] of [['--compare', opts.compare], ['--sweep', opts.sweep], ['--sweep', opts.sweep2], ['--find', opts.find]]) if (sw && !Object.hasOwn(json.params || {}, sw.name)) {
  fail(`${flag}: unknown param "${sw.name}". Params: ${Object.keys(json.params || {}).join(', ') || 'none'}`);
}
json.params = { ...(json.params || {}), ...opts.params };
if (opts.seed != null) json.seed = String(opts.seed);

// Validate by loading once (throws on structurally broken files).
const diagram = new Diagram();
try { diagram.loadJSON(json); } catch (e) { fail(`Invalid diagram: ${e.message}`); }

// ── Conversion / codegen modes (no simulation) ──────────────────────────────
function graphIssues() {
  // Use original IDs: loading into Maps can hide a duplicate. Never reset
  // an engine to discover names: reset evaluates registers and rolls dice.
  const issues = [];
  const ids = (items, kind, types) => {
    const seen = new Set();
    for (const { id, type } of items) {
      if (typeof id !== 'string' || !id.trim()) issues.push(kind + ' needs a string ID');
      else if (seen.has(id)) issues.push('Duplicate ' + kind + ' ID: ' + id);
      else seen.add(id);
      if (!Object.values(types).includes(type)) issues.push(kind + ' ' + id + ': unknown type ' + type);
    }
    return seen;
  };
  const nodes = ids(json.nodes, 'node', NodeType);
  ids(json.connections, 'connection', ConnectionType);
  for (const c of json.connections) {
    for (const key of ['sourceId', 'targetId']) {
      if (!nodes.has(c[key])) issues.push(c.id + ': unknown ' + key + ' ' + c[key]);
    }
  }
  return issues;
}
if (opts.mode) {
  const issues = graphIssues();
  const names = diagramVariableNames(diagram);
  const readings = [...poolReadings(diagram).keys()].sort();
  for (const p of diagramFormulaProblems(diagram, ['step', ...names, ...readings]))
    issues.push(p.where + ': ' + p.problem + ' (' + p.formula + ')');
  diagram.assertions.forEach((src, i) => {
    try { parseAssertion(src); }
    catch (e) { issues.push('Assertion ' + (i + 1) + ': ' + e.message); }
  });
  if (opts.mode === '--inspect') {
    console.log(JSON.stringify({
      name: diagram.meta.name, seed: diagram.seed, params: diagram.params,
      variables: names, poolReadings: readings,
      nodes: json.nodes.map(({ id, type, label }) => ({ id, type, label })),
      connections: json.connections.map(({ id, type, sourceId, targetId }) => ({ id, type, sourceId, targetId })),
      assertions: diagram.assertions, issues,
    }, null, 2));
  } else if (issues.length) {
    for (const issue of issues) console.error(issue);
  } else console.log('Static checks passed. No simulation or assertions executed.');
  process.exitCode = issues.length ? 2 : 0;
  return;
}
if (opts.compare) {
  if (!diagram.seed) fail('--compare needs --seed or a seed in the model');
  if (Object.hasOwn(opts.params, opts.compare.name)) fail('--param cannot override the compared parameter');
  if ((diagram.nodes.size + 1) * (opts.steps + 1) > 2000000) fail('--compare: too many readings, reduce --steps');
  const issues = graphIssues();
  if (issues.length) fail(issues.join('\n'));
}
if (opts.toDsl) {
  process.stdout.write(dslSerialize(diagram.toJSON()));
  process.exit(0);
}
if (opts.toJson) {
  process.stdout.write(JSON.stringify(diagram.toJSON(), null, 2) + '\n');
  process.exit(0);
}
if (opts.loops) {
  const { loops, truncated } = detectLoops(diagram);
  // A truncated search that found nothing has not shown there is nothing.
  if (!loops.length) {
    process.stdout.write(truncated
      ? 'No feedback loops found within the search limit (the graph is large, so a longer loop could still exist).\n'
      : 'No feedback loops found.\n');
  }
  for (const l of loops) {
    const chain = [...l.labels, l.labels[0]].join(' -> ');
    const linkStr = l.links.map(x => `${x.sign > 0 ? '+' : (x.sign < 0 ? '-' : '?')}${[...x.kinds].join('/')}`).join(', ');
    process.stdout.write(`${l.type}  ${chain}  [${linkStr}]\n`);
  }
  if (truncated) process.stderr.write('Large graph: some longer loops omitted.\n');
  process.exit(0);
}
if (opts.emit) {
  const base = path.join(__dirname, 'js');
  const mod = buildEconomyModule(diagram.toJSON(),
    fs.readFileSync(path.join(base, 'model.js'), 'utf8'),
    fs.readFileSync(path.join(base, 'engine.js'), 'utf8'),
    { generator: 'cli.js' });
  fs.writeFileSync(opts.emit, mod);
  process.stderr.write(`Wrote ${opts.emit} (${(mod.length / 1024).toFixed(0)} KB)\n`);
  process.exit(0);
}

// ── Assertions ──────────────────────────────────────────────────────────────
// --check prepends the assertions saved in the diagram itself to any given
// with --assert/--assert-file.
const assertSrcs = [...(opts.check ? diagram.assertions || [] : []), ...opts.asserts];
let parsedAsserts = [];
try { parsedAsserts = assertSrcs.map(parseAssertion); }
catch (e) { fail(`Bad assertion: ${e.message}`); }
if (opts.check && !(diagram.assertions || []).length) {
  process.stderr.write('Note: --check given but the diagram has no saved assertions.\n');
}

// Colour only on a terminal: CI logs and files would show the raw escapes.
const passMark = (pass) => process.stderr.isTTY
  ? (pass ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m')
  : (pass ? 'PASS' : 'FAIL');

function reportAssertions(results) {
  let failed = 0;
  for (const r of results) {
    // An average check needs a batch; one run only skips it.
    if (r.pass === null) { process.stderr.write(`assert  SKIP  ${r.src} (needs --runs)\n`); continue; }
    const mark = passMark(r.pass);
    process.stderr.write(`assert  ${mark}  ${r.src}${r.detail && !r.pass ? ` (${r.detail})` : ''}\n`);
    if (!r.pass) failed++;
  }
  const skipped = results.filter(r => r.pass === null).length;
  process.stderr.write(`${results.length} assertion${results.length === 1 ? '' : 's'}: ${results.length - failed - skipped} passed, ${failed} failed`
    + (skipped ? `, ${skipped} skipped` : '') + '\n');
  return failed;
}

const engine = new SimEngine(diagram);

// A formula that does not parse, calls an unknown function or reads an
// undefined name evaluates to 0 as a whole, so a typo would quietly skew every
// number. Say so before running, and fail --check / --assert runs on it.
engine.reset();
const formulaProblems = diagramFormulaProblems(diagram, ['step', ...Object.keys(diagram.variables)]);
for (const p of formulaProblems) process.stderr.write(`formula ${p.where}: ${p.problem} (${p.formula}); it evaluates to 0\n`);
formulaRuntimeErrors.clear();
// Formulas that threw during the run, also counted as 0. Returns how many.
function reportRuntimeErrors() {
  const known = new Set(formulaProblems.map(p => p.formula.trim()));
  for (const [f, e] of formulaRuntimeErrors) if (!known.has(f)) process.stderr.write(`formula failed ${e.count} time${e.count === 1 ? '' : 's'} and counted as 0: ${f} (${e.message})\n`);
  return [...formulaRuntimeErrors.keys()].filter(f => !known.has(f)).length;
}
const tracked = [...diagram.nodes.values()].filter(n => n.type !== NodeType.SOURCE || n.limited);

// CLI runs start at reset, not the browser's Play (which can reroll
// variables). Sample every step, not history, which thins after 600 samples.
function singleSteps(run, visit) {
  run.reset();
  // Match Try settings and batch runs. A goal can already hold in the
  // reset sample; taking even one step would invent a shared observation.
  run._checkEnd();
  visit();
  while (run.step < opts.steps && !run.ended) {
    run.doStep();
    visit();
  }
}

if (opts.compare) {
  if (formulaProblems.length) process.exit(2);
  const { name, from, to } = opts.compare;
  const trace = value => {
    const d = new Diagram();
    d.loadJSON(structuredClone({ ...json, params: { ...json.params, [name]: value } }));
    const run = new SimEngine(d), dice = [];
    const values = new Map(tracked.map(n => [n.id, []]));
    singleSteps(run, () => {
      dice.push(run._rng);
      for (const [id, series] of values) series.push(d.nodes.get(id).chartValue);
    });
    if (reportRuntimeErrors()) process.exit(2);
    return { values, dice, last: run.step, ended: Boolean(run.ended) };
  };
  const a = trace(from), b = trace(to);
  const sharedThrough = Math.min(a.last, b.last);
  const randomSplit = a.dice.findIndex((value, i) => i <= sharedThrough && value !== b.dice[i]);
  const nodes = tracked.map(({ id, label, type }) => {
    const gap = runGap(a, b, id), diff = compareRuns(a, b, id);
    const at = step => ({ step, from: a.values.get(id)[step], to: b.values.get(id)[step] });
    return {
      id, label, type, firstDifference: gap && at(gap.first), lastDifference: gap && at(gap.last),
      sustainedAgreementFrom: diff.same, lastShared: at(sharedThrough),
    };
  });
  const end = run => ({ step: run.last, goalReached: run.ended });
  console.log(JSON.stringify({
    seed: diagram.seed, steps: opts.steps, overrides: opts.params, parameter: opts.compare,
    fromEnd: end(a), toEnd: end(b), sharedThrough,
    resampledOnRun: diagram.customVars.filter(v => v.update === 'play' && v.kind !== 'series').map(v => v.name),
    firstRandomStateDifference: randomSplit < 0 ? null : randomSplit,
    nodes,
  }, null, 2));
  return;
}

// --why "Node@step": resolve specs up front so typos fail before a long run.
if (opts.whys.length && opts.runs > 1) fail('--why needs a single run (drop --runs)');
const whySpecs = opts.whys.map(spec => {
  const m = String(spec || '').match(/^(.*?)(?:@(\d+))?$/);
  const label = (m[1] || '').trim();
  const node = [...diagram.nodes.values()].find(n => (n.label || n.type) === label);
  if (!node) {
    fail(`--why: no node labeled "${label}". Nodes: `
      + [...diagram.nodes.values()].map(n => n.label || n.type).join(', '));
  }
  return { node, step: m[2] !== undefined ? parseInt(m[2], 10) : null, spec };
});

// A resource's name, as the app shows it; the hex stands in for the swatch.
const resourceName = g => resourceLabel(g, true);

function reportSinks() {
  const rep = faucetSinkReport(diagram, engine.ledger, engine.step);
  const fmt = v => (Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 100) / 100));
  const signed = v => (v > 0 ? '+' : '') + fmt(v);
  const pct = v => `${Math.round(v * 100)}%`;
  process.stderr.write(`Faucets and sinks over ${engine.step} steps (per step, share)\n`);
  if (!rep.length) process.stderr.write('  nothing entered or left the economy\n');
  for (const g of rep) {
    process.stderr.write(`${resourceName(g)}\n`);
    if (g.faucets.length) process.stderr.write('  Faucets\n');
    for (const f of g.faucets) process.stderr.write(`    ${signed(f.perStep).padStart(8)}  ${pct(f.share).padStart(4)}  ${f.label}\n`);
    if (g.sinks.length) process.stderr.write('  Sinks\n');
    for (const f of g.sinks) process.stderr.write(`    ${signed(-f.perStep).padStart(8)}  ${pct(f.share).padStart(4)}  ${f.label}\n`);
    const trend = g.net > 0 ? 'inflating' : g.net < 0 ? 'deflating' : 'balanced';
    process.stderr.write(`  Net ${signed(g.netPerStep)} per step (${trend})\n`);
  }
}

function reportWhy() {
  const hist = engine.history;
  const fmt = v => (Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 100) / 100));
  const signed = v => (v > 0 ? '+' : '') + fmt(v);
  for (const { node, step } of whySpecs) {
    const want = step == null ? hist[hist.length - 1].step : step;
    let index = 0;
    for (let i = 0; i < hist.length; i++) {
      if (Math.abs(hist[i].step - want) < Math.abs(hist[index].step - want)) index = i;
    }
    const a = attributeChange(diagram, hist, node.id, index);
    if (!a) continue;
    if (a.initial) {
      process.stderr.write(`why ${a.label}: starts at ${fmt(a.to)} at step 0 (before transfers)\n`);
      continue;
    }
    process.stderr.write(`why ${a.label}: step ${a.fromStep} -> ${a.toStep}, `
      + `${fmt(a.from)} -> ${fmt(a.to)} (delta ${signed(a.delta)})\n`);
    if (a.register) {
      process.stderr.write('  register: recomputed from its formula each step\n');
      continue;
    }
    if (!a.entries.length && a.residual === 0) {
      process.stderr.write('  no change across this span\n');
      continue;
    }
    const pad = s => s.padStart(8);
    for (const e of a.entries) process.stderr.write(`  ${pad(signed(e.amount))}  ${e.label} (${e.kind})\n`);
    if (a.residual !== 0) process.stderr.write(`  ${pad(signed(a.residual))}  internal changes\n`);
  }
}

if (opts.sweep2) {
  // A grid over two params, every cell on one seed, so the corners pair run
  // by run and the interaction is measured on shared luck.
  if (parsedAsserts.length) fail('--sweep does not check assertions; check one value with --param instead');
  const A = opts.sweep, B = opts.sweep2;
  const seed = json.seed ? String(json.seed) : Math.random().toString(36).slice(2, 10);
  const r12 = v => Number(v.toPrecision(12));
  const grid = A.values.map(a => B.values.map(b => engine.runMonteCarlo(opts.runs, opts.steps,
    { seed, baseJSON: { ...json, params: { ...json.params, [A.name]: a, [B.name]: b } } })));
  const cells = grid.flat();
  const nodes = cells[0].nodes;
  const goal = cells.some(r => r.endStep);
  const goalP50 = res => (res.endBy ? res.endBy.p50 : null);
  const marks = markMetrics(cells[0]);
  if (opts.csv) {
    process.stdout.write([csvCell(A.name), csvCell(B.name), ...nodes.flatMap(n => ['mean', 'lo', 'hi'].map(k => csvCell(`${n.label || n.type}_${k}`))),
      ...(goal ? ['goal_rate', 'goal_p50'] : []), ...marks.map(m => csvCell(m.label))].join(',') + '\n');
    A.values.forEach((a, i) => B.values.forEach((b, j) => {
      const res = grid[i][j];
      process.stdout.write([r12(a), r12(b), ...res.nodes.flatMap(n => [n.mean, n.lo, n.hi]),
        ...(goal ? [res.endedRate, goalP50(res) ?? ''] : []), ...marks.map(m => m.stat(res).mean)].join(',') + '\n');
    }));
  } else {
    const print = t => {
      const w = t[0].map((_, c) => Math.max(...t.map(r => r[c].length)));
      process.stdout.write(t.map(r => r.map((x, c) => (c ? x.padStart(w[c] + 2) : x.padEnd(w[c]))).join('')).join('\n') + '\n');
    };
    const table = (title, f) => {
      process.stdout.write(`\n${title}\n`);
      print([[`${A.name} \\ ${B.name}`, ...B.values.map(b => String(r12(b)))],
        ...A.values.map((a, i) => [String(r12(a)), ...B.values.map((_, j) => f(grid[i][j]))])]);
    };
    process.stdout.write(`${opts.runs} runs x ${opts.steps} steps per cell (seed ${seed}); mean per cell, ${A.name} down, ${B.name} across\n`);
    nodes.forEach((n, k) => table(n.label || n.type, res => fmtStat(res.nodes[k].mean)));
    if (goal) {
      table('Goal reached (%)', res => fmtStat(res.endedRate * 100));
      table('Steps to goal (median)', res => (goalP50(res) != null ? String(goalP50(res)) : `>${res.maxSteps}`));
    }
    for (const m of marks) table(m.label, res => fmtStat(m.stat(res).mean));
    // A's effect at B's last value minus its effect at B's first, run by run.
    const [lo, hi, blo, bhi] = [0, A.values.length - 1, 0, B.values.length - 1];
    const hits = res => res.endNodes.map(e => (e != null ? 100 : 0));
    const inter = of => fmtDiff(interaction(of(grid[lo][blo]), of(grid[hi][blo]), of(grid[lo][bhi]), of(grid[hi][bhi])));
    const fa = v => String(r12(v));
    process.stdout.write(`\nInteraction at the corners, run by run; mean and 95% interval, * = clear at 95%\n`
      + `(the change from ${A.name}=${fa(A.values[lo])} to ${fa(A.values[hi])} when ${B.name}=${fa(B.values[bhi])}, minus that change when ${B.name}=${fa(B.values[blo])};\n`
      + ' 0 means the two params simply add up)\n\n');
    print([...nodes.map((n, k) => [n.label || n.type, inter(res => res.nodes[k].samples)]),
      ...(goal ? [['Goal reached (%)', inter(hits)],
        [`Steps to goal (capped at ${opts.steps})`, inter(res => res.endAt.map(e => (e == null ? opts.steps : e)))]] : []),
      ...marks.map(m => [m.label, inter(m.of)])]);
  }
  process.exit(reportRuntimeErrors() > 0 ? 2 : 0);
}
if (opts.sweep) {
  // One seed for every value (common random numbers), so a difference between
  // two rows comes from the parameter, not from different luck.
  if (parsedAsserts.length) fail('--sweep does not check assertions; check one value with --param instead');
  const { name, values } = opts.sweep;
  const seed = json.seed ? String(json.seed) : Math.random().toString(36).slice(2, 10);
  const rows = values.map(v => ({ v: Number(v.toPrecision(12)), res: engine.runMonteCarlo(opts.runs, opts.steps,
    { seed, baseJSON: { ...json, params: { ...json.params, [name]: v } } }) }));
  const nodes = rows[0].res.nodes;
  // Median goal step over all runs, when any value's runs reached the goal.
  const goal = rows.some(r => r.res.endStep);
  const goalP50 = res => (res.endBy ? res.endBy.p50 : null);
  // Several goals: one share-of-runs column each.
  const split = rows[0].res.goals.length > 1 ? rows[0].res.goals : [];
  const tie = split.length && rows.some(r => r.res.tieRate);
  const marks = markMetrics(rows[0].res);
  // --sinks: each resource's net per step (faucets minus sinks) per value.
  const net = opts.sinks ? sweepFlows(rows.map(r => r.res)) : [];
  if (opts.csv) {
    const header = [csvCell(name), ...nodes.flatMap(n => ['mean', 'lo', 'hi'].map(k => csvCell(`${n.label || n.type}_${k}`))),
      ...(goal ? ['goal_p50'] : []), ...split.map(g => csvCell(`${g.label}_rate`)), ...(tie ? ['tie_rate'] : []),
      ...marks.flatMap(m => ['mean', 'lo', 'hi'].map(k => csvCell(`${m.label}_${k}`))),
      ...net.flatMap(f => ['mean', 'lo', 'hi'].map(k => csvCell(`net_${resourceName(f)}_${k}`)))];
    process.stdout.write(header.join(',') + '\n');
    rows.forEach(({ v, res }, ri) => {
      process.stdout.write([v, ...res.nodes.flatMap(n => [n.mean, n.lo, n.hi]), ...(goal ? [goalP50(res) ?? ''] : []), ...res.goals.slice(0, split.length).map(g => g.rate), ...(tie ? [res.tieRate] : []),
        ...marks.flatMap(m => { const s = m.stat(res); return [s.mean, s.lo, s.hi]; }),
        ...net.flatMap(f => [f.cells[ri].mean, f.cells[ri].lo, f.cells[ri].hi])].join(',') + '\n');
    });
  } else {
    process.stdout.write(`${opts.runs} runs x ${opts.steps} steps per value (seed ${seed}); mean and 95% interval\n\n`);
    const table = [[name, ...nodes.map(n => n.label || n.type), ...(goal ? ['goal median'] : []), ...split.map(g => `${g.label} %`), ...(tie ? ['tie %'] : [])],
      ...rows.map(({ v, res }) => [String(v), ...res.nodes.map(n => `${fmtStat(n.mean)} (${fmtStat(n.lo)}..${fmtStat(n.hi)})`),
        ...(goal ? [goalP50(res) != null ? String(goalP50(res)) : `>${res.maxSteps}`] : []),
        ...res.goals.slice(0, split.length).map(g => `${fmtStat(g.rate * 100)}%`),
        ...(tie ? [`${fmtStat(res.tieRate * 100)}%`] : [])])];
    const print = t => {
      const w = t[0].map((_, c) => Math.max(...t.map(r => r[c].length)));
      process.stdout.write(t.map(r => r.map((x, c) => c ? x.padStart(w[c] + 2) : x.padEnd(w[c])).join('')).join('\n') + '\n');
    };
    print(table);
    // Run r had the same seed at every value, so each value pairs with the
    // first run by run: the luck they share cancels out.
    const hits = (res, id) => res.endNodes.map(e => (id == null ? e != null : e === id) ? 100 : 0);
    const base = rows[0];
    process.stdout.write(`\nDifference from ${name}=${base.v}, run by run; mean and 95% interval, * = clear at 95%\n`
      + `(${goal ? 'goals in percentage points; ' : ''}with many cells, about 1 in 20 unchanged ones is marked by chance)\n\n`);
    print([[name, ...nodes.map(n => n.label || n.type), ...(goal ? ['goal %'] : []), ...split.map(g => `${g.label} %`)],
      ...rows.slice(1).map(({ v, res }) => [String(v),
        ...res.nodes.map((n, i) => fmtDiff(pairedDiff(base.res.nodes[i].samples, n.samples))),
        ...(goal ? [fmtDiff(pairedDiff(hits(base.res), hits(res)))] : []),
        ...split.map(g => fmtDiff(pairedDiff(hits(base.res, g.id), hits(res, g.id))))])]);
    if (marks.length) {
      // One row per measure: their names are long, and there are three a milestone.
      const head = ['milestone', ...rows.map(({ v }) => `${name}=${v}`)];
      process.stdout.write('\nMilestones; mean and 95% interval\n\n');
      print([head, ...marks.map(m => [m.label, ...rows.map(({ res }) => { const s = m.stat(res); return `${fmtStat(s.mean)} (${fmtStat(s.lo)}..${fmtStat(s.hi)})`; })])]);
      process.stdout.write(`\nMilestones, difference from ${name}=${base.v}, run by run\n\n`);
      print([head.filter((_, i) => i !== 1), ...marks.map(m => [m.label, ...rows.slice(1).map(({ res }) => fmtDiff(pairedDiff(m.of(base.res), m.of(res))))])]);
    }
    if (net.length) {
      process.stdout.write('\nNet per step (faucets minus sinks); mean and 95% interval, * = clear at 95%\n\n');
      print([[name, ...net.map(resourceName)], ...rows.map(({ v }, ri) => [String(v), ...net.map(f => fmtDiff(f.cells[ri]))])]);
      process.stdout.write(`\nNet per step, difference from ${name}=${base.v}, run by run\n\n`);
      print([[name, ...net.map(resourceName)], ...rows.slice(1).map(({ v }, ri) => [String(v),
        ...net.map(f => fmtDiff(pairedDiff(f.cells[0].samples, f.cells[ri + 1].samples)))])]);
      process.stdout.write('\nBalanced (net per step crosses 0), straight line between the two values either side\n\n');
      const vals = rows.map(r => r.v), w = Math.max(...net.map(f => resourceName(f).length));
      for (const f of net) process.stdout.write(`${resourceName(f).padEnd(w)}  ${balanceText(name, vals, f.cells)}\n`);
    } else if (opts.sinks) process.stdout.write('\nNet per step: nothing entered or left the economy\n');
  }
  process.exit(reportRuntimeErrors() > 0 ? 2 : 0);
}
if (opts.find) {
  if (opts.sweep || opts.sensitivity) fail('--find does not combine with --sweep or --sensitivity; run them one at a time');
  if (parsedAsserts.length) fail('--find does not check assertions; check one value with --param instead');
  const { name, from, to, step } = opts.find, { what, op, target } = opts.target;
  const seed = json.seed ? String(json.seed) : Math.random().toString(36).slice(2, 10);
  const batch = v => engine.runMonteCarlo(opts.runs, opts.steps, { seed, baseJSON: { ...json, params: { ...json.params, [name]: v } } });
  const measures = sensitivityRows(batch(json.params[name]), opts.steps), key = s => s.toLowerCase().replace(/\s+/g, ' ');
  const hit = measures.filter(m => key(m.label) === key(what)), near = hit.length ? hit : measures.filter(m => key(m.label).startsWith(key(what)));
  if (near.length !== 1) fail(`--target: ${near.length ? 'several measures start' : 'no measure starts'} with "${what}". Measures: ${measures.map(m => m.label).join('; ')}`);
  const search = seekTarget({ from, to, step, current: json.params[name], op, target });
  let s = search.next();
  while (!s.done) s = search.next(near[0].stat(batch(s.value)));
  const r = s.value, line = (k, p) => [k, String(p.value), fmtStat(p.stat.mean), `${fmtStat(p.stat.lo)}..${fmtStat(p.stat.hi)}`];
  if (opts.csv) {
    process.stdout.write(`${csvCell(name)},mean,lo,hi\n` + r.points.map(p => [p.value, p.stat.mean, p.stat.lo, p.stat.hi].join(',')).join('\n') + '\n');
  } else {
    process.stdout.write(`${near[0].label} ${op} ${target}, by changing ${name} from ${from} to ${to}; ${opts.runs} runs x ${opts.steps} steps per value (seed ${seed})\n`);
    if (!r.just) process.stdout.write('No value tried gets there\n');
    else if (!r.just.edges) process.stdout.write('Every value tried gets there\n');
    else if (r.just.edges > 1) process.stdout.write('Met in more than one place; this is the one nearest the current value\n');
    const t = [['', name, 'mean', '95% interval'], ...(r.just ? [line('just meets it', r.just)] : [line('closest', r.closest)]), ...(r.clear ? [line('clearly meets it', r.clear)] : []),
      ...(r.now ? [line('current', { value: json.params[name], stat: r.now })] : []), ...r.points.map(p => line('tried', p))];
    const w = t[0].map((_, c) => Math.max(...t.map(x => x[c].length)));
    process.stdout.write('\n' + t.map(x => x.map((v, c) => (c ? v.padStart(w[c] + 2) : v.padEnd(w[c]))).join('')).join('\n') + '\n');
  }
  process.exit(reportRuntimeErrors() > 0 || !r.just ? 2 : 0);
}
if (opts.sensitivity) {
  // Every batch uses one seed (common random numbers), so each run's
  // high - low pairs up and the luck they share cancels out.
  if (opts.sweep) fail('--sensitivity and --sweep do not combine; run them one at a time');
  if (opts.runs < 2) fail('--sensitivity needs --runs 2 or more to tell an effect from chance');
  if (parsedAsserts.length) fail('--sensitivity does not check assertions; check one value with --param instead');
  const seed = json.seed ? String(json.seed) : Math.random().toString(36).slice(2, 10);
  const delta = opts.sensitivity / 100;
  const all = Object.entries(json.params || {});
  const params = all.filter(([, v]) => isFinite(v) && v !== 0);
  const skipped = all.filter(([, v]) => !(isFinite(v) && v !== 0)).map(([k]) => k);
  if (!params.length) fail('--sensitivity: no non-zero params to nudge');
  const batch = p => engine.runMonteCarlo(opts.runs, opts.steps, { seed, baseJSON: { ...json, params: { ...json.params, ...p } } });
  const base = batch({});
  const rows = sensitivityRows(base, opts.steps);
  const baseline = rows.map(r => { const v = r.of(base); return v.reduce((t, x) => t + x, 0) / v.length; });
  const matrix = params.map(([name, v]) => {
    const low = batch({ [name]: v * (1 - delta) }), high = batch({ [name]: v * (1 + delta) });
    return rows.map(r => elasticity(r.of(base), r.of(low), r.of(high), delta));
  });
  const names = params.map(([k]) => k);
  if (opts.csv) {
    const r4 = v => Math.round(v * 10000) / 10000;
    process.stdout.write(['row', 'baseline_mean', ...names.flatMap(p =>
      ['elasticity', 'elasticity_lo', 'elasticity_hi'].map(k => csvCell(`${k}:${p}`)))].join(',') + '\n');
    rows.forEach((r, i) => process.stdout.write([csvCell(r.label), r4(baseline[i]), ...matrix.flatMap(col =>
      (col[i] == null || !isFinite(col[i].e) ? ['', '', ''] : [r4(col[i].e), r4(col[i].lo), r4(col[i].hi)]))].join(',') + '\n'));
  } else {
    process.stdout.write(`Sensitivity: each param nudged ${opts.sensitivity}% down and up, ${opts.runs} runs x ${opts.steps} steps per batch (seed ${seed})\n`
      + 'Elasticity: % change in the row\'s mean per 1% change in the param; 95% interval; * = clear at 95%\n'
      + '(n/a: mean about 0; with many cells, about 1 in 20 unmoved ones is marked by chance)\n\n');
    const cell = c => (c == null || !isFinite(c.e) ? 'n/a'
      : `${fmtStat(c.e)} (${fmtStat(c.lo)}..${fmtStat(c.hi)})${c.clear ? ' *' : ''}`);
    const t = [['row', ...names], ...rows.map((r, i) => [r.label, ...matrix.map(col => cell(col[i]))])];
    const w = t[0].map((_, c) => Math.max(...t.map(r => r[c].length)));
    process.stdout.write(t.map(r => r.map((x, c) => (c ? x.padStart(w[c] + 2) : x.padEnd(w[c]))).join('')).join('\n') + '\n');
    const scores = sensitivityScores(matrix);
    const top = scores.reduce((b, s, p) => (s > scores[b] ? p : b), 0);
    process.stdout.write(scores[top] > 0
      ? `\nMost influential: ${names[top]} (mean clear |elasticity| ${fmtStat(scores[top])})\n`
      : '\nNo param clearly moved any row; more runs may show an effect\n');
    if (skipped.length) process.stdout.write(`Skipped (value 0): ${skipped.join(', ')}\n`);
  }
  process.exit(reportRuntimeErrors() > 0 ? 2 : 0);
}
if (opts.runs === 1) {
  const checker = parsedAsserts.length ? new AssertionChecker(parsedAsserts) : null;
  const header = ['step', ...tracked.map(n => csvCell(n.label || n.type))];
  process.stdout.write(header.join(',') + '\n');
  singleSteps(engine, () => {
    if (checker) checker.check(engine);
    process.stdout.write([engine.step, ...tracked.map(n => n.chartValue)].join(',') + '\n');
  });
  SimRandom.seed(null);
  if (engine.ended) {
    process.stderr.write(engine.ended.tied
      ? `Goals tied at step ${engine.ended.step}: ${engine.ended.tied.map(t => t.label).join(', ')}\n`
      : `Goal reached: ${engine.ended.label} at step ${engine.ended.step}\n`);
  }
  if (whySpecs.length) reportWhy();
  if (opts.sinks) reportSinks();
  const broken = reportRuntimeErrors() + formulaProblems.length;
  if (checker) {
    const failed = reportAssertions(checker.finish(engine));
    if (failed > 0 || broken > 0) process.exit(2);
  }
} else {
  // Monte Carlo → stats table (or raw per-run CSV with --csv), with
  // assertions checked inside every trial when any were given.
  const checkers = new Map();
  const runResults = [];
  const mcOpts = { seed: opts.seed };
  if (parsedAsserts.length) {
    mcOpts.perStep = (eng, r) => {
      if (!checkers.has(r)) checkers.set(r, new AssertionChecker(parsedAsserts));
      checkers.get(r).check(eng);
    };
    mcOpts.onTrialEnd = (eng, r) => {
      runResults[r] = checkers.get(r).finish(eng);
      checkers.delete(r);
    };
  }
  // --bands: every tracked value at every step of every run, for the spread
  // over time rather than only at the end.
  const bands = [];
  if (opts.bands) {
    const ids = tracked.map(n => n.id);
    const check = mcOpts.perStep;
    mcOpts.perStep = (eng, r) => {
      if (check) check(eng, r);
      const at = bands[eng.step] || (bands[eng.step] = ids.map(() => []));
      ids.forEach((id, i) => { const n = eng.diagram.nodes.get(id); at[i][r] = n ? n.chartValue : 0; });
    };
  }
  const res = engine.runMonteCarlo(opts.runs, opts.steps, mcOpts);
  if (opts.bands) {
    const names = tracked.map(n => n.label || n.type);
    process.stdout.write(['step', ...names.flatMap(l => ['mean', 'p10', 'p50', 'p90'].map(k => csvCell(`${l}_${k}`)))].join(',') + '\n');
    const last = tracked.map(() => []);
    bands.forEach((at, step) => {
      const cells = at.map((vals, i) => {
        for (let r = 0; r < res.runs; r++) if (vals[r] === undefined) vals[r] = last[i][r]; else last[i][r] = vals[r];
        const s = vals.filter(v => v !== undefined).sort((a, b) => a - b);
        return [s.reduce((t, v) => t + v, 0) / s.length, ...[0.1, 0.5, 0.9].map(p => quantile(s, p))];
      });
      process.stdout.write([step, ...cells.flat()].join(',') + '\n');
    });
  } else if (opts.csv) {
    const header = ['run', ...res.nodes.map(n => csvCell(n.label || n.type))];
    process.stdout.write(header.join(',') + '\n');
    for (let r = 0; r < res.runs; r++) {
      process.stdout.write([r + 1, ...res.nodes.map(n => n.samples[r] ?? '')].join(',') + '\n');
    }
  } else {
    process.stdout.write(`${res.runs} runs x ${res.maxSteps} steps`
      + (res.seed ? ` (seed ${res.seed})` : '') + '\n');
    if (res.endStep) {
      process.stdout.write(goalSummary(res) + '\n');
    }
    // 95% interval: where the true mean lies; more runs narrow it.
    const interval = n => { const { text, note } = meanReadout(n, res.drew); return text.replace(' to ', '..') + (note && ` (${note})`); };
    const rows = [['node', 'mean', '95% interval', 'sd', 'min', 'p10', 'p50', 'p90', 'max'],
      ...res.nodes.map(n => [n.label || n.type, fmtStat(n.mean), interval(n),
        ...['sd', 'min', 'p10', 'p50', 'p90', 'max'].map(k => fmtStat(n[k]))])];
    for (const t of [rows, ...(res.marks.length ? [[MARK_COLUMNS, ...markRows(res)]] : [])]) {
      const w = t[0].map((_, c) => Math.max(...t.map(r => r[c].length)));
      process.stdout.write('\n' + t.map(r => r.map((v, c) => c ? v.padStart(w[c] + 2) : v.padEnd(w[c])).join('')).join('\n') + '\n');
    }
  }
  if (opts.sinks) {
    process.stderr.write(`Net per step over ${res.runs} runs (faucets minus sinks); mean and 95% interval, * = clear at 95%\n`);
    if (!res.flows.length) process.stderr.write('  nothing entered or left the economy\n');
    const names = res.flows.map(resourceName);
    const w = Math.max(0, ...names.map(n => n.length));
    res.flows.forEach((f, i) => {
      const trend = f.sign > 0 ? 'inflating' : f.sign < 0 ? 'deflating' : 'could be either';
      process.stderr.write(`${names[i].padEnd(w)}  ${fmtDiff(f)}  ${trend}\n`);
    });
  }
  const broken = reportRuntimeErrors() + formulaProblems.length;
  if (parsedAsserts.length) {
    // Per-assertion tally across every run, then the all-assertions pass rate.
    let cleanRuns = 0;
    const failCounts = parsedAsserts.map(() => 0);
    const firstFail = parsedAsserts.map(() => null);
    for (let r = 0; r < runResults.length; r++) {
      const results = runResults[r] || [];
      let clean = true;
      results.forEach((res2, i) => {
        if (res2.pass === null) return;
        if (!res2.pass) {
          clean = false;
          failCounts[i]++;
          if (!firstFail[i]) firstFail[i] = { run: r + 1, detail: res2.detail };
        }
      });
      if (clean) cleanRuns++;
    }
    for (let i = 0; i < parsedAsserts.length; i++) {
      if (parsedAsserts[i].quant === 'average') continue;
      const fails = failCounts[i];
      const mark = passMark(fails === 0);
      const where = fails > 0 ? ` (${fails}/${opts.runs} runs, first: run ${firstFail[i].run}, ${firstFail[i].detail})` : '';
      process.stderr.write(`assert  ${mark}  ${parsedAsserts[i].src}${where}\n`);
    }
    const averages = summarizeAverages(parsedAsserts, runResults);
    for (const a of averages) process.stderr.write(`assert  ${passMark(a.pass)}  ${a.src} (${a.detail})\n`);
    const rate = (cleanRuns / opts.runs) * 100;
    const ok = rate >= opts.passRate && averages.every(a => a.pass);
    if (parsedAsserts.some(a => a.quant !== 'average')) {
      process.stderr.write(`${cleanRuns}/${opts.runs} runs passed every assertion (${rate.toFixed(1)}%, required ${opts.passRate}%)\n`);
    }
    if (!ok || broken > 0) process.exit(2);
  }
}
