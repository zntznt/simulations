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
// What else changed looks past the mixer after one turn, a few settings at a time, and only when asked.
// Undo of what was turned, and the stops to go back to, are in app-trail.js.

const boundaryEvidence = new WeakMap();

function boundaryMidpoint(key, {lo,hi}) {
  const mid = lo + (hi-lo)/2;
  const candidate = WIRE_KNOBS.includes(key) ? Number(mid.toPrecision(12)) : Math.floor(mid);
  return candidate > lo && candidate < hi ? candidate : null;
}

function narrowBoundary(bracket, mid, delta) {
  return !!delta === !!bracket.a ? {...bracket,lo:mid,a:delta} : {...bracket,hi:mid,b:delta};
}

function sameFindingPath(values, saved) {
  return values.length === saved.length && saved.every((v, i) => readsSame(v, values[i]));
}

class AppKnob {
  // Open on a wire or node, or move the open knob to it. The watched node stays put.
  _openKnob(id, following = false, initial = {}) {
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
    if (k.id !== id) { if (k.id) k.prev = { id: k.id, key: k.key }; k.id = id; k.key = initial.key ?? null; }
    if (initial.watch) k.watch = initial.watch;
    this._refreshKnob();
    if (!k.watch) this._watchFrom(id);
    this._syncWide();
    // Phone: the sheet with this item's settings would cover it.
    if (!this._activeFeature) document.body.classList.remove('props-open');
    this._syncPropsInert();
    if (!following) this._focusRange();   // picking on the canvas keeps the keyboard there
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
    this._comparisonView.close();
    this._knobWatch = k.watch;
    this._knobPut = { doc: k.doc, list: this._tried(k).length ? [...k.tried.values()] : k.put };
    this._knobPins = { doc: k.doc, pins: k.pins };
    this._lastTry = k.id;
    this._knob = null;
    this._drawPatch();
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
    this._comparisonView = new ComparisonView(this, document.getElementById('diagrams'));
    this._comparisonView.bind();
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
    for (const b of $('listen-metrics').children) b.onclick = () => this._selectMeasure(b.dataset.measure);
    $('knob-watch').onchange = () => this._watch($('knob-watch').value);
    // Picked by name it can be anywhere: the workspace shows it.
    $('knob-watch').addEventListener('change', () => { if (this._fieldOn()) this._showWorked(); });
    $('knob-marks').onclick = () => { $('knob-marks').setAttribute('aria-pressed', String(!this._marksOn())); this._showMarks(); this._showTrail(); };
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
    this._bindDiscovery();
    this._bindFlow();
    this._bindMap();
    this._bindTrail();
    this._bindLens();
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
    chart.onpointerleave = () => {
      // Scrolling the map under a stationary mouse can dispatch leave
      // between arrow presses. Only a real pointer sample takes over.
      if (this._knob?.point?.keyboard && document.activeElement === chart) return;
      off();
      chart.onpointercancel();
    };
    $('knob').onpointermove = e => { stay(); if (!chart.contains(e.target) && !e.target.closest('.knob-corner, #knob-trail, .field-read') && this._knob?.held != null) rest = setTimeout(() => { rest = 0; if (this._knob) { this._knob.held = null; this._showStep(); } }, 500); };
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
      stay();   // A pending mouse-rest timeout must not release the keyboard's step on Tab.
      if (!go) take(); else if (k?.after) { k.hover = null; this._pointKnob(this._knobStep(...go)); }
    };
    $('knob').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); if (this._activeLens()) this._leaveLens(); else if (this._wide) this._setWide(false); else if (!this._pocket) this._closeKnob(); else if (this._pocketPane !== 'play') this._pocketTo('play'); else this._leavePocket(); } });
    this._bindPocket();
    $('knob-wide').onclick = () => this._setWide(!this._wide);
    $('knob-take').onclick = () => { const { watch } = this._knob; this._openKnob(watch); this._selectKnob(); };
    // The mouse can point while the keyboard is on the canvas, so the first Escape is caught anywhere.
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !this._activeLens() && (this._knob?.point || this._knob?.hover != null || this._knob?.cell || this._knob?.peek)) { e.stopPropagation(); this._knob.hover = this._knob.held = this._knob.cell = this._knob.peek = null; this._drawKnob(); this._pointKnob(null); this._showCell(); } }, true);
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
    if (k.doc !== this._doc) { k.doc = this._doc; k.tried.clear(); k.pins.clear(); k.put = null; this.renderer.setMarks(null); Object.assign(k, { past: [], jumps: [], drag: null, trail: this._trailOf(), trailSaid: '' }); this._noteAs(); this._sayTrail(''); }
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
    const base = structuredClone(d.toJSON());
    base.seed ||= 'try';
    const key = modelKey(base) + base.seed;
    if (k.lens && (key !== k.lens.model || k.watch !== k.lens.watch)) this._dismissLens();
    if (key !== k.modelKey) k.inspections = null;
    if (d.nodes.get(k.watch)?.type !== NodeType.QUEUE) k.measure = '';
    if (key !== k.modelKey && k.routes?.length) this._patchSet([]);
    this._listWires();
    this._listTwo();
    if (key !== k.modelKey) { k.routeTargets = k.routeTable = null; k.base = base; k.modelKey = key; k.before = null; this._sayTrail(''); }
    this._showKnob();
    this._playKnob();
  }

  _showKnob() {
    const k = this._knob, $ = i => document.getElementById(i), range = $('knob-range');
    this._scaleTo(range, k, k.start, k.value);
    this._fillKnob('knob-value', k);
    this._write($('knob-start'), this._knobText(k,k.start,true));
    $('knob-start').title = `Back to ${this._knobText(k,k.start)}`;
    $('knob-start').setAttribute('aria-label', $('knob-start').title);
    $('knob-apply').disabled = !k.tried.size || !!k.routeKey;
    $('knob-apply').title = k.routeKey ? 'Preview only. Restore the links to apply numeric settings.' : 'Apply numeric settings and reset';
    this._write($('knob-put'), k.routeKey ? 'Reset values' : 'All back');
    this._showHeld();
    this._showMoves();
    this._showTake();
    this._listAny();
    this._syncDiscovery();
  }

  _knobText(x, value, compact = false) {
    if (value === 0 && (x?.key === 'maxLine' || x?.key === 'patience')) return compact ? '∞' : 'no limit';
    return fmtStat(value);
  }

  _scaleTo(range, x, start, value) {
    if (value === 0 && ['maxLine','patience'].includes(x.key)) range.setAttribute('aria-valuetext', 'No limit');
    else range.removeAttribute('aria-valuetext');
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
    return (this._fieldOn() ? this._strips([...k.pins.keys(), ...turned]) : [...k.pins.keys(), ...turned]).map(ref => k.all.get(ref));
  }

  // A name puts it on the slider. The cross puts a turned one back, and takes away one that is not turned.
  // Rows stay the same elements while their settings do: a press can end a number being typed.
  _showHeld() {
    const k = this._knob, $ = i => document.getElementById(i), list = $('knob-held-list'), box = $('knob-held'), mixed = this._mixed(), had = box.contains(document.activeElement);
    const old = new Map([...list.children].map(li => [li.dataset.ref, li])), rows = mixed.map(x => old.get(this._knobRef(x)) || this._heldRow(this._knobRef(x)));
    for (const li of old.values()) if (!rows.includes(li)) li.remove();
    rows.forEach((li, i) => { if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null); });
    mixed.forEach((x, i) => {
      const ref = this._knobRef(x), t = k.tried.get(ref), text = `${x.name}, ${x.label}`, off = t ? `Back to ${this._knobText(x,x.value)}` : 'Remove', pick = rows[i].firstChild, cross = rows[i].lastChild;
      const label = pick.children[0];
      if (label.textContent !== text) {
        label.className = 'strip-name';
        label.replaceChildren(...[x.name, `, ${x.label}`].map(t => Object.assign(document.createElement('span'), { textContent: t })));
        label.title = text;
      }
      this._write(pick.children[1], `${this._knobText(x,x.value,true)}${t ? ` → ${this._knobText(x,t.value,true)}` : ''}`);
      cross.title = off;
      cross.setAttribute('aria-label', `${text}: ${off}`);
      rows[i].classList.toggle('at', ref === this._knobRef(k));
      if (this._fieldOn()) this._showStrip(rows[i], x, t?.value ?? x.value);
    });
    if (!mixed.some(x => this._knobRef(x) === k.peek)) k.peek = null;
    const pinned = k.pins.has(this._knobRef(k));
    $('knob-pin').setAttribute('aria-pressed', String(pinned));
    $('field-pin').setAttribute('aria-pressed', String(pinned));
    this._write($('field-pin'),pinned ? 'Pinned' : 'Pin strip');
    $('field-pin').title = pinned ? 'Unpin from Mixer' : 'Keep this strip in Mixer when you tune another setting';
    $('knob-put').hidden = !mixed.length || !k.tried.size;
    $('knob-bring').hidden = !k.put;
    $('knob-held-said').textContent = mixed.length || this._fieldOn() ? 'Mixer' : k.put ? `${k.put.length} put back` : '';
    $('knob-add').hidden = !mixed.length && !this._fieldOn();
    box.hidden = !mixed.length && !k.put && !this._fieldOn();
    // The menu has the rest. Not while turning: a large model has thousands.
    const rest = mixed.map(x => this._knobRef(x)).sort().join();
    if ((mixed.length || this._fieldOn()) && (k.rest !== rest || k.restOf !== k.all)) {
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
    li.append(pick, ...(this._fieldOn() ? [this._strip(ref), this._nearStrip(ref)] : []), off);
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
  _reading(run, id = this._knob.watch) {
    const k = this._knob;
    return traceSeries(run, id, id === k.watch ? k.measure : '');
  }

  _readingName(id = this._knob.watch, measure = this._knob.measure) {
    const node = this.diagram.nodes.get(id), name = node?.label || node?.type || '';
    return !measure || id !== this._knob.watch ? name : name + (measure === 'balked' ? ' · Turned away' : ' · Gave up');
  }

  _showMeasures() {
    const k = this._knob, box = document.getElementById('listen-metrics');
    box.hidden = this.diagram.nodes.get(k.watch)?.type !== NodeType.QUEUE;
    if (box.hidden) return;
    const ready = this._played(), a = k.before, b = k.after;
    const step = this._lookedAt() ?? (ready ? Math.min(a.last,b.last) : 0);
    box.setAttribute('aria-label', ready ? 'Queue measures, model to trial at step ' + step : 'Measuring queue');
    for (const button of box.children) {
      const key = button.dataset.measure;
      const read = run => {
        const v = traceSeries(run,k.watch,key)?.[step];
        return Number.isFinite(v) ? fmtStat(v) : step > run.last ? 'Ended' : 'n/a';
      };
      const text = ready ? read(a) + ' → ' + read(b) : '…';
      this._write(button.firstElementChild,text);
      button.setAttribute('aria-pressed',String(key === (k.measure || '')));
      button.title = button.firstChild.textContent + ' · step ' + step + ' · ' + text;
      button.disabled = !ready;
    }
  }

  // Park inspections, not copies of runs. A new grid may have different
  // coordinates even when the two settings have the same names.
  _selectMeasure(measure) {
    const k = this._knob;
    if (!k || !this._played() || measure === (k.measure || '') ||
        this.diagram.nodes.get(k.watch)?.type !== NodeType.QUEUE) return;
    const parked = k.inspections ||= new Map();
    if (this._activeLens() && k.map) parked.set(k.measure || '', {
      lens:k.lens, byPath:k.byPath, lensB:k.lensB, lensOpenedMap:k.lensOpenedMap,
      inspect:k.inspect, gridKey:k.map.key, cols:k.map.cols, rows:k.map.rows
    });
    else parked.delete(k.measure || '');
    this._clearLoop();
    k.lens = k.lensB = k.inspect = k.cell = k.lensProbe = k.lensCursor = k.lensReturn = k.point = null;
    k.lensSide = k.lensHold = k.lensShift = '';
    k.lensIntervals = k.byPath = false;
    k.counterRow = null;
    k.measure = measure;
    const saved = parked.get(measure);
    if (saved && this._mapOn() && this._keptReadings().includes(saved.lens)) {
      const {lens, byPath, lensB, lensOpenedMap, gridKey, cols, rows, inspect} = saved;
      Object.assign(k,{lens, byPath, lensB, lensOpenedMap});
      if (k.map?.key === gridKey && k.map.cols === cols && k.map.rows === rows) k.cell = k.inspect = inspect;
    }
    this._drawKnob();
    this._showTrail();
    this._announce(this._readingName());
  }

  // A source without a limit always reads the same.
  _canWatch(n) { return n.type !== NodeType.SOURCE || n.limited; }

  // Only what is looked at: the knob, the step, the map and what is turned stay.
  _watch(id) {
    if (id !== this._knob.watch) { this._knob.measure = ''; this._knob.inspections = null; }
    if (this._knob.lens && id !== this._knob.watch) {
      this._dismissLens();
      this._knob.watch = id;
      this._refreshKnob();
    }
    this._knob.watch = document.getElementById('knob-watch').value = id; this._rewatch(); this._showTake(); }

  // A mark was clicked. One for several nodes, on a folded group, goes to the next of them each time.
  _watchMark(ids) {
    // A number typed and not yet entered counts, as with a click anywhere else.
    const field = document.activeElement;
    if (field.type === 'number' && field.closest('#knob')) { field.blur(); field.focus(); }
    const id = ids[(ids.indexOf(this._knob.lensProbe || this._knob.watch) + 1) % ids.length], n = this.diagram.nodes.get(id);
    if (this._fieldOn() && this._followComparison(id)) return;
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
    this._syncDiscovery();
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
    if (this._fieldOn()) Object.assign(next, { watched: null, wired: null, turned: false, gaps: next.gaps && (k.folded?.of === next.gaps ? k.folded.gaps : (k.folded = { of: next.gaps, gaps: new Map([...next.gaps].filter(([id]) => R.isHidden(id))) }).gaps) });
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
    const k = this._knob, ref = this._knobRef(x), others = this._tried(x), base = [k.modelKey, steps, this._slim(steps) && k.watch].join(), key = (k.routeKey || '') + others.map(t => [t.id, t.key, t.value]).join();
    let m = k.meters.get(ref);
    if (m?.base !== base) k.meters.set(ref, m = { base, points: knobSamples(x), was: new Map() });
    if (m.key !== key) Object.assign(m, { key, now: others.length || k.routeKey ? new Map() : m.was });
    return m;
  }

  // Long runs of large models keep only what is watched, and are played again when that changes.
  _slim(steps) { return this.diagram.nodes.size * (steps + 1) > 20000; }

  _rewatch() { this._showMarks(); this._drawKnob(); if (this._mixed().length && this._slim(this._mcNum('knob-steps', 1, 1000, 50))) this._playKnob(); }

  // How many of its runs are not the same for the watched node, or null until all are played.
  _ways(m, runs) {
    const { watch } = this._knob;
    if (runs.size < m.points.length) return null;
    const { by, step } = this._counted(), of = [watch, this._knob.measure, by, step].join();
    if (runs.of !== of) {
      const all = [...runs.values()];
      if (!all.every(t => t.values.has(watch))) return null;
      // A run that ended before the step has no reading there.
      const read = t => by === 'step' && step > t.last ? 'ended' : this._reading(t)[by === 'step' ? step : t.last], same = by === 'path' ? (t, u) => samePath(t, u, watch, this._knob.measure) : (t, u) => read(t) === read(u) || (t.last >= step && u.last >= step && readsSame(read(t), read(u)));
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
    const cards = document.getElementById('knob-held-list').children;
    const field = this._fieldOn(), impacts = field && this._mixImpacts(cards);
    for (const li of cards) {
      const m = k.meters.get(li.dataset.ref), [lights, text] = li.querySelector('.knob-meter').children;
      if (!m) continue;
      const now = this._ways(m, m.now), was = this._ways(m, m.was), said = this._meterSays(m);
      li.querySelector('.knob-meter').classList.toggle('waiting', now === null);
      this._write(text, said);
      if (field) this._showNearStrip(li, m, now !== null && this._played(), impacts.get(li.dataset.ref));
      if (lights.children.length !== m.points.length - 1) lights.replaceChildren(...m.points.slice(1).map(() => document.createElement('i')));
      if (now !== null) [...lights.children].forEach((i, at) => { i.className = `${at < now - 1 ? 'on' : ''}${at < was - 1 ? ' was' : ''}`; });
    }
  }

  // What is said while a meter is pointed at: the values played and where they left the watched node.
  _peekSays() {
    const k = this._knob, x = k.all.get(k.peek), m = k.meters.get(k.peek), runs = [...m.now.values()].filter(t => t.values.has(k.watch)), ends = runs.map(t => this._reading(t)[t.last]).filter(isFinite), lasts = new Set(runs.map(t => t.last));
    const lo = Math.min(...ends), hi = Math.max(...ends), said = [`${x.label} ${m.points.length > 1 ? `${fmtStat(m.points[0])} to ${fmtStat(m.points.at(-1))}, ${m.points.length} values` : fmtStat(m.points[0])}`];
    if (ends.length) said.push(`${this._readingName()} ${fmtStat(lo)}${sameReading(lo, hi) ? '' : ` to ${fmtStat(hi)}`} at ${lasts.size > 1 ? 'the end' : `step ${[...lasts][0]}`}`);
    return [...said, this._meterSays(m)];
  }

  // ── What else changed ──
  // After one setting was turned: which of the others, not in the mixer, now do something else to the watched node.
  // k.turnBase is what was turned after the last edit, k.turn the edit itself if it was of one setting. A drag is one
  // edit. k.discovery has what was measured for it, and goes with the first move away, so a run still on its way is
  // not taken for one of the same value reached again.
  _syncDiscovery() {
    const k = this._knob;
    if (k) {
      const from = k.turnBase;
      if (!from || from.doc !== k.doc || from.model !== k.modelKey || k.routeKey) {
        Object.assign(k, { turnBase: { doc: k.doc, model: k.modelKey, tried: new Map(k.tried) }, turn: null, discovery: null, discoverBack: null });
      } else if (!sameTurns(from.tried, k.tried)) {
        k.discovery = null;
        if (!k.drag) {
          const after = new Map(k.tried), changed = [...new Set([...from.tried.keys(), ...after.keys()])].filter(ref => from.tried.get(ref)?.value !== after.get(ref)?.value);
          k.turn = changed.length === 1 ? { source: changed[0], before: from.tried, after } : null;
          k.turnBase = { ...from, tried: after };
        }
      }
      if (k.discovery && k.discovery.scope !== this._discoveryScope()) k.discovery = null;
      if (!this._mapOn()) k.discoverBack = null;
    }
    this._showDiscovery();
  }

  // A step pointed at in passing is not in it, only the one stayed on.
  _discoveryScope() {
    const k = this._knob, { by } = this._counted();
    return JSON.stringify([k.steps, k.watch, k.measure || '', by, by === 'step' ? k.at ?? null : null, this._fieldOn()]);
  }

  _canDiscover() { const k = this._knob; return !!(k?.turn && !k.routeKey && !k.drag && this._played()); }

  // The next four settings. Each is its own range played before and after the turn.
  async _scanDiscovery() {
    const k = this._knob;
    if (!this._canDiscover() || k.discovery?.busy) return;
    if (this._counted().by === 'step') this._stayAt(k.at ?? null);   // measured at that step, not at one the mouse left
    const { by, step } = this._counted(), { turn } = k;
    if (k.discovery && k.discovery.step !== step) k.discovery = null;
    const d = k.discovery ||= { scope: this._discoveryScope(), by, step, turn, refs: this._discoverable(k, turn.source), checked: 0, missed: 0, results: [] };
    const refs = d.refs.slice(d.checked, d.checked + 4);
    if (!refs.length) return this._showDiscovery();
    const job = d.busy = {}, stale = () => this._knob !== k || k.discovery !== d || d.busy !== job || (by === 'step' && this._counted().step !== step);
    d.failed = false;
    this._showDiscovery();
    let rows = null;
    try { rows = await this._discoverGroup(k, turn, refs, stale); } catch (e) { /* said as not measured */ }
    const current = !stale();
    if (d.busy === job) d.busy = null;
    if (rows && current) {
      const read = rows.filter(r => r.before !== null && r.after !== null);
      d.checked += refs.length;
      d.missed += refs.length - read.length;
      d.results.push(...read.filter(r => r.before !== r.after || r.lost.length || r.gained.length));
    } else d.failed = true;
    if (this._knob === k && k.discovery === d) this._showDiscovery();
  }

  _showDiscovery() {
    const k = this._knob, $ = i => document.getElementById(i), box = $('knob-discover');
    if (!box) return;
    const d = k?.discovery, back = k?.discoverBack, scan = $('discover-scan'), list = $('discover-results'), had = box.contains(document.activeElement);
    // The compact panel grows upwards. Reserve the scan row outside the
    // optional mixer so a first turn doesn't move the slider under the pointer.
    const held = $('knob-held'), field = this._fieldOn();
    if (field && box.parentNode !== held) $('knob-held-list').before(box);
    if (!field && box.parentNode !== $('knob-actions')) $('knob-actions').append(box);
    box.hidden = !k || !!k.routeKey || (field && !k.turn && !back);
    const total = d?.refs.length, left = d ? total - d.checked : 1;
    scan.hidden = field && !k?.turn;
    scan.title = k?.turn ? `After ${this._turnSays(k.turn.before, k.turn.after)}. Checks settings outside the Mixer, four at a time` : '';
    scan.setAttribute('aria-busy', String(!!d?.busy));
    scan.setAttribute('aria-disabled', String(!this._canDiscover() || !!d?.busy || !left));
    this._write(scan, !d?.checked ? 'What else changed?' : left ? `Check next ${Math.min(4, left)}` : 'All checked');
    this._write($('discover-status'), !d ? '' : !total ? 'Nothing else to check' : d.busy ? `Checking ${d.checked + 1} to ${Math.min(total, d.checked + 4)} of ${total}`
      : `${d.failed ? 'Not measured, try again. ' : ''}${d.checked}/${total} checked · ${d.results.length} changed${d.missed ? ` · ${d.missed} incomplete` : ''}`);
    // Results are only added to, so the one with the keyboard on it stays the same element.
    const rows = d?.results || [];
    let same = 0;
    while (same < rows.length && list.children[same]?.result === rows[same]) same++;
    while (list.children.length > same) list.lastChild.remove();
    if (rows.length > same) {
      list.append(...rows.slice(same).map(r => this._discoveryHit(r, d)));
      // Bring the new group into the strip, without moving the canvas or keyboard focus.
      if (!list.contains(document.activeElement)) list.scrollLeft += list.children[same].getBoundingClientRect().left - list.getBoundingClientRect().left;
    }
    for (const b of list.children) b.setAttribute('aria-current', String(back?.discovery === d && back.ref === b.dataset.ref));
    $('discover-back').hidden = !back;
    // The nodes these settings are on. A setting of a wire counts for the node it comes from.
    const owner = ref => { const { id } = k.all.get(ref); return this.diagram.connections.get(id)?.sourceId ?? id; };
    const ids = box.hidden || this._runShown ? [] : [...new Set(rows.filter(r => k.all.has(r.ref)).map(r => owner(r.ref)))], cue = ids.join();
    if (cue !== (this._discoveryCue || '')) {
      this._discoveryCue = cue;
      document.dispatchEvent(new CustomEvent('field-discovery', { detail: ids }));
    }
    if (had && k && !(box.contains(document.activeElement) && document.activeElement.getClientRects().length)) (scan.getClientRects().length ? scan : $('knob-range')).focus({ preventScroll: true });
  }

  _discoveryHit(r, d) {
    const x = this._knob.all.get(r.ref), b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn discover-hit', result: r });
    const turn = this._turnSays(d.turn.before, d.turn.after), moved = this._sampleChange(x, r.lost, r.gained, turn);
    const unit = d.by === 'path' ? 'paths' : d.by === 'end' ? 'last values' : `values at step ${d.step}`;
    b.dataset.ref = r.ref;
    b.textContent = `${x.name}, ${x.label} · ${r.before} → ${r.after} ${unit}${r.before === r.after ? ` · ${r.gained.length} in · ${r.lost.length} out` : ''}`;
    b.title = `Open in Map · ${moved?.detail || `${turn} · ${this._readingName()}`} · ${r.total} values played`;
    b.onclick = () => this._openDiscovery(r);
    return b;
  }

  // The map of what was turned and this setting. Nothing is turned or added to the mixer by looking.
  _openDiscovery(r) {
    const k = this._knob, d = k?.discovery;
    if (!d?.results.includes(r) || k.drag) return;
    const { source, before } = d.turn, x = k.all.get(source), y = k.all.get(r.ref);
    if (!x || !y) return;
    // From one result to the next, the way back is still to before the first.
    const back = k.discoverBack?.discovery === d ? { ...k.discoverBack, ref: r.ref } : { e: this._experiment(), turn: d.turn, discovery: d, frame: k.mixFrame, ref: r.ref }, was = k.id;
    this._playField(false);
    if (k.lens) this._dismissLens();
    Object.assign(k, { id: x.id, key: x.key, two: { id: y.id, key: y.key }, peek: null, sample: null, inspect: null, cell: null, discoverBack: back });
    k.openImpact = { source, from: before.get(source)?.value ?? x.value, samples: [r.lost[0], r.gained[0]].filter(v => v !== undefined), by: d.by, step: d.step, watch: k.watch, measure: k.measure };
    document.getElementById('knob-map-on').setAttribute('aria-pressed', 'true');
    this._pocketEvidence();
    this._refreshKnob();
    if (k.id !== was) this._selectKnob();
    const grid = document.getElementById('knob-grid');
    grid.focus({ preventScroll: true });
    grid.scrollIntoView({ block: 'center' });
  }

  // As it was before the map was opened. A pair tried there meanwhile is one undo away.
  _leaveDiscovery() {
    const k = this._knob, back = k?.discoverBack;
    if (!back || k.drag) return;
    if (!sameTurns(back.turn.after, k.tried)) {
      const now = this._experiment();
      if (!now.blend) now.bank = { pair: k.blend, first: k.directA };
      k.past.push({ whole: now, model: k.modelKey, says: 'going back to the turn' });
      if (k.past.length > 60) k.past.shift();
    }
    k.discoverBack = null;
    this._restore({ ...back.e, put: k.put });
    this._pocketBack();
    Object.assign(k, { turn: back.turn, turnBase: { ...k.turnBase, tried: new Map(k.tried) }, discovery: back.discovery, mixFrame: back.frame });
    this._syncDiscovery();
    const hit = [...document.getElementById('discover-results').children].find(b => b.dataset.ref === back.ref);
    (hit || document.getElementById('discover-scan')).focus({ preventScroll: true });
  }

  _bindDiscovery() {
    const $ = i => document.getElementById(i);
    if (!$('knob-discover')) return;
    $('discover-scan').onclick = () => this._scanDiscovery();
    $('discover-back').onclick = () => this._leaveDiscovery();
  }

  // The changes made in the run on screen, and whether this value would be another.
  _showMoves() {
    const k = this._knob;
    if (!k) return;
    const $ = i => document.getElementById(i), { moves, step } = this.engine, d = this.diagram, name = id => d.nodes.get(id)?.label || d.nodes.get(id)?.type || '?';
    const last = moves.findLast(m => m.id === k.id && m.key === k.key);
    $('knob-run').disabled = !!k.routeKey || !step || !d.connections.has(k.id) || !!this._tried(k).length || k.value === (last ? last.value : k.start);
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
      const wire = !m.key ? (d.nodes.has(m.id) ? name(m.id) : 'Deleted node') : c ? `${name(c.sourceId)} → ${name(c.targetId)}` : 'Deleted wire', turned = m.clicks ? `Clicked${m.clicks > 1 ? ` ${m.clicks}×` : ''}` : m.by ? `Amount ${m.by > 0 ? '+' : '-'}${m.times}` : !m.key ? `Amount ${fmtStat(m.from)} → ${fmtStat(m.to)}` : `${{ rate: 'Rate', chance: 'Chance', interval: 'Interval', weight: 'Weight' }[m.key]} ${fmtStat(m.from)} → ${fmtStat(m.value)}`;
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
    if (this._knob.routeKey) return;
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
    const all = document.getElementById('knob-all').getAttribute('aria-pressed') === 'true', others = this._tried(k), set = [k.modelKey, k.routeKey, k.id, k.key, steps, all, ...others.map(t => [t.id, t.key, t.value])].join();
    // Which flow is asked for. Until k.flow is that one it is shown as waiting, and not read.
    // A removed preview link must be replaced before either measurement gets its key.
    if (k.patchOpen) k.routeId = this._patchSelected()?.id;
    const wire = this._flowOn() ? this._flowWire() : k.patchOpen ? k.routeId ?? null : null;
    const second = this._wide && k.patchOpen && k.routeId !== wire ? k.routeId : null;
    const keyFor = id => [set, value, id].join();
    k.flowKey = keyFor(wire);
    k.patchFlowKey = second ? keyFor(second) : null;
    // A link already measured for one instrument may now be wanted by the other.
    const previous = [k.flow, k.patchFlow].filter(Boolean);
    k.patchFlow = second ? previous.find(f => f.key === k.patchFlowKey) : null;
    k.steps = steps;
    const plan = this._routePlan(k);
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
    const preview = this._patchBase(base), cut = new Set((k.routes || []).filter(x => x.targetId === null).map(x => x.id));
    const play = async (v, wire = null, also = v === null ? [] : others, original = false, observe = null) => {
      const run = traceRun(original ? base : preview, v === null || (!original && cut.has(knob.id)) ? null : knob,
        v, steps, wire, original || !cut.size ? also : also.filter(t => !cut.has(t.id)), null, true, observe);
      for (;;) {
        const r = run.next();
        if (r.done) return r.value;
        if (performance.now() - t0 < 10) continue;
        await new Promise(done => setTimeout(done, 0));
        if (over()) return null;
        t0 = performance.now();
      }
    };
    const finding = k.finding;
    k.finding = null;
    const before = k.before || await play(null,null,[],true);
    if (!before || over()) return;
    k.before = before;
    if (!k.routeKey && !others.length) k.lines.set(start, before);
    const after = k.lines.get(value) || this._cellRun(value, k.two?.value) || await play(value);
    if (!after || over()) return;
    if (k.range.includes(value)) k.lines.set(value, after);
    k.after = after; k.played = value;
    this._drawKnob();
    this._settle();
    if (finding && !finding.boundary) this._checkReopened(finding);
    // Both instruments compare the authored model to the full trial. Patch's
    // route alternatives hold other edits fixed, so aren't a model baseline.
    const measure = async id => {
      const key = keyFor(id), of = [k.modelKey, steps, id].join();
      const prior = previous.find(f => f.of === of);
      if (prior?.key === key) return prior;
      const a = prior?.a ?? await play(null, id, [], true);
      if (!a || over()) return;
      const b = !k.routeKey && !k.tried.size ? a : await play(value, id);
      if (!b || over()) return;
      return { key, of, wire: id, a, b, changes: flowChanges(a, b), ...compareFlow(a, b) };
    };
    if (wire !== null && k.flow?.key !== k.flowKey) {
      const flow = await measure(wire);
      if (!flow || over()) return;
      k.flow = flow;
      this._drawFlow();
    }
    if (second && !k.patchFlow) {
      const flow = await measure(second);
      if (!flow || over()) return;
      k.patchFlow = flow;
      this._showPatch();
    }
    if (plan) { await this._measureRoutes(k,plan,over); if (over()) return; }
    if (k.two) {
      const { rows, cols, runs } = k.map, held = this._tried(k, k.two);
      if (!k.routeKey && !held.length) runs.set([start, k.two.start].join(), before);
      runs.set([value, k.two.value].join(), after);
      // Lens can request a neighbouring strip using this exact job's setup.
      // Unlike ordinary cells, those results never enter the source grid.
      const {id, key} = k.two;
      const playPair = k.map.playPair = (v,w,observe) => play(v, null, [...held, { id, key, value:w }], false, observe);
      for (const w of rows) for (const v of cols) {
        if (this._cellRun(v, w)) continue;
        const run = await playPair(v,w);
        if (!run || over()) return;
        runs.set([v, w].join(), run);
        this._drawKnob();
      }
      this._drawMap();
    }
    if (finding?.boundary && !over()) {
      await this._checkReopened(finding);
      if (over()) return;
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
          const run = (v === own && at) || (runs === m.now && lines?.get(v)) || await play(null, null, [...also, { id: x.id, key: x.key, value: v }], runs === m.was);
          if (!run || over()) return;
          runs.set(v, slim ? { last: run.last, losses: run.losses?.has(k.watch) ? new Map([[k.watch, run.losses.get(k.watch)]]) : null, values: new Map([[k.watch, run.values.get(k.watch)]]) } : run);
          this._drawMeters();
          if (k.peek === ref) this._drawKnob();
        }
      }
    }
  }

  _drawKnob() {
    const k = this._knob, { watch } = k;
    const [a, b] = k.response?.peek != null ? this._fieldPair() : [k.before, k.after];
    const x = this._reading(a), y = this._reading(b);
    if (!x || !y) return;
    const r = compareRuns(a, b, watch, k.measure), fanned = (k.peek ? [...k.meters.get(k.peek)?.now.values() || []].filter(t => t.values.has(watch)) : [...k.lines.values()]), lines = fanned.map(t => this._reading(t)), cells = k.two ? this._cellRuns() : [], all = [x, y, ...lines, ...cells.map(t => this._reading(t))].flat().filter(isFinite);
    const kept = this._activeLens();
    if (kept) for (const v of kept.trial) if (Number.isFinite(v)) all.push(v);
    const last = Math.max(a.last, b.last, kept ? kept.trial.length - 1 : 0, ...[...fanned, ...cells].map(t => t.last));
    const label = this._readingName(), turned = a !== b;
    const ends = `${fmtStat(r.from)}${turned ? ` → ${fmtStat(r.to)}` : ''} at step ${turned && a.last !== b.last ? `${a.last} → ${b.last}` : a.last}`, said = [`${label} ${ends}`];
    if (turned) {
      if (r.split === null) said.push(a.last === b.last ? 'No difference' : 'Match through step ' + Math.min(a.last,b.last));
      else said.push(`Splits at step ${r.split}`);
      if (r.same !== null) said.push(`Same from step ${r.same}`);
      if (r.dice !== null) said.push(`Dice differ from step ${r.dice}`);
    }
    const wide = this._fieldOn(), W = 320, H = wide ? (innerHeight < 800 ? 140 : 176) : 110, L = 40, R = 8, T = 8, B = wide ? 66 : 18, lo = all.reduce((m, v) => Math.min(m, v), Infinity), hi = all.reduce((m, v) => Math.max(m, v), -Infinity), span = hi - lo || 1;
    const px = s => (L + s / (last || 1) * (W - L - R)).toFixed(1), py = v => (T + (1 - (v - lo) / span) * (H - T - B)).toFixed(1);
    const line = v => v.map((q, s) => `${s ? 'L' : 'M'}${px(s)},${py(isFinite(q) ? q : hi)}`).join(' '), text = this._esc(said.join('. '));
    const fan = [watch, k.measure, lo, hi, last, fanned.length, k.peek, k.peek && k.meters.get(k.peek)?.key].join();
    if (k.fan?.key !== fan) k.fan = { key: fan, path: lines.map(line).join(' ') };
    Object.assign(k, { said, ends, split: turned ? r.split : null, view: { W, H, L, R, T, B, lo, hi, last, px, py, line } });
    document.getElementById('knob-chart').innerHTML = `<svg class="mc-bands-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${text}">`
      + `<line class="mc-band-axis" x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}"/>`
      + (turned && r.split !== null ? `<line class="knob-split" x1="${px(r.split)}" y1="${T}" x2="${px(r.split)}" y2="${H - B}"/>` : '')
      + (wide ? this._deltaBars(px, H - 38) : '')
      + `<path class="${k.peek ? 'knob-also' : 'knob-fan'}" d="${k.fan.path}"/><path class="knob-before" d="${line(x)}"/><path class="mc-band-median" d="${line(y)}"/>`
      + (kept ? `<path class="lens-trace" d="${line(kept.trial)}"/><circle class="lens-dot" cx="${px(kept.step)}" cy="${py(kept.trial[kept.step])}" r="3.5"/>` : '')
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

  // A node's name and its readings, each on its own: a long name is cut without the numbers, and one that starts with a
  // sign or runs from right to left does not reorder them. Together they are the same text.
  _named(name, readings) {
    const part = (textContent, className, dir) => Object.assign(document.createElement('bdi'), { textContent, className, dir });
    const who = part(name, 'reading-name', 'auto');
    who.title = name;
    return [who, part(readings, 'reading-values', 'ltr')];
  }

  _sayKnob([head, ...rest], id = 'knob-said') {
    const n = this.diagram.nodes.get(this._knob?.watch), name = n?.label || n?.type || '';
    // Only what is the watched node's name with a number after it. Every other message stays one text and wraps.
    const el = (tag, t, c = '') => {
      const e = document.createElement(tag), readings = name && t.startsWith(name) ? t.slice(name.length) : '';
      if (/^ (-?[\d.]|-?Infinity|NaN|ended)/.test(readings)) { e.className = 'named-reading'; e.append(...this._named(name, readings)); }
      else Object.assign(e, { textContent: t, className: c });
      return e;
    };
    const box = document.getElementById(id);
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
    const k = this._knob, v = k.point ? k.hit.values[0] : k.played, lines = this._knobLines(), run = lines.get(v), read = s => this._reading(run)[s];
    const step = Math.max(0, Math.min(run.last, (k.point?.step ?? run.last) + along)), at = read(step);
    const next = [...lines.values()].filter(t => t.last >= step).map(t => this._reading(t)[step]).filter(r => (r - at) * up > 0 && !sameReading(r, at)).sort((a, b) => (a - b) * up)[0];
    return { step, at: next ?? at, near: v, keyboard: true };
  }

  _knobLines() { const k = this._knob; return new Map(k.lines).set(k.played, k.after); }

  // Light the lines that pass a spot and say which settings they are. Null: back to the change.
  _pointKnob(p) {
    const k = this._knob;
    if (!k) return;
    // On the chart it is about the lines of the slider again, also while the keyboard is on a setting in the mixer.
    if (p && k.peek) { k.peek = null; this._drawKnob(); }
    const chart = document.getElementById('knob-chart'), g = chart.querySelector('.knob-point'), say = document.getElementById('knob-said');
    const lines = p && k.after && this._knobLines(), hit = lines ? settingsAt(lines, k.watch, p.step, p.at, p.near ?? k.start, k.measure) : null;
    k.point = hit && p; k.hit = hit;
    if (hit) k.held = null;
    say.setAttribute('aria-live', hit || k.peek ? 'off' : 'polite');   // the chart or the meter itself says it while pointing
    let said = k.peek && k.said && k.meters.has(k.peek) ? this._peekSays() : k.said, played = '';
    if (hit) {
      const { px, py, line, lo, hi } = k.view, unit = 10 ** Math.ceil(Math.log10((hi - lo || 1) / 100));   // no finer than a pixel
      const name = v => k.key === 'chance' ? `Chance ${fmtStat(v)}%` : `${document.getElementById('knob-key').selectedOptions[0].text} ${fmtStat(v)}`;
      const [v, ...also] = hit.values, count = k.range.filter(x => k.lines.has(x)).length, path = x => line(this._reading(lines.get(x)));
      said = [name(v), `${this._readingName()} ${fmtStat(hit.reads)} at step ${p.step}`];
      if (Math.abs(py(hit.reads) - py(p.at)) > 8) said = [`No line at ${Number((Math.round(p.at / unit) * unit).toPrecision(12))}`, `Nearest ${said[0]}`, said[1]];
      if (also.length) said.push(`Also ${also.slice(0, 5).map(fmtStat).join(', ')}${also.length > 5 ? ` +${also.length - 5}` : ''}`);
      if (count < k.range.length) played = `Lines ${count}/${k.range.length}`;
      g.innerHTML = also.map(x => `<path class="knob-also" d="${path(x)}"/>`).join('') + `<path class="knob-hit" d="${path(v)}"/><circle cx="${px(p.step)}" cy="${py(hit.reads)}" r="3.5"/>`;
    } else if (g) { const run = k.cell ? this._cellRun(...k.cell) : k.sample != null ? k.lines.get(k.sample) : null; g.innerHTML = run?.values.has(k.watch) ? `<path class="knob-hit" d="${k.view.line(this._reading(run))}"/>` : ''; }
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
    const k = this._knob, wires = this._patchList(), at = f => wires.find(f)?.id;
    return k.wire ?? at(c => c.id === k.id) ?? at(c => c.sourceId === k.id) ?? at(c => c.targetId === k.id) ?? wires[0]?.id ?? '';
  }

  // Wires between the same two nodes are numbered. A picked wire that was deleted stays picked:
  // another one's flow must not pass for it.
  _listWires() {
    document.getElementById('knob-flow').hidden = !this._flowOn();
    if (!this._flowOn()) return;
    const d = this.diagram, name = id => d.nodes.get(id)?.label || d.nodes.get(id)?.type || '?', seen = new Map(), at = this._flowWire();
    const list = this._patchList().map(c => {
      const change = this._knob.routes?.find(x => x.id === c.id);
      const text = `${name(c.sourceId)} → ${name(c.targetId)}` + (!change ? '' : change.add ? ' (added)' : change.targetId === null ? ' (cut)' : ' → ' + name(change.targetId)), n = (seen.get(text) || 0) + 1;
      seen.set(text, n);
      return new Option(n > 1 ? `${text} (${n})` : text, c.id, false, c.id === at);
    });
    if (!list.some(o => o.value === at)) list.push(new Option(at ? 'Deleted wire' : 'No wires', at, false, true));
    document.getElementById('knob-wire').replaceChildren(...list);
    this._flowNeighbors(at,name);
  }

  // Follow the preview's wiring, not a guessed causal path. Cut wires stay in
  // the full menu for comparison but no longer connect two preview nodes.
  _flowNeighbors(at,name) {
    const k = this._knob, edits = new Map((k.routes || []).map(c => [c.id,c]));
    const wires = this._patchList().map(c => edits.has(c.id) ? {...c,...edits.get(c.id)} : c).filter(c => c.targetId != null);
    const current = wires.find(c => c.id === at);
    const group = (id, label, near, far) => {
      const row = document.getElementById(id), matches = current ? wires.filter(c => c.id !== at && c[near] === current[far]) : [];
      row.hidden = !matches.length;
      row.replaceChildren();
      if (!matches.length) return false;
      const title = label + name(current[far]), heading = document.createElement('b');
      row.setAttribute('aria-label',title);
      heading.textContent = heading.title = title;
      row.append(heading);
      const seen = new Map();
      for (const c of matches) {
        const text = name(c[far]), n = (seen.get(text) || 0) + 1;
        seen.set(text,n);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.dataset.wire = c.id;
        b.textContent = text + (n > 1 ? ' (' + n + ')' : '') + (c.add ? ' (added)' : edits.has(c.id) ? ' (redirected)' : '');
        b.title = near === 'targetId' ? b.textContent + ' → ' + name(c.targetId) : name(c.sourceId) + ' → ' + b.textContent;
        b.setAttribute('aria-label',b.title);
        b.onclick = () => {
          k.jumps.push({wire:at, automatic:k.wire == null, at:k.at ?? null, watch:k.watch});
          this._chooseFlowWire(c.id);
          document.getElementById('knob-flow-chart').focus();
          this._announce('Flow: ' + b.title);
        };
        row.append(b);
      }
      return true;
    };
    const incoming = group('flow-in','Into ','targetId','sourceId');
    const outgoing = group('flow-out','From ','sourceId','targetId');
    document.getElementById('flow-neighbors').hidden = !incoming && !outgoing;
  }

  _chooseFlowWire(id) {
    Object.assign(this._knob,{wire:id, hover:null, held:null});
    this._listWires();
    this._playKnob();
  }

  _bindFlow() {
    const $ = i => document.getElementById(i), chart = $('knob-flow-chart');
    $('knob-flow-on').onclick = () => {
      const k = this._knob, on = !this._flowOn();
      $('knob-flow-on').setAttribute('aria-pressed', String(on));
      if (!on) {
        k.hover = null;
        if (!k.patchOpen) Object.assign(k, { flow: null, at: null, jumps: [] });
      }
      if (on) this._pocketEvidence(); else this._pocketBack();
      this._listWires(); this._playKnob();
      if (this._pocket) { if (on) $('knob-flow').scrollIntoView({ block: 'nearest' }); return; }
      const box = this._wide ? $('knob').firstElementChild : $('knob');
      box.scrollTop = box.scrollHeight;   // where the panel scrolls, what was asked for is below
    };
    $('knob-wire').onchange = () => this._chooseFlowWire($('knob-wire').value);
    if ($('flow-proof')) {
      $('proof-read').onclick = () => this._readProof();
      $('proof-next').onclick = () => this._jumpProof();
    }
    // Jumping keeps the step and the node to come back to, also when another node is watched there.
    const jump = first => {
      const k = this._knob;
      if (!k?.flow || k.flow.key !== k.flowKey) return;
      const step = first ? k.flow.split : this._nextFlowChange(k)?.step;
      if (step == null) return;
      if (k.at !== step) k.jumps.push({ at: k.at ?? null, watch: k.watch });
      this._stayAt(step);
      if (!first && $('knob-next-flow').disabled) chart.focus();
    };
    $('knob-first').onclick = () => jump(true);
    $('knob-next-flow').onclick = () => jump(false);
    $('knob-back').onclick = () => {
      const k = this._knob, { at, watch, wire, automatic } = k.jumps.pop();
      if (wire != null) {
        if (automatic) k.wire = null;
        this._chooseFlowWire(automatic && this._flowWire() === wire ? null : wire);
      }
      this._watch(this.diagram.nodes.has(watch) ? watch : k.watch);
      this._stayAt(at == null ? null : Math.min(at, k.steps));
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
  // Hover is transient: keep the jump target stable as the pointer leaves the chart.
  _nextFlowChange(k) {
    return k.flow.changes.find(change => change.step > (k.at ?? k.flow.split));
  }

  _showStep() {
    const k = this._knob, $ = i => document.getElementById(i), f = k?.flow, on = k && this._flowOn();
    this._showMarks();
    if (k) { this._showMeasures(); this._showTrail(); this._lensControls(); if (this._lensMove()) this._lensChart(); }
    this._showDock();
    if (k && this._counted().by === 'step') this._drawMeters();
    const at = !k?.view ? null : on ? this._lookedAt() : k.held ?? (k.point ? null : k.at ?? null), step = at === null ? null : Math.min(at, k.view.last), waiting = !f || f.key !== k.flowKey;
    for (const l of document.querySelectorAll('#knob .knob-cursor')) {
      l.setAttribute('visibility', step === null ? 'hidden' : 'visible');
      if (step !== null) for (const x of ['x1', 'x2']) l.setAttribute(x, k.view.px(step));
    }
    this._showProof(on, step, waiting);
    if (!on) return;
    const n = this.diagram.nodes.get(k.watch), turned = f && f.a !== f.b, both = read => (turned ? `${read(f.a)} → ${read(f.b)}` : read(f.a));
    const word = v => ({ absent: 'no wire', reset: 'at reset', ended: 'ended' })[v] ?? fmtStat(v);
    const said = [waiting ? 'Measuring' : f.from === null && f.to === null ? 'No such wire' :
      f.from === null ? 'Added · absent → ' + fmtStat(f.to) : f.to === null ? 'Cut · ' + fmtStat(f.from) + ' → absent' : `Moved ${fmtStat(f.from)}${turned ? ` → ${fmtStat(f.to)}` : ''} by step ${turned && f.a.last !== f.b.last ? both(t => t.last) : f.a.last}`];
    if (!waiting && step !== null) {
      said.push(`Step ${step}: ${both(t => word(flowAt(t, step)))}`);
      if (n) said.push(`${this._readingName()} ${both(t => (step > t.last ? 'ended' : fmtStat(this._reading(t)[step])))}`);
    }
    $('knob-flow').classList.toggle('waiting', waiting);
    $('knob-flow').setAttribute('aria-busy', String(waiting));
    const chart = $('knob-flow-chart');
    $('knob-flow-said').setAttribute('aria-live', document.activeElement === chart || k.hover != null || k.point ? 'off' : 'polite');   // the chart itself says it then
    this._sayKnob(said, 'knob-flow-said');
    chart.setAttribute('aria-valuemax', String(k.view?.last ?? 0));
    chart.setAttribute('aria-valuenow', String(step ?? k.view?.last ?? 0));
    chart.setAttribute('aria-valuetext', said.join(', '));
    this._write($('knob-first'), waiting ? 'First difference' : f.split === null ? (f.from === null || f.to === null ? 'Not on both sides' : f.a.last === f.b.last ? 'No difference' : 'Match through step ' + Math.min(f.a.last,f.b.last)) : `First difference: ${f.split}`);
    $('knob-first').disabled = waiting || f.split === null;
    const next = !waiting && this._nextFlowChange(k), button = $('knob-next-flow');
    button.hidden = waiting || f.changes.length < 2;
    button.disabled = !next;
    this._write(button, next ? (next.differs ? 'Split: ' : 'Match: ') + next.step : 'No more changes');
    button.title = next ? 'Next step where the amounts moved ' + (next.differs ? 'differ' : 'match again') : '';
    $('knob-back').disabled = !k.jumps.length;
  }

  // What decided the amounts on this wire, read only when asked. It belongs to one measured flow: another turn,
  // wire or length drops it, also when a turn comes back to the same value.
  async _readProof() {
    const k = this._knob, f = k?.flow;
    if (!f || f.key !== k.flowKey || k.proof?.busy) return;
    if (k.proof?.result) { k.proof = null; return this._showStep(); }
    const proof = k.proof = { flow: f, busy: true }, stale = () => this._knob !== k || k.proof !== proof || k.flow !== f || f.key !== k.flowKey;
    this._showStep();
    let result = null;
    try { result = await this._wireProof(k, f, stale); } catch (e) { /* said as unavailable */ }
    if (stale()) return;
    Object.assign(proof, { busy: false, result });
    this._showStep();
  }

  // To the first decision that differs, then back to the step from before.
  _jumpProof() {
    const k = this._knob, proof = k?.proof, first = proof?.result?.first;
    if (first == null) return;
    const { back } = proof;
    if (!back && k.at === first) return;
    proof.back = back ? null : { at: k.at ?? null };
    this._playField(false);
    this._stayAt(back ? back.at : first);
  }

  _showProof(on, step, waiting) {
    const k = this._knob, $ = i => document.getElementById(i), box = $('flow-proof'), f = k?.flow;
    if (!box) return;
    if (k?.proof && (!on || waiting || k.proof.flow !== f)) k.proof = null;
    const proof = k?.proof, result = proof?.result, read = $('proof-read'), next = $('proof-next'), had = box.contains(document.activeElement);
    box.hidden = !on || !f || f.a === f.b || f.from === null || f.to === null;
    // Not disabled while it waits: that would take the keyboard from it.
    read.setAttribute('aria-disabled', String(!!waiting || !!proof?.busy));
    read.setAttribute('aria-busy', String(!!proof?.busy));
    read.setAttribute('aria-pressed', String(!!result));
    next.hidden = result?.first == null;
    if (!next.hidden) {
      const { back } = proof;
      this._write(next, !back ? `First decision split: ${result.first}` : back.at === null ? 'Back to the end' : `Back to step ${back.at}`);
      next.setAttribute('aria-disabled', String(!back && k.at === result.first));
    }
    let said = '';
    if (proof?.busy) said = 'Inspecting';
    else if (proof && !result) said = 'Decisions unavailable for this wire';
    else if (result) {
      const at = step ?? k.view?.last ?? 0, pair = result.at.get(at);
      said = `${result.first == null ? 'No measured decision split. ' : ''}Step ${at}: ${!pair ? 'no decision recorded' : pair.a === pair.b ? `both ${pair.a}` : `Model ${pair.a} · Tried ${pair.b}`}`;
    }
    $('proof-said').setAttribute('aria-live', document.activeElement === $('knob-flow-chart') || k?.hover != null || k?.point || this._fieldTimer ? 'off' : 'polite');
    this._write($('proof-said'), said);
    if (had && on && !document.activeElement.getClientRects().length) (box.hidden ? $('knob-flow-chart') : read).focus({ preventScroll: true });
  }

  // ── Map ──
  _mapOn() { return document.getElementById('knob-map-on').getAttribute('aria-pressed') === 'true'; }

  // What a number field asks of a knob: whole units, except on a wire.
  _typed(k, field) {
    const v = field.valueAsNumber;
    if (!isFinite(v)) return k.start;
    return Math.max(k.min, k.key === 'chance' ? Math.min(100, v) : !WIRE_KNOBS.includes(k.key) ? Math.round(v) : v);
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
    this._write($('knob-start2'), t ? this._knobText(t,t.start,true) : '');
    $('knob-start2').title = t ? `Back to ${this._knobText(t,t.start)}` : '';
    $('knob-start2').setAttribute('aria-label', $('knob-start2').title);
    this._fillKnob('knob-value2', t);
  }

  // A number being typed is left alone, unless the field is now for another setting or value.
  _fillKnob(id, x) {
    const field = id.nodeType ? id : document.getElementById(id), of = x ? `${this._knobRef(x)} ${x.value}` : '';
    if (document.activeElement !== field || field.dataset.of !== of) field.value = x ? String(x.value) : '';
    if (x && ['maxLine','patience'].includes(x.key)) {
      field.title = '0 = no limit';
      field.setAttribute('aria-description', '0 means no limit');
    } else {
      field.removeAttribute('aria-description');
      if (field.title === '0 = no limit') field.removeAttribute('title');
    }
    field.dataset.of = of;
  }

  // The values around both knobs. They stay while the turned ones are among them.
  _setMap(steps) {
    const k = this._knob, t = k.two;
    const restore = k.restoreGap;
    k.restoreGap = null;
    if (!t) { k.map = k.cell = null; return this._drawMap(); }
    const axes = this._mapAxes(steps, k, t), key = [axes, k.routeKey, ...this._tried(k, t).map(x => [x.id, x.key, x.value])].join(), same = k.map?.axes === axes;
    // Other held values give other runs, at the same places.
    if (k.map?.key !== key) {
      const picked = same && this._activeLens() && k.map.restoreInspect;
      const boundary = same && k.map.boundary;
      k.map = { key, axes, cols: same ? k.map.cols : [], rows: same ? k.map.rows : [], runs: new Map() };
      if (boundary) {
        const { selected, others, ...context } = boundary;
        k.map.impact = { ...context, restore:boundary };
      }
      k.inspect = k.cell = picked || null;
    }
    const m = k.map, near = (old, x, value, start) => { if (old.includes(value)) return old; const own = knobNear({ ...x, value: start }); return own.includes(value) ? own : knobNear({ ...x, value: start }, value); };
    m.cols = near(m.cols, k, k.value, k.start); m.rows = near(m.rows, t, t.value, t.start);
    // Undo the turn, but never overwrite a later choice of listener or axes.
    m.restoreGap = null;
    if (restore && this._fieldOn() && !k.lens && restore.key === key &&
        restore.watch === k.watch && restore.measure === k.measure &&
        restore.cols.includes(k.value) && restore.rows.includes(t.value)) {
      m.cols = restore.cols;
      m.rows = restore.rows;
      m.restoreGap = restore;
    }
    if (k.openImpact) {
      // Keep the grid bounded, but include both ends of the turn and a
      // witness of each kind of change even if outside the local window.
      const include = (list, at, anchors) => [...new Set([at, ...anchors,
        ...list.slice().sort((a,b) => Math.abs(a-at)-Math.abs(b-at))])].slice(0,5).sort((a,b) => a-b);
      m.impact = {...k.openImpact, to:k.value, baseline:t.value};
      m.cols = include(m.cols,k.value,[m.impact.from]);
      m.rows = include(m.rows,t.value,m.impact.samples);
      k.openImpact = null;
    }
    for (const c of m.runs.keys()) { const [v, w] = c.split(',').map(Number); if (!m.cols.includes(v) || !m.rows.includes(w)) m.runs.delete(c); }
    if (k.cell && !(m.cols.includes(k.cell[0]) && m.rows.includes(k.cell[1]))) k.cell = null;
    if (k.inspect && !(m.cols.includes(k.inspect[0]) && m.rows.includes(k.inspect[1]))) k.inspect = null;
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
    $('mix-prev').onclick = () => this._showBoundary(-1);
    $('gap-prev').onclick = () => this._showGaps(-1);
    $('gap-next').onclick = () => this._showGaps(1);
    $('gap-trace').onclick = () => this._traceGap();
    $('link-prev').onclick = () => this._stepLink(-1);
    $('link-next').onclick = () => this._stepLink(1);
    $('link-close').onclick = () => {
      this._closeLinkTrace();
      $('gap-trace').focus({preventScroll:true});
    };
    $('gap-follow').onclick = () => this._followGap();
    $('gap-try').onclick = () => {
      const k = this._knob, m = k?.map, state = m?.gaps, g = state?.items[state.index];
      if (!g?.pick || !g.results || g.following || k.drag || k.lens || !this._played() ||
          state.key !== JSON.stringify([k.job,k.watch,k.measure])) return;
      // Save compact readings, not the run objects or simulation closures.
      const {lo,hi,fixed,vertical,selected,pick,results,area,expanded} = g;
      const discovery = {key:m.key, cols:m.cols, rows:m.rows, watch:k.watch, measure:k.measure,
        lo,hi,fixed,vertical,selected,pick,results,area,expanded};
      const last = k.past.at(-1);
      k.sample = k.peek = k.held = null;
      take(pick);
      const entry = k.past.at(-1);
      if (entry && entry !== last) {
        entry.discovery = discovery;
        this._showTrail();
      }
      grid.focus({preventScroll:true});
      grid.scrollIntoView({block:'nearest'});
    };
    $('gap-check').onclick = () => this._checkGap();
    $('mix-next').onclick = () => this._showBoundary(1);
    $('mix-between').onclick = () => this._measureBetween();
    $('mix-wider').onclick = () => {
      const state = this._knob.map?.impact?.active;
      if (!state || state.pending || state.history.length < 2) return;
      state.history.pop();
      this._showTrail();
      state.failed = false;
      this._showBoundary();
    };
    $('knob-map-on').onclick = () => {
      $('knob-map-on').setAttribute('aria-pressed', String(!this._mapOn()));
      if (this._mapOn()) this._pocketEvidence(); else this._pocketBack();
      this._refreshKnob();
      if (this._mapOn()) $('knob-map').scrollIntoView({ block: 'nearest' });
    };
    $('knob-two').onchange = () => { const [id, key] = $('knob-two').value.split(' '); this._knobTwo = this._knob.two = { id, key }; this._refreshKnob(); };
    $('knob-start2').onclick = () => { const t = this._knob.two; this._turnTo(t, t.start); turn(); };
    $('knob-value2').onchange = () => { const t = this._knob?.two; if (!t) return; this._turnTo(t, this._typed(t, $('knob-value2'))); $('knob-value2').value = String(t.value); turn(); };
    // In Lens, clicks inspect only. Stage a pair only with the explicit button.
    $('lens-try').onclick = () => {
      const k = this._knob;
      if (this._activeLens() && k.inspect && this._cellRun(...k.inspect)) {
        const pair = this._lensMove()?.to || k.inspect;
        k.lensProbe = k.lensReturn = null;
        k.lensSide = '';
        k.inspect = null;
        take(pair);
      }
    };
    const select = c => {
      if (!this._activeLens()) return take(c);
      this._clearLoop();
      this._knob.lensProbe = this._knob.lensReturn = null;
      this._knob.lensSide = '';
      this._knob.inspect = c;
      look(c);
      this._showCell();
      this._showField();
      this._showTrail();
    };
    grid.onpointermove = e => look(cellOf(e));
    grid.onpointerleave = grid.onpointercancel = grid.onblur = () => look(this._activeLens() ? this._knob.inspect : null);
    grid.onclick = e => select(cellOf(e));
    grid.onkeydown = e => {
      const k = this._knob, held = e.ctrlKey || e.metaKey || e.altKey, go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      // Kept from the canvas as on the charts above.
      if (e.key === 'Escape' || e.key === 'Tab' || (held && !go && e.key !== 'Delete' && e.key !== 'Backspace')) return;
      e.stopPropagation();
      if (e.key === 'Backspace') e.preventDefault();
      if (held || !k?.two || (!go && e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      const [v, w] = k.cell || [k.value, k.two.value], { cols, rows } = k.map, step = (list, x, by) => list[Math.max(0, Math.min(list.length - 1, list.indexOf(x) + by))];
      if (go) {
        const pair = [step(cols, v, go[0]), step(rows, w, go[1])];
        if (this._activeLens()) select(pair); else look(pair);
      } else select(k.cell);
    };
  }

  // Find adjacent equal endings with room for at most five probes per
  // request. Compare like steps only. Neither the map nor the trial expands.
  _matchingGaps(m) {
    const k = this._knob, gaps = [];
    for (const vertical of [false,true]) {
      const axis = vertical ? k.two : k, along = vertical ? m.rows : m.cols;
      const whole = !WIRE_KNOBS.includes(axis.key);
      for (const fixed of vertical ? m.cols : m.rows) {
        const pair = v => vertical ? [fixed,v] : [v,fixed];
        for (let i=1; i<along.length; i++) {
          const lo = along[i-1], hi = along[i];
          if (whole && hi-lo < 2) continue;
          const a = this._cellRun(...pair(lo)), b = this._cellRun(...pair(hi));
          const end = this._reading(a)?.[a.last];
          if (!Number.isFinite(end) || a.last !== b.last || !readsSame(end,this._reading(b)?.[b.last])) continue;
          const count = whole ? Math.min(5,hi-lo-1) : 5, points = [];
          for (let j=1; j<=count; j++) {
            const raw = lo + (hi-lo)*(j/(count+1));
            const v = whole ? Math.round(raw) : Number(raw.toPrecision(12));
            if (v>lo && v<hi && !points.includes(v)) points.push(v);
          }
          if (points.length) gaps.push({lo,hi,fixed,vertical,points,pair,a,b,end});
        }
      }
    }
    return gaps;
  }

  _showGaps(move = 0) {
    const k = this._knob, m = k.map, $ = id => document.getElementById(id);
    const box = $('map-gaps'), list = $('gap-points'), check = $('gap-check');
    const grid = $('knob-grid');
    for (const c of grid.querySelectorAll('[data-gap-end]')) c.removeAttribute('data-gap-end');
    const ready = this._fieldOn() && k.two && m?.playPair && !this._activeLens() &&
      this._cellRuns().length === m.cols.length*m.rows.length;
    const follow = $('gap-follow'), area = $('gap-area');
    if (!ready) {
      area.replaceChildren();
      if (m) m.gaps = null;
      box.hidden = true;
      list.replaceChildren();
      return;
    }
    const key = JSON.stringify([k.job,k.watch,k.measure]);
    if (m.gaps?.key !== key) {
      const items = this._matchingGaps(m), restore = m.restoreGap;
      m.restoreGap = null;
      const at = restore && restore.watch === k.watch && restore.measure === k.measure ?
        items.findIndex(g => g.vertical===restore.vertical && g.fixed===restore.fixed && g.lo===restore.lo && g.hi===restore.hi) : -1;
      if (at >= 0) {
        const {selected,pick,results,area,expanded} = restore;
        Object.assign(items[at], {selected,pick,results,saved:results,area,expanded});
      }
      m.gaps = {key, items, index:Math.max(0,at)};
    }
    const state = m.gaps, n = state.items.length;
    box.hidden = !n;
    if (!n) { list.replaceChildren(); area.replaceChildren(); return; }
    state.index = (state.index+move+n)%n;
    const g = state.items[state.index], axis = g.vertical ? k : k.two;
    const range = `${g.lo}–${g.hi} · ${g.vertical ? 'col' : 'row'} ${this._knobText(axis,g.fixed,true)}`;
    for (const id of ['gap-prev','gap-next']) $(id).disabled = n<2 || !!g.pending || !!g.following;
    this._write(check, (g.pending ? 'Checking ' : g.results ? 'Hide ' : g.saved ? 'Show ' : 'Check ') + range);
    if (g.results || g.pending) for (const v of [g.lo,g.hi]) {
      const [x,y] = g.pair(v);
      grid.rows[m.rows.indexOf(y)+1].cells[m.cols.indexOf(x)+1].toggleAttribute('data-gap-end',true);
    }
    check.setAttribute('aria-expanded',String(!!g.results));
    const endpoint = `${this._readingName()} at step ${g.a.last}: ${fmtStat(g.end)} at both ends`;
    check.title = `${state.index+1}/${n} · ${endpoint}`;
    check.disabled = !!g.following;
    follow.hidden = !g.results;
    $('gap-try').hidden = !g.results;
    $('gap-trace').hidden = !g.results || !!k.routeKey;
    $('gap-trace').disabled = !!g.following;
    if (k.linkTrace && (k.linkTrace.g !== g || !g.results || g.following)) this._closeLinkTrace();
    $('gap-try').disabled = !!g.following;
    follow.setAttribute('aria-expanded',String(!!g.expanded && !!g.results));
    this._write(follow, g.following ? 'Measuring…' : g.expanded ? 'Back to samples' : 'Follow across ' + (g.vertical ? 'columns' : 'rows'));
    if (state.drawn === g && state.shown === g.results && state.expanded === g.expanded && !g.pending && !g.failed) return;
    state.expanded = g.expanded;
    area.replaceChildren();
    list.hidden = !!g.results && !!g.expanded;
    area.hidden = !list.hidden;
    state.drawn = g;
    state.shown = g.results;
    list.replaceChildren();
    const result = $('gap-result');
    this._write(result, g.failed ? 'Missing reading · retry' : endpoint);
    if (!g.results) return;
    if (g.expanded) return this._drawGapArea(g,area,result);
    const inspect = i => {
      g.selected = i;
      const r = g.results[i];
      this._pickGap(g,g.pair(r.v));
      for (const b of list.children) b.setAttribute('aria-pressed',String(b===list.children[i]));
      const comparison = r.delta ? `vs ${g.lo} · ${r.delta}` : `same run as ${g.lo}`;
      this._write(result, `${this._readingName()} at ${r.v}: ${fmtStat(r.end)} (ends: ${fmtStat(g.end)}) · ${comparison}`);
    };
    g.results.forEach((r,i)=>{
      const b = document.createElement('button');
      b.className = 'btn';
      b.type = 'button';
      b.dataset.change = r.change;
      b.append(String(r.v),Object.assign(document.createElement('b'),{textContent:fmtStat(r.end)}));
      b.setAttribute('aria-label',`${r.v}: ${this._readingName()} ends at ${fmtStat(r.end)}`);
      b.onfocus = b.onclick = () => inspect(i);
      b.onpointerenter = () => { if (i !== g.selected) this._write(result,'Preview · '+b.title); };
      b.onpointerleave = () => inspect(g.selected);
      b.title = `${r.v}: ${fmtStat(r.end)} · ${r.delta || 'same as '+g.lo}`;
      list.append(b);
    });
    const first = kind => g.results.findIndex(r=>r.change===kind);
    inspect(g.selected ?? (first('end')>=0 ? first('end') : first('trace')>=0 ? first('trace') : 0));
  }

  // Crossing another cell on the way to Try must not retarget the action.
  _pickGap(g,pair) {
    const k = this._knob, button = document.getElementById('gap-try');
    if (k.linkTrace && String(pair) !== String(k.linkTrace.pair)) this._closeLinkTrace();
    g.pick = pair;
    const start = g.vertical ? [pair[0],g.lo] : [g.lo,pair[1]];
    document.getElementById('gap-trace').title = `Compare resource transfers: (${start.join(', ')}) → (${pair.join(', ')})`;
    const [x,y] = pair, [a,b] = this._axes();
    this._write(button,`Try pair · (${this._knobText(k,x)}, ${this._knobText(k.two,y)})`);
    button.title = `Stage ${a} ${x} and ${b} ${y} together. The model stays as it is.`;
    button.setAttribute('aria-description',button.title);
  }

  // Compare to the two local endpoints at the original step. A changed
  // endpoint on the next row is not itself an interior surprise.
  _gapPoint(v,run,a,b,step) {
    const [end,left,right] = [run,a,b].map(r => this._reading(r)?.[step]);
    if (![end,left,right].every(Number.isFinite) || [run,a,b].some(r=>r.last!==step)) return null;
    const delta = this._mixDelta(run,'path',0,a);
    const change = !readsSame(end,left) && !readsSame(end,right) ? 'end' :
      delta && this._mixDelta(run,'path',0,b) ? 'trace' : 'same';
    return {v,end,delta,change};
  }

  // Keep the interior coordinate fixed while moving across the other axis.
  // Publish one complete set of readings, never inject runs into the main map.
  async _followGap() {
    const k = this._knob, m = k.map, state = m?.gaps, g = state?.items[state.index];
    if (!g?.results || g.following) return;
    if (g.area) { g.expanded = !g.expanded; this._showGaps(); return; }
    const {playPair} = m, area = [], step = g.a.last;
    const current = () => this._knob===k && k.map===m && m.gaps===state &&
      m.playPair===playPair && state.items[state.index]===g && !this._activeLens();
    g.following = true;
    this._showGaps();
    try {
      for (const fixed of g.vertical ? m.cols : m.rows) {
        const pair = v => g.vertical ? [fixed,v] : [v,fixed];
        const a = this._cellRun(...pair(g.lo)), b = this._cellRun(...pair(g.hi));
        const ends = [a,b].map(r=>this._reading(r)?.[step]);
        const points = [];
        for (const [i,v] of g.points.entries()) {
          if (fixed === g.fixed) { points.push(g.results[i]); continue; }
          if (!ends.every(Number.isFinite)) { points.push(null); continue; }
          const run = await playPair(...pair(v));
          if (!current()) return;
          points.push(this._gapPoint(v,run,a,b,step));
        }
        area.push({fixed,ends,points});
      }
      g.area = area;
      g.expanded = true;
    } catch {
      if (current()) this._write(document.getElementById('gap-result'),'Could not measure · retry');
    } finally {
      g.following = false;
      if (current()) this._showGaps();
    }
  }

  _drawGapArea(g,box,result) {
    const k = this._knob, table = document.createElement('table');
    const along = [g.lo,...g.points,g.hi], across = g.area.map(r=>r.fixed);
    const xs = g.vertical ? across : along, ys = g.vertical ? along : across;
    const reading = v => Number.isFinite(v) ? fmtStat(v) : '—';
    const header = (tr,text,origin,scope) => {
      const th = document.createElement('th');
      th.scope = scope;
      th.textContent = text;
      th.classList.toggle('origin',origin);
      tr.append(th);
    };
    const head = table.createTHead().insertRow(), body = table.createTBody();
    header(head,'↓ →',false,'col');
    for (const x of xs) header(head,this._knobText(k,x,true),g.vertical && x===g.fixed,'col');
    let selectStart, selectedDetail;
    ys.forEach((y,j)=>{
      const tr = body.insertRow();
      header(tr,this._knobText(k.two,y,true),!g.vertical && y===g.fixed,'row');
      xs.forEach((x,i)=>{
        const row = g.area[g.vertical ? i : j], at = g.vertical ? j : i, cell = tr.insertCell();
        if (at===0 || at===along.length-1) {
          cell.textContent = reading(row.ends[at===0 ? 0 : 1]);
          return;
        }
        const point = row.points[at-1];
        if (!point) { cell.textContent = '—'; return; }
        const b = document.createElement('button');
        b.className = 'btn';
        b.type = 'button';
        b.tabIndex = -1;
        b.dataset.change = point.change;
        b.textContent = reading(point.end);
        const detail = `${this._readingName()} (${this._knobText(k,x)}, ${this._knobText(k.two,y)}): ${reading(point.end)} · ends ${row.ends.map(reading).join(' / ')} · ${point.delta || 'same as '+g.lo}`;
        b.setAttribute('aria-label',detail);
        const inspect = () => {
          for (const t of table.querySelectorAll('button')) {
            t.tabIndex = t===b ? 0 : -1;
            t.setAttribute('aria-pressed',String(t===b));
          }
          g.selected = at-1;
          this._pickGap(g,[x,y]);
          selectedDetail = detail;
          this._write(result,detail);
        };
        b.onkeydown = e => {
          const d = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
          if (!d) return;
          e.preventDefault(); e.stopPropagation();
          body.rows[j+d[1]]?.cells[i+1+d[0]]?.querySelector('button')?.focus();
        };
        b.title = detail;
        b.onfocus = b.onclick = inspect;
        b.onpointerenter = () => { if (detail !== selectedDetail) this._write(result,'Preview · '+detail); };
        b.onpointerleave = () => this._write(result,selectedDetail);
        if (g.pick?.[0]===x && g.pick?.[1]===y) selectStart = inspect;
        cell.append(b);
      });
    });
    table.setAttribute('aria-label', `${this._readingName()} at step ${g.a.last}, columns ${this._axes()[0]}, rows ${this._axes()[1]}`);
    table.createCaption().innerHTML = 'Unlike both ends: <b>final value</b> · <u>trace only</u>';
    box.append(table);
    selectStart?.();
  }

  async _checkGap() {
    const k = this._knob, m = k.map, state = m?.gaps, g = state?.items[state.index];
    if (!g || g.pending || g.following) return;
    if (g.saved) { g.expanded = false; g.results = g.results ? null : g.saved; this._showGaps(); return; }
    const {playPair} = m, results = [];
    const current = () => this._knob===k && k.map===m && m.gaps===state && m.playPair===playPair && !this._activeLens();
    g.pending = true;
    g.failed = false;
    this._showGaps();
    try {
      for (const v of g.points) {
        const run = await playPair(...g.pair(v));
        if (!current()) return;
        const point = this._gapPoint(v,run,g.a,g.b,g.a.last);
        if (!point) { g.failed = true; break; }
        results.push(point);
      }
      if (!g.failed) g.saved = g.results = results;
    } catch { g.failed = true; }
    finally {
      g.pending = false;
      if (current()) this._showGaps();
    }
  }

  // One measured pair at a time, outside the grid. Retain the half whose
  // endpoints still disagree, not a claim that the other half is uniform.
  // Reopening replays the same measurements as Measure. Commit the chain
  // only after every pair matches; a cancelled or partial replay is not a stop.
  async _measureBetween(probes = null) {
    const k = this._knob, m = k.map, impact = m?.impact, state = impact?.active;
    if (!state || state.pending || state.mid == null || !m.playPair) return;
    const {playPair} = m, {history,row} = state, at = k.at;
    const pending = state.pending = {job:k.job};
    const current = () => this._knob === k && k.job === pending.job && k.map === m && m.impact === impact &&
      impact.active === state && state.pending === pending && m.playPair === playPair && impact.edges.length;
    this._showBoundary();
    const verified = [];
    let bracket = history.at(-1);
    try {
      for (const probe of probes || [null]) {
        const mid = boundaryMidpoint(k.key,bracket);
        if (mid == null || (probe && mid !== probe[0])) return false;
        const base = await playPair(mid,impact.baseline);
        if (!current()) return;
        const trial = await playPair(mid,row);
        if (!current() || (probes && k.at !== at)) return;
        const a = base && this._reading(base), b = trial && this._reading(trial);
        if (!a || !b || (impact.by === 'step' && impact.step > Math.max(base.last,trial.last))) {
          state.failed = true;
          return false;
        }
        if (probe && (!sameFindingPath(a,probe[1]) || !sameFindingPath(b,probe[2]))) return false;
        const delta = this._mixDelta(trial,impact.by,impact.step,base);
        bracket = narrowBoundary(bracket,mid,delta);
        // Keep just this pair of series, not entire runs. Captures share
        // immutable brackets; evidence is deliberately outside the Trail key.
        boundaryEvidence.set(bracket,[mid,[...a],[...b]]);
        verified.push(bracket);
      }
      history.push(...verified);
      state.failed = false;
      return true;
    } catch {
      if (current()) { state.failed = true; return false; }
    } finally {
      if (current()) {
        state.pending = null;
        this._showBoundary();
        this._showTrail();
      }
    }
  }

  // Only reattach after every cell is measured.
  // Edge indices are transient: match the row and the original bracket.
  _restoreBoundary(m, edges) {
    const impact = m.impact, { selected, others } = impact.restore;
    delete impact.restore;
    impact.intervals = new Map();
    for (const saved of [selected, ...others]) {
      const {row, history} = saved;
      const first = history[0];
      const index = edges.findIndex(({x,y,a,b}) => m.rows[y] === row &&
        m.cols[x-1] === first.lo && m.cols[x] === first.hi && a === first.a && b === first.b);
      if (index < 0) {
        m.impact = null;
        this._toast('Captured boundary unavailable. No boundary selected.');
        return;
      }
      const {x,y} = edges[index];
      impact.intervals.set(x + ',' + y, { row, history:history.slice() });
      if (saved === selected) impact.edge = index;
    }
  }

  // A boundary brackets two sampled columns on the same row. The reference
  // is the staged row in each column, not the cell to its left.
  _showBoundary(move = 0) {
    const k = this._knob, m = k.map, impact = m?.impact, edges = impact?.edges;
    const grid = document.getElementById('knob-grid'), box = document.getElementById('mix-boundary');
    for (const c of grid.querySelectorAll('[data-boundary]')) c.removeAttribute('data-boundary');
    box.hidden = !edges?.length;
    if (box.hidden) {
      if (impact?.active) {
        impact.active.pending = null;
        impact.active = null;
      }
      return;
    }
    const index = impact.edge = ((impact.edge || 0) + move + edges.length) % edges.length;
    const {x,y,a,b} = edges[index], row = grid.rows[y+1];
    row.cells[x].toggleAttribute('data-boundary',true);
    row.cells[x+1].toggleAttribute('data-boundary',true);
    const states = impact.intervals ||= new Map(), key = x + ',' + y;
    if (!states.has(key)) states.set(key, {row:m.rows[y], history:[{lo:m.cols[x-1],hi:m.cols[x],a,b}]});
    const state = impact.active = states.get(key);
    if (state.pending?.job !== k.job) state.pending = null;
    const bracket = state.history.at(-1), {lo,hi} = bracket;
    const whole = !WIRE_KNOBS.includes(k.key);
    state.mid = boundaryMidpoint(k.key,bracket);
    const label = v => v === 0 ? this._knobText(k,v,true) : String(v);
    const text = `Boundary ${index+1}/${edges.length} · row ${this._knobText(k.two,state.row,true)} vs ${this._knobText(k.two,impact.baseline,true)}`;
    this._write(box.querySelector('b'),text + (state.history.length > 1 ? ` · within ${label(m.cols[x-1])}–${label(m.cols[x])}` : ''));
    this._write(box.querySelector('span'),`${label(lo)}: ${bracket.a || 'same'} · ${label(hi)}: ${bracket.b || 'same'}` +
      (state.failed ? ' · No reading' : ''));
    const back = document.getElementById('mix-wider'), measure = document.getElementById('mix-between');
    for (const button of box.querySelectorAll(':scope > button')) button.disabled = edges.length < 2 || !!state.pending;
    back.parentNode.hidden = state.mid == null && state.history.length === 1;
    back.disabled = !!state.pending || state.history.length < 2;
    if (state.mid == null && document.activeElement === measure) back.focus({preventScroll:true});
    measure.disabled = state.mid == null;
    if (state.pending) measure.setAttribute('aria-busy','true'); else measure.removeAttribute('aria-busy');
    if (move) this._showTrail();
    this._write(measure, state.pending ? 'Measuring…' : state.mid == null ? (whole ? 'Adjacent values' : 'Precision limit') : 'Measure ' + label(state.mid));
  }

  // What each pair ends at. A line between two cells: those runs differ at some step. No line: they
  // are the same run for the watched node, so the knob did nothing to it there.
  _drawMap() {
    const k = this._knob, grid = document.getElementById('knob-grid'), { map: m, two: t, watch } = k;
    this._lensControls();
    const lens = this._activeLens();
    k.matches = [];
    const two = !!lens && k.lensB != null;
    k.ties = k.paths = k.measuredSteps = k.measuredPaths = 0;
    k.tiesB = k.measuredB = k.measuredBoth = 0;
    if (!t || !m) { grid.replaceChildren(); this._showGaps(); this._showBoundary(); return this._showCell(); }
    const shape = [m.key, m.cols, m.rows].join('|');
    if (grid.dataset.shape !== shape || !grid.rows.length) {
      const row = (tag, list) => { const tr = document.createElement('tr'); tr.setAttribute('role', 'row'); tr.append(...list.map((v, i) => Object.assign(document.createElement(i ? tag : 'th'), { textContent: v }))); return tr; };
      grid.replaceChildren(document.createElement('caption'), row('th', ['', ...m.cols.map(v => this._knobText(k,v,true))]), ...m.rows.map(w => row('td', [this._knobText(t,w,true), ...m.cols.map(() => '')])));
      [...grid.rows].forEach((tr, y) => [...tr.cells].forEach((c, x) => { c.setAttribute('role', !y ? 'columnheader' : x ? 'gridcell' : 'rowheader'); if (y && x) c.id = `knob-cell-${x}-${y}`; }));
      grid.dataset.shape = shape;
    }
    const run = (x, y) => { const r = this._cellRun(m.cols[x], m.rows[y]); return r?.values.has(watch) ? r : null; }, end = r => this._reading(r)[lens ? lens.step : r.last];
    const ends = this._cellRuns().filter(r => r.values.has(watch)).map(end).filter(isFinite), lo = Math.min(...ends), hi = Math.max(...ends), names = this._axes(), held = this._tried(k, t).length;
    if (m.impact && (lens || m.impact.watch !== watch || m.impact.measure !== k.measure ||
        m.impact.to !== k.value || m.impact.baseline !== t.value)) m.impact = null;
    const impact = m.impact;
    const edges = [];
    let previous;
    grid.caption.textContent = `→ ${names[0]}  ↓ ${names[1]}`;
    if (impact) {
      const mode = impact.by === 'path' ? 'whole run' : impact.by === 'end' ? 'last value' : 'step ' + impact.step;
      const source = k.all.get(this._knobRef(k)).name;
      grid.caption.textContent = `→ ${source}, ${names[0]} · ↓ ${t.name}, ${names[1]} · ${this._readingName()} at end · ${this._knobText(k,impact.from)} → ${this._knobText(k,k.value)}. • differs from row ${this._knobText(t,t.value)} in this column (${mode})`;
    }
    m.cols.forEach((v,i) => grid.rows[0].cells[i+1].toggleAttribute('data-mix-anchor', !!impact && (v === impact.from || v === k.value)));
    m.rows.forEach((w,i) => grid.rows[i+1].cells[0].toggleAttribute('data-mix-anchor', !!impact && w === t.value));
    m.rows.forEach((w, y) => m.cols.forEach((v, x) => {
      const c = grid.rows[y + 1].cells[x + 1], r = run(x, y), right = run(x + 1, y), below = run(x, y + 1);
      if (c.dataset.response) { delete c.dataset.response; c.removeAttribute('title'); }
      const values = this._reading(r);
      const measured = !!lens && Number.isFinite(values?.[lens.step]);
      const complete = measured && values.length === lens.trial.length && values.every(Number.isFinite);
      if (measured) k.measuredSteps++;
      if (complete) k.measuredPaths++;
      const tie = measured && sameReading(lens.trial[lens.step], values[lens.step]);
      const path = tie && complete && values.every((v,i) => readsSame(v, lens.trial[i]));
      if (tie) k.ties++;
      if (path) k.paths++;
      const hasB = two && Number.isFinite(values?.[k.lensB]);
      const tieB = hasB && sameReading(lens.trial[k.lensB],values[k.lensB]);
      if (hasB) k.measuredB++;
      if (tieB) k.tiesB++;
      if (measured && hasB) k.measuredBoth++;
      const hit = two ? tie && tieB : k.byPath ? path : tie;
      c.classList.toggle('lens-tie', !two && tie && !hit);
      if (hit) k.matches.push([v,w]);
      c.classList.toggle('lens-hit', hit);
      const reading = !r ? 'not played yet' : end(r) == null ? 'not reached' : fmtStat(end(r));
      const membership = !r ? 'not played yet' : !measured || !hasB ? 'not reached' :
        hit ? 'both' : tie ? 'A only' : tieB ? 'B only' : 'neither';
      const tag = !r ? '' : !measured || !hasB ? 'n/a' : hit ? 'A+B' : tie ? 'A' : tieB ? 'B' : '–';
      this._write(c, two ? tag : !r ? '' : end(r) == null ? 'n/a' : reading);
      c.classList.toggle('only-a', two && hasB && tie && !tieB);
      c.classList.toggle('only-b', two && measured && tieB && !tie);
      c.style.setProperty('--heat', !two && r && hi > lo && isFinite(end(r)) ? `${Math.round((end(r) - lo) / (hi - lo) * 34)}%` : '0%');
      c.classList.toggle('edge-x', !!(r && right && !samePath(r, right, watch, k.measure)));
      c.classList.toggle('edge-y', !!(r && below && !samePath(r, below, watch, k.measure)));
      c.classList.toggle('own', !k.routeKey && !held && v === k.start && w === t.start);   // the model as it is
      c.setAttribute('aria-selected', String(v === k.value && w === t.value));
      const baseline = impact && run(x,m.rows.indexOf(t.value));
      const delta = baseline && r && this._mixDelta(r,impact.by,impact.step,baseline);
      if (impact) {
        // Missing samples break adjacency. Two runs already over at the
        // selected step do not establish a measured 'same' side.
        const available = r && baseline && this._reading(r) && this._reading(baseline) &&
          (impact.by !== 'step' || impact.step <= Math.max(r.last,baseline.last));
        const current = available ? delta : undefined;
        c.title = !baseline || !r ? 'Measuring…' : !available ? 'No reading' :
          delta || 'Same as row ' + this._knobText(t,t.value);
        if (x && current !== undefined && previous !== undefined && !!previous !== !!current)
          edges.push({x,y,a:previous,b:current});
        previous = current;
      }
      c.toggleAttribute('data-mix-delta', !!delta);
      if (!impact) c.removeAttribute('title');
      const observation = two ? membership + ', A at ' + lens.step + ': ' + reading +
        ', B at ' + k.lensB + ': ' + (hasB ? fmtStat(values[k.lensB]) : r ? 'not reached' : 'not played yet') :
        reading + (lens ? ', step ' + lens.step + (hit ? ', match' : tie ? ', step only' : '') : '');
      c.setAttribute('aria-label', `${names[0]} ${this._knobText(k,v)}, ${names[1]} ${this._knobText(k.two,w)}: ${observation}${impact ? ', ' + c.title : ''}`);
    }));
    if (impact) {
      const complete = this._cellRuns().length === m.cols.length * m.rows.length;
      impact.edges = complete ? edges : [];
      if (complete && impact.restore) this._restoreBoundary(m, edges);
    }
    this._showBoundary();
    this._showGaps();
    this._matchResponses(grid, lens, names);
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
    for (const c of grid.querySelectorAll('.lens-picked')) c.classList.remove('lens-picked');
    if (k.inspect && this._activeLens()) grid.rows[m.rows.indexOf(k.inspect[1])+1]?.cells[m.cols.indexOf(k.inspect[0])+1]?.classList.add('lens-picked');
    if (k.cell) at?.classList.add('at');
    if (at) grid.setAttribute('aria-activedescendant', at.id);
    const said = [`${names[0]} ${this._knobText(k,v)}, ${names[1]} ${this._knobText(k.two,w)}`], done = this._cellRuns().length, all = m.cols.length * m.rows.length;
    const lens = this._activeLens();
    if (m.impact && k.cell && at?.title) said.push(at.title);
    if (lens) {
      this._lensCount(done, all);
      this._lensChart();
      const values = this._reading(r), value = values?.[lens.step];
      if (values) {
        const split = lens.trial.findIndex((z,i) => i < values.length && !readsSame(z, values[i]));
        said.push(value == null ? 'Step not reached' : fmtStat(value) + ' at step ' + lens.step);
        if (k.lensB != null) said.push(Number.isFinite(values[k.lensB]) ? fmtStat(values[k.lensB]) + ' at step ' + k.lensB : 'Step ' + k.lensB + ' not reached');
        said.push(split >= 0 ? 'First differs at ' + split : values.length === lens.trial.length ? 'Same trace' : 'Ends at ' + (lens.trial.length-1) + ' / ' + (values.length-1));
      }
    } else if (r?.values.has(k.watch) && n) said.push(`${this._readingName()} ${fmtStat(this._reading(r)[r.last])} at step ${r.last}`);
    const line = (name, list, runs) => {
      if (list.length < 2 || runs.some(t => !t?.values.has(k.watch))) return;
      const ways = runs.filter((t, i) => !runs.slice(0, i).some(u => samePath(t, u, k.watch, k.measure))).length;
      said.push(`${name} ${fmtStat(list[0])} to ${fmtStat(list.at(-1))}: ${ways === 1 ? 'no difference' : `${ways} different runs`}`);
    };
    if (!lens) line(names[0], m.cols, m.cols.map(c => this._cellRun(c, w)));
    if (!lens) line(names[1], m.rows, m.rows.map(q => this._cellRun(v, q)));
    if (done < all) said.push(`Runs ${done}/${all}`);
    grid.setAttribute('aria-busy', String(done < all));
    document.getElementById('knob-map-said').setAttribute('aria-live', document.activeElement === grid || k.cell || done < all ? 'off' : 'polite');   // the cell itself says it then
    this._sayKnob(said, 'knob-map-said');
  }

  // Keep it: the preview ran from a reset, so the canvas goes back to one too.
  _applyKnob() {
    const k = this._knob, ran = this.engine.step, tried = this._tried();
    if (!tried.length || k.routeKey) return;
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
