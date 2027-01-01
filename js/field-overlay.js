// How two runs differ, drawn on the canvas of the workspace, as in Fieldwork 08: halos that are stronger where more
// changed, cyan for more and amber for less, a dashed ring where it differed only earlier, white corners around the
// node that is watched, a small slider on what is turned. Color is never alone: the plates have a sign, a step or bars.
// Never replaces a label, count or value in the model. The layers have the canvas's coordinates and take no input.
class FieldOverlay {
  constructor(r) {
    this.renderer = r;
    this.marks = new Map();
    const layer = { 'aria-hidden': 'true', 'pointer-events': 'none' };
    this.field = svgEl('g', { ...layer, class: 'field-halos' });
    this.badges = svgEl('g', { ...layer, class: 'field-badges' });
    this.wires = svgEl('g', { ...layer, class: 'field-wires' });
    r.root.insertBefore(this.field, r.connLayer);
    r.root.insertBefore(this.wires, r.connLayer);
    r.root.insertBefore(this.badges, r.chartLayer);
    // Above a node, so the white corners and the plate of the same node stay as they are. On a wire, beside its label.
    this.tuned = svgEl('g', { ...layer, class: 'field-tuned', visibility: 'hidden' });
    this.tuned.append(svgEl('rect', { x: -13, y: -18, width: 26, height: 18, rx: 5 }), svgEl('path', { d: 'M-8 -9h16' }), svgEl('circle', { cx: 3, cy: -9, r: 4 }));
    r.root.insertBefore(this.tuned, r.chartLayer);
    // Parameter trials annotate the run. Unlike field-comparing, this layer
    // never hides live counts or labels a live wire as trial activity.
    this.trial = svgEl('g', { ...layer, class: 'field-trial-values' });
    r.root.insertBefore(this.trial, r.chartLayer);
    // What a discovery measured. Not part of clear(): the small panel has no field, and shows these too.
    this.found = svgEl('g', { ...layer, class: 'field-found' });
    r.root.insertBefore(this.found, r.chartLayer);

    // The stock renderer continues updating behind the comparison. Scope
    // styling to this SVG; exports clone the original content layers only.
    const style = svgEl('style');
    style.textContent = `
      #canvas.field-comparing .node :is(.n-count, .n-icon, .n-live, .n-caption, .n-badge) { visibility: hidden; }
      #canvas.field-comparing .node .n-label { font-size: var(--field-size); font-weight: 600; }
      #canvas.field-comparing .field-bold { font-size: var(--field-value); }
      #canvas.field-comparing .field-sign { font-size: var(--field-sign); }
    `;
    r.svg.appendChild(style);

    const rendered = r.onRender, moved = r.onViewChange;
    r.onRender = (...args) => {
      if (rendered) rendered.apply(r, args);
      for (const [id, m] of this.marks) {
        const node = r.diagram.nodes.get(id);
        if (!node || m.type !== node.type || r.isHidden(id)) this._remove(id, m);
        else this._position(m, node);
      }
      if (this.sample) this._positionTrial();
      this._positionFound();
      this.tune(this.tunedId);
      if (this.transfer) this.showTransfer(this.transfer);
    };
    r.onViewChange = scale => {
      if (moved) moved.call(r, scale);
      this._resize(scale);
    };
    this._resize(r._scale);
  }

  _resize(scale) {
    if (this.scale === scale) return;
    this.scale = scale;
    if (this.sample) this._positionTrial();
    const size = (key, target, lo, hi) =>
      this.renderer.svg.style.setProperty('--field-' + key, Math.min(hi, Math.max(lo, target/scale)) + 'px');
    // Grow type on fit, but cap world-space size on tightly packed diagrams.
    size('size', 10, 12, 15);
    size('value', 13, 16, 24);
    size('sign', 11, 14, 21);
    this.tune(this.tunedId);
  }

  showTrial(sample) {
    if (this.sample?.series === sample?.series && this.sample?.at === sample?.at) return;
    const rebuild = this.sample?.series !== sample?.series;
    this.sample = sample;
    if (rebuild) this.trial.replaceChildren();
    if (!sample) return;
    if (rebuild) for (const id of sample.series.keys()) {
      const chip = svgEl('g', { 'data-trial-node': id, 'pointer-events': 'visiblePainted', cursor: 'pointer' });
      const label = svgEl('text', { x: 0, y: 0, fill: 'var(--accent)', 'text-anchor': 'middle',
        'dominant-baseline': 'central', 'font-family': 'var(--mono)', 'font-size': 16, 'font-weight': 600 });
      chip.append(svgEl('rect', { y: -12, height: 24, rx: 9,
        fill: '#10151a', stroke: 'var(--accent)', 'stroke-dasharray': '4 2', 'stroke-width': 1.5 }), label);
      this.trial.appendChild(chip);
    }
    for (const chip of this.trial.children) {
      const value = sample.series.get(chip.dataset.trialNode)[sample.at];
      const text = 'T ' + Number(value.toPrecision(7));
      const width = 14 + text.length * 10;
      setAttr(chip.firstChild, 'width', width);
      setAttr(chip.firstChild, 'x', -width / 2);
      setText(chip.lastChild, text);
    }
    this._positionTrial();
  }

  _positionTrial() {
    const r = this.renderer, scale = Math.min(1.4, Math.max(0.85, 0.78 / this.scale));
    for (const chip of this.trial.children) {
      const id = chip.dataset.trialNode, node = r.diagram.nodes.get(id);
      const visible = node && !r.isHidden(id) && Number.isFinite(this.sample.series.get(id)[this.sample.at]);
      setAttr(chip, 'visibility', visible ? 'visible' : 'hidden');
      if (!visible) continue;
      const radius = NODE_R[node.type] || 32;
      setAttr(chip, 'transform', `translate(${node.x + radius} ${node.y - radius - 5}) scale(${scale})`);
    }
  }

  // The nodes whose settings a discovery found to change something. Each call replaces the one before.
  discover(ids) {
    const nodes = this.renderer.diagram.nodes;
    this.found.replaceChildren(...[...new Set(ids)].filter(id => nodes.has(id)).map(id => {
      const { type } = nodes.get(id), register = type === NodeType.REGISTER, r = NODE_R[type] || 32;
      const x = (register ? 45 : r) + 24, y = register ? 20 : r * 0.6;
      const d = [-1, 1].map(s => `M${s * x} ${-y} Q${s * (x + 9)} 0 ${s * x} ${y}`).join(' ');
      const mark = svgEl('g', { 'data-found-node': id, 'data-type': type });
      mark.append(svgEl('path', { class: 'rim', d }), svgEl('path', { d }));
      return mark;
    }));
    this._positionFound();
  }

  _positionFound() {
    if (!this.found.firstChild) return;
    const r = this.renderer, closed = document.getElementById('knob').classList.contains('hidden');
    for (const mark of [...this.found.children]) {
      const id = mark.dataset.foundNode, node = r.diagram.nodes.get(id);
      if (closed || !node || node.type !== mark.dataset.type) { mark.remove(); continue; }
      setAttr(mark, 'visibility', r.isHidden(id) ? 'hidden' : 'visible');
      setAttr(mark, 'transform', `translate(${node.x} ${node.y})`);
    }
  }

  clear() {
    this.renderer.svg.classList.remove('field-comparing');
    this.field.replaceChildren();
    this.badges.replaceChildren();
    this.marks.clear();
    this.wires.replaceChildren();
    this.wired = this.transfer = null;
    this.tune(null);
  }

  // What is on the slider, a node or a wire. Stays while it is there, also with the hand elsewhere.
  tune(id) {
    this.tunedId = id;
    const R = this.renderer, node = R.diagram.nodes.get(id), wire = R.diagram.connections.get(id), k = Math.min(1.6, Math.max(1, 0.8 / this.scale)), pts = wire && R.connPolyline(id);
    const at = node && !R.isHidden(id) ? { x: node.x, y: node.y - (NODE_R[node.type] || 32) - 15 } : pts ? polyPointAt(pts, polyLength(pts) * (Math.abs((wire.labelT ?? 0.5) - 0.25) < 0.2 ? 0.75 : 0.25)) : null;
    setAttr(this.tuned, 'visibility', at ? 'visible' : 'hidden');
    if (at) setAttr(this.tuned, 'transform', `translate(${at.x} ${at.y + (node ? 0 : 9 * k)}) scale(${k})`);
  }

  // The active measured resource link follows the renderer's actual routing.
  showTransfer(event) {
    this.transfer = this.wired = event;
    const pts = this.renderer.connPolyline(event.id);
    if (!pts) return this.wires.replaceChildren();
    const d = 'M' + pts.map(p => p.x + ',' + p.y).join(' L');
    this.wires.replaceChildren(svgEl('path',{d,class:'transfer-rim'}),
      svgEl('path',{d,class:'transfer '+(event.after>event.before ? 'more' : 'less'),'data-wire':event.id}));
  }

  // Lavender is a locator only, never a measurement.
  locate(id) {
    this.transfer = null;
    const d = this.renderer.diagram, wire = d.connections.get(id), node = d.nodes.get(id), at = id && [id, node?.x, node?.y, d.connections.size].join();
    if (at === this.wired) return;
    this.wired = at;
    if (!wire && !node) return this.wires.replaceChildren();
    const all = wire ? [wire] : [...d.incoming(id), ...d.outgoing(id)].filter(c => c.type === ConnectionType.RESOURCE), ids = new Set([...(node ? [id] : []), ...all.flatMap(c => [c.sourceId, c.targetId])]), parts = [];
    for (const c of all) { const pts = this.renderer.connPolyline(c.id); if (pts) parts.push(svgEl('path', { class: wire ? 'primary wire' : 'wire', d: 'M' + pts.map(p => `${p.x},${p.y}`).join(' L') })); }
    for (const i of ids) {
      const n = d.nodes.get(i), primary = !node || i === id, half = primary ? 19 : 10;
      if (n && !this.renderer.isHidden(i)) parts.push(svgEl('path', { class: primary ? 'primary tab' : 'tab', d: `M${n.x - half} ${n.y - (NODE_R[n.type] || 32) - 20} h${2 * half}` }));
    }
    this.wires.replaceChildren(...parts);
  }

  _position(m, node) {
    if (node.x === m.x && node.y === m.y) return;
    m.x = node.x;
    m.y = node.y;
    const at = `translate(${node.x} ${node.y})`;
    setAttr(m.halo, 'transform', at);
    setAttr(m.badge, 'transform', at);
  }

  _remove(id, m) {
    m.halo.remove();
    m.badge.remove();
    this.marks.delete(id);
  }

  _make(node) {
    const halo = svgEl('g', { 'data-field-node': node.id, fill: 'none' });
    const badge = svgEl('g');
    const register = node.type === NodeType.REGISTER;
    const r = (NODE_R[node.type] || 32) + 10;
    const w = register ? 55 : r;
    const h = register ? 40 : r;
    const orbit = () => register
      ? svgEl('rect', { x: -w, y: -h, width: 2*w, height: 2*h, rx: 17 })
      : svgEl('circle', { r });
    // Concentric strokes avoid a filter per node during playback.
    const wash = orbit(), glow = orbit(), rim = orbit();
    halo.append(wash, glow, rim);
    const chip = svgEl('g');
    const bg = svgEl('rect', { x: -26, y: -15, width: 52, height: 30,
      rx: 9, stroke: '#0d0e11', 'stroke-width': 2 });
    const label = svgEl('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-weight': 750, 'font-family': 'var(--mono)', fill: '#10151a' });
    const bars = svgEl('path', { fill: '#b6e94d' });
    chip.append(bg, label, bars);
    // Outboard corners leave the node name and native selection orbit clear.
    const focus = svgEl('path', { fill: 'none', stroke: '#fff', 'stroke-linecap': 'round',
      'stroke-width': 4, d: [-1, 1].flatMap(x => [-1, 1].map(y =>
        `M${x*(w-5)} ${y*(h-5)} h${x*14} v${-y*14}`)).join(' ') });
    badge.append(focus, chip);
    this.field.appendChild(halo);
    this.badges.appendChild(badge);
    const mark = { type: node.type, halo, badge, wash, glow, rim, focus, chip, bg, label, bars };
    this.marks.set(node.id, mark);
    return mark;
  }

  // Up to twenty time bins across the horizon. Height shows the fraction
  // of different samples; keep isolated impulses visible even at fit zoom.
  _barcode(delta) {
    let path = '';
    const n = Math.min(20, delta.length);
    for (let bin = 0; bin < n; bin++) {
      const start = Math.floor(bin * delta.length / n);
      const end = Math.floor((bin + 1) * delta.length / n);
      let count = 0;
      for (let t = start; t < end; t++) if (delta[t]) count++;
      if (!count) continue;
      const height = Math.max(4, 18 * count / (end - start));
      path += `M${-21 + bin*42/n},9h${42/n}v-${height}h-${42/n}Z`;
    }
    return path;
  }

  _readout(m, row, mode, delta, color) {
    const reach = mode === 'reach';
    const text = reach ? '' : mode === 'onset' ? String(row.first)
      : (delta > 0 ? '+' : '−') + (Number.isInteger(delta) && Math.abs(delta) < 100 ? Math.abs(delta) : '');
    if (reach) {
      if (m.series !== row.delta) setAttr(m.bars, 'd', this._barcode(row.delta));
      m.series = row.delta;
    }
    setAttr(m.bars, 'visibility', reach ? 'visible' : 'hidden');
    setAttr(m.label, 'class', text.length < 3 ? 'field-bold' : 'field-sign');
    const width = reach ? 52 : Math.max(34, text.length * 13 + 10);
    setAttr(m.bg, 'width', width);
    setAttr(m.bg, 'x', -width / 2);
    setAttr(m.bg, 'fill', reach ? '#111712' : color);
    setText(m.label, text);
  }

  update(rows, mode = 'reach', tick = 0, focusId = null) {
    if (!rows) { this.clear(); return; }
    this.renderer.svg.classList.add('field-comparing');
    const keep = new Set();
    for (const row of rows) {
      const focused = row.id === focusId;
      const delta = row.delta[tick] || 0;
      const time = mode === 'time';
      const active = time ? delta !== 0 : row.first != null;
      const earlier = time && !active && row.first != null && row.first < tick;
      if (!active && !earlier && !focused) continue;
      const node = this.renderer.diagram.nodes.get(row.id);
      if (!node || this.renderer.isHidden(row.id)) continue;   // in a folded group the group has the mark
      keep.add(node.id);
      let m = this.marks.get(node.id);
      if (m && m.type !== node.type) { this._remove(node.id, m); m = null; }
      if (!m) m = this._make(node);
      this._position(m, node);
      setAttr(m.focus, 'visibility', focused ? 'visible' : 'hidden');
      setAttr(m.halo, 'visibility', active || earlier ? 'visible' : 'hidden');
      setAttr(m.chip, 'visibility', active ? 'visible' : 'hidden');
      if (!active && !earlier) continue;

      const color = earlier ? '#bcc3d0' : time ? delta > 0 ? '#63dfe9' : '#ffb45c' : '#b6e94d';
      const magnitude = time ? Math.abs(delta) : row.peak;
      const strength = Math.sqrt(Math.min(1, magnitude / (row.scale || 1)));
      setAttr(m.halo, 'stroke', color);
      setAttr(m.wash, 'stroke-width', 18 + 14*strength);
      setAttr(m.wash, 'opacity', earlier ? 0 : .05 + .10*strength);
      setAttr(m.glow, 'stroke-width', 9 + 7*strength);
      setAttr(m.glow, 'opacity', earlier ? 0 : .10 + .17*strength);
      setAttr(m.rim, 'stroke-width', earlier ? 2.5 : 2.5 + 3*strength);
      setAttr(m.rim, 'opacity', earlier ? .72 : .68 + .32*strength);
      setAttr(m.rim, 'stroke-dasharray', earlier ? '6 6' : 'none');
      if (active) this._readout(m, row, mode, delta, color);
    }
    for (const [id, m] of this.marks) if (!keep.has(id)) this._remove(id, m);
  }
}

// The overlay is made when it is first needed, so the page listens and not the overlay.
document.addEventListener('field-discovery', e => {
  const app = window.app, ids = e.detail || [];
  if (app && ids.length) app._overlay ||= new FieldOverlay(app.renderer);
  app?._overlay?.discover(ids);
});
