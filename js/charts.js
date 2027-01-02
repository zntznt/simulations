// The accent as a color a 2D canvas understands (it cannot read CSS variables),
// optionally translucent.
function accentColor(alpha = 1) {
  const hex = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#b6e94d';
  return alpha >= 1 ? hex : hex + Math.round(alpha * 255).toString(16).padStart(2, '0');
}

// Minimal sparkline chart for node history
class Sparkline {
  constructor(container, nodeId, engine) {
    this.nodeId = nodeId;
    this.engine = engine;
    this.canvas = document.createElement('canvas');
    this.canvas.width = 260;
    this.canvas.height = 60;
    this.canvas.className = 'sparkline';
    this.scrubIndex = null;   // history index being previewed, or null when live
    container.appendChild(this.canvas);
  }

  update() {
    // While the timeline is scrubbed the panel must show the replayed step, not
    // the end of the run. scrubIndex is set by the app before each update and
    // cleared on exit; null means live.
    const history = this.scrubIndex == null
      ? this.engine.history
      : this.engine.history.slice(0, this.scrubIndex + 1);
    // One point draws nothing but an empty box and a stray midline, which read
    // as a broken chart at the top of the properties panel. Stay collapsed
    // until there are two points to join, then reveal.
    const drawable = history.length >= 2;
    this.canvas.classList.toggle('hidden', !drawable);
    if (!drawable) return;
    const values = history.map(h => h.snap[this.nodeId] ?? 0);
    const ctx = this.canvas.getContext('2d');
    // Drawn at the size it is shown, on the screen's own pixels: the old fixed
    // bitmap was stretched to fit and came out soft.
    const w = this.canvas.clientWidth || 240, h = 64, dpr = window.devicePixelRatio || 1, top = 18;
    if (this.canvas.width !== Math.round(w * dpr)) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const accent = accentColor();

    // The scale has to span zero. Mapping v/max put anything below zero at
    // y > h, off the bottom of the canvas: a register holding a net or deficit,
    // which is most of what a register computes, drew nothing at all and was
    // captioned "max: 1" because the old max floored at 1. A series crossing
    // zero was worse, drawing only its positive half so the trace appeared to
    // start mid-chart out of nowhere, looking like real data. Extending the
    // range to include zero leaves a positive-only series scaled exactly as
    // before (min lands on 0) and brings the rest onto the canvas.
    const rawMax = Math.max(...values);
    const rawMin = Math.min(...values);
    const max = Math.max(rawMax, 0);
    const min = Math.min(rawMin, 0);
    const range = (max - min) || 1;
    const yOf = (v) => h - 3 - ((v - min) / range) * (h - top - 6);

    // Reference line: the zero crossing once the series goes negative, where it
    // actually means something, otherwise the midpoint as before.
    const yRef = yOf(0);
    ctx.strokeStyle = '#22252e';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, yRef); ctx.lineTo(w, yRef); ctx.stroke();

    const step = (w - 4) / (values.length - 1);

    ctx.beginPath();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.75; ctx.lineJoin = 'round';
    values.forEach((v, i) => {
      const x = i * step;
      const y = yOf(v);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Fill between the line and zero, so a dip below zero fills upward to the
    // baseline rather than flooding the whole panel.
    const yBase = yOf(0);
    ctx.lineTo((values.length - 1) * step, yBase);
    ctx.lineTo(0, yBase);
    ctx.closePath();
    ctx.globalAlpha = 0.1; ctx.fillStyle = accent;
    ctx.fill(); ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc((values.length - 1) * step, yOf(values[values.length - 1]), 2.5, 0, 7); ctx.fill();

    // Labels use the real extremes, not the zero-extended ones: an all-negative
    // series reading "max: 0" would be as wrong as the old "max: 1".
    const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
    // The current value is already the big number above, so only the range is
    // printed, on its own line clear of the trace.
    ctx.font = "10.5px 'JetBrains Mono', monospace";
    ctx.fillStyle = '#8a90a0';
    ctx.fillText(rawMin < 0 ? `${fmt(rawMin)} to ${fmt(rawMax)}` : `peak ${fmt(rawMax)}`, 0, 9);
  }

  destroy() { this.canvas.remove(); }
}

// Distinct colors for chart series (cycled by node order).
const CHART_PALETTE = ['#4a9eff', '#4caf50', '#ef5350', '#ffa726', '#ba68c8', '#26c6da', '#ffeb3b', '#7c83ff', '#ff7043', '#9ccc65'];

// Canvas fonts can't reference CSS variables, so resolve the UI font family
// (`--font` on body) once and reuse it for every canvas label.
let _chartFontFamily = null;
function chartFont(px) {
  if (!_chartFontFamily)
    _chartFontFamily = getComputedStyle(document.body).fontFamily || 'sans-serif';
  return `${px}px ${_chartFontFamily}`;
}

// Snap a rough gap to the nearest 1/2/5 x 10^n, the step ladder people read axis
// labels on. Picking the *closest* rung rather than always rounding up keeps the
// line count near the four asked for: a max of 94 wants 20, not 50. Used to put
// grid lines on values like 20 or 100 instead of on raw fractions of whatever
// the data happened to peak at.
function niceStep(rough) {
  if (!(rough > 0) || !isFinite(rough)) return 1;
  const power = Math.floor(Math.log10(rough));
  const err = rough / Math.pow(10, power);
  const factor = err >= Math.sqrt(50) ? 10 : err >= Math.sqrt(10) ? 5 : err >= Math.sqrt(2) ? 2 : 1;
  return factor * Math.pow(10, power);
}

// A readout value, trimmed to two decimals. Formula-driven series land on
// values like 1.1469463130731183, and printing those raw made the hover
// tooltip both unreadable and wide enough to shove itself off the canvas.
function fmtVal(v) {
  if (typeof v !== 'number' || !isFinite(v)) return String(v);
  return v % 1 === 0 ? String(v) : String(Math.round(v * 100) / 100);
}

// One color per node, keyed by its creation order in the diagram, shared by
// every chart surface (on-canvas charts, timeline, legends, hover readouts)
// so the same node always gets the same hue everywhere.
function chartSeriesColor(diagram, nodeId) {
  let i = 0;
  for (const id of diagram.nodes.keys()) { if (id === nodeId) break; i++; }
  return CHART_PALETTE[i % CHART_PALETTE.length];
}

// Dash patterns for ghost-branch overlays (cycled by branch order) — same hue
// as the live node, different dash, so "same color = same node" holds across
// timelines.
const BRANCH_DASHES = [[5, 4], [2, 3], [9, 3, 2, 3], [12, 4]];

// Multi-series timeline of every tracked node's value over the run.
class TimelineChart {
  constructor(canvas, legendEl, diagram, engine) {
    this.canvas = canvas;
    this.legendEl = legendEl;
    this.diagram = diagram;
    this.engine = engine;
    this._hidden = new Set();
    this._defaulted = new Set();  // series ids that have had their default visibility
    this._legendOpen = false;     // legend expanded past the first MAX_DEFAULT chips
    this._hoverX = null;
    this._scrubStep = null;  // solid playhead drawn while scrubbing history
    this._cachedNodeIds = '';
    this._cachedNodes = [];
    // Brush-to-compare: select a window [aStep, bStep] (real step units) to
    // compare each series' value at the two endpoints. _drag holds the in-flight
    // gesture; onSelection notifies the app so it can show its head controls.
    this._sel = null;
    this._drag = null;
    this.onSelection = null;
    this._geom = null;
    // Y-axis scale: 'linear' (shared 0..max), 'log' (decades — keeps small and
    // large series both legible), or 'norm' (each series to its own min..max,
    // for comparing shapes regardless of magnitude). Readouts stay raw.
    this._scale = 'linear';
    // Supplied by the app: () => [{ id, name, history, visible }] — saved
    // timelines ("branches") drawn as dashed ghost traces for comparison.
    this.getBranches = null;
    this._bindHover();
    this._bindReader();
    // The heading over it wraps and its lines change: drawn for another size, the numbers on the axes are stretched.
    this._drawn = '';
    new ResizeObserver(() => { if (canvas.clientHeight && this._drawn !== `${canvas.clientWidth} ${canvas.clientHeight}`) this.update(); }).observe(canvas);
  }

  _colorOf(node) {
    return chartSeriesColor(this.diagram, node.id);
  }

  // Past this many series only this many start visible: a 1000-node diagram
  // drew 900 lines and a legend nobody could read. The rest are one click away.
  static get MAX_DEFAULT() { return 12; }

  // Give series seen for the first time their default visibility, leaving any
  // the user already toggled alone. Nodes plotted on an on-canvas chart come
  // first, then pools, then the rest in diagram order.
  _applyDefaultVisibility(nodes) {
    const fresh = nodes.filter(n => !this._defaulted.has(n.id));
    if (!fresh.length) return;
    for (const n of fresh) this._defaulted.add(n.id);
    const max = TimelineChart.MAX_DEFAULT;
    if (nodes.length <= max) return;
    const charted = new Set();
    for (const c of this.diagram.charts.values()) for (const id of (c.nodeIds || [])) charted.add(id);
    const rank = n => (charted.has(n.id) ? 0 : n.type === NodeType.POOL ? 1 : 2);
    const keep = new Set(nodes.map((n, i) => [n, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
      .slice(0, max).map(([n]) => n.id));
    for (const n of fresh) if (!keep.has(n.id)) this._hidden.add(n.id);
  }

  // This cursor reads recorded samples. It never scrubs the engine.
  // The legend doubles as a sample ledger in the dock. Values refer to
  // the run on screen, never a branch or the independent Fieldwork preview.
  _readLegend(at, from, label) {
    const el = this.legendEl;
    if (!el || el.parentElement?.id !== 'tl-ledger') return;
    const title = document.getElementById('tl-position');
    if (title.textContent !== label) title.textContent = label;
    for (const [id, chip] of this._chips || []) {
      const v = at?.snap[id], a = from?.snap[id];
      const current = v == null ? '—' : fmtVal(v);
      const delta = v == null || a == null ? '—' : (v > a ? '+' : '') + fmtVal(v - a);
      const pair = current + '  ' + delta;
      if (chip.dataset.reading !== pair) {
        chip.dataset.reading = pair;
        chip.setAttribute('aria-label', chip.textContent + ', value ' + current + ', change ' + delta);
        chip.title = (chip.classList.contains('tl-chip-off') ? 'Show ' : 'Hide ') + chip.textContent + ' · ' + current + ' · Δ ' + delta;
      }
    }
  }

  _bindReader() {
    const cv = this.canvas;
    cv.addEventListener('keydown', e => {
      if (e.ctrlKey || e.altKey || e.metaKey || this._drag) return;
      const g = this._geom, hist = this.engine.history;
      if (!g?.nodes.length || hist.length < 2) return;
      const key = e.key;
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','Enter','Escape'].includes(key)) return;
      if (key === 'Escape' && !this._cursor && !this._sel) return;
      e.preventDefault();
      e.stopPropagation();
      const before = this._cursor;
      if (key === 'Escape') {
        this._cursor = null;
        this._hoverX = null;
        this.clearSelection();
        this.update();
        return;
      }
      let index = before ? hist.indexOf(before.sample) : -1;
      if (index < 0) index = hist.length - 1;
      const start = hist[index];
      let line = Math.max(0, g.nodes.findIndex(n => n.id === before?.id));
      if (key === 'ArrowUp') line = (line + g.nodes.length - 1) % g.nodes.length;
      if (key === 'ArrowDown') line = (line + 1) % g.nodes.length;
      if (key === 'Home') index = 0;
      if (key === 'End') index = hist.length - 1;
      if (key === 'ArrowLeft') index = Math.max(0, index - 1);
      if (key === 'ArrowRight') index = Math.min(hist.length - 1, index + 1);
      const sample = hist[index], id = g.nodes[line].id;
      const anchor = e.shiftKey && !this.engine.running ? before?.anchor || start : null;
      this._cursor = { sample, id, anchor };
      this._hoverX = null;
      if (anchor && anchor !== sample) {
        const aStep = Math.min(anchor.step, sample.step), bStep = Math.max(anchor.step, sample.step);
        this._sel = { aStep, bStep };
        this.onSelection?.({ aStep, bStep, span: bStep - aStep });
      } else if (this._sel) this.clearSelection();
      this.update();
      if (key === 'Enter' && sample.snap[id] != null) {
        const box = cv.getBoundingClientRect();
        this.onInspect?.(id, index, box.left + g.padL + sample.step * g.plotW / g.maxStep, box.top + g.yOf(g.nodes[line], sample.snap[id]));
      }
    });
    cv.addEventListener('blur', () => {
      if (this._cursor) { this._cursor = null; this._hoverX = null; this.update(); }
    });
  }

  _bindHover() {
    const px = (e) => e.clientX - this.canvas.getBoundingClientRect().left;
    const py = (e) => e.clientY - this.canvas.getBoundingClientRect().top;
    // Pointer events, not mouse events: a finger drag never produces mousemove,
    // so drag-to-compare did nothing on phones while the tip still offered it.
    // touch-action: pan-y (css) keeps vertical scrolling of the drawer.
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this._cursor = null;
      this._hoverX = null;
      this._drag = { x0: px(e), x1: px(e), y0: py(e), moved: false, cx: e.clientX, cy: e.clientY };
    });
    this.canvas.addEventListener('pointermove', (e) => {
      this._cursor = null;
      this._hoverY = py(e);
      const x = px(e);
      if (this._drag) {
        this._drag.x1 = x;
        if (Math.abs(this._drag.x1 - this._drag.x0) > 3) this._drag.moved = true;
        this._hoverX = null;
      } else {
        this._hoverX = x;
      }
      this.update();
    });
    // Release anywhere: a dragged window commits a comparison; a plain click
    // clears an existing one, and otherwise inspects the nearest series point
    // (spike attribution) when the app wired an onInspect handler.
    window.addEventListener('pointercancel', () => { this._drag = null; this.update(); });
    window.addEventListener('pointerup', () => {
      if (!this._drag) return;
      const d = this._drag; this._drag = null;
      if (d.moved) this._commitSelection(d.x0, d.x1);
      else if (this._sel) this.clearSelection();
      else {
        this._hoverX = d.x0;
        this._hoverY = d.y0;
        this._inspectAt(d.x0, d.y0, d.cx, d.cy);
      }
      this.update();
    });
    this.canvas.addEventListener('pointerleave', (e) => {
      // A touch lifts with pointerleave too; keep the drag for pointerup.
      if (e.pointerType !== 'mouse' || this._cursor) return;
      this._hoverX = null;
      this.update();
    });
  }

  // Plain click: find the recorded snapshot nearest the click's step and the
  // visible series nearest the click's y there, and hand both to the app
  // (onInspect) for the why-popover. Quietly does nothing when there's no
  // handler, no data, or the click is outside the plot.
  _inspectAt(x, y, clientX, clientY) {
    const g = this._geom;
    if (!this.onInspect || !g || !g.yOf || !g.nodes || !g.nodes.length) return;
    const hist = this.engine.history;
    if (hist.length < 2) return;
    if (x < g.padL - 6 || x > g.padL + g.plotW + 6) return;
    const snap = this._nearestSnap(this._stepAtX(x));
    if (!snap) return;
    const idx = hist.indexOf(snap);
    if (idx < 0) return;
    let best = null, bestDy = Infinity;
    for (const node of g.nodes) {
      const v = snap.snap[node.id];
      if (v == null) continue;
      const dy = Math.abs(g.yOf(node, v) - y);
      if (dy < bestDy) { bestDy = dy; best = node; }
    }
    if (best) this.onInspect(best.id, idx, clientX, clientY);
  }

  // Map a canvas x to a step, then snap to the nearest recorded live snapshot
  // (history may be stride-sampled, so the readout uses real recorded values).
  _stepAtX(x) {
    const g = this._geom; if (!g) return 0;
    return Math.max(0, Math.min(g.maxStep, ((x - g.padL) / g.plotW) * g.maxStep));
  }
  _nearestSnap(stepF) {
    const hist = this.engine.history;
    // A longer ghost can extend the axis beyond the live samples. Never
    // attribute that part of the plot to the last live reading.
    if (!hist.length || Math.round(stepF) > hist.at(-1).step || Math.round(stepF) < hist[0].step) return null;
    let best = 0;
    for (let i = 1; i < hist.length; i++) {
      if (Math.abs(hist[i].step - stepF) < Math.abs(hist[best].step - stepF)) best = i;
    }
    return hist[best];
  }
  _commitSelection(x0, x1) {
    if (!this._geom) return;
    const sa = this._nearestSnap(this._stepAtX(x0));
    const sb = this._nearestSnap(this._stepAtX(x1));
    if (!sa || !sb || sa.step === sb.step) { this.clearSelection(); return; }
    let aStep = sa.step, bStep = sb.step;
    if (aStep > bStep) { const t = aStep; aStep = bStep; bStep = t; }
    this._sel = { aStep, bStep };
    if (this.onSelection) this.onSelection({ aStep, bStep, span: bStep - aStep });
  }
  clearSelection() {
    if (!this._sel && !this._drag) return;
    this._sel = null; this._drag = null;
    if (this.onSelection) this.onSelection(null);
    this.update();
  }

  // Position of the scrub playhead (real step number), or null to hide it.
  setScrub(step) {
    // Leaving a replay that was never entered (every Step press) redrew the chart.
    if ((step ?? null) === (this._scrubStep ?? null)) return;
    this._scrubStep = step;
    this.update();
  }

  // A step hovered on an on-canvas chart, mirrored here (null clears it).
  setMirror(step) {
    if (step === this._mirror) return;
    this._mirror = step;
    if (this.canvas.clientWidth) this.update();
  }

  setScale(mode) {
    this._scale = (mode === 'log' || mode === 'norm') ? mode : 'linear';
    this.update();
  }

  toggleNode(id) {
    if (this._hidden.has(id)) this._hidden.delete(id);
    else this._hidden.add(id);
    this._refreshLegend();
    this.update();
  }

  // One series alone. What was shown and hidden is kept, and is back when this is taken away.
  soloNode(id) {
    this._soloNode = id;
    this._cachedNodeIds = null;
    this.update();
  }

  // Show or hide every node series at once, so you don't have to click each
  // chip. Hides all when any series is currently visible; shows all when every
  // series is already hidden. Branch (ghost) overlays are left untouched.
  toggleAllNodes() {
    const allHidden = this._cachedNodes.length > 0
      && this._cachedNodes.every(n => this._hidden.has(n.id));
    for (const n of this._cachedNodes) {
      if (allHidden) this._hidden.delete(n.id);
      else this._hidden.add(n.id);
    }
    this._refreshLegend();
    this.update();
  }

  _refreshLegend() {
    const el = this.legendEl;
    if (!el) return;
    const had = [...el.children].indexOf(document.activeElement);
    el.innerHTML = '';
    this._chips = new Map();
    this.onHighlight?.(null);
    this._hot = this._legendId = null;
    if (this._soloNode) {
      const node = this.diagram.nodes.get(this._soloNode), back = document.createElement('button');
      back.className = 'tl-chip tl-chip-all';
      back.textContent = `Only ${node?.label || node?.type || 'this node'} ×`;
      back.title = 'Show the lines that were there before';
      back.addEventListener('click', () => { this.soloNode(null); el.querySelector('button')?.focus(); });
      el.appendChild(back);
      return;
    }
    // The chips are made again: the keyboard stays on the one it was on.
    if (had >= 0) queueMicrotask(() => { if (document.activeElement === document.body) (el.children[had] || el.lastElementChild)?.focus({ preventScroll: true }); });
    // Bulk toggle: one control to show/hide every node series at once. It
    // reflects the current state — "Hide all" while anything is visible,
    // "Show all" once every series is hidden — and only appears when there
    // are at least two series to make the shortcut worthwhile.
    if (this._cachedNodes.length >= 2) {
      const allHidden = this._cachedNodes.every(n => this._hidden.has(n.id));
      const allBtn = document.createElement('button');
      allBtn.className = 'tl-chip tl-chip-all';
      allBtn.textContent = allHidden ? 'Show all' : 'Hide all';
      allBtn.title = allHidden ? 'Show every series' : 'Hide every series';
      allBtn.setAttribute('aria-pressed', String(!allHidden));
      allBtn.addEventListener('click', () => this.toggleAllNodes());
      el.appendChild(allBtn);
    }
    // Only the first chips until asked: hundreds of them buried the chart.
    const max = TimelineChart.MAX_DEFAULT;
    const extra = this._cachedNodes.length - max;
    // Keep the initial order stable when chips are toggled under the pointer.
    if (this._legendNodes?.length !== this._cachedNodes.length ||
        this._cachedNodes.some((node, i) => node !== this._legendNodes[i])) {
      this._legendNodes = this._cachedNodes;
      this._legendOrder = [...this._cachedNodes].sort((a,b) => Number(this._hidden.has(a.id)) - Number(this._hidden.has(b.id)));
    }
    const shown = extra > 0 && !this._legendOpen ? this._legendOrder.slice(0, max) : this._legendOrder;
    shown.forEach((node) => {
      const chip = document.createElement('button');
      const off = this._hidden.has(node.id);
      chip.className = 'tl-chip' + (off ? ' tl-chip-off' : '');
      chip.style.setProperty('--chip-color', this._colorOf(node));
      chip.textContent = node.label || node.type;
      this._chips.set(node.id, chip);
      const light = () => { if (!off) { this._legendId = node.id; this.update(); } };
      const dim = () => { if (this._legendId === node.id) { this._legendId = null; this.update(); } };
      chip.addEventListener('pointerenter', light);
      chip.addEventListener('pointerleave', dim);
      chip.addEventListener('focus', light);
      chip.addEventListener('blur', dim);
      chip.title = (off ? 'Show' : 'Hide') + ` "${node.label || node.type}"`;
      chip.setAttribute('aria-pressed', String(!off));
      chip.addEventListener('click', () => this.toggleNode(node.id));
      el.appendChild(chip);
    });
    if (extra > 0) {
      const more = document.createElement('button');
      more.className = 'tl-chip tl-chip-all tl-more';
      more.textContent = this._legendOpen ? 'Show fewer' : `+${extra} more`;
      more.title = this._legendOpen ? 'Collapse the legend' : `List all ${this._cachedNodes.length} series`;
      more.setAttribute('aria-expanded', String(this._legendOpen));
      more.addEventListener('click', () => { this._legendOpen = !this._legendOpen; this._refreshLegend(); this.update(); });
      el.appendChild(more);
    }
    // Ghost-branch chips: dashed outline, click toggles the overlay.
    for (const b of (this.getBranches ? this.getBranches() : [])) {
      const chip = document.createElement('button');
      chip.className = 'tl-chip tl-branch-chip' + (b.visible ? '' : ' tl-chip-off');
      chip.textContent = b.name;
      chip.title = (b.visible ? 'Hide' : 'Show') + ` branch "${b.name}"`;
      chip.addEventListener('click', () => { b.visible = !b.visible; this.update(); });
      el.appendChild(chip);
    }
  }

  update() {
    const cv = this.canvas;
    const w = cv.clientWidth || 600;
    const h = cv.clientHeight || 180;
    this._drawn = `${w} ${h}`;
    // Size the bitmap in device pixels but keep every coordinate below in CSS
    // pixels, so the chart is sharp on a 2x display without disturbing the
    // pixel-to-step math the hover and brush hit tests depend on.
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#16181d';
    ctx.fillRect(0, 0, w, h);

    const hist = this.engine.history;
    // Manual Step can thin history without starting the clock. Retire a
    // lost pair rather than moving a marker away from its stated step.
    const snapA = this._sel && hist.find(h => h.step === this._sel.aStep);
    const snapB = this._sel && hist.find(h => h.step === this._sel.bStep);
    if (this._sel && (this.engine.running || !snapA || !snapB)) {
      this._sel = null;
      if (this.onSelection) this.onSelection(null);
    }
    const allBranches = this.getBranches ? this.getBranches() : [];
    const branches = allBranches.filter(b => b.visible && b.history.length >= 2);

    // Series ids: union of the live history and every visible branch, in
    // first-seen order, mapped to nodes that still exist in the diagram.
    const ids = [];
    const seen = new Set();
    const collect = (hh) => {
      for (const snap of hh) for (const id of Object.keys(snap.snap)) {
        if (!seen.has(id)) { seen.add(id); ids.push(id); }
      }
    };
    collect(hist);
    for (const b of branches) collect(b.history);
    const allNodes = ids.map(id => this.diagram.nodes.get(id)).filter(Boolean);

    if (this._soloNode && !this.diagram.nodes.has(this._soloNode)) { this._soloNode = null; this._cachedNodeIds = null; }

    // Refresh legend only when the node list (ids or labels) or branch set changes
    const newKey = allNodes.map(n => n.id + ':' + n.label).join(',') + '|'
      + allBranches.map(b => b.id + (b.visible ? '+' : '-') + b.name).join(',');
    if (newKey !== this._cachedNodeIds) {
      // Remove hidden entries for nodes that no longer exist
      for (const id of this._hidden) {
        if (!allNodes.some(n => n.id === id)) this._hidden.delete(id);
      }
      this._cachedNodeIds = newKey;
      this._cachedNodes = allNodes;
      this._applyDefaultVisibility(allNodes);
      this._refreshLegend();
    }

    const nodes = allNodes.filter(n => (this._soloNode ? n.id === this._soloNode : !this._hidden.has(n.id)));

    if ((hist.length < 2 && !branches.length) || !nodes.length) {
      this._cursor = null;
      this._hoverX = null;
      this._readLegend(null, null, 'No trace');
      this.onHighlight?.(null);
      this._geom = null;
      ctx.fillStyle = '#8a90a0';
      ctx.font = chartFont(12);
      ctx.textBaseline = 'middle';
      // Centred, so the empty drawer reads as a deliberate placeholder rather
      // than a stray line of text stranded in the top-left corner.
      ctx.textAlign = 'center';
      // Distinguish "no data yet" from "everything is toggled off" — the latter
      // is recoverable from the legend's Show all chip.
      const hasData = hist.length >= 2 || branches.length;
      // The bulk chip only exists from two series up, so a one-series diagram
      // was told to click a “Show all” that was not in the legend.
      const msg = !(hasData && allNodes.length && !nodes.length)
        ? 'Run the simulation to plot node values over time.'
        : allNodes.length >= 2
          ? 'All series hidden. Click “Show all” in the legend to bring them back.'
          : 'Series hidden. Click its chip in the legend to bring it back.';
      ctx.fillText(msg, w / 2, h / 2);
      return;
    }

    // Domain spans live run AND ghost branches, in real step units (history
    // entries may be stride-sampled, and branches can be longer than the
    // live run). Also gather the stats the log/normalized scales need.
    // `min` floors at 0 so an all-positive chart keeps its familiar zero
    // baseline; it only drops below when a series actually goes negative, which
    // used to be mapped underneath the plot floor and never drawn at all.
    let max = 1, min = 0, maxStep = 1, minPos = Infinity;
    const nstats = new Map(nodes.map(n => [n.id, { min: Infinity, max: -Infinity }]));
    const scan = (hh) => {
      for (const snap of hh) {
        if (snap.step > maxStep) maxStep = snap.step;
        for (const node of nodes) {
          const v = snap.snap[node.id];
          if (v == null) continue;
          if (v > max) max = v;
          if (v < min) min = v;
          if (v > 0 && v < minPos) minPos = v;
          const st = nstats.get(node.id);
          if (v < st.min) st.min = v;
          if (v > st.max) st.max = v;
        }
      }
    };
    scan(hist);
    for (const b of branches) scan(b.history);

    const padL = 44, padT = 10, padB = 22, padR = 10;
    const plotW = w - padL - padR, plotH = h - padT - padB;
    const xAt = s => padL + (s / maxStep) * plotW;
    // Expose geometry so the brush handlers can map pixels ↔ steps. yOf and
    // the visible node list are filled in below, once the scale is built —
    // the click-to-inspect hit test reuses the exact drawing math.
    this._geom = { padL, plotW, maxStep, yOf: null, nodes };

    // One decimal place is not enough below 0.1: a register oscillating around
    // 0.05 rendered every tick as "0.0". Scale the precision to the value so
    // neighbouring labels never collapse into each other.
    const fmtTick = v => {
      if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(1)}k`;
      if (v % 1 === 0) return String(v);
      const dp = Math.min(4, Math.max(1, 1 - Math.floor(Math.log10(Math.abs(v)))));
      return String(parseFloat(v.toFixed(dp)));
    };

    // Build the y-mapping and the horizontal guide lines for the active scale.
    // `yOf(node, v)` maps a raw value to a pixel y; readouts always use raw v.
    // How many guide lines the drawer can hold: labels are 11px, so a squeezed
    // timeline that used to stack five of them into ~34px now thins out first.
    const nTicks = Math.max(2, Math.min(4, Math.floor(plotH / 22)));
    let yOf, guides;
    const logOk = this._scale === 'log' && isFinite(minPos) && max > minPos;
    if (logOk) {
      const lo = Math.floor(Math.log10(minPos));
      const hi = Math.max(lo + 1, Math.ceil(Math.log10(max)));
      const span = hi - lo;
      yOf = (node, v) => {
        const lv = v > 0 ? Math.log10(v) : lo;
        return padT + plotH - ((Math.max(lo, Math.min(hi, lv)) - lo) / span) * plotH;
      };
      guides = [];
      const stride = Math.max(1, Math.ceil(span / nTicks));
      for (let e = lo; e <= hi; e += stride) {
        guides.push({ y: padT + plotH - ((e - lo) / span) * plotH, label: fmtTick(Math.pow(10, e)) });
      }
    } else if (this._scale === 'norm') {
      yOf = (node, v) => {
        const st = nstats.get(node.id);
        if (!st || !isFinite(st.min) || !isFinite(st.max)) return padT + plotH;
        if (st.max - st.min < 1e-9) return padT + plotH - 0.5 * plotH;
        return padT + plotH - ((v - st.min) / (st.max - st.min)) * plotH;
      };
      guides = Array.from({ length: nTicks + 1 }, (_, i) => i / nTicks)
        .map(p => ({ y: padT + plotH - p * plotH, label: `${Math.round(p * 100)}%` }));
    } else {
      // Span [min, max], where min is 0 unless a series really went negative.
      const span = (max - min) || 1;
      yOf = (node, v) => padT + plotH - ((v - min) / span) * plotH;
      // Grid lines land on round values (0, 20, 40 …) instead of raw quarters of
      // the data max, which produced labels like "23.5 / 47 / 70.5", and the
      // count follows the drawer height so short charts stop stacking five
      // labels into 34px.
      guides = [];
      const gstep = niceStep(span / nTicks);
      const first = Math.ceil(min / gstep) * gstep;
      for (let v = first; v <= max + 1e-9; v += gstep) {
        guides.push({ y: padT + plotH - ((v - min) / span) * plotH, label: fmtTick(v) });
      }
    }
    this._geom.yOf = yOf;

    // Horizontal grid lines
    ctx.strokeStyle = '#22252e';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    for (const g of guides) {
      ctx.beginPath(); ctx.moveTo(padL, g.y); ctx.lineTo(padL + plotW, g.y); ctx.stroke();
    }
    ctx.setLineDash([]);

    // Axes
    ctx.strokeStyle = '#2a2e38'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT); ctx.lineTo(padL, padT + plotH); ctx.lineTo(padL + plotW, padT + plotH);
    ctx.stroke();

    // Y-axis labels
    ctx.font = "11px 'JetBrains Mono', monospace"; ctx.fillStyle = '#8a90a0';
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const g of guides) ctx.fillText(g.label, padL - 4, g.y);

    // X-axis labels at round step values
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#8a90a0';
    const maxLabels = Math.max(2, Math.floor(plotW / 45));
    const tickStep = Math.max(1, Math.ceil(maxStep / maxLabels));
    // The final step gets its own label below, so skip any tick close enough
    // to collide with it (e.g. "80" mashed against "81" at the live edge).
    const lastLabelX = maxStep % tickStep !== 0 ? xAt(maxStep) : Infinity;
    for (let s = 0; s <= maxStep; s += tickStep) {
      const x = xAt(s);
      if (lastLabelX - x < 30) continue;
      ctx.fillText(String(s), x, padT + plotH + 5);
      ctx.strokeStyle = '#2a2e38'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, padT + plotH); ctx.lineTo(x, padT + plotH + 3); ctx.stroke();
    }
    // Always label the last step if it wasn't already hit
    if (maxStep % tickStep !== 0) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#8a90a0';
      ctx.fillText(String(maxStep), xAt(maxStep), padT + plotH + 5);
    }

    // Draw one timeline's series, step-based on x. Entries missing a node's
    // id (e.g. a node added after a branch was saved) are skipped.
    const drawSeries = (hh, node, width) => {
      ctx.strokeStyle = this._colorOf(node);
      ctx.lineWidth = width;
      ctx.beginPath();
      let started = false;
      for (const snap of hh) {
        const value = snap.snap[node.id];
        if (value == null) { started = false; continue; }
        const x = xAt(snap.step), y = yOf(node, value);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    // Ghost branches first (under the live run): same node colors, dashed
    // and faded — "same color = same node" across timelines.
    branches.forEach((b, bi) => {
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.setLineDash(BRANCH_DASHES[bi % BRANCH_DASHES.length]);
      for (const node of nodes) drawSeries(b.history, node, 1.2);
      ctx.restore();
    });

    // Live series on top
    const cursor = this._cursor;
    if (cursor && (!hist.includes(cursor.sample) || (cursor.anchor && !hist.includes(cursor.anchor)) || !nodes.some(n => n.id === cursor.id))) { this._cursor = null; this._hoverX = null; }
    const key = this._cursor;
    if (key) this._hoverX = xAt(key.sample.step);
    const sample = !this._sel && this._hoverX != null && hist.length > 1 ? this._nearestSnap(this._stepAtX(this._hoverX)) : null;
    let active = key?.id ?? this._legendId;
    if (!active && sample && this._hoverY != null) {
      let distance = Infinity;
      for (const n of nodes) {
        const v = sample.snap[n.id];
        if (v == null) continue;
        const delta = Math.abs(yOf(n, v) - this._hoverY);
        if (delta < distance) { active = n.id; distance = delta; }
      }
    }
    if (this._hot !== active) {
      this.legendEl?.querySelector('.tl-hot')?.classList.remove('tl-hot');
      this._chips?.get(active)?.classList.add('tl-hot');
      this._hot = active;
      this.onHighlight?.(active);
      const chip = this._chips?.get(active);
      if (chip && this.legendEl.parentElement?.id === 'tl-ledger' && !this._legendId && !this.legendEl.contains(document.activeElement)) {
        const list = this.legendEl;
        const top = chip.offsetTop;
        if (top < list.scrollTop || top + chip.offsetHeight > list.scrollTop + list.clientHeight)
          list.scrollTop = top - list.clientHeight / 2;
      }
    }
    const ledger = this.legendEl?.parentElement?.id === 'tl-ledger';
    if (ledger) {
      const replay = this._scrubStep != null;
      const at = snapB || sample || (replay ? hist.find(s => s.step === this._scrubStep) : hist.at(-1));
      const previous = snapA || (at ? hist[hist.indexOf(at) - 1] : null);
      const source = this._sel ? snapA.step + ' → ' : sample ? 'Inspect ' : replay ? 'Replay ' : 'Live ';
      this._readLegend(at, previous, at ? source + at.step : 'No sample');
    }
    const focused = nodes.find(n => n.id === active);
    if (key && focused) {
      const value = s => s.snap[active] ?? 'not recorded';
      const reading = this._sel
        ? 'Steps ' + snapA.step + ' to ' + snapB.step + ': ' + value(snapA) + ' to ' + value(snapB)
        : 'Step ' + key.sample.step + ': ' + value(key.sample);
      const label = 'Recorded · ' + (focused.label || focused.type) + ' · ' + reading;
      const out = document.getElementById('tl-reading');
      if (out && out.textContent !== label) out.textContent = label;
    }
    if (hist.length >= 2) {
      if (focused) ctx.globalAlpha = 0.42;
      for (const node of nodes) if (node !== focused) drawSeries(hist, node, 1.5);
      if (focused) { ctx.globalAlpha = 1; drawSeries(hist, focused, 2.5); }
    }
    const ordered = focused ? [focused, ...nodes.filter(n => n !== focused)] : nodes;

    if (this._mirror != null) {
      const px = xAt(Math.min(maxStep, this._mirror));
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(px, padT); ctx.lineTo(px, padT + plotH); ctx.stroke();
    }

    // Scrub playhead: a solid accent line marking the step being previewed.
    if (this._scrubStep != null) {
      const px = xAt(Math.max(0, Math.min(maxStep, this._scrubStep)));
      ctx.strokeStyle = accentColor(); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(px, padT); ctx.lineTo(px, padT + plotH); ctx.stroke();
      ctx.fillStyle = accentColor();
      ctx.beginPath();
      ctx.moveTo(px - 4, padT); ctx.lineTo(px + 4, padT); ctx.lineTo(px, padT + 5);
      ctx.closePath(); ctx.fill();
    }

    // Provisional brush band while dragging out a comparison window.
    if (this._drag && this._drag.moved) {
      const l = Math.max(padL, Math.min(padL + plotW, Math.min(this._drag.x0, this._drag.x1)));
      const r = Math.max(padL, Math.min(padL + plotW, Math.max(this._drag.x0, this._drag.x1)));
      ctx.fillStyle = accentColor(0.10);
      ctx.fillRect(l, padT, r - l, plotH);
      ctx.strokeStyle = accentColor(0.6); ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(l, padT); ctx.lineTo(l, padT + plotH);
      ctx.moveTo(r, padT); ctx.lineTo(r, padT + plotH);
      ctx.stroke();
    }

    // A committed comparison window: dim outside it (focus on the span), shade
    // inside, mark both endpoints, and draw the per-series A→B readout.
    if (this._sel) {
      const xa = xAt(snapA.step), xb = xAt(snapB.step);
      const l = Math.min(xa, xb), r = Math.max(xa, xb);
      ctx.fillStyle = 'rgba(8,10,15,0.55)';
      ctx.fillRect(padL, padT, l - padL, plotH);
      ctx.fillRect(r, padT, padL + plotW - r, plotH);
      ctx.fillStyle = accentColor(0.08);
      ctx.fillRect(l, padT, r - l, plotH);
      ctx.strokeStyle = accentColor(); ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(xa, padT); ctx.lineTo(xa, padT + plotH);
      ctx.moveTo(xb, padT); ctx.lineTo(xb, padT + plotH);
      ctx.stroke();
      ctx.font = "10px 'JetBrains Mono', monospace"; ctx.textBaseline = 'top'; ctx.textAlign = 'center';
      ctx.fillStyle = accentColor();
      ctx.fillText('A·' + snapA.step, Math.max(padL + 12, Math.min(padL + plotW - 12, xa)), padT + 1);
      ctx.fillText('B·' + snapB.step, Math.max(padL + 12, Math.min(padL + plotW - 12, xb)), padT + 1);
      this._drawComparePanel(ctx, w, h, padL, padT, plotW, plotH, l, r, snapA, snapB, ordered);
    }

    // Hover crosshair + tooltip (live run only; ghosts are visual context).
    // Suppressed while a comparison window is active — the band is the focus.
    if (this._hoverX !== null && hist.length >= 2 && !this._sel) {
      const snap = this._nearestSnap(this._stepAtX(this._hoverX));
      if (!snap) return;
      const cx = xAt(snap.step);

      ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + plotH); ctx.stroke();
      ctx.setLineDash([]);

      // Dot per series at this step
      nodes.forEach((node) => {
        const v = snap.snap[node.id];
        if (v == null) return;
        ctx.fillStyle = this._colorOf(node);
        ctx.beginPath(); ctx.arc(cx, yOf(node, v), 3, 0, Math.PI * 2); ctx.fill();
      });

      if (ledger && this._chips?.has(active)) return;
      // Tooltip box. A big diagram has more series than the drawer is tall, so
      // keep only the rows that fit and count the rest on the last line rather
      // than running the box off the bottom of the canvas.
      const rows = ordered.map(node => ({
        color: this._colorOf(node),
        text: `${node.label || node.type}: ${snap.snap[node.id] == null ? '—' : fmtVal(snap.snap[node.id])}`,
      }));
      // Measured against the canvas, not the plot box: the tooltip may sit over
      // the padding, it just must not run off the bottom edge.
      const fits = Math.max(1, Math.floor((h - 26) / 14) - 1);
      const shown = rows.slice(0, fits);
      if (rows.length > fits) {
        shown[fits - 1] = { color: '#8a90a0', text: `+${rows.length - fits + 1} more` };
      }
      const lines = [{ color: '#8a90a0', text: `Step ${snap.step}` }, ...shown];
      ctx.font = "10px 'JetBrains Mono', monospace";
      const tw = Math.max(...lines.map(l => ctx.measureText(l.text).width)) + 18;
      const th = lines.length * 14 + 10;
      let tx = cx + 10;
      if (tx + tw > w - 4) tx = cx - tw - 10;
      tx = Math.max(4, Math.min(tx, w - tw - 4));
      const ty = padT + 2; // row cap above guarantees th fits inside plotH

      ctx.fillStyle = 'rgba(13,14,17,0.93)';
      ctx.strokeStyle = '#2a2e38'; ctx.lineWidth = 1;
      this._roundRect(ctx, tx, ty, tw, th, 4);
      ctx.fill(); ctx.stroke();

      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      lines.forEach((line, i) => {
        ctx.fillStyle = line.color;
        ctx.fillText(line.text, tx + 9, ty + 5 + i * 14);
      });
    }
  }

  // Floating panel listing each visible series' value at A and B, the change,
  // and the % change. Placed opposite the selected band so it never covers it.
  _drawComparePanel(ctx, w, h, padL, padT, plotW, plotH, bandL, bandR, snapA, snapB, nodes) {
    const fmt = fmtVal;
    const rows = nodes.map(node => {
      const vA = snapA.snap[node.id], vB = snapB.snap[node.id];
      const main = `${node.label || node.type}: ${vA == null ? '—' : fmt(vA)} → ${vB == null ? '—' : fmt(vB)}`;
      if (vA == null || vB == null) return { color: this._colorOf(node), main, delta: '', dcolor: '#8a90a0' };
      const d = vB - vA;
      const pct = vA !== 0 ? (d / Math.abs(vA)) * 100 : null;
      const arrow = d > 0 ? '▲' : d < 0 ? '▼' : '–';
      const pctStr = pct === null ? '' : ` (${pct > 0 ? '+' : ''}${pct.toFixed(Math.abs(pct) < 10 ? 1 : 0)}%)`;
      return {
        color: this._colorOf(node),
        main,
        delta: `  ${arrow} ${d > 0 ? '+' : ''}${fmt(d)}${pctStr}`,
        dcolor: d > 0 ? '#4caf50' : d < 0 ? '#ef5350' : '#8a90a0',
      };
    });
    const header = `Step ${snapA.step} → ${snapB.step}  ·  Δ${snapB.step - snapA.step} steps`;

    // Same row cap as the hover tooltip: on a big diagram the A→B list is far
    // taller than the drawer, and unclamped it ran off the bottom of the canvas
    // with the last row sliced through the glyphs. Keep what fits and count the
    // rest, so the readout the compare gesture exists for is actually readable.
    ctx.font = "10px 'JetBrains Mono', monospace";
    const fits = Math.max(1, Math.floor((h - 26) / 14) - 1);
    const shown = rows.slice(0, fits);
    if (rows.length > fits) {
      shown[fits - 1] = { color: '#8a90a0', main: `+${rows.length - fits + 1} more`, delta: '', dcolor: '#8a90a0' };
    }
    const rowW = shown.map(r => ctx.measureText(r.main).width + ctx.measureText(r.delta).width);
    const tw = Math.max(ctx.measureText(header).width, ...rowW, 0) + 18;
    const th = (shown.length + 1) * 14 + 10;
    // Put the panel on whichever side of the band has more room.
    const center = (bandL + bandR) / 2;
    let tx = center < padL + plotW / 2 ? padL + plotW - tw - 6 : padL + 6;
    tx = Math.max(padL + 4, Math.min(padL + plotW - tw - 4, tx));
    const ty = padT + 2;

    ctx.fillStyle = 'rgba(13,14,17,0.95)';
    ctx.strokeStyle = '#2a2e38'; ctx.lineWidth = 1;
    this._roundRect(ctx, tx, ty, tw, th, 4);
    ctx.fill(); ctx.stroke();

    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = '#8a90a0';
    ctx.fillText(header, tx + 9, ty + 5);
    shown.forEach((r, i) => {
      const y = ty + 5 + (i + 1) * 14;
      ctx.fillStyle = r.color;
      ctx.fillText(r.main, tx + 9, y);
      ctx.fillStyle = r.dcolor;
      ctx.fillText(r.delta, tx + 9 + ctx.measureText(r.main).width, y);
    });
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }
}
