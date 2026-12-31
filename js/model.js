const NodeType = {
  POOL: 'pool',
  SOURCE: 'source',
  DRAIN: 'drain',
  GATE: 'gate',
  CONVERTER: 'converter',
  REGISTER: 'register',
  DELAY: 'delay',
  QUEUE: 'queue',
  TRADER: 'trader',
};

const ConnectionType = {
  RESOURCE: 'resource',
  STATE: 'state',
};

const ActivationMode = {
  AUTOMATIC: 'automatic',
  PASSIVE: 'passive',
  INTERACTIVE: 'interactive',
  STARTING: 'starting',
};

const RateMode = {
  AVAILABLE: 'available',
  DRAW: 'draw',
  OVERFLOW: 'overflow',
  FIXED: 'fixed',
  DICE: 'dice',
  FORMULA: 'formula',
  DISTRIBUTION: 'distribution',
};

// ── Seedable RNG ────────────────────────────────────────────────────────────
// Every stochastic decision in the simulation (dice, distributions, chance %,
// probabilistic gates, custom variables) draws from SimRandom rather than
// Math.random directly, so a run can be made bit-for-bit reproducible by
// seeding. Unseeded it delegates to Math.random (which also keeps tests that
// stub Math.random working).
const SimRandom = {
  _fn: null, // null → delegate to Math.random
  _a: 0,     // mulberry32 state (32-bit), advanced on every seeded draw
  random() { return this._fn ? this._fn() : Math.random(); },
  // Seed with any string/number; null/'' clears back to Math.random.
  seed(s) {
    if (s == null || s === '') { this._fn = null; return; }
    // Hash the seed into a 32-bit state, then mulberry32 — small and fast,
    // with distribution quality more than adequate for game-economy sampling.
    let a = 0;
    const str = String(s);
    for (let i = 0; i < str.length; i++) a = ((a * 31) + str.charCodeAt(i)) >>> 0;
    if (a === 0) a = 0x9e3779b9;
    this.setState(a);
  },
  // Checkpoint support: the internal 32-bit state, so captureState /
  // restoreState can put a seeded stream back at its exact position.
  // null ↔ unseeded (Math.random has no position to save).
  getState() { return this._fn ? this._a : null; },
  setState(state) {
    if (state == null) { this._fn = null; return; }
    this._a = state >>> 0;
    const self = this;
    this._fn = function () {
      let a = self._a | 0; a = (a + 0x6d2b79f5) | 0;
      self._a = a;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  },
};

// Grey "uncolored" resource — used when a node holds resources without an
// explicit color (e.g. resources typed directly into the properties panel).
const DEFAULT_COLOR = '#9e9e9e';

// Type colors are muted on purpose: full color inside a node or on a wire is a
// resource, and the outline must not be mistaken for one.
const NODE_STROKE = {
  pool: '#669fe4', source: '#67aa72', drain: '#d16e72',
  gate: '#af7cc0', converter: '#dca557', register: '#94a3b8', delay: '#4fb9cc',
  queue: '#868ee4', trader: '#d2789d',
};

const VALID_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

// The metric names a queue publishes as variables (<Label>_waiting, ...). The
// engine publishes them and the editor lists them in formula scope; both use
// this so they cannot drift apart. A label with no identifier publishes none.
const QUEUE_METRICS = ['waiting', 'served', 'avgWait', 'maxWait', 'peak', 'balked', 'reneged'];
// Built-in resource icons: one filled path each on a 24x24 grid (even-odd
// fill), drawn in the resource's color. A type's `icon` is either one of these
// names or a user's own SVG as a base64 data URL. The canvas draws a custom
// SVG through <image>, where the browser runs no script and loads nothing
// external, so an uploaded file cannot act; only the size and the type are
// checked here.
const RESOURCE_ICONS = {
  coin:   'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zm0 2.5a7.5 7.5 0 1 1 0 15a7.5 7.5 0 1 1 0-15zM12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10z',
  gem:    'M7 3h10l4 6-9 12L3 9z',
  heart:  'M12 21s-9-5.5-9-11.5A4.8 4.8 0 0 1 12 6.6a4.8 4.8 0 0 1 9 2.9C21 15.5 12 21 12 21z',
  star:   'M12 2l3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8 5.7 21.4l1.5-7.1L1.8 9.4 9 8.6z',
  bolt:   'M13 2L4 14h7l-1 8 9-12h-7z',
  drop:   'M12 2s7 7.6 7 12.5a7 7 0 0 1-14 0C5 9.6 12 2 12 2z',
  flame:  'M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 1.5-5 3-6 0 2.2 1 3.5 2.5 3.5C11.5 8 10.5 5 12 2z',
  leaf:   'M4 20C4 10 10 4 20 4c0 10-6 16-16 16z',
  person: 'M12 3a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM4 21c0-4.4 3.6-8 8-8s8 3.6 8 8z',
  sword:  'M20 2h2v2L10.5 15.5l-2-2zM6 12.5l5.5 5.5-1.5 1.5-1.5-1.5L5 21.5 2.5 19 6 15.5 4.5 14z',
  shield: 'M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5z',
  crate:  'M3 7l9-4 9 4v10l-9 4-9-4z',
  ore:    'M4 17l3-8 5-4 6 3 2 9-6 3z',
  log:    'M3 8.5A3.5 3.5 0 0 1 6.5 5h11a3.5 3.5 0 0 1 0 7h-11A3.5 3.5 0 0 1 3 8.5zM3 16.5A3.5 3.5 0 0 1 6.5 13h11a3.5 3.5 0 0 1 0 7h-11A3.5 3.5 0 0 1 3 16.5z',
  key:    'M8 4a5 5 0 1 0 4.6 7H15v2h2v-2h1v3h2v-5h-7.4A5 5 0 0 0 8 4zm0 3a2 2 0 1 1 0 4a2 2 0 1 1 0-4z',
  potion: 'M9 2h6v2h-1v4.3l5 7.7A3.5 3.5 0 0 1 16 21H8a3.5 3.5 0 0 1-3-5l5-7.7V4H9z',
};
const RESOURCE_ICON_MAX = 16000; // characters of data URL; keeps share links short
// Why an icon value is unusable, or null when it is fine.
function resourceIconProblem(icon) {
  if (typeof icon !== 'string' || !icon) return 'icon is empty';
  if (Object.prototype.hasOwnProperty.call(RESOURCE_ICONS, icon)) return null;
  if (!icon.startsWith('data:image/svg+xml;base64,')) {
    return /^[a-z]+$/.test(icon) ? `no built-in icon named ${icon}` : 'icon must be a built-in name or an SVG file';
  }
  if (icon.length > RESOURCE_ICON_MAX) return `icon SVG is too large (over ${Math.round(RESOURCE_ICON_MAX * 0.75 / 1000)} KB)`;
  if (!/^[A-Za-z0-9+/]+=*$/.test(icon.slice(26))) return 'icon SVG data is damaged';
  return null;
}

function queueVarNames(label) {
  const base = String(label || '').trim().replace(/[^A-Za-z0-9_$]+/g, '_').replace(/^_+|_+$/g, '');
  return VALID_IDENT.test(base) ? QUEUE_METRICS.map(k => `${base}_${k}`) : [];
}

// Only unique pool labels can supply shorthand names. Never guess between
// "Fuel tank" and "Fuel_tank", or shadow an explicit model variable.
function poolReadings(d) {
  const pools = new Map(), taken = new Set(Object.keys(d.params || {}));
  for (const n of d.nodes.values()) {
    if (n.type === NodeType.REGISTER) taken.add(n.label);
    if (n.type !== NodeType.POOL) continue;
    const base = String(n.label || '').trim().replace(/[^A-Za-z0-9_$]+/g, '_').replace(/^_+|_+$/g, '');
    if (VALID_IDENT.test(base)) pools.set(base, pools.has(base) ? null : n);
  }
  for (const c of d.connections.values())
    if (c.type === ConnectionType.STATE) taken.add(c.variableName || c.label);
  for (const v of d.customVars || []) {
    taken.add(v.name);
    if (v.kind === 'table' || v.kind === 'series') for (const [name] of tableFields(v)) taken.add(name);
  }
  const readings = new Map();
  for (const [base, n] of pools) {
    if (!n) continue;
    if (!taken.has(base + '_value')) readings.set(base + '_value', { node: n, field: 'resources' });
    if (Number.isFinite(n.capacity) && !taken.has(base + '_capacity'))
      readings.set(base + '_capacity', { node: n, field: 'capacity' });
  }
  return readings;
}

// Safely evaluate a math expression against a set of variables.
//
// Formulas are evaluated with math.js when its bundle is loaded (the normal
// case in the browser, via vendor/math.min.js), which provides a rich, safe
// expression language: `^` power, ternaries (`a > 5 ? 10 : 0`), comparisons,
// round/floor/ceil/abs/min/max/sqrt/log/exp/mod, trig, constants (pi, e),
// random() / randomInt(a,b) / pickRandom([…]), and more.
//
// Older JS-flavoured formulas like `Math.round(x)` keep working through
// _seededMathScope and _repairLegacyOps. Nothing falls back to JS evaluation:
// see evalFormula for why. Expressions math.js cannot handle evaluate to 0.
const _mathCompileCache = new Map();   // expr → compiled math.js code (or null if unparseable)

// Formula randomness routed through SimRandom: these shadow math.js's own
// random()/randomInt()/pickRandom() (which are Math.random-backed) via the
// evaluation scope, so seeded runs stay reproducible when a formula rolls
// randomness. Injected per evaluation — never baked into compiled code —
// because _mathCompileCache is shared across Monte Carlo trials.
function _formulaRandomScope() {
  return {
    // random() → [0,1); random(max) → [0,max); random(min,max) → [min,max)
    random: (min, max) => {
      if (min === undefined) return SimRandom.random();
      if (max === undefined) { max = min; min = 0; }
      return min + SimRandom.random() * (max - min);
    },
    // randomInt(max) → [0,max); randomInt(min,max) → [min,max); integers
    randomInt: (min, max) => {
      if (max === undefined) { max = min; min = 0; }
      return Math.floor(min + SimRandom.random() * (max - min));
    },
    // pickRandom([…]) → one element; pickRandom([…], weights) or math.js's
    // pickRandom([…], 1, weights) → one element drawn by weight (a matrix row
    // such as P[s, :] works as the weights, so a Markov step is one call).
    // Weights that don't fit throw, so the run reports them instead of
    // quietly drawing uniformly.
    pickRandom: (arr, a, b) => {
      const flat = (x) => {
        const v = x && typeof x.toArray === 'function' ? x.toArray() : x;
        return Array.isArray(v) ? v.flat(Infinity) : v;
      };
      const items = flat(arr);
      if (!Array.isArray(items) || !items.length) return 0;
      let weights;
      if (b !== undefined) {
        if (a !== 1) throw new Error('pickRandom draws one element: pickRandom(list, 1, weights)');
        weights = flat(b);
      } else if (a !== undefined) {
        weights = flat(a);
        if (!Array.isArray(weights)) throw new Error('pickRandom draws one element: pickRandom(list) or pickRandom(list, weights)');
      }
      if (!weights) return items[Math.floor(SimRandom.random() * items.length)];
      if (weights.length !== items.length) throw new Error(`pickRandom has ${items.length} elements but ${weights.length} weights`);
      if (weights.some(w => !(Number(w) >= 0) || !isFinite(w))) throw new Error('pickRandom weights must be finite and not negative');
      const total = weights.reduce((t, w) => t + Number(w), 0);
      if (!(total > 0)) throw new Error('pickRandom weights must not all be 0');
      let t = SimRandom.random() * total;
      for (let i = 0; i < items.length; i++) if (weights[i] > 0 && (t -= weights[i]) < 0) return items[i];
      for (let i = items.length - 1; i >= 0; i--) if (weights[i] > 0) return items[i];
    },
    // binomial(n, p) → successes among n trials of chance p: a dice pool,
    // e.g. binomial(n, s/6) counts faces at or below s on n d6.
    binomial: (n, p) => {
      n = Math.floor(Number(n));
      p = Number(p);
      if (!(n > 0) || !(p > 0)) return 0;
      if (p >= 1) return n;
      if (n > EXACT_SAMPLE_LIMIT) return sampleBinomial(n, p);
      let k = 0;
      for (let i = 0; i < n; i++) if (SimRandom.random() < p) k++;
      return k;
    },
    // lookup(x, xs, ys) → the curve through points (xs[i], ys[i]) at x, by
    // straight lines between points and held flat past either end: a
    // retention, XP or price curve given as a table.
    lookup: (x, xs, ys) => {
      const arr = v => { const a = v && typeof v.toArray === 'function' ? v.toArray() : v; return Array.isArray(a) ? a.flat(Infinity).map(Number) : []; };
      xs = arr(xs); ys = arr(ys); x = Number(x);
      if (!xs.length || xs.length !== ys.length) throw new Error('lookup needs as many ys as xs, at least one');
      for (let i = 1; i < xs.length; i++) if (!(xs[i] > xs[i - 1])) throw new Error('lookup xs must increase');
      if (!(x > xs[0])) return ys[0];
      for (let i = 1; i < xs.length; i++) {
        if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
      }
      return ys[ys.length - 1];
    },
    // hypergeometric(N, K, n) → successes among n cards drawn without
    // replacement from N holding K: copies of a card in an opening hand.
    hypergeometric: (N, K, n) => {
      [N, K, n] = [N, K, n].map(v => Math.floor(Number(v)));
      if (!(N >= 0 && K >= 0 && n >= 0 && K <= N && n <= N)) throw new Error('hypergeometric needs 0 <= K <= N and 0 <= n <= N');
      if (n > EXACT_SAMPLE_LIMIT) throw new Error(`hypergeometric draws at most ${EXACT_SAMPLE_LIMIT} cards`);
      let k = 0;
      for (let left = N, good = K, i = 0; i < n; i++, left--) if (SimRandom.random() * left < good) { k++; good--; }
      return k;
    },
  };
}

// The `Math` object legacy formulas reach for, rebuilt as OWN properties:
// math.js refuses to call a method it finds on a prototype, so Object.create
// (Math) would give "No access to method random". `random` draws from SimRandom
// so a seeded run stays reproducible on this path too.
const _MATH_FNS = ['abs', 'ceil', 'floor', 'round', 'trunc', 'sign', 'min', 'max', 'pow',
  'sqrt', 'cbrt', 'exp', 'log', 'log2', 'log10', 'hypot',
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2'];
const _MATH_CONSTS = ['PI', 'E', 'LN2', 'LN10', 'LOG2E', 'LOG10E', 'SQRT2', 'SQRT1_2'];
function _seededMathScope() {
  const m = { random: () => SimRandom.random() };
  for (const k of _MATH_FNS) if (typeof Math[k] === 'function') m[k] = (...a) => Math[k](...a);
  for (const k of _MATH_CONSTS) if (typeof Math[k] === 'number') m[k] = Math[k];
  return m;
}

// Built once: both only call SimRandom, so they hold no per-formula state, and
// rebuilding their ~30 closures on every evaluation was a measurable share of a
// Monte Carlo batch. Frozen because every formula shares them.
const _FORMULA_RANDOM_SCOPE = Object.freeze(_formulaRandomScope());
const _MATH_SCOPE = Object.freeze(_seededMathScope());

// Legacy JS operators that math.js spells differently. Applied ONLY to an
// expression math.js has already refused to compile, so a well-formed math.js
// expression is never rewritten.
function _repairLegacyOps(expr) {
  return expr
    .replace(/!==/g, ' != ')
    .replace(/===/g, ' == ')
    .replace(/&&/g, ' and ')
    .replace(/\|\|/g, ' or ')
    .replace(/\*\*/g, '^')
    .replace(/!(?=\s*[A-Za-z_(])/g, ' not ');
}

// A diagram is untrusted input, and math.js is a whole language: zeros(20000,20000)
// or 1:1e10 exhaust memory, a recursive f(x)= or combinations(2e9,1e9) hang the tab,
// and createUnit() or import() change the instance every formula shares. So formulas
// may only call these numeric functions, and may not define anything. A blocklist
// can't hold: ranges allocate without naming a function, and assignment aliases names.
// ponytail: flat allowlist, extend it when a real formula needs another function.
const _FORMULA_FUNCTIONS = new Set(`
  abs cbrt ceil cube exp expm1 fix floor gamma hypot log log10 log1p log2 max mean
  median min mod nthRoot pow prod round sign sqrt square std sum variance
  acos acosh asin asinh atan atan2 atanh cos cosh sin sinh tan tanh
  add divide multiply subtract unaryMinus
  and not or xor equal larger largerEq smaller smallerEq unequal
  pickRandom random randomInt binomial hypergeometric lookup prev
`.trim().split(/\s+/));

// A whole row or column, M[i, :] (math.js reads the bare colon as 1:end), only
// selects elements that already exist, so it is the one range allowed.
const _isWholeRange = (n, parent) => parent && parent.type === 'IndexNode' && !n.step &&
  n.start && n.start.type === 'ConstantNode' && n.start.value === 1 &&
  n.end && n.end.type === 'SymbolNode' && n.end.name === 'end';

function _isForbiddenNode(n, path, parent) {
  switch (n.type) {
    case 'AssignmentNode':
    case 'FunctionAssignmentNode':
      return true;
    case 'RangeNode':
      return !_isWholeRange(n, parent);
    case 'FunctionNode':
      if (n.fn.type === 'SymbolNode') return !_FORMULA_FUNCTIONS.has(n.fn.name);
      // Math.round(x) from older formulas resolves to _seededMathScope.
      return !(n.fn.type === 'AccessorNode' && n.fn.object.type === 'SymbolNode' && n.fn.object.name === 'Math');
    default:
      return false;
  }
}

// The parsed formula, or null if it doesn't parse or isn't allowed. A formula in the
// older JS-flavoured syntax gets a second chance after _repairLegacyOps.
function _parseFormula(expr) {
  try {
    let node;
    try { node = math.parse(expr); } catch { node = math.parse(_repairLegacyOps(expr)); }
    if (node.filter(_isForbiddenNode).length) return null;
    // math.js hands a function its evaluated arguments, so prev(x) could not
    // learn the name x at run time: it becomes _prev("x", default) here.
    let bad = false;
    node = node.transform(n => {
      if (n.type !== 'FunctionNode' || n.fn.type !== 'SymbolNode' || n.fn.name !== 'prev') return n;
      const [name, def] = n.args;
      if (!name || name.type !== 'SymbolNode' || n.args.length > 2) { bad = true; return n; }
      return new math.FunctionNode(new math.SymbolNode('_prev'), [new math.ConstantNode(name.name), def || new math.ConstantNode(0)]);
    });
    return bad ? null : node;
  } catch { return null; }
}

// The name a _prev call reads (see _parseFormula), or null for any other node.
function _prevName(n) {
  return n.type === 'FunctionNode' && n.fn.type === 'SymbolNode' && n.fn.name === '_prev' ? n.args[0].value : null;
}

// The math.js scope a formula evaluates in. math.js accepts any Map-like object,
// so names are looked up lazily in `vars` instead of copying and validating every
// variable on every call (that copy was most of a step on a 1000-node diagram).
// Same rules as the copy it replaced: the seeded random functions and the legacy
// Math object win over a variable of the same name, and a variable is visible only
// if its key is an identifier and its value a finite number. Writes go to a local
// overlay, never to `vars`.
const _hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
class _FormulaScope {
  constructor(vars) { this.vars = vars || {}; this.local = null; }
  _var(k) {
    if (!_hasOwn(this.vars, k) || !VALID_IDENT.test(k)) return undefined;
    const v = this.vars[k];
    return typeof v === 'number' && isFinite(v) ? v : undefined;
  }
  get(k) {
    if (this.local && this.local.has(k)) return this.local.get(k);
    if (k === 'Math') return _MATH_SCOPE;
    // Last step's values: a snapshot the engine keeps on the store, hidden.
    if (k === '_prev') {
      const last = this.vars.__prev;
      return (name, def) => (last && _hasOwn(last, name) && isFinite(last[name]) ? last[name] : def);
    }
    if (_hasOwn(_FORMULA_RANDOM_SCOPE, k)) return _FORMULA_RANDOM_SCOPE[k];
    return this._var(k);
  }
  has(k) {
    return (this.local !== null && this.local.has(k)) || k === 'Math' || k === '_prev' ||
      _hasOwn(_FORMULA_RANDOM_SCOPE, k) || this._var(k) !== undefined;
  }
  set(k, v) { (this.local || (this.local = new Map())).set(k, v); return this; }
  delete(k) { return this.local ? this.local.delete(k) : false; }
  clear() { if (this.local) this.local.clear(); }
  keys() {
    const out = new Set(Object.keys(this.vars).filter(k => this._var(k) !== undefined));
    for (const k of Object.keys(_FORMULA_RANDOM_SCOPE)) out.add(k);
    out.add('Math');
    if (this.local) for (const k of this.local.keys()) out.add(k);
    return out.values();
  }
  forEach(cb) { for (const k of this.keys()) cb(this.get(k), k, this); }
}

const _NO_CONNS = Object.freeze([]);

function _evalMathJS(expr, vars) {
  if (typeof math === 'undefined' || !math.compile) return undefined;
  let code = _mathCompileCache.get(expr);
  if (code === undefined) {
    try { code = _parseFormula(expr)?.compile() || null; } catch { code = null; }
    // Evict the oldest entry, not the whole cache: clearing at 500 made a
    // model with more distinct formulas than that recompile every formula on
    // every evaluation (200 steps went from 0.8 s to 17 s past ~250 agents).
    if (_mathCompileCache.size >= 5000) _mathCompileCache.delete(_mathCompileCache.keys().next().value);
    _mathCompileCache.set(expr, code);
  }
  if (!code) return undefined;
  try {
    let r = code.evaluate(new _FormulaScope(vars));
    if (r && typeof r === 'object' && typeof r.toNumber === 'function') r = r.toNumber();
    if (typeof r === 'boolean') r = r ? 1 : 0;
    // A list or matrix has no single value; Number() would make it NaN and so
    // a silent 0. Throwing records it below like any other broken formula.
    if (r !== null && typeof r === 'object') throw new Error('gives a list, not a number');
    r = Number(r);
    // An overflow or 0/0 is a broken formula too: as a silent 0 a diverging
    // model read like an extinction and its checks still passed.
    if (!isFinite(r)) throw new Error(isNaN(r) ? 'gives no number (NaN)' : 'overflows to infinity');
    return r;
  } catch (err) {
    // Still 0, but recorded so a headless run can say which formula failed.
    const seen = formulaRuntimeErrors.get(expr);
    if (seen) seen.count++;
    else if (formulaRuntimeErrors.size < 500) formulaRuntimeErrors.set(expr, { count: 1, message: String(err && err.message || err) });
    return undefined;
  }
}

// Formulas that threw while evaluating (and so counted as 0): expr → { count,
// message }. The CLI clears it before a run and reports it after.
const formulaRuntimeErrors = new Map();

function evalFormula(expr, vars = {}) {
  if (!expr || typeof expr !== 'string' || !expr.trim()) return 0;
  // math.js only. There used to be a `new Function(expr)` fallback here for
  // formulas math.js could not parse, which made every formula-bearing field a
  // remote code execution sink: a diagram is untrusted input, arriving as a
  // shared #d= link, a downloaded .json or .econ, a library component or a
  // cli.js argument, and reset() evaluates register formulas on load, so simply
  // opening a link ran the author's JavaScript. validateFormula reported such a
  // payload as valid, so nothing warned. Nothing in the app needs it: all 110
  // distinct expressions across the 12 demos and 11 templates compile under
  // math.js, and the JS-flavoured spellings older saved diagrams might use are
  // handled by _seededMathScope and _repairLegacyOps above.
  const viaMath = _evalMathJS(expr.trim(), vars);
  return viaMath === undefined ? 0 : viaMath;
}

// True if evalFormula would run the expression. Used for live input validation.
function validateFormula(expr) {
  if (!expr || typeof expr !== 'string' || !expr.trim()) return false;
  if (typeof math === 'undefined' || !math.parse) return false;
  return _parseFormula(expr.trim()) !== null;
}

// Variables a valid formula reads that `known` does not define. math.js throws
// on an undefined symbol and evalFormula turns that into 0 for the WHOLE
// formula, so `income + Leve` silently yields 0. Function names, math.js
// constants (pi, e) and the legacy Math object are not variables. Returns []
// for an unparseable formula; validateFormula reports those.
// With { prev: false } the names read through prev(x) are left out: they read
// last step, so they are not dependencies within a step.
function unknownFormulaNames(expr, known, { prev = true } = {}) {
  const node = typeof expr === 'string' && expr.trim() ? _parseFormula(expr.trim()) : null;
  if (!node) return [];
  const have = new Set(known);
  const out = new Set();
  node.traverse((n, path, parent) => {
    const last = _prevName(n);
    if (last !== null && prev && !have.has(last)) out.add(last);
    if (n.type !== 'SymbolNode' || have.has(n.name) || n.name === 'Math') return;
    // The end of a whole-row range, M[i, :], is math.js's, not a variable.
    if (n.name === 'end' && parent && parent.type === 'RangeNode') return;
    if (parent && parent.type === 'FunctionNode' && path === 'fn') return;
    // Constants only: a bare `size` resolves to math.size, a function, and
    // the formula still evaluates to 0.
    if (math[n.name] !== undefined && typeof math[n.name] !== 'function') return;
    out.add(n.name);
  });
  return [...out];
}

// Why a formula would evaluate to 0 as a whole, or null if it is fine:
// "unknown function f", "does not parse" or "not defined: a, b".
function formulaProblem(expr, known) {
  if (!expr || typeof expr !== 'string' || !expr.trim()) return null;
  if (!validateFormula(expr)) {
    let node = null;
    try { node = math.parse(expr.trim()); } catch { try { node = math.parse(_repairLegacyOps(expr.trim())); } catch { /* unparseable */ } }
    const fn = node && node.filter(n => n.type === 'FunctionNode' && n.fn.type === 'SymbolNode' && !_FORMULA_FUNCTIONS.has(n.fn.name))[0];
    return fn ? `unknown function ${fn.fn.name}` : 'does not parse';
  }
  const names = unknownFormulaNames(expr, known);
  return names.length ? `not defined: ${names.join(', ')}` : null;
}

// Shared by the formula picker and static CLI checks. No reset or sampling.
function diagramVariableNames(diagram) {
  const names = new Set();
  for (const k of Object.keys(diagram.params || {})) names.add(k);
  for (const v of (diagram.customVars || [])) {
    if (v && v.name) names.add(v.name);
    if (v && (v.kind === 'table' || v.kind === 'series') && v.name) for (const [k] of tableFields(v)) names.add(k);
  }
  for (const c of diagram.connections.values())
    if (c.type === ConnectionType.STATE && (c.variableName || c.label)) names.add(c.variableName || c.label);
  for (const n of diagram.nodes.values())
    if (n.type === NodeType.REGISTER && VALID_IDENT.test(n.label || '')) names.add(n.label);
    else if (n.type === NodeType.QUEUE) for (const q of queueVarNames(n.label)) names.add(q);
  return [...names].sort();
}

// Every formula a run of `diagram` evaluates, checked against the variable
// names in `known`: [{ where, formula, problem }].
function diagramFormulaProblems(diagram, known) {
  const out = [];
  const add = (where, f) => {
    const problem = formulaProblem(f, known);
    if (problem) out.push({ where, formula: f, problem });
  };
  for (const rv of diagram.customVars || []) if (rv.kind === 'math') add(`variable ${rv.name}`, rv.formula);
  for (const n of diagram.nodes.values()) if (n.type === NodeType.REGISTER) add(`register ${n.label}`, n.formula);
  for (const n of diagram.nodes.values()) if (n.type === NodeType.QUEUE && n.processFormula) add(`queue ${n.label} process time`, n.processFormula);
  for (const c of diagram.connections.values()) {
    const name = id => (diagram.nodes.get(id) || {}).label || id;
    const at = `${name(c.sourceId)} -> ${name(c.targetId)}`;
    if (c.rateMode === RateMode.FORMULA) add(`${at} rate`, c.formula);
    if (c.condEnabled && c.condRefMode === 'formula') add(`${at} condition`, c.condFormula);
    add(`${at} weight`, c.weightFormula);
    add(`${at} modifier`, c.modFormula);
  }
  return out;
}

// Sample from a named statistical distribution. Returns a non-negative integer.
// p1/p2 meaning: normal→mean/stddev, uniform→min/max, exponential→mean, poisson→lambda.
function sampleDist(type, p1 = 1, p2 = 0) {
  // Sanitize params up front so a non-finite input can never yield NaN (which
  // would silently poison a node's resource count downstream).
  if (!isFinite(p1)) p1 = 0;
  if (!isFinite(p2)) p2 = 0;
  // Random rounding keeps the mean: Math.round turned exponential(0.3) into 0.2
  // and uniform(0, 0.4) into 0.
  const fl0 = n => (isFinite(n) ? roundUnits(Math.max(0, n)) : 0);
  switch (type) {
    case 'uniform': {
      const lo = p1, hi = Math.max(p2, p1);
      // Whole bounds: every whole value from min to max equally likely (rounding a
      // continuous draw gave the two ends half a share each).
      if (Number.isInteger(lo) && Number.isInteger(hi)) {
        return Math.max(0, Math.min(hi, lo + Math.floor(SimRandom.random() * (hi - lo + 1))));
      }
      return fl0(lo + SimRandom.random() * (hi - lo));
    }
    case 'exponential': {
      const mean = Math.max(0.001, isFinite(p1) ? p1 : 1);
      const r = Math.max(1e-10, SimRandom.random());
      return fl0(-mean * Math.log(r));
    }
    case 'poisson': {
      const lam = Math.max(0, isFinite(p1) ? p1 : 1);
      const L = Math.exp(-lam);
      // exp(-lam) underflows for a mean above about 745. The normal approximation is
      // close at that size, where returning lam would remove the randomness entirely.
      if (!isFinite(L) || L <= 0) return sampleDist('normal', lam, Math.sqrt(lam));
      let k = 0, p = SimRandom.random();
      while (p > L && k < 10000) { p *= SimRandom.random(); k++; }
      return k;
    }
    case 'normal':
    default: {
      const u1 = Math.max(1e-10, SimRandom.random()), u2 = SimRandom.random();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      const mean = isFinite(p1) ? p1 : 1;
      const std = isFinite(p2) && p2 > 0 ? p2 : 1;
      return fl0(mean + z * std);
    }
  }
}

// Bag gate tickets per output: the weights scaled by the smallest whole factor
// that makes them all whole, so 0.25:0.75 deals 1:3 and 0.4:0.4 deals 1:1
// (rounding each weight dealt 0:1 and 0:0). Weight 0 or less gets none.
// ponytail: weights with no such factor up to 1000 are rounded at 1000x.
function bagTickets(weights) {
  const pos = weights.filter(w => w > 0);
  let scale = 1000;
  for (let k = 1; k <= 1000; k++) {
    if (pos.every(w => Math.abs(w * k - Math.round(w * k)) < 1e-6 * Math.max(1, w * k))) { scale = k; break; }
  }
  return weights.map(w => (w > 0 ? Math.max(1, Math.round(w * scale)) : 0));
}

// How many units get an individual random draw. Above this, sample the total in one
// step: the cost stays flat, and seeded runs at or below it keep their exact stream.
const EXACT_SAMPLE_LIMIT = 10000;
// Connection weights above this count as this. Two weights near the float limit
// summed to Infinity and turned every share into NaN; a 1e12 to 1 ratio is
// already past anything a split can show.
const MAX_WEIGHT = 1e12;

// How many of n units land on an outcome of probability p, for n above the exact
// limit: Poisson when the rarer outcome is expected fewer than 30 times, else normal.
function sampleBinomial(n, p) {
  if (p <= 0) return 0;
  if (p >= 1) return n;
  const q = Math.min(p, 1 - p), mean = n * q;
  const k = Math.min(n, mean < 30
    ? sampleDist('poisson', mean)
    : sampleDist('normal', mean, Math.sqrt(mean * (1 - q))));
  return p <= 0.5 ? k : n - k;
}

// Roll XdY dice notation (e.g. "2d6" → 2..12). Plain numbers pass through.
function rollDice(expr) {
  if (expr == null) return 0;
  const s = String(expr).trim().toLowerCase();
  const m = s.match(/^(\d+)\s*d\s*(\d+)$/);
  if (!m) { const n = parseFloat(s); return isNaN(n) ? 0 : n; }
  const count = parseInt(m[1]), sides = parseInt(m[2]);
  if (sides < 1 || !isFinite(count * sides)) return 0;
  // Past the exact limit a loop could freeze the tick, so sample the sum from its
  // normal approximation. Capping the count instead silently returned wrong totals.
  if (count > EXACT_SAMPLE_LIMIT) {
    if (sides === 1) return count;
    const mean = count * (sides + 1) / 2, std = Math.sqrt(count * (sides * sides - 1) / 12);
    return Math.min(count * sides, Math.max(count, sampleDist('normal', mean, std)));
  }
  let sum = 0;
  for (let i = 0; i < count; i++) sum += Math.floor(SimRandom.random() * sides) + 1;
  return sum;
}

// ── Custom variables ──────────────────────────────────────────────────────
// A custom variable produces a value from one of four kinds:
//   interval — any number between min and max (continuous, random)
//   array    — one element of a user-supplied number list (random)
//   dice     — XdY notation (random, existing convention)
//   math     — a formula evaluated over the shared variable store
// For the random kinds, the chosen distribution shapes WHERE in the domain
// values land:
//   uniform  — everywhere equally (for dice: a true roll, each die uniform)
//   gaussian — clustered around the middle of the domain
// `update` ('step' | 'play') controls when the engine re-evaluates it.

// A 0..1 sample from a clamped bell curve (mean 0.5, sd 1/6 → ±3σ spans 0..1).
function _gauss01() {
  const u1 = Math.max(1e-10, SimRandom.random()), u2 = SimRandom.random();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return Math.min(1, Math.max(0, 0.5 + z / 6));
}

// Table variables, as text: "attr skill d; 6 4 2 x3; 4 0 1". The first
// segment names the columns; each row is one number per column and an
// optional weight xN (default 1). Throws on anything else.
function parseTableSpec(text) {
  const segs = String(text || '').split(';').map(t => t.trim()).filter(Boolean);
  if (segs.length < 2) throw new Error('a table needs column names and at least one row');
  const columns = segs[0].split(/\s+/);
  for (const c of columns) if (!VALID_IDENT.test(c)) throw new Error(`"${c}" is not a column name`);
  const rows = [], weights = [];
  for (const seg of segs.slice(1)) {
    const toks = seg.split(/\s+/);
    let w = 1;
    if (/^x/i.test(toks[toks.length - 1])) {
      w = Number(toks.pop().slice(1));
      if (!(w > 0) || !isFinite(w)) throw new Error(`"${seg}": a weight is xN with N above 0`);
    }
    const nums = toks.map(Number);
    if (nums.length !== columns.length || !nums.every(isFinite)) throw new Error(`"${seg}" needs ${columns.length} numbers`);
    rows.push(nums); weights.push(w);
  }
  return { columns, rows, weights };
}

function tableSpecText(t) {
  return [(t.columns || []).join(' '), ...(t.rows || []).map((r, i) =>
    r.join(' ') + ((t.weights || [])[i] !== undefined && t.weights[i] !== 1 ? ` x${t.weights[i]}` : ''))].join('; ');
}

// Step series are ordered observations, not weighted draws. Null is a
// missing cell; a missing row has no key. Validate before replacing a model.
function validateSeries({ columns, rows }) {
  if (!Array.isArray(columns) || !columns.length || columns.some(c =>
      typeof c !== 'string' || !VALID_IDENT.test(c) || c === 'step' || c.endsWith('_known')))
    throw new Error('Use column names other than step or names ending in _known');
  if (new Set(columns).size !== columns.length) throw new Error('Duplicate column name');
  if (!Array.isArray(rows) || !rows.length) throw new Error('Add a step and its values');
  let last = -1;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== columns.length + 1)
      throw new Error('Each step needs ' + columns.length + ' values. Use ? for a gap.');
    if (!Number.isSafeInteger(row[0]) || row[0] < 0) throw new Error('Steps must be nonnegative whole numbers');
    if (row[0] <= last) throw new Error(row[0] === last ? 'Duplicate step ' + last : 'List steps in increasing order');
    if (row.slice(1).some(n => n !== null && !Number.isFinite(n))) throw new Error('Use numbers or ? at step ' + row[0]);
    last = row[0];
  }
}

function parseSeriesSpec(text) {
  const records = text.split(/[;\n]/).map(line => line.trim()).filter(Boolean);
  const [key, ...columns] = (records.shift() || '').split(/\s+/);
  if (key !== 'step') throw new Error('Start with step and column names');
  const rows = records.map(line => line.split(/\s+/).map(s => s === '?' ? null : Number(s)));
  validateSeries({ columns, rows });
  return { columns, rows };
}

function seriesText(rv, separator = '; ') {
  return ['step ' + rv.columns.join(' '), ...rv.rows.map(row =>
    row.map(v => v === null ? '?' : v).join(' '))].join(separator);
}

function seriesRow(rv, step) {
  let lo = 0, hi = rv.rows.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2), row = rv.rows[mid];
    if (row[0] === step) return row;
    if (row[0] < step) lo = mid + 1;
    else hi = mid;
  }
  return null;
}

// The columns a table variable publishes, as [name, value] for its drawn row.
function tableFields(rv, step = 0) {
  if (rv.kind === 'series') {
    const row = seriesRow(rv, step);
    return rv.columns.flatMap((c, i) => {
      const key = rv.name + '_' + c, value = row?.[i + 1];
      return [[key, value ?? 0], [key + '_known', value == null ? 0 : 1]];
    });
  }
  const row = (rv.rows || [])[Math.round(rv.value) - 1];
  return (rv.columns || []).map((c, i) => [`${rv.name}_${c}`, row ? row[i] : 0]);
}

function sampleCustomVar(rv, vars = {}) {
  if (!rv) return 0;
  const gaussian = rv.dist === 'gaussian';
  const u = gaussian ? _gauss01() : SimRandom.random();
  switch (rv.kind) {
    case 'math':
      return evalFormula(rv.formula, vars);
    case 'table': {
      // A weighted row, as its 1-based index; the engine publishes the columns.
      const ws = (rv.rows || []).map((_, i) => Number((rv.weights || [])[i] ?? 1));
      const total = ws.reduce((a, w) => a + (w > 0 ? w : 0), 0);
      if (!(total > 0)) return 0;
      let t = SimRandom.random() * total;
      for (let i = 0; i < ws.length; i++) { if (ws[i] > 0 && (t -= ws[i]) < 0) return i + 1; }
      return ws.length;
    }
    case 'array': {
      const vals = (rv.values || []).filter(v => isFinite(v));
      if (!vals.length) return 0;
      // u → index; gaussian clusters picks around the middle of the list.
      return vals[Math.min(vals.length - 1, Math.floor(u * vals.length))];
    }
    case 'dice': {
      const m = String(rv.dice || '').trim().toLowerCase().match(/^(\d+)\s*d\s*(\d+)$/);
      if (!m) return 0;
      if (!gaussian) return rollDice(rv.dice);
      // Gaussian over the dice's range [X, X·Y], rounded.
      const count = parseInt(m[1]), sides = parseInt(m[2]);
      const lo = count, hi = count * Math.max(1, sides);
      return Math.round(lo + u * (hi - lo));
    }
    case 'interval':
    default: {
      const lo = isFinite(rv.min) ? rv.min : 0;
      const hi = isFinite(rv.max) ? rv.max : lo;
      const span = Math.max(0, hi - lo);
      // Continuous; rounded to 4 decimals so readouts stay tidy.
      return Math.round((lo + u * span) * 10000) / 10000;
    }
  }
}

// Dominant (most common) color in a {color: count} map.
function dominantColor(colorMap, fallback = null) {
  let max = 0, best = fallback;
  for (const [c, n] of Object.entries(colorMap || {})) {
    if (n > max) { max = n; best = c; }
  }
  return best;
}

// Swap one resource color for another inside any stored value: a color string, a
// { color: count } map (key order kept, since units are taken in that order), a
// Map, or a whole checkpoint. Looks of groups, notes and charts are not resources.
const COSMETIC_KEYS = new Set(['groups', 'notes', 'charts', 'meta', 'label', 'name']);
function swapColor(v, from, to) {
  const same = s => typeof s === 'string' && s.toLowerCase() === from;
  if (same(v)) return to;
  if (Array.isArray(v)) return v.map(x => swapColor(x, from, to));
  const pairs = v instanceof Map ? [...v] : v && typeof v === 'object' ? Object.entries(v) : null;
  if (!pairs) return v;
  const out = new Map();
  for (const [k, x] of pairs) {
    const key = same(k) ? to : k, val = COSMETIC_KEYS.has(k) ? x : swapColor(x, from, to);
    out.set(key, out.has(key) && typeof val === 'number' ? out.get(key) + val : val);
  }
  return v instanceof Map ? out : Object.fromEntries(out);
}
const NODE_COLOR_FIELDS = ['resourceColor', 'outputColor', 'colorMap', '_initialColorMap', 'inputRecipe', '_queue', '_fifo', '_procs'];

let _idSeq = 0;
function genId(prefix) { return `${prefix}_${++_idSeq}_${Math.random().toString(36).slice(2, 7)}`; }

// Copy loaded fields onto a freshly constructed object, using each default's type as
// the schema. A diagram is untrusted input, and the render and engine code trust these
// types: a numeric note text stopped the whole app from starting. A value that can't
// be used keeps the default. Fields this build doesn't know stay, for newer files.
function _assignFields(target, data) {
  for (const [k, v] of Object.entries(data)) {
    // Inherited names are methods, getters and __proto__, which data must not replace.
    if (v === undefined || (k in target && !Object.hasOwn(target, k))) continue;
    const cur = target[k];
    switch (typeof cur) {
      case 'number': {
        const n = typeof v === 'string' && v.trim() ? Number(v) : v;
        if (typeof n === 'number' && !isNaN(n)) target[k] = n;
        break;
      }
      case 'string':
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') target[k] = String(v);
        break;
      case 'boolean':
        target[k] = !!v;
        break;
      case 'object':
        if (cur === null || (v && typeof v === 'object' && Array.isArray(v) === Array.isArray(cur))) target[k] = v;
        break;
      default:
        target[k] = v;
    }
  }
  return target;
}

// The comparison operators the engine's _evalCond understands. A file carrying
// anything else falls back to the field's default rather than reaching the engine.
const COMPARE_OPS = new Set(['>', '>=', '<', '<=', '==', '!=', 'between']);
function _validOp(op, fallback) { return COMPARE_OPS.has(op) ? op : fallback; }

// A color → count map holding only the numeric counts of `map`.
function _numericCounts(map) {
  return Object.fromEntries(Object.entries(map || {}).filter(([, n]) => typeof n === 'number'));
}

class MNode {
  constructor(type, x, y) {
    this.id = genId('n');
    this.type = type;
    this.x = x;
    this.y = y;
    this.label = type.charAt(0).toUpperCase() + type.slice(1);
    this.activation = ActivationMode.AUTOMATIC;
    this.chooseOne = false; // Source: one weighted forward trigger per firing
    // Asynchronous time mode: this automatic node fires every `fireEvery` steps,
    // offset by `firePhase`. Ignored in synchronous (turn-based) time mode.
    this.fireEvery = 1;
    this.firePhase = 0;
    this.resources = 0;
    this.capacity = Infinity;
    this.colorMap = {};       // {colorHex: count}
    this._initialResources = 0;
    this._initialColorMap = {};

    // End / goal condition: when met, the simulation halts (any node type).
    this.endEnabled = false;
    this.endOperator = '>=';
    this.endValue = 0;

    // Milestone: the same kind of test, only watched. The engine tallies when it
    // was first true and for how long (SimEngine.marks), and the run goes on.
    this.markEnabled = false;
    this.markOperator = '>=';
    this.markValue = 0;

    // Flow direction (Pool / Drain): 'push' (drive outgoing) is the default;
    // 'pull' draws resources along incoming connections from pool/source
    // providers. pullPolicy 'any' takes what's available; 'all' is atomic.
    this.flowMode = 'push';
    this.pullPolicy = 'any';

    if (type === NodeType.SOURCE) {
      this.resources = Infinity;
      this._initialResources = Infinity;
      this.resourceColor = '#ffa726';
      this.produced = 0;        // total emitted this run (for state connections)
      this.limited = false;     // when true, holds a finite starting stock
    } else if (type === NodeType.DRAIN) {
      this.drained = 0;         // total consumed this run
    } else if (type === NodeType.REGISTER) {
      this.value = 0;
      this.formula = '';
    } else if (type === NodeType.CONVERTER) {
      this.batchLimit = 0;      // completed conversions per step; zero is unlimited
      this.completeBatch = false; // require room for every output before consuming inputs
      this.inputAmount = 1;     // resources consumed per conversion (legacy single-input mode)
      this.outputColor = '#ffa726';
      this.inputRecipe = [];    // [{color, amount}]; non-empty activates multi-ingredient mode
    } else if (type === NodeType.DELAY) {
      this.delay = 2;
      this._queue = [];         // [{amount, color, stepsLeft}]
    } else if (type === NodeType.QUEUE) {
      this.processTime = 2;     // steps to process one unit (per server)
      this.servers = 1;         // parallel servers (units processed concurrently)
      this.maxLine = 0;         // waiting-line cap; arrivals balk when full (0 = off)
      this.patience = 0;        // steps a unit waits before it reneges (0 = infinite)
      this.processFormula = ''; // when set, each unit's service time is drawn from it
      this._fifo = [];          // [{amount, color, enq}] waiting, in arrival order
      this._procs = [];         // [{color, stepsLeft}] units currently in service
      // Live run metrics (not serialized; reset each run): throughput, the
      // summed/peak waiting time before service, the peak line length, and the
      // losses — balked (turned away at a full line) and reneged (gave up waiting).
      this.processed = 0;
      this.totalWait = 0;
      this.maxWait = 0;
      this.maxLen = 0;
      this.balked = 0;
      this.reneged = 0;
    } else if (type === NodeType.GATE) {
      this.gateMode = 'deterministic';
    } else if (type === NodeType.TRADER) {
      this.trades = 0;          // completed exchanges this run
    }
  }

  get displayCount() {
    if (this.type === NodeType.SOURCE) return this.limited ? this.resources : '∞';
    if (this.type === NodeType.DRAIN) return this.drained || 0;
    if (this.type === NodeType.TRADER) return this.trades || 0;
    if (this.type === NodeType.REGISTER) {
      if (!isFinite(this.value)) return '∞';
      return +Number(this.value).toFixed(2);
    }
    return this.resources;
  }

  // Numeric value used for history charts.
  get chartValue() {
    if (this.type === NodeType.DRAIN) return this.drained || 0;
    if (this.type === NodeType.REGISTER) return isFinite(this.value) ? this.value : 0;
    if (this.type === NodeType.SOURCE) return this.limited ? this.resources : 0;
    if (this.type === NodeType.TRADER) return this.trades || 0;
    return this.resources;
  }

  // Primary display color (dominant held resource, or source's output color).
  get displayColor() {
    if (this.type === NodeType.SOURCE) return this.resourceColor || '#ffa726';
    if (this.type === NodeType.CONVERTER) return dominantColor(this.colorMap) || this.outputColor;
    return dominantColor(this.colorMap);
  }

  // Set a concrete resource count, keeping colorMap consistent. This is the
  // authoring path (properties panel), so it also becomes the reset baseline.
  setCount(n, color = DEFAULT_COLOR) {
    this.resources = Math.max(0, n);
    this.colorMap = this.resources > 0 ? { [color]: this.resources } : {};
    this._initialResources = this.resources;
    this._initialColorMap = { ...this.colorMap };
  }

  // Ensure colorMap totals equal `resources`. Untracked resources become
  // DEFAULT_COLOR; excess color entries are trimmed.
  reconcile() {
    if (this.resources === Infinity) return;
    let sum = 0;
    for (const v of Object.values(this.colorMap)) sum += v;
    if (sum < this.resources) {
      this.colorMap[DEFAULT_COLOR] = (this.colorMap[DEFAULT_COLOR] || 0) + (this.resources - sum);
    } else if (sum > this.resources) {
      let excess = sum - this.resources;
      for (const k of Object.keys(this.colorMap)) {
        if (excess <= 0) break;
        const take = Math.min(this.colorMap[k], excess);
        this.colorMap[k] -= take; excess -= take;
      }
    }
    for (const k of Object.keys(this.colorMap)) if (this.colorMap[k] <= 0) delete this.colorMap[k];
  }

  addResources(amount, color = DEFAULT_COLOR) {
    if (amount <= 0) return;
    this.resources += amount;
    this.colorMap[color] = (this.colorMap[color] || 0) + amount;
  }

  // Take up to `amount` resources, optionally only of `colorFilter`.
  // Mutates this node immediately. Returns [{amount, color}].
  takeResources(amount, colorFilter = null) {
    this.reconcile();
    const taken = [];
    let rem = amount;

    const takeFrom = (color, avail) => {
      const n = Math.min(rem, avail);
      if (n <= 0) return;
      this.colorMap[color] = (this.colorMap[color] || 0) - n;
      this.resources -= n;
      rem -= n;
      taken.push({ amount: n, color });
    };

    if (colorFilter) {
      takeFrom(colorFilter, this.colorMap[colorFilter] || 0);
    } else {
      for (const [c, cnt] of Object.entries(this.colorMap)) {
        if (rem <= 0) break;
        takeFrom(c, cnt);
      }
    }

    for (const k of Object.keys(this.colorMap)) if (this.colorMap[k] <= 0) delete this.colorMap[k];
    return taken;
  }

  toJSON() {
    const d = {
      id: this.id, type: this.type, x: this.x, y: this.y,
      label: this.label, activation: this.activation,
      fireEvery: this.fireEvery !== 1 ? this.fireEvery : undefined,
      firePhase: this.firePhase ? this.firePhase : undefined,
      resources: (this.type === NodeType.SOURCE && !this.limited) ? 0 : this.resources,
      capacity: this.capacity === Infinity ? null : this.capacity,
      colorMap: Object.keys(this.colorMap).length ? { ...this.colorMap } : undefined,
      endEnabled: this.endEnabled || undefined,
      endOperator: this.endOperator,
      endValue: this.endValue,
      markEnabled: this.markEnabled || undefined,
      markOperator: this.markOperator !== '>=' ? this.markOperator : undefined,
      markValue: this.markValue || undefined,
      flowMode: this.flowMode !== 'push' ? this.flowMode : undefined,
      pullPolicy: this.pullPolicy,
    };
    if (this.chooseOne) d.chooseOne = true;
    // The reset baseline, recorded only once the live count has drifted from it
    // (i.e. the diagram is being written mid-run). At rest the two match and
    // both fields are omitted, so at-rest files are byte-identical to before.
    // Without this, loadJSON derives the baseline from the live count, and any
    // mid-run write — an explicit save, a share link, or just the autosave
    // ticking over — silently became the model's new starting amount.
    // Infinite sources are excluded: JSON cannot carry Infinity, and loadJSON
    // already restores their baseline from the node type.
    // The amount and the colour mix drift independently, so they are tested
    // independently. Gating the map on the amount meant a balanced loop, income
    // and spend at matching rates, never recorded either: the total still read
    // 20 at the moment of the write, the guard was false, and the reload rebased
    // the authored mix to whatever was in transit ({orange:20} coming back as
    // {orange:14, green:6}). Any colour filter or converter recipe keyed on the
    // authored colour then drew from a smaller pool than the model says it has.
    if (isFinite(this._initialResources)) {
      if (this._initialResources !== d.resources) d.initialResources = this._initialResources;
      const base = this._initialColorMap || {};
      const bk = Object.keys(base);
      const sameMap = bk.length === Object.keys(this.colorMap).length
        && bk.every(k => base[k] === this.colorMap[k]);
      if (!sameMap) d.initialColorMap = { ...base };
    }
    if (this.type === NodeType.SOURCE) { d.resourceColor = this.resourceColor; d.limited = this.limited || undefined; }
    if (this.type === NodeType.GATE) d.gateMode = this.gateMode;
    if (this.type === NodeType.REGISTER) { d.value = this.value; d.formula = this.formula; }
    if (this.type === NodeType.CONVERTER) {
      if (this.batchLimit) d.batchLimit = this.batchLimit;
      if (this.completeBatch) d.completeBatch = true;
      d.inputAmount = this.inputAmount; d.outputColor = this.outputColor;
      if (this.inputRecipe && this.inputRecipe.length) d.inputRecipe = this.inputRecipe.map(i => ({ ...i }));
    }
    if (this.type === NodeType.DELAY) d.delay = this.delay;
    if (this.type === NodeType.QUEUE) {
      d.processTime = this.processTime;
      if (this.servers !== 1) d.servers = this.servers;
      if (this.maxLine) d.maxLine = this.maxLine;
      if (this.patience) d.patience = this.patience;
      if (this.processFormula) d.processFormula = this.processFormula;
    }
    return d;
  }

  loadJSON(d) {
    _assignFields(this, d);
    this.endOperator = _validOp(this.endOperator, '>=');
    this.markOperator = _validOp(this.markOperator, '>=');
    this.colorMap = _numericCounts(this.colorMap);
    const infiniteSource = this.type === NodeType.SOURCE && !this.limited;
    // A file written mid-run carries its baseline explicitly; in every other
    // case the live count IS the baseline, because the diagram was at rest when
    // it was written. Older files have neither field and keep the old meaning.
    this._initialResources = infiniteSource ? Infinity
      : (typeof d.initialResources === 'number' ? d.initialResources : this.resources);
    this._initialColorMap = _numericCounts(d.initialColorMap || this.colorMap);
    // _assignFields above copied these in as stray public fields; they are
    // read here and nowhere else, so drop them rather than let them ride along.
    delete this.initialResources;
    delete this.initialColorMap;
    if (infiniteSource) { this.resources = Infinity; }
    if (this.type === NodeType.SOURCE) this.produced = 0;
    if (this.type === NodeType.DRAIN) this.drained = 0;
    if (this.type === NodeType.DELAY) this._queue = [];
    if (this.type === NodeType.QUEUE) {
      this._fifo = []; this._procs = [];
      this.processed = 0; this.totalWait = 0; this.maxWait = 0; this.maxLen = 0;
      this.balked = 0; this.reneged = 0;
    }
    if (this.type === NodeType.TRADER) this.trades = 0;
    if (this.type === NodeType.CONVERTER) {
      this.batchLimit = Number.isFinite(this.batchLimit) ? Math.min(10000, Math.max(0, Math.floor(this.batchLimit))) : 0;
      this.inputRecipe = Array.isArray(d.inputRecipe) ? d.inputRecipe.map(i => ({ ...i })) : [];
    }
    return this;
  }
}

class MConnection {
  constructor(sourceId, targetId, type = ConnectionType.RESOURCE) {
    this.id = genId('c');
    this.sourceId = sourceId;
    this.targetId = targetId;
    this.type = type;
    this.label = '';

    // Rate (resource connections)
    this.rateMode = RateMode.FIXED;
    this.rate = 1;
    this.dice = '1d6';
    this.formula = '';

    // Timing
    this.interval = 1;     // fire every N steps
    this.intervalVar = ''; // optional period source; interval remains the fallback
    this.chance = 100;     // % chance to fire each interval

    // Filters
    this.colorFilter = '';  // only move resources of this color

    // Conditional activation (compares source's count to a threshold)
    this.condEnabled = false;
    this.condOperator = '>';  // '>' | '>=' | '<' | '<=' | '==' | '!=' | 'between'
    this.condValue = 0;
    this.condValue2 = 0;      // upper bound when condOperator === 'between'

    // State connections: variable name written to diagram.variables
    this.variableName = '';
    this.readReceived = false;
    this.readNet = false;

    // Trigger (state connection): fire the target node when the source fires.
    this.trigger = false;
    this.triggerChance = 100;  // % chance the trigger propagates each firing
    this.triggerEvery = 1;     // propagate only every Nth source firing (counter)

    // Activator (state connection): the target node may only fire while the
    // source value satisfies this condition.
    this.activator = false;
    this.actOperator = '>=';
    this.actValue = 0;
    this.actValue2 = 0;        // upper bound when actOperator === 'between'

    // Gate output weight (resource connection out of a Gate): relative share
    // for deterministic splits / weighted chance for probabilistic routing.
    this.weight = 1;
    // Optional: weight as a live formula over diagram variables (overrides
    // `weight` when non-empty), e.g. 'difficulty * 10'. Lets a gate's split
    // shift dynamically with simulation state, mirroring formula rates.
    this.weightFormula = '';

    // Modifier (state connection): adjust the target node's resources without
    // a resource flow. Four modes:
    //   'step'  — each step add a flat `modFactor` (e.g. +2 per step)
    //   'pulse' — when the source FIRES, add a flat `modFactor` (e.g. +1)
    //   'delta' — add `modFactor × (change in sourceValue)` when it changes
    //   'rate'  — each step add `modFactor × sourceValue` (interest / decay)
    this.modifier = false;
    this.modMode = 'rate';
    this.modFactor = 1;
    // Optional: amount/factor as a live formula over diagram variables
    // (overrides modFactor when non-empty), e.g. 'round(gold * 0.1)'.
    this.modFormula = '';

    // Reverse trigger (state): fire the target when the source FAILS to act
    // this step (e.g. pool was empty, limited source ran dry).
    this.reverseTrigger = false;

    // Condition reference (resource connections): 'source' tests source's own
    // value; 'variable' compares a named diagram variable instead.
    this.condRefMode = 'source';
    this.condVariable = '';
    this.condFormula = '';     // condRefMode 'formula': fires while it is nonzero

    // Distribution rate parameters (when rateMode === RateMode.DISTRIBUTION).
    this.distType = 'normal';   // 'normal' | 'uniform' | 'exponential' | 'poisson'
    this.distParam1 = 5;        // mean (normal/exp/poisson) or min (uniform)
    this.distParam2 = 2;        // std dev (normal) or max (uniform)

    // Visual path style: 'curve' (default) | 'straight' | 'ortho'
    this.pathStyle = 'curve';
    this.cpDx = 0;      // curve: control-point x offset from the auto-midpoint
    this.cpDy = 0;      // curve: control-point y offset from the auto-midpoint
    this.bendPct = 0.5; // ortho: default vertical-segment position when no waypoints
    this.waypoints = []; // ortho: explicit interior corner points [{x,y}, …] once hand-edited

    // Label pill position along the path (0 = source end, 1 = target end).
    this.labelT = 0.5;
  }

  toJSON() {
    return {
      id: this.id, sourceId: this.sourceId, targetId: this.targetId,
      type: this.type, label: this.label,
      rateMode: this.rateMode, rate: this.rate, dice: this.dice, formula: this.formula,
      distType: this.distType, distParam1: this.distParam1, distParam2: this.distParam2,
      interval: this.interval, intervalVar: this.intervalVar || undefined, chance: this.chance,
      colorFilter: this.colorFilter,
      condEnabled: this.condEnabled, condOperator: this.condOperator, condValue: this.condValue,
      condValue2: this.condValue2 || undefined,
      condRefMode: this.condRefMode !== 'source' ? this.condRefMode : undefined,
      condVariable: this.condVariable || undefined,
      condFormula: this.condFormula || undefined,
      variableName: this.variableName,
      readReceived: this.readReceived || undefined,
      readNet: this.readNet || undefined,
      trigger: this.trigger || undefined,
      triggerChance: this.triggerChance !== 100 ? this.triggerChance : undefined,
      triggerEvery: this.triggerEvery !== 1 ? this.triggerEvery : undefined,
      reverseTrigger: this.reverseTrigger || undefined,
      activator: this.activator || undefined,
      actOperator: this.actOperator, actValue: this.actValue,
      actValue2: this.actValue2 || undefined,
      weight: this.weight,
      weightFormula: this.weightFormula || undefined,
      modifier: this.modifier || undefined,
      modMode: this.modMode !== 'rate' ? this.modMode : undefined,
      modFactor: this.modFactor,
      modFormula: this.modFormula || undefined,
      pathStyle: this.pathStyle !== 'curve' ? this.pathStyle : undefined,
      cpDx: this.cpDx || undefined,
      cpDy: this.cpDy || undefined,
      bendPct: this.bendPct !== 0.5 ? this.bendPct : undefined,
      labelT: this.labelT !== 0.5 ? this.labelT : undefined,
      waypoints: (this.waypoints && this.waypoints.length) ? this.waypoints : undefined,
    };
  }

  loadJSON(d) {
    _assignFields(this, d);
    if (!Array.isArray(this.waypoints)) this.waypoints = [];
    this.condOperator = _validOp(this.condOperator, '>');
    if (this.readNet) this.readReceived = false;
    this.actOperator = _validOp(this.actOperator, '>=');
    return this;
  }
}

class MGroup {
  constructor(x, y, w, h) {
    this.id = genId('grp');
    this.x = x; this.y = y;
    this.w = Math.max(40, w); this.h = Math.max(30, h);
    this.label = 'Group';
    this.color = '#4a9eff';
    this.folded = [];     // ids of the nodes put away, fixed when it was folded; empty while open
    this.reading = '';    // the node inside whose value it shows when folded, if one was chosen
  }
  toJSON() {
    const d = { id: this.id, x: this.x, y: this.y, w: this.w, h: this.h, label: this.label, color: this.color };
    if (this.folded.length) d.folded = [...this.folded];
    if (this.reading) d.reading = this.reading;
    return d;
  }
  loadJSON(d) {
    const { folded, ...rest } = d;
    this.folded = Array.isArray(folded) ? folded.filter(id => typeof id === 'string') : [];
    return _assignFields(this, rest);
  }
}

class MNote {
  constructor(x, y) {
    this.id = genId('note');
    this.x = x; this.y = y;
    this.w = 160; this.h = 80;
    this.text = '';
    this.color = '#f6e05e';
  }
  toJSON() {
    return { id: this.id, x: this.x, y: this.y, w: this.w, h: this.h, text: this.text, color: this.color };
  }
  loadJSON(d) { return _assignFields(this, d); }
}

// On-canvas chart widget: a live line chart of one or more tracked nodes'
// values over the run, drawn directly into the diagram (distinct from the
// global timeline panel). Series are identified by node id.
class MChart {
  constructor(x, y) {
    this.id = genId('chart');
    this.x = x; this.y = y;
    this.w = 240; this.h = 150;
    this.label = 'Chart';
    this.nodeIds = [];      // tracked node ids, each plotted as a series
    // Visualization style: 'line' | 'area' | 'bars' | 'step'
    this.chartType = 'line';
  }
  toJSON() {
    return {
      id: this.id, x: this.x, y: this.y, w: this.w, h: this.h,
      label: this.label, nodeIds: [...this.nodeIds],
      chartType: this.chartType !== 'line' ? this.chartType : undefined,
    };
  }
  loadJSON(d) {
    _assignFields(this, d);
    this.nodeIds = [...this.nodeIds];
    if (!this.chartType) this.chartType = 'line';
    return this;
  }
}

// ── Components ───────────────────────────────────────────────────────────────
// Fields of node/connection JSON that name diagram variables: formulas hold
// expressions, condVariable a bare name.
const _COMPONENT_FORMULA_FIELDS = ['formula', 'weightFormula', 'modFormula', 'condFormula'];
// An identifier in an expression, skipping member names (Math.round).
const _IDENT_RE = /(?<![\w$.])[A-Za-z_$][\w$]*/g;

function _formulaIdents(expr) {
  return [...String(expr || '').matchAll(_IDENT_RE)].map(m => m[0]);
}

// A saved node as its model starts. Saved during a run it also has what it held at that moment,
// which is no start for a copy of it.
function nodeAtStart({ initialResources, initialColorMap, ...n }) {
  return { ...n, resources: initialResources ?? n.resources, colorMap: initialColorMap ?? n.colorMap };
}

// Diagram params (name → value) that a component's nodes/conns JSON uses.
function componentParams(nodes, conns, params) {
  const used = {};
  for (const item of [...nodes, ...conns]) {
    const names = _COMPONENT_FORMULA_FIELDS.flatMap(f => _formulaIdents(item[f]));
    if (item.condVariable) names.push(item.condVariable);
    for (const n of names) if (Object.prototype.hasOwnProperty.call(params, n)) used[n] = params[n];
  }
  return used;
}

function _renameComponentRefs(item, rename) {
  if (!Object.keys(rename).length) return item;
  const swap = n => (Object.prototype.hasOwnProperty.call(rename, n) ? rename[n] : n);
  for (const f of _COMPONENT_FORMULA_FIELDS) {
    if (typeof item[f] === 'string') item[f] = item[f].replace(_IDENT_RE, swap);
  }
  if (item.condVariable) item.condVariable = swap(item.condVariable);
  return item;
}

// What decides how a model plays, as a string: diagrams with equal keys give the same
// batch for the same seed. Takes Diagram.toJSON() and leaves out layout, notes, checks,
// names of the file and anything a reset undoes, so moving a node or being mid-run does
// not count as a change. Settings that are switched off are left out too. Node and state
// connection labels stay in: formulas read them by name.
function modelKey(json) {
  const without = (o, ...keys) => { const c = { ...o }; for (const k of keys) delete c[k]; return c; };
  const ai = json.aiPlayer;
  return JSON.stringify([
    json.nodes.map(n => ({
      ...without(n, 'x', 'y', 'resources', 'colorMap', 'initialResources', 'initialColorMap', 'value',
        ...(n.endEnabled ? [] : ['endOperator', 'endValue']), ...(n.markEnabled ? [] : ['markOperator', 'markValue'])),
      start: n.initialResources ?? n.resources, mix: Object.entries(n.initialColorMap ?? n.colorMap ?? {}),
    })),
    json.connections.map(c => without(c, c.type === ConnectionType.RESOURCE ? 'label' : '', 'pathStyle', 'cpDx', 'cpDy', 'bendPct', 'labelT', 'waypoints')),
    (json.resourceTypes || []).map(t => [t.name, t.color]),
    json.params, (json.customVars || []).map(v => without(v, 'value')), json.timeMode,
    ai?.enabled ? ai.profiles?.[ai.active - 1]?.rules || ai.rules : null,
  ]);
}

class Diagram {
  // Analysis copies reconstruct existing IDs. Only guard the synchronous load:
  // edits made while an asynchronous batch yields must keep their IDs.
  static analysisCopy(base) {
    const seq = _idSeq, copy = new Diagram();
    try {
      copy.loadJSON(typeof structuredClone === 'function' ? structuredClone(base) : JSON.parse(JSON.stringify(base)));
      return copy;
    } finally { _idSeq = seq; }
  }

  constructor() {
    this.nodes = new Map();
    this.connections = new Map();
    this._adj = null;     // outgoing/incoming index, see _adjacency()
    this.groups = new Map();
    this.notes = new Map();
    this.charts = new Map();
    // Named resource types: [{ name, color }]. The color is the underlying key
    // resources are tracked by (colorMap), so this is a human-readable naming
    // layer over the existing color-based engine — no engine changes needed.
    this.resourceTypes = [];
    this.variables = {};  // shared store, refreshed each step from state connections
    this.params = {};     // user-defined constants seeded into variables before each step
    // Custom variables: [{name, kind:'interval'|'array'|'dice'|'math',
    //   min, max, values:[…], dice:'XdY', formula:'…',
    //   dist:'uniform'|'gaussian', update:'step'|'play', value}].
    // Evaluated by the engine (see update), then seeded into `variables`
    // for formulas — state connections override.
    this.customVars = [];
    // Time mode: 'sync' (turn-based — every automatic node fires each step) or
    // 'async' (real-time — each automatic node fires on its own fireEvery rhythm).
    this.timeMode = 'sync';
    // Run seed: when set, every stochastic decision in a live run draws from a
    // seeded RNG, so the run is bit-for-bit reproducible. '' = unseeded (delegates
    // to Math.random). Applied by the engine on reset(); mirrors the CLI --seed.
    this.seed = '';
    // Artificial player: scripted actor that fires interactive nodes during a
    // run, on an interval or when a variable condition holds.
    this.aiPlayer = { enabled: false, rules: [] };
    // Design tests: assertion strings (js/assertions.js grammar) saved with
    // the diagram. Checked in the Checks rail panel and by `cli.js --check`.
    this.assertions = [];
    // Simulation-wide presentation + file metadata (edited in the default
    // properties panel): name/description, canvas background, UI color scheme,
    // display font (Google Fonts), a captured thumbnail, and timestamps.
    this.meta = Diagram.defaultMeta();
  }

  static defaultMeta() {
    return {
      name: '', description: '',
      bgColor: '',        // '' = theme default canvas background
      scheme: 'default',  // UI accent scheme key (see app COLOR_SCHEMES)
      font: '',           // '' = default font stack; else a Google Fonts family
      thumbnail: '',      // small data-URL snapshot of the canvas
      created: Date.now(), modified: Date.now(),
    };
  }

  addNode(n) { this.nodes.set(n.id, n); return n; }

  removeNode(id) {
    this._adj = null;
    this.nodes.delete(id);
    for (const [cid, c] of this.connections)
      if (c.sourceId === id || c.targetId === id) this.connections.delete(cid);
  }

  addConnection(c) { this._adj = null; this.connections.set(c.id, c); return c; }
  removeConnection(id) { this._adj = null; this.connections.delete(id); }

  // Protect the entire model: derived values can outlive their input rows.
  // New diagrams start unmarked. Undo takes the data and flag back together.
  get linksBlocked() { return !!this.meta.blockSharing; }

  // Insert a saved component ({nodes, conns, params?} as JSON) with fresh ids,
  // offset so it does not cover the original. Each param the component uses
  // gets the value from `values` (else its saved default) under its own name,
  // or name_2, name_3... when the diagram already has it, with the copy's
  // formulas renamed to match, so every copy can be tuned on its own.
  // Returns the new node ids.
  // offset: a number (same shift on both axes) or { x, y }.
  insertComponent(comp, values = {}, offset = 40) {
    if (comp.blockSharing) this.meta.blockSharing = true;
    const ox = typeof offset === 'object' ? offset.x : offset;
    const oy = typeof offset === 'object' ? offset.y : offset;
    const rename = {};
    for (const [name, def] of Object.entries(comp.params || {})) {
      let k = 1, to = name;
      while (Object.prototype.hasOwnProperty.call(this.params, to)) to = `${name}_${++k}`;
      const v = Number(values[name] ?? def);
      this.params[to] = isFinite(v) ? v : def;
      if (to !== name) rename[name] = to;
    }
    const idMap = new Map();
    for (const nd of comp.nodes) {
      const node = new MNode(nd.type, nd.x + ox, nd.y + oy);
      node.loadJSON(_renameComponentRefs({ ...nodeAtStart(nd), id: node.id, x: nd.x + ox, y: nd.y + oy }, rename));
      this.addNode(node);
      idMap.set(nd.id, node.id);
    }
    for (const cd of comp.conns) {
      const sId = idMap.get(cd.sourceId), tId = idMap.get(cd.targetId);
      if (!sId || !tId) continue;
      const conn = new MConnection(sId, tId, cd.type);
      conn.loadJSON(_renameComponentRefs({ ...cd, id: conn.id, sourceId: sId, targetId: tId }, rename));
      this.addConnection(conn);
    }
    return [...idMap.values()];
  }

  addGroup(g) { this.groups.set(g.id, g); return g; }
  removeGroup(id) { this.groups.delete(id); }

  // Folding a group only puts its nodes out of sight. Nothing that plays a model reads it.
  // Which folded group each hidden node is in.
  foldedNodes() {
    const at = new Map();
    for (const g of this.groups.values()) for (const id of g.folded) if (this.nodes.has(id)) at.set(id, g);
    return at;
  }

  // The nodes a group holds: those it was folded with, or while it is open those whose
  // center is inside its frame and in no folded group.
  groupMembers(g) {
    const at = this.foldedNodes(), on = g.folded.some(id => this.nodes.has(id));
    return [...this.nodes.values()].filter(n => (on ? at.get(n.id) === g
      : !at.has(n.id) && n.x >= g.x && n.x <= g.x + g.w && n.y >= g.y && n.y <= g.y + g.h));
  }

  // The node whose value stands for a folded group: the chosen one, or else one that a
  // chart follows, a pool that supplies the rest of the model, a pool, or the first.
  groupReading(g) {
    const all = this.groupMembers(g), ids = new Set(all.map(n => n.id)), pools = all.filter(n => n.type === NodeType.POOL);
    const charted = new Set([...this.charts.values()].flatMap(c => c.nodeIds));
    return all.find(n => n.id === g.reading) || all.find(n => charted.has(n.id))
      || pools.find(n => this.outgoing(n.id).some(c => c.type === ConnectionType.RESOURCE && !ids.has(c.targetId))) || pools[0] || all[0] || null;
  }

  // Each node is folded away in one group at most. An id with no node stays listed: undo can
  // take a node away and redo bring it back, into the group it was folded in.
  _checkFolds() {
    const taken = new Set();
    for (const g of this.groups.values()) g.folded = g.folded.filter(id => !taken.has(id) && taken.add(id));
  }

  addNote(n) { this.notes.set(n.id, n); return n; }
  removeNote(id) { this.notes.delete(id); }

  addChart(c) { this.charts.set(c.id, c); return c; }
  removeChart(id) { this.charts.delete(id); }

  // Where a resource without a type name comes from, to tell unnamed ones apart: a
  // new source makes orange units and a pool's starting amount is grey, so even a
  // small model holds two.
  resourceOrigin(color) {
    const is = c => String(c || '').toLowerCase() === String(color || '').toLowerCase();
    const makers = [...this.nodes.values()].filter(n => (n.type === NodeType.SOURCE && is(n.resourceColor))
      || (n.type === NodeType.CONVERTER && this.outgoing(n.id).some(c => c.type === ConnectionType.RESOURCE && is(c.colorFilter || n.outputColor))));
    if (makers.length) return `From ${makers[0].label || makers[0].type}${makers.length > 1 ? ` and ${makers.length - 1} more` : ''}`;
    if ([...this.nodes.values()].some(n => Object.keys(n._initialColorMap || {}).some(is))) return 'Starting stock';
    return is(DEFAULT_COLOR) && [...this.connections.values()].some(c => c.modifier) ? 'From modifiers' : 'Unnamed resource';
  }

  // Human-readable name of the resource type whose color matches, or null.
  resourceTypeName(color) {
    if (!color) return null;
    const target = String(color).toLowerCase();
    const t = this.resourceTypes.find(rt => rt.color && rt.color.toLowerCase() === target);
    return t ? t.name : null;
  }

  // The engine tracks a resource by its color, so recoloring a type has to move
  // everything of that color with it: what makes it, holds it, waits with it and
  // filters for it. Otherwise the type keeps its name and loses its resource.
  recolorResource(from, to) {
    from = String(from).toLowerCase();
    for (const n of this.nodes.values())
      for (const k of NODE_COLOR_FIELDS) if (n[k]) n[k] = swapColor(n[k], from, to);
    for (const c of this.connections.values()) if (c.colorFilter) c.colorFilter = swapColor(c.colorFilter, from, to);
  }

  // Whether any type, node or filter already uses this color.
  usesColor(color) {
    const probe = String(color).toLowerCase(), hit = v => JSON.stringify(v ?? null).toLowerCase().includes(`"${probe}"`);
    return this.resourceTypes.some(t => hit(t.color)) || [...this.connections.values()].some(c => hit(c.colorFilter))
      || [...this.nodes.values()].some(n => NODE_COLOR_FIELDS.some(k => hit(n[k])));
  }

  // Icon of the resource type whose color matches (built-in name or SVG data URL), or null.
  resourceTypeIcon(color) {
    if (!color) return null;
    const target = String(color).toLowerCase();
    const t = this.resourceTypes.find(rt => rt.color && rt.color.toLowerCase() === target);
    return (t && t.icon) || null;
  }

  // Connections leaving / entering a node, in connection order. Served from an
  // adjacency index: scanning every connection per call made a 1000-node step
  // quadratic. The arrays are shared and frozen, so callers must copy to edit.
  // Static shares only. Reading odds in a panel must never sample a formula.
  commandOptions(node) {
    if (node?.type !== NodeType.SOURCE || !node.chooseOne) return null;
    const options = [];
    let total = 0;
    for (const wire of this.outgoing(node.id)) {
      if (wire.type !== ConnectionType.STATE || !wire.trigger || !this.nodes.has(wire.targetId)) continue;
      const w = Number(wire.weight);
      const weight = Number.isFinite(w) ? Math.max(0, Math.min(w, MAX_WEIGHT)) : 0;
      if (weight) options.push({ wire, weight });
      total += weight;
    }
    // Reordering stored wires must not reassign a seeded ticket.
    options.sort((a, b) => a.wire.id < b.wire.id ? -1 : a.wire.id > b.wire.id ? 1 : 0);
    return { options, total };
  }

  commandShare(node, conn) {
    const group = this.commandOptions(node);
    if (!group?.total) return 'Off';
    const weight = group.options.find(o => o.wire === conn)?.weight || 0;
    return weight ? weight + '/' + group.total : 'Off';
  }

  outgoing(nodeId) { return this._adjacency().out.get(nodeId) || _NO_CONNS; }
  incoming(nodeId) { return this._adjacency().in.get(nodeId) || _NO_CONNS; }

  // Built lazily, dropped by every Diagram method that changes the connection
  // set, and rebuilt if the map changed size behind our back (e.g. a direct
  // connections.clear()). The engine also drops it at the start of every step
  // and reset, which covers an endpoint edited in place on a live connection.
  _adjacency() {
    let a = this._adj;
    if (a && a.size === this.connections.size) return a;
    a = { size: this.connections.size, out: new Map(), in: new Map() };
    for (const c of this.connections.values()) {
      let o = a.out.get(c.sourceId); if (!o) a.out.set(c.sourceId, o = []); o.push(c);
      let i = a.in.get(c.targetId); if (!i) a.in.set(c.targetId, i = []); i.push(c);
    }
    for (const l of a.out.values()) Object.freeze(l);
    for (const l of a.in.values()) Object.freeze(l);
    this._adj = a;
    return a;
  }
  invalidateAdjacency() { this._adj = null; }

  toJSON() {
    return {
      // Schema version: bump when a field's meaning changes (not when fields
      // are merely added — absent fields default safely in loadJSON).
      version: 1,
      _idSeq,
      nodes: [...this.nodes.values()].map(n => n.toJSON()),
      connections: [...this.connections.values()].map(c => c.toJSON()),
      groups: this.groups.size ? [...this.groups.values()].map(g => g.toJSON()) : undefined,
      notes: this.notes.size ? [...this.notes.values()].map(n => n.toJSON()) : undefined,
      charts: this.charts.size ? [...this.charts.values()].map(c => c.toJSON()) : undefined,
      resourceTypes: this.resourceTypes.length
        ? this.resourceTypes.map(t => (t.icon ? { name: t.name, color: t.color, icon: t.icon } : { name: t.name, color: t.color })) : undefined,
      variables: { ...this.variables },
      params: Object.keys(this.params).length ? { ...this.params } : undefined,
      customVars: this.customVars.length
        ? this.customVars.map(r => ({ ...r, values: Array.isArray(r.values) ? [...r.values] : undefined,
            columns: Array.isArray(r.columns) ? [...r.columns] : undefined,
            rows: Array.isArray(r.rows) ? r.rows.map(x => [...x]) : undefined }))
        : undefined,
      timeMode: this.timeMode !== 'sync' ? this.timeMode : undefined,
      seed: this.seed ? this.seed : undefined,
      aiPlayer: this.aiPlayer?.rules?.length || this.aiPlayer?.profiles?.length
        ? Diagram.copyPlayer(this.aiPlayer) : undefined,
      assertions: this.assertions.length ? [...this.assertions] : undefined,
      meta: { ...this.meta },
    };
  }

  // Profile zero is the original rule list. Snapshots must not share edits
  // to inactive profiles with the current diagram.
  static copyPlayer(ai) {
    const copy = rules => Array.isArray(rules) ? rules.map(r => ({ ...r })) : [];
    const player = { enabled: !!ai?.enabled, rules: copy(ai?.rules) };
    if (Array.isArray(ai?.profiles) && ai.profiles.length) {
      player.profiles = ai.profiles.map(p => ({ name: String(p?.name || ''), rules: copy(p?.rules) }));
      if (Number.isInteger(ai.active) && ai.active > 0 && ai.active <= player.profiles.length)
        player.active = ai.active;
    }
    return player;
  }

  get playerRules() {
    const ai = this.aiPlayer;
    return ai?.profiles?.[ai.active - 1]?.rules || ai?.rules || [];
  }

  loadJSON(data) {
    for (const rv of data.customVars || data.randomVars || []) {
      if (rv?.kind !== 'series') continue;
      if (!VALID_IDENT.test(rv.name) || typeof rv.name !== 'string' || ['step', '__proto__', '__prev'].includes(rv.name))
        throw new Error('Invalid series name');
      validateSeries(rv);
    }
    // Migration point: files without `version` predate the marker and parse
    // as v1. When v2 lands, transform `data` here before loading.
    const v = data.version || 1;
    if (v > 1) console.warn(`Diagram file is schema v${v}; this build reads v1 — loading best-effort.`);
    this._adj = null;
    this.nodes.clear();
    this.connections.clear();
    this.groups.clear();
    this.notes.clear();
    this.charts.clear();
    _idSeq = Math.max(_idSeq, data._idSeq || 0);
    this.resourceTypes = (data.resourceTypes || []).map(t => (t.icon && !resourceIconProblem(t.icon)
      ? { name: t.name, color: t.color, icon: t.icon } : { name: t.name, color: t.color }));
    this.variables = { ...(data.variables || {}) };
    this.params = { ...(data.params || {}) };
    // `randomVars` is the pre-rename key for what is now `customVars`.
    this.customVars = (data.customVars || data.randomVars || []).map(r => ({ ...r, values: Array.isArray(r.values) ? [...r.values] : [],
      ...(Array.isArray(r.rows) ? { rows: r.rows.map(x => [...x]), columns: [...(r.columns || [])], weights: [...(r.weights || [])] } : {}) }));
    this.timeMode = data.timeMode || 'sync';
    this.seed = data.seed || '';
    this.aiPlayer = Diagram.copyPlayer(data.aiPlayer);
    this.assertions = [...(data.assertions || [])];
    this.meta = { ...Diagram.defaultMeta(), ...(data.meta || {}) };
    for (const nd of data.nodes) {
      // Constructed with plain defaults: loadJSON checks the file's values against them.
      const node = new MNode(nd.type, 0, 0);
      node.loadJSON(nd);
      this.nodes.set(node.id, node);
    }
    for (const cd of data.connections) {
      const conn = new MConnection(cd.sourceId, cd.targetId, cd.type);
      conn.loadJSON(cd);
      this.connections.set(conn.id, conn);
    }
    for (const gd of (data.groups || [])) {
      const g = new MGroup(0, 0, 40, 30);
      g.loadJSON(gd);
      this.groups.set(g.id, g);
    }
    this._checkFolds();
    for (const nd of (data.notes || [])) {
      const note = new MNote(0, 0);
      note.loadJSON(nd);
      this.notes.set(note.id, note);
    }
    for (const cd of (data.charts || [])) {
      const chart = new MChart(0, 0);
      chart.loadJSON(cd);
      this.charts.set(chart.id, chart);
    }
  }
}
