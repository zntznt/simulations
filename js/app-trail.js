// The way back in Try a change: undo of a turn, and the trail, a numbered stop for each set of changes that was played.
// Going to a stop brings back the whole experiment: what is turned, the mixer, the node, the step, the length, the map
// and the flow. Nothing here touches the model, its undo or the run on screen, and nothing is saved with the diagram.
// k.noted is what was turned after the last edit. Whatever turned something since then is found by comparing, so one
// place sees every way to turn. While the slider is held (k.drag) nothing is compared: a drag is one edit.
// k.past has what undo goes back to: { tried, put } from before a turn, or { whole } from before a recall.

const sameTurns = (a, b) => a.size === b.size && [...a].every(([ref, t]) => b.get(ref)?.value === t.value);

class AppTrail {
  // The stops of the open diagram. They stay while the page does, also with the panel closed or another diagram open.
  _trailOf() {
    const all = this._trails || (this._trails = new Map());
    if (!all.has(this._doc)) all.set(this._doc, { stops: [], count: 0 });
    return all.get(this._doc);
  }

  // ── Undo ──
  _noteAs() { const k = this._knob; k.noted = { tried: new Map(k.tried), put: k.put }; }

  _note() {
    const k = this._knob, { tried, put } = k.noted;
    if (k.drag || sameTurns(tried, k.tried)) return;
    k.past.push({ tried, put, says: this._turnSays(tried, k.tried), at: performance.now() });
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
      if (e.whole) { this._restore(e.whole); break; }
      const tried = new Map([...e.tried].filter(([ref, t]) => { const x = k.all.get(ref); return x && x.value !== t.value; }));
      if (sameTurns(tried, k.tried)) continue;
      Object.assign(k, { tried, put: e.put });
      this._noteAs();
      this._refreshKnob();
      break;
    }
    this._sayTrail(e ? `Undone: ${e.says}` : 'Nothing left to undo');
    this._showTrail();
    if (!k.past.length) document.getElementById('knob-range').focus();   // the button is off now
  }

  // ── The whole experiment ──
  _experiment() {
    const k = this._knob;
    return {
      id: k.id, key: k.key, tried: [...k.tried.values()], pins: [...k.pins.values()], put: k.put, watch: k.watch,
      steps: k.steps, at: k.at ?? null, jumps: [...k.jumps],
      flow: this._flowOn(), wire: k.wire ?? null, map: this._mapOn(), two: k.two && { id: k.two.id, key: k.two.key },
      grid: k.map && { cols: k.map.cols, rows: k.map.rows },
    };
  }

  _restore(e) {
    const k = this._knob, $ = i => document.getElementById(i), byRef = list => new Map(list.map(t => [this._knobRef(t), t])), was = k.id;
    // Before a recall there can be an item that was deleted since. Then what is on the slider or watched now stays.
    if (knobsOf(this.diagram, e.id).length) Object.assign(k, { id: e.id, key: e.key });
    if (this.diagram.nodes.has(e.watch)) k.watch = e.watch;
    Object.assign(k, { tried: byRef(e.tried), pins: byRef(e.pins), put: e.put, at: e.at, jumps: [...e.jumps], wire: e.wire, two: e.two, flow: null, point: null, hover: null, held: null, cell: null, peek: null });
    if (e.grid) k.map = { ...e.grid, key: null, axes: this._mapAxes(e.steps, e, e.two), runs: new Map() };   // the same cells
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
  _playedKey(e) { return JSON.stringify([e.steps, e.tried.map(t => [t.id, t.key, t.value]).sort()]); }
  _wholeKey(e) { return JSON.stringify([this._playedKey(e), e.id, e.key, e.pins.map(p => this._knobRef(p)).sort(), e.watch, e.at, e.flow && (e.wire ?? this._flowWire()), e.map && [e.two, e.grid?.cols, e.grid?.rows]]); }

  // The stops of the model as it is now with this key.
  _stopsWith(key, value) { const { trail, modelKey } = this._knob; return trail.stops.filter(s => s.model === modelKey && s[key] === value); }

  // A pause after a turn that has been played makes a stop. Going on turning puts it off.
  _settle() {
    const k = this._knob;
    clearTimeout(k.settling);
    k.settling = setTimeout(() => {
      if (this._knob !== k || k.drag || !k.tried.size || !this._played()) return;
      const e = this._experiment();
      if (this._stopsWith('played', this._playedKey(e)).length) return;
      const stop = this._addStop(e);
      this._sayTrail(`${stop.n}. ${stop.says}`, 'quietly');
    }, 400);
  }

  _played() { const k = this._knob; return !!(k.before && k.after && k.played === k.value); }

  _addStop(e, kept = false) {
    const { trail, modelKey } = this._knob, stop = { n: ++trail.count, model: modelKey, e, kept, played: this._playedKey(e), whole: this._wholeKey(e), says: this._stopSays(e) };
    trail.stops.push(stop);
    // The last 20 it made by itself. Captured ones all stay.
    const own = trail.stops.filter(s => !s.kept);
    if (own.length > 20) trail.stops.splice(trail.stops.indexOf(own[0]), 1);
    this._showTrail();
    return stop;
  }

  // What was turned and what the watched node read, both from the runs on screen now.
  _stopSays(e) {
    const k = this._knob, { before: a, after: b } = k, n = this.diagram.nodes.get(e.watch), turned = e.tried.map(t => { const x = k.all.get(this._knobRef(t)); return `${x.name}, ${x.label} ${fmtStat(x.value)} → ${fmtStat(t.value)}`; });
    const step = t => Math.min(e.at ?? t.last, t.last), read = t => fmtStat(t.values.get(e.watch)[step(t)]), said = f => (a === b || f(a) === f(b) ? f(a) : `${f(a)} → ${f(b)}`);
    return [`${n.label || n.type} ${said(read)} at step ${said(step)}`, turned.join(', ') || 'As in the model', ...(e.flow ? ['Compare flow'] : []), ...(e.map ? ['Map'] : [])].join('. ');
  }

  // The step pointed at on the way to the button is part of it.
  _capture() {
    const k = this._knob, e = { ...this._experiment(), at: k.at ?? k.held ?? null }, whole = this._wholeKey(e), same = this._stopsWith('whole', whole), kept = same.find(s => s.kept), stop = kept || same[0] || this._addStop(e, true);
    stop.kept = true;
    this._showTrail();
    this._sayTrail(`${kept ? 'Already captured' : 'Captured'} as ${stop.n}. ${stop.says}`);
  }

  _goToStop(stop) {
    const k = this._knob;
    if (stop.model !== k.modelKey) return this._sayTrail(`${stop.n} is from another version of the model. Nothing changed`);
    const now = this._experiment();
    if (this._wholeKey(now) !== stop.whole) {
      k.past.push({ whole: now, says: `going to ${stop.n}` });
      if (k.past.length > 60) k.past.shift();
      this._restore({ ...stop.e, put: k.put });
    }
    this._showTrail();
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

  _showTrail() {
    const k = this._knob, $ = i => document.getElementById(i), { stops } = k.trail, e = this._experiment(), whole = this._wholeKey(e), played = this._playedKey(e), list = $('knob-stops'), last = k.past.at(-1);
    const old = new Map([...list.children].map(li => [li.stop, li])), rows = stops.map(s => old.get(s) || this._stopRow(s));
    for (const [s, li] of old) if (!stops.includes(s)) li.remove();
    rows.forEach((li, i) => {
      if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null);
      const s = li.stop, b = li.firstChild, other = s.model !== k.modelKey, here = !other && s.whole === whole, like = !other && !here && s.played === played;
      b.classList.toggle('kept', s.kept);
      b.classList.toggle('like', like);
      b.setAttribute('aria-current', String(here));
      b.setAttribute('aria-disabled', String(other));
      const label = `${s.kept ? 'Captured ' : ''}${s.n}${other ? ', other version of the model' : like ? ', same changes as now' : ''}. ${s.says}`;
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
    });
    // Where it is now is in sight, without moving the panel.
    const at = rows.find(li => li.firstChild.getAttribute('aria-current') === 'true') || rows.findLast(li => li.firstChild.classList.contains('like'));
    if (at && k.inSight !== at && list.clientWidth) { k.inSight = at; if (at.offsetLeft < list.scrollLeft || at.offsetLeft + at.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = at.offsetLeft - list.clientWidth / 2; }
    $('knob-capture').disabled = !this._played();
    $('knob-undo').disabled = !last;
    this._write($('knob-undo'), last?.whole ? 'Undo recall' : 'Undo turn');
    $('knob-undo').title = last ? `Undo ${last.says}. The model stays as it is.` : 'Undo what you turned here, not the model';
    $('knob-unstay').hidden = k.at == null;
    this._write($('knob-unstay').firstChild, `Step ${k.at}`);
  }

  _stopRow(stop) {
    const li = document.createElement('li'), b = Object.assign(document.createElement('button'), { className: 'btn', textContent: stop.n });
    li.stop = stop;
    b.onclick = () => this._goToStop(stop);
    b.onpointerenter = b.onfocus = () => this._sayTrail(b.getAttribute('aria-label'), 'passing');
    b.onpointerleave = b.onblur = () => { if (this._knob) this._sayTrail(this._knob.trailSaid, 'passing'); };
    li.append(b);
    return li;
  }

  // ── The slider held ──
  // From press to release, by mouse, finger or a key held down, is one edit.
  _letGo() {
    const k = this._knob;
    if (!k?.drag) return;
    k.drag = null;
    this._showKnob();
    this._note();
    this._settle();
    this._showTrail();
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
    this._holdable(range);
    document.addEventListener('pointerup', e => { if (ours(e)) up(); }, true);
    document.addEventListener('pointercancel', e => { if (ours(e)) { this._dropDrag(); up(); } }, true);
    // The keyboard can be anywhere: Safari does not focus a slider that is dragged.
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && held('pointer')) { e.preventDefault(); e.stopImmediatePropagation(); if (!this._knob.drag.off) this._dropDrag(); } }, true);
    $('knob-undo').onclick = () => this._undoTurn();
    $('knob-capture').onclick = () => this._capture();
    $('knob-unstay').onclick = () => { this._stayAt(null); $('knob-capture').focus(); };
  }
}
App._mixin(AppTrail);
