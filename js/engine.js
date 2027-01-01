// Whole units from a fractional amount, rounded up with chance equal to the
// fraction: 0.48 moves 1 unit 48% of the time. Plain rounding moved nothing
// for every amount under 0.5, so 2% churn stalled at 24 players and a 0.3
// flow never ran. A whole amount draws no random number, so integer models
// keep their exact traces. Sign-aware, for negative modifier deltas.
function unitUpChance(frac) {
  return frac < 1e-9 ? 0 : frac > 1 - 1e-9 ? 1 : frac;
}

function roundUnits(x) {
  const a = Math.abs(x), f = Math.floor(a), chance = unitUpChance(a - f);
  const n = f + (chance === 1 || (chance !== 0 && SimRandom.random() < chance) ? 1 : 0);
  return x < 0 ? -n : n;
}

// A batch statistic for display: 4 significant figures, so a 0.4% rate shows
// as 0.004 instead of 0, and whole numbers once they are that large.
function fmtStat(v) {
  if (!isFinite(v)) return String(v);
  return Math.abs(v) >= 1e4 ? String(Math.round(v)) : String(Number(v.toPrecision(4)));
}

// Paired difference b - a between two batches whose run r used the same seed
// (a sweep's common random numbers): mean and 95% interval of the per-run
// differences. Pairing cancels the luck both runs share, so it sees changes
// far smaller than two separate intervals can. sign is 1 or -1 when the
// interval excludes 0, else 0. null when the batches do not pair up.
function pairedDiff(a, b) {
  if (!a || !b || !a.length || a.length !== b.length) return null;
  const { mean, lo, hi } = meanInterval(a.map((x, i) => b[i] - x), 1.959964, false);
  return { mean, lo, hi, sign: a.length < 2 ? 0 : lo > 0 ? 1 : hi < 0 ? -1 : 0 };
}

// What to call a flow's resource. Text output adds the color code to one without a
// type name; the page shows a swatch instead.
function resourceLabel(f, code = false) {
  return f.name || (f.origin || 'Unnamed resource') + (code ? ` (${f.color})` : '');
}

// Each resource's net per step at every sweep value, from the batches'
// flows: [{color, name, cells: [{mean, lo, hi, sign, samples}]}], first seen
// first. A resource that did not move at a value counts as 0 in every run,
// so cells pair run by run with pairedDiff.
function sweepFlows(results) {
  const names = new Map();
  for (const r of results) for (const f of r.flows || []) if (!names.has(f.color)) names.set(f.color, f);
  return [...names].map(([color, { name, origin }]) => ({ color, name, origin, cells: results.map(r => {
    const f = (r.flows || []).find(x => x.color === color);
    const samples = f ? f.samples : new Array(r.runs).fill(0);
    const { mean, lo, hi } = meanInterval(samples, 1.959964, false);
    return { mean, lo, hi, sign: samples.length < 2 ? 0 : lo > 0 ? 1 : hi < 0 ? -1 : 0, samples };
  }) }));
}

// Parameter values where a sweep's mean crosses 0, linear between the two
// swept values on either side (a mean of exactly 0 gives that value).
// ponytail: straight line between neighbours; a finer sweep sharpens it.
function balancePoints(values, cells) {
  const out = [];
  for (let i = 0; i < cells.length; i++) {
    const a = cells[i].mean;
    if (a === 0) { out.push(values[i]); continue; }
    const b = i + 1 < cells.length ? cells[i + 1].mean : 0;
    if (i + 1 < cells.length && b !== 0 && a * b < 0) {
      out.push(Number((values[i] + (values[i + 1] - values[i]) * (a / (a - b))).toPrecision(6)));
    }
  }
  return out;
}

// Each balance point with its 95% range: [{x, lo, hi}], lo and hi where the
// interval's edges cross 0 (the nearest crossing of each), null on a side
// the sweep cannot bound. With one edge found, it sits on its side of x.
// ponytail: pointwise band, read off the same straight lines as the mean.
function balanceRanges(values, cells) {
  const edges = ['lo', 'hi'].map(k => balancePoints(values, cells.map(c => ({ mean: c[k] }))));
  const nearest = (xs, x) => (xs.length ? xs.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a)) : null);
  return balancePoints(values, cells).map(x => {
    const e = edges.map(xs => nearest(xs, x)).filter(v => v != null);
    if (e.length === 2) return { x, lo: Math.min(...e), hi: Math.max(...e) };
    if (e.length === 1) return e[0] <= x ? { x, lo: e[0], hi: null } : { x, lo: null, hi: e[0] };
    return { x, lo: null, hi: null };
  });
}

// Runs per value for a range of ±target, a round number at most half the
// current half-width: the width shrinks with the square root of the runs,
// so it is runs * (halfWidth / target)^2, to 2 significant digits. null when
// there is no width.
function runsFor(halfWidth, runs) {
  if (!(halfWidth > 0) || !(runs > 0)) return null;
  const t = 10 ** Math.floor(Math.log10(halfWidth / 2));
  const target = Number(([5, 2, 1].find(m => m * t <= halfWidth / 2) * t).toPrecision(1));
  return { target, runs: Number(Math.ceil(runs * (halfWidth / target) ** 2).toPrecision(2)) };
}

// Sweep range to zoom in on the first balance point: its 95% range (an open
// side stops at the sweep's end), padded by a quarter of its width each side
// so the next sweep's range lands inside rather than at its ends, rounded
// outward to 4 decimals. null with no crossing, no width, or when the range
// is the whole sweep.
function zoomRange(values, cells) {
  const b = balanceRanges(values, cells)[0];
  if (!b || (b.lo == null && b.hi == null)) return null;
  const lo = b.lo ?? Math.min(...values), hi = b.hi ?? Math.max(...values), pad = (hi - lo) / 4;
  if (!(hi > lo)) return null;
  return { from: Math.floor((lo - pad) * 1e4) / 1e4, to: Math.ceil((hi + pad) * 1e4) / 1e4 };
}

// The balance points as a sentence: "rate ≈ 2 (95% range 1.8..2.3)", or
// "stays above 0 from rate=1 to 4" when the net never crosses 0. An open
// side reads "past" or "before" the sweep's last or first value.
function balanceText(name, values, cells) {
  const at = balanceRanges(values, cells);
  if (!at.length) return `stays ${cells.every(c => c.mean > 0) ? 'above' : 'below'} 0 from ${name}=${values[0]} to ${values.at(-1)}`;
  const min = Math.min(...values), max = Math.max(...values);
  return at.map(({ x, lo, hi }) => {
    const range = lo == null && hi == null ? 'wider than the sweep'
      : `${lo == null ? `before ${min}` : fmtStat(lo)}..${hi == null ? `past ${max}` : fmtStat(hi)}`;
    const need = lo != null && hi != null && cells[0].samples ? runsFor((hi - lo) / 2, cells[0].samples.length) : null;
    return `${name} ${values.includes(x) ? '=' : '≈'} ${fmtStat(x)} (95% range ${range}`
      + `${need ? `; ±${fmtStat(need.target)} needs about ${need.runs} runs` : ''})`;
  }).join(', ');
}

// Elasticity of a node to a parameter from three paired batches (run r used
// the same seed in each): the percent change in the node's mean per 1% change
// in the parameter, ((high - low) / baseline) / (2 * delta), with the 95%
// interval of the run-by-run high - low. clear when the interval excludes 0.
// null when the baseline mean is about 0 or the batches do not pair.
// ponytail: the baseline mean is taken as exact; its own noise is ignored.
function elasticity(base, low, high, delta) {
  if (!base || !base.length || base.length !== low.length) return null;
  const B = base.reduce((t, x) => t + x, 0) / base.length;
  const pd = pairedDiff(low, high);
  if (!pd || Math.abs(B) < 1e-9) return null;
  const k = 1 / (B * 2 * delta);
  const [lo, hi] = k > 0 ? [pd.lo * k, pd.hi * k] : [pd.hi * k, pd.lo * k];
  return { e: pd.mean * k, lo, hi, clear: pd.sign !== 0 };
}

// What a sweep, a grid or a comparison measures of each milestone. of(res) gives
// one value per run, in run order, or null for a model without that milestone;
// stat(res) the mean and its 95% interval (a share of runs is never read as certain).
function markMetrics(res) {
  return (res.marks || []).flatMap(m => {
    const of = k => r => { const x = (r.marks || []).find(o => o.id === m.id && o.op === m.op && o.value === m.value); return x ? x.runs.map(k) : null; };
    return [['reached (%)', t => (t[0] === null ? 0 : 1), 100, true], ['held (% of steps)', t => t[1], 100, false], ['longest stretch', t => t[2], 1, false]]
      .map(([what, k, x, share]) => metric(`${m.label} ${m.op} ${m.value} ${what}`, of(t => k(t) * x), x, share));
  });
}

// One thing measured of a batch: of(res) its value in every run, stat(res) the mean
// and 95% interval. A share of runs is measured in units of x = 100 percent.
// needs(res, want) is how many runs in all it takes to know the mean within ±want.
function metric(label, of, x = 1, share = true) {
  const values = r => of(r).map(v => v / x);
  return { label, of, stat: r => { const s = meanInterval(values(r), 1.959964, share); return { mean: s.mean * x, lo: s.lo * x, hi: s.hi * x }; },
    needs: (r, want) => {
      const xs = values(r);
      // A share of runs is 0 or 1 by nature. Anything else that never varied says nothing yet.
      return x === 1 && xs.every(v => v === xs[0]) ? null : runsWithin(xs, want / x, share);
    } };
}

// The rows a sensitivity analysis measures for a batch result: each tracked
// node, plus the goal and the milestones when the model has them. of(res) gives a row's per-run
// values in run order, so batches that share seeds pair up.
function sensitivityRows(res, steps) {
  const hits = id => r => r.endNodes.map(e => ((id == null ? e != null : e === id) ? 100 : 0));
  const rows = res.nodes.map((n, i) => metric(n.label || n.type, r => r.nodes[i].samples));
  if (res.goals.length || res.endedRate > 0) {
    rows.push(metric('Goal reached (%)', hits(null), 100));
    rows.push(metric(`Steps to goal (capped at ${steps})`, r => r.endAt.map(e => (e == null ? steps : e)), 1, false));
    if (res.goals.length > 1) res.goals.forEach(g => rows.push(metric(`Ended by ${g.label} (%)`, hits(g.id), 100)));
  }
  return [...rows, ...markMetrics(res)];
}

// Search one parameter for the setting that meets a target: a rough pass over the
// range, then halving towards the edge nearest the current value, the smallest
// change that does it. A generator, so the page and the CLI drive it each their
// own way: it yields a value to test and is sent back that value's {mean, lo, hi}.
// `just` meets the target on the mean, `clear` with its whole interval. A target
// met only in a gap between two rough points is missed; `edges` counts the places
// it starts or stops being met.
function* seekTarget({ from, to, step, current, op, target }) {
  if (from > to) [from, to] = [to, from];
  const seen = new Map();
  const snap = v => Math.min(to, Math.max(from, Number((Math.round(v / step) * step).toPrecision(12))));
  function* at(v) { if (!seen.has(v)) seen.set(v, yield v); return seen.get(v); }
  const points = () => [...seen].sort((a, b) => a[0] - b[0]);
  for (let i = 0; i <= 6; i++) yield* at(snap(from + (to - from) * i / 6));
  if (current >= from && current <= to) yield* at(current);
  const meets = v => (op === '<=' ? v <= target : v >= target);
  function* edge(ok, near) {
    const pts = points(), pairs = [];
    const closest = list => list.reduce((b, p) => (Math.abs(p[0] - near) < Math.abs(b[0] - near) ? p : b));
    if (!pts.some(p => ok(p[1]))) return null;
    if (pts.every(p => ok(p[1]))) { const [value, stat] = closest(pts); return { value, stat, edges: 0 }; }
    pts.forEach((p, i) => { const q = pts[i + 1]; if (q && ok(p[1]) !== ok(q[1])) pairs.push(ok(p[1]) ? [p[0], q[0]] : [q[0], p[0]]); });
    // By the middle of the gap: both sides of a narrow window share its one good point.
    let [, yes, no] = closest(pairs.map(([y, n]) => [(y + n) / 2, y, n]));
    for (;;) {
      const mid = snap((yes + no) / 2);
      if (mid <= Math.min(yes, no) || mid >= Math.max(yes, no)) break;
      if (ok(yield* at(mid))) yes = mid; else no = mid;
    }
    return { value: yes, stat: seen.get(yes), edges: pairs.length };
  }
  const just = yield* edge(s => meets(s.mean), current);
  const clear = just && (yield* edge(s => meets(op === '<=' ? s.hi : s.lo), just.value));
  const pts = points();
  const [value, stat] = pts.reduce((b, p) => (Math.abs(p[1].mean - target) < Math.abs(b[1].mean - target) ? p : b));
  return { just, clear, closest: { value, stat }, now: seen.get(current) || null, met: seen.has(current) && meets(seen.get(current).mean),
    points: pts.map(([value, stat]) => ({ value, stat })) };
}

// Faucets and sinks: where each resource colour enters and leaves the
// economy over a run, from the engine's ledger ({made, used}: Maps of
// id -> Map colour -> amount; Maps, so ids from a loaded diagram such as
// __proto__ are plain keys). Faucets are sources, converter outputs and positive modifiers;
// sinks are drains, converter inputs, queue losses, negative modifiers and
// anything sent into a source. Ids are nodes, or connections for modifiers.
// One entry per colour, busiest first.
function faucetSinkReport(diagram, ledger, steps) {
  const per = Math.max(1, steps || 0);
  const nameOf = id => {
    const n = diagram.nodes.get(id);
    if (n) return n.label || n.type;
    const c = diagram.connections.get(id);
    if (!c) return id;
    const end = nid => { const m = diagram.nodes.get(nid); return (m && (m.label || m.type)) || '?'; };
    return `${end(c.sourceId)} → ${end(c.targetId)} (modifier)`;
  };
  const byColor = new Map();
  const at = color => {
    if (!byColor.has(color)) byColor.set(color, { color, name: diagram.resourceTypeName(color), origin: diagram.resourceOrigin(color), faucets: [], sinks: [] });
    return byColor.get(color);
  };
  for (const [kind, list] of [['made', 'faucets'], ['used', 'sinks']]) {
    for (const [id, colors] of (ledger && ledger[kind]) || []) {
      for (const [color, total] of colors) {
        if (total > 0) at(color)[list].push({ id, label: nameOf(id), total, perStep: total / per });
      }
    }
  }
  const out = [...byColor.values()].map(g => {
    const made = g.faucets.reduce((t, f) => t + f.total, 0);
    const used = g.sinks.reduce((t, f) => t + f.total, 0);
    for (const f of g.faucets) f.share = f.total / made;
    for (const f of g.sinks) f.share = f.total / used;
    g.faucets.sort((a, b) => b.total - a.total);
    g.sinks.sort((a, b) => b.total - a.total);
    return { ...g, made, used, net: made - used, netPerStep: (made - used) / per };
  });
  return out.sort((a, b) => (b.made + b.used) - (a.made + a.used));
}

// Each parameter's influence: the mean |elasticity| over its defined cells,
// where a cell the runs cannot tell from 0 counts as 0 so noise never ranks.
// matrix[param][row] is an elasticity() result or null.
function sensitivityScores(matrix) {
  return matrix.map(col => {
    const defined = col.filter(c => c != null && isFinite(c.e));
    return defined.length ? defined.reduce((t, c) => t + (c.clear ? Math.abs(c.e) : 0), 0) / defined.length : 0;
  });
}

// How much two params work together, from four paired batches (run r used
// the same seed in each): A's effect when B is high minus its effect when B
// is low, run by run, as a pairedDiff. 0 means the two simply add up; a
// clear non-zero mean means one changes what the other does.
function interaction(y00, y10, y01, y11) {
  if (![y10, y01, y11].every(y => y && y.length === (y00 || []).length)) return null;
  return pairedDiff(y00.map((x, i) => y10[i] - x), y01.map((x, i) => y11[i] - x));
}

// A paired difference for a table cell: "+1.5 (0.2..2.8) *", the mark when it
// is clear at 95%.
function fmtDiff(pd) {
  const sgn = v => (v > 0 ? '+' : '') + fmtStat(v);
  return `${sgn(pd.mean)} (${fmtStat(pd.lo)}..${fmtStat(pd.hi)})${pd.sign ? ' *' : ''}`;
}

// Ranks (1-based) of the runs that bound quantile p of n runs at 95%, with no
// assumption about the distribution: the count of runs at or below the true
// quantile is Binomial(n, p). lo 0 means below the first run, hi n + 1 above
// the last (the batch cannot bound that side).
function quantileRanks(n, p, conf = 0.95) {
  const a = (1 - conf) / 2;
  // log pmf by recurrence, scaled by its peak, so a big n does not underflow.
  const lp = [n * Math.log1p(-p)];
  for (let k = 0; k < n; k++) lp.push(lp[k] + Math.log((n - k) / (k + 1)) + Math.log(p / (1 - p)));
  const top = lp.reduce((m, v) => (v > m ? v : m), -Infinity);
  const w = lp.map(v => Math.exp(v - top)), total = w.reduce((x, y) => x + y, 0);
  let lo = 0, hi = n + 1, below = 0; // below = P(B < k)
  for (let k = 0; k <= n + 1; k++) {
    if (below <= a) lo = k;
    if (below >= 1 - a) { hi = k; break; }
    if (k <= n) below += w[k] / total;
  }
  return { lo, hi };
}

// Runs it takes before quantile p has a 95% bound on both sides (quantileRanks):
// 36 for p10 and p90, 72 for p5 and p95, 368 for p1 and p99.
function tailRuns(p) {
  return Math.ceil(Math.log(0.025) / Math.log(Math.max(p, 1 - p)));
}

// How sure a batch is of a mean, as a table cell: the 95% interval, and a note when
// fewer than ten runs stand apart from a value most of them share. Runs that all
// agree have no interval to give: `drew` false (nothing random was drawn) makes the
// value exact, and otherwise a different run may just not have come up yet.
function meanReadout(s, drew = true) {
  if (!drew) return { text: 'exact', note: '' };
  if (s.n < 2) return { text: 'n/a', note: '' };
  if (!s.apart) return { text: `same in ${s.n}/${s.n}`, note: '' };
  return { text: `${fmtStat(s.lo)} to ${fmtStat(s.hi)}`,
    note: s.apart < 10 && s.apart < s.n / 2 ? `${s.apart}/${s.n} not ${fmtStat(s.p50)}` : '' };
}

// The most runs in 100 that could still differ, 95% sure, when none of n did.
const unseenRate = n => fmtStat((1 - 0.05 ** (1 / n)) * 100);

// One line for a batch whose values agree at every recorded step. Runs can still differ
// between those steps, which shows in when they ended, their milestones or their flows.
function sameSummary(res) {
  if (!res.drew) return 'Every run is the same. Nothing in it was left to chance.';
  if (res.runs < 2) return 'One run shows no spread.';
  const alike = xs => xs.every(x => String(x) === String(xs[0]));
  if (![res.endAt, res.endNodes, ...res.marks.map(m => m.runs), ...res.flows.map(f => f.samples)].every(alike)) return 'No variation across runs at the recorded steps.';
  return `Same in all ${res.runs} runs at the recorded steps. Chance was in play, so up to ${unseenRate(res.runs)}% of runs could still differ (95% sure).`;
}

// One line on a batch's goal: how often runs reached it, the steps by which
// half and 90% of ALL runs had, and the end step among those that did.
function goalSummary(res) {
  const pct = fmtStat(res.endedRate * 100), by = res.endBy, e = res.endStep;
  // Each step with the run ranks that bound it at 95%, so a batch too small to
  // pin the 90% step down says so.
  const at = (share, st, ci) => {
    if (st == null) return `${share} do not within ${res.maxSteps} steps`;
    const [lo, hi] = ci || [st, st];
    return `${share} reach it by step ${st}` + (lo === st && hi === st ? ''
      : ` (95% interval: step ${lo} to ${hi == null ? `over ${res.maxSteps}` : hi})`);
  };
  const ci = by.ci || {};
  // The 99% step only from 100 runs on: below that it is just the slowest run.
  return `Goal reached in ${pct}% of runs. ${at('Half of all runs', by.p50, ci.p50)}; ${at('90%', by.p90, ci.p90)}`
    + (res.runs >= 100 ? `; ${at('99%', by.p99, ci.p99)}` : '') + '.'
    + ` Among those that reached it: mean step ${fmtStat(e.mean)}, min ${e.min}, max ${e.max}.`
    + (res.goals && res.goals.length > 1 ? ' By goal: ' + res.goals.map(g => `${g.label} ${fmtStat(g.rate * 100)}%`
      + (g.p50 != null ? ` (median step ${g.p50})` : '')).join(', ')
      + (res.tieRate ? `, tie ${fmtStat(res.tieRate * 100)}%` : '')
      + `, none ${fmtStat((1 - res.endedRate) * 100)}%.` : '');
}

// A batch's milestones as table rows, shared by the page and the CLI.
const MARK_COLUMNS = ['milestone', 'reached', 'half of runs by', 'held', 'longest', 'longest, p90'];
function markRows(res) {
  return (res.marks || []).map(m => [`${m.label} ${m.op} ${m.value}`, `${fmtStat(m.rate * 100)}%`,
    m.by50 === null ? `not by ${res.maxSteps}` : m.by50 ? `step ${m.by50}` : 'the start', `${m.held < 0.01 ? fmtStat(m.held * 100) : Math.round(m.held * 100)}% of steps`, String(m.longest50), String(m.longest90)]);
}

// The p-th percentile of sorted values by nearest rank: the smallest value with
// at least a share p of the values at or below it. The same rule as "half of
// all runs reach it by step N", so a median and that step always agree.
function quantile(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

// Student t critical value: the t with P(|T| < t) = conf at df degrees of
// freedom, by bisection on the exact closed form for whole df (Abramowitz and
// Stegun 26.7.3 and 26.7.4). Matches printed tables to 3 decimals.
// ponytail: df above 1000 counts as 1000, at most 0.3% wider than the normal limit.
const _tCritCache = new Map();
function tCrit(conf, df) {
  df = Math.min(1000, Math.max(1, Math.round(df)));
  const key = conf + '|' + df;
  if (_tCritCache.has(key)) return _tCritCache.get(key);
  const center = t => {
    const th = Math.atan(t / Math.sqrt(df)), c2 = Math.cos(th) ** 2;
    let term = df % 2 ? Math.cos(th) : 1, sum = term;
    for (let k = df % 2 ? 3 : 2; k <= df - 2; k += 2) { term *= (k - 1) / k * c2; sum += term; }
    if (df % 2 === 0) return Math.sin(th) * sum;
    return 2 / Math.PI * (th + (df > 1 ? Math.sin(th) * sum : 0));
  };
  let lo = 0, hi = 1e7;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (center(m) < conf) lo = m; else hi = m; }
  _tCritCache.set(key, (lo + hi) / 2);
  return (lo + hi) / 2;
}

// Two-sided confidence of z standard normal errors, from erfc (Numerical
// Recipes erfcc, error below 1.2e-7).
function zConfidence(z) {
  const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.5 * x);
  const erfc = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418
    + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return 1 - erfc;
}

// The Wilson interval of a share of n runs, z standard errors wide.
function wilsonBounds(mean, n, z) {
  const z2 = z * z, mid = (mean + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z / (1 + z2 / n)) * Math.sqrt(mean * (1 - mean) / n + z2 / (4 * n * n));
  // At 0 or all hits the bound is exactly the edge; the formula leaves float noise there.
  return { lo: mean === 0 ? 0 : Math.max(0, mid - half), hi: mean === 1 ? 1 : Math.min(1, mid + half) };
}

// About how many runs in all put the 95% interval of a mean within ±want, if more runs
// spread as xs do. null when that cannot be told: no spread yet, or no such distance.
function runsWithin(xs, want, share = true) {
  const z = 1.959964, { mean, sd, wilson } = meanInterval(xs, z, share);
  if (!(want > 0) || !(wilson || sd > 0)) return null;
  const far = n => {
    if (!wilson) return tCrit(zConfidence(z), n - 1) * sd / Math.sqrt(n);
    const { lo, hi } = wilsonBounds(mean, n, z);
    return Math.max(mean - lo, hi - mean);
  };
  let lo = 1, hi = 2;
  while (far(hi) > want) { if (hi > 1e12) return hi; lo = hi; hi *= 2; }
  while (hi - lo > 1) { const n = Math.floor((lo + hi) / 2); if (far(n) > want) lo = n; else hi = n; }
  return hi;
}

// The interval of a batch mean at the confidence of z standard errors: Wilson
// when every value is 0 or 1 (a share of runs; mean ± z·sd collapses to nothing
// at 0 hits), else mean ± t·sd/√n with Student t for n - 1 degrees of freedom
// (z understated small batches: 3 runs flagged 1 in 9 correct checks, not 1 in
// 1000). Used by the batch table (95%) and 'on average' (99.9%).
function meanInterval(xs, z, share = true) {
  const n = xs.length;
  // Values that all agree are their own mean: summing 0.1 a hundred times is not quite 10.
  const mean = xs.every(v => v === xs[0]) ? xs[0] : xs.reduce((t, v) => t + v, 0) / n;
  const sd = n > 1 ? Math.sqrt(xs.reduce((t, v) => t + (v - mean) ** 2, 0) / (n - 1)) : 0;
  // share false: values that only look like hits (paired differences of 0 and
  // 1, which could as well be -1) take the t interval.
  const wilson = share && xs.every(v => v === 0 || v === 1);
  if (!wilson) {
    const half = n > 1 ? tCrit(zConfidence(z), n - 1) * sd / Math.sqrt(n) : 0;
    return { mean, sd, lo: mean - half, hi: mean + half, wilson };
  }
  return { mean, sd, ...wilsonBounds(mean, n, z), wilson };
}

const _poolFormulaNames = new Map();

class SimEngine {
  // Optional off-thread runner for runMonteCarloAsync, set by js/mc-pool.js.
  static mcPool = null;

  // Plugin hooks: add custom behaviour without forking the engine. A plugin is
  // an object with any of
  //   onNodeFire(node, engine)      a node fired (mid-tick, flows not committed)
  //   onTransfer(transfer, engine)  {connId, color, amount}, as it is proposed
  //   onStepEnd(engine)             after a step's flows commit, before history
  //                                 records it; state changed here is recorded
  // SimEngine.use(plugin) registers it for every engine (Monte Carlo clones
  // too) and returns a function that unregisters it. A hook that throws is
  // logged once and skipped, so a broken plugin cannot stop a run.
  // ponytail: page-wide registry; Monte Carlo workers and the CLI do not load
  // plugins, so batches run in-page while any are registered.
  static plugins = [];
  static _warnedPlugins = new WeakSet();

  // Conditional on asking, not on having stock or room. Delay and queue
  // outputs split releases by weight; their rates are not unit requests.
  static fixedRequestOdds(diagram, conn, rate = conn.rate) {
    if (conn.type !== ConnectionType.RESOURCE || conn.rateMode !== RateMode.FIXED ||
        !(rate > 0) || !Number.isFinite(rate) || Number.isInteger(rate)) return null;
    const src = diagram.nodes.get(conn.sourceId);
    if (![NodeType.SOURCE, NodeType.POOL, NodeType.CONVERTER, NodeType.TRADER].includes(src?.type)) return null;
    const low = Math.floor(rate), up = unitUpChance(rate - low);
    return up > 0 && up < 1 ? { low, up } : null;
  }

  static use(plugin) {
    SimEngine.plugins.push(plugin);
    return () => {
      const i = SimEngine.plugins.indexOf(plugin);
      if (i >= 0) SimEngine.plugins.splice(i, 1);
    };
  }

  _hook(name, ...args) {
    for (const p of SimEngine.plugins) {
      if (typeof p[name] !== 'function') continue;
      try { p[name](...args, this); } catch (err) {
        if (!SimEngine._warnedPlugins.has(p)) { SimEngine._warnedPlugins.add(p); console.warn(`plugin ${name} failed:`, err); }
      }
    }
  }

  constructor(diagram) {
    this.diagram = diagram;
    this.step = 0;
    this.running = false;
    this._tid = null;
    this.speed = 2;
    this.history = [];
    this._receipts = new Map();
    this._poolNet = new Map();
    this._pendingReceipts = new Map();
    this._batchCounts = new Map();
    this._histStride = 1; // record every Nth step; doubles as runs grow long
    // Flow accumulator for spike attribution (see reset). Seeded here too: a
    // fresh engine can be stepped without a reset first, which is exactly what
    // happens when someone builds a diagram by hand and presses Run, and
    // doStep writes into this on the first transfer.
    this._spanFlows = { conns: {}, mods: {}, pools: {} };
    // Callback: (step, firedIds, transfers[{connId, color, amount}])
    this.onStep = null;
    // Terminal state when a node's end/goal condition is met.
    this.ended = null;        // { nodeId, label, step, value } | null
    this.marks = new Map();   // node id -> its milestone's tally (_tallyMarks)
    this.onEnd = null;        // Callback(ended)
    // Tick-start snapshot of every node's state value, set for the duration
    // of each doStep. Condition/activator checks read it via _condValueOf so
    // decisions are synchronous (see that method). Null between steps.
    this._tickSnap = null;
    // Wires whose own condition held them shut in the last step, for the canvas.
    this.shutWires = new Set();
    // Trader id -> why its first stuck trade of this step fell through (_tradeSnag).
    this.tradeSnags = new Map();
    this.playerDecisions = new Map();
    // Set to a Map to have each step say what every resource wire asked for, what moved
    // and what held the rest back (_say, flowReadout). Null costs nothing, as in batches.
    this.why = null;
    // Target id -> the ordinary triggers that reached it this step, in queue order, and what
    // each found (_arrive). Kept only alongside `why`, never in a checkpoint or the history.
    this.arrivals = new Map();
    this._deals = new Map();  // what traders say about their wires until the step is closed
    this._passes = new Map();  // node id -> why each rule of the player left it alone
    // This engine's own position in the random stream (see _withRng). Undefined
    // until reset() or restoreState() sets it: an engine that was never reset
    // draws straight from SimRandom, as callers who seed it by hand expect.
    this._rng = undefined;
    // What was done to this run while it plays, in order: wires turned (move), nodes clicked and
    // amounts changed by hand (setAmount). Then the values the turned wires have, and the steps at which Run was pressed. They belong to the run: the
    // diagram never has them.
    this.moves = [];
    this.acts = 0;            // clicks and amounts so far, for whoever watches the list: several can share a line
    this.held = new Map();    // 'wire id, key' -> value
    this.plays = [];
  }

  // Turn a wire's fixed rate, interval, chance or gate weight from the next step on, in this run only.
  // Returns the change, or null when there is nothing to change.
  move(id, key, value) {
    const c = this.diagram.connections.get(id), step = this.step + 1;
    if (!c || !Number.isFinite(value) || !knobsOf(this.diagram, id).some(k => k.key === key)) return null;
    this.moves = this.moves.filter(m => !(m.step === step && m.id === id && m.key === key));
    const from = Number(this.valueOf(c, key)) || 0;
    value = wireKnobValue(key, value);
    if (value === from) return null;
    const move = { step, id, key, from, value };
    this.moves.push(move);
    return move;
  }

  // A wire's rate, chance or weight as this run has it now.
  valueOf(conn, key) { return (this.held.size ? this.held.get(`${conn.id} ${key}`) : undefined) ?? conn[key]; }

  // The same as it was at a step.
  valueAt(conn, key, step) { return this.moves.findLast(m => m.id === conn.id && m.key === key && m.step <= step)?.value ?? conn[key]; }

  // What it takes to play this run again (playLog).
  runLog() { return structuredClone({ seed: this.runSeed, step: this.step, moves: this.moves, plays: this.plays }); }

  // Run fn with SimRandom switched to this engine's stream, then put the
  // caller's stream back. Every model helper still draws from SimRandom, but
  // engines that step in turn (a live run during an async Monte Carlo batch)
  // no longer consume each other's seeded draws. JS runs one fn at a time, so
  // the swap is all the isolation needed.
  _withRng(fn) {
    if (this._rng === undefined || this._inRng) return fn();
    const outer = SimRandom.getState();
    SimRandom.setState(this._rng);
    this._inRng = true;
    try { return fn(); } finally {
      this._inRng = false;
      this._rng = SimRandom.getState();
      SimRandom.setState(outer);
    }
  }

  saveInitial() {
    // One capture per run. run() takes the baseline at step 0 and then the
    // first doStep() took it again, so anything that changed state in between,
    // in particular clicking an interactive node while waiting for the first
    // tick, was captured as the diagram's authored starting amount and Reset
    // could never get the real one back.
    this._baselineSaved = true;
    for (const n of this.diagram.nodes.values()) {
      const infiniteSource = n.type === NodeType.SOURCE && !n.limited;
      n._initialResources = infiniteSource ? Infinity : n.resources;
      n._initialColorMap = { ...n.colorMap };
      // A newly drawn pool can run before the first Reset.
      if (n.type === NodeType.POOL && !this._poolNet.has(n.id)) {
        this._poolNet.set(n.id, { stock: n.resources, change: 0 });
      }
    }
  }

  // Rebuild the in-flight pipelines from what each node currently holds. A
  // Delay's `_queue` and a Queue's `_fifo` ARE its resources in transit: a count
  // with no pipeline behind it never releases, and a pipeline with no count
  // behind it releases resources the node does not have. Both reset() and the
  // step-0 bootstrap seed them from colorMap, so a freshly authored delay
  // releases its starting stock on Run instead of stranding it forever (a caller
  // may not reset() before it runs). At step 0 the count is the baseline, so
  // rebuilding from it is always correct and safe to repeat.
  _seedPipelines(nodes = this.diagram.nodes.values()) {
    for (const n of nodes) {
      if (n.type === NodeType.DELAY) {
        n._queue = Object.entries(n.colorMap).filter(([, a]) => a > 0)
          .map(([color, amount]) => ({ amount, color, stepsLeft: n.delay }));
      } else if (n.type === NodeType.QUEUE) {
        // Units already in service are re-lined rather than kept mid-service:
        // at a run start nothing has been served yet.
        n._procs = [];
        n._fifo = Object.entries(n.colorMap).filter(([, a]) => a > 0)
          .map(([color, amount]) => ({ amount, color, enq: this.step }));
      }
    }
  }

  // Nodes pasted or inserted while a run is on begin there with what they hold.
  joinRun(ids) { if (this.step > 0) this._seedPipelines(ids.map(id => this.diagram.nodes.get(id))); }

  // Set a Delay's or Queue's live count while keeping its pipeline in step with
  // it. Their count is not free-standing state, so writing `resources` alone
  // (what setCount/addResources/takeResources do) desyncs the two: the pipeline
  // still owes what it held, so the difference is released out of nothing, or
  // stranded forever with nothing left to release it. Returns the applied delta.
  setLiveCount(node, target, color = DEFAULT_COLOR) {
    const want = Math.max(0, Math.round(target));
    const delta = want - node.resources;
    if (!isFinite(delta) || delta === 0) return 0;
    if (delta > 0) {
      node.addResources(delta, color);
      if (node.type === NodeType.DELAY) {
        (node._queue = node._queue || [])
          .push({ amount: delta, color, stepsLeft: Math.max(1, Math.round(node.delay || 1)) });
      } else {
        (node._fifo = node._fifo || []).push({ amount: delta, color, enq: this.step });
      }
      return delta;
    }
    // Removing takes from the newest end first, so a "-" undoes the most recent
    // arrival rather than something that was about to be released.
    let rem = -delta;
    const drop = (list) => {
      for (let i = list.length - 1; i >= 0 && rem > 0; i--) {
        const take = Math.min(list[i].amount, rem);
        list[i].amount -= take; rem -= take;
        node.takeResources(take, list[i].color);
        if (list[i].amount <= 0) list.splice(i, 1);
      }
    };
    if (node.type === NodeType.DELAY) drop(node._queue = node._queue || []);
    else {
      drop(node._fifo = node._fifo || []);
      const procs = node._procs = node._procs || [];
      while (rem > 0 && procs.length) {
        const p = procs.pop();
        node.takeResources(1, p.color);
        rem--;
      }
    }
    return delta + rem; // negative: what was actually removed
  }

  // Edits at step 0 come after the reset that set the run up: the first rolls, and what a
  // delta modifier compares with. Set it up again with the same luck, so that building a model
  // and running it gives what Reset and Run give. A click on a node has already begun the run.
  freshStart() {
    if (this.step !== 0 || this.running || this._clicked) return;
    const onStep = this.onStep;
    this.saveInitial();
    this.onStep = null;
    try { this.reset(this.runSeed); } finally { this.onStep = onStep; }
  }

  reset(luck = null) {
    this.stepStart = null;
    this.playerDecisions.clear();
    this.why?.clear();
    this.arrivals.clear();
    this.stop();
    // Start this engine's stream from the diagram's run seed (or Math.random
    // when unset), so a seeded run is reproducible from its very first draw.
    // pickSeed (optional, set by the app) supplies a seed for unseeded runs:
    // the app uses it to replay a saved branch's luck. runSeed records what
    // this run used (null = Math.random).
    this.runSeed = this.diagram.seed || luck || (this.pickSeed ? this.pickSeed() : null) || null;
    const outer = SimRandom.getState();
    SimRandom.seed(this.runSeed);
    this._rng = this._rngStart = SimRandom.getState();
    SimRandom.setState(outer);
    this._withRng(() => this._resetRun());
  }

  _resetRun() {
    this._batchCounts.clear();
    this.diagram.invalidateAdjacency();
    this.step = 0;
    this._baselineSaved = false;
    this._clicked = false;
    this.moves = [];
    this.held.clear();
    this.plays = [];
    this.history = [];
    this._receipts = new Map();
    this._poolNet = new Map();
    this._pendingReceipts = new Map();
    this._histStride = 1;
    // Flow accumulator for spike attribution: resource amounts per connection
    // and applied modifier deltas per connection, summed since the last
    // retained history entry (so a stride-sampled entry still accounts for
    // its whole span). Attached to each entry by _record as `flows`.
    this._spanFlows = { conns: {}, mods: {}, pools: {} };
    // Faucet/sink ledger for faucetSinkReport: id -> colour -> amount.
    this.ledger = { made: new Map(), used: new Map() };
    this.ended = null;
    for (const n of this.diagram.nodes.values()) {
      const infiniteSource = n.type === NodeType.SOURCE && !n.limited;
      n.resources = n._initialResources ?? (infiniteSource ? Infinity : 0);
      n.colorMap = { ...(n._initialColorMap || {}) };
      if (n.type === NodeType.QUEUE) {
        n.processed = 0; n.totalWait = 0; n.maxWait = 0; n.maxLen = 0;
        n.balked = 0; n.reneged = 0;
      }
      if (n.type === NodeType.SOURCE) n.produced = 0;
      if (n.type === NodeType.DRAIN) n.drained = 0;
      if (n.type === NodeType.REGISTER) n.value = 0;
      if (n.type === NodeType.TRADER) n.trades = 0;
    }
    this._seedPipelines();
    this.diagram.variables = {};
    // Per-connection trigger counters (for "every Nth firing" triggers).
    this._trigCounts = new Map();
    // Gates and delays: each output's carried fraction of a unit, so a split
    // that rounds to nothing this step is paid out on a later one.
    this._splitCredit = new Map();
    this._gateBags = new Map();    // bag gates: tickets left per output this cycle
    // Whose turn the next leftover unit is, per split (pool outputs, pushers
    // into one target, queue outputs), so a short stock is shared over steps.
    this._fairTurn = new Map();
    // Previous-step source snapshots for delta-mode modifiers (seeded with the
    // initial values so the first step sees no spurious change).
    this._prevStateVals = new Map();
    for (const c of this.diagram.connections.values()) {
      if (c.type === ConnectionType.STATE && c.modifier && c.modMode === 'delta') {
        const src = this.diagram.nodes.get(c.sourceId);
        if (src) this._prevStateVals.set(c.id, this._stateValueOf(src));
      }
    }
    this._settlePoolNet();
    // Compute initial variable/register values so the display is correct
    // before the first step runs.
    this._publishPoolReadings(new Set());
    this._sampleCustomVars('all');
    this._updateVariables();
    this._evalRegisters();
    this.marks.clear();
    this._tallyMarks(false);
    // Step-0 baseline snapshot: gives charts/scrub the run's starting point
    // and gives spike attribution a "from" value for the first real step.
    this._record();
    if (this.onStep) this.onStep(0, [], []);
  }

  // ── Scenario branching: full simulation-state checkpoints ─────────────────

  // Everything needed to put the live simulation back exactly as it is right
  // now: the diagram structure, every node's runtime fields (resources,
  // queues, counters — and the reset baselines, so Reset still returns to the
  // true run start), the shared variable store, and the engine's clock /
  // history / trigger state. Deep-cloned, so the caller can hold the snapshot
  // indefinitely and restore it any number of times.
  captureState() {
    const nodes = {};
    for (const [id, n] of this.diagram.nodes) nodes[id] = { ...n };
    return structuredClone({
      step: this.step,
      runSeed: this.runSeed,
      clicked: this._clicked,
      moves: this.moves,
      held: [...this.held],
      plays: this.plays,
      baselineSaved: this._baselineSaved,
      histStride: this._histStride,
      ended: this.ended,
      marks: [...this.marks],
      history: this.history,
      spanFlows: this._spanFlows,
      poolNet: [...this._poolNet],
      receipts: [...this._receipts],
      pendingReceipts: [...this._pendingReceipts],
      ledger: this.ledger,
      // Seeded RNG position (null when unseeded), so a restored seeded run
      // replays the exact same stochastic draws it originally would have.
      rng: this._rng === undefined ? SimRandom.getState() : this._rng,
      vars: this.diagram.variables,
      stepBuiltin: this._stepBuiltin,
      trigCounts: [...(this._trigCounts || new Map())],
      splitCredit: [...(this._splitCredit || new Map())],
      batchCounts: [...this._batchCounts],
      fairTurn: [...(this._fairTurn || new Map())],
      gateBags: [...(this._gateBags || new Map())],
      prevStateVals: [...(this._prevStateVals || new Map())],
      json: this.diagram.toJSON(),
      nodes,
    });
  }

  restoreState(state) {
    this.stepStart = null;
    this.playerDecisions.clear();
    this.why?.clear();
    this.arrivals.clear();
    this.stop();
    const s = structuredClone(state); // the stored checkpoint stays pristine
    this.diagram.loadJSON(s.json);
    // Re-apply runtime fields over the freshly built nodes — including the
    // _initial* baselines loadJSON would otherwise re-derive from live values.
    for (const [id, fields] of Object.entries(s.nodes)) {
      const n = this.diagram.nodes.get(id);
      if (n) Object.assign(n, fields);
    }
    this.diagram.variables = s.vars;
    this.step = s.step;
    // structuredClone drops the non-enumerable clock. The very next rate
    // formula must see it, even on a new engine or after a different model.
    this._stepBuiltin = s.stepBuiltin ?? !Object.hasOwn(s.vars, 'step');
    if (this._stepBuiltin) this._setStepVar();
    this.runSeed = s.runSeed;
    this._clicked = s.clicked;
    this.moves = s.moves;
    this.held = new Map(s.held);
    this.plays = s.plays;
    this._baselineSaved = s.baselineSaved;
    this._histStride = s.histStride;
    this.history = s.history;
    this._poolNet = new Map(s.poolNet || []);
    if (!s.poolNet) this._settlePoolNet();
    this._receipts = new Map(s.receipts || []);
    this._pendingReceipts = new Map(s.pendingReceipts || []);
    this._spanFlows = s.spanFlows || { conns: {}, mods: {} };
    this.ledger = s.ledger || { made: new Map(), used: new Map() };
    this.ended = s.ended;
    this.marks = new Map(s.marks || []);
    this._trigCounts = new Map(s.trigCounts);
    this._splitCredit = new Map(s.splitCredit || []);
    this._batchCounts = new Map(s.batchCounts || []);
    this._fairTurn = new Map(s.fairTurn || []);
    this._gateBags = new Map(s.gateBags || []);
    this._prevStateVals = new Map(s.prevStateVals);
    this._rng = s.rng ?? null;
  }

  doStep() { this._withRng(() => this._step()); }

  _step() {
    // Rebuilt once per step (cheap), so an edit made between steps is never
    // served stale by Diagram.outgoing/incoming.
    this.diagram.invalidateAdjacency();
    if (this.step === 0) {
      if (!this._baselineSaved) this.saveInitial();
      this._seedPipelines();
      this._updateVariables();
      this._evalRegisters();
      this._tallyMarks(false);   // edits made since the reset
    }
    // Per-step random variables get a fresh value visible to this step's
    // rate formulas; per-play ones keep the value sampled when Run started.
    // What prev(x) reads this step: every variable as the last step left it.
    // Hidden like step, so saves and traces never carry it.
    Object.defineProperty(this.diagram.variables, '__prev', { value: { ...this.diagram.variables, step: this.step }, writable: true, configurable: true, enumerable: false });
    // The step being run is published first, so per-step variables read it.
    this.step++;
    this._batchCounts.clear();
    // From the end: a run can hold thousands of clicks, and what is due was added last.
    for (let i = this.moves.length - 1; i >= 0 && this.moves[i].step >= this.step - 1; i--) {
      const m = this.moves[i], c = m.key && m.step === this.step && this.diagram.connections.get(m.id);
      if (!c) continue;
      m.from = Number(this.valueOf(c, m.key)) || 0;   // an earlier change may be gone in a rerun
      this.held.set(`${m.id} ${m.key}`, m.value);
    }
    if (this._stepBuiltin) this._setStepVar();
    this._sampleCustomVars('step');
    // Snapshot every node's state value before the fire phase. Activator and
    // connection-condition checks read this snapshot (via _condValueOf), so a
    // decision reflects the state at the START of the step and cannot depend
    // on the order nodes happen to be stored in (a pull node draining a pool
    // mid-tick can't flip a condition another node was about to check).
    // Movement itself (rates, allocation, capacity) still reads live state.
    this._tickSnap = new Map();
    for (const n of this.diagram.nodes.values()) this._tickSnap.set(n.id, this._stateValueOf(n));
    this.shutWires.clear();
    this.tradeSnags.clear();
    this.why?.clear();
    this.arrivals.clear();
    this._deals.clear();   // a click between two steps may have left some
    const { fired, transfers } = this._tick();
    // A rule can share its source with another rule or trigger. Report the
    // wire's total for this tick, never credit it to an individual attempt.
    let amounts;
    for (const [rule, decision] of this.playerDecisions) {
      if (!decision.attempt || this.diagram.nodes.get(rule.nodeId)?.type !== NodeType.SOURCE) continue;
      const outs = this.diagram.outgoing(rule.nodeId).filter(c => c.type === ConnectionType.RESOURCE);
      if (outs.length !== 1) continue;
      if (!amounts) {
        amounts = new Map();
        for (const t of transfers) amounts.set(t.connId, (amounts.get(t.connId) || 0) + t.amount);
      }
      const target = this.diagram.nodes.get(outs[0].targetId);
      if (target) {
        const conn = outs[0], amount = amounts.get(conn.id) || 0;
        decision.wire = { to: target.label || target.type, amount };
        // Snapshot the setting at transfer time. A pulling target may have
        // rolled its own chance even when the source also tried to act.
        if (amount > 0 && conn.chance < 100 && moverOf(this.diagram, conn)?.id === rule.nodeId) {
          decision.wire.skippedChance = conn.chance;
        }
      }
    }
    this.stepStart = this._tickSnap; // where everything stood, for showing what this step changed
    this._tickSnap = null; // fireInteractive between steps reads live state
    for (const t of transfers) {
      this._spanFlows.conns[t.connId] = (this._spanFlows.conns[t.connId] || 0) + t.amount;
    }
    if (SimEngine.plugins.length) this._hook('onStepEnd');
    this._record();
    this._tallyMarks();
    if (this.onStep) this.onStep(this.step, fired, transfers);
    this._checkEnd();
  }

  run() {
    if (this.running) { this.stop(); return; }
    // Allow running past a previously-reached goal (it will re-trigger if the
    // condition still holds after the next step).
    this.ended = null;
    this.running = true;
    this.plays.push(this.step);
    this._beginRun();
    this.retime();
  }

  // Tick at the speed set now. A run in progress goes on as it was: nothing is drawn again.
  retime() {
    clearInterval(this._tid);
    this._tid = setInterval(() => this.doStep(), Math.round(1000 / Math.max(0.1, this.speed)));
  }

  // What Run does before its first step. It can roll dice (variables drawn on play, a
  // random register), so a preview of Run has to do it too.
  _beginRun() {
    this._withRng(() => {
      // Pressing Play resamples 'play'-updated random variables once.
      this._sampleCustomVars('play');
      if (this.step === 0) {
        if (!this._baselineSaved) this.saveInitial();
        this._seedPipelines();
        this._updateVariables();
        this._evalRegisters();
      }
    });
  }

  stop() {
    this.running = false;
    if (this._tid) { clearInterval(this._tid); this._tid = null; }
  }

  // A click on a node. It acts at once, between two steps, so the log has it under the step on
  // screen, with how often Run was pressed before it: that can roll dice too.
  fireInteractive(nodeId) {
    if (this.diagram.nodes.get(nodeId)?.activation !== ActivationMode.INTERACTIVE) return;
    const last = this._lastAct(nodeId);
    if (last?.clicks) last.clicks++;
    else this.moves.push({ step: this.step, id: nodeId, clicks: 1, plays: this.plays.length });
    this.acts++;
    return this._withRng(() => this._fireInteractive(nodeId));
  }

  // The line of the log that something done to this node now would continue, if any.
  _lastAct(id) {
    const last = this.moves.at(-1);
    return last && !last.key && last.id === id && last.step === this.step && last.plays === this.plays.length ? last : null;
  }

  // Change by hand what a node holds, in this run only: `to` an amount of one color, or `by` one
  // more or less in the mix it has. It acts at once, like a click, and is in the log the same way.
  setAmount(id, { to, by, color }) {
    const node = this.diagram.nodes.get(id), last = this._lastAct(id), line = [NodeType.DELAY, NodeType.QUEUE].includes(node?.type);
    if (!node) return;
    const act = by ? { by, color } : { to: Math.max(0, to), color }, from = node.resources;
    // Typing 50 passes through 5. What a delay or queue holds stands in line, so there each counts.
    if (!by && last?.to !== undefined && !line) { Object.assign(last, act); this._applyAmount(node, act); }
    else if (by && last?.by === by && last.color === color) { if (this._applyAmount(node, act)) last.times++; }
    else if (this._applyAmount(node, act)) this.moves.push({ step: this.step, id, ...act, ...(by ? { times: 1 } : { from }), plays: this.plays.length });
    this.acts++;
  }

  // Returns whether there was something to change.
  _applyAmount(node, { to, by, color }) {
    const had = JSON.stringify([node.resources, node.colorMap]);
    if (by > 0 && node.resources >= node.capacity) return false;
    if (node.type === NodeType.DELAY || node.type === NodeType.QUEUE) this.setLiveCount(node, by ? node.resources + by : to, color);
    else if (by > 0) node.addResources(by, color);
    else if (by < 0) node.takeResources(-by);
    else {
      // setCount is for the starting amount, which Reset goes back to. This is not.
      const { _initialResources, _initialColorMap } = node;
      node.setCount(to, color);
      Object.assign(node, { _initialResources, _initialColorMap });
    }
    return JSON.stringify([node.resources, node.colorMap]) !== had;
  }

  _fireInteractive(nodeId) {
    const node = this.diagram.nodes.get(nodeId);
    if (!node || node.activation !== ActivationMode.INTERACTIVE) return;
    // Firing is a play action, never an authoring one, so the baseline Reset
    // returns to has to be whatever was on the canvas before the click. At step
    // 0 it may not have been captured yet (Run takes it, but the click can land
    // in the gap before the first tick, and Step has not run at all).
    if (this.step === 0 && !this._baselineSaved) this.saveInitial();
    this._clicked = true;
    // A click is a small step of its own: what it changed is measured from here.
    this.stepStart = new Map([...this.diagram.nodes.values()].map(n => [n.id, this._stateValueOf(n)]));
    this.shutWires.clear();
    this.tradeSnags.clear();
    this.why?.clear();
    this.arrivals.clear();
    const ctx = this._makeCtx();
    const fired = [];
    this._runFireQueue([{ node, forced: true }], ctx, fired);
    this._applyTradeClaims(ctx);
    this._applyPullClaims(ctx);
    this._applyPushProposals(ctx);
    this._applyCtx(ctx);
    // Between-step flows still belong to a span: the next recorded history
    // entry accounts for them (spike attribution reads these).
    for (const t of ctx.transfers) {
      this._spanFlows.conns[t.connId] = (this._spanFlows.conns[t.connId] || 0) + t.amount;
    }
    // Pulse modifiers respond to firings, so a manual click must apply them
    // too (rate/delta modes are per-step and belong to the tick only).
    this._applyModifiers(new Set(fired), true);
    this._updateVariables();
    this._evalRegisters();
    this._tallyMarks(false);
    if (this.onStep) this.onStep(this.step, fired, ctx.transfers);
    this._checkEnd();
    return ctx.transfers;
  }

  // ── Core tick ───────────────────────────────────────────────────────────

  _makeCtx() {
    return {
      gives: new Map(),        // nodeId → {color: amount}
      delayIn: new Map(),      // nodeId → [{amount, color}]
      reserved: new Map(),     // nodeId → capacity reserved this step
      transfers: [],           // [{connId, color, amount}] for animation
      pushProposals: [],       // [{srcNode, srcId, tgtId, connId, colorFilter, want, ...}]
      pullClaims: [],          // [{node, conn, src, want, all}] on finite providers
      tradeClaims: [],         // [{node, cin, cout, A, B, x, y}] on shared payers
    };
  }

  _tick() {
    const d = this.diagram;
    const ctx = this._makeCtx();
    const fired = [];
    // A node activates at most once per step. This set is shared across the
    // initial, reverse-trigger, and artificial-player phases so a node that is
    // both automatic and triggered (or targeted by several triggers, or part of
    // a mutual-trigger pair) still fires exactly once.
    const activated = new Set();

    // Seed the fire queue with automatic / starting nodes, then let triggers
    // cascade. Connection rate formulas read diagram.variables, which holds the
    // values committed at the end of the previous step (or from reset()).
    const initial = [];
    const asyncMode = d.timeMode === 'async';
    for (const n of d.nodes.values()) {
      if (n.activation === ActivationMode.STARTING) {
        if (this.step === 1) initial.push({ node: n, forced: false });
        continue;
      }
      if (n.activation !== ActivationMode.AUTOMATIC) continue;
      // Asynchronous time mode: each automatic node fires on its own rhythm.
      if (asyncMode) {
        const every = Math.max(1, Math.round(n.fireEvery || 1));
        const phase = Math.max(0, Math.round(n.firePhase || 0));
        const t = (this.step - 1) - phase;
        if (t < 0 || t % every !== 0) continue;
      }
      initial.push({ node: n, forced: false });
    }
    const turns = this._rotateClaimers(initial);
    this._runFireQueue(initial, ctx, fired, activated);
    // The turn passes only when the one that went first was served: room that
    // opens every other step would otherwise land on the same node each time.
    for (const t of turns) {
      if (ctx.transfers.some(x => t.conns.has(x.connId))) this._fairTurn.set(t.key, t.next);
    }

    // Reverse triggers: auto-nodes that didn't fire pulse their "fail" targets.
    const firedSet = new Set(fired);
    const failQueue = [];
    for (const { node } of initial) {
      if (firedSet.has(node.id)) continue;
      for (const c of d.outgoing(node.id)) {
        if (c.type === ConnectionType.STATE && c.reverseTrigger && this._triggerPasses(c)) {
          const tgt = d.nodes.get(c.targetId);
          // live: like trigger cascades, reverse-triggered fires are causal
          // reactions and see mid-step state (see _nodeEnabled).
          if (tgt) failQueue.push({ node: tgt, forced: true, live: true, outcome: this._arrive(c, true) });
        }
      }
    }
    if (failQueue.length) this._runFireQueue(failQueue, ctx, fired, activated);

    // Artificial player: fire scheduled / conditional interactive nodes as if a
    // user clicked them, within this same tick (flows still commit atomically).
    const ai = d.aiPlayer;
    if (this.playerDecisions.size) this.playerDecisions.clear();
    this._passes.clear();
    if (ai && ai.enabled) {
      const aiQueue = [];
      for (const rule of d.playerRules) {
        const node = d.nodes.get(rule.nodeId);
        if (!node || node.activation !== ActivationMode.INTERACTIVE) continue;
        if (this._aiRuleFires(rule)) aiQueue.push({ node, forced: true });
        else if (this.why) this._passes.set(node.id, [...(this._passes.get(node.id) || []), this._passedOn(rule)]);
      }
      if (aiQueue.length) this._runFireQueue(aiQueue, ctx, fired, activated);
    }

    // Resolve cross-node push contention: fair-allocate capacity across
    // competing source nodes BEFORE delays/queues claim remaining room.
    this._applyTradeClaims(ctx);
    this._applyPullClaims(ctx);
    this._applyPushProposals(ctx);

    // Advance delay queues and queue nodes (releases respect target capacity).
    this._advanceDelays(ctx);
    this._advanceQueues(ctx);

    if (this.why) this._settleWhy(ctx);

    // Commit all flows atomically.
    this._applyCtx(ctx);

    // Apply state-connection modifiers (in-place growth / decay) on the
    // committed state, then refresh shared variables + registers.
    this._applyModifiers(new Set(fired));
    // Publish only at the scheduled commit. Neither cascades nor a second
    // click see a partially collected step. History may have a longer stride.
    if (this._pendingReceipts.size) {
      this._receipts = this._pendingReceipts;
      this._pendingReceipts = new Map();
    } else this._receipts.clear();
    this._settlePoolNet();
    this._updateVariables();
    this._evalRegisters();

    return { fired, transfers: ctx.transfers };
  }

  // Gates and converters claim a target's room as they fire, so when several
  // feed one target with a finite capacity, the first to fire fills it. Those
  // that share such a target swap their places in the fire order, so each goes
  // first in turn. Main-phase activators read the tick-start snapshot, so only
  // who claims first changes. Returns the turns to pass on once the fire queue
  // has run.
  _rotateClaimers(initial) {
    const d = this.diagram, parent = new Map();
    const find = k => { while (parent.get(k) !== k) k = parent.get(k); return k; };
    const slots = [];
    initial.forEach(({ node }, i) => {
      if (node.type !== NodeType.GATE && node.type !== NodeType.CONVERTER) return;
      const tgts = d.outgoing(node.id).filter(c => c.type === ConnectionType.RESOURCE).map(c => d.nodes.get(c.targetId))
        .filter(t => t && t.type !== NodeType.DRAIN && t.capacity !== Infinity);
      if (!tgts.length) return;
      if (!parent.has(node.id)) parent.set(node.id, node.id);
      for (const t of tgts) {
        const k = '>' + t.id;
        if (!parent.has(k)) parent.set(k, k);
        parent.set(find(node.id), find(k));
      }
      slots.push(i);
    });
    const turns = [];
    if (slots.length < 2) return turns;
    const groups = new Map();
    for (const i of slots) {
      const r = find(initial[i].node.id);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push(i);
    }
    if (!this._fairTurn) this._fairTurn = new Map();
    for (const idx of groups.values()) {
      if (idx.length < 2) continue;
      const members = idx.map(i => initial[i]);
      const key = 'fire|' + members.map(m => m.node.id).join(',');
      const turn = this._fairTurn.get(key) || 0;
      idx.forEach((slot, j) => { initial[slot] = members[(j + turn) % members.length]; });
      const first = members[turn % members.length].node;
      const conns = new Set(d.outgoing(first.id).filter(c => c.type === ConnectionType.RESOURCE
        && parent.has('>' + c.targetId)).map(c => c.id));
      turns.push({ key, next: (turn + 1) % members.length, conns });
    }
    return turns;
  }

  choiceAt(id, index = null) {
    const sample = index == null ? this.history.at(-1) : this.history[index];
    const pending = index == null ? this._spanFlows.choices?.[id] : null;
    const choice = pending ?? sample?.flows?.choices?.[id];
    return choice && choice.step === (index == null ? this.step : sample?.step) ? choice : null;
  }

  // Note an ordinary trigger that has just been queued, and return the record whose status
  // _runFireQueue fills in. Only in a step being explained: a click is not one.
  _arrive(conn, failed = false) {
    if (!this.why || !this._tickSnap) return null;
    const arrival = { wire: conn.id, failed, status: 'Queue limit' };
    const here = this.arrivals.get(conn.targetId);
    if (here) here.push(arrival); else this.arrivals.set(conn.targetId, [arrival]);
    return arrival;
  }

  // Fire a worklist of nodes; each successful fire enqueues its trigger targets
  // (state connections marked `trigger`). A node activates at most once per tick
  // (`activated`), which both enforces correct semantics and bounds cascades.
  // `outcome` is the choice or arrival behind an entry, told how it went.
  _runFireQueue(initial, ctx, fired, activated = new Set()) {
    const d = this.diagram;
    const queue = [...initial];
    let guard = 0;
    // A read index, not queue.shift(): shift is O(n) and a 1000-node step
    // seeds about that many entries.
    for (let qi = 0; qi < queue.length && guard++ < 5000; qi++) {
      const { node, forced, live, outcome } = queue[qi];
      if (!node || activated.has(node.id)) {
        if (outcome) outcome.status = 'Already fired';
        continue;
      }
      const shut = this._shutBy(node, live);
      if (shut) {
        if (outcome) outcome.status = 'Blocked';
        if (this.why) this._sayAll(node, 'off', shut);
        continue;
      }
      const group = d.commandOptions(node);
      // A command-only source needs no dummy pulse. A wired source must
      // still fire normally, even if the only resource wire is overflow.
      const command = group?.total && !d.outgoing(node.id).some(c => c.type === ConnectionType.RESOURCE);
      if (!command && !this._fireNode(node, ctx, forced)) {
        if (outcome) outcome.status = 'No action';
        continue;
      }
      if (outcome) outcome.status = 'Fired';
      activated.add(node.id);
      fired.push(node.id);
      if (SimEngine.plugins.length) this._hook('onNodeFire', node);
      if (group) {
        const { options, total } = group;
        if (!total) continue;
        let ticket = options.length > 1 ? SimRandom.random() * total : 0;
        const { wire, weight } = options.find(o => (ticket -= o.weight) < 0) || options.at(-1);
        // Choose before checking the target. Never redistribute its share
        // when it is blocked, empty or has already fired in this cascade.
        const pick = { step: this.step, wire: wire.id, target: wire.targetId, weight, total, status: 'Queue limit' };
        (this._spanFlows.choices ||= Object.create(null))[node.id] = pick;
        queue.push({ node: d.nodes.get(wire.targetId), forced: true, live: true, outcome: pick });
        continue;
      }
      for (const t of d.outgoing(node.id)) {
        if (t.type === ConnectionType.STATE && t.trigger && this._triggerPasses(t)) {
          const tgt = d.nodes.get(t.targetId);
          // live: a cascade-fired node's activators see mid-step state (see
          // _nodeEnabled); the cascade's order is causal, not storage order.
          if (tgt) queue.push({ node: tgt, forced: true, live: true, outcome: this._arrive(t) });
        }
      }
    }
  }

  // A node may fire only while every incoming activator's condition holds.
  // Main-phase fires (automatic/starting/artificial player) evaluate against
  // the tick-start snapshot, so the result is independent of node storage
  // order. Trigger and reverse-trigger cascades pass live=true and see the
  // current mid-step state: a cascade is a causal reaction within the step
  // whose order is defined by the graph, so live reads there stay
  // deterministic and are intentional.
  _nodeEnabled(node, live = false) { return !this._shutBy(node, live); }

  // The first activator that does not hold, with the value it saw. The canvas asks this
  // too, on every draw, so it must not write anything down.
  _shutBy(node, live) {
    for (const conn of this.diagram.incoming(node.id)) {
      if (conn.type !== ConnectionType.STATE || !conn.activator) continue;
      const src = this.diagram.nodes.get(conn.sourceId);
      const signal = (conn.readReceived || conn.readNet) && src?.type === NodeType.POOL;
      const val = signal ? this.stateReading(conn) : live ? this._stateValueOf(src) : this._condValueOf(src);
      if (!this._evalCond(val, conn.actOperator, conn.actValue, conn.actValue2)) {
        return { node: node.id, name: signal ? this.poolSignalLabel(conn) : src?.label || src?.type, value: val, op: conn.actOperator, than: conn.actValue, than2: conn.actValue2 };
      }
    }
    return null;
  }

  // ── Why a wire moved what it moved ──────────────────────────────────────────
  // Written at the spot that decides, and only while `why` is a Map. Nothing here may
  // draw a random number or evaluate a rate: a second roll is not evidence, and the
  // run has to stay the same whether or not someone is looking.

  // A new attempt by this wire. `need` is what it asks for, once its rate is known.
  _say(connId, why, more) { this.why.set(connId, { why, ...more }); }

  // The attempt got less than it asked for. A later, tighter limit replaces this one.
  _limit(connId, why, more) { this.why.set(connId, { need: this.why.get(connId)?.need, why, ...more }); }

  // The same for every wire this node drives: the ones it pushes and the ones it pulls.
  _sayAll(node, why, more) {
    const d = this.diagram;
    if (node.type === NodeType.TRADER) { for (const c of [...d.incoming(node.id), ...d.outgoing(node.id)]) this._deals.set(c.id, { why, ...more }); return; }
    for (const c of d.outgoing(node.id)) if (c.type === ConnectionType.RESOURCE && !this._targetDriven(c)) this._say(c.id, why, more);
    for (const c of d.incoming(node.id)) if (c.type === ConnectionType.RESOURCE && this._targetDriven(c)) this._say(c.id, why, more);
  }

  // Close the step: what each wire moved, and why the node behind an untried one did
  // not act.
  _settleWhy(ctx) {
    const d = this.diagram, sent = new Map();
    for (const t of ctx.transfers) sent.set(t.connId, (sent.get(t.connId) || 0) + t.amount);
    for (const c of d.connections.values()) {
      const src = d.nodes.get(c.sourceId), tgt = d.nodes.get(c.targetId);
      if (c.type !== ConnectionType.RESOURCE || !src || !tgt) continue;
      const moved = sent.get(c.id) || 0, trader = [tgt, src].find(n => n.type === NodeType.TRADER);
      const w = (!trader && (src.type === NodeType.DRAIN || src.type === NodeType.REGISTER)) ? { why: 'never' } : (trader ? this._deals.get(c.id) || this._idleWhy(trader) : this.why.get(c.id) || this._idleWhy(this._targetDriven(c) ? tgt : src)) || { why: 'untraced', kind: (trader || src).type };
      if (moved && !(moved < w.need)) w.why = 'sent';
      if (w.why === 'rate' && c.rateMode === RateMode.DRAW) w.why = 'unavailable';
      if (w.why === 'rate' && c.rateMode === RateMode.AVAILABLE) {
        w.why = this.availableStock(c) == null ? 'unavailable' : 'empty';
        w.color = c.colorFilter;
      }
      this.why.set(c.id, { ...w, sent: moved });
    }
  }

  // Why a node was not even tried this step.
  _idleWhy(node) {
    if (node.activation === ActivationMode.STARTING) return { why: 'starting' };
    if (node.activation === ActivationMode.INTERACTIVE) return this._passes.has(node.id) ? { why: 'player', rules: this._passes.get(node.id) } : { why: 'click' };
    if (node.activation === ActivationMode.PASSIVE) return { why: 'trigger' };
    if (this.diagram.timeMode !== 'async') return null;
    const every = Math.max(1, Math.round(node.fireEvery || 1)), phase = Math.max(0, Math.round(node.firePhase || 0)), t = this.step - 1 - phase;
    if (t < 0) return { why: 'phase', node: node.id, step: phase + 1 };
    return t % every ? { why: 'beat', node: node.id, at: t % every + 1, every } : null;
  }

  // Keep each milestone's tally: the step it was first true, how many steps it
  // held and the longest stretch in a row. It only watches, so it can never change
  // a run. The start and a click count towards `first` alone, since neither is a
  // step. A milestone edited mid-run starts over from there (`since`).
  _tallyMarks(isStep = true) {
    for (const n of this.diagram.nodes.values()) {
      if (!n.markEnabled) { this.marks.delete(n.id); continue; }
      const m = this.markOf(n) || this._newMark(n, isStep ? this.step - 1 : this.step), on = this._evalCond(n.chartValue, n.markOperator, n.markValue);
      this.marks.set(n.id, m);
      if (on && m.first === null) m.first = this.step;
      if (!isStep) continue;
      m.streak = on ? m.streak + 1 : 0;
      if (on) m.held++;
      if (m.streak > m.longest) m.longest = m.streak;
    }
  }

  _newMark(n, since) { return { key: n.markOperator + n.markValue, since, first: null, held: 0, streak: 0, longest: 0 }; }

  // The tally of a node's milestone as it is set now, if there is one yet. Before
  // the first step it is read off the diagram, which may have been edited since Reset.
  markOf(n) {
    if (!n.markEnabled) return null;
    if (this.step === 0) return { ...this._newMark(n, 0), first: this._evalCond(n.chartValue, n.markOperator, n.markValue) ? 0 : null };
    const m = this.marks.get(n.id);
    return m && m.key === n.markOperator + n.markValue ? m : null;
  }

  // Halt the simulation if any node's end/goal condition is satisfied. Goals
  // met on the same step all count: `tied` names them, so a batch reports a
  // tie instead of crediting whichever goal node was created first.
  _checkEnd() {
    if (this.ended) return;
    const met = [];
    for (const n of this.diagram.nodes.values()) {
      if (n.endEnabled && this._evalCond(n.chartValue, n.endOperator, n.endValue)) met.push(n);
    }
    if (!met.length) return;
    const n = met[0];
    this.ended = { nodeId: n.id, label: n.label, step: this.step, value: n.chartValue };
    if (met.length > 1) this.ended.tied = met.map(m => ({ nodeId: m.id, label: m.label, value: m.chartValue }));
    this.stop();
    if (this.onEnd) this.onEnd(this.ended);
  }

  // ── Variables & registers ─────────────────────────────────────────────────

  // The baseline is the last scheduled close, not the tick-start snapshot:
  // between-step edits and clicks belong to the next completed interval.
  _settlePoolNet() {
    for (const n of this.diagram.nodes.values()) {
      if (n.type !== NodeType.POOL) continue;
      const last = this._poolNet.get(n.id);
      if (!last) this._poolNet.set(n.id, { stock: n.resources, change: 0 });
      else {
        last.change = n.resources - last.stock;
        last.stock = n.resources;
      }
    }
  }

  poolSignalLabel(conn) {
    const pool = this.diagram.nodes.get(conn.sourceId);
    if (conn.readNet) return (pool?.label || 'Pool') + ' net change';
    const type = this.diagram.resourceTypeName(conn.colorFilter) || conn.colorFilter;
    return (pool?.label || 'Pool') + ' received' + (type ? ' ' + type : '');
  }

  received(conn, colors = this._receipts.get(conn.sourceId)) {
    const filter = conn.colorFilter?.toLowerCase();
    let total = 0;
    for (const [color, count] of Object.entries(colors || {})) {
      if (!filter || color.toLowerCase() === filter) total += count;
    }
    return total;
  }

  stateReading(conn) {
    const src = this.diagram.nodes.get(conn.sourceId);
    if (conn.readNet && src?.type === NodeType.POOL) return this._poolNet.get(src.id)?.change ?? 0;
    return conn.readReceived && src?.type === NodeType.POOL ? this.received(conn) : this._stateValueOf(src);
  }

  _stateValueOf(node) {
    if (!node) return 0;
    if (node.type === NodeType.REGISTER) return isFinite(node.value) ? node.value : 0;
    if (node.type === NodeType.SOURCE) return node.produced || 0;
    if (node.type === NodeType.DRAIN) return node.drained || 0;
    if (node.type === NodeType.TRADER) return node.trades || 0;
    return node.resources;
  }

  // The value a condition/activator check sees for `node`. During a step this
  // is the tick-start snapshot taken in doStep, so decisions are synchronous:
  // they read the state as it stood when the step began, not whatever an
  // earlier-stored node already moved this tick. Registers are in the
  // snapshot too (their previous settled value, matching the one-step
  // variable lag). Outside a step (fireInteractive) there is no snapshot and
  // the read is live. Movement helpers keep using _stateValueOf directly.
  _condValueOf(node) {
    if (node && this._tickSnap && this._tickSnap.has(node.id)) return this._tickSnap.get(node.id);
    return this._stateValueOf(node);
  }

  // Re-evaluate custom variables and publish them into the variable store.
  // which: 'all' (reset), 'step' (each step), 'play' (each Run press).
  // Math-kind variables read the store itself, so params are seeded first and
  // each variable sees the ones evaluated before it (list order matters).
  _sampleCustomVars(which) {
    const d = this.diagram;
    if (!(d.customVars || []).length) return;
    // At reset this runs before _updateVariables publishes the built-in step,
    // so a math variable reading step failed once and counted as 0.
    if (!('step' in d.variables)) this._setStepVar();
    for (const [k, v] of Object.entries(d.params || {})) {
      if (VALID_IDENT.test(k) && typeof v === 'number' && isFinite(v) && !(k in d.variables)) d.variables[k] = v;
    }
    for (const rv of d.customVars || []) {
      const series = rv.kind === 'series';
      if (which !== 'all' && (series ? 'step' : rv.update || 'step') !== which) continue;
      // Use the engine clock even when the model shadows the name step.
      rv.value = series ? Number(!!seriesRow(rv, this.step)) : sampleCustomVar(rv, d.variables);
      if (rv.name && VALID_IDENT.test(rv.name)) d.variables[rv.name] = rv.value;
      if ((series || rv.kind === 'table') && rv.name) for (const [k, v] of tableFields(rv, this.step)) d.variables[k] = v;
    }
  }

  // Publish only names used by a formula. Unrelated models keep the same
  // Watch panel, serialized variables and previous-step snapshot.
  _publishPoolReadings(owned) {
    const d = this.diagram;
    let requested;
    const read = f => {
      if (typeof f !== 'string' || !(f.includes('_value') || f.includes('_capacity'))) return;
      if (!requested) requested = new Set();
      // Keep parsing out of the hot loop, including across batch trials.
      let names = _poolFormulaNames.get(f);
      if (!names) {
        names = unknownFormulaNames(f, []).filter(k => k.endsWith('_value') || k.endsWith('_capacity'));
        if (_poolFormulaNames.size >= 5000) _poolFormulaNames.delete(_poolFormulaNames.keys().next().value);
        _poolFormulaNames.set(f, names);
      }
      for (const name of names) requested.add(name);
    };
    for (const n of d.nodes.values()) { read(n.formula); read(n.processFormula); }
    for (const c of d.connections.values()) {
      read(c.formula); read(c.weightFormula); read(c.condFormula); read(c.modFormula);
    }
    for (const v of d.customVars || []) if (v.kind === 'math') read(v.formula);
    if (!requested) return;
    for (const [name, { node, field }] of poolReadings(d)) {
      if (!requested.has(name) || owned.has(name)) continue;
      d.variables[name] = node[field];
      owned.add(name);
    }
  }

  _updateVariables() {
    const d = this.diagram;
    // Every name the diagram still defines. The store is otherwise only ever
    // added to, so a parameter, variable or state connection that is deleted
    // or renamed left its last value behind for good: formulas kept resolving
    // the dead name, the run kept flowing on a value the user had removed, and
    // the Watch panel kept listing it. A rename was the worst of it, since both
    // the old and the new name stayed live at once.
    const owned = new Set();
    // Drop the hidden built-in first, so a model's own step is stored plainly.
    const hidden = Object.getOwnPropertyDescriptor(d.variables, 'step');
    if (hidden && !hidden.enumerable) delete d.variables.step;

    // Seed from user-defined params first, then random variables; state
    // connections override both.
    for (const [k, v] of Object.entries(d.params || {})) {
      if (!VALID_IDENT.test(k)) continue;
      owned.add(k);
      if (typeof v === 'number' && isFinite(v)) d.variables[k] = v;
    }
    for (const rv of d.customVars || []) {
      if (!rv.name || !VALID_IDENT.test(rv.name)) continue;
      owned.add(rv.name);
      if (rv.kind === 'series') rv.value = Number(!!seriesRow(rv, this.step));
      if (isFinite(rv.value)) d.variables[rv.name] = rv.value;
      if (rv.kind === 'table' || rv.kind === 'series') for (const [k, v] of tableFields(rv, this.step)) { owned.add(k); d.variables[k] = v; }
    }
    for (const conn of d.connections.values()) {
      if (conn.type !== ConnectionType.STATE) continue;
      const src = d.nodes.get(conn.sourceId);
      if (!src) continue;
      const name = conn.variableName || conn.label;
      if (!name) continue;
      const val = this.stateReading(conn);
      d.variables[name] = isFinite(val) ? val : 0;
      owned.add(name);
    }
    // A queue publishes its live metrics as <Label>_waiting, _served, _avgWait,
    // _maxWait, _peak, _balked and _reneged, so formulas, assertions and a
    // Monte Carlo register can read what only the properties panel showed.
    // A name the model defines itself wins.
    for (const n of d.nodes.values()) {
      if (n.type !== NodeType.QUEUE) continue;
      const names = queueVarNames(n.label);
      if (!names.length) continue;
      const served = n.processed || 0;
      const vals = [
        (n._fifo || []).reduce((t, it) => t + (it.amount || 0), 0),
        served, served > 0 ? (n.totalWait || 0) / served : 0, n.maxWait || 0,
        n.maxLen || 0, n.balked || 0, n.reneged || 0,
      ]; // same order as QUEUE_METRICS
      for (let i = 0; i < names.length; i++) {
        const name = names[i], v = vals[i];
        if (owned.has(name)) continue;
        d.variables[name] = v; owned.add(name);
      }
    }
    // Registers publish under their own label from _evalRegisters, which runs
    // immediately after this everywhere it is called. Counting them as owned
    // keeps a live register's value from being dropped and re-added each step,
    // while a deleted register's label still falls away with its node.
    for (const n of d.nodes.values()) {
      if (n.type === NodeType.REGISTER && n.label && VALID_IDENT.test(n.label)) owned.add(n.label);
    }

    this._publishPoolReadings(owned);

    // `step` is the built-in clock unless the model defines that name itself.
    this._stepBuiltin = !owned.has('step');
    if (this._stepBuiltin) { owned.add('step'); this._setStepVar(); }

    for (const k of Object.keys(d.variables)) {
      if (!owned.has(k)) delete d.variables[k];
    }
  }

  // Non-enumerable, so formulas resolve it while saved files, the Watch panel
  // and recorded traces never carry it (assertions already expose step).
  _setStepVar() {
    Object.defineProperty(this.diagram.variables, 'step', { value: this.step, writable: true, configurable: true, enumerable: false });
  }

  _evalRegisters() {
    const d = this.diagram;
    const regs = [...d.nodes.values()].filter(n => n.type === NodeType.REGISTER);
    if (!regs.length) return;
    // Evaluate in dependency order so a register reads the labels it names
    // after they are computed this step, whatever the node-creation order.
    // Each register outside a cycle runs exactly once: a random formula draws
    // once per step and its dependents see that draw, and a self-reference
    // (R = R + 1) reads last step's value. Only a cycle of distinct registers
    // still settles by re-evaluation, bounded by its size.
    for (const group of this._registerOrder(regs)) {
      if (group.length === 1) { this._evalRegister(group[0], d); continue; }
      for (let pass = 0; pass < group.length; pass++) {
        let changed = false;
        for (const n of group) {
          const prev = n.value;
          this._evalRegister(n, d);
          if (n.value !== prev) changed = true;
        }
        if (!changed) break;
      }
    }
  }

  // Registers grouped into strongly connected components (Tarjan), dependencies
  // first. Cached on the registers' labels and formulas, which is all it reads,
  // and only while it holds the live nodes: a reload (undo, a checkpoint) makes
  // new nodes with the same ids, and the cached old ones would be evaluated instead.
  _registerOrder(regs) {
    const key = regs.map(n => n.id + '\u0001' + n.label + '\u0001' + (n.formula || '')).join('\u0002');
    if (this._regOrderKey === key && this._regOrder.every(g => g.every(n => this.diagram.nodes.get(n.id) === n))) return this._regOrder;
    const byLabel = new Map();
    for (const n of regs) if (n.label) byLabel.set(n.label, [...(byLabel.get(n.label) || []), n]);
    const deps = new Map(regs.map(n => {
      const f = n.formula && n.formula.trim();
      const names = f ? unknownFormulaNames(f, [], { prev: false }) : [];
      return [n, names.flatMap(x => byLabel.get(x) || []).filter(m => m !== n)];
    }));
    const index = new Map(), low = new Map(), onStack = new Set(), stack = [], out = [];
    let i = 0;
    const visit = (v) => {
      index.set(v, i); low.set(v, i); i++;
      stack.push(v); onStack.add(v);
      for (const w of deps.get(v)) {
        if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); }
        else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
      }
      if (low.get(v) === index.get(v)) {
        const group = [];
        let w;
        do { w = stack.pop(); onStack.delete(w); group.push(w); } while (w !== v);
        out.push(group.reverse());
      }
    };
    for (const n of regs) if (!index.has(n)) visit(n);
    this._regOrderKey = key;
    this._regOrder = out;
    return out;
  }

  _evalRegister(n, d) {
    if (n.formula && n.formula.trim()) {
      n.value = evalFormula(n.formula, d.variables);
    } else {
      // No formula: mirror the first incoming state connection's source.
      const inc = d.incoming(n.id).filter(c => c.type === ConnectionType.STATE);
      n.value = inc.length ? this.stateReading(inc[0]) : 0;
    }
    if (!isFinite(n.value)) n.value = 0;
    // Publish under the register's label so other formulas can chain on it.
    if (n.label && VALID_IDENT.test(n.label)) d.variables[n.label] = n.value;
  }

  // ── Firing ────────────────────────────────────────────────────────────────

  _fireNode(node, ctx, interactive) {
    const d = this.diagram;
    let any = false;

    // Pull phase: pool/drain in pull mode draws along its incoming connections.
    if ((node.type === NodeType.POOL || node.type === NodeType.DRAIN) && node.flowMode === 'pull') {
      if (this._firePull(node, ctx, interactive)) any = true;
    }

    // Traders read both their incoming and outgoing connections, so they are
    // handled before the no-outputs early return below.
    if (node.type === NodeType.TRADER) {
      return this._fireTrader(node, ctx, interactive) || any;
    }

    let outs = d.outgoing(node.id).filter(c => c.type === ConnectionType.RESOURCE);
    // Overflow is a settlement route, never an independent request or roll.
    let overflow = null;
    if (outs.some(c => c.rateMode === RateMode.OVERFLOW)) {
      const plan = this.overflowPlan(node, outs);
      overflow = plan.wire;
      if (this.why) for (const c of plan.routes) this._say(c.id, 'overflow', { issue: plan.issue });
      outs = outs.filter(c => c.rateMode !== RateMode.OVERFLOW);
    }
    if (!outs.length) return any;

    if (node.type === NodeType.GATE) {
      if (this.why && !(node.resources > 0)) for (const c of outs) this._say(c.id, 'stock', { has: 0 });
      if (!(node.resources > 0)) return any;
      const was = this.why && { had: node.resources, first: ctx.transfers.length, rooms: outs.map(c => this._acceptable(c.targetId, 1, ctx)) };
      const moved = this._fireGate(node, outs, ctx);
      if (was && node.gateMode !== 'all') this._sayGate(node, outs, ctx, was);
      return moved || any;
    }
    if (node.type === NodeType.CONVERTER) {
      return this._fireConverter(node, outs, ctx) || any;
    }
    if (node.type === NodeType.SOURCE) {
      // A limited source holds a finite stock and behaves like a pool (but
      // still tracks `produced`). An unlimited source emits independently.
      if (node.limited) return this._firePool(node, outs, ctx, interactive, true, overflow) || any;
      for (const conn of outs) {
        if (this._targetDriven(conn)) continue; // pulled by its target instead
        if (!interactive && !this._connFires(conn, node)) continue;
        const spill = overflow && d.nodes.get(conn.targetId)?.type === NodeType.POOL ? overflow : null;
        if (this._pushSource(node, conn, ctx, spill)) any = true;
      }
      return any;
    }
    if (node.type === NodeType.POOL) {
      return this._firePool(node, outs, ctx, interactive, false, overflow) || any;
    }
    return any;
  }

  // A single explicit drain collects this supplier's rejected pool pushes.
  // Ambiguous or detached routes revert to blocking, never to a fixed rate.
  overflowPlan(node, outs = this.diagram.outgoing(node.id)) {
    const d = this.diagram;
    const routes = outs.filter(c => c.type === ConnectionType.RESOURCE && c.rateMode === RateMode.OVERFLOW);
    const feeds = outs.filter(c => c.type === ConnectionType.RESOURCE && c.rateMode !== RateMode.OVERFLOW &&
      d.nodes.get(c.targetId)?.type === NodeType.POOL && !this._targetDriven(c));
    let issue = null;
    if (routes.length > 1) issue = 'Choose one overflow drain';
    else if (!routes.length || ![NodeType.POOL, NodeType.SOURCE].includes(node.type)
        || d.nodes.get(routes[0].targetId)?.type !== NodeType.DRAIN || this._targetDriven(routes[0])) issue = 'Needs a push to a drain';
    else if (!feeds.length) issue = 'No pool pushes';
    return { routes, feeds, issue, wire: issue ? null : routes[0] };
  }

  // A resource connection is driven by its target (pull) when the target is in
  // pull mode and the provider is a pool or source; otherwise by its source.
  _targetDriven(conn) {
    const tgt = this.diagram.nodes.get(conn.targetId);
    const src = this.diagram.nodes.get(conn.sourceId);
    if (!tgt || !src) return false;
    return tgt.flowMode === 'pull' && (src.type === NodeType.POOL || src.type === NodeType.SOURCE);
  }

  // Pull phase for a pool/drain: draw each incoming target-driven connection's
  // rate from its provider (pool stock or infinite source), into this node.
  _firePull(node, ctx, interactive) {
    const d = this.diagram;
    const ins = d.incoming(node.id).filter(c => c.type === ConnectionType.RESOURCE &&
      c.rateMode !== RateMode.OVERFLOW && this._targetDriven(c));
    if (!ins.length) return false;

    const reqs = [];
    for (const conn of ins) {
      const src = d.nodes.get(conn.sourceId);
      if (!interactive && !this._connFires(conn, src)) continue;
      const rate = this._connRate(conn), want = Math.max(0, roundUnits(rate));
      if (this.why) this._say(conn.id, want > 0 ? 'sent' : 'rate', { need: want, rate });
      if (want > 0) reqs.push({ conn, src, want });
    }
    if (!reqs.length) return false;

    // pull-all is atomic: move nothing unless EVERY provider can supply its full
    // rate (honouring colour filters) AND this node can hold the entire pull.
    if (node.pullPolicy === 'all') {
      let totalWant = 0;
      for (const r of reqs) {
        totalWant += r.want;
        let avail;
        if (r.src.type === NodeType.SOURCE && !r.src.limited) {
          // Infinite source: the filter must match its single output colour.
          const color = r.src.resourceColor || DEFAULT_COLOR;
          avail = (r.conn.colorFilter && color !== r.conn.colorFilter) ? 0 : r.want;
        } else {
          avail = r.conn.colorFilter ? (r.src.colorMap[r.conn.colorFilter] || 0) : r.src.resources;
        }
        if (avail < r.want) {
          if (this.why) for (const o of reqs) {
            if (o === r) this._limit(o.conn.id, 'stock', { has: avail, color: r.conn.colorFilter });
            else this._limit(o.conn.id, 'all', { node: r.src.id, short: avail, of: r.want });
          }
          return false;
        }
      }
      // The pulling node must have room for the whole batch (capacity-aware).
      const room = this._acceptable(node.id, totalWant, ctx);
      if (room < totalWant) {
        if (this.why) for (const o of reqs) this._limit(o.conn.id, 'room', { has: room, of: totalWant });
        return false;
      }
    }

    const shared = src => d.outgoing(src.id).filter(c => c.type === ConnectionType.RESOURCE && this._targetDriven(c)).length > 1;
    // All-or-nothing over several providers: if any is shared, all are claimed,
    // so backing out of the shared one also undoes the rest.
    const deferAll = node.pullPolicy === 'all' && reqs.some(r => !(r.src.type === NodeType.SOURCE && !r.src.limited) && shared(r.src));
    let moved = false;
    for (const { conn, src, want } of reqs) {
      const amt = this._acceptable(node.id, want, ctx); // capped by this node's room
      if (this.why && amt < want) this._limit(conn.id, 'room', { has: amt });
      if (amt <= 0) continue;
      if (src.type === NodeType.SOURCE && !src.limited) {
        const color = src.resourceColor || DEFAULT_COLOR;
        if (conn.colorFilter && color !== conn.colorFilter) {
          if (this.why) this._limit(conn.id, 'stock', { has: 0, color: conn.colorFilter });
          continue;
        }
        this._reserve(node.id, amt, ctx);
        moved = true;
        if (deferAll) { ctx.pullClaims.push({ node, conn, src, want: amt, all: true, inf: color }); continue; }
        src.produced += amt;
        this._give(node.id, color, amt, conn.id, ctx);
      } else {
        // A provider only this connection pulls from is taken now, so a
        // trigger cascade sees the pool after the pull.
        if (!deferAll && !shared(src)) {
          let total = 0;
          for (const { amount, color } of this._takeWire(src, amt, conn.colorFilter, conn)) { this._give(node.id, color, amount, conn.id, ctx); total += amount; }
          if (this.why && total < amt) this._limit(conn.id, 'stock', { has: total, color: conn.colorFilter });
          if (total > 0) {
            if (src.type === NodeType.SOURCE) src.produced += total; // limited source
            this._reserve(node.id, total, ctx);
            moved = true;
          }
          continue;
        }
        // A shared provider gets only a claim: _applyPullClaims splits it
        // fairly once every node has fired (taking it here let the first puller
        // to fire drain it). A cascade then sees its stock before the split.
        src.reconcile();
        const has = conn.colorFilter ? (src.colorMap[conn.colorFilter] || 0) : src.resources;
        if (has <= 0) {
          if (this.why) this._limit(conn.id, 'stock', { has: 0, color: conn.colorFilter });
          continue;
        }
        this._reserve(node.id, amt, ctx);
        ctx.pullClaims.push({ node, conn, src, want: amt, all: node.pullPolicy === 'all' });
        moved = true;
      }
    }
    return moved;
  }

  // Cap requests by colour before dividing total stock. Otherwise two
  // red requests can crowd out a blue wire without being able to use its share.
  _capColorShares(src, requests, amounts, key) {
    const groups = new Map();
    requests.forEach(({ conn }, i) => {
      if (!conn.colorFilter || !amounts[i]) return;
      if (!groups.has(conn.colorFilter)) groups.set(conn.colorFilter, []);
      groups.get(conn.colorFilter).push(i);
    });
    for (const [color, indices] of groups) {
      const shares = this._fairAllocate(src.colorMap[color] || 0, indices.map(i => amounts[i]),
        key + '|' + color + '|' + indices.map(i => requests[i].conn.id).join(','));
      indices.forEach((i, j) => { amounts[i] = shares[j]; });
    }
  }

  // Split every finite provider among the pull claims on it, max-min fair with
  // the remainder taking turns. A pull-all node whose claims are not all met in
  // full backs out (its share goes back to the others) and the split is redone.
  // Runs before pushes, so pulling keeps its priority over a provider's own
  // outputs, as when pulls were taken during the fire phase.
  _applyPullClaims(ctx) {
    const claims = ctx.pullClaims;
    if (!claims.length) return;
    const bySrc = new Map();
    for (const c of claims) {
      if (c.inf) continue; // an infinite source, claimed only for a pull-all
      if (!bySrc.has(c.src.id)) bySrc.set(c.src.id, []);
      bySrc.get(c.src.id).push(c);
    }
    const typed = new Set();
    for (const [id, group] of bySrc) {
      if (group.some(c => c.conn.rateMode === RateMode.AVAILABLE || c.conn.rateMode === RateMode.DRAW) && group.some(c => c.conn.colorFilter)) typed.add(id);
    }
    const out = new Set(), blame = new Map();   // blame: node -> the claim that made it back out
    let grant;
    for (let pass = 0; pass <= claims.length; pass++) {
      grant = new Map();
      for (const [srcId, group] of bySrc) {
        const src = group[0].src;
        const filters = new Set(group.map(c => c.conn.colorFilter || null));
        // A filtered grant must be protected before a flexible draw picks a color.
        const f = filters.size === 1 ? [...filters][0] : null;
        const avail = f ? (src.colorMap[f] || 0) : src.resources;
        const wants = group.map(c => (out.has(c.node.id) ? 0 : c.want));
        if (typed.has(srcId) && !f) this._capColorShares(src, group, wants, 'pull-color');
        const alloc = this._fairAllocate(avail, wants, 'pull|' + srcId + '|' + group.map(c => c.conn.id).join(','));
        group.forEach((c, i) => grant.set(c, alloc[i]));
      }
      const short = claims.filter(c => c.all && !out.has(c.node.id) && grant.get(c) < c.want);
      if (!short.length) break;
      for (const c of short) { out.add(c.node.id); if (!blame.has(c.node.id)) blame.set(c.node.id, { c, has: grant.get(c) }); }
    }
    // Settle restricted grants before flexible ones so a flexible pull
    // cannot take the only colour promised to a complete shipment.
    const flexible = c => typed.has(c.src.id) && !c.conn.colorFilter;
    const order = typed.size ? [...claims.filter(c => !flexible(c)), ...claims.filter(flexible)] : claims;
    for (const c of order) {
      const amt = c.inf ? (out.has(c.node.id) ? 0 : c.want) : (grant.get(c) || 0);
      let total = 0;
      if (c.inf) {
        if (amt > 0) { c.src.produced += amt; this._give(c.node.id, c.inf, amt, c.conn.id, ctx); total = amt; }
      } else if (amt > 0) {
        for (const { amount, color } of this._takeWire(c.src, amt, c.conn.colorFilter, c.conn)) {
          this._give(c.node.id, color, amount, c.conn.id, ctx);
          total += amount;
        }
        if (c.src.type === NodeType.SOURCE) c.src.produced += total; // limited source
      }
      // Release the room claimed at fire time that was not filled.
      if (total < c.want) this._reserve(c.node.id, total - c.want, ctx);
      if (this.why && total < c.want) {
        const b = blame.get(c.node.id), others = !c.inf && bySrc.get(c.src.id).some(o => o !== c && grant.get(o) > 0);
        if (b) this._limit(c.conn.id, 'all', { node: b.c.src.id, short: b.has, of: b.c.want, share: true });
        else if (total < amt || !others) this._limit(c.conn.id, 'stock', { has: total, color: c.conn.colorFilter });
        else this._limit(c.conn.id, 'split', { has: total });
      }
    }
  }

  // Sources are infinite, so each outgoing connection is independent.
  // We queue a proposal rather than applying immediately; _applyPushProposals
  // runs cross-node fair allocation across all competing pushers after all
  // nodes have declared their wants.
  _pushSource(node, conn, ctx, overflow) {
    const raw = this._connRate(conn), rate = Math.max(0, roundUnits(raw));
    if (this.why) this._say(conn.id, rate > 0 ? 'sent' : 'rate', { need: rate, rate: raw });
    if (rate <= 0) return false;
    const color = node.resourceColor || DEFAULT_COLOR;
    if (conn.colorFilter && color !== conn.colorFilter) {
      if (this.why) this._limit(conn.id, 'stock', { has: 0, color: conn.colorFilter });
      return false;
    }
    // Only enqueue if the target can accept at least 1 unit from non-pool
    // sources already seen (converters, gates, pull nodes). If the target is
    // already fully reserved by those, skip unless the refused units
    // have an explicit drain. In that case the source still produces.
    if (!overflow && this._acceptable(conn.targetId, 1, ctx) <= 0) {
      if (this.why) this._limit(conn.id, 'room', { has: 0 });
      return false;
    }
    ctx.pushProposals.push({
      srcNode: node, srcId: node.id,
      tgtId: conn.targetId, connId: conn.id,
      colorFilter: conn.colorFilter || null,
      want: rate, isInfSource: true, srcColor: color, overflow,
    });
    return true;
  }

  // A pool's outgoing connections compete for its finite resources. Allocate
  // max-min fair (each activating connection gets its first unit before any
  // gets a second), rotating the remainder between eligible requests.
  //
  // Rather than applying immediately, we queue proposals into ctx.pushProposals.
  // _applyPushProposals (called after all nodes have declared their wants) then
  // runs cross-node fair allocation so two separate pools pushing into the same
  // capacity-limited target each receive a fair share — not first-come-first-served.
  _firePool(node, outs, ctx, interactive, trackProduced, overflow) {
    node.reconcile();
    if (node.resources <= 0) {
      if (this.why) for (const c of outs) if (!this._targetDriven(c)) this._say(c.id, 'stock', { has: 0 });
      return false;
    }

    // localReserved tracks this pool's own promises to the same target on
    // multiple connections (rare). It is separate from ctx.reserved (which only
    // holds non-pool contributions such as converters, gates, and pull nodes).
    const localReserved = new Map();
    const reqs = [];
    for (const conn of outs) {
      if (this._targetDriven(conn)) continue;
      if (!interactive && !this._connFires(conn, node)) continue;
      const rate = this._connRate(conn);
      let want = Math.max(0, roundUnits(rate));
      if (this.why) this._say(conn.id, want > 0 ? 'sent' : 'rate', { need: want, rate });
      if (want <= 0) continue;
      const tgt = this.diagram.nodes.get(conn.targetId);
      if (!tgt) continue;
      if (tgt.type === NodeType.SOURCE || tgt.type === NodeType.REGISTER
        || tgt.type === NodeType.TRADER) {
        if (this.why) this._limit(conn.id, 'room', { has: 0 });
        continue;
      }
      // Work-conserving cap: use ctx.reserved (converters, gates, pull nodes)
      // plus localReserved (this pool's other connections to the same target).
      // We deliberately exclude other pools' proposals so _applyPushProposals
      // can distribute that remaining room fairly across all competing pools.
      // With an overflow route the supplier commits stock before the
      // target divides room. Only the funded offer can become waste.
      const spill = tgt.type === NodeType.POOL ? overflow : null;
      if (!spill && tgt.capacity !== Infinity && tgt.type !== NodeType.DRAIN) {
        const lRes = localReserved.get(conn.targetId) || 0;
        const room = Math.max(0, tgt.capacity - tgt.resources - (ctx.reserved.get(conn.targetId) || 0) - lRes);
        if (this.why && room < want) this._limit(conn.id, 'room', { has: room });
        want = Math.min(want, room);
      }
      if (want <= 0) continue;
      localReserved.set(conn.targetId, (localReserved.get(conn.targetId) || 0) + want);
      reqs.push({ conn, want, spill });
    }
    if (!reqs.length) return false;

    const wants = reqs.map(r => r.want);
    const typed = (overflow || reqs.some(r => r.conn.rateMode === RateMode.AVAILABLE || r.conn.rateMode === RateMode.DRAW)) && reqs.some(r => r.conn.colorFilter);
    if (typed) this._capColorShares(node, reqs, wants, 'push-color');
    const alloc = this._fairAllocate(node.resources, wants, node.id + '|' + reqs.map(r => r.conn.id).join(','));
    let any = false;
    reqs.forEach((r, i) => {
      if (this.why && alloc[i] < r.want) this._limit(r.conn.id, alloc.some((a, j) => j !== i && a > 0) ? 'split' : 'stock', { has: alloc[i] });
      if (alloc[i] <= 0) return;
      ctx.pushProposals.push({
        srcNode: node, srcId: node.id,
        tgtId: r.conn.targetId, connId: r.conn.id,
        colorFilter: r.conn.colorFilter || null,
        draw: r.conn.rateMode === RateMode.DRAW ? r.conn : null,
        want: alloc[i], trackProduced, overflow: r.spill, flexible: typed && !r.conn.colorFilter,
      });
      any = true;
    });
    return any;
  }

  // Apply all push proposals accumulated during the fire phase. For each target
  // with proposals from multiple source nodes, run max-min fair allocation
  // across those source groups so capacity is shared equitably — not awarded by
  // node-insertion order. Conservation is maintained: sources only lose what the
  // target actually accepts.
  _applyPushProposals(ctx) {
    const d = this.diagram;
    if (!ctx.pushProposals.length) return;

    // Decide target budgets in the normal order. Only defer colour choice
    // for flexible grants that could otherwise consume a restricted grant.
    const deferred = [], rejected = [];
    // Group proposals by target.
    const byTarget = new Map();
    for (const p of ctx.pushProposals) {
      if (!byTarget.has(p.tgtId)) byTarget.set(p.tgtId, []);
      byTarget.get(p.tgtId).push(p);
    }

    for (const [tgtId, proposals] of byTarget) {
      const tgt = d.nodes.get(tgtId);
      if (!tgt) continue;

      // Room after non-pool reservations (converters, gates, pull nodes).
      let room;
      if (tgt.type === NodeType.DRAIN || tgt.capacity === Infinity) {
        room = Infinity;
      } else {
        room = Math.max(0, tgt.capacity - tgt.resources - (ctx.reserved.get(tgtId) || 0));
      }

      // Group proposals by source node for cross-node fair allocation.
      const srcEntries = [];
      const srcIdx = new Map();
      for (const p of proposals) {
        if (!srcIdx.has(p.srcId)) {
          srcIdx.set(p.srcId, srcEntries.length);
          srcEntries.push({ proposals: [], totalWant: 0 });
        }
        const entry = srcEntries[srcIdx.get(p.srcId)];
        entry.proposals.push(p);
        entry.totalWant += p.want;
      }

      // Fair-allocate room across competing source nodes.
      const groupWants = srcEntries.map(e => e.totalWant);
      const groupAllocs = room === Infinity
        ? groupWants.slice()
        : this._fairAllocate(room, groupWants, '>' + tgtId + '|' + [...srcIdx.keys()].join(','));

      srcEntries.forEach((entry, gi) => {
        let budget = groupAllocs[gi];
        for (const p of entry.proposals) {
          if (p.overflow && budget < p.want) rejected.push({ p, amount: p.want - budget });
          if (this.why && budget < p.want) this._limit(p.connId, groupAllocs.some((a, j) => j !== gi && a > 0) ? 'crowd' : 'room', { has: budget });
          if (budget <= 0) continue;
          const give = Math.min(p.want, budget);
          if (give <= 0) continue;

          if (p.isInfSource) {
            p.srcNode.produced += give;
            this._give(tgtId, p.srcColor, give, p.connId, ctx);
            this._reserve(tgtId, give, ctx);
            budget -= give;
          } else {
            if (p.flexible) {
              deferred.push({ p, give });
              budget -= give;
            } else budget -= this._deliverPush(p, give, ctx);
          }
        }
      });
    }
    // Protect flexible delivery budgets, but take rejected restricted
    // colours before flexible withdrawals can consume them. Earlier pulls
    // and trades can have reduced stock since the offers were made.
    if (rejected.length) {
      const held = new Map();
      for (const { p, give } of deferred) held.set(p.srcId, (held.get(p.srcId) || 0) + give);
      for (const { p, amount } of rejected) if (p.colorFilter) {
        const spare = p.isInfSource ? amount : Math.max(0, p.srcNode.resources - (held.get(p.srcId) || 0));
        this._spill(p, Math.min(amount, spare), ctx);
      }
    }
    for (const { p, give } of deferred) this._deliverPush(p, give, ctx);
    for (const { p, amount } of rejected) if (!p.colorFilter) this._spill(p, amount, ctx);
  }

  _spill(p, amount, ctx) {
    if (!amount) return;
    const drain = p.overflow;
    let spilled = amount;
    if (p.isInfSource) {
      p.srcNode.produced += amount;
      this._give(drain.targetId, p.srcColor, amount, drain.id, ctx);
    } else {
      spilled = this._deliverPush({ ...p, tgtId: drain.targetId, connId: drain.id }, amount, ctx, true);
    }
    if (!spilled) return;
    const totals = this._spanFlows.spills ||= {};
    totals[p.connId] = (totals[p.connId] || 0) + spilled;
    if (this.why) Object.assign(this.why.get(p.connId), { spilled, drain: drain.targetId });
  }

  _deliverPush(p, give, ctx, spill = false) {
    const taken = this._takeWire(p.srcNode, give, p.colorFilter, p.draw);
    let moved = 0;
    for (const { amount, color } of taken) {
      this._give(p.tgtId, color, amount, p.connId, ctx);
      moved += amount;
    }
    // There was enough when the node fired, so a pull, a trade or another wire took
    // it first. With a color filter it may never have had that color.
    if (this.why && !spill && moved < give) this._limit(p.connId, 'stock', { has: moved, color: p.colorFilter, taken: !p.colorFilter });
    if (moved > 0) {
      if (p.trackProduced) p.srcNode.produced += moved;
      this._reserve(p.tgtId, moved, ctx);
    }
    return moved;
  }

  // Max-min fair integer allocation of `available` across `wants`.
  _fairAllocate(available, wants, key = null) {
    const alloc = wants.map(() => 0);
    // The engine moves whole units; a fractional `available` (e.g. a capacity
    // of 5.5) must round down or the remainder loop would hand out an extra
    // unit and overfill the target.
    let remaining = Math.floor(available);
    let active = wants.map((w, i) => i).filter(i => wants[i] > 0);

    while (remaining > 0 && active.length) {
      const share = Math.floor(remaining / active.length);
      if (share <= 0) break;
      let used = 0;
      for (const i of active) {
        const give = Math.min(share, wants[i] - alloc[i]);
        alloc[i] += give; used += give;
      }
      remaining -= used;
      active = active.filter(i => alloc[i] < wants[i]);
      if (used <= 0) break;
    }
    // Less than one unit per unsatisfied request remains. Rotate over
    // that fixed list: removing a winner skipped its neighbour, and
    // wrapping against all requests biased the next turn toward the first.
    if (remaining > 0 && active.length) {
      if (!this._fairTurn) this._fairTurn = new Map();
      const turn = key == null ? 0 : (this._fairTurn.get(key) || 0);
      const extra = Math.min(remaining, active.length);
      for (let k = 0; k < extra; k++) alloc[active[(turn + k) % active.length]]++;
      if (key != null) this._fairTurn.set(key, (turn + extra) % active.length);
    }
    return alloc;
  }

  // Split `total` units by weight, carrying each output's unpaid fraction of a
  // unit to the next call for the same node and outputs. Largest remainder
  // over exact share plus carry: without it one unit split 1:1 rounded to 0
  // for both and the leftover always went to the first output. Call settle
  // with what each output actually took.
  _carriedShares(nodeId, total, weights, outs) {
    if (!this._splitCredit) this._splitCredit = new Map();
    const key = nodeId + '|' + outs.map(c => c.id).join(',');
    const wSum = weights.reduce((a, b) => a + b, 0);
    const owed = this._splitCredit.get(key) || outs.map(() => 0);
    const exact = weights.map((w, i) => (w > 0 ? total * w / wSum + owed[i] : 0));
    const shares = exact.map(x => Math.max(0, Math.floor(x)));
    let rem = total - shares.reduce((a, b) => a + b, 0);
    const order = weights.map((_, i) => i).filter(i => weights[i] > 0)
      .sort((i, j) => (exact[j] - shares[j]) - (exact[i] - shares[i]) || i - j);
    // rem is below twice the output count (each floor loses under one unit and
    // each carry is within one), so the bound only matters when float rounding of
    // a huge total leaves a rem past 2^53, where rem-- no longer changes it.
    for (let k = 0; rem > 0 && k < 2 * order.length; k++, rem--) shares[order[k % order.length]]++;
    // What is owed from earlier steps can also push the shares past the total. Take
    // that back, smallest remainder first: a share is a claim on units that exist,
    // and a delay hands out (and keeps) exactly what its shares say.
    for (let k = order.length - 1, spare = 2 * order.length; rem < 0 && spare > 0; k = (k || order.length) - 1, spare--) {
      const i = order[k];
      if (shares[i] > 0) { shares[i]--; rem++; }
    }
    // What each output is still owed stays within one unit either way, so an
    // output that was full does not bank a flood for when it opens.
    const settle = taken => this._splitCredit.set(key, exact.map((x, i) => Math.max(-1, Math.min(1, x - taken[i]))));
    return { shares, settle };
  }

  // Converter: consumes inputs and emits each outgoing connection's rate.
  //
  // Two modes:
  //   Legacy (inputRecipe empty): consumes `inputAmount` aggregate resources and
  //     emits in `outputColor`.
  //   Recipe (inputRecipe non-empty): consumes exactly the listed {color, amount}
  //     ingredients per conversion — all must be present or nothing fires.
  //
  // Per-connection output color: if an outgoing connection's colorFilter is set it
  // acts as the mint color for that connection; otherwise `outputColor` is used.
  _fireConverter(node, outs, ctx) {
    const recipe = node.inputRecipe && node.inputRecipe.length ? node.inputRecipe : null;
    const need = recipe ? 0 : Math.max(1, Math.round(node.inputAmount || 1));
    const defaultColor = node.outputColor || DEFAULT_COLOR;
    // Manual clicks and triggered firings share the displayed step's budget.
    const prior = this._batchCounts.get(node.id) || 0, limit = node.batchLimit;
    let conversions = 0, guard = 0, blocked = null, capped = false, noOutput = false;
    const asked = this.why && outs.map(() => ({ need: 0, got: 0 }));   // over all its goes in this step

    while (guard++ < 10000) {
      // Check input availability
      if (recipe) {
        node.reconcile();
        const canFire = recipe.every(
          ing => (node.colorMap[ing.color] || 0) >= Math.max(1, Math.round(ing.amount || 1))
        );
        if (!canFire) break;
      } else {
        if (node.resources < need) break;
      }

      // A cap is the reason for stopping only when another input batch
      // exists. Never roll an output rate to explain unattempted work.
      if (limit && prior + conversions >= limit) { capped = true; break; }

      // Sample once per wire. A complete batch checks the combined demand
      // at each destination before reserving anything, even for parallel wires.
      const grants = [], demand = node.completeBatch ? new Map() : null;
      let full = null;
      outs.forEach((c, i) => {
        const rate = this._connRate(c), want = Math.max(0, roundUnits(rate));
        const amt = demand ? want : this._acceptable(c.targetId, want, ctx);
        if (limit && want > 0 && !amt && !full) full = { target: c.targetId, room: 0, required: want };
        if (amt > 0) {
          if (demand) demand.set(c.targetId, (demand.get(c.targetId) || 0) + amt);
          else this._reserve(c.targetId, amt, ctx);
          grants.push({ c, amt });
        }
        if (asked) { const a = asked[i]; a.need += want; a.got += amt; a.rate = rate; }
      });
      if (demand) {
        for (const [target, required] of demand) {
          const room = this._acceptable(target, required, ctx);
          if (room < required) { blocked = { target, room, required }; break; }
        }
        if (blocked) break;
        for (const [target, amount] of demand) this._reserve(target, amount, ctx);
      }
      if (!grants.length) { blocked = full; noOutput = !full; break; }

      // Consume inputs
      if (recipe) {
        for (const ing of recipe) {
          for (const t of node.takeResources(Math.max(1, Math.round(ing.amount || 1)), ing.color)) {
            if (this.ledger) this._tally('used', node.id, t.color, t.amount);
          }
        }
      } else {
        for (const t of node.takeResources(need)) if (this.ledger) this._tally('used', node.id, t.color, t.amount);
      }
      conversions++;

      for (const g of grants) {
        // colorFilter on outgoing converter connections acts as per-connection mint color
        const outColor = g.c.colorFilter || defaultColor;
        this._give(g.c.targetId, outColor, g.amt, g.c.id, ctx);
      }
    }
    const completed = prior + conversions;
    if (conversions) this._batchCounts.set(node.id, completed);
    if (node.completeBatch || limit) {
      const batches = this._spanFlows.batches ||= {};
      const result = batches[node.id] = { step: this.step, conversions, blocked };
      if (limit) {
        result.completed = completed;
        result.limit = limit;
        if (capped) result.stop = 'limit';
        else if (noOutput) result.stop = 'rate';
        else if (!blocked) {
          const short = this._inputShort(node, recipe, need).find(p => p.has < p.need);
          if (short) result.short = short;
          else if (completed >= limit) result.stop = 'limit';
        }
      }
    }
    if (asked) outs.forEach((c, i) => {
      const { need: n, got, rate } = asked[i];
      if (capped && rate === undefined) this._say(c.id, 'capped', {});
      else if (rate === undefined) this._say(c.id, 'input', { recipe: !!recipe, parts: this._inputShort(node, recipe, need) });
      else if (n <= 0) this._say(c.id, 'rate', { need: 0, rate });
      else if (blocked && node.completeBatch) this._say(c.id, 'batch', { need: n, ...blocked });
      else this._say(c.id, got >= n ? 'sent' : this._crowded(outs, asked, i) ? 'crowd' : 'room', { need: n, has: got });
      if (capped) this.why.get(c.id).batchLimit = limit;
    });
    return conversions > 0;
  }

  // A skipped sample can still be live. Never show a previous step's
  // blockage as the explanation for a new or merged history sample.
  batchAt(id, index = null) {
    const sample = index == null ? this.history.at(-1) : this.history[index];
    const pending = index == null ? this._spanFlows.batches?.[id] : null;
    const result = pending ?? sample?.flows?.batches?.[id];
    return result && result.step === (index == null ? this.step : sample?.step) ? result : null;
  }

  // What a converter was missing when it could not start: the ingredients it lacked, or
  // without a recipe the plain amount.
  _inputShort(node, recipe, need) {
    if (!recipe) return [{ has: node.resources, need }];
    return recipe.map(ing => ({ color: ing.color, has: node.colorMap[ing.color] || 0, need: Math.max(1, Math.round(ing.amount || 1)) })).filter(p => !(p.has >= p.need));
  }

  // Per-output gate weight (>= 0). A formula over diagram variables takes
  // precedence and lets the split shift with simulation state; otherwise the
  // static number. An invalid/negative formula result routes nothing there (0);
  // a missing/invalid static weight falls back to 1.
  _connWeight(conn) {
    if (conn.weightFormula) {
      const w = evalFormula(conn.weightFormula, this.diagram.variables);
      return isFinite(w) && w >= 0 ? Math.min(w, MAX_WEIGHT) : 0;
    }
    const w = Number(this.valueOf(conn, 'weight'));
    return isFinite(w) && w >= 0 ? Math.min(w, MAX_WEIGHT) : 1;
  }

  // The same outcome as the per-unit loop in _fireGate, for a stock too large to loop
  // over: draw each output's share in one step, then re-split what didn't fit among the
  // outputs with room. Each round fills an output or places everything, so the number
  // of rounds is bounded by the number of outputs.
  _routeGateBatch(node, color, outs, weights, ctx) {
    let movedAny = false;
    while (node.colorMap[color] > 0) {
      const open = outs
        .map((c, i) => ({ c, w: weights[i] }))
        .filter(a => a.w > 0 && this._acceptable(a.c.targetId, 1, ctx) >= 1);
      let totalWeight = open.reduce((sum, a) => sum + a.w, 0);
      let left = node.colorMap[color], placed = 0;
      open.forEach((a, i) => {
        const want = i === open.length - 1 ? left : sampleBinomial(left, a.w / totalWeight);
        totalWeight -= a.w;
        left -= want;
        const amt = Math.min(want, this._acceptable(a.c.targetId, want, ctx));
        if (amt <= 0) return;
        this._give(a.c.targetId, color, amt, a.c.id, ctx);
        this._reserve(a.c.targetId, amt, ctx);
        node.colorMap[color] -= amt;
        node.resources -= amt;
        placed += amt;
      });
      if (placed <= 0) break;
      movedAny = true;
    }
    return movedAny;
  }

  // Gate: redistributes everything it holds across its outputs by weight.
  // `probabilistic` (alias of legacy `random`) routes each unit by weighted
  // chance; `deterministic` splits the total proportionally to the weights.
  _fireGate(node, outs, ctx) {
    node.reconcile();
    let movedAny = false;
    const weights = outs.map(c => this._connWeight(c));
    const first = ctx.transfers.length;
    const mode = node.gateMode === 'random' ? 'probabilistic' : node.gateMode;
    // For _sayGate: a weight formula may roll dice, and with tickets not every output is in a draw.
    if (this.why) this._gateWeights = Object.assign(weights, { drew: new Set() });

    if (mode === 'all') {
      // All-outputs: each output gets its full weight amount (work-conserving).
      if (this.why) outs.forEach((c, i) => (weights[i] > 0 ? this._say(c.id, 'stock', { has: 0, taken: true }) : this._say(c.id, 'weight', { weight: 0 })));   // until its turn comes
      for (const conn of outs) {
        if (node.resources <= 0) break;
        const weight = this._connWeight(conn), want = Math.max(0, roundUnits(weight));
        if (this.why) this._say(conn.id, want > 0 ? 'sent' : 'weight', { need: want, weight });
        if (want <= 0) continue;
        const amt = Math.min(want, node.resources);
        if (this.why && amt < want) this._limit(conn.id, 'stock', { has: amt, taken: movedAny });
        const accept = this._acceptable(conn.targetId, amt, ctx);
        if (this.why && accept < amt) this._limit(conn.id, 'room', { has: accept });
        if (accept <= 0) continue;
        const taken = node.takeResources(accept);
        let moved = 0;
        for (const { amount, color } of taken) {
          this._give(conn.targetId, color, amount, conn.id, ctx);
          moved += amount;
        }
        if (moved > 0) { this._reserve(conn.targetId, moved, ctx); movedAny = true; }
      }
      return movedAny;
    }

    // Move up to `amt` units down one output; returns how many it took.
    const send = (conn, amt) => {
      const accept = this._acceptable(conn.targetId, amt, ctx);
      if (accept <= 0) return 0;
      let moved = 0;
      for (const { amount, color } of node.takeResources(accept)) {
        this._give(conn.targetId, color, amount, conn.id, ctx);
        moved += amount;
      }
      if (moved > 0) { this._reserve(conn.targetId, moved, ctx); movedAny = true; }
      return moved;
    };
    // Outputs that are on (weight > 0), highest weight first, ties in wiring order.
    const ranked = outs.map((c, i) => i).filter(i => weights[i] > 0).sort((i, j) => weights[j] - weights[i] || i - j);

    if (mode === 'priority') {
      // Each unit goes to the highest-weight output with room: fill the first,
      // overflow to the next. A weight formula makes the order a live criterion.
      for (const i of ranked) {
        if (node.resources <= 0) break;
        send(outs[i], node.resources);
      }
      return movedAny;
    }

    if (mode === 'least') {
      // Each unit goes to the output whose target holds the least right now,
      // counting what this step already sent (deliveries land at step end).
      // Done in bulk by water-filling: the lowest outputs rise together to the
      // next level, which gives the same counts as one unit at a time without
      // looping over every unit of a huge stock.
      // Levels kept finite: a NaN or infinite value counts as fullest, so a
      // broken target can neither stall the loop nor win every unit.
      const level = outs.map(c => {
        const t = this.diagram.nodes.get(c.targetId), v = t ? this._stateValueOf(t) : 0;
        return Number.isNaN(v) ? Number.MAX_VALUE : Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, v));
      });
      for (let pass = 0; pass < EXACT_SAMPLE_LIMIT && node.resources >= 1 && isFinite(node.resources); pass++) {
        // Asked again on every pass: one that got just what it could hold is still the lowest.
        const open = ranked.filter(i => this._acceptable(outs[i].targetId, 1, ctx) >= 1);
        if (!open.length) break;
        const low = Math.min(...open.map(i => level[i]));
        const group = open.filter(i => level[i] === low);        // tie order: ranked
        const next = Math.min(...open.map(i => level[i]).filter(v => v > low));
        const n = node.resources;
        const step = Math.max(1, Math.min(Math.floor(n / group.length), Math.ceil(next - low)));
        for (const i of group.slice(0, n)) level[i] += send(outs[i], step);   // n: with less than one each, the first few
      }
      return movedAny;
    }

    if (mode === 'bag') {
      // A bag of tickets in the weight ratio, drawn without replacement
      // and refilled when empty: exact shares per cycle, shuffled order. A
      // drawn output that is full is skipped for one with room; when only full
      // outputs have tickets left, the gate holds its units.
      // Whole cycles go out in bulk (their order cannot matter); only a partial
      // cycle is drawn unit by unit, at most EXACT_SAMPLE_LIMIT draws a step.
      // ponytail: a cycle larger than that (huge weights) trickles out over steps.
      if (!this._gateBags) this._gateBags = new Map();
      const key = node.id + '|' + outs.map(c => c.id).join(',');
      const fill = () => bagTickets(weights);
      const full = fill(), cycle = full.reduce((a, b) => a + b, 0);
      // A weight edited mid-cycle takes effect at once: tickets left never exceed
      // what the current weights deal, so an output set to 0 gets nothing more.
      let bag = (this._gateBags.get(key) || fill()).map((t, i) => Math.min(t, full[i])), draws = 0;
      while (node.resources > 0 && isFinite(node.resources) && draws < EXACT_SAMPLE_LIMIT) {
        if (bag.every(t => t === 0)) { bag = fill(); if (bag.every(t => t === 0)) break; }
        if (cycle > 0 && node.resources >= cycle && bag.every((t, i) => t === full[i])) {
          let c = Math.floor(node.resources / cycle);
          full.forEach((t, i) => { if (t > 0) c = Math.min(c, Math.floor(this._acceptable(outs[i].targetId, c * t, ctx) / t)); });
          if (c > 0) { full.forEach((t, i) => { if (t > 0) send(outs[i], c * t); }); continue; }
        }
        draws++;
        const open = bag.map((t, i) => (t > 0 && this._acceptable(outs[i].targetId, 1, ctx) >= 1 ? t : 0));
        if (this.why) open.forEach((t, i) => { if (t > 0) this._gateWeights.drew.add(i); });
        const total = open.reduce((a, b) => a + b, 0);
        if (total <= 0) break;
        let r = SimRandom.random() * total, pick = open.findIndex(t => (r -= t) < 0);
        if (pick < 0) pick = open.map((t, i) => (t > 0 ? i : -1)).filter(i => i >= 0).pop();
        if (!send(outs[pick], 1)) break;
        bag[pick]--;
      }
      this._gateBags.set(key, bag);
      this._noteSplit(outs, full, ctx, first);
      return movedAny;
    }

    if (mode === 'probabilistic') {
      // Route each unit to a weighted-random output that still has room.
      for (const color of Object.keys(node.colorMap)) {
        // Infinity minus one is Infinity, so a 1e999 stock from a diagram file would
        // never drain. It has no meaningful split, so the gate holds it.
        if (!isFinite(node.colorMap[color])) continue;
        if (node.colorMap[color] > EXACT_SAMPLE_LIMIT) {
          movedAny = this._routeGateBatch(node, color, outs, weights, ctx) || movedAny;
        }
        // Whatever the batch left has nowhere to go, so this exits at once. Only
        // whole units move: a 2.5 stock sends 2 and keeps the half, as other modes do.
        while (node.colorMap[color] >= 1) {
          let pool = 0;
          const cand = outs.map((c, i) => {
            const w = this._acceptable(c.targetId, 1, ctx) >= 1 ? weights[i] : 0;
            pool += w;
            return { c, w };
          });
          if (pool <= 0) break;
          let r = SimRandom.random() * pool, pick = null;
          for (const a of cand) { if (a.w <= 0) continue; r -= a.w; if (r <= 0) { pick = a; break; } }
          if (!pick) pick = cand.filter(a => a.w > 0).pop();
          this._give(pick.c.targetId, color, 1, pick.c.id, ctx);
          this._reserve(pick.c.targetId, 1, ctx);
          node.colorMap[color] -= 1;
          node.resources -= 1;
          movedAny = true;
        }
      }
      for (const k of Object.keys(node.colorMap)) if (node.colorMap[k] <= 0) delete node.colorMap[k];
      this._noteSplit(outs, weights, ctx, first);
      return movedAny;
    }

    // Deterministic: split proportionally to output weights. A weight of 0 is
    // off, which is what the panel says ("0 = off") and what it shows (0%), so
    // a gate whose outputs are all 0 routes nothing, as the Random and All
    // modes do. (A delay with no positive rate splits evenly instead.)
    if (weights.reduce((a, b) => a + b, 0) <= 0) return movedAny;
    const split = this._carriedShares(node.id, node.resources, weights, outs);
    const shares = split.shares;
    const delivered = outs.map(() => 0);

    outs.forEach((conn, i) => {
      const accept = this._acceptable(conn.targetId, shares[i], ctx);
      if (accept <= 0) return;
      const taken = node.takeResources(accept);
      let moved = 0;
      for (const { amount, color } of taken) {
        this._give(conn.targetId, color, amount, conn.id, ctx);
        moved += amount;
      }
      if (moved > 0) { this._reserve(conn.targetId, moved, ctx); movedAny = true; }
      delivered[i] = moved;
    });
    split.settle(delivered);
    this._noteSplit(outs, weights, ctx, first);
    return movedAny;
  }

  // What each output of a gate got, and if nothing, why. A gate asks for nothing: it hands
  // out what it holds, so an output is off, full or passed over. Even shares and tickets hold
  // units back for a full output, and then the others had their part already.
  // was: how things stood before it fired.
  _sayGate(node, outs, ctx, { had, first, rooms }) {
    const got = new Map(), weights = this._gateWeights, of = weights.reduce((a, b) => a + b, 0);
    let units = 0;
    for (let i = first; i < ctx.transfers.length; i++) { const t = ctx.transfers[i]; got.set(t.connId, (got.get(t.connId) || 0) + t.amount); units += t.amount; }
    const passed = { priority: 'first', least: 'first', probabilistic: 'drawn', random: 'drawn', bag: 'drawn' }[node.gateMode] || 'share';
    // By chance, tickets and least a unit goes whole or not at all, the others fill up what is left.
    const shut = room => (passed === 'drawn' || node.gateMode === 'least' ? room < 1 : room <= 0);
    outs.forEach((c, i) => {
      const weight = weights[i], room = this._acceptable(c.targetId, 1, ctx), full = room <= 0, more = { gate: node.id, had };
      if (got.get(c.id)) this._say(c.id, 'sent', { ...more, full });
      else if (!(weight > 0)) this._say(c.id, 'weight', { weight });
      else if (shut(rooms[i])) this._say(c.id, 'room', { ...more, has: rooms[i] });
      else if (shut(room)) this._say(c.id, 'first', { ...more, full });   // another output has the same target
      else if (!units && (had < 1 || had === Infinity)) this._say(c.id, 'stock', { has: had });   // no whole units to hand out
      else if (passed === 'share') this._say(c.id, passed, { ...more, units: Math.floor(had), weight, of });
      else if (node.gateMode === 'bag' && !weights.drew.has(i)) this._say(c.id, 'tickets', more);
      else if (!units) this._say(c.id, 'stock', { has: had });   // colors of less than a unit each
      else this._say(c.id, passed, { ...more, units, weight, of });
    });
  }

  // Record how a gate's split compares with its weights: `due` is what each output
  // would have had of the units that went out, `short` marks an output that got less
  // because its target ran out of room. Taken here, from the weights the split used:
  // reading a weight formula again could draw random numbers.
  _noteSplit(outs, weights, ctx, first) {
    const got = new Map();
    let moved = 0;
    for (let i = first; i < ctx.transfers.length; i++) {
      const t = ctx.transfers[i];
      got.set(t.connId, (got.get(t.connId) || 0) + t.amount);
      moved += t.amount;
    }
    const total = weights.reduce((a, b) => a + b, 0);
    if (!moved || !(total > 0)) return;
    const f = this._spanFlows, due = f.due || (f.due = {});
    outs.forEach((c, i) => {
      if (!(weights[i] > 0)) return;
      const share = moved * weights[i] / total;
      due[c.id] = (due[c.id] || 0) + share;
      if ((got.get(c.id) || 0) < share && this._acceptable(c.targetId, 1, ctx) < 1) (f.short || (f.short = {}))[c.id] = 1;
    });
  }

  // Trader: an atomic exchange between two partner nodes.
  //
  //   A --x--> [T] --y--> B   means   "A pays x to B, B pays y back to A".
  //
  // The i-th incoming resource connection pairs with the i-th outgoing one
  // (wiring order). A pair trades only if BOTH sides can pay their full rate
  // AND both can accept what they receive — otherwise nothing moves (no
  // partial trades). The trader itself never holds resources; it counts
  // completed exchanges in `trades` (its chart/state value).
  //
  // Each connection's colour filter constrains what that side pays: the
  // incoming connection's filter is what A pays, the outgoing one's is what
  // B pays. Resources keep their colours as they change hands.
  _fireTrader(node, ctx, interactive) {
    const d = this.diagram;
    const ins = d.incoming(node.id).filter(c => c.type === ConnectionType.RESOURCE);
    const outs = d.outgoing(node.id).filter(c => c.type === ConnectionType.RESOURCE);
    const pairs = Math.min(ins.length, outs.length);
    let traded = false;
    if (this.why) this._sayAll(node, 'unpaired');   // until its deal is looked at

    for (let i = 0; i < pairs; i++) {
      const cin = ins[i], cout = outs[i];
      const A = d.nodes.get(cin.sourceId);
      const B = d.nodes.get(cout.targetId);
      if (!A || !B || A.id === B.id) {
        if (this.why) this._sayDeal(cin, cout, { why: 'self' });
        continue;
      }
      const shut = interactive ? null : !this._connFires(cin, A) ? cin : !this._connFires(cout, B) ? cout : null;
      if (shut) {
        if (this.why) this._sayDeal(cin, cout, { why: 'other', of: this.why.get(shut.id) }, shut);
        continue;
      }

      const rateA = this._connRate(cin), x = Math.max(0, roundUnits(rateA));   // A pays x
      const rateB = this._connRate(cout), y = Math.max(0, roundUnits(rateB));  // B pays y
      if (this.why) {
        this._deals.set(cin.id, { why: x > 0 ? 'sent' : 'rate', need: x, rate: rateA });
        this._deals.set(cout.id, { why: y > 0 ? 'sent' : 'rate', need: y, rate: rateB });
      }
      if (x <= 0 && y <= 0) continue;
      const trade = { node, cin, cout, A, B, x, y };
      if (!this._tradeFits(trade, ctx)) continue;
      // A payer that other trade routes also draw on gets only a claim, settled
      // in turns by _applyTradeClaims once every node has fired. Paying here let
      // the first trader stored trade every step and starve the rest.
      if ((x > 0 && this._tradePaySides(A) > 1) || (y > 0 && this._tradePaySides(B) > 1)) {
        trade.claimed = true;
        ctx.tradeClaims.push(trade);
      } else {
        this._doTrade(trade, ctx);
      }
      traded = true;
    }
    return traded;
  }

  // How many trade routes pay out of `n` (it feeds a trader, or a trader pays it back).
  _tradePaySides(n) {
    const d = this.diagram, isT = id => (d.nodes.get(id) || {}).type === NodeType.TRADER;
    return d.outgoing(n.id).filter(c => c.type === ConnectionType.RESOURCE && isT(c.targetId)).length
      + d.incoming(n.id).filter(c => c.type === ConnectionType.RESOURCE && isT(c.sourceId)).length;
  }

  // How much `n` could pay along `conn` (colour-filter aware); Infinity for
  // an unlimited source whose output colour passes the filter.
  _tradePayable(n, conn) {
    if (n.type === NodeType.SOURCE && !n.limited) {
      const color = n.resourceColor || DEFAULT_COLOR;
      return (conn.colorFilter && color !== conn.colorFilter) ? 0 : Infinity;
    }
    // A delay and a queue do not hold their contents freely: what they show is
    // mirrored by an internal queue (_queue / _fifo) that releases on its own
    // schedule. Paying would reach for takeResources, which would draw the
    // count down while leaving that queue untouched, so the same units are
    // handed to the partner AND released again when their time comes. That
    // creates resources out of nothing every step, silently, and the count and
    // the queue drift apart (measured: a delay partner grew the system total
    // from 25 to 36 over twelve steps while its queue owed 2 against a count
    // of 1). Nothing in transit is available to trade, so it cannot pay.
    // Receiving is unaffected: _give routes an arrival through the queue
    // properly, so a delay or queue on the trader's far end still works.
    if (n.type === NodeType.DELAY || n.type === NodeType.QUEUE) return 0;
    n.reconcile();
    return conn.colorFilter ? (n.colorMap[conn.colorFilter] || 0) : n.resources;
  }

  // Atomicity: both sides must be able to pay AND receive in full. The
  // exchange is simultaneous, so each side's room is credited with what it
  // pays away (a full pool can still swap like-for-like). A trade that falls
  // through leaves a note of the first side that fell short: what it had
  // (goods to give, or room to take) against what the deal needed.
  _tradeFits(trade, ctx) {
    const snag = this._tradeSnag(trade, ctx);
    if (snag && !this.tradeSnags.has(trade.node.id)) this.tradeSnags.set(trade.node.id, snag);
    if (snag && this.why) this._sayDeal(trade.cin, trade.cout, { ...snag, why: 'deal', short: snag.why, taken: trade.claimed });
    return !snag;
  }

  // Both wires of a deal say the same: it is made whole or not at all. When one of them is not
  // open (`shut`), that one gives its own reason and the other points to it. Kept apart from
  // `why`, since a pool also tries to push along the wire to a trader, and in vain.
  _sayDeal(cin, cout, said, shut = null) {
    for (const c of [cin, cout]) this._deals.set(c.id, c === shut ? said.of : said);
  }

  _tradeSnag({ cin, cout, A, B, x, y }, ctx) {
    const roomIn = (n, pays) => {
      // Mirrors the general intake rule in _acceptable: a trader never holds
      // resources, its connections are trade routes. This list was missing
      // TRADER, so a trader used as another trader's partner accepted the
      // payment and kept it forever, invisibly: its canvas number, chart
      // value and history entry all report the trade count, not what it
      // holds, so the units simply left the economy and a mid-run save
      // carried them into the file as a hidden holding.
      if (n.type === NodeType.SOURCE || n.type === NodeType.REGISTER
        || n.type === NodeType.TRADER) return -Infinity;
      if (n.capacity === Infinity || n.type === NodeType.DRAIN) return Infinity;
      return n.capacity - n.resources - (ctx.reserved.get(n.id) || 0) + pays;
    };
    const hasA = this._tradePayable(A, cin), hasB = this._tradePayable(B, cout);
    if (hasA < x) return { id: A.id, why: 'goods', has: hasA, need: x, color: cin.colorFilter };
    if (hasB < y) return { id: B.id, why: 'goods', has: hasB, need: y, color: cout.colorFilter };
    const roomB = x > 0 ? roomIn(B, y) : Infinity, roomA = y > 0 ? roomIn(A, x) : Infinity;
    if (roomB < x) return { id: B.id, why: 'room', has: roomB, need: x };
    return roomA < y ? { id: A.id, why: 'room', has: roomA, need: y } : null;
  }

  _doTrade({ node, cin, cout, A, B, x, y }, ctx) {
    // Move `amount` from `from` to `to` along `conn` (animation + commit via ctx).
    const pay = (from, to, amount, conn) => {
      if (from.type === NodeType.SOURCE && !from.limited) {
        from.produced += amount;
        this._give(to.id, from.resourceColor || DEFAULT_COLOR, amount, conn.id, ctx, from);
      } else {
        for (const { amount: amt, color } of from.takeResources(amount, conn.colorFilter || null)) {
          this._give(to.id, color, amt, conn.id, ctx, from);
        }
        if (from.type === NodeType.SOURCE) from.produced += amount; // limited source
      }
      this._reserve(to.id, amount, ctx);
    };
    if (x > 0) pay(A, B, x, cin);
    if (y > 0) pay(B, A, y, cout);
    node.trades = (node.trades || 0) + 1;
  }

  // Settle trades claimed on shared payers. Claims linked by a payer form one
  // group; each group runs in an order that moves on by one every step some
  // claim in it could not trade, so a short payer serves its traders in turn.
  _applyTradeClaims(ctx) {
    const claims = ctx.tradeClaims;
    if (!claims.length) return;
    const parent = new Map();
    const find = k => { while (parent.get(k) !== k) k = parent.get(k); return k; };
    const link = (a, b) => { parent.set(find(a), find(b)); };
    for (const t of claims) {
      for (const n of [t.A, t.B]) if (!parent.has(n.id)) parent.set(n.id, n.id);
      link(t.A.id, t.B.id);
    }
    const groups = new Map();
    for (const t of claims) {
      const r = find(t.A.id);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push(t);
    }
    if (!this._fairTurn) this._fairTurn = new Map();
    for (const group of groups.values()) {
      const key = 'trade|' + group.map(t => t.cin.id + '/' + t.cout.id).join(',');
      const turn = this._fairTurn.get(key) || 0;
      let missed = false;
      for (let k = 0; k < group.length; k++) {
        const t = group[(turn + k) % group.length];
        if (this._tradeFits(t, ctx)) this._doTrade(t, ctx);
        else missed = true;
      }
      if (missed) this._fairTurn.set(key, (turn + 1) % group.length);
    }
  }

  _advanceDelays(ctx) {
    const d = this.diagram;
    const { budget, rates: dryRates, shared } = this._delayBudgets(ctx);
    for (const n of d.nodes.values()) {
      if (n.type !== NodeType.DELAY) continue;
      const outs = d.outgoing(n.id).filter(c => c.type === ConnectionType.RESOURCE);
      const still = [], asked = this.why && outs.map(() => ({ need: 0, got: 0, rate: 0, of: 0 }));
      for (const item of (n._queue || [])) {
        item.stepsLeft--;
        if (item.stepsLeft > 0) { still.push(item); continue; }

        if (!outs.length) { still.push({ ...item, stepsLeft: 1 }); continue; }

        // Release the matured amount split across all outputs by their rate
        // (treated as a weight), so a second output isn't starved by the first.
        // Rates from the pre-pass when it ran, so a random rate is drawn once.
        const rates = dryRates.get(item) || outs.map(c => Math.max(0, this._connRate(c)));
        // No positive rate: an even split, as before.
        const weights = rates.some(r => r > 0) ? rates : rates.map(() => 1), split = this._carriedShares(n.id, item.amount, weights, outs);
        const shares = split.shares, taken = outs.map(() => 0);
        let leftover = 0;
        outs.forEach((c, i) => {
          const bk = n.id + '>' + c.targetId;
          let accept = this._acceptable(c.targetId, shares[i], ctx);
          if (budget.has(bk)) { accept = Math.min(accept, budget.get(bk)); budget.set(bk, budget.get(bk) - Math.max(0, accept)); }
          if (accept > 0) {
            this._give(c.targetId, item.color, accept, c.id, ctx);
            this._reserve(c.targetId, accept, ctx);
            n.resources = Math.max(0, n.resources - accept);
            if (n.colorMap[item.color]) n.colorMap[item.color] = Math.max(0, n.colorMap[item.color] - accept);
          }
          taken[i] = Math.max(0, accept);
          leftover += shares[i] - taken[i];
          if (asked) { const a = asked[i]; a.need += shares[i]; a.got += taken[i]; a.of = rates.reduce((x, y) => x + y, 0) || a.of; a.rate = rates[i] || a.rate; a.crowd ||= shared.has(bk); }
        });
        split.settle(taken);
        if (leftover > 0) still.push({ amount: leftover, color: item.color, stepsLeft: 1, held: true });
      }
      n._queue = still;
      if (asked) this._sayDelay(outs, asked, still);
      for (const k of Object.keys(n.colorMap)) if (n.colorMap[k] <= 0) delete n.colorMap[k];
    }
  }

  // What came out of a delay on each wire. Its rates only divide what is due, so an output asks
  // for its share, and without any rate it is an even one. `still`: what is left inside.
  _sayDelay(outs, asked, still) {
    const units = asked.reduce((t, a) => t + a.need, 0);
    outs.forEach((c, i) => {
      const { need, got, rate, of } = asked[i];
      if (!units) this._sayNext(c.id, still.map(it => it.stepsLeft));
      else if (need > 0) this._say(c.id, got >= need ? 'sent' : this._crowded(outs, asked, i) ? 'crowd' : 'room', { need, has: got });
      else if (of && !rate) this._say(c.id, 'rate', { need: 0, rate: 0 });
      else this._say(c.id, 'share', { units, weight: rate, of, by: 'Rate' });
    });
  }

  // Nothing is due: when the next will be, or that there is nothing inside.
  _sayNext(connId, stepsLeft) {
    if (stepsLeft.length) this._say(connId, 'next', { in: Math.min(...stepsLeft) });
    else this._say(connId, 'stock', { has: 0 });
  }

  // Was the room of output i also given to somebody else: another delay, or a second wire to
  // the same target?
  _crowded(outs, asked, i) { return asked[i].crowd || outs.some((o, j) => j !== i && o.targetId === outs[i].targetId && asked[j].got > 0); }

  // When several delays release into one target that cannot take it all, split
  // its room fairly among them (the leftover unit takes turns). Releasing one
  // delay at a time gave the first one stored all of it, step after step.
  // Returns budget: "delayId>targetId" -> units that delay may release there
  // this step (pairs without contention are absent, limited by room alone),
  // rates: matured item -> the output rates evaluated for it here, and shared: the
  // pairs that lost room to another delay.
  _delayBudgets(ctx) {
    const d = this.diagram, budget = new Map(), rates = new Map(), shared = new Set();
    const delays = [...d.nodes.values()].filter(n => n.type === NodeType.DELAY && (n._queue || []).length);
    if (delays.length < 2) return { budget, rates, shared };
    // Dry run of what each delay would release, assuming every share is taken.
    // The split carry is restored afterwards.
    const saved = this._splitCredit ? new Map([...this._splitCredit].map(([k, v]) => [k, v.slice()])) : null;
    const wants = new Map(); // targetId -> Map(delayId -> units)
    for (const n of delays) {
      const outs = d.outgoing(n.id).filter(c => c.type === ConnectionType.RESOURCE);
      if (!outs.length) continue;
      for (const item of n._queue) {
        if (item.stepsLeft > 1) continue;
        const r = outs.map(c => Math.max(0, this._connRate(c)));
        rates.set(item, r);
        const split = this._carriedShares(n.id, item.amount, r.some(x => x > 0) ? r : r.map(() => 1), outs);
        split.settle(split.shares);
        outs.forEach((c, i) => {
          if (split.shares[i] <= 0) return;
          if (!wants.has(c.targetId)) wants.set(c.targetId, new Map());
          const m = wants.get(c.targetId);
          m.set(n.id, (m.get(n.id) || 0) + split.shares[i]);
        });
      }
    }
    this._splitCredit = saved;
    for (const [tgtId, m] of wants) {
      if (m.size < 2) continue;
      const ids = [...m.keys()], want = ids.map(id => m.get(id));
      const room = this._acceptable(tgtId, Infinity, ctx);
      if (room >= want.reduce((a, b) => a + b, 0)) continue;
      const alloc = this._fairAllocate(room, want, 'd>' + tgtId + '|' + ids.join(','));
      ids.forEach((id, i) => {
        budget.set(id + '>' + tgtId, alloc[i]);
        if (alloc[i] < want[i] && alloc.some((a, j) => j !== i && a > 0)) shared.add(id + '>' + tgtId);
      });
    }
    return { budget, rates, shared };
  }

  // Queue: a FIFO with one or more parallel servers. Up to `servers` units are
  // "in service" at once, each taking `processTime` steps; finished units are
  // released to an output with room. One server serializes throughput to
  // 1 unit / processTime (an M/D/1 queue); c servers give c× that (M/D/c),
  // sharing a single waiting line — distinct from a Delay (whole-batch release).
  // Live metrics accrue as units flow: throughput, waiting time, peak length.
  _advanceQueues(ctx) {
    const d = this.diagram;
    for (const n of d.nodes.values()) {
      if (n.type !== NodeType.QUEUE) continue;
      const pt = Math.max(1, Math.round(n.processTime || 1));
      // Each busy server is an object, so the count is capped like other per-unit work.
      const servers = Math.min(EXACT_SAMPLE_LIMIT, Math.max(1, Math.round(n.servers || 1)));
      const outs = d.outgoing(n.id).filter(c => c.type === ConnectionType.RESOURCE);
      n._procs = n._procs || [];

      // Progress each busy server; release a finished unit to an output with
      // room. A finished unit with nowhere to go holds its server (retried next
      // step) rather than vanishing.
      const stillBusy = [], asked = this.why && outs.map(() => ({ got: 0 }));
      let done = 0, held = 0;
      for (const proc of n._procs) {
        if (proc.stepsLeft > 0) proc.stepsLeft--;
        if (proc.stepsLeft > 0) { stillBusy.push(proc); continue; }
        let released = false;
        done++;
        // Outputs take turns: the scan starts after the last one released to.
        if (!this._fairTurn) this._fairTurn = new Map();
        const qKey = 'q' + n.id, start = this._fairTurn.get(qKey) || 0;
        for (let o = 0; o < outs.length; o++) {
          const c = outs[(start + o) % outs.length];
          if (this._acceptable(c.targetId, 1, ctx) >= 1) {
            this._fairTurn.set(qKey, (start + o + 1) % outs.length);
            this._give(c.targetId, proc.color, 1, c.id, ctx);
            this._reserve(c.targetId, 1, ctx);
            n.resources = Math.max(0, n.resources - 1);
            if (n.colorMap[proc.color]) n.colorMap[proc.color] = Math.max(0, n.colorMap[proc.color] - 1);
            n.processed = (n.processed || 0) + 1;
            released = true;
            if (asked) asked[outs.indexOf(c)].got++;
            break;
          }
          if (asked) asked[outs.indexOf(c)].room = this._acceptable(c.targetId, 1, ctx);
        }
        if (!released) { proc.stepsLeft = 0; stillBusy.push(proc); held++; } // output full; hold
      }
      n._procs = stillBusy;

      // Fill idle servers from the head of the line (up to `servers` busy).
      while (n._procs.length < servers) {
        const unit = this._dequeueUnit(n);
        if (!unit) break;
        const wait = Math.max(0, this.step - (unit.enq ?? this.step));
        n.totalWait = (n.totalWait || 0) + wait;
        if (wait > (n.maxWait || 0)) n.maxWait = wait;
        // A process formula draws this unit's own service time (whole steps,
        // at least 1); without one every unit takes processTime.
        const own = n.processFormula ? Math.max(1, Math.round(evalFormula(n.processFormula, d.variables))) : pt;
        n._procs.push({ color: unit.color, stepsLeft: own });
      }

      if (asked) this._sayQueue(outs, asked, done, held, n._procs);

      // Reneging: units that have now waited their patience without reaching a
      // server give up and leave the line (counted as lost, not served).
      if (n.patience > 0 && n._fifo.length) {
        const kept = [];
        for (const it of n._fifo) {
          if ((this.step - (it.enq ?? this.step)) >= n.patience) {
            n.reneged = (n.reneged || 0) + it.amount;
            if (this.ledger) this._tally('used', n.id, it.color, it.amount);
            n.resources = Math.max(0, n.resources - it.amount);
            if (n.colorMap[it.color]) n.colorMap[it.color] = Math.max(0, n.colorMap[it.color] - it.amount);
          } else {
            kept.push(it);
          }
        }
        n._fifo = kept;
      }

      // Track the peak waiting-line length (units still in the FIFO buffer).
      const lineLen = (n._fifo || []).reduce((s, it) => s + it.amount, 0);
      if (lineLen > (n.maxLen || 0)) n.maxLen = lineLen;

      for (const k of Object.keys(n.colorMap)) if (n.colorMap[k] <= 0) delete n.colorMap[k];
    }
  }

  // What came out of a queue on each wire. A finished unit asks the outputs in turn, so one
  // that is held has asked them all. `procs`: who is served next.
  _sayQueue(outs, asked, done, held, procs) {
    outs.forEach((c, i) => {
      const { got, room } = asked[i], why = this._crowded(outs, asked, i) ? 'crowd' : 'room';
      if (!done) this._sayNext(c.id, procs.map(p => p.stepsLeft));
      else if (held) this._say(c.id, why, { need: got + held, has: got || room });
      else if (got) this._say(c.id, 'sent');
      else if (room !== undefined) this._say(c.id, why, { has: room });
      else this._say(c.id, 'turn');
    });
  }

  // Remove one unit from the front of a queue's FIFO buffer (keeps it counted
  // in node.resources until it is actually released). Returns {color, enq} —
  // the unit's colour and the step it joined the line (for waiting-time stats).
  _dequeueUnit(n) {
    while (n._fifo && n._fifo.length) {
      const head = n._fifo[0];
      if (head.amount <= 0) { n._fifo.shift(); continue; }
      head.amount -= 1;
      const out = { color: head.color, enq: head.enq ?? 0 };
      if (head.amount <= 0) n._fifo.shift();
      return out;
    }
    return null;
  }

  // State-connection modifiers: adjust the target's resources in place (no
  // resource flow). Targets pools and converters (accumulators). Modes:
  //   'step'  — each step add a flat `modFactor` (or formula result)
  //   'pulse' — add a flat `modFactor` whenever the source fired this step
  //   'delta' — add `modFactor × (sourceValue − last step's sourceValue)`
  //   'rate'  — each step add `modFactor × sourceValue` (interest / decay)
  //
  // Source values are snapshotted BEFORE any delta is applied, so a network of
  // modifiers (mutual or chained, e.g. A→B→C) is order-independent and reads the
  // step's starting values — matching the engine's atomic, one-step-lag model.
  _applyModifiers(firedSet = new Set(), pulseOnly = false) {
    const d = this.diagram;
    if (!this._prevStateVals) this._prevStateVals = new Map();
    const mods = [];
    for (const conn of d.connections.values()) {
      if (conn.type !== ConnectionType.STATE || !conn.modifier) continue;
      const mode = conn.modMode || 'rate';
      if (pulseOnly && mode !== 'pulse') continue;
      const src = d.nodes.get(conn.sourceId);
      const tgt = d.nodes.get(conn.targetId);
      if (!src) continue;
      // A delta modifier tracks its source every step, applied or not: a step
      // with a factor of 0 (or a target it cannot change) is off, not deferred.
      let change = 0;
      if (mode === 'delta') {
        const v = this._stateValueOf(src); // pre-apply snapshot
        change = v - (this._prevStateVals.has(conn.id) ? this._prevStateVals.get(conn.id) : v);
        this._prevStateVals.set(conn.id, v);
      }
      if (!tgt || !this._canModify(tgt)) continue;
      // The amount/factor may be a live formula over diagram variables
      // (params, custom vars, published state values) instead of a number.
      const factor = conn.modFormula
        ? evalFormula(conn.modFormula, d.variables)
        : Number(conn.modFactor);
      if (!isFinite(factor) || factor === 0) continue;
      let delta;
      if (mode === 'pulse') {
        if (!firedSet.has(src.id)) continue;
        delta = roundUnits(factor);
      } else if (mode === 'step') {
        delta = roundUnits(factor); // flat amount every step
      } else if (mode === 'delta') {
        delta = roundUnits(factor * change);
      } else {
        delta = roundUnits(factor * this._stateValueOf(src)); // pre-apply snapshot
      }
      if (!isFinite(delta) || delta === 0) continue;
      mods.push({ conn, src, tgt, delta });
    }
    for (const { conn, src, tgt, delta } of mods) {
      // Track the APPLIED amount (capacity can clamp an add; an empty target
      // shrinks a take) per connection, for spike attribution.
      let applied = 0;
      if (delta > 0) {
        const room = tgt.capacity === Infinity ? delta : Math.max(0, tgt.capacity - tgt.resources);
        const add = Math.min(delta, room);
        if (add > 0) {
          const color = dominantColor(tgt.colorMap)
            || (src.type === NodeType.SOURCE ? src.resourceColor : null) || DEFAULT_COLOR;
          tgt.addResources(add, color);
          applied = add;
          if (this.ledger) this._tally('made', conn.id, color, add);
        }
      } else {
        const taken = tgt.takeResources(-delta);
        applied = -taken.reduce((s, t) => s + t.amount, 0);
        if (this.ledger) for (const t of taken) this._tally('used', conn.id, t.color, t.amount);
      }
      if (applied !== 0 && this._spanFlows) {
        this._spanFlows.mods[conn.id] = (this._spanFlows.mods[conn.id] || 0) + applied;
      }
    }
  }

  _canModify(tgt) {
    return tgt.type === NodeType.POOL || tgt.type === NodeType.CONVERTER;
  }

  // ── Flow plumbing ─────────────────────────────────────────────────────────

  // How much a target can still accept this step (capacity-aware).
  _acceptable(targetId, want, ctx) {
    const tgt = this.diagram.nodes.get(targetId);
    if (!tgt || want <= 0) return 0;
    // Resources can't flow into a source or a register (registers are driven
    // by state connections / formulas, not by holding resources). A trader
    // never holds resources either — its connections are trade routes that
    // only the trader itself drives when it fires.
    if (tgt.type === NodeType.SOURCE || tgt.type === NodeType.REGISTER
      || tgt.type === NodeType.TRADER) return 0;
    // Drains are sinks (no capacity). Anything else with an unlimited capacity
    // accepts freely; a finite capacity (incl. on a delay) is honoured below.
    if (tgt.capacity === Infinity || tgt.type === NodeType.DRAIN) return want;
    const reserved = ctx.reserved.get(targetId) || 0;
    const room = tgt.capacity - tgt.resources - reserved;
    return Math.max(0, Math.min(want, room));
  }

  _reserve(targetId, amt, ctx) {
    ctx.reserved.set(targetId, (ctx.reserved.get(targetId) || 0) + amt);
  }

  _tally(kind, id, color, amount) {
    const side = this.ledger[kind];
    let row = side.get(id);
    if (!row) side.set(id, row = new Map());
    row.set(color, (row.get(color) || 0) + amount);
  }

  // Transfers can cancel in stock. Keep the committed amounts separately
  // from the snapshots, including the real payer on either leg of a trade.
  static _poolFlow(pools, id, sent, color, received) {
    let row = pools[id];
    if (!Object.hasOwn(pools, id)) {
      row = { sent: 0, received: {} };
      Object.defineProperty(pools, id, { value: row, enumerable: true, writable: true, configurable: true });
    }
    row.sent += sent;
    if (received) row.received[color] = (row.received[color] || 0) + received;
  }

  _give(targetId, color, amount, connId, ctx, payer = null) {
    if (amount <= 0) return;
    const tgt = this.diagram.nodes.get(targetId);
    const transfer = { connId, color, amount };
    ctx.transfers.push(transfer);
    const c = this.diagram.connections.get(connId);
    const src = c && this.diagram.nodes.get(c.sourceId);
    const pools = this._spanFlows.pools;
    if (pools) {
      const from = payer || src;
      if (from?.type === NodeType.POOL) SimEngine._poolFlow(pools, from.id, amount);
      if (tgt?.type === NodeType.POOL) SimEngine._poolFlow(pools, targetId, 0, color, amount);
    }
    if (this.ledger) {
      if (src && (src.type === NodeType.SOURCE || src.type === NodeType.CONVERTER)) this._tally('made', src.id, color, amount);
      if (tgt && (tgt.type === NodeType.DRAIN || tgt.type === NodeType.SOURCE)) this._tally('used', tgt.id, color, amount);
    }
    if (SimEngine.plugins.length) this._hook('onTransfer', transfer);

    if (tgt && tgt.type === NodeType.DELAY) {
      const arr = ctx.delayIn.get(targetId) || [];
      arr.push({ amount, color });
      ctx.delayIn.set(targetId, arr);
    } else {
      const gives = ctx.gives.get(targetId) || {};
      gives[color] = (gives[color] || 0) + amount;
      ctx.gives.set(targetId, gives);
    }
  }

  _applyCtx({ gives, delayIn }) {
    const d = this.diagram;

    for (const [id, colorAmounts] of gives) {
      const n = d.nodes.get(id);
      if (!n || n.type === NodeType.SOURCE) continue;
      if (n.type === NodeType.DRAIN) {
        for (const amt of Object.values(colorAmounts)) n.drained = (n.drained || 0) + amt;
        continue;
      }
      if (n.type === NodeType.POOL) {
        const row = this._pendingReceipts.get(id);
        if (!row) this._pendingReceipts.set(id, colorAmounts);
        else for (const [color, amount] of Object.entries(colorAmounts)) row[color] = (row[color] || 0) + amount;
      }
      for (const [color, amount] of Object.entries(colorAmounts)) {
        // Queues line incoming resources up in arrival order (FIFO buffer),
        // tagged with the step they arrived so waiting time can be measured.
        // With a Max line set, arrivals that find the line full are turned away
        // (balk): they never join and are counted as lost, not held.
        if (n.type === NodeType.QUEUE) {
          n._fifo = n._fifo || [];
          let join = amount;
          if (n.maxLine > 0) {
            const lineLen = n._fifo.reduce((s, it) => s + it.amount, 0);
            join = Math.max(0, Math.min(amount, n.maxLine - lineLen));
            const balk = amount - join;
            if (balk > 0) {
              n.balked = (n.balked || 0) + balk;
              if (this.ledger) this._tally('used', n.id, color, balk);
            }
          }
          if (join > 0) { n.addResources(join, color); n._fifo.push({ amount: join, color, enq: this.step }); }
        } else {
          n.addResources(amount, color);
        }
      }
    }

    for (const [id, items] of delayIn) {
      const n = d.nodes.get(id);
      if (!n) continue;
      for (const { amount, color } of items) {
        n._queue = n._queue || [];
        n._queue.push({ amount, color, stepsLeft: n.delay });
        n.resources += amount;
        n.colorMap[color] = (n.colorMap[color] || 0) + amount;
      }
    }
  }

  // ── Connection helpers ────────────────────────────────────────────────────

  // Why a rule of the player just did not act, from what it read. A roll is not made again.
  _passedOn(rule) {
    if (rule.mode === 'goal') {
      const p = this.playerDecisions.get(rule);
      return p ? { why: 'goal', percent: p.percent, met: p.value >= Number(rule.target) } : { why: 'unset', what: 'goal' };
    }
    if (rule.mode === 'condition' && !rule.condVar) return { why: 'unset', what: 'variable' };
    if (rule.mode === 'condition') return { why: 'cond', name: rule.condVar, value: this.diagram.variables[rule.condVar] ?? 0, op: rule.condOp || '>=', than: Number(rule.condValue) || 0 };
    const every = Math.max(1, Math.round(rule.every || 1));
    return { why: 'due', at: (this.step - 1) % every + 1, every };
  }

  // Does an artificial-player rule fire this step? 'interval' fires every N
  // steps; 'condition' fires while a named variable satisfies the comparison.
  _aiRuleFires(rule) {
    if (rule.mode === 'goal') {
      const goal = this.diagram.nodes.get(rule.goalId);
      const target = Number(rule.target), chance = Number(rule.chance);
      if (!goal || !(target > 0) || !Number.isFinite(target) || !Number.isFinite(chance)) return false;
      const value = this._condValueOf(goal);
      const gap = Math.max(0, Math.min(1, 1 - value / target));
      const percent = Math.max(0, Math.min(100, chance)) * gap;
      // Certain decisions do not consume randomness. Record attempts, not
      // transfers: contention can still block an action.
      // A reordered rule may draw earlier even when both steps end in sync.
      const decision = { step: this.step, value, percent };
      if (this.why && percent > 0 && percent < 100) decision.drawPosition = SimRandom.getState();
      const attempt = percent === 100 || (percent > 0 && SimRandom.random() * 100 < percent);
      decision.attempt = attempt;
      this.playerDecisions.set(rule, decision);
      return attempt;
    }
    if (rule.mode === 'condition') {
      const raw = this.diagram.variables[rule.condVar];
      const value = raw ?? 0, op = rule.condOp || '>=', threshold = Number(rule.condValue) || 0;
      const attempt = this._evalCond(value, op, threshold);
      this.playerDecisions.set(rule, { step: this.step, name: rule.condVar, missing: raw == null, value, op, threshold, attempt });
      return attempt;
    }
    const every = Math.max(1, Math.round(rule.every || 1));
    const attempt = ((this.step - 1) % every) === 0;
    this.playerDecisions.set(rule, { step: this.step, every, attempt });
    return attempt;
  }

  // Use the published reading, never re-evaluate its formula or draw again.
  // The phase stays anchored to step 1, including after a change of period.
  wirePeriod(conn) {
    const raw = this.diagram.variables[conn.intervalVar];
    return Number.isFinite(raw) && raw > 0 ? Math.max(1, Math.round(raw)) : null;
  }

  _connFires(conn, sourceNode) {
    const interval = conn.intervalVar ? this.wirePeriod(conn) ?? Math.round(conn.interval)
      : Math.round(this.valueOf(conn, 'interval'));
    if (interval > 1 && (this.step - 1) % interval !== 0) {
      if (this.why) this._say(conn.id, 'due', { at: (this.step - 1) % interval + 1, every: interval });
      return false;
    }
    const chance = this.valueOf(conn, 'chance');
    if (chance < 100 && SimRandom.random() * 100 >= chance) {
      if (this.why) this._say(conn.id, 'chance', { chance });
      return false;
    }
    if (conn.condEnabled && conn.condRefMode === 'formula') {
      if (evalFormula(conn.condFormula, this.diagram.variables) === 0) {
        this.shutWires.add(conn.id);
        if (this.why) this._say(conn.id, 'cond', { formula: conn.condFormula });
        return false;
      }
    } else if (conn.condEnabled) {
      // Source-value conditions read the tick-start snapshot (variables
      // already lag one step by design). Cascade-fired nodes never get here:
      // their fires are forced, which bypasses _connFires entirely.
      const named = conn.condRefMode === 'variable' && conn.condVariable;
      const val = named
        ? (this.diagram.variables[conn.condVariable] ?? 0)
        : this._condValueOf(sourceNode);
      if (!this._evalCond(val, conn.condOperator, conn.condValue, conn.condValue2)) {
        this.shutWires.add(conn.id);
        if (this.why) this._say(conn.id, 'cond', { name: named || sourceNode?.label || sourceNode?.type, value: val, op: conn.condOperator, than: conn.condValue, than2: conn.condValue2 });
        return false;
      }
    }
    return true;
  }

  // Does a trigger-style state connection propagate this time? Gated by an
  // every-Nth-firing counter, then a % chance. The counter advances on every
  // source firing (even when the chance roll then fails).
  _triggerPasses(conn) {
    const every = Math.max(1, Math.round(conn.triggerEvery || 1));
    if (every > 1) {
      if (!this._trigCounts) this._trigCounts = new Map();
      const n = (this._trigCounts.get(conn.id) || 0) + 1;
      this._trigCounts.set(conn.id, n);
      if (n % every !== 0) return false;
    }
    const chance = conn.triggerChance == null ? 100 : Number(conn.triggerChance);
    if (chance < 100 && SimRandom.random() * 100 >= chance) return false;
    return true;
  }

  _evalCond(val, op, threshold, threshold2 = 0) {
    switch (op) {
      case '>':  return val > threshold;
      case '>=': return val >= threshold;
      case '<':  return val < threshold;
      case '<=': return val <= threshold;
      case '==': return val === threshold;
      case '!=': return val !== threshold;
      case 'between':
        return val >= Math.min(threshold, threshold2) && val <= Math.max(threshold, threshold2);
      default:
        // loadJSON already resets unknown operators, so this is a safety net:
        // fail closed, loudly, instead of silently passing every check.
        console.warn(`Unknown comparison operator: ${op}`);
        return false;
    }
  }

  // At the point the request is made, before target room or sharing.
  // This is also read by the inspector: no mutation, sampling or reservation.
  availableStock(conn) {
    const src = this.diagram.nodes.get(conn.sourceId);
    if (!(src?.type === NodeType.POOL || (src?.type === NodeType.SOURCE && src.limited))
        || this.diagram.nodes.get(conn.targetId)?.type === NodeType.TRADER) return null;
    return conn.colorFilter ? (src.colorMap[conn.colorFilter] || 0) : src.resources;
  }

  // Stable color order makes equivalent holdings give the same seeded draw.
  // Neither this reading nor the request for room consumes randomness.
  drawStock(conn) {
    const src = this.diagram.nodes.get(conn.sourceId);
    if (this.availableStock(conn) == null) return [];
    return Object.keys(src.colorMap).sort()
      .filter(color => (!conn.colorFilter || color === conn.colorFilter) && src.colorMap[color] >= 1)
      .map(color => ({ color, count: Math.floor(src.colorMap[color]) }));
  }

  // Sample only after allocation. Cost depends on distinct colors, not
  // the number of items. A forced color needs no random draw.
  _takeWire(src, amount, filter, conn) {
    if (conn?.rateMode !== RateMode.DRAW) return src.takeResources(amount, filter || null);
    if (amount < 1) return [];
    src.reconcile();
    const choices = this.drawStock(conn);
    const total = choices.reduce((sum, item) => sum + item.count, 0);
    if (!total || !Number.isSafeInteger(total)) return [];
    let ticket = choices.length > 1 ? SimRandom.random() * total : 0;
    let chosen = choices.at(-1);
    for (const item of choices) {
      if (ticket < item.count) { chosen = item; break; }
      ticket -= item.count;
    }
    const taken = src.takeResources(1, chosen.color);
    const draw = { step: this.step, color: chosen.color, count: chosen.count, total };
    (this._spanFlows.draws ||= {})[conn.id] = draw;
    if (this.why) this.why.get(conn.id).draw = draw;
    return taken;
  }

  drawAt(id, index = null) {
    const sample = index == null ? this.history.at(-1) : this.history[index];
    const pending = index == null ? this._spanFlows.draws?.[id] : null;
    const draw = pending ?? sample?.flows?.draws?.[id];
    return draw && draw.step === (index == null ? this.step : sample?.step) ? draw : null;
  }

  _connRate(conn) {
    let r;
    switch (conn.rateMode) {
      case RateMode.OVERFLOW:     return 0;
      case RateMode.DRAW:         return this.availableStock(conn) == null ? 0 : 1;
      case RateMode.AVAILABLE:    r = this.availableStock(conn) ?? 0; break;
      case RateMode.DICE:         r = rollDice(conn.dice); break;
      case RateMode.FORMULA:      r = evalFormula(conn.formula, this.diagram.variables); break;
      case RateMode.DISTRIBUTION: r = sampleDist(conn.distType, conn.distParam1, conn.distParam2); break;
      default:                    r = this.valueOf(conn, 'rate'); r = typeof r === 'number' ? r : parseFloat(r); break;
    }
    // Never propagate a non-finite rate — it would corrupt downstream node state.
    return isFinite(r) ? r : 0;
  }

  // Merge two span-flow records (b on top of a; either may be null).
  static _mergeFlows(a, b) {
    if (!a) return b || { conns: {}, mods: {} };
    if (!b) return a;
    const out = { conns: { ...a.conns }, mods: { ...a.mods } };
    for (const [k, v] of Object.entries(b.conns)) out.conns[k] = (out.conns[k] || 0) + v;
    for (const [k, v] of Object.entries(b.mods)) out.mods[k] = (out.mods[k] || 0) + v;
    // Older checkpoints have no typed history. A partial sum is not a total.
    if (a.pools && b.pools) {
      out.pools = {};
      for (const span of [a, b]) for (const [id, row] of Object.entries(span.pools)) {
        SimEngine._poolFlow(out.pools, id, row.sent);
        for (const [color, amount] of Object.entries(row.received)) SimEngine._poolFlow(out.pools, id, 0, color, amount);
      }
    }
    if (a.due || b.due) {
      out.due = { ...a.due };
      for (const [k, v] of Object.entries(b.due || {})) out.due[k] = (out.due[k] || 0) + v;
    }
    // Last firing, not a sum; the inspector checks its exact step.
    if (a.choices || b.choices) out.choices = { ...a.choices, ...b.choices };
    if (a.draws || b.draws) out.draws = { ...a.draws, ...b.draws };
    if (a.batches || b.batches) out.batches = { ...a.batches, ...b.batches };
    if (a.spills || b.spills) {
      out.spills = { ...a.spills };
      for (const [id, n] of Object.entries(b.spills || {})) out.spills[id] = (out.spills[id] || 0) + n;
    }
    if (a.short || b.short) out.short = { ...a.short, ...b.short };
    return out;
  }

  _record() {
    // Adaptive stride keeps the WHOLE run at bounded memory: instead of
    // silently dropping the oldest entries, long runs are decimated — every
    // other retained snapshot is dropped and the recording rate halves, so
    // the history always spans step 0..now at 300-600 samples.
    if (this.step % this._histStride !== 0) return;
    const snap = {};
    for (const n of this.diagram.nodes.values()) {
      if (n.type === NodeType.SOURCE && !n.limited) continue;
      snap[n.id] = n.chartValue;
    }
    // Each entry carries the flows accumulated over its span, so attribution
    // still adds up exactly when the stride is larger than one step.
    this.history.push({ step: this.step, snap, flows: this._spanFlows });
    this._spanFlows = { conns: {}, mods: {}, pools: {} };
    if (this.history.length >= 600) {
      // Halve the sampling rate, dropping the snapshots that fall off the new
      // grid. Filter by step (not array index): an index-based cut would
      // strand the retained steps at the wrong phase for the doubled stride,
      // skipping the samples right after each doubling and leaving a gap.
      // A dropped entry's flows belong to a span that now ends at the NEXT
      // retained entry, so they merge forward instead of vanishing.
      this._histStride *= 2;
      const kept = [];
      let carry = null;
      for (const h of this.history) {
        if (h.step % this._histStride === 0) {
          if (carry) { h.flows = SimEngine._mergeFlows(carry, h.flows); carry = null; }
          kept.push(h);
        } else {
          carry = SimEngine._mergeFlows(carry, h.flows);
        }
      }
      // Trailing dropped entries: their span is still open — fold into the
      // live accumulator so the next retained entry picks them up.
      if (carry) this._spanFlows = SimEngine._mergeFlows(carry, this._spanFlows);
      this.history = kept;
    }
  }

  // ── Monte Carlo ───────────────────────────────────────────────────────────

  // Run the diagram `runs` times (each on an isolated clone, fresh RNG) for up
  // to `maxSteps` steps, and summarise the distribution of every tracked node's
  // final value plus goal statistics. Does not touch the live diagram.
  // opts: { seed (string — makes the whole batch reproducible),
  //         baseJSON (diagram JSON to simulate instead of the live one — used
  //         by parameter sweeps to vary params without touching the diagram),
  //         perStep(engine, run) (called on each trial's engine right after
  //         reset and again after every step — assertion checking hook),
  //         onTrialEnd(engine, run) (called when a trial finishes),
  //         keepSeries (keep every run's samples, and the runs themselves),
  //         prior (a keepSeries result of the same baseJSON: its runs are kept and only
  //         the rest are played, up to `runs` in all) }
  runMonteCarlo(runs = 100, maxSteps = 200, opts = {}) {
    const job = this._mcTrials(runs, maxSteps, opts);
    let r = job.next();
    while (!r.done) r = job.next();
    return r.value;
  }

  // Same batch without blocking the page; reports progress via opts.onProgress.
  // Runs on the worker pool when one is installed (js/mc-pool.js, browser
  // only) and the batch has no per-step callbacks, which cannot cross into a
  // worker. Otherwise it runs here in time-boxed chunks.
  runMonteCarloAsync(runs = 100, maxSteps = 200, opts = {}) {
    if (SimEngine.mcPool && !opts.perStep && !opts.onTrialEnd && !SimEngine.plugins.length) {
      return SimEngine.mcPool.run(this, runs, maxSteps, opts);
    }
    return this._mcAsyncLocal(runs, maxSteps, opts);
  }

  _mcAsyncLocal(runs, maxSteps, opts) {
    return new Promise((resolve, reject) => {
      const job = this._mcTrials(runs, maxSteps, opts);
      const slice = () => {
        // Cooperative cancellation: bail between chunks if the caller asks to
        // stop (e.g. a Cancel button on a long batch). Resolves to null so the
        // caller can distinguish a cancelled run from a completed one.
        if (opts.shouldCancel && opts.shouldCancel()) {
          // Close the generator so its finally block runs: abandoning it left
          // the shared RNG parked on the last trial's sub-seed.
          job.return();
          resolve(null);
          return;
        }
        const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        let r = job.next();
        while (!r.done && ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) < 14) {
          r = job.next();
        }
        if (r.done) { resolve(r.value); return; }
        // Every yield carries the number of trials finished so far, mid-trial
        // breaths included, so the chunk's last yield is always the current
        // count. Reporting only on a non-partial yield reported almost never:
        // with hundreds of steps per trial, well under 1% of yields end a
        // trial, so a chunk hardly ever stopped on one and the dialog sat at
        // "Running…" and a 0% bar for the whole batch.
        if (opts.onProgress) opts.onProgress(r.value.done, r.value.total);
        setTimeout(tick, 0);
      };
      // Past the first slice nothing else catches an error, and the caller would wait for good.
      const tick = () => { try { slice(); } catch (e) { job.return(); reject(e); } };
      tick();
    });
  }

  // Generator yielding after every step, and again at the end of each trial
  // (the unmarked yields, which carry progress). Shared by the sync and async
  // paths; the worker pool runs the same _mcTrial over slices of trials.
  *_mcTrials(runs, maxSteps, opts = {}) {
    const job = this._mcSetup(runs, maxSteps, opts);
    const trials = this._mcPrior(job, opts);
    for (let r = trials.length; r < job.runs; r++) {
      trials.push(yield* this._mcTrial(job, r, opts));
      yield { done: r + 1, total: job.runs };
    }
    return this._mcSummary(job, trials);
  }

  // The runs a batch can take over from opts.prior. Run r is the same whichever batch plays
  // it, so 100 and then 100 more are the 200. None when the larger batch records other
  // steps (the budget in _mcSetup): those runs have to be played again.
  _mcPrior(job, { prior }) {
    return prior && prior.trials && prior.runs <= job.runs && prior.seed === job.seed && prior.maxSteps === job.maxSteps
      && String((prior.nodes[0] && prior.nodes[0].bands || { steps: [] }).steps) === String(job.bandSteps) ? prior.trials.slice() : [];
  }

  // Everything a trial needs, as plain data so it can be posted to a worker.
  _mcSetup(runs, maxSteps, opts = {}) {
    const base = opts.baseJSON || this.diagram.toJSON();
    // Tracked-node list comes from the base JSON (it may differ from the live
    // diagram when a sweep passes its own baseJSON).
    const proto = Diagram.analysisCopy(base);
    // No seed of its own: the diagram's saved seed, so a saved seed makes
    // batches repeat as it does single runs. Run r still gets `${seed}#r`.
    if (opts.seed == null || opts.seed === '') opts = { ...opts, seed: base.seed };
    const seeded = opts.seed != null && opts.seed !== '';
    runs = Math.max(1, Math.round(runs));
    maxSteps = Math.max(1, Math.round(maxSteps));
    const tracked = [...proto.nodes.values()]
      .filter(n => n.type !== NodeType.SOURCE || n.limited)
      .map(n => ({ id: n.id, label: n.label, type: n.type }));
    // Steps at which every trial records each tracked value, for the spread
    // over time (bands). Up to 61 evenly spaced points; fewer when runs x
    // nodes x points would pass the budget, and none below 11 points.
    // ponytail: a fixed value budget, raise it if big batches lose their bands.
    const pts = Math.min(maxSteps + 1, 61,
      Math.floor((opts.bandBudget || 3e6) / (runs * Math.max(1, tracked.length))));
    const bandSteps = pts >= Math.min(11, maxSteps + 1)
      ? Array.from({ length: pts }, (_, i) => Math.round(i * maxSteps / (pts - 1))) : [];
    // Nodes with an end condition: the batch reports which one ended each run.
    const goals = [...proto.nodes.values()].filter(n => n.endEnabled).map(n => ({ id: n.id, label: n.label || n.type }));
    const marks = [...proto.nodes.values()].filter(n => n.markEnabled).map(n => ({ id: n.id, label: n.label || n.type, op: n.markOperator, value: n.markValue }));
    return { runs, maxSteps, base, seed: seeded ? String(opts.seed) : null, tracked, bandSteps, goals, marks, keepSeries: !!opts.keepSeries };
  }

  // Trial r of the batch, on its own clone and engine. Returns the tracked
  // nodes' final values and the step the run ended at (null if it did not).
  *_mcTrial(job, r, opts = {}) {
    const dg = Diagram.analysisCopy(job.base);
    // Per-trial sub-seed on the clone: same batch seed → identical batch,
    // while each trial gets an independent stream. Set it on the diagram so
    // reset() (the single RNG authority) applies it; '' overrides any live
    // run seed carried in the clone, keeping an unseeded batch random. Each
    // trial engine owns its stream (see _withRng), so trials never touch the
    // live run's or each other's, however they interleave.
    dg.seed = job.seed != null ? `${job.seed}#${r}` : '';
    const eng = new SimEngine(dg);
    eng.reset();
    // A goal that already holds before the first step ends the run at step 0.
    eng._checkEnd();
    if (opts.perStep) opts.perStep(eng, r);
    const bs = job.bandSteps || [];
    const series = bs.length ? job.tracked.map(() => []) : null;
    let bi = 0;
    const record = () => {
      job.tracked.forEach((t, i) => { const n = dg.nodes.get(t.id); series[i].push(n ? n.chartValue : 0); });
      bi++;
    };
    if (series && bs[0] === 0) record();
    let s = 0;
    while (s < job.maxSteps && !eng.ended) {
      eng.doStep(); s++;
      if (series && bs[bi] === s) record();
      if (opts.perStep) opts.perStep(eng, r);
      // Breathe inside the trial too. One trial of a large model can take
      // most of a second by itself, and yielding only between whole trials
      // put that entirely outside the async driver's 14 ms time box: the UI
      // froze in second-long blocks and Cancel went unanswered until the
      // trial finished. Marked partial so it does not report progress.
      yield { done: r, total: job.runs, partial: true };
    }
    // Ended between two sampled steps: record the end value at the next one,
    // so the band holds the true final value rather than the last sample.
    if (series && bi < bs.length) record();
    if (opts.onTrialEnd) opts.onTrialEnd(eng, r);
    return {
      vals: job.tracked.map(t => { const n = dg.nodes.get(t.id); return n ? n.chartValue : 0; }),
      // Whether the run drew anything random. Unseeded, or with a plugin, there is no telling.
      drew: job.seed == null || SimEngine.plugins.length > 0 || eng._rng !== eng._rngStart,
      end: eng.ended ? eng.ended.step : null,
      endNode: eng.ended ? (eng.ended.tied ? 'tie' : eng.ended.nodeId) : null,
      // Per milestone: first step (null: never), share of the run's steps, longest stretch.
      marks: (job.marks || []).map(k => { const m = eng.marks.get(k.id); return [m.first, eng.step ? m.held / eng.step : 0, m.longest]; }),
      series,
      // Net per step per resource colour: [colour, type name, net, origin] (an array,
      // not an object keyed by colour, since colours come from the diagram).
      net: faucetSinkReport(dg, eng.ledger, eng.step).map(g => [g.color, g.name, g.netPerStep, g.origin]),
    };
  }

  // The batch result from every trial's outcome, in trial order.
  _mcSummary(job, trials) {
    const ends = trials.filter(t => t.end != null).map(t => t.end).sort((a, b) => a - b);
    // Step by which a share p of ALL runs reached the goal; null when fewer
    // did within the batch's steps. Counting the runs that never got there
    // keeps a rare goal from looking quick.
    const by = p => { const k = Math.ceil(p * job.runs) - 1; return k < ends.length ? ends[Math.max(0, k)] : null; };
    // The step at rank k of all runs: step 0 below the first, null for a run
    // that never got there.
    const atRank = k => (k < 1 ? 0 : k <= ends.length ? ends[k - 1] : null);
    const ci = p => { const r = quantileRanks(job.runs, p); return [atRank(r.lo), atRank(r.hi)]; };
    return {
      ...(job.keepSeries ? { trials } : {}),
      runs: job.runs, maxSteps: job.maxSteps, seed: job.seed, drew: trials.some(t => t.drew),
      nodes: job.tracked.map((t, i) => {
        const samples = trials.map(x => x.vals[i]);
        // Raw final values, one per run — lets the UI draw distributions.
        const out = { id: t.id, label: t.label, type: t.type, ...this._stats(samples), samples };
        if (job.bandSteps && job.bandSteps.length && trials.every(x => x.series)) {
          const series = trials.map(x => x.series[i]);
          out.bands = SimEngine.seriesBands(job.bandSteps, series);
          // Retain only the existing, budgeted samples for interactive batches.
          if (job.keepSeries) out.series = series;
        }
        return out;
      }),
      endedRate: ends.length / job.runs,
      endStep: ends.length ? this._stats(ends) : null,
      endBy: ends.length ? { p50: by(0.5), p90: by(0.9), p99: by(0.99),
        ci: { p50: ci(0.5), p90: ci(0.9), p99: ci(0.99) } } : null,
      endSteps: ends,
      // Each goal's share of runs and median end step among the runs it ended.
      goals: (job.goals || []).map(g => {
        const own = trials.filter(t => t.endNode === g.id).map(t => t.end);
        return { ...g, rate: own.length / job.runs, p50: own.length ? this._stats(own).p50 : null };
      }),
      // Runs where several goals were met on the same step.
      tieRate: trials.filter(t => t.endNode === 'tie').length / job.runs,
      // Milestones: the share of runs that got there, the step by which half of ALL
      // runs had (null: fewer than half did), the mean share of a run's steps it
      // held, and the longest stretch in the median and the 90th percentile run.
      marks: (job.marks || []).map((k, i) => {
        const got = trials.map(t => t.marks[i][0]).filter(v => v !== null).sort((a, b) => a - b), half = Math.ceil(job.runs / 2);
        const longest = this._stats(trials.map(t => t.marks[i][2]));
        return { ...k, rate: got.length / job.runs, by50: got[half - 1] ?? null,
          held: trials.reduce((s, t) => s + t.marks[i][1], 0) / job.runs, longest50: longest.p50, longest90: longest.p90,
          runs: trials.map(t => t.marks[i]) };   // [first, held, longest] per run, for pairing
      }),
      // Which goal ended each run (null: none, 'tie'), in run order for pairing.
      endNodes: trials.map(t => t.endNode),
      // The step each run reached a goal (null: never), in run order for pairing.
      endAt: trials.map(t => t.end),
      flows: this._mcFlows(trials),
    };
  }

  // Each resource's net per step (faucets minus sinks) across runs, with a
  // 95% interval and sign 1 / -1 when clearly inflating / deflating. A run
  // where a resource never moved counts as 0. Busiest first.
  _mcFlows(trials) {
    const names = new Map();
    for (const t of trials) for (const [color, name, , origin] of t.net || []) if (!names.has(color)) names.set(color, { name, origin });
    const out = [...names].map(([color, { name, origin }]) => {
      const samples = trials.map(t => { const e = (t.net || []).find(x => x[0] === color); return e ? e[2] : 0; });
      const { mean, lo, hi } = meanInterval(samples, 1.959964, false);
      const sign = samples.length < 2 ? 0 : lo > 0 ? 1 : hi < 0 ? -1 : 0;
      return { color, name, origin, mean, lo, hi, sign, samples };
    });
    return out.sort((a, b) => Math.abs(b.mean) - Math.abs(a.mean));
  }

  // Rows stay in trial order, so the same indices work across nodes and steps.
  static seriesColumn(series, k) {
    return series.map(row => row[Math.min(k, row.length - 1)]);
  }

  // Which trials are at a step, from the step each one ended (endAt, in trial order,
  // null: it ran to the end): `here` got that far, `ending` are those of them whose
  // last step it is, `over` had ended before. A series cannot tell: a trial's last
  // value is also recorded at the first sample after its end.
  static runsAt(endAt, step) {
    const here = [], ending = [], over = [];
    endAt.forEach((end, i) => {
      if (end != null && end < step) { over.push(i); return; }
      here.push(i);
      if (end === step) ending.push(i);
    });
    return { here, ending, over };
  }

  // The trials inside every mark, in trial order. A mark is a range of one node's
  // values at one moment: `values` by trial, the `ids` it was made over, and its
  // bounds, both included (-Infinity or Infinity leaves an end open).
  static runsIn(marks, runs) {
    const pools = marks.map(m => new Set(m.ids));
    return Array.from({ length: runs }, (_, i) => i)
      .filter(i => marks.every((m, j) => pools[j].has(i) && m.values[i] >= m.lo && m.values[i] <= m.hi));
  }

  // Those trials as rows, header first: one per trial and sampled step, or just the
  // last step when the batch kept no samples. A step after a trial's end repeats its
  // final value, so the row says whether the value was observed there or held.
  static trialRows(res, ids) {
    const steps = res.nodes[0].series ? res.nodes[0].bands.steps : null;
    const rows = [['run', 'last step', 'ended by', 'step', 'value is', ...res.nodes.map(n => n.label || n.type)]];
    for (const i of ids) {
      const last = res.endAt[i] ?? res.maxSteps, by = res.endNodes[i];
      const ended = by === 'tie' ? 'tie' : by ? res.goals.find(g => g.id === by)?.label ?? '' : '';
      (steps || [last]).forEach((step, k) => rows.push([i + 1, last, ended, step, step <= last ? 'observed' : 'held',
        ...res.nodes.map(n => (steps ? n.series[i][Math.min(k, n.series[i].length - 1)] : n.samples[i]))]));
    }
    return rows;
  }

  // One node's mean with its 95% interval (lo, hi), and p10, p25, p50, p75 and p90
  // across trials at each sampled step. A
  // trial that ended early holds its last value, as the CLI's --bands does. Given
  // endAt for the same trials, only those that got to a step count there: n says how
  // many, and a step nobody reached is null, a gap.
  static seriesBands(steps, series, endAt = null) {
    const b = { steps, mean: [], lo: [], hi: [], p10: [], p25: [], p50: [], p75: [], p90: [], n: [] };
    steps.forEach((step, k) => {
      const col = SimEngine.seriesColumn(series, k);
      const v = (endAt ? SimEngine.runsAt(endAt, step).here.map(i => col[i]) : col).sort((x, y) => x - y);
      b.n.push(v.length);
      if (!v.length) { for (const q in b) if (q !== 'steps' && q !== 'n') b[q].push(null); return; }
      const { mean, lo, hi } = meanInterval(v, 1.959964);
      // Runs that all agree leave no interval to draw (meanReadout), least of all at step 0.
      const agree = v[0] === v[v.length - 1];
      b.mean.push(mean); b.lo.push(agree ? mean : lo); b.hi.push(agree ? mean : hi);
      for (const p of [10, 25, 50, 75, 90]) b['p' + p].push(quantile(v, p / 100));
    });
    return b;
  }

  // Bucket samples into `bins` counts between min and max (for histograms).
  // Optionally group trial indices in the same pass so bin edges never drift.
  static histogram(samples, bins = 12, groupTrials = false) {
    if (!samples || !samples.length) return { counts: [], lo: 0, hi: 0 };
    let lo = Infinity, hi = -Infinity;
    for (const v of samples) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const counts = new Array(bins).fill(0);
    const groups = groupTrials ? Array.from({ length: bins }, () => []) : null;
    const scale = Number.isFinite(hi - lo) ? 1 : 2;
    for (let i = 0; i < samples.length; i++) {
      const fraction = hi === lo ? 0 : (samples[i] / scale - lo / scale) / (hi / scale - lo / scale);
      const b = Math.min(bins - 1, Math.floor(fraction * bins));
      if (groups) groups[b].push(i);
      counts[b]++;
    }
    return groups ? { counts, lo, hi, groups } : { counts, lo, hi };
  }

  _stats(arr) {
    if (!arr || !arr.length) return { mean: 0, sd: 0, lo: 0, hi: 0, min: 0, max: 0, p1: 0, p5: 0, p10: 0, p50: 0, p90: 0, p95: 0, p99: 0, n: 0, apart: 0 };
    const s = [...arr].sort((a, b) => a - b);
    const pct = p => quantile(s, p), p50 = pct(0.5);
    // Full precision: rounding here showed a 0.4% rate as 0. Displays round.
    const { mean, sd, lo, hi } = meanInterval(arr, 1.959964);
    return {
      mean, sd, lo, hi,
      min: s[0], max: s[s.length - 1],
      p1: pct(0.01), p5: pct(0.05), p10: pct(0.10), p50, p90: pct(0.90), p95: pct(0.95), p99: pct(0.99),
      n: s.length, apart: s.filter(v => v !== p50).length,   // runs that differ from the median one
    };
  }
}

// What a wire did in a step, as short readouts, from SimEngine.why. The first one is the
// headline, the rest say what it ran into. Empty when nothing was recorded.
function flowReadout(w, diagram) {
  if (!w) return [];
  const label = id => { const n = diagram.nodes.get(id); return n ? n.label || n.type : 'Node'; };
  const part = (has, of) => (of === undefined ? fmtStat(has) : `${fmtStat(has)}/${fmtStat(of)}`);
  const test = () => (w.formula !== undefined ? w.formula
    : `${w.name} ${fmtStat(w.value)}, needs ${w.op === 'between' ? `between ${fmtStat(Math.min(w.than, w.than2))} and ${fmtStat(Math.max(w.than, w.than2))}` : `${w.op} ${fmtStat(w.than)}`}`);
  // The side of a deal that fell short, in the words of the canvas.
  const side = s => {
    if (s.short === 'room') return s.has === -Infinity ? 'no input' : s.has <= 0 ? 'full' : `room ${part(s.has, s.need)}`;
    const n = diagram.nodes.get(s.id);
    if (n && ![NodeType.POOL, NodeType.SOURCE, NodeType.GATE, NodeType.CONVERTER].includes(n.type)) return 'no output';   // what it shows is not for sale
    return `${s.color ? `${diagram.resourceTypeName(s.color) || 'filtered color'} ` : ''}${part(s.has, s.need)}`;
  };
  const rule = r => ({
    due: () => `not due ${r.at}/${r.every}`,
    cond: () => `${r.name} ${fmtStat(r.value)}, needs ${r.op} ${fmtStat(r.than)}`,
    unset: () => `${r.what} not set`,
    goal: () => (r.met ? 'goal reached' : `chance missed ${fmtStat(r.percent)}%`),
  }[r.why]());
  const limit = {
    due: () => [`Not due ${w.at}/${w.every}`],
    chance: () => [`Chance missed ${fmtStat(w.chance)}%`],
    cond: () => ['Condition off', test()],
    off: () => [`${label(w.node)} is off`, test()],
    overflow: () => [w.issue || 'No overflow'],
    unavailable: () => ['Needs a pool or limited source'],
    empty: () => [w.color ? `No ${diagram.resourceTypeName(w.color) || 'matching stock'}` : 'No stock'],
    rate: () => [`Rate ${fmtStat(w.rate)}${w.rate > 0 ? ', rounded to 0' : ''}`],
    stock: () => [`${w.color ? diagram.resourceTypeName(w.color) || 'Filtered color' : 'Stock'} ${part(w.has, w.need)}`, ...(w.taken ? ['taken earlier this step'] : [])],
    room: () => [`Room ${part(w.has, w.of ?? w.need)}`],
    split: () => [`Shared stock ${part(w.has, w.need)}`],
    crowd: () => [`Shared room ${part(w.has, w.need)}`],
    all: () => ['All or nothing', w.share
      ? `${label(w.node)} · rejected share ${part(w.short, w.of)}`
      : `${label(w.node)} ${part(w.short, w.of)}`],
    starting: () => ['Fires at the start only'],
    click: () => ['Waits for a click'],
    trigger: () => ['Waits for a trigger'],
    beat: () => [`${label(w.node)} not due ${w.at}/${w.every}`],
    phase: () => [`${label(w.node)} starts at step ${w.step}`],
    input: () => (w.recipe ? ['Input short', ...w.parts.map(p => `${diagram.resourceTypeName(p.color) || diagram.resourceOrigin(p.color)} ${part(p.has, p.need)}`)] : [`Input ${part(w.parts[0].has, w.parts[0].need)}`]),
    weight: () => [`Weight ${fmtStat(w.weight)}${w.weight > 0 ? ', rounded to 0' : ''}`],
    drawn: () => [`Drawn 0/${fmtStat(w.units)}`, `Weight ${part(w.weight, w.of)}`],
    share: () => [`Share 0/${fmtStat(w.units)}`, ...(w.of ? [`${w.by || 'Weight'} ${part(w.weight, w.of)}`] : [])],
    next: () => ['Not due', `next in ${w.in} step${w.in === 1 ? '' : 's'}`],
    turn: () => ['Not its turn'],
    unpaired: () => ['No wire to pair with'],
    batch: () => ['Batch held', `${label(w.target)} · room ${part(w.room, w.required)}`],
    self: () => ['Same node on both sides'],
    other: () => ['Other side', ...flowReadout(w.of, diagram)],
    deal: () => ['No deal', `${label(w.id)} ${side(w)}`, ...(w.taken ? ['taken earlier this step'] : [])],
    player: () => ['Player waits', ...w.rules.map(rule)],
    first: () => ['Others first'],
    tickets: () => ['No tickets left'],
    never: () => ['Sends nothing'],
    untraced: () => [`Not traced for a ${w.kind}`],
    capped: () => [],  // the batch limit below is the whole reason
    sent: () => [],
  }[w.why]();
  if (w.draw) limit.push(`Drew ${diagram.resourceTypeName(w.draw.color) || w.draw.color} · ${part(w.draw.count, w.draw.total)} before draw`);
  if (w.spilled) limit.push(`Spilled ${fmtStat(w.spilled)} → ${label(w.drain)}`);
  if (w.batchLimit) limit.push(`Batch limit ${fmtStat(w.batchLimit)}/step`);
  const gate = w.gate ? [`${label(w.gate)} had ${fmtStat(w.had)}`, ...(w.full ? ['Full now'] : [])] : [];
  return w.sent > 0 ? [`Sent ${part(w.sent, w.need)}`, ...limit, ...gate] : [...limit, ...gate];
}

// One trial of a batch, run again on its own: trial `i` of the batch `res` that ran the
// model `base`. Any step is reached by playing up to it, never by reading between recorded
// ones, so an event that lasts a single step is always there.
class TrialReplay {
  constructor(base, res, i) {
    this.res = res;
    this.index = i;
    this.last = res.endAt[i] ?? res.maxSteps;
    this.diagram = Diagram.analysisCopy(base);
    this.diagram.seed = `${res.seed}#${i}`;   // as _mcTrial does
    this.engine = new SimEngine(this.diagram);
    // On from the start, so the check also covers a run that is being recorded.
    this.engine.why = new Map();
    this._saved = [];
    this._restart();
  }

  _restart() {
    this.engine.reset();
    this.engine._checkEnd();
  }

  // Play to the end once, checking every value the batch kept. Yields after each step,
  // so a page can breathe. Returns null when all of it matches, else the first step
  // that does not. Leaves saved states behind so that going back is quick.
  *play() {
    const eng = this.engine, { res, index: i } = this, steps = res.nodes[0]?.series ? res.nodes[0].bands.steps : [];
    const differs = of => res.nodes.some(n => !Object.is(this.diagram.nodes.get(n.id)?.chartValue ?? 0, of(n)));
    const sampled = () => { const k = steps.indexOf(eng.step); return k >= 0 && differs(n => n.series[i][k]); };
    const gap = Math.ceil(res.maxSteps / Math.max(8, Math.min(32, Math.floor(20000 / this.diagram.nodes.size))));
    this._saved = [];
    this._restart();
    let bad = sampled() ? 0 : null;
    while (eng.step < this.last && !eng.ended) {
      eng.doStep();
      if (bad === null && sampled()) bad = eng.step;
      if (eng.step % gap === 0 && eng.step < this.last) this._saved.push(this._capture());
      yield eng.step;
    }
    const by = eng.ended ? (eng.ended.tied ? 'tie' : eng.ended.nodeId) : null;
    if (bad === null && ((eng.ended?.step ?? null) !== res.endAt[i] || by !== res.endNodes[i] || differs(n => n.samples[i]))) bad = eng.step;
    this.last = eng.step;
    this._history = eng.history;
    this._stride = eng._histStride;
    return bad;
  }

  // The history is most of a state, so it is kept once, from the end of the run, and a
  // restored state gets the part up to its step.
  _capture() {
    const eng = this.engine, history = eng.history;
    eng.history = [];
    try { return eng.captureState(); } finally { eng.history = history; }
  }

  _restore(state) {
    this.engine.restoreState(state);
    this.engine.history = this._history.filter(h => h.step <= state.step);
    this.engine._histStride = this._stride;
  }

  // Go to a step and return what moved in it, as onStep reports it.
  seek(step) {
    const eng = this.engine;
    step = Math.max(0, Math.min(this.last, Math.round(step)));
    // From before the step, not at it, so the step itself is played and seen.
    const from = this._saved.filter(s => s.step < step).pop();
    if (from && (step <= eng.step || from.step > eng.step)) this._restore(from);
    else if (step <= eng.step) this._restart();
    let moved = [];
    while (eng.step < step) {
      if (eng.step === step - 1) eng.onStep = (_, fired, transfers) => { moved = transfers; };
      eng.doStep();
    }
    eng.onStep = null;
    return moved;
  }
}

// The node that moves things along a wire: a trader on it, a target that pulls, or the source.
function moverOf(diagram, conn) {
  const src = diagram.nodes.get(conn.sourceId), tgt = diagram.nodes.get(conn.targetId), trader = [tgt, src].find(n => n?.type === NodeType.TRADER);
  return trader || (tgt?.flowMode === 'pull' && (src?.type === NodeType.POOL || src?.type === NodeType.SOURCE) ? tgt : src);
}

// ── Turning one knob ────────────────────────────────────────────────────────
// Try another value for one setting of one wire or node: the same model and seed from a
// reset, with and without the change, step by step.

// What can be turned on a wire or node: its value now and a range to turn it in.
function knobsOf(diagram, id) {
  const knob = (key, label, value, max, min = 0) => ({ id, key, label, value, min, max: Math.max(value, max) });
  const wide = (v, least) => Math.max(least, 2 * v), whole = v => Math.floor(wide(v, 20));
  const n = diagram.nodes.get(id), c = diagram.connections.get(id);
  if (n) {
    const start = n._initialResources, holds = [NodeType.POOL, NodeType.SOURCE, NodeType.CONVERTER, NodeType.GATE, NodeType.DELAY, NodeType.QUEUE], out = [];
    if (holds.includes(n.type) && isFinite(start)) out.push(knob('start', 'Start', start, Math.floor(Math.min(wide(start, 20), n.capacity))));
    if ([NodeType.POOL, NodeType.CONVERTER].includes(n.type) && isFinite(n.capacity)) out.push(knob('capacity', 'Capacity', n.capacity, whole(n.capacity)));
    if (n.type === NodeType.DELAY) out.push(knob('delay', 'Delay steps', n.delay, whole(n.delay), 1));
    if (n.type === NodeType.CONVERTER && !n.inputRecipe?.length) out.push(knob('inputAmount', 'Consumes', n.inputAmount, whole(n.inputAmount), 1));
    if (n.type === NodeType.CONVERTER && n.batchLimit) out.push(knob('batchLimit', 'Batches / step', n.batchLimit, Math.min(10000, whole(n.batchLimit)), 1));
    if (n.type === NodeType.QUEUE) {
      if (!n.processFormula) out.push(knob('processTime', 'Process time', n.processTime, whole(n.processTime), 1));
      out.push(knob('servers', 'Servers', n.servers, whole(n.servers), 1));
      out.push(knob('maxLine', 'Max line', n.maxLine, whole(n.maxLine)));
      out.push(knob('patience', 'Patience', n.patience, whole(n.patience)));
    }
    return out;
  }
  if (!c || c.type !== ConnectionType.RESOURCE || c.rateMode === RateMode.OVERFLOW) return [];
  const from = diagram.nodes.get(c.sourceId)?.type, to = diagram.nodes.get(c.targetId)?.type, out = [];
  if (from === NodeType.GATE) return c.weightFormula ? [] : [knob('weight', 'Weight', Number(c.weight) || 0, wide(Number(c.weight) || 0, 10))];
  if (from === NodeType.QUEUE) return [];   // it hands on one finished unit at a time
  if (c.rateMode === RateMode.FIXED) out.push(knob('rate', 'Rate', Number(c.rate) || 0, wide(Number(c.rate) || 0, 10)));
  // A click or a trigger never asks for the chance, so there it would turn nothing.
  const asked = ![ActivationMode.INTERACTIVE, ActivationMode.PASSIVE].includes(moverOf(diagram, c)?.activation);
  if (asked && ([NodeType.POOL, NodeType.SOURCE, NodeType.TRADER].includes(from) || to === NodeType.TRADER)) {
    out.push(knob('chance', 'Chance %', Number(c.chance), 100));
    if (!c.intervalVar) out.push(knob('interval', 'Interval', c.interval, whole(c.interval), 1));
  }
  return out;
}

// About twenty values across a knob's range, its own among them: what to play to see the
// whole range at once.
function knobValues({ key, value, min = 0, max }) {
  const step = knobStep({ key, value, max }), whole = Number.isInteger(step);
  const values = Array.from({ length: 20 }, (_, i) => whole ? i * step : Number((i * step).toPrecision(4))).filter(v => v > min && v < max);
  return [...new Set([min, ...values, value, max])].sort((a, b) => a - b);
}

// Nodes count in whole units, a wire's settings can be fractions.
// Only these wire settings can be fractional. Interval uses whole steps, including during Blend.
const WIRE_KNOBS = ['rate', 'chance', 'weight'];
function wireKnobValue(key, value) {
  if (key === 'interval') return Math.max(1, Math.round(value));
  return Math.max(0, key === 'chance' ? Math.min(100, value) : value);
}
function wholeKnob({ key, value, max }) { return !WIRE_KNOBS.includes(key) || (Number.isInteger(value) && Number.isInteger(max)); }
function knobStep(knob) { return wholeKnob(knob) ? Math.max(1, Math.ceil(knob.max / 20)) : knob.max / 20; }

// Up to nine values evenly over a knob's range and its own: what to play to see if it does anything.
function knobSamples({ key, value, min = 0, max }) {
  const whole = wholeKnob({ key, value, max }), n = whole ? Math.min(9, 1 + Math.floor(max - min)) : max > min ? 9 : 1;
  const even = Array.from({ length: n }, (_, i) => min + (max - min) * i / Math.max(1, n - 1)).map(v => (whole ? Math.min(max, Math.round(v)) : Number(v.toPrecision(12))));
  return [...new Set([...even, value])].sort((a, b) => a - b);
}

// Five values with `at` among them, a step of the range apart. At an end they go on the other way.
function knobNear(knob, at = knob.value) {
  const { key, min = 0, max } = knob, step = knobStep(knob), units = !WIRE_KNOBS.includes(key), top = key === 'chance' ? 100 : key === 'start' ? Math.max(max, at) : Infinity, near = [at];
  const add = v => { v = units ? Math.round(v) : Number(v.toPrecision(12)); if (!near.includes(v) && v >= min && v <= top) near.push(v); };
  for (let i = 1; i < 5; i++) { add(at - i * step); add(at + i * step); }
  return near.slice(0, 5).sort((a, b) => a - b);
}

// An unrecorded counter is not a zero or a fallback to stock.
function traceSeries(run, id, measure) {
  return measure ? run?.losses?.get(id)?.[measure] : run?.values.get(id);
}

// Do two runs read the same on this node at every step?
function samePath(a, b, id, measure) {
  const x = traceSeries(a,id,measure), y = traceSeries(b,id,measure);
  return a === b || (a.last === b.last && x.every((v, i) => readsSame(v, y[i])));
}

// Two readings that are one but for float noise. Whole numbers have none, and nothing finite is close to infinity.
function sameReading(a, b) { return Number.isSafeInteger(a) && Number.isSafeInteger(b) ? a === b : isFinite(a - b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)); }
// Also for what is no finite number: that is the same as itself.
function readsSame(a, b) { return Object.is(a, b) || sameReading(a, b); }

// Where run `b` reads differently from `a` on one node: for every step both have, 1 more, -1 less, 0 the
// same, 2 different but neither. `first` and `last` are the first and last such step. Null: nowhere.
function runGap(a, b, id) {
  const x = a.values.get(id), y = b.values.get(id), signs = [];
  for (let s = 0; s <= Math.min(a.last, b.last); s++) signs.push(readsSame(x[s], y[s]) ? 0 : y[s] > x[s] ? 1 : y[s] < x[s] ? -1 : 2);
  const first = signs.findIndex(Boolean);
  return first < 0 ? null : { signs, first, last: signs.findLastIndex(Boolean) };
}

// Which played settings read closest to `at`, seen from one node at one step. `lines` maps a
// setting to its trace; a run that ended earlier reads nothing there. All that tie are given,
// the one closest to `near` first.
function settingsAt(lines, id, step, at, near, measure) {
  const reads = [...lines].map(([v, t]) => [v, step <= t.last ? traceSeries(t,id,measure)[step] : NaN]).filter(([, r]) => isFinite(r));
  if (!reads.length) return null;
  const best = reads.reduce((a, b) => Math.abs(b[1] - at) < Math.abs(a[1] - at) ? b : a)[1];
  return { reads: best, values: reads.filter(([, r]) => sameReading(r, best)).map(([v]) => v).sort((a, b) => Math.abs(a - near) - Math.abs(b - near) || a - b) };
}

// Set it, on a copy to try or on the diagram to keep.
function turnKnob(diagram, { id, key }, value) {
  value = Math.max(0, Number(value) || 0);
  if (diagram.connections.has(id)) { diagram.connections.get(id)[key] = wireKnobValue(key, value); return; }
  // Its own value turns nothing: one from a file can be a fraction, and is not rounded for being looked at.
  if (value === diagram.nodes.get(id)[key === 'start' ? '_initialResources' : key]) return;
  if (key !== 'start') { diagram.nodes.get(id)[key] = Math.max(['capacity', 'maxLine', 'patience'].includes(key) ? 0 : 1, Math.round(value)); return; }
  // Whole units, in the mix it starts with. An empty one gets the color its panel gives it.
  const n = diagram.nodes.get(id), mix = Object.entries(n._initialColorMap || {}).filter(([, v]) => v > 0), total = mix.reduce((t, [, v]) => t + v, 0);
  value = Math.round(value);
  if (!total) { n.setCount(value, (n.type === NodeType.SOURCE ? n.resourceColor : n.type === NodeType.CONVERTER ? n.outputColor : null) || DEFAULT_COLOR); return; }
  const parts = mix.map(([color, v]) => ({ color, n: Math.floor(v * value / total), rest: v * value / total % 1 }));
  let left = value - parts.reduce((t, p) => t + p.n, 0);
  for (const p of [...parts].sort((a, b) => b.rest - a.rest)) if (left > 0) { p.n++; left--; }
  n.setCount(value);
  n.colorMap = Object.fromEntries(parts.filter(p => p.n > 0).map(p => [p.color, p.n]));
  n._initialColorMap = { ...n.colorMap };
}

// Play `base` from a reset as Run does, with a knob turned or not. Yields after each step. Returns
// every node's value at every step, and where the dice stood, up to the last step. Asked about a
// wire, also what it `moved` in each step: all transfers on it added up. Reset is null, no step yet.
// `also` lists other knobs with their values, turned as well. Each writes a field of its own, so their order is free.
// Optional parallel wires share the same run and clock, even when the selected wire is absent.
// `observeWhy` turns on the record of why wires moved what they did, and gets the engine after each step to read it.
// `pause` = { id, from, to }: that fixed-rate wire asks for nothing in steps from..to, and for its own (turned) rate in all others.
function* traceRun(base, knob, value, steps, wire = null, also = [], parallel = null, listen = false, observeTransfers = null, observeWhy = null, pause = null) {
  const d = new Diagram(), seq = _idSeq;
  // Loading builds nodes with throwaway ids first. Trying things must not use ids up.
  try { d.loadJSON(structuredClone(base)); } finally { _idSeq = seq; }
  for (const k of also) turnKnob(d, k, k.value);
  if (knob) turnKnob(d, knob, value);
  const eng = new SimEngine(d), values = new Map([...d.nodes.keys()].map(id => [id, []])), dice = [];
  // Queue losses are observations, not additional nodes. Sample by identity at
  // the same instant as stock; labels and user formulas cannot shadow them.
  const queues = listen ? [...d.nodes.values()].filter(n => n.type === NodeType.QUEUE) : [];
  const losses = queues.length ? new Map(queues.map(n => [n.id, { balked: [], reneged: [] }])) : null;
  const note = () => {
    for (const [id, v] of values) v.push(d.nodes.get(id).chartValue);
    if (losses) for (const n of queues) {
      const row = losses.get(n.id);
      row.balked.push(n.balked);
      row.reneged.push(n.reneged);
    }
    dice.push(eng._rng);
  };
  if (observeWhy) eng.why = new Map();
  eng.reset();
  eng._beginRun();
  note();
  const moved = d.connections.has(wire) ? [null] : null;
  const alongside = parallel?.size ? [null] : null;
  if (moved || alongside || observeTransfers) eng.onStep = (step, _, transfers) => {
    if (observeTransfers) observeTransfers(step,transfers);
    if (moved) moved[step] = transfers.reduce((t,m)=>t + (m.connId === wire ? m.amount : 0),0);
    if (alongside) alongside[step] = transfers.reduce((t,m)=>t + (parallel.has(m.connId) ? m.amount : 0),0);
  };
  const paused = pause && d.connections.get(pause.id), rate = paused?.rate;
  if (pause && (paused?.type !== ConnectionType.RESOURCE || paused.rateMode !== RateMode.FIXED)) throw Error('Only a fixed rate can pause');
  while (eng.step < steps && !eng.ended) {
    if (paused) paused.rate = eng.step + 1 >= pause.from && eng.step + 1 <= pause.to ? 0 : rate;
    eng.doStep(); note(); if (observeWhy) observeWhy(eng); yield eng.step;
  }
  return { last: eng.step, values, dice, ended: eng.ended, moved, ...(losses ? {losses} : {}), ...(alongside ? {alongside} : {}) };
}

// Play a run again from its log (runLog): the same luck, the same Run presses, clicks, amounts and changes
// at the same steps, up to the same step. Yields after each step and returns the engine.
function* playLog(base, { seed, step, moves, plays }) {
  const d = new Diagram(), seq = _idSeq;
  try { d.loadJSON(structuredClone(base)); } finally { _idSeq = seq; }
  const eng = new SimEngine(d), own = d.seed, log = structuredClone(moves), acts = log.filter(m => !m.key);
  const run = before => { while (eng.plays.length < before && plays[eng.plays.length] === eng.step) { eng.plays.push(eng.step); eng.ended = null; eng._beginRun(); } };
  // What was done at this step, in the order it was.
  const press = () => {
    for (; acts[0]?.step === eng.step; acts.shift()) {
      const m = acts[0], node = d.nodes.get(m.id);
      run(m.plays);
      for (let i = 0; i < m.clicks; i++) eng._withRng(() => eng._fireInteractive(m.id));
      if (m.clicks || !node) continue;
      if (!m.by) m.from = node.resources;   // an earlier line may be gone in a rerun
      for (let i = 0; i < (m.times || 1); i++) eng._applyAmount(node, m);
    }
    run(Infinity);
  };
  d.seed = seed;
  eng.reset();
  d.seed = own;
  eng.moves = log;
  press();
  while (eng.step < step) { eng.doStep(); press(); yield eng.step; }
  return eng;
}

// What a run changes on a node. The rest is the model, or something a newer build wrote in the file.
const RUN_FIELDS = ['resources', 'colorMap', '_queue', '_fifo', '_procs', 'value', 'trades', 'produced', 'drained',
  'processed', 'totalWait', 'maxWait', 'maxLen', 'balked', 'reneged'];

// The first recorded step at which two runs are not the same run, or null. Beyond the amounts it
// checks what moved and, at the end, where the dice stand and everything the nodes hold: a hand
// edit after the last recorded step is in no history.
function sameRun(a, b) {
  const n = Math.max(a.history.length, b.history.length), say = h => JSON.stringify([h?.step, h?.snap, h?.flows]);
  for (let i = 0; i < n; i++) if (say(a.history[i]) !== say(b.history[i])) return (a.history[i] || b.history[i]).step;
  const sorted = (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v;
  const holds = e => JSON.stringify([...e.diagram.nodes.values()].map(n => [n.id, ...RUN_FIELDS.map(f => n[f])]), sorted);
  return a.step === b.step && a._rng === b._rng && holds(a) === holds(b) ? null : Math.min(a.step, b.step);
}

// Two traces, seen from one node. `split`: the first measured disagreement in the shared steps.
// A shorter run is not a measured disagreement. `same`: the step from which they agree again to the end, if that is a tenth of the
// run or more (a swinging value meets by chance now and then). `dice`: the first
// step after which they have not drawn the same number of rolls, so luck differs too.
function compareRuns(a, b, id, measure) {
  const x = traceSeries(a,id,measure), y = traceSeries(b,id,measure), end = Math.min(a.last, b.last), at = f => { for (let k = 0; k <= end; k++) if (f(k)) return k; return null; };
  const differ = k => !readsSame(x[k], y[k]);
  let split = at(differ), same = null;
  if (split !== null && a.last === b.last) { let k = end; while (!differ(k)) k--; if (end - k >= Math.max(2, end / 10)) same = k + 1; }
  return { from: x[a.last], to: y[b.last], split, same, dice: at(k => a.dice[k] !== b.dice[k]) };
}

// What a traced wire carried in one step, or why there is no amount: the run has no such wire, it
// stood at its reset, or it had ended.
function flowAt(t, step) { return !t.moved ? 'absent' : step < 1 ? 'reset' : step > t.last ? 'ended' : t.moved[step]; }

// A return means equal transfers on this step, not equal accumulated totals.
function flowChanges(a, b) {
  const changes = [];
  if (!a.moved || !b.moved) return changes;
  let different = false;
  for (let step = 1, end = Math.min(a.last, b.last); step <= end; step++) {
    const differs = !readsSame(a.moved[step], b.moved[step]);
    if (differs !== different) changes.push({ step, differs });
    different = differs;
  }
  return changes;
}

// One wire in two traces: the total of each (null without the wire) and the first step both
// measured with another amount.
function compareFlow(a, b) {
  const total = t => t.moved && t.moved.reduce((sum, v) => sum + v, 0), end = a.moved && b.moved ? Math.min(a.last, b.last) : 0;
  let k = 1;
  while (k <= end && readsSame(a.moved[k], b.moved[k])) k++;
  return { from: total(a), to: total(b), split: k <= end ? k : null };
}
