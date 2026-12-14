// Economy-as-code: design assertions.
//
// An assertion is a temporal check over a simulation run, written as a
// quantifier plus a formula in the same expression language rates and
// registers use (math.js when loaded, legacy JS fallback otherwise):
//
//   always gold < 500              holds at every step (including step 0)
//   never wood == 0                inverse of always
//   eventually score >= 100        true at one or more steps
//   at end: widgets > 50           true at the final step
//   at step 25: queue <= 3         true at exactly step 25
//   widgets > 50                   bare expression = at end
//
// The colon after a quantifier is optional. Identifiers in scope, later
// entries overriding earlier ones on a name clash:
//   1. every node's label, sanitized to an identifier (spaces and other
//      symbols become _, a leading digit gets a _ prefix; duplicate labels
//      get _2, _3, … in declaration order), valued at the node's chart value
//      (pool contents, drain total, source produced-if-limited, register
//      value, trader trades)
//   2. everything in diagram.variables (params, custom variables, state-
//      connection names, register labels)
//   3. step, the current step number
//
// DOM-free (loaded by the browser, cli.js and test/run.js; must come after
// model.js, which provides evalFormula/validateFormula/unknownFormulaNames).

/* exported parseAssertion, AssertionChecker, assertionScope */

function _assertIdent(label, fallback) {
  let s = String(label == null ? '' : label).trim().replace(/[^A-Za-z0-9_$]+/g, '_').replace(/^_+|_+$/g, '');
  if (!s) s = fallback;
  if (/^[0-9]/.test(s)) s = '_' + s;
  return s;
}

// The identifier scope described above, for one engine at its current step.
function assertionScope(engine) {
  const scope = {};
  const seen = new Map();
  for (const n of engine.diagram.nodes.values()) {
    let key = _assertIdent(n.label, n.type);
    const count = (seen.get(key) || 0) + 1;
    seen.set(key, count);
    if (count > 1) key = `${key}_${count}`;
    const v = n.chartValue;
    scope[key] = isFinite(v) ? v : 0;
  }
  for (const [k, v] of Object.entries(engine.diagram.variables || {})) {
    if (typeof v === 'number' && isFinite(v)) scope[k] = v;
  }
  scope.step = engine.step;
  return scope;
}

// Parse one assertion string. Returns { quant, atStep, expr, src }.
// quant: 'always' | 'never' | 'eventually' | 'end' | 'step'.
// Throws on an unknown form or an expression neither evaluator can parse.
function parseAssertion(src) {
  const s = String(src || '').trim();
  if (!s) throw new Error('empty assertion');
  // A quantifier with nothing after it would otherwise parse as an end check
  // on a variable named after the keyword.
  if (/^(always|never|eventually|on\s+average|at\s+end|at\s+step\s+\d+)\s*:?$/i.test(s)) {
    throw new Error(`assertion "${s}" has no expression`);
  }
  // A leading word followed by more formula is an unknown quantifier, which
  // math.js would otherwise read as an implicit product (sometimes * x > 3).
  const lead = s.match(/^([A-Za-z]+)\s*:?\s+[A-Za-z_(]/);
  if (lead && !/^(always|never|eventually|on|at|not)$/i.test(lead[1])) {
    throw new Error(`unknown quantifier "${lead[1]}". Use always, never, eventually, at end or at step N`);
  }
  let quant = 'end', atStep = null, expr = s, target = null;

  let m;
  if ((m = s.match(/^on\s+average\s*:?\s*(.+)$/i))) {
    // The exact value follows the last lone '=' (not ==, <=, >= or !=).
    const eq = m[1].match(/^(.+?)(?<![=<>!])=(?!=)\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*$/i);
    if (!eq) throw new Error(`"${s}" needs an exact value: on average: <expression> = <number>`);
    quant = 'average';
    expr = eq[1];
    target = Number(eq[2]);
  } else if ((m = s.match(/^(always|never|eventually)\s*:?\s+(.+)$/i))) {
    quant = m[1].toLowerCase();
    expr = m[2];
  } else if ((m = s.match(/^at\s+end\s*:?\s*(.+)$/i))) {
    quant = 'end';
    expr = m[1];
  } else if ((m = s.match(/^at\s+step\s+(\d+)\s*:?\s*(.+)$/i))) {
    quant = 'step';
    atStep = parseInt(m[1], 10);
    expr = m[2];
  }
  expr = expr.trim();
  if (!expr) throw new Error(`assertion "${s}" has no expression`);
  if (typeof validateFormula === 'function' && !validateFormula(expr)) {
    throw new Error(`assertion expression does not parse: ${expr}`);
  }
  return { quant, atStep, expr, target, src: s };
}

// Checks a list of parsed assertions over one run. Call check(engine) at
// step 0 (right after reset) and again after every doStep; call finish(engine)
// when the run ends to get results:
//   [{ src, quant, pass, failStep, detail }]
class AssertionChecker {
  constructor(parsed) {
    this.assertions = parsed;
    this._state = parsed.map(() => ({ failStep: null, met: false, metStep: null, sawStep: false, last: false }));
    this._names = new Set();   // every name the scope offered during the run
  }

  check(engine) {
    const scope = assertionScope(engine);
    for (const k of Object.keys(scope)) this._names.add(k);
    const step = engine.step;
    for (let i = 0; i < this.assertions.length; i++) {
      const a = this.assertions[i], st = this._state[i];
      // 'step' assertions only evaluate at their step; everything else, every step.
      if (a.quant === 'step' && step !== a.atStep) continue;
      const truthy = evalFormula(a.expr, scope) !== 0;
      if (a.quant === 'always' && !truthy && st.failStep === null) st.failStep = step;
      else if (a.quant === 'never' && truthy && st.failStep === null) st.failStep = step;
      else if (a.quant === 'eventually' && truthy && !st.met) { st.met = true; st.metStep = step; }
      else if (a.quant === 'step') { st.sawStep = true; st.last = truthy; }
      else if (a.quant === 'end') st.last = truthy;
      else if (a.quant === 'average') st.value = evalFormula(a.expr, scope);
    }
  }

  finish(engine) {
    return this.assertions.map((a, i) => {
      const st = this._state[i];
      // A name nothing defines makes the formula evaluate to 0 every step, so
      // `never typo > 5` would pass. Report it as a failure instead.
      const unknown = typeof unknownFormulaNames === 'function' ? unknownFormulaNames(a.expr, this._names) : [];
      if (unknown.length) {
        return { src: a.src, quant: a.quant, pass: false, failStep: null,
          detail: `unknown name ${unknown.join(', ')} (not a node, variable or step)` };
      }
      let pass, detail = '';
      // One run cannot judge an average: it reports its end value for the batch.
      if (a.quant === 'average') {
        return { src: a.src, quant: a.quant, pass: null, failStep: null, value: st.value,
          detail: 'needs a batch of runs to judge an average' };
      }
      if (a.quant === 'always' || a.quant === 'never') {
        pass = st.failStep === null;
        if (!pass) detail = `violated at step ${st.failStep}`;
      } else if (a.quant === 'eventually') {
        pass = st.met;
        detail = pass ? `first true at step ${st.metStep}` : `never true in ${engine.step} steps`;
      } else if (a.quant === 'step') {
        if (!st.sawStep) { pass = false; detail = `run ended at step ${engine.step}, before step ${a.atStep}`; }
        else { pass = st.last; if (!pass) detail = `false at step ${a.atStep}`; }
      } else {
        pass = st.last;
        if (!pass) detail = `false at final step ${engine.step}`;
      }
      return { src: a.src, quant: a.quant, pass, failStep: st.failStep, detail };
    });
  }
}

// Judges every 'on average' check over a batch. perRun[r] is the finish() list
// of run r. The exact value passes when it lies inside the 99.9% interval of
// the batch mean: Wilson when every run gave 0 or 1 (a share of runs), else
// mean +/- t*sd/sqrt(n) (Student t). Expect about 1 false alarm in 1000 correct
// checks once the batch mean is close to normal; skewed values need more runs.
const AVERAGE_Z = 3.2905267;
function summarizeAverages(parsed, perRun) {
  const out = [];
  parsed.forEach((a, i) => {
    if (a.quant !== 'average') return;
    const xs = perRun.map(res => res && res[i] && res[i].value).filter(v => typeof v === 'number' && isFinite(v));
    const n = xs.length;
    if (!n) { out.push({ src: a.src, target: a.target, n, pass: false, detail: 'no run produced a value' }); return; }
    const { mean, sd, lo, hi, wilson } = meanInterval(xs, AVERAGE_Z);
    // Every run gave the same value, so the batch cannot measure any spread: a
    // truly constant value fails correctly, but so does a rare outcome no run hit.
    const same = n > 1 && sd === 0;
    // A tiny tolerance keeps a constant expression equal to its value.
    const eps = 1e-9 * Math.max(1, Math.abs(a.target));
    const pass = a.target >= lo - eps && a.target <= hi + eps;
    const r = (v) => Number(v.toPrecision(6));
    // A pass only means the value fits a wide interval when the batch is small:
    // a 1% drop "passes" = 0.03 at 100 runs. Flag intervals wider than ±25% of
    // the value, with the runs that would narrow them (width shrinks as 1/√n).
    const half = (hi - lo) / 2, want = 0.25 * Math.abs(a.target);
    const weak = pass && want > 0 && half > want;
    const suggestRuns = weak ? Number(Math.ceil(n * (half / want) ** 2).toPrecision(2)) : undefined;
    out.push({ src: a.src, target: a.target, n, mean: r(mean), lo: r(lo), hi: r(hi), wilson, pass, weak, suggestRuns,
      detail: `mean ${r(mean)}, 99.9% interval [${r(lo)}, ${r(hi)}] over ${n} runs`
        + (weak ? `; too few runs to tell, about ${suggestRuns} would narrow it to ±25%` : '')
        + (same && !pass ? `; every run gave ${r(mean)}, so if the value comes from a rare outcome, more runs may show it` : '') });
  });
  return out;
}
