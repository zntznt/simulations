// Unlike readingTransitions (agreement between two traces), this index
// follows one immutable series. Never bridge an unobserved sample.
const traceChangeIndex = new WeakMap();
function traceChanges(series) {
  if (traceChangeIndex.has(series)) return traceChangeIndex.get(series);
  const changes = [];
  for (let t = 1; t < series.length; t++) {
    if (Number.isFinite(series[t-1]) && Number.isFinite(series[t]) &&
        !readsSame(series[t-1], series[t])) changes.push(t);
  }
  Object.freeze(changes);
  if (Object.isFrozen(series)) traceChangeIndex.set(series, changes);
  return changes;
}

function traceInterval(series, at) {
  const changes = traceChanges(series);
  const prev = changes.findLast(t => t < at), next = changes.find(t => t > at);
  let text;
  if (at >= series.length) text = 'Ended';
  else if (!Number.isFinite(series[at])) text = 'No reading';
  else if (!changes.length) text = series.length < 2 || series.some(x => !Number.isFinite(x)) ? 'Incomplete' : 'No changes';
  else if (!changes.includes(at)) text = prev == null ? 'Next ' + next :
    next == null ? 'Last ' + prev : prev + ' … ' + next;
  else if (prev == null) text = 'First change';
  else text = series.slice(prev,at).every(Number.isFinite) ? '+' + (at-prev) + ' since ' + prev : 'Gap unknown';
  return { prev, next, label: at + ' · ' + text };
}

// First step from `from` with no sample, or steps + 1 if all were observed.
function firstMissing(series, from, steps) {
  let t = from;
  while (t <= steps && Number.isFinite(series[t])) t++;
  return t;
}

// The first change from reset, known only if every sample up to it is known.
function traceOnset(series, steps) {
  const missing = firstMissing(series, 0, steps);
  const first = traceChanges(series).find(t => t < missing) ?? null;
  return { first, unknown: first === null && missing <= steps };
}

// Step one side through its own trial changes after a local origin. Marks
// beyond a missing sample have no known ordinal, so they are never offered.
function lineUpReading(side, origin, ordinal) {
  const { baseline, trial, steps } = side;
  const model = traceOnset(baseline, steps), tried = traceOnset(trial, steps);
  const missing = firstMissing(trial, origin, steps);
  const marks = traceChanges(trial).filter(t => t > origin && t < missing);
  const matched = ordinal <= marks.length;
  const at = marks[Math.min(ordinal, marks.length) - 1] ?? origin;
  // Even if both traces stop here, distinguish an incomplete
  // series from a known absence of later changes.
  const limit = missing > steps ? (marks.length ? 'unmatched' : 'flat')
    : missing >= trial.length ? 'ended' : 'unknown';
  const state = missing === origin || !matched ? limit : 'ok';
  return {
    modelFirst: model.first, trialFirst: tried.first,
    shift: model.first === null || tried.first === null ? null : tried.first - model.first,
    modelUnknown: model.unknown, trialUnknown: tried.unknown,
    at, elapsed: at - origin,
    gap: matched && ordinal > 0 ? at - (marks[ordinal-2] ?? origin) : null,
    state, limit, canNext: ordinal < marks.length
  };
}

// One output of a paused stock at a local step: what moved on it, and the
// totals since the pause origin. The two runs are never subtracted. A
// difference needs both samples; anything unrecorded is flagged instead.
function pauseDelivery(output, origin, at, steps) {
  const { tried, paused } = output;
  const sample = (series, t) => Number.isFinite(series[t]) ? series[t] : null;
  const total = series => {
    if (at < origin) return null;
    let sum = 0;
    for (let t = origin + 1; t <= at; t++) {
      if (!Number.isFinite(series[t])) return null;
      sum += series[t];
    }
    return sum;
  };
  let first = null, next = null, incomplete = false;
  for (let t = origin + 1; t <= steps; t++) {
    if (!Number.isFinite(tried[t]) || !Number.isFinite(paused[t])) incomplete = true;
    else if (!readsSame(tried[t], paused[t])) {
      first ??= t;
      if (t > at) next ??= t;
    }
  }
  return { tried: sample(tried, at), paused: sample(paused, at),
    triedTotal: total(tried), pausedTotal: total(paused), next, first, incomplete };
}

// Every step after the origin where that output differs from Tried, and every
// step where either sample is missing. A step is never in both lists.
function pauseDeliveryMarks(output, origin, steps) {
  const { tried, paused } = output, changed = [], missing = [];
  for (let t = origin + 1; t <= steps; t++) {
    if (!Number.isFinite(tried[t]) || !Number.isFinite(paused[t])) missing.push(t);
    else if (!readsSame(tried[t], paused[t])) changed.push(t);
  }
  return { changed, missing };
}

// A kept queue trace retains just its sibling readings from that run.
// Key by the frozen samples, not by node id (which can recur in another diagram).
const queueReadings = new WeakMap();

// A session owns exactly two snapshots. A node id has meaning only inside its
// snapshot. The trial on each side is compared with its own reset, never
// subtracted from the other diagram's (possibly unrelated) readings.
class ComparisonSession {
  #sources;
  #current = null;
  #anchor = null;
  #pending = null;
  #scan = null;
  #sampled = new WeakMap();
  #kept = new Map();
  #past = [];
  // At most one original output recording per side, for its current trial.
  #movement = [];
  #closed = false;

  constructor(left, right) {
    // Changing the Library side borrows the frozen Canvas and its completed
    // reading, never a fresh copy of the editor or a partially measured pair.
    this.#sources = [left, right].map((source, i) => {
      if (i === 0 && source instanceof ComparisonSession) {
        this.#anchor = source.current[0];
        return source.#sources[0];
      }
      const { name, base } = source;
      const data = structuredClone(base);
      data.seed ||= 'try';
      const d = Diagram.analysisCopy(data);
      const label = n => n.label || n.type;
      const listeners = [...d.nodes.values()].filter(n => n.type !== NodeType.SOURCE || n.limited)
        .flatMap(n => n.type !== NodeType.QUEUE ? [Object.freeze({ id: n.id, label: label(n) })] :
          [['', 'In system'], ['balked', 'Turned away'], ['reneged', 'Gave up']].map(([measure, title]) =>
            Object.freeze({ id: n.id, measure, label: title + ' · ' + label(n) })));
      const controls = [];
      for (const item of [...d.nodes.values(), ...d.connections.values()]) {
        for (const knob of knobsOf(d, item.id)) {
          const owner = d.nodes.has(item.id) ? label(item)
            : label(d.nodes.get(item.sourceId)) + ' → ' + label(d.nodes.get(item.targetId));
          controls.push(Object.freeze({ ...knob, owner }));
        }
      }
      if (!controls.length || !listeners.length) throw Error(name + ': needs a setting and a reading');
      const info = Object.freeze({ name, seed: data.seed, controls: Object.freeze(controls), listeners: Object.freeze(listeners) });
      const wires = new Map(), counts = new Map(), inputs = [], outputs = [];
      for (const c of d.connections.values()) {
        if (c.type !== ConnectionType.RESOURCE) continue;
        const route = label(d.nodes.get(c.sourceId)) + ' → ' + label(d.nodes.get(c.targetId));
        const n = (counts.get(route) || 0) + 1;
        counts.set(route,n);
        wires.set(c.id,{ id:c.id, name: n === 1 ? route : route + ' (' + n + ')', order:wires.size });
        outputs.push({ id:c.id, sourceId:c.sourceId });
        const from = d.nodes.get(c.sourceId).type, to = d.nodes.get(c.targetId).type;
        if (c.rateMode === RateMode.FIXED && [NodeType.SOURCE, NodeType.POOL].includes(from) &&
            [NodeType.POOL, NodeType.QUEUE].includes(to))
          inputs.push({ id:c.id, targetId:c.targetId, rate:Number(c.rate) || 0 });
      }
      return { data, info, wires, inputs, outputs };
    });
  }

  get current() { return this.#current; }
  get busy() { return !!this.#pending; }
  get canUndo() { return this.#past.length > 0; }
  source(side) { return this.#sources[side].info; }

  static #validValue(control, value) {
    return Number.isFinite(value) && value >= control.min && value <= control.max &&
      (value === control.value || (WIRE_KNOBS.includes(control.key) && control.key !== 'interval') || Number.isInteger(value));
  }

  // Pass the actual control and listener from source(side), not a label or
  // an id that might coincidentally exist in a different revision.
  #selection(side, input) {
    const { control, listener, value, steps, at } = input;
    const info = this.source(side);
    if (!info.controls.includes(control) || !info.listeners.includes(listener)) throw Error('Setting or reading from another revision');
    if (!ComparisonSession.#validValue(control, value)) throw RangeError('Invalid setting');
    if (!Number.isInteger(steps) || steps < 1 || steps > 1000 ||
        !Number.isInteger(at) || at < 0 || at > steps) throw RangeError('Invalid step');
    return Object.freeze({ control, listener, value, steps, at });
  }

  // A scan passes its own source and liveness, so it neither cancels nor
  // depends on the pending preview.
  async #measure(side, selection, job, prior = null, source = this.#sources[side], live = () => job === this.#pending) {
    const { control, listener, value, steps } = selection;
    const previous = prior ?? this.#current?.[side] ?? (side === 0 ? this.#anchor : null);
    const reuse = samples => {
      if (!previous || previous.steps !== steps || previous.listener.id !== listener.id) return;
      if (previous.listener === listener) return samples;
      return queueReadings.get(samples)?.[listener.measure];
    };
    const run = async knob => {
      const trace = traceRun(source.data, knob, value, steps, null, [], null, listener.measure !== undefined);
      let start = performance.now();
      while (live()) {
        const next = trace.next();
        if (next.done) {
          if (listener.measure !== undefined) {
            const readings = {};
            for (const key of ['', 'balked', 'reneged']) {
              const series = traceSeries(next.value, listener.id, key);
              if (!series || !series.every(Number.isFinite)) throw Error('Queue reading unavailable');
              readings[key] = Object.freeze(series);
            }
            Object.freeze(readings);
            for (const series of Object.values(readings)) queueReadings.set(series, readings);
            return readings[listener.measure];
          }
          const values = next.value.values.get(listener.id);
          if (!values || !values.every(Number.isFinite)) throw Error('Reading unavailable');
          return Object.freeze(values);
        }
        if (performance.now() - start >= 8) {
          await new Promise(done => setTimeout(done, 0));
          start = performance.now();
        }
      }
      return null;
    };
    const baseline = reuse(previous?.baseline) ?? await run(null);
    if (!live()) return null;
    const unchanged = previous?.control === control && previous.value === value;
    const trial = value === control.value ? baseline :
      (unchanged ? reuse(previous.trial) : null) ?? await run(control);
    if (!live()) return null;
    const events = baseline === previous?.baseline && trial === previous.trial ? previous.events
      : Object.freeze(readingTransitions(baseline, trial).map(Object.freeze));
    return Object.freeze({ ...selection, baseline, trial, events, first: events[0]?.first ?? null });
  }

  #sameTrace(x, y) {
    return x === y || (x.length === y.length && x.every((v,i) => Object.is(v, y[i])));
  }

  // Scrubbing back should light the original stop, not create a duplicate.
  // Equal display values are insufficient: two histories can meet for one tick.
  #knownPair(a, b, link = this.#current?.link) {
    // Linked readings belong to these exact controls, listeners and horizons.
    if (link && ![a, b].every((x,i) => x.control === link[i].control &&
        x.listener === link[i].listener && x.steps === link[i].steps)) link = null;
    const sameSide = (x, y) => x.control === y.control && x.listener === y.listener &&
      x.at === y.at && x.steps === y.steps && x.value === y.value &&
      this.#sameTrace(x.baseline, y.baseline) && this.#sameTrace(x.trial, y.trial);
    for (const [pair, sources] of this.#kept) {
      if (sources !== this.#sources || !sameSide(a, pair[0]) || !sameSide(b, pair[1])) continue;
      if ((pair.link ?? null) === (link ?? null)) return pair;
      if (link && pair.link && link.every((x,i) => x.value === pair.link[i].value &&
          this.#sameTrace(x.trial, pair.link[i].trial))) return pair;
    }
    const pair = [a, b];
    if (link) Object.defineProperty(pair, 'link', { value: link });
    return Object.freeze(pair);
  }

  // Always submit both desired selections together, including any in-flight
  // edits. A superseded request returns null. Only a complete pair is visible.
  async preview(left, right, expected = null) {
    if (this.#closed) throw Error('Comparison closed');
    this.#scan = null;
    const job = this.#pending = {};
    try {
      const inputs = [left, right].map((input, i) => this.#selection(i, input));
      const a = await this.#measure(0, inputs[0], job);
      if (!a || job !== this.#pending) return null;
      // Never publish a partial match, even when the selected step agrees.
      if (expected && (!this.#sameTrace(a.baseline, expected.baseline) || !this.#sameTrace(a.trial, expected.trial)))
        throw Error('The readings differ. Trial stayed in Fieldwork.');
      const b = await this.#measure(1, inputs[1], job);
      if (!b || job !== this.#pending) return null;
      return this.#current = this.#knownPair(a, b);
    } catch (error) {
      if (job === this.#pending) throw error;
      return null;
    } finally {
      if (job === this.#pending) this.#pending = null;
    }
  }

  // Up to nine numbers that are legal for both fixed Rates. This aligns the
  // numbers only. It says nothing about the units on either side.
  commonRates() {
    const pair = this.#current;
    if (this.#closed || !pair || pair.some(x => x.control.key !== 'rate')) return [];
    const controls = pair.map(x => x.control);
    const lo = Math.max(...controls.map(c => c.min)), hi = Math.min(...controls.map(c => c.max));
    const rates = new Set();
    const add = v => {
      if (controls.every(c => ComparisonSession.#validValue(c, v))) rates.add(v);
    };
    add(lo);
    add(hi);
    for (const x of pair) add(x.value);
    const shared = pair[0].value;
    if (shared === pair[1].value) for (const d of [-1, 1]) add(Number((shared + d).toPrecision(12)));
    // Fill the widest gaps with whole numbers.
    while (rates.size > 1 && rates.size < 9) {
      const sorted = [...rates].sort((a,b) => a-b);
      let best = null, width = 0;
      for (let i = 1; i < sorted.length; i++) {
        const a = sorted[i-1], b = sorted[i], mid = Math.round((a+b)/2);
        if (mid > a && mid < b && b-a > width) { best = mid; width = b-a; }
      }
      if (best === null) break;
      add(best);
      if (rates.size === sorted.length) break;
    }
    return [...rates].sort((a,b) => a-b);
  }

  // Measure both frozen sides at each common rate. The current pair, a pending
  // preview and the recall history stay as they are. Null: cancelled.
  async sampleRates(stale = () => false, onProgress = () => {}) {
    if (this.#closed) return null;
    const scan = this.#scan = {}, pair = this.#current, sources = this.#sources;
    const live = () => !this.#closed && this.#scan === scan && this.#current === pair && this.#sources === sources && !stale();
    // Validate every rate on both sides before the first run.
    const plans = this.commonRates().map(value =>
      ({ value, inputs: pair.map((x,i) => this.#selection(i, { ...x, value })) }));
    const points = [];
    try {
      for (const { value, inputs } of plans) {
        const readings = [];
        for (const [i, input] of inputs.entries()) {
          // Completed current and linked trials need no second run.
          const linked = pair.link?.[i], prior = linked?.value === value ? linked : pair[i];
          const reading = await this.#measure(i, input, scan, prior, sources[i], live);
          if (!reading || !live()) return null;
          readings.push(reading);
        }
        points.push(ComparisonSession.#ratePoint(value, Object.freeze(readings)));
        onProgress(points.length, plans.length);
        // Short runs never yield by themselves. Let progress and input through.
        await new Promise(done => setTimeout(done, 0));
        if (!live()) return null;
      }
      if (!live()) return null;
      for (const point of points) this.#sampled.set(point, pair);
      return Object.freeze(points);
    } catch (error) {
      if (live()) throw error;
      return null;
    } finally {
      if (this.#scan === scan) this.#scan = null;
    }
  }

  // Left trial against right trial. Each reading's own `first` still compares
  // that trial with its local baseline.
  static #ratePoint(value, pair) {
    const [a,b] = pair;
    return Object.freeze({ value, pair, ...ComparisonSession.sharedHistory(a.trial, b.trial, Math.max(a.steps,b.steps)) });
  }

  static sharedHistory(a, b, steps) {
    const events = readingTransitions(a, b);
    const first = events.find(e => e.kind === 'Split')?.first ?? null;
    const again = events.find(e => e.kind === 'Return')?.first ?? null;
    let last = -1, incomplete = false;
    for (let t = 0; t <= steps; t++) {
      if (Number.isFinite(a[t]) && Number.isFinite(b[t])) last = t;
      else incomplete = true;
    }
    return { first, again, last, incomplete };
  }

  // Adopt the exact pair heard, including each side's original cursor.
  tryRates(sample) {
    if (this.busy || !this.#current || this.#sampled.get(sample) !== this.#current)
      throw Error('Measure the shared rates again');
    return this.#current = this.#knownPair(...sample.pair);
  }

  // The picker needs all readings, but kept pairs retain only one. Replay
  // the two active interventions, never one simulation per menu item.
  async overlayReadings(side, kept, stale) {
    const source = this.#sources[side], current = this.#current[side];
    const runs = [], left = [], movement = [];
    // Observe the same two replays as the picker, never the live canvas.
    // An empty map is a recorded idle step. No callback means no evidence.
    const observe = (step, transfers) => {
      const totals = ComparisonSession.wireTotals(source.wires,transfers);
      if (!runs.length) left[step] = totals;
      else if (left[step]) {
        movement[step] = ComparisonSession.wireChanges(source.wires,left[step],totals);
        left[step] = null;
      }
    };
    for (const x of [kept, current]) {
      const {control,value,steps,listener} = this.#selection(side,x);
      const trace = traceRun(source.data,control,value,steps,null,[],null,true,observe);
      let start = performance.now();
      while (!this.#closed && !stale()) {
        const next = trace.next();
        if (next.done) {
          const samples = traceSeries(next.value, listener.id, listener.measure);
          if (!samples || !this.#sameTrace(samples,x.trial)) throw Error('Trial changed');
          runs.push(next.value);
          break;
        }
        if (performance.now()-start >= 8) {
          await new Promise(done => setTimeout(done,0));
          start = performance.now();
        }
      }
      if (this.#closed || stale()) return null;
    }
    const rows = new Map(source.info.listeners.map(listener => {
      const [a,b] = runs.map(run => traceSeries(run,listener.id,listener.measure) || []);
      return [listener, ComparisonSession.readingHistory(a,b)];
    }));
    return { rows, movement: source.wires.size ? movement : null,
      wireSplits: ComparisonSession.wireSplits(movement) };
  }

  // Fixed wires feeding the stock being listened to, at their Tried rate.
  // Queue losses are counters, not stock, so they have no inputs to pause.
  pauseInputs(side) {
    const reading = this.#current?.[side], source = this.#sources[side];
    if (this.#closed || !reading || !source) return [];
    return ComparisonSession.#inputsAt(source, reading)
      .map(({ id }) => Object.freeze({ id, name: source.wires.get(id).name }));
  }

  static #inputsAt(source, { control, listener, value }) {
    if (listener.measure) return [];
    return source.inputs.filter(x => x.targetId === listener.id &&
      (control.id === x.id && control.key === 'rate' ? value : x.rate) > 0);
  }

  // Replay one Tried side with one input asking for nothing in the `duration`
  // steps after the local cursor. Nothing in the session changes. Null: cancelled,
  // or the pair or revision changed meanwhile. `outputs` has what moved on each
  // resource wire out of the stock, per step, in the Tried and the paused run.
  // A `settingValue` stands in for the Tried value of the side's own control, in
  // this call only. Both runs are then replayed from reset and nothing is cached
  // here. `triedTrial` has the stock of that unpaused run, also for duration 0.
  // An `originStep` stands in for the local cursor, in this call only. It must
  // leave at least one step to pause. A duration that does not fit is an error.
  async previewPause(side, wireId, duration, live = () => true, settingValue = undefined, originStep = undefined) {
    const pair = this.#current, sources = this.#sources;
    const current = () => !this.#closed && !this.busy && this.#current === pair && this.#sources === sources && live();
    if (!pair || !current()) return null;
    const source = sources[side];
    const { override, reading, origin, wires } = ComparisonSession.#pausePlan(source, pair[side], wireId, duration, settingValue, originStep);
    const end = origin + duration;
    try {
      const unpaused = await this.#unpausedRun(side, source, reading, wires, override, current);
      if (!unpaused) return null;
      const { tried, original } = unpaused;
      const extra = override ? { triedTrial: original } : {};
      const outputs = paused => Object.freeze(wires.map(({ id, name }) => Object.freeze({
        id, name,
        get tried() { return tried.series(id); },
        get paused() { return paused.series(id); }
      })));
      if (duration === 0) return Object.freeze({ trial: original, zero: null, refill: null, incomplete: false, outputs: outputs(tried), ...extra });
      const paused = wires.length ? ComparisonSession.#movementRecord(wires) : null;
      const trial = await this.#replay(source, reading, current, paused?.observe, { id: wireId, from: origin + 1, to: end });
      if (!trial || !current()) return null;
      if (!this.#sameTrace(trial.slice(0, origin + 1), original.slice(0, origin + 1))) throw Error('Trial changed');
      return Object.freeze({ ...ComparisonSession.#pauseReading(Object.freeze(trial), origin + 1, end, outputs(paused)), ...extra });
    } catch (error) {
      if (current()) throw error;
      return null;
    }
  }

  // The same pause from each origin within four steps of `origin`, as what moved
  // on one output wire in the eight steps after that origin. Origins without room
  // for the pause are left out. The unpaused run is shared by every row, and each
  // paused run is dropped once its row is read. Null: cancelled, as in previewPause.
  // `settingValue` also acts as it does there. Any failed row fails the request.
  async nearbyPauses(side, wireId, outputId, duration, origin, live = () => true, settingValue = undefined) {
    const pair = this.#current, sources = this.#sources;
    const current = () => !this.#closed && !this.busy && this.#current === pair && this.#sources === sources && live();
    if (!pair || !current()) return null;
    // Only previewPause may fall back to the local cursor.
    if (origin === undefined) throw RangeError('Invalid origin');
    const source = sources[side];
    const { override, reading, wires } = ComparisonSession.#pausePlan(source, pair[side], wireId, duration, settingValue, origin);
    const output = wires.find(x => x.id === outputId);
    if (!output) throw Error('Output unavailable');
    const { steps } = reading;
    const last = Math.min(origin + 4, steps - Math.max(1, duration));
    try {
      const unpaused = await this.#unpausedRun(side, source, reading, wires, override, current);
      if (!unpaused) return null;
      const { original } = unpaused, tried = unpaused.tried.series(outputId), rows = [];
      for (let from = Math.max(0, origin - 4); from <= last; from++) {
        if (rows.length) {
          await new Promise(done => setTimeout(done, 0));
          if (!current()) return null;
        }
        let paused = tried;
        if (duration > 0) {
          const record = ComparisonSession.#movementRecord([output]);
          const trial = await this.#replay(source, reading, current, record.observe, { id: wireId, from: from + 1, to: from + duration });
          if (!trial || !current()) return null;
          if (!this.#sameTrace(trial.slice(0, from + 1), original.slice(0, from + 1))) throw Error('Trial changed');
          paused = record.series(outputId);
        }
        const cells = [];
        for (let step = from + 1; step <= from + 8; step++) cells.push(ComparisonSession.#pauseCell(tried, paused, step, steps));
        rows.push(Object.freeze({ origin: from, cells: Object.freeze(cells) }));
      }
      return current() ? Object.freeze(rows) : null;
    } catch (error) {
      if (current()) throw error;
      return null;
    }
  }

  // A run that stopped before the horizon is missing there, not at its end.
  static #pauseCell(triedSeries, pausedSeries, step, steps) {
    const sample = series => step <= steps && Number.isFinite(series[step]) ? series[step] : null;
    const tried = sample(triedSeries), paused = sample(pausedSeries);
    const kind = step > steps ? 'end' : tried === null || paused === null ? 'missing'
      : readsSame(tried, paused) ? 'same' : paused < tried ? 'less' : 'more';
    return Object.freeze({ step, tried, paused, kind });
  }

  // Validate one pause request. `wires` are the outputs of the stock heard.
  static #pausePlan(source, selected, wireId, duration, settingValue, originStep) {
    const override = settingValue !== undefined;
    if (override && !ComparisonSession.#validValue(selected.control, settingValue)) throw RangeError('Invalid setting');
    const reading = override ? { ...selected, value: settingValue } : selected;
    if (!ComparisonSession.#inputsAt(source, reading).some(x => x.id === wireId))
      throw Error(override ? 'Input unavailable at this setting' : 'Input unavailable');
    const { steps, at } = reading, origin = originStep === undefined ? at : originStep;
    if (originStep !== undefined && (!Number.isInteger(origin) || origin < 0 || origin >= steps)) throw RangeError('Invalid origin');
    if (!Number.isInteger(duration) || duration < 0 || duration > steps - origin) throw RangeError('Invalid duration');
    const wires = source.outputs.filter(x => x.sourceId === reading.listener.id).map(x => source.wires.get(x.id));
    return { override, reading, origin, wires };
  }

  // The stock and output movement without a pause. A temporary setting is
  // replayed and never cached. Null: cancelled.
  async #unpausedRun(side, source, reading, wires, override, live) {
    let tried = null, original = reading.trial;
    if (override) {
      tried = ComparisonSession.#movementRecord(wires);
      original = await this.#replay(source, reading, live, tried.observe);
      if (!original || !live()) return null;
      if (!original.every(Number.isFinite)) throw Error('Reading unavailable');
      Object.freeze(original);
    } else if (wires.length) tried = await this.#triedMovement(side, source, reading, wires, live);
    return live() && (tried || !wires.length) ? { tried, original } : null;
  }

  // The same arguments as the measured trial, so only the pause differs.
  // Returns the samples of the reading's own listener. Null: cancelled.
  async #replay(source, { control, listener, value, steps }, live, observe = null, pause = null) {
    const trace = traceRun(source.data, value === control.value ? null : control, value, steps, null, [], null,
      listener.measure !== undefined, observe, null, pause);
    let start = performance.now();
    while (live()) {
      const next = trace.next();
      if (next.done) {
        const samples = traceSeries(next.value, listener.id, listener.measure);
        if (!samples) throw Error('Reading unavailable');
        return live() ? samples : null;
      }
      if (performance.now() - start >= 8) {
        await new Promise(done => setTimeout(done, 0));
        start = performance.now();
      }
    }
    return null;
  }

  // One replay records every output of the unpaused trial. Later durations,
  // inputs and origins reuse it for as long as that trial is current.
  async #triedMovement(side, source, reading, wires, live) {
    this.#movement.forEach((x,i) => {
      if (x && x.trial !== this.#current[i].trial) this.#movement[i] = null;
    });
    const known = this.#movement[side];
    if (known?.source === source) return known.record;
    const record = ComparisonSession.#movementRecord(wires);
    const samples = await this.#replay(source, reading, live, record.observe);
    if (!samples || !live()) return null;
    if (!this.#sameTrace(samples, reading.trial)) throw Error('Trial changed');
    this.#movement[side] = { source, trial: reading.trial, record };
    return record;
  }

  // Only steps with a transfer are stored per wire. Full series are made when
  // read, and wires that never moved share one. An unobserved step stays empty.
  static #movementRecord(wires) {
    const moved = new Map(wires.map(({ id }) => [id, new Map()])), made = new Map(), idle = [null];
    return {
      observe(step, transfers) {
        if (step < 1) return;
        idle[step] = 0;
        for (const { connId, amount } of transfers) {
          const sums = moved.get(connId);
          if (sums) sums.set(step, (sums.get(step) ?? 0) + amount);
        }
      },
      series(id) {
        const sums = moved.get(id);
        if (!sums.size) return Object.freeze(idle);
        if (!made.has(id)) {
          const series = idle.slice();
          for (const [step, amount] of sums) series[step] = Number.isFinite(amount) ? amount : null;
          made.set(id, Object.freeze(series));
        }
        return made.get(id);
      }
    };
  }

  // Only recorded samples count. A missing one is neither zero nor positive.
  static #pauseReading(trial, from, to, outputs) {
    let zero = null, refill = null;
    const missing = firstMissing(trial, from, to);
    for (let t = from; t < missing && zero === null; t++) {
      if (readsSame(trial[t], 0)) zero = t;
    }
    for (let t = to + 1; missing > to && zero !== null && refill === null && t < trial.length; t++) {
      if (!Number.isFinite(trial[t])) break;
      if (trial[t] > 0 && !readsSame(trial[t], 0)) refill = t;
    }
    return Object.freeze({ trial, zero, refill, incomplete: missing <= to, outputs });
  }

  // First measured difference per wire id. Labels may repeat or be renamed.
  static wireSplits(movement) {
    const splits = new Map();
    movement.forEach((changes,t) => {
      for (const {wire} of changes) if (!splits.has(wire.id)) splits.set(wire.id,t);
    });
    return splits;
  }

  static wireTotals(wires, transfers) {
    const sums = new Map();
    for (const {connId,amount} of transfers) {
      if (wires.has(connId)) sums.set(connId,(sums.get(connId) ?? 0) + amount);
    }
    return sums;
  }

  static wireChanges(wires,a,b) {
    const changes = [];
    for (const id of new Set([...a.keys(), ...b.keys()])) {
      const kept = a.get(id) ?? 0, tried = b.get(id) ?? 0;
      if (!readsSame(kept,tried)) changes.push({wire:wires.get(id),kept,tried});
    }
    // Stable diagram order, not a ranking across unlike resources.
    return changes.sort((x,y)=>x.wire.order-y.wire.order);
  }

  // Only mark returns to agreement across *all* recorded listeners.
  // Neither the opening prefix nor a gap establishes a previous split.
  static meetings(rows, steps) {
    const matches = [], gaps = [];
    let split = false;
    const add = (list,t) => {
      const last = list.at(-1);
      if (last && last.end === t-1) last.end = t;
      else list.push({ start:t, end:t });
    };
    for (let t=0; t<=steps; t++) {
      let complete = rows.size > 0, same = true;
      for (const {a,b} of rows.values()) {
        if (!Number.isFinite(a[t]) || !Number.isFinite(b[t])) { complete = false; break; }
        if (!readsSame(a[t],b[t])) same = false;
      }
      if (!complete) { add(gaps,t); split = false; }
      else if (!same) split = true;
      else if (split) add(matches,t);
    }
    return { matches, gaps };
  }

  static readingHistory(a,b) {
    let first = null, gap = null;
    for (let t=0; t<Math.min(a.length,b.length); t++) {
      if (!Number.isFinite(a[t]) || !Number.isFinite(b[t])) gap ??= t;
      else if (!readsSame(a[t],b[t])) { first = t; break; }
    }
    return { a, b, first, gap };
  }

  static readingState({a,b,first,gap},at) {
    if (!Number.isFinite(a[at]) || !Number.isFinite(b[at])) return 'missing';
    if (!readsSame(a[at],b[at])) return 'now';
    if (first !== null && first < at) return 'earlier';
    return gap !== null && gap < at ? 'partial' : 'same';
  }

  // Change the observation, not either intervention. Publish neither result
  // until both are measured on the same frozen source. Never edit the stop.
  async followOverlay(stop, side, listener) {
    const origin = this.#current, sources = this.#sources;
    if (!origin || this.#kept.get(stop) !== sources) throw Error('Overlay unavailable');
    const local = this.#selection(side, { ...origin[side], listener });
    const other = this.#selection(side, { ...stop[side], listener, at: local.at });
    this.#scan = null;
    const job = this.#pending = {};
    try {
      const reading = await this.#measure(side, local, job);
      if (!reading || job !== this.#pending) return null;
      const kept = await this.#measure(side, other, job, reading);
      if (!kept || job !== this.#pending) return null;
      const pair = [...origin];
      pair[side] = reading;
      this.#current = this.#knownPair(...pair);
      // Restore the original samples, cursor and link without rewinding
      // the independent cursor or adding an entry to recall history.
      const back = () => {
        if (this.busy || !this.#current || this.#sources !== sources || this.#current.some((x,i) =>
          x.control !== origin[i].control || x.value !== origin[i].value || x.steps !== origin[i].steps)) return null;
        const restored = [...this.#current];
        restored[side] = origin[side];
        return this.#current = this.#knownPair(...restored, origin.link ?? null);
      };
      return { kept, back };
    } catch (error) {
      if (job === this.#pending) throw error;
      return null;
    } finally {
      if (job === this.#pending) this.#pending = null;
    }
  }

  // A cursor move reads completed samples, not a new experiment.
  scrub(side, at) {
    const reading = this.#current?.[side];
    if (!reading || this.busy) throw Error('Wait for both readings');
    if (!Number.isInteger(at) || at < 0 || at > reading.steps) throw RangeError('Invalid step');
    const pair = [...this.#current];
    pair[side] = Object.freeze({ ...reading, at });
    return this.#current = this.#knownPair(...pair);
  }

  // Cache completed local readings, not a conversion between unrelated settings.
  linkValues(on) {
    const pair = this.#current;
    if (!pair || this.busy || (on && pair.some(x => x.value === x.control.value))) return pair;
    return this.#current = this.#knownPair(...pair, on ? Object.freeze([...pair]) : null);
  }

  // A hold never changes the current pair, undo history, or either local cursor.
  atLinkedValues() {
    return !!this.#current?.link && this.#current.every((x,i) => x.value === this.#current.link[i].value);
  }

  linkedPreview() {
    const pair = this.#current;
    if (this.busy || !pair?.link) return null;
    const models = this.atLinkedValues();
    return pair.map((x,i) => models
      ? { ...x, value: x.control.value, trial: x.baseline, first: null, events: [] }
      : { ...pair.link[i], at: x.at });
  }

  cancel() { this.#pending = this.#scan = null; }

  keep() {
    if (!this.#current || this.busy) throw Error('Wait for both readings');
    this.#kept.set(this.#current, this.#sources);
    return this.#current;
  }

  // A new Library choice runs in isolation. Adopt its finished snapshots
  // together, keeping only revisions referenced by explicit stops.
  replace(candidate) {
    if (this.#closed || candidate === this || !candidate.#current || candidate.busy)
      throw Error('Replacement not ready');
    this.cancel();
    this.#past.length = this.#movement.length = 0;
    this.#sources = candidate.#sources;
    this.#current = candidate.#current;
    candidate.close();
  }

  // Stops retain the exact immutable samples, including truncated runs.
  // Recall cannot re-run against a newer model or replace only one side.
  recall(stop) {
    if (!this.#kept.has(stop)) throw Error('Comparison unavailable in this session');
    this.cancel();
    if (this.#current !== stop) {
      this.#past.push({ sources: this.#sources, pair: this.#current });
      if (this.#past.length > 60) this.#past.shift();
      this.#sources = this.#kept.get(stop);
      this.#current = stop;
    }
    return stop;
  }

  undoRecall() {
    this.cancel();
    if (this.canUndo) {
      const { sources, pair } = this.#past.pop();
      this.#sources = sources;
      this.#current = pair;
    }
    return this.#current;
  }

  close() {
    this.cancel();
    this.#closed = true;
    this.#current = null;
    this.#anchor = null;
    this.#sources = [];
    this.#kept.clear();
    this.#past.length = this.#movement.length = 0;
  }
}

class AppComparison {
  // Snapshot the authored diagram, not the staged settings or live history.
  _comparisonWith(entry, existing = null) {
    return new ComparisonSession(
      existing ?? { name: 'Canvas', base: this.diagram.toJSON() },
      { name: entry.name, base: this._libraryData(entry) }
    );
  }
}
App._mixin(AppComparison);
