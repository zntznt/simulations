// What the workspace shows of the two runs, in the order of Fieldwork 08: the samples under the slider, the marks on the
// canvas in three readings, and the watched node with its difference. The runs are the ones of app-knob.js.

const FIELD_MODES = { reach: 'Reach', onset: 'First change', time: 'At step' };

// Both Lens and Compare navigate local differences. A return is a measured
// equality after a split, not a claim that the rest of the histories agree.
function readingTransitions(x, y) {
  const events = [];
  let previous = null;
  for (let t = 0; t < Math.min(x.length, y.length); t++) {
    if (!Number.isFinite(x[t]) || !Number.isFinite(y[t])) { previous = null; continue; }
    const different = !readsSame(x[t], y[t]);
    if (different !== previous && (different || previous === true))
      events.push({ first: t, kind: different ? 'Split' : 'Return' });
    previous = different;
  }
  return events;
}

class AppField {
  // Per node: the difference at every step both runs have, when it first and last differs, and how large that is
  // against the node's own readings.
  _fieldRows(a, b) {
    if (b.rowsOf === a) return b.rows;
    const end = Math.min(a.last, b.last), rows = [];
    for (const [id, base] of a.values) {
      const trial = b.values.get(id), row = { id, delta: [], first: null, last: null, count: 0, peak: 0, scale: 0 };
      const node = this.diagram.nodes.get(id);
      if (!trial || !node || !this._canWatch(node)) continue;   // a source without a limit is no reading
      for (let t = 0; t <= end; t++) {
        const d = readsSame(base[t], trial[t]) ? 0 : trial[t] - base[t] || 0;
        row.delta.push(d);
        for (const v of [base[t], trial[t]]) if (isFinite(v)) row.scale = Math.max(row.scale, Math.abs(v));
        if (!d) continue;
        row.first ??= t; row.last = t; row.count++;
        row.peak = Math.max(row.peak, Math.abs(d));
      }
      rows.push(row);
    }
    Object.assign(b, { rowsOf: a, rows });
    return rows;
  }

  // Canvas reach still counts ordinary node values. Only the listener
  // chart, split navigation and delta strip use a selected queue counter.
  _listenerRow(a,b,id) {
    const k = this._knob;
    if (!k.measure || id !== k.watch) return this._fieldRows(a,b).find(row => row.id === id);
    const x = this._reading(a), y = this._reading(b);
    if (!x || !y) return null;
    if (k.counterRow?.x === x && k.counterRow.y === y) return k.counterRow;
    const row = { x, y, first:null, count:0, peak:0, delta:[] };
    for (let i=0; i<Math.min(x.length,y.length); i++) {
      const d = y[i]-x[i];
      row.delta.push(d);
      if (d) { row.first ??= i; row.count++; row.peak = Math.max(row.peak,Math.abs(d)); }
    }
    return k.counterRow = row;
  }

  // The two runs that are compared: what is staged against the model, or a sample that is peeked at against what is staged.
  _fieldPair() {
    const k = this._knob, peek = k.sample != null && k.after ? k.lines.get(k.sample) : null;
    const preview = k.response?.peek;
    if (preview != null && k.after) return [k.after, k.response.runs[preview]];
    const moved = this._lensMove();
    if (moved) return [moved.from, moved.run];
    return peek ? [k.after, peek] : [k.before, k.after];
  }

  _closeLinkTrace() {
    this._knob.linkTrace = null;
    this._showMarks();
  }

  // Re-run two points in the same grid slice. Compare actual per-step
  // transfers, not changes in node totals. Ignore unshared time after an end.
  async _traceGap() {
    const k = this._knob, m = k.map, state = m?.gaps, g = state?.items[state.index];
    if (k.linkTrace) return this._closeLinkTrace();
    if (!g?.results || !g.pick || g.following || k.routeKey || !m.playPair || this._runShown) return;
    this._playField(false);
    const pair = g.pick, from = g.vertical ? [pair[0],g.lo] : [g.lo,pair[1]];
    const trace = k.linkTrace = {g,pair,from,state,job:k.job,index:0,events:[]};
    const current = () => this._knob===k && k.linkTrace===trace && k.job===trace.job && m.gaps===state;
    const {playPair} = m, steps = [], seen = new Set();
    const totals = transfers => {
      const sums = new Map();
      for (const {connId,amount} of transfers) {
        if (this.diagram.connections.get(connId)?.type !== ConnectionType.RESOURCE) continue;
        sums.set(connId,(sums.get(connId)||0)+amount);
      }
      return sums;
    };
    this._showField();
    try {
      const a = await playPair(...from,(step,moves)=>{ steps[step]=totals(moves); });
      if (!current()) return;
      const b = await playPair(...pair,(step,moves)=>{
        const left = steps[step];
        if (!left) return;
        const right = totals(moves);
        for (const id of new Set([...left.keys(),...right.keys()])) {
          if (seen.has(id)) continue;
          const before = left.get(id) ?? 0, after = right.get(id) ?? 0;
          if (readsSame(before,after)) continue;
          seen.add(id);
          trace.events.push({id,step,before,after});
        }
      });
      if (!current()) return;
      trace.rows = this._fieldRows(a,b);
      trace.end = Math.min(a.last,b.last);
    } catch {
      if (!current()) return;
      trace.failed = true;
    }
    this._showField();
  }

  _stepLink(by) {
    const trace = this._knob?.linkTrace, n = trace?.events.length;
    if (!n || !trace.rows) return;
    trace.index = (trace.index+by+n)%n;
    this._showField();
  }

  _linkReadout(trace) {
    const $ = id => document.getElementById(id), box = $('field-links');
    box.hidden = !trace;
    $('gap-trace').setAttribute('aria-pressed',String(!!trace));
    this._write($('gap-trace'),trace ? 'Close trace' : 'Trace links');
    if (!trace) return;
    const n = trace.events.length, event = trace.rows && trace.events[trace.index];
    const [scope,step,name,amount] = box.querySelector('[role=status]').children;
    $('link-prev').disabled = $('link-next').disabled = !event || n<2;
    const pair = '(' + trace.from.join(',') + ') → (' + trace.pair.join(',') + ')';
    this._write(scope,'Trace '+pair);
    if (!event) {
      delete name.dataset.wire;
      box.removeAttribute('title');
      this._write(step,'');
      this._write(name,trace.failed ? 'Trace unavailable' : trace.rows ? 'No transfer differs through step '+trace.end : 'Measuring transfers…');
      this._write(amount,'');
      return;
    }
    const {id,before,after} = event, c = this.diagram.connections.get(id);
    const label = id => { const node = this.diagram.nodes.get(id); return node?.label || node?.type || id; };
    const link = label(c.sourceId)+' → '+label(c.targetId);
    name.dataset.wire = id;
    this._write(step,`Δ ${trace.index+1}/${n} · Step ${event.step}`);
    this._write(name,link);
    this._write(amount,fmtStat(before)+' → '+fmtStat(after));
    box.title = pair+' · first transfer difference · '+step.textContent+' · '+link+' · '+amount.textContent;
  }

  _showField() {
    this._showPatch();
    const k = this._knob, R = this.renderer, $ = i => document.getElementById(i);
    if (k?.linkTrace && (!this._fieldOn() || this._runShown || k.job!==k.linkTrace.job ||
        k.map?.gaps!==k.linkTrace.state || this._activeLens() || k.sample!=null || k.response?.peek!=null)) k.linkTrace = null;
    const trace = k?.linkTrace;
    this._linkReadout(trace);
    $('trial-scope').hidden = !trace;
    if (!this._fieldOn() || this._runShown || !k) { this._overlay?.clear(); $('field-hint').hidden = true; return; }
    this._overlay ||= new FieldOverlay(R);
    this._overlay.tune(k.id);
    const [a, b] = this._fieldPair(), mode = this._fieldMode || 'reach';
    R.svg.classList.toggle('field-pending', !a || !b || (k.sample == null && k.played !== k.value));
    if (!a || !b) return;
    const moved = k.response?.peek == null && this._lensMove();
    const watch = moved?.both && k.lensProbe || k.watch;
    const rows = this._fieldRows(a, b), end = Math.min(a.last, b.last), t = Math.min(moved ? k.lensCursor ?? k.at ?? k.lens.step : this._lookedAt() ?? end, end), at = r => r.delta[t], differ = rows.filter(r => r.first !== null), now = differ.filter(at), was = differ.filter(r => !at(r) && r.first < t), more = now.filter(r => at(r) > 0).length, total = rows.length;
    if (trace) this._write($('trial-scope'),`Model → staged (${k.value},${k.two.value}) · Preview ${t}`);
    const event = trace?.rows && trace.events[trace.index];
    if (event) {
      this._overlay.update(trace.rows,'time',event.step,watch);
      this._overlay.showTransfer(event);
    } else {
      this._overlay.update(this._marksOn() ? rows : rows.map(r => ({ ...r, first: null, delta: [] })), mode, t, watch);
      this._overlay.locate(k.peek ? k.all.get(k.peek)?.id : k.named || k.hand ? k.id : null);
    }
    // The words that go with it.
    const n = mode === 'time' ? now.length : differ.length, what = moved ? 'Lens ' + moved.source.join(' × ') + ' → ' + moved.to.join(' × ') + (moved.both ? ' · ' + (this.diagram.nodes.get(watch)?.label || 'Node') + ' · Click a node to trace' : '') : k.response?.peek != null ? 'Blend ' + k.response.peek + '% B vs staged' : k.sample != null ? `Peek ${fmtStat(k.sample)} against ${fmtStat(k.value)}` : 'Preview';
    for (const x of $('field-modes').children) x.setAttribute('aria-pressed', String(x.dataset.mode === mode));
    this._write($('field-count'), `${n} / ${total}`);
    this._write($('field-key'), mode === 'time' ? `+${more}, −${now.length - more}, ${was.length} only earlier` : mode === 'onset' ? 'the step it first differs' : 'at some step');
    this._write($('field-status'), !moved && k.after === k.before ? 'Nothing is turned' : `${differ.length} of ${total} ${k.measure ? 'canvas values' : 'nodes'} differ, steps 0 to ${end}`);
    const range = $('field-step');
    range.max = String(end);
    if (range.value !== String(t)) range.value = String(t);
    range.setAttribute('aria-valuetext', `Step ${t}`);
    this._write($('field-tick'), `${t} / ${end}`);
    $('field-hint').hidden = false;
    const events = !!moved?.both && differ.length > 0;
    $('field-events').hidden = !events;
    if (events) this._fieldEvents(rows, watch, t);
    else if ($('event-list').source) {
      $('event-list').replaceChildren();
      $('event-list').source = null;
      $('event-prev').onclick = $('event-next').onclick = null;
    }
    this._write($('field-message'), events ? (k.lensIntervals ? this._readingName(watch) || 'Trace' : moved.source.join(' × ') + ' → ' + moved.to.join(' × ')) : !differ.length ? `${what}. ${!moved && k.sample == null && k.after === k.before ? 'Turn a setting · Click a node to listen' : k.measure ? 'No canvas value differs' : 'No node differs'}` : mode === 'time' ? `${what}. Step ${t}: ${now.length} differ${was.length ? `, dashed ${was.length} only earlier` : ''}` : mode === 'onset' ? `${what}. The number is the step it first differs` : `${what}. The bars are the steps that differ, from 0 to ${end}`);
    const row = this._listenerRow(a,b,watch), read = r => this._reading(r,watch)?.[t];
    this._write($('field-ref'), `${moved?.both ? 'Held' : moved ? 'Original' : k.response?.peek != null || k.sample != null ? 'Staged' : 'Model'} ${fmtStat(read(a))}`);
    this._write($('field-trial'), `${moved?.both ? 'Now' : moved ? 'Nudge' : k.response?.peek != null || k.sample != null ? 'Peek' : 'Tried'} ${fmtStat(read(b))}`);
    this._write($('field-delta'), `Δ ${row && at(row) > 0 ? '+' : ''}${fmtStat(row ? at(row) : 0)}`);
    $('field-delta').className = row && at(row) > 0 ? 'more' : row && at(row) < 0 ? 'less' : '';
    const back = moved && k.lensReturn;
    this._write($('field-first'), back ? 'Back ' + back.step : 'First Δ');
    $('field-first').title = back ? 'Return to step ' + back.step : 'First step where the watched readings differ';
    $('field-first').disabled = !back && (!row || row.first === null);
  }

  // The difference at each step under the chart: up for more, down for less.
  _deltaBars(px, y) {
    const k = this._knob, [a, b] = this._fieldPair(), row = this._listenerRow(a,b,k.watch), w = Math.max(1, 0.8 * (px(1) - px(0) || 4));
    if (!row?.count) return `<line class="mc-band-axis" x1="${px(0)}" y1="${y}" x2="${px(Math.max(a.last, b.last))}" y2="${y}"/>`;
    const path = sign => row.delta.map((d, t) => (d * sign > 0 ? `M${(px(t) - w / 2).toFixed(1)},${y} h${w.toFixed(1)} v${(-sign * Math.max(2, 18 * Math.min(1, Math.abs(d) / row.peak || 1))).toFixed(1)} h${(-w).toFixed(1)} Z` : '')).join('');
    return `<path class="field-more" d="${path(1)}"/><path class="field-less" d="${path(-1)}"/><line class="mc-band-axis" x1="${px(0)}" y1="${y}" x2="${px(row.delta.length - 1)}" y2="${y}"/>`;
  }

  // ── Samples ──
  // A bar for each value that was played, as high as the share of nodes that differ from the model there. Pointing at
  // one, or going along them with the arrows, compares it with what is staged. A click or Enter turns to it.
  _showSamples() {
    const k = this._knob, box = document.getElementById('field-samples'), row = box.parentNode;
    if (!this._fieldOn() || !k) return;
    row.hidden = k.range.length < 2;
    if (box.children.length !== k.range.length) box.replaceChildren(...k.range.map(() => { const b = document.createElement('button'); b.append(document.createElement('span')); return b; }));
    const near = k.range.reduce((m, v) => (Math.abs(v - k.value) < Math.abs(m - k.value) ? v : m), k.range[0]), slim = k.before && k.before.values.size < 2;
    // Bars keep their model baseline. Ticks answer a different question:
    // would turning here change the selected reading from what is staged?
    const staged = this._played() && this._reading(k.after), name = this._readingName();
    let changed = 0, measured = 0, detail = '';
    [...box.children].forEach((b, i) => {
      const v = k.range[i], run = k.lines.get(v), rows = run && k.before && this._fieldRows(k.before, run), n = rows ? rows.filter(r => r.first !== null).length : 0;
      const trial = run && this._reading(run);
      let note = 'not measured';
      delete b.dataset.split;
      if (staged && trial) {
        const {split,same} = compareRuns(k.after,run,k.watch,k.measure);
        measured++;
        if (split !== null) {
          changed++;
          b.dataset.split = String(split);
          note = `step ${split}: ${fmtStat(staged[split])} → ${fmtStat(trial[split])}`;
          if (same !== null) note += ` · rejoin ${same}`;
        } else {
          note = `same through step ${Math.min(k.after.last,run.last)}`;
        }
      }
      if (k.sample === v) detail = note;
      b.setAttribute('aria-description', `${name} vs staged: ${note}`);
      b.dataset.value = String(v);
      b.toggleAttribute('data-pending', !run);
      b.firstChild.style.height = `${rows ? 100 * n / Math.max(1, rows.length) : 0}%`;
      b.setAttribute('aria-pressed', String(v === k.value));
      b.classList.toggle('near', v === near);
      b.tabIndex = v === (k.sample ?? near) ? 0 : -1;
      b.setAttribute('aria-label', `${this._knobText(k,v)}: ${rows ? `${n} of ${rows.length} nodes differ` : 'not played yet'}`);
    });
    const cue = document.getElementById('field-forecast');
    this._write(cue.firstElementChild, name);
    this._write(cue.lastElementChild, detail || (measured ? `differs from staged at ${changed}/${measured}` : 'not measured'));
    cue.title = name + ' · ' + cue.lastElementChild.textContent;
    const peek = k.sample != null && k.lines.get(k.sample), rows = peek && k.after && this._fieldRows(k.after, peek);
    this._write(document.getElementById('field-min'), this._knobText(k,k.range[0],true));
    this._write(document.getElementById('field-max'), fmtStat(k.range.at(-1)));
    this._write(document.getElementById('field-caption'), rows ? `${this._knobText(k,k.sample)}: ${rows.filter(r => r.first !== null).length} of ${rows.length} differ from ${this._knobText(k,k.value)}` : slim ? 'Does the watched node differ' : 'Nodes that differ by value');
  }

  _peekSample(v) {
    const k = this._knob;
    if (!k || k.sample === v || (v !== null && !k.lines.has(v))) return;
    k.sample = v;
    // Compared with what is staged, and the bars go back to the model: the rows of a run are kept for one of them.
    this._drawKnob();
    this._showMarks();
  }

  // Every setting in the diagram, so the next one is not behind a click on the canvas.
  _listAny() {
    const k = this._knob, menu = document.getElementById('field-any');
    if (!this._fieldOn() || !k) return;
    if (k.anyOf !== k.all) { k.anyOf = k.all; menu.replaceChildren(...this._sorted([...k.all.values()]).map(x => new Option(`${x.name}, ${x.label}`, this._knobRef(x)))); }
    menu.value = this._knobRef(k);
    const keys = document.getElementById('field-keys'), choices = knobsOf(this.diagram,k.id);
    keys.hidden = choices.length < 2;
    if (keys.hidden) return;
    const signature = JSON.stringify([k.id,choices.map(x=>x.key)]);
    if (keys.dataset.for !== signature) {
      keys.dataset.for = signature;
      keys.replaceChildren(...choices.map(x=>{
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.dataset.key = x.key;
        b.onclick = () => {
          menu.value = this._knobRef(x);
          menu.onchange();
        };
        return b;
      }));
    }
    for (const [i,b] of [...keys.children].entries()) {
      const x = choices[i], v = k.tried.get(this._knobRef(x))?.value ?? x.value;
      this._write(b,x.label + ' ' + this._knobText(x,v));
      b.setAttribute('aria-pressed',String(k.key === x.key));
    }
  }

  // ── Play ──
  _playField(on) {
    const b = document.getElementById('field-play');
    clearInterval(this._fieldTimer);
    this._fieldTimer = null;
    if (on) {
      const k = this._knob, end = Number(document.getElementById('field-step').max);
      const loop = this._lensMove()?.both && k.lensLoop;
      if (loop) {
        k.lensCursor = null;
        if (k.at == null || k.at < loop[0] || k.at > loop[1]) this._stayAt(loop[0]);
      } else if ((this._lookedAt() ?? end) >= end) this._stayAt(0);
      this._fieldTimer = setInterval(() => {
        if (this._knob !== k || this._runShown || !this._fieldOn()) return this._playField(false);
        if (loop) {
          if (k.lensLoop !== loop || !this._lensMove()?.both || loop[1] > Number(document.getElementById('field-step').max))
            return this._playField(false);
          this._stayAt(k.at >= loop[1] ? loop[0] : k.at + 1);
          return;
        }
        const at = (k.at ?? 0) + 1;
        this._stayAt(at);
        if (at >= Number(document.getElementById('field-step').max)) this._playField(false);
      }, 90);
    }
    b.replaceChildren(this._faIcon(on ? 'pause' : 'play'));
    b.setAttribute('aria-label', on ? 'Pause' : 'Play the comparison');
  }

  // The label follows a node without moving time. Its strip seeks only to
  // measured differences; the same steps are reachable without precision pointing.
  _loopStrip(button, row, [lo,hi]) {
    const strip = document.createElement('span'), steps = [...row.steps], length = hi-lo+1;
    strip.className = 'loop-strip';
    strip.setAttribute('aria-hidden','true');
    strip.title = 'Jump to nearest difference · Shift + ← / →';
    const marks = steps.map(t => 'M'+(t-lo)+' 0h1v1h-1Z').join('');
    strip.innerHTML = '<svg viewBox="0 0 '+length+' 1" preserveAspectRatio="none"><path fill="currentColor" d="'+marks+'"/></svg>';
    button.append(strip);
    button.setAttribute('aria-keyshortcuts','Shift+ArrowLeft Shift+ArrowRight');
    button.setAttribute('aria-label',button.title + ' · Shift + left or right for previous or next difference');
    const seek = t => {
      if (!this._lensMove()?.both || !button.isConnected) return;
      this._playField(false);
      this._followComparison(row.id);
      this._stayAt(t);
      button.focus({preventScroll:true});
      this._announce('Step ' + t + ' · ' + this.diagram.nodes.get(row.id).label);
    };
    strip.onclick = e => {
      e.stopPropagation();
      const box = strip.getBoundingClientRect();
      const target = lo + Math.floor(length * (e.clientX-box.left)/box.width);
      seek(steps.reduce((a,b) => Math.abs(b-target) < Math.abs(a-target) ? b : a));
    };
    button.onkeydown = e => {
      if (!e.shiftKey || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      const at = this._knob.at;
      seek(e.key === 'ArrowRight' ? steps.find(t=>t>at) ?? steps[0] : steps.findLast(t=>t<at) ?? steps.at(-1));
    };
  }

  // First observed differences, not a causal chain. Tied nodes retain their own buttons.
  _fieldEvents(rows, watch, step) {
    const k = this._knob, $ = id => document.getElementById(id), list = $('event-list');
    const loop = k.loopOverview && k.lensLoop || null;
    $('events-loop').hidden = !k.lensLoop;
    $('events-loop').setAttribute('aria-pressed',String(!!loop));
    const intervals = !loop && !!k.lensIntervals, single = intervals ? JSON.stringify([watch,k.measure]) : null;
    $('events-first').setAttribute('aria-pressed',String(!loop && !intervals));
    $('events-returns').setAttribute('aria-pressed',String(intervals));
    if (list.source !== rows || list.single !== single || list.loop !== loop) {
      list.loop = loop;
      list.classList.toggle('loop-overview', !!loop);
      list.single = single;
      list.source = rows;
      // A return requires a measured equality after a measured difference. Never add
      // a closing event when one run ends, or treat an unobserved value as zero.
      const changes = [];
      if (loop) {
        const {from,run} = this._lensMove();
        for (const {id} of rows) {
          const x = from.values.get(id), y = run.values.get(id), steps = new Set();
          let measured = 0;
          for (let t=loop[0]; t<=loop[1]; t++) {
            if (!Number.isFinite(x[t]) || !Number.isFinite(y[t])) continue;
            measured++;
            if (!readsSame(x[t],y[t])) steps.add(t);
          }
          if (steps.size) changes.push({id,steps,measured,first:steps.values().next().value});
        }
        changes.sort((a,b)=>a.first-b.first);
      } else if (intervals) {
        const {from,run} = this._lensMove();
        const x = this._reading(from,watch), y = this._reading(run,watch);
        for (const event of readingTransitions(x, y)) changes.push({id:watch, ...event});
      } else {
        changes.push(...rows.filter(r => r.first !== null).sort((a,b) => a.first - b.first));
      }
      const label = loop ? 'Nodes differing in steps ' + loop.join('–') : intervals ? 'Splits and returns for ' + this._readingName(watch) : 'First differences';
      list.setAttribute('aria-label',label + (changes.length ? ' by step' : ': none in shared steps'));
      $('event-prev').setAttribute('aria-label','Previous event · ' + label);
      $('event-next').setAttribute('aria-label','Next event · ' + label);
      list.replaceChildren(...changes.map(row => {
        const b = document.createElement('button'), time = document.createElement('b'), node = this.diagram.nodes.get(row.id);
        const name = node.label || node.type;
        b.dataset.node = row.id;
        b.dataset.step = row.first;
        time.textContent = loop ? row.steps.size + '/' + row.measured : row.first;
        if (loop) b.changedSteps = row.steps;
        b.append(time, row.kind || name);
        if (row.kind) b.dataset.kind = row.kind.toLowerCase();
        b.title = loop ? name + ' differs at ' + row.steps.size + ' of ' + row.measured + ' measured steps · first in loop at ' + row.first : name + ' · ' + (row.kind || 'first difference') + ' at step ' + row.first;
        b.setAttribute('aria-label', b.title);
        if (loop) this._loopStrip(b, row, loop);
        b.onclick = () => {
          if (!this._lensMove()?.both || this._knob !== k) return;
          if (loop) {
            this._followComparison(row.id);
            b.focus({preventScroll:true});
            return;
          }
          this._playField(false);
          k.lensReturn ||= { at:k.at ?? null, step:k.at ?? k.lens.step, intervals };
          if (!('probe' in k.lensReturn)) k.lensReturn = { ...k.lensReturn, probe:k.lensProbe || null };
          this._followComparison(row.id);
          this._stayAt(row.first);
          b.focus({preventScroll:true});
        };
        return b;
      }));
    }
    $('event-back').hidden = !k.lensReturn;
    if (k.lensReturn) this._write($('event-back'),'Back ' + k.lensReturn.step);
    const buttons = [...list.children];
    if (loop) {
      list.style.setProperty('--loop-position', (step-loop[0]+0.5)*100/(loop[1]-loop[0]+1)+'%');
      list.classList.toggle('outside-loop', step < loop[0] || step > loop[1]);
    }
    const active = buttons.findIndex(b => b.dataset.node === watch && (loop || Number(b.dataset.step) === step));
    const after = buttons.findIndex(b => Number(b.dataset.step) > step);
    const next = loop ? active+1 : active >= 0 ? active+1 : after < 0 ? buttons.length : after;
    const prev = loop ? active-1 : active >= 0 ? active-1 : buttons.findLastIndex(b => Number(b.dataset.step) < step);
    buttons.forEach((b,i) => {
      b.classList.toggle('diff-now', !!b.changedSteps?.has(step));
      b.setAttribute('aria-current',String(i === active));
      b.tabIndex = i === (active >= 0 ? active : Math.min(next,buttons.length-1)) ? 0 : -1;
    });
    const current = buttons[active];
    if (current && list.current !== current) {
      const box = buttons[active].getBoundingClientRect(), frame = list.getBoundingClientRect();
      if (box.left < frame.left || box.right > frame.right) list.scrollLeft += box.left - frame.left - (frame.width-box.width)/2;
    }
    list.current = current;
    $('event-prev').disabled = prev < 0;
    $('event-next').disabled = next >= buttons.length;
    $('event-prev').onclick = () => buttons[prev]?.click();
    $('event-next').onclick = () => buttons[next]?.click();
  }

  _bindField() {
    const $ = i => document.getElementById(i), box = $('field-samples'), value = e => { const b = e.target.closest?.('#field-samples button'); return b ? Number(b.dataset.value) : null; }, turn = v => { const k = this._knob; Object.assign(k, { held: null, sample: null }); this._turnTo(k, v); this._showKnob(); this._playKnob(); };
    for (const id of ['field-modes','field-step','field-play','field-first']) {
      $(id).addEventListener(id==='field-step' ? 'input' : 'click', () => {
        if (this._knob?.linkTrace) this._closeLinkTrace();
      },true);
    }
    for (const id of ['gap-trace','field-links']) $(id).onkeydown = e => {
      if (!this._knob?.linkTrace || !['ArrowLeft','ArrowRight','Escape'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key==='Escape') $('link-close').click();
      else this._stepLink(e.key==='ArrowLeft' ? -1 : 1);
    };
    for (const b of $('field-modes').children) b.onclick = () => { this._fieldMode = b.dataset.mode; this._showMarks(); this._showTrail(); };
    $('field-step').oninput = () => { this._playField(false); this._stayAt($('field-step').valueAsNumber); };
    $('field-play').onclick = () => this._playField(!this._fieldTimer);
    for (const id of ['events-first','events-returns','events-loop']) $(id).onclick = () => {
      if (!this._lensMove()?.both) return;
      this._knob.loopOverview = id === 'events-loop';
      if (!this._knob.loopOverview) this._knob.lensIntervals = id === 'events-returns';
      this._showField();
      this._showTrail();
    };
    $('event-back').onclick = () => { $('field-first').click(); $('lens-chart').focus({preventScroll:true}); };
    $('event-list').onkeydown = e => {
      const buttons = [...$('event-list').children], i = buttons.indexOf(e.target);
      const index = { ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:buttons.length-1 }[e.key];
      if (index == null && e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { if (this._knob.lensReturn) $('event-back').click(); }
      else buttons[index]?.click();
    };
    $('field-first').onclick = () => {
      const k = this._knob, moved = this._lensMove();
      this._playField(false);
      if (moved && k.lensReturn) {
        this._clearLoop();
        const { at, probe, intervals } = k.lensReturn;
        if (intervals !== undefined) k.lensIntervals = intervals;
        if (probe !== undefined) k.lensProbe = probe;
        k.lensCursor = null;
        k.lensReturn = null;
        this._stayAt(at);
        return;
      }
      const [a,b] = this._fieldPair(), row = this._listenerRow(a,b,moved?.both && k.lensProbe || k.watch);
      if (row?.first == null) return;
      if (moved && row.first !== (k.at ?? k.lens.step)) k.lensReturn = { at:k.at ?? null, step:k.at ?? k.lens.step };
      this._stayAt(row.first);
    };
    $('field-any').onchange = () => { const { id, key } = this._knob.all.get($('field-any').value); Object.assign(this._knob, { prev: { id: this._knob.id, key: this._knob.key }, id, key, sample: null }); this._refreshKnob(); this._selectKnob(); };
    box.onpointermove = e => this._peekSample(value(e));
    box.onpointerleave = box.onpointercancel = () => this._peekSample(box.contains(document.activeElement) && document.activeElement.matches(':focus-visible') ? Number(document.activeElement.dataset.value) : null);
    box.addEventListener('focusin', e => {
      if (e.target.matches(':focus-visible')) this._peekSample(value(e));
    });
    box.addEventListener('focusout', e => {
      if (!box.contains(e.relatedTarget)) this._peekSample(null);
    });
    box.onclick = e => { const v = value(e); if (v !== null) turn(v); };
    box.onkeydown = e => {
      const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -Infinity, End: Infinity }[e.key], all = [...box.children];
      if (e.key === 'Escape' && this._knob.sample != null) { e.stopPropagation(); return this._peekSample(null); }
      if (!by || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault(); e.stopPropagation();
      const target = all[Math.max(0, Math.min(all.length - 1, all.indexOf(document.activeElement) + by))];
      target.focus();
      this._peekSample(Number(target.dataset.value));
    };
    // While the hand is on a setting, the canvas says where that is.
    const hand = on => { const k = this._knob; if (k && this._fieldOn() && !!k.hand !== on) { k.hand = on; this._showField(); } }, ours = e => !!e.target.closest?.('#knob-range, #knob-value, #field-samples, .knob-hand');
    $('knob').addEventListener('focusin', e => hand(ours(e)));
    $('knob').addEventListener('focusout', () => hand(false));
    $('knob').addEventListener('pointerover', e => hand(ours(e) || ours({ target: document.activeElement })));
  }
}
App._mixin(AppField);
