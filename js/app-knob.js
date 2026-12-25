// Turn one knob: try another rate, chance or starting amount on the canvas and see what
// it does to a node you keep an eye on. Everything runs on copies (traceRun in engine.js),
// so the model only changes on Apply, as one undo step. The other way around: the whole range
// is played too, and pointing at a spot on the chart finds the values that lead there.

class AppKnob {
  // Open on a wire or node, or move the open knob to it. The watched node stays put.
  _openKnob(id, following = false) {
    if (!knobsOf(this.diagram, id).length) return;
    const $ = i => document.getElementById(i);
    if (!this._knob) {
      if (!this._knobBound) this._bindKnob();
      this._knob = { id: null, key: null, before: null, job: 0 };
      $('knob').classList.remove('hidden');
    }
    const k = this._knob;
    if (k.id !== id) { k.id = id; k.key = null; k.value = null; }
    this._refreshKnob();
    if (!k.watch) this._watchFrom(id);
    // Phone: the sheet with this item's settings would cover it.
    if (!this._activeFeature) document.body.classList.remove('props-open');
    this._syncPropsInert();
    if (!following) $('knob-range').focus();   // picking on the canvas keeps the keyboard there
  }

  // The way in from the settings of a wire or node, right under its name.
  _knobButton(panel, id) {
    if (!knobsOf(this.diagram, id).length) return;
    const b = Object.assign(document.createElement('button'), { className: 'btn', id: 'try-change' });
    b.append(this._faIcon('sliders'), ' Try a change');
    b.onclick = () => this._openKnob(id);
    const first = panel.querySelector('.props-sec');
    if (first) first.before(b); else panel.append(b);
  }

  _closeKnob() {
    if (!this._knob) return;
    this._knobWatch = this._knob.watch;
    this._knob = null;
    const box = document.getElementById('knob'), had = box.contains(document.activeElement);
    box.classList.add('hidden');
    this._renderProps();
    if (had) document.getElementById('canvas').focus();
  }

  _bindKnob() {
    this._knobBound = true;
    const $ = i => document.getElementById(i), turn = v => { this._knob.value = v; this._showKnob(); this._playKnob(); };
    // Closing takes focus from a field being typed in, which commits it to no knob at all.
    const open = f => () => { if (this._knob) f(); };
    $('knob-key').onchange = () => { this._knob.key = $('knob-key').value; this._knob.value = null; this._refreshKnob(); };
    $('knob-range').oninput = () => turn($('knob-range').valueAsNumber);
    $('knob-range').ondblclick = $('knob-start').onclick = () => turn(this._knob.start);
    $('knob-value').onchange = open(() => {
      const { key, start } = this._knob, v = $('knob-value').valueAsNumber;
      turn(!isFinite(v) ? start : key === 'chance' ? Math.max(0, Math.min(100, v)) : key === 'start' ? Math.max(0, Math.round(v)) : Math.max(0, v));
      $('knob-value').value = String(this._knob.value);
    });
    $('knob-watch').onchange = () => { this._knob.watch = $('knob-watch').value; this._drawKnob(); };
    $('knob-steps').onchange = open(() => { this._mcNum('knob-steps', 1, 1000, 50); this._knob.before = null; this._playKnob(); });
    $('knob-all').onclick = () => { $('knob-all').setAttribute('aria-pressed', String($('knob-all').getAttribute('aria-pressed') !== 'true')); this._playKnob(); };
    $('knob-apply').onclick = () => this._applyKnob();
    $('knob-run').onclick = () => this._applyToRun();
    $('knob-rerun').onclick = () => this._rerun();
    $('knob-close').onclick = () => this._closeKnob();
    // Pointing shows, letting go inside the chart (or Enter) turns the knob to it. Leaving puts it back.
    const chart = $('knob-chart'), take = () => { const v = this._knob?.hit?.values[0]; this._pointKnob(null); if (v !== undefined) turn(v); };
    let down = false;
    chart.onpointermove = e => this._pointKnob(this._knobSpot(e));
    chart.onpointerdown = e => { down = e.button === 0; this._pointKnob(this._knobSpot(e)); };
    chart.onpointerup = e => { if (down && e.button === 0) take(); down = false; };
    chart.onpointerleave = chart.onpointercancel = chart.onblur = () => { down = false; this._pointKnob(null); };
    chart.onkeydown = e => {
      // Keys stay here: the canvas would move or delete what is selected, with Ctrl or Alt held
      // too. Undo and the other shortcuts go through.
      const k = this._knob, go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] }[e.key], held = e.ctrlKey || e.metaKey || e.altKey;
      if (e.key === 'Escape' || e.key === 'Tab' || (held && !go && e.key !== 'Delete' && e.key !== 'Backspace')) return;
      e.stopPropagation();
      if (held) return;
      if (!go && e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (!go) take(); else if (k?.after) this._pointKnob(this._knobStep(...go));
    };
    $('knob').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this._closeKnob(); } });
    // The mouse can point while the keyboard is on the canvas, so the first Escape is caught anywhere.
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this._knob?.point) { e.stopPropagation(); this._pointKnob(null); } }, true);
  }

  // What to watch at first: what was watched last time, else where the change arrives.
  _watchFrom(id) {
    const k = this._knob, c = this.diagram.connections.get(id), can = [...document.getElementById('knob-watch').options].map(o => o.value);
    k.watch = [this._knobWatch, c?.targetId, c?.sourceId, id].find(x => can.includes(x)) || can[0];
    this._refreshKnob();
  }

  // The model as it is now: called on opening and after every edit, undo or load.
  _refreshKnob() {
    const k = this._knob;
    if (!k) return;
    const d = this.diagram, $ = i => document.getElementById(i), knobs = knobsOf(d, k.id);
    if (!knobs.length) { this._closeKnob(); return; }
    const knob = knobs.find(x => x.key === k.key) || knobs[0], name = n => n?.label || n?.type || '?';
    // Not turned: it follows an edit made elsewhere. Turned: it keeps what is being tried.
    // Another setting (its old one is gone, or another was picked): start from its own value.
    if (k.value == null || k.value === k.start || knob.key !== k.key) k.value = knob.value;
    k.key = knob.key; k.start = knob.value; k.max = knob.max;
    const c = d.connections.get(k.id);
    $('knob-name').textContent = c ? `${name(d.nodes.get(c.sourceId))} → ${name(d.nodes.get(c.targetId))}` : name(d.nodes.get(k.id));
    $('knob-key').replaceChildren(...knobs.map(x => new Option(x.label, x.key, false, x === knob)));
    $('knob-watch').replaceChildren(...[...d.nodes.values()].filter(n => n.type !== NodeType.SOURCE || n.limited).map(n => new Option(name(n), n.id, false, n.id === k.watch)));
    if (k.watch && ![...$('knob-watch').options].some(o => o.value === k.watch)) k.watch = $('knob-watch').value;
    const base = structuredClone(d.toJSON());
    base.seed ||= 'try';
    const key = modelKey(base) + base.seed;
    if (key !== k.modelKey) { k.base = base; k.modelKey = key; k.before = null; }
    this._showKnob();
    this._playKnob();
  }

  _showKnob() {
    const k = this._knob, $ = i => document.getElementById(i), range = $('knob-range'), whole = k.key === 'start' || (Number.isInteger(k.start) && Number.isInteger(k.max));
    const max = Math.max(k.max, k.value);
    range.max = String(max);
    range.step = String(whole ? 1 : Number((max / 100).toPrecision(1)));
    range.value = String(k.value);
    if (document.activeElement !== $('knob-value')) $('knob-value').value = String(k.value);
    $('knob-start').textContent = fmtStat(k.start);
    $('knob-start').title = `Back to ${fmtStat(k.start)}`;
    $('knob-start').setAttribute('aria-label', $('knob-start').title);
    $('knob-apply').disabled = k.value === k.start;
    this._showMoves();
  }

  // The changes made in the run on screen, and whether this value would be another.
  _showMoves() {
    const k = this._knob;
    if (!k) return;
    const $ = i => document.getElementById(i), { moves, step } = this.engine, d = this.diagram, name = id => d.nodes.get(id)?.label || d.nodes.get(id)?.type || '?';
    const last = moves.findLast(m => m.id === k.id && m.key === k.key);
    $('knob-run').disabled = !step || k.key === 'start' || k.value === (last ? last.value : k.start);
    // With nodes to click the list has its place from the start: growing at the first click, the
    // panel would cover the node under the pointer.
    const live = [...d.nodes.values()].some(n => n.activation === ActivationMode.INTERACTIVE);
    $('knob-moves').classList.toggle('hidden', !moves.length && !live);
    $('knob-moves').classList.toggle('can-click', live);
    $('knob-rerun').disabled = !moves.length;
    if (k.moves === moves && k.moved === moves.length && k.acts === this.engine.acts) return;
    if (k.moves) k.same = '';
    k.moves = moves; k.moved = moves.length; k.acts = this.engine.acts;
    // The chart is easily taken for the run on screen once that run was changed.
    $('knob-what').textContent = `Model from step 0${moves.length ? ', not this run' : ''}`;
    $('knob-same').textContent = k.same || '';
    // The newest hundred: every click draws the list again.
    const shown = moves.slice(-100), more = moves.length - shown.length;
    $('knob-log').replaceChildren(...(more ? [Object.assign(document.createElement('li'), { textContent: `${more} earlier` })] : []), ...shown.map(m => {
      const c = d.connections.get(m.id), li = document.createElement('li'), text = document.createElement('span'), at = document.createElement('b'), b = document.createElement('button');
      const wire = !m.key ? (d.nodes.has(m.id) ? name(m.id) : 'Deleted node') : c ? `${name(c.sourceId)} → ${name(c.targetId)}` : 'Deleted wire', turned = m.clicks ? `Clicked${m.clicks > 1 ? ` ${m.clicks}×` : ''}` : m.by ? `Amount ${m.by > 0 ? '+' : '-'}${m.times}` : !m.key ? `Amount ${fmtStat(m.from)} → ${fmtStat(m.to)}` : `${{ rate: 'Rate', chance: 'Chance', weight: 'Weight' }[m.key]} ${fmtStat(m.from)} → ${fmtStat(m.value)}`;
      at.textContent = `Step ${m.step}`;
      text.textContent = text.title = wire;
      b.className = 'btn'; b.title = 'Rerun without this';
      b.setAttribute('aria-label', `Rerun without step ${m.step}, ${wire}, ${turned}`);
      b.append(this._faIcon('xmark'));
      b.onclick = () => this._rerun(m);
      li.append(at, text, turned, b);
      return li;
    }));
    $('knob-log').scrollTop = $('knob-log').scrollHeight;   // the newest is last
  }

  // Use the value from the next step on, in the run on screen. The model stays as it is.
  _applyToRun() {
    const k = this._knob;
    this._exitScrub();
    const move = this.engine.move(k.id, k.key, k.value);
    if (move) { this._runChanged = true; this._undoneRun = null; }
    this._updateUndoButtons();
    this._showMoves();
    this._renderProps();
    if (move) this._toast(`${document.getElementById('knob-name').textContent}: ${document.getElementById('knob-key').selectedOptions[0].text} ${fmtStat(k.value)} from step ${move.step}`);
    document.getElementById('knob-range').focus();
  }

  // Play the run again from its log and compare it with the one on screen. Without one change:
  // the run on screen is kept as a branch and the new one takes its place. That is only fair when
  // the log explains the run, so a run that something else changed is left alone.
  async _rerun(without = null) {
    const k = this._knob, e = this.engine;
    e.stop(); this._syncRunButton(); this._exitScrub();
    const say = t => { k.same = t; document.getElementById('knob-same').textContent = t; };
    if (without && without.step > e.step) { e.moves = e.moves.filter(m => m !== without); this._showMoves(); this._updateUndoButtons(); this._renderProps(); document.getElementById('knob-range').focus(); return; }
    const log = e.runLog(), base = this.diagram.toJSON(), key = modelKey(base), rng = e._rng, moves = e.moves, acts = e.acts, state = this._lastState, job = k.rerun = {};
    const over = () => this._knob !== k || k.rerun !== job || e.moves !== moves || moves.length !== log.moves.length || e.acts !== acts || e._rng !== rng || e.step !== log.step || this._lastState !== state;
    // A newer check says its own; one the run or the model has left behind says so.
    const drop = () => { if (this._knob === k && k.rerun === job) say('Not checked, the run moved on'); };
    const play = async log => {
      const run = playLog(base, log);
      for (let t0 = performance.now(); ;) {
        const r = run.next();
        if (r.done) return r.value;
        if (performance.now() - t0 < 10) continue;
        await new Promise(done => setTimeout(done, 0));
        if (over()) return null;
        t0 = performance.now();
      }
    };
    say('Checking');
    const again = await play(log);
    if (!again || modelKey(this.diagram.toJSON()) !== key) return drop();
    const differs = sameRun(e, again);
    if (differs !== null) return say(`${without ? 'Not removed. The rerun differs' : 'Differs'} from step ${differs}`);
    if (!without) return say(`Same run to step ${log.step}`);
    const next = await play({ ...log, moves: log.moves.filter((_, i) => moves[i] !== without) });
    if (!next || sameRun(e, again) !== null) return drop();
    const kept = this._saveBranch();
    e.restoreState(next.captureState());
    this._showRestored(kept);
    say(`Kept the other run as ${kept.name}`);
    document.getElementById('knob-range').focus();
  }

  // Before and after, then the rest of the range, a slice at a time. A newer turn drops the one
  // still playing and keeps the lines already there. The chart keeps the last finished pair until then.
  async _playKnob() {
    const k = this._knob, job = ++k.job, { base, value, start } = k, knob = { id: k.id, key: k.key }, steps = this._mcNum('knob-steps', 1, 1000, 50);
    const all = document.getElementById('knob-all').getAttribute('aria-pressed') === 'true', set = [k.modelKey, k.id, k.key, steps, all].join();
    if (set !== k.set) {
      Object.assign(k, { set, lines: new Map(), range: all ? knobValues({ key: k.key, value: start, max: k.max }) : [start], after: null, fan: null });
      this._pointKnob(null);
    }
    // Asked again after every wait: closing or another turn can come between.
    const over = () => this._knob !== k || k.job !== job;
    let t0 = performance.now();
    const play = async v => {
      const run = traceRun(base, v === null ? null : knob, v, steps);
      for (;;) {
        const r = run.next();
        if (r.done) return r.value;
        if (performance.now() - t0 < 10) continue;
        await new Promise(done => setTimeout(done, 0));
        if (over()) return null;
        t0 = performance.now();
      }
    };
    const before = k.before || await play(null);
    if (!before || over()) return;
    k.before = before;
    k.lines.set(start, before);
    const after = k.lines.get(value) || await play(value);
    if (!after || over()) return;
    if (k.range.includes(value)) k.lines.set(value, after);
    k.after = after; k.played = value;
    this._drawKnob();
    // The ends first: they set the scale.
    for (const v of [k.range.at(-1), ...k.range]) {
      if (k.lines.has(v)) continue;
      const line = await play(v);
      if (!line || over()) return;
      k.lines.set(v, line);
      this._drawKnob();
    }
  }

  _drawKnob() {
    const k = this._knob, { before: a, after: b, watch } = k, x = a?.values.get(watch), y = b?.values.get(watch);
    if (!x || !y) return;
    const r = compareRuns(a, b, watch), lines = [...k.lines.values()].map(t => t.values.get(watch)), all = [y, ...lines].flat().filter(isFinite);
    const last = Math.max(b.last, ...[...k.lines.values()].map(t => t.last));
    const label = this.diagram.nodes.get(watch)?.label || this.diagram.nodes.get(watch)?.type, turned = a !== b;
    const said = [`${label} ${fmtStat(r.from)}${turned ? ` → ${fmtStat(r.to)}` : ''} at step ${turned && a.last !== b.last ? `${a.last} → ${b.last}` : a.last}`];
    if (turned) {
      if (r.split === null) said.push('No difference');
      else said.push(`Splits at step ${r.split}`);
      if (r.same !== null) said.push(`Same from step ${r.same}`);
      if (r.dice !== null) said.push(`Dice differ from step ${r.dice}`);
    }
    const W = 320, H = 110, L = 40, R = 8, T = 8, B = 18, lo = all.reduce((m, v) => Math.min(m, v), Infinity), hi = all.reduce((m, v) => Math.max(m, v), -Infinity), span = hi - lo || 1;
    const px = s => (L + s / (last || 1) * (W - L - R)).toFixed(1), py = v => (T + (1 - (v - lo) / span) * (H - T - B)).toFixed(1);
    const line = v => v.map((q, s) => `${s ? 'L' : 'M'}${px(s)},${py(isFinite(q) ? q : hi)}`).join(' '), text = this._esc(said.join('. '));
    const fan = [watch, lo, hi, last, k.lines.size].join();
    if (k.fan?.key !== fan) k.fan = { key: fan, path: lines.map(line).join(' ') };
    Object.assign(k, { said, view: { W, H, L, R, T, B, lo, hi, last, px, py, line } });
    document.getElementById('knob-chart').innerHTML = `<svg class="mc-bands-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${text}">`
      + `<line class="mc-band-axis" x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}"/>`
      + (turned && r.split !== null ? `<line class="knob-split" x1="${px(r.split)}" y1="${T}" x2="${px(r.split)}" y2="${H - B}"/>` : '')
      + `<path class="knob-fan" d="${k.fan.path}"/><path class="knob-before" d="${line(x)}"/><path class="mc-band-median" d="${line(y)}"/>`
      + `<circle cx="${px(a.last)}" cy="${py(r.from)}" r="2.5" fill="var(--text-dim)"/><circle cx="${px(b.last)}" cy="${py(r.to)}" r="3" fill="var(--accent)"/>`
      + `<text class="mc-band-tick" x="${L - 5}" y="${T + 7}" text-anchor="end">${fmtStat(hi)}</text><text class="mc-band-tick" x="${L - 5}" y="${H - B}" text-anchor="end">${fmtStat(lo)}</text>`
      + `<text class="mc-band-tick" x="${L}" y="${H - 4}">step 0</text><text class="mc-band-tick" x="${W - R}" y="${H - 4}" text-anchor="end">${last}</text><g class="knob-point"></g></svg>`;
    this._pointKnob(k.point);
  }

  _sayKnob([head, ...rest]) {
    const box = document.getElementById('knob-said'), el = (tag, t, c = '') => Object.assign(document.createElement(tag), { textContent: t, className: c });
    const parts = [el('b', head), ...rest.flatMap(t => [el('i', ', ', 'sr-only'), el('span', t)])];
    if (box.textContent !== parts.map(p => p.textContent).join('')) box.replaceChildren(...parts);
  }

  // The step and value under the pointer, or null outside the plot.
  _knobSpot(e) {
    const v = this._knob?.view, box = document.querySelector('#knob-chart svg')?.getBoundingClientRect();
    if (!v || !box) return null;
    const x = (e.clientX - box.left) / box.width * v.W, y = (e.clientY - box.top) / box.height * v.H;
    if (x < v.L - 6 || x > v.W || y < 0 || y > v.H - v.B + 6) return null;
    const part = (q, from, to) => Math.max(0, Math.min(1, (q - from) / (to - from)));
    return { step: Math.round(part(x, v.L, v.W - v.R) * v.last), at: v.lo + (1 - part(y, v.T, v.H - v.B)) * (v.hi - v.lo) };
  }

  // The keyboard's way: along the line it is on, or to the next one up or down.
  _knobStep(along, up) {
    const k = this._knob, id = k.watch, v = k.point ? k.hit.values[0] : k.played, lines = this._knobLines(), run = lines.get(v), read = s => run.values.get(id)[s];
    const step = Math.max(0, Math.min(run.last, (k.point?.step ?? run.last) + along)), at = read(step);
    const next = [...lines.values()].filter(t => t.last >= step).map(t => t.values.get(id)[step]).filter(r => (r - at) * up > 0 && !sameReading(r, at)).sort((a, b) => (a - b) * up)[0];
    return { step, at: next ?? at, near: v };
  }

  _knobLines() { const k = this._knob; return new Map(k.lines).set(k.played, k.after); }

  // Light the lines that pass a spot and say which settings they are. Null: back to the change.
  _pointKnob(p) {
    const k = this._knob;
    if (!k) return;
    const chart = document.getElementById('knob-chart'), g = chart.querySelector('.knob-point'), say = document.getElementById('knob-said');
    const lines = p && k.after && this._knobLines(), hit = lines ? settingsAt(lines, k.watch, p.step, p.at, p.near ?? k.start) : null;
    k.point = hit && p; k.hit = hit;
    say.setAttribute('aria-live', hit ? 'off' : 'polite');   // the chart itself says it while pointing
    let said = k.said, played = '';
    if (hit) {
      const { px, py, line, lo, hi } = k.view, unit = 10 ** Math.ceil(Math.log10((hi - lo || 1) / 100));   // no finer than a pixel
      const name = v => k.key === 'chance' ? `Chance ${fmtStat(v)}%` : `${document.getElementById('knob-key').selectedOptions[0].text} ${fmtStat(v)}`;
      const node = this.diagram.nodes.get(k.watch), [v, ...also] = hit.values, count = k.range.filter(x => k.lines.has(x)).length, path = x => line(lines.get(x).values.get(k.watch));
      said = [name(v), `${node.label || node.type} ${fmtStat(hit.reads)} at step ${p.step}`];
      if (Math.abs(py(hit.reads) - py(p.at)) > 8) said = [`No line at ${Number((Math.round(p.at / unit) * unit).toPrecision(12))}`, `Nearest ${said[0]}`, said[1]];
      if (also.length) said.push(`Also ${also.slice(0, 5).map(fmtStat).join(', ')}${also.length > 5 ? ` +${also.length - 5}` : ''}`);
      if (count < k.range.length) played = `Lines ${count}/${k.range.length}`;
      g.innerHTML = also.map(x => `<path class="knob-also" d="${path(x)}"/>`).join('') + `<path class="knob-hit" d="${path(v)}"/><circle cx="${px(p.step)}" cy="${py(hit.reads)}" r="3.5"/>`;
    } else g?.replaceChildren();
    if (said) this._sayKnob(played ? [...said, played] : said);
    chart.setAttribute('aria-valuemax', String(k.view?.last ?? 0));
    chart.setAttribute('aria-valuenow', String(hit ? p.step : k.after?.last ?? 0));
    chart.setAttribute('aria-valuetext', (said || []).join(', '));
  }

  // Keep it: the preview ran from a reset, so the canvas goes back to one too.
  _applyKnob() {
    const k = this._knob, ran = this.engine.step;
    if (k.value === k.start) return;
    turnKnob(this.diagram, k, k.value);
    document.getElementById('btn-reset').click();
    this._renderProps();
    this._commit();
    this._toast(`${document.getElementById('knob-name').textContent}: ${document.getElementById('knob-key').selectedOptions[0].text} is now ${fmtStat(k.value)}${ran ? '. Run back at step 0' : ''}`);
    document.getElementById('knob-range').focus();
  }
}
App._mixin(AppKnob);
