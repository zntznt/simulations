// Resource rewiring for private comparisons. The authored diagram never receives these links.
class AppPatch {
  _patchList() {
    const k = this._knob;
    return [...this.diagram.connections.values()].filter(c => c.type === ConnectionType.RESOURCE)
      .concat((k.routes || []).filter(c => c.add));
  }

  _patchSelected(wires = this._patchList()) {
    const k = this._knob;
    return wires.find(x => x.id === k.routeId) || wires.find(x => x.id === k.id) || wires[0];
  }

  _patchValidTarget(from, id) {
    const n = this.diagram.nodes.get(id);
    return !!n && from !== id && ![NodeType.SOURCE, NodeType.REGISTER].includes(n.type);
  }

  _patchSet(routes) {
    const k = this._knob;
    // Captures share this map. Never mutate a remembered comparison in place.
    for (const r of routes) if (!r.add && r.targetId != null && k.routeTargets?.get(r.id) !== r.targetId)
      k.routeTargets = new Map(k.routeTargets).set(r.id,r.targetId);
    k.routes = routes;
    k.routeKey = routes.length ? JSON.stringify(routes) : '';
    k.routeMode = null;
    k.routeSource = null;
    k.cell = k.inspect = k.sample = null;
  }

  _patchEdit(routes, says) {
    const k = this._knob;
    if (JSON.stringify(routes) === JSON.stringify(k.routes || [])) return;
    k.past.push({ routes: k.routes || [], model:k.modelKey, says });
    if (k.past.length > 60) k.past.shift();
    this._patchSet(routes);
    this._refreshKnob();
    this._sayTrail(says);
  }

  _patchRoute(id, targetId) {
    const k = this._knob, c = this._patchList().find(x => x.id === id);
    if (!c || (targetId !== null && !this._patchValidTarget(c.sourceId,targetId))) return;
    const next = (k.routes || []).filter(x => x.id !== id);
    if (c.add) {
      if (targetId !== null) next.push({...c,targetId});
    } else if (targetId !== c.targetId) next.push({id,targetId});
    k.routeId = id;
    if (JSON.stringify(next) === JSON.stringify(k.routes || [])) { k.routeMode = null; this._showPatch(); return; }
    this._patchEdit(next, targetId === null ? 'Cut link' : c.targetId === targetId ? 'Restored link' : 'Redirected link');
  }

  _patchAdd(sourceId,targetId,rate) {
    const k = this._knob, source = this.diagram.nodes.get(sourceId);
    if (![NodeType.SOURCE,NodeType.POOL].includes(source?.type) || !this._patchValidTarget(sourceId,targetId) || !Number.isFinite(rate) || rate <= 0) return;
    const id = 'preview_' + crypto.getRandomValues(new Uint32Array(3)).join('_');
    k.routeId = id;
    this._patchEdit([...(k.routes || []),{id,sourceId,targetId,rate,type:ConnectionType.RESOURCE,add:true}], 'Added link');
  }

  _patchBase(base, routes = this._knob.routes || []) {
    if (!routes.length) return base;
    const edits = new Map(routes.map(c => [c.id,c]));
    const connections = base.connections.flatMap(c => {
      const change = edits.get(c.id);
      return !change ? [c] : change.targetId === null ? [] : [{...c,targetId:change.targetId}];
    });
    for (const c of routes) if (c.add) connections.push({id:c.id,sourceId:c.sourceId,targetId:c.targetId,type:c.type,rate:c.rate});
    return {...base,connections};
  }

  // Hold every other edit fixed. Switching between the three routes needs no new comparison.
  _routePlan(k) {
    const id = k.routeId, wire = this.diagram.connections.get(id);
    if (!this._wide || !k.patchOpen || !wire) return null;
    const other = (k.routes || []).filter(r => r.id !== id), target = k.routeTargets?.get(id);
    const turns = [...k.tried.values()];
    const key = JSON.stringify([id,target,k.steps,other,turns]);
    if (k.routeTable?.key === key) return null;
    k.routeTable = null;
    return {key,id,turns,choices:[other,target == null ? null : [...other,{id,targetId:target}], [...other,{id,targetId:null}]]};
  }

  async _measureRoutes(k, plan, over) {
    const {key,id,turns,choices} = plan, runs = [];
    // Compare the other links between the same endpoints, not all traffic into the destination.
    const target = choices[1]?.at(-1).targetId, source = this.diagram.connections.get(id).sourceId;
    const parallel = new Set(this._patchBase(k.base,choices[0]).connections.filter(c=>
      c.id !== id && c.type === ConnectionType.RESOURCE && c.sourceId === source && c.targetId === target).map(c=>c.id));
    let start = performance.now();
    for (const edits of choices) {
      if (!edits) { runs.push(null); continue; }
      const cut = new Set(edits.filter(r=>r.targetId === null).map(r=>r.id));
      const run = traceRun(this._patchBase(k.base,edits),null,null,k.steps,id,turns.filter(t=>!cut.has(t.id)),parallel,true);
      for (;;) {
        const r = run.next();
        if (r.done) { runs.push(r.value); break; }
        if (performance.now()-start < 10) continue;
        await new Promise(done=>setTimeout(done,0));
        if (over()) return;
        start = performance.now();
      }
    }
    if (!over()) {
      const a = runs[1]?.alongside, b = runs[2].alongside;
      const different = a && b ? a.flatMap((v,t)=>t && t < b.length && !readsSame(v,b[t]) ? [t] : []) : [];
      const total = arr => arr.reduce((sum,x)=>sum+x,0);
      const other = different.length ? {source,target,different,a,b,totals:[total(a),total(b)],count:parallel.size} : null;
      k.routeTable = {key,id,runs,other};
      this._showPatch();
    }
  }

  // On a cut, time travel follows the original wire, never a fictitious zero-valued link.
  _routeEvent(k) {
    const table = k.routeTable;
    if (!table || table.id !== k.routeId || !k.patchOpen || k.routeMode || k.sample != null) return null;
    const edit = k.routes?.find(r=>r.id === table.id), cut = edit?.targetId === null;
    const run = table.runs[edit && !cut ? 1 : 0];
    if (!run?.moved) return null;
    const times = run.transferSteps ||= run.moved.flatMap((n,i)=>i && n !== 0 ? [i] : []);
    if (!times.length) return null;
    const at = this._lookedAt() ?? 0, next = times.find(t=>t>at) ?? times[0];
    const amount = flowAt(run,at);
    return {cut,next,at,amount,caption:(cut ? 'Original' : 'Transfer') + ' · ' +
      (times.includes(at) ? (times.indexOf(at)+1) + '/' + times.length : '→ ' + next)};
  }

  _nextTransfer() {
    const k = this._knob, event = k && this._routeEvent(k);
    if (!event || this._runShown || !this._wide) return;
    this._playField(false);
    this._fieldMode = 'time';
    this._stayAt(event.next);
  }

  // Clear space for the badge beside its own wire, in canvas pixels, or null: then the panel's Transfer has the step alone.
  // It is under the nodes and takes clicks before a wire does. So it stays off nodes, names, labels, notes and frames
  // that are drawn there, and out of the 12 pixels where a click finds a wire.
  _badgeSpot(own, lanes, id) {
    const R = this.renderer, d = this.diagram, s = R._scale, view = R.canvasRect(), W = 53, H = 13, boxes = [], lines = [];
    const px = p => ({ x:p.x*s+R._panX, y:p.y*s+R._panY });
    const wire = own.map(px), xs = wire.map(p=>p.x), ys = wire.map(p=>p.y), reach = 240;
    const near = { l:Math.min(...xs)-reach, r:Math.max(...xs)+reach, t:Math.min(...ys)-reach, b:Math.max(...ys)+reach };
    const meets = (a,b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    const block = (l,t,r,b) => { const q = { l, t, r, b }; if (meets(q,near)) boxes.push(q); };
    const world = (l,t,r,b) => block(l*s+R._panX-4, t*s+R._panY-4, r*s+R._panX+4, b*s+R._panY+4);
    for (const n of d.nodes.values()) {
      if (R.isHidden(n.id)) continue;
      // As far out as the comparison draws around a node, and the corners of the watched one further.
      const [w,up,down] = NODE_BOX[n.type] || NODE_BOX.pool, ring = (NODE_R[n.type] || 32) + (n.id === this._knob.watch ? 22 : 14);
      const x = Math.max(w+5, ring, n.type === NodeType.REGISTER ? 59 : 0);
      world(n.x-x, n.y-Math.max(up+5,ring), n.x+x, n.y+Math.max(down+5,ring));
      const size = Math.min(15, Math.max(12, 10/s)), half = (n.label || '').length*size*.3, y = n.y + (LABEL_Y[n.type] || 51);
      if (half) world(n.x-half, y-size, n.x+half, y+size*.4);
    }
    for (const b of [...d.notes.values(), ...d.charts.values()]) world(b.x, b.y, b.x+b.w, b.y+b.h);
    for (const g of d.groups.values()) {
      if (R.isUnder(g.id)) continue;
      if (R.isFolded(g)) world(g.x, g.y, g.x+g.w, g.y+g.h);
      else world(g.x+12, g.y+10, g.x+20+(g.label || '').length*7, g.y+30);
    }
    for (const b of R._foldBtns || []) if (!b.off) { const q = px(b); block(q.x-46, q.y+6, q.x-6, q.y+46); }
    for (const el of R._connEls.values()) if (el._labelBox) { const b = el._labelBox; world(b.l, b.t, b.r, b.b); }
    // The small slider on what is tuned, above a node or on a wire.
    const tuned = this._overlay?.tuned, at = tuned?.getAttribute('visibility') === 'visible' && tuned.getAttribute('transform')?.match(/-?[\d.]+/g)?.map(Number);
    if (at) world(at[0]-13*at[2], at[1]-18*at[2], at[0]+13*at[2], at[1]);
    // What floats over the canvas.
    for (const el of document.querySelectorAll('#canvas-wrap > :is(.zoom-cluster, #minimap, #find)')) {
      const b = el.getBoundingClientRect();
      if (b.width) block(b.left-view.left-4, b.top-view.top-4, b.right-view.left+4, b.bottom-view.top+4);
    }
    for (const pts of [own, ...lanes, ...[...d.connections.keys()].filter(i=>i !== id).map(i=>R.connPolyline(i))]) {
      if (!pts) continue;
      const line = pts === own ? wire : pts.map(px);
      for (let i = 1; i < line.length; i++) {
        const a = line[i-1], b = line[i];
        if (Math.max(a.x,b.x) > near.l && Math.min(a.x,b.x) < near.r && Math.max(a.y,b.y) > near.t && Math.min(a.y,b.y) < near.b) lines.push([a,b,pts === own]);
      }
    }
    // Whether a segment gets inside a box: what is left of it between the two pairs of sides.
    const cuts = ([a,b],q,m) => {
      let from = 0, to = 1;
      for (const [o,v,lo,hi] of [[a.x,b.x-a.x,q.l-m,q.r+m],[a.y,b.y-a.y,q.t-m,q.b+m]]) {
        if (!v) { if (o <= lo || o >= hi) return false; continue; }
        const x = (lo-o)/v, y = (hi-o)/v;
        from = Math.max(from,Math.min(x,y)); to = Math.min(to,Math.max(x,y));
      }
      return from < to;
    };
    const length = polyLength(wire);
    let best = null;
    for (const f of [.5,.4,.6,.3,.7,.2,.8]) {
      const p = polyPointAt(wire,length*f);
      if (!p || p.x < 4 || p.y < 4 || p.x > view.width-4 || p.y > view.height-4) continue;
      for (const [nx,ny] of [[-p.dy,p.dx],[p.dy,-p.dx],[0,-1],[0,1],[1,0],[-1,0]]) for (const gap of [14,24,36,50,66,84,104]) {
        const cost = gap + Math.abs(f-.5)*80;
        if (best && cost >= best.cost) break;
        const out = gap + W*Math.abs(nx) + H*Math.abs(ny), x = p.x+nx*out, y = p.y+ny*out, q = { l:x-W, r:x+W, t:y-H, b:y+H };
        if (q.l < 4 || q.t < 4 || q.r > view.width-4 || q.b > view.height-4) continue;
        // The line to the wire has to be read as going to this one: nothing between them, and no other wire where it ends.
        const end = { x:Math.max(q.l,Math.min(q.r,p.x)), y:Math.max(q.t,Math.min(q.b,p.y)) };
        const lead = { l:Math.min(p.x,end.x)-1, r:Math.max(p.x,end.x)+1, t:Math.min(p.y,end.y)-1, b:Math.max(p.y,end.y)+1 };
        if (boxes.some(b=>meets(q,b) || meets(lead,b))) continue;
        if (lines.some(l=>cuts(l,q,12) || (!l[2] && cuts(l,lead,5)))) continue;
        best = { cost, x, y, from:p, end };
      }
    }
    return best;
  }

  _drawTransfer(k,c,bend,lanes) {
    const badge = this._transferBadge;
    if (!badge) return;
    badge.setAttribute('display','none');
    if (!k || !c || this._runShown || !this._wide) return;
    const event = this._routeEvent(k);
    if (!event) return;
    const R = this.renderer, to = k.routes?.find(r=>r.id===c.id)?.targetId ?? c.targetId;
    const a = this.diagram.nodes.get(c.sourceId), b = this.diagram.nodes.get(to);
    if (!a || !b || R.isHidden(a.id) || R.isHidden(b.id)) return;
    const own = bend?.pts || R.connPolyline(c.id), spot = own?.length > 1 && this._badgeSpot(own,lanes,bend ? null : c.id);
    if (!spot) return;
    const scale = 1/R._scale, back = p => ((p.x-R._panX)*scale)+' '+((p.y-R._panY)*scale), [cx,cy] = back(spot.from).split(' ');
    badge.setAttribute('transform','translate('+back(spot)+') scale('+scale+')');
    // A short line to its own wire, with a dot on it.
    this._routeLayer.append(svgEl('path',{class:'patch-lead',d:'M'+back(spot.from)+' L'+back(spot.end),fill:'none',stroke:'var(--more)','stroke-width':1.5,'vector-effect':'non-scaling-stroke'}),
      svgEl('circle',{class:'patch-lead',cx,cy,r:3.5*scale,fill:'var(--more)'}));
    badge.setAttribute('display','inline');
    const label = (event.cut ? 'Orig ' : '') + 't' + event.at + ' · ' +
      (typeof event.amount === 'number' ? fmtStat(event.amount) : '–') + '  ›';
    this._write(badge.lastChild,label);
    this._write(badge.firstChild,(event.cut ? 'Original link, now cut. ' : '') + 'Next transfer: step ' + event.next);
  }

  _routeReadings(k,c,to,name) {
    const target = k.routeTargets?.get(c.id), ids = [c.targetId,target,null];
    const runs = k.routeTable?.id === c.id ? k.routeTable.runs : [];
    const watch = k.watch, label = this._readingName();
    ['patch-restore','patch-alternate','patch-cut'].forEach((id,i)=>{
      const btn = document.getElementById(id), run = runs[i], dest = ids[i];
      btn.setAttribute('aria-pressed',String(to === dest));
      const caption = dest === null ? 'No link' : dest == null ? 'Pick target' : name(dest);
      const value = run?.values.has(watch) ? fmtStat(this._reading(run)[run.last]) : '…';
      const moved = !run ? '' : run.moved ? fmtStat(run.moved.reduce((a,b)=>a+b,0)) + ' moved' : 'Absent';
      this._write(btn.children[0],caption);
      this._write(btn.children[1],dest === undefined ? '+' : value);
      this._write(btn.children[2],moved);
      btn.title = caption + ' · ' + label + ' ' + value + ' · ' + moved;
    });
    const [,a,b] = runs;
    let message = label + ' · end of run';
    if (a?.values.has(watch) && b?.values.has(watch)) {
      const diff = compareRuns(a,b,watch,k.measure);
      message = label + (diff.split === null ? ' · Redirect and Cut match through step ' + Math.min(a.last,b.last) :
        ' · Redirect and Cut first differ at ' + diff.split);
      if (a.last !== b.last) message += ' · End steps ' + a.last + ' / ' + b.last;
    }
    this._write(document.getElementById('patch-match'),message);
  }

  _otherReading(k,name) {
    const other = k.routeTable?.id === k.routeId && k.routeTable.other;
    if (!other || k.sample != null || k.routeMode) return null;
    const {source,target,different,a,b,totals,count} = other;
    const at = this._lookedAt() ?? 0, next = different.find(t=>t>at) ?? different[0];
    const route = name(source) + ' → ' + name(target);
    const pair = 'Redirect ' + fmtStat(totals[0]) + ' · Cut ' + fmtStat(totals[1]);
    const clock = at > 0 && at < Math.min(a.length,b.length) ?
      'Step ' + at + ': ' + fmtStat(a[at]) + ' vs ' + fmtStat(b[at]) : 'Next difference: ' + next;
    return {next, title:(count === 1 ? 'Other link' : count + ' other links') + ' · ' + route,
      text:pair + ' · ' + clock + '  ›'};
  }

  _patchChoices() {
    const k = this._knob;
    if (!k.routeMode) return this._patchList();
    const from = k.routeSource || this._patchList().find(c => c.id === k.routeId)?.sourceId;
    return [...this.diagram.nodes.values()].filter(n => k.routeMode === 'source'
      ? [NodeType.SOURCE,NodeType.POOL].includes(n.type) : this._patchValidTarget(from,n.id));
  }

  _patchPick(id) {
    const k = this._knob;
    if (!this._patchChoices().some(c => c.id === id)) return;
    if (!k.routeMode) { k.routeId = id; this._playKnob(); }
    else if (k.routeMode === 'source') { k.routeSource = id; k.routeMode = 'destination'; }
    else if (k.routeMode === 'destination') {
      const rate = document.getElementById('patch-rate').valueAsNumber;
      if (!Number.isFinite(rate) || rate <= 0) return this._toast('Enter a rate above zero');
      this._patchAdd(k.routeSource,id,rate);
    } else this._patchRoute(k.routeId,id);
    k.routeCandidate = null;
    this._showPatch();
  }

  _bindPatch() {
    const $ = i => document.getElementById(i), k = () => this._knob;
    const mode = value => {
      Object.assign(k(),{routeMode:value,routeSource:null,routeCandidate:null});
      this._showPatch();
    };
    // Keyboard activation has no pointerdown. Return to the preview before acting on a route.
    $('patch-tools').addEventListener('click', () => {
      if (this._runShown && this._wide && k()?.patchOpen) this._showSource(true);
    },true);
    $('patch-toggle').onclick = () => {
      k().patchOpen = !k().patchOpen;
      mode(null);
      this._playKnob();
    };
    $('patch-other').onclick = () => {
      const row = this._otherReading(k(),id=>id);
      if (!row || this._runShown) return;
      this._playField(false);
      this._fieldMode = 'time';
      this._stayAt(row.next);
    };
    $('patch-transfer').onclick = () => this._nextTransfer();
    $('patch-result').onclick = () => {
      if (k().split != null) { this._fieldMode = 'time'; this._stayAt(k().split); }
    };
    const startPick = value => {
      mode(value);
      $('patch-next').focus({preventScroll:true});
    };
    $('patch-redirect').onclick = () => startPick('redirect');
    $('patch-add').onclick = () => startPick('source');
    $('patch-cancel').onclick = () => {
      const back = k().routeMode === 'redirect' ? 'patch-redirect' : 'patch-add';
      mode(null);
      $(back).focus({preventScroll:true});
    };
    $('patch-alternate').onclick = () => {
      const id = k().routeId, target = k().routeTargets?.get(id);
      if (target == null) startPick('redirect'); else this._patchRoute(id,target);
    };
    $('patch-remove').onclick = $('patch-cut').onclick = () => this._patchRoute(k().routeId,null);
    $('patch-restore').onclick = () => this._patchRoute(k().routeId,this.diagram.connections.get(k().routeId)?.targetId ?? null);
    $('patch-restore-all').onclick = $('patch-clear').onclick = () => this._patchEdit([], 'Restored original wiring');
    $('patch-choose').onclick = () => {
      this._patchPick(k().routeCandidate);
      if (!k().routeMode) $('patch-redirect').focus({preventScroll:true});
    };
    for (const [id,by] of [['patch-prev',-1],['patch-next',1]]) $(id).onclick = () => {
      const list = this._patchChoices(), key = k().routeMode ? 'routeCandidate' : 'routeId';
      if (!list.length) return;
      const i = list.findIndex(c => c.id === k()[key]);
      k()[key] = list[(i+by+list.length)%list.length].id;
      if (!k().routeMode) this._playKnob();
      this._showPatch();
    };
    const canvas = this.renderer.svg;
    const picking = () => k()?.patchOpen && this._wide && !this._runShown;
    const hit = e => e.target.closest('[data-patch-id]')?.dataset.patchId || e.target.closest('[data-conn-id]')?.dataset.connId || e.target.closest('[data-id]')?.dataset.id;
    const intercept = e => {
      if (!picking() || e.button !== 0 || !hit(e)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.type === 'click') this._patchPick(hit(e));
    };
    for (const type of ['mousedown','click','dblclick']) canvas.addEventListener(type,intercept,true);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !picking() || e.defaultPrevented || e.cancelBubble) return;
      if (!e.target.closest?.('#patch-tools, #patch-toggle, #canvas')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!k().routeMode) {
        k().patchOpen = false;
        $('patch-toggle').focus({preventScroll:true});
      }
      const back = k().routeMode && (k().routeMode === 'redirect' ? 'patch-redirect' : 'patch-add');
      mode(null);
      if (back) $(back).focus({preventScroll:true});
    },true);
    const R = this.renderer;
    this._routeLayer = svgEl('g',{'pointer-events':'none','aria-hidden':'true'});
    R.root.insertBefore(this._routeLayer,R.nodeLayer);
    // Hit paths persist through repaints between pointer down and click.
    this._routeHits = new Map();
    const badge = this._transferBadge = svgEl('g',{id:'patch-badge',display:'none','aria-hidden':'true'});
    badge.append(svgEl('title'),svgEl('rect',{x:-53,y:-13,width:106,height:26,rx:7,fill:'var(--bg)',stroke:'var(--more)'}),
      svgEl('text',{y:4,'text-anchor':'middle',fill:'var(--more)','font-family':'var(--mono)','font-size':12,'pointer-events':'none'}));
    R.root.insertBefore(badge,R.nodeLayer);
    for (const type of ['pointerdown','mousedown','click','dblclick']) canvas.addEventListener(type,e=>{
      if (!badge.contains(e.target) || e.button !== 0) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (type === 'click') this._nextTransfer();
    },true);
    const render = R.onRender, moved = R.onViewChange;
    R.onRender = (...args) => { render?.apply(R,args); this._drawPatch(); };
    // Zoom, pan and another size of the canvas change what is clear without a render.
    R.onViewChange = (...args) => { moved?.apply(R,args); this._drawPatch(); };
    new ResizeObserver(() => { R._rect = null; this._drawPatch(); }).observe(R.svg);
  }

  // Keep keyboard order and visual order together. Move the actual controls so
  // the listener, step and chart keep their bindings. Restore them on collapse.
  _patchListen(on) {
    if (!!this._listenPlaces === on) return;
    if (!on) {
      for (const [slot,node] of this._listenPlaces) slot.replaceWith(node);
      this._listenPlaces = null;
      return;
    }
    const $ = id=>document.getElementById(id);
    const rows = [document.querySelector('#knob .knob-next'), $('knob-watch').closest('.knob-row'), $('listen-metrics'),
      $('field-step').closest('.knob-row'), $('field-ref').parentElement, $('knob-chart')];
    this._listenPlaces = rows.map(node=>{
      const slot = document.createComment('listen');
      node.before(slot);
      return [slot,node];
    });
    $('patch-tools').after(...rows);
  }

  _showPatch() {
    const k = this._knob, $ = i => document.getElementById(i);
    this._patchListen(!!(k?.patchOpen && this._wide));
    // Links are picked on the canvas of the workspace only. Elsewhere a preview can be restored.
    $('patch-toggle').hidden = !!this._pocket;
    if (this._pocket) $('patch-tools').hidden = true;
    const compact = $('patch-compact');
    compact.hidden = !!this._wide || !k?.routes?.length;
    if (!compact.hidden) this._write(compact.firstElementChild,'Preview · ' + k.routes.length +
      (k.routes.length === 1 ? ' link changed' : ' links changed'));
    if (!k || !this._wide) return this._drawPatch();
    if (!k.patchOpen && !k.routeKey && !this._patchShown) return;
    this._patchShown = !!(k.patchOpen || k.routeKey);
    const wires = this._patchList(), count = k.routes?.length || 0, name = id => {
      const n = this.diagram.nodes.get(id);
      return n?.label || n?.type || '?';
    };
    const c = this._patchSelected(wires);
    k.routeId = c?.id;
    const edit = k.routes?.find(x => x.id === c?.id), picking = !!k.routeMode, active = !!k.patchOpen;
    $('patch-toggle').setAttribute('aria-pressed',String(!!active));
    this._write($('patch-toggle'),count ? 'Patch · ' + count : 'Patch');
    $('patch-tools').hidden = !active;
    $('patch-summary').hidden = !count || active || this._runShown;
    this._write($('patch-summary'),count + (count === 1 ? ' link changed' : ' links changed') + ' · preview only');
    if (active) {
      const choices = this._patchChoices();
      if (!choices.some(x=>x.id===k.routeCandidate)) k.routeCandidate = choices[0]?.id;
      const to = edit ? edit.targetId : c?.targetId;
      const label = picking ? name(k.routeCandidate) : !c ? 'No resource links' :
        name(c.sourceId) + ' → ' + (to === null ? 'Cut' : name(to)) + (c.label ? ' · ' + c.label : '');
      this._write($('patch-name'),label);
      $('patch-name').title = label;
      this._write($('patch-prompt'),this._runShown ? this._scrubIndex != null ? 'Preview · canvas on replay' : 'Preview · canvas on live' : !picking ? 'Pick a resource link on the canvas' :
        k.routeMode === 'source' ? 'Pick a source or pool' : 'From ' + name(k.routeSource || c?.sourceId) + ' · pick destination');
      $('patch-actions').hidden = picking;
      const other = this._otherReading(k,name), button = $('patch-other');
      button.hidden = !other;
      if (other) {
        this._write(button.firstElementChild,other.title);
        this._write(button.lastElementChild,other.text);
        button.title = other.title + ' · Next difference at step ' + other.next;
        button.setAttribute('aria-label',button.title + '. ' + other.text);
      }
      const event = this._routeEvent(k);
      $('patch-transfer').hidden = !event;
      if (event) {
        this._write($('patch-transfer'),event.caption + ' ›');
        $('patch-transfer').title = 'Next transfer: step ' + event.next;
        $('patch-transfer').setAttribute('aria-label',(event.cut ? 'Original link, ' : '') + 'next transfer at step ' + event.next);
      }
      $('patch-readings').hidden = picking;
      const pair = k.patchFlowKey ? k.patchFlow : k.flow;
      const f = pair && pair.key === (k.patchFlowKey || k.flowKey) && pair.wire === c?.id ? pair : null;
      const amount = v => v === null ? 'absent' : typeof v === 'string' ? v : fmtStat(v);
      const cursor = this._lookedAt();
      const total = p => p ? 'Moved ' + amount(p.from) + ' → ' + amount(p.to) : 'Measuring…';
      const reading = p => {
        if (!p || cursor == null) return '';
        const t = Math.min(cursor, Math.max(p.a.last, p.b.last));
        return 'Step ' + t + ' · ' + amount(flowAt(p.a, t)) + ' → ' + amount(flowAt(p.b, t));
      };
      this._write($('patch-moved'), c ? total(f) : '');
      const here = reading(f);
      $('patch-step').hidden = !here;
      this._write($('patch-step'), here);
      // The Flow chart can be below the fold. Echo its own wire, not the
      // conditional Redirect vs Cut comparison from the other-link button.
      const echo = $('patch-flow');
      echo.hidden = !k.patchFlowKey || !this._flowOn();
      if (!echo.hidden) {
        const flow = k.flow?.key === k.flowKey ? k.flow : null;
        const label = $('knob-wire').selectedOptions[0]?.text || 'No wire';
        this._write(echo.firstElementChild, 'Flow · ' + label);
        this._write(echo.lastElementChild, [total(flow), reading(flow)].filter(Boolean).join(' · '));
      }
      const done = this._played() && k.after.values.has(k.watch);
      const end = run => fmtStat(this._reading(run)[run.last]);
      this._write($('patch-result'),done ? 'End ' + end(k.before) + ' → ' + end(k.after) + (k.before.last !== k.after.last ? ' at ' + k.before.last + ' / ' + k.after.last : '') + (k.split != null ? ' · First t' + k.split : '') : 'Measuring…');
      $('patch-result').disabled = !done || k.split == null;
      $('patch-picking').hidden = !picking;
      $('patch-rate-label').hidden = !['source','destination'].includes(k.routeMode);
      $('patch-remove').hidden = !c?.add;
      $('patch-options').hidden = picking || !c || !!c.add;
      if (!$('patch-options').hidden) this._routeReadings(k,c,to,name);
      $('patch-redirect').disabled = !c;

      $('patch-clear').hidden = !count;
      const noun = !picking ? 'resource link' : k.routeMode === 'source' ? 'source' : 'destination';
      $('patch-prev').setAttribute('aria-label','Previous ' + noun);
      $('patch-next').setAttribute('aria-label','Next ' + noun);
      $('patch-choose').setAttribute('aria-label','Choose ' + noun + ': ' + name(k.routeCandidate));
      $('patch-choose').disabled = !choices.length;
      $('patch-prev').disabled = $('patch-next').disabled = choices.length < 2;
    }
    this._drawPatch();
  }

  // A preview-only curve. Try lanes on either side, preferring a short bend clear of
  // intervening nodes. Never alter the authored waypoints or insert a node at a crossing.
  _patchBend(a,b,used) {
    const scale = this.renderer._scale, vx = b.x-a.x, vy = b.y-a.y, length = Math.hypot(vx,vy) || 1;
    const mx = (a.x+b.x)/2, my = (a.y+b.y)/2;
    const nodes = [...this.diagram.nodes.values()].filter(n=>n!==a && n!==b && !this.renderer.isHidden(n.id));
    let best, score = Infinity;
    const lane = Math.max(44,Math.min(110,46/scale));
    for (const n of [-1,1,-2,2,-3,3,-4,4]) {
      const dx = -vy/length*n*lane, dy = vx/length*n*lane, x = mx+dx, y = my+dy;
      let cost = Math.abs(n);
      for (const p of used) if (Math.hypot(x-p.x,y-p.y)<lane*.8) cost += 50;
      for (const p of nodes) {
        const t = ((p.x-a.x)*vx+(p.y-a.y)*vy)/(length*length);
        if (t < 0 || t > 1) continue;
        const side = ((p.y-a.y)*vx-(p.x-a.x)*vy)/length;
        // A quadratic's displacement from the chord is 4t(1-t) times the midpoint bend.
        const clearance = Math.abs(side-4*t*(1-t)*n*lane);
        if (clearance < 64) cost += 100+64-clearance;
      }
      if (cost < score) {
        best = {x,y,dx,dy,d:'M'+a.x+' '+a.y+' Q'+(mx+2*dx)+' '+(my+2*dy)+' '+b.x+' '+b.y};
        score = cost;
      }
      if (cost === Math.abs(n)) break;
    }
    return best;
  }

  _drawPatch() {
    const layer = this._routeLayer, k = this._knob, R = this.renderer;
    if (!layer) return;
    layer.replaceChildren();
    const live = k && this._wide && !this._runShown;
    const selectable = live && k.patchOpen && !k.routeMode;
    for (const [id,el] of this._routeHits) {
      if (selectable && k.routes?.some(r=>r.id===id && r.targetId)) continue;
      el.remove();
      this._routeHits.delete(id);
    }
    if (!live) return this._drawTransfer(null);
    const path = (d,color,width,dash='none') => layer.append(svgEl('path',{d,fill:'none',stroke:color,'stroke-width':width,'stroke-dasharray':dash,'vector-effect':'non-scaling-stroke'}));
    const c = k.patchOpen && this._patchSelected();
    const used = [], lanes = [];
    let selectedBend;
    if (c && !k.routes?.some(x=>x.id===c.id)) {
      const pts = R.connPolyline(c.id);
      if (pts?.length) path('M'+pts.map(p=>p.x+' '+p.y).join(' L'),'var(--accent)',3);
    }
    for (const edit of k.routes || []) {
      const old = this.diagram.connections.get(edit.id), p = old && R.connPolyline(old.id);
      if (p?.length > 1) {
        const i = Math.floor(p.length/2), a = p[i-1], b = p[i], x = (a.x+b.x)/2, y = (a.y+b.y)/2;
        path('M'+(x-14)+' '+(y-14)+'l28 28m-28 0l28 -28','#ff665e',3);
      }
      if (!edit.targetId) continue;
      const a = this.diagram.nodes.get(edit.sourceId || old?.sourceId), b = this.diagram.nodes.get(edit.targetId);
      let hit = this._routeHits.get(edit.id);
      if (!a || !b || R.isHidden(a.id) || R.isHidden(b.id)) {
        hit?.remove(); this._routeHits.delete(edit.id); continue;
      }
      const bend = this._patchBend(a,b,used);
      used.push(bend);
      // The curve as points, for the badge to stay off it.
      bend.pts = Array.from({length:25},(_,i)=>{ const t = i/24, u = 1-t; return { x:u*u*a.x+2*u*t*(2*bend.x-(a.x+b.x)/2)+t*t*b.x, y:u*u*a.y+2*u*t*(2*bend.y-(a.y+b.y)/2)+t*t*b.y }; });
      const active = c?.id === edit.id;
      if (active) selectedBend = bend; else lanes.push(bend.pts);
      path(bend.d,'var(--more)',active ? 4 : 2,'8 5');
      const angle = Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;
      layer.append(svgEl('path',{d:'M-9 -7L9 0L-9 7Z',transform:'translate('+bend.x+' '+bend.y+') rotate('+angle+') scale('+(1/R._scale)+')',fill:'var(--more)'}));
      if (!selectable) continue;
      if (!hit) {
        hit = svgEl('path',{'data-patch-id':edit.id,fill:'none',stroke:'transparent','stroke-width':22,
          'vector-effect':'non-scaling-stroke','pointer-events':'stroke',cursor:'pointer','aria-hidden':'true'});
        this._routeHits.set(edit.id,hit);
        R.root.insertBefore(hit,this._transferBadge);
      }
      hit.setAttribute('d',bend.d);
    }
    this._drawTransfer(k,c,selectedBend,lanes);
    const n = k.patchOpen && k.routeMode && this.diagram.nodes.get(k.routeCandidate);
    if (n && !R.isHidden(n.id)) layer.append(svgEl('circle',{cx:n.x,cy:n.y,r:49,fill:'none',stroke:'var(--accent)','stroke-width':5}));
  }
}
App._mixin(AppPatch);
