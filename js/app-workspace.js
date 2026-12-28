// The workspace of Try a change: the canvas stays in the middle, what is turned and what is watched are beside it, and
// the mixer is below in a dock that can be resized. These are the same controls as in the small panel, moved, not
// copied: everything that is being tried is in this._knob and is not touched by going from one to the other.
// Here a click on a node listens to it, and the setting on the slider stays. Where the window is too small for all
// of it the small panel is used, and the workspace comes back with the room.

const DOCK = { min: 96, start: 176, step: 16 };

class AppWorkspace {
  _wideFits() { return this._wideRoom || (this._wideRoom = Object.assign(matchMedia('(min-width: 1000px) and (min-height: 560px)'), { onchange: () => this._syncWide() })); }

  _wantsWide() { try { return localStorage.getItem('sim_try_compact') !== '1'; } catch (e) { return !this._compact; } }

  // Chosen by the button, or by Escape. Kept for the next visit.
  _setWide(on) {
    this._compact = !on;
    try { if (on) localStorage.removeItem('sim_try_compact'); else localStorage.setItem('sim_try_compact', '1'); } catch (e) { /* only for this visit */ }
    this._syncWide();
    this._announce(on ? 'Workspace' : 'Small panel');
  }

  // The one place that goes from one to the other: on opening, closing, the button, Escape and a resized window.
  _syncWide() {
    const $ = i => document.getElementById(i), box = $('knob'), held = $('knob-held'), fits = this._wideFits().matches, on = !!this._knob && fits && this._wantsWide(), b = $('knob-wide');
    b.hidden = !fits;
    if (on === !!this._wide) return;
    if (!this._wideBound) this._bindWide();
    // Moving an element takes the keyboard from it. A number typed counts, as when leaving the field.
    const had = box.contains(document.activeElement) ? document.activeElement : null, view = this._viewOf();
    had?.blur();
    this._wide = on;
    document.body.classList.toggle('workspace', on);
    box.classList.toggle('wide', on);
    box.classList.remove('small');
    $('knob-small').setAttribute('aria-pressed', 'false');
    if (on) { $('stage').after(box); box.append(held); }
    else { $('minimap').before(box); $('knob-turn').children[1].after(held); }
    b.title = on ? 'Small panel on the canvas' : 'Workspace: canvas, chart and mixer side by side';
    b.setAttribute('aria-label', on ? 'Small panel' : 'Workspace');
    b.replaceChildren(this._faIcon(on ? 'compress' : 'expand'));
    // The timeline is below the canvas too. It comes back, unless it was opened meanwhile.
    if (on) { this._wideTimeline = this._timelineVisible; if (this._timelineVisible) $('btn-timeline').click(); this._sizeDock(this._dock || DOCK.start); }
    else if (this._wideTimeline && !this._timelineVisible) $('btn-timeline').click();
    this.renderer._rect = null;
    this._swapView(on, view);
    this._minimap.update();
    // Rows are made for one or the other.
    $('knob-held-list').replaceChildren();
    if (on) this._startStrips();
    if (this._knob) { this._showHeld(); this._showTake(); this._drawKnob(); this._playKnob(); }
    if (had?.getClientRects().length) had.focus({ preventScroll: true }); else if (had && this._knob) (on ? $('knob-range') : b).focus();
  }

  // ── The canvas ──
  _viewOf() { const R = this.renderer; return [R._panX, R._panY, R._scale].join(); }

  // Each of the two has its view, and going there and back moves nothing. One that was moved by hand is kept, and
  // so is one for something else that is turned or watched now.
  _swapView(on, now) {
    const v = this._views, k = this._knob, of = k ? `${k.id} ${k.watch}` : v?.of, [from, to] = on ? ['small', 'wide'] : ['wide', 'small'];
    if (v?.[from] === now && (!on || v.of === of)) this.renderer.setPan(...v[to].split(',').slice(0, 2).map(Number));
    else if (on) this._showWorked();
    this._views = { of, [from]: now, [to]: this._viewOf() };
  }

  // What is turned and what is watched are in sight. The canvas is moved only if they are not, and as little as that takes.
  _showWorked() {
    const R = this.renderer, k = this._knob, d = this.diagram, c = d.connections.get(k.id), r = R.canvasRect(), edge = 56;
    const at = [c?.sourceId, c?.targetId, k.id, k.watch].map(id => d.nodes.get(id)).filter(Boolean).map(n => ({ x: n.x * R._scale + R._panX, y: n.y * R._scale + R._panY }));
    const by = (list, size) => { const lo = Math.min(...list), hi = Math.max(...list); return lo < edge ? edge - lo : hi > size - edge ? Math.max(edge - lo, size - edge - hi) : 0; };
    if (at.length) R.setPan(R._panX + by(at.map(p => p.x), r.width), R._panY + by(at.map(p => p.y), r.height));
  }

  // ── Listening ──
  // Pressed on the canvas, or reached there with Tab.
  _listenTo(id) {
    const n = this.diagram.nodes.get(id);
    if (!this._wide || !n) return;
    if (!this._canWatch(n)) return this._toast(`${n.label || n.type} has no limit and always reads the same`);
    if (id === this._knob.watch) return;
    this._watch(id);
    this._announce(`Watching ${n.label || n.type}`);
  }

  // The way from listening to turning: the watched node goes on the slider. What was turned is held.
  _showTake() {
    const k = this._knob, b = document.getElementById('knob-take'), n = this.diagram.nodes.get(k?.watch), can = !!n && n.id !== k.id && knobsOf(this.diagram, n.id).length > 0;
    b.disabled = !can;
    b.style.visibility = can || n?.id === k?.id ? '' : 'hidden';   // its place stays
    this._write(b, can ? `Turn ${n.label || n.type}` : 'On the slider');
  }

  // ── The strips of the mixer ──
  // The one on the slider has a strip too. A strip keeps its place while it is there: a slider that is moved in the
  // page loses the drag.
  _strips(refs) {
    const k = this._knob, own = this._knobRef(k), all = refs.includes(own) ? refs : [own, ...refs];
    let old = k.strips || [];
    // Another setting on the slider takes the place of the one before, unless that one stays.
    if (!all.includes(k.own) && !old.includes(own)) old = old.map(ref => ref === k.own ? own : ref);
    k.own = own;
    old = old.filter(ref => all.includes(ref));
    return k.strips = [...old, ...all.filter(ref => !old.includes(ref))];
  }

  // What comes next along the wires, up to two, so there is something to play against. Only the first time in a diagram.
  _startStrips() {
    const k = this._knob, d = this.diagram;
    if (this._stripsOf === this._doc || k.pins.size || k.tried.size || this._slim(this._mcNum('knob-steps', 1, 1000, 50))) return;
    this._stripsOf = this._doc;
    const wires = [...d.connections.values()].filter(c => c.type === ConnectionType.RESOURCE), seen = new Set([k.id]), next = [d.connections.get(k.id)?.targetId ?? k.id];
    for (const at of next) {
      const x = at !== k.id && ['processTime', 'capacity', 'inputAmount'].map(key => k.all.get(`${at} ${key}`)).find(Boolean);
      if (x) k.pins.set(this._knobRef(x), { id: x.id, key: x.key });
      if (k.pins.size === 2) return;
      for (const c of wires) if (c.sourceId === at && !seen.has(c.targetId)) { seen.add(c.targetId); next.push(c.targetId); }
    }
  }

  // Taking hold of a strip puts it on the slider. The watched node stays, and so does the strip that was played before.
  _grab(ref) {
    const k = this._knob, own = this._knobRef(k);
    if (ref === own) return;
    for (const [r, x] of [[own, k], [ref, k.all.get(ref)]]) if (!k.pins.has(r)) k.pins.set(r, { id: x.id, key: x.key });
    const { id, key } = k.all.get(ref);
    Object.assign(k, { prev: { id: k.id, key: k.key }, id, key, peek: null });
    this._refreshKnob();
    this._selectKnob();
  }

  _strip(ref) {
    const el = (tag, props) => Object.assign(document.createElement(tag), props), back = el('button', { className: 'btn' }), range = el('input', { type: 'range' }), field = el('input', { type: 'number', step: 'any' }), hand = el('div', { className: 'knob-hand' });
    const turn = v => { const k = this._knob; k.held = null; this._turnTo(k, v); this._showKnob(); this._playKnob(); };
    this._holdable(range, () => this._grab(ref));
    range.oninput = () => { this._grab(ref); if (this._knob.drag?.off) range.value = String(this._knob.value); else turn(range.valueAsNumber); };
    field.onchange = () => { if (!this._knob?.all.has(ref)) return; this._grab(ref); turn(this._typed(this._knob, field)); field.value = String(this._knob.value); };
    back.onclick = () => { this._grab(ref); turn(this._knob.start); range.focus(); };
    hand.append(back, range, field);
    return hand;
  }

  _showStrip(li, x, value) {
    const [back, range, field] = li.querySelector('.knob-hand').children, name = `${x.name}, ${x.label}`;
    this._scaleTo(range, x, x.value, value);
    this._fillKnob(field, { ...x, value });
    this._write(back, fmtStat(x.value));
    back.disabled = value === x.value;
    back.title = `Back to ${fmtStat(x.value)}`;
    for (const [e, says] of [[back, `${name}: ${back.title}`], [range, `Turn ${name}`], [field, `${name}, value`]]) e.setAttribute('aria-label', says);
    field.min = String(x.min);
    li.classList.toggle('turned', value !== x.value);
    li.lastChild.disabled = li.classList.contains('at') && value === x.value;   // the one on the slider stays
  }

  // What a meter counts: whole runs, where they end, or what they read at the step looked at.
  _counted() {
    const by = this._wide ? document.getElementById('knob-count').value : 'path', k = this._knob, end = k?.view?.last ?? 0;
    return { by, step: by === 'step' ? Math.min(this._lookedAt() ?? end, end) : 0 };
  }

  // The watched node beside the strips. Pressed, it goes to where the two runs part.
  _showHeard() {
    const { said, split } = this._knob, b = document.getElementById('knob-heard');
    this._write(b, said.join('. '));
    b.disabled = split === null;
  }

  // ── The dock ──
  _sizeDock(h) {
    const max = Math.max(DOCK.min, Math.round(document.getElementById('main').clientHeight / 2)), bar = document.getElementById('knob-size');
    h = Math.round(Math.max(DOCK.min, Math.min(max, h)));
    document.getElementById('main').style.setProperty('--dock', `${h}px`);
    for (const [a, v] of [['now', h], ['min', DOCK.min], ['max', max], ['text', `${h} pixels`]]) bar.setAttribute(`aria-value${a}`, String(v));
    this.renderer._rect = null;
    return this._dock = h;
  }

  _bindWide() {
    this._wideBound = true;
    const $ = i => document.getElementById(i), bar = $('knob-size');
    let drag = null;
    const end = back => { if (!drag) return; if (back) this._sizeDock(drag.h); drag = null; bar.classList.remove('on'); };
    bar.onpointerdown = e => { if (e.button !== 0) return; e.preventDefault(); bar.focus(); bar.setPointerCapture(e.pointerId); drag = { id: e.pointerId, y: e.clientY, h: this._dock }; bar.classList.add('on'); };
    bar.onpointermove = e => { if (drag?.id === e.pointerId) this._sizeDock(drag.h + drag.y - e.clientY); };
    bar.onpointerup = () => end(false);
    bar.onpointercancel = () => end(true);
    bar.ondblclick = () => this._sizeDock(DOCK.start);
    bar.onkeydown = e => {
      if (e.key === 'Escape' && drag) { e.stopPropagation(); return end(true); }
      const to = { ArrowUp: this._dock + DOCK.step, ArrowDown: this._dock - DOCK.step, Home: DOCK.min, End: Infinity, Enter: DOCK.start }[e.key];
      if (to === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault(); e.stopPropagation();
      this._sizeDock(to);
    };
    $('knob-count').onchange = () => this._drawKnob();
    $('knob-heard').onclick = () => this._stayAt(this._knob.split);
    window.addEventListener('resize', () => { if (this._wide) this._sizeDock(this._dock); });
  }
}
App._mixin(AppWorkspace);
