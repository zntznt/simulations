// A kept reading belongs to one listener and model version, not to an axis or a pair of settings.
// Keep both measurement series. Later map cells are measured against the tried series, never its label.
class AppLens {
  _keptReadings() {
    const k = this._knob;
    return (k.trail.readings || []).filter(r => r.model === k.modelKey && r.watch === k.watch && (r.measure || '') === (k.measure || ''));
  }

  _activeLens() {
    const k = this._knob, r = k?.lens;
    return r && r.watch === k.watch && (r.measure || '') === (k.measure || '') && r.model === k.modelKey && this._mapOn() ? r : null;
  }

  _openLens(r) {
    const k = this._knob;
    k.lensB = null;
    if (!k.lens) { k.lensOpenedMap = !this._mapOn(); k.byPath = false; }
    k.lensCursor = null;
    this._playField(false);
    k.inspect = k.cell = null;
    k.lensProbe = k.lensReturn = null;
    k.lensLoop = k.loopStart = null;
    k.lensIntervals = false;
    k.lensSide = k.lensHold = k.lensShift = '';
    k.family = null;
    k.lens = r;
    this._pocketEvidence();
    if (!this._mapOn()) {
      document.getElementById('knob-map-on').setAttribute('aria-pressed', 'true');
      this._refreshKnob();
    } else this._drawKnob();
    document.getElementById(k.byPath ? 'lens-path' : 'lens-step').focus({ preventScroll: true });
    document.getElementById('knob-map').scrollIntoView({ block: 'nearest' });
  }

  // A changed listener must not leave an editable grid under the same pointer.
  _dismissLens() {
    const k = this._knob;
    this._clearLoop();
    k.inspect = k.lens = k.cell = k.lensCursor = null;
    document.getElementById('knob-map-on').setAttribute('aria-pressed','false');
    this._pocketBack();
  }

  _leaveLens() {
    const k = this._knob;
    this._clearLoop();
    k.inspect = k.lens = k.cell = null;
    if (k.lensOpenedMap) {
      document.getElementById('knob-map-on').setAttribute('aria-pressed', 'false');
      this._refreshKnob();
    } else this._drawKnob();
    this._pocketBack();
    const keep = document.getElementById('lens-keep');
    (this._wide || (this._pocket && keep.getClientRects().length) ? keep : document.getElementById('knob-map-on')).focus();
    document.getElementById('knob-chart').scrollIntoView({ block: 'nearest' });
  }

  // Follow another node in the same two runs without re-filtering the source matches.
  _followComparison(id) {
    const k = this._knob, pair = this._lensMove();
    if (!pair?.both) return false;
    if (!pair.from.values.has(id) || !pair.run.values.has(id)) {
      this._toast('No paired readings for this node');
      return true;
    }
    k.lensProbe = id === k.watch ? null : id;
    k.lensCursor = null;
    this._lensChart();
    this._showField();
    this._showTrail();
    const node = this.diagram.nodes.get(id);
    this._announce('Comparing ' + (node.label || node.type));
    return true;
  }

  _clearLoop() {
    const k = this._knob;
    if (k?.lensLoop || k?.loopStart != null) {
      this._playField(false);
      k.lensLoop = k.loopStart = null;
    }
  }

  _setLoop(a, b) {
    const k = this._knob, pair = this._lensMove();
    if (!pair?.both) return;
    const last = Math.min(pair.from.last, pair.run.last);
    const lo = Math.max(0,Math.min(a,b)), hi = Math.min(last,Math.max(a,b));
    if (lo >= hi) return this._lensChart();
    k.lensReturn ||= { at:k.at ?? null, step:k.at ?? k.lens.step, probe:k.lensProbe || null, intervals:!!k.lensIntervals };
    k.lensLoop = [lo,hi];
    k.loopOverview = true;
    k.lensCursor = null;
    this._stayAt(lo);
    this._playField(true);
  }

  _bindLens() {
    const $ = id => document.getElementById(id);
    $('lens-loop').onclick = () => {
      const k = this._knob;
      if (k.lensLoop) {
        this._clearLoop();
        this._showField();
        this._lensChart();
        this._showTrail();
      } else {
        const at = k.at ?? k.lens.step;
        this._setLoop(at-3,at+3);
      }
    };
    $('lens-home').onclick = () => {
      this._followComparison(this._knob.watch);
      $('lens-chart').focus({preventScroll:true});
    };
    for (const b of $('lens-play').children) b.onclick = () => {
      const k = this._knob;
      if (!this._activeLens() || b.disabled) return;
      this._clearLoop();
      k.lensProbe = k.lensReturn = null;
      k.lensSide = b.dataset.side;
      k.cell = k.inspect;
      this._showCell();
      this._showField();
      this._showTrail();
    };
    const shift = $('lens-shift');
    const showOutlook = button => this._showOutlook(button);
    for (const button of shift.querySelectorAll('[data-move], #lens-further, #lens-retreat')) {
      button.onpointerenter = button.onfocus = () => showOutlook(button);
      button.onpointerleave = () => showOutlook(document.activeElement);
      button.onblur = () => showOutlook(shift.querySelector('[data-forecast]:hover'));
    }
    const hypothetical = $('lens-if-value');
    // The typed check survives any number of candidate previews.
    const previewReading = value => {
      const k = this._knob;
      if (!this._activeLens() || !k.prediction) return;
      k.ifPreview = value;
      this._drawMap();
      this._showTrail();
    };
    $('lens-if-options').onclick = e => {
      const option = e.target.closest('button');
      if (option) previewReading(Number(option.value));
    };
    $('lens-if-restore').onclick = () => {
      previewReading(null);
      hypothetical.focus({preventScroll:true});
    };
    $('lens-what-if').onkeydown = e => {
      if (e.key === 'Escape' && this._knob?.ifPreview != null) {
        e.preventDefault();
        e.stopPropagation();
        $('lens-if-restore').click();
      }
    };
    hypothetical.oninput = () => {
      const k = this._knob;
      if (!this._activeLens() || $('lens-what-if').hidden) return;
      k.ifPreview = null;
      k.whatIf = Number.isFinite(hypothetical.valueAsNumber) ? hypothetical.valueAsNumber : null;
      this._drawMap();
      this._showTrail();
    };
    $('lens-if-clear').onclick = () => {
      hypothetical.value = '';
      hypothetical.oninput();
      hypothetical.focus({preventScroll:true});
    };
    hypothetical.onkeydown = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        $(this._knob.ifPreview != null ? 'lens-if-restore' : 'lens-if-clear').click();
      }
    };
    $('lens-if-pin').onclick = () => {
      const k = this._knob;
      if (!this._activeLens() || $('lens-what-if').hidden) return;
      k.prediction = k.prediction ? null : k.pinCandidate;
      this._drawMap();
      this._showTrail();
    };
    $('lens-grow').onclick = () => this._growLens();
    for (const id of ['further','retreat','follow-group','extend']) $('lens-'+id).onclick = () => {
      const k = this._knob;
      if (!this._activeLens() || !k.lensShift || k.lensHold) return;
      let { distance = 1, filters = [], strip = null } = k.family || {};
      if (id === 'extend') {
        if (!k.edgePairs?.length || strip) return;
        strip = { pairs:k.edgePairs, distance, level:filters.length };
      } else if (id === 'follow-group') {
        const ids = k.lensChoices.get(String(k.inspect))?.group;
        if (!ids || ids.length >= k.matches.length) return;
        filters = [...filters, { distance, ids }];
      } else if (id === 'further') distance++;
      else if (strip && strip.distance === distance && strip.level === filters.length) strip = null;
      else if (filters.at(-1)?.distance === distance) filters = filters.slice(0,-1);
      else distance--;
      if (distance !== (k.family?.distance || 1)) k.ifPreview = null;
      // Replace rather than mutate: Trail may still own the old selection.
      k.family = distance > 1 || filters.length || strip ? { key:this._familyKey(), distance, filters, strip } : null;
      this._clearLoop();
      k.lensSide = '';
      k.lensProbe = k.lensReturn = null;
      this._drawMap();
      this._showField();
      this._showTrail();
    };
    $('lens-hold').onclick = () => {
      const k = this._knob;
      if (!this._activeLens()) return;
      this._clearLoop();
      k.lensProbe = k.lensReturn = null;
      k.lensSide = '';
      k.lensHold = k.lensHold ? '' : k.lensShift;
      this._drawMap();
      this._showField();
      this._showTrail();
    };
    for (const button of $('lens-shift').querySelectorAll('[data-move]')) button.onclick = () => {
      const k = this._knob;
      if (!this._activeLens()) return;
      this._clearLoop();
      k.lensProbe = k.lensReturn = null;
      k.lensSide = '';
      if (k.lensShift !== button.dataset.move) k.family = k.ifPreview = null;
      k.lensShift = button.dataset.move;
      if (!k.lensShift) k.lensHold = '';
      this._drawMap();
      this._showField();
      this._showTrail();
    };
    $('lens-keep').onclick = () => {
      const k = this._knob;
      if (!this._played() || k.sample != null || !this._fieldOn()) return;
      const step = Math.min(this._lookedAt() ?? k.after.last, k.after.last, k.before.last);
      const before = this._reading(k.before), trial = this._reading(k.after);
      if (!Number.isFinite(trial?.[step]) || !before) return;
      const saved = k.trail.readings ||= [];
      let r = this._keptReadings().find(x => x.step === step && x.trial.length === trial.length && x.trial.every((v,i) => readsSame(v, trial[i])));
      if (!r) {
        k.trail.readingSeq = (k.trail.readingSeq || 0) + 1;
        r = { id:k.trail.readingSeq, model:k.modelKey, watch:k.watch, measure:k.measure || '', step, before:before.slice(), trial:trial.slice() };
        saved.push(r);
      }
      this._openLens(r);
    };
    $('lens-open').onclick = () => this._openLens(this._keptReadings().at(-1));
    // B filters already measured cells. Never turn a setting or move the inspection cursor.
    const mark = $('lens-mark');
    const setB = step => {
      const k = this._knob;
      if (!this._activeLens() || k.lensB == null || step === k.lensB) return;
      this._clearLoop();
      k.lensProbe = k.lensReturn = null;
      k.lensSide = '';
      k.lensB = step;
      this._drawMap();
      this._showField();
      this._showTrail();
    };
    mark.oninput = () => setB(mark.valueAsNumber);
    let slide = null;
    const moveMark = e => {
      if (slide?.id !== e.pointerId || slide.reading !== this._activeLens()) return;
      const box = mark.getBoundingClientRect();
      setB(Math.round(Number(mark.max) * Math.min(1,Math.max(0,(e.clientX-box.left)/box.width))));
    };
    const cancelMark = () => {
      const saved = slide;
      slide = null;
      if (mark.hasPointerCapture(saved.id)) mark.releasePointerCapture(saved.id);
      if (saved.reading === this._activeLens()) setB(saved.step);
    };
    mark.onpointerdown = e => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      mark.focus({preventScroll:true});
      slide = {id:e.pointerId, step:this._knob.lensB, reading:this._activeLens()};
      mark.setPointerCapture(e.pointerId);
      moveMark(e);
    };
    mark.onpointermove = moveMark;
    mark.onpointerup = e => { if (slide?.id === e.pointerId) slide = null; };
    mark.onlostpointercapture = mark.onpointercancel = e => { if (slide?.id === e.pointerId) cancelMark(); };
    mark.onkeydown = e => {
      if (e.key === 'Escape' && slide) {
        e.stopPropagation(); e.preventDefault(); cancelMark();
      }
    };
    for (const mode of ['step','two','path']) $('lens-' + mode).onclick = () => {
      const k = this._knob;
      this._clearLoop();
      k.lensProbe = k.lensReturn = null;
      k.lensSide = '';
      k.byPath = mode === 'path';
      k.lensB = mode === 'two' ? k.lensB ?? k.lens.step : null;
      k.cell = k.inspect;
      this._drawKnob();
    };
    const chart = $('lens-chart');
    const cursor = step => {
      if (!this._activeLens()) return;
      this._knob.lensCursor = step;
      if (this._knob.lensSide) this._showField();
      this._lensChart();
    };
    // Hover follows the pointer. Commit the comparison clock only on release;
    // cancelling a drag must leave both the original and the return step alone.
    const spot = e => {
      const box = chart.getBoundingClientRect();
      const f = Math.max(0, Math.min(1, ((e.clientX - box.left) / box.width * 310 - 8) / 294));
      return Math.round(f * Number(chart.getAttribute('aria-valuemax')));
    };
    const stay = step => {
      const k = this._knob, moved = this._lensMove();
      if (!moved) return cursor(step);
      const at = k.at ?? k.lens.step;
      if (step !== at) k.lensReturn ||= { at:k.at ?? null, step:at, probe:k.lensProbe || null, intervals:!!k.lensIntervals };
      k.lensCursor = null;
      this._playField(false);
      this._stayAt(step);
    };
    let drag = null;
    const cancel = () => {
      if (this._knob) this._knob.loopStart = null;
      const id = drag;
      drag = null;
      if (id !== null && chart.hasPointerCapture(id)) chart.releasePointerCapture(id);
      cursor(null);
    };
    chart.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0) return;
      if (this._lensMove()) {
        this._playField(false);
        if (e.shiftKey && this._lensMove().both) this._knob.loopStart = spot(e);
        drag = e.pointerId;
        chart.setPointerCapture(drag);
      }
      cursor(spot(e));
    };
    chart.onpointermove = e => { if (drag === e.pointerId || (drag === null && !e.buttons && !this._fieldTimer)) cursor(spot(e)); };
    chart.onpointerup = e => {
      if (drag !== e.pointerId) return;
      drag = null;
      const k = this._knob;
      if (k?.loopStart != null) {
        const start = k.loopStart;
        k.loopStart = null;
        cursor(null);
        this._setLoop(start,spot(e));
      } else stay(spot(e));
    };
    chart.onlostpointercapture = chart.onpointercancel = e => { if (drag === e.pointerId) cancel(); };
    chart.onpointerleave = () => { if (drag === null) cursor(null); };
    chart.onblur = cancel;
    chart.onkeydown = e => {
      if (e.key === 'Escape' && drag !== null) {
        e.preventDefault(); e.stopPropagation(); cancel(); return;
      }
      if (e.key === ' ' && this._lensMove()?.both) {
        e.stopPropagation(); e.preventDefault();
        if (!e.repeat) this._playField(!this._fieldTimer);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Escape') return;
      const max = Number(chart.getAttribute('aria-valuemax')), at = Number(chart.getAttribute('aria-valuenow'));
      const next = {Home:0, End:max, ArrowLeft:at-1, ArrowRight:at+1, ArrowUp:at+1, ArrowDown:at-1, Enter:at}[e.key];
      if (next == null && e.key !== 'Backspace' && e.key !== 'Delete') return;
      e.stopPropagation(); e.preventDefault();
      if (next != null && e.shiftKey && this._lensMove()?.both && /^Arrow/.test(e.key)) {
        const k = this._knob, [lo,hi] = k.lensLoop || [at,at];
        this._setLoop(lo + (next < at ? -1 : 0), hi + (next > at ? 1 : 0));
      } else if (next != null) stay(Math.max(0, Math.min(max, next)));
    };
    $('lens-restore-steps').onclick = () => {
      const r = this._activeLens();
      if (!r) return;
      $('knob-steps').value = r.trial.length - 1;
      $('knob-steps').dispatchEvent(new Event('change', { bubbles: true }));
      $(this._knob.lensB != null ? 'lens-mark' : this._knob.byPath ? 'lens-path' : 'lens-step').focus({ preventScroll: true });
    };
    $('lens-back').onclick = () => this._leaveLens();
    $('lens-remove').onclick = () => {
      const k = this._knob;
      k.trail.readings = k.trail.readings.filter(r => r !== k.lens);
      const last = this._keptReadings().at(-1);
      if (last) this._openLens(last); else this._leaveLens();
    };
    for (const [id, by] of [['lens-prev', -1], ['lens-next', 1]]) $(id).onclick = () => {
      const k = this._knob, list = k.matches, i = list.findIndex(c => String(c) === String(k.cell));
      if (!list.length) return;
      this._clearLoop();
      k.lensProbe = k.lensReturn = null;
      k.lensSide = '';
      k.inspect = k.cell = list[((i < 0 && by < 0 ? 0 : i) + by + list.length) % list.length];
      this._pointKnob(null);
      this._showCell();
    };
    $('knob-map').addEventListener('keydown', e => {
      if (e.key === 'Escape' && this._activeLens() && e.target.tagName !== 'SELECT') {
        e.stopPropagation(); e.preventDefault();
        if (this._lensMove()?.both && this._knob.lensProbe) $('lens-home').click();
        else if (this._knob.lensSide) $('lens-play').firstElementChild.click();
        else this._leaveLens();
      }
    });
  }

  _lensControls() {
    const k = this._knob, $ = id => document.getElementById(id), saved = this._keptReadings(), r = this._activeLens();
    if (!r && k.lens) k.inspect = k.lens = k.cell = null;
    $('lens-keep').disabled = !this._played() || k.sample != null || !k.two && k.all.size < 2;
    $('lens-open').hidden = !saved.length || !!r;
    this._write($('lens-open'), 'Lens ' + saved.length);
    $('knob-lens').hidden = !r;
    $('knob').classList.toggle('inspecting', !!r);
    if (!r) return;
    const menu = $('lens-saved'), name = this._readingName() || 'Reading';
    if (menu.card !== r || menu.children.length !== saved.length) {
      menu.replaceChildren(...saved.map((x,i) => {
        const b = document.createElement('button');
        b.className = 'btn';
        b.textContent = fmtStat(x.trial[x.step]) + ' at ' + x.step;
        b.title = name + ' · reading ' + (i + 1) + ' · ends at ' + fmtStat(x.trial.at(-1));
        b.setAttribute('aria-label', b.title + ', ' + b.textContent);
        b.setAttribute('aria-pressed', String(x === r));
        b.onclick = () => this._openLens(x);
        return b;
      }));
      menu.card = r;
      menu.scrollLeft = menu.querySelector('[aria-pressed=true]').offsetLeft;
    }
    const target = $('lens-target'), reading = ' · ' + fmtStat(r.trial[r.step]) + ' at ' + r.step;
    if (target.textContent !== name + reading) target.replaceChildren(...this._named(name, reading));
    const two = k.lensB != null;
    $('lens-step').setAttribute('aria-pressed',String(!k.byPath && !two));
    $('lens-two').setAttribute('aria-pressed',String(two));
    $('lens-moments').hidden = !two;
    if (two) {
      const mark = $('lens-mark');
      mark.max = r.trial.length-1;
      mark.value = k.lensB;
      mark.setAttribute('aria-valuetext','Step ' + k.lensB + ', ' + name + ' ' + fmtStat(r.trial[k.lensB]));
    }
    $('lens-path').setAttribute('aria-pressed',String(!!k.byPath));
  }

  // Trail stores coordinates only. Rebuild on recall, publishing the whole
  // strip together and ignoring obsolete jobs, selections or maps.
  async _measureStrip(k, m, strip) {
    const {playPair} = m, pending = m.edge = {strip, playPair};
    const current = () => this._knob === k && k.map === m && m.edge === pending &&
      k.family?.strip === strip && m.playPair === playPair && this._activeLens();
    const runs = new Map();
    try {
      for (const pair of strip.pairs) {
        const run = await playPair(...pair);
        if (!current()) return;
        if (!run) { m.edge = null; return; }
        runs.set(String(pair), run);
      }
      pending.runs = runs;
    } catch {
      if (!current()) return;
      pending.failed = true;
    }
    this._drawMap();
    this._showField();
    this._showTrail();
  }

  // A destination is not an origin until the user asks to enlarge the Map.
  // Complete the rectangle privately, then swap axes without mutating captures.
  async _growLens() {
    const k = this._knob, m = k?.map, edge = m?.edge, family = k?.family;
    if (!this._activeLens() || !edge?.growth || edge.pending || edge.owner !== family || family.filters.length) return;
    const {axis,value,pairs} = edge.growth, {playPair} = m;
    const pending = edge.pending = {};
    const current = () => this._knob === k && k.map === m && m.edge === edge &&
      edge.pending === pending && k.family === family && m.playPair === playPair && this._activeLens();
    const runs = new Map(edge.runs);
    this._drawMap();
    try {
      for (const pair of pairs) {
        const run = await playPair(...pair);
        if (!current()) return;
        if (!run) throw Error('Map changed');
        runs.set(String(pair),run);
      }
    } catch {
      if (!current()) return;
      edge.pending = null;
      edge.retry = true;
      this._drawMap();
      return;
    }
    if (!current()) return;
    const whole = this._experiment();
    if (!whole.blend) whole.bank = { pair:k.blend, first:k.directA };
    k.past.push({ whole, model:k.modelKey, says:'expanding the Map' });
    if (k.past.length > 60) k.past.shift();
    for (const [key,run] of runs) m.runs.set(key,run);
    m[axis] = [...m[axis],value].sort((a,b)=>a-b);
    this._clearLoop();
    k.lensProbe = k.lensReturn = k.family = m.edge = null;
    k.lensSide = k.lensShift = '';
    k.cell = k.inspect;
    this._drawKnob();
    this._showField();
    this._showTrail();
    document.getElementById('knob-grid').focus({preventScroll:true});
  }

  _lensRun(pair) {
    const k = this._knob, edge = k.map?.edge;
    return this._cellRun(...pair) || (edge && edge.strip === k.family?.strip && edge.runs?.get(String(pair)));
  }

  _predictedReadings(values) {
    if (!values.length) return;
    const k = this._knob, list = document.getElementById('lens-if-options');
    const restore = document.getElementById('lens-if-restore');
    document.getElementById('lens-if-predictions').hidden = false;
    restore.disabled = k.ifPreview == null;
    this._write(restore, restore.disabled ? 'Predicted' : '↺ ' + (k.whatIf ?? 'Clear'));
    restore.title = restore.disabled ? 'Predictions from pinned pairs' : 'Restore ' + (k.whatIf ?? 'empty check');
    restore.setAttribute('aria-label',restore.title);
    // Reuse buttons across redraws so keyboard focus and scroll survive.
    const distinct = [];
    for (const value of values.sort((a,b)=>a-b)) {
      if (distinct.some(x=>sameReading(x,value))) continue;
      const i = distinct.push(value)-1;
      const button = list.children[i] || list.appendChild(document.createElement('button'));
      button.className = 'btn';
      button.value = String(value);
      const count = values.filter(x=>sameReading(x,value)).length;
      this._write(button,value + ' ×' + count);
      button.setAttribute('aria-label','Try ' + value + ': ' + count + ' pinned ' + (count === 1 ? 'pair' : 'pairs'));
      button.setAttribute('aria-pressed',String(k.ifPreview === value));
    }
    while (list.children.length > distinct.length) list.lastElementChild.remove();
  }

  _showOutlook(button) {
    const line = document.getElementById('lens-outlook');
    for (const cell of document.querySelectorAll('#knob-grid td[data-preview]')) delete cell.dataset.preview;
    if (line.hidden) return;
    this._write(line,button?.dataset.forecast || line.dataset.summary);
    for (const [cell, kind] of this._knob?.outlook?.get(button) || []) cell.dataset.preview = kind;
  }

  // Preview the action of each control, not a ranking. A different arrow
  // restarts at distance one and cannot borrow the current strip.
  _lensOutlook(panel, pin, moves, label, targetOf, inBounds, same, reached) {
    const k = this._knob, family = k.family, line = document.getElementById('lens-outlook');
    const origins = pin ? k.matches.filter(pair => pin.ids.includes(String(pair))) : k.matches;
    const grid = document.getElementById('knob-grid');
    const scope = pin ? 'Pinned' : family?.filters.length ? 'Following' : 'Matches';
    const distance = family?.distance || 1, move = k.lensShift;
    const filters = family?.filters || [], strip = family?.strip;
    const dropStrip = strip?.distance === distance && strip.level === filters.length;
    panel.classList.add('has-outlook');
    line.hidden = false;
    line.dataset.summary = scope + ' · ' + origins.length + (origins.length === 1 ? ' starting pair' : ' starting pairs') +
      ' · Hover or focus for readings';
    for (const b of panel.querySelectorAll('[data-move]:not([data-move=""]), #lens-further, #lens-retreat')) {
      if (b.disabled || (!move && !b.dataset.move)) continue;
      const dir = b.dataset.move || move, back = b.id === 'lens-retreat';
      const reset = dir !== move && filters.length;
      const release = back && !dropStrip && filters.at(-1)?.distance === distance;
      const action = b.dataset.move ? '' : b.textContent + ': ';
      if (reset || release) {
        b.dataset.outlook = reset ? 'All' : 'Wider';
        b.dataset.forecast = 'Changes the starting group' + (pin ? ' and clears the pin' : '');
        b.title = action + label(dir) + '. ' + b.dataset.forecast;
        b.setAttribute('aria-label',b.title);
        continue;
      }
      const steps = dir !== move ? 1 : back ? distance - (dropStrip ? 0 : 1) :
        distance + (b.id === 'lens-further' ? 1 : 0);
      const [axis,sign] = moves[dir], knob = axis ? k.two : k;
      const runs = [], marks = [];
      k.outlook.set(b,marks);
      let blocked = 0, missing = 0, changed = 0;
      for (const pair of origins) {
        const cell = grid.rows[k.map.rows.indexOf(pair[1])+1].cells[k.map.cols.indexOf(pair[0])+1];
        let run;
        for (let d = 1; d <= steps; d++) {
          const target = targetOf(pair,dir,d,false,back && dropStrip);
          run = target && this._lensRun(target);
          if (!reached(run)) {
            marks.push([cell,'unknown']);
            run = null;
            const v = Number((pair[axis]+sign*steps*knobStep(knob)).toPrecision(12));
            if (!inBounds(v,knob)) blocked++;
            else missing++;
            break;
          }
        }
        if (!run) continue;
        runs.push(run);
        if (!same(this._cellRun(...pair),run)) {
          changed++;
          marks.push([cell,'change']);
        }
      }
      const distinct = [];
      for (const run of runs) if (!distinct.some(r=>same(r,run))) distinct.push(run);
      const coverage = runs.length + '/' + origins.length;
      const outcomes = k.byPath ? distinct.length + (distinct.length === 1 ? ' trace' : ' traces') :
        k.lensB != null ? distinct.length + (distinct.length === 1 ? ' reading pair' : ' reading pairs') :
        distinct.map(r=>this._reading(r)[k.lens.step]).sort((a,b)=>a-b).join(', ');
      const partial = missing + blocked > 0;
      b.dataset.outlook = blocked === origins.length ? 'Limit' : partial ? coverage :
        origins.length === 1 ? '1/1' : distinct.length === 1 ? 'Agree' : 'Split';
      b.toggleAttribute('data-partial',partial);
      b.dataset.forecast = label(dir,steps) + ' · ' + coverage + ' measured' +
        ' · ' + changed + ' would change' +
        (missing ? ' · ' + missing + ' unknown' : '') + (blocked ? ' · ' + blocked + ' beyond limit' : '') +
        (distinct.length ? ' → ' + outcomes : '');
      b.title = action + scope + ': ' + b.dataset.forecast;
      b.setAttribute('aria-label',b.title);
    }
    const active = panel.querySelector('[data-forecast]:hover') || panel.querySelector('[data-forecast]:focus');
    this._showOutlook(active);
  }

  _familyKey() {
    const k = this._knob, m = k.map;
    return JSON.stringify([m.key,m.cols,m.rows,k.lens.id,k.lens.step,k.lensB,!!k.byPath,k.lensShift]);
  }

  _lensReached(run) {
    const k = this._knob, values = this._reading(run);
    return Number.isFinite(values?.[k.lens.step]) && (k.lensB == null || Number.isFinite(values[k.lensB]));
  }

  // Keep the source coordinates. Only use measured destinations, never clamp an edge
  // onto the last sample or count a missing observation as an unchanged response.
  _matchResponses(grid, lens, names) {
    const k = this._knob, m = k.map, panel = document.getElementById('lens-shift');
    panel.classList.remove('has-outlook');
    k.outlook = new Map();
    document.getElementById('lens-outlook').hidden = true;
    this._showOutlook(null);
    for (const b of panel.querySelectorAll('[data-outlook]')) {
      delete b.dataset.outlook;
      delete b.dataset.forecast;
      b.removeAttribute('data-partial');
      b.removeAttribute('title');
      b.removeAttribute('aria-label');
    }
    k.lensChoices = new Map();
    panel.hidden = !lens;
    grid.classList.toggle('nudged', !!(lens && k.lensShift));
    const check = document.getElementById('lens-what-if');
    check.hidden = true;
    for (const cell of grid.querySelectorAll('[data-fit]')) delete cell.dataset.fit;
    for (const cell of grid.querySelectorAll('.if-pinned')) cell.classList.remove('if-pinned');
    k.pinCandidate = null;
    document.getElementById('lens-if-predictions').hidden = true;
    if (!lens || !k.lensShift || k.lensHold || k.byPath || k.lensB != null)
      k.whatIf = k.prediction = k.ifPreview = null;
    if (!lens) { m.edge = null; return; }
    const done = this._cellRuns().length === m.rows.length * m.cols.length;
    if (k.family && k.family.key !== this._familyKey()) k.family = null;
    const distance = k.family?.distance || 1;
    const strip = k.family?.strip;
    const extend = document.getElementById('lens-extend');
    extend.hidden = true;
    const grow = document.getElementById('lens-grow');
    grow.hidden = true;
    k.edgePairs = [];
    if (m.edge && m.edge.owner !== k.family) m.edge.pending = null;
    if (!strip) m.edge = null;
    else if (done && m.playPair && (m.edge?.strip !== strip || m.edge.playPair !== m.playPair))
      this._measureStrip(k, m, strip);
    const waiting = strip && !m.edge?.runs;
    const origins = k.matches.length;
    const subset = k.family?.filters.at(-1)?.ids;
    if (subset && done) {
      k.matches = k.matches.filter(([v,w]) => {
        if (subset.includes(String([v,w]))) return true;
        const cell = grid.rows[m.rows.indexOf(w)+1].cells[m.cols.indexOf(v)+1];
        cell.classList.remove('lens-hit');
        cell.setAttribute('aria-label', cell.getAttribute('aria-label') + ', outside followed group');
        return false;
      });
    }
    const move = k.lensShift, moves = { left:[0,-1], right:[0,1], up:[1,-1], down:[1,1] };
    const label = (id, steps = 1) => {
      const [axis, sign] = moves[id];
      return names[axis] + (sign < 0 ? ' −' : ' +') + fmtStat(steps * knobStep(axis ? k.two : k));
    };
    const hold = document.getElementById('lens-hold'), held = k.lensHold;
    hold.disabled = !held && (!!k.family || !move || !done || !k.matches.length);
    hold.setAttribute('aria-pressed',String(!!held));
    this._write(hold, held ? 'Release' : 'Hold');
    for (const b of panel.querySelectorAll('[data-move]')) {
      const id = b.dataset.move;
      b.disabled = id ? !done || !k.matches.length : !move;
      if (id) {
        b.title = 'Each match: ' + label(id);
        b.setAttribute('aria-label',b.title);
        b.setAttribute('aria-pressed',String(id === move));
      }
    }
    const summary = document.getElementById('lens-response');
    const family = document.getElementById('lens-family');
    family.hidden = !!held || !move || !done || !k.matches.length;
    document.getElementById('lens-retreat').disabled = !k.family;
    document.getElementById('lens-sequence').hidden = true;
    if (!done || !k.matches.length) return this._write(summary,'');
    const [axisIndex, sign] = moves[move] || [0,0], axisKnob = axisIndex ? k.two : k;
    const ticks = axisIndex ? m.rows : m.cols;
    const edgeValue = Number(((sign < 0 ? ticks[0] : ticks.at(-1)) + sign * knobStep(axisKnob)).toPrecision(12));
    const inBounds = (v,knob = axisKnob) => Number.isFinite(v) && v >= knob.min &&
      (knob.key !== 'chance' || v <= 100) &&
      (knob.key !== 'start' || v <= knob.max);
    const valueAt = (pair,d) => Number((pair[axisIndex]+sign*d*knobStep(axisKnob)).toPrecision(12));
    const allowed = inBounds(edgeValue);
    const targetOf = (pair, direction, offset = distance, collect = false, gridOnly = false) => {
      const [axis, sign] = moves[direction], amount = offset * sign * knobStep(axis ? k.two : k);
      const target = pair.slice();
      target[axis] = (axis ? m.rows : m.cols).find(x => x !== pair[axis] && sameReading(x,pair[axis]+amount));
      if (target[axis] != null) return target;
      if (!held && !gridOnly && direction === move && allowed && sameReading(pair[axis]+amount, edgeValue)) {
        target[axis] = edgeValue;
        if (strip && m.edge?.runs?.has(String(target))) return target;
        if (collect && !strip && !k.edgePairs.some(p => String(p) === String(target))) k.edgePairs.push(target);
      }
      return null;
    };
    const two = k.lensB != null;
    const sameAt = (a,b,t) => sameReading(this._reading(a)[t], this._reading(b)[t]);
    const same = (a,b) => k.byPath ? samePath(a,b,k.watch,k.measure) :
      sameAt(a,b,lens.step) && (!two || sameAt(a,b,k.lensB));
    const describe = run => [lens.step, k.lensB].filter(t=>t != null)
      .map(t => fmtStat(this._reading(run)[t]) + ' at step ' + t).join(', ');
    const comparing = held && held !== move;
    const destinations = [], histories = [], signatures = [], firstGroups = [], secondGroups = [];
    const mark = run => {
      if (!run) return '↗';
      const value = this._reading(run)?.[lens.step];
      if (!this._lensReached(run)) return 'n/a';
      if (!k.byPath && !two) return fmtStat(value);
      let i = histories.findIndex(r => same(r,run));
      if (i < 0) i = histories.push(run) - 1;
      // A six-by-six grid can have more than 26 distinct traces.
      return two ? String(i+1) : (i >= 26 ? 'A' : '') + String.fromCharCode(65+i%26);
    };
    // Histories compare observations, not rounded display labels. An incomplete
    // path remains inspectable but cannot join a measured group.
    const groups = [];
    const reached = run => this._lensReached(run) && (!k.byPath ||
      (this._reading(run).length === lens.trial.length && Array.from(this._reading(run)).every(Number.isFinite)));
    if (!move) {
      this._lensOutlook(panel,null,moves,label,targetOf,inBounds,same,reached);
      return this._write(summary,'');
    }
    // A trace keeps its letter as the selection narrows or extends.
    if (!held && k.byPath) for (const run of this._cellRuns()) if (reached(run)) mark(run);
    const checking = !held && !two && !k.byPath && !waiting;

    // Follow groups by the entire response sequence. A conditional check
    // instead retains every matching origin, even across different paths.
    const scope = checking ? JSON.stringify([m.key,m.cols,m.rows,lens.id,lens.step,k.matches]) : null;
    if (checking && k.prediction?.scope !== scope) k.prediction = null;
    const pin = checking && k.prediction;
    if (!k.prediction) k.ifPreview = null;
    const expected = checking ? k.ifPreview ?? k.whatIf : null;
    const predictions = [];
    const fitIds = [];
    let jointFits = 0, unresolved = 0, blocked = 0;
    let further = false;
    let kept = 0, outside = 0, limits = 0, missing = 0, complete = 0;
    for (const pair of k.matches) {
      const [v,w] = pair, cell = grid.rows[m.rows.indexOf(w)+1].cells[m.cols.indexOf(v)+1];
      const target = targetOf(pair,move);
      const run = target && this._lensRun(target);
      const choices = { now:target, held:comparing ? targetOf(pair,held) : null };
      k.lensChoices.set(String(pair), choices);
      if (!held) {
        const path = [this._cellRun(...pair)];
        for (let d = 1; d <= distance; d++) {
          const to = targetOf(pair, move, d, true);
          path.push(to && this._lensRun(to));
        }
        further ||= !!targetOf(pair, move, distance + 1) ||
          (!strip && allowed && sameReading(valueAt(pair,distance+1), edgeValue));
        choices.sequence = path.map((r,d) => !r ? (inBounds(valueAt(pair,d)) ? 'Outside' : 'Limit') : !reached(r) ?
          (r.last < (k.byPath ? lens.trial.length-1 : Math.max(lens.step,k.lensB ?? 0)) ? 'Ended' : 'Missing') :
          two ? [lens.step,k.lensB].map(t => fmtStat(this._reading(r)[t])).join('/') :
          k.byPath ? 'Trace ' + mark(r) : fmtStat(this._reading(r)[lens.step])).join(' → ');
        if (path.every(reached)) {
          let group = groups.find(g => path.every((r,i) => same(g.path[i],r)));
          if (!group) groups.push(group = {path, ids:[]});
          group.ids.push(String(pair));
          choices.group = group.ids;
        }
      }
      const value = this._reading(run)?.[lens.step];
      let text, desc, kind;
      if (!this._lensReached(run)) {
        const limit = !held && !run && !inBounds(valueAt(pair,distance));
        if (run) missing++; else if (limit) limits++; else outside++;
        kind = 'outside';
        text = run ? 'n/a' : '↗';
        desc = run ? 'Step not reached' : limit ? 'Beyond control limit' : 'Outside measured map';
      } else if (!held && !choices.group) {
        missing++;
        kind = 'outside';
        text = 'n/a';
        desc = 'Incomplete history';
      } else {
        const unchanged = same(this._cellRun(v,w),run);
        if (unchanged) kept++;
        if (!destinations.some(r => same(r,run))) destinations.push(run);
        kind = unchanged ? 'same' : 'changed';
        text = (unchanged ? '=' : '≠') + (two ? mark(run) : fmtStat(value));
        desc = target.join(' × ') + ': ' + describe(run) +
          (unchanged ? ', still matches' : k.byPath ? ', different trace' : ', different value');
      }
      if (comparing) {
        const prior = choices.held, first = prior && this._cellRun(...prior);
        const both = this._lensReached(first) && this._lensReached(run);
        text = mark(first) + '│' + mark(run);
        desc = label(held) + ' vs ' + label(move) + ': ' + text + (both && two ? ' · ' + describe(first) + ' vs ' + describe(run) : '');
        kind = !both ? 'outside' : same(first,run) ? 'same' : 'changed';
        if (both) {
          complete++;
          if (!firstGroups.some(x => same(x,first))) firstGroups.push(first);
          if (!secondGroups.some(x => same(x,run))) secondGroups.push(run);
          if (!signatures.some(([x,y]) => same(x,first) && same(y,run))) signatures.push([first,run]);
        }
      }
      if (choices.sequence) desc += ' · ' + choices.sequence;
      const pinned = pin && pin.ids.includes(String(pair));
      if (pinned) {
        if (choices.group) predictions.push(value);
        cell.classList.add('if-pinned');
        desc += ', fits pinned ' + pin.label + ' → ' + pin.value;
      }
      if (expected != null) {
        const fit = choices.group && sameReading(value,expected);
        if (fit) fitIds.push(String(pair));
        if (pinned && fit) jointFits++;
        if (pinned && !choices.group) {
          if (!run && !inBounds(valueAt(pair,distance))) blocked++;
          else unresolved++;
        }
        cell.dataset.fit = !choices.group ? 'unknown' : fit ? 'yes' : 'no';
        desc += !choices.group ? ', unknown' : (fit ? ', fits ' : ', differs from ') + expected;
      }
      cell.dataset.response = kind;
      cell.title = pair.join(' × ') + ' → ' + desc;
      cell.setAttribute('aria-label', cell.getAttribute('aria-label') + '. ' + cell.title);
      this._write(cell,text);
    }
    if (comparing) {
      const count = (n, unit) => n + ' ' + unit + (n === 1 ? '' : 's');
      const result = n => count(n, k.byPath ? 'trace' : two ? 'reading pair' : 'value');
      const coverage = complete + ' of ' + k.matches.length + (k.matches.length === 1 ? ' match' : ' matches') + ' compared';
      this._write(summary, 'Held: ' + label(held) + ' → ' + result(firstGroups.length) +
        ' · Now: ' + label(move) + ' → ' + result(secondGroups.length) +
        ' · ' + coverage + ' · ' + count(signatures.length,'distinct pair') +
        (complete < k.matches.length ? ' · ↗ outside, n/a not reached' : ''));
      return;
    }
    extend.hidden = !k.edgePairs.length;
    this._write(extend, 'Measure ' + k.edgePairs.length);
    document.getElementById('lens-further').disabled = !further || !!waiting;
    if (waiting) return this._write(summary, m.edge?.failed ? 'Measurement failed · Back to retry' :
      'Measuring ' + strip.pairs.length + ' outside map…');
    if (strip && !subset && ticks.length < 6) {
      const edge = m.edge, axis = axisIndex ? 'rows' : 'cols';
      const pairs = (axisIndex ? m.cols : m.rows).map(v => axisIndex ? [v,edgeValue] : [edgeValue,v])
        .filter(pair => !edge.runs.has(String(pair)) && !this._cellRun(...pair));
      edge.owner = k.family;
      edge.growth = { axis, value:edgeValue, pairs };
      grow.hidden = false;
      grow.disabled = !!edge.pending;
      const action = axisIndex ? 'Add row ' : 'Add column ';
      this._write(grow, edge.pending ? 'Measuring…' : (edge.retry ? 'Retry · ' : '') + action + fmtStat(edgeValue) +
        ' to Map · ' + (pairs.length ? pairs.length + ' new run' + (pairs.length === 1 ? '' : 's') : 'reuse readings'));
    }
    if (!held) this._lensOutlook(panel,pin,moves,label,targetOf,inBounds,same,reached);
    const measured = k.matches.length - outside - limits - missing;
    if (checking) {
      check.hidden = false;
      const input = document.getElementById('lens-if-value');
      if (expected != null ? input.valueAsNumber !== expected : input.value !== '')
        input.value = expected ?? '';
      this._write(document.getElementById('lens-if-step'), 'step ' + lens.step);
      const fits = fitIds.length;
      const complete = measured === k.matches.length;
      if (complete && expected != null && fits)
        k.pinCandidate = {scope, move, distance, label:label(move,distance), value:expected, ids:fitIds};
      const toggle = document.getElementById('lens-if-pin');
      toggle.disabled = !pin && !k.pinCandidate;
      toggle.setAttribute('aria-pressed',String(!!pin));
      toggle.title = pin ? 'Remove pinned check' : !complete ? 'Measure every starting pair before pinning' :
        'Pin a value with at least one matching starting pair';
      this._write(toggle,pin ? 'Unpin' : 'Pin');
      document.getElementById('lens-if-joint').hidden = !pin;
      if (pin) {
        this._write(document.getElementById('lens-if-pinned'),'Pinned: ' + pin.label + ' → ' + pin.value + ' · ' +
          pin.ids.length + (pin.ids.length === 1 ? ' fits' : ' fit'));
        let joint;
        if (pin.move === move && pin.distance === distance) joint = 'Try another nudge';
        else if (expected == null) joint = 'Enter a value';
        else if (!jointFits && !unresolved && !blocked) joint = 'None fit both';
        else {
          joint = jointFits + (jointFits === 1 ? ' fits both' : ' fit both');
          if (unresolved) joint += ' · ' + unresolved + ' unknown';
          if (blocked) joint += ' · ' + blocked + ' beyond limit';
        }
        this._write(document.getElementById('lens-if-both'),joint);
        if (pin.move !== move || pin.distance !== distance) this._predictedReadings(predictions);
      }
      let answer;
      if (input.validity.badInput) answer = 'Enter a number';
      else if (expected == null) {
        // A rounded chart label need not pass the numeric comparison.
        answer = complete && destinations.length === 1 ? 'All predict ' + this._reading(destinations[0])[lens.step] :
          'Check a value without changing the trial';
      } else if (complete && fits === measured) answer = 'All ' + fits + ' fit';
      else {
        answer = (complete && !fits ? 'None fit' : fits + (fits === 1 ? ' fits' : ' fit')) +
          ' · ' + (measured-fits) + (measured-fits === 1 ? ' differs' : ' differ');
        if (outside + missing) answer += ' · ' + (outside + missing) + ' unknown';
        if (limits) answer += ' · ' + limits + ' beyond limit';
      }
      this._write(document.getElementById('lens-if-result'), answer);
    }
    this._write(summary, (held ? 'Held ' : 'After ') + label(move,distance) + ' · ' + measured + '/' + k.matches.length + ' measured · ' +
      destinations.length + (k.byPath ? ' trace' : two ? ' reading pair' : ' value') + (destinations.length === 1 ? '' : 's') + ' · ' + kept + (distance > 1 ? ' match origin' : ' unchanged') +
      (subset ? ' · group ' + subset.length + '/' + origins : '') +
      (distance > 1 ? ' · ' + groups.length + (groups.length === 1 ? ' history' : ' histories') : '') +
      (strip ? ' · +' + strip.pairs.length + ' measured beyond map' : '') +
      (limits ? ' · ' + limits + ' beyond control limit' : '') +
      (outside ? ' · ↗ ' + outside + ' outside map' : '') + (missing ? ' · n/a ' + missing + ' incomplete' : ''));
  }

  // The source remains selected. Only Try copies the inspected destination into the experiment.
  _lensMove() {
    const k = this._knob;
    if (!k?.lensSide || !k.inspect || !this._activeLens()) return null;
    const choices = k.lensChoices?.get(String(k.inspect)), both = k.lensSide === 'both';
    const to = choices?.[both ? 'now' : k.lensSide], source = both ? choices?.held : k.inspect;
    if (!to || !source || !k.map) return null;
    const from = this._cellRun(...source), run = this._lensRun(to);
    return this._lensReached(from) && this._lensReached(run) ? { from, run, source, to, both } : null;
  }

  _lensPlayer(done, total) {
    const k = this._knob, bar = document.getElementById('lens-play'), grid = document.getElementById('knob-grid');
    const choices = k.lensChoices?.get(String(k.inspect));
    const sequence = document.getElementById('lens-sequence');
    sequence.hidden = document.getElementById('lens-family').hidden;
    this._write(sequence, choices?.sequence || 'Pick a match to see its history');
    const follow = document.getElementById('lens-follow-group');
    const count = choices?.group?.length;
    for (const cell of grid.querySelectorAll('.lens-peer')) cell.classList.remove('lens-peer');
    if (count && count < k.matches.length) {
      for (const [v,w] of k.matches) {
        if (!choices.group.includes(String([v,w]))) continue;
        grid.rows[k.map.rows.indexOf(w)+1].cells[k.map.cols.indexOf(v)+1].classList.add('lens-peer');
      }
    }
    follow.disabled = (k.family?.strip && !k.map.edge?.runs) || !count || count === k.matches.length;
    this._write(follow, count ? 'Follow ' + count : 'Follow');
    bar.hidden = !k.lensShift || done < total || !k.matches.length;
    if (done === total && (!k.family?.strip || k.map.edge?.runs) && !this._lensMove()) k.lensSide = '';
    for (const td of grid.querySelectorAll('.lens-destination,.lens-source')) td.classList.remove('lens-destination','lens-source');
    if (bar.hidden) return;
    const arrows = {left:'←',right:'→',up:'↑',down:'↓'};
    for (const b of bar.children) {
      const side = b.dataset.side, move = side === 'held' ? k.lensHold : k.lensShift;
      if (side === 'both') {
        b.hidden = !k.lensHold || k.lensHold === k.lensShift;
        const missing = [];
        if (!choices) missing.push('Pick a matching cell');
        else for (const id of ['held','now']) {
          const pair = choices[id], name = id === 'held' ? 'Held' : 'Current';
          if (!pair) missing.push(name + ' nudge is outside the measured map');
          else if (!this._lensReached(this._cellRun(...pair)))
            missing.push(name + ' nudge did not reach step ' + Math.max(k.lens.step,k.lensB ?? 0));
        }
        b.disabled = missing.length > 0;
        b.title = b.disabled ? 'Cannot compare: ' + missing.join('; ') : 'Compare held nudge against current nudge';
        b.setAttribute('aria-label',b.title);
        b.setAttribute('aria-pressed',String(k.lensSide === side));
        continue;
      }
      b.hidden = side === 'held' && (!move || move === k.lensShift);
      const pair = side ? choices?.[side] : k.inspect;
      const run = pair && this._lensRun(pair);
      const value = this._lensReached(run) ? this._reading(run)[k.lens.step] : null;
      b.disabled = !choices || !Number.isFinite(value);
      b.setAttribute('aria-pressed',String(side === (k.lensSide || '')));
      const label = !choices ? (side ? arrows[move] || '' : 'Pick match') :
        (side ? arrows[move] + ' ' : '') + (!pair ? 'Outside' : !Number.isFinite(value) ? 'No step' : pair.map(fmtStat).join(' × '));
      this._write(b,label);
      b.title = !choices ? 'Pick a matching cell' : (side ? 'Preview ' : 'Original ') + label + (Number.isFinite(value) ? ' · ' + fmtStat(value) + ' at ' + k.lens.step : '');
      b.setAttribute('aria-label',b.title);
    }
    const preview = this._lensMove();
    if (preview) {
      if (preview.both) {
        const [u,v] = preview.source;
        grid.rows[k.map.rows.indexOf(v)+1]?.cells[k.map.cols.indexOf(u)+1]?.classList.add('lens-source');
      }
      const [x,y] = preview.to;
      if (k.map.rows.includes(y) && k.map.cols.includes(x))
        grid.rows[k.map.rows.indexOf(y)+1]?.cells[k.map.cols.indexOf(x)+1]?.classList.add('lens-destination');
    }
  }

  _lensCount(done, total) {
    const k = this._knob, $ = id => document.getElementById(id), n = k.matches.length;
    const i = k.matches.findIndex(c => String(c) === String(k.inspect));
    // A map ending before the observation has not tested it. Count only
    // eligible readings, including numeric zero, not every simulated pair.
    const two = k.lensB != null;
    const measured = k.byPath ? k.measuredPaths : two ? k.measuredBoth : k.measuredSteps;
    if (two) {
      const label = (id, step, count, tested) => {
        const value = fmtStat(k.lens.trial[step]), el = $('lens-' + id.toLowerCase());
        this._write(el, id + ' ' + step + ' → ' + value + ' · ' + (tested ? count : '—'));
        el.title = 'Step ' + step + ', value ' + value + ' · ' + count + ' matches in ' + tested + ' measured pairs';
      };
      label('A',k.lens.step,k.ties,k.measuredSteps);
      label('B',k.lensB,k.tiesB,k.measuredB);
    }
    this._write($('lens-two'), two ? 'Both · ' + (measured ? n : '—') : 'Two steps');
    const end = k.lens.trial.length - 1, short = k.steps < (k.byPath ? end : Math.max(k.lens.step,k.lensB ?? 0));
    const restore = done === total && !measured && short;
    this._write($('lens-step'), 'Step ' + k.lens.step + ' · ' + (k.measuredSteps ? k.ties : '—'));
    this._write($('lens-path'), 'Whole run · ' + (k.measuredPaths ? k.paths : '—'));
    const text = done < total ? 'Testing ' + done + '/' + total : short ? 'Ends at ' + k.steps :
      !measured ? (k.byPath ? 'Lengths differ' : 'Not measured') : !n ? 'No match in ' + measured :
      (i < 0 ? n + ' of ' + measured + ' pairs' : 'Match ' + (i + 1) + ' of ' + n);
    this._write($('lens-count'), text);
    const extend = $('lens-restore-steps');
    extend.hidden = !restore;
    if (restore) {
      this._write(extend, 'Run to ' + end);
      extend.title = 'Run the preview to step ' + end + ' to test the kept reading';
    }
    for (const id of ['lens-next','lens-prev']) $(id).hidden = restore;
    this._lensPlayer(done,total);
    const preview = this._lensMove(), pair = preview?.to || k.inspect, button = $('lens-try');
    button.hidden = !!preview?.both;
    button.disabled = !!preview?.both || (two && (i < 0 || done < total)) || !pair || !this._lensRun(pair) || (pair[0] === k.value && pair[1] === k.two.value);
    this._write(button, two && i < 0 ? 'Pick match' : !pair ? 'Pick a cell' : (button.disabled ? 'Staged ' : k.lensShift && !preview ? 'Try original ' : 'Try ') + pair.map(fmtStat).join(' × '));
    button.title = pair ? this._axes().map((name,i) => name + ' ' + fmtStat(pair[i])).join(', ') : 'Select a cell or use the match arrows';
    button.setAttribute('aria-label', button.textContent + ': ' + button.title);
    for (const id of ['lens-next','lens-prev']) $(id).disabled = !n || done < total;
  }

  // One comparison drives both lines, the difference strip, cursor and first split.
  // A moved pair is compared to its source, not the kept reading.
  _lensChart() {
    const k = this._knob, r = this._activeLens(), $ = id => document.getElementById(id);
    if (!r || !k.two) return;
    const pair = k.cell || k.inspect || [k.value,k.two.value];
    const preview = this._lensMove();
    const probe = preview?.both && k.lensProbe, watch = probe || k.watch;
    const follow = $('lens-follow'), home = $('lens-home');
    const name = id => this._readingName(id) || 'Node';
    $('knob-lens').classList.toggle('comparing', !!preview?.both);
    if (preview?.both && $('lens-mode').dataset.watched !== name(k.watch)) $('lens-mode').dataset.watched = name(k.watch);
    follow.hidden = !probe;
    if (probe) {
      this._write(follow.firstElementChild,'Trace · ' + name(probe));
      follow.firstElementChild.title = name(probe);
      this._write(home,'↩ ' + name(k.watch));
      home.title = 'Return to ' + name(k.watch) + ' at the same step';
      home.setAttribute('aria-label',home.title);
    }
    const a = preview ? this._reading(preview.from,watch) : r.trial, b = this._reading(preview?.run || this._cellRun(...pair),watch), chart = $('lens-chart');
    const last = Math.max(a.length, b?.length || 0) - 1, t = Math.min(k.lensCursor ?? (preview ? k.at : null) ?? r.step, last);
    const val = v => Number.isFinite(v) ? fmtStat(v) : 'n/a';
    const delta = a.map((v,i) => Number.isFinite(v) && Number.isFinite(b?.[i]) ? (sameReading(b[i],v) ? 0 : b[i]-v) : null);
    const peak = delta.reduce((p,d) => Math.max(p, Math.abs(d)), 0) || 1;
    const diff = delta[t], split = b ? a.findIndex((v,i) => i < b.length && !readsSame(v,b[i])) : -1;
    const first = split >= 0 ? split : null;
    this._write($('lens-ref'), (preview?.both ? 'Held ' : preview ? 'Original ' : 'Kept ') + val(a[t]));
    this._write($('lens-pair'), (preview?.both ? 'Now ' : preview ? 'Nudge ' : k.cell || k.inspect ? 'Pair ' : 'Staged ') + val(b?.[t]));
    this._write($('lens-diff'), 'Δ ' + (diff > 0 ? '+' : '') + val(diff));
    const unequal = b && a.length !== b.length;
    const status = !b ? 'Measuring' : (first !== null ? 'First Δ ' + first : unequal ? 'Shared steps match' : 'Same trace')
      + (unequal ? ' · End steps ' + (a.length-1) + ' / ' + (b.length-1) : '');
    this._write($('lens-split'), 'Step ' + t + ' · ' + status + ' · End ' + val(a.at(-1)) + ' / ' + val(b?.at(-1)));
    const loop = $('lens-loop');
    loop.hidden = !preview?.both;
    loop.disabled = !preview || Math.min(preview.from.last, preview.run.last) < 1;
    const bounds = !preview?.both ? null : k.loopStart != null ? [Math.min(k.loopStart,t), Math.max(k.loopStart,t)] : k.lensLoop;
    loop.setAttribute('aria-pressed',String(!!k.lensLoop));
    this._write(loop, bounds ? 'Loop ' + bounds.join('–') : 'Loop');
    loop.title = bounds ? 'Clear loop · Space on chart pauses or resumes' : 'Loop around this step · Shift + drag or Shift + arrows to set a range';
    chart.title = preview?.both ? 'Drag to hold · Shift + drag to loop · Space to pause or resume' : preview ? 'Drag or use arrows to hold a step. Escape cancels a drag.' : 'Inspect readings at each step';
    chart.setAttribute('aria-valuemax', String(last));
    chart.setAttribute('aria-valuenow', String(t));
    const comparison = preview?.both ? 'Held and current nudges' : preview ? 'Original and nudged readings' : 'Kept and inspected readings';
    chart.setAttribute('aria-label', comparison + ' · ' + name(watch));
    chart.setAttribute('aria-valuetext', 'Step ' + t + ', ' + $('lens-ref').textContent + ', ' + $('lens-pair').textContent +
      ', difference ' + (Number.isFinite(diff) ? val(diff) : 'not measured') + ', ' + status);
    const values = probe ? [...a,...b].filter(Number.isFinite) : [];
    const {lo,hi} = values.length ? {lo:Math.min(...values),hi:Math.max(...values)} : k.view || {lo:0,hi:1};
    const x = i => 8 + 294*i/(last||1), y = v => 72 - 64*(v-lo)/(hi-lo||1);
    const line = values => values.map((v,i) => Number.isFinite(v) ? ((i && Number.isFinite(values[i-1]) ? 'L' : 'M') + x(i) + ',' + y(v)) : '').join('');
    const dot = (v,color) => Number.isFinite(v) ? '<circle cx="'+x(t)+'" cy="'+y(v)+'" r="3" fill="'+color+'"/>' : '';
    const bars = delta.map((d,i) => d ? '<path stroke="'+(d>0?'var(--more)':'var(--less)')+'" d="M'+x(i)+' 94v'+(-17*d/peak)+'"/>' : '').join('');
    const held = k.at ?? r.step;
    const marker = preview && held !== t && held <= last ?
      '<path stroke="currentColor" stroke-dasharray="2 3" opacity=".6" d="M'+x(held)+' 4V110"/>' : '';
    const band = bounds ? '<rect class="lens-loop-band" x="'+x(bounds[0])+'" width="'+(x(bounds[1])-x(bounds[0]))+'" height="114" fill="var(--accent)" opacity=".16"/>' : '';
    const marks = k.lensB == null || preview ? '' : [r.step,k.lensB].map((step,i) =>
      '<path stroke="var(--' + (i ? 'more' : 'kept') + ')" stroke-width="1.5" d="M' + x(step) + ' 4V110"/>' +
      '<text x="' + x(step) + '" y="' + (i ? 27 : 14) + '" text-anchor="middle" fill="var(--text-bright)" stroke="var(--canvas)" stroke-width="3" paint-order="stroke">' + (i ? 'B' : 'A') + '</text>').join('');
    chart.innerHTML = '<svg aria-hidden="true" viewBox="0 0 310 114">' + band + marker +
      '<path stroke="var(--border)" d="M8 94H302"/><g stroke-width="'+Math.max(.6,222/(last||1))+'">'+bars+'</g>' +
      (first == null ? '' : '<path stroke="var(--less)" stroke-dasharray="2 2" d="M'+x(first)+' 4V110"/>') +
      '<path stroke="var(--more)" stroke-width="2" fill="none" d="'+line(b||[])+'"/>' +
      '<path class="lens-trace" d="'+line(a)+'"/><path stroke="currentColor" opacity=".5" d="M'+x(t)+' 4V110"/>' +
      dot(a[t],'var(--kept)') + dot(b?.[t],'var(--more)') + marks + '</svg>';
  }
}
App._mixin(AppLens);
