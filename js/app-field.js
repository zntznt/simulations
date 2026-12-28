// What the workspace shows of the two runs, in the order of Fieldwork 08: the samples under the slider, the marks on the
// canvas in three readings, and the watched node with its difference. The runs are the ones of app-knob.js.

const FIELD_MODES = { reach: 'Reach', onset: 'First change', time: 'At step' };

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

  // The two runs that are compared: what is staged against the model, or a sample that is peeked at against what is staged.
  _fieldPair() {
    const k = this._knob, peek = k.sample != null && k.after ? k.lines.get(k.sample) : null;
    return peek ? [k.after, peek] : [k.before, k.after];
  }

  _showField() {
    const k = this._knob, R = this.renderer, $ = i => document.getElementById(i);
    if (!this._wide || this._runShown || !k) { this._overlay?.clear(); $('field-hint').hidden = true; return; }
    this._overlay ||= new FieldOverlay(R);
    this._overlay.tune(k.id);
    const [a, b] = this._fieldPair(), mode = this._fieldMode || 'reach';
    R.svg.classList.toggle('field-pending', !a || !b || (k.sample == null && k.played !== k.value));
    if (!a || !b) return;
    const rows = this._fieldRows(a, b), end = Math.min(a.last, b.last), t = Math.min(this._lookedAt() ?? end, end), at = r => r.delta[t], differ = rows.filter(r => r.first !== null), now = differ.filter(at), was = differ.filter(r => !at(r) && r.first < t), more = now.filter(r => at(r) > 0).length, total = rows.length;
    this._overlay.update(this._marksOn() ? rows : rows.map(r => ({ ...r, first: null, delta: [] })), mode, t, k.watch);
    this._overlay.locate(k.peek ? k.all.get(k.peek)?.id : k.named || k.hand ? k.id : null);
    // The words that go with it.
    const n = mode === 'time' ? now.length : differ.length, what = k.sample != null ? `Peek ${fmtStat(k.sample)} against ${fmtStat(k.value)}` : 'Preview';
    for (const x of $('field-modes').children) x.setAttribute('aria-pressed', String(x.dataset.mode === mode));
    this._write($('field-count'), `${n} / ${total}`);
    this._write($('field-key'), mode === 'time' ? `+${more}, −${now.length - more}, ${was.length} only earlier` : mode === 'onset' ? 'the step it first differs' : 'at some step');
    this._write($('field-status'), k.after === k.before ? 'Nothing is turned' : `${differ.length} of ${total} nodes differ, steps 0 to ${end}`);
    const range = $('field-step');
    range.max = String(end);
    if (range.value !== String(t)) range.value = String(t);
    range.setAttribute('aria-valuetext', `Step ${t}`);
    this._write($('field-tick'), `${t} / ${end}`);
    $('field-hint').hidden = false;
    this._write($('field-hint'), !differ.length ? `${what}. ${k.sample == null && k.after === k.before ? 'Turn a setting to compare' : 'No node differs'}` : mode === 'time' ? `${what}. Step ${t}: ${now.length} differ${was.length ? `, dashed ${was.length} only earlier` : ''}` : mode === 'onset' ? `${what}. The number is the step it first differs` : `${what}. The bars are the steps that differ, from 0 to ${end}`);
    const row = rows.find(r => r.id === k.watch), read = r => r.values.get(k.watch)?.[t];
    this._write($('field-ref'), `${k.sample != null ? 'Staged' : 'Model'} ${fmtStat(read(a))}`);
    this._write($('field-trial'), `${k.sample != null ? 'Peek' : 'Tried'} ${fmtStat(read(b))}`);
    this._write($('field-delta'), `Δ ${row && at(row) > 0 ? '+' : ''}${fmtStat(row ? at(row) : 0)}`);
    $('field-delta').className = row && at(row) > 0 ? 'more' : row && at(row) < 0 ? 'less' : '';
    $('field-first').disabled = !row || row.first === null;
  }

  // The difference at each step under the chart: up for more, down for less.
  _deltaBars(px, y) {
    const k = this._knob, [a, b] = this._fieldPair(), row = this._fieldRows(a, b).find(r => r.id === k.watch), w = Math.max(1, 0.8 * (px(1) - px(0) || 4));
    if (!row?.count) return `<line class="mc-band-axis" x1="${px(0)}" y1="${y}" x2="${px(Math.max(a.last, b.last))}" y2="${y}"/>`;
    const path = sign => row.delta.map((d, t) => (d * sign > 0 ? `M${(px(t) - w / 2).toFixed(1)},${y} h${w.toFixed(1)} v${(-sign * Math.max(2, 18 * Math.min(1, Math.abs(d) / row.peak || 1))).toFixed(1)} h${(-w).toFixed(1)} Z` : '')).join('');
    return `<path class="field-more" d="${path(1)}"/><path class="field-less" d="${path(-1)}"/><line class="mc-band-axis" x1="${px(0)}" y1="${y}" x2="${px(row.delta.length - 1)}" y2="${y}"/>`;
  }

  // ── Samples ──
  // A bar for each value that was played, as high as the share of nodes that differ from the model there. Pointing at
  // one, or going along them with the arrows, compares it with what is staged. A click or Enter turns to it.
  _showSamples() {
    const k = this._knob, box = document.getElementById('field-samples'), row = box.parentNode;
    if (!this._wide || !k) return;
    row.hidden = k.range.length < 2;
    if (box.children.length !== k.range.length) box.replaceChildren(...k.range.map(() => { const b = document.createElement('button'); b.append(document.createElement('span')); return b; }));
    const near = k.range.reduce((m, v) => (Math.abs(v - k.value) < Math.abs(m - k.value) ? v : m), k.range[0]), slim = k.before && k.before.values.size < 2;
    [...box.children].forEach((b, i) => {
      const v = k.range[i], run = k.lines.get(v), rows = run && k.before && this._fieldRows(k.before, run), n = rows ? rows.filter(r => r.first !== null).length : 0;
      b.dataset.value = String(v);
      b.toggleAttribute('data-pending', !run);
      b.firstChild.style.height = `${rows ? 100 * n / Math.max(1, rows.length) : 0}%`;
      b.setAttribute('aria-pressed', String(v === k.value));
      b.classList.toggle('near', v === near);
      b.tabIndex = v === (k.sample ?? near) ? 0 : -1;
      b.setAttribute('aria-label', `${fmtStat(v)}: ${rows ? `${n} of ${rows.length} nodes differ` : 'not played yet'}`);
    });
    const peek = k.sample != null && k.lines.get(k.sample), rows = peek && k.after && this._fieldRows(k.after, peek);
    this._write(document.getElementById('field-min'), fmtStat(k.range[0]));
    this._write(document.getElementById('field-max'), fmtStat(k.range.at(-1)));
    this._write(document.getElementById('field-caption'), rows ? `${fmtStat(k.sample)}: ${rows.filter(r => r.first !== null).length} of ${rows.length} differ from ${fmtStat(k.value)}` : slim ? 'Does the watched node differ' : 'Nodes that differ by value');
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
    if (!this._wide || !k) return;
    if (k.anyOf !== k.all) { k.anyOf = k.all; menu.replaceChildren(...this._sorted([...k.all.values()]).map(x => new Option(`${x.name}, ${x.label}`, this._knobRef(x)))); }
    menu.value = this._knobRef(k);
  }

  // ── Play ──
  _playField(on) {
    const b = document.getElementById('field-play');
    clearInterval(this._fieldTimer);
    this._fieldTimer = null;
    if (on) {
      const k = this._knob, end = Number(document.getElementById('field-step').max);
      if ((this._lookedAt() ?? end) >= end) this._stayAt(0);
      this._fieldTimer = setInterval(() => {
        if (this._knob !== k || this._runShown || !this._wide) return this._playField(false);
        const at = (k.at ?? 0) + 1;
        this._stayAt(at);
        if (at >= Number(document.getElementById('field-step').max)) this._playField(false);
      }, 90);
    }
    b.replaceChildren(this._faIcon(on ? 'pause' : 'play'));
    b.setAttribute('aria-label', on ? 'Pause' : 'Play the comparison');
  }

  _bindField() {
    const $ = i => document.getElementById(i), box = $('field-samples'), value = e => { const b = e.target.closest?.('#field-samples button'); return b ? Number(b.dataset.value) : null; }, turn = v => { const k = this._knob; Object.assign(k, { held: null, sample: null }); this._turnTo(k, v); this._showKnob(); this._playKnob(); };
    for (const b of $('field-modes').children) b.onclick = () => { this._fieldMode = b.dataset.mode; this._showMarks(); };
    $('field-step').oninput = () => { this._playField(false); this._stayAt($('field-step').valueAsNumber); };
    $('field-play').onclick = () => this._playField(!this._fieldTimer);
    $('field-first').onclick = () => { const [a, b] = this._fieldPair(), row = this._fieldRows(a, b).find(r => r.id === this._knob.watch); if (row?.first != null) this._stayAt(row.first); };
    $('field-any').onchange = () => { const { id, key } = this._knob.all.get($('field-any').value); Object.assign(this._knob, { prev: { id: this._knob.id, key: this._knob.key }, id, key, sample: null }); this._refreshKnob(); this._selectKnob(); };
    box.onpointermove = e => this._peekSample(value(e));
    box.onpointerleave = box.onpointercancel = () => this._peekSample(box.contains(document.activeElement) && document.activeElement.matches(':focus-visible') ? Number(document.activeElement.dataset.value) : null);
    box.onfocusin = e => { if (e.target.matches(':focus-visible')) this._peekSample(value(e)); };
    box.onfocusout = () => this._peekSample(null);
    box.onclick = e => { const v = value(e); if (v !== null) turn(v); };
    box.onkeydown = e => {
      const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -Infinity, End: Infinity }[e.key], all = [...box.children];
      if (e.key === 'Escape' && this._knob.sample != null) { e.stopPropagation(); return this._peekSample(null); }
      if (!by || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault(); e.stopPropagation();
      all[Math.max(0, Math.min(all.length - 1, all.indexOf(document.activeElement) + by))].focus();
    };
    // While the hand is on a setting, the canvas says where that is.
    const hand = on => { const k = this._knob; if (k && this._wide && !!k.hand !== on) { k.hand = on; this._showField(); } }, ours = e => !!e.target.closest?.('#knob-range, #knob-value, #field-samples, .knob-hand');
    $('knob').addEventListener('focusin', e => hand(ours(e)));
    $('knob').addEventListener('focusout', () => hand(false));
    $('knob').addEventListener('pointerover', e => hand(ours(e) || ours({ target: document.activeElement })));
  }
}
App._mixin(AppField);
