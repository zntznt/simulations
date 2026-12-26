// Find on the canvas: type part of a name, and the nodes, groups and notes that have it stay lit
// while the rest dims. It is a way of looking: it never touches the model or a run.

class AppFind {
  _openFind() {
    const $ = id => document.getElementById(id), text = $('find-text');
    if (!this._findBound) {
      this._findBound = true;
      // Said while typing. A jump is said by the canvas, with its place in the list.
      text.oninput = () => {
        const was = $('find-count').textContent;
        this._findAt = null; this.renderer.render();
        if ($('find-count').textContent !== was) this._announce($('find-count').textContent);
      };
      $('find-prev').onclick = () => this._findGo(-1);
      $('find-next').onclick = () => this._findGo(1);
      $('find-close').onclick = () => this._closeFind();
      $('find').onkeydown = e => {
        if (e.isComposing) return;   // that Enter or Escape is for the input method
        if (e.key === 'Enter' && e.target === text) { e.preventDefault(); this._findGo(e.shiftKey ? -1 : 1); }
        if (e.key === 'Escape') { e.stopPropagation(); this._closeFind(); }
      };
    }
    this._hideContextMenu();
    $('find').classList.remove('hidden');
    this._findAt = null;
    this.renderer.finding = () => this._found();
    this.renderer.render();
    this._renderProps();   // phone: the sheet makes room, and comes back with what was found
    text.focus(); text.select();
  }

  _closeFind() {
    if (!this.renderer.finding) return;
    document.getElementById('find').classList.add('hidden');
    this.renderer.finding = null;
    this.renderer.render();
    this._renderProps();
    document.getElementById('canvas').focus();
  }

  // What has the text in its name, in reading order. Capitals and accents do not matter.
  _findMatches() {
    const plain = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), q = plain(document.getElementById('find-text').value.trim()), d = this.diagram;
    if (!q) return [];
    const has = (map, kind, name, mid) => [...map.values()].filter(it => plain(name(it)).includes(q)).map(item => ({ item, kind, ...mid(item) })), box = b => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    return [...has(d.nodes, 'node', n => n.label || n.type, n => ({ x: n.x, y: n.y })), ...has(d.groups, 'group', g => g.label, box), ...has(d.notes, 'note', n => n.text, box)]
      .sort((a, b) => (a.y - b.y) || (a.x - b.x));
  }

  // Asked on every render, so it follows edits, undo and other diagrams. Returns what to leave lit.
  _found() {
    const all = this._findMatches(), at = all.findIndex(m => m.item.id === this._findAt), $ = id => document.getElementById(id);
    const say = !$('find-text').value.trim() ? '' : !all.length ? 'None' : at < 0 ? `${all.length} found` : `${at + 1}/${all.length}`;
    if ($('find-count').textContent !== say) $('find-count').textContent = say;
    $('find-prev').disabled = $('find-next').disabled = !all.length;
    if (!all.length) return null;
    const lit = new Set(all.map(m => m.item.id));
    for (const m of all) { const over = this.renderer.foldOver(m.item.id); if (over) lit.add(over.id); }
    return { nodes: lit, conns: new Set(), boxes: lit };
  }

  // On to the next match, or back. One in a folded group opens it first.
  _findGo(by) {
    const all = this._findMatches(), at = all.findIndex(m => m.item.id === this._findAt);
    if (!all.length) return;
    const to = all[at < 0 ? (by > 0 ? 0 : all.length - 1) : (at + by + all.length) % all.length], id = to.item.id;
    for (let over, was; (over = this.renderer.foldOver(id)) && over !== was; was = over) this._toggleFold(over.id);
    this._findAt = id;
    // Found, but too small to read: come closer.
    const R = this.renderer;
    if (R._scale < 0.4) { R.zoomStep(0.7 / R._scale); R.centerOn(to.x, to.y); }
    this.editor._keyboardGoTo(to, all);
    this._uncover(to);
  }

  // What was found may lie under the search bar or another panel on the canvas. Then bring it to
  // the middle of what is free between them.
  _uncover({ x, y }) {
    const R = this.renderer, c = R.canvasRect(), px = c.left + x * R._scale + R._panX, py = c.top + y * R._scale + R._panY, near = 40;
    const [bar, knob, map] = ['find', 'knob', 'minimap'].map(id => document.getElementById(id)).map(el => el.getClientRects().length ? el.getBoundingClientRect() : null);
    if (![bar, knob, map].some(b => b && px > b.left - near && px < b.right + near && py > b.top - near && py < b.bottom + near)) return;
    // The minimap is in a corner, and reaches the middle only on a narrow canvas.
    const mid = (c.left + c.right) / 2, low = Math.min(knob ? knob.top : c.bottom, map && map.left < mid ? map.top : c.bottom);
    R.setPan(R._panX + mid - px, R._panY + (bar.bottom + low) / 2 - py);
  }
}
App._mixin(AppFind);
