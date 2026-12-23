// Layout lint for the example diagrams. Injected into the page by test/smoke.js
// (and handy from the console): window.__layoutLint() measures the rendered
// canvas in screen pixels and lists every collision a reader would notice.
// Checks: node shapes and labels overlapping each other; nodes on a group's
// title or across its border; groups overlapping; notes and charts covering
// nodes, each other, a group title or a group border; connection label pills
// on nodes, notes, charts or each other; note text clipped, or a note much
// taller than its text.
window.__layoutLint = function () {
  const a = window.app, d = a.diagram, R = a.renderer;
  const svg = document.getElementById('canvas');
  // Browsers disagree on whether getBoundingClientRect counts an outline (Firefox adds
  // the dark halo around text), so measure the letters, or a shape and its own stroke.
  const rect = el => {
    const b = el.getBBox(), m = el.getScreenCTM(), cs = getComputedStyle(el);
    const s = el.tagName === 'text' || cs.stroke === 'none' ? 0 : parseFloat(cs.strokeWidth) / 2;
    return { l: m.e + (b.x - s) * m.a, t: m.f + (b.y - s) * m.d, r: m.e + (b.x + b.width + s) * m.a, b: m.f + (b.y + b.height + s) * m.d };
  };
  const grow = (b, p) => ({ l: b.l - p, t: b.t - p, r: b.r + p, b: b.b + p });
  const hit = (A, B) => A.l < B.r && B.l < A.r && A.t < B.b && B.t < A.b;
  const inside = (A, B) => A.l >= B.l && A.r <= B.r && A.t >= B.t && A.b <= B.b;
  const el = id => svg.querySelector(`[data-id="${id}"]`);
  const name = o => o.label || o.text?.slice(0, 20) || o.id;
  const P = [];
  const nodes = [...d.nodes.values()].map(n => {
    const g = el(n.id); const shape = g.querySelector('.ns'); const lbl = [...g.querySelectorAll('text')].filter(t => t.textContent.trim() && !t.classList.contains('n-glyph'));
    return { o: n, box: rect(g), shape: rect(shape), labels: lbl.map(rect) };
  });
  const groups = [...d.groups.values()].map(gr => { const g = el(gr.id); return { o: gr, box: rect(g.querySelector('.grp-bg')), head: rect(g.querySelector('.grp-label')) }; });
  const notes = [...d.notes.values()].map(x => ({ o: x, box: rect(el(x.id).querySelector('.note-bg')), kind: 'note' }));
  const charts = [...d.charts.values()].map(x => { const g = el(x.id); return { o: x, box: rect(g.querySelector('rect') || g), kind: 'chart' }; });
  const pills = [...svg.querySelectorAll('.conn-label-g')].filter(g => g.getAttribute('display') !== 'none' && g.querySelector('.conn-label').textContent.trim()).map(g => ({ id: g.getAttribute('data-conn-id'), text: g.querySelector('.conn-label').textContent, box: rect(g.querySelector('.conn-label-bg')) })).filter(p => p.box.r - p.box.l > 0);
  // 1 nodes vs nodes (shape+labels)
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const A = nodes[i], B = nodes[j];
    const As = [A.shape, ...A.labels], Bs = [B.shape, ...B.labels];
    if (As.some(x => Bs.some(y => hit(x, y)))) P.push(`node-overlap: ${name(A.o)} / ${name(B.o)}`);
  }
  // 2 nodes vs group headers, and straddling group borders
  for (const G of groups) for (const N of nodes) {
    if ([N.shape, ...N.labels].some(x => hit(x, grow(G.head, 2)))) P.push(`node-on-group-title: ${name(N.o)} / ${G.o.label}`);
    if (hit(N.shape, G.box) && !inside(N.shape, G.box)) P.push(`node-straddles-group: ${name(N.o)} / ${G.o.label}`);
    for (const L of N.labels) if (hit(L, G.box) && !inside(L, G.box) && inside(N.shape, G.box)) P.push(`label-leaves-group: ${name(N.o)} / ${G.o.label}`);
  }
  // 3 groups vs groups
  for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) if (hit(groups[i].box, groups[j].box)) P.push(`group-overlap: ${groups[i].o.label} / ${groups[j].o.label}`);
  // 4 notes/charts vs everything
  const blocks = [...notes, ...charts];
  for (let i = 0; i < blocks.length; i++) {
    const B = blocks[i];
    for (let j = i + 1; j < blocks.length; j++) if (hit(B.box, blocks[j].box)) P.push(`${B.kind}-overlap: ${name(B.o)} / ${name(blocks[j].o)}`);
    for (const N of nodes) if ([N.shape, ...N.labels].some(x => hit(x, B.box))) P.push(`${B.kind}-on-node: ${name(B.o)} / ${name(N.o)}`);
    for (const G of groups) { if (hit(B.box, G.box) && !inside(B.box, G.box)) P.push(`${B.kind}-straddles-group: ${name(B.o)} / ${G.o.label}`); if (hit(B.box, G.head)) P.push(`${B.kind}-on-group-title: ${name(B.o)} / ${G.o.label}`); }
  }
  // 5 connection label pills vs nodes and each other
  for (const p of pills) for (const N of nodes) if ([N.shape, ...N.labels].some(x => hit(x, p.box))) P.push(`pill-on-node: "${p.text}" / ${name(N.o)}`);
  for (let i = 0; i < pills.length; i++) for (let j = i + 1; j < pills.length; j++) if (hit(pills[i].box, pills[j].box)) P.push(`pill-overlap: "${pills[i].text}" / "${pills[j].text}"`);
  for (const p of pills) for (const B of blocks) if (hit(p.box, B.box)) P.push(`pill-on-${B.kind}: "${p.text}" / ${name(B.o)}`);
  // 6 notes: text must fit, and the box should not be mostly empty.
  for (const N of notes) {
    const n = N.o, maxChars = Math.max(8, Math.floor((n.w - 34) / 5.7));
    const lines = R._wrapNoteText(n.text || '', maxChars).length;
    const fits = Math.max(1, Math.floor((n.h - 14) / 15.5));
    if (lines > fits) P.push(`note-text-clipped: ${name(n)} (${lines} lines, room for ${fits})`);
    else if (lines * 15 + 24 < n.h * 0.6) P.push(`note-too-tall: ${name(n)} (${lines} lines in ${n.h}px)`);
  }
  return { scale: +R._scale.toFixed(2), problems: P };
};
