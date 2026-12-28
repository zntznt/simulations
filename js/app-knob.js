// Turn one knob: try another rate, chance or starting amount on the canvas and see what
// it does to a node you keep an eye on. Everything runs on copies (traceRun in engine.js),
// so the model only changes on Apply, as one undo step. The other way around: the whole range
// is played too, and pointing at a spot on the chart finds the values that lead there.
// Compare flow puts what one wire moved, before and after, under the watched node's chart, step for step.
// Map turns a second knob too (k.two) and plays the values around both, each pair one run.
// k.tried has every setting turned away from the model, by item and key. The slider and the map show two
// of them, the rest are held: every run but the gray one has them all.
// The mixer lists those, and the ones in k.pins, turned or not. Each has a meter: its own range is played with
// all the others as they are, and as in the model, and the runs that differ for the watched node are counted.
// Marks on the canvas say which nodes read differently, from the same two runs. Clicking one watches its node, and
// the knob stays where it is. How something is wired is shown apart from them: that is no measurement.
// Undo of what was turned, and the stops to go back to, are in app-trail.js.

class AppKnob {
  // Open on a wire or node, or move the open knob to it. The watched node stays put.
  _openKnob(id, following = false) {
    if (!knobsOf(this.diagram, id).length) return;
    const $ = i => document.getElementById(i);
    if (!this._knob) {
      if (!this._knobBound) this._bindKnob();
      // What was put back, or was turned when the panel closed, can be brought back in the same diagram.
      this._knob = { id: null, key: null, before: null, job: 0, jumps: [], used: {}, meters: new Map(), pins: this._knobPins?.doc === this._doc ? this._knobPins.pins : new Map(), tried: new Map(), put: this._knobPut?.doc === this._doc ? this._knobPut.list : null, doc: this._doc, past: [], trail: this._trailOf() };
      this._noteAs();
      this._sayTrail('');
      $('knob').classList.remove('hidden', 'small');
      $('knob-small').setAttribute('aria-pressed', 'false');
    }
    const k = this._knob;
    if (k.id !== id) { if (k.id) k.prev = { id: k.id, key: k.key }; k.id = id; k.key = null; }
    this._refreshKnob();
    if (!k.watch) this._watchFrom(id);
    this._syncWide();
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
    const k = this._knob;
    this._knobWatch = k.watch;
    this._knobPut = { doc: k.doc, list: this._tried(k).length ? [...k.tried.values()] : k.put };
    this._knobPins = { doc: k.doc, pins: k.pins };
    this._lastTry = k.id;
    this._knob = null;
    const box = document.getElementById('knob'), had = box.contains(document.activeElement);
    box.classList.add('hidden');
    this._syncWide();
    this._endPreview();
    this._showMarks();
    this._renderProps();
    if (had) document.getElementById('canvas').focus();
  }

  _bindKnob() {
    this._knobBound = true;
    const $ = i => document.getElementById(i), turn = v => { this._knob.held = null; this._turnTo(this._knob, v); this._showKnob(); this._playKnob(); };
    // Closing takes focus from a field being typed in, which commits it to no knob at all.
    const open = f => () => { if (this._knob) f(); };
    $('knob-key').onchange = () => { this._knob.prev = { id: this._knob.id, key: this._knob.key }; this._knob.key = $('knob-key').value; this._refreshKnob(); };
    $('knob-range').oninput = () => { if (this._knob.drag?.off) $('knob-range').value = String(this._knob.value); else turn($('knob-range').valueAsNumber); };
    $('knob-start').onclick = () => turn(this._knob.start);
    // The first of the two clicks moved the slider: that is no edit of its own.
    $('knob-range').ondblclick = () => { const k = this._knob, e = k.past.at(-1); if (e && !e.whole && performance.now() - e.at < 700) { k.past.pop(); k.noted = { tried: e.tried, put: e.put }; } turn(k.start); };
    $('knob-value').onchange = open(() => {
      turn(this._typed(this._knob, $('knob-value')));
      $('knob-value').value = String(this._knob.value);
    });
    $('knob-watch').onchange = () => this._watch($('knob-watch').value);
    // Picked by name it can be anywhere: the workspace shows it.
    $('knob-watch').addEventListener('change', () => { if (this._wide) this._showWorked(); });
    $('knob-marks').onclick = () => { $('knob-marks').setAttribute('aria-pressed', String(!this._marksOn())); this._showMarks(); };
    // Where the thing being turned is, also when nothing is selected.
    $('knob-name').onpointerenter = () => { this._knob.named = true; this._showMarks(); };
    $('knob-name').onpointerleave = () => { if (this._knob) { this._knob.named = false; this._showMarks(); } };
    $('knob-steps').onchange = open(() => { this._mcNum('knob-steps', 1, 1000, 50); this._knob.before = null; this._playKnob(); });
    $('knob-all').onclick = () => { $('knob-all').setAttribute('aria-pressed', String($('knob-all').getAttribute('aria-pressed') !== 'true')); this._playKnob(); };
    // Everything back to the model, and again to what was tried. What is watched, the map and the steps stay.
    const put = (tried, kept) => { Object.assign(this._knob, { tried, put: kept }); this._refreshKnob(); };
    $('knob-put').onclick = () => put(new Map(), [...this._knob.tried.values()]);
    // What was turned since stays, unless it is one of those.
    $('knob-bring').onclick = () => put(new Map([...this._knob.tried, ...this._knob.put.map(t => [this._knobRef(t), t])]), null);
    $('knob-pin').onclick = () => { const k = this._knob, ref = this._knobRef(k); if (!k.pins.delete(ref)) k.pins.set(ref, { id: k.id, key: k.key }); this._refreshKnob(); };
    $('knob-add').onchange = () => { const ref = $('knob-add').value, { id, key } = this._knob.all.get(ref); this._knob.pins.set(ref, { id, key }); this._refreshKnob(); [...$('knob-held-list').children].find(li => li.dataset.ref === ref)?.scrollIntoView({ block: 'nearest' }); };
    this._bindFlow();
    this._bindMap();
    this._bindTrail();
    $('knob-apply').onclick = () => this._applyKnob();
    $('knob-run').onclick = () => this._applyToRun();
    $('knob-rerun').onclick = () => this._rerun();
    $('knob-close').onclick = () => this._closeKnob();
    // Pointing shows, letting go inside the chart (or Enter) turns the knob to it. Leaving puts it back.
    const chart = $('knob-chart'), take = () => { const v = this._knob?.hit?.values[0]; this._pointKnob(null); if (v !== undefined) turn(v); };
    let down = false;
    // The step pointed at stays when the mouse goes off the lines, over the numbers below them too.
    const off = () => { const k = this._knob; if (k?.point && k.at == null) k.held = k.point.step; };
    chart.onpointermove = e => { const spot = this._knobSpot(e); if (!spot) off(); this._pointKnob(spot); };
    chart.onpointerdown = e => { down = e.button === 0; this._pointKnob(this._knobSpot(e)); };
    chart.onpointerup = e => { if (down && e.button === 0) take(); down = false; };
    chart.onpointercancel = () => { down = false; this._pointKnob(null); };
    chart.onblur = e => { if (!e.relatedTarget?.closest('.knob-turn')) off(); chart.onpointercancel(); };
    // By keyboard it is let go where the settings are, as those begin something else.
    $('knob').addEventListener('focusout', e => { const k = this._knob; if (k?.held != null && e.relatedTarget?.closest('.knob-turn')) { k.held = null; this._showStep(); } });
    // On the way to a mark or to Capture the step stays, unless there is one stayed on to go back to. It is let go when the mouse rests on the rest of the panel.
    let rest = 0, mouse = '';
    // A browser also says it moved when the panel scrolls under a mouse that rests, as with Tab. Nobody pointed at anything then.
    $('knob').addEventListener('pointermove', e => { const to = `${e.clientX} ${e.clientY}`; if (to === mouse) e.stopImmediatePropagation(); mouse = to; }, true);
    const stay = () => { clearTimeout(rest); rest = 0; };
    chart.onpointerleave = () => { off(); chart.onpointercancel(); };
    $('knob').onpointermove = e => { stay(); if (!chart.contains(e.target) && !e.target.closest('.knob-corner, #knob-trail') && this._knob?.held != null) rest = setTimeout(() => { rest = 0; if (this._knob) { this._knob.held = null; this._showStep(); } }, 500); };
    $('knob').onpointerleave = stay;
    $('knob-small').onclick = () => { const on = $('knob').classList.toggle('small'); $('knob-small').setAttribute('aria-pressed', String(on)); this._knob.inSight = null; this._showTrail(); };
    chart.onkeydown = e => {
      // Keys stay here: the canvas would move or delete what is selected, with Ctrl or Alt held
      // too. Undo and the other shortcuts go through.
      const k = this._knob, go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] }[e.key], held = e.ctrlKey || e.metaKey || e.altKey;
      if (e.key === 'Escape' || e.key === 'Tab' || (held && !go && e.key !== 'Delete' && e.key !== 'Backspace')) return;
      e.stopPropagation();
      if (e.key === 'Backspace') e.preventDefault();   // the browser can go back a page with it, as WebKit does on Windows
      if (held) return;
      if (!go && e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (!go) take(); else if (k?.after) { k.hover = null; this._pointKnob(this._knobStep(...go)); }
    };
    $('knob').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); if (this._wide) this._setWide(false); else this._closeKnob(); } });
    $('knob-wide').onclick = () => this._setWide(!this._wide);
    $('knob-take').onclick = () => { const { watch } = this._knob; this._openKnob(watch); this._selectKnob(); };
    // The mouse can point while the keyboard is on the canvas, so the first Escape is caught anywhere.
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && (this._knob?.point || this._knob?.hover != null || this._knob?.cell || this._knob?.peek)) { e.stopPropagation(); this._knob.hover = this._knob.held = this._knob.cell = this._knob.peek = null; this._drawKnob(); this._pointKnob(null); this._showCell(); } }, true);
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
    this._note();
    // Not turned: it follows an edit made elsewhere. Turned: it keeps what is being tried, until its item or
    // setting is gone, the model has that value itself or another diagram is opened.
    if (k.doc !== this._doc) { k.doc = this._doc; k.tried.clear(); k.pins.clear(); k.put = null; this.renderer.setMarks(null); Object.assign(k, { past: [], drag: null, trail: this._trailOf(), trailSaid: '' }); this._noteAs(); this._sayTrail(''); }
    k.held = null;
    k.all = this._allKnobs();
    for (const tried of [k.tried, k.noted.tried]) for (const [ref, t] of tried) { const x = k.all.get(ref); if (!x || x.value === t.value) tried.delete(ref); }   // no edit made here: undo has no step for it
    for (const ref of k.pins.keys()) if (!k.all.has(ref)) k.pins.delete(ref);
    if (k.put) { k.put = k.put.filter(t => { const x = k.all.get(this._knobRef(t)); return x && x.value !== t.value; }); if (!k.put.length) k.put = null; }
    const knob = knobs.find(x => x.key === (k.key || k.used[k.id])) || knobs[0], name = n => n?.label || n?.type || '?';
    k.used[k.id] = knob.key;   // coming back to an item finds its setting again
    Object.assign(k, { key: knob.key, start: knob.value, min: knob.min, max: knob.max, value: k.tried.get(this._knobRef(knob))?.value ?? knob.value });
    const c = d.connections.get(k.id);
    $('knob-name').textContent = c ? `${name(d.nodes.get(c.sourceId))} → ${name(d.nodes.get(c.targetId))}` : name(d.nodes.get(k.id));
    $('knob-key').replaceChildren(...knobs.map(x => new Option(x.label, x.key, false, x === knob)));
    $('knob-watch').replaceChildren(...[...d.nodes.values()].filter(n => this._canWatch(n)).map(n => new Option(name(n), n.id, false, n.id === k.watch)));
    k.listed = null;
    if (k.watch && ![...$('knob-watch').options].some(o => o.value === k.watch)) k.watch = $('knob-watch').value;
    this._listWires();
    this._listTwo();
    const base = structuredClone(d.toJSON());
    base.seed ||= 'try';
    const key = modelKey(base) + base.seed;
    if (key !== k.modelKey) { k.base = base; k.modelKey = key; k.before = null; this._sayTrail(''); }
    this._showKnob();
    this._playKnob();
  }

  _showKnob() {
    const k = this._knob, $ = i => document.getElementById(i), range = $('knob-range');
    this._scaleTo(range, k, k.start, k.value);
    this._fillKnob('knob-value', k);
    this._write($('knob-start'), fmtStat(k.start));
    $('knob-start').title = `Back to ${fmtStat(k.start)}`;
    $('knob-start').setAttribute('aria-label', $('knob-start').title);
    $('knob-apply').disabled = !k.tried.size;
    this._showHeld();
    this._showMoves();
    this._showTake();
    this._listAny();
  }

  _scaleTo(range, x, start, value) {
    const max = Math.max(x.max, value), whole = wholeKnob({ key: x.key, value: start, max: x.max });
    Object.assign(range, { min: String(x.min), max: String(max), step: String(whole ? 1 : Number((max / 100).toPrecision(1))) });
    range.value = String(value);
  }

  // For what can be pressed while runs come in: Safari drops a click if the text under it is replaced
  // before the button is let go, even by the same text.
  _write(el, text) { if (el.textContent !== text) el.textContent = text; }

  _knobRef(x) { return `${x.id} ${x.key}`; }

  // What is turned, without the ones given.
  _tried(...but) { const refs = but.filter(Boolean).map(x => this._knobRef(x)); return [...this._knob.tried].filter(([ref]) => !refs.includes(ref)).map(([, t]) => t); }

  // Its own value is no change.
  _turnTo(x, value) {
    const { tried } = this._knob;
    x.value = value;
    if (value === x.start) tried.delete(this._knobRef(x)); else tried.set(this._knobRef(x), { id: x.id, key: x.key, value });
  }

  // Everything on the canvas that can be turned, by item and key. Items with the same name are numbered.
  _allKnobs() {
    const d = this.diagram, name = id => d.nodes.get(id)?.label || d.nodes.get(id)?.type || '?', seen = new Map();
    return new Map([...d.nodes.keys(), ...d.connections.keys()].flatMap(id => {
      const c = d.connections.get(id), text = c ? `${name(c.sourceId)} → ${name(c.targetId)}` : name(id), knobs = knobsOf(d, id);
      if (!knobs.length) return [];
      const n = (seen.get(text) || 0) + 1;
      seen.set(text, n);
      return knobs.map(x => [this._knobRef(x), { ...x, name: n > 1 ? `${text} (${n})` : text }]);
    }));
  }

  // What the mixer lists: what was added to it, then what else is turned. The one on the slider is there only if added.
  _mixed() {
    const k = this._knob, turned = this._tried(k).map(t => this._knobRef(t)).filter(ref => !k.pins.has(ref));
    return (this._wide ? this._strips([...k.pins.keys(), ...turned]) : [...k.pins.keys(), ...turned]).map(ref => k.all.get(ref));
  }

  // A name puts it on the slider. The cross puts a turned one back, and takes away one that is not turned.
  // Rows stay the same elements while their settings do: a press can end a number being typed.
  _showHeld() {
    const k = this._knob, $ = i => document.getElementById(i), list = $('knob-held-list'), box = $('knob-held'), mixed = this._mixed(), had = box.contains(document.activeElement);
    const old = new Map([...list.children].map(li => [li.dataset.ref, li])), rows = mixed.map(x => old.get(this._knobRef(x)) || this._heldRow(this._knobRef(x)));
    for (const li of old.values()) if (!rows.includes(li)) li.remove();
    rows.forEach((li, i) => { if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null); });
    mixed.forEach((x, i) => {
      const ref = this._knobRef(x), t = k.tried.get(ref), text = `${x.name}, ${x.label}`, off = t ? `Back to ${fmtStat(x.value)}` : 'Remove', pick = rows[i].firstChild, cross = rows[i].lastChild;
      this._write(pick.children[0], text);
      this._write(pick.children[1], `${fmtStat(x.value)}${t ? ` → ${fmtStat(t.value)}` : ''}`);
      cross.title = off;
      cross.setAttribute('aria-label', `${text}: ${off}`);
      rows[i].classList.toggle('at', ref === this._knobRef(k));
      if (this._wide) this._showStrip(rows[i], x, t?.value ?? x.value);
    });
    if (!mixed.some(x => this._knobRef(x) === k.peek)) k.peek = null;
    $('knob-pin').setAttribute('aria-pressed', String(k.pins.has(this._knobRef(k))));
    $('knob-put').hidden = !mixed.length || !k.tried.size;
    $('knob-bring').hidden = !k.put;
    $('knob-held-said').textContent = mixed.length || this._wide ? 'Mixer' : k.put ? `${k.put.length} put back` : '';
    $('knob-add').hidden = !mixed.length && !this._wide;
    box.hidden = !mixed.length && !k.put && !this._wide;
    // The menu has the rest. Not while turning: a large model has thousands.
    const rest = mixed.map(x => this._knobRef(x)).sort().join();
    if ((mixed.length || this._wide) && (k.rest !== rest || k.restOf !== k.all)) {
      Object.assign(k, { rest, restOf: k.all });
      $('knob-add').replaceChildren(new Option('Add a setting', '', true, true), ...this._sorted([...k.all.values()].filter(x => !mixed.includes(x))).map(x => new Option(`${x.name}, ${x.label}`, this._knobRef(x))));
      $('knob-add').options[0].disabled = true;
    }
    // The keyboard was on something that is gone: the button that undoes it, else the slider.
    if (had && !(box.contains(document.activeElement) && document.activeElement.getClientRects().length)) (box.querySelector('.knob-row .btn:not([hidden])') || $('knob-range')).focus();
  }

  _sorted(knobs) { return knobs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); }

  _heldRow(ref) {
    const el = (tag, c = '') => Object.assign(document.createElement(tag), { className: c }), li = el('li'), pick = el('button', 'btn'), off = el('button', 'btn'), meter = el('span', 'knob-meter'), lights = el('span', 'knob-lights'), list = document.getElementById('knob-held-list');
    li.dataset.ref = ref;
    lights.setAttribute('aria-hidden', 'true');
    meter.append(lights, el('span'));
    pick.append(el('span'), el('b'), meter);
    off.append(this._faIcon('xmark'));
    // Pointing shows the runs that were counted, in place of the lines of the slider.
    const peek = at => { const k = this._knob; if (!k || k.peek === at) return; k.peek = at; if (at) k.point = null; this._drawKnob(); this._showMarks(); };
    pick.onpointerenter = pick.onfocus = () => peek(ref);
    pick.onpointerleave = pick.onblur = () => peek(null);
    pick.onclick = () => {
      const k = this._knob, { id, key } = k.all.get(ref);
      k.peek = null;
      if (ref !== this._knobRef(k)) k.prev = { id: k.id, key: k.key };
      Object.assign(k, { id, key });
      this._refreshKnob();
      this._selectKnob();
      document.getElementById('knob-range').focus();
    };
    off.onclick = () => {
      const k = this._knob, at = [...list.children].indexOf(li);
      if (!k.tried.delete(ref)) k.pins.delete(ref);
      this._refreshKnob();
      (li.isConnected ? (off.disabled ? li.querySelector('input') : off) : list.children[Math.min(at, list.children.length - 1)]?.lastChild || document.getElementById('knob-range')).focus();   // Safari leaves a pressed button without the focus
    };
    li.append(pick, ...(this._wide ? [this._strip(ref)] : []), off);
    return li;
  }

  // Select the item on the slider. It is the open one already, so nothing else moves. One in a folded group is not
  // selected: Delete would take it unseen.
  _selectKnob() {
    this._byKnob = true;   // App: this is no click, and nobody else is listened to
    const { id } = this._knob, c = this.diagram.connections.get(id), hidden = (c ? [c.sourceId, c.targetId] : [id]).every(n => this.renderer.isHidden(n));
    if (hidden) this.editor._select(null, null); else this.editor._select(id, c ? 'conn' : 'node');
    this._byKnob = false;
  }

  // ── Watching ──
  // A source without a limit always reads the same.
  _canWatch(n) { return n.type !== NodeType.SOURCE || n.limited; }

  // Only what is looked at: the knob, the step, the map and what is turned stay.
  _watch(id) { this._knob.watch = document.getElementById('knob-watch').value = id; this._rewatch(); this._showTake(); }

  // A mark was clicked. One for several nodes, on a folded group, goes to the next of them each time.
  _watchMark(ids) {
    // A number typed and not yet entered counts, as with a click anywhere else.
    const field = document.activeElement;
    if (field.type === 'number' && field.closest('#knob')) { field.blur(); field.focus(); }
    const id = ids[(ids.indexOf(this._knob.watch) + 1) % ids.length], n = this.diagram.nodes.get(id);
    this._watch(id);
    this._announce(`Watching ${n.label || n.type}`);
  }

  // The right click selected the node. What is being turned is selected again.
  _watchFromMenu(id) { this._watch(id); this._selectKnob(); document.getElementById(document.getElementById('knob').classList.contains('small') ? 'knob-range' : 'knob-watch').focus(); }

  // ── Marks on the canvas ──
  _marksOn() { return document.getElementById('knob-marks').getAttribute('aria-pressed') === 'true'; }

  // Every node that reads differently in this run than in the model's, worked out once per run.
  _gapsOf(run) {
    const k = this._knob, all = k.gaps || (k.gaps = new WeakMap()), { before } = k;
    if (all.get(run)?.before !== before) {
      const ids = [...this.diagram.nodes.values()].filter(n => this._canWatch(n) && before.values.has(n.id)).map(n => n.id);
      all.set(run, { before, gaps: new Map(run === before ? [] : ids.map(id => [id, runGap(before, run, id)]).filter(([, g]) => g)) });
    }
    return all.get(run).gaps;
  }

  // The step looked at: pointed at in a chart, or just now on the way to the canvas, or stayed on. Null: none.
  _lookedAt() { const k = this._knob; return k.hover ?? k.point?.step ?? k.held ?? k.at ?? null; }

  // Always the lime line against the gray one, whatever other line or cell is pointed at. With no step looked at
  // it is the last that both runs have.
  _showMarks() {
    const k = this._knob, R = this.renderer, old = R.marks;
    this._showField();
    if (!k) { if (old) R.setMarks(null); return; }
    if (this._runShown) { this._listWatch(); if (old) R.setMarks(null); return; }   // the canvas shows the run
    const { before, after: run } = k;
    this._listWatch();
    const next = { watched: k.watch, wired: k.peek ? k.all.get(k.peek)?.id : k.named ? k.id : null, waiting: !before || !run || k.played !== k.value, gaps: old?.gaps, step: old?.step, say: old?.say, turned: old?.turned };
    if (!this._marksOn()) next.gaps = null;
    else if (before && run) {
      const end = Math.min(before.last, run.last);
      next.gaps = this._gapsOf(run);
      next.step = Math.min(this._lookedAt() ?? end, end);
      next.turned = run !== before;
      next.say = (ids, earlier) => this._markSays(ids, earlier, before, run, next);
    }
    // In the workspace the field is drawn instead (field-overlay.js). Only a folded group still wears a mark, for the nodes in it.
    if (this._wide) Object.assign(next, { watched: null, wired: null, turned: false, gaps: next.gaps && (k.folded?.of === next.gaps ? k.folded.gaps : (k.folded = { of: next.gaps, gaps: new Map([...next.gaps].filter(([id]) => R.isHidden(id))) }).gaps) });
    if (!old || ['watched', 'wired', 'waiting', 'gaps', 'step'].some(x => old[x] !== next[x])) R.setMarks(next);
  }

  // What a mark says when it is pointed at: the two readings, and where the runs differ. From the pair it was made of:
  // after an edit the canvas is drawn before there is another.
  _markSays(ids, earlier, before, run, { gaps, step }) {
    const name = id => { const n = this.diagram.nodes.get(id); return n.label || n.type; }, read = (t, id) => fmtStat(t.values.get(id)[step]), [id] = ids, { signs, first, last } = gaps.get(id);
    if (ids.length > 1) return [`${ids.length} nodes ${signs[step] ? 'differ at' : 'differed before'} step ${step}`, ids.slice(0, 5).map(name).join(', ') + (ids.length > 5 ? ` +${ids.length - 5}` : ''), ...(earlier ? [`${earlier} more differed earlier`] : []), 'Click to watch them in turn'].join('\n');
    return [`${name(id)} ${signs[step] ? `${read(before, id)} → ${read(run, id)}` : `${read(before, id)} in both runs`} at step ${step}`, first === last ? `Differs at step ${first} only` : `First differs at step ${first}, last at ${last}`, ...(earlier ? [`${earlier} more differed earlier`] : []), 'Click to watch'].join('\n');
  }

  // The line on the canvas: which step, and how many nodes there are of each kind. Null puts it away.
  _keyMarks(m) {
    const key = document.getElementById('mark-key'), [head, ...parts] = key.children, all = m?.turned ? [...m.gaps.values()].filter(g => m.step >= g.first).map(g => g.signs[m.step]) : [], count = f => all.filter(f).length;
    key.hidden = !m?.turned;
    if (key.hidden) return;
    key.classList.toggle('waiting', m.waiting);
    const up = count(s => s === 1), down = count(s => s === -1), other = count(s => s === 2), was = count(s => !s);
    this._write(head, `Lime line at step ${m.step}`);
    this._write(parts[0], all.length ? `▲ ${up} more` : 'no node differs so far');
    this._write(parts[1], all.length ? `▼ ${down} less${other ? `  ◆ ${other} other` : ''}` : '');
    this._write(parts[2], all.length ? `= ${was} differed earlier` : '');
  }

  // The Watch menu says the same as the marks, for the lime line and the step stayed on. It is the keyboard's way
  // to them, and has the nodes that never differ.
  _listWatch() {
    const k = this._knob, { before, after } = k;
    if (!before || !after || k.played !== k.value) return;
    const end = Math.min(before.last, after.last), step = Math.min(k.at ?? end, end), menu = document.getElementById('knob-watch'), is = k.listed;
    if (is?.after === after && is.before === before && is.step === step) return;
    k.listed = { before, after, step };
    const all = [...menu.options], gap = o => this._gapsOf(after).get(o.value), now = o => !!gap(o)?.signs[step], was = o => !now(o) && gap(o)?.first < step, order = [...this.diagram.nodes.keys()];
    all.sort((a, b) => order.indexOf(a.value) - order.indexOf(b.value));
    const parts = after === before ? [['', all]] : [[`different at step ${step}`, all.filter(now)], ['different earlier', all.filter(was)], [`the same up to step ${step}`, all.filter(o => !now(o) && !was(o))]];
    menu.replaceChildren(...parts.flatMap(([label, list]) => { if (!label) return list; if (!list.length) return []; const g = Object.assign(document.createElement('optgroup'), { label: `${list.length} ${label}` }); g.append(...list); return [g]; }));
    menu.value = k.watch;
  }

  // ── Meters ──
  // The runs of one meter: `now` with the others as they are, `was` with the others as in the model. Its own
  // value is in neither, so turning it does not measure it again.
  _meter(x, steps) {
    const k = this._knob, ref = this._knobRef(x), others = this._tried(x), base = [k.modelKey, steps, this._slim(steps) && k.watch].join(), key = others.map(t => [t.id, t.key, t.value]).join();
    let m = k.meters.get(ref);
    if (m?.base !== base) k.meters.set(ref, m = { base, points: knobSamples(x), was: new Map() });
    if (m.key !== key) Object.assign(m, { key, now: others.length ? new Map() : m.was });
    return m;
  }

  // Long runs of large models keep only what is watched, and are played again when that changes.
  _slim(steps) { return this.diagram.nodes.size * (steps + 1) > 20000; }

  _rewatch() { this._showMarks(); this._drawKnob(); if (this._mixed().length && this._slim(this._mcNum('knob-steps', 1, 1000, 50))) this._playKnob(); }

  // How many of its runs are not the same for the watched node, or null until all are played.
  _ways(m, runs) {
    const { watch } = this._knob;
    if (runs.size < m.points.length) return null;
    const { by, step } = this._counted(), of = [watch, by, step].join();
    if (runs.of !== of) {
      const all = [...runs.values()];
      if (!all.every(t => t.values.has(watch))) return null;
      // A run that ended before the step has no reading there.
      const read = t => by === 'step' && step > t.last ? 'ended' : t.values.get(watch)[by === 'step' ? step : t.last], same = by === 'path' ? (t, u) => samePath(t, u, watch) : (t, u) => read(t) === read(u) || (t.last >= step && u.last >= step && readsSame(read(t), read(u)));
      Object.assign(runs, { of, ways: all.filter((t, i) => !all.slice(0, i).some(u => same(t, u))).length });
    }
    return runs.ways;
  }

  _meterSays(m) {
    const now = this._ways(m, m.now), was = this._ways(m, m.was);
    if (now === null) return `Runs ${m.now.size}/${m.points.length}`;
    if (m.points.length === 1) return 'Only one value';
    // About the values played, not about the setting: one in between can still differ.
    const { by, step } = this._counted(), what = by === 'path' ? 'different runs' : by === 'end' ? 'last values' : `values at step ${step}`;
    return `${now === 1 ? `All ${m.points.length} the same${by === 'step' ? ` at step ${step}` : by === 'end' ? ' at the end' : ''}` : `${now} ${what}`}${was !== null && was !== now ? `, was ${was}` : ''}`;
  }

  _drawMeters() {
    const k = this._knob;
    for (const li of document.getElementById('knob-held-list').children) {
      const m = k.meters.get(li.dataset.ref), [lights, text] = li.querySelector('.knob-meter').children;
      if (!m) continue;
      const now = this._ways(m, m.now), was = this._ways(m, m.was), said = this._meterSays(m);
      li.querySelector('.knob-meter').classList.toggle('waiting', now === null);
      this._write(text, said);
      if (lights.children.length !== m.points.length - 1) lights.replaceChildren(...m.points.slice(1).map(() => document.createElement('i')));
      if (now !== null) [...lights.children].forEach((i, at) => { i.className = `${at < now - 1 ? 'on' : ''}${at < was - 1 ? ' was' : ''}`; });
    }
  }

  // What is said while a meter is pointed at: the values played and where they left the watched node.
  _peekSays() {
    const k = this._knob, x = k.all.get(k.peek), m = k.meters.get(k.peek), n = this.diagram.nodes.get(k.watch), runs = [...m.now.values()].filter(t => t.values.has(k.watch)), ends = runs.map(t => t.values.get(k.watch)[t.last]).filter(isFinite), lasts = new Set(runs.map(t => t.last));
    const lo = Math.min(...ends), hi = Math.max(...ends), said = [`${x.label} ${m.points.length > 1 ? `${fmtStat(m.points[0])} to ${fmtStat(m.points.at(-1))}, ${m.points.length} values` : fmtStat(m.points[0])}`];
    if (ends.length) said.push(`${n.label || n.type} ${fmtStat(lo)}${sameReading(lo, hi) ? '' : ` to ${fmtStat(hi)}`} at ${lasts.size > 1 ? 'the end' : `step ${[...lasts][0]}`}`);
    return [...said, this._meterSays(m)];
  }

  // The changes made in the run on screen, and whether this value would be another.
  _showMoves() {
    const k = this._knob;
    if (!k) return;
    const $ = i => document.getElementById(i), { moves, step } = this.engine, d = this.diagram, name = id => d.nodes.get(id)?.label || d.nodes.get(id)?.type || '?';
    const last = moves.findLast(m => m.id === k.id && m.key === k.key);
    $('knob-run').disabled = !step || !d.connections.has(k.id) || !!this._tried(k).length || k.value === (last ? last.value : k.start);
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
    this._note();
    const k = this._knob, job = ++k.job, { base, value, start } = k, knob = { id: k.id, key: k.key }, steps = this._mcNum('knob-steps', 1, 1000, 50);
    const all = document.getElementById('knob-all').getAttribute('aria-pressed') === 'true', others = this._tried(k), set = [k.modelKey, k.id, k.key, steps, all, ...others.map(t => [t.id, t.key, t.value])].join();
    // Which flow is asked for. Until k.flow is that one it is shown as waiting, and not read.
    const wire = this._flowOn() ? this._flowWire() : null, of = [k.modelKey, steps, wire].join();
    k.flowKey = [set, value, wire].join();
    k.steps = steps;
    this._showStep();
    if (set !== k.set) {
      Object.assign(k, { set, sample: null, lines: new Map(), range: all ? knobValues({ key: k.key, value: start, min: k.min, max: k.max }) : others.length ? [] : [start], after: null, fan: null });
      this._pointKnob(null);
    }
    this._setMap(steps);
    const mixed = this._mixed(), slim = this._slim(steps);
    for (const x of mixed) this._meter(x, steps);
    for (const ref of k.meters.keys()) if (!mixed.some(x => this._knobRef(x) === ref)) k.meters.delete(ref);
    this._drawMeters();
    if (k.peek) this._pointKnob(k.point);   // what is said by the chart is measured again too
    // Asked again after every wait: closing or another turn can come between.
    const over = () => this._knob !== k || k.job !== job;
    let t0 = performance.now();
    // No value: the model as it is.
    const play = async (v, wire = null, also = v === null ? [] : others) => {
      const run = traceRun(base, v === null ? null : knob, v, steps, wire, also);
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
    if (!others.length) k.lines.set(start, before);
    const after = k.lines.get(value) || this._cellRun(value, k.two?.value) || await play(value);
    if (!after || over()) return;
    if (k.range.includes(value)) k.lines.set(value, after);
    k.after = after; k.played = value;
    this._drawKnob();
    this._settle();
    // Two runs of their own: the others are not measured. Before stays while only the knob turns.
    if (wire !== null && k.flow?.key !== k.flowKey) {
      const a = k.flow?.of === of ? k.flow.a : await play(null, wire);
      if (!a || over()) return;
      const b = !k.tried.size ? a : await play(value, wire);
      if (!b || over()) return;
      k.flow = { key: k.flowKey, of, a, b, ...compareFlow(a, b) };
      this._drawFlow();
    }
    if (k.two) {
      const { rows, cols, runs } = k.map, held = this._tried(k, k.two);
      if (!held.length) runs.set([start, k.two.start].join(), before);
      runs.set([value, k.two.value].join(), after);
      for (const w of rows) for (const v of cols) {
        if (this._cellRun(v, w)) continue;
        const run = await play(v, null, [...held, { id: k.two.id, key: k.two.key, value: w }]);
        if (!run || over()) return;
        runs.set([v, w].join(), run);
        this._drawKnob();
      }
      this._drawMap();
    }
    // The ends first: they set the scale.
    for (const v of [...k.range.slice(-1), ...k.range]) {
      if (k.lines.has(v)) continue;
      const line = await play(v);
      if (!line || over()) return;
      k.lines.set(v, line);
      this._drawKnob();
    }
    for (const x of mixed) {
      const m = this._meter(x, steps), ref = this._knobRef(x), lines = ref === this._knobRef(k) ? k.lines : null;
      for (const [runs, also, at, own] of [[m.now, this._tried(x), after, k.tried.get(ref)?.value ?? x.value], [m.was, [], before, x.value]]) {
        for (const v of m.points) {
          if (runs.has(v)) continue;
          const run = (v === own && at) || (runs === m.now && lines?.get(v)) || await play(null, null, [...also, { id: x.id, key: x.key, value: v }]);
          if (!run || over()) return;
          runs.set(v, slim ? { last: run.last, values: new Map([[k.watch, run.values.get(k.watch)]]) } : run);
          this._drawMeters();
          if (k.peek === ref) this._drawKnob();
        }
      }
    }
  }

  _drawKnob() {
    const k = this._knob, { before: a, after: b, watch } = k, x = a?.values.get(watch), y = b?.values.get(watch);
    if (!x || !y) return;
    const r = compareRuns(a, b, watch), fanned = (k.peek ? [...k.meters.get(k.peek)?.now.values() || []].filter(t => t.values.has(watch)) : [...k.lines.values()]), lines = fanned.map(t => t.values.get(watch)), cells = k.two ? this._cellRuns() : [], all = [x, y, ...lines, ...cells.map(t => t.values.get(watch))].flat().filter(isFinite);
    const last = Math.max(a.last, b.last, ...[...fanned, ...cells].map(t => t.last));
    const label = this.diagram.nodes.get(watch)?.label || this.diagram.nodes.get(watch)?.type, turned = a !== b;
    const ends = `${fmtStat(r.from)}${turned ? ` → ${fmtStat(r.to)}` : ''} at step ${turned && a.last !== b.last ? `${a.last} → ${b.last}` : a.last}`, said = [`${label} ${ends}`];
    if (turned) {
      if (r.split === null) said.push('No difference');
      else said.push(`Splits at step ${r.split}`);
      if (r.same !== null) said.push(`Same from step ${r.same}`);
      if (r.dice !== null) said.push(`Dice differ from step ${r.dice}`);
    }
    const wide = this._wide, W = 320, H = wide ? (innerHeight < 800 ? 140 : 176) : 110, L = 40, R = 8, T = 8, B = wide ? 66 : 18, lo = all.reduce((m, v) => Math.min(m, v), Infinity), hi = all.reduce((m, v) => Math.max(m, v), -Infinity), span = hi - lo || 1;
    const px = s => (L + s / (last || 1) * (W - L - R)).toFixed(1), py = v => (T + (1 - (v - lo) / span) * (H - T - B)).toFixed(1);
    const line = v => v.map((q, s) => `${s ? 'L' : 'M'}${px(s)},${py(isFinite(q) ? q : hi)}`).join(' '), text = this._esc(said.join('. '));
    const fan = [watch, lo, hi, last, fanned.length, k.peek, k.peek && k.meters.get(k.peek)?.key].join();
    if (k.fan?.key !== fan) k.fan = { key: fan, path: lines.map(line).join(' ') };
    Object.assign(k, { said, ends, split: turned ? r.split : null, view: { W, H, L, R, T, B, lo, hi, last, px, py, line } });
    document.getElementById('knob-chart').innerHTML = `<svg class="mc-bands-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${text}">`
      + `<line class="mc-band-axis" x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}"/>`
      + (turned && r.split !== null ? `<line class="knob-split" x1="${px(r.split)}" y1="${T}" x2="${px(r.split)}" y2="${H - B}"/>` : '')
      + (wide ? this._deltaBars(px, H - 38) : '')
      + `<path class="${k.peek ? 'knob-also' : 'knob-fan'}" d="${k.fan.path}"/><path class="knob-before" d="${line(x)}"/><path class="mc-band-median" d="${line(y)}"/>`
      + `<circle cx="${px(a.last)}" cy="${py(r.from)}" r="2.5" fill="var(--text-dim)"/><circle cx="${px(b.last)}" cy="${py(r.to)}" r="3" fill="var(--accent)"/>`
      + `<text class="mc-band-tick" x="${L - 5}" y="${T + 7}" text-anchor="end">${fmtStat(hi)}</text><text class="mc-band-tick" x="${L - 5}" y="${H - B}" text-anchor="end">${fmtStat(lo)}</text>`
      + `<text class="mc-band-tick" x="${L}" y="${H - 4}">step 0</text><text class="mc-band-tick" x="${W - R}" y="${H - 4}" text-anchor="end">${last}</text><line class="knob-cursor" y1="${T}" y2="${H - B}" visibility="hidden"/><g class="knob-point"></g></svg>`;
    this._drawFlow();
    this._drawMap();
    this._drawMeters();
    this._showHeard();
    this._showSamples();
    this._showField();
    this._pointKnob(k.point);
  }

  _sayKnob([head, ...rest], id = 'knob-said') {
    const box = document.getElementById(id), el = (tag, t, c = '') => Object.assign(document.createElement(tag), { textContent: t, className: c });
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
    // On the chart it is about the lines of the slider again, also while the keyboard is on a setting in the mixer.
    if (p && k.peek) { k.peek = null; this._drawKnob(); }
    const chart = document.getElementById('knob-chart'), g = chart.querySelector('.knob-point'), say = document.getElementById('knob-said');
    const lines = p && k.after && this._knobLines(), hit = lines ? settingsAt(lines, k.watch, p.step, p.at, p.near ?? k.start) : null;
    k.point = hit && p; k.hit = hit;
    if (hit) k.held = null;
    say.setAttribute('aria-live', hit || k.peek ? 'off' : 'polite');   // the chart or the meter itself says it while pointing
    let said = k.peek && k.said && k.meters.has(k.peek) ? this._peekSays() : k.said, played = '';
    if (hit) {
      const { px, py, line, lo, hi } = k.view, unit = 10 ** Math.ceil(Math.log10((hi - lo || 1) / 100));   // no finer than a pixel
      const name = v => k.key === 'chance' ? `Chance ${fmtStat(v)}%` : `${document.getElementById('knob-key').selectedOptions[0].text} ${fmtStat(v)}`;
      const node = this.diagram.nodes.get(k.watch), [v, ...also] = hit.values, count = k.range.filter(x => k.lines.has(x)).length, path = x => line(lines.get(x).values.get(k.watch));
      said = [name(v), `${node.label || node.type} ${fmtStat(hit.reads)} at step ${p.step}`];
      if (Math.abs(py(hit.reads) - py(p.at)) > 8) said = [`No line at ${Number((Math.round(p.at / unit) * unit).toPrecision(12))}`, `Nearest ${said[0]}`, said[1]];
      if (also.length) said.push(`Also ${also.slice(0, 5).map(fmtStat).join(', ')}${also.length > 5 ? ` +${also.length - 5}` : ''}`);
      if (count < k.range.length) played = `Lines ${count}/${k.range.length}`;
      g.innerHTML = also.map(x => `<path class="knob-also" d="${path(x)}"/>`).join('') + `<path class="knob-hit" d="${path(v)}"/><circle cx="${px(p.step)}" cy="${py(hit.reads)}" r="3.5"/>`;
    } else if (g) { const run = k.cell ? this._cellRun(...k.cell) : k.sample != null ? k.lines.get(k.sample) : null; g.innerHTML = run?.values.has(k.watch) ? `<path class="knob-hit" d="${k.view.line(run.values.get(k.watch))}"/>` : ''; }
    if (said) this._sayKnob(played ? [...said, played] : said);
    chart.setAttribute('aria-valuemax', String(k.view?.last ?? 0));
    chart.setAttribute('aria-valuenow', String(hit ? p.step : k.after?.last ?? 0));
    chart.setAttribute('aria-valuetext', (said || []).join(', '));
    this._showStep();
  }

  // ── Compare flow ──
  _flowOn() { return document.getElementById('knob-flow-on').getAttribute('aria-pressed') === 'true'; }

  // The wire picked, else the one being turned, else one at the turned node.
  _flowWire() {
    const k = this._knob, wires = [...this.diagram.connections.values()].filter(c => c.type === ConnectionType.RESOURCE), at = f => wires.find(f)?.id;
    return k.wire ?? at(c => c.id === k.id) ?? at(c => c.sourceId === k.id) ?? at(c => c.targetId === k.id) ?? wires[0]?.id ?? '';
  }

  // Wires between the same two nodes are numbered. A picked wire that was deleted stays picked:
  // another one's flow must not pass for it.
  _listWires() {
    document.getElementById('knob-flow').hidden = !this._flowOn();
    if (!this._flowOn()) return;
    const d = this.diagram, name = id => d.nodes.get(id)?.label || d.nodes.get(id)?.type || '?', seen = new Map(), at = this._flowWire();
    const list = [...d.connections.values()].filter(c => c.type === ConnectionType.RESOURCE).map(c => {
      const text = `${name(c.sourceId)} → ${name(c.targetId)}`, n = (seen.get(text) || 0) + 1;
      seen.set(text, n);
      return new Option(n > 1 ? `${text} (${n})` : text, c.id, false, c.id === at);
    });
    if (!list.some(o => o.value === at)) list.push(new Option(at ? 'Deleted wire' : 'No wires', at, false, true));
    document.getElementById('knob-wire').replaceChildren(...list);
  }

  _bindFlow() {
    const $ = i => document.getElementById(i), chart = $('knob-flow-chart');
    $('knob-flow-on').onclick = () => {
      const k = this._knob, on = !this._flowOn();
      $('knob-flow-on').setAttribute('aria-pressed', String(on));
      if (!on) Object.assign(k, { flow: null, at: null, hover: null, jumps: [] });
      this._listWires(); this._playKnob();
      const box = this._wide ? $('knob').firstElementChild : $('knob');
      box.scrollTop = box.scrollHeight;   // where the panel scrolls, what was asked for is below
    };
    $('knob-wire').onchange = () => { this._knob.wire = $('knob-wire').value; this._playKnob(); };
    // Jumping keeps the step and the node to come back to, also when another node is watched there.
    $('knob-first').onclick = () => { const k = this._knob; if (k.at !== k.flow.split) k.jumps.push({ at: k.at ?? null, watch: k.watch }); this._stayAt(k.flow.split); };
    $('knob-back').onclick = () => {
      const k = this._knob, { at, watch } = k.jumps.pop();
      this._watch(this.diagram.nodes.has(watch) ? watch : k.watch);
      this._stayAt(at);
      if (!k.jumps.length) chart.focus();   // the button is off now
    };
    // Pointing reads a step, a click or the arrow keys stay on it.
    const spot = e => { const v = this._knob?.view, box = chart.querySelector('svg')?.getBoundingClientRect(); return v && box ? Math.max(0, Math.min(v.last, Math.round(((e.clientX - box.left) / box.width * v.W - v.L) / (v.W - v.L - v.R) * v.last))) : null; };
    const hover = s => { if (this._knob) { this._knob.hover = s; this._showStep(); } };
    let down = false;
    chart.onpointermove = e => hover(spot(e));
    chart.onpointerdown = e => { down = e.button === 0; hover(spot(e)); };
    chart.onpointerup = e => { if (down && e.button === 0 && this._knob) { this._knob.at = spot(e) ?? this._knob.at; this._knob.held = null; this._showStep(); } down = false; };
    chart.onpointerleave = chart.onpointercancel = () => { down = false; hover(null); };
    chart.onkeydown = e => {
      const k = this._knob, held = e.ctrlKey || e.metaKey || e.altKey, end = k?.view?.last ?? 0, at = Math.min(k?.at ?? end, end);
      const to = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, PageDown: at - 10, PageUp: at + 10, Home: 0, End: end }[e.key];
      // Kept from the canvas as on the chart above: Undo and the other shortcuts go through.
      if (e.key === 'Escape' || e.key === 'Tab' || (held && to === undefined && e.key !== 'Delete' && e.key !== 'Backspace')) return;
      e.stopPropagation();
      if (e.key === 'Backspace') e.preventDefault();
      if (held || to === undefined || !k?.view) return;
      e.preventDefault();
      this._stayAt(Math.max(0, Math.min(end, to)));
    };
  }

  // Go to a step (null: none) by key or button. A mouse resting on a chart no longer counts until it moves.
  _stayAt(step) { this._knob.at = step; this._knob.hover = this._knob.held = null; this._pointKnob(null); }

  // Both runs of the wire on the time axis of the chart above. They start at step 1: a reset moves nothing.
  _drawFlow() {
    const k = this._knob, f = k.flow, chart = document.getElementById('knob-flow-chart');
    if (!f || !k.view) { chart.replaceChildren(); return this._showStep(); }
    const { W, L, R, px } = k.view, H = 58, T = 8, B = 6, hi = Math.max(...f.a.moved || [0], ...f.b.moved || [0]) || 1, py = v => (H - B - v / hi * (H - T - B)).toFixed(1);
    const line = (t, c) => t.moved && t.last ? `<path class="${c}" d="${t.moved.slice(1).map((v, i) => `${i ? 'L' : 'M'}${px(i + 1)},${py(v)}`).join(' ')}"/>` : '';
    const dot = (t, r, color) => t.moved && t.last ? `<circle cx="${px(t.last)}" cy="${py(t.moved[t.last])}" r="${r}" fill="var(${color})"/>` : '';
    chart.innerHTML = `<svg class="mc-bands-svg" viewBox="0 0 ${W} ${H}" aria-hidden="true"><line class="mc-band-axis" x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}"/>`
      + (f.split !== null ? `<line class="knob-split" x1="${px(f.split)}" y1="${T}" x2="${px(f.split)}" y2="${H - B}"/>` : '')
      + line(f.a, 'knob-before') + line(f.b, 'mc-band-median') + dot(f.a, 2.5, '--text-dim') + dot(f.b, 3, '--accent')
      + `<text class="mc-band-tick" x="${L - 5}" y="${T + 7}" text-anchor="end">${fmtStat(hi)}</text><text class="mc-band-tick" x="${L - 5}" y="${H - B}" text-anchor="end">0</text>`
      + `<line class="knob-cursor" y1="${T}" y2="${H - B}" visibility="hidden"/></svg>`;
    this._showStep();
  }

  // One cursor on both charts: the step pointed at in either, else the one stayed on.
  _showStep() {
    const k = this._knob, $ = i => document.getElementById(i), f = k?.flow, on = k && this._flowOn();
    this._showMarks();
    if (k) this._showTrail();
    this._showDock();
    if (k && this._counted().by === 'step') this._drawMeters();
    const at = !k?.view ? null : on ? this._lookedAt() : k.held ?? (k.point ? null : k.at ?? null), step = at === null ? null : Math.min(at, k.view.last), waiting = !f || f.key !== k.flowKey;
    for (const l of document.querySelectorAll('#knob .knob-cursor')) {
      l.setAttribute('visibility', step === null ? 'hidden' : 'visible');
      if (step !== null) for (const x of ['x1', 'x2']) l.setAttribute(x, k.view.px(step));
    }
    if (!on) return;
    const n = this.diagram.nodes.get(k.watch), turned = f && f.a !== f.b, both = read => (turned ? `${read(f.a)} → ${read(f.b)}` : read(f.a));
    const word = v => ({ absent: 'no wire', reset: 'at reset', ended: 'ended' })[v] ?? fmtStat(v);
    const said = [waiting ? 'Measuring' : f.from === null ? 'No such wire' : `Moved ${fmtStat(f.from)}${turned ? ` → ${fmtStat(f.to)}` : ''} by step ${turned && f.a.last !== f.b.last ? both(t => t.last) : f.a.last}`];
    if (!waiting && step !== null) {
      said.push(`Step ${step}: ${both(t => word(flowAt(t, step)))}`);
      if (n) said.push(`${n.label || n.type} ${both(t => (step > t.last ? 'ended' : fmtStat(t.values.get(n.id)[step])))}`);
    }
    $('knob-flow').classList.toggle('waiting', waiting);
    $('knob-flow').setAttribute('aria-busy', String(waiting));
    const chart = $('knob-flow-chart');
    $('knob-flow-said').setAttribute('aria-live', document.activeElement === chart || k.hover != null || k.point ? 'off' : 'polite');   // the chart itself says it then
    this._sayKnob(said, 'knob-flow-said');
    chart.setAttribute('aria-valuemax', String(k.view?.last ?? 0));
    chart.setAttribute('aria-valuenow', String(step ?? k.view?.last ?? 0));
    chart.setAttribute('aria-valuetext', said.join(', '));
    this._write($('knob-first'), waiting ? 'First difference' : f.split === null ? (f.from === null ? 'First difference' : 'No difference') : `First difference: ${f.split}`);
    $('knob-first').disabled = waiting || f.split === null;
    $('knob-back').disabled = !k.jumps.length;
  }

  // ── Map ──
  _mapOn() { return document.getElementById('knob-map-on').getAttribute('aria-pressed') === 'true'; }

  // What a number field asks of a knob: whole units, except on a wire.
  _typed(k, field) {
    const v = field.valueAsNumber;
    if (!isFinite(v)) return k.start;
    return Math.max(k.min, k.key === 'chance' ? Math.min(100, v) : this.diagram.nodes.has(k.id) ? Math.round(v) : v);
  }

  // Everything else that can be turned. It starts on the one on the slider before this one if that is
  // turned, else the last one turned, else the one used last time, else one close by.
  _listTwo() {
    const k = this._knob, d = this.diagram, $ = i => document.getElementById(i);
    $('knob-map').hidden = !this._mapOn();
    if (!this._mapOn()) { k.two = null; return; }
    const all = this._sorted([...k.all.values()].filter(x => x.id !== k.id || x.key !== k.key));
    const c = d.connections.get(k.id), is = x => all.find(y => x && y.id === x.id && y.key === x.key), at = id => all.find(x => x.id === id);
    const turned = this._tried(k), knob = is(k.two) || is(turned.find(t => k.prev && this._knobRef(t) === this._knobRef(k.prev))) || is(turned.at(-1)) || is(k.prev) || is(this._knobTwo) || at(k.id) || at(c?.targetId) || at(c?.sourceId) || all[0];
    k.two = knob ? { ...knob, start: knob.value, value: k.tried.get(this._knobRef(knob))?.value ?? knob.value } : null;
    $('knob-two').replaceChildren(...(all.length ? all.map(x => new Option(`${x.name}, ${x.label}`, `${x.id} ${x.key}`, false, x === knob)) : [new Option('Nothing else to turn', '')]));
    this._showTwo();
  }

  _showTwo() {
    const t = this._knob.two, $ = i => document.getElementById(i);
    for (const i of ['knob-two', 'knob-start2', 'knob-value2']) $(i).disabled = !t;
    this._write($('knob-start2'), t ? fmtStat(t.start) : '');
    $('knob-start2').title = t ? `Back to ${fmtStat(t.start)}` : '';
    $('knob-start2').setAttribute('aria-label', $('knob-start2').title);
    this._fillKnob('knob-value2', t);
  }

  // A number being typed is left alone, unless the field is now for another setting or value.
  _fillKnob(id, x) {
    const field = id.nodeType ? id : document.getElementById(id), of = x ? `${this._knobRef(x)} ${x.value}` : '';
    if (document.activeElement !== field || field.dataset.of !== of) field.value = x ? String(x.value) : '';
    field.dataset.of = of;
  }

  // The values around both knobs. They stay while the turned ones are among them.
  _setMap(steps) {
    const k = this._knob, t = k.two;
    if (!t) { k.map = k.cell = null; return this._drawMap(); }
    const axes = this._mapAxes(steps, k, t), key = [axes, ...this._tried(k, t).map(x => [x.id, x.key, x.value])].join(), same = k.map?.axes === axes;
    // Other held values give other runs, at the same places.
    if (k.map?.key !== key) { k.map = { key, axes, cols: same ? k.map.cols : [], rows: same ? k.map.rows : [], runs: new Map() }; k.cell = null; }
    const m = k.map, near = (old, x, value, start) => { if (old.includes(value)) return old; const own = knobNear({ ...x, value: start }); return own.includes(value) ? own : knobNear({ ...x, value: start }, value); };
    m.cols = near(m.cols, k, k.value, k.start); m.rows = near(m.rows, t, t.value, t.start);
    for (const c of m.runs.keys()) { const [v, w] = c.split(',').map(Number); if (!m.cols.includes(v) || !m.rows.includes(w)) m.runs.delete(c); }
    if (k.cell && !(m.cols.includes(k.cell[0]) && m.rows.includes(k.cell[1]))) k.cell = null;
    this._drawMap();
  }

  _mapAxes(steps, a, b) { return [this._knob.modelKey, steps, a.id, a.key, b.id, b.key].join(); }

  _cellRun(v, w) { return this._knob.map?.runs.get([v, w].join()); }
  _cellRuns() { const { cols, rows } = this._knob.map; return rows.flatMap(w => cols.map(v => this._cellRun(v, w))).filter(Boolean); }

  _bindMap() {
    const $ = i => document.getElementById(i), grid = $('knob-grid'), turn = () => { this._showTwo(); this._showKnob(); this._playKnob(); };
    const cellOf = e => { const c = e.target.closest?.('td'); return c && this._knob?.map ? [this._knob.map.cols[c.cellIndex - 1], this._knob.map.rows[c.parentNode.rowIndex - 1]] : null; };
    const look = c => { const k = this._knob; if (!k || String(k.cell) === String(c)) return; k.cell = c; this._pointKnob(null); this._showCell(); };
    const take = c => { const k = this._knob; if (!c || !k?.two) return; k.cell = null; this._turnTo(k, c[0]); this._turnTo(k.two, c[1]); turn(); };
    $('knob-map-on').onclick = () => {
      $('knob-map-on').setAttribute('aria-pressed', String(!this._mapOn()));
      this._refreshKnob();
      if (this._mapOn()) $('knob-map').scrollIntoView({ block: 'nearest' });
    };
    $('knob-two').onchange = () => { const [id, key] = $('knob-two').value.split(' '); this._knobTwo = this._knob.two = { id, key }; this._refreshKnob(); };
    $('knob-start2').onclick = () => { const t = this._knob.two; this._turnTo(t, t.start); turn(); };
    $('knob-value2').onchange = () => { const t = this._knob?.two; if (!t) return; this._turnTo(t, this._typed(t, $('knob-value2'))); $('knob-value2').value = String(t.value); turn(); };
    // Pointing tries a pair, a click or Enter turns both knobs to it. Leaving puts it back.
    grid.onpointermove = e => look(cellOf(e));
    grid.onpointerleave = grid.onpointercancel = grid.onblur = () => look(null);
    grid.onclick = e => take(cellOf(e));
    grid.onkeydown = e => {
      const k = this._knob, held = e.ctrlKey || e.metaKey || e.altKey, go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      // Kept from the canvas as on the charts above.
      if (e.key === 'Escape' || e.key === 'Tab' || (held && !go && e.key !== 'Delete' && e.key !== 'Backspace')) return;
      e.stopPropagation();
      if (e.key === 'Backspace') e.preventDefault();
      if (held || !k?.two || (!go && e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      const [v, w] = k.cell || [k.value, k.two.value], { cols, rows } = k.map, step = (list, x, by) => list[Math.max(0, Math.min(list.length - 1, list.indexOf(x) + by))];
      if (go) look([step(cols, v, go[0]), step(rows, w, go[1])]); else take(k.cell);
    };
  }

  // What each pair ends at. A line between two cells: those runs differ at some step. No line: they
  // are the same run for the watched node, so the knob did nothing to it there.
  _drawMap() {
    const k = this._knob, grid = document.getElementById('knob-grid'), { map: m, two: t, watch } = k;
    if (!t || !m) { grid.replaceChildren(); return this._showCell(); }
    const shape = [m.key, m.cols, m.rows].join('|');
    if (grid.dataset.shape !== shape || !grid.rows.length) {
      const row = (tag, list) => { const tr = document.createElement('tr'); tr.setAttribute('role', 'row'); tr.append(...list.map((v, i) => Object.assign(document.createElement(i ? tag : 'th'), { textContent: v }))); return tr; };
      grid.replaceChildren(document.createElement('caption'), row('th', ['', ...m.cols.map(fmtStat)]), ...m.rows.map(w => row('td', [fmtStat(w), ...m.cols.map(() => '')])));
      [...grid.rows].forEach((tr, y) => [...tr.cells].forEach((c, x) => { c.setAttribute('role', !y ? 'columnheader' : x ? 'gridcell' : 'rowheader'); if (y && x) c.id = `knob-cell-${x}-${y}`; }));
      grid.dataset.shape = shape;
    }
    const run = (x, y) => { const r = this._cellRun(m.cols[x], m.rows[y]); return r?.values.has(watch) ? r : null; }, end = r => r.values.get(watch)[r.last];
    const ends = this._cellRuns().filter(r => r.values.has(watch)).map(end).filter(isFinite), lo = Math.min(...ends), hi = Math.max(...ends), names = this._axes(), held = this._tried(k, t).length;
    grid.caption.textContent = `→ ${names[0]}  ↓ ${names[1]}`;
    m.rows.forEach((w, y) => m.cols.forEach((v, x) => {
      const c = grid.rows[y + 1].cells[x + 1], r = run(x, y), right = run(x + 1, y), below = run(x, y + 1);
      this._write(c, r ? fmtStat(end(r)) : '');
      c.style.setProperty('--heat', r && hi > lo && isFinite(end(r)) ? `${Math.round((end(r) - lo) / (hi - lo) * 34)}%` : '0%');
      c.classList.toggle('edge-x', !!(r && right && !samePath(r, right, watch)));
      c.classList.toggle('edge-y', !!(r && below && !samePath(r, below, watch)));
      c.classList.toggle('own', !held && v === k.start && w === t.start);   // the model as it is
      c.setAttribute('aria-selected', String(v === k.value && w === t.value));
      c.setAttribute('aria-label', `${names[0]} ${fmtStat(v)}, ${names[1]} ${fmtStat(w)}: ${r ? fmtStat(end(r)) : 'not played yet'}`);
    }));
    this._showCell();
  }

  // What the two knobs are called next to each other: the setting, or the item where both have the same.
  _axes() {
    const k = this._knob, one = document.getElementById('knob-key').selectedOptions[0]?.text, two = k.two.label;
    return one === two ? [document.getElementById('knob-name').textContent, k.two.name] : [one, two];
  }

  // The pair pointed at, else the one turned to: where it ends, and whether each knob does anything there.
  _showCell() {
    const k = this._knob, m = k?.map, grid = document.getElementById('knob-grid');
    for (const c of grid.querySelectorAll('.at')) c.classList.remove('at');
    if (!m) { this._sayKnob(this._mapOn() ? ['Nothing else to turn'] : [''], 'knob-map-said'); return; }
    const [v, w] = k.cell || [k.value, k.two.value], x = m.cols.indexOf(v), y = m.rows.indexOf(w), at = grid.rows[y + 1]?.cells[x + 1], r = this._cellRun(v, w), n = this.diagram.nodes.get(k.watch), names = this._axes();
    if (k.cell) at?.classList.add('at');
    if (at) grid.setAttribute('aria-activedescendant', at.id);
    const said = [`${names[0]} ${fmtStat(v)}, ${names[1]} ${fmtStat(w)}`], done = this._cellRuns().length, all = m.cols.length * m.rows.length;
    if (r?.values.has(k.watch) && n) said.push(`${n.label || n.type} ${fmtStat(r.values.get(k.watch)[r.last])} at step ${r.last}`);
    const line = (name, list, runs) => {
      if (list.length < 2 || runs.some(t => !t?.values.has(k.watch))) return;
      const ways = runs.filter((t, i) => !runs.slice(0, i).some(u => samePath(t, u, k.watch))).length;
      said.push(`${name} ${fmtStat(list[0])} to ${fmtStat(list.at(-1))}: ${ways === 1 ? 'no difference' : `${ways} different runs`}`);
    };
    line(names[0], m.cols, m.cols.map(c => this._cellRun(c, w)));
    line(names[1], m.rows, m.rows.map(q => this._cellRun(v, q)));
    if (done < all) said.push(`Runs ${done}/${all}`);
    grid.setAttribute('aria-busy', String(done < all));
    document.getElementById('knob-map-said').setAttribute('aria-live', document.activeElement === grid || k.cell || done < all ? 'off' : 'polite');   // the cell itself says it then
    this._sayKnob(said, 'knob-map-said');
  }

  // Keep it: the preview ran from a reset, so the canvas goes back to one too.
  _applyKnob() {
    const k = this._knob, ran = this.engine.step, tried = this._tried();
    if (!tried.length) return;
    const said = tried.length > 2 ? [`${tried.length} settings changed`] : tried.map(t => { const x = k.all.get(this._knobRef(t)); return `${x.name}: ${x.label} is now ${fmtStat(t.value)}`; });
    for (const t of tried) turnKnob(this.diagram, t, t.value);
    k.tried.clear(); k.put = null; k.past = [];
    this._noteAs();
    document.getElementById('btn-reset').click();
    this._renderProps();
    this._commit();
    this._toast(`${said.join('. ')}${ran ? '. Run back at step 0' : ''}`);
    if (k.trail.stops.length) this._sayTrail('Undo in the toolbar makes the earlier stops work again');
    document.getElementById('knob-range').focus();
  }
}
App._mixin(AppKnob);
