const SVG_NS = 'http://www.w3.org/2000/svg';
// Write only on change. A full render rewrites every attribute and text of
// every element, and even an identical write invalidates style and layout,
// which on a 1000-node canvas cost more than the render's own script.
function setAttr(el, k, v) { v = String(v); if (el.getAttribute(k) !== v) el.setAttribute(k, v); }
function setText(el, t) { t = String(t); if (el.textContent !== t) el.textContent = t; }

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

// A resource type's icon as SVG content centred on (0,0), `size` px across:
// a built-in path filled in the resource's color, or the user's own SVG as an
// <image> (no script runs and nothing external loads in that context).
function resourceIconEl(icon, color, size) {
  const h = size / 2;
  if (Object.prototype.hasOwnProperty.call(RESOURCE_ICONS, icon)) {
    return svgEl('path', { d: RESOURCE_ICONS[icon], fill: color, 'fill-rule': 'evenodd',
      transform: `translate(${-h},${-h}) scale(${size / 24})` });
  }
  return svgEl('image', { href: icon, x: -h, y: -h, width: size, height: size });
}
// The same icon as a standalone inline <svg>, for HTML panels.
function resourceIconSvg(icon, color, size) {
  const svg = svgEl('svg', { class: 'res-icon', width: size, height: size,
    viewBox: `${-size / 2} ${-size / 2} ${size} ${size}`, 'aria-hidden': 'true' });
  svg.appendChild(resourceIconEl(icon, color, size));
  return svg;
}

// ── Live feedback constants ────────────────────────────────────────────────
// One loudness scale for the whole canvas, so a wire and a node hit by the same
// amount look equally strong. Logarithmic over three
// decades: 1 → 0.10, 12 → 0.37, 100 → 0.67, 1000 and up → 1.
const FX = {
  DECADES: 3,
  GLOW: 600,         // ms, a wire settling from the strike to its held glow
  HIT: 420,          // ms, a node's outline fading after units moved through it
  TRAIL: 500,        // ms, the band between a pool's old and new level fading
  WIRE_W: [1.75, 5.25],    // px, wire width at signal 0 and what full signal adds
  STEADY_MS: 400,    // steps shorter than this (above 2.5 a second) hold a steady light, no pulses
  HOLD_STEPS: 4,     // on a fast run a word shows once it has been true this many steps
  MAX_HITS: 60,      // more wires than this at once hold a steady light: that many flickers are only noise
};
function signalOf(amount) { return amount > 0 ? Math.min(1, Math.log10(1 + amount) / FX.DECADES) : 0; }
// Resource colors are the user's. The ones too close to the canvas to read as a
// 2px line are moved away from it: dark ones up on a dark canvas, pale ones down
// on a light one.
let canvasIsLight = false;
function luminance(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function legible(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  for (let i = 0; i < 6 && (canvasIsLight ? luminance(hex) > 0.26 : luminance(hex) < 0.14); i++) hex = mixHex(hex, canvasIsLight ? '#000000' : '#ffffff', 0.2);
  return hex;
}
// The same color, one notch further from the canvas: for small text and pulses.
const lift = (hex, by = 0.2) => mixHex(hex, canvasIsLight ? '#000000' : '#ffffff', by);
// '#rrggbb' a blended t of the way towards b.
const _mixed = new Map();   // the same few blends are asked for on every element, every step
function mixHex(a, b, t) {
  const key = a + b + t, hit = _mixed.get(key);
  if (hit) return hit;
  if (_mixed.size > 4000) _mixed.clear();
  const out = _mixHex(a, b, t);
  _mixed.set(key, out);
  return out;
}
function _mixHex(a, b, t) {
  const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return a;
  const x = p(a), y = p(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
const INK = { body: '#15181e', dim: '#8a90a0' };
// Quiet inks per canvas: a silent wire, a state wire, a label.
const ink = k => ({ silent: ['#5d6578', '#8f96a6'], state: ['#6f778c', '#79809a'], plain: ['#7b8399', '#6b7285'], label: ['#aab0bf', '#4a5162'], up: ['#8fe08f', '#2e7d32'], down: ['#ff9e9c', '#c62828'], dim: ['#8a90a0', '#5b6274'] })[k][canvasIsLight ? 1 : 0];
// Node bodies are dark on any canvas, so what sits on one is only ever lifted.
const onNode = hex => { for (let i = 0; i < 6 && /^#[0-9a-f]{6}$/i.test(hex) && luminance(hex) < 0.14; i++) hex = mixHex(hex, '#ffffff', 0.2); return hex; };
const SEL = 'var(--accent)';
const accentTint = pct => `color-mix(in srgb, var(--accent) ${pct}%, transparent)`;
const uncolored = c => !c || c === '#9e9e9e';
const MONO = "'JetBrains Mono', monospace";
const _motionPref = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const reducedMotion = () => !!_motionPref && _motionPref.matches;
// A child of a canvas element, looked up once: these elements never change shape.
const part = (el, q) => (el._parts || (el._parts = {}))[q] || (el._parts[q] = el.querySelector(q));
function fmtDelta(v) {
  const a = Math.abs(v), n = a >= 100000 ? `${Math.round(a / 1000)}k` : String(+a.toFixed(a < 10 ? 2 : 0));
  return n === '0' ? '' : (v > 0 ? '+' : '\u2212') + n;
}

const NODE_R = { pool: 32, source: 40, drain: 40, gate: 40, converter: 34, register: 32, delay: 36, queue: 32, trader: 33 };
// Every type has its own silhouette, and all of them cover about the same area
// (2,900 to 3,300 square units), so none reads as more important than another. Straight-edged ones are listed here once
// and drawn, clipped against and lit from the same points.
const NODE_PTS = {
  source: [[0, -50], [43, 25], [-43, 25]],
  drain: [[0, 50], [-43, -25], [43, -25]],
  gate: [[0, -40], [40, 0], [0, 40], [-40, 0]],
  trader: [[-18, -29], [18, -29], [34, 0], [18, 29], [-18, 29], [-34, 0]],
  converter: [[-28, -28], [28, -28], [28, 28], [-28, 28]],
  delay: [[-31, -32, 14], [31, -32, 14], [19, 0], [31, 32, 14], [-31, 32, 14], [-19, 0]],
};
// Every node is drawn by the same rule: a dark body, solid planes that say what is
// going on inside, one outline, one number. A plane with nothing to say is left out.
// These are the planes at rest; _liveNode moves them. The number keeps clear ground:
// side planes stand beside it. A third number is that corner's radius.
const NODE_FACETS = {
  source: [NODE_PTS.source.map(p => [...p, 17])],
  converter: [[[25, -25], [27, -21], [27, 27, 8], [-21, 27], [-25, 25]]],
  gate: [[[12, -0.75], [12, -27], [36.5, -2], [36.5, -0.75]], [[12, 0.75], [36.5, 0.75], [36.5, 2], [12, 27]]],
  delay: [[[-20, 0], [-21.3, 6], [-30, 31, 13], [30, 31, 13], [21.3, 6], [20, 0]]],
  trader: [[[-16, -28], [-16, 28], [-17.5, 28, 2], [-33, 0, 3], [-17.5, -28, 2]], [[16, -28], [16, 28], [17.5, 28, 2], [33, 0, 3], [17.5, -28, 2]]],
  register: [[[-40, -19, 6], [-20, -19], [-20, 19], [-40, 19, 6]]],
};
// Where each label sits, measured from its own silhouette rather than one fixed
// line, so a flat register does not leave its name floating.
const LABEL_Y = { pool: 51, source: 43, drain: 64, gate: 57, converter: 46, register: 39, delay: 50, queue: 40, trader: 48 };
// Half width, height above and height below the center, for keeping labels clear.
// Where a milestone's light sits: on the outline, at the upper right.
const MARK_XY = { pool: [23, -23], source: [17, -22], drain: [34, -23], gate: [20, -20], converter: [26, -26], register: [39, -18], delay: [27, -30], queue: [36, -16], trader: [18, -29] };
const NODE_BOX = { pool: [32, 32, 32], source: [43, 48, 25], drain: [43, 25, 48], gate: [40, 40, 40], converter: [28, 28, 28], register: [41, 20, 20], delay: [31, 32, 32], queue: [43, 21, 21], trader: [34, 29, 29] };
const WIRE_GAP = 4;   // an arrow stops this far short of the outline; a wire starts on it

// A closed polygon with its corners rounded to r, or to a corner's own radius.
function roundPoly(pts, r) {
  return pts.map((p, i) => {
    const q = p[2] ?? r, a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
    const to = e => { const l = Math.hypot(e[0] - p[0], e[1] - p[1]); return [p[0] + (e[0] - p[0]) * q / l, p[1] + (e[1] - p[1]) * q / l].map(v => v.toFixed(1)); };
    return `${i ? 'L' : 'M'}${to(a)} Q${p[0]},${p[1]} ${to(b)}`;
  }).join(' ') + ' Z';
}
const circleD = r => `M${-r},0 A${r},${r} 0 1 1 ${r},0 A${r},${r} 0 1 1 ${-r},0 Z`;
const boxD = (w, h, r) => `M${-w + r},${-h} H${w - r} A${r},${r} 0 0 1 ${w},${-h + r} V${h - r} A${r},${r} 0 0 1 ${w - r},${h} H${-w + r} A${r},${r} 0 0 1 ${-w},${h - r} V${-h + r} A${r},${r} 0 0 1 ${-w + r},${-h} Z`;
const NODE_D = {
  pool: circleD(32), register: boxD(41, 20, 7), queue: boxD(43, 21, 21),
  source: roundPoly(NODE_PTS.source, 17), drain: roundPoly(NODE_PTS.drain, 17),
  gate: roundPoly(NODE_PTS.gate, 9), trader: roundPoly(NODE_PTS.trader, 4),
  converter: roundPoly(NODE_PTS.converter, 9), delay: roundPoly(NODE_PTS.delay, 8),
};

// A name short enough to sit in another node's caption.
const shortName = s => s && s.length > 14 ? s.slice(0, 13) + '…' : s || '';

// The outline as it is drawn, rounded corners included, so a wire meets what the
// eye sees and not a sharp corner that is not there.
const _outlines = {}, CORNER_R = { source: 17, drain: 17, gate: 9, trader: 4, converter: 9, delay: 8, register: 8.2 };
function nodeOutline(type) {
  const pts = type === NodeType.REGISTER ? [[-41, -20], [41, -20], [41, 20], [-41, 20]] : NODE_PTS[type], out = [];
  if (_outlines[type] || !pts) return _outlines[type];
  pts.forEach((p, i) => {
    const q = p[2] ?? CORNER_R[type];
    const toward = e => { const l = Math.hypot(e[0] - p[0], e[1] - p[1]); return [p[0] + (e[0] - p[0]) * q / l, p[1] + (e[1] - p[1]) * q / l]; };
    const a = toward(pts[(i + pts.length - 1) % pts.length]), b = toward(pts[(i + 1) % pts.length]);
    for (let k = 0; k <= 8; k++) { const t = k / 8, m = 1 - t; out.push([m * m * a[0] + 2 * m * t * p[0] + t * t * b[0], m * m * a[1] + 2 * m * t * p[1] + t * t * b[1]]); }
  });
  return _outlines[type] = out;
}

// Where to cut a pool from left to right so that the part before the cut holds the
// share `s` of its area.
function circleCut(s) {
  if (s <= 0) return -32; if (s >= 1) return 32;
  let lo = -1, hi = 1;
  for (let i = 0; i < 20; i++) { const x = (lo + hi) / 2; if (0.5 + (x * Math.sqrt(1 - x * x) + Math.asin(x)) / Math.PI < s) lo = x; else hi = x; }
  return 31 * lo;
}

function nodeEdgeDist(type, nx, ny) {
  const pts = nodeOutline(type);
  if (pts) {
    let far = 0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
      const ex = bx - ax, ey = by - ay, den = nx * ey - ny * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = (ax * ey - ay * ex) / den, u = (ax * ny - ay * nx) / den;
      if (t > far && u >= -1e-6 && u <= 1 + 1e-6) far = t;
    }
    if (far) return far;
  }
  if (type === NodeType.QUEUE) {
    const c = 22, q = 21, flat = q / (Math.abs(ny) || 1e-3);
    return flat * Math.abs(nx) <= c ? flat : c * Math.abs(nx) + Math.sqrt(Math.max(0, q * q - c * c * ny * ny));
  }
  return 32;
}

function nodeBoundaryPoint(node, tx, ty, gap = WIRE_GAP) {
  const dx = tx - node.x, dy = ty - node.y;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = dx / dist, ny = dy / dist, t = nodeEdgeDist(node.type, nx, ny) + gap;
  return { x: node.x + nx * t, y: node.y + ny * t };
}

// Auto quadratic control-point: perpendicular nudge off the midpoint.
function connAutoCP(p1, p2) {
  const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x, dy = p2.y - p1.y;
  return { x: mx - dy * 0.12, y: my + dx * 0.12 };
}

// Actual control point for a curve connection (auto + stored offset).
function connCP(conn, p1, p2) {
  const a = connAutoCP(p1, p2);
  return { x: a.x + (conn.cpDx || 0), y: a.y + (conn.cpDy || 0) };
}

// ── Orthogonal (right-angle) connector routing ─────────────────────────────
// An ortho connection is a chain of axis-aligned segments. Its shape is stored
// as a list of interior corner points (conn.waypoints). Until the user drags it
// the route is the default H-V-H elbow derived from bendPct, so old diagrams
// (and freshly-styled connections) render unchanged.

// Interior corner points (centres), either explicit waypoints or the default.
function orthoWaypoints(conn, src, tgt) {
  if (conn.waypoints && conn.waypoints.length)
    return conn.waypoints.map(p => ({ x: p.x, y: p.y }));
  const bPct = conn.bendPct ?? 0.5;
  const bx = src.x + (tgt.x - src.x) * bPct;
  return [{ x: bx, y: src.y }, { x: bx, y: tgt.y }];
}

// Insert corners so every consecutive pair is axis-aligned (defensive: keeps a
// route looking orthogonal even after a node is moved out from under it).
function orthogonalizePts(pts) {
  if (pts.length < 2) return pts.map(p => ({ x: p.x, y: p.y }));
  const out = [{ x: pts[0].x, y: pts[0].y }];
  for (let i = 1; i < pts.length; i++) {
    const a = out[out.length - 1], b = pts[i];
    if (Math.abs(a.x - b.x) > 0.5 && Math.abs(a.y - b.y) > 0.5)
      out.push({ x: b.x, y: a.y }); // go horizontal first, then vertical
    out.push({ x: b.x, y: b.y });
  }
  return out;
}

// Drop duplicate and collinear corners so redundant bends collapse away.
function orthoCleanupFull(pts) {
  const p = [];
  for (const q of pts) {
    const last = p[p.length - 1];
    if (last && Math.abs(last.x - q.x) < 0.5 && Math.abs(last.y - q.y) < 0.5) continue;
    p.push({ x: q.x, y: q.y });
  }
  let changed = true;
  while (changed && p.length > 2) {
    changed = false;
    for (let i = 1; i < p.length - 1; i++) {
      const a = p[i - 1], m = p[i], b = p[i + 1];
      const colX = Math.abs(a.x - m.x) < 0.5 && Math.abs(m.x - b.x) < 0.5;
      const colY = Math.abs(a.y - m.y) < 0.5 && Math.abs(m.y - b.y) < 0.5;
      if (colX || colY) { p.splice(i, 1); changed = true; break; }
    }
  }
  return p;
}

// Full corner chain in node-centre space: [src.centre, …corners, tgt.centre].
function orthoCenterPoints(conn, src, tgt) {
  const wps = orthoWaypoints(conn, src, tgt);
  return orthogonalizePts([{ x: src.x, y: src.y }, ...wps, { x: tgt.x, y: tgt.y }]);
}

// Same chain but with the first/last points clipped to the node boundaries —
// this is what actually gets drawn. Same length as orthoCenterPoints so handle
// indices map 1:1 to segments.
function orthoClippedPoints(conn, src, tgt) {
  const O = orthoCenterPoints(conn, src, tgt);
  if (O.length < 2) return O;
  O[0] = nodeBoundaryPoint(src, O[1].x, O[1].y, 0);
  O[O.length - 1] = nodeBoundaryPoint(tgt, O[O.length - 2].x, O[O.length - 2].y);
  return O;
}

// Apply a perpendicular drag of one segment, keeping the route orthogonal.
// `base` is the orthoCenterPoints snapshot taken when the drag began; dx/dy are
// the total world-space movement since then. Writes the result to conn.waypoints.
// Dragging an end stub auto-inserts a bend so the fixed node attachment is kept.
function orthoDragSegment(conn, base, segIndex, dx, dy) {
  const n = base.length;
  if (segIndex < 0 || segIndex >= n - 1) return;
  const A = base[segIndex], B = base[segIndex + 1];
  const S = base[0], T = base[n - 1];
  const horiz = Math.abs(A.y - B.y) < 0.5;
  let interior = base.slice(1, n - 1).map(p => ({ x: p.x, y: p.y }));

  if (segIndex === 0) {
    // Stub leaving the source: insert a bend so src stays attached.
    if (horiz) { const ny = S.y + dy; interior = [{ x: S.x, y: ny }, { x: B.x, y: ny }, ...interior.slice(1)]; }
    else       { const nx = S.x + dx; interior = [{ x: nx, y: S.y }, { x: nx, y: B.y }, ...interior.slice(1)]; }
  } else if (segIndex === n - 2) {
    // Stub entering the target.
    if (horiz) { const ny = T.y + dy; interior = [...interior.slice(0, -1), { x: A.x, y: ny }, { x: T.x, y: ny }]; }
    else       { const nx = T.x + dx; interior = [...interior.slice(0, -1), { x: nx, y: A.y }, { x: nx, y: T.y }]; }
  } else {
    // Interior segment: slide it perpendicular by moving both its corners.
    if (horiz) { interior[segIndex - 1] = { x: A.x, y: A.y + dy }; interior[segIndex] = { x: B.x, y: B.y + dy }; }
    else       { interior[segIndex - 1] = { x: A.x + dx, y: A.y }; interior[segIndex] = { x: B.x + dx, y: B.y }; }
  }

  const full = orthoCleanupFull([S, ...interior, T]);
  let wp = full.slice(1, full.length - 1).map(p => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  if (wp.length > 16) wp = wp.slice(0, 16);
  conn.waypoints = wp;
}

// The four points of the small loop a node draws to itself: out on its upper
// left, back in on its upper right, both on the outline.
function selfLoopPts(node) {
  const { x, y } = node, a = nodeBoundaryPoint(node, x - 0.56, y - 0.83, 0), e = nodeBoundaryPoint(node, x + 0.56, y - 0.83);
  return [[a.x, a.y], [x - 52, a.y - 56], [x + 52, a.y - 56], [e.x, e.y]];
}

function connPathD(conn, src, tgt) {
  if (src.id === tgt.id) {
    // Self-loop: a small loop above the node (used by self state modifiers).
    const [a, b, c, e] = selfLoopPts(src);
    return `M ${a} C ${b} ${c} ${e}`;
  }

  const style = conn.pathStyle || 'curve';

  if (style === 'straight') {
    const p1 = nodeBoundaryPoint(src, tgt.x, tgt.y, 0);
    const p2 = nodeBoundaryPoint(tgt, src.x, src.y);
    return `M ${p1.x},${p1.y} L ${p2.x},${p2.y}`;
  }

  if (style === 'ortho') {
    const O = orthoClippedPoints(conn, src, tgt);
    if (O.length < 2) return `M ${src.x},${src.y} L ${tgt.x},${tgt.y}`;
    return `M ${O[0].x},${O[0].y}` + O.slice(1).map(p => ` L ${p.x},${p.y}`).join('');
  }

  // curve (default)
  const p1 = nodeBoundaryPoint(src, tgt.x, tgt.y, 0);
  const p2 = nodeBoundaryPoint(tgt, src.x, src.y);
  const cp = connCP(conn, p1, p2);
  return `M ${p1.x},${p1.y} Q ${cp.x},${cp.y} ${p2.x},${p2.y}`;
}

// The drawn path of a connection as a polyline: exact for straight and ortho
// routes, 24 segments for curves. Measuring this in JS replaces
// getTotalLength/getPointAtLength/getBBox on the SVG path, each of which forces
// a synchronous layout of the whole canvas when the DOM has pending writes
// (about half of a 1000-node render went there).
function connPolyline(conn, src, tgt) {
  const N = 24;
  if (src.id === tgt.id) {
    const P = selfLoopPts(src);
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, mt = 1 - t;
      const a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, e = t * t * t;
      pts.push({ x: a * P[0][0] + b * P[1][0] + c * P[2][0] + e * P[3][0], y: a * P[0][1] + b * P[1][1] + c * P[2][1] + e * P[3][1] });
    }
    return pts;
  }
  const style = conn.pathStyle || 'curve';
  if (style === 'ortho') {
    const O = orthoClippedPoints(conn, src, tgt);
    return O.length < 2 ? [{ x: src.x, y: src.y }, { x: tgt.x, y: tgt.y }] : O;
  }
  const p1 = nodeBoundaryPoint(src, tgt.x, tgt.y, 0);
  const p2 = nodeBoundaryPoint(tgt, src.x, src.y);
  if (style === 'straight') return [p1, p2];
  const cp = connCP(conn, p1, p2);
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, mt = 1 - t;
    pts.push({ x: mt * mt * p1.x + 2 * mt * t * cp.x + t * t * p2.x, y: mt * mt * p1.y + 2 * mt * t * cp.y + t * t * p2.y });
  }
  return pts;
}

// The part of a route outside a frame at one of its ends, from where it last leaves the
// frame. One that never leaves it goes to something lying on the folded frame: only its last bit.
function cutAtFrame(pts, { x, y, w, h }, gap = 0) {
  const l = x - gap, t = y - gap, r = x + w + gap, b = y + h + gap, inside = p => p.x >= l && p.x <= r && p.y >= t && p.y <= b;
  let i = pts.length - 2;
  while (i >= 0 && !(inside(pts[i]) && !inside(pts[i + 1]))) i--;
  // A node by the edge sticks out past it, so its wire starts outside: join it to the frame.
  if (i < 0 && !inside(pts[0])) return [{ x: Math.max(l, Math.min(r, pts[0].x)), y: Math.max(t, Math.min(b, pts[0].y)) }, ...pts];
  if (i < 0) {
    const len = polyLength(pts), from = Math.max(0, len - 44), at = polyPointAt(pts, from);
    let run = 0;
    return [{ x: at.x, y: at.y }, ...pts.filter((p, k) => (run += k ? Math.hypot(p.x - pts[k - 1].x, p.y - pts[k - 1].y) : 0) > from + 0.01)];
  }
  const p = pts[i], q = pts[i + 1], dx = q.x - p.x, dy = q.y - p.y;
  const k = Math.min(dx > 0 ? (r - p.x) / dx : dx < 0 ? (l - p.x) / dx : 1, dy > 0 ? (b - p.y) / dy : dy < 0 ? (t - p.y) / dy : 1);
  return [{ x: p.x + dx * k, y: p.y + dy * k }, ...pts.slice(i + 1)];
}

function polyLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return len;
}

// Point `dist` along a polyline (clamped), with the unit direction of travel there.
function polyPointAt(pts, dist) {
  let walked = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (seg > 0 && (walked + seg >= dist || i === pts.length - 1)) {
      const u = Math.max(0, Math.min(1, (dist - walked) / seg));
      return { x: a.x + u * (b.x - a.x), y: a.y + u * (b.y - a.y), dx: (b.x - a.x) / seg, dy: (b.y - a.y) / seg };
    }
    walked += seg;
  }
  const p = pts[pts.length - 1] || { x: 0, y: 0 };
  return { x: p.x, y: p.y, dx: 1, dy: 0 };
}

// ── Ball animation system ─────────────────────────────────────────────────

// A resource's own icon, moving on its own. A canvas-colored edge around the
// icon's shape keeps it apart from the wire it rides, which has the same color.
function travellingIcon(icon, color, size) {
  const g = svgEl('g', { opacity: '0', 'pointer-events': 'none' });
  const face = resourceIconEl(icon, color, size);
  if (face.tagName === 'path') {
    const edge = face.cloneNode();
    for (const [k, v] of [['fill', 'var(--cv)'], ['stroke', 'var(--cv)'], ['stroke-width', 5 * 24 / size], ['stroke-linejoin', 'round']]) edge.setAttribute(k, v);
    g.appendChild(edge);
  }
  g.appendChild(face);
  return g;
}

class BallSystem {
  constructor(layer) {
    this.layer = layer;
    this._balls = [];
    this._running = false;
  }

  // Ceiling on simultaneously animating dots (see spawn).
  static get MAX_LIVE() { return 240; }

  // `pts` is the connection's polyline (Renderer.connPolyline).
  // `dots` is how many dots this transfer may use; 0 draws one pulse instead.
  spawn(pts, amount, color, durationMs, icon = null, dots = 0, connId = null) {
    if (!pts || pts.length < 2) return;
    // Respect the user's motion preference: transfers still happen, the
    // travelling-ball animation is simply skipped.
    if (reducedMotion()) return;
    // Nothing to animate for, and nothing that would ever clear it. Cleanup runs
    // from requestAnimationFrame, which a browser suspends in a hidden tab while
    // it keeps the setInterval that drives the steps running (throttled). So a
    // run left in a background tab kept producing dots that nothing consumed:
    // measured climbing past 30,000 elements with the step cost going from 27ms
    // to 485ms. Producing only while something can consume keeps the two in step.
    if (typeof document !== 'undefined' && document.hidden) return;
    // Hard ceiling on live dots. They are decoration: past this many the canvas
    // is a solid mass of them anyway, and each one costs a getPointAtLength per
    // frame. A big model at the top of the speed slider used to hold 1,500 at
    // once and drag the page to about 17fps.
    if (this._balls.length >= BallSystem.MAX_LIVE) return;
    if (!(amount > 0)) return;
    const pathLen = polyLength(pts) - 10;   // stops at the arrowhead
    if (pathLen < 1) return;

    // Uncolored/default flows travel as warm amber dots (the design's #ffd27a);
    // explicitly typed resources keep their own color so the type still reads.
    color = lift(legible(uncolored(color) ? '#ffb74d' : color), 0.45);

    const s = signalOf(amount), now = performance.now();
    const add = (el, tail, tailLen, start) => {
      if (tail) this.layer.append(tail);
      this.layer.append(el);
      this._balls.push({ el, tail, tailLen, icon: !!icon, pts, pathLen, start, dur: durationMs, connId });
    };
    if (dots) {
      // One mark per unit, up to the wire's share of the ceiling, so a busy step
      // spreads its dots over every wire instead of spending them on the first few.
      const n = Math.max(1, Math.min(12, Math.round(amount), dots, Math.floor(pathLen / (icon ? 16 : 10)), BallSystem.MAX_LIVE - this._balls.length));
      const stagger = durationMs * (icon ? 16 : 10) / pathLen;   // one mark's width apart
      for (let i = 0; i < n; i++)
        add(icon ? travellingIcon(icon, color, 13) : svgEl('circle', { r: '3.25', fill: color, stroke: 'var(--cv)', 'stroke-width': '1.5', opacity: '0', 'pointer-events': 'none' }), null, 0, now + i * stagger);
    } else {
      // One pulse per transfer. Its width and the length of its tail carry the
      // amount, so 12 and 1000 no longer look the same and cost the same.
      const tailLen = Math.min(pathLen * 0.6, 12 + 46 * s);
      const tail = svgEl('polyline', {
        points: pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '),
        fill: 'none', stroke: color, 'stroke-width': String(FX.WIRE_W[0] + 0.75 + FX.WIRE_W[1] * s), 'stroke-linecap': 'round',
        'stroke-linejoin': 'round', 'stroke-dasharray': `${tailLen} ${pathLen * 2}`,
        'stroke-dashoffset': String(tailLen), opacity: '0', 'pointer-events': 'none',
      });
      add(icon ? travellingIcon(icon, color, 15 + 5 * s) : svgEl('g'), tail, tailLen, now);
    }

    if (!this._running) this._loop();
  }

  // The wire moved under what is travelling on it (a node being dragged, a bend
  // being reshaped): carry on from the same fraction of the new route. Without a
  // route the wire is gone, and so is its traffic.
  reroute(connId, pts) {
    if (!this._balls.length) return;
    const pathLen = pts ? polyLength(pts) - 10 : 0, gone = pathLen < 1;
    this._balls = this._balls.filter(b => {
      if (b.connId !== connId) return true;
      if (gone) { b.el.remove(); b.tail?.remove(); return false; }
      b.pts = pts; b.pathLen = pathLen;
      if (b.tail) {
        b.tail.setAttribute('points', pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
        b.tail.setAttribute('stroke-dasharray', `${b.tailLen} ${pathLen * 2}`);
      }
      return true;
    });
  }

  clear() {
    for (const b of this._balls) { b.el.remove(); b.tail?.remove(); }
    this._balls = [];
  }

  _loop() {
    this._running = true;
    const tick = (now) => {
      this._balls = this._balls.filter(b => {
        const t = (now - b.start) / b.dur;
        if (t < 0) { return true; }  // not started yet
        if (t >= 1) { b.el.remove(); b.tail?.remove(); return false; }
        // A pulse leaves hard and arrives soft; dots keep an even pace and spacing.
        const at = (b.tail ? 1 - Math.pow(1 - t, 1.6) : t) * b.pathLen;
        const pt = polyPointAt(b.pts, at);
        const fade = String(t > 0.85 ? (1 - t) / 0.15 : 1);
        if (b.tail) {
          b.tail.setAttribute('stroke-dashoffset', String(b.tailLen - at));
          b.tail.setAttribute('opacity', fade);
        }
        if (b.icon || !b.tail) b.el.setAttribute('transform', `translate(${pt.x},${pt.y})`);
        b.el.setAttribute('opacity', fade);
        return true;
      });
      if (this._balls.length > 0) requestAnimationFrame(tick);
      else this._running = false;
    };
    requestAnimationFrame(tick);
  }
}

// ── Minimap ────────────────────────────────────────────────────────────────
// A small overview of the whole diagram with a draggable viewport rectangle —
// for navigating the large, sprawling models. Drawn on a <canvas> for cheap
// rendering of hundreds of nodes; click/drag re-centres the main view.
class Minimap {
  constructor(container, canvas, diagram, renderer) {
    this.container = container;
    this.canvas = canvas;
    this.diagram = diagram;
    this.renderer = renderer;
    this.visible = false;
    this._mm = null;  // last { scale, offX, offY } mapping world → minimap px
    this._bindInteraction();
  }

  setVisible(v) {
    this.visible = v;
    this.container.classList.toggle('hidden', !v);
    if (v) this.update();
  }

  update() {
    if (!this.visible) return;
    const cv = this.canvas;
    const W = cv.width = cv.clientWidth || 180;
    const H = cv.height = cv.clientHeight || 120;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(13,14,17,0.94)';
    ctx.fillRect(0, 0, W, H);

    const box = this.renderer._contentBounds();
    const vp = this.renderer._viewportWorld();
    if (!box) { this._mm = null; this._drawViewport(ctx, vp, 1, 0, 0); return; }

    // Map the union of content + current viewport so the rectangle is always
    // visible even after panning into empty space.
    const minX = Math.min(box.minX, vp.x0), minY = Math.min(box.minY, vp.y0);
    const maxX = Math.max(box.maxX, vp.x1), maxY = Math.max(box.maxY, vp.y1);
    const pad = 14;
    const cw = Math.max(1, maxX - minX), ch = Math.max(1, maxY - minY);
    const scale = Math.min((W - pad * 2) / cw, (H - pad * 2) / ch);
    const offX = (W - cw * scale) / 2 - minX * scale;
    const offY = (H - ch * scale) / 2 - minY * scale;
    this._mm = { scale, offX, offY };
    const wx = x => x * scale + offX, wy = y => y * scale + offY;

    // Groups as faint rects.
    ctx.fillStyle = 'rgba(138,144,160,0.10)';
    for (const g of this.diagram.groups.values())
      ctx.fillRect(wx(g.x), wy(g.y), g.w * scale, g.h * scale);

    // Connections as hairlines.
    ctx.strokeStyle = 'rgba(120,140,170,0.30)'; ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (const c of this.diagram.connections.values()) {
      const s = this.diagram.nodes.get(c.sourceId), t = this.diagram.nodes.get(c.targetId);
      if (!s || !t) continue;
      const way = this.renderer.isCut(c) ? this.renderer.connPolyline(c.id) : [s, t];
      if (way) { ctx.moveTo(wx(way[0].x), wy(way[0].y)); ctx.lineTo(wx(way.at(-1).x), wy(way.at(-1).y)); }
    }
    ctx.stroke();

    // Nodes as dots, coloured by type.
    const NS = (typeof NODE_STROKE !== 'undefined') ? NODE_STROKE : {};
    for (const n of this.diagram.nodes.values()) {
      if (this.renderer.isHidden(n.id)) continue;
      ctx.fillStyle = NS[n.type] || '#4a9eff';
      ctx.beginPath(); ctx.arc(wx(n.x), wy(n.y), 2, 0, Math.PI * 2); ctx.fill();
    }

    this._drawViewport(ctx, vp, scale, offX, offY);
  }

  _drawViewport(ctx, vp, scale, offX, offY) {
    const x = vp.x0 * scale + offX, y = vp.y0 * scale + offY;
    const w = (vp.x1 - vp.x0) * scale, h = (vp.y1 - vp.y0) * scale;
    const accent = accentColor();
    ctx.globalAlpha = 0.08; ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1; ctx.strokeStyle = accent; ctx.lineWidth = 1.2;
    ctx.strokeRect(x, y, w, h);
  }

  _panToEvent(e) {
    if (!this._mm) return;
    const rect = this.canvas.getBoundingClientRect();
    const wx = (e.clientX - rect.left - this._mm.offX) / this._mm.scale;
    const wy = (e.clientY - rect.top - this._mm.offY) / this._mm.scale;
    this.renderer.centerOn(wx, wy);
    this.update();
  }

  _bindInteraction() {
    let dragging = false;
    this.canvas.addEventListener('mousedown', (e) => { dragging = true; this._panToEvent(e); e.preventDefault(); });
    window.addEventListener('mousemove', (e) => { if (dragging) this._panToEvent(e); });
    // A grayed out button swallows the mouseup.
    for (const type of ['pointerup', 'mouseup']) window.addEventListener(type, () => { dragging = false; });
  }
}

// ── Main Renderer ─────────────────────────────────────────────────────────

class Renderer {
  static _count = 0;
  constructor(svg, diagram, engine = null) {
    this.svg = svg;
    this.diagram = diagram;
    this.engine = engine;          // for live on-canvas charts (reads history)
    this.selectedId = null;        // primary selection (node or connection)
    this.selectedIds = new Set();  // multi-selected node ids
    this._flow = null;             // connId -> { amount, color } moved in the shown step, null before a run
    this._delta = new Map();       // nodeId -> change in the last live step
    this._stepNo = 0;              // counts shown steps, for words that must hold on fast runs
    this._scrubAt = null;          // history index being replayed
    this._nodeEls = new Map();
    this._connEls = new Map();
    this._groupEls = new Map();
    this._noteEls = new Map();
    this._chartEls = new Map();
    this._chartHover = null;  // { id, idx } — on-canvas chart hover readout
    this._scrubSnap = null;   // { nodeId: value } — history preview during scrubbing
    this.emphasis = null;     // { nodes:Set, conns:Set } — spotlight (Loops panel)
    this.finding = null;      // () => what a search leaves lit, or null (App._found). Goes before `emphasis`
    this.unfolded = false;    // draw every group open, whatever the diagram says (replay)
    this._hid = new Map();    // node id -> the folded group it is put away in
    this._folds = new Map();  // group id -> its hidden nodes, for folded groups
    this._under = new Map();  // ids of open groups put away inside a folded one -> that one
    this._panX = 0;
    this._panY = 0;
    this._scale = 1;

    // The canvas's client rect, cached: zoom and every pointer move need it, and
    // reading it after a DOM write lays out the whole canvas. Dropped whenever
    // the canvas may have moved or resized (panels opening, window resize).
    this._rect = null;
    const dropRect = () => { this._rect = null; };
    if (typeof ResizeObserver === 'function') new ResizeObserver(dropRect).observe(svg);
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', dropRect);
      window.addEventListener('scroll', dropRect, true);
    }

    this._setup();
    this.balls = new BallSystem(this.ballLayer);
    this._loose = new Set();    // wires whose label needs a place
    this._edited = new Set();   // wires whose source changed since the shown step
  }

  _setup() {
    const defs = svgEl('defs');

    // Grid — kept fixed to the viewport but its patternTransform tracks the
    // pan/zoom (see _updateTransform), so it visually moves and scales with the
    // content while always covering the screen.
    const pat = svgEl('pattern', { id: 'grid', x: '-13', y: '-13', width: '26', height: '26', patternUnits: 'userSpaceOnUse' });
    pat.appendChild(svgEl('circle', { cx: '13', cy: '13', r: '1', fill: '#262a33' }));
    defs.appendChild(pat);
    this._gridPat = pat;

    // Dot overlay
    const pat2 = svgEl('pattern', { id: 'dots', width: '26', height: '26', patternUnits: 'userSpaceOnUse' });
    pat2.appendChild(svgEl('circle', { cx: '0', cy: '0', r: '1', fill: '#22252e' }));
    defs.appendChild(pat2);
    this._dotPat = pat2;

    // Every pool's level is drawn inside this one circle.
    const poolClip = svgEl('clipPath', { id: 'pool-clip' });
    poolClip.appendChild(svgEl('circle', { r: '31' }));
    defs.appendChild(poolClip);
    // Moving planes are cut to their node's own shape.
    for (const T of ['source', 'drain', 'gate', 'converter', 'delay', 'queue']) {
      const c = svgEl('clipPath', { id: `${T}-clip` });
      c.appendChild(svgEl('path', { d: NODE_D[T] }));
      defs.appendChild(c);
    }

    // Glow
    const filt = svgEl('filter', { id: 'glow', x: '-40%', y: '-40%', width: '180%', height: '180%' });
    filt.appendChild(svgEl('feGaussianBlur', { stdDeviation: '5', result: 'b' }));
    const merge = svgEl('feMerge');
    merge.appendChild(svgEl('feMergeNode', { in: 'b' }));
    merge.appendChild(svgEl('feMergeNode', { in: 'SourceGraphic' }));
    filt.appendChild(merge);
    defs.appendChild(filt);

    this.svg.appendChild(defs);
    this._bgRect = svgEl('rect', { width: '100%', height: '100%', fill: '#0d0e11' });
    this._gridStroke = pat.firstChild;
    this.svg.appendChild(this._bgRect);
    this.svg.appendChild(svgEl('rect', { width: '100%', height: '100%', fill: 'url(#grid)' }));

    // Onboarding hint, shown only while the canvas is completely empty:
    // a ghost of the chase-loop mark above the copy (12c).
    // Lives outside the pan/zoom root so it stays centred in the viewport.
    this._emptyHint = svgEl('g', { 'pointer-events': 'none', visibility: 'hidden' });
    // Nested <svg> anchored at the viewport centre; overflow:visible lets the
    // mark draw around that point without knowing the canvas size.
    const ghostWrap = svgEl('svg', { x: '50%', y: '50%', width: '1', height: '1', overflow: 'visible' });
    const ghostMark = svgEl('g', { transform: 'translate(0,-96) scale(1.7) translate(-16,-16)' });
    for (const d of ['M6.6,12.6 A10,10 0 0 1 25.4,12.6', 'M25.4,19.4 A10,10 0 0 1 6.6,19.4'])
      ghostMark.appendChild(svgEl('path', { d, fill: 'none', stroke: '#2f3542', 'stroke-width': '3', 'stroke-linecap': 'round' }));
    ghostMark.appendChild(svgEl('circle', { cx: '16', cy: '16', r: '3.4', fill: '#2f3542' }));
    ghostWrap.appendChild(ghostMark);
    this._emptyHint.appendChild(ghostWrap);
    // Short lines on purpose: SVG text does not wrap, so the one long sentence
    // this used to be ran 612px wide and was chopped at both ends on any canvas
    // narrower than that, which includes a 1024px window.
    const hintLines = [
      ['An empty economy', '16', '600', '#8a90a0'],
      ['Pick a node from the palette, then click to place it.', '12', '400', '#818797'],
      ['Connect nodes with Resource (R) or State (T).', '12', '400', '#818797'],
      ['Or browse the starter templates in Library.', '12', '400', '#818797'],
    ];
    hintLines.forEach(([txt, size, weight, fill], i) => {
      const t = svgEl('text', {
        x: '50%', y: '50%', transform: `translate(0,${(i - (hintLines.length - 1) / 2) * 24})`,
        'text-anchor': 'middle', 'font-family': 'var(--font)',
        'font-size': size, 'font-weight': weight, fill,
      });
      t.textContent = txt;
      this._emptyHint.appendChild(t);
    });
    this.svg.appendChild(this._emptyHint);

    this.root = svgEl('g', { id: 'root' });
    this.groupLayer = svgEl('g');
    this.connLayer = svgEl('g');
    this.nodeLayer = svgEl('g');
    this.chartLayer = svgEl('g');
    this.noteLayer = svgEl('g');
    // Selection handles live here rather than inside the item they belong to.
    // A group's element sits in groupLayer and a connection's in connLayer,
    // both below nodeLayer, so a node parked near a corner covered the handle
    // completely: the press still started a resize (the editor probes handles
    // before the hit test, which is deliberate and correct), so the user
    // pressed a node, the node did not move, and the group silently resized.
    // A plain click was swallowed the same way, leaving the node unselectable
    // there. Note and chart handles never had the problem because their layers
    // already paint above nodeLayer. Drawing every handle above the content
    // makes the hot region and the visible region the same thing again.
    this.handleLayer = svgEl('g');
    this.ballLayer = svgEl('g');
    // Connection label pills sit above the moving balls. Inside each
    // connection's own group they were painted over by every ball that
    // travelled the line, so a running diagram hid its own rates and names.
    this.labelLayer = svgEl('g');
    this.tempLayer = svgEl('g');
    // Try a change: how the pointed-at item is wired goes under the wires, what was measured goes on top.
    this.wiredLayer = svgEl('g', { class: 'wired', 'pointer-events': 'none' });
    this.markLayer = svgEl('g', { class: 'marks' });
    this.root.append(this.groupLayer, this.wiredLayer, this.connLayer, this.nodeLayer,
                     this.chartLayer, this.noteLayer, this.ballLayer, this.labelLayer, this.markLayer, this.handleLayer, this.tempLayer);
    this.svg.appendChild(this.root);

    this._updateTransform();
  }

  setPan(x, y) { this._panX = x; this._panY = y; this._updateTransform(); }
  // Canvas background override (simulation meta). Empty string restores the
  // theme default. The grid stroke flips dark/light to stay visible.
  setBackground(color) {
    const bg = color || '#0d0e11';
    this._bgRect.setAttribute('fill', bg);
    let light = false;
    const m = /^#([0-9a-f]{6})$/i.exec(bg);
    if (m) {
      const v = parseInt(m[1], 16);
      const lum = 0.299 * (v >> 16 & 255) + 0.587 * (v >> 8 & 255) + 0.114 * (v & 255);
      light = lum > 140;
    }
    if (this._gridStroke) this._gridStroke.setAttribute('fill', light ? 'rgba(0,0,0,0.18)' : '#262a33');
    if (light !== canvasIsLight) { canvasIsLight = light; this.requestRender(); }
    this.svg.style.setProperty('--cv', bg);
    this.svg.classList.toggle('light', light);
  }

  _updateTransform() {
    const t = `translate(${this._panX},${this._panY}) scale(${this._scale})`;
    this.root.setAttribute('transform', t);
    for (const b of this._foldBtns || []) this._placeFoldButton(b);
    if (this.marks && this._markScale !== this._scale) this.renderMarks();
    // Keep the grid in lock-step with the content so panning reads as motion.
    if (this._gridPat) this._gridPat.setAttribute('patternTransform', t);
    if (this._dotPat) this._dotPat.setAttribute('patternTransform', t);
    if (this.onViewChange) this.onViewChange(this._scale);
  }

  canvasRect() { return this._rect || (this._rect = this.svg.getBoundingClientRect()); }

  // 0.1 floor: at 0.25 a large diagram (F2P, 1800 units wide) could not fit a
  // phone-width frame or embed and was cropped on both sides. fitView lowers
  // the floor to whatever shows a bigger diagram whole (a 1000-node diagram is
  // about 15k units wide), so zooming after a fit does not jump back to 0.1.
  _clampScale(s) { return Math.max(this._minScale || 0.1, Math.min(3, s)); }

  // Zoom by `factor` keeping the point under (clientX, clientY) fixed.
  zoomBy(factor, clientX, clientY) {
    const r = this.canvasRect();
    const sx = clientX - r.left, sy = clientY - r.top;
    const wx = (sx - this._panX) / this._scale;
    const wy = (sy - this._panY) / this._scale;
    this._scale = this._clampScale(this._scale * factor);
    this._panX = sx - wx * this._scale;
    this._panY = sy - wy * this._scale;
    this._updateTransform();
  }

  // Zoom about the viewport centre (for the +/− buttons).
  zoomStep(factor) {
    const r = this.canvasRect();
    this.zoomBy(factor, r.left + r.width / 2, r.top + r.height / 2);
  }

  // Set an absolute zoom level, keeping the viewport centre fixed.
  zoomTo(scale) {
    const target = this._clampScale(scale);
    this.zoomStep(target / this._scale);
  }

  resetView() { this._panX = 0; this._panY = 0; this._scale = 1; this._updateTransform(); }

  // Bounding box (in world coords) of everything on the canvas, or null if empty.
  _contentBounds() {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, any = false;
    const ext = (x0, y0, x1, y1) => {
      any = true;
      minX = Math.min(minX, x0); minY = Math.min(minY, y0);
      maxX = Math.max(maxX, x1); maxY = Math.max(maxY, y1);
    };
    const NR = 40; // node half-extent incl. label padding
    // A long name is wider than its node.
    for (const n of this.diagram.nodes.values()) if (!this.isHidden(n.id)) { const half = Math.max(NR, (n.label || '').length * 3.1); ext(n.x - half, n.y - NR, n.x + half, n.y + NR); }
    for (const g of this.diagram.groups.values()) ext(g.x, g.y, g.x + g.w, g.y + g.h);
    for (const nt of this.diagram.notes.values()) ext(nt.x, nt.y, nt.x + (nt.w || 160), nt.y + (nt.h || 100));
    for (const c of this.diagram.charts.values()) ext(c.x, c.y, c.x + (c.w || 280), c.y + (c.h || 180));
    return any ? { minX, minY, maxX, maxY } : null;
  }

  // Frame all content in the viewport with padding. Zooms out to fit large
  // diagrams; never zooms in past 100% (so a tiny diagram is centred, not blown
  // up). Falls back to a plain reset when the canvas is empty or unsized.
  fitView(pad = 80) {
    const box = this._contentBounds();
    const r = this.canvasRect();
    if (!box || r.width < 10 || r.height < 10) { this.resetView(); return; }
    // An 80px margin eats half of a 360px frame; scale it down on small ones.
    pad = Math.min(pad, Math.min(r.width, r.height) * 0.06);
    const cw = Math.max(1, box.maxX - box.minX);
    const ch = Math.max(1, box.maxY - box.minY);
    const fit = Math.min((r.width - pad * 2) / cw, (r.height - pad * 2) / ch);
    this._minScale = Math.max(0.01, Math.min(0.1, fit));
    this._scale = this._clampScale(Math.min(1, fit));
    const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
    this._panX = r.width / 2 - cx * this._scale;
    this._panY = r.height / 2 - cy * this._scale;
    this._updateTransform();
  }

  svgPoint(cx, cy) {
    const r = this.canvasRect();
    return {
      x: (cx - r.left - this._panX) / this._scale,
      y: (cy - r.top - this._panY) / this._scale,
    };
  }

  getConnPathEl(connId) {
    return this._connEls.get(connId)?.querySelector('.conn-path') || null;
  }

  // The drawn path of a connection as a polyline (world coords), or null.
  connPolyline(connId) {
    const d = this.diagram, c = d.connections.get(connId);
    const src = c && d.nodes.get(c.sourceId), tgt = c && d.nodes.get(c.targetId);
    return src && tgt && !this._putAway(c) ? this._geometry(c, src, tgt).pts : null;
  }

  // ── Folded groups ──────────────────────────────────────────────────────────
  // A folded group keeps its frame. The nodes in it and the wires between them are not
  // drawn, and a wire that comes out is drawn from where it crosses the edge.

  isHidden(nodeId) { return this._hid.has(nodeId); }
  isFolded(group) { return this._folds.has(group.id); }
  isUnder(groupId) { return this._under.has(groupId); }
  // The folded group a node or frame is put away in, if any.
  foldOver(id) { return this._hid.get(id) || this._under.get(id) || null; }

  // What moves with a group: the nodes in it, and once folded the frames put away with them.
  carriedBy(g) {
    const inside = x => x !== g && this._under.has(x.id) && x.x >= g.x && x.y >= g.y && x.x + x.w <= g.x + g.w && x.y + x.h <= g.y + g.h;
    return [...this.diagram.groupMembers(g), ...(this.isFolded(g) ? [...this.diagram.groups.values()].filter(inside) : [])];
  }

  // Both ends in the same folded group.
  _putAway(conn) { const g = this._hid.get(conn.sourceId); return !!g && this._hid.get(conn.targetId) === g; }

  // Whether part of a wire is out of sight. Its shape cannot be edited then.
  isCut(conn) { return this._hid.has(conn.sourceId) || this._hid.has(conn.targetId); }

  // Read what is folded. When that changed, everything is drawn afresh, so what comes back
  // keeps its place in the paint order. The model's own order is never touched: runs depend on it.
  _readFolds() {
    const d = this.diagram;
    this._hid = this.unfolded ? new Map() : d.foldedNodes();
    this._folds = new Map();   // group id -> its nodes
    for (const [id, g] of this._hid) (this._folds.get(g.id) || this._folds.set(g.id, []).get(g.id)).push(d.nodes.get(id));
    // An open frame inside a folded one is put away with what it frames.
    this._under = new Map();
    for (const id of this._folds.keys()) for (const x of d.groups.values()) {
      const g = d.groups.get(id);
      if (!this._folds.has(x.id) && x.x >= g.x && x.y >= g.y && x.x + x.w <= g.x + g.w && x.y + x.h <= g.y + g.h) this._under.set(x.id, g);
    }
    const key = [...this._hid].map(([id, g]) => `${id}:${g.id}`).join();
    if (key === (this._foldKey || '')) return;
    this._foldKey = key;
    for (const [id, el] of this._connEls) {
      el.remove(); el._labelG?.remove();
      const c = d.connections.get(id);
      if (!c || this._putAway(c)) this.balls.reroute(id, null);
    }
    for (const el of this._nodeEls.values()) el.remove();
    this._connEls.clear(); this._nodeEls.clear();
    this._lit = new Set();
    this._nodesMoved = true;
  }

  // A wire's route, worked out again only when something that shapes it changed.
  _geometry(conn, src, tgt) {
    const el = this._connEls.get(conn.id), w = conn.waypoints;
    const key = `${src.x},${src.y},${src.type},${tgt.x},${tgt.y},${tgt.type},${conn.pathStyle},${conn.cpDx},${conn.cpDy},${conn.bendPct},${w && w.length ? w.map(p => p.x + ':' + p.y).join() : ''},${src === tgt}`
      + [this._hid.get(src.id), this._hid.get(tgt.id)].map(g => (g ? `|${g.x},${g.y},${g.w},${g.h}` : '|')).join('');
    if (el?._geo?.key === key) return el._geo;
    const out = this._hid.get(src.id), into = this._hid.get(tgt.id);
    // A hidden node that is not inside its frame, which only a file can say, stands in the middle of it.
    const at = (n, g) => (!g || (n.x > g.x && n.x < g.x + g.w && n.y > g.y && n.y < g.y + g.h) ? n : { id: n.id, type: n.type, x: g.x + g.w / 2, y: g.y + g.h / 2 });
    let pts = connPolyline(conn, at(src, out), at(tgt, into));
    if (out) pts = cutAtFrame(pts, out);
    if (into) pts = cutAtFrame(pts.slice().reverse(), into, WIRE_GAP).reverse();
    const geo = { key, d: out || into ? 'M ' + pts.map(p => `${p.x},${p.y}`).join(' L ') : connPathD(conn, src, tgt), pts, len: polyLength(pts) };
    if (el) el._geo = geo;
    return geo;
  }

  // The route resources take along a wire. A trader's partner pays it back, so on
  // a wire leaving a trader they travel against the arrow.
  flowPolyline(connId) {
    const pts = this.connPolyline(connId), c = this.diagram.connections.get(connId);
    return pts && this.diagram.nodes.get(c.sourceId)?.type === NodeType.TRADER ? pts.slice().reverse() : pts;
  }

  // Show one live step: what each wire carried, how much moved through each node,
  // and how far each pool moved. Wires hold a dimmer glow at the same width until
  // the next step replaces them, so a paused run still shows its last step.
  // Always renders: a step that moved nothing can still change a register or a
  // pool driven by a modifier.
  strike(step, transfers, stepMs) {
    const d = this.diagram, blank = step === 0 && !transfers.length;
    if (blank) this._delta.clear();
    this._stepNo++;
    this._flow = blank ? null : new Map();
    this._edited.clear();
    // Units moved, not the engine's fired list: that one includes nodes that
    // moved nothing and leaves out delays, queues and drains that are pushed to.
    const through = new Map();   // nodeId -> [in, out]
    const add = (id, side, n) => { const t = through.get(id) || [0, 0]; t[side] += n; through.set(id, t); };
    for (const { connId, color, amount } of transfers) {
      if (!(amount > 0)) continue;
      const f = this._flow.get(connId) || { amount: 0, color, top: 0 };
      f.amount += amount;
      if (amount > f.top) { f.top = amount; f.color = color; }
      this._flow.set(connId, f);
      const c = d.connections.get(connId);
      if (c) { add(c.sourceId, 1, amount); add(c.targetId, 0, amount); }
    }
    for (const n of d.nodes.values()) {
      if (n.type !== NodeType.POOL) continue;
      // Against where the engine says the pool stood when this step began, so an
      // edit, a rewind or a jump in between is never counted as the step's doing.
      this._delta.set(n.id, n.resources - (this.engine?.stepStart?.get(n.id) ?? n.resources));
    }
    const quiet = reducedMotion() || (typeof document !== 'undefined' && document.hidden);
    const fast = stepMs < FX.STEADY_MS, steady = !quiet && fast;
    this.svg.classList.toggle('steady', steady);
    this._steady = fast;   // with motion reduced too, so captions do not flip every step
    const busy = !!this._flow && this._flow.size > FX.MAX_HITS;
    this._pulse = !quiet && !steady && !blank && !busy;   // read by the pool trail
    this.render();
    this._pulse = false;

    clearTimeout(this._steadyTimer);
    if (fast || (busy && !quiet)) {
      this._setLit(quiet ? new Map() : through);
      this._steadyTimer = setTimeout(() => {
        this._setLit(new Map());
        this.svg.classList.remove('steady');
        this._steady = false;
        this.render();
      }, Math.max(stepMs * 2.5, 250));
      return;
    }
    this._setLit(new Map());
    if (quiet) return;
    for (const id of this._flow ? this._flow.keys() : []) {
      this._replay(this._connEls.has(id) ? part(this._connEls.get(id), '.conn-sig') : null, [{ opacity: 1 }, { opacity: 0.68 }], FX.GLOW);
    }
    for (const [id, t] of through) {
      const s = signalOf(Math.max(t[0], t[1]));
      this._replay(this._hitEl(id), [
        { opacity: 0.25 + 0.75 * s, strokeWidth: `${2.5 + 5 * s}px` },
        { opacity: 0, strokeWidth: '2.5px' },
      ], FX.HIT);
    }
  }

  // Answer a click on an interactive node. It may have nothing to send, so this is
  // fainter than the light of units moving and is there even then.
  tap(id) {
    if (!reducedMotion()) this._replay(this._hitEl(id), [{ opacity: 0.45, strokeWidth: '3px' }, { opacity: 0, strokeWidth: '3px' }], FX.HIT);
  }

  // Fast runs: every node in `through` holds a steady light, the rest go out.
  // Only nodes whose light changed are written.
  _setLit(through) {
    const lit = this._lit || (this._lit = new Set());
    for (const id of lit) if (!through.has(id)) {
      const el = this._hitEl(id);
      if (el) el.style.opacity = '0';
      lit.delete(id);
    }
    for (const [id, t] of through) {
      const el = this._hitEl(id), s = signalOf(Math.max(t[0], t[1]));
      if (!el) continue;
      const o = (0.2 + 0.5 * s).toFixed(2), w = `${(2.5 + 3 * s).toFixed(1)}px`;
      if (el.style.opacity !== o) el.style.opacity = o;
      if (el.style.strokeWidth !== w) el.style.strokeWidth = w;
      lit.add(id);
    }
  }

  // The user changed what these nodes send. The last step's color no longer says
  // anything about them, so their wires go back to their resting look until the
  // next step (see `silent` in _updateConnEl).
  forgetFlowFrom(...nodeIds) {
    if (!this._flow) return;
    for (const c of this.diagram.connections.values()) if (nodeIds.includes(c.sourceId)) { this._flow.delete(c.id); this._edited.add(c.id); }
  }

  // A resource type took a new color: the shown step wears it too.
  recolorFlow(from, to) {
    for (const f of this._flow ? this._flow.values() : []) if (f.color.toLowerCase() === from) f.color = to;
    this.balls.clear();
  }

  // Restart a finite animation in place. The browser drops it when it ends, so
  // nothing here needs a frame loop or a cleanup timer.
  _replay(el, frames, duration) {
    if (!el || !el.animate) return;
    if (el._anim) el._anim.cancel();
    el._anim = el.animate(frames, { duration, easing: 'ease-out' });
  }

  // The light on a node's own outline, a tinted copy of its shape made on first use.
  _hitEl(id) {
    const el = this._nodeEls.get(id), node = this.diagram.nodes.get(id);
    if (!el || !node) return null;
    const shapes = el._ns || (el._ns = [...el.querySelectorAll('.ns')]);
    let hit = part(el, '.n-hit');
    if (!hit) {
      hit = svgEl('g', { class: 'n-hit', fill: 'none', 'pointer-events': 'none' });
      for (const shape of shapes) {
        const c = shape.cloneNode();
        for (const k of ['class', 'fill', 'stroke-width']) c.removeAttribute(k);
        hit.appendChild(c);
      }
      el.insertBefore(hit, el.querySelector('.sel-orbit'));
    }
    // A source or converter can wear its resource's color, so read it each time.
    shapes.forEach((shape, i) => setAttr(hit.children[i], 'stroke', mixHex(shape.getAttribute('stroke'), '#ffffff', 0.3)));
    return hit;
  }

  // Preview history entry i on the canvas (values, levels, wires, playhead), or
  // pass null to return to live values. Used by the timeline scrubber.
  setScrub(snap, i = null) {
    // Leaving a replay that was never entered (every Step and Run press) used
    // to cost a full redraw.
    if (!snap && !this._scrubSnap) return;
    this._scrubSnap = snap || null;
    this._scrubAt = snap ? i : null;
    this.svg.classList.toggle('scrubbing', !!this._scrubSnap);
    this.render();
  }

  // What each wire carried in the shown step: the live one, or the replayed
  // entry's average per step (an entry can span several steps on a long run).
  _flowOf(conn) {
    if (this._scrubAt == null) return this._flow?.get(conn.id) || null;
    const h = this.engine.history, e = h[this._scrubAt], prev = h[this._scrubAt - 1];
    const sum = e?.flows?.conns[conn.id];
    if (!(sum > 0) || !prev) return null;
    // shortcut: history keeps no color per flow, so replay uses the live one.
    const span = Math.max(1, e.step - prev.step);
    return { amount: sum / span, average: span > 1, color: this._flow?.get(conn.id)?.color || this._connEls.get(conn.id)?._lastColor || '#ffb74d' };
  }

  // How far a pool moved in the shown step. Long runs keep every Nth step, and the
  // change across several steps is not a change per step, so those show nothing.
  _deltaOf(id) {
    if (this._scrubAt == null) return this._delta.get(id) || 0;
    const h = this.engine.history, e = h[this._scrubAt], prev = h[this._scrubAt - 1];
    return prev && e.step - prev.step === 1 ? (e.snap[id] ?? 0) - (prev.snap[id] ?? 0) : 0;
  }

  // Forget the shown step: wires go back to rest and pools show no change.
  clearStep() { this._flow = null; this._delta.clear(); this._edited.clear(); this._setLit(new Map()); }

  // Run fn with render() deferred, then render once if anything asked to.
  // Undo, load and friends each reached render() three or four times.
  batch(fn) {
    this._held = (this._held || 0) + 1;
    try { return fn(); } finally {
      if (--this._held === 0 && this._heldRender) { this._heldRender = false; this.render(); }
    }
  }

  // Coalesce to at most one render per animation frame (selection, marquee and
  // other drags fire faster than a large canvas can redraw). A synchronous
  // render() in the meantime satisfies it.
  requestRender() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this.render(); });
  }

  // Redraw only these nodes, the connections touching them, and these extra
  // connections. Used while dragging nodes and to clear the step highlights,
  // where a full render of a 1000-node canvas cost hundreds of milliseconds.
  renderItems(nodeIds, connIds = []) {
    if (this._held) { this._heldRender = true; return; }
    const d = this.diagram;
    const conns = new Set(connIds);
    for (const id of nodeIds) {
      const node = d.nodes.get(id), el = this._nodeEls.get(id);
      if (!node || !el) continue;
      this._updateNodeEl(el, node);
      for (const c of d.outgoing(id)) conns.add(c.id);
      for (const c of d.incoming(id)) conns.add(c.id);
    }
    for (const id of conns) {
      const conn = d.connections.get(id), el = this._connEls.get(id);
      const src = conn && d.nodes.get(conn.sourceId), tgt = conn && d.nodes.get(conn.targetId);
      if (!el || !src || !tgt) continue;
      // A selected connection re-emits its reshape handles; drop the old ones.
      if (this.selectedId === id) for (const h of this.handleLayer.querySelectorAll('.conn-handles')) h.remove();
      if (this.isCut(conn)) { for (const t of this.handleLayer.querySelectorAll('.fold-end')) t.remove(); this._endNames = []; }
      this._updateConnEl(el, conn, src, tgt);
    }
    this._placeLabels(false);
    this.renderMarks();
    if (this.onRender) this.onRender();
  }

  render() {
    if (this._held) { this._heldRender = true; return; }
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
    // Handles are re-emitted every frame by the item renderers below.
    while (this.handleLayer.firstChild) this.handleLayer.removeChild(this.handleLayer.firstChild);
    this._foldBtns = [];
    this._endNames = [];
    this._readFolds();
    this._renderGroups();
    this._renderConns();
    this._renderNodes();
    this._renderCharts();
    this._renderNotes();
    this._placeLabels(this._nodesMoved);
    this._nodesMoved = false;
    this._applyEmphasis();
    this.renderMarks();

    const d = this.diagram;
    const empty = !d.nodes.size && !d.groups.size && !d.notes.size && !d.charts.size;
    this._emptyHint.setAttribute('visibility', empty ? 'visible' : 'hidden');
    if (this.onRender) this.onRender();
  }

  // Spotlight mode (Loops panel): members of `emphasis` render at full
  // strength, everything else fades back. Applied after the sub-renders so it
  // wins over any per-element attributes they set; cleared by setting
  // `emphasis` back to null. A search dims in the same way, and a picture to export not at all.
  _applyEmphasis() {
    const em = this.still ? null : (this.finding ? this.finding() : null) || this.emphasis;
    for (const [id, el] of this._nodeEls)
      el.setAttribute('opacity', !em ? '1' : (em.nodes.has(id) ? '1' : '0.18'));
    for (const [id, el] of this._connEls) {
      const o = !em ? '1' : (em.conns.has(id) ? '1' : '0.12');
      el.setAttribute('opacity', o);
      el._labelG?.setAttribute('opacity', o);
    }
    const dim = !em ? '1' : '0.15';
    this.chartLayer.setAttribute('opacity', dim);
    for (const [id, el] of this._noteEls) el.setAttribute('opacity', em?.boxes?.has(id) ? '1' : dim);
    // A folded group stands for the nodes in it, so it lights up with them.
    for (const [id, el] of this._groupEls) el.setAttribute('opacity', em && (em.boxes?.has(id) || this._folds.get(id)?.some(n => em.nodes.has(n.id))) ? '1' : dim);
  }

  // World-coordinate rectangle currently visible in the viewport.
  _viewportWorld() {
    const r = this.canvasRect();
    return {
      x0: -this._panX / this._scale,
      y0: -this._panY / this._scale,
      x1: (r.width - this._panX) / this._scale,
      y1: (r.height - this._panY) / this._scale,
    };
  }

  // Pan so that the world point (wx, wy) sits at the viewport centre (zoom kept).
  centerOn(wx, wy) {
    const r = this.canvasRect();
    this._panX = r.width / 2 - wx * this._scale;
    this._panY = r.height / 2 - wy * this._scale;
    this._updateTransform();
  }

  // ── Groups ───────────────────────────────────────────────────────────────

  _renderGroups() {
    const d = this.diagram;
    for (const [id, el] of this._groupEls)
      if (!d.groups.has(id)) { el.remove(); this._groupEls.delete(id); }
    for (const group of d.groups.values()) {
      let el = this._groupEls.get(group.id);
      if (!el) { el = this._makeGroupEl(group); this.groupLayer.appendChild(el); this._groupEls.set(group.id, el); }
      const under = this._under.has(group.id);
      el.style.display = under ? 'none' : '';
      if (!under) this._updateGroupEl(el, group);
    }
  }

  // What a folded group says: one node's value, how many nodes it holds, and how many of
  // them are stuck, so a calm value never covers for trouble inside.
  foldReadout(group, el = this._groupEls.get(group.id) || {}) {
    const all = this._folds.get(group.id) || [], n = this.diagram.groupReading(group);
    if (!n) return null;
    const words = new Map(), stops = new Map();
    for (const m of all) {
      // Switched off is a setting at work, not trouble. A trader's note is a stock against a
      // price, which changes every step, so it is put in words before asking whether it held.
      const note = this._stopNote(m), said = note === 'off' ? '' : note && m.type === NodeType.TRADER ? 'no trade' : note;
      const held = this._holds(el, m.id, said);
      if (held) stops.set(m.id, held);
      for (const w of held.split(', ')) if (w) words.set(w, (words.get(w) || 0) + 1);
    }
    return { value: this._valueText(n), name: n.label || n.type, count: `${all.length} node${all.length === 1 ? '' : 's'}`,
      stops, stuck: [...words].map(([w, k]) => `${k} ${w}`).join(', ') };
  }

  // The value a node shows: the live one, or the replayed step's.
  _valueText(node) {
    const snap = this._scrubSnap && node.id in this._scrubSnap ? this._scrubSnap[node.id] : null;
    return String(snap === null ? node.displayCount : Number.isInteger(snap) ? snap : +Number(snap).toFixed(2));
  }

  // Where the readout goes: as large as the frame allows, clear of the notes and charts
  // that stay on it, and as near the middle as that leaves.
  _foldSpot(group, chars) {
    const { x, y, w, h } = group, top = y + 34, cards = [...this._folds.keys()].map(id => this.diagram.groups.get(id)).filter(g => g.w * g.h < w * h);
    const over = [...this.diagram.notes.values(), ...this.diagram.charts.values(), ...cards]
      .filter(o => o.x < x + w && o.x + o.w > x && o.y < y + h && o.y + o.h > y);
    let best = null;
    for (let size = Math.min(64, (h - 40) / 2.4, (w - 24) / (chars * 0.62)); ; size *= 0.75) {
      size = Math.max(11, size);
      const bw = chars * 0.62 * size, bh = 1.1 * size + Math.max(9, size * 0.42) * 1.25 + Math.max(10, size * 0.32) * 1.35, dx = Math.max(0, w - 24 - bw), dy = Math.max(0, y + h - 6 - top - bh);
      for (let i = 0; i <= 4; i++) for (let k = 0; k <= 4; k++) {
        const l = x + 12 + dx * i / 4, t = top + dy * k / 4;
        const cover = over.reduce((s, o) => s + Math.max(0, Math.min(l + bw, o.x + o.w) - Math.max(l, o.x)) * Math.max(0, Math.min(t + bh, o.y + o.h) - Math.max(t, o.y)), 0) / (bw * bh);
        const c = cover * 100 + Math.abs(i - 2) + Math.abs(k - 2);
        if (!best || c < best.c) best = { c, cover, x: l + bw / 2, y: t, size, bw, bh };
      }
      if (best.cover < 0.02 || size === 11) return best;
      if (size > 11) best = null;
    }
  }

  // Fold and Open sit on the frame's corner at a fixed size on screen. Shown on a folded
  // group, and on an open one only while it is selected.
  _addFoldButton(group, on) {
    const g = svgEl('g', { class: 'fold-btn', 'data-fold': group.id, cursor: 'pointer' }), t = svgEl('title');
    t.textContent = on ? 'Open' : 'Fold';
    g.append(t, svgEl('rect', { x: '-14', y: '-14', width: '28', height: '28', rx: '7', fill: INK.body, stroke: mixHex(group.color || '#4a9eff', INK.body, 0.2), 'stroke-width': '1.5' }),
      svgEl('path', { d: on ? 'M-6,0 H6 M0,-6 V6' : 'M-6,0 H6', stroke: '#e8eaf0', 'stroke-width': '2', 'stroke-linecap': 'round', fill: 'none' }));
    this.handleLayer.appendChild(g);
    const b = { id: group.id, el: g, x: group.x + group.w, y: group.y, w: group.w, h: group.h, keep: on && document.body.classList.contains('embed') };
    this._foldBtns.push(b);
    this._placeFoldButton(b);
  }
  // On a frame that is small on screen it would cover what is there: the settings, the menu
  // and a double-click still do it. An embed has none of those on a phone, so it stays there.
  _placeFoldButton(b) {
    b.off = !b.keep && Math.min(b.w, b.h) * this._scale < 80;
    b.el.style.display = b.off ? 'none' : '';
    b.el.setAttribute('transform', `translate(${b.x},${b.y}) scale(${1 / this._scale}) translate(-26,26)`);
  }

  // The group whose Fold or Open button is at a point of the canvas, or null.
  foldButtonAt(x, y) {
    const k = 1 / this._scale;
    return (this._foldBtns || []).find(b => !b.off && Math.abs(x - (b.x - 26 * k)) <= 18 * k && Math.abs(y - (b.y + 26 * k)) <= 18 * k)?.id || null;
  }

  _makeGroupEl(group) {
    const g = svgEl('g', { 'data-id': group.id, cursor: 'pointer' });
    g.appendChild(svgEl('rect', { class: 'grp-bg', rx: '14' }));
    g.appendChild(svgEl('text', { class: 'grp-label', 'font-size': '12.5', 'font-family': 'var(--font)', 'font-weight': '600', 'pointer-events': 'none' }));
    return g;
  }

  _updateGroupEl(el, group) {
    const isSel = this.selectedId === group.id;
    el.setAttribute('class', `group-container${isSel ? ' selected' : ''}`);
    const color = group.color || '#4a9eff';
    const rect = el.querySelector('.grp-bg');
    rect.setAttribute('x', group.x);
    rect.setAttribute('y', group.y);
    rect.setAttribute('width', group.w);
    rect.setAttribute('height', group.h);
    rect.setAttribute('fill', this._hexToRgba(color, canvasIsLight ? 0.09 : 0.045));
    rect.setAttribute('stroke', this._hexToRgba(color, isSel ? 1 : canvasIsLight ? 0.5 : 0.2));
    rect.setAttribute('stroke-width', isSel ? '2' : '1');
    if (isSel) rect.setAttribute('filter', 'url(#glow)');
    else rect.removeAttribute('filter');
    const lbl = el.querySelector('.grp-label');
    lbl.setAttribute('x', String(group.x + 16));
    lbl.setAttribute('y', String(group.y + 24));
    lbl.textContent = group.label || '';
    lbl.setAttribute('fill', mixHex(color, canvasIsLight ? '#14161b' : '#d5d8e0', 0.4));
    const on = this.isFolded(group), reading = on ? this.foldReadout(group, el) : null;
    const said = group.w >= 60 && group.h >= 78 ? reading : null;
    // The inspector names the very same held warnings, including on fast runs.
    el._foldStops = reading?.stops;
    let card = el.querySelector('.grp-card');
    if (!said) card?.remove();
    else {
      if (!card) {
        card = svgEl('g', { class: 'grp-card', 'pointer-events': 'none', 'text-anchor': 'middle' });
        for (const c of ['grp-value', 'grp-name', 'grp-count', 'grp-stuck']) card.appendChild(svgEl('text', { class: c, 'font-family': c === 'grp-name' ? 'var(--font)' : MONO }));
        el.appendChild(card);
      }
      rect.setAttribute('fill', this._hexToRgba(color, canvasIsLight ? 0.16 : 0.1));
      rect.setAttribute('stroke', this._hexToRgba(color, isSel ? 1 : 0.6));
      // Sized for five digits, so a counting number does not make the text jump about.
      const at = el._spot = this._foldSpot(group, Math.max(said.value.length, 5, shortName(said.name).length * 0.42, (said.count.length + said.stuck.length + 2) * 0.32));
      const line = (q, text, dy, size, fill) => {
        const t = card.querySelector(q);
        setText(t, text); setAttr(t, 'x', at.x.toFixed(1)); setAttr(t, 'y', (at.y + at.size * dy).toFixed(1)); setAttr(t, 'font-size', (at.size * size).toFixed(1)); setAttr(t, 'fill', fill);
      };
      const strong = canvasIsLight ? '#14161b' : '#f2f4f8', soft = canvasIsLight ? '#4a5060' : '#a9afbd';
      line('.grp-value', said.value, 0.85, 1, strong);
      const mid = Math.max(9, at.size * 0.42) / at.size;
      line('.grp-name', shortName(said.name), 0.85 + mid * 1.25, mid, soft);
      // Small enough to be hard to read is no use for the one line that says something is wrong.
      const small = Math.max(10, at.size * 0.32) / at.size, low = 0.85 + mid * 1.25 + small * 1.35;
      const fits = (said.count.length + said.stuck.length + 2) * at.size * small * 0.6 <= group.w - 16;
      const both = at.size * small * 0.6, wide = (said.count.length + (said.stuck ? said.stuck.length + 2 : 0)) * both;
      line('.grp-count', said.stuck && !fits ? '' : said.count, low, small, soft);
      line('.grp-stuck', said.stuck, low, small, canvasIsLight ? '#a85b00' : '#ffb74d');
      if (said.stuck && fits) {
        setAttr(card.querySelector('.grp-count'), 'x', (at.x - wide / 2 + said.count.length * both / 2).toFixed(1));
        setAttr(card.querySelector('.grp-stuck'), 'x', (at.x + wide / 2 - said.stuck.length * both / 2).toFixed(1));
      }
    }
    if (!on) this._updateResizeHandles(el, group, isSel);
    if (!this.unfolded && (on || (isSel && this.diagram.groupMembers(group).length))) this._addFoldButton(group, on);
  }

  // ── Notes ─────────────────────────────────────────────────────────────────

  _renderNotes() {
    const d = this.diagram;
    for (const [id, el] of this._noteEls)
      if (!d.notes.has(id)) { el.remove(); this._noteEls.delete(id); }
    for (const note of d.notes.values()) {
      let el = this._noteEls.get(note.id);
      if (!el) { el = this._makeNoteEl(note); this.noteLayer.appendChild(el); this._noteEls.set(note.id, el); }
      this._updateNoteEl(el, note);
    }
  }

  _makeNoteEl(note) {
    const g = svgEl('g', { 'data-id': note.id, cursor: 'pointer' });
    g.appendChild(svgEl('rect', { class: 'note-bg', rx: '8', 'stroke-width': '1' }));
    g.appendChild(svgEl('rect', { class: 'note-edge', width: '2.5', rx: '1.25', 'pointer-events': 'none' }));
    // Clip the text to the note. Wrapping alone cannot guarantee a fit: it
    // counts characters against a width, so wide glyphs and CJK overrun a line
    // the wrapper believes fits. Unclipped, that text painted outside the note
    // in near-black on the dark canvas, and noteLayer sits above nodeLayer so it
    // covered whatever was to the right. Belt and braces with the hard break in
    // _wrapNoteText.
    // Named per canvas: the same note can stand elsewhere on another one (run replay).
    const clipId = `noteclip-${this._uid ||= ++Renderer._count}-${note.id}`, clip = svgEl('clipPath', { id: clipId });
    clip.appendChild(svgEl('rect', { class: 'note-clip-rect' }));
    g.appendChild(clip);
    g.appendChild(svgEl('text', {
      class: 'note-text', 'font-size': '11', 'font-family': 'var(--font)',
      'pointer-events': 'none', 'clip-path': `url(#${clipId})`,
    }));
    return g;
  }

  _updateNoteEl(el, note) {
    const isSel = this.selectedId === note.id;
    el.setAttribute('class', `sticky-note${isSel ? ' selected' : ''}`);
    const color = note.color || '#f6e05e';
    const rect = el.querySelector('.note-bg');
    rect.setAttribute('x', note.x);
    rect.setAttribute('y', note.y);
    rect.setAttribute('width', note.w);
    rect.setAttribute('height', note.h);
    rect.setAttribute('fill', canvasIsLight ? mixHex('#ffffff', color, 0.55) : mixHex('#14161b', color, 0.09));
    rect.setAttribute('stroke', 'none');
    const edge = el.querySelector('.note-edge');
    for (const [k, v] of [['x', note.x + 10], ['y', note.y + 12], ['height', Math.max(0, note.h - 24)], ['fill', color]]) edge.setAttribute(k, v);
    if (isSel) rect.setAttribute('filter', 'url(#glow)');
    else rect.removeAttribute('filter');

    const textEl = el.querySelector('.note-text');
    while (textEl.firstChild) textEl.removeChild(textEl.firstChild);
    const maxChars = Math.max(8, Math.floor((note.w - 34) / 5.7));
    const maxLines = Math.max(1, Math.floor((note.h - 14) / 15.5));
    const lines = this._wrapNoteText(note.text || '', maxChars);
    lines.slice(0, maxLines).forEach((line, i) => {
      if (!line) return;
      const ts = document.createElementNS(SVG_NS, 'tspan');
      ts.setAttribute('x', String(note.x + 22));
      ts.setAttribute('y', String(note.y + 21 + i * 15.5));
      ts.textContent = line;
      textEl.appendChild(ts);
    });
    textEl.setAttribute('fill', canvasIsLight ? '#2a2e38' : '#c3c8d4');
    const clipRect = el.querySelector('.note-clip-rect');
    if (clipRect) {
      clipRect.setAttribute('x', String(note.x));
      clipRect.setAttribute('y', String(note.y));
      clipRect.setAttribute('width', String(Math.max(0, note.w)));
      clipRect.setAttribute('height', String(Math.max(0, note.h)));
    }
    this._updateResizeHandles(el, note, isSel);
  }

  _wrapNoteText(text, maxChars) {
    if (!text) return [];
    const result = [];
    for (const para of text.split('\n')) {
      if (!para) { result.push(''); continue; }
      const words = para.split(' ');
      let line = '';
      for (const word of words) {
        if (!word) continue;
        // A word longer than the line can never fit by moving it down, so break
        // it. Without this a pasted URL was one 57-character "word" emitted as a
        // single line that ran far past the note's edge.
        if (word.length > maxChars) {
          if (line) { result.push(line); line = ''; }
          for (let i = 0; i < word.length; i += maxChars) result.push(word.slice(i, i + maxChars));
          line = result.pop();
          continue;
        }
        if (line && line.length + 1 + word.length > maxChars) {
          result.push(line); line = word;
        } else {
          line = line ? line + ' ' + word : word;
        }
      }
      result.push(line);
    }
    return result;
  }

  _hexToRgba(hex, alpha) {
    try {
      const n = parseInt((hex || '#4a9eff').replace('#', ''), 16);
      const r = (n >> 16) & 0xff, g = (n >> 8) & 0xff, b = n & 0xff;
      return `rgba(${r},${g},${b},${alpha})`;
    } catch { return `rgba(74,158,255,${alpha})`; }
  }

  // Show a preview rect in the temp layer while dragging to create a group.
  setGroupPreview(x0, y0, x1, y1) {
    const x = Math.min(x0, x1), y = Math.min(y0, y1);
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    this.tempLayer.innerHTML = '';
    if (w > 5 && h > 5) {
      this.tempLayer.appendChild(svgEl('rect', {
        x, y, width: w, height: h, rx: '8',
        fill: accentTint(6), stroke: SEL,
        'stroke-width': '1.5', 'stroke-dasharray': '6,4', 'pointer-events': 'none',
      }));
    }
  }

  // ── On-canvas charts ───────────────────────────────────────────────────────

  _renderCharts() {
    const d = this.diagram;
    for (const [id, el] of this._chartEls)
      if (!d.charts.has(id)) { el.remove(); this._chartEls.delete(id); }
    for (const chart of d.charts.values()) {
      let el = this._chartEls.get(chart.id);
      if (!el) { el = this._makeChartEl(chart); this.chartLayer.appendChild(el); this._chartEls.set(chart.id, el); }
      this._updateChartEl(el, chart);
    }
  }

  _makeChartEl(chart) {
    const g = svgEl('g', { 'data-id': chart.id, cursor: 'pointer' });
    g.appendChild(svgEl('rect', { class: 'chart-bg', rx: '10', 'stroke-width': '1' }));
    g.appendChild(svgEl('text', { class: 'chart-title', 'font-size': '12', 'font-family': 'var(--font)', 'font-weight': '600', 'pointer-events': 'none' }));
    g.appendChild(svgEl('g', { class: 'chart-plot', 'pointer-events': 'none' }));
    // Hover overlay (crosshair + value readout), painted above the plot. The
    // background rect is the only pointer target, so mousemove bubbles to here.
    g.appendChild(svgEl('g', { class: 'chart-hover', 'pointer-events': 'none' }));

    const cid = chart.id;
    g.addEventListener('mousemove', (e) => {
      const ctx = g._chartCtx;
      if (!ctx || ctx.n < 2) return;
      const p = this.svgPoint(e.clientX, e.clientY);
      this._chartHover = { id: cid, idx: this._chartIndexAtPoint(ctx, p) };
      this._redrawChartHovers();
      if (this.onChartHover) this.onChartHover(ctx.hist[this._chartHover.idx]?.step ?? null);
    });
    g.addEventListener('mouseleave', () => {
      if (this._chartHover && this._chartHover.id === cid) this._chartHover = null;
      this._redrawChartHovers();
      if (this.onChartHover) this.onChartHover(null);
    });
    return g;
  }

  _updateChartEl(el, chart) {
    // Shared per-node color (charts.js) so on-canvas charts match the timeline;
    // fall back to a local palette if charts.js isn't loaded (tests, embeds).
    const fallback = ['#4a9eff', '#4caf50', '#ef5350', '#ffa726', '#ba68c8', '#26c6da', '#ffeb3b', '#7c83ff', '#ff7043', '#9ccc65'];
    const colorOf = (id, idx) => (typeof chartSeriesColor === 'function')
      ? chartSeriesColor(this.diagram, id)
      : fallback[idx % fallback.length];
    const isSel = this.selectedId === chart.id;
    el.setAttribute('class', `chart-elem${isSel ? ' selected' : ''}`);

    const bg = el.querySelector('.chart-bg');
    bg.setAttribute('x', chart.x);
    bg.setAttribute('y', chart.y);
    bg.setAttribute('width', chart.w);
    bg.setAttribute('height', chart.h);
    bg.setAttribute('fill', '#111318');
    bg.setAttribute('stroke', isSel ? SEL : '#22252e');

    const title = el.querySelector('.chart-title');
    title.setAttribute('x', String(chart.x + 14));
    title.setAttribute('y', String(chart.y + 21));
    const fits = Math.max(4, Math.floor((chart.w - 28) / 6.3)), name = chart.label || 'Chart';
    title.textContent = name.length > fits ? name.slice(0, fits - 1).trimEnd() + '…' : name;
    title.setAttribute('fill', '#c3c8d4');

    this._updateResizeHandles(el, chart, isSel);

    const plot = el.querySelector('.chart-plot');
    const clearPlot = () => { while (plot.firstChild) plot.removeChild(plot.firstChild); };

    const clearHover = () => {
      el._chartCtx = null;
      const hov = el.querySelector('.chart-hover');
      if (hov) while (hov.firstChild) hov.removeChild(hov.firstChild);
    };

    const hint = (msg) => {
      clearPlot();
      const t = svgEl('text', {
        x: String(chart.x + chart.w / 2), y: String(chart.y + chart.h / 2 + 6),
        'text-anchor': 'middle', 'font-size': '11', 'font-family': 'var(--font)', fill: '#818797',
      });
      t.textContent = msg;
      plot.appendChild(t);
    };

    const ids = (chart.nodeIds || []).filter(id => this.diagram.nodes.has(id));
    if (!ids.length) { clearHover(); el._plotSig = null; hint('Pick nodes in the panel →'); return; }

    const hist = (this.engine && this.engine.history) ? this.engine.history : [];
    if (hist.length < 2) { clearHover(); el._plotSig = null; hint('Run the simulation to plot'); return; }

    // ponytail: the plot DOM is rebuilt from scratch below — skip it when nothing
    // that affects the drawing changed. Signature folds in everything _drawPlot reads:
    // series set, history length, last value per series (catches scrub edits), type,
    // and box size. Cheaper than rebuilding a growing path on every settled tick.
    const last = hist[hist.length - 1].snap;
    const sig = `${ids.join(',')}|${hist.length}|${chart.chartType || 'line'}|`
      + `${chart.x},${chart.y},${chart.w},${chart.h}|`
      + ids.map(id => last[id] ?? 0).join(',');
    if (el._plotSig === sig) { this._drawChartHover(el); return; }
    el._plotSig = sig;
    clearPlot();

    // Plot geometry (relative to the chart box).
    // The right gutter names each line where it ends, so nothing is printed on
    // the plot and no separate legend is needed.
    const nameOf = id => { const q = this.diagram.nodes.get(id); return (q && (q.label || q.type)) || ''; };
    const type = chart.chartType || 'line';
    const gutter = chart.w >= 250 && type !== 'phase';
    const maxName = Math.min(12, Math.max(...ids.map(id => nameOf(id).length)));
    const padL = 36, padT = 38, padB = 22, padR = type === 'phase' ? 16 : gutter ? 44 + maxName * 5.9 : 40;
    const x0 = chart.x + padL, y0 = chart.y + padT;
    const plotW = Math.max(10, chart.w - padL - padR);
    const plotH = Math.max(10, chart.h - padT - padB);
    const TICK = { 'font-size': '9.5', 'font-family': MONO, fill: '#7d8394', 'dominant-baseline': 'central' };
    const put = (x, y, text, extra = {}) => {
      const t = svgEl('text', { x: x.toFixed(1), y: y.toFixed(1), ...TICK, ...extra });
      t.textContent = text; plot.appendChild(t); return t;
    };

    // Phase portrait: state space instead of time. The first tracked node is
    // the x axis, the second the y axis; the run traces a trajectory whose
    // older segments fade, with a hollow dot at the start and a solid one at
    // the live end. Orbits (predator-prey), spirals toward an equilibrium and
    // runaway curves become visible shapes.
    if (type === 'phase') {
      if (ids.length < 2) { clearHover(); el._plotSig = null; hint('Phase needs two tracked nodes'); return; }
      const xId = ids[0], yId = ids[1];
      const xs = hist.map(h => h.snap[xId] ?? 0);
      const ys = hist.map(h => h.snap[yId] ?? 0);
      let xMin = Math.min(...xs), xMax = Math.max(...xs);
      let yMin = Math.min(...ys), yMax = Math.max(...ys);
      const fmtv = v => String(+Number(v).toFixed(Math.abs(v) < 10 ? 1 : 0));
      const rawX = [xMin, xMax], rawY = [yMin, yMax];
      if (xMax - xMin < 1e-9) { xMin -= 1; xMax += 1; } else { const p = (xMax - xMin) * 0.06; xMin -= p; xMax += p; }
      if (yMax - yMin < 1e-9) { yMin -= 1; yMax += 1; } else { const p = (yMax - yMin) * 0.06; yMin -= p; yMax += p; }
      const pxAt = v => x0 + ((v - xMin) / (xMax - xMin)) * plotW;
      const pyAt = v => y0 + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
      const pts = xs.map((v, i) => [pxAt(v), pyAt(ys[i])]);
      const xColor = colorOf(xId, 0), yColor = colorOf(yId, 1);
      const baseY = y0 + plotH;

      plot.appendChild(svgEl('path', {
        d: `M ${x0},${y0} L ${x0},${baseY} L ${x0 + plotW},${baseY}`,
        fill: 'none', stroke: '#2a2e38', 'stroke-width': '1',
      }));
      // Axis extents (raw data range) and axis-node labels in series colors.
      put(x0 - 6, y0 + 4, fmtv(rawY[1]), { 'text-anchor': 'end' });
      put(x0 - 6, baseY - 3, fmtv(rawY[0]), { 'text-anchor': 'end' });
      put(x0, baseY + 11, fmtv(rawX[0]));
      put(x0 + plotW, baseY + 11, fmtv(rawX[1]), { 'text-anchor': 'end' });
      put(x0 + plotW / 2, baseY + 11, nameOf(xId), { 'text-anchor': 'middle', fill: xColor, 'font-family': 'var(--font)', 'font-size': '10.5' });
      put(x0 + 6, y0 + 3, nameOf(yId), { fill: yColor, 'font-family': 'var(--font)', 'font-size': '10.5' });

      // Trajectory in ~12 chunks with rising opacity, so time direction reads
      // at a glance without per-segment elements.
      const chunks = Math.min(12, Math.max(1, pts.length - 1));
      const per = Math.ceil((pts.length - 1) / chunks);
      for (let c = 0; c < chunks; c++) {
        const from = c * per, to = Math.min(pts.length - 1, (c + 1) * per);
        if (to <= from) break;
        const seg = pts.slice(from, to + 1).map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
        plot.appendChild(svgEl('polyline', {
          points: seg, fill: 'none', stroke: yColor, 'stroke-width': '1.75', 'stroke-linejoin': 'round',
          opacity: String((0.18 + 0.72 * ((c + 1) / chunks)).toFixed(2)),
        }));
      }
      const [sx, sy] = pts[0], [ex, ey] = pts[pts.length - 1];
      plot.appendChild(svgEl('circle', { cx: sx.toFixed(1), cy: sy.toFixed(1), r: '3', fill: 'none', stroke: yColor, 'stroke-width': '1.2', opacity: '0.7' }));
      plot.appendChild(svgEl('circle', { cx: ex.toFixed(1), cy: ey.toFixed(1), r: '3', fill: yColor }));

      el._chartCtx = { isPhase: true, x0, y0, plotW, plotH, n: hist.length, ids: [xId, yId], colors: [xColor, yColor], hist, chart, type, pts };
      this._drawChartHover(el);
      return;
    }

    let max = 1, min = 0;
    for (const h of hist) for (const id of ids) { const v = h.snap[id] ?? 0; if (v > max) max = v; if (v < min) min = v; }
    // Round gridlines: the plot runs to the last one, so a line never leaves it.
    const raw = (max - min) / 3, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const stepV = [1, 2, 2.5, 5, 10].map(m => m * mag).find(v => v >= raw * 0.999) || raw;
    const lo = Math.floor(min / stepV + 1e-9) * stepV, hi = Math.ceil(max / stepV - 1e-9) * stepV;

    const n = hist.length;
    const xAt = i => x0 + (n <= 1 ? 0 : (i / (n - 1)) * plotW);
    const yAt = v => y0 + plotH - ((v - lo) / (hi - lo)) * plotH;
    const short = v => Math.abs(v) >= 1e6 ? +(v / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e4 ? +(v / 1e3).toFixed(1) + 'k' : String(+v.toFixed(Math.abs(v) < 10 ? 2 : 0));
    const every = plotH < 60 ? 2 : 1;
    for (let v = lo, k = 0; v <= hi + stepV * 1e-6; v += stepV, k++) {
      const y = yAt(v), zero = Math.abs(v) < stepV * 1e-6;
      plot.appendChild(svgEl('line', { x1: x0, x2: x0 + plotW, y1: y.toFixed(1), y2: y.toFixed(1), stroke: zero ? '#343945' : '#1e2129', 'stroke-width': '1' }));
      if (k % every === 0) put(x0 - 7, y, short(zero ? 0 : v), { 'text-anchor': 'end' });
    }
    put(x0, y0 + plotH + 12, String(hist[0].step));
    put(x0 + plotW, y0 + plotH + 12, `step ${hist[n - 1].step}`, { 'text-anchor': 'end' });

    // One series per tracked node, drawn in the chart's visualization style,
    // plus a live end-value label.
    const baseY = yAt(0), ends = [];
    ids.forEach((id, idx) => {
      const color = colorOf(id, idx);
      const vals = hist.map(snap => snap.snap[id] ?? 0);

      if (type === 'bars') {
        // Grouped bars: each step's slot is shared between the series.
        const slot = plotW / n;
        const bw = Math.max(1, (slot * 0.8) / ids.length);
        vals.forEach((v, i) => {
          const h = Math.abs(yAt(v) - baseY);
          if (h <= 0) return;
          plot.appendChild(svgEl('rect', {
            x: (x0 + i * slot + slot * 0.1 + idx * bw).toFixed(1),
            y: (v > 0 ? baseY - h : baseY).toFixed(1),
            width: bw.toFixed(1), height: h.toFixed(1),
            fill: color, opacity: '0.85',
          }));
        });
      } else if (type === 'step') {
        // Staircase: hold each value until the next step — honest for counts.
        let dPath = `M ${xAt(0).toFixed(1)},${yAt(vals[0]).toFixed(1)}`;
        for (let i = 1; i < n; i++)
          dPath += ` H ${xAt(i).toFixed(1)} V ${yAt(vals[i]).toFixed(1)}`;
        plot.appendChild(svgEl('path', { d: dPath, fill: 'none', stroke: color, 'stroke-width': '1.75', 'stroke-linejoin': 'round' }));
      } else {
        // line + area share the polyline; area adds a translucent fill below.
        const pts = vals.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
        if (type === 'area' || ids.length <= 2) {
          const poly = `${xAt(0).toFixed(1)},${baseY.toFixed(1)} ${pts} ${xAt(n - 1).toFixed(1)},${baseY.toFixed(1)}`;
          plot.appendChild(svgEl('polygon', { points: poly, fill: color, opacity: type === 'area' ? '0.2' : '0.07', stroke: 'none' }));
        }
        plot.appendChild(svgEl('polyline', { points: pts, fill: 'none', stroke: color, 'stroke-width': '1.75', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      }

      const last = vals[vals.length - 1];
      if (type !== 'bars') plot.appendChild(svgEl('circle', { cx: (x0 + plotW).toFixed(1), cy: yAt(last).toFixed(1), r: '2.75', fill: color }));
      ends.push({ y: yAt(last), color, last, id });
    });
    // End labels keep their order and never overlap. When there are more than
    // fit, the ones that would leave the plot are dropped.
    ends.sort((a, b) => a.y - b.y);
    const room = Math.floor((plotH + 12) / 12), shown = ends.slice(0, Math.max(1, room));
    shown.forEach((e, k) => { e.ty = Math.max(e.y, k ? shown[k - 1].ty + 12 : y0); });
    for (let k = shown.length - 1, cap = y0 + plotH; k >= 0; k--, cap -= 12) shown[k].ty = Math.min(shown[k].ty, cap);
    for (const e of shown) {
      const t = put(x0 + plotW + 8, e.ty, '', { fill: e.color });
      const num = svgEl('tspan', { 'font-weight': '600', 'font-size': '10.5' }); num.textContent = short(e.last);
      t.appendChild(num);
      if (gutter) {
        const nm = nameOf(e.id), ts = svgEl('tspan', { dx: '5', 'font-family': 'var(--font)', 'font-size': '10.5', fill: '#aab0bf' });
        ts.textContent = nm.length > 12 ? nm.slice(0, 11) + '…' : nm;
        t.appendChild(ts);
      }
    }

    // Stash the plot geometry so the hover handler can map cursor → step and
    // read values without recomputing, then refresh the overlay in case this
    // chart is the one currently hovered.
    el._chartCtx = { x0, y0, plotW, plotH, max, yAt, n: hist.length, ids, colors: ids.map(colorOf), hist, chart, type };
    this._drawChartHover(el);
  }

  // Map between a hovered step index and its x position. Bars lay each step in
  // its own slot (centre at the slot middle); line/area/step space points
  // edge-to-edge across the plot. Both hover hit-testing and the crosshair use
  // these so the readout lands on what you're pointing at.
  _chartIndexAtX(ctx, worldX) {
    let i;
    if (ctx.type === 'bars') i = Math.floor((worldX - ctx.x0) / (ctx.plotW / ctx.n));
    else i = Math.round(((worldX - ctx.x0) / ctx.plotW) * (ctx.n - 1));
    return Math.max(0, Math.min(ctx.n - 1, i));
  }

  // Time-based charts hit-test on x alone; a phase portrait's trajectory
  // wanders in 2D, so it snaps to the nearest recorded point instead.
  _chartIndexAtPoint(ctx, p) {
    if (!ctx.isPhase) return this._chartIndexAtX(ctx, p.x);
    let best = 0, bd = Infinity;
    for (let i = 0; i < ctx.pts.length; i++) {
      const dx = ctx.pts[i][0] - p.x, dy = ctx.pts[i][1] - p.y;
      const dd = dx * dx + dy * dy;
      if (dd < bd) { bd = dd; best = i; }
    }
    return best;
  }

  _chartXAtIndex(ctx, i) {
    if (ctx.type === 'bars') return ctx.x0 + (i + 0.5) * (ctx.plotW / ctx.n);
    return ctx.x0 + (ctx.n <= 1 ? 0 : (i / (ctx.n - 1)) * ctx.plotW);
  }

  // The replayed step on this chart, drawn like the timeline's playhead. `ghost`
  // is the fainter mirror of a hover on another chart.
  _drawPlayhead(hov, ctx, i, ghost = false) {
    i = Math.max(0, Math.min(ctx.n - 1, i));
    const color = ghost ? 'rgba(255,255,255,0.28)' : SEL;
    if (ctx.isPhase) {
      const [x, y] = ctx.pts[i];
      hov.appendChild(svgEl('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: '4.5', fill: 'none', stroke: color, 'stroke-width': '1.5' }));
      return;
    }
    const x = this._chartXAtIndex(ctx, i);
    hov.appendChild(svgEl('line', { x1: x.toFixed(1), y1: ctx.y0, x2: x.toFixed(1), y2: ctx.y0 + ctx.plotH, stroke: color, 'stroke-width': ghost ? '1' : '1.5' }));
    if (!ghost) hov.appendChild(svgEl('path', { d: `M${x - 4},${ctx.y0} h8 l-4,5 z`, fill: color }));
  }

  _redrawChartHovers() { for (const el of this._chartEls.values()) this._drawChartHover(el); }

  // Crosshair + per-series value readout for the on-canvas chart at the hovered
  // step. Reads el._chartCtx (set by _updateChartEl) and this._chartHover.
  _drawChartHover(el) {
    const hov = el.querySelector('.chart-hover');
    if (!hov) return;
    while (hov.firstChild) hov.removeChild(hov.firstChild);

    const ctx = el._chartCtx, hover = this._chartHover;
    if (!ctx || ctx.n < 2) return;
    if (this._scrubAt != null) this._drawPlayhead(hov, ctx, this._scrubAt);
    if (!hover) return;
    // Hovering any chart marks the same step on all of them.
    if (hover.id !== el.getAttribute('data-id')) { this._drawPlayhead(hov, ctx, hover.idx, true); return; }

    const i = Math.max(0, Math.min(ctx.n - 1, hover.idx));
    const snap = ctx.hist[i];
    if (!snap) return;
    const rows = [{ t: `Step ${snap.step}`, color: '#9aa3b2' }];
    let cx;

    if (ctx.isPhase) {
      // Phase portrait: ring the snapped trajectory point; the readout shows
      // the (x, y) pair that point represents.
      const [px2, py2] = ctx.pts[i];
      cx = px2;
      hov.appendChild(svgEl('circle', {
        cx: px2.toFixed(1), cy: py2.toFixed(1), r: '4.5',
        fill: 'none', stroke: 'rgba(255,255,255,0.7)', 'stroke-width': '1',
      }));
      hov.appendChild(svgEl('circle', { cx: px2.toFixed(1), cy: py2.toFixed(1), r: '2', fill: ctx.colors[1] }));
      const fmtP = v => String(+Number(v).toFixed(Math.abs(v) < 10 ? 1 : 0));
      ctx.ids.forEach((id, k) => {
        const node = this.diagram.nodes.get(id);
        rows.push({ t: `${node ? (node.label || node.type) : id}: ${fmtP(snap.snap[id] ?? 0)}`, color: ctx.colors[k] });
      });
    } else {
      cx = this._chartXAtIndex(ctx, i);
      const yAt = ctx.yAt;
      const fmt = v => String(+Number(v).toFixed(ctx.max < 10 ? 1 : 0));

      // Crosshair at the hovered step.
      hov.appendChild(svgEl('line', {
        x1: cx.toFixed(1), y1: ctx.y0, x2: cx.toFixed(1), y2: ctx.y0 + ctx.plotH,
        stroke: 'rgba(255,255,255,0.28)', 'stroke-width': '1', 'stroke-dasharray': '3,3',
      }));

      // A dot on each series and the readout rows.
      ctx.ids.forEach((id, k) => {
        const v = snap.snap[id] ?? 0;
        const color = ctx.colors[k];
        hov.appendChild(svgEl('circle', { cx: cx.toFixed(1), cy: yAt(v).toFixed(1), r: '2.5', fill: color }));
        const node = this.diagram.nodes.get(id);
        rows.push({ t: `${node ? (node.label || node.type) : id}: ${fmt(v)}`, color });
      });
    }

    // Tooltip box, flipped to the left edge if it would overflow the chart.
    const lh = 15, padX = 9, padY = 6, charW = 6.1;
    const tw = Math.max(...rows.map(r => r.t.length)) * charW + padX * 2;
    const th = rows.length * lh + padY * 2;
    let tx = cx + 8;
    if (tx + tw > ctx.chart.x + ctx.chart.w - 2) tx = cx - tw - 8;
    if (tx < ctx.chart.x + 2) tx = ctx.chart.x + 2;
    const ty = ctx.y0;

    hov.appendChild(svgEl('rect', {
      x: tx.toFixed(1), y: ty.toFixed(1), width: tw.toFixed(1), height: th.toFixed(1), rx: '6',
      fill: 'rgba(29,32,39,0.97)', stroke: '#2a2e38', 'stroke-width': '1',
    }));
    rows.forEach((r, k) => {
      const t = svgEl('text', {
        x: (tx + padX).toFixed(1), y: (ty + padY + lh * k + 11).toFixed(1),
        'font-size': '10', 'font-family': MONO, fill: r.color,
      });
      t.textContent = r.t;
      hov.appendChild(t);
    });
  }

  // ── Connections ──────────────────────────────────────────────────────────

  _renderConns() {
    const d = this.diagram;
    for (const [id, el] of this._connEls) {
      const c = d.connections.get(id);  // Two .econ files both have a c1: it can be put away in the second.
      if (!c || this._putAway(c)) { el.remove(); el._labelG?.remove(); this._connEls.delete(id); this.balls.reroute(id, null); }
    }

    for (const conn of d.connections.values()) {
      const src = d.nodes.get(conn.sourceId), tgt = d.nodes.get(conn.targetId);
      if (!src || !tgt || this._putAway(conn)) continue;
      let el = this._connEls.get(conn.id);
      if (!el) { el = this._makeConnEl(conn); this.connLayer.appendChild(el); this._connEls.set(conn.id, el); }
      this._updateConnEl(el, conn, src, tgt);
    }
  }

  _makeConnEl(conn) {
    const g = svgEl('g', { 'data-id': conn.id });
    // 24 screen px at any zoom, matching hitTest's 12 px band, so the pointer
    // cursor shows exactly where a click selects the line.
    g.appendChild(svgEl('path', { class: 'conn-hitbox', fill: 'none', stroke: 'transparent', 'stroke-width': '24', 'vector-effect': 'non-scaling-stroke', cursor: 'pointer' }));
    g.appendChild(svgEl('path', { class: 'conn-path', fill: 'none', 'stroke-width': '2' }));
    g.appendChild(svgEl('path', { class: 'conn-head', d: 'M0.5,0 L-9,-4.5 L-9,4.5 Z', 'stroke-width': '1.5', 'stroke-linejoin': 'round', 'pointer-events': 'none' }));
    g.appendChild(svgEl('path', { class: 'conn-back', d: 'M0.5,0 L-9,-4.5 L-9,4.5 Z', 'stroke-width': '1.5', 'stroke-linejoin': 'round', 'pointer-events': 'none', display: 'none' }));
    // What the wire carried in the shown step, drawn over the line and stopping
    // short of the arrowhead.
    g.appendChild(svgEl('path', { class: 'conn-sig', fill: 'none', 'pointer-events': 'none' }));
    const lg = svgEl('g', { class: 'conn-label-g', 'data-conn-id': conn.id, cursor: 'grab' });
    lg.appendChild(svgEl('rect', { class: 'conn-label-bg', rx: '4', fill: 'transparent', 'pointer-events': 'all' }));
    lg.appendChild(svgEl('text', { class: 'conn-label', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': '10.5', 'pointer-events': 'none' }));
    lg.appendChild(svgEl('text', { class: 'conn-amt', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': '11.5', 'pointer-events': 'none' }));
    this.labelLayer.appendChild(lg);
    g._labelG = lg;
    g.appendChild(svgEl('circle', { class: 'conn-root', r: '5', 'pointer-events': 'none' }));
    // State-role badge (✷ trigger / ⊢ activator / Δ modifier), sitting on the
    // line just before the arrowhead.
    g.appendChild(svgEl('g', { class: 'conn-role', 'pointer-events': 'none' }));
    return g;
  }

  _updateConnEl(el, conn, src, tgt) {
    const isRes = conn.type === ConnectionType.RESOURCE;
    const isTrigger = !isRes && conn.trigger;
    const choosing = isTrigger && src.type === NodeType.SOURCE && src.chooseOne;
    const isActivator = !isRes && conn.activator;
    const isModifier = !isRes && conn.modifier;
    const isSel = this.selectedId === conn.id;

    // One line language: a resource wire is solid and wears what it carries, a
    // state wire is thin, dashed and neutral, and the selected one is the accent.
    const { d, pts, len } = this._geometry(conn, src, tgt);
    const flow = isRes && !this.still ? this._flowOf(conn) : null;
    // Once a run has a step to show, a wire that carried nothing goes quiet.
    const silent = isRes && !flow && !this.still && !this._edited.has(conn.id) && (this._flow || this._scrubAt != null);
    const tone = c => legible(uncolored(c) ? '#ffb74d' : c);
    const flowColor = flow && tone(flow.color);
    // Before a run a wire already wears what its source will send.
    // A node that holds nothing yet promises no resource, so its wire stays plain.
    const sends = isRes ? conn.colorFilter || src.outputColor || src.resourceColor || dominantColor(src.colorMap) : null;
    const rest = isRes ? (sends ? mixHex(tone(sends), canvasIsLight ? '#ffffff' : INK.body, 0.3) : ink('plain')) : null;
    const color = isSel ? SEL : isRes ? (flow ? flowColor : silent ? ink('silent') : rest) : ink('state');

    // Pull mode: the target draws resources along this connection, so the line
    // reads as fine dots driven from the far end, and the pill says so.
    const isPull = isRes && tgt && (tgt.flowMode === 'pull')
      && (tgt.type === NodeType.POOL || tgt.type === NodeType.DRAIN)
      && src && (src.type === NodeType.POOL || src.type === NodeType.SOURCE);
    // Blocked: an activator is currently disallowing the source node, so
    // nothing can flow here until the condition holds again.
    let isBlocked = false;
    if (isRes && !isPull && this.engine && src) {
      try { isBlocked = !this.engine._nodeEnabled(src, true); } catch (_) {}
    }

    setAttr(part(el, '.conn-hitbox'), 'd', d);
    // The wire's root: half of it shows past the outline, in the node's own color,
    // so it is plain which node the wire belongs to.
    const root = part(el, '.conn-root'), at0 = pts[0];
    setAttr(root, 'cx', at0.x); setAttr(root, 'cy', at0.y);
    setAttr(root, 'fill', isSel ? SEL : mixHex(NODE_STROKE[src.type] || '#4a9eff', INK.body, 0.12));
    setAttr(root, 'r', isRes ? 5 : 3.5);

    const path = part(el, '.conn-path');
    if (path.getAttribute('d') !== d) {
      path.setAttribute('d', d);
      // The glow too, even on a wire that is only fading out.
      part(el, '.conn-sig').setAttribute('d', d);
      this.balls.reroute(conn.id, this.flowPolyline(conn.id));
      this._loose.add(conn.id);
    }
    setAttr(path, 'stroke', color);
    setAttr(path, 'stroke-width', isRes ? '1.75' : '1.5');
    if (!isRes) setAttr(path, 'stroke-dasharray', '4,4');
    else path.removeAttribute('stroke-dasharray');
    const head = part(el, '.conn-head'), tip = polyPointAt(pts, len);
    setAttr(head, 'transform', `translate(${tip.x.toFixed(1)},${tip.y.toFixed(1)}) rotate(${(Math.atan2(tip.dy, tip.dx) * 180 / Math.PI).toFixed(1)})`);
    setAttr(head, 'fill', color); setAttr(head, 'stroke', color);
    // A trade goes both ways, so its two wires have a head at each end.
    const back = part(el, '.conn-back'), trade = isRes && (src.type === NodeType.TRADER || tgt.type === NodeType.TRADER);
    setAttr(back, 'display', trade ? 'inline' : 'none');   // display, so an unused head adds nothing to the wire's box
    setAttr(root, 'visibility', trade ? 'hidden' : 'visible');
    if (trade) {
      const from = polyPointAt(pts, 4);
      setAttr(back, 'transform', `translate(${from.x.toFixed(1)},${from.y.toFixed(1)}) rotate(${(Math.atan2(-from.dy, -from.dx) * 180 / Math.PI).toFixed(1)})`);
      setAttr(back, 'fill', color); setAttr(back, 'stroke', color);
    }
    // Runtime states (11a): pull = fine dots driven by the target; blocked =
    // the line falls back to 30% while an activator holds the source shut.
    if (isPull && !isSel) setAttr(path, 'stroke-dasharray', '1.5,4.5');
    for (const p of [path, head, back]) setAttr(p, 'opacity', isSel ? '1' : isBlocked ? '0.3' : isPull ? '0.8' : '1');

    if (this._edited.has(conn.id)) setAttr(part(el, '.conn-sig'), 'stroke', color);   // fades out in the new color
    if (flow) {
      const sigEl = part(el, '.conn-sig'), s = signalOf(flow.amount);
      el._lastColor = flowColor;
      setAttr(sigEl, 'stroke', color);
      setAttr(sigEl, 'stroke-dasharray', `${Math.max(0, len - 8)} ${len}`);
      const w = `${(FX.WIRE_W[0] + FX.WIRE_W[1] * s).toFixed(2)}px`;
      if (sigEl.style.strokeWidth !== w) sigEl.style.strokeWidth = w;
    }

    // Role badge: a small stamped circle 16px before the arrowhead.
    const roleG = part(el, '.conn-role');
    const role = isTrigger ? { glyph: '✷', color: '#ffd27a' }
      : isActivator ? { glyph: '⊢', color: '#8fe08f' }
      : isModifier ? { glyph: 'Δ', color: '#7cc7ff' }
      : null;
    let p = null;
    if (role) {
      // The label already opens with the glyph; repeating it on the wire only
      // crowds the arrowhead. A trigger with nothing to say still needs its stamp.
      const said = choosing || isModifier || isActivator || conn.label || (conn.triggerEvery || 1) > 1 || (conn.triggerChance ?? 100) < 100;
      if (len > 40 && !said) p = polyPointAt(pts, len - 21);
    }
    // Rebuilt only when it would look different.
    const roleKey = role && p ? `${role.glyph}${isSel}${p.x},${p.y}` : '';
    if (roleG._key !== roleKey) {
      roleG._key = roleKey;
      while (roleG.firstChild) roleG.removeChild(roleG.firstChild);
      if (roleKey) {
        roleG.appendChild(svgEl('circle', {
          cx: p.x, cy: p.y, r: '7.5',
          fill: 'var(--cv)', stroke: isSel ? SEL : mixHex(role.color, INK.body, 0.35), 'stroke-width': '1.25',
        }));
        const t = svgEl('text', {
          x: p.x, y: p.y, 'text-anchor': 'middle', 'dominant-baseline': 'central',
          'font-size': '9', 'font-family': MONO, fill: role.color,
        });
        t.textContent = role.glyph;
        roleG.appendChild(t);
      }
    }

    const labelG = el._labelG;
    const label = part(labelG, '.conn-label');
    const labelBg = part(labelG, '.conn-label-bg');
    let txt = conn.label || '';
    // Pill segments: the rate value first, then one glyph per modifier, each in
    // its fixed color (interval cyan, chance purple, condition amber, formula
    // green, modifier blue) so a pill reads the same everywhere (11a).
    const SEG = {
      base: ink('label'), interval: legible('#26c6da'), chance: legible('#ba68c8'),
      cond: legible('#ffd27a'), formula: legible('#8fe08f'), modifier: legible('#7cc7ff'), dim: ink('dim'),
    };
    let segs = null;   // [{ t, color }] — set for resource pills below
    if (isRes && conn.rateMode === RateMode.OVERFLOW) {
      txt = txt ? txt + ' · Overflow' : 'Overflow';
      segs = [{ t: txt, color: SEG.cond }];
    } else if (isRes) {
      const fromGate = src && src.type === NodeType.GATE;
      // Show the configured rate at rest so every wire communicates its flow
      // strength — including the default 1, which used to be hidden and left new
      // users unsure a rate was even editable. Gate outputs distribute by weight
      // (shown below), not rate, so they're excluded.
      segs = [];
      // What this run uses. Changed while running, it reads 3→6: the model's, then this run's.
      const seen = this._scrubAt == null ? null : this.engine?.history[this._scrubAt]?.step, inRun = (c, key) => !this.engine ? c[key] : seen == null ? this.engine.valueOf(c, key) : this.engine.valueAt(c, key, seen), now = (key, of = '') => of + (Number(inRun(conn, key)) === Number(conn[key]) ? '' : `${conn[key]}→`) + inRun(conn, key), tint = (key, color) => now(key) === String(conn[key]) ? color : legible('#b6e94d');
      const chance = inRun(conn, 'chance'), weight = inRun(conn, 'weight');
      if (txt) {
        segs.push({ t: txt, color: SEG.base });
        if (!fromGate && conn.rateMode === RateMode.FIXED && now('rate') !== String(conn.rate)) segs.push({ t: now('rate'), color: tint('rate') });
      } else if (conn.rateMode === RateMode.DRAW) segs.push({ t: 'Draw one', color: SEG.base });
      else if (conn.rateMode === RateMode.AVAILABLE) segs.push({ t: 'Available', color: SEG.base });
      else if (conn.rateMode === RateMode.DICE) segs.push({ t: conn.dice, color: SEG.base });
      else if (conn.rateMode === RateMode.FORMULA) {
        const f = conn.formula.length > 18 ? conn.formula.slice(0, 17) + '…' : conn.formula;
        segs.push({ t: `ƒ ${f}`, color: SEG.formula });
      } else if (conn.rateMode === RateMode.DISTRIBUTION) {
        const p1 = conn.distParam1 ?? '', p2 = conn.distParam2;
        const d = conn.distType === 'normal' ? `~N(${p1}, ${p2 ?? 1})`
          : conn.distType === 'uniform' ? `~U(${p1}, ${p2 ?? p1})`
          : `~${conn.distType || 'dist'}(${p1})`;
        segs.push({ t: d, color: SEG.base });
      } else if (!fromGate) segs.push({ t: now('rate'), color: tint('rate', SEG.base) });
      if (conn.intervalVar) segs.push({ t: '⏱' + String(conn.intervalVar).slice(0, 18), color: SEG.interval });
      else if (conn.interval > 1 || inRun(conn, 'interval') > 1) segs.push({ t: now('interval', '⏱'), color: tint('interval', SEG.interval) });
      if (chance < 100 || conn.chance < 100) segs.push({ t: `${now('chance')}%`, color: tint('chance', SEG.chance) });
      if (conn.colorFilter) segs.push({ t: '●', color: conn.colorFilter });
      if (conn.condEnabled && conn.condRefMode === 'formula') {
        const f = conn.condFormula || '';
        segs.push({ t: `if ${f.length > 24 ? f.slice(0, 23) + '…' : f}`, color: SEG.cond });
      } else if (conn.condEnabled) {
        const ref = conn.condRefMode === 'variable' ? (conn.condVariable || 'var') : 'src';
        const cond = conn.condOperator === 'between'
          ? `if ${ref} in ${Math.min(conn.condValue, conn.condValue2)}..${Math.max(conn.condValue, conn.condValue2)}`
          : `if ${ref}${conn.condOperator}${conn.condValue}`;
        segs.push({ t: cond, color: SEG.cond });
      }
      if (fromGate) {
        const gmode = src.gateMode === 'random' ? 'probabilistic' : src.gateMode;
        // Mirror engine._connWeight so formula weights make the labels live.
        // Drawing a label must not advance the shared RNG: a weight formula can
        // draw random numbers, and the canvas repaints on hover, pan, zoom,
        // selection and every step, so painting was eating draws the run was
        // about to make. The same diagram under the same seed then produced
        // different results depending on how much the user moved the mouse.
        // detectLoops guards its own probes the same way.
        const getW = (c, read = inRun) => {
          if (!c.weightFormula) { const w = Number(read(c, 'weight')); return isFinite(w) && w >= 0 ? w : 1; }
          const rng = SimRandom.getState();
          try {
            const w = evalFormula(c.weightFormula, this.diagram.variables);
            return isFinite(w) && w >= 0 ? w : 0;
          } finally { SimRandom.setState(rng); }
        };
        if (gmode === 'probabilistic') {
          const allOuts = [...this.diagram.connections.values()]
            .filter(c => c.sourceId === src.id && c.type === ConnectionType.RESOURCE);
          const share = read => { const all = allOuts.reduce((s, c) => s + getW(c, read), 0); return all > 0 ? Math.round(getW(conn, read) / all * 100) : null; };
          const pct = share(inRun), own = share((c, key) => c[key]);
          if (pct !== null) segs.push({ t: `${own === pct || own === null ? '' : `${own}→`}${pct}%`, color: own === pct ? SEG.chance : legible('#b6e94d') });
        } else if (conn.weightFormula) {
          segs.push({ t: `⚖${conn.weightFormula}`, color: SEG.formula });
        } else if (Number(weight) !== 1 || Number(conn.weight) !== 1) {
          segs.push({ t: now('weight', '⚖'), color: tint('weight', SEG.base) });
        }
      }
      // The pull pill replaces the rate story: the target decides what moves.
      if (isPull) segs = [{ t: `pull · ${tgt.pullPolicy || 'any'}`, color: SEG.dim }];
      txt = segs.map(s => s.t).join(' ');
    } else if (isTrigger) {
      // The role badge already stamps ✷ on the line; the pill only appears when
      // there is more to say (a label, an every-N rhythm, or a chance).
      txt = conn.label ? `✷ ${conn.label}` : '';
      if (choosing) {
        const picked = this.engine?.choiceAt(src.id, this._scrubAt)?.wire === conn.id;
        txt += (txt ? ' ' : '✷ ') + this.diagram.commandShare(src, conn) + (picked ? ' ◀' : '');
      } else {
        if ((conn.triggerEvery || 1) > 1) txt += (txt ? '' : '✷') + `/${conn.triggerEvery}`;
        if (conn.triggerChance != null && conn.triggerChance < 100) txt += (txt ? ' ' : '✷ ') + `${conn.triggerChance}%`;
      }
      if (txt) segs = [{ t: txt, color: SEG.cond }];
    } else if (isModifier) {
      const mode = conn.modMode || 'rate';
      if (conn.modFormula) {
        const f = conn.modFormula.length > 16 ? conn.modFormula.slice(0, 15) + '…' : conn.modFormula;
        txt = mode === 'pulse' ? `${f} ✷`
          : mode === 'step' ? `Δ +${f}`
          : mode === 'delta' ? `${f}×Δ` : `Δ ${f}×`;
      } else {
        const sign = conn.modFactor > 0 ? '+' : '';
        if (mode === 'pulse') txt = `${sign}${conn.modFactor} ✷`;
        else if (mode === 'step') txt = `Δ ${sign}${conn.modFactor}`;
        else if (mode === 'delta') txt = `${sign}${conn.modFactor}×Δ`;
        else txt = `Δ ${sign}${conn.modFactor}×`;
      }
      segs = [{ t: txt, color: SEG.modifier }];
    } else if (isActivator) {
      txt = conn.actOperator === 'between'
        ? `⊢ ${Math.min(conn.actValue, conn.actValue2)}..${Math.max(conn.actValue, conn.actValue2)}`
        : `⊢ ${conn.actOperator}${conn.actValue}`;
      segs = [{ t: txt, color: SEG.formula }];
    } else {
      txt = conn.variableName || conn.label || '';
    }
    if (!isRes && (conn.readReceived || conn.readNet) && src?.type === NodeType.POOL && !conn.modifier && !conn.trigger && !conn.reverseTrigger) {
      const type = this.diagram.resourceTypeName(conn.colorFilter) || conn.colorFilter;
      txt = (conn.readNet ? 'Net change' : 'Received' + (type ? ' ' + type : '')) + (txt ? ' · ' + txt : '');
      segs = [{ t: txt, color: SEG.formula }];
    }
    // The setting sits on one side of the wire, what really moved on the other,
    // so the wire itself is never covered. When they agree, the setting lights up.
    const amtEl = part(labelG, '.conn-amt');
    let amt = flow && this.flowReadout !== false ? (flow.average ? '~' : '') + fmtDelta(flow.amount).replace('+', '') : '';
    const renderSegs = segs && segs.length ? segs : txt ? [{ t: txt, color: SEG.base }] : [];
    const agrees = amt && renderSegs.length && renderSegs[0].t === amt;
    if (agrees) amt = '';
    labelG.style.display = txt || amt ? '' : 'none';
    const fills = renderSegs.map((s, i) => isSel ? SEL : isBlocked ? ink('silent') : agrees && !i ? lift(flowColor) : s.color);
    const segKey = renderSegs.map((s, i) => s.t + '\u0000' + fills[i]).join('\u0001');
    if (label._segKey !== segKey) {
      label._segKey = segKey;
      label.replaceChildren(...renderSegs.map((s, i) => {
        const ts = svgEl('tspan', { fill: fills[i] });
        ts.textContent = (i ? ' ' : '') + s.t;
        return ts;
      }));
    }
    setText(amtEl, amt);
    if (amt) setAttr(amtEl, 'fill', lift(flowColor));
    // Sized from the text, not getBBox, which forces a layout: a monospace glyph
    // is 0.6em wide.
    const shape = `${txt.length}|${conn.labelT ?? ''}`;
    if (el._shape !== shape) { el._shape = shape; this._loose.add(conn.id); }
    el._wire = { pts, len, w: txt.length * 6.3, amtW: Math.max(3, amt.length) * 6.9, half: flow ? (FX.WIRE_W[0] + FX.WIRE_W[1] * signalOf(flow.amount)) / 2 : 1, self: src.id === tgt.id, pinned: conn.labelT !== 0.5 ? conn.labelT : null };   // 0.5 is the default: nobody moved it
    if (el._place) this._layLabel(el);

    setAttr(el, 'class', `conn${isSel ? ' selected' : ''}${flow ? ' flowing' : ''}`);

    // Which hidden node a wire goes to, named at the edge while it or its group is selected.
    for (const [node, p, q] of [[src, pts[0], pts[1]], [tgt, pts[pts.length - 1], pts[pts.length - 2]]]) {
      const g = this._hid.get(node.id);
      if (!g || !(isSel || this.selectedId === g.id)) continue;
      const side = Math.abs(p.x - g.x) < 6 ? 'end' : Math.abs(p.x - g.x - g.w) < 6 ? 'start' : 'middle', below = p.y > g.y + g.h / 2;
      const text = shortName(node.label || node.type), w = text.length * 6.2, x = p.x + (side === 'end' ? 8 : side === 'start' ? -8 : 0);
      const box = { l: x - (side === 'end' ? 0 : side === 'start' ? w : w / 2), y: p.y + (side === 'middle' ? (below ? -8 : 16) : -6) };
      // Wires can leave side by side: a name that would cover another goes a line further in.
      while (this._endNames.some(o => Math.abs(o.y - box.y) < 12 && box.l < o.l + o.w && o.l < box.l + w)) box.y += below ? -13 : 13;
      this._endNames.push({ ...box, w });
      const t = svgEl('text', { class: 'fold-end', x, y: box.y,
        'text-anchor': side === 'end' ? 'start' : side === 'start' ? 'end' : 'middle', 'font-size': '11', 'font-family': 'var(--font)', fill: isSel ? SEL : legible(NODE_STROKE[node.type]), 'pointer-events': 'none' });
      t.textContent = text;
      this.handleLayer.appendChild(t);
    }

    // Reshape handles — shown only while selected (and never on a self-loop).
    // Drawn into handleLayer for the same reason as the resize handles above.
    if (isSel && src.id !== tgt.id) {
      const hg = svgEl('g', { class: 'conn-handles' });
      this.handleLayer.appendChild(hg);
      for (const h of this.getConnHandles(conn.id)) {
        hg.appendChild(svgEl('circle', {
          class: 'conn-cp-handle', r: '6', cx: h.x, cy: h.y,
          fill: accentTint(25), stroke: SEL, 'stroke-width': '1.5', cursor: 'move',
        }));
      }
    }
  }

  // Where a wire's label box goes for a place on it: `t` along the wire, `side`
  // 1 above (or right of) it, -1 the other. Far enough out for the box to clear it.
  _labelSpot({ pts, len, half, self }, w, t, side) {
    const at = polyPointAt(pts, len * t);
    if (self) return { x: at.x, y: at.y - side * 12 };
    let nx = -at.dy, ny = at.dx;
    if (ny > 0.05 || (Math.abs(ny) <= 0.05 && nx < 0)) { nx = -nx; ny = -ny; }
    const out = side * (Math.abs(nx) * w / 2 + Math.abs(ny) * 6.5 + 4 + half);
    return { x: at.x + nx * out, y: at.y + ny * out };
  }

  // Write the label and the live amount at the wire's chosen place: the setting on
  // one side, what really moved on the other.
  _layLabel(el) {
    const W = el._wire, { t, side } = el._place, g = el._labelG;
    const label = part(g, '.conn-label'), bg = part(g, '.conn-label-bg'), amt = part(g, '.conn-amt');
    const p = this._labelSpot({ ...W, half: 3 }, W.w, t, side);
    el._labelBox = W.w ? { l: p.x - W.w / 2 - 3, t: p.y - 8, r: p.x + W.w / 2 + 3, b: p.y + 8 } : null;
    setAttr(label, 'x', p.x.toFixed(1)); setAttr(label, 'y', p.y.toFixed(1));
    setAttr(bg, 'x', (p.x - W.w / 2 - 3).toFixed(1)); setAttr(bg, 'y', (p.y - 8).toFixed(1));
    setAttr(bg, 'width', W.w ? (W.w + 6).toFixed(1) : 0); setAttr(bg, 'height', 16);
    if (!amt.textContent) return;
    const q = this._labelSpot(W, W.amtW, W.self ? 0.5 : t, -side);
    setAttr(amt, 'x', q.x.toFixed(1)); setAttr(amt, 'y', q.y.toFixed(1));
  }

  // Find each loose label a place: the middle of its wire if that is free, or the
  // nearest spot, on either side, that covers no node, note, chart or other label.
  // `_loose` holds the wires whose route or text changed. A full render also
  // rechecks every label once nodes have moved; a drag only its own wires, so
  // labels across the canvas do not hop about under the pointer.
  _placeLabels(all) {
    if (all) for (const id of this._connEls.keys()) this._loose.add(id);
    if (!this._loose.size) return;
    const CELL = 120, grid = new Map();
    const cells = (b, fn) => { for (let x = Math.floor(b.l / CELL); x <= Math.floor(b.r / CELL); x++) for (let y = Math.floor(b.t / CELL); y <= Math.floor(b.b / CELL); y++) fn(`${x},${y}`); };
    const put = (b, cost) => cells(b, k => (grid.get(k) || grid.set(k, []).get(k)).push([b, cost]));
    const cost = b => {
      const seen = new Set(); let sum = 0;
      cells(b, k => { for (const e of grid.get(k) || []) if (!seen.has(e) && b.l < e[0].r && e[0].l < b.r && b.t < e[0].b && e[0].t < b.b) { seen.add(e); sum += e[1]; } });
      return sum;
    };
    for (const id of this._folds.keys()) {
      const g = this.diagram.groups.get(id), at = this._groupEls.get(id)?._spot;
      put({ l: g.x, t: g.y, r: g.x + g.w, b: g.y + g.h }, 1);
      if (at) put({ l: at.x - at.bw / 2, t: at.y, r: at.x + at.bw / 2, b: at.y + at.bh }, 3);
    }
    for (const n of this.diagram.nodes.values()) {
      if (this.isHidden(n.id)) continue;
      const [w, up, down] = NODE_BOX[n.type] || NODE_BOX.pool, ly = LABEL_Y[n.type] || 51, half = (n.label || '').length * 3.5;
      put({ l: n.x - w, t: n.y - up, r: n.x + w, b: n.y + down }, 4);
      put({ l: n.x - half, t: n.y + ly - 11, r: n.x + half, b: n.y + ly + 17 }, 3);
    }
    for (const b of [...this.diagram.notes.values(), ...this.diagram.charts.values()]) put({ l: b.x, t: b.y, r: b.x + b.w, b: b.y + b.h }, 3);
    for (const g of this.diagram.groups.values()) put({ l: g.x + 12, t: g.y + 10, r: g.x + 20 + (g.label || '').length * 7, b: g.y + 30 }, 2);
    for (const [id, el] of this._connEls) if (!this._loose.has(id) && el._labelBox) put(el._labelBox, 3);
    // Crossing another wire is a lesser evil than covering a node, so it costs
    // less. shortcut: skipped above 300 wires, where it would slow a drag.
    if (this._connEls.size <= 300)
      for (const el of this._connEls.values()) for (let s = 14; el._wire && s < el._wire.len - 8; s += 14) {
        const p = polyPointAt(el._wire.pts, s);
        put({ l: p.x - 1, t: p.y - 1, r: p.x + 1, b: p.y + 1 }, 0.4);
      }
    const box = (p, w, h) => ({ l: p.x - w / 2, t: p.y - h, r: p.x + w / 2, b: p.y + h });
    for (const id of this._loose) {
      const el = this._connEls.get(id), W = el?._wire;
      if (!W) continue;
      const ts = W.pinned != null ? [W.pinned] : W.self ? [0.5] : [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9];
      let best = null;
      for (const t of ts) for (const side of [1, -1]) {
        const flat = { ...W, half: 3 };
        const c = (W.w ? cost(box(this._labelSpot(flat, W.w, t, side), W.w + 6, 8)) : 0)
          + 0.2 * cost(box(this._labelSpot(flat, 24, t, -side), 24, 7))
          + Math.abs(t - 0.5) + (side < 0 ? 0.2 : 0);
        if (!best || c < best.c) best = { t, side, c };
      }
      el._place = best;
      this._layLabel(el);
      if (el._labelBox) put(el._labelBox, 3);
    }
    this._loose.clear();
  }

  // Draggable reshape handles for a connection, in world coords. Each carries a
  // `kind` ('cp' | 'ortho') and `segIndex` so the editor knows what it's moving.
  // Returns [] for straight connections and self-loops.
  getConnHandles(connId) {
    const conn = this.diagram.connections.get(connId);
    if (!conn) return [];
    const src = this.diagram.nodes.get(conn.sourceId);
    const tgt = this.diagram.nodes.get(conn.targetId);
    if (!src || !tgt || src.id === tgt.id || this.isCut(conn)) return [];
    const style = conn.pathStyle || 'curve';
    if (style === 'straight') return [];
    if (style === 'curve') {
      const p1 = nodeBoundaryPoint(src, tgt.x, tgt.y, 0);
      const p2 = nodeBoundaryPoint(tgt, src.x, src.y);
      const cp = connCP(conn, p1, p2);
      return [{ x: cp.x, y: cp.y, kind: 'cp', segIndex: 0 }];
    }
    // ortho: a handle at the midpoint of every segment long enough to grab.
    const O = orthoClippedPoints(conn, src, tgt);
    const handles = [];
    for (let i = 0; i < O.length - 1; i++) {
      const a = O[i], b = O[i + 1];
      if (Math.hypot(a.x - b.x, a.y - b.y) < 16) continue;
      handles.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, kind: 'ortho', segIndex: i });
    }
    return handles;
  }

  // The four corner resize handles of a rect-like item (group/note/chart), in
  // world coords. Each carries a `corner` ('nw'|'ne'|'sw'|'se') so the editor
  // knows which edges to move. Returns [] for unknown ids.
  getResizeHandles(id) {
    const item = this.diagram.groups.get(id) || this.diagram.charts.get(id) || this.diagram.notes.get(id);
    if (!item || this._folds?.has(id)) return [];
    const { x, y, w, h } = item;
    return [
      { x, y, corner: 'nw' },
      { x: x + w, y, corner: 'ne' },
      { x, y: y + h, corner: 'sw' },
      { x: x + w, y: y + h, corner: 'se' },
    ];
  }

  // Draw (or remove) the corner resize handles inside a selected item's group.
  // Kept as the last children so they paint above the item's own content.
  _updateResizeHandles(el, item, isSel) {
    if (!isSel) return;   // handleLayer was cleared at the top of render()
    const hg = svgEl('g', { class: 'resize-handles' });
    this.handleLayer.appendChild(hg);
    const corners = [
      { x: item.x, y: item.y, corner: 'nw' },
      { x: item.x + item.w, y: item.y, corner: 'ne' },
      { x: item.x, y: item.y + item.h, corner: 'sw' },
      { x: item.x + item.w, y: item.y + item.h, corner: 'se' },
    ];
    for (const c of corners) {
      const cursor = (c.corner === 'nw' || c.corner === 'se') ? 'nwse-resize' : 'nesw-resize';
      hg.appendChild(svgEl('rect', {
        class: 'resize-handle', 'data-corner': c.corner,
        x: c.x - 5, y: c.y - 5, width: '10', height: '10', rx: '2',
        fill: SEL, stroke: '#14151a', 'stroke-width': '1.5', cursor,
      }));
    }
  }

  // ── Nodes ────────────────────────────────────────────────────────────────

  _renderNodes() {
    const d = this.diagram;
    for (const [id, el] of this._nodeEls)
      if (!d.nodes.has(id)) { el.remove(); this._nodeEls.delete(id); }

    for (const node of d.nodes.values()) {
      if (this.isHidden(node.id)) continue;
      let el = this._nodeEls.get(node.id);
      // Two .econ files both call their first node n1: opening or undoing can put another kind of node behind an id.
      if (!el || el._type !== node.type) {
        const old = el;
        el = this._makeNodeEl(node); el._type = node.type;
        if (old) old.replaceWith(el); else this.nodeLayer.appendChild(el);
        this._nodeEls.set(node.id, el);
      }
      this._updateNodeEl(el, node);
    }
  }

  _makeNodeEl(node) {
    const g = svgEl('g', { 'data-id': node.id, cursor: 'pointer' }), T = node.type;
    const hue = NODE_STROKE[T] || '#4a9eff', soft = mixHex(hue, '#ffffff', 0.5);
    const deco = (tag, attrs, to = g) => to.appendChild(svgEl(tag, { 'pointer-events': 'none', ...attrs }));

    // The silhouette says what the node is. What is drawn inside it is the
    // mechanism, and any resource color inside belongs to what it holds.
    g.appendChild(svgEl('path', { class: 'ns', d: NODE_D[T] || NODE_D.pool }));
    for (const f of NODE_FACETS[T] || []) deco('path', { class: 'n-facet', d: roundPoly(f, 0) });

    // Planes that move with the run. Everything they show is read from the engine:
    // see _liveNode. The outline is drawn once more on top, so they end under it.
    const live = { source: ['rect'], drain: ['rect'], gate: Array(6).fill('rect'), converter: ['path'], delay: ['rect', 'rect'] }[T];
    if (live) {
      const planes = deco('g', { class: 'n-live', 'clip-path': `url(#${T}-clip)` });
      for (const tag of live) planes.appendChild(svgEl(tag, tag === 'rect' ? { x: '-43', width: '86', height: '0' } : { d: '' }));
      deco('path', { class: 'n-line', d: NODE_D[T], fill: 'none', 'stroke-width': '2', 'stroke-linejoin': 'round' });
    }
    if (T === NodeType.POOL) {
      const meter = deco('g', { class: 'lvl', 'clip-path': 'url(#pool-clip)' });
      const body = svgEl('g', { class: 'lvl-body' });
      for (let i = 0; i < 4; i++) body.appendChild(svgEl('rect', { class: 'lvl-fill', x: '-32', y: '-31', width: '0', height: '64' }));
      meter.append(body, svgEl('rect', { class: 'lvl-trail', x: '-32', width: '64', opacity: '0' }));
      deco('circle', { class: 'ns-color-ring', r: '29', fill: 'none', 'stroke-width': '4' });
    } else if (T === NodeType.QUEUE) {
      // The line on the left, the counter on the right: one row per server.
      const q = deco('g', { class: 'q-line', 'clip-path': 'url(#queue-clip)' });
      for (let i = 0; i < 6; i++) q.appendChild(svgEl('rect', { height: '0' }));
      deco('path', { class: 'n-line', d: NODE_D[T], fill: 'none', 'stroke-width': '2', stroke: mixHex(hue, INK.body, 0.12) });
    } else if (T === NodeType.REGISTER) {
      const t = deco('text', { class: 'n-glyph-tab', 'text-anchor': 'middle', 'dominant-baseline': 'central', x: '-30', y: '0.5', 'font-size': '11', 'font-family': MONO, 'font-weight': '600', fill: soft });
      t.textContent = 'ƒx';
    }

    // Selection: the node's own outline again, one step out.
    const k = T === NodeType.SOURCE || T === NodeType.DRAIN ? 1.24 : 1.18;
    g.appendChild(svgEl('path', { class: 'sel-orbit', d: T === NodeType.REGISTER ? boxD(47, 26, 12) : T === NodeType.QUEUE ? boxD(49, 27, 27) : T === NodeType.DELAY ? roundPoly([[-39.6, -38], [39.6, -38], [25.4, 0], [39.6, 38], [-39.6, 38], [-25.4, 0]], 12) : NODE_D[T] || NODE_D.pool,
      transform: [NodeType.REGISTER, NodeType.QUEUE, NodeType.DELAY].includes(T) ? '' : `scale(${k})`,
      fill: 'none', 'stroke-width': String(1.75 / ([NodeType.REGISTER, NodeType.QUEUE, NodeType.DELAY].includes(T) ? 1 : k)), 'pointer-events': 'none', visibility: 'hidden' }));

    const cy = { source: 7, drain: -6 }[T] || 0;
    deco('text', { class: 'n-count', 'text-anchor': 'middle', 'dominant-baseline': 'central', x: { register: '10', queue: '-12', gate: '-9' }[T] || '0', y: String(cy) });
    if (T === NodeType.POOL || T === NodeType.SOURCE) deco('g', { class: 'n-icon' });
    const ly = LABEL_Y[T] || 48;
    deco('text', { class: 'n-label', 'text-anchor': 'middle', y: String(ly) });
    deco('text', { class: 'n-caption', 'text-anchor': 'middle', y: String(ly + 14) });
    const [mx, my] = MARK_XY[T];
    deco('circle', { class: 'n-mark', cx: mx, cy: my, r: '5.5', stroke: INK.body, 'stroke-width': '2.5', visibility: 'hidden' });
    deco('text', { class: 'n-badge', 'text-anchor': 'middle', y: { register: '-28', queue: '-29', source: '-54', drain: '-32', gate: '-48' }[T] || '-42' });
    return g;
  }

  // What a delay or queue has inside. Before the first step the engine has yet to
  // line it up, so this is what that step will start from.
  _inside(node) {
    if (this.engine?.step) return { batches: node._queue || [], fifo: node._fifo || [], procs: node._procs || [] };
    const all = Object.entries(node.colorMap).filter(([, n]) => n > 0).map(([color, amount]) => ({ color, amount, stepsLeft: node.delay }));
    return { batches: all, fifo: all, procs: [] };
  }

  // On a fast run a state that comes and goes would strobe, and a word that lingers
  // would lie. So there a word shows only once it has held for a few steps.
  _holds(el, key, word) {
    if (!this._steady) { el._words = null; return word; }
    const all = el._words || (el._words = {}), was = all[key] || {}, now = all[key] = {};
    return word.split(', ').filter(w => w && this._stepNo - (now[w] = was[w] ?? this._stepNo) >= FX.HOLD_STEPS).join(', ');
  }

  // Why a node sent nothing in the shown step, when the engine's state settles it:
  // 'blocked' (ready, but every exit is full), 'off' (a condition holds it shut),
  // 'empty', and for a trader what the deal had against what it needed. Otherwise nothing.
  _stopNote(node) {
    const T = node.type, e = this.engine, d = this.diagram;
    if (!e || !this._flow || this._scrubAt != null || this.still) return '';
    const res = c => c.type === ConnectionType.RESOURCE, ins = d.incoming(node.id).filter(res), outs = d.outgoing(node.id).filter(res);
    const moved = c => this._flow.has(c.id);
    const room = id => { const t = d.nodes.get(id); return !t || [NodeType.SOURCE, NodeType.REGISTER, NodeType.TRADER].includes(t.type) ? 0 : t.type === NodeType.DRAIN ? Infinity : t.capacity - t.resources; };
    if (T === NodeType.QUEUE) {
      const { fifo, procs } = this._inside(node), waiting = fifo.reduce((s, u) => s + u.amount, 0);
      return [procs.some(u => u.stepsLeft <= 0) && 'blocked', node.maxLine > 0 && waiting >= node.maxLine && 'line full'].filter(Boolean).join(', ');
    }
    const pulls = (T === NodeType.POOL || T === NodeType.DRAIN) && node.flowMode === 'pull';
    if (outs.some(moved) || ((T === NodeType.TRADER || pulls) && ins.some(moved))) return '';
    if (T === NodeType.SOURCE && node.limited && node.resources < 1) return 'empty';
    if (T === NodeType.DELAY) return (node._queue || []).some(b => b.held) ? 'blocked' : '';
    // On or off is judged as the step judged it, from where everything stood when
    // it began. A pool or drain is only off if it is the one that moves things.
    if (pulls || ![NodeType.POOL, NodeType.DRAIN, NodeType.REGISTER].includes(T) || (T === NodeType.POOL && outs.some(c => !e._targetDriven(c)))) {
      const live = e._tickSnap;
      e._tickSnap = e.stepStart;
      try { if (!e._nodeEnabled(node)) return 'off'; } finally { e._tickSnap = live; }
    }
    if (T === NodeType.TRADER) {
      const snag = e.tradeSnags.get(node.id);
      if (!snag) return ins.slice(0, outs.length).some((c, i) => e.shutWires.has(c.id) || e.shutWires.has(outs[i].id)) ? 'off' : '';
      const side = d.nodes.get(snag.id), name = shortName(side?.label), has = `${fmtVal(snag.has)}/${fmtVal(snag.need)}`;
      if (snag.why === 'room') return `${name} ${snag.has === -Infinity ? 'no input' : snag.has <= 0 ? 'full' : `room ${has}`}`;
      // What a delay or queue holds is on its way, not for sale.
      if (side && (side.type === NodeType.DELAY || side.type === NodeType.QUEUE)) return `${name} no output`;
      return `${shortName(d.resourceTypeName(snag.color)) || name} ${has}`;
    }
    // An exit set to send nothing is not a way out, so it neither blocks nor frees.
    const began = e.stepStart?.get(node.id) ?? node.resources;
    const exits = outs.filter(c => T === NodeType.GATE ? c.weightFormula || e._connWeight(c) > 0 : c.rateMode !== RateMode.FIXED || e.valueOf(c, 'rate') > 0);
    if (outs.length && exits.every(c => e.shutWires.has(c.id))) return 'off';
    const ready = T === NodeType.CONVERTER ? this._converterFill(node, Math.min(began, node.resources)) >= 1
      : T === NodeType.GATE ? Math.min(began, node.resources) >= 1 : T === NodeType.SOURCE && node.activation === ActivationMode.AUTOMATIC;
    // A bag that has only a full output's tickets left holds everything.
    const stuck = T === NodeType.GATE && node.gateMode === 'bag' ? exits.some(c => !e.shutWires.has(c.id) && room(c.targetId) < 1) : exits.every(c => room(c.targetId) < 1);
    return ready && exits.length && stuck ? 'blocked' : '';
  }

  // How much of one conversion's ingredients a converter holds, 0 to 1.
  _converterFill(node, held = node.resources) {
    const recipe = node.inputRecipe && node.inputRecipe.length ? node.inputRecipe : null;
    if (!recipe) return Math.min(1, held / Math.max(1, Math.round(node.inputAmount || 1)));
    const need = recipe.map(x => Math.max(1, Math.round(x.amount || 1)));
    return recipe.reduce((s, x, k) => s + Math.min(need[k], node.colorMap[x.color] || 0), 0) / need.reduce((a, b) => a + b, 0);
  }

  // The planes that move as a run goes on. Each one is a fact the engine holds;
  // where history does not keep that fact (a delay's batches, a queue's service,
  // a recipe's ingredients), a replayed step shows the node at rest instead.
  _liveNode(el, node, hue, val) {
    const T = node.type, live = part(el, '.n-live'), replay = this._scrubAt != null;
    const P = live ? el._planes || (el._planes = [...live.children]) : [];
    const band = (p, y, h, fill) => { setAttr(p, 'y', y.toFixed(1)); setAttr(p, 'height', Math.max(0, h).toFixed(1)); if (fill) setAttr(p, 'fill', fill); };
    const wear = (c, amount) => mixHex(INK.body, uncolored(c) ? hue : onNode(c), amount);
    if (live) setAttr(part(el, '.n-line'), 'stroke', mixHex(hue, INK.body, 0.12));

    if (T === NodeType.SOURCE) {
      // A limited source empties from the top, by area, since its tip holds little.
      const start = node._initialResources, stock = val ?? node.resources;
      const left = !node.limited || !isFinite(start) ? 1 : start > 0 ? Math.max(0, Math.min(1, stock / start)) : stock > 0 ? 1 : 0;
      band(P[0], -50, 75 * Math.sqrt(1 - left), mixHex(INK.body, hue, 0.08));
    } else if (T === NodeType.DRAIN) {
      // A drain with a goal to reach fills towards it, by area. Any other drain has
      // nothing to be full of, so it stays plain.
      const goal = node.endEnabled && node.endValue > 0 ? node.endOperator === '>=' ? node.endValue : node.endOperator === '>' ? node.endValue + 1 : null : null;
      const h = goal ? 75 * Math.sqrt(Math.min(1, (val ?? node.drained ?? 0) / goal)) : 0;
      band(P[0], 50 - h, h, mixHex(INK.body, hue, 0.45));
    } else if (T === NodeType.GATE) {
      // How the last 8 or so steps were really split: one band per output, sized by
      // area, the highest target on top. Past six outputs the rest share the last.
      const outs = this.diagram.outgoing(node.id).filter(c => c.type === ConnectionType.RESOURCE);
      const h = this.engine?.history || [], end = this._scrubAt ?? h.length - 1, sent = outs.map(() => 0), due = outs.map(() => 0), short = outs.map(() => false);
      const count = f => outs.forEach((c, k) => { sent[k] += f?.conns[c.id] || 0; due[k] += f?.due?.[c.id] || 0; short[k] ||= !!f?.short?.[c.id]; });
      if (!this.still) {
        if (!replay) count(this.engine?._spanFlows);   // since the last recorded step
        for (let i = end; i > 0 && h[end].step - h[i].step < 8; i--) count(h[i].flows);
      }
      // A full output passes its share on, so the split drifts from the weights. Name
      // the output that lost the most, once that is a whole unit and 5 points.
      const all = sent.reduce((a, b) => a + b, 0);
      let worst = -1;
      short.forEach((s, k) => { const lost = due[k] - sent[k]; if (s && lost >= 1 && lost / all >= 0.05 && (worst < 0 || lost > due[worst] - sent[worst])) worst = k; });
      el._split = worst < 0 ? '' : `${shortName(this.diagram.nodes.get(outs[worst].targetId)?.label) || 'Output'} ${Math.round(sent[worst] / all * 100)}/${Math.round(due[worst] / all * 100)}%`;
      const order = outs.map((c, k) => [this.diagram.nodes.get(c.targetId)?.y ?? 0, k]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, k]) => sent[k]);
      if (order.length > P.length) order.push(order.splice(P.length - 1).reduce((a, b) => a + b, 0));
      const total = order.reduce((a, b) => a + b, 0);
      const cut = s => s <= 0.5 ? -28 + 28 * Math.sqrt(2 * s) : 28 - 28 * Math.sqrt(Math.max(0, 2 * (1 - s)));
      let sum = 0;
      P.forEach((p, i) => {
        const y = cut(total ? sum / total : 0); if (total && i < order.length) sum += order[i];
        const size = total && i < order.length ? cut(Math.min(1, sum / total)) - y : 0;
        setAttr(p, 'x', '12'); setAttr(p, 'width', '26');
        band(p, y, size - (size > 3 ? 1.5 : 0), mixHex(INK.body, hue, i % 2 ? 0.34 : 0.56));
      });
      for (const f of el._facets) setAttr(f, 'opacity', total ? '0' : '1');
    } else if (T === NodeType.CONVERTER) {
      // The near half fills as ingredients arrive. The far half is what it makes, and
      // lights up when it has just made some.
      const recipe = node.inputRecipe && node.inputRecipe.length;
      const p = recipe && replay ? 0 : this._converterFill(node, val ?? node.resources);
      const c = -56 + 56 * p, held = dominantColor(node.colorMap);
      setAttr(P[0], 'd', p > 0 ? `M-28,-28 H${(c + 28).toFixed(1)} L-28,${(c + 28).toFixed(1)} Z` : '');
      setAttr(P[0], 'fill', wear(held, 0.5));
      setAttr(el._ns[0], 'fill', mixHex(INK.body, hue, 0.13));
      const made = this.diagram.outgoing(node.id).some(k => k.type === ConnectionType.RESOURCE && this._flowOf(k));
      const idle = this.still || (!this._flow && !replay) || this._steady;
      setAttr(el._facets[0], 'fill', wear(node.outputColor, made || idle ? 0.5 : 0.24));
    } else if (T === NodeType.DELAY) {
      // An hourglass: sand falls as the batches inside get closer to leaving. All of
      // it down means everything inside leaves on the next step.
      const batches = replay ? [] : this._inside(node).batches.filter(b => b.amount > 0), wait = Math.max(1, node.delay || 1, ...batches.map(b => b.stepsLeft));
      const all = batches.reduce((s, b) => s + b.amount, 0), held = dominantColor(node.colorMap);
      const fallen = all ? batches.reduce((s, b) => s + b.amount * Math.max(0, Math.min(1, (wait - b.stepsLeft + 1) / wait)), 0) / all : 0;
      band(P[0], -29 * (1 - fallen), all ? 29 * (1 - fallen) : 0, wear(held, 0.5));
      band(P[1], 32 - 32 * fallen, all ? 32 * fallen : 0, wear(held, 0.5));
      // Empty mid-run is empty: only a delay at rest, or in a replay, wears its symbol.
      const atRest = replay ? held : !this._flow || this.still;
      setAttr(el._facets[0], 'fill', !atRest || all ? mixHex(INK.body, hue, 0.13) : replay ? wear(held, 0.5) : mixHex(INK.body, hue, 0.36));
    } else if (T === NodeType.QUEUE) {
      // Left, the line: it wears what waits, and fills up when it has a limit.
      // Right, the counter: a row per server that fills as its unit is served. Full
      // means that unit leaves on the next step, the same as a delay's sand.
      const [line, desk, ...rows] = part(el, '.q-line').children, atRest = !replay && (!this._flow || this.still);
      const box = (p, x, y, w, h, fill) => { setAttr(p, 'x', x); setAttr(p, 'width', w.toFixed(1)); band(p, y, h, fill); };
      const { fifo, procs: busy } = replay ? { fifo: [], procs: [] } : this._inside(node);
      const waiting = fifo.reduce((s, u) => s + u.amount, 0), level = node.maxLine > 0 ? Math.min(1, waiting / node.maxLine) : waiting > 0 ? 1 : 0;
      box(line, -44, 21 - 42 * level, 60, 42 * level, wear(fifo[0]?.color, node.maxLine > 0 ? 0.5 : 0.3));
      box(desk, 17.5, -21, 27, 42, mixHex(INK.body, hue, atRest || replay ? 0.42 : 0.07));
      const n = Math.min(rows.length, Math.max(1, node.servers || 1)), tall = 42 / n;
      const known = !node.processFormula && node.processTime > 0;
      rows.forEach((p, k) => {
        const u = k < n ? busy[k] : null;
        // With a random service time the end is not known, so the row is just lit.
        const whole = Math.max(node.processTime, u?.stepsLeft || 0), done = !u ? 0 : known ? Math.max(0, Math.min(1, (whole - u.stepsLeft + 1) / whole)) : 1;
        box(p, 17.5, -21 + k * tall, 25.5 * done, u ? tall - (k < n - 1 ? 1.5 : 0) : 0, wear(u?.color, known ? 0.72 : 0.45));
      });
    } else if (T === NodeType.TRADER) {
      // The two goods of the swap in the shown step. Dark when no trade went through.
      const res = c => c.type === ConnectionType.RESOURCE, pair = [this.diagram.incoming(node.id).find(c => res(c) && this._flowOf(c)), this.diagram.outgoing(node.id).find(c => res(c) && this._flowOf(c))];
      const running = !this.still && (this._flow || replay);
      el._facets.forEach((f, i) => setAttr(f, 'fill', running ? pair[i] ? wear(this._flowOf(pair[i]).color, 0.5) : mixHex(INK.body, hue, 0.18) : mixHex(INK.body, hue, 0.4)));
    }
  }

  _updateNodeEl(el, node) {
    const T = node.type, $ = q => part(el, q);
    const spot = `translate(${node.x},${node.y})`;
    if (el.getAttribute('transform') !== spot || el._label !== node.label) { setAttr(el, 'transform', spot); el._label = node.label; this._nodesMoved = true; }
    const isSel = this.selectedId === node.id || this.selectedIds.has(node.id);
    setAttr(el, 'class', ['node', `n-${T}`, isSel && 'selected'].filter(Boolean).join(' '));
    setAttr($('.sel-orbit'), 'visibility', isSel ? 'visible' : 'hidden');

    const hue = NODE_STROKE[T] || '#4a9eff', body = mixHex(INK.body, hue, 0.13);
    for (const p of el._ns || (el._ns = [...el.querySelectorAll('.ns')])) {
      setAttr(p, 'fill', body);
      setAttr(p, 'stroke', mixHex(hue, INK.body, 0.12));
      setAttr(p, 'stroke-width', '2');
    }

    const facets = () => el._facets || (el._facets = [...el.querySelectorAll('.n-facet')]);

    // The shown value: the replayed step's, or the live one.
    const snap = this._scrubSnap && node.id in this._scrubSnap ? this._scrubSnap[node.id] : null;
    const val = snap ?? (T === NodeType.POOL || T === NodeType.QUEUE ? node.resources : null);
    let txt = String(snap === null ? node.displayCount : Number.isInteger(snap) ? snap : +Number(snap).toFixed(2));
    let cap = '', capColor = ink('dim');

    if (T === NodeType.POOL) {
      const limit = node.capacity, scaled = isFinite(limit) && limit > 0;
      // Height says how full, so several resources stand side by side, each as wide as
      // its share. A replayed step keeps no kinds, only amounts: there a mix is plain.
      // The four largest, side by side in a fixed order so they never trade places.
      const byColor = (a, b) => a[0] < b[0] ? -1 : 1;
      const kinds = Object.entries(node.colorMap).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || byColor(a, b));
      const mixed = kinds.length > 1, layered = mixed && this._scrubAt == null;
      const held = mixed ? null : node.displayColor, color = held || hue, edge = onNode(color);
      const p = scaled ? Math.max(0, Math.min(1, val / limit)) : layered ? 1 : 0;
      const full = isFinite(limit) && limit - val < 1 && (val > 0 || limit < 1);   // no room for one more unit
      setAttr($('.lvl'), 'visibility', scaled || layered ? 'visible' : 'hidden');
      // The body leans towards what is held, so a nearly empty or limitless pool
      // still says what is in it.
      if (held && !uncolored(held)) setAttr(el._ns[0], 'fill', mixHex(INK.body, onNode(held), scaled ? 0.2 : 0.34));
      if (scaled || layered) {
        const lvl = $('.lvl-body'), to = +(62 * (1 - p)).toFixed(1), from = lvl._y ?? 62;
        // The level itself snaps to the exact value. What lingers is the band
        // between the old level and the new one.
        if (scaled && this._pulse && Math.abs(from - to) >= 1) {
          const trail = $('.lvl-trail');
          setAttr(trail, 'y', -31 + Math.min(from, to));
          setAttr(trail, 'height', Math.abs(from - to));
          setAttr(trail, 'fill', to < from ? '#ffffff' : color);
          this._replay(trail, [{ opacity: to < from ? 0.4 : 0.26 }, { opacity: 0 }], FX.TRAIL);
        }
        setAttr(lvl, 'transform', `translate(0,${to})`); lvl._y = to;
        const slices = layered ? kinds.slice(0, 4).sort(byColor) : [[color, 1]], sum = slices.reduce((s, [, n]) => s + n, 0);
        let seen = 0;
        [...lvl.children].forEach((q, k) => {
          const x = k < slices.length ? circleCut(seen / sum) : 0;
          if (k < slices.length) seen += slices[k][1];
          setAttr(q, 'x', x.toFixed(1)); setAttr(q, 'width', (k < slices.length ? circleCut(seen / sum) - x : 0).toFixed(1));
          if (k < slices.length) setAttr(q, 'fill', mixHex(layered ? INK.body : body, onNode(slices[k][0]), scaled ? 0.5 : 0.34));
        });
      }
      const lit = this._holds(el, 'full', full ? 'full' : '');
      const ring = $('.ns-color-ring');
      setAttr(ring, 'stroke', edge);
      setAttr(ring, 'opacity', lit ? '1' : '0');
      const dt = this._steady || this.still ? 0 : this._deltaOf(node.id);
      cap = lit || fmtDelta(dt);
      capColor = lit ? legible(color) : dt < 0 ? ink('down') : ink('up');
    } else if (T === NodeType.SOURCE) {
      const made = uncolored(node.resourceColor) ? hue : node.resourceColor;
      setAttr(facets()[0], 'fill', mixHex(INK.body, made, 0.45));
    } else if (T === NodeType.TRADER) {
      for (const f of facets()) setAttr(f, 'fill', mixHex(INK.body, hue, 0.4));
    } else if (T === NodeType.REGISTER) {
      setAttr(facets()[0], 'fill', mixHex(INK.body, hue, 0.36));
    } else if (T === NodeType.GATE) {
      const [up, down] = facets();
      setAttr(up, 'fill', mixHex(INK.body, hue, 0.5)); setAttr(down, 'fill', mixHex(INK.body, hue, 0.3));
    } else if (T === NodeType.DELAY) {
      // What waits inside sits in the lower bulb, in its own color.
      const held = dominantColor(node.colorMap);
      setAttr(facets()[0], 'fill', held && !uncolored(held) ? mixHex(INK.body, onNode(held), 0.5) : mixHex(INK.body, hue, 0.36));
    } else if (T === NodeType.CONVERTER) {
      // What goes in and what comes out. Rates that vary have no one number to print.
      const inN = node.inputRecipe && node.inputRecipe.length
        ? node.inputRecipe.reduce((n, r) => n + (Number(r.amount) || 0), 0) : (Number(node.inputAmount) || 1);
      const outs = this.diagram.outgoing(node.id).filter(c => c.type === ConnectionType.RESOURCE);
      cap = outs.length && outs.every(c => c.rateMode === RateMode.FIXED) ? `${inN}:${outs.reduce((s, c) => s + (Number(this.engine ? this.engine.valueOf(c, 'rate') : c.rate) || 0), 0)}` : `${inN} in`;
    }
    facets();
    this._liveNode(el, node, hue, val);
    let why = this._stopNote(node);
    // A delay can release part of a batch and accept another in the same step.
    // The live queue knows the split; a replay only knows the total.
    let delayNote = '';
    // Restoring a checkpoint clears wire activity but preserves held units.
    if (T === NodeType.DELAY && (this._flow || this.engine?.step) && this._scrubAt == null && !this.still) {
      let held = 0, pending = 0;
      for (const b of node._queue || []) {
        if (b.held) held += b.amount;
        else pending += b.amount;
      }
      if (held && (pending || !why)) {
        why = 'held'; // Filter by state on fast runs, not by changing counts.
        delayNote = pending ? `${held} held · ${pending} not due` : `${held} held`;
      }
    }
    // A trader's readout holds as one, whatever its numbers do meanwhile.
    const note = T === NodeType.TRADER ? this._holds(el, 'note', why.replace(/[\d.,]+/g, '')) && why : this._holds(el, 'note', why);
    if (note) { cap = T === NodeType.POOL ? [note, cap].filter(Boolean).join(' ') : (delayNote || note); capColor = note === 'off' ? ink('dim') : ink('down'); }
    if (this._holds(el, 'split', !note && el._split ? 'split' : '')) { cap = el._split; capColor = ink('down'); }
    if (node.endEnabled) {
      const op = node.endOperator, goal = op === 'between' ? `${node.endValue}..${node.endValue2}` : `${op === '>=' ? '' : op}${node.endValue}`;
      cap = [cap, `goal ${goal}`].filter(Boolean).join(' ');
    }

    // A milestone's light: dark until it is reached, bright while it holds, dim after.
    const led = $('.n-mark');
    setAttr(led, 'visibility', node.markEnabled ? 'visible' : 'hidden');
    if (node.markEnabled && this.engine) {
      const e = this.engine, first = e.markOf(node)?.first ?? null, at = this._scrubAt != null ? e.history[this._scrubAt]?.step ?? 0 : e.step;
      const on = e._evalCond(snap ?? node.chartValue, node.markOperator, node.markValue);
      setAttr(led, 'fill', on ? SEL : first !== null && first <= at ? 'color-mix(in srgb, var(--accent) 45%, #15181e)' : mixHex(INK.body, hue, 0.35));
    }

    const countEl = $('.n-count');
    setText(countEl, txt);
    const wide = T === NodeType.REGISTER || T === NodeType.QUEUE, tight = T === NodeType.SOURCE || T === NodeType.DRAIN || T === NodeType.GATE || T === NodeType.TRADER;
    const px = txt === '∞' ? '25px' : `${Math.min(17, Math.floor(({ queue: 44, gate: 34, trader: 29, delay: 36 }[T] || (wide ? 54 : tight ? 42 : 46)) / (Math.max(1, txt.length) * 0.6)))}px`;
    if (countEl.style.fontSize !== px) countEl.style.fontSize = px;

    const iconEl = $('.n-icon');
    if (iconEl) {
      // An icon speaks for one resource, so a mixed pool shows none.
      const color = T !== NodeType.POOL ? node.resourceColor : Object.values(node.colorMap).filter(n => n > 0).length > 1 ? null : node.displayColor;
      const icon = color ? this.diagram.resourceTypeIcon(color) : null;
      const key = icon ? `${icon.length > 64 ? icon.length + icon.slice(-32) : icon}|${color}` : '';
      if (iconEl.getAttribute('data-key') !== key) {
        iconEl.setAttribute('data-key', key);
        iconEl.replaceChildren();
        if (icon) iconEl.appendChild(resourceIconEl(icon, onNode(color), T === NodeType.SOURCE ? 16 : 14));
      }
      setAttr(iconEl, 'transform', T === NodeType.POOL ? 'translate(0,-16)' : 'translate(0,-15)');
      if (T === NodeType.POOL) setAttr(countEl, 'y', icon ? '3' : '0');
    }

    setText($('.n-label'), node.label);
    const capEl = $('.n-caption');
    setText(capEl, cap);
    if (capEl.style.fill !== capColor) capEl.style.fill = capColor;

    const bMap = { passive: 'P', interactive: '▶', starting: '1×', automatic: '' };
    let b = bMap[node.activation] ?? '';
    if (node.flowMode === 'pull') b = '↤' + (b ? ' ' + b : '');
    if (T === NodeType.QUEUE && (node.servers || 1) > 4) b = (b ? b + ' ' : '') + `×${node.servers}`;
    setText($('.n-badge'), b);
  }

  // ── Marks (Try a change) ───────────────────────────────────────────────────
  // `marks` is what App._showMarks found: `gaps` (node id -> runGap) and the `step` looked at. A node that
  // reads differently at that step wears a full mark, one that did before it and no longer does a hollow one,
  // any other none. The bars are the run from start to end, high where most steps differ. A folded group wears
  // one mark for the nodes in it. The corners are around the `watched` node.
  // `wired` is how one item is connected. That is no measurement, so it looks like none and lies under the wires.
  // While a run plays or is replayed the canvas is about that run, and the marks are put away.

  // Center, half width, height above and below of a node, or of the folded group it is in.
  _markBox(id) {
    const g = this._hid.get(id), n = this.diagram.nodes.get(id);
    if (g) return { x: g.x + g.w / 2, y: g.y + g.h / 2, w: g.w / 2, up: g.h / 2, down: g.h / 2 };
    const [w, up, down] = NODE_BOX[n.type] || NODE_BOX.pool;
    return { x: n.x, y: n.y, w, up, down };
  }

  setMarks(m) { this.marks = m; this.renderMarks(); }

  renderMarks() {
    const m = this.marks, d = this.diagram, els = this._markEls || (this._markEls = new Map()), at = new Map();
    if (!m && !els.size && !this.markLayer.firstChild) { if (this.onMarks) this.onMarks(null); return; }
    this._markScale = this._scale;
    this._markSpots = [];
    if (m?.gaps && !this.engine?.running && this._scrubAt == null) for (const [id, gap] of m.gaps) {
      const key = this._hid.get(id)?.id || id;
      if (d.nodes.has(id) && m.step >= gap.first) (at.get(key) || at.set(key, []).get(key)).push([id, gap]);
    }
    for (const [key, el] of els) if (!at.has(key)) { el.remove(); els.delete(key); }
    // About the same size on screen, but never too wide for the space between two nodes.
    const z = Math.max(1, Math.min(2, 0.9 / this._scale)), barred = this._scale >= 0.4;
    for (const [key, all] of at) {
      const group = d.groups.get(key), now = all.filter(([, g]) => g.signs[m.step]), of = now.length ? now : all, sign = all[0][1].signs[m.step];
      let el = els.get(key);
      const b = this._markBox(all[0][0]), own = this._nodeEls.get(key), badge = own && part(own, '.n-badge').textContent;
      if (!el) {
        el = svgEl('g', { cursor: 'pointer' });
        el.append(svgEl('title'), svgEl('rect', { y: '-8', height: '16', rx: '4' }), svgEl('path', { class: 'mark-way' }), svgEl('text', { y: '4', 'text-anchor': 'middle', 'font-size': '11', 'font-weight': '600', 'font-family': MONO }), svgEl('path', { class: 'mark-bars' }));
        this.markLayer.appendChild(el); els.set(key, el);
      }
      const [title, plate, way, count, bars] = el.children, text = group ? String(of.length) : '', head = group ? 8 + 7 * text.length : 16, w = head + (barred ? 36 : 0);
      // Dragging and zooming only move it.
      if (el._is !== m || el._all !== all.length || el._w !== w) {
        Object.assign(el, { _is: m, _all: all.length, _w: w });
        setAttr(el, 'class', now.length ? 'mark' : 'mark was');
        setText(title, m.say(of.map(([id]) => id), all.length - of.length));
        setAttr(plate, 'x', -w / 2); setAttr(plate, 'width', w);
        setAttr(way, 'd', group ? '' : { 1: 'M0,-4 L4.5,4 H-4.5 Z', '-1': 'M0,4 L4.5,-4 H-4.5 Z', 0: 'M-4,-3.5 H4 V-1 H-4 Z M-4,1 H4 V3.5 H-4 Z', 2: 'M0,-4.5 L4.5,0 L0,4.5 L-4.5,0 Z' }[sign]);
        setAttr(way, 'transform', `translate(${(head - w) / 2 + 1})`);
        setText(count, text); setAttr(count, 'x', (head - w) / 2 + 1);
        setAttr(bars, 'd', !barred ? '' : group ? this._markBars(all.map(([, g]) => g.signs)) : all[0][1].bars || (all[0][1].bars = this._markBars([all[0][1].signs])));
        setAttr(bars, 'transform', `translate(${w / 2 - 36})`);
      }
      // On the upper edge, clear of the sign some nodes have above it.
      const y = group ? group.y : b.y - b.up + 8 - 8 * z - (badge ? 16 : 0);
      setAttr(el, 'transform', `translate(${b.x},${y}) scale(${z})`);
      const pad = 5 / this._scale;
      this._markSpots.push({ ids: of.map(([id]) => id), l: b.x - w / 2 * z - pad, r: b.x + w / 2 * z + pad, t: y - 8 * z - pad, b: y + 8 * z });
    }
    this.markLayer.classList.toggle('waiting', !!m?.waiting);
    if (this.onMarks) this.onMarks(m?.gaps && !this.engine?.running && this._scrubAt == null ? m : null);

    let corners = this.markLayer.querySelector('.watched');
    if (!m || !d.nodes.has(m.watched)) corners?.remove();
    else {
      if (!corners) this.markLayer.prepend(corners = svgEl('path', { class: 'watched', 'pointer-events': 'none' }));
      const { x, y, w, up, down } = this._markBox(m.watched), l = x - w - 9, r = x + w + 9, t = y - up - 9, b = y + down + 9;
      setAttr(corners, 'd', [[l, t, 1, 1], [r, t, -1, 1], [l, b, 1, -1], [r, b, -1, -1]].map(([x, y, i, j]) => `M${x + 11 * i},${y} H${x} V${y + 11 * j}`).join(' '));
    }

    const wire = d.connections.get(m?.wired), node = d.nodes.get(m?.wired);
    if (!wire && !node) { this.wiredLayer.replaceChildren(); return; }
    if (!this.wiredLayer.firstChild) this.wiredLayer.append(svgEl('path'), svgEl('rect', { rx: '14' }));
    const [lines, plate] = this.wiredLayer.children, wires = wire ? [wire] : [...d.incoming(node.id), ...d.outgoing(node.id)].filter(c => c.type === ConnectionType.RESOURCE);
    setAttr(lines, 'd', wires.map(c => this.connPolyline(c.id)).filter(Boolean).map(pts => 'M' + pts.map(p => `${p.x},${p.y}`).join(' L')).join(' '));
    const b = node && this._markBox(node.id);
    for (const [k, v] of Object.entries(b ? { x: b.x - b.w - 8, y: b.y - b.up - 8, width: 2 * b.w + 16, height: b.up + b.down + 16 } : { x: 0, y: 0, width: 0, height: 0 })) setAttr(plate, k, v);
  }

  // Sixteen bars from the first step to the last, each as high as the share of its steps that differ.
  // One step alone still shows.
  _markBars(all) {
    const n = all[0].length, bins = Math.min(16, n), wide = 32 / bins;
    let d = '';
    for (let i = 0; i < bins; i++) {
      const from = Math.floor(i * n / bins), to = Math.floor((i + 1) * n / bins);
      let k = 0;
      for (let s = from; s < to; s++) if (all.some(signs => signs[s])) k++;
      const h = Math.max(3, 10 * k / (to - from));
      if (k) d += `M${(i * wide).toFixed(2)},5 h${(wide * 0.75).toFixed(2)} v${-h.toFixed(1)} h${(-wide * 0.75).toFixed(2)} Z`;
    }
    return d;
  }

  // The nodes a mark at this point of the canvas is about, or null.
  markAt(x, y) { return (this.marks && this._markSpots || []).findLast(m => x >= m.l && x <= m.r && y >= m.t && y <= m.b)?.ids || null; }

  // ── Temp connection line ─────────────────────────────────────────────────

  setTempConn(x1, y1, x2, y2, type = ConnectionType.RESOURCE) {
    this.tempLayer.innerHTML = '';
    this._connectHoverEl = null; // cleared with innerHTML above
    const color = type === ConnectionType.RESOURCE ? '#ffa726' : '#7f879c';
    this.tempLayer.appendChild(svgEl('line', {
      x1, y1, x2, y2, stroke: color, 'stroke-width': '2', 'stroke-dasharray': '8,5',
      'marker-end': `url(#arrow-${type === ConnectionType.RESOURCE ? 'resource' : 'state'})`,
    }));
  }

  clearTemp() {
    this.tempLayer.innerHTML = '';
    this._marqueeEl = null;
    this._connectHoverEl = null;
  }

  // Draw (or clear) a dashed ring on a node in the temp layer while a connect
  // tool is active — shows which node the user is about to connect from/to.
  setConnectHover(nodeId, type) {
    // Wipe any previous hover ring (it lives in tempLayer so setTempConn also wipes it,
    // but we keep a reference so we can remove it cheaply when the tool changes).
    if (this._connectHoverEl) { this._connectHoverEl.remove(); this._connectHoverEl = null; }
    if (!nodeId) return;
    const node = this.diagram.nodes.get(nodeId);
    if (!node) return;
    const color = type === ConnectionType.STATE ? '#7f879c' : '#ffa726';
    const r = (NODE_R[node.type] || 32) + 7;
    this._connectHoverEl = svgEl('circle', {
      cx: node.x, cy: node.y, r,
      fill: 'none', stroke: color, 'stroke-width': '2',
      opacity: '0.7', 'stroke-dasharray': '4,3', 'pointer-events': 'none',
    });
    this.tempLayer.appendChild(this._connectHoverEl);
  }

  // ── Marquee (rubber-band) selection rectangle ──────────────────────────────

  setMarquee(x0, y0, x1, y1) {
    if (!this._marqueeEl) {
      this._marqueeEl = svgEl('rect', {
        fill: accentTint(10), stroke: SEL,
        'stroke-width': '1', 'stroke-dasharray': '4,3', 'pointer-events': 'none',
      });
      this.tempLayer.appendChild(this._marqueeEl);
    }
    this._marqueeEl.setAttribute('x', Math.min(x0, x1));
    this._marqueeEl.setAttribute('y', Math.min(y0, y1));
    this._marqueeEl.setAttribute('width', Math.abs(x1 - x0));
    this._marqueeEl.setAttribute('height', Math.abs(y1 - y0));
  }

  clearMarquee() { if (this._marqueeEl) { this._marqueeEl.remove(); this._marqueeEl = null; } }

  // Ids of nodes whose center falls inside the rectangle.
  nodesInRect(x0, y0, x1, y1) {
    const xa = Math.min(x0, x1), xb = Math.max(x0, x1);
    const ya = Math.min(y0, y1), yb = Math.max(y0, y1);
    const ids = [];
    for (const node of this.diagram.nodes.values())
      if (!this.isHidden(node.id) && node.x >= xa && node.x <= xb && node.y >= ya && node.y <= yb) ids.push(node.id);
    return ids;
  }

  // ── Hit test ─────────────────────────────────────────────────────────────

  hitTest(x, y) {
    // Hit-test in reverse paint order (topmost-painted wins), so you select
    // what you see. Layer paint order is groups < conns < nodes < charts <
    // notes, so the test order is notes → charts → nodes → conns → groups.
    // Within a layer the cache Maps hold insertion (= paint) order, so each
    // loop walks its cache in reverse to test the topmost element first.

    // Notes paint on top of everything except transient overlays.
    for (const id of [...this._noteEls.keys()].reverse()) {
      const note = this.diagram.notes.get(id);
      if (!note) continue;
      if (x >= note.x && x <= note.x + note.w && y >= note.y && y <= note.y + note.h)
        return { type: 'note', id };
    }

    // Charts paint above nodes/connections.
    for (const id of [...this._chartEls.keys()].reverse()) {
      const chart = this.diagram.charts.get(id);
      if (!chart) continue;
      if (x >= chart.x && x <= chart.x + chart.w && y >= chart.y && y <= chart.y + chart.h)
        return { type: 'chart', id };
    }

    // Nodes paint above connections and groups.
    for (const id of [...this._nodeEls.keys()].reverse()) {
      const node = this.diagram.nodes.get(id);
      if (!node) continue;
      const dx = x - node.x, dy = y - node.y;
      const dist = Math.hypot(dx, dy), hit = dist < 12 || dist <= nodeEdgeDist(node.type, dx / dist, dy / dist) + 5;
      if (hit) return { type: 'node', id };
    }

    // Sample along each connection's real path so the whole line is clickable.
    // The band is 12 screen px at any zoom (big diagrams open at 30-60%, where
    // 12 diagram units was a 4-7 px target), and the nearest line wins, so two
    // close lines split the gap between them instead of the topmost taking it.
    const tol = 12 / this._scale;
    let bestConn = null, bestD = tol;
    // Measured on the polyline in JS: reading the SVG path's geometry forced a
    // layout of the whole canvas on every hover.
    for (const id of [...this._connEls.keys()].reverse()) {
      const pts = this.connPolyline(id);
      if (!pts) continue;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const sx = b.x - a.x, sy = b.y - a.y, l2 = sx * sx + sy * sy;
        const u = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * sx + (y - a.y) * sy) / l2)) : 0;
        const dist = Math.hypot(x - (a.x + u * sx), y - (a.y + u * sy));
        if (dist <= bestD) { bestD = dist; bestConn = id; }
      }
    }
    // A label stands beside its wire, outside the band, and still picks it.
    if (!bestConn) for (const [id, el] of this._connEls) {
      const b = el._labelBox;
      if (b && x >= b.l && x <= b.r && y >= b.t && y <= b.b) { bestConn = id; break; }
    }
    if (bestConn) return { type: 'conn', id: bestConn };

    // Groups are lowest priority — match any click inside their rect.
    for (const id of [...this._groupEls.keys()].reverse()) {
      const grp = this.diagram.groups.get(id);
      if (!grp || this._under.has(id)) continue;
      if (x >= grp.x && x <= grp.x + grp.w && y >= grp.y && y <= grp.y + grp.h)
        return { type: 'group', id };
    }

    return null;
  }
}
