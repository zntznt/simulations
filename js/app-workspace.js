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
    if (this._knob) { this._showHeld(); this._showTake(); this._drawKnob(); }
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
    window.addEventListener('resize', () => { if (this._wide) this._sizeDock(this._dock); });
  }
}
App._mixin(AppWorkspace);
