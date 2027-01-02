// The way back in Try a change: undo of a turn, and the trail, a numbered stop for each set of changes that was played.
// Going to a stop brings back the whole experiment: what is turned, the mixer, the node, the step, the length, the map
// and the flow. Nothing here touches the model, its undo or the run on screen, and nothing is saved with the diagram.
// k.noted is what was turned after the last edit. Whatever turned something since then is found by comparing, so one
// place sees every way to turn. While the slider is held (k.drag) nothing is compared: a drag is one edit.
// k.past has what undo goes back to: { tried, put } from before a turn, or { whole } from before a recall.

const sameTurns = (a, b) => a.size === b.size && [...a].every(([ref, t]) => b.get(ref)?.value === t.value);

// A finding is evidence plus a recipe, never a diagram or executable snapshot.
// Match simulation semantics and authored seed, not layout or the live clock.
const FINDING_BYTES = 65536;
async function findingKey(key) {
  if (!globalThis.crypto?.subtle) throw Error('Use HTTPS or localhost to match a finding.');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}

function checkFinding(f) {
  const check = ok => { if (!ok) throw Error('Invalid or unsupported Fieldwork finding.'); };
  const text = s => typeof s === 'string' && s.length > 0 && s.length <= 160 && !/[\x00-\x1f]/.test(s);
  const ref = r => text(r?.id) && text(r.key);
  check(f?.format === 'simulations.finding' && [1,2,3].includes(f.version) && text(f.model) && /^[a-f0-9]{64}$/.test(f.model));
  const allowed = new Set(['format','version','model','seed','label','watch','id','key','steps','at',
    'fieldMode','countBy','marks','tried','pins','original','trial']);
  if (f.version >= 2) allowed.add('boundary');
  check(Object.keys(f).every(key => allowed.has(key)));
  check(text(f.seed) && text(f.label) && text(f.watch) && ref(f));
  check(Number.isInteger(f.steps) && f.steps >= 1 && f.steps <= 1000 &&
    Number.isInteger(f.at) && f.at >= 0 && f.at <= f.steps);
  check(['reach','onset','time'].includes(f.fieldMode) && ['path','step','end'].includes(f.countBy) && typeof f.marks === 'boolean');
  for (const list of [f.tried, f.pins]) {
    check(Array.isArray(list) && list.length <= 32 && list.every(ref));
    check(new Set(list.map(t => t.id + ' ' + t.key)).size === list.length);
  }
  check(f.tried.length && f.tried.every(t => Number.isFinite(t.value) && text(t.name)));
  for (const path of [f.original, f.trial])
    check(Array.isArray(path) && path.length > f.at && path.length <= f.steps + 1 && path.every(Number.isFinite));
  if (f.version >= 2) {
    const b = f.boundary;
    check(ref(b) && text(b.horizontal) && text(b.vertical) && (b.id !== f.id || b.key !== f.key));
    const fields = ['id','key','horizontal','vertical','cols','rows','from','to',
      'baseline','row','lo','hi','by','step','paths'];
    if (f.version === 3) fields.push('probes');
    check(Object.keys(b).every(k => fields.includes(k)));
    for (const axis of [b.cols,b.rows])
      check(Array.isArray(axis) && axis.length >= 2 && axis.length <= 5 &&
        axis.every((v,i) => Number.isFinite(v) && (!i || v > axis[i-1])));
    check(b.from !== b.to && b.cols.includes(b.from) && b.cols.includes(b.to) &&
      b.cols.includes(b.lo) && b.cols[b.cols.indexOf(b.lo)+1] === b.hi && Number.isFinite(b.hi));
    check(b.row !== b.baseline && b.rows.includes(b.row) && b.rows.includes(b.baseline));
    check(['path','end','step'].includes(b.by) && Number.isInteger(b.step) && b.step >= 0 && b.step <= f.steps);
    const valid = path => Array.isArray(path) && path.length && path.length <= f.steps+1 && path.every(Number.isFinite);
    const delta = (a, other) => {
      check(valid(a) && valid(other));
      if (b.by === 'step') check(b.step < Math.max(a.length, other.length));
      return mixSeriesDelta(a,other,b.by,b.step);
    };
    check(Array.isArray(b.paths) && b.paths.length === 4);
    let bracket = {lo:b.lo, hi:b.hi, a:delta(b.paths[0], b.paths[1]), b:delta(b.paths[2], b.paths[3])};
    check(!!bracket.a !== !!bracket.b);
    if (f.version === 3) {
      check(Array.isArray(b.probes) && b.probes.length >= 1 && b.probes.length <= 16);
      for (const probe of b.probes) {
        check(Array.isArray(probe) && probe.length === 3 && Number.isFinite(probe[0]) &&
          probe[0] === boundaryMidpoint(f.key,bracket));
        bracket = narrowBoundary(bracket,probe[0],delta(probe[1],probe[2]));
      }
      return bracket;
    }
  }

}

class AppTrail {
  _findingModel() {
    const json = this.diagram.toJSON();
    return modelKey(json) + JSON.stringify(json.seed || '');
  }

  // Two adjacent columns, each comparing the inspected row with its own
  // reference. Retain readings, not display strings, cached runs or jobs.
  _saveBoundary(e) {
    const k = this._knob, m = k.map, impact = m?.impact, s = impact?.active;
    if (!s || s.pending || s.failed || m.gaps?.items.some(g => g.pending || g.results || g.following) ||
        this._cellRuns().length !== m.cols.length * m.rows.length)
      throw Error('Open a completed Mixer boundary without an interior check.');
    if (e.grid.boundary.others.length)
      throw Error('Save one narrowed boundary at a time. Use Wider on the other boundaries first.');
    const probes = s.history.slice(1).map(bracket => boundaryEvidence.get(bracket));
    if (probes.length > 16 || probes.some(p => !p))
      throw Error('Use Wider to keep at most 16 complete measurements.');
    const { from, to, baseline, by, step } = impact;
    const { lo, hi } = s.history[0], row = s.row;
    const label = x => x.name + ', ' + x.label;
    const axis = x => k.all.get(this._knobRef(x));
    const paths = [lo, hi].flatMap(x => [baseline, row].map(y => [...this._reading(this._cellRun(x,y))]));
    return { id:k.two.id, key:k.two.key, horizontal:label(axis(k)), vertical:label(axis(k.two)),
      cols:[...m.cols], rows:[...m.rows], from, to, baseline, row, lo, hi, by, step, paths,
      ...(probes.length ? {probes} : {}) };
  }

  _boundaryGrid(f, control, tried) {
    const b = f.boundary, x = control(f), y = control(b);
    const current = axis => tried.find(t => t.id === axis.id && t.key === axis.key)?.value ?? axis.value;
    for (const [axis, values, label] of [[x,b.cols,b.horizontal],[y,b.rows,b.vertical]]) {
      if (label !== axis.name + ', ' + axis.label || values.some(v =>
          v < axis.min || v > axis.max || (!WIRE_KNOBS.includes(axis.key) && !Number.isSafeInteger(v))))
        throw Error('Unsupported boundary settings. Keep both axes within slider ranges.');
    }
    if (current(x) !== b.to || current(y) !== b.baseline) throw Error('Boundary does not match the staged pair.');
    const { from, to, baseline, by, step, row, lo, hi, paths } = b;
    const a = mixSeriesDelta(paths[0],paths[1],by,step), right = mixSeriesDelta(paths[2],paths[3],by,step);
    return { cols:b.cols, rows:b.rows, boundary:{ from, to, baseline, by, step, watch:f.watch, measure:'',
      selected:{ row, history:[{lo,hi,a,b:right}] }, others:[] } };
  }

  async _saveFinding() {
    try {
      const k = this._knob;
      if (!k || !this._played() || k.drag || k.sample != null || !k.tried.size)
        throw Error('Stage a change and wait for both runs before saving.');
      const e = this._experiment();
      if (k.modelKey !== modelKey(this.diagram.toJSON()) + (this.diagram.seed || 'try'))
        throw Error('The model changed. Reopen Fieldwork before saving.');
      if (e.flow || e.patchOpen || e.routes.length || e.lens || e.blend ||
          k.blending || e.jumps.length || e.measure)
        throw Error('Flow, Patch, Lens, Blend, Back paths and queue counters cannot be saved yet.');
      const original = [...this._reading(k.before)], trial = [...this._reading(k.after)];
      const at = e.at ?? Math.min(original.length, trial.length) - 1;
      if (at >= Math.min(original.length, trial.length)) throw Error('Choose a step both runs reached.');
      const { id, key, watch, steps, fieldMode, countBy, marks } = e;
      const pins = e.pins.map(({ id, key }) => ({ id, key }));
      const tried = e.tried.map(({ id, key, value }) => {
        const x = k.all.get(this._knobRef({ id, key }));
        if (value > x.max || value < x.min || (!WIRE_KNOBS.includes(key) && !Number.isSafeInteger(value)))
          throw Error('Keep settings within slider ranges to save.');
        return { id, key, value, name: x.name + ', ' + x.label };
      });
      const filename = this._exportFilename('finding.json', this._readingName() + ' step ' + at);
      const boundary = e.map ? this._saveBoundary(e) : null;
      const data = { format: 'simulations.finding', version: boundary?.probes ? 3 : boundary ? 2 : 1, seed: k.base.seed,
        ...(boundary ? {boundary} : {}),
        id, key, watch, label: this._readingName(), steps, at, fieldMode, countBy, marks,
        pins, tried, original, trial, model: await findingKey(this._findingModel()) };
      checkFinding(data);
      if (boundary) this._boundaryGrid(data, t => k.all.get(this._knobRef(t)), tried);
      const blob = new Blob([JSON.stringify(data)], { type:'application/json' });
      if (blob.size > FINDING_BYTES) throw Error('Finding exceeds 64 KiB.');
      const href = URL.createObjectURL(blob);
      Object.assign(document.createElement('a'), { href, download: filename }).click();
      setTimeout(() => URL.revokeObjectURL(href), 30000);
      this._toast('Download requested. Keep the original diagram to resume.');
    } catch (err) { this._toast(err.message); }
  }

  async _openFinding(f) {
    const narrowed = checkFinding(f);
    const model = this._findingModel();
    const matches = f.model === await findingKey(model) && f.seed === (this.diagram.seed || 'try');
    const at = i => 'Step ' + i + ': ' + f.original[i] + ' → ' + f.trial[i];
    const end = Math.min(f.original.length, f.trial.length) - 1;
    const detail = [f.label + ' (' + f.watch + ') · Seed ' + f.seed, at(f.at), ...(end === f.at ? [] : [at(end) + ' (last shared)']),
      ...f.tried.map(t => t.name + ' = ' + t.value)];
    const b = f.boundary;
    if (b) {
      const scope = b.by === 'path' ? 'whole run' : b.by === 'end' ? 'last value' : 'step ' + b.step;
      const read = i => mixSeriesDelta(b.paths[i],b.paths[i+1],b.by,b.step) || 'same';
      detail.splice(1, 0, 'Model → staged');
      detail.push('Boundary · ' + scope, b.vertical + ': ' + b.baseline + ' → ' + b.row,
        b.horizontal, b.lo + ': ' + read(0), b.hi + ': ' + read(2));
      if (narrowed) detail.push('Measured: ' + b.probes.map(p => p[0]).join(' → '),
        narrowed.lo + ': ' + (narrowed.a || 'same'), narrowed.hi + ': ' + (narrowed.b || 'same'));
    }
    if (!matches || !this._docked) {
      detail.push(matches ? 'Use the desktop workspace to resume.' : 'Model or seed differs. Open the original diagram to resume.');
      await this._confirmGuard(detail.join('\n'), 'Recorded finding', { dismissOnly: true });
      return;
    }
    // A matching digest does not make a file trusted. Resolve every reference
    // against the current controls and rebuild only whitelisted fields.
    const all = this._allKnobs(), node = this.diagram.nodes.get(f.watch);
    const control = t => {
      const x = all.get(this._knobRef(t));
      if (!x || x.id !== t.id || x.key !== t.key) throw Error('Unknown control.');
      return x;
    };
    control(f);
    if (!node || !this._canWatch(node)) throw Error('Unknown listener.');
    if ((node.label || node.type) !== f.label) throw Error('Listener label differs.');
    const pins = f.pins.map(t => { control(t); return { id:t.id, key:t.key }; });
    const tried = f.tried.map(t => {
      const x = control(t);
      if (t.name !== x.name + ', ' + x.label || t.value === x.value || t.value < x.min || t.value > x.max ||
        (!WIRE_KNOBS.includes(t.key) && !Number.isSafeInteger(t.value))) throw Error('Unsupported control value.');
      return { id:t.id, key:t.key, value:t.value };
    });
    const e = { id:f.id, key:f.key, watch:f.watch, steps:f.steps, at:f.at, fieldMode:f.fieldMode,
      countBy:f.countBy, marks:f.marks, pins, tried, routes:[], jumps:[], flow:false, map:false, patchOpen:false };
    if (b) {
      e.map = true;
      e.two = { id:b.id, key:b.key };
      e.grid = this._boundaryGrid(f, control, tried);
    }
    detail.push('Recalculate in Fieldwork? The model and live run stay unchanged.');
    if (!await this._confirmGuard(detail.join('\n'), 'Recorded finding', { confirm:'Resume in Fieldwork' })) return;
    if (!this._docked || model !== this._findingModel()) throw Error('Model or workspace changed. Reopen the finding.');
    if (this._activeFeature) this._closeFeature();
    if (!this._knob) this._openKnob(e.id, false, e);
    if (!this._wide) this._setWide(true);
    this._dockTab('mixer');
    this._showSource(true);
    const k = this._knob, now = this._experiment();
    if (!now.blend) now.bank = { pair:k.blend, first:k.directA };
    k.past.push({ whole:now, model:k.modelKey, says:'opening a finding' });
    if (k.past.length > 60) k.past.shift();
    k.finding = f;
    this._restore(e);
    document.getElementById('knob-range').focus({preventScroll:true});
  }

  async _checkReopened(f) {
    const k = this._knob;
    const matches = (run, saved) => sameFindingPath(this._reading(run),saved);
    if (k.watch !== f.watch || k.at !== f.at) return;
    if (!matches(k.before, f.original) || !matches(k.after, f.trial))
      return this._toast('Recalculated readings differ from the file. Undo recall to return.');
    const b = f.boundary;
    if (b) {
      const state = k.map?.impact?.active, bracket = state?.history.at(-1);
      const cells = [b.lo,b.hi].flatMap(x => [b.baseline,b.row].map(y => this._cellRun(x,y)));
      if (state?.row !== b.row || bracket?.lo !== b.lo || bracket?.hi !== b.hi ||
          !cells.every((run,i) => run && matches(run,b.paths[i])))
        return this._toast('Boundary readings differ from the file. Undo recall to return.');
      if (b.probes) {
        const job = k.job, verified = await this._measureBetween(b.probes);
        if (this._knob !== k || k.job !== job || k.map?.impact?.active !== state ||
            k.watch !== f.watch || k.at !== f.at || verified === undefined) return;
        if (!verified) return this._toast('Midpoint readings differ. Kept the original interval. Undo recall to return.');
      }
    }
    const stop = this._capture();
    this._toast((b ? 'Boundary and traces' : 'Both traces') + ' match the file. Captured as ' + stop.n + '.');
  }


  // The stops of the open diagram. They stay while the page does, also with the panel closed or another diagram open.
  _trailOf() {
    const all = this._trails || (this._trails = new Map());
    if (!all.has(this._doc)) all.set(this._doc, { stops: [], count: 0 });
    return all.get(this._doc);
  }

  // ── Undo ──
  _noteAs() { const k = this._knob; k.noted = { tried: new Map(k.tried), put: k.put, blend: k.blend && { pair: k.blend, percent: k.blend.percent } }; }

  _note() {
    const k = this._knob, { tried, put } = k.noted;
    if (k.drag || sameTurns(tried, k.tried)) return;
    k.past.push({ tried, put, blend: k.noted.blend, says: this._turnSays(tried, k.tried), at: performance.now() });
    if (k.past.length > 60) k.past.shift();
    this._noteAs();
    this._sayTrail('');   // what it said was about what was there before
  }

  _turnSays(from, to) {
    const { all } = this._knob, refs = [...new Set([...from.keys(), ...to.keys()])].filter(ref => all.has(ref) && from.get(ref)?.value !== to.get(ref)?.value), read = (tried, ref) => fmtStat(tried.get(ref)?.value ?? all.get(ref).value);
    if (refs.length > 1) return to.size ? `${refs.length} settings` : 'All back';
    return refs.length ? `${all.get(refs[0]).name}, ${all.get(refs[0]).label} ${read(from, refs[0])} → ${read(to, refs[0])}` : '';
  }

  // A turn: only what was turned goes back. A recall: everything does, as it was before it.
  // Turns that the model has overtaken meanwhile, such as one of a deleted node, are passed over.
  _undoTurn() {
    const k = this._knob;
    let e;
    while ((e = k.past.pop())) {
      if (e.routes) {
        if (k.modelKey !== e.model) continue;
        this._patchSet(e.routes);
        this._refreshKnob();
        break;
      }
      if (e.whole) {
        if (e.model !== k.modelKey && (e.whole.routes.length || e.whole.patchOpen || e.whole.routeTargets?.size || e.whole.grid?.boundary)) continue;
        if (e.whole.lens && !this._readingFor(e.whole)) {
          this._showTrail();
          return this._sayTrail('Lens reading unavailable. Nothing changed');
        }
        this._restore(e.whole);
        break;
      }
      const tried = new Map([...e.tried].filter(([ref, t]) => { const x = k.all.get(ref); return x && x.value !== t.value; }));
      if (sameTurns(tried, k.tried)) continue;
      Object.assign(k, { tried, put: e.put });
      if (e.blend && e.blend.pair === k.blend) k.blend.percent = e.blend.percent;
      this._noteAs();
      k.restoreGap = e.discovery;
      this._refreshKnob();
      break;
    }
    this._sayTrail(e ? `Undone: ${e.says}` : 'Nothing left to undo');
    this._showTrail();
    if (!k.past.length) document.getElementById('knob-range').focus();   // the button is off now
  }

  // ── The whole experiment ──
  // Keep the selected boundary and completed refinements, never a grid
  // cache or pending job. Brackets are immutable; Wider pops the array.
  _boundaryStop(m) {
    const impact = m?.impact;
    if (impact?.restore) return impact.restore;
    if (!impact?.active) return null;
    const { from, to, baseline, by, step, watch, measure, active, intervals } = impact;
    const save = s => ({ row:s.row, history:s.history.slice() });
    const others = [...intervals.values()].filter(s => s !== active && s.history.length > 1)
      .sort((a,b) => a.row - b.row || a.history[0].lo - b.history[0].lo);
    return { from, to, baseline, by, step, watch, measure, selected:save(active), others:others.map(save) };
  }

  _experiment() {
    const k = this._knob, r = this._activeLens();
    return {
      id: k.id, key: k.key, tried: [...k.tried.values()], pins: [...k.pins.values()], put: k.put, watch: k.watch, measure: k.measure || '',
      // Save stop numbers, not a mutable slider or a recursive copy of earlier experiments.
      blend: k.blending && k.blend?.inputs ? { a:k.blend.a.n, b:k.blend.b.n, percent:k.blend.percent } : null,
      countBy: document.getElementById('knob-count').value, marks: this._marksOn(),
      patchOpen: !!k.patchOpen, routeId: k.routeId, routeTargets: k.routeTargets, fieldMode: this._fieldMode || 'reach',
      routes: k.routes || [], steps: k.steps, at: k.at ?? null, jumps: [...k.jumps],
      flow: this._flowOn(), wire: k.wire ?? null, map: this._mapOn(), two: k.two && { id: k.two.id, key: k.two.key },
      // An inspection is not a turn. Keep its coordinates, never a transient hover or a copy of a forgotten run.
      lens: r ? { id:r.id, step:r.step, second:k.lensB ?? null, family:k.family || null, whatIf:k.whatIf ?? null, ifPreview:k.ifPreview ?? null, prediction:k.prediction || null, shift:k.lensShift || '', hold:k.lensHold || '', side:k.lensSide || '', overview:!!k.lensLoop && !!k.loopOverview, loop:k.lensSide === 'both' ? k.lensLoop || null : null, intervals:k.lensSide === 'both' && !!k.lensIntervals, probe:k.lensSide === 'both' ? k.lensProbe || null : null, back:k.lensSide ? k.lensReturn || null : null, byPath:!!k.byPath, openedMap:!!k.lensOpenedMap, inspect:k.inspect?.slice() || null } : null,
      grid: k.map && { cols: k.map.cols, rows: k.map.rows, boundary: this._boundaryStop(k.map) },
    };
  }

  _readingFor(e) {
    const k = this._knob;
    return e.lens && k.trail.readings?.find(r => r.id === e.lens.id && r.model === k.modelKey && r.watch === e.watch && (r.measure || '') === (e.measure || ''));
  }

  _restore(e) {
    this._playField(false);
    const k = this._knob, $ = i => document.getElementById(i), byRef = list => new Map(list.map(t => [this._knobRef(t), t])), was = k.id;
    // Before a recall there can be an item that was deleted since. Then what is on the slider or watched now stays.
    if (knobsOf(this.diagram, e.id).length) Object.assign(k, { id: e.id, key: e.key });
    if (this.diagram.nodes.has(e.watch)) k.watch = e.watch;
    k.measure = e.measure || '';
    k.inspections = null;
    Object.assign(k, { tried: byRef(e.tried), pins: byRef(e.pins), put: e.put, at: e.at, jumps: [...e.jumps], wire: e.wire, two: e.two, flow: null, point: null, hover: null, held: null, cell: null, peek: null });
    Object.assign(k, { patchOpen: e.patchOpen, routeId: e.routeId, routeTargets: e.routeTargets, routeCandidate: null });
    const endpoint = n => k.trail.stops.find(s => s.kept && s.model === k.modelKey && s.n === n);
    if (e.blend) {
      k.blend = { a:endpoint(e.blend.a), b:endpoint(e.blend.b), percent:e.blend.percent };
      k.directA = null;
    } else if (e.bank) {
      k.blend = e.bank.pair;
      k.directA = e.bank.first;
    }
    k.blending = !!e.blend;
    k.response = null;
    this._fieldMode = e.fieldMode;
    $('knob-count').value = e.countBy;
    $('knob-marks').setAttribute('aria-pressed', String(e.marks));
    this._patchSet(e.routes || []);
    Object.assign(k, { lens:this._readingFor(e) || null, family:e.lens?.family || null, whatIf:e.lens?.whatIf ?? null, ifPreview:e.lens?.ifPreview ?? null, prediction:e.lens?.prediction || null, lensShift:e.lens?.shift || '', lensHold:e.lens?.hold || '', lensSide:e.lens?.side || '', loopOverview:!!e.lens?.overview, lensLoop:e.lens?.loop || null, loopStart:null, lensIntervals:!!e.lens?.intervals, lensReturn:e.lens?.back || null, lensProbe:e.lens?.probe || null, byPath:!!e.lens?.byPath, lensB:e.lens?.second ?? null, lensOpenedMap:!!e.lens?.openedMap, lensCursor:null, inspect:null });
    if (e.grid) k.map = { ...e.grid, restoreInspect:e.lens?.inspect, key: null, axes: this._mapAxes(e.steps, e, e.two), runs: new Map() };   // the same cells
    if (k.steps !== e.steps) { $('knob-steps').value = String(e.steps); k.before = null; }
    $('knob-flow-on').setAttribute('aria-pressed', String(e.flow));
    $('knob-map-on').setAttribute('aria-pressed', String(e.map));
    this._noteAs();
    this._refreshKnob();
    this._pointKnob(null);
    if (k.id !== was) this._selectKnob();
  }

  // ── The trail ──
  // Two keys: what was played, and everything that is looked at. A stop with the first is not added again. The model
  // is not in them but compared first: it can be long, and these are made on every move of the mouse.
  _playedKey(e) { return JSON.stringify([e.steps, e.routes, e.tried.map(t => [t.id, t.key, t.value]).sort()]); }
  _wholeKey(e) { return JSON.stringify([this._playedKey(e), e.id, e.key, e.pins.map(p => this._knobRef(p)).sort(), e.watch, e.measure || '', e.at, e.fieldMode, e.countBy, e.marks, e.lens, e.blend,
    e.patchOpen && [e.routeId, e.routeTargets?.get(e.routeId)], e.flow && (e.wire ?? this._flowWire()), e.map && [e.two, e.grid?.cols, e.grid?.rows, e.grid?.boundary],
    // Back is part of an explicit capture, even while Flow is hidden. Automatic stops still use _playedKey.
    e.jumps.map(j => [j.at, j.watch, j.wire, !!j.automatic])]); }

  // The stops of the model as it is now with this key.
  _stopsWith(key, value) { const { trail, modelKey } = this._knob; return trail.stops.filter(s => s.model === modelKey && s[key] === value); }

  // A pause after a turn that has been played makes a stop. Going on turning puts it off.
  _settle() {
    const k = this._knob;
    clearTimeout(k.settling);
    k.settling = setTimeout(() => {
      if (this._knob !== k || k.drag || (!k.routeKey && !k.tried.size) || !this._played()) return;
      const e = this._experiment();
      if (this._stopsWith('played', this._playedKey(e)).length) return;
      const stop = this._addStop(e);
      this._sayTrail(`${stop.n}. ${stop.says}`, 'quietly');
    }, 400);
  }

  _played() { const k = this._knob; return !!(k.before && k.after && k.played === k.value); }

  _addStop(e, kept = false) {
    const { trail, modelKey } = this._knob, stop = { n: ++trail.count, model: modelKey, e, kept, played: this._playedKey(e), whole: this._wholeKey(e), ...this._describeStop(e) };
    trail.stops.push(stop);
    // The last 20 it made by itself. Captured ones all stay.
    const own = trail.stops.filter(s => !s.kept);
    if (own.length > 20) trail.stops.splice(trail.stops.indexOf(own[0]), 1);
    this._showTrail();
    return stop;
  }

  // What was turned and what the watched node read, both from the runs on screen now.
  _describeStop(e) {
    const k = this._knob, { before: a, after: b } = k, n = this.diagram.nodes.get(e.watch), turned = e.tried.map(t => { const x = k.all.get(this._knobRef(t)); return `${x.name}, ${x.label} ${this._knobText(x,x.value)} → ${this._knobText(x,t.value)}`; });
    const step = t => Math.min(e.at ?? t.last, t.last), read = t => fmtStat(traceSeries(t,e.watch,e.measure)[step(t)]), said = f => (a === b || f(a) === f(b) ? f(a) : `${f(a)} → ${f(b)}`);
    const label = id => this.diagram.nodes.get(id)?.label || this.diagram.nodes.get(id)?.type || '?';
    const link = e.patchOpen && (this.diagram.connections.get(e.routeId) || e.routes.find(r=>r.id === e.routeId));
    const target = e.routeTargets?.get(e.routeId);
    const detail = link ? ['Inspect ' + label(link.sourceId) + ' → ' + label(link.targetId) +
      (target ? ' vs ' + label(target) : '')] : [];
    const back = e.jumps.at(-1);
    if (back) {
      const wire = this.diagram.connections.get(back.wire) || e.routes.find(r => r.id === back.wire && r.add);
      detail.push('Back to ' + label(back.watch) + (back.at == null ? '' : ' at step ' + back.at) +
        (wire ? ' · ' + label(wire.sourceId) + ' → ' + label(wire.targetId) : '') +
        (e.jumps.length > 1 ? ' · ' + e.jumps.length + ' jumps' : ''));
    }
    const boundary = e.grid?.boundary;
    let edge = null;
    if (boundary) {
      const { row, history } = boundary.selected, { lo, hi } = history.at(-1);
      const rowText = v => this._knobText(e.two,v);
      // Ends as exact as beside the map: rounded, two narrow intervals could read the same.
      const end = (v, compact) => v === 0 ? this._knobText(e,v,compact) : String(v);
      const text = 'Boundary row ' + rowText(row) + ' vs ' + rowText(boundary.baseline) + ', ' + end(lo) + '–' + end(hi);
      detail.push(text);
      // With the map closed the boundary is not what was looked at.
      if (e.map) edge = { says: text, name: 'row ' + this._knobText(e.two,row,true), values: end(lo,true) + '–' + end(hi,true) };
    }
    if (e.blend) detail.push('Blend ' + e.blend.a + ' → ' + e.blend.b + ' · ' +
      (e.blend.percent == null ? 'Custom' : e.blend.percent + '% B'));
    if (e.lens?.prediction) detail.push('Pinned ' + e.lens.prediction.label + ' → ' + e.lens.prediction.value);
    if (e.lens?.ifPreview != null) detail.push('Preview ' + e.lens.ifPreview);
    if (e.lens?.whatIf != null) detail.push('What if ' + e.lens.whatIf + ' at step ' + e.lens.step);
    if (e.lens && e.grid && (e.grid.cols.length > 5 || e.grid.rows.length > 5))
      detail.push('Map ' + e.grid.cols.length + ' × ' + e.grid.rows.length);
    if (e.lens) detail.push('Lens · ' + (e.lens.byPath ? 'whole run' : e.lens.second != null ? 'steps ' + e.lens.step + ' & ' + e.lens.second : 'step ' + e.lens.step) +
      (e.lens.hold ? ' · held ' + e.lens.hold : '') + (e.lens.shift ? ' · nudge ' + e.lens.shift : '') + (e.lens.family ? ' ×' + e.lens.family.distance + (e.lens.family.strip ? ' · extended' : '') + (e.lens.family.filters.length ? ' · group of ' + e.lens.family.filters.at(-1).ids.length : '') : '') + (e.lens.loop ? ' · loop ' + e.lens.loop.join('–') : '') + (e.lens.probe ? ' · tracing ' + label(e.lens.probe) : '') + (e.lens.side ? ' · preview ' + e.lens.side : '') + (e.lens.inspect ? ' · inspecting ' + e.lens.inspect.join(' × ') : ''));
    const name = this._readingName(e.watch,e.measure), moved = said(read), result = `${name} ${moved}`, at = said(step);
    const says = [`${result} at step ${at}`, [...turned, ...(e.routes || []).map(t => t.add ? 'Link added' : t.targetId ? 'Link redirected' : 'Link cut')].join(', ') || 'As in the model', ...detail, ...(e.flow ? ['Compare flow'] : []), ...(e.map ? ['Map'] : [])].join('. ');
    return { says, reading: `${result} · t${at}`, name, values: `${moved} · t${at}`, edge };
  }

  // The step pointed at on the way to the button is part of it.
  _capture() {
    if (this._knob.lensLoop) this._playField(false);
    const k = this._knob, e = { ...this._experiment(), at: k.at ?? k.held ?? null }, whole = this._wholeKey(e), same = this._stopsWith('whole', whole), kept = same.find(s => s.kept), stop = kept || same[0] || this._addStop(e, true);
    stop.kept = true;
    this._showTrail();
    this._sayTrail(`${kept ? 'Already captured' : 'Captured'} as ${stop.n}. ${stop.says}`);
    return stop;
  }

  _goToStop(stop) {
    const k = this._knob;
    if (stop.model !== k.modelKey) return this._sayTrail(`${stop.n} is from another version of the model. Nothing changed`);
    if (stop.e.lens && !this._readingFor(stop.e)) return this._sayTrail('Lens reading forgotten. Nothing changed');
    const now = this._experiment();
    if (this._wholeKey(now) !== stop.whole) {
      if (!now.blend) now.bank = { pair:k.blend, first:k.directA };
      k.past.push({ whole: now, model: k.modelKey, says: `going to ${stop.n}` });
      if (k.past.length > 60) k.past.shift();
      this._restore({ ...stop.e, put: k.put });
    }
    this._showTrail();
    if (stop.e.blend) document.getElementById('knob-blend-range').focus({preventScroll:true});
    if (stop.e.lens) document.getElementById('knob-map').scrollIntoView({ block:'nearest' });
    this._sayTrail(`Recalled ${stop.n}. ${stop.says}`);
  }

  // What is said stays until something else is. Pointing at a stop says that one meanwhile ('passing'): the stop itself
  // is read out then. A stop made by itself is not read out either ('quietly'): the chart just was.
  _sayTrail(text, how = '') {
    const k = this._knob, p = document.getElementById('knob-trail-said');
    text ||= k.trail.stops.length ? '' : 'No stops yet';
    if (how !== 'passing') k.trailSaid = text;
    p.setAttribute('aria-live', how ? 'off' : 'polite');
    this._write(p, text);
    p.title = text;
  }

  // A capture keeps the whole question. A blend takes only the numeric inputs;
  // the listener, clock, wires and pins belong to the person turning the slider.
  _blendTurns(pair, percent) {
    const k = this._knob, out = new Map(k.tried);
    // The union of A and B is the control bank. A third setting is still playable.
    for (const ref of pair.inputs.keys()) out.delete(ref);
    if (percent === 0 || percent === 100) {
      for (const t of (percent ? pair.b : pair.a).e.tried) out.set(this._knobRef(t), t);
      return out;
    }
    for (const [ref, [a, b]] of pair.inputs) {
      const x = k.all.get(ref), raw = a + (b - a) * percent / 100;
      const rounded = WIRE_KNOBS.includes(x.key) ? Number(raw.toPrecision(12)) : Math.round(raw);
      const value = a === b ? a : Math.max(Math.min(a, b), Math.min(Math.max(a, b), rounded));
      if (value !== x.value) out.set(ref, { id: x.id, key: x.key, value });
    }
    return out;
  }

  _showBlend() {
    const k = this._knob, $ = i => document.getElementById(i), toggle = $('knob-blend-toggle');
    const stops = k.trail.stops.filter(s => s.kept && s.model === k.modelKey);
    const key = s => JSON.stringify(s.e.tried.map(t => [t.id, t.key, t.value]).sort());
    // Explicit endpoints are captures, not a second store of input values.
    if (k.directA && !stops.includes(k.directA)) k.directA = null;
    const first = k.directA, ready = this._played();
    // One action beside each saved reading: choose A, then B. The reading itself always recalls.
    const from = first && key(first);
    for (const li of $('knob-stops').children) {
      const stop = li.stop, pick = li.lastChild;
      const visible = this._fieldOn() && stop.kept && stop.model === k.modelKey && (!stop.e.lens || this._readingFor(stop.e));
      pick.hidden = !visible;
      if (!visible) continue;
      const selected = first === stop, side = first && !selected ? 'B' : 'A';
      this._write(pick, side);
      pick.disabled = side === 'B' && key(stop) === from;
      const action = selected ? 'Cancel A' : pick.disabled ? 'Same numeric settings as A' : 'Use as ' + side;
      const label = action + ' · Capture ' + stop.n + ' · ' + stop.reading;
      if (pick.title !== label) {
        pick.title = label;
        pick.setAttribute('aria-label', label);
      }
      if (side === 'A') pick.setAttribute('aria-pressed', String(selected));
      else pick.removeAttribute('aria-pressed');
    }
    const different = first && key(first) !== key({e:{tried:[...k.tried.values()]}});
    $('field-a').disabled = !ready;
    this._write($('field-a'),first ? 'A · ' + first.n : 'Set A');
    $('field-a').title = first ? 'Replace A with the current settings' : 'Capture current settings as the start of a blend';
    $('field-b').disabled = !ready || !different;
    $('field-b').title = !first ? 'Set A first' : !different ? 'Change a numeric setting to set B' : 'Set B and blend the two settings';
    const a = stops.find(s => s === k.blend?.a) || stops.at(-2);
    const left = a && key(a), options = a ? stops.filter(s => key(s) !== left) : [];
    const b = options.find(s => s === k.blend?.b) || options.at(-1);
    if (!b) { k.blending = false; k.blend = null; }
    const open = !!k.blending;
    $('knob-capture').title = !b && stops.length ? 'Capture a different setting to unlock Blend' : 'Keep this experiment as a stop, with the node and the step you look at';
    toggle.hidden = !b;
    $('knob-trail-label').hidden = !!b;
    $('knob-stops').hidden = open;
    $('knob-blend').hidden = !open;
    toggle.setAttribute('aria-pressed', String(open));
    this._write(toggle, open ? 'Trail' : 'A/B Blend');
    if (!open) { this._blendResponse(null); return; }

    let pair = k.blend;
    if (!pair?.inputs || pair.a !== a || pair.b !== b) {
      const inputs = new Map();
      for (const [i, stop] of [a, b].entries()) for (const t of stop.e.tried) {
        const ref = this._knobRef(t), base = k.all.get(ref).value;
        if (!inputs.has(ref)) inputs.set(ref, [base, base]);
        inputs.get(ref)[i] = t.value;
      }
      const percent = pair?.a === a && pair?.b === b ? pair.percent ?? null : 0;
      k.blend = pair = { a, b, inputs, percent };
    }
    if (pair.count !== stops.length || $('knob-a').value !== String(a.n) || $('knob-b').value !== String(b.n)) {
      for (const [side, choices] of [['a', stops], ['b', options]]) {
        const menu = $('knob-' + side);
        menu.replaceChildren(...choices.map(s => {
          const item = new Option(side.toUpperCase() + ' ' + s.n, s.n, false, s === pair[side]);
          item.title = s.says;
          return item;
        }));
        menu.title = pair[side].says;
      }
      pair.count = stops.length;
    }
    const range = $('knob-blend-range');
    const at = n => sameTurns(k.tried, this._blendTurns(pair, n));
    if (pair.percent === null || !at(pair.percent)) pair.percent = at(0) ? 0 : at(100) ? 100 : null;
    // Rounded settings can represent several slider positions. Keep the actual one for Undo.
    if (!k.drag && sameTurns(k.noted.tried, k.tried)) k.noted.blend = { pair, percent: pair.percent };
    const text = pair.percent === null ? 'Custom' : pair.percent + '% B';
    range.value = String(pair.percent ?? 50);
    range.setAttribute('aria-valuetext', text);
    this._write($('knob-percent'), text);
    this._blendResponse(pair);
  }

  // Trace each distinct setting once. A move along this blend reuses the bank;
  // changing a third input, the route, horizon or model invalidates it.
  _blendResponse(pair) {
    const k = this._knob, strip = document.getElementById('blend-strip'), label = document.getElementById('blend-reading');
    const enabled = pair && this._fieldOn() && !this._slim(k.steps);
    strip.hidden = label.hidden = !enabled;
    if (!enabled) { k.response = null; return; }
    const other = [...k.tried].filter(([ref]) => !pair.inputs.has(ref));
    const key = JSON.stringify([k.steps, k.routeKey, other]);
    if (k.response?.pair !== pair || k.response.key !== key || k.response.model !== k.modelKey) {
      const bank = k.response = { pair, key, model:k.modelKey, runs:Array(101).fill(null), peek:null };
      strip.replaceChildren(...bank.runs.map(() => document.createElement('i')));
      const cut = new Set((k.routes || []).filter(t => t.targetId === null).map(t => t.id));
      const base = this._patchBase(k.base), steps = k.steps, groups = new Map();
      for (let n = 0; n <= 100; n++) {
        const turns = [...this._blendTurns(pair,n).values()].filter(t => !cut.has(t.id));
        const id = JSON.stringify(turns);
        if (!groups.has(id)) groups.set(id, { turns, positions:[] });
        groups.get(id).positions.push(n);
      }
      const queue = [...groups.values()];
      let run, group;
      const measure = () => {
        if (this._knob !== k || k.response !== bank) return;
        const until = performance.now() + 6;
        while (performance.now() < until && (run || queue.length)) {
          if (!run) {
            group = queue.shift();
            run = traceRun(base, null, null, steps, null, group.turns, null, true);
          }
          const part = run.next();
          if (!part.done) continue;
          for (const n of group.positions) bank.runs[n] = part.value;
          run = null;
        }
        if (run || queue.length) return setTimeout(measure, 0);
        bank.ready = true;
        this._drawResponse();
      };
      setTimeout(measure, 0);
    }
    this._drawResponse();
  }

  _drawResponse() {
    const k = this._knob, bank = k.response, strip = document.getElementById('blend-strip'), label = document.getElementById('blend-reading');
    strip.setAttribute('aria-busy', String(!bank.ready));
    if (!bank.ready) return this._write(label, 'Measuring A → B…');
    const step = this._lookedAt(), p = bank.peek ?? bank.pair.percent;
    const key = [k.watch, k.measure, step, p, bank.peek, bank.pair.percent].join();
    if (key === bank.paint) return;
    bank.paint = key;
    const values = bank.runs.map(r => this._reading(r)?.[step ?? r.last]);
    const valid = values.filter(Number.isFinite), lo = Math.min(...valid), hi = Math.max(...valid);
    values.forEach((v,n) => {
      const bar = strip.children[n];
      bar.style.height = !Number.isFinite(v) ? '0' : (3 + (hi === lo ? 8 : 19*(v-lo)/(hi-lo))) + 'px';
      bar.className = n === bank.peek ? 'peek' : n === bank.pair.percent ? 'at' : '';
    });
    const name = this._readingName() || 'Reading';
    const value = n => Number.isFinite(values[n]) ? fmtStat(values[n]) : 'n/a';
    const now = p == null ? 'Custom' : (bank.peek == null ? '' : 'Peek ') + p + '% B: ' + value(p);
    const span = valid.length ? fmtStat(lo) + '–' + fmtStat(hi) : 'No readings';
    // The mix is what the hand is on, so that reading stands out between the two ends.
    const mix = Object.assign(document.createElement('b'), { textContent: now });
    const [who, readings] = this._named(name, (step == null ? ' · end' : ' · t' + step) + '   A: ' + value(0) + '  ·  ');
    readings.append(mix, '  ·  B: ' + value(100) + '   |   ' + span);
    label.replaceChildren(who, readings);
    label.title = label.textContent;
  }

  _bindResponse() {
    const strip = document.getElementById('blend-strip'), range = document.getElementById('knob-blend-range');
    strip.title = 'Height: watched reading. Hover to compare with staged settings. Click to stage.';
    range.title = 'Shift + ←/→ to preview, Enter to stage, Escape to cancel';
    const position = e => {
      const r = strip.getBoundingClientRect();
      return Math.max(0, Math.min(100, Math.floor(101*(e.clientX-r.left)/r.width)));
    };
    const peek = n => {
      const bank = this._knob?.response;
      if (!bank?.ready || n === bank.peek || (n != null && !this._played())) return;
      bank.peek = n;
      this._drawResponse();
      this._drawKnob();
    };
    const stage = n => {
      if (!this._knob?.response?.ready) return;
      peek(null);
      range.value = String(n);
      range.dispatchEvent(new Event('input',{bubbles:true}));
      range.focus({preventScroll:true});
    };
    strip.onpointermove = e => peek(position(e));
    strip.onpointerleave = strip.onpointercancel = range.onblur = () => peek(null);
    strip.onclick = e => stage(position(e));
    range.addEventListener('input', () => peek(null));
    range.addEventListener('keydown', e => {
      const bank = this._knob?.response;
      if (!bank?.ready) return;
      if (e.shiftKey && ['ArrowLeft','ArrowRight'].includes(e.key)) {
        peek(Math.min(100, Math.max(0, (bank.peek ?? range.valueAsNumber) + (e.key === 'ArrowLeft' ? -1 : 1))));
      } else if (bank.peek != null && e.key === 'Escape') peek(null);
      else if (bank.peek != null && e.key === 'Enter') stage(bank.peek);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    });
  }

  _blendFromStops(a, b) {
    const k = this._knob;
    k.blend = { a, b };
    k.directA = null;
    k.blending = true;
    k.inSight = null;
    if (this._pocket) this._pocketTo('evidence'); else if (this._tab !== 'mixer') this._dockTab('mixer');
    this._showTrail();
    this._sayTrail('A · ' + a.n + ' → B · ' + b.n + ' · Numeric settings only. Wiring stays fixed.');
    document.getElementById('knob-blend-range').focus({preventScroll:true});
  }

  _bindBlend() {
    const $ = i => document.getElementById(i);
    $('field-pin').onclick = () => {
      $('knob-pin').click();
      if (!this._pocket && this._tab !== 'mixer') this._dockTab('mixer');
    };
    $('field-a').onclick = () => {
      const k = this._knob;
      if (!this._played()) return;
      k.directA = this._capture();
      if (!this._pocket && this._tab !== 'mixer') this._dockTab('mixer');
      k.blending = false;
      this._showTrail();
      this._sayTrail('A · ' + k.directA.n + ' kept. Change a numeric setting, then Set B.');
    };
    $('field-b').onclick = () => {
      const k = this._knob, a = k.directA;
      if (!a || a.model !== k.modelKey || !this._played() || $('field-b').disabled) return;
      this._blendFromStops(a, this._capture());
    };
    $('knob-blend-toggle').onclick = () => {
      const k = this._knob;
      k.blending = !k.blending;
      k.inSight = null;
      this._showTrail();
    };
    for (const side of ['a', 'b']) $('knob-' + side).onchange = e => {
      const k = this._knob, n = Number(e.target.value);
      const stop = k.trail.stops.find(s => s.kept && s.n === n && s.model === k.modelKey);
      if (!stop) return;
      const { a, b } = k.blend;
      const sameInputs = stop.e.tried.length === b.e.tried.length && stop.e.tried.every(t =>
        b.e.tried.some(u => this._knobRef(t) === this._knobRef(u) && t.value === u.value));
      k.blend = side === 'a' ? { a: stop, b: sameInputs ? a : b } : { a, b: stop };
      this._showBlend();
    };
    $('knob-blend-range').oninput = e => {
      const k = this._knob, pair = k?.blend;
      if (!pair || !k.blending || k.drag?.off) return;
      pair.percent = e.target.valueAsNumber;
      const tried = this._blendTurns(pair, pair.percent);
      if (sameTurns(tried, k.tried)) return this._showBlend();
      k.tried = tried;
      this._refreshKnob();
    };
  }

  _showTrail() {
    const k = this._knob, $ = i => document.getElementById(i), { stops } = k.trail, e = this._experiment(), whole = this._wholeKey(e), played = this._playedKey(e), list = $('knob-stops'), last = k.past.at(-1);
    const old = new Map([...list.children].map(li => [li.stop, li])), rows = stops.map(s => old.get(s) || this._stopRow(s));
    for (const [s, li] of old) if (!stops.includes(s)) li.remove();
    rows.forEach((li, i) => {
      if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null);
      const s = li.stop, b = li.firstChild, other = s.model !== k.modelKey, here = !other && s.whole === whole, like = !other && !here && s.played === played;
      const missing = !!s.e.lens && !this._readingFor(s.e);
      b.classList.toggle('kept', s.kept);
      b.classList.toggle('like', like);
      b.setAttribute('aria-current', String(here));
      b.setAttribute('aria-disabled', String(other || missing));
      // A captured boundary says its row and interval first: the line is cut at the end, and the rest can be the same.
      const edge = s.kept && s.edge, says = edge ? s.says.replace('. ' + edge.says, '') : s.says;
      const label = `${edge ? edge.says + '. ' : ''}${s.kept ? 'Captured ' : ''}${s.n}${other ? ', other version of the model' : missing ? ', Lens reading forgotten' : like ? ', same changes as now' : ''}. ${says}`;
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
    });
    this._showBlend();
    $('knob-capture').disabled = !this._played();
    $('knob-undo').disabled = !last;
    this._write($('knob-undo'), last?.whole ? 'Undo recall' : last?.routes ? 'Undo patch' : last?.discovery ? 'Undo pair' : 'Undo turn');
    $('knob-undo').title = last ? `Undo ${last.says}. The model stays as it is.` : 'Undo what you turned here, not the model';
    $('knob-unstay').hidden = k.at == null;
    this._write($('knob-unstay').firstChild, `Step ${k.at}`);
    this._sightStop();   // last: the buttons beside the list take their room first
  }

  // Where it is now is in sight, without moving the panel. Whole if it fits, else from its number on.
  _sightStop(resized = false) {
    const k = this._knob, list = document.getElementById('knob-stops'), rows = [...list.children];
    const at = rows.find(li => li.firstChild.getAttribute('aria-current') === 'true') || rows.findLast(li => li.firstChild.classList.contains('like'));
    if (!k || !at || !list.clientWidth || (!resized && k.inSight === at)) return;
    k.inSight = at;
    if (at.offsetLeft < list.scrollLeft || at.offsetLeft + at.offsetWidth > list.scrollLeft + list.clientWidth)
      list.scrollLeft = at.offsetLeft - Math.max(0, (list.clientWidth - at.offsetWidth) / 2);
  }

  _stopRow(stop) {
    const li = document.createElement('li'), b = Object.assign(document.createElement('button'), { className: 'btn', textContent: stop.n });
    // Recognize a capture without hovering; keep its number and full accessible description.
    const percent = stop.e.blend?.percent;
    b.dataset.reading = percent == null ? stop.reading : percent + '% · ' + stop.reading;
    // The same for the eye in two parts, so a long name is cut and its numbers are not.
    // A boundary shows its row and interval instead: several of them often share one reading.
    const shown = stop.edge || stop;
    b.dataset.name = shown.name;
    b.dataset.values = (percent == null ? '' : percent + '% · ') + shown.values;
    b.classList.toggle('trail-edge', !!stop.edge);
    li.stop = stop;
    b.onclick = () => this._goToStop(stop);
    b.onpointerenter = b.onfocus = () => this._sayTrail(b.getAttribute('aria-label'), 'passing');
    b.onpointerleave = b.onblur = () => { if (this._knob) this._sayTrail(this._knob.trailSaid, 'passing'); };
    const pick = Object.assign(document.createElement('button'), { className:'trail-endpoint', hidden:true });
    pick.onclick = () => {
      const k = this._knob;
      if (pick.disabled || pick.hidden || stop.model !== k.modelKey) return;
      if (k.directA && k.directA !== stop) return this._blendFromStops(k.directA, stop);
      k.directA = k.directA ? null : stop;
      this._showTrail();
      this._sayTrail(k.directA ? 'A · ' + stop.n + ' kept. Choose B on another capture or turn a setting and Set B.' : 'A cleared. Captures unchanged.');
    };
    li.append(b, pick);
    return li;
  }

  // ── The slider held ──
  // From press to release, by mouse, finger or a key held down, is one edit.
  _letGo() {
    const k = this._knob;
    if (!k?.drag) return;
    k.drag = null;
    this._showKnob();
    if (this._fieldOn()) this._drawMeters();
    this._note();
    this._settle();
    this._showTrail();
    // The window got another size meanwhile. Not before the browser is done with the release.
    if (this._roomPending) setTimeout(() => this._syncWide());
  }

  // Back to where the drag began. The browser goes on dragging: its input is ignored until the button is up.
  _dropDrag() {
    const k = this._knob, { tried, put } = k.noted;
    k.drag.off = true;
    Object.assign(k, { tried: new Map(tried), put });
    this._refreshKnob();
  }

  _isHeld(by) { return this._knob?.drag?.by === by; }

  _release() { const { drag } = this._knob; if (drag.off) setTimeout(() => { if (this._knob?.drag === drag) this._letGo(); }); else this._letGo(); }   // one more input can follow the release

  // A slider whose drag or held key is one edit: the one of the panel, and one in each strip of the mixer. `first` runs before it.
  _holdable(range, first = () => {}) {
    range.addEventListener('pointerdown', e => { if (e.button) return; this._letGo(); first(); this._knob.drag = { by: 'pointer', id: e.pointerId }; });
    range.addEventListener('change', () => { if (this._isHeld('pointer')) this._release(); });
    range.addEventListener('keydown', e => { if (/^(Arrow|Page|Home|End)/.test(e.key) && !this._knob.drag) { first(); this._knob.drag = { by: 'key' }; } });
    for (const type of ['keyup', 'blur']) range.addEventListener(type, () => { if (this._isHeld('key')) this._letGo(); });
  }

  _bindTrail() {
    const $ = i => document.getElementById(i), range = $('knob-range'), held = by => this._isHeld(by), up = () => this._release(), ours = e => held('pointer') && this._knob.drag.id === e.pointerId;   // not another finger
    this._bindResponse();
    this._bindBlend();
    // A narrower window or another button beside the list can cut off the stop that is current.
    new ResizeObserver(() => this._sightStop(true)).observe($('knob-stops'));
    this._holdable($('knob-blend-range'));
    this._holdable(range);
    document.addEventListener('pointerup', e => { if (ours(e)) up(); }, true);
    document.addEventListener('pointercancel', e => { if (ours(e)) { this._dropDrag(); up(); } }, true);
    // The keyboard can be anywhere: Safari does not focus a slider that is dragged.
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && held('pointer')) { e.preventDefault(); e.stopImmediatePropagation(); if (!this._knob.drag.off) this._dropDrag(); } }, true);
    $('knob-undo').onclick = () => this._undoTurn();
    $('knob-capture').onclick = () => {
      const k = this._knob;
      const stop = this._capture();
      if (k.blending && this._fieldOn()) {
        k.blending = false;
        k.inSight = null;
        this._showTrail();
        const row = [...$('knob-stops').children].find(li => li.stop === stop);
        row?.firstChild.focus();
      }
    };
    $('knob-unstay').onclick = () => { this._stayAt(null); $('knob-capture').focus(); };
  }
}
App._mixin(AppTrail);
