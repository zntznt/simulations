// Turn one knob: try another rate, chance or starting amount on the canvas and see what
// it does to a node you keep an eye on. Everything runs on copies (traceRun in engine.js),
// so the model only changes on Apply, as one undo step.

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
    $('knob-apply').onclick = () => this._applyKnob();
    $('knob-close').onclick = () => this._closeKnob();
    $('knob').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this._closeKnob(); } });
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
  }

  // Before and after, a slice at a time. A newer turn drops the one still playing, and the
  // chart keeps the last finished pair until then.
  async _playKnob() {
    const k = this._knob, job = ++k.job, { base, value, start } = k, steps = this._mcNum('knob-steps', 1, 1000, 50);
    const play = async (knob, v) => {
      const run = traceRun(base, knob, v, steps);
      for (;;) {
        const t0 = performance.now();
        let r;
        do r = run.next(); while (!r.done && performance.now() - t0 < 10);
        if (r.done) return r.value;
        await new Promise(done => setTimeout(done, 0));
        if (this._knob !== k || k.job !== job) return null;
      }
    };
    const before = k.before || await play(null);
    if (!before) return;
    k.before = before;
    const after = value === start ? before : await play({ id: k.id, key: k.key }, value);
    if (!after || this._knob !== k || k.job !== job) return;
    k.after = after;
    this._drawKnob();
  }

  _drawKnob() {
    const { before: a, after: b, watch } = this._knob, x = a?.values.get(watch), y = b?.values.get(watch);
    if (!x || !y) return;
    const r = compareRuns(a, b, watch), last = Math.max(a.last, b.last), all = [...x, ...y].filter(isFinite);
    const label = this.diagram.nodes.get(watch)?.label || this.diagram.nodes.get(watch)?.type, turned = a !== b;
    const said = [`${label} ${fmtStat(r.from)}${turned ? ` → ${fmtStat(r.to)}` : ''} at step ${turned && a.last !== b.last ? `${a.last} → ${b.last}` : a.last}`];
    if (turned) {
      if (r.split === null) said.push('No difference');
      else said.push(`Splits at step ${r.split}`);
      if (r.same !== null) said.push(`Same from step ${r.same}`);
      if (r.dice !== null) said.push(`Dice differ from step ${r.dice}`);
    }
    const W = 320, H = 110, L = 40, R = 8, T = 8, B = 18, lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1;
    const px = s => (L + s / (last || 1) * (W - L - R)).toFixed(1), py = v => (T + (1 - (v - lo) / span) * (H - T - B)).toFixed(1);
    const line = v => v.map((q, s) => `${s ? 'L' : 'M'}${px(s)},${py(isFinite(q) ? q : hi)}`).join(' '), text = this._esc(said.join('. '));
    document.getElementById('knob-chart').innerHTML = `<svg class="mc-bands-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${text}">`
      + `<line class="mc-band-axis" x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}"/>`
      + (turned && r.split !== null ? `<line class="knob-split" x1="${px(r.split)}" y1="${T}" x2="${px(r.split)}" y2="${H - B}"/>` : '')
      + `<path class="knob-before" d="${line(x)}"/><path class="mc-band-median" d="${line(y)}"/>`
      + `<circle cx="${px(a.last)}" cy="${py(r.from)}" r="2.5" fill="var(--text-dim)"/><circle cx="${px(b.last)}" cy="${py(r.to)}" r="3" fill="var(--accent)"/>`
      + `<text class="mc-band-tick" x="${L - 5}" y="${T + 7}" text-anchor="end">${fmtStat(hi)}</text><text class="mc-band-tick" x="${L - 5}" y="${H - B}" text-anchor="end">${fmtStat(lo)}</text>`
      + `<text class="mc-band-tick" x="${L}" y="${H - 4}">step 0</text><text class="mc-band-tick" x="${W - R}" y="${H - 4}" text-anchor="end">${last}</text></svg>`;
    const [head, ...rest] = said, el = (tag, t, c = '') => Object.assign(document.createElement(tag), { textContent: t, className: c });
    document.getElementById('knob-said').replaceChildren(el('b', head), ...rest.flatMap(t => [el('i', ', ', 'sr-only'), el('span', t)]));
  }

  // Keep it: the preview ran from a reset, so the canvas goes back to one too.
  _applyKnob() {
    const k = this._knob;
    if (k.value === k.start) return;
    turnKnob(this.diagram, k, k.value);
    document.getElementById('btn-reset').click();
    this._renderProps();
    this._commit();
    this._toast(`${document.getElementById('knob-name').textContent}: ${document.getElementById('knob-key').selectedOptions[0].text} is now ${fmtStat(k.value)}`);
    document.getElementById('knob-range').focus();
  }
}
App._mixin(AppKnob);
