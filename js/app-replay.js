// Open one run of a batch: the same model and the same luck, played on a canvas of its
// own (TrialReplay in engine.js). It has its own diagram, engine and renderer, so
// nothing here can touch the user's model, its history or the batch result below it.

class AppReplay {
  // runs: the trial indices the arrows go through, in order. at: a step, or null for the end.
  _openRun(base, res, runs, at = null) {
    const v = this._runView || (this._runView = this._buildRunView());
    Object.assign(v, { base, res, runs, at, fitted: false });
    document.getElementById('run-old').hidden = !document.getElementById('mc-outdated');
    v.no.max = String(res.runs);
    this._showModal('run-overlay');
    v.first = document.activeElement;
    // The open diagram's background, not the batch's: dark or light is shared by both canvases.
    v.renderer.setBackground(this.diagram.meta.bgColor);
    return this._loadRun(runs[0]);
  }

  _buildRunView() {
    const $ = id => document.getElementById(id), svg = $('run-canvas');
    const renderer = new Renderer(svg, new Diagram());
    // Its own grid, or it would follow the main canvas's.
    renderer._gridPat.id = 'run-grid';
    svg.querySelector('[fill="url(#grid)"]').setAttribute('fill', 'url(#run-grid)');
    renderer._emptyHint.remove();   // empty here means closed or checking, not a new diagram
    const v = { renderer, no: $('run-no'), range: $('run-range'), step: $('run-step'), timer: null, run: null };
    const go = by => {
      const at = v.runs.findIndex(i => i >= v.run.index), here = v.runs[at] === v.run.index;
      const next = by > 0 ? (at < 0 ? 0 : at + (here ? 1 : 0)) : (at < 0 ? v.runs.length : at) - 1;
      this._loadRun(v.runs[(next + v.runs.length) % v.runs.length]);
    };
    $('run-prev').onclick = () => go(-1);
    $('run-next').onclick = () => go(1);
    // Closing takes focus from a field being typed in, which commits it to no run at all.
    v.no.onchange = () => v.run && this._loadRun(this._mcNum('run-no', 1, v.res.runs, v.run.index + 1) - 1);
    const stepTo = k => { this._stopRunPlay(); this._showRunStep(k); };
    // Dragging asks faster than a long run can answer: show the latest once a frame.
    let frame = 0;
    v.range.oninput = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => v.run && stepTo(Number(v.range.value))); };
    v.step.onchange = () => v.run && stepTo(this._mcNum('run-step', 0, v.run.last, v.run.engine.step));
    $('run-back').onclick = () => stepTo(v.run.engine.step - 1);
    $('run-forward').onclick = () => { this._stopRunPlay(); this._showRunStep(v.run.engine.step + 1, true); };
    $('run-play').onclick = () => (v.timer ? this._stopRunPlay() : this._playRun());
    $('run-out').onclick = () => renderer.zoomStep(1 / 1.2);
    $('run-in').onclick = () => renderer.zoomStep(1.2);
    $('run-fit').onclick = () => renderer.fitView(40);
    svg.addEventListener('wheel', e => { e.preventDefault(); renderer.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY); }, { passive: false });
    svg.addEventListener('pointerdown', e => svg.setPointerCapture(e.pointerId));
    svg.addEventListener('pointermove', e => { if (svg.hasPointerCapture(e.pointerId)) renderer.setPan(renderer._panX + e.movementX, renderer._panY + e.movementY); });
    $('run-close').onclick = () => this._hideModal('run-overlay');
    $('run-overlay').addEventListener('click', e => { if (e.target.id === 'run-overlay') this._hideModal('run-overlay'); });
    this._modalize('run-overlay');
    return v;
  }

  // Play the run through once out of sight, against what the batch kept, then show it.
  async _loadRun(i) {
    const v = this._runView, check = document.getElementById('run-check'), steps = document.getElementById('run-controls');
    this._stopRunPlay();
    const run = v.run = new TrialReplay(v.base, v.res, i), k = v.runs.indexOf(i);
    v.no.value = String(i + 1);
    document.getElementById('run-of').textContent = `/${v.res.runs}`;
    document.getElementById('run-picked').textContent = v.runs.length === v.res.runs ? '' : k < 0 ? 'not selected' : `${k + 1}/${v.runs.length} selected`;
    document.getElementById('run-end').textContent = '';
    check.className = '';
    check.textContent = 'Checking';
    steps.disabled = true;
    const play = run.play();
    let r;
    do {
      const t0 = performance.now();
      do r = play.next(); while (!r.done && performance.now() - t0 < 14);
      if (!r.done) await new Promise(done => setTimeout(done, 0));
      if (v.run !== run) return;   // closed, or another run was asked for
      if (!r.done) document.getElementById('run-end').textContent = `${Math.floor(r.value / run.last * 100)}%`;
    } while (!r.done);
    check.className = r.value === null ? 'ok' : 'bad';
    check.textContent = r.value === null ? 'Matches the batch' : `Differs from the batch at step ${r.value}`;
    steps.disabled = false;
    v.range.max = v.step.max = String(run.last);
    document.getElementById('run-last').textContent = `/${run.last}`;
    document.getElementById('run-end').textContent = run.engine.ended ? this._endText(run.engine.ended) : `Ran all ${run.last} steps`;
    v.renderer.diagram = run.diagram;
    v.renderer.engine = run.engine;
    // A chart redraws when its data looks new, and two runs can end alike.
    for (const el of v.renderer._chartEls.values()) el._plotSig = null;
    const at = v.at;
    this._showRunStep(at ?? run.last);
    v.at = at;   // a shorter run in between does not lose the step being compared
    if (v.fitted) return;
    v.renderer.fitView(40);
    v.fitted = true;
    if (document.activeElement === v.first) v.range.focus();   // unless the user moved on while it was checking
  }

  // Show a step. Moving on by one sends the dots along the wires, as a live step does.
  _showRunStep(step, forward = false) {
    const v = this._runView, { run, renderer } = v, moved = run.seek(step), k = run.engine.step, ms = v.timer ? 1000 / this.engine.speed : 1000;
    v.at = k === run.last ? null : k;   // the end stays the end from one run to the next
    if (forward) this._sendFlows(renderer, run.diagram, moved, ms); else renderer.balls.clear();
    renderer.strike(k, moved, ms);
    v.range.value = v.step.value = String(k);
    v.range.setAttribute('aria-valuetext', `Step ${k}`);
    renderer.svg.setAttribute('aria-label', `Run ${run.index + 1}, step ${k}. `
      + v.res.nodes.map(n => `${n.label || n.type} ${fmtStat(run.diagram.nodes.get(n.id).chartValue)}`).join(', '));
    if (k === run.last) this._stopRunPlay();
  }

  _playRun() {
    const v = this._runView, run = v.run;
    if (run.engine.step === run.last) this._showRunStep(0);
    v.timer = setInterval(() => this._showRunStep(run.engine.step + 1, true), Math.max(60, 1000 / this.engine.speed));
    this._syncRunPlay();
  }

  _stopRunPlay() {
    clearInterval(this._runView.timer);
    this._runView.timer = null;
    this._syncRunPlay();
  }

  _syncRunPlay() {
    const b = document.getElementById('run-play'), on = !!this._runView.timer;
    b.replaceChildren(this._faIcon(on ? 'pause' : 'play'));
    b.title = on ? 'Pause' : 'Play';
    b.setAttribute('aria-label', b.title);
  }

  // Closed: stop playing, drop the run (or its check, if that was still going) and
  // empty its canvas, so no second set of nodes stays on the page.
  _closeRun() {
    this._stopRunPlay();
    const { renderer } = this._runView;
    this._runView.run = null;
    renderer.balls.clear();
    renderer.clearStep();
    renderer.diagram = new Diagram();
    renderer.engine = null;
    renderer.render();
  }
}
App._mixin(AppReplay);
