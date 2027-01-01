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
  #kept = new Map();
  #past = [];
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
      const wires = new Map(), counts = new Map();
      for (const c of d.connections.values()) {
        if (c.type !== ConnectionType.RESOURCE) continue;
        const route = label(d.nodes.get(c.sourceId)) + ' → ' + label(d.nodes.get(c.targetId));
        const n = (counts.get(route) || 0) + 1;
        counts.set(route,n);
        wires.set(c.id,{ id:c.id, name: n === 1 ? route : route + ' (' + n + ')', order:wires.size });
      }
      return { data, info, wires };
    });
  }

  get current() { return this.#current; }
  get busy() { return !!this.#pending; }
  get canUndo() { return this.#past.length > 0; }
  source(side) { return this.#sources[side].info; }

  // Pass the actual control and listener from source(side), not a label or
  // an id that might coincidentally exist in a different revision.
  #selection(side, input) {
    const { control, listener, value, steps, at } = input;
    const info = this.source(side);
    if (!info.controls.includes(control) || !info.listeners.includes(listener)) throw Error('Setting or reading from another revision');
    if (!Number.isFinite(value) || value < control.min || value > control.max ||
        (value !== control.value && (!WIRE_KNOBS.includes(control.key) || control.key === "interval") && !Number.isInteger(value))) throw RangeError('Invalid setting');
    if (!Number.isInteger(steps) || steps < 1 || steps > 1000 ||
        !Number.isInteger(at) || at < 0 || at > steps) throw RangeError('Invalid step');
    return Object.freeze({ control, listener, value, steps, at });
  }

  async #measure(side, selection, job, prior = null) {
    const { control, listener, value, steps } = selection;
    const previous = prior ?? this.#current?.[side] ?? (side === 0 ? this.#anchor : null);
    const reuse = samples => {
      if (!previous || previous.steps !== steps || previous.listener.id !== listener.id) return;
      if (previous.listener === listener) return samples;
      return queueReadings.get(samples)?.[listener.measure];
    };
    const run = async knob => {
      const trace = traceRun(this.#sources[side].data, knob, value, steps, null, [], null, listener.measure !== undefined);
      let start = performance.now();
      while (job === this.#pending) {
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
    if (job !== this.#pending) return null;
    const unchanged = previous?.control === control && previous.value === value;
    const trial = value === control.value ? baseline :
      (unchanged ? reuse(previous.trial) : null) ?? await run(control);
    if (job !== this.#pending) return null;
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

  cancel() { this.#pending = null; }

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
    this.#past.length = 0;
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
    this.#past.length = 0;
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
