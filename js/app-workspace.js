// The workspace of Try a change: the canvas stays in the middle, what is turned and what is watched are beside it, and
// the mixer is below in the dock (app-dock.js). These are the same controls as in the small panel, moved, not
// copied: everything that is being tried is in this._knob and is not touched by going from one to the other.
// Here a click on a node listens to it, and the setting on the slider stays. Where the window is too small for all
// of it the small panel is used, and the workspace comes back with the room.

// The same comparison for a live Mixer strip and a recorded boundary.
function mixSeriesDelta(a, b, by, step) {
  if (!a || !b) return null;
  const pair = (x,y) => fmtStat(x) + ' → ' + fmtStat(y);
  if (by === 'end') return readsSame(a.at(-1), b.at(-1)) ? null : 'Last: ' + pair(a.at(-1), b.at(-1));
  if (by === 'path') {
    for (step = 0; step < Math.min(a.length, b.length); step++) {
      if (!readsSame(a[step], b[step])) break;
    }
  }
  if (step >= Math.max(a.length, b.length)) return null;
  if (step >= Math.min(a.length, b.length)) return `step ${step}: ${step >= a.length ? 'ended → ' + fmtStat(b[step]) : fmtStat(a[step]) + ' → ended'}`;
  return readsSame(a[step], b[step]) ? null : `step ${step}: ${pair(a[step], b[step])}`;
}

class AppWorkspace {
  _wideFits() { return this._wideRoom || (this._wideRoom = Object.assign(matchMedia('(min-width: 1000px) and (min-height: 560px)'), { onchange: () => { this._roomPending = true; this._syncWide(); } })); }

  // The full controls are there: beside the canvas, or in compact Fieldwork. Where they are is this._wide alone.
  _fieldOn() { return !!(this._wide || this._pocket); }

  _wantsWide() { try { return localStorage.getItem('sim_try_compact') !== '1'; } catch (e) { return !this._compact; } }

  // Chosen by the button, or by Escape. Kept for the next visit.
  _setWide(on) {
    this._compact = !on;
    try { if (on) localStorage.removeItem('sim_try_compact'); else localStorage.setItem('sim_try_compact', '1'); } catch (e) { /* only for this visit */ }
    this._syncWide();
    this._announce(on ? 'Workspace' : 'Small panel');
  }

  // The one place that goes from one to the other: on opening, closing, the button, Escape and a resized window.
  // Three places: the workspace, compact Fieldwork (this._pocket) and the small panel. Compact Fieldwork is there when
  // it was asked for (this._pocketWanted), or when the window gets too small for a workspace that is open.
  _syncWide() {
    // The window got another size. A slider that is held is let go first: moved in the page it loses the drag.
    if (this._roomPending) {
      if (this._knob?.drag) return;
      this._roomPending = false;
      this._syncDock();
    }
    const $ = i => document.getElementById(i), box = $('knob'), held = $('knob-held'), fits = !!this._docked, on = !!this._knob && fits && this._wantsWide(), b = $('knob-wide');
    const wasWide = !!this._wide, wasPocket = !!this._pocket, was = wasWide || wasPocket;
    if (!this._knob || on) this._pocketWanted = null;
    else if (wasWide && !fits) this._pocketWanted = { back: false };
    const pocket = !!this._pocketWanted, field = on || pocket, moved = on !== wasWide;
    b.hidden = !fits;
    if (!moved && pocket === wasPocket) return;
    if (!this._wideBound) this._bindWide();
    // Moving an element takes the keyboard from it. A number typed counts, as when leaving the field.
    const had = box.contains(document.activeElement) ? document.activeElement : null, view = this._viewOf();
    had?.blur();
    this._wide = on;
    this._pocket = pocket;
    if (pocket && !wasPocket) { this._pocketPane = wasWide ? this._paneOf(had) : 'play'; this._pocketFrom = null; }
    if (this._knob) this._knob.sample = null;
    document.body.classList.toggle('workspace', on);
    document.body.classList.toggle('pocket-field', pocket);
    box.classList.toggle('wide', field);
    box.classList.toggle('pocket', pocket);
    box.classList.remove('small');
    this._markPocket();
    $('knob-small').setAttribute('aria-pressed', 'false');
    if (moved) { if (on) $('stage').after(box); else $('minimap').before(box); }
    if (!field) $('knob-turn').children[1].after(held); else if (held.parentNode !== box) box.append(held);
    this._placeTrail();
    if (moved) {
      b.title = on ? 'Small panel on the canvas' : 'Workspace: canvas, chart and mixer side by side';
      b.setAttribute('aria-label', on ? 'Small panel' : 'Workspace');
      b.replaceChildren(this._faIcon(on ? 'compress' : 'expand'));
      // The mixer goes in the dock. What was there comes back after it.
      if (on) { if (this._tab !== 'mixer') this._tabBefore = this._tab; this._dockTab('mixer'); } else if (this._tab === 'mixer' || this._tab === 'diagrams') this._dockTab(this._tabBefore === 'diagrams' ? null : this._tabBefore || null);
      else if (!this._docked) this._tabBefore = null;
    }
    this.renderer._rect = null;
    if (moved) { this._comparisonView?.place(); this._swapView(on, view); }
    this._minimap.update();
    // Rows are made for the full controls or for the small panel.
    if (field !== was) $('knob-held-list').replaceChildren();
    if (field && !was) this._startStrips();
    if (this._knob) {
      const k = this._knob;
      if (!on) k.patchFlow = k.patchFlowKey = null;   // a second wire is measured for Patch, in the workspace only
      this._showHeld(); this._showTake(); this._listAny(); this._drawKnob();
      // Only the place changed: what was measured or is being measured stays, and so does what is inspected in it.
      if (field !== was || (on && k.patchOpen)) this._playKnob();
    }
    this._fieldEntryState();
    if (had?.getClientRects().length) had.focus({ preventScroll: true }); else if (had && this._knob) (field || b.hidden ? $('knob-range') : b).focus();
  }

  // ── Compact Fieldwork ──
  // The controls of the workspace over the canvas, one part at a time: play, mix, evidence or canvas. Neither the choice
  // of the small panel nor that of the dock is changed by going here.
  _openPocket() {
    if (this._pocket || document.body.classList.contains('embed')) return;
    const back = !!this._knob, id = back ? null : this._tryTarget();
    if (!back && !id) {
      if (this._trySelectedParams()) return;
      return this._toast('There is nothing to turn in this diagram yet');
    }
    this._pocketWanted = { back };
    if (back) this._syncWide(); else this._openKnob(id, true);
    if (!this._pocket) return;
    this._showSource(true);
    document.getElementById('knob-range').focus({ preventScroll: true });
    this._announce('Fieldwork');
  }

  // Back to the small panel if it was opened from there, else closed.
  _leavePocket() {
    if (!this._pocket) return;
    if (!this._pocketWanted?.back) return this._closeKnob();
    this._pocketWanted = null;
    this._syncWide();
    this._announce('Small panel');
  }

  _markPocket() {
    const box = document.getElementById('knob'), open = document.getElementById('pocket-open');
    if (this._pocket) box.dataset.pocket = this._pocketPane; else delete box.dataset.pocket;
    if (open) open.hidden = this._fieldOn() || document.body.classList.contains('embed');
    for (const b of document.querySelectorAll('#pocket-nav [data-pocket-to]')) b.setAttribute('aria-pressed', String(!!this._pocket && b.dataset.pocketTo === this._pocketPane));
  }

  // The part the keyboard was in when the workspace lost its room, else the one with what is inspected.
  _paneOf(el) {
    if (el?.closest('#knob-trail, #knob-flow, #knob-map')) return 'evidence';
    if (el?.closest('#knob-held')) return 'mix';
    return this._activeLens() || (!el && (this._mapOn() || this._flowOn())) ? 'evidence' : 'play';
  }

  // `from`: where to go back to once what was opened there is closed. Chosen by hand there is no way back.
  _pocketTo(pane, from = null) {
    if (!this._pocket || !['play', 'mix', 'evidence', 'canvas'].includes(pane)) return;
    this._pocketFrom = from;
    if (pane === this._pocketPane) return;
    const box = document.getElementById('knob'), had = box.contains(document.activeElement) ? document.activeElement : null;
    this._pocketPane = pane;
    this._markPocket();
    this._knob.inSight = null;
    this.renderer._rect = null;
    this._minimap.update();
    if (had && !had.getClientRects().length) document.querySelector(`#pocket-nav [data-pocket-to="${pane}"]`)?.focus({ preventScroll: true });
  }

  // Map, Lens or Flow was opened, or the last of them closed.
  _pocketEvidence() { if (this._pocket && this._pocketPane !== 'evidence') this._pocketTo('evidence', this._pocketPane); }

  _pocketBack() { if (this._pocket && this._pocketPane === 'evidence' && this._pocketFrom && !this._mapOn() && !this._flowOn()) this._pocketTo(this._pocketFrom); }

  // The keyboard on the slider, also from a part that does not show it.
  _focusRange() {
    const range = document.getElementById('knob-range');
    if (this._pocket && !range.getClientRects().length) this._pocketTo('play');
    range.focus();
  }

  _bindPocket() {
    const $ = i => document.getElementById(i), open = $('pocket-open'), exit = $('pocket-exit');
    for (const b of document.querySelectorAll('#pocket-nav [data-pocket-to]')) b.onclick = () => this._pocketTo(b.dataset.pocketTo);
    if (open) open.onclick = () => this._openPocket();
    if (exit) exit.onclick = () => this._leavePocket();
    this._markPocket();
  }

  // The trail is under the strips while the mixer is looked at. Otherwise it is at the foot of the side, or in the small panel.
  _placeTrail() {
    const $ = i => document.getElementById(i), trail = $('knob-trail'), to = this._wide && this._tab === 'mixer' ? $('knob-held') : $('knob').querySelector('.knob-side');
    if (trail.parentNode === to) return;
    const had = trail.contains(document.activeElement) ? document.activeElement : null;
    if (to.id) to.append(trail); else to.querySelector('.knob-corner').before(trail);
    had?.focus({ preventScroll: true });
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
    if (at.length && r.width && r.height) R.setPan(R._panX + by(at.map(p => p.x), r.width), R._panY + by(at.map(p => p.y), r.height));
  }

  // ── Listening ──
  // Pressed on the canvas, or reached there with Tab.
  _listenTo(id) {
    const n = this.diagram.nodes.get(id);
    if (!this._fieldOn() || !this._knob || !n) return;
    if (!this._canWatch(n)) return this._toast(`${n.label || n.type} has no limit and always reads the same`);
    if (this._followComparison(id)) return;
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
      const x = at !== k.id && ['processTime', 'servers', 'capacity', 'inputAmount'].map(key => k.all.get(`${at} ${key}`)).find(Boolean);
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

  _turnStrip(v) {
    const k = this._knob;
    k.held = null;
    this._turnTo(k, v);
    this._showKnob();
    this._playKnob();
  }

  _strip(ref) {
    const el = (tag, props) => Object.assign(document.createElement(tag), props), back = el('button', { className: 'btn' }), range = el('input', { type: 'range' }), field = el('input', { type: 'number', step: 'any' }), hand = el('div', { className: 'knob-hand' });
    const turn = v => this._turnStrip(v);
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
    this._write(back, this._knobText(x,x.value,true));
    back.disabled = value === x.value;
    back.title = `Back to ${this._knobText(x,x.value)}`;
    for (const [e, says] of [[back, `${name}: ${back.title}`], [range, `Turn ${name}`], [field, `${name}, value`]]) e.setAttribute('aria-label', says);
    field.min = String(x.min);
    li.classList.toggle('turned', value !== x.value);
    li.lastChild.disabled = li.classList.contains('at') && value === x.value;   // the one on the slider stays
  }

  _nearStrip(ref) {
    const box = document.createElement('div');
    box.className = 'mix-near';
    const target = () => {
      const button = document.createElement('button');
      button.type = 'button';
      button.disabled = true;
      button.onclick = () => {
        const value = Number(button.dataset.value);
        if (!Number.isFinite(value) || !this._played()) return;
        this._grab(ref);
        this._turnStrip(value);
        box.parentNode.querySelector('input[type=range]').focus();
      };
      return button;
    };
    box.append(target(), document.createElement('span'), target());
    for (const button of box.querySelectorAll('button')) {
      button.onpointerenter = button.onfocus = () => this._write(box.children[1], button.dataset.detail || box.dataset.summary);
      button.onpointerleave = button.onblur = () => this._write(box.children[1], box.dataset.summary);
    }
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'mix-link';
    link.hidden = true;
    link.onclick = () => this._openMixMap(ref);
    box.append(link);
    return box;
  }

  _openMixMap(ref) {
    const k = this._knob, frame = k.mixFrame, change = frame?.impacts.get(ref);
    if (!change?.source || k.drag || k.lens || !this._played() || !sameTurns(frame.tried,k.tried)) return;
    const x = k.all.get(change.source), y = k.all.get(ref);
    if (!x || !y) return;
    this._playField(false);
    k.peek = k.sample = k.inspect = k.cell = null;
    k.id = x.id;
    k.key = x.key;
    k.two = {id:y.id, key:y.key};
    k.openImpact = {...change, ...this._counted(), watch:k.watch, measure:k.measure};
    document.getElementById('knob-map-on').setAttribute('aria-pressed','true');
    this._pocketEvidence();
    this._refreshKnob();
    this._selectKnob();
    const grid = document.getElementById('knob-grid');
    grid.focus({preventScroll:true});
    grid.scrollIntoView({block:'center'});
  }

  // Search only measured points at the current mix. A slim meter has no
  // dice history, so compare the selected series directly, including ends.
  _mixDelta(run, by, step, staged = this._knob.after) {
    const a = this._reading(staged), b = this._reading(run);
    return mixSeriesDelta(a,b,by,step);
  }

  // Compare the same sampled destinations on both sides of one turn.
  // Keep only values, never the runs. A drag has one baseline until release.
  _mixImpacts(cards) {
    const k = this._knob, {by, step} = this._counted(), impacts = new Map();
    const context = JSON.stringify([k.routeKey, k.watch, k.measure, by, step, k.steps]);
    const last = k.mixFrame;
    if (last && (last.model !== k.modelKey || last.context !== context)) k.mixFrame = null;
    if (!this._played() || !cards.length) return impacts;
    const refs = Array.from(cards, li => li.dataset.ref);
    const prior = k.mixFrame;
    if (prior && sameTurns(prior.tried,k.tried) && refs.length === prior.hits.size && refs.every(r => prior.hits.has(r))) return prior.impacts;
    const hits = new Map();
    for (const ref of refs) {
      const m = k.meters.get(ref);
      if (!m || m.now.size !== m.points.length || !m.points.every(v => this._reading(m.now.get(v)))) return impacts;
      hits.set(ref, m.points.filter(v => this._mixDelta(m.now.get(v),by,step)));
    }
    if (prior) {
      const changed = [...new Set([...prior.tried.keys(), ...k.tried.keys()])].filter(r => prior.tried.get(r)?.value !== k.tried.get(r)?.value);
      const source = changed[0];
      if (changed.length === 1 && k.all.has(source)) {
        const turn = this._turnSays(prior.tried,k.tried);
        for (const [ref, now] of hits) {
          const before = prior.hits.get(ref);
          if (ref === source || !before) continue;
          const change = this._sampleChange(k.all.get(ref), before, now, turn);
          if (change) impacts.set(ref, {...change, source, from:prior.tried.get(source)?.value ?? k.all.get(source).value});
        }
        if (impacts.size) {
          const x = k.all.get(source), read = tried => this._knobText(x,tried.get(source)?.value ?? x.value,true);
          impacts.set(source, {role:'source', summary:`Turned ${read(prior.tried)} → ${read(k.tried)}`, detail:turn});
        }
      }
    }
    if (!k.drag) k.mixFrame = {model:k.modelKey, context, tried:new Map(k.tried), hits, impacts};
    return impacts;
  }

  _sampleChange(x, before, now, turn) {
    const lost = before.filter(v => !now.includes(v)), gained = now.filter(v => !before.includes(v));
    if (!lost.length && !gained.length) return null;
    const values = list => list.map(v => this._knobText(x,v)).join(', ');
    const detail = [turn, this._readingName(), lost.length && 'No longer differs at ' + values(lost),
      gained.length && 'Now differs at ' + values(gained)].filter(Boolean).join(' · ');
    const summary = before.length === now.length ? `${gained.length} in · ${lost.length} out` : `${before.length} → ${now.length} differ`;
    return {role:'changed', summary, detail, samples:[lost[0], gained[0]].filter(v => v !== undefined)};
  }

  // Settings not in the mixer on the resource paths from what was turned to what is watched, nearest first.
  // Not asked of _mixed, which moves strips.
  _discoverable(k, source) {
    const d = this.diagram, x = k.all.get(source), {watch} = k;
    if (!x || k.routeKey) return [];
    const wires = [...d.connections.values()].filter(c => c.type === ConnectionType.RESOURCE && c.sourceId !== watch);
    const reach = (from, near, far) => {
      const at = new Map([[from, 0]]), next = new Map();
      for (const c of wires) {
        if (!next.has(c[near])) next.set(c[near], []);
        next.get(c[near]).push(c[far]);
      }
      for (const [id, n] of at) for (const to of next.get(id) || []) if (!at.has(to)) at.set(to, n + 1);
      return at;
    };
    const ahead = reach(d.connections.get(x.id)?.targetId ?? x.id, 'sourceId', 'targetId'), back = reach(watch, 'targetId', 'sourceId');
    const mixed = new Set([source, this._knobRef(k), ...k.pins.keys(), ...k.tried.keys()]), found = [];
    for (const [ref, {id}] of k.all) {
      if (mixed.has(ref)) continue;
      const c = d.connections.get(id);
      if (c ? c.type !== ConnectionType.RESOURCE || c.sourceId === watch || !back.has(c.targetId) : !back.has(id)) continue;
      // A link comes between its two nodes.
      const at = c ? ahead.get(c.sourceId) + 0.5 : ahead.get(id);
      if (at >= 0) found.push({ref, at});
    }
    return found.sort((a, b) => a.at - b.at).map(f => f.ref);
  }

  // Play up to four of those on both sides of one turn, and count as their meters would. Nothing of k is written.
  // Null: stopped. Counted together at the end, so all of them are read at the same step.
  async _discoverGroup(k, turn, refs, stale) {
    const {base, steps, watch} = k;
    const over = () => this._knob !== k || !!k.drag || !!k.routeKey || k.base !== base || k.steps !== steps || k.watch !== watch || stale();
    if (over()) return null;
    let t0 = performance.now();
    const play = async also => {
      const run = traceRun(base, null, null, steps, null, also, null, true);
      for (;;) {
        const r = run.next();
        if (r.done) {
          const {last, values, losses} = r.value;
          return { last, values: new Map([[watch, values.get(watch)]]), losses: losses?.has(watch) ? new Map([[watch, losses.get(watch)]]) : null };
        }
        if (over()) return null;
        if (performance.now() - t0 < 10) continue;
        await new Promise(done => setTimeout(done, 0));
        if (over()) return null;
        t0 = performance.now();
      }
    };
    const list = refs.filter(ref => ref !== turn.source && k.all.has(ref)).slice(0, 4).map(ref => ({ ref, x: k.all.get(ref), points: knobSamples(k.all.get(ref)), sides: [] }));
    for (const tried of [turn.before, turn.after]) {
      const staged = await play([...tried.values()]);
      if (!staged) return null;
      for (const {ref, x, points, sides} of list) {
        const own = tried.get(ref)?.value ?? x.value, others = [...tried].filter(([r]) => r !== ref).map(([, t]) => t), runs = new Map();
        for (const v of points) {
          const run = v === own ? staged : await play([...others, { id: x.id, key: x.key, value: v }]);
          if (!run) return null;
          runs.set(v, run);
        }
        sides.push({staged, runs});
      }
    }
    if (over()) return null;
    const {by, step} = this._counted();
    return list.map(({ref, points, sides}) => {
      // A missing reading or a shorter run cannot certify a collapse.
      const complete = run => run.last === sides[0].staged.last && (by !== 'step' || step <= run.last)
        && this._reading(run)?.length === run.last + 1;
      if (!sides.every(s => complete(s.staged) && [...s.runs.values()].every(complete)))
        return { ref, before: null, after: null, total: points.length, lost: [], gained: [] };
      const [before, after] = sides.map(s => this._ways({points}, s.runs));
      const [was, now] = sides.map(s => points.filter(v => this._mixDelta(s.runs.get(v), by, step, s.staged)));
      return { ref, before, after, total: points.length, lost: was.filter(v => !now.includes(v)), gained: now.filter(v => !was.includes(v)) };
    });
  }

  _showNearStrip(li, m, ready, impact) {
    const box = li.querySelector('.mix-near'), ref = li.dataset.ref, k = this._knob;
    const x = k.all.get(ref), value = k.tried.get(ref)?.value ?? x.value;
    const {by, step} = this._counted(), [left, label, right] = box.children;
    for (const button of [left, right]) {
      const lower = button === left, points = lower ? [...m.points].reverse() : m.points;
      let detail;
      const v = ready ? points.find(p => (lower ? p < value : p > value) && (detail = this._mixDelta(m.now.get(p), by, step))) : undefined;
      button.disabled = v === undefined;
      const text = button.disabled ? '—' : this._knobText(x,v,true);
      this._write(button, text);
      if (button.disabled) delete button.dataset.value;
      else button.dataset.value = String(v);
      const action = button.disabled ? (ready ? 'No sampled change' : 'Measuring') : `Try ${text}`;
      button.title = `${action} · ${x.name}, ${x.label} · ${this._readingName()}${detail ? ' · ' + detail : ''}`;
      button.setAttribute('aria-label', button.title);
      button.dataset.detail = detail || '';
    }
    if (impact) {
      li.dataset.impact = impact.role;
      li.firstChild.setAttribute('aria-description', impact.detail);
    } else {
      delete li.dataset.impact;
      li.firstChild.removeAttribute('aria-description');
    }
    const link = box.lastChild;
    link.hidden = !impact?.source || !!k.lens || !!k.drag;
    label.title = impact?.detail || '';
    if (!link.hidden) {
      this._write(link, impact.summary + ' ↗');
      link.title = 'Map ' + x.name + ', ' + x.label + ' · ' + impact.detail;
      link.setAttribute('aria-label',link.title);
    }
    box.dataset.summary = impact?.summary || (!ready ? 'Measuring…' : left.disabled && right.disabled ? 'No sampled Δ' : 'Nearest sampled Δ');
    const active = box.querySelector('button:enabled:hover') || box.querySelector('button:enabled:focus');
    this._write(label, active?.dataset.detail || box.dataset.summary);
  }

  // What a meter counts: whole runs, where they end, or what they read at the step looked at.
  _counted() {
    const by = this._fieldOn() ? document.getElementById('knob-count').value : 'path', k = this._knob, end = k?.view?.last ?? 0;
    return { by, step: by === 'step' ? Math.min(this._lookedAt() ?? end, end) : 0 };
  }

  // The watched node beside the strips: its name, which may be cut off, and its numbers, which may not. Pressed, it goes to where the two runs part.
  _showHeard() {
    const { said, ends, split, after, before } = this._knob, b = document.getElementById('knob-heard'), [name, last, first] = b.children;
    this._write(name, this._readingName());
    this._write(last, ends);
    this._write(first, after === before ? '' : split === null ? (before.last === after.last ? 'No difference' : 'Match through step ' + Math.min(before.last,after.last)) : `Differs from ${split}`);
    b.title = [...said, ...(split === null ? [] : ['Go to the first step that differs'])].join('. ');
    b.disabled = split === null;
  }

  _bindWide() {
    this._wideBound = true;
    const $ = i => document.getElementById(i);
    $('knob-count').onchange = () => this._drawKnob();
    this._bindField();
    this._bindPatch();
    $('knob-heard').onclick = () => this._stayAt(this._knob.split);
  }
}
App._mixin(AppWorkspace);
