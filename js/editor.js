const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

class Editor {
  constructor(svg, diagram, renderer, engine, onSelect, onChange) {
    this.svg = svg;
    this.diagram = diagram;
    this.renderer = renderer;
    this.engine = engine;
    this.onSelect = onSelect; // callback(id, type) or (null)
    this.onChange = onChange; // callback() after a structural edit (for undo)

    this.tool = 'select'; // current tool
    this._drag = null;    // { items:[{nodeId,origX,origY}], startX, startY }
    this._dragMoved = false;
    this._from = null;    // {sourceId, type}, read as _connecting
    this._panDrag = null; // {startX, startY, panX, panY}
    this._marquee = null; // {x0, y0, cur, add, base}
    this.selection = new Set(); // multi-selected node ids
    this._snapEnabled = false;
    this._snapSize = 20;
    this.autoRevert = true;      // revert to Select after placing a node
    this.onToolChange = null;    // callback(tool) when the editor changes its own tool
    this.onHint = null;          // callback(msg) for transient user hints
    this.onContextMenu = null;   // callback(ctx, clientX, clientY) for the right-click menu
    this.isKeyboardBlocked = null; // callback() -> true while a modal dialog owns the keyboard
    this._dragSourceNodeId = null; // node id where a select-mode drag originated
    this._touchMode = null;      // 'single' | 'pinch'
    this._touchEl = null;        // what the finger started on
    this._pinch = null;          // last pinch state {dist, cx, cy}
    this._specialDrag = null;    // {type:'note'|'group', id, origX, origY, nodeItems?, startX, startY, moved}
    this._resizeDrag = null;     // {type, id, corner, origX, origY, origW, origH, startX, startY, moved}
    this._groupPlaceDrag = null; // {x0, y0} while dragging to define a new group
    this._spaceDown = false;     // hold Space to pan from anywhere (Figma-style)
    this._connHandleDrag = null; // {connId, kind:'cp'|'ortho', segIndex, startX, startY, origCpDx, origCpDy, base}
    this._labelDrag = null;     // {connId} — dragging a label pill along its path

    this._bind();
  }

  setSnap(enabled) { this._snapEnabled = !!enabled; }

  // The canvas cursor reflects the current interaction: grabbing while panning,
  // grab while Space is held (ready to pan), otherwise the tool's own cursor.
  _restoreCursor() {
    this.svg.style.cursor = this._panDrag ? 'grabbing'
      : this._spaceDown ? 'grab'
      : this.tool === 'select' ? 'default' : 'crosshair';
  }

  _snapPt(x, y) {
    if (!this._snapEnabled) return { x, y };
    const s = this._snapSize;
    return { x: Math.round(x / s) * s, y: Math.round(y / s) * s };
  }

  _snapVal(v) {
    if (!this._snapEnabled) return v;
    return Math.round(v / this._snapSize) * this._snapSize;
  }

  // Resize a group/note/chart by moving the dragged corner's edges. The opposite
  // edges stay fixed; the moving corner snaps; min sizes are enforced per type.
  _applyResize(rd, dx, dy) {
    const item = this.diagram.groups.get(rd.id) || this.diagram.charts.get(rd.id) || this.diagram.notes.get(rd.id);
    if (!item) return;
    const MIN = { group: { w: 40, h: 30 }, chart: { w: 120, h: 80 }, note: { w: 80, h: 50 } };
    const min = MIN[rd.type] || { w: 40, h: 30 };
    const c = rd.corner;
    let left = rd.origX, top = rd.origY;
    let right = rd.origX + rd.origW, bottom = rd.origY + rd.origH;
    if (c.includes('w')) left = this._snapVal(rd.origX + dx);
    if (c.includes('e')) right = this._snapVal(right + dx);
    if (c.includes('n')) top = this._snapVal(rd.origY + dy);
    if (c.includes('s')) bottom = this._snapVal(bottom + dy);
    // Enforce min size, holding the non-dragged edge fixed.
    if (right - left < min.w) {
      if (c.includes('w')) left = right - min.w; else right = left + min.w;
    }
    if (bottom - top < min.h) {
      if (c.includes('n')) top = bottom - min.h; else bottom = top + min.h;
    }
    item.x = left; item.y = top; item.w = right - left; item.h = bottom - top;
  }

  // Project world point (mx, my) onto a connection path and return t ∈ [0.05, 0.95].
  _projLabelT(conn, src, tgt, mx, my) {
    const style = conn.pathStyle || 'curve';
    if (style === 'straight') {
      const p1 = nodeBoundaryPoint(src, tgt.x, tgt.y, 0);
      const p2 = nodeBoundaryPoint(tgt, src.x, src.y);
      const dx = p2.x - p1.x, dy = p2.y - p1.y;
      const len2 = dx*dx + dy*dy;
      if (len2 < 1) return 0.5;
      return Math.max(0.05, Math.min(0.95, ((mx - p1.x)*dx + (my - p1.y)*dy) / len2));
    }
    if (style === 'ortho') {
      const O = orthoClippedPoints(conn, src, tgt);
      if (O.length < 2) return 0.5;
      let totalLen = 0;
      for (let i = 0; i < O.length - 1; i++)
        totalLen += Math.hypot(O[i+1].x - O[i].x, O[i+1].y - O[i].y);
      if (totalLen < 1) return 0.5;
      let best = 0.5, bestD = Infinity, walked = 0;
      for (let i = 0; i < O.length - 1; i++) {
        const ax = O[i].x, ay = O[i].y, bx = O[i+1].x, by = O[i+1].y;
        const sdx = bx - ax, sdy = by - ay, segLen = Math.hypot(sdx, sdy);
        if (segLen > 0) {
          const u = Math.max(0, Math.min(1, ((mx - ax)*sdx + (my - ay)*sdy) / (segLen*segLen)));
          const cx = ax + u*sdx, cy = ay + u*sdy;
          const d = Math.hypot(mx - cx, my - cy);
          if (d < bestD) { bestD = d; best = (walked + u*segLen) / totalLen; }
        }
        walked += segLen;
      }
      return Math.max(0.05, Math.min(0.95, best));
    }
    // curve: sample quadratic bezier at 20 points, find closest t
    const p1 = nodeBoundaryPoint(src, tgt.x, tgt.y, 0);
    const p2 = nodeBoundaryPoint(tgt, src.x, src.y);
    const cp = connCP(conn, p1, p2);
    let best = 0.5, bestD = Infinity;
    for (let i = 0; i <= 20; i++) {
      const t = i / 20, mt = 1 - t;
      const bx = mt*mt*p1.x + 2*mt*t*cp.x + t*t*p2.x;
      const by = mt*mt*p1.y + 2*mt*t*cp.y + t*t*p2.y;
      const d = Math.hypot(mx - bx, my - by);
      if (d < bestD) { bestD = d; best = t; }
    }
    return Math.max(0.05, Math.min(0.95, best));
  }

  _changed() { if (this.onChange) this.onChange(); }

  // Set the selection (node ids) plus a primary item for the properties panel.
  _setSelection(ids, primaryId, primaryType) {
    this.selection = new Set(ids);
    this.renderer.selectedIds = this.selection;
    const single = this.selection.size === 1 ? [...this.selection][0] : null;
    const nonNodeType = primaryType === 'conn' || primaryType === 'group'
      || primaryType === 'note' || primaryType === 'chart';
    this.renderer.selectedId = nonNodeType ? primaryId : single;
    // Coalesced: a click often selects and then renders again for another
    // reason, and a full redraw of a large canvas is the expensive part.
    this.renderer.requestRender();
    if (this.onSelect) {
      const pType = nonNodeType ? primaryType : (this.selection.size ? 'node' : null);
      const pId = nonNodeType ? primaryId : single;
      this.onSelect(pId, pType, this.selection.size);
    }
  }

  // The wire being drawn, or null: also once its source is gone (deleted, or a fork to before it).
  get _connecting() { return this._from && this.diagram.nodes.has(this._from.sourceId) ? this._from : null; }
  set _connecting(from) { this._from = from; }

  // End every gesture where it is, without a release: a drag, pan or resize left in flight stays
  // glued to the cursor with no way out. Where it actually moved something, commit that, so undo
  // and autosave match what is on screen.
  endGesture() {
    const moved = this._dragMoved
      || !!(this._resizeDrag && this._resizeDrag.moved)
      || !!(this._specialDrag && this._specialDrag.moved)
      || !!this._labelDrag || !!this._connHandleDrag;
    const boxing = !!this._marquee;
    this.letGo();
    if (boxing) { this.renderer.selectedIds = this.selection; this.renderer.render(); }   // the preview marked more
    if (moved) this._changed();
  }

  // Release every gesture in progress, keeping nothing. What it held may be gone from the diagram.
  letGo() {
    const had = this._gestureActive();
    this._drag = null;
    this._dragMoved = false;
    this._dragSourceNodeId = null;
    this._panDrag = null;
    this._specialDrag = null;
    this._resizeDrag = null;
    this._labelDrag = null;
    this._connHandleDrag = null;
    this._connecting = null;
    this._marquee = null;
    this._groupPlaceDrag = null;
    this.renderer.clearTemp();
    this.renderer.clearMarquee();
    if (had) this._restoreCursor();
  }

  setTool(tool) {
    this.tool = tool;
    this._connecting = null;
    this.renderer.clearTemp();
    this.renderer.setConnectHover(null);
    this._restoreCursor();
  }

  _bind() {
    this.svg.addEventListener('mousedown', e => this._onDown(e));
    this.svg.addEventListener('mousemove', e => this._onMove(e));
    this.svg.addEventListener('mouseup', e => this._onUp(e));
    this.svg.addEventListener('dblclick', e => this._onDbl(e));
    this.svg.addEventListener('contextmenu', e => { e.preventDefault(); this._onRightClick(e); });
    this.svg.addEventListener('wheel', e => this._onWheel(e), { passive: false });

    // Touch (mobile): single-touch maps to mouse gestures; two fingers pinch/pan.
    this.svg.addEventListener('touchstart', e => this._onTouchStart(e), { passive: false });
    this.svg.addEventListener('touchmove', e => this._onTouchMove(e), { passive: false });
    this.svg.addEventListener('touchend', e => this._onTouchEnd(e), { passive: false });

    // A gesture that starts on the canvas has to keep receiving events after the
    // pointer leaves it. Release the button over the properties panel or the
    // palette and the canvas never sees the mouseup, so _onUp never runs: the
    // gesture stays live, the next move drags or pans with no button held, and
    // since _onUp is also what calls _changed(), the move never reaches undo or
    // autosave. The minimap already binds this way (renderer.js
    // _bindInteraction). Guarded on a live gesture so ordinary page movement
    // costs nothing, and on the target sitting outside the canvas so the svg
    // listeners above never run twice for one event.
    window.addEventListener('mousemove', e => {
      if (this._gestureActive() && !this.svg.contains(e.target)) this._onMove(e);
    });
    // pointerup as well: a grayed out button swallows the mouseup. It comes when no button is held
    // any more, whichever was last.
    // Touch events go to the element the finger started on, and nowhere once a redraw has replaced
    // that one, as it does with a handle. Then the finger's pointer events stand in for them.
    // Only that finger's: another one may be scrolling a panel.
    const orphan = e => e.pointerType === 'touch' && e.pointerId === this._pressId && !!this._touchEl && !this._touchEl.isConnected;
    window.addEventListener('pointermove', e => {
      if (this._gestureActive() && orphan(e)) this._onMove(e);
    });
    window.addEventListener('pointerup', e => {
      if (this._gestureActive() && (e.pointerType === 'touch' ? orphan(e) : !this.svg.contains(e.target)))
        this._onUp({ button: 0, clientX: e.clientX, clientY: e.clientY });
    });
    window.addEventListener('mouseup', e => {
      if (this._gestureActive() && !this.svg.contains(e.target)) this._onUp(e);
    });
    // The browser can take a drag away, and then sends no release. Scrolling a panel does this
    // too, so a wire that waits for its second click stays.
    window.addEventListener('pointercancel', () => { if (this._gestureActive()) this.endGesture(); });

    window.addEventListener('keydown', e => this._onKey(e));
    // Focus arriving from outside the canvas and its properties panel restarts
    // the Tab walk at the top; a click (which also focuses the svg) does not.
    this.svg.addEventListener('pointerdown', e => { this._ptrAt = performance.now(); this._pressId = e.pointerId; });
    this.svg.addEventListener('focus', e => {
      const from = e.relatedTarget;
      this._tabFresh = performance.now() - (this._ptrAt || 0) > 300
        && !(from && from.closest && from.closest('#props-panel'));
    });
    window.addEventListener('keyup', e => this._onKeyUp(e));
  }

  // Any pointer gesture that began on the canvas and has not been ended yet.
  _gestureActive() {
    return !!(this._drag || this._panDrag || this._specialDrag || this._resizeDrag
      || this._labelDrag || this._connHandleDrag || this._marquee || this._groupPlaceDrag);
  }

  _onDown(e) {
    // Pan with middle-mouse, Alt+drag, or Space+drag (from anywhere).
    if (e.button === 1 || (e.button === 0 && (e.altKey || this._spaceDown))) {
      this._panDrag = {
        startX: e.clientX, startY: e.clientY,
        panX: this.renderer._panX, panY: this.renderer._panY,
      };
      this._restoreCursor();
      e.preventDefault();
      return;
    }
    if (e.button !== 0 || (e.ctrlKey && IS_MAC)) return;   // Ctrl and a click is a Mac's right click: the menu comes next

    // A mark of Try a change is about its node: it is watched, and what is selected stays. So does the keyboard:
    // on the canvas, Delete would take the selected item and not the node just clicked.
    const at = this.renderer.svgPoint(e.clientX, e.clientY), marked = this.tool === 'select' && this.renderer.markAt(at.x, at.y);
    if (marked && this.onMark) { this.onMark(marked); e.preventDefault(); return; }
    const trial = this.tool === 'select' && !e.shiftKey && this.trialAt?.(at, e.target || this._touchEl);
    if (trial) { this.onTrialPick(trial); e.preventDefault(); return; }
    const forMenu = this._forMenu;
    if (this.tool === 'select') this._forMenu = false;

    // A press on the canvas gives it focus, so the keyboard shortcuts act on
    // what was just clicked. This has to be explicit: selecting anything calls
    // renderer.render(), which rebuilds the element under the press, and some
    // paths (the label pill, the reshape handles) preventDefault to suppress
    // text selection while dragging. Either one stops the browser from moving
    // focus here on its own, which used to leave it on whichever toolbar button
    // was last pressed, where _onKey drops every key it sees.
    if (document.activeElement !== this.svg) this.svg.focus({ preventScroll: true });

    const pt = this.renderer.svgPoint(e.clientX, e.clientY);

    // Check for a label-pill drag (walk up from target looking for conn-label-g).
    if (this.tool === 'select') {
      let el = e.target;
      while (el && el !== this.svg) {
        if (el.classList && el.classList.contains('conn-label-g')) {
          const connId = el.dataset.connId;
          const conn = this.diagram.connections.get(connId);
          if (conn) {
            this._labelDrag = { connId };
            this._setSelection([], connId, 'conn');
            e.preventDefault();
            return;
          }
        }
        el = el.parentElement;
      }
    }

    // Fold and Open are drawn over everything, so they are tested first.
    if (this.tool === 'select') {
      const id = this.renderer.foldButtonAt(pt.x, pt.y);
      if (id && this.onFold) { this.onFold(id); e.preventDefault(); return; }
    }

    // Check for a connection reshape-handle drag before the normal hit test.
    if (this.tool === 'select') {
      const selId = this.renderer.selectedId;
      if (selId && this.diagram.connections.has(selId)) {
        const handles = this.renderer.getConnHandles(selId);
        if (handles.length) {
          const r = this.renderer.canvasRect();
          const sx = e.clientX - r.left, sy = e.clientY - r.top;
          const sc = this.renderer._scale, px = this.renderer._panX, py = this.renderer._panY;
          let best = null, bestD = 14;
          for (const h of handles) {
            const d = Math.hypot(sx - (h.x * sc + px), sy - (h.y * sc + py));
            if (d <= bestD) { bestD = d; best = h; }
          }
          if (best) {
            const conn = this.diagram.connections.get(selId);
            const srcNode = this.diagram.nodes.get(conn.sourceId);
            const tgtNode = this.diagram.nodes.get(conn.targetId);
            this._connHandleDrag = {
              connId: selId, kind: best.kind, segIndex: best.segIndex,
              startX: e.clientX, startY: e.clientY,
              origCpDx: conn.cpDx || 0, origCpDy: conn.cpDy || 0,
              base: best.kind === 'ortho' ? orthoCenterPoints(conn, srcNode, tgtNode) : null,
            };
            e.preventDefault();
            return;
          }
        }
      }
    }

    // Check for a resize-handle drag on the selected group / note / chart.
    if (this.tool === 'select') {
      const selId = this.renderer.selectedId;
      const type = this.diagram.groups.has(selId) ? 'group'
        : this.diagram.charts.has(selId) ? 'chart'
        : this.diagram.notes.has(selId) ? 'note' : null;
      if (type) {
        const item = this.diagram.groups.get(selId) || this.diagram.charts.get(selId) || this.diagram.notes.get(selId);
        const handles = this.renderer.getResizeHandles(selId);
        const r = this.renderer.canvasRect();
        const sx = e.clientX - r.left, sy = e.clientY - r.top;
        const sc = this.renderer._scale, px = this.renderer._panX, py = this.renderer._panY;
        let best = null, bestD = 14;
        for (const h of handles) {
          const d = Math.hypot(sx - (h.x * sc + px), sy - (h.y * sc + py));
          if (d <= bestD) { bestD = d; best = h; }
        }
        if (best) {
          this._resizeDrag = {
            type, id: selId, corner: best.corner,
            origX: item.x, origY: item.y, origW: item.w, origH: item.h,
            startX: e.clientX, startY: e.clientY, moved: false,
          };
          e.preventDefault();
          return;
        }
      }
    }

    const hit = this.renderer.hitTest(pt.x, pt.y);

    if (this.tool === 'select') {
      if (hit && hit.type === 'node') {
        if (e.shiftKey) {
          // Toggle this node in/out of the selection (no drag).
          if (this.selection.has(hit.id)) this.selection.delete(hit.id);
          else this.selection.add(hit.id);
          this._setSelection([...this.selection], null, 'node');
          return;
        }
        // Clicking an unselected node selects just it; clicking one already in
        // the selection keeps the group (so you can drag them all).
        // One that was only selected for its menu is clicked now.
        if (!this.selection.has(hit.id) || (forMenu && this.selection.size === 1)) this._setSelection([hit.id], hit.id, 'node');
        if (this.selection.size === 1) this.onPick?.(hit.id);   // also one that was selected already
        this._dragSourceNodeId = hit.id;
        this._startGroupDrag(e);
      } else if (hit && hit.type === 'conn') {
        this._setSelection([], hit.id, 'conn');
      } else if (hit && hit.type === 'note') {
        const note = this.diagram.notes.get(hit.id);
        if (note) {
          this._setSelection([], hit.id, 'note');
          this._specialDrag = { type: 'note', id: hit.id, origX: note.x, origY: note.y, startX: e.clientX, startY: e.clientY, moved: false };
        }
      } else if (hit && hit.type === 'chart') {
        const chart = this.diagram.charts.get(hit.id);
        if (chart) {
          this._setSelection([], hit.id, 'chart');
          this._specialDrag = { type: 'chart', id: hit.id, origX: chart.x, origY: chart.y, startX: e.clientX, startY: e.clientY, moved: false };
        }
      } else if (hit && hit.type === 'group') {
        const grp = this.diagram.groups.get(hit.id);
        if (grp) {
          this._setSelection([], hit.id, 'group');
          // Collect nodes inside the group for co-movement.
          const nodeItems = this.renderer.carriedBy(grp).map(n => ({ nodeId: n.id, origX: n.x, origY: n.y }));
          this._specialDrag = { type: 'group', id: hit.id, origX: grp.x, origY: grp.y, nodeItems, startX: e.clientX, startY: e.clientY, moved: false };
        }
      } else {
        // Empty canvas: begin a marquee (extends selection when Shift held).
        if (!e.shiftKey) this._setSelection([], null, null);
        this._marquee = { x0: pt.x, y0: pt.y, cur: null, add: e.shiftKey, base: new Set(this.selection) };
      }
    } else if (this.tool === 'place-group') {
      const sn = this._snapPt(pt.x, pt.y);
      this._groupPlaceDrag = { x0: sn.x, y0: sn.y };
    } else if (this.tool === 'place-note') {
      const sn = this._snapPt(pt.x, pt.y);
      const note = this.diagram.addNote(new MNote(sn.x, sn.y));
      this.renderer.render();
      this._select(note.id, 'note');
      this._changed();
      if (this.autoRevert) { this.setTool('select'); if (this.onToolChange) this.onToolChange('select'); }
    } else if (this.tool === 'place-chart') {
      const sn = this._snapPt(pt.x, pt.y);
      const chart = this.diagram.addChart(new MChart(sn.x, sn.y));
      this.renderer.render();
      this._select(chart.id, 'chart');
      this._changed();
      if (this.autoRevert) { this.setTool('select'); if (this.onToolChange) this.onToolChange('select'); }
    } else if (this.tool.startsWith('place-')) {
      const type = this.tool.replace('place-', '');
      const sn = this._snapPt(pt.x, pt.y);
      const node = this.diagram.addNode(new MNode(type, sn.x, sn.y));
      this.renderer.render();
      this._select(node.id, 'node');
      this._changed();
      // Optional: snap back to the Select tool after placing one node.
      if (this.autoRevert) {
        this.setTool('select');
        if (this.onToolChange) this.onToolChange('select');
      }
    } else if (this.tool === 'connect-resource' || this.tool === 'connect-state') {
      const connType = this.tool === 'connect-state' ? ConnectionType.STATE : ConnectionType.RESOURCE;
      if (this._hintFolded(hit && hit.type === 'group' && hit.id)) return;
      if (!this._connecting) {
        if (hit && hit.type === 'node') {
          this._connecting = { sourceId: hit.id, type: connType };
        }
      } else {
        // State connections may target their own source (e.g. a pool applying
        // interest/decay to itself via a modifier); resource self-loops are not.
        const allowSelf = this._connecting.type === ConnectionType.STATE;
        if (hit && hit.type === 'node' && (hit.id !== this._connecting.sourceId || allowSelf)) {
          const conn = this.diagram.addConnection(
            new MConnection(this._connecting.sourceId, hit.id, this._connecting.type)
          );
          this._connecting = null;
          this.renderer.clearTemp();
          this.renderer.render();
          this._select(conn.id, 'conn');
          this._changed();
        } else if (!hit) {
          this._connecting = null;
          this.renderer.clearTemp();
        }
      }
    } else if (this.tool === 'delete') {
      if (hit) {
        if (hit.type === 'node') this.diagram.removeNode(hit.id);
        else if (hit.type === 'conn') this.diagram.removeConnection(hit.id);
        else if (hit.type === 'group') this.diagram.removeGroup(hit.id);
        else if (hit.type === 'note') this.diagram.removeNote(hit.id);
        else if (hit.type === 'chart') this.diagram.removeChart(hit.id);
        this._select(null, null);
        this.renderer.render();
        this._changed();
      }
    }
  }

  // A wire needs a node, and a folded group has put its nodes away. Says so.
  _hintFolded(id) {
    const g = id && this.diagram.groups.get(id);
    if (!g || !this.renderer.isFolded(g)) return false;
    if (this.onHint) this.onHint(`Open ${g.label || 'the group'} first to connect a node in it.`);
    return true;
  }

  // Begin dragging every currently-selected node as a group.
  _startGroupDrag(e) {
    const items = [];
    for (const id of this.selection) {
      const n = this.diagram.nodes.get(id);
      if (n) items.push({ nodeId: id, origX: n.x, origY: n.y });
    }
    this._drag = { items, startX: e.clientX, startY: e.clientY };
    this._dragMoved = false;
  }

  _onMove(e) {
    if (this._panDrag) {
      const dx = e.clientX - this._panDrag.startX;
      const dy = e.clientY - this._panDrag.startY;
      this.renderer.setPan(this._panDrag.panX + dx, this._panDrag.panY + dy);
      return;
    }

    if (this._labelDrag) {
      const conn = this.diagram.connections.get(this._labelDrag.connId);
      if (conn) {
        const src = this.diagram.nodes.get(conn.sourceId);
        const tgt = this.diagram.nodes.get(conn.targetId);
        if (src && tgt && src.id !== tgt.id) {
          const pt = this.renderer.svgPoint(e.clientX, e.clientY);
          conn.labelT = this._projLabelT(conn, src, tgt, pt.x, pt.y);
          this.renderer.renderItems([], [conn.id]);
        }
      }
      return;
    }

    if (this._connHandleDrag) {
      const s = this.renderer._scale || 1;
      const dx = (e.clientX - this._connHandleDrag.startX) / s;
      const dy = (e.clientY - this._connHandleDrag.startY) / s;
      const conn = this.diagram.connections.get(this._connHandleDrag.connId);
      if (conn) {
        if (this._connHandleDrag.kind === 'cp') {
          conn.cpDx = this._connHandleDrag.origCpDx + dx;
          conn.cpDy = this._connHandleDrag.origCpDy + dy;
        } else if (this._connHandleDrag.kind === 'ortho') {
          orthoDragSegment(conn, this._connHandleDrag.base, this._connHandleDrag.segIndex, dx, dy);
        }
        this.renderer.renderItems([], [conn.id]);
      }
      return;
    }

    if (this._resizeDrag) {
      const s = this.renderer._scale || 1;
      const dx = (e.clientX - this._resizeDrag.startX) / s;
      const dy = (e.clientY - this._resizeDrag.startY) / s;
      this._applyResize(this._resizeDrag, dx, dy);
      this._resizeDrag.moved = true;
      this.renderer.requestRender();
      return;
    }

    if (this._specialDrag) {
      const s = this.renderer._scale || 1;
      const dx = (e.clientX - this._specialDrag.startX) / s;
      const dy = (e.clientY - this._specialDrag.startY) / s;
      if (this._specialDrag.type === 'note') {
        const note = this.diagram.notes.get(this._specialDrag.id);
        if (note) {
          const sn = this._snapPt(this._specialDrag.origX + dx, this._specialDrag.origY + dy);
          note.x = sn.x; note.y = sn.y;
        }
      } else if (this._specialDrag.type === 'chart') {
        const chart = this.diagram.charts.get(this._specialDrag.id);
        if (chart) {
          const sn = this._snapPt(this._specialDrag.origX + dx, this._specialDrag.origY + dy);
          chart.x = sn.x; chart.y = sn.y;
        }
      } else if (this._specialDrag.type === 'group') {
        const grp = this.diagram.groups.get(this._specialDrag.id);
        if (grp) {
          const sn = this._snapPt(this._specialDrag.origX + dx, this._specialDrag.origY + dy);
          grp.x = sn.x; grp.y = sn.y;
          const folded = this.renderer.isFolded(grp);
          for (const it of this._specialDrag.nodeItems) {
            const n = this.diagram.nodes.get(it.nodeId) || this.diagram.groups.get(it.nodeId);
            if (n) {
              // Out of sight, they move exactly as their frame does. Snapping each would shift them inside it.
              const nsn = folded ? { x: it.origX + sn.x - this._specialDrag.origX, y: it.origY + sn.y - this._specialDrag.origY } : this._snapPt(it.origX + dx, it.origY + dy);
              n.x = nsn.x; n.y = nsn.y;
            }
          }
        }
      }
      this._specialDrag.moved = true;
      this.renderer.requestRender();
      return;
    }

    if (this._groupPlaceDrag) {
      const pt = this.renderer.svgPoint(e.clientX, e.clientY);
      this.renderer.setGroupPreview(this._groupPlaceDrag.x0, this._groupPlaceDrag.y0, pt.x, pt.y);
      return;
    }

    if (this._drag) {
      const s = this.renderer._scale || 1;
      const dx = (e.clientX - this._drag.startX) / s;
      const dy = (e.clientY - this._drag.startY) / s;
      for (const it of this._drag.items) {
        const n = this.diagram.nodes.get(it.nodeId);
        if (n) {
          const sn = this._snapPt(it.origX + dx, it.origY + dy);
          n.x = sn.x; n.y = sn.y;
        }
      }
      this._dragMoved = true;
      // Only the dragged nodes and their connections move.
      this.renderer.renderItems(this._drag.items.map(it => it.nodeId));
      return;
    }

    if (this._marquee) {
      const pt = this.renderer.svgPoint(e.clientX, e.clientY);
      this._marquee.cur = pt;
      this.renderer.setMarquee(this._marquee.x0, this._marquee.y0, pt.x, pt.y);
      const ids = this.renderer.nodesInRect(this._marquee.x0, this._marquee.y0, pt.x, pt.y);
      const set = this._marquee.add ? new Set([...this._marquee.base, ...ids]) : new Set(ids);
      this.renderer.selectedIds = set; // live preview
      this.renderer.requestRender();
      return;
    }

    // Temp connection line + target-hover ring while a connect tool is active.
    // The hover ring gives a visual affordance: "clicking this node creates a connection."
    if (this.tool === 'connect-resource' || this.tool === 'connect-state') {
      const pt = this.renderer.svgPoint(e.clientX, e.clientY);
      const hit = this.renderer.hitTest(pt.x, pt.y);
      const hoverNodeId = hit?.type === 'node' ? hit.id : null;
      if (this._connecting) {
        const src = this.diagram.nodes.get(this._connecting.sourceId);
        this.renderer.setTempConn(src.x, src.y, pt.x, pt.y, this._connecting.type);
      } else this.renderer.clearTemp();
      this.renderer.setConnectHover(hoverNodeId,
        this._connecting?.type ?? (this.tool === 'connect-state' ? ConnectionType.STATE : ConnectionType.RESOURCE));
    } else {
      this.renderer.setConnectHover(null);
    }
  }

  _onUp(e) {
    if (e.button > 1) return;   // the right one opens the menu, and finishes nothing
    if (this._panDrag) { this._panDrag = null; this._restoreCursor(); return; }

    if (this._labelDrag) {
      this._labelDrag = null;
      this._changed();
      return;
    }

    if (this._connHandleDrag) {
      this._connHandleDrag = null;
      this._changed();
      return;
    }

    if (this._drag) {
      const moved = this._dragMoved;
      const srcId = this._dragSourceNodeId;
      const dist = Math.hypot(e.clientX - this._drag.startX, e.clientY - this._drag.startY);
      this._drag = null;
      this._dragMoved = false;
      this._dragSourceNodeId = null;
      if (moved) {
        this._changed();  // commit the move as one undo step
        // Hint if drag ended over a different node (user may have expected a connection).
        if (srcId && this.onHint) {
          const pt = this.renderer.svgPoint(e.clientX, e.clientY);
          const hit = this.renderer.hitTest(pt.x, pt.y);
          if (hit && hit.type === 'node' && hit.id !== srcId) {
            this.onHint('To connect nodes, press R (resource) or T (state) then click source → target');
          }
        }
      }
      // A click (negligible pointer travel) on an interactive node during a run
      // fires it. Gating on travel — not just the moved flag, which flips on a
      // single pixel — means a tiny jitter still counts as a click while a real
      // drag-to-reposition does not fire a stray shot.
      if (this.engine.running && srcId && dist < 5) {
        const node = this.diagram.nodes.get(srcId);
        if (node && node.activation === ActivationMode.INTERACTIVE) this._fireByHand(node);
      }
      return;
    }

    if (this._resizeDrag) {
      const moved = this._resizeDrag.moved;
      this._resizeDrag = null;
      if (moved) this._changed();
      return;
    }

    if (this._specialDrag) {
      const moved = this._specialDrag.moved;
      this._specialDrag = null;
      if (moved) this._changed();
      return;
    }

    if (this._groupPlaceDrag) {
      const gd = this._groupPlaceDrag;
      this._groupPlaceDrag = null;
      this.renderer.clearTemp();
      const pt = this.renderer.svgPoint(e.clientX, e.clientY);
      const sn = this._snapPt(pt.x, pt.y);
      const x = Math.min(gd.x0, sn.x), y = Math.min(gd.y0, sn.y);
      const w = Math.abs(sn.x - gd.x0), h = Math.abs(sn.y - gd.y0);
      if (w >= 20 && h >= 20) {
        const grp = this.diagram.addGroup(new MGroup(x, y, w, h));
        this.renderer.render();
        this._select(grp.id, 'group');
        this._changed();
        if (this.autoRevert) { this.setTool('select'); if (this.onToolChange) this.onToolChange('select'); }
      }
      return;
    }

    if (this._marquee) {
      const m = this._marquee;
      this._marquee = null;
      this.renderer.clearMarquee();
      const cur = m.cur || { x: m.x0, y: m.y0 };
      const ids = this.renderer.nodesInRect(m.x0, m.y0, cur.x, cur.y);
      const set = m.add ? new Set([...m.base, ...ids]) : new Set(ids);
      this._setSelection([...set], set.size === 1 ? [...set][0] : null, 'node');
      return;
    }

    // Drag-to-connect: started a connection on a node and released over a
    // different node. (Click-to-click still works via _onDown.)
    if (this._connecting) {
      const pt = this.renderer.svgPoint(e.clientX, e.clientY);
      const hit = this.renderer.hitTest(pt.x, pt.y);
      if (hit && hit.type === 'node' && hit.id !== this._connecting.sourceId) {
        const conn = this.diagram.addConnection(
          new MConnection(this._connecting.sourceId, hit.id, this._connecting.type)
        );
        this._connecting = null;
        this.renderer.clearTemp();
        this.renderer.render();
        this._select(conn.id, 'conn');
        this._changed();
      } else if (hit && this._hintFolded(hit.type === 'group' && hit.id)) {
        this._connecting = null;
        this.renderer.clearTemp();
      } else if (!hit) {
        // Drag released on empty canvas: cancel the pending connection so no
        // rubber-band line is left dangling. (Releasing on the source node
        // keeps it armed for click-to-click connecting.)
        this._connecting = null;
        this.renderer.clearTemp();
      }
    }
  }

  _onDbl(e) {
    const pt = this.renderer.svgPoint(e.clientX, e.clientY);
    if (this.tool === 'select' && (this.renderer.markAt(pt.x, pt.y) || this.trialAt?.(pt, e.target))) return;   // two clicks on a mark, not on the node under it
    const hit = this.renderer.hitTest(pt.x, pt.y);
    if (hit && hit.type === 'node') {
      const node = this.diagram.nodes.get(hit.id);
      if (!node) return;
      // During a run, each click already fires an interactive node (see _onUp),
      // so a double-click is just two fires — don't pop the label editor in the
      // middle of play. Rename a running node from the properties panel instead.
      if (this.engine.running && node.activation === ActivationMode.INTERACTIVE) return;
      this._editNodeLabel(node);
    } else if (hit && hit.type === 'conn') {
      // Double-click a connection to reset its shape to default, if all of it is in sight.
      const conn = this.diagram.connections.get(hit.id);
      if (conn && !this.renderer.isCut(conn)) {
        conn.cpDx = 0; conn.cpDy = 0; conn.bendPct = 0.5; conn.waypoints = [];
        this.renderer.render(); this._changed();
      }
    } else if (hit && hit.type === 'group' && this.onFold && this.renderer.isFolded(this.diagram.groups.get(hit.id))) {
      this.onFold(hit.id);
    }
  }

  // Inline label editing: float an HTML input over the node's label so you can
  // rename without opening the properties panel. Commits on Enter/blur, cancels
  // on Escape. Positioned in viewport coords (the input lives on document.body),
  // so it survives canvas re-renders and ignores any scrolling container.
  _editNodeLabel(node) {
    if (this._labelEditEl) this._labelEditEl.remove();

    const r = this.renderer;
    const rect = this.renderer.canvasRect();
    const scale = r._scale;
    // The node's label text sits at local (0, 50) within the node group.
    const cx = rect.left + r._panX + node.x * scale;
    const cy = rect.top + r._panY + (node.y + 50) * scale;
    const width = Math.max(80, 130 * scale);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'node-label-edit';
    input.value = node.label || '';
    input.setAttribute('aria-label', 'Node label');
    input.style.left = `${cx - width / 2}px`;
    input.style.top = `${cy}px`;
    input.style.width = `${width}px`;
    input.style.fontSize = `${Math.max(10, Math.round(13 * scale))}px`;
    document.body.appendChild(input);
    this._labelEditEl = input;

    let done = false;
    const commit = (save) => {
      if (done) return;
      done = true;
      input.remove();
      if (this._labelEditEl === input) this._labelEditEl = null;
      if (save) {
        const v = input.value.trim();
        if (v !== node.label) {
          node.label = v;
          this.renderer.render();
          this._changed();
          // Refresh the properties panel if this node is selected.
          if (this.onSelect && this.selection.has(node.id)) {
            this.onSelect(node.id, 'node', this.selection.size);
          }
        }
      }
    };

    input.addEventListener('keydown', (e) => {
      e.stopPropagation(); // keep canvas shortcuts (Delete, tool keys) from firing
      if (e.key === 'Enter') { e.preventDefault(); commit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); commit(false); }
    });
    input.addEventListener('blur', () => commit(true));

    input.focus();
    input.select();
  }

  // Right-click opens a context menu (the app builds and positions it). The
  // editor's job is to settle the selection so the menu acts on the right thing,
  // then hand off the target descriptor and screen coordinates.
  _onRightClick(e) {
    // A menu opened in the middle of a drag would keep its release, and leave the drag stuck. Only
    // while the left or middle button is held: Ctrl and a click is how a Mac asks for the menu.
    if (this._gestureActive() && (e.buttons & 5) && !e.ctrlKey) return;
    const pt = this.renderer.svgPoint(e.clientX, e.clientY);
    const hit = this.renderer.hitTest(pt.x, pt.y);
    let ctx;
    this._byMenu = this._forMenu = true;   // App: this selects, and turns nothing
    if (hit && hit.type === 'node') {
      // Right-clicking a node outside the current multi-selection selects just
      // it; clicking inside an existing selection keeps the whole group.
      if (!this.selection.has(hit.id)) this._setSelection([hit.id], hit.id, 'node');
      ctx = { kind: 'node', id: hit.id, count: this.selection.size };
    } else if (hit) {
      // A connection, group, note or chart — select it so the menu targets it.
      this._select(hit.id, hit.type);
      ctx = { kind: 'element', id: hit.id, type: hit.type };
    } else {
      ctx = { kind: 'canvas', pt };
    }
    this._byMenu = false;
    if (this.onContextMenu) this.onContextMenu(ctx, e.clientX, e.clientY);
  }

  _onWheel(e) {
    e.preventDefault();
    // Shift+wheel pans horizontally (handy on a vertical-only mouse wheel);
    // a plain wheel zooms toward the cursor. Pan also via space/middle/alt-drag.
    if (e.shiftKey) {
      const amt = e.deltaY || e.deltaX;
      this.renderer.setPan(this.renderer._panX - amt, this.renderer._panY);
      return;
    }
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    this.renderer.zoomBy(factor, e.clientX, e.clientY);
  }

  // ── Touch (mobile) ──────────────────────────────────────────────────────────

  // Wrap a Touch into a mouse-event-like object the mouse handlers understand.
  _touchShim(t, e) {
    return {
      button: 0, altKey: false, shiftKey: false,
      clientX: t.clientX, clientY: t.clientY,
      preventDefault: () => { if (e.cancelable) e.preventDefault(); },
    };
  }

  _pinchState(e) {
    const a = e.touches[0], b = e.touches[1];
    return {
      dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
      cx: (a.clientX + b.clientX) / 2,
      cy: (a.clientY + b.clientY) / 2,
    };
  }

  _onTouchStart(e) {
    if (e.touches.length === 1) {
      this._touchMode = 'single';
      this._touchEl = e.target;
      this._onDown(this._touchShim(e.touches[0], e));
    } else if (e.touches.length === 2) {
      // Two fingers: pinch-zoom / pan. End what the first one was doing.
      this._touchMode = 'pinch';
      this.endGesture();
      this._pinch = this._pinchState(e);
    }
    if (e.cancelable) e.preventDefault();
  }

  _onTouchMove(e) {
    if (this._touchMode === 'pinch' && e.touches.length === 2) {
      const cur = this._pinchState(e);
      const prev = this._pinch || cur;
      this.renderer.zoomBy(cur.dist / (prev.dist || 1), prev.cx, prev.cy);
      this.renderer.setPan(this.renderer._panX + (cur.cx - prev.cx),
                           this.renderer._panY + (cur.cy - prev.cy));
      this._pinch = cur;
    } else if (this._touchMode === 'single' && e.touches.length === 1) {
      this._onMove(this._touchShim(e.touches[0], e));
    }
    if (e.cancelable) e.preventDefault();
  }

  _onTouchEnd(e) {
    if (this._touchMode === 'single') {
      const t = e.changedTouches[0];
      if (t) this._onUp(this._touchShim(t, e));
    }
    if (e.touches.length === 0) { this._touchMode = null; this._pinch = null; }
    if (e.cancelable) e.preventDefault();
  }

  // ── Keyboard operation of the canvas ────────────────────────────────────────
  // The canvas is role="application" and a tab stop, which promises assistive
  // tech that it handles keys itself, but nothing was bound to it: every
  // existing shortcut (Delete, the arrow nudge, Escape) needs a selection, and
  // a selection could only be made with a mouse. Tab walks the items, Enter
  // acts with the current tool, and the rest of the editor works as it already
  // did once something is selected.

  _canvasFocused() { return document.activeElement === this.svg; }

  // Everything Tab can land on, in reading order, so Tab walks the diagram
  // roughly the way it is laid out rather than in creation order. Nodes alone
  // left connections, notes, groups and charts unreachable without a mouse.
  // Each entry carries the point it sorts by and recentres on: a node's own
  // centre, a connection's midpoint, a box's centre.
  _itemsInReadingOrder() {
    const d = this.diagram, items = [], r = this.renderer;
    for (const n of d.nodes.values()) if (!r.isHidden(n.id)) items.push({ item: n, kind: 'node', x: n.x, y: n.y });
    for (const c of d.connections.values()) {
      const a = d.nodes.get(c.sourceId), b = d.nodes.get(c.targetId);
      if (r.isCut(c)) { const pts = r.connPolyline(c.id); if (pts) items.push({ item: c, kind: 'conn', ...pts[pts.length >> 1] }); }
      else if (a && b) items.push({ item: c, kind: 'conn', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
    for (const [map, kind] of [[d.notes, 'note'], [d.groups, 'group'], [d.charts, 'chart']])
      for (const it of map.values()) if (!r.isUnder(it.id)) items.push({ item: it, kind, x: it.x + it.w / 2, y: it.y + it.h / 2 });
    return items.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  }

  // A short spoken name for any canvas item: "pool Gold", "resource
  // connection, Gold to Wood", "note Read me".
  _describeItem(item, kind) {
    if (kind === 'node') return `${item.type} ${item.label || item.type}`;
    if (kind === 'conn') {
      const name = id => { const n = this.diagram.nodes.get(id); return n ? (n.label || n.type) : 'unknown'; };
      return `${item.type} connection${item.label ? ' ' + item.label : ''}, ${name(item.sourceId)} to ${name(item.targetId)}`;
    }
    if (kind === 'group' && this.renderer.isFolded(item)) {
      const s = this.renderer.foldReadout(item);
      return `group ${item.label || 'group'}, folded, ${s.count}, ${s.name} ${s.value}${s.stuck ? ', ' + s.stuck : ''}`;
    }
    if (kind === 'note') return `note ${String(item.text || '').trim().slice(0, 60) || '(empty)'}`;
    return `${kind} ${item.label || kind}`;
  }

  // Route a spoken message to the host's live region (App._announce, which
  // also clears it again so stale text does not linger).
  _say(msg) {
    if (this.onAnnounce) this.onAnnounce(msg);
    else { const live = document.getElementById('canvas-live'); if (live) live.textContent = msg; }
  }

  // Select a node from the keyboard and make sure it can actually be seen.
  // Only pans when the node is outside the viewport: recentring on every step
  // would make the whole diagram lurch while tabbing between visible nodes.
  // Say what the keyboard just landed on. Selection moves inside the SVG, so
  // DOM focus never moves and assistive technology is told nothing at all:
  // tabbing through a diagram was completely silent. The properties panel does
  // repaint, but it is not focused and not a live region.
  _announceSelection(entry, index, total) {
    if (!entry) return;
    const parts = [this._describeItem(entry.item, entry.kind)];
    if (entry.kind === 'node' && isFinite(entry.item.chartValue)) parts.push(String(entry.item.chartValue));
    parts.push(`${index + 1} of ${total}`);
    this._say(parts.join(', '));
  }

  _keyboardGoTo(entry, order = this._itemsInReadingOrder()) {
    if (!entry) return;
    this._announceSelection(entry, order.findIndex(e => e.item.id === entry.item.id), order.length);
    this._byKeys = true;   // App: looked at, not picked
    this._select(entry.item.id, entry.kind);
    this._byKeys = false;
    const r = this.renderer.canvasRect();
    const sx = entry.x * this.renderer._scale + this.renderer._panX;
    const sy = entry.y * this.renderer._scale + this.renderer._panY;
    const m = 60;
    if (sx < m || sy < m || sx > r.width - m || sy > r.height - m) {
      this.renderer.centerOn(entry.x, entry.y);
    }
    this.renderer.render();
  }

  _fireByHand(node) {
    this.renderer.tap(node.id);
    const e = this.engine;
    const outs = node.type === NodeType.SOURCE && !node.limited && this.onReceipt
      ? this.diagram.outgoing(node.id).filter(c => c.type === ConnectionType.RESOURCE) : [];
    // Read the actual request and transfer, never evaluate a random rate twice.
    const previous = e.why;
    if (outs.length === 1 && !previous) e.why = new Map();
    try {
      const before = node.chooseOne && e.choiceAt(node.id);
      const transfers = e.fireInteractive(node.id);
      if (node.chooseOne && this.onReceipt && !this.diagram.outgoing(node.id).some(c => c.type === ConnectionType.RESOURCE)) {
        const pick = e.choiceAt(node.id);
        const current = pick !== before ? pick : null;
        this.onReceipt(node, this.diagram.nodes.get(current?.target), { why: 'choice', pick: current }, 0, e.moves.at(-1).clicks);
        return;
      }
      if (outs.length !== 1 || !transfers) return;
      const wire = outs[0], target = this.diagram.nodes.get(wire.targetId);
      const reason = e.why.get(wire.id);
      if (!target || !['sent', 'room'].includes(reason?.why) || !(reason.need > 0)) return;
      const sent = transfers.reduce((n, t) => t.connId === wire.id ? n + t.amount : n, 0);
      this.onReceipt(node, target, reason, sent, e.moves.at(-1).clicks, wire.chance);
    } finally {
      e.why = previous;
    }
  }

  // Enter is "do the current tool here", the keyboard's stand-in for a click.
  _keyboardActivate() {
    const tool = this.tool;
    const selected = this.renderer.selectedId
      && this.diagram.nodes.get(this.renderer.selectedId);

    if (tool.startsWith('place-')) {
      // No pointer to place under, so drop it in the middle of what is on
      // screen, which is where the eye already is.
      const r = this.renderer.canvasRect();
      const pt = this.renderer.svgPoint(r.left + r.width / 2, r.top + r.height / 2);
      const sn = this._snapPt(pt.x, pt.y);
      let placed = null, kind = 'node';
      if (tool === 'place-note') { placed = this.diagram.addNote(new MNote(sn.x, sn.y)); kind = 'note'; }
      else if (tool === 'place-chart') { placed = this.diagram.addChart(new MChart(sn.x, sn.y)); kind = 'chart'; }
      else if (tool === 'place-group') { placed = this.diagram.addGroup(new MGroup(sn.x, sn.y, 220, 160)); kind = 'group'; }
      else placed = this.diagram.addNode(new MNode(tool.replace('place-', ''), sn.x, sn.y));
      this.renderer.render();
      this._select(placed.id, kind);
      this._changed();
      this._say(`Added ${kind === 'node' ? placed.type : kind}`);
      if (this.autoRevert) { this.setTool('select'); if (this.onToolChange) this.onToolChange('select'); }
      return true;
    }

    if (tool === 'connect-resource' || tool === 'connect-state') {
      if (this._hintFolded(this.renderer.selectedId)) return true;
      if (!selected) { if (this.onHint) this.onHint('Tab to a node first, then press Enter to start the connection.'); return true; }
      const connType = tool === 'connect-state' ? ConnectionType.STATE : ConnectionType.RESOURCE;
      if (!this._connecting) {
        this._connecting = { sourceId: selected.id, type: connType };
        if (this.onHint) this.onHint(`Connecting from ${selected.label || selected.type}. Tab to the target, then press Enter.`);
        return true;
      }
      // State connections may target their own source (a pool applying decay
      // to itself, say); resource self-loops are not allowed, same as a drag.
      const allowSelf = this._connecting.type === ConnectionType.STATE;
      if (selected.id !== this._connecting.sourceId || allowSelf) {
        const conn = this.diagram.addConnection(
          new MConnection(this._connecting.sourceId, selected.id, this._connecting.type)
        );
        this._connecting = null;
        this.renderer.clearTemp();
        this.renderer.render();
        this._select(conn.id, 'conn');
        this._changed();
      } else if (this.onHint) {
        this.onHint('A resource connection cannot loop back to its own source.');
      }
      return true;
    }

    // Select tool: mirror what a click does mid-run, which is to fire an
    // interactive node (see the click path in _onUp).
    if (selected && this.engine.running && selected.activation === ActivationMode.INTERACTIVE) {
      this._fireByHand(selected);
      return true;
    }
    return false;
  }

  _onKey(e) {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'SUMMARY' || e.target.isContentEditable) return;
    // A dialog is up: Delete and the pan/space gesture must not reach the
    // canvas behind it. The host decides what counts as modal.
    if (this.isKeyboardBlocked && this.isKeyboardBlocked()) return;

    // Tab and Enter are only claimed while the canvas itself holds focus, so
    // the rest of the page keeps ordinary tab traversal. Escape clears the
    // selection, and the next Tab then leaves the canvas normally, so this is
    // never a keyboard trap.
    const order = this._canvasFocused() && e.key === 'Tab' ? this._itemsInReadingOrder() : null;
    if (order && order.length) {
      // Arriving from before the canvas starts the walk from the top, even with
      // an item still selected from an earlier visit.
      const fresh = this._tabFresh;
      this._tabFresh = false;
      let at = order.findIndex(it => it.item.id === this.renderer.selectedId);
      if (fresh && !e.shiftKey) at = -1;
      if (at === -1 && e.shiftKey) return;      // nothing selected: Shift+Tab leaves
      // Both ends release. Backward from the first item clears the selection
      // and lets the browser move on. Forward past the last keeps it and hands
      // focus to its properties: clearing it there sent Tab into the diagram's
      // Simulation fields, the one place the user was not heading.
      if (at === order.length - 1 && !e.shiftKey) {
        if (this.onFocusProps && this.onFocusProps()) e.preventDefault();
        return;
      }
      if (at === 0 && e.shiftKey) { this._select(null, null); this.renderer.render(); return; }
      e.preventDefault();
      const next = at === -1 ? 0 : at + (e.shiftKey ? -1 : 1);
      this._keyboardGoTo(order[Math.max(0, Math.min(order.length - 1, next))], order);
      return;
    }
    if (this._canvasFocused() && e.key === 'Enter') {
      // Held down it goes on firing an interactive node, but a tool acts once.
      if (e.repeat && !(this.tool === 'select' && this.engine.running)) { e.preventDefault(); return; }
      if (this._keyboardActivate()) { e.preventDefault(); return; }
    }
    // Enter (when it has nothing else to do) or F6 moves into the selected
    // item's properties; Escape or F6 there comes back (App wires that half).
    if (this._canvasFocused() && (e.key === 'F6' || e.key === 'Enter') && this.renderer.selectedId && this.onFocusProps) {
      if (this.onFocusProps()) { e.preventDefault(); return; }
    }
    // Hold Space to pan the canvas from anywhere (released in _onKeyUp).
    if (e.code === 'Space') {
      if (!this._spaceDown) { this._spaceDown = true; this._restoreCursor(); }
      e.preventDefault();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (this.selection.size) {
        const one = this.selection.size === 1 && this.diagram.nodes.get([...this.selection][0]);
        const said = one ? `Deleted ${this._describeItem(one, 'node')}` : `Deleted ${this.selection.size} nodes`;
        for (const id of this.selection) this.diagram.removeNode(id);
        this._select(null, null);
        this.renderer.render();
        this._changed();
        this._say(said);
      } else if (this.renderer.selectedId) {
        const id = this.renderer.selectedId, d = this.diagram;
        const kind = d.connections.has(id) ? 'conn' : d.groups.has(id) ? 'group'
          : d.notes.has(id) ? 'note' : d.charts.has(id) ? 'chart' : null;
        if (kind) {
          const kept = kind === 'group' && this.renderer.isFolded(d.groups.get(id)) ? d.groupMembers(d.groups.get(id)).length : 0;
          const said = kept ? `Deleted group ${d.groups.get(id).label || ''}, ${kept} node${kept === 1 ? '' : 's'} kept` : `Deleted ${this._describeItem((kind === 'conn' ? d.connections : d[kind + 's']).get(id), kind)}`;
          if (kind === 'conn') d.removeConnection(id);
          else if (kind === 'group') d.removeGroup(id);
          else if (kind === 'note') d.removeNote(id);
          else d.removeChart(id);
          this._select(null, null); this.renderer.render(); this._changed();
          this._say(said);
        }
      }
    }
    if (e.key === 'Escape' && !this.renderer.finding) {   // it closes the search first (App)
      this.endGesture();
      this._select(null, null);
    }
    // Arrow keys nudge the selection (grid step when snap is on, else 4px;
    // Shift = 1px for fine placement). Commit is debounced so holding a key
    // produces a single undo entry.
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      const targets = [];
      if (this.selection.size) {
        for (const id of this.selection) {
          const n = this.diagram.nodes.get(id);
          if (n) targets.push(n);
        }
      } else if (this.renderer.selectedId) {
        const id = this.renderer.selectedId;
        const item = this.diagram.nodes.get(id) || this.diagram.groups.get(id)
          || this.diagram.notes.get(id) || this.diagram.charts.get(id);
        if (item) targets.push(item);
        // What is put away in a folded group goes with it.
        if (this.diagram.groups.has(id) && this.renderer.isFolded(item)) targets.push(...this.renderer.carriedBy(item));
      }
      if (!targets.length) return;
      e.preventDefault();
      const step = e.shiftKey ? 1 : (this._snapEnabled ? this._snapSize : 4);
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      for (const t of targets) { t.x += dx; t.y += dy; }
      this.renderer.render();
      clearTimeout(this._nudgeTimer);
      this._nudgeTimer = setTimeout(() => { this._nudgeTimer = null; this._changed(); }, 400);
    }
  }

  // Commit a nudge that is still inside its coalescing window. Arrow-key moves
  // are batched for 400ms so a held key is one undo step, but anything that
  // reads the undo history has to see the moves the user has already made:
  // with the commit still pending, Ctrl+Z stepped straight past the nudge and
  // undid whatever edit came before it.
  flushPending() {
    if (!this._nudgeTimer) return;
    clearTimeout(this._nudgeTimer);
    this._nudgeTimer = null;
    this._changed();
  }

  _onKeyUp(e) {
    if (e.code === 'Space') {
      // Always clear, even behind a dialog: _onKey may have swallowed the
      // keydown, and a stuck _spaceDown would leave the canvas in pan mode.
      this._spaceDown = false;
      if (!this._panDrag) this._restoreCursor();
    }
  }

  // Thin wrapper kept for existing callers (place/connect/delete/clear).
  _select(id, type) {
    if (type === 'node') this._setSelection([id], id, 'node');
    else if (type === 'conn') this._setSelection([], id, 'conn');
    else if (type === 'group') this._setSelection([], id, 'group');
    else if (type === 'note') this._setSelection([], id, 'note');
    else if (type === 'chart') this._setSelection([], id, 'chart');
    else this._setSelection([], null, null);
  }
}
