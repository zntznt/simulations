// Open one run of a batch: the same model and the same luck, played on a canvas of its
// own (TrialReplay in engine.js). It has its own diagram, engine and renderer, so
// nothing here can touch the user's model, its history or the batch result below it.

// Unlike traceRun (from reset, with a Play press), a batch trial uses doStep
// alone. Verify the checkpoint against an independent replay before trying
// edits. Cancellation drops the generator; only a complete check is cached.
function* replayComparison(c, edits) {
  const { run, at } = c;
  const fork = () => {
    const e = new SimEngine(new Diagram()), seq = _idSeq;
    try { e.restoreState(c.state); } finally { _idSeq = seq; }
    // The built-in clock flag isn't serialized in a checkpoint.
    e._stepBuiltin = run.engine._stepBuiltin;
    e.why = new Map();
    return e;
  };
  const measure = e => {
    let amounts;
    e.onStep = (_, fired, transfers) => {
      amounts = new Map();
      for (const { connId, amount } of transfers)
        amounts.set(connId, (amounts.get(connId) || 0) + amount);
    };
    return row => row.wire ? amounts.get(row.id) || 0 : e.diagram.nodes.get(row.id).chartValue;
  };
  if (!c.original) {
    // Keep the canvas pinned. For another start, checkpoint the independent
    // replay at the end of the last unchanged step, not the visible cursor.
    const pinned = at === run.engine.step;
    if (pinned) c.state = run.engine.captureState();
    const rows = [];
    for (const w of run.diagram.connections.values()) {
      if (w.type === ConnectionType.RESOURCE) rows.push({ id: w.id, wire: true, a: [] });
    }
    for (const n of run.res.nodes) rows.push({ id: n.id, name: n.label || n.type, a: [] });
    const ref = new TrialReplay(c.base, run.res, run.index);
    const reasons = [];
    let check, restored;
    const original = measure(ref.engine);
    const play = ref.play();
    let r;
    while (!(r = play.next()).done) {
      if (r.value === at) {
        if (!pinned) c.state = ref.engine.captureState();
        check = fork();
        restored = measure(check);
      }
      if (r.value > at) {
        if (check.ended) return null;
        check.doStep();
        if (check._rng !== ref.engine._rng) return null;
        if (c.describe) reasons.push(c.describe(ref.engine));
        for (const row of rows) {
          const value = original(row);
          if (!Object.is(value, restored(row))) return null;
          row.a.push(value);
        }
      }
      yield;
    }
    if (!check || r.value !== null || check.step !== run.last || check.ended?.nodeId !== ref.engine.ended?.nodeId
        || !!check.ended !== !!ref.engine.ended || !!check.ended?.tied !== !!ref.engine.ended?.tied) return null;
    c.original = rows;
    c.reasons = reasons;
  }
  const trial = fork(), read = measure(trial);
  for (const f of edits) trial.diagram.params[f.key] = f.input.valueAsNumber;
  const rows = c.original.map(row => ({ ...row, b: [] }));
  const reasons = [];
  while (trial.step < run.last && !trial.ended) {
    trial.doStep();
    if (c.describe) reasons.push(c.describe(trial));
    for (const row of rows) row.b.push(read(row));
    yield;
  }
  return { rows, last: trial.step, reasons };
}

// A readings file is evidence, never a model or a request to run one. Use
// the same projection in both directions. Series start one step after the edit; a trial
// may end early, but neither side can have a gap or an invented tail.
const READINGS_BYTES = 16 * 1024 * 1024;
const WIRE_DETAIL_LIMIT = 4096;
function measuredExperiment(data) {
  const check = ok => { if (!ok) throw Error('Invalid or incomplete experiment readings.'); };
  const text = (s, max = 1024) => typeof s === 'string' && s.length <= max;
  const { name, model, seed, run, at, moment, last, horizon, edits, rows, recorded } = data;
  check(text(name, 80) && text(model) && text(seed) && text(edits, 8192) && edits.length);
  check(text(recorded, 32) && Number.isFinite(Date.parse(recorded)));
  check([run, at, moment, last, horizon].every(Number.isSafeInteger));
  check(run > 0 && at >= 1 && at < moment && moment <= last && last <= horizon && horizon <= 5000);
  check(Array.isArray(rows) && rows.length && rows.length <= 4096 && rows.length * (horizon - at) <= 250000);
  const ids = new Set();
  let wire = false;
  const series = (values, end) => Array.isArray(values) && values.length === end - at && values.every(Number.isFinite);
  const readings = rows.map(row => {
    check(row && text(row.id) && row.id && !ids.has(row.id) && text(row.name) && row.name);
    ids.add(row.id);
    check(row.wire === undefined || (row.wire === true && !wire));
    if (row.wire) wire = true;
    check(series(row.a, horizon) && series(row.b, last));
    return { id: row.id, name: row.name, ...(row.wire ? { wire: true } : {}), a: row.a, b: row.b };
  });
  const entry = { name, model, seed, run, at, moment, last, horizon, edits, recorded, rows: readings };
  // Optional version-1 extension. Never attach a reason to another wire or
  // step, or reconstruct one from the current model when reading an old file.
  if (data.evidence !== undefined) {
    const e = data.evidence;
    check(e && e.step === moment && wire && readings.some(r => r.wire && r.id === e.wire));
    check([e.original, e.trial].every(s => text(s, WIRE_DETAIL_LIMIT) && s.trim()));
    entry.evidence = { wire: e.wire, step: moment, original: e.original, trial: e.trial };
  }
  return entry;
}

// Version 2 compares two settings from reset. Unlike a continuation, either
// side can end first and step zero is a real, selectable measurement.
function measuredSweep(data) {
  const check = ok => { if (!ok) throw Error('Invalid or incomplete sweep readings.'); };
  const text = v => typeof v === 'string' && v.length > 0 && v.length <= 1024;
  const pair = v => Array.isArray(v) && v.length === 2;
  const { origin, name, model, recorded, seed, runs, run, horizon, moment, parameter,
    settings, reading, counts, ends, paths, drawStep, drawsMatched, decision } = data;
  check(origin === 'sweep-reset' && typeof name === 'string' && name.length <= 80);
  check([model, seed, parameter, reading].every(text) && text(recorded) && Number.isFinite(Date.parse(recorded)));
  check([runs, run, horizon, moment].every(Number.isSafeInteger));
  check(run >= 1 && run <= runs && runs <= 1000 && horizon >= 1 && horizon <= 5000);
  check(pair(settings) && settings.every(Number.isFinite) && settings[0] !== settings[1]);
  check(pair(ends) && ends.every(t => Number.isSafeInteger(t) && t >= 0 && t <= horizon));
  check(moment >= 0 && moment <= Math.max(...ends));
  check(pair(paths) && paths.every((p,k) => Array.isArray(p) && p.length === ends[k] + 1 && p.every(Number.isFinite)));
  check(Array.isArray(counts) && counts.length === 3 && counts.every(n => Number.isSafeInteger(n) && n >= 0));
  const a = paths[0].at(-1), b = paths[1].at(-1);
  check(counts[0] + counts[1] + counts[2] === runs && counts[readsSame(a,b) ? 1 : a > b ? 0 : 2] > 0);
  const shared = t => Number.isSafeInteger(t) && t >= 0 && t <= Math.min(...ends);
  check(typeof drawsMatched === 'boolean' && (drawStep === null || (!drawsMatched && shared(drawStep))));
  check(decision === null || (decision && shared(decision.step) && decision.step > 0 && text(decision.label)));
  return { origin, name, model, recorded, seed, runs, run, horizon, moment, parameter, settings, reading,
    counts, ends, paths, drawStep, drawsMatched, decision: decision && { step: decision.step, label: decision.label } };
}

// A held-out column belongs only to a kept pair. Never publish it as a
// diagram variable, or index a continuation as though it began at reset.
function heldOutColumn(entry, data) {
  const sweep = entry.origin === 'sweep-reset';
  if (!data || (sweep ? data.target !== null : !entry.rows.some(r => r.id === data.target)) ||
      typeof data.column !== 'string' || data.column.length > 128 ||
      !Array.isArray(data.rows) || data.rows.length > 5000)
    throw Error('Invalid held-out reading.');
  validateSeries({ columns: [data.column], rows: data.rows });
  const rows = data.rows.map(([step, value]) => Object.freeze([step, value]));
  // Older recordings have no file-read time. Never substitute the
  // simulation's recording date, or the time the shelf was reopened.
  const { readAt } = data;
  if (readAt !== undefined && (typeof readAt !== 'string' || readAt.length !== 24 ||
      !Number.isFinite(Date.parse(readAt)) || new Date(readAt).toISOString() !== readAt))
    throw Error('Invalid observation read time.');
  return Object.freeze({ target: data.target, column: data.column, rows: Object.freeze(rows),
    ...(readAt ? { readAt } : {}) });
}

function scoreHeldOut(path, start, observed) {
  let paired = 0, missing = 0, absent = 0, different = 0, first = null;
  for (let i = 0; i < path.length; i++) {
    const step = start + i;
    if (!observed.has(step)) { absent++; continue; }
    const value = observed.get(step);
    if (value === null) { missing++; continue; }
    paired++;
    if (!readsSame(value, path[i])) {
      different++;
      if (first === null) first = step;
    }
  }
  return { paired, missing, absent, different, first, outside: observed.size - paired - missing };
}

// Compare the actual numeric cells, not rounded screen labels or the
// prediction tolerance. An absent key and an explicit null are distinct.
function observationRevision(before, after) {
  const old = new Map(before.rows), next = new Map(after.rows);
  const keys = [...new Set([...old.keys(), ...next.keys()])].sort((a, b) => a - b);
  const cell = v => v === undefined ? 'no row' : v === null ? 'missing' : String(v);
  const changes = [];
  let added = 0, removed = 0, changed = 0;
  for (const step of keys) {
    const a = old.get(step), b = next.get(step);
    if (a === b) continue;
    if (!old.has(step)) added++;
    else if (!next.has(step)) removed++;
    else changed++;
    changes.push('Step ' + step + '   ' + cell(a) + ' → ' + cell(b));
  }
  const remapped = before.target !== after.target || before.column !== after.column;
  return { old, next, added, removed, changed, changes, remapped };
}

// Where one prediction's earlier mismatches went. A lower count alone cannot
// tell a match from a lost reading. Null when no earlier mismatch went away:
// the two scores say it all then. Only for an unchanged mapping.
function heldMismatchText(path, start, old, next) {
  let matched = 0, lost = 0, still = 0, fresh = 0;
  path.forEach((value, i) => {
    const a = old.get(start + i), b = next.get(start + i);
    const differs = b != null && !readsSame(b, value);
    if (a == null || readsSame(a, value)) { if (differs) fresh++; }
    else if (b == null) lost++;
    else if (differs) still++;
    else matched++;
  });
  if (!matched && !lost) return null;
  const parts = [];
  if (matched) parts.push(matched + (matched === 1 ? ' now matches' : ' now match'));
  if (lost) parts.push(lost + ' no longer compared');
  if (still) parts.push(still + (still === 1 ? ' still mismatches' : ' still mismatch'));
  return 'Previous mismatches: ' + parts.join(' · ') + (fresh ? '. New mismatches: ' + fresh : '');
}

// What flowReadout reads of a wire's record. A full delivery also carries the
// rate before rounding and limits it got past, which decided nothing.
function wireEvidence(w) {
  if (w.why !== 'sent') return w;
  const { why, need, sent, draw, spilled, drain, batchLimit, gate, had, full } = w;
  return { why, need, sent, draw, spilled, drain, batchLimit, gate, had, full };
}

// Compare the recorded numbers, not their rounded labels.
function sameEvidence(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return readsSame(a, b);
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => sameEvidence(a[key], b[key]));
}

class AppReplay {
  // runs: the trial indices the arrows go through, in order. at: a step, or null for the end.
  _openRun(base, res, runs, at = null, sweep = null) {
    const v = this._runView || (this._runView = this._buildRunView());
    Object.assign(v, { base, res, runs, at, sweep, wire: '', fitted: false, sourceStep: sweep ? null : at });
    document.getElementById('run-old').hidden = !document.getElementById('mc-outdated');
    const seed = document.getElementById('run-seed');
    seed.textContent = seed.title = (sweep ? sweep.setting + ' · ' : '') + 'Batch seed ' + res.seed;
    v.no.max = String(res.runs);
    this._showModal('run-overlay');
    v.first = document.activeElement;
    // The open diagram's background, not the batch's: dark or light is shared by both canvases.
    v.renderer.setBackground(this.diagram.meta.bgColor);
    return this._loadRun(sweep?.index ?? runs[0]);
  }

  _buildRunView() {
    const $ = id => document.getElementById(id), svg = $('run-canvas');
    const source = document.createElement('span');
    source.id = 'run-source-note';
    $('run-picked').after(source);
    const renderer = new Renderer(svg, new Diagram());
    // Its own grid, or it would follow the main canvas's.
    renderer._gridPat.id = 'run-grid';
    svg.querySelector('[fill="url(#grid)"]').setAttribute('fill', 'url(#run-grid)');
    renderer.unfolded = true;       // a blocked wire may be inside a folded group
    renderer._emptyHint.remove();   // empty here means closed or checking, not a new diagram
    const v = { renderer, no: $('run-no'), range: $('run-range'), step: $('run-step'), timer: null, run: null };
    const go = by => {
      const at = v.runs.findIndex(i => i >= v.run.index), here = v.runs[at] === v.run.index;
      const next = by > 0 ? (at < 0 ? 0 : at + (here ? 1 : 0)) : (at < 0 ? v.runs.length : at) - 1;
      this._loadRun(v.runs[(next + v.runs.length) % v.runs.length]);
    };
    $('run-profiles').onclick = () => this._compareProfiles();
    $('profile-return').onclick = () => this._leaveProfiles(true);
    $('run-try').onclick = () => this._tryRunChange();
    $('run-return').onclick = () => this._leaveRunChange(true);
    $('run-prev').onclick = () => go(-1);
    $('run-next').onclick = () => go(1);
    // Closing takes focus from a field being typed in, which commits it to no run at all.
    v.no.onchange = () => v.run && this._loadRun(this._mcNum('run-no', 1, v.res.runs, v.run.index + 1) - 1);
    const stepTo = k => { this._stopRunPlay(); this._showRunStep(k); };
    // Dragging asks faster than a long run can answer: show the latest once a frame.
    let frame = 0;
    v.range.oninput = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => v.run && stepTo(Number(v.range.value))); };
    v.step.onchange = () => v.run && stepTo(this._mcNum('run-step', 0, v.run.last, v.run.engine.step));
    $('run-back').onclick = () => stepTo(v.run.engine.step - 1);
    $('run-forward').onclick = () => { this._stopRunPlay(); this._showRunStep(v.run.engine.step + 1, true); };
    $('run-play').onclick = () => (v.timer ? this._stopRunPlay() : this._playRun());
    $('run-out').onclick = () => renderer.zoomStep(1 / 1.2);
    $('run-in').onclick = () => renderer.zoomStep(1.2);
    $('run-fit').onclick = () => renderer.fitView(40);
    svg.addEventListener('wheel', e => { e.preventDefault(); renderer.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY); }, { passive: false });
    // A press that does not turn into a drag picks the wire under it, or none.
    svg.addEventListener('pointerdown', e => {
      svg.setPointerCapture(e.pointerId);
      v.press = { x: e.clientX, y: e.clientY, wire: e.target.closest('.conn-hitbox')?.parentNode.dataset.id || '' };
    });
    svg.addEventListener('pointerup', e => {
      if (v.press) this._pickRunWire(v.press.wire);
      v.press = null;
    });
    svg.addEventListener('pointermove', e => { if (v.press && Math.hypot(e.clientX - v.press.x, e.clientY - v.press.y) >= 4) v.press = null; });
    v.wires = $('run-wire');
    v.wires.onchange = () => this._pickRunWire(v.wires.value);
    svg.addEventListener('pointermove', e => { if (svg.hasPointerCapture(e.pointerId)) renderer.setPan(renderer._panX + e.movementX, renderer._panY + e.movementY); });
    $('run-close').onclick = () => this._hideModal('run-overlay');
    $('run-overlay').addEventListener('click', e => { if (e.target.id === 'run-overlay') this._hideModal('run-overlay'); });
    // Escape leaves a private trial first, and the replay only after that. This is bound before
    // _modalize, whose own Escape closes the dialog. One already used inside the trial does neither.
    const escape = e => {
      if (e.key !== 'Escape' || !v.change) return;
      const used = e.defaultPrevented || e.isComposing;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!used) this._leaveRunChange(true);
    };
    $('run-overlay').addEventListener('keydown', escape);
    this._modalize('run-overlay');
    // A click on plain text leaves focus on <body>, outside the overlay. Not with a dialog on top.
    document.addEventListener('keydown', e => {
      if (App.MODAL_IDS.findLast(id => $(id)?.classList.contains('hidden') === false) === 'run-overlay') escape(e);
    });
    return v;
  }

  // Play the run through once out of sight, against what the batch kept, then show it.
  async _loadRun(i) {
    const v = this._runView, check = document.getElementById('run-check'), steps = document.getElementById('run-controls');
    this._stopRunPlay();
    this._leaveRunChange(false);
    this._leaveProfiles(false);
    document.getElementById('run-profiles').hidden = true;
    document.getElementById('run-try').hidden = true;
    const run = v.run = new TrialReplay(v.base, v.res, i), k = v.runs.indexOf(i);
    v.no.value = String(i + 1);
    document.getElementById('run-of').textContent = `/${v.res.runs}`;
    document.getElementById('run-picked').textContent = v.runs.length === v.res.runs ? '' : k < 0 ? 'not selected' : `${k + 1}/${v.runs.length} selected`;
    // The selected batch step is the origin, even when replay must stop earlier.
    const source = document.getElementById('run-source-note');
    source.hidden = v.sourceStep == null || run.last >= v.sourceStep;
    source.textContent = source.hidden ? '' : `Ended at ${run.last} · before batch step ${v.sourceStep}`;
    document.getElementById('run-end').textContent = '';
    check.className = '';
    check.textContent = 'Checking';
    v.ready = false;
    document.getElementById('run-why-text').textContent = '';
    steps.disabled = true;
    const play = run.play();
    let r;
    do {
      const t0 = performance.now();
      do r = play.next(); while (!r.done && performance.now() - t0 < 14);
      if (!r.done) await new Promise(done => setTimeout(done, 0));
      if (v.run !== run) return;   // closed, or another run was asked for
      if (!r.done) document.getElementById('run-end').textContent = `${Math.floor(r.value / run.last * 100)}%`;
    } while (!r.done);
    check.className = r.value === null ? 'ok' : 'bad';
    check.textContent = r.value === null ? 'Matches the batch' : `Differs from the batch at step ${r.value}`;
    steps.disabled = false;
    v.range.max = v.step.max = String(run.last);
    document.getElementById('run-last').textContent = `/${run.last}`;
    document.getElementById('run-end').textContent = run.engine.ended ? this._endText(run.engine.ended) : `Ran all ${run.last} steps`;
    v.matched = r.value === null && Object.values(run.diagram.params || {}).some(Number.isFinite);
    v.ready = true;
    v.renderer.diagram = run.diagram;
    v.renderer.engine = run.engine;
    if (!v.fitted) v.wires.replaceChildren(new Option('(click one)', ''), ...this._runWires(run.diagram));
    // A chart redraws when its data looks new, and two runs can end alike.
    for (const el of v.renderer._chartEls.values()) el._plotSig = null;
    v.canCompare = r.value === null && !v.sweep && !!v.res.seed && run.last > 0
      && v.base.aiPlayer?.enabled && !!v.base.aiPlayer.profiles?.length && v.wires.options.length > 1;
    document.getElementById('run-profiles').hidden = !v.canCompare;
    const at = v.at;
    this._showRunStep(at ?? run.last);
    v.at = at;   // a shorter run in between does not lose the step being compared
    if (v.fitted) return;
    v.renderer.fitView(40);
    v.fitted = true;
    if (document.activeElement === v.first) v.range.focus();   // unless the user moved on while it was checking
  }

  // Show a step. Moving on by one sends the dots along the wires, as a live step does.
  _showRunStep(step, forward = false) {
    if (this._runView.change || this._runView.profile) return;
    const v = this._runView, { run, renderer } = v, moved = run.seek(step), k = run.engine.step, ms = v.timer ? 1000 / this.engine.speed : 1000;
    v.at = k === run.last ? null : k;   // the end stays the end from one run to the next
    if (forward) this._sendFlows(renderer, run.diagram, moved, ms); else renderer.balls.clear();
    renderer.strike(k, moved, ms);
    v.range.value = v.step.value = String(k);
    v.range.setAttribute('aria-valuetext', `Step ${k}`);
    renderer.svg.setAttribute('aria-label', `Run ${run.index + 1}, step ${k}. `
      + v.res.nodes.map(n => `${n.label || n.type} ${fmtStat(run.diagram.nodes.get(n.id).chartValue)}`).join(', '));
    const turn = document.getElementById('run-try');
    turn.hidden = !v.matched || run.last < 2;
    turn.disabled = !k || k === run.last;
    turn.textContent = !k ? 'Step forward to try a change' : k === run.last ? 'Step back to try a change' : 'Try after step ' + k;
    if (k === run.last) this._stopRunPlay();
    this._sayRunWire();
  }

  // Every resource wire by its two ends, numbered where a pair has several.
  _runWires(d) {
    const seen = new Map(), name = id => { const n = d.nodes.get(id); return n?.label || n?.type || '?'; };
    return [...d.connections.values()].filter(c => c.type === ConnectionType.RESOURCE).map(c => {
      const ends = `${name(c.sourceId)} → ${name(c.targetId)}`, n = (seen.get(ends) || 0) + 1;
      seen.set(ends, n);
      return new Option(ends + (c.label ? ` (${c.label})` : n > 1 ? ` (${n})` : ''), c.id);
    });
  }

  _pickRunWire(id, following = false) {
    const v = this._runView;
    if (!v.run) return;
    const before = v.wire;
    v.wires.value = id;
    v.wire = v.wires.value;   // a state wire is not on the list, so it picks nothing
    v.renderer.selectedId = v.wire || null;
    v.renderer.render();
    this._sayRunWire();
    if (v.profile) {
      if (before !== v.wire && v.profile.other != null) {
        if (!following) v.profile.trail.length = 0;
        this._previewProfile(v.profile, following);
      }
      return;
    }
    if (v.change && before !== v.wire) {
      this._clearStartMap(v.change);
      v.change.original = null;
      // Numeric rows already cover every wire. Switch instantly while the
      // selected wire's details are verified, without showing the old ones.
      v.change.describe = null;
      this._drawRunChange();
      this._previewRunChange(v.change, !!v.change.rows);
    } else this._drawRunChange();
  }

  // The canvas shows the end of the step. Read the mover's recorded decision,
  // not that later value. An attempt and the wire total are separate facts.
  _runDecision(run, wire, why, attempts) {
    const conn = run.diagram.connections.get(wire);
    if (!conn || !run.engine.step || !run.engine.playerDecisions.size) return [];
    const mover = moverOf(run.diagram, conn);
    if (!mover) return [];
    const rules = run.diagram.playerRules.filter(r => r.nodeId === mover.id);
    const details = [];
    rules.forEach((rule, i) => {
      const d = run.engine.playerDecisions.get(rule);
      const recorded = d?.step === run.engine.step && typeof d.attempt === 'boolean';
      attempts?.push(recorded ? d.attempt : null);
      if (!recorded || d.every != null) return;
      const label = d.percent != null
        ? (run.diagram.nodes.get(rule.goalId)?.label || 'Goal') : d.name || 'Variable';
      const value = d.missing ? 'undefined, used 0' : '= ' + d.value;
      const action = d.attempt ? 'attempted' : 'skipped';
      const test = d.percent != null
        ? (why === 'player' ? '' : ' · ' + +d.percent.toFixed(2) + '% chance')
        : ' · test ' + d.op + ' ' + d.threshold;
      const who = rules.length > 1 ? 'Rule ' + (i + 1) + ' ' : 'Player ';
      const prefix = why === 'player' && rules.length === 1 ? '' : who + action + ': ';
      details.push(prefix + label + ' ' + value + ' before transfers' + test);
    });
    return details;
  }

  _wireDetails(run, wire, attempts) {
    const evidence = run.engine.why.get(wire);
    const [head, ...rest] = run.engine.step ? flowReadout(evidence, run.diagram) : ['Nothing moves before step 1'];
    const decisions = this._runDecision(run, wire, evidence?.why, attempts);
    // Replace the duplicate condition line only when it is the sole reason.
    if (evidence?.why === 'player' && evidence.rules.length === 1
        && evidence.rules[0].why === 'cond' && decisions.length === 1) rest.shift();
    const conn = run.diagram.connections.get(wire);
    const seen = new Set();
    for (const input of run.diagram.incoming(conn?.sourceId)) {
      if (!input.trigger || seen.has(input.sourceId)) continue;
      const pick = run.engine.choiceAt(input.sourceId);
      if (!pick) continue;
      seen.add(input.sourceId);
      const name = id => run.diagram.nodes.get(id)?.label || run.diagram.nodes.get(id)?.type;
      rest.push(name(input.sourceId) + ' chose ' + name(pick.target) + ' · ' + pick.weight + '/' + pick.total + ' · ' + pick.status);
    }
    if (conn?.chance < 100 && ['sent', 'room'].includes(evidence?.why)) {
      const mover = moverOf(run.diagram, conn);
      if ([ActivationMode.INTERACTIVE, ActivationMode.PASSIVE].includes(mover?.activation)
          && [NodeType.SOURCE, NodeType.POOL].includes(run.diagram.nodes.get(conn.sourceId)?.type)) {
        rest.push('Wire chance ' + conn.chance + '% skipped');
      }
    }
    return [head, ...rest, ...this._runArrivals(run, wire), ...decisions];
  }

  // Every ordinary trigger that reached this wire's mover in the step, and what each found
  // there. "Fired" is the node acting, not units arriving: the headline has what moved.
  _runArrivals(run, wire) {
    const d = run.diagram, conn = d.connections.get(wire), mover = conn && moverOf(d, conn);
    const all = mover && run.engine.arrivals.get(mover.id);
    if (!all) return [];
    const name = id => d.nodes.get(id)?.label || d.nodes.get(id)?.type;
    // Number by the model's wires, not by who arrived, so a name stays the same from step to step.
    const wires = d.incoming(mover.id).filter(c => c.type === ConnectionType.STATE && (c.trigger || c.reverseTrigger));
    const say = ({ wire: id, failed, status }) => {
      const source = name(d.connections.get(id).sourceId), same = wires.filter(c => name(c.sourceId) === source);
      return source + (same.length > 1 ? ' wire ' + (same.findIndex(c => c.id === id) + 1) : '')
        + (failed ? ' on failure' : '') + ' (' + status + ')';
    };
    const shown = all.slice(0, 8), fired = all.find(a => a.status === 'Fired');
    if (fired && !shown.includes(fired)) shown[7] = fired;
    const more = all.length - shown.length;
    return ['Trigger arrivals at ' + name(mover.id) + ' before transfers: ' + shown.map(say).join(', ')
      + (more ? ' and ' + more + ' more' : '')];
  }

  // Why the Flow wire moved what it did, in the model and in the full trial. Both are played
  // again exactly as _playKnob did, and count only if they match what it measured.
  // Null: no such pair, a link is rewired, it was left behind, or a replay differs.
  async _wireProof(k, flow, stale) {
    if (!k || !flow || this._knob !== k || k.routeKey) return null;
    const { base, value, steps, before, after, watch, measure } = k, { wire, a, b } = flow;
    const over = () => stale() || this._knob !== k || k.doc !== this._doc || k.flow !== flow || k.flowKey !== flow.key;
    if (over() || !before || !after || k.played !== value || !a.moved || !b.moved) return null;
    const knob = { id: k.id, key: k.key }, others = this._tried(k);
    const same = (x, y) => !!x && !!y && x.length === y.length && x.every((v, i) => Object.is(v, y[i]));
    const replay = async (knob, value, also, measured, heard) => {
      const facts = [];
      const run = traceRun(base, knob, value, steps, wire, also, null, true, null, engine => {
        const evidence = engine.why.get(wire);
        // No record is a gap. An idle wire has one, which says what it waits for.
        if (evidence) facts[engine.step] = { evidence: wireEvidence(evidence),
          text: this._wireDetails({ engine, diagram: engine.diagram }, wire).filter(Boolean).join(' · ') || 'No recorded detail' };
      });
      let r;
      do {
        const start = performance.now();
        do r = run.next(); while (!r.done && performance.now() - start < 10);
        if (!r.done) await new Promise(done => setTimeout(done, 0));
        if (over()) return null;
      } while (!r.done);
      const reading = traceSeries(r.value, watch, measure);
      return same(r.value.moved, measured.moved) && same(r.value.dice, measured.dice)
        && [measured, heard].every(t => same(reading, traceSeries(t, watch, measure))) ? facts : null;
    };
    const original = await replay(null, null, [], a, before);
    if (!original) return null;
    const staged = a === b ? original : await replay(knob, value, others, b, after);
    if (!staged) return null;
    const at = new Map();
    let first = null;
    for (let step = 1; step < Math.min(original.length, staged.length); step++) {
      const x = original[step], y = staged[step];
      if (!x || !y) continue;
      at.set(step, { a: x.text, b: y.text });
      // Not traced is not a decision, so it can't differ from one.
      if (first === null && x.evidence.why !== 'untraced' && y.evidence.why !== 'untraced'
          && (x.text !== y.text || !sameEvidence(x.evidence, y.evidence))) first = step;
    }
    return { first, at };
  }

  _sayRunWire() {
    const { run, wire, timer, ready, change } = this._runView, out = document.getElementById('run-why-text');
    if (!ready) return;
    const [head, ...rest] = this._wireDetails(run, wire);
    out.setAttribute('aria-live', timer ? 'off' : 'polite');
    const el = (tag, textContent, className = '') => Object.assign(document.createElement(tag), { textContent, className });
    // In a trial the comparison has a step of its own. This line stays with the canvas.
    const owner = change ? [el('b', `Original canvas · step ${run.engine.step}: `)] : [];
    out.replaceChildren(...(wire ? [...owner, el('b', head || ''), ...rest.flatMap(t => [el('i', ', ', 'sr-only'), el('span', t)])] : []));
  }

  _compareProfiles() {
    const v = this._runView, $ = id => document.getElementById(id);
    if (!v.ready || !v.canCompare || v.change || v.profile) return;
    this._stopRunPlay();
    const ai = v.base.aiPlayer, original = ai.active || 0;
    const labels = ['Default', ...ai.profiles.map((p, i) => p.name || 'Profile ' + (i + 1))];
    const names = labels.map((label, i) => labels.indexOf(label) === labels.lastIndexOf(label)
      ? label : label + (i ? ' · ' + i : ' · default'));
    const choices = $('profile-choices');
    const p = v.profile = { wire: v.wire, step: v.run.engine.step, names, original, index: v.run.index, job: 0, trail: [] };
    for (const id of ['run-no', 'run-prev', 'run-next']) $(id).disabled = true;
    for (const id of ['run-controls', 'run-try', 'run-profiles', 'run-why-text']) $(id).hidden = true;
    $('profile-compare').hidden = false;
    $('profile-source').textContent = 'Canvas: ' + names[original] + ' · run ' + (p.index + 1) + ' · step ' + p.step;
    $('profile-all').onclick = () => this._compareAllProfiles(p);
    $('profile-resume').hidden = true;
    $('profile-resume').onclick = () => {
      const saved = p.saved;
      p.saved = null;
      p.index = v.run.index;
      p.step = saved.step;
      p.other = saved.other;
      for (const button of choices.children) button.setAttribute('aria-pressed', button === saved.choice);
      p.trail = saved.trail;
      $('profile-resume').hidden = true;
      if (saved.wire !== v.wire) this._pickRunWire(saved.wire, true);
      else this._previewProfile(p, true);
    };
    names.forEach((name, i) => {
      if (i === original) return;
      const b = document.createElement('button');
      b.className = 'btn';
      b.textContent = name;
      b.onclick = () => {
        for (const item of choices.children) item.setAttribute('aria-pressed', item === b);
        p.trail.length = 0;
        p.other = i;
        this._previewProfile(p);
      };
      choices.append(b);
    });
    if (!v.wire) {
      const d = v.run.diagram;
      const match = [...v.wires.options].find(o => {
        const conn = d.connections.get(o.value);
        return conn && d.playerRules.some(rule => rule.nodeId === moverOf(d, conn)?.id);
      });
      this._pickRunWire((match || v.wires.options[1]).value);
    }
    choices.firstChild.focus();
    choices.firstChild.click();
  }

  _leaveProfiles(back) {
    const v = this._runView, p = v.profile, $ = id => document.getElementById(id);
    if (!p) return;
    v.profile = null;
    $('profile-compare').hidden = $('profile-result').hidden = true;
    $('profile-choices').replaceChildren();
    $('profile-counts').replaceChildren();
    $('profile-all').onclick = $('profile-resume').onclick = null;
    $('profile-step').oninput = null;
    for (const id of ['run-no', 'run-prev', 'run-next']) $(id).disabled = false;
    $('run-controls').hidden = $('run-profiles').hidden = $('run-why-text').hidden = false;
    $('run-try').hidden = !v.matched || v.run.last < 2;
    if (back) {
      this._pickRunWire(p.wire);
      $('run-profiles').focus();
    }
  }

  // One private alternate from reset, not a mid-run edit or a new batch sample.
  // Rules belong to each side; the wire and mover, not rule positions, align.
  *_profilePair(v, wire, other, index, summary = false) {
    const { base, res } = v;
    const ref = new TrialReplay(base, res, index);
    const diagram = Diagram.analysisCopy(base);
    diagram.aiPlayer.active = other;
    diagram.seed = ref.diagram.seed;
    const trial = new SimEngine(diagram);
    trial.why = new Map();
    trial.reset();
    trial._checkEnd();
    // Compare inbound transfers at the source, not the possibly pulling mover.
    // Keep only the first differing step per wire, never a second trace table.
    const source = diagram.connections.get(wire).sourceId;
    const inputs = new Set(diagram.incoming(source)
      .filter(c => c.type === ConnectionType.RESOURCE && c.id !== wire).map(c => c.id));
    const earlier = new Map();
    const track = (engine, amounts) => {
      const d = engine.diagram, mover = moverOf(d, d.connections.get(wire));
      const rules = d.playerRules.filter(r => r.nodeId === mover.id);
      let fired, moved;
      engine.onStep = (_, nodes, transfers) => {
        fired = nodes.includes(mover.id);
        moved = 0;
        amounts.clear();
        for (const t of transfers) {
          if (t.connId === wire) moved += t.amount;
          else if (!summary && !firstAmount && inputs.has(t.connId)) {
            amounts.set(t.connId, (amounts.get(t.connId) || 0) + t.amount);
          }
        }
      };
      return () => {
        const decisions = rules.map(rule => engine.playerDecisions.get(rule));
        const count = decisions.filter(x => x?.attempt).length;
        const attempted = decisions.length && decisions.every(x => x?.step === engine.step && typeof x.attempt === 'boolean')
          ? count > 0 : null;
        if (summary) return { fired, moved, attempted };
        const action = !rules.length ? 'No rule'
          : attempted == null ? 'Decision unavailable'
          : !count ? 'Player waited'
          : rules.length === 1 ? 'Player attempted' : count + '/' + rules.length + ' rules attempted';
        const why = this._wireDetails({ engine, diagram: d }, wire).filter(Boolean).join(' · ');
        return { action, fired, moved, why, attempted };
      };
    };
    const leftIn = new Map(), rightIn = new Map();
    const left = track(ref.engine, leftIn), right = track(trial, rightIn);
    // Only compare the same unambiguous goal decision, never rule indices.
    const singleGoal = d => {
      const mover = moverOf(d, d.connections.get(wire));
      const rules = d.playerRules.filter(r => r.nodeId === mover.id && r.mode === 'goal');
      return rules.length === 1 ? rules[0] : null;
    };
    const a = singleGoal(ref.diagram), b = singleGoal(diagram);
    const paired = a && b && a.goalId === b.goalId && Number(a.target) === Number(b.target)
      && Number(a.chance) === Number(b.chance);
    const differ = (x, y) => x != null && y != null && x !== y;
    let firstRule, firstEnd, firstAttempt, firstFire, firstAmount;
    let comparable = true;
    const play = ref.play(), rows = [];
    for (;;) {
      const step = play.next();
      if (step.done) {
        if (step.value !== null) {
          if (summary) return null;
          throw Error('Batch mismatch');
        }
        break;
      }
      if (!trial.ended) {
        trial.doStep();
        const original = left(), alternate = right();
        if (!summary) rows.push([original, alternate]);
        // Compare any attempt on the mover, not the number or order of its rules.
        if (original.attempted == null || alternate.attempted == null) comparable = false;
        if (comparable && !firstAttempt && original.attempted !== alternate.attempted) firstAttempt = trial.step;
        if (!firstFire && original.fired !== alternate.fired) firstFire = trial.step;
        if (!firstAmount && original.moved !== alternate.moved) firstAmount = trial.step;
        if (!firstAmount && (leftIn.size || rightIn.size)) {
          for (const id of new Set([...leftIn.keys(), ...rightIn.keys()])) {
            if ((leftIn.get(id) || 0) !== (rightIn.get(id) || 0)) {
              earlier.set(id, trial.step);
              inputs.delete(id);
            }
          }
        }
        if (!firstEnd && differ(ref.engine._rng, trial._rng)) firstEnd = trial.step;
        if (paired && !firstRule && differ(ref.engine.playerDecisions.get(a)?.drawPosition,
            trial.playerDecisions.get(b)?.drawPosition)) firstRule = trial.step;
      }
      yield;
    }
    // A later alternate ending cannot extend the shared comparison.
    while (!trial.ended && trial.step < res.maxSteps) {
      trial.doStep();
      yield;
    }
    return { rows, ends: [ref.last, trial.step], firstRule, firstEnd,
      firstAttempt, comparable, firstFire, firstAmount, earlier: firstAmount ? earlier : null };
  }

  // Opt-in scan over the whole captured batch, not just the chart selection.
  // Retain one example per reading, not all the pairs or their step histories.
  async _compareAllProfiles(p) {
    const v = this._runView, wire = v.wire, total = v.res.runs;
    const all = document.getElementById('profile-all'), out = document.getElementById('profile-counts');
    const idle = 'Compare all ' + total + ' runs';
    if (p.batch || p.finished) {
      p.batch = null;
      p.finished = false;
      out.replaceChildren();
      out.hidden = true;
      all.textContent = idle;
      return;
    }
    const job = p.batch = {};
    const current = () => v.profile === p && p.batch === job;
    p.countWire = wire;
    p.countOther = p.other;
    all.textContent = 'Cancel comparison';
    out.hidden = false;
    out.textContent = 'Checking 0 / ' + total;
    const groups = [
      { label: 'Attempt', key: 'firstAttempt', needsDecisions: true },
      { label: 'Firing', key: 'firstFire' },
      { label: 'Amount', key: 'firstAmount' },
      { label: 'Different attempts · same amount', key: 'firstAttempt', unchanged: 'firstAmount', needsDecisions: true },
      { label: 'Same attempts · different amount', key: 'firstAmount', unchanged: 'firstAttempt', needsDecisions: true },
    ].map(group => ({ ...group, count: 0 }));
    let shared = 0, decisions = 0, unequal = 0, empty = 0, failed = 0, drift = 0;
    try {
      let start = performance.now();
      for (let index = 0; index < total; index++) {
        const work = this._profilePair(v, wire, p.other, index, true);
        let result;
        do {
          if (performance.now() - start >= 10) {
            out.textContent = 'Checking ' + index + ' / ' + total;
            await new Promise(done => requestAnimationFrame(done));
            if (!current()) return;
            start = performance.now();
          }
          result = work.next();
        } while (!result.done);
        const pair = result.value;
        if (!pair) { failed++; continue; }
        if (!Math.min(...pair.ends)) { empty++; continue; }
        shared++;
        if (pair.comparable) decisions++;
        if (pair.ends[0] !== pair.ends[1]) unequal++;
        if (pair.firstRule || pair.firstEnd) drift++;
        for (const group of groups) {
          if (group.needsDecisions && !pair.comparable) continue;
          // The other trace must match throughout, not just at the first split.
          if (group.unchanged && pair[group.unchanged]) continue;
          if (!pair[group.key]) continue;
          if (!group.count) group.example = { index, step: pair[group.key] };
          group.count++;
        }
      }
      // The header's "2/9 selected" is the arrows' scope, never the one counted here.
      const scope = document.createElement('b');
      scope.textContent = 'Whole batch: all ' + total + ' runs'
        + (v.runs.length < total ? ', not just the ' + v.runs.length + ' selected' : '');
      out.replaceChildren(scope, 'Pairs differing on shared steps');
      groups.forEach(({ label, count, example, needsDecisions, unchanged }) => {
        if (unchanged && !count) return;
        const n = needsDecisions ? decisions : shared;
        const el = document.createElement(example ? 'button' : 'span');
        el.textContent = label + (n ? ' ' + count + '/' + n : ' unavailable');
        if (example) {
          el.className = 'btn';
          el.textContent += ' · example run ' + (example.index + 1);
          el.onclick = () => {
            if (!p.saved) p.saved = { wire, step: p.step, trail: p.trail, other: p.other,
              choice: document.querySelector('#profile-choices [aria-pressed=true]') };
            p.trail = [];
            p.index = example.index;
            p.step = example.step;
            // The step compared before, which need not be the canvas step.
            const resume = document.getElementById('profile-resume');
            resume.textContent = 'Back to comparison · run ' + (v.run.index + 1) + ' · step ' + p.saved.step;
            resume.hidden = false;
            this._previewProfile(p, true);
          };
        }
        out.append(el);
      });
      const notes = [];
      if (decisions < shared) notes.push((shared - decisions) + ' without paired decisions');
      if (unequal) notes.push(unequal + ' with unequal lengths');
      if (empty) notes.push(empty + ' without shared steps');
      if (failed) notes.push(failed + ' unverified');
      if (drift) notes.push(drift + ' with observed draw shifts');
      if (notes.length) out.append(notes.join(' · '));
      p.finished = true;
      all.textContent = 'Hide counts';
    } catch {
      if (!current()) return;
      out.textContent = 'Could not check the batch. No counts shown.';
      all.textContent = idle;
    } finally {
      if (current()) p.batch = null;
    }
  }

  async _previewProfile(p, following = false) {
    const v = this._runView, $ = id => document.getElementById(id);
    const job = ++p.job, current = () => v.profile === p && job === p.job;
    const status = $('profile-status'), scan = $('profile-step');
    p.batch = null;
    const all = $('profile-all');
    all.hidden = !v.wire || v.res.runs < 2;
    all.textContent = 'Compare all ' + v.res.runs + ' runs';
    const counts = $('profile-counts');
    if (p.countWire !== v.wire || p.countOther !== p.other || !p.finished) {
      counts.replaceChildren();
      counts.hidden = true;
      p.finished = false;
    } else all.textContent = 'Hide counts';
    scan.oninput = null;
    $('profile-result').hidden = true;
    if (!v.wire) { status.textContent = 'Select a wire to compare.'; return; }
    status.textContent = 'Checking from reset…';
    const work = this._profilePair(v, v.wire, p.other, p.index);
    try {
      let r;
      do {
        await new Promise(done => requestAnimationFrame(done));
        if (!current()) return;
        const start = performance.now();
        do r = work.next(); while (!r.done && performance.now() - start < 10);
      } while (!r.done);
      const { rows, ends, firstRule, firstEnd } = r.value;
      const d = v.run.diagram, mover = moverOf(d, d.connections.get(v.wire));
      if (!rows.length) { status.textContent = 'No shared action steps.'; return; }
      const who = document.createElement('b');
      who.textContent = (p.saved ? 'Example run ' : 'Run ') + (p.index + 1)
        + (v.runs.includes(p.index) ? '' : ' · outside selection');
      status.replaceChildren(who, ' · Mover: ' + (mover.label || mover.type) + ' · From reset · same seed'
        + (ends[0] === ends[1] ? ' · through step ' + ends[0] : ' · last steps ' + ends.join(' / ')));
      scan.max = rows.length;
      scan.value = Math.min(rows.length, Math.max(1, p.step));
      scan.oninput = () => {
        p.step = Number(scan.value);
        $('profile-at').textContent = p.step;
        scan.setAttribute('aria-valuetext', 'Step ' + p.step);
        rows[p.step - 1].forEach(({ action, fired, moved, why }, i) => {
          const side = $('profile-sides').children[i];
          side.querySelector('b').textContent = (i ? 'Trial · ' : 'Original · ') + p.names[i ? p.other : p.original];
          side.querySelector('strong').textContent = action + ' · ' + (fired ? 'Fired' : 'Did not fire') + ' · Moved ' + moved;
          side.querySelector('div').textContent = why;
        });
      };
      const draws = $('profile-draws');
      draws.replaceChildren();
      draws.hidden = !firstRule && !firstEnd;
      const jumps = $('profile-first');
      jumps.replaceChildren('First difference');
      const jump = (label, step, target = draws) => {
        if (!step) return;
        const button = document.createElement('button');
        button.className = 'btn';
        button.textContent = label + step;
        button.onclick = () => { scan.value = step; scan.oninput(); scan.focus(); };
        target.append(button);
      };
      const reading = (label, step) => {
        if (step) return jump(label + ' · step ', step, jumps);
        const match = document.createElement('span');
        match.textContent = label + ' · same';
        jumps.append(match);
      };
      if (r.value.comparable || r.value.firstAttempt) reading('Attempt', r.value.firstAttempt);
      reading('Firing', r.value.firstFire);
      reading('Amount', r.value.firstAmount);
      jump('Rule draw position first differs at step ', firstRule);
      jump('Random draws first out of sync after step ', firstEnd);
      const links = $('profile-inputs'), earlier = r.value.earlier;
      links.replaceChildren();
      links.hidden = !p.trail.length && !earlier?.size;
      if (!links.hidden) {
        const names = new Map(Array.from(v.wires.options, o => [o.value, o.text]));
        const link = (prefix, id, step, back) => {
          const button = document.createElement('button');
          button.className = 'btn';
          button.textContent = prefix + names.get(id) + ' · step ' + step;
          button.onclick = () => {
            if (back) p.trail.pop();
            else p.trail.push({ id: v.wire, step: p.step });
            p.step = step;
            this._pickRunWire(id, true);
          };
          links.append(button);
        };
        const previous = p.trail[p.trail.length - 1];
        if (previous) link('Back to ', previous.id, previous.step, true);
        if (earlier?.size) {
          links.append('Earlier amount differences');
          for (const [id, step] of earlier) link('', id, step, false);
        }
      }
      scan.oninput();
      $('profile-result').hidden = false;
      if (following) scan.focus();
    } catch {
      if (current()) status.textContent = 'Could not verify the comparison. No results shown.';
    }
  }

  // Leave the replay renderer and cursor alone. A new attempt gets a private
  // engine, never the live diagram or the engine driving the replay.
  _tryRunChange() {
    const v = this._runView, { run } = v, $ = id => document.getElementById(id);
    if (!v.ready || !v.matched || v.change || !run || run.engine.step >= run.last || !run.engine.step) return;
    this._stopRunPlay();
    const at = run.engine.step;
    const c = v.change = { at, wire: v.wire, run, base: v.base, fields: [], job: 0 };
    for (const id of ['run-no', 'run-prev', 'run-next']) $(id).disabled = true;
    $('run-profiles').hidden = true;
    $('run-controls').hidden = $('run-try').hidden = true;
    $('run-change').hidden = false;
    $('run-result').hidden = true;
    $('run-anchor').textContent = `Original · Canvas at step ${at}`;
    this._sayRunWire();
    const start = $('run-start');
    start.max = run.last;
    start.value = at + 1;
    start.disabled = run.last === 2;
    const showStart = () => {
      $('run-first').textContent = c.at + 1;
      start.setAttribute('aria-valuetext', `Step ${c.at + 1}, unchanged through step ${c.at}`);
    };
    start.oninput = () => {
      c.at = Number(start.value) - 1;
      c.original = c.state = null;
      showStart();
      c.map?.highlight();
      this._previewRunChange(c);
    };
    showStart();
    const panel = $('run-params');
    panel.replaceChildren();
    for (const [key, value] of Object.entries(run.diagram.params)) {
      if (!Number.isFinite(value)) continue;
      const label = document.createElement('label'), input = document.createElement('input');
      input.type = 'number';
      input.step = 'any';
      input.value = value;
      input.setAttribute('aria-label', 'Trial ' + key);
      label.append(key + ' · ' + value + ' → ', input);
      panel.append(label);
      c.fields.push({ key, value, input });
      input.oninput = () => {
        this._clearStartMap(c);
        this._previewRunChange(c);
      };
    }
    const { _scale, _minScale, _panX, _panY } = v.renderer;
    c.view = { _scale, _minScale, _panX, _panY };
    c.resize = new ResizeObserver(() => { if (v.change === c) v.renderer.fitView(40); });
    c.resize.observe($('run-stage'));
    $('run-change').scrollTop = 0;
    c.fields[0].input.focus();
    this._previewRunChange(c);
  }

  _leaveRunChange(back) {
    const v = this._runView, c = v.change, $ = id => document.getElementById(id);
    if (!c) return;
    this._clearStartMap(c);
    v.change = null;
    c.resize.disconnect();
    for (const id of ['run-no', 'run-prev', 'run-next']) $(id).disabled = false;
    $('run-change').hidden = true;
    $('run-anchor').textContent = '';
    this._sayRunWire();   // without the trial's prefix
    $('run-controls').hidden = $('run-try').hidden = false;
    $('run-params').replaceChildren();
    $('run-readings').replaceChildren();
    $('run-attempt').onclick = null;
    $('run-start').oninput = null;
    $('run-scan').oninput = null;
    $('run-profiles').hidden = !v.canCompare;
    if (back) {
      Object.assign(v.renderer, c.view);
      v.renderer.setPan(c.view._panX, c.view._panY);
      this._pickRunWire(c.wire);
      $('run-try').focus();
    }
  }

  async _checkedChange(c, edits, current) {
    const work = replayComparison(c, edits);
    let r;
    do {
      const start = performance.now();
      do r = work.next(); while (!r.done && performance.now() - start < 10);
      if (!r.done) await new Promise(done => setTimeout(done, 0));
      if (!current()) return;
    } while (!r.done);
    return r;
  }

  async _previewRunChange(c, wireOnly = false) {
    const $ = id => document.getElementById(id), status = $('run-progress');
    $('run-keep').disabled = true;
    const job = ++c.job, current = () => this._runView.change === c && job === c.job;
    const scan = $('run-scan');
    if (c.jump != null || c.rows) c.cursor = c.jump ?? Number(scan.value);
    c.jump = null;
    const clear = () => {
      scan.oninput = null;
      $('run-readings').replaceChildren();
      $('run-result').hidden = true;
      c.rows = null;
      c.map?.show();
    };
    if (!wireOnly) clear();
    const edits = c.fields.filter(f => f.input.valueAsNumber !== f.value);
    if (!edits.length || edits.some(f => !Number.isFinite(f.input.valueAsNumber))) {
      status.textContent = edits.length ? 'Enter a number for each change.' : 'Change a number to compare. The original stays on the canvas.';
      return;
    }
    // Capture only the picked wire, from each engine before its next tick.
    // Start maps and exported numeric readings do not carry explanations.
    const wire = this._runView.wire;
    const describe = wire ? engine => {
      const attempts = [];
      const text = this._wireDetails({ engine, diagram: engine.diagram }, wire, attempts)
        .filter(Boolean).join(' · ') || 'No recorded detail';
      return { text, attempts };
    } : null;
    const { run, at } = c;
    const count = run.res.nodes.length + run.diagram.connections.size;
    if ((run.last - at) * Math.max(count, 1) > 250000) {
      status.textContent = 'Too much history to compare. Move the change to a later step.';
      return;
    }
    status.textContent = c.original ? 'Comparing…' : 'Checking the unchanged continuation…';
    await new Promise(done => requestAnimationFrame(done));
    if (!current()) return;
    try {
      const work = { run, base: c.base, at, describe, original: c.original, state: c.state, reasons: c.reasons };
      const r = await this._checkedChange(work, edits, current);
      if (!current()) return;
      if (!r.value) {
        clear();
        status.textContent = 'The unchanged continuation did not match. No comparison shown.';
        return;
      }
      c.describe = describe;
      c.original = work.original;
      c.state = work.state;
      c.reasons = work.reasons;
      if (wireOnly) c.cursor = Number(scan.value);
      c.rows = r.value.rows;
      c.trialReasons = r.value.reasons;
      if (!wireOnly) c.token = {};
      $('run-keep').disabled = false;
      scan.min = at + 1;
      scan.max = r.value.last;
      scan.value = c.cursor ?? r.value.last;
      status.textContent = r.value.last < run.last ? 'Trial ended at step ' + r.value.last
        : 'Comparing through original step ' + run.last;
      $('run-result').hidden = false;
      this._drawRunChange();
    } catch (err) {
      if (!current()) return;
      clear();
      status.textContent = 'Could not continue this run. No comparison shown.';
      console.error(err);
    }
  }

  // The shelf belongs to this page, not to the current model. Retain just the
  // displayed series from a completed comparison. Each new edit allocates new
  // trial arrays; different moments can safely share the same measured series.
  _saveReadings(entry) {
    const note = document.getElementById('experiments-note');
    try {
      const data = entry.origin === 'sweep-reset'
        ? { format: 'simulations.readings', version: 2, ...measuredSweep(entry) }
        : { format: 'simulations.readings', version: 1, ...measuredExperiment(entry) };
      if (entry.heldOut) data.heldOut = heldOutColumn(entry, entry.heldOut);
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      if (blob.size > READINGS_BYTES) throw Error('Readings exceed 16 MiB.');
      const href = URL.createObjectURL(blob);
      const download = this._exportFilename('readings.json', entry.name.trim() || 'Run ' + entry.run + ' step ' + entry.moment);
      Object.assign(document.createElement('a'), { href, download }).click();
      setTimeout(() => URL.revokeObjectURL(href), 30000);
      note.textContent = entry.heldOut ? 'Private file requested. Includes held-out observations.'
        : 'Download requested. Use File → Open file to read both outcomes without running the model.';
    } catch (err) {
      note.textContent = 'Could not save readings. ' + err.message;
    }
  }

  _openReadings(data, file) {
    if (file.size > READINGS_BYTES) throw Error('Readings exceed 16 MiB.');
    if (data?.format !== 'simulations.readings' || ![1, 2].includes(data.version)) throw Error('Unsupported readings file or version.');
    const entry = data.version === 2 ? measuredSweep(data) : measuredExperiment(data);
    if (data.heldOut !== undefined) entry.heldOut = heldOutColumn(entry, data.heldOut);
    if (this._experiments.length >= 8) {
      this._showExperiment(this._experiments[0], 'Not opened. Remove one of the eight experiments first. ');
      return;
    }
    entry.file = file.name || 'Readings file';
    entry.number = ++this._experimentNumber;
    this._experiments.unshift(entry);
    this._showExperiment(entry);
  }

  _heldOutPanel(entry, scan, drawPair) {
    const panel = document.getElementById('experiment-observations');
    const sweep = entry.origin === 'sweep-reset', held = entry.heldOut;
    const start = sweep ? 0 : entry.at + 1;
    const choices = sweep ? [{ id: null, name: entry.reading }] : entry.rows;
    panel.replaceChildren();
    const add = (parent, tag, label, click) => {
      const el = document.createElement(tag);
      el.textContent = label;
      if (click) { el.className = 'btn'; el.onclick = click; }
      parent.appendChild(el);
      return el;
    };
    const actions = add(panel, 'div', '');
    actions.className = 'held-actions';
    const save = document.getElementById('experiment-save');
    save.textContent = held ? 'Save private readings' : 'Save readings';
    const change = (next, undo = false) => {
      if (undo) delete entry.previousHeldOut;
      else entry.previousHeldOut = held || null;
      if (next) entry.heldOut = next;
      else delete entry.heldOut;
      this._heldOutPanel(entry, scan, drawPair);
      panel.querySelector('button').focus();
    };
    const labels = sweep ? entry.settings.map(value => entry.parameter + ' ' + value) : ['Original', 'Trial'];
    const source = held && choices.find(r => r.id === held.target);
    const pathsFor = r => sweep ? entry.paths : [r.a, r.b];
    const pick = (button, row, cancel) => this._chooseObservations(button, {
      label: row.name, cancel,
      review: held && ((box, column, rows) => {
        const delta = observationRevision(held, { target: row.id, column, rows });
        const same = !delta.remapped && !delta.changes.length;
        add(box, 'b', same ? 'No changes' : 'Observations: ' + delta.added + ' added · ' + delta.removed + ' removed · ' +
          delta.changed + ' changed');
        // Another reading has other predictions, so say this only for the same mapping.
        if (!same && !delta.remapped) add(box, 'small', ' · Predictions unchanged');
        if (delta.remapped) add(box, 'div', 'Mapping: ' + source.name + ' / ' + held.column +
          ' → ' + row.name + ' / ' + column);
        if (same) return false;
        const score = (path, readings) => {
          const s = scoreHeldOut(path, start, readings);
          return s.paired ? s.paired + '/' + path.length + ' compared, ' + s.different +
            (s.different === 1 ? ' mismatch' : ' mismatches') : 'No overlap';
        };
        const prior = pathsFor(source);
        pathsFor(row).forEach((path, i) => {
          const line = add(box, 'div', '');
          add(line, 'b', labels[i] + ' · ');
          line.append(score(prior[i], delta.old) + ' → ');
          add(line, 'strong', score(path, delta.next));
          const why = delta.remapped ? null : heldMismatchText(path, start, delta.old, delta.next);
          if (why) add(line, 'div', why).className = 'held-breakdown';
        });
        if (delta.changes.length) {
          const list = add(box, 'pre', delta.changes.join('\n'));
          list.tabIndex = 0;
          list.setAttribute('aria-label', 'Changed observations by step');
        }
        return true;
      }),
      attach: (column, rows, readAt) => change(heldOutColumn(entry, { target: row.id, column, rows, readAt })),
    });
    const choose = add(actions, 'button', held ? 'Replace observations' : 'Compare observations…', () => {
      if (choices.length === 1) return pick(choose, choices[0]);
      const box = add(panel, 'div', '');
      actions.hidden = true;
      add(box, 'b', 'Which reading?');
      const targets = add(box, 'div', '');
      targets.className = 'held-targets';
      const back = () => { box.remove(); actions.hidden = false; choose.focus(); };
      choices.forEach(row => {
        add(targets, 'button', row.name, () => {
          const selected = add(box, 'button', 'Choose file for ' + row.name, () => pick(selected, row, back));
          targets.remove();
          pick(selected, row, back);
        });
      });
      add(box, 'button', 'Back', back);
      targets.querySelector('button').focus();
    });
    if (held) add(actions, 'button', 'Detach', () => change(null));
    if (Object.hasOwn(entry, 'previousHeldOut'))
      add(actions, 'button', 'Undo attachment change', () => change(entry.previousHeldOut, true));

    // Continuations normally scrub only the shared range. While scoring,
    // the original may have measurements beyond the trial's last step.
    if (!sweep) {
      const last = held ? entry.horizon : entry.last;
      scan.max = last;
      const end = document.getElementById('experiment-end');
      end.textContent = 'End ' + last;
      end.onclick = () => { scan.value = last; scan.oninput(); };
    }
    scan.oninput = drawPair;
    if (!held) { scan.oninput(); return; }

    const paths = pathsFor(source);
    const observed = new Map(held.rows);
    add(panel, 'b', source.name + ' vs ' + held.column + ' · held out');
    add(panel, 'small', held.readAt ? ' · File read ' + new Date(held.readAt).toLocaleString() : ' · File read time unknown');
    // A kept step or first mismatch can be far from the next actual
    // measurement. Include agreements and zeroes, but never missing cells,
    // or a row beyond both predictions. Do not move the kept bookmark.
    const steps = held.rows.filter(([t, v]) => v !== null && t >= start && t <= Number(scan.max))
      .map(([t]) => t);
    const nav = add(panel, 'div', '');
    nav.className = 'held-nav';
    nav.hidden = !steps.length;
    const jump = (label, direction) => {
      let target;
      const b = add(nav, 'button', label, () => {
        if (target == null) return;
        scan.value = target;
        scan.oninput();
      });
      b.setAttribute('aria-label', label + ' observation');
      return t => {
        target = t;
        // Keep keyboard focus when the last click reaches an endpoint.
        b.setAttribute('aria-disabled', String(t == null));
        b.textContent = direction < 0 ? '← Previous' : 'Next →';
        if (t != null) b.textContent = direction < 0 ? '← Previous · ' + t : 'Next · ' + t + ' →';
        b.title = t == null ? 'No ' + label.toLowerCase() + ' observation' : 'Observation at step ' + t;
      };
    };
    const previous = jump('Previous', -1);
    const position = add(nav, 'span', '');
    const next = jump('Next', 1);
    const current = add(panel, 'div', '');
    current.className = 'held-current';
    current.setAttribute('aria-live', 'polite');
    paths.forEach((path, k) => {
      const s = scoreHeldOut(path, start, observed);
      const line = add(panel, 'div', '');
      line.className = 'held-score';
      add(line, 'b', labels[k]);
      add(line, 'span', s.paired ? s.paired + '/' + path.length + ' compared · ' + s.different +
        (s.different === 1 ? ' differs' : ' differ') : 'No overlap');
      if (s.first !== null) {
        add(line, 'button', 'First difference · ' + s.first, () => {
          scan.value = s.first; scan.oninput(); scan.focus();
        }).setAttribute('aria-label', labels[k] + ' first difference at step ' + s.first);
      }
      const count = (n, unit) => n + ' ' + unit + (n === 1 ? '' : 's');
      add(line, 'small', count(s.absent, 'absent step') + ' · ' + count(s.missing, 'missing cell') +
        ' · ' + count(s.outside, 'row') + ' outside prediction');
    });
    add(panel, 'small', 'Private · Saved readings include this column. The model is unchanged.');
    scan.oninput = () => {
      drawPair();
      const step = Number(scan.value), value = observed.get(step);
      let lo = 0, hi = steps.length;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (steps[mid] < step) lo = mid + 1;
        else hi = mid;
      }
      const here = steps[lo] === step;
      previous(steps[lo - 1]);
      next(steps[here ? lo + 1 : lo]);
      position.textContent = here ? 'Observation ' + (lo + 1) + ' of ' + steps.length
        : steps.length + (steps.length === 1 ? ' observation' : ' observations');
      const actual = value === undefined ? 'no row' : value === null ? 'missing' : value;
      const predicted = paths.map((path, k) => {
        const v = path[step - start];
        return labels[k] + ' ' + (v === undefined ? 'ended' : v);
      });
      current.textContent = 'Step ' + step + ' · Observed ' + actual + ' · ' + predicted.join(' · ');
    };
    scan.oninput();
  }

  _initExperiments() {
    const $ = id => document.getElementById(id);
    this._experiments = [];
    this._experimentNumber = 0;
    this._modalize('experiments-overlay');
    $('mc-kept').onclick = () => this._showExperiment(this._experiments[0]);
    $('run-keep').onclick = () => this._keepExperiment();
    const close = () => this._hideModal('experiments-overlay');
    $('experiments-close').onclick = close;
    $('experiments-overlay').onclick = e => { if (e.target === $('experiments-overlay')) close(); };
  }

  _displayedRunRows() {
    const { change: c, wire, wires } = this._runView;
    return c.rows.filter(row => !row.wire || row.id === wire).map(row =>
      row.wire ? { ...row, name: wires.selectedOptions[0].text + ' · moved' } : row);
  }

  // sourceKey: modelKey of the model the sweep froze, not of the canvas now.
  _keepSweep(data, token, sourceKey) {
    const shelf = this._experiments;
    const same = shelf.find(s => s.token === token && s.moment === data.moment);
    if (same) return this._showExperiment(same);
    if (shelf.length >= 8) {
      this._showExperiment(shelf[0], 'Not kept. Remove one of the eight experiments first. ');
      return;
    }
    let entry;
    try { entry = measuredSweep(data); }
    catch (err) { this._toast('Could not keep this pair. ' + err.message); return; }
    entry.token = token;
    entry.sourceKey = sourceKey;   // this visit only: measuredSweep leaves it out of files
    entry.number = ++this._experimentNumber;
    shelf.unshift(entry);
    this._showExperiment(entry, 'Kept. ');
  }

  _drawSweepRecord(entry) {
    const $ = id => document.getElementById(id);
    const scan = $('experiment-scan'), list = $('experiment-readings');
    const label = document.createElement('b'), values = document.createElement('span');
    const row = document.createElement('div');
    label.textContent = entry.reading;
    const final = document.createElement('small');
    final.textContent = 'Final ' + entry.paths.map(p => p[p.length - 1]).join(' → ');
    row.append(label, values, final);
    list.replaceChildren(row);
    this._renderSweepMarks(row, scan, entry);
    scan.oninput = () => {
      const t = Number(scan.value);
      $('experiment-at').textContent = t;
      scan.setAttribute('aria-valuetext', 'Step ' + t);
      final.hidden = entry.ends.every(end => t === end);
      values.textContent = entry.paths.map((p,k) => t <= entry.ends[k] ? p[t] : 'ended at ' + entry.ends[k]).join(' → ');
      this._markSweepStep(row, t);
    };
    scan.oninput();
  }

  _keepExperiment() {
    const { change: c, wire } = this._runView;
    if (!c?.rows) return;
    const shelf = this._experiments, moment = Number(document.getElementById('run-scan').value);
    const same = shelf.find(s => s.token === c.token && s.wire === wire && s.moment === moment);
    if (same) return this._showExperiment(same);
    if (shelf.length >= 8) return this._showExperiment(shelf[0], 'Not kept. Remove one of the eight experiments first. ');
    const edits = c.fields.filter(f => f.value !== f.input.valueAsNumber)
      .map(f => `${f.key} ${f.value} → ${f.input.valueAsNumber}`).join(', ');
    const rows = this._displayedRunRows();
    const entry = {
      number: ++this._experimentNumber, name: '', token: c.token, rows, wire, edits, moment, at: c.at,
      model: (c.base.meta?.name || 'Untitled') + (this._runView.sweep ? ' · ' + this._runView.sweep.setting : ''),
      seed: String(c.run.res.seed), run: c.run.index + 1,
      recorded: new Date().toISOString(),
      last: Number(document.getElementById('run-scan').max), horizon: c.run.last
    };
    if (wire && c.describe) {
      const i = moment - c.at - 1;
      const clip = s => s.length > WIRE_DETAIL_LIMIT ? s.slice(0, WIRE_DETAIL_LIMIT - 1) + '…' : s;
      entry.evidence = { wire, step: moment, original: clip(c.reasons[i].text), trial: clip(c.trialReasons[i].text) };
    }
    shelf.unshift(entry);
    this._showExperiment(entry, 'Kept. ');
  }

  _showExperiment(entry, notice = '') {
    const shelf = this._experiments, $ = id => document.getElementById(id);
    const list = $('experiments-list'), scan = $('experiment-scan'), name = $('experiment-name');
    $('experiment-observations').replaceChildren();
    const open = $('mc-kept');
    open.textContent = `Kept experiments (${shelf.length})`;
    open.hidden = !shelf.length;
    if (!entry) {
      list.replaceChildren();
      $('experiment-readings').replaceChildren();
      $('experiment-source').textContent = name.value = '';
      scan.oninput = name.oninput = $('experiment-save').onclick = $('experiment-remove').onclick = null;
      $('experiment-moment').onclick = $('experiment-end').onclick = null;
      this._hideModal('experiments-overlay');
      if (!this._runView?.change) $('mc-run').focus();
      return;
    }
    const sweep = entry.origin === 'sweep-reset';
    const last = sweep ? Math.max(...entry.ends) : entry.last;
    const titleOf = item => item.name.trim() || (item.origin === 'sweep-reset'
      ? item.reading + ' · ' + item.parameter + ' ' + item.settings.join(' → ') : item.edits);
    $('experiments-note').textContent = notice + (entry.file
      ? 'Read-only predictions · ' + entry.file + ' · Imported measurements, not a rerun.'
      : 'Kept until close or reload. Save readings to reopen with File → Open file.');
    name.readOnly = !!entry.file;
    $('experiment-save').onclick = () => this._saveReadings(entry);
    list.replaceChildren();
    let selected;
    for (const item of shelf) {
      const b = document.createElement('button'), title = document.createElement('b'), sub = document.createElement('small');
      b.className = 'btn';
      b.setAttribute('aria-pressed', String(item === entry));
      title.textContent = titleOf(item);
      sub.textContent = `#${item.number} · Run ${item.run} · step ${item.moment}`;
      b.append(title, sub);
      b.onclick = () => this._showExperiment(item);
      list.append(b);
      if (item === entry) selected = b;
    }
    name.value = entry.name;
    name.oninput = () => {
      entry.name = name.value;
      selected.firstChild.textContent = titleOf(entry);
    };
    const right = document.createElement('strong');
    right.textContent = sweep ? entry.settings[1] : 'Trial';
    $('experiment-sides').replaceChildren((sweep ? entry.settings[0] : 'Original') + ' → ', right);
    // The canvas cannot change under this dialog, so checking on each showing is
    // enough. A file carries no key: say so, or silence would read as a match.
    const provenance = !sweep ? '' : entry.file ? ' · Source model not verified'
      : entry.sourceKey !== modelKey(this.diagram.toJSON()) ? ' · Model differs from the canvas' : '';
    $('experiment-source').textContent = sweep
      ? `${entry.model}${provenance} · From reset · ${entry.parameter} ${entry.settings.join(' → ')} · batch seed ${entry.seed} · run ${entry.run} of ${entry.runs}`
        + ` · ${entry.horizon} steps · Final values: Lower ${entry.counts[0]} · Same ${entry.counts[1]} · Higher ${entry.counts[2]}`
        + (entry.ends.some(t => t < entry.horizon) ? ' · Last steps ' + entry.ends.join(' → ') : '')
      : `${entry.model} · ${new Date(entry.recorded).toLocaleString()} · batch seed ${entry.seed} · run ${entry.run} · after step ${entry.at}: ${entry.edits}`
      + (entry.last < entry.horizon ? ` · Trial ended at ${entry.last}, original ran to ${entry.horizon}` : '');
    $('experiment-remove').onclick = async () => {
      const ok = await this._confirmGuard(entry.file ? 'Remove from this visit? The file stays on disk.'
        : 'Remove this kept comparison? The model and batch stay unchanged.',
        'Remove experiment', { confirm: 'Remove' });
      if (!ok) return;
      const i = shelf.indexOf(entry);
      if (i < 0) return;
      shelf.splice(i, 1);
      this._showExperiment(shelf[i] || shelf[0], 'Removed. ');
    };
    scan.min = sweep ? 0 : entry.at + 1;
    scan.max = last;
    scan.value = entry.moment;
    for (const [id, text, step] of [['experiment-moment', 'Kept', entry.moment], ['experiment-end', 'End', last]]) {
      $(id).textContent = text + ' ' + step;
      $(id).onclick = () => { scan.value = step; scan.oninput(); };
    }
    if (sweep) this._drawSweepRecord(entry);
    else this._drawMeasuredRows(entry.rows, entry.at, 'experiment', entry.evidence);
    this._heldOutPanel(entry, scan, scan.oninput);
    const opening = $('experiments-overlay').classList.contains('hidden');
    if (opening) this._showModal('experiments-overlay');
    selected.focus();
    selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  _clearStartMap(c) {
    c.map = null;
    const panel = document.getElementById('run-map');
    panel.hidden = true;
    panel.replaceChildren();
  }

  // A start is a separate intervention, not a sample along the current trace.
  // Keep only its first difference; opening it repeats the normal comparison.
  async _mapStarts(row, from) {
    const c = this._runView.change;
    if (!c) return;
    const { run, base } = c, $ = id => document.getElementById(id);
    const panel = $('run-map'), start = $('run-start');
    const first = from ?? 2 + 12 * Math.floor((c.at - 1) / 12);
    const last = Math.min(run.last, first + 11);
    const map = c.map = { id: row.id };
    const current = () => this._runView?.change === c && c.map === map;
    const edits = c.fields.filter(f => f.input.valueAsNumber !== f.value);
    const make = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
    const button = (text, label, click) => {
      const b = make('button', text);
      b.className = 'btn';
      b.setAttribute('aria-label', label);
      b.onclick = click;
      return b;
    };
    const head = make('div', ''), strip = make('div', '');
    head.className = 'run-map-head';
    strip.className = 'run-map-strip';
    const prev = button('‹', 'Earlier starts', () => this._mapStarts(row, Math.max(2, first - 12)));
    const next = button('›', 'Later starts', () => this._mapStarts(row, last + 1));
    prev.disabled = first === 2;
    next.disabled = last === run.last;
    const close = button('×', 'Close start map', () => {
      this._clearStartMap(c);
      start.focus();
    });
    head.append(make('b', row.name + ' · starts ' + first + '–' + last), prev, next, close);
    const status = make('div', 'Checking starts…');
    status.setAttribute('role', 'status');
    const reading = make('strong', '');
    reading.setAttribute('aria-live', 'polite');
    map.show = () => {
      const t = Number($('run-scan').value), i = t - c.at - 1;
      const series = c.rows?.find(x => x.id === map.id && x.wire === row.wire);
      reading.textContent = series ? 'Step ' + t + ' · ' + series.a[i] + ' → ' + series.b[i] : '';
    };
    map.show();
    panel.replaceChildren(head, strip, reading, status);
    panel.hidden = false;
    const marks = [];
    for (let t = first; t <= last; t++) {
      const b = button(t, 'Start ' + t + ', unchecked', null);
      b.disabled = true;
      b.dataset.step = t;
      strip.append(b);
      marks.push(b);
    }
    map.highlight = () => {
      for (const b of marks) b.setAttribute('aria-pressed', String(b.dataset.step === start.value));
    };
    map.highlight();
    close.focus({ preventScroll: true });
    $('run-change').scrollTop = 0;
    const size = Math.max(1, run.res.nodes.length + run.diagram.connections.size);
    let hits = 0, matches = 0;
    for (const b of marks) {
      const t = Number(b.dataset.step), at = t - 1;
      if ((run.last - at) * size > 250000) continue;
      await new Promise(done => requestAnimationFrame(done));
      if (!current()) return;
      try {
        const r = await this._checkedChange({ run, base, at }, edits, current);
        if (!current()) return;
        const series = r.value?.rows.find(x => x.id === row.id && x.wire === row.wire);
        if (!series) continue;
        const i = series.b.findIndex((v, j) => !readsSame(v, series.a[j]));
        if (!series.a.every(Number.isFinite) || !series.b.every(Number.isFinite)) continue;
        if (i < 0 && r.value.last !== run.last) continue;
        const hit = i >= 0;
        if (hit) hits++; else matches++;
        const label = 'Start ' + t + (hit ? ', first difference at step ' + (t + i) : ', matches throughout');
        b.setAttribute('aria-label', label);
        b.title = label;
        if (hit) b.textContent = t + '•';
        b.classList.toggle('hit', hit);
        b.disabled = false;
        b.onclick = () => {
          if (current()) {
            start.value = t;
            c.jump = hit ? t + i : run.last;
            start.oninput();
          }
        };
      } catch (err) {
        console.error(err);
      }
    }
    status.textContent = '• ' + hits + ' differ · ' + matches + ' match · ' + (marks.length - hits - matches) + ' unchecked';
  }

  _drawRunChange() {
    const { change: c } = this._runView;
    if (!c?.rows) return;
    const rows = this._displayedRunRows();
    this._drawMeasuredRows(rows, c.at, 'run');
    const jump = document.getElementById('run-attempt');
    jump.hidden = true;
    jump.onclick = null;
    if (!c.describe) return;
    // Both sides use the same profile. Compare each rule in order, never
    // the message, input, probability or amount that happened to move.
    let complete = true;
    for (let i = 0; i < c.trialReasons.length; i++) {
      const a = c.reasons[i].attempts, b = c.trialReasons[i].attempts;
      if (!a.length || a.length !== b.length || a.includes(null) || b.includes(null)) {
        complete = false;
        continue;
      }
      if (a.every((value, j) => value === b[j])) continue;
      const step = c.at + 1 + i;
      jump.textContent = (complete ? 'First attempt difference' : 'Attempt difference') + ' · ' + step;
      jump.hidden = false;
      jump.onclick = () => {
        const scan = document.getElementById('run-scan');
        scan.value = step;
        scan.oninput();
        scan.focus();
      };
      break;
    }
  }

  _drawMeasuredRows(rows, at, prefix, kept) {
    const list = document.getElementById(prefix + '-readings'), scan = document.getElementById(prefix + '-scan');
    list.replaceChildren();
    const show = [];
    for (const row of rows) {
      const el = document.createElement('div'), label = document.createElement('b');
      const pair = document.createElement('span'), trial = document.createElement('strong');
      label.textContent = row.name;
      el.append(label, pair);
      if (prefix === 'run') {
        const map = el.appendChild(document.createElement('button'));
        map.className = 'btn';
        map.textContent = 'Which starts?';
        map.setAttribute('aria-label', 'Which starts change ' + row.name + '?');
        map.onclick = () => this._mapStarts(row);
      }
      const events = readingTransitions(row.a, row.b).slice(0, 2);
      const jumps = document.createElement('div');
      jumps.className = 'run-jumps';
      el.append(jumps);
      if (row.wire && kept?.wire === row.id) {
        const detail = document.createElement('div');
        detail.id = 'experiment-evidence';
        for (const [label, value] of [['Original', kept.original], ['Trial', kept.trial]]) {
          const line = document.createElement('div');
          line.textContent = label + ' · ' + value;
          detail.append(line);
        }
        el.append(detail);
        show.push(i => { detail.hidden = at + 1 + i !== kept.step; });
      }
      for (const event of events) {
        const t = at + 1 + event.first, b = document.createElement('button');
        b.className = 'btn';
        b.textContent = event.kind + ' ' + t;
        b.setAttribute('aria-label', label.textContent + ' · ' + b.textContent);
        b.onclick = () => { scan.value = t; scan.oninput(); };
        jumps.append(b);
      }
      show.push(i => {
        if (i >= row.b.length) {
          el.className = 'same';
          trial.textContent = 'ended at ' + (at + row.b.length);
          pair.replaceChildren(fmtStat(row.a[i]) + ' → ', trial);
          return;
        }
        const a = row.a[i], b = row.b[i], same = readsSame(a, b);
        el.className = same ? 'same' : 'different';
        const exact = !same && fmtStat(a) === fmtStat(b);
        trial.textContent = exact ? String(b) : fmtStat(b);
        pair.replaceChildren((exact ? String(a) : fmtStat(a)) + ' → ', trial);
      });
      list.append(el);
    }
    scan.oninput = () => {
      const t = Number(scan.value);
      document.getElementById(prefix + '-at').textContent = t;
      scan.setAttribute('aria-valuetext', 'Step ' + t);
      for (const draw of show) draw(t - at - 1);
      if (prefix === 'run') {
        const c = this._runView.change, i = t - at - 1;
        const evidence = document.getElementById('run-evidence');
        evidence.hidden = !c.describe;
        if (c.describe) {
          const [original, trial] = evidence.querySelectorAll('span');
          original.textContent = c.reasons[i].text;
          trial.textContent = c.trialReasons[i].text;
        }
        c.map?.show();
      }
    };
    scan.oninput();
  }

  _playRun() {
    const v = this._runView, run = v.run;
    if (run.engine.step === run.last) this._showRunStep(0);
    v.timer = setInterval(() => this._showRunStep(run.engine.step + 1, true), Math.max(60, 1000 / this.engine.speed));
    this._syncRunPlay();
  }

  _stopRunPlay() {
    clearInterval(this._runView.timer);
    this._runView.timer = null;
    this._syncRunPlay();
  }

  _syncRunPlay() {
    const b = document.getElementById('run-play'), on = !!this._runView.timer;
    b.replaceChildren(this._faIcon(on ? 'pause' : 'play'));
    b.title = on ? 'Pause' : 'Play';
    b.setAttribute('aria-label', b.title);
  }

  // Closed: stop playing, drop the run (or its check, if that was still going) and
  // empty its canvas, so no second set of nodes stays on the page.
  _closeRun() {
    this._leaveProfiles(false);
    this._leaveRunChange(false);
    this._stopRunPlay();
    const { renderer } = this._runView;
    this._runView.run = null;
    renderer.balls.clear();
    renderer.clearStep();
    renderer.selectedId = null;
    renderer.diagram = new Diagram();
    renderer.engine = null;
    renderer.render();
  }
}
App._mixin(AppReplay);
